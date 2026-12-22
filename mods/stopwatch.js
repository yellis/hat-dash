/*
 * Hat Dash mod: stopwatch.
 *
 * Shows the run clock (in game time: 60 ticks = 1 second, exactly what the
 * replay code and the leaderboard count), the number of jumps and the
 * current speed, in the top left corner (under nine-lives' hearts and the
 * time machine's era caption, on a light pill so it reads on any sky). Handy
 * for chasing a time, or for checking whether that run really was "the 133.7
 * second game".
 *
 * The smallest useful mod: one 'draw' hook that reads the runner.
 */
(function (root) {
    'use strict';

    root.HatDash.registerMod({
        id: 'stopwatch',
        name: 'Stopwatch',
        description: 'Run clock, jump count and speed in the corner.',
        author: 'Hat Dash',
        gameplay: false,
        setup: function (game) {
            if (game.headless) return;
            game.on('draw', function (ctx, r) {
                if (!r.runActive && !r.crashed) return;
                var secs = (r.tick / 60).toFixed(2);
                ctx.save();
                // the 600px world is shown ~330px wide on a phone: bigger there
                var cw = ctx.canvas && ctx.canvas.clientWidth, big = cw > 0 && cw < 500;
                var size = big ? 18 : 11, top = big ? 32 : 23;
                ctx.font = size + 'px Consolas, Menlo, monospace';
                ctx.textAlign = 'left';
                var text = secs + 's  ' + r.tRex.jumpCount + ' jumps  speed ' + r.currentSpeed.toFixed(1);
                ctx.fillStyle = 'rgba(255,255,255,0.75)';
                ctx.fillRect(2, top, ctx.measureText(text).width + 8, size + 3);
                ctx.fillStyle = '#3d444b';
                ctx.fillText(text, 6, top + size);
                ctx.restore();
            });
        }
    });
})(typeof self != 'undefined' ? self : this);
