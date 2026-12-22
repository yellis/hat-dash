'use strict';
/*
 * Moderation operations, shared by the running server (through its
 * 127.0.0.1-only admin port) and by tools/server-admin.js when the server is
 * stopped (then it works on the files directly).
 *
 *   ctx: { store, now(), extra: { stats(), publish() } }
 *   run(ctx, cmd, args) -> { ok, text, data }
 */
const lb = require('../leaderboard.js');
const board = require('./board.js');
const Links = require('../../play/js/links.js');

const HASH_RE = /^[0-9a-f]{16}$/;
const ID_RE = /^[0-9a-f]{6,16}$/;

function fmtEntry(e) {
    return [e.id, String(e.score).padStart(6), (e.name || '?').padEnd(20), (e.cat || '') + (e.day ? ' daily ' + e.day : ''),
        'dev ' + String(e.user || '').slice(1), 'ip ' + (e.ip || '?'), e.at].join('  ') + (e.link ? '  ' + e.link : '');
}

/** Take the profile link off every board row and shadowed run that pred matches. Returns how many lost one. */
function stripLinks(store, pred, now) {
    let n = 0;
    const strip = (e) => { if (e && e.link && pred(e)) { delete e.link; n++; } };
    for (const cat of Object.keys(store.board.top)) store.board.top[cat].forEach(strip);
    for (const day of Object.keys(store.board.daily)) for (const cat of Object.keys(store.board.daily[day])) store.board.daily[day][cat].forEach(strip);
    const onBoard = n;
    for (const x of store.shadow) strip(x.entry);
    if (onBoard) {
        store.board.rev++;
        store.board.updated = new Date(now).toISOString();
        store.mark('board');
    }
    if (n > onBoard) store.mark('shadow');
    return n;
}

/** After rows are removed: forget the hats and pick of players with no rows left anywhere (board.players). */
function prune(store) {
    if (board.prunePlayers(store.board, store.shadow)) store.mark('board');
}

function findShadow(store, prefix) {
    return store.shadow.filter((x) => x.entry && x.entry.id && x.entry.id.startsWith(prefix));
}

async function run(ctx, cmd, args) {
    const store = ctx.store;
    const now = ctx.now ? ctx.now() : Date.now();
    args = args || [];
    switch (cmd) {
        case 'shadow': {
            const n = Math.min(Number(args[0]) || 50, 1000);
            const items = store.shadow.slice(-n);
            return {
                ok: true, data: items,
                text: items.length ? items.map((x) => '[' + x.verdict + '] ' + fmtEntry(x.entry) + '\n        reason: ' + (x.reason || '-') +
                    (x.score != null ? ' (score ' + x.score + ')' : '')).join('\n') : 'No shadowed runs.'
            };
        }
        case 'promote': {
            if (!ID_RE.test(args[0] || '')) return { ok: false, text: 'usage: promote <run id (6+ hex characters)>' };
            const hits = findShadow(store, args[0]);
            if (hits.length !== 1) return { ok: false, text: hits.length ? 'That prefix matches ' + hits.length + ' runs; give more of the id.' : 'No shadowed run with that id.' };
            const item = hits[0];
            const entry = Object.assign({}, item.entry);
            const ranks = board.place(store.board, { cat: entry.cat, day: entry.day || null }, entry, now);
            store.shadow = store.shadow.filter((x) => x !== item);
            store.mark('board');
            store.mark('shadow');
            return {
                ok: true, data: ranks,
                text: 'Promoted ' + entry.id + ': ' + (ranks.top || ranks.daily ? (ranks.top ? 'all-time #' + ranks.top + ' ' : '') + (ranks.daily ? 'daily #' + ranks.daily : '')
                    : 'it no longer makes a board (that player has a better entry, or the board moved on).') + ' Published with the next round.'
            };
        }
        case 'demote':
        case 'remove': {
            if (!ID_RE.test(args[0] || '')) return { ok: false, text: 'usage: ' + cmd + ' <run id (6+ hex characters)>' };
            const hits = board.findEntry(store.board, args[0]);
            const ids = new Set(hits.map((h) => h.e.id));
            const shadowHits = cmd === 'remove' ? findShadow(store, args[0]) : [];
            if (ids.size > 1) return { ok: false, text: 'That prefix matches ' + ids.size + ' runs; give more of the id.' };
            if (!ids.size && !shadowHits.length) return { ok: false, text: 'No run with that id on the boards' + (cmd === 'remove' ? ' or in the shadow list.' : '.') };
            const removed = ids.size ? board.removeWhere(store.board, (e) => ids.has(e.id)) : [];
            if (removed.length) store.mark('board');
            if (cmd === 'demote' && removed.length) {
                const keep = removed.find((e) => e.code) || removed[0];
                store.addShadow({ verdict: 'demoted', reason: 'demoted by a maintainer', at: new Date(now).toISOString(), entry: keep }, now);
            }
            if (shadowHits.length === 1) {
                store.shadow = store.shadow.filter((x) => x !== shadowHits[0]);
                store.mark('shadow');
            }
            prune(store);
            return { ok: true, text: (cmd === 'demote' ? 'Demoted' : 'Removed') + ' ' + args[0] + ' (' + removed.length + ' board entries' + (shadowHits.length === 1 ? ', 1 shadowed run' : '') + '). Published with the next round.' };
        }
        case 'ban': {
            const kind = args[0];
            let value = args[1];
            const reason = args.slice(2).join(' ').slice(0, 200) || 'maintainer decision';
            if (!['name', 'device', 'ip', 'link'].includes(kind) || !value) return { ok: false, text: 'usage: ban name|device|ip|link <value> [reason]   (device and ip: the 16-character hashes from "shadow" or the audit log)' };
            if ((kind === 'device' || kind === 'ip') && !HASH_RE.test(value)) return { ok: false, text: kind + ' bans take the 16-character hash shown by "shadow" or the audit log (raw addresses are never stored).' };
            if (kind === 'link') {
                // stored in its rebuilt form, which is what a submission carries
                const c = Links.clean(value);
                if (!c.ok || !c.link) return { ok: false, text: 'That is not a profile link the board would take, so it needs no ban' + (c.message ? ' (' + c.message + ')' : '') + '.' };
                value = c.link;
            }
            if (store.banned.some((b) => b.kind === kind && b.value.toLowerCase() === value.toLowerCase())) return { ok: true, text: 'Already banned.' };
            store.banned.push({ kind, value, reason, since: new Date(now).toISOString() });
            store.mark('banned');
            if (kind === 'link') {
                // the runs stay: only the link comes off them
                const lv = value.toLowerCase();
                const n = stripLinks(store, (e) => String(e.link).toLowerCase() === lv, now);
                return { ok: true, text: 'Banned link ' + value + '; taken off ' + n + ' rows. Published with the next round.' };
            }
            const lv = value.toLowerCase();
            const removed = board.removeWhere(store.board, (e) => kind === 'name' ? String(e.name || '').toLowerCase() === lv :
                kind === 'device' ? e.user === board.playerKey(value) : e.ip === value);
            if (removed.length) store.mark('board');
            prune(store);
            return { ok: true, text: 'Banned ' + kind + ' ' + value + '; ' + removed.length + ' board entries removed.' };
        }
        case 'unban': {
            const kind = args[0];
            let value = args[1];
            if (!kind || !value) return { ok: false, text: 'usage: unban name|device|ip|link <value>' };
            if (kind === 'link') { const c = Links.clean(value); if (c.ok && c.link) value = c.link; }
            const before = store.banned.length;
            store.banned = store.banned.filter((b) => !(b.kind === kind && b.value.toLowerCase() === value.toLowerCase()));
            const boxKeys = kind === 'device' ? ['d:' + value] : kind === 'ip' ? ['i:' + value] : [];
            let boxed = 0;
            for (const k of boxKeys) {
                if (store.board.penaltyBox[k] || store.board.strikes[k]) boxed++;
                delete store.board.penaltyBox[k];
                delete store.board.strikes[k];
            }
            store.mark('banned');
            if (boxed) store.mark('board');
            return { ok: true, text: (before - store.banned.length) + ' ban(s) lifted' + (boxed ? ', strikes and penalty box cleared' : '') + '. Removed board entries do not come back (promote them from the audit log if needed).' };
        }
        case 'unlink': {
            // take a player's profile link off their rows (the runs stay)
            const kind = args[0];
            const value = args.slice(1).join(' ').trim();
            const use = 'usage: unlink id <run id (6+ hex characters)> | unlink name <display name>';
            if (kind === 'id') {
                if (!ID_RE.test(value)) return { ok: false, text: use };
                const hits = board.findEntry(store.board, value).map((h) => h.e).concat(findShadow(store, value).map((x) => x.entry));
                const ids = new Set(hits.map((e) => e.id));
                if (ids.size > 1) return { ok: false, text: 'That prefix matches ' + ids.size + ' runs; give more of the id.' };
                if (!ids.size) return { ok: false, text: 'No run with that id on the boards or in the shadow list.' };
                // every row of that player, not just this run's: the same link is on all of them
                const users = new Set(hits.map((e) => e.user));
                const n = stripLinks(store, (e) => users.has(e.user), now);
                return { ok: true, text: 'Took the link off ' + n + ' rows of that player. Published with the next round. (Their next run may bring it back: "ban link <link>" keeps it off.)' };
            }
            if (kind === 'name') {
                if (!value) return { ok: false, text: use };
                const lv = value.toLowerCase();
                const n = stripLinks(store, (e) => String(e.name || '').toLowerCase() === lv, now);
                return { ok: true, text: n ? 'Took the link off ' + n + ' rows named ' + value + '. Published with the next round. (Their next run may bring it back: "ban link <link>" keeps it off.)' : 'No rows named ' + value + ' carry a link.' };
            }
            return { ok: false, text: use };
        }
        case 'bans': {
            const b = store.banned;
            const box = Object.entries(store.board.penaltyBox).map(([k, v]) => 'penalty box ' + k + ' until ' + v);
            return { ok: true, data: { banned: b, penaltyBox: store.board.penaltyBox, strikes: store.board.strikes }, text: (b.length ? b.map((x) => x.kind + ' ' + x.value + '  since ' + x.since + '  ' + x.reason).join('\n') : 'No bans.') + (box.length ? '\n' + box.join('\n') : '') };
        }
        case 'stats': {
            const d = store.board;
            const count = (m) => Object.values(m).reduce((a, l) => a + l.length, 0);
            const s = {
                boards: Object.keys(d.top).length, topEntries: count(d.top),
                dailyDays: Object.keys(d.daily).length, dailyEntries: Object.values(d.daily).reduce((a, m) => a + count(m), 0),
                shadow: store.shadow.length, banned: store.banned.length, players: Object.keys(d.players || {}).length,
                strikes: Object.keys(d.strikes).length, penaltyBox: Object.keys(d.penaltyBox).length,
                spentTokens: Object.keys(d.usedTokens).length, updated: d.updated
            };
            Object.assign(s, ctx.extra && ctx.extra.stats ? ctx.extra.stats() : { server: 'not running (read from files)' });
            return { ok: true, data: s, text: Object.entries(s).map(([k, v]) => k.padEnd(14) + ' ' + (typeof v == 'object' ? JSON.stringify(v) : v)).join('\n') };
        }
        case 'counts': {
            // the public games and jumps (counts.js): a look, or a correction after somebody made numbers up
            if (!ctx.counts) return { ok: false, text: 'The server is not running; it keeps the counts.' };
            const use = 'usage: counts | counts set total <games> <jumps> | counts set today <games> <jumps>';
            if (args.length) {
                const n = args.slice(2).map((x) => (/^\d{1,12}$/.test(x) ? Number(x) : NaN));
                if (args[0] !== 'set' || !['total', 'today'].includes(args[1]) || n.length !== 2 || n.some(isNaN)) return { ok: false, text: use };
                ctx.counts.set(args[1], n[0], n[1], now);
            }
            const d = ctx.counts.data;
            const line = (name, x) => name.padEnd(12) + String(x.games).padStart(10) + ' games ' + String(x.jumps).padStart(12) + ' jumps';
            return {
                ok: true, data: d,
                text: [line('all time', d)].concat(Object.keys(d.days).sort().slice(-14).reverse().map((day) => line(day, d.days[day])),
                    'since ' + d.since + (args.length ? '. Changed; published with the next round.' : '')).join('\n')
            };
        }
        case 'publish': {
            if (!ctx.extra || !ctx.extra.publish) return { ok: false, text: 'The server is not running; it publishes when it starts.' };
            const r = await ctx.extra.publish();
            return { ok: r !== 'failed', text: 'publish: ' + r };
        }
        case 'reload': {
            if (!ctx.extra || !ctx.extra.reload) return { ok: false, text: 'The server is not running; it reads the config when it starts.' };
            return ctx.extra.reload();
        }
        case 'whitehat': {
            const name = args.join(' ').trim();
            if (!name || name.length > 40) return { ok: false, text: 'usage: whitehat <display name for the hall of fame>' };
            if (!store.board.whiteHats.some((w) => w.user === name)) store.board.whiteHats.push({ user: name, since: new Date(now).toISOString() });
            store.board.rev++;
            store.mark('board');
            return { ok: true, text: 'Added to the White Hat Hall of Fame: ' + name };
        }
        default:
            return { ok: false, text: 'unknown command' };
    }
}

module.exports = { run, lb };
