'use strict';
/*
 * Hat Dash hosted server - what is kept on disk, in <dataDir>:
 *
 *   board.json      the boards, with private fields (device and address hashes),
 *                   strikes, penalty box, recently seen runs, spent tokens, and
 *                   "players": per player key, the hats proven in their runs and
 *                   the hat they picked (board.js; missing in an older file = empty)
 *   shadow.json     runs the private judge held back: accepted-looking, unpublished
 *   banned.json     [{ kind: "name" | "device" | "ip" | "link", value, reason, since }]
 *   results.json    what each receipt came to (48 hours), for GET /api/result/<receipt>
 *   queue.jsonl     runs waiting for the referee (queue.js)
 *   blocklist.txt   extra words for names (optional, one per line)
 *   audit/audit.jsonl (+ .1 .2 ...)  every submission and its verdict, size-rotated
 *
 * Every write is atomic: a temporary file is written and synced, the current
 * file is kept as <name>.bak, and the temporary file is renamed over it, so
 * a crash never leaves a half-written file. FAIL CLOSED: if a file exists but
 * does not parse, the server refuses to start rather than carry on with an
 * empty board (the message says which file; the .bak copy is the previous
 * version, to be put back by hand after a look). Left-over temporary files
 * are removed at start. Writes are batched (cfg.flushMs) and flushed on
 * shutdown; onFlushed() runs after each flush.
 */
const fs = require('fs');
const path = require('path');
const lb = require('../leaderboard.js');
const { loadPlayers, mergeTouchBoards } = require('./board.js');

function atomicWrite(file, text, keepBackup) {
    const tmp = file + '.tmp-' + process.pid + '-' + Date.now();
    const fd = fs.openSync(tmp, 'w', 0o600);
    try {
        fs.writeSync(fd, text);
        fs.fsyncSync(fd);
    } finally {
        fs.closeSync(fd);
    }
    if (keepBackup !== false) { try { fs.copyFileSync(file, file + '.bak'); } catch (e) { /* first write */ } }
    fs.renameSync(tmp, file);
}

/** Parse file; null if it does not exist; throws if it exists and does not parse (fail closed). */
function readJson(file) {
    let text;
    try { text = fs.readFileSync(file, 'utf8'); } catch (e) {
        if (e.code === 'ENOENT') {
            if (fs.existsSync(file + '.bak')) throw new Error(path.basename(file) + ' is missing but its .bak is there: refusing to start. Look at it, then copy the .bak back (or delete it to start empty).');
            return null;
        }
        throw e;
    }
    try {
        return JSON.parse(text);
    } catch (e) {
        throw new Error(path.basename(file) + ' does not parse (' + e.message + '): refusing to start rather than lose it. ' +
            'Keep a copy, look at it, and if it is beyond repair copy ' + path.basename(file) + '.bak over it.');
    }
}

const isMap = (x) => !!x && typeof x == 'object' && !Array.isArray(x);

class Store {
    constructor(cfg, log) {
        this.cfg = cfg;
        this.log = log || (() => { });
        this.dir = cfg.dataDir;
        this.dirty = new Set();
        this.timer = null;
    }

    open() {
        fs.mkdirSync(this.dir, { recursive: true, mode: 0o700 });
        fs.mkdirSync(path.join(this.dir, 'audit'), { recursive: true, mode: 0o700 });
        for (const f of fs.readdirSync(this.dir)) {
            if (/\.tmp-\d+-\d+$/.test(f)) {
                try { fs.unlinkSync(path.join(this.dir, f)); this.log('removed a half-written ' + f); } catch (e) { }
            }
        }
        const b = readJson(this.file('board')) || {};
        this.board = lb.normalize(b);
        this.board.rev = Number(b.rev) || 0;                       // bumps whenever the public board changes
        this.board.usedTokens = isMap(b.usedTokens) ? b.usedTokens : {}; // sig -> expiry ms
        this.board.players = loadPlayers(b.players);                // player key -> { hats, wear }
        // one board for keyboards and touch screens: lists stored apart before that are merged, once
        const merged = mergeTouchBoards(this.board);
        if (merged) { this.log('merged ' + merged + ' touch-screen board list(s) into their keyboard boards'); this.mark('board'); }
        const s = readJson(this.file('shadow'));
        this.shadow = Array.isArray(s) ? s : [];
        const rs = readJson(this.file('results'));
        this.results = isMap(rs) ? rs : {};               // receipt -> { at, done, ok, code, message, ranks }
        const bn = readJson(this.file('banned'));
        this.banned = Array.isArray(bn) ? bn.filter((x) => x && typeof x.kind == 'string' && typeof x.value == 'string') : [];
        if (!fs.existsSync(this.file('banned'))) this.mark('banned');
        return this;
    }

    file(name) { return path.join(this.dir, name + '.json'); }

    mark(name) {
        this.dirty.add(name);
        if (!this.timer) this.timer = setTimeout(() => this.flush(), this.cfg.flushMs);
    }

    flush() {
        clearTimeout(this.timer);
        this.timer = null;
        for (const name of Array.from(this.dirty)) {
            this.dirty.delete(name);
            const value = name === 'board' ? this.board : name === 'shadow' ? this.shadow : name === 'results' ? this.results : this.banned;
            try {
                atomicWrite(this.file(name), JSON.stringify(value) + '\n');
            } catch (e) {
                this.log('could not write ' + name + '.json: ' + e.message);
                this.dirty.add(name);
            }
        }
        if (this.onFlushed && !this.dirty.size) this.onFlushed();
        else if (this.dirty.size && !this.timer) this.timer = setTimeout(() => this.flush(), this.cfg.flushMs * 5);
    }

    /* ------------------------------------------------------------- results */

    setResult(receipt, r, now) {
        this.results[receipt] = Object.assign({ at: now }, r);
        const keys = Object.keys(this.results);
        if (keys.length > 20000 || Math.random() < 0.01) {
            const cutoff = now - 48 * 3600000;
            for (const k of keys) if (!(this.results[k].at > cutoff)) delete this.results[k];
            const left = Object.keys(this.results);
            for (const k of left.slice(0, Math.max(0, left.length - 20000))) delete this.results[k];
        }
        this.mark('results');
    }

    /* ---------------------------------------------------------- spent tokens */

    tokenUsed(sig) { return Object.prototype.hasOwnProperty.call(this.board.usedTokens, sig); }

    /** false if the table is full (then the caller refuses, rather than forget a spent token). */
    spendToken(sig, expires, now) {
        const t = this.board.usedTokens;
        if (Object.keys(t).length >= this.cfg.usedTokensMax) this.pruneTokens(now);
        if (Object.keys(t).length >= this.cfg.usedTokensMax) return false;
        t[sig] = expires;
        this.mark('board');
        return true;
    }

    unspendToken(sig) {
        delete this.board.usedTokens[sig];
        this.mark('board');
    }

    pruneTokens(now) {
        const t = this.board.usedTokens;
        let n = 0;
        for (const k of Object.keys(t)) if (!(t[k] > now)) { delete t[k]; n++; }
        if (n) this.mark('board');
    }

    /* ---------------------------------------------------------------- bans */

    isBanned(name, deviceHash, ipHash) {
        const lname = String(name || '').toLowerCase();
        return this.banned.find((b) => (b.kind === 'name' && b.value.toLowerCase() === lname) ||
            (b.kind === 'device' && b.value === deviceHash) || (b.kind === 'ip' && b.value === ipHash)) || null;
    }

    /** link: a canonical profile link (play/js/links.js). Compared without case, like names. */
    isLinkBanned(link) {
        const l = String(link || '').toLowerCase();
        return !!l && this.banned.some((b) => b.kind === 'link' && b.value.toLowerCase() === l);
    }

    /* -------------------------------------------------------------- shadow */

    addShadow(item, now) {
        this.shadow.push(item);
        const cutoff = now - this.cfg.shadowDays * 86400000;
        this.shadow = this.shadow.filter((x) => Date.parse(x.at) > cutoff).slice(-this.cfg.shadowMax);
        this.mark('shadow');
    }
}

/* ------------------------------------------------------------------ audit */

class Audit {
    constructor(cfg, log) {
        this.cfg = cfg.audit;
        this.dir = path.join(cfg.dataDir, 'audit');
        this.file = path.join(this.dir, 'audit.jsonl');
        this.log = log || (() => { });
        this.size = 0;
    }
    open() {
        fs.mkdirSync(this.dir, { recursive: true, mode: 0o700 });
        try { this.size = fs.statSync(this.file).size; } catch (e) { this.size = 0; }
        this.expire();
        return this;
    }
    rotate() {
        for (let i = this.cfg.files - 1; i >= 1; i--) {
            const from = i === 1 ? this.file : this.file.replace(/\.jsonl$/, '.' + (i - 1) + '.jsonl');
            const to = this.file.replace(/\.jsonl$/, '.' + i + '.jsonl');
            try { fs.renameSync(from, to); } catch (e) { }
        }
        try { fs.unlinkSync(this.file); } catch (e) { } // files = 1: just start again
        this.size = 0;
    }
    /** Rotated files older than retentionDays are deleted (checked at start and once a day). */
    expire() {
        const cutoff = Date.now() - this.cfg.retentionDays * 86400000;
        for (const f of fs.readdirSync(this.dir)) {
            if (!/^audit\.\d+\.jsonl$/.test(f)) continue;
            try {
                const p = path.join(this.dir, f);
                if (fs.statSync(p).mtimeMs < cutoff) fs.unlinkSync(p);
            } catch (e) { }
        }
    }
    write(rec) {
        const line = JSON.stringify(rec) + '\n';
        try {
            if (this.size + line.length > this.cfg.maxBytes) this.rotate();
            fs.appendFileSync(this.file, line, { mode: 0o600 });
            this.size += Buffer.byteLength(line);
        } catch (e) {
            this.log('audit log write failed: ' + e.message);
        }
    }
}

module.exports = { Store, Audit, atomicWrite, readJson };
