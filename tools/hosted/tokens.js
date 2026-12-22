'use strict';
/*
 * Course tokens: the server picks the seed, signs it, and only accepts a run
 * on that seed, once, within a window that fits the run's own length.
 *
 *   token = { v: 1, seed, issuedAt, mode, day, ev, sig }
 *   sig   = base64url(HMAC-SHA256(K_course, "HDT1|seed|issuedAt|mode|day|ev"))
 *
 * mode is "random" or "daily"; day is the UTC date for daily ("" otherwise);
 * ev is Runner.ENGINE_VERSION. Nothing is stored per token when it is issued.
 *
 * The daily seed is HMAC(K_daily, "YYYY-MM-DD"): nobody can compute a day's
 * course before the server hands it out (the published scores file then
 * carries it, for ghosts and offline play).
 *
 * Keys are derived from the one secret, one per purpose, so that no value the
 * server ever shows can be replayed as something else.
 */
const crypto = require('crypto');

const MAX_SEED = 4294967295;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const SIG_RE = /^[A-Za-z0-9_-]{43}$/;

function keys(secret) {
    const k = (label) => crypto.createHmac('sha256', secret).update('hat-dash/' + label).digest();
    return { course: k('course-token'), daily: k('daily-seed'), device: k('device-id'), ip: k('ip-address'), admin: k('admin') };
}

const utcDay = (ms) => new Date(ms).toISOString().slice(0, 10);

function canonical(t) {
    return ['HDT1', t.seed, t.issuedAt, t.mode, t.day, t.ev].join('|');
}

function sign(k, t) {
    return crypto.createHmac('sha256', k.course).update(canonical(t)).digest('base64url');
}

function dailySeed(k, day) {
    return crypto.createHmac('sha256', k.daily).update(day).digest().readUInt32BE(0);
}

/** A new course. mode: "random" | "daily". */
function issue(k, mode, engineVersion, now) {
    const t = { v: 1, seed: 0, issuedAt: now, mode, day: '', ev: engineVersion };
    if (mode === 'daily') {
        t.day = utcDay(now);
        t.seed = dailySeed(k, t.day);
    } else {
        t.seed = crypto.randomBytes(4).readUInt32BE(0);
    }
    t.sig = sign(k, t);
    return t;
}

/** Shape and signature. Returns the cleaned token or null. Constant-time on the signature. */
function check(k, t, engineVersion, now) {
    if (!t || typeof t != 'object' || Array.isArray(t)) return { ok: false, code: 'bad-token' };
    const keysOk = Object.keys(t).every((x) => ['v', 'seed', 'issuedAt', 'mode', 'day', 'ev', 'sig'].includes(x));
    if (!keysOk || t.v !== 1 || !Number.isInteger(t.seed) || t.seed < 0 || t.seed > MAX_SEED ||
        !Number.isSafeInteger(t.issuedAt) || t.issuedAt <= 0 || (t.mode !== 'random' && t.mode !== 'daily') ||
        typeof t.day != 'string' || (t.mode === 'daily' ? !DAY_RE.test(t.day) : t.day !== '') ||
        !Number.isInteger(t.ev) || typeof t.sig != 'string' || !SIG_RE.test(t.sig)) {
        return { ok: false, code: 'bad-token' };
    }
    const want = Buffer.from(sign(k, t));
    const got = Buffer.from(t.sig);
    if (want.length !== got.length || !crypto.timingSafeEqual(want, got)) return { ok: false, code: 'bad-token' };
    // signed by us, so these can only fail if the server changed under the token
    if (t.ev !== engineVersion) return { ok: false, code: 'update' };
    if (t.issuedAt > now + 5000) return { ok: false, code: 'bad-token' };
    if (t.mode === 'daily' && (t.day !== utcDay(t.issuedAt) || t.seed !== dailySeed(k, t.day))) return { ok: false, code: 'bad-token' };
    return { ok: true, token: { v: 1, seed: t.seed, issuedAt: t.issuedAt, mode: t.mode, day: t.day, ev: t.ev, sig: t.sig } };
}

/**
 * The freshness rule. A run of `ticks` (60 per second) on a course issued at
 * issuedAt must arrive
 *
 *   no sooner than  run - earlyTolerance * run - earlySlack
 *   no later than   run + grace + pause
 *
 * where run = ticks / 60 seconds. Returns { ok, code, elapsedMs, minMs, maxMs }.
 */
function fresh(f, issuedAt, ticks, receivedAt, relaxLowerBound) {
    const runMs = ticks * 1000 / 60;
    const elapsedMs = receivedAt - issuedAt;
    const minMs = relaxLowerBound ? 0 : Math.max(0, runMs * (1 - f.earlyTolerance) - f.earlySlackSec * 1000);
    const maxMs = runMs + (f.graceSec + f.pauseSec) * 1000;
    if (elapsedMs < minMs) return { ok: false, code: 'too-early', elapsedMs, minMs, maxMs };
    if (elapsedMs > maxMs) return { ok: false, code: 'token-expired', elapsedMs, minMs, maxMs };
    return { ok: true, elapsedMs, minMs, maxMs };
}

/** How long a token can possibly stay useful: the longest run plus grace and pause. */
function lifetimeMs(f, maxTicks) {
    return maxTicks * 1000 / 60 + (f.graceSec + f.pauseSec) * 1000;
}

/** A short keyed hash (16 hex) of a device id or an address: stable while the secret is. */
function hashId(key, s) {
    return crypto.createHmac('sha256', key).update(String(s)).digest('hex').slice(0, 16);
}

/**
 * An address's hash for today. The key changes every UTC day (HMAC of the
 * secret's address key and the date), so hashes cannot be linked across days,
 * and a file of them says nothing without the secret. With the secret, IPv4
 * hashes can be reversed by trying all 2^32 addresses: guard it.
 */
function ipHash(k, addressKey, now) {
    const dayKey = crypto.createHmac('sha256', k.ip).update(utcDay(now)).digest();
    return hashId(dayKey, addressKey);
}

module.exports = { keys, issue, check, fresh, dailySeed, lifetimeMs, hashId, ipHash, canonical, sign, utcDay };
