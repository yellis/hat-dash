/*
 * Hat Dash mod: treats.
 *
 * Not everything on the course wants to hurt you. Now and then a treat floats
 * by in a bubble: high over a tall stack of hats (a well-timed full jump takes
 * it), low under a high pennant (stay on the ground), or on the ground in a
 * wide gap between two stacks (land between them). Touch it and it is yours.
 * Very rarely the bubble holds something stranger.
 *
 * The full list is a spoiler: docs/SPOILERS.md, "Treats".
 *
 * Why this cannot change a score or a replay
 *   - It is cosmetic (gameplay: false) and never loaded by the referee or the
 *     ghost worker. A treat is not an obstacle: it is not in
 *     horizon.obstacles, has no collision box the engine knows about, and is
 *     drawn after the frame.
 *   - Nothing here writes to the runner, its config, the unicorn or the
 *     obstacles, presses a key, or returns false from a hook (that would veto
 *     a crash). It never calls game.rng(): where treats go comes from this
 *     file's own hash of (run seed, obstacle number), so it takes no numbers
 *     from the course.
 *   - The tally is a separate number. It is never added to the score and
 *     never goes into a replay code or a submission.
 *
 * Deterministic, so recomputable
 *   Placement reads only the seed, the obstacle count, each new obstacle and
 *   the physics of the run; collecting reads only where the unicorn is. All of
 *   that is a pure function of the replay (seed + inputs + gameplay mods). So
 *   the same course always has the same treats in the same places (the daily
 *   course, ghost races), and the tally can be recomputed headless: load this
 *   file into a referee world with the replay's gameplay mods (sorted, as the
 *   page does), enable it, simulate, and read HatDash.treats.lastRun.count.
 *   The headless path below does exactly that and draws nothing. Everything
 *   that is not a pure function of the replay (the look, the rare Winter
 *   Bash item's year, secret doors, particles) is drawing only and never
 *   decides whether a treat is placed or collected.
 *
 * Off in: first person (it draws its own world), the cheat museum, and when
 * the player switches treats off in the Treats panel. Not kept (no stats, no
 * hats) for tainted runs, the autopilot and sandbox mods.
 *
 * Cost per tick: a loop over at most MAX_SLOTS treats and the 2-3 obstacles
 * on screen, plain arithmetic, no allocation. Sprites are drawn once into
 * small canvases and reused.
 *
 * Debugging from the console (page only; a run that uses it keeps nothing):
 *   HatDash.treats.force('golden')   // the next eligible obstacle carries it
 *   HatDash.treats.run               // this run's tally
 *   HatDash.treats.stats()           // what is kept on this device
 */
(function (root) {
    'use strict';

    var HatDash = root.HatDash;
    var STORE_KEY = 'treats';

    // ------------------------------------------------------------- tunables
    var RATE = 0.25;         // share of obstacles that carry a treat
    var EGG_RATE = 0.1;      // share of treats that are a rare surprise
    var MAX_SLOTS = 6;       // treats alive at once (3 fit on screen at most)
    var RADIUS = 10;         // pickup circle, world px (the bubble is 11)
    var CLEAR = 3;           // a treat pops if it comes this close to an obstacle
    var FIRST_OBSTACLE = 3;  // the first obstacles stay plain
    var RUN_TO_HAT = 10;     // treats in one run for a hat
    var TOTAL_TO_HAT = 100;  // treats in all for a hat

    var COMMON = ['cocoa', 'cane', 'star', 'bauble', 'mint'];
    // rare surprises, with weights (the golden hat is the rarest)
    var EGGS = ['golden', 'record', 'waffle', 'dino', 'e404', 'key', 'bash'];
    var EGG_W = [1, 2, 2, 2, 2, 2, 2];
    var NAMES = {
        cocoa: 'cocoa', cane: 'candy cane', star: 'gingerbread star', bauble: 'bauble', mint: 'peppermint',
        golden: 'golden hat', record: 'record', waffle: 'waffle', dino: 'tiny dinosaur', e404: '404 block',
        key: 'key', bash: 'Winter Bash snowflake'
    };

    // ------------------------------------------------------------- hashing
    // A stateless hash of (seed, n, salt) -> [0, 1). Integer arithmetic only,
    // so it gives the same bits in every browser and in Node.
    function unit(seed, n, salt) {
        var h = (seed ^ Math.imul(n + 1, 0x9e3779b1) ^ Math.imul(salt + 7, 0x85ebca77)) >>> 0;
        h = Math.imul(h ^ (h >>> 16), 0x7feb352d);
        h = Math.imul(h ^ (h >>> 15), 0x846ca68b);
        h = (h ^ (h >>> 16)) >>> 0;
        return h / 4294967296;
    }

    function isCactus(o) { return !!(o && o.typeConfig && /^CACTUS/.test(o.typeConfig.type)); }
    function isPennant(o) { return !!(o && o.typeConfig && o.typeConfig.type == 'PTERODACTYL'); }
    function score(r) {
        try { return r.distanceMeter.getActualDistance(Math.ceil(r.distanceRan)); } catch (e) { return 0; }
    }

    function setup(game) {
        var R = game.Runner, I = game.internals, Trex = I.Trex;
        var headless = !!game.headless;
        var page = !headless && !!root.document;

        // ------------------------------------------------------------ state
        var slots = [];
        for (var i = 0; i < MAX_SLOTS; i++) {
            slots.push({ state: 0, kind: '', egg: false, anchor: null, dx: 0, x: 0, y: 0, t: 0, phase: 0, year: 0 });
        }
        var runner = null;
        var on = false;           // the layer is live for this run
        var seed = 0, made = 0;   // obstacles seen this run
        var forced = null, debugUsed = false;
        var run = { count: 0, kinds: {}, eggs: [] };
        var api = HatDash.treats = HatDash.treats || {};
        api.lastRun = null;
        api.version = 1;

        function enabled(id) { return (HatDash.enabledMods || []).indexOf(id) >= 0; }

        // A full (held) jump at this speed, with this run's physics: the
        // engine's own updateJump arithmetic, played forward once per
        // obstacle. Returns the highest point (smallest yPos) and the ticks
        // in the air. Reads Trex.config live, so moon, chaos and the
        // workshop sliders are followed.
        var jump = { top: 0, ticks: 0 };
        function jumpProfile(t, speed) {
            var c = Trex.config;
            var fe = R.TICK_MS / Trex.animFrames.JUMPING.msPerFrame;
            var ground = t.groundYPos, minH = t.minJumpHeight;
            var y = ground, v = c.INIITAL_JUMP_VELOCITY - speed / 10, reached = false, top = y, n = 0;
            while (n < 600) {
                y += Math.round(v * fe);
                v += c.GRAVITY * fe;
                if (y < minH) reached = true;
                if (y < c.MAX_JUMP_HEIGHT && reached && v < c.DROP_VELOCITY) v = c.DROP_VELOCITY;
                if (y < top) top = y;
                n++;
                if (y > ground) break;
            }
            jump.top = top;
            jump.ticks = n;
            return jump;
        }

        /** lowest point of an obstacle's collision boxes, in world y */
        function bottomOf(o) {
            var b = o.collisionBoxes, m = 0;
            for (var k = 0; k < b.length; k++) if (b[k].y + b[k].height > m) m = b[k].y + b[k].height;
            return o.yPos + m;
        }

        /** does a circle come within CLEAR px of any obstacle on the course? */
        function nearObstacle(cx, cy, rad) {
            var obs = runner && runner.horizon && runner.horizon.obstacles;
            if (!obs) return false;
            var reach = rad + CLEAR;
            for (var k = 0; k < obs.length; k++) {
                var o = obs[k];
                if (!o || o.remove) continue;
                var w = o.typeConfig.width * o.size, h = o.typeConfig.height;
                var nx = cx < o.xPos ? o.xPos : cx > o.xPos + w ? o.xPos + w : cx;
                var ny = cy < o.yPos ? o.yPos : cy > o.yPos + h ? o.yPos + h : cy;
                var dx = cx - nx, dy = cy - ny;
                if (dx * dx + dy * dy < reach * reach) return true;
            }
            return false;
        }

        /** does a circle touch the unicorn's collision boxes (the ones checkForCollision uses)? */
        function touchesUnicorn(t, cx, cy, rad) {
            var boxes = t.ducking ? Trex.collisionBoxes.DUCKING : Trex.collisionBoxes.RUNNING;
            var r2 = rad * rad;
            for (var k = 0; k < boxes.length; k++) {
                var b = boxes[k];
                var bx = t.xPos + b.x, by = t.yPos + b.y;
                var nx = cx < bx ? bx : cx > bx + b.width ? bx + b.width : cx;
                var ny = cy < by ? by : cy > by + b.height ? by + b.height : cy;
                var dx = cx - nx, dy = cy - ny;
                if (dx * dx + dy * dy <= r2) return true;
            }
            return false;
        }

        // A slot that is only playing its taken / popped animation is free as
        // far as the logic goes (headless there is no animation to wait for):
        // so which treats get placed never depends on drawing.
        function freeSlot() {
            var k;
            for (k = 0; k < slots.length; k++) if (!slots[k].state) return slots[k];
            for (k = 0; k < slots.length; k++) if (slots[k].state != 1) return slots[k];
            return null;
        }

        function pickKind(n) {
            if (forced) { var f = forced; forced = null; return f; }
            if (unit(seed, n, 3) < EGG_RATE) {
                var total = 0, k;
                for (k = 0; k < EGG_W.length; k++) total += EGG_W[k];
                var x = unit(seed, n, 4) * total;
                for (k = 0; k < EGGS.length; k++) {
                    x -= EGG_W[k];
                    if (x < 0) return EGGS[k];
                }
                return EGGS[EGGS.length - 1];
            }
            return COMMON[Math.floor(unit(seed, n, 5) * COMMON.length)];
        }

        // ------------------------------------------------------- placement
        // Called when the engine makes a new obstacle (it is at the right
        // edge, x = 600). Three places a treat can go, all reachable without
        // touching anything:
        //   OVER   above a stack of hats, at the top of a full jump at this
        //          speed: time the jump so its peak is over the stack
        //   UNDER  under a pennant flying high enough to run under: the
        //          unicorn takes it by NOT jumping
        //   GAP    on the ground halfway along a gap between two stacks that
        //          is wide enough to land in and jump again
        function onObstacle(o, horizon) {
            if (!on || !runner || !o || !o.typeConfig) return;
            var n = ++made;
            if (n < FIRST_OBSTACLE && !forced) return;
            if (!forced && unit(seed, n, 1) >= RATE) return;
            var s = freeSlot();
            if (!s) return;
            var t = runner.tRex;
            var obs = horizon.obstacles, prev = obs.length > 1 ? obs[obs.length - 2] : null;
            var speed = runner.currentSpeed;
            var j = jumpProfile(t, speed);
            var runTop = t.groundYPos; // the RUNNING boxes start at the top of the sprite
            var bodyY = t.groundYPos + 26; // the middle of the running unicorn's torso

            var can = [];
            // OVER: the bubble's top at the top of the jump, never off the top of the screen
            var overY = Math.max(13, j.top + 11);
            if (isCactus(o) && o.yPos - (overY + 11) >= 20) can.push(1);
            // UNDER: only under a pennant the running unicorn passes under
            if (isPennant(o) && bottomOf(o) <= runTop && bodyY - 11 - bottomOf(o) >= 6) can.push(2);
            // GAP: both stacks (same speed, so the gap never changes), room to land, take it, jump again
            if (prev && isCactus(prev) && isCactus(o)) {
                var gap = o.xPos - (prev.xPos + prev.width);
                var need = j.ticks * Math.floor(speed) + 20;
                if (gap >= need) can.push(3);
            }
            if (!can.length) return;
            var where = can[Math.floor(unit(seed, n, 2) * can.length)];

            s.anchor = o;
            if (where == 1) { s.dx = o.width / 2; s.y = overY; }
            else if (where == 2) { s.dx = o.width / 2; s.y = bodyY; }
            else { s.dx = -(o.xPos - (prev.xPos + prev.width)) / 2; s.y = bodyY; }
            s.x = o.xPos + s.dx;
            if (nearObstacle(s.x, s.y, RADIUS)) { s.anchor = null; return; }
            s.kind = pickKind(n);
            s.egg = EGGS.indexOf(s.kind) >= 0;
            s.state = 1;
            s.t = 0;
            s.phase = n * 13 % 60;
            s.year = 0;
        }

        // ------------------------------------------------- collecting (logic)
        // Runs on every tick, page and headless alike. Only reads.
        function logic(r) {
            if (!on || r !== runner || !r.runActive || r.crashed || !r.activated) return;
            var t = r.tRex;
            for (var k = 0; k < slots.length; k++) {
                var s = slots[k];
                if (s.state != 1) continue;
                var a = s.anchor;
                if (!a || a.remove) { s.state = 0; s.anchor = null; continue; }
                s.x = a.xPos + s.dx;
                if (s.x < -16) { s.state = 0; s.anchor = null; continue; }
                // something drifted into it (a pennant flies at its own speed):
                // it pops rather than sit on an obstacle, so a treat never
                // hides one and never asks for a crash
                if (nearObstacle(s.x, s.y, RADIUS)) { s.state = 3; s.t = 0; s.anchor = null; continue; }
                if (touchesUnicorn(t, s.x, s.y, RADIUS)) {
                    s.state = 2; s.t = 0; s.anchor = null;
                    run.count++;
                    run.kinds[s.kind] = (run.kinds[s.kind] || 0) + 1;
                    if (s.egg) run.eggs.push(s.kind);
                    if (page) collected(s, r);
                }
            }
        }

        // ============================================================ page
        var calmQuery = page && root.matchMedia ? root.matchMedia('(prefers-reduced-motion: reduce)') : null;
        function calm() { return !!(calmQuery && calmQuery.matches); }
        var frame = 0;

        // ---- sprites, drawn once
        var PAL = {
            K: '#1d1330', W: '#ffffff', R: '#d7263d', B: '#6b3b1f', b: '#b06a36', G: '#ffc928',
            g: '#a87400', T: '#1fa39a', t: '#0f6a63', s: '#2f86b5', P: '#8a2456', N: '#2b2b33',
            D: '#8d8d96', O: '#f48024', C: '#f6dfae'
        };
        var BITMAPS = {
            cocoa: [
                '..D...D.....',
                '...D...D....',
                '..D...D.....',
                '............',
                '.KKKKKKKK...',
                '.KBBBBBBKKK.',
                '.KRRRRRRK.K.',
                '.KRWRRRRK.K.',
                '.KRWRRRRKKK.',
                '.KRRRRRRK...',
                '..KKKKKK....'],
            cane: [
                '...KKKKK....',
                '..KRWRWRK...',
                '.KWRKKKWRK..',
                '.KRK...KWK..',
                '.KK....KRK..',
                '.......KWK..',
                '.......KRK..',
                '.......KWK..',
                '.......KRK..',
                '.......KWK..',
                '.......KKK..'],
            star: [
                '.....KK.....',
                '....KbbK....',
                '....KbbK....',
                'KKKKbbbbKKKK',
                'KbbbWbbWbbbK',
                '.KbbbbbbbbK.',
                '..KbWWWWbK..',
                '..KbbbbbbK..',
                '.KbbbKKbbbK.',
                '.KbbK..KbbK.',
                'KKKK....KKKK'],
            bauble: [
                '.....KK.....',
                '....KGGK....',
                '...KKKKKK...',
                '..KTTTTTTK..',
                '.KTWTTTTTTK.',
                '.KTWTTTTTTK.',
                '.KTTTTTTTTK.',
                '.KtTTTTTTtK.',
                '..KttTTttK..',
                '...KKKKKK...'],
            mint: [
                '....KKKK....',
                'K..KRWWRK..K',
                'KK.KWRRWK.KK',
                'KRKKRWWRKKRK',
                'KRKKWRRWKKRK',
                'KK.KRWWRK.KK',
                'K..KWRRWK..K',
                '....KKKK....'],
            golden: [
                '...KKKKKK...',
                '...KGGGGK...',
                '...KGWGgK...',
                '...KGWGgK...',
                '...KGGGgK...',
                '...KRRRRK...',
                '...KGGGgK...',
                'KKKKKKKKKKKK',
                'KGGGGGGGGGgK',
                'KKKKKKKKKKKK'],
            record: [
                '...KKKKKK...',
                '.KKNNNNNNKK.',
                '.KNNDDNNNNK.',
                'KNNDNNNNNNNK',
                'KNDNNRRNNNNK',
                'KNNNRRWRNNNK',
                'KNNNRWRRNNNK',
                'KNNNNRRNNDNK',
                'KNNNNNNNDNNK',
                '.KNNNNNDNNK.',
                '.KKNNNNNNKK.',
                '...KKKKKK...'],
            waffle: [
                'KKKKKKKKKK',
                'KbbBbbBbbK',
                'KbbBbbBbbK',
                'KBBBBBBBBK',
                'KbbBGGBbbK',
                'KbbBGGBbbK',
                'KBBBBBBBBK',
                'KbbBbbBbbK',
                'KbbBbbBbbK',
                'KKKKKKKKKK'],
            dino: [
                '......NNNNN.',
                '......NWNNN.',
                '......NNNNN.',
                '......NNN...',
                'N....NNNNN..',
                'NN..NNNNN.N.',
                'NNNNNNNNN...',
                '.NNNNNNNN...',
                '..NNNNNN....',
                '...NN.NN....',
                '...N...N....',
                '...NN..NN...'],
            e404: [
                'KKKKKKKKKKKKKK',
                'KPPPPPPPPPPPPK',
                'KPWPWPWWWPWPWK',
                'KPWPWPWPWPWPWK',
                'KPWWWPWPWPWWWK',
                'KPPPWPWPWPPPWK',
                'KPPPWPWWWPPPWK',
                'KPPPPPPPPPPPPK',
                'KKKKKKKKKKKKKK'],
            key: [
                '.KKKK.......',
                'KGGGGK......',
                'KGK.KGKKKKKK',
                'KGK.KGGGGGGK',
                'KGGGGKKKGKgK',
                '.KKKK..KKKKK'],
            bash: [
                '.....s.....',
                '..s..s..s..',
                '...s.s.s...',
                '....sss....',
                '.s..sWs..s.',
                'sssssWsssss',
                '.s..sWs..s.',
                '....sss....',
                '...s.s.s...',
                '..s..s..s..',
                '.....s.....']
        };
        var SPR = 28, sprites = {};
        /** device pixels per logical pixel of the game canvas (Large and full screen draw at 2x, 3x...) */
        function scaleOf(ctx) {
            var cw = ctx && ctx.canvas && ctx.canvas.width;
            return cw > 600 ? Math.max(1, Math.min(5, Math.round(cw / 600))) : 1;
        }
        /** a treat in its bubble, drawn at s device pixels per pixel so the ring stays round and sharp */
        function sprite(kind, egg, s) {
            s = s || 1;
            var key = kind + (egg ? '*' : '') + s;
            if (sprites[key]) return sprites[key];
            var c = root.document.createElement('canvas');
            c.width = SPR * s; c.height = SPR * s;
            var x = c.getContext('2d');
            x.scale(s, s);
            // the bubble: a white disc with a dark ring (a shape no obstacle
            // has, so it reads without colour), and a gold outer ring for a rarity
            x.beginPath();
            x.arc(SPR / 2, SPR / 2, 11, 0, Math.PI * 2);
            x.fillStyle = 'rgba(255,255,255,0.88)';
            x.fill();
            x.lineWidth = 2;
            x.strokeStyle = PAL.K;
            x.stroke();
            if (egg) {
                x.beginPath();
                x.arc(SPR / 2, SPR / 2, 13, 0, Math.PI * 2);
                x.lineWidth = 2;
                x.strokeStyle = PAL.G;
                x.stroke();
            }
            var bm = BITMAPS[kind] || BITMAPS.cocoa;
            var h = bm.length, w = bm[0].length;
            var ox = Math.floor((SPR - w) / 2), oy = Math.floor((SPR - h) / 2);
            for (var yy = 0; yy < h; yy++) {
                for (var xx = 0; xx < bm[yy].length; xx++) {
                    var ch = bm[yy].charAt(xx);
                    if (ch == '.') continue;
                    x.fillStyle = PAL[ch];
                    x.fillRect(ox + xx, oy + yy, 1, 1);
                }
            }
            sprites[key] = c;
            return c;
        }

        // ---- effects (pools, no allocation per frame)
        var parts = [];
        for (var p = 0; p < 40; p++) parts.push({ life: 0, x: 0, y: 0, vx: 0, vy: 0, c: '' });
        var BURST = [PAL.G, PAL.P, PAL.T, PAL.O, PAL.R];
        function burst(x, y, nParts) {
            if (calm()) return;
            for (var k = 0, made2 = 0; k < parts.length && made2 < nParts; k++) {
                var q = parts[k];
                if (q.life > 0) continue;
                var ang = Math.random() * Math.PI * 2, sp = 0.8 + Math.random() * 1.6;
                q.x = x; q.y = y; q.vx = Math.cos(ang) * sp; q.vy = Math.sin(ang) * sp - 0.6;
                q.life = 24 + Math.floor(Math.random() * 12);
                q.c = BURST[made2 % BURST.length];
                made2++;
            }
        }

        var fx = { rainbow: 0, dino: 0, banner: 0, glitch: 0 };
        var runYears = {}; // Winter Bash years of the snowflakes taken this run (drawing only: the look decides)
        var TRAIL = 30;
        var trailD = new Float64Array(TRAIL), trailY = new Float64Array(TRAIL), trailN = 0, trailI = 0;
        var STRIPES = ['#d7263d', '#f48024', '#ffc928', '#3fae5a', '#2f86b5', '#8a2456'];

        function say(text, ms) {
            try { if (HatDash.toast) HatDash.toast(text, { kind: 'hat', ms: ms || 4500 }); } catch (e) { }
        }

        function yearNow(r) {
            try {
                var tm = HatDash.timeMachine;
                if (tm && tm.active !== false && tm.yearAtScore && enabled('time-machine')) {
                    var y = tm.yearAtScore(score(r));
                    if (y) return y;
                }
            } catch (e) { }
            return 2020;
        }

        function collected(s, r) {
            updateLabel();
            if (!s.egg) {
                burst(s.x, s.y, 6);
                if (stats.total === 0 && run.count === 1) say('A treat! It goes in a tally of its own, next to your score (not in it).', 6000);
                return;
            }
            burst(s.x, s.y, 18);
            try { if (r.soundFx && r.playSound) r.playSound(r.soundFx.SCORE); } catch (e) { }
            switch (s.kind) {
                case 'golden':
                    fx.rainbow = 300; trailN = 0;
                    say('The golden hat! Rainbows, briefly.');
                    break;
                case 'record':
                    fx.banner = 170;
                    say('A record! The one the 2020 cheat page played. Nothing is banned: your run counts.');
                    break;
                case 'waffle':
                    say('You found the waffle. It was the site switcher all along.');
                    break;
                case 'dino':
                    fx.dino = 200;
                    say('An old friend runs by. This engine began as Chromium\'s offline T-Rex game.');
                    break;
                case 'e404':
                    fx.glitch = 90;
                    say('404: Treat Not Found. (Found it.)');
                    break;
                case 'key': {
                    var sd = HatDash.secretDoors, opened = false;
                    try {
                        if (sd && typeof sd.spawnDoor == 'function' && !sd.door && !sd.session) { sd.spawnDoor(); opened = true; }
                    } catch (e) { }
                    say(opened ? 'A key. Somewhere ahead, something unlocks.' : 'A key. It does not seem to fit anything here. Yet.');
                    break;
                }
                case 'bash':
                    s.year = yearNow(r);
                    runYears[s.year] = true;
                    say('A snowflake from Winter Bash ' + s.year + '.');
                    break;
            }
        }

        // ---- drawing
        function drawSlots(ctx, r) {
            var still = calm();
            for (var k = 0; k < slots.length; k++) {
                var s = slots[k];
                if (!s.state) continue;
                var x = s.x, y = s.y;
                if (s.state == 1) {
                    s.t++;
                    var bob = still ? 0 : Math.round(Math.sin((frame + s.phase) * 0.12) * 1.5);
                    // fade in at the right edge
                    ctx.globalAlpha = Math.min(1, s.t / 8);
                    ctx.drawImage(sprite(s.kind, s.egg, scaleOf(ctx)), Math.round(x - SPR / 2), Math.round(y - SPR / 2 + bob), SPR, SPR);
                    // two twinkles circling the bubble (fixed on reduced motion)
                    var ang = still ? 0.8 : (frame + s.phase) * 0.07;
                    for (var m = 0; m < (s.egg ? 3 : 2); m++) {
                        var a2 = ang + m * Math.PI * 2 / (s.egg ? 3 : 2);
                        twinkle(ctx, Math.round(x + Math.cos(a2) * 14), Math.round(y + bob + Math.sin(a2) * 14), s.egg);
                    }
                    if (s.kind == 'bash' && s.state == 1) {
                        // the year it will be when you get there is not known yet: show the look's year now
                        var yy = yearNow(r);
                        ctx.font = 'bold 7px Arial, sans-serif';
                        ctx.textAlign = 'center';
                        ctx.fillStyle = PAL.K;
                        ctx.fillText('’' + String(yy).slice(2), Math.round(x), Math.round(y + bob + 19));
                    }
                    ctx.globalAlpha = 1;
                } else if (s.state == 2) {
                    // taken: the ring opens out and a +1 rises
                    s.t++;
                    var life = still ? 30 : 24;
                    if (s.t > life) { s.state = 0; continue; }
                    var k2 = s.t / life;
                    if (!still) {
                        ctx.globalAlpha = 1 - k2;
                        ctx.beginPath();
                        ctx.arc(x, y, 11 + k2 * 12, 0, Math.PI * 2);
                        ctx.lineWidth = 2;
                        ctx.strokeStyle = s.egg ? PAL.G : PAL.P;
                        ctx.stroke();
                    }
                    ctx.globalAlpha = still ? 1 : 1 - k2 * 0.6;
                    ctx.font = 'bold 11px Arial, sans-serif';
                    ctx.textAlign = 'center';
                    ctx.lineWidth = 3;
                    ctx.strokeStyle = '#ffffff';
                    var ty = Math.round(y - 6 - (still ? 0 : k2 * 14));
                    ctx.strokeText('+1', Math.round(x), ty);
                    ctx.fillStyle = PAL.P;
                    ctx.fillText('+1', Math.round(x), ty);
                    ctx.globalAlpha = 1;
                } else if (s.state == 3) {
                    // popped: fades away, no reward
                    s.t++;
                    if (s.t > 12) { s.state = 0; continue; }
                    ctx.globalAlpha = (1 - s.t / 12) * 0.6;
                    ctx.drawImage(sprite(s.kind, s.egg, scaleOf(ctx)), Math.round(x - SPR / 2), Math.round(y - SPR / 2), SPR, SPR);
                    ctx.globalAlpha = 1;
                }
            }
        }

        function twinkle(ctx, x, y, gold) {
            ctx.fillStyle = PAL.K;
            ctx.fillRect(x - 2, y, 5, 1);
            ctx.fillRect(x, y - 2, 1, 5);
            ctx.fillStyle = gold ? PAL.G : '#ffffff';
            ctx.fillRect(x, y, 1, 1);
        }

        function drawParts(ctx) {
            for (var k = 0; k < parts.length; k++) {
                var q = parts[k];
                if (q.life <= 0) continue;
                q.life--;
                q.x += q.vx; q.y += q.vy; q.vy += 0.08;
                ctx.globalAlpha = Math.min(1, q.life / 12);
                ctx.fillStyle = q.c;
                ctx.fillRect(Math.round(q.x), Math.round(q.y), 2, 2);
            }
            ctx.globalAlpha = 1;
        }

        /** draw the unicorn again on top, with the frame the engine drew this tick (Trex.draw only paints) */
        function redrawUnicorn(t) {
            if (!t || !t.currentAnimFrames || t.status == 'WAITING' || t.status == 'CRASHED') return;
            var fr = t.currentAnimFrames, i2 = t.currentFrame;
            if (t.timer === 0 && fr.length > 1) i2 = (i2 - 1 + fr.length) % fr.length;
            try { t.draw(fr[i2], 0); } catch (e) { }
        }

        function drawRainbow(ctx, r) {
            var t = r.tRex;
            trailD[trailI] = r.distanceRan;
            trailY[trailI] = t.yPos + (t.ducking ? 12 : 17);
            trailI = (trailI + 1) % TRAIL;
            if (trailN < TRAIL) trailN++;
            var fade = Math.min(1, fx.rainbow / 40);
            var x0 = t.xPos + 22;
            for (var k = 1; k < trailN; k++) {
                var ia = (trailI - k + TRAIL) % TRAIL, ib = (trailI - k - 1 + TRAIL) % TRAIL;
                if (k + 1 > trailN) break;
                var xa = x0 - (r.distanceRan - trailD[ia]);
                var xb = x0 - (r.distanceRan - trailD[ib]);
                if (xa < 0) break;
                ctx.globalAlpha = 0.9 * fade * (1 - k / trailN);
                for (var st = 0; st < STRIPES.length; st++) {
                    ctx.fillStyle = STRIPES[st];
                    ctx.fillRect(Math.floor(xb), Math.round(trailY[ia]) + st * 2 - 4, Math.ceil(xa - xb) + 1, 2);
                }
            }
            ctx.globalAlpha = 1;
            redrawUnicorn(t);
        }

        function drawDino(ctx, r) {
            // runs in at the unicorn's heels (left of it, where no obstacle is
            // ever still ahead of you), keeps pace for a moment, and drops back.
            // Twice size, grey with a white outline so it shows on every sky.
            var t = r.tRex, life = 200, age = life - fx.dino;
            var still = calm();
            var inX = still ? 1 : Math.min(1, age / 30, fx.dino / 30);
            var Z = 2, x = Math.round(-26 + inX * Math.max(26, t.xPos)), y = t.groundYPos + Trex.config.HEIGHT - 12 * Z;
            var bm = BITMAPS.dino, legs = still ? 0 : Math.floor(frame / 6) % 2;
            for (var pass = 0; pass < 2; pass++) {
                for (var yy = 0; yy < bm.length; yy++) {
                    var row = bm[yy];
                    if (yy >= 10 && legs) row = yy == 10 ? '...N....N...' : '...NN.......';
                    for (var xx = 0; xx < row.length; xx++) {
                        var ch = row.charAt(xx);
                        if (ch == '.') continue;
                        if (pass === 0) {
                            ctx.fillStyle = '#ffffff';
                            ctx.fillRect(x + xx * Z - 1, y + yy * Z - 1, Z + 2, Z + 2);
                        } else {
                            ctx.fillStyle = ch == 'W' ? '#ffffff' : '#535353';
                            ctx.fillRect(x + xx * Z, y + yy * Z, Z, Z);
                        }
                    }
                }
            }
            redrawUnicorn(t);
        }

        function drawBanner(ctx) {
            // a nod to the record the 2020 caught-cheating page played (a Rick Roll),
            // worded so nobody mistakes it for a real ban: the run goes on.
            // Kept above y 46: no obstacle ever flies that high (pennants start at 50)
            var a = calm() ? 1 : Math.min(1, fx.banner / 15, (170 - fx.banner) / 10 + 0.1);
            ctx.globalAlpha = a * 0.92;
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(40, 8, 520, 34);
            ctx.fillStyle = PAL.R;
            ctx.fillRect(40, 8, 520, 2);
            ctx.fillRect(40, 40, 520, 2);
            ctx.globalAlpha = a;
            ctx.textAlign = 'center';
            ctx.fillStyle = PAL.K;
            ctx.font = 'bold 12px Arial, sans-serif';
            ctx.fillText('\u266A Now playing: the record 2020\'s cheaters were sent to \u266A', 300, 23, 510);
            ctx.font = '10px Arial, sans-serif';
            ctx.fillText('(Just a song: nothing is banned and your run counts. Keep running.)', 300, 36, 510);
            ctx.globalAlpha = 1;
        }

        function drawGlitch(ctx) {
            var still = calm();
            var j2 = still ? 0 : (fx.glitch % 6 < 2 ? 2 : 0);
            ctx.globalAlpha = Math.min(1, fx.glitch / 15);
            ctx.font = 'bold 22px Courier New, monospace';
            ctx.textAlign = 'center';
            ctx.lineJoin = 'round';
            if (!still) {
                ctx.fillStyle = 'rgba(47,134,181,0.7)';
                ctx.fillText('404', 300 - 2 - j2, 30);
                ctx.fillStyle = 'rgba(215,38,61,0.7)';
                ctx.fillText('404', 300 + 2 + j2, 30);
            }
            // light outline, dark letters: readable on every year's sky, night included
            ctx.lineWidth = 3;
            ctx.strokeStyle = '#ffffff';
            ctx.strokeText('404', 300, 30);
            ctx.fillStyle = PAL.K;
            ctx.fillText('404', 300, 30);
            ctx.font = 'bold 9px Arial, sans-serif';
            ctx.strokeText('TREAT NOT FOUND', 300, 42);
            ctx.fillText('TREAT NOT FOUND', 300, 42);
            ctx.globalAlpha = 1;
        }

        /**
         * The treats still afloat, drawn again where they are: for a picture
         * the engine draws again without a tick (the 'repaint' hook, when the
         * game changes size on the start or game-over screen). Moves nothing,
         * counts nothing, runs none of logic().
         */
        function drawStill(ctx, r) {
            if (!on || r !== runner) return;
            ctx.save();
            ctx.imageSmoothingEnabled = false;
            for (var k = 0; k < slots.length; k++) {
                var s = slots[k];
                if (s.state != 1) continue;
                ctx.drawImage(sprite(s.kind, s.egg, scaleOf(ctx)), Math.round(s.x - SPR / 2), Math.round(s.y - SPR / 2), SPR, SPR);
            }
            ctx.restore();
        }

        function draw(ctx, r) {
            frame++;
            if (!on || r !== runner) return;
            ctx.save();
            ctx.imageSmoothingEnabled = false;
            if (fx.rainbow > 0) { drawRainbow(ctx, r); if (r.activated && !r.crashed) fx.rainbow--; }
            if (fx.dino > 0) { drawDino(ctx, r); if (!r.crashed) fx.dino--; }
            drawSlots(ctx, r);
            drawParts(ctx);
            if (fx.glitch > 0) { drawGlitch(ctx); fx.glitch--; }
            if (fx.banner > 0) { drawBanner(ctx); fx.banner--; }
            ctx.restore();
        }

        // ---- storage, label, result card, panel, hats
        function sget(key, fb) { try { return HatDash.store ? HatDash.store.get(key, fb) : fb; } catch (e) { return fb; } }
        function sset(key, v) { try { if (HatDash.store) HatDash.store.set(key, v); } catch (e) { } }
        function obj(v) { return v && typeof v == 'object' && !Array.isArray(v) ? v : {}; }
        function loadStats() {
            var s = obj(sget(STORE_KEY, null));
            s.best = typeof s.best == 'number' ? s.best : 0;
            s.total = typeof s.total == 'number' ? s.total : 0;
            s.runs = typeof s.runs == 'number' ? s.runs : 0;
            s.kinds = obj(s.kinds);
            s.eggs = obj(s.eggs);
            s.years = obj(s.years);
            s.off = !!s.off;
            return s;
        }
        var stats = page ? loadStats() : { best: 0, total: 0, runs: 0, kinds: {}, eggs: {}, years: {}, off: false };

        var HATS = [
            { id: 'treat-first', name: 'Sweet Tooth Toque', icon: '🍬',
              desc: 'Took a treat off the course. Not everything out there wants to hurt you.',
              test: function () { return stats.total >= 1; } },
            { id: 'treat-run-10', name: 'Pick-and-Mix Pillbox', icon: '🧁',
              desc: 'Collected ' + RUN_TO_HAT + ' treats in one run.',
              test: function (c) { return c >= RUN_TO_HAT; } },
            { id: 'treat-total-100', name: 'Sugar Rush Sombrero', icon: '🍭',
              desc: 'Collected ' + TOTAL_TO_HAT + ' treats, all told.',
              test: function () { return stats.total >= TOTAL_TO_HAT; } },
            { id: 'treat-set', name: 'Five-Course Toque', icon: '🍰',
              desc: 'Collected one of each of the five everyday treats.',
              test: function () { return COMMON.every(function (k) { return stats.kinds[k] > 0; }); } },
            { id: 'treat-golden', name: 'Gilded Topper', icon: '🌈',
              desc: 'Caught the golden hat. Rainbows were had.',
              test: function () { return !!stats.eggs.golden; } },
            { id: 'treat-eggs', name: 'Egg Hunter\'s Deerstalker', icon: '🕵️',
              desc: 'Found every one of the course\'s ' + EGGS.length + ' rare surprises.',
              test: function () { return EGGS.every(function (k) { return !!stats.eggs[k]; }); } }
        ];
        function registerHats() {
            if (!HatDash.hats || typeof HatDash.hats.register != 'function') return;
            HATS.forEach(function (h) {
                try { HatDash.hats.register({ id: h.id, name: h.name, icon: h.icon, desc: h.desc, secret: true }); } catch (e) { }
            });
        }
        function awardHats(count) {
            if (!HatDash.hats || typeof HatDash.hats.award != 'function') return;
            var got = HatDash.hats.earned ? HatDash.hats.earned() : {};
            HATS.forEach(function (h) {
                if (got[h.id]) return;
                var ok = false;
                try { ok = h.test(count); } catch (e) { }
                if (ok) { try { HatDash.hats.award(h.id); } catch (e) { } }
            });
        }

        /** a run counts for stats and hats only if the player played it */
        function kept() {
            if (HatDash.tainted || debugUsed) return false;
            if (enabled('autopilot')) return false;
            var idx = HatDash.modIndex || [];
            return !(HatDash.enabledMods || []).some(function (id) {
                return idx.some(function (m) { return m.id == id && m.ranked === false; });
            });
        }

        var label = null, labelNum = null, shown = -1;
        function ensureLabel() {
            if (label || !page) return label;
            var hd = root.document.getElementById('hd');
            var scores = hd && hd.querySelector('.scores');
            if (!scores) return null;
            label = root.document.createElement('div');
            label.className = 'hd-treats';
            label.hidden = true;
            label.appendChild(root.document.createTextNode('Treats: '));
            labelNum = root.document.createElement('span');
            labelNum.className = 'fw-bold';
            label.appendChild(labelNum);
            label.title = 'Treats collected this run. A tally of their own: never part of the score.';
            // between "High Score" and "Current Score"
            scores.insertBefore(label, scores.lastElementChild);
            return label;
        }
        function updateLabel() {
            if (!page || shown === run.count) return;
            if (!ensureLabel()) return;
            shown = run.count;
            labelNum.textContent = String(run.count);
            label.hidden = run.count === 0;
            // the first treat ever: the play page says what they are, once (play/js/hatdash.js)
            if (run.count > 0) { try { if (HatDash.introduce) HatDash.introduce('treats'); } catch (e) { } }
        }

        var resultLine = null;
        function showResultLine(count, keptRun, best, newBest) {
            var detail = root.document.getElementById('result-detail');
            if (!detail || !detail.parentNode) return;
            if (!resultLine) {
                resultLine = root.document.createElement('p');
                resultLine.id = 'result-treats';
                resultLine.className = 'small hd-treats-result';
                detail.parentNode.insertBefore(resultLine, detail.nextSibling);
            }
            if (!count) { resultLine.hidden = true; return; }
            resultLine.hidden = false;
            resultLine.textContent = '🍬 Treats: ' + count +
                (keptRun ? (newBest ? ' · a new best' : ' · best ' + best) + ' · ' + stats.total + ' in all' : ' · not kept (this run does not count)') +
                '. A bonus tally of its own: not part of the score, and never submitted.';
        }

        var panel = null;
        function ensurePanel() {
            if (panel || !page || !HatDash.addPanel || !stats.total) return;
            try { panel = HatDash.addPanel('Treats'); } catch (e) { return; }
            renderPanel();
        }
        function renderPanel() {
            if (!panel) return;
            var d = root.document;
            panel.textContent = '';
            var head = d.createElement('p');
            var strong = d.createElement('strong');
            strong.textContent = 'Best run: ' + stats.best + ' · All told: ' + stats.total;
            head.appendChild(strong);
            panel.appendChild(head);
            var kinds = d.createElement('p');
            kinds.className = 'small';
            kinds.textContent = 'Everyday treats: ' + COMMON.map(function (k) {
                return stats.kinds[k] ? NAMES[k] + ' ×' + stats.kinds[k] : '???';
            }).join(', ') + '. Rare surprises found: ' +
                EGGS.filter(function (k) { return stats.eggs[k]; }).length + ' of ' + EGGS.length + '.';
            panel.appendChild(kinds);
            var note = d.createElement('p');
            note.className = 'muted small';
            note.textContent = 'Treats are a tally of their own, kept on this device: they never change your score, ' +
                'your replay code or the leaderboard. The same course always has the same treats in the same places.';
            panel.appendChild(note);
            var lab = d.createElement('label');
            lab.className = 'small';
            var cb = d.createElement('input');
            cb.type = 'checkbox';
            cb.checked = !stats.off;
            cb.addEventListener('change', function () {
                stats.off = !cb.checked;
                sset(STORE_KEY, stats);
                cb.blur();
                try { if (HatDash.toast) HatDash.toast(stats.off ? 'Treats are off from the next run.' : 'Treats are back from the next run.'); } catch (e) { }
            });
            lab.appendChild(cb);
            lab.appendChild(d.createTextNode(' Show treats on the course'));
            panel.appendChild(lab);
        }

        function gameOverPage() {
            var count = run.count, keptRun = on && kept();
            if (!on) return;
            var newBest = false;
            if (keptRun && count > 0) {
                newBest = count > stats.best && stats.runs > 0;
                stats.best = Math.max(stats.best, count);
                stats.total += count;
                stats.runs++;
                for (var k in run.kinds) if (Object.prototype.hasOwnProperty.call(run.kinds, k)) stats.kinds[k] = (stats.kinds[k] || 0) + run.kinds[k];
                for (var e = 0; e < run.eggs.length; e++) if (!stats.eggs[run.eggs[e]]) stats.eggs[run.eggs[e]] = Date.now();
                for (var yk in runYears) if (Object.prototype.hasOwnProperty.call(runYears, yk)) stats.years[yk] = true;
                sset(STORE_KEY, stats);
                awardHats(count);
                ensurePanel();
                renderPanel();
            }
            // after hatdash.js has filled in the result card (its gameOver handler runs after ours)
            var best = stats.best;
            root.setTimeout(function () { try { showResultLine(count, keptRun, best, newBest); } catch (e) { } }, 0);
        }

        // ============================================================ hooks
        game.on('beginRun', function (r) {
            runner = r;
            // off: first person draws its own world, the museum keeps 2020,
            // and the player can switch treats off in the Treats panel
            on = !(enabled('first-person') || enabled('cheat-museum') || (page && stats.off));
            seed = r.seed >>> 0;
            made = 0;
            debugUsed = !!forced;
            run.count = 0; run.kinds = {}; run.eggs = [];
            for (var k = 0; k < slots.length; k++) { slots[k].state = 0; slots[k].anchor = null; slots[k].year = 0; }
            if (page) {
                fx.rainbow = fx.dino = fx.banner = fx.glitch = 0;
                runYears = {};
                trailN = 0;
                for (var q = 0; q < parts.length; q++) parts[q].life = 0;
                shown = -1;
                updateLabel();
                if (resultLine) resultLine.hidden = true;
            }
        });
        game.on('obstacle', function (o, horizon) {
            try { if (forced) debugUsed = true; onObstacle(o, horizon); } catch (e) { }
        });
        game.on('draw', function (ctx, r) {
            try { logic(r); } catch (e) { }
            if (page) {
                try { draw(ctx, r); } catch (e) { }
            }
        });
        if (page) {
            game.on('repaint', function (ctx, r) {
                try { drawStill(ctx, r); } catch (e) { }
            });
        }
        game.on('gameOver', function () {
            api.lastRun = on ? { count: run.count, kinds: JSON.parse(JSON.stringify(run.kinds)), eggs: run.eggs.slice() } : null;
            if (page) { try { gameOverPage(); } catch (e) { } }
        });

        api.force = function (kind) {
            if (BITMAPS[kind] && (COMMON.indexOf(kind) >= 0 || EGGS.indexOf(kind) >= 0)) { forced = kind; debugUsed = true; return true; }
            return false;
        };
        Object.defineProperty(api, 'run', { configurable: true, get: function () { return { count: run.count, kinds: run.kinds, eggs: run.eggs.slice(), on: on }; } });
        api.stats = function () { return JSON.parse(JSON.stringify(stats)); };
        api.slots = slots;

        if (page) {
            registerHats();
            if (R.addStyles) {
                R.addStyles(
                    '.hd-treats { margin: 0 0.75em; white-space: nowrap; }\n' +
                    '.hd-treats[hidden], .hd-treats-result[hidden] { display: none; }\n' +
                    '.hd-treats-result { margin: 4px 0; }\n');
            }
            game.on('ready', function () { registerHats(); ensureLabel(); ensurePanel(); });
            if (root.document.readyState == 'loading') root.document.addEventListener('DOMContentLoaded', ensurePanel);
            else ensurePanel();
        }
    }

    HatDash.registerMod({
        id: 'treats',
        name: 'Treats',
        description: 'Not everything on the course wants to hurt you.',
        author: 'Hat Dash',
        gameplay: false,
        setup: setup
    });
})(typeof self != 'undefined' ? self : this);
