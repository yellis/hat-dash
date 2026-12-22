/*
 * Verified hats in hosted mode (tools/hosted/): the referee's child process
 * proves the hats along with the verdict, and the published scores.json
 * (board.publicView) carries only hat ids the referee can name. Old rows,
 * with no hats, publish exactly as before.
 *
 *     node tests/unit/hosted-hats.test.js
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { fork } = require('child_process');

const ROOT = path.join(__dirname, '..', '..');
const board = require(path.join(ROOT, 'tools', 'hosted', 'board.js'));
const { verify } = require(path.join(ROOT, 'tools', 'verify.js'));
const hatsProof = require(path.join(ROOT, 'tools', 'hats-proof.js'));
const golden = JSON.parse(fs.readFileSync(path.join(ROOT, 'tests', 'golden', 'replays.json'), 'utf8')).cases;
const gold = (name) => golden.find((c) => c.name === name).code;

const NOW = Date.UTC(2026, 11, 20, 12);
const fakeTokens = { dailySeed: () => 12345 };
const row = (more) => Object.assign({
    user: 'k1', name: 'ann', score: 900, seconds: 60, jumps: 50, at: new Date(NOW).toISOString(),
    id: '0123456789abcdef', ip: 'secret-ip-hash', dev: 'secret-device-hash', cat: 'classic'
}, more);
const view = (entries) => board.publicView({ updated: null, top: { classic: entries }, daily: {}, whiteHats: [] }, 'k', fakeTokens, 1, NOW, {}).top.classic;

test('scores.json carries a row\'s proven hats, rarest first, and nothing that is not a referee hat', () => {
    const out = view([
        row({ hats: ['moonlit-nightcap', 'stratosphere-tiara'] }),
        row({ id: '1123456789abcdef', hats: ['tinkerer', '<img src=x>', 'moonlit-nightcap'] }),
        row({ id: '2123456789abcdef', hats: 'moonlit-nightcap' }),
        row({ id: '3123456789abcdef' })
    ]);
    assert.deepEqual(out[0].hats, ['stratosphere-tiara', 'moonlit-nightcap'], 'kept in the rarity order');
    assert.deepEqual(out[1].hats, ['moonlit-nightcap'], 'unknown ids are dropped');
    assert.equal('hats' in out[2], false, 'not a list: no hats');
    assert.deepEqual(Object.keys(out[3]).sort(), ['at', 'id', 'jumps', 'score', 'seconds', 'user'], 'an old row publishes as before');
    for (const e of out) assert.ok(!('ip' in e) && !('dev' in e) && !('cat' in e), 'private fields stay private');
});

test('the date on the course token decides Festive Bobble Hat, after the child\'s proof', () => {
    const proof = { hats: ['moonlit-nightcap'], gameHats: ['first-hoof', 'night-mode'] };
    assert.deepEqual(hatsProof.withDate(proof, Date.UTC(2026, 11, 22)).hats, ['moonlit-nightcap', 'festive-bobble-hat']);
    assert.deepEqual(hatsProof.withDate(proof, Date.UTC(2026, 11, 1)).hats, ['moonlit-nightcap']);
    assert.deepEqual(hatsProof.withDate(undefined, Date.UTC(2026, 11, 22)).hats, [], 'an older child that sent no hats: a bare row');
});

test('the referee\'s child process sends the hats with an unchanged verdict', async () => {
    const code = gold('classic 1 min');
    const child = fork(path.join(ROOT, 'tools', 'hosted', 'verify-child.js'), [], { env: {}, stdio: ['ignore', 'ignore', 'inherit', 'ipc'] });
    try {
        const ask = (job) => new Promise((resolve) => {
            child.once('message', resolve);
            child.send(job);
        });
        const r = await ask({ id: 1, code, trace: false });
        assert.equal(r.id, 1);
        assert.deepEqual(r.out.verify, JSON.parse(JSON.stringify(verify(code))), 'the verdict is what verify() says on its own (as sent over IPC)');
        assert.deepEqual(r.out.hats.hats, ['moonlit-nightcap']);
        assert.ok(r.out.hats.gameHats.includes('night-mode'));
        const bad = await ask({ id: 2, code: code.replace(':901:', ':902:'), trace: false });
        assert.equal(bad.out.verify.ok, false);
        assert.equal(bad.out.hats, undefined, 'a run that does not verify gets no hat pass');
    } finally {
        child.kill();
    }
});
