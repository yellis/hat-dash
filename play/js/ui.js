/*
 * Hat Dash - the controls around the game: its size (Normal, Large, Full
 * screen), keyboard shortcuts and their list, tooltips, and the one-time
 * "what are hats for?" popout.
 *
 * Page only, and it never changes a run:
 *   - The world stays 600x150 logical pixels (engine.js: adjustDimensions pins
 *     DEFAULT_WIDTH, whatever the window). Large and Full screen are CSS: the
 *     canvas element is drawn bigger (image-rendering: pixelated), its
 *     backing store and the engine's coordinates do not change.
 *   - Nothing here calls Runner.input(), touches the runner's config or calls
 *     the seeded random numbers. The game keys (Space, Up, Down, Enter) are
 *     left to the engine. Pause is the engine's own stop() + 'pause' (what a
 *     hidden tab does) and R is its restart() (what Enter does after a crash):
 *     neither is an input, so neither is in a replay. Runs are counted in
 *     ticks, so a pause changes nothing.
 *
 * Letter shortcuts and cheat codes (play/js/cheats.js: codes are typed
 * letters) share the keyboard. The rule:
 *   1. A letter that continues a cheat code typed just before it (the letters
 *      before it, at a normal typing pace, spell the start of a code) is never
 *      a shortcut, and neither is the letter that completes one.
 *   2. A letter that can begin a code (F, G, H, M, P, R...) waits 0.6 s; if
 *      the next key carries on a code, the shortcut is dropped.
 *   3. No shortcut fires in a text box, in a dialog, behind a secret door, or
 *      with Ctrl, Alt, Cmd or Shift held (except ?, which needs Shift).
 * So typing a code, at any speed you would type a word, never fires one.
 *
 * Debug: HatDash.ui.size.set('normal'|'large'|'full'), HatDash.ui.keys.open(),
 * HatDash.ui.tips.apply(), HatDash.ui.hatIntro.show(true).
 */
(function () {
    'use strict';

    if (typeof window == 'undefined' || !window.document || window.HATDASH_HEADLESS ||
        !window.Runner || typeof window.Runner.on != 'function') return;

    var HatDash = window.HatDash = window.HatDash || {};
    var doc = document;
    var $ = function (sel, root) { return (root || doc).querySelector(sel); };
    var $$ = function (sel, root) { return Array.prototype.slice.call((root || doc).querySelectorAll(sel)); };

    function load(key, fallback) {
        try { return HatDash.store ? HatDash.store.get(key, fallback) : fallback; } catch (e) { return fallback; }
    }
    function save(key, v) { try { if (HatDash.store) HatDash.store.set(key, v); } catch (e) { } }
    function toast(text, kind) { try { if (HatDash.toast) HatDash.toast(text, kind ? { kind: kind } : null); } catch (e) { } }
    function announce(text) { var sr = $('#sr-status'); if (sr) sr.textContent = text; }
    function runner() { return window.Runner && Runner.instance_ || null; }
    function el(tag, cls, text) {
        var e = doc.createElement(tag);
        if (cls) e.className = cls;
        if (text != null) e.textContent = text;
        return e;
    }
    function button(cls, text) { var b = el('button', cls, text); b.type = 'button'; return b; }
    function reducedMotion() { return !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches); }
    function canHover() { return !!(window.matchMedia && matchMedia('(hover: hover)').matches); }
    function visible(e) { return !!(e && e.isConnected && !e.closest('[hidden]') && e.getClientRects().length); }
    /** a press with a mouse (not Enter or Space on a focused button): give the keys back to the game */
    function blurIfPointer(b, e) { if (e && e.detail > 0 && b.blur) b.blur(); }

    // ================================================================= size
    // 'normal' | 'large' is remembered; full screen is not (a browser would
    // refuse to enter it without a click anyway).
    // Nothing remembered: Large, which only takes effect where there is room
    // for it (largeHelps), so a phone or a narrow window stays as it was.
    var size = { want: load('size', 'large') == 'normal' ? 'normal' : 'large' };
    var fsApi = {
        enabled: function () { return !!(doc.fullscreenEnabled || doc.webkitFullscreenEnabled); },
        element: function () { return doc.fullscreenElement || doc.webkitFullscreenElement || null; },
        request: function (node) {
            var fn = node.requestFullscreen || node.webkitRequestFullscreen;
            if (!fn) return Promise.reject(new Error('no fullscreen'));
            try {
                var p = fn.call(node, { navigationUI: 'hide' });
                return p && p.then ? p : Promise.resolve();
            } catch (e) { return Promise.reject(e); }
        },
        exit: function () {
            var fn = doc.exitFullscreen || doc.webkitExitFullscreen;
            if (fakeFull) { fakeFull = false; doc.body.classList.remove('hd-full-preview'); onFullChange(); return; }
            if (fn && fsApi.element()) { try { var p = fn.call(doc); if (p && p.catch) p.catch(function () { }); } catch (e) { } }
        }
    };
    function hd() { return doc.getElementById('hd'); }
    var fakeFull = false; // HatDash.ui.size.preview(true): the full-screen layout without the API (tests, screenshots)
    function isFull() { var f = fsApi.element(); return fakeFull || (!!f && f === hd()); }

    /**
     * The width the game is drawn at, in CSS pixels. Whole multiples of the
     * canvas's own pixels when that fills at least 80% of the room (crisp,
     * even pixels); otherwise all the room (still pixelated, never blurred).
     */
    function gameWidth(full) {
        var dpr = window.devicePixelRatio || 1;
        var backing = WORLD_W; // the backing store follows the size (fitBacking), so any whole multiple of the world is crisp
        var ratio = doc.body.classList.contains('hd-fp-on') ? 2 : 4; // first person draws a 2:1 view
        var availW, availH;
        if (full && doc.body.classList.contains('touch')) {
            // a phone in full screen: the whole width, like a phone on its side. The room kept
            // for the pad and the row of buttons is fixed, so the game is the same size before
            // a run, during it and after a crash (css/play.css lays the box out to match)
            var fbox = hd(), fwrap = $('.interstitial-wrapper'), frc = $('.runner-container');
            availW = fbox ? fbox.clientWidth : window.innerWidth;
            availH = (fbox ? fbox.clientHeight : window.innerHeight) -
                (fwrap && frc ? Math.max(0, fwrap.offsetHeight - frc.offsetHeight) : 31) - 56 - 44 - 20;
            return Math.max(160, Math.floor(Math.min(availW, availH * ratio)));
        } else if (full) {
            var box = hd();
            availW = (box ? box.clientWidth : window.innerWidth) - 32;
            // room left for the game: the screen minus everything else in the box
            var other = 32, wrap = $('.interstitial-wrapper'), rc = $('.runner-container');
            if (box) Array.prototype.forEach.call(box.children, function (k) {
                if (k !== wrap && visible(k)) other += k.offsetHeight + 8;
            });
            if (wrap && rc) other += Math.max(0, wrap.offsetHeight - rc.offsetHeight);
            availH = (box ? box.clientHeight : window.innerHeight) - other;
        } else if (phoneSideways()) {
            // a phone on its side: the game takes the whole width, the score row above it and the
            // jump pad under it take the rest of the height (the start prompt sits on the game)
            availW = doc.documentElement.clientWidth;
            availH = window.innerHeight - 104;
            return Math.max(160, Math.floor(Math.min(availW, availH * ratio)));
        } else {
            availW = doc.documentElement.clientWidth - 32;
            availH = window.innerHeight - 170; // the score row, the message and a little air
        }
        var room = Math.max(160, Math.floor(Math.min(availW, availH * ratio)));
        var k = Math.floor(room * dpr / backing);
        var whole = k * backing / dpr;
        return k >= 1 && whole >= room * 0.8 ? whole : room;
    }
    function largeHelps() { return gameWidth(false) >= 680; }
    function phoneSideways() {
        return doc.body.classList.contains('touch') && !!window.matchMedia &&
            matchMedia('(orientation: landscape) and (max-height: 500px)').matches;
    }

    /**
     * The canvas's backing store follows the size it is shown at, so Large and
     * Full screen are drawn at the screen's real resolution instead of being a
     * stretched 600x150 bitmap. The WORLD stays 600x150: the context is scaled
     * by a whole number k, every drawing call keeps its logical coordinates,
     * and nothing the simulation reads changes (replays are identical at any
     * size). Sprites come out as clean pixel art at k times; everything drawn
     * in code (scenery, text, effects) is drawn at full resolution.
     * A canvas narrower than the world (a phone) keeps the engine's own
     * backing store.
     */
    var WORLD_W = 600, WORLD_H = 150, MAX_K = 5;
    function fitBacking() {
        var r = runner(), c = r && r.canvas;
        if (!c || !c.getContext || c.width % WORLD_W) return; // (a 2020-style resized world: leave it be)
        var shown = c.getBoundingClientRect().width;
        if (!(shown >= WORLD_W - 1)) return;
        var dpr = window.devicePixelRatio || 1;
        var exact = shown * dpr / WORLD_W;
        var k = Math.max(1, Math.min(MAX_K, Math.ceil(exact - 0.02)));
        // not a whole multiple (a browser zoom of 125%, say): draw one size up
        // and let the browser scale it down smoothly, rather than stretch pixels unevenly
        c.classList.toggle('hd-soft', Math.abs(exact - k) > 0.02);
        if (c.width == WORLD_W * k) return;
        var ctx = c.getContext('2d'), keep = null;
        try {
            keep = doc.createElement('canvas');
            keep.width = c.width; keep.height = c.height;
            keep.getContext('2d').drawImage(c, 0, 0);
        } catch (e) { keep = null; }
        c.width = WORLD_W * k; c.height = WORLD_H * k; // (this resets the context)
        ctx.setTransform(k, 0, 0, k, 0, 0);
        ctx.imageSmoothingEnabled = false;
        // mid-run the next tick redraws everything; a standing picture (the
        // start screen, a pause, game over) is drawn again at the new size
        try {
            if (keep) ctx.drawImage(keep, 0, 0, WORLD_W, WORLD_H);
            if (!r.playing && r.repaint) r.repaint();
        } catch (e) { }
    }

    var sizeUi = null;
    function applySize() {
        var full = isFull(), side = !full && phoneSideways();
        var w = full ? gameWidth(true) : side || size.want == 'large' ? gameWidth(false) : 0;
        var big = full || side || (size.want == 'large' && w >= 680);
        var b = doc.body.classList;
        b.toggle('hd-big', big);
        b.toggle('hd-full', full);
        doc.documentElement.classList.remove('hd-pre-big'); // js/boot.js's guess at the size: decided now
        if (big) doc.documentElement.style.setProperty('--hd-w', w + 'px');
        else doc.documentElement.style.removeProperty('--hd-w');
        fitBacking();
        paintSize();
        if (tip.target) hideTip();
    }
    function paintSize() {
        if (!sizeUi) return;
        var full = isFull(), helps = largeHelps(), fsOk = fsApi.enabled();
        var now = full ? 'full' : size.want == 'large' && helps ? 'large' : 'normal';
        sizeUi.buttons.forEach(function (b) {
            b.setAttribute('aria-pressed', b.getAttribute('data-size') == now ? 'true' : 'false');
        });
        // a phone (or a narrow window): Large would be the same as Normal
        sizeUi.normal.hidden = sizeUi.large.hidden = !helps && !full;
        sizeUi.full.hidden = !fsOk;
        sizeUi.full.textContent = full ? 'Exit full screen' : 'Full screen';
        sizeUi.group.hidden = sizeUi.full.hidden && sizeUi.large.hidden;
    }
    function setSize(which) {
        if (which == 'full') return enterFull();
        if (isFull()) fsApi.exit();
        size.want = which == 'large' ? 'large' : 'normal';
        save('size', size.want);
        applySize();
        if (size.want == 'large' && !largeHelps()) toast('The window is too narrow for a larger game.');
        var box = hd();
        if (box) { try { box.scrollIntoView({ block: 'nearest', behavior: reducedMotion() ? 'auto' : 'smooth' }); } catch (e) { } }
        announce(size.want == 'large' ? 'Large size.' : 'Normal size.');
    }
    function enterFull() {
        var box = hd();
        if (!box) return;
        if (isFull()) { fsApi.exit(); return; }
        if (!fsApi.enabled()) {
            // iPhone Safari has no full screen for a page element: the next best thing
            toast('Full screen is not available in this browser, so here is the large size.');
            setSize('large');
            return;
        }
        fsApi.request(box).catch(function () {
            toast('The browser would not go full screen. Here is the large size instead.');
            setSize('large');
        });
    }
    function toggleLarge() { setSize(isFull() || size.want != 'large' ? 'large' : 'normal'); }

    function buildSizeControl() {
        var bar = $('.bar') || ($('#btn-mute') && $('#btn-mute').parentNode);
        if (!bar || $('.ui-size')) return;
        var group = el('span', 'ui-size');
        group.setAttribute('role', 'group');
        group.setAttribute('aria-label', 'Game size');
        group.appendChild(el('span', 'ui-size-label', 'Size:')).setAttribute('aria-hidden', 'true');
        function sb(which, text, key) {
            var b = button('ui-size-btn', text);
            b.setAttribute('data-size', which);
            b.setAttribute('aria-pressed', 'false');
            if (key) b.setAttribute('aria-keyshortcuts', key);
            b.addEventListener('click', function (e) {
                if (which == 'full' && isFull()) fsApi.exit(); else setSize(which);
                blurIfPointer(b, e);
            });
            group.appendChild(b);
            return b;
        }
        sizeUi = { group: group };
        sizeUi.normal = sb('normal', 'Normal');
        sizeUi.large = sb('large', 'Large', 'T');
        sizeUi.full = sb('full', 'Full screen', 'F');
        sizeUi.buttons = [sizeUi.normal, sizeUi.large, sizeUi.full];
        bar.appendChild(group);

        var kb = button('ui-keys-btn', 'Keyboard shortcuts ');
        kb.id = 'btn-keys';
        kb.appendChild(el('kbd', null, '?')).setAttribute('aria-hidden', 'true');
        kb.setAttribute('aria-keyshortcuts', '?');
        kb.setAttribute('aria-haspopup', 'dialog');
        kb.addEventListener('click', function () { openKeys(kb); });
        bar.appendChild(kb);
        paintSize();
    }

    // ---- the compact game-over in full screen (the result card is outside it)
    var fsBar = null;
    function buildFsBar() {
        var box = hd();
        if (!box || fsBar && fsBar.isConnected) return;
        fsBar = el('div', 'ui-fsbar');
        fsBar.id = 'ui-fsbar';
        var info = el('p', 'ui-fsbar-info');
        info.setAttribute('aria-live', 'polite');
        fsBar.appendChild(info);
        var row = el('div', 'ui-fsbar-row');
        function proxy(text, key, tipText, fn) {
            var b = button('btn ui-fsbar-btn', text + ' ');
            b.appendChild(el('kbd', 'kbd-only', key)).setAttribute('aria-hidden', 'true');
            b.setAttribute('aria-keyshortcuts', key);
            b.setAttribute('data-tip', tipText);
            b.addEventListener('click', function (e) { fn(); blurIfPointer(b, e); });
            row.appendChild(b);
            return b;
        }
        fsBar.restart = proxy('Run again', 'R', 'Starts a new run (so does Space, or Enter).', function () { restartRun(true); });
        // a phone: the card on the page has the leaderboard step, the name field and the sharing,
        // so one button goes there (the three after it are for a keyboard and a wide screen)
        fsBar.card = button('btn ui-fsbar-btn ui-fsbar-card', 'See your result');
        fsBar.card.addEventListener('click', function () { leaveFullForCard(); });
        row.appendChild(fsBar.card);
        fsBar.copy = proxy('Copy replay code', 'C', TIP_COPY, function () { clickResult('#btn-copy'); });
        fsBar.race = proxy('Challenge a friend', 'G', TIP_RACE, function () { clickResult('#btn-race'); });
        fsBar.share = proxy('Share', 'S', TIP_SHARE, function () { clickResult('#btn-share'); });
        [fsBar.copy, fsBar.race, fsBar.share].forEach(function (b) { b.classList.add('ui-fsbar-wide'); });
        fsBar.exit = proxy('Exit full screen', 'F', 'Back to the page. Esc does it too.', function () { fsApi.exit(); });
        // the mode's own controls (the Workshop's sliders, ...) live under the game on the
        // page; in full screen this opens them in place, under the buttons
        fsBar.settings = button('btn ui-fsbar-btn', 'Settings');
        fsBar.settings.setAttribute('aria-expanded', 'false');
        fsBar.settings.setAttribute('data-tip', 'Opens the settings of this mode here, without leaving full screen.');
        fsBar.settings.addEventListener('click', function (e) { fsSettings(!fsDrawer); blurIfPointer(fsBar.settings, e); });
        row.insertBefore(fsBar.settings, fsBar.exit);
        fsBar.appendChild(row);
        fsBar.info = info;
        box.appendChild(fsBar);
        paintFsBar();
    }
    /** the first panel of the mode you picked (not the always-on mods'), if any: js/hatdash.js addPanel */
    function modePanel() {
        if (fsDrawer) return fsDrawer.firstChild;
        var MODE_PANELS = ['Workshop', 'First person'];
        return Array.prototype.filter.call(doc.querySelectorAll('#mod-panels > section.panel'), function (p) {
            var h = p.querySelector('h2');
            return h && MODE_PANELS.indexOf(h.textContent) >= 0;
        })[0] || (doc.getElementById('cheat-strip') && !doc.getElementById('cheat-strip').hidden ? doc.getElementById('cheat-strip') : null);
    }
    var fsDrawer = null, fsDrawerHome = null, fsDrawerNext = null;
    function fsSettings(open) {
        if (open && !fsDrawer) {
            var p = modePanel();
            if (!p || !fsBar) return;
            fsDrawerHome = p.parentNode;
            fsDrawerNext = p.id == 'cheat-strip' ? p.nextSibling : null; // the strip goes back where it was
            fsDrawer = el('div', 'ui-fs-drawer');
            fsDrawer.appendChild(p);
            fsBar.appendChild(fsDrawer);
        } else if (!open && fsDrawer) {
            var q = fsDrawer.firstChild;
            if (q && fsDrawerHome) fsDrawerHome.insertBefore(q, fsDrawerNext && fsDrawerNext.parentNode == fsDrawerHome ? fsDrawerNext : fsDrawerHome.firstChild);
            fsDrawer.remove();
            fsDrawer = null;
        }
        paintFsBar();
    }
    function paintFsBar() {
        if (!fsBar) return;
        if (fsBar.settings) {
            var mp = modePanel(), h = mp && mp.querySelector('h2');
            fsBar.settings.hidden = !mp;
            fsBar.settings.setAttribute('aria-expanded', fsDrawer ? 'true' : 'false');
            fsBar.settings.textContent = (fsDrawer ? 'Hide ' : '') + (h ? h.textContent + ' settings' : mp && mp.id == 'cheat-strip' ? 'Cheats' : 'Settings');
        }
        var card = $('#result'), over = !!(card && !card.hidden), r = runner();
        var crashed = !!(r && r.crashed);
        var score = $('#result-score'), verdict = $('#result-verdict');
        fsBar.info.textContent = over && crashed ? 'Score: ' + (score ? score.textContent : '') +
            (verdict && verdict.textContent ? '. ' + verdict.textContent : '') : '';
        fsBar.info.hidden = !fsBar.info.textContent;
        fsBar.restart.hidden = !(over && crashed);
        if (fsBar.card) {
            var sub = $('#btn-submit'), canSubmit = !!(sub && !sub.hidden && visible(sub));
            fsBar.card.hidden = !(over && crashed);
            fsBar.card.textContent = canSubmit ? 'Put it on the board' : 'Share and more';
            fsBar.card.classList.toggle('btn-primary', canSubmit);
        }
        [['copy', '#btn-copy'], ['race', '#btn-race'], ['share', '#btn-share']].forEach(function (p) {
            var src = $(p[1]);
            fsBar[p[0]].hidden = !(over && crashed && src && !src.hidden);
        });
    }
    /** out of full screen and to the result card (its leaderboard step, name field and sharing) */
    function leaveFullForCard() {
        fsApi.exit();
        setTimeout(function () {
            var card = $('#result');
            if (!card || card.hidden) return;
            try { card.scrollIntoView({ block: phoneSideways() ? 'start' : 'nearest' }); } catch (e) { }
            var sub = $('#btn-submit');
            if (sub && !sub.hidden && sub.focus) { try { sub.focus({ preventScroll: true }); } catch (e) { } }
        }, 350);
    }
    function clickResult(sel) {
        var card = $('#result'), b = $(sel);
        if (!card || card.hidden || !b || b.hidden) return false;
        b.click();
        return true;
    }

    // ---- moving page-level layers into the full-screen box and back
    function layerFor(node) {
        var d = node && node.closest && node.closest('dialog[open]');
        if (d) return d;
        return fsHost();
    }
    function fsHost() { return fakeFull ? hd() : fsApi.element() || doc.body; }
    function onFullChange() {
        var full = isFull(), toasts = $('#toasts');
        if (full) buildFsBar();
        else fsSettings(false); // the panel goes back under the game on the page
        if (!fakeFull) turnSideways(full);
        if (toasts) {
            var want = full ? hd() : doc.body;
            if (toasts.parentNode !== want) want.appendChild(toasts);
        }
        if (hatPop && hatPop.isConnected) {
            var host = fsHost(), card = $('#result');
            if (!full && card && !card.hidden) {
                // back on the page: under the result card again
                hatPop.classList.add('ui-pop-inline');
                if (hatPop.previousElementSibling !== card) card.insertAdjacentElement('afterend', hatPop);
            } else {
                hatPop.classList.remove('ui-pop-inline');
                if (hatPop.parentNode !== host) host.appendChild(hatPop);
            }
        }
        paintFsBar();
        applySize();
        // leaving full screen mid-run throws the layout about: hold the run
        if (!full && midRun()) pauseRun();
        announce(full ? 'Full screen. Press F or Esc to leave.' : '');
    }
    doc.addEventListener('fullscreenchange', onFullChange);
    doc.addEventListener('webkitfullscreenchange', onFullChange);

    var resizeQueued = false;
    window.addEventListener('resize', function () {
        if (resizeQueued) return;
        resizeQueued = true;
        setTimeout(function () { resizeQueued = false; applySize(); }, 100);
    });
    // first person switches the view's shape (V): follow it
    if (window.MutationObserver) {
        var lastFp = null;
        new MutationObserver(function () {
            var fp = doc.body.classList.contains('hd-fp-on');
            if (fp !== lastFp) { lastFp = fp; if (doc.body.classList.contains('hd-big')) applySize(); }
        }).observe(doc.body, { attributes: true, attributeFilter: ['class'] });
    }

    // ============================================================ the run
    function midRun() {
        var r = runner();
        return !!(r && !r.crashed && !r.banned && (r.playing || r.runActive));
    }
    function pauseRun() {
        var r = runner();
        if (!r || r.crashed || r.banned || !r.playing || !r.activated || doorOpen()) return false;
        r.stop();
        Runner.emit('pause', r); // what a hidden tab does: hatdash.js shows "Paused"
        announce('Paused. Press Space or P to carry on.');
        return true;
    }
    function resumeRun() {
        var r = runner();
        if (!r || r.crashed || r.banned || r.playing || !r.paused || !r.activated || doorOpen()) return false;
        r.play();
        return true;
    }
    function restartRun(force) {
        var r = runner();
        if (!r || !r.crashed || r.banned || r.raqId || doorOpen()) return false;
        // as for a key after a crash: not in the first moment, so the result is read
        var now = r.time > 1e12 ? Date.now() : (window.performance ? performance.now() : Date.now());
        if (!force && now - r.time < ((r.config && r.config.GAMEOVER_CLEAR_TIME) || 750)) return false;
        r.restart();
        return true;
    }
    function doorOpen() {
        try { return !!(HatDash.secretDoors && HatDash.secretDoors.session); } catch (e) { return false; }
    }

    // ======================================================== shortcuts
    var TIP_COPY = 'The whole run as one line of text: the course seed and every key press. Anyone can re-run it to check the score. Shortcut: C.';
    var TIP_RACE = 'Copies a link. Whoever opens it runs the same course against your ghost. Shortcut: G.';
    var TIP_SHARE = 'Makes a picture card of this run to post, save or copy; its link lets people race your ghost. Shortcut: S.';

    var SHORTCUTS = [
        { keys: ['Space', '↑'], what: 'Jump. Starts the game, and carries on after a pause.' },
        { keys: ['↓'], what: 'Duck under a low pennant. Mid-jump: come down faster.' },
        { keys: ['Enter', 'R'], what: 'Run again, after a crash.' },
        { keys: ['P', 'Esc'], what: 'Pause. Space, or P, carries on.' },
        { keys: ['M'], what: 'Sound on or off.' },
        { keys: ['T'], what: 'Large: the game fills the width of the page. Again for normal size.' },
        { keys: ['F'], what: 'Full screen, or back. Esc leaves it too.' },
        { keys: ['C'], what: 'After a run: copy its replay code.' },
        { keys: ['G'], what: 'After a run: copy a challenge link (Challenge a friend).' },
        { keys: ['S'], what: 'After a run: share a picture card of it.' },
        { keys: ['D'], what: 'Go to the daily course (not during a run).' },
        { keys: ['H'], what: 'Go to your hats (not during a run).' },
        { keys: ['V'], what: 'In First person: switch between the saddle and the side view.' },
        { keys: ['?'], what: 'This list.' }
    ];

    // ---- the cheat-code side of the keyboard (mirrors cheats.js onKey)
    var KEY_NAMES = { 37: 'left', 38: 'up', 39: 'right', 40: 'down' };
    var STALE_MS = 2000, WAIT_MS = 600;
    var typed = [], lastTokenAt = 0, pending = null;
    function codes() { try { return (HatDash.cheats && HatDash.cheats.codes) || []; } catch (e) { return []; } }
    function formTarget(t) { return !!(t && (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName || '') || t.isContentEditable)); }
    function tokenOf(e) {
        var k = e.keyCode || e.which;
        return KEY_NAMES[k] || (k >= 65 && k <= 90 ? String.fromCharCode(k) : null);
    }
    /** 'complete' if this key finished a code, 'prefix' if it carries one on, else null */
    function trackCode(e) {
        if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return null;
        var t = e.target;
        if (formTarget(t) || (t && t.tagName == 'BUTTON') || doorOpen()) return null;
        var tok = tokenOf(e);
        if (!tok) return null; // Shift and friends do not break a word
        var now = Date.now();
        if (now - lastTokenAt > STALE_MS) typed = [];
        lastTokenAt = now;
        var list = codes(), max = 1;
        list.forEach(function (c) { if (c.seq) max = Math.max(max, c.seq.length); });
        typed.push(tok);
        if (typed.length > max) typed.shift();
        var state = null;
        list.forEach(function (c) {
            var s = c.seq || [];
            for (var n = Math.min(s.length, typed.length); n >= 2; n--) {
                var ok = true;
                for (var j = 0; j < n && ok; j++) ok = typed[typed.length - n + j] === s[j];
                if (ok) { if (n == s.length) state = 'complete'; else if (!state) state = 'prefix'; break; }
            }
        });
        if (state == 'complete') typed = [];
        return state;
    }
    function startsACode(tok) {
        return codes().some(function (c) { return c.seq && c.seq[0] === tok; });
    }

    var ACTIONS = {
        R: function () { return restartRun(false); },
        P: function () { return pauseRun() || resumeRun(); },
        M: function () {
            var b = $('#btn-mute');
            if (!b) return false;
            b.click();
            announce(window.Runner && Runner.muted ? 'Sound off.' : 'Sound on.');
            return true;
        },
        T: function () { toggleLarge(); return true; },
        F: function () { enterFull(); return true; },
        C: function () { return clickResult('#btn-copy'); },
        G: function () { return clickResult('#btn-race'); },
        S: function () { return clickResult('#btn-share'); },
        D: function () {
            if (midRun()) return false;
            if (HatDash.mode && HatDash.mode.type == 'daily') { toast('This is the daily course already.'); return true; }
            var a = $$('#modes a').filter(function (x) { return /^\s*Daily\s*$/.test(x.textContent); })[0];
            location.href = a ? a.href : location.pathname + '?daily';
            return true;
        },
        H: function () {
            if (midRun()) return false;
            if (isFull()) fsApi.exit();
            return goToHats();
        }
    };

    function goToHats() {
        var p = $('#hats-panel');
        if (!p || p.hidden) return false;
        var h = $('h2', p) || p;
        openPanel(p);
        if (!h.hasAttribute('tabindex')) h.setAttribute('tabindex', '-1');
        try { p.scrollIntoView({ block: 'start', behavior: reducedMotion() ? 'auto' : 'smooth' }); } catch (e) { }
        try { h.focus({ preventScroll: true }); } catch (e) { h.focus(); }
        return true;
    }

    function runPending() {
        if (!pending) return;
        var p = pending;
        pending = null;
        clearTimeout(p.timer);
        if (blocked(null)) return;
        try { p.fn(); } catch (e) { console.error(e); }
    }
    /** a dialog, a text box, a secret door: no shortcuts (e may be null for a deferred one) */
    function blocked(e) {
        if (doorOpen()) return true;
        if ($('dialog[open]')) return true;
        if (e && formTarget(e.target)) return true;
        if (!e && formTarget(doc.activeElement)) return true;
        return false;
    }

    function onKeyDown(e) {
        // keep the code tracker in step with cheats.js first, for every key
        var code = trackCode(e);
        var tok = tokenOf(e);
        if (pending && tok) {
            if (code) { clearTimeout(pending.timer); pending = null; } // it was the start of a code
            else runPending();
        }
        if (e.ctrlKey || e.metaKey || e.altKey || e.repeat || e.isComposing) return;

        if (e.key == 'Escape' || e.keyCode == 27) {
            if (tip.target) { hideTip(); return; }
            if (hatPop && hatPop.contains(e.target)) return; // the popout closes itself
            if (blocked(e)) return;
            if (pauseRun()) e.preventDefault();
            return;
        }
        if (e.key == '?') {
            if (blocked(e)) return;
            e.preventDefault();
            openKeys();
            return;
        }
        if (e.shiftKey || !tok || tok.length != 1 || code) return;
        var fn = ACTIONS[tok];
        if (!fn || blocked(e)) return;
        if (startsACode(tok)) {
            // might be the first letter of a code: wait for the next key
            e.preventDefault();
            pending = { fn: fn, timer: setTimeout(runPending, WAIT_MS) };
            return;
        }
        if (fn()) e.preventDefault();
    }
    doc.addEventListener('keydown', onKeyDown);

    // ---- the list
    var keysDlg = null, keysOpener = null;
    function buildKeys() {
        keysDlg = el('dialog', 'ui-dialog ui-keys');
        keysDlg.id = 'ui-keys';
        keysDlg.setAttribute('aria-labelledby', 'ui-keys-title');
        var head = el('div', 'ui-dialog-head');
        var h = el('h2', null, 'Keyboard shortcuts');
        h.id = 'ui-keys-title';
        var x = button('ui-dialog-close', '✕');
        x.setAttribute('aria-label', 'Close');
        x.addEventListener('click', closeKeys);
        head.appendChild(h);
        head.appendChild(x);
        keysDlg.appendChild(head);
        var table = el('table', 'ui-keys-table');
        var tb = el('tbody');
        SHORTCUTS.forEach(function (s) {
            var tr = el('tr');
            var th = el('th');
            th.setAttribute('scope', 'row');
            s.keys.forEach(function (k, i) {
                if (i) th.appendChild(doc.createTextNode(' or '));
                th.appendChild(el('kbd', null, k));
            });
            tr.appendChild(th);
            tr.appendChild(el('td', null, s.what));
            tb.appendChild(tr);
        });
        table.appendChild(tb);
        keysDlg.appendChild(table);
        keysDlg.appendChild(el('p', 'small muted',
            'Cheat codes are typed letters too. A letter that is part of a code you are typing is never a shortcut, ' +
            'so typing one at an ordinary pace fires nothing. Letters that can begin a code (F, G, H, M, P, R) wait ' +
            'a moment to see if a code follows. No shortcut works in a text box or with Ctrl, Alt or Cmd held, and ' +
            'none of them is a game input: they are never in a replay.'));
        // keys typed here are not for the game, nor for the cheat codes
        ['keydown', 'keyup', 'keypress'].forEach(function (t) {
            keysDlg.addEventListener(t, function (e) {
                if (e.key == 'Escape' || !keysDlg.open) return;
                e.stopPropagation();
                if (t == 'keydown' && e.key == '?') { e.preventDefault(); closeKeys(); }
            });
        });
        keysDlg.addEventListener('click', function (e) { if (e.target === keysDlg) closeKeys(); });
        keysDlg.addEventListener('close', function () {
            if (keysOpener && keysOpener.isConnected && keysOpener !== doc.body) { try { keysOpener.focus(); } catch (e) { } }
            // opened from the keyboard: give the keys back to the page, not to a closed dialog
            if (keysDlg.contains(doc.activeElement)) doc.activeElement.blur();
            keysOpener = null;
        });
    }
    function openKeys(from) {
        if (!keysDlg) buildKeys();
        if (keysDlg.open) { closeKeys(); return; }
        // a modal over a running game: hold the run first
        if (midRun()) pauseRun();
        var host = fsHost();
        if (keysDlg.parentNode !== host) host.appendChild(keysDlg);
        keysOpener = from || doc.activeElement;
        if (typeof keysDlg.showModal == 'function') keysDlg.showModal(); else keysDlg.setAttribute('open', '');
        applyTipsSoon();
    }
    function closeKeys() {
        if (!keysDlg) return;
        if (typeof keysDlg.close == 'function' && keysDlg.open) keysDlg.close();
        else keysDlg.removeAttribute('open');
    }

    // ========================================================= tooltips
    // One tooltip for the page. Controls carry data-tip="..." (set in the
    // markup, or by the rules below for controls other scripts build); a
    // control's title is taken over the same way, so there is never a native
    // tooltip on top of ours. Shown on hover (after a moment) and on keyboard
    // focus; Esc hides it. Screen readers get the same text through
    // aria-describedby. Touch screens get "What do these do?" lists instead.
    function panelIs(re) {
        return function (e) {
            var p = e.closest('section.panel'), h = p && $('h2', p);
            return !!h && re.test(h.textContent);
        };
    }
    function textIs(re) { return function (e) { return re.test((e.textContent || '').trim()); }; }
    var TIPS = [
        // the result card
        { sel: '#btn-submit', tip: 'Sends this run\'s replay code to the leaderboard. The referee plays it back before the score goes up, so only real runs get on.' },
        { sel: '#btn-race', tip: TIP_RACE },
        { sel: '#btn-share', tip: TIP_SHARE },
        { sel: '#btn-copy', tip: TIP_COPY },
        { sel: '.share-hat-btn', tip: 'Makes a picture card of this hat, to post or save.' },
        { sel: '.share-thumb', tip: function (e, src) { return (src ? src + ': ' : '') + 'a moment from this run. Opens the share card on it.'; } },
        // the controls under the game
        { sel: '#btn-mute', tip: 'Switches the game\'s sound effects on or off. Shortcut: M.' },
        { sel: '.ui-size-btn[data-size=normal]', tip: 'The game at its own size, 600 pixels wide.' },
        { sel: '.ui-size-btn[data-size=large]', tip: 'The game fills the width of the page, drawn as sharp as your screen allows. The course is exactly the same. Shortcut: T.' },
        { sel: '.ui-size-btn[data-size=full]', tip: 'The game fills the screen. The course is exactly the same. F or Esc leaves. Shortcut: F.' },
        { sel: '#btn-keys', tip: 'Every keyboard shortcut on this page. Shortcut: ?' },
        // the four rows under the game (Mode, Difficulty, View, Extras): js/hatdash.js
        // gives every pill its own title, which becomes src here
        { sel: '.choices .mode-link', tip: function (e, src) {
            var name = (e.textContent || '').trim();
            if (e.getAttribute('aria-disabled') == 'true') return 'Not with this choice: ' + (src || name);
            var more = { 'Daily': ' Shortcut: D.' }[name] || '';
            return (src ? src.replace(/\.?$/, '.') : name) + (e.classList.contains('current') ? ' (Chosen now.)' : '') + more;
        } },
        // the hats panel
        { sel: '#btn-trophy', tip: 'A picture card of every hat you have earned and your best score, to post or save.' },
        // mods
        { sel: '#mod-list .tag-gameplay', tip: function (e) {
            return /unranked/.test(e.textContent) ? 'Changes how the game plays, and its runs cannot go on any leaderboard: a sandbox.'
                : 'Changes how the game plays. Runs with it on go on a leaderboard of their own.';
        } },
        { sel: '#mod-list .tag-cosmetic', tip: 'Only changes what you see. Your score counts as usual.' },
        { sel: '#mod-list .mod input[type=checkbox]', tip: function (e) {
            var t = e.parentNode && $('.tag', e.parentNode), s = t ? t.textContent : '';
            return 'Switches this mod on or off (the page reloads with it). ' + (/changes the game/.test(s) ?
                (/unranked/.test(s) ? 'It changes the game, and its runs cannot go on a leaderboard.' : 'It changes the game: runs with it go on a leaderboard of their own.')
                : 'It only changes what you see; scores count as usual.');
        } },
        // the cheat console
        { sel: '#cheat-console input[type=text]', tip: 'Type a cheat code here, if typing it on the page does not suit you (on a phone, say).' },
        { sel: '#cheat-console button[type=submit]', tip: 'Tries the code in the box.' },
        { sel: '#cheat-console button[type=button]', tip: 'Uses this code now. A code marked "run does not count" makes this run (or the next one) just for fun.' },
        // mod panels
        { sel: 'button', when: [panelIs(/^Secret doors/), textIs(/^Play$/)], tip: 'Plays this door\'s mini-game again. Stars and door hats are kept apart from your score.' },
        { sel: 'button', when: [panelIs(/^Secret doors/), textIs(/^Share$/)], tip: 'Copies a spoiler-free hint about the doors, to send a friend.' },
        { sel: 'button', when: [panelIs(/^Through the years/), textIs(/^(Start from|\d{4}$)/)], tip: 'Starts your next run in this year\'s scenery. Only the look changes: the score counts as usual.' },
        { sel: 'button', when: [panelIs(/^Through the years/), textIs(/[Tt]our/)], tip: 'Shows every year in turn, a new one every 6 seconds, whatever your score.' },
        { sel: '.hd-fp-panel button', when: [textIs(/^View/)], tip: 'Switches between the view from the saddle and the ordinary side view. Shortcut: V.' },
        { sel: '.hd-fp-panel button', when: [textIs(/^Side view inset/)], tip: 'A small side view in the corner, to see what is coming.' },
        { sel: '.hd-fp-panel button', when: [textIs(/^Jump guide/)], tip: 'Lights a blue band on the road while a jump would clear the next stack.' },
        { sel: '.hd-fp-panel button', when: [textIs(/^Unicorn/)], tip: 'Picks the hat on the unicorn\'s head. Only for looks.' },
        // the share dialog
        { sel: '#share-dialog .share-select select', tip: 'Which card to make: this run, a hat you have earned, or your whole trophy case.' },
        { sel: '#share-dialog .share-fmt input', tip: 'Wide (1200×630) suits posts; tall (1080×1920) suits stories.' },
        { sel: '#share-dialog .share-main .btn-primary', tip: 'Opens your device\'s share sheet with the picture: Instagram, WhatsApp, Messages and the rest.' },
        { sel: '#share-dialog .share-main a.btn', tip: 'Downloads the picture as a PNG file.' },
        { sel: '#share-dialog .share-main button', when: [textIs(/^Copy image/)], tip: 'Puts the picture on the clipboard, to paste into a post or a chat.' },
        { sel: '#share-dialog .share-main button', when: [textIs(/^Copy text/)], tip: 'Copies the message below and a link. When the run fits in it, the link races your ghost.' },
        { sel: '#share-dialog .share-net', tip: function (e) {
            return 'Opens ' + (e.firstChild && e.firstChild.nodeValue || 'it').trim() + ' with the message and link filled in. It posts the link only: attach the saved picture yourself.';
        } }
    ];

    function ruleTip(e, src) {
        for (var i = 0; i < TIPS.length; i++) {
            var r = TIPS[i];
            if (!e.matches(r.sel)) continue;
            if (r.when && !r.when.every(function (f) { try { return f(e); } catch (x) { return false; } })) continue;
            return typeof r.tip == 'function' ? r.tip(e, src) : r.tip;
        }
        return null;
    }

    // aria-describedby needs an element with the text: one hidden span per text,
    // kept with the dialog the control is in (or the body)
    function describe(e, text) {
        var host = e.closest('dialog') || doc.body;
        var box = host._uiDescs;
        if (!box || !box.isConnected) {
            box = host._uiDescs = el('div', 'ui-tip-descs');
            box.hidden = true;
            box._map = {};
            host.appendChild(box);
        }
        var id = box._map[text];
        if (!id) {
            id = 'ui-td-' + (++describe.n);
            var s = el('span', null, text);
            s.id = id;
            box.appendChild(s);
            box._map[text] = id;
        }
        var ids = (e.getAttribute('aria-describedby') || '').split(/\s+/).filter(function (x) { return x && x.indexOf('ui-td-') !== 0; });
        ids.push(id);
        e.setAttribute('aria-describedby', ids.join(' '));
    }
    describe.n = 0;

    var TITLED = 'button[title], a[title], [role="button"][title]';
    function applyTips() {
        var seen = [];
        var cands = $$(TITLED).concat($$(TIPS.map(function (r) { return r.sel; }).join(',')));
        cands.forEach(function (e) {
            if (seen.indexOf(e) >= 0) return;
            seen.push(e);
            if (e.closest('.runner-container')) return; // the game's own buttons (secret doors)
            if (e.hasAttribute('title') && !e.disabled) {
                e.setAttribute('data-tip-src', e.getAttribute('title'));
                e.removeAttribute('title');
            }
            if (e.hasAttribute('data-tip') && !e.hasAttribute('data-tip-auto')) {
                // written in the markup: just make sure it is described
                if (!/ui-td-/.test(e.getAttribute('aria-describedby') || '')) describe(e, e.getAttribute('data-tip'));
                return;
            }
            var src = e.getAttribute('data-tip-src');
            var text = ruleTip(e, src) || src;
            if (!text || e.getAttribute('data-tip') === text) return;
            e.setAttribute('data-tip', text);
            e.setAttribute('data-tip-auto', '');
            describe(e, text);
            if (tip.target === e) showTip(e);
        });
    }
    var tipsQueued = false;
    function applyTipsSoon() {
        if (tipsQueued) return;
        tipsQueued = true;
        setTimeout(function () { tipsQueued = false; try { applyTips(); } catch (e) { console.error(e); } }, 60);
    }
    var QUIET = '.scores, #toasts, .ui-tip, .runner-container, #sr-status, .ui-tip-descs, #leaderboard, .js-personal-stats';
    function watchTips() {
        if (!window.MutationObserver) return;
        new MutationObserver(function (records) {
            for (var i = 0; i < records.length; i++) {
                var t = records[i].target;
                var n = t.nodeType == 1 ? t : t.parentNode;
                if (n && n.closest && n.closest(QUIET)) continue;
                applyTipsSoon();
                return;
            }
        }).observe(doc.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['title'] });
    }

    var tip = { el: null, target: null, showT: 0, hideT: 0 };
    function tipEl() {
        if (!tip.el) {
            tip.el = el('div', 'ui-tip');
            tip.el.setAttribute('role', 'tooltip');
            tip.el.setAttribute('aria-hidden', 'true'); // screen readers have it through aria-describedby
            tip.el.hidden = true;
        }
        return tip.el;
    }
    function showTip(t) {
        clearTimeout(tip.showT);
        clearTimeout(tip.hideT);
        var text = t && t.getAttribute('data-tip');
        if (!text || !t.isConnected) return hideTip();
        var box = tipEl(), host = layerFor(t);
        if (box.parentNode !== host) host.appendChild(box);
        box.textContent = text;
        box.hidden = false;
        tip.target = t;
        placeTip();
    }
    function placeTip() {
        var t = tip.target, box = tip.el;
        if (!t || !box) return;
        var r = t.getBoundingClientRect();
        box.style.left = '0px';
        box.style.top = '0px';
        var w = box.offsetWidth, h = box.offsetHeight;
        var vw = doc.documentElement.clientWidth || window.innerWidth, vh = window.innerHeight;
        var x = Math.max(8, Math.min(r.left + r.width / 2 - w / 2, vw - w - 8));
        var y = r.bottom + 8, above = false;
        if (y + h > vh - 8 && r.top - 8 - h >= 8) { y = r.top - 8 - h; above = true; }
        box.style.left = Math.round(x) + 'px';
        box.style.top = Math.round(Math.max(8, y)) + 'px';
        box.classList.toggle('ui-tip-above', above);
    }
    function hideTip() {
        clearTimeout(tip.showT);
        clearTimeout(tip.hideT);
        if (tip.el) tip.el.hidden = true;
        tip.target = null;
    }
    function tipTarget(n) { return n && n.closest ? n.closest('[data-tip]') : null; }
    doc.addEventListener('mouseover', function (e) {
        if (!canHover()) return;
        var t = tipTarget(e.target);
        if (!t) return;
        if (t === tip.target) { clearTimeout(tip.hideT); return; }
        clearTimeout(tip.showT);
        // moving from one control to the next: no delay, no flicker
        if (tip.target) showTip(t);
        else tip.showT = setTimeout(function () { showTip(t); }, 450);
    });
    doc.addEventListener('mouseout', function (e) {
        var t = tipTarget(e.target);
        if (!t) return;
        if (e.relatedTarget && t.contains(e.relatedTarget)) return;
        clearTimeout(tip.showT);
        if (tip.target === t) tip.hideT = setTimeout(hideTip, 120);
    });
    doc.addEventListener('focusin', function (e) {
        var t = tipTarget(e.target);
        if (!t) return;
        var kb = true;
        try { kb = t.matches(':focus-visible'); } catch (x) { }
        if (kb) showTip(t);
    });
    doc.addEventListener('focusout', function (e) {
        if (tip.target && tip.target === tipTarget(e.target)) hideTip();
    });
    doc.addEventListener('pointerdown', function () { if (tip.target) hideTip(); }, true);
    window.addEventListener('scroll', function () { if (tip.target) hideTip(); }, { passive: true, capture: true });

    // ---- touch screens: no hover, so "What do these do?" lists
    function infoToggle(after, scope, label) {
        if (!after || !after.parentNode) return null;
        var wrap = el('div', 'ui-info');
        var b = button('ui-info-btn', label);
        b.setAttribute('aria-expanded', 'false');
        var dl = el('dl', 'ui-explain');
        dl.hidden = true;
        dl.id = 'ui-explain-' + (++infoToggle.n);
        b.setAttribute('aria-controls', dl.id);
        b.addEventListener('click', function () {
            var open = dl.hidden;
            if (open) fill();
            dl.hidden = !open;
            b.setAttribute('aria-expanded', open ? 'true' : 'false');
        });
        function fill() {
            dl.textContent = '';
            var roots = typeof scope == 'function' ? scope() : [scope];
            roots.forEach(function (root) {
                if (!root) return;
                $$('[data-tip]', root).forEach(function (e) {
                    if (!visible(e) || dl.contains(e) || e.closest('.ui-info')) return;
                    var name = (e.getAttribute('aria-label') || e.textContent || '').replace(/\s+/g, ' ').trim();
                    if (!name) return;
                    dl.appendChild(el('dt', null, name.length > 48 ? name.slice(0, 46) + '…' : name));
                    dl.appendChild(el('dd', null, e.getAttribute('data-tip').replace(/ Shortcut: .*$/, '')));
                });
            });
            if (!dl.firstChild) dl.appendChild(el('dd', null, 'Nothing to explain here yet.'));
        }
        wrap.appendChild(b);
        wrap.appendChild(dl);
        after.insertAdjacentElement('afterend', wrap);
        return wrap;
    }
    infoToggle.n = 0;

    // ============================================== hats: what they are for
    // Which game hats unlock a Wardrobe hat. Read from the Wardrobe itself
    // (wardrobe/hats.js, H.need) when it loads; this copy is the fallback.
    var WARDROBE = {
        'score-1000': 1, 'night-mode': 1, 'winter-bash': 1, 'door-keeper': 1, 'caught-red-hoofed': 1,
        'defender-of-the-unicorn': 1, 'daily-3': 1, 'touch-100': 1, 'race-win': 1, 'chaos-300': 1,
        'thrifty-hopper': 1, 'tm-2022': 1, 'score-2000': 1, 'tm-retired': 1, 'door-found': 1,
        'door-grand-slam': 1, 'cheat-all-codes': 1, 'hat-not-found': 1
    };
    var wardrobeLoaded = false;
    function loadWardrobeList() {
        if (wardrobeLoaded) return;
        wardrobeLoaded = true;
        if (window.HatWardrobe) return useWardrobe();
        var s = doc.createElement('script');
        s.src = '../wardrobe/hats.js';
        s.onload = useWardrobe;
        s.onerror = function () { };
        doc.head.appendChild(s);
    }
    function useWardrobe() {
        try {
            var list = window.HatWardrobe && window.HatWardrobe.HATS;
            if (!Array.isArray(list)) return;
            var map = {};
            list.forEach(function (h) { if (h && h.need) map[h.need] = h.n || 1; });
            if (Object.keys(map).length) { WARDROBE = map; decorateHats(); }
        } catch (e) { }
    }

    function earnedMap() {
        try { return HatDash.hats ? HatDash.hats.earned() : {}; } catch (e) { return {}; }
    }
    function hatById(id) {
        var list = HatDash.hats ? HatDash.hats.list : [];
        for (var i = 0; i < list.length; i++) if (list[i].id == id) return list[i];
        return null;
    }

    function decorateHats() {
        var panel = $('#hats-panel'), grid = $('#hats');
        if (!panel || !grid) return;
        if (!$('.ui-hats-about', panel)) {
            var p = el('p', 'ui-hats-about small');
            p.appendChild(doc.createTextNode('Winter Bash gave out hats for doing things on the sites; here you earn them by playing, ' +
                'and many are secret. Earned hats can go on your profile picture in '));
            var a = el('a', null, 'the Wardrobe');
            a.href = '../wardrobe/';
            p.appendChild(a);
            p.appendChild(doc.createTextNode(' (some of its hats unlock only here), and any hat can be shared as a picture.'));
            var h2 = $('h2', panel);
            if (h2) h2.insertAdjacentElement('afterend', p); else panel.insertBefore(p, panel.firstChild);
        }
        var map = earnedMap();
        $$('.hat[data-hat]', grid).forEach(function (card) {
            var id = card.getAttribute('data-hat');
            if (!map[id] || $('.ui-hat-acts', card)) return;
            var acts = el('div', 'ui-hat-acts');
            if (WARDROBE[id]) {
                var w = el('a', 'ui-hat-wear', 'Wear it in the Wardrobe');
                w.href = '../wardrobe/';
                w.setAttribute('data-tip', 'Earning this hat unlocked ' + (typeof WARDROBE[id] == 'string' ? WARDROBE[id] : 'a hat') +
                    ' in the Wardrobe, to put on your profile picture.');
                acts.appendChild(w);
            }
            if (HatDash.share && HatDash.share.open) {
                var hat = hatById(id);
                var s = button('ui-hat-share', 'Share');
                s.setAttribute('aria-label', 'Share ' + (hat ? hat.name : 'this hat'));
                s.setAttribute('aria-haspopup', 'dialog');
                s.setAttribute('data-tip', 'Makes a picture card of this hat, to post or save.');
                s.addEventListener('click', function () { HatDash.share.open('hat:' + id); });
                acts.appendChild(s);
            }
            if (acts.firstChild) card.appendChild(acts);
        });
        applyTipsSoon();
    }
    function watchHats() {
        var grid = $('#hats');
        if (!grid || !window.MutationObserver) return;
        new MutationObserver(function (recs) {
            // only our own additions? nothing to do
            if (recs.every(function (r) { return r.target !== grid; })) return;
            decorateHats();
        }).observe(grid, { childList: true });
        decorateHats();
    }

    // ---- the one-time popout about hats: once ever, after a run from the third on
    // (the first game-over is quiet), and never beside a tip (js/hatdash.js asks due())
    var hatPop = null, hatPopFrom = null;
    var HAT_INTRO_FROM = 3; // runs played
    function introState() {
        var s = load('hatIntro', null);
        return s && typeof s == 'object' ? s : { shown: 0, done: false };
    }
    function hatIntroDue() {
        var st = introState(), games = HatDash.stats && HatDash.stats.games || 0;
        return !st.done && !st.shown && !HatDash.tainted && games >= HAT_INTRO_FROM && Object.keys(earnedMap()).length > 0;
    }
    function latestHat() {
        var map = earnedMap(), best = null;
        Object.keys(map).forEach(function (id) { if (hatById(id) && (!best || map[id] > map[best])) best = id; });
        return best ? hatById(best) : null;
    }
    /** every hat earned since the last run began (a run can earn several), newest last */
    function runHats() {
        var map = earnedMap(), r = runner(), since = r && r.startedAt || 0;
        return Object.keys(map).filter(function (id) { return hatById(id) && map[id] >= since; })
            .sort(function (a, b) { return map[a] - map[b]; }).map(hatById);
    }
    function showHatIntro(force) {
        var st = introState();
        if (!force && (st.done || midRun())) return false;
        var hat = latestHat();
        if (!hat) return false;
        var hats = runHats();
        if (!hats.length) hats = [hat];
        closeHatIntro({});
        st.shown = (st.shown || 0) + 1;
        st.done = true; // shown once is enough, read or not
        save('hatIntro', st);

        hatPop = el('section', 'ui-pop');
        hatPop.id = 'ui-hatpop';
        hatPop.setAttribute('role', 'dialog');
        hatPop.setAttribute('aria-modal', 'false');
        hatPop.setAttribute('aria-labelledby', 'ui-hatpop-title');
        hatPop.tabIndex = -1;
        var head = el('div', 'ui-pop-head');
        var icon = el('span', 'ui-pop-icon', hat.icon || '🎩');
        icon.setAttribute('aria-hidden', 'true');
        head.appendChild(icon);
        var h = el('h2', null, hats.length > 1 ? 'You earned ' + hats.length + ' hats: ' +
            hats.map(function (x) { return (x.icon ? x.icon + ' ' : '') + x.name; }).join(', ') : 'You earned a hat: ' + hat.name);
        h.id = 'ui-hatpop-title';
        head.appendChild(h);
        var x = button('ui-dialog-close', '✕');
        x.setAttribute('aria-label', 'Close');
        x.addEventListener('click', function () { closeHatIntro({ done: true, refocus: true }); });
        head.appendChild(x);
        hatPop.appendChild(head);
        hatPop.appendChild(el('p', null, 'Hats are a Winter Bash tradition: every December, Stack Exchange gave them out for ' +
            'doing things on the sites. Here you earn them by playing, and many of them are secret.'));
        var ul = el('ul', 'ui-pop-list');
        ul.appendChild(el('li', null, 'All of yours, and the ones still to win, are in the Hats panel below the game.'));
        ul.appendChild(el('li', null, 'Wear them on your profile picture in the Wardrobe. Some Wardrobe hats, Defender of ' +
            'the Unicorn among them, unlock only by earning hats here.'));
        var li = el('li');
        li.appendChild(doc.createTextNode('Share a hat, or your whole trophy case, as a picture'));
        if (HatDash.share && HatDash.share.open) {
            li.appendChild(doc.createTextNode(': '));
            var sh = button('ui-linkbtn', 'share ' + hat.name);
            sh.setAttribute('aria-haspopup', 'dialog');
            sh.addEventListener('click', function () { closeHatIntro({ done: true }); HatDash.share.open('hat:' + hat.id); });
            li.appendChild(sh);
        }
        li.appendChild(doc.createTextNode('.'));
        ul.appendChild(li);
        hatPop.appendChild(ul);
        var acts = el('div', 'ui-pop-actions');
        var see = button('btn btn-primary', 'See my hats');
        see.addEventListener('click', function () { closeHatIntro({ done: true }); if (isFull()) fsApi.exit(); goToHats(); });
        var wr = el('a', 'btn', 'Open the Wardrobe');
        wr.href = '../wardrobe/';
        wr.addEventListener('click', function () { st.done = true; save('hatIntro', st); });
        var ok = button('btn', 'Got it');
        ok.addEventListener('click', function () { closeHatIntro({ done: true, refocus: true }); });
        acts.appendChild(see);
        acts.appendChild(wr);
        acts.appendChild(ok);
        hatPop.appendChild(acts);
        hatPop.addEventListener('keydown', function (e) {
            if (e.key == 'Escape' || e.keyCode == 27) { e.preventDefault(); closeHatIntro({ done: true, refocus: true }); }
        });
        // beside the page, under the result card, so the card (score, buttons) stays readable;
        // in full screen (no card there) it floats over the game as before
        var card = $('#result');
        if (!isFull() && card && !card.hidden) {
            hatPop.classList.add('ui-pop-inline');
            card.insertAdjacentElement('afterend', hatPop);
        } else {
            fsHost().appendChild(hatPop);
        }
        hatPopFrom = doc.activeElement;
        try { hatPop.focus({ preventScroll: true }); } catch (e) { hatPop.focus(); }
        return true;
    }
    /** how: { done: never show it again, refocus: put focus back where it was } */
    function closeHatIntro(how) {
        how = how || {};
        if (!hatPop) return;
        var had = hatPop.contains(doc.activeElement);
        hatPop.remove();
        hatPop = null;
        if (how.done) {
            var st = introState();
            st.done = true;
            save('hatIntro', st);
        }
        if (had && how.refocus) {
            var back = hatPopFrom && hatPopFrom.isConnected && hatPopFrom !== doc.body ? hatPopFrom : null;
            if (back) { try { back.focus({ preventScroll: true }); } catch (e) { } }
            else if (doc.activeElement && doc.activeElement.blur) doc.activeElement.blur();
        }
        hatPopFrom = null;
    }

    // ---- every run that earns a hat says so on the result card, with the way
    // to the Wardrobe (the popout above is once ever; this is every time)
    function paintRunHats() {
        var card = $('#result'), line = $('#result-hats');
        if (!card) return;
        var hats = runHats();
        if (!hats.length) { if (line) line.hidden = true; return; }
        if (!line) {
            line = el('p', 'small result-hats');
            line.id = 'result-hats';
            var after = $('#result-goal') || $('#result-verdict');
            if (after) after.insertAdjacentElement('afterend', line); else card.appendChild(line);
        }
        line.textContent = '';
        if (hats.length > 3) {
            // many at once: one line, the count and the icons (the names are a hover away, and in the Hats panel)
            line.appendChild(doc.createTextNode(hats.length + ' new hats: '));
            hats.forEach(function (x) {
                var s = el('span', 'result-hat-icon', x.icon || '🎩');
                s.title = x.name;
                s.setAttribute('role', 'img');
                s.setAttribute('aria-label', x.name);
                line.appendChild(s);
                line.appendChild(doc.createTextNode(' '));
            });
        } else {
            line.appendChild(doc.createTextNode((hats.length > 1 ? 'New hats: ' : 'New hat: ') +
                hats.map(function (x) { return (x.icon ? x.icon + ' ' : '') + x.name; }).join(', ') + '. '));
        }
        var see = button('ui-linkbtn', 'See your hats');
        see.addEventListener('click', function () { if (isFull()) fsApi.exit(); goToHats(); });
        line.appendChild(see);
        line.appendChild(doc.createTextNode(hats.length > 1 ? ' or wear them in ' : ' or wear it in '));
        var wr = el('a', null, 'the Wardrobe');
        wr.href = '../wardrobe/';
        line.appendChild(wr);
        line.appendChild(doc.createTextNode('.'));
        line.hidden = false;
    }

    // ================================================================ wiring
    Runner.on('gameOver', function () {
        // hatdash.js fills the result card in its own handler: look after it
        setTimeout(function () {
            paintFsBar();
            paintRunHats();
            var tip = $('#result-tip');
            if (hatIntroDue() && !(tip && !tip.hidden)) {
                setTimeout(function () { if (!midRun()) showHatIntro(false); }, 400);
            }
        }, 0);
    });
    Runner.on('beginRun', function () {
        if (hatPop) closeHatIntro({});
        hideTip();
        setTimeout(paintFsBar, 0);
    });

    function markupExtras() {
        // aria-keyshortcuts on what the letters press
        [['#btn-copy', 'C'], ['#btn-race', 'G'], ['#btn-share', 'S'], ['#btn-mute', 'M']].forEach(function (p) {
            var b = $(p[0]);
            if (b) b.setAttribute('aria-keyshortcuts', p[1]);
        });
        // touch: the explanations, under the buttons
        if (!$('.ui-info')) {
            var acts = $('#result .actions');
            if (acts) infoToggle(acts, $('#result'), 'ⓘ What do these buttons do?');
            var bar = $('#choices') || $('.bar');
            if (bar) infoToggle(bar, function () { return [bar]; }, 'ⓘ What are these choices?');
        }
    }

    /**
     * The header's Menu button (a narrow screen: CSS shows it and folds the links behind it).
     * Without script it stays hidden and the links simply show.
     */
    function siteMenu() {
        var btn = $('header.site .nav-toggle'), nav = $('#site-nav');
        if (!btn || !nav || btn.dataset.ready) return;
        btn.dataset.ready = '1';
        btn.hidden = false;
        doc.body.classList.add('nav-folds');
        function set(open) {
            btn.setAttribute('aria-expanded', open ? 'true' : 'false');
            doc.body.classList.toggle('nav-open', open);
        }
        btn.addEventListener('click', function (e) {
            set(btn.getAttribute('aria-expanded') != 'true');
            blurIfPointer(btn, e); // Space must start the game, not press this again
        });
        // a link followed, Esc, or a press elsewhere closes it
        nav.addEventListener('click', function () { set(false); });
        doc.addEventListener('keydown', function (e) {
            if (e.key == 'Escape' && btn.getAttribute('aria-expanded') == 'true') { set(false); btn.focus(); }
        });
        doc.addEventListener('pointerdown', function (e) {
            if (btn.getAttribute('aria-expanded') == 'true' && !e.target.closest('header.site')) set(false);
        });
    }

    /**
     * Quests, twist, secrets and the choices fold behind one button, on any screen (CSS does the
     * folding, on body.opts-folds). The button says what is being played, copied from #mode-label.
     */
    function optionsFold() {
        var btn = $('#btn-options'), fold = $('#options-fold'), label = $('#mode-label'), mine = $('#options-mode');
        if (!btn || !fold || btn.dataset.ready) return;
        btn.dataset.ready = '1';
        btn.hidden = false;
        doc.body.classList.add('opts-folds');
        function copy() { if (label && mine) mine.textContent = label.textContent; }
        copy();
        if (label && window.MutationObserver) new MutationObserver(copy).observe(label, { childList: true, characterData: true, subtree: true });
        btn.addEventListener('click', function (e) {
            var open = btn.getAttribute('aria-expanded') != 'true';
            btn.setAttribute('aria-expanded', open ? 'true' : 'false');
            doc.body.classList.toggle('opts-open', open);
            blurIfPointer(btn, e);
        });
    }

    /**
     * A touch screen: a Full screen button right under the game (the one in the View row is folded
     * away on a phone). On a phone, full screen also turns the game sideways (turnSideways), which
     * is what makes it big. Hidden where the browser has no full screen (an iPhone).
     */
    function phoneFullButton() {
        var ctl = $('.controls');
        if (!ctl || $('#btn-full-phone') || !fsApi.enabled()) return;
        var b = button('ui-full-phone', 'Full screen');
        b.id = 'btn-full-phone';
        b.setAttribute('data-tip', 'Fills the screen with the game. On a phone it also turns it sideways.');
        b.addEventListener('click', function (e) { setSize('full'); blurIfPointer(b, e); });
        ctl.insertBefore(b, ctl.firstChild);
        doc.body.classList.add('has-full-btn'); // (the pad need not also say "turn sideways": css/play.css)
    }
    /** a phone in full screen: hold the screen sideways (Android; elsewhere this quietly does nothing) */
    function turnSideways(on) {
        try {
            var o = window.screen && screen.orientation;
            if (!o || !doc.body.classList.contains('touch')) return;
            if (!on) { if (o.unlock) o.unlock(); return; }
            if (Math.min(screen.width, screen.height) >= 600 || !o.lock) return; // a tablet is big enough as it is
            var p = o.lock('landscape');
            if (p && p.catch) p.catch(function () { });
        } catch (e) { }
    }

    /**
     * The big panels under the game (Through the years, Treats, Secret doors, Hats) start closed:
     * a heading you open, so the page is the game and not a wall of settings. A link or button
     * that goes to one (Pick a year, See your hats, #hats-panel in the address) opens it.
     */
    function openPanel(panel, open) {
        if (!panel || !panel.classList.contains('panel-folds')) return;
        open = open !== false;
        panel.classList.toggle('panel-open', open);
        var t = $('h2 > .panel-toggle', panel);
        if (t) t.setAttribute('aria-expanded', open ? 'true' : 'false');
    }
    function foldPanels() {
        $$('#extra-panels > section.panel[data-background], #hats-panel').forEach(function (panel) {
            var h = $('h2', panel);
            if (!h || panel.classList.contains('panel-folds')) return;
            var t = button('panel-toggle', '');
            while (h.firstChild) t.appendChild(h.firstChild); // the heading's own words become the button
            t.setAttribute('aria-expanded', 'false');
            h.appendChild(t);
            panel.classList.add('panel-folds');
            t.addEventListener('click', function (e) {
                openPanel(panel, !panel.classList.contains('panel-open'));
                blurIfPointer(t, e);
            });
        });
        openFromHash();
    }
    function panelOf(id) {
        var n = id && doc.getElementById(id);
        return n && n.closest ? n.closest('.panel-folds') : null;
    }
    function openFromHash() { try { openPanel(panelOf(decodeURIComponent(location.hash.slice(1)))); } catch (e) { } }
    window.addEventListener('hashchange', openFromHash);
    doc.addEventListener('click', function (e) {
        var a = e.target && e.target.closest && e.target.closest('a[href^="#"]');
        if (a) openPanel(panelOf(a.getAttribute('href').slice(1)));
    }, true);
    if (window.MutationObserver) {
        // mods add their panels as they load
        var ep = doc.getElementById('extra-panels');
        if (ep) new MutationObserver(function () { foldPanels(); }).observe(ep, { childList: true });
    }

    /**
     * On a phone the result card appears where the thumb was a moment ago (the jump pad's place).
     * For the first half second it ignores presses, so a late jump does not restart the game or
     * follow a link. Keys are not affected (the engine has its own game-over pause for Space).
     */
    /**
     * On a phone the card ends after the buttons, the leaderboard step and any tip: the run's
     * details, its quests, the help for the buttons and the proof line wait behind one button
     * (css/play.css hides them at phone widths until the card has .result-more-open).
     */
    function moreAboutRun(card, open) {
        var b = $('#btn-result-more');
        if (!b) {
            var p = el('p', 'result-more-line');
            b = button('link-btn result-more-btn', '');
            b.id = 'btn-result-more';
            b.setAttribute('aria-expanded', 'false');
            b.addEventListener('click', function () { moreAboutRun(card, !card.classList.contains('result-more-open')); });
            p.appendChild(b);
            card.appendChild(p);
        }
        card.classList.toggle('result-more-open', !!open);
        b.setAttribute('aria-expanded', open ? 'true' : 'false');
        b.textContent = open ? 'Less about this run' : 'More about this run';
    }
    function guardCard() {
        var card = $('#result');
        if (!card || !window.MutationObserver || card.dataset.guard) return;
        card.dataset.guard = '1';
        var was = card.hidden, timer = 0;
        new MutationObserver(function () {
            if (card.hidden == was) return;
            was = card.hidden;
            clearTimeout(timer);
            card.classList.toggle('result-fresh', !was);
            if (!was) moreAboutRun(card, false); // each new card starts short
            // a phone on its side has no room for the game and the card: the card comes into view
            if (!was && !isFull() && phoneSideways()) { try { card.scrollIntoView({ block: 'start' }); } catch (e) { } }
            if (!was) timer = setTimeout(function () { card.classList.remove('result-fresh'); }, 500);
        }).observe(card, { attributes: true, attributeFilter: ['hidden'] });
    }

    // while a run is on, the page knows (css/play.css: on an upright phone the jump pad takes the
    // rest of the screen, so the whole lower half is the button). A class only: the game is not touched.
    function markRunning() {
        if (!window.Runner || !Runner.on) return;
        var sync = function () { setTimeout(function () { doc.body.classList.toggle('hd-running', midRun()); }, 0); };
        ['beginRun', 'crash', 'gameOver'].forEach(function (e) { Runner.on(e, sync); });
        // the first run opens with a short run-in before beginRun: the press that starts it counts
        ['touchstart', 'keydown', 'mousedown'].forEach(function (t) { doc.addEventListener(t, sync, true); });
    }

    function init() {
        markRunning();
        guardCard();
        foldPanels();
        siteMenu();
        optionsFold();
        phoneFullButton();
        buildSizeControl();
        markupExtras();
        applySize();
        watchTips();
        applyTips();
        watchHats();
    }
    if (doc.readyState == 'loading') doc.addEventListener('DOMContentLoaded', init); else init();
    Runner.on('ready', function () {
        // the canvas exists now: size it, and pick up what boot() rendered
        applySize();
        markupExtras();
        applyTipsSoon();
        decorateHats();
        setTimeout(loadWardrobeList, 1500);
        foldPanels();
    });

    HatDash.ui = {
        size: {
            get: function () { return isFull() ? 'full' : size.want; },
            set: setSize,
            preview: function (on) { fakeFull = !!on; doc.body.classList.toggle('hd-full-preview', fakeFull); onFullChange(); },
            width: function () { var v = doc.documentElement.style.getPropertyValue('--hd-w'); return v ? parseFloat(v) : 600; }
        },
        keys: { open: openKeys, close: closeKeys, list: SHORTCUTS },
        tips: { apply: applyTips, show: showTip, hide: hideTip },
        hatIntro: { show: showHatIntro, close: closeHatIntro, due: hatIntroDue },
        pause: pauseRun, resume: resumeRun, restart: restartRun,
        openPanel: openPanel
    };
})();
