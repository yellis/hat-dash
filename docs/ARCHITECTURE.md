# How Hat Dash works

A tour for a developer new to the repository. Nothing here needs a build:
every file runs as written, in the browser, in a Web Worker or in Node.

    play/js/engine.js   the game (2020 engine, made deterministic)
    play/js/sim.js      replay codes, and running the engine without a screen
    play/js/mods.js     the mod registry
    play/js/hatdash.js  the page: modes, results, ghosts, stats, leaderboard
    play/js/hats.js     achievements                (page only)
    play/js/cheats.js   cheat codes and the console (page only)
    play/js/hosted.js   hosted-mode client          (page only, inert by default)
    play/js/share.js    moments, share cards, share sheet (page only)
    play/js/ui.js       size (Large, Full screen), shortcuts, tooltips, hats popout (page only;
                        CSS scaling only, never an input: see its header for the cheat-code rule)
    tools/verify.js     the referee (Node)

## The engine, and what changed since 2020

`play/js/engine.js` is the Winter Bash 2020 engine, itself Chromium's offline
T-Rex runner reskinned (the unicorn is still `Trex` in the code, hat stacks are
`CACTUS_*`, pennants are `PTERODACTYL`). The header lists the changes. The ones
that matter for everything else:

- **A fixed timestep.** The game advances in ticks of 1/60 s (`TICK_MS`). The
  animation loop works out how many ticks are due (at most four at a time, so a
  stalled tab does not fast-forward) and runs `step()` for each. Nothing
  gameplay-related reads the clock. A hidden tab pauses the game.
- **Seeded randomness.** Everything that shapes a course goes through
  `Runner.rng()` (mulberry32), seeded at the start of each run.
  Cosmetic things (clouds, stars, blinking) use `Math.random` so that they
  cannot steal numbers from the course.
- **An input log.** `runner.input(type)` is the only way a key press reaches
  the unicorn, and it records `(tick, type)`. Types are `J`/`j` (jump pressed,
  released) and `D`/`d` (duck pressed, released).
- **A run starts from scratch.** `beginRun()` takes the seed from
  `Runner.seedProvider` (or picks a random one), rolls the physics for that
  run (`rollConfig`: gravity, acceleration, starting speed; 2020 rolled them
  once per page load) and resets everything a run depends on. So a run is a
  pure function of its seed, its inputs and the gameplay mods that are on.
- **Two gameplay fixes**, credited in the code: a row of small hat stacks now
  collides along its whole width (in 2020 only the first stack had a box), and
  the speed can no longer creep past `MAX_SPEED` ([WBT](https://meta.stackexchange.com/users/287315/wbt)'s 2021 report, which got
  honest players auto-banned for "jumping too fast").
- **Touch courses.** A finger cannot duck on the ground, so when
  `Runner.touchMode` is set, pennants never fly low. That makes a different
  course, so the flag goes into the replay code. Touch and keyboard runs share
  one board; each row says which it was (docs/LEADERBOARD.md).
- **Hooks and internals.** `Runner.on(name, fn)` / `off` / `emit`, and
  `Runner.internals` (`Trex`, `Obstacle`, `Horizon`, `checkForCollision`, ...).
  A `crash` handler that returns `false` vetoes the crash.
- **The 2020 anti-cheat is still there** (`Runner.antiCheat`), but instead of
  calling `/hat-dash/ban-me-please-because-i-cheated` it fires a `cheat` hook.
  The page shows the famous caught-cheating screen.
- **A 600 px world**, scaled with CSS on smaller screens, never cropped.

## Replay codes

    HD1:<seed base36>:<ticks>:<score>:<touch 0|1>:<mods>:<inputs>
    HD1:imuw3v:508:86:0::259J65J63J58J35J

`<inputs>` is pairs of *ticks since the previous input* and a type. The format
is in `sim.js`, which also has `installFakeDom` (just enough of a browser for
the engine to load in Node or a worker) and `simulate` (reset the engine, feed
the inputs at their ticks, step until the crash). A code is accepted only if
the unicorn crashes on exactly the tick the code says, with exactly the score
it says.

The same code is a personal record, a challenge link (`?race=<code>`), a
ghost, and a leaderboard submission.

## The referee

`tools/verify.js` checks a code in Node. Each check gets a fresh `vm` context
(a "world") with its own built-ins: `sim.js`, a fake page, the engine,
`mods.js` and the gameplay mods named in the code are loaded into it, the
replay goes in as text and the result comes out as text. A mod that patches
`Math` changes only its own world, and no object in a world leads back to the
referee's `process`. A VM context is not a security boundary against a
determined attacker, which is why mods are reviewed and the referee runs
without secrets (see [SECURITY-REVIEW.md](SECURITY-REVIEW.md)).

Cosmetic mods never enter a replay code and are never loaded by the referee.

## The page

`play/js/hatdash.js` is the glue. On load it reads the URL:

| Parameter | |
|---|---|
| `?daily` | today's course (UTC): seed = FNV-1a hash of `hat-dash-daily-YYYY-MM-DD` |
| `?seed=abc` | a fixed course |
| `?race=<code>` | race that replay's ghost on its course, with its mods |
| `?mods=a,b` | switch mods on |
| `?look=years` / `?look=2020` | the look: Through the years (the default) or the plain 2020 look; remembered |
| `?plain` | switch off the default mods (and the look, unless `?look=` says otherwise) |
| `?api=/api` | use the room server on the same origin |
| `?parole` | lift a cheating ban early |

Then it loads `mods/index.json` and the mods it needs, enables them in sorted
order (the order hooks run in can matter, and the referee does the same),
creates the `Runner`, and on every `gameOver` encodes the replay code, records
the run (top ten in `localStorage`), shows the result card, and asks the ghost
worker to verify it (the 2020 console line, `Is Game Suspect | false`, for
real this time).

**The submit gate.** The result card offers *Submit* only when the run could
make a board, judged against the last `scores.json` (the same rule as the
referee, minus "beats your own entry"). Runs that would not make it get a
quiet note instead. Sandbox mods, cheat codes and museum exhibits hide Submit
and Challenge altogether. Share stays, but the card is stamped (see Sharing).

**Storage.** Everything is in `localStorage` under `hatdash.*`, through
`HatDash.store`, which survives private mode (it silently does nothing).

**The ghost worker** (`play/js/ghost-worker.js`) loads `sim.js`, the engine
and the mods named in a code, and re-runs the code off the main thread. For a
ghost it also returns a trace (height and ducking per tick), which the page
draws as a translucent unicorn in the `draw` hook.

## Mods

A mod is one file in `mods/` that calls `HatDash.registerMod({ id, setup })`,
plus one entry in `mods/index.json`. `setup(game)` registers hooks. The kinds:

| Kind | `index.json` | Changes scores? | Referee loads it? | Leaderboard |
|---|---|---|---|---|
| Cosmetic | `"gameplay": false` | no | no | the normal board |
| Gameplay, ranked | `"gameplay": true` | yes | yes | a category named after the mod(s), e.g. `chaos`, `hard-hat+nine-lives` |
| Sandbox | `"gameplay": true, "ranked": false` | yes | refuses it | none; Challenge is hidden too, and a shared card is stamped SANDBOX (PRACTICE for `practice`) |
| Default | `"default": true` (cosmetic only) | no | no | on for everybody, unless `?plain` (Through the years: unless the player chose the 2020 look) |
| Hidden | `"hidden": true` | | | left out of the mod list |

First person (`mods/first-person.js`) is a good example of how far a cosmetic
mod can go: it reads the simulation every tick and draws it again on its own
canvas from the saddle, but never writes to the game and never calls
`game.rng()`. So a first-person run is an ordinary classic run. Through the
years (`mods/time-machine.js`) is the same idea for scenery: the era follows
the score (or the clock, on the tour), and start years are remembered locally.
It is the default look: it also wraps `Trex.prototype.draw` and
`Obstacle.prototype.draw` to dress the unicorn and recolour the hats per year
(drawing into a cached offscreen canvas at the same place and size; positions
and hitboxes are the engine's). The page's *Look* switch
(`HatDash.setLook`) loads it or calls `HatDash.timeMachine.setActive`, live,
so even a mid-run switch only changes pixels. It is never in a replay code, so
a run in either look is the same classic run.

The rules (determinism, no network, no `eval`, no clock in gameplay code) are
in [mods/README.md](../mods/README.md) and enforced, as far as a regular
expression can, by `tools/check-mods.js`.

## Sharp at every size, and readable in every year

**Resolution.** The world is 600×150 logical pixels and stays so: the
simulation never reads the canvas. At Large and Full screen `fitBacking()` in
`play/js/ui.js` gives the canvas a backing store of 600k×150k device pixels,
where k is the shown width × `devicePixelRatio` / 600 rounded up (at most 5),
and sets the context's transform to k. Every drawing call keeps its 600×150
coordinates; sprites come out as pixel art at whole multiples (smoothing off),
and everything drawn in code (scenery, text, the game-over plate, treat
bubbles) is drawn at the screen's resolution. When the shown size is not a
whole multiple (a 977 px wide window, a 125% zoom), the canvas gets class
`hd-soft` and the browser scales the one-size-up picture down smoothly, so no
row of pixels is doubled and its neighbour not. A canvas narrower than 600 CSS
pixels (a phone) keeps the engine's own `floor(devicePixelRatio)` backing
store, as before. The engine only uses its 100% sprite sheet (`IS_HIDPI` is
false), and that is all it needs at k times.

**Redrawing a standing picture.** Changing the backing store clears the
canvas. When that happens outside a run (the start screen, a pause, game
over), `ui.js` calls `Runner.prototype.repaint()`: it draws the ground, clouds,
obstacles, the unicorn and the game-over panel again where they are and emits
the `repaint` hook. No tick, no rng, nothing moves. It does not emit `draw`,
because mods do logic in `draw` (treats are taken there); a mod that draws
something standing (Through the years, treats) draws it again in `repaint`.

**The readability rules** (`mods/time-machine.js`, top of the file). A player
must tell in a quarter of a second where the unicorn is, what will hurt, and
what is decoration, in every year. They are code, not advice, so an era cannot
break them by choosing a colour:

1. *Actors* (the unicorn, hat stacks, pennants) get the same one-pixel outline
   in the era's *ink*: near-black in a light era, white in a dark one
   (`era.dark`). They are drawn from the sprite, opaque, at full saturation;
   the hat styles (`snowcap`, `ice`, `knit`, `grey`) only recolour, never fade.
   Nothing else is outlined.
2. *Scenery* painters (`paintSky`, `paintMid`) get a toning context, never the
   real one. Every colour goes through `tone()`: pulled towards `era.haze.color`
   by `era.haze.amount`, saturation capped, then squeezed into the era's
   luminance band (a light era: relative luminance 0.20 to 0.62, so the ink
   always has at least 4:1 and the white unicorn's body stays lighter than any
   snow; a dark era: at most 0.14, so white ink has at least 5.5:1).
3. *The lane*: from y 120 down is a plain band in `era.lane`
   (`[top, bottom, edge line]`, the band colours forced into the luminance band
   too). The sky is squeezed and clipped above it, and the scrolling strip is
   drawn at 72% with its ground on the horizon, so nothing decorative stands on
   the running line at the size of a stack.

`HatDash.timeMachine.audit()` returns those numbers per era (ink against the
lane, the haze and the worst scenery allowed; white against the palest scenery
in a light era) and lists problems; `HatDash.timeMachine.showYear(2014)` shows a
year at once, for checking one by eye. The bot (`autopilot` on) and the tour
never unlock start years. `HatDash.timeMachine.setStartYear(year)` starts the
next run in an unlocked year, and `yearReached()` says which year the current or
last run was in (with the look on), for a "carry on where I stopped" mode.

## The choices under the game, Arcade, Classic and Continue

**Arcade or Classic.** The rules preference is `hatdash.rules` (`'arcade'`,
the default, or `'classic'`). `?classic` stores Classic; a non-race
`?mods=relaxed` stores Arcade; `?plain` is Classic for that page only. In
`loadMods`, when the address names no gameplay mod, it is not a race, and the
preference is Arcade, the page adds `relaxed` (Arcade's id, kept so codes and
boards do not change). `classicRules` is true when no gameplay mod other than
`autopilot` or `practice` is on; then no default mod loads (only the look, if
`?look=years` asks for it), so Classic is the 2020 game. Links the page makes
(`share.js` `playUrl`, choice links, taking over from the bot) carry
`?classic` when the rules are Classic, so they open under the same rules for
anybody. Stats keep a best per category (`stats.bests`, `syncBest()`; old
`best` is the classic one), and daily tries are stored under
`day + '/' + category` (`dailyKey`; plain `day` for classic, as before).

`renderModes()` in `play/js/hatdash.js` draws labelled rows (Rules, Course,
View, Extras) from the address: a state `{ mode, diff, other }` read from
`?daily`/`?seed`/`?mods=` and turned back into a link per choice
(`choiceUrl`), so old links keep working. Rules come from `RULES` (`relaxed`
shown as Arcade, none as Classic, `hard-hat`, and behind *More* `crescendo`,
`chaos`, `moon`, `nine-lives`); Course is Random, Daily or Continue
(`practice`); `workshop` is a rule under *More*. A pill that cannot go with
the current choice is an `aria-disabled` link that toasts why. `js/ui.js` puts
Size into the View row (it targets `.bar`); the page moves Keyboard shortcuts
to Extras. Everything secondary (more rules, First person, the cheat museum,
Stopwatch, Reputation, Hitboxes) is in one `#more-choices` box behind one
*More choices* button (`paintMore`, remembered as `hatdash.moreChoices`, open
by itself when one of them is current). *Party* is a link that adds or
removes `PARTY` (rainbow, confetti, commentary) from the cosmetic mods in the
address. The panel of a mode with settings goes in `#mod-panels`, right under
the game; `paintSettingsLink()` adds a *Settings ↓* link to it, and in full
screen `ui.js` can show it in a drawer under the full-screen bar.

**Relaxed** (`mods/relaxed.js`) sets `MAX_SPEED` to 10 and the gap
coefficient to 0.75 in 'beginRun', and at setup replaces the unicorn's
`Trex.collisionBoxes` with the body boxes only (torso, neck and face running,
the body ducking), each 2 px smaller on every side. The referee builds a fresh
world for every code, so this never leaks into another category. Classic (no
mod) is untouched. Changing these rules breaks Relaxed codes: re-record its
golden replays with `node tests/golden/regen.js --mod relaxed`.

**Arcade's pickups** are in the same mod. The 'obstacle' hook numbers the
obstacles of a run and gives one a coin (`o.hdCoin`) when a hash of the seed
and that number says so (the first stack from the 6th obstacle always, lower
than the rest, then at least 7 apart and one in 5; never a pennant); `game.rng()` is never called, so the course is the one it
would be without coins. The coin's height is fixed when it is placed: the
highest the unicorn's top has reached in this run's jumps so far (without a
drop), plus 8 px, so only a near-full jump takes it. The 'tick' hook takes a coin whose box the unicorn's
bounding box touches, and runs slow motion: the speed the run would have had
(`base`) keeps climbing by `ACCELERATION`, and `currentSpeed` is set to 70 %
of it, easing back over the last 60 ticks; an obstacle placed meanwhile gets
its gap widened by `width × (base − speed) × 1.5`, the speed part of the
engine's largest gap at full speed. The shield is a 'crash' veto that shifts
the obstacle away, as Nine lives does. Every 3 coins make a heart (at most 2; the meter starts at 2, so the first takes one):
the same veto, then 90 ticks in which every 'crash' is vetoed (the obstacle
stays and the unicorn passes through) and a stumble to half speed that eases
back, run like slow motion from `base`. An obstacle the veto saved the run
from gets `hdHit`, so hats.js and quests.js do not count a pennant that was
hit as one run under. If another mod (Nine lives) already took the obstacle
off the front, the hook only vetoes. The feather wraps the runner's
`input()` once per runner: a jump pressed in the air while it has charges is
logged like any input and restarts the jump, and the referee, which drives the
same `input()` from the code, does the same. Drawing (coins, the shield ring,
the plate at the top) happens only on a page; `HatDash.arcade.force(kind)`
puts a coin on the next stack for trying things out, and marks that run as
not counting, because its code cannot verify.

**Watch the bot** (`mods/autopilot.js`, page only) is a demo: a line under the
game, a capture-phase key/touch listener that, mid-run, takes over (the page's
`HatDash.botTakenOver()` drops `autopilot` from the address and the category,
then the run restarts as the player's), and an end card once the score has
crossed every year of the time machine's cycle and 90 s have passed, at the
next year boundary. `r.stop()` pauses; the fixed timestep keeps the bot's run
the same as without the card.

**Continue** (`mods/practice.js`, unranked). The page keeps, per run, the speed
at which each 150-point year was entered (a 'tick' hook); at the end of a
Normal or Relaxed run (practice included, not the bot's, not a cheated one)
that ended past 150 points it stores `hatdash.practice` = `{ score, speed,
difficulty }` for the start of the year it ended in. The practice mod's
'beginRun' hook sets `distanceRan = score × 40` (the score is distance ×
0.025) and `currentSpeed`, so no engine change is needed; Through the years
follows from the score. Why the start of the year rather than the crash
point: the crash point is a moment the player could not handle, and the start
of the year gives them the whole stretch that beat them, at its real speed,
after the usual three empty seconds. A practice code carries `practice` in
its mod list, which the referee refuses; removing it does not help, because
the same inputs from 0 crash somewhere else.

**Runs that do not count.** `HatDash.runCounts()` is false with a cheat
code, the bot (`HatDash.botRunning`) or practice. Then the page records no
game, best or daily ghost and puts the engine's high score back; `hats.js`
and `confetti` skip the run, and share cards drop "personal best".

## Hats, cheats and tainting

`play/js/hats.js` only observes (`Runner.on`); earned hats live in
`hatdash.hats`. Mods add hats with `HatDash.hats.register` and `award`.
The Wardrobe (`wardrobe/`) reads that same entry (and `secret-doors`.hats) to unlock
its "Earned in the game" hats; each has a `need` naming the game hat. Defender of the
Unicorn is the exception to "award gives it": the Konami code only records the
back door in `hatprog`, and the hat comes with the next clean (untainted) run.

`play/js/cheats.js` listens for typed codes. A code that changes the game sets
`HatDash.tainted` the moment it takes effect: the page does not record that
run, hides Submit and Challenge (a shared card gets a CHEAT CODE stamp), and the hats skip it. Gameplay codes
last one run and everything they changed is put back before the next. Cosmetic
codes only draw and never call `Runner.rng()`. The cheat museum mod taints its
exhibits the same way.

When the 2020 anti-cheat fires, the page shows the caught-cheating screen. A
real attempt is banned for 24 hours (in `localStorage`; `?parole` lifts it). A
museum exhibit or a cheat code was a demonstration, so that "ban" lasts until
a reload.

## Sharing

`play/js/share.js` (with `play/css/share.css`) is page only and purely
cosmetic. It has three parts.

**Capture, during a run.** On `ready` (so after every mod, which makes its
`draw` hook the last one and the frame complete) it registers `beginRun`,
`tick`, `draw`, `pause` and `resume` hooks. `tick` only *reads* the runner: the
score, `HatDash.timeMachine.yearAtScore()`, and, while the unicorn is in the air
over an obstacle, the gap between its collision boxes and the obstacle's (the
same boxes `checkForCollision` uses, no new objects). When something notable
happens it notes a pending moment; that tick's `draw` hook then copies the game
canvas (or First person's canvas) into a pooled offscreen canvas with one
`drawImage`. The moments: passing your personal best, each 500/1,000 points, a
new Winter Bash year, a close call (cleared by 3 px or less; dropped if that
obstacle is the one you crashed into), coming back out of a secret door (a
`resume` with no `pause` before it: the doors stop the runner and call
`play()`), and the crash. At most seven plus the crash, with per-kind caps,
nothing while the tab is hidden. Night mode is a CSS filter on the page, so it
is recorded as a flag and applied to the copy's pixels later.

**Why it cannot change a replay.** No hook writes to the runner, its config or
its obstacles, none calls `Runner.rng()` or presses a key, none returns `false`
(which would veto a crash), and everything is wrapped in `try`. The referee and
the ghost worker never load the file. A run played with it verifies in the
worker without it, which is what the page's own `Is Game Suspect | false`
check does after every run.

**After a run.** On `gameOver` (deferred with `setTimeout` so `hatdash.js` has
filled in the result card and `hats.js` has awarded hats) it works out what the
run was: score, mode, daily number and streak, Winter Bash year, personal best,
ghost race outcome, hats earned since `beginRun`, tainted or sandbox. The result
card gets a strip of moment thumbnails and *Share this hat* buttons, and *Share*
(kept visible for cheated and sandbox runs too) opens a `<dialog>`. Only then is
a card drawn: 1200×630 or 1080×1920 on a canvas, pixel art scaled by whole
numbers without smoothing, with the page's palette and font and the sprite
sheet. Cheated, museum and sandbox runs get a stamp across the picture and no
replay reference; honest runs show `replay #xxxxxxx`, the FNV-1a hash of the
replay code in base 36 (`HatDash.share.ref(code)`), so a card can be matched to
a code.

**Sharing** uses only the browser: `navigator.share` with the PNG as a file
where `navigator.canShare` allows it (the picture is made before the click, as
Safari refuses a share that follows an `await`), *Save image* (a download link
to a blob URL), *Copy image* (`ClipboardItem`), and links to each network's
public share URL, opened in a new tab with `rel="noopener noreferrer"`. Those
URLs can carry only a link and text, which the dialog says. The link is the
`?race=` challenge link if it is at most 2,000 characters (8,000 for the share
sheet and the clipboard), else the plain game link in the same mode (`?daily`,
`?seed=`, `?mods=`). A daily run is numbered from 16 December 2020 (the first
day of Winter Bash 2020 is daily #1). Nothing is uploaded and no network code is
loaded: the CSP did not need to change.

## Secret doors

`mods/secret-doors.js` is a default, hidden, cosmetic mod. Entering a door
calls `runner.stop()`, which only stops ticking: the replay is seed plus
inputs per tick, so the referee never sees the pause. When the mini-game ends
the run resumes, and any key that was held inside the door is released with an
ordinary logged input. Door timing and the mini-games use `Math.random`, and
mini-game scores never touch the run's score. In a run a door is drawn
see-through (so it never reads as a stack to jump) and carries the glint, the
one sign every special thing on the course has (`HatDash.specialTell`, see
mods/README.md). `HatDash.secretDoors.enter(id, { fromRun: true })` opens a
door's game from a run another mod has already stopped (the stairway's top
step); the door then resumes the run after its own 3-2-1.

**Why coming back cannot end the run.** The run carries on from the tick the
unicorn went in, so whatever was ahead then is ahead after the 3-2-1. A door
therefore stands in a clear stretch, not against a stack: when a stack A is
made, the engine has already chosen the gap to the next one (B comes once A's
right edge plus `A.gap` is on screen, so the stretch is at least
`min(A.gap, 600)`), and the door goes into it at least 24 ticks of running
(plus 10% for a pennant) before B, counted from the latest moment it can be
entered. It is decided a tick later, so a stairway that took that gap keeps it.
And a door only opens while nothing on the course is closer than 18 ticks
ahead (the phone's ENTER button shows early, before the stack in front of the
door has been jumped, and stays hidden until it has). At speeds above about 18
no stretch is that long, and no more doors come. The bot (Watch the bot) never
goes in.

## Stairway

`mods/stairway.js` is a default, hidden, cosmetic mod: now and then three
floating steps of light rise across a wide gap. Coming down on the first step
(any jump, a tap included) stops the run with `runner.stop()`, exactly as a door
does; the climb and a short flight (or, rarely, a door on the top step) happen
on an overlay canvas over the frozen frame, which is `runner.repaint()` with the
unicorn left out. Then a 3-2-1 and `runner.play()` from the same tick, the
unicorn exactly where it was, coming down from the player's own jump.

**Why it cannot change a replay.** The steps are not obstacles and standing on
one is a picture; the engine's unicorn is never moved. Ticks stop while the
scene runs, keys and touches (the phone's jump pad included) are caught before
the engine sees them, and a jump key let go in the scene is released with an
ordinary logged `j`. Placement is the mod's own hash of (`runner.seed`, the
obstacle's number) plus the gap the engine already chose (`obstacle.gap`), the
speed and the jump physics; it never calls `Runner.rng()`, so the same seed and
inputs put the stairway in the same place. Sky stars are a tally of their own
(`HatDash.store` `stairway`), never the score or the treats tally. The referee
and the ghost worker never load it (setup does nothing headless).

**Why it cannot kill you unfairly.** After the scene the run goes on exactly as
your jump would have without the stairway, so the stairway is only placed where
that jump is safe: from the first step, at least (fall time + 20 ticks) of
running before the next stack, at that speed plus 10%. Landing on a step checks
it again against what is really on the course; if it fails the steps dissolve
and the run never stops. A gap wider than the course only means "once A has
left it", so `obstacle.gap` counts up to 600; stretches that long stop existing
at about speed 18, so stairways come between score 350 and about 1,500, at
least 700 points apart. With the bot playing (`HatDash.botRunning`) they are
drawn but inert.

**Shapes.** Steps come in three shapes (`SHAPES`; one stairway at a time,
so `STEP_W`, `STEP_DX` and `SPAN` follow the one on the course):

| shape | when | step | spacing | between steps | catch slack | landing grace |
|---|---|---|---|---|---|---|
| first | until this device has climbed one | 72 px | 100 px | 28 px | 22 px | 8 ticks |
| gentle | every other mode, after that | 56 px | 76 px | 20 px | 12 px | 5 ticks |
| tight | Hard hat | 40 px | 34 px | overlapping | 6 px (coming down only) | none |

All but the tight shape stand early in the gap (60 px after the stack before),
leaving all the room after them, and take any jump that reaches them, not only
one coming down onto a step: going up, coming down or passing over, from the
slack in front of the first step to the slack past the second, and a jump that
came down the grace short. If the safety check fails on a tick it is tried
again on the next instead of dissolving the steps. The scene hops the unicorn
onto the nearest step; from there every hop is the player's own press, with no
hurry (a newcomer's climb waits 8 s, not 2.5, and each landing lights the step
up). Placement also leaves room for a landing on the second step, and for a
pennant's extra speed (up to 0.9 px a tick, more than 10% early on).

Measured with the bot playing up to the steps and one jump pressed when the
first step is a set distance ahead of the front foot (seeds 4, 11 and 23): the
first stairway, at about speed 7.4, climbs for every press from 230 px ahead
to 240 px past (about 1.05 s), apart from presses so early that the unicorn
comes down on the stack before; later gentle ones, at about speed 10.5, from
300 px ahead to 240 px past (about 0.85 s). Before, with the tight shape and
landing only, it was 120 to 230 px ahead (100 to 185 ms) and, for later ones,
a few px (16 to 64 ms). `tests/unit/stairway.test.js` keeps some of these.

**Newcomers.** Until this device has climbed once (`stats.climbs` is 0, and
not while the bot plays), every run skips the chance roll: the first wide gap
from score 80 (speed about 7, the course still slow) gets a stairway of the
first shape, and a missed one comes back at the first wide gap 120 points
later. These have no door on top and a beacon (a glow, a bouncing arrow and
"Steps ahead: jump on!" top right, clear of the year banner); unclimbed, they
say "Missed: again soon" (or "Too close"). The first climb's toast points at
the next secret, the see-through door.
Placement now depends on the device as well as the seed, which is fine
because the stairway is cosmetic: the sim, replay codes and reference replays
are unchanged. The first secret door then waits until score 320 to 420 so the
two do not crowd each other. A first climb or a first door adds a toast, and
`mods/secret-doors.js` keeps a "Secrets found n of N" list under the game
(`#secrets`, found ones named, the rest a "?" and a one-line hint, "Play again"
for found mini-games). A secret the player ran past (`HatDash.secrets.passed`)
is named in one line on the game-over card (`#result-secrets`). Other mods add
rows by pushing functions onto `HatDash.secretExtras` (each returns
`{ name, found, note, hint }` or null, asked each time the list is drawn) and
report a pass with `HatDash.secrets.passed(id, score, { label, how })`. A mod adds
a door of its own with `HatDash.secretDoors.addGame(def)` (a `GAMES` entry plus
`only()`, `drawDoor`, `tapAim`, `ownHud`): it is extra, so `secretDoors.games`
(the stairway's choice) and the keeper hat stay on the core four.

## Treats

`mods/treats.js` is a default, cosmetic mod that puts collectible things on
the course (what they are is a spoiler: SPOILERS.md). A treat is not an obstacle:
it is not in `horizon.obstacles`, the engine has no box for it, and it is drawn
in the `draw` hook after the frame. The mod's own overlap test (a circle
against the unicorn's `Trex.collisionBoxes`, the boxes `checkForCollision`
uses) decides when one is taken.

**Why it cannot change a replay.** No hook writes to the runner, its config, the
unicorn or the obstacles, presses a key, or returns `false`. It never calls
`Runner.rng()`: where a treat goes is the mod's own integer hash of
(`runner.seed`, the obstacle's number in the run), so it takes no numbers from
the course. The tally is a separate number, never added to the score, never in
a replay code, never submitted. The referee and the ghost worker never load
it. A replay code made on a page with it verifies without it, and the same
inputs on a `?plain` page give the identical code.

**Deterministic, so recomputable.** Placement reads only the seed, the obstacle
count, each new obstacle, the speed and the run's jump physics (it plays the
engine's `updateJump` arithmetic forward once per obstacle to find the top of
a full jump, so Moon, Chaos and the Workshop are followed); collecting reads
only the unicorn's position and boxes. Everything else (the look, the year on
one rare item, doors, particles, animation) is drawing only. So the tally is a
pure function of the replay, and the mod runs its logic headless too:

    world = makeWorld(replay.mods)       // tools/verify.js
    load mods/treats.js into it, HatDash.enableMod('treats')
    HatDashSim.simulate(world, replay)   // as simulateIn does
    HatDash.treats.lastRun.count         // the tally

A future leaderboard column ("treats") could run that after a code verifies,
in the same world, and publish the count beside the score, without changing
the replay format or any category. Two caveats for such a column: enable
`treats` in sorted order with the gameplay mods, as the page does (a gameplay
mod that changes obstacles in its `obstacle` hook and sorts after `treats`,
like `workshop`, would otherwise see a different order), and a run played in
First person, the museum or with treats switched off had no treats on screen,
so its recomputed tally would be a number the player never saw.

## Touch input

On a touch screen (`(hover: none) and (pointer: coarse)`) the page sets
`Runner.touchMode`, shows touch copy, and adds a jump pad under the game. The
pad passes its touch events to `runner.handleEvent`, exactly as a touch on the
canvas would, so the inputs (and the replay) are the same: a tap is `J` then
`j`, and a downward swipe mid-jump is a speed drop (`D`, `d`).

## The leaderboards

The page and the referee are the same in all three; only where submissions go
and who keeps the board differ. Details and trade-offs:
[LEADERBOARD.md](LEADERBOARD.md).

**GitHub issues** (the default):

    game ──Submit──> pre-filled issue "Score: ..." with the replay code
                       │
                       ▼  every 10 min (.github/workflows/leaderboard.yml)
                     referee job: node tools/leaderboard.js batch
                       (no token; plays each replay back)
                       │ results
                       ▼
                     apply job: tools/leaderboard-apply.js
                       (never runs game code; commits leaderboard/scores.json once,
                        then comments on and closes each issue)
                       │
    game <──fetch─── GitHub Pages serves scores.json

**Room server** (`node tools/server.js`, `?api=/api`):

    game ──POST /api/submit {name, code}──> tools/server.js ──verify──> scores file
    game <──GET /api/scores──────────────── (same process serves the game too)

**Hosted** (`tools/hosted/`, set up with `deploy/`):

    game ──GET /api/course──> server: signed course token (the seed)
    game ──POST /api/submit──> 202 + receipt ──> queue ──> referee processes
    game ──GET /api/result/<receipt>──> verdict
    game ──POST /api/count──> finished games and jumps, added up (counts.json)
                                     server ──git push──> scores repository ──> Pages
    game <──fetch scores.json── Pages (the board never touches the server)

**Verified hats** (all three). After a run verifies, `tools/hats-proof.js`
plays it once more with `play/js/hats.js` watching and keeps the hats on its
allow-list; `verify()` is not changed, so no score or verdict can be. The
entry gets `hats` (Wardrobe ids, rarest first) and the page draws each row's
unicorn wearing the first (`play/js/board-hats.js`, with the Wardrobe's
`HatWardrobe.compose`). In hosted mode the hat pass runs in the referee's child
process and the server adds Festive Bobble Hat from the course token's date.
See [LEADERBOARD.md](LEADERBOARD.md#verified-hats).

## Content-Security-Policy

GitHub Pages cannot send headers, so every page has a CSP meta tag: scripts,
styles and workers only from the site, no inline scripts, no inline styles.
Script-made styles go through `Runner.addStyles(css)`, which uses a
constructed stylesheet (CSSOM, which CSP does not block). `connect-src` lists
every host a page may talk to; for hosted mode the two origins are added in
`play/index.html` and `play/js/config.js` together. The Wardrobe is the one
page that may load images from any https host (profile pictures) and talk to
`api.stackexchange.com`.

## Tests

`node tools/test.js` runs them (quick, about a second); `node tools/test.js
--full` runs everything CI runs. The plain-language guide is
[TESTING.md](TESTING.md).

- Golden replays (`tests/golden/`): replay codes recorded once by the bot
  (plain, touch, every ranked mod, mod combinations, a ten-minute run) must
  play out tick for tick as recorded, with the same `ENGINE_VERSION`. They
  catch a change that would quietly stop real scores from verifying. A new
  ranked mod adds its case with `node tests/golden/regen.js --add`.
- Unit tests (`tests/unit/*.test.js`, `node:test`): the real page booted
  headless in Node.
- `node tools/verify.js --selftest`: bots play 25 classic games that must
  verify and 25 forgeries that must not; 20 bot games for each ranked gameplay
  mod; every combination of two and three ranked mods; and a world that
  rewrites `Math` and `JSON` must change nothing outside itself. The 25
  classic games also go through the hat pass, which must leave every verdict
  as it was (`tests/unit/hats-proof.test.js` does the same for every golden
  replay).
- `node tools/check-mods.js`: every mod loads without a page, matches its
  `index.json` entry, passes the static scan (no network, `eval`, navigation,
  and for gameplay mods no `Math.random`, clock or transcendental `Math`), and
  every ranked gameplay mod's bot runs verify.
- `node tools/smoke.js` (optional locally, `--browser`): the real pages in
  a headless Chrome / Edge.

CI runs `node tools/test.js --full` and the browser smoke test on every push
and pull request.

## Changing the engine without breaking replays

Every code on a leaderboard is only as good as the engine that re-runs it.

1. Ask: could this change make any existing replay play out differently? That
   includes anything that consumes `rng()` in a different order, touches
   physics, collision, obstacle generation or input handling, or changes what
   a fresh runner starts with.
2. If no (drawing, the page, comments), go ahead. Run both tests.
3. If yes, bump `Runner.ENGINE_VERSION` at the bottom of `engine.js` and say so
   in the pull request. Old codes on the board will stop verifying; the hosted
   server reads the version and tells old pages to reload.
4. Keep cosmetic randomness on `Math.random` and gameplay randomness on
   `rng()`. A cosmetic mod that calls `rng()` silently changes the course.
5. `original/` is a museum. Nothing in it changes.
