/*
 * Hat Defense (mods/hat-defense.js): the tower defense game behind an
 * Arcade-only secret door. The game logic is played here without a screen
 * (create(level) gives an instance; update(dt, input) is one frame), and the
 * door is checked to open in Arcade only.
 *
 *     node tests/unit/hat-defense.test.js
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { bootPage } = require('../lib/page.js');

const FILE = path.join(__dirname, '..', '..', 'mods', 'hat-defense.js');

/** the mod's HatDash.hatDefense, loaded on its own (no page) */
function load() {
    const ctx = { HatDash: {} };
    ctx.self = ctx;
    vm.createContext(ctx);
    vm.runInContext(fs.readFileSync(FILE, 'utf8'), ctx, { filename: FILE });
    return ctx.HatDash.hatDefense;
}
const HD = load();
const DT = 1 / 60;

/** play a game to its end: `plan` is a list of [spot, type] builds and ['up', spot] upgrades, done in order as coins allow */
function play(level, plan, opts) {
    opts = opts || {};
    const g = HD.create(level);
    let i = 0, frames = 0;
    while (!g.done && frames < 60 * 600) {
        while (i < plan.length) {
            const p = plan[i];
            if (!(p[0] === 'up' ? g.upgrade(p[1]) : g.build(p[0], p[1]))) break;
            i++;
        }
        if (opts.ff && g.speed < opts.ff && g.phase === 'wave') g.fastForward();
        g.update(DT, {});
        frames++;
    }
    return { g, frames };
}
const GOOD = [[1, 'top'], [0, 'beanie'], [5, 'top'], [3, 'santa'], [6, 'top'], ['up', 1], ['up', 5], [2, 'beanie'], [4, 'santa'],
    ['up', 3], ['up', 6], ['up', 1], ['up', 5], [7, 'top'], ['up', 4], ['up', 3], ['up', 7], ['up', 6]];

test('the board: pads are big enough, clear of the lane, the speed button, each other and the door\'s ✕', () => {
    const P = HD.PAD;
    // a phone 375 px wide shows the game 343 px wide: 44 px is 38.5 game px
    assert.ok(P >= 40, 'a pad is at least 40 game px: 44 px or more on a phone');
    assert.ok(HD.FF.w >= 40 && HD.FF.h >= 40, 'the speed button is a 44 px target on a phone');
    const box = s => ({ x: s[0] - P / 2, y: s[1] - P / 2, w: P, h: P });
    const hit = (a, b) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
    const boxes = HD.SPOTS.map(box);
    boxes.forEach((a, i) => {
        assert.ok(a.x >= 0 && a.x + a.w <= 300 && a.y >= 14 && a.y + a.h <= 150, 'pad ' + i + ' is on the board, below the bar');
        boxes.forEach((b, j) => { if (i < j) assert.ok(!hit(a, b), 'pads ' + i + ' and ' + j + ' overlap'); });
        assert.ok(!hit(a, HD.FF), 'pad ' + i + ' covers the speed button');
        // the ✕ (mods/secret-doors.js): 44 px in the bottom right corner, up to 37 game px on a phone
        assert.ok(!hit(a, { x: 259, y: 109, w: 41, h: 41 }), 'pad ' + i + ' sits under the door\'s ✕');
        // the lane is 12 px wide around its line
        for (let d = 0; d <= HD.TOTAL; d += 2) {
            const p = HD.pathAt(d);
            assert.ok(!hit(a, { x: p.x - 6, y: p.y - 6, w: 12, h: 12 }), 'pad ' + i + ' is on the lane at ' + d);
        }
    });
});

test('five waves, the last with one boss stack', () => {
    assert.equal(HD.WAVES.length, 5);
    const last = HD.schedule(4);
    assert.equal(last.filter(s => s.boss).length, 1);
    for (let w = 0; w < 4; w++) assert.equal(HD.schedule(w).filter(s => s.boss).length, 0, 'wave ' + (w + 1) + ' has no boss');
    // spawn times are in order
    for (let w = 0; w < 5; w++) {
        const s = HD.schedule(w);
        for (let i = 1; i < s.length; i++) assert.ok(s[i].t >= s[i - 1].t);
    }
});

test('building costs coins; a pad takes one tower; upgrades go to level 3', () => {
    const g = HD.create(0);
    assert.equal(g.coins, HD.START_COINS);
    assert.ok(g.build(0, 'top'));
    assert.equal(g.coins, HD.START_COINS - HD.TOWERS.top.cost);
    assert.ok(!g.build(0, 'beanie'), 'the pad is taken');
    assert.ok(!g.build(1, 'santa'), 'not enough coins left for a santa hat');
    assert.ok(!g.build(1, 'bogus'));
    g.coins = 500;
    assert.ok(g.upgrade(0));
    assert.equal(g.towers[0].lvl, 2);
    assert.equal(g.coins, 500 - HD.TOWERS.top.up[0]);
    assert.ok(g.upgrade(0));
    assert.equal(g.towers[0].lvl, 3);
    assert.ok(!g.upgrade(0), 'level 3 is the top');
    assert.ok(!g.upgrade(5), 'no tower there');
});

test('taps: a pad opens the hat cards, a card builds, a tower upgrades, beside the cards closes them', () => {
    const g = HD.create(0);
    const [x, y] = HD.SPOTS[1];
    g.update(DT, { tap: true, ptr: { x, y } });
    assert.ok(g.picker && g.picker.spot === 1, 'the cards are open for pad 1');
    const b = g.pickerBox(1);
    g.update(DT, { tap: true, ptr: { x: 5, y: 140 } });
    assert.equal(g.picker, null, 'a tap beside the cards closes them');
    g.update(DT, { tap: true, ptr: { x, y } });
    g.update(DT, { tap: true, ptr: { x: b.x + 43 + 20, y: b.y + 20 } }); // the second card: beanie
    assert.equal(g.towers[1] && g.towers[1].type, 'beanie');
    const before = g.coins;
    g.coins = 100;
    g.update(DT, { tap: true, ptr: { x, y } });
    assert.equal(g.towers[1].lvl, 2, 'a tap on a tower upgrades it');
    assert.ok(before < 100);
});

test('keys work too: arrows choose, SPACE builds and upgrades, down is the speed button', () => {
    const g = HD.create(0);
    g.update(DT, { right: true });
    g.update(DT, {});
    assert.equal(g.cursor, 1);
    g.update(DT, { fire: true, fireHit: true });
    g.update(DT, {});
    assert.equal(g.picker.spot, 1);
    g.update(DT, { fire: true, fireHit: true });
    assert.equal(g.towers[1].type, 'top');
    assert.equal(g.phase, 'break');
    g.update(DT, { down: true });
    assert.equal(g.phase, 'wave', 'in the break the speed button starts the wave now');
    g.update(DT, {});
    g.update(DT, { down: true });
    assert.equal(g.speed, 2);
});

test('the speed button: 1x, 2x, 3x, and back; fast-forward plays more per frame', () => {
    const g = HD.create(0);
    g.fastForward();
    assert.equal(g.phase, 'wave');
    assert.equal(g.speed, 1);
    g.fastForward(); assert.equal(g.speed, 2);
    g.fastForward(); assert.equal(g.speed, 3);
    g.fastForward(); assert.equal(g.speed, 1);
    const a = play(0, GOOD).frames, b = play(0, GOOD, { ff: 3 }).frames;
    assert.ok(b < a * 0.6, 'at 3x the game takes fewer frames (' + b + ' vs ' + a + ')');
});

test('no towers: the hats take the stable', () => {
    const { g } = play(0, []);
    assert.equal(g.done, 'lose');
    assert.equal(g.lives, 0);
    assert.ok(g.why);
});

test('a sensible defence wins all five waves in about two minutes, and it is the same every time', () => {
    const one = play(0, GOOD), two = play(0, GOOD);
    assert.equal(one.g.done, 'win');
    assert.equal(one.g.wave, 5);
    assert.ok(one.g.lives > 0 && one.g.lives <= one.g.maxLives);
    const secs = one.frames / 60;
    assert.ok(secs > 90 && secs < 200, 'a game at 1x takes 1.5 to 3 minutes, not ' + secs.toFixed(0) + ' s');
    assert.equal(two.g.score, one.g.score);
    assert.equal(two.frames, one.frames);
    // the door's stars read lives/maxLives and time/timeMax
    assert.equal(one.g.time, one.g.lives);
    assert.equal(one.g.timeMax, one.g.maxLives);
});

test('one lonely tower is not enough, and later levels are harder', () => {
    assert.equal(play(0, [[1, 'top']]).g.done, 'lose');
    const easy = play(0, GOOD.slice(0, 5)).g, hard = play(9, GOOD.slice(0, 5)).g;
    assert.equal(easy.done, 'win');
    assert.ok(hard.done === 'lose' || hard.lives < easy.lives, 'level 10 is harder than level 1');
});

test('each tower does its thing: beanies slow, santa hats hit a crowd', () => {
    const g = HD.create(0);
    g.coins = 999;
    g.build(1, 'beanie');
    g.fastForward();
    let slowed = false;
    for (let i = 0; i < 60 * 20 && !slowed; i++) { g.update(DT, {}); slowed = g.enemies.some(e => e.slowF < 1); }
    assert.ok(slowed, 'a beanie slowed a stack');

    const s = HD.create(0);
    s.coins = 999;
    s.build(5, 'santa');
    s.fastForward();
    let crowd = false;
    for (let i = 0; i < 60 * 40 && !crowd && !s.done; i++) {
        // walk the second stack right behind the first: a crowd
        if (s.enemies.length >= 2) s.enemies[1].d = s.enemies[0].d - 3;
        const before = s.enemies.map(e => e.hp);
        const ids = s.enemies.slice();
        s.update(DT, {});
        crowd = ids.filter((e, k) => e.hp < before[k]).length >= 2;
    }
    assert.ok(crowd, 'one gift hit two stacks at once');
});

test('the door opens in Arcade only', async () => {
    const arcade = await bootPage('/play/?mods=relaxed');
    assert.ok(arcade.eval('HatDash.enabledMods').includes('hat-defense'), 'on by default with Arcade');
    assert.equal(arcade.eval('HatDash.hatDefense.def.only()'), true, 'Arcade: the door may come');
    assert.deepEqual(arcade.errors, []);

    const twist = await bootPage('/play/?mods=moon');
    assert.ok(!twist.eval('HatDash.gameplayMods()').includes('relaxed'));
    assert.equal(twist.eval('HatDash.hatDefense ? HatDash.hatDefense.def.only() : false'), false, 'other rules: no door');

    const classic = await bootPage('/play/?classic');
    assert.ok(!classic.eval('HatDash.enabledMods').includes('hat-defense'), 'Classic loads no secret doors at all');
});

test('in a run, a door leads to Hat Defense in Arcade and never on other rules', async () => {
    /** the game behind each door that comes in a bot run (the bot runs past them), every core door already found */
    async function doors(mods) {
        const page = await bootPage('/play/?mods=autopilot,' + mods);
        assert.equal(page.eval('typeof HatDash.secretDoors.addGame'), 'function', 'mods/secret-doors.js takes outside games');
        page.run("(function(){var s=HatDash.secretDoors.state();HatDash.secretDoors.games.forEach(function(id){s.found[id]=1;});})()");
        const r = page.startRun({ seed: 3 });
        const seen = [];
        let last = null;
        while (!r.crashed && r.tick < 60 * 120 && seen.length < 3) {
            r.step(page.window.Runner.TICK_MS);
            const d = page.eval('HatDash.secretDoors.door && HatDash.secretDoors.door.gameId');
            if (d && d !== last) seen.push(d);
            last = d;
        }
        assert.deepEqual(page.errors, []);
        return seen;
    }
    const arcade = await doors('relaxed');
    assert.ok(arcade.length > 0, 'this test needs a door in the run; pick another seed if door rules changed');
    assert.ok(arcade.every(id => id === 'defense'), 'Arcade, every other door found: Hat Defense is the fresh one (' + arcade + ')');
    const moon = await doors('moon');
    assert.ok(moon.length > 0, 'this test needs a door in the Moon run');
    assert.ok(!moon.includes('defense'), 'other rules: never Hat Defense (' + moon + ')');
});
