/*
 * Flair (mods/flair.js): Arcade's cosmetic delights. It must never change a
 * run: the same seed and the same keys give the same replay code with it on
 * or off, and that code verifies. Its near-miss detector reads the engine's
 * own collision boxes and agrees with checkForCollision about every hit. The
 * rainbow pennant is picked by the UTC day and stays the same all day.
 *
 *     node tests/unit/flair.test.js
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { bootPage } = require('../lib/page.js');
const { verify } = require('../../tools/verify.js');
const sim = require('../../play/js/sim.js');

const SEEDS = [3, 11];

test('on by default in Arcade; off in Classic, with ?plain, and when switched off in the mod list', async () => {
    const arcade = await bootPage('/play/');
    assert.ok(arcade.eval('HatDash.enabledMods').indexOf('flair') >= 0, 'on in Arcade');
    assert.ok(arcade.eval('HatDash.enabledMods').indexOf('relaxed') >= 0);
    for (const [url, opts] of [['/play/?classic', {}], ['/play/?plain&mods=relaxed', {}], ['/play/', { storage: { 'hatdash.modsOff': ['flair'] } }]]) {
        const page = await bootPage(url, opts);
        assert.equal(page.eval('HatDash.enabledMods').indexOf('flair'), -1, 'off on ' + url + ' ' + JSON.stringify(opts));
    }
    // listed in the mod picker, so it can be switched off
    const entry = arcade.eval('HatDash.modIndex').find((m) => m.id == 'flair');
    assert.ok(entry && entry['default'] && !entry.gameplay && !entry.hidden);
});

test('replays are unchanged with flair on: the same code as with it off, and it verifies', async () => {
    for (const seed of SEEDS) {
        const on = await bootPage('/play/');
        const a = await on.botRun({ seed, ticks: 2400 });
        const st = on.eval('HatDash.flair.lastRun');
        assert.ok(st && st.total > 0, 'seed ' + seed + ': the bot has close ones (it jumps late), so the detector ran');
        const off = await bootPage('/play/', { storage: { 'hatdash.modsOff': ['flair'] } });
        const b = await off.botRun({ seed, ticks: 2400 });
        assert.equal(a.code, b.code, 'seed ' + seed + ': the same replay code with flair on and off');
        assert.equal(sim.decode(a.code).mods.indexOf('flair'), -1, 'cosmetic: never in a replay code');
        const v = verify(a.code);
        assert.equal(v.ok, true, 'verifies: ' + v.reason);
        assert.equal(v.score, a.score);
        // and the replay played back on a page with flair on ends the same way
        const again = await on.playReplay(a.code);
        assert.equal(again.score, a.score);
        assert.equal(again.ticks, a.ticks);
        assert.deepEqual(on.errors, [], 'no errors with flair on');
    }
});

test('the near-miss detector agrees with the engine\'s collision check, box for box', async () => {
    const page = await bootPage('/play/');
    await page.botRun({ seed: 5, ticks: 1 });
    const out = page.run(`(function () {
        var I = Runner.internals, F = HatDash.flair._pure, r = Runner.instance_, t = r.tRex;
        var n = 0, bad = [], near = 0, apart = 0;
        var keep = { x: t.xPos, y: t.yPos, d: t.ducking, s: t.status };
        I.Obstacle.types.forEach(function (type, k) {
            for (var size = 1; size <= (k == 2 ? 1 : 3); size++) {
                var o = { xPos: 0, yPos: 0, size: size, typeConfig: type, collisionBoxes: [] };
                type.collisionBoxes.forEach(function (b) { o.collisionBoxes.push(new I.CollisionBox(b.x, b.y, b.width, b.height)); });
                if (size > 1 && o.collisionBoxes.length >= 2) { // as the engine's Obstacle.init does
                    var w = type.width * size;
                    o.collisionBoxes[1].width = w - o.collisionBoxes[0].width - o.collisionBoxes[2].width;
                    o.collisionBoxes[2].x = w - o.collisionBoxes[2].width;
                } else if (size > 1) o.collisionBoxes[0].width = type.width * size - 2 * o.collisionBoxes[0].x;
                [false, true].forEach(function (duck) {
                    t.ducking = duck;
                    for (var ty = 20; ty <= 93; ty += 3) {
                        t.yPos = duck ? 93 : ty; // ducking is on the ground
                        for (var ox = -10; ox <= 110; ox += 1) {
                            for (var oy = 50; oy <= 110; oy += 5) {
                                o.xPos = t.xPos + ox; o.yPos = oy;
                                var m = F.measure(o, t, I.Trex), hit = !!I.checkForCollision(o, t);
                                n++;
                                if (m.hit !== hit && bad.length < 5) bad.push({ type: type.type, size: size, duck: duck, ty: t.yPos, ox: ox, oy: oy, m: m.hit, engine: hit });
                                if (!hit && m.gap <= F.NEAR) near++;
                                if (!hit && m.gap > F.NEAR) apart++;
                                if (hit && m.gap !== 0) bad.push({ gapWhenHit: m.gap });
                            }
                        }
                        if (duck) break;
                    }
                });
            }
        });
        t.xPos = keep.x; t.yPos = keep.y; t.ducking = keep.d; t.status = keep.s;
        return JSON.stringify({ n: n, bad: bad, near: near, apart: apart });
    })()`);
    const res = JSON.parse(out);
    assert.ok(res.n > 100000, 'many positions tried: ' + res.n);
    assert.deepEqual(res.bad, [], 'the detector and checkForCollision agree everywhere');
    assert.ok(res.near > 1000 && res.apart > res.near, 'close and clear misses both occur: ' + res.near + ' / ' + res.apart);
});

test('a clearance is measured in pixels: one pixel further than a touch is a gap of 1', async () => {
    const page = await bootPage('/play/');
    const r = page.eval(`(function () {
        var F = HatDash.flair._pure;
        var a = { x: 0, y: 0, width: 10, height: 10 };
        return [F.gap(a, { x: 10, y: 0, width: 5, height: 5 }), F.gap(a, { x: 11, y: 0, width: 5, height: 5 }),
            F.gap(a, { x: 0, y: 14, width: 5, height: 5 }), F.gap(a, { x: 9, y: 9, width: 5, height: 5 })];
    })()`);
    assert.deepEqual(r, [0, 1, 4, -1]);
});

test('the day\'s rainbow pennant is the same all day (UTC), one of the first three, and not the same every day', async () => {
    const page = await bootPage('/play/');
    const days = page.eval(`(function () {
        var F = HatDash.flair._pure, out = [];
        for (var d = 0; d < 40; d++) {
            var start = Date.UTC(2026, 11, 1 + d), picks = {};
            for (var m = 0; m < 24 * 60; m += 7) picks[F.rainbowPick(F.utcDay(start + m * 60000))] = 1;
            picks[F.rainbowPick(F.utcDay(start + 86399999))] = 1;   // 23:59:59.999
            out.push({ day: F.utcDay(start), picks: Object.keys(picks).map(Number) });
        }
        return out;
    })()`);
    days.forEach((d) => {
        assert.equal(d.picks.length, 1, d.day + ': one pennant all day');
        assert.ok(d.picks[0] >= 1 && d.picks[0] <= 3, d.day + ': the 1st, 2nd or 3rd pennant');
    });
    assert.equal(new Set(days.map((d) => d.picks[0])).size, 3, 'over 40 days every choice comes up');
    // the page marks that pennant, on any run of the day, at any time of day
    const at = async (hour) => {
        const p = await bootPage('/play/', { now: Date.UTC(2026, 11, 8, hour, 30) });
        p.startRun({ seed: 4 });
        return p.eval('HatDash.flair.state().rainbowAt');
    };
    const morning = await at(0), evening = await at(23);
    assert.equal(morning, evening);
    assert.equal(morning, page.eval('HatDash.flair._pure.rainbowPick("2026-12-08")'));
});

test('found today: no rainbow pennant until tomorrow (UTC), and the secret is in the secrets list', async () => {
    const page = await bootPage('/play/', {
        now: Date.UTC(2026, 11, 8, 12), storage: { 'hatdash.flair': { rainbowDay: '2026-12-08', rainbows: 2 } }
    });
    page.startRun({ seed: 4 });
    assert.equal(page.eval('HatDash.flair.state().rainbowAt'), 0, 'already found today');
    const extra = page.eval('(HatDash.secretExtras || []).map(function (f) { return f(); }).filter(Boolean)');
    const mine = extra.find((s) => s.name == 'The rainbow pennant');
    assert.ok(mine && mine.found, 'listed, and found');
    const tomorrow = await bootPage('/play/', {
        now: Date.UTC(2026, 11, 9, 0, 1), storage: { 'hatdash.flair': { rainbowDay: '2026-12-08', rainbows: 2 } }
    });
    tomorrow.startRun({ seed: 4 });
    assert.ok(tomorrow.eval('HatDash.flair.state().rainbowAt') >= 1, 'a new day, a new rainbow');
});

test('the rainbow pennant: going under it is found, jumping over it is named on the game-over card', async () => {
    const seen = { found: 0, passed: 0 };
    for (const seed of [1, 2, 3, 4, 5, 6]) {
        const page = await bootPage('/play/', { now: Date.UTC(2026, 11, 8, 12) });
        await page.botRun({ seed, ticks: 3000 });
        const st = page.eval('HatDash.flair.state()'), last = page.eval('HatDash.flair.lastRun');
        if (st.pennants < page.eval('HatDash.flair._pure.rainbowPick("2026-12-08")')) continue; // it never came
        const card = page.text('#result-secrets') || '';
        if (last.rainbow) {
            seen.found++;
            assert.equal(page.stored('flair').rainbowDay, '2026-12-08');
            assert.ok(page.text('#result-style').indexOf('rainbow pennant') >= 0);
        } else if (card.indexOf('a rainbow pennant') >= 0) seen.passed++;
        else assert.fail('seed ' + seed + ': the rainbow pennant came and went unmentioned');
        assert.deepEqual(page.errors, []);
    }
    assert.ok(seen.found + seen.passed >= 3, 'the rainbow pennant came in most runs: ' + JSON.stringify(seen));
});

test('close ones build a combo, and the best goes on the game-over card', async () => {
    const page = await bootPage('/play/');
    await page.botRun({ seed: 3, ticks: 2400 });
    const last = page.eval('HatDash.flair.lastRun');
    assert.ok(last.best >= 2, 'a combo: ' + JSON.stringify(last));
    const line = page.text('#result-style');
    assert.ok(line && line.indexOf('best combo ×' + last.best) >= 0, 'on the card: ' + line);
    assert.equal(page.$('#result-style').hidden, false);
});

test('holding Duck for 10 s on the start screen makes the next run the hat\'s, that run only', async () => {
    const page = await bootPage('/play/');
    page.key('ArrowDown', { up: false });
    await page.advance(9000);
    assert.equal(page.eval('HatDash.flair.hatNext()'), false, 'not yet at 9 s');
    await page.advance(1200);
    assert.equal(page.eval('HatDash.flair.hatNext()'), true, 'at 10 s');
    page.key('ArrowDown', { up: true });
    page.startRun({ seed: 2 });
    assert.equal(page.eval('HatDash.flair.state().hat'), true, 'this run is the hat\'s');
    page.step(120);
    await page.crash();
    page.startRun({ seed: 2 });
    assert.equal(page.eval('HatDash.flair.state().hat'), false, 'the next one is the unicorn\'s again');
    // a short press does nothing
    page.key('ArrowDown');
    await page.advance(11000);
    assert.equal(page.eval('HatDash.flair.hatNext()'), false);
    assert.deepEqual(page.errors, []);
});

test('the glow follows the quest streak: 3, 7 and 30 days', async () => {
    const page = await bootPage('/play/');
    assert.deepEqual(page.eval('[0, 2, 3, 6, 7, 29, 30, 400].map(HatDash.flair._pure.glowTier)'), [0, 0, 1, 1, 2, 2, 3, 3]);
    const streaky = await bootPage('/play/', {
        now: Date.UTC(2026, 11, 8, 12),
        storage: { 'hatdash.quests': { day: '2026-12-08', prog: {}, stars: 9, streak: 8, best: 8, lastStar: '2026-12-07' } }
    });
    streaky.startRun({ seed: 1 });
    assert.equal(streaky.eval('HatDash.flair.state().glow'), 2);
    streaky.step(60);
    assert.deepEqual(streaky.errors, []);
});

test('nothing goes over the hearts column, the plates, the year banner or the score', async () => {
    const page = await bootPage('/play/');
    const r = page.eval(`(function () {
        var b = HatDash.flair._pure.blocked;
        return [b(10, 40, false), b(150, 20, false), b(300, 20, false), b(550, 10, false), b(20, 90, true),
            b(60, 100, false), b(300, 70, false), b(560, 145, false)];
    })()`);
    assert.deepEqual(r, [true, true, true, true, true, false, false, false]);
});
