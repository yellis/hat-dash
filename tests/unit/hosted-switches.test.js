/*
 * The hosted server's load switches as the page sees them: rankedDefault
 * (players who never chose start unranked on a busy day) in the config and in
 * scores.json, and the wait of a refusal (Retry-After) repeated in the reply
 * body as retryAfter, because a page on another origin cannot read the header.
 *
 *     node tests/unit/hosted-switches.test.js
 *
 * The server test listens on 127.0.0.1 only and keeps its data in a
 * temporary folder.
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');

const ROOT = path.join(__dirname, '..', '..');
const board = require(path.join(ROOT, 'tools', 'hosted', 'board.js'));
const config = require(path.join(ROOT, 'tools', 'hosted', 'config.js'));

const NOW = Date.UTC(2026, 11, 20, 12);
const fakeTokens = { dailySeed: () => 12345 };
const view = (switches) => board.publicView({ updated: null, top: {}, daily: {}, whiteHats: [] }, 'k', fakeTokens, 1, NOW, switches || {});
const ENV = (dir) => ({ HATDASH_SECRET: 'x'.repeat(40), HATDASH_DATA_DIR: dir || os.tmpdir(), HATDASH_ALLOWED_ORIGINS: 'https://example.test', HATDASH_ADMIN_PORT: '0' });

test('rankedDefault: on unless switched off, published in scores.json, checked in the config, listed in the example', () => {
    assert.equal(view().rankedDefault, true);
    assert.equal(view({ rankedDefault: true }).rankedDefault, true);
    assert.equal(view({ rankedDefault: false }).rankedDefault, false);

    const a = config.load([], ENV());
    assert.equal(a.cfg.switches.rankedDefault, true);
    assert.ok(!a.errors.some((e) => /rankedDefault/.test(e)));
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hatdash-switches-cfg-'));
    try {
        const file = path.join(dir, 'config.json');
        fs.writeFileSync(file, JSON.stringify({ switches: { rankedDefault: 'no' } }));
        assert.ok(config.load(['--config', file], ENV()).errors.some((e) => /switches\.rankedDefault/.test(e)));
        fs.writeFileSync(file, JSON.stringify({ switches: { rankedDefault: false } }));
        const b = config.load(['--config', file], ENV());
        assert.equal(b.cfg.switches.rankedDefault, false);
        assert.equal(b.cfg.switches.tokens, true, 'the other switches keep their defaults');
        assert.deepEqual(b.errors, []);
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
    const example = JSON.parse(fs.readFileSync(path.join(ROOT, 'deploy', 'config.example.json'), 'utf8'));
    assert.equal(example.switches.rankedDefault, true, 'deploy/config.example.json lists the switch');
});

test('a refused course (too many) says how long to wait, in the header and in the body', async () => {
    const { createApp } = require(path.join(ROOT, 'tools', 'hosted', 'server.js'));
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hatdash-switches-'));
    const { cfg, errors } = config.load([], ENV(dir));
    assert.deepEqual(errors, []);
    cfg.verify.workers = 1;
    cfg.responseJitterMs = [0, 0];
    cfg.limits.coursePerIp = { burst: 2, perMin: 1 };
    const app = createApp(cfg, { log: () => { } });
    await new Promise((r) => app.server.listen(0, '127.0.0.1', r));
    const port = app.server.address().port;
    const get = (p) => new Promise((resolve, reject) => {
        http.get({ host: '127.0.0.1', port, path: p, headers: { origin: 'https://example.test' } }, (res) => {
            let t = '';
            res.on('data', (c) => { t += c; });
            res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: JSON.parse(t) }));
        }).on('error', reject);
    });
    try {
        const v = '&v=' + app.ENGINE_VERSION;
        assert.equal((await get('/api/course?mode=random' + v)).status, 200);
        assert.equal((await get('/api/course?mode=random' + v)).status, 200);
        const r = await get('/api/course?mode=random' + v);
        assert.equal(r.status, 429);
        assert.equal(r.body.code, 'rate');
        assert.ok(Number(r.headers['retry-after']) > 0);
        assert.equal(r.body.retryAfter, Number(r.headers['retry-after']), 'the same wait in the body');
        const ok = await get('/health');
        assert.equal('retryAfter' in ok.body, false, 'only refusals carry a wait');
    } finally {
        await app.stop();
        fs.rmSync(dir, { recursive: true, force: true });
    }
});
