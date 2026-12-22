/*
 * Hat Dash - ghost races: the sums, the link and the live gap.
 *
 * A challenge link is the play page with ?race=<replay code>, and, if the
 * sender typed one, &from=<a name> (letters, digits, spaces, at most 20).
 * Nothing else goes in it. Opening it plays the same course with the
 * sender's unicorn as a translucent ghost (js/hatdash.js loadGhost, re-run by
 * js/ghost-worker.js). This file adds, while racing:
 *
 *   - the gap, beside the score: "Sam: +42 ahead" / "Sam: −17 behind",
 *     from the ghost's score at the same tick (sim.js records it as
 *     `points`). After the ghost's run ends it stays at its final score.
 *   - a moment when you pass them: the gap flashes gold and the game says
 *     "You passed Sam!" for a second and a half.
 *   - the words for the end of the race (verdict) and for the link sent back.
 *
 * Cosmetic only. It reads the runner, never writes it, and nothing here goes
 * into a replay code: a ghost race scores, verifies and counts like any run.
 * The pure functions (everything on HatDashRace but wire) also load in Node
 * for the unit tests (tests/unit/ghost-race.test.js).
 */
(function (root) {
    'use strict';

    var NAME_MAX = 20;
    var MINUS = '−'; // a real minus sign: "−17", not "-17"
    var PASS_TICKS = 90;  // how long the pass moment shows (1.5 s)

    /** The name a player typed (or a link carried), made safe to show and to put in a link: '' if none. */
    function cleanName(s) {
        if (typeof s != 'string') return '';
        s = s.replace(/[^\p{L}\p{N} '.-]/gu, '').replace(/\s+/g, ' ').trim();
        return s.slice(0, NAME_MAX).trim();
    }

    /** The challenge link: base (the play page's address, no query) + the code + an optional name. */
    function link(base, code, name) {
        var n = cleanName(name);
        return base + '?race=' + encodeURIComponent(code) + (n ? '&from=' + encodeURIComponent(n) : '');
    }

    /** A link's query string (location.search) back to { code, name }, or null if it is not a race. */
    function parse(search) {
        var p = new URLSearchParams(search || '');
        var code = p.get('race');
        if (!code) return null;
        return { code: code, name: cleanName(p.get('from') || '') };
    }

    /** The ghost's score at a tick: its recorded points, then its final score once its run has ended. */
    function scoreAt(ghost, tick) {
        var pts = ghost && ghost.points;
        if (!pts || !pts.length) return ghost ? ghost.score || 0 : 0;
        if (tick < 0) return 0;
        return tick < pts.length ? pts[tick] : ghost.score;
    }

    /** Your score minus the ghost's at the same moment: positive is ahead. */
    function gap(mine, ghost, tick) {
        return mine - scoreAt(ghost, tick);
    }

    /** "+42 ahead", "−17 behind", "level". */
    function gapText(g) {
        if (g > 0) return '+' + g + ' ahead';
        if (g < 0) return MINUS + (-g) + ' behind';
        return 'level';
    }

    /**
     * Who leads, followed tick by tick. feed(gap) returns 'pass' the moment
     * you take the lead, 'passed' the moment they do, else null. Level is
     * nobody's lead: two unicorns at the same speed are level until one of
     * them is hit, slowed or out, so the first pass of a race is usually the
     * ghost's run ending with yours still going.
     */
    function tracker() {
        var lead = 0; // 1 you, -1 them, 0 nobody yet
        return {
            feed: function (g) {
                var now = g > 0 ? 1 : g < 0 ? -1 : 0;
                if (!now || now == lead) return null;
                lead = now;
                return now > 0 ? 'pass' : 'passed';
            },
            lead: function () { return lead; }
        };
    }

    function whose(name) { return name ? name + '\'s run' : 'their run'; }

    /**
     * The end of a race. "So close" is a near miss: within a tenth of their
     * score (or 15 points, for short runs), and never more than 50 points.
     */
    function verdict(mine, theirs, name) {
        var d = mine - theirs;
        if (d > 0) return { kind: 'beat', by: d, text: 'You beat ' + whose(name) + ' by ' + d + '!' };
        if (d == 0) return { kind: 'tie', by: 0, text: 'A dead heat with ' + whose(name) + ': ' + theirs + ' each.' };
        var short = -d;
        var close = short <= 50 && (short <= 15 || short * 10 <= theirs);
        return {
            kind: 'lost', by: short,
            text: close ? 'So close: ' + short + ' point' + (short == 1 ? '' : 's') + ' short.' :
                (name ? name + '\'s' : 'Their') + ' run wins by ' + short + ' (' + theirs + ').'
        };
    }

    /** The words that go with Send it back: your score, against theirs. */
    function sendBackText(mine, theirs) {
        var d = mine - theirs;
        if (d > 0) return 'I beat your ' + theirs + ' by ' + d + ' in Hat Dash 🦄🎩 Your move: race my ' + mine + ' on the same course:';
        if (d == 0) return 'A dead heat in Hat Dash: ' + mine + ' each 🦄🎩 Break the tie, race my run:';
        return 'Your ' + theirs + ' held off my ' + mine + ' in Hat Dash 🦄🎩 Race my run back:';
    }

    // ------------------------------------------------------------------ page
    // The live gap beside the score and the pass moment. HatDash.ghost() is the
    // ghost js/hatdash.js loaded (null before it is ready or with no race).
    function wire(win) {
        var doc = win.document, Runner = win.Runner, HatDash = win.HatDash;
        if (!doc || !Runner || !Runner.on) return;
        Runner.addStyles(
            '.race-gap { font-variant-numeric: tabular-nums; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 45%; padding: 0 6px; border-radius: 4px; }' +
            '.race-gap.ahead { color: #2e7d32; } .race-gap.behind { color: #b23c17; }' +
            '.race-gap.race-pass { background: #ffd54f; color: #222; }' +
            // a phone: the score row has no room, so the gap gets a line of its own, just above the game
            '@media (max-width: 520px) { .scores { flex-wrap: wrap; } .race-gap { order: 9; flex-basis: 100%; max-width: none; text-align: center; } }' +
            '#race-name-row { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 8px; margin: 8px 0 0; }' +
            '#race-name-row input { font-size: 16px; min-height: 44px; padding: 0 10px; width: 12em; max-width: 100%; box-sizing: border-box; }');

        var pill = null, lastText = '', track = tracker(), lastTick = -1, passAt = -1e9, passWords = '';

        function label(g) {
            if (!g) return '';
            if (g.label == 'ghost') return (HatDash.raceName || 'Ghost');
            return 'Your best';
        }
        function ensurePill() {
            if (pill) return pill;
            var row = doc.querySelector('.scores');
            if (!row) return null;
            pill = doc.createElement('div');
            pill.className = 'race-gap';
            pill.setAttribute('aria-hidden', 'true'); // too chatty for a screen reader every tick; the result card says it
            pill.hidden = true;
            var cur = row.lastElementChild;
            row.insertBefore(pill, cur || null);
            return pill;
        }
        function show(text, cls) {
            var p = ensurePill();
            if (!p) return;
            var key = text + '|' + cls;
            if (key == lastText) return;
            lastText = key;
            p.textContent = text;
            p.className = 'race-gap' + (cls ? ' ' + cls : '');
            p.hidden = !text;
        }

        Runner.on('draw', function (ctx, r) {
            var g = HatDash.ghost && HatDash.ghost();
            if (!g || !r || !r.runActive && !r.crashed) { show('', ''); return; }
            if (r.tick < lastTick) { track = tracker(); passAt = -1e9; } // a new run
            lastTick = r.tick;
            // at 'draw' the runner has moved this tick but not yet counted it: the ghost's next entry
            var mine = r.distanceMeter.getActualDistance(Math.ceil(r.distanceRan));
            var d = gap(mine, g, r.tick + 1);
            var who = label(g);
            var ev = r.crashed ? null : track.feed(d);
            if (ev == 'pass') {
                passAt = r.tick;
                var ended = g.points && r.tick + 1 >= g.points.length;
                passWords = g.label == 'ghost' ? 'You passed ' + (HatDash.raceName || 'the ghost') + (ended ? '\'s ' + g.score : '') + '!' :
                    'Past your best today' + (ended ? ' (' + g.score + ')' : '') + '!';
            }
            var passing = r.tick - passAt >= 0 && r.tick - passAt < PASS_TICKS;
            show(passing ? passWords : who + ': ' + gapText(d), passing ? 'race-pass' : d > 0 ? 'ahead' : d < 0 ? 'behind' : '');
            if (passing && ctx && !r.crashed) {
                // the moment, on the game itself: centred, halfway down (the year banner has the top),
                // gold on a dark edge so it reads on every year's sky, day or night
                var w = r.dimensions ? r.dimensions.WIDTH : 600;
                var h = r.dimensions ? r.dimensions.HEIGHT : 150;
                ctx.save();
                ctx.globalAlpha = (r.tick - passAt) > PASS_TICKS - 20 ? (PASS_TICKS - (r.tick - passAt)) / 20 : 1;
                ctx.font = 'bold 18px sans-serif';
                ctx.textAlign = 'center';
                ctx.textBaseline = 'middle';
                ctx.lineJoin = 'round';
                ctx.lineWidth = 5;
                ctx.strokeStyle = '#222';
                ctx.fillStyle = '#ffd54f';
                ctx.strokeText(passWords, w / 2, h / 2);
                ctx.fillText(passWords, w / 2, h / 2);
                ctx.restore();
            }
        });

        // Your name on the links you send (optional, kept on this device only): behind the
        // result card's "Challenge a friend" (#challenge-more), else under its buttons
        var actions = doc.getElementById('challenge-more') || doc.querySelector('#result .actions');
        if (actions && !doc.getElementById('race-name-row')) {
            var row = doc.createElement('p');
            row.id = 'race-name-row';
            row.className = 'small';
            var lab = doc.createElement('label');
            lab.setAttribute('for', 'race-name');
            lab.textContent = 'Your name on the link (optional):';
            var input = doc.createElement('input');
            input.id = 'race-name';
            input.type = 'text';
            input.maxLength = NAME_MAX;
            input.autocomplete = 'nickname';
            input.placeholder = 'e.g. Sam';
            input.value = HatDash.store ? HatDash.store.get('raceName', '') : '';
            input.addEventListener('input', function () {
                if (HatDash.store) HatDash.store.set('raceName', cleanName(input.value));
            });
            row.appendChild(lab);
            row.appendChild(input);
            if (actions.id == 'challenge-more') actions.insertBefore(row, actions.firstChild);
            else actions.parentNode.insertBefore(row, actions.nextSibling);
        }
    }

    var api = {
        NAME_MAX: NAME_MAX,
        cleanName: cleanName,
        link: link,
        parse: parse,
        scoreAt: scoreAt,
        gap: gap,
        gapText: gapText,
        tracker: tracker,
        verdict: verdict,
        sendBackText: sendBackText,
        wire: wire
    };

    if (typeof module != 'undefined' && module.exports) {
        module.exports = api;
    } else {
        root.HatDashRace = api;
        // the play page (loaded after js/hatdash.js, which makes HatDash and its store)
        if (root.document && root.Runner && root.location) {
            root.HatDash = root.HatDash || {};
            var q = parse(root.location.search);
            root.HatDash.raceName = q ? q.name : '';
            wire(root);
        }
    }
})(typeof self != 'undefined' ? self : this);
