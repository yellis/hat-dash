/*
 * Hat Dash - golden replays: saved replay codes must play out exactly as they
 * did when they were recorded.
 *
 *   node tests/golden/golden.test.js           every case (about two seconds)
 *   node tests/golden/golden.test.js --quick   the short set that `node tools/test.js` runs
 *   node --test tests/golden/golden.test.js    the same as the first, under node's test runner
 *
 * A score on a leaderboard is a replay code that the referee (tools/verify.js)
 * plays again, tick by tick, through the engine. If a change to the engine or
 * to a gameplay mod makes a run play out even one tick differently, every
 * code recorded before it stops verifying. The cases in replays.json were
 * recorded by the built-in bot (tests/golden/regen.js); here each one goes
 * through the real referee, and must end on the same tick with the same score.
 *
 * Also checked: Runner.ENGINE_VERSION is the one the file was recorded with,
 * and every ranked gameplay mod in mods/index.json has at least one case.
 *
 * When this fails, read docs/TESTING.md, "When a golden replay fails".
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const { verify, makeWorld } = require(path.join(ROOT, 'tools', 'verify.js'));
const data = JSON.parse(fs.readFileSync(path.join(__dirname, 'replays.json'), 'utf8'));
const index = JSON.parse(fs.readFileSync(path.join(ROOT, 'mods', 'index.json'), 'utf8'));
const quick = process.argv.includes('--quick');

const DOC = 'docs/TESTING.md, "When a golden replay fails"';
const cases = quick ? data.cases.filter((c) => c.quick) : data.cases;

// The test runner's report is long-winded when it is not on a terminal (and
// tools/test.js reads it through a pipe), so the essentials are repeated in
// plain words at the very end of the output.
const problems = [];
const diverged = [];
process.on('exit', () => {
    if (!problems.length && !diverged.length) return;
    const out = [''];
    if (problems.length) out.push('===== golden replays =====', ...problems.map((p) => '  ✗ ' + p), '  (' + DOC + ')', '');
    if (diverged.length) {
        out.push('===== ' + diverged.length + ' of ' + cases.length + ' golden replays no longer play out as recorded =====');
        for (const d of diverged) out.push('  ✗ ' + d.c.name + ': ' + d.now);
        out.push('', 'First one, to reproduce: node tools/verify.js "' + diverged[0].c.code + '"', '',
            'This change alters how runs play out, so scores already on the leaderboards would stop verifying.',
            'Undo it; if it is meant, read ' + DOC + ' first.', '');
    }
    console.error(out.join('\n'));
});

test('Runner.ENGINE_VERSION is the one the golden replays were recorded with', () => {
    // read from a real world, as the referee builds it, not by parsing engine.js
    const now = makeWorld([]).Runner.ENGINE_VERSION;
    if (now !== data.engineVersion) problems.push('ENGINE_VERSION is ' + now + ', the goldens were recorded with ' + data.engineVersion + '.');
    assert.equal(now, data.engineVersion, [
        '',
        'play/js/engine.js says Runner.ENGINE_VERSION = ' + now + ', but tests/golden/replays.json was recorded with ' + data.engineVersion + '.',
        now > data.engineVersion
            ? 'If you bumped it on purpose (a change that alters how replays play out), re-record: node tests/golden/regen.js'
            : 'ENGINE_VERSION only ever goes up. Put it back.',
        'See ' + DOC + '.',
        ''
    ].join('\n'));
});

test('every ranked gameplay mod has a golden replay', () => {
    const ranked = index.filter((m) => m.gameplay && m.ranked !== false).map((m) => m.id);
    const covered = new Set(data.cases.flatMap((c) => c.mods));
    const missing = ranked.filter((id) => !covered.has(id));
    if (missing.length) problems.push('no case for ranked mod(s) ' + missing.join(', ') + ': node tests/golden/regen.js --add.');
    assert.deepEqual(missing, [], [
        '',
        'No golden replay for the ranked mod(s): ' + missing.join(', ') + '.',
        'A new ranked mod needs one, so that a later change to it cannot quietly break its leaderboard.',
        'Record it (adds cases, never changes existing ones): node tests/golden/regen.js --add',
        'and commit tests/golden/replays.json with the mod.',
        ''
    ].join('\n'));
});

for (const c of cases) {
    test('golden: ' + c.name, () => {
        const v = verify(c.code);
        const category = (c.mods.join('+') || 'classic') + (c.touch ? '@touch' : '');
        const differs = !v.ok || v.score !== c.score || v.ticks !== c.ticks || v.category !== category;
        if (differs) {
            diverged.push({ c, now: v.ok ? 'now ' + v.score + ' points on tick ' + v.ticks + ' (' + v.category + '), recorded ' + c.score + ' on tick ' + c.ticks
                : v.reason });
            assert.fail([
                '',
                'The golden replay "' + c.name + '" no longer plays out as recorded.',
                '  recorded:  ' + c.score + ' points, crash on tick ' + c.ticks + ', board ' + category,
                '  now:       ' + (v.ok ? v.score + ' points, crash on tick ' + v.ticks + ', board ' + v.category
                    : 'rejected by the referee: ' + v.reason),
                '  the code (paste it into: node tools/verify.js "<code>"):',
                c.code,
                '',
                'Something in this change alters how runs play out' + (c.mods.length ? ' (with ' + c.mods.join(', ') + ')' : '') +
                    ', so real scores would stop verifying.',
                'Undo it, or if that is intended read ' + DOC + ' before re-recording anything.',
                ''
            ].join('\n'));
        }
    });
}
