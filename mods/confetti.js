/*
 * Hat Dash mod: confetti.
 *
 * A burst of confetti every 100 points, and a much bigger one the moment you
 * pass your personal best (once per run).
 *
 * How: the 'draw' hook works out the score the same way the engine does
 * (distanceMeter.getActualDistance(Math.ceil(distanceRan))), notices when it
 * crosses a multiple of 100, and spawns particles. Particles are moved and
 * drawn in the same hook, once per tick.
 *
 * Cosmetic, so it may use Math.random. (A gameplay mod must not: it would
 * change the run and the replay would no longer verify. And a cosmetic mod
 * must not use game.rng(), which would steal numbers from the course.)
 */
(function (root) {
    'use strict';

    var COLORS = ['#8a2456', '#f15b3f', '#f48024', '#f3c07b', '#5bb5e0'];

    root.HatDash.registerMod({
        id: 'confetti',
        name: 'Confetti',
        description: 'Confetti every 100 points, and lots more for a new personal best.',
        author: 'Hat Dash',
        gameplay: false,
        setup: function (game) {
            if (game.headless) return;
            var bits = [];
            var lastHundred = 0;
            var best = 0;
            var celebrated = false;

            // prefers-reduced-motion: a token sprinkle instead of a storm
            var calm = !!(root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches);

            function burst(n, x, y, power) {
                if (calm) n = Math.ceil(n / 8);
                for (var i = 0; i < n; i++) {
                    var a = Math.random() * Math.PI * 2;
                    var v = (0.4 + Math.random()) * power;
                    bits.push({
                        x: x, y: y,
                        vx: Math.cos(a) * v, vy: Math.sin(a) * v - power * 0.8,
                        w: 2 + Math.random() * 3, h: 2 + Math.random() * 2,
                        c: COLORS[(Math.random() * COLORS.length) | 0],
                        life: 70 + Math.random() * 50
                    });
                }
            }

            game.on('beginRun', function (r) {
                // a practice run (Continue) starts mid-course, and neither it nor
                // the bot's run is anybody's personal best (HatDash.runCounts)
                // (mods/practice.js moves the start after this hook: see 'draw')
                lastHundred = -1;
                var HD = root.HatDash;
                celebrated = !!(HD.runCounts && !HD.runCounts());
                var stats = root.HatDash.stats || {};
                best = Math.max(stats.best || 0,
                    r.distanceMeter.getActualDistance(r.highestScore || 0));
            });

            game.on('draw', function (ctx, r) {
                if (r.runActive) {
                    var score = r.distanceMeter.getActualDistance(Math.ceil(r.distanceRan));
                    var hundred = Math.floor(score / 100);
                    if (lastHundred < 0) lastHundred = hundred;
                    if (hundred > lastHundred) {
                        lastHundred = hundred;
                        burst(40, 300 + (Math.random() - 0.5) * 300, 40, 3);
                    }
                    if (!celebrated && best > 0 && score > best) {
                        celebrated = true;
                        burst(120, 150, 60, 4.5);
                        burst(120, 450, 60, 4.5);
                    }
                }
                if (!bits.length) return;
                ctx.save();
                bits = bits.filter(function (b) {
                    b.x += b.vx; b.y += b.vy;
                    b.vy += 0.12; b.vx *= 0.98;
                    b.life--;
                    ctx.globalAlpha = Math.min(1, b.life / 30);
                    ctx.fillStyle = b.c;
                    ctx.fillRect(b.x, b.y, b.w, b.h);
                    return b.life > 0 && b.y < 160;
                });
                ctx.restore();
            });
        }
    });
})(typeof self != 'undefined' ? self : this);
