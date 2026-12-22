#!/usr/bin/env node
/*
 * Hat Dash - an optional, tiny, self-hosted leaderboard (and static file server).
 *
 *     node tools/server.js [port]          # then open http://localhost:8787/
 *
 * The public leaderboard needs none of this (it runs on GitHub issues, see
 * docs/LEADERBOARD.md). This is for a conference talk, an office, a LAN party:
 * one process, one JSON file, no dependencies, no accounts.
 *
 *   GET  /api/scores            the leaderboard (same shape as leaderboard/scores.json)
 *   POST /api/submit            {"name": "...", "code": "HD1:..."}  -> {"ok", "message"}
 *   everything else             the game's static files
 *
 * To make the play page use it:  /play/?api=/api   (or set HatDash.config.apiUrl)
 *
 * It trusts nothing: every code is re-run by the referee. Names are whatever
 * people type, so this is for rooms where people can see each other. For the
 * same reason strikes are off here (HATDASH_ROOM_STRIKES=on to switch them on):
 * otherwise anybody could put anybody's name in the penalty box.
 *
 * A replay is verified on the main thread: a one-hour replay takes about a
 * second, during which nothing else is served. Fine for a room.
 */
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const net = require('net');
const { submit } = require('./leaderboard.js');

const ROOT = path.join(__dirname, '..');
const REAL_ROOT = fs.realpathSync(ROOT);
const PORT = Number(process.argv[2]) || 8787;
const TYPES = {
    '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
    '.png': 'image/png', '.md': 'text/plain; charset=utf-8', '.svg': 'image/svg+xml',
    '.webmanifest': 'application/manifest+json; charset=utf-8'
};

// Only these top-level entries are served: never .git, .claude, private/ or
// anything else that happens to sit in the folder.
const PUBLIC = new Set(['play', 'mods', 'leaderboard', 'history', 'wardrobe', 'museum', 'credits', 'years', 'privacy', 'site', 'original', 'index.html', 'manifest.webmanifest']);
// Strikes make sense where a login is an identity. Here a name is whatever
// anybody types, so strikes would let anyone put anyone in the penalty box.
// HATDASH_ROOM_STRIKES=on to have them anyway.
const STRIKES = process.env.HATDASH_ROOM_STRIKES === 'on';

/** IPv6 addresses count per /64 (one household or phone usually has a whole /64). */
function addressKey(ip) {
    ip = String(ip || '');
    if (ip.startsWith('::ffff:') && net.isIPv4(ip.slice(7))) return ip.slice(7);
    if (!net.isIPv6(ip)) return ip;
    const [head, tail] = ip.split('::');
    const h = head ? head.split(':') : [], t = tail != null && tail ? tail.split(':') : [];
    const groups = tail != null ? h.concat(new Array(Math.max(0, 8 - h.length - t.length)).fill('0'), t) : h;
    return groups.slice(0, 4).map((g) => parseInt(g || '0', 16).toString(16)).join(':') + '::/64';
}

// at most 6 submissions a minute per address; the map forgets its oldest entries
const recent = new Map();
function limited(ip) {
    const key = addressKey(ip);
    const now = Date.now();
    const list = (recent.get(key) || []).filter((t) => now - t < 60000);
    list.push(now);
    recent.delete(key); // re-insert: Map order is then "least recently used first"
    recent.set(key, list);
    while (recent.size > 5000) recent.delete(recent.keys().next().value);
    return list.length > 6;
}

const SECURITY_HEADERS = { 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer' };

function json(res, status, body) {
    if (res.headersSent) return;
    res.writeHead(status, Object.assign({ 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }, SECURITY_HEADERS));
    res.end(JSON.stringify(body));
}

// a room server should not die of one bad request; say what happened and carry on
process.on('uncaughtException', (e) => console.error('uncaught: ' + (e && e.stack || e)));

http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x');

    if (url.pathname === '/api/scores') {
        return fs.readFile(path.join(ROOT, 'leaderboard', 'scores.json'), (err, buf) => {
            if (err) return json(res, 200, { top: {}, daily: {}, whiteHats: [] });
            res.writeHead(200, Object.assign({ 'content-type': TYPES['.json'], 'cache-control': 'no-store' }, SECURITY_HEADERS));
            res.end(buf);
        });
    }

    if (url.pathname === '/api/submit' && req.method === 'POST') {
        // JSON only: a form on some other site cannot send this content type without asking first (CORS)
        if (!/^application\/json\s*(;|$)/i.test(req.headers['content-type'] || '')) {
            return json(res, 415, { ok: false, message: 'Send JSON (content-type: application/json).' });
        }
        if (limited(req.socket.remoteAddress)) return json(res, 429, { ok: false, message: 'Slow down.' });
        let body = '', tooBig = false;
        req.on('data', (c) => {
            if (tooBig) return;
            body += c;
            if (body.length > 100000) {
                // answer now and stop reading; the rest of the body is never looked at
                tooBig = true;
                body = '';
                res.setHeader('connection', 'close');
                json(res, 413, { ok: false, message: 'That is too big (100 KB at most).' });
                req.pause();
            }
        });
        req.on('end', () => {
            if (tooBig) return;
            let data;
            try { data = JSON.parse(body); } catch (e) { return json(res, 400, { ok: false, message: 'Bad JSON.' }); }
            if (!data || typeof data != 'object') return json(res, 400, { ok: false, message: 'Bad JSON.' }); // "null" crashed it
            // {"name": {"toString": 1}} used to crash it: strings only
            if (typeof data.name != 'string' || typeof data.code != 'string') return json(res, 400, { ok: false, message: 'Need a name and a code.' });
            // names become "GitHub-login shaped": letters, digits and dashes
            const name = data.name.trim().replace(/[^A-Za-z0-9-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 24);
            if (!name) return json(res, 400, { ok: false, message: 'Need a name.' });
            let out;
            try {
                out = submit(name, data.code, null, undefined, { strikes: STRIKES });
            } catch (e) {
                console.error('referee error: ' + (e && e.stack || e));
                out = { ok: false, message: 'The referee fell over. Have a look at the server window.' };
            }
            json(res, out.ok ? 200 : 422, out);
        });
        return;
    }

    if (req.method !== 'GET' && req.method !== 'HEAD') return json(res, 405, { ok: false });

    // static files, never outside the repository, never dotfiles
    let rel;
    try { rel = decodeURIComponent(url.pathname); } catch (e) { rel = null; } // "/%" used to kill the server
    if (rel && rel.endsWith('/')) rel += 'index.html';
    const file = rel && !rel.includes('\0') ? path.normalize(path.join(ROOT, rel)) : '';
    // checked on the resolved path: on Windows "\" separates too (/play%5c..%5c.git).
    // Only allowlisted top-level entries; no dotfiles; no "~" (Windows 8.3 short
    // names: /GIT~1/config is .git/config) and no ":" (alternate data streams)
    const parts = file.startsWith(ROOT + path.sep) ? path.relative(ROOT, file).split(path.sep) : [];
    const refuse = () => { res.writeHead(403, SECURITY_HEADERS); res.end(); };
    // a miss gets /404.html with status 404, as on Cloudflare (wrangler.jsonc: not_found_handling "404-page")
    const notFound = () => {
        fs.readFile(path.join(ROOT, '404.html'), (e, page) => {
            res.writeHead(404, Object.assign({ 'content-type': e ? 'text/plain' : TYPES['.html'], 'cache-control': 'no-cache' }, SECURITY_HEADERS));
            res.end(req.method === 'HEAD' ? undefined : (e ? 'Not found' : page));
        });
    };
    if (!parts.length || parts.some((p) => p.startsWith('.') || /[~:]/.test(p) || /[. ]$/.test(p))) return refuse();
    // an unknown top-level name that could be a page (letters, digits, dashes, dots) is a miss; anything else in the repository is refused
    if (!PUBLIC.has(parts[0])) return fs.existsSync(path.join(ROOT, parts[0])) ? refuse() : notFound();
    // and once more on the real path, in case of links or junctions inside the folder
    fs.realpath(file, (err, real) => {
        if (err) return notFound();
        const rparts = path.relative(REAL_ROOT, real).split(path.sep);
        if (!real.startsWith(REAL_ROOT + path.sep) || !PUBLIC.has(rparts[0]) || rparts.some((p) => p.startsWith('.'))) return refuse();
        fs.readFile(real, (err2, buf) => {
            if (err2) {
                res.writeHead(404, Object.assign({ 'content-type': 'text/plain' }, SECURITY_HEADERS));
                return res.end('Not found');
            }
            const type = TYPES[path.extname(real).toLowerCase()] || 'application/octet-stream';
            // the scores change all the time; everything else may be cached briefly (as on GitHub Pages)
            const cache = rparts[0] === 'leaderboard' ? 'no-cache' : 'public, max-age=600';
            res.writeHead(200, Object.assign({ 'content-type': type, 'cache-control': cache }, SECURITY_HEADERS));
            res.end(req.method === 'HEAD' ? undefined : buf);
        });
    });
}).listen(PORT, () => {
    console.log('Hat Dash at http://localhost:' + PORT + '/play/?api=/api');
});
