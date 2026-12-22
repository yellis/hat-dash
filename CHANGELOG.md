# Changelog

## 2026: the open-source release

Hat Dash as it ran during Winter Bash 2020 (16 December 2020 to 4 January
2021) is in `original/`, with its server calls removed. Everything else is new
around it. This entry separates the two kinds of change, because only the first
kind affects how the game plays.

### Changes to the game itself (`play/js/engine.js`)

These change what happens on the course compared with 2020. Each is commented
in the engine.

- **Fixed timestep.** The game advances in 1/60 s ticks instead of by however
  long each animation frame took. Physics no longer depends on the frame rate.
- **Physics rolled per run.** 2020 picked gravity, acceleration and starting
  speed at random once per page load; now they are rolled from the run's seed
  at the start of every run.
- **Seeded courses.** All gameplay randomness comes from the run's seed, so the
  same seed and the same key presses always give the same run.
- **Rows of small hat stacks collide along their whole width.** In 2020 a row
  of two or three small stacks had a collision box on the first stack only, so
  the unicorn's tail could pass through the rest.
- **Speed stops at `MAX_SPEED`.** It could creep just past it, which then
  tripped the "Jumping too fast" auto-ban for honest players. Found and
  reported by [WBT](https://meta.stackexchange.com/users/287315/wbt) in 2021.
- **Touch courses.** On a touch screen pennants never fly low (a finger cannot
  duck on the ground). Touch runs are a different course and have boards of
  their own.
- **Smaller things.** A click jumps (a 2020 feature request); Space no longer
  scrolls the page; the world is always 600 px wide and is scaled, not
  cropped, on small screens; a hidden tab pauses the game; the 2020 anti-cheat
  fires a hook instead of calling the server.

### New around it

- **Community:** GitHub Discussions (forms for runs, mods, ideas and help),
  `SECURITY.md` for private exploit reports, and a code of conduct.
- **Replay codes and the referee.** A score is a seed plus every input, and
  `tools/verify.js` plays it back to check it.
- **Leaderboards** that trust nobody, three ways: GitHub issues refereed by an
  Action (no server), a one-file room server, and an optional hosted server.
- **Games and jumps.** The home and play pages show how many games were finished
  and how many jumps made, all time and today (UTC): a rough count, for fun.
- **Verified hats on the leaderboard.** Every row shows a small unicorn wearing
  the hat its run earned, as proven by the referee from the replay (Four-Oh-Four
  Fez, Stratosphere Tiara, Thrifty Hopper's Beret, Roll-the-Dice Cap,
  Four-Digit Top Hat, Moonlit Nightcap, Thumb-Runner's Phone Hat, and Festive
  Bobble Hat by the server's date in the season); the rarest is shown, the
  others are in its tooltip. Rows with no proven hat show the unicorn bare. The
  player never chooses the hat. `scores.json` entries gain an optional `hats`
  list; old rows stay valid. No score or verdict changes: the hat pass runs
  after the verdict (`tools/hats-proof.js`). The apply step now also accepts
  the bot league's `inputs` field, which it used to refuse.
- **The play page:** a modes row (Classic, Daily, Through the years, First
  person, Chaos, Crescendo, Hard hat, Workshop, Watch the bot, Cheat museum), a
  daily course, ghost races and challenge links, personal stats, 44 hats,
  fifteen cheat codes, touch play with a jump pad, and a few secrets.
- **The choices under the game, in four labelled rows:** *Mode* (Classic,
  Daily, Continue, Workshop), *Difficulty* (Relaxed, Normal, Hard hat,
  Crescendo, Chaos), *View* (the Look switch, First person, Size) and *Extras*
  (Watch the bot, Cheat museum, Sound, Keyboard shortcuts), with a "Playing:"
  line saying what is chosen. Through the years is only the Look switch now,
  not a mode as well; Classic no longer changes the look. A choice that cannot
  go with the current one (a difficulty in the Workshop, Hard hat in Continue)
  is greyed and says why when pressed. Every old address still works. Only the
  main choices show: Workshop, Crescendo and Chaos wait behind a row's *More*
  button (remembered; open by itself when one of them is chosen), and the
  landing page's "Ways to run" has the same split. *Party* in Extras switches
  on Rainbow, Confetti and Commentary together, and *More fun* has Stopwatch,
  Reputation and Hitboxes: cosmetic, so scores count as usual. The Mods panel
  says what a mod is, that ticking one reloads the page, and which ones change
  the board.
- **Arcade pickups** (`mods/relaxed.js`): about one stack of hats in twelve
  has a gold coin just above it; clear the stack through the coin to get a
  **shield** (the next hit is knocked away and the run goes on), **slow
  motion** (70 % speed for five seconds, easing back; stacks placed meanwhile
  get full-speed gaps) or a **feather** (three jumps in the air). Coins are
  placed from the seed and the obstacle's number, never on pennants, and the
  effects are part of the simulation, so the referee replays them. A plate
  at the top of the game shows what is active and for how long. This changed
  Arcade's rules before launch: its golden replays were re-recorded
  (`tests/golden/regen.js --mod relaxed`, three cases), and Arcade codes
  made before it no longer verify. Classic and every other rule set are
  unchanged.
- **Arcade keeps getting a little harder.** Past 10 the speed no longer stays
  flat: it climbs slowly with the score towards 14 (Classic's speed at about
  900 points; Classic goes on to 26): 10.8 at 600 points, 12.0 at 1500, 13.0
  at 4000. Each year is a little quicker than the last, and a long run never
  becomes unplayable. Arcade's golden replays were re-recorded again for it
  (same three cases, same reason).
- **Arcade: spare lives, and coins worth a high jump** (`mods/relaxed.js`).
  Every 3 gold coins make a heart, at most 2 held; the first heart of a run
  takes one coin, and one coin always comes early (from the 6th obstacle). A hit uses the shield
  first, then a heart: the obstacle is knocked away, the speed drops to half
  and climbs back, and for 1.5 s nothing can hit the unicorn. Coins now float
  near the top of a full jump (a hop or an early drop misses them). This changes Arcade's rules:
  its golden replays were re-recorded once more (the same three cases), and
  Arcade replay codes from before do not verify. Classic and the other rules
  are untouched.
- **Arcade: every run starts with a heart** (`mods/relaxed.js`, 15 December
  2026). A first run used to end at the first mistimed hat stack, which is not
  the forgiving unicorn Arcade promises: now the first hit of a run is taken
  by a heart (the meter still starts two-thirds full, so the early coin makes
  a second). This changes Arcade's rules: its golden replays were re-recorded
  (`tests/golden/regen.js --mod relaxed`), and Arcade replay codes from before,
  the preview leaderboard's Arcade scores among them, do not verify. Classic
  and the other rules are untouched.
- **Arcade boss: the Hat Tyrant** (`mods/relaxed.js`). Once a run, at 1050
  points (a new year's banner in Through the years), a giant angry top hat
  flies into the top right corner. The usual obstacles run out, and for about
  15 seconds it throws its own hat stacks and pennants: three waves of three
  (Hat hail, Pennant sweep, Tower toss) in an order the seed picks, then the
  big finish. Every throw is held up first for half a second, ghostly, where
  and how high it will fly, with an up chevron (jump) or a down one (stay
  low), and its hat band fills as the throws go by. Each gap leaves room for
  a whole held jump and a moment to react; touch courses get a stack instead
  of a low pennant. The throws are ordinary obstacles, so the shield, hearts,
  slow motion and the double jump work on them. Get past the last throw and
  it tumbles away dropping 3 coins for the heart meter and a shield; a new
  hat, the Hat Tyrant Toppler (`play/js/hats.js`), is for beating it, and the
  referee's hat pass (`tools/hats-proof.js`) proves it. This changes Arcade's
  rules: runs past 1050 points play out differently, so Arcade codes from
  before that reach the boss do not verify. `tests/golden/regen.js --mod
  relaxed` was run once: the three existing cases end before 1050 and came
  out the same; two new 100-second cases (keys and touch) fight and beat the
  boss. The bot (full jumps) beats it on every seed tried, without a hit.
  Classic and the other rule sets are untouched.
- **Arcade: gears, and laps that get harder** (`mods/relaxed.js`, 15
  December 2026). Playtesting found Arcade flat once the boss was beaten and
  the years started over. Two changes:
  - *Gears.* <kbd>→</kbd> shifts up, <kbd>←</kbd> down, between slow, normal
    and fast; on a phone, » and « at the ends of the touch pad. Fast runs at
    1.25× the speed and counts 1.5× the points; slow at 0.8× and 0.5×. A
    shift eases in over half a second, obstacles placed in slow gear get the
    room of the full speed, and a plate in the top left shows the gear. The
    shifts are new replay inputs, `F` and `S` (`play/js/sim.js`, and the
    leaderboard's code patterns in `tools/leaderboard.js` and
    `tools/leaderboard-apply.js`). The engine has no gears itself: in Classic,
    Daily and every other rule set the keys do nothing and log nothing.
  - *Laps.* Every 2100 points (once round the 14 years of Through the years)
    the speed cap goes up by 1, and the Hat Tyrant comes back (3150, 5250,
    ...), holding each throw up 0.1 s less each time (never under 0.3 s) with
    gaps 8 % tighter (never under 90 % of a fair gap, and always a whole
    held jump after anything jumped).

  Old Arcade codes: a run with no shifts that ended before 2100 points plays
  out exactly as before, so those codes still verify; one that went past 2100
  does not. `tests/golden/regen.js --mod relaxed` was run: no existing case
  changed, and two new ones shift gears (one in fast gear past a lap and the
  returning boss). Classic and the other rule sets are untouched.
- **Daily quests in Arcade** (`play/js/quests.js`): three a day, the same for
  everybody, shown under the game and on the result card; all three done is
  the day's star, and stars on consecutive days a streak. Page only: no
  score or replay change.
- **Flair: small delights in Arcade** (`mods/flair.js`, cosmetic, on by
  default, off in Classic, can be switched off in the mod list). Clearing a
  stack or a pennant by 4 px or less (on the boxes that count) is a close
  one: sparkles, a "Close one! ×3" pop and a style meter in the bottom right
  corner, and the run's best combo on the game-over card (display only, not
  the score). A daily-quest streak of 3, 7 and 30 days makes the unicorn's
  mane glow, a little more each time. Once a UTC day one pennant (the 1st, 2nd
  or 3rd, picked by the date) is a rainbow: get under it and the rest of the
  run has a strange sky and dreamy sounds; it is in the secrets list. Holding
  Duck for 10 seconds on the start or game-over screen (on a touch screen,
  pressing the game after a crash) makes the next run a walking top hat's.
  Replays and scores are unchanged (no golden re-record).
- **Today's twist** (`play/js/hatdash.js`): the four twists (Crescendo,
  Chaos, Moon unicorn, Nine lives) are now played on top of Arcade, each with
  a board of its own (`chaos+relaxed` and so on), under *More choices*. One is
  picked each UTC day from the date, the same for everybody and never the same
  two days running, and named under the quests with a Play it link and the
  time until midnight UTC. Page only: no rules, score or replay change;
  `?mods=chaos` on its own still works, on its old board.
- **Arcade is the default; Classic is the 2020 game exactly.** The choices
  are now *Rules* (Arcade, Classic, Hard hat; more under the one *More
  choices* button), *Course* (Random, Daily, Continue: Daily is a course and
  goes with any rules), *View* and *Extras*. Arcade is the Relaxed rules below
  (the id stays `relaxed`, so codes, boards and `?mods=relaxed` links are
  unchanged) with every extra on. Classic (`?classic`, remembered) loads
  nothing extra and plays on the classic board, where every older score
  already is. Bests, stats and daily tries are kept per set of rules; result
  cards, share texts and links always say which rules a score was made under.
  The 1000 and 2000 point hats need non-Arcade rules. A *Settings* link under
  the game (and a button in the full-screen bar) shows the Workshop's
  sliders, First person's settings or the years' start year and tour.
- **Relaxed difficulty, the fun one** (`mods/relaxed.js`, ranked, a board of
  its own): the speed levels off at 10 instead of climbing to 26, with
  slightly roomier gaps, so an ordinary player can reach 2022 (about 1650
  points, two minutes), and the unicorn is forgiving: only its body counts in
  a crash (the tail, the hat and the horn pass through), 2 px smaller all
  round. The one easy mode, not several. Normal is unchanged. Relaxed scores
  say so on the result card and in share texts.
- **Continue (practice)** (`mods/practice.js`, a sandbox): carry on from the
  start of the year your last Normal or Relaxed run ended in, at the speed it
  had there, from the result card or the Mode row. Marked "PRACTICE: does not
  count" on the game and the card; never on a leaderboard, never a high score,
  personal best or hat; its replay code is refused by the referee and not
  offered.
- **Watch the bot is a demo:** a line under the game says what it is for;
  Space or a tap takes over with a normal run in the same mode and difficulty
  (which counts); after every Winter Bash year has been shown, or about 90 s,
  whichever is later, it stops at a year boundary with "That is the whole trip.
  Your turn." and Play / Keep watching. The bot's moves are unchanged.
- **The bot's runs never count for you:** no high score, personal best, "Your
  games" entry, daily ghost, hats or start years. `HatDash.botRunning` is set
  while the autopilot plays, and `HatDash.runCounts()` is the one rule for
  "does this run count for the player".
- **Mods:** twenty, one file each, with an acceptance check in CI.
- **Treats:** not everything on the course wants to hurt you. A default
  cosmetic mod (`mods/treats.js`) with a tally of its own next to the score and
  on the result card, a local best and total, and six new hats. Never part of
  the score or the replay code; placed from the run's seed, so the same course
  has the same treats for everybody. Details in docs/SPOILERS.md.
- **The stairway:** now and then a few steps of light lead up from the course.
  A default, hidden cosmetic mod (`mods/stairway.js`): climb them and the
  unicorn flies for a few seconds, catching sky stars, while the run waits
  (stopped, like a secret door, so replays and scores are untouched); rarely
  a door waits at the top. Placed from the run's seed and only where the run
  carries on safely; skip it by running underneath. A secret hat for every
  star in one flight. Details in docs/SPOILERS.md.
- **Special things look special, and never like obstacles.** Secret doors are
  now drawn see-through, and every special thing on the course (doors,
  stairways) carries the same small glint at its corner, which a returning
  player learns to look for (`HatDash.specialTell`, mods/README.md).
- **Hat Defense, a secret door in Arcade only** (`mods/hat-defense.js`): the
  runner turns into a small tower defense game. Stacks of hats march toward
  the unicorn's stable; tap a pad to build a top hat (quick stars), a beanie
  (snowballs that slow) or a santa hat (gift bombs that hit a crowd), tap a
  tower to upgrade it, and the speed button starts the next wave early or
  plays at 2x or 3x. Five waves, the last with a boss stack, about two
  minutes. Win for bonus stars and a secret hat, like the other doors. It
  plugs into `mods/secret-doors.js` with `HatDash.secretDoors.addGame()`, and
  only Arcade runs bring it. Cosmetic only: the run waits, stopped, so
  replays and scores are untouched.
- **Coming back out of a secret door no longer ends the run.** A door used to
  stand right against a hat stack, so after the 3-2-1 the unicorn was about
  10 px from it (a wide stack beat even the bot). Doors now stand in a clear
  stretch, at least 0.4 s of running before the next stack from the latest
  moment you can go in, and open only while nothing is that close ahead (on
  a phone, ENTER waits until the stack before the door is jumped). Past
  score ~1,500 the stretches are too short and doors stop coming. Watch the
  bot no longer wanders into doors.
- **New players find a secret early.** Until a device has climbed the stairway
  once, every run brings one at the first wide gap from score 80, announced
  ("Steps ahead: jump on!", a glow and an arrow), and back again later in the
  run if missed. Steps are longer and further apart (widest the first time;
  Hard hat keeps the old ones), and any jump that reaches them takes you onto
  them, going up, coming down or passing over (it used to need a landing
  timed within about a tenth of a second); then one press per step, with no
  hurry. A miss says so. A first find says what it was and points at the next
  secret; "Secrets found n of N" under the game lists them, with a hint
  for each one still hidden and "Play again" for found mini-games; the
  game-over card names any secret you ran past. Cosmetic only: courses, scores
  and replays are unchanged.
- **Through the years, the default look:** every Winter Bash from 2011 to 2022,
  a new year every 150 points: the scenery, the obstacle hats (each year's
  colours and style) and the unicorn (each year's mane colours and one of that
  year's hats) change, announced by a year banner. Each year is checked against
  its screenshots on Stack Overflow's contests site. Unlockable start years and a
  tour. A *Look* switch under the game (and the Classic mode) gives the plain
  2020 look, live and remembered; First person and the Cheat museum keep the
  2020 look. Drawing only: a run scores, verifies and ranks the same in either
  look. Snow and stars stand still, and years cut instead of fading, under
  `prefers-reduced-motion`.
- **Readable in every year.** The unicorn, the stacks and the pennants share
  one outline in the year's ink (dark in a light year, white in a night one)
  and stay solid and saturated; scenery is drawn through a toning context that
  keeps it hazier, calmer and on the far side of the ink, and the lane is a
  plain band of its own, with the scrolling scenery small and on the horizon.
  2011, a night year now, puts the Hat Rack far back; no year fades or
  outlines its hats into the background any more; the game-over plate, the
  year banner and treat bubbles read on every sky. The bot and the tour no
  longer unlock start years. Era authors: the rules are in mods/README.md,
  and `HatDash.timeMachine.audit()` checks them. A `repaint` hook redraws a
  standing picture when the game changes size. In the air the unicorn now
  leaps (rising, top and falling poses, drawn only; the plain 2020 look keeps
  the original frame), its tail streaming out behind, and a crash is a freeze
  frame: the unicorn keeps the pose it hit in, on the game-over screen and the
  share card. Classic (the Look off) draws the 2020 game exactly as it was.
- **The bot league, The Lazy League:** bot runs (any category with
  `autopilot`) place only on the daily course and only if they last the full
  ten minutes, and rank by fewest inputs (jumps and ducks, counted from the
  verified replay), ties to the earlier submission; in all three leaderboards.
  Write your own bot with `botPlay(..., decide)` in `tools/verify.js`;
  `node tools/verify.js --lazy` prints the autopilot's baseline for a day.
- **First person:** the same game drawn from the saddle.
- **The cheat museum:** the exploits of December 2020, re-enacted, with the
  2020 anti-cheat (and the Rick Roll) intact.
- **Wardrobe fixes from play-testing:** a new picture moves the hats with the head
  instead of piling them on one spot; "Surprise me" has an "Undo surprise" button
  and Ctrl/Cmd+Z; layer chips have full accessible names; the "Play to earn it"
  links line up at the bottom of their cards; the Santa hat's brim reads as fur,
  not a checkerboard.
- **Wardrobe, more from play-testing:** the unicorn is redrawn smooth; "Fit in
  frame" fills the empty edges to match the picture (its own colour, or its
  outer edge carried on softly outwards, never the face) and fades the photo
  into them; hats worn before you bring a new picture move onto its head at a
  sensible size, never bigger than a hat put on fresh; search across every
  year, and a tooltip on each hat; any Stack Exchange site from a type-to-narrow
  list, and profile links by handle; a `#wear=<hat>` link that arrives wearing
  that hat; Christmas hats are no longer the default or a surprise.
- **The Wardrobe:** 79 Winter Bash style hats for your profile picture, drawn
  in code, in three styles (Arcade, Pixel, Smooth) and downloadable as SVG. 18 are "Earned in the game": locked silhouettes with a
  spoiler-free hint and a link to play, unlocked from the game's own storage on
  this device (with a "New" marker). Defender of the Unicorn is among them: the
  Konami code now only opens the way, and a clean run of 100 or more afterwards
  earns it. Six new game hats (Through the years 2022 and the full loop, Chaos,
  touch screen, a secret door, all four mini-games) and six existing ones
  (daily x3, ghost race, thrifty hopper, 2000, cheat codes, 404) have a Wardrobe
  hat. **Fit in frame**, a "keep it all or cut at the frame" export choice with
  the saved area outlined on the stage, and **Surprise me**.
- **Sharing:** after a run, a share card (1200×630 for posts, 1080×1920 for
  stories) drawn in the browser from a moment of the run the player picks
  (passing a personal best, a close call, a new Winter Bash year, a secret door,
  a milestone, the crash), with the score, mode, year, new hats, personal-best
  and ghost-race ribbons and a short replay reference. Hat cards, a trophy case
  card and a README badge. The phone's share sheet with the picture itself,
  save, copy image, and plain share links (WhatsApp, Telegram, LinkedIn,
  Facebook, X, Bluesky, Reddit, email) that carry the challenge link, so a
  click races the sharer's ghost. Daily runs are numbered (daily #N) for
  comparing. Cheated, museum and sandbox runs can be shared, stamped as such.
  Capture only reads the game: replays are unaffected.
- **Ghost races** (`play/js/race.js`): while racing a ghost (a challenge link,
  or your best on today's daily course) the gap shows beside the score,
  "Sam: +42 ahead" or "−17 behind", and passing them flashes "You passed
  Sam!" on the game. The race ends with "You beat Sam's run by 12!" or "So
  close: 3 points short", and Race again / Send it back. A challenge link can
  carry a name the player types under the result card (`&from=`, letters and
  digits, at most 20); nothing else goes in it. The ghost worker now also
  returns the ghost's score at every tick (`points`). Cosmetic only: replay
  codes, scores and the referee are unchanged.
- **Game size, shortcuts, tooltips** (`play/js/ui.js`): a Size control under
  the game, Normal, Large (fills the page width, whole-pixel scaling where it
  fits, remembered) and Full screen (the game box, so mod overlays, secret
  doors, toasts and a compact game-over with Run again / Copy / Challenge /
  Share stay visible; falls back to Large where there is no Fullscreen API,
  such as iPhone Safari). Large is the default where there is room for it.
  Large and Full screen are drawn at the screen's resolution (the canvas's
  backing store follows the size it is shown at; sprites stay clean pixel art,
  scenery and text are sharp), while the world stays 600×150: the same seed
  and keys give the same replay code at every size. Keyboard shortcuts (R, P or
  Esc, M, T, F, C, G, S, D, H, ?) with a list (`?`), designed around the typed
  cheat codes, and never game inputs. One tooltip system for the play page
  (hover and keyboard focus, `aria-describedby`, Esc), with "What do these
  do?" lists on touch screens. A one-time popout after the run that earns the
  first hat explains what hats are for (the Hats panel, the Wardrobe, sharing);
  earned hats in the panel say when they unlock a Wardrobe hat and can be
  shared. The page has a real `<h1>`, and the Hats grid is a list on phones.
- **Launch playtest fixes:** runs with a cheat code or a museum exhibit no
  longer unlock start years; a run in the default look is called "Through the
  years" on its share card, not "Classic"; at most three toasts at a time, and
  they no longer block clicks on the result card under them; the Workshop's
  sliders come before the always-on mods' panels; the empty leaderboard no
  longer says "It could be you" while it takes no scores; a Wardrobe link keeps
  its Fit in frame; the Wardrobe says 2011, like its hat tabs. After a crash on
  a phone the result card is right under the game and scrolled into view
  (the game stays on screen); the first-hat popout sits under the card instead
  of over it, and names every hat the run earned; the Hats count no longer
  flashes "0 of 33" while the mods' hats load; a typed cheat gets a kind word
  from the referee, not "Is Game Suspect"; the cheat museum is marked in the
  site menu; the exhibit reported by the user called nobody says so.
- **The story:** a sourced history, as a document and a page.
- **Security:** a red-team review, a strict Content-Security-Policy on every
  page, code owners for everything that runs on the site or in CI.
