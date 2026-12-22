/*
 * Hat Dash - Google Analytics, only with the visitor's say-so.
 *
 * Every page loads this one file (no inline script). Until a visitor presses
 * "Allow" on the banner it loads nothing from Google and sends nothing: no
 * script, no cookie, no ping. "No thanks", or a browser that sends Global
 * Privacy Control, keeps it that way. The choice is kept in localStorage
 * ('hatdash.analytics': "yes" or "no") and can be changed on privacy/.
 *
 * It runs only at hat-dash.com: on localhost, the password-protected preview
 * or any other copy it does nothing at all (no banner either), so test
 * traffic never reaches the numbers. To try it somewhere else, open any page
 * with ?analytics=debug (lasts for the tab; ?analytics=off ends it): the
 * banner appears and, if allowed, events go to GA4's DebugView.
 *
 * What is sent (privacy/ says the same in plain words): page views, with
 * the address cut down to the page and its mode (no replay codes, seeds,
 * races or anything else from the query or the #), and these events:
 *   run_start, run_end   { mode, mods, counts }   (no score, no replay)
 *   ranked_submit        { route }                (the button, not the name)
 *   share_open, share    { where, method }        (which button, never a link)
 *   wardrobe_save        { format }
 * Google signals and ad personalisation are off.
 *
 * It never touches the game: it only listens (Runner.on handlers that read
 * HatDash.mode and return nothing, and click listeners that read which button
 * was pressed). The simulation, its random numbers and its timing are
 * untouched, and every call is wrapped so an error here cannot reach the game.
 *
 * The page's Content-Security-Policy must allow, besides 'self':
 *   script-src  https://*.googletagmanager.com
 *   img-src     https://*.google-analytics.com https://*.googletagmanager.com
 *   connect-src https://*.google-analytics.com https://*.analytics.google.com https://*.googletagmanager.com
 * (Google's list for GA4: developers.google.com/tag-platform/security/guides/csp)
 */
(function () {
    'use strict';

    // The GA4 measurement ID (Admin -> Data streams). Not a secret. While it
    // is the placeholder this file does nothing anywhere.
    var ID = 'G-HMTS41VJG7';
    var HOSTS = ['hat-dash.com', 'www.hat-dash.com'];
    var KEY = 'hatdash.analytics';
    var DEBUG_KEY = 'hatdash.analytics-debug';

    var doc = document, win = window;
    var me = doc.currentScript && doc.currentScript.src;
    var debug = false;
    try {
        if (/[?&]analytics=debug(&|$)/.test(location.search)) sessionStorage.setItem(DEBUG_KEY, '1');
        if (/[?&]analytics=off(&|$)/.test(location.search)) sessionStorage.removeItem(DEBUG_KEY);
        debug = sessionStorage.getItem(DEBUG_KEY) == '1';
    } catch (e) { }
    var configured = /^G-[A-Z0-9]{4,}$/.test(ID) && ID != 'G-XXXXXXXXXX';
    var live = configured && (HOSTS.indexOf(location.hostname) >= 0 || debug);
    var loaded = false;

    function stored() {
        try { var v = JSON.parse(localStorage.getItem(KEY)); return v == 'yes' || v == 'no' ? v : null; } catch (e) { return null; }
    }
    function gpc() { try { return navigator.globalPrivacyControl === true; } catch (e) { return false; } }
    /** 'yes' | 'no' | null (not asked yet) */
    function choice() { return stored() || (gpc() ? 'no' : null); }
    function rel(path) { try { return new URL(path, me || location.href).href; } catch (e) { return path; } }

    // ------------------------------------------------------------ addresses
    /** the page and its mode only: never a replay, race, seed or # */
    function cleanUrl(href) {
        try {
            var u = new URL(href), q = [];
            ['daily', 'classic', 'plain'].forEach(function (k) { if (u.searchParams.has(k)) q.push(k); });
            var mods = u.searchParams.get('mods');
            if (mods && /^[a-z0-9,-]{1,120}$/.test(mods)) q.push('mods=' + mods);
            return u.origin + u.pathname + (q.length ? '?' + q.join('&') : '');
        } catch (e) { return location.origin + location.pathname; }
    }
    function cleanReferrer() {
        try {
            if (!doc.referrer) return '';
            var u = new URL(doc.referrer);
            return u.origin == location.origin ? cleanUrl(doc.referrer) : u.origin + '/';
        } catch (e) { return ''; }
    }

    // ------------------------------------------------------------ Google
    function load() {
        if (loaded || !live || choice() != 'yes') return;
        loaded = true;
        win['ga-disable-' + ID] = false;
        win.dataLayer = win.dataLayer || [];
        // gtag must push the arguments object itself, as Google's snippet does
        win.gtag = function () { win.dataLayer.push(arguments); };
        win.gtag('consent', 'default', {
            analytics_storage: 'granted', ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied'
        });
        var cfg = {
            page_location: cleanUrl(location.href),
            allow_google_signals: false,
            allow_ad_personalization_signals: false,
            send_page_view: false
        };
        var ref = cleanReferrer();
        if (ref) cfg.page_referrer = ref;
        // 'set', before 'js', not only 'config'. Tried on 17 Dec 2026: the
        // Google tag sent a page view of its own, with the full address
        // (query and all), whatever 'config' said; only a global
        // send_page_view: false stops it. So that page view is off and the
        // one below, with the cut-down address, is the only one.
        win.gtag('set', cfg);
        win.gtag('js', new Date());
        win.gtag('config', ID, cfg);
        win.gtag('event', 'page_view', debug ? { debug_mode: true } : {});
        var s = doc.createElement('script');
        s.async = true;
        s.src = 'https://www.googletagmanager.com/gtag/js?id=' + encodeURIComponent(ID);
        doc.head.appendChild(s);
    }

    /** stop sending at once and remove Google's cookies from this site */
    function stop() {
        win['ga-disable-' + ID] = true;
        if (win.gtag) { try { win.gtag('consent', 'update', { analytics_storage: 'denied' }); } catch (e) { } }
        try {
            var host = location.hostname, parts = host.split('.'), domains = [''];
            for (var i = 0; i < parts.length - 1; i++) domains.push('; domain=.' + parts.slice(i).join('.'));
            doc.cookie.split(';').forEach(function (c) {
                var name = c.split('=')[0].trim();
                if (!/^_ga(_|$)/.test(name)) return;
                domains.forEach(function (d) { doc.cookie = name + '=; Max-Age=0; path=/' + d; });
            });
        } catch (e) { }
    }

    function set(yes) {
        try { localStorage.setItem(KEY, JSON.stringify(yes ? 'yes' : 'no')); } catch (e) { }
        if (yes) { load(); if (loaded) win['ga-disable-' + ID] = false; } else stop();
        closeBanner();
        paintChoice();
    }

    /** send one event; nothing at all unless the visitor said yes */
    function event(name, params) {
        if (!loaded || choice() != 'yes' || !win.gtag) return;
        var p = {};
        for (var k in params || {}) p[k] = params[k];
        // any value, even false, turns DebugView on: only set it when wanted
        if (debug) p.debug_mode = true;
        try { win.gtag('event', name, p); } catch (e) { }
    }

    // ------------------------------------------------------------ the banner
    var banner = null;
    function closeBanner() {
        if (banner && banner.parentNode) banner.parentNode.removeChild(banner);
        banner = null;
        doc.documentElement.classList.remove('hd-consent-on');
    }
    function el(tag, cls, text) {
        var e = doc.createElement(tag);
        if (cls) e.className = cls;
        if (text) e.textContent = text;
        return e;
    }
    function styles() {
        if (doc.getElementById('hd-consent-css')) return;
        var l = el('link');
        l.id = 'hd-consent-css';
        l.rel = 'stylesheet';
        l.href = rel('analytics.css');
        doc.head.appendChild(l);
    }
    function showBanner() {
        if (banner || !doc.body) return;
        styles();
        banner = el('div', 'hd-consent');
        banner.setAttribute('role', 'region');
        banner.setAttribute('aria-label', 'Cookies');
        // the question itself says what is asked (cookies, Google, counting visits); a phone shows it and the
        // link, and the detail is one tap away (analytics.css)
        var p = el('p', null, 'May Hat Dash set Google Analytics cookies to count visits? ');
        p.appendChild(el('span', 'hd-consent-detail', 'It tells Google which pages you open and which modes you play. Never your name, scores or pictures. '));
        var more = el('a', null, 'Privacy and cookies');
        more.href = rel('../privacy/');
        p.appendChild(more);
        banner.appendChild(p);
        var row = el('div', 'hd-consent-row');
        var yes = el('button', 'btn btn-primary', 'Allow');
        var no = el('button', 'btn', 'No thanks');
        yes.type = no.type = 'button';
        yes.onclick = function () { set(true); };
        no.onclick = function () { set(false); };
        row.appendChild(yes);
        row.appendChild(no);
        banner.appendChild(row);
        // keys pressed on the banner are not for the game (Space would jump)
        ['keydown', 'keyup', 'keypress'].forEach(function (t) {
            banner.addEventListener(t, function (e) { e.stopPropagation(); });
        });
        doc.body.appendChild(banner);
        doc.documentElement.classList.add('hd-consent-on'); // the page keeps clear of it (analytics.css)
    }

    // privacy/: <div data-analytics-choice> shows the choice and the buttons to change it
    function paintChoice() {
        var box = doc.querySelector('[data-analytics-choice]');
        if (!box) return;
        box.textContent = '';
        var c = choice(), p = el('p');
        if (!configured) p.textContent = 'Google Analytics is not switched on yet, so nothing is sent and there is nothing to choose.';
        else if (!live) p.textContent = 'This copy of the site (' + location.host + ') never loads Google Analytics, so nothing is sent from here.';
        else if (c == 'yes') p.textContent = 'You allowed Google Analytics on this browser.';
        else if (c == 'no' && !stored()) p.textContent = 'Your browser sends Global Privacy Control, so Google Analytics stays off unless you allow it here.';
        else if (c == 'no') p.textContent = 'You said no to Google Analytics on this browser: nothing is sent.';
        else p.textContent = 'You have not chosen yet, so nothing is sent.';
        box.appendChild(p);
        if (!live) return;
        var row = el('div', 'hd-consent-row');
        var yes = el('button', 'btn' + (c == 'yes' ? '' : ' btn-primary'), c == 'yes' ? 'Allowed' : 'Allow');
        var no = el('button', 'btn', c == 'no' ? 'Off' : (c == 'yes' ? 'Switch it off' : 'No thanks'));
        yes.type = no.type = 'button';
        yes.disabled = c == 'yes';
        no.disabled = c == 'no' && !!stored();
        yes.onclick = function () { set(true); };
        no.onclick = function () { set(false); };
        row.appendChild(yes);
        row.appendChild(no);
        box.appendChild(row);
    }

    // ------------------------------------------------------------ what is counted
    function where() { return /\/wardrobe\//.test(location.pathname) ? 'wardrobe' : 'game'; }
    function runInfo() {
        var H = win.HatDash || {}, m = H.mode || {};
        var mods = typeof H.gameplayMods == 'function' ? H.gameplayMods().join('+') : '';
        return {
            mode: String(m.type || 'random'),
            mods: (mods || 'classic').slice(0, 100),
            counts: typeof H.runCounts == 'function' && H.runCounts() ? 'yes' : 'no'
        };
    }
    function botRunning() { return !!(win.HatDash && win.HatDash.botRunning); }
    function gameHooks() {
        var R = win.Runner;
        if (!R || typeof R.on != 'function') return;
        // read-only listeners: they return nothing (a false would veto), and errors stay here
        R.on('beginRun', function () { try { if (!botRunning()) event('run_start', runInfo()); } catch (e) { } });
        R.on('gameOver', function () { try { if (!botRunning()) event('run_end', runInfo()); } catch (e) { } });
    }
    var NETS = [
        [/whatsapp/, 'whatsapp'], [/(^|\.)t\.me$|telegram/, 'telegram'], [/linkedin/, 'linkedin'],
        [/facebook/, 'facebook'], [/(^|\.)x\.com$|twitter/, 'x'], [/bsky/, 'bluesky'], [/reddit/, 'reddit']
    ];
    function netOf(a) {
        try {
            if (/^mailto:/i.test(a.getAttribute('href') || '')) return 'email';
            var h = new URL(a.href).hostname;
            for (var i = 0; i < NETS.length; i++) if (NETS[i][0].test(h)) return NETS[i][1];
        } catch (e) { }
        return 'other';
    }
    function shareMethod(t) {
        var a = t.closest('.share-net-links a');
        if (a) return netOf(a);
        var s = (t.textContent || '').toLowerCase();
        if (/^share/.test(s)) return 'sheet';
        if (/save/.test(s)) return 'save_image';
        if (/copy image/.test(s)) return 'copy_image';
        if (/copy/.test(s)) return 'copy_link';
        return null;
    }
    function onClick(e) {
        try {
            if (!loaded) return;
            var t = e.target && e.target.closest ? e.target.closest('button, a') : null;
            if (!t || t.disabled || t.getAttribute('aria-disabled') == 'true') return;
            var id = t.id || '';
            if (t.closest('#share-dialog')) {
                var m = shareMethod(t);
                if (m) event('share', { where: 'game', method: m });
                return;
            }
            if (where() == 'wardrobe') {
                if (id == 'btn-save' || id == 'btn-quicksave') event('wardrobe_save', { format: 'png' });
                else if (id == 'btn-svg') event('wardrobe_save', { format: 'svg' });
                else if (id == 'btn-hatsvg') event('wardrobe_save', { format: 'hat_svg' });
                else if (id == 'btn-share') event('share', { where: 'wardrobe', method: 'sheet' });
                else if (id == 'btn-copy') event('share', { where: 'wardrobe', method: 'copy_image' });
                else if (id == 'btn-link') event('share', { where: 'wardrobe', method: 'copy_link' });
                return;
            }
            if (id == 'btn-submit') {
                var H = win.HatDash || {};
                event('ranked_submit', { route: H.hosted && H.hosted.enabled ? 'server' : 'github' });
            } else if (/share/i.test(id + ' ' + t.className) || /^share/i.test((t.textContent || '').trim())) {
                event('share_open', { where: 'game' });
            }
        } catch (err) { }
    }

    win.HatDashAnalytics = { live: live, choice: choice, set: set, event: event };

    function start() {
        paintChoice();
        if (!live) return;
        if (choice() == 'yes') load();
        else if (choice() == null) showBanner();
        doc.addEventListener('click', onClick, true);
        gameHooks();
    }
    if (doc.readyState == 'loading') doc.addEventListener('DOMContentLoaded', start);
    else start();
})();
