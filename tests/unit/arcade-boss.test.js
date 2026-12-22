/*
 * Arcade's boss (mods/relaxed.js): first at 1050 points (and again every lap: arcade-gears.test.js), the Hat Tyrant
 * throws about 15 seconds of hat stacks and pennants, each held up first where
 * it will fly. Get past the last throw and it drops 3 coins and a shield.
 * Part of the simulation, so the referee (tools/verify.js) and the hat pass
 * (tools/hats-proof.js) must play it out exactly as the page does.
 *
 *     node tests/unit/arcade-boss.test.js
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { bootPage } = require('../lib/page.js');
const { verify } = require('../../tools/verify.js');
const H = require('../../tools/hats-proof.js');

const FULL_JUMPS = ['', 'j', 'D'];   // the bot holds every jump to the top: an ordinary player's jump
const BOSS_AT = 1050, TELL = 30;

async function botPage(url) {
    const page = await bootPage(url || '/play/?plain&mods=relaxed');
    await page.botRun({ seed: 1, ticks: 1 });   // loads the bot's brain into the page
    return page;
}

/**
 * The bot plays seed until `until(state, runner)` or a crash. `each(runner)`
 * runs after every tick. Returns the runner.
 */
function play(page, seed, opts) {
    opts = opts || {};
    const air = opts.air || FULL_JUMPS;
    const g = page.window, brain = g.HatDash.mods.autopilot.brain, T = g.Runner.TICK_MS;
    const r = page.startRun({ seed, touch: !!opts.touch });
    while (!r.crashed && r.tick < (opts.max || 60 * 240)) {
        const a = brain.decide(brain.snapshot(r, g.Runner.internals, T), air);
        if (a) r.input(a);
        r.step(T);
        if (opts.each) opts.each(r);
        const s = g.HatDash.arcade && g.HatDash.arcade.state ? g.HatDash.arcade.state() : null;
        if (opts.until && opts.until(s, r)) break;
    }
    return r;
}

const points = (r) => Math.round(r.distanceRan * 0.025);

test('the boss comes at 1050 points, once in the first lap; its throws come only in the fight, each held up 0.5 s first', async () => {
    const page = await botPage();
    const g = page.window;
    for (const seed of [3, 11, 29]) {
        let came = -1, before = -1, before2 = -1, enterEnd = -1, starts = 0;
        const thrown = new Set(), held = new Map();  // throw -> ticks it was held up
        play(page, seed, {
            each: (r) => {
                const s = g.HatDash.arcade.state(), b = s && s.boss;
                if (!b) { before2 = before; before = points(r); return; }
                // it is checked at the start of a tick: the first tick that starts at 1050 or more
                if (came < 0) { came = r.tick; starts++; assert.ok(before2 < BOSS_AT && before >= BOSS_AT, 'at ' + BOSS_AT + ': ' + before2 + ' -> ' + before); }
                if (b.phase == 'enter') enterEnd = r.tick;
                if (b.windup > 0) held.set(b.i, (held.get(b.i) || 0) + 1);
                for (const o of r.horizon.obstacles) {
                    if (!o.hdBoss || thrown.has(o)) continue;
                    thrown.add(o);
                    assert.ok(r.tick > enterEnd, 'no throw while it flies in');
                    assert.ok(held.get(thrown.size - 1) >= TELL - 1, 'throw ' + thrown.size + ' was held up first (' + held.get(thrown.size - 1) + ' ticks)');
                }
            },
            until: (s) => s && s.boss && s.boss.phase == 'beaten'
        });
        assert.ok(came > 0, 'seed ' + seed + ': the boss came');
        const b = g.HatDash.arcade.state().boss;
        assert.equal(b.phase, 'beaten');
        assert.equal(thrown.size, b.plan.length, 'every throw of the plan, once');
        assert.ok(b.plan.length >= 9, 'a real fight: ' + b.plan.length + ' throws');
        const secs = (b.endAt - b.at) / 60;
        assert.ok(secs > 12 && secs < 22, 'about 15 seconds: ' + secs.toFixed(1));
        assert.equal(starts, 1, 'once in the first lap');
    }
});

test('an honest bot gets through: every boss beaten, no hit, on keys and on touch', async () => {
    const page = await botPage();
    const g = page.window;
    const seeds = [1, 2, 5, 8, 13, 21, 34, 55];
    for (const touch of [false, true]) {
        for (const seed of seeds.slice(0, touch ? 4 : 8)) {
            let spent0 = null, shield0 = null;
            const r = play(page, seed, {
                touch,
                each: () => {
                    const s = g.HatDash.arcade.state();
                    if (s.boss && spent0 === null) { spent0 = s.spent; shield0 = s.shield; }
                },
                until: (s) => s && s.boss && s.boss.phase == 'beaten'
            });
            const s = g.HatDash.arcade.state();
            assert.ok(s.boss, (touch ? 'touch ' : '') + 'seed ' + seed + ': reached the boss (crashed at ' + points(r) + ')');
            assert.equal(s.boss.phase, 'beaten', (touch ? 'touch ' : '') + 'seed ' + seed);
            assert.equal(s.boss.hits, 0, 'no throw hit the bot');
            assert.equal(s.spent, spent0, 'no heart used');
            if (touch) {
                assert.equal(s.boss.plan.some((p) => p.k == 'lo'), false, 'no low pennants on touch');
            }
        }
    }
});

test('beating it pays: 3 coins into the meter and a shield', async () => {
    const page = await botPage();
    const g = page.window;
    let pre = null;
    play(page, 2, {
        each: () => {
            const s = g.HatDash.arcade.state();
            if (s.boss && s.boss.phase != 'beaten') pre = s;
        },
        until: (s) => s && s.boss && s.boss.phase == 'beaten'
    });
    const s = g.HatDash.arcade.state();
    assert.equal(s.taken, pre.taken + 3);
    assert.equal(s.shield, true);
    const hearts = Math.min(2 - pre.lives, Math.floor((pre.meter + 3) / 3));
    assert.equal(s.lives, pre.lives + hearts, 'a heart if there was room for one');
});

test('the referee and the hat pass play the boss as the page does, and the hat is proven', async () => {
    const page = await botPage();
    const g = page.window, T = g.Runner.TICK_MS;
    const r = play(page, 21, { until: (s) => s && s.boss && s.boss.phase == 'beaten' });
    // a little more, then let go of the keys and run into the next stack
    for (let i = 0; i < 120 && !r.crashed; i++) {
        const brain = g.HatDash.mods.autopilot.brain;
        const a = brain.decide(brain.snapshot(r, g.Runner.internals, T), FULL_JUMPS);
        if (a) r.input(a);
        r.step(T);
    }
    if (r.tRex.ducking) r.input('d');
    while (!r.crashed && r.tick < 60 * 600) r.step(T);
    await page.advance(0);
    const run = page.lastRun();
    const v = verify(run.code);
    assert.equal(v.ok, true, v.reason);
    assert.equal(v.score, run.score, 'the referee plays the boss the same way');
    assert.equal(v.ticks, run.ticks);
    const h = H.verifyWithHats(run.code, { date: Date.UTC(2026, 5, 1, 12) });
    assert.ok(!h.hatsProblem, h.hatsProblem);
    assert.ok(h.gameHats.includes('boss-beaten'), 'the hat pass proves Hat Tyrant Toppler: ' + h.gameHats.join(', '));
});

test('Classic never sees it: no boss, no thrown obstacles, past 1050 points', async () => {
    const page = await botPage('/play/?classic');
    const g = page.window;
    let boss = 0, maxPts = 0;
    const r = play(page, 7, {
        max: 60 * 150,
        air: ['D', 'j', ''],   // the bot's own way (drop early): it gets far in Classic
        each: (run) => {
            maxPts = points(run);
            if (run.horizon.obstacles.some((o) => o.hdBoss || o.hdBossHold)) boss++;
        },
        until: (s, run) => points(run) > 1300
    });
    assert.ok(maxPts > 1100, 'the classic run got past where the boss would come (' + maxPts + ')');
    assert.equal(boss, 0);
    const s = g.HatDash.arcade && g.HatDash.arcade.state ? g.HatDash.arcade.state() : null;
    assert.equal(s, null, 'no Arcade state at all');
    if (!r.crashed) r.gameOver();
});
