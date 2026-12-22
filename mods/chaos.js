/*
 * Hat Dash mod: chaos.
 *
 * "It randomizes things on the fly: every time you jump, something changes."
 * Each time the unicorn lands (at most once a second), one random mutation is
 * applied and announced on the canvas:
 *
 *   SPEED UP / SLOW DOWN   currentSpeed x 0.8..1.35, clamped to [5, 26]. The
 *                          kick is biased back towards the middle: when you
 *                          are already fast, speed-ups get rarer.
 *   LOW / HEAVY GRAVITY    Trex.config.GRAVITY 0.38..0.88 for 5-9 s
 *   SUPER / WEAK JUMP      jump velocity 8.6..12.4 for 5-9 s
 *   TIGHT / WIDE GAPS      the gap coefficient 0.3..1.2 for 8-12 s
 *   PENNANT STORM          the next 3-5 obstacles are all downvote pennants
 *   HATS HATS HATS         the next 3-5 obstacles are all hat stacks
 *   GIANT HATS             the next 3-4 small hat stacks are 1.3-1.4 times
 *                          bigger (sprite AND collision boxes)
 *
 * Every mutation is checked with a little simulation of the jump (playable()):
 * if the unicorn could no longer clear a big hat stack at the speed it is
 * running at, the mutation is softened or dropped. It should feel wild, not
 * instantly fatal.
 *
 * Determinism (this mod is ranked, so the referee replays it): everything is
 * picked with game.rng(), the only clock is runner.tick, and all state is
 * rebuilt in 'beginRun'. The caption is cosmetic and is not drawn headless.
 *
 * Note for mod authors: Horizon.addNewObstacle picks the obstacle type
 * itself, so "pennants only" / "hats only" is done by wrapping it and making
 * the other types temporarily unavailable (minSpeed) for the duration of that
 * one call. The wrapper restores everything before it returns.
 */
(function (root) {
    'use strict';

    var COOLDOWN = 60;         // ticks between two mutations
    var CAPTION_TICKS = 120;
    var BIG_LIFT = 50;         // px above the ground the unicorn has to get to clear the biggest stack
    var BIG_SPAN = 100;        // px the unicorn has to stay up there at speed s: BIG_SPAN / max(s, 7) ticks
    var GIANT_LIFT = 58;       // the same for giant hats (52 px tall at most), which are only sent
    var GIANT_SPAN = 125;      // while the unicorn can really clear them

    root.HatDash.registerMod({
        id: 'chaos',
        name: 'Chaos',
        description: 'Every time you land, something random changes: speed, gravity, jump, gaps, hats.',
        author: 'Hat Dash',
        gameplay: true,
        setup: function (game) {
            var I = game.internals;
            var Trex = I.Trex, Obstacle = I.Obstacle, Horizon = I.Horizon;
            var R = game.Runner;
            var rng = game.rng;

            var st = fresh();
            var touchedGap = false;
            var spawnBusy = false;

            function fresh() {
                return {
                    on: false,
                    base: null,
                    fx: {},            // channel -> { until, undo }
                    last: '',
                    lastTick: -1e9,
                    caption: '', capFrom: 0,
                    spawnMode: '', spawnLeft: 0,
                    giantLeft: 0, giantScale: 1, giantUntil: 0
                };
            }

            function pick(lo, hi) { return lo + rng() * (hi - lo); }

            // ---------------------------------------------------------- physics check
            /** Replays Trex.updateJump (jump key held) and tells how well it clears a tall stack. */
            function playable(r, g, v, drop, speed) {
                var t = r.tRex, c = Trex.config;
                var ground = t.groundYPos, minY = t.minJumpHeight, maxY = c.MAX_JUMP_HEIGHT;
                var giant = st.giantLeft > 0;   // giant hats on the way: ask for more
                var need = giant ? GIANT_LIFT : BIG_LIFT, span = giant ? GIANT_SPAN : BIG_SPAN;
                var y = ground, vel = -v - speed / 10, reached = false, above = 0, apex = 0;
                for (var i = 0; i < 500; i++) {
                    y += Math.round(vel);
                    vel += g;
                    if (y < minY) reached = true;
                    if (y < maxY && reached && vel < drop) vel = drop;
                    if (y > ground) break;
                    var lift = ground - y;
                    if (lift > apex) apex = lift;
                    if (lift >= need) above++;
                }
                return apex >= need + 6 && above >= span / Math.max(speed, 7);
            }

            function curPhys() {
                var c = Trex.config;
                return { g: c.GRAVITY, v: -c.INIITAL_JUMP_VELOCITY, drop: c.DROP_VELOCITY };
            }

            // ---------------------------------------------------------- effects
            function timed(r, channel, ticks, undo) {
                var old = st.fx[channel];
                st.fx[channel] = { until: r.tick + ticks, undo: undo };
            }

            // Each mutation returns a caption, or '' if it does not apply right now.
            var mutations = {
                speed: function (r) {
                    var s = r.currentSpeed;
                    var pUp = s < 9 ? 0.78 : s > 17 ? 0.2 : 0.5;
                    var up = rng() < pUp;
                    var f = up ? pick(1.12, 1.35) : pick(0.8, 0.92);
                    var ns = Math.max(5, Math.min(26, s * f));
                    if (st.giantLeft > 0 && ns < 9) return '';
                    var p = curPhys();
                    if (!playable(r, p.g, p.v, p.drop, ns)) return '';
                    if (Math.abs(ns - s) < 0.3) return '';
                    r.currentSpeed = ns;
                    return ns > s ? 'SPEED UP' : 'SLOW DOWN';
                },
                gravity: function (r) {
                    var c = Trex.config, b = st.base;
                    var g = pick(0.38, 0.88);
                    var v = -c.INIITAL_JUMP_VELOCITY;
                    for (var i = 0; i < 4 && !playable(r, g, v, c.DROP_VELOCITY, r.currentSpeed); i++) {
                        g = (g + b.gravity) / 2;
                    }
                    if (!playable(r, g, v, c.DROP_VELOCITY, r.currentSpeed)) return '';
                    c.GRAVITY = g;
                    timed(r, 'gravity', Math.round(pick(300, 540)), function () { c.GRAVITY = b.gravity; });
                    return g < b.gravity - 0.06 ? 'LOW GRAVITY' : g > b.gravity + 0.06 ? 'HEAVY UNICORN' : 'GRAVITY SHIFT';
                },
                jump: function (r) {
                    var c = Trex.config, b = st.base;
                    var v = pick(8.6, 12.4);
                    var bv = -b.jump;
                    for (var i = 0; i < 4 && !playable(r, c.GRAVITY, v, -v / 2, r.currentSpeed); i++) {
                        v = (v + bv) / 2;
                    }
                    if (!playable(r, c.GRAVITY, v, -v / 2, r.currentSpeed)) return '';
                    c.INIITAL_JUMP_VELOCITY = -v;
                    c.DROP_VELOCITY = -v / 2;
                    timed(r, 'jump', Math.round(pick(300, 540)), function () {
                        c.INIITAL_JUMP_VELOCITY = b.jump;
                        c.DROP_VELOCITY = b.drop;
                    });
                    return v > bv + 0.7 ? 'SUPER JUMP' : v < bv - 0.7 ? 'WEAK JUMP' : 'JUMP SHIFT';
                },
                gap: function (r) {
                    var b = st.base;
                    var k = pick(0.3, 1.2);
                    r.horizon.gapCoefficient = k;
                    touchedGap = true;
                    timed(r, 'gap', Math.round(pick(480, 720)), function () { r.horizon.gapCoefficient = b.gap; });
                    return k < b.gap ? 'TIGHT GAPS' : 'WIDE GAPS';
                },
                spawn: function (r) {
                    var pen = null;
                    Obstacle.types.forEach(function (t) { if (t.type == 'PTERODACTYL') pen = t; });
                    var wantPennants = rng() < 0.5;
                    if (wantPennants && (!pen || r.currentSpeed < pen.minSpeed + 0.3)) wantPennants = false;
                    st.spawnMode = wantPennants ? 'pennants' : 'hats';
                    st.spawnLeft = 3 + Math.floor(rng() * 3);
                    return wantPennants ? 'PENNANT STORM' : 'HATS HATS HATS';
                },
                giant: function (r) {
                    var k = pick(1.3, 1.4);
                    var p = curPhys();
                    if (r.currentSpeed < 9) return '';
                    st.giantLeft = 1;   // so that playable() asks for the giant criteria
                    var ok = playable(r, p.g, p.v, p.drop, r.currentSpeed);
                    st.giantLeft = 0;
                    if (!ok) return '';
                    st.giantScale = k;
                    st.giantLeft = 3 + Math.floor(rng() * 2);
                    st.giantUntil = r.tick + 900;
                    return 'GIANT HATS';
                }
            };

            var table = [
                ['speed', 3], ['gravity', 2], ['jump', 2], ['gap', 2], ['spawn', 2], ['giant', 1.5]
            ];

            function mutate(r) {
                for (var attempt = 0; attempt < 4; attempt++) {
                    var total = 0, i;
                    for (i = 0; i < table.length; i++) if (table[i][0] != st.last) total += table[i][1];
                    var x = rng() * total, kind = null;
                    for (i = 0; i < table.length; i++) {
                        if (table[i][0] == st.last) continue;
                        x -= table[i][1];
                        if (x < 0) { kind = table[i][0]; break; }
                    }
                    if (!kind) kind = 'speed';
                    var text = mutations[kind](r);
                    st.last = kind;
                    if (text) {
                        st.caption = text;
                        st.capFrom = r.tick;
                        return;
                    }
                }
            }

            // ---------------------------------------------------------- giant hats
            function grow(o, k) {
                var base = o.typeConfig;
                var W = base.width, H = base.height;
                var bottom = o.yPos + H;
                var t = Object.create(base);
                t.width = W * k;
                t.height = H * k;
                t.yPos = bottom - H * k;
                t.draw = function (ctx, ob) {
                    ctx.drawImage(R.imageSprite,
                        (W * ob.size) * (0.5 * (ob.size - 1)) + ob.spritePos.x, ob.spritePos.y,
                        W * ob.size, H,
                        ob.xPos, ob.yPos, t.width * ob.size, t.height);
                };
                o.typeConfig = t;
                o.width = t.width * o.size;
                o.yPos = t.yPos;
                for (var i = 0; i < o.collisionBoxes.length; i++) {
                    var b = o.collisionBoxes[i];
                    b.x *= k; b.y *= k; b.width *= k; b.height *= k;
                }
                o.gap = o.getGap(o.gapCoefficient, R.instance_.currentSpeed);
            }

            game.on('obstacle', function (o) {
                if (!st.on || st.giantLeft <= 0) return;
                var r = R.instance_;
                if (r.tick >= st.giantUntil) { st.giantLeft = 0; return; }
                if (o.typeConfig.type != 'CACTUS_SMALL') return;
                st.giantLeft--;
                grow(o, st.giantScale);
            });

            // "pennants only" / "hats only": see the note at the top
            var origAdd = Horizon.prototype.addNewObstacle;
            Horizon.prototype.addNewObstacle = function (speed) {
                if (spawnBusy || !st.on || st.spawnLeft <= 0) return origAdd.call(this, speed);
                spawnBusy = true;
                var saved = [], dup = R.config.MAX_OBSTACLE_DUPLICATION;
                var pennants = st.spawnMode == 'pennants';
                var canPennant = true;
                Obstacle.types.forEach(function (t) {
                    if (t.type == 'PTERODACTYL' && speed < t.minSpeed) canPennant = false;
                });
                if (pennants && !canPennant) pennants = false;
                Obstacle.types.forEach(function (t) {
                    if ((t.type == 'PTERODACTYL') != pennants) {
                        saved.push(t, t.minSpeed);
                        t.minSpeed = 1e9;
                    }
                });
                if (pennants) R.config.MAX_OBSTACLE_DUPLICATION = 99;
                try {
                    origAdd.call(this, speed);
                } finally {
                    for (var i = 0; i < saved.length; i += 2) saved[i].minSpeed = saved[i + 1];
                    R.config.MAX_OBSTACLE_DUPLICATION = dup;
                    spawnBusy = false;
                }
                st.spawnLeft--;
            };

            // ---------------------------------------------------------- hooks
            game.on('beginRun', function (r) {
                // undo what the previous run did to the horizon (the engine does not re-create it)
                if (touchedGap) {
                    r.horizon.gapCoefficient = r.config.GAP_COEFFICIENT;
                    touchedGap = false;
                }
                var c = Trex.config;
                st = fresh();
                st.on = true;
                st.base = {
                    gravity: c.GRAVITY, jump: c.INIITAL_JUMP_VELOCITY, drop: c.DROP_VELOCITY,
                    gap: r.horizon.gapCoefficient
                };
            });

            game.on('tick', function (r) {
                if (!st.on) return;
                for (var ch in st.fx) {
                    var e = st.fx[ch];
                    if (e && r.tick >= e.until) {
                        e.undo();
                        delete st.fx[ch];
                    }
                }
            });

            game.on('land', function (r) {
                if (!st.on || r.tick - st.lastTick < COOLDOWN) return;
                st.lastTick = r.tick;
                mutate(r);
            });

            if (game.headless) return;

            // cosmetic: the caption
            game.on('draw', function (ctx, r) {
                if (!st.on || !st.caption) return;
                var age = r.tick - st.capFrom;
                if (age > CAPTION_TICKS) return;
                ctx.save();
                ctx.globalAlpha = Math.min(1, (CAPTION_TICKS - age) / 30);
                // the 600px world is shown ~330px wide on a phone: bigger there
                var cw = ctx.canvas && ctx.canvas.clientWidth, big = cw > 0 && cw < 500;
                ctx.font = 'bold ' + (big ? 26 : 16) + 'px monospace';
                ctx.textAlign = 'center';
                ctx.lineWidth = big ? 4 : 3;
                ctx.strokeStyle = '#fff';
                ctx.strokeText(st.caption, 300, big ? 60 : 40, 580);
                ctx.fillStyle = '#c0392b';
                ctx.fillText(st.caption, 300, big ? 60 : 40, 580);
                ctx.restore();
            });
        }
    });
})(typeof self != 'undefined' ? self : this);
