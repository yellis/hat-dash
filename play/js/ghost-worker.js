/*
 * Hat Dash - re-runs a replay code off the main thread, with the same engine
 * the page uses. Used for ghosts and for the "Is Game Suspect" console line.
 *
 * postMessage({ code: 'HD1:...', trace: true })
 *   -> { ok, reason, score, ticks, trace: [yPos, ducking, ...], points: [score, ...] }
 */
/* global importScripts, HatDashSim, HatDash */
importScripts('sim.js');
HatDashSim.installFakeDom(self);
importScripts('engine.js', 'mods.js');

var loaded = {};

self.onmessage = function (e) {
    var out;
    try {
        var replay = HatDashSim.decode(e.data.code);
        replay.mods.forEach(function (id) {
            if (!loaded[id]) {
                importScripts('../../mods/' + id + '.js');
                loaded[id] = true;
            }
            HatDash.enableMod(id);
        });
        out = HatDashSim.simulate(self, replay, { trace: !!e.data.trace });
    } catch (err) {
        out = { ok: false, reason: String(err && err.message || err) };
    }
    self.postMessage(out);
};
