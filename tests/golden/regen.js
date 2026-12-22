#!/usr/bin/env node
/*
 * Hat Dash - makes the golden replays (tests/golden/replays.json).
 *
 *   node tests/golden/regen.js --add        add cases for ranked mods that have none yet (a new mod).
 *                                           Never touches an existing case. This is the normal one.
 *   node tests/golden/regen.js --mod <id>   re-record every case that uses mod <id>, keep the rest
 *                                           (the mod's rules were changed on purpose, see below)
 *   node tests/golden/regen.js              re-record EVERYTHING (only with an ENGINE_VERSION bump)
 *
 * A golden replay is a replay code recorded once, from the engine as it was,
 * by the built-in autopilot bot at a fixed seed. tests/golden/golden.test.js
 * plays every one of them again through the referee and expects the very same
 * crash tick and score. If an engine or mod change makes one of them play out
 * differently, then real players' codes on the leaderboards would stop
 * verifying in the same way: that is what the goldens exist to catch.
 *
 * So re-recording a golden is NOT a way to make the test pass. It is only
 * legitimate when you have decided that old replays may break:
 *   - with a Runner.ENGINE_VERSION bump (docs/ARCHITECTURE.md, "Changing the
 *     engine without breaking replays"): then re-record everything;
 *   - for a gameplay mod whose rules you changed deliberately: re-record that
 *     mod's cases with --mod. Every score on that mod's boards stops
 *     verifying; say so in the pull request.
 *
 * Deterministic: the same engine and mods give byte-for-byte the same file.
 * This script writes a file; it is not one of the test steps.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..', '..');
const FILE = path.join(__dirname, 'replays.json');
const { makeWorld, verify, countPresses, BOT_RETIRE_TICKS } = require(path.join(ROOT, 'tools', 'verify.js'));
const sim = require(path.join(ROOT, 'play', 'js', 'sim.js'));
const { dailySeed } = require(path.join(ROOT, 'tools', 'leaderboard.js'));

const SECOND = 60; // ticks
// the long run: the bot league's baseline on a fixed day (as in verify.js --selftest)
const DAILY = '2026-01-15';

/** Ranked gameplay mods, exactly as the referee decides (tools/verify.js). */
function rankedMods() {
    const index = JSON.parse(fs.readFileSync(path.join(ROOT, 'mods', 'index.json'), 'utf8'));
    return index.filter((m) => m.gameplay && m.ranked !== false).map((m) => m.id).sort();
}

/** A seed from a case's name (FNV-1a), so a case gets the same course whatever order it is made in. */
function seedOf(name) {
    let h = 0x811c9dc5;
    for (let i = 0; i < name.length; i++) {
        h ^= name.charCodeAt(i);
        h = Math.imul(h, 0x01000193) >>> 0;
    }
    return h;
}

/** The case for one ranked mod on its own (what --add makes). */
function modSpec(id) {
    return { name: 'mod ' + id, mods: [id], touch: false, seconds: 45, quick: true };
}

/**
 * Every case, for the ranked mods there are. Names are the identity of a case:
 * keep them stable. Combinations whose mods are not all ranked are left out.
 */
function specs(ranked) {
    const list = [
        { name: 'classic, no input', mods: [], touch: false, seconds: 0, idle: true, quick: true },
        { name: 'classic 20 s', mods: [], touch: false, seconds: 20, quick: true },
        { name: 'classic 1 min', mods: [], touch: false, seconds: 60 },
        { name: 'classic 3 min', mods: [], touch: false, seconds: 180 },
        { name: 'touch 30 s', mods: [], touch: true, seconds: 30, quick: true },
        { name: 'touch 90 s', mods: [], touch: true, seconds: 90 }
    ];
    for (const id of ranked) list.push(modSpec(id));
    const combos = [
        // pairs and triples the leaderboard takes; chaos + crescendo once interacted badly
        [['moon', 'nine-lives'], false, true],
        [['chaos', 'crescendo'], false],
        [['hard-hat', 'moon'], false],
        [['autopilot', 'chaos'], false],
        [['crescendo', 'relaxed'], false],
        [['hard-hat', 'moon', 'nine-lives'], false],
        [['chaos', 'crescendo', 'nine-lives'], false],
        [['autopilot', 'hard-hat', 'relaxed'], false],
        [['moon'], true],
        [['chaos', 'nine-lives'], true]
    ];
    for (const [mods, touch, quick] of combos) {
        if (!mods.every((m) => ranked.includes(m))) continue;
        const sorted = mods.slice().sort();
        list.push({ name: (touch ? 'touch ' : 'mods ') + sorted.join('+'), mods: sorted, touch, seconds: 40, quick: !!quick });
    }
    if (ranked.includes('relaxed')) {
        // long enough for Arcade's boss (mods/relaxed.js: at 1050 points, about 70 s in) and its whole fight
        list.push({ name: 'arcade boss 100 s', mods: ['relaxed'], touch: false, seconds: 100 });
        list.push({ name: 'touch arcade boss 100 s', mods: ['relaxed'], touch: true, seconds: 100 });
        // Arcade's gears (Right / Left: inputs F and S): up, down twice, up again
        list.push({ name: 'arcade gears 60 s', mods: ['relaxed'], touch: false, seconds: 60, quick: true,
            shifts: [[10, 'F'], [25, 'S'], [32, 'S'], [45, 'F']] });
        // fast gear from the start: past a lap (2100 points) and on to the Hat Tyrant's return at 3150
        list.push({ name: 'arcade fast gear, lap 2 boss', mods: ['relaxed'], touch: false, seconds: 130,
            shifts: [[3, 'F']] });
    }
    if (ranked.includes('autopilot')) {
        list.push({ name: 'autopilot daily ' + DAILY + ', ten minutes', mods: ['autopilot'], touch: false, daily: DAILY });
    }
    return list;
}

/**
 * The referee's bot (tools/verify.js botPlay), with a touch-screen flag and an
 * "idle" bot that never presses anything, and Arcade's gear shifts at set
 * seconds (spec.shifts: [[second, 'F' or 'S'], ...]). Plays `seconds`, then lets go of
 * the keys and runs into the next obstacle (the referee only takes runs that
 * end in a crash).
 */
function play(spec) {
    const seed = spec.daily ? dailySeed(spec.daily) : seedOf(spec.name);
    const g = makeWorld(spec.mods);
    if (!g.HatDash.mods.autopilot) vm.runInContext(fs.readFileSync(path.join(ROOT, 'mods', 'autopilot.js'), 'utf8'), g, { filename: 'autopilot.js' });
    const brain = g.HatDash.mods.autopilot.brain;
    const r = sim.prepare(g, seed >>> 0, spec.touch);
    const retire = spec.daily ? BOT_RETIRE_TICKS : spec.seconds * SECOND;
    while (!r.crashed && r.tick < retire + 60 * SECOND) {
        if (!spec.idle && r.tick < retire) {
            const a = brain.decide(brain.snapshot(r, g.Runner.internals, g.Runner.TICK_MS));
            if (a) r.input(a);
            for (const [sec, type] of spec.shifts || []) if (r.tick == sec * SECOND) r.input(type);
        }
        r.step(g.Runner.TICK_MS);
    }
    if (!r.crashed) throw new Error(spec.name + ': still running a minute after the bot let go');
    const res = r.lastResult;
    res.mods = spec.mods.slice();
    const code = sim.encode(res);
    const v = verify(code);
    if (!v.ok) throw new Error(spec.name + ': the recorded code does not verify (' + v.reason + ')\n' + code);
    const c = {
        name: spec.name, mods: spec.mods, touch: spec.touch, seed: seed >>> 0,
        score: res.score, ticks: res.ticks, inputs: countPresses(res.inputs || []), code
    };
    if (spec.quick) c.quick = true;
    return c;
}

function write(engineVersion, cases) {
    const data = {
        engineVersion,
        generatedWith: 'node tests/golden/regen.js: the built-in autopilot bot (as tools/verify.js botPlay) at fixed seeds. ' +
            'Do not edit by hand. When regenerating is legitimate: docs/TESTING.md',
        cases
    };
    fs.writeFileSync(FILE, JSON.stringify(data, null, 2) + '\n');
}

const LOUD = [
    '',
    '  ******************************************************************',
    '  *  Re-recording golden replays.                                  *',
    '  *                                                                *',
    '  *  This is only right if you MEANT old replays to stop working:  *',
    '  *   - Runner.ENGINE_VERSION was bumped (docs/ARCHITECTURE.md), *',
    '  *     or                                                         *',
    '  *   - a mod\'s rules were changed on purpose, and every score on  *',
    '  *     that mod\'s boards will stop verifying.                     *',
    '  *                                                                *',
    '  *  If a golden test failed and you did not mean to change how    *',
    '  *  the game plays, do not re-record: undo the change that made   *',
    '  *  it fail. See docs/TESTING.md.                                 *',
    '  ******************************************************************',
    ''
].join('\n');

function main() {
    const args = process.argv.slice(2);
    const engineVersion = makeWorld([]).Runner.ENGINE_VERSION;
    const ranked = rankedMods();
    const old = fs.existsSync(FILE) ? JSON.parse(fs.readFileSync(FILE, 'utf8')) : null;
    const byName = new Map((old ? old.cases : []).map((c) => [c.name, c]));

    if (args[0] === '--add') {
        if (!old) return fail('no tests/golden/replays.json yet: run `node tests/golden/regen.js` once to make it');
        if (old.engineVersion !== engineVersion) {
            return fail('the file was made with ENGINE_VERSION ' + old.engineVersion + ' and the engine is ' + engineVersion +
                ': --add will not mix the two. See docs/TESTING.md.');
        }
        const covered = new Set(old.cases.flatMap((c) => c.mods));
        const missing = ranked.filter((id) => !covered.has(id));
        if (!missing.length) {
            console.log('every ranked mod already has a golden case; nothing added');
            return;
        }
        const cases = old.cases.slice();
        for (const id of missing) {
            const c = play(modSpec(id));
            cases.push(c);
            console.log('  + ' + c.name + ': ' + c.score + ' points, ' + c.ticks + ' ticks');
        }
        write(engineVersion, cases);
        console.log('added ' + missing.length + ' case(s); the existing ' + old.cases.length + ' are unchanged');
        return;
    }

    if (args[0] === '--mod') {
        const id = args[1];
        if (!id || !ranked.includes(id)) return fail('usage: --mod <id>, where <id> is a ranked gameplay mod in mods/index.json');
        if (!old) return fail('no tests/golden/replays.json yet');
        if (old.engineVersion !== engineVersion) return fail('ENGINE_VERSION changed: re-record everything instead (no arguments)');
        console.log(LOUD);
        const want = specs(ranked).filter((s) => s.mods.includes(id));
        const cases = old.cases.filter((c) => !c.mods.includes(id));
        for (const s of want) cases.push(play(s));
        // keep the file's order stable: the order specs() gives, unknown (older) names at the end
        const order = new Map(specs(ranked).map((s, i) => [s.name, i]));
        cases.sort((a, b) => (order.has(a.name) ? order.get(a.name) : 1e9) - (order.has(b.name) ? order.get(b.name) : 1e9));
        write(engineVersion, cases);
        report(byName, cases.filter((c) => c.mods.includes(id)));
        console.log('\nre-recorded ' + want.length + ' case(s) that use "' + id + '". Every score on that mod\'s boards stops verifying: say so in the pull request.');
        return;
    }

    if (args.length) return fail('usage: node tests/golden/regen.js [--add | --mod <id>]   (docs/TESTING.md)');

    if (old) {
        console.log(LOUD);
        if (old.engineVersion === engineVersion) {
            console.log('  NOTE: ENGINE_VERSION is still ' + engineVersion + '. If codes change below, either bump it or undo the change.\n');
        }
    }
    const cases = specs(ranked).map(play);
    write(engineVersion, cases);
    if (old) report(byName, cases);
    console.log('\nwrote ' + cases.length + ' golden cases (ENGINE_VERSION ' + engineVersion + ', ' + ranked.length + ' ranked mods: ' + ranked.join(', ') + ')');
}

/** Which cases came out different from before. */
function report(byName, cases) {
    let changed = 0;
    for (const c of cases) {
        const was = byName.get(c.name);
        if (!was) console.log('  + ' + c.name + ' (new)');
        else if (was.code !== c.code) {
            changed++;
            console.log('  ~ ' + c.name + ': was ' + was.score + ' points / ' + was.ticks + ' ticks, now ' + c.score + ' / ' + c.ticks);
        }
    }
    console.log(changed ? '\n' + changed + ' case(s) now play out differently.' : '\nno existing case changed.');
}

function fail(msg) {
    console.error(msg);
    process.exitCode = 1;
}

main();
