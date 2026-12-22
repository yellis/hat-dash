/*
 * Hat Dash mod: secret doors.
 *
 * Every so often a door scrolls past with the scenery, standing in a clear
 * stretch between two stacks of hats. Run past it, or duck into it (on a
 * touch screen: tap the button that appears). Behind each door
 * there is a short mini-game in which the unicorn shoots, heads or dodges
 * hats. Win or lose, you come back to the run where you left it, after a
 * 3-2-1 countdown.
 *
 * Why this cannot change a score
 *   - It is cosmetic (gameplay: false). The door is drawn after the frame,
 *     behind everything already on the canvas, and never collides.
 *   - Entering calls runner.stop(): ticks simply stop. The replay is
 *     "seed + inputs per tick", so a pause of any length is invisible to the
 *     referee. runner.play() continues from the same tick.
 *   - Ducking into the door is an ordinary input ('D'), logged like any other.
 *     The key-up happens while a mini-game is open, so the engine never sees
 *     it; on the way back we send the matching 'd' ourselves if the key is no
 *     longer held, so the unicorn is not left ducking.
 *   - Door timing, door choice and everything inside the mini-games use
 *     Math.random. Never game.rng(): that would take numbers from the course.
 *   - Mini-game scores and "bonus stars" live in HatDash.store under
 *     'secret-doors' and are never added to the run's score.
 *
 * While a mini-game is open, keys are caught on window in the capture phase
 * (before the engine's document listeners) and pointer events are stopped on
 * the overlay canvas (before the runner container's listeners), so nothing
 * can resume or restart the frozen run underneath.
 *
 * Debugging from the console:
 *   HatDash.secretDoors.open('squall')   // or 'snarl', 'rally', 'tower'
 *   HatDash.secretDoors.manual(true)     // stop the clock, then
 *   HatDash.secretDoors.step(60)         // advance one second and draw
 *   HatDash.secretDoors.key(32, true)    // press / release a key
 *   HatDash.secretDoors.spawnDoor('snarl')
 */
(function (root) {
    'use strict';

    var HatDash = root.HatDash;
    var STORE_KEY = 'secret-doors';

    var GW = 300, GH = 150;          // mini-game world, in game pixels (shown at 2x)
    var RUN_W = 600, RUN_H = 150;    // the runner canvas
    var STEP = 1 / 60;
    var DOOR_W = 22, DOOR_Y = 106;   // doors stand on the ground (y 140)
    var DOOR_ALPHA = 0.62;           // drawn see-through in a run

    // ------------------------------------------------------------- palette
    var COL = {
        orange: '#f48024', plum: '#8a2456', sky: '#5bb5e0', sand: '#f3c07b',
        coral: '#f15b3f', gold: '#ffd34d', white: '#ffffff', ink: '#1d1330',
        deep: '#4a1230', lilac: '#c9b8e8', cream: '#fff3dc', brown: '#8d5a3b',
        lplum: '#b23a72', dsky: '#2f86b5', dsand: '#c98a4b', dcoral: '#a8321f',
        mint: '#7fd8a8'
    };
    var PCH = {
        O: COL.orange, P: COL.plum, S: COL.sky, N: COL.sand, C: COL.coral, G: COL.gold,
        W: COL.white, K: COL.ink, D: COL.deep, L: COL.lilac, R: COL.cream, B: COL.brown,
        p: COL.lplum, s: COL.dsky, b: COL.dsand, c: COL.dcoral, M: COL.mint
    };

    // All 12x8 unless noted. '.' is transparent.
    var BITMAPS = {
        tophat: [
            '...PPPPPP...',
            '...PpPPPP...',
            '...PpPPPP...',
            '...PPPPPP...',
            '...OOOOOO...',
            '...PPPPPP...',
            'PPPPPPPPPPPP',
            '.DDDDDDDDDD.'],
        tophatHurt: [
            '...PPPP.....',
            '...PpPPPP...',
            '...PpP.PP...',
            '...PPPPPP...',
            '...WWWWWW...',
            '...PPPPPP...',
            'PPPPPPPPPPPP',
            '.DDDDDDDDDD.'],
        bowler: [
            '............',
            '....NNNN....',
            '...NRNNNN...',
            '..NRNNNNNN..',
            '..NNNNNNNN..',
            '..CCCCCCCC..',
            'NNNNNNNNNNNN',
            '.bbbbbbbbbb.'],
        beanie: [
            '.....WW.....',
            '....WWWW....',
            '.....WW.....',
            '...SSSSSS...',
            '..SSWSSSSS..',
            '.SSSSSSSSSS.',
            '.WsWsWsWsWs.',
            '.sWsWsWsWsW.'],
        cone: [
            '.....GG.....',
            '.....OO.....',
            '....OOWO....',
            '....OOOO....',
            '...OWOOOO...',
            '...OOOOWO...',
            '..OOWOOOOO..',
            '.GGGGGGGGGG.'],
        cowboy: [
            '............',
            '...CC..CC...',
            '...CCCCCC...',
            '...CCCCCC...',
            '...cccccc...',
            'C..CCCCCC..C',
            'CC.CCCCCC.CC',
            '.CCCCCCCCCC.'],
        canopy: [ // 12x4
            '....SWWS....',
            '..SSWWWWSS..',
            '.SSSWWWWSSS.',
            'SSSSWWWWSSSS'],
        moth1: [ // 9x6
            'LL.....LL',
            'LLL...LLL',
            'LLLLKLLLL',
            '.LLKKKLL.',
            '..L.K.L..',
            '....K....'],
        moth2: [
            '...L.L...',
            '..LL.LL..',
            '..LLKLL..',
            '...KKK...',
            '....K....',
            '....K....'],
        box3: [ // 8x8 hatbox
            'ssssssss',
            'sSSSSSSs',
            '.WSWSWS.',
            '.SWSWSW.',
            '.PPGPPP.',
            '.WSWSWS.',
            '.SWSWSW.',
            '.ssssss.'],
        box2: [
            '....ssss',
            'sssSSSs.',
            '.WSWSWS.',
            '.SWSWSW.',
            '.PPGPPP.',
            '.WSWSWS.',
            '.SWSWSW.',
            '.ssssss.'],
        box1: [
            '........',
            '........',
            '.W.WSWS.',
            '.SWS.SW.',
            '.PPGPPP.',
            '.WSW.WS.',
            '.SWSWSW.',
            '.ssssss.'],
        heart: [ // 5x4
            '.C.C.',
            'CCCCC',
            '.CCC.',
            '..C..'],
        heartOff: [
            '.D.D.',
            'D.D.D',
            '.D.D.',
            '..D..'],
        star: [ // 5x5
            '..G..',
            '.GGG.',
            'GGGGG',
            '.GGG.',
            '.G.G.'],
        pom: [ // 5x5
            '.WLW.',
            'WWWLW',
            'LWWWW',
            'WWLWW',
            '.WLW.'],
        spark: [ // 3x3
            '.G.',
            'GWG',
            '.G.']
    };
    var HAT_KINDS = ['tophat', 'bowler', 'beanie', 'cone', 'cowboy'];
    function randomKind() { return HAT_KINDS[Math.floor(Math.random() * HAT_KINDS.length)]; }

    var spriteCache = {};
    function bmp(name) {
        var s = spriteCache[name];
        if (s) return s;
        var rows = BITMAPS[name];
        var cv = document.createElement('canvas');
        cv.width = rows[0].length;
        cv.height = rows.length;
        var x = cv.getContext('2d');
        for (var j = 0; j < rows.length; j++) {
            for (var i = 0; i < rows[j].length; i++) {
                var ch = rows[j][i];
                if (ch != '.') {
                    x.fillStyle = PCH[ch];
                    x.fillRect(i, j, 1, 1);
                }
            }
        }
        s = spriteCache[name] = { c: cv, w: cv.width, h: cv.height };
        return s;
    }
    function blit(ctx, name, x, y, scale) {
        var s = bmp(name);
        scale = scale || 1;
        ctx.drawImage(s.c, Math.round(x), Math.round(y), s.w * scale, s.h * scale);
    }
    function rect(ctx, color, x, y, w, h) {
        ctx.fillStyle = color;
        ctx.fillRect(Math.round(x), Math.round(y), w, h);
    }
    function text(ctx, str, x, y, size, color, align, shadow, maxW) {
        ctx.font = 'bold ' + size + 'px ui-monospace, Menlo, Consolas, monospace';
        // maxW: a smaller font until the line fits (fonts differ per system)
        while (maxW && size > 4 && ctx.measureText(str).width > maxW) {
            size -= 0.5;
            ctx.font = 'bold ' + size + 'px ui-monospace, Menlo, Consolas, monospace';
        }
        ctx.textAlign = align || 'left';
        ctx.textBaseline = 'top';
        if (shadow !== false) {
            ctx.fillStyle = shadow || COL.ink;
            ctx.fillText(str, x + size / 10, y + size / 10);
        }
        ctx.fillStyle = color;
        ctx.fillText(str, x, y);
    }
    function overlap(ax, ay, aw, ah, bx, by, bw, bh) {
        return ax < bx + bw && ax + aw > bx && ay < by + bh && ay + ah > by;
    }
    function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }

    // ------------------------------------------------- the "special" tell
    // One small sign, the same everywhere, for the things on the course that
    // are special (a secret door, a stairway): a glint at the top-right
    // corner. Mostly a faint little plus; every few seconds it blooms for half
    // a second. No outline, light, tiny and twinkling: nothing like an
    // obstacle (big, saturated, ink-outlined, still) and nothing like
    // decoration (pale, hazy, on the horizon). With reduced motion it is a
    // still mark. Its gold is deep on a light year and pale on a dark one:
    // sample() reads the last finished frame from the 'tick' hook a few
    // times a second (drawing only, page only).
    // Defined the same way in mods/stairway.js; whichever loads first wins.
    function installTell(HD) {
        if (HD.specialTell) return HD.specialTell;
        var light = true, last = -1;
        var calmQ = root.matchMedia ? root.matchMedia('(prefers-reduced-motion: reduce)') : null;
        var PTS = [[150, 112], [300, 112], [450, 112], [300, 132]];
        function sample(r, force) {
            if (!r || !r.canvas || !r.canvasCtx) return;
            var t = r.tick || 0;
            if (!force && last >= 0 && t >= last && t - last < 20) return;
            last = t;
            try {
                var c = r.canvas, kx = c.width / 600, ky = c.height / 150, sum = 0, n = 0;
                for (var i = 0; i < PTS.length; i++) {
                    var d = r.canvasCtx.getImageData(Math.floor(PTS[i][0] * kx), Math.floor(PTS[i][1] * ky), 1, 1).data;
                    if (d[3] < 128) continue;
                    sum += 0.2126 * d[0] + 0.7152 * d[1] + 0.0722 * d[2];
                    n++;
                }
                light = n ? sum / n > 120 : true;
            } catch (e) { }
        }
        function draw(ctx, x, y, seed) {
            var calm = !!(calmQ && calmQ.matches);
            var k;
            if (calm) {
                k = 0.55;
            } else {
                var p = (Date.now() / 3200 + (seed || 0) * 0.377) % 1;
                k = p < 0.16 ? Math.sin(p / 0.16 * Math.PI) : 0;
            }
            x = Math.round(x);
            y = Math.round(y);
            var arm = light ? '#c98a00' : '#ffe08a';
            var a0 = ctx.globalAlpha;
            var n = k > 0.5 ? 2 : 1;
            ctx.globalAlpha = a0 * (0.4 + 0.6 * k);
            ctx.fillStyle = arm;
            ctx.fillRect(x - n, y, n, 1);
            ctx.fillRect(x + 1, y, n, 1);
            ctx.fillRect(x, y - n, 1, n);
            ctx.fillRect(x, y + 1, 1, n);
            ctx.globalAlpha = a0 * (0.55 + 0.45 * k);
            ctx.fillStyle = light && k < 0.3 ? arm : '#ffffff';
            ctx.fillRect(x, y, 1, 1);
            ctx.globalAlpha = a0;
        }
        HD.specialTell = { draw: draw, sample: sample, isLight: function () { return light; } };
        return HD.specialTell;
    }

    // The unicorn, from the game's own sprite sheet (drawn at half size here).
    var UNI_RUN = [151, 227], UNI_STAND = 1;
    function drawUnicorn(ctx, x, y, frameX, scale) {
        var R = root.Runner, img = R && R.imageSprite;
        scale = scale || 0.5;
        if (img && img.complete && img.naturalWidth) {
            var def = R.spriteDefinition.LDPI.TREX;
            ctx.drawImage(img, def.x + frameX, def.y, 74, 46,
                Math.round(x), Math.round(y), 74 * scale, 46 * scale);
        } else {
            rect(ctx, COL.white, x + 4, y + 6, 28, 12);
            rect(ctx, COL.gold, x + 30, y, 2, 6);
        }
    }

    // --------------------------------------------------------------- sound
    var audio = null;
    function ac() {
        if (!audio) {
            var A = root.AudioContext || root.webkitAudioContext;
            if (!A) return null;
            try { audio = new A(); } catch (e) { return null; }
        }
        if (audio.state == 'suspended') { try { audio.resume(); } catch (e) { } }
        return audio;
    }
    function blip(f0, f1, dur, type, vol, delay) {
        if (root.Runner && root.Runner.muted) return;
        var a = ac();
        if (!a) return;
        try {
            var t = a.currentTime + (delay || 0);
            var o = a.createOscillator(), g = a.createGain();
            o.type = type || 'square';
            o.frequency.setValueAtTime(f0, t);
            if (f1) o.frequency.exponentialRampToValueAtTime(f1, t + dur);
            g.gain.setValueAtTime(vol || 0.05, t);
            g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
            o.connect(g);
            g.connect(a.destination);
            o.start(t);
            o.stop(t + dur + 0.02);
        } catch (e) { }
    }
    var noiseBuf = null;
    function hiss(dur, vol, freq) {
        if (root.Runner && root.Runner.muted) return;
        var a = ac();
        if (!a) return;
        try {
            if (!noiseBuf) {
                noiseBuf = a.createBuffer(1, a.sampleRate * 0.4, a.sampleRate);
                var d = noiseBuf.getChannelData(0);
                for (var i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
            }
            var src = a.createBufferSource(), f = a.createBiquadFilter(), g = a.createGain();
            src.buffer = noiseBuf;
            f.type = 'bandpass';
            f.frequency.value = freq || 1800;
            g.gain.setValueAtTime(vol || 0.05, a.currentTime);
            g.gain.exponentialRampToValueAtTime(0.0001, a.currentTime + dur);
            src.connect(f); f.connect(g); g.connect(a.destination);
            src.start();
            src.stop(a.currentTime + dur + 0.02);
        } catch (e) { }
    }
    var SFX = {
        shoot: function () { blip(1250, 2300, 0.06, 'square', 0.025); },
        pop: function () { blip(700, 210, 0.1, 'triangle', 0.07); hiss(0.07, 0.04, 2600); },
        thud: function () { blip(160, 90, 0.08, 'square', 0.04); },
        bounce: function () { blip(460, 520, 0.05, 'square', 0.035); },
        wall: function () { blip(300, 0, 0.03, 'triangle', 0.03); },
        hurt: function () { blip(240, 60, 0.32, 'sawtooth', 0.05); },
        munch: function () { hiss(0.12, 0.05, 900); },
        catch: function () { blip(990, 1480, 0.08, 'triangle', 0.05); },
        door: function () {
            blip(180, 900, 0.45, 'sine', 0.06);
            [1175, 1568, 2093].forEach(function (f, i) { blip(f, 0, 0.08, 'triangle', 0.03, 0.18 + i * 0.07); });
        },
        start: function () { blip(587, 0, 0.07, 'square', 0.04); blip(880, 0, 0.1, 'square', 0.04, 0.08); },
        count: function (last) { blip(last ? 1046 : 523, 0, last ? 0.2 : 0.1, 'square', 0.045); },
        win: function () {
            [523, 784, 659, 1047, 988, 1319].forEach(function (f, i) {
                blip(f, 0, 0.13, i % 2 ? 'triangle' : 'square', 0.04, i * 0.085);
            });
        },
        lose: function () {
            [440, 370, 311, 220].forEach(function (f, i) { blip(f, f * 0.94, 0.2, 'triangle', 0.06, i * 0.15); });
        }
    };

    // --------------------------------------------------- shared game bits
    function Fx() { this.parts = []; this.texts = []; }
    Fx.prototype.burst = function (x, y, cols, n, spd, grav) {
        for (var i = 0; i < n; i++) {
            var a = Math.random() * Math.PI * 2, s = spd * (0.35 + Math.random() * 0.65);
            this.parts.push({
                x: x, y: y, vx: Math.cos(a) * s, vy: Math.sin(a) * s,
                life: 0.35 + Math.random() * 0.45, c: cols[i % cols.length], g: grav || 0
            });
        }
    };
    Fx.prototype.float = function (x, y, str, color) {
        this.texts.push({ x: x, y: y, str: str, c: color || COL.gold, life: 0.8 });
    };
    Fx.prototype.update = function (dt) {
        this.parts = this.parts.filter(function (p) {
            p.x += p.vx * dt; p.y += p.vy * dt; p.vy += p.g * dt; p.life -= dt;
            return p.life > 0;
        });
        this.texts = this.texts.filter(function (t) { t.y -= 14 * dt; t.life -= dt; return t.life > 0; });
    };
    Fx.prototype.render = function (ctx) {
        this.parts.forEach(function (p) {
            ctx.globalAlpha = Math.min(1, p.life * 3);
            rect(ctx, p.c, p.x, p.y, 1, 1);
        });
        ctx.globalAlpha = 1;
        this.texts.forEach(function (t) {
            ctx.globalAlpha = Math.min(1, t.life * 3);
            text(ctx, t.str, t.x, t.y, 6, t.c, 'center');
        });
        ctx.globalAlpha = 1;
    };

    function makeStars(n, top, bottom) {
        var a = [];
        for (var i = 0; i < n; i++) {
            a.push({ x: Math.random() * GW, y: top + Math.random() * (bottom - top), p: Math.random() * 6.3, g: Math.random() < 0.2 });
        }
        return a;
    }
    function drawSky(ctx, stars, t, c0, c1) {
        var g = ctx.createLinearGradient(0, 0, 0, GH);
        g.addColorStop(0, c0);
        g.addColorStop(1, c1);
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, GW, GH);
        for (var i = 0; i < stars.length; i++) {
            var s = stars[i];
            ctx.globalAlpha = 0.25 + 0.6 * Math.abs(Math.sin(t * 1.1 + s.p));
            rect(ctx, s.g ? COL.gold : COL.lilac, s.x, s.y, 1, 1);
        }
        ctx.globalAlpha = 1;
    }
    // a little pixel line (parachute strings)
    function pixLine(ctx, color, x0, y0, x1, y1) {
        var n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)) | 0;
        ctx.fillStyle = color;
        for (var i = 0; i <= n; i++) {
            var k = n ? i / n : 0;
            ctx.fillRect(Math.round(x0 + (x1 - x0) * k), Math.round(y0 + (y1 - y0) * k), 1, 1);
        }
    }
    function moveWithInput(P, inp, dt, speed, minX, maxX, minY, maxY) {
        var dx = (inp.right ? 1 : 0) - (inp.left ? 1 : 0);
        var dy = (inp.down ? 1 : 0) - (inp.up ? 1 : 0);
        var moved = false;
        if (inp.ptr.on || (inp.ptr.hover && P.mouseSteer)) {
            var tx = clamp(inp.ptr.x - 18, minX, maxX), d = tx - P.x;
            var cap = 190 * dt;
            P.x += clamp(d, -cap, cap);
            moved = Math.abs(d) > 1;
            if (minY != null) {
                var ty = clamp(inp.ptr.y - 16, minY, maxY), e = ty - P.y;
                P.y += clamp(e, -cap, cap);
            }
        } else {
            P.x += dx * speed * dt;
            moved = dx !== 0;
            if (minY != null) {
                P.y += dy * speed * 0.8 * dt;
                moved = moved || dy !== 0;
            }
        }
        P.x = clamp(P.x, minX, maxX);
        if (minY != null) P.y = clamp(P.y, minY, maxY);
        return moved;
    }
    function hurt(g, fx, x, y) {
        g.lives--;
        g.inv = 1.4;
        fx.burst(x, y, [COL.coral, COL.white, COL.gold], 14, 60);
        SFX.hurt();
        if (g.lives <= 0) g.done = 'lose';
    }

    // ================================================================
    // 1. HAT SQUALL - fixed-screen shooter
    //    Hats drift down on parachutes and loop the sky in trains; the
    //    unicorn slides along the bottom firing sparkles from its horn.
    // ================================================================
    function createSquall(level) {
        var L = Math.min(level, 8);
        var g = { score: 0, lives: 3, maxLives: 3, time: 45, timeMax: 45, done: null, inv: 0, banner: null };
        var P = { x: GW / 2 - 18, y: GH - 25, cool: 0, anim: 0, moving: false };
        var shots = [], hats = [], pins = [], fx = new Fx(), stars = makeStars(45, 12, 120);
        var wave = 0, waveT = 0, queue = [], boss = null, gapT = 0, t = 0;

        function chute(x, y) {
            hats.push({
                type: 'chute', kind: randomKind(), x: x, bx: x, y: y, vy: 8.5 + 1.6 * L,
                ph: Math.random() * 6.3, amp: 5 + Math.random() * 8, pts: 10
            });
        }
        function train(n, side) {
            var path = {
                cx: 80 + Math.random() * 140, cy: 38 + Math.random() * 14,
                rx: 55 + Math.random() * 35, ry: 14 + Math.random() * 8,
                w: (0.95 + 0.09 * L) * (side < 0 ? 1 : -1), ph: Math.random() * 6.3
            };
            for (var i = 0; i < n; i++) {
                hats.push({
                    type: 'swoop', kind: i === 0 ? 'tophat' : randomKind(), path: path,
                    x: side < 0 ? -14 : GW + 2, y: 12, t: -i * 0.32, mode: 'loop',
                    life: 4 + Math.random() * 2.5, drop: 1.2 + Math.random() * 2, pts: 20
                });
            }
        }
        function startWave(n) {
            wave = n; waveT = 0; queue = [];
            var i;
            if (n == 1) {
                g.banner = { str: 'WAVE 1 - DRIZZLE', t: 1.6 };
                for (i = 0; i < 6 + L; i++) queue.push({ at: 0.5 + i * (0.55 - L * 0.025), fn: function () { chute(10 + Math.random() * (GW - 32), 12); } });
            } else if (n == 2) {
                g.banner = { str: 'WAVE 2 - GUSTS', t: 1.6 };
                var size = 4 + Math.floor(L / 2);
                queue.push({ at: 0.5, fn: function () { train(size, -1); } });
                queue.push({ at: 2.4, fn: function () { train(size, 1); } });
                for (i = 0; i < 3 + Math.floor(L / 2); i++) queue.push({ at: 1.2 + i * 1.6, fn: function () { chute(10 + Math.random() * (GW - 32), 12); } });
            } else if (n == 3) {
                g.banner = { str: 'THE GRAND TOPPER', t: 1.8 };
                queue.push({
                    at: 0.8, fn: function () {
                        boss = { x: GW / 2 - 18, y: -30, hp: 6 + L, max: 6 + L, vx: 38 + 6 * L, t: 0, fire: 1.4, flash: 0, n: 0 };
                    }
                });
            }
        }
        startWave(1);

        function pop(h, pts) {
            g.score += pts;
            fx.burst(h.x + 6, h.y + 4, [COL.gold, COL.white, COL.sky, COL.coral], 12, 55);
            if (pts) fx.float(h.x + 6, h.y - 4, '+' + pts);
            SFX.pop();
        }

        function update(dt, inp) {
            t += dt;
            g.time -= dt;
            if (g.time <= 0) { g.time = 0; g.done = 'lose'; g.why = 'THE SQUALL BLEW OVER'; return; }
            if (g.inv > 0) g.inv -= dt;
            if (g.banner && (g.banner.t -= dt) <= 0) g.banner = null;

            P.moving = moveWithInput(P, inp, dt, 135, 0, GW - 37);
            P.anim += dt;
            P.cool -= dt;
            if ((inp.fire || inp.ptr.on) && P.cool <= 0 && shots.length < 4) {
                shots.push({ x: P.x + 30, y: P.y - 1 });
                P.cool = 0.16;
                SFX.shoot();
            }

            // spawning
            waveT += dt;
            while (queue.length && queue[0].at <= waveT) queue.shift().fn();

            shots = shots.filter(function (s) { s.y -= 260 * dt; return s.y > 4; });

            hats.forEach(function (h) {
                if (h.type == 'chute') {
                    h.y += h.vy * dt;
                    h.ph += dt * 1.6;
                    h.x = h.bx + Math.sin(h.ph) * h.amp;
                    if (h.y + 8 >= GH - 3) {
                        h.dead = true;
                        fx.burst(h.x + 6, GH - 4, [COL.coral, COL.sand], 10, 40);
                        g.lives--;
                        SFX.hurt();
                        fx.float(h.x + 6, GH - 16, 'LANDED', COL.coral);
                        if (g.lives <= 0) { g.done = 'lose'; g.why = 'THE HATS LANDED'; }
                    }
                } else if (h.type == 'swoop') {
                    h.t += dt;
                    if (h.t < 0) return;
                    if (h.mode == 'loop') {
                        var a = h.path.w * h.t + h.path.ph;
                        var tx = h.path.cx + h.path.rx * Math.sin(a), ty = h.path.cy + h.path.ry * Math.sin(2 * a);
                        var k = Math.min(1, dt * 3.5);
                        h.x += (tx - h.x) * k;
                        h.y += (ty - h.y) * k;
                        h.life -= dt;
                        h.drop -= dt;
                        if (h.drop <= 0 && h.x > 0 && h.x < GW - 12) {
                            pins.push({ x: h.x + 6, y: h.y + 8, vx: 0, vy: 62 + 8 * L });
                            h.drop = Math.max(1, 2.8 - 0.18 * L) + Math.random() * 1.4;
                        }
                        if (h.life <= 0) {
                            h.mode = 'dive';
                            h.vx = clamp((P.x + 12 - h.x) * 0.7, -70, 70);
                            h.vy = 72 + 8 * L;
                        }
                    } else {
                        h.x += h.vx * dt;
                        h.y += h.vy * dt;
                        if (h.y > GH + 10) {
                            h.y = -12; h.x = 20 + Math.random() * (GW - 50);
                            h.mode = 'loop'; h.life = 5 + Math.random() * 3; h.t = Math.random() * 3;
                        }
                    }
                    if (g.inv <= 0 && overlap(h.x + 1, h.y + 1, 10, 7, P.x + 8, P.y + 6, 22, 16)) {
                        h.dead = true;
                        pop(h, 0);
                        hurt(g, fx, P.x + 18, P.y + 10);
                    }
                }
            });

            if (boss) {
                var B = boss;
                B.t += dt;
                B.y += (16 + Math.sin(B.t * 2.6) * 3 - B.y) * Math.min(1, dt * 2.5);
                B.x += B.vx * dt;
                if (B.x < 4) { B.x = 4; B.vx = Math.abs(B.vx); }
                if (B.x > GW - 40) { B.x = GW - 40; B.vx = -Math.abs(B.vx); }
                if (B.flash > 0) B.flash -= dt;
                B.fire -= dt;
                if (B.fire <= 0 && B.y > 6) {
                    B.n++;
                    if (B.n % 2) chute(B.x + 12, B.y + 22);
                    else [-28, 0, 28].forEach(function (vx) { pins.push({ x: B.x + 18, y: B.y + 24, vx: vx, vy: 70 + 8 * L }); });
                    B.fire = Math.max(0.8, 1.9 - 0.12 * L);
                }
            }

            pins = pins.filter(function (p) {
                p.x += p.vx * dt; p.y += p.vy * dt;
                if (g.inv <= 0 && overlap(p.x - 1, p.y, 2, 4, P.x + 8, P.y + 6, 22, 16)) {
                    hurt(g, fx, p.x, p.y);
                    return false;
                }
                return p.y < GH;
            });

            // shots against hats and the boss
            shots = shots.filter(function (s) {
                for (var i = 0; i < hats.length; i++) {
                    var h = hats[i];
                    if (h.dead || (h.type == 'swoop' && h.t < 0)) continue;
                    var top = h.type == 'chute' ? h.y - 9 : h.y;
                    if (overlap(s.x - 1, s.y - 1, 3, 3, h.x, top, 12, h.y + 8 - top)) {
                        h.dead = true;
                        pop(h, h.pts);
                        return false;
                    }
                }
                if (boss && overlap(s.x - 1, s.y - 1, 3, 3, boss.x + 6, boss.y, 26, 24)) {
                    boss.hp--;
                    boss.flash = 0.12;
                    g.score += 5;
                    fx.burst(s.x, s.y, [COL.gold, COL.white], 5, 40);
                    SFX.thud();
                    if (boss.hp <= 0) {
                        g.score += 200;
                        fx.burst(boss.x + 18, boss.y + 12, [COL.gold, COL.white, COL.plum, COL.orange, COL.sky], 50, 110, 60);
                        fx.float(boss.x + 18, boss.y, '+200');
                        SFX.win();
                        boss = null;
                    }
                    return false;
                }
                return true;
            });
            hats = hats.filter(function (h) { return !h.dead; });
            fx.update(dt);
            if (g.done) return;

            // next wave
            if (!queue.length && !hats.length && !boss) {
                gapT += dt;
                if (gapT > 0.9) {
                    gapT = 0;
                    if (wave < 3) startWave(wave + 1);
                    else {
                        g.score += g.lives * 50 + Math.floor(g.time) * 5;
                        g.done = 'win';
                    }
                }
            }
        }

        function render(ctx, rt) {
            drawSky(ctx, stars, rt, '#140d24', '#3a2050');
            // distant rooftops
            ctx.fillStyle = '#24163a';
            for (var i = 0; i < 10; i++) ctx.fillRect(i * 32 - 4, 128 - (i * 7 % 4) * 3, 26, 20);
            for (i = 0; i < 10; i++) {
                var wy = 132 - (i * 7 % 4) * 3;
                ctx.fillStyle = (i * 5) % 3 ? 'rgba(255,211,77,0.55)' : 'rgba(91,181,224,0.35)';
                ctx.fillRect(i * 32 + 2 + (i % 3) * 3, wy, 2, 2);
                ctx.fillRect(i * 32 + 12 + (i % 2) * 4, wy + 5, 2, 2);
            }
            ctx.fillStyle = '#24163a';
            rect(ctx, COL.dsand, 0, GH - 2, GW, 2);
            rect(ctx, COL.sand, 0, GH - 3, GW, 1);

            hats.forEach(function (h) {
                if (h.type == 'swoop' && h.t < 0) return;
                if (h.type == 'chute') {
                    blit(ctx, 'canopy', h.x, h.y - 12);
                    pixLine(ctx, COL.lilac, h.x + 1, h.y - 8, h.x + 3, h.y + 1);
                    pixLine(ctx, COL.lilac, h.x + 10, h.y - 8, h.x + 8, h.y + 1);
                }
                blit(ctx, h.kind, h.x, h.y);
            });
            if (boss) {
                var b = boss;
                blit(ctx, b.flash > 0 ? 'tophatHurt' : 'tophat', b.x, b.y, 3);
                // eyes, so it is clearly someone
                rect(ctx, COL.white, b.x + 13, b.y + 7, 3, 3);
                rect(ctx, COL.white, b.x + 21, b.y + 7, 3, 3);
                rect(ctx, COL.ink, b.x + 14 + (b.vx > 0 ? 1 : 0), b.y + 8, 1, 2);
                rect(ctx, COL.ink, b.x + 22 + (b.vx > 0 ? 1 : 0), b.y + 8, 1, 2);
                rect(ctx, COL.deep, b.x + 2, b.y + 26, 32, 2);
                rect(ctx, COL.coral, b.x + 2, b.y + 26, Math.round(32 * b.hp / b.max), 2);
            }
            pins.forEach(function (p) {
                rect(ctx, COL.sand, p.x, p.y, 1, 4);
                rect(ctx, COL.coral, p.x - 1, p.y + 3, 3, 2);
            });
            shots.forEach(function (s) {
                blit(ctx, 'spark', s.x - 1, s.y - 1);
                ctx.globalAlpha = 0.5;
                rect(ctx, COL.lilac, s.x, s.y + 2, 1, 3);
                ctx.globalAlpha = 1;
            });
            if (!(g.inv > 0 && Math.floor(rt * 12) % 2)) {
                drawUnicorn(ctx, P.x, P.y, P.moving ? UNI_RUN[Math.floor(P.anim * 10) % 2] : UNI_STAND);
            }
            fx.render(ctx);
        }

        g.update = update;
        g.peek = function () { return { P: P, hats: hats, boss: boss, pins: pins }; };
        g.render = render;
        return g;
    }

    // ================================================================
    // 2. SCARF SNARL - segmented-crawler shooter
    //    An endless knitted scarf snakes down through a field of hatboxes.
    //    Shooting a stitch unravels it and splits the scarf in two. Moths
    //    eat scarves (good) and unicorns (bad).
    // ================================================================
    function createSnarl(level) {
        var L = Math.min(level, 8);
        var CELL = 8, COLS = 37, ROWS = 17, X0 = 2, Y0 = 10, ZONE = 12;
        var g = { score: 0, lives: 3, maxLives: 3, time: 45, timeMax: 45, done: null, inv: 0, banner: { str: 'UNRAVEL IT ALL', t: 1.4 } };
        var P = { x: GW / 2 - 18, y: GH - 25, cool: 0, anim: 0, moving: false };
        var MINY = GH - 23 - 26, MAXY = GH - 24;
        var shots = [], boxes = [], grid = {}, scarves = [], moths = [], fx = new Fx();
        var stars = makeStars(30, 12, 100);
        var stepT = 1 / (10.5 + 1.1 * L), stepAcc = 0, mothT = 3 + Math.random() * 2, t = 0;
        var STRIPES = [COL.orange, COL.orange, COL.plum, COL.plum, COL.sand, COL.sand, COL.sky, COL.sky];

        function key(c, r) { return c + ',' + r; }
        var nBoxes = 24 + 3 * L, guard = 0;
        while (boxes.length < nBoxes && guard++ < 500) {
            var c = Math.floor(Math.random() * COLS), r = 1 + Math.floor(Math.random() * (ZONE - 1));
            if (r <= 14 && !grid[key(c, r)] && !grid[key(c - 1, r)] && !grid[key(c + 1, r)]) {
                var b = { c: c, r: r, hp: 3 };
                grid[key(c, r)] = b;
                boxes.push(b);
            }
        }
        var len = 20 + 3 * L, cells = [];
        for (var i = 0; i < len; i++) cells.push({ c: -1 - i, r: 0, pc: -2 - i, pr: 0, col: STRIPES[i % STRIPES.length] });
        scarves.push({ cells: cells, dir: 1, vdir: 1, turn: false });
        var total = len;

        function vert(s, h) {
            var nr = h.r + s.vdir;
            if (nr >= ROWS) { s.vdir = -1; nr = h.r - 1; }
            else if (s.vdir < 0 && nr < ZONE) { s.vdir = 1; nr = h.r + 1; }
            return nr;
        }
        function stepScarf(s) {
            var h = s.cells[0], nc, nr;
            if (s.turn) {
                s.turn = false;
                nc = h.c; nr = vert(s, h); s.dir = -s.dir;
            } else {
                nc = h.c + s.dir; nr = h.r;
                var entering = (h.c < 0 && s.dir > 0) || (h.c >= COLS && s.dir < 0);
                if (!entering && (nc < 0 || nc >= COLS || grid[key(nc, nr)])) {
                    nc = h.c; nr = vert(s, h); s.dir = -s.dir;
                }
            }
            for (var i = s.cells.length - 1; i >= 0; i--) {
                var cl = s.cells[i];
                cl.pc = cl.c; cl.pr = cl.r;
                if (i > 0) { cl.c = s.cells[i - 1].c; cl.r = s.cells[i - 1].r; }
            }
            h.c = nc; h.r = nr;
        }
        function segPos(cl) {
            var k = stepAcc / stepT;
            return { x: X0 + (cl.pc + (cl.c - cl.pc) * k) * CELL, y: Y0 + (cl.pr + (cl.r - cl.pr) * k) * CELL };
        }
        function onScreen(cl) { return cl.c >= 0 && cl.c < COLS && cl.pc >= 0 && cl.pc < COLS; }

        function cut(s, i, byMoth) {
            var cl = s.cells[i], p = segPos(cl);
            var back = s.cells.slice(i + 1);
            s.cells = s.cells.slice(0, i);
            fx.burst(p.x + 4, p.y + 4, [cl.col, cl.col, COL.cream], 10, 45, 40);
            if (!byMoth) {
                var pts = i === 0 ? 25 : 10;
                g.score += pts;
                fx.float(p.x + 4, p.y - 2, '+' + pts);
            }
            if (back.length) {
                var b0 = back[0], ns = { cells: back, dir: s.dir, vdir: s.vdir, turn: false };
                if (b0.r === cl.r) {
                    ns.dir = cl.c > b0.c ? 1 : cl.c < b0.c ? -1 : s.dir;
                } else {
                    var b1 = back[1];
                    var d = b1 && b1.r === b0.r && b1.c !== b0.c ? b0.c - b1.c : -s.dir;
                    ns.dir = d > 0 ? 1 : -1;
                    ns.vdir = cl.r > b0.r ? 1 : -1;
                    ns.turn = true;
                }
                scarves.push(ns);
            }
            scarves = scarves.filter(function (x) { return x.cells.length > 0; });
        }

        function update(dt, inp) {
            t += dt;
            g.time -= dt;
            if (g.time <= 0) { g.time = 0; g.done = 'lose'; g.why = 'STILL KNOTTED'; return; }
            if (g.inv > 0) g.inv -= dt;
            if (g.banner && (g.banner.t -= dt) <= 0) g.banner = null;

            P.moving = moveWithInput(P, inp, dt, 130, 0, GW - 37, MINY, MAXY);
            P.anim += dt;
            P.cool -= dt;
            if ((inp.fire || inp.ptr.on) && P.cool <= 0 && shots.length < 1) {
                shots.push({ x: P.x + 31, y: P.y - 2 });
                P.cool = 0.13;
                SFX.shoot();
            }
            shots = shots.filter(function (s) { s.y -= 290 * dt; return s.y > Y0 - 4; });

            stepAcc += dt;
            while (stepAcc >= stepT) {
                stepAcc -= stepT;
                scarves.forEach(stepScarf);
            }

            // moths
            mothT -= dt;
            if (mothT <= 0) {
                moths.push({ x: 20 + Math.random() * (GW - 40), y: Y0 - 6, t: 0, ph: Math.random() * 6, vy: 26 + 3 * L, full: false });
                mothT = Math.max(2.5, 6 - 0.4 * L) + Math.random() * 3;
            }
            moths = moths.filter(function (m) {
                m.t += dt;
                m.y += (m.full ? -40 : m.vy) * dt;
                m.x += Math.sin(m.t * 4 + m.ph) * 50 * dt;
                if (!m.full) {
                    for (var si = 0; si < scarves.length && !m.full; si++) {
                        var s = scarves[si];
                        for (var i = 0; i < s.cells.length; i++) {
                            if (!onScreen(s.cells[i])) continue;
                            var p = segPos(s.cells[i]);
                            if (overlap(m.x, m.y, 9, 6, p.x, p.y + 1, 8, 6)) {
                                m.full = true;
                                SFX.munch();
                                fx.float(m.x + 4, m.y - 4, 'MUNCH', COL.lilac);
                                cut(s, i, true);
                                break;
                            }
                        }
                    }
                }
                if (g.inv <= 0 && overlap(m.x + 1, m.y + 1, 7, 4, P.x + 8, P.y + 6, 22, 16)) {
                    hurt(g, fx, m.x + 4, m.y + 3);
                    return false;
                }
                return m.y < GH && m.y > -12;
            });

            // shots
            shots = shots.filter(function (sh) {
                var si, s, i, p;
                for (si = 0; si < scarves.length; si++) {
                    s = scarves[si];
                    for (i = 0; i < s.cells.length; i++) {
                        if (!onScreen(s.cells[i])) continue;
                        p = segPos(s.cells[i]);
                        if (overlap(sh.x, sh.y, 2, 5, p.x, p.y + 1, 8, 6)) {
                            SFX.pop();
                            cut(s, i, false);
                            return false;
                        }
                    }
                }
                for (i = 0; i < moths.length; i++) {
                    var m = moths[i];
                    if (overlap(sh.x, sh.y, 2, 5, m.x, m.y, 9, 6)) {
                        moths.splice(i, 1);
                        g.score += 30;
                        fx.burst(m.x + 4, m.y + 3, [COL.lilac, COL.white], 10, 40);
                        fx.float(m.x + 4, m.y - 3, '+30');
                        SFX.pop();
                        return false;
                    }
                }
                var bc = Math.floor((sh.x - X0) / CELL), br = Math.floor((sh.y - Y0) / CELL);
                var b = grid[key(bc, br)];
                if (b) {
                    b.hp--;
                    SFX.thud();
                    if (b.hp <= 0) {
                        delete grid[key(bc, br)];
                        boxes.splice(boxes.indexOf(b), 1);
                        g.score += 5;
                        fx.burst(X0 + bc * CELL + 4, Y0 + br * CELL + 4, [COL.sky, COL.white, COL.plum], 8, 35);
                    }
                    return false;
                }
                return true;
            });

            // the scarf touching the unicorn
            if (g.inv <= 0) {
                outer: for (var si = 0; si < scarves.length; si++) {
                    var s = scarves[si];
                    for (var i = 0; i < s.cells.length; i++) {
                        if (s.cells[i].r < ZONE - 1) continue;
                        var p = segPos(s.cells[i]);
                        if (overlap(p.x + 1, p.y + 2, 6, 4, P.x + 8, P.y + 6, 22, 16)) {
                            hurt(g, fx, P.x + 18, P.y + 10);
                            break outer;
                        }
                    }
                }
            }
            fx.update(dt);
            if (g.done) return;
            if (!scarves.length) {
                g.score += g.lives * 50 + Math.floor(g.time) * 5;
                g.done = 'win';
            }
        }

        function drawSegment(ctx, s, i) {
            var cl = s.cells[i];
            if (!onScreen(cl)) return;
            var p = segPos(cl), x = Math.round(p.x), y = Math.round(p.y);
            rect(ctx, cl.col, x, y + 1, 8, 6);
            // knit stitches: little V shapes
            ctx.fillStyle = 'rgba(0,0,0,0.25)';
            ctx.fillRect(x + 1, y + 2, 1, 1); ctx.fillRect(x + 2, y + 3, 1, 1); ctx.fillRect(x + 3, y + 2, 1, 1);
            ctx.fillRect(x + 4, y + 4, 1, 1); ctx.fillRect(x + 5, y + 5, 1, 1); ctx.fillRect(x + 6, y + 4, 1, 1);
            ctx.fillStyle = 'rgba(255,255,255,0.3)';
            ctx.fillRect(x, y + 1, 8, 1);
            var last = i === s.cells.length - 1;
            if (i === 0 || last) {
                // tassels: fringe on the leading end and the tail end
                var d = i === 0 ? s.dir : (s.cells[i - 1] ? (s.cells[i - 1].c > cl.c ? -1 : s.cells[i - 1].c < cl.c ? 1 : -s.dir) : -s.dir);
                var fx0 = d > 0 ? x + 8 : x - 3;
                ctx.fillStyle = cl.col;
                for (var k = 0; k < 3; k++) ctx.fillRect(fx0 + (d > 0 ? 0 : 0), y + 1 + k * 2, 3, 1);
                if (i === 0) {
                    // the leading end has two buttons for eyes
                    rect(ctx, COL.ink, x + (d > 0 ? 5 : 1), y + 2, 2, 2);
                    rect(ctx, COL.white, x + (d > 0 ? 5 : 1), y + 2, 1, 1);
                }
            }
        }

        function render(ctx, rt) {
            drawSky(ctx, stars, rt, '#120c22', '#261640');
            // the unicorn's zone: a darker rug with a dashed edge
            rect(ctx, '#1f1534', 0, Y0 + ZONE * CELL - 2, GW, GH);
            ctx.fillStyle = COL.plum;
            for (var x = 0; x < GW; x += 6) ctx.fillRect(x, Y0 + ZONE * CELL - 2, 3, 1);
            boxes.forEach(function (b) { blit(ctx, 'box' + b.hp, X0 + b.c * CELL, Y0 + b.r * CELL); });
            scarves.forEach(function (s) {
                for (var i = s.cells.length - 1; i >= 0; i--) drawSegment(ctx, s, i);
            });
            moths.forEach(function (m) { blit(ctx, Math.floor(m.t * 8) % 2 ? 'moth1' : 'moth2', m.x, m.y); });
            shots.forEach(function (s) {
                rect(ctx, COL.gold, s.x, s.y, 2, 2);
                rect(ctx, COL.white, s.x, s.y + 2, 2, 3);
            });
            if (!(g.inv > 0 && Math.floor(rt * 12) % 2)) {
                drawUnicorn(ctx, P.x, P.y, P.moving ? UNI_RUN[Math.floor(P.anim * 10) % 2] : UNI_STAND);
            }
            fx.render(ctx);
            // progress: how much scarf is left
            var left = 0;
            scarves.forEach(function (s) { left += s.cells.length; });
            g.progress = 1 - left / total;
        }

        g.update = update;
        g.peek = function () { return { P: P, scarves: scarves, moths: moths, segPos: segPos }; };
        g.render = render;
        return g;
    }

    // ================================================================
    // 3. HAT RACK RALLY - paddle and bricks
    //    The unicorn heads a pom-pom up into a hat shop: hats hang from a
    //    rail and sit on shelves with gaps between them. Hats that fall
    //    can be caught for a bonus.
    // ================================================================
    function createRally(level) {
        var L = Math.min(level, 8);
        var g = { score: 0, lives: 3, maxLives: 3, time: 45, timeMax: 45, done: null, inv: 0, banner: null };
        var P = { x: GW / 2 - 18, y: GH - 25, anim: 0, moving: false, mouseSteer: true };
        var shelves = [], hats = [], falling = [], fx = new Fx();
        var speed = 140 + 6 * L, maxSpeed = 210 + 5 * L, TOP = 11;
        var ball, t = 0, total;

        // the rail along the top: hats hang from it, open to the pom-pom
        var spots = [];
        var hooks = 6 + (L > 2 ? 1 : 0);
        for (var i = 0; i < hooks; i++) {
            spots.push({ x: Math.round(18 + i * (GW - 48) / (hooks - 1) + (Math.random() * 8 - 4)), y: 17, hook: true });
        }
        // shelves with gaps between them
        [44, 70].concat(L >= 5 ? [94] : []).forEach(function (y, row) {
            var x = 4 + Math.random() * 30 + (row % 2) * 20;
            while (x < GW - 40) {
                var w = Math.round(46 + Math.random() * 50);
                if (x + w > GW - 4) w = Math.round(GW - 4 - x);
                if (w >= 30) {
                    var sh = { x: Math.round(x), y: y, w: w, h: 3 };
                    shelves.push(sh);
                    var n = Math.floor((w - 4) / 16);
                    for (var k = 0; k < n; k++) spots.push({ x: Math.round(sh.x + 3 + k * 16 + (w - 4 - n * 16) / 2), y: y - 8 });
                }
                x += w + 24 + Math.random() * 26;
            }
        });
        var want = Math.min(spots.length, 9 + Math.floor(L * 0.6));
        // every hook spot first (easy targets), then shelf spots at random
        var hookSpots = spots.filter(function (s) { return s.hook; });
        var shelfSpots = spots.filter(function (s) { return !s.hook; }).sort(function () { return Math.random() - 0.5; });
        hookSpots.concat(shelfSpots).slice(0, want).forEach(function (s) {
            var kind = randomKind();
            hats.push({ x: s.x, y: s.y, kind: kind, hp: kind == 'tophat' ? 2 : 1, hook: !!s.hook });
        });
        total = hats.length;

        function resetBall() {
            ball = { x: P.x + 27, y: P.y - 3, vx: 0, vy: 0, r: 2.5, stuck: true, wait: 2.2 };
        }
        resetBall();
        g.banner = { str: 'CLEAR THE SHELVES', t: 1.4 };

        function launch() {
            var a = (Math.random() * 0.6 - 0.3);
            ball.vx = Math.sin(a) * speed;
            ball.vy = -Math.cos(a) * speed;
            ball.stuck = false;
            SFX.bounce();
        }
        function setSpeed(s) {
            var cur = Math.sqrt(ball.vx * ball.vx + ball.vy * ball.vy) || 1;
            ball.vx *= s / cur; ball.vy *= s / cur;
            // never let it skim sideways forever
            if (Math.abs(ball.vy) < s * 0.32) {
                ball.vy = (ball.vy < 0 ? -1 : 1) * s * 0.32;
                ball.vx = (ball.vx < 0 ? -1 : 1) * Math.sqrt(s * s - ball.vy * ball.vy);
            }
        }
        // bounce off a rectangle; returns true on contact
        function hitRect(rx, ry, rw, rh) {
            var b = ball;
            if (!(b.x + b.r > rx && b.x - b.r < rx + rw && b.y + b.r > ry && b.y - b.r < ry + rh)) return false;
            var px = Math.min(b.x + b.r - rx, rx + rw - (b.x - b.r));
            var py = Math.min(b.y + b.r - ry, ry + rh - (b.y - b.r));
            if (px < py) {
                if (b.x < rx + rw / 2) { b.x = rx - b.r; b.vx = -Math.abs(b.vx); } else { b.x = rx + rw + b.r; b.vx = Math.abs(b.vx); }
            } else {
                if (b.y < ry + rh / 2) { b.y = ry - b.r; b.vy = -Math.abs(b.vy); } else { b.y = ry + rh + b.r; b.vy = Math.abs(b.vy); }
            }
            return true;
        }

        function update(dt, inp) {
            t += dt;
            g.time -= dt;
            if (g.time <= 0) { g.time = 0; g.done = 'lose'; g.why = 'SHOP IS CLOSING'; return; }
            if (g.banner && (g.banner.t -= dt) <= 0) g.banner = null;
            if (inp.left || inp.right) inp.ptr.hover = false;
            P.moving = moveWithInput(P, inp, dt, 175, 0, GW - 37);
            P.anim += dt;

            if (ball.stuck) {
                ball.x = P.x + 27; ball.y = P.y - 3;
                ball.wait -= dt;
                if (inp.fireHit || inp.tap || inp.upHit || ball.wait <= 0) launch();
            } else {
                var n = 3;
                for (var k = 0; k < n; k++) {
                    var b = ball, sdt = dt / n;
                    b.x += b.vx * sdt; b.y += b.vy * sdt;
                    if (b.x - b.r < 0) { b.x = b.r; b.vx = Math.abs(b.vx); SFX.wall(); }
                    if (b.x + b.r > GW) { b.x = GW - b.r; b.vx = -Math.abs(b.vx); SFX.wall(); }
                    if (b.y - b.r < TOP) { b.y = TOP + b.r; b.vy = Math.abs(b.vy); SFX.wall(); }
                    var touched = false, i;
                    for (i = 0; i < hats.length && !touched; i++) {
                        var h = hats[i];
                        if (hitRect(h.x + 1, h.y, 10, 8)) {
                            touched = true;
                            h.hp--;
                            if (h.hp <= 0) {
                                hats.splice(i, 1);
                                g.score += 15;
                                fx.float(h.x + 6, h.y - 4, '+15');
                                fx.burst(h.x + 6, h.y + 4, [COL.gold, COL.white], 8, 40);
                                falling.push({ x: h.x, y: h.y, vx: b.vx * 0.25, vy: -30, kind: h.kind, rot: 0 });
                                SFX.pop();
                            } else {
                                SFX.thud();
                            }
                            setSpeed(Math.min(maxSpeed, Math.sqrt(b.vx * b.vx + b.vy * b.vy) + 2.5));
                        }
                    }
                    // shelves are one-way: the pom-pom pops up through them
                    // and lands on top, so it stays up among the hats a while
                    for (i = 0; i < shelves.length && !touched; i++) {
                        var s = shelves[i];
                        if (b.vy > 0 && b.x > s.x - 1 && b.x < s.x + s.w + 1 &&
                            b.y + b.r >= s.y && b.y + b.r - b.vy * sdt <= s.y + 1) {
                            touched = true;
                            b.y = s.y - b.r;
                            b.vy = -Math.abs(b.vy);
                            // and always rolls off sideways eventually, never
                            // bouncing on the spot between shelf and ceiling
                            var spd = Math.sqrt(b.vx * b.vx + b.vy * b.vy);
                            if (Math.abs(b.vx) < spd * 0.4) {
                                b.vx = (b.vx < 0 || (b.vx === 0 && Math.random() < 0.5) ? -1 : 1) * spd * 0.4;
                                b.vy = -Math.sqrt(spd * spd - b.vx * b.vx);
                            }
                            SFX.wall();
                            fx.burst(b.x, s.y, [COL.sand], 3, 20);
                        }
                    }
                    // the unicorn's head and back
                    var top = P.y + 3;
                    if (b.vy > 0 && b.y + b.r >= top && b.y + b.r <= top + 7 && b.x >= P.x + 2 && b.x <= P.x + 35) {
                        var off = clamp((b.x - (P.x + 20)) / 17, -1, 1);
                        var sp = Math.min(maxSpeed, Math.sqrt(b.vx * b.vx + b.vy * b.vy) + 1.5);
                        var ang = off * 1.05;
                        if (hats.length && hats.length <= 5) {
                            // the last few hats: the unicorn gets its eye in and aims for one
                            var aimAt = hats[Math.floor(Math.random() * hats.length)];
                            var ta = clamp(Math.atan2(aimAt.x + 6 - b.x, top - aimAt.y - 4), -1.1, 1.1);
                            ang = ang * 0.35 + ta * 0.65;
                        }
                        b.vx = Math.sin(ang) * sp;
                        b.vy = -Math.cos(ang) * sp;
                        b.y = top - b.r;
                        setSpeed(sp);
                        SFX.bounce();
                        fx.burst(b.x, b.y + 2, [COL.white, COL.lilac], 4, 25);
                    }
                    if (b.y - b.r > GH) {
                        g.lives--;
                        SFX.hurt();
                        fx.float(GW / 2, GH - 30, 'POM-POM LOST', COL.coral);
                        if (g.lives <= 0) { g.done = 'lose'; g.why = 'OUT OF POM-POMS'; return; }
                        resetBall();
                        break;
                    }
                }
            }

            falling = falling.filter(function (f) {
                f.vy += 170 * dt; f.x += f.vx * dt; f.y += f.vy * dt; f.rot += dt * 9;
                if (overlap(f.x + 2, f.y + 2, 8, 6, P.x + 6, P.y + 2, 26, 14)) {
                    g.score += 10;
                    fx.float(f.x + 6, f.y - 4, 'CAUGHT +10', COL.mint);
                    SFX.catch();
                    return false;
                }
                return f.y < GH + 10;
            });
            fx.update(dt);
            if (g.done) return;
            if (!hats.length) {
                g.score += g.lives * 50 + Math.floor(g.time) * 5;
                g.done = 'win';
            }
            g.progress = 1 - hats.length / total;
        }

        function render(ctx, rt) {
            // the shop: striped wallpaper
            rect(ctx, '#2a1530', 0, 0, GW, GH);
            ctx.fillStyle = '#331b3b';
            for (var x = 0; x < GW; x += 12) ctx.fillRect(x, 0, 6, GH);
            ctx.fillStyle = 'rgba(243,192,123,0.10)';
            for (x = 3; x < GW; x += 12) for (var y = 20 + (x % 24 ? 10 : 0); y < GH; y += 20) ctx.fillRect(x, y, 1, 1);
            // floor
            rect(ctx, '#4a2a2a', 0, GH - 3, GW, 3);
            rect(ctx, COL.brown, 0, GH - 3, GW, 1);
            // hat rail
            rect(ctx, COL.gold, 6, 14, GW - 12, 1);
            hats.forEach(function (h) {
                if (h.hook) rect(ctx, COL.dsand, h.x + 5, 15, 2, 2);
            });
            shelves.forEach(function (s) {
                rect(ctx, COL.brown, s.x, s.y, s.w, s.h);
                rect(ctx, COL.sand, s.x, s.y, s.w, 1);
                rect(ctx, '#5a3624', s.x + 3, s.y + 3, 2, 3);
                rect(ctx, '#5a3624', s.x + s.w - 5, s.y + 3, 2, 3);
            });
            var few = hats.length <= 3;
            hats.forEach(function (h) {
                blit(ctx, h.kind == 'tophat' && h.hp == 1 ? 'tophatHurt' : h.kind, h.x, h.y);
                if (few && Math.floor(rt * 4) % 2) rect(ctx, COL.gold, h.x + 5, h.y - 3, 1, 1);
            });
            falling.forEach(function (f) {
                ctx.save();
                ctx.translate(Math.round(f.x + 6), Math.round(f.y + 4));
                ctx.rotate(Math.round(f.rot / (Math.PI / 4)) * (Math.PI / 4));
                blit(ctx, f.kind, -6, -4);
                ctx.restore();
            });
            drawUnicorn(ctx, P.x, P.y, P.moving ? UNI_RUN[Math.floor(P.anim * 10) % 2] : UNI_STAND);
            blit(ctx, 'pom', ball.x - 2.5, ball.y - 2.5);
            if (ball.stuck && Math.floor(rt * 3) % 2) text(ctx, 'SPACE / TAP', ball.x, ball.y - 14, 6, COL.cream, 'center');
            fx.render(ctx);
        }

        g.update = update;
        g.peek = function () { return { P: P, ball: ball, hats: hats, falling: falling }; };
        g.render = render;
        return g;
    }

    // ================================================================
    // 4. TALL ORDER - catch and stack
    //    A trolley on a rail drops hats; catch them on your head and build
    //    a tower up to the gold line. Running makes the tower sway, and a
    //    sloppy catch leaves it leaning. Downvote pennants knock hats off.
    // ================================================================
    function createTower(level) {
        var L = Math.min(level, 8);
        var need = 8 + Math.floor(L * 0.75);
        var g = { score: 0, lives: 3, maxLives: 3, time: 45, timeMax: 45, done: null, inv: 0, banner: { str: 'STACK ' + need + ' HATS', t: 1.6 } };
        var P = { x: GW / 2 - 18, y: GH - 25, vx: 0, anim: 0, moving: false, mouseSteer: true };
        var HH = 7;                         // each hat adds 7 px (1 px of overlap)
        var stack = [], falling = [], tumbling = [], fx = new Fx(), stars = makeStars(35, 22, 110);
        var lean = 0, leanV = 0, wobble = 0;
        var trolley = { x: 60, dir: 1, speed: 48 + 6 * L, drop: 1.0, next: randomKind(), pennant: false };
        var gravity = 95 + 9 * L;

        function baseX() { return P.x + 20; }
        function baseY() { return P.y - 7; }   // top-left y of the first hat on the head
        function hatPos(i) {
            var cum = 0;
            for (var k = 0; k <= i; k++) cum += stack[k].off;
            return { x: baseX() + cum + lean * (i + 1) / 8, y: baseY() - i * HH };
        }
        function knockOff(n, why) {
            for (var k = 0; k < n && stack.length; k++) {
                var p = hatPos(stack.length - 1), h = stack.pop();
                tumbling.push({ x: p.x, y: p.y, vx: (Math.random() - 0.5) * 120 + lean * 6, vy: -60 - Math.random() * 40, kind: h.kind, rot: 0 });
            }
            if (why) fx.float(P.x + 26, baseY() - stack.length * HH - 10, why, COL.coral);
        }
        function topple() {
            var n = stack.length;
            knockOff(n, 'TIMBER!');
            lean = 0; leanV = 0;
            g.lives--;
            SFX.hurt();
            if (g.lives <= 0) { g.done = 'lose'; g.why = 'THE TOWER FELL'; }
        }

        function update(dt, inp) {
            g.time -= dt;
            if (g.time <= 0) { g.time = 0; g.done = 'lose'; g.why = 'OUT OF TIME'; return; }
            if (g.banner && (g.banner.t -= dt) <= 0) g.banner = null;

            var oldX = P.x;
            P.moving = moveWithInput(P, inp, dt, 125, 0, GW - 37);
            P.anim += dt;
            var vx = (P.x - oldX) / dt, acc = (vx - P.vx) / dt;
            P.vx = vx;

            // the tower: a damped spring that lags behind the unicorn, pulled
            // further over by however crooked the catches were
            var n = stack.length, cum = 0, com = 0;
            for (var i = 0; i < n; i++) { cum += stack[i].off; com += cum; }
            com = n ? com / n : 0;
            var k = 1 + n * 0.12;
            leanV += (-acc * 0.003 * k + com * 0.8 * k - lean * 14 - leanV * 5) * dt;
            lean += leanV * dt;
            wobble = Math.abs(lean + com) / 12;
            if (n >= 2 && Math.abs(lean + com * 0.6) > 14) topple();
            if (g.done) return;

            // trolley
            trolley.x += trolley.dir * trolley.speed * dt;
            if (trolley.x < 8) { trolley.x = 8; trolley.dir = 1; }
            if (trolley.x > GW - 20) { trolley.x = GW - 20; trolley.dir = -1; }
            if (Math.random() < dt * 0.25) trolley.dir = -trolley.dir;
            trolley.drop -= dt;
            if (trolley.drop <= 0 && falling.length < 2) {
                falling.push({ x: trolley.x, y: 20, vy: 12, kind: trolley.next, pennant: trolley.pennant });
                trolley.pennant = L >= 1 && Math.random() < 0.12 + 0.025 * L;
                trolley.next = randomKind();
                trolley.drop = Math.max(0.9, 1.7 - 0.08 * L) + Math.random() * 0.5;
            }

            falling = falling.filter(function (f) {
                var prevBottom = f.y + 8;
                f.vy += gravity * dt;
                f.y += f.vy * dt;
                var n2 = stack.length, top, sx, sw;
                if (n2) { top = hatPos(n2 - 1); sx = top.x; sw = 12; top = top.y; }
                else { top = P.y + 1; sx = P.x + 18; sw = 16; }
                if (f.y + 8 >= top && prevBottom <= top + 3 && f.x + 12 > sx + 2 && f.x < sx + sw - 2) {
                    if (f.pennant) {
                        knockOff(2, 'DOWNVOTED');
                        leanV += (Math.random() - 0.5) * 60;
                        fx.burst(f.x + 6, f.y + 4, [COL.plum, COL.white], 10, 50);
                        SFX.thud();
                        return false;
                    }
                    var off = clamp(Math.round(f.x - (n2 ? sx : baseX())), -5, 5);
                    stack.push({ kind: f.kind, off: off });
                    var pts = 10 * stack.length + (Math.abs(off) <= 1 ? 10 : 0);
                    g.score += pts;
                    fx.float(f.x + 6, f.y - 6, Math.abs(off) <= 1 ? 'NEAT +' + pts : '+' + pts, Math.abs(off) <= 1 ? COL.mint : COL.gold);
                    leanV += off * 3;
                    SFX.catch();
                    return false;
                }
                if (f.y > GH - 10) {
                    if (f.pennant) { fx.burst(f.x + 6, GH - 4, [COL.plum], 6, 30); return false; }
                    g.lives--;
                    SFX.hurt();
                    fx.burst(f.x + 6, GH - 4, [COL.coral, COL.sand], 10, 40);
                    fx.float(f.x + 6, GH - 18, 'DROPPED', COL.coral);
                    if (g.lives <= 0) { g.done = 'lose'; g.why = 'TOO MANY DROPPED'; }
                    return false;
                }
                return true;
            });
            tumbling = tumbling.filter(function (h) {
                h.vy += 220 * dt; h.x += h.vx * dt; h.y += h.vy * dt; h.rot += dt * 10;
                return h.y < GH + 12;
            });
            fx.update(dt);
            g.progress = Math.min(1, stack.length / need);
            if (!g.done && stack.length >= need) {
                g.score += g.lives * 50 + Math.floor(g.time) * 5;
                g.done = 'win';
                fx.burst(P.x + 26, baseY() - need * HH, [COL.gold, COL.white, COL.mint], 30, 80);
            }
        }

        function drawPennant(ctx, x, y) {
            for (var r = 0; r < 8; r++) rect(ctx, COL.plum, x + r * 0.75, y + r, 12 - r * 1.5, 1);
            rect(ctx, COL.white, x + 5, y + 1, 2, 3);
            rect(ctx, COL.white, x + 4, y + 3, 4, 1);
        }

        function render(ctx, rt) {
            drawSky(ctx, stars, rt, '#1b1030', '#4a2346');
            // far hills and the ground
            ctx.fillStyle = '#2b1838';
            for (var i = 0; i < GW; i += 4) ctx.fillRect(i, 118 + Math.round(Math.sin(i / 23) * 5 + Math.sin(i / 9) * 2), 4, 40);
            rect(ctx, COL.dsand, 0, GH - 2, GW, 2);
            rect(ctx, COL.sand, 0, GH - 3, GW, 1);
            // the goal line
            var gy = baseY() - (need - 1) * HH - 1;
            ctx.fillStyle = 'rgba(255,211,77,0.55)';
            for (var x = 0; x < GW; x += 6) ctx.fillRect(x, gy, 3, 1);
            text(ctx, 'GOAL', GW - 4, gy - 8, 6, COL.gold, 'right', false);
            // rail and trolley
            rect(ctx, COL.lilac, 0, 14, GW, 1);
            rect(ctx, COL.sand, trolley.x - 1, 11, 14, 5);
            rect(ctx, COL.dsand, trolley.x + 1, 15, 2, 2);
            rect(ctx, COL.dsand, trolley.x + 9, 15, 2, 2);
            rect(ctx, COL.lilac, trolley.x + 5, 16, 1, 3);
            if (trolley.drop < 0.9 || falling.length >= 2) {
                if (trolley.pennant) drawPennant(ctx, trolley.x, 19);
                else blit(ctx, trolley.next, trolley.x, 19);
            }
            falling.forEach(function (f) { if (f.pennant) drawPennant(ctx, f.x, f.y); else blit(ctx, f.kind, f.x, f.y); });
            drawUnicorn(ctx, P.x, P.y, P.moving ? UNI_RUN[Math.floor(P.anim * 10) % 2] : UNI_STAND);
            for (i = 0; i < stack.length; i++) {
                var p = hatPos(i);
                blit(ctx, stack[i].kind, p.x, p.y);
            }
            if (stack.length >= 2 && wobble > 0.6 && Math.floor(rt * 8) % 2) {
                var tp = hatPos(stack.length - 1);
                text(ctx, '!', tp.x + 14, tp.y - 2, 8, COL.coral, 'left');
            }
            tumbling.forEach(function (h) {
                ctx.save();
                ctx.translate(Math.round(h.x + 6), Math.round(h.y + 4));
                ctx.rotate(Math.round(h.rot / (Math.PI / 4)) * (Math.PI / 4));
                blit(ctx, h.kind, -6, -4);
                ctx.restore();
            });
            fx.render(ctx);
        }

        g.update = update;
        g.peek = function () { return { P: P, stack: stack, falling: falling, lean: lean, hatPos: hatPos, baseX: baseX }; };
        g.render = render;
        return g;
    }

    // ------------------------------------------------------- the line-up
    var GAMES = [
        {
            id: 'squall', title: 'HAT SQUALL', door: 'wardrobe', create: createSquall,
            line: 'Arrows slide, SPACE fires sparkles. Pop every hat before it lands.',
            touch: 'Hold and slide to move and fire.',
            hint: 'Something tall and plum, with light leaking out of it.',
            hat: { id: 'door-squall', name: 'Squall Chaser\'s Aviator', icon: '🪂', desc: 'Weathered the hat squall behind a secret door.' }
        },
        {
            id: 'snarl', title: 'SCARF SNARL', door: 'hatbox', create: createSnarl,
            line: 'Arrows move, SPACE shoots. Unravel the whole scarf. Moths help.',
            touch: 'Hold and drag to move and fire.',
            hint: 'A box far too big for any hat. The lid is loose.',
            hat: { id: 'door-snarl', name: 'Unraveller\'s Tam', icon: '🧶', desc: 'Unpicked an endless scarf behind a secret door.' }
        },
        {
            id: 'rally', title: 'HAT RACK RALLY', door: 'shop', create: createRally,
            line: 'Arrows move, SPACE launches. Head the pom-pom into every hat.',
            touch: 'Slide your finger to move, tap to launch.',
            hint: 'A tiny shop with the lights still on.',
            hat: { id: 'door-rally', name: 'Pom-Pom Captain\'s Bobble', icon: '🎀', desc: 'Emptied a hat shop with a pom-pom behind a secret door.' }
        },
        {
            id: 'tower', title: 'TALL ORDER', door: 'lift', create: createTower,
            line: 'Arrows move. Catch hats on your head; stack them to the gold line.',
            touch: 'Slide your finger to move.',
            hint: 'Going up? Somebody left a lift running.',
            hat: { id: 'door-tower', name: 'Tall Order Stovepipe', icon: '🏗️', desc: 'Balanced a tower of hats behind a secret door.' }
        }
    ];
    var BY_ID = {};
    GAMES.forEach(function (g) { BY_ID[g.id] = g; });
    var CORE = GAMES.slice();   // the four: the stairway's top step and the keeper hat
    // Another mod adds a door of its own with HatDash.secretDoors.addGame(def):
    // the fields of a GAMES entry, plus only() (doors come only while it is
    // true), drawDoor(ctx, x, y, now), tapAim (no lift above the fingertip)
    // and ownHud (it draws its own hud). It is extra: not in .games, so the
    // stairway never picks it, and not needed for the keeper hat.
    function offered(G) {
        if (!G.extra || typeof G.only != 'function') return true;
        try { return !!G.only(); } catch (e) { return false; }
    }
    function addGame(def) {
        if (!def || !def.id || BY_ID[def.id] || typeof def.create != 'function' || !def.hat || !def.hat.id) return false;
        def.extra = true;
        GAMES.push(def);
        BY_ID[def.id] = def;
        if (state && canRegister()) { try { HatDash.hats.register(hatDef(def.hat)); } catch (e) { } }
        try { renderSecrets(); renderPanel(); } catch (e) { }
        return true;
    }
    var KEEPER_HAT = { id: 'door-keeper', name: 'Doorkeeper\'s Key Crown', icon: '🗝️', desc: 'Found every secret door.' };

    // ------------------------------------------------------------ storage
    var memStore = {};
    function sget(k, d) {
        try { if (HatDash.store) return HatDash.store.get(k, d); } catch (e) { }
        return k in memStore ? memStore[k] : d;
    }
    function sset(k, v) {
        try { if (HatDash.store) { HatDash.store.set(k, v); return; } } catch (e) { }
        memStore[k] = v;
    }
    function obj(v) { return v && typeof v == 'object' ? v : {}; }
    var state = null;
    function loadState() {
        var s = obj(sget(STORE_KEY, null));
        s.found = obj(s.found);
        s.games = obj(s.games);
        s.hats = obj(s.hats);
        s.stars = typeof s.stars == 'number' ? s.stars : 0;
        return s;
    }
    function save() { sset(STORE_KEY, state); }
    function rec(id) {
        var r = state.games[id] = obj(state.games[id]);
        r.plays = r.plays || 0; r.wins = r.wins || 0; r.best = r.best || 0;
        return r;
    }
    function foundCount(list) { return (list || GAMES).filter(function (g) { return state.found[g.id]; }).length; }

    function hatDef(h) { return { id: h.id, name: h.name, icon: h.icon, desc: h.desc, secret: true }; }
    function canRegister() { return !!(HatDash.hats && typeof HatDash.hats.register == 'function'); }
    function grantHat(h) {
        if (state.hats[h.id]) return false;
        state.hats[h.id] = Date.now();
        save();
        if (canRegister()) {
            try { HatDash.hats.register(hatDef(h)); if (HatDash.hats.award(h.id)) return true; } catch (e) { }
        }
        if (HatDash.toast) HatDash.toast('Secret hat: ' + h.icon + ' ' + h.name, { kind: 'hat' });
        return true;
    }

    // =============================================================== doors
    // Drawn in run space, 22 x 34, standing on the ground.
    function drawDoor(ctx, kind, x, y, now) {
        x = Math.round(x);
        var glow = 0.55 + 0.45 * Math.sin(now / 260);
        var own = GAMES.filter(function (G) { return G.extra && G.door == kind && typeof G.drawDoor == 'function'; })[0];
        if (own) { try { own.drawDoor(ctx, x, y, now); } catch (e) { } return; }
        if (kind == 'wardrobe') {
            rect(ctx, COL.deep, x + 1, y + 5, 20, 27);
            rect(ctx, COL.plum, x + 2, y + 6, 18, 25);
            rect(ctx, COL.orange, x, y + 3, 22, 3);
            rect(ctx, COL.orange, x + 3, y + 1, 16, 2);
            rect(ctx, COL.gold, x + 10, y, 2, 2);
            rect(ctx, COL.lplum, x + 4, y + 8, 5, 9);
            rect(ctx, COL.lplum, x + 13, y + 8, 5, 9);
            rect(ctx, COL.lplum, x + 4, y + 19, 5, 10);
            rect(ctx, COL.lplum, x + 13, y + 19, 5, 10);
            ctx.globalAlpha *= glow;
            rect(ctx, COL.gold, x + 10, y + 6, 2, 25);
            ctx.globalAlpha /= glow;
            rect(ctx, COL.gold, x + 8, y + 17, 1, 2);
            rect(ctx, COL.gold, x + 13, y + 17, 1, 2);
            rect(ctx, COL.deep, x + 2, y + 31, 2, 3);
            rect(ctx, COL.deep, x + 18, y + 31, 2, 3);
        } else if (kind == 'hatbox') {
            rect(ctx, COL.dsky, x + 1, y + 10, 20, 23);
            rect(ctx, COL.sky, x + 2, y + 10, 18, 22);
            for (var i = 0; i < 4; i++) rect(ctx, COL.white, x + 3 + i * 5, y + 10, 2, 22);
            rect(ctx, COL.plum, x + 2, y + 19, 18, 3);
            rect(ctx, COL.coral, x + 9, y + 17, 4, 2);
            rect(ctx, COL.coral, x + 10, y + 19, 2, 3);
            ctx.globalAlpha *= glow;
            rect(ctx, COL.gold, x + 2, y + 8, 18, 2);
            ctx.globalAlpha /= glow;
            // the lid, tipped up on one side
            for (var k = 0; k < 22; k++) rect(ctx, k % 6 < 3 ? COL.dsky : COL.sky, x + k, y + 6 - Math.floor(k / 6), 1, 3);
            rect(ctx, COL.dsky, x + 2, y + 32, 18, 2);
        } else if (kind == 'lift') {
            // a little lift, its doors a crack open
            rect(ctx, COL.dsky, x, y + 2, 22, 32);
            rect(ctx, COL.lilac, x + 1, y + 3, 20, 31);
            rect(ctx, COL.ink, x + 6, y + 3, 10, 4);
            // the "going up" lamp
            ctx.globalAlpha *= glow;
            rect(ctx, COL.gold, x + 10, y + 4, 2, 1);
            rect(ctx, COL.gold, x + 9, y + 5, 4, 1);
            ctx.globalAlpha /= glow;
            rect(ctx, COL.sand, x + 3, y + 9, 8, 25);
            rect(ctx, COL.sand, x + 12, y + 9, 7, 25);
            rect(ctx, COL.dsand, x + 3, y + 9, 1, 25);
            rect(ctx, COL.dsand, x + 18, y + 9, 1, 25);
            ctx.globalAlpha *= glow;
            rect(ctx, COL.gold, x + 11, y + 9, 1, 25);
            ctx.globalAlpha /= glow;
            rect(ctx, COL.dsky, x + 20, y + 17, 1, 4);
            rect(ctx, COL.coral, x + 20, y + 18, 1, 1);
        } else {
            // hat shop
            rect(ctx, COL.dsand, x, y + 6, 22, 28);
            rect(ctx, COL.sand, x + 1, y + 7, 20, 27);
            for (var j = 0; j < 22; j += 2) {
                rect(ctx, (j / 2) % 2 ? COL.coral : COL.plum, x + j, y, 2, 6);
                if ((j / 2) % 2 === 0) rect(ctx, COL.plum, x + j, y + 6, 2, 1);
            }
            rect(ctx, COL.orange, x + 4, y + 12, 14, 22);
            rect(ctx, COL.sky, x + 7, y + 15, 8, 6);
            rect(ctx, COL.plum, x + 9, y + 16, 4, 3);
            rect(ctx, COL.plum, x + 8, y + 19, 6, 1);
            rect(ctx, COL.deep, x + 15, y + 24, 1, 2);
            ctx.globalAlpha *= glow;
            rect(ctx, COL.gold, x + 17, y + 12, 1, 22);
            ctx.globalAlpha /= glow;
        }
        // (no twinkles of its own any more: in a run it carries the glint,
        // the special tell, see installTell)
    }

    // ======================================================== the session
    var game = null;          // the mod's `game` object
    var ctl = null;           // the open mini-game session, if any
    var rafId = 0, manual = false, selfResume = false;
    var KEYMAP = {
        37: 'left', 65: 'left', 39: 'right', 68: 'right', 38: 'up', 87: 'up',
        40: 'down', 83: 'down', 32: 'fire', 90: 'fire', 88: 'fire', 13: 'fire', 27: 'esc'
    };

    function now() { return (root.performance && performance.now) ? performance.now() : Date.now(); }

    function open(gameId, opts) {
        opts = opts || {};
        if (ctl) return false;
        var G = BY_ID[gameId], R = root.Runner, r = R && R.instance_;
        if (!G || !r || !r.containerEl || r.banned) return false;
        // also freeze the first hop and the intro (a mini-game opened from the panel
        // before the first run): otherwise that run starts and crashes unseen
        // opts.fromRun: the caller has already stopped the run (a stairway's
        // top step) and hands it over: this door resumes it, after its 3-2-1
        var fromRun = opts.fromRun ? !!(r.runActive && !r.crashed) : !!(r.playing && !r.crashed);
        if (fromRun && r.playing) r.stop();

        var box = r.containerEl;
        var cv = document.createElement('canvas');
        cv.setAttribute('aria-label', G.title);
        Object.assign(cv.style, {
            position: 'absolute', left: '0', top: '0', width: '100%', height: '100%',
            zIndex: '5', touchAction: 'none', cursor: 'default', imageRendering: 'pixelated'
        });
        box.appendChild(cv);
        // a way out for fingers (keyboards have Esc)
        var xb = document.createElement('button');
        xb.type = 'button';
        xb.tabIndex = -1;
        xb.textContent = '✕';
        xb.setAttribute('aria-label', 'Leave the door');
        Object.assign(xb.style, {
            position: 'absolute', right: '4px', bottom: '4px', zIndex: '6', width: '44px', height: '44px',
            minHeight: '0', padding: '0', font: 'bold 20px sans-serif', lineHeight: '44px', color: '#fff',
            background: 'rgba(20,13,36,0.6)', border: '0', borderRadius: '22px', touchAction: 'manipulation',
            cursor: 'pointer'
        });
        ['pointerdown', 'touchstart', 'touchend', 'mousedown', 'mouseup', 'click'].forEach(function (t) {
            xb.addEventListener(t, function (e) {
                e.stopPropagation();
                if (e.cancelable) e.preventDefault();
                if (t == 'pointerdown') escape();
            }, { passive: false });
        });
        box.appendChild(xb);
        ctl = {
            game: G, r: r, fromRun: fromRun, box: box, cv: cv, xb: xb, ctx: cv.getContext('2d'),
            prevHeight: box.style.height, space: 'run', phase: 'irisIn', t: 0, acc: 0, last: 0,
            inst: null, keys: { down: !!opts.downHeld }, edge: {}, paused: false, result: null,
            ptr: { on: false, x: GW / 2, y: GH / 2, tap: false, hover: false },
            downHeld: !!opts.downHeld, jumpHeld: {},
            center: opts.center || { x: RUN_W / 2, y: RUN_H / 2 }
        };
        hideEnterButton();
        root.addEventListener('keydown', onKey, true);
        root.addEventListener('keyup', onKey, true);
        document.addEventListener('visibilitychange', onVisibility);
        cv.addEventListener('pointerdown', onPointerDown);
        cv.addEventListener('pointermove', onPointerMove);
        cv.addEventListener('pointerup', onPointerUp);
        cv.addEventListener('pointercancel', onPointerUp);
        cv.addEventListener('pointerleave', onPointerLeave);
        ['touchstart', 'touchend', 'touchmove', 'mousedown', 'mouseup', 'click', 'contextmenu'].forEach(function (t) {
            cv.addEventListener(t, stopper, { passive: false });
        });
        SFX.door();
        render();
        rafId = requestAnimationFrame(frame);
        return true;
    }

    function close(resume) {
        var c = ctl;
        if (!c) return;
        ctl = null;
        if (rafId) cancelAnimationFrame(rafId);
        rafId = 0;
        root.removeEventListener('keydown', onKey, true);
        root.removeEventListener('keyup', onKey, true);
        document.removeEventListener('visibilitychange', onVisibility);
        if (c.cv.parentNode) c.cv.parentNode.removeChild(c.cv);
        if (c.xb && c.xb.parentNode) c.xb.parentNode.removeChild(c.xb);
        c.box.style.height = c.prevHeight;
        var r = c.r, R = root.Runner;
        if (resume && c.fromRun && R && r === R.instance_ && !r.crashed && !r.banned && !r.playing) {
            if (r.runActive && !c.downHeld && r.tRex && r.tRex.ducking) r.input('d'); // an ordinary, logged key-up
            // same for the jump key: released in here, the engine never saw it
            if (r.runActive && !c.jumpHeld[38] && !c.jumpHeld[32] && r.tRex && r.tRex.jumping) r.input('j');
            selfResume = true;
            try { r.play(); } finally { selfResume = false; }
        }
        renderPanel();
    }

    // The mini-game is 2:1. On a phone on its side half the width is taller
    // than the screen: then it is as tall as the screen, and narrower.
    function fitGame(c) {
        var w = c.box.clientWidth, h = Math.round(w / 2);
        var vh = root.innerHeight || h;
        if (h > vh - 16) h = Math.max(120, vh - 16);
        var want = h + 'px';
        if (c.box.style.height != want) c.box.style.height = want;
        var cw = Math.min(w, h * 2);
        var wantW = cw < w ? cw + 'px' : '100%';
        if (c.cv.style.width != wantW) {
            c.cv.style.width = wantW;
            c.cv.style.left = cw < w ? Math.round((w - cw) / 2) + 'px' : '0';
        }
    }
    function expand() {
        var c = ctl;
        c.space = 'game';
        fitGame(c);
        try {
            var rc = c.box.getBoundingClientRect();
            if (rc.top < 0 || rc.bottom > (root.innerHeight || rc.bottom)) c.box.scrollIntoView({ block: 'nearest' });
        } catch (e) { }
    }
    function collapse() {
        var c = ctl;
        c.box.style.height = c.prevHeight;
        c.cv.style.width = '100%';
        c.cv.style.left = '0';
        c.space = 'run';
    }

    function startPressed() {
        var e = ctl.edge;
        return !!(e.fire || e.up || ctl.ptr.tap);
    }

    function advance(dt) {
        var c = ctl;
        c.t += dt;
        switch (c.phase) {
            case 'irisIn':
                if (c.t >= 0.55) {
                    expand();
                    c.level = Math.min(rec(c.game.id).plays, 9);
                    c.inst = c.game.create(c.level);
                    c.phase = 'title';
                    c.t = 0;
                }
                break;
            case 'title':
                if (c.t > 0.3 && startPressed()) {
                    rec(c.game.id).plays++;
                    save();
                    c.phase = 'play';
                    c.t = 0;
                    SFX.start();
                }
                break;
            case 'play':
                c.inst.update(dt, input());
                if (c.inst.done) finish(c.inst.done == 'win');
                break;
            case 'result':
                if (c.t > 3.2 || (c.t > 1 && startPressed())) { c.phase = 'irisOut'; c.t = 0; }
                break;
            case 'irisOut':
                if (c.t >= 0.4) {
                    collapse();
                    if (c.fromRun && runWaiting()) {
                        c.phase = 'countdown';
                        c.t = 0;
                        c.beeped = 0;
                    } else {
                        close(false);
                    }
                }
                break;
            case 'countdown':
                var n = Math.floor(c.t / 0.65);
                if (n >= c.beeped && n < 3) { c.beeped = n + 1; SFX.count(false); }
                if (c.t >= 1.95) { SFX.count(true); close(true); }
                break;
        }
    }

    function runWaiting() {
        var r = ctl.r;
        return r === root.Runner.instance_ && !r.crashed && !r.banned;
    }

    function input() {
        var c = ctl, k = c.keys, e = c.edge;
        return {
            left: !!k.left, right: !!k.right, up: !!k.up, down: !!k.down, fire: !!k.fire,
            fireHit: !!e.fire, upHit: !!e.up, tap: c.ptr.tap, ptr: c.ptr
        };
    }

    function finish(win) {
        var c = ctl, G = c.game, inst = c.inst, r = rec(G.id);
        var res = { win: win, score: inst.score, stars: 0, newBest: false, hat: null, why: inst.why || '' };
        if (inst.score > r.best) { r.best = inst.score; res.newBest = r.wins + (win ? 1 : 0) > 0 || r.plays > 1; }
        if (win) {
            r.wins++;
            res.stars = 1 + (inst.lives == inst.maxLives ? 1 : 0) + (inst.time > inst.timeMax * 0.3 ? 1 : 0);
            state.stars += res.stars;
            if (!state.hats[G.hat.id]) { grantHat(G.hat); res.hat = G.hat; }
            SFX.win();
        } else {
            SFX.lose();
        }
        save();
        c.result = res;
        c.phase = 'result';
        c.t = 0;
        renderPanel();
    }

    function escape() {
        var c = ctl;
        if (!c) return;
        if (c.paused) c.paused = false;
        if (c.phase == 'play') {
            c.inst.done = 'lose';
            c.inst.why = 'YOU LEFT EARLY';
            finish(false);
            c.t = 0.8; // short result
        } else if (c.phase == 'title' || c.phase == 'result') {
            c.phase = 'irisOut';
            c.t = 0;
        } else if (c.phase == 'irisIn') {
            c.phase = 'countdown';
            c.t = 0;
            c.beeped = 0;
            if (!c.fromRun) close(false);
        }
        // during the countdown Escape does nothing: the run is about to go
    }

    function tickOnce() {
        var c = ctl;
        try {
            if (c.paused) {
                if (startPressed()) c.paused = false;
            } else {
                advance(STEP);
            }
        } catch (err) {
            console.error('secret-doors:', err);
            close(true); // whatever happened, never leave the run frozen
        }
        if (ctl) { ctl.edge = {}; ctl.ptr.tap = false; }
    }

    function frame(ts) {
        rafId = 0;
        var c = ctl;
        if (!c) return;
        var dt = c.last ? Math.min(0.1, (ts - c.last) / 1000) : 0;
        c.last = ts;
        if (!manual) {
            c.acc += dt;
            var n = 0;
            while (c.acc >= STEP && n < 6 && ctl === c) { c.acc -= STEP; tickOnce(); n++; }
            if (n >= 6) c.acc = 0;
        }
        if (ctl === c) {
            rafId = requestAnimationFrame(frame); // first: a drawing error must not freeze the session
            try { render(); } catch (err) { console.error('secret-doors:', err); }
        }
    }

    // --------------------------------------------------------- listeners
    function onKey(e) {
        var c = ctl;
        if (!c) return;
        if (e.ctrlKey || e.metaKey || e.altKey) return;
        var tag = e.target && e.target.tagName;
        if (/^(INPUT|TEXTAREA|SELECT)$/.test(tag || '')) return;
        var k = e.keyCode, down = e.type == 'keydown';
        if (k == 40) c.downHeld = down;
        if (k == 38 || k == 32) c.jumpHeld[k] = down; // the engine's jump keys
        var name = KEYMAP[k];
        if (!name) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        if (down) ac();
        if (name == 'esc') { if (down && !e.repeat) escape(); return; }
        if (down) {
            if (!c.keys[name]) c.edge[name] = true;
            c.keys[name] = true;
            c.ptr.hover = false;
        } else {
            c.keys[name] = false;
        }
    }
    function ptrPos(e) {
        var c = ctl, rc = c.cv.getBoundingClientRect();
        var lw = c.space == 'game' ? GW : RUN_W, lh = c.space == 'game' ? GH : RUN_H;
        c.ptr.x = (e.clientX - rc.left) / (rc.width || 1) * lw;
        c.ptr.y = (e.clientY - rc.top) / (rc.height || 1) * lh;
        // steer from a little above the fingertip, so the thumb does not hide the player
        if (e.pointerType == 'touch' && c.space == 'game' && !(c.game && c.game.tapAim)) c.ptr.y -= 22;
    }
    function onPointerDown(e) {
        if (!ctl) return;
        e.preventDefault();
        e.stopPropagation();
        ac();
        ptrPos(e);
        ctl.ptr.on = true;
        ctl.ptr.tap = true;
        ctl.ptr.hover = e.pointerType == 'mouse';
        try { ctl.cv.setPointerCapture(e.pointerId); } catch (err) { }
    }
    function onPointerMove(e) {
        if (!ctl) return;
        e.stopPropagation();
        ptrPos(e);
        if (e.pointerType == 'mouse') ctl.ptr.hover = true;
    }
    function onPointerUp(e) {
        if (!ctl) return;
        e.stopPropagation();
        ctl.ptr.on = false;
    }
    function onPointerLeave() { if (ctl) ctl.ptr.hover = false; }
    function stopper(e) {
        e.stopPropagation();
        if (e.cancelable && e.type != 'click') e.preventDefault();
    }
    function onVisibility() {
        if (document.hidden && ctl) {
            ctl.paused = true;
            if (ctl.phase == 'countdown') { ctl.t = 0; ctl.beeped = 0; }
            ctl.keys = { down: ctl.keys.down };
            ctl.ptr.on = false;
        }
    }

    // ------------------------------------------------------------ drawing
    function iris(ctx, w, h, cx, cy, rad, color) {
        rad = Math.max(0, Math.round(rad / 3) * 3); // stepped, for a pixel feel
        ctx.beginPath();
        ctx.rect(0, 0, w, h);
        if (rad > 0) ctx.arc(cx, cy, rad, 0, Math.PI * 2, true);
        ctx.fillStyle = color;
        ctx.fill('evenodd');
        if (rad > 0) {
            for (var i = 0; i < 10; i++) {
                var a = i / 10 * Math.PI * 2 + rad / 40;
                rect(ctx, COL.gold, cx + Math.cos(a) * rad, cy + Math.sin(a) * rad, 2, 2);
            }
        }
    }
    function ease(k) { k = clamp(k, 0, 1); return k * k * (3 - 2 * k); }

    function render() {
        var c = ctl;
        if (!c) return;
        var cv = c.cv, dpr = root.devicePixelRatio || 1;
        if (c.space == 'game') fitGame(c); // follows rotation and resizing
        var w = cv.clientWidth || RUN_W, h = cv.clientHeight || RUN_H;
        var bw = Math.max(1, Math.round(w * dpr)), bh = Math.max(1, Math.round(h * dpr));
        if (cv.width != bw || cv.height != bh) { cv.width = bw; cv.height = bh; }
        var ctx = c.ctx;
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, bw, bh);
        ctx.imageSmoothingEnabled = false;
        var rt = now() / 1000;
        if (c.space == 'run') {
            var k = bw / RUN_W;
            ctx.setTransform(k, 0, 0, bh / RUN_H, 0, 0);
            renderRun(ctx, c, rt);
        } else {
            var kg = bw / GW;
            ctx.setTransform(kg, 0, 0, bh / GH, 0, 0);
            renderGame(ctx, c, rt);
        }
        if (c.paused) {
            var lw = c.space == 'game' ? GW : RUN_W, lh = c.space == 'game' ? GH : RUN_H;
            ctx.fillStyle = 'rgba(20,13,36,0.75)';
            ctx.fillRect(0, 0, lw, lh);
            var pk = c.space == 'game' ? gk(c) : rk(c);
            text(ctx, 'PAUSED', lw / 2, lh / 2 - 16 * pk, Math.round((c.space == 'game' ? 12 : 20) * pk), COL.gold, 'center');
            text(ctx, TOUCHY ? 'Tap to carry on' : 'SPACE or tap to carry on', lw / 2, lh / 2 + (c.space == 'game' ? 2 : 10),
                Math.round((c.space == 'game' ? 7 : 12) * pk), COL.cream, 'center');
        }
    }

    // Text scale. The mini-game world (300 wide) is shown 600px wide on a
    // computer but ~330px on a phone, the run (600 wide) at ~330px: words drawn
    // for the computer came out around 8px tall. Bigger there.
    function gk(c) { var w = c.cv.clientWidth; return w > 0 && w < 500 ? 1.45 : 1; }
    function rk(c) { var w = c.cv.clientWidth; return w > 0 && w < 500 ? 1.8 : 1; }

    function renderRun(ctx, c, rt) {
        var cx = c.center.x, cy = c.center.y;
        if (c.phase == 'irisIn') {
            iris(ctx, RUN_W, RUN_H, cx, cy, 640 * (1 - ease(c.t / 0.5)), '#140d24');
        } else if (c.phase == 'countdown') {
            if (c.t < 0.35) iris(ctx, RUN_W, RUN_H, cx, cy, 640 * ease(c.t / 0.35), '#140d24');
            var n = 3 - Math.floor(c.t / 0.65);
            if (n >= 1) {
                var f = (c.t % 0.65) / 0.65;
                ctx.globalAlpha = 0.85;
                ctx.fillStyle = COL.ink;
                ctx.beginPath();
                ctx.arc(RUN_W / 2, RUN_H / 2 - 8, 24, 0, Math.PI * 2);
                ctx.fill();
                ctx.globalAlpha = 1;
                text(ctx, String(n), RUN_W / 2, RUN_H / 2 - 26 - (1 - f) * 2, 32, COL.gold, 'center');
                var k = rk(c);
                text(ctx, 'BACK TO THE RUN', RUN_W / 2, RUN_H / 2 + 22, Math.round(10 * k), COL.plum, 'center', COL.white);
            }
        }
    }

    function renderGame(ctx, c, rt) {
        var inst = c.inst, G = c.game;
        if (!inst) return;
        inst.render(ctx, rt);
        if ((c.phase == 'play' || c.phase == 'result' || c.phase == 'irisOut') && !(G && G.ownHud)) hud(ctx, inst, rt);
        if (c.phase == 'title') {
            ctx.fillStyle = 'rgba(20,13,36,0.78)';
            ctx.fillRect(0, 0, GW, GH);
            rect(ctx, COL.plum, 30, 26, GW - 60, 1);
            rect(ctx, COL.plum, 30, 118, GW - 60, 1);
            var k = gk(c), narrow = k > 1, s7 = Math.round(7 * k);
            text(ctx, 'BEHIND THE DOOR...', GW / 2, 31, s7, COL.lilac, 'center');
            text(ctx, G.title, GW / 2, 44, 20, COL.gold, 'center', COL.plum);
            if (!narrow) {
                text(ctx, G.line, GW / 2, 70, 7, COL.cream, 'center', undefined, GW - 16);
                text(ctx, 'Touch: ' + G.touch, GW / 2, 81, 7, COL.lilac, 'center', undefined, GW - 16);
            } else if (TOUCHY) {
                text(ctx, G.touch, GW / 2, 72, s7, COL.cream, 'center', undefined, GW - 16);
            } else {
                text(ctx, G.line, GW / 2, 72, 7, COL.cream, 'center', undefined, GW - 16);
            }
            var r = rec(G.id);
            text(ctx, 'LEVEL ' + (c.level + 1) + (r.best ? '   BEST ' + r.best : ''), GW / 2, narrow ? 89 : 96, s7, COL.sky, 'center');
            if (Math.floor(rt * 2.5) % 2) text(ctx, TOUCHY ? 'TAP TO START' : 'SPACE / TAP TO START', GW / 2, narrow ? 103 : 106, Math.round(8 * k), COL.white, 'center');
            if (!TOUCHY) text(ctx, 'ESC leaves', 4, GH - 9, 5, COL.lilac, 'left', false); // the ✕ sits bottom right
            if (c.t < 0.35) iris(ctx, GW, GH, GW / 2, GH / 2, 340 * ease(c.t / 0.35), '#140d24');
        } else if (c.phase == 'play') {
            if (inst.banner && !c.paused) {
                var a = Math.min(1, inst.banner.t * 2);
                ctx.globalAlpha = a;
                text(ctx, inst.banner.str, GW / 2, 58, 12, COL.gold, 'center', COL.plum);
                ctx.globalAlpha = 1;
            }
        } else if (c.phase == 'irisOut' && !c.result) {
            // left from the title screen (Esc): there is no result to show
            iris(ctx, GW, GH, GW / 2, GH / 2, 340 * (1 - ease(c.t / 0.38)), '#140d24');
        } else if (c.phase == 'result' || c.phase == 'irisOut') {
            var res = c.result, k = gk(c), s7 = Math.round(7 * k);
            ctx.fillStyle = 'rgba(20,13,36,0.72)';
            ctx.fillRect(0, 12, GW, GH - 12);
            text(ctx, res.win ? 'CLEARED!' : 'THE HATS WIN', GW / 2, 30, 18, res.win ? COL.gold : COL.coral, 'center', COL.plum);
            if (!res.win && res.why) text(ctx, res.why, GW / 2, 52, s7, COL.lilac, 'center');
            text(ctx, 'SCORE ' + res.score + (res.newBest ? '  NEW BEST!' : ''), GW / 2, k > 1 ? 65 : 64, Math.round(9 * k), COL.cream, 'center');
            if (res.win) {
                for (var i = 0; i < 3; i++) {
                    ctx.globalAlpha = i < res.stars ? 1 : 0.25;
                    blit(ctx, 'star', GW / 2 - 20 + i * 15, 80, 2);
                }
                ctx.globalAlpha = 1;
                text(ctx, '+' + res.stars + ' BONUS STAR' + (res.stars > 1 ? 'S' : '') + ' (your run score is untouched)', GW / 2, 95, s7, COL.lilac, 'center');
                if (res.hat) text(ctx, 'SECRET HAT: ' + res.hat.name.toUpperCase(), GW / 2, k > 1 ? 108 : 106, s7, COL.mint, 'center');
            } else {
                text(ctx, 'The door will be back. It gets harder each time.', GW / 2, 86, s7, COL.lilac, 'center');
            }
            if (c.phase == 'irisOut') iris(ctx, GW, GH, GW / 2, GH / 2, 340 * (1 - ease(c.t / 0.38)), '#140d24');
            else if (c.t > 1 && Math.floor(rt * 2.5) % 2) {
                var back = c.fromRun ? 'BACK TO THE RUN' : 'TO CLOSE';
                text(ctx, (TOUCHY ? 'TAP' : 'SPACE / TAP') + (c.fromRun ? ': ' : ' ') + back, GW / 2, k > 1 ? 124 : 124, Math.round(6 * k * (k > 1 ? 1.1 : 1)), COL.white, 'center');
            }
        }
    }

    function hud(ctx, inst, rt) {
        ctx.fillStyle = 'rgba(10,6,20,0.65)';
        var big = ctl && gk(ctl) > 1;
        ctx.fillRect(0, 0, GW, big ? 13 : 10);
        text(ctx, String(inst.score), 4, 2, big ? 10 : 7, COL.white, 'left', false);
        for (var i = 0; i < inst.maxLives; i++) blit(ctx, i < inst.lives ? 'heart' : 'heartOff', GW - 8 - i * 7, 3);
        var k = inst.time / inst.timeMax, low = k < 0.25;
        rect(ctx, '#3a2a4a', 100, 4, 100, 2);
        rect(ctx, low && Math.floor(rt * 4) % 2 ? COL.coral : COL.gold, 100, 4, Math.round(100 * k), 2);
        if (inst.progress != null) {
            rect(ctx, '#3a2a4a', 210, 4, 50, 2);
            rect(ctx, COL.mint, 210, 4, Math.round(50 * inst.progress), 2);
        }
    }

    // ====================================================== doors in a run
    var door = null;             // { gameId, kind, anchor, off, age, used, fade }
    var nextDoorAt = Infinity, armed = false, forced = null;
    var enterBtn = null;
    var TOUCHY = false;
    var tell = null;                 // HatDash.specialTell

    function score(r) {
        try { return r.distanceMeter.getActualDistance(Math.ceil(r.distanceRan)); } catch (e) { return 0; }
    }
    function pickGame() {
        if (forced) { var f = forced; forced = null; return f; }
        var avail = GAMES.filter(offered);
        var fresh = avail.filter(function (g) { return !state.found[g.id]; });
        var pool = fresh.length ? fresh : avail;
        return pool[Math.floor(Math.random() * pool.length)].id;
    }
    function scheduleNext(r, first) {
        // a newcomer meets the stairway first (mods/stairway.js): the first door a little later
        var rookie = first && HatDash.stairway && HatDash.stairway.rookie && HatDash.stairway.rookie();
        nextDoorAt = first ? (rookie ? 320 : 150) + Math.random() * 100 : score(r) + 300 + Math.random() * 200;
        armed = false;
    }

    // Coming back from a door must never cost the run. The run is only stopped
    // while the door is open, so it carries on from the very tick the unicorn
    // went in: whatever was ahead then is ahead now, after a 3-2-1. So a door
    // stands well ahead of the next stack: at the latest moment it can be
    // entered (its centre 10 px behind the unicorn) the next stack is still
    // RETURN_TICKS of running away (0.4 s at that speed, plus 10% for a
    // pennant flying a little faster). And it is only entered while nothing
    // is closer than ENTER_MIN_TICKS ahead (clearAhead): a phone's ENTER shows
    // early, and a pennant can catch up. Fast runs (speed above about 18,
    // score ~1,500) have no stretch that long, so doors stop coming there.
    var RETURN_TICKS = 24, ENTER_MIN_TICKS = 18;
    var BEHIND = 10, FRONT = 74;     // entry window behind the unicorn; its front
    var pending = null;              // a stack whose gap may hold the door (decided next tick)

    // When a stack A is made, the engine has already chosen the gap to the next
    // one: B appears once A's right edge + A.gap is on screen, so the stretch
    // A..B is at least min(A.gap, 600). The door goes into that stretch, as far left of B
    // as fairness asks, and scrolls in from the right edge like everything else.
    function onObstacle(o) {
        if (!armed || door || !o || !o.typeConfig || !/^CACTUS/.test(o.typeConfig.type) || !(o.gap > 0)) return;
        pending = o; // decided on the next tick, once mods/stairway.js has had its say about this gap
    }

    function placeDoor(r, o) {
        // a gap wider than the course means "once A has left it": B then
        // comes in at the right edge, 600 px or more behind A
        var gap = Math.min(o.gap, RUN_W);
        // an Arcade boss parks a spare stack far off the course mid-fight (mods/relaxed.js,
        // hdBossHold): a door on it would drift in from 100,000 px away. Wait for the next one
        if (o.hdBossHold || o.xPos > 4 * r.dimensions.WIDTH) return false;
        var lead = BEHIND + FRONT + RETURN_TICKS * r.currentSpeed * 1.1; // door centre to B
        var off = o.width + gap - lead - DOOR_W / 2;                      // A's left edge to the door
        if (off - o.width < 10) return false;          // too short a stretch: wait for the next one
        var id = pickGame();
        door = { gameId: id, kind: BY_ID[id].door, anchor: o, off: off, x: o.xPos + off, dx: 0, x0: Math.random() * 9, age: 0, used: false, fade: 1 };
        armed = false;
        return true;
    }

    function onTick(r) {
        if (pending) {
            var o = pending, sw = HatDash.stairway && HatDash.stairway.course;
            pending = null;
            // a stairway took this gap (mods/stairway.js): wait for the next one
            if (armed && !door && !(sw && sw.anchor === o) && r.horizon.obstacles.indexOf(o) >= 0) placeDoor(r, o);
        }
        if (!door && !armed && r.runActive && score(r) >= nextDoorAt) armed = true;
    }

    /** nothing on the course would be on the unicorn sooner than ENTER_MIN_TICKS after the 3-2-1 */
    function clearAhead(r) {
        var t = r.tRex, obs = r.horizon.obstacles, front = t.xPos + FRONT;
        var need = ENTER_MIN_TICKS * r.currentSpeed;
        for (var i = 0; i < obs.length; i++) {
            var o = obs[i];
            if (o.xPos + o.width <= t.xPos) continue;        // passed
            if (o.xPos < front) {
                if (t.jumping) continue;                     // in the air over it: that jump goes on as it was
                return false;
            }
            if (o.xPos - front < need) return false;
        }
        return true;
    }

    /** the door in the run, as it stands (drawing only) */
    function paintDoor(ctx, ms) {
        ctx.save();
        var fadeIn = Math.min(1, door.age / 15) * (door.used ? door.fade : 1);
        // see-through, so the lane shows through it: a door is never a thing
        // to jump over (obstacles are opaque and ink-outlined)
        ctx.globalAlpha = fadeIn * DOOR_ALPHA;
        drawDoor(ctx, door.kind, door.x, DOOR_Y, ms);
        // and the special tell, the same glint stairways carry
        ctx.globalAlpha = fadeIn;
        if (tell) tell.draw(ctx, door.x + DOOR_W + 1, DOOR_Y + 1, door.x0 || 0);
        ctx.restore();
    }

    function onDraw(ctx, r) {
        if (!door) return;
        var t = r.tRex;
        // follow the stack before it; once that stack has left the course,
        // keep its last step (the door outlives it)
        if (r.horizon.obstacles.indexOf(door.anchor) >= 0) {
            var nx = door.anchor.xPos + door.off;
            door.dx = nx - door.x;
            door.x = nx;
        } else door.x += door.dx;
        // its stack was parked off the course by a boss after all: drop it, keep the door armed
        if (!door.used && door.x > 4 * r.dimensions.WIDTH) { door = null; armed = true; hideEnterButton(); return; }
        // went by without anybody going in: noted for the game-over card
        if (!door.used && !door.passed && t && door.x + DOOR_W < t.xPos) {
            door.passed = true;
            secretPassed('door', score(r));
        }
        if (door.x + DOOR_W < -8) {
            door = null;
            hideEnterButton();
            scheduleNext(r, false);
            return;
        }
        var ms = now();
        if (door.used) {
            door.fade -= 1 / 30;
            if (door.fade <= 0) { door = null; scheduleNext(r, false); return; }
        }
        door.age++;
        paintDoor(ctx, ms);
        // the door stands in front of the ground but behind the unicorn: draw
        // the unicorn again, with the frame the engine drew this tick
        // (Trex.draw only paints; it changes nothing)
        if (t && !r.crashed && door.x < t.xPos + 74 && door.x + DOOR_W > t.xPos && t.currentAnimFrames &&
            t.status != 'WAITING') {
            var fr = t.currentAnimFrames, i = t.currentFrame;
            if (t.timer === 0 && fr.length > 1) i = (i - 1 + fr.length) % fr.length;
            try { t.draw(fr[i], 0); } catch (e) { }
        }
        if (door.used || !r.runActive || r.crashed || !r.playing || !t) return;
        // the bot (Watch the bot) runs past doors: it lands from a speed drop
        // still ducking for a tick, which would open one in the demo
        if (HatDash.botRunning) { hideEnterButton(); return; }

        var center = door.x + DOOR_W / 2;
        var near = center >= t.xPos - 6 && center <= t.xPos + FRONT;
        if (t.ducking && !t.jumping && near && clearAhead(r)) {
            enterDoor(r, true);
            return;
        }
        if (TOUCHY) {
            // ~0.75s at the speeds doors appear at (220 gave a third of a second),
            // and only while the way back is clear (a stack before the door: not yet)
            if (center >= t.xPos - BEHIND && center <= t.xPos + 400 && clearAhead(r)) showEnterButton();
            else hideEnterButton();
        }
    }

    function enterDoor(r, ducked) {
        if (!door || door.used || ctl) return;
        door.used = true;
        hideEnterButton();
        enterGame(door.gameId, { downHeld: ducked, center: { x: door.x + DOOR_W / 2, y: DOOR_Y + 17 } });
    }

    /** go through a door to game id: counts it as found (also used by mods/stairway.js) */
    function enterGame(id, opts) {
        if (ctl || !BY_ID[id]) return false;
        var first = !foundCount();
        var isNew = !state.found[id];
        if (isNew) {
            state.found[id] = Date.now();
            save();
        }
        var ok = open(id, opts);
        if (isNew) {
            renderSecrets();
            var n = secretCount();
            if (HatDash.toast) HatDash.toast((first ? 'You found a secret door' : 'Another secret door') +
                ' (secret ' + n.found + ' of ' + n.total + ', listed under the game).', { kind: 'hat' });
            if (isNew && !BY_ID[id].extra && foundCount(CORE) == CORE.length) grantHat(KEEPER_HAT);
            ensurePanel();
        }
        return ok;
    }

    function showEnterButton() {
        var r = root.Runner.instance_;
        if (!enterBtn) {
            enterBtn = document.createElement('button');
            enterBtn.type = 'button';
            enterBtn.tabIndex = -1;
            enterBtn.textContent = '▼ ENTER';
            Object.assign(enterBtn.style, {
                position: 'absolute', left: '50%', top: '4px', transform: 'translateX(-50%)', zIndex: '4', display: 'none',
                font: 'bold 16px ui-monospace, Menlo, Consolas, monospace', color: '#fff',
                background: COL.plum, border: '2px solid ' + COL.gold, borderRadius: '6px',
                minHeight: '44px', minWidth: '120px', padding: '8px 14px', touchAction: 'manipulation'
            });
            ['touchstart', 'touchend', 'mousedown', 'mouseup', 'click'].forEach(function (t) {
                enterBtn.addEventListener(t, function (e) {
                    e.stopPropagation();
                    if (e.cancelable) e.preventDefault();
                }, { passive: false });
            });
            enterBtn.addEventListener('pointerdown', function (e) {
                e.stopPropagation();
                e.preventDefault();
                var rr = root.Runner.instance_;
                if (rr && door && !door.used && rr.runActive && rr.playing && !rr.crashed && clearAhead(rr)) enterDoor(rr, false);
            });
        }
        if (r && r.containerEl && enterBtn.parentNode !== r.containerEl) r.containerEl.appendChild(enterBtn);
        enterBtn.style.display = 'block';
    }
    function hideEnterButton() { if (enterBtn) enterBtn.style.display = 'none'; }

    // ================================================================ panel
    var panel = null;
    function el(tag, txt, style) {
        var e = document.createElement(tag);
        if (txt != null) e.textContent = txt;
        if (style) Object.assign(e.style, style);
        return e;
    }
    function ensurePanel() {
        if (panel || !HatDash.addPanel || !foundCount()) return;
        try { panel = HatDash.addPanel('Secret doors'); } catch (e) { return; }
        renderPanel();
    }
    function teaser() {
        var url = location.origin + location.pathname;
        return 'I found a secret door in Hat Dash. Duck when you see one. ' + url;
    }
    function copy(txt, out) {
        out.value = txt;
        out.hidden = false;
        function fallback() {
            try { out.select(); document.execCommand('copy'); } catch (e) { }
            if (HatDash.toast) HatDash.toast('Copied. Paste it anywhere.');
        }
        if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(txt).then(function () {
                if (HatDash.toast) HatDash.toast('Copied. Paste it anywhere.');
            }, fallback);
        } else {
            fallback();
        }
    }
    function renderPanel() {
        if (!panel) return;
        var b = panel;
        b.textContent = '';
        var head = el('p', null, { margin: '0 0 6px' });
        head.appendChild(el('strong', 'Doors found: ' + foundCount() + ' of ' + GAMES.filter(function (G) { return state.found[G.id] || offered(G); }).length));
        head.appendChild(document.createTextNode('   ★ ' + state.stars + ' bonus star' + (state.stars == 1 ? '' : 's')));
        b.appendChild(head);
        var note = el('p', 'Stars and door hats are kept apart from your score: the run waits, paused, while you are inside.', { margin: '0 0 10px', fontSize: '13px' });
        note.className = 'muted';
        b.appendChild(note);

        b.appendChild(el('h3', 'Mini-games', { margin: '0 0 4px', fontSize: '15px' }));
        GAMES.forEach(function (G) {
            var got = !!state.found[G.id], r = rec(G.id);
            if (!got && !offered(G)) return;
            var row = el('div', null, {
                display: 'flex', gap: '10px', alignItems: 'baseline', flexWrap: 'wrap',
                padding: '6px 0', borderTop: '1px solid var(--line)'
            });
            if (got) {
                var btn = el('button', 'Play');
                btn.type = 'button';
                btn.addEventListener('click', function () {
                    btn.blur();
                    var rr = root.Runner.instance_;
                    if (rr && rr.containerEl && rr.containerEl.scrollIntoView) {
                        try { rr.containerEl.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (e) { }
                    }
                    open(G.id, {});
                });
                row.appendChild(btn);
                row.appendChild(el('strong', G.title));
                var bits = [];
                bits.push('level ' + (Math.min(r.plays, 9) + 1));
                if (r.best) bits.push('best ' + r.best);
                if (r.wins) bits.push('cleared ' + r.wins + '×');
                if (state.hats[G.hat.id]) bits.push(G.hat.icon + ' ' + G.hat.name);
                var s = el('span', bits.join(' · '), { fontSize: '13px' });
                s.className = 'muted';
                row.appendChild(s);
            } else {
                row.appendChild(el('strong', '???', { minWidth: '3em' }));
                var h = el('span', G.hint, { fontSize: '13px', fontStyle: 'italic' });
                h.className = 'muted';
                row.appendChild(h);
            }
            b.appendChild(row);
        });
        if (state.hats[KEEPER_HAT.id]) {
            b.appendChild(el('p', KEEPER_HAT.icon + ' ' + KEEPER_HAT.name + ': every door found.', { margin: '8px 0 0', fontSize: '13px' }));
        }

        var share = el('div', null, { display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap', marginTop: '10px' });
        var sb = el('button', 'Share');
        sb.type = 'button';
        var out = el('input', null, { flex: '1 1 16em', fontSize: '13px', fontFamily: 'inherit' });
        out.readOnly = true;
        out.hidden = true;
        sb.addEventListener('click', function () { sb.blur(); copy(teaser(), out); });
        share.appendChild(sb);
        share.appendChild(el('span', 'a spoiler-free hint for a friend', { fontSize: '13px' })).className = 'muted';
        share.appendChild(out);
        b.appendChild(share);
    }

    // ============================================================= secrets
    // Everything hidden on the course in one list (the stairway of light,
    // mods/stairway.js, and the four doors): "Secrets found n of 5" under the
    // game, found ones named, the rest a "?" with a hint, and on the game-over
    // card what this run went past ("You passed a secret door at 310").
    // HatDash.secrets: { passed(what, score, how), refresh(), count() }.
    // Other mods add rows with HatDash.secretExtras, an array of functions
    // each returning { name, found, note, hint } or null; they are asked
    // each time the list is drawn, after the doors.
    var secretsEl = null, passedEl = null, runPassed = [];
    function stairStats() {
        try { return HatDash.stairway && HatDash.stairway.stats ? HatDash.stairway.stats() : null; } catch (e) { return null; }
    }
    function secretList() {
        var list = [], sw = stairStats();
        if (sw) {
            list.push({
                name: 'The stairway of light', found: sw.climbs > 0,
                note: sw.flights ? sw.flights + ' flight' + (sw.flights == 1 ? '' : 's') + ', ★ ' + sw.stars + ' sky star' + (sw.stars == 1 ? '' : 's') : '',
                hint: 'Steps of light over a wide gap: jump onto the first one.'
            });
        }
        var told = false;
        GAMES.forEach(function (G) {
            var got = !!state.found[G.id];
            if (!got && !offered(G)) return;
            list.push({
                name: G.title, found: got, id: G.id,
                hint: told ? 'Another door: ' + G.hint.charAt(0).toLowerCase() + G.hint.slice(1)
                    : 'Behind a see-through door with a glint, between two stacks (from about 150 points): duck into it' + (TOUCHY ? ' (tap ENTER).' : '.')
            });
            if (!got) told = true;
        });
        var extras = HatDash.secretExtras;
        if (Array.isArray(extras)) extras.forEach(function (f) {
            if (typeof f != 'function') return;
            try {
                var e = f();
                if (e && e.name) list.push({ name: String(e.name), found: !!e.found, note: e.note ? String(e.note) : '', hint: e.hint ? String(e.hint) : '' });
            } catch (err) { }
        });
        return list;
    }
    function secretCount() {
        var list = secretList();
        return { found: list.filter(function (s) { return s.found; }).length, total: list.length };
    }
    function renderSecrets() {
        if (!secretsEl) return;
        var list = secretList(), n = secretCount();
        secretsEl.textContent = '';
        var sum = el('summary');
        sum.appendChild(el('strong', 'Secrets found ' + n.found + ' of ' + n.total));
        var sub = el('span', n.found ? '' : '  things hidden on the course, apart from your score');
        sub.className = 'muted';
        sum.appendChild(sub);
        secretsEl.appendChild(sum);
        var ul = el('ul');
        ul.className = 'secrets-list';
        list.forEach(function (s) {
            var li = el('li');
            li.appendChild(el('span', s.found ? '✓' : '?', { display: 'inline-block', width: '1.4em', textIndent: '0', fontWeight: 'bold' }));
            if (s.found) {
                li.appendChild(el('strong', s.name));
                if (s.note) { var m = el('span', ' · ' + s.note); m.className = 'muted'; li.appendChild(m); }
                if (s.id) {
                    var b = el('button', 'Play again');
                    b.type = 'button';
                    b.className = 'secrets-play';
                    b.addEventListener('click', function () {
                        b.blur();
                        var rr = root.Runner.instance_;
                        if (rr && rr.containerEl && rr.containerEl.scrollIntoView) {
                            try { rr.containerEl.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (e) { }
                        }
                        open(s.id, {});
                    });
                    li.appendChild(b);
                }
            } else {
                var h = el('span', s.hint);
                h.className = 'muted';
                li.appendChild(h);
            }
            ul.appendChild(li);
        });
        secretsEl.appendChild(ul);
    }
    function ensureSecrets() {
        if (secretsEl) return;
        var R = root.Runner, r = R && R.instance_;
        var after = document.getElementById('twist') || document.getElementById('quests') ||
            document.querySelector('.controls') || (r && r.outerContainerEl);
        if (!after || !after.parentNode) return;
        if (R && R.addStyles) {
            R.addStyles('.secrets{max-width:600px;margin:6px auto;text-align:left;font-size:14px}' +
                '.secrets summary{cursor:pointer}' +
                '.secrets-list{list-style:none;margin:4px 0 0;padding:0}' +
                '.secrets-list li{margin:2px 0;padding-left:1.4em;text-indent:-1.4em}' +
                '.secrets-play{margin-left:8px;font:inherit;font-size:13px;padding:1px 8px;cursor:pointer}');
        }
        secretsEl = el('details');
        secretsEl.id = 'secrets';
        secretsEl.className = 'secrets';
        after.parentNode.insertBefore(secretsEl, after.nextSibling);
        renderSecrets();
    }
    // what: 'stairway', 'door', or another mod's own thing, then
    // how = { label: 'a rainbow pennant', how: 'duck under it' }.
    function secretPassed(what, at, how) {
        if (HatDash.botRunning) return;   // the demo runs past everything
        var p = what == 'stairway' ? { label: 'a secret stairway', how: 'jump onto the steps' } :
            what == 'door' ? { label: 'a secret door', how: 'duck into the door' } :
            { label: (how && how.label) || 'a secret', how: (how && how.how) || 'look out for it' };
        runPassed.push({ what: what, at: Math.round(at), label: p.label, how: p.how });
    }
    function showPassed() {
        var res = document.getElementById('result');
        if (!res) return;
        if (!passedEl) {
            passedEl = el('p');
            passedEl.id = 'result-secrets';
            passedEl.className = 'small';
            var a = document.getElementById('result-verdict');
            if (a && a.parentNode === res) res.insertBefore(passedEl, a.nextSibling); else res.appendChild(passedEl);
        }
        var list = runPassed.slice(0, 3);
        if (!list.length || HatDash.botRunning) { passedEl.hidden = true; passedEl.textContent = ''; return; }
        var words = list.map(function (p) { return p.label + ' at ' + p.at; });
        var str = words.length == 1 ? words[0] : words.slice(0, -1).join(', ') + ' and ' + words[words.length - 1];
        var hows = [];
        list.forEach(function (p) {
            var h = p.how;
            if (p.what == 'door' && list.filter(function (q) { return q.what == 'door'; }).length > 1) h = 'duck into the doors';
            if (hows.indexOf(h) < 0) hows.push(h);
        });
        var how = hows.length == 1 ? hows[0] : hows.slice(0, -1).join(', ') + ' and ' + hows[hows.length - 1];
        passedEl.textContent = '✨ You passed ' + str + '. Next time, ' + how + '.';
        passedEl.hidden = false;
    }
    HatDash.secrets = { passed: secretPassed, refresh: function () { renderSecrets(); }, count: function () { return secretCount(); } };

    // ====================================================== the mod itself
    function setup(g) {
        if (g.headless || !root.document || !root.Runner) return;
        game = g;
        state = loadState();
        tell = installTell(HatDash);
        TOUCHY = !!(root.Runner.touchMode || (root.navigator && navigator.maxTouchPoints > 0) || ('ontouchstart' in root));

        if (canRegister()) {
            GAMES.forEach(function (G) { try { HatDash.hats.register(hatDef(G.hat)); } catch (e) { } });
            try { HatDash.hats.register(hatDef(KEEPER_HAT)); } catch (e) { }
        }

        g.on('beginRun', function (r) {
            door = null;
            pending = null;
            forced = forced || null;
            hideEnterButton();
            scheduleNext(r, true);
            if (ctl && ctl.fromRun) ctl.fromRun = false; // a new run under an open door: just close later
            runPassed = [];
            if (passedEl) passedEl.hidden = true;
        });
        g.on('obstacle', function (o, horizon) { try { onObstacle(o, horizon); } catch (e) { } });
        g.on('tick', function (r) { try { onTick(r); if (door) tell.sample(r); } catch (e) { } });
        g.on('draw', function (ctx, r) { try { onDraw(ctx, r); } catch (e) { console.error('secret-doors:', e); } });
        // a standing picture drawn again (resize, a stairway's frozen frame): the door, as it is
        g.on('repaint', function (ctx) { try { if (door && door.x + DOOR_W > -8) paintDoor(ctx, now()); } catch (e) { } });
        g.on('gameOver', function () {
            try { showPassed(); renderSecrets(); } catch (e) { }
            if (door && !door.used) door = null;
            hideEnterButton();
            if (ctl) ctl.fromRun = false;
        });
        g.on('cheat', function () { door = null; hideEnterButton(); });
        g.on('pause', function () { hideEnterButton(); });
        g.on('resume', function (r) {
            // somebody else resumed the run while a door is open: freeze it again
            if (ctl && ctl.fromRun && !selfResume && r === ctl.r && r.playing) r.stop();
        });
        // the list of secrets under the game
        if (document.readyState == 'loading') document.addEventListener('DOMContentLoaded', ensureSecrets);
        else ensureSecrets();
        g.on('ready', function () { try { ensureSecrets(); renderSecrets(); } catch (e) { } });
        // the panel appears only once a door has been found
        if (foundCount()) {
            if (document.readyState == 'loading') document.addEventListener('DOMContentLoaded', ensurePanel);
            else ensurePanel();
        }
    }

    root.HatDash.registerMod({
        id: 'secret-doors',
        name: 'Secret doors',
        description: 'Some things are only found by looking closely. Some are found by ducking.',
        author: 'Hat Dash',
        gameplay: false,
        games: GAMES.map(function (G) { return G.id; }),
        setup: setup
    });

    // debug / test handle (page only)
    if (root.document && !root.HATDASH_HEADLESS) {
        root.HatDash.secretDoors = {
            games: CORE.map(function (G) { return G.id; }),
            addGame: addGame,
            open: function (id) { if (!state) state = loadState(); return open(id || 'squall', {}); },
            close: function () { close(true); },
            manual: function (on) { manual = on !== false; },
            step: function (n) {
                for (var i = 0; i < (n || 1) && ctl; i++) tickOnce();
                render();
                return ctl ? { phase: ctl.phase, t: +ctl.t.toFixed(2), inst: ctl.inst && { score: ctl.inst.score, lives: ctl.inst.lives, time: +ctl.inst.time.toFixed(1), done: ctl.inst.done } } : null;
            },
            key: function (code, down) {
                if (!ctl) return;
                var name = KEYMAP[code];
                if (code == 40) ctl.downHeld = !!down;
                if (code == 38 || code == 32) ctl.jumpHeld[code] = !!down;
                if (name == 'esc') { if (down) escape(); return; }
                if (down && !ctl.keys[name]) ctl.edge[name] = true;
                ctl.keys[name] = !!down;
            },
            pointer: function (x, y, on) { if (ctl) { ctl.ptr.x = x; ctl.ptr.y = y; if (on && !ctl.ptr.on) ctl.ptr.tap = true; ctl.ptr.on = !!on; } },
            spawnDoor: function (id) { forced = id || null; armed = true; },
            // a door's mini-game straight from a run the caller has stopped (mods/stairway.js)
            enter: function (id, opts) { if (!state) state = loadState(); return enterGame(id, opts || {}); },
            kinds: function () { return CORE.map(function (G) { return { id: G.id, door: G.door }; }); },
            drawDoor: function (ctx, id, x, y) { var G = BY_ID[id]; if (G) drawDoor(ctx, G.door, x, y, now()); },
            get session() { return ctl; },
            get door() { return door; },
            state: function () { return state; }
        };
    }
})(typeof self != 'undefined' ? self : this);
