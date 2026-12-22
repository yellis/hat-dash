/*
 * Hat Dash mod: first person.
 *
 * You are riding the unicorn. The game underneath is exactly the same 2D
 * game (same seed, same inputs, same replay code, same referee): this mod
 * only reads the simulation and draws it again from the saddle, on its own
 * 600x300 canvas laid over the 2D one. It never writes to the game and never
 * calls game.rng(), so a first-person run is an ordinary classic score.
 *
 * How the 2D world becomes 3D
 *   - the game's x axis is the road: an obstacle at x is
 *       z = obstacle.xPos - (unicorn.xPos + SADDLE)
 *     game pixels in front of you. The game's y axis is height above the road.
 *   - classic 80s arcade projection: screen y = horizon + (camH - h) * F / z,
 *     the road is drawn one 2px scanline at a time, stripes scroll with the
 *     same whole pixels per tick the obstacles move.
 *   - the camera sits on the unicorn's back, so it rises and falls with every
 *     jump (tRex.yPos), dips when you duck and slams down on a speed drop.
 *     A hat stack whose top is below the horizon is lower than your eyes.
 *   - obstacles are billboards cut from the real sprite sheet, with a shadow
 *     on the road as long as the obstacle is deep.
 *   - the blue band on the road is the jump window for the next obstacle:
 *     jump while the obstacle's front edge is inside it and you clear it. It
 *     is computed by replaying the engine's own jump arithmetic and collision
 *     test on throwaway copies (nothing in the game is touched).
 *
 * Controls: V switches 3D / 2D live. The panel under the game has the same
 * switch, the side-view picture-in-picture, the jump guide and a choice of
 * hat for your unicorn. Settings are remembered.
 *
 * Borrowed (HatDash.firstPerson): another cosmetic mod can show this view for
 * a while without the player switching it on. mods/rifts.js sets
 * HatDash.firstPersonGuest = true before enabling this mod: then it starts
 * hidden, adds no panel and no V key, saves nothing, and the 2D frame keeps
 * its size (the 600x300 view is cropped to it). HatDash.firstPerson.show(true)
 * shows it, show(false) hands back to the player's own choice, showing() says
 * whether it is on screen.
 */
(function (root) {
    'use strict';

    var ID = 'first-person';

    root.HatDash.registerMod({
        id: ID,
        name: 'First person',
        description: 'Ride the unicorn: a pseudo-3D view from the saddle. Same game, same scores.',
        author: 'Hat Dash',
        gameplay: false,
        setup: function (game) {
            if (game.headless || !root.document) return;
            var mod = this;
            var doc = root.document;
            var HD = root.HatDash;
            var Runner = game.Runner;
            var I = game.internals;
            var Trex = I.Trex;

            // ------------------------------------------------------------ prefs
            var store = HD.store || { get: function (k, f) { return f; }, set: function () { } };
            var prefs = store.get('firstPerson', null) || {};
            if (prefs.on == null) prefs.on = true;
            var guest = !!HD.firstPersonGuest; // borrowed by another mod: see the header
            if (guest) prefs.on = false;
            var borrowed = false;             // HatDash.firstPerson.show(true)
            function isOn() { return !!prefs.on || borrowed; }
            if (prefs.pip == null) prefs.pip = true;
            if (prefs.guide == null) prefs.guide = true;
            if (prefs.hat == null) prefs.hat = 0;
            function savePrefs() { store.set('firstPerson', prefs); }

            var reducedMotion = !!(root.matchMedia &&
                root.matchMedia('(prefers-reduced-motion: reduce)').matches);

            // ------------------------------------------------------- constants
            var W = 600, H = 300, CX = W / 2;
            var F = 250;          // focal length, screen px
            var NEAR = 8;         // world units
            var FAR = 900;
            var SADDLE = 38;      // the camera (the saddle) is this far right of tRex.xPos
            var EYE = 6;          // eye this far below the top of the unicorn sprite
            var ROAD = 72;        // half width of the road, world units
            var RUMBLE = 7;
            var SEG = 26;         // stripe length
            var HEAD_SCALE = 3, HEAD_W = 48, HEAD_H = 62;

            var HATS = [
                { name: 'Plum top hat', crown: '#8a2456', band: '#e7a3c4', dark: '#5e1a3d' },
                { name: 'Sky top hat', crown: '#5bb5e0', band: '#ffffff', dark: '#3a86ad' },
                { name: 'Orange top hat', crown: '#f48024', band: '#8a2456', dark: '#c25e12' },
                { name: 'Sand top hat', crown: '#f3c07b', band: '#f15b3f', dark: '#c99551' },
                { name: 'No hat', none: true }
            ];

            // ---------------------------------------------------------- palette
            var DAY = {
                sky: ['#6fbfe6', '#86c9ea', '#9dd3ee', '#b4ddf1', '#cbe7f4', '#e1f0f6', '#f1f7f9'],
                snow1: '#f6f9fb', snow2: '#e3ecf2',
                road1: '#f3c07b', road2: '#e9b26a',
                rumble1: '#8a2456', rumble2: '#f7f7f7', lane: '#fff7e8',
                haze: '#f1f7f9', shadow: 'rgba(90,40,80,0.22)'
            };
            var NIGHT = {
                sky: ['#070b1c', '#0b1228', '#111b36', '#172444', '#1e2e52', '#28395f', '#33456b'],
                snow1: '#3d4a64', snow2: '#333f57',
                road1: '#6e5c49', road2: '#625140',
                rumble1: '#62203f', rumble2: '#8d95a6', lane: '#a9a08e',
                haze: '#33456b', shadow: 'rgba(0,0,0,0.3)'
            };
            function hexRgb(h) {
                var n = parseInt(h.slice(1), 16);
                return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
            }
            function mixHex(a, b, t) {
                if (a.charAt(0) != '#') return t < 0.5 ? a : b;
                var x = hexRgb(a), y = hexRgb(b);
                return 'rgb(' + Math.round(x[0] + (y[0] - x[0]) * t) + ',' +
                    Math.round(x[1] + (y[1] - x[1]) * t) + ',' +
                    Math.round(x[2] + (y[2] - x[2]) * t) + ')';
            }
            var paletteCache = {};
            function palette(n) {
                var q = Math.round(n * 16);
                if (paletteCache[q]) return paletteCache[q];
                var t = q / 16, p = {};
                Object.keys(DAY).forEach(function (k) {
                    if (Array.isArray(DAY[k])) {
                        p[k] = DAY[k].map(function (c, i) { return mixHex(c, NIGHT[k][i], t); });
                    } else {
                        p[k] = mixHex(DAY[k], NIGHT[k], t);
                    }
                });
                p.shadow = t < 0.5 ? DAY.shadow : NIGHT.shadow;
                return (paletteCache[q] = p);
            }

            // ------------------------------------------------------ pixel bits
            function makeCanvas(w, h) {
                var c = doc.createElement('canvas');
                c.width = w; c.height = h;
                return c;
            }
            function px(c, x, y, w, h, col) { c.fillStyle = col; c.fillRect(x, y, w, h); }

            // mountains: two layers, day and night, made once
            function makeRange(w, h, base, cap, rough, seedOff, capLine) {
                var c = makeCanvas(w, h), g = c.getContext('2d');
                var y = h * 0.5, heights = [];
                for (var x = 0; x < w; x += 4) {
                    var f = x / w * Math.PI * 2;
                    y = h * 0.55 - Math.sin(f * 3 + seedOff) * h * 0.18 -
                        Math.sin(f * 7 + seedOff * 2) * h * 0.12 * rough -
                        Math.sin(f * 13 + seedOff * 3) * h * 0.06 * rough;
                    heights.push(Math.max(2, Math.round(y / 2) * 2));
                }
                heights.forEach(function (top, i) {
                    px(g, i * 4, top, 4, h - top, base);
                    if (cap && top < h * capLine) px(g, i * 4, top, 4, Math.round((h * capLine - top) / 2) * 2, cap);
                });
                return c;
            }
            var ranges = null;
            function getRanges() {
                if (ranges) return ranges;
                ranges = {
                    farDay: makeRange(1024, 64, '#c3aac6', '#ffffff', 1, 0.7, 0.42),
                    farNight: makeRange(1024, 64, '#2b2645', '#59607e', 1, 0.7, 0.42),
                    nearDay: makeRange(1024, 30, '#a9d6ee', '#e9f5fb', 0.6, 2.1, 0.5),
                    nearNight: makeRange(1024, 30, '#22345a', '#34476e', 0.6, 2.1, 0.5)
                };
                return ranges;
            }

            // roadside pines and snowmen (pixel art, made once)
            var props = null;
            function getProps() {
                if (props) return props;
                var tree = makeCanvas(16, 28), g = tree.getContext('2d');
                px(g, 7, 22, 2, 6, '#7a4a2c');
                for (var i = 0; i < 4; i++) {
                    var w = 6 + i * 3, top = 2 + i * 5;
                    px(g, 8 - w / 2, top, w, 6, '#2f6f44');
                    px(g, 8 - w / 2, top, w, 2, '#ffffff');
                    px(g, 8 - w / 2 + 1, top + 4, w - 2, 2, '#245a37');
                }
                px(g, 7, 0, 2, 2, '#f3c07b');
                var snowman = makeCanvas(14, 22), s = snowman.getContext('2d');
                px(s, 2, 10, 10, 10, '#ffffff'); px(s, 1, 12, 12, 6, '#ffffff');
                px(s, 4, 4, 6, 7, '#ffffff'); px(s, 3, 5, 8, 5, '#ffffff');
                px(s, 4, 0, 6, 4, '#8a2456'); px(s, 3, 3, 8, 1, '#5e1a3d');
                px(s, 5, 6, 1, 1, '#333'); px(s, 8, 6, 1, 1, '#333');
                px(s, 6, 8, 2, 1, '#f48024');
                px(s, 4, 10, 6, 1, '#f15b3f'); px(s, 9, 11, 2, 3, '#f15b3f');
                px(s, 2, 20, 10, 2, '#dfe8ee');
                props = { tree: tree, snowman: snowman };
                return props;
            }

            // the unicorn's head and neck seen from the saddle, 48x48 art px
            var headCache = {};
            function getHead(hatIdx, frame, noHat) {
                var key = hatIdx + ':' + frame + ':' + (noHat ? 1 : 0);
                if (headCache[key]) return headCache[key];
                var c = makeCanvas(HEAD_W, HEAD_H), g = c.getContext('2d');
                var WHITE = '#eeeeee', HI = '#ffffff', SHADE = '#cfd0d8', DEEP = '#b0b1bf',
                    SAND = '#f3c07b', ORANGE = '#f48024', RED = '#f15b3f', PLUM = '#8a2456';
                var hat = HATS[hatIdx] || HATS[0];
                var y, hw;
                var CXA = HEAD_W / 2;
                // neck: rises out of the bottom, widening towards us
                for (y = 34; y < HEAD_H; y++) {
                    hw = Math.round(8 + (y - 34) * 0.7);
                    px(g, CXA - hw, y, hw * 2, 1, WHITE);
                    px(g, CXA - hw, y, 2, 1, SHADE);
                    px(g, CXA + hw - 3, y, 3, 1, DEEP);
                    px(g, CXA + 3, y, Math.max(1, Math.round(hw * 0.3)), 1, HI);
                }
                // horn: long, striped, pointing down the road (a gun sight, more or less)
                for (y = 0; y < 22; y++) {
                    var w = y < 3 ? 1 : y < 8 ? 2 : y < 15 ? 3 : 4;
                    var col = y < 2 ? RED : ((y + 1) % 4 < 2 ? ORANGE : SAND);
                    px(g, CXA - Math.ceil(w / 2), y, w, 1, col);
                    if (w > 2) px(g, CXA - Math.ceil(w / 2), y, 1, 1, (y + 1) % 4 < 2 ? '#c25e12' : '#d9a35f');
                }
                // ears: tall and pointed, seen from behind
                function ear(xc, dir) {
                    // a leaf, tip leaning outwards, seen from behind
                    for (var i = 0; i < 12; i++) {
                        var w = Math.min(6, 2 + Math.floor(i / 2));
                        var lean = Math.floor((11 - i) / 4) * dir;
                        var x = xc + lean - Math.floor(w / 2);
                        px(g, x, 13 + i, w, 1, WHITE);
                        px(g, x, 13 + i, 1, 1, SHADE);
                        px(g, x + w - 1, 13 + i, 1, 1, DEEP);
                    }
                    px(g, xc + Math.floor(11 / 4) * dir, 12, 1, 1, SHADE);
                }
                ear(CXA - 10, -1); ear(CXA + 9, 1);
                // back of the head
                for (y = 22; y < 40; y++) {
                    var dy = (y - 30.5) / 9;
                    hw = Math.round(Math.sqrt(Math.max(0, 1 - dy * dy)) * 11);
                    if (hw <= 0) continue;
                    px(g, CXA - hw, y, hw * 2, 1, WHITE);
                    px(g, CXA - hw, y, 1, 1, SHADE);
                    px(g, CXA + hw - 2, y, 2, 1, DEEP);
                }
                px(g, CXA + 2, 25, 5, 2, HI);
                // the unicorn's own little hat, in front of the horn's root
                if (!noHat && !hat.none) {
                    px(g, CXA - 5, 15, 10, 8, hat.crown);
                    px(g, CXA - 5, 15, 10, 1, hat.dark);
                    px(g, CXA - 5, 20, 10, 2, hat.band);
                    px(g, CXA - 8, 23, 16, 2, hat.crown);
                    px(g, CXA - 8, 24, 16, 1, hat.dark);
                    px(g, CXA + 2, 16, 2, 4, 'rgba(255,255,255,0.4)');
                }
                // mane: from between the ears down the top of the neck, streaming back
                var mane = [PLUM, PLUM, RED, RED, ORANGE, ORANGE, SAND, SAND];
                for (y = 25; y < HEAD_H; y++) {
                    var mc = mane[Math.floor((y + frame * 2) / 2) % mane.length];
                    var wob = ((y >> 2) + frame) % 2;
                    var mw = 4 + Math.floor((y - 25) / 5);
                    px(g, CXA - 3 - wob - Math.floor((y - 25) / 8), y, mw, 1, mc);
                    // strands blowing out to the left
                    if ((y + frame * 3) % 6 < 2 && y > 36) {
                        var len = 3 + ((y * 7 + frame * 5) % 6);
                        hw = Math.round(8 + (y - 34) * 0.7);
                        px(g, CXA - hw - len + 2, y, len, 1, mc);
                    }
                }
                return (headCache[key] = c);
            }

            function drawSun(ctx, x, y, a) {
                ctx.globalAlpha = a;
                for (var r = -12; r <= 12; r += 2) {
                    var w = Math.round(Math.sqrt(144 - r * r) / 2) * 2;
                    px(ctx, x - w, y + r, w * 2, 2, r < -4 ? '#fbe3b3' : '#f8d595');
                }
                ctx.globalAlpha = 1;
            }
            function drawMoon(ctx, x, y, a) {
                ctx.globalAlpha = a;
                for (var r = -10; r <= 10; r += 2) {
                    var w = Math.round(Math.sqrt(100 - r * r) / 2) * 2;
                    px(ctx, x - w, y + r, w * 2, 2, '#f4ecd4');
                    var cw = Math.round(Math.sqrt(Math.max(0, 64 - (r + 2) * (r + 2))) / 2) * 2;
                    if (cw) px(ctx, x - w + 6, y + r, Math.min(cw * 2, w * 2 - 6), 2, '#e3d7b5');
                }
                ctx.globalAlpha = 1;
            }

            // The 1x sheet is a downscale with soft, half-transparent edges, which
            // look like ghosts when blown up. Make a hard-edged copy once.
            var cleanSprite = null, cleanFrom = null;
            function getSprite() {
                var img = Runner.imageSprite || game.sprite;
                if (!img || !img.complete || !img.naturalWidth) return null;
                if (cleanFrom === img) return cleanSprite;
                cleanFrom = img;
                cleanSprite = img;
                try {
                    var c = makeCanvas(img.naturalWidth, img.naturalHeight), g = c.getContext('2d');
                    g.drawImage(img, 0, 0);
                    var d = g.getImageData(0, 0, c.width, c.height), a = d.data;
                    for (var k = 3; k < a.length; k += 4) a[k] = a[k] < 100 ? 0 : 255;
                    g.putImageData(d, 0, 0);
                    cleanSprite = c;
                } catch (e) { /* tainted (file://): use the soft one */ }
                return cleanSprite;
            }

            // ----------------------------------------------------------- state
            var canvas = null, ctx = null, styleEl = null, panelBits = null;
            var runner = null;
            var scroll = 0, bg = 0, gallop = 0, curv = 0;
            var nightT = 0, duckAmt = 0, landKick = 0, dropKick = 0;
            var wasJumping = false, wasCrashed = false, crashAt = -1e9, hatGone = false;
            var lastRender = 0, renderQueued = false, lastFrameTime = 0;
            var particles = [];
            var passed = typeof WeakSet == 'function' ? new WeakSet() : null;
            var clouds = [], stars = [], flakes = [];
            var guideCache = { key: null, safe: null };
            var i;
            for (i = 0; i < 8; i++) {
                clouds.push({ a: Math.random() * 1600, y: 10 + Math.random() * 60, s: 1 + Math.floor(Math.random() * 3) });
            }
            for (i = 0; i < 80; i++) {
                stars.push({ x: Math.random() * 1200, y: Math.random() * 110, b: Math.random() < 0.15 });
            }
            for (i = 0; i < 70; i++) flakes.push(newFlake(Math.random() * FAR));
            function newFlake(z) {
                return { x: (Math.random() - 0.5) * 500, h: Math.random() * 150, z: z, v: 0.2 + Math.random() * 0.5 };
            }

            function moving(r) {
                return r.activated && !r.playingIntro && !r.crashed && r.playing;
            }
            function hash(k) {
                var s = Math.sin(k * 127.1 + 311.7) * 43758.5453;
                return s - Math.floor(s);
            }

            // per tick, from the 'draw' hook: purely decorative bookkeeping
            function tickUpdate(r) {
                var t = r.tRex;
                if (moving(r)) {
                    var move = Math.floor(r.currentSpeed);
                    scroll += move;
                    curv = 0.00055 * Math.sin(scroll / 2600) * Math.min(1, scroll / 1500);
                    bg += curv * move * 900;
                    gallop += 0.22 + r.currentSpeed * 0.018;
                    for (var k = 0; k < flakes.length; k++) {
                        var f = flakes[k];
                        f.z -= move; f.h -= f.v; f.x += 0.15;
                        if (f.z < 2 || f.h < 0) flakes[k] = newFlake(FAR * (0.5 + Math.random() * 0.5));
                    }
                }
                nightT += Math.max(-1 / 72, Math.min(1 / 72, (r.inverted ? 1 : 0) - nightT));
                if (!r.crashed) stepParticles(1 / 60);
                // whoosh: obstacles fully behind the unicorn's tail
                if (passed && !r.crashed) {
                    r.horizon.obstacles.forEach(function (o) {
                        if (!passed.has(o) && o.xPos + o.width < t.xPos + 6) {
                            passed.add(o);
                            spawnWhoosh(o, r);
                        }
                    });
                }
            }

            function spawnWhoosh(o, r) {
                if (particles.length > 12) return;
                var tc = o.typeConfig;
                var groundY = r.tRex.groundYPos + r.tRex.config.HEIGHT;
                var high = groundY - (o.yPos + tc.height) > 30;
                var n = tc.type == 'PTERODACTYL' || tc.draw ? 1 : o.size;
                for (var k = 0; k < n; k++) {
                    var side = n == 1 ? (Math.random() < 0.5 ? -1 : 1) : (k < n / 2 ? -1 : 1);
                    if (n == 3 && k == 1) side = Math.random() < 0.5 ? -1 : 1;
                    particles.push({
                        o: o, piece: n > 1 ? k : -1,
                        x: CX + side * (60 + Math.random() * 40),
                        y: high ? 40 : 210,
                        vx: side * (500 + Math.random() * 300),
                        vy: high ? -300 : 120 + Math.random() * 120,
                        rot: 0, vr: side * (4 + Math.random() * 6),
                        s: 2, vs: 4, life: 0, max: 0.4
                    });
                }
            }

            // ---------------------------------------------------- jump guide
            // Replays the engine's jump and collision arithmetic on copies.
            function willClear(r, o, d, move, jump, duck) {
                var t = r.tRex, cfg = Trex.config;
                var fps = Runner.TICK_MS / ((Trex.animFrames.JUMPING && Trex.animFrames.JUMPING.msPerFrame) || Runner.TICK_MS);
                var fakeT = { xPos: t.xPos, yPos: t.groundYPos, ducking: !!duck, config: cfg };
                var fakeO = { xPos: 0, yPos: o.yPos, typeConfig: o.typeConfig, size: o.size, collisionBoxes: o.collisionBoxes, width: o.width };
                var x = t.xPos + d, y = t.groundYPos, inAir = jump, reached = false;
                var v = cfg.INIITAL_JUMP_VELOCITY - r.currentSpeed / 10;
                for (var k = 0; k < 600; k++) {
                    if (inAir) {
                        y += Math.round(v * fps);
                        v += cfg.GRAVITY * fps;
                        if (y < t.minJumpHeight) reached = true;
                        if (y < cfg.MAX_JUMP_HEIGHT && reached && v < cfg.DROP_VELOCITY) v = cfg.DROP_VELOCITY;
                        if (y > t.groundYPos) { y = t.groundYPos; inAir = false; }
                    }
                    x -= move;
                    if (x + o.width < t.xPos - 4) return true;
                    fakeT.yPos = y; fakeO.xPos = x;
                    if (I.checkForCollision(fakeO, fakeT)) return false;
                }
                return true;
            }
            function obstacleMove(o, speed) {
                return Math.floor((speed + (o.speedOffset || 0)) * (60 / 1000) * Runner.TICK_MS);
            }
            function guideFor(r) {
                var t = r.tRex;
                var o = null;
                var obs = r.horizon.obstacles;
                for (var k = 0; k < obs.length; k++) {
                    if (obs[k].xPos + obs[k].width >= t.xPos) { o = obs[k]; break; }
                }
                if (!o) return null;
                var move = obstacleMove(o, r.currentSpeed);
                if (move <= 0) return null;
                var c = guideCache;
                if (c.o !== o || c.move !== move || c.g !== Trex.config.GRAVITY) {
                    // new obstacle or new speed: recompute (a few ms, a few times a run)
                    var dNow = o.xPos - t.xPos;
                    c.o = o; c.move = move; c.g = Trex.config.GRAVITY;
                    c.needed = !willClear(r, o, dNow, move, false, false);
                    c.duck = c.needed && willClear(r, o, dNow, move, false, true);
                    c.safe = [];
                    if (c.needed) {
                        for (var d = 0; d <= 560; d += 2) c.safe.push(willClear(r, o, d, move, true, false));
                    }
                }
                if (!c.needed) return null;
                var dCur = o.xPos - t.xPos;
                // the run of safe press distances nearest below (or around) where it is now
                var best = null, start = -1;
                for (var j = 0; j <= c.safe.length; j++) {
                    var ok = j < c.safe.length && c.safe[j];
                    if (ok && start < 0) start = j;
                    if (!ok && start >= 0) {
                        var lo = start * 2, hi = (j - 1) * 2;
                        if (lo <= dCur) best = { lo: lo, hi: hi };
                        start = -1;
                    }
                }
                return { o: o, lo: best ? best.lo : null, hi: best ? best.hi : null, d: dCur, duck: c.duck };
            }

            // ------------------------------------------------------- render
            function render() {
                lastRender = now();
                var r = runner;
                if (!isOn() || !ctx || !r || !r.tRex || !r.horizon) return;
                var t = r.tRex;
                var sprite = getSprite();
                var tm = now();
                var dt = Math.min(0.05, Math.max(0, (tm - (lastFrameTime || tm)) / 1000));
                lastFrameTime = tm;

                // transitions
                if (r.crashed && !wasCrashed) {
                    crashAt = tm;
                    if (!hatGone && !(HATS[prefs.hat] || {}).none) {
                        hatGone = true;
                        particles.push({ hat: true, x: CX, y: 200, vx: (Math.random() - 0.5) * 200, vy: -520,
                            rot: 0, vr: 8, s: HEAD_SCALE, vs: 0.6, life: 0, max: 1.2, grav: 900 });
                    }
                }
                if (!r.crashed) hatGone = false;
                wasCrashed = r.crashed;
                if (wasJumping && !t.jumping && !r.crashed) landKick = t.speedDrop || dropKick > 0.5 ? 10 : 5;
                wasJumping = t.jumping;
                if (!r.playing || r.crashed) {
                    // the game is not ticking: animate on the wall clock
                    nightT += Math.max(-dt / 1.2, Math.min(dt / 1.2, (r.inverted ? 1 : 0) - nightT));
                    stepParticles(dt);
                }
                duckAmt += ((t.ducking && !t.jumping ? 1 : 0) - duckAmt) * Math.min(1, dt * 14);
                dropKick += ((t.speedDrop && t.jumping ? 1 : 0) - dropKick) * Math.min(1, dt * 16);
                landKick = Math.max(0, landKick - dt * 40);

                var P = palette(nightT);
                var groundY = t.groundYPos + t.config.HEIGHT;
                var camX = t.xPos + SADDLE;
                var run = moving(r);
                var bob = run && !t.jumping ? Math.sin(gallop) : 0;
                var camH = groundY - (t.yPos + EYE) - duckAmt * 16 + bob * 1.2 - landKick * 0.4;
                camH = Math.max(6, camH);
                var horizonY = Math.round(116 + (camH - 40) * 0.32 + dropKick * 14 + landKick * 0.6);

                ctx.save();
                ctx.imageSmoothingEnabled = false;
                var since = (tm - crashAt) / 1000;
                if (r.crashed && since < 0.45 && !reducedMotion) {
                    var amp = 7 * (1 - since / 0.45);
                    ctx.translate(Math.round((Math.random() - 0.5) * 2 * amp), Math.round((Math.random() - 0.5) * 2 * amp));
                }

                // sky
                var bands = P.sky.length, bh = Math.ceil((horizonY + 2) / bands);
                for (var b = 0; b < bands; b++) px(ctx, -10, b * bh - 10, W + 20, bh + 10, P.sky[b]);
                // stars, moon, sun
                if (nightT > 0.02) {
                    ctx.globalAlpha = nightT;
                    for (var s = 0; s < stars.length; s++) {
                        var st = stars[s];
                        var sx = ((st.x - bg * 0.05) % 1200 + 1200) % 1200 - 300;
                        if (sx < 0 || sx > W || st.y > horizonY - 30) continue;
                        if (st.b && sprite) {
                            ctx.drawImage(sprite, 106, 18 + 9 * (s % 3), 9, 9, Math.round(sx), Math.round(st.y), 9, 9);
                        } else if (Math.random() > 0.02) {
                            px(ctx, Math.round(sx), Math.round(st.y), s % 4 ? 1 : 2, s % 4 ? 1 : 2, '#ffffff');
                        }
                    }
                    ctx.globalAlpha = 1;
                    drawMoon(ctx, Math.round(470 - (bg * 0.08) % 600), 42, nightT);
                }
                if (nightT < 0.98) drawSun(ctx, Math.round(470 - (bg * 0.08) % 600), 44, 1 - nightT);
                // clouds
                var cl = I.Cloud && I.Cloud.config, cw = (cl && cl.WIDTH) || 46, chh = (cl && cl.HEIGHT) || 14;
                if (sprite) {
                    ctx.globalAlpha = 1 - nightT * 0.7;
                    for (var c = 0; c < clouds.length; c++) {
                        var cd = clouds[c];
                        var cx2 = ((cd.a - bg * 0.12 * cd.s - scroll * 0.02 * cd.s) % 1600 + 1600) % 1600 - 300;
                        var cy = Math.round(cd.y + (horizonY - 116) * 0.5);
                        if (cx2 < -cw * cd.s || cx2 > W || cy > horizonY - chh * cd.s) continue;
                        ctx.drawImage(sprite, r.spriteDef.CLOUD.x, r.spriteDef.CLOUD.y, cw, chh,
                            Math.round(cx2), cy, cw * cd.s, chh * cd.s);
                    }
                    ctx.globalAlpha = 1;
                }
                // mountains and hills
                var rg = getRanges();
                drawRange(rg.farDay, rg.farNight, bg * 0.15, horizonY - 62);
                drawRange(rg.nearDay, rg.nearNight, bg * 0.35, horizonY - 28);

                // the road, one 2px scanline at a time
                var y0 = Math.floor(horizonY) + 1;
                for (var y = y0; y < H + 12; y += 2) {
                    var dy = y + 1 - horizonY;
                    var z = camH * F / dy;
                    var sc = dy / camH;
                    var rcx = CX + curv * z * F;
                    var phase = Math.floor((z + scroll) / SEG);
                    var band = phase & 1;
                    px(ctx, 0, y, W, 2, band ? P.snow1 : P.snow2);
                    var rw = ROAD * sc, rb = RUMBLE * sc;
                    px(ctx, Math.round(rcx - rw - rb), y, Math.round(2 * (rw + rb)), 2, band ? P.rumble1 : P.rumble2);
                    px(ctx, Math.round(rcx - rw), y, Math.round(2 * rw), 2, band ? P.road1 : P.road2);
                    if ((phase & 3) == 0) {
                        var lw = Math.max(1, Math.round(2.5 * sc));
                        px(ctx, Math.round(rcx - ROAD * 0.5 * sc - lw / 2), y, lw, 2, P.lane);
                        px(ctx, Math.round(rcx + ROAD * 0.5 * sc - lw / 2), y, lw, 2, P.lane);
                    }
                }
                // haze at the horizon hides the far-away stripe shimmer
                var haze = ctx.createLinearGradient(0, horizonY - 4, 0, horizonY + 26);
                haze.addColorStop(0, P.haze);
                haze.addColorStop(1, nightT > 0.5 ? 'rgba(51,69,107,0)' : 'rgba(241,247,249,0)');
                ctx.fillStyle = haze;
                ctx.fillRect(0, horizonY - 4, W, 30);

                function groundAt(z) { return horizonY + camH * F / z; }
                function roadX(z, X) { return CX + curv * z * F + X * F / z; }
                function groundQuad(z1, z2, x1, x2, col) {
                    z1 = Math.max(NEAR, z1); z2 = Math.max(NEAR, z2);
                    if (z2 <= z1) return;
                    var ya = groundAt(z2), yb = groundAt(z1);
                    ctx.fillStyle = col;
                    ctx.beginPath();
                    ctx.moveTo(roadX(z2, x1), ya); ctx.lineTo(roadX(z2, x2), ya);
                    ctx.lineTo(roadX(z1, x2), yb); ctx.lineTo(roadX(z1, x1), yb);
                    ctx.closePath(); ctx.fill();
                }

                // the jump window
                var guide = null;
                if (prefs.guide && r.activated && !r.crashed && r.runningTime > r.config.CLEAR_TIME - 600) {
                    guide = guideFor(r);
                    if (guide && guide.lo != null && !t.jumping && guide.d >= guide.lo - 4) {
                        var zLo = guide.lo - SADDLE, zHi = guide.hi - SADDLE;
                        var inside = guide.d >= guide.lo && guide.d <= guide.hi;
                        // the band lights up while a jump would clear the obstacle
                        groundQuad(zLo, zHi, -ROAD - RUMBLE, ROAD + RUMBLE, inside ? 'rgba(120,205,245,0.6)' : 'rgba(91,181,224,0.2)');
                        groundQuad(zHi - 3, zHi, -ROAD - RUMBLE, ROAD + RUMBLE, inside ? '#ffffff' : 'rgba(58,134,173,0.9)');
                        groundQuad(zLo, zLo + 2, -ROAD, ROAD, 'rgba(58,134,173,0.5)');
                        if (inside) {
                            // chevrons at the road edges, outside the unicorn's head
                            var zm = Math.max(NEAR + 4, (zLo + zHi) / 2);
                            for (var sd = -1; sd <= 1; sd += 2) {
                                var ex = roadX(zm, sd * (ROAD + RUMBLE + 6)), ey = groundAt(zm);
                                ex = Math.round(ex); ey = Math.round(ey - 40);
                                for (var cv = 0; cv < 6; cv++) {
                                    px(ctx, ex - 2 - cv * 2 - 1, ey + cv * 3 - 1, 6 + cv * 4, 5, '#3a86ad');
                                }
                                for (cv = 0; cv < 6; cv++) {
                                    px(ctx, ex - 2 - cv * 2, ey + cv * 3, 4 + cv * 4, 3, '#ffffff');
                                }
                                px(ctx, ex - 5, ey + 18, 10, 14, '#3a86ad');
                                px(ctx, ex - 4, ey + 18, 8, 13, '#ffffff');
                            }
                        }
                    }
                }

                // things on and beside the road, far to near
                var items = [];
                r.horizon.obstacles.forEach(function (o) {
                    var zN = o.xPos - camX, zF = zN + o.width;
                    if (zF < NEAR || zN > FAR) return;
                    items.push({ z: Math.max(NEAR, zN), zF: zF, o: o });
                });
                var pr = getProps(), SP = 70;
                for (var k = Math.ceil((scroll + NEAR + 10) / SP); k * SP - scroll < FAR; k++) {
                    var zt = k * SP - scroll, hk = hash(k);
                    var side = hk < 0.5 ? -1 : 1;
                    var kind = hash(k + 0.5) < 0.12 ? 'snowman' : 'tree';
                    items.push({ z: zt, prop: kind, X: side * (ROAD + 26 + hash(k + 0.25) * 70) });
                    if (hash(k + 0.75) < 0.5) items.push({ z: zt + 20, prop: 'tree', X: -side * (ROAD + 40 + hk * 90) });
                }
                items.sort(function (a, b) { return b.z - a.z; });
                // shadows first
                items.forEach(function (it) {
                    if (!it.o) return;
                    var o = it.o, hw2 = o.width / 2;
                    var up = groundY - (o.yPos + o.typeConfig.height);
                    if (up > 6) {
                        // something flying: a smaller, fainter shadow
                        ctx.globalAlpha = 0.5;
                        groundQuad(it.z + o.width * 0.25, it.zF - o.width * 0.25, -hw2 * 0.6, hw2 * 0.6, P.shadow);
                        ctx.globalAlpha = 1;
                    } else {
                        groundQuad(it.z, it.zF, -hw2 - 1, hw2 + 1, P.shadow);
                    }
                });
                for (var n = 0; n < items.length; n++) {
                    var it = items[n], scz = F / it.z;
                    if (it.prop) {
                        var img = pr[it.prop], wh = it.prop == 'tree' ? [34, 60] : [22, 34];
                        var gx = roadX(it.z, it.X), gy = groundAt(it.z);
                        var dw = Math.round(wh[0] * scz), dh = Math.round(wh[1] * scz);
                        if (gx + dw < 0 || gx - dw > W || dh < 2) continue;
                        ctx.drawImage(img, Math.round(gx - dw / 2), Math.round(gy - dh), dw, dh);
                        continue;
                    }
                    drawObstacle(it.o, it.z, scz, groundY, camH, horizonY, sprite, r, roadX);
                }

                // falling snow, rushing past
                ctx.fillStyle = nightT > 0.5 ? 'rgba(230,236,255,0.8)' : 'rgba(255,255,255,0.95)';
                for (var f = 0; f < flakes.length; f++) {
                    var fl = flakes[f];
                    if (fl.z < NEAR) continue;
                    var fs = F / fl.z;
                    var fx = CX + curv * fl.z * F + fl.x * fs, fy = horizonY + (camH - fl.h) * fs;
                    var sz = Math.max(1, Math.round(fs * 1.6));
                    var streak = run ? Math.min(14, Math.round(r.currentSpeed * fs * 0.25)) : 0;
                    if (fx < -20 || fx > W + 20 || fy < -20 || fy > H) continue;
                    ctx.fillRect(Math.round(fx), Math.round(fy), sz, sz + streak);
                }

                // speed lines from the vanishing point
                if (run && r.currentSpeed > 9.5 && !reducedMotion) {
                    var amt = Math.min(1, (r.currentSpeed - 9.5) / 8);
                    ctx.strokeStyle = nightT > 0.5 ? 'rgba(200,210,255,' + (0.35 * amt) + ')' : 'rgba(255,255,255,' + (0.6 * amt) + ')';
                    ctx.lineWidth = 2;
                    ctx.beginPath();
                    for (var l = 0; l < Math.round(6 + amt * 14); l++) {
                        var ang = Math.random() * Math.PI * 2, r1 = 160 + Math.random() * 120, len = 40 + Math.random() * 80 * amt;
                        var ca = Math.cos(ang), sa = Math.sin(ang) * 0.6;
                        ctx.moveTo(CX + ca * r1, horizonY + sa * r1);
                        ctx.lineTo(CX + ca * (r1 + len), horizonY + sa * (r1 + len));
                    }
                    ctx.stroke();
                }

                // whoosh: hats you cleared, flying past
                drawParticles(dt, sprite, r);

                // the unicorn's head
                var hf = run ? (Math.floor(gallop / Math.PI) & 1) : 0;
                var head = getHead(prefs.hat, hf, hatGone);
                var hs = HEAD_SCALE, hwid = HEAD_W * hs, hhei = HEAD_H * hs;
                var tilt = 0, hy = H - 120;
                if (t.jumping) tilt = Math.max(-0.07, Math.min(0.07, t.jumpVelocity * 0.008));
                hy += Math.round(bob * 4) + Math.round(duckAmt * 26) + Math.round(dropKick * 18) + Math.round(landKick * 1.5);
                if (t.jumping) hy -= Math.round(-t.jumpVelocity * 0.8);
                if (r.crashed && since < 0.6) hy += Math.round(Math.sin(since * 30) * 6 * (1 - since / 0.6));
                ctx.save();
                ctx.translate(CX, H + 10);
                ctx.rotate(tilt);
                ctx.drawImage(head, -hwid / 2, hy - H - 10, hwid, hhei);
                ctx.restore();

                // duck hint
                if (guide && guide.duck && !t.ducking && guide.d < 360 && guide.d > 20) {
                    ctx.font = 'bold ' + (canvas.clientWidth > 0 && canvas.clientWidth < 500 ? 22 : 13) + 'px Consolas, Menlo, monospace';
                    ctx.textAlign = 'center';
                    ctx.fillStyle = 'rgba(138,36,86,0.9)';
                    ctx.fillText('▼ duck', CX, horizonY + 46);
                }

                // HUD
                drawHud(r, sprite, nightT);
                if (prefs.pip) drawPip(r);

                // crash
                if (r.crashed) {
                    if (since < 0.35) {
                        ctx.fillStyle = 'rgba(241,40,40,' + (0.55 * (1 - since / 0.35)) + ')';
                        ctx.fillRect(-10, -10, W + 20, H + 20);
                    }
                    ctx.fillStyle = 'rgba(138,36,86,0.12)';
                    ctx.fillRect(-10, -10, W + 20, H + 20);
                    if (sprite && since > 0.12) {
                        var ts = r.spriteDef.TEXT_SPRITE, rs = r.spriteDef.RESTART;
                        ctx.fillStyle = 'rgba(255,255,255,0.85)';
                        ctx.fillRect(CX - 200, 66, 400, 96);
                        ctx.drawImage(sprite, ts.x, ts.y + 13, 191, 13, CX - 191, 80, 382, 26);
                        ctx.drawImage(sprite, rs.x, rs.y, 36, 32, CX - 18, 118, 36, 32);
                    }
                }
                ctx.restore();
            }

            function drawRange(day, night, off, y) {
                var w = day.width;
                var x = -(((off % w) + w) % w);
                y = Math.round(y);
                for (var pass = 0; pass < 2; pass++) {
                    var img = pass ? night : day;
                    var a = pass ? nightT : 1 - nightT;
                    if (a < 0.01) continue;
                    ctx.globalAlpha = a;
                    ctx.drawImage(img, Math.round(x), y);
                    if (x + w < W) ctx.drawImage(img, Math.round(x + w), y);
                }
                ctx.globalAlpha = 1;
            }

            var customCanvas = null;
            function obstacleImage(o) {
                // a mod-made obstacle type that draws itself: let it draw on a scratch canvas
                var w = Math.max(1, Math.ceil(o.width)), h = Math.max(1, Math.ceil(o.typeConfig.height));
                if (!customCanvas) customCanvas = makeCanvas(w, h);
                if (customCanvas.width < w) customCanvas.width = w;
                if (customCanvas.height < h) customCanvas.height = h;
                var g = customCanvas.getContext('2d');
                g.clearRect(0, 0, customCanvas.width, customCanvas.height);
                var proxy = Object.create(o);
                proxy.xPos = 0; proxy.yPos = 0; proxy.canvasCtx = g;
                try { o.typeConfig.draw(g, proxy); } catch (e) { px(g, 0, 0, w, h, '#f48024'); }
                return { img: customCanvas, sx: 0, sy: 0, sw: w, sh: h };
            }
            function obstacleSource(o, piece) {
                var tc = o.typeConfig;
                if (tc.draw) return obstacleImage(o);
                var sw = tc.width, sh = tc.height;
                var sx = (sw * o.size) * (0.5 * (o.size - 1)) + o.spritePos.x;
                if (o.currentFrame > 0) sx += sw * o.currentFrame;
                if (piece != null && piece >= 0) return { img: null, sx: sx + sw * piece, sy: o.spritePos.y, sw: sw, sh: sh };
                return { img: null, sx: sx, sy: o.spritePos.y, sw: sw * o.size, sh: sh };
            }

            function drawObstacle(o, z, scz, groundY, camH, horizonY, sprite, r, roadX) {
                var tc = o.typeConfig;
                var h0 = groundY - (o.yPos + tc.height), h1 = groundY - o.yPos;
                var yTop = horizonY + (camH - h1) * scz, yBot = horizonY + (camH - h0) * scz;
                var x0 = roadX(z, -o.width / 2), x1 = roadX(z, o.width / 2);
                if (x1 < 0 || x0 > W || yBot < 0 || yTop > H) return;
                var src = obstacleSource(o);
                var img = src.img || sprite;
                if (!img) return;
                if (tc.type == 'PTERODACTYL' && h0 > 4) {
                    // a string down to its shadow, so you can read its height
                    ctx.fillStyle = 'rgba(0,0,0,0.15)';
                    var gy = horizonY + camH * scz;
                    ctx.fillRect(Math.round((x0 + x1) / 2), Math.round(yBot), Math.max(1, Math.round(scz * 0.6)), Math.max(0, Math.round(gy - yBot)));
                }
                ctx.drawImage(img, src.sx, src.sy, src.sw, src.sh,
                    Math.round(x0), Math.round(yTop), Math.max(1, Math.round(x1 - x0)), Math.max(1, Math.round(yBot - yTop)));
            }

            function stepParticles(dt) {
                for (var k = particles.length - 1; k >= 0; k--) {
                    var p = particles[k];
                    p.life += dt;
                    if (p.life > p.max) { particles.splice(k, 1); continue; }
                    p.x += p.vx * dt; p.y += p.vy * dt; p.rot += p.vr * dt; p.s += p.vs * dt;
                    if (p.grav) p.vy += p.grav * dt;
                }
            }
            function drawParticles(dt, sprite, r) {
                for (var k = particles.length - 1; k >= 0; k--) {
                    var p = particles[k];
                    var a = 1 - p.life / p.max;
                    ctx.save();
                    ctx.globalAlpha = Math.max(0, a);
                    ctx.translate(p.x, p.y);
                    ctx.rotate(p.rot);
                    if (p.hat) {
                        var hat = HATS[prefs.hat] || HATS[0];
                        var s = p.s;
                        px(ctx, -5 * s, -9 * s, 10 * s, 7 * s, hat.crown);
                        px(ctx, -5 * s, -4 * s, 10 * s, 2 * s, hat.band);
                        px(ctx, -8 * s, -2 * s, 16 * s, 2 * s, hat.crown);
                    } else if (sprite) {
                        var src = obstacleSource(p.o, p.piece);
                        var img = src.img || sprite;
                        var w = src.sw * p.s, h = src.sh * p.s;
                        ctx.drawImage(img, src.sx, src.sy, src.sw, src.sh, -w / 2, -h / 2, w, h);
                        // whoosh streaks
                        ctx.globalAlpha = Math.max(0, a * 0.5);
                        ctx.rotate(-p.rot);
                        ctx.fillStyle = '#ffffff';
                        var dir = p.vx > 0 ? -1 : 1;
                        for (var q = 0; q < 3; q++) ctx.fillRect(dir > 0 ? w / 2 : -w / 2 - 50, -h / 3 + q * h / 3, 50, 3);
                    }
                    ctx.restore();
                }
            }

            function drawDigits(sprite, r, str, x, y, scale) {
                var ts = r.spriteDef.TEXT_SPRITE;
                for (var k = 0; k < str.length; k++) {
                    var ch = str.charAt(k), sx;
                    if (ch == 'H') sx = 100; else if (ch == 'I') sx = 110; else if (ch == ' ') continue;
                    else sx = +ch * 10;
                    ctx.drawImage(sprite, ts.x + sx, ts.y, 10, 13, x + k * 11 * scale, y, 10 * scale, 13 * scale);
                }
            }
            function pad(n) { var s = String(n); while (s.length < 5) s = '0' + s; return s; }
            function drawHud(r, sprite, n) {
                if (!sprite || !r.distanceMeter) return;
                var dm = r.distanceMeter;
                var score = dm.getActualDistance(Math.ceil(r.distanceRan));
                var hi = r.highestScore ? dm.getActualDistance(r.highestScore) : 0;
                var w = 5 * 11 * 2 + 10;
                var x = W - w - 8, y = 8;
                ctx.fillStyle = 'rgba(255,255,255,' + (0.7 - n * 0.15) + ')';
                ctx.fillRect(x - 4, y - 4, w + 4, hi ? 50 : 34);
                drawDigits(sprite, r, pad(score), x + 2, y, 2);
                if (hi) drawDigits(sprite, r, 'HI ' + pad(hi), x + w - 8 * 11 - 4, y + 30, 1);
            }
            var pipFilterOk = null;
            function drawPip(r) {
                var src = r.canvas;
                if (!src || !src.width) return;
                // on a phone the 600px world is ~330px wide: a bigger inset
                var narrow = canvas.clientWidth > 0 && canvas.clientWidth < 500;
                var pw = narrow ? 260 : 168, ph = narrow ? 65 : 42, x = 8, y = 8;
                ctx.fillStyle = '#8a2456';
                ctx.fillRect(x - 2, y - 2, pw + 4, ph + 4);
                ctx.fillStyle = r.inverted ? '#202124' : '#f7f7f7';
                ctx.fillRect(x, y, pw, ph);
                ctx.save();
                ctx.imageSmoothingEnabled = true;
                if (r.inverted) {
                    if (pipFilterOk == null) pipFilterOk = 'filter' in ctx;
                    if (pipFilterOk) ctx.filter = 'invert(1) hue-rotate(180deg)';
                }
                ctx.drawImage(src, 0, 0, src.width, src.height, x, y, pw, ph);
                ctx.restore();
            }

            // ---------------------------------------------------------- loop
            function now() { return root.performance && performance.now ? performance.now() : Date.now(); }
            function requestRender() {
                if (renderQueued) return;
                renderQueued = true;
                // after the whole animation frame of game ticks, before paint
                Promise.resolve().then(function () { renderQueued = false; render(); });
            }
            function animating() {
                var tm = now();
                return particles.length > 0 || tm - crashAt < 900 ||
                    Math.abs((runner && runner.inverted ? 1 : 0) - nightT) > 0.001 ||
                    duckAmt > 0.01 && duckAmt < 0.99 || landKick > 0;
            }
            function loop() {
                root.requestAnimationFrame(loop);
                if (!isOn() || !runner) return;
                if (now() - lastRender > 12 && animating()) render();
            }

            game.on('draw', function (c2d, r) {
                if (!isOn() || !canvas) return;
                runner = r;
                tickUpdate(r);
                requestRender();
            });
            game.on('beginRun', function () {
                particles.length = 0;
                hatGone = false;
                guideCache = { key: null, safe: null };
            });

            // ------------------------------------------------------ the page
            var GUEST_CROP = 0.62; // borrowed: which part of the 600x300 view shows in the 600x150 frame (0 top, 1 bottom)
            var CSS =
                'body.hd-fp-on .runner-container{height:300px;-webkit-animation:none!important;animation:none!important}' +
                'body.hd-fp-on .runner-canvas{visibility:hidden}' +
                '.hd-fp-canvas{display:none;position:absolute;left:0;top:0;width:100%;height:100%;' +
                'image-rendering:pixelated;image-rendering:crisp-edges;pointer-events:none;border-radius:4px}' +
                'body.hd-fp-on .hd-fp-canvas{display:block}' +
                '@media (max-width:632px){body.hd-fp-on .runner-container{height:calc((100vw - 32px) / 2)}}' +
                // a phone on its side: 300px is taller than the screen
                '@media (orientation:landscape) and (max-height:500px){body.hd-fp-on .runner-container{' +
                // (72px: the score row and message above it; start() scrolls #hd to the top)
                'height:min(300px,calc(100vh - 72px));height:min(300px,calc(100dvh - 72px));' +
                'width:min(600px,calc((100vh - 72px) * 2));width:min(600px,calc((100dvh - 72px) * 2));margin:0 auto}}' +
                // borrowed: the frame keeps its size and the view is cropped to it
                'body.hd-fp-guest .runner-canvas{visibility:hidden}' +
                'body.hd-fp-guest .hd-fp-canvas{display:block;object-fit:cover;object-position:50% ' + GUEST_CROP * 100 + '%}' +
                '.hd-fp-panel{display:flex;flex-wrap:wrap;gap:8px;align-items:center}' +
                '.hd-fp-panel .hd-fp-hint{flex-basis:100%;font-size:13px;color:var(--muted,#6a737c)}';

            function apply() {
                doc.body.classList.toggle('hd-fp-on', !!prefs.on);
                doc.body.classList.toggle('hd-fp-guest', borrowed && !prefs.on);
                if (panelBits) {
                    panelBits.view.textContent = prefs.on ? 'View: first person (V)' : 'View: side (V)';
                    panelBits.pip.textContent = 'Side view inset: ' + (prefs.pip ? 'on' : 'off');
                    panelBits.guide.textContent = 'Jump guide: ' + (prefs.guide ? 'on' : 'off');
                    panelBits.hat.textContent = 'Unicorn\'s hat: ' + (HATS[prefs.hat] || HATS[0]).name;
                    panelBits.pip.disabled = panelBits.guide.disabled = panelBits.hat.disabled = !prefs.on;
                }
                if (isOn()) render();
            }
            function toggleView() {
                prefs.on = !prefs.on; savePrefs(); apply();
            }

            function button(parent, onclick) {
                var b = doc.createElement('button');
                b.type = 'button';
                b.onclick = function () { onclick(); b.blur(); };
                parent.appendChild(b);
                return b;
            }

            function attach(r) {
                runner = r;
                if (!styleEl) {
                    // a constructed stylesheet: the page's CSP allows no <style> elements
                    if (Runner.addStyles) styleEl = Runner.addStyles(CSS);
                    else {
                        styleEl = doc.createElement('style'); // reviewed: fallback for browsers without constructed stylesheets
                        styleEl.textContent = CSS;
                        doc.head.appendChild(styleEl);
                    }
                }
                canvas = doc.createElement('canvas');
                canvas.className = 'hd-fp-canvas';
                canvas.width = W; canvas.height = H;
                canvas.setAttribute('aria-hidden', 'true');
                ctx = canvas.getContext('2d');
                r.containerEl.appendChild(canvas);

                if (!guest && HD.addPanel && doc.getElementById('mod-panels')) {
                    var body = HD.addPanel('First person');
                    body.className = 'hd-fp-panel';
                    panelBits = {
                        view: button(body, toggleView),
                        pip: button(body, function () { prefs.pip = !prefs.pip; savePrefs(); apply(); }),
                        guide: button(body, function () { prefs.guide = !prefs.guide; savePrefs(); apply(); }),
                        hat: button(body, function () { prefs.hat = (prefs.hat + 1) % HATS.length; savePrefs(); apply(); })
                    };
                    var hint = doc.createElement('div');
                    hint.className = 'hd-fp-hint';
                    hint.textContent = 'Cosmetic: the game underneath is the classic one, so scores count as classic. ' +
                        'Jump guide: jump while the blue band on the road is lit. V switches views.';
                    body.appendChild(hint);
                }
                if (!guest) doc.addEventListener('keydown', function (e) {
                    if (e.keyCode != 86 || e.ctrlKey || e.metaKey || e.altKey || e.repeat) return; // V
                    if (e.target && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
                    toggleView();
                });
                apply();
                root.requestAnimationFrame(loop);
            }

            // the runner is built after the sprite sheet loads: wait for it
            (function waitForRunner() {
                var r = Runner.instance_;
                if (r && r.containerEl && r.tRex && doc.body) attach(r);
                else setTimeout(waitForRunner, 50);
            })();

            HD.firstPerson = {
                guest: guest,
                crop: GUEST_CROP,
                show: function (on) {
                    borrowed = !!on;
                    if (canvas) apply();
                },
                showing: function () { return !!canvas && isOn(); },
                ready: function () { return !!canvas; }
            };

            // for tests and curious people: draw now
            mod.render = function () { if (Runner.instance_) runner = Runner.instance_; render(); };
            mod.debugGuide = function () { return runner && guideFor(runner); };
        }
    });
})(typeof self != 'undefined' ? self : this);
