/*
 * Hat Dash mod: commentary.
 *
 * A small caption at the bottom of the game (clear of the stopwatch, the time
 * machine's era caption and the stage captions at the top) reacts to what happens: the first
 * jump, close shaves, dodged downvotes, score milestones (read as site
 * privileges, naturally) and, at the end, the close reason.
 *
 * How: it listens to the hooks (beginRun, jump, crash, gameOver) and watches
 * the obstacles in 'draw' to spot near misses. Captions are drawn on the
 * canvas in 'draw'; the last one is drawn straight onto the canvas in
 * 'gameOver', since the game stops ticking (and drawing) after a crash.
 *
 * Cosmetic: it never changes the game, and picks its lines with Math.random
 * (never game.rng(), which belongs to the course).
 */
(function (root) {
    'use strict';

    var START = [
        'New question posted. Be nice, it is their first.',
        'A wild unicorn appears in the review queue.',
        'Asked just now by a unicorn with 1 reputation.'
    ];
    var FIRST_JUMP = [
        'First jump! Welcome to the community.',
        'Look at that: a first post that is not spam.'
    ];
    var NEAR = [
        'Close shave! Edited inside the grace period.',
        'That hat nearly got a close vote.',
        'Missed by a pixel. Nobody saw. Probably.'
    ];
    var PENNANT = [
        'Dodged a downvote.',
        'That downvote flew straight past. No comment left.',
        'Pennant evaded. Serial voting reversed.'
    ];
    var MILESTONES = [
        [100, '100: privilege unlocked, comment everywhere.'],
        [250, '250: you can now see your own close votes.'],
        [500, '500: welcome to the review queues.'],
        [700, 'Night mode: the rep recalc runs at midnight.'],
        [1000, '1,000: you can now see deleted hats.'],
        [2000, '2,000: edit any hat without review.'],
        [3000, '3,000: cast close votes. Use them kindly.'],
        [5000, '5,000: you could run for moderator now.'],
        [10000, '10k! Moderator tools unlocked. Breathe.'],
        [20000, '20k: trusted user. The hats trust you too.']
    ];
    var CLOSED = [
        'Closed as off-topic.',
        'Closed as a duplicate of an earlier hat.',
        'Closed: needs more focus.',
        'Put on hold: unclear what the unicorn is jumping.',
        'Closed: opinion-based. The hat had opinions.'
    ];
    var DOWNVOTED = [
        'Downvoted. No comment left, as usual.',
        'Closed: hit by a downvote in flight.'
    ];
    var REOPENED = ['Reopened after edits!', 'Undeleted. Still in the game.'];

    function pick(list) { return list[(Math.random() * list.length) | 0]; }

    root.HatDash.registerMod({
        id: 'commentary',
        name: 'Commentary',
        description: 'Captions that react to the run, Stack Exchange style.',
        author: 'Hat Dash',
        gameplay: false,
        setup: function (game) {
            if (game.headless) return;
            var caption = null;      // { text, tick }
            var milestone = 0;
            var watched = null;      // obstacle being passed, and how close it got
            var closest = 1e9;
            var crashInfo = null;
            var jumped = false;
            var said = {};

            function say(text, r, force) {
                // do not interrupt a caption that has just appeared
                if (!force && caption && r.tick - caption.tick < 50) return;
                caption = { text: text, tick: r.tick };
            }

            function paint(ctx, text, alpha) {
                ctx.save();
                ctx.globalAlpha = alpha;
                // the 600px world is shown ~330px wide on a phone: bigger there
                var cw = ctx.canvas && ctx.canvas.clientWidth, size = cw > 0 && cw < 500 ? 20 : 12;
                ctx.font = 'bold ' + size + 'px Consolas, Menlo, monospace';
                ctx.textAlign = 'center';
                ctx.textBaseline = 'bottom';
                var w = Math.min(ctx.measureText(text).width, 588);
                ctx.fillStyle = 'rgba(255,255,255,0.75)';
                ctx.fillRect(300 - w / 2 - 4, 148 - size - 2, w + 8, size + 3);
                ctx.fillStyle = '#8a2456';
                ctx.fillText(text, 300, 148, 588);
                ctx.restore();
            }

            game.on('beginRun', function (r) {
                milestone = 0;
                watched = null;
                crashInfo = null;
                jumped = false;
                said = {};
                caption = null;
                say(pick(START), r, true);
            });

            game.on('jump', function (r) {
                if (!jumped && r.runActive) {
                    jumped = true;
                    say(pick(FIRST_JUMP), r, true);
                }
            });

            game.on('crash', function (r, obstacle) {
                crashInfo = { tick: r.tick, pennant: obstacle.typeConfig.type == 'PTERODACTYL' };
            });

            game.on('gameOver', function (result, r) {
                var text = crashInfo && crashInfo.pennant ? pick(DOWNVOTED) : pick(CLOSED);
                paint(r.canvasCtx, text, 1);
            });

            game.on('draw', function (ctx, r) {
                if (!r.runActive) return;
                var t = r.tRex;

                // a crash some other mod (nine-lives) survived
                if (crashInfo && crashInfo.tick == r.tick) {
                    say(pick(REOPENED), r, true);
                    crashInfo = null;
                }

                // near misses: track the obstacle passing the unicorn
                var o = r.horizon.obstacles[0];
                if (o && o.xPos < t.xPos + t.config.WIDTH && o.xPos + o.width > t.xPos) {
                    if (watched !== o) { watched = o; closest = 1e9; }
                    // how far the unicorn's feet were above the top of a hat or
                    // low pennant (high pennants are simply walked under)
                    if (o.yPos >= 85) closest = Math.min(closest, o.yPos - (t.yPos + t.config.HEIGHT));
                } else if (watched && watched.xPos + watched.width <= t.xPos) {
                    var w = watched;
                    watched = null;
                    if (w.typeConfig.type == 'PTERODACTYL' && !said.pennant) {
                        said.pennant = true;
                        say(pick(PENNANT), r);
                    } else if (closest < 4) {
                        say(pick(NEAR), r);
                    }
                }

                // milestones
                var score = r.distanceMeter.getActualDistance(Math.ceil(r.distanceRan));
                while (milestone < MILESTONES.length && score >= MILESTONES[milestone][0]) {
                    say(MILESTONES[milestone][1], r, true);
                    milestone++;
                }

                if (caption) {
                    var age = r.tick - caption.tick;
                    if (age > 150) {
                        caption = null;
                    } else {
                        paint(ctx, caption.text, Math.min(1, age / 8, (150 - age) / 20));
                    }
                }
            });
        }
    });
})(typeof self != 'undefined' ? self : this);
