/*
 * Hat Dash - the play page's first script, in <head>: it runs before anything
 * is drawn, so the page can hold the game's space while the rest loads.
 *
 * Without it the page first drew everything "smushed together" (no game yet:
 * the rows under it sat where the game goes) and then jumped when the game
 * arrived. Now <html> carries .hd-loading until js/hatdash.js says the game is
 * ready, and play.css keeps the game's box (and the bar above it, and on a
 * touch screen the jump pad under it) at their final size (body.touch and
 * body.played set as soon as <body> exists), with a "Loading the
 * game" line where "Press Space to start" will be.
 *
 * Large size (the default, js/ui.js) is worked out here the same way ui.js does
 * it, so the box is the right size from the first frame: .hd-pre-big and --hd-w
 * on <html>, which ui.js then keeps or replaces. No inline style or script: the
 * page's Content-Security-Policy allows neither (setting a CSS variable from a
 * script file is fine).
 */
(function () {
    'use strict';
    var root = document.documentElement;
    root.classList.add('hd-loading');
    try {
        // body.touch (the page for fingers: js/hatdash.js sets it the same way) and body.played (a returning
        // player: no intro line, js/hatdash.js markPlayed), from the first frame: the page's own rules for
        // them then lay it out before the game arrives. Set as <body> appears (a mutation observer runs
        // before anything is drawn).
        var touch = !!(window.matchMedia && window.matchMedia('(hover: none) and (pointer: coarse)').matches);
        if (touch) root.classList.add('hd-pre-touch');
        var stats = null;
        try { stats = JSON.parse(localStorage.getItem('hatdash.stats') || 'null'); } catch (e) { }
        var played = localStorage.getItem('hatdash.played') === 'true' || !!(stats && stats.games > 0);
        var mark = function () {
            if (touch) document.body.classList.add('touch');
            if (played) document.body.classList.add('played');
        };
        if (document.body) mark();
        else if (window.MutationObserver) {
            var mo = new MutationObserver(function () { if (document.body) { mo.disconnect(); mark(); } });
            mo.observe(root, { childList: true });
        }
        if (localStorage.getItem('hatdash.size') !== '"normal"') {
            // js/ui.js gameWidth(false), for a page that has no body yet
            var WORLD_W = 600, dpr = window.devicePixelRatio || 1;
            var availW = root.clientWidth - 32, availH = window.innerHeight - 170;
            var room = Math.max(160, Math.floor(Math.min(availW, availH * 4)));
            var k = Math.floor(room * dpr / WORLD_W), whole = k * WORLD_W / dpr;
            var w = k >= 1 && whole >= room * 0.8 ? whole : room;
            if (w >= 680) {
                root.classList.add('hd-pre-big');
                root.style.setProperty('--hd-w', w + 'px');
            }
        }
    } catch (e) { }
    // never stuck on "Loading": the game takes it off as soon as it is ready
    setTimeout(function () { root.classList.remove('hd-loading', 'hd-pre-big'); }, 20000);
})();
