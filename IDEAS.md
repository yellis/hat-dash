# Ideas

Things nobody has built yet, for anyone who wants to pick one up. **Sketched**
means there is a design and a place for it; **idea** means nobody has tried.
Say which one you are taking in [Discussions](https://github.com/yellis/hat-dash/discussions)
(the Ideas category) so two people do not build the same thing, and see
[CONTRIBUTING.md](CONTRIBUTING.md) for how a change gets in. What is already
built is in the [README](README.md) and the [changelog](CHANGELOG.md).

## Sketched (small, well-defined, good first contributions)

- **Replay viewer.** Paste a replay code, watch the run. The ghost worker
  already produces a trace; this is a page that draws the full scene instead of
  a ghost. Would make every leaderboard entry watchable, with "watch" links
  next to "race".
- **Hats in the game.** The unicorn wears a hat in the sprite. Let earned hats
  (or Wardrobe hats) change which one, with a `draw` hook that paints over the
  hat pixels. First person already lets you choose; Through the years already
  dresses the unicorn in a hat of each year.
- **More sprites.** The sheet is one PNG and a table of coordinates
  (`Runner.spriteDefinition`). A skin is a mod that swaps `Runner.imageSprite`.
  Obvious skins: the original Chrome dinosaur, for the full circle; Summer Bash.
- **Speedrun categories** from the stopwatch mod: time to 1,000 points, fewest
  jumps to 1,000. A category is a mod id, so this is mostly referee and board
  work.
- **Museum of bugs.** The 2020 bug reports (scoring oddities, Safari scrolling,
  speed creep) as exhibits, each with a button that reproduces the bug on the
  original and shows the fix.
- **Weekly tournament** using the daily machinery with a 7-day seed.
- **TAS tools.** Frame advance, rewind, input editing on top of replay codes.
- **Solver.** The best possible run on a given seed. Is there a seed where a
  perfect run is impossible?
- **Lazy secret doors.** `mods/secret-doors.js` (about 100 KB) is loaded on
  every visit; the mini-games could load when the first door is entered.

## Ideas

- **Sharing, the leftovers.** An animated moment (the last two seconds as a
  WebM/MP4 via `MediaRecorder` on `canvas.captureStream()`, or a GIF): left out
  because it means drawing or encoding every frame of every run, the formats
  differ per browser (Safari records MP4, Chrome WebM, and Instagram and
  WhatsApp accept different ones through the share sheet), and it could not be
  tested on real phones here. A per-player share page with the card as its
  `og:image`, so LinkedIn and Facebook previews show the run, needs a server
  (or a static page per run) and the absolute `og:image` domain. Mastodon has
  no single share URL (each server has its own): a "which server?" prompt could
  open `https://<server>/share?text=`. A wordle-style emoji line for the daily
  (one square per 100 points, say). A weekly "best moment" gallery from shared
  replay codes, once there is a replay viewer.

- **Flying for real (a gameplay stairway).** Today the stairway's flight happens
  while the run is stopped, so it changes nothing. A version where the unicorn
  flies over the real course while the score keeps counting would be a
  `gameplay: true` mod with a category of its own: it would need a solid step
  to land on and climb (a change to `Trex.updateJump`: a ground that is not
  y 140), a flight that ignores gravity for N ticks, no crash with stacks while
  flying (the `crash` hook), placement from `game.rng()`-free hashing as now,
  and the bot (`mods/autopilot.js`) taught to climb, so that `tools/verify.js
  --selftest` can play it. A proposal only.
- **More doors.** The secret doors are a list of mini-games; adding one is a
  new entry in that list, and could take contributed mini-games the way the
  game takes mods.
- **Community-made eras** for Through the years: an era is data plus a drawing
  function. A Summer Bash era would be a pull request.
- **Head to head.** Two players, same seed, a WebRTC data channel carrying
  inputs (a few bytes per jump); each side simulates the other. In first
  person, the other unicorn is a ghost ahead on the road.
- **Audience mode.** One screen, everyone's phone is a jump button, majority
  vote per tick. Chaos, suitable for the end of a talk.
- **Stack Exchange login as identity** (OAuth via the SE API) so the board shows
  the names it did in 2020.
- **"2020 mode".** The 2020 timing (variable timestep, physics rolled once per
  page load) for people who want to check their old muscle memory.
- **More accessibility.** A high-contrast sprite, and audio cues for approaching
  obstacles so it can be played by ear.
- **Level editor.** `Horizon` could read a list instead of a seed: hand-made
  courses as shareable links.
- **Training mode.** Start at any speed, show hitboxes and the jump arc.
- **The quiz.** The other way to earn Defender of the Unicorn in 2020 was a
  ten-question quiz with a penalty box. It could come back as a page; the
  questions would want to be new.
- **Community-drawn hats** for the Wardrobe, in the Winter Bash tradition of user
  hat proposals.
