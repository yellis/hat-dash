/*
 * Hat Dash mod: relaxed, shown to players as "Arcade": the default rules.
 * (The id stays 'relaxed': it is in replay codes, board names and golden
 * replays, and ?mods=relaxed links keep working. Only the name changed.)
 * The play page loads it when the address names no game-changing mod and the
 * player has not chosen Classic (js/hatdash.js, 'rules').
 *
 * Classic keeps speeding up to 26 (the engine's cap). Measured with the
 * simulator over 40 courses, a classic run is at speed ~12 by 600 points
 * (Winter Bash 2015, about 45 s in) and ~18 by 1650 (2022): too fast for most
 * people, who then never see the later years. Arcade is for them:
 *
 *   - the speed climbs as in classic up to RELAXED_MAX (10): classic's speed
 *     at about 300 points, which most people manage. From there it keeps
 *     climbing, but slowly and, in the first lap, never past RELAXED_MAX + RAMP_ADD (14, classic's
 *     speed at about 900 points): RAMP_ADD × s / (s + RAMP_K) on top, s being
 *     the points past RAMP_FROM. Each year is a little quicker than the last
 *     and a long run gets hard, but it never becomes unplayable. (Average
 *     physics: 10.8 at 600 points, 12.0 at 1500, 12.6 at 2500, 13.0 at 4000;
 *     classic is at 26 by 4000.) If another mod sets MAX_SPEED itself
 *     (Crescendo), the ramp leaves it alone.
 *   - the gaps between obstacles get a little more flat room (gap coefficient
 *     0.75 instead of 0.65). The part of a gap that grows with speed (the
 *     part that makes a jump long enough) is not touched, so at a steady 10
 *     every gap is at least as fair as classic's at the same speed.
 *   - a forgiving unicorn: only its body counts in a crash. The tail, the
 *     hat and the horn pass through hats and pennants, and the body, neck and
 *     face boxes are FORGIVE (2) px smaller all round. Brushing a hat with
 *     your tail is never what ends an Arcade run. (The Hitboxes mod shows it.)
 *   - pickups (since December 2026): about one stack of hats in ten has a
 *     gold coin floating high above it, near the peak of a full jump (the
 *     run's own peak, as its jumps so far reached it, plus REACH). A high
 *     jump whose top passes through the coin takes it; a hop or an early
 *     drop passes under it, so taking one is a choice. Its power:
 *       SHIELD   the next hit does not count: the hat stack is knocked away
 *                and the run goes on. One at a time.
 *       SLOW-MO  SLOW_TICKS (5 s) at SLOW_FACTOR (70 %) of the speed, easing
 *                back over the last second. Obstacles placed meanwhile get
 *                the gap they would have had at full speed, so nothing is
 *                tighter when the speed comes back.
 *       FEATHER  FEATHER_JUMPS (3) jumps in the air: press jump mid-air and
 *                the unicorn jumps again. (Touch: tap again.) Each press that
 *                uses one is logged like any jump, so the replay has it.
 *     Every run starts with START_LIVES (1) spare life, a heart (since
 *     15 December 2026: a first run used to end at the first mistimed stack).
 *     And every coin fills the heart meter: every METER (3) coins make a
 *     spare life, a heart, at most MAX_LIVES (2) held (at two the meter
 *     waits). The next heart is cheap, for the players who need it most:
 *     the meter starts two-thirds full, and the first stack from EARLY_AT
 *     (the 6th obstacle) on always has a coin, lower than the rest
 *     (EARLY_REACH), where an ordinary full jump takes it. A hit uses the shield first, then a heart: the obstacle is
 *     knocked away, the speed drops to half and climbs back over 1.5 s, and
 *     for SAFE_TICKS (1.5 s) nothing can hit the unicorn. No heart, no
 *     shield: the run ends, as ever. (In the Nine lives twist, Nine lives
 *     takes the hits first; the shield and hearts come after its last life.)
 *     Where coins go is a hash of the run's seed and the obstacle's number,
 *     never game.rng(): placing them takes nothing from the course. They are
 *     never on pennants, so nobody needs a duck key for them.
 *   - the boss (since December 2026): first at BOSS_AT (1050) points (a
 *     new year's banner in Through the years), the Hat Tyrant, a giant top
 *     hat, flies into the top right corner. The usual obstacles run out and for
 *     about 15 seconds it throws its own: three waves of three in an order the
 *     seed picks (Hat hail: small stacks; Pennant sweep: high and low pennants;
 *     Tower toss: wide stacks), then the big finish. Every throw is held up
 *     first, ghostly, exactly where and how high it will fly, for BOSS_TELL
 *     (0.5 s), with an up chevron (jump) or a down one (stay low), and lands
 *     at the right edge, about where the engine's own obstacles appear. Fair
 *     by construction: each gap is at least the engine's smallest for the
 *     wider of the two obstacles, and after anything jumped at least one whole
 *     held jump plus BOSS_REACT ticks, so a player who always holds the key
 *     lands before the next. Touch courses get no low pennants (a stack
 *     instead), as ever. Its throws are ordinary obstacles: the shield,
 *     hearts, slow motion and the double jump all work on them. Get past the
 *     last throw and it tumbles away dropping BOSS_COINS (3) coins for the
 *     heart meter and a shield. (The Hat Tyrant Toppler hat, play/js/hats.js,
 *     is for beating it.) The throws are built without game.rng(); if the lane
 *     runs empty mid-fight the engine's own new obstacle (its dice rolled
 *     as ever) waits out of play until the next throw.
 *   - laps (since 15 December 2026): every LAP (2100) points, once round
 *     the 14 years of Through the years, the speed cap goes up LAP_SPEED (1)
 *     and the Hat Tyrant comes back: at BOSS_AT + LAP × n (3150, 5250, ...),
 *     holding each throw up LAP_TELL (6) ticks less each time, never under
 *     MIN_TELL (0.3 s), with gaps LAP_ROOM (8) % tighter, never under MIN_ROOM
 *     (90) % of a fair gap (and always a whole held jump after anything
 *     jumped, as before). Its fight, news and coins are as the first's.
 *   - gears (since 15 December 2026): Right a gear up, Left a gear down,
 *     between slow, normal and fast (on a phone, » and « buttons at the
 *     ends of the touch pad). Fast: GEAR_SPEED 1.25× the speed and
 *     GEAR_POINTS 1.5× the points (the distance run counts half again);
 *     slow: 0.8× and 0.5×. A shift eases in at GEAR_STEP a tick (about
 *     half a second). The run's own speed (st.base) climbs on underneath, as
 *     in slow motion, and the gear multiplies it; in fast gear the cap goes up
 *     with it, so the speed is never over MAX_SPEED. Obstacles placed while
 *     slower get the room of the full speed. The shifts are inputs of their
 *     own, 'F' and 'S': the engine ignores them (Classic has no gears) and
 *     this mod's wrapped input() handles and logs them, so the referee
 *     shifts at the same ticks.
 *   - everything else (pennants, stacks of three, gravity, jumps) is the
 *     game as it is at that speed.
 *
 * Changing these rules breaks every Arcade replay code: re-record its golden
 * replays (node tests/golden/regen.js --mod relaxed) and say so in the
 * changelog. The pickups, the ramp, the hearts and the boss each did, before launch.
 * (Gears and laps did not quite: a run with no shifts that ended before LAP
 * points plays out exactly as before. Keep it so if you can.)
 *
 * Gameplay + ranked: its scores go on a board of their own ("relaxed"), never
 * next to classic. Deterministic: two numbers set in 'beginRun', after the
 * engine has rolled the run's physics; the unicorn's collision boxes replaced
 * once at setup (the referee builds a fresh world for every code); pickups
 * placed from the seed in 'obstacle' (at a height from the run's own jumps),
 * taken and run in 'tick' and 'crash' (shield, hearts and the safe time),
 * and the feather's extra jumps through the runner's input(), which the
 * referee drives from the code. No clock, no randomness, no transcendental
 * Math (the drawing uses only rectangles and arcs).
 */
(function (root) {
    'use strict';

    var RELAXED_MAX = 10;
    var RAMP_FROM = 300, RAMP_ADD = 4, RAMP_K = 1200; // the slow climb after RELAXED_MAX, see above
    var RELAXED_GAP = 0.75;   // the engine's default is 0.65
    var FORGIVE = 2;          // px taken off every side of the boxes that still count

    // pickups
    var MIN_APART = 7;        // at least this many obstacles between two coins
    var ONE_IN = 5;           // past that, an obstacle has a coin one time in ONE_IN
    var COIN = 16;            // px, the coin's size (its box is a little larger)
    var PEAK = 12;            // px from the top of the canvas: about the peak of a full jump (10 to 16, by the run's physics)
    var REACH = 8;            // the unicorn's top must come within this of the run's own peak
    // spare lives: every METER coins make a heart, at most MAX_LIVES held
    var METER = 3, MAX_LIVES = 2;
    // every run starts with one heart: the first hat stack a newcomer mistimes is forgiven
    var START_LIVES = 1;
    // the next heart is cheap: the meter starts METER - 1 full, and one coin
    // comes early (the first stack from EARLY_AT on), lower than the rest
    var EARLY_AT = 6, EARLY_REACH = 20;
    var SAFE_TICKS = 90;      // after a heart is used nothing can hit the unicorn for 1.5 s
    var STUMBLE_TICKS = 90, STUMBLE_FACTOR = 0.5; // and the speed drops to half, then climbs back over those 1.5 s
    var SLOW_TICKS = 300, SLOW_EASE = 60, SLOW_FACTOR = 0.7;
    var FEATHER_JUMPS = 3;
    var KINDS = ['shield', 'shield', 'slow', 'slow', 'feather'];
    var MAX_GAP_COEFFICIENT = 1.5; // the engine's Obstacle.MAX_GAP_COEFFICIENT

    // the boss (see "The boss" above)
    var BOSS_AT = 1050;       // points: a year's start in Through the years (a new year every 150)
    var BOSS_X = 561;         // its throws land here, at the right edge (the engine's own start just past it, at 600 + width)
    var BOSS_ENTER = 120;     // ticks of warning while the usual obstacles run out
    var BOSS_TELL = 30;       // ticks each throw is held up first, where and how high it will fly
    var BOSS_REACT = 8;       // ticks between landing and the next jump, at the least
    var BOSS_COINS = 3;       // the reward: coins for the meter, and a shield
    var BOSS_BREATHER = 125;  // % of a fair gap after the last throw of a wave
    var BOSS_HI = 60, BOSS_HI_TOUCH = 50, BOSS_LO = 100; // pennant heights: run under / jump
    var BOSS_WAVES = [
        { name: 'Hat hail', seq: ['s1', 's2', 's1'], room: 105 },
        { name: 'Pennant sweep', seq: ['hi', 'lo', 'hi'], room: 115 },
        { name: 'Tower toss', seq: ['L2', 's2', 'L2'], room: 110 }
    ];
    var BOSS_FINALE = { name: 'The big finish', seq: ['L3', 'hi', 'lo'], room: 115 };
    var BOSS_ORDERS = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]];

    // laps (see "Laps" above): once round the years, then harder each time
    var LAP = 2100;           // points: 14 years of 150 in Through the years
    var LAP_SPEED = 1;        // the speed cap goes up this much a lap
    var LAP_TELL = 6, MIN_TELL = 18; // the boss holds each throw up this many ticks less a lap, never under MIN_TELL
    var LAP_ROOM = 8, MIN_ROOM = 90; // and its gaps shrink by this % a lap, never under MIN_ROOM %

    // gears (see "Gears" above): slow, normal, fast
    var GEAR_SPEED = [0.8, 1, 1.25];
    var GEAR_POINTS = [0.5, 1, 1.5];
    var GEAR_STEP = 0.25 / 30; // the speed factor moves this much a tick: a shift takes about half a second

    // The boxes that count, by their index in the engine's Trex.collisionBoxes
    // (play/js/engine.js): the rest (tail, hat, horn) are left out.
    var KEEP = {
        RUNNING: [2, 3, 5],   // torso and legs, neck, face
        DUCKING: [0]          // body, legs and face
    };

    function forgivingBoxes(Trex) {
        Object.keys(KEEP).forEach(function (k) {
            var all = Trex.collisionBoxes[k];
            if (!all || all.hdRelaxed) return; // once per world
            var kept = KEEP[k].map(function (i) {
                var b = all[i];
                return { x: b.x + FORGIVE, y: b.y + FORGIVE,
                    width: Math.max(1, b.width - 2 * FORGIVE), height: Math.max(1, b.height - 2 * FORGIVE) };
            });
            kept.hdRelaxed = true;
            Trex.collisionBoxes[k] = kept;
        });
    }

    /** a 32-bit mix of the seed and an obstacle's number: integer arithmetic only */
    function mix(seed, n) {
        var h = (seed ^ Math.imul(n + 1, 0x9e3779b1) ^ 0x51ed270b) >>> 0;
        h = Math.imul(h ^ (h >>> 16), 0x7feb352d);
        h = Math.imul(h ^ (h >>> 15), 0x846ca68b);
        return (h ^ (h >>> 16)) >>> 0;
    }

    function isPennant(o) { return !!(o && o.typeConfig && o.typeConfig.type == 'PTERODACTYL'); }

    root.HatDash.registerMod({
        id: 'relaxed',
        name: 'Arcade',
        description: 'The default rules, as fun as possible: the speed climbs gently and never past a pace you can play, only the unicorn\'s body counts in a crash, and gold coins high over some stacks give a shield, slow motion or a double jump; every run starts with a heart (a spare life), and every 3 coins make another (the next takes just one). At 1050 points a boss, the Hat Tyrant, throws hats and pennants for 15 seconds, and it comes back every lap of the years, as the speed goes up. Right and Left (« » on a phone) change gear: faster scores 1.5× the points. A board of its own.',
        author: 'Hat Dash',
        gameplay: true,
        maxSpeed: RELAXED_MAX,
        setup: function (game) {
            forgivingBoxes(game.internals.Trex);

            var runner = null;
            var engineMax = 26, myCap = RELAXED_MAX; // the cap the ramp set last (another mod changing it wins)
            var made = 0, lastCoin = -1e9, seed = 0;
            var st = null; // this run's pickup state

            function fresh() {
                return { shield: false, feather: 0, slow: 0, base: 0, taken: 0, used: null, usedAt: -1e9, gotAt: -1e9, got: null,
                    meter: METER - 1, lives: START_LIVES, spent: 0, early: false, safeUntil: -1, stumble: 0, heartAt: -1e9, peak: PEAK,
                    boss: null, bosses: 0, beaten: 0, lap: 0, lapAt: -1e9,
                    gear: 0, gk: 1, shifts: 0, shiftAt: -1e9, dist: 0 };
            }

            // ------------------------------------------------------------ the boss
            // Its throws are the engine's own obstacles (hat stacks and pennants),
            // built here without game.rng() and pushed onto the horizon, so the
            // engine's collision, the shield, the hearts and the bot all see them
            // as any other. Only references live outside st (st stays plain data).
            var bossLast = null, bossNext = null, bossForced = false;

            function typeNamed(name) {
                var types = game.internals.Obstacle.types;
                for (var i = 0; i < types.length; i++) if (types[i].type == name) return types[i];
                return null;
            }
            /** the plan: the three waves in an order the seed picks, then the finale; on touch no low pennants */
            function bossPlan(r) {
                var order = BOSS_ORDERS[mix(seed, 0x0b055) % BOSS_ORDERS.length], plan = [];
                var waves = order.map(function (i) { return BOSS_WAVES[i]; }).concat([BOSS_FINALE]);
                waves.forEach(function (w, wi) {
                    w.seq.forEach(function (k, j) {
                        if (k == 'lo' && game.Runner.touchMode) k = 's2';
                        var last = j == w.seq.length - 1 && wi < waves.length - 1;
                        var room = (last ? BOSS_BREATHER : w.room) - LAP_ROOM * st.bosses;
                        plan.push({ k: k, w: wi, room: Math.max(MIN_ROOM, room) });
                    });
                });
                return { plan: plan, names: waves.map(function (w) { return w.name; }) };
            }
            /** the speed the run would have without slow motion or a stumble: gaps are made for it */
            function fullSpeed(r) { return st.slow > 0 || st.stumble > 0 ? Math.max(st.base, r.currentSpeed) : r.currentSpeed; }
            /** one full jump (the key held) at this run's physics and speed, in ticks: as Trex.updateJump */
            function airTicks(r) {
                var t = r.tRex, c = t.config;
                var y = t.groundYPos, v = c.INIITAL_JUMP_VELOCITY - fullSpeed(r) / 10, reached = false, n = 0;
                while (n < 200) {
                    n++;
                    y += Math.round(v);
                    v += c.GRAVITY;
                    if (y < t.groundYPos - c.MIN_JUMP_HEIGHT) reached = true;
                    if (y < c.MAX_JUMP_HEIGHT && reached && v < c.DROP_VELOCITY) v = c.DROP_VELOCITY;
                    if (y > t.groundYPos) break;
                }
                return n;
            }
            /** an obstacle as the engine would make it, without the dice: at BOSS_X, flying at the ground's speed */
            function makeThrow(r, k) {
                var big = k.charAt(0) == 'L', pennant = k == 'hi' || k == 'lo';
                var type = typeNamed(pennant ? 'PTERODACTYL' : big ? 'CACTUS_LARGE' : 'CACTUS_SMALL');
                var O = game.internals.Obstacle, h = r.horizon;
                var o = Object.create(O.prototype);
                o.canvasCtx = h.canvasCtx;
                o.spritePos = h.spritePos[type.type];
                o.typeConfig = type;
                o.gapCoefficient = h.gapCoefficient;
                o.size = pennant ? 1 : +k.charAt(1);
                o.dimensions = h.dimensions;
                o.remove = false;
                o.xPos = BOSS_X;
                o.yPos = !pennant ? type.yPos : k == 'lo' ? BOSS_LO : game.Runner.touchMode ? BOSS_HI_TOUCH : BOSS_HI;
                o.width = type.width * o.size;
                o.collisionBoxes = [];
                o.gap = 0;
                o.speedOffset = 0;
                o.currentFrame = 0;
                o.timer = 0;
                o.cloneCollisionBoxes();
                // as Obstacle.init: a group's boxes stretch over it
                var cb = o.collisionBoxes;
                if (o.size > 1 && cb.length >= 2) {
                    cb[1].width = o.width - cb[0].width - cb[2].width;
                    cb[2].x = o.width - cb[2].width;
                } else if (o.size > 1 && cb.length == 1) {
                    cb[0].width = o.width - 2 * cb[0].x;
                }
                o.followingObstacleCreated = true; // the engine adds nothing after it: the boss does
                o.hdBoss = k;
                return o;
            }
            /**
             * The room after a throw: a fair gap at full speed (as the engine's
             * smallest, for the wider of this one and the next) times `room` %.
             * And after anything jumped, at least one whole full jump and BOSS_REACT
             * ticks to react: a player who always holds the key lands, then jumps
             * again in time (or, before a high pennant, has landed and runs under it).
             */
            function bossGap(r, o, room, next) {
                var spd = fullSpeed(r), w = o.width;
                if (next && next.charAt(0) == 'L') w = Math.max(w, typeNamed('CACTUS_LARGE').width * +next.charAt(1));
                if (next && next.charAt(0) == 's') w = Math.max(w, typeNamed('CACTUS_SMALL').width * +next.charAt(1));
                var gap = Math.round((w * spd + o.typeConfig.minGap * r.horizon.gapCoefficient) * room / 100);
                if (o.hdBoss != 'hi') gap = Math.max(gap, Math.round((airTicks(r) + BOSS_REACT) * spd) - (next == 'hi' ? 0 : o.width));
                return gap;
            }
            function inLane(r, o) { return !!o && r.horizon.obstacles.indexOf(o) >= 0; }

            function bossTick(r) {
                var b = st.boss;
                if (!b || b.phase == 'beaten') {
                    // the first at BOSS_AT, then again a lap (LAP points) later, every lap
                    if (Math.round(r.distanceRan * 0.025) < BOSS_AT + LAP * st.bosses && !bossForced) return;
                    bossForced = false;
                    var p = bossPlan(r);
                    st.boss = b = { phase: 'enter', at: r.tick, plan: p.plan, names: p.names, i: 0, windup: -1,
                        thrown: 0, hits: 0, wave: -1, waveAt: -1e9, endAt: -1, level: st.bosses,
                        tell: Math.max(MIN_TELL, BOSS_TELL - LAP_TELL * st.bosses) };
                    st.bosses++;
                    bossLast = bossNext = null;
                    return;
                }
                if (b.phase == 'enter') {
                    if (r.tick - b.at < BOSS_ENTER) return;
                    // the usual obstacles stop: the boss throws from here
                    var obs = r.horizon.obstacles;
                    bossLast = obs.length ? obs[obs.length - 1] : null;
                    if (bossLast) bossLast.followingObstacleCreated = true;
                    // b.reach: how far the last obstacle and its gap still reach past the boss
                    // (<= 0: room for the next), counted down as the ground moves
                    b.reach = bossLast ? bossLast.xPos + bossLast.width + bossLast.gap - BOSS_X : 0;
                    b.phase = 'fight';
                } else if (b.phase == 'fight') {
                    b.reach -= Math.floor((r.currentSpeed * 60 / 1000) * game.Runner.TICK_MS); // as Obstacle.update moves it
                }
                if (b.phase == 'fight') {
                    var d = b.reach;
                    var step = Math.floor(fullSpeed(r));
                    if (b.windup < 0 && d <= step * b.tell) {
                        var item = b.plan[b.i];
                        bossNext = makeThrow(r, item.k);
                        b.windup = b.tell;
                        if (item.w != b.wave) { b.wave = item.w; b.waveAt = r.tick; }
                    }
                    if (b.windup > 0) b.windup--;
                    if (b.windup === 0 && d <= 0) {
                        var cur = b.plan[b.i], nxt = b.plan[b.i + 1];
                        bossNext.gap = bossGap(r, bossNext, cur.room, nxt && nxt.k);
                        r.horizon.obstacles = r.horizon.obstacles.filter(function (o) { return !o.hdBossHold; });
                        r.horizon.obstacles.push(bossNext);
                        b.reach = bossNext.width + bossNext.gap;
                        bossLast = bossNext;
                        bossNext = null;
                        b.windup = -1;
                        b.thrown++;
                        if (++b.i >= b.plan.length) {
                            bossLast.followingObstacleCreated = false; // the usual obstacles come back after it
                            b.phase = 'leave';
                        }
                    }
                    return;
                }
                if (b.phase == 'leave') {
                    // beaten once the last throw is behind the unicorn (or was knocked away)
                    if (inLane(r, bossLast) && bossLast.xPos + bossLast.width >= r.tRex.xPos) return;
                    b.phase = 'beaten';
                    b.endAt = r.tick;
                    st.beaten++;
                    bossLast = null;
                    for (var c = 0; c < BOSS_COINS; c++) {
                        st.taken++;
                        if (st.lives < MAX_LIVES && ++st.meter >= METER) {
                            st.meter = 0;
                            st.lives++;
                            st.heartAt = r.tick;
                        }
                    }
                    st.shield = true;
                }
            }

            // the feather: a jump pressed in the air uses one, and is logged like any other input
            function wrapInput(r) {
                if (r.hdArcadeInput) return;
                var plain = r.input;
                r.input = function (type) {
                    var t = this.tRex;
                    if (type == 'J' && st && st.feather > 0 && t && t.jumping && !t.ducking && this.runActive && !this.crashed) {
                        st.feather--;
                        this.inputLog.push(this.tick, type);
                        this.playSound(this.soundFx.BUTTON_PRESS);
                        t.jumping = false;          // startJump only starts from the ground
                        t.startJump(this.currentSpeed);
                        return true;
                    }
                    if (type == 'F' || type == 'S') {
                        // a gear up or down: logged, so the referee shifts at the same tick
                        if (!st || !this.runActive || this.crashed) return false;
                        var to = st.gear + (type == 'F' ? 1 : -1);
                        if (to < -1 || to > 1) return false;
                        this.inputLog.push(this.tick, type);
                        if (!geared() && st.slow <= 0 && st.stumble <= 0) st.base = this.currentSpeed;
                        st.gear = to;
                        st.shifts++;
                        st.shiftAt = this.tick;
                        return true;
                    }
                    return plain.call(this, type);
                };
                r.hdArcadeInput = true;
            }
            /** in a gear other than normal, or still easing back from one */
            function geared() { return !!st && (st.gear !== 0 || st.gk !== 1); }

            game.on('beginRun', function (r) {
                engineMax = r.config.MAX_SPEED;
                r.config.MAX_SPEED = Math.min(r.config.MAX_SPEED, RELAXED_MAX);
                myCap = r.config.MAX_SPEED;
                if (r.currentSpeed > r.config.MAX_SPEED) r.currentSpeed = r.config.MAX_SPEED;
                r.horizon.gapCoefficient = Math.max(r.horizon.gapCoefficient, RELAXED_GAP);
                runner = r;
                seed = r.seed >>> 0;
                made = 0;
                lastCoin = -1e9;
                st = fresh();
                bossLast = bossNext = null;
                bossForced = false;
                wrapInput(r);
            });

            // where coins go: the seed and the obstacle's number, nothing else
            game.on('obstacle', function (o) {
                if (!st) return;
                if (st.boss && st.boss.phase == 'fight') {
                    // The lane ran empty mid-fight (a long breather, or a throw knocked
                    // away) and the engine made one of its own: it waits far off the
                    // right edge, out of play, and goes at the boss's next throw. (Its
                    // dice are rolled all the same, so the referee rolls them too.)
                    o.xPos = 1e5;
                    o.followingObstacleCreated = true;
                    o.hdBossHold = true;
                    return;
                }
                made++;
                if ((st.slow > 0 || st.stumble > 0 || geared()) && runner && !o.hdSlowGap) {
                    // placed at the slow speed: give it the room it would have had at full speed
                    var extra = Math.round(o.width * (st.base - runner.currentSpeed) * MAX_GAP_COEFFICIENT);
                    if (extra > 0) o.gap += extra;
                    o.hdSlowGap = true;
                }
                if (isPennant(o)) return;
                var h = mix(seed, made);
                if (!st.early) {
                    // the early coin: the first stack from EARLY_AT on, where an ordinary full jump takes it
                    if (made < EARLY_AT) return;
                    st.early = true;
                    lastCoin = made;
                    o.hdCoin = { kind: KINDS[(h >>> 8) % KINDS.length], n: made, y: st.peak + EARLY_REACH - COIN - 2 };
                    return;
                }
                if (made - lastCoin < MIN_APART) return;
                if (h % ONE_IN !== 0) return;
                lastCoin = made;
                o.hdCoin = { kind: KINDS[(h >>> 8) % KINDS.length], n: made, y: st.peak + REACH - COIN - 2 };
            });

            function coinBox(o) {
                return { x: o.xPos + o.width / 2 - COIN / 2 - 2, y: o.hdCoin.y - 2, w: COIN + 4, h: COIN + 4 };
            }
            function overlaps(t, b) {
                var duck = t.ducking;
                var w = duck ? t.config.WIDTH_DUCK : t.config.WIDTH, hh = duck ? t.config.HEIGHT_DUCK : t.config.HEIGHT;
                return t.xPos < b.x + b.w && t.xPos + w > b.x && t.yPos < b.y + b.h && t.yPos + hh > b.y;
            }

            function take(r, kind) {
                st.taken++;
                st.got = kind;
                st.gotAt = r.tick;
                // every coin also fills the heart meter
                if (st.lives < MAX_LIVES && ++st.meter >= METER) {
                    st.meter = 0;
                    st.lives++;
                    st.heartAt = r.tick;
                }
                if (kind == 'shield') st.shield = true;
                else if (kind == 'feather') st.feather = FEATHER_JUMPS;
                else if (kind == 'slow') {
                    if (st.slow <= 0 && st.stumble <= 0 && !geared()) st.base = r.currentSpeed;
                    st.slow = SLOW_TICKS;
                }
            }

            game.on('tick', function (r) {
                if (!st || r !== runner || r.crashed) return;
                // the gear's points: the distance run since the last tick counts
                // GEAR_POINTS times (only ever changed while out of normal gear)
                if (st.gear !== 0) r.distanceRan += (r.distanceRan - st.dist) * (GEAR_POINTS[st.gear + 1] - 1);
                st.dist = r.distanceRan;
                // (taken before the easing: the tick a gear eases back to 1 still sets the speed, to st.base)
                var inGear = geared();
                // the gear's speed: eased towards its factor, GEAR_STEP a tick
                if (st.gk !== GEAR_SPEED[st.gear + 1]) {
                    var want = GEAR_SPEED[st.gear + 1], dk = want - st.gk;
                    st.gk = dk > GEAR_STEP ? st.gk + GEAR_STEP : dk < -GEAR_STEP ? st.gk - GEAR_STEP : want;
                }
                var pts = Math.round(r.distanceRan * 0.025);
                var lap = Math.floor(pts / LAP);
                if (lap > st.lap) { st.lap = lap; st.lapAt = r.tick; }
                // the slow climb: the cap follows the score (points, as the meter counts them),
                // a little higher every lap; in a gear the cap is the geared speed's
                var cap = r.config.MAX_SPEED;
                if (r.config.MAX_SPEED === myCap) {
                    var past = Math.max(0, pts - RAMP_FROM);
                    cap = RELAXED_MAX + RAMP_ADD * past / (past + RAMP_K);
                    if (st.lap > 0) cap += LAP_SPEED * st.lap;
                    cap = Math.min(engineMax, cap);
                    myCap = st.gk > 1 ? Math.min(engineMax, cap * st.gk) : cap;
                    r.config.MAX_SPEED = myCap;
                }
                // the peak of this run's jumps so far: coins go just below it
                var tr = r.tRex;
                if (tr.jumping && !tr.speedDrop && tr.yPos < st.peak) st.peak = tr.yPos;
                // take a coin the unicorn is touching
                var obs = r.horizon && r.horizon.obstacles;
                if (obs) {
                    for (var i = 0; i < obs.length && i < 3; i++) {
                        var o = obs[i];
                        if (o.hdCoin && !o.hdCoin.taken && overlaps(r.tRex, coinBox(o))) {
                            o.hdCoin.taken = true;
                            take(r, o.hdCoin.kind);
                        }
                    }
                }
                // slow motion and the stumble after a heart: the speed the run
                // would have had keeps climbing underneath; the slower of the two wins.
                // A gear multiplies that speed (st.base) as well.
                if (inGear) {
                    st.base = Math.min(cap, st.base + r.config.ACCELERATION);
                    var kg = 1;
                    if (st.slow > 0) {
                        st.slow--;
                        kg = st.slow >= SLOW_EASE ? SLOW_FACTOR : 1 - (1 - SLOW_FACTOR) * st.slow / SLOW_EASE;
                    }
                    if (st.stumble > 0) {
                        st.stumble--;
                        var kg2 = 1 - (1 - STUMBLE_FACTOR) * st.stumble / STUMBLE_TICKS;
                        if (kg2 < kg) kg = kg2;
                    }
                    r.currentSpeed = Math.min(r.config.MAX_SPEED, st.base * kg * st.gk);
                } else if (st.slow > 0 || st.stumble > 0) {
                    st.base = Math.min(r.config.MAX_SPEED, st.base + r.config.ACCELERATION);
                    var k = 1;
                    if (st.slow > 0) {
                        st.slow--;
                        k = st.slow >= SLOW_EASE ? SLOW_FACTOR : 1 - (1 - SLOW_FACTOR) * st.slow / SLOW_EASE;
                    }
                    if (st.stumble > 0) {
                        st.stumble--;
                        var k2 = 1 - (1 - STUMBLE_FACTOR) * st.stumble / STUMBLE_TICKS;
                        if (k2 < k) k = k2;
                    }
                    r.currentSpeed = st.slow > 0 || st.stumble > 0 ? st.base * k : st.base;
                }
                bossTick(r);
            });

            // A hit: just after a heart nothing counts; else the shield goes first,
            // then a heart. Either knocks the obstacle away and the run goes on.
            // (hdHit: hats.js and quests.js do not count a pennant that was hit as run under.)
            game.on('crash', function (r, o) {
                if (!st || r !== runner) return;
                var obs = r.horizon.obstacles;
                if (obs[0] !== o) return false;   // another mod (Nine lives) already knocked it away
                if (r.tick < st.safeUntil) { o.hdHit = true; return false; }
                if (st.shield) {
                    st.shield = false;
                    st.used = 'shield';
                } else if (st.lives > 0) {
                    st.lives--;
                    st.spent++;
                    st.used = 'heart';
                    st.safeUntil = r.tick + SAFE_TICKS;
                    if (st.slow <= 0 && st.stumble <= 0 && !geared()) st.base = r.currentSpeed;
                    st.stumble = STUMBLE_TICKS;
                } else return;
                st.usedAt = r.tick;
                if (o.hdBoss && st.boss) st.boss.hits++;
                o.hdHit = true;
                obs.shift();
                return false;
            });

            game.on('gameOver', function () {
                var api = root.HatDash.arcade = root.HatDash.arcade || {};
                if (st && st.boss && st.boss.phase != 'beaten') { st.boss.phase = 'lost'; st.boss.endAt = runner ? runner.tick : -1; }
                api.lastRun = st ? { taken: st.taken, spent: st.spent, boss: st.boss ? st.boss.phase : null,
                    beaten: st.beaten, lap: st.lap, shifts: st.shifts } : null;
            });

            // ---------------------------------------------------- page only
            var api = root.HatDash.arcade = root.HatDash.arcade || {};
            api.state = function () { return st ? JSON.parse(JSON.stringify(st)) : null; };
            if (game.headless) return;

            /**
             * Debugging and trying things out: the next stack of hats gets this coin
             * ('shield', 'slow' or 'feather'). Its replay could never verify (the referee
             * places coins from the seed alone), so that run does not count.
             */
            api.force = function (kind) {
                if (KINDS.indexOf(kind) < 0) return false;
                if (!runner || !runner.runActive) return false;
                var obs = runner.horizon.obstacles;
                for (var i = 0; i < obs.length; i++) {
                    if (!isPennant(obs[i]) && obs[i].xPos > runner.tRex.xPos + 60 && !(obs[i].hdCoin && obs[i].hdCoin.taken)) {
                        obs[i].hdCoin = { kind: kind, n: -1, y: st.peak + EARLY_REACH - COIN - 2 }; // as low as the early coin
                        root.HatDash.tainted = true;
                        root.HatDash.taintNote = 'A pickup was forced from the console: this run does not count.';
                        return true;
                    }
                }
                return false;
            };

            /** Trying it out: the boss comes now. Its replay could never verify, so that run does not count. */
            api.bossNow = function () {
                if (!runner || !runner.runActive || (st.boss && st.boss.phase != 'beaten')) return false;
                bossForced = true;
                root.HatDash.tainted = true;
                root.HatDash.taintNote = 'The boss was called from the console: this run does not count.';
                return true;
            };

            function tell() { return root.HatDash && root.HatDash.specialTell; }
            function lightYear() { var t = tell(); return t ? t.isLight() : true; }

            // the coin: gold, filled, a dark edge and a white icon; it reads as a reward on any year
            function drawCoin(ctx, x, y, kind, tick, n, zoom) {
                var bob = (tick >> 3) % 4; // 0 1 2 3: a gentle up-and-down, no clock
                y += bob < 2 ? bob : 4 - bob;
                x = Math.round(x);
                y = Math.round(y);
                var cx = x + COIN / 2, cy = y + COIN / 2;
                ctx.save();
                if (zoom > 1) { // a small screen: drawn larger around the same centre (the box that counts is the same)
                    ctx.translate(cx, cy);
                    ctx.scale(zoom, zoom);
                    ctx.translate(-cx, -cy);
                }
                ctx.fillStyle = lightYear() ? '#7a4a00' : '#fff3c4';
                ctx.beginPath();
                ctx.arc(cx, cy, COIN / 2 + 1, 0, 6.2832);
                ctx.fill();
                ctx.fillStyle = '#f5b400';
                ctx.beginPath();
                ctx.arc(cx, cy, COIN / 2 - 1, 0, 6.2832);
                ctx.fill();
                ctx.fillStyle = '#ffe48a';
                ctx.fillRect(x + 4, y + 3, 4, 2); // a highlight
                drawIcon(ctx, x, y, kind, '#3b2600');
                ctx.restore();
                var t = tell();
                if (t) t.draw(ctx, x + COIN, y, n);
            }

            // icons in a 16 px square, rectangles only
            function drawIcon(ctx, x, y, kind, ink) {
                ctx.fillStyle = ink;
                if (kind == 'shield') {
                    ctx.fillRect(x + 5, y + 4, 6, 2);
                    ctx.fillRect(x + 4, y + 5, 2, 4);
                    ctx.fillRect(x + 10, y + 5, 2, 4);
                    ctx.fillRect(x + 5, y + 9, 2, 2);
                    ctx.fillRect(x + 9, y + 9, 2, 2);
                    ctx.fillRect(x + 7, y + 11, 2, 2);
                } else if (kind == 'slow') { // an hourglass
                    ctx.fillRect(x + 4, y + 3, 8, 2);
                    ctx.fillRect(x + 5, y + 5, 6, 1);
                    ctx.fillRect(x + 6, y + 6, 4, 1);
                    ctx.fillRect(x + 7, y + 7, 2, 2);
                    ctx.fillRect(x + 6, y + 9, 4, 1);
                    ctx.fillRect(x + 5, y + 10, 6, 1);
                    ctx.fillRect(x + 4, y + 11, 8, 2);
                } else { // a feather, slanting up to the right
                    ctx.fillRect(x + 10, y + 3, 2, 2);
                    ctx.fillRect(x + 8, y + 4, 3, 3);
                    ctx.fillRect(x + 6, y + 6, 3, 3);
                    ctx.fillRect(x + 5, y + 8, 2, 2);
                    ctx.fillRect(x + 4, y + 10, 2, 2);
                    ctx.fillRect(x + 3, y + 12, 1, 1);
                }
            }

            var NAMES = { shield: 'Shield: the next hit is free', slow: 'Slow motion', feather: 'Double jump: jump again in the air' };

            /** what is active; `short` on a phone, where the icon has to say which */
            function plateText(short) {
                var out = [];
                if (st.shield) out.push(['shield', 'Shield']);
                if (st.feather > 0) out.push(['feather', (short ? '×' : 'Double jump ×') + st.feather]);
                if (st.slow > 0) out.push(['slow', (short ? '' : 'Slow ') + Math.ceil(st.slow / 60) + ' s']);
                return out;
            }

            // a heart in a 12 px square, rectangles only
            // (empty: a light outline, so it reads as an empty heart on any year)
            function drawHeart(ctx, x, y, full) {
                ctx.fillStyle = full ? '#e8364f' : '#e6e6ee';
                ctx.fillRect(x + 1, y + 1, 4, 3);
                ctx.fillRect(x + 7, y + 1, 4, 3);
                ctx.fillRect(x, y + 3, 12, 3);
                ctx.fillRect(x + 1, y + 6, 10, 2);
                ctx.fillRect(x + 3, y + 8, 6, 2);
                ctx.fillRect(x + 5, y + 10, 2, 2);
                if (full) { ctx.fillStyle = '#ff9aa8'; ctx.fillRect(x + 2, y + 2, 2, 2); return; }
                ctx.fillStyle = '#26262e';
                ctx.fillRect(x + 2, y + 2, 3, 2);
                ctx.fillRect(x + 7, y + 2, 3, 2);
                ctx.fillRect(x + 1, y + 4, 10, 2);
                ctx.fillRect(x + 2, y + 6, 8, 2);
                ctx.fillRect(x + 4, y + 8, 4, 1);
                ctx.fillRect(x + 5, y + 9, 2, 1);
            }

            /** an onscreen 'one more coin' meter: a pip per coin, filled gold or an empty outline */
            function drawPip(ctx, x, y, filled, dim) {
                ctx.fillStyle = filled ? '#f5b400' : dim ? '#8a8a94' : '#e6e6ee';
                ctx.fillRect(x, y, 6, 5);
                if (!filled) { ctx.fillStyle = '#26262e'; ctx.fillRect(x + 1, y + 1, 4, 3); }
            }

            // ------------------------------------------------------- the boss, drawn
            // A giant top hat hovering in the top right corner, right of the year
            // banner (which keeps to x 200..400 above y 50; the score is on the page,
            // above the canvas). It holds
            // each throw up where it will fly, ghostly, for BOSS_TELL ticks, with a cue
            // beside it: an up chevron (jump) or a down chevron (stay low: a high
            // pennant). Its hat band fills as the throws go by.
            var BOSS_W = 80, BOSS_H = 40, BOSS_LEFT = 512, BOSS_TOP = 8;

            function bossBox(r, b) {
                var x = BOSS_LEFT, y = BOSS_TOP, since = r.tick - b.at;
                y += [0, 1, 2, 1][(r.tick >> 3) & 3];                  // hovering
                if (b.phase == 'enter' && since < 60) x += 2 * (60 - since); // flying in from the right
                if (b.windup > 0) { x -= 6; if ((b.windup >> 1) & 1) x += 1; } // leaning in, shaking
                return { x: x, y: y };
            }

            function drawBossHat(ctx, x, y, b, r, light) {
                var ink = light ? '#1b1626' : '#f1eef8', hat = '#2b2140', band = '#e8364f';
                // an outline that reads on every year, then the hat
                ctx.fillStyle = ink;
                ctx.fillRect(x + 11, y - 1, 58, 36);
                ctx.fillRect(x - 1, y + 33, BOSS_W + 2, 8);
                ctx.fillStyle = hat;
                ctx.fillRect(x + 12, y, 56, 34);
                ctx.fillRect(x, y + 34, BOSS_W, 6);
                // the band: how far through the fight, in gold
                ctx.fillStyle = band;
                ctx.fillRect(x + 12, y + 24, 56, 7);
                var done = b.phase == 'beaten' ? 1 : b.thrown / b.plan.length;
                ctx.fillStyle = '#f5b400';
                ctx.fillRect(x + 12, y + 24, Math.round(56 * done), 7);
                // eyes looking at the unicorn, red brows
                ctx.fillStyle = '#ffffff';
                ctx.fillRect(x + 22, y + 8, 12, 9);
                ctx.fillRect(x + 46, y + 8, 12, 9);
                ctx.fillStyle = '#111111';
                ctx.fillRect(x + 23, y + 11, 4, 5);
                ctx.fillRect(x + 47, y + 11, 4, 5);
                ctx.fillStyle = band;
                ctx.fillRect(x + 20, y + 4, 6, 2); ctx.fillRect(x + 26, y + 5, 6, 2); ctx.fillRect(x + 32, y + 6, 3, 2);
                ctx.fillRect(x + 54, y + 4, 6, 2); ctx.fillRect(x + 48, y + 5, 6, 2); ctx.fillRect(x + 45, y + 6, 3, 2);
                // the mouth: shut, or open with teeth while it winds up a throw (or has won)
                if (b.windup > 0 || b.phase == 'lost') {
                    ctx.fillStyle = '#111111';
                    ctx.fillRect(x + 30, y + 18, 20, 5);
                    ctx.fillStyle = '#ffffff';
                    for (var i = 0; i < 4; i++) ctx.fillRect(x + 31 + i * 5, y + 18, 3, 2);
                } else {
                    ctx.fillStyle = '#ffffff';
                    ctx.fillRect(x + 32, y + 20, 16, 2);
                }
            }

            /** a chevron in a 12 px square: up (jump) or down (stay low) */
            function drawChevron(ctx, x, y, up, light) {
                ctx.fillStyle = light ? '#1b1626' : '#f1eef8';
                ctx.fillRect(x - 1, y - 1, 14, 14);
                ctx.fillStyle = up ? '#f5b400' : '#3fb6ff';
                for (var i = 0; i < 6; i++) {
                    var row = up ? 2 + i : 9 - i;
                    ctx.fillRect(x + 6 - i - 1, y + row, 2, 2);
                    ctx.fillRect(x + 5 + i, y + row, 2, 2);
                }
            }

            function drawBoss(ctx, r) {
                var b = st.boss;
                if (!b) return;
                var light = lightYear(), since = r.tick - b.at;
                var box = bossBox(r, b);
                ctx.save();
                if (b.phase == 'beaten') {
                    var t = r.tick - b.endAt;
                    if (t > 70) { ctx.restore(); return; }
                    // it tumbles away down to the right, and its coins fly to the hearts
                    ctx.globalAlpha = Math.max(0, 1 - t / 70);
                    ctx.translate(box.x + BOSS_W / 2 + t * 2, box.y + BOSS_H / 2 + (t * t) / 30);
                    ctx.rotate(t / 12);
                    drawBossHat(ctx, -BOSS_W / 2, -BOSS_H / 2, b, r, light);
                    ctx.restore();
                    ctx.save();
                    for (var c = 0; c < BOSS_COINS; c++) {
                        var u = (t - c * 8) / 40;
                        if (u < 0 || u > 1) continue;
                        // a curve dipping under the year banner (x 200..400 above y 50) to the hearts
                        var sx = box.x + 20 + c * 20, sy = box.y + BOSS_H, ex = 14, ey = 40, kx = 300, ky = 120;
                        var cx = (1 - u) * (1 - u) * sx + 2 * u * (1 - u) * kx + u * u * ex;
                        var cy = (1 - u) * (1 - u) * sy + 2 * u * (1 - u) * ky + u * u * ey;
                        drawCoin(ctx, cx - COIN / 2, cy - COIN / 2, 'shield', r.tick, 0, 1);
                    }
                    ctx.restore();
                    return;
                }
                if (b.phase == 'enter' && since < 40 && (since >> 2) % 2) ctx.globalAlpha = 0.5; // flickering in
                drawBossHat(ctx, box.x, box.y, b, r, light);
                ctx.restore();
                // the throw it holds up: where and how high it will fly
                if (bossNext && b.windup > 0) {
                    ctx.save();
                    ctx.globalAlpha = (b.windup >> 2) % 2 ? 0.45 : 0.8;
                    bossNext.draw();
                    ctx.restore();
                    var hi = bossNext.hdBoss == 'hi';
                    var gy = bossNext.yPos + (bossNext.typeConfig.height >> 1) - 6;
                    // a dotted line from the hat down to it
                    ctx.save();
                    ctx.fillStyle = light ? 'rgba(27,22,38,0.55)' : 'rgba(241,238,248,0.6)';
                    for (var yy = box.y + BOSS_H + 2; yy < bossNext.yPos - 2; yy += 5) ctx.fillRect(BOSS_X + 8, yy, 2, 2);
                    ctx.restore();
                    var cw = ctx.canvas && ctx.canvas.clientWidth || 600;
                    ctx.save();
                    if (cw < 500) { // a phone: drawn larger, its right edge kept where it was
                        ctx.translate(BOSS_X - 6, gy + 6);
                        ctx.scale(1.6, 1.6);
                        ctx.translate(-(BOSS_X - 6), -(gy + 6));
                    }
                    drawChevron(ctx, BOSS_X - 18, gy, !hi, light);
                    ctx.restore();
                }
                // obstacles over the hat: what is in the lane is never hidden
                var obs = r.horizon.obstacles;
                for (var i = 0; i < obs.length; i++) {
                    var o = obs[i];
                    if (!o.remove && o.xPos < 600 && o.xPos + o.width > box.x && o.yPos < box.y + BOSS_H + 2) o.draw();
                }
            }

            /** the boss's line for the message row ('' for none) */
            function bossNews(r) {
                var b = st.boss;
                if (!b) return '';
                if (b.phase == 'enter') return b.level ? 'The Hat Tyrant is back, quicker: round ' + (b.level + 1) :
                    'A boss! The Hat Tyrant: get past its ' + b.plan.length + ' throws';
                if (b.phase == 'fight' && b.wave >= 0 && r.tick - b.waveAt < 90) {
                    return (b.wave == b.names.length - 1 ? 'Last wave: ' : 'Wave ' + (b.wave + 1) + ': ') + b.names[b.wave];
                }
                if (b.phase == 'beaten' && r.tick - b.endAt < 150) return 'Boss beaten! +' + BOSS_COINS + ' coins and a shield';
                return '';
            }

            var nineLives = null; // the Nine lives twist draws its own hearts along the very top
            function withNineLives() {
                if (nineLives === null) {
                    try { nineLives = (root.HatDash.gameplayMods ? root.HatDash.gameplayMods() : []).indexOf('nine-lives') >= 0; } catch (e) { nineLives = false; }
                }
                return nineLives;
            }

            game.on('draw', function (ctx, r) {
                if (!st || r !== runner) return;
                if (!gearUi && r.tick % 30 === 0) gearButtons(); // the page makes the touch pad after the first run begins
                var t = tell();
                if (t) t.sample(r);
                drawBoss(ctx, r);
                // on a phone the canvas is drawn at about half size: the words grow to stay readable
                var cw = ctx.canvas && ctx.canvas.clientWidth || 600;
                var tr = r.tRex;
                var usedSince = r.tick - st.usedAt, heart = st.used == 'heart';
                // a heart was used: a flash, then the unicorn blinks while nothing can hit it
                if (heart && usedSince >= 0 && !r.crashed) {
                    if (usedSince < 8) {
                        ctx.save();
                        ctx.fillStyle = 'rgba(255,255,255,' + (0.6 - usedSince * 0.07) + ')';
                        ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
                        ctx.restore();
                    } else if (r.tick < st.safeUntil && (usedSince >> 2) % 2 === 0) {
                        ctx.clearRect(tr.xPos, tr.yPos, tr.config.WIDTH, tr.config.HEIGHT - 4);
                    }
                }
                // a shield around the unicorn while it is held
                if (st.shield && !r.crashed) {
                    ctx.save();
                    ctx.strokeStyle = lightYear() ? '#9a6200' : 'rgba(255,224,138,0.95)';
                    ctx.lineWidth = 3;
                    ctx.beginPath();
                    ctx.arc(tr.xPos + tr.config.WIDTH / 2, tr.yPos + tr.config.HEIGHT / 2, 30, 0, 6.2832);
                    ctx.stroke();
                    ctx.restore();
                }
                // What is held, on dark plates that read on every year, in the top left
                // with the hearts column: short labels (the coin icon says which; the
                // message line spells it out when it is picked up).
                var short = cw < 500;
                var items = plateText(true);
                var since = r.tick - st.gotAt, heartSince = r.tick - st.heartAt;
                var shiftSince = r.tick - st.shiftAt, lapSince = r.tick - st.lapAt;
                var news = bossNews(r) ||
                    (lapSince >= 0 && lapSince < 150 ? 'Lap ' + (st.lap + 1) + ': round the years again, and faster' :
                    shiftSince >= 0 && shiftSince < 90 ? (st.gear > 0 ? 'Fast gear: ×' + GEAR_POINTS[2] + ' points' :
                        st.gear < 0 ? 'Slow gear: ×' + GEAR_POINTS[0] + ' points' : 'Normal gear') :
                    usedSince >= 0 && usedSince < 90 ? (heart ? 'Heart used: the run goes on' : 'Shield used: the run goes on') :
                    heartSince >= 0 && heartSince < 90 ? 'A spare life! Every ' + METER + ' coins make a heart' :
                    since >= 0 && since < 90 && st.got ? NAMES[st.got] : '');
                if (short) news = ''; // a phone: one line of plates is all the room there is
                ctx.save();
                // about 11 px on the screen whatever the canvas's size
                var fs = Math.max(11, Math.min(20, Math.round(11 * 600 / cw)));
                ctx.font = 'bold ' + fs + 'px sans-serif';
                ctx.textBaseline = 'middle';
                // Between the unicorn's column (x 24 to 98: it jumps up through the top
                // left) and the year banner (mods/time-machine.js keeps it to x 200..400
                // above y 50; the score is right of it): plates wrap into rows inside
                // x X0..X1. The message line is wider, so it goes under the banner's
                // bottom edge (NEWS_Y), to the right of the unicorn.
                var X0 = 102, X1 = 198, NEWS_Y = 52, x = X0, y = 2, hgt = Math.max(fs + 8, 18);
                function plate(text, kind) {
                    var w = ctx.measureText(text).width + (kind ? 22 : 10);
                    if (kind && x > X0 && x + w > X1) { x = X0; y += hgt + 3; } // the next row
                    ctx.fillStyle = 'rgba(20,20,24,0.72)';
                    ctx.fillRect(x, y, w, hgt);
                    if (kind) {
                        ctx.fillStyle = '#f5b400';
                        ctx.fillRect(x + 3, y + (hgt - 16) / 2, 16, 16);
                        drawIcon(ctx, x + 3, y + (hgt - 16) / 2, kind, '#3b2600');
                    }
                    ctx.fillStyle = '#ffffff';
                    ctx.fillText(text, x + (kind ? 22 : 5), y + hgt / 2 + 1);
                    x += w + 4;
                }
                // the gear, while not normal: a plate of its own, first
                if (st.gear !== 0) {
                    var gx = x, gtxt = (st.gear > 0 ? '» ×' + GEAR_POINTS[2] : '« ×' + GEAR_POINTS[0]);
                    plate(gtxt, null);
                    ctx.fillStyle = st.gear > 0 ? '#f5b400' : '#3fb6ff';
                    ctx.fillRect(gx, y + hgt - 2, x - gx - 4, 2);
                }
                items.forEach(function (it) { plate(it[1], it[0]); });
                if (news) { x = X0; y = Math.max(items.length ? y + hgt + 3 : 0, NEWS_Y); plate(news, null); }
                ctx.restore();
            });

            // Coins on the stacks still ahead, and the hearts, drawn after everything else: coins pass
            // under the plates, and a treat (mods/treats.js, registered after this mod)
            // can float at the same spot. This handler is added at the first run, so it
            // comes after every mod's own. Drawing only.
            /** page only, from drawing: the play page explains a word once (the referee has no page) */
            function say(id) {
                try { if (typeof root.HatDash.introduce == 'function') root.HatDash.introduce(id); } catch (e) { }
            }
            function drawCoins(ctx, r) {
                if (!st || r !== runner) return;
                var cw = ctx.canvas && ctx.canvas.clientWidth || 600;
                var obs = r.horizon.obstacles;
                for (var i = 0; i < obs.length; i++) {
                    var o = obs[i], c = o.hdCoin;
                    if (!c || c.taken || o.xPos > 620) continue;
                    if (o.xPos < 580) say('coin');
                    var b = coinBox(o);
                    drawCoin(ctx, b.x + 2, b.y + 2, c.kind, r.tick, c.n, cw < 500 ? 1.4 : 1);
                }
                // The hearts, one per spare life held, and under them the meter's coins
                // towards the next: a narrow column in the top left corner, left of the
                // unicorn (x 24), so neither its jumps, the year banner nor the score
                // cover it, drawn last so no other mod's drawing (the stairway's scene)
                // covers it either. Drawn in 18 × (7 + 14 × hearts + 7 × coins) units and scaled
                // up on a phone (where it may brush the tip of the tail, which never
                // counts in a crash: Arcade's forgiving boxes leave it out).
                var hs = cw < 500 ? 1.7 : 1.2;
                var ph = 3 + MAX_LIVES * 14 + 3 + METER * 7 + 1;
                var px = 2, py = withNineLives() ? (cw < 500 ? 26 : 18) : 2;
                ctx.save();
                ctx.translate(px, py);
                ctx.scale(hs, hs);
                ctx.fillStyle = 'rgba(20,20,24,0.78)';
                ctx.fillRect(0, 0, 18, ph);
                for (var k = 0; k < MAX_LIVES; k++) drawHeart(ctx, 3, 3 + k * 14, k < st.lives);
                // the words, the first time the player meets each (play/js/hatdash.js HatDash.introduce)
                if (st.shield) say('shield');
                if (st.used == 'heart' && r.tick - st.usedAt < 30) say('heart');
                for (var m = 0; m < METER; m++) {
                    drawPip(ctx, 6, 3 + MAX_LIVES * 14 + 3 + m * 7, st.lives < MAX_LIVES && m < st.meter, st.lives >= MAX_LIVES);
                }
                ctx.restore();
            }
            var coinsLast = false;
            game.on('beginRun', function () {
                gearButtons();
                if (coinsLast) return;
                coinsLast = true;
                game.on('draw', drawCoins);
            });

            // ------------------------------------------------ gears on a phone
            // A phone has no Right and Left keys: two buttons at the ends of the
            // touch pad under the game (play/js/hatdash.js makes the pad), « a gear
            // down and » a gear up. A press on them is a shift, never a jump: the
            // pad's own handlers never see it. Each goes through the runner's
            // input(), so it is logged ('S' / 'F') like a key.
            var gearUi = null;
            function gearButtons() {
                if (gearUi || typeof document == 'undefined') return;
                var pad = document.querySelector('.jump-pad');
                if (!pad) return;
                game.Runner.addStyles(
                    '.jump-pad.hd-geared { position: relative; padding: 0 72px; }' +
                    '.hd-gear { position: absolute; top: 0; bottom: 0; width: 64px; border: 0; margin: 0; padding: 0;' +
                    ' background: rgba(127,127,127,0.12); color: inherit; font: bold 26px/1 sans-serif;' +
                    ' touch-action: none; -webkit-user-select: none; user-select: none; -webkit-tap-highlight-color: transparent; }' +
                    '.hd-gear-down { left: 0; border-radius: 8px 0 0 8px; }' +
                    '.hd-gear-up { right: 0; border-radius: 0 8px 8px 0; }' +
                    '.hd-gear.on { background: #f5b400; color: #3b2600; }' +
                    '.hd-gear-down.on { background: #3fb6ff; color: #04263a; }' +
                    '.hd-gear small { display: block; font-size: 10px; font-weight: normal; margin-top: 4px; }');
                function button(type, cls, label, words) {
                    var b = document.createElement('button');
                    b.type = 'button';
                    b.className = 'hd-gear ' + cls;
                    b.setAttribute('aria-label', words);
                    b.textContent = label;
                    var sm = document.createElement('small');
                    sm.textContent = type == 'F' ? 'faster' : 'slower';
                    b.appendChild(sm);
                    function shift(e) {
                        e.stopPropagation();
                        if (e.cancelable) e.preventDefault();
                        var r = game.Runner.instance_;
                        if (r && r === runner && r.playing && !r.crashed && !r.paused) r.input(type);
                        paintGears();
                    }
                    function swallow(e) { e.stopPropagation(); if (e.cancelable) e.preventDefault(); }
                    b.addEventListener('touchstart', shift, { passive: false });
                    ['touchend', 'touchcancel', 'touchmove'].forEach(function (t) { b.addEventListener(t, swallow, { passive: false }); });
                    b.addEventListener('mousedown', shift);
                    b.addEventListener('mouseup', swallow);
                    pad.appendChild(b);
                    return b;
                }
                gearUi = {
                    down: button('S', 'hd-gear-down', '«', 'Slower gear: half the points'),
                    up: button('F', 'hd-gear-up', '»', 'Faster gear: 1.5 times the points')
                };
                pad.classList.add('hd-geared');
                game.on('draw', function (ctx, r) { if (r === runner) paintGears(); });
            }
            var paintedGear = null;
            function paintGears() {
                var gear = st ? st.gear : 0;
                if (!gearUi || gear === paintedGear) return;
                paintedGear = gear;
                gearUi.up.classList.toggle('on', gear > 0);
                gearUi.down.classList.toggle('on', gear < 0);
            }
        }
    });
})(typeof self != 'undefined' ? self : this);
