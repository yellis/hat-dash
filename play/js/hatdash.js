/*
 * Hat Dash - the page around the game.
 *
 * In 2020 this file (hatdash-init.js) asked the server for an auth key when a
 * game started and posted the score when it ended. There is no server any more:
 * everything here is local, and a score travels as a replay code that anyone
 * can verify (see sim.js and tools/verify.js).
 */
(function () {
    'use strict';

    var HatDash = window.HatDash = window.HatDash || {};
    var Sim = window.HatDashSim;
    var cfg = HatDash.config = Object.assign({
        repo: 'yellis/hat-dash',
        leaderboardUrl: '../leaderboard/scores.json',
        modsIndexUrl: '../mods/index.json',
        modsBaseUrl: '../mods/',
        rickroll: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
        apiUrl: null, // set (or pass ?api=/api) to use tools/server.js instead of GitHub issues
        api: null     // the hosted leaderboard (js/hosted.js): set in js/config.js only, never from the URL
    }, HatDash.config || {});
    // hosted mode (js/hosted.js, loaded after this file) is on?
    function hosted() { return !!(HatDash.hosted && HatDash.hosted.enabled); }

    var $ = function (sel) { return document.querySelector(sel); };
    var params = new URLSearchParams(location.search);
    // only same-origin paths: a link must not be able to point the game at somebody else's server
    // ("//2130706433" passed the old pattern: a protocol-relative URL, i.e. 127.0.0.1)
    function sameOriginPath(v) {
        if (!/^\/(?!\/)[A-Za-z0-9/_-]*$/.test(v || '')) return false;
        try { return new URL(v, location.href).origin === location.origin; } catch (e) { return false; }
    }
    if (sameOriginPath(params.get('api'))) {
        cfg.apiUrl = params.get('api');
        cfg.leaderboardUrl = cfg.apiUrl + '/scores';
    }

    // ---------------------------------------------------------------- storage
    var store = HatDash.store = {
        get: function (key, fallback) {
            try {
                var v = localStorage.getItem('hatdash.' + key);
                return v == null ? fallback : JSON.parse(v);
            } catch (e) { return fallback; }
        },
        set: function (key, value) {
            try { localStorage.setItem('hatdash.' + key, JSON.stringify(value)); } catch (e) { }
        }
    };

    // ----------------------------------------------------------------- toasts
    HatDash.toast = function (text, opts) {
        var box = $('#toasts');
        if (!box) return;
        // a run that earns several hats at once would stack a tower of toasts
        // over the result card: keep the newest three
        while (box.children.length >= 3) box.removeChild(box.firstChild);
        var el = document.createElement('div');
        el.className = 'toast' + (opts && opts.kind ? ' toast-' + opts.kind : '');
        el.textContent = text;
        box.appendChild(el);
        setTimeout(function () { el.classList.add('toast-out'); }, (opts && opts.ms) || 4000);
        setTimeout(function () { el.remove(); }, ((opts && opts.ms) || 4000) + 600);
    };

    /** A titled box under the game for a mod (or anything else) to put controls in. */
    HatDash.addPanel = function (title) {
        var wrap = document.createElement('section');
        wrap.className = 'panel';
        var h = document.createElement('h2');
        h.textContent = title;
        var body = document.createElement('div');
        wrap.appendChild(h);
        wrap.appendChild(body);
        // the panels of the always-on mods go after the one for the mode you
        // picked, so the Workshop's sliders are not two screens down
        var BACKGROUND = ['Through the years', 'Treats', 'Secret doors'];
        // only the mode you picked sits right under the game; the always-on mods' panels
        // and the cheat console go under the choices (#extra-panels)
        var later = BACKGROUND.concat(['Cheat console']).indexOf(title) >= 0;
        var box = later && $('#extra-panels') || $('#mod-panels');
        if (BACKGROUND.indexOf(title) >= 0) wrap.setAttribute('data-background', '');
        box.insertBefore(wrap, BACKGROUND.indexOf(title) >= 0 ? null : box.querySelector('[data-background]'));
        paintSettingsLink();
        return body;
    };

    /**
     * A link beside the game to the first panel (the mode you picked, else the
     * start year and tour of Through the years), so its controls are never a
     * secret below the fold. In full screen js/ui.js opens the mode's panel in place.
     */
    var SETTINGS_WORDS = { 'Workshop': 'Workshop sliders', 'Through the years': 'Pick a year', 'First person': 'First person settings' };
    function paintSettingsLink() {
        var box = $('#mod-panels'), ctl = $('.controls');
        if (!box || !ctl) return;
        // the panels of a mode the player picked, in their order; then the look's start year and tour
        var first = null, order = ['Workshop', 'First person', 'Through the years'];
        Array.prototype.forEach.call(document.querySelectorAll('#mod-panels section.panel > h2, #extra-panels section.panel > h2'), function (h) {
            var i = order.indexOf(h.textContent);
            if (i >= 0 && (!first || i < order.indexOf(first.querySelector('h2').textContent))) first = h.parentNode;
        });
        var a = $('#btn-settings');
        if (!first) { if (a) a.remove(); return; }
        if (!a) {
            a = document.createElement('button');
            a.type = 'button';
            a.id = 'btn-settings';
            a.className = 'settings-link';
            ctl.appendChild(a);
        }
        var title = (first.querySelector('h2') || {}).textContent || 'Settings';
        a.textContent = (SETTINGS_WORDS[title] || title) + ' ↓';
        a.title = 'Jump to ' + title + ', just below';
        a.onclick = function () {
            // (the panel starts closed: js/ui.js foldPanels)
            try { if (HatDash.ui && HatDash.ui.openPanel) HatDash.ui.openPanel(first); } catch (e) { }
            try { first.scrollIntoView({ block: 'start', behavior: 'smooth' }); } catch (e) { first.scrollIntoView(); }
            var f = first.querySelector('div input, div select, div button, div a[href]') || first.querySelector('input, select, button, a[href]');
            if (f) setTimeout(function () { f.focus({ preventScroll: true }); }, 300);
            a.blur();
        };
    }

    // ------------------------------------------------------------------ seeds
    function hashString(s) { // FNV-1a
        var h = 2166136261;
        for (var i = 0; i < s.length; i++) {
            h ^= s.charCodeAt(i);
            h = Math.imul(h, 16777619);
        }
        return h >>> 0;
    }
    function utcDay(d) { return (d || new Date()).toISOString().slice(0, 10); }
    HatDash.dailySeed = function (day) { return hashString('hat-dash-daily-' + (day || utcDay())); };
    HatDash.utcDay = utcDay;

    // mode: random (a new course every run), daily (one course per UTC day,
    // the same for everybody), seed (a fixed course), race (somebody's replay)
    var mode = HatDash.mode = { type: 'random', seed: null, label: 'Random course' };
    var race = null;

    if (params.get('race')) {
        try {
            race = Sim.decode(params.get('race'));
            mode = HatDash.mode = { type: 'race', seed: race.seed, target: race.score, label: 'Race: beat ' + race.score };
            // A ghost that ran with a keyboard had pennants to duck under, and a
            // finger cannot duck on the ground: on a touch screen that race is
            // for fun only (no win, no loss, no hat). target null = no hat.
            var localTouch = !!(window.matchMedia && window.matchMedia('(hover: none) and (pointer: coarse)').matches);
            if (localTouch && !race.touchMode) {
                mode = HatDash.mode = { type: 'race', seed: race.seed, target: null, mismatch: true,
                    label: 'Ghost race for fun (keyboard course, ghost: ' + race.score + ')' };
            }
        } catch (e) {
            console.warn('ignoring race code: ' + e.message);
            HatDash.badRaceLink = true; // said out loud in boot()
        }
    } else if (params.has('daily')) {
        mode = HatDash.mode = { type: 'daily', seed: HatDash.dailySeed(), day: utcDay(), label: 'Daily course ' + utcDay() };
    } else if (params.get('seed')) {
        var sd = /^[0-9a-z]{1,7}$/.test(params.get('seed')) ? parseInt(params.get('seed'), 36) : hashString(params.get('seed'));
        mode = HatDash.mode = { type: 'seed', seed: sd >>> 0, label: 'Course ' + (sd >>> 0).toString(36) };
    }

    // ------------------------------------------------------------------- mods
    var wantedMods = (race ? race.mods : (params.get('mods') || '').split(',')).filter(Boolean);
    HatDash.modIndex = [];
    var defaultMods = [];

    // ------------------------------------------------------------------ rules
    // Two headline sets of rules. Arcade (mods/relaxed.js, the mod id stays
    // 'relaxed' so its replay codes and boards keep working) is the default: a
    // gentle speed, a forgiving unicorn, and every visual extra. Classic is the
    // 2020 game exactly: no mod at all, not even the default cosmetic ones,
    // unless the player switches one on. The choice is remembered ('rules').
    // An address that names a game-changing mod (or a race code, which carries
    // its own) is played as it says; only a bare one gets the remembered rules.
    var ARCADE = 'relaxed';
    var MUSEUM = 'cheat-museum'; // plays the 2020 rules, whatever the remembered ones (loadMods)
    if (params.has('classic')) store.set('rules', 'classic'); // (?plain: for this page only)
    else if (!race && wantedMods.indexOf(ARCADE) >= 0) store.set('rules', 'arcade');
    function rulesPref() {
        if (params.has('classic') || params.has('plain')) return 'classic';
        return store.get('rules', 'arcade') == 'classic' ? 'classic' : 'arcade';
    }
    // set in loadMods once the index says which mods change the game
    var classicRules = false;
    HatDash.classicRules = function () { return classicRules; };

    // ------------------------------------------------------------------- look
    // The look: "Through the years" (mods/time-machine.js, a default cosmetic
    // mod) or the 2020 original. The player's choice is kept in 'look'
    // ('years' | '2020'). Cosmetic only: it never goes into a replay code, so a
    // run scores, verifies and ranks the same in either look.
    var LOOK_MOD = 'time-machine';
    // first person draws its own world from the saddle (the scenery would only
    // show in its little inset); the museum re-enacts December 2020 in 2020's look
    var LOOK_OFF_WITH = { 'first-person': 'First person draws its own world', 'cheat-museum': 'the museum keeps 2020\'s look' };
    var lookParam = /^(2020|years)$/.test(params.get('look') || '') ? params.get('look') : null;
    if (lookParam) store.set('look', lookParam); // the Classic / Through the years links set it
    function lookBlockedBy() {
        return wantedMods.filter(function (id) { return LOOK_OFF_WITH[id]; })[0] || null;
    }
    /** Should Through the years be on when the page loads? */
    function lookWanted() {
        if (wantedMods.indexOf(LOOK_MOD) >= 0) return true; // asked for by name (?mods=time-machine, older links)
        if (lookBlockedBy()) return false;
        if (params.has('plain') && !lookParam) return false;
        return store.get('look', 'years') != '2020';
    }
    /** Is Through the years showing right now? */
    function lookOn() {
        return (HatDash.enabledMods || []).indexOf(LOOK_MOD) >= 0 &&
            !(HatDash.timeMachine && HatDash.timeMachine.active === false);
    }
    HatDash.lookOn = lookOn;

    /**
     * Switch the look, at once (it only draws, so even mid-run is safe), and
     * remember the choice. Loads the mod the first time it is switched on.
     */
    HatDash.setLook = function (on) {
        on = !!on;
        var blocked = lookBlockedBy();
        if (on && blocked) {
            HatDash.toast('This mode keeps the 2020 look: ' + LOOK_OFF_WITH[blocked] + '.');
            paintLook();
            return;
        }
        store.set('look', on ? 'years' : '2020');
        // the address follows, so a reload (or a copied link) keeps it
        try {
            var p = new URLSearchParams(location.search);
            p['delete']('look');
            var ids = (p.get('mods') || '').split(',').filter(function (id) { return id && id != LOOK_MOD; });
            if (ids.length) p.set('mods', ids.join(',')); else p['delete']('mods');
            var q = p.toString().replace(/=(&|$)/g, '$1').replace(/%2C/g, ',');
            history.replaceState(history.state, '', location.pathname + (q ? '?' + q : '') + location.hash);
        } catch (e) { }
        wantedMods = wantedMods.filter(function (id) { return id != LOOK_MOD; });
        function done() { paintLook(); renderModes(); renderModPicker(); }
        if (on && (HatDash.enabledMods || []).indexOf(LOOK_MOD) < 0) {
            loadScript(cfg.modsBaseUrl + LOOK_MOD + '.js').then(function () {
                HatDash.enableMod(LOOK_MOD);
                if (HatDash.timeMachine && HatDash.timeMachine.setActive) HatDash.timeMachine.setActive(true);
                done();
            }).catch(function () {
                HatDash.toast('Could not load Through the years. Still in the 2020 look.', { kind: 'bad' });
                done();
            });
            return;
        }
        if (HatDash.timeMachine && HatDash.timeMachine.setActive) HatDash.timeMachine.setActive(on);
        done();
    };

    function paintLook() {
        var b = $('#btn-look');
        if (!b) return;
        var on = lookOn(), blocked = on ? null : lookBlockedBy();
        b.textContent = '';
        b.appendChild(document.createTextNode('Look: '));
        var v = document.createElement('strong');
        v.textContent = on ? 'Through the years' : '2020 original';
        b.appendChild(v);
        b.setAttribute('aria-pressed', on ? 'true' : 'false');
        b.classList.toggle('look-on', on);
        b.classList.toggle('look-blocked', !!blocked);
        b.title = blocked ? 'This mode keeps the 2020 look: ' + LOOK_OFF_WITH[blocked] :
            on ? 'Showing every Winter Bash year in turn. Press for the plain 2020 look (only the drawing: treats, doors and the rest stay; Classic under Rules is the 2020 game without them).' :
                'Showing the plain 2020 look. Press for Through the years. Only the drawing changes: Classic under Rules is the 2020 game without the extras.';
    }

    /** Default mods the player has switched off in the mod list. */
    function modsOff() {
        var v = store.get('modsOff', []);
        return Array.isArray(v) ? v.filter(function (id) { return typeof id == 'string'; }) : [];
    }

    function loadScript(src) {
        return new Promise(function (resolve, reject) {
            var s = document.createElement('script');
            s.src = src;
            s.onload = resolve;
            s.onerror = function () { reject(new Error('could not load ' + src)); };
            document.head.appendChild(s);
        });
    }

    /**
     * Load (once) and switch on a cosmetic mod that another mod borrows
     * (mods/rifts.js borrows first-person for its tunnel). Cosmetic only, so a
     * run's category and replay code never change. Resolves to the mod.
     */
    HatDash.loadMod = function (id) {
        var m = HatDash.modIndex.filter(function (x) { return x.id == id; })[0];
        if (!m || m.gameplay) return Promise.reject(new Error('not a cosmetic mod: ' + id));
        if ((HatDash.enabledMods || []).indexOf(id) >= 0) return Promise.resolve(HatDash.mods[id]);
        return (HatDash.mods[id] ? Promise.resolve() : loadScript(cfg.modsBaseUrl + id + '.js')).then(function () {
            return HatDash.enableMod(id);
        });
    };

    function loadMods() {
        return fetch(cfg.modsIndexUrl).then(function (r) { return r.json(); }).then(function (index) {
            HatDash.modIndex = index;
            // the rules (see 'rules' above): a bare address gets the remembered ones
            var changesGame = function (id) { return index.some(function (m) { return m.id == id && m.gameplay; }); };
            // the cheat museum re-enacts 2020, so it plays the 2020 game: with a game-changing mod
            // on, the 2020 checks it shows off would be switched off. Put the address right.
            if (!race && wantedMods.indexOf(MUSEUM) >= 0 && wantedMods.some(changesGame)) {
                wantedMods = wantedMods.filter(function (id) { return !changesGame(id); });
                try {
                    var mp = new URLSearchParams(location.search);
                    mp.set('mods', wantedMods.join(','));
                    var mq = mp.toString().replace(/=(&|$)/g, '$1').replace(/%2C/g, ',');
                    history.replaceState(history.state, '', location.pathname + '?' + mq + location.hash);
                } catch (e) { }
            }
            if (!race && !wantedMods.some(changesGame) && rulesPref() == 'arcade' && wantedMods.indexOf(MUSEUM) < 0 &&
                index.some(function (m) { return m.id == ARCADE; })) wantedMods.push(ARCADE);
            // Classic: nothing but the 2020 game (the bot and Continue may play it)
            classicRules = !wantedMods.some(function (id) { return changesGame(id) && id != 'autopilot' && id != 'practice'; });
            // mods marked "default" in index.json are always on (they are cosmetic,
            // and some things are meant to be stumbled upon). ?plain and Classic
            // switch them off. The look (Through the years) is the player's choice
            // elsewhere: see lookWanted().
            defaultMods = index.filter(function (m) {
                if (!m['default'] || m.gameplay) return false;
                if (classicRules) return m.id == LOOK_MOD && lookParam == 'years'; // only if asked for in the link
                if (m.id == LOOK_MOD) return lookWanted();
                // a visible default mod can be switched off in the mod list (kept in 'modsOff')
                return !params.has('plain') && (m.hidden || modsOff().indexOf(m.id) < 0);
            }).map(function (m) { return m.id; });
            var wanted = index.filter(function (m) {
                return wantedMods.indexOf(m.id) >= 0 || defaultMods.indexOf(m.id) >= 0;
            });
            var known = index.map(function (m) { return m.id; });
            modTrouble = wantedMods.filter(function (id) { return known.indexOf(id) < 0; });
            // one mod that fails to load must not take the others (or the game) with it
            return Promise.all(wanted.map(function (m) {
                return loadScript(cfg.modsBaseUrl + m.id + '.js').catch(function (e) {
                    console.warn(e.message);
                    if (wantedMods.indexOf(m.id) >= 0) modTrouble.push(m.id);
                });
            }));
        }).catch(function (e) {
            console.warn('mods unavailable: ' + e.message);
            modTrouble = wantedMods.slice();
        });
    }
    var modTrouble = []; // asked for in the link, but unknown or failed to load

    function modUrl(ids) {
        var p = new URLSearchParams(location.search);
        p.delete('race');
        if (ids.length) p.set('mods', ids.join(',')); else p.delete('mods');
        var q = p.toString().replace(/=(&|$)/g, '$1');
        return location.pathname + (q ? '?' + q : '');
    }

    function renderModPicker() {
        var box = $('#mod-list');
        if (!box) return;
        box.textContent = '';
        if (!HatDash.modIndex.length) {
            box.textContent = 'No mods found.';
            return;
        }
        HatDash.modIndex.forEach(function (m) {
            if (m.hidden) return;
            var isLook = m.id == LOOK_MOD;
            var isDefault = !isLook && !!m['default'] && !m.gameplay;
            var on = isLook ? lookOn() : wantedMods.indexOf(m.id) >= 0 || defaultMods.indexOf(m.id) >= 0;
            var label = document.createElement('label');
            label.className = 'mod' + (on ? ' mod-on' : '');
            var cb = document.createElement('input');
            cb.type = 'checkbox';
            cb.checked = on;
            cb.addEventListener('change', function () {
                // the look: the same switch as "Look:" under the game, no reload
                if (isLook) return HatDash.setLook(cb.checked);
                var ids = wantedMods.filter(function (id) { return id != m.id; });
                if (isDefault) {
                    // on by default: remember the choice instead of putting it in the link
                    var off = modsOff().filter(function (id) { return id != m.id; });
                    if (!cb.checked) off.push(m.id);
                    store.set('modsOff', off);
                    if (cb.checked && (params.has('plain') || classicRules)) ids.push(m.id); // Classic: off unless named
                } else if (cb.checked) ids.push(m.id);
                location.href = modUrl(ids);
            });
            var name = document.createElement('strong');
            name.textContent = m.name;
            var tag = document.createElement('span');
            tag.className = 'tag ' + (m.gameplay ? 'tag-gameplay' : 'tag-cosmetic');
            tag.textContent = m.gameplay ? (m.ranked === false ? 'changes the game · unranked' : 'changes the game · a board of its own') :
                m['default'] ? 'cosmetic · on unless you switch it off' : 'cosmetic · same board';
            if (!isLook) label.title = (m.gameplay ? 'Changes the game: ' + (m.ranked === false ? 'its runs never go on a leaderboard.' :
                'its scores go on a leaderboard of their own.') : 'Only changes what you see: scores count as usual.') +
                ' Ticking or unticking reloads the page.';
            var desc = document.createElement('span');
            desc.className = 'mod-desc';
            desc.textContent = m.description + (m.author ? ' — ' + m.author : '');
            label.appendChild(cb);
            label.appendChild(name);
            label.appendChild(tag);
            label.appendChild(desc);
            box.appendChild(label);
        });
    }

    // ------------------------------------------------------------------ modes
    // The choices under the game, one question per row. Each choice is only a
    // link (a course and a set of mods), so every old address still works.
    //   Rules   how the game plays: Arcade (mods/relaxed.js, the default),
    //           Classic (the 2020 game, nothing added), Hard hat
    //   Course  which course: Random (a new one every run), Daily (the same for
    //           everybody today), Continue (practice from where you stopped)
    //   View    the Look switch (not in Classic, which is the 2020 look) and
    //           Size (js/ui.js)
    //   Extras  Watch the bot, Party, Sound, Keyboard shortcuts
    //   More    one place for everything else: more rules (Crescendo, Chaos,
    //           Moon unicorn, Nine lives, the Workshop), First person, the
    //           Cheat museum and the other cosmetic mods
    // A choice that cannot go with the current one is shown, greyed, and says
    // why when pressed; nothing is switched behind the player's back.
    var RULES = [
        { id: 'relaxed', name: 'Arcade', hint: 'As fun as possible, and the default: past the first years the speed climbs only gently (never past a pace you can play), gold coins at the top of a high jump give a shield, slow motion or a double jump, every run starts with a spare life (a heart) and every 3 coins make another (the next takes just one), only the unicorn\'s body counts in a crash (tail, hat and horn pass through), and every Winter Bash year is on show. Arcade scores have a board of their own.' },
        { id: null, name: 'Classic', hint: 'The 2020 game exactly: its look, its rules, and none of the extras (no treats, secret doors or stairway), and it keeps getting faster. The classic board.' },
        { id: 'hard-hat', name: 'Hard hat', hint: 'Fast from the start, tighter gaps, pennants from the first second. A board of its own.' },
        // the twists: each is played on top of Arcade (rules relaxed + it, a board of its own),
        // one of them is today's twist (dailyTwist), and every one can be picked any day
        { id: 'crescendo', name: 'Crescendo', more: true, twist: true, hint: 'Every 10 seconds a new stage: faster, tighter, more pennants.' },
        { id: 'chaos', name: 'Chaos', more: true, twist: true, hint: 'Every landing changes something: speed, gravity, jump, gaps.' },
        { id: 'moon', name: 'Moon unicorn', more: true, twist: true, hint: 'Low gravity: long, floaty jumps.' },
        { id: 'nine-lives', name: 'Nine lives', more: true, twist: true, hint: 'Survive 8 collisions; the 9th one counts.' }
    ];
    var TWIST_WORDS = ' A twist on top of Arcade, with a board of its own (Arcade + the twist).';
    /** the rule mods a choice plays: a twist goes on top of Arcade */
    function ruleDiff(r) { return !r.id ? [] : r.twist ? [r.id, 'relaxed'] : [r.id]; }

    /**
     * Today's twist, from the UTC date, so it is the same for everybody. The days run in
     * blocks as long as the list of twists; each block is the list in an order shuffled
     * from the block's number (the hash the daily course uses), so every twist comes once
     * per block, and never the same twist two days running (at a block's start the first
     * two swap if needed).
     */
    function twistOrder(list, block) {
        var order = list.slice(), h = HatDash.dailySeed('twist-' + block);
        for (var i = order.length - 1; i > 0; i--) {
            h = (Math.imul(h, 1103515245) + 12345) >>> 0;
            var j = h % (i + 1), x = order[i];
            order[i] = order[j];
            order[j] = x;
        }
        return order;
    }
    function dailyTwist(day) {
        var list = RULES.filter(function (r) { return r.twist && knownMod(r.id); });
        if (!list.length) return null;
        var t = Date.parse((day || utcDay()) + 'T00:00:00Z');
        if (isNaN(t)) return list[0];
        var n = Math.floor(t / 86400000), N = list.length, block = Math.floor(n / N);
        var order = twistOrder(list, block);
        if (N > 1 && order[0] === twistOrder(list, block - 1)[N - 1]) { var x = order[0]; order[0] = order[1]; order[1] = x; }
        return order[n - block * N];
    }
    HatDash.dailyTwist = function (day) { var r = dailyTwist(day); return r ? { id: r.id, name: r.name, hint: r.hint, url: twistUrl(r) } : null; };
    var DIFF_IDS = RULES.filter(function (r) { return r.id; }).map(function (r) { return r.id; });
    var MODE_MODS = ['practice', 'workshop'];
    // the rules a practice run can carry on (its start point is a speed): Arcade, and Classic (no mod)
    var CONTINUE_DIFFS = ['relaxed'];
    var WORKSHOP_HINT = 'A sandbox with sliders for speed, gravity, gaps and sizes, next to the game. Its runs never go on a leaderboard.';
    // The fun cosmetic mods: Party switches three on together. Cosmetic: same board, same replay code.
    var PARTY = ['rainbow', 'confetti', 'commentary'];
    var EXTRAS = [
        { id: 'autopilot', name: 'Watch the bot', hint: 'A demo: the bot plays through every Winter Bash year, then it is your turn (press Space or tap to take over at any time). Its runs never count for you; on the Daily course they can enter the bot league.' }
    ];
    // under "More choices" (one place, not one per row)
    var MORE_VIEWS = [{ id: 'first-person', name: 'First person', hint: 'Ride the unicorn: the same game, seen from the saddle. Scores count as usual.' }];
    var MORE_EXTRAS = [
        { id: 'cheat-museum', name: 'Cheat museum', hint: 'December 2020, re-enacted: famous cheats behind glass. Runs with an exhibit used do not count.' },
        { id: 'stopwatch', name: 'Stopwatch', fun: true, hint: 'Run clock, jump count and speed in the corner.' },
        { id: 'reputation', name: 'Reputation', fun: true, hint: 'Cleared hats are upvotes, with a 200 rep daily cap.' },
        { id: 'hitboxes', name: 'Hitboxes', fun: true, hint: 'Shows the collision boxes of the unicorn and every obstacle (in Arcade, how forgiving it is).' }
    ];

    function hasMod(id) { return wantedMods.indexOf(id) >= 0; }
    function knownMod(id) { return HatDash.modIndex.some(function (m) { return m.id == id; }); }
    function modName(id) {
        var m = HatDash.modIndex.filter(function (x) { return x.id == id; })[0];
        return m ? m.name : id;
    }
    /** "Arcade", "Classic", "Moon unicorn + Arcade": the rules in words */
    function rulesName(diff) {
        return diff.length ? diff.map(modName).join(' + ') : 'Classic';
    }

    /**
     * What is chosen now, read from the address (wantedMods / mode):
     * mode is the course (random, daily, seed, race, continue) or workshop;
     * diff the rule mods (none = Classic); other everything else.
     */
    function choiceState() {
        var ids = wantedMods.filter(function (id) { return id != LOOK_MOD; });
        return {
            mode: race ? 'race' : hasMod('practice') ? 'continue' : hasMod('workshop') ? 'workshop' :
                mode.type == 'daily' ? 'daily' : mode.type == 'seed' ? 'seed' : 'random',
            diff: ids.filter(function (id) { return DIFF_IDS.indexOf(id) >= 0; }),
            other: ids.filter(function (id) { return MODE_MODS.indexOf(id) < 0 && DIFF_IDS.indexOf(id) < 0; })
        };
    }
    /** The address for a state ({ mode, diff: [ids], other: [ids] }). Classic says so (?classic). */
    function choiceUrl(s) {
        var q = [];
        if (s.mode == 'daily') q.push('daily');
        if (s.mode == 'seed' && params.get('seed')) q.push('seed=' + encodeURIComponent(params.get('seed')));
        var other = s.diff.length || s.mode == 'workshop' ? s.other.filter(function (id) { return id != MUSEUM; }) : s.other;
        if (!s.diff.length && s.mode != 'workshop' && other.indexOf(MUSEUM) < 0) q.push('classic');
        var mods = s.diff.concat(other);
        if (s.mode == 'continue') mods.push('practice');
        if (s.mode == 'workshop') mods.push('workshop');
        mods = mods.filter(function (id, i) { return mods.indexOf(id) == i; }).sort();
        if (mods.length) q.push('mods=' + mods.join(','));
        return location.pathname + (q.length ? '?' + q.join('&') : '');
    }
    function withState(change) {
        var s = choiceState();
        return { mode: change.mode || s.mode, diff: change.diff || s.diff, other: change.other || s.other };
    }

    /** Why these rules cannot be picked with the current course, or ''. */
    function diffBlocked(id, s) {
        if (s.mode == 'continue' && id && CONTINUE_DIFFS.indexOf(id) < 0) return 'Continue carries on an Arcade or Classic run. Pick Random or Daily under Course to play ' + modName(id) + '.';
        return '';
    }
    function extraBlocked(id, s) {
        if (id == 'autopilot' && s.mode == 'continue') return 'Continue is practice for you, not for the bot. Pick Random or Daily under Course to watch the bot.';
        return '';
    }

    // ---- Continue: where the last run stopped (mods/practice.js reads it)
    /** The stored start point for Continue, checked, or null. */
    function practicePoint() {
        var p = store.get('practice', null);
        if (!p || typeof p != 'object') return null;
        var score = Number(p.score), speed = Number(p.speed);
        if (!isFinite(score) || score < 150 || score % 150 || score > 99000 || !isFinite(speed) || speed < 5 || speed > 26) return null;
        return { score: score, speed: speed, difficulty: p.difficulty == 'relaxed' ? 'relaxed' : 'normal' };
    }
    /** "2015" (with Through the years on) or "900 points" */
    function practiceWhere(p) {
        var y = null;
        try { if (HatDash.timeMachine && HatDash.timeMachine.yearAtScore) y = HatDash.timeMachine.yearAtScore(p.score); } catch (e) { }
        return y ? String(y) : p.score + ' points';
    }
    function continueUrl() {
        var p = practicePoint(), s = choiceState();
        var other = s.other.filter(function (id) { return id != 'autopilot'; });
        return choiceUrl({ mode: 'continue', diff: p && p.difficulty == 'relaxed' ? ['relaxed'] : [], other: other });
    }
    HatDash.practice = { point: practicePoint, where: practiceWhere, url: continueUrl };

    /** One pill: a link, or (blocked) a greyed button-like link that says why. */
    function pill(box, text, href, hint, current, blocked) {
        var a = document.createElement('a');
        a.className = 'mode-link' + (current ? ' current' : '') + (blocked ? ' blocked' : '');
        a.textContent = text;
        if (current) a.setAttribute('aria-current', 'true');
        if (blocked) {
            a.setAttribute('role', 'link');
            a.setAttribute('aria-disabled', 'true');
            a.tabIndex = 0;
            a.title = blocked;
            var say = function (e) {
                if (e.type == 'keydown' && e.key != 'Enter' && e.key != ' ') return;
                e.preventDefault();
                HatDash.toast(blocked, { ms: 6000 });
            };
            a.addEventListener('click', say);
            a.addEventListener('keydown', say);
        } else {
            a.href = href;
            a.title = hint;
        }
        box.appendChild(a);
        return a;
    }

    /** A pill that switches a mod on or off (the rest of the choice stays). */
    function togglePill(box, x, s, blocked) {
        var on = s.other.indexOf(x.id) >= 0;
        var other = on ? s.other.filter(function (id) { return id != x.id; }) : s.other.concat(x.id);
        var change = { other: other };
        // the museum plays the 2020 rules; leaving it goes back to the rules you play
        if (x.id == MUSEUM) change = on ? { other: other, diff: rulesPref() == 'arcade' && knownMod(ARCADE) ? [ARCADE] : [] } :
            { other: other.filter(function (id) { return id != 'autopilot'; }), diff: [], mode: s.mode == 'daily' ? 'daily' : 'random' };
        return pill(box, x.name + (on ? ': on' : ''), choiceUrl(withState(change)),
            x.hint + (x.fun ? ' Only for the eyes: scores count as usual.' : '') + (on ? ' Press to switch it off.' : ''),
            on, on ? '' : blocked || '');
    }

    /** One row under "More choices": a label and its pills. */
    function moreRow(box, label) {
        var g = document.createElement('div');
        g.className = 'choice-group';
        g.setAttribute('role', 'group');
        var l = document.createElement('span');
        l.className = 'choice-label';
        l.id = 'more-l-' + label.toLowerCase().replace(/\W+/g, '-');
        l.textContent = label;
        g.setAttribute('aria-labelledby', l.id);
        var items = document.createElement('div');
        items.className = 'choice-items';
        g.appendChild(l);
        g.appendChild(items);
        box.appendChild(g);
        return items;
    }

    function twistUrl(r) {
        var s = choiceState();
        return choiceUrl({ mode: s.mode == 'daily' ? 'daily' : 'random', diff: ruleDiff(r),
            other: s.other.filter(function (id) { return id != 'autopilot'; }) });
    }
    /** "5 h 12 min" until the next midnight UTC */
    function untilMidnightUtc(now) {
        var d = new Date(now), next = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1);
        var min = Math.max(1, Math.ceil((next - now) / 60000)), h = Math.floor(min / 60);
        return (h ? h + ' h ' : '') + (min % 60) + ' min';
    }
    var twistTimer = 0;
    /** The line under the quests: today's twist, and when it changes. Arcade only (Classic has no twists). */
    function paintTwist() {
        var box = $('#twist');
        if (!box) return;
        var s = choiceState(), t = dailyTwist();
        var arcade = s.diff.indexOf('relaxed') >= 0;
        box.hidden = !t || !arcade || race || s.mode == 'workshop';
        if (box.hidden) return;
        box.textContent = '';
        var playing = s.diff.length == 2 && s.diff.indexOf(t.id) >= 0;
        // one line: what it is and the button; the fine print is in the tooltip
        box.title = 'Today\'s twist is the same for everybody, played on top of Arcade, with a leaderboard of its own. ' +
            'A new one in ' + untilMidnightUtc(Date.now()) + ' (midnight UTC). Every twist is under More choices, any day.';
        var strong = document.createElement('strong');
        strong.textContent = 'Today\'s twist: ' + t.name;
        box.appendChild(strong);
        box.appendChild(document.createTextNode(playing ? ' (you are playing it). ' : ': ' + t.hint.replace(/\.$/, '').toLowerCase() + '. '));
        if (!playing) {
            var a = document.createElement('a');
            a.href = twistUrl(t);
            a.className = 'twist-play';
            a.textContent = 'Try it';
            box.appendChild(a);
        }
        // the reason to come back tomorrow
        var when = document.createElement('span');
        when.className = 'muted';
        when.textContent = ' · a new twist in ' + untilMidnightUtc(Date.now());
        box.appendChild(when);
        if (!twistTimer) twistTimer = setInterval(paintTwist, 30000);
    }

    function renderModes() {
        paintTwist();
        var cbox = $('#modes'), rbox = $('#difficulty'), xbox = $('#extra-items-links'), more = $('#more-choices');
        if (!cbox) return;
        [cbox, rbox, xbox, more].forEach(function (b) { if (b) b.textContent = ''; });
        var s = choiceState();
        var inWorkshop = s.mode == 'workshop';
        var practising = s.mode == 'continue';
        var moreCurrent = false;

        // Rules
        var curRule = function (r) {
            var d = ruleDiff(r);
            return !inWorkshop && s.diff.length == d.length && d.every(function (id) { return s.diff.indexOf(id) >= 0; });
        };
        var rulePill = function (box, r) {
            var cur = curRule(r);
            pill(box, r.name, choiceUrl(withState({ diff: ruleDiff(r), mode: inWorkshop ? 'random' : s.mode })),
                r.hint + (r.twist ? TWIST_WORDS : ''), cur, cur ? '' : diffBlocked(r.id, s));
        };
        var rules = RULES.filter(function (r) { return !r.id || knownMod(r.id); });
        if (rbox) {
            rules.filter(function (r) { return !r.more || curRule(r); }).forEach(function (r) { rulePill(rbox, r); });
            if (inWorkshop) pill(rbox, 'Workshop', choiceUrl(s), WORKSHOP_HINT, true);
            if (!inWorkshop && s.diff.length > 1 && !rules.some(curRule)) {
                var mix = document.createElement('span');
                mix.className = 'mode-link current';
                mix.setAttribute('aria-current', 'true');
                mix.textContent = rulesName(s.diff);
                rbox.appendChild(mix);
            }
        }

        // Course
        if (s.mode == 'race' || s.mode == 'seed') {
            var now = document.createElement('span');
            now.className = 'mode-link current';
            now.setAttribute('aria-current', 'true');
            now.textContent = s.mode == 'race' ? 'Ghost race' : mode.label;
            cbox.appendChild(now);
        }
        var workshopCourse = 'The Workshop builds its own course from the sliders. Pick other rules to play ';
        pill(cbox, 'Random', inWorkshop ? choiceUrl(s) : choiceUrl(withState({ mode: 'random' })),
            'A new course every run: how far can you get?', s.mode == 'random' || inWorkshop);
        pill(cbox, 'Daily', choiceUrl(withState({ mode: 'daily' })),
            'Today\'s course: the same for everybody, under whichever rules you pick, with a board of its own. Your best try today runs beside you as a ghost.',
            s.mode == 'daily', inWorkshop ? workshopCourse + 'the daily course.' : '');
        if (knownMod('practice')) {
            var p = practicePoint();
            var fits = !s.diff.some(function (id) { return CONTINUE_DIFFS.indexOf(id) < 0; });
            var why = inWorkshop ? workshopCourse + 'Continue.' :
                !fits ? 'Continue carries on an Arcade or Classic run: pick one of those under Rules.' :
                    p || practising ? '' : 'Nothing to continue yet: play an Arcade or Classic run past 150 points, and Continue carries on from the start of the year it ended in (practice, it does not count).';
            // the rules carry over from the run it continues: say so when they are not the ones chosen now
            var otherRules = p && !practising && (p.difficulty == 'relaxed') != (s.diff.indexOf('relaxed') >= 0);
            var c = pill(cbox, p ? 'Continue from ' + practiceWhere(p) + (otherRules ? ' (' + (p.difficulty == 'relaxed' ? 'Arcade' : 'Classic') + ')' : '') : 'Continue', continueUrl(),
                p ? 'Practice: carry on from the start of ' + (/points/.test(practiceWhere(p)) ? practiceWhere(p) : 'Winter Bash ' + practiceWhere(p) + ' (' + p.score + ' points)') +
                    ', where your last run ended (' + (p.difficulty == 'relaxed' ? 'Arcade' : 'Classic') + ' rules). It does not count: no leaderboard, no high score, no hats.' : '',
                practising, practising ? '' : why);
            c.classList.add('mode-practice');
        }

        // View: the Look applies to every set of rules but Classic (the 2020 game is the 2020 look)
        var lookBtn = $('#btn-look');
        if (lookBtn) lookBtn.hidden = classicRules && !lookOn();

        // Extras
        if (xbox) {
            EXTRAS.forEach(function (x) { if (knownMod(x.id)) togglePill(xbox, x, s, extraBlocked(x.id, s)); });
            var party = PARTY.filter(knownMod);
            if (party.length) {
                var partyOn = party.every(function (id) { return s.other.indexOf(id) >= 0; });
                var rest = s.other.filter(function (id) { return party.indexOf(id) < 0; });
                var pp = pill(xbox, partyOn ? 'Party: on' : 'Party', choiceUrl(withState({ other: partyOn ? rest : rest.concat(party) })),
                    (partyOn ? 'Press to switch off ' : 'Switch on ') + party.map(modName).join(', ').toLowerCase() +
                    '. Only for the eyes: scores count as usual, on the same board.', partyOn);
                pp.classList.add('mode-fun');
            }
        }

        // More choices: one place for the rest
        if (more) {
            var mr = moreRow(more, 'Twists on Arcade');
            rules.filter(function (r) { return r.more; }).forEach(function (r) {
                rulePill(mr, r);
                if (curRule(r)) moreCurrent = true;
            });
            mr = moreRow(more, 'Sandbox');
            if (knownMod('workshop')) {
                pill(mr, 'Workshop', choiceUrl({ mode: 'workshop', diff: [], other: s.other }), WORKSHOP_HINT, inWorkshop);
                if (inWorkshop) moreCurrent = true;
            }
            var mv = moreRow(more, 'View');
            MORE_VIEWS.forEach(function (v) {
                if (!knownMod(v.id)) return;
                togglePill(mv, v, s);
                if (s.other.indexOf(v.id) >= 0) moreCurrent = true;
            });
            var mx = moreRow(more, 'Extras');
            MORE_EXTRAS.forEach(function (x) {
                if (!knownMod(x.id)) return;
                togglePill(mx, x, s, extraBlocked(x.id, s));
                if (s.other.indexOf(x.id) >= 0) moreCurrent = true;
            });
            paintMore(moreCurrent);
        }
        paintModeLabel();
    }

    /** The one "More choices" button: open when asked (remembered) or when a choice in it is in use. */
    function paintMore(forceOpen) {
        var btn = $('#btn-more-choices'), box = $('#more-choices');
        if (!btn || !box) return;
        var open = forceOpen || store.get('moreChoices', false) === true;
        box.hidden = !open;
        btn.setAttribute('aria-expanded', open ? 'true' : 'false');
        btn.textContent = open ? 'Fewer choices' : 'More choices: other rules, first person, the cheat museum…';
        if (!btn.hdWired) {
            btn.hdWired = true;
            btn.addEventListener('click', function () {
                var nowOpen = box.hidden;
                store.set('moreChoices', nowOpen);
                box.hidden = !nowOpen;
                btn.setAttribute('aria-expanded', nowOpen ? 'true' : 'false');
                btn.textContent = nowOpen ? 'Fewer choices' : 'More choices: other rules, first person, the cheat museum…';
                var first = nowOpen && box.querySelector('a');
                if (first) first.focus();
            });
        }
    }

    /** "Playing: Arcade rules · Random course", the daily note, and Continue's warning */
    function paintModeLabel() {
        var l = $('#mode-label');
        if (!l) return;
        var s = choiceState(), bits = [];
        if (s.mode == 'workshop') bits.push('Workshop (sandbox: does not count)');
        else bits.push(rulesName(s.diff) + ' rules');
        if (s.mode == 'continue') {
            var p = practicePoint();
            bits.push('Continue' + (p ? ' from ' + practiceWhere(p) : '') + ' (practice: does not count)');
        } else if (s.mode != 'workshop') bits.push(mode.label);
        var extras = s.other.filter(function (id) { return knownMod(id); }).map(modName);
        l.textContent = bits.concat(extras).join(' · ');
        document.body.classList.toggle('hd-practice', s.mode == 'continue');
        var note = $('#course-note');
        if (note) {
            note.hidden = s.mode != 'daily';
            note.textContent = s.mode == 'daily' ? 'Daily is a course, not a set of rules: the same course for everybody today, ' +
                'played under the rules you pick, and each set of rules has its own daily board (you are on the ' +
                rulesName(s.diff) + ' one). Your best try today runs beside you as a ghost.' : '';
        }
    }

    /**
     * Does the run that is going on (or just ended) count for the player:
     * high score, personal bests, "Your games", hats, year unlocks? Not when a
     * cheat was used, not when the bot played (mods/autopilot.js sets
     * HatDash.botRunning), not in practice (Continue, mods/practice.js).
     * Mods and other pages read this before handing anything out.
     */
    HatDash.runCounts = function () {
        return !HatDash.tainted && !HatDash.botRunning && (HatDash.enabledMods || []).indexOf('practice') < 0;
    };
    function practiceOn() { return (HatDash.enabledMods || []).indexOf('practice') >= 0; }

    /**
     * mods/autopilot.js calls this when the viewer takes over from the bot's
     * demo: the bot is off (it changes no rules), so the address, the rows
     * and the 2020 checks follow, and the next run is an ordinary one in the
     * same mode and difficulty.
     */
    HatDash.botTakenOver = function () {
        wantedMods = wantedMods.filter(function (id) { return id != 'autopilot'; });
        try {
            var p = new URLSearchParams(location.search);
            var ids = (p.get('mods') || '').split(',').filter(function (id) { return id && id != 'autopilot'; });
            if (ids.length) p.set('mods', ids.join(',')); else p['delete']('mods');
            if (classicRules && !p.has('classic')) p.set('classic', ''); // a reload stays Classic
            var q = p.toString().replace(/=(&|$)/g, '$1').replace(/%2C/g, ',');
            history.replaceState(history.state, '', location.pathname + (q ? '?' + q : '') + location.hash);
        } catch (e) { }
        if (!HatDash.gameplayMods().length && !HatDash.tainted) Runner.antiCheat = true;
        syncBest();
        renderModes();
        renderLeaderboard();
    };

    /** true if a mod that the leaderboard refuses (a sandbox) is switched on */
    function unranked() {
        return HatDash.modIndex.some(function (m) {
            return m.ranked === false && m.gameplay && HatDash.enabledMods.indexOf(m.id) >= 0;
        });
    }

    // ------------------------------------------------------------------ stats
    // localStorage is whatever an older (or newer) copy of the page, an
    // extension or a curious player left there: take only what has the right shape
    function cleanStats(s) {
        var num = function (v) { return typeof v == 'number' && isFinite(v) && v >= 0 ? v : 0; };
        s = s && typeof s == 'object' && !Array.isArray(s) ? s : {};
        var top = (Array.isArray(s.top) ? s.top : []).filter(function (g) {
            return g && typeof g == 'object' && typeof g.code == 'string' && isFinite(g.score);
        }).map(function (g) {
            return { score: num(g.score), seconds: num(g.seconds), at: num(g.at), code: g.code,
                category: typeof g.category == 'string' ? g.category : 'classic', mode: typeof g.mode == 'string' ? g.mode : 'random' };
        }).slice(0, 10);
        // the best score under each set of rules ({ category: score }): an Arcade
        // 2000 is not a Classic 2000. Older pages kept one best for everything:
        // rebuild it from the ten best runs, which say their category.
        var bests = {};
        if (s.bests && typeof s.bests == 'object' && !Array.isArray(s.bests)) {
            Object.keys(s.bests).forEach(function (k) { if (k.length < 200) bests[k] = num(s.bests[k]); });
        } else {
            top.forEach(function (g) { bests[g.category] = Math.max(bests[g.category] || 0, g.score); });
            if (!top.length && num(s.best)) bests.classic = num(s.best);
        }
        // best: the best under the rules this page plays (syncBest), what mods and share.js read
        return { games: num(s.games), ms: num(s.ms), top: top, best: num(s.best), bests: bests };
    }
    function storedMap(key) {
        var v = store.get(key, {});
        return v && typeof v == 'object' && !Array.isArray(v) ? v : {};
    }
    var stats = HatDash.stats = cleanStats(store.get('stats', null));
    /** stats.best follows the rules being played (called once the mods are on, and when they change) */
    function syncBest() { stats.best = stats.bests[category()] || 0; }
    /** "Arcade", "Classic", "Hard hat + Autopilot": a board category in words */
    function categoryWords(cat) {
        var ids = String(cat || 'classic').replace(/@touch$/, '').split('+').filter(function (id) { return id && id != 'classic'; });
        return ids.length ? ids.map(modName).join(' + ') : 'Classic';
    }
    HatDash.categoryWords = categoryWords;
    /** Your daily best and tries, kept per day and per set of rules ("2026-12-06", "2026-12-06/relaxed") */
    function dailyKey(day) { var c = category(); return c == 'classic' ? day : day + '/' + c; }
    HatDash.dailyKey = dailyKey;

    function category() {
        var m = HatDash.gameplayMods ? HatDash.gameplayMods() : [];
        return m.join('+') || 'classic';
    }
    /** The rules (and any other game-changing mods) in words: "Arcade rules", "Classic rules", "Hard hat + Autopilot". */
    function categoryLabel() {
        var m = (HatDash.gameplayMods ? HatDash.gameplayMods() : []).filter(function (id) { return id != 'practice'; });
        var words = m.map(modName).join(' + ') || 'Classic';
        return m.length == 1 && DIFF_IDS.indexOf(m[0]) >= 0 || !m.length ? words + ' rules' : words;
    }
    HatDash.categoryLabel = categoryLabel;

    // ---- Continue: remember where a run stopped, offer to carry on
    var yearSpeeds = {}; // era step (score / 150) -> the speed when the run entered it
    function eraStep(r) { return Math.floor(r.distanceMeter.getActualDistance(Math.ceil(r.distanceRan)) / 150); }
    /**
     * At the end of a Normal or Relaxed run (practice runs included), keep the
     * start of the year it ended in: score and speed. Runs that ended in their
     * first year leave the last point alone (a quick fall should not wipe a
     * Continue from 2017). The bot's runs and cheated runs keep nothing.
     */
    function notePracticePoint(result) {
        if (HatDash.tainted || HatDash.botRunning) return;
        var mods = HatDash.gameplayMods ? HatDash.gameplayMods() : [];
        if (mods.some(function (id) { return id != 'relaxed' && id != 'practice'; })) return;
        var k = Math.floor(result.score / 150);
        if (k < 1 || typeof yearSpeeds[k] != 'number') return;
        store.set('practice', {
            score: k * 150, speed: Math.round(yearSpeeds[k] * 10000) / 10000,
            difficulty: mods.indexOf('relaxed') >= 0 ? 'relaxed' : 'normal', at: Date.now()
        });
    }
    /** The result card's "Continue from 2015 (practice)" button. */
    function paintContinue() {
        var b = $('#btn-continue');
        if (!b) return;
        var p = practicePoint();
        var mods = HatDash.gameplayMods ? HatDash.gameplayMods() : [];
        var fits = !HatDash.tainted && !HatDash.botRunning && !mods.some(function (id) { return id != 'relaxed' && id != 'practice'; });
        b.hidden = !(p && fits && knownMod('practice'));
        // its own line under the buttons (play/index.html #result-continue)
        var line = $('#result-continue');
        if (line) line.hidden = b.hidden;
        if (b.hidden) return;
        b.textContent = 'Continue from ' + practiceWhere(p) + ' (practice)';
        b.title = 'Carry on from the start of ' + (/points/.test(practiceWhere(p)) ? practiceWhere(p) : 'Winter Bash ' + practiceWhere(p) + ' (' + p.score + ' points)') +
            ', where your last run past the first year ended, at the speed it had there. Practice: it does not count.';
        b.onclick = function () {
            // already practising: the next run starts from the new point, no reload
            if (practiceOn() && (p.difficulty == 'relaxed') == (mods.indexOf('relaxed') >= 0)) {
                b.blur();
                if (HatDash.ui && HatDash.ui.restart) HatDash.ui.restart(true);
                else if (Runner.instance_) Runner.instance_.restart();
                return;
            }
            location.href = continueUrl();
        };
    }
    /**
     * The board a run goes on: one for keyboards and touch screens (tools/hosted/board.js,
     * boardCat). A touch-screen course has no low pennants, and each row says how it was
     * played. A board file from before that keeps touch runs in lists of their own
     * ("classic@touch"): every read here goes through oneBoard, which takes both.
     */
    function boardCategory() { return category(); }

    function recordGame(result, code) {
        // another tab may have played since this page loaded: start from what is
        // stored, not from this tab's copy (in place: mods hold HatDash.stats)
        var stored = store.get('stats', null);
        if (stored) Object.assign(stats, cleanStats(stored));
        stats.games++;
        stats.ms += result.durationMs;
        var cat = category();
        stats.bests[cat] = Math.max(stats.bests[cat] || 0, result.score);
        stats.best = stats.bests[cat];
        stats.top.push({
            score: result.score, seconds: Math.round(result.durationMs / 10) / 100,
            at: result.startedAt, category: category(), mode: mode.type, code: code
        });
        stats.top.sort(function (a, b) { return b.score - a.score; });
        stats.top = stats.top.slice(0, 10);
        store.set('stats', stats);

        // (hosted: an offline run may have been on a stand-in course, not today's)
        if (mode.type == 'daily' && !(hosted() && HatDash.hosted.dailySeed(mode.day) !== (result.seed >>> 0))) {
            var daily = storedMap('daily');
            var day = dailyKey(mode.day);
            if (!daily[day] || typeof daily[day] != 'object' || !(result.score <= daily[day].score)) {
                daily[day] = { score: result.score, code: code, tries: (daily[day] && Number(daily[day].tries) || 0) + 1 };
            } else {
                daily[day].tries = (Number(daily[day].tries) || 0) + 1;
            }
            store.set('daily', daily);
        }
    }

    function renderStats() {
        var box = $('.js-personal-stats');
        if (!box) return;
        box.textContent = '';
        if (!stats.games) {
            var none = document.createElement('p');
            none.className = 'muted';
            none.textContent = 'Nothing yet. Your ten best runs will be listed here, each with a link to race it again.';
            box.appendChild(none);
            return;
        }
        var p = document.createElement('p');
        p.textContent = 'Games played: ' + stats.games + ' over ' + (stats.ms / 60000).toFixed(1) + ' minutes';
        box.appendChild(p);
        var table = document.createElement('table');
        table.innerHTML = '<thead><tr><th>#</th><th>Score</th><th>Seconds</th><th>When</th><th>Kind</th><th></th></tr></thead>';
        var tb = document.createElement('tbody');
        stats.top.forEach(function (g, i) {
            var tr = document.createElement('tr');
            [i + 1, g.score, g.seconds.toFixed(2), g.at ? new Date(g.at).toLocaleString() : '',
                categoryWords(g.category) + (g.mode == 'random' ? '' : ' · ' + g.mode)].forEach(function (v) {
                    var td = document.createElement('td');
                    td.textContent = v;
                    tr.appendChild(td);
                });
            var td = document.createElement('td');
            var a = document.createElement('a');
            a.href = raceUrl(g.code);
            a.textContent = 'race it';
            td.appendChild(a);
            tr.appendChild(td);
            tb.appendChild(tr);
        });
        table.appendChild(tb);
        box.appendChild(table);
    }

    // ------------------------------------------------------------ result card
    function raceUrl(code) {
        // with the name the player typed under the result card, if any (js/race.js)
        if (window.HatDashRace) return HatDashRace.link(location.origin + location.pathname, code, store.get('raceName', ''));
        return location.origin + location.pathname + '?race=' + encodeURIComponent(code);
    }

    function submitUrl(code, result) {
        var title = 'Score: ' + result.score + ' (' + category() + (mode.type == 'daily' ? ', daily ' + mode.day : '') + ')';
        var body = 'Replay code (do not edit, the referee will re-run it):\n\n```\n' + code + '\n```\n';
        // no labels=: GitHub ignores it (or 404s) for people who cannot triage; the referee goes by the title
        return 'https://github.com/' + cfg.repo + '/issues/new?title=' +
            encodeURIComponent(title) + '&body=' + encodeURIComponent(body);
    }

    function copy(text, okMessage) {
        // navigator.clipboard needs https (not there on http://192.168...):
        // then the old textarea trick, and a prompt as the very last resort
        function legacy() {
            var ta = document.createElement('textarea');
            ta.value = text;
            ta.setAttribute('readonly', '');
            ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0;font-size:16px';
            document.body.appendChild(ta);
            ta.select();
            try { ta.setSelectionRange(0, text.length); } catch (e) { }
            var ok = false;
            try { ok = document.execCommand('copy'); } catch (e) { }
            ta.remove();
            if (ok) HatDash.toast(okMessage); else window.prompt('Copy this:', text);
        }
        if (navigator.clipboard && window.isSecureContext !== false) {
            navigator.clipboard.writeText(text).then(function () { HatDash.toast(okMessage); }, legacy);
        } else {
            legacy();
        }
    }

    /** The phone's share sheet when there is one (https only), else copy. */
    function share(title, text, url, okMessage) {
        if (navigator.share && Runner.touchMode) {
            navigator.share({ title: title, text: text, url: url }).catch(function (e) {
                if (!e || e.name != 'AbortError') copy(text + ' ' + url, okMessage);
            });
            return;
        }
        copy(text + '\n' + url, okMessage);
    }

    // ---------------------------------------------------- the bot league
    // "The Lazy League" (tools/leaderboard.js): every category with the
    // autopilot in it. Daily course only, the full ten minutes, fewest inputs
    // (presses: J and D) wins, ties to the earlier submission.
    var BOT_RETIRE_TICKS = 60 * 60 * 10;
    function isBotCategory(cat) { return cat.replace(/@touch$/, '').split('+').indexOf('autopilot') >= 0; }
    function countPresses(inputs) {
        var n = 0;
        for (var i = 1; i < (inputs || []).length; i += 2) if (inputs[i] == 'J' || inputs[i] == 'D') n++;
        return n;
    }
    /** The day of the daily course this seed is (today or yesterday, as the referee takes), or null. */
    function dailyDayOf(seed) {
        var now = Date.now(), days = [utcDay(new Date(now)), utcDay(new Date(now - 86400000))];
        for (var i = 0; i < days.length; i++) {
            if ((seed >>> 0) === (hosted() ? HatDash.hosted.dailySeed(days[i]) : HatDash.dailySeed(days[i]))) return days[i];
        }
        return null;
    }
    /** 0 if this bot run could place, else why not (text). */
    function lazyNeeds(result) {
        var day = dailyDayOf(result.seed);
        if (!day) return 'The bot league only counts the daily course (Watch the bot runs it): everybody\'s bot runs the same one.';
        if (result.ticks < BOT_RETIRE_TICKS) return 'The bot league only counts runs that last the full ten minutes.';
        var list = boardData && boardData.daily && oneBoard(boardData.daily[day], boardCategory());
        var n = (boardData && boardData.limits && boardData.limits.daily) || 25;
        var mine = countPresses(result.inputs);
        if (Array.isArray(list) && list.length >= n && list[n - 1] && !(mine < Number(list[n - 1].inputs))) {
            return 'The bot league today needs fewer than ' + list[n - 1].inputs + ' inputs; this run took ' + mine + '. Write a lazier bot.';
        }
        return 0;
    }

    /**
     * Would this run get onto a board? The same rule as qualifies() in
     * tools/leaderboard.js, minus "beats your own entry" (the page does not know
     * who you are). Only runs that might count are offered for submission, so a
     * busy day does not bury the referee. Returns 0 if it might (or if
     * scores.json could not be loaded), else the score it would have needed.
     */
    function boardNeeds(result) {
        if (isBotCategory(boardCategory())) return lazyNeeds(result);
        if (!boardData || typeof boardData != 'object') return 0;
        var limits = boardData.limits || {};
        var cat = boardCategory();
        function need(list, n) {
            if (!Array.isArray(list) || list.length < n) return 0;
            return (Number(list[n - 1] && list[n - 1].score) || 0) + 1;
        }
        var needs = [need(oneBoard(boardData.top, cat), limits.top || 50)];
        // the daily course (yesterday's still counts for a while, as in the referee)
        var now = Date.now();
        [utcDay(new Date(now)), utcDay(new Date(now - 86400000))].forEach(function (day) {
            // hosted: the daily seed comes from the server (and the published board), not the date
            if ((result.seed >>> 0) === (hosted() ? HatDash.hosted.dailySeed(day) : HatDash.dailySeed(day))) {
                needs.push(need(oneBoard((boardData.daily || {})[day], cat), limits.daily || 25));
            }
        });
        // a minimum the leaderboard sets when it is busy (hosted mode, published in scores.json)
        var n = Math.max(Math.min.apply(null, needs), Number(limits.minScore) || 0);
        return result.score >= n ? 0 : n;
    }

    /**
     * The place this run would take on the published board (the best of the
     * all-time list and today's daily, if it is on the daily course), or 0.
     * The board can be a few minutes old, and a player has one row per board,
     * so it is a good guess, not a promise.
     */
    function placeOnBoard(result) {
        if (!boardData || typeof boardData != 'object' || isBotCategory(boardCategory())) return 0;
        var limits = boardData.limits || {};
        var cat = boardCategory();
        // the place on the one list the page shows (keyboard and touch together: oneBoard)
        var shown = function (group) { return oneBoard(group, cat); };
        if (result.score < (Number(limits.minScore) || 0)) return 0;
        function rank(list, n) {
            list = Array.isArray(list) ? list : [];
            var r = 1;
            for (var i = 0; i < list.length; i++) if ((Number(list[i] && list[i].score) || 0) >= result.score) r++;
            return r <= n ? r : 0;
        }
        var best = rank(shown(boardData.top), limits.top || 50);
        var now = Date.now();
        [utcDay(new Date(now)), utcDay(new Date(now - 86400000))].forEach(function (day) {
            if ((result.seed >>> 0) === (hosted() ? HatDash.hosted.dailySeed(day) : HatDash.dailySeed(day))) {
                var d = rank(shown((boardData.daily || {})[day]), limits.daily || 25);
                if (d && (!best || d < best)) best = d;
            }
        });
        return best;
    }

    /**
     * Hosted mode: the player's own best on the boards this run could join, by
     * the saved name (the published board has one row per player and board),
     * counting a row of theirs this page knows is up but not yet published
     * (pendingRows). Returns that score if this run beats it on none of them, else 0.
     */
    function ownBestNotBeaten(result, name) {
        if (!name || !boardData || typeof boardData != 'object' || isBotCategory(boardCategory())) return 0;
        var cat = boardCategory(), lists = [[oneBoard(boardData.top, cat), null]];
        var now = Date.now();
        [utcDay(new Date(now)), utcDay(new Date(now - 86400000))].forEach(function (day) {
            if ((result.seed >>> 0) === HatDash.hosted.dailySeed(day)) lists.push([oneBoard((boardData.daily || {})[day], cat), day]);
        });
        var key = name.toLowerCase(), best = 0;
        var pending = pendingRows().filter(function (p) { return sameBoard(p.cat, cat) && p.user.toLowerCase() === key; });
        for (var i = 0; i < lists.length; i++) {
            var list = Array.isArray(lists[i][0]) ? lists[i][0] : [], mine = null;
            for (var j = 0; j < list.length; j++) if (list[j] && String(list[j].user).toLowerCase() === key) { mine = list[j]; break; }
            var sc = mine ? Number(mine.score) || 0 : -1;
            // (as withPending: any pending row counts for the all-time board, a day's only for that day)
            pending.forEach(function (p) { if (!lists[i][1] || p.day == lists[i][1]) sc = Math.max(sc, p.score); });
            if (sc < result.score) return 0; // a board where this run would be a new best (or a first row)
            best = Math.max(best, sc);
        }
        return best;
    }

    /**
     * On a phone the card sits below the game and the jump pad. Scroll just enough to show its
     * buttons, but never so far that the game goes off the top: the header is what gives way.
     * A run that makes the board is the exception: its step (the name field and the button
     * that puts it up) is what the player came for, so it is brought into view too, and the
     * game may give way for it (the step's first line stays on screen; Play again scrolls back).
     */
    function bringCardIntoView(card) {
        try {
            // (any width: on a laptop the card's buttons sit at the bottom edge too; the game stays on screen)
            if (card.hidden || document.fullscreenElement) return;
            var game = $('#hd'), btns = card.querySelectorAll('.actions > button:not([hidden])');
            if (!game || !btns.length) return;
            var lastRow = 0;
            for (var i = 0; i < btns.length && i < 3; i++) lastRow = Math.max(lastRow, btns[i].getBoundingClientRect().bottom);
            var room = game.getBoundingClientRect().top - 4;
            var step = card.querySelector('.board-step');
            if (step) {
                // the name field's buttons when it is asked for, else the step itself
                var want = step.querySelector('.name-form .name-buttons') || step;
                lastRow = Math.max(lastRow, want.getBoundingClientRect().bottom);
                // (the step's own first line stays on screen: on a phone on its side the card's top cannot)
                room = Math.max(room, step.getBoundingClientRect().top - 4);
            }
            // the cookie bar (site/analytics.js), while it shows, covers the bottom of the screen
            var bottom = window.innerHeight, consent = document.querySelector('.hd-consent');
            if (consent && consent.offsetHeight) bottom = Math.min(bottom, consent.getBoundingClientRect().top);
            var need = lastRow + 8 - bottom;
            var by = Math.min(need, room);
            if (by > 0) window.scrollBy(0, by);
        } catch (e) { }
    }

    /**
     * The best place a referee's verdict gives this run ("... #3 on the all-time Classic board
     * and #1 on the daily course ..."), or 0 when it was not placed (or says no place).
     */
    function boardRank(message) {
        var best = 0, re = /#(\d+) (?:on|in) the /g, m;
        while ((m = re.exec(String(message || '')))) {
            var n = parseInt(m[1], 10);
            if (n > 0 && (!best || n < best)) best = n;
        }
        return best;
    }
    HatDash.boardRank = boardRank;

    // Confetti for a run that lands on the part of a board the page shows: places 1 to CONFETTI_PLACES
    // (the leaderboard lists the top 10).
    var CONFETTI_PLACES = 10;
    /**
     * A short burst of confetti over the page: cosmetic only (its own canvas, Math.random,
     * nothing of the game's). Clicks go through it, it is gone after about 2.5 seconds,
     * and with reduced motion asked for there is none (the card's line says it already).
     */
    function confetti() {
        try {
            if (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) return;
            if (!document.body || !window.requestAnimationFrame) return;
            var cv = document.createElement('canvas');
            cv.className = 'hd-confetti';
            cv.setAttribute('aria-hidden', 'true');
            var w = window.innerWidth, h = window.innerHeight, k = Math.min(2, window.devicePixelRatio || 1);
            cv.width = Math.round(w * k);
            cv.height = Math.round(h * k);
            document.body.appendChild(cv);
            var ctx = cv.getContext && cv.getContext('2d');
            if (!ctx) { cv.remove(); return; }
            ctx.scale(k, k);
            var COLORS = ['#8a2456', '#f15b3f', '#f48024', '#f3c07b', '#5bb5e0', '#7ccf94'];
            var bits = [], N = Math.min(140, Math.round(w / 5));
            for (var i = 0; i < N; i++) {
                bits.push({
                    x: Math.random() * w, y: -20 - Math.random() * h * 0.4,
                    vx: (Math.random() - 0.5) * 2.4, vy: 2 + Math.random() * 3,
                    r: Math.random() * Math.PI, vr: (Math.random() - 0.5) * 0.3,
                    s: 5 + Math.random() * 5, c: COLORS[i % COLORS.length]
                });
            }
            var t0 = null, LIFE = 2500;
            var frame = function (t) {
                if (t0 == null) t0 = t;
                var age = t - t0;
                if (age > LIFE || !cv.isConnected) { cv.remove(); return; }
                ctx.clearRect(0, 0, w, h);
                ctx.globalAlpha = age > LIFE - 600 ? Math.max(0, (LIFE - age) / 600) : 1;
                bits.forEach(function (b) {
                    b.x += b.vx; b.y += b.vy; b.vy += 0.05; b.r += b.vr;
                    ctx.save();
                    ctx.translate(b.x, b.y);
                    ctx.rotate(b.r);
                    ctx.fillStyle = b.c;
                    ctx.fillRect(-b.s / 2, -b.s / 4, b.s, b.s / 2);
                    ctx.restore();
                });
                requestAnimationFrame(frame);
            };
            requestAnimationFrame(frame);
            // a new run: no confetti over the game
            // (unhooked a moment later: not while the hooks are being called)
            var off = function () { cv.remove(); setTimeout(function () { if (Runner.off) Runner.off('beginRun', off); }, 0); };
            if (Runner.on) Runner.on('beginRun', off);
            setTimeout(off, LIFE + 500);
        } catch (e) { }
    }

    var cardSeq = 0; // which result card is showing (a late leaderboard answer must not land on the next one)
    var namePickShown = false; // "Pick your leaderboard name now" under a missed run: once a visit
    function showResult(result, code, prevBest, prevGames) {
        var card = $('#result');
        card.hidden = false;
        // The very first game-over is quiet: the score, Play again and Challenge a friend
        // (and the Ranked offer, when there is one). Pictures, codes, quests, tips and the
        // hat popup wait for later runs (ui.css: .result-first; js/ui.js holds the popup).
        var first = !prevGames && !HatDash.tainted;
        card.classList.toggle('result-first', first);
        paintBotOffer(result, first);
        setTimeout(function () {
            bringCardIntoView(card); // after the card is filled in below
            // a run that makes the board: the share strip and the hats line arrive a moment later,
            // above the name field; look again then (unless the player has scrolled meanwhile)
            if (!card.querySelector('.board-step')) return;
            var y = window.pageYOffset;
            setTimeout(function () { if (window.pageYOffset === y) bringCardIntoView(card); }, 400);
        }, 0);
        $('#result-score').textContent = result.score;
        $('#result-detail').textContent = (result.durationMs / 1000).toFixed(2) + ' seconds · ' +
            result.jumps + ' jumps · ' + (practiceOn() ? 'Continue (practice)' : mode.label) + ' · ' + categoryLabel() +
            (isBotCategory(category()) ? ' · ' + countPresses(result.inputs) + ' inputs (the bot league: fewest wins)' : '');
        // the difficulty, said plainly above the buttons: a Relaxed 1650 is not a Normal 1650
        var cardTitle = $('#result h2');
        if (cardTitle) cardTitle.setAttribute('data-difficulty', categoryLabel());
        var diffTag = $('#result-difficulty');
        if (diffTag) diffTag.textContent = practiceOn() ? 'Practice: does not count' : categoryLabel();

        var verdict = '';
        if (HatDash.tainted) {
            verdict = HatDash.taintNote || 'You used a cheat, so this run does not count.';
        } else if (practiceOn()) {
            verdict = 'Practice: this run does not count. No leaderboard, no high score, no personal best, no hats.';
        } else if (HatDash.botRunning) {
            verdict = 'The bot played this one, so it does not count for you (no high score, no personal best, no hats).';
        } else if (race && mode.mismatch) {
            verdict = 'They played on a keyboard (with pennants to duck under), so this race was just for fun.';
        } else if (race) {
            verdict = window.HatDashRace ? HatDashRace.verdict(result.score, race.score, HatDash.raceName).text :
                result.score > race.score ? 'You beat the ghost (' + race.score + ').' :
                result.score == race.score ? 'A dead heat with the ghost.' : 'The ghost wins (' + race.score + ').';
        } else if (result.score > prevBest && prevBest > 0) {
            // (a first run under these rules says "Your best so far" below: one line is enough)
            verdict = 'New personal best.';
        }
        $('#result-verdict').textContent = verdict;
        paintGoal(result, prevBest, prevGames);

        var submit = $('#btn-submit');
        var hideShare = unranked() || !!HatDash.tainted;
        var needs = hideShare ? 0 : boardNeeds(result);
        submit.hidden = hideShare || !!needs;
        $('#result-unranked').hidden = !unranked() || practiceOn();
        // a practice run has no replay code to offer: it could never verify
        $('#btn-copy').hidden = practiceOn();
        paintContinue();
        var board = $('#result-board');
        board.classList.remove('board-why');
        board.hidden = !needs;
        board.textContent = typeof needs == 'string' ? needs : // the bot league says why itself
            needs ? 'Leaderboard needs ' + needs + '+ today; this one stays between us.' : '';
        if (hosted()) {
            // the hosted leaderboard: only runs on a course the server handed out (js/hosted.js)
            var H = HatDash.hosted, nameForm = null, status = null, mine = ++cardSeq;
            var current = function () { return mine === cardSeq && !card.hidden; };
            // the button sits in the board step while there is one: back to its row before the step goes
            var actionRow = card.querySelector('.actions');
            if (actionRow && submit.parentNode !== actionRow) actionRow.insertBefore(submit, $('#btn-race'));
            // the last card's name field, offer and leaderboard step
            Array.prototype.forEach.call(document.querySelectorAll('#result .name-form, #result .ranked-offer, #result .result-congrats, #result .board-step, #result .board-after'), function (f) { f.remove(); });
            submit.classList.remove('btn-board');
            var place = hideShare ? 0 : placeOnBoard(result);
            var token = H.tokenFor(result.seed);
            if (!submit.hidden && !token) {
                submit.hidden = true;
                board.textContent = H.whyNot();
                board.classList.add('board-why'); // plain, and on a first run too: a ranked player expects to hear about the board
                board.hidden = false;
            }
            // an unranked run (Ranked switched off): offer Ranked for the next one
            if (!hideShare && !token && H.offerable()) {
                board.hidden = true;
                submit.parentNode.insertAdjacentElement('afterend', H.offer(place, function () { $('#btn-again').click(); }));
            }
            // already on the board with as good a run (by the saved name): say so instead of offering
            var own = !submit.hidden && token ? ownBestNotBeaten(result, H.name()) : 0;
            if (own) {
                submit.hidden = true;
                board.textContent = 'Your best on the leaderboard is ' + own + ' (as ' + H.name() + '): beat it to move up.';
                board.hidden = false;
            }
            // a ranked run that missed the board, with no name yet: pick it now, so a good one goes up in
            // one click (once a visit: a mention, not a nag)
            if (submit.hidden && needs && token && !H.name() && !first && !namePickShown) {
                namePickShown = true;
                var pick = document.createElement('button');
                pick.type = 'button';
                pick.className = 'link-btn';
                pick.textContent = 'Pick your leaderboard name now';
                pick.onclick = function () { H.openNameForm(); };
                board.appendChild(document.createTextNode(' '));
                board.appendChild(pick);
                board.appendChild(document.createTextNode(', and a run that makes it goes up in one click.'));
            }
            submit.removeAttribute('target');
            submit.href = '#';
            var label = function () { submit.textContent = H.name() ? 'Put it on the board as ' + H.name() : 'Put it on the leaderboard'; };
            // two blocks: the step at the top of the card (the headline, where the run is, and only what needs
            // the player now: the button, the name, a refusal or a retry), and after the buttons the rest
            // (the verdict, "it's in", the hat and link, whether bests go up by themselves). Play again stays near.
            var step = null, after = null, cheer = null, autoLine = null;
            // Sending by itself (js/hosted.js H.auto): once the player has put a run up by pressing
            // the button, a run that would have been offered goes up as the card opens. Never on a
            // browser's first card, and never without a saved name. (Practice, cheated, sandbox and
            // unranked runs never get this far: they are offered no button at all.)
            var autoNow = H.auto() === true && !!H.name() && !first && !practiceOn() && !HatDash.botRunning && !isBotCategory(boardCategory());
            var bySelf = false; // the run in flight was sent without a press: refusals must not take the focus
            var restoreSubmit = null; // "Not X?" for later runs: the button stays as it was when the field closes
            var closeName = function () {
                if (nameForm) { nameForm.remove(); nameForm = null; }
                submit.hidden = restoreSubmit != null ? restoreSubmit : false;
                restoreSubmit = null;
            };
            // the name (and an optional profile link, with Import) in the card, not in a browser box.
            // later: only the name for the next runs (this one has gone up already)
            var askName = function (error, focus, later) {
                if (nameForm) nameForm.remove();
                restoreSubmit = later ? submit.hidden : null;
                nameForm = H.nameForm({
                    // the name already given for challenge links (js/race.js), if there is no other yet
                    value: store.get('name', '') || store.get('raceName', ''), action: later ? 'Save' : 'Put it on the board', error: error,
                    label: later ? 'Your name for the next runs' : 'Your name on the leaderboard (kept for next time)', compact: true,
                    link: later ? false : undefined,
                    onSave: function (name, form) {
                        H.setName(name); label(); paintWho();
                        if (later) { closeName(); paintAuto(); return; }
                        bySelf = false;
                        send(name, form);
                    },
                    onCancel: function () { closeName(); try { if (!submit.hidden) submit.focus(); } catch (err) { } }
                });
                submit.hidden = true;
                if (step) step.insertBefore(nameForm, status && status.parentNode === step ? status : null);
                else submit.parentNode.insertBefore(nameForm, null);
                // not focused at once: Space on the card still means Play again (and a phone's keyboard stays down)
                if (focus) nameForm.focusInput();
            };
            // the step's first line: what is happening to this run
            var head = function (text) { if (cheer) cheer.textContent = text; };
            // one line under the step that stays: sending, received, the verdict, or why not (and a retry)
            // final: the referee's verdict, which goes with the rest after the buttons
            var say = function (text, kind, button, final) {
                if (!status) return;
                var home = final && after ? after : step;
                if (home && status.parentNode !== home) home.insertBefore(status, final ? home.firstChild : null);
                status.textContent = text;
                status.className = 'submit-status' + (kind ? ' submit-' + kind : '');
                status.hidden = false;
                if (button) { status.appendChild(document.createTextNode(' ')); status.appendChild(button); }
            };
            // where the run is, at a glance: Sent, Received, Checked by the referee, On the public board.
            // The server answers "received" at once and the verdict a moment later; the public board
            // file follows within about 10 minutes, so the last step says when.
            var steps = null;
            var progress = function (stage) {
                if (!step) return;
                if (!stage) { if (steps) steps.hidden = true; return; }
                if (!steps) {
                    steps = document.createElement('ol');
                    steps.className = 'submit-steps small';
                    steps.setAttribute('aria-label', 'Where your run is');
                    step.insertBefore(steps, status && status.parentNode === step ? status : null);
                }
                steps.hidden = false;
                var at = { sending: 0, checking: 2, refused: 2, checked: 3, verified: 3 }[stage];
                var names = [stage == 'sending' ? 'Sending' : 'Sent', 'Received', stage == 'refused' ? 'Did not hold up' : 'Checked by the referee',
                    stage == 'verified' ? 'On the public board within ~10 min' : 'On the public board'];
                steps.textContent = '';
                names.forEach(function (n, i) {
                    var li = document.createElement('li');
                    var state = i < at ? 'done' : i > at ? 'todo' : stage == 'refused' ? 'bad' : stage == 'verified' ? 'soon' : stage == 'checked' ? 'skip' : 'now';
                    li.className = 'step-' + state;
                    li.textContent = n + (state == 'now' ? '…' : '');
                    steps.appendChild(li);
                });
            };
            // verified and placed: the row shows on this page's board at once, marked pending
            var paintNext = function () {
                if (!step) return;
                var p = document.createElement('p');
                p.className = 'submit-next small';
                p.appendChild(document.createTextNode('It\'s in. Your row is on this page\'s leaderboard now, marked "pending". '));
                // the links as a wrapping row (css: .board-links puts the dots between them)
                var links = document.createElement('span');
                links.className = 'board-links';
                var a = document.createElement('a');
                a.href = document.getElementById('board') ? '#board' : '#leaderboard';
                a.textContent = 'See it';
                links.appendChild(a);
                p.appendChild(links);
                after.insertBefore(p, autoLine);
                // the hat this player's rows wear, and the profile link on them (when the board allows it)
                if (H.canEdit && H.canEdit()) {
                    var add = null;
                    var ed = H.meEditor({
                        card: true,
                        onChange: function (me) { if (add) add.textContent = me.link ? 'Change your profile link' : 'Add a profile link'; },
                        onReady: function () {
                            // the profile link, in plain sight on the "it's in" line
                            if (!p.isConnected) return;
                            add = document.createElement('button');
                            add.type = 'button';
                            add.className = 'link-btn';
                            add.textContent = H.link() ? 'Change your profile link' : 'Add a profile link';
                            add.onclick = function (e) { ed.openLink(); if (e.detail > 0) add.blur(); };
                            links.appendChild(add);
                        }
                    });
                    after.insertBefore(ed, autoLine);
                    ed.load();
                }
            };
            // under the step: whether bests go up by themselves, and the way to change it
            var paintAuto = function (focusWhich) {
                if (!autoLine) return;
                autoLine.textContent = '';
                var row = document.createElement('span');
                row.className = 'board-links';
                var a = H.auto(), name = H.name(), who = step && step.querySelector('.board-who');
                var link = function (text, act) {
                    var b = document.createElement('button');
                    b.type = 'button';
                    b.className = 'link-btn';
                    b.textContent = text;
                    b.onclick = function (e) {
                        act(e);
                        // a keyboard keeps its place (on the button that takes it back); a click gives Space back to the game
                        if (e.detail > 0 && b.isConnected) b.blur();
                    };
                    row.appendChild(b);
                    return b;
                };
                var focusTo = null;
                if (a === true && name) {
                    autoLine.appendChild(document.createTextNode('Runs that beat your best go up as ' + name + ' while Ranked is on. '));
                    focusTo = link('Ask me first', function (e) { H.setAuto(false); paintAuto(e.detail === 0 ? 'on' : null); });
                    if (!who || who.hidden) {
                        link('Not ' + name + '?', function () { askName(null, true, true); });
                    }
                } else if (a === false && name) {
                    autoLine.appendChild(document.createTextNode('The card asks before a run goes up. '));
                    focusTo = link('Send my bests by themselves', function (e) { H.setAuto(true); paintAuto(e.detail === 0 ? 'off' : null); });
                }
                if (row.firstChild) autoLine.appendChild(row);
                autoLine.hidden = !autoLine.firstChild;
                if (focusWhich && focusTo) try { focusTo.focus(); } catch (err) { }
            };
            var retryTimer = null;
            var send = function (name, form, again) {
                if (form) form.busy(true);
                clearInterval(retryTimer);
                submit.setAttribute('aria-disabled', 'true');
                if (current()) { say('Sending your run to the leaderboard…', 'wait'); progress('sending'); }
                var got = false; // received: what follows is the referee's verdict
                H.submit(name, code, function (out) {
                    submit.removeAttribute('aria-disabled');
                    var verdict = got;
                    if (out.ok) got = true;
                    if (!current()) {
                        // a new run has started: the answer comes as a note instead
                        if (out.code == 'name' || out.code == 'link') out.message = 'Your last run did not go up: ' + out.message;
                        if (out.message && !/^Received/i.test(out.message)) HatDash.toast(out.message, { kind: out.ok ? 'hat' : 'bad', ms: 9000 });
                        return;
                    }
                    var whoLine = step && step.querySelector('.board-who');
                    if (whoLine && out.ok) whoLine.hidden = true; // sent: the name is settled
                    if (out.ok && !verdict && H.auto() === null) H.setAuto(true); // the first run put up by a press: later bests go up by themselves
                    if (out.ok) paintAuto();
                    if (verdict) {
                        if (out.ok && out.queued) { progress('checking'); return say(out.message, 'wait'); }
                        if (out.ok) {
                            // "#3 on the all-time ... board": placed (else "Not a new best for you")
                            var rank = boardRank(out.message);
                            progress(rank ? 'verified' : 'checked');
                            // (the last step already says the public board follows within about 10 minutes)
                            say(rank ? out.message.replace(/\s*The board on the site updates within about 10 minutes\.?/i, '') : out.message, 'good', null, true);
                            if (rank) {
                                head('On the board as ' + name + ': #' + rank);
                                addPending(name, result);
                                paintNext();
                                if (rank <= CONFETTI_PLACES) confetti();
                            } else if (bySelf) head('Sent as ' + name + '.');
                            return;
                        }
                        if (bySelf) head('Sent as ' + name + '.');
                        progress(out.code == 'no-change' ? 'checked' : 'refused');
                        return say(out.message, out.code == 'no-change' ? null : 'bad', null, out.code == 'no-change');
                    }
                    if (!out.ok) progress(null); // not received: no steps to show
                    if (!out.ok && bySelf) head('Not on the board yet.');
                    if (!out.ok && out.code == 'name') return askName(out.message, !bySelf);
                    if (!out.ok && out.code == 'link') { if (!nameForm) askName(null, !bySelf); return nameForm.failLink(out.message, bySelf); }
                    if (form) closeName();
                    if (out.ok) { submit.hidden = true; progress('checking'); return say(out.message, 'wait'); }
                    if (out.code == 'no-change') { submit.hidden = true; return say(out.message); }
                    var retry = document.createElement('button');
                    retry.type = 'button';
                    retry.className = 'link-btn';
                    retry.onclick = function () { bySelf = false; send(name, null, true); };
                    if (out.retryIn && !again) {
                        // once by itself, after the server's wait
                        submit.hidden = true;
                        var left = out.retryIn;
                        retry.textContent = 'Try now';
                        var tick = function () {
                            if (!current()) return;
                            say(out.message + ' Trying again in ' + left + ' s.', 'wait', retry);
                        };
                        tick();
                        retryTimer = setInterval(function () {
                            left--;
                            if (left > 0) return tick();
                            clearInterval(retryTimer);
                            send(name, null, true);
                        }, 1000);
                        return;
                    }
                    submit.hidden = false;
                    retry.textContent = 'Try again';
                    say(out.message + (out.retryIn ? ' Press Try again in a minute; the run stays on this card while the page is open.' : ''), 'bad', out.retryIn ? retry : null);
                });
            };
            label();
            submit.onclick = function (e) {
                e.preventDefault();
                if (submit.getAttribute('aria-disabled') == 'true') return;
                bySelf = false;
                if (H.name()) send(H.name()); else askName(null, true);
            };
            var paintWho = function () {
                var who = step && step.querySelector('.board-who');
                if (!who) return;
                who.hidden = !H.name() || bySelf;
                who.firstChild.textContent = 'Not ' + H.name() + '? ';
            };
            if (!submit.hidden) {
                // a ranked run that makes the board: the step at the top of the card. It goes up by itself,
                // or in one click (or asks the name right here)
                submit.classList.add('btn-board');
                step = document.createElement('div');
                step.className = 'board-step';
                step.setAttribute('role', 'group');
                step.setAttribute('aria-label', 'Put this run on the leaderboard');
                var headLine = document.createElement('p');
                headLine.className = 'board-line';
                cheer = document.createElement('b');
                cheer.className = 'result-congrats';
                cheer.textContent = autoNow ? 'Going on the board as ' + H.name() + '…' :
                    place ? 'You\'d place #' + place + ' on the leaderboard!' : 'This run can go on the leaderboard!';
                headLine.appendChild(cheer);
                step.appendChild(headLine);
                // the button, in the step (back in the row of buttons when the card changes)
                var go = document.createElement('p');
                go.className = 'board-line board-go';
                go.appendChild(submit);
                step.appendChild(go);
                var who = document.createElement('p');
                who.className = 'board-who small';
                who.appendChild(document.createTextNode(''));
                var change = document.createElement('button');
                change.type = 'button';
                change.className = 'link-btn';
                change.textContent = 'Change the name';
                change.onclick = function () { askName(null, true); };
                who.appendChild(change);
                step.appendChild(who);
                status = document.createElement('p');
                status.className = 'submit-status';
                status.setAttribute('aria-live', 'polite');
                status.hidden = true;
                step.appendChild(status);
                // the rest, after the buttons (and the practice link)
                after = document.createElement('div');
                after.className = 'board-after';
                after.setAttribute('role', 'group');
                after.setAttribute('aria-label', 'Your run on the leaderboard');
                autoLine = document.createElement('p');
                autoLine.className = 'board-auto small muted';
                autoLine.hidden = true;
                after.appendChild(autoLine);
                var under = document.getElementById('result-continue') || actionRow;
                if (under) under.insertAdjacentElement('afterend', after); else card.appendChild(after);
                // at the top of the card, under the score: the main thing on it
                var top = card.querySelector('h2');
                if (top) top.insertAdjacentElement('afterend', step); else card.insertBefore(step, card.firstChild);
                if (autoNow) bySelf = true;
                paintWho();
                paintAuto();
                if (!H.name()) askName();
                else if (autoNow) { submit.hidden = true; send(H.name()); }
            }
            return wireRest();
        }
        if (cfg.apiUrl) {
            submit.removeAttribute('target');
            submit.href = '#';
            submit.onclick = function (e) {
                e.preventDefault();
                var name = window.prompt('Name for the leaderboard:', store.get('name', ''));
                if (!name) return;
                store.set('name', name);
                fetch(cfg.apiUrl + '/submit', {
                    method: 'POST', headers: { 'content-type': 'application/json' },
                    body: JSON.stringify({ name: name, code: code })
                }).then(function (r) { return r.json(); }).then(function (out) {
                    HatDash.toast(out.message.replace(/[*`]/g, ''), { kind: out.ok ? 'hat' : 'bad', ms: 8000 });
                    renderLeaderboard();
                }).catch(function () { HatDash.toast('Could not reach the leaderboard.', { kind: 'bad' }); });
            };
            return wireRest();
        }
        // the GitHub-issue referee switched off (js/config.js: issueSubmissions: false):
        // do not send people to open issues nobody will read
        if (cfg.issueSubmissions === false) {
            if (!submit.hidden) {
                submit.hidden = true;
                board.textContent = 'The leaderboard is not taking scores at the moment. The replay code above still proves this one.';
                board.hidden = false;
            }
            return wireRest();
        }
        var tooLong = submitUrl(code, result).length > 7500;
        submit.href = tooLong ? 'https://github.com/' + cfg.repo + '/issues/new?title=' + encodeURIComponent('Score: ' + result.score) : submitUrl(code, result);
        submit.onclick = function () {
            if (tooLong) copy(code, 'That was a long run. Replay code copied: paste it into the issue.');
            // the GitHub phone apps can drop the pre-filled issue text: have the code on the clipboard too
            else if (Runner.touchMode) copy(code, 'Replay code copied too, in case the GitHub app drops it.');
            // the referee works in rounds (see docs/LEADERBOARD.md)
            board.textContent = 'Submit the issue that just opened. The referee picks up new scores about every 10 minutes, ' +
                'comments on your issue, and the board here follows shortly after.';
            board.hidden = false;
        };
        wireRest();

        function wireRest() {
        $('#btn-copy').onclick = function () { copy(code, 'Replay code copied'); };
        // a sandbox run cannot be reproduced on somebody else's sliders
        $('#btn-race').hidden = $('#btn-share').hidden = hideShare;
        // the one share that asks for an answer: the score, and a link that plays the same course against it
        var racing = race && !mode.mismatch && window.HatDashRace;
        $('#btn-race').textContent = racing ? 'Send it back' : 'Challenge a friend to beat ' + result.score;
        var nameRow = $('#race-name-row');
        if (nameRow) nameRow.hidden = hideShare;
        var challengeMore = $('#challenge-more');
        if (challengeMore && hideShare) challengeMore.hidden = true;
        // in a race, Play again plays the same course against the same ghost: say so
        var againWord = $('#btn-again') && $('#btn-again').firstChild;
        if (againWord && againWord.nodeType == 3) againWord.nodeValue = race ? 'Race again' : 'Play again';
        $('#btn-race').onclick = function () {
            var text = racing ? HatDashRace.sendBackText(result.score, race.score) :
                'I ran ' + result.score + ' in Hat Dash 🦄🎩 Can you beat it? Same course, my ghost runs beside you:';
            share('Hat Dash', text, raceUrl(code), 'Copied: your score and a link. Paste it to a friend: it opens the same course with your ghost.');
            // behind the button: a name for the links, and the bare replay code
            var more = $('#challenge-more');
            if (more) more.hidden = false;
        };
        $('#btn-share').onclick = function () {
            var text = 'Hat Dash 🦄🎩 ' + (mode.type == 'daily' ? 'daily ' + mode.day + ' ' : '') + result.score +
                ' points in ' + Math.round(result.durationMs / 1000) + 's' +
                ' (' + categoryLabel() + ')'; // always: which rules a score was made under
            share('Hat Dash', text, raceUrl(code), 'Copied. Paste it somewhere people will be jealous.');
        };
        }
    }

    /**
     * One near goal under the verdict: how far from your best, or this score as the one
     * to beat next time. (The quests on the card and today's twist are the other goals.)
     */
    function paintGoal(result, prevBest, prevGames) {
        var g = $('#result-goal');
        if (!g) return;
        var text = '';
        if (HatDash.runCounts() && !race) {
            if (!prevGames || !prevBest) text = (prevGames ? 'Your best so far. ' : 'Your first run. ') + 'Next goal: beat ' + result.score + '.';
            else if (result.score > prevBest) text = 'Your old best was ' + prevBest + '. Next goal: ' + (Math.floor(result.score / 100) + 1) * 100 + '.';
            else if (result.score == prevBest) text = 'Equal to your best. One point more next time.';
            else text = 'Your best: ' + prevBest + '. ' + (prevBest - result.score + 1) + ' more to beat it.';
        } else if (race && !mode.mismatch && result.score <= race.score) {
            text = (race.score - result.score + 1) + ' more to beat ' + (HatDash.raceName ? HatDash.raceName + '\'s run' : 'the ghost') + '. Same course every time.';
        }
        g.textContent = text;
        g.hidden = !text;
    }

    /**
     * After a short first run: the bot's two minutes show everything a first
     * run never reaches (every year from 2011, the boss), so offer them.
     */
    function paintBotOffer(result, first) {
        var p = $('#result-bot');
        if (!p) return;
        var show = first && result.score < 150 && !race && !HatDash.botRunning && !practiceOn() && knownMod('autopilot');
        p.hidden = !show;
        if (!show) return;
        p.textContent = 'Want to see where it goes? ';
        var a = document.createElement('a');
        a.href = choiceUrl({ mode: 'daily', diff: ['relaxed'], other: ['autopilot'] }) + '&go';
        a.textContent = 'Watch the bot run through every year';
        p.appendChild(a);
        p.appendChild(document.createTextNode(' (about two minutes; take over whenever you like).'));
    }

    /**
     * Once a run has been played (ever, on this device), the intro above the
     * game has said its piece: drop it, so the game sits higher (play.css, ui.css: body.played).
     */
    function markPlayed(atBoot) {
        // (from the next page load: dropping it now would shift the page under the result card)
        if (!atBoot) store.set('played', true);
        else if (store.get('played', false) || stats.games > 0) document.body.classList.add('played');
    }

    // ------------------------------------------------------- the HUD's words
    // The words the game grows as a run goes on (Style, Treats, Shield, a coin,
    // a heart), each said once ever, in a line under the game, the first time
    // the player meets it. The mods only name the moment (HatDash.introduce('style'));
    // the words are here. Page only: the referee and the ghost worker never call it.
    var INTRODUCE = {
        coin: 'A gold coin: jump high to take it. Each gives a shield, slow motion or a double jump, and every 3 make a heart.',
        heart: 'Your heart took that hit, not the run. Gold coins make new ones: every 3 coins, a heart.',
        shield: 'Shield: the next hit is free.',
        style: 'Close one! Near misses in a row build a STYLE combo. Just for show: it never changes the score.',
        treats: 'Treats: sweets on the course. A tally of their own, never part of the score.'
    };
    var introQueue = [], introTimer = 0, introSaid = {};
    HatDash.introduce = function (id) {
        var text = INTRODUCE[id];
        if (!text || introSaid[id]) return; // (called from drawing, every frame: this first)
        introSaid[id] = true;
        var seen = storedMap('introduced');
        if (seen[id] || introQueue.indexOf(id) >= 0) return;
        seen[id] = Date.now();
        store.set('introduced', seen);
        introQueue.push(id);
        if (!introTimer) nextIntro();
    };
    function nextIntro() {
        var box = $('#hud-note');
        var id = introQueue.shift();
        if (!box || !id) { introTimer = 0; if (box) box.classList.remove('on'); return; }
        box.textContent = INTRODUCE[id];
        box.classList.add('on');
        introTimer = setTimeout(nextIntro, 6500);
    }

    // ------------------------------------------------------------------- tips
    // One short tip on the result card at a natural moment, each shown once
    // (remembered in 'tips'), never during a run and never two at a time.
    // Never after the first run (that card is quiet), and never on a card
    // that gets the hat popup (js/ui.js): one thing to read at a time.
    var TIPS = [
        { id: 'challenge', when: function () { return stats.games >= 2 && !race && !$('#btn-race').hidden; },
          text: 'Tip: Challenge a friend copies a link. Whoever opens it races your ghost on this exact course.' },
        { id: 'daily', when: function () { return stats.games >= 3 && mode.type == 'random' && !race; },
          text: 'Tip: Daily (under Course, below) is today\'s course, the same for everybody, under whichever rules you pick, with a board of its own.' },
        { id: 'modes', when: function () { return stats.games >= 6 && mode.type == 'random' && !race; },
          text: function () {
              return classicRules ? 'Tip: Classic getting too fast? Arcade (under Rules) levels the speed off and forgives a brushed tail, so you can see every year.' :
                  'Tip: Continue (under Course) carries on from the year your last run ended in, as practice. And Classic (under Rules) is the 2020 game exactly.';
          } },
        { id: 'wardrobe', when: function () { return stats.games >= 10 && !!$('#hats .hat:not(.locked)'); },
          text: 'Tip: the hats you have earned can go on your profile picture.', link: ['../wardrobe/', 'The Wardrobe'] }
    ];
    function showTip(result) {
        var box = $('#result-tip');
        if (!box) return;
        box.hidden = true;
        if (HatDash.tainted || stats.games < 2) return;
        // the hat popup's turn (once, from the third run on): no tip beside it
        try { if (HatDash.ui && HatDash.ui.hatIntro.due()) return; } catch (e) { }
        var seen = storedMap('tips');
        var tip = TIPS.filter(function (t) { return !seen[t.id]; }).filter(function (t) {
            try { return t.when(result); } catch (e) { return false; }
        })[0];
        if (!tip) return;
        seen[tip.id] = Date.now();
        store.set('tips', seen);
        var text = $('#result-tip-text');
        text.textContent = (typeof tip.text == 'function' ? tip.text() : tip.text) + (tip.link ? ' ' : '');
        if (tip.link) {
            var a = document.createElement('a');
            a.href = tip.link[0];
            a.textContent = tip.link[1];
            text.appendChild(a);
            text.appendChild(document.createTextNode('.'));
        }
        box.hidden = false;
        $('#btn-tip').onclick = function () { box.hidden = true; };
    }

    // ------------------------------------------------------------------ ghost
    // The ghost is somebody's replay, re-simulated in a worker with the same
    // engine, drawn as a translucent unicorn. Same seed => same course.
    var ghost = null;
    HatDash.ghost = function () { return ghost; }; // the live gap reads it (js/race.js)

    function loadGhost(code, label) {
        if (!window.Worker) return;
        var w;
        try { w = new Worker('js/ghost-worker.js'); } catch (e) { return; }
        w.onmessage = function (e) {
            if (e.data && e.data.ok && e.data.trace) {
                ghost = { trace: e.data.trace, points: e.data.points, score: e.data.score, label: label };
            } else if (e.data && !e.data.ok) {
                HatDash.toast('That replay does not verify: ' + e.data.reason, { kind: 'bad', ms: 8000 });
            }
            w.terminate();
        };
        w.onerror = function () { w.terminate(); };
        w.postMessage({ code: code, trace: true });
    }

    function drawGhost(ctx, r) {
        if (!ghost || !r.runActive && !r.crashed) return;
        var i = r.tick * 2;
        if (i >= ghost.trace.length) return;
        var T = Runner.internals.Trex;
        var ducking = ghost.trace[i + 1];
        var frames = ducking ? T.animFrames.DUCKING.frames : T.animFrames.RUNNING.frames;
        var sx = r.spriteDef.TREX.x + frames[(r.tick >> 3) & 1];
        var w = ducking ? T.config.WIDTH_DUCK : T.config.WIDTH;
        ctx.save();
        ctx.globalAlpha = 0.3;
        ctx.drawImage(Runner.imageSprite, sx, r.spriteDef.TREX.y, w, T.config.HEIGHT,
            r.tRex.xPos, ghost.trace[i], w, T.config.HEIGHT);
        ctx.restore();
    }

    /** Ask the worker whether our own run verifies (the 2020 console line, for real this time). */
    function selfCheck(code) {
        if (!window.Worker) return;
        var w;
        try { w = new Worker('js/ghost-worker.js'); } catch (e) { return; }
        var selfInflicted = !!HatDash.tainted; // the player typed a cheat or pressed an exhibit: they know
        w.onmessage = function (e) {
            var suspect = !(e.data && e.data.ok);
            // the line Hat Dash printed after every game from 22 Dec 2020
            console.log(new Date().toISOString() + ' | Is Game Suspect | ' + suspect +
                (e.data && e.data.reason ? ' | ' + e.data.reason : ''));
            if (suspect && selfInflicted) {
                // no scolding for a cheat the player chose: say what the referee does, kindly
                HatDash.toast('The referee replayed it without your cheat and got a different game: ' +
                    'fun to try, it just cannot go on a leaderboard.', { ms: 7000 });
            } else if (suspect) {
                HatDash.toast('The referee re-ran that game and disagrees: ' + (e.data && e.data.reason) +
                    '. Is Game Suspect | true', { kind: 'bad', ms: 9000 });
            }
            if (suspect) {
                // a run the referee rejects (a cheat-museum exhibit, say) is not a personal best
                stats.top = stats.top.filter(function (g) { return g.code !== code; });
                var cat = category();
                stats.bests[cat] = stats.top.filter(function (g) { return g.category == cat; })
                    .reduce(function (m, g) { return Math.max(m, g.score); }, 0);
                stats.best = stats.bests[cat];
                store.set('stats', stats);
                renderStats();
                Runner.emit('suspect', e.data, code);
            }
            w.terminate();
        };
        w.postMessage({ code: code });
    }

    // ------------------------------------------------------------ leaderboard
    var boardData = null; // the last scores.json we managed to load

    /*
     * Hosted mode: a run the referee has just verified and placed is on the
     * board at once, but the public file (scores.json) is published only every
     * few minutes. Until it shows there, this page shows the player's own row,
     * marked pending (kept for 30 minutes, so a reload keeps it too).
     */
    var PENDING_MS = 30 * 60000;
    function pendingRows() {
        var rows = store.get('pendingRows', []);
        return (Array.isArray(rows) ? rows : []).filter(function (p) {
            return p && typeof p.user == 'string' && typeof p.score == 'number' && Date.now() - p.at < PENDING_MS;
        });
    }
    function addPending(name, result) {
        var cat = boardCategory(), day = null, now = Date.now();
        [utcDay(new Date(now)), utcDay(new Date(now - 86400000))].forEach(function (d) {
            if (!day && hosted() && (result.seed >>> 0) === HatDash.hosted.dailySeed(d)) day = d;
        });
        var rows = pendingRows().filter(function (p) { return !(sameBoard(p.cat, cat) && p.user.toLowerCase() == name.toLowerCase() && p.score <= result.score); });
        rows.push({ user: name, score: result.score, seconds: Math.round(result.durationMs / 10) / 100, cat: cat, day: day, at: now,
            touch: !!(window.Runner && Runner.touchMode) });
        store.set('pendingRows', rows.slice(-10));
        if (boardData) paintLeaderboard(boardData);
        // and look again once the public board has had time to update
        setTimeout(renderLeaderboard, 11 * 60000);
    }
    /**
     * One leaderboard. The published file keeps a keyboard list and a touch-screen list for
     * each set of rules (a touch course has no low pennants: boardCategory). The page shows
     * them as one: best score first, a name's better row only, each row saying how it was
     * played (row.touch). Copies: the published rows are not changed.
     */
    /** the same board? (a row saved before the boards became one may still name the touch list) */
    function sameBoard(a, b) { return String(a).replace(/@touch$/, '') == String(b).replace(/@touch$/, ''); }
    function oneBoard(group, cat) {
        var base = String(cat).replace(/@touch$/, ''), out = [], seen = {};
        [[base, false], [base + '@touch', true]].forEach(function (p) {
            var l = group && group[p[0]];
            (Array.isArray(l) ? l : []).forEach(function (s) {
                if (!s) return;
                var c = {}, k;
                for (k in s) c[k] = s[k];
                c.touch = p[1] || s.touch === true; // (one list on the server: the row says so itself)
                out.push(c);
            });
        });
        // (stable: ties keep each list's order.) The bot league ranks by fewest inputs, not by score
        var inputs = function (e) { return typeof e.inputs == 'number' ? e.inputs : Infinity; };
        out.sort(isBotCategory(base) ? function (a, b) { return inputs(a) - inputs(b); } :
            function (a, b) { return (Number(b.score) || 0) - (Number(a.score) || 0); });
        return out.filter(function (s) {
            var key = String(s.user).toLowerCase();
            if (seen[key]) return false;
            seen[key] = 1;
            return true;
        });
    }
    /** a list from scores.json with this player's pending row in its place (a copy) */
    function withPending(list, cat, day) {
        var mine = pendingRows().filter(function (p) { return sameBoard(p.cat, cat) && (day ? p.day == day : true); });
        if (!mine.length) return list;
        list = list.slice();
        mine.forEach(function (p) {
            var key = p.user.toLowerCase(), i;
            for (i = 0; i < list.length; i++) if (list[i] && String(list[i].user).toLowerCase() == key) break;
            if (i < list.length && (Number(list[i].score) || 0) >= p.score) return; // published (or better already)
            if (i < list.length) list.splice(i, 1);
            var row = { user: p.user, score: p.score, seconds: p.seconds, pending: true, touch: p.touch === true || /@touch$/.test(p.cat) };
            for (i = 0; i < list.length && (Number(list[i] && list[i].score) || 0) >= p.score; i++);
            list.splice(i, 0, row);
        });
        return list;
    }

    function renderLeaderboard() {
        var box = $('#leaderboard');
        if (!box) return;
        var published = function () {
            return fetch(cfg.leaderboardUrl, { cache: 'no-cache' }).then(function (r) {
                if (!r.ok) throw new Error(r.status);
                return r.json();
            });
        };
        // hosted: the list straight from the server (a minute old at most); the published
        // file, some ten minutes behind, when the server does not answer or Ranked is off
        var live = hosted() && HatDash.hosted.liveBoard;
        (live ? live().catch(published) : published()).then(function (data) {
            boardData = data;
            if (hosted()) HatDash.hosted.noteBoard(data);
            paintLeaderboard(data);
        }).catch(function (err) {
            // (anything that goes wrong lands here: say so in the console, for whoever looks)
            try { console.warn('Hat Dash: the leaderboard could not be shown:', err); } catch (e) { }
            // a phone on a weak signal, a file that is being replaced: try once more, quietly, before saying so
            if (!boardRetried) { boardRetried = true; setTimeout(renderLeaderboard, 4000); return; }
            box.textContent = 'The leaderboard could not be loaded just now. ';
            var again = document.createElement('button');
            again.type = 'button';
            again.className = 'link-btn';
            again.textContent = 'Try again';
            again.onclick = function () { box.textContent = 'Loading…'; renderLeaderboard(); };
            box.appendChild(again);
            // the reason, small: somebody reporting this can read it out
            var why = document.createElement('span');
            why.className = 'muted small';
            why.textContent = ' (' + String(err && (err.message || err.name) || err).slice(0, 80) + ')';
            box.appendChild(why);
        });
    }
    var boardRetried = false;

    function paintLeaderboard(data) {
        var box = $('#leaderboard');
        if (!box) return;
        box.textContent = '';
        var cat = boardCategory();
        // in words ("Arcade rules"), not the mod's id ("relaxed")
        var label = categoryLabel();
        var list = function (x) { return Array.isArray(x) ? x : []; };
        var lazy = isBotCategory(cat);
        var day = utcDay();
        var lists = lazy ? [
            // the bot league: today's course first, ranked by fewest inputs
            ['The Lazy League (bot league) · ' + day + ' · fewest inputs', oneBoard((data.daily || {})[day], cat)],
            ['Fewest inputs, any day · ' + label, oneBoard(data.top, cat)]
        ] : [['Top scores · ' + label, hosted() ? withPending(oneBoard(data.top, cat), cat, null) : oneBoard(data.top, cat)],
            ['Daily course · ' + day, hosted() ? withPending(oneBoard((data.daily || {})[day], cat), cat, day) : oneBoard((data.daily || {})[day], cat)]];
        if (lazy) {
            var rule = document.createElement('p');
            rule.className = 'muted small';
            rule.textContent = 'Bots run today\'s daily course and must last the full ten minutes; the fewest jumps and ducks wins ' +
                '(counted from the verified replay), ties to whoever was first. The built-in autopilot is the baseline to beat. ';
            var how = document.createElement('a');
            how.href = 'https://github.com/' + cfg.repo + '/blob/main/docs/LEADERBOARD.md#the-bot-league-the-lazy-league';
            how.textContent = 'Write your own bot';
            rule.appendChild(how);
            box.appendChild(rule);
        }
        lists.forEach(function (l) {
            var h = document.createElement('h3');
            h.textContent = l[0];
            box.appendChild(h);
            if (!l[1].length) {
                var p = document.createElement('p');
                p.className = 'muted';
                // no "it could be you" while the GitHub referee is switched off (js/config.js)
                p.textContent = cfg.issueSubmissions === false && !cfg.apiUrl && !hosted() ?
                    'Nobody yet: the leaderboard is not taking scores at the moment.' : 'Nobody yet. It could be you.';
                box.appendChild(p);
                return;
            }
            var ol = document.createElement('ol');
            l[1].slice(0, 10).forEach(function (s) {
                var li = document.createElement('li');
                // the unicorn, wearing the hat the referee proved this run earned (js/board-hats.js)
                if (HatDash.boardHat) { try { li.appendChild(HatDash.boardHat(s)); } catch (e) { } }
                var a = document.createElement('a');
                if (cfg.apiUrl || hosted()) { // typed names, not GitHub logins
                    li.appendChild(document.createTextNode(s.user));
                    // hosted: an optional profile link, only in the form js/links.js rebuilds
                    var pl = hosted() && window.HatDashLinks ? HatDashLinks.safe(s.link) : null;
                    if (pl) {
                        var la = document.createElement('a');
                        la.href = pl.link;
                        la.rel = 'nofollow ugc noopener noreferrer';
                        la.target = '_blank';
                        la.className = 'board-link';
                        la.textContent = pl.site;
                        la.title = pl.label + ' (the player\'s own link)';
                        li.appendChild(document.createTextNode(' '));
                        li.appendChild(la);
                    }
                } else {
                    a.href = 'https://github.com/' + encodeURIComponent(s.user);
                    a.textContent = s.user;
                    li.appendChild(a);
                }
                li.appendChild(document.createTextNode(lazy && typeof s.inputs == 'number'
                    ? ' ' + s.inputs + ' inputs (' + s.score + ' points) ' : ' ' + s.score + ' in ' + s.seconds + 's '));
                if (!lazy && typeof s.touch == 'boolean') {
                    // one leaderboard for keyboards and touch screens: each row says which
                    var dev = document.createElement('span');
                    dev.className = 'board-device muted small';
                    dev.textContent = s.touch ? 'touch ' : 'keyboard ';
                    dev.title = s.touch ? 'Played on a touch screen (no low pennants to duck)' : 'Played on a keyboard (with low pennants to duck)';
                    li.appendChild(dev);
                }
                if (s.pending) {
                    li.className = 'board-pending';
                    var tag = document.createElement('span');
                    tag.className = 'pending-tag';
                    tag.textContent = 'pending';
                    tag.title = 'Verified just now: the public board shows it within about 10 minutes';
                    li.appendChild(tag);
                }
                if (s.code) {
                    var ra = document.createElement('a');
                    ra.href = raceUrl(s.code);
                    ra.textContent = 'race';
                    ra.className = 'muted';
                    li.appendChild(ra);
                }
                ol.appendChild(li);
            });
            box.appendChild(ol);
        });
        if (data.whiteHats && data.whiteHats.length) {
            var h = document.createElement('h3');
            h.textContent = 'White Hat Hall of Fame';
            box.appendChild(h);
            var p = document.createElement('p');
            p.textContent = data.whiteHats.map(function (w) { return w.user; }).join(' · ');
            box.appendChild(p);
        }
    }

    // ------------------------------------------------------------- the cheats
    var BAN_MS = 24 * 3600 * 1000;

    /** The ban in force, if any: { until, reason } (stored in 'ban'). */
    function activeBan() {
        var b = store.get('ban', null);
        return b && b.until > Date.now() ? b : null;
    }

    function caughtCheating(reason) {
        var bans = store.get('bans', []);
        if (!Array.isArray(bans)) bans = [];
        bans.push({ at: Date.now(), reason: reason });
        store.set('bans', bans.slice(-20));
        // a museum exhibit is a demonstration: that ban ends with a reload, as it
        // always did. A real attempt sits out a day (2020 was rather longer).
        // So is a run already marked as not counting (the FASTESTGUN trap code in
        // cheats.js): the game invited that one, so it does not cost a day.
        var museum = (HatDash.enabledMods || []).indexOf('cheat-museum') >= 0 || !!HatDash.tainted;
        var ban = museum ? null : { until: Date.now() + BAN_MS, reason: reason };
        if (ban) store.set('ban', ban);
        console.log('you are now banned. message from the server: there is no server any more, but: ' + reason);
        showCaught(reason, ban);
    }

    function showCaught(reason, ban) {
        var game = $('#hd');
        game.textContent = '';
        var h1 = document.createElement('h1');
        h1.textContent = 'You have been caught cheating and your scores are now banned from the leaderboard';
        var h3 = document.createElement('h3');
        var a = document.createElement('a');
        a.href = cfg.rickroll;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        a.textContent = 'See here for more info';
        h3.appendChild(a);
        var p = document.createElement('p');
        p.className = 'muted';
        p.textContent = 'Reason on file: "' + reason + '". ' + (ban ?
            '(It is 2026: the ban lifts on ' + new Date(ban.until).toLocaleString() + ', 24 hours after it began. In 2020 it lasted rather longer.)' :
            '(A demonstration: this ban lasts until you reload the page. A real attempt sits out 24 hours.)');
        game.appendChild(h1);
        game.appendChild(h3);
        game.appendChild(p);
        if (!ban) {
            var again = document.createElement('p');
            var reload = document.createElement('a');
            reload.href = location.pathname + location.search;
            reload.className = 'btn';
            reload.textContent = 'Reload and play again';
            again.appendChild(reload);
            game.appendChild(again);
        }
    }

    // ------------------------------------------------------------------- boot
    function boot() {
        var $currentScore = $('.js-current-score');
        var $highScore = $('.js-high-score');
        var $highScoreContainer = $('.js-high-score-container');
        var lastScoreText = '';

        var touchScreen = !!(window.matchMedia && window.matchMedia('(hover: none) and (pointer: coarse)').matches);
        Runner.touchMode = race ? race.touchMode : touchScreen;
        // copy and controls for fingers (play.css: .touch-only / .kbd-only)
        document.body.classList.toggle('touch', touchScreen);
        Runner.muted = store.get('muted', false);

        // in sorted order, like the referee: the order mods are switched on in is
        // the order their hooks run in, and two gameplay mods can depend on it
        // (?mods=hard-hat,crescendo did not verify, crescendo,hard-hat did)
        wantedMods.concat(defaultMods).sort().forEach(function (id) {
            if (HatDash.mods[id]) {
                try { HatDash.enableMod(id); } catch (e) { console.error(e); }
            }
        });
        // the 2020 checks cannot tell a gameplay mod from a cheat (fair enough)
        if (HatDash.gameplayMods().length) Runner.antiCheat = false;
        syncBest(); // personal bests are per set of rules

        Runner.seedProvider = function () {
            // hosted: ranked courses come from the server (js/hosted.js); only the seed changes
            if (hosted() && (mode.type == 'random' || mode.type == 'daily')) return HatDash.hosted.takeSeed();
            // the page was left open past midnight UTC: today's course, not yesterday's
            if (mode.type == 'daily' && utcDay() != mode.day) {
                mode.day = utcDay();
                mode.seed = HatDash.dailySeed(mode.day);
                mode.label = 'Daily course ' + mode.day;
                paintModeLabel();
                ghost = null; // yesterday's best ran yesterday's course
                HatDash.toast('It is ' + mode.day + ' in UTC now: a new daily course.', { ms: 6000 });
            }
            return mode.type == 'random' ? null : mode.seed;
        };

        var hiBefore = 0; // the engine's high score before this run
        Runner.on('gameOver', function (result, r) {
            result.mods = HatDash.gameplayMods();
            var code = Sim.encode(result);
            HatDash.lastCode = code;
            var prevBest = stats.best || 0, prevGames = stats.games;
            if (HatDash.runCounts()) {
                recordGame(result, code);
            } else if (r && r.distanceMeter) {
                // the bot's run, or practice: the high score on the game stays where it was
                r.highestScore = hiBefore;
                r.distanceMeter.setHighScore(hiBefore);
                var hiWas = Math.max(hiBefore > 0 ? r.distanceMeter.getActualDistance(hiBefore) : 0, stats.best || 0);
                if (hiWas > 0) $highScore.textContent = hiWas;
                else $highScoreContainer.style.visibility = 'hidden';
            }
            notePracticePoint(result);
            markPlayed();
            renderModes(); // Continue now knows where this run stopped
            renderStats();
            showResult(result, code, prevBest, prevGames);
            showTip(result);
            var sr = $('#sr-status');
            if (sr) sr.textContent = 'Game over. Score ' + result.score + '. ' + ($('#result-verdict').textContent || '');
            if (!unranked()) selfCheck(code);
        });
        Runner.on('beginRun', function (r) {
            $('#result').hidden = true;
            document.body.classList.remove('paused');
            hiBefore = r.highestScore || 0;
            // (after the mods' beginRun hooks: a practice run's start is in place)
            yearSpeeds = {};
            yearSpeeds[eraStep(r)] = r.currentSpeed;
            if (practiceOn()) {
                paintModeLabel();
                // Through the years started the run in the start year; jump
                // straight to the year a practice run starts in (no fade)
                try { if (lookOn() && HatDash.timeMachine.setActive) HatDash.timeMachine.setActive(true); } catch (e) { }
            }
        });
        Runner.on('tick', function (r) {
            if (!r.runActive) return;
            var k = eraStep(r);
            if (!(k in yearSpeeds)) yearSpeeds[k] = r.currentSpeed;
        });
        Runner.on('pause', function () { document.body.classList.add('paused'); });
        Runner.on('resume', function () { document.body.classList.remove('paused'); });
        Runner.on('cheat', caughtCheating);
        Runner.on('draw', drawGhost);

        // ?parole: the escape hatch for demos
        if (params.has('parole') && store.get('ban', null)) {
            store.set('ban', null);
            HatDash.toast('Paroled. Behave.', { kind: 'hat' });
        }
        var ban = activeBan();
        if (ban) {
            // still sitting out yesterday's attempt: no game until it lifts
            showCaught(ban.reason, ban);
            $('#mode-label').textContent = mode.label;
            renderModes();
            renderStats();
            renderModPicker();
            renderLeaderboard();
            pageReady();
            return;
        }

        new Runner('.interstitial-wrapper', null, {
            setCurrentScore: function (score) {
                if (score !== lastScoreText) {
                    $currentScore.textContent = score;
                    lastScoreText = score;
                }
                return true;
            },
            setHighScore: function (score) {
                // the same number as the result card's "Your best": the best ever under
                // these rules, not only this page's (the engine's own is per page load)
                score = Math.max(Number(score) || 0, stats.best || 0);
                if (score > 0) {
                    $highScore.textContent = score;
                    $highScoreContainer.style.visibility = 'visible';
                }
                return true;
            }
        });

        if (stats.best > 0) {
            $highScore.textContent = stats.best;
            $highScoreContainer.style.visibility = 'visible';
        }
        markPlayed(true);

        var started = false;
        function start() {
            if (started) return;
            started = true;
            $('.js-start').hidden = true;
            $('.scores').style.visibility = 'visible';
            // a phone on its side: bring the whole game on screen
            if (touchScreen && window.matchMedia && matchMedia('(orientation: landscape) and (max-height: 500px)').matches) {
                try { $('#hd').scrollIntoView({ block: 'start' }); } catch (e) { }
            } else {
                // started with Space while reading further down the page: bring the game back
                try {
                    var box = $('.interstitial-wrapper').getBoundingClientRect();
                    if (box.top < 0 || box.bottom > window.innerHeight) $('#hd').scrollIntoView({ block: 'center' });
                } catch (e) { }
            }
        }
        // Play again after a run that made the board (its card may have scrolled the game up): bring the game back
        Runner.on('beginRun', function () {
            try {
                if (document.fullscreenElement) return;
                var box = $('.interstitial-wrapper').getBoundingClientRect();
                if (box.top < 0) $('#hd').scrollIntoView({ block: 'start' });
            } catch (e) { }
        });
        document.addEventListener('keydown', function (e) {
            if ((e.keyCode == 32 || e.keyCode == 38) && !/^(INPUT|TEXTAREA|SELECT|BUTTON|A)$/.test(e.target.tagName)) start();
        });
        // only a press that reaches the game starts it (the score row above it does not)
        function startFrom(e) { if (e.target && e.target.closest && e.target.closest('.runner-container')) start(); }
        $('.interstitial-wrapper').addEventListener('touchstart', startFrom, { passive: true });
        $('.interstitial-wrapper').addEventListener('mousedown', startFrom);

        // touch: a big pad under the game for one-thumb play (2020's whole
        // screen was the button). It feeds the runner exactly what a touch on
        // the game would: same inputs, same replay.
        if (touchScreen && Runner.instance_ && $('#hd')) {
            var pad = document.createElement('div');
            pad.className = 'jump-pad';
            pad.setAttribute('aria-hidden', 'true');
            pad.textContent = 'tap here to jump · swipe down to drop';
            // upright, the game is a strip: sideways it is twice the size (shown upright only, ui.css)
            var side = document.createElement('span');
            side.className = 'pad-sideways';
            side.textContent = 'turn sideways for a bigger game';
            pad.appendChild(side);
            $('.interstitial-wrapper').insertAdjacentElement('afterend', pad);
            ['touchstart', 'touchend', 'touchcancel', 'touchmove'].forEach(function (t) {
                pad.addEventListener(t, function (e) {
                    var r = Runner.instance_;
                    if (!r || !r.containerEl || !r.containerEl.isConnected) return;
                    if (t == 'touchstart') start();
                    r.handleEvent(e);
                }, { passive: false });
            });
        }
        // ?go: the landing page's Space (or its big button) asked for a run, so
        // start one now, as that Space would have here. Only for an ordinary
        // run: a race has its intro, the bot plays itself, a dialog or a door
        // comes first. The address loses ?go, so a reload or Back just waits.
        if (params.has('go')) {
            try {
                var gp = new URLSearchParams(location.search);
                gp['delete']('go');
                var gq = gp.toString().replace(/=(&|$)/g, '$1').replace(/%2C/g, ',');
                history.replaceState(history.state, '', location.pathname + (gq ? '?' + gq : '') + location.hash);
            } catch (e) { }
            var goTries = 0;
            (function go() {
                var r = Runner.instance_;
                // (with the bot on, the same Space sets it running: "Watch the bot" from the result card)
                if (race) return;
                if (!r || !r.tRex) { if (++goTries < 120) requestAnimationFrame(go); return; }
                if (started || r.playing || r.crashed || r.banned || document.querySelector('dialog[open]')) return;
                start();
                // the engine's own Space: one jump input, so the run and its replay begin exactly as a key press would
                r.onKeyDown({ type: 'keydown', keyCode: 32, target: document.body, cancelable: false, preventDefault: function () { } });
            })();
        }
        // a <summary> clicked with a mouse keeps the focus, and then Space
        // would open or close it instead of jumping: give the keys back
        document.addEventListener('click', function (e) {
            var s = e.detail > 0 && e.target && e.target.closest && e.target.closest('summary');
            if (s && s.blur) s.blur();
        });
        if (modTrouble.length) {
            HatDash.toast('Could not load ' + (modTrouble.length > 1 ? 'these mods: ' : 'the mod ') + modTrouble.join(', ') +
                '. Playing without ' + (modTrouble.length > 1 ? 'them' : 'it') + '.', { kind: 'bad', ms: 9000 });
        }
        if (HatDash.badRaceLink) {
            HatDash.toast('That race link is damaged (cut short when it was copied, perhaps), so this is an ordinary course. ' +
                'Ask for the link again.', { kind: 'bad', ms: 9000 });
        }
        // (a ghost made with a keyboard on a touch screen: the banner above the game says so, paintRaceBanner)

        // "What is all this?" is a <details>: a link to it opens it
        function openAbout() { var d = $('#about'); if (d && location.hash == '#about') d.open = true; }
        window.addEventListener('hashchange', openAbout);
        document.addEventListener('click', function (e) {
            var a = e.target && e.target.closest && e.target.closest('a[href="#about"]');
            if (a && $('#about')) $('#about').open = true;
        });
        openAbout();

        // mode + sound controls (Keyboard shortcuts is built by js/ui.js in the
        // View row, with Size: it belongs with Sound, under Extras)
        renderModes();
        // the museum is this page with a mod on: the site nav should point at "Cheat museum", not "Play"
        if ((HatDash.enabledMods || []).indexOf('cheat-museum') >= 0) {
            var navLinks = document.querySelectorAll('header.site nav a');
            for (var ni = 0; ni < navLinks.length; ni++) {
                var isMuseum = /museum\/$/.test(navLinks[ni].getAttribute('href') || '');
                navLinks[ni].classList.toggle('current', isMuseum);
                if (isMuseum) navLinks[ni].setAttribute('aria-current', 'page'); else navLinks[ni].removeAttribute('aria-current');
            }
        }
        var keysBtn = $('#btn-keys'), extras = $('#extra-items');
        if (keysBtn && extras) extras.appendChild(keysBtn);
        var mute = $('#btn-mute');
        function paintMute() { mute.textContent = Runner.muted ? 'Sound: off' : 'Sound: on'; }
        mute.onclick = function () { Runner.muted = !Runner.muted; store.set('muted', Runner.muted); paintMute(); mute.blur(); };
        paintMute();
        var lookBtn = $('#btn-look');
        if (lookBtn) lookBtn.onclick = function () { HatDash.setLook(!lookOn()); lookBtn.blur(); };
        // the result card's Play again: what Space (or a tap on the game) does after a crash
        var again = $('#btn-again');
        if (again) again.onclick = function () {
            again.blur();
            var r = Runner.instance_;
            if (r && r.crashed && !r.banned) r.restart();
        };
        paintRaceBanner();
        paintLook();

        if (race) {
            loadGhost(params.get('race'), 'ghost');
        } else if (mode.type == 'daily') {
            var mine = storedMap('daily')[dailyKey(mode.day)];
            if (mine && typeof mine.code == 'string') loadGhost(mine.code, 'your best today');
        }

        renderStats();
        renderModPicker();
        renderLeaderboard();
        Runner.emit('ready', Runner.instance_);
        pageReady();
    }

    /**
     * The page is ready: js/boot.js held the game's space (and said "Loading the game")
     * until now. The game is drawn once the sprite sheet has loaded (engine.js loadImages).
     */
    function pageReady() {
        var root = document.documentElement;
        var done = function () { root.classList.remove('hd-loading', 'hd-pre-big'); };
        var img = window.Runner && Runner.imageSprite;
        if (img && !img.complete) { img.addEventListener('load', done); img.addEventListener('error', done); } else done();
    }

    /**
     * A challenge link, as the friend receives it: say at once what it is, above the game,
     * in place of the general intro line.
     */
    function paintRaceBanner() {
        if (!race) return;
        var intro = $('.intro');
        if (!intro) return;
        intro.textContent = '';
        intro.className = 'intro race-banner';
        var b = document.createElement('strong');
        var who = HatDash.raceName; // the name the sender typed, if any (js/race.js)
        b.textContent = mode.mismatch ? '🏁 ' + (who ? who + '\'s' : 'A friend\'s') + ' run to race: ' + race.score + ' points.' :
            '🏁 ' + (who || 'A friend') + ' ran ' + race.score + ' points. Can you beat it?';
        intro.appendChild(b);
        intro.appendChild(document.createTextNode(' ' + (mode.mismatch ?
            'They played on a keyboard, so on a touch screen it is just for fun.' :
            'Same course, and their ghost runs beside you.') + ' '));
        var a = document.createElement('a');
        a.href = location.pathname;
        a.textContent = 'Or play your own game';
        intro.appendChild(a);
        var go = $('.js-start .kbd-only'), tgo = $('.js-start .touch-only');
        if (go) go.textContent = 'Press Space to race';
        if (tgo) tgo.textContent = 'Tap the game to race';
    }

    function whenReady(fn) {
        if (document.readyState == 'loading') document.addEventListener('DOMContentLoaded', fn);
        else fn();
    }

    whenReady(function () {
        loadMods().then(boot);
    });
})();
