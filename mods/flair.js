/*
 * Hat Dash mod: flair. Small cosmetic delights for Arcade (mods/relaxed.js).
 * Cosmetic and default-on; off in Classic (the page loads no default mods
 * there, and this mod does nothing unless Arcade's rules are on).
 *
 *   1. Near-miss style. Clearing a stack or passing a pennant by NEAR (4) px
 *      or less, measured on the collision boxes that count (Arcade's
 *      forgiving ones), is a "close one" (ducking under a pennant is always
 *      that close, so there only a late duck or a tight jump counts): a
 *      sparkle trail, a "Close one! ×3" pop and a style meter in the bottom
 *      right corner. Close ones within
 *      COMBO_TICKS (6 s) of each other build a combo; a hit ends it. The best
 *      combo of a run goes on the game-over card. Display only: no score.
 *   2. Streak glow. After a daily-quest streak (play/js/quests.js) of 3 days
 *      the unicorn's mane glows softly; a little more at 7, and at 30 it
 *      slowly turns through the rainbow.
 *   3. The rainbow pennant. Once a UTC day, one pennant (the 1st, 2nd or 3rd
 *      of a run, picked by the day) is a rainbow, until you pass under it.
 *      Do, and the rest of that run has a strange sky and its sounds go
 *      dreamy. It is in the "Secrets found" list (mods/secret-doors.js reads
 *      HatDash.secretExtras), and a run that jumps over it says so on the
 *      game-over card (HatDash.secrets.passed).
 *   4. Play as the hat. Hold Duck (↓) for 10 seconds on the start screen or
 *      after a crash (on a touch screen: press and hold the game after a
 *      crash), and for the next run the unicorn is a walking top hat.
 *
 * Cosmetic: page only (it returns at once when headless, so the referee and
 * the ghost worker never see it), never calls game.rng(), and changes nothing
 * the engine reads: the near-miss detector only reads positions and boxes, a
 * marked pennant is only drawn differently, and the hat is drawn where the
 * unicorn would be (its collision boxes are the unicorn's).
 *
 * Nothing is drawn over the top-left corner (the Arcade hearts column and the
 * plates beside it, x up to 198), the year banner or the score: see blocked().
 *
 * Tests: tests/unit/flair.test.js. Console: HatDash.flair.
 */
(function (root) {
    'use strict';

    var NEAR = 4;             // px of clearance or less: a close one
    var COMBO_TICKS = 360;    // 6 s to the next close one, or the combo ends
    var POP_TICKS = 55;
    var HOLD_MS = 10000;      // play as the hat: how long Duck is held
    var GLOW_AT = [3, 7, 30]; // streak days for each step of the mane's glow
    var RAINBOW = ['#e8402c', '#f48024', '#f5c400', '#3bb54a', '#2f8fe0', '#7a3cc8'];

    // ------------------------------------------------------------ pure parts

    /** a box as the engine's boxCompare reads it: x, y, width, height */
    function gap(a, b) {
        var gx = Math.max(b.x - (a.x + a.width), a.x - (b.x + b.width));
        var gy = Math.max(b.y - (a.y + a.height), a.y - (b.y + b.height));
        return Math.max(gx, gy); // < 0: they overlap (boxCompare is true)
    }

    /**
     * How close an obstacle is to the unicorn, on the boxes the engine's
     * checkForCollision uses (the same outer check, then every pair of boxes).
     * { hit: what checkForCollision says, gap: px between the nearest boxes
     * (0 when hit), overlapX: the two are level with each other, above: the
     * obstacle's lowest box is above the unicorn's highest one }.
     */
    function measure(o, t, Trex) {
        var ow = o.typeConfig.width * o.size, oh = o.typeConfig.height;
        var outerT = { x: t.xPos, y: t.yPos, width: t.config.WIDTH, height: t.config.HEIGHT };
        var outerO = { x: o.xPos, y: o.yPos, width: ow, height: oh };
        var tb = t.ducking ? Trex.collisionBoxes.DUCKING : Trex.collisionBoxes.RUNNING;
        var ob = o.collisionBoxes;
        var min = Infinity, top = Infinity, bottom = -Infinity, left = Infinity, right = -Infinity, i, j;
        for (i = 0; i < tb.length; i++) {
            top = Math.min(top, t.yPos + tb[i].y);
            left = Math.min(left, t.xPos + tb[i].x);
            right = Math.max(right, t.xPos + tb[i].x + tb[i].width);
        }
        for (j = 0; j < ob.length; j++) bottom = Math.max(bottom, o.yPos + ob[j].y + ob[j].height);
        for (i = 0; i < tb.length; i++) {
            var a = { x: t.xPos + tb[i].x, y: t.yPos + tb[i].y, width: tb[i].width, height: tb[i].height };
            for (j = 0; j < ob.length; j++) {
                var g = gap(a, { x: o.xPos + ob[j].x, y: o.yPos + ob[j].y, width: ob[j].width, height: ob[j].height });
                if (g < min) min = g;
            }
        }
        var hit = gap(outerT, outerO) < 0 && min < 0;
        return {
            hit: hit,
            gap: hit ? 0 : Math.max(0, min),
            overlapX: o.xPos < right && o.xPos + ow > left,
            above: bottom <= top
        };
    }

    /** FNV-1a, 32 bits: integer arithmetic only */
    function hash(s) {
        var h = 0x811c9dc5;
        for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
        return h >>> 0;
    }
    /** the UTC day of a time, "2026-12-08" */
    function utcDay(ms) { return new Date(ms).toISOString().slice(0, 10); }
    /** which pennant of a run is the rainbow one on a day: 1, 2 or 3 */
    function rainbowPick(day) { return 1 + hash('hatdash-rainbow-pennant|' + day) % 3; }
    /** how much the mane glows for a streak: 0 (not at all) to 3 */
    function glowTier(streak) {
        var n = 0;
        for (var i = 0; i < GLOW_AT.length; i++) if (streak >= GLOW_AT[i]) n = i + 1;
        return n;
    }

    /**
     * Places drawing must keep off, in the game's 600 × 150 units: the Arcade
     * hearts column and its plates (top left, x up to 198, taller on a phone
     * where they are drawn larger), the year banner (x 200 to 400) and the
     * score (right of it), both above y 50.
     */
    function blocked(x, y, phone) {
        if (x <= 200 && y < (phone ? 100 : 74)) return x < (phone ? 38 : 32) || x >= 100;
        return y < 50;
    }

    var pure = { measure: measure, gap: gap, rainbowPick: rainbowPick, utcDay: utcDay, glowTier: glowTier, blocked: blocked, NEAR: NEAR };

    root.HatDash.registerMod({
        id: 'flair',
        name: 'Flair',
        description: 'Arcade only, just for show: style combos for close ones, a glowing mane for a quest streak, and a few things to find.',
        author: 'Hat Dash',
        gameplay: false,
        setup: function (game) {
            var HD = root.HatDash;
            HD.flair = { _pure: pure };
            if (game.headless || !root.document) return;
            var R = game.Runner, Trex = game.internals.Trex, Obstacle = game.internals.Obstacle;
            var store = HD.store || { get: function (k, d) { return d; }, set: function () { } };

            // Arcade only: the rules mod is on (alone or under a twist)
            function arcade() { return HD.enabledMods.indexOf('relaxed') >= 0; }
            function light() { var t = HD.specialTell; try { return t ? t.isLight() : true; } catch (e) { return true; } }
            function today() { try { return HD.utcDay ? HD.utcDay() : utcDay(Date.now()); } catch (e) { return utcDay(Date.now()); } }
            function saved() {
                var s = store.get('flair', null);
                if (!s || typeof s != 'object' || Array.isArray(s)) s = {};
                if (typeof s.rainbowDay != 'string') s.rainbowDay = '';
                if (typeof s.rainbows != 'number' || !(s.rainbows >= 0)) s.rainbows = 0;
                if (typeof s.bestCombo != 'number' || !(s.bestCombo >= 0)) s.bestCombo = 0;
                if (typeof s.hats != 'number' || !(s.hats >= 0)) s.hats = 0;
                return s;
            }
            function streakNow() {
                try {
                    var q = HD.quests;
                    return q && q._test && q._test.streakNow ? q._test.streakNow(q.state()) : 0;
                } catch (e) { return 0; }
            }

            // ---------------------------------------------------- the run's state
            var on = false, runner = null, run = null;
            var sparkles = [], seed = 1;
            function rand() { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return (seed >>> 8) / 16777216; } // not game.rng(): drawing only
            function freshRun() {
                return {
                    combo: 0, best: 0, total: 0, until: -1, pop: null,
                    pennants: 0, rainbowAt: 0, strange: -1, glow: 0, hat: false
                };
            }
            var hatNext = false; // held Duck long enough: the next run is the hat's

            game.on('beginRun', function (r) {
                install();
                runner = r;
                on = arcade();
                run = freshRun();
                sparkles = [];
                seed = (r.seed >>> 0) || 1;
                restoreSound(r);
                if (!on) { hatNext = false; return; }
                run.glow = glowTier(streakNow());
                run.hat = hatNext;
                hatNext = false;
                if (run.hat) { var s = saved(); s.hats++; store.set('flair', s); }
                // the rainbow pennant: once a day, until it is found
                var st = saved();
                if (st.rainbowDay != today()) run.rainbowAt = rainbowPick(today());
            });

            game.on('obstacle', function (o) {
                if (!on || !run || !o || !o.typeConfig || o.typeConfig.type != 'PTERODACTYL') return;
                run.pennants++;
                if (run.rainbowAt && run.pennants == run.rainbowAt) o.hdRainbow = true;
            });

            // ------------------------------------------------- the near misses
            function closeOne(r, o) {
                run.combo = r.tick <= run.until ? run.combo + 1 : 1;
                run.until = r.tick + COMBO_TICKS;
                run.total++;
                if (run.combo > run.best) run.best = run.combo;
                run.pop = { at: r.tick, n: run.combo };
                for (var k = 0; k < 10; k++) spark(r, true);
                // the first close one ever: the play page says what Style is, once (play/js/hatdash.js)
                try { if (root.HatDash && root.HatDash.introduce) root.HatDash.introduce('style'); } catch (e) { }
            }
            function foundRainbow(r) {
                run.strange = r.tick;
                run.rainbowAt = 0;
                var s = saved();
                s.rainbowDay = today();
                s.rainbows++;
                store.set('flair', s);
                dreamy(r);
                try { if (HD.toast) HD.toast('🌈 You went under the rainbow pennant. Something is different now…'); } catch (e) { }
                try { if (HD.secrets && HD.secrets.refresh) HD.secrets.refresh(); } catch (e) { }
            }
            /** jumped over it (or hit it): the game-over card says so (mods/secret-doors.js) */
            function passedRainbow(r) {
                try {
                    var at = r.distanceMeter.getActualDistance(Math.ceil(r.distanceRan));
                    if (HD.secrets && HD.secrets.passed) HD.secrets.passed('rainbow', at, { label: 'a rainbow pennant', how: 'get under the rainbow pennant' });
                } catch (e) { }
            }
            function follow(r) {
                var t = r.tRex, obs = r.horizon.obstacles;
                for (var i = 0; i < obs.length; i++) {
                    var o = obs[i];
                    if (o.hdFlairDone) continue;
                    var f = o.hdFlair;
                    if (!f) {
                        if (o.xPos > t.xPos + t.config.WIDTH + 40) continue;
                        f = o.hdFlair = { min: Infinity, hit: false, under: true, level: false };
                    }
                    var m = measure(o, t, Trex);
                    if (m.hit || o.hdHit) f.hit = true;
                    // ducking under a pennant is always the same few px: only a late duck
                    // (standing as it came) or a tight jump over it is a close one
                    var duckedUnder = t.ducking && o.typeConfig.type == 'PTERODACTYL';
                    if (m.gap < f.min && !duckedUnder) f.min = m.gap;
                    if (m.overlapX) { f.level = true; if (!m.above) f.under = false; }
                    if (o.xPos + o.typeConfig.width * o.size < t.xPos + 4) {
                        o.hdFlairDone = true;
                        var hitIt = f.hit || o.hdHit;
                        if (o.hdRainbow) {
                            if (!hitIt && f.level && f.under) foundRainbow(r);
                            else passedRainbow(r);
                        }
                        if (hitIt) { run.combo = 0; continue; }
                        if (f.min <= NEAR) closeOne(r, o);
                    }
                }
                if (r.tick > run.until) run.combo = 0;
            }
            game.on('crash', function () { if (run) run.combo = 0; });

            // ------------------------------------------------------- sparkles
            function phone(ctx) { return (ctx.canvas && ctx.canvas.clientWidth || 600) < 500; }
            function spark(r, burst) {
                var t = r.tRex;
                sparkles.push({
                    d: r.distanceRan, x: t.xPos + 18 + rand() * (burst ? 40 : 10), y: t.yPos + 8 + rand() * 30,
                    vy: burst ? -0.6 - rand() : -0.15 - rand() * 0.3, life: 0, max: 26 + (rand() * 20 | 0), c: rand() * 4 | 0
                });
            }
            var SPARK_DARK = ['#ffe28a', '#ffffff', '#ffb3de', '#9fe7ff'], SPARK_LIGHT = ['#b07800', '#c2185b', '#6a3cc8', '#0b7fb0'];
            function drawSparkles(ctx, r) {
                var lit = light(), ph = phone(ctx), pal = lit ? SPARK_LIGHT : SPARK_DARK;
                ctx.save();
                for (var i = sparkles.length - 1; i >= 0; i--) {
                    var p = sparkles[i];
                    p.life++;
                    p.y += p.vy;
                    if (p.life > p.max) { sparkles.splice(i, 1); continue; }
                    var x = p.x - (r.distanceRan - p.d) * 0.6, y = p.y;
                    if (x < 0 || blocked(x, y, ph)) continue;
                    var k = 1 - p.life / p.max, s = p.life % 8 < 4 ? 2 : 1;
                    ctx.globalAlpha = 0.25 + 0.75 * k;
                    ctx.fillStyle = pal[p.c];
                    ctx.fillRect(Math.round(x) - s, Math.round(y), 2 * s + 1, 1); // a little plus
                    ctx.fillRect(Math.round(x), Math.round(y) - s, 1, 2 * s + 1);
                }
                ctx.restore();
            }

            // --------------------------------------- the pop and the style meter
            function plate(ctx, x, y, text, fs, gold) {
                ctx.font = 'bold ' + fs + 'px sans-serif';
                var w = Math.ceil(ctx.measureText(text).width) + 8, h = fs + 5;
                ctx.fillStyle = 'rgba(20,20,24,0.74)';
                ctx.fillRect(x, y, w, h);
                ctx.fillStyle = gold ? '#ffd23f' : '#ffffff';
                ctx.textBaseline = 'middle';
                ctx.fillText(text, x + 4, y + h / 2 + 1);
                return w;
            }
            function drawStyle(ctx, r) {
                var ph = phone(ctx), fs = ph ? 13 : 8;
                ctx.save();
                // the pop: right of the plates' column, below the banner, over nothing that can hurt
                var p = run.pop;
                if (p && r.tick - p.at < POP_TICKS) {
                    var age = r.tick - p.at;
                    ctx.globalAlpha = age < POP_TICKS - 12 ? 1 : (POP_TICKS - age) / 12;
                    plate(ctx, 206, (ph ? 74 : 70) - Math.min(age, 10), 'Close one!' + (p.n > 1 ? ' ×' + p.n : ''), ph ? 15 : 10, true);
                    ctx.globalAlpha = 1;
                }
                // the meter: bottom right, under the lane (obstacles stand on y 140)
                if (run.combo > 0) {
                    var text = 'STYLE ×' + run.combo, h = fs + 5;
                    ctx.font = 'bold ' + fs + 'px sans-serif';
                    var w = Math.ceil(ctx.measureText(text).width) + 8 + 30;
                    var x = 600 - w - 2, y = 150 - h;
                    plate(ctx, x, y, text, fs, false);
                    var left = Math.max(0, run.until - r.tick) / COMBO_TICKS;
                    ctx.fillStyle = 'rgba(255,255,255,0.25)';
                    ctx.fillRect(x + w - 30, y + h / 2 - 2, 26, 4);
                    ctx.fillStyle = '#ffd23f';
                    ctx.fillRect(x + w - 30, y + h / 2 - 2, Math.round(26 * left), 4);
                }
                ctx.restore();
            }

            // ------------------------------------------------- the strange sky
            function drawStrange(ctx, r) {
                var age = r.tick - run.strange;
                var a = Math.min(1, age / 90); // eases in over 1.5 s
                var hue = (age * 0.6 + 280) % 360;
                function band(alpha, h, sat, lit) {
                    // fades in from nothing at y 50 (the banner and the score stay as they are)
                    var g = ctx.createLinearGradient(0, 50, 0, 80);
                    g.addColorStop(0, 'hsla(' + h + ',' + sat + '%,' + lit + '%,0)');
                    g.addColorStop(1, 'hsla(' + h + ',' + sat + '%,' + lit + '%,' + alpha + ')');
                    return g;
                }
                ctx.save();
                // the world takes on a colour: luminance is kept, so everything reads as before
                ctx.globalCompositeOperation = 'color';
                ctx.fillStyle = band(0.4 * a, hue.toFixed(0), 90, 50);
                ctx.fillRect(0, 50, 600, 100);
                // and a pale wash of the opposite colour, which shows on a white sky too
                ctx.globalCompositeOperation = 'multiply';
                ctx.fillStyle = band(0.16 * a, ((hue + 180) % 360).toFixed(0), 90, 70);
                ctx.fillRect(0, 50, 600, 70);
                ctx.restore();
            }

            // --------------------------------------------------- the sounds
            function restoreSound(r) {
                if (r && r.hdFlairSound) { r.playSound = r.hdFlairSound; delete r.hdFlairSound; }
            }
            function dreamy(r) {
                if (r.hdFlairSound) return;
                var orig = r.playSound;
                r.hdFlairSound = orig;
                r.playSound = function (buf) {
                    if (!buf || !this.audioContext || R.muted) return orig.apply(this, arguments);
                    try {
                        var src = this.audioContext.createBufferSource();
                        src.buffer = buf;
                        src.playbackRate.value = 0.8; // lower and slower: a dream of the jump
                        src.connect(this.audioContext.destination);
                        src.start(0);
                    } catch (e) { return orig.apply(this, arguments); }
                };
                // a falling-then-rising little tune when it happens
                try {
                    var ac = r.audioContext;
                    if (!ac || R.muted) return;
                    var notes = [784, 659, 523, 587, 784, 1047];
                    notes.forEach(function (f, i) {
                        var o = ac.createOscillator(), g = ac.createGain(), t0 = ac.currentTime + i * 0.09;
                        o.type = 'triangle';
                        o.frequency.setValueAtTime(f, t0);
                        g.gain.setValueAtTime(0.0001, t0);
                        g.gain.linearRampToValueAtTime(0.06, t0 + 0.02);
                        g.gain.linearRampToValueAtTime(0.0001, t0 + 0.16);
                        o.connect(g); g.connect(ac.destination);
                        o.start(t0); o.stop(t0 + 0.18);
                    });
                } catch (e) { }
            }

            // ------------------------------------------------ the draw hook
            game.on('draw', function (ctx, r) {
                if (!on || !run || r !== runner) return;
                if (r.activated && !r.crashed) {
                    follow(r);
                    if (run.combo > 0 && r.tick % 2 === 0) spark(r, false);
                }
                if (sparkles.length) drawSparkles(ctx, r);
            });
            // The strange sky is drawn after the look has painted its sky (mods/time-machine.js
            // draws it behind everything, in its own 'draw', which runs after this mod's), and
            // before Arcade's hearts (added at the first run, after this): so added at the
            // first run too, from 'beginRun', which runs before Arcade's.
            // The pop and the meter come after it, so they keep their colours.
            var lateHooks = false;
            game.on('beginRun', function () {
                if (lateHooks) return;
                lateHooks = true;
                game.on('draw', function (ctx, r) {
                    if (!on || !run || r !== runner) return;
                    if (run.strange >= 0) drawStrange(ctx, r);
                    if (!r.crashed) drawStyle(ctx, r);
                });
                game.on('repaint', function (ctx, r) {
                    if (on && run && r === runner && run.strange >= 0) drawStrange(ctx, r);
                });
            });

            // ------------------------------------------- the game-over card
            var cardEl = null;
            game.on('gameOver', function () {
                if (!run) return;
                var api = HD.flair;
                api.lastRun = { best: run.best, total: run.total, rainbow: run.strange >= 0, hat: run.hat };
                if (!on) return;
                var newBest = false;
                if (run.best > 0 && !HD.botRunning) {
                    var s = saved();
                    if (run.best > s.bestCombo) { newBest = s.bestCombo > 0; s.bestCombo = run.best; store.set('flair', s); }
                }
                try { card(newBest); } catch (e) { }
            });
            function card(newBest) {
                var res = root.document.getElementById('result');
                if (!res) return;
                if (!cardEl) {
                    cardEl = root.document.createElement('p');
                    cardEl.id = 'result-style';
                    cardEl.className = 'small';
                    var after = root.document.getElementById('result-verdict');
                    if (after && after.parentNode === res) res.insertBefore(cardEl, after.nextSibling); else res.appendChild(cardEl);
                }
                var bits = [];
                if (run.best > 0) {
                    bits.push('✨ Style: best combo ×' + run.best + ' (' + run.total + ' close one' + (run.total == 1 ? '' : 's') + ')' +
                        (newBest ? ', your best yet' : ''));
                }
                if (run.strange >= 0) bits.push('🌈 You found today\'s rainbow pennant.');
                if (run.hat) bits.push('🎩 The hat ran this one.');
                cardEl.textContent = bits.join(' ');
                cardEl.hidden = !bits.length;
            }

            // ----------------------------- the unicorn: the glow, or the hat
            function inkColour() { return light() ? '#1b1b1f' : '#ffffff'; }
            function drawGlow(ctx, t, tier, tick) {
                // the mane runs down the back of the neck (see the sprite): its middle
                var cx = t.xPos + (t.ducking ? 44 : 50), cy = t.yPos + (t.ducking ? 26 : 13);
                var pulse = (tick >> 2) % 24, k = (pulse < 12 ? pulse : 24 - pulse) / 12; // 0..1..0 in 1.6 s
                var rad = 8 + tier * 3 + k * 2;
                var col = tier >= 3 ? 'hsl(' + ((tick * 2) % 360) + ',95%,' + (light() ? '50%' : '70%') + ')' :
                    light() ? '#ff7a00' : '#ffd86b';
                ctx.save();
                var g = ctx.createRadialGradient(cx, cy, 1, cx, cy, rad);
                g.addColorStop(0, col);
                g.addColorStop(1, 'rgba(255,255,255,0)');
                ctx.globalAlpha = (light() ? 0.5 : 0.4) + tier * 0.08;
                ctx.fillStyle = g;
                ctx.fillRect(cx - rad, cy - rad, 2 * rad, 2 * rad);
                ctx.restore();
            }
            function box(ctx, x, y, w, h, fill, ink) {
                ctx.fillStyle = ink;
                ctx.fillRect(x - 1, y - 1, w + 2, h + 2);
                ctx.fillStyle = fill;
                ctx.fillRect(x, y, w, h);
            }
            /** a plum top hat on two legs, where the unicorn's body is (its boxes are the unicorn's) */
            function drawHat(ctx, t) {
                var ink = inkColour(), crashed = t.status == Trex.status.CRASHED;
                var duck = t.ducking && !crashed;
                var step = t.jumping || crashed ? 0 : (t.currentFrame || 0) % 2;
                var x = t.xPos, y = t.yPos;
                ctx.save();
                if (duck) {
                    // squashed flat, ears of the brim out wide
                    var by = y + 24;
                    box(ctx, x + 26, by - 13, 24, 13, '#8a2456', ink);   // crown
                    box(ctx, x + 26, by - 5, 24, 3, '#f15b3f', ink);     // band
                    box(ctx, x + 18, by, 40, 3, '#6e1c45', ink);         // brim
                    box(ctx, x + 30 + step * 2, by + 3, 3, 4, '#1b1b1f', ink);
                    box(ctx, x + 42 - step * 2, by + 3, 3, 4, '#1b1b1f', ink);
                    ctx.fillStyle = '#ffffff';
                    ctx.fillRect(x + 40, by - 11, 3, 3); ctx.fillRect(x + 45, by - 11, 3, 3);
                    ctx.fillStyle = '#1b1b1f';
                    ctx.fillRect(x + 42, by - 10, 1, 2); ctx.fillRect(x + 47, by - 10, 1, 2);
                } else {
                    var bob = step, top = y + 8 + bob;
                    box(ctx, x + 32, top, 26, 26, '#8a2456', ink);       // crown
                    box(ctx, x + 32, top + 19, 26, 4, '#f15b3f', ink);   // band
                    box(ctx, x + 24, top + 26, 42, 4, '#6e1c45', ink);   // brim
                    // legs and feet, in step
                    var lx = [x + 36 + step * 3, x + 52 - step * 3], foot = y + 44;
                    for (var i = 0; i < 2; i++) {
                        box(ctx, lx[i], top + 30, 3, foot - (top + 30), '#1b1b1f', ink);
                        box(ctx, lx[i] + 1, foot - 1, 5, 2, '#1b1b1f', ink);
                    }
                    // eyes on the crown, looking ahead (crossed when crashed)
                    ctx.fillStyle = '#ffffff';
                    ctx.fillRect(x + 45, top + 7, 4, 5); ctx.fillRect(x + 51, top + 7, 4, 5);
                    ctx.fillStyle = '#1b1b1f';
                    if (crashed) {
                        ctx.fillRect(x + 46, top + 9, 3, 1); ctx.fillRect(x + 52, top + 9, 3, 1);
                    } else {
                        ctx.fillRect(x + 47, top + 8, 2, 3); ctx.fillRect(x + 53, top + 8, 2, 3);
                    }
                }
                ctx.restore();
            }
            function hatShown() { return (hatNext && arcade()) || !!(on && run && run.hat); }

            // the rainbow pennant: drawn over the engine's (and the look's) pennant
            function drawRainbow(ctx, o) {
                var x = Math.round(o.xPos), y = Math.round(o.yPos), w = 39;
                ctx.save();
                ctx.beginPath();
                ctx.moveTo(x + 1, y); ctx.lineTo(x + w - 1, y); ctx.lineTo(x + w / 2, y + 19); ctx.closePath();
                ctx.fillStyle = inkColour();
                ctx.fill();
                ctx.beginPath();
                ctx.moveTo(x + 3, y + 1); ctx.lineTo(x + w - 3, y + 1); ctx.lineTo(x + w / 2, y + 17); ctx.closePath();
                ctx.clip();
                for (var i = 0; i < RAINBOW.length; i++) {
                    ctx.fillStyle = RAINBOW[i];
                    ctx.fillRect(x, y + 1 + i * 3, w, 3);
                }
                ctx.restore();
                try { if (HD.specialTell) HD.specialTell.draw(ctx, x + w - 2, y - 2, 7); } catch (e) { }
            }

            // Wrapped once everything is loaded, so these wrappers are the outermost:
            // the look (mods/time-machine.js) caches the unicorn it draws, and the
            // glow and the hat must not end up in its cache.
            var installed = false;
            function install() {
                if (installed) return;
                installed = true;
                var trexDraw = Trex.prototype.draw;
                Trex.prototype.draw = function () {
                    var ctx = this.canvasCtx;
                    if (!ctx) return trexDraw.apply(this, arguments);
                    if (hatShown()) {
                        if (this.ducking && this.status == Trex.status.CRASHED) this.xPos++; // as the engine's draw() does
                        return drawHat(ctx, this);
                    }
                    if (on && run && run.glow && runner && runner.tRex === this) drawGlow(ctx, this, run.glow, runner.tick || 0);
                    return trexDraw.apply(this, arguments);
                };
                var obsDraw = Obstacle.prototype.draw;
                Obstacle.prototype.draw = function () {
                    var out = obsDraw.apply(this, arguments);
                    if (this.hdRainbow && this.canvasCtx && on) drawRainbow(this.canvasCtx, this);
                    return out;
                };
            }
            game.on('ready', function () { install(); });

            // ---------------------------------- holding Duck: play as the hat
            var holdStart = 0, holdTimer = null;
            function idle() { var r = R.instance_; return !!r && (!r.activated || r.crashed); }
            function paintHold() {
                var r = R.instance_;
                if (!r || !holdStart || !r.canvasCtx) return;
                var held = Date.now() - holdStart;
                if (held >= HOLD_MS) {
                    stopHold();
                    hatNext = true;
                    try { r.repaint(); } catch (e) { }
                    try { if (HD.toast) HD.toast('🎩 You are the hat. Just for the next run.'); } catch (e) { }
                    return;
                }
                try { r.repaint(); } catch (e) { }
                if (held < 1500) return;
                // a ring of ten dots around the unicorn fills, one a second
                var ctx = r.canvasCtx, t = r.tRex, cx = t.xPos + 40, cy = t.yPos + 22;
                var pts = [[0, -1], [0.59, -0.81], [0.95, -0.31], [0.95, 0.31], [0.59, 0.81], [0, 1], [-0.59, 0.81], [-0.95, 0.31], [-0.95, -0.31], [-0.59, -0.81]];
                ctx.save();
                for (var i = 0; i < 10; i++) {
                    ctx.fillStyle = i < Math.floor(held / 1000) ? '#ffd23f' : 'rgba(128,128,128,0.6)';
                    ctx.fillRect(Math.round(cx + pts[i][0] * 30) - 2, Math.round(cy + pts[i][1] * 22) - 2, 4, 4);
                }
                ctx.restore();
            }
            function startHold() {
                if (holdStart || !arcade() || !idle()) return;
                holdStart = Date.now();
                holdTimer = root.setInterval(function () {
                    if (!idle()) return stopHold();
                    paintHold();
                }, 100);
            }
            function stopHold() {
                if (holdTimer) root.clearInterval(holdTimer);
                holdTimer = null;
                var was = holdStart;
                holdStart = 0;
                var r = R.instance_;
                if (was && r && idle()) { try { r.repaint(); } catch (e) { } }
            }
            root.document.addEventListener('keydown', function (e) {
                if (e.keyCode == 40 && !e.ctrlKey && !e.metaKey && !e.altKey) startHold();
                else if (holdStart) stopHold();
            });
            root.document.addEventListener('keyup', function (e) { if (e.keyCode == 40) stopHold(); });
            // touch: a press on the game after a crash (lifting it starts the next run, as ever)
            function onPress(e) {
                var r = R.instance_;
                if (r && r.crashed && r.containerEl && e.target && r.containerEl.contains(e.target)) startHold();
            }
            root.document.addEventListener('touchstart', onPress, { passive: true });
            root.document.addEventListener('touchend', function () { stopHold(); });
            root.document.addEventListener('touchcancel', function () { stopHold(); });

            // ------------------------------------------- the secrets list
            (HD.secretExtras = HD.secretExtras || []).push(function () {
                if (!arcade()) return null;
                var s = saved();
                return {
                    id: 'rainbow',
                    name: 'The rainbow pennant',
                    found: s.rainbows > 0,
                    note: s.rainbows ? 'under it ' + s.rainbows + ' time' + (s.rainbows == 1 ? '' : 's') : '',
                    hint: 'Once a day, one pennant is a rainbow: get under it.'
                };
            });

            // ------------------------------------------------- the console
            HD.flair.state = function () { return run ? JSON.parse(JSON.stringify(run)) : null; };
            HD.flair.saved = saved;
            HD.flair.strange = function () { if (run && runner) run.strange = runner.tick; }; // a look at it, without finding it
            HD.flair.glow = function (tier) { if (run) run.glow = tier | 0; }; // a look at the mane's glow: 0 to 3
            HD.flair.hatNext = function (v) { if (arguments.length) hatNext = !!v; return hatNext; };
        }
    });
})(typeof self != 'undefined' ? self : this);
