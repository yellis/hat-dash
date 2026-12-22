/*
 * Hat Dash - start a Chrome-family browser and talk to it over the Chrome
 * DevTools Protocol (CDP), for the browser smoke test (tools/smoke.js).
 * Node standard library only: the socket is Node 22's built-in WebSocket.
 *
 *     const b = await launch({ exe, headed: false });
 *     const tab = await b.newTab();          // its own browser context: own storage, own cookies
 *     tab.on((method, params) => ...);       // every CDP event for that tab (and its workers)
 *     await tab.send('Page.navigate', { url });
 *     await tab.close();
 *     await b.close();                       // always: closes the browser, deletes the temp profile
 *
 * How it starts: a throwaway profile folder in the OS temp folder,
 * --remote-debugging-port=0 (the browser picks a free port and writes it to
 * <profile>/DevToolsActivePort), then one WebSocket to the browser. Each tab
 * is a "flat" session on that one socket (messages carry a sessionId).
 *
 * How it stops, whatever happens (pass, fail, exception, Ctrl+C): ask the
 * browser to close (Browser.close), then kill the whole process tree
 * (taskkill /T on Windows, the process group elsewhere: a Chrome is a dozen
 * processes), then delete the profile folder. killSync() does the same
 * without waiting, for process 'exit' handlers.
 */
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, spawnSync } = require('child_process');

function sleep(ms) {
    return new Promise((r) => setTimeout(r, ms));
}

/** Why --no-sandbox, and only when needed: see launch(). */
function needsNoSandbox() {
    const root = typeof process.getuid === 'function' && process.getuid() === 0;
    return root || !!process.env.CI;
}

class Browser {
    constructor(proc, profile, exe) {
        this.proc = proc;
        this.profile = profile;
        this.exe = exe;
        this.ws = null;
        this.nextId = 1;
        this.pending = new Map();      // id -> {resolve, reject, method}
        this.listeners = new Map();    // sessionId -> Set(fn(method, params, sessionId))
        this.sessionOwner = new Map(); // worker sessionId -> the tab's sessionId
        this.closed = false;
        this.exited = false;
        this.stderr = '';
        proc.on('exit', () => { this.exited = true; });
        if (proc.stderr) proc.stderr.on('data', (d) => { this.stderr = (this.stderr + d).slice(-4000); });
    }

    async connect(wsUrl) {
        const ws = new WebSocket(wsUrl);
        await new Promise((resolve, reject) => {
            ws.onopen = resolve;
            ws.onerror = () => reject(new Error('could not open the DevTools socket ' + wsUrl));
        });
        ws.onerror = null;
        ws.onmessage = (ev) => this.onMessage(ev.data);
        ws.onclose = () => {
            for (const p of this.pending.values()) p.reject(new Error('browser connection closed (' + p.method + ')'));
            this.pending.clear();
        };
        this.ws = ws;
    }

    onMessage(data) {
        let msg;
        try {
            msg = JSON.parse(typeof data === 'string' ? data : Buffer.from(data).toString('utf8'));
        } catch (e) {
            return;
        }
        if (msg.id !== undefined) {
            const p = this.pending.get(msg.id);
            if (!p) return;
            this.pending.delete(msg.id);
            if (msg.error) p.reject(new Error(p.method + ': ' + msg.error.message + (msg.error.data ? ' (' + msg.error.data + ')' : '')));
            else p.resolve(msg.result || {});
            return;
        }
        // a worker's session reports to the tab that owns it
        const sid = msg.sessionId || '';
        const owner = this.sessionOwner.get(sid) || sid;
        const set = this.listeners.get(owner);
        if (set) for (const fn of set) {
            try { fn(msg.method, msg.params || {}, sid); } catch (e) { /* a listener's bug is not the browser's */ }
        }
    }

    /** One CDP command. sessionId: the tab (or worker) it is for; none = the browser itself. */
    send(method, params, sessionId, timeoutMs) {
        if (!this.ws || this.ws.readyState !== 1) return Promise.reject(new Error('browser connection is closed (' + method + ')'));
        const id = this.nextId++;
        const msg = { id, method, params: params || {} };
        if (sessionId) msg.sessionId = sessionId;
        return new Promise((resolve, reject) => {
            const t = setTimeout(() => {
                this.pending.delete(id);
                reject(new Error(method + ': no answer from the browser in ' + (timeoutMs || 20000) + ' ms'));
            }, timeoutMs || 20000);
            this.pending.set(id, {
                method,
                resolve: (v) => { clearTimeout(t); resolve(v); },
                reject: (e) => { clearTimeout(t); reject(e); }
            });
            this.ws.send(JSON.stringify(msg));
        });
    }

    /**
     * A new tab in a browser context of its own, so that tabs open at the
     * same time do not share localStorage (the page remembers the look, the
     * stats and the hats there, and one tab's ?look=2020 would change the
     * next tab's default).
     */
    async newTab() {
        const { browserContextId } = await this.send('Target.createBrowserContext', { disposeOnDetach: true });
        const { targetId } = await this.send('Target.createTarget', { url: 'about:blank', browserContextId });
        const { sessionId } = await this.send('Target.attachToTarget', { targetId, flatten: true });
        return new Tab(this, sessionId, targetId, browserContextId);
    }

    /** Close gracefully, then make sure: kill the tree, delete the profile. */
    async close() {
        if (this.closed) return;
        if (this.ws && this.ws.readyState === 1) {
            try { await this.send('Browser.close', {}, null, 3000); } catch (e) { /* killed below anyway */ }
        }
        for (let i = 0; i < 30 && !this.exited; i++) await sleep(100);
        this.killSync();
    }

    killSync() {
        if (this.closed) return;
        this.closed = true;
        try { if (this.ws) this.ws.close(); } catch (e) { }
        killTree(this.proc);
        removeProfile(this.profile);
    }
}

class Tab {
    constructor(browser, sessionId, targetId, contextId) {
        this.browser = browser;
        this.sessionId = sessionId;
        this.targetId = targetId;
        this.contextId = contextId;
        this.set = new Set();
        browser.listeners.set(sessionId, this.set);
        // workers this tab starts (the ghost worker) are attached too, so
        // their exceptions and console errors count for this tab
        this.on((method, params) => {
            if (method !== 'Target.attachedToTarget') return;
            const ws = params.sessionId;
            browser.sessionOwner.set(ws, sessionId);
            const t = params.targetInfo && params.targetInfo.type;
            const go = () => browser.send('Runtime.runIfWaitingForDebugger', {}, ws).catch(() => { });
            if (t === 'worker' || t === 'shared_worker' || t === 'service_worker') {
                Promise.all([
                    browser.send('Runtime.enable', {}, ws),
                    browser.send('Log.enable', {}, ws).catch(() => { }),
                    // a worker fetches its own script: the end of that request is reported here
                    browser.send('Network.enable', {}, ws).catch(() => { })
                ]).catch(() => { }).then(go);
            } else {
                go();
            }
        });
    }

    on(fn) {
        this.set.add(fn);
        return () => this.set.delete(fn);
    }

    send(method, params, timeoutMs) {
        return this.browser.send(method, params, this.sessionId, timeoutMs);
    }

    /** Evaluate an expression in the page; returns its value (JSON-able) or throws the page's error. */
    async eval(expression, timeoutMs) {
        const r = await this.send('Runtime.evaluate', {
            expression, returnByValue: true, awaitPromise: true, userGesture: true
        }, timeoutMs);
        if (r.exceptionDetails) {
            const d = r.exceptionDetails;
            throw new Error('in the page: ' + ((d.exception && d.exception.description) || d.text));
        }
        return r.result ? r.result.value : undefined;
    }

    async close() {
        this.browser.listeners.delete(this.sessionId);
        try { await this.browser.send('Target.closeTarget', { targetId: this.targetId }, null, 5000); } catch (e) { }
        try { await this.browser.send('Target.disposeBrowserContext', { browserContextId: this.contextId }, null, 5000); } catch (e) { }
    }
}

function killTree(proc) {
    if (!proc || proc.exitCode !== null || proc.signalCode !== null) {
        // the main process is gone; on Windows a straggler child can outlive it,
        // but it holds no window and exits when its pipe to the browser closes
        return;
    }
    try {
        if (process.platform === 'win32') {
            spawnSync('taskkill', ['/pid', String(proc.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
        } else {
            // started with detached: true, so the browser leads its own process group
            try { process.kill(-proc.pid, 'SIGKILL'); } catch (e) { proc.kill('SIGKILL'); }
        }
    } catch (e) { /* already gone */ }
}

function removeProfile(dir) {
    if (!dir || !dir.startsWith(os.tmpdir())) return; // never delete anything we did not make
    try {
        // Windows keeps files locked for a moment after the processes exit
        fs.rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
    } catch (e) { /* reported by the caller's leftover check, if anyone looks */ }
}

/**
 * Start the browser and connect.
 * @param {{exe: string, headed?: boolean, width?: number, height?: number}} opts
 */
async function launch(opts) {
    const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'hatdash-smoke-'));
    const args = [
        '--user-data-dir=' + profile,
        '--remote-debugging-port=0',
        '--no-first-run',
        '--no-default-browser-check',
        '--disable-extensions',
        '--disable-component-extensions-with-background-pages',
        '--disable-default-apps',
        '--disable-sync',
        '--disable-background-networking',   // no update checks, no safe-browsing lists: only our requests
        '--disable-component-update',
        '--disable-client-side-phishing-detection',
        '--disable-domain-reliability',
        '--metrics-recording-only',
        '--no-pings',
        '--password-store=basic',
        '--use-mock-keychain',                // macOS: no keychain prompt
        '--mute-audio',
        // tabs open side by side must all keep animating: the game runs on
        // requestAnimationFrame, which a background or hidden tab pauses
        '--disable-background-timer-throttling',
        '--disable-renderer-backgrounding',
        '--disable-backgrounding-occluded-windows',
        '--disable-features=Translate,MediaRouter,OptimizationHints,CalculateNativeWinOcclusion,AutofillServerCommunication',
        '--window-size=' + (opts.width || 1280) + ',' + (opts.height || 900)
    ];
    if (!opts.headed) args.push('--headless=new');
    // GitHub Actions' ubuntu runners (and Docker, as root) cannot start
    // Chrome's sandbox: Ubuntu 23.10+ forbids the unprivileged user namespaces
    // it uses, and Chrome refuses to sandbox as root at all. The pages we open
    // are our own, from localhost, so a test run without it is acceptable
    // there. Never on a developer's machine, where it is not needed.
    if (needsNoSandbox()) args.push('--no-sandbox');
    args.push('about:blank');

    const proc = spawn(opts.exe, args, {
        stdio: ['ignore', 'ignore', 'pipe'],
        detached: process.platform !== 'win32', // own process group, so it can be killed as a whole
        windowsHide: true
    });
    const b = new Browser(proc, profile, opts.exe);
    let spawnError = null;
    proc.on('error', (e) => { spawnError = e; });

    try {
        const portFile = path.join(profile, 'DevToolsActivePort');
        let wsUrl = null;
        for (let waited = 0; waited < 30000; waited += 50) {
            if (spawnError) throw new Error('could not start ' + opts.exe + ': ' + spawnError.message);
            if (b.exited) throw new Error('the browser exited at once. Its last words:\n' + b.stderr.trim().split('\n').slice(-8).join('\n'));
            try {
                const lines = fs.readFileSync(portFile, 'utf8').split(/\r?\n/);
                if (lines.length >= 2 && lines[0] && lines[1]) {
                    wsUrl = 'ws://127.0.0.1:' + lines[0].trim() + lines[1].trim();
                    break;
                }
            } catch (e) { /* not written yet */ }
            await sleep(50);
        }
        if (!wsUrl) throw new Error('the browser did not open its DevTools port within 30 s');
        await b.connect(wsUrl);
        return b;
    } catch (e) {
        b.killSync();
        throw e;
    }
}

module.exports = { launch, sleep, needsNoSandbox };
