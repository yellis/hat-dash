/*
 * Arcade's pickups (mods/relaxed.js): gold coins over some stacks of hats
 * give a shield, slow motion or a double jump. They are part of the
 * simulation, so they must be placed from the seed alone, play the same on
 * every page, and verify with the referee (tools/verify.js), which has no page.
 *
 *     node tests/unit/arcade-pickups.test.js
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { bootPage } = require('../lib/page.js');
const { verify } = require('../../tools/verify.js');

const URL = '/play/?plain&mods=relaxed';   // Arcade rules, no cosmetic extras

/** the coins placed on a run's course: [obstacle number, kind] in order */
function watchCoins(page) {
    const seen = [];
    page.window.Runner.on('obstacle', (o) => { if (o.hdCoin) seen.push([o.hdCoin.n, o.hdCoin.kind]); });
    return seen;
}

// the bot, playing full jumps (it never drops early): it reaches the coins, which float near the top of a full jump
const FULL_JUMPS = ['', 'j', 'D'];

/** play with the page's bot (full jumps) until `until(state, runner)` holds; returns the runner (still running) */
function botUntil(page, seed, until, max) {
    const g = page.window;
    if (!g.HatDash.mods.autopilot) throw new Error('no bot');
    const brain = g.HatDash.mods.autopilot.brain;
    const r = page.startRun({ seed });
    const T = g.Runner.TICK_MS;
    while (!r.crashed && r.tick < (max || 60 * 120)) {
        const a = brain.decide(brain.snapshot(r, g.Runner.internals, T), FULL_JUMPS);
        if (a) r.input(a);
        r.step(T);
        if (until(g.HatDash.arcade.state(), r)) return r;
    }
    return null;
}

async function botPage() {
    const page = await bootPage(URL);
    await page.botRun({ seed: 1, ticks: 1 });   // loads the bot's brain into the page
    return page;
}

test('coins are placed from the seed alone: the same course has the same coins on every page', async () => {
    const a = await bootPage(URL);
    const seenA = watchCoins(a);
    const runA = await a.botRun({ seed: 77, ticks: 60 * 60 });
    const b = await bootPage(URL, { now: Date.UTC(2026, 5, 1, 8) });
    b.run('for (var i = 0; i < 1000; i++) Math.random();');
    const seenB = watchCoins(b);
    const runB = await b.botRun({ seed: 77, ticks: 60 * 60 });
    assert.ok(seenA.length >= 3, 'a minute has a few coins (' + seenA.length + ')');
    assert.ok(seenA.length <= 10, 'but not one every few seconds (' + seenA.length + ')');
    assert.deepEqual(seenB, seenA, 'the same coins on the same course');
    assert.equal(runB.code, runA.code, 'and the same run');
    assert.ok(seenA.every(([n]) => n >= 5), 'never on the first obstacles');
    for (let i = 1; i < seenA.length; i++) assert.ok(seenA[i][0] - seenA[i - 1][0] >= 5, 'coins are at least 5 obstacles apart');
    const v = verify(runA.code);
    assert.equal(v.ok, true, v.reason);
    assert.equal(v.score, runA.score, 'the referee plays the pickups the same way');
});

test('coins are never on pennants, so a touch player can take every one', async () => {
    const page = await bootPage(URL);
    const pennantCoins = [];
    page.window.Runner.on('obstacle', (o) => { if (o.hdCoin && o.typeConfig.type == 'PTERODACTYL') pennantCoins.push(o.hdCoin.n); });
    for (const seed of [3, 9, 21]) await page.botRun({ seed, ticks: 60 * 60 });
    assert.deepEqual(pennantCoins, []);
});

test('the shield: the next hit knocks the stack away and the run goes on; the replay verifies', async () => {
    const page = await botPage();
    let r = null, seed;
    for (seed = 1; seed < 40 && !r; seed++) r = botUntil(page, seed, (s) => s && s.shield);
    assert.ok(r, 'a seed where the bot takes a shield');
    const T = page.window.Runner.TICK_MS;
    const hitAt = [];
    // stop playing: the unicorn runs into the next stack
    while (!r.crashed && r.tick < 60 * 600) {
        const s = page.window.HatDash.arcade.state();
        if (s.used == 'shield' && !hitAt.length) hitAt.push(r.tick);
        r.step(T);
    }
    assert.ok(hitAt.length, 'the shield took a hit');
    assert.ok(r.tick > hitAt[0] + 10, 'and the run went on after it');
    if (!r.crashed) r.gameOver();
    await page.advance(0);
    const run = page.lastRun();
    const v = verify(run.code);
    assert.equal(v.ok, true, v.reason);
    assert.equal(v.score, run.score);
});

test('slow motion: 70 % of the speed, back to the full speed after five seconds; later gaps get full-speed room', async () => {
    const page = await botPage();
    let r = null;
    for (let seed = 1; seed < 40 && !r; seed++) r = botUntil(page, seed, (s) => s && s.slow > 0);
    assert.ok(r, 'a seed where the bot takes slow motion');
    const g = page.window, T = g.Runner.TICK_MS, brain = g.HatDash.mods.autopilot.brain;
    let s = g.HatDash.arcade.state();
    // right after taking it (the tick hook already ran once): 70 % of where the speed would be
    r.step(T);
    s = g.HatDash.arcade.state();
    assert.ok(Math.abs(r.currentSpeed - s.base * 0.7) < 0.01 + r.config.ACCELERATION, 'slowed to 70 %: ' + r.currentSpeed + ' vs ' + s.base);
    let widened = 0;
    g.Runner.on('obstacle', (o) => { if (o.hdSlowGap) widened++; });
    while (!r.crashed && g.HatDash.arcade.state().slow > 0) {
        const a = brain.decide(brain.snapshot(r, g.Runner.internals, T));
        if (a) r.input(a);
        r.step(T);
    }
    assert.equal(r.crashed, false, 'the bot copes with slow motion');
    s = g.HatDash.arcade.state();
    assert.ok(Math.abs(r.currentSpeed - s.base) < 0.01, 'the speed is back: ' + r.currentSpeed + ' vs ' + s.base);
    assert.ok(widened >= 1, 'stacks placed while slow got full-speed gaps (' + widened + ')');
});

test('the feather: a jump pressed in the air jumps again, three times, and the replay keeps it', async () => {
    const page = await botPage();
    let r = null;
    for (let seed = 1; seed < 60 && !r; seed++) r = botUntil(page, seed, (s, run) => s && s.feather > 0 && !run.tRex.jumping);
    assert.ok(r, 'a seed where the bot takes a feather');
    const g = page.window, T = g.Runner.TICK_MS;
    assert.equal(g.HatDash.arcade.state().feather, 3);
    // a jump (the bot may be ducking: stand up first), then a press near the top of it
    if (r.tRex.ducking) r.input('d');
    assert.equal(r.input('J'), true, 'a jump from the ground');
    for (let i = 0; i < 12; i++) r.step(T);
    const y = r.tRex.yPos, logged = r.inputLog.length;
    assert.equal(r.tRex.jumping, true, 'still in the air');
    assert.equal(r.input('J'), true, 'the press in the air is taken');
    assert.equal(r.inputLog.length, logged + 2, 'and logged');
    for (let i = 0; i < 8; i++) r.step(T);
    assert.ok(r.tRex.yPos < y, 'the unicorn went up again: ' + r.tRex.yPos + ' < ' + y);
    assert.equal(g.HatDash.arcade.state().feather, 2);
    r.input('j');
    while (!r.crashed && r.tick < 60 * 600) r.step(T);
    await page.advance(0);
    const run = page.lastRun();
    const v = verify(run.code);
    assert.equal(v.ok, true, v.reason);
    assert.equal(v.score, run.score, 'the referee replays the double jump');
});

test('no feather, no double jump: a press in the air is ignored and not logged (classic behaviour)', async () => {
    const page = await bootPage(URL);
    const r = page.startRun({ seed: 5 });
    const T = page.window.Runner.TICK_MS;
    for (let i = 0; i < 30; i++) r.step(T);
    r.input('J');
    for (let i = 0; i < 10; i++) r.step(T);
    const logged = r.inputLog.length;
    assert.equal(r.input('J'), false);
    assert.equal(r.inputLog.length, logged);
});

test('forcing a coin from the console marks the run as not counting', async () => {
    const page = await bootPage('/play/');
    const r = page.startRun({ seed: 5 });
    const T = page.window.Runner.TICK_MS;
    for (let i = 0; i < 60 * 6 && !page.eval('Runner.instance_.horizon.obstacles.length'); i++) r.step(T);
    for (let i = 0; i < 60 * 6 && !page.eval('HatDash.arcade.force("shield")'); i++) r.step(T);
    assert.equal(page.eval('HatDash.tainted'), true);
    await page.runUntilCrash();
    assert.equal(page.stored('stats'), undefined, 'not recorded');
});

test('the ramp: past 10 the speed climbs slowly with the score, under 14 in the first lap, then 1 higher every lap', async () => {
    const page = await bootPage(URL);
    const r = page.startRun({ seed: 3 });
    const T = page.window.Runner.TICK_MS;
    const capAt = {};
    // no bot: move the run along by distance, as a long run would (the cap follows the score)
    for (const pts of [100, 300, 600, 1500, 2050, 2150, 4250, 6350]) {
        r.distanceRan = pts / 0.025;
        r.step(T);
        capAt[pts] = r.config.MAX_SPEED;
        if (r.crashed) break;
    }
    const ramp = (p) => 10 + 4 * (p - 300) / (p - 300 + 1200);
    assert.equal(capAt[100], 10);
    assert.equal(capAt[300], 10);
    assert.ok(capAt[600] > 10.7 && capAt[600] < 10.9, '600: ' + capAt[600]);
    assert.ok(capAt[1500] > 11.9 && capAt[1500] < 12.1, '1500: ' + capAt[1500]);
    assert.ok(capAt[2050] < 14, 'the first lap stays under 14: ' + capAt[2050]);
    // a lap is 2100 points (14 years of 150): each one adds 1 to the cap
    for (const [pts, lap] of [[2150, 1], [4250, 2], [6350, 3]]) {
        assert.ok(Math.abs(capAt[pts] - (ramp(pts) + lap)) < 0.01, pts + ': ' + capAt[pts] + ' vs ' + (ramp(pts) + lap));
    }
});

test('the ramp leaves a mod that sets the speed itself alone (Crescendo with Arcade)', async () => {
    const page = await bootPage('/play/?plain&mods=crescendo,relaxed');
    await page.botRun({ seed: 1, ticks: 1 });   // loads the bot's brain
    const r = botUntil(page, 3, (s, run) => run.tick > 60 * 25);
    assert.ok(r, 'the bot lasted 25 s');
    assert.equal(r.config.MAX_SPEED, 11 + 2.5 * 2, 'the cap of Crescendo\'s third stage, untouched by the ramp');
});
