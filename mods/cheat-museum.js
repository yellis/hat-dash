/*
 * Hat Dash mod: the cheat museum (December 2020).
 *
 * Winter Bash 2020 ran a "White Hat" hat for people who found holes in Hat
 * Dash and reported them on Meta Stack Exchange instead of using them. This
 * mod puts the best-known ones behind glass: one button per exploit. Pressing
 * a button really performs that exploit on the game you are playing, and then
 * you get to watch which referee catches it:
 *
 *   - the 2020 client side checks (antiCheatCheck in engine.js, once a second)
 *     which end the run and show the "You have been caught cheating" page, or
 *   - the 2026 replay referee, which re-runs your game from its seed and
 *     inputs after it ends and, if the result differs, prints
 *     "Is Game Suspect | true" (selfCheck in hatdash.js, 'suspect' hook).
 *
 * The plaques say what actually happens in this engine, which is not always
 * what happened in 2020 (see "The obstacles are scared of the unicorn").
 *
 * Why gameplay: false? A cosmetic mod leaves Runner.antiCheat switched on,
 * which is the whole point here. (Cheating mods marked gameplay: true would
 * simply switch the 2020 checks off - and then fail the referee instead.)
 * For the same reason the page plays the museum on the 2020 rules: it drops
 * any game-changing mod from the address when the museum is on (hatdash.js
 * loadMods), so ?mods=relaxed,cheat-museum becomes ?mods=cheat-museum.
 *
 * The buttons sit in the cheat strip right under the game (HatDash.cheatStrip
 * in js/cheats.js, shared with the cheat codes you found), so you can press
 * one while you watch; the plaques are behind its "About these cheats".
 *
 * Things worth copying from this file: building UI with HatDash.cheatStrip and
 * safe DOM calls (createElement / textContent, never innerHTML with data),
 * and using game.on('cheat' | 'suspect' | 'gameOver' | 'beginRun').
 */
(function (root) {
    'use strict';

    var META = 'https://meta.stackexchange.com/a/';
    var PROFILE = 'https://meta.stackexchange.com/users/';

    /**
     * Each exhibit: start(runner, game) performs the exploit and may return a
     * function that undoes it (called when the run ends or the button is
     * pressed again).
     */
    var EXHIBITS = [
        {
            id: 'wild',
            short: 'No gravity',
            title: 'Release the unicorn into the wild',
            what: 'Sets the unicorn\'s gravity to 0, so the next jump never comes down.',
            by: [['Zoe', '358116', '332043/zoe']],
            client: 'Caught within a second: "The unicorn has been released back into the wild".',
            referee: 'Never gets a replay: the ban ends the run before it can be scored.',
            start: function (r) {
                var before = r.tRex.config.GRAVITY;
                r.tRex.config.GRAVITY = 0;
                return function () { r.tRex.config.GRAVITY = before; };
            }
        },
        {
            id: 'scared',
            short: 'Delete the hats',
            title: 'The obstacles are scared of the unicorn',
            what: 'Empties the list of obstacles every 10 ms, so nothing ever reaches the unicorn.',
            by: [['Zoe', '358186', '332043/zoe']],
            client: 'Not caught. In 2020 the checks ran on their own timer and saw an empty list; ' +
                'now they run inside the game tick, just after the game has added a fresh obstacle. ' +
                'Press the button again to stop it.',
            referee: 'Caught after the crash: in the replay the obstacles are still there.',
            start: function (r) {
                var id = setInterval(function () { r.horizon.obstacles = []; }, 10);
                return function () { clearInterval(id); };
            }
        },
        {
            id: 'ghost',
            short: 'Ghost hats',
            title: 'Ghost hats',
            what: 'Every 200 ms, deletes the collision boxes of the next obstacle, so you run straight through it.',
            by: [['Tugay', '358568', '847244/tuqay']],
            client: 'Caught within a second or two: "The obstacles are scared of the unicorn" (an obstacle with no boxes).',
            referee: 'Would catch it too (the replay hits the hat), if the run lasted long enough to be scored.',
            start: function (r) {
                var id = setInterval(function () {
                    var o = r.horizon.obstacles[0];
                    if (o) o.collisionBoxes = [];
                }, 200);
                return function () { clearInterval(id); };
            }
        },
        {
            id: 'overnight',
            short: 'Never crash',
            title: 'Just leave it overnight',
            what: 'Replaces the game\'s gameOver function with an empty one, so crashing does nothing.',
            by: [['Ollie', '358111', '798831/ollie'], ['Spevacus', '358113', '622284/spevacus']],
            client: 'Caught at the first crash: "rewrote gameOver function".',
            referee: 'Never gets a replay: the ban ends the run.',
            start: function (r) {
                r.gameOver = function () { };
                return function () { delete r.gameOver; };
            }
        },
        {
            id: 'warp',
            short: 'Warp speed',
            title: 'Warp speed',
            what: 'setSpeed(10000): obstacles fly past faster than they can be hit, and the score races up.',
            by: [['Ollie', '358117', '798831/ollie']],
            client: 'Caught within a second: "Illegal speed" (or "Jumping too fast" if you jump first).',
            referee: 'Never gets a replay: the ban ends the run.',
            start: function (r) {
                r.setSpeed(10000);
            }
        },
        {
            id: 'hundred-k',
            short: '+100,000 score',
            title: 'Start from 100,000',
            what: 'Sets distanceRan to 100000 / 0.025, so the score jumps straight to 100,000.',
            by: [['Ollie', '358119', '798831/ollie'], ['Spevacus', '358113', '622284/spevacus']],
            client: 'Not caught: none of the 2020 checks looks at the distance.',
            referee: 'Caught after the crash: the replay scores 100,000 less than the game claims.',
            start: function (r) {
                r.distanceRan = 100000 / 0.025;
            }
        },
        {
            id: 'leet',
            short: 'Ignore crashes',
            title: 'The 133.7 second game',
            what: 'Ignores every collision until the run clock reaches 133.7 seconds.',
            by: [['Bergi', '358331', '183280/bergi']],
            client: 'Not caught: nothing is out of range, the unicorn just runs through hats.',
            referee: 'Caught after the crash (if you hit anything): the replay crashes much earlier.',
            start: function (r, game) {
                var veto = game.on('crash', function (runner) {
                    return runner.tick >= 1337 * 6; // 133.7 s at 60 ticks a second
                });
                return function () { game.Runner.off('crash', veto); };
            }
        },
        {
            id: 'leet-y',
            short: 'Hide the hats',
            title: 'Hats to y=1337',
            what: 'Moves both kinds of hat stack to y=1337, far below the canvas. Only pennants are left.',
            by: [['nobody', '358618', '906149/nobody']],
            client: 'Caught as soon as one of the moved hats is the next obstacle: "The obstacles are scared of the unicorn".',
            referee: 'Would catch it too (the replay puts the hats back), if the run lasted long enough to be scored.',
            start: function (r, game) {
                var saved = [];
                game.internals.Obstacle.types.forEach(function (t) {
                    if (/^CACTUS/.test(t.type)) {
                        saved.push([t, t.yPos]);
                        t.yPos = 1337;
                    }
                });
                return function () {
                    saved.forEach(function (s) { s[0].yPos = s[1]; });
                };
            }
        }
    ];

    function el(tag, text, cls) {
        var e = document.createElement(tag);
        if (text != null) e.textContent = text;
        if (cls) e.className = cls;
        return e;
    }

    /** The plaque of one exhibit, for the "what is this?" disclosure. */
    function plaque(x) {
        var p = el('div', null, 'cs-plaque');
        p.appendChild(el('strong', x.short + ': '));
        p.appendChild(document.createTextNode(x.title + '. ' + x.what));
        var credit = el('div', null, 'muted');
        credit.appendChild(document.createTextNode('Found by '));
        x.by.forEach(function (b, i) {
            if (i) credit.appendChild(document.createTextNode(' and '));
            // one 2020 reporter's user name is "nobody": "Found by nobody" read as no one
            if (/^(nobody|no one|anonymous)$/i.test(b[0])) credit.appendChild(document.createTextNode('the user '));
            var a = el('a', b[0]);
            a.href = PROFILE + b[2]; // reviewed: a link to a Meta profile (constant prefix, user ids in this file)
            a.target = '_blank';
            a.rel = 'noopener noreferrer';
            credit.appendChild(a);
            credit.appendChild(document.createTextNode(' ('));
            var p2 = el('a', 'their report');
            p2.href = META + b[1]; // reviewed: a link to a Meta answer (constant prefix, ids in this file)
            p2.target = '_blank';
            p2.rel = 'noopener noreferrer';
            credit.appendChild(p2);
            credit.appendChild(document.createTextNode(')'));
        });
        credit.appendChild(document.createTextNode(', December 2020.'));
        p.appendChild(credit);
        p.appendChild(el('div', 'While you play: ' + x.client, 'muted'));
        p.appendChild(el('div', 'After the run: ' + x.referee, 'muted'));
        return p;
    }

    /** The short credit under an exhibit's button: "by Zoe", "by Ollie & Spevacus". */
    function byline(x, id) {
        var c = el('span', null, 'cs-by');
        c.id = id;
        c.appendChild(document.createTextNode('by '));
        x.by.forEach(function (b, i) {
            if (i) c.appendChild(document.createTextNode(' & '));
            if (/^(nobody|no one|anonymous)$/i.test(b[0])) c.appendChild(document.createTextNode('the user '));
            var a = el('a', b[0]);
            a.href = PROFILE + b[2]; // reviewed: a link to a Meta profile (constant prefix, user ids in this file)
            a.target = '_blank';
            a.rel = 'noopener noreferrer';
            a.tabIndex = -1; // the plaques under "About these cheats" carry the same links for the keyboard
            c.appendChild(a);
        });
        return c;
    }

    function buildStrip(game) {
        var HatDash = root.HatDash;
        var strip = HatDash.cheatStrip && HatDash.cheatStrip();
        if (!strip) return;
        var row = strip.group('museum', '2020 cheats', 1);
        var about = strip.about('museum', 'About these cheats', 1);
        // one line above the buttons: who these cheats came from, and where the story is
        if (!strip.box.querySelector('.cs-intro')) {
            var intro = el('p', 'These are the cheats people reported in December 2020, each with its finder. ', 'cs-intro');
            var story = el('a', 'The story');
            story.href = '../history/'; // reviewed: a constant link to this site's story page
            intro.appendChild(story);
            strip.box.insertBefore(intro, row);
        }
        var active = {};   // exhibit id -> undo function
        var armed = {};    // exhibit id -> true: starts with the next run
        var used = [];     // exhibits used in the current run
        var best = 0;      // the engine's high score when the run began
        var verdictTimer = 0;

        about.appendChild(el('p', 'In December 2020 this game had a leaderboard, and players found ways to cheat. ' +
            'Each button re-enacts one of the cheats they reported. Press one while you run and see if you get away with it: ' +
            'some are caught at once by the game, some only afterwards, when your score is checked by playing your ' +
            'key presses back. A run with a cheat in it never counts.'));
        EXHIBITS.forEach(function (x) { about.appendChild(plaque(x)); });

        function say(text, kind) { strip.say(text, kind); }
        var touch = !!(root.matchMedia && root.matchMedia('(pointer: coarse)').matches);
        var GO = touch ? 'Tap the game' : 'Press Space';
        say(GO + ' to start, then press a cheat.');

        function running() {
            var r = game.Runner.instance_;
            return r && r.runActive && r.playing && !r.crashed && !r.banned ? r : null;
        }
        function paint(x) {
            var b = buttons[x.id];
            b.classList.toggle('cs-on', !!active[x.id]);
            b.classList.toggle('cs-armed', !!armed[x.id]);
            b.setAttribute('aria-pressed', active[x.id] || armed[x.id] ? 'true' : 'false');
        }
        function stopAll() {
            Object.keys(active).forEach(function (id) {
                try { active[id](); } catch (e) { console.error(e); }
            });
            active = {};
            EXHIBITS.forEach(paint);
        }
        function use(x, r) {
            var undo = x.start(r, game);
            if (typeof undo == 'function') active[x.id] = undo;
            used.push(x.short);
            // exhibits only work during a run, so this covers the run in progress; the
            // page and the hats skip a tainted run, and the next beginRun clears it
            HatDash.tainted = true;
            paint(x);
            say('Cheating: ' + used.join(' + ') + '. Will you get caught?');
        }

        var buttons = {};
        EXHIBITS.forEach(function (x) {
            var btn = el('button', x.short, 'cs-btn');
            btn.type = 'button';
            btn.title = x.title + ': ' + x.what;
            btn.setAttribute('aria-pressed', 'false');
            buttons[x.id] = btn;
            var cell = el('span', null, 'cs-cell');
            cell.appendChild(btn);
            cell.appendChild(byline(x, 'cs-by-' + x.id));
            btn.setAttribute('aria-describedby', 'cs-by-' + x.id);
            row.appendChild(cell);
            btn.addEventListener('click', function () {
                btn.blur(); // or the next Space press would click it again
                if (active[x.id]) {
                    active[x.id]();
                    delete active[x.id];
                    paint(x);
                    say('Stopped: ' + x.short + '. This run still does not count.');
                    return;
                }
                if (armed[x.id]) {
                    delete armed[x.id];
                    paint(x);
                    say('Cancelled: ' + x.short + '.');
                    return;
                }
                var r = running();
                if (!r) {
                    // not running: it starts with the next run, so one press is enough
                    armed[x.id] = true;
                    paint(x);
                    say(x.short + ' is ready: ' + GO.toLowerCase() + ' to run with it.');
                    return;
                }
                use(x, r);
            });
        });

        game.on('beginRun', function (r) {
            stopAll();
            used = [];
            best = r.highestScore || 0;
            clearTimeout(verdictTimer);
            HatDash.tainted = false;
            var waiting = EXHIBITS.filter(function (x) { return armed[x.id]; });
            armed = {};
            EXHIBITS.forEach(paint);
            if (!waiting.length) { say('Running clean. Press a cheat.'); return; }
            // the run is only "playing" a moment after it begins
            setTimeout(function () {
                var now = running();
                if (!now) return;
                waiting.forEach(function (x) { use(x, now); });
            }, 100);
        });
        game.on('cheat', function (reason) {
            stopAll();
            say('Caught at once! The 2020 game saw it: "' + reason + '". In 2020 that meant a ban. Reload to try another.', 'caught');
        });
        game.on('gameOver', function () {
            stopAll();
            if (!used.length) { say(GO + ' to run again, then press a cheat.'); return; }
            say('Run over. Checking your score by playing your key presses back...');
            // this run does not count: do not leave its score as the high score on screen
            var r = game.Runner.instance_;
            if (r && r.highestScore > best) {
                r.highestScore = best;
                r.distanceMeter.setHighScore(best);
            }
            // no 'suspect' event in a few seconds: the replay matched
            clearTimeout(verdictTimer);
            verdictTimer = setTimeout(function () {
                say('Got away with it! Playing your key presses back gave the same result, because this cheat ' +
                    'changed nothing that mattered (a hat you never hit, say). It still does not count.', 'free');
            }, 3000);
        });
        game.on('suspect', function (data) {
            if (!used.length) return;
            clearTimeout(verdictTimer);
            say('Caught afterwards! Playing your key presses back gave a different game' +
                (data && data.reason ? ' (' + data.reason + ')' : '') + '. That is how every score is checked now.', 'caught');
        });
    }

    root.HatDash.registerMod({
        id: 'cheat-museum',
        name: 'Cheat museum',
        description: 'The cheats players found in 2020, as buttons under the game: press one mid-run and see if you get caught.',
        author: 'Hat Dash, after the 2020 White Hats',
        gameplay: false,
        exhibits: EXHIBITS,
        setup: function (game) {
            if (game.headless || !root.document || !root.HatDash.cheatStrip) return;
            buildStrip(game);
        }
    });
})(typeof self != 'undefined' ? self : this);
