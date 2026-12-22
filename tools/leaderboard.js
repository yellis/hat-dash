#!/usr/bin/env node
/*
 * Hat Dash - the leaderboard, kept as a JSON file in this repository.
 *
 * There is no server and no database. A player opens a GitHub issue titled
 * "Score: ..." whose body contains a replay code. Every 10 minutes a scheduled
 * GitHub Action runs
 *
 *     node tools/leaderboard.js batch
 *
 * which picks up the open "Score:" issues (oldest first, a few per player, a
 * cap per run), re-runs each replay (tools/verify.js), updates
 * leaderboard/scores.json once, commits and pushes it once (only if it
 * changed), and then comments on and closes each issue it dealt with. GitHub
 * Pages serves scores.json to the game. See docs/LEADERBOARD.md.
 *
 * Order matters if something dies half way: the commit is pushed BEFORE any
 * issue is closed. So a crash can at worst leave an issue open whose run is
 * already counted; the next run sees it as a duplicate and closes it, and
 * nothing is counted twice. Issues that were not counted are simply refereed
 * again next time.
 *
 * Untrusted text (issue titles and bodies) never reaches a shell: everything
 * goes through execFile argument arrays and stdin, and nothing from a title
 * or body is ever echoed back in a comment.
 *
 * Moderation: a replay that does not hold up is a strike (30 days); three
 * strikes mean 7 days in the penalty box; leaderboard/banned.json is the
 * maintainers' permanent list; white hats never get strikes. All of it lives
 * in scores.json / banned.json and in processBatch(), which does no I/O.
 *
 * Also:
 *   node tools/leaderboard.js add <user> "<code>"   one score, local testing
 *   node tools/leaderboard.js submit                one score from ISSUE_USER /
 *                                                   ISSUE_BODY / ISSUE_NUMBER
 *   node tools/leaderboard.js batch --dry-run       list, referee and print, but
 *                                                   write, commit and close nothing
 * tools/server.js uses submit() for its room-sized leaderboard.
 *
 * Tuning without a code change (repository variables, passed in as env):
 *   LEADERBOARD=off            the workflow does not run at all
 *   LEADERBOARD_MAX_ISSUES     issues dealt with per run (default 40)
 *   LEADERBOARD_PER_USER       scores refereed per player per run (default 3)
 *   LEADERBOARD_STRIKES=off    replays that do not hold up are still refused,
 *                              but nobody collects strikes (a suspected bug)
 *
 * In the workflow the two halves run in separate jobs: `referee` (this file,
 * which executes the engine and the mods, with no token) and `apply`
 * (tools/leaderboard-apply.js, which commits and comments, and never runs
 * game code). See .github/workflows/leaderboard.yml.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFile } = require('child_process');
const { verify, countPresses, BOT_RETIRE_TICKS } = require('./verify.js');
const { proveHats, hatLine } = require('./hats-proof.js');
const sim = require('../play/js/sim.js');

const ROOT = path.join(__dirname, '..');
const FILE = path.join(ROOT, 'leaderboard', 'scores.json');
const LIMITS = { top: 50, daily: 25 }; // entries per board; also written into scores.json for the game
const DAILY_DAYS = 45;       // days of daily boards kept
const SHOWN = 10;            // the game shows the top 10; only those keep their replay code ("race" links)
const MAX_KEPT_CODE = 16000; // longer codes (runs of roughly 18+ minutes) are refereed but not published
const CODE_BUDGET = 400000;  // characters of replay code in scores.json at most, best ranks first
const PODIUM = 3;            // entries kept on a daily board once its day is over
const SEEN_MAX = 5000;       // recently refereed runs remembered for duplicate detection
const MAX_TICKS = 60 * 60 * 60; // one hour. Go outside.
const MAX_MODS = 3;          // gameplay mods per run: keeps the number of boards bounded (42 with today's mods)
const MAX_BODY = 100000;     // characters of an issue body that are looked at
const TITLE_PREFIX = 'Score:';
const BANNED_FILE = path.join(ROOT, 'leaderboard', 'banned.json');
const DAY_MS = 86400000;
const STRIKE_DAYS = 30;      // a failed replay is a strike for this long
const STRIKES_TO_BOX = 3;    // this many strikes within STRIKE_DAYS ...
const BOX_DAYS = 7;          // ... and you sit in the penalty box for this long
const STRIKE_USERS_MAX = 500;  // logins tracked in "strikes" / "penaltyBox" at most
const RICKROLL = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ';
// Finds a replay code in an issue body. Deliberately loose: sim.decode()
// judges it. (A strict pattern with a cap on the inputs once cut long codes
// short, and the honest player got a strike for the truncated replay.)
const CODE_RE = /HD1:[0-9a-z]*:[0-9]*:[0-9]*:[0-9]*:[a-z0-9,-]*:[0-9JjDdFS]*/;
const CODE_CHARS = /[0-9a-zA-Z:,-]/;

function hashString(s) { // FNV-1a, same as play/js/hatdash.js
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) {
        h ^= s.charCodeAt(i);
        h = Math.imul(h, 16777619);
    }
    return h >>> 0;
}
const dailySeed = (day) => hashString('hat-dash-daily-' + day);
const utcDay = (d) => d.toISOString().slice(0, 10);

/*
 * Maps keyed by logins, categories and days have no prototype: a login such
 * as "constructor" must not find Object.prototype.constructor in "strikes".
 * (JSON.stringify writes them like any object.)
 */
const dict = (o) => Object.assign(Object.create(null), o || {});
const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

function empty() {
    return { updated: null, limits: Object.assign({}, LIMITS), top: dict(), daily: dict(), whiteHats: [], seen: [], strikes: dict(), penaltyBox: dict() };
}

const isMap = (x) => !!x && typeof x == 'object' && !Array.isArray(x);

/** The board category: the gameplay mods, and touch-screen runs (no low pennants) on boards of their own. */
const TOUCH_SUFFIX = '@touch';
function category(replay) {
    return (replay.mods.join('+') || 'classic') + (replay.touchMode ? TOUCH_SUFFIX : '');
}

/*
 * The bot league, "The Lazy League": every category with the autopilot in it.
 * A good bot never dies and the autopilot retires after ten minutes, so on
 * score every decent bot ties. Instead: everybody's bot runs the same course
 * (the daily seed of that UTC day), has to last the full ten minutes
 * (BOT_RETIRE_TICKS), and the fewest inputs wins (key presses, J and D, counted
 * from the verified replay; releases do not count), ties to whoever handed it
 * in first. A run that is not on a daily course, or ends before ten minutes,
 * does not place. Board entries there carry "inputs" (a number); everywhere
 * else boards rank by score as they always did.
 */
const BOT_MOD = 'autopilot';
function isBotCategory(cat) {
    return String(cat || '').replace(/@touch$/, '').split('+').includes(BOT_MOD);
}
/** Why a bot-league run cannot place (a message), or null. day: the daily course it ran, or null. */
function lazyProblem(day, ticks) {
    if (!day) {
        return 'The bot league (The Lazy League) only takes runs on the daily course: everybody\'s bot runs the same one. ' +
            'Open Daily with the autopilot on, or make your bot play the daily seed.';
    }
    if (!(ticks >= BOT_RETIRE_TICKS)) {
        return 'In the bot league (The Lazy League) a run has to last the full ten minutes (' + BOT_RETIRE_TICKS +
            ' ticks) to place; this one ended at tick ' + ticks + '.';
    }
    return null;
}

/** Accepts any older shape of the file (no "limits", "strikes" or "penaltyBox", missing keys). */
function normalize(data) {
    const d = isMap(data) ? data : {};
    return {
        updated: d.updated || null,
        limits: Object.assign({}, LIMITS),
        top: dict(isMap(d.top) ? d.top : {}),
        daily: dict(isMap(d.daily) ? Object.keys(d.daily).reduce((m, k) => (m[k] = dict(isMap(d.daily[k]) ? d.daily[k] : {}), m), {}) : {}),
        whiteHats: Array.isArray(d.whiteHats) ? d.whiteHats : [],
        seen: Array.isArray(d.seen) ? d.seen : [],
        strikes: dict(isMap(d.strikes) ? d.strikes : {}),       // login (lower case) -> [ISO time of each failed replay]
        penaltyBox: dict(isMap(d.penaltyBox) ? d.penaltyBox : {}) // login (lower case) -> ISO time the box opens again
    };
}

/**
 * Fails closed: no file is an empty board, but a file that does not parse
 * (a bad hand edit, a conflict marker, a half-written file) stops everything,
 * instead of being saved over with empty boards.
 */
function readJson(file, fallback) {
    let text;
    try {
        text = fs.readFileSync(file, 'utf8');
    } catch (e) {
        if (e.code === 'ENOENT') return fallback;
        throw e;
    }
    try {
        return JSON.parse(text);
    } catch (e) {
        throw new Error(path.relative(ROOT, file) + ' is not valid JSON (' + e.message + '): fix it by hand; nothing was changed');
    }
}

/** Write a file in one step: a temporary file next to it, then a rename. */
function writeAtomic(file, text) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = file + '.' + process.pid + '.tmp';
    fs.writeFileSync(tmp, text);
    fs.renameSync(tmp, file);
}

function load() {
    return normalize(readJson(FILE, null) || empty());
}

/** leaderboard/banned.json: [{ "user", "reason", "since" }], edited by maintainers only. */
function loadBanned() {
    const list = readJson(BANNED_FILE, []);
    if (!Array.isArray(list)) throw new Error('leaderboard/banned.json must be a list');
    return list.filter((b) => b && typeof b.user == 'string');
}

/* ------------------------------------------------------------- moderation */

const lc = (s) => String(s || '').toLowerCase();

/** Forget strikes older than STRIKE_DAYS and boxes that have ended; keep both maps bounded. */
function pruneModeration(data, now) {
    const cutoff = now.getTime() - STRIKE_DAYS * DAY_MS;
    for (const k of Object.keys(data.strikes)) {
        const list = Array.isArray(data.strikes[k]) ? data.strikes[k].filter((t) => typeof t == 'string' && Date.parse(t) > cutoff) : [];
        if (list.length) data.strikes[k] = list; else delete data.strikes[k];
    }
    for (const k of Object.keys(data.penaltyBox)) {
        if (!(Date.parse(data.penaltyBox[k]) > now.getTime())) delete data.penaltyBox[k];
    }
    for (const key of ['strikes', 'penaltyBox']) {
        const latest = (v) => (Array.isArray(v) ? v[v.length - 1] : v) || '';
        const keys = Object.keys(data[key]);
        if (keys.length <= STRIKE_USERS_MAX) continue;
        keys.sort((a, b) => latest(data[key][b]).localeCompare(latest(data[key][a])));
        for (const k of keys.slice(STRIKE_USERS_MAX)) delete data[key][k];
    }
}

/** A failed replay. White hats test for us and never get strikes. Returns { count, until } (until: the box end, if this put them in it), or null. */
function strike(data, user, now) {
    if (data.whiteHats.some((w) => w && lc(w.user) === lc(user))) return null;
    const k = lc(user);
    const list = (has(data.strikes, k) && Array.isArray(data.strikes[k]) ? data.strikes[k] : []).concat(now.toISOString());
    if (list.length >= STRIKES_TO_BOX) {
        delete data.strikes[k];
        data.penaltyBox[k] = new Date(now.getTime() + BOX_DAYS * DAY_MS).toISOString();
        return { count: list.length, until: data.penaltyBox[k] };
    }
    data.strikes[k] = list;
    return { count: list.length, until: null };
}

/** Take everybody on the banned list off every board. Returns true if anything was removed. */
function removeBanned(data, banned) {
    const out = new Set(banned.map((b) => lc(b.user)));
    if (!out.size) return false;
    let removed = false;
    const clean = (list) => {
        const kept = list.filter((e) => !out.has(lc(e.user)));
        if (kept.length !== list.length) removed = true;
        return kept;
    };
    for (const cat of Object.keys(data.top)) data.top[cat] = clean(data.top[cat]);
    for (const day of Object.keys(data.daily)) {
        for (const cat of Object.keys(data.daily[day])) data.daily[day][cat] = clean(data.daily[day][cat]);
    }
    return removed;
}

function caughtMessage(until) {
    return 'You have been caught cheating and your scores are now banned from the leaderboard. ' +
        '[See here for more info](' + RICKROLL + ').\n\n' +
        (until ? 'This is the penalty box, not forever: three replays that did not hold up within 30 days. ' +
            'It opens again on ' + until.slice(0, 16).replace('T', ' ') + ' UTC.'
            : 'This one is a maintainer\'s decision.') +
        '\n\nIf you got here by playing the game normally, that is our bug, not your fault: please open an issue (not titled "Score:") and tell us.';
}

function knownModProblem(mods) {
    let index;
    try {
        index = JSON.parse(fs.readFileSync(path.join(ROOT, 'mods', 'index.json'), 'utf8'));
    } catch (e) {
        return null; // verify will say
    }
    const sorted = mods.slice().sort();
    if (sorted.join() !== mods.join() || new Set(sorted).size !== sorted.length) return 'mods must be sorted and unique';
    for (const id of mods) {
        const m = index.find((x) => x.id === id);
        if (!m) return 'unknown mod: ' + id;
        if (!m.gameplay) return 'mod "' + id + '" is cosmetic and does not belong in a replay code';
        if (m.ranked === false) return 'mod "' + id + '" is not allowed on the leaderboard';
    }
    return null;
}

const serialize = (data) => JSON.stringify(data, null, 1) + '\n';

function save(data) {
    writeAtomic(FILE, serialize(data));
}

/**
 * A run is identified by where it happened and how it ended, not by its text:
 * two codes can differ in ways that do not matter (a key released a tick
 * later). Computed from the code's claims, which for a verified run are the
 * facts, so it can be checked before spending time on verification.
 */
function runId(replay) {
    // not the touch flag: a short run that met no low pennant verifies with
    // either flag, and flipping it must not make it a "new" run
    const mods = replay.mods.join('+') || 'classic';
    const parts = [replay.seed, replay.ticks, replay.score, mods];
    // the bot league: every bot that lasts the ten minutes and then lets go
    // runs into the same obstacle on the same tick with the same score, so
    // there the inputs are what tell two runs apart
    if (replay.mods.includes(BOT_MOD)) parts.push(replay.inputs.join(','));
    return crypto.createHash('sha256')
        .update(parts.join(':'))
        .digest('hex').slice(0, 16);
}

const fewer = (inputs, e) => inputs < (typeof e.inputs == 'number' ? e.inputs : Infinity);

/**
 * Would this score change the board for this user? (Each user keeps their best entry only.)
 * inputs (a number) for the bot league, which ranks by fewest inputs instead of score.
 */
function qualifies(list, user, score, n, inputs) {
    const lazy = typeof inputs == 'number';
    const beats = (e) => (lazy ? fewer(inputs, e) : score > e.score);
    const mine = list.find((e) => e.user.toLowerCase() === user.toLowerCase());
    if (mine) return beats(mine);
    if (list.length < n) return true;
    return beats(list[n - 1]); // ties go to whoever was first
}

/** Keep each user's best entry only, best first, at most n. An entry with "inputs" is a bot-league entry: fewest first. */
function insert(list, entry, n) {
    const lazy = typeof entry.inputs == 'number';
    if (!qualifies(list, entry.user, entry.score, n, lazy ? entry.inputs : undefined)) return { list, rank: null };
    const next = list.filter((e) => e.user.toLowerCase() !== entry.user.toLowerCase());
    next.push(entry);
    const key = (e) => (typeof e.inputs == 'number' ? e.inputs : Infinity);
    next.sort(lazy ? (a, b) => (key(a) - key(b)) || a.at.localeCompare(b.at)
        : (a, b) => b.score - a.score || a.at.localeCompare(b.at));
    const trimmed = next.slice(0, n);
    const rank = trimmed.indexOf(entry);
    return { list: trimmed, rank: rank < 0 ? null : rank + 1 };
}

/**
 * Every visitor downloads scores.json, so it stays small: replay codes (the
 * bulk) only where the game shows them (top 10 of each all-time board and of
 * today's daily, none longer than MAX_KEPT_CODE, CODE_BUDGET in all), and a
 * finished daily board (older than yesterday, so closed to new runs) keeps
 * its podium only.
 */
function trimBoards(data, now) {
    const today = utcDay(now), yesterday = utcDay(new Date(now.getTime() - DAY_MS));
    const strip = (list, keep) => list.forEach((e, i) => { if (i >= keep || (e.code && e.code.length > MAX_KEPT_CODE)) delete e.code; });
    for (const cat of Object.keys(data.top)) strip(data.top[cat], SHOWN);
    for (const day of Object.keys(data.daily).sort().slice(0, -DAILY_DAYS)) delete data.daily[day];
    for (const day of Object.keys(data.daily)) {
        for (const cat of Object.keys(data.daily[day])) {
            if (day < yesterday) data.daily[day][cat] = data.daily[day][cat].slice(0, PODIUM);
            strip(data.daily[day][cat], day === today ? SHOWN : 0);
        }
    }
    // the budget: #1s everywhere first, then #2s, ...; all-time before daily; then by name
    const all = [];
    for (const cat of Object.keys(data.top)) data.top[cat].forEach((e, i) => e.code && all.push([i, 0, cat, e]));
    for (const cat of Object.keys(data.daily[today] || {})) data.daily[today][cat].forEach((e, i) => e.code && all.push([i, 1, cat, e]));
    all.sort((a, b) => a[0] - b[0] || a[1] - b[1] || (a[2] < b[2] ? -1 : a[2] > b[2] ? 1 : 0));
    let used = 0;
    for (const [, , , e] of all) {
        used += e.code.length;
        if (used > CODE_BUDGET) delete e.code;
    }
}

function findOnBoards(data, id) {
    for (const cat of Object.keys(data.top)) {
        const e = data.top[cat].find((x) => x.id === id);
        if (e) return e;
    }
    for (const day of Object.keys(data.daily)) {
        for (const cat of Object.keys(data.daily[day])) {
            const e = data.daily[day][cat].find((x) => x.id === id);
            if (e) return e;
        }
    }
    return null;
}

const SUSPECT = (now, s) => '`' + now.toISOString() + ' | Is Game Suspect | ' + s + '`';

/**
 * Referee one score against data (modified in place). Returns
 * { ok, changed, verified, message }. Never echoes the title or body.
 */
/**
 * The replay code in an issue body, or { damaged: true } when what is there
 * has been cut short or broken across lines (then it is not refereed at all:
 * a truncated replay must not become a strike).
 */
function findCode(text) {
    const body = String(text || '').slice(0, MAX_BODY);
    const m = CODE_RE.exec(body);
    if (!m) return null;
    const rest = body.slice(m.index + m[0].length);
    if (CODE_CHARS.test(rest.charAt(0)) || /^[ \t]*\r?\n?[ \t]*\d+[JjDdFS]/.test(rest)) return { damaged: true };
    if (m[0].length >= MAX_BODY - m.index) return { damaged: true };
    return { code: m[0] };
}

const DAMAGED = 'That replay code looks damaged or cut short. Copy it again from the game (the Copy button) and paste it in one piece, ' +
    'then open a new issue. Nothing was refereed, so nothing counts against you.';

function referee(data, user, text, issue, now, banned, opts) {
    opts = opts || {};
    if (typeof user != 'string' || !/^[A-Za-z0-9-]{1,39}(\[bot\])?$/.test(user)) {
        return { ok: false, message: 'I could not tell who you are.' };
    }
    if ((banned || []).some((b) => lc(b.user) === lc(user))) {
        return { ok: false, kind: 'banned', message: caughtMessage(null) };
    }
    const boxed = has(data.penaltyBox, lc(user)) ? data.penaltyBox[lc(user)] : null;
    if (typeof boxed == 'string' && Date.parse(boxed) > now.getTime()) {
        return { ok: false, kind: 'banned', message: caughtMessage(boxed) };
    }
    const found = findCode(text);
    if (!found) {
        return { ok: false, message: 'I could not find a replay code (it starts with `HD1:`) in this issue.' };
    }
    if (found.damaged) return { ok: false, message: DAMAGED };
    const code = found.code;
    let claim;
    try {
        claim = sim.decode(code);
    } catch (e) {
        return { ok: false, message: DAMAGED };
    }
    if (claim.ticks > MAX_TICKS) {
        return { ok: false, message: 'That run is longer than an hour. The leaderboard does not take those. Go outside. 🦄' };
    }
    if (claim.mods.length > MAX_MODS) {
        return { ok: false, message: 'That run has ' + claim.mods.length + ' gameplay mods on. The leaderboard has boards for up to ' + MAX_MODS + ' at once.' };
    }
    // mod problems are not strikes: a code from an older or newer copy of the game can name a mod we do not have
    const modProblem = knownModProblem(claim.mods);
    if (modProblem) {
        return { ok: false, message: 'The leaderboard cannot take this run: **' + modProblem + '**.' };
    }

    // One run counts once, for whoever hands it in first. Known soft spot: if
    // you share a challenge link before you submit, somebody else can submit
    // your run. See CHEATING.md.
    const id = runId(claim);
    const counted = findOnBoards(data, id);
    if (counted && counted.issue && counted.issue === issue) {
        return { ok: true, message: 'Already counted: this run is on the board. (The referee was interrupted last time before it could close this issue.)' };
    }
    if (counted || data.seen.includes(id)) {
        return {
            ok: false, message: 'This run has already been refereed. A run only counts once, for whoever handed it in first. ' +
                '(If this is your own issue and it simply was not closed last time, it is already counted: nothing more to do.)'
        };
    }

    // Would it change any board? If not, it is not worth the referee's time.
    const cat = category(claim);
    const today = utcDay(now);
    const yesterday = utcDay(new Date(now.getTime() - 86400000));
    // the daily course: the seed comes from the UTC date. Yesterday's is still
    // accepted, for people on the far side of midnight.
    const day = claim.seed === dailySeed(today) ? today : claim.seed === dailySeed(yesterday) ? yesterday : null;
    const topList = data.top[cat] || [];
    const dayList = day ? ((data.daily[day] || {})[cat] || []) : null;
    // the bot league: daily course, ten minutes, fewest inputs (not a strike: the run may be fine, it just does not place)
    const lazy = isBotCategory(cat);
    if (lazy) {
        const why = lazyProblem(day, claim.ticks);
        if (why) return { ok: false, message: why + ' Not refereed.' };
        const inputs = countPresses(claim.inputs);
        if (!qualifies(topList, user, claim.score, LIMITS.top, inputs) && !qualifies(dayList, user, claim.score, LIMITS.daily, inputs)) {
            const mine = dayList.find((e) => e.user.toLowerCase() === user.toLowerCase());
            return {
                ok: false, message: mine
                    ? 'Your best in the bot league today (`' + cat + '`) is already ' + mine.inputs + ' inputs, and this run has ' + inputs + '. Not refereed.'
                    : 'By the time the referee got to it, the bot league today (`' + cat + '`) needed fewer than ' +
                    dayList[LIMITS.daily - 1].inputs + ' inputs; this run has ' + inputs + '. Not refereed; write a lazier bot.'
            };
        }
    } else if (!qualifies(topList, user, claim.score, LIMITS.top) && !(dayList && qualifies(dayList, user, claim.score, LIMITS.daily))) {
        const mine = topList.find((e) => e.user.toLowerCase() === user.toLowerCase());
        return {
            ok: false, message: mine && mine.score >= claim.score
                ? 'Your best on the `' + cat + '` board is already ' + mine.score + ', so this one would not change anything. Not refereed.'
                : 'By the time the referee got to it, the `' + cat + '` board needed more than ' +
                topList[LIMITS.top - 1].score + ' points' + (dayList ? ' (and so did the daily board)' : '') +
                '. This one stays between us. Not refereed; keep playing.'
        };
    }

    const v = verify(code);
    if (!v.ok) {
        // a replay that decodes, names real mods and still does not hold up: a
        // strike (unless strikes are switched off: LEADERBOARD_STRIKES=off)
        const s = opts.strikes === false ? null : strike(data, user, now);
        if (s && s.until) return { ok: false, changed: true, verified: true, kind: 'banned', message: caughtMessage(s.until) };
        return {
            ok: false, changed: !!s, verified: true,
            message: 'I played your replay back and it does not hold up: **' + v.reason + '**.\n\n' +
                SUSPECT(now, true) + '\n\n' +
                'If you got here by playing the game normally, that is a bug in the game and we would love to hear about it. ' +
                'If you got here by other means: nice try. If you find a way to get a fake score *accepted*, ' +
                'see CHEATING.md — there is a hall of fame for that.' +
                (s ? '\n\nReplays that do not hold up count as strikes: this is ' + s.count + ' of ' + STRIKES_TO_BOX +
                    ' within ' + STRIKE_DAYS + ' days, and ' + STRIKES_TO_BOX + ' means a ' + BOX_DAYS + '-day penalty box. ' +
                    'Testing the referee on purpose? Report it as an issue instead (see CHEATING.md) and nobody counts strikes.' : '')
        };
    }

    // the hats this run proves (tools/hats-proof.js), rarest first; Festive Bobble Hat by the referee's own date
    let hats = [];
    try { hats = proveHats(code, v, { date: now.getTime() }).hats; } catch (e) { hats = []; }
    const entry = {
        user, score: v.score, seconds: v.seconds, jumps: v.jumps,
        at: now.toISOString(), issue: issue || null, touch: v.touchMode || undefined, id, code,
        // the bot league ranks by these: counted from the replay the referee just played back
        inputs: lazy ? v.inputs : undefined,
        hats: hats.length ? hats : undefined
    };
    const lines = [];
    const top = insert(topList, entry, LIMITS.top);
    if (top.rank) {
        data.top[cat] = top.list;
        lines.push('**#' + top.rank + '** on the all-time `' + cat + '` board' + (lazy ? ' (fewest inputs, any day).' : '.'));
    }
    if (day) {
        const d = insert(dayList, Object.assign({}, entry), LIMITS.daily);
        if (d.rank) {
            data.daily[day] = data.daily[day] || dict();
            data.daily[day][cat] = d.list;
            lines.push('**#' + d.rank + '** ' + (lazy ? 'in the bot league (The Lazy League) for ' : 'on the daily course for ') + day + '.');
        }
    }
    trimBoards(data, now);

    data.seen.push(id);
    data.seen = data.seen.slice(-SEEN_MAX);
    data.updated = now.toISOString();

    return {
        ok: true, changed: true, verified: true,
        message: (lazy ? 'Verified: the full ten minutes with **' + v.inputs + '** inputs (' + v.score + ' points).\n\n'
            : 'Verified: **' + v.score + '** points in ' + v.seconds + ' seconds (' + v.jumps + ' jumps).\n\n') +
            (lines.length ? lines.join('\n') + (hats.length ? '\n\n' + hatLine(hats) : '') : 'Not a new best for you, so the boards stay as they are.') +
            '\n\n' + SUSPECT(now, false)
    };
}

/** One score, straight into leaderboard/scores.json. Used by tools/server.js and for local testing. */
function submit(user, text, issue, now, opts) {
    now = now || new Date();
    const data = load();
    const banned = loadBanned();
    const res = referee(data, user, text, issue, now, banned, opts);
    if (removeBanned(data, banned) || res.changed) save(data);
    return { ok: res.ok, message: res.message };
}

/**
 * The batch referee, with no I/O: issues in, new data and what to tell each
 * issue out. `data` is not modified.
 *
 *   issues: [{ number, title, body, user, createdAt }]
 *   opts:   { maxIssues, perUser, budgetMs, clock, banned }   clock() -> ms, for the time budget
 *   ->      { data, changed, results: [{ number, user, ok, kind, message }] }
 *
 *   opts.banned: the contents of leaderboard/banned.json
 * kind: 'refereed' | 'rejected' | 'banned' (penalty box or banned list) |
 * 'later' (one-at-a-time note). Issues with no
 * result entry were not looked at and wait for the next run.
 */
function processBatch(issues, data, now, opts) {
    opts = Object.assign({ maxIssues: 40, perUser: 3, budgetMs: 2 * 60 * 1000, clock: Date.now, banned: [], strikes: true }, opts || {});
    data = normalize(JSON.parse(JSON.stringify(data || empty())));
    const t0 = opts.clock();
    const banned = Array.isArray(opts.banned) ? opts.banned.filter((b) => b && typeof b.user == 'string') : [];

    // housekeeping: old strikes and ended boxes are forgotten (committed along
    // with the next real change); banned players leave every board (a change)
    pruneModeration(data, now);
    let changed = removeBanned(data, banned);

    const scores = (issues || [])
        .filter((i) => i && Number.isInteger(i.number) && typeof i.title == 'string' && i.title.startsWith(TITLE_PREFIX))
        .slice()
        .sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)) || a.number - b.number);

    // fairness: the first perUser issues of each player (oldest first) get
    // refereed; anybody's extras only get the "one at a time" note, and only
    // with whatever room is left in this run. So one player opening 1000
    // issues cannot hold up everybody else.
    const perUser = new Map();
    const first = [], extra = [];
    for (const i of scores) {
        const who = String(i.user || '').toLowerCase();
        const n = perUser.get(who) || 0;
        perUser.set(who, n + 1);
        (n < opts.perUser ? first : extra).push(i);
    }
    const picked = first.slice(0, opts.maxIssues);
    const room = opts.maxIssues - picked.length;
    const later = room > 0 ? extra.slice(0, room) : [];

    const results = [];
    for (const i of picked) {
        if (opts.clock() - t0 > opts.budgetMs) break; // out of time: the rest wait for the next run
        let res;
        try {
            res = referee(data, i.user, i.body, i.number, now, banned, { strikes: opts.strikes });
        } catch (e) {
            // the details go to the log, not into a public comment
            console.error('#' + i.number + ': referee error: ' + (e && e.stack || e));
            res = { ok: false, message: 'The referee fell over on this one. It is our fault, not yours: it will be looked at.' };
        }
        if (res.changed) changed = true;
        results.push({ number: i.number, user: i.user, ok: res.ok, kind: res.ok ? 'refereed' : res.kind || 'rejected', message: res.message });
    }
    for (const i of later) {
        results.push({
            number: i.number, user: i.user, ok: false, kind: 'later',
            message: 'One at a time, please: the referee takes ' + opts.perUser + ' scores per player per round, ' +
                'and this one was over that. Nothing wrong with it. If it is your best, open it again once the others are closed.'
        });
    }
    pruneModeration(data, now); // again: this batch's strikes may have pushed the maps over their cap
    return { data, changed, results };
}

/* ------------------------------------------------------------------ the gh side */

// listing, committing and commenting live in tools/leaderboard-apply.js, which
// never loads game code (it is the half of the workflow that holds the token)
const { listIssues, commitAndPush, tellPlayers } = require('./leaderboard-apply.js');

function batchOptions() {
    const num = (v, d) => (/^\d+$/.test(v || '') ? Number(v) : d);
    return {
        maxIssues: Math.min(num(process.env.LEADERBOARD_MAX_ISSUES, 40), 400),
        perUser: Math.max(1, num(process.env.LEADERBOARD_PER_USER, 3)),
        budgetMs: 2 * 60 * 1000,
        strikes: String(process.env.LEADERBOARD_STRIKES || '').toLowerCase() !== 'off'
    };
}

/**
 * The workflow's referee job: issues (from leaderboard-apply.js list) in,
 * <dir>/results.json and, if the boards changed, <dir>/scores.json out.
 * Needs no token and touches nothing else.
 */
function refereeMain(issuesFile, dir) {
    const issues = JSON.parse(fs.readFileSync(issuesFile, 'utf8'));
    const opts = Object.assign(batchOptions(), { banned: loadBanned() });
    const { data, changed, results } = processBatch(issues, load(), new Date(), opts);
    const counts = results.reduce((m, r) => (m[r.kind] = (m[r.kind] || 0) + 1, m), {});
    console.log(issues.length + ' open issues, ' + results.length + ' dealt with ' + JSON.stringify(counts) +
        ', board changed: ' + changed + (opts.strikes ? '' : ' (strikes off)'));
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'results.json'), JSON.stringify(results));
    if (changed) fs.writeFileSync(path.join(dir, 'scores.json'), serialize(data));
}

/** Both halves in one process: for running by hand (and --dry-run). The workflow uses referee + apply. */
async function batchMain(dryRun) {
    const started = Date.now();
    const repo = process.env.GITHUB_REPOSITORY;
    const branch = process.env.BRANCH || 'main';
    if (!repo || !/^[\w.-]+\/[\w.-]+$/.test(repo)) throw new Error('set GITHUB_REPOSITORY=owner/name');
    const issues = await listIssues(repo, 10);
    const now = new Date();
    const opts = Object.assign(batchOptions(), { banned: loadBanned() });
    const { data, changed, results } = processBatch(issues, load(), now, opts);
    const counts = results.reduce((m, r) => (m[r.kind] = (m[r.kind] || 0) + 1, m), {});
    console.log(issues.length + ' open issues, ' + results.length + ' dealt with ' + JSON.stringify(counts) + ', board changed: ' + changed);
    if (dryRun) {
        for (const r of results) console.log('#' + r.number + ' ' + r.kind + ': ' + r.message.split('\n')[0]);
        return;
    }
    if (changed) {
        save(data);
        console.log(await commitAndPush(branch) ? 'pushed one commit' : 'nothing to commit');
    }
    // only now that the result is safely pushed: tell the players
    const told = await tellPlayers(repo, results, started + 5 * 60 * 1000, 700);
    console.log('closed ' + told + ' issues');
}

module.exports = {
    submit, referee, processBatch, loadBanned, listIssues, tellPlayers, qualifies, runId, normalize, empty, dailySeed, CODE_RE, LIMITS, MAX_MODS, SEEN_MAX,
    // also used by the hosted server (tools/hosted/), which keeps the same board shape and rules
    insert, trimBoards, strike, pruneModeration, knownModProblem, findOnBoards, utcDay, MAX_TICKS, STRIKE_DAYS, STRIKES_TO_BOX, BOX_DAYS,
    category, findCode, TOUCH_SUFFIX, dict,
    // the bot league (also used by tools/hosted/)
    isBotCategory, lazyProblem, countPresses, BOT_RETIRE_TICKS
};

if (require.main === module) {
    const [cmd, a, b] = process.argv.slice(2);
    if (cmd === 'batch') {
        batchMain(a === '--dry-run').catch((e) => { console.error(e.message); process.exit(1); });
    } else if (cmd === 'referee' && a && b) {
        try { refereeMain(a, b); } catch (e) { console.error(e.message); process.exit(1); }
    } else {
        let res;
        if (cmd === 'submit') {
            res = submit(process.env.ISSUE_USER, process.env.ISSUE_BODY, Number(process.env.ISSUE_NUMBER) || null);
        } else if (cmd === 'add' && a && b) {
            res = submit(a, b, null);
        } else {
            console.error('usage: node tools/leaderboard.js batch [--dry-run] | referee <issues.json> <outdir> | submit | add <user> "<code>"');
            process.exit(2);
        }
        console.log((res.ok ? '✅ ' : '❌ ') + res.message);
    }
}
