# Spoilers

How the secrets work: the secret doors, the stairway and the treats. Players
are meant to find these by themselves, so the game, the README and the landing
page only hint. This file is for contributors. Stop reading if you would rather
stumble on them. (The cheat codes have their own list: [CHEATS.md](../CHEATS.md).)

## The secret doors

- `mods/secret-doors.js` is a cosmetic mod marked `"default": true` and
  `"hidden": true` in `mods/index.json`, so it is on for everybody and absent
  from the mod list. `?plain` switches default mods off.
- Every so often a door scrolls past, standing in a clear stretch between two
  stacks of hats, so that coming back out there is always time for the next
  one. Duck (the `D` input, or the ENTER button that appears on the jump pad)
  to enter. Watch the bot runs past them. Behind the four doors are four
  original mini-games: Hat Squall
  (a shooter), Scarf Snarl (a crawler shooter), Hat Rack Rally (paddle and
  bricks) and Tall Order (balance a tower of hats).
- Found doors stay unlocked in the Mini-games list of the Secret doors panel
  under the game, and each win
  awards a hat (finding all four awards a fifth). The `KNOCKKNOCK` cheat code
  summons a door.
- Scores cannot be affected: entering calls `runner.stop()`, which only pauses
  ticks; see [ARCHITECTURE.md](ARCHITECTURE.md#secret-doors).
- Debugging: `HatDash.secretDoors.open('squall')`, `.spawnDoor('snarl')`, and
  more in the file header.
- A door is drawn see-through and carries the glint, the one small sign every
  special thing on the course has (a faint plus at its top-right corner that
  blooms every few seconds). A returning player learns to look for it.

## The stairway

- `mods/stairway.js`, default and hidden like the doors. Once or twice in a
  long run (from score 350, at least 700 points apart, while gaps are still
  wide enough: up to about score 1,500), three floating steps of pale gold
  light rise across a gap, with a rising arrow of sparkles and the glint on the
  top step. Run under them and nothing happens.
- Come down on the first step (a tap jump reaches it; a held jump can land on
  the second) and the run stops still. Jump (or tap) up the steps; at the top
  the unicorn flies for a few seconds over far-off hat stacks: hold to rise,
  let go to glide, catch the twelve sky stars. Then it glides back to where it
  left, 3-2-1, and the run goes on. Wait without jumping and it hops back down.
- About one stairway in five has a door on the top step: one of the four
  mini-games, which then counts as found.
- Sky stars are their own tally; all twelve in one flight earns the secret hat
  *Stargazer's Beret*. Nothing touches the score; see
  [ARCHITECTURE.md](ARCHITECTURE.md#stairway).
- Newcomers: until this device has climbed once, every run brings a stairway
  at the first wide gap from score 80, with the widest, most spread-out
  steps, drawn with a glow, a bouncing arrow and "Steps ahead: jump on!", and
  back again 120 points later if missed. Any jump that reaches the steps
  (going up, coming down, passing over, or just short) puts the unicorn on
  them; each further step is one more press, with no hurry. A miss says
  "Missed: again soon". Later stairways are a little narrower (Hard hat keeps
  the old quick flicker). After the first climb a toast says it was secret 1
  of 5 and points at the see-through door;
  under the game, "Secrets found n of N" names the found ones and gives a hint
  for each "?". Run past a secret and the game-over card says so.
- Debugging: `HatDash.stairway.force()` (the next wide gap gets one),
  `.force('door')` or `.force('rally')` (with a door on top), `.course`,
  `.stats()`, `.manual(true)` and `.step(n, true | 'hold' | 'release')` to
  drive the scene by hand.

## Treats

The README and the mod list only say "not everything on the course wants to
hurt you". This is the full list.

- `mods/treats.js` is a cosmetic default mod (`"gameplay": false`,
  `"default": true`, visible in the mod list). `?plain` switches it off, and so
  does the *Show treats on the course* box in its Treats panel (the panel
  appears once you have taken one). It is off in First person and the cheat
  museum.
- About one obstacle in four (from the third on) carries a treat in a bubble:
  a white disc with a dark ring and two twinkles (a shape no obstacle has, so it
  reads without colour), bobbing gently. It sits in one of three places:
  **over** a stack of hats at the very top of a full jump at that speed (time
  the jump so its peak is over the stack), **under** a pennant high enough to
  run under (take it by *not* jumping), or on the ground halfway along a
  **gap** between two stacks wide enough to land in. A treat that anything
  drifts into pops, so none ever hides an obstacle or needs a crash.
- Everyday treats: cocoa, candy cane, gingerbread star, bauble, peppermint.
- Rare surprises (one treat in ten, in a gold ring), each with a short,
  purely cosmetic effect and a toast: the **golden hat** (the rarest: a rainbow
  trail for five seconds), a **record** ("now playing" the song the 2020
  caught-cheating page sent people to, for three seconds; it once mimicked the
  ban headline, which players took for a real ban), the **waffle**
  (the site switcher joke), a **tiny dinosaur** (runs at the unicorn's heels
  for a moment: the engine began as Chromium's T-Rex game), a **404 block**
  ("Treat Not Found"), a **key** (arms the next secret door, through
  `HatDash.secretDoors.spawnDoor()`, if the doors are on) and a **Winter Bash
  snowflake** (labelled with the year Through the years is showing, 2020 in
  the plain look). Eggs play the game's score chime unless muted.
- Rewards: *Treats: N* next to the score and on the result card, a best and a
  lifetime total in local storage (`hatdash.treats`), never added to the score,
  never in a replay code, never submitted. Six secret hats: Sweet Tooth Toque
  (first treat), Pick-and-Mix Pillbox (10 in one run), Sugar Rush Sombrero (100
  in all), Five-Course Toque (all five everyday treats), Gilded Topper (the
  golden hat) and Egg Hunter's Deerstalker (all seven surprises). Tainted runs,
  the autopilot and sandbox mods keep nothing.
- Where treats go is a hash of the run's seed and the obstacle's number, never
  `game.rng()`: the same course always has the same treats, so the daily course
  and ghost races share them. The tally is a pure function of the replay, and
  can be recomputed headless (see [ARCHITECTURE.md](ARCHITECTURE.md#treats)).
- Debugging: `HatDash.treats.force('golden')` puts a given treat on the next
  obstacle (that run then keeps nothing); `HatDash.treats.run`,
  `HatDash.treats.stats()`.
