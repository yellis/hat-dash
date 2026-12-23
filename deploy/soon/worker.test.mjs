// Tests for deploy/soon/worker.js, in plain Node 22 (no wrangler, no
// account, no network): the Worker is called with a fake ASSETS binding.
//
//   node deploy/soon/worker.test.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import worker from './worker.js';

const PASSWORD = 'correct horse battery staple';
const served = [];
const ASSETS = {
    async fetch(req) {
        served.push(new URL(req.url).pathname);
        return new Response('<!DOCTYPE html>asset', { status: 200, headers: { 'Content-Type': 'text/html', ETag: '"x"' } });
    }
};
const FUTURE = '2999-01-01T00:00:00Z';
const PAST = '2000-01-01T00:00:00Z';
const env = { PREVIEW_PASSWORD: PASSWORD, LAUNCH_AT: FUTURE, ASSETS };

const basic = (user, pass) => 'Basic ' + Buffer.from(user + ':' + pass, 'utf8').toString('base64');
const get = (path, headers, e = env) => worker.fetch(new Request('https://hat-dash.com' + path, { headers }), e);

let n = 0;
async function test(name, fn) {
    served.length = 0;
    await fn();
    n++;
    console.log('ok', n, name);
}

await test('the launch moment is Tuesday 22 December 2026, 12:00 UTC', async () => {
    // the clock is set by the test: the real one is past the launch
    const now = Date.now;
    try {
        Date.now = () => Date.parse('2026-12-22T11:59:59Z');
        assert.match(await (await get('/', {}, { ASSETS })).text(), /data-at="2026-12-22T12:00:00Z"/);
        Date.now = () => Date.parse('2026-12-22T12:00:00Z');
        assert.equal(await (await get('/', {}, { ASSETS })).text(), '<!DOCTYPE html>asset');
    } finally {
        Date.now = now;
    }
});

await test('the Worker module exports only its handler (workerd refuses other exports)', async () => {
    const mod = await import('./worker.js');
    assert.deepEqual(Object.keys(mod), ['default']);
});

await test('no credentials: the countdown, 200, no password box, nothing of the site', async () => {
    for (const path of ['/', '/play/', '/play/js/engine.js', '/wardrobe/', '/docs/x']) {
        const r = await get(path);
        assert.equal(r.status, 200, path);
        assert.equal(r.headers.get('WWW-Authenticate'), null);
        assert.match(r.headers.get('Content-Type'), /^text\/html/);
        assert.match(r.headers.get('X-Robots-Tag'), /noindex/);
        assert.match(r.headers.get('Content-Security-Policy'), /default-src 'none'/);
        const body = await r.text();
        assert.match(body, /id="clock"/);
        assert.match(body, /data-at="2999-01-01T00:00:00Z"/);
    }
    assert.equal(served.length, 0);
});

await test('/enter without the password: 401 with a Basic challenge and the countdown', async () => {
    const r = await get('/enter');
    assert.equal(r.status, 401);
    assert.match(r.headers.get('WWW-Authenticate'), /^Basic realm="Hat Dash"/);
    assert.match(await r.text(), /id="clock"/);
    const wrong = await get('/enter', { Authorization: basic('x', 'wrong password!!') });
    assert.equal(wrong.status, 401);
});

await test('/enter with the password: to the front page', async () => {
    const r = await get('/enter', { Authorization: basic('anyone', PASSWORD) });
    assert.equal(r.status, 302);
    assert.equal(r.headers.get('Location'), '/');
});

await test('/enter leaves a cookie; with it every page is the real site, without the password again', async () => {
    const r = await get('/enter', { Authorization: basic('anyone', PASSWORD) });
    const set = r.headers.get('Set-Cookie');
    assert.match(set, /^hatdash_early=[0-9a-f]{64}; Path=\/; Max-Age=\d+; Secure; HttpOnly; SameSite=Lax$/);
    assert.ok(!set.includes(PASSWORD));
    const c = set.split(';')[0];
    for (const path of ['/', '/play/', '/play/js/engine.js']) {
        assert.equal(await (await get(path, { Cookie: 'other=1; ' + c })).text(), '<!DOCTYPE html>asset', path);
    }
    assert.match(await (await get('/play/', { Cookie: 'hatdash_early=' + '0'.repeat(64) })).text(), /id="clock"/);
    const changed = Object.assign({}, env, { PREVIEW_PASSWORD: 'a different password' });
    assert.match(await (await get('/play/', { Cookie: c }, changed)).text(), /id="clock"/);
});

await test('with the password: the real site, private and noindex', async () => {
    const r = await get('/play/', { Authorization: basic('', PASSWORD) });
    assert.equal(await r.text(), '<!DOCTYPE html>asset');
    assert.deepEqual(served, ['/play/']);
    assert.match(r.headers.get('X-Robots-Tag'), /noindex/);
    assert.equal(r.headers.get('Cache-Control'), 'private, no-cache, no-transform'); // no-transform: Cloudflare injects nothing (Web Analytics beacon)
    assert.equal(r.headers.get('X-Frame-Options'), 'DENY');
});

await test('no password configured, or a short one: nobody gets in', async () => {
    for (const e of [{ LAUNCH_AT: FUTURE, ASSETS }, { PREVIEW_PASSWORD: 'short', LAUNCH_AT: FUTURE, ASSETS }]) {
        const r = await get('/play/', { Authorization: basic('', e.PREVIEW_PASSWORD || '') }, e);
        assert.match(await r.text(), /id="clock"/);
        const en = await get('/enter', { Authorization: basic('', 'short') }, e);
        assert.equal(en.status, 503);
        assert.equal(en.headers.get('WWW-Authenticate'), null);
        assert.match(await en.text(), /at least 12 characters/);
    }
    assert.equal(served.length, 0);
});

await test('open paths and the countdown files need no password', async () => {
    assert.equal(await (await get('/play/img/social-card.png')).text(), '<!DOCTYPE html>asset');
    assert.deepEqual(served, ['/play/img/social-card.png']);
    assert.match((await get('/_soon/soon.js')).headers.get('Content-Type'), /javascript/);
    assert.match((await get('/_soon/soon.css')).headers.get('Content-Type'), /css/);
    assert.equal(await (await get('/robots.txt')).text(), 'User-agent: *\nDisallow: /\n');
});

await test('the countdown asks about analytics, and the privacy page it links to is open', async () => {
    const r = await get('/');
    const body = await r.text();
    assert.match(body, /<script src="\/site\/analytics\.js">/);
    assert.match(body, /href="\/privacy\/"/);
    const csp = r.headers.get('Content-Security-Policy');
    assert.match(csp, /script-src 'self' https:\/\/\*\.googletagmanager\.com;/);
    assert.match(csp, /connect-src https:\/\/\*\.google-analytics\.com /);
    assert.ok(!/unsafe/.test(csp));
    // the privacy page and every script and stylesheet it loads, or it shows broken
    const page = readFileSync(new URL('../../privacy/index.html', import.meta.url), 'utf8');
    const files = [...page.matchAll(/(?:<script src|<link href)="\.\.(\/[^"]+)"/g)].map((m) => m[1]);
    assert.ok(files.length >= 3);
    for (const path of ['/privacy/', '/site/analytics.js', '/site/analytics.css', ...files]) {
        const a = await get(path);
        assert.equal(await a.text(), '<!DOCTYPE html>asset', path);
        assert.match(a.headers.get('X-Robots-Tag'), /noindex/);
    }
});

await test('http goes to https first', async () => {
    const r = await worker.fetch(new Request('http://hat-dash.com/play/?daily'), env);
    assert.equal(r.status, 301);
    assert.equal(r.headers.get('Location'), 'https://hat-dash.com/play/?daily');
});

await test('after the launch moment: the site for everybody, with the production headers', async () => {
    const open = Object.assign({}, env, { LAUNCH_AT: PAST });
    const r = await get('/play/', {}, open);
    assert.equal(await r.text(), '<!DOCTYPE html>asset');
    assert.equal(r.headers.get('X-Robots-Tag'), null);
    assert.equal(r.headers.get('Strict-Transport-Security'), 'max-age=15552000');
    assert.equal(r.headers.get('Content-Security-Policy'), "frame-ancestors 'none'");
    assert.equal(await (await get('/robots.txt', {}, open)).text(), '<!DOCTYPE html>asset');
});

await test('the countdown script parses', async () => {
    const js = await (await get('/_soon/soon.js')).text();
    new Function(js); // syntax only
});

console.log(`\n${n} tests passed`);
