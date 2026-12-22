/*
 * Hat Dash - "coming soon" in front of the real site, until launch.
 *
 * Runs as the production Worker (name hat-dash, at https://hat-dash.com/)
 * from now until launch. Plan and owner steps: docs/GO-LIVE.md, section 2.
 *
 *   deploy:   npx wrangler deploy -c deploy/soon/wrangler.jsonc
 *   password: npx wrangler secret put PREVIEW_PASSWORD -c deploy/soon/wrangler.jsonc
 *   test:     node deploy/soon/worker.test.mjs   (no account, no network)
 *
 * Before LAUNCH_AT:
 * - Everybody sees a "coming soon" page with a countdown, on every path,
 *   with status 200 (no password box pops up at people who just typed the
 *   address). Nothing of the game is served to them.
 * - /enter asks for the password (HTTP Basic Auth, any user name, the same
 *   rules as the preview: deploy/preview/worker.js). The browser then sends it
 *   with every request to the site, and the whole real site is served.
 * - No password configured: the countdown for everybody, nobody gets in.
 * - noindex everywhere, robots.txt says Disallow: /, answers are private.
 *
 * From LAUNCH_AT on, the Worker serves the site to everybody, so the countdown
 * ends on time by itself. It still runs on every request then, and Worker
 * requests are limited on the free plan (100,000 a day), so at launch the
 * assets-only production config goes back on: `npx wrangler deploy` from the
 * repository root (wrangler.jsonc), and this Worker script is gone.
 */

const LAUNCH_AT = '2026-12-22T12:00:00Z';

const REALM = 'Hat Dash';
const MIN_LENGTH = 12;

// Fetched by browsers without credentials, and harmless.
const OPEN_PATHS = new Set([
    '/manifest.webmanifest',
    '/play/img/icon-192.png',
    '/play/img/icon-512.png',
    '/play/img/apple-touch-icon.png',
    '/play/img/hat-error-offline.png', // the favicon
    '/play/img/social-card.png',       // shown on the countdown page
    '/wardrobe/hats.js',               // the hats floating behind the countdown
    '/site/analytics.js',              // the cookie question, and Google Analytics if allowed
    '/site/analytics.css',
    '/privacy',                        // what that question links to, and the files it loads
    '/privacy/',
    '/play/css/play.css',
    '/site/nav.js'
]);

// What /_headers says; _headers is not applied to answers from Worker code.
const SITE_HEADERS = {
    'Content-Security-Policy': "frame-ancestors 'none'",
    'X-Frame-Options': 'DENY',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
    'Strict-Transport-Security': 'max-age=15552000',
    'Cache-Control': 'public, max-age=0, must-revalidate, no-transform'
};
const CLOSED_HEADERS = Object.assign({}, SITE_HEADERS, {
    'X-Robots-Tag': 'noindex, nofollow, noarchive, nosnippet',
    'Cache-Control': 'private, no-cache, no-transform'
});

// Google's hosts are for site/analytics.js, which loads nothing from them until
// the visitor presses Allow (the same list as on every page of the site).
const SOON_CSP = "default-src 'none'; script-src 'self' https://*.googletagmanager.com; style-src 'self'; " +
    "img-src 'self' https://*.google-analytics.com https://*.googletagmanager.com; " +
    "connect-src https://*.google-analytics.com https://*.analytics.google.com https://*.googletagmanager.com; " +
    "base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

function launched(env, now) {
    const at = Date.parse((env && env.LAUNCH_AT) || LAUNCH_AT);
    return (now === undefined ? Date.now() : now) >= at;
}

function withHeaders(response, headers) {
    const out = new Response(response.body, response);
    for (const [k, v] of Object.entries(headers)) out.headers.set(k, v);
    return out;
}

function answer(status, body, type, extra) {
    const headers = Object.assign({}, CLOSED_HEADERS, { 'Content-Type': type, 'Cache-Control': 'no-store, no-transform' }, extra || {});
    return new Response(body, { status, headers });
}

async function sha256(text) {
    return new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
}

const COOKIE = 'hatdash_early';

// The cookie holds a digest of the password, never the password: changing the
// password (wrangler secret put) turns every old cookie away.
async function ticketFor(password) {
    const d = await sha256('Hat Dash early access\n' + password);
    return Array.from(d, (b) => b.toString(16).padStart(2, '0')).join('');
}

function sameText(a, b) {
    if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
    let diff = 0;
    for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
    return diff === 0;
}

function cookie(request, name) {
    const header = request.headers.get('Cookie') || '';
    for (const part of header.split(';')) {
        const eq = part.indexOf('=');
        if (eq > 0 && part.slice(0, eq).trim() === name) return part.slice(eq + 1).trim();
    }
    return null;
}

async function samePassword(given, expected) {
    const a = await sha256(given);
    const b = await sha256(expected);
    let diff = 0;
    for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
    return diff === 0;
}

function passwordFrom(header) {
    if (typeof header !== 'string' || header.length > 1024) return null;
    const m = /^Basic[ ]+([A-Za-z0-9+/]+={0,2})[ ]*$/i.exec(header);
    if (!m) return null;
    let text;
    try {
        const bytes = Uint8Array.from(atob(m[1]), (c) => c.charCodeAt(0));
        text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch (e) {
        return null;
    }
    const colon = text.indexOf(':');
    return colon < 0 ? null : text.slice(colon + 1);
}

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function soonPage(at) {
    return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<!--
    When the clock runs out,
    read the source of the front page.
    Then go somewhere wrong.
-->
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<meta name="robots" content="noindex">
<title>Hat Dash: opens Tuesday 22 December</title>
<link rel="icon" href="/play/img/hat-error-offline.png">
<link rel="stylesheet" href="/_soon/soon.css">
</head>
<body>
<canvas id="hats" aria-hidden="true"></canvas>
<main>
<div id="clock" data-at="${esc(at)}" role="timer" aria-label="Time until Hat Dash opens, Tuesday 22 December 2026, 12:00 UTC">
<div class="unit"><div class="digits" data-part="d">--</div><div class="label">days</div></div>
<div class="sep">:</div>
<div class="unit"><div class="digits" data-part="h">--</div><div class="label">hours</div></div>
<div class="sep">:</div>
<div class="unit"><div class="digits" data-part="m">--</div><div class="label">minutes</div></div>
<div class="sep">:</div>
<div class="unit"><div class="digits" data-part="s">--</div><div class="label">seconds</div></div>
</div>
<p class="early"><a href="/enter">Have the password? Come in early</a></p>
<p class="me"><a href="/privacy/">Privacy</a></p>
<p class="fan">A fan site, not affiliated with or endorsed by Stack Overflow or Stack Exchange.</p>
</main>
<script src="/wardrobe/hats.js"></script>
<script src="/_soon/soon.js"></script>
<script src="/site/analytics.js"></script>
</body>
</html>
`;
}

const SOON_CSS = `:root{color-scheme:light dark;--fg:#232629;--bg:#fdf7f2;--muted:#6a737c;--accent:#f48024;--tile:#232629;--tile-fg:#fff}
@media (prefers-color-scheme:dark){:root{--fg:#e3e6e8;--bg:#17181a;--muted:#9fa6ad;--tile:#2d2f33;--tile-fg:#fff}}
html,body{height:100%}
body{margin:0;background:var(--bg);color:var(--fg);font:18px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;overflow-x:hidden}
#hats{position:fixed;inset:0;width:100%;height:100%;z-index:0;pointer-events:none}
main{position:relative;z-index:1;box-sizing:border-box;min-height:100%;max-width:44rem;margin:0 auto;padding:2rem 1rem;text-align:center;display:flex;flex-direction:column;justify-content:center}
#clock{display:flex;justify-content:center;align-items:flex-start;gap:.4rem}
.unit{display:flex;flex-direction:column;align-items:center}
.digits{position:relative;min-width:2.1ch;padding:.15em .25em;border-radius:.18em;background:var(--tile);color:var(--tile-fg);
  font:700 clamp(2.4rem,11vw,4.6rem)/1.1 ui-monospace,"SFMono-Regular",Consolas,monospace;font-variant-numeric:tabular-nums;
  box-shadow:inset 0 -.06em 0 rgba(0,0,0,.35),0 4px 14px rgba(0,0,0,.2)}
.digits::after{content:"";position:absolute;left:0;right:0;top:50%;height:2px;background:rgba(0,0,0,.35)}
.digits.tick{animation:tick .35s ease-out}
@keyframes tick{0%{transform:rotateX(70deg);opacity:.4}100%{transform:none;opacity:1}}
.sep{font:700 clamp(2rem,9vw,3.8rem)/1.25 ui-monospace,Consolas,monospace;color:var(--accent)}
.label{margin-top:.35rem;font-size:.75rem;letter-spacing:.12em;text-transform:uppercase;color:var(--muted)}
.early{margin:2.5rem 0 0;font-size:.95rem}
.me{margin:1rem 0 0;font-size:.9rem}
.me a{margin:0 .6rem}
.fan{margin:1rem 0 0;font-size:.8rem;color:var(--muted)}
a{color:var(--muted)}
#clock.open .digits{background:var(--accent)}
.hd-consent{text-align:left}
.hd-consent a{color:inherit}
.hd-consent button{font:inherit;padding:.35em .8em;border:1px solid var(--muted);border-radius:6px;background:transparent;color:inherit;cursor:pointer}
.hd-consent .btn-primary{background:#b84f00;border-color:#b84f00;color:#fff;font-weight:bold}
@media (prefers-reduced-motion:reduce){.digits.tick{animation:none}}
`;

const SOON_JS = `(function () {
    'use strict';
    var clock = document.getElementById('clock');
    var at = Date.parse(clock.getAttribute('data-at'));
    var parts = {};
    ['d', 'h', 'm', 's'].forEach(function (k) { parts[k] = clock.querySelector('[data-part="' + k + '"]'); });
    function pad(n) { return (n < 10 ? '0' : '') + n; }
    function set(k, v) {
        var el = parts[k];
        if (el.textContent === v) return;
        el.textContent = v;
        el.classList.remove('tick');
        void el.offsetWidth;
        el.classList.add('tick');
    }
    function tick() {
        var left = Math.max(0, at - Date.now());
        var s = Math.ceil(left / 1000);
        set('d', pad(Math.floor(s / 86400)));
        set('h', pad(Math.floor(s % 86400 / 3600)));
        set('m', pad(Math.floor(s % 3600 / 60)));
        set('s', pad(s % 60));
        if (left === 0) {
            clock.classList.add('open');
            setTimeout(function () { location.reload(); }, 1500 + Math.random() * 4000);
            return;
        }
        setTimeout(tick, (left % 1000) || 1000);
    }
    tick();

    // hats drifting up behind everything
    var W = window.HatWardrobe, cv = document.getElementById('hats');
    if (!W || !cv.getContext) return;
    var still = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
    var pool = W.HATS.filter(function (h) { return !h.secret && (!h.k || h.k === 'hat'); });
    var ctx = cv.getContext('2d'), dpr = 1, w = 0, h = 0, floaters = [];
    function size() {
        dpr = Math.min(2, window.devicePixelRatio || 1);
        w = cv.clientWidth; h = cv.clientHeight;
        cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
    }
    function pick() {
        var hat = pool[Math.floor(Math.random() * pool.length)], img;
        try { img = W.pixels(hat); } catch (e) { return null; }
        return img;
    }
    function make(y) {
        var img = pick();
        if (!img) return null;
        var scale = (48 + Math.random() * 72) / img.width;
        return {
            img: img, x: Math.random() * w, y: y, s: scale,
            vy: 6 + Math.random() * 12, vx: (Math.random() - 0.5) * 6,
            r: (Math.random() - 0.5) * 0.6, vr: (Math.random() - 0.5) * 0.15,
            sway: Math.random() * Math.PI * 2, a: 0.28 + Math.random() * 0.3
        };
    }
    function fill() {
        var n = Math.max(8, Math.min(26, Math.round(w * h / 55000)));
        floaters = [];
        for (var i = 0; i < n; i++) { var f = make(Math.random() * (h + 120)); if (f) floaters.push(f); }
    }
    function draw() {
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, w, h);
        floaters.forEach(function (f) {
            ctx.save();
            ctx.globalAlpha = f.a;
            ctx.translate(f.x + Math.sin(f.sway) * 12, f.y);
            ctx.rotate(f.r);
            ctx.scale(f.s, f.s);
            ctx.drawImage(f.img, -f.img.width / 2, -f.img.height / 2);
            ctx.restore();
        });
    }
    var last = 0;
    function frame(t) {
        var dt = last ? Math.min(0.1, (t - last) / 1000) : 0;
        last = t;
        floaters.forEach(function (f, i) {
            f.y -= f.vy * dt; f.x += f.vx * dt; f.r += f.vr * dt; f.sway += dt * 0.6;
            if (f.y < -80) { var n = make(h + 80); if (n) floaters[i] = n; }
        });
        draw();
        requestAnimationFrame(frame);
    }
    size(); fill();
    window.addEventListener('resize', function () { size(); fill(); if (still) draw(); });
    if (still) draw(); else requestAnimationFrame(frame);
})();
`;

function soon(env, status, extra) {
    const at = (env && env.LAUNCH_AT) || LAUNCH_AT;
    return answer(status, soonPage(at), 'text/html; charset=utf-8',
        Object.assign({ 'Content-Security-Policy': SOON_CSP }, extra || {}));
}

export default {
    async fetch(request, env) {
        const url = new URL(request.url);

        if (url.protocol === 'http:') {
            url.protocol = 'https:';
            return Response.redirect(url.toString(), 301);
        }

        if (launched(env)) {
            // Open: the site as production serves it. Replace this Worker with
            // the assets-only config (wrangler.jsonc at the root) at launch.
            return withHeaders(await env.ASSETS.fetch(request), SITE_HEADERS);
        }

        if (url.pathname === '/robots.txt') {
            return answer(200, 'User-agent: *\nDisallow: /\n', 'text/plain; charset=utf-8', { 'Cache-Control': 'public, max-age=3600' });
        }
        if (url.pathname === '/_soon/soon.css') return answer(200, SOON_CSS, 'text/css; charset=utf-8');
        if (url.pathname === '/_soon/soon.js') return answer(200, SOON_JS, 'text/javascript; charset=utf-8');
        if (OPEN_PATHS.has(url.pathname)) return withHeaders(await env.ASSETS.fetch(request), CLOSED_HEADERS);

        const expected = env && typeof env.PREVIEW_PASSWORD === 'string' ? env.PREVIEW_PASSWORD : '';
        const given = passwordFrom(request.headers.get('Authorization'));
        const set = expected.length >= MIN_LENGTH;
        const ok = set && given !== null && await samePassword(given, expected);
        // Not every browser sends the password again to pages other than the
        // one that asked for it (Safari), so /enter also leaves a cookie.
        const ticket = set ? await ticketFor(expected) : null;
        const hasTicket = ticket !== null && sameText(cookie(request, COOKIE), ticket);

        if (url.pathname === '/enter') {
            if (!set) {
                // Fails closed, and says why (for the owner, not a secret).
                return answer(503, 'Early access is closed: no password of at least ' + MIN_LENGTH + ' characters is set.\n', 'text/plain; charset=utf-8');
            }
            if (ok || hasTicket) {
                return answer(302, '', 'text/plain; charset=utf-8', {
                    Location: '/',
                    'Set-Cookie': COOKIE + '=' + ticket + '; Path=/; Max-Age=1209600; Secure; HttpOnly; SameSite=Lax'
                });
            }
            // The browser's password box; Cancel shows the countdown again.
            return soon(env, 401, { 'WWW-Authenticate': 'Basic realm="' + REALM + '", charset="UTF-8"' });
        }

        if (!ok && !hasTicket) return soon(env, 200);
        return withHeaders(await env.ASSETS.fetch(request), CLOSED_HEADERS);
    }
};
