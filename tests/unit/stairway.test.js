/*
 * The stairway (mods/stairway.js) is placed from the run's seed, never from
 * Math.random or game.rng(): the same course has its stairways in the same
 * places for everybody, and placing them takes nothing from the course. The
 * page's own bot plays (?mods=autopilot: the stairway is drawn but never
 * climbed), and every stairway that appears is noted: on which tick, after
 * which obstacle, where, and what kind.
 *
 *     node tests/unit/stairway.test.js
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { bootPage } = require('../lib/page.js');

const SEED = 4;
const TICKS = 60 * 70;  // stairways come from score 350 on, about once every 700 points

/** every stairway placed in TICKS ticks of a bot run on `seed`, plus the run's inputs */
async function placements(page, seed) {
    const r = page.startRun({ seed });
    const g = page.window;
    const T = g.Runner.TICK_MS;
    const seen = [];
    let last = null;
    while (!r.crashed && r.tick < TICKS) {
        r.step(T);
        const st = g.HatDash.stairway.course;
        if (st && st !== last) {
            seen.push({ tick: r.tick, n: st.n, x: Math.round(st.x), off: Math.round(st.off), kind: st.kind, gameId: st.gameId });
            last = st;
        }
    }
    return { seen, tick: r.tick, crashed: r.crashed };
}

test('the same seed puts the stairways in the same places', async () => {
    const a = await bootPage('/play/?mods=autopilot,relaxed');   // Arcade, the default rules
    assert.ok(a.eval('HatDash.enabledMods').indexOf('stairway') >= 0, 'the stairway is on by default');
    const one = await placements(a, SEED);
    assert.ok(one.seen.length > 0, 'this test needs a run with a stairway (seed ' + SEED + ', ' + one.tick +
        ' ticks); if the stairway rules changed, pick another seed or run longer');

    // a fresh page (a different Math.random sequence for everything cosmetic)
    const b = await bootPage('/play/?mods=autopilot,relaxed', { now: Date.UTC(2026, 2, 3, 9) });
    b.run('for (var i = 0; i < 1000; i++) Math.random();');
    const two = await placements(b, SEED);
    assert.deepEqual(two.seen, one.seen, 'stairway positions differ between two pages on the same seed');

    // and a second run in the same page: nothing carries over from the first
    const three = await placements(a, SEED);
    assert.deepEqual(three.seen, one.seen, 'a second run on the same seed placed its stairways differently');
    assert.deepEqual(a.errors, [], 'no errors on the page');
});

test('a stairway takes nothing from the course: the run plays the same with it off', async () => {
    const on = await bootPage('/play/?mods=autopilot,relaxed');
    const withIt = await placements(on, SEED);
    const off = await bootPage('/play/?plain&mods=autopilot,relaxed');
    assert.equal(off.eval('HatDash.enabledMods').indexOf('stairway'), -1, '?plain has the stairway off');
    const r = off.startRun({ seed: SEED });
    const T = off.window.Runner.TICK_MS;
    while (!r.crashed && r.tick < TICKS) r.step(T);
    assert.equal(r.crashed, withIt.crashed, 'the bot crashed in one run and not in the other');
    assert.equal(r.tick, withIt.tick, 'the runs ended on different ticks');
    const o1 = on.eval('Runner.instance_.horizon.obstacles.map(function (o) { return o.typeConfig.type + "@" + o.xPos; })');
    const o2 = off.eval('Runner.instance_.horizon.obstacles.map(function (o) { return o.typeConfig.type + "@" + o.xPos; })');
    assert.deepEqual(o1, o2, 'the course differs with the stairway on: it must never call game.rng()');
});

/** a person (the bot's brain fed from outside, as a keyboard would) plays until the first stairway appears */
async function firstStairway(page, seed) {
    const g = page.window;
    await page.botRun({ seed, ticks: 1 });   // loads mods/autopilot.js's brain (a throwaway run)
    const brain = g.HatDash.mods.autopilot.brain;
    const r = page.startRun({ seed });
    const T = g.Runner.TICK_MS;
    const score = () => r.distanceMeter.getActualDistance(Math.ceil(r.distanceRan));
    while (!r.crashed && r.tick < 60 * 120) {
        const a = brain.decide(brain.snapshot(r, g.Runner.internals, T));
        if (a) r.input(a);
        r.step(T);
        const st = g.HatDash.stairway.course;
        if (st) return { score: score(), rookie: !!st.rookie, kind: st.kind };
    }
    return null;
}

test('a newcomer meets a stairway early in an Arcade run; after a first climb, the usual rarity', async () => {
    const fresh = await bootPage('/play/?mods=relaxed');
    assert.equal(fresh.eval('HatDash.botRunning'), undefined, 'a person plays here, not the page\'s bot');
    assert.equal(fresh.eval('HatDash.stairway.rookie()'), true, 'nothing climbed on this device yet');
    const early = await firstStairway(fresh, SEED);
    assert.ok(early, 'no stairway at all in two minutes for a newcomer');
    assert.equal(early.rookie, true, 'the early stairway is the newcomer\'s (announced, easier to land on)');
    assert.equal(early.kind, 'sky');
    assert.ok(early.score >= 80 && early.score < 250, 'a newcomer\'s first stairway comes early: it came at ' + early.score);

    const seasoned = await bootPage('/play/?mods=relaxed', { storage: { 'hatdash.stairway': { climbs: 1 } } });
    assert.equal(seasoned.eval('HatDash.stairway.rookie()'), false);
    const later = await firstStairway(seasoned, SEED);
    if (later) {
        assert.equal(later.rookie, false);
        assert.ok(later.score >= 350, 'after a first climb, stairways start at 350 again: one came at ' + later.score);
    }
    assert.deepEqual(fresh.errors, [], 'no errors on the page');
});

/** a newcomer jumps once, at the steps, when the first step is d px ahead of the front foot: does the climb start? */
async function jumpAtSteps(d, hold) {
    const page = await bootPage('/play/?mods=relaxed');
    const g = page.window, T = g.Runner.TICK_MS;
    await page.botRun({ seed: SEED, ticks: 1 });
    const brain = g.HatDash.mods.autopilot.brain;
    const r = page.startRun({ seed: SEED });
    let pressed = -1;
    while (!r.crashed && r.tick < 60 * 120) {
        const st = g.HatDash.stairway.course;
        const ahead = st ? st.x - (r.tRex.xPos + 64) : 1e9;
        if (pressed < 0 && st && st.rookie && ahead <= d && !r.tRex.jumping) { r.input('J'); pressed = r.tick; }
        else if (pressed < 0) { const a = brain.decide(brain.snapshot(r, g.Runner.internals, T)); if (a) r.input(a); }
        if (pressed >= 0 && r.tick === pressed + hold) r.input('j');
        r.step(T);
        if (g.HatDash.stairway.scene) { g.HatDash.stairway.leave(); return 'climbed'; }
        const s2 = g.HatDash.stairway.course;
        if (pressed >= 0 && (!s2 || s2.state != 'up' || s2.passed)) return 'missed';
    }
    return r.crashed ? 'crashed' : 'nothing';
}

test('a newcomer\'s natural jump at the steps climbs them: early, as over a stack, late, tap or held', async () => {
    // d: px from the unicorn's front foot to the first step when the jump is pressed
    for (const [d, hold] of [[200, 1], [60, 1], [60, 30], [0, 8], [-80, 30], [-200, 1]]) {
        assert.equal(await jumpAtSteps(d, hold), 'climbed', 'a jump pressed with the first step ' + d + ' px ahead (held ' + hold + ' ticks) did not climb');
    }
});

test('on the steps, each hop is the player\'s own press, with no hurry', async () => {
    const page = await bootPage('/play/?mods=relaxed');
    const g = page.window, T = g.Runner.TICK_MS, SA = g.HatDash.stairway;
    await page.botRun({ seed: SEED, ticks: 1 });
    const brain = g.HatDash.mods.autopilot.brain;
    const r = page.startRun({ seed: SEED });
    SA.manual(true);
    while (!r.crashed && r.tick < 60 * 120 && !SA.scene) {
        const a = brain.decide(brain.snapshot(r, g.Runner.internals, T)); if (a) r.input(a);
        r.step(T);
    }
    assert.ok(SA.scene, 'the newcomer\'s stairway caught the bot\'s jump');
    assert.equal(SA.course.shape.name, 'first', 'the first stairway has the widest steps');
    let s = SA.step(60 * 4);                       // four seconds, nobody pressing
    assert.deepEqual([s.phase, s.step], ['climb', 0], 'still standing on the first step: it does not climb by itself or give up');
    s = SA.step(30, true);
    assert.deepEqual([s.phase, s.step], ['climb', 1], 'one press, one step');
    s = SA.step(30, true);
    assert.notEqual(s && s.phase, 'climb', 'the second press reaches the top');
    SA.leave();
    SA.manual(false);
});
