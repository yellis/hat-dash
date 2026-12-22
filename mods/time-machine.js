/*
 * Hat Dash mod: time-machine ("Through the years").
 *
 * A run is a trip through every Winter Bash. You start in December 2011 on
 * Arqade, and every ERA_POINTS points the scenery moves on a year:
 * 2012's blue sky and snow hills, 2014's night village, 2016's snow globe,
 * 2017's papercut town, the 2018/2019 knitted sweater, 2020's coral hats
 * (the year of Hat Dash), the 2021 frozen pool, the 2022 Hat Cafe, and
 * finally September 2023, when it was retired. Then it starts over.
 *
 * Every look is redrawn by hand from what the archived event sites showed
 * (see docs/WINTER-BASH-YEARS.md for sources). No images are copied.
 * Where the look could not be recovered (2011), the era stays neutral and
 * says so.
 *
 * How:
 *   - 'draw' fires after the game has drawn its frame. We compose the
 *     scenery (cached sky + a scrolling decor strip + particles) into a
 *     work canvas and paint it with globalCompositeOperation
 *     'destination-over', so it goes *behind* the unicorn, hats and score.
 *   - Obstacle.prototype.draw is wrapped: hat stacks are rendered once into a
 *     small offscreen canvas (at the canvas's device resolution), recoloured
 *     pixel by pixel for the era (its colours, snow or frost on every brim,
 *     knitted yarn), outlined in the era's ink, cached, and drawn at the same
 *     place and size. Collision boxes are untouched.
 *   - 'repaint' (a standing picture drawn again after a size change) paints
 *     the same scenery without advancing anything.
 *   - A panel under the game shows the year, its look and a few of its hats.
 *
 * Cosmetic: uses Math.random and tick counts only, never game.rng(), and
 * does nothing at all when headless.
 */
(function (root) {
    'use strict';

    // Points per year: the one number that sets the pace. Era N first appears
    // at N * ERA_POINTS points when starting from 2011; the picker's lock hints
    // ("reach 750 points") are derived from it.
    var ERA_POINTS = 150;
    var TOUR_TICKS = 360;      // tour mode: one year per 6 s of play (60 ticks/s)
    var FADE_TICKS = 50;       // cross-fade length
    var CAPTION_TICKS = 210;   // caption stays ~3.5 s
    var W = 600, H = 150;
    var GROUND = 140;          // y of the ground the unicorn stands on
    var DOC_URL = '../years/';

    // ------------------------------------------------- the readability rules
    // A player must see, in a quarter of a second, where the unicorn is, what
    // will hurt, and what is only decoration. The rules are enforced here, in
    // code, so that an era cannot break them by picking the wrong colour
    // (they are written out for era authors in mods/README.md):
    //
    //   1. ACTORS (the unicorn, hat stacks, pennants) all get the same
    //      one-pixel outline in the era's INK: near-black in a light era,
    //      white in a dark one. Nothing else on screen is outlined.
    //   2. SCENERY is painted through a toning context (toned()), which keeps
    //      every colour on the far side of the ink: never darker than
    //      LIGHT_MIN in a light era, never lighter than DARK_MAX in a dark
    //      one (so ink is always at least about 4:1 against whatever is
    //      behind an actor), hazed towards the era's haze colour and capped
    //      in saturation. Scenery cannot be the loudest thing on screen.
    //   3. THE LANE: everything from LANE_TOP down is a plain band in the
    //      era's lane colours, painted last. Scenery is clipped above it, and
    //      the scrolling strip is drawn smaller (MID_SCALE) with its ground
    //      on the horizon, so nothing decorative stands on the running
    //      line at the size of a hat stack.
    var LANE_TOP = 120;        // y where the running lane begins (the unicorn's feet are at GROUND)
    var MID_SCALE = 0.72;      // the scrolling strip is drawn this much smaller...
    var MID_BASE = 138;        // ...with this y of its own art placed on the horizon
    var MID_W = W * MID_SCALE; // so it repeats every MID_W
    var INK_DARK = [28, 21, 48], INK_LIGHT = [255, 255, 255];
    var LIGHT_MIN = 0.20;      // relative luminance floor for scenery in a light era
    var LIGHT_MAX = 0.62;      // and its ceiling: white (the unicorn's body, snow on a hat) stays the lightest thing
    var DARK_MAX = 0.14;       // and the ceiling in a dark era (white ink is then >= 5.5:1)
    var HAZE = 0.3;            // how far scenery is pulled to the haze colour (era.haze.amount overrides)
    var CHROMA_MAX = 120;      // max - min of a scenery colour's channels (0..255)

    var LIN = [];
    for (var li = 0; li < 256; li++) { var lv = li / 255; LIN[li] = lv <= 0.03928 ? lv / 12.92 : Math.pow((lv + 0.055) / 1.055, 2.4); }
    /** WCAG relative luminance of [r, g, b] (0..255). */
    function lum(c) { return 0.2126 * LIN[c[0] & 255] + 0.7152 * LIN[c[1] & 255] + 0.0722 * LIN[c[2] & 255]; }
    /** WCAG contrast ratio of two [r, g, b] colours. */
    function contrast(a, b) { var x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); }
    function mix(a, b, t) { return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]; }
    function rgbOf(c) { return [Math.round(c[0]), Math.round(c[1]), Math.round(c[2])]; }

    /** '#rgb', '#rrggbb', 'rgb()' or 'rgba()' to [r, g, b, a]; null for anything else. */
    function parseColor(s) {
        if (typeof s != 'string') return null;
        var m;
        if (s.charAt(0) == '#') {
            if (s.length == 4) return [parseInt(s[1] + s[1], 16), parseInt(s[2] + s[2], 16), parseInt(s[3] + s[3], 16), 1];
            if (s.length == 7) { var n = parseInt(s.slice(1), 16); return [n >> 16 & 255, n >> 8 & 255, n & 255, 1]; }
            return null;
        }
        m = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*(?:,\s*([\d.]+)\s*)?\)$/.exec(s);
        return m ? [+m[1], +m[2], +m[3], m[4] == null ? 1 : +m[4]] : null;
    }
    function cssColor(c, a) {
        c = rgbOf(c);
        return a == null || a >= 1 ? 'rgb(' + c[0] + ',' + c[1] + ',' + c[2] + ')' : 'rgba(' + c[0] + ',' + c[1] + ',' + c[2] + ',' + a + ')';
    }

    /** The era's ink, haze colour and limits, worked out once. */
    function rules(era) {
        if (era._rules) return era._rules;
        var dark = !!era.dark, hz = era.haze || {};
        var haze = parseColor(hz.color) || (dark ? [14, 30, 52, 1] : [226, 236, 244, 1]);
        haze = haze.slice(0, 3);
        // the haze colour itself has to be inside the band it pulls things into
        haze = band(haze, dark, dark ? [0, 0, 0] : [255, 255, 255]);
        var r = era._rules = {
            dark: dark, ink: dark ? INK_LIGHT : INK_DARK, haze: haze,
            amount: hz.amount == null ? HAZE : hz.amount, cache: {},
            // a year may raise the ceiling (2020: the plain look is white, and
            // the outlined unicorn reads on it), never lower the floor
            lightMax: dark ? LIGHT_MAX : Math.max(LIGHT_MAX, Math.min(0.85, era.lightMax || 0))
        };
        var lane = era.lane || (dark ? ['#16263a', '#0f1b2b', '#5f7d99'] : ['#b9cddd', '#a5bdd0', '#ffffff']);
        // the lane obeys rule 2 as well (its edge line may be anything: it is one pixel)
        r.lane = [cssColor(band(parseColor(lane[0]), dark, haze)), cssColor(band(parseColor(lane[1]), dark, haze)), lane[2] || lane[0]];
        return r;
    }

    /** Pull colour c towards `to` until it is inside the era's luminance band. */
    function band(c, dark, to) {
        c = [c[0], c[1], c[2]];
        var ok = function (x) { var l = lum(rgbOf(x)); return dark ? l <= DARK_MAX : l >= LIGHT_MIN; };
        if (ok(c)) return c;
        if (!ok(to)) to = dark ? [0, 0, 0] : [255, 255, 255];
        var lo = 0, hi = 1;
        for (var i = 0; i < 7; i++) { var t = (lo + hi) / 2; if (ok(mix(c, to, t))) hi = t; else lo = t; }
        return mix(c, to, hi);
    }

    /** Rule 2 for one colour string: haze, cap the saturation, keep it in the band. */
    function tone(str, era) {
        var r = rules(era), hit = r.cache[str];
        if (hit) return hit;
        var p = parseColor(str);
        if (!p) return str;
        var c = mix(p, r.haze, r.amount);
        var mx = Math.max(c[0], c[1], c[2]), mn = Math.min(c[0], c[1], c[2]);
        if (mx - mn > CHROMA_MAX) {
            var g = (c[0] + c[1] + c[2]) / 3;
            c = mix([g, g, g], c, CHROMA_MAX / (mx - mn));
        }
        c = compress(c, r.dark, r.lightMax);
        return (r.cache[str] = cssColor(c, p[3]));
    }

    /**
     * The luminance band of rule 2, without flattening the picture: tones
     * that are already on the right side stay as they are, the rest are
     * squeezed into what is left of the band (so white snow is still lighter
     * than grey rock in a night scene, only both are dim). Hue is kept.
     */
    var KNEE_DARK = 0.05, KNEE_LIGHT = 0.3, KNEE_HIGH = 0.45;
    function unlin(v) { v = v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055; return Math.max(0, Math.min(255, v * 255)); }
    function compress(c, dark, max) {
        max = max || LIGHT_MAX;
        c = rgbOf(c);
        var l = lum(c), want;
        if (dark) {
            if (l <= KNEE_DARK) return c;
            want = KNEE_DARK + (l - KNEE_DARK) * (DARK_MAX - KNEE_DARK) / (1 - KNEE_DARK);
            var k = want / l;
            return [unlin(LIN[c[0]] * k), unlin(LIN[c[1]] * k), unlin(LIN[c[2]] * k)];
        }
        if (l > KNEE_HIGH) {
            // and no paler than LIGHT_MAX: the white unicorn keeps its body
            // lighter than any snow behind it
            want = KNEE_HIGH + (l - KNEE_HIGH) * (max - KNEE_HIGH) / (1 - KNEE_HIGH);
            var kk = want / l;
            return [unlin(LIN[c[0]] * kk), unlin(LIN[c[1]] * kk), unlin(LIN[c[2]] * kk)];
        }
        if (l >= KNEE_LIGHT) return c;
        want = LIGHT_MIN + l * (KNEE_LIGHT - LIGHT_MIN) / KNEE_LIGHT;
        var t = (want - l) / (1 - l);
        return [unlin(LIN[c[0]] + (1 - LIN[c[0]]) * t), unlin(LIN[c[1]] + (1 - LIN[c[1]]) * t), unlin(LIN[c[2]] + (1 - LIN[c[2]]) * t)];
    }

    /** The rules as numbers, for every era: what HatDash.timeMachine.audit() returns. */
    function audit() {
        var out = [];
        for (var i = 0; i < ERAS.length; i++) {
            var era = ERAS[i], r = rules(era), problems = [];
            var lane0 = parseColor(r.lane[0]), lane1 = parseColor(r.lane[1]);
            var inkLane = Math.min(contrast(r.ink, lane0), contrast(r.ink, lane1));
            var inkHaze = contrast(r.ink, rgbOf(r.haze));
            if (inkLane < 4) problems.push('ink on the lane is only ' + inkLane.toFixed(1) + ':1');
            if (inkHaze < 4) problems.push('ink on the haze is only ' + inkHaze.toFixed(1) + ':1');
            // the worst any scenery colour can do is the edge of the band
            var edge = r.dark ? (1.05) / (DARK_MAX + 0.05) : (LIGHT_MIN + 0.05) / (lum(INK_DARK) + 0.05);
            var hats = (era.dress && era.dress.hatColors) || [];
            for (var j = 0; j < hats.length; j++) {
                var hc = parseColor(hats[j]);
                // a hat colour may sit near the scenery's tone only if the ink does the work;
                // one that matches the lane AND the ink is invisible
                if (contrast(hc, lane0) < 1.25 && contrast(hc, r.ink) < 1.25) problems.push('hat colour ' + hats[j] + ' matches the lane and the ink');
            }
            // and in a light era, a white body against the palest scenery allowed
            var body = r.dark ? null : +((1.05) / (r.lightMax + 0.05)).toFixed(2);
            out.push({ year: era.year, dark: r.dark, inkOnLane: +inkLane.toFixed(2), inkOnHaze: +inkHaze.toFixed(2), inkOnAnyScenery: +edge.toFixed(2), whiteOnAnyScenery: body, problems: problems });
        }
        return out;
    }

    /**
     * A 2D context for scenery: the same calls, but every colour set on it
     * goes through tone(). Era painters only ever get one of these, which is
     * how rule 2 is enforced rather than hoped for.
     */
    function toned(c, era) {
        var t = {}, pass = ['fillRect', 'beginPath', 'moveTo', 'lineTo', 'arc', 'rect', 'closePath', 'fill', 'stroke',
            'fillText', 'save', 'restore', 'scale', 'translate', 'quadraticCurveTo', 'bezierCurveTo', 'ellipse', 'clip', 'measureText'];
        pass.forEach(function (name) { t[name] = function () { return c[name].apply(c, arguments); }; });
        // (a gradient made here is a wrapper: it is unwrapped when used as a style)
        ['fillStyle', 'strokeStyle'].forEach(function (prop) {
            Object.defineProperty(t, prop, {
                get: function () { return c[prop]; },
                set: function (v) { c[prop] = v && v._g ? v._g : typeof v == 'string' ? tone(v, era) : v; }
            });
        });
        ['lineWidth', 'font', 'globalAlpha', 'textAlign', 'lineCap', 'lineJoin'].forEach(function (prop) {
            Object.defineProperty(t, prop, { get: function () { return c[prop]; }, set: function (v) { c[prop] = v; } });
        });
        function grad(g) {
            return { addColorStop: function (o, col) { g.addColorStop(o, tone(col, era)); }, _g: g };
        }
        t.createLinearGradient = function () { return grad(c.createLinearGradient.apply(c, arguments)); };
        t.createRadialGradient = function () { return grad(c.createRadialGradient.apply(c, arguments)); };
        return t;
    }

    /**
     * Rule 1: a one-pixel (logical) outline in the ink around everything
     * opaque in img. s = device pixels per logical pixel.
     */
    function outline(img, w, h, s, ink) {
        var d = img.data, n = w * h, i, x, y, r = Math.max(1, Math.round(s));
        var solid = new Uint8Array(n), near = new Uint8Array(n);
        for (i = 0; i < n; i++) solid[i] = d[i * 4 + 3] > 100 ? 1 : 0;
        // dilate by r: a horizontal pass, then a vertical one
        for (y = 0; y < h; y++) {
            for (x = 0; x < w; x++) {
                if (!solid[y * w + x]) continue;
                for (i = Math.max(0, x - r); i <= Math.min(w - 1, x + r); i++) near[y * w + i] = 1;
            }
        }
        var out = new Uint8Array(n);
        for (x = 0; x < w; x++) {
            for (y = 0; y < h; y++) {
                if (!near[y * w + x]) continue;
                for (i = Math.max(0, y - r); i <= Math.min(h - 1, y + r); i++) out[i * w + x] = 1;
            }
        }
        for (i = 0; i < n; i++) {
            if (out[i] && !solid[i]) {
                d[i * 4] = ink[0]; d[i * 4 + 1] = ink[1]; d[i * 4 + 2] = ink[2]; d[i * 4 + 3] = 255;
            }
        }
        return img;
    }

    // ------------------------------------------------------------ drawing kit
    function rect(c, x, y, w, h, col) { c.fillStyle = col; c.fillRect(x, y, w, h); }

    function vgrad(c, y0, y1, stops) {
        var g = c.createLinearGradient(0, y0, 0, y1);
        for (var i = 0; i < stops.length; i++) g.addColorStop(i / (stops.length - 1), stops[i]);
        return g;
    }

    function sky(c, stops, ground) {
        c.fillStyle = vgrad(c, 0, GROUND, stops);
        c.fillRect(0, 0, W, GROUND);
        if (ground) rect(c, 0, GROUND - 2, W, H - GROUND + 2, ground);
    }

    function hillY(base, amp, k1, k2, phase, x) {
        var t = x / W * Math.PI * 2;
        return base - amp * (0.6 * Math.sin(k1 * t + phase) + 0.4 * Math.sin(k2 * t + phase * 2));
    }

    /** Rolling hills that tile seamlessly every 600px (whole sine cycles). */
    function hills(c, col, base, amp, k1, k2, phase) {
        c.fillStyle = col;
        c.beginPath();
        c.moveTo(0, H);
        for (var x = 0; x <= W; x += 4) c.lineTo(x, hillY(base, amp, k1, k2, phase, x));
        c.lineTo(W, H);
        c.closePath();
        c.fill();
    }

    /** A pixel pine: stacked rectangles. */
    function pine(c, x, base, h, col, snow) {
        var tiers = Math.max(3, Math.round(h / 5));
        for (var i = 0; i < tiers; i++) {
            var w = Math.round((tiers - i) * h / tiers * 0.7) + 1;
            var y = base - 3 - (i + 1) * (h - 3) / tiers;
            rect(c, Math.round(x - w / 2), Math.round(y), w, Math.ceil((h - 3) / tiers) + 1, col);
            if (snow) rect(c, Math.round(x - w / 2), Math.round(y), Math.max(1, w - 2), 1, snow);
        }
        rect(c, x - 1, base - 3, 2, 3, '#5a3b26');
    }

    function house(c, x, base, w, h, wall, roof, snow, win) {
        rect(c, x, base - h, w, h, wall);
        var rh = Math.round(w / 2);
        for (var i = 0; i < rh; i++) {
            rect(c, x - 1 + i, base - h - i - 1, w + 2 - 2 * i, 1, i < 2 && snow ? snow : roof);
        }
        if (snow) rect(c, x - 1, base - h - 1, w + 2, 2, snow);
        if (win) {
            rect(c, x + 2, base - h + 3, 3, 3, win);
            if (w > 11) rect(c, x + w - 5, base - h + 3, 3, 3, win);
            rect(c, x + Math.floor(w / 2) - 1, base - 5, 3, 5, win);
        }
    }

    function flake(c, x, y, r, col) {
        c.fillStyle = col;
        c.fillRect(x - r, y, 2 * r + 1, 1);
        c.fillRect(x, y - r, 1, 2 * r + 1);
        for (var i = 1; i <= r - 1; i++) {
            c.fillRect(x - i, y - i, 1, 1); c.fillRect(x + i, y - i, 1, 1);
            c.fillRect(x - i, y + i, 1, 1); c.fillRect(x + i, y + i, 1, 1);
        }
    }

    /** Knit texture: little V stitches in two shades. */
    function knit(c, x0, y0, w, h, a, b) {
        rect(c, x0, y0, w, h, a);
        c.fillStyle = b;
        for (var y = y0; y < y0 + h; y += 4) {
            for (var x = x0 + ((y / 4) % 2 ? 2 : 0); x < x0 + w; x += 4) {
                c.fillRect(x, y, 1, 2);
                c.fillRect(x + 1, y + 2, 1, 1);
                c.fillRect(x + 2, y + 1, 1, 1);
            }
        }
    }

    /** A knitted motif from a tiny bitmap: one 3x3 'stitch' per character. */
    function stitchArt(c, x, y, rows, colors) {
        for (var j = 0; j < rows.length; j++) {
            for (var i = 0; i < rows[j].length; i++) {
                var col = colors[rows[j][i]];
                if (!col) continue;
                rect(c, x + i * 3, y + j * 3, 3, 3, col);
                rect(c, x + i * 3 + 1, y + j * 3 + 2, 1, 1, 'rgba(0,0,0,0.18)');
            }
        }
    }


    function simpleHat(c, x, y, s, crown, band) {
        rect(c, x - 2 * s, y + 6 * s, 10 * s, 2 * s, crown);
        rect(c, x, y, 6 * s, 6 * s, crown);
        rect(c, x, y + 4 * s, 6 * s, s, band);
    }

    // -------------------------------------------------------------- the eras
    // paintSky: static 600x150 backdrop (incl. ground). paintMid: a 600px
    // strip that scrolls slowly and must tile seamlessly.
    var ERAS = [
        {
            // after hatdash.com as the contests site shows it (and the Arqade
            // blog's art): a deep teal sky over snowy mountains, the wooden
            // "Hat Rack" with its dark red ribbon, snow-roofed cabins, and a
            // purple unicorn with a rainbow mane
            year: 2011, title: 'Hat Dash 2011 (Arqade)', look: 'the wooden Hat Rack under a teal sky and snowy peaks',
            known: true,
            lore: 'Gaming Stack Exchange only, Dec 16 - Jan 6, and it was called Hat Dash. Over 20 hats: game hats for Skyrim, AC: Revelations, MW3 and SWTOR, a Santa hat, and a crown for the user of the day. Your hats sat on a wooden Hat Rack.',
            hats: [['User of the day crown', 'the most upvoted user of the day'], ['Dragon-slayer Helm', '3 upvoted [skyrim] posts'], ['Santa Hat', 'an upvoted post on December 25']],
            hatStyle: 'snowcap', particles: { kind: 'snow', color: '#ffffff', n: 25 }, dark: true,
            haze: { color: '#0a3247', amount: 0.25 },
            lane: ['#1d3a4c', '#132a38', '#8fc3dc'],
            paintSky: function (c) {
                // hatdash.com: a deep teal night sky over snowy mountains
                sky(c, ['#03111a', '#083048', '#11587a']);
                for (var i = 0; i < 24; i++) rect(c, (i * 233) % W, (i * 41) % 50, 1, 1, 'rgba(255,255,255,' + (0.35 + (i % 3) * 0.2) + ')');
                c.fillStyle = '#4f86a6';
                c.beginPath();
                c.moveTo(0, 96);
                var pk = [[50, 70], [110, 88], [175, 64], [250, 90], [350, 90], [420, 66], [490, 86], [555, 68], [600, 80]];
                for (i = 0; i < pk.length; i++) c.lineTo(pk[i][0], pk[i][1]);
                c.lineTo(600, GROUND); c.lineTo(0, GROUND);
                c.fill();
                rect(c, 0, 112, W, GROUND - 112, '#7fa9c2');
                for (i = 0; i < pk.length; i++) if (pk[i][1] < 72) rect(c, pk[i][0] - 5, pk[i][1], 10, 4, '#ffffff');
                // the Hat Rack, far off on the snowfield: wooden planks, shelves,
                // and the dark red ribbon with gold lettering
                // (small, roofed and on posts, so it reads as a building, not an obstacle)
                var x0 = 268, x1 = 332, top = 90, bot = 108;
                for (var r0 = 0; r0 < 6; r0++) rect(c, x0 - 8 + r0 * 2, top - 12 + r0, x1 - x0 + 16 - r0 * 4, 1, '#5e3b1e');
                rect(c, x0 + 2, bot, 2, 6, '#4e321a');
                rect(c, x1 - 4, bot, 2, 6, '#4e321a');
                for (var y = top; y < bot; y += 6) {
                    rect(c, x0, y, x1 - x0, 5, y % 12 ? '#8c6644' : '#7a5838');
                    rect(c, x0, y + 5, x1 - x0, 1, '#4e321a');
                }
                for (var x = x0; x <= x1; x += 32) rect(c, x - 1, top, 2, bot - top, '#4e321a');
                rect(c, x0 - 6, top - 2, x1 - x0 + 12, 5, '#770000');
                rect(c, 276, top - 7, 48, 13, '#c99a26');
                rect(c, 277, top - 6, 46, 11, '#7a0c0c');
                c.fillStyle = '#e8c45a';
                c.font = 'bold 8px Georgia, serif';
                c.textAlign = 'center';
                c.fillText('Hat Rack', 300, top + 2);
                c.textAlign = 'start';
            },
            paintMid: function (c) {
                // snow-roofed log cabins, then snow drifts
                house(c, 40, 134, 22, 16, '#8c6644', '#5e3b1e', '#ffffff', '#ffcf6a');
                house(c, 520, 134, 26, 18, '#8c6644', '#5e3b1e', '#ffffff', '#ffcf6a');
                hills(c, '#8fb5cc', 134, 4, 2, 5, 0.7);
            },
            midSpeed: 0.12
        },
        {
            // winterba.sh header: blue sky, white snow hills, a lone pine,
            // a block of snowflakes, and a pink unicorn traced in sparkles
            year: 2012, title: 'Winter Bash 2012', look: 'blue sky, snow hills, and a pink unicorn traced in snowflakes',
            known: true,
            lore: 'Hats go network-wide at winterba.sh, each one shown in a little frosted box. The secret unicorn: hold Ctrl while catching the falling snowflakes on the Winter Bash site, and a snowy pink unicorn appeared.',
            hats: [['Yer a Wizard', '15 upvoted answers'], ['Howdy Pardner', 'a cowboy hat'], ['And I Feel Fine', 'visit on Dec 21, the most-earned hat']],
            hatStyle: 'snowcap', particles: { kind: 'snow', color: '#ffffff', n: 45 }, dark: false,
            haze: { color: '#dcebf8', amount: 0.3 },
            lane: ['#7393b3', '#6585a6', '#ffffff'],
            paintSky: function (c) {
                sky(c, ['#3f80c4', '#6aa6dc', '#a9cdec']);
                // the block of snowflakes from the logo
                for (var i = 0; i < 40; i++) rect(c, 470 + (i % 8) * 4 + ((i >> 3) % 2) * 2, 22 + (i >> 3) * 4, 2, 2, 'rgba(255,255,255,' + (0.45 + (i % 3) * 0.2) + ')');
                // the sparkly pink unicorn (outline in dots), small and high
                // up in the sky, well away from the real one
                var uni = [[0, 0], [3, -2], [6, -3], [9, -4], [12, -6], [14, -9], [16, -12], [18, -10], [17, -7], [20, -6], [22, -4],
                    [20, -2], [17, -1], [17, 3], [16, 7], [16, 11], [13, 11], [13, 6], [6, 6], [5, 11], [2, 11], [2, 5], [0, 3],
                    [-3, 1], [-5, 4], [19, -15], [21, -18], [23, -21]];
                // a faint pink trace joins the outline, then crisp whole-pixel
                // sparkles on it: a deliberate constellation, not a broken sprite
                c.strokeStyle = 'rgba(255,159,191,0.45)';
                c.lineWidth = 1;
                c.beginPath();
                for (i = 0; i < 25; i++) c[i ? 'lineTo' : 'moveTo'](380.5 + Math.round(uni[i][0] * 1.5), 52.5 + Math.round(uni[i][1] * 1.5));
                c.closePath();
                c.moveTo(380.5 + Math.round(uni[15][0] * 1.5), 52.5 + Math.round(uni[15][1] * 1.5));
                for (i = 25; i < uni.length; i++) c.lineTo(380.5 + Math.round(uni[i][0] * 1.5), 52.5 + Math.round(uni[i][1] * 1.5));
                c.stroke();
                for (i = 0; i < uni.length; i++) {
                    rect(c, 380 + Math.round(uni[i][0] * 1.5), 52 + Math.round(uni[i][1] * 1.5), i % 3 ? 1 : 2, i % 3 ? 1 : 2, i % 3 ? '#ffe3ef' : '#ff6fa0');
                }
                hills(c, '#d6e6f5', 128, 9, 1, 3, 0.4);
            },
            paintMid: function (c) {
                hills(c, '#f4f8fc', 136, 5, 2, 5, 1.1);
                pine(c, 140, 133, 16, '#2f5d3a', '#ffffff');
                pine(c, 470, 135, 11, '#2f5d3a', '#ffffff');
            },
            midSpeed: 0.12
        },
        {
            year: 2013, title: 'Winter Bash 2013', look: 'turquoise sky, snowflakes, hats in gift boxes',
            known: true,
            lore: 'Secret hats became a puzzle hunt: Johnny Three-hats, Chuck Yeager and a rare unicorn hat.',
            hats: [['I See Your Point', 'secret: the rare unicorn hat'], ['Frosty the Snowman', 'only upvotes cast in a day'], ['Sock Puppet', 'answer your own question']],
            hatStyle: 'snowcap', particles: { kind: 'flake', color: 'rgba(255,255,255,0.85)', n: 18 }, dark: false,
            haze: { color: '#d6f3f1', amount: 0.3 },
            lane: ['#46a29e', '#3b918d', '#ffffff'],
            paintSky: function (c) {
                sky(c, ['#1fa9a5', '#2bbfba', '#62d4cf'], '#ffffff');
                flake(c, 60, 30, 6, 'rgba(255,255,255,0.35)');
                flake(c, 250, 18, 4, 'rgba(255,255,255,0.3)');
                flake(c, 395, 45, 7, 'rgba(255,255,255,0.25)');
                // the header's white snowy hill with a village, a church and
                // pines along its top, all in white on the turquoise
                var hy = function (x) { return Math.round(hillY(112, 10, 1, 2, 0.5, x)); };
                var hs = [[150, 12, 9], [166, 10, 12], [180, 12, 8], [330, 14, 10], [348, 10, 8], [430, 12, 11]];
                for (var i = 0; i < hs.length; i++) house(c, hs[i][0], hy(hs[i][0] + 6) + 3, hs[i][1], hs[i][2], '#ffffff', '#ffffff', null, '#8fe0dc');
                rect(c, 196, hy(200) - 22, 6, 24, '#ffffff');
                c.fillStyle = '#ffffff';
                c.beginPath(); c.moveTo(195, hy(200) - 22); c.lineTo(199, hy(200) - 32); c.lineTo(203, hy(200) - 22); c.fill();
                for (i = 0; i < 6; i++) pine(c, 60 + i * 97, hy(60 + i * 97) + 2, 10 + (i % 3) * 3, '#ffffff', null);
                hills(c, '#ffffff', 112, 10, 1, 2, 0.5);
            },
            paintMid: function (c) {
                // (pale ribbons: the bright pink and blue belong to the hat stacks)
                var boxes = [[90, '#ffffff', '#f4b8cb'], [300, '#e9fbfa', '#a9c4dc'], [500, '#ffffff', '#f4b8cb']];
                for (var i = 0; i < boxes.length; i++) {
                    var x = boxes[i][0];
                    rect(c, x, 124, 14, 14, boxes[i][1]);
                    rect(c, x - 1, 121, 16, 4, boxes[i][1]);
                    rect(c, x + 6, 121, 2, 17, boxes[i][2]);
                    rect(c, x - 1, 123, 16, 1, 'rgba(0,0,0,0.12)');
                    rect(c, x + 3, 118, 3, 3, boxes[i][2]);
                    rect(c, x + 8, 118, 3, 3, boxes[i][2]);
                }
            },
            midSpeed: 0.2
        },
        {
            year: 2014, title: 'Winter Bash 2014', look: 'night village on a snowy hill',
            known: true,
            lore: 'Red Baron: answer a -3 question that climbs to +3. Secret Hairboat: comment on one of abby hairboat\'s posts.',
            hats: [['Red Baron', 'answer a -3 question that reaches +3'], ['Mistletoe', 'chat at midnight UTC, New Year 2015'], ['Hairboat', 'secret: comment on abby hairboat\'s post']],
            hatStyle: 'snowcap', particles: { kind: 'snow', color: '#ffffff', n: 40 }, dark: true,
            haze: { color: '#0a2a47', amount: 0.2 },
            lane: ['#22374a', '#182a3a', '#cfe3ef'],
            paintSky: function (c) {
                sky(c, ['#123d60', '#0a2a47', '#02192d'], '#e8f2f8');
                var g = c.createRadialGradient(300, -30, 10, 300, -30, 170);
                g.addColorStop(0, 'rgba(143,216,246,0.75)');
                g.addColorStop(1, 'rgba(143,216,246,0)');
                c.fillStyle = g;
                c.fillRect(0, 0, W, GROUND);
                for (var i = 0; i < 30; i++) {
                    rect(c, (i * 197) % W, (i * 53) % 70, 1, 1, 'rgba(255,255,255,' + (0.3 + (i % 3) * 0.2) + ')');
                }
            },
            paintMid: function (c) {
                var hy = function (x) { return Math.round(hillY(122, 12, 1, 2, 2.2, x)); };
                var xs = [62, 80, 100, 118, 350, 370, 392, 412];
                for (var i = 0; i < xs.length; i++) {
                    var x = xs[i], base = hy(x + 8) + 3, hh = 11 + (i % 3) * 3;
                    house(c, x, base, 15, hh, '#071a2c', '#071a2c', '#cfe3ef', '#e0a060');
                    rect(c, x + 10, base - hh - 9, 3, 5, '#071a2c');               // chimney
                    rect(c, x + 11, base - hh - 13, 1, 2, 'rgba(207,227,239,0.5)'); // smoke
                    rect(c, x + 12, base - hh - 16, 1, 2, 'rgba(207,227,239,0.35)');
                }
                hills(c, '#0d2f4d', 122, 12, 1, 2, 2.2);
                for (i = 0; i < xs.length; i++) rect(c, xs[i] + 6, hy(xs[i] + 8) - 1, 3, 4, '#e0a060');
                pine(c, 230, 126, 14, '#0b2238', '#cfe3ef');
                pine(c, 520, 128, 12, '#0b2238', '#cfe3ef');
                hills(c, '#e8f2f8', 136, 3, 3, 7, 0.3);
            },
            midSpeed: 0.1
        },
        {
            year: 2015, title: 'Winter Bash 2015', look: 'colourful snowy town below the mountains',
            known: true,
            lore: 'Hairboat\'s Revenge (comment on Jon Ericson\'s posts) and Sun Wukong (a meta post at +5/-5).',
            hats: [['O Tannenbaum', 'post or vote on Dec 25'], ['Timey Wimey', 'edit 5 old questions'], ['Sun Wukong', 'secret: a meta post with 5 up and 5 down']],
            hatStyle: 'snowcap', particles: { kind: 'snow', color: '#ffffff', n: 35 }, dark: false,
            haze: { color: '#e3f4f8', amount: 0.35 },
            lane: ['#6f8f99', '#5f7f89', '#ffffff'],
            paintSky: function (c) {
                sky(c, ['#d6f1f7', '#a8e1ee', '#8fd8f6'], '#ffffff');
                c.fillStyle = '#7ac7d8';
                c.beginPath();
                c.moveTo(0, 120);
                var peaks = [[40, 80], [110, 60], [170, 92], [250, 55], [330, 88], [400, 62], [470, 84], [540, 58], [600, 90]];
                for (var i = 0; i < peaks.length; i++) c.lineTo(peaks[i][0], peaks[i][1]);
                c.lineTo(600, 120);
                c.fill();
                for (i = 0; i < peaks.length; i++) {
                    var p = peaks[i];
                    if (p[1] < 70) rect(c, p[0] - 4, p[1], 8, 4, '#ffffff');
                }
            },
            paintMid: function (c) {
                rect(c, 0, 128, W, 10, '#ffffff');
                // pale pastel village, so it stays scenery behind the bright hat stacks
                var cols = [['#efc9c6', '#c99a96'], ['#f3e3b0', '#cdb57a'], ['#c6dcec', '#93b2c8'], ['#dfe0b4', '#b3b47f'], ['#f0d0b4', '#c9a17e'], ['#e2c3d4', '#b993a8']];
                for (var i = 0; i < 9; i++) {
                    var x = 18 + i * 66;
                    var cc = cols[i % cols.length];
                    house(c, x, 129, 14 + (i % 3) * 3, 11 + (i % 2) * 4, cc[0], cc[1], '#ffffff', '#fff4c2');
                    if (i % 2) pine(c, x + 34, 130, 13, '#2f6b5e', '#ffffff');
                }
            },
            midSpeed: 0.22
        },
        {
            year: 2016, title: 'Winter Bash 2016', look: 'snow globe: white line art on deep indigo',
            known: true,
            lore: 'This Is Fine: answer a bountied question, get upvoted, miss the bounty. The All Hats list is the most upvoted Winter Bash post.',
            hats: [['This Is Fine', 'secret: upvoted, but no bounty'], ['Where in the World', 'secret: the solstice, two forms'], ['I Am Your Father', 'post or vote on meta']],
            hatStyle: null, particles: { kind: 'flake', color: 'rgba(218,204,195,0.8)', n: 14 }, dark: true,
            haze: { color: '#2f3148', amount: 0.2 },
            lane: ['#34364f', '#2a2c40', '#daccc3'],
            paintSky: function (c) {
                sky(c, ['#3b3e5a', '#32344c', '#2a2c40']);
                c.strokeStyle = 'rgba(218,204,195,0.55)';
                c.lineWidth = 1;
                c.beginPath(); c.arc(300, 128, 112, Math.PI, 2 * Math.PI); c.stroke();
                c.strokeStyle = 'rgba(218,204,195,0.18)';
                for (var a = 0; a < 13; a++) {
                    var t = Math.PI + a * Math.PI / 12;
                    c.beginPath();
                    c.moveTo(300 + Math.cos(t) * 118, 128 + Math.sin(t) * 118);
                    c.lineTo(300 + Math.cos(t) * 132, 128 + Math.sin(t) * 132);
                    c.stroke();
                }
                flake(c, 300, 22, 3, '#fece05');
            },
            paintMid: function (c) {
                // the pines are teal-green line art, the buildings white
                c.strokeStyle = '#3cc29b';
                c.lineWidth = 1;
                var trees = [40, 62, 150, 455, 480, 560];
                for (var i = 0; i < trees.length; i++) {
                    var x = trees[i] + 0.5, h = 14 + (i % 3) * 5;
                    c.beginPath();
                    c.moveTo(x, 136 - h); c.lineTo(x - 6, 136); c.lineTo(x + 6, 136); c.closePath();
                    c.moveTo(x, 136 - h + 5); c.lineTo(x - 4, 131);
                    c.moveTo(x, 136 - h + 5); c.lineTo(x + 4, 131);
                    c.stroke();
                }
                c.strokeStyle = '#daccc3';
                c.beginPath();
                c.rect(255.5, 118.5, 22, 17);
                c.moveTo(253, 119); c.lineTo(266.5, 107); c.lineTo(280, 119);
                c.rect(285.5, 110.5, 10, 25);
                c.moveTo(285, 111); c.lineTo(290.5, 101); c.lineTo(296, 111);
                c.stroke();
                rect(c, 262, 124, 3, 3, '#fece05');
                rect(c, 270, 124, 3, 3, '#fece05');
                rect(c, 289, 116, 3, 3, '#f05355');
            },
            midSpeed: 0.08
        },
        {
            year: 2017, title: 'Winter Bash 2017', look: 'papercut town and birch trees under a violet sky',
            known: true,
            lore: 'A chicken turned up in the Tavern chat, laid an egg and started a mystery. Meta also drew hats in crayon after a moose met some silly putty.',
            hats: [['Hero Of Time', 'ask at 7pm anywhere'], ['Galaxy Brain', 'secret: Good Answer badge'], ['Like Clockwork', 'visit 10 days in a row']],
            hatStyle: null, particles: { kind: 'snow', color: '#f7f7f7', n: 30 }, dark: true,
            haze: { color: '#3b3b62', amount: 0.2 },
            lane: ['#3a3a5e', '#2d2d4c', '#f7f7f7'],
            paintSky: function (c) {
                sky(c, ['#2d2d51', '#4b4b70', '#6b6b8f']);
                // the small yellow square badge at the top of the header
                rect(c, 293, 16, 14, 14, '#fece05');
                rect(c, 294, 15, 12, 16, '#fece05');
                rect(c, 296, 20, 8, 1, '#e0b400'); rect(c, 296, 23, 8, 1, '#e0b400'); rect(c, 296, 26, 8, 1, '#e0b400');
                hills(c, 'rgba(20,20,45,0.25)', 120, 7, 1, 3, 0.9);
                hills(c, '#c7c7c7', 118, 7, 1, 3, 0.9);
            },
            paintMid: function (c) {
                hills(c, 'rgba(20,20,45,0.25)', 132, 5, 2, 3, 2.0);
                hills(c, '#eaeaea', 130, 5, 2, 3, 2.0);
                var xs = [[80, 10, 14], [94, 12, 10], [108, 8, 18], [380, 12, 12], [394, 9, 16]];
                for (var i = 0; i < xs.length; i++) {
                    var x = xs[i][0], w = xs[i][1], h = xs[i][2];
                    rect(c, x + 1, 128 - h + 1, w, h, 'rgba(20,20,45,0.25)');
                    house(c, x, 128, w, h, '#f7f7f7', '#f7f7f7', null, '#8f8fad');
                }
                rect(c, 112, 96, 1, 14, '#f7f7f7');
                for (i = 0; i < 2; i++) {
                    var bx = i ? 560 : 20;
                    rect(c, bx, 70, 4, 66, '#f7f7f7');
                    rect(c, bx, 80, 2, 1, '#2d2d51'); rect(c, bx + 2, 95, 2, 1, '#2d2d51');
                    rect(c, bx, 110, 3, 1, '#2d2d51'); rect(c, bx + 1, 124, 2, 1, '#2d2d51');
                    rect(c, bx + 4, 86, 8, 1, '#f7f7f7'); rect(c, bx - 7, 101, 7, 1, '#f7f7f7');
                }
            },
            midSpeed: 0.15
        },
        {
            year: 2018, title: 'Winter Bash 2018', look: 'knitted sweater: snowman, reindeer, pines',
            known: true,
            lore: 'The site had a loom: press Start Knitting and stitch your own picture. Secret Rubber Ducky: discard a draft question.',
            hats: [['Scarf Ace', 'earn the Guru badge'], ['Rubber Ducky', 'secret: discard a draft question'], ['Propel Thyself', 'secret: 3 secret hats on one site']],
            hatStyle: 'knit', particles: { kind: 'flake', color: '#ddddee', n: 12 }, dark: true,
            haze: { color: '#0b1141', amount: 0.2 },
            lane: ['#1b2560', '#131b4a', '#ddddee'],
            paintSky: function (c) { knitSky(c, 0); },
            paintMid: function (c) { knitMid(c, 0); },
            midSpeed: 0.18
        },
        {
            year: 2019, title: 'Winter Bash 2019', look: 'the knitted sweater again (same art as 2018)',
            known: true,
            lore: 'Same sweater, new hats.',
            hats: [['Where in the World?', 'post or vote on Dec 21'], ['Cosmic Brain', 'earn the Nice Answer badge'], ['Warm Welcome', 'secret: upvote a first post']],
            hatStyle: 'knit', particles: { kind: 'flake', color: '#ddddee', n: 12 }, dark: true,
            haze: { color: '#0b1141', amount: 0.2 },
            lane: ['#1b2560', '#131b4a', '#ddddee'],
            paintSky: function (c) { knitSky(c, 1); },
            paintMid: function (c) { knitMid(c, 1); },
            midSpeed: 0.18
        },
        {
            year: 2020, title: 'Winter Bash 2020', look: 'coral sky full of floating hats',
            known: true,
            lore: 'The year of Hat Dash, the game you are playing: Social Distancing unlocked it, the Konami code opened a back door, and white hats became Defenders of the Unicorn.',
            hats: [['Social Distancing', 'visit a question page (unlocked Hat Dash)'], ['Defender of the Unicorn', 'Hall of Fame, or Sparkles\'s quiz'], ['Quarantine Hair', 'secret: wear a hat']],
            hatStyle: null, particles: { kind: 'confetti', color: null, n: 22 }, dark: false,
            // the plain 2020 look (the Look switch off) is the reference for
            // clarity: the header's coral becomes a pale peach backdrop, so the
            // sprite's own hat colours pop the way they do on white
            haze: { color: '#ffeadf', amount: 0.25 }, lightMax: 0.8,
            lane: ['#c88b77', '#bb7d69', '#8a2857'],
            paintSky: function (c) {
                sky(c, ['#ffe0d0', '#ffeadf', '#fff3ec']);
                c.fillStyle = '#ffffff';
                var cl = [[90, 40], [330, 26], [520, 52]];
                for (var i = 0; i < cl.length; i++) {
                    c.beginPath();
                    c.arc(cl[i][0], cl[i][1], 9, 0, Math.PI * 2);
                    c.arc(cl[i][0] + 11, cl[i][1] - 4, 11, 0, Math.PI * 2);
                    c.arc(cl[i][0] + 24, cl[i][1], 8, 0, Math.PI * 2);
                    c.fill();
                }
                // the header's mint question mark and a white crescent moon,
                // and its floating top hats, small and high in the sky (where
                // no pennant ever flies)
                c.fillStyle = '#c4f0da';
                c.font = 'bold 30px Georgia, serif';
                c.fillText('?', 228, 44);
                c.fillStyle = '#ffffff';
                c.beginPath(); c.arc(455, 24, 8, 0, Math.PI * 2); c.fill();
                c.fillStyle = '#ffeee5';
                c.beginPath(); c.arc(460, 21, 7, 0, Math.PI * 2); c.fill();
                // (pale and far off: the bright hats are the stacks)
                simpleHat(c, 150, 14, 1, '#ffdcae', '#b4e2f4');
                simpleHat(c, 380, 30, 1, '#b4e2f4', '#ffffff');
                simpleHat(c, 560, 12, 1, '#e8c2d6', '#fff0e6');
                // a far skyline on the horizon, with the header's blue and yellow towers
                for (var x = 0; x < W; x += 30) { var bh = 8 + (x * 7) % 19; rect(c, x + 4, GROUND - bh, 18, bh, '#f8dccf'); }
                // (no taller than the skyline: an upright block the size of a
                // stack must never stand where the stacks go by)
                rect(c, 266, 122, 9, 18, '#d4ecf6');
                rect(c, 277, 127, 7, 13, '#fbe5c6');
            },
            paintMid: function (c) {
                hills(c, '#fae2d6', 134, 4, 2, 5, 0.3);
            },
            midSpeed: 0.25
        },
        {
            year: 2021, title: 'Winter (or Summer) Bash 2021', look: 'skaters on a frozen pool under the moon',
            known: true,
            lore: 'The first Winter/Summer switch, for the southern hemisphere. Sparkles was kidnapped, and rescuers became Defenders of the Unicorn.',
            hats: [['E-pic', 'secret: no letter E in the title'], ['Clockwork', 'cast votes at regular times'], ['Defender of the Unicorn', 'secret: rescue Sparkles']],
            hatStyle: 'ice', particles: { kind: 'stars', color: '#f0d067', n: 24 }, dark: true,
            // the lane is the frozen pool itself; its far side (the beige deck
            // and the mint bushes) runs along the horizon
            haze: { color: '#2a2a85', amount: 0.2 },
            lane: ['#2c4f96', '#203d7a', '#eeddcc'],
            paintSky: function (c) {
                sky(c, ['#22226e', '#2c2c88', '#3a3a9e']);
                c.fillStyle = '#ffdd66';
                c.beginPath(); c.arc(520, 28, 9, 0, Math.PI * 2); c.fill();
                c.fillStyle = '#2a2a86';
                c.beginPath(); c.arc(525, 25, 8, 0, Math.PI * 2); c.fill();
                // the town behind the pool: low roofs
                for (var x = 10; x < W; x += 70) rect(c, x, GROUND - 22 - (x % 3) * 4, 40, 22 + (x % 3) * 4, '#26266e');
                rect(c, 0, GROUND - 6, W, 6, '#eeddcc');
            },
            paintMid: function (c) {
                // mint bushes along the far side of the pool
                for (var x = 0; x < W; x += 75) {
                    c.fillStyle = '#44ddbb';
                    c.beginPath();
                    c.arc(x + 20, 136, 7, Math.PI, 2 * Math.PI);
                    c.arc(x + 30, 136, 9, Math.PI, 2 * Math.PI);
                    c.fill();
                    rect(c, x + 22, 131, 2, 2, '#2fb898');
                }
            },
            midSpeed: 0.3
        },
        {
            year: 2022, title: 'Winter / Summer Bash 2022', look: 'the Hat Cafe by a frozen lake',
            known: true,
            lore: 'The last Winter Bash. Sponsored by Splunk. Failing Sparkles\'s quiz earned "Yes, a Robot", and Meta found a Geneva Conventions problem with the Lifesaver hat.',
            hats: [['Mmm, Cookies!', 'open the cookie settings'], ['Yes, a Robot', 'secret: fail to guide Sparkles home'], ['Not Found', 'secret: visit a 404 page']],
            hatStyle: 'snowcap', particles: { kind: 'snow', color: '#ffffff', n: 30 }, dark: false,
            haze: { color: '#e6eefa', amount: 0.3 },
            lane: ['#6f86d6', '#6278c8', '#ffffff'],
            paintSky: function (c) {
                sky(c, ['#99bbee', '#b0cbe9', '#ddeeff']);
                // a low orange winter sun, as in the header
                c.fillStyle = '#ffb37a';
                c.beginPath(); c.arc(300, 62, 11, 0, Math.PI * 2); c.fill();
                c.fillStyle = '#c5d6f2';
                c.beginPath();
                c.moveTo(0, 112); c.lineTo(90, 70); c.lineTo(150, 95); c.lineTo(250, 50);
                c.lineTo(360, 100); c.lineTo(450, 64); c.lineTo(600, 108); c.lineTo(600, 120); c.lineTo(0, 120);
                c.fill();
                rect(c, 244, 50, 12, 5, '#ffffff'); rect(c, 444, 64, 12, 5, '#ffffff'); rect(c, 85, 70, 10, 4, '#ffffff');
                // the frozen lake, far off: a thin pale strip, not a second lane
                rect(c, 0, 122, W, 5, '#b9dcf7');
            },
            paintMid: function (c) {
                // the A-frame Hat Cafe
                var x = 380;
                c.fillStyle = '#335566';
                c.beginPath(); c.moveTo(x, 136); c.lineTo(x + 22, 100); c.lineTo(x + 44, 136); c.fill();
                c.fillStyle = '#ffffff';
                c.beginPath(); c.moveTo(x - 2, 136); c.lineTo(x + 22, 97); c.lineTo(x + 25, 101); c.lineTo(x + 3, 136); c.fill();
                rect(c, x + 14, 118, 16, 18, '#ffdc3d');
                rect(c, x + 21, 118, 1, 18, '#1f2d4d');
                rect(c, x + 14, 126, 16, 1, '#1f2d4d');
                rect(c, x + 46, 106, 14, 30, '#499d95');
                rect(c, x + 47, 108, 12, 5, '#ffffff');
                // a steaming mug
                rect(c, 200, 126, 8, 9, '#ffffff'); rect(c, 208, 128, 2, 4, '#ffffff');
                rect(c, 201, 127, 6, 2, '#8a5a3c');
                rect(c, 202, 120, 1, 3, 'rgba(255,255,255,0.8)'); rect(c, 205, 118, 1, 4, 'rgba(255,255,255,0.8)');
                // snowman
                c.fillStyle = '#ffffff';
                c.beginPath(); c.arc(90, 130, 6, 0, Math.PI * 2); c.arc(90, 120, 4, 0, Math.PI * 2); c.fill();
                rect(c, 86, 114, 8, 1, '#1f2d4d'); rect(c, 87, 110, 6, 4, '#1f2d4d');
                pine(c, 30, 137, 16, '#2f5d5a', '#ffffff');
                pine(c, 540, 137, 20, '#2f5d5a', '#ffffff');
            },
            midSpeed: 0.2
        },
        {
            year: 2023, title: '...and then it was retired', look: 'Winter/Summer Bash sunset, Sept 2023',
            known: true, caption: '...and then it was retired, Sept 2023',
            lore: 'Announced on Sep 6, 2023: few people wore hats, and the event had become stale and costly to run. Back to 2011 we go.',
            hats: [],
            hatStyle: 'grey', particles: { kind: 'snow', color: 'rgba(255,255,255,0.6)', n: 18 }, dark: true,
            haze: { color: '#3a3a44', amount: 0.2 },
            lane: ['#3a3a44', '#2e2e36', '#9a9aa4'],
            paintSky: function (c) {
                // grey, with the last of a sunset low on the horizon
                sky(c, ['#24242c', '#3a3a46', '#6a5258']);
                c.fillStyle = '#d08a64';
                c.beginPath(); c.arc(420, GROUND - 6, 14, Math.PI, 2 * Math.PI); c.fill();
                hills(c, '#4a4650', GROUND - 4, 4, 1, 3, 0.6);
                rect(c, 470, 30, 2, 2, '#ffffff');
            }
        }
    ];

    function knitSky(c, variant) {
        knit(c, 0, 0, W, GROUND, '#0b1141', '#18459e');
        // a Fair Isle band of snowflakes near the top
        for (var x = 6; x < W; x += 24) stitchArt(c, x, 3, ['.w.', 'www', '.w.'], { w: '#ddddee' });
        for (x = 0; x < W; x += 6) rect(c, x, 14, 3, 2, x % 12 ? '#d7263d' : '#ddddee');
        knit(c, 0, GROUND - 2, W, H - GROUND + 2, '#ddddee', '#b9b9d0');
        if (variant) stitchArt(c, 96, 24, ['..y..', '.yyy.', 'yyyyy', '.y.y.'], { y: '#fece05' });
    }

    function knitMid(c, variant) {
        var tree = ['...g...', '..ggg..', '.ggggg.', '..ggg..', '.ggggg.', 'ggggggg', '...b...'];
        var snowman = ['.rrr.', 'rrrrr', '.www.', '.wbw.', '.www.', 'wwwww', 'wwbww', 'wwwww'];
        var deer = ['b...b', '.b.b.', '..bb.', '..bbbbbbb', '..bbbbbbb', '..b.b..b.b', '..b.b..b.b'];
        var cols = { g: '#2f8f3a', b: '#b5703a', r: '#d7263d', w: '#ddddee' };
        var cols2 = { g: '#2f8f3a', b: '#7a4520', r: '#d7263d', w: '#ddddee' };
        var off = variant ? 140 : 0;
        stitchArt(c, (60 + off) % W, 117, tree, cols);
        stitchArt(c, (200 + off) % W, 114, snowman, { r: '#d7263d', w: '#ddddee', b: '#0b1141' });
        stitchArt(c, (330 + off) % W, 117, tree, cols);
        stitchArt(c, (430 + off) % W, 117, deer, cols2);
        stitchArt(c, (550 + off) % W, 120, tree.slice(1), cols);
    }

    // ------------------------------------------------- what each year wears
    // The unicorn: mane, tail and horn in the year's colours (dark, mid, light),
    // and the little plum top hat swapped for one of that year's hats.
    // The obstacle hats: plum, red, peach and blue hats and the grey brims of
    // the sprite each get one of the year's colours. Drawn only: hitboxes,
    // positions and the course never change.
    function wearCrown(c, x, b) {            // 2011: the user-of-the-day crown
        rect(c, x - 6, b - 5, 12, 5, '#e8b931');
        rect(c, x - 6, b - 8, 2, 3, '#e8b931'); rect(c, x - 1, b - 9, 2, 4, '#e8b931'); rect(c, x + 4, b - 8, 2, 3, '#e8b931');
        rect(c, x - 6, b - 1, 12, 1, '#b8860b');
        rect(c, x - 4, b - 4, 2, 2, '#c9302c'); rect(c, x - 1, b - 4, 2, 2, '#2a6fd6'); rect(c, x + 2, b - 4, 2, 2, '#c9302c');
    }
    function wearWizard(c, x, b) {           // 2012: Yer a Wizard
        for (var i = 0; i < 11; i++) rect(c, x - (i >> 1) - 1 + 2, b - 13 + i, (i >> 1) * 2 + 2, 1, '#2a4fa8');
        rect(c, x - 7, b - 2, 14, 2, '#1d3d85');
        rect(c, x + 1, b - 14, 2, 2, '#ff4a7e');
        rect(c, x - 1, b - 8, 1, 1, '#ffffff'); rect(c, x + 2, b - 5, 1, 1, '#ffffff'); rect(c, x - 3, b - 4, 1, 1, '#fff27a');
    }
    function wearGift(c, x, b) {             // 2013: hats came in gift boxes
        rect(c, x - 5, b - 8, 10, 8, '#ffffff');
        rect(c, x - 5, b - 8, 10, 1, '#d8f3f2');
        rect(c, x - 1, b - 8, 2, 8, '#ff4a7e'); rect(c, x - 5, b - 5, 10, 2, '#ff4a7e');
        rect(c, x - 4, b - 11, 3, 3, '#ff4a7e'); rect(c, x + 1, b - 11, 3, 3, '#ff4a7e');
    }
    function wearAviator(c, x, b) {          // 2014: Red Baron
        rect(c, x - 5, b - 7, 10, 7, '#7a4a2a'); rect(c, x - 4, b - 8, 8, 1, '#7a4a2a');
        rect(c, x - 6, b - 3, 2, 5, '#5e3820');
        rect(c, x - 5, b - 5, 10, 2, '#2a1a10');
        rect(c, x - 4, b - 5, 3, 2, '#8fd8f6'); rect(c, x + 1, b - 5, 3, 2, '#8fd8f6');
        rect(c, x + 3, b - 1, 5, 2, '#c62828'); // the scarf
    }
    function wearTree(c, x, b) {             // 2015: O Tannenbaum
        rect(c, x - 6, b - 3, 12, 3, '#2f6b5e'); rect(c, x - 4, b - 7, 8, 4, '#2f6b5e'); rect(c, x - 2, b - 10, 4, 3, '#2f6b5e');
        rect(c, x - 1, b - 12, 2, 2, '#f2c94c');
        rect(c, x - 4, b - 2, 2, 2, '#d9534f'); rect(c, x + 2, b - 5, 2, 2, '#4a90c2'); rect(c, x - 1, b - 8, 1, 1, '#ffffff');
    }
    function wearLineHat(c, x, b) {          // 2016: line art top hat
        rect(c, x - 4, b - 10, 8, 9, '#32344c');
        rect(c, x - 4, b - 10, 8, 1, '#daccc3'); rect(c, x - 4, b - 10, 1, 9, '#daccc3'); rect(c, x + 3, b - 10, 1, 9, '#daccc3');
        rect(c, x - 4, b - 4, 8, 1, '#f05355');
        rect(c, x - 7, b - 2, 14, 2, '#daccc3');
    }
    function wearHeroCap(c, x, b) {          // 2017: Hero Of Time, in paper
        rect(c, x - 5, b - 4, 10, 4, '#3f8f3a'); rect(c, x - 7, b - 7, 9, 3, '#3f8f3a'); rect(c, x - 9, b - 9, 5, 2, '#3f8f3a');
        rect(c, x - 10, b - 10, 2, 1, '#3f8f3a');
        rect(c, x - 5, b - 1, 10, 1, 'rgba(20,20,45,0.4)');
    }
    function wearBeanie(a, s, pom) {         // 2018, 2019: knitted
        return function (c, x, b) {
            rect(c, x - 5, b - 7, 10, 7, a); rect(c, x - 4, b - 8, 8, 1, a);
            rect(c, x - 5, b - 5, 10, 1, s); rect(c, x - 5, b - 3, 10, 1, s);
            rect(c, x - 6, b - 2, 12, 2, s);
            rect(c, x - 2, b - 11, 4, 3, pom);
        };
    }
    function wearStarBeanie(c, x, b) {       // 2021: night skating
        rect(c, x - 5, b - 7, 10, 7, '#5b3fc4'); rect(c, x - 4, b - 8, 8, 1, '#5b3fc4');
        rect(c, x - 6, b - 2, 12, 2, '#3d3899');
        rect(c, x - 1, b - 6, 2, 2, '#f0d067'); rect(c, x - 2, b - 5, 4, 1, '#f0d067');
        rect(c, x - 7, b - 1, 2, 3, '#9fd4fe'); rect(c, x + 5, b - 1, 2, 3, '#9fd4fe'); // ear muffs
    }
    function wearToque(c, x, b) {            // 2022: the Hat Cafe
        rect(c, x - 5, b - 3, 10, 3, '#ffffff'); rect(c, x - 5, b - 1, 10, 1, '#c5d6f2');
        rect(c, x - 6, b - 9, 12, 6, '#ffffff'); rect(c, x - 4, b - 11, 8, 2, '#ffffff');
        rect(c, x - 2, b - 8, 1, 4, '#dde4f2'); rect(c, x + 2, b - 8, 1, 4, '#dde4f2');
        rect(c, x - 2, b - 3, 4, 1, '#ffdc3d');
    }
    var DRESS = {
        2011: { mane: ['#7b3fbf', '#e8452c', '#ffd23f'], hatColors: ['#8e44d6', '#d0213a', '#f2b705', '#2fb3e0', '#f4ecd8'], wear: wearCrown },
        2012: { mane: ['#c2185b', '#ff4a7e', '#ffc1d9'], hatColors: ['#123f7a', '#e8306a', '#f7c600', '#2a6fd6', '#ffffff'], wear: wearWizard },
        2013: { mane: ['#14706d', '#1fa9a5', '#ff8fb1'], hatColors: ['#2262a0', '#ff3f78', '#ffd23d', '#7a3cc8', '#ffffff'], wear: wearGift },
        2014: { mane: ['#2c6e9b', '#8fd8f6', '#e0a060'], hatColors: ['#9b59d0', '#e03c3c', '#f3b04a', '#4db0ee', '#eef4f8'], wear: wearAviator },
        2015: { mane: ['#8a2456', '#d9534f', '#f2c94c'], hatColors: ['#9c1f5e', '#e0342c', '#f5b800', '#1f78c8', '#ffffff'], wear: wearTree },
        2016: { mane: ['#32344c', '#7a7da0', '#daccc3'], hatColors: ['#f05355', '#fece05', '#3cc29b', '#6fa8ff', '#daccc3'], wear: wearLineHat },
        2017: { mane: ['#6b6bb0', '#a3a3dd', '#fece05'], hatColors: ['#e8456b', '#fece05', '#ff9f43', '#54a0ff', '#f7f7f7'], wear: wearHeroCap },
        2018: { mane: ['#0b1141', '#d7263d', '#ddddee'], hatColors: ['#0b1141', '#d7263d', '#ddddee', '#18459e', '#ddddee'], wear: wearBeanie('#d7263d', '#ddddee', '#ffffff') },
        2019: { mane: ['#1f5e2a', '#2f8f3a', '#ddddee'], hatColors: ['#1f5e2a', '#d7263d', '#ddddee', '#2f8f3a', '#ddddee'], wear: wearBeanie('#2f8f3a', '#ddddee', '#d7263d') },
        2020: { mane: null, hatColors: null, wear: null }, // the year of Hat Dash: the unicorn as it was
        2021: { mane: ['#333399', '#44ddbb', '#ffdd66'], hatColors: ['#a66bff', '#ff5c8a', '#ffdd66', '#55bbff', '#eeddcc'], wear: wearStarBeanie },
        2022: { mane: ['#335566', '#3344cc', '#ffb37a'], hatColors: ['#7a1f5c', '#ff6b3d', '#ffd23d', '#2f45d6', '#ffffff'], wear: wearToque },
        2023: { mane: ['#555560', '#8a8a96', '#bdbdc6'], hatColors: null, wear: null, grey: true }
    };
    for (var di = 0; di < ERAS.length; di++) ERAS[di].dress = DRESS[ERAS[di].year] || {};

    /** The sprite's colour families: 0 plum, 1 red, 2 peach, 3 blue, 4 grey/white; -1 anything else. */
    function family(r, g, b) {
        var hh = hue(r, g, b);
        if (hh.s < 0.22) return hh.l > 0.25 ? 4 : -1;
        if (hh.h >= 280) return 0;
        if (hh.h < 20) return 1;
        if (hh.h < 70) return 2;
        if (hh.h >= 150 && hh.h < 260) return 3;
        return -1;
    }

    // ------------------------------------------------------ hat restyling
    function hexRgb(h) {
        var n = parseInt(h.slice(1), 16);
        return [n >> 16 & 255, n >> 8 & 255, n & 255];
    }
    var KNIT = { white: hexRgb('#ddddee'), red: hexRgb('#d7263d'), gold: hexRgb('#fece05'), green: hexRgb('#3cc24c'), sky: hexRgb('#5cc4f2') };

    function hue(r, g, b) {
        var mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
        if (!d) return { h: 0, s: 0, l: mx / 255 };
        var h = mx == r ? ((g - b) / d) % 6 : mx == g ? (b - r) / d + 2 : (r - g) / d + 4;
        return { h: (h * 60 + 360) % 360, s: d / mx, l: mx / 255 };
    }

    /** Restyle the pixels of one rendered hat stack (s = pixels per logical px). */
    function restyle(img, w, h, style, s, colors) {
        var d = img.data, i, x, y;
        if (colors) {
            // the year's colours first, family by family (shading kept roughly by brightness)
            var pal = colors.map(hexRgb);
            for (i = 0; i < d.length; i += 4) {
                if (d[i + 3] < 20) continue;
                var f = family(d[i], d[i + 1], d[i + 2]);
                if (f < 0) continue;
                var k = f == 4 ? Math.min(1.08, (d[i] + d[i + 1] + d[i + 2]) / 690) : 1;
                d[i] = pal[f][0] * k; d[i + 1] = pal[f][1] * k; d[i + 2] = pal[f][2] * k;
            }
        }
        function A(xx, yy) { return xx < 0 || yy < 0 || xx >= w || yy >= h ? 0 : d[(yy * w + xx) * 4 + 3]; }
        var out = new Uint8ClampedArray(d);
        function put(o, c, a) { out[o] = c[0]; out[o + 1] = c[1]; out[o + 2] = c[2]; if (a != null) out[o + 3] = a; }
        for (y = 0; y < h; y++) {
            for (x = 0; x < w; x++) {
                i = (y * w + x) * 4;
                var a = d[i + 3];
                var r = d[i], g = d[i + 1], b = d[i + 2];
                // every style keeps a stack opaque and at least as saturated as
                // it came: an obstacle is never fainter than the scenery
                if (style == 'snowcap' || style == 'ice') {
                    // snow (or frost) on the top edge of every hat
                    if (a > 100 && A(x, y - 2 * s) < 60) put(i, style == 'ice' ? [214, 240, 255] : [255, 255, 255], 255);
                } else if (style == 'knit') {
                    if (a > 100) {
                        var hh = hue(r, g, b), c;
                        if (hh.s < 0.25) c = KNIT.white;
                        else if (hh.h < 20 || hh.h >= 300) c = KNIT.red;
                        else if (hh.h < 70) c = KNIT.gold;
                        else if (hh.h < 170) c = KNIT.green;
                        else c = KNIT.sky;
                        var lx = Math.floor(x / s), ly = Math.floor(y / s);
                        var shade = ((lx + (ly >> 1)) % 3 === 0) ? 0.82 : 1;
                        put(i, [c[0] * shade, c[1] * shade, c[2] * shade], 255);
                    }
                } else if (style == 'grey') {
                    // 2023: the colour drained out, but light and solid
                    if (a > 100) {
                        var gr = (r * 0.3 + g * 0.59 + b * 0.11) * 0.5 + 120;
                        put(i, [gr, gr, gr + 6], 255);
                    }
                }
            }
        }
        d.set(out);
        return img;
    }

    /**
     * Restyle one rendered unicorn frame for a year: mane, tail and horn in
     * the year's colours, the sprite's own top hat taken off (the year's hat
     * goes on in its place). Returns the old hat's box in device pixels, or null.
     */
    function restyleUnicorn(img, w, h, dress, s) {
        var d = img.data, i, x, y, hat = null;
        var isPlum = function (o) { return d[o + 3] > 60 && family(d[o], d[o + 1], d[o + 2]) === 0; };
        if (dress.wear) {
            // the hat is the topmost plum in the front half (the tail is plum too,
            // at the back); it is at most 6 sprite pixels tall, brim included
            var top = -1;
            for (y = 0; y < h * 0.6 && top < 0; y++) {
                for (x = Math.floor(w * 0.5); x < w; x++) if (isPlum((y * w + x) * 4)) { top = y; break; }
            }
            if (top >= 0) {
                for (y = top; y < Math.min(h, top + 6 * s); y++) {
                    for (x = Math.floor(w * 0.5); x < w; x++) {
                        if (!isPlum((y * w + x) * 4)) continue;
                        if (!hat) hat = { x0: x, y0: y, x1: x, y1: y };
                        hat.x0 = Math.min(hat.x0, x); hat.x1 = Math.max(hat.x1, x); hat.y1 = Math.max(hat.y1, y);
                    }
                }
            }
            if (hat) { // take it off (its band too)
                for (y = hat.y0; y <= hat.y1; y++) for (x = hat.x0; x <= hat.x1; x++) d[(y * w + x) * 4 + 3] = 0;
            }
        }
        var ramp = dress.mane ? dress.mane.map(hexRgb) : null;
        for (i = 0; i < d.length; i += 4) {
            if (d[i + 3] < 20) continue;
            if (dress.grey) {
                var gr = d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11;
                d[i] = d[i + 1] = d[i + 2] = gr * 0.8 + 30;
                continue;
            }
            var f = family(d[i], d[i + 1], d[i + 2]);
            if (ramp && f >= 0 && f <= 2) { // plum -> dark, red -> mid, peach -> light
                var c = ramp[f];
                d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2];
            }
        }
        return hat;
    }

    /**
     * The leap. The engine keeps the standing frame in the air; with the look
     * on, the unicorn leaps instead: its legs are drawn again (rising: forelegs
     * tucked, hind legs stretched back; near the top: all four tucked;
     * falling: forelegs reaching for the ground, hind legs tucked) and its body
     * tilts with the jump, column by column, in whole pixels. Drawing only: the
     * engine's position, timing and collision boxes are untouched.
     *
     * img is a rendered standing frame (s device pixels per sprite pixel), the
     * sprite's top left at (ox, oy) sprite pixels. Coordinates below are the
     * 74x46 sprite's: hips at about (31, 34), shoulders at about (53, 34).
     */
    var LEGS = {
        //        near hind              far hind               near fore                     far fore
        up:   [[[31, 34], [23, 41]], [[34, 34], [27, 42]], [[54, 34], [59, 37], [56, 41]], [[51, 34], [56, 38], [53, 41]]],
        top:  [[[31, 34], [36, 38], [32, 41]], [[34, 34], [39, 38], [35, 41]], [[54, 34], [59, 37], [56, 41]], [[51, 34], [56, 38], [53, 41]]],
        down: [[[31, 34], [36, 38], [32, 41]], [[34, 34], [39, 38], [35, 41]], [[54, 34], [62, 42]], [[51, 34], [58, 43]]]
    };
    var TILT = { up: 0.08, top: 0, down: -0.06 }; // how far the front rises, in sprite pixels per pixel forward
    function leap(img, w, h, s, ox, oy, pose) {
        var d = img.data;
        function at(lx, ly) { return ((oy + ly) * s * w + (ox + lx) * s) * 4; }
        function px(lx, ly) { var o = at(lx, ly); return [d[o], d[o + 1], d[o + 2], d[o + 3]]; }
        function put(lx, ly, c) {
            for (var yy = 0; yy < s; yy++) {
                for (var xx = 0; xx < s; xx++) {
                    var o = (((oy + ly) * s + yy) * w + (ox + lx) * s + xx) * 4;
                    if (o < 0 || o >= d.length) continue;
                    d[o] = c[0]; d[o + 1] = c[1]; d[o + 2] = c[2]; d[o + 3] = c[3];
                }
            }
        }
        // the sprite's own colours: coat, the shaded far side, hooves
        var coat = px(40, 25), far = px(38, 32), hoof = px(52, 44);
        if (coat[3] < 100 || far[3] < 100) return false; // not the frame we know: leave it standing
        if (hoof[3] < 100) hoof = [90, 190, 235, 255];
        streamTail(d, w, h, s, ox, oy, put, pose);
        // the legs go (everything under the belly; the tail is done)
        for (var ly = 35; ly < 46; ly++) for (var lx = 27; lx < 65; lx++) put(lx, ly, [0, 0, 0, 0]);
        function limb(pts, col) {
            for (var i = 0; i + 1 < pts.length; i++) {
                var a = pts[i], b = pts[i + 1], n = Math.max(Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1]));
                for (var t = 0; t <= n; t++) {
                    var x = Math.round(a[0] + (b[0] - a[0]) * t / n), y = Math.round(a[1] + (b[1] - a[1]) * t / n);
                    put(x, y, col); put(x + 1, y, col); put(x, y + 1, col); put(x + 1, y + 1, col);
                }
            }
            var e = pts[pts.length - 1];
            put(e[0], e[1] + 1, hoof); put(e[0] + 1, e[1] + 1, hoof);
        }
        var L = LEGS[pose];
        limb(L[1], far); limb(L[3], far);    // the far legs first, in the shade
        limb(L[0], coat); limb(L[2], coat);  // then the near ones
        return true;
    }
    /**
     * In the air the tail streams out behind: its coloured pixels (everything
     * saturated left of the rump) are turned about the root, from hanging
     * down to nearly level, and laid back only where nothing else is drawn.
     */
    var TAIL_TURN = { up: 0.7, top: 0.62, down: 0.5 }; // radians, raised from hanging
    var TAIL_ROOT = [25, 21], TAIL_MAX_X = 26, TAIL_MIN_Y = 17, TAIL_UNDER = 34;
    function streamTail(d, w, h, s, ox, oy, put, pose) {
        var a = TAIL_TURN[pose];
        if (!a) return;
        var SW = TAIL_MAX_X + 1, SH = 46, map = new Array(SW * SH), any = false;
        for (var ly = TAIL_MIN_Y; ly < SH; ly++) {
            for (var lx = 0; lx < SW; lx++) {
                var o = ((oy + ly) * s * w + (ox + lx) * s) * 4;
                if (o < 0 || o + 3 >= d.length || d[o + 3] < 100) continue;
                var mx = Math.max(d[o], d[o + 1], d[o + 2]), mn = Math.min(d[o], d[o + 1], d[o + 2]);
                // the white coat and grey shading stay, except under the belly,
                // where only the hanging tail (and the back of a hind leg) is
                var under = ly >= TAIL_UNDER;
                if (mx - mn < 20 && !under) continue;
                if (mx - mn >= 20) map[ly * SW + lx] = [d[o], d[o + 1], d[o + 2], d[o + 3]];
                put(lx, ly, [0, 0, 0, 0]);
                any = true;
            }
        }
        if (!any) return;
        var ca = Math.cos(a), sa = Math.sin(a), rx = TAIL_ROOT[0], ry = TAIL_ROOT[1];
        for (var y = 4; y < SH; y++) {
            for (var x = -ox; x < SW; x++) {
                // where this pixel was before the turn
                var dx = x - rx, dy = y - ry;
                var sx = Math.round(rx + dx * ca + dy * sa), sy = Math.round(ry - dx * sa + dy * ca);
                if (sx < 0 || sx >= SW || sy < 0 || sy >= SH) continue;
                var c = map[sy * SW + sx];
                if (!c) continue;
                var o2 = ((oy + y) * s * w + (ox + x) * s) * 4;
                if (o2 >= 0 && o2 + 3 < d.length && d[o2 + 3] >= 100) continue; // never over the body
                put(x, y, c);
            }
        }
    }

    /** The tilt: every sprite column moved up or down a whole number of pixels. */
    function tilt(img, w, h, s, ox, pose) {
        var k = TILT[pose];
        if (!k) return;
        var d = img.data, col = new Uint8ClampedArray(h * 4);
        for (var x = 0; x < w; x++) {
            var lx = Math.floor(x / s) - ox;
            var dy = Math.round((lx - 37) * k) * s; // the column moves up by this many device pixels
            if (!dy) continue;
            for (var y = 0; y < h; y++) { var o = (y * w + x) * 4; col.set(d.subarray(o, o + 4), y * 4); }
            for (y = 0; y < h; y++) {
                var src = y + dy, o2 = (y * w + x) * 4;
                if (src < 0 || src >= h) { d[o2 + 3] = 0; continue; }
                d[o2] = col[src * 4]; d[o2 + 1] = col[src * 4 + 1]; d[o2 + 2] = col[src * 4 + 2]; d[o2 + 3] = col[src * 4 + 3];
            }
        }
    }

    // ---------------------------------------------------------------- the mod
    root.HatDash.registerMod({
        id: 'time-machine',
        name: 'Through the years',
        description: 'The default look: every Winter Bash from 2011 to 2022 in turn, a new year every 150 points. Switch it off (the Look button) for the plain 2020 look.',
        author: 'Hat Dash',
        gameplay: false,
        eras: ERAS,
        setup: function (game) {
            if (game.headless || !root.document) return;
            var doc = root.document;
            var Obstacle = game.internals && game.internals.Obstacle;

            function canvas(w, h) {
                var c = doc.createElement('canvas');
                c.width = w; c.height = h;
                return c;
            }

            // ---- layers, built lazily per era
            // k = device pixels per logical pixel of the game canvas (1 at
            // Normal on a plain screen, 3 at Large on a 1800px one...). The
            // layers are painted at that resolution: the painters keep their
            // 600x150 coordinates, the context is scaled.
            function layers(era, k) {
                k = k || era._k || 1;
                if (era._sky && era._k === k) return era;
                era._k = k;
                var ru = rules(era);
                // the sky and everything far away: squeezed a little so its
                // horizon is the top of the lane, clipped there
                era._sky = canvas(W * k, H * k);
                var c = era._sky.getContext('2d');
                c.scale(k, k);
                c.save();
                c.beginPath(); c.rect(0, 0, W, LANE_TOP); c.clip();
                c.scale(1, LANE_TOP / GROUND);
                era.paintSky(toned(c, era));
                c.restore();
                // the lane (rule 3): a plain band with one edge line
                var g = c.createLinearGradient(0, LANE_TOP, 0, H);
                g.addColorStop(0, ru.lane[0]); g.addColorStop(1, ru.lane[1]);
                c.fillStyle = g;
                c.fillRect(0, LANE_TOP, W, H - LANE_TOP);
                c.fillStyle = ru.lane[2];
                c.globalAlpha = 0.6;
                c.fillRect(0, LANE_TOP, W, 1);
                c.globalAlpha = 1;
                era._mid = null;
                if (era.paintMid) {
                    // the scrolling strip: smaller, standing on the horizon
                    era._mid = canvas(Math.round(MID_W * k), LANE_TOP * k);
                    c = era._mid.getContext('2d');
                    c.scale(k, k);
                    c.translate(0, LANE_TOP - MID_BASE * MID_SCALE);
                    c.scale(MID_SCALE, MID_SCALE);
                    era.paintMid(toned(c, era));
                }
                return era;
            }

            // the 2020 night mode inverts the whole canvas every 700 points; every
            // year here has its own sky (some of them night already), so while
            // the look is on the canvas is not inverted (drawing only)
            function markBody() {
                try { if (doc.body) doc.body.classList.toggle('hd-tm-on', active !== false); } catch (e) { }
            }
            try {
                if (game.Runner.addStyles) game.Runner.addStyles('body.hd-tm-on.inverted .runner-canvas{filter:none}');
            } catch (e) { }
            markBody();

            var work = canvas(W, H);
            var wctx = work.getContext('2d');
            var workK = 1;
            function scaleOf(ctx) {
                var cw = ctx && ctx.canvas && ctx.canvas.width;
                return cw > W ? Math.max(1, Math.round(cw / W)) : 1;
            }
            function fitWork(k) {
                if (workK === k && work.width == W * k) return;
                workK = k;
                work.width = W * k; work.height = H * k;
                wctx.setTransform(k, 0, 0, k, 0, 0);
            }

            // ---- state
            var cur = 0, prev = -1, fade = 0, caption = 0, panelEra = -1;
            var flakes = [];
            var tick = 0;
            var active = true;           // false: the page's Look switch says "2020 original" (nothing drawn)
            // prefers-reduced-motion: snow and stars stand still, years cut instead of fading
            var calmQuery = root.matchMedia ? root.matchMedia('(prefers-reduced-motion: reduce)') : null;
            function calm() { return !!(calmQuery && calmQuery.matches); }

            // ---- unlocks, start year, tour (all cosmetic: score and course never change)
            var HD = root.HatDash;
            function sget(key, fb) { try { return HD.store ? HD.store.get(key, fb) : fb; } catch (e) { return fb; } }
            function sset(key, v) { try { if (HD.store) HD.store.set(key, v); } catch (e) { } }
            var unlocked = sget('years', {});
            if (!unlocked || typeof unlocked != 'object' || unlocked.length != null) unlocked = {};
            var tour = false;            // not persisted: a tour is a one-off preview
            var startEra = 0;            // index into ERAS the next run starts in
            var lastRunner = null;
            var reached = -1;            // the era the current (or last) run is (or was) in

            function isUnlocked(i) { return i === 0 || !!unlocked[ERAS[i].year]; }
            function eraIndexOfYear(y) {
                for (var i = 0; i < ERAS.length; i++) if (ERAS[i].year === y) return i;
                return -1;
            }
            (function () {
                var i = eraIndexOfYear(sget('yearStart', 0));
                if (i > 0 && isUnlocked(i)) startEra = i;
            })();

            // for the WAYBACK cheat code (play/js/cheats.js): the year shown at a
            // score, counted from the start year picked. null on the tour, where
            // the year goes by time and a score jump does not move it.
            HD.timeMachine = {
                yearAtScore: function (score) {
                    if (tour) return null;
                    return ERAS[(startEra + Math.floor(score / ERA_POINTS)) % ERAS.length].year;
                },
                eraPoints: ERA_POINTS,
                active: true,
                // the page's Look switch (play/js/hatdash.js). Drawing only, so
                // it is safe at any moment, mid-run included.
                setActive: function (on) {
                    active = HD.timeMachine.active = !!on;
                    markBody();
                    if (panelBox) panelBox.style.display = active ? '' : 'none';
                    if (active) {
                        var r = lastRunner;
                        if (r && r.runActive) {
                            var steps = tour ? Math.floor((r.tick || 0) / TOUR_TICKS)
                                : Math.floor(r.distanceMeter.getActualDistance(Math.ceil(r.distanceRan)) / ERA_POINTS);
                            setEra((startEra + steps) % ERAS.length, true);
                        }
                    }
                    repaintStill();
                },
                // for screenshots, docs and checking an era by eye: show a year now
                // (drawing only; the next run starts where the picker says)
                showYear: function (year) {
                    var i = eraIndexOfYear(year);
                    if (i < 0) return false;
                    setEra(i, true);
                    caption = 0;
                    repaintStill();
                    return true;
                },
                // the readability rules, as numbers (see the top of this file)
                audit: function () { return audit(); },
                // for a "carry on where I stopped" mode: start the next run in
                // this year, as the picker would. Only a year the player has
                // unlocked (2011 always is); false otherwise.
                setStartYear: function (year) {
                    var i = eraIndexOfYear(+year);
                    if (i < 0 || !isUnlocked(i)) return false;
                    chooseStart(i);
                    return true;
                },
                // the year the current run is in, or the last run was in when
                // it ended: { index, year }, or null before the first run
                yearReached: function () {
                    return reached < 0 ? null : { index: reached, year: ERAS[reached].year };
                },
                isUnlocked: function (year) { var i = eraIndexOfYear(+year); return i >= 0 && isUnlocked(i); }
            };

            function unlock(i) {
                if (isUnlocked(i)) return;
                unlocked[ERAS[i].year] = Date.now();
                sset('years', unlocked);
                try { if (HD.toast) HD.toast('Unlocked: Winter Bash ' + ERAS[i].year, { kind: 'hat' }); } catch (e) { }
                renderPicker();
            }

            function spawn(era) {
                flakes = [];
                var p = era.particles;
                if (!p) return;
                for (var i = 0; i < p.n; i++) {
                    flakes.push({
                        x: Math.random() * W, y: Math.random() * GROUND,
                        v: 0.2 + Math.random() * 0.5, z: 0.3 + Math.random() * 0.7,
                        c: p.kind == 'confetti' ? ['#ffffff', '#33bbee', '#ffbb55', '#88eebb'][i % 4] : p.color,
                        ph: Math.random() * 6.28
                    });
                }
            }

            function drawParticles(c, era, r, frozen) {
                var p = era.particles;
                if (!p) return;
                var still = frozen || calm(); // reduced motion: the snow hangs in the air, the stars do not twinkle
                var drift = r.activated && !r.crashed && !still ? r.currentSpeed * 0.15 : 0;
                for (var i = 0; i < flakes.length; i++) {
                    var f = flakes[i];
                    if (p.kind == 'stars') {
                        c.globalAlpha = still ? 0.7 : 0.4 + 0.6 * Math.abs(Math.sin(f.ph + tick * 0.03));
                        c.fillStyle = f.c;
                        c.fillRect(Math.round(f.x), Math.round(f.y * 0.55), 1, 1);
                        if (i % 6 == 0) {
                            c.fillRect(Math.round(f.x) - 1, Math.round(f.y * 0.55), 3, 1);
                            c.fillRect(Math.round(f.x), Math.round(f.y * 0.55) - 1, 1, 3);
                        }
                        f.x -= drift * 0.05;
                        if (f.x < 0) f.x += W;
                        continue;
                    }
                    if (!still) {
                        f.y += f.v * (p.kind == 'flake' ? 0.6 : 1);
                        f.x -= drift * f.z + Math.sin(f.ph + tick * 0.02) * 0.2;
                    }
                    if (f.y > GROUND) { f.y = -4; f.x = Math.random() * W; }
                    if (f.x < -6) f.x += W + 12;
                    c.globalAlpha = 1;
                    if (p.kind == 'flake') {
                        flake(c, Math.round(f.x), Math.round(f.y), f.z > 0.7 ? 3 : 2, f.c);
                    } else if (p.kind == 'confetti') {
                        c.fillStyle = f.c;
                        c.fillRect(Math.round(f.x), Math.round(f.y), 2 + (i % 2), 2);
                    } else {
                        c.fillStyle = f.c;
                        var s = f.z > 0.75 ? 2 : 1;
                        c.fillRect(Math.round(f.x), Math.round(f.y), s, s);
                    }
                }
                c.globalAlpha = 1;
            }

            function drawEra(c, era, alpha, r) {
                layers(era, workK);
                c.globalAlpha = alpha;
                c.drawImage(era._sky, 0, 0, W, H);
                if (era._mid) {
                    // whole device pixels, so the strip never shimmers
                    var off = Math.round(((r.distanceRan || 0) * (era.midSpeed || 0.2)) % MID_W * workK) / workK;
                    for (var x = -off; x < W; x += MID_W) c.drawImage(era._mid, x, 0, MID_W, LANE_TOP);
                }
                c.globalAlpha = 1;
            }

            /**
             * "GAME OVER" and the restart button, drawn in code on a plate of
             * their own: the sprite's grey letters were lost in most skies.
             * (Same place and size as the engine's, which this covers.)
             */
            function drawGameOver(ctx, era) {
                var dark = rules(era).dark;
                ctx.save();
                ctx.globalAlpha = 1;
                ctx.globalCompositeOperation = 'source-over';
                ctx.fillStyle = dark ? '#ffffff' : '#1c1530'; // opaque: the engine's grey letters are under it
                roundRect(ctx, 192, 30, 216, 84, 8);
                ctx.fill();
                ctx.fillStyle = dark ? '#1c1530' : '#ffffff';
                ctx.textAlign = 'center';
                ctx.font = 'bold 17px Arial, Helvetica, sans-serif';
                var word = 'GAME OVER', step = 17, x0 = 300 - step * (word.length - 1) / 2;
                for (var i = 0; i < word.length; i++) ctx.fillText(word.charAt(i), x0 + i * step, 53);
                // restart: a round arrow on a button
                ctx.fillStyle = dark ? '#1c1530' : '#ffffff';
                roundRect(ctx, 282, 68, 36, 32, 6);
                ctx.fill();
                ctx.strokeStyle = dark ? '#ffffff' : '#1c1530';
                ctx.lineWidth = 3;
                ctx.lineCap = 'round';
                ctx.beginPath();
                ctx.arc(300, 84, 8, -0.2 * Math.PI, 1.45 * Math.PI);
                ctx.stroke();
                ctx.fillStyle = ctx.strokeStyle;
                ctx.beginPath();
                ctx.moveTo(303, 72); ctx.lineTo(311, 77.5); ctx.lineTo(303, 82);
                ctx.fill();
                ctx.restore();
            }
            function roundRect(ctx, x, y, w, h, r) {
                ctx.beginPath();
                ctx.moveTo(x + r, y);
                ctx.arcTo(x + w, y, x + w, y + h, r);
                ctx.arcTo(x + w, y + h, x, y + h, r);
                ctx.arcTo(x, y + h, x, y, r);
                ctx.arcTo(x, y, x + w, y, r);
                ctx.closePath();
            }

            /**
             * The year banner: every change of year (and the start of a run)
             * puts the year in big type at the top of the sky, with its name
             * under it, for about 3.5 seconds. It keeps to the middle of the
             * top edge (x 200 to 400, above y 50): the score and high score
             * are to its right, nine-lives' hearts and the cheat tag to its
             * left, and pennants fly from y 50 down. It is gone the moment the
             * run crashes, so GAME OVER is never under it. (The look itself
             * is in the panel under the game.)
             */
            var BANNER_W = 200;
            function drawCaption(ctx, era) {
                var a = calm() ? 1 : Math.min(1, caption / 30, (CAPTION_TICKS - caption + 1) / 12);
                var big = String(era.year == 2023 ? 'Sept 2023' : era.year);
                // the 600px world is shown ~330px wide on a phone: bigger type there
                var cw = ctx.canvas && ctx.canvas.clientWidth, phone = cw > 0 && cw < 500;
                var line = (tour ? 'TOUR: ' : '') + (era.caption || era.title);
                ctx.save();
                ctx.globalAlpha = a;
                var yearSize = phone ? 24 : 20, size = phone ? 13 : 10;
                var bh = yearSize + size + 10, bx = 300 - BANNER_W / 2;
                ctx.fillStyle = era.dark ? 'rgba(247,247,247,0.92)' : 'rgba(30,30,40,0.85)';
                ctx.fillRect(bx, 3, BANNER_W, bh);
                ctx.fillStyle = (era.dress && era.dress.mane) ? era.dress.mane[1] : '#8a2857';
                ctx.fillRect(bx, 3 + bh - 3, BANNER_W, 3);
                ctx.fillStyle = era.dark ? '#1d1d2a' : '#ffffff';
                ctx.textAlign = 'center';
                ctx.font = 'bold ' + yearSize + 'px Georgia, serif';
                ctx.fillText(big, 300, 3 + yearSize);
                ctx.font = 'bold ' + size + 'px Arial, sans-serif';
                ctx.fillText(line, 300, 3 + yearSize + size + 2, BANNER_W - 10);
                ctx.restore();
            }

            function setEra(i, instant) {
                if (i === cur && !instant) return;
                prev = instant ? -1 : cur;
                cur = i;
                fade = instant || calm() ? 0 : FADE_TICKS;
                caption = CAPTION_TICKS;
                layers(ERAS[cur]);
                layers(ERAS[(cur + 1) % ERAS.length]); // warm the next one now
                spawn(ERAS[cur]);
                updatePanel();
            }

            game.on('beginRun', function (r) { lastRunner = r; setEra(startEra, true); reached = startEra; });

            /** A run the autopilot plays (mods/autopilot.js is on): it unlocks nothing. */
            function botRun() {
                var on = HD.enabledMods;
                return !!(HD.botRunning || (on && on.indexOf && on.indexOf('autopilot') >= 0));
            }

            game.on('draw', function (ctx, r) {
                tick++;
                lastRunner = r;
                if (!active) return;
                if (r.runActive) {
                    // steps since the start year: by score, or by time on the tour
                    var steps = tour ? Math.floor((r.tick || 0) / TOUR_TICKS)
                        : Math.floor(r.distanceMeter.getActualDistance(Math.ceil(r.distanceRan)) / ERA_POINTS);
                    var want = (startEra + steps) % ERAS.length;
                    if (want !== cur) setEra(want);
                    reached = cur;
                    // the tour is a preview, the bot is not you, practice (Continue)
                    // starts mid-course, and a run with a cheat code or a museum
                    // exhibit earns nothing: none of them grants start years
                    // (HatDash.runCounts() is the page's own verdict on a run)
                    var counts = !HD.runCounts || HD.runCounts();
                    if (counts && !tour && !botRun() && !HD.tainted && !r.banned) unlock(cur);
                }
                paint(ctx, r, false);
            });

            // a standing picture drawn again (the canvas changed size, the look
            // was switched): the same frame, nothing advanced
            game.on('repaint', function (ctx, r) {
                lastRunner = r;
                if (active) paint(ctx, r, true);
            });

            function paint(ctx, r, still) {
                var era = ERAS[cur];
                fitWork(scaleOf(ctx));
                wctx.clearRect(0, 0, W, H);
                if (fade > 0 && prev >= 0) {
                    drawEra(wctx, ERAS[prev], 1, r);
                    drawEra(wctx, era, 1 - fade / FADE_TICKS, r);
                    if (!still) fade--;
                } else {
                    drawEra(wctx, era, 1, r);
                }
                drawParticles(wctx, era, r, still);

                ctx.save();
                // whatever drew before us may have left a globalAlpha set
                // (the scenery came out see-through on some frames)
                ctx.globalAlpha = 1;
                ctx.globalCompositeOperation = 'destination-over';
                ctx.imageSmoothingEnabled = false;
                ctx.drawImage(work, 0, 0, W, H);
                ctx.restore();

                if (r.crashed) drawGameOver(ctx, era);
                if (r.crashed) caption = 0; // GAME OVER is never under the banner
                if (caption > 0 && r.activated) {
                    drawCaption(ctx, era);
                    if (!still) caption--;
                }
            }

            // the start screen has the year's scenery too (the engine only
            // draws the unicorn there), and so does a standing picture when
            // the look is switched
            function repaintStill() {
                var r = lastRunner || (game.Runner && game.Runner.instance_);
                try { if (r && !r.playing && r.repaint) r.repaint(); } catch (e) { }
            }
            game.on('ready', function () { setTimeout(repaintStill, 0); });

            // ---- hat stacks, restyled per era
            var cache = {};
            var styleBroken = false;
            var OB_PAD = 2; // room around a stack for its outline
            if (Obstacle && Obstacle.prototype && Obstacle.prototype.draw) {
                var origDraw = Obstacle.prototype.draw;
                Obstacle.prototype.draw = function () {
                    var era = ERAS[cur];
                    var tc = this.typeConfig;
                    var cactus = tc && /^CACTUS/.test(tc.type);
                    // stacks get the year's colours and style; pennants the colours (and the grey of 2023)
                    var style = cactus ? era.hatStyle : era.hatStyle == 'grey' ? 'grey' : null;
                    var colors = era.dress && era.dress.hatColors;
                    // (every year goes through here, 2020 included: the ink outline is rule 1)
                    if (!active || styleBroken || !tc || tc.draw || !(cactus || tc.type == 'PTERODACTYL') || !this.canvasCtx) {
                        return origDraw.apply(this, arguments);
                    }
                    var w = tc.width * this.size + 2 * OB_PAD, h = tc.height + 2 * OB_PAD;
                    var s = scaleOf(this.canvasCtx);
                    var key = tc.type + '|' + this.size + '|' + (this.currentFrame || 0) + '|' + era.year + '|' + s + '|' + w + 'x' + h;
                    var img = cache[key];
                    if (!img) {
                        img = canvas(w * s, h * s);
                        var oc = img.getContext('2d');
                        oc.imageSmoothingEnabled = false;
                        oc.scale(s, s);
                        var saveCtx = this.canvasCtx, sx = this.xPos, sy = this.yPos;
                        this.canvasCtx = oc; this.xPos = OB_PAD; this.yPos = OB_PAD;
                        try {
                            origDraw.apply(this, arguments);
                        } finally {
                            this.canvasCtx = saveCtx; this.xPos = sx; this.yPos = sy;
                        }
                        try {
                            var data = oc.getImageData(0, 0, w * s, h * s);
                            if (style || colors) restyle(data, w * s, h * s, style, s, colors);
                            oc.putImageData(outline(data, w * s, h * s, s, rules(era).ink), 0, 0);
                        } catch (e) {
                            styleBroken = true; // e.g. a tainted canvas when opened from file://
                            return origDraw.apply(this, arguments);
                        }
                        cache[key] = img;
                    }
                    var ctx = this.canvasCtx;
                    var smooth = ctx.imageSmoothingEnabled;
                    ctx.imageSmoothingEnabled = false;
                    ctx.drawImage(img, this.xPos - OB_PAD, this.yPos - OB_PAD, w, h);
                    ctx.imageSmoothingEnabled = smooth;
                };
            }

            // ---- the unicorn, dressed for the year (drawn only: the hitbox is the engine's)
            var Trex = game.internals && game.internals.Trex;
            var tcache = {}, trexBroken = false;
            var PAD_X = 6, PAD_TOP = 14, PAD_BOTTOM = 6; // room for a taller hat than the sprite's, a tilted leap, and the outline
            if (Trex && Trex.prototype && Trex.prototype.draw) {
                var origTrexDraw = Trex.prototype.draw;
                Trex.prototype.draw = function (x, y) {
                    var dress = ERAS[cur].dress || {};
                    var crashed = Trex.status && this.status == Trex.status.CRASHED;
                    if (!active || trexBroken || !this.canvasCtx) {
                        return origTrexDraw.apply(this, arguments);
                    }
                    // the crash is a freeze frame: the unicorn keeps the frame and
                    // pose it had at the moment it hit (drawn only; the engine's
                    // own state is left exactly as its draw() would leave it)
                    var froze = crashed && this.tmLast;
                    if (crashed && this.ducking) this.xPos++; // what the engine's draw() does to a ducking crash
                    if (froze) { x = froze.x; y = froze.y; }
                    else if (!crashed) this.tmLast = { x: x, y: y, ducking: !!this.ducking, pose: '' };
                    var ducking = froze ? froze.ducking : this.ducking && !crashed;
                    var w = ducking ? this.config.WIDTH_DUCK : this.config.WIDTH, h = this.config.HEIGHT;
                    var s = scaleOf(this.canvasCtx);
                    // in the air: the leap (see leap()), rising, near the top or falling
                    var pose = froze ? froze.pose : this.jumping && !ducking && !crashed ?
                        (this.speedDrop || this.jumpVelocity > 2 ? 'down' : this.jumpVelocity < -2 ? 'up' : 'top') : '';
                    if (!crashed) this.tmLast.pose = pose;
                    var key = ERAS[cur].year + '|' + x + '|' + y + '|' + (ducking ? 1 : 0) + '|' + s + '|' + pose + (crashed && !froze ? '|x' : '');
                    var img = tcache[key];
                    if (!img) {
                        var cw = w + 2 * PAD_X, ch = h + PAD_TOP + PAD_BOTTOM;
                        img = canvas(cw * s, ch * s);
                        var oc = img.getContext('2d');
                        oc.imageSmoothingEnabled = false;
                        oc.scale(s, s);
                        var saveCtx = this.canvasCtx, sx = this.xPos, sy = this.yPos, st = this.status, sd = this.ducking;
                        this.canvasCtx = oc; this.xPos = PAD_X; this.yPos = PAD_TOP;
                        // (a frozen frame is drawn as the live one was: not crashed, ducking as it was)
                        if (crashed) { this.status = froze ? Trex.status.RUNNING : st; this.ducking = froze ? froze.ducking : false; }
                        try {
                            origTrexDraw.call(this, x, y);
                        } finally {
                            this.canvasCtx = saveCtx; this.xPos = sx; this.yPos = sy; this.status = st; this.ducking = sd;
                        }
                        try {
                            var data = oc.getImageData(0, 0, cw * s, ch * s);
                            if (pose && !leap(data, cw * s, ch * s, s, PAD_X, PAD_TOP, pose)) pose = '';
                            var hat = restyleUnicorn(data, cw * s, ch * s, dress, s);
                            oc.putImageData(data, 0, 0);
                            if (hat && dress.wear) {
                                // the year's hat, centred where the sprite's hat was, on its brim
                                dress.wear(oc, Math.round((hat.x0 + hat.x1 + 1) / 2 / s), Math.round((hat.y1 + 1) / s));
                            }
                            // rule 1: the ink outline, around the unicorn and its hat together
                            data = oc.getImageData(0, 0, cw * s, ch * s);
                            if (pose) tilt(data, cw * s, ch * s, s, PAD_X, pose);
                            oc.putImageData(outline(data, cw * s, ch * s, s, rules(ERAS[cur]).ink), 0, 0);
                        } catch (e) {
                            trexBroken = true;
                            return origTrexDraw.apply(this, arguments);
                        }
                        tcache[key] = img;
                    }
                    var ctx = this.canvasCtx;
                    var smooth = ctx.imageSmoothingEnabled;
                    ctx.imageSmoothingEnabled = false;
                    ctx.drawImage(img, this.xPos - PAD_X, this.yPos - PAD_TOP, w + 2 * PAD_X, h + PAD_TOP + PAD_BOTTOM);
                    ctx.imageSmoothingEnabled = smooth;
                };
            }

            // ---- the panel
            var HatDash = root.HatDash;
            var panel = null, panelBox = null;
            function el(tag, text, style) {
                var e = doc.createElement(tag);
                if (text != null) e.textContent = text;
                if (style) for (var k in style) e.style[k] = style[k];
                return e;
            }
            if (HatDash.addPanel) {
                try {
                    var body = HatDash.addPanel('Through the years');
                    panelBox = body.parentNode;
                    panel = {
                        head: el('p', '', { fontWeight: 'bold', fontSize: '16px', margin: '0 0 2px' }),
                        look: el('p', '', { fontStyle: 'italic', margin: '0 0 6px', color: 'var(--muted)' }),
                        lore: el('p', '', { margin: '0 0 6px' }),
                        hats: el('ul', null, { margin: '0 0 6px', paddingLeft: '20px' }),
                        foot: el('p', '', { fontSize: '13px', color: 'var(--muted)', margin: '0' }),
                        pickLabel: el('p', 'Start the next run in:', { fontWeight: 'bold', margin: '12px 0 6px' }),
                        chips: el('div', null, { display: 'flex', flexWrap: 'wrap', gap: '6px', margin: '0 0 6px' }),
                        pickNote: el('p', 'Only the scenery changes. Your score counts as usual.',
                            { fontSize: '13px', color: 'var(--muted)', margin: '0 0 10px' }),
                        tourBtn: el('button', '', { minHeight: '40px', margin: '0 0 6px' })
                    };
                    panel.head.setAttribute('aria-live', 'polite');
                    panel.tourBtn.type = 'button';
                    panel.tourBtn.addEventListener('click', function () {
                        tour = !tour;
                        if (panel.tourBtn.blur) panel.tourBtn.blur();
                        if (lastRunner && lastRunner.runActive) {
                            // re-derive the era now rather than at the next step boundary
                            var steps = tour ? Math.floor((lastRunner.tick || 0) / TOUR_TICKS)
                                : Math.floor(lastRunner.distanceMeter.getActualDistance(Math.ceil(lastRunner.distanceRan)) / ERA_POINTS);
                            setEra((startEra + steps) % ERAS.length);
                        }
                        caption = CAPTION_TICKS;
                        renderPicker();
                    });
                    body.appendChild(panel.head);
                    body.appendChild(panel.look);
                    body.appendChild(panel.lore);
                    body.appendChild(panel.hats);
                    body.appendChild(panel.foot);
                    body.appendChild(panel.pickLabel);
                    body.appendChild(panel.chips);
                    body.appendChild(panel.pickNote);
                    body.appendChild(panel.tourBtn);
                } catch (e) { panel = null; }
            }

            function chip(label, selected, disabled, title) {
                var b = el('button', label, { minHeight: '40px', minWidth: '56px', opacity: disabled ? '0.55' : '1' });
                b.type = 'button';
                if (selected) b.className = 'btn-primary';
                if (disabled) { b.disabled = true; b.setAttribute('aria-disabled', 'true'); }
                if (title) b.title = title;
                b.setAttribute('aria-pressed', selected ? 'true' : 'false');
                return b;
            }

            function chooseStart(i) {
                startEra = i;
                sset('yearStart', i ? ERAS[i].year : 0);
                var r = lastRunner;
                // outside a run, or in its first second, show it right away
                if (!r || !r.runActive || (r.tick || 0) < 60) { setEra(i, true); caption = 0; repaintStill(); }
                renderPicker();
            }

            function renderPicker() {
                if (!panel) return;
                try {
                    var box = panel.chips;
                    while (box.firstChild) box.removeChild(box.firstChild);
                    var first = chip('Start from the beginning', startEra === 0, false);
                    first.addEventListener('click', function () { first.blur && first.blur(); chooseStart(0); });
                    box.appendChild(first);
                    for (var i = 1; i < ERAS.length; i++) {
                        (function (i) {
                            var yr = ERAS[i].year;
                            if (isUnlocked(i)) {
                                var b = chip(String(yr), startEra === i, false);
                                b.addEventListener('click', function () { b.blur && b.blur(); chooseStart(i); });
                                box.appendChild(b);
                            } else {
                                var pts = i * ERA_POINTS;
                                var l = chip('🔒 ' + yr, false, true, 'Locked: reach ' + pts + ' points');
                                var hint = el('span', 'reach ' + pts + ' points', { display: 'block', fontSize: '11px', fontWeight: 'normal' });
                                l.appendChild(hint);
                                box.appendChild(l);
                            }
                        })(i);
                    }
                    panel.tourBtn.textContent = tour ? 'Tour: on (a new year every 6 seconds). Turn off' : 'Take the tour (a new year every 6 seconds, all years)';
                    panel.tourBtn.setAttribute('aria-pressed', tour ? 'true' : 'false');
                    panel.tourBtn.className = tour ? 'btn-primary' : '';
                } catch (e) { /* cosmetic: never break the game over a button */ }
            }

            function updatePanel() {
                if (!panel || panelEra === cur) return;
                panelEra = cur;
                var era = ERAS[cur];
                panel.head.textContent = era.title.indexOf(String(era.year)) >= 0 ? era.title : era.year + ': ' + era.title;
                panel.look.textContent = era.known ? 'The look: ' + era.look : 'The look: not recovered (the archived site lost its stylesheet), so this era stays plain.';
                panel.lore.textContent = era.lore;
                while (panel.hats.firstChild) panel.hats.removeChild(panel.hats.firstChild);
                for (var i = 0; i < era.hats.length; i++) {
                    var li = el('li');
                    li.appendChild(el('b', era.hats[i][0]));
                    li.appendChild(doc.createTextNode(': ' + era.hats[i][1]));
                    panel.hats.appendChild(li);
                }
                panel.hats.style.display = era.hats.length ? '' : 'none';
                while (panel.foot.firstChild) panel.foot.removeChild(panel.foot.firstChild);
                var next = ERAS[(cur + 1) % ERAS.length];
                panel.foot.appendChild(doc.createTextNode('Era ' + (cur + 1) + ' of ' + ERAS.length +
                    ', a new year every ' + ERA_POINTS + ' points (next: ' + next.year + '). Sources and more lore: '));
                var a = el('a', 'Winter Bash, year by year');
                a.href = DOC_URL; // reviewed: a constant link to this site's year-by-year page
                a.target = '_blank';
                a.rel = 'noopener noreferrer';
                panel.foot.appendChild(a);
            }

            renderPicker();
            setEra(startEra, true);
            caption = 0; // the caption shows when the run starts
        }
    });
})(typeof self != 'undefined' ? self : this);
