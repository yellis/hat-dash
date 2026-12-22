/*
 * Hat Dash Wardrobe - the editor.
 *
 * Bring a picture (Stack Exchange profile, Gravatar, a local file, or the
 * unicorn), put hats on it, save a PNG. Nothing is uploaded: the only network
 * requests are the profile lookup and picture you ask for (and, if it exists,
 * official/index.json next to this page).
 *
 * The scene is redrawn on every input event, never on a timer, so it works
 * the same in a hidden or throttled tab.
 */
(function () {
    'use strict';

    var HW = window.HatWardrobe;
    var $ = function (id) { return document.getElementById(id); };
    var DEG = Math.PI / 180;

    // inset of the picture when the hat overhangs: 80%, bottom-centred
    var INSET = 0.8;
    var KIND_SPOT = { // where each kind of hat lands first, in picture units
        hat: { x: 0.5, y: 0.2, s: 0.6, r: -6 },
        eyes: { x: 0.5, y: 0.42, s: 0.66, r: 0 },
        face: { x: 0.5, y: 0.6, s: 0.5, r: 0 },
        neck: { x: 0.5, y: 0.9, s: 0.75, r: 0 }
    };
    var BG = [
        { id: 'none', label: 'Transparent' },
        { id: 'blur', label: 'Your picture, carried on softly past its edges' },
        { id: 'ffffff', label: 'White' },
        { id: 'f3c07b', label: 'Sand' },
        { id: '5bb5e0', label: 'Sky' },
        { id: 'f48024', label: 'Orange' },
        { id: '8a2456', label: 'Plum' },
        { id: '2b2b2b', label: 'Charcoal' }
    ];

    // ------------------------------------------------------------ state
    var state = {
        src: { type: 'unicorn' },   // {type:'so', site, id, name} | {type:'gravatar'} | {type:'file'} | {type:'unicorn'}
        img: null,                  // drawable (image or canvas)
        tainted: false,             // the picture cannot be exported
        head: null,                 // per-picture override of where a 'hat' lands
        layers: [],                 // {h: id, x, y, s, r, f}, bottom first
        sel: -1,
        overhang: true,
        circle: false,
        crop: { z: 1, x: 0.5, y: 0.5 }, // picture zoom and centre (0..1), for photos that are not head-and-shoulders
        bg: 'none',
        view: { z: 1, tx: 0, ty: 0 }, // Fit in frame: picture and hats scaled and moved together inside the frame
        style: 'smooth',              // how hats are drawn: arcade, pixel or smooth (HW.STYLES)
        exportMode: 'whole',          // 'whole': the saved picture grows to hold a hat that sticks out; 'cut': cut at the frame
        group: 'hatdash',
        mode: 'swap'
    };
    var earned = {};                // game hat ids the player has (read from the game's localStorage)
    var seen = {};                  // game hat ids whose "new" marker has been seen
    var storageOk = true;           // false when this browser will not let the page read storage at all
    var stage = $('stage'), sctx = stage.getContext('2d');
    var backoffUntil = 0;

    function hat(id) { return HW.byId[id]; }
    // Hats earned in the game: locked until the game hat named in H.need is in the game's storage
    function isLocked(H) { return !!(H && H.need && !earned[H.need]); }
    function hideName(H) { return isLocked(H) && !!H.secret; }
    function shownName(H) { return hideName(H) ? '???' : H.n; }
    /** the spoiler-free line for a locked hat */
    function lockLine(H) { return H.hint || H.how; }
    function selLayer() { return state.layers[state.sel] || null; }

    // ------------------------------------------------------------ status
    function say(msg, kind) {
        var el = $('status');
        el.textContent = msg || '';
        el.className = 'status' + (kind ? ' ' + kind : '');
    }
    function note(html, kind) {
        var el = $('export-note');
        el.textContent = '';
        if (typeof html == 'string') el.textContent = html; else if (html) el.appendChild(html);
        el.className = 'small export-note' + (kind ? ' ' + kind : '');
    }

    // ------------------------------------------------------------ geometry
    /** the picture's box inside a square of side n */
    function box(n) {
        if (!state.overhang) return { x: 0, y: 0, w: n, h: n };
        var w = n * INSET;
        return { x: (n - w) / 2, y: n - w, w: w, h: w };
    }
    /** pixels per hat grid unit, for a layer in box b */
    function unit(L, b) {
        var H = hat(L.h);
        return L.s * b.w / H.a[2];
    }
    function layerMatrix(L, b) {
        var k = unit(L, b);
        return { ox: b.x + L.x * b.w, oy: b.y + L.y * b.h, k: k, c: Math.cos(L.r * DEG), sn: Math.sin(L.r * DEG), f: L.f ? -1 : 1 };
    }
    /** hat-local corners (grid units, origin at the anchor) */
    function localRect(H) {
        return { x0: -(H.a[0] + 1), y0: -(H.a[1] + 1), x1: H.w + 1 - H.a[0], y1: H.h + 1 - H.a[1] };
    }
    function toWorld(m, lx, ly) {
        var x = lx * m.k * m.f, y = ly * m.k;
        return { x: m.ox + x * m.c - y * m.sn, y: m.oy + x * m.sn + y * m.c };
    }
    function toLocal(m, wx, wy) {
        var dx = wx - m.ox, dy = wy - m.oy;
        var x = dx * m.c + dy * m.sn, y = -dx * m.sn + dy * m.c;
        return { x: x / m.k * m.f, y: y / m.k };
    }

    // ------------------------------------------------------------ drawing
    var checker = null;
    function checkerPattern(ctx, cell) {
        var cs = getComputedStyle(document.documentElement);
        var a = cs.getPropertyValue('--check-a').trim() || '#fff', b = cs.getPropertyValue('--check-b').trim() || '#eee';
        var key = a + b + cell;
        if (!checker || checker.key != key) {
            var c = document.createElement('canvas');
            c.width = c.height = cell * 2;
            var x = c.getContext('2d');
            x.fillStyle = a; x.fillRect(0, 0, cell * 2, cell * 2);
            x.fillStyle = b; x.fillRect(0, 0, cell, cell); x.fillRect(cell, cell, cell, cell);
            checker = { key: key, c: c };
        }
        return ctx.createPattern(checker.c, 'repeat');
    }

    function drawPicture(ctx, b) {
        var img = state.img;
        if (!img) { ctx.fillStyle = '#ddd'; ctx.fillRect(b.x, b.y, b.w, b.h); return; }
        var iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
        // the square that shows: the largest one, zoomed and moved by the picture sliders
        var c = state.crop, side = Math.min(iw, ih) / c.z;
        var sx = (iw - side) * c.x, sy = (ih - side) * c.y;
        ctx.imageSmoothingEnabled = !img.pixelated;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, sx, sy, side, side, b.x, b.y, b.w, b.h);
    }

    /**
     * The picture carried on past its own edges, for the saved square: the photo is mirrored
     * across each edge (so what lies just outside an edge is that edge's own background, not
     * the face), then softened so the mirroring does not show. N pixels square.
     */
    var extendCache = null;
    function extendedPicture(N) {
        var a = exportArea(), m = viewM(1), b = box(1);
        var p = { x: (m.tx + m.z * b.x - a.x) / a.s, y: (m.ty + m.z * b.y - a.y) / a.s, s: m.z * b.w / a.s };
        var key = [N, p.x, p.y, p.s, state.crop.z, state.crop.x, state.crop.y, state.imgSerial].join();
        if (extendCache && extendCache.key == key) return extendCache.c;
        // drawn small, so scaling it up blurs it (works where canvas filters do not)
        var n = Math.max(24, Math.min(160, Math.round(N / 5)));
        var t = document.createElement('canvas');
        t.width = t.height = n;
        var x = t.getContext('2d'), img = state.img;
        x.imageSmoothingEnabled = true; x.imageSmoothingQuality = 'high';
        if (img) extendBand(x, n, p);
        var out = document.createElement('canvas');
        out.width = out.height = N;
        var o = out.getContext('2d');
        o.imageSmoothingEnabled = true; o.imageSmoothingQuality = 'high';
        if (typeof o.filter == 'string') o.filter = 'blur(' + Math.max(1, N / 60).toFixed(1) + 'px)';
        // a little past each edge, so the blur does not fade out at the border
        var e = N * 0.03;
        o.drawImage(t, -e, -e, N + 2 * e, N + 2 * e);
        o.filter = 'none';
        extendCache = { key: key, c: out };
        return out;
    }
    /**
     * Fill an n-pixel square whose picture sits at p (fractions of n) with the picture, and,
     * outside it, its outer band only (the outer 14% of each side) mirrored back and forth
     * outwards, so the face is never repeated into the margin however wide it is.
     */
    var BAND = 0.14;
    function extendBand(x, n, p) {
        var S = Math.max(8, Math.round(p.s * n)), ox = Math.round(p.x * n), oy = Math.round(p.y * n);
        var src = document.createElement('canvas');
        src.width = src.height = S;
        var sx = src.getContext('2d');
        sx.imageSmoothingEnabled = true; sx.imageSmoothingQuality = 'high';
        drawPicture(sx, { x: 0, y: 0, w: S, h: S });
        var w = Math.max(2, Math.round(S * BAND));
        function fold(u) { // a position along one side, outside the picture too, to one inside it
            if (u >= 0 && u < S) return u;
            var d = u < 0 ? -u - 1 : u - S, k = d % (2 * w);
            var q = k < w ? k : 2 * w - 1 - k; // back and forth across the band
            return u < 0 ? q : S - 1 - q;
        }
        try {
            var sd = sx.getImageData(0, 0, S, S).data, out = x.createImageData(n, n), od = out.data;
            // the band's mean colour along each side (per row for left and right, per column for
            // top and bottom), smoothed: further out, the mirrored band fades into it, so the
            // repeats do not show
            function means(horiz, far) {
                var m = [];
                for (var i = 0; i < S; i++) {
                    var r = 0, g = 0, b = 0;
                    for (var j = 0; j < w; j++) {
                        var jj = far ? S - 1 - j : j, s = (horiz ? i * S + jj : jj * S + i) * 4;
                        r += sd[s]; g += sd[s + 1]; b += sd[s + 2];
                    }
                    m.push([r / w, g / w, b / w]);
                }
                var R = Math.max(1, Math.round(S * 0.08));
                return m.map(function (_, i) {
                    var t = [0, 0, 0], c = 0;
                    for (var k = Math.max(0, i - R); k <= Math.min(S - 1, i + R); k++) { t[0] += m[k][0]; t[1] += m[k][1]; t[2] += m[k][2]; c++; }
                    return [t[0] / c, t[1] / c, t[2] / c];
                });
            }
            var mL = means(true, false), mR = means(true, true), mT = means(false, false), mB = means(false, true);
            for (var Y = 0; Y < n; Y++) {
                var uy = Y - oy, vy = fold(uy), dy = uy < 0 ? -uy : uy >= S ? uy - S + 1 : 0;
                for (var X = 0; X < n; X++) {
                    var ux = X - ox, vx = fold(ux), dx = ux < 0 ? -ux : ux >= S ? ux - S + 1 : 0;
                    var s = (vy * S + vx) * 4, o = (Y * n + X) * 4;
                    var t = Math.min(0.9, Math.max(dx, dy) / (2.5 * w));
                    if (t > 0) {
                        var a = dx ? (ux < 0 ? mL : mR)[vy] : null, b = dy ? (uy < 0 ? mT : mB)[vx] : null;
                        var m = a && b ? [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2] : a || b;
                        od[o] = sd[s] + (m[0] - sd[s]) * t; od[o + 1] = sd[s + 1] + (m[1] - sd[s + 1]) * t; od[o + 2] = sd[s + 2] + (m[2] - sd[s + 2]) * t;
                    } else { od[o] = sd[s]; od[o + 1] = sd[s + 1]; od[o + 2] = sd[s + 2]; }
                    od[o + 3] = 255;
                }
            }
            x.putImageData(out, 0, 0);
        } catch (e) { // a picture whose pixels may not be read: just stretch it to fill
            x.drawImage(src, 0, 0, n, n);
        }
    }
    /** what is behind the picture in the saved square: nothing, a colour, or the picture carried on past its edges */
    function drawBackdrop(ctx, x, y, side) {
        if (state.bg == 'none') return;
        if (state.bg == 'blur') {
            ctx.save();
            ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
            ctx.drawImage(extendedPicture(Math.max(64, Math.min(1024, Math.round(side)))), x, y, side, side);
            ctx.restore();
            return;
        }
        ctx.fillStyle = '#' + state.bg;
        ctx.fillRect(x, y, side, side);
    }

    function drawLayer(ctx, L, b) {
        var H = hat(L.h);
        if (!H) return;
        var m = layerMatrix(L, b), r = localRect(H);
        ctx.save();
        ctx.translate(m.ox, m.oy);
        ctx.rotate(L.r * DEG);
        ctx.scale(m.f * m.k, m.k);
        var src = HW.big(H);
        // pixel art scaled down from the big copy keeps crisp edges and turns smoothly
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(src, r.x0, r.y0, r.x1 - r.x0, r.y1 - r.y0);
        ctx.restore();
    }

    function clipShape(ctx, b, round) {
        ctx.beginPath();
        if (round) ctx.arc(b.x + b.w / 2, b.y + b.h / 2, b.w / 2, 0, Math.PI * 2);
        else ctx.rect(b.x, b.y, b.w, b.h);
        ctx.clip();
    }

    // ------------------------------------------------------------ the frame
    // The stage shows a workspace a little bigger than the picture you save, so a hat that
    // pokes out can be seen: the frame plus 12.5% around it, or more when the saved picture
    // has grown to hold a hat that sticks far out. While a hat is being dragged the view is
    // held still (regionLock), so the pointer and the picture never fight.
    var regionLock = null;
    function region() {
        if (regionLock) return regionLock;
        var a = exportArea(), R = a.grown ? Math.max(1.25, a.s * 1.1) : 1.25;
        var cx = a.grown ? a.x + a.s / 2 : 0.5, cy = a.grown ? a.y + a.s / 2 : 0.5;
        return { R: R, x: cx - R / 2, y: cy - R / 2 };
    }
    /** where the frame is on a stage of side n */
    function frameRect(n) { var g = region(), s = n / g.R; return { x: -g.x * s, y: -g.y * s, s: s }; }
    /** the view (Fit in frame): design point p becomes t + z * p, for a frame of side D */
    function viewM(D) {
        var v = state.view;
        return { z: v.z, tx: D * (0.5 + v.tx - 0.5 * v.z), ty: D * (0.5 + v.ty - 0.5 * v.z) };
    }
    function isFitted() { return state.view.z !== 1 || state.view.tx !== 0 || state.view.ty !== 0; }

    /** every hat's visible corners and the picture, in design units (frame side = 1), before the view */
    function contentBox() {
        var b = box(1), x0 = b.x, y0 = b.y, x1 = b.x + b.w, y1 = b.y + b.h;
        state.layers.forEach(function (L) {
            var H = hat(L.h);
            if (!H) return;
            var m = layerMatrix(L, b), r = HW.bounds(H);
            [[r.x0, r.y0], [r.x1, r.y0], [r.x1, r.y1], [r.x0, r.y1]].forEach(function (c) {
                var p = toWorld(m, c[0], c[1]);
                x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y);
            });
        });
        return { x0: x0, y0: y0, x1: x1, y1: y1 };
    }
    /** the same, as it sits in the frame after the view */
    function viewedBox() {
        var c = contentBox(), v = viewM(1);
        return { x0: v.tx + v.z * c.x0, y0: v.ty + v.z * c.y0, x1: v.tx + v.z * c.x1, y1: v.ty + v.z * c.y1 };
    }
    var EPS = 0.004;
    function outsideFrame(c) { return c.x0 < -EPS || c.y0 < -EPS || c.x1 > 1 + EPS || c.y1 > 1 + EPS; }
    /** what gets saved, as a square in frame units: the frame, or (Keep it all) a bigger square holding everything */
    function exportArea() {
        var c = viewedBox();
        if (state.exportMode == 'cut' || !outsideFrame(c)) return { x: 0, y: 0, s: 1, grown: false };
        var x0 = Math.min(0, c.x0), y0 = Math.min(0, c.y0), x1 = Math.max(1, c.x1), y1 = Math.max(1, c.y1);
        var s = Math.max(x1 - x0, y1 - y0) * 1.04;
        return { x: (x0 + x1) / 2 - s / 2, y: (y0 + y1) / 2 - s / 2, s: s, grown: true };
    }

    /** soft edges: with the blurred picture behind, or a colour that Fit in frame matched to it */
    function feathering() { return state.bg == 'blur' || (state.feather && state.bg != 'none'); }
    /** the picture, n pixels square, fading out at the edges that do not touch the saved square's own edge */
    function featheredPicture(n) {
        var c = document.createElement('canvas');
        c.width = c.height = n;
        var x = c.getContext('2d');
        drawPicture(x, { x: 0, y: 0, w: n, h: n });
        x.globalCompositeOperation = 'destination-out';
        var f = n * 0.08;
        function fade(x0, y0, x1, y1, rx, ry, rw, rh) { // gone at (x0,y0), whole at (x1,y1)
            var g = x.createLinearGradient(x0, y0, x1, y1);
            g.addColorStop(0, 'rgba(0,0,0,1)'); g.addColorStop(1, 'rgba(0,0,0,0)');
            x.fillStyle = g; x.fillRect(rx, ry, rw, rh);
        }
        if (state.circle) {
            var r = x.createRadialGradient(n / 2, n / 2, n / 2 - f, n / 2, n / 2, n / 2);
            r.addColorStop(0, 'rgba(0,0,0,0)'); r.addColorStop(1, 'rgba(0,0,0,1)');
            x.fillStyle = r; x.fillRect(0, 0, n, n);
            return c;
        }
        var m = viewM(1), b = box(1), a = exportArea();
        var left = m.tx + m.z * b.x, top = m.ty + m.z * b.y, side = m.z * b.w;
        var inside = function (gap) { return gap > 0.004; };
        if (inside(left - a.x)) fade(0, 0, f, 0, 0, 0, f, n);
        if (inside(a.x + a.s - left - side)) fade(n, 0, n - f, 0, n - f, 0, f, n);
        if (inside(top - a.y)) fade(0, 0, 0, f, 0, 0, n, f);
        if (inside(a.y + a.s - top - side)) fade(0, n, 0, n - f, 0, n - f, n, f);
        return c;
    }
    /** a colour when the picture's top and sides are nearly one colour, otherwise the blurred picture */
    function matchedBackground() {
        try {
            var n = 32, c = document.createElement('canvas');
            c.width = c.height = n;
            var x = c.getContext('2d');
            drawPicture(x, { x: 0, y: 0, w: n, h: n });
            var d = x.getImageData(0, 0, n, n).data, px = [];
            for (var i = 0; i < n; i++) {
                // the top row and both sides; not the bottom, where shoulders are
                [i * 4, (i * n) * 4, (i * n + n - 1) * 4].forEach(function (o) { if (d[o + 3] > 240) px.push([d[o], d[o + 1], d[o + 2]]); });
            }
            if (px.length < n * 2) return 'blur';
            var mean = [0, 1, 2].map(function (k) { return px.reduce(function (s, p) { return s + p[k]; }, 0) / px.length; });
            var off = px.reduce(function (s, p) { return s + Math.abs(p[0] - mean[0]) + Math.abs(p[1] - mean[1]) + Math.abs(p[2] - mean[2]); }, 0) / px.length;
            if (!(off < 30)) return 'blur';
            return mean.map(function (v) { var h = Math.round(v).toString(16); return h.length < 2 ? '0' + h : h; }).join('');
        } catch (e) { return 'blur'; } // a picture whose pixels may not be read
    }

    /** picture and hats in a frame of side D (the context's origin is the frame's corner) */
    function drawWorld(ctx, D, guides) {
        var m = viewM(D), b = box(D);
        ctx.save();
        ctx.translate(m.tx, m.ty);
        ctx.scale(m.z, m.z);
        ctx.save();
        clipShape(ctx, b, state.circle);
        if (feathering()) {
            ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
            ctx.drawImage(featheredPicture(Math.max(8, Math.min(2048, Math.round(b.w * m.z)))), b.x, b.y, b.w, b.h);
        } else drawPicture(ctx, b);
        ctx.restore();

        ctx.save();
        if (!state.overhang) clipShape(ctx, b, state.circle);
        state.layers.forEach(function (L) { drawLayer(ctx, L, b); });
        ctx.restore();

        var L = guides && selLayer();
        if (L && hat(L.h)) {
            var u = D / 400 / m.z, mm = layerMatrix(L, b), r = localRect(hat(L.h));
            var pts = [toWorld(mm, r.x0, r.y0), toWorld(mm, r.x1, r.y0), toWorld(mm, r.x1, r.y1), toWorld(mm, r.x0, r.y1)];
            ctx.setLineDash([5 * u, 4 * u]);
            ctx.strokeStyle = '#f48024';
            ctx.lineWidth = Math.max(0.5, 2 * u);
            ctx.beginPath();
            pts.forEach(function (p, i) { if (i) ctx.lineTo(p.x, p.y); else ctx.moveTo(p.x, p.y); });
            ctx.closePath(); ctx.stroke();
            // the corner knob: drag it to resize and tilt
            var kp = knobPoint(D);
            ctx.setLineDash([]);
            ctx.fillStyle = '#f48024'; ctx.strokeStyle = '#fff'; ctx.lineWidth = Math.max(0.75, 2.5 * u);
            ctx.beginPath(); ctx.arc(kp.x, kp.y, 9 * u, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        }
        ctx.restore();
    }
    /** the knob's place in design pixels (frame side D); kept on the stage if the hat pokes far out */
    function knobPoint(D) {
        var L = selLayer();
        if (!L) return null;
        var m = layerMatrix(L, box(D)), r = localRect(hat(L.h));
        var p = toWorld(m, L.f ? r.x0 : r.x1, r.y0);
        var v = viewM(D), n = D * region().R, f = frameRect(n), pad = n * 0.04;
        var lo = (pad - f.x - v.tx) / v.z, hiX = (n - pad - f.x - v.tx) / v.z, hiY = (n - pad - f.y - v.ty) / v.z, loY = (pad - f.y - v.ty) / v.z;
        return { x: Math.max(lo, Math.min(hiX, p.x)), y: Math.max(loY, Math.min(hiY, p.y)) };
    }

    /** the stage: a workspace with the frame in it; guides, and a shade over whatever the saved picture leaves out */
    function drawScene(ctx, n) {
        ctx.save();
        ctx.clearRect(0, 0, n, n);
        var f = frameRect(n), a = exportArea();
        var ax = f.x + a.x * f.s, ay = f.y + a.y * f.s, as = a.s * f.s;
        ctx.fillStyle = checkerPattern(ctx, Math.max(6, Math.round(n / 40)));
        ctx.fillRect(0, 0, n, n);
        drawBackdrop(ctx, ax, ay, as);
        ctx.save();
        ctx.translate(f.x, f.y);
        drawWorld(ctx, f.s, true);
        ctx.restore();

        // shade what will not be saved
        ctx.fillStyle = 'rgba(24, 20, 34, .55)';
        ctx.beginPath();
        ctx.rect(0, 0, n, n); ctx.rect(ax, ay, as, as);
        ctx.fill('evenodd');
        var u = n / 400;
        // the saved square
        ctx.setLineDash([]);
        ctx.strokeStyle = '#fff'; ctx.lineWidth = Math.max(3, 4 * u);
        ctx.strokeRect(ax, ay, as, as);
        ctx.strokeStyle = '#f48024'; ctx.lineWidth = Math.max(1.5, 2 * u);
        ctx.strokeRect(ax, ay, as, as);
        // the circle many sites crop to
        ctx.setLineDash([6 * u, 6 * u]);
        ctx.lineWidth = Math.max(1, 1.5 * u);
        ctx.strokeStyle = 'rgba(255,255,255,.85)';
        ctx.beginPath(); ctx.arc(ax + as / 2, ay + as / 2, as / 2 - ctx.lineWidth, 0, Math.PI * 2); ctx.stroke();
        ctx.restore();
    }
    /** the saved picture, n pixels square */
    function drawExport(ctx, n) {
        var a = exportArea(), D = n / a.s;
        ctx.save();
        ctx.clearRect(0, 0, n, n);
        drawBackdrop(ctx, 0, 0, n);
        ctx.translate(-a.x * D, -a.y * D);
        drawWorld(ctx, D, false);
        ctx.restore();
    }

    var dpr = 1, cssSize = 300;
    /** the frame's side in the pointer's units, which are "design pixels" (before the view) */
    function dcss() { return frameRect(cssSize).s; }
    function sizeStage() {
        var rect = stage.getBoundingClientRect();
        cssSize = rect.width || 300;
        dpr = Math.min(3, window.devicePixelRatio || 1);
        var px = Math.round(cssSize * dpr);
        if (stage.width != px) { stage.width = px; stage.height = px; }
    }
    var previewTimer = 0;
    function render() {
        sizeStage();
        drawScene(sctx, stage.width);
        clearTimeout(previewTimer);
        previewTimer = setTimeout(renderPreviews, 60);
        syncFrameUI();
        scheduleHash();
    }
    function renderPreviews() {
        var d = Math.min(3, window.devicePixelRatio || 1), n = Math.round(48 * d);
        var big = document.createElement('canvas');
        big.width = big.height = n * 2;
        drawExport(big.getContext('2d'), n * 2);
        [['pv-circle', true], ['pv-square', false]].forEach(function (p) {
            var c = $(p[0]);
            c.width = c.height = n;
            var x = c.getContext('2d');
            x.clearRect(0, 0, n, n);
            x.save();
            x.beginPath();
            if (p[1]) x.arc(n / 2, n / 2, n / 2, 0, Math.PI * 2);
            else if (x.roundRect) x.roundRect(0, 0, n, n, n * 0.18);
            else x.rect(0, 0, n, n);
            x.clip();
            x.fillStyle = getComputedStyle(document.body).backgroundColor;
            x.fillRect(0, 0, n, n);
            x.imageSmoothingQuality = 'high';
            x.drawImage(big, 0, 0, n, n);
            x.restore();
        });
    }

    /** the words under the stage: what exactly will be saved, and whether anything is lost */
    function syncFrameUI() {
        var note = $('frame-note');
        if (!note) return;
        var c = viewedBox(), out = outsideFrame(c), a = exportArea(), msg, bad = false;
        if (!out) msg = 'The orange line is the picture you will save, and everything is inside it.';
        else if (a.grown) msg = 'A hat sticks out of the frame, so the saved picture grows to include all of it (the extra margin is ' + (state.bg == 'none' ? 'transparent' : state.bg == 'blur' ? 'your picture, carried on past its edges' : 'your background colour') + '). The orange line shows exactly what is saved.';
        else { msg = 'Part of the picture or a hat is outside the orange line and will be cut off when you save (the shaded part). Press "Fit in frame", or choose "Keep it all" under Wear it.'; bad = true; }
        if (note.textContent != msg) note.textContent = msg;
        note.className = 'small frame-note' + (bad ? ' bad' : '');
        $('btn-unfit').disabled = !isFitted() && !fitFilled;
    }
    /** shrink and centre the picture with its hats so all of it is inside the frame */
    function fitInFrame() {
        var c = contentBox(), w = c.x1 - c.x0, h = c.y1 - c.y0, pad = 0.03;
        if (!outsideFrame(viewedBox()) && !isFitted()) {
            // nothing to shrink, but the frame may still have empty edges around the picture (Overhang): fill them
            if (state.bg == 'none' && state.overhang) {
                fitFilled = true; applyMatched();
                say('Already fits: the empty edges are now filled to match your picture (see Background).', 'good');
                render();
            } else say('Everything is already inside the frame.');
            return;
        }
        var z = Math.min(1, (1 - 2 * pad) / Math.max(w, h));
        var cx = (c.x0 + c.x1) / 2, cy = (c.y0 + c.y1) / 2;
        state.view = { z: z, tx: -(cx - 0.5) * z, ty: -(cy - 0.5) * z };
        // the shrunk picture leaves empty edges: fill them with the picture itself, blurred
        if (state.bg == 'none' && z < 1) { fitFilled = true; applyMatched(); }
        say('Fitted inside the frame.' + (fitFilled ? ' The edges are filled to match (see Background).' : ''), 'good');
        render();
    }
    var fitFilled = false; // Fit in frame chose the background, so Undo fit takes it away again
    function applyMatched() {
        state.bg = matchedBackground();
        state.feather = true;
        buildSwatches();
    }
    function undoFit() {
        state.view = { z: 1, tx: 0, ty: 0 };
        if (fitFilled) { state.bg = 'none'; state.feather = false; buildSwatches(); }
        fitFilled = false;
        say('Back to full size.');
        render();
    }

    // ------------------------------------------------------------ layers
    /** where a hat would be in the frame (design units, frame side 1) at a placement */
    function placedBox(H, p) {
        var b = box(1), m = layerMatrix({ h: H.id, x: p.x, y: p.y, s: p.s, r: p.r, f: p.f }, b), r = HW.bounds(H);
        var x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
        [[r.x0, r.y0], [r.x1, r.y0], [r.x1, r.y1], [r.x0, r.y1]].forEach(function (c) {
            var q = toWorld(m, c[0], c[1]);
            x0 = Math.min(x0, q.x); y0 = Math.min(y0, q.y); x1 = Math.max(x1, q.x); y1 = Math.max(y1, q.y);
        });
        return { x0: x0, y0: y0, x1: x1, y1: y1 };
    }
    /** a hat that would stick out of the frame at its first spot is made smaller (down to 60%) so it sits on the head and stays in */
    function keepInside(H, p) {
        var floor = p.s * 0.6, pad = 0.02;
        for (var i = 0; i < 12 && p.s > floor; i++) {
            var c = placedBox(H, p);
            if (c.x0 >= pad && c.y0 >= pad && c.x1 <= 1 - pad && c.y1 <= 1 - pad) break;
            p.s = Math.max(floor, p.s * 0.93);
        }
        return p;
    }
    /** the first spot for a hat: its own kind of place (top of the head for hats), sized to fit the frame */
    function defaultPlacement(H) {
        var spot = KIND_SPOT[H.k] || KIND_SPOT.hat;
        if (H.k == 'hat' && state.head) spot = state.head;
        return keepInside(H, { x: spot.x, y: spot.y, s: spot.s, r: spot.r, f: false });
    }
    function rnd(a, b) { return a + Math.random() * (b - a); }
    /** the Christmas hats: still in the Wardrobe, but never handed out by Surprise me or worn by default */
    var CHRISTMAS = { 'santa-hat': 1, 'frosty': 1, 'st-lucia': 1, 'o-tannenbaum': 1, 'buche-de-noel': 1, 'festive-bobble-hat': 1 };
    /** a random hat you own, put on the head at a believable angle and size */
    function surprise() {
        if ((state.mode == 'stack' || !selLayer()) && isFull()) return;
        var worn = {};
        state.layers.forEach(function (L) { worn[L.h] = 1; });
        var plain = function (h) { return h.k == 'hat' && !isLocked(h) && !CHRISTMAS[h.id]; };
        var pool = HW.HATS.filter(function (h) { return plain(h) && !worn[h.id]; });
        if (!pool.length) pool = HW.HATS.filter(plain);
        var H = pool[Math.floor(Math.random() * pool.length)];
        undoSnap = { layers: JSON.parse(JSON.stringify(state.layers)), sel: state.sel };
        $('btn-undo').disabled = false;
        var base = defaultPlacement(H), spot = (state.head && H.k == 'hat') ? state.head : KIND_SPOT.hat;
        var p = {
            x: spot.x + rnd(-0.03, 0.03), y: spot.y + rnd(-0.012, 0.02),
            s: base.s * rnd(0.92, 1.12), r: spot.r + rnd(-9, 9), f: Math.random() < 0.2
        };
        keepInside(H, p);
        var L = selLayer();
        if (state.mode == 'swap' && L) { L.h = H.id; L.x = p.x; L.y = p.y; L.s = p.s; L.r = p.r; L.f = p.f; }
        else addLayer(H.id, p);
        markSeen(H);
        showInfo(H);
        say('Surprise: ' + H.n + '. Press Surprise me for another.');
        syncLayers(); render();
    }
    /** what the hats looked like just before the last Surprise me */
    var undoSnap = null;
    /** the hats Take all off removed, until another hat goes on */
    var takenOff = null;
    function undoSurprise() {
        if (!undoSnap) return;
        state.layers = undoSnap.layers;
        state.sel = undoSnap.sel;
        undoSnap = null;
        $('btn-undo').disabled = true;
        say('Back to how it was before Surprise me.');
        syncLayers(); render();
    }
    var MAX_HATS = 40; // the most one picture takes, and the most a shared link brings back
    /** true (and says so) when one more hat would be too many */
    function isFull() {
        if (state.layers.length < MAX_HATS) return false;
        say(MAX_HATS + ' hats is the most a picture takes. Take one off, or swap.', 'bad');
        return true;
    }
    function addLayer(id, place) {
        var H = hat(id);
        var p = place || defaultPlacement(H);
        state.layers.push({ h: id, x: p.x, y: p.y, s: p.s, r: p.r, f: !!p.f });
        state.sel = state.layers.length - 1;
    }
    /** where a new hat goes in a tower: on top of the highest one */
    function stackPlacement(H) {
        var top = null, topY = Infinity, b = box(1);
        state.layers.forEach(function (L) {
            var G = hat(L.h);
            if (!G || G.k != 'hat') return;
            var m = layerMatrix(L, b), r = localRect(G);
            var p = toWorld(m, (r.x0 + r.x1) / 2, r.y0 + 1);
            if (p.y < topY) { topY = p.y; top = { L: L, p: p }; }
        });
        if (!top || H.k != 'hat') return defaultPlacement(H);
        var y = (top.p.y - b.y) / b.h + 0.02, s = top.L.s * 0.8;
        // keep the tower inside the picture: shrink the new hat if it would poke out of the top
        var ceiling = -b.y / b.w + 0.02, above = (H.a[1] + 1) / H.a[2];
        if (above * s > y - ceiling) s = (y - ceiling) / above;
        if (s < 0.12) { // no room at the top: start at the head and let them arrange it
            var p = defaultPlacement(H);
            p.full = true;
            return p;
        }
        return {
            x: (top.p.x - b.x) / b.w, y: y, s: s,
            r: top.L.r * 0.5 + (state.layers.length % 2 ? 7 : -7), f: false
        };
    }

    function wear(id) {
        var H = hat(id);
        if (!H) return;
        if (isLocked(H)) {
            showInfo(H);
            say((H.secret ? 'That secret hat' : H.n) + ' is still locked, so it cannot go on yet.', 'bad'); // how to earn it is under the grid
            return;
        }
        markSeen(H);
        var L = selLayer();
        if ((state.mode == 'stack' || !L) && isFull()) { showInfo(H); return; }
        var full = false;
        if (state.mode == 'stack' || !L) {
            var place = state.mode == 'stack' && state.layers.length ? stackPlacement(H) : null;
            full = place && place.full;
            addLayer(id, place);
        } else {
            var old = hat(L.h);
            L.h = id;
            if (!old || old.k != H.k) {
                var p = defaultPlacement(H);
                L.x = p.x; L.y = p.y; L.s = p.s; L.r = p.r; L.f = false;
            }
        }
        showInfo(H);
        say(full ? 'No room on top, so ' + H.n + ' went on the head.'
            : (state.mode == 'stack' && state.layers.length > 1 ? 'Stacked: ' : 'Wearing: ') + H.n + '.');
        syncLayers();
        render();
    }

    function syncLayers() {
        var list = $('layer-list');
        list.textContent = '';
        if (!state.layers.length) {
            var e = document.createElement('p');
            e.className = 'layer-empty';
            e.textContent = 'No hats yet. Pick one below.';
            list.appendChild(e);
        }
        // top hat first, like a stack of layers
        for (var i = state.layers.length - 1; i >= 0; i--) {
            (function (i) {
                var L = state.layers[i], H = hat(L.h);
                if (!H) return;
                var b = document.createElement('button');
                b.type = 'button';
                b.className = 'layer-chip';
                b.setAttribute('aria-pressed', i == state.sel ? 'true' : 'false');
                b.setAttribute('aria-label', H.n + ', hat ' + (i + 1) + ' of ' + state.layers.length + (i == state.sel ? ', selected' : '. Select it to edit'));
                b.appendChild(thumb(H, 32));
                var s = document.createElement('span');
                s.textContent = H.n;
                b.appendChild(s);
                b.addEventListener('click', function () { state.sel = i; syncLayers(); render(); });
                list.appendChild(b);
            })(i);
        }
        var L = selLayer(), none = !L;
        ['btn-flip', 'btn-reset', 'btn-remove', 'rng-size', 'rng-tilt'].forEach(function (id) { $(id).disabled = none; });
        if (state.layers.length) takenOff = null;
        $('btn-clear').textContent = takenOff ? 'Put them back' : 'Take all off';
        $('btn-clear').disabled = !state.layers.length && !takenOff;
        $('btn-hatsvg').disabled = none || !!(L && hat(L.h) && hat(L.h).img);
        $('btn-up').disabled = none || state.sel >= state.layers.length - 1;
        $('btn-down').disabled = none || state.sel <= 0;
        syncSliders();
        markWorn();
    }
    function syncSliders() {
        var L = selLayer();
        $('rng-size').value = L ? Math.round(L.s * 100) : 60;
        $('rng-tilt').value = L ? Math.round(normDeg(L.r)) : 0;
        $('out-size').textContent = L ? Math.round(L.s * 100) + '%' : '';
        $('out-tilt').textContent = L ? Math.round(normDeg(L.r)) + '°' : '';
    }
    function normDeg(d) { d = ((d + 180) % 360 + 360) % 360 - 180; return d; }

    // ------------------------------------------------------------ thumbnails
    function thumb(H, css) {
        var c = document.createElement('canvas'), d = Math.min(3, window.devicePixelRatio || 1);
        var n = Math.round(css * d);
        c.width = c.height = n;
        var px = HW.pixels(H), x = c.getContext('2d');
        var sc = Math.min(n / px.width, n / px.height) * 0.96;
        x.imageSmoothingEnabled = !!(H.img || HW.style().smooth); // arcade and pixel stay crisp
        x.imageSmoothingQuality = 'high';
        var w = px.width * sc, h = px.height * sc;
        x.drawImage(px, (n - w) / 2, (n - h) / 2, w, h);
        if (isLocked(H)) { // a silhouette until it is earned
            x.globalCompositeOperation = 'source-in';
            x.fillStyle = '#7d8a96';
            x.fillRect(0, 0, n, n);
        }
        return c;
    }

    // ------------------------------------------------------------ picker
    function groups() { return HW.GROUPS.filter(function (g) { return HW.HATS.some(function (h) { return h.y == g.id; }); }); }
    function buildYears() {
        var wrap = $('years');
        wrap.textContent = '';
        groups().forEach(function (g) {
            var b = document.createElement('button');
            b.type = 'button';
            b.className = 'year';
            b.textContent = g.label;
            b.title = g.label + ': ' + g.theme;
            if (g.id == 'earned') {
                var pr = earnedProgress(), nw = newHats().length;
                b.textContent = 'Earned ' + pr.got + '/' + pr.total + (nw ? ' · ' + nw + ' new' : '');
                b.setAttribute('aria-label', 'Earned in the game: ' + pr.got + ' of ' + pr.total + ' earned' + (nw ? ', ' + nw + ' new' : ''));
            }
            b.dataset.group = g.id;
            b.style.setProperty('--yc', g.color);
            b.style.setProperty('--yi', g.ink);
            b.setAttribute('aria-pressed', g.id == state.group ? 'true' : 'false');
            b.addEventListener('click', function () { state.group = g.id; buildYears(); buildGrid(); });
            wrap.appendChild(b);
        });
    }
    function buildGrid() {
        var g = HW.GROUPS.filter(function (x) { return x.id == state.group; })[0] || HW.GROUPS[0];
        var head = $('group-head');
        head.textContent = '';
        head.style.setProperty('--gc', g.color);
        head.style.setProperty('--gi', g.ink);
        var t = document.createElement('strong'); t.textContent = g.label;
        var s = document.createElement('span');
        s.textContent = g.id == 'earned' ? earnedProgress().got + ' of ' + earnedProgress().total + ' earned. ' + g.theme : g.theme;
        head.appendChild(t); head.appendChild(s);

        // said once, here: the one group where this matters
        var note = $('group-note');
        note.hidden = g.id != 'earned';
        note.textContent = storageOk
            ? 'Earned hats are kept on this device only: this page reads the same browser storage the game writes to. Another browser, another device or cleared site data starts them locked again.'
            : 'This browser will not let the page read the game\'s saved progress, so every earned hat stays locked here.';

        var grid = $('hat-grid');
        grid.textContent = '';
        grid.classList.toggle('earned-grid', g.id == 'earned');
        var find = ($('hat-search').value || '').trim().toLowerCase();
        var shelf = HW.HATS.filter(function (h) { return find ? hatMatches(h, find) : h.y == g.id; });
        if (find) {
            grid.classList.remove('earned-grid');
            note.hidden = true;
            t.textContent = 'Search';
            s.textContent = shelf.length ? shelf.length + (shelf.length == 1 ? ' hat matches' : ' hats match') + ', from every year.' : 'No hat matches. Try a shorter word.';
        }
        // what you have earned goes first (the rest keeps its order, easiest first)
        if (!find && g.id == 'earned') shelf = shelf.filter(function (h) { return !isLocked(h); }).concat(shelf.filter(isLocked));
        shelf.forEach(function (H) {
            var locked = isLocked(H), isNew = !locked && H.need && !seen[H.need];
            var b = document.createElement('button');
            b.type = 'button';
            b.className = 'hat-btn' + (locked ? ' locked' : '') + (isNew ? ' fresh' : '');
            b.dataset.hat = H.id;
            b.title = hatTip(H, locked);
            if (locked) {
                b.setAttribute('aria-disabled', 'true');
                b.setAttribute('aria-label', 'Locked: ' + (H.secret ? 'secret hat' : H.n) + '. ' + lockLine(H));
            } else {
                b.setAttribute('aria-label', H.n + (H.need ? ', earned' + (isNew ? ', new' : '') : '') + ', ' + yearText(H) + '. ' + H.how);
            }
            if (isNew) {
                var nb = document.createElement('span'); nb.className = 'badge-new'; nb.textContent = 'New';
                b.appendChild(nb);
            }
            b.appendChild(thumb(H, 64));
            var n = document.createElement('span'); n.className = 'hn'; n.textContent = shownName(H);
            b.appendChild(n);
            if (H.need) {
                var hs = document.createElement('span'); hs.className = 'hs';
                hs.textContent = locked ? 'Locked. ' + lockLine(H) : '✓ Earned';
                b.appendChild(hs);
            }
            b.addEventListener('click', function () { wear(H.id); });
            b.addEventListener('focus', function () { showInfo(H); });
            b.addEventListener('mouseenter', function () { showInfo(H); });
            if (H.need) {
                var cell = document.createElement('div');
                cell.className = 'hat-cell';
                cell.appendChild(b);
                if (locked) cell.appendChild(playLink(H));
                grid.appendChild(cell);
            } else grid.appendChild(b);
        });
        markWorn();
    }
    /** every word typed is somewhere in the hat's name, year or story (a locked secret keeps its secret) */
    function hatMatches(H, find) {
        var locked = isLocked(H);
        var text = (locked && H.secret ? 'secret' : H.n + ' ' + (locked ? '' : H.how)) + ' ' + yearText(H) + (H.need ? ' earned game' + (locked ? ' locked' : '') : '');
        text = text.toLowerCase();
        return find.split(/\s+/).every(function (w) { return text.indexOf(w) >= 0; });
    }
    function hatTip(H, locked) {
        if (locked) return shownName(H) + ': earn it in Hat Dash. ' + lockLine(H);
        if (H.need) return H.n + ': you earned this one in Hat Dash. ' + H.how;
        if (/^\d{4}$/.test(H.y) || H.y == 'official') return H.n + ': free to wear. ' + yearText(H) + '. ' + H.how;
        return H.n + ': free to wear. ' + H.how;
    }
    function playLink(H) {
        var a = document.createElement('a');
        a.className = 'play-link';
        a.href = H.play || '../play/';
        a.textContent = 'Play to earn it';
        a.setAttribute('aria-label', 'Play Hat Dash to earn ' + (H.secret ? 'this secret hat' : H.n));
        return a;
    }
    function yearText(H) {
        if (H.y == 'hatdash') return 'Hat Dash';
        if (H.y == 'earned') return 'earned in Hat Dash';
        if (H.y == 'official') return 'official, ' + (H.year || '');
        return 'Winter Bash ' + H.y;
    }
    function showInfo(H) {
        var el = $('hat-info');
        el.textContent = '';
        var locked = isLocked(H);
        var b = document.createElement('strong'); b.textContent = shownName(H);
        el.appendChild(b);
        el.appendChild(document.createTextNode(' · ' + yearText(H) + '. ' + (locked ? 'Locked. ' + lockLine(H) : H.how) + ' '));
        if (locked) {
            var a = document.createElement('a'); a.href = H.play || '../play/'; a.textContent = 'Go and play';
            el.appendChild(a);
        }
        if (H.need && !locked && !seen[H.need]) markSeen(H);
    }

    // ---- earned hats: progress and the "new" marker
    function earnedList() { return HW.HATS.filter(function (h) { return h.need; }); }
    function earnedProgress() {
        var all = earnedList();
        return { got: all.filter(function (h) { return !isLocked(h); }).length, total: all.length };
    }
    function newHats() { return earnedList().filter(function (h) { return !isLocked(h) && !seen[h.need]; }); }
    function markSeen(H) {
        if (!H || !H.need || seen[H.need] || isLocked(H)) return;
        seen[H.need] = 1;
        writeSeen();
        var b = document.querySelector('.hat-btn[data-hat="' + H.id + '"]');
        if (b) {
            b.classList.remove('fresh');
            var nb = b.querySelector('.badge-new');
            if (nb) nb.remove();
            b.setAttribute('aria-label', (b.getAttribute('aria-label') || '').replace(', new,', ','));
        }
        buildYears();
    }
    function markWorn() {
        var worn = {};
        state.layers.forEach(function (L) { worn[L.h] = 1; });
        Array.prototype.forEach.call(document.querySelectorAll('.hat-btn'), function (b) {
            b.classList.toggle('worn', !!worn[b.dataset.hat]);
        });
    }

    // ------------------------------------------------------------ backgrounds
    function buildSwatches() {
        var wrap = $('bg-swatches');
        wrap.textContent = '';
        BG.forEach(function (o) {
            var b = document.createElement('button');
            b.type = 'button';
            b.className = 'swatch' + (o.id == 'none' || o.id == 'blur' ? ' ' + o.id : '');
            if (o.id != 'none' && o.id != 'blur') b.style.background = '#' + o.id;
            b.title = o.label;
            b.setAttribute('aria-label', o.label);
            b.setAttribute('aria-pressed', state.bg == o.id ? 'true' : 'false');
            b.addEventListener('click', function () { state.bg = o.id; state.feather = false; fitFilled = false; buildSwatches(); render(); });
            wrap.appendChild(b);
        });
        var custom = BG.every(function (o) { return o.id != state.bg; });
        var lab = document.createElement('label');
        lab.className = 'swatch swatch-pick';
        lab.title = 'Any colour';
        lab.setAttribute('aria-pressed', custom ? 'true' : 'false');
        if (custom) lab.style.background = '#' + state.bg;
        var span = document.createElement('span'); span.setAttribute('aria-hidden', 'true'); span.textContent = '🎨';
        var inp = document.createElement('input');
        inp.type = 'color';
        inp.setAttribute('aria-label', 'Pick any background colour');
        inp.value = custom ? '#' + state.bg : '#ffd34d';
        inp.addEventListener('input', function () { state.bg = inp.value.slice(1).toLowerCase(); state.feather = false; fitFilled = false; lab.style.background = inp.value; render(); });
        inp.addEventListener('change', function () { buildSwatches(); render(); });
        lab.appendChild(span); lab.appendChild(inp);
        wrap.appendChild(lab);
    }

    // ------------------------------------------------------------ pictures
    function loadImage(url, cors) {
        return new Promise(function (resolve, reject) {
            var img = new Image();
            if (cors) img.crossOrigin = 'anonymous';
            img.referrerPolicy = 'no-referrer';
            img.decoding = 'async';
            img.onload = function () { resolve(img); };
            img.onerror = function () { reject(new Error('load')); };
            img.src = url;
        });
    }
    function isTainted(img) {
        try {
            var c = document.createElement('canvas');
            c.width = c.height = 1;
            var x = c.getContext('2d');
            x.drawImage(img, 0, 0, 1, 1);
            c.toDataURL();
            return false;
        } catch (e) { return true; }
    }

    /** ask for a bigger picture where the host understands a size parameter */
    function upsize(url) {
        try {
            var u = new URL(url, location.href), host = u.hostname;
            if (/(^|\.)gravatar\.com$/.test(host)) u.searchParams.set('s', '512');
            else if (/(^|\.)(sstatic\.net|stack\.imgur\.com)$/.test(host)) { if (u.searchParams.has('s')) u.searchParams.set('s', '512'); }
            else if (/googleusercontent\.com$/.test(host)) {
                if (u.searchParams.has('sz')) u.searchParams.set('sz', '512');
                u.pathname = u.pathname.replace(/=s\d+(-[a-z]+)?$/, '=s512$1').replace(/\/s\d+(-[a-z]+)?\//, '/s512$1/');
            } else if (/(^|\.)facebook\.com$/.test(host)) { u.searchParams.set('width', '512'); u.searchParams.set('height', '512'); }
            return u.href;
        } catch (e) { return url; }
    }

    /**
     * Load a remote picture for editing. Tries CORS first (so it can be
     * exported); if the host does not allow that, shows it anyway, marked
     * as tainted, and explains what to do.
     */
    function loadRemote(urls) {
        var i = 0;
        function next() {
            if (i >= urls.length) return Promise.reject(new Error('cors-or-missing'));
            var u = urls[i++];
            return loadImage(u, true).catch(next);
        }
        return next().then(function (img) {
            return { img: img, tainted: isTainted(img) };
        }, function () {
            // not allowed cross-origin, or not there at all: which one?
            return loadImage(urls[urls.length - 1], false).then(function (img) {
                return { img: img, tainted: true, url: urls[urls.length - 1] };
            });
        });
    }

    function setPicture(img, src, opts) {
        opts = opts || {};
        state.img = img;
        state.imgSerial = (state.imgSerial || 0) + 1;
        state.src = src;
        state.tainted = !!opts.tainted;
        state.taintUrl = opts.url || null;
        var oldSpot = state.head || KIND_SPOT.hat, newSpot = opts.head || KIND_SPOT.hat;
        state.head = opts.head || null;
        state.crop = { z: 1, x: 0.5, y: 0.5 };
        syncPhotoSliders();
        // hats that were placed for the old picture's head move to the new one
        if (opts.reseat) {
            reseat(oldSpot, newSpot);
            undoSnap = null; $('btn-undo').disabled = true;
            takenOff = null;
            $('btn-clear').textContent = 'Take all off';
            $('btn-clear').disabled = !state.layers.length;
        }
        if (fitFilled) applyMatched();
        if (state.tainted) taintedNote(opts.url);
        else note('');
        syncSliders();
        render();
        // on a phone the stage is below the form: bring it into view after a fetch
        if (opts.reseat) {
            var r = stage.getBoundingClientRect();
            if (r.top > window.innerHeight * 0.6 || r.bottom < 0) {
                var still = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
                stage.scrollIntoView({ block: 'center', behavior: still ? 'auto' : 'smooth' });
            }
        }
    }
    /**
     * Move the hats worn on the old picture's head to the new one's. The outfit moves as one
     * piece around the head (a tower stays a tower, spacing included), and is then held to
     * a sensible size: no hat is bigger than the same hat put on fresh would be, and the
     * whole outfit is shrunk (to 60% at most) if it would stick out of the frame.
     */
    function reseat(oldSpot, newSpot) {
        var hats = state.layers.filter(function (L) { var H = hat(L.h); return H && H.k == 'hat'; });
        if (!hats.length) return;
        var k = newSpot.s / oldSpot.s;
        function place(g) { // each hat's place for an extra scale g on top of k
            return hats.map(function (L) {
                return {
                    L: L, x: newSpot.x + (L.x - oldSpot.x) * k * g, y: newSpot.y + (L.y - oldSpot.y) * k * g,
                    s: L.s * k * g, r: L.r + newSpot.r - oldSpot.r, f: L.f
                };
            });
        }
        // no hat ends up bigger than the same hat put on fresh (the whole outfit shrinks together)
        var g = hats.reduce(function (m, L) { return Math.min(m, defaultPlacement(hat(L.h)).s / (L.s * k)); }, 1);
        var floor = g * 0.6;
        for (var i = 0; i < 12 && g > floor; i++) {
            var out = place(g).some(function (p) {
                var c = placedBox(hat(p.L.h), p);
                return c.x0 < 0 || c.y0 < 0 || c.x1 > 1 || c.y1 > 1;
            });
            if (!out) break;
            g = Math.max(floor, g * 0.93);
        }
        place(g).forEach(function (p) { p.L.x = p.x; p.L.y = p.y; p.L.s = clampS(p.s); p.L.r = p.r; clampPos(p.L); });
    }
    function taintedNote(url) {
        url = url || state.taintUrl;
        var frag = document.createDocumentFragment();
        frag.appendChild(document.createTextNode('That picture\'s host does not let other pages re-save it, so you can try hats on but not export. Save the picture to your device'));
        if (url) {
            frag.appendChild(document.createTextNode(' ('));
            var a = document.createElement('a');
            a.href = url; a.target = '_blank'; a.rel = 'noopener noreferrer'; a.textContent = 'open it';
            frag.appendChild(a);
            frag.appendChild(document.createTextNode(')'));
        }
        frag.appendChild(document.createTextNode(', then choose it under "From your device".'));
        note(frag, 'bad');
    }

    // the unicorn, drawn smooth (unicorn.js)
    function unicornPicture() {
        return Promise.resolve(HatUnicorn.picture(768));
    }
    // where a hat sits on the unicorn: on top of its own top hat
    var UNICORN_HEAD = { x: 0.645, y: 0.215, s: 0.26, r: -8 };
    var DEFAULT_HAT = 'yer-a-wizard';
    var DEFAULT_LAYER = DEFAULT_HAT + ':0.645:0.215:0.26:-8:0';

    function useUnicorn(reseat) {
        return unicornPicture().then(function (c) {
            setPicture(c, { type: 'unicorn' }, { head: UNICORN_HEAD, reseat: reseat });
            say('The unicorn is ready for a fitting.');
        }, function () {
            say('Could not load the unicorn sprite. Try another picture.', 'bad');
        });
    }

    // ---- Stack Exchange
    function parseSO(input, siteInput) {
        input = (input || '').trim();
        var site = (siteInput || 'stackoverflow').trim().toLowerCase() || 'stackoverflow';
        var m = /^(?:https?:\/\/)?(?:www\.)?([a-z0-9.-]+\.[a-z]{2,})\/users\/(?:edit\/)?(-?\d+)/i.exec(input);
        if (m) {
            var host = m[1].toLowerCase();
            site = host == 'stackoverflow.com' ? 'stackoverflow' : host;
            return { site: site, id: m[2] };
        }
        // a link by handle: /users/jon-skeet or /@jon-skeet
        m = /^(?:https?:\/\/)?(?:www\.)?([a-z0-9.-]+\.[a-z]{2,})\/(?:users\/@?|@)([^\/?#\s]*[^\d\/?#\s-][^\/?#\s]*)/i.exec(input);
        if (m) return { site: m[1].toLowerCase() == 'stackoverflow.com' ? 'stackoverflow' : m[1].toLowerCase(), handle: m[2] };
        m = /^(\d{1,10})$/.exec(input);
        if (m) return { site: site.replace(/^https?:\/\//, '').replace(/\/.*$/, ''), id: m[1] };
        return null;
    }
    /** the API has no lookup by handle: search by name and take the one whose profile link ends with it */
    function fetchHandle(site, handle) {
        var want = decodeURIComponent(handle).toLowerCase();
        say('Looking for ' + want + ' on ' + site + '…');
        var url = 'https://api.stackexchange.com/2.3/users?pagesize=100&order=desc&sort=reputation&inname=' +
            encodeURIComponent(want.replace(/[-_.]+/g, ' ')) + '&site=' + encodeURIComponent(site);
        var no = 'Could not tell which user "' + want + '" is on ' + site + '. Paste the link with the number in it, or the number.';
        return fetch(url, { credentials: 'omit', referrerPolicy: 'no-referrer' }).then(function (r) { return r.json(); }).then(function (j) {
            if (j.backoff) backoffUntil = Date.now() + j.backoff * 1000;
            var slug = function (v) { return decodeEntities(String(v || '')).toLowerCase().replace(/\s+/g, '-'); };
            var items = j.items || [];
            var hits = items.filter(function (u) { return String(u.link || '').toLowerCase().replace(/\/+$/, '').split('/').pop() == want; });
            if (!hits.length) hits = items.filter(function (u) { return slug(u.display_name) == want; });
            if (!hits.length) { say(no, 'bad'); return false; }
            // several accounts can share a name: the list is sorted by reputation, so take the first and say so
            return fetchSO(site, String(hits[0].user_id), false).then(function (ok) {
                if (ok && hits.length > 1) say(hits.length + ' accounts are called "' + want + '". This is the one with the most reputation (user ' + hits[0].user_id + '); if it is not you, use your number.');
                return ok;
            });
        }).catch(function () { say(no, 'bad'); return false; });
    }
    /** the whole list of sites, asked for once, when the visitor first goes to the Site box */
    var sitesAsked = false;
    function loadSites() {
        if (sitesAsked) return;
        sitesAsked = true;
        fetch('https://api.stackexchange.com/2.3/sites?pagesize=500', { credentials: 'omit', referrerPolicy: 'no-referrer' })
            .then(function (r) { return r.json(); }).then(function (j) {
                if (!j.items || !j.items.length) return;
                var list = $('so-sites');
                list.textContent = '';
                j.items.forEach(function (it) {
                    var o = document.createElement('option');
                    o.value = it.api_site_parameter;
                    o.textContent = decodeEntities(it.name);
                    list.appendChild(o);
                });
            }, function () { sitesAsked = false; });
    }
    function decodeEntities(s) {
        var t = document.createElement('textarea');
        t.innerHTML = s;
        return t.value;
    }
    function fetchSO(site, id, keep) {
        if (Date.now() < backoffUntil) {
            say('The Stack Exchange API asked us to wait ' + Math.ceil((backoffUntil - Date.now()) / 1000) + ' more seconds.', 'bad');
            return Promise.resolve(false);
        }
        say('Asking Stack Exchange for user ' + id + ' on ' + site + '…');
        var url = 'https://api.stackexchange.com/2.3/users/' + encodeURIComponent(id) + '?site=' + encodeURIComponent(site);
        return fetch(url, { credentials: 'omit', referrerPolicy: 'no-referrer' }).then(function (r) {
            return r.json().catch(function () { return { error_id: r.status, error_message: 'unreadable reply' }; });
        }).then(function (j) {
            if (j.backoff) backoffUntil = Date.now() + j.backoff * 1000;
            if (j.error_id) {
                var msg = j.error_name == 'throttle_violation' || j.error_id == 502
                    ? 'The Stack Exchange API is out of breath (too many requests from here today). Try again later, or use a picture from your device.'
                    : j.error_name == 'no_method' || /site/i.test(j.error_message || '')
                        ? 'The API does not know a site called "' + site + '". Try stackoverflow, superuser or a full address like math.stackexchange.com.'
                        : 'The Stack Exchange API said: ' + decodeEntities(j.error_message || 'error ' + j.error_id) + '.';
                say(msg, 'bad');
                return false;
            }
            var u = j.items && j.items[0];
            if (!u) { say('No user ' + id + ' on ' + site + '. Check the number, or the site.', 'bad'); return false; }
            if (!u.profile_image) { say(decodeEntities(u.display_name) + ' has no profile picture we can reach.', 'bad'); return false; }
            var name = decodeEntities(u.display_name || 'user ' + id);
            say('Found ' + name + '. Fetching the picture…');
            var big = upsize(u.profile_image);
            var urls = big != u.profile_image ? [big, u.profile_image] : [u.profile_image];
            return loadRemote(urls).then(function (res) {
                setPicture(res.img, { type: 'so', site: site, id: id, name: name }, { tainted: res.tainted, url: res.url || u.profile_image, reseat: !keep });
                say(res.tainted ? 'Here is ' + name + '. Hats fit, but this picture cannot be saved from here (see below).' : 'Hello, ' + name + '. Pick a hat.', res.tainted ? 'bad' : 'good');
                return true;
            }, function () {
                say('Found ' + name + ', but the picture would not load.', 'bad');
                return false;
            });
        }, function () {
            say('Could not reach the Stack Exchange API. Are you offline? A picture from your device always works.', 'bad');
            return false;
        });
    }

    // ---- Gravatar
    function sha256hex(text) {
        if (!(window.crypto && crypto.subtle)) return Promise.reject(new Error('no-subtle'));
        return crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)).then(function (buf) {
            return Array.prototype.map.call(new Uint8Array(buf), function (b) { return (b < 16 ? '0' : '') + b.toString(16); }).join('');
        });
    }
    function fetchGravatar(raw) {
        raw = (raw || '').trim();
        var p;
        if (/^[0-9a-f]{32}$|^[0-9a-f]{64}$/i.test(raw)) p = Promise.resolve(raw.toLowerCase());
        else if (/^[^@\s]+@[^@\s]+$/.test(raw)) p = sha256hex(raw.toLowerCase());
        else { say('That is neither an email address nor a Gravatar hash.', 'bad'); return; }
        p.then(function (hash) {
            say('Asking Gravatar…');
            var url = 'https://gravatar.com/avatar/' + hash + '?s=512&d=404';
            return loadRemote([url]).then(function (res) {
                setPicture(res.img, { type: 'gravatar' }, { tainted: res.tainted, url: url, reseat: true });
                say('Got your Gravatar. Pick a hat.', 'good');
            }, function () {
                say('Gravatar has no picture for that ' + (raw.indexOf('@') > 0 ? 'address' : 'hash') + '.', 'bad');
            });
        }, function () {
            say('This browser cannot hash here (it needs a secure page). Paste your Gravatar hash instead, or use a file.', 'bad');
        });
    }

    // ---- local files
    function useFile(file) {
        if (!file) return;
        if (!/^image\//.test(file.type || 'image/')) { say('That is not a picture.', 'bad'); return; }
        var url = URL.createObjectURL(file);
        loadImage(url, false).then(function (img) {
            setPicture(img, { type: 'file' }, { reseat: true });
            say('Got it. It stays on this device.', 'good');
        }, function () {
            say('This browser cannot open that picture' + (/heic|heif/i.test(file.type + file.name) ? ' (HEIC: try a JPEG or PNG)' : '') + '.', 'bad');
        });
    }

    // ------------------------------------------------------------ pointer input
    var pointers = {};   // id -> {x, y}
    var gesture = null;

    function pt(e) {
        var r = stage.getBoundingClientRect();
        // stage pixels -> design pixels (the frame's own units, before Fit in frame)
        var f = frameRect(r.width), m = viewM(f.s);
        return { x: (e.clientX - r.left - f.x - m.tx) / m.z, y: (e.clientY - r.top - f.y - m.ty) / m.z };
    }
    function hitTest(p) {
        var b = box(dcss());
        for (var i = state.layers.length - 1; i >= 0; i--) {
            var L = state.layers[i], H = hat(L.h);
            if (!H) continue;
            var m = layerMatrix(L, b), l = toLocal(m, p.x, p.y);
            var gx = Math.floor(l.x + H.a[0] + 1), gy = Math.floor(l.y + H.a[1] + 1);
            if (gx < 0 || gy < 0 || gx >= H.w + 2 || gy >= H.h + 2) continue;
            if (opaqueNear(H, gx, gy, Math.max(1, Math.round(6 / (m.k * state.view.z))))) return i;
        }
        return -1;
    }
    function opaqueNear(H, gx, gy, rad) {
        if (!H._alpha) {
            try {
                var px = HW.pixels(H), c = document.createElement('canvas');
                c.width = H.w + 2; c.height = H.h + 2; // the hit map is at the hat's own grid, whatever the image's resolution
                var x = c.getContext('2d');
                x.drawImage(px, 0, 0, c.width, c.height);
                H._alpha = x.getImageData(0, 0, c.width, c.height);
            } catch (e) { return true; }
        }
        var A = H._alpha;
        for (var y = gy - rad; y <= gy + rad; y++) for (var x2 = gx - rad; x2 <= gx + rad; x2++) {
            if (x2 < 0 || y < 0 || x2 >= A.width || y >= A.height) continue;
            if (A.data[(y * A.width + x2) * 4 + 3] > 40) return true;
        }
        return false;
    }
    function snapshot(L) { return { x: L.x, y: L.y, s: L.s, r: L.r }; }
    function startGesture() {
        var ids = Object.keys(pointers), L = selLayer();
        if (!L) { gesture = null; return; }
        var b = box(dcss());
        if (ids.length >= 2) {
            var a = pointers[ids[0]], c = pointers[ids[1]];
            gesture = { type: 'pinch', ids: [ids[0], ids[1]], d0: Math.hypot(c.x - a.x, c.y - a.y) || 1,
                a0: Math.atan2(c.y - a.y, c.x - a.x), mx: (a.x + c.x) / 2, my: (a.y + c.y) / 2, L0: snapshot(L), b: b };
        } else if (ids.length == 1) {
            var p = pointers[ids[0]];
            gesture = { type: gesture && gesture.type == 'knob' && gesture.id == ids[0] ? 'knob' : 'drag', id: ids[0], x0: p.x, y0: p.y, L0: snapshot(L), b: b };
            if (gesture.type == 'knob') knobStart(gesture, p);
        } else gesture = null;
    }
    function knobStart(g, p) {
        var L = selLayer(), m = layerMatrix(L, g.b);
        g.d0 = Math.hypot(p.x - m.ox, p.y - m.oy) || 1;
        g.a0 = Math.atan2(p.y - m.oy, p.x - m.ox);
        g.ox = m.ox; g.oy = m.oy;
    }

    stage.addEventListener('pointerdown', function (e) {
        if (e.button && e.button !== 0) return;
        var p = pt(e);
        try { stage.setPointerCapture(e.pointerId); } catch (err) { }
        var first = !Object.keys(pointers).length;
        pointers[e.pointerId] = p;
        if (first) {
            regionLock = null; regionLock = region();
            var kp = knobPoint(dcss());
            if (kp && Math.hypot(p.x - kp.x, p.y - kp.y) <= 22 / state.view.z) {
                gesture = { type: 'knob', id: String(e.pointerId) };
            } else {
                var hit = hitTest(p);
                if (hit >= 0 && hit != state.sel) { state.sel = hit; syncLayers(); }
                gesture = null;
            }
        }
        startGesture();
        stage.classList.add('dragging');
        e.preventDefault();
        render();
    });
    stage.addEventListener('pointermove', function (e) {
        if (!pointers[e.pointerId]) return;
        pointers[e.pointerId] = pt(e);
        var L = selLayer(), g = gesture;
        if (!L || !g) return;
        if (g.type == 'drag') {
            var p = pointers[g.id];
            L.x = g.L0.x + (p.x - g.x0) / g.b.w;
            L.y = g.L0.y + (p.y - g.y0) / g.b.h;
        } else if (g.type == 'knob') {
            var q = pointers[g.id];
            var d = Math.hypot(q.x - g.ox, q.y - g.oy), a = Math.atan2(q.y - g.oy, q.x - g.ox);
            L.s = clampS(g.L0.s * d / g.d0);
            L.r = g.L0.r + (a - g.a0) / DEG;
        } else if (g.type == 'pinch') {
            var A = pointers[g.ids[0]], C = pointers[g.ids[1]];
            if (!A || !C) return;
            var dist = Math.hypot(C.x - A.x, C.y - A.y), ang = Math.atan2(C.y - A.y, C.x - A.x);
            L.s = clampS(g.L0.s * dist / g.d0);
            L.r = g.L0.r + (ang - g.a0) / DEG;
            L.x = g.L0.x + ((A.x + C.x) / 2 - g.mx) / g.b.w;
            L.y = g.L0.y + ((A.y + C.y) / 2 - g.my) / g.b.h;
        }
        clampPos(L);
        syncSliders();
        render();
    });
    function endPointer(e) {
        if (!pointers[e.pointerId]) return;
        delete pointers[e.pointerId];
        if (gesture && gesture.type == 'knob') gesture = null;
        startGesture();
        if (!Object.keys(pointers).length) { stage.classList.remove('dragging'); regionLock = null; }
        render();
    }
    stage.addEventListener('pointerup', endPointer);
    stage.addEventListener('pointercancel', endPointer);
    stage.addEventListener('lostpointercapture', endPointer);
    // trackpad pinch arrives as ctrl+wheel
    stage.addEventListener('wheel', function (e) {
        var L = selLayer();
        if (!L || !e.ctrlKey) return;
        e.preventDefault();
        L.s = clampS(L.s * Math.exp(-e.deltaY / 200));
        syncSliders(); render();
    }, { passive: false });

    function clampS(s) { return Math.max(0.1, Math.min(2.5, s)); }
    function clampPos(L) { L.x = Math.max(-0.4, Math.min(1.4, L.x)); L.y = Math.max(-0.6, Math.min(1.4, L.y)); }

    // ------------------------------------------------------------ keyboard
    stage.addEventListener('keydown', function (e) {
        var L = selLayer();
        if (!L) return;
        var big = e.shiftKey, step = big ? 0.05 : 0.01, used = true;
        switch (e.key) {
            case 'ArrowLeft': L.x -= step; break;
            case 'ArrowRight': L.x += step; break;
            case 'ArrowUp': L.y -= step; break;
            case 'ArrowDown': L.y += step; break;
            case '+': case '=': L.s = clampS(L.s * (big ? 1.2 : 1.05)); break;
            case '-': case '_': L.s = clampS(L.s / (big ? 1.2 : 1.05)); break;
            case '[': case '{': L.r -= big ? 10 : 2; break;
            case ']': case '}': L.r += big ? 10 : 2; break;
            case 'f': case 'F': L.f = !L.f; break;
            case 'Delete': case 'Backspace': removeSel(); return e.preventDefault();
            default: used = false;
        }
        if (!used) return;
        e.preventDefault();
        clampPos(L);
        syncSliders();
        render();
    });

    // ------------------------------------------------------------ buttons
    function removeSel() {
        if (state.sel < 0) return;
        var H = hat(state.layers[state.sel].h);
        state.layers.splice(state.sel, 1);
        state.sel = state.layers.length - 1;
        say(H ? 'Took off ' + H.n + '.' : '');
        syncLayers(); render();
    }
    $('btn-remove').addEventListener('click', removeSel);
    function takeAllOff() {
        if (!state.layers.length) { putBack(); return; }
        takenOff = { layers: state.layers, sel: state.sel };
        state.layers = [];
        state.sel = -1;
        undoSnap = null; $('btn-undo').disabled = true;
        say('All hats are off. Press Put them back to undo.');
        syncLayers(); render();
    }
    function putBack() {
        if (!takenOff) return;
        state.layers = takenOff.layers;
        state.sel = takenOff.sel;
        takenOff = null;
        pruneLocked(); // saved progress may have been cleared since
        say('Your hats are back on.');
        syncLayers(); render();
    }
    $('btn-clear').addEventListener('click', takeAllOff);
    $('btn-flip').addEventListener('click', function () { var L = selLayer(); if (L) { L.f = !L.f; render(); } });
    $('btn-reset').addEventListener('click', function () {
        var L = selLayer();
        if (!L) return;
        var p = defaultPlacement(hat(L.h));
        L.x = p.x; L.y = p.y; L.s = p.s; L.r = p.r; L.f = false;
        syncSliders(); render();
    });
    function move(dir) {
        var i = state.sel, j = i + dir;
        if (i < 0 || j < 0 || j >= state.layers.length) return;
        var t = state.layers[i]; state.layers[i] = state.layers[j]; state.layers[j] = t;
        state.sel = j;
        syncLayers(); render();
    }
    $('btn-up').addEventListener('click', function () { move(1); });
    $('btn-down').addEventListener('click', function () { move(-1); });
    function syncPhotoSliders() {
        var box = $('photo-sliders');
        if (!box) return;
        box.hidden = !state.img || state.src.type == 'unicorn';
        $('rng-zoom').value = Math.round(state.crop.z * 100);
        $('rng-panx').value = Math.round(state.crop.x * 100);
        $('rng-pany').value = Math.round(state.crop.y * 100);
        $('out-zoom').textContent = Math.round(state.crop.z * 100) + '%';
    }
    [['rng-zoom', 'z', 100], ['rng-panx', 'x', 100], ['rng-pany', 'y', 100]].forEach(function (d) {
        $(d[0]).addEventListener('input', function () { state.crop[d[1]] = +this.value / d[2]; syncPhotoSliders(); render(); });
    });
    $('rng-size').addEventListener('input', function () { var L = selLayer(); if (L) { L.s = clampS(this.value / 100); syncSliders(); render(); } });
    $('rng-tilt').addEventListener('input', function () { var L = selLayer(); if (L) { L.r = +this.value; syncSliders(); render(); } });
    Array.prototype.forEach.call(document.querySelectorAll('input[name="pickmode"]'), function (r) {
        r.addEventListener('change', function () { if (r.checked) state.mode = r.value; });
    });
    $('btn-fit').addEventListener('click', fitInFrame);
    $('btn-unfit').addEventListener('click', undoFit);
    $('btn-surprise').addEventListener('click', surprise);
    $('hat-search').addEventListener('input', buildGrid);
    $('years').addEventListener('click', function () { if ($('hat-search').value) { $('hat-search').value = ''; buildGrid(); } });
    $('btn-undo').addEventListener('click', undoSurprise);
    document.addEventListener('keydown', function (e) {
        if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || (e.key || '').toLowerCase() != 'z' || !(undoSnap || takenOff)) return;
        var t = e.target, tag = t && t.tagName;
        if (tag == 'INPUT' || tag == 'TEXTAREA' || tag == 'SELECT' || (t && t.isContentEditable)) return;
        e.preventDefault();
        if (takenOff) putBack(); else undoSurprise();
    });
    $('exp-fit').addEventListener('change', function () { state.exportMode = this.value == 'cut' ? 'cut' : 'whole'; render(); });
    $('opt-overhang').addEventListener('change', function () { state.overhang = this.checked; render(); });
    $('opt-circle').addEventListener('change', function () { state.circle = this.checked; render(); });

    // source tabs
    function showTab(name) {
        Array.prototype.forEach.call(document.querySelectorAll('.tab'), function (t) {
            t.setAttribute('aria-pressed', t.dataset.src == name ? 'true' : 'false');
        });
        Array.prototype.forEach.call(document.querySelectorAll('.src-panel'), function (p) {
            p.hidden = p.dataset.panel != name;
        });
    }
    Array.prototype.forEach.call(document.querySelectorAll('.tab'), function (t) {
        t.addEventListener('click', function () { showTab(t.dataset.src); });
    });
    $('form-so').addEventListener('submit', function (e) {
        e.preventDefault();
        var q = parseSO($('so-user').value, $('so-site').value);
        if (!q) { say('Type a user number, like 22656, or paste a profile link.', 'bad'); $('so-user').focus(); return; }
        $('so-site').value = q.site;
        // the profile a shared link named: its hat positions were set on that picture, so they stay put
        var keep = !!(linkedSO && linkedSO.site == q.site && String(linkedSO.id) == String(q.id));
        linkedSO = null;
        if (q.handle) fetchHandle(q.site, q.handle);
        else fetchSO(q.site, q.id, keep);
    });
    // a combobox: the box empties on the way in, so the whole list shows and typing narrows it
    var siteBefore = 'stackoverflow';
    $('so-site').addEventListener('focus', function () { loadSites(); if (this.value) siteBefore = this.value; this.value = ''; });
    $('so-site').addEventListener('blur', function () { if (!this.value.trim()) this.value = siteBefore; });
    $('so-user').addEventListener('input', function () {
        var q = /\/users\/|\/@/.test(this.value) && parseSO(this.value, $('so-site').value);
        if (q) $('so-site').value = q.site;
    });
    $('form-gravatar').addEventListener('submit', function (e) { e.preventDefault(); fetchGravatar($('gr-id').value); });
    $('file').addEventListener('change', function () { useFile(this.files && this.files[0]); this.value = ''; });
    $('use-unicorn').addEventListener('click', function () { useUnicorn(true); });

    // drag a file anywhere onto the page; paste from the clipboard
    var dragDepth = 0;
    document.addEventListener('dragenter', function (e) {
        if (e.dataTransfer && Array.prototype.indexOf.call(e.dataTransfer.types || [], 'Files') >= 0) { dragDepth++; document.body.classList.add('dragging'); $('drop').classList.add('over'); }
    });
    document.addEventListener('dragleave', function () { if (--dragDepth <= 0) { dragDepth = 0; document.body.classList.remove('dragging'); $('drop').classList.remove('over'); } });
    document.addEventListener('dragover', function (e) { if (dragDepth) e.preventDefault(); });
    document.addEventListener('drop', function (e) {
        dragDepth = 0; document.body.classList.remove('dragging'); $('drop').classList.remove('over');
        var f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
        if (f) { e.preventDefault(); showTab('file'); useFile(f); }
    });
    document.addEventListener('paste', function (e) {
        var items = (e.clipboardData && e.clipboardData.items) || [];
        for (var i = 0; i < items.length; i++) {
            if (items[i].kind == 'file' && /^image\//.test(items[i].type)) {
                e.preventDefault(); showTab('file'); useFile(items[i].getAsFile()); return;
            }
        }
    });

    // ------------------------------------------------------------ export
    function exportBlob() {
        return new Promise(function (resolve, reject) {
            if (state.tainted) { reject(new Error('tainted')); return; }
            // belt and braces: a locked hat never reaches a saved picture
            if (state.layers.some(function (L) { return isLocked(hat(L.h)); })) { reject(new Error('locked hat')); return; }
            var n = +$('exp-size').value || 512;
            var c = document.createElement('canvas');
            c.width = c.height = n;
            drawExport(c.getContext('2d'), n);
            try {
                c.toBlob(function (b) { if (b) resolve(b); else reject(new Error('blob')); }, 'image/png');
            } catch (e) { state.tainted = true; reject(e); }
        });
    }
    function exportFailed(e) {
        if (state.tainted) taintedNote();
        else note('Could not make the picture (' + (e && e.message || 'unknown') + ').', 'bad');
    }
    // ------------------------------------------------------------ SVG
    function svgText(t) { return String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
    /** the whole picture of the source (not just the square that shows) as a PNG data URL; throws if the host's picture is tainted */
    function pictureData() {
        var img = state.img, iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
        var k = Math.min(1, 2048 / Math.max(iw, ih)), c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(iw * k)); c.height = Math.max(1, Math.round(ih * k));
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        return { url: c.toDataURL('image/png'), w: iw, h: ih };
    }
    /** the same picture as the PNG export, with the hats as vector shapes and the photo as one embedded raster image */
    function compositionSVG(n) {
        var a = exportArea(), D = n / a.s, m = viewM(D), b = box(D), pic = pictureData();
        var defs = [], used = {}, hats = [], idx = 0, f = D, r;
        state.layers.forEach(function (L) {
            var H = hat(L.h);
            if (!H || H.img) return; // official art is a raster image: not part of the vector output
            if (!used[H.id]) {
                var pre = 'h' + (idx++) + '-', sv = HW.svgHat(H, pre);
                used[H.id] = pre + 'hat';
                defs.push(sv.defs + '<g id="' + used[H.id] + '"><g transform="translate(' + (-H.a[0]) + ' ' + (-H.a[1]) + ')">' + sv.body + '</g></g>');
            }
            var lm = layerMatrix(L, b);
            hats.push('<use href="#' + used[H.id] + '" transform="translate(' + r2(lm.ox) + ' ' + r2(lm.oy) + ') rotate(' + r2(L.r) + ') scale(' + r2(lm.f * lm.k) + ' ' + r2(lm.k) + ')"/>');
        });
        function r2(v) { return String(Math.round(v * 1000) / 1000); }
        // the square of the source that shows, like drawPicture
        var c = state.crop, side = Math.min(pic.w, pic.h) / c.z, sx = (pic.w - side) * c.x, sy = (pic.h - side) * c.y;
        f = b.w / side;
        var clip = state.circle
            ? '<circle cx="' + r2(b.x + b.w / 2) + '" cy="' + r2(b.y + b.h / 2) + '" r="' + r2(b.w / 2) + '"/>'
            : '<rect x="' + r2(b.x) + '" y="' + r2(b.y) + '" width="' + r2(b.w) + '" height="' + r2(b.h) + '"/>';
        var out = '<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + n + ' ' + n + '" width="' + n + '" height="' + n + '" role="img">\n' +
            '<title>My Hat Dash avatar</title>\n<desc>Hats from the Hat Dash Wardrobe as vector shapes over an embedded picture. The picture itself is a raster image.</desc>\n' +
            '<defs><clipPath id="pic">' + clip + '</clipPath>' + defs.join('') + '</defs>\n';
        if (state.bg == 'blur') out += '<image width="' + n + '" height="' + n + '" preserveAspectRatio="none" href="' + extendedPicture(Math.min(1024, n)).toDataURL() + '"/>\n';
        else if (state.bg != 'none') out += '<rect width="' + n + '" height="' + n + '" fill="#' + state.bg + '"/>\n';
        var soft = feathering() ? '<image x="' + r2(b.x) + '" y="' + r2(b.y) + '" width="' + r2(b.w) + '" height="' + r2(b.h) + '" href="' + featheredPicture(1024).toDataURL() + '"/>' : '';
        out += '<g transform="translate(' + r2(-a.x * D) + ' ' + r2(-a.y * D) + ')"><g transform="translate(' + r2(m.tx) + ' ' + r2(m.ty) + ') scale(' + r2(m.z) + ')">\n' +
            '<g clip-path="url(#pic)">' + (soft || '<image href="' + pic.url + '" x="' + r2(b.x - sx * f) + '" y="' + r2(b.y - sy * f) + '" width="' + r2(pic.w * f) + '" height="' + r2(pic.h * f) + '"' +
            (state.img.pixelated ? ' style="image-rendering:pixelated"' : '') + '/>') + '</g>\n' +
            '<g' + (state.overhang ? '' : ' clip-path="url(#pic)"') + '>' + hats.join('\n') + '</g>\n</g></g>\n</svg>\n';
        return out;
    }
    function saveSVG(text, name, what) {
        var blob = new Blob([text], { type: 'image/svg+xml' });
        if (lastUrl) URL.revokeObjectURL(lastUrl);
        lastUrl = URL.createObjectURL(blob);
        var a = document.createElement('a');
        a.href = lastUrl; a.download = name;
        document.body.appendChild(a); a.click(); a.remove();
        var frag = document.createDocumentFragment();
        frag.appendChild(document.createTextNode('Saved ' + name + ' (' + Math.round(blob.size / 1024) + ' KB). ' + what + ' Nothing downloaded? '));
        var link = document.createElement('a');
        link.href = lastUrl; link.download = name; link.textContent = 'Use this link';
        frag.appendChild(link);
        frag.appendChild(document.createTextNode('.'));
        var img = document.createElement('img');
        img.src = lastUrl; img.alt = 'The saved SVG'; img.id = 'export-img';
        frag.appendChild(img);
        note(frag);
    }
    var lastUrl = null;
    $('btn-svg').addEventListener('click', function () {
        if (state.tainted) { taintedNote(); return; }
        if (state.layers.some(function (L) { return isLocked(hat(L.h)); })) { note('A hat that is still locked cannot be saved.', 'bad'); return; }
        var text;
        try { text = compositionSVG(+$('exp-size').value || 512); } catch (e) { exportFailed(e); return; }
        saveSVG(text, 'hat-dash-avatar.svg', 'The hats are vector shapes; the picture is a raster image inside the file.');
    });
    $('btn-hatsvg').addEventListener('click', function () {
        var L = selLayer(), H = L && hat(L.h);
        if (!H || isLocked(H)) { note('Select a hat you are wearing first.', 'bad'); return; }
        if (H.img) { note('Official artwork is a picture, not a drawing, so it has no SVG.', 'bad'); return; }
        saveSVG(HW.svgStandalone(H), H.id + '.svg', 'Just this hat, as vector shapes.');
    });

    // ------------------------------------------------------------ hat style
    var STYLE_KEY = 'hatdash.wardrobe-style';
    function readStyle() {
        try { var v = localStorage.getItem(STYLE_KEY); return HW.STYLES[v] ? v : null; } catch (e) { return null; }
    }
    function applyStyle(name, quiet, keep) {
        if (!HW.STYLES[name]) name = 'smooth';
        state.style = name;
        HW.setStyle(name);
        if (!keep) { try { localStorage.setItem(STYLE_KEY, name); } catch (e) { } }
        Array.prototype.forEach.call(document.querySelectorAll('input[name="hatstyle"]'), function (r) { r.checked = r.value == name; });
        if (!quiet) { buildGrid(); syncLayers(); render(); }
    }
    Array.prototype.forEach.call(document.querySelectorAll('input[name="hatstyle"]'), function (r) {
        r.addEventListener('change', function () { if (r.checked) applyStyle(r.value); });
    });
    $('btn-quicksave').addEventListener('click', function () { $('btn-save').click(); });
    $('btn-save').addEventListener('click', function () {
        exportBlob().then(function (blob) {
            if (lastUrl) URL.revokeObjectURL(lastUrl);
            lastUrl = URL.createObjectURL(blob);
            var a = document.createElement('a');
            a.href = lastUrl; a.download = 'hat-dash-avatar.png';
            document.body.appendChild(a); a.click(); a.remove();
            var frag = document.createDocumentFragment();
            frag.appendChild(document.createTextNode('Saved hat-dash-avatar.png (' + Math.round(blob.size / 1024) + ' KB). Nothing downloaded? '));
            var link = document.createElement('a');
            link.href = lastUrl; link.download = 'hat-dash-avatar.png'; link.textContent = 'Use this link';
            frag.appendChild(link);
            frag.appendChild(document.createTextNode('.'));
            var img = document.createElement('img');
            img.src = lastUrl; img.alt = 'The saved picture'; img.id = 'export-img';
            frag.appendChild(img);
            note(frag);
        }, exportFailed);
    });
    var canShareFiles = false;
    try {
        canShareFiles = !!(navigator.canShare && navigator.share &&
            navigator.canShare({ files: [new File([new Blob(['x'], { type: 'image/png' })], 'x.png', { type: 'image/png' })] }));
    } catch (e) { }
    $('btn-share').hidden = !canShareFiles;
    $('btn-share').addEventListener('click', function () {
        exportBlob().then(function (blob) {
            var file = new File([blob], 'hat-dash-avatar.png', { type: 'image/png' });
            return navigator.share({ files: [file], title: 'My Hat Dash avatar' }).then(function () { note('Shared.'); });
        }).catch(function (e) { if (!e || e.name != 'AbortError') exportFailed(e); });
    });
    var canCopy = !!(window.ClipboardItem && navigator.clipboard && navigator.clipboard.write);
    $('btn-copy').hidden = !canCopy;
    $('btn-copy').addEventListener('click', function () {
        if (state.tainted) { taintedNote(); return; }
        // Safari wants the promise inside the ClipboardItem, made during the click
        var item = new ClipboardItem({ 'image/png': exportBlob() });
        navigator.clipboard.write([item]).then(function () { note('Copied. Paste it wherever pictures go.'); }, function (e) {
            if (state.tainted) taintedNote(); else note('This browser would not copy the picture. Save it instead.', 'bad');
        });
    });
    $('btn-link').addEventListener('click', function () {
        writeHash();
        var url = location.href, privateSrc = state.src.type == 'gravatar' || state.src.type == 'file';
        var msg = privateSrc ? 'Link copied. It carries the hats only, not your picture: whoever opens it sees the unicorn until they bring their own.' : 'Link copied. It reopens this outfit.';
        (navigator.clipboard && navigator.clipboard.writeText ? navigator.clipboard.writeText(url) : Promise.reject())
            .then(function () { note(msg); }, function () { note('Copy this link: ' + url); });
    });

    // ------------------------------------------------------------ the URL hash
    // #src=so:SITE:ID&h=id:x:y:s:r:f_id:...&o=1&c=0&bg=none
    // Only a Stack Exchange source goes in: a Gravatar email, its hash or a
    // local file never do.
    var hashTimer = 0, applyingHash = false;
    var linkedSO = null; // {site, id} from a shared link, waiting for the Fetch button
    function scheduleHash() {
        if (applyingHash) return;
        clearTimeout(hashTimer);
        hashTimer = setTimeout(writeHash, 300);
    }
    function r3(v) { return String(Math.round(v * 1000) / 1000); }
    function writeHash() {
        var parts = [];
        if (state.src.type == 'so') parts.push('src=so:' + state.src.site + ':' + state.src.id);
        if (state.layers.length) parts.push('h=' + state.layers.map(function (L) {
            return [L.h, r3(L.x), r3(L.y), r3(L.s), Math.round(L.r), L.f ? 1 : 0].join(':');
        }).join('_'));
        parts.push('o=' + (state.overhang ? 1 : 0), 'c=' + (state.circle ? 1 : 0), 'bg=' + state.bg);
        if (state.feather) parts.push('fe=1');
        if (isFitted()) parts.push('v=' + [r3(state.view.z), r3(state.view.tx), r3(state.view.ty)].join(':'));
        if (state.exportMode == 'cut') parts.push('x=cut');
        if (state.style != 'smooth') parts.push('s=' + state.style);
        var h = '#' + parts.join('&');
        if (location.hash != h) {
            try { history.replaceState(null, '', h); } catch (e) { }
        }
    }
    function readHash() {
        var out = {};
        (location.hash || '').replace(/^#/, '').split('&').forEach(function (kv) {
            var i = kv.indexOf('=');
            if (i > 0) out[kv.slice(0, i)] = decodeURIComponent(kv.slice(i + 1));
        });
        return out;
    }
    function applyHash(q) {
        var layers = [];
        (q.h || '').split('_').forEach(function (s) {
            var f = s.split(':');
            if (!hat(f[0]) || f.length < 5) return;
            var n = f.slice(1).map(Number);
            if (n.slice(0, 4).some(function (v) { return !isFinite(v); })) return;
            layers.push({ h: f[0], x: n[0], y: n[1], s: clampS(n[2]), r: n[3], f: n[4] == 1 });
        });
        if (q.h !== undefined) { state.layers = layers.slice(0, MAX_HATS); state.sel = state.layers.length - 1; }
        if (q.o !== undefined) state.overhang = q.o != '0';
        if (q.c !== undefined) state.circle = q.c == '1';
        if (q.x !== undefined) state.exportMode = q.x == 'cut' ? 'cut' : 'whole';
        var vv = /^(-?[\d.]+):(-?[\d.]+):(-?[\d.]+)$/.exec(q.v || '');
        if (vv && +vv[1] >= 0.2 && +vv[1] <= 1) state.view = { z: +vv[1], tx: +vv[2], ty: +vv[3] };
        if (q.bg && /^(none|blur|[0-9a-f]{6})$/.test(q.bg)) state.bg = q.bg;
        state.feather = q.fe == '1';
        $('opt-overhang').checked = state.overhang;
        $('opt-circle').checked = state.circle;
        $('exp-fit').value = state.exportMode;
        var m = /^so:([a-z0-9.-]+):(-?\d+)$/i.exec(q.src || '');
        return m ? { site: m[1], id: m[2] } : null;
    }

    // ------------------------------------------------------------ earned hats
    // The game (play/js/hatdash.js: HatDash.store) keeps JSON under 'hatdash.<key>'. Hats it
    // gives out are in 'hats' ({id: time}); the secret-doors mod keeps a copy of its own in
    // 'secret-doors'.hats. Anything missing, blocked or corrupt just means "nothing earned".
    function readKey(k) {
        try {
            var raw = localStorage.getItem('hatdash.' + k);
            return raw == null ? null : JSON.parse(raw);
        } catch (e) {
            if (e && e.name == 'SyntaxError') return null; // corrupt: treat as empty
            storageOk = false;                              // blocked (private mode, policy...)
            return null;
        }
    }
    function plain(v) { return v && typeof v == 'object' && !Array.isArray(v) ? v : null; }
    function readEarned() {
        storageOk = true;
        var map = {}, hats = plain(readKey('hats')), doors = plain(readKey('secret-doors'));
        if (hats) Object.keys(hats).forEach(function (k) { if (hats[k]) map[k] = 1; });
        var dh = doors && plain(doors.hats);
        if (dh) Object.keys(dh).forEach(function (k) { if (dh[k]) map[k] = 1; });
        return map;
    }
    // the wardrobe's own note of which earned hats the player has already looked at
    function readSeen() {
        var m = plain(readKey('wardrobe-seen')), out = {};
        if (m) Object.keys(m).forEach(function (k) { if (m[k]) out[k] = 1; });
        return out;
    }
    function writeSeen() {
        try { localStorage.setItem('hatdash.wardrobe-seen', JSON.stringify(seen)); } catch (e) { }
    }
    function sameSet(a, b) {
        var ka = Object.keys(a), kb = Object.keys(b);
        return ka.length == kb.length && ka.every(function (k) { return b[k]; });
    }
    /** hats that are locked cannot be worn: drop them (from a shared link, or after storage was cleared) */
    function pruneLocked() {
        var gone = [];
        state.layers = state.layers.filter(function (L) {
            var H = hat(L.h);
            if (H && isLocked(H)) { gone.push(H.secret ? 'a secret hat' : H.n); return false; }
            return true;
        });
        if (gone.length) {
            state.sel = Math.min(state.sel, state.layers.length - 1);
            return gone;
        }
        return null;
    }
    /** the player came back from the game (or another tab): pick up what was earned meanwhile */
    function refreshEarned() {
        var before = earned, now = readEarned();
        if (sameSet(before, now)) return;
        earned = now;
        var fresh = earnedList().filter(function (h) { return !before[h.need] && earned[h.need]; });
        var gone = pruneLocked();
        buildYears(); buildGrid(); syncLayers(); render();
        if (fresh.length) {
            say('New hat' + (fresh.length > 1 ? 's' : '') + ' earned: ' + fresh.map(function (h) { return h.n; }).join(', ') + '. Find ' + (fresh.length > 1 ? 'them' : 'it') + ' under "Earned in the game".', 'good');
        } else if (gone) {
            say('Took off ' + gone.join(', ') + ': no longer earned on this device.', 'bad');
        }
    }
    document.addEventListener('visibilitychange', function () { if (!document.hidden) refreshEarned(); });
    window.addEventListener('focus', refreshEarned);
    window.addEventListener('pageshow', function (e) { if (e.persisted) refreshEarned(); });
    window.addEventListener('storage', function (e) { if (!e.key || e.key.indexOf('hatdash.') === 0) refreshEarned(); });

    // ------------------------------------------------------------ official art (optional)
    function loadOfficial() {
        if (location.protocol == 'file:') return;
        fetch('official/index.json', { cache: 'no-cache' }).then(function (r) {
            return r.ok ? r.json() : null;
        }).then(function (list) {
            if (!Array.isArray(list) || !list.length) return;
            var ok = list.filter(function (o) {
                return o && typeof o.id == 'string' && typeof o.src == 'string' && /^[a-z0-9-]+$/.test(o.id) && !HW.byId['official-' + o.id];
            });
            return Promise.all(ok.map(function (o) {
                return loadImage('official/' + o.src.replace(/^\/+/, ''), false).then(function (img) {
                    var an = o.anchor || {};
                    var w = img.naturalWidth, h = img.naturalHeight;
                    var H = {
                        id: 'official-' + o.id, n: String(o.name || o.id), y: 'official', year: o.year,
                        how: String(o.how || ''), k: an.kind || 'hat', img: img,
                        w: w - 2, h: h - 2,
                        a: [(isFinite(an.x) ? an.x : w / 2) - 1, (isFinite(an.y) ? an.y : h * 0.92) - 1, isFinite(an.w) ? an.w : w * 0.7]
                    };
                    HW.HATS.push(H); HW.byId[H.id] = H;
                }, function () { });
            })).then(function () {
                if (!HW.HATS.some(function (h) { return h.y == 'official'; })) return;
                if (!HW.GROUPS.some(function (g) { return g.id == 'official'; })) {
                    HW.GROUPS.push({ id: 'official', label: 'Official', color: '#f48024', ink: '#fff', theme: 'Original Winter Bash artwork, shown with Stack Exchange\'s permission.' });
                }
                buildYears();
                // a shared link may have been waiting for these
                var q = readHash();
                if (q.h && /official-/.test(q.h)) { applyingHash = true; applyHash(q); applyingHash = false; syncLayers(); render(); }
            });
        }).catch(function () { });
    }

    // ------------------------------------------------------------ start
    function init() {
        var q0 = readHash();
        // the style: a shared link's, else the one remembered here (a link's style is not remembered)
        if (HW.STYLES[q0.s]) applyStyle(q0.s, true, true); else applyStyle(readStyle() || 'smooth', true, true);
        earned = readEarned();
        seen = readSeen();
        // something earned since the last visit: open on it
        var fresh = newHats();
        if (fresh.length) state.group = 'earned';
        buildYears();
        buildGrid();
        buildSwatches();
        $('hat-info').textContent = fresh.length
            ? 'New: ' + fresh.map(function (h) { return h.n; }).join(', ') + '. You earned ' + (fresh.length > 1 ? 'these' : 'it') + ' in Hat Dash. Try ' + (fresh.length > 1 ? 'them' : 'it') + ' on.'
            : 'Tap a hat to try it on. Each one says which year it is from and how people earned it.';
        var q = readHash();
        applyingHash = true;
        var so = applyHash(q);
        applyingHash = false;
        var fromLink = q.h !== undefined;
        // a link from the game: #wear=<hat id> puts that hat on the unicorn, well placed
        var wearId = !fromLink && q.wear && hat(q.wear) ? q.wear : null;
        if (!fromLink) {
            var WH = hat(wearId || DEFAULT_HAT);
            addLayer(WH.id, WH.k == 'hat' ? keepInside(WH, { x: UNICORN_HEAD.x, y: UNICORN_HEAD.y, s: UNICORN_HEAD.s, r: UNICORN_HEAD.r, f: false }) : null);
        }
        var dropped = pruneLocked();
        syncLayers();
        buildSwatches();
        render();
        if (typeof ResizeObserver == 'function') new ResizeObserver(function () { render(); }).observe(stage);
        else window.addEventListener('resize', render);
        if (window.matchMedia) {
            var mq = window.matchMedia('(prefers-color-scheme: dark)');
            if (mq.addEventListener) mq.addEventListener('change', function () { checker = null; render(); });
        }
        if (so) {
            $('so-user').value = so.id; $('so-site').value = so.site;
            showTab('so');
            // the shared hat positions were set on this person's picture, so they stay put
            unicornPicture().then(function (c) {
                if (!state.img) { state.img = c; state.imgSerial = (state.imgSerial || 0) + 1; state.head = UNICORN_HEAD; render(); }
            });
            // Privacy: opening a link must not contact another site by itself.
            // The fields are filled in; the picture comes when the visitor asks.
            linkedSO = so;
            say('This link names user ' + so.id + ' on ' + so.site + '. Press "Fetch picture" to load their picture ' +
                'from Stack Exchange; nothing is fetched until you do.' +
                (dropped ? ' Left off, because you have not earned them on this device yet: ' + dropped.join(', ') + '.' : ''));
        } else {
            useUnicorn(false).then(function () {
                if (wearId && !dropped) wearLinkArrived(hat(wearId));
                else if (dropped) say('The link had ' + dropped.join(', ') + ', which you have not earned on this device yet, so ' + (dropped.length > 1 ? 'they are' : 'it is') + ' left off.', 'bad');
                else if (fromLink && q.h != DEFAULT_LAYER) say('Hats picked up from the link. Bring your own picture to try them on.');
            });
        }
        loadOfficial();
    }
    /** the player followed "Wear it" from the game: say so, offer Save at once, and show the picture */
    function wearLinkArrived(H) {
        markSeen(H);
        showInfo(H);
        say(H.n + ' is on the unicorn. Save it, or pick your picture in step 1.', 'good');
        $('btn-quicksave').hidden = false;
        var r = stage.getBoundingClientRect();
        if (r.top < 0 || r.bottom > window.innerHeight) {
            var still = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
            stage.scrollIntoView({ block: 'start', behavior: still ? 'auto' : 'smooth' });
        }
    }
    init();
})();
