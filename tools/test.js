#!/usr/bin/env node
/*
 * Hat Dash - the one command that runs the tests.
 *
 *   node tools/test.js                  quick: a few seconds. Syntax of every script, the shape of
 *                                       mods/index.json, the golden replays (short set), unit tests.
 *   node tools/test.js --full           everything CI runs: quick + the full golden set + the
 *                                       referee's selftest + the mod check + the preview Worker test
 *   node tools/test.js --browser        also the browser smoke test (tools/smoke.js). Skipped, not
 *                                       failed, when no Chrome / Edge / Chromium is installed...
 *   node tools/test.js --require-browser  ...unless this is given (CI uses it)
 *   node tools/test.js --list [--full] [--browser]
 *                                       print the steps that would run, as JSON, and exit
 *
 * Plain-language guide: docs/TESTING.md. Same as `npm test`, `npm run test:full`,
 * `npm run test:browser`.
 *
 * Every step is a plain `node <script> [args]` child process (no shell), so
 * the same list works on Windows, macOS and Linux, and tools/try-pr.js can take
 * it from `--list` and run it inside a pull request's own copy of the repo.
 * Steps run fast-first; in --full the slow ones run side by side, so the wall
 * time is about that of the slowest (the referee's selftest). A step's output
 * is shown in full when it fails; when it passes you see its last line.
 *
 * Two small steps live in this file (`--step syntax`, `--step mods-index`):
 * they are cheap enough to do in-process, and like every step they neither
 * write files nor start processes.
 *
 * Exit code: 0 all passed (skips are fine), 1 something failed, 2 bad usage.
 * No dependencies.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const rel = (f) => path.relative(ROOT, f).split(path.sep).join('/');

// a step that takes longer than this is stuck (the selftest takes about 95 s)
const STEP_TIMEOUT_MS = 10 * 60 * 1000;

/* ------------------------------------------------------------------ */
/* Finding files                                                        */
/* ------------------------------------------------------------------ */

// where our JavaScript lives; everything else (original/, leaderboard/) is not ours to check
const SCRIPT_DIRS = ['play/js', 'mods', 'tools', 'tests', 'types', 'wardrobe', 'deploy/preview', 'deploy/soon'];

/** Every .js / .mjs / .cjs file under the script folders, skipping hidden folders, node_modules and *.tmp.js scratch files. */
function scriptFiles() {
    const out = [];
    const walk = (dir) => {
        let entries;
        try {
            entries = fs.readdirSync(dir, { withFileTypes: true });
        } catch (e) {
            return; // a folder that does not exist (yet) has nothing to check
        }
        for (const e of entries) {
            if (e.name.startsWith('.') || e.name === 'node_modules') continue;
            const full = path.join(dir, e.name);
            if (e.isDirectory()) walk(full);
            else if (/\.(m|c)?js$/.test(e.name) && !/\.tmp\.js$/.test(e.name)) out.push(full);
        }
    };
    for (const d of SCRIPT_DIRS) walk(path.join(ROOT, d));
    return out.sort();
}

/** An ES module (import/export at the top level) cannot be compiled as a plain script: `node --check` does those. */
function isModule(file) {
    if (file.endsWith('.mjs')) return true;
    if (file.endsWith('.cjs')) return false;
    return /^\s*(import\s+[\w{*'"]|export\s+(default|const|let|var|function|class|async|\{|\*))/m.test(fs.readFileSync(file, 'utf8'));
}

/** The unit tests other people write: every tests/unit/*.test.js, found by listing the folder. */
function unitTests() {
    const dir = path.join(ROOT, 'tests', 'unit');
    let names = [];
    try {
        names = fs.readdirSync(dir).filter((n) => n.endsWith('.test.js')).sort();
    } catch (e) { /* no folder yet: no unit tests */ }
    return names.map((n) => 'tests/unit/' + n);
}

/* ------------------------------------------------------------------ */
/* The steps                                                            */
/* ------------------------------------------------------------------ */

/**
 * The plan for the given options. `mode` says why a step is there:
 *   quick       every run
 *   quick-only  only without --full (--full runs a bigger version of it)
 *   full        only with --full
 *   browser     only with --browser
 * `command` is argv for node: run it as `node ...command.slice(1)`.
 * `parallel` steps run side by side after the others.
 * `skipExitCode`: this exit code means "could not run here" (skipped), not failed.
 */
function plan(opts) {
    const steps = [];
    const add = (s) => steps.push(s);
    const scripts = scriptFiles().filter((f) => !isModule(f));
    const modules = scriptFiles().filter(isModule);

    add({
        name: 'syntax',
        what: 'every script in ' + SCRIPT_DIRS.join(', ') + ' parses (' + scripts.length + ' files)',
        mode: 'quick', command: ['node', 'tools/test.js', '--step', 'syntax']
    });
    for (const f of modules) {
        add({
            name: 'syntax ' + rel(f),
            what: 'this ES module parses',
            mode: 'quick', command: ['node', '--check', rel(f)]
        });
    }
    add({
        name: 'mods index',
        what: 'mods/index.json is valid and agrees with the files in mods/',
        mode: 'quick', command: ['node', 'tools/test.js', '--step', 'mods-index']
    });
    if (!opts.full) {
        add({
            name: 'golden replays (short set)',
            what: 'saved replay codes still play out exactly as recorded',
            mode: 'quick-only', command: ['node', 'tests/golden/golden.test.js', '--quick']
        });
    }
    const units = unitTests();
    add({
        name: 'unit tests',
        what: units.length ? units.length + ' file(s) in tests/unit' : 'no tests/unit/*.test.js yet',
        mode: 'quick', command: ['node', '--test'].concat(units),
        skip: units.length ? undefined : 'no tests/unit/*.test.js files'
    });

    if (opts.full) {
        // fast-first: the order in which they are started and listed
        add({
            name: 'preview Worker test',
            what: 'the password gate in front of the private preview',
            mode: 'full', parallel: true, command: ['node', 'deploy/preview/worker.test.mjs']
        });
        add({
            name: 'coming-soon Worker test',
            what: 'the countdown and password in front of hat-dash.com until launch',
            mode: 'full', parallel: true, command: ['node', 'deploy/soon/worker.test.mjs']
        });
        add({
            name: 'golden replays (full set)',
            what: 'every saved replay code, including the ten-minute run',
            mode: 'full', parallel: true, command: ['node', 'tests/golden/golden.test.js']
        });
        add({
            name: 'mod check',
            what: 'every mod loads, matches index.json, passes the scan; ranked mods\' bot runs verify',
            mode: 'full', parallel: true, command: ['node', 'tools/check-mods.js']
        });
        add({
            name: 'referee selftest',
            what: 'bot games, forgeries, every mod and mod combination, isolation, bot league',
            mode: 'full', parallel: true, command: ['node', 'tools/verify.js', '--selftest']
        });
    }
    if (opts.browser) {
        const have = fs.existsSync(path.join(ROOT, 'tools', 'smoke.js'));
        add({
            name: 'browser smoke',
            what: 'the real pages in a headless Chrome / Edge: no errors, a short run, the result card',
            mode: 'browser', parallel: true, command: ['node', 'tools/smoke.js'],
            skipExitCode: opts.requireBrowser ? undefined : 2,
            skip: have ? undefined : 'tools/smoke.js does not exist yet'
        });
    }
    return steps;
}

/* ------------------------------------------------------------------ */
/* In-process steps                                                     */
/* ------------------------------------------------------------------ */

/** Compile (never run) every non-module script. Wrapped like a CommonJS module, which also accepts plain browser scripts. */
function stepSyntax() {
    const files = scriptFiles().filter((f) => !isModule(f));
    let bad = 0;
    for (const f of files) {
        let src = fs.readFileSync(f, 'utf8');
        if (src.startsWith('#!')) src = '//' + src.slice(2); // a shebang line is fine for node, not inside a function
        try {
            vm.compileFunction(src, ['exports', 'require', 'module', '__filename', '__dirname'], { filename: f });
        } catch (e) {
            bad++;
            // V8 puts "file:line" first in the stack of a SyntaxError
            const where = String(e.stack || '').split('\n')[0];
            console.error('  ✗ ' + rel(f) + ': ' + e.message + (where.includes(path.basename(f)) ? '\n      at ' + where : ''));
        }
    }
    if (bad) {
        console.error('\n' + bad + ' file(s) do not parse. Run `node --check <file>` on one to see the exact spot.');
        return 1;
    }
    console.log('all ' + files.length + ' scripts parse');
    return 0;
}

/**
 * The cheap part of tools/check-mods.js: mods/index.json is valid JSON of the
 * right shape, and it and the files in mods/ agree. No mod is loaded or run.
 */
function stepModsIndex() {
    const dir = path.join(ROOT, 'mods');
    const errs = [];
    let index;
    try {
        index = JSON.parse(fs.readFileSync(path.join(dir, 'index.json'), 'utf8'));
    } catch (e) {
        console.error('  ✗ mods/index.json is not valid JSON: ' + e.message);
        return 1;
    }
    if (!Array.isArray(index)) {
        console.error('  ✗ mods/index.json must be a list ([ ... ]) of mods');
        return 1;
    }
    const seen = new Set();
    index.forEach((m, i) => {
        const who = (m && typeof m.id == 'string' && m.id) || 'entry #' + (i + 1);
        if (!m || typeof m != 'object' || Array.isArray(m)) return errs.push(who + ': must be an object { "id": ..., ... }');
        if (typeof m.id != 'string' || !/^[a-z0-9-]{1,40}$/.test(m.id)) errs.push(who + ': "id" must be lower-case letters, digits and dashes (it goes in replay codes)');
        if (seen.has(m.id)) errs.push(who + ': listed twice');
        seen.add(m.id);
        for (const k of ['name', 'description']) {
            if (typeof m[k] != 'string' || !m[k].trim()) errs.push(who + ': needs "' + k + '" (text)');
        }
        if ('author' in m && typeof m.author != 'string') errs.push(who + ': "author" must be text');
        if (typeof m.gameplay != 'boolean') errs.push(who + ': needs "gameplay": true or false');
        for (const k of ['ranked', 'default', 'hidden']) {
            if (k in m && typeof m[k] != 'boolean') errs.push(who + ': "' + k + '" must be true or false');
        }
        if (m.ranked === true && m.gameplay !== true) errs.push(who + ': "ranked" only means something for a gameplay mod');
        if (typeof m.id == 'string') {
            const file = path.join(dir, m.id + '.js');
            if (!fs.existsSync(file)) errs.push(who + ': mods/' + m.id + '.js does not exist');
            // a cheap hint only (the mod is not run here; tools/check-mods.js checks what it really registers)
            else if (!new RegExp('[\'"`]' + m.id + '[\'"`]').test(fs.readFileSync(file, 'utf8'))) {
                errs.push(who + ': mods/' + m.id + '.js never mentions \'' + m.id + '\' (it must register that id)');
            }
        }
    });
    for (const f of fs.readdirSync(dir).filter((n) => n.endsWith('.js') && !n.endsWith('.tmp.js'))) {
        if (!seen.has(f.slice(0, -3))) errs.push(f + ': not listed in mods/index.json');
    }
    if (errs.length) {
        for (const e of errs) console.error('  ✗ ' + e);
        console.error('\n' + errs.length + ' problem(s). The fields are explained in mods/README.md.');
        return 1;
    }
    const ranked = index.filter((m) => m.gameplay && m.ranked !== false).length;
    console.log(index.length + ' mods listed, all present (' + ranked + ' ranked gameplay)');
    return 0;
}

/* ------------------------------------------------------------------ */
/* Running steps                                                        */
/* ------------------------------------------------------------------ */

/** Run one step as a child node process; resolves { status: 'pass'|'fail'|'skip', seconds, output, note }. */
function runStep(step) {
    if (step.skip) return Promise.resolve({ status: 'skip', seconds: 0, output: '', note: step.skip });
    const started = Date.now();
    return new Promise((resolve) => {
        let output = '';
        let child;
        try {
            child = spawn(process.execPath, step.command.slice(1), {
                cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true
            });
        } catch (e) {
            resolve({ status: 'fail', seconds: 0, output: 'could not start: ' + e.message, note: '' });
            return;
        }
        // stdout and stderr in the order they arrive, so an error sits next to what led to it
        child.stdout.on('data', (d) => { output += d; });
        child.stderr.on('data', (d) => { output += d; });
        const timer = setTimeout(() => {
            output += '\n(stopped: still running after ' + STEP_TIMEOUT_MS / 60000 + ' minutes)';
            child.kill();
        }, STEP_TIMEOUT_MS);
        child.on('error', (e) => { output += '\ncould not start: ' + e.message; });
        child.on('close', (code, signal) => {
            clearTimeout(timer);
            const seconds = (Date.now() - started) / 1000;
            let last = output.trim().split(/\r?\n/).filter((l) => l.trim()).pop() || '';
            // node's test runner (TAP) ends with timings: its counts say more
            const tap = /^# pass (\d+)$/m.exec(output);
            if (tap) last = tap[1] + ' tests passed' + (/^# skipped [1-9]/m.test(output) ? ' (some skipped)' : '');
            if (code === 0) resolve({ status: 'pass', seconds, output, note: last.trim() });
            else if (step.skipExitCode != null && code === step.skipExitCode) resolve({ status: 'skip', seconds, output, note: last.trim() });
            else resolve({ status: 'fail', seconds, output, note: signal ? 'killed (' + signal + ')' : 'exit code ' + code });
        });
    });
}

const MARK = { pass: '✓', fail: '✗', skip: '-' };
const WORD = { pass: 'pass', fail: 'FAIL', skip: 'skipped' };
const clip = (s, n) => (s.length > n ? s.slice(0, n - 1) + '…' : s);

function report(step, r) {
    console.log('  ' + MARK[r.status] + ' ' + step.name + '  (' + r.seconds.toFixed(1) + ' s)' + (r.note ? '  ' + clip(r.note, 100) : ''));
    if (r.status === 'fail') {
        const cmd = step.command.join(' ');
        console.log('\n----- output of ' + step.name + ' (' + cmd + ') -----');
        console.log(r.output.replace(/\s+$/, ''));
        console.log('----- end of ' + step.name + ' -----\n');
    }
}

async function main() {
    const args = process.argv.slice(2);

    if (args[0] === '--step') {
        const which = { syntax: stepSyntax, 'mods-index': stepModsIndex }[args[1]];
        if (!which) {
            console.error('unknown step: ' + args[1]);
            process.exit(2);
        }
        process.exit(which());
    }

    const known = ['--full', '--browser', '--require-browser', '--list', '--help', '-h'];
    const unknown = args.filter((a) => !known.includes(a));
    if (unknown.length || args.includes('--help') || args.includes('-h')) {
        if (unknown.length) console.error('unknown option: ' + unknown.join(' '));
        console.error('usage: node tools/test.js [--full] [--browser] [--require-browser] [--list]   (docs/TESTING.md)');
        process.exit(unknown.length ? 2 : 0);
    }
    const opts = {
        full: args.includes('--full'),
        browser: args.includes('--browser') || args.includes('--require-browser'),
        requireBrowser: args.includes('--require-browser')
    };
    const steps = plan(opts);

    if (args.includes('--list')) {
        console.log(JSON.stringify({ root: ROOT, options: opts, steps }, null, 2));
        return;
    }

    const started = Date.now();
    console.log('Hat Dash tests: ' + (opts.full ? 'full' : 'quick') + (opts.browser ? ' + browser' : '') +
        ' (' + steps.length + ' steps, docs/TESTING.md)\n');
    const results = new Map();

    // the quick steps one after the other, fast-first: a syntax error shows up in a second
    for (const s of steps.filter((x) => !x.parallel)) {
        const r = await runStep(s);
        results.set(s, r);
        report(s, r);
    }

    // the slow ones side by side; each is reported when it finishes
    const slow = steps.filter((x) => x.parallel);
    if (slow.length) {
        console.log('\n  running side by side: ' + slow.map((s) => s.name).join(', ') + ' ...');
        await Promise.all(slow.map((s) => runStep(s).then((r) => {
            results.set(s, r);
            report(s, r);
        })));
    }

    // the summary table, in plan order
    const width = Math.max(...steps.map((s) => s.name.length), 4);
    console.log('\n  ' + 'step'.padEnd(width) + '  result    time');
    console.log('  ' + '-'.repeat(width) + '  -------  ------');
    for (const s of steps) {
        const r = results.get(s);
        console.log('  ' + s.name.padEnd(width) + '  ' + (MARK[r.status] + ' ' + WORD[r.status]).padEnd(9) + ' ' +
            (r.seconds.toFixed(1) + ' s').padStart(6) + (r.status === 'skip' ? '  ' + clip(r.note, 70) : ''));
    }
    const failed = steps.filter((s) => results.get(s).status === 'fail');
    const skipped = steps.filter((s) => results.get(s).status === 'skip');
    const total = ((Date.now() - started) / 1000).toFixed(1);
    console.log('');
    if (failed.length) {
        console.log('✗ ' + failed.length + ' step(s) failed: ' + failed.map((s) => s.name).join(', ') + '  (' + total + ' s)');
        console.log('  Their full output is above. What each step means, and what to do: docs/TESTING.md');
        process.exitCode = 1;
    } else {
        console.log('✓ all ' + (steps.length - skipped.length) + ' steps passed' + (skipped.length ? ', ' + skipped.length + ' skipped' : '') +
            '  (' + total + ' s)' + (opts.full ? '' : '. Before a pull request: node tools/test.js --full'));
    }
}

main().catch((e) => {
    console.error(e && e.stack || e);
    process.exit(1);
});
