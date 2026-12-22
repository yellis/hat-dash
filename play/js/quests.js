/*
 * Hat Dash - daily quests (Arcade only).
 *
 * Three small goals a day, the same for everybody: they are picked from the
 * day's date (HatDash.dailySeed, the hash the daily course uses), so friends
 * can compare. Finishing all three earns the day's star; stars in a row make
 * a streak. A missed day costs nothing but the streak's count; nothing here
 * nags, and nothing pops up mid-run.
 *
 * Page only, and like hats.js it only observes the game (Runner.on hooks): it
 * never feeds input to the runner or touches its config, so scores, courses
 * and replay codes are exactly what they would be without it. Only runs that
 * count (not the bot's, not practice, not a cheated one) and are played under
 * Arcade rules move a quest on; Classic has no quests.
 *
 * Stored in localStorage as 'quests' (hatdash.quests):
 *   { day, prog: {questId: number}, stars, streak, best, lastStar }
 */
(function () {
    'use strict';

    var HatDash = window.HatDash = window.HatDash || {};

    // ------------------------------------------------------------ the pool
    // kind 'run': the best single run today counts; 'day': it adds up over
    // the day. `values` are the targets a day can ask for; `group` keeps two
    // quests about the same thing off the same day.
    var POOL = [
        { id: 'score', kind: 'run', values: [300, 450, 600, 750, 900],
          text: function (n) { return 'Score ' + n + ' in one run'; } },
        { id: 'treats', kind: 'run', group: 'treats', values: [3, 4, 5, 6, 8],
          text: function (n) { return 'Take ' + n + ' treats in one run'; } },
        { id: 'treats-day', kind: 'day', group: 'treats', values: [10, 15, 20],
          text: function (n) { return 'Take ' + n + ' treats today'; } },
        { id: 'pennants', kind: 'run', values: [2, 3, 4, 5],
          text: function (n) { return 'Run under ' + n + ' pennants in one run, without jumping'; } },
        { id: 'drops', kind: 'run', values: [3, 4, 5, 6],
          text: function (n) { return 'Drop out of ' + n + ' jumps in one run (down mid-jump)'; } },
        { id: 'seconds', kind: 'run', values: [45, 60, 75, 90],
          text: function (n) { return 'Last ' + n + ' seconds in one run'; } },
        { id: 'no-duck', kind: 'run', group: 'score', values: [200, 300, 400],
          text: function (n) { return 'Score ' + n + ' without ducking once'; } },
        { id: 'runs', kind: 'day', values: [3, 4, 5],
          text: function (n) { return 'Play ' + n + ' runs today'; } },
        { id: 'daily', kind: 'day', values: [1],
          text: function () { return 'Play today\'s Daily course'; } },
        { id: 'stairway', kind: 'day', values: [1],
          text: function () { return 'Climb a stairway of light'; } }
    ];
    var BY_ID = {};
    POOL.forEach(function (q) { BY_ID[q.id] = q; });
    var PER_DAY = 3;
    var BEST = { score: true, seconds: true, 'no-duck': true }; // progress shown as a best, not as "n/target"

    function utcDay(d) { return HatDash.utcDay ? HatDash.utcDay(d) : (d || new Date()).toISOString().slice(0, 10); }

    /** a small integer generator from a 32-bit seed (xorshift): the same picks everywhere */
    function rng(seed) {
        var x = (seed >>> 0) || 0x9e3779b9;
        return function (n) {
            x ^= x << 13; x >>>= 0;
            x ^= x >>> 17;
            x ^= x << 5; x >>>= 0;
            return x % n;
        };
    }

    /** the day's three quests: [{ id, n, kind, text }] */
    function pick(day) {
        day = day || utcDay();
        var seed = HatDash.dailySeed ? HatDash.dailySeed('quests-' + day) : 0;
        var next = rng(seed), left = POOL.slice(), out = [], groups = {};
        while (out.length < PER_DAY && left.length) {
            var q = left.splice(next(left.length), 1)[0];
            if (q.group && groups[q.group]) continue;
            if (q.group) groups[q.group] = true;
            var n = q.values[next(q.values.length)];
            out.push({ id: q.id, n: n, kind: q.kind, text: q.text(n) });
        }
        return out;
    }

    // ------------------------------------------------------------- storage
    function load() {
        var s = null;
        try { s = HatDash.store ? HatDash.store.get('quests', null) : null; } catch (e) { }
        if (!s || typeof s != 'object' || Array.isArray(s)) s = {};
        if (!s.prog || typeof s.prog != 'object' || Array.isArray(s.prog)) s.prog = {};
        ['stars', 'streak', 'best'].forEach(function (k) { if (typeof s[k] != 'number' || !(s[k] >= 0)) s[k] = 0; });
        if (typeof s.lastStar != 'string') s.lastStar = '';
        var today = utcDay();
        if (s.day != today) { s.day = today; s.prog = {}; }
        return s;
    }
    function save(s) { try { if (HatDash.store) HatDash.store.set('quests', s); } catch (e) { } }

    function dayBefore(day) {
        var t = Date.parse(day + 'T00:00:00Z');
        return isNaN(t) ? '' : utcDay(new Date(t - 86400000));
    }
    /** the streak as it stands today: it lapses quietly after a day without a star */
    function streakNow(s) {
        var today = utcDay();
        return s.lastStar == today || s.lastStar == dayBefore(today) ? s.streak : 0;
    }

    function done(q, s) { return (s.prog[q.id] || 0) >= q.n; }

    // ------------------------------------------------------------- the run
    var run;
    function resetRun() {
        run = { ducked: false, drops: 0, wasDropping: false, pennants: 0, first: null, firstJumped: false, climbs: climbsSoFar() };
    }
    function climbsSoFar() {
        try { return HatDash.stairway && HatDash.stairway.stats ? HatDash.stairway.stats().climbs || 0 : 0; } catch (e) { return 0; }
    }
    function obstacleType(o) { return o && o.typeConfig && o.typeConfig.type; }

    function onTick(r) {
        var t = r.tRex;
        if (!t) return;
        if (t.ducking) run.ducked = true;
        var dropping = !!t.speedDrop;
        if (dropping && !run.wasDropping) run.drops++;
        run.wasDropping = dropping;
        // a pennant that left the front of the queue with no jump near it was run under (as hats.js counts it)
        var first = r.horizon && r.horizon.obstacles && r.horizon.obstacles[0] || null;
        if (first !== run.first) {
            if (run.first && obstacleType(run.first) == 'PTERODACTYL' && !run.firstJumped && !run.first.hdHit && !r.crashed) run.pennants++;
            run.first = first;
            run.firstJumped = false;
        }
        if (first && t.jumping && obstacleType(first) == 'PTERODACTYL' && Math.abs(first.xPos - t.xPos) < 120) run.firstJumped = true;
    }

    /** Arcade rules (mods/relaxed.js) are on: the only rules with quests */
    function arcade() {
        try { return (HatDash.gameplayMods ? HatDash.gameplayMods() : []).indexOf('relaxed') >= 0; } catch (e) { return false; }
    }
    function counts() {
        if (HatDash.tainted) return false;
        if (HatDash.runCounts && !HatDash.runCounts()) return false;
        return arcade();
    }

    /**
     * What one finished run is worth to each quest. `r` is the result
     * ({ score, durationMs }), `seen` what the run did ({ treats, pennants,
     * drops, ducked, climbed, daily }). Exported for the unit tests.
     */
    function measure(id, n, r, seen) {
        switch (id) {
            case 'score': return r.score || 0;
            case 'treats': return seen.treats || 0;
            case 'treats-day': return seen.treats || 0;
            case 'pennants': return seen.pennants || 0;
            case 'drops': return seen.drops || 0;
            case 'seconds': return Math.floor((r.durationMs || 0) / 1000);
            case 'no-duck': return seen.ducked ? 0 : (r.score || 0);
            case 'runs': return 1;
            case 'daily': return seen.daily ? 1 : 0;
            case 'stairway': return seen.climbed ? 1 : 0;
        }
        return 0;
    }

    var lastRun = null; // { before: {id: progress}, star: bool } for the result card

    /** add a finished run to today's quests; returns what changed (also for the tests) */
    function record(r, seen) {
        var s = load(), list = pick(s.day), before = {}, wasAll = list.every(function (q) { return done(q, s); });
        list.forEach(function (q) {
            var had = s.prog[q.id] || 0, v = measure(q.id, q.n, r, seen);
            before[q.id] = had;
            s.prog[q.id] = Math.min(q.n, q.kind == 'day' ? had + v : Math.max(had, v));
        });
        var star = !wasAll && list.every(function (q) { return done(q, s); });
        if (star) {
            s.streak = s.lastStar == dayBefore(s.day) ? s.streak + 1 : 1;
            s.lastStar = s.day;
            s.stars++;
            if (s.streak > s.best) s.best = s.streak;
        }
        save(s);
        lastRun = { before: before, star: star };
        return { quests: list, state: s, before: before, star: star };
    }

    function onGameOver(result) {
        if (!counts()) { lastRun = null; paint(); return; }
        var r = result || {};
        // treats are tallied by mods/treats.js in its own gameOver hook: read it once every hook has run
        setTimeout(function () {
            try {
                var tr = HatDash.treats && HatDash.treats.lastRun;
                var m = HatDash.mode || {};
                record({ score: r.score || 0, durationMs: r.durationMs || 0 }, {
                    treats: tr ? tr.count || 0 : 0,
                    pennants: run.pennants, drops: run.drops, ducked: run.ducked,
                    climbed: climbsSoFar() > run.climbs,
                    daily: m.type == 'daily'
                });
            } catch (e) { }
            paint();
        }, 0);
    }

    // -------------------------------------------------------------- drawing
    function el(tag, cls, text) {
        var e = document.createElement(tag);
        if (cls) e.className = cls;
        if (text != null) e.textContent = text;
        return e;
    }

    /** one list of today's quests, into `box`; `fresh` marks those this run finished */
    function fill(box, fresh) {
        var s = load(), list = pick(s.day);
        while (box.firstChild) box.removeChild(box.firstChild);
        var head = el('p', 'quests-head');
        head.appendChild(el('strong', null, 'Today\'s quests'));
        var all = list.every(function (q) { return done(q, s); });
        var streak = streakNow(s);
        var meta = (all ? ' · ★ today\'s star' : '') + (s.stars ? ' · ' + s.stars + ' ★ in all' : '') +
            (streak > 1 ? ' · ' + streak + ' days in a row' : '');
        if (meta) head.appendChild(el('span', 'muted', meta));
        box.appendChild(head);
        var ul = el('ul', 'quests-list');
        list.forEach(function (q) {
            var ok = done(q, s), p = s.prog[q.id] || 0;
            var justNow = fresh && ok && (fresh.before[q.id] || 0) < q.n;
            var li = el('li', ok ? 'quest-done' : 'quest');
            li.appendChild(el('span', 'quest-mark', ok ? '✓' : '○'));
            li.appendChild(el('span', 'quest-text', q.text));
            // a count reads "2/5"; a score or a time reads as today's best so far (none yet: nothing)
            var best = BEST[q.id];
            var prog = ok || q.n <= 1 || (best && !p) ? '' : best ? ' best today ' + p + (q.id == 'seconds' ? ' s' : '') : ' ' + p + '/' + q.n;
            if (prog) li.appendChild(el('span', 'quest-prog muted', prog));
            if (justNow) li.appendChild(el('span', 'quest-new', ' done!'));
            li.setAttribute('aria-label', q.text + (ok ? ': done' : prog ? ':' + prog.replace('/', ' of ') : ': not yet'));
            ul.appendChild(li);
        });
        box.appendChild(ul);
        if (fresh && fresh.star) {
            box.appendChild(el('p', 'quests-star', '★ All three done: today\'s star' +
                (s.streak > 1 ? ', ' + s.streak + ' days in a row' : '') + '. New quests tomorrow (UTC).'));
        }
    }

    function paint() {
        if (typeof document == 'undefined') return;
        var on = arcade();
        var box = document.getElementById('quests'), res = document.getElementById('result-quests');
        if (box) { box.hidden = !on || !!lastRun; if (on && !lastRun) fill(box, null); } // the result card has its own copy
        if (res) {
            res.hidden = !(on && lastRun);
            if (on && lastRun) fill(res, lastRun);
        }
    }

    // ------------------------------------------------------------------ wire
    function guard(fn) {
        return function (a, b) {
            try { fn(a, b); } catch (e) { }
            // never return false: that would veto 'crash'
        };
    }
    resetRun();
    if (window.Runner && typeof Runner.on == 'function') {
        Runner.on('beginRun', guard(function () { resetRun(); lastRun = null; paint(); }));
        Runner.on('tick', guard(onTick));
        Runner.on('gameOver', guard(onGameOver));
        Runner.on('ready', guard(paint));
    }

    HatDash.quests = {
        pool: POOL, pick: pick, state: load, paint: paint,
        _test: { measure: measure, record: record, streakNow: streakNow }
    };
})();
