/*
 * Profile links in hosted mode (tools/hosted/): the rule in play/js/links.js
 * (only GitHub, GitLab, LinkedIn, Bluesky, Stack Overflow and Stack Exchange
 * profiles, rebuilt from their parts), what scores.json publishes (board.publicView), the
 * moderation commands (ops.js: ban link, unlink), and a submission with a bad
 * or banned link refused before its course token is looked at.
 *
 *     node tests/unit/hosted-links.test.js
 *
 * The server test listens on 127.0.0.1 only and keeps its data in a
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
const Links = require(path.join(ROOT, 'play', 'js', 'links.js'));
const board = require(path.join(ROOT, 'tools', 'hosted', 'board.js'));
const ops = require(path.join(ROOT, 'tools', 'hosted', 'ops.js'));
const config = require(path.join(ROOT, 'tools', 'hosted', 'config.js'));
const { Store } = require(path.join(ROOT, 'tools', 'hosted', 'store.js'));

const NOW = Date.UTC(2026, 11, 20, 12);
const fakeTokens = { dailySeed: () => 12345 };
const row = (more) => Object.assign({
    user: 'pk1', name: 'ann', score: 900, seconds: 60, jumps: 50, at: new Date(NOW).toISOString(),
    id: '0123456789abcdef', ip: 'secret-ip-hash', cat: 'classic'
}, more);
const view = (entries, switches) => board.publicView({ updated: null, top: { classic: entries }, daily: {}, whiteHats: [] }, 'k', fakeTokens, 1, NOW, switches || {});

test('links.js takes the six kinds of profile, rebuilt in one form', () => {
    const good = [
        ['github.com/octocat', 'https://github.com/octocat', 'GitHub'],
        ['https://www.github.com/octo-cat/', 'https://github.com/octo-cat', 'GitHub'],
        ['http://github.com/octocat', 'https://github.com/octocat', 'GitHub'],
        ['https://github.com/octocat?tab=repositories#top', 'https://github.com/octocat', 'GitHub'],
        ['https://www.linkedin.com/in/jane-doe-123/', 'https://www.linkedin.com/in/jane-doe-123', 'LinkedIn'],
        ['uk.linkedin.com/in/jane_doe', 'https://www.linkedin.com/in/jane_doe', 'LinkedIn'],
        ['https://stackoverflow.com/users/22656/jon-skeet', 'https://stackoverflow.com/users/22656', 'Stack Overflow'],
        ['https://www.stackoverflow.com/u/22656', 'https://stackoverflow.com/users/22656', 'Stack Overflow'],
        ['https://meta.stackoverflow.com/users/1', 'https://meta.stackoverflow.com/users/1', 'Stack Overflow'],
        ['https://ru.stackoverflow.com/users/42', 'https://ru.stackoverflow.com/users/42', 'Stack Overflow'],
        ['https://superuser.stackexchange.com/users/7', 'https://superuser.stackexchange.com/users/7', 'Stack Exchange'],
        ['https://meta.math.stackexchange.com/users/7?tab=profile', 'https://meta.math.stackexchange.com/users/7', 'Stack Exchange'],
        ['https://stackexchange.com/users/12345/someone', 'https://stackexchange.com/users/12345', 'Stack Exchange'],
        ['gitlab.com/someone', 'https://gitlab.com/someone', 'GitLab'],
        ['https://www.gitlab.com/some.one_2/', 'https://gitlab.com/some.one_2', 'GitLab'],
        ['http://gitlab.com/Some-One?tab=activity#x', 'https://gitlab.com/Some-One', 'GitLab'],
        ['bsky.app/profile/someone.bsky.social', 'https://bsky.app/profile/someone.bsky.social', 'Bluesky'],
        ['https://bsky.app/profile/SomeOne.Example.com/', 'https://bsky.app/profile/someone.example.com', 'Bluesky'],
        ['https://www.bsky.app/profile/jay.bsky.team?x=1', 'https://bsky.app/profile/jay.bsky.team', 'Bluesky']
    ];
    for (const [raw, link, site] of good) {
        const c = Links.clean(raw);
        assert.equal(c.ok, true, raw + ': ' + c.message);
        assert.equal(c.link, link, raw);
        assert.equal(c.site, site, raw);
        assert.ok(Links.safe(link), link + ' is safe as it stands');
    }
    for (const empty of [undefined, null, '', '   ']) assert.deepEqual(Links.clean(empty), { ok: true, link: '' }, 'no link is fine');
});

test('links.js refuses everything else', () => {
    const bad = [
        'https://evil.com/github.com/x', 'https://github.com.evil.com/x', 'https://evilgithub.com/x', 'https://notstackoverflow.com/users/1',
        'https://stackexchange.com.evil.com/users/1', 'javascript:alert(1)', 'JaVaScRiPt:alert(1)', 'data:text/html,hi', 'ftp://github.com/x',
        'https://user:pass@github.com/octocat', 'https://user@github.com/octocat', 'https://github.com:8443/octocat',
        'https://github.com/login', 'https://github.com/settings', 'https://github.com/octocat/repo', 'https://github.com/-bad',
        'https://www.linkedin.com/company/acme', 'https://www.linkedin.com/in/ab', 'https://stackoverflow.com/questions/1',
        'https://stackoverflow.com/users/0', 'https://stackoverflow.com/users/abc', 'https://a.b.c.stackexchange.com/users/1',
        'https://github.com/octo cat', 'https://github.com/<script>', 'https://github.com/"x"', 'https://github.com/x\\y',
        'https://github.com/octöcat', 'https://xn--github-.com/x', 'https://github.com/' + 'a'.repeat(300), 42, {},
        // GitLab: one user name, nothing else
        'https://gitlab.com/', 'https://gitlab.com/someone/project', 'https://gitlab.com/explore', 'https://gitlab.com/users',
        'https://gitlab.com/-/ide', 'https://gitlab.com/someone.git', 'https://gitlab.com/someone.atom', 'https://gitlab.com/a..b',
        'https://gitlab.com/.someone', 'https://gitlab.com/someone-', 'https://gitlab.example.com/someone', 'https://evilgitlab.com/someone',
        'https://gitlab.com.evil.com/someone', 'https://gitlab.com/' + 'a'.repeat(61), 'https://gitlab.com/some%20one',
        // Bluesky: a handle on its profile page, nothing else
        'https://bsky.app/profile/someone', 'https://bsky.app/profile/did:plc:abc123', 'https://bsky.app/profile/someone.bsky.social/post/3k',
        'https://bsky.app/someone.bsky.social', 'https://bsky.app/profile/', 'https://bsky.app/profile/a..b.social',
        'https://bsky.app/profile/-a.bsky.social', 'https://bsky.app/profile/someone.local', 'https://bsky.app/profile/someone.123',
        'https://bsky.app/profile/@someone.bsky.social', 'https://bsky.app/profile/some_one.bsky.social', 'https://bsky.app/profile/%73.bsky.social',
        'https://evil.com/bsky.app/profile/a.bsky.social', 'https://bsky.app.evil.com/profile/a.bsky.social', 'https://staging.bsky.app/profile/a.bsky.social',
        'https://bsky.app/profile/' + 'a.'.repeat(11) + 'social'
    ];
    for (const raw of bad) {
        const c = Links.clean(raw);
        assert.equal(c.ok, false, String(raw) + ' must be refused');
        assert.equal(typeof c.message, 'string');
    }
    // safe(): only a link already in its rebuilt form
    assert.equal(Links.safe('http://github.com/octocat'), null);
    assert.equal(Links.safe('https://github.com/octocat/'), null);
    assert.equal(Links.safe('https://github.com/octocat?x=1'), null);
    assert.equal(Links.safe('github.com/octocat'), null);
    assert.equal(Links.safe('javascript:alert(1)'), null);
    assert.equal(Links.safe(''), null);
    assert.equal(Links.safe(['https://github.com/octocat']), null);
    assert.equal(Links.safe('https://bsky.app/profile/SomeOne.bsky.social'), null, 'a handle is kept lower case');
    assert.equal(Links.safe('https://www.gitlab.com/someone'), null);
});

test('links.js says which sites it takes, in words the page can use', () => {
    assert.equal(typeof Links.SITES, 'string');
    for (const site of ['GitHub', 'GitLab', 'LinkedIn', 'Bluesky', 'Stack Overflow', 'Stack Exchange']) assert.ok(Links.SITES.includes(site), site);
    assert.ok(Links.clean('https://example.com/me').message.includes(Links.SITES), 'the refusal lists them');
});

test('scores.json carries a row\'s link only when it is safe as it stands', () => {
    const out = view([
        row({ link: 'https://github.com/octocat' }),
        row({ id: '1123456789abcdef', link: 'http://github.com/octocat' }),
        row({ id: '2123456789abcdef', link: 'https://evil.com/github.com/x' }),
        row({ id: '3123456789abcdef', link: 'javascript:alert(1)' }),
        row({ id: '4123456789abcdef', link: ['https://github.com/octocat'] }),
        row({ id: '5123456789abcdef' })
    ]).top.classic;
    assert.equal(out[0].link, 'https://github.com/octocat');
    for (const e of out.slice(1)) assert.equal('link' in e, false, e.id + ' publishes no link');
    assert.deepEqual(Object.keys(out[5]).sort(), ['at', 'id', 'jumps', 'score', 'seconds', 'user'], 'a row with no link publishes as before');
});

test('switches.links false: scores.json publishes no links at all, and says so', () => {
    const rows = [row({ link: 'https://github.com/octocat' }), row({ id: '1123456789abcdef', link: 'https://stackoverflow.com/users/22656' })];
    const on = view(rows, { links: true });
    assert.equal(on.links, true);
    assert.equal(on.top.classic.filter((e) => e.link).length, 2);
    assert.equal(view(rows).links, true, 'on unless switched off');
    const off = view(rows, { links: false });
    assert.equal(off.links, false);
    assert.ok(off.top.classic.every((e) => !('link' in e)));
    assert.equal(off.top.classic.length, 2, 'the rows themselves stay');
});

test('config: switches.links defaults to true and must be true or false', () => {
    const env = { HATDASH_SECRET: 'x'.repeat(40), HATDASH_DATA_DIR: os.tmpdir(), HATDASH_ALLOWED_ORIGINS: 'https://example.test' };
    const a = config.load([], env);
    assert.equal(a.cfg.switches.links, true);
    assert.ok(!a.errors.some((e) => /links/.test(e)));
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hatdash-links-cfg-'));
    try {
        const file = path.join(dir, 'config.json');
        fs.writeFileSync(file, JSON.stringify({ switches: { links: 'no' } }));
        assert.ok(config.load(['--config', file], env).errors.some((e) => /switches\.links/.test(e)));
        fs.writeFileSync(file, JSON.stringify({ switches: { links: false } }));
        const b = config.load(['--config', file], env);
        assert.equal(b.cfg.switches.links, false);
        assert.ok(!b.errors.some((e) => /links/.test(e)));
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
    const example = JSON.parse(fs.readFileSync(path.join(ROOT, 'deploy', 'config.example.json'), 'utf8'));
    assert.equal(example.switches.links, true, 'deploy/config.example.json lists the switch');
});

/* ------------------------------------------------------------ moderation */

function memStore() {
    const s = {
        board: {
            top: { classic: [row({ link: 'https://github.com/octocat' }), row({ user: 'pk2', name: 'bob', id: 'aa23456789abcdef', score: 800, link: 'https://stackoverflow.com/users/1' })] },
            daily: { '2026-12-20': { classic: [row({ link: 'https://github.com/octocat', id: 'bb23456789abcdef' })] } },
            whiteHats: [], seen: [], strikes: {}, penaltyBox: {}, usedTokens: {}, rev: 0
        },
        shadow: [{ verdict: 'shadow', at: new Date(NOW).toISOString(), entry: row({ id: 'cc23456789abcdef', link: 'https://github.com/OctoCat' }) }],
        banned: [], marked: new Set(),
        mark(n) { this.marked.add(n); }
    };
    s.isLinkBanned = Store.prototype.isLinkBanned;
    return s;
}
const allRows = (s) => [].concat(s.board.top.classic, s.board.daily['2026-12-20'].classic, s.shadow.map((x) => x.entry));

test('ban link: stored in its rebuilt form, comes off every row (any case), the runs stay', async () => {
    const s = memStore();
    const r = await ops.run({ store: s, now: () => NOW }, 'ban', ['link', 'http://www.github.com/octocat/?tab=x', 'spam']);
    assert.equal(r.ok, true, r.text);
    assert.deepEqual(s.banned.map((b) => [b.kind, b.value, b.reason]), [['link', 'https://github.com/octocat', 'spam']]);
    assert.equal(allRows(s).filter((e) => /octocat/i.test(e.link || '')).length, 0);
    assert.equal(s.board.top.classic.length, 2, 'no run removed');
    assert.equal(s.board.top.classic[1].link, 'https://stackoverflow.com/users/1', 'other links untouched');
    assert.ok(s.marked.has('banned') && s.marked.has('board') && s.marked.has('shadow'));
    assert.equal(s.isLinkBanned('https://github.com/OCTOCAT'), true);
    assert.equal(s.isLinkBanned('https://github.com/someone'), false);
    assert.equal((await ops.run({ store: s, now: () => NOW }, 'ban', ['link', 'github.com/octocat'])).text, 'Already banned.');
    assert.equal((await ops.run({ store: s, now: () => NOW }, 'ban', ['link', 'https://evil.com/x'])).ok, false, 'not a board link: nothing to ban');
    const u = await ops.run({ store: s, now: () => NOW }, 'unban', ['link', 'github.com/octocat']);
    assert.equal(u.ok, true);
    assert.equal(s.banned.length, 0);
});

test('unlink: by run id (every row of that player) or by name', async () => {
    let s = memStore();
    const usage = await ops.run({ store: s, now: () => NOW }, 'unlink', []);
    assert.equal(usage.ok, false);
    assert.match(usage.text, /usage: unlink id/);
    const r = await ops.run({ store: s, now: () => NOW }, 'unlink', ['id', 'bb2345']);
    assert.equal(r.ok, true, r.text);
    assert.deepEqual(allRows(s).filter((e) => e.link).map((e) => e.name), ['bob'], 'all of ann\'s rows, the shadowed one too');
    assert.equal((await ops.run({ store: s, now: () => NOW }, 'unlink', ['id', 'ffffff'])).ok, false);

    s = memStore();
    const n = await ops.run({ store: s, now: () => NOW }, 'unlink', ['name', 'BOB']);
    assert.equal(n.ok, true, n.text);
    assert.deepEqual(allRows(s).filter((e) => e.link).map((e) => e.name), ['ann', 'ann', 'ann']);
    assert.equal(s.board.top.classic.length, 2, 'no run removed');
});

/* ------------------------------------------------------------ the server */

test('a submission with a bad or banned link is refused (code "link") before its token is looked at', async () => {
    const { createApp } = require(path.join(ROOT, 'tools', 'hosted', 'server.js'));
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hatdash-links-'));
    const ORIGIN = 'https://example.test';
    const { cfg, errors } = config.load([], { HATDASH_SECRET: 'x'.repeat(40), HATDASH_DATA_DIR: dir, HATDASH_ALLOWED_ORIGINS: ORIGIN, HATDASH_ADMIN_PORT: '0' });
    assert.deepEqual(errors, []);
    cfg.verify.workers = 1;
    cfg.responseJitterMs = [0, 0];
    const app = createApp(cfg, { log: () => { } });
    await new Promise((r) => app.server.listen(0, '127.0.0.1', r));
    const port = app.server.address().port;
    const post = (body) => new Promise((resolve, reject) => {
        const text = JSON.stringify(body);
        const req = http.request({ host: '127.0.0.1', port, path: '/api/submit', method: 'POST', headers: { 'content-type': 'application/json', origin: ORIGIN, 'content-length': Buffer.byteLength(text) } }, (res) => {
            let t = '';
            res.on('data', (c) => { t += c; });
            res.on('end', () => resolve({ status: res.statusCode, body: JSON.parse(t) }));
        });
        req.on('error', reject);
        req.end(text);
    });
    let dev = 0;
    const submit = (link) => post(Object.assign({
        name: 'ann', deviceId: (++dev).toString(16).padStart(32, '0'), token: { not: 'a real token' }, code: 'x', engineVersion: app.ENGINE_VERSION
    }, link === undefined ? {} : { link }));
    try {
        for (const bad of ['https://evil.com/github.com/x', 'javascript:alert(1)', 'https://github.com/login', 7]) {
            const r = await submit(bad);
            assert.equal(r.status, 400, String(bad));
            assert.equal(r.body.code, 'link', String(bad));
        }
        app.store.banned.push({ kind: 'link', value: 'https://github.com/octocat', reason: 'test', since: new Date().toISOString() });
        const banned = await submit('http://github.com/OctoCat/');
        assert.deepEqual([banned.status, banned.body.code, banned.body.message], [400, 'link', 'Please use another link.']);
        // a good link (or none) goes on to the token check, which this fake token fails
        assert.equal((await submit('github.com/someone')).body.code, 'bad-token');
        assert.equal((await submit(undefined)).body.code, 'bad-token');
        assert.equal((await submit('')).body.code, 'bad-token');
        assert.equal(Object.keys(app.store.board.usedTokens).length, 0, 'no token spent');
        const audit = fs.readFileSync(path.join(dir, 'audit', 'audit.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
        assert.ok(audit.some((a) => a.link === 'https://github.com/someone'), 'the audit log keeps the rebuilt link');
        assert.ok(audit.some((a) => a.why === 'link ban'));
    } finally {
        await app.stop();
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

test('links.js takes Mastodon (listed instances only), X, YouTube, Twitch and Instagram profiles, rebuilt in one form', () => {
    const good = [
        ['@Someone@mastodon.social', 'https://mastodon.social/@Someone', 'Mastodon'],
        ['someone@hachyderm.io', 'https://hachyderm.io/@someone', 'Mastodon'],
        ['https://fosstodon.org/@some_one/', 'https://fosstodon.org/@some_one', 'Mastodon'],
        ['x.com/someone', 'https://x.com/someone', 'X'],
        ['https://twitter.com/Some_One?s=20#x', 'https://x.com/Some_One', 'X'],
        ['https://mobile.twitter.com/someone/', 'https://x.com/someone', 'X'],
        ['youtube.com/@some.one-1', 'https://www.youtube.com/@some.one-1', 'YouTube'],
        ['https://m.youtube.com/channel/UCX6OQ3DkcsbYNE6H8uQQuVA?x=1', 'https://www.youtube.com/channel/UCX6OQ3DkcsbYNE6H8uQQuVA', 'YouTube'],
        ['twitch.tv/SomeOne_1', 'https://www.twitch.tv/someone_1', 'Twitch'],
        ['https://www.instagram.com/some.one_1/?hl=en', 'https://www.instagram.com/some.one_1', 'Instagram']
    ];
    for (const [raw, link, site] of good) {
        const c = Links.clean(raw);
        assert.equal(c.ok, true, raw + ': ' + c.message);
        assert.equal(c.link, link, raw);
        assert.equal(c.site, site, raw);
        assert.ok(Links.safe(link), link + ' is its own rebuilt form');
    }
    const bad = [
        // Mastodon: never an instance that is not on the list (that would be a link to any site)
        '@someone@evil.example', 'https://evil.example/@someone', 'https://mastodon.social.evil.example/@someone',
        'https://sub.mastodon.social/@someone', 'https://mastodon.social/@someone/123456', 'https://mastodon.social/someone',
        'https://mastodon.social/@some.one', 'https://mastodon.social/@someone@evil.example', 'https://mastodon.social/@' + 'a'.repeat(31),
        '@someone@mastodon.social/x', '@some one@mastodon.social',
        // X
        'https://x.com/', 'https://x.com/home', 'https://x.com/i/flow/login', 'https://x.com/someone/status/1', 'https://x.com/intent',
        'https://x.com/' + 'a'.repeat(16), 'https://x.com/some-one', 'https://x.com.evil.example/someone', 'https://evilx.com/someone', 'https://t.co/abc',
        // YouTube: a channel, never a video or a redirect
        'https://youtube.com/watch?v=dQw4w9WgXcQ', 'https://youtube.com/redirect?q=https://evil.example', 'https://youtu.be/dQw4w9WgXcQ',
        'https://youtube.com/@a', 'https://youtube.com/@someone/videos', 'https://youtube.com/someone', 'https://youtube.com/channel/UCshort',
        'https://youtube.com/c/someone', 'https://youtube.com.evil.example/@someone', 'https://youtube.com/@-someone',
        // Twitch
        'https://twitch.tv/', 'https://twitch.tv/directory', 'https://twitch.tv/someone/clip/abc', 'https://twitch.tv/abc', 'https://twitch.tv/_someone',
        'https://clips.twitch.tv/someone', 'https://twitch.tv.evil.example/someone', 'https://twitch.tv/' + 'a'.repeat(26),
        // Instagram: a profile, never a post
        'https://instagram.com/', 'https://instagram.com/p/Cabc123', 'https://instagram.com/reel/abc', 'https://instagram.com/explore',
        'https://instagram.com/a..b', 'https://instagram.com/.someone', 'https://instagram.com/someone.', 'https://instagram.com/some-one',
        'https://instagram.com/someone/tagged', 'https://l.instagram.com/?u=https://evil.example', 'https://instagram.com.evil.example/someone',
        'https://instagram.com/' + 'a'.repeat(31)
    ];
    for (const raw of bad) assert.equal(Links.clean(raw).ok, false, raw);
    assert.equal(Links.safe('https://twitter.com/someone'), null, 'only the rebuilt form is safe');
    assert.equal(Links.safe('https://www.twitch.tv/SomeOne'), null);
    assert.match(Links.SITES, /Mastodon, X, YouTube, Twitch, Instagram/);
    assert.ok(Links.MASTODON.every((h) => /^[a-z0-9.-]+$/.test(h)));
});
