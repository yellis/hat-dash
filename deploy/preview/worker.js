/*
 * Hat Dash - the private preview: the whole site behind one shared password.
 *
 * A Cloudflare Worker that runs in front of the site's static files (the same
 * files as production, from the repository root) and asks for HTTP Basic
 * Auth. Any user name, one password. Plan, owner steps, rotation and removal:
 * docs/GO-LIVE.md, "The private preview".
 *
 *   deploy:   npx wrangler deploy -c deploy/preview/wrangler.jsonc
 *   password: npx wrangler secret put PREVIEW_PASSWORD -c deploy/preview/wrangler.jsonc
 *   test:     node deploy/preview/worker.test.mjs   (no account, no network)
 *
 * Production never runs this file: the production Worker (wrangler.jsonc at
 * the repository root) serves the static files only. GitHub Pages and
 * tools/server.js never see it either.
 *
 * Choices:
 * - Fails closed: no password configured, or one shorter than MIN_LENGTH,
 *   serves nothing but a 503.
 * - The password is compared as SHA-256 digests with a constant-time loop, so
 *   timing says nothing about how much of a guess was right, or its length.
 * - Plain http is sent to https before any credentials are asked for.
 * - Nothing is logged, least of all the Authorization header.
 * - Every answer says noindex; robots.txt says Disallow: /.
 * - Answers are "private, no-cache": a shared cache (an office proxy) must
 *   not keep a copy that it could hand to somebody without the password.
 * - A handful of harmless files are open without the password, because
 *   browsers fetch them without credentials: the web app manifest (fetched
 *   with credentials "omit" unless the link says crossorigin) and the icons
 *   it names. Everything else, including the ghost Web Worker
 *   (same-origin, so the browser sends the remembered credentials), needs it.
 */

const REALM = 'Hat Dash preview';
const MIN_LENGTH = 12;

// Paths a browser fetches without credentials, and that give nothing away.
const OPEN_PATHS = new Set([
    '/manifest.webmanifest',
    '/play/img/icon-192.png',
    '/play/img/icon-512.png',
    '/play/img/apple-touch-icon.png',
    '/play/img/hat-error-offline.png' // the favicon
]);

const SECURITY_HEADERS = {
    // the pages carry their own full CSP as a meta tag; a meta tag cannot say this
    'Content-Security-Policy': "frame-ancestors 'none'",
    'X-Frame-Options': 'DENY',
    'X-Content-Type-Options': 'nosniff',
    // the preview's address stays out of other sites' logs when a tester clicks a link
    'Referrer-Policy': 'no-referrer',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
    'Strict-Transport-Security': 'max-age=31536000',
    'X-Robots-Tag': 'noindex, nofollow, noarchive, nosnippet',
    'Cache-Control': 'private, no-cache'
};

const ROBOTS = 'User-agent: *\nDisallow: /\n';

function withHeaders(response) {
    const out = new Response(response.body, response);
    for (const [k, v] of Object.entries(SECURITY_HEADERS)) out.headers.set(k, v);
    return out;
}

function plain(status, text, extra) {
    const headers = Object.assign({}, SECURITY_HEADERS, {
        'Content-Type': 'text/plain; charset=utf-8',
        'Cache-Control': 'no-store'
    }, extra || {});
    return new Response(text, { status, headers });
}

async function sha256(text) {
    return new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
}

// Constant time in the content of both strings: the digests are always 32 bytes.
async function samePassword(given, expected) {
    const a = await sha256(given);
    const b = await sha256(expected);
    let diff = 0;
    for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
    return diff === 0;
}

// "Basic base64(user:password)" -> the password, or null. The user name is ignored.
function passwordFrom(header) {
    if (typeof header !== 'string' || header.length > 1024) return null;
    const m = /^Basic[ ]+([A-Za-z0-9+/]+={0,2})[ ]*$/i.exec(header);
    if (!m) return null;
    let bytes;
    try {
        const bin = atob(m[1]);
        bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
    } catch (e) {
        return null;
    }
    let text;
    try {
        text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch (e) {
        return null;
    }
    const colon = text.indexOf(':');
    return colon < 0 ? null : text.slice(colon + 1);
}

export default {
    async fetch(request, env) {
        const url = new URL(request.url);

        if (url.protocol === 'http:') {
            url.protocol = 'https:';
            return Response.redirect(url.toString(), 301);
        }

        if (url.pathname === '/robots.txt') {
            return plain(200, ROBOTS, { 'Cache-Control': 'public, max-age=3600' });
        }

        const expected = env && typeof env.PREVIEW_PASSWORD === 'string' ? env.PREVIEW_PASSWORD : '';
        if (expected.length < MIN_LENGTH) {
            return plain(503, 'This preview is closed (no password is configured).\n');
        }

        if (!OPEN_PATHS.has(url.pathname)) {
            const given = passwordFrom(request.headers.get('Authorization'));
            if (given === null || !(await samePassword(given, expected))) {
                return plain(401, 'Hat Dash is not open yet. This preview needs the password from whoever sent you the link (any user name).\n', {
                    'WWW-Authenticate': 'Basic realm="' + REALM + '", charset="UTF-8"'
                });
            }
        }

        const board = boardOrigin(env);
        if (board && url.pathname === CONFIG_PATH) return configWithBoard(request, env, url);
        if (url.pathname.startsWith(API_PREFIX + '/')) {
            if (!board) return plain(404, 'No leaderboard server is connected to this preview.\n');
            return forward(request, url, board);
        }

        return withHeaders(await env.ASSETS.fetch(request));
    }
};

/* ------------------------------------------------- the preview's leaderboard
 *
 * Optional. With the variable BOARD_ORIGIN set (an https origin, nothing
 * else: "https://something.trycloudflare.com"), the preview talks to a hosted
 * leaderboard server (tools/hosted/server.js) through this Worker:
 *
 *   /play/api/<path>  ->  BOARD_ORIGIN/api/<path>, after the password check
 *   /play/js/config.js     gets two lines appended: api and leaderboardUrl
 *                          point at /play/api on this same origin
 *
 * Same origin, so the page's CSP ('self') needs no change and the API sits
 * behind the same password (hosted.js sends credentials to its own origin).
 * Under /play/ because browsers send remembered Basic credentials up front
 * only below the path that first asked for them. Production never runs this:
 * there the page talks to api.<domain> directly (docs/GO-LIVE.md, section 4).
 */
const API_PREFIX = '/play/api';
const CONFIG_PATH = '/play/js/config.js';
const API_PATH = /^\/play\/api\/(course|submit|scores|result\/[A-Za-z0-9_-]{1,200})$/;

function boardOrigin(env) {
    const v = env && typeof env.BOARD_ORIGIN === 'string' ? env.BOARD_ORIGIN.trim() : '';
    if (!v) return null;
    let u;
    try { u = new URL(v); } catch (e) { return null; }
    if (u.protocol !== 'https:' || u.username || u.password || u.origin !== v.replace(/\/+$/, '')) return null;
    return u.origin;
}

async function configWithBoard(request, env, url) {
    // asked for unconditionally: a 304 would have no body to add to
    const asset = await env.ASSETS.fetch(new Request(request.url, { method: 'GET' }));
    if (!asset.ok) return withHeaders(asset);
    const here = url.origin + API_PREFIX;
    const text = await asset.text() +
        '\n// added by the preview Worker (deploy/preview/worker.js): this preview\'s leaderboard\n' +
        'HatDash.config.api = ' + JSON.stringify(here) + ';\n' +
        'HatDash.config.leaderboardUrl = ' + JSON.stringify(here + '/scores') + ';\n';
    const out = withHeaders(new Response(text, { status: 200, headers: { 'Content-Type': 'text/javascript; charset=utf-8' } }));
    out.headers.set('Cache-Control', 'no-store');
    return out;
}

async function forward(request, url, board) {
    if (!API_PATH.test(url.pathname)) return plain(404, 'Nothing here.\n');
    if (!['GET', 'HEAD', 'POST', 'OPTIONS'].includes(request.method)) return plain(405, 'Method not allowed.\n');
    const headers = new Headers();
    for (const name of ['content-type', 'accept']) {
        const v = request.headers.get(name);
        if (v) headers.set(name, v);
    }
    // Browsers leave Origin off same-origin GETs; the server wants one. A
    // foreign Origin is passed on as it is, and the server refuses it.
    headers.set('Origin', request.headers.get('Origin') || url.origin);
    // the player's address, for the server's per-address limits
    // (its config: "trustProxy": "x-real-ip"); never the password
    const ip = request.headers.get('CF-Connecting-IP');
    if (ip) headers.set('X-Real-IP', ip);
    let answer;
    try {
        answer = await fetch(board + url.pathname.slice('/play'.length) + url.search, {
            method: request.method,
            headers,
            body: request.method === 'POST' ? request.body : undefined,
            redirect: 'manual'
        });
    } catch (e) {
        return plain(502, JSON.stringify({ status: 'offline', message: 'The leaderboard server is not reachable.' }), { 'Content-Type': 'application/json' });
    }
    const out = new Response(answer.body, { status: answer.status });
    for (const name of ['content-type', 'retry-after']) {
        const v = answer.headers.get(name);
        if (v) out.headers.set(name, v);
    }
    for (const [k, v] of Object.entries(SECURITY_HEADERS)) out.headers.set(k, v);
    out.headers.set('Cache-Control', 'no-store');
    return out;
}
