/*
 * Hat Dash mod: moon.
 *
 * Low gravity. Jumps are long, slow and floaty, which sounds easy until two
 * hat stacks arrive while you are still up among the clouds. Speed-drop
 * (Down while in the air) is your friend.
 *
 * How: the engine re-rolls the physics at the start of every run
 * (rollConfig), so a gameplay mod that changes physics does it in the
 * 'beginRun' hook, which fires just after the roll. Changing Trex.config
 * directly would be undone by the next run.
 *
 *   GRAVITY          x 0.4 of the rolled value (0.5 to 0.7 -> 0.2 to 0.28)
 *   MAX_JUMP_HEIGHT  40 -> 60: the jump stops pushing up a little earlier,
 *                    so the unicorn still turns round before leaving the screen
 *
 * Gameplay + ranked: the verifier loads this file too and replays the run
 * with the same gravity. Everything here is deterministic: no clocks, no
 * Math.random. (The 2020 gravity check would call this cheating, which is
 * why the page switches the 2020 checks off when a gameplay mod is on.)
 */
(function (root) {
    'use strict';

    root.HatDash.registerMod({
        id: 'moon',
        name: 'Moon unicorn',
        description: 'Low gravity: long, floaty jumps.',
        author: 'Hat Dash',
        gameplay: true,
        setup: function (game) {
            var Trex = game.internals.Trex;
            game.on('beginRun', function () {
                Trex.config.GRAVITY *= 0.4;
                Trex.config.MAX_JUMP_HEIGHT = 60;
            });

            if (game.headless) return;
            // cosmetic part: a big pale moon in the sky
            game.on('draw', function (ctx) {
                ctx.save();
                ctx.globalCompositeOperation = 'destination-over'; // behind everything
                ctx.fillStyle = 'rgba(243,192,123,0.35)';
                ctx.beginPath();
                ctx.arc(520, 38, 22, 0, Math.PI * 2);
                ctx.fill();
                ctx.restore();
            });
        }
    });
})(typeof self != 'undefined' ? self : this);
