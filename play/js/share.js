/*
 * Hat Dash - sharing: moments, share cards, and the share sheet.
 *
 * Three parts, all page-only and all cosmetic:
 *
 * 1. Capture. During a run a few hooks note notable moments (passing your
 *    personal best, a new Winter Bash year, a close call, a secret door, a
 *    score milestone, the crash) and copy the game canvas into a small pool of
 *    offscreen canvases. A hook only READS the runner (score, positions,
 *    collision boxes): it never writes to it, never calls Runner.rng() and
 *    never presses a key, so a replay plays out exactly the same with or
 *    without this file. Per tick that is a few comparisons; a copy (one
 *    drawImage) happens at most a handful of times per run, never while the
 *    tab is hidden.
 *
 * 2. Cards. After a run, nothing more happens until the player asks: then a
 *    1200x630 (posts) or 1080x1920 (stories) PNG is drawn on a canvas from
 *    the chosen moment, the score and the run's details, with the game's own
 *    sprite sheet. Hat cards and a trophy case card work the same way.
 *
 * 3. Sharing, with nothing but the browser: the Web Share API with the image
 *    file where the device can (phones: Instagram, WhatsApp, Messages...),
 *    save, copy image, and plain share links to the networks (which can only
 *    carry a link and text). The link is the run's challenge link (?race=)
 *    when it is short enough, so whoever opens it races the sharer's ghost.
 *    Nothing is uploaded anywhere; no network SDKs.
 *
 * Debug: HatDash.share.open('run'|'trophy'|'hat:<id>'), HatDash.share.info,
 * HatDash.share.moments(), HatDash.share.ref(code).
 */
(function () {
    'use strict';

    if (typeof window == 'undefined' || !window.document || window.HATDASH_HEADLESS ||
        !window.Runner || typeof window.Runner.on != 'function') return;

    var HatDash = window.HatDash = window.HatDash || {};
    var doc = document;
    var $ = function (sel, root) { return (root || doc).querySelector(sel); };

    // ----------------------------------------------------------------- tunables
    var MAX_MOMENTS = 7;                 // plus the crash, which always has a slot
    var CAPS = { pb: 1, door: 2, year: 3, close: 2, milestone: 2 };
    var PRIORITY = { pb: 5, door: 5, year: 4, close: 3, milestone: 2 };
    var CLOSE_PX = 3;                    // cleared an obstacle by this many pixels or fewer
    var NET_URL_MAX = 2000;              // a ?race= link longer than this is too long for share URLs
    var SHEET_URL_MAX = 8000;            // ... and for the share sheet and the clipboard
    var DAILY_EPOCH = Date.UTC(2020, 11, 16); // daily #1 = the first day of Winter Bash 2020

    // the palette of play.css and the social card
    var C = {
        bg: '#fdf1e7', ink: '#2b2b2b', muted: '#6a737c', plum: '#8a2456', orange: '#f48024',
        accent: '#b84f00', sky: '#5bb5e0', sand: '#f3c07b', good: '#2f6f44', bad: '#b3261e',
        sheet: '#f7f7f7', white: '#ffffff'
    };
    var FONT = 'Inconsolata, Consolas, Menlo, "DejaVu Sans Mono", monospace';
    var EMOJI = '"Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif';

    // ------------------------------------------------------------------ helpers
    function store(key, fallback) {
        try { return HatDash.store ? HatDash.store.get(key, fallback) : fallback; } catch (e) { return fallback; }
    }
    function storeSet(key, v) { try { if (HatDash.store) HatDash.store.set(key, v); } catch (e) { } }
    function fmt(n) { return Math.round(Number(n) || 0).toLocaleString('en-US'); }
    function el(tag, cls, text) {
        var e = doc.createElement(tag);
        if (cls) e.className = cls;
        if (text != null) e.textContent = text;
        return e;
    }
    function fnv(s) {
        var h = 2166136261;
        for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
        return h >>> 0;
    }
    /** a short reference to a replay code: FNV-1a of the code, base 36 */
    function ref(code) { return ('000000' + fnv(String(code || '')).toString(36)).slice(-7); }
    function dailyNumber(day) {
        var t = Date.parse(day + 'T00:00:00Z');
        return isFinite(t) ? Math.floor((t - DAILY_EPOCH) / 86400000) + 1 : null;
    }
    function modEntry(id) {
        var idx = HatDash.modIndex || [];
        for (var i = 0; i < idx.length; i++) if (idx[i].id == id) return idx[i];
        return null;
    }
    /** mods that make a mode (gameplay mods, plus the two big cosmetic modes), not the defaults */
    function modeMods() {
        return (HatDash.enabledMods || []).filter(function (id) {
            var m = modEntry(id);
            return m && !m['default'] && (m.gameplay || id == 'first-person' || id == 'time-machine' || id == 'cheat-museum');
        }).sort();
    }
    function unranked() {
        return (HatDash.modIndex || []).some(function (m) {
            return m.ranked === false && m.gameplay && (HatDash.enabledMods || []).indexOf(m.id) >= 0;
        });
    }
    function earnedMap() {
        try { return HatDash.hats ? HatDash.hats.earned() : {}; } catch (e) { return {}; }
    }
    function hatById(id) {
        var l = HatDash.hats && HatDash.hats.list || [];
        for (var i = 0; i < l.length; i++) if (l[i].id == id) return l[i];
        return null;
    }
    function touch() { return doc.body && doc.body.classList.contains('touch'); }

    // ================================================================ capture
    var pool = [];       // spare canvases
    var run = null;      // what this run has captured so far
    var last = null;     // the finished run the result card is about

    function takeCanvas(w, h) {
        var c = pool.pop() || doc.createElement('canvas');
        if (c.width != w) c.width = w;
        if (c.height != h) c.height = h;
        return c;
    }
    function release(m) { if (m && m.canvas) { pool.push(m.canvas); m.canvas = null; m.prepared = null; } }

    function sourceCanvas(r) {
        // first person draws on a canvas of its own, over the game's
        if (doc.body.classList.contains('hd-fp-on') && r.containerEl) {
            var fp = r.containerEl.querySelector('canvas.hd-fp-canvas');
            if (fp && fp.width) return fp;
        }
        return r.canvas;
    }

    /** copy what is on screen now: one drawImage */
    function snap(r) {
        var src = sourceCanvas(r);
        if (!src || !src.width || !src.height) return null;
        var c = takeCanvas(src.width, src.height);
        var x = c.getContext('2d');
        x.clearRect(0, 0, c.width, c.height);
        x.drawImage(src, 0, 0);
        return {
            canvas: c, fp: src !== r.canvas,
            // night mode is a CSS filter on the game canvas, not in its pixels
            inverted: src === r.canvas && doc.body.classList.contains('inverted')
        };
    }

    function newRun() {
        if (run) {
            run.moments.forEach(release);
            release(run.crash);
        }
        last = null; // the result card is hidden now too
        var st = HatDash.stats || {};
        run = {
            moments: [], crash: null, pending: null, active: false,
            prevBest: Number(st.best) || 0, prevGames: Number(st.games) || 0,
            pbDone: false, nextMilestone: 500, era: null,
            cc: { obs: null, min: Infinity, moment: null },
            sawPause: false, hatsBefore: earnedMap()
        };
    }

    function queue(p) {
        if (!run.pending || PRIORITY[p.kind] > PRIORITY[run.pending.kind] ||
            (p.kind == 'close' && run.pending.kind == 'close')) run.pending = p;
    }

    function addMoment(p, r) {
        var list = run.moments;
        function drop(m) { list.splice(list.indexOf(m), 1); release(m); }
        if (p.kind == 'close' && run.cc.moment && list.indexOf(run.cc.moment) >= 0) {
            drop(run.cc.moment);            // the same obstacle, cleared even closer
            run.cc.moment = null;
        }
        var same = list.filter(function (m) { return m.kind == p.kind; });
        if (same.length >= CAPS[p.kind]) {
            var worst = same[0];
            if (p.kind == 'close') {
                same.forEach(function (m) { if (m.gap > worst.gap) worst = m; });
                if (worst.gap <= p.gap) return null;
            }
            drop(worst);
        }
        if (list.length >= MAX_MOMENTS) {
            var victim = null;
            list.forEach(function (m) { if (!victim || PRIORITY[m.kind] < PRIORITY[victim.kind]) victim = m; });
            if (PRIORITY[victim.kind] > PRIORITY[p.kind]) return null;
            drop(victim);
        }
        var s = snap(r);
        if (!s) return null;
        for (var k in p) if (Object.prototype.hasOwnProperty.call(p, k)) s[k] = p[k];
        s.tick = r.tick;
        list.push(s);
        if (p.kind == 'close') run.cc.moment = s;
        return s;
    }

    /** smallest vertical gap between the unicorn's and an obstacle's collision boxes, where they overlap in x */
    function gapTo(t, o) {
        var T = Runner.internals && Runner.internals.Trex;
        if (!T || !o || !o.typeConfig) return null;
        var tw = t.ducking ? T.config.WIDTH_DUCK : T.config.WIDTH;
        var ow = o.typeConfig.width * (o.size || 1);
        if (t.xPos + tw <= o.xPos || o.xPos + ow <= t.xPos) return null;
        var tb = t.ducking ? T.collisionBoxes.DUCKING : T.collisionBoxes.RUNNING;
        var ob = o.collisionBoxes || [];
        var best = null;
        for (var i = 0; i < tb.length; i++) {
            var ax = t.xPos + tb[i].x, ay = t.yPos + tb[i].y, aw = tb[i].width, ah = tb[i].height;
            for (var j = 0; j < ob.length; j++) {
                var bx = o.xPos + ob[j].x, by = o.yPos + ob[j].y, bw = ob[j].width, bh = ob[j].height;
                if (ax < bx + bw && ax + aw > bx) {
                    var g = Math.max(by - (ay + ah), ay - (by + bh));
                    if (best == null || g < best) best = g;
                }
            }
        }
        return best;
    }

    function onTick(r) {
        if (!run) newRun();
        if (!r.runActive || r.crashed || doc.hidden) return;
        run.active = true;
        var score = r.distanceMeter.getActualDistance(Math.ceil(r.distanceRan));

        if (!run.pbDone && run.prevBest > 0 && score > run.prevBest && !HatDash.tainted) {
            run.pbDone = true;
            queue({ kind: 'pb', label: 'Passing your best (' + fmt(run.prevBest) + ')', score: score });
        }
        if (score >= run.nextMilestone) {
            var passed = run.nextMilestone;
            while (score >= run.nextMilestone) {
                passed = run.nextMilestone;
                run.nextMilestone = run.nextMilestone < 1000 ? 1000 : run.nextMilestone + 1000;
            }
            queue({ kind: 'milestone', label: fmt(passed) + ' points', score: score });
        }
        var tm = HatDash.timeMachine;
        if (tm && tm.eraPoints && (HatDash.enabledMods || []).indexOf('time-machine') >= 0) {
            var era = Math.floor(score / tm.eraPoints);
            if (run.era == null) run.era = era;
            else if (era != run.era) {
                run.era = era;
                var y = tm.yearAtScore(score);
                if (y) queue({ kind: 'year', label: 'Winter Bash ' + y, year: y, score: score });
            }
        }
        // close calls: a jump over an obstacle by a couple of pixels
        var cc = run.cc;
        var o = r.horizon && r.horizon.obstacles && r.horizon.obstacles[0] || null;
        if (o !== cc.obs) { cc.obs = o; cc.min = Infinity; cc.moment = null; }
        if (o && r.tRex && r.tRex.jumping && o.xPos < r.tRex.xPos + 80) {
            var g = gapTo(r.tRex, o);
            if (g != null && g >= 0 && g <= CLOSE_PX && g < cc.min) {
                cc.min = g;
                g = Math.floor(g);
                queue({ kind: 'close', gap: g, obs: o, score: score,
                    label: g < 1 ? 'Close call: not a pixel to spare' : 'Close call: ' + g + ' px to spare' });
            }
        }
    }

    function onDraw(ctx, r) {
        if (!run) return;
        if (run.pending) {
            var p = run.pending;
            run.pending = null;
            if (!doc.hidden && !r.crashed) addMoment(p, r);
        }
        if (r.crashed && run.active && !run.crash) {
            var s = snap(r);
            if (s) {
                s.kind = 'crash';
                s.label = 'The crash';
                run.crash = s;
            }
            // a "close call" over the obstacle that ended the run was not one
            var hit = r.horizon && r.horizon.obstacles && r.horizon.obstacles[0];
            run.moments.slice().forEach(function (m) {
                if (m.kind == 'close' && m.obs === hit) { run.moments.splice(run.moments.indexOf(m), 1); release(m); }
            });
        }
    }

    function onPause() { if (run) run.sawPause = true; }
    function onResume(r) {
        // a resume without a pause is the run coming back out of a secret door
        // (mods/secret-doors.js stops the runner and calls play())
        if (run && !run.sawPause && run.active && HatDash.secretDoors && r.runActive && !r.crashed && !doc.hidden) {
            addMoment({ kind: 'door', label: 'Through a secret door' }, r);
        }
        if (run) run.sawPause = false;
    }

    // registered on 'ready', after every mod: the draw hook then runs last and
    // copies the frame with everything the mods drew on it
    Runner.on('ready', function () {
        function guard(fn) { return function (a, b) { try { fn(a, b); } catch (e) { console.error('share:', e); } }; }
        Runner.on('beginRun', guard(newRun));
        Runner.on('tick', guard(onTick));
        Runner.on('draw', guard(onDraw));
        Runner.on('pause', guard(onPause));
        Runner.on('resume', guard(onResume));
        Runner.on('gameOver', guard(function (result, r) {
            // after hatdash.js has filled in the result card (and hats.js has awarded)
            setTimeout(guard(function () { afterRun(result, r); }), 0);
        }));
        addTrophyButton();
    });

    // ============================================================ the run info
    function dailyStreak(day) {
        var d = store('daily', {});
        if (!d || typeof d != 'object') return 0;
        var n = 0, t = Date.parse(day + 'T00:00:00Z');
        // a day counts under any rules (the keys are "2026-12-06" and "2026-12-06/relaxed")
        var keys = Object.keys(d);
        var played = function (date) { return keys.some(function (k) { return k == date || k.indexOf(date + '/') == 0; }); };
        while (isFinite(t) && played(new Date(t).toISOString().slice(0, 10))) { n++; t -= 86400000; }
        return n;
    }

    function modeName() {
        var m = HatDash.mode || { type: 'random' };
        var names = modeMods().map(function (id) { var e = modEntry(id); return e ? e.name : id; });
        var base = m.type == 'daily' ? 'Daily #' + dailyNumber(m.day) :
            m.type == 'race' ? 'Ghost race' :
            m.type == 'seed' ? 'Course ' + (m.seed >>> 0).toString(36) : '';
        // always the rules: Arcade (mods/relaxed.js) is a mod and names itself; no rule mod is Classic
        var gm = modeMods().filter(function (id) { var e = modEntry(id); return e && e.gameplay; });
        if (!gm.length || gm.every(function (id) { return id == 'autopilot'; })) names.unshift('Classic');
        if (names.length > 3) names = names.slice(0, 2).concat(['+' + (names.length - 2) + ' mods']);
        return [base].concat(names).filter(Boolean).join(' · ');
    }

    function buildInfo(result) {
        var m = HatDash.mode || { type: 'random' };
        var tainted = !!HatDash.tainted;
        var museum = tainted && (HatDash.enabledMods || []).indexOf('cheat-museum') >= 0;
        var info = {
            score: result.score, seconds: result.durationMs / 1000, jumps: result.jumps,
            code: HatDash.lastCode || '', startedAt: result.startedAt || Date.now(),
            mode: m.type, modeName: modeName(), day: m.day || null,
            tainted: tainted, museum: museum, unranked: unranked(),
            pb: false, firstRun: false, ghost: null, year: null, tries: 0, streak: 0, hats: []
        };
        info.ref = info.code ? ref(info.code) : '';
        info.practice = (HatDash.enabledMods || []).indexOf('practice') >= 0;
        info.relaxed = (HatDash.enabledMods || []).indexOf('relaxed') >= 0;
        info.classic = !!(HatDash.classicRules && HatDash.classicRules());
        // the bot's runs and practice runs are nobody's personal best (js/hatdash.js HatDash.runCounts)
        if (!tainted && !(HatDash.runCounts && !HatDash.runCounts())) {
            info.firstRun = run && run.prevGames == 0;
            info.pb = !!run && run.prevGames > 0 && result.score > run.prevBest;
        }
        if (m.type == 'race' && typeof m.target == 'number' && !tainted) {
            info.ghost = { target: m.target, outcome: result.score > m.target ? 'beat' : result.score == m.target ? 'tie' : 'lost' };
        }
        if (m.type == 'daily' && m.day) {
            info.dailyNo = dailyNumber(m.day);
            var d = store('daily', {});
            var dk = HatDash.dailyKey ? HatDash.dailyKey(m.day) : m.day;
            info.tries = d && d[dk] && Number(d[dk].tries) || 1;
            info.streak = tainted ? 0 : dailyStreak(m.day);
        }
        var tm = HatDash.timeMachine;
        if (tm && (HatDash.enabledMods || []).indexOf('time-machine') >= 0) {
            try { info.year = tm.yearAtScore(result.score) || null; } catch (e) { }
        }
        var before = run ? run.hatsBefore : {}, now = earnedMap();
        Object.keys(now).forEach(function (id) {
            var h = !before[id] && hatById(id);
            if (h) info.hats.push(h);
        });
        return info;
    }

    // ================================================================ links
    function baseUrl() { return location.origin + location.pathname; }
    /** the game in the same mode, no replay: ?daily, ?seed=, ?mods= */
    function playUrl() {
        var m = HatDash.mode || { type: 'random' };
        var p = new URLSearchParams();
        if (m.type == 'daily') p.set('daily', '');
        else if (m.type == 'seed') p.set('seed', (m.seed >>> 0).toString(36));
        var mods = modeMods();
        // a link opens under the same rules: Classic says so (a bare link gets the visitor's own rules)
        if (HatDash.classicRules && HatDash.classicRules()) p.set('classic', '');
        if (mods.length) p.set('mods', mods.join(','));
        var q = p.toString().replace(/=(&|$)/g, '$1');
        return baseUrl() + (q ? '?' + q : '');
    }
    function raceUrl(code) { return baseUrl() + '?race=' + encodeURIComponent(code); }
    /** the challenge link when there is one and it fits, else the plain game link */
    function linkFor(state, max) {
        var info = last && last.info;
        if (state.kind == 'run' && info && info.code && !info.tainted && !info.unranked) {
            var u = raceUrl(info.code);
            if (u.length <= max) return { url: u, race: true };
            return { url: playUrl(), race: false, tooLong: true };
        }
        return { url: state.kind == 'run' ? playUrl() : baseUrl(), race: false };
    }
    function siteLabel() {
        var p = location.pathname.replace(/play\/(index\.html)?$/, '').replace(/\/$/, '');
        return location.host + p;
    }

    // ================================================================= texts
    function shareText(state) {
        var info = last && last.info;
        if (state.kind == 'trophy') {
            var t = trophyStats();
            return 'My Hat Dash trophy case: ' + t.got + ' of ' + t.total + ' hats' +
                (t.best ? ', best run ' + fmt(t.best) : '') + ' 🦄🎩';
        }
        if (state.kind == 'hat') {
            var h = hatById(state.hat) || {};
            if (/^door-/.test(h.id || '')) return 'I found what is behind a door in Hat Dash ' + (h.icon || '🚪') + ' No spoilers.';
            if (h.secret) return 'I earned a secret hat in Hat Dash: ' + h.icon + ' ' + h.name + '. How? Find out yourself.';
            return 'I earned the ' + h.name + ' in Hat Dash ' + (h.icon || '🎩');
        }
        if (!info) return 'Hat Dash 🦄🎩';
        var n = fmt(info.score), mom = currentMoment(state), lines;
        if (info.tainted) {
            return (info.museum ? 'I re-enacted a 2020 cheat in the Hat Dash museum: ' : 'Hat Dash with a cheat code: ') +
                n + ' points. It does not count, of course. 🦄🎩';
        }
        if (info.practice) return 'Hat Dash practice (Continue): ' + n + ' points. Practice runs do not count. 🦄🎩';
        if (info.unranked) return 'Hat Dash sandbox: ' + n + ' points with the sliders turned up 🦄🎩';
        if (info.relaxed) return relaxedText(info, n);
        if (info.mode == 'daily') {
            lines = 'Hat Dash daily #' + info.dailyNo + (info.classic ? ' (Classic rules)' : '') + ': ' + n + ' 🦄🎩' +
                (info.tries > 1 ? '\n' + info.tries + ' tries' : '') +
                (info.streak > 1 ? (info.tries > 1 ? ' · ' : '\n') + info.streak + ' days in a row' : '');
        } else if (info.ghost && info.ghost.outcome == 'beat') {
            lines = 'I beat your ghost in Hat Dash: ' + n + ' to ' + fmt(info.ghost.target) + ' 🦄🎩 Your move.';
        } else if (info.ghost && info.ghost.outcome == 'lost') {
            lines = 'Your ghost won this time (' + fmt(info.ghost.target) + ' to ' + n + '). Rematch? 🦄🎩';
        } else if (mom && mom.kind == 'door') {
            lines = 'I found a secret door in Hat Dash. No spoilers. 🚪🦄 ' + n + ' points';
        } else if (info.pb) {
            lines = 'New personal best in Hat Dash' + (info.classic ? ' (Classic rules)' : '') + ': ' + n + ' 🦄🎩';
        } else if (mom && mom.kind == 'close') {
            lines = 'That was close. ' + n + ' points in Hat Dash 🦄🎩';
        } else if (info.year) {
            lines = 'I made it to Winter Bash ' + info.year + ' in Hat Dash: ' + n + ' points 🦄🎩';
        } else {
            lines = 'Hat Dash: ' + n + ' points in ' + Math.round(info.seconds) + 's 🦄🎩';
        }
        return lines;
    }
    function linkLead(state, link) {
        if (link.race) return 'Race my ghost on the same course:';
        return state.kind == 'run' && last && last.info && last.info.mode == 'daily' ? 'Today\'s course:' : 'Play:';
    }

    // ============================================================ the drawing
    function font(size, weight) { return (weight || 'normal') + ' ' + Math.round(size) + 'px ' + FONT; }
    function fit(c, s, size, weight, maxW, min) {
        var z = size;
        c.font = font(z, weight);
        while (c.measureText(s).width > maxW && z > (min || size * 0.5)) { z -= 2; c.font = font(z, weight); }
        if (c.measureText(s).width > maxW) {
            while (s.length > 1 && c.measureText(s + '…').width > maxW) s = s.slice(0, -1);
            s += '…';
        }
        return s;
    }
    function text(c, s, x, y, o) {
        o = o || {};
        s = fit(c, String(s), o.size || 24, o.weight, o.maxW || 1e5, o.min);
        c.fillStyle = o.color || C.ink;
        c.textAlign = o.align || 'left';
        c.textBaseline = o.baseline || 'alphabetic';
        c.fillText(s, x, y);
        return c.measureText(s).width;
    }
    function wrap(c, s, maxW, size, weight, maxLines) {
        c.font = font(size, weight);
        var words = String(s).split(/\s+/), lines = [], line = '';
        words.forEach(function (w) {
            var t = line ? line + ' ' + w : w;
            if (c.measureText(t).width > maxW && line) { lines.push(line); line = w; } else line = t;
        });
        if (line) lines.push(line);
        if (lines.length > maxLines) {
            lines = lines.slice(0, maxLines);
            var l = lines[maxLines - 1];
            while (l.length > 1 && c.measureText(l + '…').width > maxW) l = l.slice(0, -1);
            lines[maxLines - 1] = l + '…';
        }
        return lines;
    }
    function rrect(c, x, y, w, h, r) {
        c.beginPath();
        c.moveTo(x + r, y);
        c.lineTo(x + w - r, y); c.quadraticCurveTo(x + w, y, x + w, y + r);
        c.lineTo(x + w, y + h - r); c.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
        c.lineTo(x + r, y + h); c.quadraticCurveTo(x, y + h, x, y + h - r);
        c.lineTo(x, y + r); c.quadraticCurveTo(x, y, x + r, y);
        c.closePath();
    }
    /** a rounded label; align: left (x = left edge), right (x = right edge), center */
    function pill(c, s, x, y, o) {
        var size = o.size || 24, padX = Math.round(size * 0.6), h = Math.round(size * 1.6);
        s = fit(c, s, size, 'bold', (o.maxW || 1e5) - 2 * padX, size * 0.75);
        var w = c.measureText(s).width + 2 * padX;
        var left = o.align == 'right' ? x - w : o.align == 'center' ? x - w / 2 : x;
        rrect(c, left, y, w, h, h / 2);
        c.fillStyle = o.bg;
        c.fill();
        if (o.border) { c.lineWidth = 3; c.strokeStyle = o.border; c.stroke(); }
        c.fillStyle = o.color || C.white;
        c.textAlign = 'left';
        c.textBaseline = 'middle';
        c.fillText(s, left + padX, y + h / 2 + 1);
        return { w: w, h: h };
    }
    function emoji(c, s, x, y, size, alpha) {
        c.save();
        if (alpha != null) c.globalAlpha = alpha;
        c.font = Math.round(size) + 'px ' + EMOJI;
        c.textAlign = 'center';
        c.textBaseline = 'middle';
        c.fillStyle = C.ink;
        c.fillText(s, x, y);
        c.restore();
    }
    function sprite() {
        var s = Runner.imageSprite || doc.getElementById('offline-resources-1x-new');
        return s && s.complete && s.naturalWidth ? s : null;
    }
    /** pixel art, scaled: whole multiples without smoothing, then (only if needed) one smooth step to size */
    function pixels(c, img, sx, sy, sw, sh, dx, dy, dw, dh) {
        var k = Math.max(1, Math.ceil(Math.max(dw / sw, dh / sh) - 1e-6));
        if (Math.abs(dw - sw * k) < 0.5 && Math.abs(dh - sh * k) < 0.5) {
            c.imageSmoothingEnabled = false;
            c.drawImage(img, sx, sy, sw, sh, dx, dy, dw, dh);
            return;
        }
        var up = doc.createElement('canvas');
        up.width = Math.round(sw * k); up.height = Math.round(sh * k);
        var u = up.getContext('2d');
        u.imageSmoothingEnabled = false;
        u.drawImage(img, sx, sy, sw, sh, 0, 0, up.width, up.height);
        c.imageSmoothingEnabled = true;
        try { c.imageSmoothingQuality = 'high'; } catch (e) { }
        c.drawImage(up, 0, 0, up.width, up.height, dx, dy, dw, dh);
        c.imageSmoothingEnabled = false;
    }
    function unicorn(c, x, y, k, frame) {
        var s = sprite();
        if (!s) return;
        pixels(c, s, 689 + (frame == null ? 151 : frame), 2, 74, 46, x, y, 74 * k, 46 * k);
    }
    function stack(c, x, yBottom, k, size, large) {
        var s = sprite();
        if (!s) return;
        var w = large ? 25 : 17, h = large ? 48 : 35, sx = (large ? 347 : 245) + w * size * 0.5 * (size - 1);
        pixels(c, s, sx, large ? 0 : 14, w * size, h, x, yBottom - h * k, w * size * k, h * k);
    }

    /** the captured frame with the page's background behind it and night mode applied (once per moment) */
    function prepared(m) {
        if (m.prepared) return m.prepared;
        var src = m.canvas, c = doc.createElement('canvas');
        c.width = src.width; c.height = src.height;
        var x = c.getContext('2d');
        x.fillStyle = C.sheet;
        x.fillRect(0, 0, c.width, c.height);
        x.drawImage(src, 0, 0);
        if (m.inverted) {
            // the page's filter: invert(1) hue-rotate(180deg)
            var d = x.getImageData(0, 0, c.width, c.height), p = d.data;
            for (var i = 0; i < p.length; i += 4) {
                var r = 255 - p[i], g = 255 - p[i + 1], b = 255 - p[i + 2];
                p[i] = Math.max(0, Math.min(255, -0.574 * r + 1.430 * g + 0.144 * b));
                p[i + 1] = Math.max(0, Math.min(255, 0.426 * r + 0.430 * g + 0.144 * b));
                p[i + 2] = Math.max(0, Math.min(255, 0.426 * r + 1.430 * g - 0.856 * b));
            }
            x.putImageData(d, 0, 0);
        }
        m.prepared = c;
        return c;
    }

    /** a moment, filling a band of the card; first person (2:1) is cropped to the band */
    function frame(c, m, x, y, w, h) {
        if (!m || !m.canvas) { scene(c, x, y, w, h); return; }
        var img = prepared(m), sw = img.width, sh = img.height, sx = 0, sy = 0;
        var want = w / h;
        if (sw / sh < want - 0.01) {          // too tall: crop, keeping the lower middle (the road)
            var nh = sw / want;
            sy = Math.max(0, Math.min(sh - nh, (sh - nh) * 0.6));
            sh = nh;
        } else if (sw / sh > want + 0.01) {   // too wide: crop the far right (the unicorn is on the left)
            sw = sh * want;
        }
        pixels(c, img, sx, sy, sw, sh, x, y, w, h);
        if (m.kind != 'crash' && m.label) {
            var size = Math.round(h / 11);
            c.font = font(size, 'bold');
            // top right: Through the years writes its own caption top left
            var lw = Math.min(c.measureText(m.label).width + size * 1.2, w - 32);
            c.fillStyle = 'rgba(43,43,43,0.82)';
            rrect(c, x + w - 16 - lw, y + 14, lw, size * 1.7, 8);
            c.fill();
            text(c, m.label, x + w - 16 - lw + size * 0.6, y + 14 + size * 0.85, { size: size, weight: 'bold', color: C.white, baseline: 'middle', maxW: lw - size * 1.2 });
        }
    }
    /** no capture (or no run): the game's own sprites, on a ground line */
    function scene(c, x, y, w, h) {
        c.fillStyle = C.sheet;
        c.fillRect(x, y, w, h);
        var k = Math.max(1, Math.floor(h / 75));
        var ground = y + h - 14 * k;
        c.fillStyle = C.sand;
        c.fillRect(x, ground, w, Math.max(2, k));
        unicorn(c, x + 40 * k, ground - 46 * k + 2 * k, k);
        stack(c, x + w * 0.45, ground + k, k, 2, false);
        stack(c, x + w * 0.72, ground + k, k, 3, true);
    }

    function stamp(c, cx, cy, title, sub, k) {
        c.save();
        c.translate(cx, cy);
        c.rotate(-0.12);
        c.font = font(64 * k, 'bold');
        var w = Math.max(c.measureText(title).width, (c.font = font(28 * k, 'bold'), c.measureText(sub).width)) + 60 * k;
        var h = 140 * k;
        c.fillStyle = 'rgba(253,241,231,0.88)';
        rrect(c, -w / 2, -h / 2, w, h, 12 * k);
        c.fill();
        c.lineWidth = 8 * k;
        c.strokeStyle = C.bad;
        c.stroke();
        text(c, title, 0, -8 * k, { size: 64 * k, weight: 'bold', color: C.bad, align: 'center' });
        text(c, sub, 0, 42 * k, { size: 28 * k, weight: 'bold', color: C.bad, align: 'center' });
        c.restore();
    }

    /** Arcade runs (mods/relaxed.js) say so in every share text: an Arcade 1650 is not a Classic 1650 */
    function relaxedText(info, n) {
        if (info.mode == 'daily') return 'Hat Dash daily #' + info.dailyNo + ' (Arcade rules): ' + n + ' 🦄🎩';
        if (info.year) return 'I made it to Winter Bash ' + info.year + ' in Hat Dash (Arcade rules): ' + n + ' points 🦄🎩';
        return 'Hat Dash (Arcade rules): ' + n + ' points in ' + Math.round(info.seconds) + 's 🦄🎩';
    }

    function badges(info, moment) {
        var b = [];
        if (info.tainted) return b;
        if (info.ghost) {
            var d = Math.abs(info.score - info.ghost.target);
            b.push(info.ghost.outcome == 'beat' ? { t: 'Beat the ghost by ' + fmt(d), bg: C.plum } :
                info.ghost.outcome == 'tie' ? { t: 'Dead heat with the ghost', bg: C.plum } :
                { t: 'Ghost: ' + fmt(info.ghost.target), bg: C.muted });
        }
        if (info.pb) b.push({ t: '★ New personal best', bg: C.accent });
        else if (info.firstRun) b.push({ t: 'First run', bg: C.accent });
        if (info.year) b.push({ t: 'Reached Winter Bash ' + info.year, bg: C.sky, color: C.ink });
        if (info.mode == 'daily' && info.streak > 1) b.push({ t: info.streak + ' days in a row', bg: C.good });
        return b.slice(0, 3);
    }
    function stampFor(info) {
        if (info.museum) return ['MUSEUM EXHIBIT', 'a 2020 cheat, re-enacted: does not count'];
        if (info.tainted) return ['CHEAT CODE', 'this run does not count'];
        if (info.practice) return ['PRACTICE', 'Continue: this run does not count'];
        if (info.unranked) return ['SANDBOX', 'custom sliders: not a real score'];
        return null;
    }
    function footLine(info) {
        if (info.hats.length) {
            return info.hats.slice(0, 2).map(function (h) { return h.icon + ' ' + h.name; }).join('  ') +
                (info.hats.length > 2 ? '  +' + (info.hats.length - 2) : '');
        }
        return Math.round(info.seconds) + ' s · ' + fmt(info.jumps) + ' jumps';
    }
    function dateLabel(info) {
        if (info.day) return new Date(info.day + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
        return new Date(info.startedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
    }
    function refLabel(info) {
        return info.ref && !info.tainted && !info.unranked ? 'replay #' + info.ref : '';
    }
    /** a line of text that may start with an emoji: the emoji drawn in an emoji font */
    function iconText(c, s, x, y, o) {
        var m = /^(\S+)\s(.*)$/.exec(s);
        if (!m || /[A-Za-z0-9]/.test(m[1])) return text(c, s, x, y, o);
        var size = o.size, align = o.align || 'left';
        c.font = font(size, o.weight);
        var tw = Math.min(c.measureText(m[2]).width, (o.maxW || 1e5) - size * 1.4);
        var total = size * 1.4 + tw;
        var left = align == 'center' ? x - total / 2 : align == 'right' ? x - total : x;
        emoji(c, m[1], left + size * 0.55, y - size * 0.32, size * 1.05);
        text(c, m[2], left + size * 1.4, y, { size: size, weight: o.weight, color: o.color, maxW: (o.maxW || 1e5) - size * 1.4 });
        return total;
    }

    function header(c, W, pad, chip, date, k) {
        var tw = text(c, 'Hat Dash', pad, pad + 40 * k, { size: 44 * k, weight: 'bold' });
        var dw = 0;
        if (date) dw = text(c, date, W - pad, pad + 36 * k, { size: 26 * k, color: C.muted, align: 'right' });
        if (chip) pill(c, chip, pad + tw + 22 * k, pad + 2 * k, { size: 24 * k, bg: C.plum, maxW: W - 2 * pad - tw - dw - 60 * k });
    }
    // ------------------------------------------------------------- run cards
    function drawRunWide(c, info, m) {
        var W = 1200, pad = 56;
        header(c, W, pad, info.modeName, dateLabel(info), 1);
        var b = badges(info, m), bw = 0;
        b.forEach(function (x, i) {
            var r = pill(c, x.t, W - pad, 112 + i * 44, { size: 22, bg: x.bg, color: x.color, align: 'right', maxW: 460 });
            bw = Math.max(bw, r.w);
        });
        var sw = text(c, fmt(info.score), pad - 4, 222, { size: 120, weight: 'bold', maxW: W - 2 * pad - bw - 140, min: 60 });
        text(c, 'points', pad + sw + 12, 222, { size: 30, color: C.muted });
        c.fillStyle = C.sand;
        c.fillRect(0, 252, W, 4);
        frame(c, m, 0, 256, W, 300);
        c.fillStyle = C.sand;
        c.fillRect(0, 556, W, 4);
        var st = stampFor(info);
        if (st) stamp(c, W / 2, 406, st[0], st[1], 1);
        var y = 604;
        var rl = refLabel(info), rw = rl ? text(c, rl, W - pad, y, { size: 24, color: C.muted, align: 'right' }) : 0;
        var line = footLine(info);
        var lw = iconText(c, line, pad, y, { size: 26, maxW: (W - 2 * pad - rw) * 0.55 });
        text(c, siteLabel(), pad + lw + 36, y, { size: 26, weight: 'bold', color: C.accent, maxW: W - 2 * pad - rw - lw - 72 });
    }

    function drawRunTall(c, info, m) {
        var W = 1080, pad = 72, cx = W / 2;
        text(c, 'Hat Dash', cx, 300, { size: 92, weight: 'bold', align: 'center' });
        pill(c, info.modeName, cx, 340, { size: 34, bg: C.plum, align: 'center', maxW: W - 2 * pad });
        text(c, dateLabel(info), cx, 460, { size: 34, color: C.muted, align: 'center' });
        text(c, fmt(info.score), cx, 700, { size: 220, weight: 'bold', align: 'center', maxW: W - 2 * pad, min: 100 });
        text(c, 'points', cx, 770, { size: 44, color: C.muted, align: 'center' });
        var y = 820;
        badges(info, m).forEach(function (x) {
            y += pill(c, x.t, cx, y, { size: 32, bg: x.bg, color: x.color, align: 'center', maxW: W - 2 * pad }).h + 18;
        });
        var fh = m && m.fp ? 420 : 360;  // a 3:1 crop of the 4:1 frame: the unicorn's end of it, larger
        var top = Math.max(1000, y + 30);
        c.fillStyle = C.sand;
        c.fillRect(0, top - 5, W, 5);
        frame(c, m, 0, top, W, fh);
        c.fillStyle = C.sand;
        c.fillRect(0, top + fh, W, 5);
        var st = stampFor(info);
        if (st) stamp(c, cx, top + fh / 2, st[0], st[1], 1.1);
        y = top + fh + 70;
        if (info.hats.length) {
            text(c, info.hats.length > 1 ? 'New hats' : 'New hat', cx, y, { size: 30, color: C.muted, align: 'center' });
            info.hats.slice(0, 2).forEach(function (h) {
                y += 58;
                iconText(c, h.icon + ' ' + h.name, cx, y, { size: 40, weight: 'bold', align: 'center', maxW: W - 2 * pad });
            });
            if (info.hats.length > 2) text(c, '+ ' + (info.hats.length - 2) + ' more', cx, y + 50, { size: 30, color: C.muted, align: 'center' });
        } else {
            text(c, Math.round(info.seconds) + ' s · ' + fmt(info.jumps) + ' jumps', cx, y, { size: 38, color: C.muted, align: 'center' });
        }
        text(c, info.tainted || info.unranked ? 'Play it at' : 'Can you beat it?', cx, 1680, { size: 36, color: C.ink, align: 'center' });
        text(c, siteLabel(), cx, 1740, { size: 42, weight: 'bold', color: C.accent, align: 'center', maxW: W - 2 * pad });
        var rl = refLabel(info);
        if (rl) text(c, rl, cx, 1790, { size: 30, color: C.muted, align: 'center' });
    }

    // ------------------------------------------------------------- hat cards
    function drawHat(c, tall, h) {
        var W = tall ? 1080 : 1200, pad = tall ? 72 : 56;
        var when = earnedMap()[h.id];
        var date = when ? new Date(when).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
        var desc = /^door-/.test(h.id) ? 'Found behind a secret door. What is behind it is for you to find out.' :
            h.secret ? 'A secret hat. How it is earned is for you to find out.' : h.desc;
        var all = HatDash.hats ? HatDash.hats.list.length : 0, got = Object.keys(earnedMap()).length;
        if (!tall) {
            header(c, W, pad, 'New hat', date, 1);
            c.fillStyle = C.plum;
            c.beginPath(); c.arc(290, 330, 175, 0, Math.PI * 2); c.fill();
            c.lineWidth = 8; c.strokeStyle = C.orange; c.stroke();
            emoji(c, h.icon || '🎩', 290, 340, 190);
            var lines = wrap(c, h.name, 600, 62, 'bold', 2), y = 250;
            lines.forEach(function (l) { text(c, l, 520, y, { size: 62, weight: 'bold', maxW: 624 }); y += 72; });
            y += 6;
            wrap(c, desc, 600, 30, 'normal', 3).forEach(function (l) { text(c, l, 520, y, { size: 30, color: C.muted }); y += 42; });
            if (all) text(c, got + ' of ' + all + ' hats so far', 520, Math.max(y + 24, 470), { size: 28, color: C.accent, weight: 'bold' });
            c.fillStyle = C.sand;
            c.fillRect(0, 552, W, 4);
            unicorn(c, W - pad - 148, 552 - 92, 2);
            text(c, siteLabel(), pad, 604, { size: 28, weight: 'bold', color: C.accent });
        } else {
            var cx = W / 2;
            text(c, 'Hat Dash', cx, 300, { size: 92, weight: 'bold', align: 'center' });
            pill(c, 'New hat' + (date ? ' · ' + date : ''), cx, 340, { size: 34, bg: C.plum, align: 'center', maxW: W - 2 * pad });
            c.fillStyle = C.plum;
            c.beginPath(); c.arc(cx, 700, 250, 0, Math.PI * 2); c.fill();
            c.lineWidth = 10; c.strokeStyle = C.orange; c.stroke();
            emoji(c, h.icon || '🎩', cx, 715, 270);
            var yy = 1060;
            wrap(c, h.name, W - 2 * pad, 76, 'bold', 2).forEach(function (l) { text(c, l, cx, yy, { size: 76, weight: 'bold', align: 'center', maxW: W - 2 * pad }); yy += 88; });
            yy += 10;
            wrap(c, desc, W - 2 * pad, 40, 'normal', 3).forEach(function (l) { text(c, l, cx, yy, { size: 40, color: C.muted, align: 'center' }); yy += 54; });
            if (all) text(c, got + ' of ' + all + ' hats so far', cx, yy + 40, { size: 36, color: C.accent, weight: 'bold', align: 'center' });
            c.fillStyle = C.sand;
            c.fillRect(0, 1580, W, 5);
            unicorn(c, pad, 1580 - 138, 3);
            stack(c, W - pad - 225, 1583, 3, 3, true);
            text(c, siteLabel(), cx, 1690, { size: 42, weight: 'bold', color: C.accent, align: 'center', maxW: W - 2 * pad });
        }
    }

    // ---------------------------------------------------------- trophy cards
    function trophyStats() {
        var list = HatDash.hats ? HatDash.hats.list : [], map = earnedMap();
        var st = HatDash.stats || {};
        var years = store('years', {});
        var yearsN = years && typeof years == 'object' ? Object.keys(years).length + 1 : 0;
        return {
            list: list, map: map, total: list.length,
            got: list.filter(function (h) { return map[h.id]; }).length,
            best: Number(st.best) || 0, games: Number(st.games) || 0, hours: (Number(st.ms) || 0) / 3600000,
            years: (HatDash.enabledMods || []).indexOf('time-machine') >= 0 || yearsN > 1 ? Math.min(12, yearsN) : 0
        };
    }
    function hatGrid(c, t, x, y, w, h, cols) {
        var n = t.list.length;
        if (!n) return;
        cols = cols || Math.ceil(n / Math.max(1, Math.round(Math.sqrt(n * h / w))));
        var rows = Math.ceil(n / cols);
        var tile = Math.min(Math.floor(w / cols), Math.floor(h / rows));
        var gap = Math.round(tile * 0.1), size = tile - gap;
        var ox = x + (w - cols * tile) / 2, oy = y + (h - rows * tile) / 2;
        t.list.forEach(function (hat, i) {
            var tx = ox + (i % cols) * tile, ty = oy + Math.floor(i / cols) * tile, got = !!t.map[hat.id];
            rrect(c, tx, ty, size, size, size * 0.16);
            c.fillStyle = got ? C.white : 'rgba(255,255,255,0.35)';
            c.fill();
            c.lineWidth = Math.max(2, size * 0.04);
            c.strokeStyle = got ? C.plum : 'rgba(106,115,124,0.35)';
            c.stroke();
            if (got) emoji(c, hat.icon || '🎩', tx + size / 2, ty + size * 0.54, size * 0.6);
            else if (hat.secret) text(c, '?', tx + size / 2, ty + size / 2 + 2, { size: size * 0.5, weight: 'bold', color: 'rgba(106,115,124,0.55)', align: 'center', baseline: 'middle' });
            else emoji(c, hat.icon || '🎩', tx + size / 2, ty + size * 0.54, size * 0.5, 0.22);
        });
    }
    function trophyLines(t) {
        var l = [];
        if (t.best) l.push('Best run ' + fmt(t.best));
        if (t.games) l.push(fmt(t.games) + (t.games == 1 ? ' game' : ' games'));
        if (t.hours >= 1) l.push(t.hours.toFixed(1) + ' h running');
        else if (t.hours * 60 >= 1) l.push(Math.round(t.hours * 60) + ' min running');
        if (t.years) l.push(t.years + ' of 12 Winter Bashes');
        return l;
    }
    function drawTrophy(c, tall) {
        var t = trophyStats(), lines = trophyLines(t);
        var date = new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
        if (!tall) {
            var W = 1200, pad = 56;
            header(c, W, pad, 'Trophy case', date, 1);
            var hw = text(c, t.got + ' of ' + t.total, pad - 2, 196, { size: 84, weight: 'bold' });
            text(c, 'hats', pad + hw + 14, 196, { size: 34, color: C.muted });
            lines.forEach(function (l, i) {
                text(c, l, W - pad, 118 + i * 34 - (lines.length > 3 ? 10 : 0), { size: 26, color: i ? C.muted : C.ink, weight: i ? 'normal' : 'bold', align: 'right' });
            });
            hatGrid(c, t, pad, 236, W - 2 * pad, 312);
            c.fillStyle = C.sand;
            c.fillRect(0, 560, W, 4);
            text(c, siteLabel(), pad, 608, { size: 28, weight: 'bold', color: C.accent });
            text(c, 'Can you find the secret ones?', W - pad, 608, { size: 26, color: C.muted, align: 'right' });
        } else {
            var W2 = 1080, pad2 = 72, cx = W2 / 2;
            text(c, 'Hat Dash', cx, 300, { size: 92, weight: 'bold', align: 'center' });
            pill(c, 'Trophy case · ' + date, cx, 340, { size: 34, bg: C.plum, align: 'center', maxW: W2 - 2 * pad2 });
            text(c, t.got + ' of ' + t.total + ' hats', cx, 560, { size: 110, weight: 'bold', align: 'center', maxW: W2 - 2 * pad2 });
            hatGrid(c, t, pad2, 620, W2 - 2 * pad2, 760, t.total > 30 ? 7 : 6);
            var y = 1450;
            lines.forEach(function (l, i) {
                text(c, l, cx, y, { size: i ? 38 : 46, weight: i ? 'normal' : 'bold', color: i ? C.muted : C.ink, align: 'center' });
                y += i ? 52 : 62;
            });
            text(c, siteLabel(), cx, 1720, { size: 42, weight: 'bold', color: C.accent, align: 'center', maxW: W2 - 2 * pad2 });
        }
    }

    // --------------------------------------------------------------- render
    function currentMoment(state) {
        if (!last || state.kind != 'run') return null;
        var list = last.choices;
        return list[Math.max(0, Math.min(list.length - 1, state.moment))] || null;
    }
    function render(state) {
        var tall = state.fmt == 'tall';
        var c = doc.createElement('canvas');
        c.width = tall ? 1080 : 1200;
        c.height = tall ? 1920 : 630;
        var x = c.getContext('2d');
        x.imageSmoothingEnabled = false;
        x.fillStyle = C.bg;
        x.fillRect(0, 0, c.width, c.height);
        if (state.kind == 'trophy') drawTrophy(x, tall);
        else if (state.kind == 'hat') drawHat(x, tall, hatById(state.hat) || { id: '', name: 'A hat', icon: '🎩', desc: '' });
        else if (last) (tall ? drawRunTall : drawRunWide)(x, last.info, currentMoment(state));
        return c;
    }
    function altText(state) {
        if (state.kind == 'trophy') { var t = trophyStats(); return 'Hat Dash trophy case: ' + t.got + ' of ' + t.total + ' hats.'; }
        if (state.kind == 'hat') { var h = hatById(state.hat) || {}; return 'Hat Dash hat card: ' + (h.name || '') + '.'; }
        var i = last && last.info;
        if (!i) return 'Hat Dash share card.';
        var m = currentMoment(state), st = stampFor(i);
        return 'Hat Dash share card: ' + fmt(i.score) + ' points, ' + i.modeName +
            (i.pb ? ', new personal best' : '') + (i.year ? ', reached Winter Bash ' + i.year : '') +
            (st ? ', stamped ' + st[0].toLowerCase() : '') + (m ? '. Picture: ' + m.label.toLowerCase() : '') + '.';
    }
    function fileName(state) {
        var t = state.fmt == 'tall' ? '-story' : '';
        if (state.kind == 'trophy') return 'hat-dash-trophies' + t + '.png';
        if (state.kind == 'hat') return 'hat-dash-' + (state.hat || 'hat') + t + '.png';
        return 'hat-dash-' + (last ? last.info.score : 0) + t + '.png';
    }

    // ================================================== after a run: the card
    function thumb(m) {
        var img = prepared(m);
        var c = doc.createElement('canvas');
        c.width = 240; c.height = 60;
        var x = c.getContext('2d');
        x.fillStyle = C.sheet;
        x.fillRect(0, 0, 240, 60);
        var sh = img.width / 4 > img.height ? img.height : img.width / 4;
        var sy = (img.height - sh) * 0.6;
        x.imageSmoothingEnabled = true;
        x.drawImage(img, 0, sy, sh * 4, sh, 0, 0, 240, 60);
        c.setAttribute('aria-hidden', 'true');
        return c;
    }

    function afterRun(result, r) {
        var card = $('#result');
        if (!card || card.hidden || (r && r.lastResult !== result)) return;
        var info = buildInfo(result);
        var choices = run ? run.moments.slice().sort(function (a, b) { return a.tick - b.tick; }) : [];
        if (run && run.crash) choices.push(run.crash);
        choices.forEach(function (m) { m.thumb = null; });
        last = { info: info, choices: choices };
        HatDash.share.info = info;

        // Share: always offered (a cheated or sandbox card is stamped as such)
        var btn = $('#btn-share');
        if (btn) {
            btn.hidden = false;
            btn.textContent = 'Share a picture';
            btn.setAttribute('aria-haspopup', 'dialog');
            btn.onclick = function () { open({ kind: 'run', moment: choices.length - 1 }, btn); };
        }

        var box = $('#share-strip');
        if (!box) {
            box = el('div', 'share-strip');
            box.id = 'share-strip';
            var actions = $('.actions', card);
            if (actions) actions.insertAdjacentElement('afterend', box); else card.appendChild(box);
        }
        box.textContent = '';
        if (info.hats.length) {
            var hp = el('div', 'share-hats');
            hp.appendChild(el('span', 'share-label', info.hats.length > 1 ? 'New hats:' : 'New hat:'));
            info.hats.forEach(function (h) {
                var b = el('button', 'btn share-hat-btn');
                b.type = 'button';
                b.setAttribute('aria-haspopup', 'dialog');
                b.appendChild(el('span', 'share-hat-icon', h.icon || '🎩')).setAttribute('aria-hidden', 'true');
                // more than three: one short row of icons (each says its name on hover and to a screen reader)
                if (info.hats.length > 3) {
                    b.setAttribute('aria-label', 'Share this hat: ' + h.name);
                    b.title = 'Share this hat: ' + h.name;
                } else {
                    b.appendChild(doc.createTextNode(' Share this hat: ' + h.name));
                }
                b.onclick = function () { open({ kind: 'hat', hat: h.id }, b); };
                hp.appendChild(b);
            });
            box.appendChild(hp);
        }
        if (choices.length > 1) {
            var mp = el('div', 'share-moments-row');
            mp.appendChild(el('span', 'share-label', 'Moments:'));
            var ul = el('ul', 'share-thumbs');
            ul.setAttribute('aria-label', 'Moments from this run');
            choices.forEach(function (m, i) {
                var li = el('li');
                var b = el('button', 'share-thumb');
                b.type = 'button';
                b.setAttribute('aria-haspopup', 'dialog');
                b.setAttribute('aria-label', 'Share a card of this moment: ' + m.label);
                b.title = m.label;
                b.appendChild(thumb(m));
                b.appendChild(el('span', 'share-thumb-label', m.label));
                b.onclick = function () { open({ kind: 'run', moment: i }, b); };
                li.appendChild(b);
                ul.appendChild(li);
            });
            mp.appendChild(ul);
            box.appendChild(mp);
        }
        box.hidden = !box.childNodes.length;
    }

    function addTrophyButton() {
        var panel = $('#hats-panel');
        if (!panel || $('#btn-trophy')) return;
        var h2 = $('h2', panel);
        var b = el('button', 'btn share-trophy-btn', 'Share your trophy case');
        b.type = 'button';
        b.id = 'btn-trophy';
        b.setAttribute('aria-haspopup', 'dialog');
        b.onclick = function () { open({ kind: 'trophy' }, b); };
        if (h2) h2.insertAdjacentElement('afterend', b); else panel.insertBefore(b, panel.firstChild);
    }

    // ================================================================ dialog
    var dlg = null, ui = {}, state = null, opener = null, out = null, dirty = false, renderSeq = 0;

    function radio(name, value, labelNode, checked) {
        var label = el('label', 'share-radio');
        var input = el('input');
        input.type = 'radio';
        input.name = name;
        input.value = value;
        input.checked = !!checked;
        label.appendChild(input);
        if (typeof labelNode == 'string') label.appendChild(el('span', null, labelNode));
        else label.appendChild(labelNode);
        return label;
    }

    function build() {
        dlg = el('dialog', 'share-dialog');
        dlg.id = 'share-dialog';
        dlg.setAttribute('aria-labelledby', 'share-title');
        var head = el('div', 'share-head');
        var h = el('h2', null, 'Share');
        h.id = 'share-title';
        var x = el('button', 'share-close', '✕');
        x.type = 'button';
        x.setAttribute('aria-label', 'Close');
        x.onclick = function () { close(); };
        head.appendChild(h);
        head.appendChild(x);
        dlg.appendChild(head);

        var opts = el('div', 'share-opts');
        var cardLabel = el('label', 'share-select');
        cardLabel.appendChild(el('span', null, 'Card'));
        ui.card = el('select');
        ui.card.onchange = function () {
            var v = ui.card.value;
            state.kind = v == 'run' ? 'run' : v == 'trophy' ? 'trophy' : 'hat';
            state.hat = state.kind == 'hat' ? v.slice(4) : null;
            dirty = false;
            update();
        };
        cardLabel.appendChild(ui.card);
        opts.appendChild(cardLabel);

        ui.fmt = el('fieldset', 'share-fmt');
        ui.fmt.appendChild(el('legend', null, 'Shape'));
        ui.fmt.appendChild(radio('share-fmt', 'wide', 'Wide (posts)'));
        ui.fmt.appendChild(radio('share-fmt', 'tall', 'Tall (stories)'));
        ui.fmt.addEventListener('change', function (e) {
            state.fmt = e.target.value;
            storeSet('shareFormat', state.fmt);
            update();
        });
        opts.appendChild(ui.fmt);
        dlg.appendChild(opts);

        ui.moments = el('fieldset', 'share-moments');
        ui.moments.addEventListener('change', function (e) {
            state.moment = Number(e.target.value);
            if (!dirty) ui.text.value = shareText(state);
            update(true);
        });
        dlg.appendChild(ui.moments);

        ui.figure = el('figure', 'share-preview');
        ui.img = el('img');
        ui.img.alt = '';
        ui.figure.appendChild(ui.img);
        dlg.appendChild(ui.figure);

        var main = el('div', 'share-main');
        ui.share = el('button', 'btn btn-primary', 'Share image…');
        ui.share.type = 'button';
        ui.share.onclick = shareSheet;
        ui.save = el('a', 'btn', 'Save image');
        ui.copyImg = el('button', 'btn', 'Copy image');
        ui.copyImg.type = 'button';
        ui.copyImg.onclick = copyImage;
        ui.copyText = el('button', 'btn', 'Copy text and link');
        ui.copyText.type = 'button';
        ui.copyText.onclick = function () {
            var l = linkFor(state, SHEET_URL_MAX);
            copy(ui.text.value + '\n' + l.url, l.race ? 'Copied: whoever opens the link races your ghost' : 'Copied');
        };
        [ui.share, ui.save, ui.copyImg, ui.copyText].forEach(function (b) { main.appendChild(b); });
        dlg.appendChild(main);
        ui.hint = el('p', 'share-hint small muted');
        dlg.appendChild(ui.hint);

        var tl = el('label', 'share-text');
        tl.appendChild(el('span', null, 'Message'));
        ui.text = el('textarea');
        ui.text.rows = 3;
        ui.text.maxLength = 500;
        ui.text.addEventListener('input', function () { dirty = true; links(); });
        tl.appendChild(ui.text);
        dlg.appendChild(tl);

        var nets = el('div', 'share-nets');
        nets.setAttribute('role', 'group');
        nets.setAttribute('aria-labelledby', 'share-nets-label');
        var nl = el('span', 'share-label', 'Post the link on:');
        nl.id = 'share-nets-label';
        nets.appendChild(nl);
        ui.nets = el('div', 'share-net-links');
        nets.appendChild(ui.nets);
        dlg.appendChild(nets);
        ui.netHint = el('p', 'share-hint small muted');
        dlg.appendChild(ui.netHint);

        ui.badge = el('div', 'share-badge');
        dlg.appendChild(ui.badge);

        // keys typed here are not for the game, nor for the cheat-code listener
        ['keydown', 'keyup', 'keypress'].forEach(function (t) {
            dlg.addEventListener(t, function (e) { if (e.key != 'Escape') e.stopPropagation(); });
        });
        dlg.addEventListener('click', function (e) { if (e.target === dlg) close(); }); // the backdrop
        // belt and braces: never leave the page unscrollable if 'close' is late or lost
        dlg.addEventListener('cancel', function () { doc.body.classList.remove('share-open'); });
        dlg.addEventListener('close', function () {
            doc.body.classList.remove('share-open');
            if (opener && opener.isConnected) { try { opener.focus(); } catch (e) { } }
        });
        doc.body.appendChild(dlg);
    }

    function open(s, from) {
        if (!dlg) build();
        opener = from || doc.activeElement;
        state = {
            kind: s.kind || 'run', hat: s.hat || null,
            moment: s.moment != null ? s.moment : last ? last.choices.length - 1 : 0,
            fmt: s.fmt || store('shareFormat', touch() ? 'tall' : 'wide')
        };
        if (state.fmt != 'tall') state.fmt = 'wide';
        if (state.kind == 'run' && !last) state.kind = 'trophy';
        dirty = false;

        // the card picker: this run (if any), its hats, the trophy case, any earned hat
        ui.card.textContent = '';
        function opt(v, t, parent) { var o = el('option', null, t); o.value = v; (parent || ui.card).appendChild(o); }
        if (last) opt('run', 'This run (' + fmt(last.info.score) + ')');
        opt('trophy', 'Trophy case');
        var map = earnedMap(), list = HatDash.hats ? HatDash.hats.list : [];
        var mine = list.filter(function (h) { return map[h.id]; });
        if (mine.length) {
            var g = el('optgroup');
            g.label = 'A hat';
            mine.sort(function (a, b) { return map[b.id] - map[a.id]; }).forEach(function (h) { opt('hat:' + h.id, (h.icon || '') + ' ' + h.name, g); });
            ui.card.appendChild(g);
        }
        if (state.kind == 'hat' && !map[state.hat]) state.kind = last ? 'run' : 'trophy';
        ui.card.value = state.kind == 'hat' ? 'hat:' + state.hat : state.kind;
        $('input[value="' + state.fmt + '"]', ui.fmt).checked = true;

        update();
        doc.body.classList.add('share-open');
        if (typeof dlg.showModal == 'function') {
            if (!dlg.open) dlg.showModal();
        } else {
            dlg.setAttribute('open', '');
        }
        try { ui.card.focus(); } catch (e) { }
    }

    function close() {
        if (!dlg) return;
        if (typeof dlg.close == 'function' && dlg.open) { dlg.close(); doc.body.classList.remove('share-open'); }
        else { dlg.removeAttribute('open'); doc.body.classList.remove('share-open'); if (opener) try { opener.focus(); } catch (e) { } }
    }

    function buildMoments() {
        var f = ui.moments;
        f.textContent = '';
        var show = state.kind == 'run' && last && last.choices.length > 1;
        f.hidden = !show;
        if (!show) return;
        f.appendChild(el('legend', null, 'Moment'));
        last.choices.forEach(function (m, i) {
            if (!m.thumb) m.thumb = thumb(m);
            var t = el('span', 'share-moment');
            t.appendChild(m.thumb);
            t.appendChild(el('span', 'share-thumb-label', m.label));
            f.appendChild(radio('share-moment', String(i), t, i == state.moment));
        });
    }

    function update(keepMoments) {
        if (!keepMoments) buildMoments();
        if (!dirty) ui.text.value = shareText(state);
        links();
        hints();
        badge();
        var seq = ++renderSeq;
        ui.share.disabled = ui.copyImg.disabled = true;
        ui.figure.classList.add('share-busy');
        ui.figure.classList.toggle('share-tall', state.fmt == 'tall');
        var canvas = render(state);
        ui.img.alt = altText(state);
        canvas.toBlob(function (blob) {
            if (seq != renderSeq || !blob) return;
            if (out && out.url) URL.revokeObjectURL(out.url);
            var name = fileName(state);
            out = { blob: blob, url: URL.createObjectURL(blob), name: name, file: null };
            try { out.file = new File([blob], name, { type: 'image/png' }); } catch (e) { }
            ui.img.src = out.url;
            ui.save.href = out.url;
            ui.save.download = name;
            ui.figure.classList.remove('share-busy');
            var files = !!(out.file && navigator.canShare && safe(function () { return navigator.canShare({ files: [out.file] }); }));
            ui.share.hidden = !files && !navigator.share;
            ui.share.textContent = files ? 'Share image…' : 'Share link…';
            ui.share.disabled = false;
            ui.copyImg.hidden = !(navigator.clipboard && navigator.clipboard.write && window.ClipboardItem && window.isSecureContext !== false);
            ui.copyImg.disabled = false;
            hints(files);
        }, 'image/png');
    }
    function safe(fn) { try { return fn(); } catch (e) { return false; } }

    function links() {
        var text = ui.text.value.trim();
        var l = linkFor(state, NET_URL_MAX), lead = linkLead(state, l);
        var e = encodeURIComponent, body = text + '\n' + lead + ' ' + l.url;
        var bsky = body.length <= 300 ? body : (text.slice(0, 300 - l.url.length - 2) + '\n' + l.url);
        if (bsky.length > 300) { var p = linkFor({ kind: 'trophy' }, 0).url; bsky = text.slice(0, 300 - p.length - 2) + '\n' + p; }
        var list = [
            ['WhatsApp', 'https://wa.me/?text=' + e(body)],
            ['Telegram', 'https://t.me/share/url?url=' + e(l.url) + '&text=' + e(text)],
            ['LinkedIn', 'https://www.linkedin.com/sharing/share-offsite/?url=' + e(l.url)],
            ['Facebook', 'https://www.facebook.com/sharer/sharer.php?u=' + e(l.url)],
            ['X', 'https://x.com/intent/post?text=' + e(text + '\n' + lead) + '&url=' + e(l.url)],
            ['Bluesky', 'https://bsky.app/intent/compose?text=' + e(bsky)],
            ['Reddit', 'https://www.reddit.com/submit?url=' + e(l.url) + '&title=' + e(text.split('\n')[0])],
            ['Email', 'mailto:?subject=' + e('Hat Dash') + '&body=' + e(body)]
        ];
        ui.nets.textContent = '';
        list.forEach(function (n) {
            var a = el('a', 'btn share-net share-net-' + n[0].toLowerCase(), n[0]);
            a.href = n[1];
            if (n[0] != 'Email') {
                a.target = '_blank';
                a.rel = 'noopener noreferrer';
                a.appendChild(el('span', 'sr-only', ' (opens in a new tab)'));
            }
            ui.nets.appendChild(a);
        });
        HatDash.share.links = list;
    }

    function hints(files) {
        var l = linkFor(state, NET_URL_MAX);
        var lines = [];
        if (files) lines.push('Share image… sends the picture itself: to Instagram (stories), WhatsApp, Messages and the rest.');
        else if (!touch()) lines.push('Instagram has no web share: save the tall picture and post it from your phone as a story.');
        else lines.push('Save the picture (or press and hold it) to post it as a story.');
        ui.hint.textContent = lines.join(' ');
        ui.netHint.textContent = 'These post a link: the preview shows the game, not your card. To show your card, ' +
            'save or copy the picture and attach it to the post. ' +
            (l.race ? 'The link races your ghost on this course.' :
                l.tooLong ? 'This run is too long to fit in a link, so the link just opens the game' +
                    (last && last.info.mode == 'daily' ? ' on today\'s course.' : '.') :
                    state.kind == 'run' && last && (last.info.tainted || last.info.unranked) ? 'The link opens the game (a cheated or sandbox run has no ghost to race).' :
                        'The link opens the game.');
    }

    function badge() {
        ui.badge.textContent = '';
        if (state.kind != 'trophy') return;
        var t = trophyStats();
        if (!t.best) return;
        var label = 'Hat Dash', value = 'best ' + fmt(t.best) + ' · ' + t.got + ' hats';
        var lw = label.length * 7 + 16, vw = value.length * 7 + 16;
        var svg = '<svg xmlns="http://www.w3.org/2000/svg" width="' + (lw + vw) + '" height="20" role="img" aria-label="' + label + ': ' + value + '">' +
            '<title>' + label + ': ' + value + '</title>' +
            '<rect width="' + lw + '" height="20" rx="3" fill="#8a2456"/>' +
            '<rect x="' + lw + '" width="' + vw + '" height="20" rx="3" fill="#b84f00"/>' +
            '<rect x="' + (lw - 3) + '" width="6" height="20" fill="#b84f00"/>' +
            '<g fill="#fff" font-family="Verdana,DejaVu Sans,sans-serif" font-size="11" text-anchor="middle">' +
            '<text x="' + (lw / 2) + '" y="14">' + label + '</text><text x="' + (lw + vw / 2) + '" y="14">' + value + '</text></g></svg>';
        if (ui.badgeUrl) URL.revokeObjectURL(ui.badgeUrl);
        ui.badgeUrl = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
        var a = el('a', 'btn', 'Save README badge');
        a.href = ui.badgeUrl;
        a.download = 'hat-dash-badge.svg';
        var b = el('button', 'btn', 'Copy badge Markdown');
        b.type = 'button';
        b.onclick = function () {
            copy('[![Hat Dash: ' + value + '](hat-dash-badge.svg)](' + baseUrl() + ')', 'Markdown copied: commit hat-dash-badge.svg next to your README');
        };
        ui.badge.appendChild(el('span', 'share-label', 'For a GitHub README:'));
        ui.badge.appendChild(a);
        ui.badge.appendChild(b);
    }

    function toast(t, kind) { if (HatDash.toast) HatDash.toast(t, kind ? { kind: kind, ms: 6000 } : null); }

    function copy(text, ok) {
        function legacy() {
            var ta = doc.createElement('textarea');
            ta.value = text;
            ta.setAttribute('readonly', '');
            ta.className = 'share-offscreen';
            (dlg && dlg.open ? dlg : doc.body).appendChild(ta);
            ta.select();
            var done = false;
            try { done = doc.execCommand('copy'); } catch (e) { }
            ta.remove();
            if (done) toast(ok); else window.prompt('Copy this:', text);
        }
        if (navigator.clipboard && navigator.clipboard.writeText && window.isSecureContext !== false) {
            navigator.clipboard.writeText(text).then(function () { toast(ok); }, legacy);
        } else legacy();
    }

    function copyImage() {
        if (!out || !out.blob) return;
        try {
            navigator.clipboard.write([new ClipboardItem({ 'image/png': out.blob })]).then(function () {
                toast('Picture copied: paste it into your post.');
            }, function () { toast('This browser would not copy the picture. Use Save image instead.', 'bad'); });
        } catch (e) { toast('This browser cannot copy pictures. Use Save image instead.', 'bad'); }
    }

    function shareSheet() {
        if (!out) return;
        var l = linkFor(state, SHEET_URL_MAX), text = ui.text.value.trim() + '\n' + linkLead(state, l) + ' ' + l.url;
        var data = { title: 'Hat Dash', text: text };
        var withFile = out.file && navigator.canShare && safe(function () { return navigator.canShare({ files: [out.file] }); });
        if (withFile) {
            data.files = [out.file];
        } else {
            data.url = l.url;
            data.text = ui.text.value.trim() + '\n' + linkLead(state, l);
        }
        // called straight from the click, with the picture already made: Safari
        // refuses a share that comes after an await
        navigator.share(data).catch(function (e) {
            if (e && e.name == 'AbortError') return;
            toast('The share sheet did not open. Save or copy the picture instead.', 'bad');
        });
    }

    // ================================================================ public
    HatDash.share = {
        open: function (what) {
            what = what || 'run';
            if (/^hat:/.test(what)) return open({ kind: 'hat', hat: what.slice(4) });
            open({ kind: what });
        },
        close: close,
        ref: ref,
        dailyNumber: dailyNumber,
        moments: function () { return last ? last.choices.map(function (m) { return { kind: m.kind, label: m.label, tick: m.tick, fp: m.fp, inverted: m.inverted }; }) : []; },
        /** the card as a canvas (tests and the curious): {kind, fmt, moment, hat} */
        render: function (s) { return render({ kind: s && s.kind || 'run', fmt: s && s.fmt || 'wide', moment: s && s.moment != null ? s.moment : last ? last.choices.length - 1 : 0, hat: s && s.hat }); },
        info: null,
        links: null
    };
    HatDash.share._test = { linkFor: linkFor, shareText: shareText, playUrl: playUrl, stampFor: stampFor, refLabel: refLabel, NET_URL_MAX: NET_URL_MAX, SHEET_URL_MAX: SHEET_URL_MAX }; // tests/unit/share.test.js
})();
