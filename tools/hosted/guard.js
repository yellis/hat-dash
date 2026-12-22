'use strict';
/*
 * Hat Dash hosted server - the small defences: token buckets, who is asking,
 * and display names.
 */
const fs = require('fs');
const net = require('net');

/* ------------------------------------------------------------- rate limits */

/**
 * Token buckets in a bounded Map. take(key) -> 0 if allowed, else the number
 * of seconds until it would be. When the map is full the oldest key is
 * forgotten (it gets a fresh bucket: the global limiter still holds).
 */
class Limiter {
    constructor(spec, maxKeys) {
        this.burst = spec.burst;
        this.perMs = spec.perMin / 60000;
        this.maxKeys = maxKeys || 50000;
        this.map = new Map();
    }
    take(key, now) {
        if (now == null) now = Date.now();
        let b = this.map.get(key);
        if (b) {
            this.map.delete(key); // re-insert: most recently used last
            b.tokens = Math.min(this.burst, b.tokens + (now - b.at) * this.perMs);
            b.at = now;
        } else {
            b = { tokens: this.burst, at: now };
            if (this.map.size >= this.maxKeys) this.map.delete(this.map.keys().next().value);
        }
        this.map.set(key, b);
        if (b.tokens >= 1) {
            b.tokens -= 1;
            return 0;
        }
        return Math.max(1, Math.ceil((1 - b.tokens) / this.perMs / 1000));
    }
    /** Give back a token (a request that was refused for another reason). */
    refund(key) {
        const b = this.map.get(key);
        if (b) b.tokens = Math.min(this.burst, b.tokens + 1);
    }
}

/* ----------------------------------------------------------- the address */

function bare(ip) {
    ip = String(ip || '');
    return ip.startsWith('::ffff:') && net.isIPv4(ip.slice(7)) ? ip.slice(7) : ip;
}

/** IPv6 addresses are taken per /64 (one subscriber usually gets a whole /64). */
function addressKey(ip) {
    ip = bare(ip);
    if (net.isIPv4(ip)) return ip;
    if (!net.isIPv6(ip)) return 'unknown';
    let [head, tail] = ip.split('::');
    head = head ? head.split(':') : [];
    tail = tail != null ? (tail ? tail.split(':') : []) : null;
    if (tail && tail.length && net.isIPv4(tail[tail.length - 1])) tail.splice(-1, 1, '0', '0'); // embedded v4: below /64 anyway
    const groups = tail == null ? head : head.concat(new Array(8 - head.length - tail.length).fill('0'), tail);
    return groups.slice(0, 4).map((g) => parseInt(g || '0', 16).toString(16)).join(':') + '::/64';
}

/**
 * The client's address. Proxy headers are believed only when the config says
 * so AND the connection comes from a trusted proxy (Caddy on this box), so
 * nobody can pick their own address by sending a header.
 */
function clientIp(req, cfg) {
    const peer = bare(req.socket.remoteAddress);
    if (!cfg.trustProxy || !cfg.trustedProxies.map(bare).includes(peer)) return peer;
    const name = cfg.trustProxy === 'cloudflare' ? 'cf-connecting-ip' : 'x-real-ip';
    const v = req.headers[name];
    const ip = typeof v == 'string' ? bare(v.trim()) : '';
    return net.isIP(ip) ? ip : peer;
}

/* ----------------------------------------------------------------- names */

// A small built-in list. More words: one per line in <dataDir>/blocklist.txt
// (read at start and every 5 minutes). Matching is on a "skeleton" of the
// name: lower case, look-alike digits folded (0->o, 1->i, 3->e, 4->a, 5->s,
// 7->t, @->a, $->s), everything else that is not a letter dropped, so
// "F.u_C k" is "fuck". Substring matches, so short words in the file can hit
// innocent names: prefer longer entries.
const BUILT_IN = [
    'fuck', 'shit', 'cunt', 'bitch', 'whore', 'nazi', 'hitler', 'porn',
    'faggot', 'retard', 'killyourself',
    // nobody gets to look official
    'admin', 'moderator', 'hatdashteam', 'official', 'stackexchange', 'stackoverflow'
];
const FOLD = { '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't', '@': 'a', '$': 's', '!': 'i', '|': 'i' };

function skeleton(s) {
    return String(s).toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '')
        .replace(/[013457@$!|]/g, (c) => FOLD[c]).replace(/[^a-z]/g, '');
}

class Names {
    constructor(file) {
        this.file = file;
        this.extra = [];
        this.loadedAt = 0;
    }
    reload() {
        this.loadedAt = Date.now();
        try {
            this.extra = fs.readFileSync(this.file, 'utf8').split(/\r?\n/)
                .map((l) => skeleton(l.replace(/#.*/, ''))).filter((w) => w.length >= 3).slice(0, 10000);
        } catch (e) {
            this.extra = [];
        }
    }
    /**
     * Display name -> { ok, name } or { ok: false, message }. 2 to 20
     * characters: letters and digits of any script, space, . _ - '. No
     * control, format (bidi) or combining tricks, no blocked words.
     */
    clean(raw) {
        if (Date.now() - this.loadedAt > 5 * 60000) this.reload();
        if (typeof raw != 'string') return { ok: false, message: 'Need a name.' };
        let name = raw.normalize('NFKC').replace(/\s+/g, ' ').trim();
        if (/[\p{C}\p{M}]/u.test(name)) return { ok: false, message: 'Letters, digits, spaces and . _ - \' only, please.' };
        if (!/^[\p{L}\p{N} ._'-]+$/u.test(name)) return { ok: false, message: 'Letters, digits, spaces and . _ - \' only, please.' };
        const len = [...name].length;
        if (len < 2 || len > 20) return { ok: false, message: 'Names are 2 to 20 characters.' };
        if (!/[\p{L}\p{N}]/u.test(name)) return { ok: false, message: 'Need a name.' };
        const sk = skeleton(name);
        if (BUILT_IN.concat(this.extra).some((w) => sk.includes(w))) return { ok: false, message: 'Please pick another name.' };
        return { ok: true, name };
    }
}

module.exports = { Limiter, clientIp, addressKey, Names, skeleton };
