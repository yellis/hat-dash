#!/usr/bin/env node
/*
 * Hat Dash - hats the referee can prove.
 *
 *   node tools/hats-proof.js "HD1:...."                 verify, then list the hats the run proves
 *   node tools/hats-proof.js "HD1:...." 2026-12-24      ... with that date as the server's date
 *
 * A leaderboard row wears a hat only if the run itself earned it, and the
 * referee is the one who says so. After a replay has verified
 * (tools/verify.js), the run is played once more, in a fresh world of its own,
 * with the game's real hat code (play/js/hats.js, unchanged) watching. Then:
 *
 *   - Only the hats on PROVABLE count. play/js/hats.js also awards hats that
 *     depend on things a replay does not hold (the clock, what the player
 *     found earlier, cosmetic mods, the start year in Through the years), and
 *     in a referee's world some of those come out wrong (Tinkerer's Welding
 *     Mask). So the list is explicit, never "whatever the hat code awarded".
 *   - Festive Bobble Hat is not in the replay at all: it comes from the
 *     server's date (the hosted server's course token, or the time the
 *     GitHub-issue referee ran), passed in as opts.date. No date, no bobble.
 *   - Bot runs (the autopilot, the bot league) earn nothing, as on the page.
 *
 * Why a second pass and not the verifying one: verify() stays exactly as it
 * was, so no score and no verdict can change because of hats. The second pass
 * must end on the same tick with the same score, or it proves nothing.
 * It costs about one more simulation of the run.
 *
 * Output: hats, Wardrobe ids of the proven hats that have Wardrobe art, the
 * rarest first (RARITY); gameHats, every proven game hat id (for a result
 * card). See docs/LEADERBOARD.md, "Verified hats".
 */
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const sim = require(path.join(ROOT, 'play/js/sim.js'));
// the referee itself, loaded only when a run is played here: the hosted server
// uses the pure helpers below (withDate) and never loads game code
const referee = () => require('./verify.js');

/**
 * Game hats (play/js/hats.js ids) that one replay proves. Each is a pure
 * function of the replay; the ones marked "at least" count totals across runs
 * on the page, and one run that reaches the total alone proves them.
 */
const PROVABLE = [
    'first-hoof',     // any verified run
    'score-100', 'score-500',
    'score-1000',     // and not Arcade (relaxed): hats.js checks the run's gameplay mods
    'score-2000',     // the same
    'night-mode',     // the sky turned dark during the run
    'no-duck-300',    // no ducking in the replay
    'pennants-10',    // counted during the run
    'thrifty-hopper', // 500 points with 20 jumps or fewer
    'chaos-300',      // chaos in the replay's mods
    'boss-beaten',    // Arcade's boss (mods/relaxed.js), played out in the replay
    'touch-100',      // the touch flag is in the replay (and changes the course)
    'hat-not-found',  // exactly 404
    'hat-in-face',    // crashed in under 4.5 s
    'jumps-100',      // at least: 100 jumps in this run alone
    'speed-drop-25',  // at least: 25 speed drops in this run alone
    'time-30'         // at least: one run of 30 minutes
];

/** Festive Bobble Hat's game hat: proven by the server's date, not by the replay. */
const DATED = 'winter-bash';

/**
 * Game hat -> Wardrobe hat (wardrobe/hats.js, the hat whose `need` it is). Only
 * these can be drawn on a row. tests/unit/hats-proof.test.js checks this
 * against wardrobe/hats.js.
 */
const ART = {
    'hat-not-found': 'four-oh-four-fez',
    'score-2000': 'stratosphere-tiara',
    'thrifty-hopper': 'thrifty-hoppers-beret',
    'chaos-300': 'roll-the-dice-cap',
    'score-1000': 'four-digit-top-hat',
    'night-mode': 'moonlit-nightcap',
    'touch-100': 'thumb-runner-phone-hat',
    'winter-bash': 'festive-bobble-hat'
};

/** The Wardrobe's names for them (checked against wardrobe/hats.js by the tests), for messages. */
const NAMES = {
    'four-oh-four-fez': 'Four-Oh-Four Fez',
    'stratosphere-tiara': 'Stratosphere Tiara',
    'thrifty-hoppers-beret': "Thrifty Hopper's Beret",
    'roll-the-dice-cap': 'Roll-the-Dice Cap',
    'four-digit-top-hat': 'Four-Digit Top Hat',
    'moonlit-nightcap': 'Moonlit Nightcap',
    'thumb-runner-phone-hat': "Thumb-Runner's Phone Hat",
    'festive-bobble-hat': 'Festive Bobble Hat'
};

/** One line for the player: which hat the row wears, and what else the run proved. '' for none. */
function hatLine(hats) {
    if (!Array.isArray(hats) || !hats.length) return '';
    const more = hats.slice(1).map((h) => NAMES[h] || h);
    return 'Your row wears the ' + (NAMES[hats[0]] || hats[0]) + ', which this run earned' +
        (more.length ? ' (it also earned the ' + more.join(', the ') + ')' : '') + '.';
}

/**
 * Rarest first: a row shows the first of its hats. Exactly 404 is luck and
 * aim; 2000 under full rules is far past where most runs end; 500 points on
 * 20 jumps is a deliberate style; Chaos is a board few play; 1000 comes
 * after the sky turns (about 700); touch is half the players; the bobble hat
 * is every run in the season.
 */
const RARITY = [
    'four-oh-four-fez', 'stratosphere-tiara', 'thrifty-hoppers-beret', 'roll-the-dice-cap',
    'four-digit-top-hat', 'moonlit-nightcap', 'thumb-runner-phone-hat', 'festive-bobble-hat'
];

/** No hats for bot runs: on the page a run the bot played earns nothing (HatDash.runCounts). */
const NO_HATS_MODS = ['autopilot'];

/** The Winter Bash season, by the UTC date of `ms`: 16 December to 4 January. */
function inSeason(ms) {
    if (typeof ms != 'number' || !isFinite(ms)) return false;
    const d = new Date(ms), m = d.getUTCMonth(), day = d.getUTCDate();
    return (m === 11 && day >= 16) || (m === 0 && day <= 4);
}

/** Wardrobe ids of the given game hats that have art, rarest first. */
function wardrobeHats(gameHats) {
    const ids = gameHats.map((g) => ART[g]).filter(Boolean);
    return RARITY.filter((w) => ids.includes(w));
}

/**
 * Add the server's date to a proof from proveHats (the hosted server: the hat
 * pass runs in a child that never sees the course token). Returns a new
 * { hats, gameHats }. A bot run, or a pass that proved nothing, stays bare.
 */
function withDate(proof, date) {
    const game = proof && Array.isArray(proof.gameHats) ? proof.gameHats.filter((g) => PROVABLE.includes(g)) : [];
    if (!proof || proof.problem || proof.bot) return { hats: [], gameHats: [] };
    if (inSeason(date) && !game.includes(DATED)) game.push(DATED);
    return { hats: wardrobeHats(game), gameHats: game };
}

// runs inside the hat world: plays the replay with hats.js watching and hands back what it awarded
const PLAY = `(function (replay) {
    var res = HatDashSim.simulate(globalThis, replay);
    var earned = HatDash.hats ? Object.keys(HatDash.hats.earned()) : [];
    return JSON.stringify({ ok: res.ok, score: res.score, ticks: res.ticks, earned: earned });
})(JSON.parse(__replay))`;

/**
 * The hats one verified run proves.
 *   code   the replay code
 *   v      what verify(code) returned (must be ok)
 *   opts.date  the server's date for this run (ms since 1970), for Festive Bobble Hat
 * Returns { hats, gameHats } or, if the hat pass could not agree with the
 * verdict, { hats: [], gameHats: [], problem }. Never throws for a bad run.
 */
function proveHats(code, v, opts) {
    opts = opts || {};
    const none = (problem) => ({ hats: [], gameHats: [], problem });
    if (!v || !v.ok) return none('not verified');
    let replay;
    try { replay = sim.decode(code); } catch (e) { return none('does not decode'); }
    if (replay.mods.some((m) => NO_HATS_MODS.includes(m))) return { hats: [], gameHats: [], bot: true };
    let out;
    try {
        const g = referee().makeWorld(replay.mods);
        // the page knows the mod list (fair(): no unranked mod was playing); so does this world
        g.__index = read('mods/index.json');
        vm.runInContext('HatDash.modIndex = JSON.parse(__index); delete globalThis.__index;', g);
        vm.runInContext(read('play/js/hats.js'), g, { filename: 'hats.js' });
        g.__replay = JSON.stringify(replay);
        out = JSON.parse(vm.runInContext(PLAY, g, { filename: 'hats-proof.js' }));
    } catch (e) {
        return none('the hat pass failed (' + String(e && e.message || e).slice(0, 200) + ')');
    }
    // the same run, or nothing: hats are only proven by the run that was verified
    if (!out.ok || out.score !== v.score || out.ticks !== v.ticks) return none('the hat pass did not end as the verified run did');
    return withDate({ gameHats: PROVABLE.filter((id) => out.earned.includes(id)) }, opts.date);
}

/** verify(code), and for a run that verifies, the hats it proves (hats, gameHats). verify's own fields are untouched. */
function verifyWithHats(code, opts) {
    const v = referee().verify(code);
    if (!v.ok) return v;
    const h = proveHats(code, v, opts);
    const out = Object.assign({}, v, { hats: h.hats, gameHats: h.gameHats });  // (h.bot is not passed on)
    if (h.problem) out.hatsProblem = h.problem;
    return out;
}

module.exports = { proveHats, verifyWithHats, withDate, hatLine, inSeason, wardrobeHats, PROVABLE, ART, NAMES, RARITY, DATED, NO_HATS_MODS };

if (require.main === module) {
    const [code, day] = process.argv.slice(2);
    if (!code) {
        console.error('usage: node tools/hats-proof.js "<replay code>" [YYYY-MM-DD]');
        process.exit(2);
    }
    const date = day ? Date.parse(day + 'T12:00:00Z') : Date.now();
    const v = verifyWithHats(code, { date });
    console.log(JSON.stringify(v, null, 2));
    process.exit(v.ok ? 0 : 1);
}
