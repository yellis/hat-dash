#!/usr/bin/env node
/*
 * Hat Dash - checks every mod in mods/. Run by CI on every pull request, so a
 * reviewer of a new mod starts from "the machine is happy" and only has to
 * decide whether it is fun.
 *
 *     node tools/check-mods.js
 *
 * For every mod:
 *   - it is listed in mods/index.json, and the entry matches what it registers
 *   - it loads and survives a few hundred ticks without a page (fake DOM)
 *   - it does not talk to the network or evaluate strings (mods run on the
 *     game's own origin, with access to players' local scores)
 * For gameplay mods:
 *   - no Math.random / clocks (they would make replays unverifiable)
 * For ranked gameplay mods:
 *   - the bot plays a few courses with the mod and every replay verifies
 *
 * The text scan on its own is also used by tools/try-pr.js, which applies
 * YOUR copy of these patterns to a pull request's mod files, as text, without
 * running anything from the pull request:
 *     const { scan } = require('./check-mods.js');
 *     scan(source, indexEntry)   // -> ['uses fetch()', 'line 12: ...']
 * Requiring this file runs no checks; only `node tools/check-mods.js` does.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const MODS = path.join(ROOT, 'mods');

const NEVER = [
    [/\bfetch\s*\(/, 'fetch()'], [/XMLHttpRequest/, 'XMLHttpRequest'], [/WebSocket/, 'WebSocket'],
    [/\bEventSource\b/, 'EventSource'], [/sendBeacon/, 'sendBeacon'], [/\beval\s*\(/, 'eval()'],
    [/new\s+Function\s*\(/, 'new Function()'], [/\bimport\s*\(/, 'dynamic import'],
    [/importScripts/, 'importScripts'], [/document\.cookie/, 'document.cookie'],
    [/\.innerHTML\s*=(?!\s*['"`][^'"`+$]*['"`]\s*;)/, 'innerHTML with a non-constant value (use textContent)']
];
// Ways round the list above, and other things a mod has no business doing.
// A line that really needs one says why, in a comment on that line:
//     img.src = url; // reviewed: the mod's own sprite, from the same folder
// and the reviewer reads every such line. This is a tripwire, not a sandbox:
// the control is a maintainer reading the whole file (CONTRIBUTING.md).
const SUSPICIOUS = [
    [/\b(self|window|globalThis|navigator|document|top|parent|opener|frames)\s*\[/, 'bracket access on a global (self[...] hides what is called)'],
    [/\.constructor\s*\(|\[\s*['"`]constructor['"`]\s*\]/, '.constructor(...) (that is how Function is reached without writing "Function")'],
    [/\.src\s*=(?!=)|\.href\s*=(?!=)|\.action\s*=(?!=)|\.srcset\s*=(?!=)/, 'setting src / href / action (a request to anywhere)'],
    [/\blocation(\.\w+)?\s*=(?!=)|\blocation\.(assign|replace)\s*\(|\b(top|opener|parent)\s*\.\s*location\b|\bwindow\.open\s*\(|\.opener\b/, 'navigation (location / window.open / opener)'],
    [/createElement\s*\(\s*['"`](form|script|iframe|frame|object|embed|base|meta|link|style|img|image|audio|video|source)\b/i,
        'creating an element that loads or sends things (draw on a canvas; text with textContent; CSS with game.Runner.addStyles)'],
    [/insertAdjacentHTML|outerHTML\s*=|setHTMLUnsafe|document\.write|createContextualFragment|DOMParser|srcdoc/, 'HTML from a string'],
    [/url\(\s*['"]?\s*(https?:)?\/\//i, 'a CSS url() to another host'],
    [/\b(postMessage|BroadcastChannel|SharedWorker|Worker|serviceWorker|RTCPeerConnection|WebTransport)\b/, 'talking to other contexts or the network'],
    [/\b(atob|btoa|fromCharCode|unescape)\s*\(/, 'decoding strings at run time (hidden code?)']
];
const NOT_IN_GAMEPLAY = [
    [/Math\.random/, 'Math.random (use game.rng())'], [/Date\.now|new Date\b/, 'the clock'],
    [/performance\.now/, 'the clock'],
    // implementation-defined in JavaScript: browsers may differ in the last bit, and then a replay does not verify
    [/Math\.(sin|cos|tan|asin|acos|atan|atan2|sinh|cosh|tanh|asinh|acosh|atanh|exp|expm1|log|log1p|log2|log10|pow|sqrt|cbrt|hypot)\b|\*\*/,
        'a transcendental Math function or ** (results can differ between browsers: only in drawing code, marked cosmetic-ok)'],
    [/\bMath\s*\[/, 'Math[...] (hides which function is called)']
];

/**
 * The text scan alone (no loading, no bot): what is wrong with this source
 * for this mods/index.json entry. Same rules and wording as the full check.
 * @param {string} src the mod file's text
 * @param {{gameplay?: boolean, ranked?: boolean}} entry its index.json entry
 * @returns {string[]}
 */
function scan(src, entry) {
    const errs = [];
    // comments may talk about anything
    const code = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1');
    for (const [re, what] of NEVER) if (re.test(code)) errs.push('uses ' + what);
    // line by line, so that a reviewed line can say why
    src.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' ')).split('\n').forEach((line, i) => {
        if (/\/\/\s*reviewed:\s*\S/.test(line)) return;
        const bare = line.replace(/(^|[^:'"`\\])\/\/.*$/, '$1');
        for (const [re, what] of SUSPICIOUS) if (re.test(bare)) errs.push('line ' + (i + 1) + ': ' + what);
    });
    // cosmetic parts of a gameplay mod may opt out line by line: // cosmetic-ok
    if (entry.gameplay && entry.ranked !== false) {
        // blank out block comments but keep the line numbers
        src.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' ')).split('\n').forEach((line, i) => {
            if (/cosmetic-ok/.test(line)) return;
            const bare = line.replace(/(^|[^:'"`\\])\/\/.*$/, '$1');
            for (const [re, what] of NOT_IN_GAMEPLAY) {
                if (re.test(bare)) errs.push('line ' + (i + 1) + ' uses ' + what);
            }
        });
    }

    return errs;
}

module.exports = { scan, NEVER, SUSPICIOUS, NOT_IN_GAMEPLAY };

if (require.main === module) main();

function main() {
    const { verify, botPlay, makeWorld } = require('./verify.js');
    const index = JSON.parse(fs.readFileSync(path.join(MODS, 'index.json'), 'utf8'));
    const files = fs.readdirSync(MODS).filter((f) => f.endsWith('.js'));

    let failed = 0;
    const problems = (id, list) => {
        for (const p of list) {
            failed++;
            console.error('  ✗ ' + id + ': ' + p);
        }
    };

    for (const f of files) {
        if (!index.some((m) => m.id + '.js' === f)) problems(f, ['not listed in mods/index.json']);
    }

    for (const entry of index) {
        const errs = [];
        const id = entry.id;
        const file = path.join(MODS, id + '.js');
        for (const k of ['id', 'name', 'description']) {
            if (typeof entry[k] != 'string' || !entry[k]) errs.push('index entry needs "' + k + '"');
        }
        if (typeof entry.gameplay != 'boolean') errs.push('index entry needs "gameplay": true or false');
        if (!fs.existsSync(file)) {
            problems(id, errs.concat('mods/' + id + '.js does not exist'));
            continue;
        }
        const src = fs.readFileSync(file, 'utf8');
        errs.push(...scan(src, entry));

        // load it without a page and let it run
        try {
            const g = makeWorld([]);
            vm.runInContext(src, g, { filename: id + '.js' });
            const reg = g.HatDash.mods[id];
            if (!reg) throw new Error('did not call HatDash.registerMod with id "' + id + '"');
            if (!!reg.gameplay !== entry.gameplay) errs.push('"gameplay" differs between index.json and registerMod');
            g.HatDash.enableMod(id);
            const sim = require(path.join(ROOT, 'play/js/sim.js'));
            const r = sim.prepare(g, 12345, false);
            for (let i = 0; i < 600 && !r.crashed; i++) {
                if (i % 45 == 0) r.input('J');
                r.step(g.Runner.TICK_MS);
            }
        } catch (e) {
            errs.push('threw without a page: ' + e.message);
        }

        if (entry.gameplay && entry.ranked !== false && !errs.length) {
            for (let seed = 1; seed <= 8; seed++) {
                const out = botPlay(seed * 104729, [id], 60 * 60 * 3);
                const v = verify(out.code);
                if (!v.ok) {
                    errs.push('replay does not verify (seed ' + seed * 104729 + '): ' + v.reason);
                    break;
                }
            }
        }

        if (errs.length) problems(id, errs);
        else console.log('  ✓ ' + id + (entry.gameplay ? entry.ranked === false ? ' (sandbox)' : ' (ranked)' : ' (cosmetic)'));
    }

    if (failed) {
        console.error('\n' + failed + ' problem(s)');
        process.exit(1);
    }
    console.log('\nall ' + index.length + ' mods ok');
}
