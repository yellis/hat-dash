# Hat Dash 🦄🎩

A fan tribute to Stack Exchange's **Winter Bash**, built around the unicorn
runner from Winter Bash 2020, open sourced.
A unicorn in a hat jumps stacks of hats and ducks under flying pennants; you
see how far it gets. This repository keeps the 2020 game playable, adds a few
things around it, and tells the story of what happened when a community of
programmers was given a leaderboard.

![The play page: a pixel-art unicorn in a top hat jumping over stacks of hats](docs/img/play.jpg)

For three weeks in December 2020, people across the Stack Exchange network
could unlock this game. Within hours it had a score of 999,000 achieved in
twenty seconds, then a Meta thread titled *Do you see a way to cheat at Hat
Dash?*, a White Hat Hall of Fame, a secret hat made in a morning, and a Rick
Roll for anyone the anti-cheat caught. Winter Bash was retired in 2023.
[**The story of Hat Dash**](docs/HISTORY.md) has the details, with sources.

## Play

| | |
|---|---|
| **[Play](play/)** | The 2026 edition: the same game, plus a daily course, ghost races, modes, hats and mods |
| **[The Wardrobe](wardrobe/)** | Put Winter Bash style hats on your profile picture (edited in your browser, never uploaded) |
| **[Cheat museum](museum/)** | Re-enact the exploits of December 2020 and get caught |
| **[The story](history/)** | What happened, as a page |
| **[The 2020 original](original/Game.html)** | The files as they shipped, server calls removed |

### Controls

| Key | What it does |
|---|---|
| <kbd>Space</kbd> / <kbd>↑</kbd> (or a click or tap) | Jump; starts the game and carries on after a pause |
| <kbd>↓</kbd> | Duck under a low pennant; mid-jump, come down faster |
| <kbd>Enter</kbd> / <kbd>R</kbd> | Run again after a crash |
| <kbd>P</kbd> / <kbd>Esc</kbd> | Pause (Space or P carries on) |
| <kbd>M</kbd> | Sound on or off |
| <kbd>T</kbd> | Large: the game fills the page width (crisp, whole-pixel scaling) |
| <kbd>F</kbd> | Full screen, or back (Esc also leaves) |
| <kbd>C</kbd> / <kbd>G</kbd> / <kbd>S</kbd> | After a run: copy the replay code / copy a challenge link / share a picture card |
| <kbd>D</kbd> / <kbd>H</kbd> | Go to the daily course / your hats (not during a run) |
| <kbd>V</kbd> | First person: saddle view or side view |
| <kbd>?</kbd> | The list of shortcuts |

Cheat codes are typed letters too, so a letter that is part of a code being
typed is never a shortcut, and letters that can begin a code (F, G, H, M, P,
R) wait 0.6 s to see whether one follows. No shortcut works in a text box,
in a dialog or with Ctrl, Alt or Cmd held, and none is a game input: they are
never in a replay. Large and Full screen only scale the canvas with CSS; the
world stays 600×150 and a run plays and verifies exactly the same at any size.
On a phone there is a big jump pad under the game; swipe down on it to drop.
Hover (or keyboard focus) on a button explains it; on a touch screen, the
"ⓘ What do these do?" links do.

## What's in here

**The choices under the game** come in labelled rows, each answering one
question, and one *More choices* button for the rest. Each choice is only a
link to a course rule and a set of mods, so every combination is shareable,
and one that cannot go with the current choice is greyed and says why.

| Row | Choice | |
|---|---|---|
| Rules | Arcade | **The default, and the fun one.** The speed climbs as in Classic to 10, then only slowly, towards 14 (Classic goes on to 26): 12 at 1500 points, 13 at 4000. An ordinary player can see every year (2022 is about two minutes in), and a long run still gets harder. A forgiving unicorn: only its body counts in a crash. Gold coins high over some stacks (at the top of a high jump: a hop misses them) give a shield, slow motion or a double jump, and every 3 coins make a spare life, a heart (hold 2; the first of a run takes one coin, and one comes early): a hit uses the shield first, then a heart, and the run goes on. Three daily quests earn a star. Through the years, treats, secret doors and the stairway are on. A board of its own (`relaxed` in codes and on the boards: `?mods=relaxed` links still work) |
| | Classic | **The 2020 game exactly** (`?classic`): no treats, doors, stairway or other extras and the plain 2020 look, unless you switch one on. Its own board, the one every score from before Arcade is on. Picking it is remembered on the device |
| | Hard hat | Fast from the start |
| | Twists on Arcade (under *More choices*) | Crescendo, Chaos, Moon unicorn, Nine lives, each played on top of Arcade with a board of its own (`?mods=chaos,relaxed`). One of them is **today's twist**, picked from the UTC date so it is the same for everybody and never the same two days running; the page names it, with a Play it link and the time until midnight UTC. Every twist can be played any day. The older single-mod links (`?mods=chaos`) still work, on their own boards |
| | Sandbox | The Workshop: sliders for everything, so unranked |
| Course | Random | A fresh course every run (the default) |
| | Daily | One course per UTC day, the same for everybody, with a ghost of your best try today. A course, not rules: it goes with any rules, and each set of rules has its own daily board |
| | Continue | **Practice.** Carry on from the start of the Winter Bash year your last run ended in, at the speed it had there. It never counts: no leaderboard, no high score, no personal best, no hats, and its replay code is refused by the referee |
| View | Look | **Through the years** (the default with Arcade rules; Classic starts on the 2020 look): the scenery, the obstacle hats and the unicorn's outfit of every Winter Bash, 2011 to 2022, a new year every 150 points, each announced with a year banner. Years you reach can be picked as a start year next time, and a tour shows them all. Or the plain **2020 original** look (remembered on the device). Only drawing: scores and replay codes are the same either way. ([sources](docs/WINTER-BASH-YEARS.md)) |
| | First person | The same game drawn from the saddle. A pure renderer: scores count as usual |
| | Size | Normal, Large, Full screen |
| Extras | Watch the bot | A demo: the autopilot plays (any mode and difficulty) through every Winter Bash year, then hands over; Space or a tap takes over at any time. Its runs never count for you; on the Daily course they enter the bot league (*The Lazy League*), where a bot must last ten minutes and the fewest inputs wins. Write a lazier bot to beat it ([how](docs/LEADERBOARD.md#the-bot-league-the-lazy-league)) |
| | Cheat museum | The exploits of December 2020, behind glass |
| | Party, More fun | Cosmetic mods one press away: Rainbow, Confetti and Commentary together; Stopwatch, Reputation, Hitboxes. Scores count as usual |
| | Sound, Keyboard shortcuts | |

How fast it gets (Classic measured with the simulator over 40 courses, Arcade
worked out with the engine's arithmetic and average physics, before slow
motion; the year is the one reached when starting from 2011):

| Points | Year | Classic: speed, time in | Arcade: speed, time in |
|---|---|---|---|
| 150 | 2012 | 8.0, 14 s | 8.0, 14 s |
| 300 | 2013 | 9.6, 25 s | 9.5, 26 s |
| 600 | 2015 | 12.1, 44 s | 10.8, 45 s |
| 900 | 2017 | 14.1, 59 s | 11.3, 63 s |
| 1500 | 2021 | 17.5, 85 s | 12.0, 1.6 min |
| 1650 | 2022 | 18.3, 90 s | 12.1, 1.8 min |
| 2500 | (round again) | 21.8, 2.0 min | 12.6, 2.5 min |
| 4000 | | 26 (the cap), 2.7 min | 13.0, 3.8 min |

![First person: the unicorn's ears and horn in front of a snowy road lined with hat stacks](docs/img/first-person.jpg)

![Through the years: the 2014 night village scenery behind the run](docs/img/through-the-years.jpg)

**Ghost races.** After a run, *Challenge a friend* copies a link. Whoever opens
it runs the same course against your translucent unicorn.

**Sharing.** After a run, *Share* makes a picture of it: a 1200×630 card for
posts or a 1080×1920 one for stories, with the score, the mode, the Winter Bash
year reached, new hats, a personal-best ribbon and the moment you pick from the
run (a close call, passing your best, a new year, a secret door, the crash). On
a phone, *Share image…* sends the picture itself to Instagram, WhatsApp and the
rest; elsewhere there are *Save image*, *Copy image* and plain share links for
WhatsApp, Telegram, LinkedIn, Facebook, X, Bluesky, Reddit and email. The link
is the run's challenge link when it fits, so whoever opens it races your ghost.
Hats and the whole trophy case have cards too (*Share your trophy case*, in the
Hats panel), and there is a README badge. It is all drawn in the browser: no
uploads and no network SDKs; the picture and the link go only where you send
them. (The site has Google Analytics, off until a visitor allows it; it counts
which share button was pressed, never what was shared: [privacy/](privacy/).) A run with a cheat code or sandbox
sliders can be shared, stamped as such. How it works:
[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md#sharing).

**Hats.** 44 of them, earned by playing, some for things nobody tells you
about. Mods can add more.

**The Wardrobe.** Bring a Stack Exchange or Gravatar picture, a photo, or the
unicorn, and dress it in hats from every Winter Bash year, overhang and all.
There are 79, drawn in code: pick Arcade (chunky pixels), Pixel or Smooth, and save PNG or SVG (hats as vector shapes; a photo stays raster inside). 18 of
them are earned in the game and show as locked silhouettes until then, tracked
on your device only: Defender of the Unicorn (find the game's back door, then
play a clean run), and others for reaching 2022 in Through the years, winning a
ghost race, the daily course on three days, a high score with few jumps, and a
few secrets. A **Surprise me** button picks one you own, and **Fit in frame**
shrinks the picture and its hats together so a tall hat is never cut off in the
saved PNG (or save with a bigger margin instead).

![The Wardrobe: the unicorn wearing a Santa hat, with the picture and hat pickers beside it](docs/img/wardrobe.jpg)

**Cheat codes.** There are fifteen. Type one anywhere on the play page; the
oldest code in the book opens a console. Cheated runs never count. The list is
in [CHEATS.md](CHEATS.md), under a spoiler.

**And a few things nobody mentions.** Look closely, and try ducking. And not
everything on the course wants to hurt you.

## The one interesting idea

In 2020 the browser told the server its score, and the server had to guess
whether to believe it. Here a run is deterministic, so the game never reports
a score. It hands over a **replay code** (the course's seed and every key
press), and anyone can play it back:

    $ node tools/verify.js "HD1:imuw3v:508:86:0::259J65J63J58J35J"
    {
      "ok": true,
      "score": 86,
      "ticks": 508,
      "jumps": 4,
      ...
    }

Change one digit and the referee says no. That is what makes a leaderboard
possible without trusting anybody: every board below replays every run before
it counts. How it fits together: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## The leaderboard: three ways to run it

[hat-dash.com](https://hat-dash.com/) runs the hosted one. The other two are
here for anyone running their own copy.

| | Hosted (hat-dash.com) | GitHub issues | Room server |
|---|---|---|---|
| What it is | A small server hands out signed courses and referees runs; the board is published as a static file | Submit opens a pre-filled issue; an Action referees it every 10 minutes and commits `scores.json` | `node tools/server.js`: one process serves the game and a JSON-file board |
| Cost | One small fixed-price server (about $7 a month at the time of writing) | $0 for a public repository | Whatever laptop you run it on |
| Identity | A typed name | GitHub login | A typed name |
| Answer in | About a second | 10 to 20 minutes | About a second |
| Use it for | A public board that should not need a GitHub account, and closes offline brute force and replay theft | A public board with no server at all | A talk, an office, a party |
| Read | [Hosted mode](docs/LEADERBOARD.md#hosted-mode), [deploy/README.md](deploy/README.md) | [docs/LEADERBOARD.md](docs/LEADERBOARD.md) | [Option B](docs/LEADERBOARD.md#option-b-toolsserverjs) |

## Running it locally

There is no build step and there are no dependencies. Any static file server
will do:

    python -m http.server 8777
    # http://localhost:8777/

With a leaderboard for the room:

    node tools/server.js 8787
    # http://localhost:8787/play/?api=/api

## Tests

    node tools/verify.js --selftest   # bots play the engine and every ranked mod; every replay must verify, forgeries must not (~2 min)
    node tools/check-mods.js          # the mod acceptance check that CI runs on every pull request (~1 min)
    node deploy/preview/worker.test.mjs   # the private preview's password gate (instant)

All three run on every push and pull request (`.github/workflows/test.yml`). Node
22 is what CI uses.

## Where things are

    index.html        the landing page
    play/             the playable edition
      index.html        the page (the game, modes row, result card, panels)
      js/engine.js      the 2020 engine: fixed timestep, seeded, hookable
      js/sim.js         replay codes and the headless simulation
      js/hatdash.js     the page: modes, daily course, ghosts, stats, result card, leaderboard
      js/hats.js        the hats (mods can add more)
      js/cheats.js      cheat codes and the cheat console
      js/ui.js          game size (Large, Full screen), keyboard shortcuts, tooltips, the hats popout
      js/mods.js        the mod registry and its rules
      js/hosted.js      hosted-mode client (inert unless js/config.js switches it on)
      js/config.js      site configuration (hosted mode, issue submissions)
      js/ghost-worker.js  re-runs a replay off the main thread, for ghosts and the self-check
    mods/             one file per mod; index.json lists them
    wardrobe/         The Wardrobe (hats.js: the hat drawings; official/: optional official art)
    history/          the story, as a page
    museum/           a link to the cheat museum mode
    credits/          credits and licences, in plain words
    original/         the Winter Bash 2020 client as recovered (server calls removed; © Stack Exchange, Inc.)
    tools/
      verify.js         the referee
      check-mods.js     the mod acceptance check
      leaderboard.js    what the GitHub Action runs (leaderboard-apply.js commits the result)
      server.js         the room server
      hosted/           the hosted leaderboard server; server-admin.js moderates it
    deploy/           setup kit for hosted mode; preview/: the password-protected preview (a Cloudflare Worker)
    wrangler.jsonc    the production site on Cloudflare (static files only); _headers, .assetsignore go with it
    leaderboard/      scores.json, written only by the referee
    docs/             ARCHITECTURE, LEADERBOARD, HISTORY, WINTER-BASH-YEARS, SECURITY-REVIEW, RUNBOOK, GO-LIVE, SPOILERS
    .github/          workflows, CODEOWNERS, pull request template

## Contributing

- **Write a mod.** One file, checked by machine, then read by a person:
  [CONTRIBUTING.md](CONTRIBUTING.md) and [mods/README.md](mods/README.md).
- **Change the engine** without breaking every replay on the board:
  [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md#changing-the-engine-without-breaking-replays).
- **Break it.** [CHEATING.md](CHEATING.md). There is a hall of fame.
- **Pick something up.** [IDEAS.md](IDEAS.md): things nobody has built yet.
- **Were you there?** Corrections and additions to the story are very welcome.

What changed from the 2020 game is in [CHANGELOG.md](CHANGELOG.md).

## Community

Questions, ideas, mods and show-and-tell live in
[GitHub Discussions](https://github.com/yellis/hat-dash/discussions).
Be kind: [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md).
A working exploit goes in a private report instead: [SECURITY.md](SECURITY.md).

## Security and cheating

Cheating is welcome as long as you tell us how: [CHEATING.md](CHEATING.md).
Security problems in the leaderboard workflow or the servers go in a private
advisory, not an issue. What was tested before launch, what was fixed and what
is still true: [docs/SECURITY-REVIEW.md](docs/SECURITY-REVIEW.md). Every page
carries a strict Content-Security-Policy: scripts and styles only from the site
itself.

## Accessibility and browsers

- The game is playable with **one switch**: a single key, click or tap does
  everything (ducking helps but is never required on a touch course).
- Everything on the pages works from the keyboard, with a visible focus ring;
  results are announced to screen readers; animations honour
  `prefers-reduced-motion` where they are decoration.
- Known gaps: the game itself is a canvas and cannot be followed with a screen
  reader; there is no high-contrast sprite yet ([IDEAS.md](IDEAS.md)).
- Browsers: current Chrome, Edge, Firefox and Safari, on desktop and phones.
  The sounds are Ogg Vorbis, as in 2020; a browser that cannot decode Vorbis
  (older Safari) plays silently.
- The site is served by Cloudflare (static files only; see
  [docs/GO-LIVE.md](docs/GO-LIVE.md)), and every file is revalidated on each
  visit, so a fresh deploy reaches everybody at once and there is no
  cache-busting step. Any static host works too: `_headers`, `.assetsignore`
  and `wrangler.jsonc` are Cloudflare's and are ignored elsewhere.

## Credits and licence

A fan tribute to Winter Bash: **not an official Stack Exchange or Stack
Overflow product**, and Stack Exchange, Inc. has not endorsed it. The short
version is on the site's [credits page](credits/); the full terms are in
[LICENSE](LICENSE) and [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).

- **The engine** is Chrome's offline T-Rex runner (© The Chromium Authors,
  BSD 3-Clause), with its three sounds. The 2020 game took it from
  [wayou/t-rex-runner](https://github.com/wayou/t-rex-runner), @liuwayong's
  standalone extraction (also BSD 3-Clause).
- **Stack Exchange, Inc.**: the original 2020 material, meaning the unicorn, hat
  and pennant artwork (and the icons cut from it) and the 2020 changes to the
  game code, which Yaakov wrote while working at Stack Overflow. © Stack
  Exchange, Inc., published here, in this open-source project, with the
  permission Jody Bailey and Philippe Beaudette of Stack Overflow gave to present
  and open-source the 2020 game. The 2020 artwork and the 2020 code are both
  released under BSD 3-Clause with that permission.
- **Yaakov Ellis** ([GitHub](https://github.com/yellis),
  [LinkedIn](https://www.linkedin.com/in/yaakovellis/)): everything made since
  2020, meaning the code, the new artwork and the writing. © Yaakov Ellis. Code is
  BSD 3-Clause; artwork and writing are CC BY-SA 4.0.
- `original/css/stacks.1.6.5.min.css` is [Stacks](https://stackoverflow.design/)
  (© Stack Exchange, Inc., MIT).
- Meta Stack Exchange posts quoted or paraphrased in the history are
  CC BY-SA, by their authors.
- "Stack Exchange", "Stack Overflow" and "Winter Bash" are names of Stack
  Exchange, Inc., and the licences here do not cover them.
- And everyone who answered the question.
