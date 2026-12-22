/*
 * The leaderboard's ranking rules (tools/leaderboard.js), on small hand-made
 * boards: best score first, ties to whoever handed it in first, one entry per
 * user (names compared without case), board categories (gameplay mods, and
 * touch-screen runs on boards of their own), and the bot league ("The Lazy
 * League"), which ranks by fewest inputs over a full ten-minute daily run.
 * No files are read or written: these are the pure functions only.
 *
 *     node tests/unit/leaderboard.test.js
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const lb = require('../../tools/leaderboard.js');

const at = (minute) => new Date(Date.UTC(2026, 0, 15, 12, minute)).toISOString();
const entry = (user, score, minute, more) => Object.assign({ user, score, at: at(minute) }, more);
const users = (list) => list.map((e) => e.user);

test('best score first; an equal score goes after the one handed in earlier', () => {
    let list = [];
    list = lb.insert(list, entry('ann', 100, 1), 5).list;
    list = lb.insert(list, entry('bob', 300, 2), 5).list;
    const r = lb.insert(list, entry('cat', 100, 3), 5);
    assert.deepEqual(users(r.list), ['bob', 'ann', 'cat']);
    assert.equal(r.rank, 3);
    // the same tie, handed in the other way round: the earlier entry still wins
    let other = lb.insert([], entry('cat', 100, 3), 5).list;
    other = lb.insert(other, entry('ann', 100, 1), 5).list;
    assert.deepEqual(users(other), ['ann', 'cat']);
});

test('a full board: a tie with the last place does not get in, a better score pushes it off', () => {
    const full = [entry('a', 500, 1), entry('b', 400, 2), entry('c', 300, 3)];
    assert.equal(lb.qualifies(full, 'z', 300, 3), false, 'a tie goes to whoever was first');
    assert.deepEqual(lb.insert(full, entry('z', 300, 9), 3), { list: full, rank: null });
    const r = lb.insert(full, entry('z', 301, 9), 3);
    assert.deepEqual(users(r.list), ['a', 'b', 'z']);
    assert.equal(r.rank, 3);
    assert.equal(lb.qualifies(full.slice(0, 2), 'z', 1, 3), true, 'a board with room takes any score');
});

test('one entry per user, names compared without case; only a better score replaces it', () => {
    const list = [entry('Ann', 400, 1), entry('bob', 300, 2)];
    assert.equal(lb.qualifies(list, 'ANN', 400, 10), false, 'the same score is not better');
    assert.equal(lb.qualifies(list, 'ann', 399, 10), false);
    const r = lb.insert(list, entry('aNN', 450, 5), 10);
    assert.deepEqual(users(r.list), ['aNN', 'bob']);
    assert.equal(r.rank, 1);
    // a user already on a full board is judged against their own entry, not the last place
    const full = [entry('a', 500, 1), entry('b', 400, 2), entry('c', 300, 3)];
    assert.equal(lb.qualifies(full, 'B', 350, 3), false);
    assert.deepEqual(users(lb.insert(full, entry('C', 450, 9), 3).list), ['a', 'C', 'b']);
});

test('board categories: the gameplay mods, "classic" without any, and touch runs apart', () => {
    assert.equal(lb.category({ mods: [], touchMode: false }), 'classic');
    assert.equal(lb.category({ mods: [], touchMode: true }), 'classic' + lb.TOUCH_SUFFIX);
    assert.equal(lb.TOUCH_SUFFIX, '@touch');
    assert.equal(lb.category({ mods: ['hard-hat', 'moon'], touchMode: false }), 'hard-hat+moon');
    assert.equal(lb.category({ mods: ['hard-hat', 'moon'], touchMode: true }), 'hard-hat+moon@touch');
});

test('the bot league is any category with the autopilot in it', () => {
    assert.equal(lb.isBotCategory('autopilot'), true);
    assert.equal(lb.isBotCategory('autopilot@touch'), true);
    assert.equal(lb.isBotCategory('autopilot+moon'), true);
    assert.equal(lb.isBotCategory('classic'), false);
    assert.equal(lb.isBotCategory('autopilot-ish'), false);
    assert.equal(lb.isBotCategory(''), false);
    assert.equal(lb.isBotCategory(undefined), false);
});

test('the bot league ranks by fewest inputs, ties to the earlier, and only better replaces', () => {
    const S = 99999; // every placed bot run lasts the full ten minutes, so scores are alike
    let list = [];
    list = lb.insert(list, entry('ann', S, 1, { inputs: 40 }), 3).list;
    list = lb.insert(list, entry('bob', S, 2, { inputs: 25 }), 3).list;
    list = lb.insert(list, entry('cat', S, 3, { inputs: 40 }), 3).list;
    assert.deepEqual(users(list), ['bob', 'ann', 'cat']);
    assert.equal(lb.qualifies(list, 'dan', S, 3, 40), false, 'a tie with the last place goes to whoever was first');
    const r = lb.insert(list, entry('dan', S, 4, { inputs: 39 }), 3);
    assert.deepEqual(users(r.list), ['bob', 'dan', 'ann']);
    assert.equal(r.rank, 2);
    assert.equal(lb.qualifies(list, 'BOB', S, 3, 25), false, 'the same count is not better');
    assert.equal(lb.qualifies(list, 'BOB', S, 3, 24), true);
    // a higher score does not help in the bot league
    assert.equal(lb.qualifies(list, 'dan', S * 2, 3, 41), false);
});

test('a bot run places only on a daily course and only after the full ten minutes', () => {
    assert.match(lb.lazyProblem(null, lb.BOT_RETIRE_TICKS), /daily course/);
    assert.match(lb.lazyProblem('2026-01-15', lb.BOT_RETIRE_TICKS - 1), /ten minutes/);
    assert.match(lb.lazyProblem('2026-01-15', undefined), /ten minutes/);
    assert.equal(lb.lazyProblem('2026-01-15', lb.BOT_RETIRE_TICKS), null);
    assert.equal(lb.lazyProblem('2026-01-15', lb.BOT_RETIRE_TICKS + 500), null);
});

test('the board sizes the game is told about', () => {
    assert.deepEqual(lb.LIMITS, { top: 50, daily: 25 });
});
