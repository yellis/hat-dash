/*
 * Hat Dash - the unicorn, redrawn as smooth shapes (the game's 52 x 46 sprite, same pose and
 * colours, so a hat placed on its head stays there). No dependencies:
 *
 *     HatUnicorn.draw(ctx)        the unicorn alone, in sprite units (0..52 x 0..46)
 *     HatUnicorn.picture(side)    a square canvas: sky, sand and the unicorn
 */
(function (root) {
    'use strict';
    var INK = '#2f2a3a', COAT = '#f4f4f6', SHADE = '#d9dae0', RED = '#ec5b40', PEACH = '#f5b96e',
        PLUM = '#8a2457', HOOF = '#4aaede';

    /** path commands: [x,y] move, then [x,y] line, [cx,cy,x,y] curve, [c1x,c1y,c2x,c2y,x,y] curve */
    function path(x, p) {
        x.beginPath();
        x.moveTo(p[0][0], p[0][1]);
        for (var i = 1; i < p.length; i++) {
            var s = p[i];
            if (s.length == 2) x.lineTo(s[0], s[1]);
            else if (s.length == 4) x.quadraticCurveTo(s[0], s[1], s[2], s[3]);
            else x.bezierCurveTo(s[0], s[1], s[2], s[3], s[4], s[5]);
        }
        x.closePath();
    }
    function shape(x, fill, p, line) {
        path(x, p);
        x.fillStyle = fill;
        x.fill();
        if (line !== 0) { x.strokeStyle = INK; x.lineWidth = line || 0.55; x.stroke(); }
    }
    function dot(x, fill, cx, cy, r) {
        x.beginPath(); x.arc(cx, cy, r, 0, Math.PI * 2); x.fillStyle = fill; x.fill();
    }

    function draw(x) {
        x.save();
        x.lineJoin = x.lineCap = 'round';
        // tail
        shape(x, PEACH, [[8, 20], [2, 19, 0.5, 25, 0.8, 31], [1, 36, -0.5, 40, 0.5, 44], [4, 42, 4.5, 37, 3.8, 33], [3.5, 28, 5, 24, 9, 24]]);
        shape(x, RED, [[7.5, 20.3], [2.5, 20, 1.2, 26, 1.5, 31], [1.8, 34, 1, 38, 0.8, 41], [2.8, 38, 2.8, 34, 2.6, 30], [2.6, 26, 4, 23, 8, 22.6]], 0);
        shape(x, PLUM, [[7.5, 20.2], [4, 19.4, 2, 21.5, 1.3, 25], [3.5, 22.5, 5, 22, 8, 22]], 0);
        // far legs (in shade)
        shape(x, SHADE, [[13, 29], [17, 30], [13.5, 36, 12.6, 38, 12.8, 44.5], [10.4, 44.5], [10, 37, 10.5, 34, 13, 29]]);
        shape(x, SHADE, [[32, 27], [35.5, 28], [37.5, 31, 40.5, 33, 40.2, 36.5], [40, 39, 38, 41.5, 36.8, 43], [34.8, 41.8], [36.5, 39, 37.6, 37.5, 37.4, 36], [36, 34, 33, 33, 32, 30]]);
        dot(x, HOOF, 11.6, 44.6, 1.25);
        dot(x, HOOF, 35.6, 42.8, 1.25);
        // body, neck and head in one outline
        shape(x, COAT, [[7, 22],
            [9, 18.5, 16, 19, 22, 19.5],                    // back
            [28, 20, 29, 11, 34.5, 8],                      // neck, behind
            [38, 6.2, 42, 7.8, 43, 10],                     // forehead
            [45, 11, 48, 11.5, 47.5, 14],                   // muzzle
            [47, 16.8, 43, 16, 40.5, 15.5],                 // chin
            [37.5, 15.5, 37, 20, 36.2, 25],                 // throat
            [35.8, 28, 34.5, 30, 33.6, 32],                 // chest
            [33.2, 36, 33, 40, 33, 45], [30.4, 45],         // near front leg
            [30.3, 40, 30, 36, 28.5, 33],
            [25, 31.8, 20, 32, 16, 31.5],                   // belly
            [12, 33, 9.5, 36, 8.6, 45], [5.6, 45],          // near hind leg
            [5, 39, 6.5, 35, 6.8, 31],
            [5.6, 28, 5.8, 24, 7, 22]]);
        dot(x, HOOF, 7.1, 45, 1.35);
        dot(x, HOOF, 31.7, 45, 1.35);
        // the soft peach lines of the haunch and shoulder
        x.strokeStyle = PEACH; x.lineWidth = 1.1;
        x.beginPath(); x.moveTo(17, 27.5); x.bezierCurveTo(13, 30, 17, 31.5, 22, 31); x.lineTo(26, 31); x.quadraticCurveTo(28, 31, 27.6, 29); x.stroke();
        x.beginPath(); x.moveTo(15.5, 31.5); x.bezierCurveTo(12, 33, 11, 37, 11, 43); x.stroke();
        // mane
        shape(x, RED, [[34.5, 8], [28, 9, 28, 14, 24, 15], [21, 16, 19.5, 18, 20.5, 22], [22, 20.5, 22.5, 21, 23, 23],
            [23.5, 26, 25, 27.5, 26.5, 26.5], [28, 24, 29, 22, 30.5, 22], [33, 21, 32, 15, 33.5, 12.5], [34, 11, 36, 10, 36, 8.5]]);
        shape(x, PEACH, [[30, 11.5], [26, 14.5, 25, 17, 25.8, 21], [26.5, 24, 25.5, 25, 24.6, 24.5], [23, 22, 22, 18, 24, 16], [26, 15, 27, 13, 30, 11.5]], 0);
        shape(x, PEACH, [[33, 9.5], [29.5, 13, 29, 16, 29.6, 21], [31, 17, 30.5, 13, 33, 9.5]], 0);
        // eye, nostril and mouth
        dot(x, INK, 39.2, 10.6, 1);
        dot(x, '#fff', 39.5, 10.25, 0.32);
        shape(x, '#5a5560', [[44.2, 12.6], [46, 11.6, 47.6, 12.6, 47.3, 14], [46.5, 15.6, 44.5, 15.2, 43.8, 14.4], [43.4, 13.6, 43.6, 13, 44.2, 12.6]], 0);
        dot(x, INK, 45.9, 13, 0.4);
        // horn, striped
        shape(x, PEACH, [[41, 7.6], [51.8, -0.2], [43.8, 10]]);
        x.save();
        path(x, [[41, 7.6], [51.8, -0.2], [43.8, 10]]); x.clip();
        x.strokeStyle = RED; x.lineWidth = 1.3;
        [[43.5, 5.5], [46.3, 3.2], [49, 1]].forEach(function (s) {
            x.beginPath(); x.moveTo(s[0], s[1]); x.lineTo(s[0] + 2.8, s[1] + 3); x.stroke();
        });
        x.restore();
        // its own little top hat
        shape(x, PLUM, [[33.2, 7], [33.4, 2.4], [36, 1.8, 38.8, 2.4], [39, 7]]);
        shape(x, '#bf7062', [[33.3, 5], [38.9, 5], [39, 7], [33.2, 7]], 0);
        shape(x, PLUM, [[32, 7], [36, 6.4, 41, 7], [41.6, 7.6, 41, 8.4], [36, 7.8, 32, 8.4], [31.4, 7.6, 32, 7]]);
        x.restore();
    }

    /** side x side: the scene the Wardrobe starts with (laid out on a 128-unit square) */
    function picture(side) {
        var c = document.createElement('canvas');
        c.width = c.height = side;
        var x = c.getContext('2d');
        x.scale(side / 128, side / 128);
        x.fillStyle = '#bfe4f5'; x.fillRect(0, 0, 128, 128);
        x.fillStyle = '#f3c07b'; x.fillRect(0, 116, 128, 12);
        x.fillStyle = '#e2a95f'; x.fillRect(0, 116, 128, 2);
        x.translate(8, 24);
        x.scale(2, 2);
        draw(x);
        return c;
    }

    root.HatUnicorn = { draw: draw, picture: picture };
})(typeof window != 'undefined' ? window : this);
