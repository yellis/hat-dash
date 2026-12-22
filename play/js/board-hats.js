/*
 * Hat Dash - the unicorn on each leaderboard row, wearing the hat its run earned.
 *
 * The referee proves which hats a run earned (tools/hats-proof.js) and the
 * row in scores.json lists them ("hats": Wardrobe ids). The row wears the
 * first one: the rarest its run proved, or (where the server allows it) a hat
 * the player picked from the ones proven in any of their runs. A row with no
 * proven hat (older rows, short runs, bots) shows the unicorn bare: never a gap.
 *
 * The hat art and the placement are the Wardrobe's own (wardrobe/hats.js:
 * HatWardrobe.compose, placeOnHead; the unicorn is wardrobe/unicorn.js,
 * with the game's sprite as a fallback), loaded once, only when the board has
 * rows. Each row gets its canvas at once, at a fixed size (play.css,
 * .board-hat), so nothing moves when the art arrives.
 *
 *   HatDash.boardHat(entry) -> a <canvas> for the row
 */
(function () {
    'use strict';

    var HatDash = window.HatDash = window.HatDash || {};
    var CSS_PX = 40; // keep in step with .board-hat in play.css

    // ----------------------------------------------------------- loading
    var wardrobe = null; // a promise of window.HatWardrobe (or null when it could not load)
    function loadWardrobe() {
        if (wardrobe) return wardrobe;
        wardrobe = new Promise(function (resolve) {
            if (window.HatWardrobe && window.HatWardrobe.compose) return resolve(window.HatWardrobe);
            var done = function () { resolve(window.HatWardrobe && window.HatWardrobe.compose ? window.HatWardrobe : null); };
            // the hats panel (js/ui.js) may already be loading it
            var s = document.querySelector('script[src$="wardrobe/hats.js"]');
            if (!s) {
                s = document.createElement('script');
                s.src = '../wardrobe/hats.js';
                document.head.appendChild(s);
            } else if (window.HatWardrobe) {
                return done(); // loaded already (an older copy without compose: done() says so)
            }
            s.addEventListener('load', done);
            s.addEventListener('error', function () { resolve(null); });
        });
        return wardrobe;
    }

    var unicorn = null; // a promise of the Wardrobe's unicorn picture (a square canvas), or null
    function loadUnicorn() {
        if (unicorn) return unicorn;
        unicorn = new Promise(function (resolve) {
            // the Wardrobe's smooth unicorn (wardrobe/unicorn.js): sky, sand and the unicorn, 128 units square
            var settled = false, done = function () {
                if (settled) return;
                settled = true;
                if (window.HatUnicorn && window.HatUnicorn.picture) {
                    try { return resolve(window.HatUnicorn.picture(512)); } catch (e) { }
                }
                spriteUnicorn(resolve);
            };
            if (window.HatUnicorn) return done();
            var s = document.querySelector('script[src$="wardrobe/unicorn.js"]');
            if (!s) {
                s = document.createElement('script');
                s.src = '../wardrobe/unicorn.js';
                document.head.appendChild(s);
            }
            s.addEventListener('load', done);
            s.addEventListener('error', done); // done() finds no HatUnicorn and falls back to the sprite
            setTimeout(done, 5000); // a tag someone else added may already have failed, before we listened
        });
        return unicorn;
    }

    // Fallback when unicorn.js cannot load: the same scene from the game's sprite sheet (pixel art)
    function spriteUnicorn(resolve) {
        var hi = (window.devicePixelRatio || 1) > 1, img = new Image();
        img.onload = function () {
            // sky, sand, and the standing frame of the game's sprite, laid out as HatUnicorn.picture
            var K = hi ? 2 : 1, U = 4, c = document.createElement('canvas');
            c.width = c.height = 128 * U;
            var x = c.getContext('2d');
            x.fillStyle = '#bfe4f5'; x.fillRect(0, 0, 128 * U, 128 * U);
            x.fillStyle = '#f3c07b'; x.fillRect(0, 116 * U, 128 * U, 12 * U);
            x.fillStyle = '#e2a95f'; x.fillRect(0, 116 * U, 128 * U, 2 * U);
            x.imageSmoothingEnabled = false;
            x.drawImage(img, 712 * K, 2 * K, 52 * K, 46 * K, 8 * U, 24 * U, 104 * U, 92 * U);
            resolve(c);
        };
        img.onerror = function () { resolve(null); };
        img.src = hi ? 'img/200-hat-dash-sprite.png' : 'img/100-hat-dash-sprite.png';
    }

    // ----------------------------------------------------------- words
    function prettyId(id) { // until the Wardrobe has loaded: 'moonlit-nightcap' -> 'Moonlit nightcap'
        var t = String(id).replace(/-/g, ' ');
        return t.charAt(0).toUpperCase() + t.slice(1);
    }
    function hatName(HW, id) {
        var H = HW && HW.byId[id];
        return H ? H.n : prettyId(id);
    }
    /** the row's hats: Wardrobe ids, rarest first, as the referee listed them (anything odd is dropped) */
    function hatsOf(entry) {
        var h = entry && entry.hats;
        if (!Array.isArray(h)) return [];
        return h.filter(function (x) { return typeof x == 'string' && /^[a-z0-9-]{1,40}$/.test(x); }).slice(0, 8);
    }
    function describe(c, hats, HW) {
        var text;
        if (!hats.length) {
            text = 'The unicorn, bare: this run proved no hat with Wardrobe art.';
        } else {
            // (the hat a row wears may be one the player picked from another of their runs)
            var more = hats.slice(1).map(function (id) { return hatName(HW, id); });
            text = hatName(HW, hats[0]) + ': the referee checked that this player earned it.' +
                (more.length ? ' More hats from this run: the ' + more.join(', the ') + '.' : '');
        }
        c.setAttribute('aria-label', text);
        c.title = text;
    }

    // ----------------------------------------------------------- drawing
    // A row is small, so it shows the Wardrobe's whole picture cropped to the unicorn's head and the
    // hat (in frame units: the hat stays inside 0.02..0.98, see placeOnHead): a portrait, not a stage.
    var CROP = { x: 0.3, y: 0.02, s: 0.64 };
    function draw(c, hats) {
        Promise.all([loadUnicorn(), hats.length ? loadWardrobe() : Promise.resolve(null)]).then(function (got) {
            var pic = got[0], HW = got[1];
            var n = c.width, ctx = c.getContext('2d'), M = Math.round(n / CROP.s);
            var off = document.createElement('canvas');
            off.width = off.height = M;
            var o = off.getContext('2d');
            var H = HW && hats.length ? HW.byId[hats[0]] : null, worn = false;
            if (H && H.need) { // only the hats earned in the game: never a Wardrobe hat a row could not have earned
                try {
                    HW.compose(o, M, pic, [Object.assign({ h: H.id }, HW.placeOnHead(H, HW.UNICORN_HEAD))]);
                    worn = true;
                } catch (e) { o.clearRect(0, 0, M, M); }
            }
            if (!worn && pic) {
                // bare (or the art could not load): the same unicorn, in the same place (compose's 80% inset)
                o.imageSmoothingEnabled = true;
                o.imageSmoothingQuality = 'high';
                o.drawImage(pic, M * 0.1, M * 0.2, M * 0.8, M * 0.8);
            }
            ctx.clearRect(0, 0, n, n);
            ctx.imageSmoothingEnabled = true;
            ctx.imageSmoothingQuality = 'high';
            ctx.drawImage(off, CROP.x * M, CROP.y * M, CROP.s * M, CROP.s * M, 0, 0, n, n);
            if (worn) c.classList.add('worn');
            if (hats.length) describe(c, hats, HW);
        }).catch(function () { });
    }

    HatDash.boardHat = function (entry) {
        var c = document.createElement('canvas');
        var px = Math.max(1, Math.round(CSS_PX * Math.min(3, window.devicePixelRatio || 1)));
        c.width = c.height = px;
        c.className = 'board-hat';
        c.setAttribute('role', 'img');
        var hats = hatsOf(entry);
        describe(c, hats, window.HatWardrobe || null);
        draw(c, hats);
        return c;
    };
    /** a hat's name, for the "your rows wear" line (js/hosted.js): the Wardrobe's own once it has loaded */
    HatDash.boardHatName = function (id) { loadWardrobe(); return hatName(window.HatWardrobe || null, id); };
})();
