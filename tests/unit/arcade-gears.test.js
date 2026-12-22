/*
 * Arcade's late game (mods/relaxed.js, December 2026):
 *   - gears: Right / Left (on a phone the « » buttons beside the pad) shift
 *     between slow, normal and fast. Fast runs at 1.25× the speed and counts
 *     1.5× the points; slow 0.8× and 0.5×. Logged as inputs 'F' / 'S', so the
 *     referee shifts at the same tick.
 *   - laps: every 2100 points (once round the years) the speed cap goes up 1
 *     and the Hat Tyrant comes back, holding its throws up for less time.
 * Classic never has gears: the keys do nothing there and log nothing.
 *
 *     node tests/unit/arcade-gears.test.js
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { bootPage } = require('../lib/page.js');
const { verify } = require('../../tools/verify.js');
const sim = require('../../play/js/sim.js');

const FULL_JUMPS = ['', 'j', 'D'];
const points = (r) => Math.round(r.distanceRan * 0.025);

async function botPage(url) {
    const page = await bootPage(url || '/play/?plain&mods=relaxed');
    await page.botRun({ seed: 1, ticks: 1 });   // loads the bot's brain into the page
    return page;
}

/** the bot plays; `each(r)` after every tick, until `until(state, r)` or a crash */
function play(page, r, opts) {
    const g = page.window, brain = g.HatDash.mods.autopilot.brain, T = g.Runner.TICK_MS;
    while (!r.crashed && r.tick < (opts.max || 60 * 240)) {
        const a = brain.decide(brain.snapshot(r, g.Runner.internals, T), FULL_JUMPS);
        if (a) r.input(a);
        if (opts.before) opts.before(r);
        r.step(T);
        if (opts.each) opts.each(r);
        const s = g.HatDash.arcade.state();
        if (opts.until && opts.until(s, r)) break;
    }
    return r;
}

test('Classic has no gears: Right and Left do nothing and are never logged', async () => {
    const page = await botPage('/play/?classic');
    const r = page.startRun({ seed: 5 });
    page.step(200);
    const before = r.inputLog.length, speed = r.currentSpeed;
    assert.equal(r.input('F'), false);
    assert.equal(r.input('S'), false);
    page.key('ArrowRight');
    page.key('ArrowLeft');
    assert.equal(r.inputLog.length, before, 'nothing logged');
    page.step(1);
    assert.ok(Math.abs(r.currentSpeed - speed) < 0.01, 'the speed is the engine\'s own');
});

test('a gear up: logged, 1.25× the speed within half a second, 1.5× the points; at most one gear each way', async () => {
    const page = await botPage();
    const g = page.window;
    // two runs of the same course: one stays in normal gear, one shifts up at tick 600
    const runs = [];
    for (const shift of [false, true]) {
        const r = page.startRun({ seed: 9 });
        let at = -1, p0 = 0, sp0 = 0;
        play(page, r, {
            max: 1200,
            before: (run) => {
                if (shift && run.tick == 600) {
                    assert.equal(run.input('F'), true, 'shifted up');
                    assert.equal(run.input('F'), false, 'no gear above fast');
                    at = run.tick;
                }
            },
            each: (run) => { if (run.tick == 600) { p0 = points(run); sp0 = run.currentSpeed; } }
        });
        assert.ok(!r.crashed, 'the bot lasted 20 s');
        runs.push({ r, p0, sp0, pts: points(r), speed: r.currentSpeed, max: r.config.MAX_SPEED, log: r.inputLog.slice() });
        if (shift) {
            const i = r.inputLog.indexOf('F');
            assert.equal(r.inputLog[i - 1], at, 'F logged at its tick');
            assert.equal(r.inputLog.filter((t) => t === 'F').length, 1, 'only the shift that acted');
            assert.equal(g.HatDash.arcade.state().gear, 1);
        }
    }
    const [norm, fast] = runs;
    assert.ok(Math.abs(fast.speed / norm.speed - 1.25) < 0.02, 'speed ×1.25: ' + fast.speed + ' vs ' + norm.speed);
    assert.ok(fast.speed <= fast.max + 1e-9, 'never above MAX_SPEED (the 2020 speed check)');
    const gained = (fast.pts - fast.p0) / (norm.pts - norm.p0);
    assert.ok(gained > 1.7 && gained < 1.9, 'points per second ×1.25×1.5 (less the half-second ease): ' + gained.toFixed(3));
});

test('a gear down: slower, half the points; back up to normal, the engine has the speed again', async () => {
    const page = await botPage();
    const g = page.window;
    const r = page.startRun({ seed: 9 });
    let p0 = 0, base = 0;
    play(page, r, {
        max: 1500,
        before: (run) => { if (run.tick == 600) assert.equal(run.input('S'), true); },
        each: (run) => { if (run.tick == 600) p0 = points(run); if (run.tick == 1500) base = g.HatDash.arcade.state().base; }
    });
    assert.ok(!r.crashed);
    const s = g.HatDash.arcade.state();
    assert.equal(s.gear, -1);
    assert.ok(Math.abs(r.currentSpeed / s.base - 0.8) < 0.01, 'speed ×0.8 of the run\'s own: ' + r.currentSpeed + ' / ' + s.base);
    // 900 ticks at ~0.8 × speed ~10 × 0.5 points ≈ 0.4 × what normal gear would give
    assert.ok(points(r) - p0 < 0.5 * 900 * s.base * 0.025, 'fewer points: ' + (points(r) - p0));
    assert.ok(base > 0);
    // back to normal: the speed returns to the run's own
    assert.equal(r.input('F'), true);
    play(page, r, { max: 1600 });
    assert.ok(!r.crashed);
    assert.equal(g.HatDash.arcade.state().gk, 1);
    // (the engine has the speed again: it climbs on from where the gear left it, to the cap)
    assert.ok(r.currentSpeed >= g.HatDash.arcade.state().base && r.currentSpeed <= r.config.MAX_SPEED, 'normal again: ' + r.currentSpeed);
});

test('a run that shifts gears verifies: the referee shifts at the same ticks', async () => {
    const page = await botPage();
    const g = page.window, T = g.Runner.TICK_MS;
    const r = page.startRun({ seed: 14 });
    play(page, r, {
        max: 60 * 40,
        before: (run) => {
            if (run.tick == 400) run.input('F');
            if (run.tick == 1300) run.input('S');
            if (run.tick == 1400) run.input('S');
            if (run.tick == 2000) run.input('F');
        }
    });
    if (r.tRex.ducking) r.input('d');
    while (!r.crashed && r.tick < 60 * 600) r.step(T);
    await page.advance(0);
    const run = page.lastRun();
    assert.match(run.code, /\d+F.*\d+S.*\d+S.*\d+F/, 'the shifts are in the code');
    const rep = sim.decode(run.code);
    assert.deepEqual(rep.inputs.filter((x) => x === 'F' || x === 'S'), ['F', 'S', 'S', 'F']);
    const v = verify(run.code);
    assert.equal(v.ok, true, v.reason);
    assert.equal(v.score, run.score, 'the referee scores the gears the same');
    assert.equal(v.ticks, run.ticks);
});

test('laps: the Hat Tyrant comes back a lap later (3150 points), quicker', async () => {
    const page = await botPage();
    const g = page.window;
    const r = page.startRun({ seed: 21 });
    play(page, r, { until: (s) => s && s.boss && s.boss.phase == 'beaten' });
    assert.ok(!r.crashed, 'the bot beat the first boss');
    let s = g.HatDash.arcade.state();
    assert.equal(s.bosses, 1);
    assert.equal(s.beaten, 1);
    assert.equal(s.boss.tell, 30);
    // carry the run on to just short of the next lap's boss (the cap follows the score)
    r.distanceRan = 3140 / 0.025;
    let lapNews = -1;
    play(page, r, {
        max: r.tick + 60 * 60,
        each: (run) => { const st = g.HatDash.arcade.state(); if (lapNews < 0 && st.lap == 1) lapNews = run.tick; },
        until: (st) => st && st.bosses == 2
    });
    assert.ok(!r.crashed, 'the bot reached 3150');
    s = g.HatDash.arcade.state();
    assert.equal(s.lap, 1, 'lap 2 (counted from 0)');
    assert.ok(lapNews > 0);
    assert.equal(s.boss.level, 1);
    assert.equal(s.boss.phase, 'enter');
    assert.equal(s.boss.tell, 24, 'each throw held up 0.4 s, not 0.5');
    assert.ok(s.boss.plan.every((p) => p.room >= 90), 'never under 90 % of a fair gap');
    assert.ok(points(r) >= 3150 && points(r) < 3165, 'at 3150: ' + points(r));
    // and it still plays out: the bot gets past it (or the shield and hearts do)
    play(page, r, { max: r.tick + 60 * 40, until: (st) => st && st.boss.phase == 'beaten' });
    s = g.HatDash.arcade.state();
    if (!r.crashed) assert.equal(s.beaten, 2);
});
