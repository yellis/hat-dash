'use strict';
/*
 * Hat Dash hosted server - the boards.
 *
 * Same shape and rules as leaderboard/scores.json (tools/leaderboard.js does
 * the inserting and trimming), with two differences:
 *
 *   - a board entry's "user" is a private player key ("p" + keyed hash of the
 *     device id), so that two people who both call themselves Sam keep one
 *     entry each; the display name is in "name". publicView() turns entries
 *     into the published shape, where "user" is the display name.
 *   - the daily course is the token's: its seed comes from the server secret,
 *     not from the date alone.
 *
 * And one private map beside the boards, board.players:
 *
 *     { "<player key>": { "hats": [Wardrobe ids, rarest first], "wear": "<id>" | null } }
 *
 * "hats" holds every hat the referee proved in any of that player's verified
 * runs that went on a board or into the shadow list; "wear" is the hat the
 * player picked (POST /api/me), always one of their own "hats". All of the
 * player's rows wear it; with no pick a row wears the rarest hat its own run
 * proved. The map is never published as such: publicView only uses it to put
 * the worn hat first in a row's "hats". A player with no rows left on any
 * board and none in the shadow list is dropped from it (prunePlayers).
 *
 * Nothing here does I/O.
 */
const lb = require('../leaderboard.js');

const DAY_MS = 86400000;
const PUBLIC_ENTRY = ['score', 'seconds', 'jumps', 'inputs', 'at', 'touch', 'id', 'code', 'hats'];
// a row's hats: Wardrobe ids the referee proved (tools/hats-proof.js), nothing else
const HAT_IDS = require('../hats-proof.js').RARITY;
// a row's profile link: only one already in the form play/js/links.js rebuilds
const Links = require('../../play/js/links.js');

const playerKey = (deviceHash) => 'p' + deviceHash;

// a board's name for players: "Arcade", "Hard hat + Crescendo", "Classic (touch)", never the mod ids
const MOD_NAMES = (() => {
    const names = {};
    try { require('../../mods/index.json').forEach((m) => { if (m && m.id && m.name) names[m.id] = m.name; }); } catch (e) { /* ids, then */ }
    return names;
})();
function boardName(cat) {
    const ids = String(cat).replace(/@touch$/, '').split('+');
    return ids.length == 1 && ids[0] == 'classic' ? 'Classic' : ids.map((id) => MOD_NAMES[id] || id).join(' + ');
}

/*
 * One board for keyboards and touch screens (the owner's call, 20 Dec 2026). A touch
 * course has no low pennants, and tools/leaderboard.js gives such a run a category of
 * its own ("relaxed@touch"). Here it goes on the same board as keyboard runs: the
 * category without the suffix, and the row says how it was played (entry.touch).
 */
const boardCat = (cat) => String(cat).replace(/@touch$/, '');

/**
 * The boards as stored before that: every "X@touch" list goes into "X" (each row marked
 * touch, a player's better row kept, the board's own order and length) and is removed.
 * Returns how many lists were merged. Run when the board is opened (tools/hosted/store.js).
 */
function mergeTouchBoards(board) {
    let n = 0;
    const fold = (boards, limit) => {
        for (const cat of Object.keys(boards || {})) {
            if (!/@touch$/.test(cat)) continue;
            const base = boardCat(cat);
            let list = Array.isArray(boards[base]) ? boards[base] : [];
            for (const e of Array.isArray(boards[cat]) ? boards[cat] : []) {
                if (!e || typeof e.user != 'string') continue;
                e.touch = true;
                list = lb.insert(list, e, limit).list;
            }
            if (list.length) boards[base] = list;
            delete boards[cat];
            n++;
        }
    };
    fold(board.top, lb.LIMITS.top);
    for (const day of Object.keys(board.daily || {})) fold(board.daily[day], lb.LIMITS.daily);
    if (n) {
        board.updated = new Date().toISOString();
        board.rev = (Number(board.rev) || 0) + 1;
    }
    return n;
}

/* ---------------------------------------------------------------- players */

const own = (o, k) => !!o && Object.prototype.hasOwnProperty.call(o, k);
const isMap = (x) => !!x && typeof x == 'object' && !Array.isArray(x);

/** One player's record, as stored: known hat ids only, rarest first; wear one of them or null. null if nothing is left. */
function cleanPlayer(p) {
    if (!isMap(p)) return null;
    const hats = Array.isArray(p.hats) ? HAT_IDS.filter((id) => p.hats.includes(id)) : [];
    if (!hats.length) return null;
    return { hats, wear: typeof p.wear == 'string' && hats.includes(p.wear) ? p.wear : null };
}

/** The players map from board.json (missing in an older file: empty). */
function loadPlayers(raw) {
    const out = {};
    if (!isMap(raw)) return out;
    for (const key of Object.keys(raw)) {
        if (key === '__proto__' || typeof key != 'string' || key.length > 100) continue;
        const p = cleanPlayer(raw[key]);
        if (p) out[key] = p;
    }
    return out;
}

/** A player's record or null. */
function player(board, key) {
    return board && own(board.players, key) ? cleanPlayer(board.players[key]) : null;
}

/** Add the hats a verified run proved to its player's record. Returns true if the record changed. */
function notePlayer(board, key, hats) {
    const add = Array.isArray(hats) ? HAT_IDS.filter((id) => hats.includes(id)) : [];
    if (!add.length || typeof key != 'string' || key === '__proto__') return false;
    if (!isMap(board.players)) board.players = {};
    const was = player(board, key);
    const all = HAT_IDS.filter((id) => add.includes(id) || (was && was.hats.includes(id)));
    if (was && all.length === was.hats.length) return false;
    board.players[key] = { hats: all, wear: was ? was.wear : null };
    return true;
}

/** Set (an id from the player's own hats) or clear (null) the hat a player's rows wear. Returns true if it changed. */
function setWear(board, key, wear) {
    const p = player(board, key);
    if (!p) return false;
    const next = wear && p.hats.includes(wear) ? wear : null;
    if (next === p.wear) return false;
    board.players[key] = { hats: p.hats, wear: next };
    return true;
}

/** The hat a row wears first: the player's pick, else the rarest its own run proved. Returns the row's published hats. */
function wornHats(board, e) {
    const mine = Array.isArray(e.hats) ? HAT_IDS.filter((id) => e.hats.includes(id)) : [];
    const p = typeof e.user == 'string' ? player(board, e.user) : null;
    if (!p || !p.wear) return mine;
    return [p.wear].concat(mine.filter((id) => id !== p.wear));
}

/** Drop the records of players with no row on any board and none in the shadow list. Returns how many went. */
function prunePlayers(board, shadow) {
    if (!isMap(board.players)) { board.players = {}; return 0; }
    const keep = new Set();
    const add = (e) => { if (e && typeof e.user == 'string') keep.add(e.user); };
    for (const cat of Object.keys(board.top || {})) (board.top[cat] || []).forEach(add);
    for (const day of Object.keys(board.daily || {})) for (const cat of Object.keys(board.daily[day] || {})) (board.daily[day][cat] || []).forEach(add);
    for (const x of shadow || []) add(x && x.entry);
    let n = 0;
    for (const key of Object.keys(board.players)) if (!keep.has(key)) { delete board.players[key]; n++; }
    return n;
}

/** Every row of one player: { board: [entries on the boards], shadow: [entries in the shadow list] }. */
function rowsOf(board, shadow, key) {
    const out = { board: [], shadow: [] };
    for (const cat of Object.keys(board.top || {})) for (const e of board.top[cat] || []) if (e && e.user === key) out.board.push(e);
    for (const day of Object.keys(board.daily || {})) for (const cat of Object.keys(board.daily[day] || {})) for (const e of board.daily[day][cat] || []) if (e && e.user === key) out.board.push(e);
    for (const x of shadow || []) if (x && x.entry && x.entry.user === key) out.shadow.push(x.entry);
    return out;
}

/** Cheap checks on the claim before anything is played back. null = fine, else { code, message }. */
function claimProblem(claim) {
    if (claim.ticks > lb.MAX_TICKS) return { code: 'too-long', message: 'That run is longer than an hour. The leaderboard does not take those. Go outside.' };
    if (claim.mods.length > lb.MAX_MODS) return { code: 'mods', message: 'The leaderboard has boards for up to ' + lb.MAX_MODS + ' gameplay mods at once.' };
    const m = lb.knownModProblem(claim.mods);
    if (m) return { code: 'mods', message: 'The leaderboard cannot take this run: ' + m + '.' };
    return null;
}

/** Which boards this run is for: the category, and the daily day if the course was a daily one (today or yesterday). */
function targets(token, claim, now) {
    const cat = boardCat(lb.category(claim)); // keyboard and touch runs on one board (boardCat, above)
    const today = lb.utcDay(new Date(now)), yesterday = lb.utcDay(new Date(now - DAY_MS));
    const day = token.mode === 'daily' && (token.day === today || token.day === yesterday) ? token.day : null;
    // the bot league (The Lazy League): fewest inputs, daily course and ten minutes only (tools/leaderboard.js)
    return { cat, day, lazy: lb.isBotCategory(cat) };
}

/** Why a bot-league run cannot place (a message), or null; null for every other board. */
function lazyProblem(t, claim) {
    return t.lazy ? lb.lazyProblem(t.day, claim.ticks) : null;
}

function lists(board, t) {
    return {
        top: board.top[t.cat] || [],
        daily: t.day ? ((board.daily[t.day] || {})[t.cat] || []) : null
    };
}

/** inputs: the run's input count, used (only) on bot-league boards, which rank by fewest. */
function wouldChange(board, t, key, score, inputs) {
    const l = lists(board, t);
    const n = t.lazy ? inputs : undefined;
    return lb.qualifies(l.top, key, score, lb.LIMITS.top, n) || !!(l.daily && lb.qualifies(l.daily, key, score, lb.LIMITS.daily, n));
}

/** Where the entry would land, without changing anything: { top, daily } ranks or null. */
function ranksIfPlaced(board, t, entry) {
    const l = lists(board, t);
    return {
        top: lb.insert(l.top, entry, lb.LIMITS.top).rank,
        daily: l.daily ? lb.insert(l.daily, Object.assign({}, entry), lb.LIMITS.daily).rank : null
    };
}

/** Put the entry on its boards. Returns { top, daily } ranks. */
function place(board, t, entry, now) {
    const l = lists(board, t);
    const top = lb.insert(l.top, entry, lb.LIMITS.top);
    if (top.rank) board.top[t.cat] = top.list;
    let daily = { rank: null };
    if (l.daily) {
        daily = lb.insert(l.daily, Object.assign({}, entry), lb.LIMITS.daily);
        if (daily.rank) {
            board.daily[t.day] = board.daily[t.day] || {};
            board.daily[t.day][t.cat] = daily.list;
        }
    }
    if (top.rank || daily.rank) {
        lb.trimBoards(board, new Date(now));
        board.updated = new Date(now).toISOString();
        board.rev++;
    }
    return { top: top.rank, daily: daily.rank };
}

function remember(board, id) {
    board.seen.push(id);
    if (board.seen.length > lb.SEEN_MAX) board.seen = board.seen.slice(-lb.SEEN_MAX);
}

function message(v, t, ranks) {
    const lines = [];
    if (ranks.top) lines.push('#' + ranks.top + ' on the all-time ' + boardName(t.cat) + ' board.');
    if (ranks.daily) lines.push('#' + ranks.daily + (t.lazy ? ' in the bot league (The Lazy League) for ' : ' on the daily course for ') + t.day + '.');
    return (t.lazy ? 'Verified: the full ten minutes with ' + v.inputs + ' inputs (' + v.score + ' points). '
        : 'Verified: ' + v.score + ' points in ' + v.seconds + ' seconds (' + v.jumps + ' jumps). ') +
        (lines.length ? lines.join(' ') : 'Not a new best for you, so the boards stay as they are.') +
        ' The board on the site updates within about 10 minutes.';
}

/** Remove every entry matching pred from every board. Returns the removed entries. */
function removeWhere(board, pred) {
    const removed = [];
    const clean = (list) => list.filter((e) => (pred(e) ? (removed.push(e), false) : true));
    for (const cat of Object.keys(board.top)) {
        board.top[cat] = clean(board.top[cat]);
        if (!board.top[cat].length) delete board.top[cat];
    }
    for (const day of Object.keys(board.daily)) {
        for (const cat of Object.keys(board.daily[day])) {
            board.daily[day][cat] = clean(board.daily[day][cat]);
            if (!board.daily[day][cat].length) delete board.daily[day][cat];
        }
        if (!Object.keys(board.daily[day]).length) delete board.daily[day];
    }
    if (removed.length) {
        board.rev++;
        board.updated = new Date().toISOString();
    }
    return removed;
}

/**
 * The file everybody downloads, built field by field from an allowlist:
 * display names, profile links (unless switches.links is false), scores,
 * run ids, replay codes, each row's hats (the one it wears first: see
 * board.players above); "edit": true (this server takes POST /api/me); today's and
 * yesterday's daily seeds; the engine version; the switches the page shows.
 * Nothing else on a board entry or in the board (device or address hashes,
 * strikes, spent tokens, shadow runs, whatever a future field holds) can get
 * in, because nothing is copied wholesale.
 */
function publicView(board, k, tokens, engineVersion, now, switches) {
    const sw = switches || {};
    const links = sw.links !== false;
    const str = (v, n) => String(v == null ? '' : v).slice(0, n);
    const num = (v) => (typeof v == 'number' && isFinite(v) ? v : undefined);
    const pub = (e) => {
        const o = { user: str(e.name || 'anonymous', 40) };
        // checked again on the way out (defence in depth): a row with anything else publishes no link
        if (links && e.link && Links.safe(e.link)) o.link = e.link;
        for (const f of PUBLIC_ENTRY) {
            const v = e[f];
            if (v === undefined) continue;
            if (f === 'code' || f === 'at' || f === 'id') { if (typeof v == 'string') o[f] = v; }
            else if (f === 'touch') { if (v === true) o.touch = true; }
            else if (f === 'hats') continue; // below: a row with no hats of its own may still wear its player's pick
            else if (num(v) !== undefined) o[f] = v;
        }
        // the worn hat first: only ids the referee can name, from this run or the player's own proven set
        const h = wornHats(board, e);
        if (h.length) o.hats = h;
        return o;
    };
    const mapBoards = (m) => Object.fromEntries(Object.keys(m).sort().filter((c) => Array.isArray(m[c])).map((c) => [str(c, 200), m[c].map(pub)]));
    const today = lb.utcDay(new Date(now)), yesterday = lb.utcDay(new Date(now - DAY_MS));
    return {
        updated: board.updated,
        mode: 'hosted',
        engineVersion,
        limits: { top: lb.LIMITS.top, daily: lb.LIMITS.daily, minScore: sw.minScore || 0 },
        submits: sw.submits !== false,
        tokens: sw.tokens !== false,
        rankedDefault: sw.rankedDefault !== false,
        links: links,
        edit: true,
        notice: typeof sw.notice == 'string' && sw.notice ? str(sw.notice, 300) : null,
        dailySeeds: { [yesterday]: tokens.dailySeed(k, yesterday), [today]: tokens.dailySeed(k, today) },
        top: mapBoards(board.top || {}),
        daily: Object.fromEntries(Object.keys(board.daily).sort().map((d) => [d, mapBoards(board.daily[d])])),
        whiteHats: (board.whiteHats || []).map((w) => ({ user: str(w && w.user, 40) })).filter((w) => w.user)
    };
}

function findEntry(board, idPrefix) {
    const hits = [];
    const look = (list, where) => list.forEach((e) => { if (e.id && e.id.startsWith(idPrefix)) hits.push({ e, where }); });
    for (const cat of Object.keys(board.top)) look(board.top[cat], 'top ' + cat);
    for (const day of Object.keys(board.daily)) for (const cat of Object.keys(board.daily[day])) look(board.daily[day][cat], 'daily ' + day + ' ' + cat);
    return hits;
}

module.exports = { boardCat, mergeTouchBoards, playerKey, loadPlayers, player, notePlayer, setWear, wornHats, prunePlayers, rowsOf, claimProblem, targets, lazyProblem, wouldChange, ranksIfPlaced, place, remember, message, removeWhere, publicView, findEntry };
