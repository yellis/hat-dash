/*
 * Hat Dash mod: rifts ("the run breaks").
 *
 * Rarely, mid-run in Arcade, the sky cracks, the picture shatters, and for
 * about 20 seconds the game is shown as a different game. Then it cracks
 * again and snaps back. The breaks:
 *   tunnel   the First person view (mods/first-person.js, borrowed through
 *            HatDash.firstPerson; not a copy), cropped to the 2D frame
 *   ceiling  the world upside down: the unicorn runs on the ceiling. The
 *            controls are the same (jump still jumps, it just looks like
 *            falling)
 *   green    an 80s green-screen monitor: one phosphor colour and scanlines
 *
 * Fair: a second of hairline cracks spreading from the sky comes first, so a
 * break never lands on a jump unannounced, and the way back is announced the
 * same way. Never during the year banner (Through the years shows one for
 * ~3.5 s at every 150 points; a break starts and ends only between banners)
 * and never while an Arcade boss is on (HatDash.arcade.bossActive(), checked
 * defensively: a break that would start waits, one under way ends early).
 * Nor while a stairway or secret door is on screen: those have scenes of
 * their own.
 *
 * Rare: at most one break per run, in about 3 runs in 10, somewhere between
 * 200 and 600 points. Whether, where and which kind come from a hash of the
 * run's seed (planFor below), never game.rng(): the same course breaks at the
 * same place, and the course itself is untouched.
 *
 * Cosmetic: only reads the runner (in the 'tick' hook, so the canvas holds
 * the whole of the last frame) and draws on its own canvas laid over the
 * game (and switches CSS classes on the page). It never writes to the game,
 * so scores and replay codes are exactly those of the same run without it.
 * Arcade only: off in Classic (the page loads no default mods there, and the
 * mod checks for Arcade itself) and switchable off in the mod list.
 *
 * For tests and curious people: HatDash.rifts.planFor(seed),
 * HatDash.rifts.force(kind) (break now), HatDash.rifts.state().
 */
(function (root) {
    'use strict';

    var ID = 'rifts';
    var KINDS = ['tunnel', 'ceiling', 'green'];
    var CHANCE = 30;              // in 100 runs
    var AT_MIN = 200, AT_SPAN = 400; // points: the break waits for this score
    var WARN = 60;                // ticks of spreading cracks before the shatter (1 s)
    var SHATTER = 42;             // ticks the shards take to fall away
    var ON = 1200;                // ticks the break lasts (20 s), at least
    var MAX_ON = 1500;            // ...and at most, if banners keep it waiting
    var BANNER = 240;             // ticks a year banner stays up (time-machine: 210, plus a margin)
    var CAPTION = 150;            // ticks the break's name shows

    /** a 32-bit integer hash (deterministic, no game.rng()) */
    function hash(x) {
        x = x >>> 0;
        x = Math.imul(x ^ (x >>> 16), 0x7feb352d) >>> 0;
        x = Math.imul(x ^ (x >>> 15), 0x846ca68b) >>> 0;
        return (x ^ (x >>> 16)) >>> 0;
    }

    /** Does this seed's run break, where, and how? null or { at: points, kind } */
    function planFor(seed) {
        var h = hash((seed >>> 0) ^ 0x52494654); // 'RIFT'
        if (h % 100 >= CHANCE) return null;
        var h2 = hash(h + 1), h3 = hash(h + 2);
        return { at: AT_MIN + h2 % AT_SPAN, kind: KINDS[h3 % KINDS.length], seed: h3 };
    }

    root.HatDash.registerMod({
        id: ID,
        name: 'Rifts',
        description: 'Rarely, mid-run in Arcade, the sky cracks and for 20 seconds the game turns into a different game. Only the picture: same game, same score.',
        author: 'Hat Dash',
        gameplay: false,
        planFor: planFor,
        setup: function (game) {
            var HD = root.HatDash;
            var api = HD.rifts = {
                planFor: planFor,
                kinds: KINDS.slice(),
                force: function () { },
                state: function () { return { phase: 'idle' }; }
            };
            if (game.headless || !root.document) return;
            var doc = root.document;
            var Runner = game.Runner;

            var reducedMotion = !!(root.matchMedia &&
                root.matchMedia('(prefers-reduced-motion: reduce)').matches);

            // ------------------------------------------------------------ state
            // phase: idle | warn | shatterIn | on | warnOut | shatterOut | done
            var plan = null, phase = 'idle', kind = null, t = 0, onTicks = 0;
            var bannerUntil = 0, era = -1, forced = false;
            var cracks = null, shards = null, invertGreen = false;
            var overlay = null, octx = null, k = 1, snap = null, snapCtx = null;
            var runnerRef = null;

            function arcade() {
                var on = HD.enabledMods || [];
                return on.indexOf('relaxed') >= 0 && !(HD.classicRules && HD.classicRules());
            }
            function bossActive() {
                try {
                    var a = HD.arcade;
                    if (a && typeof a.bossActive == 'function') return !!a.bossActive();
                    if (a && a.boss != null) return typeof a.boss == 'object' ? !!a.boss.active : !!a.boss;
                    if (HD.boss != null) return typeof HD.boss == 'object' ? !!HD.boss.active : !!HD.boss;
                } catch (e) { }
                return false;
            }
            /** a stairway or a secret door is on screen (or open): their own scenes come first */
            function specialNear() {
                try {
                    // (inside a climb or a door the run is stopped: no ticks reach us at all)
                    var sw = HD.stairway;
                    if (sw && sw.inGap && sw.inGap(0, 700)) return true;
                    var sd = HD.secretDoors;
                    if (sd && (sd.door || sd.session)) return true;
                } catch (e) { }
                return false;
            }
            /** the player's own First person view is up: everything 2D is hidden, so no break */
            function playerInFirstPerson() {
                var fp = HD.firstPerson;
                return !!(fp && fp.showing() && phase != 'on' && phase != 'warnOut' && phase != 'shatterOut');
            }
            function score(r) {
                return r.distanceMeter ? r.distanceMeter.getActualDistance(Math.ceil(r.distanceRan)) : 0;
            }
            function eraPoints() {
                return HD.timeMachine && HD.timeMachine.eraPoints || 150;
            }
            function bannersOn() {
                return !!(HD.timeMachine && HD.timeMachine.active !== false &&
                    (HD.enabledMods || []).indexOf('time-machine') >= 0);
            }
            /** ticks until the next year banner (a big number without Through the years) */
            function ticksToBanner(r) {
                if (!bannersOn()) return 1e9;
                var ep = eraPoints(), s = score(r);
                var coef = r.distanceMeter && r.distanceMeter.config && r.distanceMeter.config.COEFFICIENT || 0.025;
                var perTick = Math.max(0.05, (r.currentSpeed || 6) * coef);
                return (ep - s % ep) / perTick;
            }
            function clearOfBanners(r, ahead) {
                return !bannersOn() || (r.tick || 0) > bannerUntil && ticksToBanner(r) > ahead;
            }

            // --------------------------------------------------------- the look
            var CSS =
                '.hd-rift{position:absolute;left:0;top:0;width:100%;height:100%;pointer-events:none;z-index:3;border-radius:4px}' +
                'body.hd-rift-ceiling .runner-canvas{transform:scaleY(-1)}' +
                'body.hd-rift-green .runner-canvas{filter:grayscale(1) contrast(1.5) sepia(1) hue-rotate(62deg) saturate(6) brightness(0.95)}' +
                'body.hd-rift-green.hd-rift-invert .runner-canvas{filter:grayscale(1) invert(1) contrast(1.5) sepia(1) hue-rotate(62deg) saturate(6) brightness(0.95)}';
            var GREEN_FILTER = 'grayscale(1) contrast(1.5) sepia(1) hue-rotate(62deg) saturate(6) brightness(0.95)';
            var GREEN_FILTER_INV = 'grayscale(1) invert(1) contrast(1.5) sepia(1) hue-rotate(62deg) saturate(6) brightness(0.95)';

            function setLook(which) {
                var b = doc.body;
                b.classList.toggle('hd-rift-ceiling', which == 'ceiling');
                b.classList.toggle('hd-rift-green', which == 'green');
                b.classList.toggle('hd-rift-invert', which == 'green' && invertGreen);
                if (HD.firstPerson && HD.firstPerson.show) {
                    if (which == 'tunnel') HD.firstPerson.show(true);
                    else if (kind == 'tunnel' || which == null) HD.firstPerson.show(false);
                }
            }

            function attach(r) {
                runnerRef = r;
                if (overlay) return;
                if (Runner.addStyles) Runner.addStyles(CSS);
                overlay = doc.createElement('canvas');
                overlay.className = 'hd-rift';
                overlay.setAttribute('aria-hidden', 'true');
                r.containerEl.appendChild(overlay);
                octx = overlay.getContext('2d');
                sizeOverlay();
            }
            function sizeOverlay() {
                if (!overlay) return;
                var cw = overlay.clientWidth || 600;
                var dpr = root.devicePixelRatio || 1;
                var nk = Math.max(1, Math.min(3, Math.round(cw * dpr / 600)));
                if (nk != k || overlay.width != 600 * nk) {
                    k = nk;
                    overlay.width = 600 * k;
                    overlay.height = 150 * k;
                }
            }
            function clearOverlay() {
                if (!octx) return;
                octx.setTransform(1, 0, 0, 1, 0, 0);
                octx.clearRect(0, 0, overlay.width, overlay.height);
            }

            // ------------------------------------------------------- the cracks
            /** a point on the frame's edge, t in [0, 1500): along the top, down the right, ... */
            function edgePoint(p) {
                p = ((p % 1500) + 1500) % 1500;
                if (p < 600) return { x: p, y: 0, p: p };
                if (p < 750) return { x: 600, y: p - 600, p: p };
                if (p < 1350) return { x: 1350 - p, y: 150, p: p };
                return { x: 0, y: 1500 - p, p: p };
            }
            var CORNERS = [{ x: 600, y: 0, p: 600 }, { x: 600, y: 150, p: 750 }, { x: 0, y: 150, p: 1350 }, { x: 0, y: 0, p: 1500 }];

            /** cracks and shards for one break: from the seed, so a break looks the same every time */
            function makeCracks(seed) {
                var h = hash(seed);
                var ox = 140 + h % 320, oy = 18 + hash(h) % 34;
                var n = 7, rays = [], step = 1500 / n, i;
                for (i = 0; i < n; i++) {
                    var jit = hash(h + 10 + i) % Math.floor(step * 0.6);
                    var e = edgePoint(i * step + jit + (h % 200));
                    // a jagged line from the origin to the edge: a few kinks across it
                    var pts = [{ x: ox, y: oy }], dx = e.x - ox, dy = e.y - oy;
                    var len = Math.sqrt(dx * dx + dy * dy) || 1, nx = -dy / len, ny = dx / len;
                    for (var s = 1; s < 6; s++) {
                        var off = (hash(h + 100 + i * 8 + s) % 17) - 8;
                        pts.push({ x: ox + dx * s / 6 + nx * off, y: oy + dy * s / 6 + ny * off });
                    }
                    pts.push(e);
                    // a small branch off the middle
                    var bi = 2 + hash(h + 300 + i) % 3, bp = pts[bi];
                    var bl = 10 + hash(h + 400 + i) % 22, side = (hash(h + 500 + i) & 1) ? 1 : -1;
                    rays.push({ pts: pts, edge: e, branch: [bp, { x: bp.x + (dx / len) * bl + nx * side * bl, y: bp.y + (dy / len) * bl + ny * side * bl }] });
                }
                rays.sort(function (a, b) { return a.edge.p - b.edge.p; });
                // shards: the sector between two rays (with any corner between them), cut in two
                var list = [];
                for (i = 0; i < rays.length; i++) {
                    var a = rays[i], b = rays[(i + 1) % rays.length];
                    var pa = a.edge.p, pb = b.edge.p + (i == rays.length - 1 ? 1500 : 0);
                    var rim = [a.edge];
                    CORNERS.forEach(function (c) {
                        [c.p, c.p + 1500].forEach(function (cp) { if (cp > pa && cp < pb) rim.push({ x: c.x, y: c.y, p: cp }); });
                    });
                    rim.sort(function (u, v) { return (u.p < pa ? u.p + 1500 : u.p) - (v.p < pa ? v.p + 1500 : v.p); });
                    rim.push(b.edge);
                    var ma = a.pts[3], mb = b.pts[3];
                    var inner = [{ x: ox, y: oy }, ma, mb];
                    var outer = [ma].concat(rim, [mb]);
                    [inner, outer].forEach(function (poly, j) {
                        var cx = 0, cy = 0;
                        poly.forEach(function (q) { cx += q.x; cy += q.y; });
                        cx /= poly.length; cy /= poly.length;
                        var hh = hash(h + 700 + i * 2 + j);
                        var vx = (cx - ox) * 0.012 + ((hh % 7) - 3) * 0.15;
                        list.push({
                            poly: poly, cx: cx, cy: cy,
                            vx: vx, vy: -1.6 - (hh % 13) * 0.12 + (cy - oy) * 0.01,
                            vr: ((hash(hh) % 21) - 10) * 0.004,
                            delay: (j ? 4 : 0) + hash(hh + 1) % 5
                        });
                    });
                }
                return { ox: ox, oy: oy, rays: rays, shards: list };
            }

            function drawCracks(c, amount, glow) {
                if (!cracks) return;
                c.save();
                c.lineCap = 'round';
                c.lineJoin = 'round';
                // a phone shows the 600px world ~340px wide: thicker lines there
                var cw = overlay.clientWidth || 600, thick = cw < 560 ? Math.min(2, 600 / cw) : 1;
                for (var pass = 0; pass < 2; pass++) {
                    c.strokeStyle = pass ? 'rgba(255,255,255,0.95)' : 'rgba(20,10,40,' + (0.55 + 0.3 * glow) + ')';
                    c.lineWidth = (pass ? 0.9 : 2.6) * thick;
                    cracks.rays.forEach(function (ray) {
                        var pts = ray.pts, segs = (pts.length - 1) * amount;
                        c.beginPath();
                        c.moveTo(pts[0].x, pts[0].y);
                        for (var s = 1; s < pts.length && s - 1 < segs; s++) {
                            var f = Math.min(1, segs - (s - 1));
                            c.lineTo(pts[s - 1].x + (pts[s].x - pts[s - 1].x) * f, pts[s - 1].y + (pts[s].y - pts[s - 1].y) * f);
                        }
                        if (amount > 0.45) {
                            var bf = Math.min(1, (amount - 0.45) * 3), b = ray.branch;
                            c.moveTo(b[0].x, b[0].y);
                            c.lineTo(b[0].x + (b[1].x - b[0].x) * bf, b[0].y + (b[1].y - b[0].y) * bf);
                        }
                        c.stroke();
                    });
                }
                // the impact point glints
                c.fillStyle = 'rgba(255,255,255,' + (0.5 + 0.5 * glow) + ')';
                c.beginPath();
                c.arc(cracks.ox, cracks.oy, 2 + 2 * glow, 0, 6.2832);
                c.fill();
                c.restore();
            }

            // ------------------------------------------------------ the snapshot
            /** what is on screen now, as a 600x150 picture (for the shards) */
            function takeSnapshot(view) {
                var r = runnerRef;
                if (!r || !r.canvas) return false;
                if (!snap) {
                    snap = doc.createElement('canvas');
                    snapCtx = snap.getContext('2d');
                }
                if (!snapCtx) return false;
                snap.width = 600 * k; snap.height = 150 * k;
                var c = snapCtx;
                c.setTransform(1, 0, 0, 1, 0, 0);
                c.clearRect(0, 0, snap.width, snap.height);
                try {
                    if (view == 'tunnel') {
                        var fc = r.containerEl.querySelector('.hd-fp-canvas');
                        if (!fc) return false;
                        // object-fit:cover: the band of its 600x300 that First person shows
                        var crop = HD.firstPerson && HD.firstPerson.crop != null ? HD.firstPerson.crop : 0.5;
                        var sh = fc.height / 2, sy = (fc.height - sh) * crop;
                        c.drawImage(fc, 0, sy, fc.width, sh, 0, 0, snap.width, snap.height);
                    } else {
                        if (view == 'ceiling') { c.translate(0, snap.height); c.scale(1, -1); }
                        if (view == 'green' && 'filter' in c) c.filter = invertGreen ? GREEN_FILTER_INV : GREEN_FILTER;
                        c.drawImage(r.canvas, 0, 0, r.canvas.width, r.canvas.height, 0, 0, snap.width, snap.height);
                        c.filter = 'none';
                    }
                } catch (e) { return false; }
                return true;
            }

            /** is the game picture mostly light? (green screen inverts it: dark glass, bright figures) */
            function mostlyLight(r) {
                try {
                    var s = doc.createElement('canvas');
                    s.width = 24; s.height = 6;
                    var c = s.getContext('2d');
                    c.drawImage(r.canvas, 0, 0, 24, 6);
                    var d = c.getImageData(0, 0, 24, 6).data, sum = 0;
                    for (var i = 0; i < d.length; i += 4) sum += d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11;
                    return sum / (d.length / 4) > 128;
                } catch (e) { return true; }
            }

            function drawShards(c, tt) {
                if (!cracks || !snap) return;
                c.save();
                cracks.shards.forEach(function (s) {
                    var u = Math.max(0, tt - s.delay);
                    var dx = s.vx * u, dy = s.vy * u + 0.11 * u * u, rot = s.vr * u;
                    if (s.cy + dy > 200) return; // fallen out of the frame
                    c.save();
                    c.globalAlpha = Math.max(0, 1 - u / (SHATTER + 4));
                    c.translate(s.cx + dx, s.cy + dy);
                    c.rotate(rot);
                    c.translate(-s.cx, -s.cy);
                    c.beginPath();
                    c.moveTo(s.poly[0].x, s.poly[0].y);
                    for (var i = 1; i < s.poly.length; i++) c.lineTo(s.poly[i].x, s.poly[i].y);
                    c.closePath();
                    c.save();
                    c.clip();
                    c.drawImage(snap, 0, 0, snap.width, snap.height, 0, 0, 600, 150);
                    c.restore();
                    c.strokeStyle = 'rgba(255,255,255,0.8)';
                    c.lineWidth = 1;
                    c.stroke();
                    c.restore();
                });
                c.restore();
            }

            function drawCaption(c, text, a) {
                var phone = overlay.clientWidth > 0 && overlay.clientWidth < 500;
                var size = phone ? 20 : 12;
                c.save();
                c.globalAlpha = a;
                c.font = 'bold ' + size + 'px Consolas, Menlo, monospace';
                c.textAlign = 'center';
                var w = Math.min(560, c.measureText ? (c.measureText(text).width || 200) + 16 : 220);
                c.fillStyle = 'rgba(20,10,40,0.78)';
                c.fillRect(300 - w / 2, 150 - size - 14, w, size + 8);
                c.fillStyle = kind == 'green' ? '#7dff8a' : '#ffffff';
                c.fillText(text, 300, 150 - 11);
                c.restore();
            }
            var CAPTIONS = { tunnel: 'THE RUN BROKE: TUNNEL VISION', ceiling: 'THE RUN BROKE: UPSIDE DOWN', green: 'THE RUN BROKE: 1983' };

            function drawGreenExtras(c, tick) {
                // scanlines and a cursor: the monitor's glass
                c.save();
                c.fillStyle = 'rgba(0,0,0,0.22)';
                for (var y = 0; y < 150; y += 3) c.fillRect(0, y, 600, 1);
                c.fillStyle = '#7dff8a';
                c.font = '10px Consolas, Menlo, monospace';
                c.textAlign = 'left';
                c.fillText('C:\\HATDASH>' + ((tick >> 5) & 1 ? '_' : ''), 6, 146);
                c.restore();
            }

            // --------------------------------------------------------- the loop
            function begin(r, which) {
                kind = which;
                cracks = makeCracks((plan && plan.seed || 1) + (r.seed >>> 0));
                phase = 'warn'; t = 0;
            }
            function swap(r, which) {
                // the picture as it is now flies apart; underneath, the other view
                var from = phase == 'warn' ? null : kind;
                if (which == 'tunnel' && !(HD.firstPerson && HD.firstPerson.ready && HD.firstPerson.ready())) {
                    which = kind = 'ceiling'; // First person could not be loaded
                }
                if (which == 'green') invertGreen = mostlyLight(r);
                var ok = reducedMotion ? false : takeSnapshot(from);
                setLook(which);
                shards = ok;
            }
            function finish() {
                setLook(null);
                phase = 'done'; t = 0; shards = false;
                clearOverlay();
            }
            function reset() {
                if (phase != 'idle' && phase != 'done') setLook(null);
                phase = 'idle'; t = 0; kind = null; cracks = null; shards = false; onTicks = 0;
                forced = false;
                clearOverlay();
            }

            function tick(r) {
                attach(r);
                var tk = r.tick || 0;
                // year banners: one at the start of a run and one at every era change
                var e = Math.floor(score(r) / eraPoints());
                if (e != era) { era = e; bannerUntil = tk + BANNER; }

                if (r.crashed) { if (phase != 'idle' && phase != 'done') finish(); return; }

                if (phase == 'idle') {
                    if (!plan || playerInFirstPerson() || !arcade() && !forced) return;
                    if (score(r) < plan.at && !forced) return;
                    if (bossActive() || specialNear() || !clearOfBanners(r, WARN + SHATTER + 30)) return;
                    sizeOverlay();
                    begin(r, plan.kind);
                }
                t++;
                if (phase == 'warn' && t >= WARN) { swap(r, kind); phase = 'shatterIn'; t = 0; onTicks = 0; }
                else if (phase == 'shatterIn' && t >= SHATTER) { phase = 'on'; t = 0; }
                else if (phase == 'on') {
                    onTicks++;
                    var boss = bossActive();
                    if (boss || onTicks >= MAX_ON ||
                        onTicks >= ON && clearOfBanners(r, WARN + SHATTER + 20)) {
                        cracks = makeCracks((plan && plan.seed || 1) + 77 + (r.seed >>> 0));
                        phase = 'warnOut'; t = 0;
                        if (boss) t = WARN; // a boss: back at once, no waiting
                    }
                } else if (phase == 'warnOut' && t >= WARN) { swap(r, null); phase = 'shatterOut'; t = 0; }
                else if (phase == 'shatterOut' && t >= SHATTER) { finish(); }
                paint(tk);
            }

            function paint(tk) {
                if (!octx) return;
                clearOverlay();
                if (phase == 'idle' || phase == 'done') return;
                octx.setTransform(k, 0, 0, k, 0, 0);
                if (kind == 'green' && (phase == 'on' || phase == 'warnOut' || phase == 'shatterIn')) drawGreenExtras(octx, tk);
                if (phase == 'warn' || phase == 'warnOut') {
                    var a = reducedMotion ? 1 : Math.min(1, (t + 1) / WARN * 1.15);
                    var flick = reducedMotion ? 1 : ((t >> 2) & 1 ? 1 : 0.6);
                    drawCracks(octx, a, flick * a);
                } else if (phase == 'shatterIn' || phase == 'shatterOut') {
                    if (shards) drawShards(octx, t);
                }
                if (phase == 'shatterIn' || phase == 'on' && t < CAPTION) {
                    var ct = phase == 'on' ? t + SHATTER : t;
                    var ca = Math.min(1, ct / 10, (CAPTION + SHATTER - ct) / 20);
                    if (ca > 0) drawCaption(octx, CAPTIONS[kind] || '', ca);
                }
            }

            game.on('beginRun', function (r) {
                reset();
                runnerRef = r;
                era = -1; bannerUntil = 0;
                plan = arcade() ? planFor(r.seed) : null;
                // the tunnel borrows First person: load it now, quietly, long before it is needed
                if (plan && plan.kind == 'tunnel' && !HD.firstPerson && HD.loadMod &&
                    (HD.enabledMods || []).indexOf('first-person') < 0) {
                    HD.firstPersonGuest = true;
                    HD.loadMod('first-person').catch(function () { /* the break falls back to the ceiling */ });
                }
            });
            // at the start of each tick: the canvas still holds the whole of the last
            // frame (other mods' draw hooks, Through the years' sky among them, run
            // after ours), which is what the shards and the green screen sample
            game.on('tick', function (r) { tick(r); });
            game.on('gameOver', function () { if (phase != 'idle' && phase != 'done') finish(); });

            api.force = function (which) {
                var r = Runner.instance_;
                if (!r) return false;
                if (phase != 'idle' && phase != 'done') return false;
                forced = true;
                plan = { at: 0, kind: KINDS.indexOf(which) >= 0 ? which : 'ceiling', seed: 12345 };
                if (plan.kind == 'tunnel' && !HD.firstPerson && HD.loadMod) {
                    HD.firstPersonGuest = true;
                    return HD.loadMod('first-person').then(function () { phase = 'idle'; return true; });
                }
                phase = 'idle';
                return true;
            };
            api.state = function () {
                return { phase: phase, kind: kind, plan: plan, onTicks: onTicks, t: t, invert: invertGreen };
            };
        }
    });
})(typeof self != 'undefined' ? self : this);
