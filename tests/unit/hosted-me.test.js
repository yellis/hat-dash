/*
 * A player's hat and link in hosted mode (tools/hosted/): the private
 * players map in board.json (board.js: the hats proven in a player's runs and
 * the hat they picked), what scores.json publishes from it (the worn hat
 * first, "edit": true, nothing else), and POST /api/me (read, pick or clear a
 * hat, set, change or remove the link on every row of the player).
 *
 *     node tests/unit/hosted-me.test.js
 *
 * The server tests listen on 127.0.0.1 only and keep their data in a
 * temporary folder outside the repository.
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
const ops = require(path.join(ROOT, 'tools', 'hosted', 'ops.js'));
const config = require(path.join(ROOT, 'tools', 'hosted', 'config.js'));
const tokens = require(path.join(ROOT, 'tools', 'hosted', 'tokens.js'));
const { RARITY } = require(path.join(ROOT, 'tools', 'hats-proof.js'));

const NOW = Date.UTC(2026, 11, 20, 12);
const ORIGIN = 'https://example.test';
const fakeTokens = { dailySeed: () => 12345 };
const row = (more) => Object.assign({
    user: 'pk1', name: 'Test Pilot', score: 900, seconds: 60, jumps: 50, at: new Date(NOW).toISOString(),
    id: '0123456789abcdef', ip: 'secret-ip-hash', cat: 'classic', code: 'HD1:x'
}, more);

/* ------------------------------------------------------- the players map */

test('notePlayer keeps every proven hat of a player, rarest first; setWear takes only one of them', () => {
    const b = { top: {}, daily: {} };
    assert.equal(board.notePlayer(b, 'pk1', []), false, 'a run that proved nothing adds no record');
    assert.equal(b.players, undefined);
    assert.equal(board.notePlayer(b, 'pk1', ['moonlit-nightcap', 'not-a-hat']), true);
    assert.equal(board.notePlayer(b, 'pk1', ['stratosphere-tiara', 'moonlit-nightcap']), true);
    assert.equal(board.notePlayer(b, 'pk1', ['moonlit-nightcap']), false, 'nothing new');
    assert.deepEqual(b.players.pk1, { hats: ['stratosphere-tiara', 'moonlit-nightcap'], wear: null });
    assert.equal(board.setWear(b, 'pk1', 'four-oh-four-fez'), false, 'not proven: no change');
    assert.equal(b.players.pk1.wear, null);
    assert.equal(board.setWear(b, 'pk1', 'moonlit-nightcap'), true);
    assert.equal(b.players.pk1.wear, 'moonlit-nightcap');
    board.notePlayer(b, 'pk1', ['four-oh-four-fez']);
    assert.deepEqual(b.players.pk1, { hats: ['four-oh-four-fez', 'stratosphere-tiara', 'moonlit-nightcap'], wear: 'moonlit-nightcap' }, 'a new hat keeps the pick');
    assert.equal(board.setWear(b, 'pk1', null), true);
    assert.equal(b.players.pk1.wear, null);
    assert.equal(board.setWear(b, 'nobody', 'moonlit-nightcap'), false);
    assert.equal(board.notePlayer(b, '__proto__', ['moonlit-nightcap']), false);
});

test('loadPlayers: an old board.json without the map is empty; junk in it is dropped', () => {
    assert.deepEqual(board.loadPlayers(undefined), {});
    assert.deepEqual(board.loadPlayers([1, 2]), {});
    const raw = JSON.parse('{"pa":{"hats":["moonlit-nightcap","<b>"],"wear":"four-oh-four-fez"},"pb":{"hats":[]},"pc":"x",' +
        '"__proto__":{"hats":["moonlit-nightcap"]},"pd":{"hats":["festive-bobble-hat","moonlit-nightcap"],"wear":"festive-bobble-hat","extra":1}}');
    const p = board.loadPlayers(raw);
    assert.deepEqual(Object.keys(p).sort(), ['pa', 'pd']);
    assert.deepEqual(p.pa, { hats: ['moonlit-nightcap'], wear: null }, 'a pick that is not one of the hats is dropped');
    assert.deepEqual(p.pd, { hats: ['moonlit-nightcap', 'festive-bobble-hat'], wear: 'festive-bobble-hat' }, 'only hats and wear are kept');
});

test('prunePlayers keeps a player with a row on any board or in the shadow list, and drops the rest', () => {
    const b = {
        top: { classic: [row({ user: 'pa' })] }, daily: { '2026-12-20': { arcade: [row({ user: 'pb' })] } },
        players: { pa: { hats: ['moonlit-nightcap'], wear: null }, pb: { hats: ['moonlit-nightcap'], wear: null }, pc: { hats: ['moonlit-nightcap'], wear: null }, pd: { hats: ['moonlit-nightcap'], wear: null } }
    };
    const shadow = [{ verdict: 'shadow', entry: row({ user: 'pc' }) }];
    assert.equal(board.prunePlayers(b, shadow), 1);
    assert.deepEqual(Object.keys(b.players).sort(), ['pa', 'pb', 'pc']);
    const empty = { top: {}, daily: {} };
    assert.equal(board.prunePlayers(empty, []), 0);
    assert.deepEqual(empty.players, {});
});

test('remove and ban take a player\'s record with their last row; demote keeps it (the run is in the shadow list)', async () => {
    const store = {
        board: {
            top: { classic: [row({ user: 'pa', id: 'aa00000000000001' }), row({ user: 'pb', id: 'bb00000000000001', ip: 'ipb' })] }, daily: {},
            whiteHats: [], seen: [], strikes: {}, penaltyBox: {}, usedTokens: {}, rev: 0,
            players: { pa: { hats: ['moonlit-nightcap'], wear: 'moonlit-nightcap' }, pb: { hats: ['moonlit-nightcap'], wear: null } }
        },
        shadow: [], banned: [], mark() { },
        addShadow(item) { this.shadow.push(item); }
    };
    const ctx = { store, now: () => NOW };
    assert.equal((await ops.run(ctx, 'demote', ['aa0000'])).ok, true);
    assert.ok(store.board.players.pa, 'a demoted run is still the player\'s');
    assert.equal((await ops.run(ctx, 'remove', ['aa0000'])).ok, true);
    assert.equal(store.board.players.pa, undefined, 'gone with the last row');
    assert.equal((await ops.run(ctx, 'ban', ['ip', '0123456789abcdef'])).ok, true);
    assert.ok(store.board.players.pb, 'not that address');
    store.board.top.classic[0].ip = '0123456789abcdef';
    assert.equal((await ops.run(ctx, 'ban', ['name', 'test pilot'])).ok, true);
    assert.equal(store.board.players.pb, undefined);
    assert.match((await ops.run(ctx, 'stats', [])).text, /players\s+0/);
});

/* --------------------------------------------------------- scores.json */

test('scores.json: the worn hat first, "edit": true, and nothing of the players map', () => {
    const b = {
        updated: null, daily: {}, whiteHats: [],
        top: {
            classic: [
                row({ user: 'pa', hats: ['moonlit-nightcap', 'stratosphere-tiara'] }),       // picked one this run did not put first
                row({ user: 'pa', id: '1123456789abcdef' }),                                // a row with no hats of its own
                row({ user: 'pb', id: '2123456789abcdef', hats: ['moonlit-nightcap', 'four-oh-four-fez'] }), // no pick: the rarest
                row({ user: 'pc', id: '3123456789abcdef', hats: ['moonlit-nightcap'] }),     // a forged pick: ignored
                row({ user: 'pd', id: '4123456789abcdef' })                                 // nothing at all: as before
            ]
        },
        players: {
            pa: { hats: ['stratosphere-tiara', 'moonlit-nightcap'], wear: 'moonlit-nightcap' },
            pb: { hats: ['four-oh-four-fez', 'moonlit-nightcap'], wear: null },
            pc: { hats: ['moonlit-nightcap'], wear: 'four-oh-four-fez' }
        }
    };
    const out = board.publicView(b, 'k', fakeTokens, 1, NOW, {});
    assert.equal(out.edit, true);
    const rows = out.top.classic;
    assert.deepEqual(rows[0].hats, ['moonlit-nightcap', 'stratosphere-tiara']);
    assert.deepEqual(rows[1].hats, ['moonlit-nightcap'], 'a row whose own run proved nothing wears the pick');
    assert.deepEqual(rows[2].hats, ['four-oh-four-fez', 'moonlit-nightcap']);
    assert.deepEqual(rows[3].hats, ['moonlit-nightcap']);
    assert.deepEqual(Object.keys(rows[4]).sort(), ['at', 'code', 'id', 'jumps', 'score', 'seconds', 'user']);
    for (const e of rows) for (const h of e.hats || []) assert.ok(RARITY.includes(h));
    const text = JSON.stringify(out);
    for (const secret of ['"pa"', '"pb"', '"pc"', 'players', 'wear', 'secret-ip-hash']) assert.ok(!text.includes(secret), secret + ' stays private');
    assert.deepEqual(Object.keys(out).sort(), ['daily', 'dailySeeds', 'edit', 'engineVersion', 'limits', 'links', 'mode', 'notice', 'rankedDefault', 'submits', 'tokens', 'top', 'updated', 'whiteHats']);
});

/* ---------------------------------------------------------- the server */

async function startApp(tune, seed) {
    const { createApp } = require(path.join(ROOT, 'tools', 'hosted', 'server.js'));
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hatdash-me-'));
    if (seed) fs.writeFileSync(path.join(dir, 'board.json'), JSON.stringify(seed));
    const { cfg, errors } = config.load([], { HATDASH_SECRET: 'x'.repeat(40), HATDASH_DATA_DIR: dir, HATDASH_ALLOWED_ORIGINS: ORIGIN, HATDASH_ADMIN_PORT: '0' });
    assert.deepEqual(errors, []);
    cfg.verify.workers = 1;
    cfg.responseJitterMs = [0, 0];
    if (tune) tune(cfg);
    const app = createApp(cfg, { log: () => { } });
    await new Promise((r) => app.server.listen(0, '127.0.0.1', r));
    const port = app.server.address().port;
    const request = (method, p, body, headers) => new Promise((resolve, reject) => {
        const text = body === undefined ? '' : typeof body == 'string' ? body : JSON.stringify(body);
        const req = http.request({ host: '127.0.0.1', port, path: p, method, headers: Object.assign({ 'content-type': 'application/json', origin: ORIGIN, 'content-length': Buffer.byteLength(text) }, headers || {}) }, (res) => {
            let t = '';
            res.on('data', (c) => { t += c; });
            res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: t ? JSON.parse(t) : null }));
        });
        req.on('error', reject);
        req.end(text);
    });
    const me = (body, headers) => request('POST', '/api/me', body, headers);
    const keyOf = (deviceId) => board.playerKey(tokens.hashId(app.keys.device, deviceId));
    const done = async () => {
        await app.stop();
        fs.rmSync(dir, { recursive: true, force: true });
    };
    return { app, cfg, dir, me, request, keyOf, done };
}

const DEV = 'a'.repeat(32), OTHER = 'b'.repeat(32), NEWBIE = 'c'.repeat(32);

/** Two board rows and one shadowed run for DEV, one row for OTHER. */
function seedPlayers(s) {
    const pa = s.keyOf(DEV), pb = s.keyOf(OTHER);
    const b = s.app.store.board;
    b.top.classic = [
        row({ user: pa, hats: ['moonlit-nightcap'], link: 'https://github.com/test-pilot', at: '2026-12-20T10:00:00.000Z' }),
        row({ user: pb, name: 'Other', id: '1123456789abcdef', hats: ['moonlit-nightcap'], link: 'https://github.com/other' })
    ];
    b.daily['2026-12-20'] = { classic: [row({ user: pa, id: '2123456789abcdef', at: '2026-12-20T11:00:00.000Z' })] };
    s.app.store.shadow.push({ verdict: 'shadow', at: new Date().toISOString(), entry: row({ user: pa, id: '3123456789abcdef', link: 'https://github.com/test-pilot', at: '2026-12-20T09:00:00.000Z' }) });
    b.players[pa] = { hats: ['stratosphere-tiara', 'moonlit-nightcap'], wear: null };
    b.players[pb] = { hats: ['moonlit-nightcap'], wear: null };
    return { pa, pb };
}

const rowsOf = (s, key) => board.rowsOf(s.app.store.board, s.app.store.shadow, key);
const auditLines = (s) => {
    try { return fs.readFileSync(path.join(s.dir, 'audit', 'audit.jsonl'), 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)); } catch (e) { return []; }
};

test('/api/me: read, pick a proven hat, refuse one not proven, clear', async () => {
    const s = await startApp();
    try {
        const { pa } = seedPlayers(s);
        const rev0 = s.app.store.board.rev;
        const r = await s.me({ deviceId: DEV });
        assert.equal(r.status, 200);
        assert.deepEqual(r.body, {
            ok: true, rows: 3, name: 'Test Pilot', hats: ['stratosphere-tiara', 'moonlit-nightcap'], hat: null,
            link: 'https://github.com/test-pilot', message: 'You have 3 rows on the board.'
        });
        assert.equal(s.app.store.board.rev, rev0, 'a read changes nothing');
        assert.equal(auditLines(s).length, 0, 'a read is not logged');

        const pick = await s.me({ deviceId: DEV, hat: 'stratosphere-tiara' });
        assert.equal(pick.status, 200);
        assert.equal(pick.body.hat, 'stratosphere-tiara');
        assert.match(pick.body.message, /Stratosphere Tiara/);
        assert.match(pick.body.message, /within about 10 minutes/);
        assert.equal(s.app.store.board.players[pa].wear, 'stratosphere-tiara');
        assert.equal(s.app.store.board.rev, rev0 + 1, 'a change is published with the next round');
        const pub = board.publicView(s.app.store.board, s.app.keys, tokens, 1, Date.now(), {});
        assert.deepEqual(pub.top.classic[0].hats, ['stratosphere-tiara', 'moonlit-nightcap']);
        assert.deepEqual(pub.daily['2026-12-20'].classic[0].hats, ['stratosphere-tiara'], 'every row of the player wears it');
        assert.deepEqual(pub.top.classic[1].hats, ['moonlit-nightcap'], 'not another player\'s');

        const again = await s.me({ deviceId: DEV, hat: 'stratosphere-tiara' });
        assert.equal(again.status, 200);
        assert.match(again.body.message, /^Nothing to change/);
        assert.equal(s.app.store.board.rev, rev0 + 1);

        for (const hat of ['four-oh-four-fez', 'not-a-hat', '__proto__', 'hasOwnProperty']) {
            const no = await s.me({ deviceId: DEV, hat });
            assert.deepEqual([no.status, no.body.code], [400, 'hat'], hat);
        }
        assert.equal(s.app.store.board.players[pa].wear, 'stratosphere-tiara', 'a refusal changes nothing');
        const other = await s.me({ deviceId: OTHER, hat: 'stratosphere-tiara' });
        assert.deepEqual([other.status, other.body.code], [400, 'hat'], 'another player\'s hat is not yours');

        const clear = await s.me({ deviceId: DEV, hat: '' });
        assert.equal(clear.status, 200);
        assert.equal(clear.body.hat, null);
        assert.equal(s.app.store.board.players[pa].wear, null);
        const audit = auditLines(s).filter((a) => a.ev === 'me');
        assert.ok(audit.length >= 3);
        assert.ok(audit.every((a) => /^[0-9a-f]{16}$/.test(a.dev) && a.ip && a.status), 'device and address hashes, and the answer');
        assert.ok(audit.some((a) => a.hat === 'stratosphere-tiara' && a.changed.includes('hat')));
        assert.ok(!JSON.stringify(audit).includes(DEV), 'never the device id itself');
    } finally {
        await s.done();
    }
});

test('/api/me: set, change and remove the link on every row of the player, the shadowed run too', async () => {
    const s = await startApp();
    try {
        const { pa } = seedPlayers(s);
        const set = await s.me({ deviceId: DEV, link: 'http://www.gitlab.com/Test-Pilot/?tab=x' });
        assert.equal(set.status, 200);
        assert.equal(set.body.link, 'https://gitlab.com/Test-Pilot');
        assert.match(set.body.message, /on your 3 rows/);
        let mine = rowsOf(s, pa);
        assert.deepEqual(mine.board.concat(mine.shadow).map((e) => e.link), Array(3).fill('https://gitlab.com/Test-Pilot'));
        assert.equal(s.app.store.board.top.classic[1].link, 'https://github.com/other', 'another player\'s row is untouched');

        const change = await s.me({ deviceId: DEV, link: 'bsky.app/profile/test-pilot.bsky.social', hat: 'moonlit-nightcap' });
        assert.equal(change.status, 200);
        assert.equal(change.body.link, 'https://bsky.app/profile/test-pilot.bsky.social');
        assert.equal(change.body.hat, 'moonlit-nightcap', 'both at once');

        const off = await s.me({ deviceId: DEV, link: '' });
        assert.equal(off.status, 200);
        assert.equal(off.body.link, '');
        mine = rowsOf(s, pa);
        assert.ok(mine.board.concat(mine.shadow).every((e) => !('link' in e)));
        assert.ok(auditLines(s).some((a) => a.ev === 'me' && a.link === 'https://bsky.app/profile/test-pilot.bsky.social'), 'the link in full, as submit logs it');

        for (const bad of ['https://evil.com/x', 'javascript:alert(1)', 'https://github.com/login', 7]) {
            const r = await s.me({ deviceId: DEV, link: bad });
            assert.deepEqual([r.status, r.body.code], [400, 'link'], String(bad));
        }
        // a banned link cannot come back this way; nothing else in the same request changes either
        assert.equal((await ops.run({ store: s.app.store, now: () => Date.now() }, 'ban', ['link', 'github.com/test-pilot'])).ok, true);
        const banned = await s.me({ deviceId: DEV, link: 'https://github.com/TEST-PILOT', hat: '' });
        assert.deepEqual([banned.status, banned.body.code, banned.body.message], [400, 'link', 'Please use another link.']);
        assert.equal(s.app.store.board.players[pa].wear, 'moonlit-nightcap', 'the hat in a refused request is not changed');
        assert.ok(rowsOf(s, pa).board.every((e) => !e.link));
    } finally {
        await s.done();
    }
});

test('/api/me: bad requests, no rows, a banned device, paused, CORS', async () => {
    const s = await startApp();
    try {
        seedPlayers(s);
        for (const body of [{ deviceId: DEV, name: 'x' }, { deviceId: DEV, hat: 3 }, { deviceId: 'nope' }, {}, [DEV], 'not json', { deviceId: DEV.toUpperCase() }]) {
            const r = await s.me(body);
            assert.deepEqual([r.status, r.body.code], [400, 'bad-request'], JSON.stringify(body));
        }
        assert.equal((await s.me({ deviceId: DEV }, { 'content-type': 'text/plain' })).status, 415);
        assert.equal((await s.request('GET', '/api/me')).status, 405);

        const read = await s.me({ deviceId: NEWBIE });
        assert.equal(read.status, 200);
        assert.deepEqual([read.body.rows, read.body.hats, read.body.hat, read.body.link, read.body.name], [0, [], null, '', null]);
        for (const body of [{ deviceId: NEWBIE, hat: '' }, { deviceId: NEWBIE, link: 'github.com/newbie' }]) {
            const r = await s.me(body);
            assert.deepEqual([r.status, r.body.code, r.body.message], [404, 'no-rows', 'Nothing on the board from this browser yet.']);
        }

        // a foreign page may not use it; the page's own origin gets POST in the preflight
        assert.equal((await s.me({ deviceId: DEV }, { origin: 'https://evil.test' })).status, 403);
        const pre = await s.request('OPTIONS', '/api/me', undefined, { 'access-control-request-method': 'POST' });
        assert.equal(pre.status, 204);
        assert.equal(pre.headers['access-control-allow-methods'], 'POST');
        assert.equal(pre.headers['access-control-allow-origin'], ORIGIN);

        s.app.store.board.players[s.keyOf(DEV)].wear = null;
        s.cfg.switches.submits = false;
        const paused = await s.me({ deviceId: DEV, hat: 'moonlit-nightcap' });
        assert.deepEqual([paused.status, paused.body.code], [503, 'paused']);
        assert.equal((await s.me({ deviceId: DEV })).status, 200, 'reads still work');
        s.cfg.switches.submits = true;

        s.app.store.banned.push({ kind: 'device', value: tokens.hashId(s.app.keys.device, DEV), reason: 'test', since: new Date().toISOString() });
        for (const body of [{ deviceId: DEV }, { deviceId: DEV, hat: 'moonlit-nightcap' }]) {
            const r = await s.me(body);
            assert.deepEqual([r.status, r.body.code], [403, 'banned']);
        }
        assert.equal(s.app.store.board.players[s.keyOf(DEV)].wear, null);
        // a banned name is not the device: a player sharing the name is not refused
        s.app.store.banned.push({ kind: 'name', value: 'Other', reason: 'test', since: new Date().toISOString() });
        assert.equal((await s.me({ deviceId: OTHER })).status, 200);
    } finally {
        await s.done();
    }
});

test('/api/me: its own rate limits, per device and per address, with the wait', async () => {
    const s = await startApp((cfg) => {
        cfg.limits.mePerDevice = { burst: 2, perMin: 1 };
        cfg.limits.mePerIp = { burst: 4, perMin: 1 };
    });
    try {
        assert.equal((await s.me({ deviceId: DEV })).status, 200);
        assert.equal((await s.me({ deviceId: DEV })).status, 200);
        const dev = await s.me({ deviceId: DEV });
        assert.deepEqual([dev.status, dev.body.code], [429, 'rate']);
        assert.ok(Number(dev.headers['retry-after']) > 0 && dev.body.retryAfter > 0);
        assert.equal((await s.me({ deviceId: OTHER })).status, 200, 'another device has its own');
        const ip = await s.me({ deviceId: NEWBIE });
        assert.deepEqual([ip.status, ip.body.code], [429, 'rate'], 'the address ran out');
        // submit's buckets are separate: a submission still gets as far as its own checks
        const sub = await s.request('POST', '/api/submit', { name: 'Test Pilot', deviceId: DEV, token: { x: 1 }, code: 'x', engineVersion: s.app.ENGINE_VERSION });
        assert.equal(sub.body.code, 'bad-token');
    } finally {
        await s.done();
    }
});

test('an old board.json without "players" loads, reads and saves fine', async () => {
    const DEV2 = 'd'.repeat(32);
    // the key depends on the secret: start once to learn it, then write an old-style file
    const probe = await startApp();
    const key = probe.keyOf(DEV2);
    await probe.done();
    const old = {
        updated: '2026-12-19T00:00:00.000Z', rev: 7, usedTokens: {}, seen: [], strikes: {}, penaltyBox: {}, whiteHats: [], daily: {},
        top: { classic: [row({ user: key, hats: ['moonlit-nightcap'] })] }
    };
    const s = await startApp(null, old);
    try {
        assert.deepEqual(s.app.store.board.players, {});
        const r = await s.me({ deviceId: DEV2 });
        assert.deepEqual([r.status, r.body.rows, r.body.hats, r.body.hat], [200, 1, [], null], 'no record yet: the row still wears its own hat');
        assert.deepEqual([(await s.me({ deviceId: DEV2, hat: 'moonlit-nightcap' })).body.code], ['hat'], 'a hat proven before this server is not on record');
        const set = await s.me({ deviceId: DEV2, link: 'gitlab.com/test-pilot' });
        assert.equal(set.status, 200);
        assert.equal(s.app.store.board.rev, 8);
        s.app.store.flush();
        const saved = JSON.parse(fs.readFileSync(path.join(s.dir, 'board.json'), 'utf8'));
        assert.deepEqual(saved.players, {});
        assert.equal(saved.top.classic[0].link, 'https://gitlab.com/test-pilot');
        assert.deepEqual(s.app.publisher.render().top.classic[0].hats, ['moonlit-nightcap']);
    } finally {
        await s.done();
    }
});

test('/api/submit is unchanged: still no other keys', async () => {
    const s = await startApp();
    try {
        const r = await s.request('POST', '/api/submit', { name: 'Test Pilot', deviceId: DEV, token: { x: 1 }, code: 'x', engineVersion: s.app.ENGINE_VERSION, hat: 'moonlit-nightcap' });
        assert.deepEqual([r.status, r.body.code], [400, 'bad-request']);
    } finally {
        await s.done();
    }
});
