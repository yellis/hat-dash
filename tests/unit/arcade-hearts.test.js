/*
 * Arcade's spare lives (mods/relaxed.js): a run starts with one heart, and every
 * 3 coins make another, at most 2 held; the meter starts two-thirds full and one
 * coin always comes early, so the second heart is cheap. A hit uses the shield first, then a heart: the obstacle is knocked
 * away, the speed drops to half and climbs back, and for 1.5 s nothing can hit
 * the unicorn. Part of the simulation, so the referee (tools/verify.js) and the
 * hat pass (tools/hats-proof.js) must play a run with a used heart the same way.
 * Coins float near the top of a full jump: a short hop or an early drop
 * misses them, so taking one is a choice.
 *
 *     node tests/unit/arcade-hearts.test.js
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { bootPage } = require('../lib/page.js');
const { verify } = require('../../tools/verify.js');
const H = require('../../tools/hats-proof.js');

const URL = '/play/?plain&mods=relaxed';
const FULL_JUMPS = ['', 'j', 'D'];   // the bot never drops early: it reaches the coins

async function botPage() {
    const page = await bootPage(URL);
    await page.botRun({ seed: 1, ticks: 1 });   // loads the bot's brain into the page
    return page;
}

/** the bot plays (air: its preference in the air) until `until(state, runner)`; the runner, or null */
function botUntil(page, seed, until, air, max) {
    const g = page.window, brain = g.HatDash.mods.autopilot.brain, T = g.Runner.TICK_MS;
    const r = page.startRun({ seed });
    while (!r.crashed && r.tick < (max || 60 * 240)) {
        const a = brain.decide(brain.snapshot(r, g.Runner.internals, T), air);
        if (a) r.input(a);
        r.step(T);
        if (until(g.HatDash.arcade.state(), r)) return r;
    }
    return null;
}

/** stop pressing until the unicorn hits something and the hit is used up; the tick it was used */
function runIntoNext(page, r, what) {
    const g = page.window, T = g.Runner.TICK_MS;
    if (r.tRex.ducking) r.input('d');
    const before = g.HatDash.arcade.state();
    while (!r.crashed && r.tick < 60 * 600) {
        r.step(T);
        const s = g.HatDash.arcade.state();
        if (s.usedAt > before.usedAt) { assert.equal(s.used, what); return r.tick; }
    }
    return -1;
}

test('coins are a choice: the bot that drops early takes at most the early coin, the one that holds full jumps takes more', async () => {
    const page = await botPage();
    const taken = { drop: 0, full: 0 };
    for (const seed of [2, 5, 8]) {
        botUntil(page, seed, () => false, null, 60 * 60);
        taken.drop += page.window.HatDash.arcade.state().taken;
        botUntil(page, seed, () => false, FULL_JUMPS, 60 * 60);
        taken.full += page.window.HatDash.arcade.state().taken;
    }
    assert.ok(taken.drop <= 3, 'early drops miss all but the low early coin (' + taken.drop + ')');
    assert.ok(taken.full >= taken.drop + 3, 'full jumps reach the high ones (' + taken.full + ')');
});

test('a run starts with a heart and the meter two-thirds full: the first coin makes a second heart, then every 3; 2 hearts is the most', async () => {
    const page = await botPage();
    page.startRun({ seed: 1 });
    assert.equal(page.window.HatDash.arcade.state().meter, 2, 'a new run starts one coin short of a heart');
    assert.equal(page.window.HatDash.arcade.state().lives, 1, 'and with one heart already');
    let checked = 0, capped = false;
    for (let seed = 1; seed < 20 && !capped; seed++) {
        botUntil(page, seed, (s) => {
            if (!s || s.spent || s.shield) return false;
            // no heart used yet: the hearts and the meter follow from the coins taken
            const made = 1 + Math.floor((2 + s.taken) / 3); // the one it starts with, and those the coins made
            if (made <= 2) {
                assert.equal(s.lives, made, 'taken ' + s.taken);
                assert.equal(s.meter, made < 2 ? (2 + s.taken) % 3 : 0);
                checked++;
            } else {
                assert.equal(s.lives, 2, 'never more than two');
                assert.equal(s.meter, 0, 'the meter waits while two are held');
                capped = true;
            }
            return capped;
        }, FULL_JUMPS);
    }
    assert.ok(checked > 0 && capped, 'a run reached two hearts and kept taking coins');
});

test('one coin always comes early, on the first stack from the 6th obstacle, low enough for an ordinary full jump', async () => {
    const page = await botPage();
    const g = page.window;
    let firsts = [], gotEarly = 0;
    const seen = [];
    g.Runner.on('obstacle', (o) => { seen.push(o); });
    for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
        seen.length = 0;
        const r = botUntil(page, seed, (s, run) => run.tick > 60 * 20, FULL_JUMPS);
        const n = seen.findIndex((o) => o.hdCoin);
        if (n < 0) continue;  // a run that crashed before it
        const o = seen[n];
        assert.ok(o.hdCoin.n >= 6, 'not before the 6th obstacle (' + o.hdCoin.n + ')');
        assert.equal(seen.slice(5, n).every((x) => x.typeConfig.type == 'PTERODACTYL'), true, 'the first stack from the 6th on');
        firsts.push(o.hdCoin.n);
        if (o.hdCoin.taken) gotEarly++;
        if (r && !r.crashed) r.gameOver();
    }
    assert.ok(firsts.length >= 6, 'most runs reach it (' + firsts.length + ')');
    assert.ok(gotEarly >= firsts.length - 1, 'and a full jump takes it (' + gotEarly + ' of ' + firsts.length + ')');
});

test('a hit with a heart: the obstacle is knocked away, half speed, 1.5 s safe, and the run goes on; the referee and the hat pass agree', async () => {
    const page = await botPage();
    const g = page.window, T = g.Runner.TICK_MS;
    let r = null;
    // a heart and no shield (the shield would go first)
    for (let seed = 1; seed < 40 && !r; seed++) r = botUntil(page, seed, (s, run) => s && s.lives > 0 && !s.shield && !run.tRex.jumping, FULL_JUMPS);
    assert.ok(r, 'a seed where the bot earns a heart');
    const lives = g.HatDash.arcade.state().lives;
    const at = runIntoNext(page, r, 'heart');
    assert.ok(at > 0, 'the unicorn hit something');
    let s = g.HatDash.arcade.state();
    assert.equal(s.lives, lives - 1);
    assert.equal(s.spent, 1);
    assert.equal(s.safeUntil - s.usedAt, 90, '1.5 s safe');
    r.step(T);
    s = g.HatDash.arcade.state();
    assert.ok(r.currentSpeed < s.base * 0.55, 'about half speed: ' + r.currentSpeed + ' of ' + s.base);
    // keep not pressing: inside the safe time nothing ends the run
    while (r.tick < at + 90) { r.step(T); assert.equal(r.crashed, false, 'safe on tick ' + r.tick); }
    while (!r.crashed && r.tick < at + 200) r.step(T);
    s = g.HatDash.arcade.state();
    assert.ok(Math.abs(r.currentSpeed - s.base) < 0.01 || r.crashed, 'the speed is back');
    while (!r.crashed && r.tick < 60 * 600) r.step(T);
    await page.advance(0);
    const run = page.lastRun();
    assert.ok(run.ticks > at + 90, 'the run went on past the heart');
    const v = verify(run.code);
    assert.equal(v.ok, true, v.reason);
    assert.equal(v.score, run.score, 'the referee plays the heart the same way');
    const h = H.verifyWithHats(run.code, { date: Date.UTC(2026, 5, 1, 12) });
    assert.equal(h.ok, true, h.hatsProblem);
    assert.equal(h.score, run.score, 'and so does the hat pass');
    assert.ok(!h.hatsProblem, h.hatsProblem);
});

test('the shield goes before a heart', async () => {
    const page = await botPage();
    const g = page.window;
    let r = null;
    for (let seed = 1; seed < 60 && !r; seed++) r = botUntil(page, seed, (s, run) => s && s.lives > 0 && s.shield && !run.tRex.jumping, FULL_JUMPS);
    assert.ok(r, 'a seed where the bot holds both');
    const lives = g.HatDash.arcade.state().lives;
    assert.ok(runIntoNext(page, r, 'shield') > 0);
    const s = g.HatDash.arcade.state();
    assert.equal(s.shield, false);
    assert.equal(s.lives, lives, 'the heart is still there');
});

test('no hearts in Classic', async () => {
    const page = await bootPage('/play/?classic');
    page.startRun({ seed: 3 });
    assert.equal(page.window.HatDash.arcade && page.window.HatDash.arcade.state ? page.window.HatDash.arcade.state() : null, null);
});
