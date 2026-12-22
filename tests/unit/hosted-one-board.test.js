/*
 * One leaderboard for keyboards and touch screens (tools/hosted/board.js).
 * A touch-screen run goes on the same board as a keyboard run, its row marked
 * touch; lists stored apart before that ("X@touch") are merged when the board
 * is opened (tools/hosted/store.js).
 *
 *     node tests/unit/hosted-one-board.test.js
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const board = require(path.join(ROOT, 'tools', 'hosted', 'board.js'));
const lb = require(path.join(ROOT, 'tools', 'leaderboard.js'));

const NOW = Date.UTC(2026, 11, 20, 12);
const at = (min) => new Date(NOW + min * 60000).toISOString();
const row = (user, score, more) => Object.assign({ user, name: user, score, seconds: 10, jumps: 5, at: at(0), id: user + '-' + score }, more);

test('a touch run and a keyboard run are for the same board', () => {
    const token = { mode: 'random' };
    const key = board.targets(token, { mods: ['relaxed'], touchMode: false }, NOW);
    const touch = board.targets(token, { mods: ['relaxed'], touchMode: true }, NOW);
    assert.equal(key.cat, 'relaxed');
    assert.equal(touch.cat, 'relaxed');
    assert.equal(board.targets(token, { mods: [], touchMode: true }, NOW).cat, 'classic');
    // the bot league is still the bot league
    assert.equal(board.targets(token, { mods: ['autopilot'], touchMode: true }, NOW).lazy, true);
});

test('the verdict names the board without "(touch)"', () => {
    const t = board.targets({ mode: 'random' }, { mods: [], touchMode: true }, NOW);
    const msg = board.message({ score: 100, seconds: 9, jumps: 4 }, t, { top: 2, daily: null });
    assert.match(msg, /#2 on the all-time Classic board\./);
    assert.doesNotMatch(msg, /touch/i);
});

test('stored touch lists are merged into their boards: best first, rows marked, one row a player', () => {
    const b = {
        rev: 3, updated: null,
        top: {
            relaxed: [row('pA', 1786), row('pB', 300)],
            'relaxed@touch': [row('pC', 527), row('pB', 400)],
            'classic@touch': [row('pD', 50)]
        },
        daily: { '2026-12-20': { 'relaxed@touch': [row('pC', 200)] } }
    };
    assert.equal(board.mergeTouchBoards(b), 3);
    assert.deepEqual(Object.keys(b.top).sort(), ['classic', 'relaxed']);
    assert.deepEqual(b.top.relaxed.map((e) => [e.user, e.score, e.touch === true]),
        [['pA', 1786, false], ['pC', 527, true], ['pB', 400, true]]);
    assert.deepEqual(b.top.classic.map((e) => [e.user, e.touch]), [['pD', true]]);
    assert.deepEqual(Object.keys(b.daily['2026-12-20']), ['relaxed']);
    assert.equal(b.daily['2026-12-20'].relaxed[0].touch, true);
    assert.equal(b.rev, 4, 'the public board changed');
    // a second time: nothing left to do
    assert.equal(board.mergeTouchBoards(b), 0);
    assert.equal(b.rev, 4);
});

test('a merged board is no longer than the limit', () => {
    const n = lb.LIMITS.top;
    const b = { rev: 0, top: { classic: [], 'classic@touch': [] }, daily: {} };
    for (let i = 0; i < n; i++) {
        b.top.classic.push(row('k' + i, 1000 - i));
        b.top['classic@touch'].push(row('t' + i, 2000 - i));
    }
    board.mergeTouchBoards(b);
    assert.equal(b.top.classic.length, n);
    assert.equal(b.top.classic[0].user, 't0');
    assert.ok(b.top.classic.every((e) => e.touch === true), 'the fifty best here were all touch runs');
});

test('the published file carries the mark, and a new touch run lands on the one board', () => {
    const b = { rev: 0, updated: null, top: { relaxed: [row('pA', 900)] }, daily: {}, whiteHats: [], seen: [], players: {} };
    const t = board.targets({ mode: 'random' }, { mods: ['relaxed'], touchMode: true }, NOW);
    const ranks = board.place(b, t, row('pC', 950, { touch: true }), NOW);
    assert.equal(ranks.top, 1);
    const pub = board.publicView(b, 'k', { dailySeed: () => 1 }, 1, NOW, {});
    assert.deepEqual(Object.keys(pub.top), ['relaxed']);
    assert.deepEqual(pub.top.relaxed.map((e) => [e.user, e.touch]), [['pC', true], ['pA', undefined]]);
});

test('opening the store merges the lists once and saves the board', () => {
    const { Store } = require(path.join(ROOT, 'tools', 'hosted', 'store.js'));
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hd-one-board-'));
    try {
        fs.writeFileSync(path.join(dir, 'board.json'), JSON.stringify({
            rev: 7, top: { relaxed: [row('pA', 1786)], 'relaxed@touch': [row('pC', 527)] }, daily: {}
        }));
        const logs = [];
        const s = new Store({ dataDir: dir }, (m) => logs.push(m)).open();
        assert.deepEqual(Object.keys(s.board.top), ['relaxed']);
        assert.deepEqual(s.board.top.relaxed.map((e) => e.user), ['pA', 'pC']);
        assert.equal(s.board.rev, 8);
        assert.ok(logs.some((m) => /merged 1 touch-screen board/.test(m)));
        assert.ok(s.dirty.has('board'), 'the merged board is written back');
        if (s.timer) clearTimeout(s.timer);
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
});
