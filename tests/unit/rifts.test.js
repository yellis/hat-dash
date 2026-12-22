/*
 * Rifts (mods/rifts.js): rarely, mid-run in Arcade, the run "breaks" and is
 * shown as a different game for ~20 s. It only draws, so a run with it is
 * the same run, to the last tick and replay code, as one without it. Whether
 * and where a run breaks comes from its seed alone.
 *
 *     node tests/unit/rifts.test.js
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { bootPage } = require('../lib/page.js');

const WITH = '/play/?mods=relaxed';          // Arcade, default mods: rifts on
const WITHOUT = '/play/?plain&mods=relaxed'; // Arcade, no cosmetic extras

/** every phase a run went through, in order (HatDash.rifts.state() after every tick) */
function watchPhases(page) {
    const seen = [];
    page.window.Runner.on('draw', () => {
        const s = page.window.HatDash.rifts.state();
        const tag = s.phase + (s.kind ? ':' + s.kind : '');
        if (seen[seen.length - 1] !== tag) seen.push(tag);
    });
    return seen;
}

test('rifts is a default cosmetic mod in Arcade, and absent in Classic', async () => {
    const a = await bootPage(WITH);
    assert.ok(a.eval('HatDash.enabledMods').includes('rifts'), 'on in Arcade');
    const c = await bootPage('/play/?classic');
    assert.ok(!c.eval('HatDash.enabledMods').includes('rifts'), 'off in Classic');
    const idx = a.eval('HatDash.modIndex.filter(function (m) { return m.id == "rifts"; })[0]');
    assert.equal(idx.gameplay, false);
    assert.equal(idx['default'], true);
    assert.ok(!idx.hidden, 'shown in the mod list, so it can be switched off');
    const off = await bootPage(WITH, { storage: { 'hatdash.modsOff': ['rifts'] } });
    assert.ok(!off.eval('HatDash.enabledMods').includes('rifts'), 'switched off in the mod list');
});

test('breaks are rare, at most one per run, and the same seed always breaks the same way', async () => {
    const page = await bootPage(WITH);
    const plans = page.eval('(function () { var out = []; for (var s = 1; s <= 3000; s++) out.push(HatDash.rifts.planFor(s)); return out; })()');
    const again = page.eval('(function () { var out = []; for (var s = 1; s <= 3000; s++) out.push(HatDash.rifts.planFor(s)); return out; })()');
    assert.deepEqual(again, plans, 'seed-stable');
    const other = await bootPage(WITH, { now: Date.UTC(2026, 11, 20, 3) });
    other.run('for (var i = 0; i < 500; i++) Math.random();');
    assert.deepEqual(other.eval('[7, 99, 12345, 4000000000].map(HatDash.rifts.planFor)'),
        page.eval('[7, 99, 12345, 4000000000].map(HatDash.rifts.planFor)'), 'the same on another page, another day');
    const breaking = plans.filter(Boolean);
    const share = breaking.length / plans.length;
    assert.ok(share > 0.2 && share < 0.4, 'about 3 runs in 10 can break (' + share.toFixed(3) + ')');
    for (const p of breaking) {
        assert.ok(p.at >= 200 && p.at < 600, 'mid-run: ' + p.at);
        assert.ok(['tunnel', 'ceiling', 'green'].includes(p.kind), p.kind);
    }
    for (const k of ['tunnel', 'ceiling', 'green']) {
        const n = breaking.filter((p) => p.kind === k).length;
        assert.ok(n > breaking.length / 5, k + ' turns up (' + n + ')');
    }
});

/** the first seed (from 1) whose run breaks with this kind */
function seedFor(page, kind) {
    return page.eval('(function () { for (var s = 1; ; s++) { var p = HatDash.rifts.planFor(s); if (p && p.kind == "' + kind + '") return s; } })()');
}

for (const kind of ['ceiling', 'green', 'tunnel']) {
    test('a run that breaks (' + kind + ') plays and scores exactly as it does without the mod', async () => {
        const a = await bootPage(WITH);
        await a.botRun({ seed: 1, ticks: 1 });   // loads the bot's brain
        const seed = seedFor(a, kind);
        if (kind === 'tunnel') {
            // a tunnel run loads First person when it starts (the break is 200+ points
            // later); the harness runs no timers mid-run, so give it a moment first
            await a.botRun({ seed, ticks: 1 });
            await a.advance(500);
            assert.ok(a.eval('HatDash.firstPerson && HatDash.firstPerson.ready() && HatDash.firstPerson.guest'),
                'First person borrowed as a guest');
            assert.ok(!a.eval('HatDash.firstPerson.showing()'), 'and hidden until the break');
        }
        const phases = watchPhases(a);
        const runA = await a.botRun({ seed, ticks: 60 * 90 });
        assert.ok(phases.includes('warn:' + kind), 'it warned first (' + phases.join(' > ') + ')');
        assert.ok(phases.includes('on:' + kind), 'it broke (' + phases.join(' > ') + ')');
        assert.ok(phases.indexOf('warn:' + kind) < phases.indexOf('on:' + kind), 'the warning comes before the break');
        assert.equal(phases.filter((p) => p.startsWith('on')).length, 1, 'one break, once');
        assert.equal(a.eval('document.body.className').match(/hd-rift|hd-fp-guest/), null, 'everything back as it was');

        const b = await bootPage(WITHOUT);
        await b.botRun({ seed: 1, ticks: 1 });
        assert.ok(!b.eval('HatDash.enabledMods').includes('rifts'));
        const runB = await b.botRun({ seed, ticks: 60 * 90 });
        assert.equal(runA.score, runB.score, 'same score');
        assert.equal(runA.ticks, runB.ticks, 'same length');
        assert.equal(runA.code, runB.code, 'same replay code');
        assert.deepEqual(a.errors, [], 'no page errors');
    });
}

test('a seed with no break never breaks', async () => {
    const page = await bootPage(WITH);
    await page.botRun({ seed: 1, ticks: 1 });
    const seed = page.eval('(function () { for (var s = 1; ; s++) if (!HatDash.rifts.planFor(s)) return s; })()');
    const phases = watchPhases(page);
    await page.botRun({ seed, ticks: 60 * 60 });
    assert.deepEqual(phases, ['idle']);
});
