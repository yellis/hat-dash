/*
 * Hat Dash - watch a browser tab for trouble, for the browser smoke test
 * (tools/smoke.js).
 *
 *     const w = await watch(tab, { origin: 'http://localhost:1234', allow: ALLOW });
 *     await tab.send('Page.navigate', { url });
 *     await w.settle();          // loaded, and no requests for a moment
 *     w.problems                 // [{ kind, message, url, line }]
 *
 * Everything is subscribed BEFORE the page is opened, so an error in the
 * first line of the first script is caught too. What counts as trouble:
 *
 *   exception   an uncaught exception or unhandled promise rejection, in the
 *               page or in a worker it started (the ghost worker)
 *   console     console.error (console.warn is allowed: the page uses it for
 *               "this is odd but fine" notes)
 *   log         an error the browser itself logs (an intervention, a
 *               deprecation that became an error, a CSP refusal)
 *   csp         a Content-Security-Policy violation (from the page's own
 *               securitypolicyviolation event, installed before any script)
 *   http        a response with status 400 or more
 *   failed      a request that failed or was blocked
 *   external    a request to any host other than the one being tested. It
 *               is refused (the test never uses the network) and reported.
 *
 * `allow` is a list of { page, kind, match, why } for known, harmless noise;
 * see ALLOW in tools/smoke.js. Each entry has to say why.
 */
'use strict';

const { sleep } = require('./browser.js');

const BINDING = '__hatdashSmokeCsp';

// installed in every document before its own scripts run (CDP scripts are not subject to the page's CSP)
const CSP_LISTENER = '(function () {\n' +
    '  var report = window.' + BINDING + ';\n' +
    '  if (typeof report !== "function") return;\n' +
    '  document.addEventListener("securitypolicyviolation", function (e) {\n' +
    '    try {\n' +
    '      report(JSON.stringify({ directive: e.effectiveDirective || e.violatedDirective, blocked: e.blockedURI,\n' +
    '        source: e.sourceFile, line: e.lineNumber, column: e.columnNumber, sample: e.sample, page: location.href }));\n' +
    '    } catch (x) { }\n' +
    '  }, true);\n' +
    '})();';

function describeArg(a) {
    if (!a) return '';
    if (a.type === 'string') return a.value;
    if (a.value !== undefined) return String(a.value);
    if (a.description) return a.description;
    if (a.unserializableValue) return a.unserializableValue;
    return a.type;
}

function frameOf(stack) {
    const f = stack && stack.callFrames && stack.callFrames[0];
    return f ? { url: f.url, line: f.lineNumber + 1 } : {};
}

/**
 * @param {import('./browser.js').Tab} tab
 * @param {{origin: string, allow?: object[]}} opts
 */
async function watch(tab, opts) {
    const origin = opts.origin;
    const allow = opts.allow || [];
    const problems = [];
    const allowed = [];           // problems that matched the allowlist (listed with --json, never a failure)
    const consoleLines = [];      // every console message, for checks that wait on one
    const inflight = new Map();   // requestId -> { url, doc, loaderId }
    const docOf = new Map();      // requestId -> the page that asked for it
    const refused = new Set();    // requestIds we refused ourselves (reported once, as 'external')
    let mainLoading = false;
    let loaded = false;
    let lastActivity = Date.now();
    let currentUrl = '';

    const add = (p) => {
        p.page = p.page || currentUrl;
        const text = p.message + ' ' + (p.url || '');
        for (const a of allow) {
            if (a.kind !== p.kind) continue;
            if (a.page && !a.page.test(p.page)) continue;
            if (a.match.test(text)) {
                p.allowedBecause = a.why;
                if (!allowed.some((q) => q.message === p.message && q.url === p.url)) allowed.push(p);
                return;
            }
        }
        // the same line twice (a loop logging every frame) tells nothing new
        if (problems.some((q) => q.kind === p.kind && q.message === p.message && q.url === p.url && q.line === p.line)) return;
        problems.push(p);
    };
    const touch = () => { lastActivity = Date.now(); };
    const sameOrigin = (u) => {
        try {
            return new URL(u).origin === origin;
        } catch (e) {
            return false;
        }
    };

    tab.on((method, p) => {
        switch (method) {
            case 'Runtime.exceptionThrown': {
                const d = p.exceptionDetails || {};
                const msg = (d.exception && (d.exception.description || describeArg(d.exception))) || d.text || 'exception';
                const where = d.url ? { url: d.url, line: (d.lineNumber || 0) + 1 } : frameOf(d.stackTrace);
                add({ kind: 'exception', message: String(msg).split('\n').slice(0, 4).join('\n'), url: where.url, line: where.line });
                break;
            }
            case 'Runtime.consoleAPICalled': {
                const text = (p.args || []).map(describeArg).join(' ');
                consoleLines.push({ type: p.type, text });
                if (p.type === 'error' || p.type === 'assert') {
                    const where = frameOf(p.stackTrace);
                    add({ kind: 'console', message: text, url: where.url, line: where.line });
                }
                break;
            }
            case 'Runtime.bindingCalled': {
                if (p.name !== BINDING) break;
                let v = {};
                try { v = JSON.parse(p.payload); } catch (e) { }
                add({
                    kind: 'csp', message: 'CSP blocked ' + (v.blocked || '?') + ' (' + v.directive + ')' + (v.sample ? ': ' + v.sample : ''),
                    url: v.source || v.page, line: v.line || undefined
                });
                break;
            }
            case 'Log.entryAdded': {
                const e = p.entry || {};
                // network errors come from the Network events below, with the status
                if (e.level !== 'error' || e.source === 'network') break;
                add({ kind: 'log', message: e.text, url: e.url, line: e.lineNumber !== undefined ? e.lineNumber + 1 : undefined });
                break;
            }
            case 'Fetch.requestPaused': {
                const u = p.request && p.request.url;
                if (sameOrigin(u)) {
                    tab.send('Fetch.continueRequest', { requestId: p.requestId }).catch(() => { });
                } else {
                    if (p.networkId) refused.add(p.networkId);
                    add({ kind: 'external', message: 'request to another host (refused: the smoke test is offline)', url: u });
                    tab.send('Fetch.failRequest', { requestId: p.requestId, errorReason: 'BlockedByClient' }).catch(() => { });
                }
                break;
            }
            case 'Network.requestWillBeSent':
                docOf.set(p.requestId, p.documentURL);
                if (!/^(data|blob):/.test(p.request.url)) inflight.set(p.requestId, { url: p.request.url, loaderId: p.loaderId });
                touch();
                break;
            case 'Network.responseReceived':
                if (p.response && p.response.status >= 400) {
                    add({ kind: 'http', message: 'HTTP ' + p.response.status + ' ' + (p.response.statusText || ''), url: p.response.url, page: docOf.get(p.requestId) });
                }
                touch();
                break;
            case 'Network.loadingFinished':
                inflight.delete(p.requestId);
                touch();
                break;
            case 'Network.loadingFailed': {
                const url = (inflight.get(p.requestId) || {}).url;
                inflight.delete(p.requestId);
                touch();
                if (refused.has(p.requestId)) break;
                // a request the page itself abandoned (it navigated on, or an
                // <audio> stopped preloading) is not a failure; a blocked one is
                if (p.canceled && !p.blockedReason) break;
                add({
                    kind: 'failed',
                    message: (p.blockedReason ? 'blocked (' + p.blockedReason + ')' : p.errorText) +
                        (p.corsErrorStatus ? ' cors: ' + p.corsErrorStatus.corsError : ''),
                    url,
                    page: docOf.get(p.requestId)
                });
                break;
            }
            case 'Page.frameStartedLoading':
                if (p.frameId === tab.targetId) { mainLoading = true; touch(); }
                break;
            case 'Page.frameStoppedLoading':
                if (p.frameId === tab.targetId) { mainLoading = false; touch(); }
                break;
            case 'Page.loadEventFired':
                loaded = true;
                touch();
                break;
            case 'Page.frameNavigated':
                if (p.frame && !p.frame.parentId) {
                    currentUrl = p.frame.url;
                    // the old document is gone, and with it whatever it was still
                    // loading (the museum's redirect cuts off its favicon request,
                    // which then never reports an end)
                    for (const [id, r] of inflight) if (r.loaderId && r.loaderId !== p.frame.loaderId) inflight.delete(id);
                }
                break;
        }
    });

    await Promise.all([
        tab.send('Runtime.enable'),
        tab.send('Log.enable'),
        tab.send('Network.enable'),
        tab.send('Page.enable'),
        tab.send('Runtime.addBinding', { name: BINDING }),
        tab.send('Page.addScriptToEvaluateOnNewDocument', { source: CSP_LISTENER }),
        tab.send('Fetch.enable', { patterns: [{ urlPattern: '*' }] }),
        // workers (the ghost worker) start paused until we have hooked them
        tab.send('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: true, flatten: true }),
        // the page thinks it has focus: key events and :focus behave as for a person
        tab.send('Emulation.setFocusEmulationEnabled', { enabled: true }).catch(() => { })
    ]);

    return {
        problems,
        allowed,
        consoleLines,
        get url() { return currentUrl; },
        /**
         * Wait until the page has loaded and nothing has happened on the
         * network for `quietMs`. Navigations (the museum's meta refresh) start
         * the wait again.
         */
        async settle(o) {
            o = o || {};
            const quietMs = o.quietMs || 500;
            const deadline = Date.now() + (o.timeoutMs || 20000);
            while (Date.now() < deadline) {
                if (loaded && !mainLoading && inflight.size === 0 && Date.now() - lastActivity >= quietMs) return;
                await sleep(50);
            }
            add({
                kind: 'timeout',
                message: 'the page did not settle within ' + Math.round((o.timeoutMs || 20000) / 1000) + ' s' +
                    (inflight.size ? '; still loading: ' + Array.from(inflight.values()).slice(0, 5).map((r) => r.url).join(', ') : '') +
                    (!loaded ? '; the load event never fired' : '')
            });
        },
        /** Add a problem found by a check itself (a wrong score, a missing dialog). */
        fail(message, extra) {
            add(Object.assign({ kind: 'check', message }, extra || {}));
        },
        /** Wait for a console line matching re; returns it, or null on timeout. */
        async waitConsole(re, timeoutMs) {
            const deadline = Date.now() + (timeoutMs || 15000);
            while (Date.now() < deadline) {
                const hit = consoleLines.find((l) => re.test(l.text));
                if (hit) return hit;
                await sleep(50);
            }
            return null;
        }
    };
}

module.exports = { watch };
