/*
 * Hat Dash mod: hitboxes.
 *
 * Draws the collision boxes on top of the game, every tick. In December 2020
 * Kyle Pollard asked on Meta for exactly this, to see why a jump that looked
 * clean still ended in a pile of hats. Here it is.
 *
 * What you see
 *   - thin dashed rectangle: the outer box of the unicorn and of each obstacle
 *     (checkForCollision only looks closer if these two overlap)
 *   - filled boxes: the detailed boxes, moved to where they really are, with
 *     the same arithmetic as createAdjustedCollisionBox in engine.js.
 *     Unicorn boxes are sky blue; obstacle boxes are orange.
 *   - plum outline: the obstacle the engine is checking this tick. The engine
 *     only ever tests the first obstacle still on screen.
 *   - red: the pair of boxes that touched, left on screen when the run ends.
 *
 * Cosmetic: it only reads the game and draws. It is a good first mod to
 * copy: one 'draw' hook, no state.
 */
(function (root) {
    'use strict';

    root.HatDash.registerMod({
        id: 'hitboxes',
        name: 'Hitboxes',
        description: 'Shows the collision boxes of the unicorn and every obstacle.',
        author: 'Hat Dash, after Kyle Pollard\'s 2020 request',
        gameplay: false,
        setup: function (game) {
            if (game.headless) return;
            var I = game.internals;

            function strokeBox(ctx, x, y, w, h) {
                ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
            }

            game.on('draw', function (ctx, r) {
                var t = r.tRex;
                if (!t || !r.horizon) return;
                // the unicorn's outer box, as in checkForCollision
                var tx = t.xPos, ty = t.yPos;
                var tBoxes = t.ducking ? I.Trex.collisionBoxes.DUCKING : I.Trex.collisionBoxes.RUNNING;

                ctx.save();
                ctx.lineWidth = 1;
                ctx.setLineDash([3, 2]);
                ctx.strokeStyle = 'rgba(91,181,224,0.9)';
                strokeBox(ctx, tx, ty, t.config.WIDTH, t.config.HEIGHT);
                ctx.setLineDash([]);
                ctx.fillStyle = 'rgba(91,181,224,0.35)';
                ctx.strokeStyle = 'rgba(91,181,224,0.9)';
                tBoxes.forEach(function (b) {
                    ctx.fillRect(b.x + tx, b.y + ty, b.width, b.height);
                    strokeBox(ctx, b.x + tx, b.y + ty, b.width, b.height);
                });

                r.horizon.obstacles.forEach(function (o, i) {
                    var ox = o.xPos, oy = o.yPos;
                    var ow = o.typeConfig.width * o.size, oh = o.typeConfig.height;
                    ctx.setLineDash([3, 2]);
                    ctx.strokeStyle = i === 0 ? '#8a2456' : 'rgba(244,128,36,0.8)';
                    ctx.lineWidth = i === 0 ? 2 : 1;
                    strokeBox(ctx, ox, oy, ow, oh);
                    ctx.setLineDash([]);
                    ctx.lineWidth = 1;
                    ctx.fillStyle = 'rgba(244,128,36,0.4)';
                    ctx.strokeStyle = 'rgba(241,91,63,0.9)';
                    o.collisionBoxes.forEach(function (b) {
                        ctx.fillRect(b.x + ox, b.y + oy, b.width, b.height);
                        strokeBox(ctx, b.x + ox, b.y + oy, b.width, b.height);
                    });
                });

                // the pair that collides right now, if any (the engine's own test)
                var first = r.horizon.obstacles[0];
                var hit = first && I.checkForCollision(first, t);
                if (hit) {
                    ctx.fillStyle = 'rgba(220,0,0,0.6)';
                    hit.forEach(function (b) { ctx.fillRect(b.x, b.y, b.width, b.height); });
                }
                ctx.restore();
            });
        }
    });
})(typeof self != 'undefined' ? self : this);
