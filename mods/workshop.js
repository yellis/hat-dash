/*
 * Hat Dash mod: workshop (a sandbox).
 *
 * A "Workshop" panel under the game with sliders for the things the engine
 * hard-codes: how big the unicorn and the hat stacks are, how fast the run
 * starts and ends, gravity, jump strength, the gaps between obstacles and how
 * many downvote pennants fly by. Plus a toggle that gives every hat stack a
 * random procedural hat. The values are remembered (HatDash.store).
 *
 * Gameplay, but NOT ranked: it is a toy, scores made with it do not go on the
 * leaderboard (index.json says "ranked": false), so the referee never has to
 * reproduce it. It still avoids clocks and uses game.rng() for everything
 * that changes the course, so a replay of a workshop run with the same
 * settings would play out the same; only the random hat looks (pure
 * decoration) use Math.random.
 *
 * How the pieces work
 *   speed, gravity, jump  - 'beginRun' fires after the engine has re-rolled
 *                           the physics for the run, so the rolled values are
 *                           captured there (`base`) and the sliders multiply
 *                           those. Moving a slider re-applies them at once,
 *                           but only while the unicorn is on the ground.
 *   unicorn size          - Trex.config.WIDTH/HEIGHT and the collision boxes
 *                           are scaled, the ground line moves so the feet stay
 *                           at y = 140, and Trex.prototype.draw is wrapped to
 *                           draw the sprite scaled about the unicorn's
 *                           top-left (the engine uses config.WIDTH/HEIGHT as
 *                           the *source* crop too, so the wrapper puts the
 *                           originals back for the duration of the draw). The
 *                           height at which a jump stops pushing upwards moves
 *                           with the ground, so a big unicorn jumps just as
 *                           high above the ground (and bumps its head on the
 *                           top of the screen: that is part of the fun).
 *   hat size              - each new CACTUS_* obstacle gets its own copy of the
 *                           type (width/height/yPos, bottom edge kept) and
 *                           scaled collision boxes ('obstacle' hook); drawing
 *                           is done by a wrapper of Obstacle.prototype.draw.
 *                           Big hats may simply be too tall to jump over: the
 *                           jump has a ceiling. Use the gravity / jump sliders.
 *   gap                   - every new obstacle's gap is multiplied.
 *   pennants              - Horizon.addNewObstacle is wrapped: with probability
 *                           f / (f + 2) (1/3 at f = 1, the engine's own mix)
 *                           the other obstacle types are made unavailable for
 *                           that one call.
 *   random hats           - the hat sprite is tinted with an offscreen canvas
 *                           ('source-atop') and a small pixel hat is drawn on
 *                           top of every column of the stack.
 */
(function (root) {
    'use strict';

    var SLIDERS = [
        { key: 'unicorn', label: 'Unicorn size', min: 0.5, max: 2, step: 0.05, def: 1, unit: '×' },
        { key: 'hat', label: 'Hat size', min: 0.5, max: 2, step: 0.05, def: 1, unit: '×' },
        { key: 'startSpeed', label: 'Start speed', min: 0.5, max: 3, step: 0.05, def: 1, unit: '×' },
        { key: 'maxSpeed', label: 'Max speed', min: 0.3, max: 1.5, step: 0.05, def: 1, unit: '×' },
        { key: 'accel', label: 'Acceleration', min: 0, max: 4, step: 0.1, def: 1, unit: '×' },
        { key: 'gravity', label: 'Gravity', min: 0.4, max: 2, step: 0.05, def: 1, unit: '×' },
        { key: 'jump', label: 'Jump strength', min: 0.6, max: 1.6, step: 0.05, def: 1, unit: '×' },
        { key: 'gap', label: 'Gap between obstacles', min: 0.3, max: 3, step: 0.05, def: 1, unit: '×' },
        { key: 'pennants', label: 'Pennant frequency', min: 0, max: 3, step: 0.1, def: 1, unit: '×' }
    ];
    var GROUND_LINE = 140;   // canvas y of the ground: 150 - BOTTOM_PAD

    function defaults() {
        var s = { randomHats: false };
        SLIDERS.forEach(function (d) { s[d.key] = d.def; });
        return s;
    }

    var mod = {
        id: 'workshop',
        name: 'Workshop',
        description: 'Sandbox: sliders for unicorn and hat size, speed, gravity, gaps and pennants (unranked).',
        author: 'Hat Dash',
        gameplay: true,
        api: null,   // set in setup: { settings, set(key, value), reset(), apply() } (also used by tests)
        setup: function (game) {
            var I = game.internals;
            var Trex = I.Trex, Obstacle = I.Obstacle, Horizon = I.Horizon;
            var R = game.Runner;
            var rng = game.rng;
            var HD = root.HatDash;

            var S = defaults();
            var base = null;             // this run's rolled physics
            var dirty = false;           // settings changed, to be applied once the unicorn lands
            var appliedUnicorn = 1;
            var spawnBusy = false;

            // what the engine ships with
            var orig = {
                W: Trex.config.WIDTH, H: Trex.config.HEIGHT,
                WD: Trex.config.WIDTH_DUCK, HD: Trex.config.HEIGHT_DUCK,
                boxes: {}
            };
            ['RUNNING', 'DUCKING'].forEach(function (k) {
                orig.boxes[k] = Trex.collisionBoxes[k].map(function (b) {
                    return [b.x, b.y, b.width, b.height];
                });
            });

            // ------------------------------------------------------------ settings
            function clamp(d, v) {
                v = Number(v);
                if (!isFinite(v)) v = d.def;
                return Math.min(d.max, Math.max(d.min, v));
            }

            function load() {
                var saved = HD.store && HD.store.get ? HD.store.get('workshop', null) : null;
                if (!saved || typeof saved != 'object') return;
                SLIDERS.forEach(function (d) {
                    if (d.key in saved) S[d.key] = clamp(d, saved[d.key]);
                });
                S.randomHats = !!saved.randomHats;
            }

            function save() {
                if (HD.store && HD.store.set) HD.store.set('workshop', S);
            }

            // ------------------------------------------------------------ applying them
            function applyUnicorn(r) {
                var t = r.tRex, c = Trex.config, s = S.unicorn;
                if (!t) return;
                c.WIDTH = orig.W * s;
                c.HEIGHT = orig.H * s;
                c.WIDTH_DUCK = orig.WD * s;
                c.HEIGHT_DUCK = orig.HD * s;
                ['RUNNING', 'DUCKING'].forEach(function (k) {
                    var boxes = Trex.collisionBoxes[k], o = orig.boxes[k];
                    for (var i = 0; i < boxes.length; i++) {
                        boxes[i].x = o[i][0] * s; boxes[i].y = o[i][1] * s;
                        boxes[i].width = o[i][2] * s; boxes[i].height = o[i][3] * s;
                    }
                });
                var ground = GROUND_LINE - orig.H * s;
                var d = ground - t.groundYPos;
                t.groundYPos = ground;
                t.yPos += d;
                t.minJumpHeight = ground - c.MIN_JUMP_HEIGHT;
                c.MAX_JUMP_HEIGHT += d;    // the same push-off height above the ground
                appliedUnicorn = s;
            }

            function applyPhysics(r) {
                if (!base) return;
                var c = Trex.config;
                c.GRAVITY = base.gravity * S.gravity;
                c.INIITAL_JUMP_VELOCITY = base.jump * S.jump;
                c.DROP_VELOCITY = base.drop * S.jump;
                r.config.ACCELERATION = base.acc * S.accel;
                r.config.MAX_SPEED = base.maxSpeed * S.maxSpeed;
            }

            function applyAll(r) {
                applyUnicorn(r);
                applyPhysics(r);
                dirty = false;
            }

            function changed() {
                var r = R.instance_;
                dirty = true;
                if (r && r.tRex && !r.tRex.jumping) applyAll(r);
            }

            game.on('beginRun', function (r) {
                var c = Trex.config;
                base = {
                    gravity: c.GRAVITY, jump: c.INIITAL_JUMP_VELOCITY, drop: c.DROP_VELOCITY,
                    acc: r.config.ACCELERATION, maxSpeed: r.config.MAX_SPEED, start: r.currentSpeed
                };
                r.currentSpeed = Math.max(1, base.start * S.startSpeed);
                applyAll(r);
            });

            game.on('tick', function (r) {
                if (dirty && !r.tRex.jumping) applyAll(r);
            });

            // ------------------------------------------------------------ unicorn drawing
            var origTrexDraw = Trex.prototype.draw;
            Trex.prototype.draw = function (x, y) {
                var s = appliedUnicorn;
                if (s === 1) return origTrexDraw.call(this, x, y);
                var c = this.config, ctx = this.canvasCtx;
                var w = c.WIDTH, h = c.HEIGHT, wd = c.WIDTH_DUCK;
                c.WIDTH = orig.W; c.HEIGHT = orig.H; c.WIDTH_DUCK = orig.WD;
                ctx.save();
                ctx.translate(this.xPos, this.yPos);
                ctx.scale(s, s);
                ctx.translate(-this.xPos, -this.yPos);
                try {
                    origTrexDraw.call(this, x, y);
                } finally {
                    ctx.restore();
                    c.WIDTH = w; c.HEIGHT = h; c.WIDTH_DUCK = wd;
                }
            };

            // ------------------------------------------------------------ obstacles
            function isHat(o) { return /^CACTUS/.test(o.typeConfig.type || ''); }

            function resize(o, k) {
                var base0 = o.typeConfig;
                var W = base0.width, H = base0.height;
                var bottom = o.yPos + H;           // keep standing on the ground
                var t = Object.create(base0);
                t.width = W * k;
                t.height = H * k;
                t.yPos = bottom - H * k;
                o.typeConfig = t;
                o.width = t.width * o.size;
                o.yPos = t.yPos;
                for (var i = 0; i < o.collisionBoxes.length; i++) {
                    var b = o.collisionBoxes[i];
                    b.x *= k; b.y *= k; b.width *= k; b.height *= k;
                }
                o._hd = { k: k, W: W, H: H };
                o.gap = o.getGap(o.gapCoefficient, R.instance_.currentSpeed);
            }

            game.on('obstacle', function (o) {
                if (isHat(o)) {
                    if (S.hat !== 1) resize(o, S.hat);
                    o._look = {
                        hue: Math.floor(Math.random() * 360),
                        hue2: Math.floor(Math.random() * 360),
                        style: Math.floor(Math.random() * 4),
                        tint: Math.random() < 0.7
                    };
                }
                if (S.gap !== 1) o.gap = Math.round(o.gap * S.gap);
            });

            // pennant frequency
            var origAdd = Horizon.prototype.addNewObstacle;
            Horizon.prototype.addNewObstacle = function (speed) {
                var f = S.pennants;
                if (spawnBusy || f === 1) return origAdd.call(this, speed);
                spawnBusy = true;
                var saved = [], dup = R.config.MAX_OBSTACLE_DUPLICATION;
                var pennants = rng() < f / (f + 2);
                Obstacle.types.forEach(function (t) {
                    if (t.type == 'PTERODACTYL' && speed < t.minSpeed) pennants = false;
                });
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
            };

            // ------------------------------------------------------------ drawing the hats
            var origObstacleDraw = Obstacle.prototype.draw;
            Obstacle.prototype.draw = function () {
                var o = this, t = o.typeConfig;
                if (!isHat(o) || (t.draw && !o._hd) || (!o._hd && !S.randomHats)) {
                    return origObstacleDraw.call(this);
                }
                drawHat(o);
            };

            function tinted(o, sx, sy, sw, sh) {
                var look = o._look;
                if (!look || !look.tint) return null;
                if (o._tint && o._tint.sw == sw) return o._tint.canvas;
                try {
                    var cv = root.document.createElement('canvas');
                    cv.width = sw; cv.height = sh;
                    var cx = cv.getContext('2d');
                    cx.drawImage(R.imageSprite, sx, sy, sw, sh, 0, 0, sw, sh);
                    cx.globalCompositeOperation = 'source-atop';
                    cx.fillStyle = 'hsla(' + look.hue + ',80%,50%,0.55)';
                    cx.fillRect(0, 0, sw, sh);
                    o._tint = { canvas: cv, sw: sw };
                    return cv;
                } catch (e) {
                    look.tint = false;
                    return null;
                }
            }

            function drawHat(o) {
                var ctx = o.canvasCtx, t = o.typeConfig;
                var hd = o._hd;
                var W = hd ? hd.W : t.width, H = hd ? hd.H : t.height, k = hd ? hd.k : 1;
                var sw = W * o.size;
                var sx = sw * (0.5 * (o.size - 1)) + o.spritePos.x;
                var sy = o.spritePos.y;
                var dw = W * k * o.size, dh = H * k;
                var cv = S.randomHats ? tinted(o, sx, sy, sw, H) : null;
                if (cv) ctx.drawImage(cv, 0, 0, sw, H, o.xPos, o.yPos, dw, dh);
                else ctx.drawImage(R.imageSprite, sx, sy, sw, H, o.xPos, o.yPos, dw, dh);
                if (S.randomHats && o._look) {
                    var colW = W * k;
                    for (var i = 0; i < o.size; i++) {
                        pixelHat(ctx, o._look, o.xPos + (i + 0.5) * colW, o.yPos, k);
                    }
                }
            }

            function pixelHat(ctx, look, cx, y, u) {
                var main = 'hsl(' + look.hue + ',75%,50%)';
                var dark = 'hsl(' + look.hue + ',75%,30%)';
                var gold = 'hsl(' + look.hue2 + ',85%,60%)';
                if (look.style == 0) {            // top hat
                    ctx.fillStyle = main; ctx.fillRect(cx - 4 * u, y, 8 * u, 6 * u);
                    ctx.fillStyle = gold; ctx.fillRect(cx - 4 * u, y + 4 * u, 8 * u, 1.5 * u);
                    ctx.fillStyle = dark; ctx.fillRect(cx - 7 * u, y + 6 * u, 14 * u, 2 * u);
                } else if (look.style == 1) {     // party hat
                    ctx.fillStyle = main;
                    ctx.beginPath();
                    ctx.moveTo(cx - 5 * u, y + 8 * u);
                    ctx.lineTo(cx, y + 1 * u);
                    ctx.lineTo(cx + 5 * u, y + 8 * u);
                    ctx.closePath();
                    ctx.fill();
                    ctx.fillStyle = gold; ctx.fillRect(cx - 1 * u, y, 2 * u, 2 * u);
                } else if (look.style == 2) {     // baseball cap
                    ctx.fillStyle = main; ctx.fillRect(cx - 5 * u, y + 2 * u, 9 * u, 5 * u);
                    ctx.fillRect(cx - 3 * u, y, 5 * u, 2 * u);
                    ctx.fillStyle = dark; ctx.fillRect(cx + 3 * u, y + 5 * u, 5 * u, 2 * u);
                } else {                          // crown
                    ctx.fillStyle = gold; ctx.fillRect(cx - 5 * u, y + 3 * u, 10 * u, 5 * u);
                    ctx.fillRect(cx - 5 * u, y, 2 * u, 3 * u);
                    ctx.fillRect(cx - 1 * u, y, 2 * u, 3 * u);
                    ctx.fillRect(cx + 3 * u, y, 2 * u, 3 * u);
                    ctx.fillStyle = main; ctx.fillRect(cx - 1 * u, y + 4 * u, 2 * u, 2 * u);
                }
            }

            // ------------------------------------------------------------ the api (and the panel)
            function set(key, value) {
                if (key == 'randomHats') {
                    S.randomHats = !!value;
                } else {
                    var d = SLIDERS.filter(function (x) { return x.key == key; })[0];
                    if (!d) throw new Error('workshop: unknown setting ' + key);
                    S[key] = clamp(d, value);
                }
                save();
                changed();
            }

            function reset() {
                S = defaults();
                save();
                changed();
            }

            load();
            mod.api = {
                get settings() { return S; },
                sliders: SLIDERS,
                set: set,
                reset: reset
            };

            if (game.headless || !HD.addPanel) return;
            try {
                buildPanel();
            } catch (e) {
                if (root.console) root.console.warn('workshop: no panel: ' + e.message);
            }

            function buildPanel() {
                var doc = root.document;
                var body = HD.addPanel('Workshop');
                var hint = doc.createElement('p');
                hint.textContent = 'Sandbox: scores made here are not ranked. Move a slider, then tap or click the game to play.';
                hint.style.margin = '0 0 8px';
                body.appendChild(hint);

                var grid = doc.createElement('div');
                // minmax(0, ...) lets long labels wrap: on a phone the slider kept 17px
                grid.style.cssText = 'display:grid;grid-template-columns:minmax(0,max-content) minmax(140px,1fr) 4em;gap:6px 10px;align-items:center';
                body.appendChild(grid);

                var refresh = [];
                function blurSoon(el) { setTimeout(function () { if (el.blur) el.blur(); }, 0); }

                SLIDERS.forEach(function (d) {
                    var label = doc.createElement('label');
                    label.textContent = d.label;
                    var input = doc.createElement('input');
                    input.type = 'range';
                    input.min = d.min; input.max = d.max; input.step = d.step;
                    input.style.width = '100%';
                    input.style.height = '32px';      // a thumb-sized hit area
                    input.style.touchAction = 'pan-y';
                    var out = doc.createElement('output');
                    out.style.fontVariantNumeric = 'tabular-nums';
                    function show() {
                        input.value = S[d.key];
                        out.textContent = Number(S[d.key]).toFixed(2).replace(/0$/, '') + d.unit;
                    }
                    input.addEventListener('input', function () { set(d.key, input.value); show(); });
                    // a mouse or finger leaves the slider focused, and then the arrow keys
                    // would move the slider instead of the unicorn: give the focus back
                    input.addEventListener('pointerup', function () { blurSoon(input); });
                    input.addEventListener('touchend', function () { blurSoon(input); });
                    refresh.push(show);
                    show();
                    grid.appendChild(label); grid.appendChild(input); grid.appendChild(out);
                });

                var row = doc.createElement('div');
                row.style.cssText = 'margin-top:8px;display:flex;gap:16px;align-items:center;flex-wrap:wrap';
                var cl = doc.createElement('label');
                var cb = doc.createElement('input');
                cb.type = 'checkbox';
                cb.addEventListener('change', function () { set('randomHats', cb.checked); blurSoon(cb); });
                cl.appendChild(cb);
                cl.appendChild(doc.createTextNode(' Random hats'));
                var btn = doc.createElement('button');
                btn.type = 'button';
                btn.textContent = 'Reset';
                btn.addEventListener('click', function () {
                    reset();
                    refresh.forEach(function (f) { f(); });
                    cb.checked = S.randomHats;
                    blurSoon(btn);
                });
                function showCb() { cb.checked = S.randomHats; }
                refresh.push(showCb);
                showCb();
                row.appendChild(cl);
                row.appendChild(btn);
                body.appendChild(row);
            }
        }
    };

    root.HatDash.registerMod(mod);
})(typeof self != 'undefined' ? self : this);
