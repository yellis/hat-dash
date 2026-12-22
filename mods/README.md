# Hat Dash mods

A mod is one JavaScript file in this folder, `mods/<id>.js`, that calls
`HatDash.registerMod({...})`, plus one line in `mods/index.json`. Players switch
mods on with the mod picker (or `?mods=rainbow,moon` in the URL). Only the mods
named there are loaded.

## Hooks

`setup(game)` runs once, when the mod is switched on, before `Runner.instance_`
exists and before the page decides whether the 2020 anti-cheat stays armed (see
the comment block in `play/js/mods.js`). So patch prototypes and register hooks
there, and use `ready` or `beginRun` for anything that needs the running game.
In `setup`, `game.on(name, fn)` registers a hook:

| hook | arguments | fires |
|---|---|---|
| `beginRun` | `runner` | at the start of every run, just after the physics are rolled (`rollConfig`) |
| `tick` | `runner` | at the start of every 60 Hz tick, before anything moves (bots press keys here) |
| `draw` | `ctx, runner` | at the end of every tick, after the game has drawn its frame |
| `repaint` | `ctx, runner` | page only: a standing picture (start screen, pause, game over) was drawn again, because the game changed size. Draw what you drew in `draw`, but move and count nothing |
| `jump` | `runner` | when a jump starts |
| `land` | `runner` | when the unicorn lands |
| `obstacle` | `obstacle, horizon` | when a new obstacle is created |
| `crash` | `runner, obstacle` | on a collision, before the run ends; return `false` to survive it |
| `gameOver` | `result, runner` | when a run ends (`result` is what the replay code is made of) |
| `pause` / `resume` | `runner` | the tab was hidden / the game continues |
| `cheat` | `reason, runner` | the 2020 anti-cheat caught something |
| `ready` | `runner` | page only: everything is loaded |
| `suspect` | `data, code` | page only: the referee re-ran the last game and disagrees |

`game` also has `Runner` (the engine), `internals` (Trex, Obstacle, Horizon,
CollisionBox, checkForCollision...), `rng()`, `headless` and `sprite`. On the
page, `HatDash.addPanel(title)`, `HatDash.toast(text)` and `HatDash.store` are
there for UI.

## Cosmetic, gameplay, ranked

- **Cosmetic** (`"gameplay": false`): only draws or adds UI. Never loaded by
  the referee. The 2020 anti-cheat stays on.
- **Gameplay** (`"gameplay": true`): can change a score (physics, obstacles,
  lives, pressing keys). Its id goes into the replay code, the referee loads it
  to re-run the game, and its scores get their own leaderboard category
  (`moon`, `hard-hat+nine-lives`, ...). The 2020 anti-cheat is switched off.
- **Ranked** (`"ranked": false` to opt out): whether the referee accepts the
  mod for the leaderboard at all.

Before giving the player anything for a run (a hat, a best, a celebration,
an unlock), check `HatDash.runCounts()` (page only): it is false for a run
with a cheat code, one the bot played (`HatDash.botRunning`, set by
`autopilot`) and a practice run (`practice`, the Continue mode).

`mods/index.json` has one entry per mod: `id`, `name`, `description`, `author`,
`gameplay`, and optionally `ranked`, `default` (on for everybody unless the page
is opened with `?plain`; cosmetic mods only, and it does not count for the
"Tinkerer" hat) and `hidden` (not shown in the mod picker). Default today:
`secret-doors` and `stairway` (both hidden), `treats`, `flair` (Arcade only: style
combos, the streak glow, the rainbow pennant, the walking hat), and `time-machine`, *Through the years*,
which is the page's default look; players switch it off and on with the *Look*
button (remembered as `hatdash.look`), and First person and the Cheat museum
keep the 2020 look.

## Drawing at every size

At Large and Full screen the canvas's backing store is k times 600×150 and the
context is scaled by k (see docs/ARCHITECTURE.md). Keep drawing in 600×150
coordinates. An offscreen canvas you draw into and then `drawImage` onto the
game is the one thing to watch: make it k times bigger (k is
`Math.round(ctx.canvas.width / 600)`), scale its context by k, and draw it back
at its logical size, or it comes out blocky. `mods/treats.js` does this for its
bubbles.

## Special things on the course: the glint

Three kinds of thing can share the course with the unicorn, and each must look
like what it is. **Obstacles** (hat stacks, pennants) are opaque, saturated and
have a one-pixel ink outline: they are the only things that hurt. **Decoration**
is pale and hazy and stays up on the horizon. **Special things** (a secret door, a
stairway, anything you can enter or climb) are neither: they are drawn
see-through or as light, never with an ink outline, and each carries one small
sign, the **glint**: a tiny plus at its top-right corner that is mostly a faint
mark and blooms for half a second every few seconds (a still mark with
`prefers-reduced-motion`). Its gold is deep on a light year and pale on a dark
one. Use it for anything special you add:

    HatDash.specialTell.draw(ctx, x, y, seed)   // in your 'draw' hook, logical coordinates
    HatDash.specialTell.sample(runner)          // in your 'tick' hook: light or dark behind it

`mods/secret-doors.js` and `mods/stairway.js` each define it (whichever loads
first installs it); copy `installTell` from either if your mod may run without
them.

## Writing a year for Through the years

Each era in `mods/time-machine.js` is an object in `ERAS` (year, title, look,
lore, hats, `paintSky`, optional `paintMid` and `midSpeed`, `particles`,
`hatStyle`) plus an entry in `DRESS` (the unicorn's mane colours, the hat it
wears, the obstacle hats' colours). The code enforces the readability rules, so
an era cannot make the game hard to see:

- `dark: true` or false says which side of the ink the era is on. A dark era's
  actors are outlined in white and its scenery is kept at or below relative
  luminance 0.14; a light era's actors are outlined in near-black and its
  scenery is kept between 0.20 and 0.62 (the white unicorn's body stays the
  lightest thing). Pick the one that matches the year's sky.
- `lightMax` (light eras only, up to 0.85): raises that 0.62 ceiling for a
  year whose backdrop should be nearly white, as 2020's is (0.8). The
  outline carries the unicorn there, as it does on the plain look.
- `haze: { color, amount }`: every scenery colour is pulled this far (0 to 1,
  default 0.3) towards this colour, then its saturation is capped. Use the
  sky's own colour, and the scenery sits back in it.
- `lane: [top, bottom, edge]`: the running lane, a plain band from y 120 down
  with a one-pixel edge line. In a light era give it a mid tone (luminance
  about 0.2 to 0.3) so a white unicorn stands out on it.
- `paintSky(c)` and `paintMid(c)` get a toning context, not the canvas: same
  calls (`fillRect`, paths, gradients, `fillText`), but every colour is toned.
  The sky is squeezed above the lane; the mid strip is drawn at 72% with its y
  138 on the horizon and must tile every 600 pixels. Keep anything taller than
  a few pixels off the obstacles' path, never draw something upright and
  stack-sized, and keep floating things above y 45 (pennants fly from 50).
- `hatStyle`: `snowcap` (snow on every brim), `ice` (frost on every brim),
  `knit` (yarn colours and stitches), `grey` (2023: drained but solid), or
  null. Every style keeps the hats opaque.
- `DRESS[year].hatColors`: five colours replacing the sprite's plum, red,
  peach, blue and grey hats, in that order. Saturated colours that stand off
  the era's sky; never the scenery's own colours.

Check an era in the browser console: `HatDash.timeMachine.showYear(2014)` shows
it at once (with "Watch the bot" running there are stacks on screen), and
`HatDash.timeMachine.audit()` lists each era's contrast numbers and problems.
Look at it at Normal and Large, during play and on game over.

On the page, a mod can add hats to the hat grid with
`HatDash.hats.register({ id, name, icon, desc, secret })` and give them out with
`HatDash.hats.award(id)`. Check that `HatDash.hats` exists first: it is not there
headless.

## Rules for gameplay mods

The referee replays a run from its seed and inputs, in Node, with no screen.
So a gameplay mod must:

1. run without a DOM: put drawing and UI behind `if (!game.headless)`;
2. be deterministic: use `game.rng()`, never `Math.random()`, `Date` or timers;
3. change things in hooks (`beginRun`, `tick`, `crash`...), not on page events;
4. not press keys when `game.headless` (the replay already has the inputs).

And a cosmetic mod must never call `game.rng()`: it would take random numbers
from the course and change it.

## Testing

```sh
node tools/test.js                                                  # quick: syntax, index.json, golden replays
node tools/test.js --full                                           # everything CI runs, every mod (about 2 minutes)
node tools/verify.js --bot 1 yourmod | xargs node tools/verify.js   # gameplay mods: must say "ok": true
node tests/golden/regen.js --add                                    # a new RANKED mod: record its golden replay
```

What each step checks, and what a failing golden replay means:
[docs/TESTING.md](../docs/TESTING.md).

`check-mods.js` also scans for things a mod should not do (the network,
`eval`, setting `src`/`href`, navigation, HTML from strings, bracket access on
globals, transcendental `Math` in gameplay code). That scan is a **tripwire**,
not a sandbox: it catches mistakes and the lazy, not the determined. What keeps
players safe is a maintainer reading the whole file before it is merged. If a
line really needs something the scan flags, say why on that line
(`// reviewed: ...`), and expect the reviewer to read it closely. The play
page has a Content-Security-Policy: no `<style>` elements (use
`game.Runner.addStyles(css)`), no scripts or connections to other hosts.

`--bot` lets the autopilot play with your mod on (for 10 minutes, then it lets
go), and prints the replay code; feeding it back to the verifier checks that
the referee gets exactly the same run. For a cosmetic mod, load the page with
`?mods=yourmod` and keep an eye on the console.

## A minimal mod

```js
// mods/big-jumps.js  (+ an entry in index.json with "gameplay": true)
(function (root) {
    'use strict';
    root.HatDash.registerMod({
        id: 'big-jumps',
        name: 'Big jumps',
        description: 'A stronger jump.',
        author: 'you',
        gameplay: true,
        setup: function (game) {
            game.on('beginRun', function () {
                game.internals.Trex.config.INIITAL_JUMP_VELOCITY *= 1.2; // (sic)
            });
        }
    });
})(typeof self != 'undefined' ? self : this);
```

The mods in this folder are commented examples: `stopwatch` and `hitboxes`
(drawing), `moon`, `hard-hat` and `relaxed` (physics; `relaxed` caps the
speed), `practice` (starting a run mid-course from 'beginRun': it moves
`distanceRan` and `currentSpeed`, no engine change), `nine-lives` (vetoing a crash),
`autopilot` (a bot that never dies and retires after 10 minutes; its category
is the bot league, *The Lazy League*: daily course, ten minutes, fewest inputs,
see docs/LEADERBOARD.md), `cheat-museum` (a UI panel), `time-machine`
(restyling the engine's own drawing per year, by wrapping `draw` methods
without touching positions or hitboxes), `treats` (putting things on the course
without touching it: positions from its own hash of the run's seed, never
`game.rng()`; its own overlap test against the unicorn's boxes; a tally of its
own, never the score; hats; nothing allocated per tick; and logic that also
runs headless, so the tally can be recomputed from a replay code, see
docs/ARCHITECTURE.md, "Treats". What the treats are is a spoiler: docs/SPOILERS.md).
