#!/usr/bin/env node
/*
 * Hat Dash - the browser smoke test.
 *
 *   node tools/smoke.js                  serve this checkout, test it in headless Chrome/Edge/Chromium
 *   node tools/smoke.js --only wardrobe  only the checks whose name contains "wardrobe"
 *   node tools/smoke.js --root <folder>  serve and test another folder (a pull request's worktree)
 *   node tools/smoke.js --url <base>     test a server that is already running (http://localhost:8777/)
 *   node tools/smoke.js --headed         show the browser window
 *   node tools/smoke.js --keep           on a failure, leave the browser (and server) open until Ctrl+C
 *   node tools/smoke.js --json           machine-readable result on stdout
 *
 * Exit code: 0 all passed, 1 something failed, 2 no browser found (the test
 * runner reports that as "skipped").
 *
 * What it does. It opens every page and every play mode (each mod alone,
 * read from mods/index.json at run time) in a real browser, in a fresh tab
 * with its own storage, and fails on an uncaught exception, console.error, a
 * failed or blocked request, a request to any other host, or a
 * Content-Security-Policy violation. Then it plays: real key presses (and,
 * on a touch-emulated tab, real taps), a few jumps, a crash, and the result
 * card. The replay code the page made is played again here by the referee
 * (tools/verify.js), which must agree with the browser.
 *
 * No install, no dependencies: it uses a Chrome-family browser that is
 * already on the machine (or CHROME_PATH), and talks to it over the Chrome
 * DevTools Protocol with Node 22's built-in WebSocket. The pieces are in
 * tests/smoke/: find-browser.js, browser.js (start, talk, clean up),
 * watch.js (what counts as an error).
 */
'use strict';

const path = require('path');
const { findBrowser, howToPoint } = require('../tests/smoke/find-browser.js');
const { launch, sleep } = require('../tests/smoke/browser.js');
const { watch } = require('../tests/smoke/watch.js');
const { serve } = require('../tests/lib/static-server.js');
// the referee from the checkout this script is in, never from the folder under test
const referee = require('./verify.js');

/*
 * Known, harmless noise. Keep it short; every entry says why. A problem that
 * matches is not a failure (it is still listed with --json, as allowedBecause).
 */
const ALLOW = [
    {
        // original/Game.html is the 2020 page as it was, kept for the museum.
        // It loads jQuery from code.jquery.com (with an integrity hash) and has
        // no CSP. The smoke test never uses the network, so that one request is
        // refused, and the page's own scripts then fail on `$`. What still
        // counts as a failure there: a missing local file (the copy is
        // incomplete), any other host, any other error.
        page: /\/original\//, kind: 'external',
        match: /^request to another host .* https:\/\/code\.jquery\.com\/jquery-3\.5\.1\.min\.js$/,
        why: 'the 2020 original loads jQuery from its CDN; offline here by design'
    },
    {
        page: /\/original\//, kind: 'exception',
        match: /^ReferenceError: \$ is not defined/,
        why: 'follows from the refused jQuery request above'
    },
    {
        // play/js/config.js points the play page at the hosted leaderboard
        // (api.hat-dash.com for courses, board.hat-dash.com for the board).
        // The smoke test stays offline, so those requests are refused and the
        // page carries on as it does when the server is down. Any other host
        // is still a failure.
        page: /\/play\//, kind: 'external',
        match: /^request to another host .* https:\/\/(api|board)\.hat-dash\.com\//,
        why: 'the hosted leaderboard named in play/js/config.js; offline here by design'
    },
    {
        // The home page shows the top five from the published board file
        // (board.hat-dash.com only; it never talks to api.hat-dash.com).
        // Refused here like the play page's, and the panel then shows its
        // "cannot reach the board" line. Any other host is still a failure.
        page: /^https?:\/\/[^/]+\/(index\.html)?([?#]|$)/, kind: 'external',
        match: /^request to another host .* https:\/\/board\.hat-dash\.com\//,
        why: 'the home page reads the published leaderboard file; offline here by design'
    },
    {
        // Two pages name no <link rel="icon">: the 2020 original (as it was)
        // and the museum's one-line redirect to the play page. For those the
        // browser guesses /favicon.ico, which the site does not have. Every
        // other page names its icon, and a 404 there is still a failure.
        page: /\/(original|museum)\//, kind: 'http',
        match: /^HTTP 404 .*\/favicon\.ico$/,
        why: 'a page that names no icon makes the browser guess /favicon.ico'
    }
];

// ---------------------------------------------------------------- arguments
function parseArgs(argv) {
    const o = { only: [], root: null, url: null, headed: false, keep: false, json: false, jobs: 6 };
    for (let i = 0; i < argv.length; i++) {
        const a = argv[i];
        const next = () => {
            if (i + 1 >= argv.length) usage('missing value after ' + a);
            return argv[++i];
        };
        if (a === '--only') o.only.push(next());
        else if (a === '--root') o.root = path.resolve(next());
        else if (a === '--url') o.url = next();
        else if (a === '--headed') o.headed = true;
        else if (a === '--keep') o.keep = true;
        else if (a === '--json') o.json = true;
        else if (a === '--jobs') o.jobs = Math.max(1, Number(next()) || 1);
        else if (a === '-h' || a === '--help') usage();
        else usage('unknown option ' + a);
    }
    if (o.url && o.root) usage('--url and --root do not go together');
    if (o.url && !/\/$/.test(o.url)) o.url += '/';
    return o;
}

function usage(problem) {
    if (problem) console.error(problem);
    console.error('usage: node tools/smoke.js [--only <text>] [--root <folder> | --url <base>] [--headed] [--keep] [--json] [--jobs <n>]');
    process.exit(problem ? 1 : 0);
}

// -------------------------------------------------------------- the checks
/*
 * A check is { name, run(ctx) }. ctx.open(path, opts) opens a fresh tab
 * (watched from before the first byte) and waits for it to settle; anything
 * the watcher saw, plus ctx.fail(...), makes the check fail.
 */
function buildChecks(index) {
    const checks = [];
    const page = (name, rel, extra) => checks.push({
        name, run: async (ctx) => {
            const t = await ctx.open(rel);
            if (extra) await extra(ctx, t);
        }
    });

    // the pages
    page('page /', '');
    page('page /play/', 'play/', playReady);
    page('page /wardrobe/', 'wardrobe/');
    page('page /history/', 'history/');
    page('page /credits/', 'credits/');
    page('page /years/', 'years/');
    page('page /privacy/', 'privacy/');
    page('page /museum/', 'museum/', async (ctx, t) => {
        // a meta refresh to the play page with the cheat museum switched on
        await playReady(ctx, t);
        await expectMods(ctx, t, ['cheat-museum']);
    });
    page('page /original/Game.html', 'original/Game.html', async (ctx, t) => {
        // the page itself and its local files are there
        const ok = await t.tab.eval('!!document.querySelector("#hd") && document.images.length > 0 && ' +
            'Array.from(document.images).every(function (i) { return i.complete && i.naturalWidth > 0; })');
        if (!ok) ctx.fail('the 2020 page is missing its game area or an image');
    });

    // the play modes
    page('play ?plain', 'play/?plain', playReady);
    page('play ?daily', 'play/?daily', playReady);
    page('play ?seed=smoke', 'play/?seed=smoke', playReady);
    page('play ?look=2020', 'play/?look=2020', playReady);
    for (const m of index) {
        page('mod ' + m.id, 'play/?mods=' + encodeURIComponent(m.id), async (ctx, t) => {
            await playReady(ctx, t);
            await expectMods(ctx, t, [m.id]);
        });
    }
    const ranked = index.filter((m) => m.gameplay && m.ranked !== false).map((m) => m.id);
    if (ranked.length >= 2) {
        // two that change the rules in different ways, if they are there
        const pair = ['hard-hat', 'nine-lives'].every((id) => ranked.includes(id)) ? ['hard-hat', 'nine-lives'] : ranked.slice(0, 2);
        page('mods ' + pair.join('+'), 'play/?mods=' + pair.join(','), async (ctx, t) => {
            await playReady(ctx, t);
            await expectMods(ctx, t, pair);
        });
    }
    checks.push({
        name: 'play ?race=<replay code>',
        after: ['run keyboard ?seed=smoke&plain'],
        run: async (ctx) => {
            // the code the keyboard run just made, or (with --only) one the referee's bot makes
            const code = ctx.shared.keyboardCode ||
                referee.botPlay(0x5eed, [], 60, () => null).code;
            const t = await ctx.open('play/?race=' + encodeURIComponent(code));
            await playReady(ctx, t);
            const bad = await t.tab.eval('!!HatDash.badRaceLink');
            if (bad) ctx.fail('the page called the race link damaged: ' + code);
        }
    });

    // playing
    checks.push({
        name: 'run keyboard ?seed=smoke&plain',
        run: async (ctx) => {
            const code = await scriptedRun(ctx, 'play/?seed=smoke&plain', { touch: false });
            if (code) ctx.shared.keyboardCode = code;
        }
    });
    checks.push({
        name: 'run keyboard ?seed=smoke (default look)',
        run: (ctx) => scriptedRun(ctx, 'play/?seed=smoke', { touch: false })
    });
    checks.push({
        name: 'run touch ?seed=smoke&plain',
        run: (ctx) => scriptedRun(ctx, 'play/?seed=smoke&plain', { touch: true })
    });
    checks.push({ name: 'cheat code and shortcuts list', run: cheatAndShortcuts });
    checks.push({ name: 'wardrobe: wear a hat', run: wardrobeWear });
    return checks;
}

/** The play page booted: a Runner, the mods index, the canvas. */
async function playReady(ctx, t) {
    const ok = await waitFor(t.tab, 'window.Runner && Runner.instance_ && Runner.instance_.canvas && ' +
        'window.HatDash && Array.isArray(HatDash.enabledMods) && !!document.querySelector(".runner-canvas")', 10000);
    if (!ok) ctx.fail('the game did not start up (no Runner.instance_ or no canvas after 10 s)');
}

async function expectMods(ctx, t, ids) {
    const on = await t.tab.eval('HatDash.enabledMods.slice()');
    const missing = ids.filter((id) => !on.includes(id));
    if (missing.length) ctx.fail('mod not switched on: ' + missing.join(', ') + ' (on: ' + on.join(', ') + ')');
}

/** Poll an expression in the page until it is truthy. Waits on page state, never on a fixed sleep alone. */
async function waitFor(tab, expr, timeoutMs) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
        try {
            if (await tab.eval('!!(' + expr + ')')) return true;
        } catch (e) { /* not there yet */ }
        await sleep(40);
    }
    return false;
}

// keys as the CDP wants them: key, code, Windows virtual key code (= the page's keyCode)
const KEYS = {
    Space: { key: ' ', code: 'Space', windowsVirtualKeyCode: 32, text: ' ' },
    '?': { key: '?', code: 'Slash', windowsVirtualKeyCode: 191, text: '?', modifiers: 8 /* Shift */ }
};
function letterKey(ch) {
    const up = ch.toUpperCase();
    return { key: ch.toLowerCase(), code: 'Key' + up, windowsVirtualKeyCode: up.charCodeAt(0), text: ch.toLowerCase() };
}
async function keyDown(tab, k) {
    await tab.send('Input.dispatchKeyEvent', Object.assign({ type: 'keyDown', nativeVirtualKeyCode: k.windowsVirtualKeyCode }, k));
}
async function keyUp(tab, k) {
    const up = Object.assign({ type: 'keyUp', nativeVirtualKeyCode: k.windowsVirtualKeyCode }, k);
    delete up.text;
    await tab.send('Input.dispatchKeyEvent', up);
}
async function press(tab, k) {
    await keyDown(tab, k);
    await keyUp(tab, k);
}

/** Where to tap on a touch tab: the jump pad under the game (it feeds the runner exactly like the canvas). */
async function padPoint(tab) {
    return tab.eval('(function () { var p = document.querySelector(".jump-pad"); if (!p) return null;' +
        ' p.scrollIntoView({ block: "center" }); var r = p.getBoundingClientRect();' +
        ' return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }; })()');
}
async function touchStart(tab, pt) {
    await tab.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: pt.x, y: pt.y, id: 1 }] });
}
async function touchEnd(tab) {
    await tab.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}

/**
 * Start with Space (or a tap), jump a few times, then let the unicorn run
 * into something. Check the result card, the page's own referee check, and
 * the referee here. Returns the replay code.
 */
async function scriptedRun(ctx, rel, opts) {
    const t = await ctx.open(rel, { touch: opts.touch });
    await playReady(ctx, t);
    if (ctx.failed()) return null;
    const tab = t.tab;
    const R = 'Runner.instance_';

    let pt = null;
    if (opts.touch) {
        pt = await padPoint(tab);
        if (!pt) { ctx.fail('no jump pad on a touch screen'); return null; }
    }
    const down = () => (opts.touch ? touchStart(tab, pt) : keyDown(tab, KEYS.Space));
    const up = () => (opts.touch ? touchEnd(tab) : keyUp(tab, KEYS.Space));

    // start
    await down();
    if (!await waitFor(tab, R + '.playing', 5000)) {
        await up();
        ctx.fail((opts.touch ? 'a tap' : 'Space') + ' did not start the game');
        return null;
    }
    await up();
    // a few jumps, each one after the last has landed
    for (let i = 0; i < 3; i++) {
        if (!await waitFor(tab, R + '.crashed || (!' + R + '.tRex.jumping && ' + R + '.playingIntro !== true)', 5000)) break;
        if (await tab.eval(R + '.crashed')) break;
        await down();
        await waitFor(tab, R + '.tRex.jumping || ' + R + '.crashed', 2000);
        await up();
    }
    // hands off: the next hat ends it
    if (!await waitFor(tab, R + '.crashed', 45000)) {
        ctx.fail('the unicorn did not crash within 45 s of the last input');
        return null;
    }
    if (!await waitFor(tab, '!document.getElementById("result").hidden && HatDash.lastCode', 5000)) {
        ctx.fail('no result card after the crash');
        return null;
    }
    const card = await tab.eval('({ code: HatDash.lastCode, score: document.getElementById("result-score").textContent,' +
        ' verdict: document.getElementById("result-verdict").textContent,' +
        ' visible: (function (e) { var r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; })(document.getElementById("result")),' +
        ' tainted: !!HatDash.tainted })');
    const parts = String(card.code).split(':');
    const where = { url: t.url };
    if (!card.visible) ctx.fail('the result card is not visible', where);
    if (parts[0] !== 'HD1' || parts.length < 7) ctx.fail('HatDash.lastCode is not a replay code: ' + card.code, where);
    if (String(Number(card.score)) !== parts[3]) ctx.fail('the card shows score ' + card.score + ' but the replay code says ' + parts[3] + ' (' + card.code + ')', where);
    if (card.tainted) ctx.fail('a plain run came out tainted', where);
    if (parts[4] !== (opts.touch ? '1' : '0')) ctx.fail('the replay code\'s touch flag is ' + parts[4] + ', expected ' + (opts.touch ? 1 : 0) + ' (' + card.code + ')', where);

    // the page's own check: the ghost worker re-runs the code and logs the 2020 line
    const line = await t.w.waitConsole(/Is Game Suspect \|/, 15000);
    if (!line) ctx.fail('the page never logged its "Is Game Suspect" line (the ghost worker did not answer)', where);
    else if (!/Is Game Suspect \| false/.test(line.text)) ctx.fail('the page\'s referee check flagged the run: ' + line.text + ' (' + card.code + ')', where);

    // and the referee here must agree with the browser
    let v;
    try {
        v = referee.verify(card.code);
    } catch (e) {
        v = { ok: false, reason: 'verify threw: ' + e.message };
    }
    if (!v.ok) ctx.fail('tools/verify.js rejects the code the browser made: ' + (v.reason || JSON.stringify(v)) + '\n  ' + card.code, where);
    ctx.note('score ' + card.score + ', ' + parts[2] + ' ticks');
    return card.code;
}

/** Type a cosmetic cheat code (nothing may break, the run stays clean), then "?" opens the shortcuts list. */
async function cheatAndShortcuts(ctx) {
    const t = await ctx.open('play/?seed=smoke&plain');
    await playReady(ctx, t);
    const tab = t.tab;
    await tab.eval('document.activeElement && document.activeElement.blur && document.activeElement.blur(), true');
    for (const ch of 'MEGAHAT') await press(tab, letterKey(ch));
    const on = await waitFor(tab, '/MEGAHAT|Mega|Cheat on/i.test(document.getElementById("toasts").textContent)', 4000);
    if (!on) ctx.fail('typing MEGAHAT did not switch the cheat on (no toast)');
    if (await tab.eval('!!HatDash.tainted')) ctx.fail('a cosmetic cheat code tainted the run');
    await sleep(100);
    await press(tab, KEYS['?']);
    if (!await waitFor(tab, '(function (d) { return d && d.open; })(document.getElementById("ui-keys"))', 3000)) {
        ctx.fail('pressing ? did not open the keyboard shortcuts dialog');
    }
}

/** The Wardrobe: the hat grid has hats, and wearing one draws on the canvas. */
async function wardrobeWear(ctx) {
    const t = await ctx.open('wardrobe/');
    const tab = t.tab;
    if (!await waitFor(tab, 'document.querySelectorAll("#hat-grid .hat-btn:not(.locked)").length > 0', 8000)) {
        ctx.fail('the hat grid has no hats to wear');
        return;
    }
    const n = await tab.eval('document.querySelectorAll("#hat-grid .hat-btn").length');
    const snap = 'document.getElementById("stage").toDataURL()';
    const before = await tab.eval(snap);
    await tab.eval('document.querySelector("#hat-grid .hat-btn:not(.locked)").click(), true');
    if (!await waitFor(tab, '!document.querySelector("#layer-list .layer-empty")', 3000)) ctx.fail('wearing a hat added no layer');
    if (!await waitFor(tab, snap + ' !== ' + JSON.stringify(before), 3000)) ctx.fail('wearing a hat drew nothing on the canvas');
    ctx.note(n + ' hats in the grid');
}

// ------------------------------------------------------------------ running
async function main() {
    const opts = parseArgs(process.argv.slice(2));
    const started = Date.now();
    const out = (s) => { if (!opts.json) process.stdout.write(s + '\n'); };

    const found = findBrowser();
    if (!found.path) {
        const line = 'Browser smoke test: ' + (found.problem
            ? found.problem + ' Point it at a Chrome, Edge or Chromium executable, or unset it to look in the usual places.'
            : 'no Chrome, Edge or Chromium found. ' + howToPoint());
        if (opts.json) process.stdout.write(JSON.stringify({ ok: false, skipped: true, reason: line }) + '\n');
        else console.error(line);
        return 2;
    }

    let server = null;
    let browser = null;
    let keepAlive = false;
    const cleanup = () => {
        if (keepAlive) return;
        if (browser) browser.killSync();
        if (server) { try { server.server.close(); if (server.server.closeAllConnections) server.server.closeAllConnections(); } catch (e) { } }
    };
    const onSignal = (sig) => {
        keepAlive = false;
        cleanup();
        process.exit(sig === 'SIGINT' ? 130 : 143);
    };
    ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGBREAK'].forEach((s) => { try { process.on(s, onSignal); } catch (e) { } });
    process.on('exit', () => { keepAlive = false; cleanup(); });

    try {
        let base;
        if (opts.url) {
            base = opts.url;
        } else {
            server = await serve(opts.root || path.join(__dirname, '..'), { port: 0 });
            base = server.url;
        }
        const origin = new URL(base).origin;

        // the mods are whatever the folder under test lists
        let index;
        try {
            const r = await fetch(base + 'mods/index.json');
            index = await r.json();
            if (!Array.isArray(index)) throw new Error('not a list');
        } catch (e) {
            out('✗ mods/index.json could not be read from ' + base + ': ' + e.message);
            return 1;
        }

        let checks = buildChecks(index);
        if (opts.only.length) checks = checks.filter((c) => opts.only.some((s) => c.name.includes(s)));
        if (!checks.length) {
            out('No check matches --only ' + opts.only.join(', '));
            return 1;
        }

        browser = await launch({ exe: found.path, headed: opts.headed });
        out('Browser smoke test: ' + checks.length + (checks.length == 1 ? ' check, ' : ' checks, ') + path.basename(found.path) + ' (' + found.how + '), ' + base);

        const shared = {};
        const results = [];
        const byName = new Map();
        const runOne = async (check) => {
            const res = { name: check.name, ok: true, ms: 0, problems: [], notes: [] };
            const t0 = Date.now();
            const tabs = [];
            const extra = [];
            const ctx = {
                shared,
                fail: (message, more) => extra.push(Object.assign({ kind: 'check', message }, more || {})),
                failed: () => extra.length > 0 || tabs.some((t) => t.w.problems.length > 0),
                note: (s) => res.notes.push(s),
                open: async (rel, o) => {
                    o = o || {};
                    const tab = await browser.newTab();
                    const w = await watch(tab, { origin, allow: ALLOW });
                    await tab.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
                    if (o.touch) {
                        // what the page asks: (hover: none) and (pointer: coarse)
                        await tab.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
                        await tab.send('Emulation.setEmulatedMedia', {
                            features: [{ name: 'pointer', value: 'coarse' }, { name: 'hover', value: 'none' },
                                { name: 'any-pointer', value: 'coarse' }, { name: 'any-hover', value: 'none' }]
                        });
                    }
                    const t = { tab, w, url: base + rel };
                    tabs.push(t);
                    const nav = await tab.send('Page.navigate', { url: base + rel });
                    if (nav.errorText) w.fail('could not open the page: ' + nav.errorText, { url: base + rel });
                    await w.settle();
                    return t;
                }
            };
            try {
                await withTimeout(check.run(ctx), 90000, 'the check took longer than 90 s');
            } catch (e) {
                extra.push({ kind: 'check', message: 'the check itself failed: ' + (e && e.message) });
            }
            res.allowed = [];
            for (const t of tabs) {
                for (const p of t.w.problems) res.problems.push(p);
                for (const p of t.w.allowed) res.allowed.push(p);
            }
            res.problems = res.problems.concat(extra);
            res.ok = res.problems.length === 0;
            res.url = tabs.length ? tabs[0].url : null;
            res.ms = Date.now() - t0;
            if (!(opts.keep && !res.ok)) await Promise.all(tabs.map((t) => t.tab.close()));
            byName.set(check.name, res);
            report(res);
            return res;
        };
        const report = (res) => {
            if (opts.json) return;
            const secs = (res.ms / 1000).toFixed(1) + ' s';
            out((res.ok ? '✓ ' : '✗ ') + res.name + '  ' + secs + (res.notes.length ? '  (' + res.notes.join('; ') + ')' : ''));
            if (!res.ok) {
                out('    ' + res.url);
                for (const p of res.problems) {
                    const where = p.url ? '  at ' + p.url + (p.line ? ':' + p.line : '') : '';
                    out('    [' + p.kind + '] ' + String(p.message).replace(/\n/g, '\n      ') + where);
                }
            }
        };

        // a small pool; checks that need another's result wait for it
        const queue = checks.slice();
        const names = new Set(checks.map((c) => c.name));
        const running = new Set();
        await new Promise((resolve) => {
            const pump = () => {
                while (running.size < opts.jobs && queue.length) {
                    const i = queue.findIndex((c) => !(c.after || []).some((n) => names.has(n) && !byName.has(n)));
                    if (i < 0) break;
                    const c = queue.splice(i, 1)[0];
                    const p = runOne(c).then((r) => { results.push(r); running.delete(p); pump(); });
                    running.add(p);
                }
                if (!queue.length && !running.size) resolve();
            };
            pump();
        });

        const failed = results.filter((r) => !r.ok);
        const secs = ((Date.now() - started) / 1000).toFixed(1);
        if (opts.json) {
            process.stdout.write(JSON.stringify({
                ok: failed.length === 0, passed: results.length - failed.length, failed: failed.length, seconds: Number(secs),
                base, browser: found.path, profile: browser.profile,
                checks: checks.map((c) => byName.get(c.name))
            }, null, 2) + '\n');
        } else {
            out('');
            out(failed.length ? '✗ ' + failed.length + ' of ' + results.length + ' checks failed (' + secs + ' s)'
                : '✓ all ' + results.length + ' checks passed (' + secs + ' s)');
        }

        if (failed.length && opts.keep) {
            keepAlive = true;
            if (!opts.json) {
                out('--keep: the browser is still open (pid ' + browser.proc.pid + '), serving ' + base +
                    '. The failed tabs are left as they were' + (opts.headed ? '' : ' (add --headed to see them)') + '. Ctrl+C closes everything.');
            }
            await new Promise(() => setInterval(() => { }, 1 << 30));
        }
        return failed.length ? 1 : 0;
    } finally {
        if (!keepAlive) {
            if (browser) await browser.close();
            if (server) await server.close();
        }
    }
}

function withTimeout(p, ms, message) {
    let t;
    return Promise.race([p, new Promise((_, reject) => { t = setTimeout(() => reject(new Error(message)), ms); })])
        .finally(() => clearTimeout(t));
}

if (require.main === module) {
    main().then((code) => { process.exitCode = code; }, (e) => {
        console.error('Browser smoke test could not run: ' + (e && e.stack || e));
        process.exitCode = 1;
    });
}

module.exports = { ALLOW, parseArgs };
