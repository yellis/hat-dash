/*
 * Hosted mode: the play page reads the leaderboard straight from the server
 * (GET /api/scores), and falls back to the published scores.json when the
 * server fails or answers nonsense. With Ranked off it never calls the server.
 *
 *     node tests/unit/hosted-live-board.test.js
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { bootPage } = require('../lib/page.js');

const API = 'http://localhost:8777/api';
const board = (user) => ({
    limits: { top: 50, daily: 25, minScore: 0 }, submits: true, tokens: true, links: true, dailySeeds: {}, daily: {},
    top: { classic: [{ user, score: 5000, seconds: 60, id: 'a1' }], relaxed: [{ user, score: 5000, seconds: 60, id: 'a1' }] }
});

async function boardText(live, storage) {
    const calls = [];
    const page = await bootPage('/play/?classic', {
        storage: storage || {},
        fetch: (href) => {
            calls.push(href);
            if (href === API + '/scores') return live;
            if (href.startsWith(API + '/course')) return { body: { ok: true, maxAgeMs: 90000, token: { v: 1, seed: 7001, issuedAt: 1, mode: 'random', day: '', ev: 1, sig: 'sig' } } };
            if (/scores\.json$/.test(new URL(href).pathname)) return { body: board('Published') };
            return null;
        },
        afterScript: { 'play/js/config.js': 'HatDash.config.api = ' + JSON.stringify(API) + ';' }
    });
    for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 5));
    return { text: page.eval('document.querySelector("#leaderboard").textContent'), calls };
}

test('Ranked on: the list comes from the server, and the published file is not asked for', async () => {
    const r = await boardText({ body: board('Live') });
    assert.match(r.text, /Live/);
    assert.ok(!r.calls.some((u) => /scores\.json/.test(u)));
});

test('the server refuses, breaks or answers something else: the published list shows', async () => {
    for (const live of [{ status: 429, body: { ok: false } }, { status: 500, body: {} }, { body: { ok: true } }, null]) {
        const r = await boardText(live);
        assert.match(r.text, /Published/, JSON.stringify(live));
        assert.ok(r.calls.includes(API + '/scores'));
    }
});

test('Ranked off: the server is never called, the published list shows', async () => {
    const r = await boardText({ body: board('Live') }, { 'hatdash.ranked': 'false' });
    assert.match(r.text, /Published/);
    assert.deepEqual(r.calls.filter((u) => u.startsWith(API)), []);
});
