/*
 * Hat Dash - replay codes and headless simulation.
 *
 * Works in three places:
 *   - the page          (encode / decode replay codes)
 *   - a Web Worker      (re-run a replay to draw a ghost)
 *   - Node              (tools/verify.js: the leaderboard's referee)
 *
 * A run is completely described by its seed and its inputs, so a "score" is
 * never trusted: it is recomputed by playing the replay back through the real
 * engine with a fake canvas.
 *
 * Replay code format (v1), a single line of text:
 *
 *   HD1:<seed base36>:<ticks>:<score>:<touch 0|1>:<mods, comma separated>:<inputs>
 *
 * <inputs> is a run of <ticks since previous input><type> pairs, where type is
 * J (jump pressed) j (jump released) D (duck pressed) d (duck released),
 * e.g. "181J9j44J12D3d"; and, in Arcade only (since December 2026), F (a gear
 * up) and S (a gear down). Codes without F or S read exactly as before.
 */
(function (root) {
    'use strict';

    var TYPES = { J: 1, j: 1, D: 1, d: 1 };
    var MAX_CODE_LENGTH = 60000;

    function encode(result, mods) {
        var inputs = result.inputs || [];
        var s = '';
        var last = 0;
        for (var i = 0; i < inputs.length; i += 2) {
            s += (inputs[i] - last) + inputs[i + 1];
            last = inputs[i];
        }
        return ['HD1', (result.seed >>> 0).toString(36), result.ticks, result.score,
            result.touchMode ? 1 : 0, (mods || result.mods || []).join(','), s].join(':');
    }

    function decode(code) {
        if (typeof code != 'string') throw new Error('replay code must be text');
        code = code.trim();
        if (code.length > MAX_CODE_LENGTH) throw new Error('replay code too long');
        var p = code.split(':');
        if (p.length != 7 || p[0] != 'HD1') throw new Error('not a HD1 replay code');
        if (!/^[0-9a-z]{1,7}$/.test(p[1])) throw new Error('bad seed');
        if (!/^\d{1,7}$/.test(p[2])) throw new Error('bad tick count');
        if (!/^\d{1,7}$/.test(p[3])) throw new Error('bad score');
        if (!/^[01]$/.test(p[4])) throw new Error('bad touch flag');
        if (!/^([a-z0-9-]{1,40}(,[a-z0-9-]{1,40})*)?$/.test(p[5])) throw new Error('bad mod list');
        if (!/^(\d{1,7}[JjDdFS])*$/.test(p[6])) throw new Error('bad input list');

        var seed = parseInt(p[1], 36);
        if (seed > 4294967295) throw new Error('bad seed');
        var inputs = [];
        var re = /(\d+)([JjDdFS])/g, m, tick = 0;
        while ((m = re.exec(p[6]))) {
            tick += parseInt(m[1], 10);
            inputs.push(tick, m[2]);
        }
        return {
            seed: seed,
            ticks: parseInt(p[2], 10),
            score: parseInt(p[3], 10),
            touchMode: p[4] == '1',
            mods: p[5] ? p[5].split(',') : [],
            inputs: inputs
        };
    }

    /**
     * Just enough of a browser for engine.js to load and run.
     * Call before loading engine.js (Node / Worker only).
     */
    function installFakeDom(g) {
        function noop() { }
        var ctx = new Proxy({}, {
            get: function (t, k) { return k in t ? t[k] : noop; },
            set: function (t, k, v) { t[k] = v; return true; }
        });
        function el() {
            return {
                style: {}, complete: true, width: 0, height: 0, offsetWidth: 600,
                classList: { add: noop, remove: noop, toggle: function (c, f) { return !!f; } },
                appendChild: noop, addEventListener: noop, removeEventListener: noop,
                querySelector: function () { return el(); },
                getContext: function () { return ctx; }
            };
        }
        g.window = g;
        g.document = {
            hidden: false, body: el(), head: el(),
            querySelector: function () { return el(); },
            getElementById: function () { return el(); },
            createElement: function () { return el(); },
            addEventListener: noop, removeEventListener: noop
        };
        if (!g.navigator) g.navigator = { userAgent: 'headless', platform: 'headless' };
        if (!g.performance) g.performance = { now: function () { return Date.now(); } };
        g.devicePixelRatio = 1;
        g.getComputedStyle = function () { return { paddingLeft: '0px' }; };
        g.requestAnimationFrame = function () { return 1; };
        g.cancelAnimationFrame = noop;
        // deliberately inert: nothing in a simulation may depend on real time
        if (!g.setTimeout) g.setTimeout = function () { return 1; };
        if (!g.setInterval) g.setInterval = function () { return 1; };
        if (!g.clearTimeout) g.clearTimeout = noop;
        if (!g.clearInterval) g.clearInterval = noop;
        if (!g.addEventListener) g.addEventListener = noop;
        g.HATDASH_HEADLESS = true;
    }

    /**
     * Get the singleton runner into the state restart() leaves it in.
     * (engine.js and any gameplay mods must already be loaded and enabled.)
     */
    function prepare(g, seed, touchMode) {
        var R = g.Runner;
        R.antiCheat = false;
        R.muted = true;
        R.touchMode = !!touchMode;
        R.setCurrentScore = function () { return true; };
        R.setHighScore = function () { return true; };
        R.seedProvider = function () { return seed; };
        var r = R.instance_ || new R('#headless');
        r.activated = true;
        r.playing = true;
        r.paused = false;
        r.crashed = false;
        r.playingIntro = false;
        r.tRex.playingIntro = false;
        r.horizon.reset();
        r.beginRun();
        r.distanceMeter.reset(r.highestScore);
        r.invert(true);
        return r;
    }

    /**
     * Play a decoded replay to its end.
     * opts.trace: also return [yPos, ducking, ...] per tick (for ghosts), and
     * points: the score at each tick (a ghost race's live gap, js/race.js).
     * Returns { ok, reason, score, ticks, jumps, trace, points }.
     */
    function simulate(g, replay, opts) {
        opts = opts || {};
        var inputs = replay.inputs;
        for (var k = 2; k < inputs.length; k += 2) {
            if (inputs[k] < inputs[k - 2]) return { ok: false, reason: 'inputs out of order' };
        }
        if (inputs.length && inputs[inputs.length - 2] > replay.ticks) {
            return { ok: false, reason: 'input after the end of the run' };
        }

        var r = prepare(g, replay.seed, replay.touchMode);
        var i = 0;
        var trace = opts.trace ? [] : null;
        var points = opts.trace ? [] : null;

        while (!r.crashed && r.tick <= replay.ticks) {
            while (i < inputs.length && inputs[i] === r.tick) {
                r.input(inputs[i + 1]);
                i += 2;
            }
            if (trace) {
                trace.push(r.tRex.yPos, r.tRex.ducking ? 1 : 0);
                // the ghost's score at this tick, for the live gap (js/race.js)
                points.push(r.distanceMeter.getActualDistance(Math.ceil(r.distanceRan)));
            }
            r.step(g.Runner.TICK_MS);
        }

        if (!r.crashed) {
            return { ok: false, reason: 'the unicorn was still running at tick ' + replay.ticks };
        }
        var res = r.lastResult;
        var out = { ok: true, score: res.score, ticks: res.ticks, jumps: res.jumps, trace: trace, points: points };
        if (res.ticks !== replay.ticks) {
            out.ok = false;
            out.reason = 'run ended at tick ' + res.ticks + ', code says ' + replay.ticks;
        } else if (res.score !== replay.score) {
            out.ok = false;
            out.reason = 'score is ' + res.score + ', code says ' + replay.score;
        }
        return out;
    }

    var api = {
        encode: encode,
        decode: decode,
        installFakeDom: installFakeDom,
        prepare: prepare,
        simulate: simulate,
        MAX_CODE_LENGTH: MAX_CODE_LENGTH
    };

    if (typeof module != 'undefined' && module.exports) {
        module.exports = api;
    } else {
        root.HatDashSim = api;
    }
})(typeof self != 'undefined' ? self : this);
