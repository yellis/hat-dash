/*
 * Everybody's games and jumps: the hosted server's side (tools/hosted/counts.js,
 * POST /api/count, counts.json next to scores.json, the "counts" admin command)
 * and the page's (site/counts.js).
 *
 *     node tests/unit/hosted-counts.test.js
 *
 * The server tests listen on 127.0.0.1 only and keep their data in a
 * temporary folder.
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..', '..');
const config = require(path.join(ROOT, 'tools', 'hosted', 'config.js'));
const ops = require(path.join(ROOT, 'tools', 'hosted', 'ops.js'));
const { Counts, clean, MAX_GAMES, JUMPS_PER_SEC } = require(path.join(ROOT, 'tools', 'hosted', 'counts.js'));
const { Publisher } = require(path.join(ROOT, 'tools', 'hosted', 'publisher.js'));
const { bootPage } = require('../lib/page.js');

const ORIGIN = 'https://example.test';
const NOON = Date.UTC(2026, 11, 22, 12), DAY = 86400000;
const CEILING = { gamesPerAddressDay: 100, jumpsPerAddressDay: 1000 };
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'hatdash-counts-'));
const rm = (dir) => fs.rmSync(dir, { recursive: true, force: true });

/* ------------------------------------------------------------- the counter */

test('a report: whole numbers only, jumps capped by the time played', () => {
    assert.deepEqual(clean({ games: 2, jumps: 40, seconds: 60 }), { games: 2, jumps: 40, seconds: 60 });
    assert.equal(clean({ games: 1, jumps: 1e9, seconds: 10 }).jumps, 10 * JUMPS_PER_SEC);
    assert.equal(clean({ games: 1, jumps: 5, seconds: 0 }).jumps, 0);
    for (const bad of [null, [], 'x', {}, { games: 1, jumps: 1 }, { games: 0, jumps: 0, seconds: 0 }, { games: MAX_GAMES + 1, jumps: 0, seconds: 0 },
        { games: 1.5, jumps: 0, seconds: 1 }, { games: 1, jumps: -1, seconds: 1 }, { games: 1, jumps: '5', seconds: 1 },
        { games: 1, jumps: 1, seconds: 3601 }, { games: 1, jumps: 1, seconds: 1, name: 'x' }]) assert.equal(clean(bad), null, JSON.stringify(bad));
});

test('totals and the UTC day; one address has a ceiling, others are not touched by it; a new day starts afresh', () => {
    const dir = tmp();
    try {
        const c = new Counts(dir).open(NOON);
        assert.deepEqual(c.view(NOON), { on: true, since: '2026-12-22', total: { games: 0, jumps: 0 }, day: '2026-12-22', today: { games: 0, jumps: 0 } });
        const r = { games: 40, jumps: 450, seconds: 100 };
        c.add(r, 'a', CEILING, 10, NOON);
        c.add(r, 'a', CEILING, 10, NOON);
        assert.deepEqual(c.add(r, 'a', CEILING, 10, NOON), { games: 20, jumps: 100 }, 'the rest of its day');
        assert.deepEqual(c.add(r, 'a', CEILING, 10, NOON), { games: 0, jumps: 0 });
        assert.deepEqual(c.add(r, 'b', CEILING, 10, NOON), { games: 40, jumps: 450 });
        assert.deepEqual(c.view(NOON).today, { games: 140, jumps: 1450 });
        assert.deepEqual(c.add(r, 'a', CEILING, 10, NOON + DAY), { games: 40, jumps: 450 });
        const v = c.view(NOON + DAY);
        assert.deepEqual([v.day, v.today, v.total], ['2026-12-23', { games: 40, jumps: 450 }, { games: 180, jumps: 1900 }]);
        assert.equal(c.view(NOON + 2 * DAY).today.games, 0, 'a day nobody has played yet');
        for (let i = 0; i < 50; i++) c.add({ games: 1, jumps: 0, seconds: 1 }, 'x' + i, CEILING, 10, NOON + DAY);
        assert.ok(c.perAddress.size <= 10, 'the address table is bounded');
        assert.equal(c.newDay(NOON + 2 * DAY), true);
        assert.equal(c.perAddress.size, 0, 'addresses are forgotten when the day is over, even if nobody plays');
        assert.equal(c.newDay(NOON + 2 * DAY + 60000), false);
    } finally { rm(dir); }
});

test('the file survives a restart and holds no address; a damaged one is set aside and never stops the server', () => {
    const dir = tmp(), file = path.join(dir, 'counts.json');
    try {
        let c = new Counts(dir).open(NOON);
        c.add({ games: 3, jumps: 30, seconds: 60 }, '203.0.113.9', CEILING, 10, NOON);
        c.save();
        c.add({ games: 1, jumps: 5, seconds: 60 }, '203.0.113.9', CEILING, 10, NOON);
        c.save();
        assert.ok(!fs.readFileSync(file, 'utf8').includes('203.0.113'));
        c = new Counts(dir).open(NOON + DAY);
        assert.deepEqual(c.view(NOON).total, { games: 4, jumps: 35 });
        assert.equal(c.view(NOON).since, '2026-12-22');
        fs.writeFileSync(file, '{"since":');
        c = new Counts(dir).open(NOON);
        assert.deepEqual(c.view(NOON).total, { games: 3, jumps: 30 }, 'the last good copy');
        assert.ok(fs.existsSync(file + '.damaged'));
        for (const f of [file, file + '.bak']) fs.writeFileSync(f, 'junk');
        assert.deepEqual(new Counts(dir).open(NOON).view(NOON).total, { games: 0, jumps: 0 });
    } finally { rm(dir); }
});

test('admin: a look, and a correction', async () => {
    const dir = tmp();
    try {
        const counts = new Counts(dir).open(NOON);
        counts.add({ games: 50, jumps: 900, seconds: 100 }, 'a', CEILING, 10, NOON);
        const ctx = { store: {}, counts, now: () => NOON };
        assert.match((await ops.run(ctx, 'counts', [])).text, /all time +50 games +900 jumps\n2026-12-22 +50 games/);
        assert.equal((await ops.run(ctx, 'counts', ['set', 'today', '10', '100'])).ok, true);
        assert.deepEqual([counts.view(NOON).today, counts.view(NOON).total], [{ games: 10, jumps: 100 }, { games: 10, jumps: 100 }]);
        assert.equal((await ops.run(ctx, 'counts', ['set', 'total', '70', '800'])).ok, true);
        assert.deepEqual(counts.view(NOON).total, { games: 70, jumps: 800 });
        for (const bad of [['set'], ['set', 'total', '1'], ['set', 'total', '-1', '2'], ['set', 'week', '1', '2'], ['x']]) assert.equal((await ops.run(ctx, 'counts', bad)).ok, false);
        assert.equal((await ops.run({ store: {} }, 'counts', [])).ok, false, 'server not running');
    } finally { rm(dir); }
});

/* -------------------------------------------------------------- the server */

async function startApp(tune) {
    const { createApp } = require(path.join(ROOT, 'tools', 'hosted', 'server.js'));
    const dir = tmp();
    const { cfg, errors } = config.load([], { HATDASH_SECRET: 'x'.repeat(40), HATDASH_DATA_DIR: dir, HATDASH_ALLOWED_ORIGINS: ORIGIN, HATDASH_ADMIN_PORT: '0' });
    assert.deepEqual(errors, []);
    cfg.verify.workers = 1;
    if (tune) tune(cfg);
    const app = createApp(cfg, { log: () => { } });
    await new Promise((r) => app.server.listen(0, '127.0.0.1', r));
    const request = (method, p, body, headers) => new Promise((resolve, reject) => {
        const req = http.request({ host: '127.0.0.1', port: app.server.address().port, path: p, method, headers: Object.assign({ 'content-type': 'text/plain', origin: ORIGIN, 'content-length': Buffer.byteLength(body || '') }, headers) }, (res) => {
            let t = '';
            res.on('data', (c) => { t += c; });
            res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, text: t }));
        });
        req.on('error', reject);
        req.end(body);
    });
    return { app, cfg, dir, post: (b, h) => request('POST', '/api/count', typeof b == 'string' ? b : JSON.stringify(b), h), request, done: async () => { await app.stop(); rm(dir); } };
}

test('POST /api/count: counted with an empty 204; refused from elsewhere, malformed, too big or too often; the board is not touched', async () => {
    const s = await startApp((cfg) => { cfg.limits.countPerIp = { burst: 8, perMin: 1 }; });
    try {
        const board = JSON.stringify(s.app.store.board);
        const ok = await s.post({ games: 2, jumps: 30, seconds: 40 });
        assert.equal(ok.status, 204);
        assert.equal(ok.text, '');
        assert.equal(ok.headers['access-control-allow-origin'], ORIGIN);
        const total = () => s.app.counts.view(Date.now()).total;
        assert.deepEqual(total(), { games: 2, jumps: 30 });
        assert.equal((await s.post({ games: 1, jumps: 1, seconds: 9 }, { origin: 'https://evil.test' })).status, 403);
        assert.equal((await s.post('{nope')).status, 400);
        assert.equal((await s.post({ games: 1e6, jumps: 1, seconds: 9 })).status, 400);
        assert.equal((await s.post('x'.repeat(201))).status, 413);
        assert.equal((await s.request('GET', '/api/count')).status, 405);
        assert.deepEqual(total(), { games: 2, jumps: 30 });
        let r;
        for (let i = 0; i < 9; i++) r = await s.post({ games: 1, jumps: 0, seconds: 1 });
        assert.equal(r.status, 429);
        assert.equal(JSON.stringify(s.app.store.board), board);
        assert.equal(fs.readFileSync(path.join(s.dir, 'counts.json'), 'utf8').includes('"games":2'), false, 'no disk write per report');
        assert.ok(!fs.existsSync(path.join(s.dir, 'audit', 'audit.jsonl')), 'and no log line');
        await s.app.stop();
        assert.ok(JSON.parse(fs.readFileSync(path.join(s.dir, 'counts.json'), 'utf8')).games >= 2, 'saved at shutdown');
    } finally { await s.done(); }
});

test('the switch: off refuses reports and says so in counts.json; config checks and example', async () => {
    const s = await startApp((cfg) => { cfg.switches.counts = false; });
    try {
        assert.equal((await s.post({ games: 1, jumps: 1, seconds: 9 })).status, 503);
        assert.equal(s.app.counts.view(Date.now(), s.cfg.switches.counts).on, false);
    } finally { await s.done(); }
    const example = JSON.parse(fs.readFileSync(path.join(ROOT, 'deploy', 'config.example.json'), 'utf8'));
    assert.equal(example.switches.counts, true);
    assert.deepEqual(example.counts, config.DEFAULTS.counts);
    for (const k of ['countPerIp', 'countGlobal']) assert.deepEqual(example.limits[k], config.DEFAULTS.limits[k]);
});

test('the publisher: both files in one commit; a round with nothing new makes none; a moved remote is survived', async () => {
    const dir = tmp();
    const git = (cwd, ...a) => execFileSync('git', ['-C', cwd, '-c', 'user.name=t', '-c', 'user.email=t@example.test'].concat(a), { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    try {
        const remote = path.join(dir, 'remote.git'), clone = path.join(dir, 'clone'), other = path.join(dir, 'other');
        fs.mkdirSync(remote); fs.mkdirSync(clone);
        git(remote, 'init', '--bare', '-b', 'main');
        git(clone, 'init', '-b', 'main');
        git(clone, 'remote', 'add', 'origin', remote);
        let n = 1;
        const pub = new Publisher({ publish: Object.assign({}, config.DEFAULTS.publish, { repoPath: clone }) }, () => ({ board: 1 }), null, { 'counts.json': () => ({ n }) });
        const show = (f) => JSON.parse(git(remote, 'show', 'main:' + f));
        assert.equal(await pub.tick(), 'pushed');
        assert.deepEqual([show('scores.json'), show('counts.json')], [{ board: 1 }, { n: 1 }]);
        assert.equal(await pub.tick(), 'unchanged');
        n = 2;
        assert.equal(await pub.tick(), 'pushed');
        assert.equal(git(remote, 'show', '--name-only', '--format=', 'main'), 'counts.json', 'scores.json is left alone');
        git(dir, 'clone', '-q', remote, other);
        fs.writeFileSync(path.join(other, 'README'), 'x');
        git(other, 'add', '.'); git(other, 'commit', '-qm', 'by hand'); git(other, 'push', '-q', 'origin', 'main');
        n = 3;
        assert.equal(await pub.tick(), 'pushed');
        assert.deepEqual(show('counts.json'), { n: 3 });
        assert.equal(git(remote, 'show', 'main:README'), 'x');
    } finally { rm(dir); }
});

/* ---------------------------------------------------------------- the page */

const API = 'http://localhost:8777/api';
const TODAY = '2026-01-15'; // the harness's clock
const FILE = { on: true, since: '2026-01-10', total: { games: 1234, jumps: 56789 }, day: TODAY, today: { games: 1, jumps: 20 } };

async function boot(url, file, answer, storage) {
    const sent = [];
    const page = await bootPage(url, {
        storage: storage || {},
        fetch: (href, init) => {
            if (/counts\.json$/.test(href)) return file;
            if (href === API + '/count') { sent.push({ body: JSON.parse(init.body), init }); return answer || { status: 204, body: '' }; }
            return href.startsWith(API) ? { status: 503, body: { ok: false } } : null;
        },
        afterScript: { 'play/js/config.js': 'HatDash.config.api = ' + JSON.stringify(API) + ';' }
    });
    return { page, sent, text: () => page.eval('document.querySelector("[data-counts]").textContent') };
}

test('the play page shows the numbers, and yesterday\'s file shows no "today"', async () => {
    const a = await boot('/play/?classic', { body: FILE });
    assert.equal(a.text(), 'Everybody so far: 1,234 games and 56,789 jumps since 10 January 2026. Today (UTC): 1 game and 20 jumps. A rough count, just for fun.');
    const b = await boot('/play/?classic', { body: Object.assign({}, FILE, { day: '2026-01-14' }) });
    assert.equal(b.text(), 'Everybody so far: 1,234 games and 56,789 jumps since 10 January 2026. A rough count, just for fun.');
    assert.deepEqual(a.page.errors, []);
});

test('finished games go up together, after a while or when the page is hidden, and carry nothing else', async () => {
    const { page, sent } = await boot('/play/?classic', { body: FILE }, null, { 'hatdash.ranked': 'false' });
    await page.botRun({ ticks: 300 });
    await page.botRun({ ticks: 300 });
    assert.equal(sent.length, 0, 'not at once');
    await page.advance(21000);
    assert.equal(sent.length, 1);
    assert.deepEqual(Object.keys(sent[0].body), ['games', 'jumps', 'seconds']);
    assert.equal(sent[0].body.games, 2);
    assert.ok(sent[0].body.seconds >= 10 && sent[0].body.seconds < 60, String(sent[0].body.seconds));
    assert.ok(clean(sent[0].body), 'the server takes it');
    assert.equal(sent[0].init.credentials, 'omit');
    assert.equal(sent[0].init.keepalive, true);
    await page.advance(60000);
    assert.equal(sent.length, 1, 'nothing more to say');
    await page.botRun({ ticks: 300 });
    page.run('window.dispatchEvent(new Event("pagehide"))');
    assert.equal(sent.length, 2);
    page.run('HatDash.botRunning = true');
    await page.botRun({ ticks: 300 });
    await page.advance(21000);
    assert.equal(sent.length, 2, 'the bot\'s games do not count');
    assert.deepEqual(page.errors, []);
});

test('no file, a broken one or "on": false: an empty line, nothing sent, no error', async () => {
    for (const file of [{ status: 404, body: '' }, { error: true }, { body: { ok: true } }, { body: Object.assign({}, FILE, { on: false }) }]) {
        const { page, sent, text } = await boot('/play/?classic', file);
        await page.botRun({ ticks: 300 });
        await page.advance(30000);
        assert.equal(text(), '');
        assert.equal(sent.length, 0);
        assert.deepEqual(page.errors, []);
    }
});

test('a refusal stops the reports until the next load; "slow down" does not', async () => {
    for (const [status, want] of [[503, 1], [404, 1], [429, 2]]) {
        const { page, sent } = await boot('/play/?classic', { body: FILE }, { status, body: {} });
        for (let i = 0; i < 2; i++) { await page.botRun({ ticks: 300 }); await page.advance(21000); }
        assert.equal(sent.length, want, 'after ' + status);
    }
});
