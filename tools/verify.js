#!/usr/bin/env node
/*
 * Hat Dash - the referee.
 *
 *   node tools/verify.js "HD1:...."        verify one replay code
 *   node tools/verify.js --bot [seed]      let a simple bot play, print its replay code
 *   node tools/verify.js --selftest        bot plays 25 games, each must verify
 *
 * A replay code is never trusted: the run is played again, tick by tick,
 * through the real engine (play/js/engine.js) with a fake canvas. If the
 * unicorn does not crash on exactly the tick the code says, with exactly the
 * score the code says, the code is rejected.
 *
 * No dependencies. Each verification gets a fresh VM context.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const sim = require(path.join(ROOT, 'play/js/sim.js'));

// when the autopilot clocks off (mods/autopilot.js RETIRE_TICKS): ten minutes.
// A bot-league run has to last at least this long to place.
const BOT_RETIRE_TICKS = 60 * 60 * 10;

const SOURCES = {
    sim: read('play/js/sim.js'),
    engine: read('play/js/engine.js'),
    mods: read('play/js/mods.js')
};

/** Mods the leaderboard accepts. A gameplay mod has to be listed in mods/index.json. */
function modIndex() {
    return JSON.parse(read('mods/index.json'));
}

/*
 * A world is a fresh VM context with its OWN built-ins (Math, Date, JSON, ...)
 * and nothing from this process in it: the fake page, the console stub and
 * the simulation loop are all created inside the context. A mod that patches
 * Math.round only changes its own world, and no object in a world leads back
 * to `process` (an object from this realm would: x.constructor.constructor is
 * then this realm's Function). A VM context is still not a security boundary
 * against a determined attacker (engine bugs): mods are reviewed, and the
 * referee runs without secrets (see .github/workflows/leaderboard.yml).
 */
const IN_WORLD = 'var console = { log: function () { }, info: function () { }, warn: function () { }, error: function () { }, debug: function () { } };\n' +
    'HatDashSim.installFakeDom(globalThis);';

function makeWorld(modIds) {
    const g = vm.createContext({});
    vm.runInContext(SOURCES.sim, g, { filename: 'sim.js' });
    vm.runInContext(IN_WORLD, g, { filename: 'world.js' });
    vm.runInContext(SOURCES.engine, g, { filename: 'engine.js' });
    vm.runInContext(SOURCES.mods, g, { filename: 'mods.js' });
    const index = modIndex();
    for (const id of modIds || []) {
        const entry = index.find((m) => m.id === id);
        if (!entry) throw new Error('unknown mod: ' + id);
        if (!entry.gameplay) throw new Error('mod "' + id + '" is cosmetic and does not belong in a replay code');
        if (entry.ranked === false) throw new Error('mod "' + id + '" is not allowed on the leaderboard');
        vm.runInContext(read('mods/' + id + '.js'), g, { filename: id + '.js' });
        vm.runInContext('HatDash.enableMod(' + JSON.stringify(id) + ')', g);
    }
    return g;
}

/** Play a replay inside its world: the replay goes in as text, so no object of ours is handed to mod code. */
function simulateIn(g, replay) {
    g.__replay = JSON.stringify(replay);
    try {
        // the result is copied out as text too
        return JSON.parse(vm.runInContext('JSON.stringify(HatDashSim.simulate(globalThis, JSON.parse(__replay)))', g));
    } finally {
        delete g.__replay;
    }
}

/** Presses (jump J, duck D) in a decoded replay's inputs ([tick, type, tick, type, ...]). */
function countPresses(inputs) {
    let n = 0;
    for (let i = 1; i < inputs.length; i += 2) if (inputs[i] === 'J' || inputs[i] === 'D') n++;
    return n;
}

function verify(code) {
    let replay;
    try {
        replay = sim.decode(code);
    } catch (e) {
        return { ok: false, reason: e.message };
    }
    const sorted = replay.mods.slice().sort();
    if (sorted.join() !== replay.mods.join() || new Set(sorted).size !== sorted.length) {
        return { ok: false, reason: 'mods must be sorted and unique' };
    }
    let g;
    try {
        g = makeWorld(replay.mods);
    } catch (e) {
        return { ok: false, reason: e.message };
    }
    let res;
    try {
        res = simulateIn(g, replay);
    } catch (e) {
        return { ok: false, reason: 'the replay crashed the game (' + String(e && e.message || e).slice(0, 200) + ')' };
    }
    return {
        ok: res.ok,
        reason: res.reason,
        score: res.score,
        ticks: res.ticks,
        jumps: res.jumps,
        // key presses (J and D) in the replay that was just played back: what
        // the bot league ranks by (fewest wins). Releases (j, d) do not count.
        inputs: countPresses(replay.inputs),
        seconds: res.ticks != null ? Math.round(res.ticks / 60 * 100) / 100 : undefined,
        seed: replay.seed,
        touchMode: replay.touchMode,
        mods: replay.mods,
        // touch-screen courses have no low pennants: their own boards (as in tools/leaderboard.js)
        category: (replay.mods.join('+') || 'classic') + (replay.touchMode ? '@touch' : '')
    };
}

/**
 * The bot from the autopilot mod (mods/autopilot.js), in the spirit of the
 * ones posted to Meta in December 2020 (Panda, SPArcheon, iBug), but with a
 * look-ahead: it simulates the next 1.5 seconds and picks wait / jump /
 * short hop / speed-drop. Used to produce replay codes for testing.
 * The mod file is only registered here, not enabled, so the replay's mod
 * list is exactly modIds.
 *
 * It rarely crashes on its own, so after maxTicks (default 10 minutes) it
 * lets go of the keys and runs into the next obstacle: the referee only
 * accepts runs that end in a crash.
 *
 * Your own bot (the bot league, "The Lazy League", see docs/LEADERBOARD.md):
 * pass decide(runner, world) as the fourth argument. It is called at the
 * start of every tick until maxTicks and returns '' or one input
 * ('J' jump, 'j' release jump, 'D' duck/drop, 'd' release duck). `world` is
 * the VM context (world.Runner.internals, and world.HatDash.mods.autopilot.brain
 * if you want to start from the built-in one). Your bot runs inside the same
 * engine the referee uses, so whatever it does is a replay that verifies.
 */
function botPlay(seed, modIds, maxTicks, decide) {
    const g = makeWorld(modIds);
    if (!g.HatDash.mods.autopilot) {
        vm.runInContext(read('mods/autopilot.js'), g, { filename: 'autopilot.js' });
    }
    const brain = g.HatDash.mods.autopilot.brain;
    const think = decide ? () => decide(r, g) : () => brain.decide(brain.snapshot(r, g.Runner.internals, g.Runner.TICK_MS));
    const r = sim.prepare(g, seed >>> 0, false);
    const retire = maxTicks || BOT_RETIRE_TICKS;
    while (!r.crashed && r.tick < retire + 60 * 60) {
        if (r.tick < retire) {
            const a = think();
            if (a) r.input(a);
        }
        r.step(g.Runner.TICK_MS);
    }
    if (!r.crashed) r.gameOver(); // still running: this code will not verify
    const res = r.lastResult;
    res.mods = (modIds || []).slice().sort();
    return { code: sim.encode(res), score: res.score, ticks: res.ticks, inputs: countPresses(res.inputs || []) };
}

module.exports = { verify, botPlay, makeWorld, countPresses, BOT_RETIRE_TICKS };

if (require.main === module) {
    const args = process.argv.slice(2);
    if (args[0] === '--bot') {
        const seed = args[1] ? Number(args[1]) : Math.floor(Math.random() * 2 ** 32);
        const mods = args[2] ? args[2].split(',') : [];
        const out = botPlay(seed, mods);
        console.error('bot scored ' + out.score + ' in ' + out.ticks + ' ticks');
        console.log(out.code);
    } else if (args[0] === '--lazy') {
        // the bot league's baseline: the built-in autopilot on a day's daily
        // course (keyboard), ten minutes. Beat its input count with your own bot.
        const day = args[1] || new Date().toISOString().slice(0, 10);
        if (!/^\d{4}-\d\d-\d\d$/.test(day)) { console.error('usage: --lazy [YYYY-MM-DD]'); process.exit(2); }
        const { dailySeed } = require('./leaderboard.js');
        const out = botPlay(dailySeed(day), ['autopilot']);
        console.error('the autopilot on the daily course for ' + day + ': ' + out.inputs + ' inputs, ' +
            out.score + ' points, ' + out.ticks + ' ticks (' + (out.ticks >= BOT_RETIRE_TICKS ? 'lasted the ten minutes' : 'did NOT last the ten minutes') + ')');
        console.log(out.code);
    } else if (args[0] === '--selftest') {
        let best = 0, hatted = 0;
        for (let seed = 1; seed <= 25; seed++) {
            // the bot plays 90 seconds, then lets go and crashes
            const out = botPlay(seed * 7919, [], 60 * 90);
            const v = verify(out.code);
            if (!v.ok) {
                console.error('FAIL seed ' + seed + ': ' + v.reason + '\n' + out.code);
                process.exit(1);
            }
            // a tampered copy must not verify
            const forged = out.code.replace(/^(HD1:[^:]+:\d+:)(\d+)/, (m, a, s) => a + (Number(s) + 1));
            if (verify(forged).ok) {
                console.error('FAIL: forged score was accepted\n' + forged);
                process.exit(1);
            }
            best = Math.max(best, out.score);
            // the hat pass (tools/hats-proof.js) runs after the verdict and must not change it
            const vh = require('./hats-proof.js').verifyWithHats(out.code, {});
            const strip = (x) => JSON.stringify(Object.assign({}, x, { hats: undefined, gameHats: undefined, hatsProblem: undefined }));
            if (strip(vh) !== strip(v) || vh.hatsProblem) {
                console.error('FAIL seed ' + seed + ': the hat pass changed the verdict or disagreed with it (' + (vh.hatsProblem || 'fields differ') + ')\n' + out.code);
                process.exit(1);
            }
            hatted += vh.hats.length ? 1 : 0;
        }
        console.log('selftest ok: 25 bot games verified, 25 forgeries rejected (best bot score ' + best + '); ' +
            'the hat pass changed no verdict (' + hatted + ' of 25 runs proved a hat with Wardrobe art)');

        // every ranked gameplay mod: 20 short bot games each must verify, and
        // (except for autopilot, which changes no rules) the same inputs
        // must not verify with the mod removed from the code
        const ranked = modIndex().filter((m) => m.gameplay && m.ranked !== false);
        for (const m of ranked) {
            let modBest = 0;
            for (let seed = 1; seed <= 20; seed++) {
                const out = botPlay(seed * 104729, [m.id], 60 * 30);
                const v = verify(out.code);
                if (!v.ok) {
                    console.error('FAIL mod ' + m.id + ' seed ' + seed + ': ' + v.reason + '\n' + out.code);
                    process.exit(1);
                }
                if (m.id !== 'autopilot' && seed <= 3) {
                    const stripped = out.code.replace(/^((?:[^:]*:){5})[^:]*/, '$1');
                    if (verify(stripped).ok) {
                        console.error('FAIL: mod ' + m.id + ' made no difference to\n' + out.code);
                        process.exit(1);
                    }
                }
                modBest = Math.max(modBest, out.score);
            }
            console.log('selftest ok: mod ' + m.id + ', 20 bot games verified (best ' + modBest + ')');
        }

        // every pair and triple of ranked mods (the leaderboard takes up to 3):
        // mods can interact (chaos + crescendo once ended runs in a way the
        // replay did not record). 2 courses each, 50 seconds of bot play.
        const ids = ranked.map((m) => m.id).sort();
        const combos = [];
        for (let a = 0; a < ids.length; a++) {
            for (let b = a + 1; b < ids.length; b++) {
                combos.push([ids[a], ids[b]]);
                for (let c = b + 1; c < ids.length; c++) combos.push([ids[a], ids[b], ids[c]]);
            }
        }
        for (const mods of combos) {
            for (let seed = 1; seed <= 2; seed++) {
                const out = botPlay(seed * 104729, mods, 60 * 50);
                const v = verify(out.code);
                if (!v.ok) {
                    console.error('FAIL mods ' + mods.join('+') + ' seed ' + seed * 104729 + ': ' + v.reason + '\n' + out.code);
                    process.exit(1);
                }
            }
        }
        console.log('selftest ok: ' + combos.length + ' combinations of 2 and 3 ranked mods, 2 bot games each');

        // isolation: what one world does to its built-ins stays in that world,
        // and nothing in a world leads back to this process
        const probe = botPlay(4242, [], 60 * 20).code;
        const g = makeWorld([]);
        let escaped;
        try {
            escaped = vm.runInContext(
                'Math.round = function () { return 7; }; Math.floor = Math.round; JSON.parse = null;' +
                'var leaks = [];' +
                '[console.log, document.addEventListener, Runner, HatDash.registerMod, HatDashSim.simulate].forEach(function (f) {' +
                '  try { var p = f.constructor("return typeof process")(); if (p !== "undefined") leaks.push(p); } catch (e) { }' +
                '});' +
                'leaks.length ? "process reachable" : ""', g);
        } catch (e) {
            escaped = 'threw: ' + e.message;
        }
        if (escaped) {
            console.error('FAIL: isolation: ' + escaped);
            process.exit(1);
        }
        if (Math.round(1.6) !== 2 || typeof JSON.parse != 'function' || !verify(probe).ok) {
            console.error('FAIL: isolation: a world poisoned the referee\'s own built-ins');
            process.exit(1);
        }
        console.log('selftest ok: a world that rewrites Math/JSON changes nothing outside it, and cannot reach process');

        // the bot league (The Lazy League): daily course, the full ten minutes,
        // fewest inputs wins (counted from the verified replay), ties to the
        // earlier one; an outside bot's replay verifies in the bot category
        const lb = require('./leaderboard.js');
        const fail = (m) => { console.error('FAIL: bot league: ' + m); process.exit(1); };
        const day = '2026-01-15', now = new Date(day + 'T12:00:00Z'), dseed = lb.dailySeed(day);
        const retire = makeWorld([]);
        vm.runInContext(read('mods/autopilot.js'), retire, { filename: 'autopilot.js' });
        if (retire.HatDash.mods.autopilot.brain.RETIRE_TICKS !== BOT_RETIRE_TICKS) fail('mods/autopilot.js and tools/verify.js disagree on when the bot retires');
        const base = botPlay(dseed, ['autopilot']);
        // "your own bot": the built-in one plus one needless duck at the start
        // (the same course and crash, so only the inputs tell the runs apart)
        const fussy = botPlay(dseed, ['autopilot'], 0, (r, w) => {
            if (r.tick === 5) return 'D';
            const b = w.HatDash.mods.autopilot.brain;
            return b.decide(b.snapshot(r, w.Runner.internals, w.Runner.TICK_MS));
        });
        const vb = verify(base.code), vf = verify(fussy.code);
        if (!vb.ok || !vf.ok) fail('replays do not verify: ' + (vb.reason || vf.reason));
        if (vb.ticks < BOT_RETIRE_TICKS) fail('the autopilot did not last ten minutes on ' + day);
        if (vf.inputs !== vb.inputs + 1) fail('input count ' + vf.inputs + ' vs ' + vb.inputs);
        const data = lb.empty();
        const r1 = lb.referee(data, 'fussy-bot', fussy.code, 1, now, []);
        const r2 = lb.referee(data, 'lazy-bot', base.code, 2, new Date(now.getTime() + 60000), []);
        if (!r1.ok || !r2.ok) fail('not accepted: ' + (r1.ok ? r2 : r1).message);
        const board = data.daily[day].autopilot;
        if (board.map((e) => e.user).join() !== 'lazy-bot,fussy-bot' || board[0].inputs !== vb.inputs) fail('ranked wrong: ' + JSON.stringify(board.map((e) => [e.user, e.inputs])));
        if (data.top.autopilot[0].user !== 'lazy-bot') fail('all-time bot board ranked wrong');
        if (lb.referee(data, 'thief', base.code, 3, now, []).ok) fail('the same run was counted twice');
        const short = botPlay(dseed, ['autopilot'], 60 * 20);
        const rs = lb.referee(data, 'quitter', short.code, 4, now, []);
        if (rs.ok || !/ten minutes/.test(rs.message) || data.strikes.quitter) fail('a run under ten minutes: ' + rs.message);
        const elsewhere = botPlay(dseed + 1, ['autopilot'], 60 * 20);
        const re = lb.referee(data, 'wanderer', elsewhere.code, 5, now, []);
        if (re.ok || !/daily course/.test(re.message)) fail('a run off the daily course: ' + re.message);
        const tie = lb.insert([{ user: 'a', score: 9, inputs: 7, at: '2026-01-15T10:00:00Z' }], { user: 'b', score: 99, inputs: 7, at: '2026-01-15T09:00:00Z' }, 25);
        if (tie.list.map((e) => e.user).join() !== 'b,a') fail('ties must go to the earlier submission');
        if (lb.insert(tie.list, { user: 'c', score: 1, inputs: 8, at: '2026-01-15T08:00:00Z' }, 2).rank !== null) fail('more inputs placed on a full board');
        console.log('selftest ok: bot league: autopilot baseline ' + vb.inputs + ' inputs on ' + day + ', an outside bot\'s replay verifies, ' +
            'fewest inputs ranks first, runs under ten minutes or off the daily course do not place');
    } else if (args[0]) {
        const v = verify(args[0]);
        console.log(JSON.stringify(v, null, 2));
        process.exit(v.ok ? 0 : 1);
    } else {
        console.error('usage: node tools/verify.js "<replay code>" | --bot [seed] [mods] | --selftest');
        process.exit(2);
    }
}
