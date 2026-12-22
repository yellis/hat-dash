// @ts-check
/// <reference path="./hatdash.d.ts" />
/*
 * Example mod, and the template to copy. It is also how the type declarations
 * test themselves: `npx --yes -p typescript tsc --noEmit -p tsconfig.json`
 * checks this file. It is NOT a real mod: it is not in mods/ or index.json.
 *
 * To start your own: copy this file to mods/<id>.js, keep the first two lines
 * (the `@ts-check` comment and the `reference` comment, with the path
 * "../types/hatdash.d.ts"), change the id and the code. Editors such as VS Code
 * then complete `game.` and the hook names and underline mistakes. Nothing to
 * install; the game never reads those two lines.
 *
 * This one is a GAMEPLAY mod (it changes the jump), so it must be deterministic:
 * no Math.random, no Date, no timers, nothing that differs between the page
 * and the referee that replays the run in Node.
 */
(function (root) {
    'use strict';

    root.HatDash.registerMod({
        id: 'example-high-jump',
        name: 'Example high jump',
        description: 'A jump 20% stronger, and a shout on the first landing.',
        author: 'you',
        gameplay: true,

        // Runs once when the mod is switched on, before the game exists:
        // register hooks and patch configs here, touch the running game later.
        setup: function (game) {
            // beginRun fires after the physics are rolled from the seed, so
            // a change made here is the same for the page and the referee.
            game.on('beginRun', function (runner) {
                // (INIITAL is the engine's own spelling.)
                game.internals.Trex.config.INIITAL_JUMP_VELOCITY *= 1.2;
                landings = 0;
                void runner;
            });

            var landings = 0;
            game.on('land', function (runner) {
                landings++;
                // Page-only things are absent headless: check before use.
                if (landings == 1 && !game.headless && root.HatDash.toast) {
                    root.HatDash.toast('Landed after ' + runner.tick + ' ticks');
                }
            });

            // Return false from crash to survive it. Deterministic: it only
            // depends on the run so far.
            game.on('crash', function (runner, obstacle) {
                return obstacle.typeConfig.type == 'PTERODACTYL' && runner.tick < 120 ? false : undefined;
            });

            // Drawing belongs behind !headless and must not use game.rng().
            if (!game.headless) {
                game.on('draw', function (ctx, runner) {
                    ctx.fillStyle = '#888';
                    ctx.fillText('tick ' + runner.tick, 8, 12);
                });
            }
        }
    });
})(typeof self != 'undefined' ? self : this);
