/*
 * Hat Dash: types for the mod API.
 *
 * Hand-written, ambient (no imports, no exports: everything here is a global,
 * like the real HatDash, Runner and HatDashSim). Nothing in the game needs
 * this file. It exists so an editor can complete and check a mod:
 *
 *     // @ts-check
 *     /// <reference path="../types/hatdash.d.ts" />
 *
 * at the top of your mod, or see types/example-mod.js. The truth is always the
 * code: play/js/mods.js, play/js/engine.js, play/js/sim.js, mods/README.md.
 * If this file and those disagree, this file is wrong: fix it.
 *
 * Names are the engine's own, typos included (Trex, INIITAL_JUMP_VELOCITY,
 * CACTUS_SMALL, PTERODACTYL). Engine classes list the members mods really use;
 * the rest of each class is `any` through an index signature, so a mod that
 * reaches for something rarer is not blocked, just not checked.
 *
 * Types are erased and prove nothing about determinism. The referee
 * (tools/verify.js) and the golden replays (tests/golden/) do that.
 */

// ---------------------------------------------------------------------------
// mods/index.json
// ---------------------------------------------------------------------------

/**
 * One entry of mods/index.json (an array of these). It must agree with the
 * mod's own registerMod({...}); `node tools/check-mods.js` checks that.
 */
interface ModIndexEntry {
    /** File name without `.js`; only a-z, 0-9 and `-`, at most 40 characters. */
    id: string;
    /** Shown in the mod picker. */
    name: string;
    /** One sentence, shown under the name. */
    description: string;
    /** Who to credit. */
    author: string;
    /**
     * true if the mod can change a score (physics, obstacles, lives, pressing
     * keys). Its id then goes into replay codes, the referee loads it, and its
     * scores get their own leaderboard category. false: it only draws or adds UI.
     */
    gameplay: boolean;
    /** Set `false` to keep a gameplay mod off the leaderboard (a sandbox). */
    ranked?: boolean;
    /** On for everybody unless the page is opened with `?plain`. Cosmetic mods only. */
    default?: boolean;
    /** Not shown in the mod picker. */
    hidden?: boolean;
}

// ---------------------------------------------------------------------------
// Registering a mod
// ---------------------------------------------------------------------------

/** What you pass to `HatDash.registerMod`. */
interface HatDashMod {
    /** File name without `.js`; only a-z, 0-9 and `-` (1 to 40 characters). */
    id: string;
    name: string;
    description: string;
    author: string;
    /**
     * true if this mod can change a score. Gameplay mods end up in replay codes
     * and are re-run by the referee in Node with no screen: no DOM at the top
     * level, no Math.random, no Date, no timers (use `game.rng()`).
     */
    gameplay: boolean;
    /**
     * Called once, when the mod is switched on. This is BEFORE `Runner.instance_`
     * exists and before the page decides whether the 2020 anti-cheat stays armed,
     * so do not touch the running game here: patch prototypes and register hooks
     * with `game.on`, then use the `ready` hook (page only) or `beginRun` for
     * anything that needs `Runner.instance_`.
     */
    setup(game: HatDashGame): void;
    /** Mods may carry extra fields of their own (other code in the game reads a few). */
    [extra: string]: any;
}

/**
 * Hook name to handler type. This is what makes `game.on('crash', function (runner, obstacle) {...})`
 * infer its arguments. See mods/README.md for when each one fires.
 */
interface HatDashHooks {
    /** Start of every run, just after the physics are rolled from the seed (`rollConfig`). Change config here. */
    beginRun: (runner: HatDashRunner) => void;
    /** Start of every 60 Hz tick, before anything moves. Bots press keys here, but only when `!game.headless` (a replay already holds the inputs). */
    tick: (runner: HatDashRunner) => void;
    /** End of every tick, after the game drew its frame. Drawing only; `ctx` is in 600x150 coordinates. Never call `game.rng()` here. */
    draw: (ctx: CanvasRenderingContext2D, runner: HatDashRunner) => void;
    /**
     * Page only. A standing picture (start screen, pause, game over) is drawn
     * again because the game changed size. Draw what `draw` draws, but move and
     * count nothing.
     */
    repaint: (ctx: CanvasRenderingContext2D, runner: HatDashRunner) => void;
    /** A jump starts. */
    jump: (runner: HatDashRunner) => void;
    /** The unicorn lands. */
    land: (runner: HatDashRunner) => void;
    /** A new obstacle was created (it is already in `horizon.obstacles`). */
    obstacle: (obstacle: HatDashObstacle, horizon: HatDashHorizon) => void;
    /**
     * A collision, before the run ends. Return `false` to survive it (the hit is
     * ignored). Return nothing (or `true`) to let it end the run. A gameplay mod
     * that survives must do so deterministically; it is part of the replay.
     * Do not return a falsy value by accident: only `=== false` vetoes.
     */
    crash: (runner: HatDashRunner, obstacle: HatDashObstacle) => boolean | void;
    /** The run ended. `result` is what the replay code is made of. */
    gameOver: (result: HatDashResult, runner: HatDashRunner) => void;
    /** The tab was hidden (or the game paused). */
    pause: (runner: HatDashRunner) => void;
    /** The game continues. */
    resume: (runner: HatDashRunner) => void;
    /** The 2020 anti-cheat caught something. `reason` is its short name. */
    cheat: (reason: string, runner: HatDashRunner) => void;
    /** Page only. Everything is loaded and `Runner.instance_` exists. */
    ready: (runner: HatDashRunner) => void;
    /** Page only. The referee re-ran the last game and disagrees. `data` is its reply, `code` the replay code. */
    suspect: (data: any, code: string) => void;
}

/** The argument of `setup(game)`. */
interface HatDashGame {
    /** The engine. `Runner.instance_` is the running game (not there yet in `setup`). */
    Runner: HatDashRunnerStatic;
    /** Trex, Obstacle, Horizon, CollisionBox, ... Patch their prototypes and configs in `setup`. */
    internals: HatDashInternals;
    /**
     * Register a hook. The handler's arguments are inferred from the hook name.
     * Returns the handler (so you can pass it to `Runner.off` later).
     * Only `crash` looks at what a handler returns.
     */
    on<K extends keyof HatDashHooks>(name: K, fn: HatDashHooks[K]): HatDashHooks[K];
    /**
     * Seeded random number in [0, 1). GAMEPLAY mods must use this and never
     * Math.random, or their replays will not verify (the referee re-runs the
     * game from the seed). COSMETIC mods must never call it: every call takes a
     * number from the course's sequence and would change the course for
     * everybody. Cosmetic randomness: Math.random, or your own hash of the seed.
     */
    rng(): number;
    /** true when running without a screen (the referee in Node, the ghost worker). Put drawing and UI behind `if (!game.headless)`. */
    headless: boolean;
    /** The sprite sheet `<img>`; null when headless. */
    sprite: HTMLImageElement | null;
}

// ---------------------------------------------------------------------------
// The engine (play/js/engine.js, a preserved 2020 artifact)
// ---------------------------------------------------------------------------

/** A hit box, relative to its owner. */
interface HatDashCollisionBox {
    x: number;
    y: number;
    width: number;
    height: number;
}
interface HatDashCollisionBoxStatic {
    new(x: number, y: number, w: number, h: number): HatDashCollisionBox;
    prototype: HatDashCollisionBox;
}

/** The unicorn (the engine still calls it `tRex`). */
interface HatDashTrex {
    xPos: number;
    /** Height position; smaller is higher up the screen. `groundYPos` is the ground. */
    yPos: number;
    groundYPos: number;
    jumping: boolean;
    ducking: boolean;
    jumpVelocity: number;
    reachedMinHeight: boolean;
    speedDrop: boolean;
    /** Jumps so far this run (goes into the result). */
    jumpCount: number;
    status: string;
    config: HatDashTrexConfig;
    /** Start a jump. `speed` is the runner's current speed. */
    startJump(speed: number): void;
    endJump(): void;
    setDuck(on: boolean): void;
    reset(): void;
    draw(x: number, y: number): void;
    [member: string]: any;
}
/** Trex.config. Numbers the physics run on (rolled again from the seed every run). */
interface HatDashTrexConfig {
    DROP_VELOCITY: number;
    GRAVITY: number;
    HEIGHT: number;
    HEIGHT_DUCK: number;
    /** Sic: the engine's spelling. Negative is up. */
    INIITAL_JUMP_VELOCITY: number;
    INTRO_DURATION: number;
    MAX_JUMP_HEIGHT: number;
    MIN_JUMP_HEIGHT: number;
    SPEED_DROP_COEFFICIENT: number;
    SPRITE_WIDTH: number;
    START_X_POS: number;
    WIDTH: number;
    WIDTH_DUCK: number;
    [key: string]: number;
}
interface HatDashTrexStatic {
    new(canvas: HTMLCanvasElement, spritePos: any): HatDashTrex;
    prototype: HatDashTrex;
    config: HatDashTrexConfig;
    collisionBoxes: { DUCKING: HatDashCollisionBox[]; RUNNING: HatDashCollisionBox[] };
    status: { CRASHED: string; DUCKING: string; JUMPING: string; RUNNING: string; WAITING: string };
    animFrames: { [status: string]: { frames: number[]; msPerFrame: number } };
    BLINK_TIMING: number;
}

/** One obstacle on the course. */
interface HatDashObstacle {
    xPos: number;
    yPos: number;
    width: number;
    height?: number;
    size: number;
    gap: number;
    speedOffset: number;
    remove: boolean;
    followingObstacleCreated?: boolean;
    collisionBoxes: HatDashCollisionBox[];
    /** The type record: `type` is 'CACTUS_SMALL', 'CACTUS_LARGE' or 'PTERODACTYL'. */
    typeConfig: HatDashObstacleType;
    update(deltaTime: number, speed: number): void;
    draw(): void;
    isVisible(): boolean;
    [member: string]: any;
}
interface HatDashObstacleType {
    type: 'CACTUS_SMALL' | 'CACTUS_LARGE' | 'PTERODACTYL' | string;
    width: number;
    height: number;
    yPos: number | number[];
    yPosMobile?: number[];
    multipleSpeed: number;
    minGap: number;
    minSpeed: number;
    speedOffset?: number;
    numFrames?: number;
    frameRate?: number;
    collisionBoxes: HatDashCollisionBox[];
    [key: string]: any;
}
interface HatDashObstacleStatic {
    new(...args: any[]): HatDashObstacle;
    prototype: HatDashObstacle;
    types: HatDashObstacleType[];
    MAX_GAP_COEFFICIENT: number;
    MAX_OBSTACLE_LENGTH: number;
}

/** The ground, the sky and the obstacles on it. */
interface HatDashHorizon {
    /** Obstacles on the course, nearest first. */
    obstacles: HatDashObstacle[];
    obstacleHistory: string[];
    gapCoefficient: number;
    horizonLine: any;
    clouds: any[];
    nightMode: any;
    canvas: HTMLCanvasElement;
    canvasCtx: CanvasRenderingContext2D;
    dimensions: { WIDTH: number; HEIGHT: number };
    addNewObstacle(currentSpeed: number): void;
    removeFirstObstacle(): void;
    reset(): void;
    [member: string]: any;
}
interface HatDashHorizonStatic {
    new(...args: any[]): HatDashHorizon;
    prototype: HatDashHorizon;
    config: { [key: string]: number };
}

/** The score display. */
interface HatDashDistanceMeter {
    currentDistance: number;
    highScore: number;
    maxScore: number;
    /** Sic: the engine's spelling. */
    acheivement: boolean;
    /** The number shown for a distance (what the score is made of). */
    getActualDistance(distance: number): number;
    reset(highScore?: number): void;
    [member: string]: any;
}
interface HatDashDistanceMeterStatic {
    new(...args: any[]): HatDashDistanceMeter;
    prototype: HatDashDistanceMeter;
    config: { [key: string]: number };
    dimensions: { [key: string]: number };
    [member: string]: any;
}

/** What `gameOver` hands out, and what a replay code is built from. */
interface HatDashResult {
    /** The score. */
    score: number;
    /** The course's seed (unsigned 32 bit). */
    seed: number;
    /** Length of the run in 60 Hz ticks. */
    ticks: number;
    /** Presses and releases: `[tick, 'J', tick, 'j', ...]` (J/j jump down/up, D/d duck down/up). */
    inputs: (number | string)[];
    jumps: number;
    durationMs: number;
    touchMode: boolean;
    /** `Date.now()` when the run began (wall clock: never use it in a gameplay mod). */
    startedAt: number;
}

/** The running game: `Runner.instance_`, and the `runner` hooks receive. */
interface HatDashRunner {
    /** Ticks since the run began (60 per second). Use this for time, never a clock. */
    tick: number;
    seed: number;
    /** Current speed in pixels per tick. */
    currentSpeed: number;
    /** Distance covered (the score before scaling; see `distanceMeter.getActualDistance`). */
    distanceRan: number;
    runningTime: number;
    highestScore: number;
    playCount: number;
    activated: boolean;
    playing: boolean;
    crashed: boolean;
    paused: boolean;
    /** Night mode is on. */
    inverted: boolean;
    banned?: boolean;
    runActive?: boolean;
    startedAt?: number;
    config: HatDashRunnerConfig;
    dimensions: { WIDTH: number; HEIGHT: number };
    tRex: HatDashTrex;
    horizon: HatDashHorizon;
    distanceMeter: HatDashDistanceMeter;
    canvas: HTMLCanvasElement;
    canvasCtx: CanvasRenderingContext2D;
    containerEl: HTMLElement;
    outerContainerEl: HTMLElement;
    /** The previous run's result (set when a run ends). */
    lastResult?: HatDashResult;
    /** Press or release a logical key: 'J' jump down, 'j' jump up, 'D' duck down, 'd' duck up. It is logged for the replay. */
    input(type: 'J' | 'j' | 'D' | 'd'): void;
    /** Advance one tick of `ms` milliseconds (`Runner.TICK_MS`). The referee calls this. */
    step(ms: number): void;
    beginRun(): void;
    gameOver(): void;
    restart(): void;
    stop(): void;
    play(): void;
    /** Re-draw the current picture without moving or counting anything. */
    repaint(): void;
    clearCanvas(): void;
    setSpeed(speed?: number): void;
    invert(reset?: boolean): void;
    [member: string]: any;
}
/** Runner.config / `runner.config`. Rolled from the seed at the start of every run. */
interface HatDashRunnerConfig {
    ACCELERATION: number;
    GRAVITY: number;
    SPEED: number;
    MAX_SPEED: number;
    GAP_COEFFICIENT: number;
    INITIAL_JUMP_VELOCITY: number;
    CLEAR_TIME: number;
    MAX_OBSTACLE_DUPLICATION: number;
    MAX_OBSTACLE_LENGTH: number;
    MIN_JUMP_HEIGHT: number;
    [key: string]: any;
}

/** The engine's `Runner` function: static helpers, hook registry, and the singleton. */
interface HatDashRunnerStatic {
    new(outerContainerId: string, config?: any, fns?: any): HatDashRunner;
    /** The running game; null/undefined before the page starts one. In `setup` it does not exist yet. */
    instance_: HatDashRunner;
    config: HatDashRunnerConfig;
    classes: { [name: string]: string };
    defaultDimensions: { WIDTH: number; HEIGHT: number };
    spriteDefinition: any;
    imageSprite: HTMLImageElement | null;
    /** Register a hook (same as `game.on`). */
    on<K extends keyof HatDashHooks>(name: K, fn: HatDashHooks[K]): HatDashHooks[K];
    /** Remove a hook handler registered earlier. */
    off<K extends keyof HatDashHooks>(name: K, fn: HatDashHooks[K]): void;
    /** Fire a hook. Returns false if a handler vetoed (only `crash` honours that). Mods rarely need it. */
    emit(name: string, a?: any, b?: any): boolean;
    /** The seeded generator (same as `game.rng`). Gameplay mods only, never cosmetic ones. */
    rng(): number;
    /** Reseed the generator. The engine does this at every run's start; a mod should not. */
    setSeed(seed: number): void;
    /**
     * Add CSS from script. Use this and not a `<style>` element: the page's
     * Content-Security-Policy forbids inline styles. Returns the stylesheet or style element.
     */
    addStyles(css: string): CSSStyleSheet | HTMLStyleElement;
    /** Milliseconds per simulation tick (1000/60). */
    TICK_MS: number;
    /** Bumped when an engine change alters how a replay plays out. Mods never change it. */
    ENGINE_VERSION: number;
    /** The 2020 client-side checks. The page turns them off when a gameplay mod is on. */
    antiCheat: boolean;
    /** true on a touch screen (no ducking): pennants never fly low. Part of the replay code. */
    touchMode: boolean;
    muted: boolean;
    /** Returns the seed of the next run; null for a random one. */
    seedProvider: (() => number) | null;
    internals: HatDashInternals;
    setCurrentScore?: (...args: any[]) => any;
    setHighScore?: (...args: any[]) => any;
    gameEnded?: (result: HatDashResult) => void;
    gameStarted?: (startedAt: number, seed: number) => void;
    [member: string]: any;
}

/** `game.internals` / `Runner.internals`: the engine's own parts, for patching. */
interface HatDashInternals {
    Trex: HatDashTrexStatic;
    Obstacle: HatDashObstacleStatic;
    Horizon: HatDashHorizonStatic;
    HorizonLine: any;
    Cloud: any;
    NightMode: any;
    DistanceMeter: HatDashDistanceMeterStatic;
    GameOverPanel: any;
    CollisionBox: HatDashCollisionBoxStatic;
    /** Does `tRex` overlap `obstacle`? Returns the overlapping boxes or false. Pass a canvas context to draw the boxes. */
    checkForCollision(obstacle: Partial<HatDashObstacle>, tRex: Partial<HatDashTrex>, ctx?: CanvasRenderingContext2D): any;
    /** Integer in [min, max] drawn from `rng()`. Gameplay only. */
    getRandomNum(min: number, max: number): number;
    /** Roll the physics from the seed. The call order is part of the replay format. */
    rollConfig(): void;
    banMe(...args: any[]): any;
    [member: string]: any;
}

// ---------------------------------------------------------------------------
// Replay codes and the headless simulation (play/js/sim.js)
// ---------------------------------------------------------------------------

/** A decoded replay code `HD1:<seed36>:<ticks>:<score>:<touch>:<mods>:<inputs>`. */
interface HatDashReplay {
    seed: number;
    ticks: number;
    score: number;
    touchMode: boolean;
    /** Gameplay mod ids, comma separated in the code. */
    mods: string[];
    /** `[absoluteTick, 'J'|'j'|'D'|'d', ...]` */
    inputs: (number | string)[];
}
/** What `simulate` returns. `ok` is false when the replay does not reproduce its own code. */
interface HatDashSimResult {
    ok: boolean;
    /** Why `ok` is false. */
    reason?: string;
    score?: number;
    ticks?: number;
    jumps?: number;
    /** With `opts.trace`: `[yPos, ducking, ...]` per tick, for ghosts. */
    trace?: number[] | null;
}
/**
 * Replay codes and simulation. In the page and the ghost worker it is the
 * global `HatDashSim`; in Node, `require('play/js/sim.js')` gives the same.
 */
interface HatDashSimApi {
    /** Make a replay code from a game-over result (and the mod list, default `result.mods`). */
    encode(result: { seed: number; ticks: number; score: number; touchMode?: boolean; inputs?: (number | string)[]; mods?: string[] }, mods?: string[]): string;
    /** Parse and strictly validate a code. Throws an Error saying what is wrong. */
    decode(code: string): HatDashReplay;
    /** Give a Node/Worker global just enough of a browser for engine.js. Call before loading it. */
    installFakeDom(g: any): void;
    /** Put the singleton runner in the state `restart()` leaves it in. */
    prepare(g: any, seed: number, touchMode?: boolean): HatDashRunner;
    /** Play a decoded replay to its end and compare with its code. */
    simulate(g: any, replay: HatDashReplay, opts?: { trace?: boolean }): HatDashSimResult;
    MAX_CODE_LENGTH: number;
}

// ---------------------------------------------------------------------------
// The HatDash namespace
// ---------------------------------------------------------------------------

/** A hat on the page's hat grid. */
interface HatDashHat {
    id: string;
    name: string;
    /** A short emoji or glyph. */
    icon: string;
    /** What it is for (shown when earned; hidden for a secret hat until then). */
    desc: string;
    secret?: boolean;
    /** Optional: return true when the hat should be given from saved state. */
    derive?: () => boolean;
    [extra: string]: any;
}

/** PAGE ONLY (absent headless): the hat grid. Check `HatDash.hats` exists before using it. */
interface HatDashHats {
    /** Add a hat. Ignored (returns false) if the id exists. */
    register(hat: HatDashHat): boolean;
    /** Give a hat. Returns whether it was newly granted. Check `HatDash.runCounts()` first. */
    award(id: string): boolean;
    /** Map of earned hat ids to the time they were earned. */
    earned(): { [id: string]: any };
    /** All known hats. */
    list: HatDashHat[];
    /** Re-run the "derived" hats' checks. */
    check(): void;
}

/** PAGE ONLY. Saved settings: `localStorage` under the `hatdash.` prefix; failures are swallowed. */
interface HatDashStore {
    get<T = any>(key: string, fallback?: T): T;
    set(key: string, value: any): void;
}

/** PAGE ONLY. How the page was opened. */
interface HatDashMode {
    type: 'random' | 'daily' | 'seed' | 'race' | string;
    seed: number | null;
    label: string;
    /** race mode: the score to beat (null: for fun, no hat). */
    target?: number | null;
    day?: string;
    mismatch?: boolean;
}

interface HatDashNamespace {
    /** All registered mods by id. */
    mods: { [id: string]: HatDashMod };
    /** Ids of the mods switched on, in order. */
    enabledMods: string[];
    /**
     * Register a mod. Throws if the id is not `[a-z0-9-]{1,40}` or `setup` is
     * missing. A mod's top level must not touch the DOM: the referee and the
     * ghost worker load it too.
     */
    registerMod(mod: HatDashMod): void;
    /** Switch a mod on (calls its `setup`). Returns the mod. The page and the referee do this, not mods. */
    enableMod(id: string): HatDashMod;
    /** Ids of the enabled mods that can change a score, sorted: the "category" of a run. */
    gameplayMods(): string[];

    /** PAGE ONLY (absent headless): hats. */
    hats?: HatDashHats;
    /** PAGE ONLY: saved settings. */
    store?: HatDashStore;
    /**
     * PAGE ONLY: show a small notice. `opts.kind` styles it ('hat', ...),
     * `opts.ms` is how long it stays (default 4000).
     */
    toast?(text: string, opts?: { kind?: string; ms?: number }): void;
    /** PAGE ONLY: a titled box under the game to put your controls in. Returns the box's body element. Call from `ready` or later, not from `setup`. */
    addPanel?(title: string): HTMLElement;
    /**
     * PAGE ONLY: does the run that is going on count for the player (high score,
     * hats, personal bests)? False after a cheat, while the bot plays, or in
     * practice. Check it before handing anything out.
     */
    runCounts?(): boolean;
    /** PAGE ONLY: how the page was opened (random, daily, seed, race). */
    mode?: HatDashMode;
    /** PAGE ONLY: the loaded mods/index.json. */
    modIndex?: ModIndexEntry[];
    /** PAGE ONLY: true when a cheat code changed the running game. The run is then not recorded. */
    tainted?: boolean;
    /** PAGE ONLY: true while the autopilot bot plays. */
    botRunning?: boolean;
    /** PAGE ONLY: page settings (repo name, leaderboard URL, ...). */
    config?: { [key: string]: any };
    /** Other page parts and mods publish things here; not typed. */
    [extra: string]: any;
}

/** The namespace every mod registers on. */
declare var HatDash: HatDashNamespace;
/** The engine. In a mod, prefer `game.Runner`; the global exists on the page and headless. */
declare var Runner: HatDashRunnerStatic;
/** Replay codes and simulation (page and worker; in Node `require` the file). */
declare var HatDashSim: HatDashSimApi;
/** true when there is no screen (the referee, the ghost worker). Prefer `game.headless`. */
declare var HATDASH_HEADLESS: boolean | undefined;
