/*
 * Hat Dash mod: the stairway.
 *
 * Now and then three floating steps of pale gold light rise across a wide
 * gap between two stacks of hats. Run under them and nothing happens. Jump
 * and come down on the first step (a tap is enough), and the run stops
 * still: hop up the other steps (jump, jump), and at the top the unicorn
 * takes off and flies for a few seconds over the course, collecting a line
 * of sky stars, then glides back down to where it left. 3-2-1, and the run
 * goes on. Rarely a door waits on the top step instead: one of the secret
 * doors' mini-games (mods/secret-doors.js).
 *
 * Why this cannot change a score or a replay (the secret doors' pattern)
 *   - Cosmetic (gameplay: false), page only: setup() does nothing headless,
 *     so the referee and the ghost worker never load it into a run.
 *   - The steps are not obstacles: not in horizon.obstacles, no collision
 *     box, drawn after the frame. Standing on one is a picture: the engine's
 *     unicorn is never moved.
 *   - The climb and the flight happen while the run is stopped with
 *     runner.stop(): ticks simply stop. A replay is "seed + inputs per tick",
 *     so a pause of any length is invisible to it; runner.play() continues
 *     from the same tick, the unicorn exactly where it was (in the air over
 *     the first step, coming down from the jump you made).
 *   - Keys and taps during the scene are caught before the engine sees them
 *     (window capture phase; the overlay canvas stops pointer events). On
 *     the way back, if the jump key was let go in the scene, the matching
 *     release ('j') is sent as an ordinary logged input, as the doors do.
 *   - Where the steps go is a stateless hash of (run seed, obstacle number)
 *     plus the course itself (score, speed, the gap the engine chose). It
 *     never calls game.rng(), so it takes no numbers from the course, and the
 *     same seed and inputs always put the stairway in the same place.
 *     Drawing, the scene and the sky stars use Math.random.
 *   - Sky stars are a tally of their own (HatDash.store 'stairway'). Never
 *     the score, never the treats tally (which must stay recomputable from
 *     the replay alone), never in a replay code.
 *
 * Fair by construction
 *   After the scene the run continues exactly as your own jump would have
 *   without the stairway. So the stairway only goes where that jump is a
 *   safe one: in a gap that leaves, from the moment you could stand on the
 *   first step, at least (fall time + REACT_TICKS) of running before the
 *   next stack. When you land on it this is checked again against what is
 *   really on the course (a pennant may have drifted in); if it fails there
 *   is no stop, the steps just dissolve. The 3-2-1 shows the course first.
 *
 * Inert (drawn, never stops the run) when the bot plays ("Watch the bot"):
 * it runs under. Not placed in first person and the cheat museum.
 *
 * Debugging from the console (page only):
 *   HatDash.stairway.force()          // the next wide gap gets a stairway (to the sky)
 *   HatDash.stairway.force('door')    // ... with a door on top (a random game)
 *   HatDash.stairway.force('rally')   // ... with that game's door: squall, snarl, rally, tower
 *   HatDash.stairway.course           // the stairway on the course now, if any
 *   HatDash.stairway.stats()          // what is kept on this device
 */
(function (root) {
    'use strict';

    var HatDash = root.HatDash;
    var STORE_KEY = 'stairway';

    // ------------------------------------------------------------- tunables
    var FIRST_SCORE = 350;   // never before this: the player has settled in
    var SPACING = 700;       // at least this many points to the next one
    var CHANCE = 0.3;        // per obstacle once it is due
    var DOOR_CHANCE = 0.2;   // share of stairways with a door on top
    // A player who has never climbed one (on this device) meets one early in
    // every run, announced, bolder and easier to land on, and again a little
    // later if it went by; after the first climb, the rules above. This makes
    // placement depend on the device too, which is fine: the stairway is a
    // side trip, never part of the course, the score or a replay.
    var ROOKIE_AT = 80;      // the first one for a newcomer: from here (the course still slow), every wide gap
    var ROOKIE_AGAIN = 120;  // missed it? the next one this many points after the last
    var ROOKIE_LEAD = 60;    // px from the stack before to the first step: as much room after as the gap allows
    var REACT_TICKS = 20;    // running time left after landing, before the next stack
    // The steps' length (w) and spacing (dx, left edge to left edge). A
    // newcomer's are the widest and most spread out, a relaxed staircase you
    // can see yourself land on; the gentle modes' a little tighter; Hard hat
    // keeps the original quick flicker of overlapping steps.
    var SHAPES = {
        first: { name: 'first', w: 72, dx: 100, slack: 22, grace: 8 },
        gentle: { name: 'gentle', w: 56, dx: 76, slack: 12, grace: 5 },
        tight: { name: 'tight', w: 40, dx: 34, slack: 6, grace: 0, tight: true }
    };
    // the shape of the stairway on the course now (there is only ever one)
    var STEP_W = 40, STEP_H = 6, STEP_DX = 34;
    var STEP_TOP = [86, 68, 50];     // feet run at y 140; the running unicorn's horn is at 94
    var SPAN = STEP_DX * 2 + STEP_W;  // the whole flight, left to right
    function useShape(sh) { STEP_W = sh.w; STEP_DX = sh.dx; SPAN = sh.dx * 2 + sh.w; }
    var IDLE_S = 2.5;        // no hop for this long: the climb is over
    var ROOKIE_IDLE = 8;     // a newcomer's: no hurry at all
    var FLY_STARS = 12;
    var RUN_W = 600, RUN_H = 150;

    // ------------------------------------------------------------- hashing
    // The same stateless hash as mods/treats.js (other salts).
    function unit(seed, n, salt) {
        var h = (seed ^ Math.imul(n + 1, 0x9e3779b1) ^ Math.imul(salt + 7, 0x85ebca77)) >>> 0;
        h = Math.imul(h ^ (h >>> 16), 0x7feb352d);
        h = Math.imul(h ^ (h >>> 15), 0x846ca68b);
        h = (h ^ (h >>> 16)) >>> 0;
        return h / 4294967296;
    }
    function isCactus(o) { return !!(o && o.typeConfig && /^CACTUS/.test(o.typeConfig.type)); }
    function score(r) {
        try { return r.distanceMeter.getActualDistance(Math.ceil(r.distanceRan)); } catch (e) { return 0; }
    }
    function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
    function ease(k) { k = clamp(k, 0, 1); return k * k * (3 - 2 * k); }
    function now() { return (root.performance && performance.now) ? performance.now() : Date.now(); }

    // ------------------------------------------------- the "special" tell
    // The same as in mods/secret-doors.js (whichever loads first installs it):
    // a glint at the top-right corner of a special thing. See there.
    function installTell(HD) {
        if (HD.specialTell) return HD.specialTell;
        var light = true, last = -1;
        var calmQ = root.matchMedia ? root.matchMedia('(prefers-reduced-motion: reduce)') : null;
        var PTS = [[150, 112], [300, 112], [450, 112], [300, 132]];
        function sample(r, force) {
            if (!r || !r.canvas || !r.canvasCtx) return;
            var t = r.tick || 0;
            if (!force && last >= 0 && t >= last && t - last < 20) return;
            last = t;
            try {
                var c = r.canvas, kx = c.width / 600, ky = c.height / 150, sum = 0, n = 0;
                for (var i = 0; i < PTS.length; i++) {
                    var d = r.canvasCtx.getImageData(Math.floor(PTS[i][0] * kx), Math.floor(PTS[i][1] * ky), 1, 1).data;
                    if (d[3] < 128) continue;
                    sum += 0.2126 * d[0] + 0.7152 * d[1] + 0.0722 * d[2];
                    n++;
                }
                light = n ? sum / n > 120 : true;
            } catch (e) { }
        }
        function draw(ctx, x, y, seed) {
            var calm = !!(calmQ && calmQ.matches);
            var k;
            if (calm) {
                k = 0.55;
            } else {
                var p = (Date.now() / 3200 + (seed || 0) * 0.377) % 1;
                k = p < 0.16 ? Math.sin(p / 0.16 * Math.PI) : 0;
            }
            x = Math.round(x);
            y = Math.round(y);
            var arm = light ? '#c98a00' : '#ffe08a';
            var a0 = ctx.globalAlpha;
            var n = k > 0.5 ? 2 : 1;
            ctx.globalAlpha = a0 * (0.4 + 0.6 * k);
            ctx.fillStyle = arm;
            ctx.fillRect(x - n, y, n, 1);
            ctx.fillRect(x + 1, y, n, 1);
            ctx.fillRect(x, y - n, 1, n);
            ctx.fillRect(x, y + 1, 1, n);
            ctx.globalAlpha = a0 * (0.55 + 0.45 * k);
            ctx.fillStyle = light && k < 0.3 ? arm : '#ffffff';
            ctx.fillRect(x, y, 1, 1);
            ctx.globalAlpha = a0;
        }
        HD.specialTell = { draw: draw, sample: sample, isLight: function () { return light; } };
        return HD.specialTell;
    }

    // --------------------------------------------------------------- sound
    var audio = null;
    function blip(f0, f1, dur, type, vol, delay) {
        if (root.Runner && root.Runner.muted) return;
        try {
            if (!audio) {
                var A = root.AudioContext || root.webkitAudioContext;
                if (!A) return;
                audio = new A();
            }
            if (audio.state == 'suspended') audio.resume();
            var t = audio.currentTime + (delay || 0);
            var o = audio.createOscillator(), g = audio.createGain();
            o.type = type || 'triangle';
            o.frequency.setValueAtTime(f0, t);
            if (f1) o.frequency.exponentialRampToValueAtTime(f1, t + dur);
            g.gain.setValueAtTime(vol || 0.04, t);
            g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
            o.connect(g);
            g.connect(audio.destination);
            o.start(t);
            o.stop(t + dur + 0.02);
        } catch (e) { }
    }
    var SFX = {
        land: function () { blip(660, 990, 0.12, 'triangle', 0.04); },
        hop: function (i) { blip([784, 988, 1175][i] || 1175, 0, 0.1, 'square', 0.03); },
        launch: function () { blip(300, 1400, 0.5, 'sine', 0.05); },
        star: function () { blip(1568 + Math.random() * 200, 0, 0.07, 'triangle', 0.03); },
        all: function () { [1047, 1319, 1568, 2093].forEach(function (f, i) { blip(f, 0, 0.12, 'triangle', 0.035, i * 0.08); }); },
        fade: function () { blip(520, 260, 0.25, 'triangle', 0.03); },
        count: function (last) { blip(last ? 1046 : 523, 0, last ? 0.2 : 0.1, 'square', 0.04); }
    };

    function setup(game) {
        if (game.headless || !root.document || !root.Runner) return;
        var R = game.Runner, Trex = game.internals.Trex;
        var tell = installTell(HatDash);
        var calmQ = root.matchMedia ? root.matchMedia('(prefers-reduced-motion: reduce)') : null;
        function calm() { return !!(calmQ && calmQ.matches); }
        function enabled(id) { return (HatDash.enabledMods || []).indexOf(id) >= 0; }

        var api = HatDash.stairway = HatDash.stairway || {};
        var runner = null, on = false, seed = 0, made = 0, nextAt = Infinity, forced = null;
        var st = null;      // the stairway on the course
        var scene = null;   // the climb / flight, while the run is stopped
        var debugUsed = false;
        var rookieRun = false;  // this run gives a newcomer an early, announced stairway

        // ------------------------------------------------------- storage
        function sget(k, d) { try { return HatDash.store ? HatDash.store.get(k, d) : d; } catch (e) { return d; } }
        function sset(k, v) { try { if (HatDash.store) HatDash.store.set(k, v); } catch (e) { } }
        function loadStats() {
            var s = sget(STORE_KEY, null);
            s = s && typeof s == 'object' && !Array.isArray(s) ? s : {};
            ['climbs', 'flights', 'stars', 'best', 'perfect', 'doors'].forEach(function (k) { if (typeof s[k] != 'number') s[k] = 0; });
            return s;
        }
        var stats = loadStats();
        var HAT = { id: 'stairway-sky', name: 'Stargazer\'s Beret', icon: '🌠', desc: 'Climbed a stairway of light and caught every star in the sky.', secret: true };
        function registerHat() {
            try { if (HatDash.hats && HatDash.hats.register) HatDash.hats.register(HAT); } catch (e) { }
        }

        // ------------------------------------------------------ physics (read only)
        // The engine's updateJump arithmetic, played forward on copies.
        function fe() { return R.TICK_MS / Trex.animFrames.JUMPING.msPerFrame; }
        /** ticks until a jump at (yPos, velocity) lands */
        function ticksToLand(t, y, v, drop) {
            var c = Trex.config, f = fe(), n = 0;
            while (n < 400) {
                y += Math.round(v * (drop ? c.SPEED_DROP_COEFFICIENT : 1) * f);
                v += c.GRAVITY * f;
                n++;
                if (y > t.groundYPos) break;
            }
            return n;
        }
        /** a full, held jump at this speed: ticks from coming down past feet = top to landing */
        function fallFrom(t, speed, top) {
            var c = Trex.config, f = fe(), H = c.HEIGHT;
            var y = t.groundYPos, v = c.INIITAL_JUMP_VELOCITY - speed / 10, reached = false, n = 0, from = -1;
            while (n < 600) {
                y += Math.round(v * f);
                v += c.GRAVITY * f;
                if (y < t.minJumpHeight) reached = true;
                if (y < c.MAX_JUMP_HEIGHT && reached && v < c.DROP_VELOCITY) v = c.DROP_VELOCITY;
                n++;
                if (from < 0 && v > 0 && y + H >= top) from = n;
                if (y > t.groundYPos) break;
            }
            return from < 0 ? 0 : n - from;
        }

        // ------------------------------------------------------- placement
        // When the engine makes a new obstacle A (at the right edge) it has
        // already chosen the gap to the next one: B appears once A's right
        // edge + A.gap is on screen, so the gap A..B is at least min(A.gap, 600). The
        // steps go in that gap, as far right as fairness allows (fewest
        // accidental landings from a jump over A), still off screen now.
        function onObstacle(o) {
            if (!on || !runner || st || scene || !o) return;
            var n = ++made;
            if (!isCactus(o) || !(o.gap > 0)) return;
            // an Arcade boss parks a spare stack far off the course mid-fight
            // (mods/relaxed.js, hdBossHold): steps anchored to it would drift in
            // from 100,000 px away and block every stairway for minutes
            if (o.hdBossHold || o.xPos > 4 * runner.dimensions.WIDTH) return;
            var r = runner, t = r.tRex, sc = score(r);
            if (!forced) {
                if (sc < nextAt) return;
                if (!rookieRun && unit(seed, n, 11) >= CHANCE) return;
            }
            var speed = r.currentSpeed;
            var shape = enabled('hard-hat') ? SHAPES.tight : rookieRun && !forced ? SHAPES.first : SHAPES.gentle;
            // a pennant next flies a little faster than the ground: 10% spare
            // (up to 0.9 px a tick: more than 10% at the slow speeds of the early course)
            var after = 50 + (fallFrom(t, speed, STEP_TOP[0]) + REACT_TICKS) * Math.max(speed * 1.1, speed + 1);
            // (a gap wider than the course only means B comes once A has left it)
            // (wider steps: a landing on the second step needs that room too)
            var room = Math.min(o.gap, 600) - after - 10 - (shape.tight ? 0 : shape.dx);  // from A's right edge to the first step
            if (room < 24) return;          // not wide enough: try a later gap
            // the steps stand early in the gap (all but Hard hat's): every point
            // of room goes after them, so a jump caught early or late is still safe
            if (!shape.tight && !forced) room = Math.min(room, ROOKIE_LEAD);
            var kind = 'sky', gameId = null;
            var games = HatDash.secretDoors && HatDash.secretDoors.games;
            if (forced && forced != 'sky') {
                kind = 'door';
                gameId = forced != 'door' && games && games.indexOf(forced) >= 0 ? forced : null;
            } else if (!forced && !rookieRun && games && games.length && unit(seed, n, 12) < DOOR_CHANCE) {
                kind = 'door';
            }
            if (kind == 'door') {
                if (!games || !games.length) kind = 'sky';
                else if (!gameId) gameId = games[Math.floor(unit(seed, n, 14) * games.length)];
            }
            forced = null;
            useShape(shape);
            st = {
                anchor: o, off: o.width + room, x: o.xPos + o.width + room, dx: Math.floor(speed),
                kind: kind, gameId: gameId, n: n, age: 0, state: 'up', fade: 0, prevFeet: 999,
                tw: Math.random() * 9, rookie: rookieRun && !forced, shape: shape
            };
            nextAt = rookieRun ? sc + ROOKIE_AGAIN : sc + SPACING + unit(seed, n, 13) * 400;
        }

        /** has this device never climbed a stairway (and is a person playing)? */
        api.rookie = function () { return !stats.climbs && !HatDash.botRunning; };

        /** is there a live stairway left of x (a door must not share its gap; mods/secret-doors.js) */
        api.inGap = function (a, b) { return !!(st && st.state == 'up' && st.x < b); };

        // ------------------------------------------------------- on the course
        function follow(r) {
            var a = st.anchor;
            if (a && !a.remove && r.horizon.obstacles.indexOf(a) >= 0) {
                var x = a.xPos + st.off;
                if (x !== st.x) st.dx = st.x - x;
                st.x = x;
            } else {
                st.anchor = null;
                if (r.playing) st.x -= st.dx; // the ground's own step, as it was last seen
            }
        }

        /** does an obstacle overlap a step? (a pennant drifting through): then the steps dissolve */
        function blocked(r) {
            var obs = r.horizon.obstacles;
            for (var k = 0; k < obs.length; k++) {
                var o = obs[k];
                if (!o || o.remove || o === st.anchor) continue;
                var w = o.typeConfig.width * o.size, h = o.typeConfig.height;
                for (var i = 0; i < 3; i++) {
                    var sx = st.x + i * STEP_DX, sy = STEP_TOP[i];
                    if (o.xPos < sx + STEP_W + 2 && o.xPos + w > sx - 2 && o.yPos < sy + STEP_H + 2 && o.yPos + h > sy - 2) return true;
                }
            }
            return false;
        }

        /** after this jump, is the next stack far enough away? (checked on landing on a step) */
        function safeToStop(r) {
            var t = r.tRex;
            var fall = ticksToLand(t, t.yPos, t.jumpVelocity, t.speedDrop);
            var obs = r.horizon.obstacles, front = t.xPos + Trex.config.WIDTH;
            for (var k = 0; k < obs.length; k++) {
                var o = obs[k];
                if (!o || o.remove) continue;
                var w = o.typeConfig.width * o.size;
                var sp = r.currentSpeed + (o.speedOffset || 0);
                if (o.xPos < front) {
                    // under or behind us now (the stack just jumped): it must be
                    // gone past the tail by the time we land
                    if (o.xPos + w - fall * sp > t.xPos + 4) return false;
                    continue;
                }
                if (o.xPos - front < (fall + REACT_TICKS) * sp) return false;
            }
            return true;
        }

        function inert() {
            // the bot plays (HatDash.botRunning: false again once the viewer takes over)
            return HatDash.botRunning || (HatDash.secretDoors && HatDash.secretDoors.session) || document.hidden;
        }

        function onDrawLogic(r) {
            if (!st || r !== runner) return;
            follow(r);
            // anchored to a stack a boss then parked off the course (see onObstacle): let it go
            if (st.state == 'up' && st.x > 4 * r.dimensions.WIDTH) { st = null; return; }
            // went by unclimbed: noted for the game-over card (mods/secret-doors.js)
            if (st.state == 'up' && !st.passed && st.x + SPAN < r.tRex.xPos) {
                st.passed = true;
                if (st.rookie) missed(st.close ? 'TOO CLOSE: AGAIN SOON' : 'MISSED: AGAIN SOON');
                try { if (HatDash.secrets && HatDash.secrets.passed) HatDash.secrets.passed('stairway', score(r)); } catch (e) { }
            }
            if (st.x + SPAN < -12) { st = null; return; }
            if (st.state != 'up') return;
            st.age++;
            if (r.crashed || !r.runActive) return;
            if (blocked(r)) { st.why = 'blocked'; dissolve(); return; }
            var t = r.tRex, feet = t.yPos + Trex.config.HEIGHT, prev = st.prevFeet;
            st.prevFeet = feet;
            // every stairway but Hard hat's takes any jump that reaches it
            if (!st.shape.tight) { if (r.playing && !inert()) catchJump(r, t, feet); return; }
            if (!r.playing || !t.jumping || !(t.jumpVelocity > 0) || inert()) return;
            // the feet: where the running boxes touch the ground (torso and legs)
            var fl = t.xPos + 24, fr = t.xPos + 64;
            var slack = st.shape.slack;
            for (var i = 0; i < 2; i++) {   // the top step is out of reach from the ground
                var sx = st.x + i * STEP_DX, top = STEP_TOP[i];
                if (prev <= top + 1 && feet >= top && fr > sx - slack && fl < sx + STEP_W + slack) {
                    if (safeToStop(r)) begin(r, i);
                    else { st.why = 'unsafe'; dissolve(); }
                    return;
                }
            }
        }

        /**
         * A stairway (all but Hard hat's) takes any jump that reaches it:
         * going up, coming down or passing over, from just in front of the
         * first step to the far side of the second (the shape's slack), and a
         * jump that came down just short (its grace, in ticks). Nothing about the run changes: the scene draws
         * the unicorn onto the step; afterwards the run's own unicorn is where
         * it was, in its own jump, as for any stairway.
         */
        function catchJump(r, t, feet) {
            if (t.jumping) st.air = st.age;
            var sh = st.shape, slack = sh.slack;
            var air = t.jumping ? feet < t.groundYPos + Trex.config.HEIGHT - 2 : st.air != null && st.age - st.air <= sh.grace;
            if (!air) return;
            var fl = t.xPos + 24, fr = t.xPos + 64, mid = (fl + fr) / 2, best = -1, dist = 1e9;
            for (var i = 0; i < 2; i++) {   // the top step is out of reach from the ground
                var sx = st.x + i * STEP_DX;
                if (fr > sx - slack && fl < sx + STEP_W + slack) {
                    var d = Math.abs(sx + STEP_W / 2 - mid);
                    if (d < dist) { dist = d; best = i; }
                }
            }
            if (best < 0) return;
            // not safe this tick (the stack just jumped still under the tail, or
            // the next one near): try again next tick; the steps stay
            if (safeToStop(r)) begin(r, best, feet);
            else st.close = true;
        }

        /** a newcomer's stairway went by: two or three words, where the call to jump was */
        var note = null;
        function missed(str) {
            note = { str: str, t0: Date.now() };
        }

        function dissolve() {
            if (!st) return;
            st.state = 'gone';
            st.fade = 0;
            burstSteps(st.x, 0);
        }

        // ---- drawing the steps
        var parts = [];
        function burstSteps(x, yoff) {
            if (calm()) return;
            for (var i = 0; i < 3; i++) {
                for (var j = 0; j < 7; j++) {
                    parts.push({
                        x: x + i * STEP_DX + Math.random() * STEP_W, y: STEP_TOP[i] + yoff + Math.random() * STEP_H,
                        vx: (Math.random() - 0.5) * 1.2, vy: -0.3 - Math.random() * 0.9, life: 20 + Math.random() * 16
                    });
                }
            }
        }
        function drawParts(ctx, step) {
            var col = tell.isLight() ? '#d9a21b' : '#fff1b8';
            ctx.fillStyle = col;
            for (var k = parts.length - 1; k >= 0; k--) {
                var p = parts[k];
                if (step) { p.x += p.vx - (runner && runner.playing ? st ? st.dx : 0 : 0); p.y += p.vy; p.vy += 0.03; p.life--; }
                if (p.life <= 0) { parts.splice(k, 1); continue; }
                ctx.globalAlpha = Math.min(1, p.life / 12);
                ctx.fillRect(Math.round(p.x), Math.round(p.y), 1, 1);
            }
            ctx.globalAlpha = 1;
        }

        /** the three steps, the rising sparkles, the glint (and the door) at x, shifted down by yoff */
        function drawSteps(ctx, x, yoff, alpha, s, doorId) {
            var light = tell.isLight(), still = calm(), ms = Date.now();
            var body = light ? 'rgba(242,190,64,0.8)' : 'rgba(255,226,140,0.8)';
            var edge = light ? '#fff2c2' : '#fffbe8';
            var under = light ? 'rgba(201,138,0,0.55)' : 'rgba(255,214,102,0.45)';
            ctx.save();
            ctx.globalAlpha *= alpha;
            for (var i = 0; i < 3; i++) {
                var sx = Math.round(x + i * STEP_DX), sy = STEP_TOP[i] + yoff;
                ctx.fillStyle = body;
                ctx.fillRect(sx, sy, STEP_W, STEP_H);
                ctx.fillStyle = edge;
                ctx.fillRect(sx, sy, STEP_W, 1);           // lit top: something to stand on
                ctx.fillStyle = under;
                ctx.fillRect(sx + 1, sy + STEP_H, STEP_W - 2, 1);  // a soft underside, no outline
                // a shimmer running along the top, now and then
                if (!still) {
                    var p = ((ms / 2400) + i * 0.12 + s * 0.1) % 1;
                    if (p < 0.5) {
                        ctx.fillStyle = '#ffffff';
                        ctx.globalAlpha = ctx.globalAlpha * 0.8;
                        ctx.fillRect(sx + Math.floor(p * 2 * (STEP_W - 6)), sy, 6, 1);
                        ctx.globalAlpha = ctx.globalAlpha / 0.8;
                    }
                }
            }
            // a rising arrow of sparkles up the flight: they light in turn, bottom to top
            for (var j = 0; j < 3; j++) {
                var ax = Math.round(x + 10 + j * STEP_DX), ay = STEP_TOP[j] + yoff - 10;
                var on2 = still ? 0.7 : Math.max(0, Math.sin((ms / 1400) * Math.PI * 2 - j * 0.9));
                if (on2 <= 0.05) continue;
                ctx.globalAlpha = alpha * on2;
                ctx.fillStyle = light ? '#c98a00' : '#ffe08a';
                ctx.fillRect(ax - 1, ay, 3, 1);
                ctx.fillRect(ax, ay - 1, 1, 3);
                // a little up-arrow head on the last one
                if (j == 2) { ctx.fillRect(ax - 2, ay + 1, 1, 1); ctx.fillRect(ax + 2, ay + 1, 1, 1); }
            }
            ctx.globalAlpha = alpha;
            if (doorId && HatDash.secretDoors && HatDash.secretDoors.drawDoor) {
                ctx.globalAlpha = alpha * 0.62;
                HatDash.secretDoors.drawDoor(ctx, doorId, Math.round(x + 2 * STEP_DX + 9), STEP_TOP[2] + yoff - 34);
                ctx.globalAlpha = alpha;
            }
            // the special tell, the same glint a secret door carries
            tell.draw(ctx, x + 2 * STEP_DX + STEP_W + 1, STEP_TOP[2] + yoff - 1, s);
            ctx.restore();
        }

        /** draw the unicorn again on top, with the frame the engine drew this tick (Trex.draw only paints) */
        function redrawUnicorn(t) {
            if (!t || !t.currentAnimFrames || t.status == 'WAITING' || t.status == 'CRASHED') return;
            var fr = t.currentAnimFrames, i = t.currentFrame;
            if (t.timer === 0 && fr.length > 1) i = (i - 1 + fr.length) % fr.length;
            try { t.draw(fr[i], 0); } catch (e) { }
        }

        /**
         * A newcomer's stairway cannot be missed: a glow round each step, a
         * bouncing arrow over the first one and, from the moment it comes on
         * screen (about a second ahead) until the unicorn reaches it, a line
         * saying what to do. Light, no ink outline: still nothing like a stack.
         */
        function drawBeacon(ctx, r, alpha, still) {
            var t = r.tRex, light = tell.isLight(), ms = Date.now();
            var pulse = still ? 0.8 : 0.6 + 0.4 * Math.sin(ms / 220);
            ctx.save();
            ctx.globalAlpha = alpha * pulse * 0.45;
            ctx.fillStyle = light ? '#f2b400' : '#ffe9a0';
            for (var i = 0; i < 3; i++) {
                var sx = Math.round(st.x + i * STEP_DX), sy = STEP_TOP[i];
                ctx.fillRect(sx - 3, sy - 3, STEP_W + 6, STEP_H + 6);
            }
            // a down arrow over the first step: land here
            var ax = Math.round(st.x + STEP_W / 2), ay = STEP_TOP[0] - 16 - (still ? 0 : Math.round(Math.abs(Math.sin(ms / 200)) * 4));
            ctx.globalAlpha = alpha;
            ctx.fillStyle = light ? '#9a6500' : '#ffe08a';
            ctx.fillRect(ax - 1, ay - 5, 3, 6);
            ctx.fillRect(ax - 4, ay, 9, 1); ctx.fillRect(ax - 3, ay + 1, 7, 1);
            ctx.fillRect(ax - 2, ay + 2, 5, 1); ctx.fillRect(ax - 1, ay + 3, 3, 1);
            // the words, until the unicorn has reached the steps
            if (t && st.x + STEP_W > t.xPos + 30) {
                var w = r.canvas && r.canvas.clientWidth, phone = w > 0 && w < 500;
                var touchy = R.touchMode || (navigator.maxTouchPoints > 0);
                banner(ctx, r, touchy ? (phone ? 'JUMP ON THE STEPS!' : 'STEPS AHEAD: TAP TO JUMP ON!') : 'STEPS AHEAD: JUMP ON!', alpha);
            }
            ctx.restore();
        }

        /** top right, clear of the year banner (x 200 to 400, mods/time-machine.js)
         *  and of the pickups' tags at top left; bigger on a phone */
        function banner(ctx, r, str, alpha) {
            var light = tell.isLight();
            var w = r.canvas && r.canvas.clientWidth, k = w > 0 && w < 500 ? 1.7 : 1;
            ctx.save();
            ctx.font = 'bold ' + Math.round(9 * k) + 'px ui-monospace, Menlo, Consolas, monospace';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'top';
            var tw = Math.min(ctx.measureText(str).width, RUN_W - 410);
            var cx = RUN_W - 6 - tw / 2, cy = 6;
            ctx.globalAlpha = alpha * 0.75;
            ctx.fillStyle = light ? '#fff8e0' : '#1d1330';
            ctx.fillRect(Math.round(cx - tw / 2 - 3), cy - 2, Math.ceil(tw) + 6, Math.round(9 * k) + 4);
            ctx.globalAlpha = alpha;
            ctx.fillStyle = light ? '#7a4f00' : '#ffe08a';
            ctx.fillText(str, cx, cy, tw);
            ctx.restore();
        }

        var snapping = false;
        function drawCourse(ctx, r, still) {
            if (snapping || scene) return;
            if (st && st.x < RUN_W + 4) {
                if (st.state == 'up') {
                    var a = Math.min(1, (st.age + 1) / 10);
                    if (st.rookie) drawBeacon(ctx, r, a, still);
                    drawSteps(ctx, st.x, 0, a, st.tw, st.gameId);
                    var t = r.tRex;
                    if (t && t.xPos + 70 > st.x && t.xPos < st.x + SPAN && t.yPos < STEP_TOP[2] + STEP_H) redrawUnicorn(t);
                } else if (st.state == 'gone' && st.fade < 1) {
                    if (!still) st.fade += 1 / 14;
                    drawSteps(ctx, st.x, 0, 1 - st.fade, st.tw, st.gameId);
                }
            }
            if (parts.length) drawParts(ctx, !still);
            if (note) {
                var age = Date.now() - note.t0;
                if (age > 2200 || !r.runActive || r.crashed) note = null;
                else if (!(st && st.rookie && st.state == 'up')) banner(ctx, r, note.str, Math.min(1, (2200 - age) / 400));
            }
        }

        // =========================================================== the scene
        var KEYS_JUMP = { 32: 1, 38: 1, 87: 1 };

        function captureUnicorn(t, frame, k) {
            var PX = 8, PY = 16, W = Trex.config.WIDTH + 2 * PX, H = Trex.config.HEIGHT + PY + 4;
            var c = document.createElement('canvas');
            c.width = Math.ceil(W * k); c.height = Math.ceil(H * k);
            var x = c.getContext('2d');
            x.setTransform(k, 0, 0, k, 0, 0);
            x.imageSmoothingEnabled = false;
            var save = [t.canvasCtx, t.xPos, t.yPos];
            t.canvasCtx = x; t.xPos = PX; t.yPos = PY;
            try { t.draw(frame, 0); } catch (e) { } finally { t.canvasCtx = save[0]; t.xPos = save[1]; t.yPos = save[2]; }
            return { c: c, ox: PX, oy: PY, w: W, h: H };
        }

        function begin(r, step, from) {
            var t = r.tRex, rookie = !!st.rookie;
            r.stop();
            var first = !stats.climbs;
            stats.climbs++;
            sset(STORE_KEY, stats);
            st.state = 'used';
            // found: from now on stairways are rare again
            if (rookieRun) { rookieRun = false; nextAt = score(r) + SPACING + unit(seed, st.n, 13) * 400; }
            if (from == null) SFX.land();   // a caught jump sounds when the hop onto the step lands
            var box = r.containerEl;
            var cv = document.createElement('canvas');
            cv.setAttribute('aria-label', 'A stairway of light. Jump to climb.');
            Object.assign(cv.style, {
                position: 'absolute', left: '0', top: '0', width: '100%', height: '100%',
                zIndex: '5', touchAction: 'none', cursor: 'pointer', imageRendering: 'pixelated'
            });
            box.appendChild(cv);
            scene = {
                r: r, cv: cv, ctx: cv.getContext('2d'), box: box,
                phase: 'climb', t: 0, idle: 0, last: 0, raf: 0,
                step: step, x0: t.xPos, feet0: t.yPos + Trex.config.HEIGHT,
                ux: t.xPos, feet: STEP_TOP[step], hop: null,
                cam: 0, held: false, keyDown: false, ptrDown: false, press: false,
                stairX: st.x, kind: st.kind, gameId: st.gameId, tw: st.tw,
                back: null, spr: null, sky: null,
                stars: [], got: 0, fy: 0, fvy: 0, fx: 0, scroll: 0, hills: null, first: first,
                bright: rookie, flash: 0
            };
            if (from != null) {
                // caught wherever the jump was: a quick hop onto the middle of the step
                scene.feet = from;
                scene.hop = { x0: t.xPos, f0: from, x1: st.x + step * STEP_DX + STEP_W / 2 - 44, f1: STEP_TOP[step], t: 0, d: 0.2, snap: true };
            }
            root.addEventListener('keydown', onKey, true);
            root.addEventListener('keyup', onKey, true);
            cv.addEventListener('pointerdown', onPtrDown);
            cv.addEventListener('pointerup', onPtrUp);
            cv.addEventListener('pointercancel', onPtrUp);
            ['touchstart', 'touchend', 'touchmove', 'mousedown', 'mouseup', 'click', 'contextmenu'].forEach(function (ty) {
                cv.addEventListener(ty, stopper, { passive: false });
            });
            document.addEventListener('visibilitychange', onVis);
            PAD_EVENTS.forEach(function (ty) { document.addEventListener(ty, onPad, { capture: true, passive: false }); });
            scene.raf = requestAnimationFrame(frame);
        }

        /** the frozen course without the unicorn, the unicorn's frames, the sky colour */
        function prepare(s) {
            var r = s.r, t = r.tRex, c = r.canvas;
            var k = c.width / RUN_W;
            var back = document.createElement('canvas');
            back.width = c.width; back.height = c.height;
            var bx = back.getContext('2d');
            snapping = true;
            var own = Object.prototype.hasOwnProperty.call(t, 'draw'), d = t.draw;
            try {
                if (r.repaint) {
                    t.draw = function () { };
                    try { r.repaint(); } finally { if (own) t.draw = d; else delete t.draw; }
                }
                bx.drawImage(c, 0, 0);
            } catch (e) {
                bx.drawImage(c, 0, 0);
            } finally {
                snapping = false;
            }
            s.back = back;
            tell.sample(r, true); // the finished frozen frame: light or dark behind the steps
            var JF = Trex.animFrames.JUMPING.frames, RUN = Trex.animFrames.RUNNING.frames, J = JF.length ? JF[0] : 1;
            s.spr = { jump: captureUnicorn(t, J, k), run: [captureUnicorn(t, RUN[0], k), captureUnicorn(t, RUN[1] != null ? RUN[1] : RUN[0], k)] };
            // the sky continues the course's own skyTop colour
            var skyTop = null;
            try {
                var px = bx.getImageData(Math.floor(c.width / 2), 1, 1, 1).data;
                if (px[3] > 128) skyTop = [px[0], px[1], px[2]];
            } catch (e) { }
            if (!skyTop) {
                var bg = '';
                try { bg = getComputedStyle(document.body).backgroundColor; } catch (e) { }
                var m = /(\d+)\D+(\d+)\D+(\d+)/.exec(bg || '');
                skyTop = m ? [+m[1], +m[2], +m[3]] : [247, 247, 247];
            }
            var lum = 0.2126 * skyTop[0] + 0.7152 * skyTop[1] + 0.0722 * skyTop[2];
            s.dark = lum < 120;
            function mix(c1, c2, a) { return 'rgb(' + c1.map(function (v, i) { return Math.round(v + (c2[i] - v) * a); }).join(',') + ')'; }
            s.sky = [mix(skyTop, s.dark ? [8, 10, 30] : [120, 170, 230], 0.55), mix(skyTop, s.dark ? [8, 10, 30] : [150, 195, 240], 0.25), 'rgb(' + skyTop.join(',') + ')'];
            // far-off hat stacks to fly over
            s.hills = [];
            for (var i = 0; i < 14; i++) s.hills.push({ x: i * 52 + Math.random() * 30, h: 6 + Math.floor(Math.random() * 3) * 4, w: 8 + Math.floor(Math.random() * 3) * 4 });
            // the sky stars: a wave that comes by, easy to follow
            var ph = Math.random() * 6.28;
            for (var j = 0; j < FLY_STARS; j++) {
                s.stars.push({ x: RUN_W + 40 + j * 40, y: 70 + Math.round(34 * Math.sin(ph + j * 0.6)), got: false, t: 0 });
            }
        }

        function close(resume) {
            var s = scene;
            if (!s) return;
            scene = null;
            if (s.raf) cancelAnimationFrame(s.raf);
            root.removeEventListener('keydown', onKey, true);
            root.removeEventListener('keyup', onKey, true);
            document.removeEventListener('visibilitychange', onVis);
            PAD_EVENTS.forEach(function (ty) { document.removeEventListener(ty, onPad, { capture: true, passive: false }); });
            if (s.cv.parentNode) s.cv.parentNode.removeChild(s.cv);
            var r = s.r;
            if (s.first) {
                // the first one: say it was a secret, what it gave, and that there are more
                try { if (HatDash.secrets && HatDash.secrets.refresh) HatDash.secrets.refresh(); } catch (e) { }
                var n = HatDash.secrets && HatDash.secrets.count ? HatDash.secrets.count() : null;
                if (HatDash.toast) {
                    try {
                        HatDash.toast('Secret found: the stairway of light' + (n ? ' (' + n.found + ' of ' + n.total + ')' : '') +
                            '. Next, look for a see-through door with a glint between two stacks, and ' +
                            ((R.touchMode || navigator.maxTouchPoints > 0) ? 'tap ENTER' : 'duck into it') +
                            '. The rest are listed under the game.', { kind: 'hat' });
                    } catch (e) { }
                }
            }
            if (resume && r === R.instance_ && r.runActive && !r.crashed && !r.playing) {
                // the jump key let go in here: an ordinary, logged key-up, as the doors send
                if (!s.held && r.tRex && r.tRex.jumping) r.input('j');
                selfResume = true;
                try { r.play(); } finally { selfResume = false; }
            } else {
                try { if (r.repaint && !r.playing) r.repaint(); } catch (e) { }
            }
        }
        var selfResume = false, manual = false;

        function toDoor() {
            var s = scene, id = s.gameId;
            close(false);
            stats.doors++;
            sset(STORE_KEY, stats);
            var ok = false;
            try { ok = HatDash.secretDoors.enter(id, { fromRun: true, center: { x: s.ux + 37, y: s.feet - 20 } }); } catch (e) { }
            if (!ok) {
                // no door after all: just carry on
                var r = s.r;
                if (r === R.instance_ && r.runActive && !r.crashed && !r.playing) {
                    if (r.tRex.jumping) r.input('j');
                    r.play();
                }
            }
        }

        // ---- input
        function press() {
            var s = scene;
            if (!s) return;
            s.press = true;
            s.held = true;
        }
        function onKey(e) {
            var s = scene;
            if (!s || e.ctrlKey || e.metaKey || e.altKey) return;
            var tag = e.target && e.target.tagName;
            if (/^(INPUT|TEXTAREA|SELECT)$/.test(tag || '')) return;
            var k = e.keyCode, down = e.type == 'keydown';
            if (k == 27) {
                e.preventDefault(); e.stopImmediatePropagation();
                if (down && !e.repeat) giveUp();
                return;
            }
            if (!KEYS_JUMP[k] && k != 40 && k != 13) return;
            e.preventDefault();
            e.stopImmediatePropagation();
            if (!KEYS_JUMP[k]) return;
            if (down) { if (!e.repeat) press(); s.keyDown = true; s.held = true; }
            else { s.keyDown = false; s.held = s.ptrDown; }
        }
        function onPtrDown(e) {
            if (!scene) return;
            e.preventDefault(); e.stopPropagation();
            scene.ptrDown = true;
            press();
            try { scene.cv.setPointerCapture(e.pointerId); } catch (err) { }
        }
        function onPtrUp(e) {
            if (!scene) return;
            e.stopPropagation();
            scene.ptrDown = false;
            scene.held = !!scene.keyDown;
        }
        // phones: the jump pad under the game (play/js/hatdash.js) feeds the
        // runner directly. While the scene is open its touches climb and fly
        // here instead, and never reach the runner.
        var PAD_EVENTS = ['touchstart', 'touchend', 'touchcancel', 'touchmove'];
        function onPad(e) {
            var s = scene, tg = e.target;
            if (!s || !tg || !tg.closest || !tg.closest('.jump-pad')) return;
            e.stopPropagation();
            if (e.cancelable) e.preventDefault();
            if (e.type == 'touchstart') { s.ptrDown = true; press(); }
            else if (e.type != 'touchmove' && !(e.touches && e.touches.length)) { s.ptrDown = false; s.held = !!s.keyDown; }
        }
        function stopper(e) {
            e.stopPropagation();
            if (e.cancelable && e.type != 'click') e.preventDefault();
        }
        function onVis() {
            if (document.hidden && scene) {
                scene.held = scene.ptrDown = scene.keyDown = false;
                if (scene.phase == 'count') { scene.t = 0; scene.beeped = 0; }
            }
        }

        function giveUp() {
            var s = scene;
            if (!s) return;
            if (s.phase == 'climb') {
                s.phase = 'down'; s.t = 0;
                s.hop = { x0: s.ux, f0: s.feet, x1: s.x0, f1: s.feet0, t: 0, d: 0.3 };
                SFX.fade();
            } else if (s.phase == 'fly') {
                s.phase = 'descend'; s.t = 0; s.fromY = s.fy; s.fromX = s.fx;
            }
        }

        // ---- the clock
        function frame(ts) {
            var s = scene;
            if (!s) return;
            s.raf = requestAnimationFrame(frame);
            var dt = s.last ? Math.min(0.05, (ts - s.last) / 1000) : 0;
            s.last = ts;
            try {
                if (!s.back) prepare(s);
                if (!manual) update(s, dt);
                if (scene === s) render(s);
            } catch (err) {
                console.error('stairway:', err);
                close(true); // whatever happened, never leave the run frozen
            }
        }

        function update(s, dt) {
            s.t += dt;
            if (s.flash > 0) s.flash = Math.max(0, s.flash - dt * 3);
            // a press during a hop is kept for when it lands (climbing in rhythm)
            var pressed = s.press && !s.hop;
            if (!s.hop || s.phase != 'climb') s.press = false;
            if (s.hop) {
                var h = s.hop;
                h.t += dt;
                var k = Math.min(1, h.t / h.d);
                s.ux = h.x0 + (h.x1 - h.x0) * k;
                s.feet = h.f0 + (h.f1 - h.f0) * k - Math.sin(k * Math.PI) * 10;
                if (k >= 1) {
                    s.hop = null; s.ux = h.x1; s.feet = h.f1;
                    // a newcomer sees each landing: the step lights up
                    if (h.snap) SFX.land();
                    if (s.bright && s.phase == 'climb') { s.flash = 1; s.idle = 0; }
                }
            }
            switch (s.phase) {
                case 'climb':
                    s.idle += dt;
                    if (!s.hop && pressed) {
                        s.idle = 0;
                        s.step++;
                        SFX.hop(s.step);
                        s.hop = { x0: s.ux, f0: s.feet, x1: s.ux + STEP_DX, f1: STEP_TOP[s.step], t: 0, d: 0.28 };
                    }
                    if (!s.hop && s.step >= 2) {
                        // the top
                        if (s.kind == 'door' && s.gameId && HatDash.secretDoors && HatDash.secretDoors.enter) {
                            s.phase = 'door'; s.t = 0;
                        } else {
                            s.phase = 'rise'; s.t = 0; s.fromX = s.ux; s.fromFeet = s.feet;
                            stats.flights++;
                            sset(STORE_KEY, stats);
                            SFX.launch();
                        }
                    } else if (!s.hop && s.idle > (s.bright ? ROOKIE_IDLE : IDLE_S)) {
                        giveUp();
                    }
                    break;
                case 'door':
                    if (s.t > 0.35) toDoor();
                    break;
                case 'down':
                    // hopped back to where the jump was; the steps fade
                    if (!s.hop && s.t > 0.6) { s.phase = 'count'; s.t = 0; s.beeped = 0; }
                    break;
                case 'rise':
                    var kr = ease(s.t / (calm() ? 0.5 : 1.0));
                    s.cam = RUN_H * kr;
                    s.fx = s.fromX + (90 - s.fromX) * kr;
                    s.fy = (s.fromFeet - Trex.config.HEIGHT + s.cam) + (60 - (s.fromFeet - Trex.config.HEIGHT + s.cam)) * kr;
                    if (kr >= 1) { s.phase = 'fly'; s.t = 0; s.fvy = 0; }
                    break;
                case 'fly':
                    // hold to rise, let go to glide down; the sky has a floor and a ceiling
                    s.fvy += (s.held ? -260 : 140) * dt;
                    s.fvy = clamp(s.fvy, -90, 70);
                    s.fy += s.fvy * dt;
                    if (s.fy < 16) { s.fy = 16; s.fvy = Math.max(0, s.fvy); }
                    if (s.fy > 92) { s.fy = 92; s.fvy = Math.min(0, s.fvy); }
                    s.scroll += 160 * dt;
                    var cx = s.fx + 44, cy = s.fy + 20, left = 0;
                    s.stars.forEach(function (q) {
                        q.x -= 160 * dt;
                        if (q.got) { q.t += dt; return; }
                        if (q.x > -10) left++;
                        var dx = q.x - cx, dy = q.y - cy;
                        if (dx * dx / 1000 + dy * dy / 520 < 1) {
                            q.got = true; q.t = 0; s.got++;
                            SFX.star();
                        }
                    });
                    if (!left) {
                        s.phase = 'descend'; s.t = 0; s.fromY = s.fy; s.fromX = s.fx;
                        if (s.got == FLY_STARS) SFX.all();
                    }
                    break;
                case 'descend':
                    var kd = ease(s.t / (calm() ? 0.5 : 1.1));
                    s.cam = RUN_H * (1 - kd);
                    // back to exactly where the run's unicorn is (in the air over the first step)
                    var ty = s.r.tRex.yPos + s.cam;
                    s.fx = s.fromX + (s.x0 - s.fromX) * kd;
                    s.fy = s.fromY + (ty - s.fromY) * kd;
                    if (kd >= 1) {
                        s.phase = 'count'; s.t = 0; s.beeped = 0;
                        finishFlight(s);
                    }
                    break;
                case 'count':
                    var n = Math.floor(s.t / 0.65);
                    if (n >= s.beeped && n < 3) { s.beeped = n + 1; SFX.count(false); }
                    if (s.t >= 1.95) { SFX.count(true); close(true); }
                    break;
            }
        }

        function finishFlight(s) {
            if (s.counted) return;
            s.counted = true;
            stats.stars += s.got;
            if (s.got > stats.best) stats.best = s.got;
            if (s.got == FLY_STARS) stats.perfect++;
            sset(STORE_KEY, stats);
            if (s.got == FLY_STARS && !debugUsed && !HatDash.tainted) {
                registerHat();
                try { if (HatDash.hats && HatDash.hats.award) HatDash.hats.award(HAT.id); } catch (e) { }
            }
            if (HatDash.toast) {
                try { HatDash.toast('★ ' + s.got + ' of ' + FLY_STARS + ' sky stars (your score is untouched)'); } catch (e) { }
            }
        }

        // ---- drawing the scene, in run space (600 x 150) on the overlay
        function drawUni(ctx, spr, x, y) {
            ctx.drawImage(spr.c, Math.round(x - spr.ox), Math.round(y - spr.oy), spr.w, spr.h);
        }
        function render(s) {
            var cv = s.cv, dpr = root.devicePixelRatio || 1;
            var w = cv.clientWidth || RUN_W, h = cv.clientHeight || RUN_H;
            var bw = Math.max(1, Math.round(w * dpr)), bh = Math.max(1, Math.round(h * dpr));
            if (cv.width != bw || cv.height != bh) { cv.width = bw; cv.height = bh; }
            var ctx = s.ctx;
            ctx.setTransform(bw / RUN_W, 0, 0, bh / RUN_H, 0, 0);
            ctx.imageSmoothingEnabled = false;
            var cam = Math.round(s.cam), still = calm(), ms = Date.now();
            // sky (above the course when the view pans up)
            var g = ctx.createLinearGradient(0, -RUN_H + cam, 0, cam + 2);
            g.addColorStop(0, s.sky[0]);
            g.addColorStop(0.6, s.sky[1]);
            g.addColorStop(1, s.sky[2]);
            ctx.fillStyle = g;
            ctx.fillRect(0, 0, RUN_W, RUN_H);
            // a few faint stars / specks up there
            if (cam > 0) {
                ctx.fillStyle = s.dark ? '#fff6d0' : '#ffffff';
                for (var i = 0; i < 26; i++) {
                    var sx = (i * 97 + 13 - s.scroll * 0.15) % RUN_W;
                    if (sx < 0) sx += RUN_W;
                    var sy = (i * 53) % 120 - RUN_H + cam + 10;
                    ctx.globalAlpha = 0.35 + (still ? 0.2 : 0.3 * Math.sin(ms / 500 + i));
                    ctx.fillRect(Math.round(sx), Math.round(sy), 1, 1);
                }
                ctx.globalAlpha = 1;
            }
            // the frozen course, moved down as the view pans up
            if (cam < RUN_H) ctx.drawImage(s.back, 0, cam, RUN_W, RUN_H);
            // far-off hat stacks below, while flying
            if (cam > RUN_H * 0.5) {
                ctx.globalAlpha = Math.min(1, (cam - RUN_H * 0.5) / (RUN_H * 0.4)) * 0.6;
                ctx.fillStyle = s.dark ? '#7a6a9a' : '#6f88a3';
                s.hills.forEach(function (q) {
                    var x = (q.x - s.scroll * 0.6) % (14 * 52);
                    if (x < -20) x += 14 * 52;
                    for (var j = 0; j < q.h; j += 4) ctx.fillRect(Math.round(x + (j % 8 ? 1 : 0)), 150 - 2 - j - 3, q.w - (j % 8 ? 2 : 0), 3);
                });
                ctx.globalAlpha = 1;
            }
            // the steps (fading once the climb is over)
            var stepA = s.phase == 'climb' || s.phase == 'door' ? 1 :
                s.phase == 'down' ? Math.max(0, 1 - s.t / 0.6) :
                s.phase == 'rise' ? Math.max(0, 1 - s.t / 0.8) : 0;
            if (stepA > 0) drawSteps(ctx, s.stairX, cam, stepA, s.tw, s.gameId);
            if (s.flash > 0 && s.phase == 'climb') {
                // landed: the step lights up
                ctx.globalAlpha = s.flash * 0.8;
                ctx.fillStyle = s.dark ? '#fff6c8' : '#ffd23a';
                ctx.fillRect(Math.round(s.stairX + s.step * STEP_DX) - 4, STEP_TOP[s.step] + cam - 4, STEP_W + 8, STEP_H + 8);
                ctx.globalAlpha = 1;
            }
            // sky stars
            if (s.phase == 'fly' || s.phase == 'descend' || s.phase == 'rise') {
                s.stars.forEach(function (q) {
                    if (q.x < -10 || q.x > RUN_W + 10) return;
                    if (q.got) {
                        if (q.t > 0.4 || still) return;
                        ctx.globalAlpha = 1 - q.t / 0.4;
                        star(ctx, q.x, q.y - q.t * 20, 1 + q.t * 3);
                        ctx.globalAlpha = 1;
                        return;
                    }
                    star(ctx, q.x, q.y + (still ? 0 : Math.sin(ms / 300 + q.x) * 1.5), 1);
                });
            }
            // the unicorn
            var spr = s.spr;
            if (s.phase == 'climb' || s.phase == 'down' || s.phase == 'door') {
                var standing = !s.hop && s.phase == 'climb';
                var sp = standing ? spr.run[Math.floor(ms / 400) % 2] : spr.jump;
                drawUni(ctx, sp, s.ux, s.feet - Trex.config.HEIGHT + cam);
                if (s.phase == 'climb' && !s.hop && s.step < 2) hint(ctx, s, cam, ms, still);
            } else if (s.phase == 'count') {
                drawUni(ctx, spr.jump, s.x0, s.r.tRex.yPos);
            } else {
                var bob = s.phase == 'fly' && !still ? Math.sin(ms / 180) * 1.5 : 0;
                if (s.phase == 'fly' && !still) trail(ctx, s);
                drawUni(ctx, spr.jump, s.fx, s.fy + bob);
            }
            if (s.phase == 'fly' || (s.phase == 'descend' && s.t < 0.6)) {
                text(ctx, '★ ' + s.got + ' / ' + FLY_STARS, RUN_W - 8, 6, 11, s.dark ? '#ffe08a' : '#7a5200', 'right');
            }
            if (s.phase == 'count') countdown(ctx, s);
        }

        function star(ctx, x, y, z) {
            x = Math.round(x); y = Math.round(y);
            var light = !s0dark();
            ctx.fillStyle = light ? '#e0a100' : '#ffd34d';
            var Z = z || 1, rows = STAR_BMP;
            for (var j = 0; j < rows.length; j++) {
                for (var i = 0; i < rows[j].length; i++) {
                    var ch = rows[j].charAt(i);
                    if (ch == '.') continue;
                    ctx.fillStyle = ch == 'W' ? '#fffbe8' : light ? '#e0a100' : '#ffd34d';
                    ctx.fillRect(Math.round(x + (i - 4) * Z), Math.round(y + (j - 4) * Z), Math.ceil(Z), Math.ceil(Z));
                }
            }
        }
        var STAR_BMP = [
            '....G....',
            '....G....',
            '...GWG...',
            'GGGGWGGGG',
            '.GGGGGGG.',
            '..GGGGG..',
            '..GGGGG..',
            '.GGG.GGG.',
            '.G.....G.'];
        function s0dark() { return scene ? scene.dark : false; }

        function trail(ctx, s) {
            var cols = ['#ff8fb1', '#ffd34d', '#8fe3b0', '#8fc7ff', '#c9a7ff'];
            for (var i = 0; i < 5; i++) {
                ctx.globalAlpha = 0.5;
                ctx.fillStyle = cols[i];
                ctx.fillRect(Math.round(s.fx - 34), Math.round(s.fy + 24 + i * 2), 50, 2);
            }
            ctx.globalAlpha = 1;
        }

        function hint(ctx, s, cam, ms, still) {
            // "jump": a small arrow over the next step, after a moment
            if (s.idle < (s.bright ? 0.15 : 0.5)) return;
            var nx = s.stairX + (s.step + 1) * STEP_DX + STEP_W / 2, ny = STEP_TOP[s.step + 1] + cam - 8 - (still ? 0 : Math.abs(Math.sin(ms / 250)) * 3);
            ctx.fillStyle = s.dark ? '#ffe08a' : '#a06a00';
            ctx.fillRect(Math.round(nx) - 1, Math.round(ny), 3, 4);
            ctx.fillRect(Math.round(nx) - 3, Math.round(ny) + 1, 7, 1);
            ctx.fillRect(Math.round(nx) - 2, Math.round(ny), 5, 1);
            ctx.fillRect(Math.round(nx), Math.round(ny) - 1, 1, 1);
            if (s.idle > (s.bright ? 0.5 : 1.1)) {
                var touchy = R.touchMode || (navigator.maxTouchPoints > 0);
                text(ctx, touchy ? 'TAP TO CLIMB' : 'JUMP TO CLIMB', RUN_W / 2, 6, 9, s.dark ? '#fff6d0' : '#5a3d00', 'center');
            }
        }

        // words drawn for a computer come out tiny on a phone (the run is ~330px wide there)
        function tk() { var w = scene && scene.cv.clientWidth; return w > 0 && w < 500 ? 1.8 : 1; }
        function text(ctx, str, x, y, size, color, align) {
            ctx.font = 'bold ' + Math.round(size * tk()) + 'px ui-monospace, Menlo, Consolas, monospace';
            ctx.textAlign = align || 'left';
            ctx.textBaseline = 'top';
            ctx.fillStyle = color;
            ctx.fillText(str, x, y);
        }

        function countdown(ctx, s) {
            var n = 3 - Math.floor(s.t / 0.65);
            if (n < 1) return;
            var f = (s.t % 0.65) / 0.65;
            ctx.globalAlpha = 0.85;
            ctx.fillStyle = '#1d1330';
            ctx.beginPath();
            ctx.arc(RUN_W / 2, RUN_H / 2 - 8, 24, 0, Math.PI * 2);
            ctx.fill();
            ctx.globalAlpha = 1;
            ctx.font = 'bold 32px ui-monospace, Menlo, Consolas, monospace';
            ctx.textAlign = 'center'; ctx.textBaseline = 'top'; ctx.fillStyle = '#ffd34d';
            ctx.fillText(String(n), RUN_W / 2, RUN_H / 2 - 26 - (1 - f) * 2);
        }

        // ============================================================ hooks
        game.on('beginRun', function (r) {
            if (scene) close(false);
            runner = r;
            on = !(enabled('first-person') || enabled('cheat-museum'));
            seed = r.seed >>> 0;
            made = 0;
            st = null;
            parts.length = 0;
            note = null;
            debugUsed = !!forced;
            rookieRun = on && api.rookie();
            nextAt = rookieRun ? ROOKIE_AT : FIRST_SCORE + unit(seed, 0, 10) * 200;
        });
        game.on('obstacle', function (o) {
            try { if (forced) debugUsed = true; onObstacle(o); } catch (e) { }
        });
        game.on('tick', function (r) { try { if (st && st.state == 'up') tell.sample(r); } catch (e) { } });
        game.on('draw', function (ctx, r) {
            try { onDrawLogic(r); } catch (e) { }
            try { drawCourse(ctx, r, false); } catch (e) { }
        });
        game.on('repaint', function (ctx, r) { try { drawCourse(ctx, r, true); } catch (e) { } });
        game.on('gameOver', function () { if (st && st.state == 'up') st = null; });
        game.on('cheat', function () { st = null; });
        game.on('resume', function (r) {
            // somebody else resumed the run under the scene: freeze it again
            if (scene && !selfResume && r === scene.r && r.playing) r.stop();
        });
        game.on('ready', registerHat);

        // ============================================================ api
        api.force = function (what) {
            var games = (HatDash.secretDoors && HatDash.secretDoors.games) || [];
            if (what == null || what == 'sky') forced = 'sky';
            else if (what == 'door' || games.indexOf(what) >= 0) forced = what;
            else return false;
            debugUsed = true;
            return true;
        };
        Object.defineProperty(api, 'course', { configurable: true, get: function () { return st; } });
        Object.defineProperty(api, 'scene', { configurable: true, get: function () { return scene; } });
        api.stats = function () { return JSON.parse(JSON.stringify(stats)); };
        api.leave = function () { giveUp(); };
        // stop the scene's clock, then advance it by hand (tests, screenshots)
        api.manual = function (v) { manual = v !== false; };
        api.step = function (n, press) {
            var s = scene;
            if (!s) return null;
            if (press === true || press === 'hold') s.press = true;
            if (press === 'hold') s.held = true;
            if (press === 'release') s.held = false;
            try {
                if (!s.back) prepare(s);
                for (var i = 0; i < (n || 1) && scene === s; i++) update(s, 1 / 60);
                if (scene === s) render(s);
            } catch (e) { console.error('stairway:', e); close(true); }
            return scene ? { phase: scene.phase, step: scene.step, got: scene.got } : null;
        };
    }

    HatDash.registerMod({
        id: 'stairway',
        name: 'Stairway',
        description: 'Some steps lead up. Some lead somewhere else.',
        author: 'Hat Dash',
        gameplay: false,
        setup: setup
    });
})(typeof self != 'undefined' ? self : this);
