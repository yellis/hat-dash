/*
 * Hat Dash - mod registry.
 *
 * A mod is one file in /mods that calls HatDash.registerMod({...}).
 * Loaded by the page, by the ghost worker and by tools/verify.js, so a mod's
 * top level must not touch the DOM. See CONTRIBUTING.md.
 *
 *   HatDash.registerMod({
 *       id: 'moon',                    // file name without .js; [a-z0-9-]
 *       name: 'Moon unicorn',
 *       description: 'One sixth of the gravity.',
 *       author: 'you',
 *       gameplay: true,                // true if it can change a score
 *       setup: function (game) { ... } // called once, when the mod is switched on
 *   });
 *
 * `game` is:
 *   game.Runner      the engine (Runner.instance_ is the running game)
 *   game.internals   Trex, Obstacle, Horizon, CollisionBox, ... (patch away)
 *   game.on(name,fn) hooks: beginRun(runner) tick(runner) draw(ctx, runner)
 *                    jump(runner) land(runner) obstacle(obstacle, horizon)
 *                    crash(runner, obstacle) -> return false to survive
 *                    gameOver(result, runner) pause(runner) resume(runner)
 *                    repaint(ctx, runner)  page only: a standing picture drawn
 *                                          again (the game changed size); draw,
 *                                          do not move or count anything
 *                    cheat(reason, runner)
 *                    ready(runner)         page only: everything is loaded
 *                    suspect(data, code)   page only: the referee re-ran the
 *                                          last game and disagrees
 *   game.rng()       seeded random number in [0,1). Gameplay mods must use
 *                    this (never Math.random) or their replays will not verify.
 *   game.headless    true when running without a screen (verifier / ghost)
 *   game.sprite      the sprite sheet <img> (null when headless)
 *
 * Setup order. setup() runs before Runner.instance_ exists and before the page
 * has decided whether the 2020 anti-cheat stays armed (it is switched off when
 * a gameplay mod is on). So do not touch the running game from setup(): patch
 * prototypes and register hooks there, and use the 'ready' hook (page only)
 * or 'beginRun' for anything that needs Runner.instance_.
 *
 * Hats. On the page a mod can add achievements to the hat grid:
 *   HatDash.hats.register({ id, name, icon, desc, secret })  // ignored if id exists
 *   HatDash.hats.award(id)
 * Check that HatDash.hats exists first; it is not there headless.
 */
(function (root) {
    'use strict';

    var HatDash = root.HatDash = root.HatDash || {};
    HatDash.mods = {};
    HatDash.enabledMods = [];

    HatDash.registerMod = function (mod) {
        if (!mod || !/^[a-z0-9-]{1,40}$/.test(mod.id || '')) {
            throw new Error('mod needs an id made of a-z, 0-9 and -');
        }
        if (typeof mod.setup != 'function') {
            throw new Error('mod ' + mod.id + ' needs a setup(game) function');
        }
        HatDash.mods[mod.id] = mod;
    };

    HatDash.enableMod = function (id) {
        var mod = HatDash.mods[id];
        if (!mod) throw new Error('unknown mod: ' + id);
        if (HatDash.enabledMods.indexOf(id) >= 0) return mod;
        var R = root.Runner;
        mod.setup({
            Runner: R,
            internals: R.internals,
            on: R.on,
            rng: R.rng,
            headless: !!root.HATDASH_HEADLESS,
            sprite: root.HATDASH_HEADLESS ? null : R.imageSprite ||
                (root.document && root.document.getElementById('offline-resources-1x-new'))
        });
        HatDash.enabledMods.push(id);
        return mod;
    };

    /** ids of the enabled mods that can change a score, sorted: the "category" of a run. */
    HatDash.gameplayMods = function () {
        return HatDash.enabledMods.filter(function (id) {
            return HatDash.mods[id].gameplay;
        }).sort();
    };
})(typeof self != 'undefined' ? self : this);
