/*
 * Hat Dash - cheat codes.
 *
 * In 2020 the Konami code on the Winter Bash homepage was a back door into
 * Hat Dash. In 2026 it opens a cheat console instead, and there are more
 * codes to find: type them anywhere on the play page (not in a text box).
 * The full list is in CHEATS.md (spoilers).
 *
 * The rules this file keeps:
 *   - A code that changes the game sets HatDash.tainted the moment it takes
 *     effect. The page and the hats skip a tainted run: it is not recorded,
 *     cannot be submitted and earns nothing.
 *   - Gameplay codes last for one run. When the run ends everything they
 *     changed is put back, and the next beginRun starts from a clean engine
 *     (the 2020 checks restored, HatDash.tainted cleared), so the next run
 *     verifies like any other.
 *   - While a gameplay code is on, the 2020 client checks (Runner.antiCheat)
 *     are switched off for that run, so the code is usable. Except for one
 *     code, which leaves them armed on purpose.
 *   - Cosmetic codes only draw. They never touch the run, never call
 *     Runner.rng (Math.random only), and never taint.
 *   - Typed letters are not game keys. The Konami code is arrows, which also
 *     jump and duck: that is tradition.
 *   - Nothing at all happens headless (verifier, ghost worker).
 *
 * Debugging from the console:
 *   HatDash.cheats.enter('konami')     // or any code, as typed
 *   HatDash.cheats.state()
 */
(function (root) {
    'use strict';

    if (root.HATDASH_HEADLESS || !root.document || !root.Runner || typeof root.Runner.on != 'function') return;

    var HatDash = root.HatDash = root.HatDash || {};
    var Runner = root.Runner;
    var doc = root.document;
    var STORE_KEY = 'cheats';
    var TAINT_NOTE = 'Cheat code used: this run does not count.';
    var MUSEUM_NOTE = 'Museum exhibit used: this run does not count.';
    var SCORE_TO_DISTANCE = 40; // DistanceMeter COEFFICIENT is 0.025

    // ---------------------------------------------------------------- storage
    var memory = {};
    function load() {
        var v = null;
        try { v = HatDash.store ? HatDash.store.get(STORE_KEY, null) : memory[STORE_KEY]; } catch (e) { }
        if (!v || typeof v != 'object') v = {};
        if (!v.found || typeof v.found != 'object') v.found = {};
        v.clues = !!v.clues;
        v.console = !!v.console;
        return v;
    }
    function save() {
        try {
            if (HatDash.store) HatDash.store.set(STORE_KEY, saved);
            else memory[STORE_KEY] = saved;
        } catch (e) { }
    }
    var saved = load();

    function toast(text, kind, ms) {
        try { if (HatDash.toast) HatDash.toast(text, { kind: kind, ms: ms }); } catch (e) { }
    }
    function award(id) {
        try { if (HatDash.hats) HatDash.hats.award(id); } catch (e) { }
    }

    // -------------------------------------------------------------- the run
    function runner() { return Runner.instance_ || null; }
    function running(r) {
        r = r || runner();
        return !!(r && r.runActive && !r.crashed && !r.banned);
    }
    function score(r) {
        try { return r.distanceMeter.getActualDistance(Math.ceil(r.distanceRan)); } catch (e) { return 0; }
    }

    var run = {
        cheats: {},       // id -> undo function, gameplay codes active in this run
        tainted: false,   // a code of ours tainted this run
        savedAnti: null,  // Runner.antiCheat before we touched it ({v: bool}), null if untouched
        trap: null,       // the trap, while it is springing
        best: 0           // the engine's high score when the run began
    };
    var armed = {};       // id -> true: gameplay codes waiting for the next run
    var armedCount = 0;
    var pendingReload = false;

    function syncAnti() {
        if (!run.savedAnti) run.savedAnti = { v: Runner.antiCheat };
        Runner.antiCheat = run.trap ? true : false;
    }
    function restoreAnti() {
        if (run.savedAnti) Runner.antiCheat = run.savedAnti.v;
        run.savedAnti = null;
    }

    function taint() {
        HatDash.tainted = true;
        HatDash.taintNote = TAINT_NOTE;
        run.tainted = true;
        syncAnti();
    }

    function undoAll() {
        Object.keys(run.cheats).forEach(function (id) {
            try { run.cheats[id](); } catch (e) { console.error(e); }
        });
        run.cheats = {};
        run.trap = null;
        renderConsole();
    }

    // ---------------------------------------------------------- flourishes
    var flourishes = [];  // banners on the canvas
    var sparks = [];      // little bursts around the unicorn
    var drops = [];       // hat rain
    var bubble = null;    // { text, t }
    var frame = 0;

    function flourish(title, sub) {
        flourishes = [{ title: title, sub: sub || '', t: 0, life: 130 }]; // the newest one wins
        var r = runner(), x = 60, y = 110;
        if (r && r.tRex) { x = r.tRex.xPos + 37; y = r.tRex.yPos + 20; }
        for (var i = 0; i < 18; i++) {
            var a = Math.random() * Math.PI * 2, v = 1 + Math.random() * 2.5;
            sparks.push({ x: x, y: y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 1, t: 0,
                life: 30 + Math.random() * 25, hue: Math.floor(Math.random() * 360) });
        }
        if (sparks.length > 120) sparks.splice(0, sparks.length - 120);
    }

    // look: drawn-only changes to the unicorn (cosmetic)
    var look = { scale: 1, prism: false, disco: false, rain: false };

    // -------------------------------------------------------------- the codes
    // kind: 'cosmetic' (never taints), 'gameplay' (taints the run, 2020 checks
    // off for it), 'trap' (taints the run, 2020 checks left armed).
    // toggle: typing it again switches it off. once: does something and is done.
    var CODES = [
        {
            id: 'konami', seq: ['up', 'up', 'down', 'down', 'left', 'right', 'left', 'right', 'B', 'A'],
            label: '↑ ↑ ↓ ↓ ← → ← → B A', kind: 'cosmetic', once: true,
            what: 'Opens this console and finds the back door: the first step towards the Defender of the Unicorn hat.',
            hint: 'The oldest code in the book.',
            clue: 'Up, up, down, down, left, right, left, right, B, A.',
            run: function () {
                award('defender-of-the-unicorn');
                openConsole(true);
                flourish('↑↑↓↓←→←→BA', 'cheat console unlocked');
            }
        },
        {
            id: 'locked', word: 'LOCKED', kind: 'gameplay', toggle: true,
            what: 'Invincible: hats bounce off you, like comments off a locked post.',
            hint: 'What a moderator does to a post nobody may touch.',
            clue: '6 letters: L _ _ _ _ D',
            start: function (r) {
                var veto = Runner.on('crash', function () { return false; });
                look.locked = true;
                return function () { Runner.off('crash', veto); look.locked = false; };
            },
            on: ['Post locked', 'nothing can touch you'], off: ['Unlocked', 'hats hurt again']
        },
        {
            id: 'gowild', word: 'GOWILD', kind: 'gameplay', toggle: true,
            what: 'Low gravity: the unicorn is released (not quite all the way) back into the wild.',
            hint: 'Where Zoe sent the unicorn in December 2020. Go there.',
            clue: '6 letters: G O _ _ _ _',
            start: function (r) {
                var c = r.tRex.config, before = c.GRAVITY, mine = 0.2;
                c.GRAVITY = mine;
                // only put it back if it is still ours: after the next beginRun
                // the engine has rolled a fresh value, which must be left alone
                return function () { if (c.GRAVITY === mine) c.GRAVITY = before; };
            },
            on: ['Into the wild', 'gravity 0.2'], off: ['Back on the ground', 'gravity restored']
        },
        {
            id: 'ratelimit', word: 'RATELIMIT', kind: 'gameplay', toggle: true,
            what: 'Slow motion: the game runs at half speed.',
            hint: '"You can only do this once every few seconds."',
            clue: '9 letters: R _ _ _ L _ _ _ T',
            start: function (r) {
                var n = 0, proto = Object.getPrototypeOf(r).step;
                var mine = function (dt) {
                    if (++n % 2) return;
                    return proto.call(this, dt);
                };
                r.step = mine;
                return function () { if (r.step === mine) delete r.step; };
            },
            on: ['Rate limited', 'half speed'], off: ['Limit lifted', 'full speed']
        },
        {
            id: 'bounty', word: 'BOUNTY', kind: 'gameplay', once: true, needsRun: true,
            what: '+500 points, on the spot.',
            hint: 'Reputation put up on a question that needs attention.',
            clue: '6 letters: B _ _ _ _ Y',
            start: function (r) {
                r.distanceRan += 500 * SCORE_TO_DISTANCE;
            },
            on: ['+500', 'bounty awarded']
        },
        {
            id: 'wayback', word: 'WAYBACK', kind: 'gameplay', once: true, needsRun: true,
            what: 'With Through the years on: warp to the next Winter Bash. With it off: switches it on (reloads the page; that part is cosmetic).',
            hint: 'The machine the internet archive runs on.',
            clue: '7 letters: W _ _ B _ _ K',
            available: function () { return timeMachineOn(); },
            start: function (r) {
                // time-machine.js exposes HatDash.timeMachine (start year and tour
                // aware); without it, fall back to counting from 2011
                var helper = HatDash.timeMachine;
                var tm = HatDash.mods && HatDash.mods['time-machine'];
                var n = (tm && tm.eras && tm.eras.length) || 12;
                var per = (helper && helper.eraPoints) || 150;
                var s = score(r), next = (Math.floor(s / per) + 1) * per;
                r.distanceRan = Math.max(r.distanceRan, next * SCORE_TO_DISTANCE);
                if (helper && helper.yearAtScore) return helper.yearAtScore(next) || '';
                return tm && tm.eras ? tm.eras[Math.floor(next / per) % n].year : '';
            },
            on: ['Wayback', 'next year please']
        },
        {
            id: 'fastestgun', word: 'FASTESTGUN', kind: 'trap', once: true, needsRun: true,
            what: 'Faster and faster, nothing can hit you, the score races up. For about three seconds. Then the 2020 anti-cheat notices.',
            hint: 'The quickest answer in the West wins. Or does it?',
            clue: '10 letters: F _ _ _ _ _ _ G _ N. You have been warned.',
            start: function (r) {
                var veto = Runner.on('crash', function () { return false; });
                run.trap = { veto: veto, t: 0 };
                syncAnti();
                return function () { Runner.off('crash', veto); };
            },
            on: ['Fastest gun in the West', 'faster... faster...']
        },
        {
            id: 'megahat', word: 'MEGAHAT', kind: 'cosmetic', toggle: true,
            what: 'A giant unicorn. Drawn only: the hitboxes stay unicorn-sized, so it does not change the game.',
            hint: 'One very, very big hat.',
            clue: '7 letters: M E G A _ _ _',
            start: function () { look.scale = 2; },
            stop: function () { if (look.scale === 2) look.scale = 1; },
            isOn: function () { return look.scale === 2; },
            on: ['Mega', 'drawn big, hitboxes unchanged'], off: ['Back to size']
        },
        {
            id: 'minimod', word: 'MINIMOD', kind: 'cosmetic', toggle: true,
            what: 'A tiny unicorn. Drawn only: the hitboxes stay the same, so hats still hit where they always did.',
            hint: 'A very small moderator.',
            clue: '7 letters: M I N I _ _ _',
            start: function () { look.scale = 0.5; },
            stop: function () { if (look.scale === 0.5) look.scale = 1; },
            isOn: function () { return look.scale === 0.5; },
            on: ['Mini', 'drawn small, hitboxes unchanged'], off: ['Back to size']
        },
        {
            id: 'winterbash', word: 'WINTERBASH', kind: 'cosmetic', toggle: true,
            what: 'Disco: the whole run in party lights.',
            hint: 'The name of the party itself.',
            clue: '10 letters: W _ _ _ _ _ B _ _ H',
            start: function () { look.disco = true; },
            stop: function () { look.disco = false; },
            isOn: function () { return look.disco; },
            on: ['Party!', 'Winter Bash is back'], off: ['Party over']
        },
        {
            id: 'hatrain', word: 'HATRAIN', kind: 'cosmetic', toggle: true,
            what: 'It rains hats. They fall behind the run and hit nothing.',
            hint: 'The forecast: cloudy, with a chance of headwear.',
            clue: '7 letters: H A T _ _ _ _',
            start: function () { look.rain = true; },
            stop: function () { look.rain = false; drops = []; },
            isOn: function () { return look.rain; },
            on: ['Hat rain', 'bring an umbrella'], off: ['Clearing up']
        },
        {
            id: 'prism', word: 'PRISM', kind: 'cosmetic', toggle: true,
            what: 'A unicorn in every colour, cycling.',
            hint: 'It splits white light into a rainbow.',
            clue: '5 letters: P _ _ _ M',
            start: function () { look.prism = true; },
            stop: function () { look.prism = false; },
            isOn: function () { return look.prism; },
            on: ['Prism', 'taste the spectrum'], off: ['Monochrome again']
        },
        {
            id: 'knockknock', word: 'KNOCKKNOCK', kind: 'cosmetic', once: true, needsRun: true,
            what: 'Summons a secret door in front of the next stack of hats.',
            hint: 'Who is there? Ask twice.',
            clue: '10 letters: K _ _ _ K K _ _ _ K',
            available: function () { return !!(HatDash.secretDoors && HatDash.secretDoors.spawnDoor); },
            start: function () { HatDash.secretDoors.spawnDoor(); },
            on: ['Knock knock', 'a door is coming: duck into it']
        },
        {
            id: 'whoami', word: 'WHOAMI', kind: 'cosmetic', once: true,
            what: 'The unicorn introduces itself.',
            hint: 'The unicorn wonders who it is. One word, no spaces.',
            clue: '6 letters: W H _ _ _ I',
            run: function () {
                bubble = { text: 'I\'m Sparkles.', t: 0 };
                toast('The unicorn\'s name is Sparkles. In December 2020 it got stuck in an endless loop of ' +
                    'dashing and jumping, and the community answered a ten-question quiz to set it free.', null, 9000);
                flourish('Sparkles', 'that is my name');
            }
        },
        {
            id: 'helpcenter', word: 'HELPCENTER', kind: 'cosmetic', once: true,
            what: 'Adds a plain clue to every hint in this console.',
            hint: 'Where you go when you need a hint.',
            clue: '10 letters: H E L P _ _ _ _ _ R',
            run: function () {
                saved.clues = true;
                save();
                toast('Help center: every hint in the cheat console now has a clue.' +
                    (saved.console ? '' : ' (The console opens with the oldest code in the book.)'), null, 6000);
                flourish('Help center', 'clues unlocked');
            }
        }
    ];
    var BY_ID = {};
    CODES.forEach(function (c) {
        BY_ID[c.id] = c;
        c.seq = c.seq || c.word.split('');
        c.label = c.label || c.word;
    });

    // Through the years is the default look now, and can be switched off live (HatDash.lookOn)
    function timeMachineOn() {
        if (HatDash.lookOn) return HatDash.lookOn();
        return (HatDash.enabledMods || []).indexOf('time-machine') >= 0;
    }

    // ------------------------------------------------------------------ hats
    var HATS = [
        { id: 'cheat-backdoor', name: 'Back Door Beanie', icon: '🕹️', secret: true,
          desc: 'Found a cheat code other than the oldest one in the book.' },
        { id: 'cheat-all-codes', name: 'Keeper of the Codes', icon: '📜', secret: true,
          desc: 'Found every cheat code. The unicorn is impressed, and a little worried.' },
        { id: 'cheat-took-bait', name: 'Took the Bait Bonnet', icon: '🪤', secret: true,
          desc: 'Fell for the trap code. Three glorious seconds.' }
    ];
    function registerHats() {
        try {
            if (HatDash.hats && HatDash.hats.register) HATS.forEach(function (h) { HatDash.hats.register(h); });
        } catch (e) { }
    }
    registerHats();

    function foundCount() {
        var n = 0;
        CODES.forEach(function (c) { if (saved.found[c.id]) n++; });
        return n;
    }

    function discover(c) {
        if (saved.found[c.id]) return false;
        saved.found[c.id] = Date.now();
        save();
        if (c.id != 'konami') award('cheat-backdoor');
        if (foundCount() == CODES.length) award('cheat-all-codes');
        return true;
    }

    // -------------------------------------------------------------- activate
    function isOn(c) {
        if (c.isOn) return c.isOn();
        return !!run.cheats[c.id] || !!armed[c.id];
    }

    function applyGameplay(c, r) {
        taint();
        var undo = null, extra;
        try { extra = c.start(r); } catch (e) { console.error(e); }
        if (typeof extra == 'function') undo = extra;
        if (c.toggle || c.kind == 'trap') run.cheats[c.id] = undo || function () { };
        else if (undo) run.cheats[c.id] = undo;
        var on = c.on || [c.label];
        flourish(on[0], (typeof extra == 'string' || typeof extra == 'number') && extra ? 'Winter Bash ' + extra : on[1]);
    }

    function enterCode(c, opts) {
        opts = opts || {};
        stripOpen = true; // a code typed in this visit: the strip stays open (placeStrip)
        var fresh = discover(c);
        var found = foundCount() + ' of ' + CODES.length + ' found';
        var r = runner();

        // WAYBACK without Through the years: switch the mod on (a reload)
        if (c.id == 'wayback' && !timeMachineOn()) {
            if (running(r)) {
                pendingReload = true;
                toast('Wayback: Through the years switches on when this run is over.' + (fresh ? ' (' + found + ')' : ''));
            } else {
                toast('Wayback: switching on Through the years...', 'hat');
                setTimeout(reloadWithTimeMachine, 1200);
            }
            renderConsole();
            return;
        }
        if (c.available && !c.available()) {
            toast(c.id == 'knockknock' ? 'Nobody answers. (Secret doors are off on this page: ?plain.)' : 'Nothing happens.');
            renderConsole();
            return;
        }

        if (c.kind == 'cosmetic') {
            if (c.run) {
                c.run();
            } else if (c.toggle && c.isOn()) {
                c.stop();
                toast('Cheat off: ' + c.label);
                flourish((c.off || [c.label])[0], (c.off || [])[1]);
            } else if (armed[c.id]) {
                delete armed[c.id]; armedCount--;
                toast(c.label + ': cancelled.');
            } else if (c.needsRun && !running(r)) {
                armed[c.id] = true; armedCount++;
                toast(c.label + ': ready for your next run.' + (fresh ? ' (' + found + ')' : ''));
            } else {
                c.start(r); // (MEGAHAT and MINIMOD share look.scale: one replaces the other)
                flourish((c.on || [c.label])[0], (c.on || [])[1]);
                toast('Cheat on: ' + c.label + ' (cosmetic: the run still counts).' + (fresh ? ' ' + found + '.' : ''));
            }
            renderConsole();
            return;
        }

        // gameplay and trap: one run only
        if (c.toggle && run.cheats[c.id]) {
            var undo = run.cheats[c.id];
            delete run.cheats[c.id];
            try { undo(); } catch (e) { console.error(e); }
            flourish((c.off || [c.label])[0], (c.off || [])[1]);
            toast('Cheat off: ' + c.label + '. This run still does not count.');
            renderConsole();
            return;
        }
        if (run.cheats[c.id]) {
            toast(c.label + ' is already on.');
            return;
        }
        if (armed[c.id] && (c.toggle || c.kind == 'trap')) {
            delete armed[c.id]; armedCount--;
            toast(c.label + ' disarmed.');
            renderConsole();
            return;
        }
        if (!running(r)) {
            if (!armed[c.id]) { armed[c.id] = true; armedCount++; }
            toast(c.label + ': armed for your next run, which will not count.' + (fresh ? ' (' + found + ')' : ''), 'bad');
            renderConsole();
            return;
        }
        applyGameplay(c, r);
        if (c.kind == 'trap') {
            toast('Fastest gun in the West! Faster, faster, nothing can touch you...', 'hat');
        } else {
            toast('Cheat on: ' + c.label + '. This run does not count.' + (fresh ? ' (' + found + ')' : ''), 'bad');
        }
        renderConsole();
    }

    function reloadWithTimeMachine() {
        // the page can switch the look on without a reload (hatdash.js)
        if (HatDash.setLook) { try { HatDash.setLook(true); } catch (e) { } return; }
        try {
            var p = new URLSearchParams(location.search);
            p['delete']('race');
            var ids = (p.get('mods') || '').split(',').filter(Boolean);
            if (ids.indexOf('time-machine') < 0) ids.push('time-machine');
            p.set('mods', ids.join(','));
            var q = p.toString().replace(/=(&|$)/g, '$1').replace(/%2C/g, ',');
            location.href = location.pathname + '?' + q;
        } catch (e) { }
    }

    // ------------------------------------------------------------ the hooks
    function guard(fn) {
        return function (a, b) {
            try { fn(a, b); } catch (e) { console.error(e); }
            // never return false: that would veto a crash
        };
    }

    Runner.on('beginRun', guard(function (r) {
        // anything left over from the last run (normally undone at game over)
        undoAll();
        restoreAnti();
        run.tainted = false;
        HatDash.tainted = false;
        HatDash.taintNote = null;
        run.best = r.highestScore || 0;
    }));

    Runner.on('tick', guard(function (r) {
        if (armedCount && r.runActive && !r.crashed) {
            var ids = Object.keys(armed);
            armed = {}; armedCount = 0;
            ids.forEach(function (id) {
                var c = BY_ID[id];
                if (c.kind == 'cosmetic') {
                    c.start(r);
                    flourish((c.on || [c.label])[0], (c.on || [])[1]);
                } else {
                    applyGameplay(c, r);
                }
            });
            renderConsole();
        }
        var t = run.trap;
        if (t && r.runActive) {
            t.t++;
            // past MAX_SPEED after about three seconds; the next once-a-second
            // 2020 check then says "Illegal speed" (or a jump: "Jumping too fast")
            r.currentSpeed += 0.12;
            if (t.t > 60 * 8 && !r.banned) { // should never be needed
                Runner.antiCheat = true;
                Runner.internals.banMe('Illegal speed');
            }
        }
    }));

    Runner.on('gameOver', guard(function (result, r) {
        if (!run.tainted) return;
        undoAll();
        restoreAnti();
        // this run does not count: do not leave its score as the high score on screen
        if (r && r.highestScore > run.best) {
            r.highestScore = run.best;
            r.distanceMeter.setHighScore(run.best);
        }
        HatDash.tainted = true; // still true for the handlers after this one
        // until hatdash.js shows HatDash.taintNote itself: fix the wording once the card is up
        setTimeout(function () {
            var v = doc.getElementById('result-verdict');
            if (v && r && r.lastResult === result && r.crashed && HatDash.tainted &&
                (!v.textContent || v.textContent == MUSEUM_NOTE)) v.textContent = TAINT_NOTE;
        }, 0);
    }));

    Runner.on('gameOver', guard(function () {
        if (pendingReload) {
            pendingReload = false;
            setTimeout(reloadWithTimeMachine, 1500);
        }
    }));

    Runner.on('cheat', guard(function () {
        if (run.trap) award('cheat-took-bait');
        undoAll();
        restoreAnti();
        armed = {}; armedCount = 0;
    }));

    // --------------------------------------------------------- the drawing
    var Trex = Runner.internals && Runner.internals.Trex;
    if (Trex && Trex.prototype && Trex.prototype.draw) {
        var origDraw = Trex.prototype.draw;
        Trex.prototype.draw = function (x, y) {
            var s = look.scale, ctx = this.canvasCtx;
            if ((s === 1 && !look.prism && !look.locked) || !ctx || !ctx.save) return origDraw.call(this, x, y);
            ctx.save();
            try {
                if (look.prism && 'filter' in ctx) ctx.filter = 'hue-rotate(' + ((frame * 8) % 360) + 'deg) saturate(2.5)';
                if (look.locked && !look.prism) ctx.globalAlpha *= (frame >> 2) % 2 ? 0.55 : 1;
                if (s !== 1) {
                    var foot = this.yPos + this.config.HEIGHT;
                    ctx.translate(this.xPos, foot);
                    ctx.scale(s, s);
                    ctx.translate(-this.xPos, -foot);
                }
                return origDraw.call(this, x, y);
            } finally {
                ctx.restore();
            }
        };
    }

    var HAT_EMOJI = ['🎩', '👒', '🧢', '🎓', '👑', '⛑️', '🪖'];

    function drawText(ctx, text, x, y, size, fill, stroke) {
        ctx.font = 'bold ' + size + 'px Inconsolata, Consolas, Menlo, monospace';
        if (stroke) {
            ctx.lineWidth = 3;
            ctx.strokeStyle = stroke;
            ctx.strokeText(text, x, y);
        }
        ctx.fillStyle = fill;
        ctx.fillText(text, x, y);
    }

    Runner.on('draw', guard(function (ctx, r) {
        frame++;
        var busy = run.tainted || look.disco || look.rain || flourishes.length || sparks.length || bubble || drops.length;
        if (!busy) return;
        var W = (r.dimensions && r.dimensions.WIDTH) || 600, H = (r.dimensions && r.dimensions.HEIGHT) || 150;
        ctx.save();
        try {
            if (look.disco) {
                // prefers-reduced-motion: a slow colour drift and still beams
                var calm = !!(root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches);
                var hueStep = calm ? 1 : 5, sway = calm ? 0 : frame / 25;
                ctx.globalCompositeOperation = 'source-atop';
                ctx.fillStyle = 'hsla(' + ((frame * hueStep) % 360) + ',95%,55%,0.35)';
                ctx.fillRect(0, 0, W, H);
                ctx.globalCompositeOperation = 'source-over';
                for (var b = 0; b < 3; b++) {
                    var bx = W / 2 + Math.sin(sway + b * 2.1) * W * 0.4;
                    ctx.fillStyle = 'hsla(' + ((frame * 3 + b * 120) % 360) + ',100%,60%,0.13)';
                    ctx.beginPath();
                    ctx.moveTo(W / 2, 0);
                    ctx.lineTo(bx - 30, H);
                    ctx.lineTo(bx + 30, H);
                    ctx.closePath();
                    ctx.fill();
                }
                ctx.textAlign = 'center';
                ctx.font = '18px sans-serif';
                ctx.fillText('🪩', W / 2, 20 + Math.sin(frame / 15) * 3);
            }

            if (look.rain && drops.length < 24 && Math.random() < 0.25) {
                drops.push({ x: Math.random() * W, y: -12, v: 1 + Math.random() * 1.8, a: Math.random() * 6,
                    va: (Math.random() - 0.5) * 0.2, e: HAT_EMOJI[Math.floor(Math.random() * HAT_EMOJI.length)] });
            }
            if (drops.length) {
                ctx.globalCompositeOperation = 'destination-over'; // behind the run: it hits nothing
                ctx.font = '14px sans-serif';
                ctx.textAlign = 'center';
                for (var i = drops.length - 1; i >= 0; i--) {
                    var d = drops[i];
                    d.y += d.v; d.a += d.va;
                    if (d.y > H + 14) { drops.splice(i, 1); continue; }
                    ctx.save();
                    ctx.translate(d.x, d.y);
                    ctx.rotate(d.a);
                    ctx.fillText(d.e, 0, 0);
                    ctx.restore();
                }
                ctx.globalCompositeOperation = 'source-over';
            }

            for (var k = sparks.length - 1; k >= 0; k--) {
                var p = sparks[k];
                p.t++; p.x += p.vx; p.y += p.vy; p.vy += 0.06;
                if (p.t > p.life) { sparks.splice(k, 1); continue; }
                ctx.fillStyle = 'hsla(' + p.hue + ',100%,60%,' + (1 - p.t / p.life).toFixed(2) + ')';
                ctx.fillRect(p.x - 1.5, p.y - 1.5, 3, 3);
            }

            if (bubble) {
                bubble.t++;
                if (bubble.t > 200) {
                    bubble = null;
                } else if (r.tRex) {
                    var tx = r.tRex.xPos + 50, ty = Math.max(16, r.tRex.yPos - 8);
                    ctx.font = 'bold 12px Inconsolata, Consolas, Menlo, monospace';
                    var bw = ctx.measureText(bubble.text).width + 12;
                    ctx.fillStyle = 'rgba(255,255,255,0.95)';
                    ctx.strokeStyle = '#8a2456';
                    ctx.lineWidth = 1.5;
                    ctx.beginPath();
                    ctx.rect(tx, ty - 14, bw, 18);
                    ctx.fill();
                    ctx.stroke();
                    ctx.fillStyle = '#8a2456';
                    ctx.textAlign = 'left';
                    ctx.fillText(bubble.text, tx + 6, ty);
                }
            }

            if (flourishes.length) {
                var f = flourishes[0];
                f.t++;
                var a = f.t < 12 ? f.t / 12 : f.t > f.life - 25 ? Math.max(0, (f.life - f.t) / 25) : 1;
                var grow = f.t < 12 ? 0.6 + 0.4 * f.t / 12 : 1;
                ctx.globalAlpha = a;
                ctx.textAlign = 'center';
                ctx.save();
                ctx.translate(W / 2, 52);
                ctx.scale(grow, grow);
                var hue = (frame * 6) % 360;
                drawText(ctx, '✦ ' + f.title.toUpperCase() + ' ✦', 0, 0, 20, 'hsl(' + hue + ',90%,50%)', '#ffffff');
                if (f.sub) drawText(ctx, f.sub, 0, 18, 11, '#535353', '#ffffff');
                ctx.restore();
                ctx.globalAlpha = 1;
                if (f.t >= f.life) flourishes.shift();
            }

            if (run.tainted && r.runActive) {
                var tag = 'CHEATS ON · this run does not count';
                ctx.font = 'bold 10px Inconsolata, Consolas, Menlo, monospace';
                ctx.textAlign = 'left';
                var tw = ctx.measureText(tag).width;
                ctx.fillStyle = 'rgba(179,38,30,0.88)';
                ctx.fillRect(4, 4, tw + 10, 14);
                ctx.fillStyle = '#ffffff';
                ctx.fillText(tag, 9, 14);
            }
        } finally {
            ctx.restore();
        }
    }));

    // ------------------------------------------------------------ keyboard
    var KEY_NAMES = { 37: 'left', 38: 'up', 39: 'right', 40: 'down' };
    var MAX_SEQ = 0;
    CODES.forEach(function (c) { MAX_SEQ = Math.max(MAX_SEQ, c.seq.length); });
    var typed = [];

    function doorOpen() {
        try { return !!(HatDash.secretDoors && HatDash.secretDoors.session); } catch (e) { return false; }
    }

    function onKey(e) {
        if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
        var tag = e.target && e.target.tagName;
        if (/^(INPUT|TEXTAREA|SELECT|BUTTON)$/.test(tag || '') || (e.target && e.target.isContentEditable)) return;
        if (doorOpen()) return;
        var k = e.keyCode || e.which, tok = null;
        if (KEY_NAMES[k]) tok = KEY_NAMES[k];
        else if (k >= 65 && k <= 90) tok = String.fromCharCode(k);
        if (!tok) return; // Shift, Caps Lock and friends must not break a word
        typed.push(tok);
        if (typed.length > MAX_SEQ) typed.shift();
        for (var i = 0; i < CODES.length; i++) {
            var s = CODES[i].seq, n = s.length;
            if (typed.length < n) continue;
            var ok = true;
            for (var j = 0; j < n && ok; j++) ok = typed[typed.length - n + j] === s[j];
            if (ok) {
                typed = [];
                enterCode(CODES[i]);
                return;
            }
        }
    }
    doc.addEventListener('keydown', guard(onKey));

    // -------------------------------------------------------------- console
    var ui = null;

    function el(tag, text, style) {
        var e = doc.createElement(tag);
        if (text != null) e.textContent = text;
        if (style) for (var k in style) e.style[k] = style[k];
        return e;
    }

    // ------------------------------------------------- the strip under the game
    /**
     * One strip of cheat buttons right under the game (before the controls line),
     * so a cheat can be pressed while you watch what it does. The cheat museum
     * (mods/cheat-museum.js) and the codes you found share it: one place for cheats.
     *   var s = HatDash.cheatStrip();
     *   s.group(id, label, order) -> the row to put buttons in (made once; its first child is the label)
     *   s.about(id, summary, order) -> the body of a "what is this?" disclosure
     *   s.say(text, kind)           -> the status line ('caught' | 'free' | '')
     */
    var strip = null;
    HatDash.cheatStrip = function () {
        if (strip) return strip;
        var hd = doc.getElementById('hd');
        if (!hd) return null;
        var box = el('section');
        box.id = 'cheat-strip';
        box.className = 'cheat-strip';
        box.setAttribute('aria-label', 'Cheats');
        var head = el('div');
        head.className = 'cs-head';
        var title = el('span', 'Cheats');
        title.className = 'cs-title';
        var status = el('span', '');
        status.className = 'cs-status';
        status.setAttribute('aria-live', 'polite');
        head.appendChild(title);
        head.appendChild(status);
        box.appendChild(head);
        box.hidden = true; // until placeStrip knows where it belongs (the mods are not loaded yet)
        hd.insertAdjacentElement('afterend', box);
        function place(node, order) {
            node.setAttribute('data-order', String(order || 0));
            var after = Array.prototype.filter.call(box.children, function (c) {
                return c.hasAttribute('data-order') && (c.tagName == node.tagName) &&
                    Number(c.getAttribute('data-order')) > (order || 0);
            })[0];
            // rows of buttons first, then the disclosures
            if (!after && node.tagName == 'DIV') after = box.querySelector('details');
            box.insertBefore(node, after || null);
        }
        var groups = {}, abouts = {};
        strip = {
            box: box,
            group: function (id, label, order) {
                if (groups[id]) return groups[id];
                var g = el('div');
                g.className = 'cs-group';
                g.setAttribute('role', 'group');
                var l = el('span', label);
                l.className = 'cs-label';
                g.appendChild(l);
                g.setAttribute('aria-label', label);
                place(g, order);
                return (groups[id] = g);
            },
            about: function (id, summary, order) {
                if (abouts[id]) return abouts[id];
                var d = el('details');
                d.className = 'cs-about';
                d.appendChild(el('summary', summary));
                var body = el('div');
                d.appendChild(body);
                place(d, order);
                return (abouts[id] = body);
            },
            say: function (text, kind) {
                status.textContent = text || '';
                status.className = 'cs-status' + (kind ? ' cs-' + kind : '');
            }
        };
        return strip;
    };

    // ---- where the strip sits. With the cheat museum on, the strip is the point of the page:
    // right under the game, open. Anywhere else a newcomer has not asked for cheats, so the
    // codes are one quiet button in the Extras row ("Cheat codes 4/15") that opens the strip
    // in place, after the quests; once opened (or a code typed) in this visit it stays open.
    var stripOpen = false, toggleBtn = null;
    function museumOn() {
        return (HatDash.enabledMods || []).indexOf('cheat-museum') >= 0;
    }
    function placeStrip() {
        if (!strip) return;
        if (museumOn()) {
            var hd = doc.getElementById('hd');
            if (hd && hd.nextSibling !== strip.box) hd.insertAdjacentElement('afterend', strip.box);
            strip.box.hidden = false;
            if (toggleBtn) toggleBtn.hidden = true;
            return;
        }
        var after = doc.getElementById('twist') || doc.getElementById('quests');
        if (after && after.parentNode && strip.box.previousSibling !== after) after.parentNode.insertBefore(strip.box, after.nextSibling);
        strip.box.hidden = !stripOpen;
        var extras = doc.getElementById('extra-items');
        if (!toggleBtn && extras) {
            toggleBtn = el('button');
            toggleBtn.type = 'button';
            toggleBtn.id = 'btn-cheats';
            toggleBtn.setAttribute('aria-controls', 'cheat-strip');
            toggleBtn.addEventListener('click', function () {
                toggleBtn.blur();
                stripOpen = !stripOpen;
                placeStrip();
                if (stripOpen) { try { strip.box.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); } catch (e) { } }
            });
            extras.appendChild(toggleBtn);
        }
        if (toggleBtn) {
            toggleBtn.hidden = false;
            toggleBtn.textContent = 'Cheat codes ' + foundCount() + '/' + CODES.length;
            toggleBtn.setAttribute('aria-expanded', stripOpen ? 'true' : 'false');
        }
    }

    function openConsole(announce) {
        stripOpen = true;
        var first = !saved.console;
        saved.console = true;
        save();
        if (!ui) buildConsole();
        renderConsole();
        if (ui && announce) {
            toast(first ? 'Cheat codes unlocked: the buttons are below the game.' : 'Cheat codes: below the game.', 'hat');
            ui.wrap.style.outline = '2px solid var(--plum)';
            setTimeout(function () { if (ui) ui.wrap.style.outline = ''; }, 1500);
            var r = runner();
            if (!r || !r.playing) {
                try { ui.wrap.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); } catch (e) { }
            }
        }
    }

    function buildConsole() {
        var s = HatDash.cheatStrip && HatDash.cheatStrip();
        if (!s) return;
        var wrap = s.group('codes', 'Codes', 2);
        wrap.id = 'cheat-console'; // js/ui.js hangs its tooltips on this
        var buttons = el('span');
        buttons.className = 'cs-items';

        var form = el('form');
        form.className = 'cs-form';
        var input = el('input');
        input.type = 'text';
        input.placeholder = 'Type a code';
        input.setAttribute('aria-label', 'Cheat code');
        input.autocomplete = 'off';
        input.autocapitalize = 'characters';
        input.spellcheck = false;
        var go = el('button', 'Try');
        go.type = 'submit';
        go.className = 'cs-btn';
        form.appendChild(input);
        form.appendChild(go);
        form.addEventListener('submit', function (e) {
            e.preventDefault();
            var v = (input.value || '').toUpperCase().replace(/[^A-Z]/g, '');
            input.value = '';
            go.blur();
            input.blur();
            var hit = null;
            CODES.forEach(function (c) { if (c.word && c.word === v) hit = c; });
            if (!hit && /^(UUDDLRLRBA|KONAMI)$/.test(v)) hit = BY_ID.konami;
            if (hit) enterCode(hit);
            else toast(v ? 'Nothing happens. (Not a code.)' : 'Type a code first.');
        });
        wrap.appendChild(buttons);
        wrap.appendChild(form);

        var about = s.about('codes', 'Codes: hints, and what each one does', 2);
        about.appendChild(el('p', 'Type a code anywhere on this page (not in a text box), or in the box above. ' +
            'A "just for looks" code leaves your run counting; one that changes the game means that run does not count.',
            { margin: '4px 0' }));
        var list = el('div');
        about.appendChild(list);
        about.appendChild(el('p', 'All the answers: CHEATS.md in the repository (spoilers).', { margin: '6px 0 0', color: 'var(--muted)' }));
        ui = { wrap: wrap, count: wrap.firstChild, buttons: buttons, list: list }; // the row's label shows the count
    }

    var TAGS = {
        cosmetic: ['just for looks', 'var(--good)'],
        gameplay: ['run does not count', 'var(--bad)'],
        trap: ['run does not count', 'var(--bad)']
    };

    function renderConsole() {
        if (!ui) return;
        try {
            var n = foundCount();
            ui.count.textContent = 'Codes ' + n + '/' + CODES.length;
            placeStrip();
            ui.count.title = n + ' of ' + CODES.length + ' found' + (n == CODES.length ? '. All of them!' : '');
            // the codes you found, one button each
            var bx = ui.buttons;
            while (bx.firstChild) bx.removeChild(bx.firstChild);
            CODES.forEach(function (c) {
                if (!saved.found[c.id] || c.id == 'konami') return;
                var kind = c.id == 'wayback' && !timeMachineOn() ? 'cosmetic' : c.kind;
                var b = el('button', c.word || c.label);
                b.type = 'button';
                b.className = 'cs-btn' + (armed[c.id] ? ' cs-armed' : isOn(c) ? ' cs-on' : '');
                b.title = c.what + ' (' + TAGS[kind][0] + ')' + (armed[c.id] ? ' Waiting for your next run: press to cancel.' : '');
                b.setAttribute('aria-pressed', isOn(c) ? 'true' : 'false');
                b.addEventListener('click', function () { b.blur(); enterCode(c); });
                bx.appendChild(b);
            });
            // the whole list, with hints for the ones still to find
            var list = ui.list;
            while (list.firstChild) list.removeChild(list.firstChild);
            CODES.forEach(function (c) {
                var got = !!saved.found[c.id];
                var row = el('div');
                row.className = 'cs-code-row';
                row.appendChild(el('code', got ? c.label : '???', { fontWeight: 'bold', marginRight: '8px' }));
                if (got) {
                    var tg = TAGS[c.id == 'wayback' && !timeMachineOn() ? 'cosmetic' : c.kind];
                    row.appendChild(el('span', tg[0], { fontSize: '11px', border: '1px solid ' + tg[1], color: tg[1],
                        borderRadius: '10px', padding: '0 7px' }));
                    row.appendChild(el('div', c.what));
                } else {
                    row.appendChild(el('span', c.hint, { fontStyle: 'italic', color: 'var(--muted)' }));
                    if (saved.clues) row.appendChild(el('div', 'Clue: ' + c.clue));
                }
                list.appendChild(row);
            });
        } catch (e) { console.error(e); }
    }

    // touch: tap the course name under the game seven times
    function wireTaps() {
        var target = doc.getElementById('mode-label');
        if (!target) return;
        var taps = [];
        target.addEventListener('click', function () {
            var now = Date.now();
            taps.push(now);
            taps = taps.filter(function (t) { return now - t < 4000; });
            if (taps.length >= 7) {
                taps = [];
                openConsole(true);
                flourish('Cheat console', 'unlocked');
            }
        });
    }

    function init() {
        registerHats();
        wireTaps();
        if (saved.console) { buildConsole(); renderConsole(); }
    }
    if (doc.readyState == 'loading') doc.addEventListener('DOMContentLoaded', init);
    else init();
    // the console is built before the mods are loaded: refresh when they are
    Runner.on('ready', guard(function () { renderConsole(); placeStrip(); }));

    HatDash.cheats = {
        codes: CODES,
        enter: function (id) {
            var c = BY_ID[String(id).toLowerCase()];
            if (c) enterCode(c);
            return !!c;
        },
        open: function () { openConsole(true); },
        state: function () {
            return {
                found: Object.keys(saved.found), clues: saved.clues, console: saved.console,
                active: Object.keys(run.cheats), armed: Object.keys(armed), tainted: run.tainted,
                look: { scale: look.scale, prism: look.prism, disco: look.disco, rain: look.rain, locked: !!look.locked },
                trap: !!run.trap
            };
        }
    };
})(typeof self != 'undefined' ? self : this);
