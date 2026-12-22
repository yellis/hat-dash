/*
 * Hat Dash mod: reputation.
 *
 * Every hat you clear is an upvote: +10 per hat in the stack. Every downvote
 * pennant that goes by is +2 (a dodged downvote is worth something). And, as
 * on the real sites, there is a daily reputation cap of 200: after that the
 * numbers float up in grey and count for nothing. Nobody said it was fair.
 *
 * How: in 'draw', watch the first obstacle; when it has passed the unicorn,
 * award points and spawn a little floating "+10". Purely cosmetic: the
 * score of the run is unchanged.
 *
 * A small example of keeping per-run state (reset in 'beginRun') and
 * drawing short-lived effects.
 */
(function (root) {
    'use strict';

    var CAP = 200;

    root.HatDash.registerMod({
        id: 'reputation',
        name: 'Reputation',
        description: 'Cleared hats are upvotes, with a 200 rep daily cap.',
        author: 'Hat Dash',
        gameplay: false,
        setup: function (game) {
            if (game.headless) return;
            var rep = 1;          // everybody starts with 1
            var floaters = [];
            var counted = null;   // last obstacle already paid for
            var capped = false;

            game.on('beginRun', function () {
                rep = 1; floaters = []; counted = null; capped = false;
            });

            game.on('draw', function (ctx, r) {
                var t = r.tRex;
                if (r.runActive) {
                    var o = r.horizon.obstacles[0];
                    if (o && o !== counted && o.xPos + o.width < t.xPos) {
                        counted = o;
                        var pennant = o.typeConfig.type == 'PTERODACTYL';
                        var gain = pennant ? 2 : 10 * o.size;
                        var paid = Math.max(0, Math.min(gain, CAP + 1 - rep));
                        rep += paid;
                        floaters.push({ text: '+' + gain, x: t.xPos + 30, y: t.yPos - 4, life: 45, grey: paid < gain });
                        if (!capped && rep >= CAP + 1) {
                            capped = true;
                            floaters.push({ text: 'daily rep cap reached', x: t.xPos + 60, y: t.yPos - 18, life: 120, grey: true });
                        }
                    }
                }
                ctx.save();
                // the 600px world is shown ~330px wide on a phone: bigger there
                var cw = ctx.canvas && ctx.canvas.clientWidth, big = cw > 0 && cw < 500;
                ctx.font = 'bold ' + (big ? 18 : 11) + 'px Consolas, Menlo, monospace';
                ctx.textAlign = 'left';
                floaters = floaters.filter(function (f) {
                    f.y -= 0.6;
                    f.life--;
                    ctx.globalAlpha = Math.min(1, f.life / 15);
                    ctx.fillStyle = f.grey ? '#9aa3ab' : '#2f6f44';
                    ctx.fillText(f.text, f.x, f.y);
                    return f.life > 0;
                });
                ctx.globalAlpha = 1;
                ctx.textAlign = 'right';
                ctx.fillStyle = '#6a737c';
                ctx.fillText(rep.toLocaleString('en-US') + ' rep', 596, big ? 40 : 30);
                ctx.restore();
            });
        }
    });
})(typeof self != 'undefined' ? self : this);
