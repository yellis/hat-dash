/*
 * Hat Dash mod: autopilot (the "bot league").
 *
 * In December 2020 several people posted bots on Meta that played Hat Dash for
 * them. This one is a mod, so it is allowed: its runs are filed under their
 * own leaderboard category ("autopilot"), never next to human scores.
 *
 * How it plays
 *   Every tick it takes a snapshot of the game (unicorn, physics constants,
 *   obstacles on screen), then simulates the next ~1.5 seconds itself, using
 *   the same arithmetic as engine.js (Trex.updateJump, Obstacle.update,
 *   checkForCollision). It searches over "wait / jump / release jump early
 *   (short hop) / speed-drop" and picks the first action, in order of
 *   preference, that still leaves a way past every obstacle it can see.
 *   Then it does the same thing again next tick.
 *
 * Things worth copying from this file
 *   - A bot only ever calls runner.input('J'|'j'|'D'|'d'), exactly like the
 *     keyboard does, so its runs are ordinary replays that the referee can
 *     re-run. The inputs are recorded, so the referee does not need the bot.
 *   - setup() does nothing when game.headless: in the verifier (and in the
 *     ghost worker) the recorded inputs carry the run, and a bot playing on top
 *     of them would press the keys twice.
 *   - The brain is a plain function (decide(snapshot(...))) with no access to
 *     the page, so tools/verify.js can load this file and use the same bot to
 *     produce test replays (`node tools/verify.js --bot`).
 *
 * Why gameplay: true? It presses keys, so it changes the score, and a score
 * made with it must not be ranked with human scores.
 *
 * On the page it sets HatDash.botRunning = true: read that (or the page's
 * HatDash.runCounts()) before giving the player anything for a run. It works
 * with every difficulty, Relaxed included: the brain reads the speed limit
 * from the running game.
 */
(function (root) {
    'use strict';

    var HORIZON = 90;   // how many ticks ahead to look (1.5 s)
    var FPS = 60;
    // The bot very rarely crashes by itself, and a replay code has a size
    // limit (sim.js MAX_CODE_LENGTH). So after 10 minutes it clocks off and
    // hands the keys back: the run ends the usual way, in a pile of hats.
    var RETIRE_TICKS = 60 * 60 * 10;
    // The demo on the page (not the referee): it pauses once it has shown
    // every year (TRIP_YEARS of ERA_POINTS, or Through the years' own cycle)
    // and played at least DEMO_MIN_TICKS, at the start of a year.
    var ERA_POINTS = 150;
    var TRIP_YEARS = 12;               // 2011 to 2022
    var DEMO_MIN_TICKS = 60 * 90;      // 90 seconds

    /**
     * Copy everything the brain needs out of the running game into plain
     * numbers and arrays. internals = Runner.internals.
     */
    function snapshot(r, internals, tickMs) {
        var t = r.tRex;
        var c = t.config;
        var obstacles = [];
        var list = r.horizon.obstacles;
        for (var i = 0; i < list.length; i++) {
            var o = list[i];
            if (o.remove) continue;
            var boxes = [];
            for (var b = 0; b < o.collisionBoxes.length; b++) {
                var cb = o.collisionBoxes[b];
                boxes.push([cb.x, cb.y, cb.width, cb.height]);
            }
            obstacles.push({
                x: o.xPos, y: o.yPos,
                w: o.typeConfig.width * o.size, h: o.typeConfig.height,
                off: o.typeConfig.speedOffset ? o.speedOffset : 0,
                boxes: boxes
            });
        }
        var tBoxes = [];
        var src = internals.Trex.collisionBoxes.RUNNING;
        for (var k = 0; k < src.length; k++) {
            tBoxes.push([src[k].x, src[k].y, src[k].width, src[k].height]);
        }
        return {
            tickMs: tickMs,
            x: t.xPos, y: t.yPos, v: t.jumpVelocity,
            jumping: !!t.jumping, reached: !!t.reachedMinHeight,
            drop: !!t.speedDrop, ducking: !!t.ducking,
            ground: t.groundYPos, minJumpY: t.minJumpHeight,
            maxJumpY: c.MAX_JUMP_HEIGHT, gravity: c.GRAVITY,
            dropV: c.DROP_VELOCITY, jumpV: c.INIITAL_JUMP_VELOCITY,
            dropCoef: c.SPEED_DROP_COEFFICIENT, W: c.WIDTH, H: c.HEIGHT,
            boxes: tBoxes,
            speed: r.currentSpeed, acc: r.config.ACCELERATION,
            maxSpeed: r.config.MAX_SPEED,
            obstacles: obstacles
        };
    }

    /**
     * For each future tick k (0 = this tick), the y positions of the unicorn
     * that would collide, as a list of open intervals [lo, hi].
     * Mirrors Horizon.updateObstacles + checkForCollision (which only ever
     * tests the first obstacle still on screen).
     */
    function dangerMap(s) {
        var obs = s.obstacles.map(function (o) { return { x: o.x, o: o }; });
        var speed = s.speed;
        var map = [];
        var last = -1;
        for (var k = 0; k < HORIZON; k++) {
            for (var i = 0; i < obs.length; i++) {
                obs[i].x -= Math.floor(((speed + obs[i].o.off) * FPS / 1000) * s.tickMs);
            }
            while (obs.length && obs[0].x + obs[0].o.w <= 0) obs.shift();
            var spans = null;
            if (obs.length) {
                var ox = obs[0].x, o = obs[0].o;
                // simple outer bounds check, x part
                if (s.x < ox + o.w && s.x + s.W > ox) {
                    var outLo = o.y - s.H, outHi = o.y + o.h;
                    for (var a = 0; a < s.boxes.length; a++) {
                        var tb = s.boxes[a];
                        for (var b = 0; b < o.boxes.length; b++) {
                            var ob = o.boxes[b];
                            var bx = ox + ob[0];
                            if (s.x + tb[0] < bx + ob[2] && s.x + tb[0] + tb[2] > bx) {
                                var lo = Math.max(outLo, o.y + ob[1] - tb[1] - tb[3]);
                                var hi = Math.min(outHi, o.y + ob[1] + ob[3] - tb[1]);
                                if (lo < hi - 1) {
                                    (spans = spans || []).push(lo, hi);
                                }
                            }
                        }
                    }
                }
            }
            map.push(spans);
            if (spans) last = k;
            if (speed < s.maxSpeed) speed = Math.min(s.maxSpeed, speed + s.acc);
        }
        map.last = last;
        return map;
    }

    function hits(spans, y) {
        if (!spans) return false;
        for (var i = 0; i < spans.length; i += 2) {
            if (y > spans[i] && y < spans[i + 1]) return true;
        }
        return false;
    }

    /**
     * Apply an action at the start of a tick, then the jump physics of that
     * tick (Runner.input + Trex.updateJump). Returns a new state or null if
     * the action would do nothing.
     */
    function act(s, st, a, speed) {
        var n = { y: st.y, v: st.v, jumping: st.jumping, reached: st.reached, drop: st.drop };
        if (a == 'J') {
            if (n.jumping) return null;
            n.v = s.jumpV - speed / 10;
            n.jumping = true;
            n.reached = false;
            n.drop = false;
        } else if (a == 'j') {
            if (!(n.jumping && n.reached && n.v < s.dropV)) return null;
            n.v = s.dropV;
        } else if (a == 'D') {
            if (!n.jumping || n.drop) return null;
            n.drop = true;
            n.v = 1;
        }
        if (n.jumping) {
            n.y += Math.round(n.drop ? n.v * s.dropCoef : n.v);
            n.v += s.gravity;
            if (n.y < s.minJumpY || n.drop) n.reached = true;
            if ((n.y < s.maxJumpY || n.drop) && n.reached && n.v < s.dropV) n.v = s.dropV;
            if (n.y > s.ground) {
                n.y = s.ground; n.v = 0; n.jumping = false; n.drop = false; n.reached = false;
            }
        }
        return n;
    }

    /**
     * Best number of ticks survived from state st at tick k (HORIZON = made it).
     * `order` is the preference order of actions in the air.
     */
    function search(s, map, speeds, st, k, memo, order) {
        if (k >= HORIZON || k > map.last) return HORIZON;
        var key = st.jumping ? k + ',' + st.y + ',' + st.v + ',' + st.reached + ',' + st.drop : k + ',g';
        var m = memo[key];
        if (m !== undefined) return m;
        var best = k;
        var acts = st.jumping ? order : GROUND;
        for (var i = 0; i < acts.length && best < HORIZON; i++) {
            var n = act(s, st, acts[i], speeds[k]);
            if (!n || hits(map[k], n.y)) continue;
            var d = search(s, map, speeds, n, k + 1, memo, order);
            if (d > best) best = d;
        }
        memo[key] = best;
        return best;
    }

    var GROUND = ['', 'J'];
    var AIR = ['D', 'j', ''];

    /**
     * The whole brain: snapshot in, one input out ('' = do nothing).
     * Pure and deterministic. `air` (optional) is the order of preference
     * for what to do in the air; the default ['D', 'j', ''] drops as soon as
     * it safely can. ['', 'j', 'D'] presses far less (see the bot league in
     * docs/LEADERBOARD.md).
     */
    function decide(s, air) {
        air = air || AIR;
        if (s.ducking) return 'd'; // somebody pressed down; stand up
        var map = dangerMap(s);
        var speeds = [];
        var sp = s.speed;
        for (var k = 0; k < HORIZON; k++) {
            speeds.push(sp);
            if (sp < s.maxSpeed) sp = Math.min(s.maxSpeed, sp + s.acc);
        }
        var st = { y: s.y, v: s.v, jumping: s.jumping, reached: s.reached, drop: s.drop };
        var acts = st.jumping ? air : GROUND;
        var memo = {};
        var bestA = acts[0], best = -1;
        for (var i = 0; i < acts.length; i++) {
            var n = act(s, st, acts[i], speeds[0]);
            if (!n || hits(map[0], n.y)) continue;
            var d = search(s, map, speeds, n, 1, memo, air);
            if (d > best) { best = d; bestA = acts[i]; }
            if (d >= HORIZON) break;
        }
        return bestA;
    }

    var brain = { snapshot: snapshot, decide: decide, HORIZON: HORIZON, RETIRE_TICKS: RETIRE_TICKS };

    root.HatDash.registerMod({
        id: 'autopilot',
        name: 'Autopilot',
        description: 'A bot plays for you; its scores go in the bot league.',
        author: 'Hat Dash',
        gameplay: true,
        brain: brain,
        setup: function (game) {
            // In the verifier and the ghost worker the replay's recorded
            // inputs already contain everything the bot did.
            if (game.headless) return;
            // For the page and other mods: the bot is at the keys, so this run
            // is nobody's. It never counts for anything personal: no high
            // score, no personal best, no hats, no year unlocks (see
            // HatDash.runCounts() in play/js/hatdash.js). Its replay still
            // goes to the bot league, which is what the autopilot is for.
            root.HatDash.botRunning = true;
            // ---- the demo (page only). The bot shows how it is done; the
            // viewer can take over at any moment, and by default the demo
            // pauses once it has shown every year (and played at least
            // DEMO_MIN_TICKS), with a card: "Your turn" or "Keep watching".
            // Pausing and taking over never touch the simulation: a paused
            // run carries on tick for tick, so a bot run's replay is the
            // same whether or not anybody paused it. Taking over throws the
            // bot's run away (it is not ended, so it records nothing) and
            // starts an ordinary run in the same mode and difficulty.
            var demo = { on: true, ended: false, keep: false, lastStep: -1 };
            var doc = root.document;
            var HD = root.HatDash;
            function score(r) { return r.distanceMeter.getActualDistance(Math.ceil(r.distanceRan)); }
            /** Points in one trip through every year: Through the years' cycle, else 12 years of 150. */
            function tripPoints() {
                var tm = HD.timeMachine, step = (tm && tm.eraPoints) || ERA_POINTS;
                try {
                    if (tm && tm.yearAtScore && tm.yearAtScore(0)) {
                        var first = tm.yearAtScore(0);
                        for (var k = 1; k <= 40; k++) if (tm.yearAtScore(k * step) === first) return k * step;
                    }
                } catch (e) { }
                return TRIP_YEARS * step;
            }
            function touch() { return !!(doc.body && doc.body.classList.contains('touch')); }

            var line = null, card = null;
            function under() { return doc.querySelector('.interstitial-wrapper'); }
            function el(tag, cls, text) {
                var e = doc.createElement(tag);
                if (cls) e.className = cls;
                if (text) e.textContent = text;
                return e;
            }
            function paintLine() {
                if (!doc.body) return;
                if (!line) {
                    var w = under();
                    if (!w) return;
                    line = el('p', 'hd-bot-line');
                    line.setAttribute('aria-live', 'polite');
                    w.insertAdjacentElement('afterend', line);
                }
                var r = game.Runner.instance_;
                var started = !!(r && r.activated);
                line.hidden = !demo.on || demo.ended;
                line.textContent = !started ?
                    (touch() ? 'Watch the bot: tap the game and it plays. It shows how it is done; tap again whenever you want to take over.'
                        : 'Watch the bot: press Space and it plays. It shows how it is done; press Space again whenever you want to take over.') :
                    (touch() ? 'The bot shows how it is done: watch its timing, then tap the game to take over.'
                        : 'The bot shows how it is done: watch its timing, then press Space to take over.');
            }

            /** Hand the keys to the viewer: a fresh, ordinary run in the same mode and difficulty. */
            function takeOver() {
                var r = game.Runner.instance_;
                demo.on = false;
                demo.ended = false;
                HD.botRunning = false;
                var i = (HD.enabledMods || []).indexOf('autopilot');
                if (i >= 0) HD.enabledMods.splice(i, 1); // it changes no rules: the next run is an ordinary one
                hideCard();
                paintLine();
                try { if (HD.botTakenOver) HD.botTakenOver(); } catch (e) { }
                if (r) {
                    r.stop();           // the bot's run is dropped, not ended: nothing to record
                    r.crashed = false;
                    r.restart();
                }
                try { if (HD.toast) HD.toast('Your turn. This run is yours: it counts.', { kind: 'hat' }); } catch (e) { }
            }
            function keepWatching() {
                demo.keep = true;
                demo.ended = false;
                hideCard();
                paintLine();
                var r = game.Runner.instance_;
                if (r && !r.crashed) r.play();
            }
            function hideCard() { if (card) { card.remove(); card = null; } }
            function endDemo(r) {
                demo.ended = true;
                r.stop();
                paintLine();
                hideCard();
                card = el('div', 'hd-bot-card');
                card.setAttribute('role', 'dialog');
                card.setAttribute('aria-label', 'The demo is over');
                card.appendChild(el('p', 'hd-bot-card-title', 'That is the whole trip. Your turn.'));
                card.appendChild(el('p', 'hd-bot-card-text', 'The bot has shown every Winter Bash year once, in ' +
                    score(r) + ' points. Now you try: your run counts as usual.'));
                var row = el('div', 'hd-bot-card-row');
                var play = el('button', 'btn btn-primary', 'Play');
                play.type = 'button';
                play.addEventListener('click', takeOver);
                var keep = el('button', 'btn', 'Keep watching');
                keep.type = 'button';
                keep.title = 'The bot carries on, until it clocks off after ten minutes.';
                keep.addEventListener('click', keepWatching);
                row.appendChild(play);
                row.appendChild(keep);
                card.appendChild(row);
                var w = under();
                if (w) w.insertAdjacentElement('afterend', card);
                try { play.focus({ preventScroll: true }); } catch (e) { }
            }

            game.on('tick', function (r) {
                if (!demo.on) return;
                if (!r.playing || r.crashed || !r.activated || r.playingIntro) return;
                if (r.tick >= RETIRE_TICKS) return; // clocked off: see below
                var a = decide(snapshot(r, game.internals, game.Runner.TICK_MS));
                if (a) r.input(a);
                // the end of the demo: at the start of a year, once the trip is done and the minimum time is up
                if (!demo.keep && !demo.ended && r.runActive) {
                    var s = score(r), step = Math.floor(s / ERA_POINTS);
                    if (step !== demo.lastStep) {
                        demo.lastStep = step;
                        if (s >= tripPoints() && r.tick >= DEMO_MIN_TICKS) endDemo(r);
                    }
                }
            });
            game.on('beginRun', function () { demo.lastStep = -1; if (demo.on) { demo.ended = false; hideCard(); } paintLine(); });
            game.on('ready', paintLine);
            game.on('resume', function () { if (demo.ended) { demo.ended = false; demo.keep = true; hideCard(); paintLine(); } });

            // Space / Up (or a tap or click on the game) while the bot plays: take over.
            // Captured before the game sees it, so the bot's run gets no stray input.
            function wantsKeys(r) {
                return demo.on && r && r.activated && !r.crashed && !r.playingIntro && (r.tick > 30 || demo.ended);
            }
            function intercept(e) {
                var r = game.Runner.instance_;
                if (!wantsKeys(r)) return;
                if (e.type == 'keydown') {
                    if (e.ctrlKey || e.metaKey || e.altKey) return;
                    if (e.target && /^(INPUT|TEXTAREA|SELECT|BUTTON|A)$/.test(e.target.tagName)) return;
                    if (e.keyCode != 32 && e.keyCode != 38) return;
                } else {
                    var t = e.target;
                    if (!t || !t.closest || !(t.closest('.runner-container') || t.closest('.jump-pad'))) return;
                }
                e.preventDefault();
                e.stopImmediatePropagation();
                takeOver();
            }
            root.addEventListener('keydown', intercept, true);
            root.addEventListener('touchstart', intercept, { capture: true, passive: false });
            root.addEventListener('mousedown', intercept, true);

            game.Runner.addStyles(
                '.hd-bot-line { text-align: center; margin: 6px 0; font-size: 14px; color: var(--plum, #8a2456); font-weight: bold; }' +
                '.hd-bot-card { max-width: 520px; margin: 8px auto; padding: 12px 16px; border: 2px solid var(--plum, #8a2456); border-radius: 10px; background: var(--panel, #fff); text-align: center; }' +
                '.hd-bot-card-title { font-weight: bold; font-size: 18px; margin: 0 0 4px; }' +
                '.hd-bot-card-text { margin: 0 0 10px; font-size: 14px; }' +
                '.hd-bot-card-row { display: flex; gap: 8px; justify-content: center; flex-wrap: wrap; }' +
                '.hd-bot-card-row .btn { min-height: 44px; min-width: 120px; }');

            // A label, so nobody mistakes the bot for a person.
            game.on('draw', function (ctx, r) {
                if (!r.runActive || !demo.on) return;
                ctx.save();
                var cw = ctx.canvas && ctx.canvas.clientWidth, big = cw > 0 && cw < 500;
                ctx.font = 'bold ' + (big ? 18 : 11) + 'px monospace';
                var label = r.tick < RETIRE_TICKS ? 'AUTOPILOT' : 'AUTOPILOT OFF DUTY: your turn';
                var y = big ? 18 : 12, h = big ? 22 : 14, w = ctx.measureText(label).width + (big ? 10 : 6);
                // on a light plate: the plum text reads on every year's sky, night years included
                ctx.fillStyle = 'rgba(255,255,255,0.88)';
                ctx.fillRect(596 - w + (big ? 5 : 3), y - h + (big ? 5 : 3), w, h);
                ctx.fillStyle = '#8a2456';
                ctx.textAlign = 'right';
                ctx.fillText(label, 596, y);
                ctx.restore();
            });
        }
    });
})(typeof self != 'undefined' ? self : this);
