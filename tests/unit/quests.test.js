/*
 * Arcade's daily quests (play/js/quests.js): the same three for everybody on
 * a given UTC day, progress counted only from runs that count under Arcade
 * rules, a star when all three are done, and a streak that lapses quietly.
 * Quests only observe: a run plays and encodes the same with them.
 *
 *     node tests/unit/quests.test.js
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { bootPage } = require('../lib/page.js');
const { verify } = require('../../tools/verify.js');

const DAY = Date.UTC(2026, 0, 15, 12);
const pick = (page, day) => page.eval('HatDash.quests.pick(' + JSON.stringify(day) + ')');

test('quests are picked from the date: the same three on every page that day, others on other days', async () => {
    const a = await bootPage('/play/');
    const b = await bootPage('/play/?classic', { now: DAY + 5 * 3600 * 1000 });
    b.run('for (var i = 0; i < 1000; i++) Math.random();');
    const today = pick(a, '2026-01-15');
    assert.equal(today.length, 3);
    assert.deepEqual(pick(b, '2026-01-15'), today, 'two pages, the same day, the same quests');
    assert.deepEqual(a.eval('HatDash.quests.pick()'), today, 'no day given means today (UTC)');
    const ids = today.map((q) => q.id);
    assert.equal(new Set(ids).size, 3, 'three different quests');
    const groups = today.map((q) => a.eval('HatDash.quests.pool.filter(function (p) { return p.id == "' + q.id + '"; })[0].group || null')).filter(Boolean);
    assert.equal(new Set(groups).size, groups.length, 'never two quests about the same thing');
    let differ = 0;
    for (let d = 1; d <= 20; d++) {
        const day = '2026-02-' + String(d).padStart(2, '0');
        const q = pick(a, day);
        assert.equal(q.length, 3, day);
        if (JSON.stringify(q) != JSON.stringify(today)) differ++;
        q.forEach((x) => assert.ok(x.n >= 1 && typeof x.text == 'string' && x.text.length > 0, day + ' ' + x.id));
    }
    assert.ok(differ >= 18, 'the quests change from day to day (' + differ + ' of 20 differ)');
});

test('progress: a run quest keeps the best run, a day quest adds up, and all three done is a star', async () => {
    const page = await bootPage('/play/');
    // what one run is worth to each kind of quest
    const m = (id, r, seen) => page.eval('HatDash.quests._test.measure(' + JSON.stringify(id) + ', 1, ' + JSON.stringify(r) + ', ' + JSON.stringify(seen) + ')');
    assert.equal(m('score', { score: 420 }, {}), 420);
    assert.equal(m('seconds', { durationMs: 61900 }, {}), 61);
    assert.equal(m('no-duck', { score: 300 }, { ducked: true }), 0);
    assert.equal(m('no-duck', { score: 300 }, { ducked: false }), 300);
    assert.equal(m('treats-day', {}, { treats: 4 }), 4);
    assert.equal(m('daily', {}, { daily: false }), 0);
    assert.equal(m('stairway', {}, { climbed: true }), 1);

    const today = page.eval('HatDash.quests.state().day');
    assert.equal(today, '2026-01-15');
    const q = pick(page, today);   // the real picks for this day
    const seen = { treats: 0, pennants: 0, drops: 0, ducked: true, climbed: false, daily: false };
    const one = page.eval('HatDash.quests._test.record({ score: 50, durationMs: 9000 }, ' + JSON.stringify(seen) + ')');
    assert.equal(one.star, false);
    const s1 = page.stored('quests');
    q.forEach((x) => assert.ok(s1.prog[x.id] >= 0 && s1.prog[x.id] <= x.n, x.id + ' progress kept within its target'));
    if (q.some((x) => x.id == 'runs')) assert.equal(s1.prog.runs, 1, 'a day quest adds a run');

    // a run that meets everything: every quest done, one star, a streak of one
    const big = { treats: 99, pennants: 99, drops: 99, ducked: false, climbed: true, daily: true };
    let last;
    for (let i = 0; i < 25; i++) last = page.eval('HatDash.quests._test.record({ score: 5000, durationMs: 600000 }, ' + JSON.stringify(big) + ')');
    const s2 = page.stored('quests');
    q.forEach((x) => assert.equal(s2.prog[x.id], x.n, x.id + ' done'));
    assert.equal(s2.stars, 1, 'one star a day, however many runs');
    assert.equal(s2.streak, 1);
    assert.equal(s2.lastStar, today);
    assert.equal(last.star, false, 'the star came once');
});

test('the streak grows day by day and lapses quietly after a day without a star', async () => {
    const page = await bootPage('/play/', { storage: { 'hatdash.quests': JSON.stringify({ day: '2026-01-14', prog: {}, stars: 4, streak: 3, best: 5, lastStar: '2026-01-14' }) } });
    const st = page.eval('HatDash.quests.state()');
    assert.equal(st.day, '2026-01-15', 'a new day starts with no progress');
    assert.deepEqual(st.prog, {});
    assert.equal(page.eval('HatDash.quests._test.streakNow(HatDash.quests.state())'), 3, 'yesterday\'s star keeps the streak');
    const big = { treats: 99, pennants: 99, drops: 99, ducked: false, climbed: true, daily: true };
    const r = page.eval('HatDash.quests._test.record({ score: 5000, durationMs: 600000 }, ' + JSON.stringify(big) + ')');
    assert.equal(r.star, true);
    assert.deepEqual([page.stored('quests').streak, page.stored('quests').stars, page.stored('quests').best], [4, 5, 5]);

    const gap = await bootPage('/play/', { storage: { 'hatdash.quests': JSON.stringify({ day: '2026-01-12', prog: {}, stars: 4, streak: 3, best: 3, lastStar: '2026-01-12' }) } });
    assert.equal(gap.eval('HatDash.quests._test.streakNow(HatDash.quests.state())'), 0, 'a missed day: the streak shows 0, nothing else is lost');
    gap.eval('HatDash.quests._test.record({ score: 5000, durationMs: 600000 }, ' + JSON.stringify(big) + ')');
    assert.deepEqual([gap.stored('quests').streak, gap.stored('quests').stars, gap.stored('quests').best], [1, 5, 3]);
});

test('real runs: Arcade counts and shows the quests on the card; Classic and the bot do not', async () => {
    const page = await bootPage('/play/');
    assert.equal(page.$('#quests').hidden, false, 'Arcade shows today\'s quests under the game');
    assert.equal(page.$('#quests').querySelectorAll('li').length, 3);
    page.startRun({ seed: 1234 });
    const run = await page.runUntilCrash();
    await page.advance(10);
    const s = page.stored('quests');
    assert.ok(s && s.day == '2026-01-15', 'the run was counted');
    const q = pick(page, '2026-01-15');
    if (q.some((x) => x.id == 'runs')) assert.equal(s.prog.runs, 1);
    if (q.some((x) => x.id == 'score')) assert.equal(s.prog.score, Math.min(run.score, q.find((x) => x.id == 'score').n));
    assert.equal(page.$('#result-quests').hidden, false, 'the result card lists them');
    assert.equal(page.$('#quests').hidden, true, 'and the box under the game steps aside for it');
    assert.deepEqual(page.errors, []);

    const classic = await bootPage('/play/?classic');
    assert.equal(classic.$('#quests').hidden, true, 'Classic has no quests');
    classic.startRun({ seed: 1234 });
    await classic.runUntilCrash();
    await classic.advance(10);
    assert.equal(classic.stored('quests'), undefined, 'a Classic run moves nothing');

    const bot = await bootPage('/play/?mods=autopilot,relaxed');
    await bot.botRun({ seed: 1234, ticks: 600 });
    await bot.advance(10);
    assert.equal(bot.stored('quests'), undefined, 'the bot\'s runs move nothing');
});

test('quests only observe: an Arcade run with quests on verifies with the referee, which has none', async () => {
    const page = await bootPage('/play/');
    page.startRun({ seed: 99 });
    const a = await page.runUntilCrash();
    await page.advance(10);
    assert.ok(page.stored('quests'), 'the quests saw the run');
    const v = verify(a.code);
    assert.equal(v.ok, true, v.reason);
    assert.equal(v.score, a.score);
});
