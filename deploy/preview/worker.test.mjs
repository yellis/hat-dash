// Tests for deploy/preview/worker.js, in plain Node 22 (no wrangler, no
// account, no network): the Worker is called with a fake ASSETS binding.
//
//   node deploy/preview/worker.test.mjs
import assert from 'node:assert/strict';
import worker from './worker.js';

const PASSWORD = 'correct horse battery staple';
const served = [];
const env = {
    PREVIEW_PASSWORD: PASSWORD,
    ASSETS: {
        async fetch(req) {
            served.push(new URL(req.url).pathname);
            return new Response('<!DOCTYPE html>asset', {
                status: 200,
                headers: { 'Content-Type': 'text/html', 'Cache-Control': 'public, max-age=0, must-revalidate', ETag: '"x"' }
            });
        }
    }
};

const basic = (user, pass) => 'Basic ' + Buffer.from(user + ':' + pass, 'utf8').toString('base64');
const get = (path, headers, e = env) => worker.fetch(new Request('https://hat-dash-preview.example.workers.dev' + path, { headers }), e);

let n = 0;
async function test(name, fn) {
    served.length = 0;
    await fn();
    n++;
    console.log('ok', n, name);
}

await test('no credentials: 401 with a Basic challenge, nothing served', async () => {
    const r = await get('/play/');
    assert.equal(r.status, 401);
    assert.match(r.headers.get('WWW-Authenticate'), /^Basic realm="Hat Dash preview", charset="UTF-8"$/);
    assert.equal(r.headers.get('Cache-Control'), 'no-store');
    assert.match(r.headers.get('X-Robots-Tag'), /noindex/);
    assert.equal(served.length, 0);
});

await test('wrong password: 401', async () => {
    const r = await get('/play/', { Authorization: basic('hat', 'correct horse battery stapl') });
    assert.equal(r.status, 401);
    assert.equal(served.length, 0);
});

await test('right password, any user name: the file, with the preview headers', async () => {
    for (const user of ['', 'hat', 'someone@example.com']) {
        const r = await get('/play/', { Authorization: basic(user, PASSWORD) });
        assert.equal(r.status, 200);
        assert.equal(await r.text(), '<!DOCTYPE html>asset');
        assert.equal(r.headers.get('Cache-Control'), 'private, no-cache');
        assert.equal(r.headers.get('ETag'), '"x"');
        assert.match(r.headers.get('X-Robots-Tag'), /noindex/);
        assert.equal(r.headers.get('Content-Security-Policy'), "frame-ancestors 'none'");
        assert.equal(r.headers.get('Referrer-Policy'), 'no-referrer');
    }
    assert.deepEqual(served, ['/play/', '/play/', '/play/']);
});

await test('scheme is case-insensitive; a password with colons and non-ASCII works', async () => {
    const e = Object.assign({}, env, { PREVIEW_PASSWORD: 'ünïcorn:hats:2026!' });
    const ok = await get('/', { Authorization: 'basic ' + Buffer.from('x:ünïcorn:hats:2026!').toString('base64') }, e);
    assert.equal(ok.status, 200);
    const bad = await get('/', { Authorization: basic('x', 'unicorn:hats:2026!') }, e);
    assert.equal(bad.status, 401);
});

await test('malformed headers: 401, never an exception', async () => {
    for (const h of ['Basic', 'Basic !!!', 'Basic ' + 'A'.repeat(2000), 'Bearer abc', 'Basic ' + Buffer.from('nocolon').toString('base64'),
        'Basic ' + Buffer.from([0x3a, 0xff, 0xfe]).toString('base64'), basic('x', PASSWORD) + ' extra']) {
        const r = await get('/play/', { Authorization: h });
        assert.equal(r.status, 401, h.slice(0, 40));
    }
    assert.equal(served.length, 0);
});

await test('no password configured, or a short one: 503, fail closed', async () => {
    for (const p of [undefined, '', 'short', 'elevenchars']) {
        const e = { ASSETS: env.ASSETS, PREVIEW_PASSWORD: p };
        const r = await get('/play/', { Authorization: basic('x', p || '') }, e);
        assert.equal(r.status, 503);
        const open = await get('/manifest.webmanifest', {}, e);
        assert.equal(open.status, 503);
    }
    assert.equal(served.length, 0);
});

await test('the manifest and its icons are open (browsers fetch them without credentials)', async () => {
    for (const p of ['/manifest.webmanifest', '/play/img/icon-192.png', '/play/img/icon-512.png', '/play/img/apple-touch-icon.png', '/play/img/hat-error-offline.png']) {
        const r = await get(p);
        assert.equal(r.status, 200, p);
        assert.match(r.headers.get('X-Robots-Tag'), /noindex/);
    }
});

await test('nothing else is open: lookalike paths, the sprite, scores, the worker script', async () => {
    for (const p of ['/manifest.webmanifest/', '/play/img/social-card.png', '/play/img/100-hat-dash-sprite.png', '/leaderboard/scores.json',
        '/play/js/ghost-worker.js', '/play/img/icon-192.png.map', '//manifest.webmanifest', '/PLAY/img/icon-192.png']) {
        const r = await get(p);
        assert.equal(r.status, 401, p);
    }
    assert.equal(served.length, 0);
});

await test('robots.txt: Disallow everything, without credentials', async () => {
    const r = await get('/robots.txt');
    assert.equal(r.status, 200);
    assert.equal(await r.text(), 'User-agent: *\nDisallow: /\n');
    assert.equal(served.length, 0);
});

await test('plain http goes to https before any password is asked for', async () => {
    const r = await worker.fetch(new Request('http://hat-dash-preview.example.workers.dev/play/?daily'), env);
    assert.equal(r.status, 301);
    assert.equal(r.headers.get('Location'), 'https://hat-dash-preview.example.workers.dev/play/?daily');
    assert.equal(served.length, 0);
});

await test('a 304 from the assets passes through with the preview headers', async () => {
    const e = { PREVIEW_PASSWORD: PASSWORD, ASSETS: { fetch: async () => new Response(null, { status: 304, headers: { ETag: '"x"' } }) } };
    const r = await get('/play/js/engine.js', { Authorization: basic('x', PASSWORD), 'If-None-Match': '"x"' }, e);
    assert.equal(r.status, 304);
    assert.equal(r.headers.get('Cache-Control'), 'private, no-cache');
});

/* ---------------------------------------------- the preview's leaderboard */

const BOARD = 'https://board-test.trycloudflare.com';
const boardEnv = Object.assign({}, env, {
    BOARD_ORIGIN: BOARD,
    ASSETS: { fetch: async (req) => { served.push(new URL(req.url).pathname); return new Response('HatDash.config = {};\n', { status: 200, headers: { ETag: '"c"' } }); } }
});
const sent = [];
const realFetch = globalThis.fetch;
globalThis.fetch = async (u, init) => {
    sent.push({ url: String(u), init, headers: new Headers(init.headers) });
    return new Response('{"status":"ok"}', { status: 200, headers: { 'content-type': 'application/json', 'set-cookie': 'x=1', 'access-control-allow-origin': '*' } });
};
const auth = { Authorization: basic('x', PASSWORD) };

await test('no BOARD_ORIGIN: /play/api answers 404 and config.js is the file as it is', async () => {
    sent.length = 0;
    assert.equal((await get('/play/api/course?mode=random', auth)).status, 404);
    assert.equal(sent.length, 0);
    const r = await get('/play/js/config.js', auth);
    assert.equal(await r.text(), '<!DOCTYPE html>asset');
});

await test('the API needs the password too', async () => {
    sent.length = 0;
    const r = await get('/play/api/scores', {}, boardEnv);
    assert.equal(r.status, 401);
    assert.equal(sent.length, 0);
});

await test('config.js gets api and leaderboardUrl on this origin, never a 304', async () => {
    const r = await get('/play/js/config.js', Object.assign({ 'If-None-Match': '"c"' }, auth), boardEnv);
    assert.equal(r.status, 200);
    const text = await r.text();
    assert.match(text, /^HatDash\.config = \{\};/);
    assert.match(text, /HatDash\.config\.api = "https:\/\/hat-dash-preview\.example\.workers\.dev\/play\/api";/);
    assert.match(text, /HatDash\.config\.leaderboardUrl = "https:\/\/hat-dash-preview\.example\.workers\.dev\/play\/api\/scores";/);
    assert.equal(r.headers.get('Cache-Control'), 'no-store');
    assert.equal(r.headers.get('ETag'), null);
});

await test('a GET is forwarded to /api on the board, with Origin and X-Real-IP, without the password', async () => {
    sent.length = 0;
    const r = await get('/play/api/course?mode=daily&v=7', Object.assign({ 'CF-Connecting-IP': '203.0.113.9', Cookie: 'a=b' }, auth), boardEnv);
    assert.equal(r.status, 200);
    assert.equal(await r.text(), '{"status":"ok"}');
    assert.equal(sent.length, 1);
    assert.equal(sent[0].url, BOARD + '/api/course?mode=daily&v=7');
    assert.equal(sent[0].headers.get('Origin'), 'https://hat-dash-preview.example.workers.dev');
    assert.equal(sent[0].headers.get('X-Real-IP'), '203.0.113.9');
    assert.equal(sent[0].headers.get('Authorization'), null);
    assert.equal(sent[0].headers.get('Cookie'), null);
    assert.equal(r.headers.get('set-cookie'), null);
    assert.equal(r.headers.get('access-control-allow-origin'), null);
    assert.equal(r.headers.get('Cache-Control'), 'no-store');
    assert.match(r.headers.get('X-Robots-Tag'), /noindex/);
});

await test('a POST keeps its body; a foreign Origin is passed on for the server to refuse', async () => {
    sent.length = 0;
    const req = new Request('https://hat-dash-preview.example.workers.dev/play/api/submit', {
        method: 'POST', body: '{"code":"x"}',
        headers: Object.assign({ 'content-type': 'application/json', Origin: 'https://evil.example' }, auth)
    });
    await worker.fetch(req, boardEnv);
    assert.equal(sent[0].url, BOARD + '/api/submit');
    assert.equal(sent[0].init.method, 'POST');
    assert.equal(await new Response(sent[0].init.body).text(), '{"code":"x"}');
    assert.equal(sent[0].headers.get('Origin'), 'https://evil.example');
});

await test('only the four API paths go through; anything else under /play/api is 404', async () => {
    sent.length = 0;
    for (const p of ['/play/api/health', '/play/api/', '/play/api/scores/x', '/play/api/admin']) {
        assert.equal((await get(p, auth, boardEnv)).status, 404, p);
    }
    assert.equal((await get('/play/api/result/0123abcd', auth, boardEnv)).status, 200);
    assert.equal(sent.length, 1);
});

await test('a BOARD_ORIGIN that is not a bare https origin is ignored', async () => {
    for (const bad of ['http://x.example', 'https://x.example/api', 'https://u:p@x.example', 'nonsense']) {
        sent.length = 0;
        const r = await get('/play/api/scores', auth, Object.assign({}, boardEnv, { BOARD_ORIGIN: bad }));
        assert.equal(r.status, 404, bad);
        assert.equal(sent.length, 0);
    }
});

await test('the board unreachable: 502 with a JSON message', async () => {
    globalThis.fetch = async () => { throw new Error('down'); };
    const r = await get('/play/api/scores', auth, boardEnv);
    assert.equal(r.status, 502);
    assert.equal(JSON.parse(await r.text()).status, 'offline');
});
globalThis.fetch = realFetch;

console.log('preview worker: all ' + n + ' tests passed');
