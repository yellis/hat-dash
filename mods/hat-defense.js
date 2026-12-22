/*
 * Hat Dash mod: Hat Defense, a secret door that only opens in Arcade.
 *
 * Duck into this door and the runner becomes a little tower defense game:
 * stacks of hats march along a lane toward the unicorn's stable. Tap a pad to
 * build a hat tower (top hat: quick magic shots; beanie: snowballs that slow;
 * santa hat: gift bombs that hit a crowd), tap a tower to upgrade it, and tap
 * the speed button to fast-forward. Five waves, the last with a boss stack.
 * Hold the stable and you go back to the run with the doors' usual reward
 * (bonus stars and a secret hat); lose and you just go back.
 *
 * How it plugs in
 *   mods/secret-doors.js runs the door, the pause, the title card, the result
 *   card and the 3-2-1 back to the run. This file hands it one more game with
 *   HatDash.secretDoors.addGame(DEF) (see there). DEF.only() keeps the door to
 *   Arcade (the 'relaxed' rules mod); tapAim and ownHud tell the door to leave
 *   taps where the finger is and to skip its own score bar.
 *
 * Why this cannot change a run
 *   Like every door it is cosmetic (gameplay: false): the run is stopped while
 *   the door is open and carries on from the same tick. Nothing in here reads
 *   or draws on game.rng(); the game itself is deterministic (its sparkles use
 *   a little counter-based generator of their own), so tests can play it.
 *
 * Debugging from the console:
 *   HatDash.secretDoors.open('defense')
 *   HatDash.hatDefense.create(0)   // a game instance, no screen needed
 */
(function (root) {
    'use strict';

    var HatDash = root.HatDash = root.HatDash || {};

    var GW = 300, GH = 150, HUD_H = 14;
    var STEP = 1 / 60;

    // ------------------------------------------------------------- palette
    var COL = {
        orange: '#f48024', plum: '#8a2456', sky: '#5bb5e0', sand: '#f3c07b',
        coral: '#f15b3f', gold: '#ffd34d', white: '#ffffff', ink: '#1d1330',
        deep: '#4a1230', lilac: '#c9b8e8', cream: '#fff3dc', brown: '#8d5a3b',
        lplum: '#b23a72', dsky: '#2f86b5', dsand: '#c98a4b', dcoral: '#a8321f',
        mint: '#7fd8a8', red: '#d8283a', field: '#2b1d48', field2: '#33235a'
    };

    // --------------------------------------------------------------- board
    // The lane, as corner points. Stacks come in on the left, the stable is top right.
    var PATH = [[-12, 36], [120, 36], [120, 112], [220, 112], [220, 52], [266, 52]];
    var SEG = [], TOTAL = 0;
    (function () {
        for (var i = 1; i < PATH.length; i++) {
            var a = PATH[i - 1], b = PATH[i];
            var len = Math.abs(b[0] - a[0]) + Math.abs(b[1] - a[1]); // straight lines only
            SEG.push({ a: a, b: b, d0: TOTAL, len: len });
            TOTAL += len;
        }
    })();
    function pathAt(d) {
        if (d <= 0) return { x: PATH[0][0] + d, y: PATH[0][1] };
        for (var i = 0; i < SEG.length; i++) {
            var s = SEG[i];
            if (d <= s.d0 + s.len) {
                var k = (d - s.d0) / s.len;
                return { x: s.a[0] + (s.b[0] - s.a[0]) * k, y: s.a[1] + (s.b[1] - s.a[1]) * k };
            }
        }
        var e = PATH[PATH.length - 1];
        return { x: e[0], y: e[1] };
    }

    // Build pads: centres. Each is a PAD x PAD target (40 game px: 44 px or
    // more wherever the game is 330 px wide or wider, a phone 360 px wide), clear of the lane, of each other, of the
    // speed button (bottom left) and of the door's ✕ (bottom right).
    var PAD = 40;
    var SPOTS = [[30, 70], [78, 70], [78, 120], [148, 40], [194, 40], [148, 84], [194, 84], [258, 86]];
    var FF = { x: 2, y: 108, w: 40, h: 40 };
    var CARD = 40, CARD_GAP = 3;

    // --------------------------------------------------------------- towers
    // per level (1..3): range, damage, seconds between shots
    var TOWERS = {
        top: {
            name: 'TOP HAT', blurb: 'Quick magic stars', cost: 30, up: [25, 40],
            range: [50, 56, 64], dmg: [2, 3.2, 5], rate: [0.55, 0.47, 0.4]
        },
        beanie: {
            name: 'BEANIE', blurb: 'Snowballs slow stacks', cost: 25, up: [20, 32],
            range: [44, 48, 54], dmg: [0.8, 1.2, 1.8], rate: [0.85, 0.75, 0.65],
            slow: [0.55, 0.45, 0.35], chill: 1.6, splash: [12, 15, 19]
        },
        santa: {
            name: 'SANTA HAT', blurb: 'Gift bombs hit a crowd', cost: 45, up: [35, 55],
            range: [56, 62, 70], dmg: [3, 4.6, 7], rate: [1.6, 1.4, 1.2], splash: [18, 22, 26]
        }
    };
    var ORDER = ['top', 'beanie', 'santa'];
    function upCost(type, lvl) { return lvl >= 3 ? 0 : TOWERS[type].up[lvl - 1]; }

    // ---------------------------------------------------------------- waves
    // groups of stacks: n stacks of h hats at speed sp (px/s), gap seconds
    // apart, starting `at` seconds into the wave
    var WAVES = [
        [{ n: 6, h: 2, sp: 22, gap: 1.5 }],
        [{ n: 8, h: 3, sp: 22, gap: 1.2 }],
        [{ n: 5, h: 2, sp: 36, gap: 0.9 }, { n: 5, h: 4, sp: 17, gap: 1.4, at: 3 }],
        [{ n: 10, h: 3, sp: 24, gap: 0.9 }, { n: 3, h: 7, sp: 14, gap: 2.5, at: 6 }],
        [{ n: 8, h: 3, sp: 26, gap: 0.8 }, { n: 6, h: 2, sp: 38, gap: 0.7, at: 4 }, { n: 1, h: 14, sp: 10, gap: 0, at: 8, boss: true }]
    ];
    var START_COINS = 60, LIVES = 10, FIRST_BREAK = 8, BREAK = 5;

    function schedule(w) {
        var out = [];
        WAVES[w].forEach(function (g) {
            for (var i = 0; i < g.n; i++) out.push({ t: (g.at || 0) + i * g.gap, h: g.h, sp: g.sp, boss: !!g.boss });
        });
        out.sort(function (a, b) { return a.t - b.t; });
        return out;
    }

    // a small deterministic generator for sparkles (never Math.random: tests replay)
    function Rand(seed) { this.s = seed >>> 0 || 1; }
    Rand.prototype.next = function () {
        var x = this.s;
        x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0;
        this.s = x;
        return x / 4294967296;
    };
    // unit directions for bursts, without trig at run time
    var DIRS = [[1, 0], [0.92, 0.38], [0.71, 0.71], [0.38, 0.92], [0, 1], [-0.38, 0.92], [-0.71, 0.71], [-0.92, 0.38],
        [-1, 0], [-0.92, -0.38], [-0.71, -0.71], [-0.38, -0.92], [0, -1], [0.38, -0.92], [0.71, -0.71], [0.92, -0.38]];
    var HAT_COLS = [COL.plum, COL.sky, COL.coral, COL.gold, COL.orange, COL.mint, COL.lplum];

    function dist2(ax, ay, bx, by) { var dx = ax - bx, dy = ay - by; return dx * dx + dy * dy; }
    function inBox(px, py, x, y, w, h) { return px >= x && px < x + w && py >= y && py < y + h; }

    // ================================================================ game
    /**
     * A game of Hat Defense. level 0..9 (the door passes how often it has been
     * played): stacks get tougher. kit (optional, from mods/secret-doors.js):
     * { sfx } for sounds.
     */
    function create(level, kit) {
        level = Math.max(0, Math.min(9, level | 0));
        var sfx = (kit && kit.sfx) || {};
        function play(name) { try { if (sfx[name]) sfx[name](); } catch (e) { } }
        var hpPer = 3 * (1 + 0.12 * level);
        var rnd = new Rand(1234 + level);

        var g = {
            score: 0, lives: LIVES, maxLives: LIVES, time: LIVES, timeMax: LIVES,
            done: null, why: '', progress: 0,
            coins: START_COINS, wave: 0, waves: WAVES.length,
            phase: 'break', breakT: FIRST_BREAK, waveT: 0, queue: [],
            speed: 1, towers: [], enemies: [], shots: [],
            picker: null, cursor: 0, note: null, hover: -1,
            fx: { parts: [], hats: [], rings: [], texts: [] }, shake: 0, stableHit: 0, sign: null,
            clock: 0, kills: 0, leaks: 0, built: 0
        };
        for (var i = 0; i < SPOTS.length; i++) g.towers.push(null);
        var prevKeys = {};
        g.sign = { str: 'BUILD!', sub: 'Tap a pad to place a hat tower', t: 2.6 };

        // ----------------------------------------------------- actions
        function say(str, x, y, c) { g.fx.texts.push({ x: Math.max(24, Math.min(GW - 24, x)), y: Math.max(HUD_H + 16, y), str: str, c: c || COL.gold, life: 0.9 }); }
        function spotAt(x, y) {
            for (var i = 0; i < SPOTS.length; i++) {
                if (Math.abs(x - SPOTS[i][0]) <= PAD / 2 && Math.abs(y - SPOTS[i][1]) <= PAD / 2) return i;
            }
            return -1;
        }
        function pickerBox(spot) {
            var w = CARD * 3 + CARD_GAP * 2, s = SPOTS[spot];
            var x = Math.max(2, Math.min(GW - 2 - w, s[0] - w / 2));
            var y = Math.max(HUD_H + 10, Math.min(GH - 2 - CARD, s[1] - CARD / 2));
            return { x: x, y: y, w: w, h: CARD };
        }
        g.pickerBox = pickerBox;
        function cardAt(x, y) {
            if (!g.picker) return -1;
            var b = pickerBox(g.picker.spot);
            for (var i = 0; i < 3; i++) if (inBox(x, y, b.x + i * (CARD + CARD_GAP), b.y, CARD, CARD)) return i;
            return -1;
        }

        /** build a tower of `type` on pad `spot`; false if taken or too dear */
        g.build = function (spot, type) {
            var T = TOWERS[type];
            if (!T || spot < 0 || spot >= SPOTS.length || g.towers[spot] || g.done) return false;
            var s = SPOTS[spot];
            if (g.coins < T.cost) { say('NEED ' + T.cost, s[0], s[1] - 18, COL.coral); play('wall'); return false; }
            g.coins -= T.cost;
            g.towers[spot] = { type: type, lvl: 1, cd: 0.2, x: s[0], y: s[1], drop: 0.35, recoil: 0, spent: T.cost };
            g.built++;
            g.picker = null;
            burst(s[0], s[1] + 8, [COL.cream, COL.lilac, COL.gold], 14, 50, 60);
            play('catch');
            return true;
        };
        /** upgrade the tower on pad `spot` (levels 1..3); false if none, maxed or too dear */
        g.upgrade = function (spot) {
            var t = g.towers[spot];
            if (!t || g.done) return false;
            if (t.lvl >= 3) { say('MAX', t.x, t.y - 20, COL.lilac); return false; }
            var c = upCost(t.type, t.lvl);
            if (g.coins < c) { say('NEED ' + c, t.x, t.y - 20, COL.coral); play('wall'); return false; }
            g.coins -= c;
            t.spent += c;
            t.lvl++;
            t.drop = 0.25;
            burst(t.x, t.y, [COL.gold, COL.white, COL.mint], 22, 70, 0);
            g.fx.rings.push({ x: t.x, y: t.y, r: 4, life: 0.4, c: COL.gold });
            say('LEVEL ' + t.lvl, t.x, t.y - 22, COL.mint);
            play('start');
            return true;
        };
        /** the speed button: in a break it starts the next wave now, in a wave 1x > 2x > 3x */
        g.fastForward = function () {
            if (g.done) return;
            if (g.phase == 'break') {
                var bonus = Math.floor(g.breakT);
                if (bonus > 0 && g.wave > 0) { g.coins += bonus; say('+' + bonus, FF.x + FF.w / 2 + 10, FF.y - 6); }
                startWave();
            } else {
                g.speed = g.speed >= 3 ? 1 : g.speed + 1;
                play('bounce');
            }
        };
        /** a tap or click at (x, y), in game pixels */
        g.tap = function (x, y) {
            if (g.done) return;
            g.keyboard = false;
            if (g.picker) {
                var ci = cardAt(x, y);
                if (ci >= 0) { g.build(g.picker.spot, ORDER[ci]); return; }
                g.picker = null;
                var again = spotAt(x, y);
                if (again < 0 || g.towers[again]) return; // a tap beside the cards closes them
                g.picker = { spot: again, sel: 0 };
                g.cursor = again;
                return;
            }
            if (inBox(x, y, FF.x, FF.y, FF.w, FF.h)) { g.fastForward(); return; }
            var sp = spotAt(x, y);
            if (sp < 0) return;
            g.cursor = sp;
            if (g.towers[sp]) g.upgrade(sp);
            else { g.picker = { spot: sp, sel: 0 }; play('bounce'); }
        };

        function keys(inp) {
            var edge = {};
            ['left', 'right', 'up', 'down', 'fire'].forEach(function (k) {
                if (inp[k] && !prevKeys[k]) edge[k] = true;
                prevKeys[k] = !!inp[k];
            });
            if (inp.fireHit) edge.fire = true;
            if (inp.upHit) edge.up = true;
            if (edge.left || edge.right || edge.fire || edge.up || edge.down) g.keyboard = true;
            if (edge.left || edge.right) {
                var d = edge.left ? -1 : 1;
                if (g.picker) g.picker.sel = (g.picker.sel + d + 3) % 3;
                else g.cursor = (g.cursor + d + SPOTS.length) % SPOTS.length;
            }
            if (edge.down) g.fastForward();
            if (edge.fire || edge.up) {
                if (g.picker) g.build(g.picker.spot, ORDER[g.picker.sel]);
                else if (g.towers[g.cursor]) g.upgrade(g.cursor);
                else g.picker = { spot: g.cursor, sel: 0 };
            }
        }

        // ------------------------------------------------------ waves
        function startWave() {
            g.phase = 'wave';
            g.waveT = 0;
            g.queue = schedule(g.wave);
            var last = g.wave == WAVES.length - 1;
            g.sign = { str: last ? 'FINAL WAVE' : 'WAVE ' + (g.wave + 1), sub: last ? 'A boss stack is coming' : '', t: 1.6 };
            play('start');
        }
        function spawn(q) {
            var hp = q.h * hpPer * (q.boss ? 2.2 : 1);
            g.enemies.push({
                d: -6, h: q.h, hp: hp, hpMax: hp, per: hp / q.h, layers: q.h, sp: q.sp, boss: q.boss,
                slowT: 0, slowF: 1, x: PATH[0][0], y: PATH[0][1], wob: rnd.next() * 6, hit: 0, dead: false
            });
        }
        function waveCleared() {
            var bonus = 10 + 5 * g.wave;
            g.coins += bonus;
            g.score += 50;
            g.wave++;
            g.progress = g.wave / WAVES.length;
            if (g.wave >= WAVES.length) {
                g.score += g.lives * 20 + g.coins;
                g.speed = 1;
                g.done = 'win';
                return;
            }
            g.phase = 'break';
            g.breakT = BREAK;
            g.sign = { str: 'WAVE CLEARED', sub: '+' + bonus + ' coins', t: 1.6 };
        }

        // ------------------------------------------------------ fighting
        function layersOf(e) { return e.hp <= 0 ? 0 : Math.ceil(e.hp / e.per - 1e-9); }
        function hurt(e, dmg) {
            if (e.dead) return;
            e.hp -= dmg;
            e.hit = 0.12;
            var now = layersOf(e);
            while (e.layers > now) {
                e.layers--;
                g.coins += 1;
                g.score += 5;
                popHat(e, e.layers);
            }
            if (e.hp <= 0) kill(e);
        }
        function kill(e) {
            e.dead = true;
            g.kills++;
            var bonus = e.boss ? 25 : 2 + (e.h >> 1);
            g.coins += bonus;
            g.score += 10 * e.h;
            burst(e.x, e.y - 4, [COL.gold, COL.white, COL.coral, COL.sky], e.boss ? 60 : 26, e.boss ? 120 : 85, 40);
            g.fx.rings.push({ x: e.x, y: e.y - 4, r: 3, life: 0.45, c: COL.white });
            say(e.boss ? 'BOSS POP! +' + bonus : 'POP! +' + bonus, e.x, e.y - 18 - e.h * 2, COL.gold);
            g.shake = Math.max(g.shake, e.boss ? 0.5 : 0.15);
            play('pop');
        }
        function popHat(e, idx) {
            var top = e.y - 4 - idx * (e.boss ? 6 : 5);
            var side = rnd.next() < 0.5 ? -1 : 1;
            g.fx.hats.push({
                x: e.x, y: top, vx: side * (25 + rnd.next() * 30), vy: -60 - rnd.next() * 40,
                rot: 0, vr: side * (6 + rnd.next() * 6), c: HAT_COLS[idx % HAT_COLS.length], life: 0.9, big: e.boss
            });
            burst(e.x, top, [HAT_COLS[idx % HAT_COLS.length], COL.white], 8, 55, 80);
            play('thud');
        }
        function target(t, T) {
            var r = T.range[t.lvl - 1], r2 = r * r, best = null;
            for (var i = 0; i < g.enemies.length; i++) {
                var e = g.enemies[i];
                if (e.dead || e.d < 0) continue;
                if (dist2(t.x, t.y, e.x, e.y) <= r2 && (!best || e.d > best.d)) best = e;
            }
            return best;
        }
        function fire(t, e) {
            var T = TOWERS[t.type], L = t.lvl - 1;
            var s = { type: t.type, x: t.x, y: t.y - 10, dmg: T.dmg[L], lvl: t.lvl, target: e, age: 0 };
            if (t.type == 'beanie') { s.splash = T.splash[L]; s.slow = T.slow[L]; }
            if (t.type == 'santa') {
                // a gift is lobbed at where the stack will be
                s.splash = T.splash[L];
                s.fly = 0.5;
                var p = pathAt(e.d + e.sp * e.slowF * s.fly);
                s.x0 = s.x; s.y0 = s.y; s.tx = p.x; s.ty = p.y;
                s.target = null;
            }
            g.shots.push(s);
            t.recoil = 0.12;
            if (t.type != 'santa') play('shoot');
        }
        function land(s, x, y) {
            if (s.splash) {
                var r2 = s.splash * s.splash;
                for (var i = 0; i < g.enemies.length; i++) {
                    var e = g.enemies[i];
                    if (e.dead || dist2(x, y, e.x, e.y) > r2) continue;
                    if (s.slow) { e.slowT = TOWERS.beanie.chill; e.slowF = Math.min(e.slowF, s.slow); }
                    hurt(e, e === s.target || !s.slow ? s.dmg : s.dmg * 0.5);
                }
                g.fx.rings.push({ x: x, y: y, r: 2, rmax: s.splash, life: 0.3, c: s.slow ? COL.sky : COL.coral });
                if (!s.slow) { burst(x, y, [COL.coral, COL.gold, COL.white], 16, 70, 30); g.shake = Math.max(g.shake, 0.12); play('pop'); }
                else burst(x, y, [COL.white, COL.sky], 8, 40, 0);
            } else if (s.target && !s.target.dead) {
                hurt(s.target, s.dmg);
                burst(x, y, [COL.gold, COL.white], 5, 40, 0);
            }
        }

        function sim(dt) {
            g.clock += dt;
            if (g.phase == 'break') {
                g.breakT -= dt;
                if (g.breakT <= 0) startWave();
            } else {
                g.waveT += dt;
                while (g.queue.length && g.queue[0].t <= g.waveT) spawn(g.queue.shift());
            }
            // stacks walk
            for (var i = 0; i < g.enemies.length; i++) {
                var e = g.enemies[i];
                if (e.dead) continue;
                if (e.slowT > 0) { e.slowT -= dt; if (e.slowT <= 0) e.slowF = 1; }
                e.d += e.sp * e.slowF * dt;
                if (e.hit > 0) e.hit -= dt;
                var p = pathAt(e.d);
                e.x = p.x; e.y = p.y;
                if (e.d >= TOTAL) {
                    e.dead = true;
                    var cost = e.boss ? 5 : 1;
                    g.lives = Math.max(0, g.lives - cost);
                    g.time = g.lives;
                    g.leaks++;
                    g.stableHit = 0.5;
                    g.shake = Math.max(g.shake, 0.3);
                    say('-' + cost + ' ♥', 270, 30, COL.coral);
                    play('hurt');
                    if (g.lives <= 0) {
                        g.done = 'lose';
                        g.why = 'THE HATS TOOK THE STABLE';
                        return;
                    }
                }
            }
            // towers shoot
            for (var j = 0; j < g.towers.length; j++) {
                var t = g.towers[j];
                if (!t) continue;
                if (t.drop > 0) t.drop -= dt;
                if (t.recoil > 0) t.recoil -= dt;
                t.cd -= dt;
                if (t.cd <= 0) {
                    var tg = target(t, TOWERS[t.type]);
                    if (tg) { fire(t, tg); t.cd = TOWERS[t.type].rate[t.lvl - 1]; } else t.cd = 0;
                }
            }
            // shots fly
            for (var k = 0; k < g.shots.length; k++) {
                var s = g.shots[k];
                s.age += dt;
                if (s.fly) {
                    var f = Math.min(1, s.age / s.fly);
                    s.x = s.x0 + (s.tx - s.x0) * f;
                    s.y = s.y0 + (s.ty - s.y0) * f - 28 * 4 * f * (1 - f);
                    if (f >= 1) { land(s, s.tx, s.ty); s.gone = true; }
                    continue;
                }
                var tgt = s.target;
                if (!tgt || tgt.dead) { s.gone = true; continue; }
                var tx = tgt.x, ty = tgt.y - 6;
                var dx = tx - s.x, dy = ty - s.y, dd = Math.sqrt(dx * dx + dy * dy), v = 190 * dt;
                if (dd <= v + 2) { land(s, tx, ty); s.gone = true; }
                else { s.x += dx / dd * v; s.y += dy / dd * v; }
                if (s.age > 2) s.gone = true;
            }
            g.shots = g.shots.filter(function (s) { return !s.gone; });
            g.enemies = g.enemies.filter(function (e) { return !e.dead; });
            if (g.phase == 'wave' && !g.queue.length && !g.enemies.length) waveCleared();
        }

        function burst(x, y, cols, n, spd, grav) {
            for (var i = 0; i < n; i++) {
                var d = DIRS[(i * 5 + (rnd.next() * 16 | 0)) & 15], s = spd * (0.35 + rnd.next() * 0.65);
                g.fx.parts.push({ x: x, y: y, vx: d[0] * s, vy: d[1] * s, life: 0.35 + rnd.next() * 0.45, c: cols[i % cols.length], gr: grav || 0, sz: rnd.next() < 0.3 ? 2 : 1 });
            }
        }
        function fxStep(dt) {
            g.fx.parts = g.fx.parts.filter(function (p) {
                p.x += p.vx * dt; p.y += p.vy * dt; p.vy += p.gr * dt; p.life -= dt; return p.life > 0;
            });
            g.fx.hats = g.fx.hats.filter(function (h) {
                h.x += h.vx * dt; h.y += h.vy * dt; h.vy += 260 * dt; h.rot += h.vr * dt; h.life -= dt; return h.life > 0;
            });
            g.fx.rings = g.fx.rings.filter(function (r) { r.r += ((r.rmax || 26) - r.r) * Math.min(1, dt * 12); r.life -= dt; return r.life > 0; });
            g.fx.texts = g.fx.texts.filter(function (t) { if (t.y > HUD_H + 4) t.y -= 16 * dt; t.life -= dt; return t.life > 0; });
            if (g.shake > 0) g.shake -= dt;
            if (g.stableHit > 0) g.stableHit -= dt;
            if (g.sign) { g.sign.t -= dt; if (g.sign.t <= 0) g.sign = null; }
        }

        /** one frame from mods/secret-doors.js: dt seconds, input {left,right,up,down,fire,fireHit,upHit,tap,ptr} */
        g.update = function (dt, inp) {
            if (g.done) { fxStep(dt); return; }
            inp = inp || {};
            if (inp.ptr) {
                g.hover = inp.ptr.hover ? spotAt(inp.ptr.x, inp.ptr.y) : -1;
                if (g.picker && inp.ptr.hover) { var hc = cardAt(inp.ptr.x, inp.ptr.y); if (hc >= 0) g.picker.sel = hc; }
            }
            if (inp.tap && inp.ptr) g.tap(inp.ptr.x, inp.ptr.y);
            keys(inp);
            var n = g.speed;
            for (var i = 0; i < n && !g.done; i++) sim(dt);
            fxStep(dt);
        };
        g.render = function (ctx, rt) { render(ctx, g, rt || 0); };
        g.peek = function () { return g; };
        return g;
    }

    // ============================================================= drawing
    function rect(ctx, color, x, y, w, h) {
        ctx.fillStyle = color;
        ctx.fillRect(Math.round(x), Math.round(y), w, h);
    }
    function text(ctx, str, x, y, size, color, align, shadow) {
        ctx.font = 'bold ' + size + 'px ui-monospace, Menlo, Consolas, monospace';
        ctx.textAlign = align || 'left';
        ctx.textBaseline = 'top';
        if (shadow !== false) {
            ctx.fillStyle = shadow || COL.ink;
            ctx.fillText(str, x + Math.max(1, size / 10), y + Math.max(1, size / 10));
        }
        ctx.fillStyle = color;
        ctx.fillText(str, x, y);
    }
    // text scale: bigger letters when the game is shown small (a phone)
    function tk(ctx) { var w = ctx.canvas && ctx.canvas.clientWidth; return w > 0 && w < 500 ? 1.45 : 1; }

    // 12 x 8 hats, as in mods/secret-doors.js
    var BITMAPS = {
        top: ['...KKKKKK...', '...KPPPPK...', '...KPppPK...', '...KPPPPK...', '...KOOOOK...', '...KPPPPK...', 'KKKPPPPPPKKK', '.DDDDDDDDDD.'],
        beanie: ['.....WW.....', '....WWWW....', '.....WW.....', '...SSSSSS...', '..SSWSSSSS..', '.SSSSSSSSSS.', '.WsWsWsWsWs.', '.sWsWsWsWsW.'],
        santa: ['.........WW.', '.......CCWW.', '.....CCCC...', '....CCCCC...', '...CCcCCC...', '..CCCCCCCC..', 'WWWWWWWWWWWW', 'WRWRWRWRWRWR']
    };
    var PCH = { O: COL.orange, P: COL.plum, p: COL.lplum, S: COL.sky, s: COL.dsky, W: COL.white, K: COL.ink, D: COL.deep, C: COL.red, c: COL.dcoral, R: COL.cream };
    var cache = {};
    function bmp(name) {
        if (cache[name]) return cache[name];
        var rows = BITMAPS[name], cv = root.document.createElement('canvas');
        cv.width = rows[0].length; cv.height = rows.length;
        var x = cv.getContext('2d');
        for (var j = 0; j < rows.length; j++) for (var i = 0; i < rows[j].length; i++) {
            var ch = rows[j][i];
            if (ch != '.') { x.fillStyle = PCH[ch]; x.fillRect(i, j, 1, 1); }
        }
        return (cache[name] = cv);
    }
    function blit(ctx, name, x, y, s) {
        var c = bmp(name);
        ctx.drawImage(c, Math.round(x), Math.round(y), c.width * (s || 1), c.height * (s || 1));
    }

    function drawStable(ctx, g, rt) {
        var x = 262, y = 26, hit = g.stableHit > 0;
        rect(ctx, COL.deep, x, y + 10, 36, 30);
        rect(ctx, hit && Math.floor(rt * 20) % 2 ? COL.coral : COL.brown, x + 1, y + 11, 34, 28);
        for (var i = 0; i < 18; i++) rect(ctx, COL.plum, x - 2 + i, y + 10 - (i < 9 ? i : 17 - i), 2, 2);
        rect(ctx, COL.plum, x - 2, y + 10, 40, 2);
        rect(ctx, COL.ink, x + 4, y + 18, 14, 21);
        rect(ctx, COL.dsand, x + 5, y + 19, 12, 20);
        // the unicorn looking out
        var bob = Math.floor(rt * 2) % 2;
        rect(ctx, COL.white, x + 22, y + 20 + bob, 9, 7);
        rect(ctx, COL.white, x + 20, y + 23 + bob, 3, 5);
        rect(ctx, COL.ink, x + 27, y + 22 + bob, 1, 1);
        rect(ctx, COL.gold, x + 27, y + 16 + bob, 2, 4);
        rect(ctx, COL.coral, x + 21, y + 19 + bob, 3, 2);
        if (hit) rect(ctx, 'rgba(241,91,63,0.35)', x - 2, y, 40, 40);
    }

    function drawField(ctx, g, rt) {
        rect(ctx, COL.field, 0, 0, GW, GH);
        for (var i = 0; i < 9; i++) rect(ctx, COL.field2, (i * 37 + 11) % GW, 20 + (i * 53) % 120, 3, 1);
        // the lane
        for (var s = 0; s < SEG.length; s++) {
            var a = SEG[s].a, b = SEG[s].b;
            var x0 = Math.min(a[0], b[0]) - 8, y0 = Math.min(a[1], b[1]) - 8;
            rect(ctx, COL.dsand, x0, y0, Math.abs(b[0] - a[0]) + 16, Math.abs(b[1] - a[1]) + 16);
        }
        for (var t = 0; t < SEG.length; t++) {
            var c = SEG[t].a, d = SEG[t].b;
            var x1 = Math.min(c[0], d[0]) - 6, y1 = Math.min(c[1], d[1]) - 6;
            rect(ctx, COL.sand, x1, y1, Math.abs(d[0] - c[0]) + 12, Math.abs(d[1] - c[1]) + 12);
        }
        // marching dots show the way
        var off = (rt * 14) % 16;
        for (var dd = off; dd < TOTAL; dd += 16) { var p = pathAt(dd); rect(ctx, COL.dsand, p.x - 1, p.y - 1, 2, 2); }
        drawStable(ctx, g, rt);
    }

    function drawPad(ctx, g, i, rt) {
        var s = SPOTS[i], x = s[0] - PAD / 2, y = s[1] - PAD / 2, t = g.towers[i];
        var sel = (g.picker && g.picker.spot == i) || g.hover == i || (!g.picker && g.cursor == i && g.keyboard);
        if (!t) {
            var can = g.coins >= TOWERS.beanie.cost;
            ctx.globalAlpha = 0.8;
            rect(ctx, COL.ink, x + 4, y + 4, PAD - 8, PAD - 8);
            ctx.globalAlpha = 1;
            var col = sel ? COL.white : can ? COL.gold : COL.lilac;
            var pulse = can && Math.floor(rt * 2) % 2 ? 1 : 0;
            // dashed corners
            rect(ctx, col, x + 4, y + 4, 8, 2); rect(ctx, col, x + 4, y + 4, 2, 8);
            rect(ctx, col, x + PAD - 12, y + 4, 8, 2); rect(ctx, col, x + PAD - 6, y + 4, 2, 8);
            rect(ctx, col, x + 4, y + PAD - 6, 8, 2); rect(ctx, col, x + 4, y + PAD - 12, 2, 8);
            rect(ctx, col, x + PAD - 12, y + PAD - 6, 8, 2); rect(ctx, col, x + PAD - 6, y + PAD - 12, 2, 8);
            rect(ctx, col, s[0] - 4 - pulse, s[1] - 1, 8 + 2 * pulse, 2);
            rect(ctx, col, s[0] - 1, s[1] - 4 - pulse, 2, 8 + 2 * pulse);
        } else {
            var T = TOWERS[t.type];
            if (sel) {
                ctx.globalAlpha = 0.18;
                ctx.fillStyle = COL.white;
                ctx.beginPath();
                ctx.arc(t.x, t.y, T.range[t.lvl - 1], 0, Math.PI * 2);
                ctx.fill();
                ctx.globalAlpha = 1;
            }
            var drop = t.drop > 0 ? t.drop * 60 : 0, squash = t.recoil > 0 ? 1 : 0;
            rect(ctx, COL.deep, s[0] - 12, s[1] + 4, 24, 10);
            rect(ctx, COL.plum, s[0] - 11, s[1] + 4, 22, 8);
            rect(ctx, COL.ink, s[0] - 10, s[1] + 13, 20, 2);
            blit(ctx, t.type, s[0] - 12, s[1] - 13 - drop + squash, 2);
            for (var l = 0; l < 3; l++) rect(ctx, l < t.lvl ? COL.gold : COL.ink, s[0] - 8 + l * 6, s[1] + 7, 4, 3);
            if (t.lvl < 3 && sel) {
                var c = upCost(t.type, t.lvl);
                text(ctx, '▲' + c, s[0], y - 2, 6 * tk(ctx), g.coins >= c ? COL.mint : COL.coral, 'center');
            }
            void T;
        }
    }

    function drawStack(ctx, e, rt) {
        var w = e.boss ? 18 : 12, lh = e.boss ? 6 : 5;
        var x = Math.round(e.x), y = Math.round(e.y) + 4;
        rect(ctx, 'rgba(29,19,48,0.45)', x - w / 2 - 1, y - 1, w + 2, 3);
        var lean = Math.floor((rt * 3 + e.wob) % 2);
        for (var i = 0; i < e.layers; i++) {
            var c = HAT_COLS[i % HAT_COLS.length], yy = y - (i + 1) * lh, xx = x + (i % 2 ? lean : 0);
            if (e.hit > 0 && i == e.layers - 1) c = COL.white;
            if (e.slowT > 0 && i % 2 === 0) c = COL.lilac;
            rect(ctx, c, xx - w / 2, yy + lh - 1, w, 1);
            rect(ctx, c, xx - w / 2 + 2, yy, w - 4, lh - 1);
            rect(ctx, COL.ink, xx - w / 2 + 2, yy + lh - 2, w - 4, 1);
        }
        if (e.boss) {
            // eyes on the bottom hat, and a crown on top
            rect(ctx, COL.white, x - 4, y - lh + 1, 2, 2); rect(ctx, COL.white, x + 2, y - lh + 1, 2, 2);
            var ty = y - e.layers * lh - 3;
            rect(ctx, COL.gold, x - 5, ty, 10, 3); rect(ctx, COL.gold, x - 5, ty - 2, 2, 2); rect(ctx, COL.gold, x - 1, ty - 3, 2, 3); rect(ctx, COL.gold, x + 3, ty - 2, 2, 2);
        }
        if (e.slowT > 0) rect(ctx, COL.white, x + w / 2, y - e.layers * lh, 1, 1);
    }

    function drawShots(ctx, g, rt) {
        for (var i = 0; i < g.shots.length; i++) {
            var s = g.shots[i];
            if (s.type == 'top') {
                rect(ctx, COL.gold, s.x - 1, s.y - 2, 2, 4); rect(ctx, COL.gold, s.x - 2, s.y - 1, 4, 2);
                rect(ctx, COL.white, s.x - 0.5, s.y - 0.5, 1, 1);
            } else if (s.type == 'beanie') {
                rect(ctx, COL.white, s.x - 2, s.y - 1, 4, 2); rect(ctx, COL.white, s.x - 1, s.y - 2, 2, 4);
            } else {
                rect(ctx, COL.ink, s.tx - 3, s.ty + 2, 6, 1);
                rect(ctx, COL.red, s.x - 3, s.y - 3, 6, 6);
                rect(ctx, COL.gold, s.x - 1, s.y - 3, 2, 6); rect(ctx, COL.gold, s.x - 3, s.y - 1, 6, 2);
                rect(ctx, COL.gold, s.x - 2, s.y - 5, 2, 2); rect(ctx, COL.gold, s.x + 1, s.y - 5, 2, 2);
            }
        }
        void rt;
    }

    function drawFx(ctx, g) {
        var f = g.fx, k = tk(ctx);
        f.rings.forEach(function (r) {
            ctx.globalAlpha = Math.min(1, r.life * 3);
            ctx.strokeStyle = r.c;
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.arc(r.x, r.y, r.r, 0, Math.PI * 2);
            ctx.stroke();
        });
        f.hats.forEach(function (h) {
            ctx.globalAlpha = Math.min(1, h.life * 2);
            ctx.save();
            ctx.translate(h.x, h.y);
            ctx.rotate(h.rot);
            var w = h.big ? 18 : 12;
            ctx.fillStyle = h.c;
            ctx.fillRect(-w / 2, 2, w, 1);
            ctx.fillRect(-w / 2 + 2, -2, w - 4, 4);
            ctx.restore();
        });
        f.parts.forEach(function (p) {
            ctx.globalAlpha = Math.min(1, p.life * 3);
            rect(ctx, p.c, p.x, p.y, p.sz, p.sz);
        });
        ctx.globalAlpha = 1;
        f.texts.forEach(function (t) {
            ctx.globalAlpha = Math.min(1, t.life * 3);
            text(ctx, t.str, t.x, t.y, Math.round(7 * k), t.c, 'center');
        });
        ctx.globalAlpha = 1;
    }

    function drawPicker(ctx, g) {
        if (!g.picker) return;
        var b = g.pickerBox(g.picker.spot), k = tk(ctx);
        ctx.fillStyle = 'rgba(20,13,36,0.55)';
        ctx.fillRect(0, HUD_H, GW, GH - HUD_H);
        for (var i = 0; i < 3; i++) {
            var type = ORDER[i], T = TOWERS[type], x = b.x + i * (CARD + CARD_GAP), can = g.coins >= T.cost;
            var sel = g.picker.sel == i;
            rect(ctx, sel ? COL.gold : COL.lilac, x, b.y, CARD, CARD);
            rect(ctx, can ? COL.deep : '#3a2a4a', x + 2, b.y + 2, CARD - 4, CARD - 4);
            ctx.globalAlpha = can ? 1 : 0.45;
            blit(ctx, type, x + 7, b.y + 5, 2);
            ctx.globalAlpha = 1;
            text(ctx, '●' + T.cost, x + CARD / 2, b.y + CARD - 6 - 6 * k + 2, Math.round(6 * k), can ? COL.gold : COL.coral, 'center');
        }
        var T2 = TOWERS[ORDER[g.picker.sel]];
        var ty = b.y - 10 * k - 2;
        text(ctx, T2.name + ': ' + T2.blurb, Math.max(4, Math.min(GW - 4, b.x + b.w / 2)), ty, Math.round(6 * k), COL.cream, 'center');
    }

    function drawHud(ctx, g, rt) {
        var k = tk(ctx), sz = Math.round(8 * k), h = Math.max(HUD_H, sz + 4);
        ctx.fillStyle = 'rgba(10,6,20,0.72)';
        ctx.fillRect(0, 0, GW, h);
        text(ctx, '● ' + g.coins, 4, 2, sz, COL.gold, 'left', false);
        text(ctx, 'WAVE ' + Math.min(g.wave + 1, g.waves) + '/' + g.waves, GW / 2, 2, sz, COL.cream, 'center', false);
        text(ctx, '♥ ' + g.lives, GW - 4, 2, sz, g.stableHit > 0 && Math.floor(rt * 12) % 2 ? COL.white : COL.coral, 'right', false);
        // the speed button
        var b = FF, brk = g.phase == 'break';
        rect(ctx, COL.ink, b.x, b.y, b.w, b.h);
        rect(ctx, brk ? COL.mint : g.speed > 1 ? COL.gold : COL.lilac, b.x + 2, b.y + 2, b.w - 4, b.h - 4);
        var label = brk ? 'GO' : g.speed == 1 ? '▶' : g.speed == 2 ? '▶▶' : '▶▶▶';
        text(ctx, label, b.x + b.w / 2, b.y + (brk ? 7 : 9), Math.round((brk ? 10 : 9) * (brk ? k : 1)), COL.ink, 'center', false);
        if (brk) {
            var secs = Math.max(0, Math.ceil(g.breakT));
            text(ctx, String(secs), b.x + b.w / 2, b.y + b.h - 11, Math.round(7 * k), COL.deep, 'center', false);
        } else text(ctx, g.speed + 'x', b.x + b.w / 2, b.y + b.h - 11, 7, COL.deep, 'center', false);
    }

    function drawBanner(ctx, g) {
        var bn = g.sign;
        if (!bn || g.done || g.picker || !g.clock) return;
        var k = tk(ctx), a = Math.min(1, bn.t * 2.5);
        ctx.globalAlpha = a;
        var y = 52;
        text(ctx, bn.str, GW / 2, y, 16, COL.gold, 'center', COL.plum);
        if (bn.sub) text(ctx, bn.sub, GW / 2, y + 20, Math.round(7 * k), COL.cream, 'center');
        ctx.globalAlpha = 1;
    }

    function render(ctx, g, rt) {
        ctx.save();
        if (g.shake > 0) {
            var m = Math.min(3, g.shake * 10);
            ctx.translate(Math.round(((rt * 97) % 2 - 1) * m), Math.round(((rt * 71) % 2 - 1) * m));
        }
        drawField(ctx, g, rt);
        for (var i = 0; i < SPOTS.length; i++) drawPad(ctx, g, i, rt);
        var es = g.enemies.slice().sort(function (a, b) { return a.y - b.y; });
        for (var j = 0; j < es.length; j++) drawStack(ctx, es[j], rt);
        drawShots(ctx, g, rt);
        drawFx(ctx, g);
        ctx.restore();
        drawPicker(ctx, g);
        drawHud(ctx, g, rt);
        drawBanner(ctx, g);
    }

    // the door itself, in the run: a little stable gate with a hat over it
    function drawDoor(ctx, x, y, now) {
        x = Math.round(x);
        var glow = 0.55 + 0.45 * Math.sin(now / 260);
        rect(ctx, COL.deep, x, y + 8, 22, 26);
        rect(ctx, COL.brown, x + 1, y + 9, 20, 25);
        for (var i = 0; i < 11; i++) rect(ctx, COL.plum, x + i * 2 - 0, y + 8 - (i < 6 ? i : 10 - i), 2, 2);
        rect(ctx, COL.dsand, x + 4, y + 14, 14, 20);
        rect(ctx, COL.brown, x + 4, y + 23, 14, 2);
        rect(ctx, COL.brown, x + 10, y + 14, 2, 20);
        // a tiny top hat on the roof
        rect(ctx, COL.ink, x + 8, y - 3, 6, 4);
        rect(ctx, COL.ink, x + 6, y + 1, 10, 1);
        ctx.globalAlpha *= glow;
        rect(ctx, COL.gold, x + 4, y + 13, 14, 1);
        ctx.globalAlpha /= glow;
    }

    // ======================================================= the door entry
    /** Arcade rules (mods/relaxed.js) are on: the only rules this door opens in */
    function isArcade() {
        try { return (HatDash.gameplayMods ? HatDash.gameplayMods() : HatDash.enabledMods || []).indexOf('relaxed') >= 0; } catch (e) { return false; }
    }

    var DEF = {
        id: 'defense', title: 'HAT DEFENSE', door: 'stable', create: create, drawDoor: drawDoor,
        line: 'Click a pad to build a hat tower, click a tower to upgrade it. Hold the stable for 5 waves.',
        touch: 'Tap a pad to build, tap a tower to upgrade, ▶ to speed up.',
        hint: 'A little stable gate, a hat on its roof. Only on Arcade courses.',
        hat: { id: 'door-defense', name: 'Stable Guard\'s Busby', icon: '💂', desc: 'Held the stable against five waves of hats behind a secret door.' },
        only: isArcade, tapAim: true, ownHud: true, extra: true
    };

    HatDash.hatDefense = {
        create: create, def: DEF, isArcade: isArcade,
        PATH: PATH, TOTAL: TOTAL, SPOTS: SPOTS, PAD: PAD, FF: FF, TOWERS: TOWERS, ORDER: ORDER, WAVES: WAVES,
        START_COINS: START_COINS, LIVES: LIVES, STEP: STEP, pathAt: pathAt, schedule: schedule
    };

    var added = false;
    function setup(g) {
        if (g.headless || !root.document) return;
        var sd = HatDash.secretDoors;
        if (!added && sd && typeof sd.addGame == 'function') added = !!sd.addGame(DEF);
    }

    if (typeof HatDash.registerMod == 'function') {
        HatDash.registerMod({
            id: 'hat-defense',
            name: 'Hat Defense',
            description: 'Behind one door the hats stop running at you and start marching.',
            author: 'Hat Dash',
            gameplay: false,
            setup: setup
        });
    }
})(typeof self != 'undefined' ? self : this);
