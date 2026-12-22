/*
 * Hat Dash - the landing page's script: Space starts a run, and (below) the top five.
 *
 * Space here goes to play/?go, which starts the run as soon as the game is
 * ready (play/js/hatdash.js). Space keeps its usual jobs where they matter:
 *   - on a link, a button, a <summary> or a form field it does what it always does;
 *   - once you have scrolled past the big button, it scrolls the page again
 *     (you are reading, not playing);
 *   - with Shift (scroll up), Ctrl, Alt or Cmd held it is left alone.
 * Without this script (or with script off) the page works as before.
 */
(function () {
    'use strict';
    var doc = document;
    doc.documentElement.classList.add('js');

    function interactive(t) {
        return !!(t && t.closest && t.closest('a, button, input, textarea, select, summary, label, [contenteditable], [tabindex]'));
    }
    /** the big button is still on screen: Space means "play" */
    function heroInView() {
        var cta = doc.querySelector('.cta');
        if (!cta) return false;
        var r = cta.getBoundingClientRect();
        return r.bottom > 0 && r.top < (window.innerHeight || doc.documentElement.clientHeight);
    }
    doc.addEventListener('keydown', function (e) {
        if (e.defaultPrevented || e.repeat || e.isComposing || e.shiftKey || e.ctrlKey || e.altKey || e.metaKey) return;
        if (e.key !== ' ' && e.code !== 'Space') return;
        if (interactive(e.target) || !heroInView()) return;
        e.preventDefault();
        doc.documentElement.classList.add('going');
        location.href = 'play/?go';
    });
})();

/*
 * The top five, in the Leaderboard panel next to "Ways to run".
 *
 * Read from the published board file (leaderboardUrl in play/js/config.js; the
 * page's connect-src must name its host). It shows the Arcade board, which is
 * where "Play now" and "Start here" lead: its keyboard list and its touch-screen
 * list as one, best first, a name's better row only, as the play page does
 * (oneBoard in play/js/hatdash.js). Names are written as text, never as HTML.
 *   - fewer than five scores: the first free place says it is open;
 *   - the file cannot be read: one line saying so. The link to the full
 *     leaderboard is in the page either way.
 */
(function () {
    'use strict';
    var doc = document;
    var rows = doc.getElementById('home-board-rows'), note = doc.getElementById('home-board-note');
    if (!rows || !note || !window.fetch) return;
    var cfg = (window.HatDash && HatDash.config) || {};
    var url = cfg.leaderboardUrl || 'leaderboard/scores.json';

    function span(cls, text) {
        var s = doc.createElement('span');
        s.className = cls;
        s.textContent = text;
        return s;
    }
    function paint(list) {
        [].forEach.call(rows.children, function (li, i) {
            var s = list[i];
            li.textContent = '';
            li.className = s ? '' : 'open-seat';
            li.appendChild(span('rank', (i + 1) + '.'));
            li.appendChild(span('who', s ? s.user : (i == list.length ? 'This place is open' : '')));
            li.appendChild(span('pts', s ? String(s.score) : ''));
        });
        note.hidden = true;
        rows.hidden = false;
    }
    function unreachable() {
        note.textContent = 'The leaderboard cannot be reached right now.';
        rows.hidden = true;
        note.hidden = false;
    }
    paint([]); // the five places, at once: the panel is its full size before the file arrives
    fetch(url, { cache: 'no-cache' }).then(function (r) {
        if (!r.ok) throw new Error(r.status);
        return r.json();
    }).then(function (data) {
        var all = [], seen = {};
        ['relaxed', 'relaxed@touch'].forEach(function (cat) {
            var list = data && data.top && data.top[cat];
            (Array.isArray(list) ? list : []).forEach(function (s) {
                if (s && typeof s.user == 'string' && typeof s.score == 'number') all.push(s);
            });
        });
        all.sort(function (a, b) { return b.score - a.score; });
        paint(all.filter(function (s) {
            var key = s.user.toLowerCase();
            if (seen[key]) return false;
            seen[key] = 1;
            return true;
        }));
    }).catch(unreachable);
})();
