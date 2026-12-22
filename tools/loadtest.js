#!/usr/bin/env node
/*
 * Load test for the hosted leaderboard (tools/hosted/server.js). The numbers
 * it prints go into docs/RUNBOOK.md, "Capacity".
 *
 *   node tools/loadtest.js --url http://127.0.0.1:18790 --origin https://hat-dash.com --fake-ips
 *   node tools/loadtest.js --url https://api.hat-dash.com --origin https://hat-dash.com --courses 200 --runs 20
 *
 * Three phases, all with the server's rate limits as configured:
 *
 *   1. courses  GET /api/course, --courses requests, --concurrency at a time
 *   2. submits  --runs bot games (tools/verify.js botPlay, about --run-seconds
 *               each, on courses the server handed out), each from its own
 *               device id, handed in together once they could have been played
 *               (no test switch needed: the freshness rule is met honestly);
 *               /health is sampled meanwhile
 *   3. referee  every receipt polled until its verdict: how long the queue
 *               took to drain
 *
 * --fake-ips gives every virtual player its own X-Real-IP. The server believes
 * that header only from its trusted proxies (127.0.0.1), so this works only
 * when run on the box against the port directly, which is the point: many
 * players without many machines. Without it every request comes from this
 * machine's one address, and the per-address limits show up as 429s (which is
 * also worth knowing: a school behind one address).
 *
 * Never point this at the live server: accepted runs go on its board. Run a
 * throwaway copy (docs/RUNBOOK.md, "Load test on the box").
 */
'use strict';

const http = require('http');
const https = require('https');
const crypto = require('crypto');
const { botPlay } = require('./verify.js');

function arg(name, def) {
    const i = process.argv.indexOf('--' + name);
    if (i < 0) return def;
    const v = process.argv[i + 1];
    return v == null || v.startsWith('--') ? true : v;
}
const URL_ = new URL(arg('url', 'http://127.0.0.1:18790'));
const ORIGIN = arg('origin', 'https://hat-dash.com');
const COURSES = Number(arg('courses', 2000));
const CONC = Number(arg('concurrency', 64));
const RUNS = Number(arg('runs', 300));
const RUN_SECONDS = Number(arg('run-seconds', 20));
const FAKE_IPS = arg('fake-ips', false) === true;
const FPS = 60;

const lib = URL_.protocol === 'https:' ? https : http;
const agent = new lib.Agent({ keepAlive: true, maxSockets: CONC });

function randomIp() { return '10.' + [0, 0, 0].map(() => 1 + crypto.randomInt(254)).join('.'); }

function request(method, path, body, ip) {
    return new Promise((resolve) => {
        const text = body == null ? null : JSON.stringify(body);
        const headers = { origin: ORIGIN };
        if (text != null) { headers['content-type'] = 'application/json'; headers['content-length'] = Buffer.byteLength(text); }
        if (ip) headers['x-real-ip'] = ip;
        const t0 = process.hrtime.bigint();
        const req = lib.request({ host: URL_.hostname, port: URL_.port || undefined, path, method, headers, agent, timeout: 60000 }, (res) => {
            let data = '';
            res.setEncoding('utf8');
            res.on('data', (c) => { data += c; });
            res.on('end', () => {
                let json = null;
                try { json = JSON.parse(data); } catch (e) { /* not JSON: Cloudflare's own pages */ }
                resolve({ status: res.statusCode, json, ms: Number(process.hrtime.bigint() - t0) / 1e6 });
            });
        });
        req.on('timeout', () => req.destroy(new Error('timeout')));
        req.on('error', (e) => resolve({ status: 0, json: null, ms: Number(process.hrtime.bigint() - t0) / 1e6, error: e.message }));
        if (text != null) req.write(text);
        req.end();
    });
}

async function pool(n, conc, fn) {
    let next = 0;
    const out = new Array(n);
    await Promise.all(Array.from({ length: Math.min(conc, n) }, async () => {
        while (next < n) { const i = next++; out[i] = await fn(i); }
    }));
    return out;
}

function pct(list, p) {
    if (!list.length) return NaN;
    const s = list.slice().sort((a, b) => a - b);
    return s[Math.min(s.length - 1, Math.floor(p / 100 * s.length))];
}
function codes(results) {
    const c = {};
    results.forEach((r) => {
        const k = r.status + (r.json && r.json.code ? ' ' + r.json.code : r.json && r.json.status ? ' ' + r.json.status : '') + (r.error ? ' ' + r.error : '');
        c[k] = (c[k] || 0) + 1;
    });
    return Object.entries(c).sort((a, b) => b[1] - a[1]).map(([k, v]) => v + ' x ' + k).join(', ');
}
const f = (x) => (Number.isFinite(x) ? x.toFixed(x < 10 ? 1 : 0) : '-');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
    const health = await request('GET', '/health');
    if (health.status !== 200 || !health.json || !health.json.ok) {
        console.error('no healthy server at ' + URL_.origin + ' (/health: ' + health.status + ')');
        process.exit(1);
    }
    const EV = health.json.engineVersion;
    console.log('server ' + URL_.origin + ', engine ' + EV + ', origin ' + ORIGIN + (FAKE_IPS ? ', one address per virtual player' : ', one address (this machine)'));

    // 1. courses
    if (COURSES > 0) {
        const t0 = Date.now();
        const res = await pool(COURSES, CONC, () => request('GET', '/api/course?mode=random&v=' + EV, null, FAKE_IPS ? randomIp() : null));
        const secs = (Date.now() - t0) / 1000;
        const ok = res.filter((r) => r.status === 200);
        console.log('\n1. courses: ' + COURSES + ' requests, ' + CONC + ' at a time, ' + f(secs) + ' s');
        console.log('   ' + f(COURSES / secs) + ' a second; 200s: ' + ok.length + '; p50 ' + f(pct(ok.map((r) => r.ms), 50)) + ' ms, p99 ' + f(pct(ok.map((r) => r.ms), 99)) + ' ms');
        console.log('   answers: ' + codes(res));
    }

    if (RUNS <= 0) return;

    // 2. play RUNS bot games on server courses, then hand them in together
    const players = Array.from({ length: RUNS }, () => ({ ip: FAKE_IPS ? randomIp() : null, deviceId: crypto.randomBytes(16).toString('hex') }));
    const tg = Date.now();
    const games = [];
    for (let i = 0; i < RUNS; i++) {
        const c = await request('GET', '/api/course?mode=random&v=' + EV, null, players[i].ip);
        if (c.status !== 200 || !c.json || !c.json.token) { games.push({ fail: c }); continue; }
        const g = botPlay(c.json.token.seed, [], Math.round(RUN_SECONDS * FPS));
        games.push({ token: c.json.token, code: g.code, score: g.score, ticks: g.ticks });
    }
    const played = games.filter((g) => g.code);
    console.log('\n2. submits: ' + played.length + ' bot games played in ' + f((Date.now() - tg) / 1000) + ' s (' + (RUNS - played.length) + ' without a course: ' + codes(games.filter((g) => g.fail).map((g) => g.fail)) + ')');
    if (!played.length) return;
    const longest = Math.max.apply(null, played.map((g) => g.ticks)) / FPS * 1000;
    const readyAt = Math.max.apply(null, played.map((g) => g.token.issuedAt)) + longest + 1000;
    if (readyAt > Date.now()) await sleep(readyAt - Date.now());

    let stopHealth = false;
    const healthMs = [];
    const sampler = (async () => { while (!stopHealth) { const h = await request('GET', '/health'); if (h.status === 200) healthMs.push(h.ms); await sleep(50); } })();
    const ts = Date.now();
    const subs = await pool(games.length, CONC, async (i) => {
        const g = games[i];
        if (!g.code) return null;
        const r = await request('POST', '/api/submit', { name: 'loadtest' + i, deviceId: players[i].deviceId, token: g.token, code: g.code, engineVersion: EV }, players[i].ip);
        r.i = i;
        return r;
    });
    const subSecs = (Date.now() - ts) / 1000;
    const sent = subs.filter(Boolean);
    const received = sent.filter((r) => r.status === 202 && r.json && r.json.receipt);
    console.log('   ' + sent.length + ' handed in, ' + CONC + ' at a time, in ' + f(subSecs) + ' s: ' + f(sent.length / subSecs) + ' a second; p50 ' + f(pct(sent.map((r) => r.ms), 50)) + ' ms, p99 ' + f(pct(sent.map((r) => r.ms), 99)) + ' ms');
    console.log('   answers: ' + codes(sent));

    // 3. wait for every verdict
    const pending = new Map(received.map((r) => [r.json.receipt, r]));
    const verdicts = [];
    const deadline = Date.now() + 10 * 60 * 1000;
    while (pending.size && Date.now() < deadline) {
        await sleep(1000);
        await pool(pending.size, CONC, async (k) => {
            const receipt = Array.from(pending.keys())[k];
            if (!receipt) return;
            const r = await request('GET', '/api/result/' + receipt, null, players[pending.get(receipt).i].ip);
            if (r.status === 200 && r.json && r.json.status === 'done') {
                verdicts.push({ ok: r.json.ok, code: r.json.code, at: Date.now() });
                pending.delete(receipt);
            }
        });
    }
    stopHealth = true;
    await sampler;
    const drain = verdicts.length ? (Math.max.apply(null, verdicts.map((v) => v.at)) - ts) / 1000 : NaN;
    const vc = {};
    verdicts.forEach((v) => { const k = v.ok ? 'accepted' : 'refused ' + (v.code || ''); vc[k] = (vc[k] || 0) + 1; });
    console.log('\n3. referee: ' + verdicts.length + ' verdicts (' + Object.entries(vc).map(([k, v]) => v + ' ' + k).join(', ') + ')' + (pending.size ? ', ' + pending.size + ' still pending after 10 min' : ''));
    console.log('   last verdict ' + f(drain) + ' s after the first submit: ' + f(verdicts.length / drain) + ' refereed a second (each run about ' + RUN_SECONDS + ' s of play, polled once a second)');
    console.log('   /health meanwhile: ' + healthMs.length + ' samples, p50 ' + f(pct(healthMs, 50)) + ' ms, p99 ' + f(pct(healthMs, 99)) + ' ms, max ' + f(pct(healthMs, 100)) + ' ms');
    agent.destroy();
})().catch((e) => { console.error(e && e.stack || e); process.exit(1); });
