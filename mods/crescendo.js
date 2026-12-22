/*
 * Hat Dash mod: crescendo ("the super hard mode").
 *
 * The run starts like any other, then every 10 seconds (600 ticks) the music
 * gets louder: a new STAGE begins and the course gets harder.
 *
 *   stage n    top speed        acceleration   gap coefficient   longest gap   pennants appear
 *                                (x rolled)     (0.65 normally)  (x 1.5 norm.) (earlier than
 *                                                                              rolled by)
 *   1  (0 s)   11               1.00           0.65              1.50          0
 *   2  (10 s)  13.5             1.30           0.59              1.45          0.9 speed
 *   3  (20 s)  16               1.60           0.53              1.40          1.8 speed
 *   ...        +2.5 per stage   +0.30          -0.06             -0.05         +0.9 speed
 *   7  (60 s)  26 (the engine's cap)  2.8      0.29              1.20          5.4 speed
 *   8+ (70 s)  26               3.1+           0.25 (floor)      1.15 (floor)  6.3+ speed
 *
 * "Breathing room" is the stretch of empty ground between two obstacles. The
 * engine builds each gap as  width x speed + minGap x coefficient  (times a
 * random 1..MAX_GAP_COEFFICIENT), so the part that scales with speed - the
 * part that makes a jump long enough - is never touched. Only the flat part
 * and the random extra shrink, which is why the stages stay winnable: the
 * autopilot bot clears all 30 test seeds for 90 s and mostly for 10 minutes.
 *
 * Determinism (ranked, replayed by the referee): the stage is
 * floor(runner.tick / 600) and every number is a function of it. Nothing is
 * random, nothing reads a clock. The "STAGE n" banner is cosmetic and is
 * skipped headless.
 */
(function (root) {
    'use strict';

    var STAGE_TICKS = 600;
    var BANNER_TICKS = 150;

    root.HatDash.registerMod({
        id: 'crescendo',
        name: 'Crescendo',
        description: 'Super hard: every 10 seconds a new stage with faster, tighter, pennant-ier courses.',
        author: 'Hat Dash',
        gameplay: true,
        setup: function (game) {
            var Obstacle = game.internals.Obstacle;
            var NORMAL_MAX_GAP = Obstacle.MAX_GAP_COEFFICIENT;
            var run = null;
            var touchedGap = false;

            function apply(r, s) {
                var b = run.base;
                r.config.MAX_SPEED = Math.min(b.maxSpeed, 11 + 2.5 * s);
                r.config.ACCELERATION = b.acc * (1 + 0.3 * s);
                r.horizon.gapCoefficient = Math.max(0.25, b.gap - 0.06 * s);
                touchedGap = true;
                Obstacle.MAX_GAP_COEFFICIENT = Math.max(1.15, NORMAL_MAX_GAP - 0.05 * s);
                for (var i = 0; i < b.pennants.length; i += 2) {
                    b.pennants[i].minSpeed = Math.max(0, b.pennants[i + 1] - 0.9 * s);
                }
                run.stage = s;
            }

            game.on('beginRun', function (r) {
                if (touchedGap) {
                    // the horizon is not rebuilt between runs: undo the last run's gaps
                    r.horizon.gapCoefficient = r.config.GAP_COEFFICIENT;
                    touchedGap = false;
                }
                var pennants = [];
                Obstacle.types.forEach(function (t) {
                    if (t.type == 'PTERODACTYL') pennants.push(t, t.minSpeed); // as just rolled
                });
                run = {
                    stage: -1,
                    base: {
                        maxSpeed: r.config.MAX_SPEED,
                        acc: r.config.ACCELERATION,
                        gap: r.horizon.gapCoefficient,
                        pennants: pennants
                    }
                };
                apply(r, 0);
            });

            game.on('tick', function (r) {
                if (!run) return;
                var s = Math.floor(r.tick / STAGE_TICKS);
                if (s != run.stage) apply(r, s);
            });

            if (game.headless) return;

            // cosmetic: the banner
            game.on('draw', function (ctx, r) {
                if (!run || !r.runActive) return;
                var age = r.tick - run.stage * STAGE_TICKS;
                if (age > BANNER_TICKS) return;
                ctx.save();
                ctx.globalAlpha = Math.min(1, (BANNER_TICKS - age) / 40);
                // bigger on a phone; and below chaos's caption (both used y=40)
                var cw = ctx.canvas && ctx.canvas.clientWidth, big = cw > 0 && cw < 500;
                var y = big ? 90 : 62;
                ctx.font = 'bold ' + (big ? 28 : 18) + 'px monospace';
                ctx.textAlign = 'center';
                ctx.lineWidth = big ? 4 : 3;
                ctx.strokeStyle = '#fff';
                ctx.strokeText('STAGE ' + (run.stage + 1), 300, y);
                ctx.fillStyle = '#8a2456';
                ctx.fillText('STAGE ' + (run.stage + 1), 300, y);
                ctx.restore();
            });
        }
    });
})(typeof self != 'undefined' ? self : this);
