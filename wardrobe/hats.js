/*
 * Hat Dash Wardrobe - the hats.
 *
 * Every hat here is drawn from scratch, in code, on a small pixel grid, in the
 * palette of the Hat Dash sprite. They are named after real Winter Bash hats
 * (the names and how they were earned are facts, paraphrased from the
 * community hat lists on Meta Stack Exchange), but the drawings are our own
 * readings of the names. None of Stack Exchange's hat artwork is used.
 *
 * A hat is { id, n: name, y: group, how, k: kind, w, h, a: [ax, ay, aw], d: ops }
 *   w x h  the grid (default 32 x 24). A 1px outline is added around it.
 *   a      ax, ay: the grid point that sits on the head (for 'hat': the
 *          middle of the head opening); aw: how many grid units should span
 *          the "head" width (bigger aw = smaller hat by default).
 *   k      'hat' (default), 'eyes', 'face' or 'neck': where it lands first.
 *   d      drawing ops, in order. Colours are letters from PAL; '.' clears.
 *     ['r', x, y, w, h, c]           rectangle
 *     ['e', cx, cy, rx, ry, c]       filled ellipse (pixel centres inside)
 *     ['p', c, [x0, y0, x1, y1 ..]]  filled polygon (corner coordinates)
 *     ['l', x0, y0, x1, y1, c, t]    line, t px thick
 *     ['d', c, [x, y, x, y ..]]      single pixels
 *     ['tx', x, y, w, h, from, to, mode]  repaint 'from' pixels in a pattern
 *     ['g', cx, cy, r, teeth, c]     cog
 *     ['t', x, y, text, c, scale]    tiny 3x5 digits at 2x (or scale; 'Y' = next new year)
 *   need, secret, hint, play: for hats earned in the game (group 'earned'): the id of
 *          the game hat that unlocks it (play/js/hats.js), whether its name stays
 *          "???" until then, a spoiler-free line for the locked card, and
 *          where "play" should take you to earn it.
 *   sh: 0 turns off the automatic top-light / bottom-shade pass,
 *   ol: 0 turns off the automatic outline.
 *
 * The ops are geometry, drawn smooth (on a 16x finer grid, see raster) rather than as big pixels.
 *
 * Exposes window.HatWardrobe = { PAL, GROUPS, HATS, byId, pixels(h), big(h), bounds(h), ...,
 *   compose(ctx, n, picture, layers), placeOnHead(h, head), UNICORN_HEAD } (a picture wearing hats, as the Wardrobe draws it).
 */
(function (root) {
    'use strict';

    var PAL = {
        k: '#2b2b2b', K: '#3b3540', J: '#5d5566',
        P: '#8a2456', p: '#b23a72', D: '#5e1838',
        O: '#f48024', o: '#c9631a', C: '#f15b3f', c: '#b8402b',
        N: '#f3c07b', n: '#d49a52', T: '#c98a55', B: '#8d5a3b', b: '#5e3a24',
        S: '#5bb5e0', s: '#2f86b5', Q: '#b9e3f5',
        W: '#fbf7ef', w: '#d8d2c8',
        G: '#ffd34d', g: '#d99a1e', Y: '#ffe96b', y: '#e3b62a',
        R: '#d93a30', r: '#a02622',
        E: '#3f9b4a', e: '#276b32', L: '#8fd14f',
        M: '#7fd8a8', U: '#2bbfba',
        V: '#7b5cc4', v: '#c9b8e8', X: '#33296e',
        I: '#ff8fb8', i: '#ffd0e2',
        A: '#c3ccd5', a: '#8794a1',
        H: '#7a4f2c', h: '#a7713f'
    };

    // ------------------------------------------------------------ groups
    // colour: the year's theme colour (docs/winter-bash-years.json); ink: text on it
    var GROUPS = [
        { id: 'hatdash', label: 'Hat Dash', color: '#8a2456', ink: '#fff', theme: 'The unicorn\'s own wardrobe. Always in stock.' },
        { id: '2011', label: '2011', color: '#8a8f96', ink: '#fff', theme: 'Hat Dash on Arqade, where it started. Its stylesheet is lost, so: grey.' },
        { id: '2012', label: '2012', color: '#1d5ea8', ink: '#fff', theme: 'The first Winter Bash: blue sky, snow hills, one lonely pine.' },
        { id: '2013', label: '2013', color: '#2bbfba', ink: '#10302f', theme: 'Turquoise sky, falling snow, hats in gift boxes.' },
        { id: '2014', label: '2014', color: '#123d60', ink: '#fff', theme: 'Night over a snowy village.' },
        { id: '2015', label: '2015', color: '#7ac7d8', ink: '#163a44', theme: 'A row of snow-roofed houses below the mountains.' },
        { id: '2016', label: '2016', color: '#32344c', ink: '#fece05', theme: 'A snow globe on deep indigo.' },
        { id: '2017', label: '2017', color: '#2d2d51', ink: '#fece05', theme: 'Papercut hills under a violet sky.' },
        { id: '2018', label: '2018', color: '#18459e', ink: '#fff', theme: 'Everything knitted, sweater-style.' },
        { id: '2019', label: '2019', color: '#90d7f4', ink: '#0b1141', theme: 'The knitted sweater, second helping.' },
        { id: '2020', label: '2020', color: '#ff6a54', ink: '#2b0a18', theme: 'Coral and plum. The year of Hat Dash.' },
        { id: '2021', label: '2021', color: '#3d3899', ink: '#fff', theme: 'Night skating on a frozen pool.' },
        { id: '2022', label: '2022', color: '#6cb9ff', ink: '#0b2340', theme: 'The Hat Cafe by a frozen lake. The last one.' },
        { id: 'earned', label: 'Earned in the game', color: '#f48024', ink: '#fff', theme: 'Unlocked by hats you win in Hat Dash.' }
    ];

    // ------------------------------------------------------------ the hats
    var HATS = [
        // ---------------------------------------------------- Hat Dash
        { id: 'unicorn-top-hat', n: 'The Unicorn\'s Top Hat', y: 'hatdash',
          how: 'Sparkles wears one in every frame of the game. Now so can you.',
          a: [16, 20, 22], d: [
            ['r', 10, 2, 12, 14, 'P'], ['r', 11, 3, 2, 10, 'p'],
            ['r', 10, 12, 12, 3, 'O'], ['r', 11, 12, 2, 3, 'G'],
            ['e', 16, 18, 13, 3, 'P'], ['r', 6, 16, 20, 1, 'p'],
            ['r', 10, 15, 12, 1, 'D']
          ] },
        { id: 'unicorn-horn', n: 'Unicorn Horn Headband', y: 'hatdash', h: 26,
          how: 'For anyone who would rather be the unicorn than ride one.',
          a: [16, 22, 24], d: [
            ['p', 'W', [4, 22, 6, 9, 13, 19]], ['p', 'i', [6, 20, 7, 13, 11, 19]],
            ['p', 'W', [19, 19, 26, 9, 28, 22]], ['p', 'i', [21, 19, 25, 13, 26, 20]],
            ['e', 16, 27, 14, 7, 'P'], ['e', 16, 27, 12, 5, '.'], ['r', 0, 24, 32, 2, '.'],
            ['p', 'N', [12, 21, 20, 21, 17, 0]],
            ['tx', 11, 0, 10, 21, 'N', 'O', 'diag3']
          ] },
        { id: 'pennant-cap', n: 'Downvote Pennant Cap', y: 'hatdash',
          how: 'The pennants you duck under in Hat Dash, flown with pride.',
          a: [14, 21, 20], d: [
            ['r', 8, 1, 2, 15, 'b'], ['e', 9, 1, 1.5, 1.5, 'G'],
            ['p', 'C', [10, 2, 26, 6, 10, 10]], ['p', 'c', [10, 8, 18, 8, 10, 10]],
            ['d', 'W', [12, 4, 13, 4, 14, 4, 13, 5, 12, 5, 14, 5, 13, 6]],
            ['e', 14, 21, 10, 8, 'O'], ['r', 0, 21, 32, 3, '.'],
            ['l', 14, 14, 14, 20, 'o', 1], ['r', 13, 13, 2, 1, 'o'],
            ['p', 'o', [21, 18, 31, 19, 31, 22, 21, 21]]
          ] },

        // ---------------------------------------------------- 2011
        { id: 'unicorn-hug', n: 'Unicorn Hug', y: '2011',
          how: 'Ten chat messages, at least one of them starred. The very first unicorn hat.',
          a: [16, 22, 22], d: [
            ['e', 11, 11, 6, 6, 'I'], ['e', 21, 11, 6, 6, 'I'],
            ['p', 'I', [5, 12, 27, 12, 16, 23]],
            ['e', 10, 9, 2, 2, 'i'],
            ['p', 'W', [6, 8, 7, 2, 11, 6]], ['p', 'W', [21, 6, 25, 2, 26, 8]],
            ['p', 'N', [14, 6, 18, 6, 16, 0]], ['tx', 13, 0, 6, 6, 'N', 'O', 'diag3']
          ] },
        { id: 'dragon-slayer-helm', n: 'Dragon-slayer Helm', y: '2011',
          how: 'Three upvoted posts in the skyrim tag on Arqade.',
          a: [16, 21, 22], d: [
            ['p', 'W', [8, 14, 3, 12, 1, 4, 3, 1, 4, 8, 9, 10]],
            ['p', 'W', [24, 14, 29, 12, 31, 4, 29, 1, 28, 8, 23, 10]],
            ['tx', 0, 0, 32, 14, 'W', 'w', 'row3'],
            ['e', 16, 17, 9, 9, 'A'], ['r', 0, 19, 32, 5, '.'],
            ['r', 15, 8, 2, 11, 'w'],
            ['r', 6, 18, 20, 3, 'a'], ['d', 'G', [8, 19, 12, 19, 20, 19, 24, 19]],
            ['r', 15, 18, 2, 6, 'a']
          ] },
        { id: 'santa-hat', n: 'Santa Hat', y: '2011',
          how: 'An upvoted post on December 25.',
          a: [16, 22, 22], d: [
            ['p', 'R', [7, 19, 12, 8, 17, 3, 23, 5, 28, 10, 29, 14, 26, 13, 22, 10, 25, 19]],
            ['p', 'r', [17, 4, 22, 8, 21, 11, 18, 6]],
            ['e', 28, 15, 3, 3, 'W'],
            ['e', 16, 20, 12, 3, 'W'], ['tx', 4, 17, 25, 7, 'W', 'w', 'sprinkle']
          ] },
        { id: 'dreidel-hat', n: 'Dreidel Hat', y: '2011',
          how: 'An upvoted post on December 20.',
          a: [16, 23, 16], d: [
            ['r', 14, 0, 4, 6, 'B'], ['r', 15, 0, 1, 6, 'h'],
            ['r', 8, 5, 16, 12, 'S'], ['r', 8, 5, 4, 12, 'Q'],
            ['p', 'S', [8, 17, 24, 17, 16, 24]], ['p', 's', [16, 17, 24, 17, 16, 24]],
            ['r', 13, 8, 6, 2, 'G'], ['r', 17, 10, 2, 4, 'G'], ['r', 13, 13, 6, 1, 'G']
          ] },

        // ---------------------------------------------------- 2012
        { id: 'gangnam-style', n: 'Gangnam Style', y: '2012', k: 'eyes', h: 12,
          how: 'Ask a question that reaches a score of 5.',
          a: [16, 5, 30], d: [
            ['r', 0, 1, 32, 3, 'K'],
            ['p', 'K', [1, 2, 15, 2, 14, 10, 3, 10]], ['p', 'K', [17, 2, 31, 2, 29, 10, 18, 10]],
            ['l', 4, 7, 7, 4, 'J', 2], ['l', 20, 7, 23, 4, 'J', 2],
            ['d', 'W', [5, 4, 21, 4]]
          ] },
        { id: 'le-magritte', n: 'Le Magritte', y: '2012',
          how: 'Five reviews in the review queues. Ceci n\'est pas un chapeau.',
          a: [16, 22, 20], d: [
            ['e', 16, 4.5, 4, 4, 'L'], ['e', 14.5, 3.5, 1.5, 1.5, 'Y'], ['r', 16, 0, 1, 2, 'b'],
            ['p', 'E', [17, 1, 21, 0, 19, 2]],
            ['e', 16, 17, 8, 8, 'K'], ['r', 0, 19, 32, 5, '.'],
            ['e', 13, 13, 2, 3, 'J'],
            ['r', 8, 17, 16, 2, 'J'],
            ['e', 16, 20, 13, 2.5, 'K']
          ] },
        { id: 'yer-a-wizard', n: 'Yer a Wizard', y: '2012', h: 30,
          how: 'Fifteen upvoted answers.',
          a: [16, 27, 22], d: [
            ['p', 'X', [8, 26, 24, 26, 20, 12, 17, 4, 22, 0, 14, 3, 11, 14]],
            ['p', 'V', [9, 25, 12, 14, 15, 4, 13, 14, 12, 25]],
            ['r', 9, 22, 15, 3, 'G'],
            ['e', 16, 26.5, 15, 3, 'X'],
            ['d', 'G', [15, 10, 14, 11, 16, 11, 15, 12, 18, 17, 13, 19]],
            ['p', 'Y', [19, 6, 21, 7, 20, 9, 18, 8]]
          ] },
        { id: 'just-jesting', n: 'Just Jesting!', y: '2012',
          how: 'Hit the daily reputation cap.',
          a: [16, 22, 20], d: [
            ['p', 'P', [9, 19, 15, 18, 10, 9, 2, 10]],
            ['p', 'S', [17, 18, 23, 19, 30, 10, 22, 9]],
            ['p', 'O', [12, 19, 20, 19, 16, 3]],
            ['e', 2.5, 11, 2.5, 2.5, 'G'], ['e', 29.5, 11, 2.5, 2.5, 'G'], ['e', 16, 3, 2.5, 2.5, 'G'],
            ['r', 7, 18, 18, 4, 'G'], ['tx', 7, 18, 18, 4, 'G', 'P', 'chk2']
          ] },
        { id: 'epic-punyon-beard', n: 'Epic Punyon Beard', y: '2012', k: 'face', h: 26,
          how: 'Secret, and famously hard. Its trigger was never made public.',
          a: [16, 7, 24], d: [
            ['r', 2, 0, 4, 8, 'H'], ['r', 26, 0, 4, 8, 'H'],
            ['p', 'H', [2, 4, 8, 7, 12, 10, 20, 10, 24, 7, 30, 4, 30, 13, 26, 20, 20, 24, 16, 26, 12, 24, 6, 20, 2, 13]],
            ['tx', 0, 0, 32, 26, 'H', 'h', 'curl'],
            ['e', 16, 12, 3.5, 1.5, '.'],
            ['p', 'b', [16, 7, 12, 6, 7, 7, 4, 10, 3, 8, 5, 6, 10, 5, 16, 6, 22, 5, 27, 6, 29, 8, 28, 10, 25, 7, 20, 6]],
            ['p', 'b', [16, 7, 12, 6, 8, 8, 12, 10, 16, 9, 20, 10, 24, 8, 20, 6]]
          ] },

        // ---------------------------------------------------- 2013
        { id: 'sock-puppet', n: 'Sock Puppet', y: '2013',
          how: 'Answer your own question.',
          a: [15, 22, 20], d: [
            ['p', 'S', [6, 20, 8, 9, 13, 3, 22, 2, 29, 6, 30, 12, 24, 13, 21, 10, 18, 11, 22, 20]],
            ['tx', 5, 0, 26, 21, 'S', 'O', 'band3'],
            ['r', 18, 3, 3, 3, 'W'], ['r', 23, 4, 3, 3, 'W'],
            ['d', 'K', [19, 4, 24, 5]],
            ['p', 'R', [27, 10, 30, 10, 30, 12, 26, 13]],
            ['r', 5, 18, 18, 4, 'W'], ['tx', 5, 18, 18, 4, 'W', 'w', 'col2']
          ] },
        { id: 'make-it-rain', n: 'Make It Rain', y: '2013',
          how: 'Award a bounty.',
          a: [16, 23, 22], d: [
            ['e', 9, 7, 6, 5, 'W'], ['e', 17, 5, 7, 5, 'W'], ['e', 24, 8, 6, 4, 'W'], ['r', 5, 7, 24, 5, 'W'],
            ['r', 4, 11, 26, 1, 'w'],
            ['d', 'S', [8, 14, 8, 15, 13, 18, 13, 19, 21, 15, 21, 16, 26, 19, 26, 20, 17, 21, 17, 22]],
            ['e', 11, 21, 2, 2, 'G'], ['e', 24, 15, 2, 2, 'G'], ['e', 16, 15, 1.5, 1.5, 'G'],
            ['d', 'g', [11, 21, 24, 15]]
          ] },
        { id: 'frosty', n: 'Frosty the Snowman', y: '2013', h: 28,
          how: 'Spend a whole day casting only upvotes.',
          a: [16, 26, 18], d: [
            ['l', 9, 18, 2, 13, 'B', 1], ['l', 23, 18, 30, 13, 'B', 1], ['d', 'B', [3, 12, 29, 12]],
            ['e', 16, 21, 7, 6, 'W'], ['e', 16, 12, 5, 5, 'W'],
            ['r', 12, 1, 8, 7, 'K'], ['r', 10, 7, 12, 2, 'K'], ['r', 12, 6, 8, 1, 'R'],
            ['d', 'K', [14, 11, 18, 11, 16, 19, 16, 22]],
            ['p', 'O', [16, 13, 23, 14, 16, 15]],
            ['r', 11, 16, 10, 1, 'R']
          ] },
        { id: 'johnny-three-hats', n: 'Johnny Three-hats', y: '2013', h: 32,
          how: 'A secret, solved by puzzle-hunters on Meta.',
          a: [16, 30, 22], d: [
            ['e', 16, 23, 9, 7, 'B'], ['r', 0, 25, 32, 7, '.'], ['r', 7, 22, 18, 2, 'b'],
            ['e', 16, 26, 14, 3, 'B'],
            ['e', 16, 15, 6, 5, 'R'], ['r', 0, 17, 32, 3, '.'],
            ['r', 10, 15, 12, 3, 'W'], ['tx', 10, 15, 12, 3, 'W', 'w', 'col2'], ['e', 16, 9, 2, 2, 'W'],
            ['r', 13, 1, 6, 6, 'K'], ['r', 11, 6, 10, 2, 'K'], ['r', 13, 5, 6, 1, 'G']
          ] },
        { id: 'i-see-your-point', n: 'I See Your Point', y: '2013', h: 30,
          how: 'Secret and rare: the unicorn hat of 2013.',
          a: [16, 28, 18], d: [
            ['p', 'W', [10, 27, 22, 27, 17, 0]],
            ['tx', 9, 0, 14, 27, 'W', '*', 'rainbow'],
            ['r', 8, 25, 16, 4, 'G'], ['d', 'R', [11, 26, 16, 27, 21, 26]]
          ] },

        // ---------------------------------------------------- 2014
        { id: 'red-baron', n: 'Red Baron', y: '2014', h: 26,
          how: 'Answer a question sitting at -3 that later climbs to +3.',
          a: [16, 18, 22], d: [
            ['e', 16, 15, 11, 12, 'R'], ['r', 0, 17, 32, 9, '.'],
            ['r', 5, 13, 5, 11, 'R'], ['r', 22, 13, 5, 11, 'R'], ['e', 7.5, 23, 2.5, 2, 'R'], ['e', 24.5, 23, 2.5, 2, 'R'],
            ['r', 6, 22, 3, 1, 'r'], ['r', 23, 22, 3, 1, 'r'],
            ['r', 4, 9, 24, 2, 'b'],
            ['e', 11, 9, 4, 4, 'g'], ['e', 21, 9, 4, 4, 'g'],
            ['e', 11, 9, 2.5, 2.5, 'S'], ['e', 21, 9, 2.5, 2.5, 'S'], ['d', 'Q', [10, 8, 20, 8]],
            ['l', 11, 3, 13, 4, 'r', 1]
          ] },
        { id: 'selfie', n: 'Selfie', y: '2014',
          how: 'Answer your own question.',
          a: [9, 22, 18], d: [
            ['l', 5, 23, 20, 10, 'a', 2],
            ['r', 18, 0, 11, 15, 'K'], ['r', 19, 1, 9, 12, 'S'],
            ['e', 23.5, 7, 3, 3, 'N'], ['d', 'K', [22, 6, 25, 6]], ['r', 22, 8, 4, 1, 'k'],
            ['r', 22, 13, 3, 1, 'J'],
            ['d', 'W', [20, 2]]
          ] },
        { id: 'hairboat', n: 'Hairboat', y: '2014',
          how: 'Secret: comment on one of abby hairboat\'s posts.',
          a: [16, 22, 24], d: [
            ['r', 15, 0, 1, 15, 'b'],
            ['p', 'W', [16, 1, 16, 13, 25, 13]], ['p', 'w', [14, 3, 14, 13, 8, 13]],
            ['p', 'P', [15, 0, 19, 1, 15, 2]],
            ['p', 'B', [5, 13, 27, 13, 23, 17, 9, 17]], ['r', 6, 14, 20, 1, 'h'],
            ['e', 16, 21, 15, 4, 'H'], ['tx', 0, 17, 32, 7, 'H', 'h', 'curl'],
            ['e', 3, 17.5, 2, 1.5, 'H'], ['e', 28, 17.5, 2, 1.5, 'H']
          ] },
        { id: 'waffles', n: 'Waffles', y: '2014',
          how: 'Secret: downvote a question, edit it, then upvote it.',
          a: [16, 22, 22], d: [
            ['r', 5, 6, 22, 15, 'N'], ['tx', 5, 6, 22, 15, 'N', 'n', 'grid4'],
            ['r', 12, 3, 8, 4, 'Y'], ['r', 12, 3, 8, 1, 'W'],
            ['p', 'B', [10, 6, 22, 6, 22, 9, 20, 9, 19, 13, 18, 9, 14, 9, 13, 11, 12, 9, 10, 8]],
            ['r', 22, 6, 1, 7, 'B'], ['d', 'B', [22, 13]]
          ] },
        { id: 'st-lucia', n: 'St. Lucia', y: '2014',
          how: 'Vote on December 15: light against the dark, the first hat many people got.',
          a: [16, 22, 24], d: [
            ['r', 6, 9, 3, 10, 'W'], ['r', 11, 7, 3, 12, 'W'], ['r', 15, 5, 3, 14, 'W'], ['r', 20, 7, 3, 12, 'W'], ['r', 24, 9, 3, 10, 'W'],
            ['e', 7.5, 7, 1.5, 2.5, 'Y'], ['e', 12.5, 5, 1.5, 2.5, 'Y'], ['e', 16.5, 3, 1.5, 2.5, 'Y'], ['e', 21.5, 5, 1.5, 2.5, 'Y'], ['e', 25.5, 7, 1.5, 2.5, 'Y'],
            ['d', 'O', [7, 8, 12, 6, 16, 4, 21, 6, 25, 8]],
            ['e', 16, 20, 14, 3.5, 'E'], ['tx', 1, 16, 30, 8, 'E', 'e', 'leaf'],
            ['d', 'R', [6, 19, 11, 21, 17, 22, 22, 21, 26, 19]]
          ] },

        // ---------------------------------------------------- 2015
        { id: 'o-tannenbaum', n: 'O Tannenbaum', y: '2015', h: 30,
          how: 'Post or vote on December 25.',
          a: [16, 28, 20], d: [
            ['r', 14, 24, 4, 5, 'B'],
            ['p', 'E', [5, 25, 27, 25, 16, 13]], ['p', 'E', [7, 18, 25, 18, 16, 8]], ['p', 'E', [9, 12, 23, 12, 16, 3]],
            ['p', 'e', [16, 13, 27, 25, 22, 25]], ['p', 'e', [16, 8, 25, 18, 21, 18]], ['p', 'e', [16, 3, 23, 12, 20, 12]],
            ['d', 'R', [12, 15, 19, 21, 10, 22]], ['d', 'S', [17, 11, 22, 23, 14, 19]], ['d', 'G', [13, 9, 20, 16]],
            ['p', 'G', [16, 0, 17, 2, 19, 2, 17.5, 3.5, 18, 5, 16, 4, 14, 5, 14.5, 3.5, 13, 2, 15, 2]]
          ] },
        { id: 'timey-wimey', n: 'Timey Wimey', y: '2015', h: 28,
          how: 'Edit five old questions.',
          a: [16, 26, 16], d: [
            ['p', 'Q', [10, 3, 22, 3, 17, 13, 22, 23, 10, 23, 15, 13]],
            ['p', 'N', [11, 22, 21, 22, 16, 17]], ['p', 'N', [13, 6, 19, 6, 16, 11]], ['r', 16, 12, 1, 6, 'N'],
            ['d', 'W', [12, 5, 12, 20]],
            ['r', 7, 0, 18, 3, 'B'], ['r', 7, 23, 18, 3, 'B'], ['r', 7, 1, 18, 1, 'h'], ['r', 7, 24, 18, 1, 'h'],
            ['r', 8, 3, 1, 20, 'b'], ['r', 23, 3, 1, 20, 'b']
          ] },
        { id: 'hat-trick', n: 'Hat Trick', y: '2015', h: 28,
          how: 'Hit the reputation cap on three days.',
          a: [16, 26, 22], d: [
            ['r', 12, 1, 3, 9, 'W'], ['r', 17, 1, 3, 9, 'W'], ['r', 13, 2, 1, 6, 'i'], ['r', 18, 2, 1, 6, 'i'],
            ['e', 16, 11, 5, 3.5, 'W'], ['d', 'K', [14, 10, 18, 10]], ['d', 'I', [16, 12]],
            ['r', 9, 12, 14, 12, 'K'], ['r', 10, 13, 2, 9, 'J'],
            ['r', 9, 20, 14, 3, 'R'],
            ['e', 16, 24.5, 14, 2.5, 'K'],
            ['d', 'G', [5, 8, 27, 6, 26, 14, 4, 15]]
          ] },
        { id: 'sun-wukong', n: 'Sun Wukong', y: '2015', h: 16,
          how: 'Secret: a meta post with five or more upvotes and five or more downvotes.',
          a: [16, 12, 24], d: [
            ['e', 16, 16, 14, 8, 'G'], ['e', 16, 17, 12, 7, '.'], ['r', 0, 13, 32, 3, '.'],
            ['tx', 0, 0, 32, 16, 'G', 'g', 'row3'],
            ['e', 16, 7, 2.5, 3, 'R'], ['d', 'W', [15, 6]],
            ['p', 'G', [1, 13, 4, 13, 3, 15, 0, 15]], ['p', 'G', [28, 13, 31, 13, 32, 15, 29, 15]],
            ['e', 1.5, 11, 1.5, 1.5, 'G'], ['e', 30.5, 11, 1.5, 1.5, 'G']
          ] },
        { id: 'sufganiyot', n: 'Sufganiyot', y: '2015', h: 22,
          how: 'Post or vote on the first day of Hanukkah. (It came back in 2022.)',
          a: [16, 20, 22], d: [
            ['e', 16, 13, 13, 8, 'T'], ['e', 16, 10, 12, 5, 'N'],
            ['r', 3, 13, 26, 2, 'W'], ['tx', 3, 6, 26, 9, 'N', 'W', 'sprinkle'],
            ['e', 25, 14, 3, 2.5, 'R'], ['d', 'r', [26, 15]], ['d', 'R', [27, 17]]
          ] },

        // ---------------------------------------------------- 2016
        { id: 'buche-de-noel', n: 'Bûche de Noël', y: '2016', w: 34, h: 22,
          how: 'Post or vote on December 25.',
          a: [16, 20, 22], d: [
            ['r', 3, 8, 24, 11, 'B'], ['e', 3, 13.5, 2, 5.5, 'B'],
            ['tx', 1, 8, 26, 11, 'B', 'b', 'bark'],
            ['e', 28, 13.5, 4, 5.5, 'N'], ['e', 28, 13.5, 2.5, 3.5, 'B'], ['e', 28, 13.5, 1.5, 2, 'N'], ['d', 'B', [28, 13]],
            ['r', 5, 7, 20, 2, 'W'], ['d', 'W', [9, 9, 17, 9, 22, 9]],
            ['p', 'E', [10, 7, 14, 2, 15, 6]], ['p', 'e', [16, 6, 20, 2, 19, 7]],
            ['e', 15, 6, 1.5, 1.5, 'R'], ['e', 17.5, 6.5, 1.5, 1.5, 'R']
          ] },
        { id: 'this-is-fine', n: 'This Is Fine', y: '2016',
          how: 'Secret: answer a bountied question, get upvoted, and not get the bounty.',
          a: [16, 22, 20], d: [
            ['p', 'C', [8, 15, 10, 6, 12, 10, 14, 2, 17, 8, 20, 3, 21, 10, 24, 6, 25, 15]],
            ['p', 'O', [10, 15, 12, 10, 14, 13, 16, 6, 18, 12, 21, 9, 23, 15]],
            ['p', 'Y', [13, 15, 15, 12, 16, 14, 18, 11, 20, 15]],
            ['e', 16, 18, 8, 6, 'b'], ['r', 0, 20, 32, 4, '.'], ['r', 8, 18, 16, 2, 'K'],
            ['e', 16, 20.5, 13, 2.5, 'b']
          ] },
        { id: 'elementary', n: 'Elementary', y: '2016',
          how: 'Secret: edit five questions that were more than a year old.',
          a: [16, 20, 20], d: [
            ['e', 16, 17, 9, 10, 'T'], ['r', 0, 18, 32, 6, '.'],
            ['p', 'T', [10, 14, 1, 19, 2, 21, 10, 20]], ['p', 'T', [22, 14, 31, 19, 30, 21, 22, 20]],
            ['r', 7, 16, 18, 4, 'T'],
            ['tx', 0, 0, 32, 24, 'T', 'B', 'chk2'],
            ['p', 'b', [12, 5, 16, 7, 20, 5, 20, 9, 16, 8, 12, 9]], ['r', 15, 6, 2, 2, 'B']
          ] },
        { id: 'lifesaver', n: 'Lifesaver', y: '2016', h: 20,
          how: 'Answer a question nobody else would (Tumbleweed-grade), get it accepted.',
          a: [16, 15, 22], d: [
            ['e', 16, 10, 15, 9, 'W'],
            ['tx', 0, 0, 32, 20, 'W', 'R', 'quad'],
            ['e', 16, 9.5, 8, 4, '.'],
            ['l', 6, 4, 9, 6, 'w', 1]
          ] },

        // ---------------------------------------------------- 2017
        { id: 'hero-of-time', n: 'Hero Of Time', y: '2017',
          how: 'Ask a question when it is seven o\'clock somewhere in the world.',
          a: [14, 22, 20], d: [
            ['p', 'E', [5, 21, 22, 21, 22, 15, 25, 13, 30, 22, 27, 9, 20, 4, 11, 5]],
            ['p', 'e', [20, 5, 27, 9, 30, 22, 25, 12]],
            ['p', 'L', [9, 7, 13, 6, 10, 15, 8, 20]],
            ['r', 4, 18, 19, 3, 'e']
          ] },
        { id: 'like-clockwork', n: 'Like Clockwork', y: '2017',
          how: 'Visit the site on ten days in a row.',
          a: [16, 23, 16], d: [
            ['e', 10, 7, 6, 6, 'G'], ['e', 22, 7, 6, 6, 'G'], ['r', 13, 4, 6, 7, 'G'],
            ['e', 10, 7, 2.5, 2.5, '.'], ['e', 22, 7, 2.5, 2.5, '.'],
            ['r', 14, 11, 4, 9, 'g'], ['r', 14, 11, 1, 9, 'G'],
            ['r', 11, 19, 10, 4, 'a'], ['r', 11, 19, 10, 1, 'A']
          ] },
        { id: 'taco-tuesday', n: 'Taco Tuesday Any Day', y: '2017',
          how: 'Five answers that each reach a score of 3.',
          a: [16, 22, 22], d: [
            ['e', 16, 9, 15, 14, 'N'], ['r', 0, 0, 32, 10, '.'],
            ['tx', 0, 10, 32, 14, 'N', 'n', 'dots'],
            ['e', 5, 10, 4, 3, 'L'], ['e', 11, 8, 4, 3, 'E'], ['e', 17, 7, 4, 3, 'L'], ['e', 23, 8, 4, 3, 'E'], ['e', 27, 10, 4, 3, 'L'],
            ['r', 3, 10, 26, 2, 'B'],
            ['d', 'R', [8, 8, 15, 6, 21, 7, 26, 9, 12, 10, 19, 10]], ['d', 'Y', [11, 7, 17, 9, 23, 7, 5, 9, 24, 11]]
          ] },
        { id: 'galaxy-brain', n: 'Galaxy Brain', y: '2017', h: 22,
          how: 'Secret: earn the Good Answer badge.',
          a: [16, 20, 22], d: [
            ['e', 10, 12, 8, 8, 'V'], ['e', 22, 12, 8, 8, 'V'], ['e', 16, 8, 8, 6, 'V'], ['r', 2, 12, 28, 6, 'V'],
            ['e', 16, 12, 5, 4, 'X'],
            ['l', 16, 4, 16, 19, 'X', 1],
            ['l', 6, 9, 10, 7, 'v', 1], ['l', 22, 7, 26, 10, 'v', 1], ['l', 5, 15, 9, 14, 'v', 1], ['l', 24, 14, 28, 16, 'v', 1],
            ['d', 'W', [8, 12, 12, 6, 20, 5, 25, 12, 19, 16, 11, 16, 14, 11, 19, 11]], ['d', 'Y', [16, 12, 27, 8]]
          ] },
        { id: 'mother-of-dragons', n: 'Mother of Dragons', y: '2017',
          how: 'Secret: a first post on a site new to you that reaches +3.',
          a: [15, 22, 20], d: [
            ['p', 'L', [12, 14, 9, 3, 15, 7, 17, 2, 19, 12]],
            ['p', 'E', [12, 14, 9, 3, 12, 9]],
            ['p', 'E', [8, 20, 3, 21, 1, 17, 3, 16, 4, 19, 9, 17]],
            ['e', 14, 17, 7, 5, 'E'], ['e', 15, 19, 5, 2.5, 'N'],
            ['p', 'E', [18, 15, 21, 8, 24, 10, 21, 16]],
            ['e', 25, 9, 4.5, 3.5, 'E'], ['p', 'E', [26, 8, 31, 10, 28, 12]],
            ['p', 'N', [22, 5, 23, 3, 25, 6]], ['p', 'N', [26, 6, 28, 3, 28, 7]],
            ['d', 'K', [26, 8]], ['d', 'W', [27, 8]],
            ['r', 9, 21, 3, 2, 'e'], ['r', 17, 21, 3, 2, 'e'],
            ['d', 'O', [31, 11, 30, 12]]
          ] },

        // ---------------------------------------------------- 2018
        { id: 'scarf-ace', n: 'Scarf Ace', y: '2018', k: 'neck', h: 26,
          how: 'Earn the Guru badge.',
          a: [16, 4, 26], d: [
            ['e', 16, 5, 15, 4, 'R'],
            ['p', 'R', [18, 6, 25, 6, 27, 22, 20, 22]], ['p', 'r', [13, 7, 19, 7, 18, 19, 13, 19]],
            ['tx', 0, 0, 32, 23, 'R', 'W', 'band4'], ['tx', 0, 0, 32, 23, 'r', 'w', 'band4'],
            ['d', 'R', [20, 23, 22, 23, 24, 23, 26, 23, 20, 24, 22, 24, 24, 24, 26, 24]],
            ['d', 'r', [13, 20, 15, 20, 17, 20, 13, 21, 15, 21, 17, 21]],
            ['tx', 0, 0, 32, 23, 'R', 'r', 'knit']
          ] },
        { id: 'rep-hunter', n: 'Rep Hunter', y: '2018',
          how: 'Five accepted answers in a single day.',
          a: [15, 20, 22], d: [
            ['e', 15, 15, 10, 9, 'O'], ['r', 0, 17, 32, 7, '.'],
            ['r', 5, 13, 5, 9, 'O'], ['r', 20, 13, 5, 9, 'O'], ['r', 5, 20, 5, 2, 'W'], ['r', 20, 20, 5, 2, 'W'],
            ['p', 'o', [20, 15, 31, 16, 31, 18, 22, 18]],
            ['r', 5, 14, 20, 2, 'K'], ['r', 13, 6, 4, 2, 'o'],
            ['tx', 0, 0, 32, 24, 'O', 'o', 'dots']
          ] },
        { id: 'topbar-hat', n: 'Top(bar) Hat', y: '2018',
          how: 'Earn reputation for an answer, or get an answer to your question.',
          a: [16, 21, 22], d: [
            ['r', 9, 3, 14, 14, 'K'], ['r', 10, 4, 2, 10, 'J'],
            ['r', 9, 13, 14, 3, 'O'],
            ['e', 16, 19, 13, 3, 'K'],
            ['e', 23, 3.5, 3.5, 3.5, 'R'], ['r', 23, 2, 1, 4, 'W'], ['d', 'W', [22, 3]]
          ] },
        { id: 'rubber-ducky', n: 'Rubber Ducky', y: '2018',
          how: 'Secret: throw away a draft question with the discard button.',
          a: [14, 22, 20], d: [
            ['e', 13, 17, 11, 6, 'Y'], ['p', 'Y', [2, 16, 1, 10, 6, 13]],
            ['e', 20, 8, 6, 6, 'Y'],
            ['p', 'O', [25, 8, 31, 9, 30, 11, 25, 11]], ['r', 25, 10, 6, 1, 'o'],
            ['e', 21, 6, 1.5, 1.5, 'K'], ['d', 'W', [21, 5]],
            ['p', 'y', [8, 15, 17, 14, 15, 19, 9, 19]],
            ['r', 3, 22, 21, 1, 'y']
          ] },
        { id: 'propel-thyself', n: 'Propel Thyself', y: '2018',
          how: 'Secret: collect three other secret hats on one site.',
          a: [16, 22, 22], d: [
            ['p', 'S', [2, 3, 15, 5, 15, 7, 3, 6]], ['p', 'R', [17, 5, 30, 3, 29, 6, 17, 7]],
            ['r', 15, 4, 2, 10, 'a'], ['e', 16, 5.5, 2, 2, 'G'],
            ['e', 16, 21, 11, 10, 'R'], ['r', 0, 21, 32, 3, '.'],
            ['tx', 0, 10, 32, 12, 'R', '*', 'beanie'],
            ['r', 5, 20, 22, 2, 'G']
          ] },

        // ---------------------------------------------------- 2019
        { id: 'amazing-grace', n: 'Amazing Grace', y: '2019',
          how: 'Earn a silver badge on any site.',
          a: [16, 21, 22], d: [
            ['e', 16, 7, 14, 4, 'W'], ['p', 'W', [2, 7, 30, 7, 26, 15, 6, 15]],
            ['r', 6, 13, 20, 5, 'K'], ['r', 6, 13, 20, 1, 'G'],
            ['p', 'K', [8, 18, 24, 18, 27, 22, 17, 21, 10, 21]],
            ['r', 13, 18, 9, 1, 'G'],
            ['e', 16, 12, 3, 3, 'G'], ['d', 'g', [16, 11, 16, 12, 15, 13, 17, 13]]
          ] },
        { id: 'warm-welcome', n: 'Warm Welcome', y: '2019', h: 30,
          how: 'Secret: upvote someone\'s very first post.',
          a: [16, 4, 22], d: [
            ['e', 16, 23, 13, 21, 's'], ['e', 16, 23, 11, 19, '.'], ['r', 0, 22, 32, 8, '.'],
            ['e', 4.5, 23, 4.5, 6, 'i'], ['e', 27.5, 23, 4.5, 6, 'i'],
            ['tx', 0, 16, 32, 14, 'i', 'W', 'fluff'],
            ['e', 4.5, 23, 2, 3, 'I'], ['e', 27.5, 23, 2, 3, 'I']
          ] },
        { id: 'snaphat', n: 'Snaphat', y: '2019',
          how: 'Answer within 30 minutes, score 3, and get accepted.',
          a: [13, 21, 20], d: [
            ['e', 13, 19, 10, 10, 'P'], ['r', 0, 19, 32, 5, '.'],
            ['l', 13, 10, 13, 18, 'D', 1], ['l', 8, 12, 6, 18, 'D', 1], ['l', 18, 12, 20, 18, 'D', 1],
            ['r', 12, 8, 3, 2, 'p'],
            ['p', 'O', [21, 16, 31, 16, 31, 19, 21, 19]], ['r', 25, 17, 4, 1, 'W'],
            ['r', 3, 18, 18, 2, 'D']
          ] },
        { id: 'living-in-the-future', n: 'Living in the Future', y: '2019', k: 'eyes', h: 14,
          how: 'Self-answer one of your old questions and score +5.',
          a: [16, 7, 30], d: [
            ['r', 0, 4, 32, 4, 'K'],
            ['r', 3, 1, 26, 12, 'A'], ['r', 4, 1, 24, 1, 'W'],
            ['r', 5, 3, 22, 8, 'U'], ['tx', 5, 3, 22, 8, 'U', 'M', 'scan'],
            ['r', 14, 11, 4, 2, 'a'],
            ['d', 'R', [27, 2]], ['d', 'L', [25, 2]]
          ] },
        { id: 'glasses-number-on-top', n: 'Glasses With A Number On Top', y: '2019', k: 'eyes', h: 22,
          how: 'A starred chat message in the hours around midnight UTC, New Year\'s Eve.',
          a: [16, 16, 30], d: [
            ['t', 1, 0, 'Y', 'G'],
            ['r', 0, 12, 32, 2, 'G'],
            ['e', 8, 16, 6, 4.5, 'G'], ['e', 24, 16, 6, 4.5, 'G'],
            ['e', 8, 16, 4, 3, 'X'], ['e', 24, 16, 4, 3, 'X'],
            ['d', 'W', [6, 15, 22, 15]]
          ] },

        // ---------------------------------------------------- 2020
        { id: 'social-distancing', n: 'Social Distancing', y: '2020', k: 'face', h: 16,
          how: 'Visit a question page. Wearing it unlocked Hat Dash.',
          a: [16, 2, 24], d: [
            ['l', 0, 3, 6, 5, 'w', 1], ['l', 0, 12, 6, 10, 'w', 1], ['l', 31, 3, 25, 5, 'w', 1], ['l', 31, 12, 25, 10, 'w', 1],
            ['p', 'Q', [6, 2, 26, 2, 26, 12, 21, 15, 11, 15, 6, 12]],
            ['r', 6, 5, 20, 1, 'S'], ['r', 6, 8, 20, 1, 'S'], ['r', 7, 11, 18, 1, 'S'],
            ['r', 6, 2, 20, 1, 'W']
          ] },
        { id: 'quarantine-hair', n: 'Quarantine Hair', y: '2020',
          how: 'Secret: actually wear a hat on a site.',
          a: [16, 21, 24], d: [
            ['e', 16, 13, 14, 10, 'H'],
            ['p', 'H', [6, 6, 2, 0, 10, 4]], ['p', 'H', [14, 4, 15, 0, 18, 4]], ['p', 'H', [22, 5, 30, 1, 26, 8]], ['p', 'H', [3, 14, 0, 19, 5, 18]], ['p', 'H', [28, 14, 32, 20, 27, 18]],
            ['p', '.', [7, 24, 10, 18, 13, 21, 16, 17, 19, 21, 22, 18, 25, 24]],
            ['tx', 0, 0, 32, 24, 'H', 'h', 'curl']
          ] },
        { id: 'mariachi', n: 'Mariachi', y: '2020', w: 34,
          how: 'Secret: a chat message that collects three stars.',
          a: [17, 20, 18], d: [
            ['e', 17, 13, 7, 10, 'N'], ['r', 0, 17, 34, 7, '.'],
            ['r', 10, 14, 14, 3, 'R'], ['d', 'G', [11, 15, 14, 15, 17, 15, 20, 15, 23, 15]],
            ['e', 17, 19, 17, 4, 'N'], ['tx', 0, 19, 34, 5, 'N', 'E', 'zig'], ['e', 17, 18, 12, 2, 'n']
          ] },
        { id: 'kitsune', n: 'Kitsune', y: '2020',
          how: 'Vote to reopen a question, then answer it once it is open again.',
          a: [16, 22, 24], d: [
            ['p', 'O', [3, 22, 5, 1, 15, 17]], ['p', 'O', [17, 17, 27, 1, 29, 22]],
            ['p', 'W', [6, 19, 7, 7, 12, 16]], ['p', 'W', [20, 16, 25, 7, 26, 19]],
            ['p', 'b', [5, 1, 6, 6, 8, 4]], ['p', 'b', [27, 1, 26, 6, 24, 4]],
            ['e', 16, 26, 14, 7, 'O'], ['e', 16, 26, 12, 5, '.'], ['r', 0, 24, 32, 2, '.']
          ] },
        { id: 'flashlight', n: 'Flashlight', y: '2020', h: 20,
          how: 'Switch on dark mode and have a look around.',
          a: [16, 16, 30], d: [
            ['l', 9, 4, 4, 0, 'Y', 1], ['l', 16, 3, 16, 0, 'Y', 1], ['l', 23, 4, 28, 0, 'Y', 1],
            ['e', 16, 17, 16, 4, 'K'], ['e', 16, 18, 15, 3, '.'],
            ['r', 10, 6, 12, 10, 'a'], ['r', 10, 6, 12, 1, 'A'],
            ['e', 16, 11, 4, 4, 'Y'], ['e', 16, 11, 2, 2, 'W']
          ] },

        // ---------------------------------------------------- 2021
        { id: 'thought-bubble', n: 'Thought Bubble', y: '2021',
          how: 'Secret: hold a real conversation in a chat room in one day.',
          a: [8, 23, 18], d: [
            ['e', 7, 22, 1.5, 1.5, 'W'], ['e', 10, 18.5, 2, 2, 'W'],
            ['e', 13, 10, 6, 5, 'W'], ['e', 20, 7, 7, 6, 'W'], ['e', 26, 11, 5, 4, 'W'], ['e', 19, 13, 8, 3.5, 'W'],
            ['d', 'K', [15, 10, 19, 10, 23, 10]]
          ] },
        { id: 'starfish', n: 'Starfish', y: '2021',
          how: 'Two comments that each reach a score of 5.',
          a: [16, 21, 22], d: [
            ['p', 'C', [16, 0, 19.5, 8, 30, 8.5, 22, 14, 25, 23, 16, 17.5, 7, 23, 10, 14, 2, 8.5, 12.5, 8]],
            ['tx', 0, 0, 32, 24, 'C', 'N', 'dots']
          ] },
        { id: 'clockwork', n: 'Clockwork', y: '2021',
          how: 'Cast votes in the same hour on seven days running.',
          a: [16, 22, 20], d: [
            ['g', 13, 12, 10, 10, 'G'], ['e', 13, 12, 3, 3, '.'], ['e', 13, 12, 6, 6, 'g'], ['e', 13, 12, 4.5, 4.5, 'G'], ['e', 13, 12, 2.5, 2.5, '.'],
            ['g', 25, 6, 5.5, 7, 'a'], ['e', 25, 6, 1.5, 1.5, '.'],
            ['r', 0, 22, 32, 2, '.']
          ] },
        { id: 'new-moon', n: 'New Moon', y: '2021',
          how: 'Ask a well-received question around the new moon.',
          a: [16, 22, 24], d: [
            ['e', 16, 10, 9, 9, 'Y'], ['e', 20, 7, 8, 8, '.'],
            ['d', 'W', [24, 15, 27, 3, 4, 6]], ['d', 'Y', [28, 9, 3, 13]],
            ['e', 16, 26, 14, 7, 'X'], ['e', 16, 26, 12, 5, '.'], ['r', 0, 24, 32, 2, '.']
          ] },
        { id: 'satellite-view', n: 'Satellite View', y: '2021',
          how: 'Secret. Nobody confirmed the trigger before the hats went home.',
          a: [15, 22, 16], d: [
            ['r', 13, 16, 4, 5, 'a'], ['r', 9, 20, 12, 3, 'J'],
            ['e', 14, 10, 9, 9, 'A'], ['e', 14, 10, 6.5, 6.5, 'w'], ['e', 14, 10, 4, 4, 'A'],
            ['l', 14, 10, 23, 2, 'a', 1], ['r', 22, 1, 3, 3, 'R'],
            ['l', 26, 6, 28, 4, 'S', 1], ['l', 27, 9, 31, 5, 'S', 1]
          ] },

        // ---------------------------------------------------- 2022
        { id: 'mmm-cookies', n: 'Mmm, Cookies!', y: '2022',
          how: 'Open the cookie settings. (Yes, really.)',
          a: [16, 22, 22], d: [
            ['e', 16, 12, 12, 11, 'T'], ['e', 26, 4, 4, 4, '.'], ['e', 28, 9, 2, 2, '.'],
            ['d', 'b', [10, 7, 11, 7, 16, 5, 9, 14, 10, 14, 15, 11, 20, 13, 21, 13, 13, 18, 18, 19, 23, 9, 7, 11]],
            ['tx', 0, 0, 32, 24, 'T', 'N', 'sprinkle']
          ] },
        { id: 'not-found', n: 'Not Found', y: '2022', ol: 0, sh: 0,
          how: 'Secret: wander onto a site\'s 404 page.',
          a: [16, 21, 22], d: [
            ['r', 9, 2, 14, 15, 'J'], ['r', 10, 3, 12, 13, '.'],
            ['e', 16, 19, 13, 3, 'J'], ['e', 16, 19, 12, 2, '.'], ['r', 10, 17, 12, 1, '.'],
            ['tx', 0, 0, 32, 24, 'J', '.', 'dash'],
            ['t', 14, 6, '?', 'O']
          ] },
        { id: 'yes-a-robot', n: 'Yes, a Robot', y: '2022',
          how: 'Secret: try to guide Sparkles home, and fail.',
          a: [16, 22, 22], d: [
            ['l', 16, 2, 16, 8, 'a', 1], ['e', 16, 2, 2, 2, 'R'],
            ['r', 7, 8, 18, 12, 'A'], ['r', 7, 8, 18, 1, 'W'],
            ['r', 10, 11, 12, 5, 'K'], ['d', 'R', [12, 13]], ['d', 'L', [15, 13]], ['d', 'Y', [18, 13]], ['d', 'S', [20, 13]],
            ['d', 'a', [8, 10, 23, 10, 8, 18, 23, 18]],
            ['r', 5, 19, 22, 3, 'a'], ['r', 4, 12, 3, 5, 'a'], ['r', 25, 12, 3, 5, 'a']
          ] },
        { id: 'miranda', n: 'Miranda', y: '2022', h: 28,
          how: 'Suggest an edit that gets approved.',
          a: [16, 26, 22], d: [
            ['p', 'E', [6, 9, 2, 2, 10, 6]], ['p', 'E', [24, 8, 30, 1, 27, 9]],
            ['e', 10, 9, 4, 4, 'O'], ['e', 22, 9, 4, 4, 'R'],
            ['p', 'Y', [11, 2, 15, 7, 21, 6, 23, 2, 22, 6, 16, 10, 12, 7]],
            ['e', 16, 12, 3, 3, 'V'], ['e', 13, 13, 2, 2, 'V'], ['e', 19, 13, 2, 2, 'V'],
            ['e', 16, 20, 12, 7, 'P'], ['r', 0, 25, 32, 3, '.'],
            ['tx', 0, 13, 32, 12, 'P', 'p', 'wrap'],
            ['r', 4, 24, 24, 2, 'D'], ['e', 16, 20, 2.5, 2.5, 'G']
          ] },
        { id: 'rules-lawyer', n: 'Rules Lawyer', y: '2022', h: 30,
          how: 'Actually read the Terms of Service or the Code of Conduct.',
          a: [16, 13, 22], d: [
            ['e', 16, 11, 11, 10, 'W'], ['tx', 0, 0, 32, 14, 'W', 'w', 'row3'],
            ['e', 5.5, 12, 4, 3.5, 'W'], ['e', 5.5, 18.5, 4, 3.5, 'W'], ['e', 5.5, 25, 4, 3.5, 'W'],
            ['e', 26.5, 12, 4, 3.5, 'W'], ['e', 26.5, 18.5, 4, 3.5, 'W'], ['e', 26.5, 25, 4, 3.5, 'W'],
            ['r', 10, 14, 12, 16, '.'],
            ['e', 5.5, 12, 2, 1.5, 'w'], ['e', 5.5, 18.5, 2, 1.5, 'w'], ['e', 5.5, 25, 2, 1.5, 'w'],
            ['e', 26.5, 12, 2, 1.5, 'w'], ['e', 26.5, 18.5, 2, 1.5, 'w'], ['e', 26.5, 25, 2, 1.5, 'w']
          ] },

        // ---------------------------------------------------- earned in the game
        { id: 'four-digit-top-hat', n: 'Four-Digit Top Hat', y: 'earned', need: 'score-1000',
          how: 'Score 1000 in a single Hat Dash run, under Classic or harder rules (not Arcade).',
          a: [16, 21, 22], d: [
            ['r', 9, 2, 14, 15, 'G'], ['r', 10, 3, 2, 11, 'Y'], ['r', 20, 3, 2, 13, 'g'],
            ['r', 9, 12, 14, 3, 'P'], ['d', 'M', [12, 13]], ['d', 'R', [16, 13]], ['d', 'S', [20, 13]],
            ['e', 16, 19, 13, 3, 'G'], ['r', 6, 19, 20, 1, 'g'],
            ['d', 'W', [5, 4, 26, 1, 27, 9]]
          ] },
        { id: 'moonlit-nightcap', n: 'Moonlit Nightcap', y: 'earned', need: 'night-mode',
          how: 'Run far enough in Hat Dash that the sky turns dark.',
          a: [14, 22, 20], d: [
            ['p', 'X', [5, 20, 23, 20, 22, 12, 27, 14, 30, 20, 28, 9, 19, 2, 10, 6]],
            ['e', 30, 21, 2, 2, 'W'],
            ['d', 'G', [12, 9, 17, 6, 20, 14, 10, 15, 25, 12]],
            ['e', 15, 11, 2, 2, 'Y'], ['e', 16, 10, 1.5, 1.5, 'X'],
            ['r', 4, 18, 20, 4, 'v'], ['tx', 4, 18, 20, 4, 'v', 'W', 'col2']
          ] },
        { id: 'festive-bobble-hat', n: 'Festive Bobble Hat', y: 'earned', need: 'winter-bash',
          how: 'Play Hat Dash during the Winter Bash season (16 December to 4 January).',
          a: [16, 22, 22], d: [
            ['e', 16, 4, 4, 4, 'W'], ['tx', 11, 0, 10, 9, 'W', 'w', 'fluff'],
            ['e', 16, 18, 11, 12, 'R'], ['r', 0, 18, 32, 6, '.'],
            ['tx', 0, 7, 32, 12, 'R', 'W', 'band3'],
            ['tx', 0, 7, 32, 12, 'W', 'E', 'stitch'],
            ['r', 4, 17, 24, 5, 'R'], ['tx', 4, 17, 24, 5, 'R', 'r', 'knit']
          ] },
        { id: 'doorkeeper-key-crown', n: 'Doorkeeper\'s Key Crown', y: 'earned', need: 'door-keeper',
          how: 'Find every secret door in Hat Dash.',
          a: [16, 22, 22], d: [
            ['r', 6, 14, 20, 7, 'G'], ['r', 6, 14, 20, 1, 'Y'], ['r', 6, 19, 20, 2, 'g'],
            ['r', 7, 7, 2, 7, 'G'], ['r', 15, 4, 2, 10, 'G'], ['r', 23, 7, 2, 7, 'G'],
            ['e', 8, 5, 2.5, 2.5, 'G'], ['e', 16, 2.5, 2.5, 2.5, 'G'], ['e', 24, 5, 2.5, 2.5, 'G'],
            ['d', '.', [8, 5, 16, 2, 16, 3, 24, 5]],
            ['r', 9, 10, 2, 1, 'G'], ['r', 17, 7, 2, 1, 'G'], ['r', 17, 9, 2, 1, 'G'], ['r', 25, 10, 2, 1, 'G'],
            ['e', 11, 17, 1.5, 1.5, 'R'], ['e', 16, 17, 1.5, 1.5, 'S'], ['e', 21, 17, 1.5, 1.5, 'M']
          ] },
        { id: 'caught-red-hoofed', n: 'Caught Red-Hoofed', y: 'earned', need: 'caught-red-hoofed', secret: true,
          hint: 'Secret. The referee is always watching.',
          how: 'Try to cheat at Hat Dash and get noticed. It is a badge of honour, sort of.',
          a: [16, 22, 18], d: [
            ['l', 5, 5, 2, 3, 'Y', 1], ['l', 27, 5, 30, 3, 'Y', 1], ['l', 4, 11, 1, 11, 'Y', 1], ['l', 28, 11, 31, 11, 'Y', 1],
            ['e', 16, 12, 8, 9, 'R'], ['r', 0, 15, 32, 9, '.'],
            ['r', 8, 10, 16, 5, 'R'], ['r', 11, 5, 3, 7, 'i'],
            ['r', 6, 15, 20, 5, 'K'], ['r', 6, 15, 20, 1, 'J'], ['r', 4, 19, 24, 3, 'a']
          ] },
        { id: 'defender-of-the-unicorn', n: 'Defender of the Unicorn', y: 'earned', need: 'defender-of-the-unicorn', h: 26,
          hint: 'Test the unicorn\'s defences, then prove you play fair. Runs helped by cheats do not count.',
          how: '2020 to 2022: for the White Hat Hall of Fame and Sparkles\'s rescuers. In Hat Dash: find the game\'s back door, then play a clean run of 100 or more.',
          a: [16, 22, 24], d: [
            ['p', 'P', [14, 11, 8, 6, 2, 5, 0, 9, 4, 9, 1, 13, 7, 12, 12, 14]],
            ['p', 'p', [12, 11, 7, 7, 3, 7, 7, 10]],
            ['e', 16, 19, 10, 9, 'A'], ['r', 0, 21, 32, 5, '.'],
            ['e', 16, 21.5, 12, 2.5, 'a'], ['r', 5, 20, 22, 1, 'A'],
            ['d', 'G', [7, 21, 12, 22, 20, 22, 25, 21]],
            ['p', 'P', [12, 12, 20, 12, 20, 16, 16, 20, 12, 16]],
            ['p', 'p', [13, 13, 16, 13, 16, 18, 13, 15]],
            ['p', 'N', [14, 12, 18, 12, 18, 0]],
            ['tx', 13, 0, 6, 12, 'N', 'O', 'diag3']
          ] },
        { id: 'calendar-crown', n: 'Calendar Crown', y: 'earned', need: 'daily-3',
          how: 'Play the daily course on three different days.',
          play: '../play/?daily',
          a: [16, 22, 26], d: [
            ['p', 'G', [3, 22, 3, 7, 9, 13, 16, 3, 23, 13, 29, 7, 29, 22]],
            ['r', 3, 19, 26, 3, 'g'],
            ['e', 3, 6.5, 2, 2, 'R'], ['e', 16, 2.5, 2, 2, 'R'], ['e', 29, 6.5, 2, 2, 'R'],
            ['r', 11, 10, 10, 12, 'W'], ['r', 11, 10, 10, 3, 'R'], ['d', 'W', [13, 11, 18, 11]],
            ['t', 13, 13, '3', 'K']
          ] },
        { id: 'thumb-runner-phone-hat', n: 'Thumb-Runner\'s Phone Hat', y: 'earned', need: 'touch-100',
          how: 'Score 100 or more on a touch screen. Fingers only.',
          a: [15, 22, 20], d: [
            ['r', 9, 2, 13, 20, 'K'], ['r', 10, 4, 11, 15, 'S'],
            ['r', 10, 15, 11, 4, 'N'], ['r', 10, 14, 11, 1, 'E'],
            ['r', 12, 11, 4, 3, 'W'], ['r', 11, 12, 1, 2, 'W'], ['d', 'G', [15, 10]], ['d', 'K', [14, 12]],
            ['d', 'W', [18, 6, 19, 6]], ['r', 14, 20, 3, 1, 'J'],
            ['p', 'N', [18, 23, 20, 15, 26, 13, 28, 17, 26, 23]], ['e', 25.5, 14.5, 1.8, 1.4, 'i'],
            ['l', 20, 18, 25, 17, 'n', 1]
          ] },
        { id: 'phantom-chaser-beanie', n: 'Phantom Chaser Beanie', y: 'earned', need: 'race-win',
          how: 'Race somebody\'s ghost in Hat Dash and beat its score.',
          play: '../play/',
          h: 26, a: [16, 22, 24], d: [
            ['p', 'W', [15, 3, 19, 0, 21, 4, 17, 6]],
            ['e', 16, 12, 12, 10, 'W'], ['r', 4, 12, 24, 10, 'W'],
            ['e', 7.5, 22, 3.5, 3, 'W'], ['e', 16, 22, 3.5, 3, 'W'], ['e', 24.5, 22, 3.5, 3, 'W'],
            ['tx', 4, 12, 24, 13, 'W', 'w', 'col2'],
            ['e', 12, 13, 2, 3, 'K'], ['e', 20, 13, 2, 3, 'K'], ['e', 16, 19, 1.5, 2, 'K'],
            ['d', 'W', [12, 12, 20, 12]]
          ] },
        { id: 'roll-the-dice-cap', n: 'Roll-the-Dice Cap', y: 'earned', need: 'chaos-300',
          how: 'Score 300 on the Chaos course.',
          play: '../play/?mods=chaos',
          a: [16, 23, 20], d: [
            ['p', 'R', [16, 1, 29, 7, 16, 13, 3, 7]],
            ['p', 'r', [3, 7, 16, 13, 16, 23, 3, 17]],
            ['p', 'C', [29, 7, 16, 13, 16, 23, 29, 17]],
            ['e', 16, 7, 2, 1.4, 'W'], ['e', 10.5, 7, 1.5, 1, 'W'], ['e', 21.5, 7, 1.5, 1, 'W'],
            ['d', 'W', [6, 11, 7, 11, 6, 12, 7, 12, 11, 17, 12, 17, 11, 18, 12, 18,
                19, 18, 20, 18, 19, 19, 20, 19, 23, 14, 24, 14, 23, 15, 24, 15, 26, 10, 27, 10, 26, 11, 27, 11]]
          ] },
        { id: 'thrifty-hoppers-beret', n: 'Thrifty Hopper\'s Beret', y: 'earned', need: 'thrifty-hopper',
          how: 'Score 500 in Hat Dash with 20 jumps or fewer.',
          a: [16, 21, 24], d: [
            ['p', 'E', [3, 21, 4, 12, 11, 6, 22, 5, 29, 10, 29, 21]],
            ['e', 16, 21, 14, 2.5, 'e'], ['r', 4, 19, 25, 2, 'e'],
            ['r', 15, 2, 2, 4, 'b'],
            ['l', 7, 12, 11, 9, 'L', 1],
            ['e', 22, 13, 4.5, 4.5, 'G'], ['e', 22, 13, 3, 3, 'y'], ['l', 22, 11, 22, 15, 'G', 1], ['d', 'G', [21, 11, 23, 15]]
          ] },
        { id: 'hat-cafe-mug', n: 'Hat Cafe Regular\'s Mug', y: 'earned', need: 'tm-2022',
          how: 'In Through the years, reach 2022: the Hat Cafe by the frozen lake.',
          play: '../play/?mods=time-machine',
          a: [14, 22, 20], d: [
            ['r', 6, 7, 16, 15, 'W'], ['r', 19, 8, 2, 14, 'w'],
            ['p', 'W', [20, 10, 26, 10, 29, 14, 26, 19, 20, 19, 22, 18, 24, 15, 22, 12, 20, 13]],
            ['e', 14, 7, 8, 2, 'B'], ['r', 6, 7, 16, 1, 'w'],
            ['r', 6, 15, 16, 3, 'S'], ['d', 'W', [8, 16, 12, 16, 16, 16, 20, 16]],
            ['d', 'Q', [11, 3, 11, 4, 12, 2, 12, 1, 17, 3, 17, 4, 16, 2, 16, 1, 14, 4, 14, 2, 13, 3]],
            ['r', 6, 22, 16, 1, 'w']
          ] },
        { id: 'stratosphere-tiara', n: 'Stratosphere Tiara', y: 'earned', need: 'score-2000', h: 26,
          how: 'Score 2000 in a single Hat Dash run, under Classic or harder rules (not Arcade). The air is thin up there.',
          h: 28, a: [16, 25, 24], d: [
            ['p', 'A', [2, 26, 3, 17, 8, 21, 10, 13, 14, 20, 18, 20, 22, 13, 24, 21, 29, 17, 30, 26]],
            ['e', 16, 31, 11, 8, '.'], ['r', 0, 26, 32, 2, '.'],
            ['p', 'R', [12, 16, 14, 9, 14, 17]], ['p', 'R', [18, 9, 20, 16, 18, 17]],
            ['p', 'W', [14, 6, 16, 0, 18, 6, 18, 18, 14, 18]],
            ['p', 'R', [14, 6, 16, 0, 18, 6]],
            ['e', 16, 10, 1.4, 1.4, 'S'], ['r', 14, 13, 4, 1, 'w'],
            ['p', 'Y', [14.5, 18, 16, 22, 17.5, 18]],
            ['d', 'S', [3, 18, 10, 14, 22, 14, 29, 18]], ['d', 'R', [3, 19, 29, 19]]
          ] },
        { id: 'sunset-party-hat', n: 'Sunset Party Hat', y: 'earned', need: 'tm-retired', secret: true,
          hint: 'Secret. All good things end. Ride all the way to the end.',
          how: 'In Through the years, start in 2011 and ride the whole loop until the Bash is retired.',
          play: '../play/?mods=time-machine',
          a: [16, 23, 20], d: [
            ['p', 'P', [5, 23, 16, 3, 27, 23]],
            ['p', 'C', [9, 16, 23, 16, 25.5, 20, 6.5, 20]],
            ['p', 'O', [6.5, 20, 25.5, 20, 27, 23, 5, 23]],
            ['e', 16, 14, 3, 3, 'Y'], ['r', 10, 16, 12, 1, 'Y'],
            ['e', 16, 3, 2.5, 2.5, 'G'],
            ['d', 'W', [12, 12, 20, 10, 14, 7, 18, 19]], ['d', 'Y', [24, 4, 7, 5, 26, 10, 5, 14]]
          ] },
        { id: 'doorknob-bowler', n: 'Doorknob Bowler', y: 'earned', need: 'door-found', secret: true,
          hint: 'Secret. Keep an eye on the ground as you run.',
          how: 'Find a secret door in Hat Dash.',
          h: 26, a: [16, 22, 24], d: [
            ['e', 16, 15, 9, 9, 'B'], ['r', 0, 20, 32, 6, '.'],
            ['e', 16, 21.5, 14, 2.5, 'B'], ['r', 7, 19, 18, 2, 'b'],
            ['r', 13, 5, 6, 2, 'g'], ['e', 16, 4, 3, 3, 'G'], ['d', 'Y', [15, 3]],
            ['e', 16, 13, 2.5, 3.5, 'G'], ['e', 16, 12.5, 1, 1, 'K'], ['p', 'K', [15.2, 13, 16.8, 13, 17.5, 16, 14.5, 16]]
          ] },
        { id: 'four-door-trophy-hat', n: 'Four-Door Trophy Hat', y: 'earned', need: 'door-grand-slam', secret: true,
          hint: 'Secret. Behind the doors there are games. Win them all.',
          how: 'Win all four mini-games behind the secret doors.',
          a: [16, 23, 20], d: [
            ['p', 'G', [7, 1, 25, 1, 23, 11, 19, 15, 13, 15, 9, 11]],
            ['p', 'Y', [8, 2, 11, 2, 12, 11, 10, 10]],
            ['e', 5, 6, 3.5, 3.5, 'G'], ['e', 5, 6, 1.8, 1.8, '.'], ['e', 27, 6, 3.5, 3.5, 'G'], ['e', 27, 6, 1.8, 1.8, '.'],
            ['r', 14, 15, 4, 4, 'g'],
            ['r', 8, 19, 16, 3, 'G'], ['r', 8, 19, 16, 1, 'Y'], ['r', 6, 22, 20, 2, 'g'],
            ['t', 13, 3, '4', 'W']
          ] },
        { id: 'codekeepers-controller-cap', n: 'Codekeeper\'s Controller Cap', y: 'earned', need: 'cheat-all-codes', secret: true,
          hint: 'Secret. For players who like to type things at the game.',
          how: 'Find every cheat code in the game\'s hidden console.',
          a: [16, 22, 24], d: [
            ['e', 5, 14, 4.5, 8, 'A'], ['e', 27, 14, 4.5, 8, 'A'], ['r', 5, 6, 22, 16, 'A'],
            ['r', 5, 8, 22, 12, 'K'],
            ['r', 7, 12, 7, 3, 'W'], ['r', 9, 10, 3, 7, 'W'], ['r', 9, 12, 3, 3, 'J'],
            ['e', 21.5, 15, 2, 2, 'R'], ['e', 26, 13, 2, 2, 'R'],
            ['r', 15, 15, 3, 1, 'J'], ['r', 15, 17, 3, 1, 'J'],
            ['r', 14, 9, 5, 1, 'a']
          ] },
        { id: 'four-oh-four-fez', n: 'Four-Oh-Four Fez', y: 'earned', need: 'hat-not-found', secret: true,
          hint: 'Secret. A very particular score.',
          how: 'Crash at exactly 404 points. Hat Not Found.',
          a: [16, 22, 22], d: [
            ['p', 'R', [3, 22, 8, 5, 24, 5, 29, 22]],
            ['e', 16, 5, 8, 2, 'r'],
            ['r', 6, 12, 20, 7, 'W'],
            ['t', 10, 14, '404', 'R', 1],
            ['l', 17, 4, 25, 9, 'G', 1], ['r', 24, 9, 3, 7, 'G'], ['d', 'y', [24, 12, 26, 12, 25, 14]],
            ['r', 3, 22, 26, 1, 'r']
          ] },
        { id: 'definitely-not-a-chicken', n: 'Definitely Not a Chicken', y: 'earned', need: 'trail-end', secret: true,
          hint: 'Secret. Not earned in the game at all.',
          how: 'Follow some very old tracks to where they end.',
          a: [16, 22, 22], d: [
            ['e', 16, 16, 11, 7, 'W'], ['r', 5, 16, 22, 6, 'W'],
            ['e', 11, 6, 2.5, 3, 'R'], ['e', 15, 4.5, 2.5, 3.5, 'R'], ['e', 19, 6, 2.5, 3, 'R'], ['r', 10, 7, 10, 3, 'R'],
            ['p', 'G', [22, 11, 24, 11, 27, 1]], ['l', 23, 9, 25, 6, 'y', 1],
            ['p', 'O', [4, 15, 4, 19, 0, 17]],
            ['e', 9, 15, 1, 1, 'k'],
            ['r', 5, 21, 22, 1, 'w']
          ] }
    ];

    // ---------------------------------------------------------- raster
    var FONT = { // 3x5
        '0': ['111', '101', '101', '101', '111'], '1': ['010', '110', '010', '010', '111'],
        '2': ['111', '001', '111', '100', '111'], '3': ['111', '001', '011', '001', '111'],
        '4': ['101', '101', '111', '001', '001'], '5': ['111', '100', '111', '001', '111'],
        '6': ['111', '100', '111', '101', '111'], '7': ['111', '001', '010', '010', '010'],
        '8': ['111', '101', '111', '101', '111'], '9': ['111', '101', '111', '001', '111'],
        '?': ['111', '101', '001', '010', '000', '010']
    };
    function nextNewYear() {
        var d = new Date();
        return String(d.getMonth() >= 6 ? d.getFullYear() + 1 : d.getFullYear());
    }

    function hex(c) { return [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16)]; }
    function mix(c, t, f) {
        var a = hex(c), b = hex(t);
        return '#' + a.map(function (v, i) {
            var x = Math.round(v + (b[i] - v) * f);
            return (x < 16 ? '0' : '') + x.toString(16);
        }).join('');
    }

    var RAINBOW = ['R', 'O', 'Y', 'L', 'S', 'V'];
    function patternHit(mode, x, y, rx, ry, w, h) {
        var lx = x - rx, ly = y - ry;
        switch (mode) {
            case 'chk': return (x + y) % 2 === 0;
            case 'chk2': return ((lx >> 1) + (ly >> 1)) % 2 === 0;
            case 'check': return ((x >> 1) + (y >> 1)) % 2 === 0 && (x % 2 === 0);
            case 'col2': return x % 2 === 0;
            case 'row3': return y % 3 === 0;
            case 'band3': return Math.floor(ly / 3) % 2 === 1;
            case 'band4': return Math.floor(y / 3) % 2 === 1;
            case 'grid4': return lx % 4 === 0 || ly % 4 === 0;
            case 'diag3': return (x + y) % 4 === 0 || (x + y) % 4 === 1;
            case 'dots': return (x % 4 === 1 && y % 4 === 1) || (x % 4 === 3 && y % 4 === 3);
            case 'curl': return (x * 7 + y * 3) % 5 === 0 || ((x + y * 2) % 7 === 0);
            case 'sprinkle': return (x * 5 + y * 11) % 13 === 0;
            case 'bark': return (y % 3 === 0 && (x * 3 + y) % 5 !== 0);
            case 'leaf': return (x + y) % 3 === 0;
            case 'quad': return false; // handled by caller
            case 'knit': return (x + (y % 2)) % 2 === 0 && y % 2 === 0;
            case 'fluff': return (x * 3 + y * 5) % 4 === 0;
            case 'scan': return y % 2 === 0;
            case 'zig': return (Math.abs((x % 6) - 3) + (y % 6)) % 4 === 0;
            case 'stitch': return x % 2 === 0;
            case 'wrap': return ((x + Math.floor(y * 1.5)) % 6) < 2;
            case 'roll': return y % 3 === 2 || x % 7 === 0;
            case 'dash': return ((x + y) % 4) >= 2;
            default: return false;
        }
    }

    // ------------------------------------------------------------ styles
    // The drawing ops are geometry (rectangles, ellipses, polygons, lines), so they can be
    // evaluated on a grid of any fineness. S is how many samples per grid unit:
    //   arcade  S=1   the hat's own pixels, chunky on purpose (nearest-neighbour, 1 unit outline)
    //   pixel   S=3   a third of a unit: rounder curves, still visibly pixels
    //   smooth  S=16  smooth edges; the digit glyphs become strokes and the fabric textures
    //                 round off, because details that are pixel art in arcade are shapes here
    // Light from above, shade below and the outline work in grid units in every style, so a
    // hat keeps its look, only the fineness changes. svgHat() does the same as vector shapes.
    var STYLES = {
        arcade: { id: 'arcade', S: 1, smooth: false, label: 'Arcade' },
        pixel: { id: 'pixel', S: 3, smooth: false, label: 'Pixel' },
        smooth: { id: 'smooth', S: 16, smooth: true, label: 'Smooth' }
    };
    var style = STYLES.smooth;
    var CODES = Object.keys(PAL);
    var CODE = {};
    CODES.forEach(function (c, i) { CODE[c] = i + 1; });
    var RGB = {}, LIGHT = {}, DARK = {};
    CODES.forEach(function (c) {
        RGB[c] = hex(PAL[c]);
        LIGHT[c] = hex(mix(PAL[c], '#ffffff', 0.28));
        DARK[c] = hex(mix(PAL[c], '#000000', 0.22));
    });

    // the digits as strokes on a 2 x 4 grid (smooth style and SVG); arcade uses the 3x5 blocks in FONT
    var FONTV = {
        '0': [[0, 0, 2, 0, 2, 4, 0, 4, 0, 0]], '1': [[0, 1, 1, 0, 1, 4], [0, 4, 2, 4]],
        '2': [[0, 0, 2, 0, 2, 2, 0, 2, 0, 4, 2, 4]], '3': [[0, 0, 2, 0, 2, 4, 0, 4], [1, 2, 2, 2]],
        '4': [[0, 0, 0, 2, 2, 2], [2, 0, 2, 4]], '5': [[2, 0, 0, 0, 0, 2, 2, 2, 2, 4, 0, 4]],
        '6': [[2, 0, 0, 0, 0, 4, 2, 4, 2, 2, 0, 2]], '7': [[0, 0, 2, 0, 1, 2, 1, 4]],
        '8': [[0, 0, 2, 0, 2, 4, 0, 4, 0, 0], [0, 2, 2, 2]], '9': [[2, 2, 0, 2, 0, 0, 2, 0, 2, 4, 0, 4]],
        '?': [[0, 0, 2, 0, 2, 2, 1, 2, 1, 3], [1, 5, 1, 5]]
    };
    var CONTINUOUS = { rainbow: 1, beanie: 1, quad: 1 };

    function raster(h, st) {
        var W = h.w || 32, H = h.h || 24, S = st.S, smooth = st.smooth;
        var gw = W * S, gh = H * S;
        var g = new Uint8Array(gw * gh);
        function code(c) { return c === '.' ? 0 : (CODE[c] || 0); }
        function span(y, xa, xb, cd) { // fill samples whose centres lie between xa and xb (grid units)
            if (y < 0 || y >= gh) return;
            var i0 = Math.max(0, Math.ceil(xa * S - 0.5)), i1 = Math.min(gw - 1, Math.floor(xb * S - 0.5));
            for (var i = i0; i <= i1; i++) g[y * gw + i] = cd;
        }
        function rows(y0, y1) { return [Math.max(0, Math.floor(y0 * S)), Math.min(gh - 1, Math.ceil(y1 * S))]; }
        function rect(x, y, w, hh, cd) {
            var r = rows(y, y + hh);
            for (var sy = r[0]; sy <= r[1]; sy++) {
                var py = (sy + 0.5) / S;
                if (py >= y && py <= y + hh) span(sy, x, x + w, cd);
            }
        }
        function ellipse(cx, cy, rx, ry, cd) {
            var r = rows(cy - ry, cy + ry);
            for (var sy = r[0]; sy <= r[1]; sy++) {
                var dy = ((sy + 0.5) / S - cy) / ry, q = 1.0001 - dy * dy;
                if (q < 0) continue;
                var hw = rx * Math.sqrt(q);
                span(sy, cx - hw, cx + hw, cd);
            }
        }
        function poly(cd, pts) {
            var n = pts.length / 2, i, j, ymin = Infinity, ymax = -Infinity;
            for (i = 0; i < n; i++) { ymin = Math.min(ymin, pts[i * 2 + 1]); ymax = Math.max(ymax, pts[i * 2 + 1]); }
            var r = rows(ymin, ymax);
            for (var sy = r[0]; sy <= r[1]; sy++) {
                var py = (sy + 0.5) / S, xs = [];
                for (i = 0, j = n - 1; i < n; j = i++) {
                    var xi = pts[i * 2], yi = pts[i * 2 + 1], xj = pts[j * 2], yj = pts[j * 2 + 1];
                    if ((yi > py) != (yj > py)) xs.push((xj - xi) * (py - yi) / (yj - yi) + xi);
                }
                xs.sort(function (a, b) { return a - b; });
                for (i = 0; i + 1 < xs.length; i += 2) span(sy, xs[i], xs[i + 1], cd);
            }
        }
        function line(x0, y0, x1, y1, th, cd) {
            if (S === 1 && !smooth) { // the original pixel line: blocks of th x th along the line
                var steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)) * 2 + 1;
                for (var s = 0; s <= steps; s++) {
                    var lx = x0 + (x1 - x0) * s / steps, ly = y0 + (y1 - y0) * s / steps;
                    for (var a = 0; a < th; a++) for (var b = 0; b < th; b++) {
                        var px = Math.round(lx) + a, py = Math.round(ly) + b;
                        if (px >= 0 && py >= 0 && px < gw && py < gh) g[py * gw + px] = cd;
                    }
                }
                return;
            }
            capsule(x0 + th / 2, y0 + th / 2, x1 + th / 2, y1 + th / 2, th / 2, cd);
        }
        function capsule(ax, ay, bx, by, rad, cd) { // a round-ended stroke, centre line a to b
            var r = rows(Math.min(ay, by) - rad, Math.max(ay, by) + rad);
            var dx = bx - ax, dy = by - ay, len2 = dx * dx + dy * dy;
            for (var sy = r[0]; sy <= r[1]; sy++) {
                var py = (sy + 0.5) / S;
                var xa = Math.max(0, Math.floor((Math.min(ax, bx) - rad) * S)), xb = Math.min(gw - 1, Math.ceil((Math.max(ax, bx) + rad) * S));
                for (var sx = xa; sx <= xb; sx++) {
                    var px = (sx + 0.5) / S, t = len2 ? ((px - ax) * dx + (py - ay) * dy) / len2 : 0;
                    t = t < 0 ? 0 : t > 1 ? 1 : t;
                    var qx = px - (ax + t * dx), qy = py - (ay + t * dy);
                    if (qx * qx + qy * qy <= rad * rad * 1.0001) g[sy * gw + sx] = cd;
                }
            }
        }

        h.d.forEach(function (op) {
            var t = op[0], k, cd;
            if (t == 'r') {
                rect(op[1], op[2], op[3], op[4], code(op[5]));
            } else if (t == 'e') {
                ellipse(op[1], op[2], op[3], op[4], code(op[5]));
            } else if (t == 'p') {
                poly(code(op[1]), op[2]);
            } else if (t == 'l') {
                line(op[1], op[2], op[3], op[4], op[6] || 1, code(op[5]));
            } else if (t == 'd') {
                cd = code(op[1]);
                for (k = 0; k < op[2].length; k += 2) ellipse(op[2][k] + 0.5, op[2][k + 1] + 0.5, 0.5, 0.5, cd);
            } else if (t == 'g') {
                poly(code(op[5]), cogPoints(op));
            } else if (t == 't') {
                var str = op[3] == 'Y' ? nextNewYear() : op[3], sc = op[5] || 2;
                cd = code(op[4]);
                for (var ci = 0; ci < str.length; ci++) {
                    if (smooth && FONTV[str[ci]]) { // strokes, as thick as a glyph pixel
                        FONTV[str[ci]].forEach(function (pl) {
                            for (var q = 0; q + 3 < pl.length; q += 2) {
                                capsule(op[1] + ci * 4 * sc + (pl[q] + 0.5) * sc, op[2] + (pl[q + 1] + 0.5) * sc,
                                    op[1] + ci * 4 * sc + (pl[q + 2] + 0.5) * sc, op[2] + (pl[q + 3] + 0.5) * sc, sc * 0.5, cd);
                            }
                        });
                        continue;
                    }
                    var glyph = FONT[str[ci]];
                    if (!glyph) continue;
                    for (var gy = 0; gy < glyph.length; gy++) for (var gx = 0; gx < 3; gx++) {
                        if (glyph[gy][gx] == '1') rect(op[1] + ci * 4 * sc + gx * sc, op[2] + gy * sc, sc, sc, cd);
                    }
                }
            } else if (t == 'tx') {
                var from = code(op[5]), to = code(op[6]), mode = op[7];
                var ra = rows(op[2], op[2] + op[4]);
                var ca = Math.max(0, Math.floor(op[1] * S)), cb = Math.min(gw - 1, Math.ceil((op[1] + op[3]) * S));
                var ccx = op[1] + op[3] / 2, ccy = op[2] + op[4] / 2;
                // smooth style: the texture's cells are blended, so dots turn round and checks turn to diamonds
                var cellW = op[3] + 3, cellH = op[4] + 3, cells = null;
                if (smooth && !CONTINUOUS[mode]) {
                    cells = new Uint8Array(cellW * cellH);
                    for (var cy = 0; cy < cellH; cy++) for (var cx = 0; cx < cellW; cx++) {
                        cells[cy * cellW + cx] = patternHit(mode, Math.floor(op[1]) - 1 + cx, Math.floor(op[2]) - 1 + cy, op[1], op[2], op[3], op[4]) ? 1 : 0;
                    }
                }
                for (var sy = ra[0]; sy <= ra[1]; sy++) for (var sx = ca; sx <= cb; sx++) {
                    if (g[sy * gw + sx] !== from) continue;
                    var px = (sx + 0.5) / S, py = (sy + 0.5) / S;
                    if (px < op[1] || px >= op[1] + op[3] || py < op[2] || py >= op[2] + op[4]) continue;
                    if (mode == 'rainbow') { g[sy * gw + sx] = code(RAINBOW[Math.floor((py + px * 0.6) / 3) % RAINBOW.length]); continue; }
                    if (mode == 'beanie') { g[sy * gw + sx] = code(['R', 'Y', 'S', 'E'][Math.min(3, Math.max(0, Math.floor((px - 5) / 5.5)))]); continue; }
                    if (mode == 'quad') {
                        var an = Math.atan2((py - ccy) * 1.6, px - ccx);
                        var sec = Math.floor(((an + Math.PI * 2 + Math.PI / 4) % (Math.PI * 2)) / (Math.PI / 4));
                        if (sec % 2 === 0) g[sy * gw + sx] = to;
                        continue;
                    }
                    if (cells) {
                        var fx = px - 0.5, fy = py - 0.5, X0 = Math.floor(fx), Y0 = Math.floor(fy), u = fx - X0, v = fy - Y0;
                        var ox = X0 - (Math.floor(op[1]) - 1), oy = Y0 - (Math.floor(op[2]) - 1);
                        var val = cells[oy * cellW + ox] * (1 - u) * (1 - v) + cells[oy * cellW + ox + 1] * u * (1 - v) +
                            cells[(oy + 1) * cellW + ox] * (1 - u) * v + cells[(oy + 1) * cellW + ox + 1] * u * v;
                        if (val >= 0.5) g[sy * gw + sx] = to;
                    } else if (patternHit(mode, Math.floor(px), Math.floor(py), op[1], op[2], op[3], op[4])) g[sy * gw + sx] = to;
                }
            }
        });

        // light from above, shade below: a band one grid unit deep at the top and bottom edges of each shape
        var FW = (W + 2) * S, FH = (H + 2) * S;
        var art = document.createElement('canvas');
        art.width = FW; art.height = FH;
        var actx = art.getContext('2d');
        var img = actx.createImageData(FW, FH), d = img.data, K = CODE.k;
        for (var y = 0; y < gh; y++) for (var x = 0; x < gw; x++) {
            var cd2 = g[y * gw + x];
            if (!cd2) continue;
            var c = CODES[cd2 - 1], rgb = RGB[c];
            if (h.sh !== 0 && cd2 !== K) {
                if (y < S || !g[(y - S) * gw + x]) rgb = LIGHT[c];
                else if (y + S >= gh || !g[(y + S) * gw + x]) rgb = DARK[c];
            }
            var o = ((y + S) * FW + x + S) * 4;
            d[o] = rgb[0]; d[o + 1] = rgb[1]; d[o + 2] = rgb[2]; d[o + 3] = 255;
        }
        actx.putImageData(img, 0, 0);

        var cv = document.createElement('canvas');
        cv.width = FW; cv.height = FH;
        var ctx = cv.getContext('2d');
        if (h.ol !== 0) {
            // the dark outline: the shape's silhouette, stamped around itself
            var sil = document.createElement('canvas');
            sil.width = FW; sil.height = FH;
            var sctx = sil.getContext('2d');
            sctx.drawImage(art, 0, 0);
            sctx.globalCompositeOperation = 'source-in';
            sctx.fillStyle = PAL.k;
            sctx.fillRect(0, 0, FW, FH);
            if (smooth) {
                [[0.8, 16], [0.45, 8]].forEach(function (ring) {
                    for (var a = 0; a < ring[1]; a++) {
                        var an2 = a / ring[1] * Math.PI * 2;
                        ctx.drawImage(sil, Math.cos(an2) * ring[0] * S, Math.sin(an2) * ring[0] * S);
                    }
                });
            } else { // exactly one unit, up, down, left and right: the pixel-art outline
                [[S, 0], [-S, 0], [0, S], [0, -S]].forEach(function (o2) { ctx.drawImage(sil, o2[0], o2[1]); });
            }
        }
        ctx.drawImage(art, 0, 0);

        // where the hat really is, in image units: used to fit it in a frame
        var px8 = ctx.getImageData(0, 0, FW, FH).data, x0 = FW, y0 = FH, x1 = -1, y1 = -1, step = S >= 8 ? 2 : 1;
        for (var yy = 0; yy < FH; yy += step) for (var xx = 0; xx < FW; xx += step) {
            if (px8[(yy * FW + xx) * 4 + 3] > 20) {
                if (xx < x0) x0 = xx; if (xx > x1) x1 = xx; if (yy < y0) y0 = yy; if (yy > y1) y1 = yy;
            }
        }
        var bb = x1 < 0 ? [0, 0, W + 2, H + 2] : [x0 / S, y0 / S, (x1 + step) / S, (y1 + step) / S];
        return { canvas: cv, bb: bb };
    }
    function cogPoints(op) {
        var pts = [], teeth = op[4], R = op[3], n2 = teeth * 4;
        for (var q = 0; q < n2; q++) {
            var ang = q / n2 * Math.PI * 2, rr = (q % 4 < 2) ? R : R - 2;
            pts.push(op[1] + Math.cos(ang) * rr, op[2] + Math.sin(ang) * rr);
        }
        return pts;
    }

    var byId = {};
    HATS.forEach(function (h) {
        h.w = h.w || 32; h.h = h.h || 24; h.k = h.k || 'hat';
        byId[h.id] = h;
    });

    function made(h) { // the hat's rendering in the current style, made once
        if (h.img) return null;
        h._r = h._r || {};
        return h._r[style.id] || (h._r[style.id] = raster(h, style));
    }
    /** the hat's image (with a 1 unit outline margin): (w + 2) x (h + 2) grid units, at the style's fineness */
    function pixels(h) {
        if (h.img) return h.img;
        return made(h).canvas;
    }
    /**
     * the image to scale and rotate with: smooth is already fine enough; arcade and pixel are blown
     * up with hard edges (about 16 px per unit) first, so they stay chunky when turned and shrunk
     */
    function big(h) {
        if (h.img || style.smooth) return pixels(h);
        var r = made(h);
        if (r.big) return r.big;
        var f = Math.ceil(16 / style.S), px = r.canvas, cv = document.createElement('canvas');
        cv.width = px.width * f; cv.height = px.height * f;
        var c = cv.getContext('2d');
        c.imageSmoothingEnabled = false;
        c.drawImage(px, 0, 0, cv.width, cv.height);
        return (r.big = cv);
    }
    /** the visible part of the hat, in the editor's local units (origin at the head anchor): {x0, y0, x1, y1} */
    function bounds(h) {
        var b = h.img ? [0, 0, h.w + 2, h.h + 2] : made(h).bb;
        return { x0: b[0] - (h.a[0] + 1), y0: b[1] - (h.a[1] + 1), x1: b[2] - (h.a[0] + 1), y1: b[3] - (h.a[1] + 1) };
    }
    function setStyle(name) { if (STYLES[name]) style = STYLES[name]; return style.id; }

    // ------------------------------------------------------------ vector output
    function f2(v) { return String(Math.round(v * 1000) / 1000); }
    function pts2(a) { var o = []; for (var i = 0; i < a.length; i += 2) o.push(f2(a[i]) + ',' + f2(a[i + 1])); return o.join(' '); }
    /** one drawing op as SVG shape markup with the given fill (null when the op draws nothing) */
    function shapeSVG(op, fill) {
        var t = op[0], F = ' fill="' + fill + '"', k, out = [];
        if (t == 'r') return '<rect x="' + op[1] + '" y="' + op[2] + '" width="' + op[3] + '" height="' + op[4] + '"' + F + '/>';
        if (t == 'e') return '<ellipse cx="' + op[1] + '" cy="' + op[2] + '" rx="' + op[3] + '" ry="' + op[4] + '"' + F + '/>';
        if (t == 'p') return '<polygon points="' + pts2(op[2]) + '"' + F + '/>';
        if (t == 'g') return '<polygon points="' + pts2(cogPoints(op)) + '"' + F + '/>';
        if (t == 'l') {
            var th = op[6] || 1, r = th / 2;
            return '<line x1="' + f2(op[1] + r) + '" y1="' + f2(op[2] + r) + '" x2="' + f2(op[3] + r) + '" y2="' + f2(op[4] + r) +
                '" stroke="' + fill + '" stroke-width="' + th + '" stroke-linecap="round"/>';
        }
        if (t == 'd') {
            for (k = 0; k < op[2].length; k += 2) out.push('<circle cx="' + (op[2][k] + 0.5) + '" cy="' + (op[2][k + 1] + 0.5) + '" r="0.5"' + F + '/>');
            return out.join('');
        }
        if (t == 't') {
            var str = op[3] == 'Y' ? nextNewYear() : op[3], sc = op[5] || 2;
            for (var ci = 0; ci < str.length; ci++) (FONTV[str[ci]] || []).forEach(function (pl) {
                var p = [];
                for (var q = 0; q < pl.length; q += 2) p.push(f2(op[1] + ci * 4 * sc + (pl[q] + 0.5) * sc) + ',' + f2(op[2] + (pl[q + 1] + 0.5) * sc));
                if (p.length < 2) p.push(p[0]);
                out.push('<polyline points="' + p.join(' ') + '" fill="none" stroke="' + fill + '" stroke-width="' + sc + '" stroke-linecap="round" stroke-linejoin="round"/>');
            });
            return out.join('');
        }
        return null;
    }
    function opColor(op) { return op[0] == 'p' ? op[1] : op[0] == 'd' ? op[1] : op[0] == 'g' ? op[5] : op[0] == 't' ? op[4] : op[0] == 'l' ? op[5] : op[5]; }
    /** the shapes of a fabric texture, in colour to, as markup (rounded cells; sectors and stripes for the continuous ones) */
    function textureSVG(op) {
        var to = PAL[op[6]], mode = op[7], x0 = op[1], y0 = op[2], w = op[3], hh = op[4], out = [], X, Y;
        if (mode == 'rainbow') {
            var kmin = Math.floor((y0 + x0 * 0.6) / 3) - 1, kmax = Math.ceil((y0 + hh + (x0 + w) * 0.6) / 3) + 1;
            for (var k = kmin; k <= kmax; k++) {
                var c = PAL[RAINBOW[((k % 6) + 6) % 6]], xa = x0, xb = x0 + w;
                out.push('<polygon fill="' + c + '" points="' + pts2([xa, 3 * k - 0.6 * xa, xb, 3 * k - 0.6 * xb, xb, 3 * k + 3 - 0.6 * xb, xa, 3 * k + 3 - 0.6 * xa]) + '"/>');
            }
            return out.join('');
        }
        if (mode == 'beanie') {
            var cuts = [x0 - 1, 10.5, 16, 21.5, x0 + w + 1], cols = ['R', 'Y', 'S', 'E'];
            for (var i = 0; i < 4; i++) out.push('<rect x="' + cuts[i] + '" y="' + y0 + '" width="' + (cuts[i + 1] - cuts[i]) + '" height="' + hh + '" fill="' + PAL[cols[i]] + '"/>');
            return out.join('');
        }
        if (mode == 'quad') {
            var cx = x0 + w / 2, cy = y0 + hh / 2, R = 80;
            [0, 2, 4, 6].forEach(function (s) {
                var a0 = (45 * s - 45) * Math.PI / 180, a1 = 45 * s * Math.PI / 180, p = [cx, cy];
                for (var j = 0; j <= 8; j++) { var a = a0 + (a1 - a0) * j / 8; p.push(cx + R * Math.cos(a), cy + R * Math.sin(a) / 1.6); }
                out.push('<polygon fill="' + to + '" points="' + pts2(p) + '"/>');
            });
            return out.join('');
        }
        var d = [];
        for (Y = Math.floor(y0); Y < y0 + hh; Y++) for (X = Math.floor(x0); X < x0 + w; X++) {
            if (patternHit(mode, X, Y, x0, y0, w, hh)) d.push('M' + (X + 0.15) + ' ' + (Y + 0.15) + 'h0.7v0.7h-0.7z');
        }
        return d.length ? '<path fill="' + to + '" stroke="' + to + '" stroke-width="0.3" stroke-linejoin="round" d="' + d.join('') + '"/>' : '';
    }
    /**
     * A hat as SVG, in the hat's own art coordinates (grid units, origin at the top-left of the art, no margin).
     * Returns { defs, body, w, h }: defs go in <defs>; body is the markup that draws it (outline, art,
     * light and shade) with the 1 unit margin around it left to the caller.
     * Where it differs from the raster: the outline is a square-cornered dilation (feMorphology),
     * the light and shade bands are the same one-unit rims made with filters, fabric textures are
     * rounded cells, and the "from" regions of a texture are rebuilt by replaying the ops that came
     * before it, so a texture never paints over a shape that was drawn on top of its colour.
     */
    function svgHat(h, pre) {
        var ops = h.d, W = h.w || 32, H = h.h || 24, n = 0, defs = [], content = '', i, j;
        var area = 'maskUnits="userSpaceOnUse" x="-2" y="-2" width="' + (W + 4) + '" height="' + (H + 4) + '"';
        function drawable(op) { return op[0] != 'tx'; }
        for (i = 0; i < ops.length; i++) {
            var op = ops[i];
            if (drawable(op)) {
                var col = opColor(op);
                if (col === '.') {
                    var id = pre + 'c' + (n++);
                    defs.push('<mask id="' + id + '" ' + area + '><rect x="-2" y="-2" width="' + (W + 4) + '" height="' + (H + 4) + '" fill="#fff"/>' + shapeSVG(op, '#000') + '</mask>');
                    content = '<g mask="url(#' + id + ')">' + content + '</g>';
                } else if (PAL[col]) {
                    content += shapeSVG(op, PAL[col]) || '';
                }
            } else {
                var tex = textureSVG(op);
                if (!tex) continue;
                var mid = pre + 'm' + (n++), rid = pre + 'r' + (n++), m = '<rect x="-2" y="-2" width="' + (W + 4) + '" height="' + (H + 4) + '" fill="#000"/>';
                for (j = 0; j < i; j++) {
                    var q = ops[j];
                    if (!drawable(q)) continue;
                    m += shapeSVG(q, opColor(q) === op[5] ? '#fff' : '#000') || '';
                }
                defs.push('<mask id="' + mid + '" ' + area + '>' + m + '</mask>');
                defs.push('<clipPath id="' + rid + '"><rect x="' + op[1] + '" y="' + op[2] + '" width="' + op[3] + '" height="' + op[4] + '"/></clipPath>');
                content += '<g clip-path="url(#' + rid + ')"><g mask="url(#' + mid + ')">' + tex + '</g></g>';
            }
        }
        var art = pre + 'art', fa = 'filterUnits="userSpaceOnUse" x="-2" y="-2" width="' + (W + 4) + '" height="' + (H + 4) + '"';
        defs.push('<g id="' + art + '">' + content + '</g>');
        var body = '';
        if (h.ol !== 0) {
            defs.push('<filter id="' + pre + 'o" ' + fa + '><feMorphology in="SourceAlpha" operator="dilate" radius="0.8" result="d"/>' +
                '<feFlood flood-color="' + PAL.k + '"/><feComposite in2="d" operator="in"/></filter>');
            body += '<use href="#' + art + '" filter="url(#' + pre + 'o)"/>';
        }
        body += '<use href="#' + art + '"/>';
        if (h.sh !== 0) {
            defs.push('<filter id="' + pre + 's" ' + fa + '>' +
                '<feOffset in="SourceAlpha" dy="1" result="dn"/><feComposite in="SourceAlpha" in2="dn" operator="out" result="top"/>' +
                '<feFlood flood-color="#fff" flood-opacity="0.28"/><feComposite in2="top" operator="in" result="L"/>' +
                '<feOffset in="SourceAlpha" dy="-1" result="up"/><feComposite in="SourceAlpha" in2="up" operator="out" result="b0"/>' +
                '<feComposite in="b0" in2="top" operator="out" result="b1"/>' +
                '<feFlood flood-color="#000" flood-opacity="0.22"/><feComposite in2="b1" operator="in" result="D"/>' +
                '<feMerge><feMergeNode in="L"/><feMergeNode in="D"/></feMerge></filter>');
            body += '<use href="#' + art + '" filter="url(#' + pre + 's)"/>';
        }
        return { defs: defs.join(''), body: body, w: W, h: H };
    }
    /** a hat on its own as a standalone SVG file (viewBox set, no scripts, no external references) */
    function svgStandalone(h) {
        var s = svgHat(h, 'h');
        var W = s.w + 2, H = s.h + 2, px = 16;
        return '<?xml version="1.0" encoding="UTF-8"?>\n' +
            '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + W + ' ' + H + '" width="' + W * px + '" height="' + H * px + '" role="img">\n' +
            '<title>' + String(h.n).replace(/&/g, '&amp;').replace(/</g, '&lt;') + '</title>\n' +
            '<desc>A hat from the Hat Dash Wardrobe, drawn for Hat Dash (not Stack Exchange artwork).</desc>\n' +
            '<defs>' + s.defs + '</defs>\n<g transform="translate(1 1)">' + s.body + '</g>\n</svg>\n';
    }

    // ------------------------------------------------------------ a picture wearing hats
    // The Wardrobe's own placement maths (wardrobe/wardrobe.js: box, unit, layerMatrix, localRect,
    // drawLayer, keepInside, UNICORN_HEAD), for pages that draw a hat on a picture without the editor:
    // the leaderboard's rows (play/js/board-hats.js). The editor still has its copy inside its closure;
    // these lines must give the same picture.
    var DEG = Math.PI / 180, INSET = 0.8;
    // where a hat sits on the Wardrobe's unicorn: on top of its own top hat
    var UNICORN_HEAD = { x: 0.645, y: 0.215, s: 0.26, r: -8 };
    /** the picture's square in a frame of side n: inset to 80%, bottom-centred, so a hat can overhang */
    function frameBox(n, inset) {
        if (inset === false) return { x: 0, y: 0, w: n, h: n };
        var w = n * INSET;
        return { x: (n - w) / 2, y: n - w, w: w, h: w };
    }
    function layerMatrix(H, L, b) {
        var k = L.s * b.w / H.a[2];
        return { ox: b.x + L.x * b.w, oy: b.y + L.y * b.h, k: k, c: Math.cos(L.r * DEG), sn: Math.sin(L.r * DEG), f: L.f ? -1 : 1 };
    }
    /** a hat that would stick out of the frame at this spot is made smaller (down to 60%) so it stays in */
    function placeOnHead(H, head, inset) {
        var p = { x: head.x, y: head.y, s: head.s, r: head.r, f: false }, floor = p.s * 0.6, pad = 0.02, b = frameBox(1, inset), r = bounds(H);
        for (var i = 0; i < 12 && p.s > floor; i++) {
            var m = layerMatrix(H, p, b), x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
            [[r.x0, r.y0], [r.x1, r.y0], [r.x1, r.y1], [r.x0, r.y1]].forEach(function (c) {
                var lx = c[0] * m.k * m.f, ly = c[1] * m.k, wx = m.ox + lx * m.c - ly * m.sn, wy = m.oy + lx * m.sn + ly * m.c;
                x0 = Math.min(x0, wx); y0 = Math.min(y0, wy); x1 = Math.max(x1, wx); y1 = Math.max(y1, wy);
            });
            if (x0 >= pad && y0 >= pad && x1 <= 1 - pad && y1 <= 1 - pad) break;
            p.s = Math.max(floor, p.s * 0.93);
        }
        return p;
    }
    /**
     * Draw picture (any drawable, square; null for none) in a frame of side n px, then each layer
     * { h: hat id, x, y, s, r, f } in frame units, as the Wardrobe places them. opts.inset: false for
     * no overhang room.
     */
    function compose(ctx, n, picture, layers, opts) {
        var inset = !(opts && opts.inset === false), b = frameBox(n, inset);
        if (picture) {
            ctx.imageSmoothingEnabled = true;
            ctx.imageSmoothingQuality = 'high';
            ctx.drawImage(picture, b.x, b.y, b.w, b.h);
        }
        (layers || []).forEach(function (L) {
            var H = byId[L.h];
            if (!H) return;
            var m = layerMatrix(H, L, b);
            ctx.save();
            ctx.translate(m.ox, m.oy);
            ctx.rotate(L.r * DEG);
            ctx.scale(m.f * m.k, m.k);
            ctx.imageSmoothingEnabled = true;
            ctx.imageSmoothingQuality = 'high';
            ctx.drawImage(big(H), -(H.a[0] + 1), -(H.a[1] + 1), (H.w || 32) + 2, (H.h || 24) + 2);
            ctx.restore();
        });
    }

    root.HatWardrobe = {
        PAL: PAL, GROUPS: GROUPS, HATS: HATS, byId: byId, pixels: pixels, big: big, bounds: bounds,
        STYLES: STYLES, setStyle: setStyle, style: function () { return style; },
        svgHat: svgHat, svgStandalone: svgStandalone,
        compose: compose, placeOnHead: placeOnHead, UNICORN_HEAD: UNICORN_HEAD
    };
})(window);
