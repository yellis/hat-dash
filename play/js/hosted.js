/*
 * Hat Dash - the hosted leaderboard, client side (docs/LEADERBOARD.md, "Hosted mode").
 *
 * Off unless js/config.js sets HatDash.config.api. Then:
 *
 * - A bar above the game: "Ranked: on/off" and "Playing as <name> (change)".
 *   Ranked starts ON, so a good run can go on the board from the first one,
 *   unless the player switched it off (remembered) or the published board
 *   says rankedDefault: false (the owner's switch for a busy day: players who
 *   never chose then play casually and ask the server for nothing). After an
 *   unranked run on a Random or Daily course the result card offers "Play ranked"
 *   (with the place the run would have had), once per visit if declined.
 * - The display name (and an optional profile link, js/links.js) is asked in
 *   the page, never with window.prompt: on the result card when a ranked run
 *   makes the board, or from the bar. Checked with the server's own rule
 *   before anything is sent; a refusal from the server reopens the field.
 *   "Import name" fills the name in from the profile link (the GitHub or
 *   Stack Exchange public API, only when pressed; a LinkedIn link's own words).
 * - While Ranked is on, for ranked courses (Random and Daily) the course
 *   comes from the server: a signed token fetched in the background (at page
 *   load, after every run, and again whenever it gets old while the page is
 *   in use), so starting a run never waits for the network.
 *   Runner.seedProvider (in hatdash.js) asks takeSeed() for the seed; without
 *   a fresh token the run is played on a local seed and marked offline:
 *   playable, raceable, not submittable.
 * - The server's waits are kept: a refused course (429/503) is not asked for
 *   again before its retryAfter, and failures back off up to 5 minutes, so a
 *   crowd of pages slows down when the server is busy instead of hammering it.
 * - Submit gets 202 "received" with a receipt; the result is fetched a
 *   few times with growing, jittered waits (3 tries), and unfinished
 *   receipts are kept in localStorage and asked about once on the next visit.
 * - The published scores.json carries the server's switches; a notice and
 *   "submissions paused" are shown, and no courses are fetched while tokens
 *   are off.
 *
 * Only the seed changes. The engine, the replay code and the referee are the
 * same as everywhere else.
 */
(function () {
    'use strict';

    var HatDash = window.HatDash = window.HatDash || {};
    var cfg = HatDash.config || {};
    var Sim = window.HatDashSim;
    // https (or a local test server); the room server's ?api=/path, if given, wins
    var API_RE = /^(https:\/\/[A-Za-z0-9.-]+(:\d+)?|http:\/\/(localhost|127\.0\.0\.1)(:\d+)?)(\/[A-Za-z0-9._~\/-]*)?$/;
    var api = typeof cfg.api == 'string' && API_RE.test(cfg.api) ? cfg.api.replace(/\/+$/, '') : null;
    var H = HatDash.hosted = { enabled: !!api && !cfg.apiUrl };
    if (!H.enabled) return;

    var mode = (HatDash.mode && HatDash.mode.type) || 'random';
    var rankedCourse = mode == 'random' || mode == 'daily';
    var kind = mode == 'daily' ? 'daily' : 'random';
    var ENGINE = window.Runner ? Runner.ENGINE_VERSION : 0;
    var IDLE_MS = 15 * 60000;   // stop refreshing courses after this long without any input

    var ready = null;           // { token, gotAt, maxAgeMs }
    var pending = false, failures = 0, retryAt = 0;
    var outdated = false;       // the server runs a newer engine: reload
    var serverTokens = true;    // the published board says courses are handed out
    var serverSubmits = true;
    var editFlag = false;       // the published board says "edit": true (POST /api/me is there)
    var meMissing = false;      // ...but /api/me answered 404 (an older server): no editing this visit
    var lastActivity = Date.now();
    var runs = [];              // { token, pauses } of the last few runs, for Submit
    var dailySeeds = {};        // day -> seed (from tokens and the published board)
    var last = null;            // what takeSeed() decided for the run in progress
    var pause = null;           // { count, ms, since } for the run in progress (advisory, for the server's judge)

    var clock = function () { return window.performance ? performance.now() : Date.now(); };
    function get(key, fallback) {
        try { var v = localStorage.getItem('hatdash.' + key); return v == null ? fallback : JSON.parse(v); } catch (e) { return fallback; }
    }
    function set(key, value) {
        try { localStorage.setItem('hatdash.' + key, JSON.stringify(value)); } catch (e) { }
    }
    var toast = function (text, kind2, ms) { if (HatDash.toast) HatDash.toast(text, { kind: kind2, ms: ms || 8000 }); };

    // Ranked starts ON, so the first good run can go on the board. The switch
    // above the game is the player's own choice (kept); without one, the
    // published board's rankedDefault decides (the owner turns it off on a busy
    // day, and pages that never chose stop asking for courses).
    var choice = get('ranked', null);
    if (typeof choice != 'boolean') choice = null;
    var rankedDefault = true;
    var ranked = choice != null ? choice : rankedDefault;
    function active() { return ranked && rankedCourse && serverTokens && !outdated; }

    function deviceId() {
        var id = get('device', null);
        if (typeof id != 'string' || !/^[0-9a-f]{32}$/.test(id)) {
            var b = new Uint8Array(16);
            crypto.getRandomValues(b);
            id = Array.prototype.map.call(b, function (x) { return (x < 16 ? '0' : '') + x.toString(16); }).join('');
            set('device', id);
        }
        return id;
    }

    /** fetch with a time limit: a request that hangs must not leave the page waiting for ever */
    function fetchT(url, opts, ms) {
        if (!window.AbortController) return fetch(url, opts);
        var ac = new AbortController();
        var t = setTimeout(function () { ac.abort(); }, ms);
        opts.signal = ac.signal;
        return fetch(url, opts).then(function (r) { clearTimeout(t); return r; }, function (e) { clearTimeout(t); throw e; });
    }

    function age() { return ready ? clock() - ready.gotAt : Infinity; }
    function fresh() { return !!ready && age() < ready.maxAgeMs; }

    function fetchCourse() {
        if (!active() || pending || clock() < retryAt) return;
        pending = true;
        fetchT(api + '/course?mode=' + kind + '&v=' + ENGINE, { cache: 'no-store', credentials: 'same-origin' }, 10000).then(function (r) {
            return r.json().then(function (out) { return { status: r.status, out: out }; });
        }).then(function (res) {
            pending = false;
            if (res.status == 409) { outdated = true; paint(); return; }
            if (res.status != 200 || !res.out || !res.out.ok || !res.out.token) {
                // busy or paused: not before the server's own wait (and the back-off below)
                var wait = res.out && Number(res.out.retryAfter);
                if (wait > 0) retryAt = Math.max(retryAt, clock() + Math.min(wait, 3600) * 1000);
                throw new Error(res.status);
            }
            var t = res.out.token;
            ready = { token: t, gotAt: clock(), maxAgeMs: Math.max(10000, Number(res.out.maxAgeMs) || 90000) };
            if (t.mode == 'daily') dailySeeds[t.day] = t.seed;
            var wasDown = failures > 0;
            failures = 0;
            if (wasDown) paint();
        }).catch(function () {
            pending = false;
            failures++;
            if (failures == 1) paint(); // the bar says the board cannot be reached
            // exponential, with jitter, capped at 5 minutes (never sooner than the server asked)
            retryAt = Math.max(retryAt, clock() + Math.min(300000, 5000 * Math.pow(2, failures)) * (0.7 + Math.random() * 0.6));
        });
    }

    /** The seed for the run that is starting (or null: a local random one). */
    H.takeSeed = function () {
        pause = { count: 0, ms: 0, since: null };
        if (active() && fresh()) {
            var t = ready.token;
            ready = null;
            last = { token: t, pauses: pause };
            runs.push(last);
            if (runs.length > 5) runs.shift();
            return t.seed;
        }
        last = { offline: true, ranked: ranked };
        fetchCourse();
        if (kind == 'daily') {
            var s = dailySeeds[HatDash.utcDay()];
            return s == null ? null : s;
        }
        return null;
    };


    function runFor(seed) {
        for (var i = runs.length - 1; i >= 0; i--) if (runs[i].token.seed === (seed >>> 0)) return runs[i];
        return null;
    }
    /** The token a finished run was played on, if any. */
    H.tokenFor = function (seed) { var r = runFor(seed); return r ? r.token : null; };

    /** Why a run cannot be submitted, for the result card. */
    H.whyNot = function () {
        if (!rankedCourse) return 'Not on the leaderboard: this course is just for fun. Runs on a Random or Daily course can go up.';
        if (outdated) return 'Not on the leaderboard: the game has been updated since this page loaded. Reload the page (your runs and hats are kept).';
        if (!serverTokens || !serverSubmits) return 'Not on the leaderboard: ' + (H.notice || 'it is not taking runs right now.');
        // (the card is painted at game-over: `last` is the run that just ended)
        if (last && last.offline && !last.ranked) return 'Not on the leaderboard: Ranked was off for this run, so it stays on this device. Switch "Ranked" on above the game.';
        if (failures > 0) return 'Not on the leaderboard: it could not be reached (or was too busy) when this run started, so the run stays on this device. ' +
            'The game keeps trying; once it answers, ranked runs go up again. Challenge links still work.';
        return 'Not on the leaderboard: this run started before the game could get a course from the leaderboard ' +
            '(no connection, or it was busy), and only runs on its courses can go up. The next one should be fine. Challenge links still work.';
    };

    H.dailySeed = function (day) { return dailySeeds[day]; };

    /**
     * The board as the server has it now (GET /api/scores: the same document it publishes as
     * scores.json, at most a minute old in the browser's cache). Only while Ranked is on: a
     * player who switched it off never calls the server, and reads the published file. Any
     * failure rejects, and the caller reads the published file instead.
     */
    H.liveBoard = function () {
        if (!active()) return Promise.reject(new Error('not ranked'));
        return fetchT(api + '/scores', { credentials: 'same-origin' }, 4000).then(function (r) {
            if (!r.ok) throw new Error(r.status);
            return r.json();
        }).then(function (data) {
            if (!data || !data.top || typeof data.top != 'object') throw new Error('not a board');
            return data;
        });
    };

    /** The published board: daily seeds, the server's switches and notice. */
    H.noteBoard = function (data) {
        if (!data || typeof data != 'object') return;
        var d = data.dailySeeds;
        if (d && typeof d == 'object') {
            Object.keys(d).forEach(function (day) {
                if (/^\d{4}-\d{2}-\d{2}$/.test(day) && Number.isInteger(d[day]) && dailySeeds[day] == null) dailySeeds[day] = d[day];
            });
        }
        serverTokens = data.tokens !== false;
        serverSubmits = data.submits !== false;
        H.notice = typeof data.notice == 'string' ? data.notice.slice(0, 300) : null;
        rankedDefault = data.rankedDefault !== false;
        // the server lets a player change the hat and link on rows already up (POST /api/me)
        editFlag = data.edit === true;
        if (choice == null && ranked != rankedDefault) {
            ranked = rankedDefault;
            if (ranked) fetchCourse(); else ready = null;
        }
        if (!serverTokens) ready = null;
        paint();
    };

    /* ------------------------------------------------------------ submitting */

    var receipts = get('receipts', []);   // [{ r, at }] waiting for a verdict
    if (!Array.isArray(receipts)) receipts = [];
    function keepReceipt(r) {
        receipts = receipts.filter(function (x) { return x && x.r !== r && Date.now() - x.at < 86400000; });
        receipts.push({ r: r, at: Date.now() });
        set('receipts', receipts.slice(-20));
    }
    function dropReceipt(r) {
        receipts = receipts.filter(function (x) { return x && x.r !== r; });
        set('receipts', receipts);
    }

    /** Ask about a receipt: up to `tries` times, waiting 2 s, 6 s, 18 s ... (+-30%). */
    function poll(receipt, tries, done, quiet) {
        var n = 0;
        function again() {
            n++;
            setTimeout(function () {
                fetchT(api + '/result/' + receipt, { cache: 'no-store', credentials: 'same-origin' }, 10000).then(function (r) {
                    return r.json().then(function (out) { return { status: r.status, out: out }; });
                }).then(function (res) {
                    var o = res.out || {};
                    if (o.status == 'done') { dropReceipt(receipt); return done({ ok: !!o.ok, message: String(o.message || '') }); }
                    if (o.status == 'unknown') { dropReceipt(receipt); return; }
                    throw new Error('pending');
                }).catch(function () {
                    if (n < tries) return again();
                    if (!quiet) done({ ok: true, queued: true, message: 'Your run is in the referee\'s queue. It will be on the board once refereed (the page will tell you next time, too).' });
                });
            }, 2000 * Math.pow(3, n - 1) * (0.7 + Math.random() * 0.6));
        }
        again();
    }

    /**
     * POST the run. done({ ok, message }) is called with "received" (received:
     * true) and again with the verdict (queued: true when the referee had not
     * answered after a few tries: not a verdict yet). A refusal worth retrying (too many at once, busy, no
     * connection) has retryIn: the seconds to wait (the server's own wait if
     * it gave one), and a message that says plainly which it was.
     */
    H.submit = function (name, code, done) {
        var run = null;
        try { run = runFor(Sim.decode(code).seed); } catch (e) { }
        if (!run) return done({ ok: false, message: H.whyNot() });
        var body = { name: name, deviceId: deviceId(), token: run.token, code: code, engineVersion: ENGINE };
        if (H.link()) body.link = H.link();
        if (run.pauses) body.pauses = { count: run.pauses.count, ms: Math.round(run.pauses.ms) };
        fetchT(api + '/submit', {
            method: 'POST', cache: 'no-store', credentials: 'same-origin',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(body)
        }, 20000).then(function (r) {
            return r.json().then(function (out) {
                if (r.status == 409 && out.code == 'update') outdated = true;
                if (r.status == 202 && out.receipt) {
                    keepReceipt(out.receipt);
                    done({ ok: true, received: true, message: String(out.message || 'Received.') });
                    return poll(out.receipt, 3, done);
                }
                var code2 = String(out.code || r.status), wait = Math.max(5, Math.min(600, Number(out.retryAfter) || 60));
                if (r.status == 429) return done({ ok: false, code: code2, retryIn: wait, message: 'Several runs went up from here in a short time, so the leaderboard asked for a short wait.' });
                if (r.status == 503 && code2 == 'paused') return done({ ok: false, code: code2, message: (H.notice || 'The leaderboard is not taking runs right now.') + ' Your run is kept on this card while the page is open.' });
                if (r.status == 503) return done({ ok: false, code: code2, retryIn: wait, message: 'The leaderboard is busy refereeing other runs.' });
                done({ ok: false, code: code2, message: String(out.message || 'The leaderboard said ' + r.status + '.') });
            });
        }).catch(function () {
            done({ ok: false, code: 'net', retryIn: 20, message: navigator.onLine === false ? 'This device is offline.' : 'The leaderboard could not be reached (it may be down for a moment).' });
        });
    };

    // verdicts that arrived after the page was closed (only receipts from earlier visits)
    var earlier = receipts.slice(-5);
    setTimeout(function () {
        earlier.forEach(function (x) {
            if (!x || typeof x.r != 'string' || !/^[0-9a-f]{20}$/.test(x.r)) return;
            if (Date.now() - x.at > 86400000) return dropReceipt(x.r);
            poll(x.r, 1, function (out) { toast('Earlier run: ' + out.message, out.ok ? 'hat' : 'bad', 9000); }, true);
        });
    }, 3000 + Math.random() * 3000);

    /* ------------------------------------------------------------ the name */

    // The server's rule (tools/hosted/guard.js, Names.clean), so the page can
    // explain a refusal before anything is sent. The server also reads a
    // blocklist file this page cannot see: its answer is shown in the same place.
    var BLOCKED = ['fuck', 'shit', 'cunt', 'bitch', 'whore', 'nazi', 'hitler', 'porn',
        'faggot', 'retard', 'killyourself',
        'admin', 'moderator', 'hatdashteam', 'official', 'stackexchange', 'stackoverflow'];
    var FOLD = { '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't', '@': 'a', '$': 's', '!': 'i', '|': 'i' };
    var RE = (function () {
        try {
            return { bad: new RegExp('[\\p{C}\\p{M}]', 'u'), ok: new RegExp('^[\\p{L}\\p{N} ._\'-]+$', 'u'), word: new RegExp('[\\p{L}\\p{N}]', 'u'),
                notName: new RegExp('[^\\p{L}\\p{N} ._\'-]', 'gu') };
        } catch (e) { // a browser without Unicode property escapes: the server decides
            return { notName: /[<>"`\\\/:;,!?@#$%^&*()+=\[\]{}|~\u0000-\u001f]/g, bad: /[\u0000-\u001f\u007f-\u009f​-‏‪-‮⁦-⁩]/, ok: /^[^<>"`\\\/:;,!?@#$%^&*()+=\[\]{}|~]+$/, word: /[^ ._'-]/ };
        }
    })();
    var CHARS = 'Letters, digits, spaces and . _ - \' only, please.';
    function skeleton(s) {
        return String(s).toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '')
            .replace(/[013457@$!|]/g, function (c) { return FOLD[c]; }).replace(/[^a-z]/g, '');
    }
    /** raw -> { ok, name } or { ok: false, message }, as the server would answer */
    H.checkName = function (raw) {
        if (typeof raw != 'string' || !raw.trim()) return { ok: false, message: 'Need a name.' };
        var name = raw.normalize('NFKC').replace(/\s+/g, ' ').trim();
        if (RE.bad.test(name) || !RE.ok.test(name)) return { ok: false, message: CHARS };
        var len = Array.from(name).length;
        if (len < 2 || len > 20) return { ok: false, message: 'Names are 2 to 20 characters (that one is ' + len + ').' };
        if (!RE.word.test(name)) return { ok: false, message: 'Need a name.' };
        var sk = skeleton(name);
        if (BLOCKED.some(function (w) { return sk.indexOf(w) >= 0; })) return { ok: false, message: 'The board does not take that one (or anything that looks official). Please pick another name.' };
        return { ok: true, name: name };
    };
    /** the saved name, if it still passes the rule ('' if none) */
    H.name = function () {
        var n = get('name', '');
        var c = typeof n == 'string' ? H.checkName(n) : null;
        return c && c.ok ? c.name : '';
    };
    H.setName = function (name) {
        set('name', name);
        // one name for the player: challenge links (js/race.js) take it too, unless they have their own
        if (!get('raceName', '')) {
            var rname = window.HatDashRace ? HatDashRace.cleanName(name) : name;
            set('raceName', rname);
            var rn = document.getElementById('race-name');
            if (rn && !rn.value) rn.value = rname;
        }
        paint();
    };
    /** the saved profile link, rebuilt by the shared rule (js/links.js), or '' */
    H.link = function () {
        var L = window.HatDashLinks, l = get('link', '');
        var c = L && typeof l == 'string' && l ? L.clean(l) : null;
        return c && c.ok ? c.link : '';
    };
    H.setLink = function (link) { set('link', link || ''); };

    /**
     * Sending by itself (hatdash.auto): unset until the player first puts a run up
     * by pressing the button (then true: later bests go up as the card opens).
     * "Ask me first" sets false, and only "Send my bests by themselves" sets it back.
     * Returns true, false or null (never chosen).
     */
    H.auto = function () { var a = get('auto', null); return typeof a == 'boolean' ? a : null; };
    H.setAuto = function (on) { set('auto', !!on); };

    /**
     * A name for the board from a profile link (already cleaned by js/links.js):
     * the GitHub or Stack Exchange public API (asked only when the player presses
     * Import; no credentials, no referrer), or a LinkedIn link's own words (it has
     * no public API). Fitted to the board's rule. back({ ok, name, from } | { ok: false, message }).
     */
    function decodeEntities(s) {
        // the Stack Exchange API sends names HTML-encoded; decoded by hand, never through the DOM
        return String(s).replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos|#39);/gi, function (m, e) {
            e = e.toLowerCase();
            if (e[0] == '#') { var n = e[1] == 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); try { return String.fromCodePoint(n); } catch (err) { return ''; } }
            return { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", '#39': "'" }[e] || '';
        });
    }
    /** a display name made to pass the board's rule (characters, 2 to 20), or '' */
    H.fitName = function (raw) {
        var s = String(raw || '').normalize('NFKC').replace(RE.notName, ' ').replace(/\s+/g, ' ').trim();
        if (Array.from(s).length > 20) {
            var words = s.split(' '), two = words.length > 1 ? words[0] + ' ' + words[words.length - 1] : '';
            s = two && Array.from(two).length <= 20 ? two : Array.from(s).slice(0, 20).join('').trim();
        }
        var c = H.checkName(s);
        return c.ok ? c.name : '';
    };
    H.importName = function (link, back) {
        var L = window.HatDashLinks, c = L && link ? L.clean(link) : null;
        if (!c || !c.ok || !c.link) return back({ ok: false, message: 'Paste your profile link first.' });
        var u = new URL(c.link), parts = u.pathname.split('/').filter(Boolean);
        var getJSON = function (url) {
            return fetchT(url, { cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer' }, 8000).then(function (r) {
                if (!r.ok) throw new Error(r.status);
                return r.json();
            });
        };
        var finish = function (raw, fallback) {
            var n = H.fitName(raw) || H.fitName(fallback);
            if (!n) return back({ ok: false, message: 'That profile\'s name does not fit the board (2 to 20 letters and digits). Type one instead.' });
            back({ ok: true, name: n, from: c.site });
        };
        var failed = function () { back({ ok: false, message: 'Could not read that profile just now. Type your name instead.' }); };
        if (c.site == 'GitHub') {
            return getJSON('https://api.github.com/users/' + encodeURIComponent(parts[0])).then(function (j) {
                finish(j && typeof j.name == 'string' && j.name ? j.name : '', j && j.login || parts[0]);
            }).catch(function () { finish(parts[0]); }); // the user name is in the link anyway
        }
        if (c.site == 'LinkedIn') {
            // linkedin.com/in/ann-smith-1a2b3c: the words, without the trailing code
            var words = parts[1].split('-').filter(function (w) { return w && !/\d/.test(w); });
            return finish(words.map(function (w) { return w.charAt(0).toUpperCase() + w.slice(1); }).join(' '));
        }
        var SE = 'https://api.stackexchange.com/2.3/';
        var host = u.hostname, id = parts[1];
        var site = function (siteHost, userId) {
            return getJSON(SE + 'users/' + encodeURIComponent(userId) + '?site=' + encodeURIComponent(siteHost)).then(function (j) {
                var it = j && Array.isArray(j.items) && j.items[0];
                if (!it || typeof it.display_name != 'string') throw new Error('none');
                finish(decodeEntities(it.display_name));
            });
        };
        if (host != 'stackexchange.com') return site(host, id).catch(failed);
        // the network profile (stackexchange.com/users/<account id>): its first site's name
        getJSON(SE + 'users/' + encodeURIComponent(id) + '/associated?pagesize=1').then(function (j) {
            var it = j && Array.isArray(j.items) && j.items[0];
            var h = it && typeof it.site_url == 'string' ? it.site_url.replace(/^https:\/\//, '') : '';
            if (!it || !/^[a-z0-9.-]{3,100}$/.test(h)) throw new Error('none');
            return site(h, it.user_id);
        }).catch(failed);
    };

    /**
     * The profile sites the link may point at, in words, for a label: js/links.js's own
     * SITES wording when it exports one ("a GitHub, ... or Stack Exchange profile"),
     * so the two never drift; else today's list.
     */
    H.linkSites = function () {
        var L = window.HatDashLinks, s = L && L.SITES;
        if (Array.isArray(s)) s = s.length > 1 ? s.slice(0, -1).join(', ') + ' or ' + s[s.length - 1] : s.join('');
        if (typeof s == 'string' && s.trim()) {
            s = s.trim().replace(/^an? /i, '').replace(/ profiles?\.?$/i, '');
            if (s) return s;
        }
        return 'GitHub, Stack Overflow, Stack Exchange or LinkedIn';
    };

    var formSeq = 0;
    var NAME_HINT = '2 to 20 characters: letters, digits, spaces and . _ - \'. Everyone sees it on the board.';
    /**
     * An in-page name field (instead of window.prompt). opts: { value, label,
     * action ('Save'), error, onSave(name, form), onCancel(), compact }. compact
     * (the result card): the action button sits beside the name, and the
     * optional profile link folds under a toggle, so the whole field is a few
     * lines where the player is looking. The engine and
     * the page's shortcuts ignore keys typed into an input, so typing never
     * jumps the unicorn. Returns the <form>; form.fail(message) shows a refusal.
     */
    H.nameForm = function (opts) {
        opts = opts || {};
        var n = ++formSeq;
        var form = document.createElement('form');
        form.className = 'name-form';
        form.noValidate = true;
        form.setAttribute('aria-label', opts.label || 'Your name on the leaderboard');
        var label = document.createElement('label');
        label.htmlFor = 'hd-name-' + n;
        label.className = 'name-label';
        label.textContent = opts.label || 'Your name on the leaderboard';
        var row = document.createElement('span');
        row.className = 'name-row';
        var input = document.createElement('input');
        input.type = 'text';
        input.id = 'hd-name-' + n;
        input.name = 'nickname';
        input.autocomplete = 'nickname';
        input.setAttribute('autocapitalize', 'words');
        input.setAttribute('autocorrect', 'off');
        input.spellcheck = false;
        input.setAttribute('enterkeyhint', 'done');
        input.maxLength = 40; // over 20 is allowed to be typed, so the page can say why it is too long
        input.value = opts.value || '';
        input.setAttribute('aria-describedby', 'hd-name-hint-' + n);
        var ok = document.createElement('button');
        ok.type = 'submit';
        ok.className = 'btn btn-primary';
        ok.textContent = opts.action || 'Save';
        var cancel = document.createElement('button');
        cancel.type = 'button';
        cancel.className = 'btn';
        cancel.textContent = 'Cancel';
        var hint = document.createElement('p');
        hint.id = 'hd-name-hint-' + n;
        hint.className = 'name-hint muted small';
        hint.setAttribute('aria-live', 'polite');
        row.appendChild(input);
        form.appendChild(label);
        form.appendChild(row);
        form.appendChild(hint);

        if (opts.compact) { form.classList.add('name-compact'); row.appendChild(ok); }

        // the optional profile link: a few profile sites only (js/links.js says why)
        var L = window.HatDashLinks, linkInput = null, linkHint = null, linkBox = form;
        if (L && opts.link !== false) {
            // compact: behind "Add a profile link" (open when there is one already)
            if (opts.compact) {
                linkBox = document.createElement('details');
                linkBox.className = 'name-more';
                if (H.link()) linkBox.setAttribute('open', '');
                var more = document.createElement('summary');
                more.className = 'small';
                more.textContent = 'Add a profile link (optional)';
                linkBox.appendChild(more);
                form.appendChild(linkBox);
            }
            var linkLabel = document.createElement('label');
            linkLabel.htmlFor = 'hd-link-' + n;
            linkLabel.className = 'name-label';
            linkLabel.textContent = 'Profile link (optional): ' + H.linkSites();
            linkInput = document.createElement('input');
            linkInput.type = 'url';
            linkInput.id = 'hd-link-' + n;
            linkInput.name = 'url';
            linkInput.autocomplete = 'url';
            linkInput.setAttribute('autocapitalize', 'none');
            linkInput.setAttribute('autocorrect', 'off');
            linkInput.spellcheck = false;
            linkInput.setAttribute('enterkeyhint', 'done');
            linkInput.placeholder = 'github.com/you';
            linkInput.maxLength = L.MAX;
            linkInput.value = H.link();
            linkInput.setAttribute('aria-describedby', 'hd-link-hint-' + n);
            linkHint = document.createElement('p');
            linkHint.id = 'hd-link-hint-' + n;
            linkHint.className = 'name-hint muted small';
            linkHint.setAttribute('aria-live', 'polite');
            var linkRow = document.createElement('span');
            linkRow.className = 'name-row';
            linkRow.appendChild(linkInput);
            // Import: the name from that profile (only when pressed: the page asks that site's public API)
            var imp = document.createElement('button');
            imp.type = 'button';
            imp.className = 'btn name-import';
            imp.textContent = 'Import name';
            imp.title = 'Fill in your name from this profile';
            linkRow.appendChild(imp);
            linkBox.appendChild(linkLabel);
            linkBox.appendChild(linkRow);
            linkBox.appendChild(linkHint);
        }
        var buttons = document.createElement('span');
        buttons.className = 'name-row name-buttons';
        if (!opts.compact) buttons.appendChild(ok);
        else cancel.className = 'link-btn small';
        buttons.appendChild(cancel);
        form.appendChild(buttons);

        var LINK_HINT = 'Shown next to your name on the board. "Import name" fills your name in from it.';
        function showLink(msg) {
            if (!linkHint) return;
            linkHint.textContent = msg || LINK_HINT;
            linkHint.classList.toggle('name-bad', !!msg);
            if (msg) linkInput.setAttribute('aria-invalid', 'true'); else linkInput.removeAttribute('aria-invalid');
        }
        if (linkInput) {
            linkInput.addEventListener('input', function () { showLink(''); });
            imp.onclick = function () {
                var lc = L.clean(linkInput.value);
                if (!lc.ok || !lc.link) { showLink(lc.ok ? 'Paste your profile link first, then press Import name.' : lc.message); try { linkInput.focus(); } catch (e) { } return; }
                linkInput.value = lc.link;
                imp.disabled = true;
                imp.textContent = 'Importing…';
                H.importName(lc.link, function (res) {
                    imp.disabled = false;
                    imp.textContent = 'Import name';
                    if (!res.ok) { showLink(res.message); try { input.focus(); } catch (e) { } return; }
                    input.value = res.name;
                    tried = false;
                    show('');
                    hint.textContent = 'From your ' + res.from + ' profile. Change it if you like.';
                    try { input.focus(); } catch (e) { }
                });
            };
            linkInput.addEventListener('blur', function () { var c = L.clean(linkInput.value); showLink(c.ok ? '' : c.message); });
            linkInput.addEventListener('keydown', function (e) {
                if (e.key == 'Escape' || e.keyCode == 27) { e.preventDefault(); cancel.click(); }
            });
            showLink('');
        }
        var tried = false;
        function show(msg) {
            hint.textContent = msg || NAME_HINT;
            hint.classList.toggle('name-bad', !!msg);
            if (msg) input.setAttribute('aria-invalid', 'true'); else input.removeAttribute('aria-invalid');
        }
        form.fail = function (msg) { tried = true; show(msg); ok.disabled = false; try { input.focus(); } catch (e) { } };
        // quiet: nobody pressed anything (the run went up by itself), so the focus stays put
        // and Space on the card still means Play again
        form.failLink = function (msg, quiet) {
            ok.disabled = false;
            if (!linkInput) { if (quiet) { tried = true; show(msg); return; } return form.fail(msg); }
            if (linkBox !== form) linkBox.setAttribute('open', '');
            showLink(msg);
            if (!quiet) { try { linkInput.focus(); } catch (e) { } }
        };
        form.busy = function (on) { ok.disabled = !!on; };
        input.addEventListener('input', function () {
            var c = H.checkName(input.value);
            // explain as soon as it is wrong, but do not scold the first letter
            show(c.ok || (!tried && Array.from(input.value.trim()).length < 2) ? '' : c.message);
        });
        input.addEventListener('keydown', function (e) {
            if (e.key == 'Escape' || e.keyCode == 27) { e.preventDefault(); cancel.click(); }
        });
        form.addEventListener('submit', function (e) {
            e.preventDefault();
            var c = H.checkName(input.value);
            if (!c.ok) return form.fail(c.message);
            show('');
            if (linkInput) {
                var lc = L.clean(linkInput.value);
                if (!lc.ok) { if (linkBox !== form) linkBox.setAttribute('open', ''); showLink(lc.message); try { linkInput.focus(); } catch (err) { } return; }
                showLink('');
                H.setLink(lc.link);
                linkInput.value = lc.link;
            }
            if (opts.onSave) opts.onSave(c.name, form);
        });
        cancel.onclick = function () { if (opts.onCancel) opts.onCancel(); };
        show(opts.error || '');
        if (opts.error) tried = true;
        form.focusInput = function () {
            try { input.focus({ preventScroll: true }); } catch (e) { }
            // a phone's keyboard covers the lower half: keep the field in view
            try { input.scrollIntoView({ block: 'center' }); } catch (e) { }
        };
        return form;
    };

    function setRanked(on) {
        ranked = choice = !!on; // the player's own choice, kept over the board's default
        set('ranked', ranked);
        if (ranked) { failures = 0; retryAt = 0; fetchCourse(); } else ready = null;
        paint();
    }

    /** call back(true) once a fresh course is at hand, or back(false) after ms */
    H.whenReady = function (ms, back) {
        var until = clock() + ms;
        (function check() {
            if (fresh()) return back(true);
            if (!active() || clock() > until) return back(false);
            fetchCourse();
            setTimeout(check, 100);
        })();
    };

    /* ------------------------------------- after an unranked run: the offer */

    var offerDismissed = false; // "Not now": for the rest of this visit
    /** an unranked run on a ranked course, with the leaderboard open: worth offering Ranked */
    H.offerable = function () { return !ranked && rankedCourse && serverTokens && serverSubmits && !outdated && !offerDismissed; };
    /**
     * The box on the result card: "That would have been #12. Play the next one
     * ranked?" place: the rank this run would have had, or 0. start(): what
     * Play again does (the page's own button).
     */
    H.offer = function (place, start) {
        var box = document.createElement('div');
        box.className = 'ranked-offer';
        box.setAttribute('role', 'group');
        box.setAttribute('aria-label', 'Play ranked');
        var p = document.createElement('p');
        var b = document.createElement('b');
        b.textContent = place ? 'That would have been #' + place + ' on the leaderboard.' : 'Want your runs on the leaderboard?';
        p.appendChild(b);
        p.appendChild(document.createTextNode(' Play the next one ranked: if it makes the board, you pick a name and it goes up.'));
        var row = document.createElement('p');
        row.className = 'ranked-offer-row';
        var go = document.createElement('button');
        go.type = 'button';
        go.className = 'btn btn-primary';
        go.textContent = 'Play ranked';
        var see = document.createElement('a');
        see.href = '#leaderboard';
        see.textContent = 'See the leaderboard';
        var later = document.createElement('button');
        later.type = 'button';
        later.className = 'link-btn';
        later.textContent = 'Not now';
        row.appendChild(go);
        row.appendChild(see);
        row.appendChild(later);
        box.appendChild(p);
        box.appendChild(row);
        go.onclick = function () {
            go.disabled = true;
            go.textContent = 'Getting a course…';
            setRanked(true);
            // the run must start on a course from the server, or it could not be submitted
            H.whenReady(5000, function (ok) {
                box.remove();
                if (!ok) return toast('The leaderboard could not be reached just now. Ranked is on: press Play again in a moment.', 'bad', 6000);
                if (start) start();
            });
        };
        later.onclick = function () { offerDismissed = true; box.remove(); };
        return box;
    };

    /* ------------------------- the hat and link on rows already up (/api/me) */

    // Shown only when the published board says "edit": true, and never again this
    // visit once /api/me answers 404 (an older server). The browser's device
    // number is what proves the rows are this player's.
    H.canEdit = function () { return editFlag && !meMissing; };

    /** the hat the player picked here (a Wardrobe id), '' for "each run's rarest", or null (never picked) */
    H.wear = function () { var w = get('wear', null); return typeof w == 'string' && /^[a-z0-9-]{0,40}$/.test(w) ? w : null; };
    H.setWear = function (id) { set('wear', id || ''); };

    /**
     * POST /api/me. fields: {} reads; { hat } or { link } changes them for every row of
     * this player. back({ ok: true, me }) or back({ ok: false, code, message }).
     */
    H.me = function (fields, back) {
        if (!H.canEdit()) return back({ ok: false, code: 'off', message: '' });
        var body = { deviceId: deviceId() };
        if (fields && typeof fields.hat == 'string') body.hat = fields.hat;
        if (fields && typeof fields.link == 'string') body.link = fields.link;
        fetchT(api + '/me', {
            method: 'POST', cache: 'no-store', credentials: 'same-origin',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(body)
        }, 15000).then(function (r) {
            return r.json().catch(function () { return {}; }).then(function (out) {
                out = out && typeof out == 'object' ? out : {};
                if (r.status == 200 && out.ok) return back({ ok: true, me: out });
                var code = String(out.code || r.status);
                if (r.status == 404 && code != 'no-rows') {
                    // no such path: an older server. Editing stays hidden for this visit.
                    meMissing = true;
                    paint();
                    return back({ ok: false, code: 'missing', message: '' });
                }
                if (r.status == 429) return back({ ok: false, code: code, message: 'Too many changes in a short time. Try again in a minute.' });
                if (r.status == 503) return back({ ok: false, code: code, message: (H.notice || 'The leaderboard is not taking changes right now.') });
                back({ ok: false, code: code, message: String(out.message || 'The leaderboard said ' + r.status + '.') });
            });
        }).catch(function () {
            back({ ok: false, code: 'net', message: navigator.onLine === false ? 'This device is offline.' : 'The leaderboard could not be reached.' });
        });
    };

    var editSeq = 0;
    /** a button that gives the keys back after a mouse click (Space must start the next run, not press it again) */
    function quietButton(cls, text, onclick) {
        var b = document.createElement('button');
        b.type = 'button';
        b.className = cls;
        b.textContent = text;
        b.addEventListener('click', function (e) {
            onclick(e);
            if (e.detail > 0 && b.blur) b.blur();
        });
        return b;
    }
    /**
     * Which hat this player's rows wear, with a way to pick another of the hats the
     * referee proved in their runs, and the profile link on those rows (add, change,
     * remove). opts: { card (the result card: the link line shows only once there is
     * a link or it is asked for), onReady(me), onChange(me) }. Call .load(); .openLink() shows the
     * link field. The element removes itself if the server has no /api/me.
     */
    H.meEditor = function (opts) {
        opts = opts || {};
        var n = ++editSeq;
        var box = document.createElement('div');
        box.className = 'me-edit';
        box.setAttribute('role', 'group');
        box.setAttribute('aria-label', 'Your rows on the board');
        var hatLine = document.createElement('div');
        hatLine.className = 'me-hat';
        var pick = document.createElement('div');
        pick.className = 'me-pick';
        pick.setAttribute('role', 'group');
        pick.setAttribute('aria-label', 'The hat your rows wear');
        pick.hidden = true;
        var linkLine = document.createElement('p');
        linkLine.className = 'me-link small';
        var status = document.createElement('p');
        status.className = 'me-status small';
        status.setAttribute('aria-live', 'polite');
        status.hidden = true;
        box.appendChild(hatLine);
        box.appendChild(pick);
        box.appendChild(linkLine);
        box.appendChild(status);
        var me = null, busy = false, linkOpen = false, wantLink = false, ready = false;

        function say(text, bad) {
            status.textContent = text || '';
            status.hidden = !text;
            status.classList.toggle('me-bad', !!bad);
        }
        function hatName(id) { return HatDash.boardHatName ? HatDash.boardHatName(id) : id; }
        function picture(id) {
            if (!HatDash.boardHat) return null;
            try { var c = HatDash.boardHat({ hats: id ? [id] : [] }); c.setAttribute('aria-hidden', 'true'); c.removeAttribute('role'); c.removeAttribute('title'); return c; } catch (e) { return null; }
        }
        function change(fields, done) {
            if (busy) return;
            busy = true;
            box.classList.add('me-busy');
            say('Saving…');
            H.me(fields, function (res) {
                busy = false;
                box.classList.remove('me-busy');
                if (!res.ok) {
                    if (res.code == 'missing') return box.remove();
                    if (done) done(res);
                    return say(res.message, res.code != 'no-rows');
                }
                me = res.me;
                if (done) done(res);
                paintMe();
                if (opts.onChange) opts.onChange(me);
                say(String(me.message || 'Saved.'));
            });
        }
        function paintHat() {
            hatLine.textContent = '';
            pick.textContent = '';
            var hats = Array.isArray(me.hats) ? me.hats.filter(function (x) { return typeof x == 'string' && /^[a-z0-9-]{1,40}$/.test(x); }) : [];
            hatLine.hidden = !hats.length;
            if (!hats.length) { pick.hidden = true; return; }
            var worn = me.hat && hats.indexOf(me.hat) >= 0 ? me.hat : null;
            var pic = picture(worn || hats[0]);
            if (pic) hatLine.appendChild(pic);
            var words = document.createElement('span');
            words.textContent = worn ? 'Your rows wear the ' + hatName(worn) + '. ' : 'Each of your rows wears the rarest hat its run earned. ';
            hatLine.appendChild(words);
            // a choice only when there is one to make (rows put up before the server kept hats have none)
            if (hats.length < 2) return;
            var other = quietButton('link-btn', pick.hidden ? 'Pick another hat' : 'Close', function (e) {
                pick.hidden = !pick.hidden;
                other.textContent = pick.hidden ? 'Pick another hat' : 'Close';
                other.setAttribute('aria-expanded', pick.hidden ? 'false' : 'true');
                // a keyboard: on to the first hat
                if (!pick.hidden && e.detail === 0) { var f = pick.querySelector('button'); if (f) try { f.focus(); } catch (err) { } }
            });
            other.setAttribute('aria-expanded', pick.hidden ? 'false' : 'true');
            other.setAttribute('aria-controls', 'me-pick-' + n);
            pick.id = 'me-pick-' + n;
            hatLine.appendChild(other);
            var choices = [''].concat(hats);
            choices.forEach(function (id) {
                var on = (id || null) === worn;
                var b = quietButton('btn me-hat-btn', '', function () {
                    if (on) return;
                    change({ hat: id }, function (res) { if (res.ok) H.setWear(id); });
                });
                b.setAttribute('aria-pressed', on ? 'true' : 'false');
                var p = id ? picture(id) : null;
                if (p) b.appendChild(p);
                b.appendChild(document.createTextNode(id ? hatName(id) : 'Each run\'s rarest'));
                pick.appendChild(b);
            });
        }
        function paintLink() {
            linkLine.textContent = '';
            var L = window.HatDashLinks, cur = me.link && L && L.safe ? L.safe(me.link) : null;
            if (linkOpen) return linkForm(cur);
            linkLine.hidden = opts.card && !cur && !wantLink;
            if (cur) {
                linkLine.appendChild(document.createTextNode('Your link: '));
                var a = document.createElement('a');
                a.href = cur.link;
                a.rel = 'nofollow ugc noopener noreferrer';
                a.target = '_blank';
                a.className = 'board-link';
                a.textContent = cur.site;
                linkLine.appendChild(a);
                linkLine.appendChild(document.createTextNode(' '));
                linkLine.appendChild(quietButton('link-btn', 'Change', function () { openLink(true); }));
                linkLine.appendChild(quietButton('link-btn', 'Remove', function () {
                    change({ link: '' }, function (res) { if (res.ok) H.setLink(''); });
                }));
            } else {
                linkLine.appendChild(quietButton('link-btn', 'Add a profile link', function () { openLink(true); }));
            }
        }
        function linkForm(cur) {
            linkLine.hidden = false;
            var L = window.HatDashLinks;
            var form = document.createElement('form');
            form.className = 'me-link-form';
            form.noValidate = true;
            var label = document.createElement('label');
            label.htmlFor = 'me-link-' + n;
            label.className = 'name-label';
            label.textContent = 'Profile link: ' + H.linkSites();
            var row = document.createElement('span');
            row.className = 'name-row';
            var input = document.createElement('input');
            input.type = 'url';
            input.id = 'me-link-' + n;
            input.autocomplete = 'url';
            input.setAttribute('autocapitalize', 'none');
            input.setAttribute('autocorrect', 'off');
            input.spellcheck = false;
            input.setAttribute('enterkeyhint', 'done');
            input.placeholder = 'github.com/you';
            input.maxLength = L ? L.MAX : 200;
            input.value = cur ? cur.link : H.link();
            var save = document.createElement('button');
            save.type = 'submit';
            save.className = 'btn btn-primary';
            save.textContent = 'Save';
            var cancel = quietButton('link-btn small', 'Cancel', function () { closeLink(); });
            var hint = document.createElement('p');
            hint.className = 'name-hint muted small';
            hint.id = 'me-link-hint-' + n;
            hint.setAttribute('aria-live', 'polite');
            hint.textContent = 'It shows next to your name on all your rows.';
            input.setAttribute('aria-describedby', hint.id);
            row.appendChild(input);
            row.appendChild(save);
            row.appendChild(cancel);
            form.appendChild(label);
            form.appendChild(row);
            form.appendChild(hint);
            linkLine.appendChild(form);
            var bad = function (msg) {
                hint.textContent = msg;
                hint.classList.add('name-bad');
                input.setAttribute('aria-invalid', 'true');
                try { input.focus(); } catch (e) { }
            };
            input.addEventListener('keydown', function (e) {
                if (e.key == 'Escape' || e.keyCode == 27) { e.preventDefault(); closeLink(); }
            });
            form.addEventListener('submit', function (e) {
                e.preventDefault();
                var c = L ? L.clean(input.value) : { ok: false, message: 'Links are not available right now.' };
                if (!c.ok) return bad(c.message);
                save.disabled = true;
                change({ link: c.link }, function (res) {
                    save.disabled = false;
                    if (!res.ok) return bad(res.message);
                    H.setLink(res.me.link || '');
                    linkOpen = false;
                });
            });
            form.focusInput = function () { try { input.focus({ preventScroll: true }); input.scrollIntoView({ block: 'center' }); } catch (e) { } };
            box.linkForm = form;
        }
        function closeLink() {
            linkOpen = false;
            paintLink();
            var b = linkLine.querySelector('button');
            if (b && b.focus) { try { b.focus({ preventScroll: true }); } catch (e) { } }
        }
        function openLink(focus) {
            wantLink = true;
            if (!me) return;
            linkOpen = true;
            paintLink();
            if (focus && box.linkForm) box.linkForm.focusInput();
        }
        function paintMe() {
            if (!me) return;
            var none = !me.rows && !(Array.isArray(me.hats) && me.hats.length);
            if (none) {
                hatLine.hidden = pick.hidden = linkLine.hidden = true;
                return say('Nothing on the board from this browser yet. Once a run is up, its hat and link can be changed here.');
            }
            paintHat();
            paintLink();
        }
        box.openLink = function () { openLink(true); };
        box.load = function () {
            hatLine.hidden = linkLine.hidden = true;
            if (!opts.card) say('Asking the leaderboard…');
            H.me({}, function (res) {
                if (!res.ok) {
                    if (res.code == 'missing' || res.code == 'off') return box.remove();
                    return say(res.message, res.code != 'no-rows');
                }
                me = res.me;
                say('');
                paintMe();
                if (!ready) { ready = true; if (opts.onReady) opts.onReady(me); }
                // the hat picked here before (a server may have lost it): sent once more
                var w = H.wear(), hats = Array.isArray(me.hats) ? me.hats : [];
                if (w != null && me.rows && (w ? hats.indexOf(w) >= 0 && me.hat !== w : me.hat != null)) change({ hat: w });
            });
        };
        return box;
    };

    /* ---------------------------------------- the bar above the game */

    // "Ranked: on   Playing as Ann (change)": the player's name at the top of
    // the page, and the switch. The switch is shown on ranked courses only.
    var bar = null;
    function paint() {
        if (!bar) return;
        var name = H.name();
        if (bar.btn) {
            bar.btn.textContent = 'Ranked: ' + (ranked ? 'on' : 'off');
            bar.btn.setAttribute('aria-pressed', ranked ? 'true' : 'false');
            bar.btn.classList.toggle('ranked-on', ranked);
            bar.btn.title = ranked ? 'Runs on Random and Daily courses can go on the leaderboard (the game asks the leaderboard server for each course). Click to play casually.'
                : 'Casual play: the game does not talk to the leaderboard server. Click to play ranked.';
        }
        bar.words.textContent = name ? 'Playing as ' : '';
        bar.nameEl.textContent = name;
        bar.nameEl.hidden = !name;
        bar.change.textContent = name ? 'change' : 'Pick your leaderboard name';
        bar.change.classList.toggle('player-pick', !name);
        bar.change.setAttribute('aria-label', name ? 'Change your leaderboard name (' + name + ')' : 'Pick your leaderboard name');
        bar.change.hidden = !!bar.form;
        // the hat and link on rows already up: only when the board allows it, and with a name
        bar.edit.hidden = !(H.canEdit() && name) || !!bar.form;
        if (bar.edit.hidden && bar.me) closeMe();
        bar.edit.setAttribute('aria-expanded', bar.me ? 'true' : 'false');
        var note = outdated ? 'The game has been updated: reload to play ranked.' : (H.notice || (!serverSubmits ? 'Leaderboard submissions are paused.' :
            ranked && failures > 0 ? 'The leaderboard cannot be reached right now: runs stay on this device until it is back.' : ''));
        bar.note.textContent = note;
        bar.note.hidden = !note;
    }
    function closeBarForm(saved) {
        if (!bar || !bar.form) return;
        bar.form.remove();
        bar.form = null;
        paint();
        // cancelled: back to the button that opened it. Saved: off the bar, so the next
        // Space starts a run or jumps instead of pressing "change" again
        try {
            if (saved === true) { if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); }
            else bar.change.focus();
        } catch (e) { }
    }
    function closeMe() {
        if (!bar || !bar.me) return;
        bar.me.remove();
        bar.me = null;
        if (bar.edit) bar.edit.setAttribute('aria-expanded', 'false');
    }
    function toggleMe() {
        if (bar.me) { closeMe(); return; }
        bar.me = H.meEditor({});
        bar.me.classList.add('me-bar');
        bar.el.insertAdjacentElement('afterend', bar.me);
        bar.me.load();
        bar.edit.setAttribute('aria-expanded', 'true');
    }
    function openBarForm() {
        closeMe();
        if (bar.form) return bar.form.focusInput();
        bar.form = H.nameForm({
            value: H.name() || get('raceName', ''),
            onSave: function (name) { H.setName(name); closeBarForm(true); toast('Your runs will go on the board as ' + name + '.', 'hat', 4000); },
            onCancel: function () { closeBarForm(false); }
        });
        bar.el.insertAdjacentElement('afterend', bar.form);
        paint();
        bar.form.focusInput();
    }
    /** the name field under the bar (the result card's "pick your name now") */
    H.openNameForm = function () { if (bar) openBarForm(); };
    function makeBar() {
        var game = document.getElementById('hd');
        if (!game) return;
        // the page holds a line for it while it loads (play/index.html, play.css .hd-loading)
        var el = document.getElementById('player-bar'), fresh = !el;
        if (fresh) el = document.createElement('p');
        el.id = 'player-bar';
        el.className = 'player-bar';
        var btn = null;
        if (rankedCourse) {
            btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'ranked-toggle';
            btn.onclick = function () {
                setRanked(!ranked);
                toast(ranked ? 'Ranked: your runs on Random and Daily courses can go on the leaderboard.' : 'Casual play: runs stay on this device.', ranked ? 'hat' : null, 4000);
                btn.blur(); // Space must start the game, not press this again
            };
            el.appendChild(btn);
        }
        var who = document.createElement('span');
        who.className = 'player-who';
        var words = document.createElement('span');
        var nameEl = document.createElement('b');
        nameEl.className = 'player-name';
        var change = document.createElement('button');
        change.type = 'button';
        change.className = 'link-btn player-change';
        change.onclick = openBarForm;
        var edit = quietButton('link-btn player-edit', 'your hat and link', function () { toggleMe(); });
        edit.hidden = true;
        edit.setAttribute('aria-expanded', 'false');
        var note = document.createElement('span');
        note.className = 'muted ranked-note';
        el.appendChild(who);
        who.appendChild(words);
        who.appendChild(nameEl);
        el.appendChild(change);
        el.appendChild(edit);
        el.appendChild(note);
        // under the game, just above the options and the leaderboard: nothing sits above the game
        // (an older page without the options button: above the game, as before)
        // (the page's own line for it, play/index.html, is already there)
        var under = document.getElementById('btn-options');
        if (!fresh) { /* in place */ } else if (under) under.insertAdjacentElement('beforebegin', el); else game.insertAdjacentElement('beforebegin', el);
        bar = { el: el, btn: btn, words: words, nameEl: nameEl, change: change, edit: edit, me: null, note: note, form: null };
        paint();
    }

    /* ------------------------------------------- keep a fresh course at hand */

    function runActive() { return !!(window.Runner && Runner.instance_ && Runner.instance_.runActive); }
    function topUp() {
        if (document.hidden || runActive() || Date.now() - lastActivity > IDLE_MS) return;
        if (!ready || age() > ready.maxAgeMs * 0.66) fetchCourse();
    }
    function onActivity() {
        lastActivity = Date.now();
        topUp();
    }
    if (window.Runner && Runner.on) {
        Runner.on('gameOver', function () { fetchCourse(); });
        // pauses during a run (the tab was hidden): advisory, sent with the run
        Runner.on('pause', function () { if (pause && pause.since == null) { pause.count++; pause.since = clock(); } });
        Runner.on('resume', function () { if (pause && pause.since != null) { pause.ms += clock() - pause.since; pause.since = null; } });
    }
    ['keydown', 'pointerdown', 'pointermove', 'touchstart'].forEach(function (t) {
        window.addEventListener(t, onActivity, { passive: true, capture: true });
    });
    document.addEventListener('visibilitychange', function () { if (!document.hidden) onActivity(); });
    setInterval(topUp, 10000);
    if (document.readyState == 'loading') document.addEventListener('DOMContentLoaded', makeBar); else makeBar();
    // a tab opened in the background asks once it is looked at (visibilitychange above)
    if (!document.hidden) fetchCourse();

    H.state = function () { return { ranked: ranked, ready: !!ready, ageMs: Math.round(age()), outdated: outdated, failures: failures, serverTokens: serverTokens, choice: choice, rankedDefault: rankedDefault, last: last }; };
})();
