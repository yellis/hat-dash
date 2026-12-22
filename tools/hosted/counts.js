'use strict';
/*
 * Hat Dash hosted server - how many games were finished and how many jumps
 * were made, over all time and today (the UTC day).
 *
 * For fun, not audited: pages report their own numbers and nobody plays them
 * back. What keeps them roughly honest: a report cannot hold more jumps than
 * its games had time for, and one address can add only so much a day
 * (cfg.counts). The rate limits are in server.js. Nothing here is read by the
 * board, the referee or the judge, and nothing here reads them.
 *
 * Kept in <dataDir>/counts.json, apart from the board:
 *
 *   { since: "2026-12-22", games, jumps, days: { "2026-12-22": { games, jumps } } }
 *
 * No address, device or name is ever in it. The per-address ceilings are kept
 * in memory only and forgotten when the UTC day changes or the server restarts.
 * A report costs a few additions; the file is written once a minute (save(),
 * from the server's housekeeping) and at shutdown, so a crash loses at most a
 * minute. Unlike the board this fails OPEN: a damaged file is set aside and the
 * last good copy (.bak), or zero, is used. A fun number never stops the server.
 *
 * Published as counts.json next to scores.json (publisher.js); pages read that
 * file (site/counts.js) and only send while it says "on": true.
 */
const fs = require('fs');
const path = require('path');
const { atomicWrite } = require('./store.js');

const KEYS = ['games', 'jumps', 'seconds'];
const MAX_GAMES = 50;           // finished games in one report (a page sends about every 20 seconds)
const MAX_GAME_SEC = 3600;      // the referee's limit too: an hour
const JUMPS_PER_SEC = 15;       // the engine's own limit: up and straight down again takes 4 ticks of 1/60 s
const KEEP_DAYS = 400;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

const utcDay = (now) => new Date(now).toISOString().slice(0, 10);
const whole = (v) => Number.isSafeInteger(v) && v >= 0;
const isMap = (x) => !!x && typeof x == 'object' && !Array.isArray(x);

/** A report as sent -> { games, jumps, seconds }, the jumps capped by the time played; null if it makes no sense. */
function clean(data) {
    if (!isMap(data) || Object.keys(data).some((k) => !KEYS.includes(k)) || !KEYS.every((k) => whole(data[k]))) return null;
    if (data.games < 1 || data.games > MAX_GAMES || data.seconds > data.games * MAX_GAME_SEC) return null;
    return { games: data.games, jumps: Math.min(data.jumps, data.seconds * JUMPS_PER_SEC), seconds: data.seconds };
}

/** The file's contents, checked; null if they are not a counts file. */
function parse(text) {
    let d;
    try { d = JSON.parse(text); } catch (e) { return null; }
    if (!isMap(d) || !DAY_RE.test(d.since) || !whole(d.games) || !whole(d.jumps) || !isMap(d.days)) return null;
    const days = {};
    for (const day of Object.keys(d.days).sort()) {
        const x = d.days[day];
        if (DAY_RE.test(day) && isMap(x) && whole(x.games) && whole(x.jumps)) days[day] = { games: x.games, jumps: x.jumps };
    }
    return { since: d.since, games: d.games, jumps: d.jumps, days };
}

class Counts {
    constructor(dir, log) {
        this.file = path.join(dir, 'counts.json');
        this.log = log || (() => { });
        this.dirty = false;
        this.perAddress = new Map();    // address -> { games, jumps } today; memory only
        this.perAddressDay = '';
    }

    open(now) {
        this.data = null;
        for (const f of [this.file, this.file + '.bak']) {
            let text;
            try { text = fs.readFileSync(f, 'utf8'); } catch (e) { continue; }
            this.data = parse(text);
            if (this.data) break;
            this.log(path.basename(f) + ' does not parse: set aside as ' + path.basename(f) + '.damaged');
            try { fs.renameSync(f, f + '.damaged'); } catch (e) { }
        }
        if (!this.data) {
            this.data = { since: utcDay(now), games: 0, jumps: 0, days: {} };
            this.dirty = true;
            this.save();
        }
        return this;
    }

    today(now) {
        const day = utcDay(now);
        const days = this.data.days;
        if (!Object.prototype.hasOwnProperty.call(days, day)) {
            days[day] = { games: 0, jumps: 0 };
            for (const old of Object.keys(days).sort().slice(0, -KEEP_DAYS)) delete days[old];
        }
        return days[day];
    }

    /** Once per UTC day, true: yesterday's addresses are forgotten. Called every minute by the housekeeping. */
    newDay(now) {
        const day = utcDay(now);
        if (day === this.tidied) return false;
        this.tidied = day;
        if (day !== this.perAddressDay) this.perAddress.clear();
        return true;
    }

    /**
     * Add a report from clean(). ceiling: cfg.counts; what goes over it is dropped, quietly.
     * Returns what was added.
     */
    add(report, address, ceiling, maxAddresses, now) {
        if (utcDay(now) !== this.perAddressDay) { this.perAddress.clear(); this.perAddressDay = utcDay(now); }
        let a = this.perAddress.get(address);
        if (!a) {
            // full: the oldest address is forgotten (it starts a fresh day). The overall rate limit still holds.
            if (this.perAddress.size >= maxAddresses) this.perAddress.delete(this.perAddress.keys().next().value);
            this.perAddress.set(address, a = { games: 0, jumps: 0 });
        }
        const games = Math.max(0, Math.min(report.games, ceiling.gamesPerAddressDay - a.games));
        const jumps = games ? Math.max(0, Math.min(report.jumps, ceiling.jumpsPerAddressDay - a.jumps)) : 0;
        if (games) {
            const t = this.today(now);
            a.games += games; a.jumps += jumps;
            t.games += games; t.jumps += jumps;
            this.data.games += games; this.data.jumps += jumps;
            this.dirty = true;
        }
        return { games, jumps };
    }

    /** By hand (server-admin.js counts set): the totals, or today's share (the totals move by the difference). */
    set(which, games, jumps, now) {
        const d = this.data;
        if (which === 'today') {
            const t = this.today(now);
            d.games = Math.max(games, d.games + games - t.games);
            d.jumps = Math.max(jumps, d.jumps + jumps - t.jumps);
            t.games = games; t.jumps = jumps;
        } else {
            d.games = games; d.jumps = jumps;
        }
        this.dirty = true;
        this.save();
    }

    /** What counts.json on the board's site says. */
    view(now, on) {
        const day = utcDay(now);
        const t = this.data.days[day] || { games: 0, jumps: 0 };
        return {
            on: on !== false,
            since: this.data.since,
            total: { games: this.data.games, jumps: this.data.jumps },
            day,
            today: { games: t.games, jumps: t.jumps }
        };
    }

    save() {
        if (!this.dirty) return;
        try {
            atomicWrite(this.file, JSON.stringify(this.data) + '\n');
            this.dirty = false;
        } catch (e) {
            this.log('could not write counts.json: ' + e.message);
        }
    }
}

module.exports = { Counts, clean, MAX_GAMES, JUMPS_PER_SEC };
