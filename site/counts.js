/*
 * Hat Dash - games and jumps, everybody's: shows the four numbers, and on the
 * play page reports finished games.
 *
 * The numbers: counts.json (countsUrl in play/js/config.js), a small static
 * file the leaderboard server publishes about every ten minutes. They go into
 * <p data-counts>, which keeps its room from the start (play/css/play.css), so
 * nothing moves when they arrive. If the file cannot be read the line stays
 * empty. "Today" is the UTC day; once the file is from an earlier day than the
 * reader's, today's part is left out rather than shown wrong.
 *
 * The report (only where there is a game, and only after counts.json said
 * "on": true): how many games finished since the last report, their jumps and
 * their length in seconds, which the server uses to refuse impossible numbers.
 * Nothing else: no name, no device number, no cookie, no score, no mode. It
 * goes at most once in SEND_MS, and when the page is hidden or closed. One
 * that fails is dropped, never repeated, and a refusal (other than "slow down")
 * stops them until the next page load. privacy/ says the same in plain words.
 *
 * Games the bot plays are not counted. It never touches the game: it only
 * listens for the end of a run, as site/analytics.js does, and every call is
 * wrapped so an error here cannot reach the game.
 */
(function () {
    'use strict';
    var SEND_MS = 20000, MAX_GAMES = 50; // MAX_GAMES: the most the server takes in one report
    var doc = document, win = window;
    var cfg = (win.HatDash && HatDash.config) || {};
    if (!cfg.countsUrl || !win.fetch) return;

    // ------------------------------------------------------------ the numbers
    function whole(v) { return typeof v == 'number' && isFinite(v) && v >= 0 && Math.floor(v) == v; }
    function pair(x) { return !!x && whole(x.games) && whole(x.jumps); }
    function say(n, word) { return n.toLocaleString('en') + ' ' + word + (n == 1 ? '' : 's'); }
    function both(x) { return say(x.games, 'game') + ' and ' + say(x.jumps, 'jump'); }
    function sinceText(day) {
        var d = new Date(day + 'T00:00:00Z');
        return isNaN(d) ? '' : ' since ' + d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
    }
    function paint(d) {
        if (!pair(d.total) || !d.total.games) return;
        var today = d.day == new Date().toISOString().slice(0, 10) && pair(d.today) ? d.today : null;
        [].forEach.call(doc.querySelectorAll('[data-counts]'), function (box) {
            box.textContent = '';
            box.appendChild(doc.createTextNode('Everybody so far: '));
            var strong = doc.createElement('strong');
            strong.textContent = both(d.total);
            box.appendChild(strong);
            box.appendChild(doc.createTextNode(sinceText(String(d.since)) + '. '));
            if (today) box.appendChild(doc.createTextNode('Today (UTC): ' + both(today) + '. '));
            box.appendChild(doc.createTextNode('A rough count, just for fun.'));
        });
    }

    // ------------------------------------------------------------ the report
    var on = false, timer = 0, games = 0, jumps = 0, ms = 0;
    function send() {
        clearTimeout(timer);
        timer = 0;
        if (!on || !games || !cfg.api) return;
        var body = JSON.stringify({ games: games, jumps: jumps, seconds: Math.ceil(ms / 1000) });
        games = jumps = ms = 0;
        // text/plain: no preflight. keepalive: it still goes when the page is closing.
        // credentials 'omit' (sendBeacon would send this domain's cookies, Analytics' among them)
        fetch(cfg.api + '/count', {
            method: 'POST', body: body, headers: { 'content-type': 'text/plain' },
            keepalive: true, credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer'
        }).then(function (r) { if (!r.ok && r.status != 429) on = false; }).catch(function () { });
    }
    function soon() { if (on && games && !timer) timer = setTimeout(send, SEND_MS); }
    function finished(result) {
        if (win.HatDash && HatDash.botRunning) return;
        if (!result || !whole(result.jumps) || !(result.durationMs > 0) || games >= MAX_GAMES) return;
        games++;
        jumps += result.jumps;
        ms += result.durationMs;
        soon();
    }
    if (cfg.api && win.Runner && typeof Runner.on == 'function') {
        Runner.on('gameOver', function (result) { try { finished(result); } catch (e) { } });
        doc.addEventListener('visibilitychange', function () { if (doc.hidden) try { send(); } catch (e) { } });
        win.addEventListener('pagehide', function () { try { send(); } catch (e) { } });
    }

    fetch(cfg.countsUrl, { cache: 'no-cache', credentials: 'omit' }).then(function (r) {
        if (!r.ok) throw new Error(r.status);
        return r.json();
    }).then(function (d) {
        if (!d || d.on !== true) return;
        on = true;
        soon();
        paint(d);
    }).catch(function () { /* no numbers: the line stays empty, nothing is sent */ });
})();
