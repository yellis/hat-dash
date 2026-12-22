#!/usr/bin/env node
/*
 * Hat Dash - the hosted leaderboard server ("hosted mode").
 *
 *     node tools/hosted/server.js [--config /etc/hatdash/config.json]
 *     node tools/hosted/server.js --check-config [--config ...]
 *
 * The game stays static on GitHub Pages. This process only takes WRITES and
 * serves no files:
 *
 *   GET  /api/course?mode=random|daily&v=<engine version>
 *        -> 200 { ok, token, maxAgeMs, engineVersion }      a signed course for the next run
 *   POST /api/submit   { name, deviceId, token, code, engineVersion, pauses?, link? }
 *        -> 202 { ok, status: "received", receipt, message }   cheap checks passed, run queued
 *        -> 4xx/503 { ok: false, code, message }
 *   GET  /api/result/<receipt>
 *        -> { status: "pending" } | { status: "done", ok, code?, message, ranks? } | 404 { status: "unknown" }
 *   POST /api/me       { deviceId, hat?, link? }   read, or change, what this browser's rows wear and link to
 *        -> 200 { ok, rows, name, hats, hat, link, message }
 *        -> 4xx/503 { ok: false, code, message }
 *   POST /api/count    { games, jumps, seconds }   finished games since the page's last report (counts.js)
 *        -> 204 (text/plain, so a browser needs no preflight) | 4xx/503 { ok: false, code, message }
 *   GET  /api/scores   the public board (rarely used: the game reads the copy on Pages)
 *   GET  /health       { ok, engineVersion }
 *
 * Accept now, referee later: a submission is checked cheaply (shape, token
 * signature, single use, freshness, bans, whether it could make a board,
 * duplicates), written to a queue on disk, and answered 202 at once. The
 * public referee (tools/verify.js) runs in separate processes with no access
 * to the secret (pool.js); then an optional private judge (judge.js) may
 * hold the run back without saying so. Every publish.intervalSec, if the
 * public board changed, it is pushed to a GitHub Pages repository
 * (publisher.js), and the game reads it from there.
 *
 * Switches (submits, tokens, shadow, minScore, notice, links, rankedDefault, counts), rate limits and the
 * freshness rule are re-read from the config file without a restart (file
 * change or SIGHUP). Design, failure modes and privacy: docs/LEADERBOARD.md
 * ("Hosted mode"). Deploying: deploy/README.md. No dependencies.
 */
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const config = require('./config.js');
const tokens = require('./tokens.js');
const { Limiter, clientIp, addressKey, Names } = require('./guard.js');
const { Store, Audit } = require('./store.js');
const { JobQueue } = require('./queue.js');
const { makePool } = require('./pool.js');
const { Judge, inputStats } = require('./judge.js');
const { Publisher } = require('./publisher.js');
const { Counts, clean: cleanCount } = require('./counts.js');
const board = require('./board.js');
const ops = require('./ops.js');
const lb = require('../leaderboard.js');
const hatsProof = require('../hats-proof.js');
const sim = require('../../play/js/sim.js');
const Links = require('../../play/js/links.js');

const ENGINE_VERSION = (() => {
    const m = /Runner\.ENGINE_VERSION\s*=\s*(\d+)/.exec(fs.readFileSync(path.join(config.ROOT, 'play/js/engine.js'), 'utf8'));
    if (!m) throw new Error('could not find Runner.ENGINE_VERSION in play/js/engine.js');
    return Number(m[1]);
})();

const SUBMIT_KEYS = ['name', 'deviceId', 'token', 'code', 'engineVersion', 'pauses', 'link'];
const ME_KEYS = ['deviceId', 'hat', 'link'];
const DEVICE_RE = /^[0-9a-f]{32}$/;
const RECEIPT_RE = /^[0-9a-f]{20}$/;
const MESSAGES = {
    'bad-request': 'That request did not make sense to the leaderboard.',
    'bad-token': 'That course ticket is not valid. Play another run (it gets a fresh one).',
    'token-used': 'That course has already been handed in. Each run gets its own course.',
    'token-expired': 'That course ticket ran out before the run arrived (a long pause?). Play another run.',
    'too-early': 'That run arrived sooner than it could have been played.',
    'seed-mismatch': 'That run was not played on the course it came with.',
    'update': 'The game has been updated since this page loaded. Reload the page (your runs and hats are kept).',
    'duplicate': 'This run has already been refereed. A run only counts once.',
    'busy': 'The leaderboard is busy. Try Submit again in a minute.',
    'paused': 'The leaderboard is not taking runs right now.',
    'rate': 'Slow down a little, please.',
    'no-rows': 'Nothing on the board from this browser yet.',
    'hat': 'You can pick a hat once one of your runs on the board has earned it.',
    'origin': 'Not from here.',
    'error': 'Something went wrong on our side. Try again later.'
};
const CAUGHT = 'You have been caught cheating and your scores are now banned from the leaderboard. See here for more info: https://www.youtube.com/watch?v=dQw4w9WgXcQ';

function createApp(cfg, opts) {
    opts = opts || {};
    const log = opts.log || ((m) => console.log(new Date().toISOString() + ' ' + m));
    const k = tokens.keys(cfg.secret);
    const store = new Store(cfg, log).open();            // throws on a damaged file: fail closed
    const queue = new JobQueue(cfg.dataDir, cfg.queue.max, log).open();
    const audit = new Audit(cfg, log).open();
    const counts = new Counts(cfg.dataDir, log).open(Date.now()); // games and jumps, for fun: apart from the board
    const names = new Names(cfg.blocklistFile);
    names.reload();
    const judge = new Judge(cfg, log);
    const pool = makePool(cfg.verify, log);
    let limit = null;
    const buildLimits = (L) => {
        limit = {
            courseIp: new Limiter(L.coursePerIp, L.maxKeys), courseAll: new Limiter(L.courseGlobal, 1),
            submitIp: new Limiter(L.submitPerIp, L.maxKeys), submitDev: new Limiter(L.submitPerDevice, L.maxKeys),
            submitAll: new Limiter(L.submitGlobal, 1), resultIp: new Limiter(L.resultPerIp, L.maxKeys),
            scoresIp: new Limiter(L.scoresPerIp, L.maxKeys),
            meIp: new Limiter(L.mePerIp, L.maxKeys), meDev: new Limiter(L.mePerDevice, L.maxKeys),
            countIp: new Limiter(L.countPerIp, L.maxKeys), countAll: new Limiter(L.countGlobal, 1)
        };
    };
    buildLimits(cfg.limits);
    const history = new Map();          // 'd:<hash>' / 'i:<hash>' -> recent submissions, memory only
    const answered = new Map();         // token sig -> { codeHash, status, body }: a retried request gets the same answer
    const inflight = new Set();         // queue ids being refereed (until their result is on disk)
    let doneAfterFlush = [];
    const counters = { started: new Date().toISOString(), courses: 0, submits: 0, received: 0, accepted: 0, shadowed: 0, rejected: 0, refused: 0, busy: 0 };
    const tokenLifeMs = tokens.lifetimeMs(cfg.freshness, lb.MAX_TICKS);
    // a crash between a 202 and the next flush of board.json must not un-spend that run's token
    for (const job of queue.jobs.values()) {
        if (typeof job.sig == 'string' && !store.tokenUsed(job.sig)) store.spendToken(job.sig, Number(job.sigExpires) || Date.now() + tokenLifeMs, Date.now());
    }
    const renderPublic = () => board.publicView(store.board, k, tokens, ENGINE_VERSION, Date.now(), cfg.switches);
    const publisher = new Publisher(cfg, renderPublic, log, { 'counts.json': () => counts.view(Date.now(), cfg.switches.counts) });
    if (cfg.testRelaxLowerBound) log('WARNING: testRelaxLowerBound is on. Runs may arrive sooner than they could be played. TEST ONLY.');
    if (judge.present) log('private judge: on');
    log('verification: ' + cfg.verify.workers + (cfg.verify.socket ? ' at a time, by the verifier service on ' + cfg.verify.socket : ' process(es) (children of this server, same user: fine for testing; see deploy/hatdash-verifier.service)'));

    // a run's result is on disk before its queue entry is marked done
    store.onFlushed = () => {
        if (!doneAfterFlush.length) return;
        const ids = doneAfterFlush;
        doneAfterFlush = [];
        try { queue.done(ids); } catch (e) { log('queue write failed: ' + e.message); }
        for (const id of ids) inflight.delete(id);
        pump();
    };

    /* -------------------------------------------------------------- helpers */

    function headers(res) {
        res.setHeader('x-content-type-options', 'nosniff');
        res.setHeader('referrer-policy', 'no-referrer');
        res.setHeader('x-frame-options', 'DENY');
        res.setHeader('content-security-policy', "default-src 'none'; frame-ancestors 'none'");
        res.setHeader('cross-origin-opener-policy', 'same-origin');
    }

    function send(res, status, body, extra) {
        if (res.headersSent || res.destroyed) return;
        // the wait in the body too: a page on another origin cannot read Retry-After
        const ra = extra && Number(extra['retry-after']);
        if (ra > 0 && body && typeof body == 'object' && body.retryAfter == null) body.retryAfter = ra;
        const text = JSON.stringify(body);
        res.writeHead(status, Object.assign({
            'content-type': 'application/json; charset=utf-8',
            'cache-control': 'no-store',
            'content-length': Buffer.byteLength(text)
        }, extra || {}));
        res.end(text);
    }

    const fail = (res, status, code, extra, message) => send(res, status, { ok: false, code, message: message || MESSAGES[code] || code }, extra);
    const paused = (res) => fail(res, 503, 'paused', { 'retry-after': '600' }, cfg.switches.notice || MESSAGES.paused);

    function jitter() {
        const [a, b] = cfg.responseJitterMs;
        return new Promise((r) => setTimeout(r, b > a ? crypto.randomInt(a, b + 1) : a));
    }

    function remember(key, rec) {
        let list = history.get(key);
        if (!list) {
            if (history.size >= 20000) history.delete(history.keys().next().value);
            list = [];
        } else {
            history.delete(key);
        }
        list.push(rec);
        if (list.length > cfg.historyPerPlayer) list.shift();
        history.set(key, list);
    }

    function boxedUntil(keys, now) {
        for (const key of keys) {
            const t = store.board.penaltyBox[key];
            if (t && Date.parse(t) > now) return t;
        }
        return null;
    }

    function strikeKeys(devHash, ipHash) { return ['d:' + devHash].concat(cfg.strikeByIp ? ['i:' + ipHash] : []); }

    /** inputs: the run's input count, for bot-league boards (t.lazy), which rank by fewest inputs. */
    function couldChange(t, key, score, inputs) {
        // A held-back (shadow) run counts as this player's best too. Otherwise a
        // slightly worse second run would be taken ("received") where an
        // accepted player gets "not a new best", and that difference would
        // tell a player they had been shadowed.
        for (const x of store.shadow) {
            const e = x && x.entry;
            if (e && e.user === key && e.cat === t.cat && (e.day || null) === (t.day || null) &&
                (t.lazy ? typeof e.inputs == 'number' && e.inputs <= inputs : e.score >= score)) return false;
        }
        return score >= cfg.switches.minScore && board.wouldChange(store.board, t, key, score, inputs);
    }

    /** Read the body, at most max (cfg.bodyMaxBytes) bytes. Resolves the text, or null after answering 413. */
    function readBody(req, res, max) {
        max = max || cfg.bodyMaxBytes;
        return new Promise((resolve) => {
            const declared = Number(req.headers['content-length']);
            const tooBig = () => {
                res.setHeader('connection', 'close');
                fail(res, 413, 'too-big', null, 'That is too big.');
                res.on('finish', () => req.destroy());
                resolve(null);
            };
            if (declared > max) return tooBig();
            const chunks = [];
            let size = 0, done = false;
            req.on('data', (c) => {
                if (done) return;
                size += c.length;
                if (size > max) { done = true; return tooBig(); }
                chunks.push(c);
            });
            req.on('end', () => { if (!done) { done = true; resolve(Buffer.concat(chunks).toString('utf8')); } });
            req.on('error', () => { if (!done) { done = true; resolve(null); } });
        });
    }

    /* ---------------------------------------------------------- /api/course */

    function course(req, res, url, ip) {
        if (!cfg.switches.tokens) return paused(res);
        const wait = limit.courseAll.take('all') || limit.courseIp.take(addressKey(ip));
        if (wait) { counters.refused++; return fail(res, 429, 'rate', { 'retry-after': String(wait) }); }
        const mode = url.searchParams.get('mode') || 'random';
        if (mode !== 'random' && mode !== 'daily') return fail(res, 400, 'bad-request');
        const v = url.searchParams.get('v');
        if (v != null && v !== String(ENGINE_VERSION)) return fail(res, 409, 'update');
        counters.courses++;
        send(res, 200, {
            ok: true, token: tokens.issue(k, mode, ENGINE_VERSION, Date.now()),
            maxAgeMs: cfg.freshness.tokenMaxAgeSec * 1000, engineVersion: ENGINE_VERSION
        });
    }

    /* ---------------------------------------------------------- /api/submit */

    async function submit(req, res, ip) {
        if (!cfg.switches.submits) return paused(res);
        const ipKey = addressKey(ip);
        const wait = limit.submitAll.take('all') || limit.submitIp.take(ipKey);
        if (wait) { counters.refused++; return fail(res, 429, 'rate', { 'retry-after': String(wait) }); }
        if (!/^application\/json(\s*;\s*charset=utf-8)?$/i.test(String(req.headers['content-type'] || '').trim())) {
            return fail(res, 415, 'bad-request', null, 'Send JSON (content-type: application/json).');
        }
        const text = await readBody(req, res);
        if (text == null) return;
        const receivedAt = Date.now();
        counters.submits++;
        const ipHash = tokens.ipHash(k, ipKey, receivedAt);
        const rec = { t: new Date(receivedAt).toISOString(), ev: 'submit', ip: ipHash };
        let out;
        try {
            out = accept(text, ipHash, receivedAt, rec);
        } catch (e) {
            log('submit failed: ' + (e && e.stack || e));
            out = { status: 500, body: { ok: false, code: 'error', message: MESSAGES.error } };
        }
        rec.status = out.status;
        rec.outcome = out.body.code || out.body.status;
        audit.write(rec);
        await jitter();
        send(res, out.status, out.body, out.headers);
        pump();
    }

    /**
     * The cheap checks, synchronously (so a token cannot be spent twice by
     * two requests racing each other), then the run goes into the queue.
     * Returns { status, body, headers }.
     */
    function accept(text, ipHash, now, rec) {
        const no = (status, code, message, headers) => ({ status, body: { ok: false, code, message: message || MESSAGES[code] }, headers });
        let data;
        try { data = JSON.parse(text); } catch (e) { return no(400, 'bad-request', 'Bad JSON.'); }
        if (!data || typeof data != 'object' || Array.isArray(data) || Object.keys(data).some((x) => !SUBMIT_KEYS.includes(x)) ||
            typeof data.name != 'string' || typeof data.deviceId != 'string' || typeof data.code != 'string' ||
            !data.token || typeof data.token != 'object' || !Number.isInteger(data.engineVersion)) {
            return no(400, 'bad-request');
        }
        // pauses: what the page says about its own pauses. Advisory only (the
        // page could say anything): it goes to the private judge, never into a rule.
        let pauses = null;
        if (data.pauses != null) {
            const p = data.pauses;
            if (!p || typeof p != 'object' || Array.isArray(p) || Object.keys(p).some((x) => x !== 'count' && x !== 'ms') ||
                !Number.isInteger(p.count) || p.count < 0 || p.count > 100000 || !Number.isInteger(p.ms) || p.ms < 0 || p.ms > 1e9) {
                return no(400, 'bad-request');
            }
            pauses = { count: p.count, ms: p.ms };
        }
        if (!DEVICE_RE.test(data.deviceId)) return no(400, 'bad-request');
        const devHash = tokens.hashId(k.device, data.deviceId);
        rec.dev = devHash;
        const dwait = limit.submitDev.take(devHash);
        if (dwait) { counters.refused++; return no(429, 'rate', null, { 'retry-after': String(dwait) }); }
        if (data.engineVersion !== ENGINE_VERSION) return no(409, 'update');

        // Identity. EXTENSION POINT (Sign in with GitHub): today a player is a
        // typed display name plus an anonymous device id chosen by the page
        // (so any ban on it can be evaded by clearing storage). An OAuth login
        // would add /auth/github/* routes and a signed session, and set here
        // { kind: 'github', login } with the login as the name and
        // 'g' + login as the board key instead of playerKey(devHash).
        // Nothing else in this file needs to change.
        const nm = names.clean(data.name);
        if (!nm.ok) return no(400, 'name', nm.message);
        const who = { kind: 'anonymous', name: nm.name, key: board.playerKey(devHash), devHash, ipHash };
        rec.name = who.name;
        // the optional profile link (play/js/links.js): rebuilt from its parts, never passed through
        const ln = Links.clean(data.link);
        if (!ln.ok) return no(400, 'link', ln.message);
        const link = ln.link;
        if (link) rec.link = link;

        const ban = store.isBanned(who.name, devHash, ipHash);
        // a banned NAME is only refused as a name: anybody can type it, so nobody is told off by it
        if (ban && ban.kind === 'name') { rec.why = 'name ban'; return no(400, 'name', 'Please pick another name.'); }
        const boxed = cfg.strikes ? boxedUntil(strikeKeys(devHash, ipHash), now) : null;
        if (ban || boxed) {
            rec.why = ban ? 'banned ' + ban.kind : 'penalty box';
            return no(403, 'banned', CAUGHT + (boxed && !ban ? ' (It opens again on ' + boxed.slice(0, 16).replace('T', ' ') + ' UTC. If you got here by playing normally, that is our bug: please open an issue.)' : ''));
        }
        // a banned LINK likewise: refused as a link, before the token is spent
        if (link && store.isLinkBanned(link)) { rec.why = 'link ban'; return no(400, 'link', 'Please use another link.'); }

        const tc = tokens.check(k, data.token, ENGINE_VERSION, now);
        if (!tc.ok) return no(tc.code === 'update' ? 409 : 403, tc.code);
        const token = tc.token;
        Object.assign(rec, { mode: token.mode, day: token.day || undefined, seed: token.seed, issuedAt: token.issuedAt });
        const codeHash = crypto.createHash('sha256').update(data.code).digest('hex');
        if (store.tokenUsed(token.sig)) {
            const prev = answered.get(token.sig);
            if (prev && prev.codeHash === codeHash) return { status: prev.status, body: prev.body }; // a retry of the same request
            return no(409, 'token-used');
        }

        let claim;
        try { claim = sim.decode(data.code); } catch (e) { return no(400, 'bad-code', 'That replay code is damaged (' + e.message + ').'); }
        Object.assign(rec, { ticks: claim.ticks, score: claim.score, mods: claim.mods, touch: claim.touchMode, pauses: pauses || undefined });
        rec.replay = data.code.length <= 20000 ? data.code : '(longer than 20000 characters, not logged)';
        if (claim.seed !== token.seed) return no(422, 'seed-mismatch');
        const problem = board.claimProblem(claim);
        if (problem) return no(422, problem.code, problem.message);
        const fr = tokens.fresh(cfg.freshness, token.issuedAt, claim.ticks, now, cfg.testRelaxLowerBound);
        Object.assign(rec, { elapsedMs: fr.elapsedMs, minMs: Math.round(fr.minMs), maxMs: Math.round(fr.maxMs) });
        if (!fr.ok) return no(fr.code === 'too-early' ? 422 : 410, fr.code);

        const id = lb.runId(claim);
        rec.runId = id;
        const t = board.targets(token, claim, now);
        // the bot league: not on the daily course, or under ten minutes: it cannot place (token not spent)
        const lazyWhy = board.lazyProblem(t, claim);
        if (lazyWhy) return no(422, 'bot-league', lazyWhy);
        const claimInputs = t.lazy ? lb.countPresses(claim.inputs) : undefined;
        const finish = (r) => {
            if (answered.size >= 5000) answered.delete(answered.keys().next().value);
            answered.set(token.sig, { codeHash, status: r.status, body: r.body });
            return r;
        };
        if (queue.full) {
            counters.busy++;
            rec.why = 'queue full';
            return no(503, 'busy', null, { 'retry-after': '60' }); // token not spent: try again later
        }
        // from here on this token is spent, whatever happens to the run
        if (!store.spendToken(token.sig, token.issuedAt + tokenLifeMs, now)) {
            counters.busy++;
            log('spent-token table is full (usedTokensMax): refusing submissions until old ones expire');
            return no(503, 'busy', null, { 'retry-after': '120' });
        }
        let queued = false;
        for (const j of queue.jobs.values()) if (j.runId === id) { queued = true; break; }
        if (queued || store.board.seen.includes(id) || lb.findOnBoards(store.board, id)) return finish(no(409, 'duplicate'));
        if (!couldChange(t, who.key, claim.score, claimInputs)) {
            return finish({
                status: 200, body: {
                    ok: false, code: 'no-change', message: cfg.switches.minScore > claim.score
                        ? 'The leaderboard is taking ' + cfg.switches.minScore + '+ at the moment. Keep playing.'
                        : 'Not a new best for you on these boards, so there is nothing to change. Keep playing.'
                }
            });
        }

        const receipt = crypto.randomBytes(10).toString('hex');
        try {
            queue.add({
            id: receipt, receivedAt: now, code: data.code, runId: id, cat: t.cat, day: t.day,
            token: { mode: token.mode, day: token.day, issuedAt: token.issuedAt, seed: token.seed },
            name: who.name, link, key: who.key, devHash, ipHash, elapsedMs: fr.elapsedMs, pauses, score: claim.score,
            // the spent token, durably: board.json is flushed a moment later, the queue line now
            sig: token.sig, sigExpires: token.issuedAt + tokenLifeMs
            });
        } catch (e) {
            // the disk is full (or failing): the run was not taken, so its token is not spent either
            log('queue append failed: ' + e.message);
            store.unspendToken(token.sig);
            answered.delete(token.sig);
            counters.busy++;
            return no(503, 'busy', null, { 'retry-after': '120' });
        }
        rec.receipt = receipt;
        counters.received++;
        return finish({
            status: 202, body: {
                ok: true, status: 'received', receipt,
                message: 'Received. The referee is playing your run back now.'
            }
        });
    }

    /* -------------------------------------------------------------- /api/me */

    /**
     * What this browser's rows wear and link to. The device id is the proof,
     * as on submit; only its keyed hash is used. A read changes nothing; a
     * write ("hat" and/or "link") changes every row of the player, on the
     * boards and in the shadow list alike, so a held-back player sees exactly
     * what an accepted one sees.
     */
    async function me(req, res, ip) {
        const ipKey = addressKey(ip);
        const wait = limit.meIp.take(ipKey);
        if (wait) { counters.refused++; return fail(res, 429, 'rate', { 'retry-after': String(wait) }); }
        if (!/^application\/json(\s*;\s*charset=utf-8)?$/i.test(String(req.headers['content-type'] || '').trim())) {
            return fail(res, 415, 'bad-request', null, 'Send JSON (content-type: application/json).');
        }
        const text = await readBody(req, res);
        if (text == null) return;
        const now = Date.now();
        const ipHash = tokens.ipHash(k, ipKey, now);
        const rec = { t: new Date(now).toISOString(), ev: 'me', ip: ipHash };
        let out;
        try {
            out = meChange(text, ipHash, now, rec);
        } catch (e) {
            log('me failed: ' + (e && e.stack || e));
            out = { status: 500, body: { ok: false, code: 'error', message: MESSAGES.error } };
        }
        // writes are logged, like submissions; a plain read is not
        if (rec.write) {
            delete rec.write;
            rec.status = out.status;
            rec.outcome = out.body.code || 'ok';
            audit.write(rec);
        }
        send(res, out.status, out.body, out.headers);
    }

    function meChange(text, ipHash, now, rec) {
        const no = (status, code, message, headers) => ({ status, body: { ok: false, code, message: message || MESSAGES[code] }, headers });
        let data;
        try { data = JSON.parse(text); } catch (e) { return no(400, 'bad-request', 'Bad JSON.'); }
        if (!data || typeof data != 'object' || Array.isArray(data) || Object.keys(data).some((x) => !ME_KEYS.includes(x)) ||
            typeof data.deviceId != 'string' || !DEVICE_RE.test(data.deviceId) || (data.hat !== undefined && typeof data.hat != 'string')) {
            return no(400, 'bad-request');
        }
        const devHash = tokens.hashId(k.device, data.deviceId);
        rec.dev = devHash;
        const write = data.hat !== undefined || data.link !== undefined;
        rec.write = write;
        const dwait = limit.meDev.take(devHash);
        if (dwait) { counters.refused++; return no(429, 'rate', null, { 'retry-after': String(dwait) }); }
        const ban = store.isBanned('', devHash, ipHash);
        const boxed = cfg.strikes ? boxedUntil(strikeKeys(devHash, ipHash), now) : null;
        if ((ban && ban.kind !== 'name') || boxed) {
            rec.why = ban && ban.kind !== 'name' ? 'banned ' + ban.kind : 'penalty box';
            return no(403, 'banned', CAUGHT);
        }
        if (write && !cfg.switches.submits) return { status: 503, body: { ok: false, code: 'paused', message: cfg.switches.notice || MESSAGES.paused }, headers: { 'retry-after': '600' } };

        const key = board.playerKey(devHash);
        const rows = board.rowsOf(store.board, store.shadow, key);
        const all = rows.board.concat(rows.shadow);
        const changes = [];
        if (write) {
            if (!all.length) return no(404, 'no-rows');
            let hat, link;
            if (data.hat !== undefined) {
                hat = data.hat.trim();
                rec.hat = hat;
                const p = board.player(store.board, key);
                if (hat && !(p && p.hats.includes(hat))) return no(400, 'hat');
            }
            if (data.link !== undefined) {
                // the same rule as on submit: rebuilt from its parts, never passed through
                const ln = Links.clean(data.link);
                if (!ln.ok) return no(400, 'link', ln.message);
                link = ln.link;
                rec.link = link;
                if (link && store.isLinkBanned(link)) { rec.why = 'link ban'; return no(400, 'link', 'Please use another link.'); }
            }
            // everything checked: now change
            if (hat !== undefined && board.setWear(store.board, key, hat || null)) changes.push(hat ? 'hat' : 'hat off');
            if (link !== undefined) {
                let onBoard = 0, inShadow = 0;
                const apply = (e) => {
                    if ((e.link || '') === link) return false;
                    if (link) e.link = link; else delete e.link;
                    return true;
                };
                for (const e of rows.board) if (apply(e)) onBoard++;
                for (const e of rows.shadow) if (apply(e)) inShadow++;
                if (onBoard || inShadow) changes.push(link ? 'link' : 'link off');
                if (inShadow) store.mark('shadow');
            }
            if (changes.length) {
                store.board.rev++;
                store.board.updated = new Date(now).toISOString();
                store.mark('board');
            }
            rec.changed = changes;
        }

        // the answer: what the board has for this browser now
        const p = board.player(store.board, key);
        const latest = all.slice().sort((a, b) => String(b.at || '').localeCompare(String(a.at || '')))[0] || null;
        const hats = p ? p.hats : [];
        const wear = p ? p.wear : null;
        // the link of the newest row that carries one (a run sent without a link leaves the older rows' link in place)
        const linked = all.filter((e) => typeof e.link == 'string' && Links.safe(e.link)).sort((a, b) => String(b.at || '').localeCompare(String(a.at || '')))[0];
        const linkNow = linked ? linked.link : '';
        const name = latest && typeof latest.name == 'string' ? latest.name : null;
        const n = all.length;
        const rowsWord = n === 1 ? 'your row' : 'your ' + n + ' rows';
        let message;
        if (!write) message = n ? 'You have ' + (n === 1 ? '1 row' : n + ' rows') + ' on the board.' : MESSAGES['no-rows'];
        else if (!changes.length) message = 'Nothing to change: that is already how ' + rowsWord + (n === 1 ? ' looks.' : ' look.');
        else {
            const said = [];
            if (changes.includes('hat')) said.push((n === 1 ? 'Your row wears' : 'Your rows wear') + ' the ' + (hatsProof.NAMES[wear] || wear) + ' now.');
            if (changes.includes('hat off')) said.push((n === 1 ? 'Your row wears' : 'Your rows wear') + ' the best hat each run earned again.');
            if (changes.includes('link')) said.push('Your link is on ' + rowsWord + ' now.');
            if (changes.includes('link off')) said.push('Your link is off ' + rowsWord + ' now.');
            message = said.join(' ') + ' The board on the site updates within about 10 minutes.';
        }
        return { status: 200, body: { ok: true, rows: n, name, hats, hat: wear, link: linkNow, message } };
    }

    /* ----------------------------------------------------------- /api/count */

    /**
     * Finished games and their jumps, from any page that is open. Kept as cheap as a request can be: no
     * disk, no log line, no body in the answer. Nothing about the sender is kept but the day's ceiling for
     * the address, in memory. A page that gets a 4xx or 503 other than "rate" stops sending.
     */
    async function count(req, res, ip) {
        if (!cfg.switches.counts) return fail(res, 503, 'paused', { 'retry-after': '600' }, 'Not counting right now.');
        const ipKey = addressKey(ip);
        const wait = limit.countAll.take('all') || limit.countIp.take(ipKey);
        if (wait) return fail(res, 429, 'rate', { 'retry-after': String(wait) });
        const text = await readBody(req, res, 200);
        if (text == null) return;
        let report = null;
        try { report = cleanCount(JSON.parse(text)); } catch (e) { }
        if (!report) return fail(res, 400, 'bad-request');
        counts.add(report, ipKey, cfg.counts, cfg.limits.maxKeys, Date.now());
        res.writeHead(204, { 'cache-control': 'no-store' });
        res.end();
    }

    /* ------------------------------------------------------------ the queue */

    function pump() {
        if (pool.closed) return;
        const free = pool.free;
        if (!free || !queue.length) return;
        for (const job of queue.next(inflight, free)) {
            inflight.add(job.id);
            referee(job).catch((e) => {
                log('referee failed: ' + (e && e.stack || e));
                finishJob(job, { done: true, ok: false, code: 'error', message: MESSAGES.error });
            });
        }
    }
    pool.onIdle = pump;

    function finishJob(job, result, auditRec) {
        store.setResult(job.id, result, Date.now());
        store.mark('board');
        doneAfterFlush.push(job.id);
        if (auditRec) audit.write(Object.assign({ t: new Date().toISOString(), ev: 'refereed', receipt: job.id, runId: job.runId, dev: job.devHash, ip: job.ipHash, name: job.name }, auditRec));
    }

    const onBoardAlready = (id) => store.board.seen.includes(id) || !!lb.findOnBoards(store.board, id);

    async function referee(job) {
        const t = { cat: job.cat, day: job.day || null, lazy: lb.isBotCategory(job.cat) };
        // the board may have moved while this run waited
        if (onBoardAlready(job.runId)) {
            return finishJob(job, { done: true, ok: false, code: 'duplicate', message: MESSAGES.duplicate }, { verdict: 'duplicate' });
        }
        let result;
        try {
            result = await pool.run({ code: job.code, trace: judge.wantsTrace });
        } catch (e) {
            // the verifier service is down (restarting): not this run's fault; it waits in the queue
            if (e.code === 'down' || e.code === 'busy') { inflight.delete(job.id); return; }
            job.tries = (job.tries || 0) + 1;
            counters.busy++;
            if (job.tries < 2) { inflight.delete(job.id); return setImmediate(pump); } // once more
            return finishJob(job, { done: true, ok: false, code: 'error', message: 'The referee could not finish this run. Sorry: play another.' }, { verdict: 'error', reason: 'verification failed twice' });
        }
        const now = Date.now();
        if (result.error) {
            log('referee error: ' + result.error);
            return finishJob(job, { done: true, ok: false, code: 'error', message: MESSAGES.error }, { verdict: 'error', reason: result.error });
        }
        const v = result.verify;
        if (!v.ok) {
            counters.rejected++;
            board.remember(store.board, job.runId);
            let s = null;
            if (cfg.strikes) {
                for (const key of strikeKeys(job.devHash, job.ipHash)) {
                    const r = lb.strike(store.board, key, new Date(now));
                    if (r && (!s || r.until)) s = r;
                }
            }
            remember('d:' + job.devHash, { at: now, score: job.score, verdict: 'rejected' });
            const msg = s && s.until
                ? CAUGHT + ' (Penalty box: three replays that did not hold up within ' + lb.STRIKE_DAYS + ' days. It opens again on ' + s.until.slice(0, 16).replace('T', ' ') + ' UTC.)'
                : 'The referee played your run back and it does not hold up: ' + v.reason + '. ' +
                (s ? 'That is strike ' + s.count + ' of ' + lb.STRIKES_TO_BOX + ' (' + lb.STRIKE_DAYS + ' days). ' : '') +
                'If you got here by playing normally, that is a bug in the game: please tell us.';
            return finishJob(job, { done: true, ok: false, code: s && s.until ? 'banned' : 'rejected', message: msg }, { verdict: 'rejected', reason: v.reason });
        }
        // the bot league counts the inputs of the replay that was just played back, never a claim
        const vInputs = t.lazy ? (typeof v.inputs == 'number' ? v.inputs : lb.countPresses(sim.decode(job.code).inputs)) : undefined;
        if (!couldChange(t, job.key, v.score, vInputs)) {
            board.remember(store.board, job.runId);
            return finishJob(job, { done: true, ok: false, code: 'no-change', message: 'Verified: ' + v.score + ' points, but the boards moved on while it waited. Keep playing.' }, { verdict: 'no-change' });
        }

        const entry = {
            user: job.key, name: job.name, score: v.score, seconds: v.seconds, jumps: v.jumps, inputs: vInputs,
            at: new Date(now).toISOString(), touch: v.touchMode || undefined, id: job.runId, code: job.code,
            ip: job.ipHash, cat: t.cat, day: t.day || undefined
        };
        // the hats the referee's child proved for this run, plus Festive Bobble Hat by the course token's date
        const proven = hatsProof.withDate(result.hats, job.token.issuedAt).hats;
        if (proven.length) entry.hats = proven;
        if (job.link) entry.link = job.link; // the canonical profile link (play/js/links.js), only when there is one
        const claim = sim.decode(job.code);
        const ctx = {
            replay: { seed: claim.seed, ticks: claim.ticks, score: claim.score, touchMode: claim.touchMode, mods: claim.mods.slice(), inputs: claim.inputs.slice() },
            verified: { score: v.score, ticks: v.ticks, jumps: v.jumps, seconds: v.seconds },
            course: { mode: job.token.mode, day: job.token.day || null, issuedAt: job.token.issuedAt },
            timing: { issuedAt: job.token.issuedAt, receivedAt: job.receivedAt, elapsedMs: job.elapsedMs, runMs: Math.round(claim.ticks * 1000 / 60), queueWaitMs: now - job.receivedAt },
            pauses: job.pauses || null, // ADVISORY: reported by the page, unverifiable
            name: job.name, deviceId: job.devHash, ipHash: job.ipHash,
            history: { device: (history.get('d:' + job.devHash) || []).slice(), ip: (history.get('i:' + job.ipHash) || []).slice() },
            stats: inputStats(claim, result.reactions),
            board: { category: t.cat, day: t.day }
        };
        const j = await judge.decide(ctx);
        let verdict = j.verdict, reason = j.reason;
        const sw = cfg.switches.shadow;
        if (verdict === 'ok' && (sw === 'all' || (sw === 'except-daily' && !t.day))) { verdict = 'shadow'; reason = 'switch: shadow ' + sw; }
        const hist = { at: now, score: v.score, ticks: v.ticks, verdict, name: job.name };
        remember('d:' + job.devHash, hist);
        remember('i:' + job.ipHash, hist);

        // the judge may have taken a moment: check again, then nothing is awaited until the board is changed
        if (onBoardAlready(job.runId)) {
            return finishJob(job, { done: true, ok: false, code: 'duplicate', message: MESSAGES.duplicate }, { verdict: 'duplicate' });
        }
        let ranks;
        if (verdict === 'ok') {
            ranks = board.place(store.board, t, entry, now);
            counters.accepted++;
        } else {
            // shadow (and the judge's 'reject'): to the player this looks exactly like an accepted run
            ranks = board.ranksIfPlaced(store.board, t, entry);
            store.addShadow({ verdict, reason, score: j.score, at: entry.at, entry }, now);
            counters.shadowed++;
        }
        board.remember(store.board, job.runId);
        const placed = !!(ranks.top || ranks.daily);
        // the player's proven hats (board.players): from a run that went on a board, or into the shadow list
        // (a held-back player must see the same as an accepted one)
        if (placed || verdict !== 'ok') board.notePlayer(store.board, job.key, proven);
        finishJob(job, { done: true, ok: true, message: board.message(v, t, ranks) + (placed && proven.length ? ' ' + hatLine(job.key, proven) : ''),
            ranks: { top: ranks.top, daily: ranks.daily }, hats: placed && proven.length ? proven : undefined },
            { verdict: verdict === 'ok' ? 'accepted' : verdict, judge: judge.present ? { verdict: j.verdict, reason: j.reason, score: j.score } : undefined, reason: verdict !== j.verdict ? reason : undefined, ranks });
    }

    /** The result's hat sentence: as before, unless the player picked a hat this run did not put first. */
    function hatLine(key, proven) {
        const p = board.player(store.board, key);
        if (!p || !p.wear || p.wear === proven[0]) return hatsProof.hatLine(proven);
        const names = proven.map((h) => hatsProof.NAMES[h] || h);
        return 'This run earned the ' + names.join(', the ') + '. Your rows wear the ' + (hatsProof.NAMES[p.wear] || p.wear) + ', the hat you picked.';
    }

    function result(res, url, ip) {
        const wait = limit.resultIp.take(addressKey(ip));
        if (wait) return fail(res, 429, 'rate', { 'retry-after': String(wait) });
        const receipt = url.pathname.slice('/api/result/'.length);
        if (!RECEIPT_RE.test(receipt)) return fail(res, 400, 'bad-request');
        const r = store.results[receipt];
        if (r && r.done) {
            const body = { status: 'done', ok: !!r.ok, message: r.message };
            if (r.code) body.code = r.code;
            if (r.ranks) body.ranks = r.ranks;
            if (Array.isArray(r.hats)) body.hats = r.hats; // the proven hats the row wears, rarest first
            return send(res, 200, body);
        }
        if (queue.has(receipt)) return send(res, 200, { status: 'pending', message: 'Waiting for the referee.' });
        return send(res, 404, { status: 'unknown', message: 'No such receipt (they are kept for 48 hours).' });
    }

    /* ----------------------------------------------------------- the server */

    const API = /^\/api\/(course|submit|me|count|scores|result\/[^/]*)$/;
    const server = http.createServer((req, res) => {
        headers(res);
        // this server serves no files: only these few exact paths, and nothing
        // that looks like a path trick (~ : % \ .. //) gets as far as routing
        const raw = String(req.url || '');
        const q = raw.indexOf('?');
        const rawPath = q < 0 ? raw : raw.slice(0, q);
        if (!rawPath.startsWith('/') || /[~:%\\]|\.\.|\/\//.test(rawPath)) return fail(res, 400, 'bad-request');
        let url;
        try { url = new URL(raw, 'http://x'); } catch (e) { return fail(res, 400, 'bad-request'); }
        const p = url.pathname;
        const origin = req.headers.origin;
        const allowed = typeof origin == 'string' && cfg.allowedOrigins.includes(origin);
        if (allowed) {
            res.setHeader('access-control-allow-origin', origin);
            res.setHeader('vary', 'Origin');
        }
        const api = API.test(p);
        try {
            if (req.method === 'OPTIONS' && api) {
                if (!allowed) return fail(res, 403, 'origin');
                res.writeHead(204, {
                    'access-control-allow-methods': p === '/api/submit' || p === '/api/me' || p === '/api/count' ? 'POST' : 'GET',
                    'access-control-allow-headers': 'content-type',
                    'access-control-max-age': '600', 'cache-control': 'no-store'
                });
                return res.end();
            }
            if (p === '/health' && (req.method === 'GET' || req.method === 'HEAD')) return send(res, 200, { ok: true, engineVersion: ENGINE_VERSION });
            // a foreign page in a visitor's browser may not use this server; a missing Origin is
            // refused too when requireOrigin is on (browsers always send one on these requests)
            if (api && p !== '/api/scores' && (origin != null ? !allowed : cfg.requireOrigin)) return fail(res, 403, 'origin');
            const ip = clientIp(req, cfg);
            if (p === '/api/course') return req.method === 'GET' ? course(req, res, url, ip) : fail(res, 405, 'bad-request');
            if (p === '/api/submit') {
                if (req.method !== 'POST') return fail(res, 405, 'bad-request');
                return submit(req, res, ip).catch((e) => { log('submit failed: ' + (e && e.stack || e)); fail(res, 500, 'error'); });
            }
            if (p === '/api/me') {
                if (req.method !== 'POST') return fail(res, 405, 'bad-request');
                return me(req, res, ip).catch((e) => { log('me failed: ' + (e && e.stack || e)); fail(res, 500, 'error'); });
            }
            if (p === '/api/count') {
                if (req.method !== 'POST') return fail(res, 405, 'bad-request');
                return count(req, res, ip).catch((e) => { log('count failed: ' + (e && e.stack || e)); fail(res, 500, 'error'); });
            }
            if (p.startsWith('/api/result/')) return req.method === 'GET' ? result(res, url, ip) : fail(res, 405, 'bad-request');
            if (p === '/api/scores' && req.method === 'GET') {
                const wait = limit.scoresIp.take(addressKey(ip));
                if (wait) return fail(res, 429, 'rate', { 'retry-after': String(wait) });
                return send(res, 200, renderPublic(), { 'cache-control': 'public, max-age=60' });
            }
            return fail(res, 404, 'not-found', null, 'Nothing here.');
        } catch (e) {
            log('request failed: ' + (e && e.stack || e));
            return fail(res, 500, 'error');
        }
    });
    server.requestTimeout = 15000;
    server.headersTimeout = 8000;
    server.keepAliveTimeout = 5000;
    server.maxHeadersCount = 50;
    server.maxRequestsPerSocket = 100;
    server.on('clientError', (err, socket) => { if (socket.writable) socket.end('HTTP/1.1 400 Bad Request\r\nconnection: close\r\n\r\n'); });

    /* --------------------------------------------- live changes to the config */

    /** Re-read the config file: switches, limits, freshness, strikes, origins, jitter. The rest needs a restart. */
    function reload(why) {
        if (!opts.loadConfig) return { ok: false, text: 'no config to reload' };
        const { cfg: next, errors } = opts.loadConfig();
        if (errors.length) {
            log('config reload (' + why + ') refused, keeping the running config: ' + errors.join('; '));
            return { ok: false, text: 'config has errors, nothing changed:\n' + errors.join('\n') };
        }
        const before = JSON.stringify(cfg.switches);
        for (const key of ['switches', 'counts', 'freshness', 'strikes', 'strikeByIp', 'allowedOrigins', 'responseJitterMs', 'requireOrigin']) cfg[key] = next[key];
        if (JSON.stringify(cfg.limits) !== JSON.stringify(next.limits)) { cfg.limits = next.limits; buildLimits(cfg.limits); }
        const changed = before !== JSON.stringify(cfg.switches);
        log('config reloaded (' + why + ')' + (changed ? ': switches now ' + JSON.stringify(cfg.switches) : ''));
        return { ok: true, text: 'reloaded; switches: ' + JSON.stringify(cfg.switches) };
    }
    if (opts.configFile) {
        fs.watchFile(opts.configFile, { interval: 2000, persistent: false }, (cur, prev) => {
            if (cur.mtimeMs !== prev.mtimeMs) reload('file changed');
        });
    }

    /* ------------------------------------------------- the admin port (local) */

    const adminToken = crypto.createHmac('sha256', k.admin).update('admin-v1').digest('hex');
    const opsCtx = {
        store, counts, now: () => Date.now(),
        extra: {
            stats: () => Object.assign({}, counters, {
                queue: queue.length, oldestWaitSec: Math.round(queue.oldestAgeMs(Date.now()) / 1000), verifying: pool.busy, workers: cfg.verify.workers,
                judge: judge.present, switches: cfg.switches,
                publish: publisher.enabled ? { lastOk: publisher.lastOk, lastError: publisher.lastError, pending: publisher.pendingPush, commits: publisher.commits, failures: publisher.failures } : 'off'
            }),
            publish: () => publisher.tick(true),
            reload: () => reload('admin')
        }
    };
    const admin = cfg.adminPort ? http.createServer((req, res) => {
        headers(res);
        const auth = String(req.headers.authorization || '');
        const want = Buffer.from('Bearer ' + adminToken);
        const got = Buffer.from(auth);
        // Not for browsers: a page open in a browser on this machine could try fetch('http://127.0.0.1:...').
        // Browsers always send Origin on such requests and cannot send x-hatdash-admin without a CORS
        // preflight, which this port never answers. (The bearer token is needed as well.)
        const forBrowsers = req.headers.origin != null || req.headers['sec-fetch-mode'] != null || req.headers['x-hatdash-admin'] !== '1';
        if (req.method !== 'POST' || req.url !== '/admin' || forBrowsers || got.length !== want.length || !crypto.timingSafeEqual(got, want)) return fail(res, 403, 'origin', null, 'no');
        let body = '';
        req.on('data', (c) => { body += c; if (body.length > 10000) req.destroy(); });
        req.on('end', async () => {
            try {
                const { cmd, args } = JSON.parse(body);
                const r = await ops.run(opsCtx, String(cmd), Array.isArray(args) ? args.map(String) : []);
                if (r.ok && ['promote', 'demote', 'remove', 'ban', 'unban', 'unlink', 'whitehat', 'reload'].includes(cmd) || (r.ok && cmd === 'counts' && args && args.length)) audit.write({ t: new Date().toISOString(), ev: 'admin', cmd, args });
                send(res, 200, r);
            } catch (e) {
                send(res, 400, { ok: false, text: 'bad admin request' });
            }
        });
    }) : null;

    /* --------------------------------------------------------- housekeeping */

    const hk = setInterval(() => {
        const now = Date.now();
        store.pruneTokens(now);
        lb.pruneModeration(store.board, new Date(now));
        board.prunePlayers(store.board, store.shadow); // players with no rows left anywhere
        store.mark('board');
        counts.save();
        // the privacy page's promise: addresses seen by the count are kept in memory for a day at most
        if (counts.newDay(now)) limit.countIp.map.clear();
        for (const [sig] of answered) if (!store.tokenUsed(sig)) answered.delete(sig);
        const waitSec = queue.oldestAgeMs(now) / 1000;
        if (waitSec > 60) log('queue: ' + queue.length + ' waiting, oldest ' + Math.round(waitSec) + ' s (see the runbook in deploy/README.md)');
    }, 60000);
    hk.unref();
    const daily = setInterval(() => audit.expire(), 86400000);
    daily.unref();

    function listen() {
        return new Promise((resolve, reject) => {
            server.once('error', reject);
            server.listen(cfg.port, cfg.host, () => {
                server.off('error', reject);
                pump(); // runs that were waiting when the server last stopped
                if (!admin) return resolve();
                admin.once('error', reject);
                admin.listen(cfg.adminPort, '127.0.0.1', () => resolve());
            });
        });
    }

    let stopping = null;
    function stop() {
        if (stopping) return stopping;
        stopping = (async () => {
            clearInterval(hk);
            clearInterval(daily);
            if (opts.configFile) fs.unwatchFile(opts.configFile);
            publisher.stop();
            await new Promise((r) => {
                server.close(() => r());
                server.closeIdleConnections && server.closeIdleConnections();
                setTimeout(r, 8000).unref(); // in-flight requests get 8 seconds
            });
            if (admin) admin.close();
            await pool.close();       // runs being refereed stay in the queue for next time
            store.flush();
            counts.save();
            queue.close();
        })();
        return stopping;
    }

    return { server, admin, store, counts, queue, audit, publisher, pool, listen, stop, reload, start: () => { publisher.start(); }, adminToken, keys: k, ENGINE_VERSION };
}

/* ------------------------------------------------------------------ main */

function main() {
    const argv = process.argv.slice(2);
    // The secret is read once and taken out of process.env, so nothing this
    // process starts (git, ssh) inherits it. (/proc/<pid>/environ still shows
    // the environment the process started with: the referee therefore runs as
    // another user, see deploy/hatdash-verifier.service.)
    const SECRET = process.env.HATDASH_SECRET;
    delete process.env.HATDASH_SECRET;
    const loadConfig = () => config.load(argv, Object.assign({}, process.env, SECRET ? { HATDASH_SECRET: SECRET } : {}));
    const { cfg, errors, warnings, file } = loadConfig();
    if (argv.includes('--check-config')) {
        console.log('config file: ' + (file || '(none, defaults + environment)'));
        console.log(JSON.stringify(config.redacted(cfg), null, 2));
        console.log('engine version: ' + ENGINE_VERSION);
        for (const w of warnings) console.log('warning: ' + w);
        for (const e of errors) console.log('ERROR: ' + e);
        console.log(errors.length ? 'config has errors' : 'config ok');
        process.exit(errors.length ? 1 : 0);
    }
    for (const w of warnings) console.log('warning: ' + w);
    if (errors.length) {
        for (const e of errors) console.error('ERROR: ' + e);
        process.exit(1);
    }
    let app;
    try {
        app = createApp(cfg, { loadConfig, configFile: file });
    } catch (e) {
        console.error('ERROR: ' + e.message); // a damaged data file: fail closed
        process.exit(1);
    }
    app.listen().then(() => {
        app.start();
        console.log('Hat Dash hosted server on http://' + cfg.host + ':' + cfg.port + ' (engine ' + ENGINE_VERSION + ', data in ' + cfg.dataDir + ')' +
            (cfg.adminPort ? ', admin on 127.0.0.1:' + cfg.adminPort : ''));
    }, (e) => {
        console.error('could not listen: ' + e.message);
        process.exit(1);
    });
    const bye = (sig) => {
        console.log(sig + ': finishing requests and saving');
        app.stop().then(() => process.exit(0), () => process.exit(1));
    };
    process.on('SIGTERM', () => bye('SIGTERM'));
    process.on('SIGINT', () => bye('SIGINT'));
    if (process.platform !== 'win32') process.on('SIGHUP', () => app.reload('SIGHUP'));
    process.on('uncaughtException', (e) => {
        console.error('uncaught: ' + (e && e.stack || e));
        try { app.store.flush(); app.counts.save(); } catch (x) { }
        process.exit(1); // systemd starts it again
    });
    process.on('unhandledRejection', (e) => console.error('unhandled rejection: ' + (e && e.stack || e)));
}

module.exports = { createApp, ENGINE_VERSION };

if (require.main === module) main();
