/*
 * Hat Dash - hats.
 *
 * Winter Bash gave out hats for doing things on the site, including secret
 * ones whose triggers were never announced. These are the local equivalents.
 * Everything here only observes the game (Runner.on hooks); it never feeds
 * input to the runner or touches its config, so runs stay deterministic and
 * replays keep verifying. Earned hats live in localStorage ('hats' -> {id: time}).
 *
 * Mods can award their own: HatDash.hats.award('some-id') works for any id in
 * HatDash.hats.list.
 *
 * Some of these hats are also in the Wardrobe (wardrobe/hats.js, "Earned in the
 * game"), which reads this same localStorage entry ('hatdash.hats'). A run
 * that is tainted (a cheat code, a museum exhibit) never earns anything here.
 */
(function () {
    'use strict';

    var HatDash = window.HatDash = window.HatDash || {};

    // Tunables for the skill hats.
    var LAZY_SCORE = 500, LAZY_MAX_JUMPS = 20;
    var PENNANTS_NEEDED = 10, DROPS_NEEDED = 25;
    var DEFENDER_SCORE = 100;  // a clean run this long, begun after finding the back door, earns Defender of the Unicorn
    var QUICK_CRASH_MS = 4500; // obstacles only appear after 3 s, so 3 s is impossible

    // --------------------------------------------------------------- storage
    function load(key, fallback) {
        try { return HatDash.store ? HatDash.store.get(key, fallback) : fallback; } catch (e) { return fallback; }
    }
    function save(key, value) {
        try { if (HatDash.store) HatDash.store.set(key, value); } catch (e) { }
    }

    var earnedMap = null; // {id: timestamp}, loaded lazily
    function earnedAll() {
        if (!earnedMap) {
            var v = load('hats', {});
            earnedMap = (v && typeof v == 'object' && !Array.isArray(v)) ? v : {}; // an array would lose what is earned on save
        }
        return earnedMap;
    }

    // Cumulative progress for the "total" hats. Kept apart from HatDash.stats
    // so the order the gameOver handlers run in does not matter.
    var prog = null;
    function progress() {
        if (!prog) {
            prog = load('hatprog', null);
            if (!prog || typeof prog != 'object' || Array.isArray(prog)) prog = {};
            prog.games = prog.games || 0;
            prog.jumps = prog.jumps || 0;
            prog.ms = prog.ms || 0;
            prog.drops = prog.drops || 0;
            prog.backdoor = typeof prog.backdoor == 'number' ? prog.backdoor : 0; // when the back door was found
            if (!Array.isArray(prog.days)) prog.days = [];
        }
        return prog;
    }

    // ------------------------------------------------------------- run state
    // Filled in by the tick hook (O(1) per tick) and read at game over.
    var run;
    function resetRun() {
        run = {
            ducked: false, night: false, drops: 0, pennants: 0,
            wasDropping: false, first: null, firstJumped: false,
            firstYear: null, years: {} // Through the years: the year the run began in, and every year it showed
        };
    }
    resetRun();

    function obstacleType(o) { return o && o.typeConfig && o.typeConfig.type; }

    function onTick(r) {
        var t = r.tRex;
        if (!t) return;
        if (t.ducking) run.ducked = true;
        if (r.inverted) run.night = true;

        var dropping = !!t.speedDrop;
        if (dropping && !run.wasDropping) run.drops++;
        run.wasDropping = dropping;

        // "Walking under a pennant": the front obstacle was a pennant, it
        // left the front of the queue, and the unicorn never jumped near it.
        var first = r.horizon && r.horizon.obstacles && r.horizon.obstacles[0] || null;
        if (first !== run.first) {
            // (hdHit: Arcade's shield or a heart knocked it away: hit, not run under)
            if (run.first && obstacleType(run.first) == 'PTERODACTYL' && !run.firstJumped && !run.first.hdHit && !r.crashed) {
                run.pennants++;
            }
            run.first = first;
            run.firstJumped = false;
        }
        if (first && t.jumping && obstacleType(first) == 'PTERODACTYL' &&
            Math.abs(first.xPos - t.xPos) < 120) {
            run.firstJumped = true;
        }

        // Through the years: the mod says which year a score shows (null on its tour)
        var tm = HatDash.timeMachine;
        if (tm && tm.yearAtScore && r.distanceMeter && r.runActive) {
            var y = tm.yearAtScore(r.distanceMeter.getActualDistance(Math.ceil(r.distanceRan)));
            if (y) {
                if (run.firstYear === null) run.firstYear = y;
                run.years[y] = true;
            }
        }
    }

    // ------------------------------------------------------------------ hats
    function mode() { return HatDash.mode || { type: 'random' }; }
    function raceTarget() {
        var m = mode();
        if (typeof m.target == 'number') return m.target;
        var x = /beat (\d+)/.exec(m.label || '');
        return x ? parseInt(x[1], 10) : null;
    }
    function startHour(res) {
        var d = new Date(res && typeof res.startedAt == 'number' ? res.startedAt : Date.now());
        return d.getHours();
    }
    function inWinterBash(res) {
        var d = new Date(res && typeof res.startedAt == 'number' ? res.startedAt : Date.now());
        var m = d.getMonth(), day = d.getDate();
        return (m == 11 && day >= 16) || (m == 0 && day <= 4);
    }

    /** no unranked mod (autopilot, workshop...) was playing for the player */
    function fair() {
        var idx = HatDash.modIndex || [];
        return !(HatDash.enabledMods || []).some(function (id) {
            return idx.some(function (m) { return m.id == id && m.ranked === false; });
        });
    }
    function gameplayMods() { try { return HatDash.gameplayMods ? HatDash.gameplayMods() : []; } catch (e) { return []; } }
    /** the big score hats need the full climb: not Arcade (mods/relaxed.js), whose speed climbs only gently */
    function fullClimb() { return gameplayMods().indexOf('relaxed') < 0; }

    // test(result, p): p = cumulative progress already including this game.
    // derive(): hats that follow from other saved state (doors found, hats won), checked
    // when the page loads and whenever something is awarded.
    // Hats without a test are awarded by an event (cheat, suspect, konami).
    var list = [
        { id: 'first-hoof', name: 'Fresh Hoof', icon: '👣',
          desc: 'Finish your first run.',
          test: function (r) { return r.ticks > 0; } },
        { id: 'score-100', name: 'Centurion Cap', icon: '🎩',
          desc: 'Score 100 in a single run.',
          test: function (r) { return r.score >= 100; } },
        { id: 'score-500', name: 'Half-Grand Fedora', icon: '🤠',
          desc: 'Score 500 in a single run.',
          test: function (r) { return r.score >= 500; } },
        { id: 'score-1000', name: 'Four-Digit Top Hat', icon: '👑',
          desc: 'Score 1000 in a single run, under Classic or harder rules (not Arcade).',
          test: function (r) { return r.score >= 1000 && fullClimb(); } },
        { id: 'score-2000', name: 'Stratosphere Tiara', icon: '🚀',
          desc: 'Score 2000 in a single run, under Classic or harder rules (not Arcade). The air is thin up there.',
          test: function (r) { return r.score >= 2000 && fullClimb() && fair(); } },
        { id: 'daily-1', name: 'Early Bird Bonnet', icon: '📅',
          desc: 'Play the daily course.',
          test: function (r) { return mode().type == 'daily'; } },
        { id: 'daily-3', name: 'Calendar Crown', icon: '🗓️',
          desc: 'Play the daily course on three different days.',
          test: function (r, p) { return p.days.length >= 3; } },
        { id: 'race-win', name: 'Phantom Chaser Beanie', icon: '👻',
          desc: 'Race somebody\'s ghost and beat its score.',
          test: function (r) {
              var t = raceTarget();
              return mode().type == 'race' && t != null && r.score > t && fair();
          } },
        { id: 'jumps-100', name: 'Hop Hop Hooray Hat', icon: '🐇',
          desc: 'Jump 100 times, in total.',
          test: function (r, p) { return p.jumps >= 100; } },
        { id: 'games-10', name: 'Regular\'s Flat Cap', icon: '🧢',
          desc: 'Play 10 games.',
          test: function (r, p) { return p.games >= 10; } },
        { id: 'time-30', name: 'Half-Hour Hard Hat', icon: '⏱️',
          desc: 'Spend 30 minutes running, all told.',
          test: function (r, p) { return p.ms >= 30 * 60000; } },
        { id: 'night-mode', name: 'Moonlit Nightcap', icon: '🌙',
          desc: 'Run far enough that the sky turns dark.',
          test: function () { return run.night; } },
        { id: 'no-duck-300', name: 'Upright Citizen\'s Boater', icon: '🧍',
          desc: 'Score 300 without ducking once.',
          test: function (r) { return r.score >= 300 && !run.ducked; } },
        { id: 'pennants-10', name: 'Limbo Visor', icon: '🚩',
          desc: 'Stroll under ' + PENNANTS_NEEDED + ' low pennants in one run.',
          test: function () { return run.pennants >= PENNANTS_NEEDED; } },
        { id: 'thrifty-hopper', name: 'Thrifty Hopper\'s Beret', icon: '💰',
          desc: 'Score ' + LAZY_SCORE + ' with ' + LAZY_MAX_JUMPS + ' jumps or fewer.',
          test: function (r) { return r.score >= LAZY_SCORE && r.jumps <= LAZY_MAX_JUMPS && fair(); } },
        { id: 'speed-drop-25', name: 'Plummet Pith Helmet', icon: '⬇️',
          desc: 'Slam back to the ground (speed drop) ' + DROPS_NEEDED + ' times, in total.',
          test: function (r, p) { return p.drops >= DROPS_NEEDED; } },

        // secrets
        { id: 'caught-red-hoofed', name: 'Caught Red-Hoofed', icon: '🚔', secret: true,
          desc: 'Tried to cheat and the anti-cheat noticed. Smooth.' },
        { id: 'referee-frown', name: 'Referee\'s Raised Eyebrow', icon: '🤨', secret: true,
          desc: 'Your run was re-run by the referee and it did not add up.' },
        { id: 'hat-in-face', name: 'Hat in the Face', icon: '🤕', secret: true,
          desc: 'Crashed into the very first obstacle. Look up, it is coming.',
          test: function (r) { return r.durationMs < QUICK_CRASH_MS; } },
        { id: 'hat-not-found', name: 'Hat Not Found', icon: '🔍', secret: true,
          desc: 'Crashed at exactly 404 points.',
          test: function (r) { return r.score === 404; } },
        { id: 'night-owl', name: 'Insomniac\'s Sleeping Cap', icon: '🦉', secret: true,
          desc: 'Played between 2 and 4 in the morning. Go to bed.',
          test: function (r) { var h = startHour(r); return h >= 2 && h < 4; } },
        { id: 'winter-bash', name: 'Festive Bobble Hat', icon: '❄️', secret: true,
          desc: 'Played during the real Winter Bash season (16 December to 4 January).',
          test: function (r) { return inWinterBash(r); } },
        { id: 'tinkerer', name: 'Tinkerer\'s Welding Mask', icon: '🔧', secret: true,
          desc: 'Ran the game with a mod switched on.',
          test: function () {
              // mods marked "default" in mods/index.json are on for everybody: they do not
              // count, and nor does Arcade (relaxed), the default rules
              var idx = HatDash.modIndex || [];
              return (HatDash.enabledMods || []).some(function (id) {
                  return id != 'relaxed' && !idx.some(function (m) { return m.id == id && m['default']; });
              });
          } },
        { id: 'defender-of-the-unicorn', name: 'Defender of the Unicorn', icon: '🛡️', secret: true,
          desc: 'In 2020, white hats who beat the anti-cheat and told Yaakov how joined the Hall of Fame. Here: find the back door, then play a clean run of ' + DEFENDER_SCORE + ' or more.',
          test: function (r, p) {
              // the back door was found before this run began, and the run is clean (tainted runs never get here)
              return !!p.backdoor && typeof r.startedAt == 'number' && r.startedAt >= p.backdoor &&
                  r.score >= DEFENDER_SCORE && fair();
          } },

        // added later; each one is also a hat in the Wardrobe (wardrobe/hats.js)
        { id: 'tm-2022', name: 'Hat Cafe Regular\'s Mug', icon: '☕',
          desc: 'In Through the years, reach 2022: the Hat Cafe by the frozen lake.',
          test: function () { return !!run.years[2022] && fair(); } },
        { id: 'tm-retired', name: 'Sunset Party Hat', icon: '🌇', secret: true,
          desc: 'In Through the years, start in 2011 and ride the whole loop until the Bash is retired.',
          test: function () { return run.firstYear === 2011 && !!run.years[2023] && fair(); } },
        { id: 'chaos-300', name: 'Roll-the-Dice Cap', icon: '🎲',
          desc: 'Score 300 on the Chaos course.',
          test: function (r) { return r.score >= 300 && gameplayMods().indexOf('chaos') >= 0 && fair(); } },
        { id: 'boss-beaten', name: 'Hat Tyrant Toppler', icon: '⚔️',
          desc: 'Get past every throw of the Hat Tyrant, the Arcade boss at 1050 points.',
          test: function () {
              var a = HatDash.arcade, s = a && a.state ? a.state() : null;
              return gameplayMods().indexOf('relaxed') >= 0 && !!s && (s.beaten > 0 || (!!s.boss && s.boss.phase == 'beaten')) && fair();
          } },
        { id: 'touch-100', name: 'Thumb-Runner\'s Phone Hat', icon: '📱',
          desc: 'Score 100 on a touch screen.',
          test: function (r) { return !!r.touchMode && r.score >= 100 && mode().type != 'race' && fair(); } },
        { id: 'door-found', name: 'Doorknob Bowler', icon: '🚪', secret: true,
          desc: 'Found a secret door.',
          derive: function () {
              var s = load('secret-doors', null), f = s && typeof s == 'object' ? s.found : null;
              return !!f && typeof f == 'object' && Object.keys(f).some(function (k) { return f[k]; });
          } },
        { id: 'door-grand-slam', name: 'Four-Door Trophy Hat', icon: '🏆', secret: true,
          desc: 'Won all four mini-games behind the secret doors.',
          derive: function () {
              var m = earnedAll(), s = load('secret-doors', null), sh = s && typeof s == 'object' && s.hats && typeof s.hats == 'object' ? s.hats : {};
              return ['door-squall', 'door-snarl', 'door-rally', 'door-tower'].every(function (id) { return m[id] || sh[id]; });
          } },
        // not earned on this page at all
        { id: 'trail-end', name: 'Definitely Not a Chicken', icon: '🐔', secret: true,
          desc: 'Followed some very old tracks to where they end.' }
    ];

    var byId = {};
    list.forEach(function (h) { byId[h.id] = h; });

    // ----------------------------------------------------------------- award
    // Hats earned at the same moment (the end of a run often brings several) are announced in
    // one note that stays long enough to read, not a stack of three that is gone in four seconds.
    var fresh = [], freshTimer = 0;
    function announce(name) {
        fresh.push(name);
        clearTimeout(freshTimer);
        freshTimer = setTimeout(function () {
            var names = fresh;
            fresh = [];
            try {
                if (!HatDash.toast) return;
                var shown = names.slice(0, 3).join(', ') + (names.length > 3 ? ' and ' + (names.length - 3) + ' more' : '');
                HatDash.toast(names.length > 1 ? names.length + ' new hats: ' + shown : 'New hat: ' + shown,
                    { kind: 'hat', ms: names.length > 1 ? 8000 : 5000 });
            } catch (e) { }
        }, 60);
    }

    function grant(id) {
        var h = byId[id];
        if (!h) return false;
        var map = earnedAll();
        if (map[id]) return false;
        map[id] = Date.now();
        save('hats', map);
        announce(h.name);
        render();
        derive(); // a hat can complete a set (all four mini-games)
        return true;
    }

    /**
     * What the cheat console and mods call. The Konami code used to hand out
     * Defender of the Unicorn outright; now it only marks the back door as found,
     * and the hat itself comes with the next clean run (see its test).
     */
    function award(id) {
        if (id == 'defender-of-the-unicorn' && !earnedAll()[id]) {
            var p = progress();
            if (!p.backdoor) {
                p.backdoor = Date.now();
                save('hatprog', p);
                try {
                    if (HatDash.toast) HatDash.toast('Back door found. Now play a clean run: that is how Defenders are made.', { kind: 'hat', ms: 6000 });
                } catch (e) { }
            }
            return false;
        }
        return grant(id);
    }

    /** hats that follow from other saved state */
    function derive() {
        list.forEach(function (h) {
            if (!h.derive || earnedAll()[h.id]) return;
            var ok = false;
            try { ok = h.derive(); } catch (e) { }
            if (ok) grant(h.id);
        });
    }

    function earned() {
        var map = earnedAll(), out = {};
        Object.keys(map).forEach(function (k) { out[k] = map[k]; });
        return out;
    }

    // ---------------------------------------------------------------- render
    var rendered = false;
    // The mods add their hats (treats, stairway, cheats) by 'ready': painting before it showed
    // "0 of 33" and then jumped to the full count. Wait for it (the page has no Runner: paint now).
    var pageReady = !(window.Runner && typeof Runner.on == 'function');
    function render() {
        if (!pageReady) return;
        try {
            var grid = document.getElementById('hats');
            var panel = document.getElementById('hats-panel');
            if (!grid || !panel) return;
            var map = earnedAll();
            var count = 0;
            list.forEach(function (h) { if (map[h.id]) count++; });

            var counter = document.getElementById('hats-count');
            if (!counter) {
                counter = document.createElement('p');
                counter.id = 'hats-count';
                counter.className = 'muted';
                grid.parentNode.insertBefore(counter, grid);
            }
            counter.textContent = count + ' of ' + list.length + ' hats';

            grid.textContent = '';
            list.forEach(function (h) {
                var got = !!map[h.id];
                var hidden = h.secret && !got;
                var el = document.createElement('div');
                el.className = 'hat' + (got ? '' : ' locked') + (h.secret ? ' secret' : '');
                el.setAttribute('data-hat', h.id); // js/ui.js adds "Wear it in the Wardrobe" and Share to earned ones
                var icon = document.createElement('div');
                icon.className = 'hat-icon';
                icon.textContent = got || !h.secret ? h.icon : '❓';
                var name = document.createElement('div');
                name.className = 'hat-name';
                name.textContent = hidden ? '???' : h.name;
                var desc = document.createElement('div');
                desc.className = 'hat-desc';
                desc.textContent = hidden ? 'Secret hat' : h.desc;
                if (got) el.title = 'Earned ' + new Date(map[h.id]).toLocaleString();
                el.appendChild(icon);
                el.appendChild(name);
                el.appendChild(desc);
                grid.appendChild(el);
            });
            panel.hidden = false;
            rendered = true;
        } catch (e) { }
    }

    // -------------------------------------------------------------- game over
    function onGameOver(result) {
        // a run that used a cheat-museum exhibit counts for nothing (the cheat and suspect hats still come);
        // nor does one the bot played or a practice run (Continue): HatDash.runCounts() in js/hatdash.js
        if (HatDash.tainted) return;
        if (HatDash.runCounts && !HatDash.runCounts()) return;
        var p = progress();
        p.games++;
        p.jumps += result.jumps || 0;
        p.ms += result.durationMs || 0;
        p.drops += run.drops;
        var m = mode();
        if (m.type == 'daily' && m.day && p.days.indexOf(m.day) < 0) {
            p.days.push(m.day);
            p.days = p.days.slice(-30);
        }
        save('hatprog', p);

        list.forEach(function (h) {
            if (!h.test || earnedAll()[h.id]) return;
            var ok = false;
            try { ok = h.test(result, p); } catch (e) { }
            if (ok) grant(h.id);
        });
        derive();
    }

    // The Konami code is detected in cheats.js, together with the other cheat
    // codes; it calls award('defender-of-the-unicorn'), which only opens the way
    // (see award above). Tainted runs return at the top of onGameOver, so a run
    // helped by a cheat code or a museum exhibit never earns it.

    // ------------------------------------------------------------------ wire
    function guard(fn) {
        return function (a, b) {
            try { fn(a, b); } catch (e) { }
            // never return false: that would veto 'crash'
        };
    }

    if (window.Runner && typeof Runner.on == 'function') {
        Runner.on('beginRun', guard(resetRun));
        Runner.on('tick', guard(onTick));
        Runner.on('gameOver', guard(onGameOver));
        Runner.on('cheat', guard(function () { grant('caught-red-hoofed'); }));
        Runner.on('suspect', guard(function () { grant('referee-frown'); }));
        Runner.on('ready', guard(function () { pageReady = true; render(); derive(); }));
    }
    if (typeof document != 'undefined' && document.addEventListener) {
        if (document.readyState == 'loading') document.addEventListener('DOMContentLoaded', render);
        else render();
    }

    /** lets a mod add its own hats to the grid */
    function register(h) {
        if (!h || !h.id || byId[h.id]) return false;
        list.push(h); byId[h.id] = h; render(); return true;
    }
    HatDash.hats = { list: list, earned: earned, award: award, register: register, check: derive };
})();
