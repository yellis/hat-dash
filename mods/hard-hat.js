/*
 * Hat Dash mod: hard hat (hard mode).
 *
 * The run starts at speed 11 instead of about 6, speeds up half as fast
 * again, obstacles start arriving after 1.5 s instead of 3 s, the gaps
 * between them are tighter, and the downvote pennants turn up from the very
 * first second. Hard hat area: protective headgear recommended.
 *
 * How: everything is set in the 'beginRun' hook, which fires after the
 * engine has rolled this run's physics (rollConfig) and before the first
 * tick. Note that the gap between obstacles comes from
 * runner.horizon.gapCoefficient, which the engine copies from
 * Runner.config.GAP_COEFFICIENT only once, when the horizon is built, so it
 * has to be set there.
 *
 * Gameplay + ranked: deterministic, and loaded by the verifier.
 */
(function (root) {
    'use strict';

    root.HatDash.registerMod({
        id: 'hard-hat',
        name: 'Hard hat',
        description: 'Hard mode: starts fast, tighter gaps, pennants from the first second.',
        author: 'Hat Dash',
        gameplay: true,
        setup: function (game) {
            var Obstacle = game.internals.Obstacle;
            game.on('beginRun', function (r) {
                r.currentSpeed = 11;
                r.config.ACCELERATION *= 1.5;
                r.config.CLEAR_TIME = 1500;
                r.horizon.gapCoefficient = 0.45;   // the default is 0.65
                Obstacle.types.forEach(function (t) {
                    if (t.type == 'PTERODACTYL') t.minSpeed = 0;
                });
            });
        }
    });
})(typeof self != 'undefined' ? self : this);
