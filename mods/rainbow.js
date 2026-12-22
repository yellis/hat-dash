/*
 * Hat Dash mod: rainbow.
 *
 * A rainbow trail streams out behind the unicorn, as is only proper. The
 * stripes use the sprite sheet's own palette, so it looks like it belongs.
 *
 * How: every 'draw' (once per tick, after the game has drawn its frame) we
 * remember where the unicorn was and how far the world had scrolled
 * (runner.distanceRan). A point from n ticks ago is drawn
 * (distance now - distance then) pixels further left. Drawing with
 * globalCompositeOperation = 'destination-over' puts the trail behind
 * everything already on the canvas, so the unicorn stays on top.
 *
 * Cosmetic: only draws. Uses no randomness at all.
 */
(function (root) {
    'use strict';

    var STRIPES = ['#8a2456', '#f15b3f', '#f48024', '#f3c07b', '#5bb5e0']; // plum, orange x2, sand, sky
    var STRIPE = 3;      // px per stripe
    var LENGTH = 36;     // ticks of history

    root.HatDash.registerMod({
        id: 'rainbow',
        name: 'Rainbow',
        description: 'A rainbow trail behind the unicorn.',
        author: 'Hat Dash',
        gameplay: false,
        setup: function (game) {
            if (game.headless) return;
            var trail = [];

            game.on('beginRun', function () { trail = []; });

            game.on('draw', function (ctx, r) {
                var t = r.tRex;
                if (!r.activated || r.crashed) return;
                // tail end of the body, a bit lower when ducking
                var y = t.yPos + (t.ducking ? 12 : 17);
                trail.push({ d: r.distanceRan, y: y });
                if (trail.length > LENGTH) trail.shift();

                var x0 = t.xPos + 22;
                ctx.save();
                ctx.globalCompositeOperation = 'destination-over';
                for (var i = trail.length - 1; i > 0; i--) {
                    var p = trail[i], q = trail[i - 1];
                    var xa = x0 - (r.distanceRan - p.d);
                    var xb = x0 - (r.distanceRan - q.d);
                    if (xa < 0) break;
                    ctx.globalAlpha = 0.85 * i / trail.length;
                    for (var s = 0; s < STRIPES.length; s++) {
                        ctx.fillStyle = STRIPES[s];
                        ctx.fillRect(Math.floor(xb), Math.round(p.y) + s * STRIPE,
                            Math.ceil(xa - xb) + 1, STRIPE);
                    }
                }
                ctx.restore();
            });
        }
    });
})(typeof self != 'undefined' ? self : this);
