/*
 * Hat Dash mod: practice ("Continue").
 *
 * "I just want to carry on from where I stopped; the points need not count."
 * The run starts mid-course: at the START of the Winter Bash year in which the
 * player's last run ended, at the speed that run had when it entered that
 * year. Why the start of the year and not the exact crash point: the crash
 * point is, by definition, a moment the player could not handle, and starting
 * there at full speed would just repeat it. The start of the year gives them
 * the whole stretch that beat them, at the speed it really had, after the
 * usual three seconds of empty ground. The year scenery follows by itself
 * (Through the years picks the year from the score).
 *
 * Where it starts comes from the page (play/js/hatdash.js records it at the
 * end of every Classic or Relaxed run and every practice run) in
 * HatDash.store 'practice': { score: <a multiple of 150>, speed: <number> }.
 * No engine change: 'beginRun' fires after the engine has reset the run
 * (distance 0, rolled speed), so this hook moves the distance and the speed.
 * The score is distance x 0.025 (the engine's DistanceMeter), so a distance
 * of score x 40 shows exactly that score.
 *
 * Gameplay, NOT ranked (index.json "ranked": false): a practice run never
 * goes on a leaderboard, and the referee refuses any replay code with
 * "practice" in it. Removing "practice" from such a code does not help
 * either: the same inputs from score 0 crash somewhere else, so it does not
 * verify. The page also keeps practice runs out of the high score, personal
 * bests, hats and the year unlocks (HatDash.runCounts()).
 */
(function (root) {
    'use strict';

    var ERA_POINTS = 150;
    var DISTANCE_PER_POINT = 40; // 1 / DistanceMeter.config.COEFFICIENT (0.025)

    /** The stored start point, checked: localStorage holds whatever was left there. */
    function startPoint() {
        var HD = root.HatDash, p = null;
        try { p = HD.store ? HD.store.get('practice', null) : null; } catch (e) { p = null; }
        if (!p || typeof p != 'object') return null;
        var score = Number(p.score), speed = Number(p.speed);
        if (!isFinite(score) || score < ERA_POINTS || score > 99000 || score % ERA_POINTS) return null;
        if (!isFinite(speed) || speed < 5 || speed > 26) return null;
        return { score: score, speed: speed };
    }

    root.HatDash.registerMod({
        id: 'practice',
        name: 'Continue (practice)',
        description: 'Carry on from the start of the year where your last run ended. Practice: never counts, never ranked.',
        author: 'Hat Dash',
        gameplay: true,
        startPoint: startPoint,
        setup: function (game) {
            var from = null;
            game.on('beginRun', function (r) {
                from = startPoint();
                if (!from) return;
                r.distanceRan = from.score * DISTANCE_PER_POINT;
                r.currentSpeed = Math.min(from.speed, r.config.MAX_SPEED);
            });

            if (game.headless) return;

            // cosmetic: say it on the game itself, the whole run long
            game.on('draw', function (ctx, r) {
                if (!r.runActive && !r.crashed) return;
                ctx.save();
                var cw = ctx.canvas && ctx.canvas.clientWidth, big = cw > 0 && cw < 500;
                ctx.font = 'bold ' + (big ? 16 : 11) + 'px monospace';
                ctx.textAlign = 'left';
                ctx.lineWidth = 3;
                ctx.strokeStyle = '#fff';
                var text = 'PRACTICE: does not count';
                ctx.strokeText(text, 4, big ? 18 : 12);
                ctx.fillStyle = '#8a2456';
                ctx.fillText(text, 4, big ? 18 : 12);
                ctx.restore();
            });
        }
    });
})(typeof self != 'undefined' ? self : this);
