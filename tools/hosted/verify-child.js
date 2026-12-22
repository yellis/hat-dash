'use strict';
/*
 * The referee in its own process. Spawned by pool.js with an EMPTY
 * environment and a memory cap: it never sees the server's secret, config,
 * data files or private judge, and nothing it does can block the server.
 *
 * Replays are data, but they run through the engine and gameplay mods inside
 * tools/verify.js's vm worlds; a vm context is not a security boundary, so
 * this process is where that code lives. (It runs as the same system user as
 * the server: see docs/LEADERBOARD.md, Hosted mode, for what that means.)
 *
 * Optionally (only when a private judge is installed) it plays the run once
 * more, inside a fresh world, to measure at every jump press how far away the
 * next obstacle was. That pass decides nothing.
 *
 * Then, for a run that verified, the hat pass (tools/hats-proof.js): the run
 * once more with the game's hat code watching, to name the hats it proves.
 * That pass changes no verdict either; the server adds Festive Bobble Hat
 * from the course token's date.
 *
 * IPC: { id, code, trace } -> { id, out: { verify, reactions, hats: { hats, gameHats } } | { error } }
 */
const vm = require('vm');
const { verify, makeWorld } = require('../verify.js');
const { proveHats } = require('../hats-proof.js');

// runs INSIDE the world: the replay goes in as text and the result comes out as text
const TRACE = `(function (replay) {
    var r = HatDashSim.prepare(globalThis, replay.seed, replay.touchMode);
    var inputs = replay.inputs, out = [], i = 0;
    while (!r.crashed && r.tick <= replay.ticks) {
        while (i < inputs.length && inputs[i] === r.tick) {
            if (inputs[i + 1] === 'J') {
                var nose = r.tRex.xPos + r.tRex.config.WIDTH, next = null;
                for (var k = 0; k < r.horizon.obstacles.length; k++) {
                    var o = r.horizon.obstacles[k];
                    if (o.xPos + o.width > r.tRex.xPos) { next = o; break; }
                }
                var dist = next ? Math.round(next.xPos - nose) : null;
                out.push({ tick: r.tick, dist: dist,
                    ticksToContact: next && r.currentSpeed > 0 ? Math.round(dist / r.currentSpeed * 10) / 10 : null,
                    speed: Math.round(r.currentSpeed * 100) / 100 });
            }
            r.input(inputs[i + 1]);
            i += 2;
        }
        r.step(Runner.TICK_MS);
    }
    return JSON.stringify(out);
})(JSON.parse(__trace))`;

function reactionTrace(code) {
    const g = makeWorld([]);
    // decode inside the world as well, with the world's own sim.js
    g.__code = code;
    const replayText = vm.runInContext('JSON.stringify(HatDashSim.decode(__code))', g);
    delete g.__code;
    const replay = JSON.parse(replayText);
    if (replay.mods.length) {
        // a world with the run's mods (makeWorld checks them again)
        const w = makeWorld(replay.mods);
        w.__trace = replayText;
        return JSON.parse(vm.runInContext(TRACE, w));
    }
    g.__trace = replayText;
    return JSON.parse(vm.runInContext(TRACE, g));
}

process.on('message', (job) => {
    let out;
    try {
        const v = verify(job.code);
        out = { verify: v };
        if (v.ok && job.trace) {
            try { out.reactions = reactionTrace(job.code); } catch (e) { out.reactions = null; }
        }
        if (v.ok) {
            // no date here: the child never sees the course token (the server adds the dated hat)
            try { out.hats = proveHats(job.code, v, {}); } catch (e) { out.hats = null; }
        }
    } catch (e) {
        out = { error: String(e && e.message || e) };
    }
    process.send({ id: job.id, out });
});
process.on('disconnect', () => process.exit(0));
