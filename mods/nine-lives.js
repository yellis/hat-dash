/*
 * Hat Dash mod: nine lives.
 *
 * The unicorn survives its first 8 collisions; the 9th ends the run. Each hit
 * knocks the obstacle out of the way and makes the unicorn blink for a moment.
 * Remaining lives are drawn in the top left corner.
 *
 * After WBT's "extra lives" suggestion in a January 2021 White Hat answer on
 * Meta (meta.stackexchange.com/a/359238), the same answer that found the
 * MAX_SPEED creep fixed in engine.js.
 *
 * How: the 'crash' hook fires when the engine has found a collision and is
 * about to end the run. Returning false vetoes it. The obstacle is then
 * removed, or it would hit again on the next tick.
 *
 * Gameplay + ranked: everything that changes the run (the lives count, the
 * obstacle removal) happens in hooks that also run in the verifier, and
 * depends only on the run itself. The blinking and the hearts are drawn only
 * when there is a screen (game.headless is false), and use nothing that
 * could change the run.
 */
(function (root) {
    'use strict';

    var LIVES = 9;
    var BLINK_TICKS = 60;

    root.HatDash.registerMod({
        id: 'nine-lives',
        name: 'Nine lives',
        description: 'Survive 8 collisions; the 9th one counts.',
        author: 'Hat Dash, after WBT\'s 2021 extra lives answer',
        gameplay: true,
        setup: function (game) {
            var lives = LIVES;
            var hitAt = -1e9;

            game.on('beginRun', function () {
                lives = LIVES;
                hitAt = -1e9;
            });

            game.on('crash', function (r) {
                if (lives <= 1) { lives = 0; return; } // last life: let the run end
                lives--;
                hitAt = r.tick;
                r.horizon.obstacles.shift(); // the obstacle that was hit
                return false;
            });

            if (game.headless) return;

            game.on('draw', function (ctx, r) {
                // blink: hide the unicorn every other 4 ticks for a second
                var since = r.tick - hitAt;
                if (since >= 0 && since < BLINK_TICKS && (since >> 2) % 2 === 0 && !r.crashed) {
                    var t = r.tRex;
                    ctx.clearRect(t.xPos, t.yPos, t.config.WIDTH, t.config.HEIGHT - 4);
                }
                // lives, as little hearts
                ctx.save();
                var cw = ctx.canvas && ctx.canvas.clientWidth, hs = cw > 0 && cw < 500 ? 20 : 12;
                ctx.font = hs + 'px sans-serif';
                ctx.textBaseline = 'top';
                for (var i = 0; i < LIVES; i++) {
                    ctx.fillStyle = i < lives ? '#f15b3f' : 'rgba(138,36,86,0.25)';
                    ctx.fillText('♥', 4 + i * hs, 2);
                }
                ctx.restore();
            });
        }
    });
})(typeof self != 'undefined' ? self : this);
