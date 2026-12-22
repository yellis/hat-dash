# The leaderboard, and how it costs nothing

## Which one should I use?

All three use the same game and the same referee. They differ in where a
submission goes and who keeps the board.

| If you want... | Use | Cost | Players need | Details |
|---|---|---|---|---|
| A public board with no server and no bill | **Option A: GitHub issues** (the default) | $0 (public repository) | a GitHub account; 10 to 20 minutes' patience | [below](#option-a-the-default-github-is-the-backend) |
| A board for one room: a talk, an office, a party | **Option B: the room server** | the laptop you run it on | a typed name | [below](#option-b-toolsserverjs) |
| A public board without GitHub accounts, answering in a second, that rules out offline brute force and replay theft | **Hosted mode** | one small fixed-price server | a typed name | [below](#hosted-mode), [deploy/README.md](../deploy/README.md) |

Only one is live at a time: the page uses the room server if the address has
`?api=/api`, hosted mode if `play/js/config.js` sets `api`, and GitHub issues
otherwise. If the GitHub referee is switched off (`LEADERBOARD=off`), set
`issueSubmissions: false` in `play/js/config.js` too, so the game does not
offer Submit.

## The problem in 2020

Hat Dash ran in the browser and told the server how it went: a start time, a
score, a duration, and later a jump count. The server had to decide whether to
believe it. Within hours somebody had scored 999,000 in twenty seconds. The rest
of that story is in [HISTORY.md](HISTORY.md).

A client that reports its own score cannot be trusted, and no amount of
heuristics fixes that. On 17 December 2020, in the middle of the cheating
thread, [fredley](https://meta.stackexchange.com/users/150214/fredley) suggested the way out: have the client send the list of jump
times rather than a score.

## What happens now

The 2026 engine runs on a fixed 60Hz step and takes all of its randomness from a
seed. That makes a run a pure function:

    (seed, inputs)  ->  the tick the unicorn crashes on, and the score

So the game never sends a score. It produces a **replay code**:

    HD1:imuw3v:508:86:0::259J65J63J58J35J
     |    |     |  | | |  └ inputs: wait 259 ticks, Jump, wait 65, Jump ...
     |    |     |  | | └ gameplay mods (none)
     |    |     |  | └ touch course (0/1)
     |    |     |  └ claimed score
     |    |     └ claimed length in ticks
     |    └ seed, base 36
     └ format version

and the referee (`tools/verify.js`) plays it back through the real engine with a
fake canvas. If the unicorn does not crash on exactly that tick with exactly
that score, the code is rejected. One hour of play verifies in under a second.

    node tools/verify.js "HD1:imuw3v:508:86:0::259J65J63J58J35J"
    node tools/verify.js --selftest

The same code powers ghosts ("Challenge a friend" is a link with your replay in
it) and the line the game prints in the console after every run, as it did from
22 December 2020: `[date] | Is Game Suspect | false`.

## Option A (the default): GitHub is the backend

1. After a run that would make a board, the game offers **Submit**, which opens
   a pre-filled GitHub issue titled `Score: ...` containing the replay code.
   (Runs that would not make a board get a quiet "Leaderboard needs N+ today;
   this one stays between us." If `scores.json` cannot be loaded, Submit is
   offered anyway.)
2. Every 10 minutes, `.github/workflows/leaderboard.yml` runs
   `node tools/leaderboard.js batch`: it lists the open `Score:` issues, oldest
   first, and referees at most 3 per player and 40 in all.
3. Each replay is played back. `leaderboard/scores.json` is updated in memory,
   then written, committed and pushed **once**, and only if something changed.
4. Only after that push does each player get a comment, and the issue is closed.
5. GitHub Pages serves `scores.json`; the game fetches it.

| | |
|---|---|
| Cost | $0. Standard GitHub-hosted runners are [free for public repositories](https://docs.github.com/en/billing/concepts/product-billing/github-actions), and so is Pages. There is no usage-based bill to run up. |
| Identity | The player's GitHub login. Nothing to spoof, no accounts to build. |
| Rate limiting | By design: at most 6 referee runs an hour, 40 issues and one commit each, 3 per player. Details below. |
| Latency | Usually 10–20 minutes from submitting to appearing (the next round, then Pages, which caches for up to 10 minutes). |
| Audience | Needs a GitHub account. For this crowd that is a feature. |
| Moderation | It is a git history: revert a commit, ban a login, lock issues. See *Moderation*. |
| Failure mode | If it is abused, switch the referee off (below). The game keeps working. |

The submit link carries no `labels=` parameter: GitHub only honours query
parameters the visitor has permission for, and
[without it the link fails](https://docs.github.com/en/issues/tracking-your-work-with-issues/using-issues/creating-an-issue#creating-an-issue-from-a-url-query).
The referee goes by the title alone.

### Switches

    gh variable set LEADERBOARD --body off     # the referee does not even start a runner
    gh variable set LEADERBOARD --body on      # back on (or delete the variable)
    gh variable set LEADERBOARD_MAX_ISSUES --body 20   # issues per round (default 40, at most 400)
    gh variable set LEADERBOARD_PER_USER --body 1      # scores per player per round (default 3)
    gh variable set LEADERBOARD_STRIKES --body off     # failed replays are refused but nobody gets a strike
                                                       # (flip this first if honest runs start failing)

Waiting issues simply stay open while it is off and are refereed when it is
back on.

The workflow has two jobs. `referee` runs the engine and the mods with no
token at all (listing the issues uses a read-only one, in a step of its own)
and hands `results.json` and the new `scores.json` to `apply`, the only job
that can write. `apply` runs `tools/leaderboard-apply.js`, which never loads
game code: it checks the handover's shape, keeps only results for real open
`Score:` issues, commits, then comments and closes. So a malicious mod that
slipped through review could at worst write a wrong (but well-formed)
`scores.json`, not push code to the site. To run a round by hand: `gh workflow run leaderboard.yml`. To see what
a round would do without writing, committing or closing anything:
`GITHUB_REPOSITORY=yellis/hat-dash node tools/leaderboard.js batch --dry-run`.

### If it dies half way

The order is: referee everything, push one commit, *then* comment and close.
A crash before the push changes nothing (every issue is still open and is
refereed again next round, with the same result). A crash after the push can
at worst leave issues open whose runs are already counted; next round each is
recognised as already counted ("Already counted: this run is on the board")
and closed. Nothing is ever counted twice, because a run is identified by its
seed, length, score and mods (not the touch flag: a short run often verifies
with either, and flipping it must not make a "new" run), and that id is kept on every board
entry and in `seen` (the last 5000 refereed runs). Comment or close calls that
fail are skipped; the first sign of a rate limit stops the round, and the rest
wait for the next one.

### What it will not take

- issues whose title does not start with `Score:` (they are not looked at)
- no replay code, a damaged one, more than an hour of play, more than 3
  gameplay mods at once (so there are at most 42 categories with today's 6
  ranked mods, each with a keyboard and a touch board), unknown, cosmetic or unranked mods
- a run already handed in by anybody
- a run that would not change any board by the time the referee gets to it:
  closed without spending time on it
- issue bodies are read up to 100,000 characters; nothing from a title or body
  is ever repeated in a comment, and neither ever reaches a shell

### Keeping `scores.json` small

Every visitor downloads it, so it is bounded: 50 entries per all-time board, 25
per daily board, dailies for 45 days (and once a day is over only its podium of
3 stays), replay codes only for the top 10 that the game shows (all-time and
today), none longer than 16,000 characters, 400,000 characters of code in
total. Measured with synthetic full boards: about 110 KB gzipped with 7 busy
categories, about 390 KB in the worst case (all 42 boards full of 15-minute
runs, `seen` and the strike lists full). The commit message is always just
"Leaderboard update", and one commit per round at most.

## Verified hats

Every row on the board shows a small unicorn wearing a hat **the run itself
earned**, and the referee is the one who says so. The player never sends a
hat. In hosted mode a player may pick which of their own proven hats their
rows wear ([below](#a-players-hat-and-link-post-apime)), but only from hats
the referee proved in their runs. A row with no proven hat shows the unicorn
bare.

**How the referee decides** (`tools/hats-proof.js`). After a replay has
verified, it is played once more in a fresh world with the game's own hat code
(`play/js/hats.js`, unchanged) watching. `verify()` itself is untouched, so a
hat can never change a score or a verdict; the second pass must end on the
same tick with the same score, or it proves nothing. It costs about one more
simulation of the run (17 ms for a 4-second run, 150 ms for 3 minutes, 180 ms
for the ten-minute bot run, on an i9). Then:

- Only hats on an **explicit allow-list** (`PROVABLE`) count: the ones that are
  a pure function of the replay. The game code also awards hats that depend on
  the clock, on what the player found earlier, on cosmetic mods or on the start
  year in Through the years; in the referee's world some of those come out
  wrong (Tinkerer's Welding Mask, for one), so "whatever the hat code awarded"
  is never trusted. Hats counted across runs on the page (100 jumps, 25 speed
  drops, 30 minutes) count when this one run reaches the total alone.
- **Festive Bobble Hat** is not in the replay: it comes from the server's own
  date, 16 December to 4 January (UTC). Hosted mode uses the course token's
  `issuedAt` (when the run was played); the GitHub-issue referee and the room
  server use the time they referee the run.
- **Bot runs** (the autopilot, the bot league) earn nothing, as on the page.
- **Arcade** (`relaxed`) cannot earn the two score hats (Four-Digit Top Hat,
  Stratosphere Tiara); the page says so on those hats too.

A row can only wear a hat that has Wardrobe art. Today these, in the order a
row picks from (rarest first):

| # | Wardrobe hat | Proven by |
|---|---|---|
| 1 | Four-Oh-Four Fez | crashed at exactly 404 |
| 2 | Stratosphere Tiara | 2000 points, not Arcade |
| 3 | Thrifty Hopper's Beret | 500 points with 20 jumps or fewer |
| 4 | Roll-the-Dice Cap | 300 points on the Chaos course |
| 5 | Four-Digit Top Hat | 1000 points, not Arcade |
| 6 | Moonlit Nightcap | the sky turned dark (about 700 points) |
| 7 | Thumb-Runner's Phone Hat | 100 points on a touch screen |
| 8 | Festive Bobble Hat | played in the Winter Bash season (server date) |

`node tools/hats-proof.js "HD1:..." [YYYY-MM-DD]` shows what a code proves.

**In `scores.json`.** An entry may have `"hats"`: the Wardrobe ids of every
proven hat, rarest first; the row wears the first. The field is optional and
additive: rows without it (every row from before, short runs, bots) are as
valid as ever and show the bare unicorn, and old pages ignore it.

```json
{ "user": "ann", "score": 4979, "seconds": 180.18, "jumps": 249, "at": "…", "id": "…", "code": "HD1:…",
  "hats": ["stratosphere-tiara", "four-digit-top-hat", "moonlit-nightcap"] }
```

`tools/leaderboard-apply.js` (which never loads game code) checks the shape: a
list of 1 to 8 distinct ids of `[a-z0-9-]`, at most 40 characters each. The
hosted server's `publicView` publishes only ids on the referee's list. The page
draws only Wardrobe hats that are earned in the game. A row with every hat
adds about 100 characters, so a full board of 50 grows by at most 5 KB raw.

**On the page** (`play/js/board-hats.js`): each row gets a 40 px canvas at once
(so nothing moves when the art arrives), drawn at the screen's pixel density
with the Wardrobe's hat art and placement (`HatWardrobe.compose` in
`wardrobe/hats.js`, loaded only when the board has rows) on the Wardrobe's
unicorn, cropped to its head. Its label and tooltip name the hat, say the run
earned it and that the referee checked, and list the others the run proved.
In hosted mode the verdict message says it too: "Your row wears the Moonlit
Nightcap, which this run earned."

## The bot league (The Lazy League)

A good bot never dies, and the autopilot (`mods/autopilot.js`) clocks off
after ten minutes, so on score every decent bot would tie. So the bot league,
every category with `autopilot` in it (`autopilot`, `autopilot@touch`,
`autopilot+chaos`, ...), has its own rule, the same in all three leaderboards
(`tools/leaderboard.js`; the room server and the hosted server use it too):

- **Everybody's bot runs the same course:** the daily course of that UTC day
  (yesterday's still counts for a while, as on the daily boards). A bot run on
  any other seed does not place.
- **It must survive the full ten minutes:** 36,000 ticks or more. A run that
  ends sooner does not place. (Neither is refereed, so neither is a strike.)
- **The fewest inputs wins:** key presses, jumps (`J`) plus ducks/drops (`D`),
  counted from the replay the referee has just played back; releases do not
  count, and nothing the client says is taken on trust. Ties go to whoever
  handed in first.
- Boards: the daily board for the day is the league; the all-time board of a
  bot category is "fewest inputs, any day". Entries carry `inputs`.
- In the bot league a run is identified by its inputs as well (`runId`):
  every bot that lasts the ten minutes and then lets go runs into the same
  hat on the same tick with the same score, and that must not make two
  different bots "the same run".

**The baseline to beat** is the built-in autopilot, which drops as soon as it
safely can and so presses about 2,000 times in ten minutes:

```sh
node tools/verify.js --lazy 2026-12-04   # its run on that day's course: input count on stderr, replay code on stdout
```

**Your own bot** plays offline, inside the same engine the referee uses, so
whatever it does is a replay that verifies:

```js
const { botPlay, verify } = require('./tools/verify.js');
const { dailySeed } = require('./tools/leaderboard.js');
// decide(runner, world) is called every tick; return '' or 'J' 'j' 'D' 'd'
const out = botPlay(dailySeed('2026-12-04'), ['autopilot'], 0, (r, world) => {
    const brain = world.HatDash.mods.autopilot.brain;          // or write your own
    return brain.decide(brain.snapshot(r, world.Runner.internals, world.Runner.TICK_MS));
});
console.log(out.inputs, verify(out.code).ok, out.code);   // then submit out.code
```

The `autopilot` mod changes no rules, and does nothing when there is no screen
(`game.headless`), which is how the referee and the ghost worker load it. So
in the referee an outside bot's replay with `autopilot` in its mod list is
played back exactly as recorded: the built-in bot never adds inputs of its own,
and how existing replays verify did not change. (`decide(snapshot, air)`
takes an optional preference order for what to do in the air; the default
`['D', 'j', '']` is the old behaviour.) The bot must finish the run itself: it
lets go (or keeps going) after ten minutes, and the replay ends at the crash,
as every replay does.

Submit the code like any other: a "Score:" issue, the room server, or (hosted)
through the page. In hosted mode a run needs a daily course token and the
wall-clock freshness rule still applies, so a bot run is submitted no sooner
than ten minutes after its token was handed out.

## Moderation

- **Strikes.** A replay that decodes fine, names real mods, and still does not
  hold up when played back (the simulation disagrees, or a field was edited) is
  a strike against that login, kept in `scores.json` under `strikes` for 30
  days. Damaged codes, duplicates, over-long runs and "one at a time" notes are
  not strikes. At most 500 logins are tracked.
- **Penalty box.** Three strikes within 30 days: 7 days in `penaltyBox`. Every
  submission in that time is closed unrefereed with the classic message, a
  link to more info (you know the one), the date the box opens, and a note
  that if they got there by playing normally it is our bug and they should
  open an issue.
- **Bans.** `leaderboard/banned.json` is a list of
  `{"user", "reason", "since"}`. A listed login is always closed with the same
  message, and their entries leave every board at the next round. To ban or
  unban, edit the file and push one commit to `main` (a maintainer decision;
  nothing is automatic about it).
- **White hats.** Logins in `whiteHats` never collect strikes: they test the
  referee for us. Everybody else who wants to poke at it should report it as
  an issue (see [CHEATING.md](../CHEATING.md)), not submit forgeries.
- **Everything is a commit.** A bad round can be reverted with `git revert`.
- **Only the referee and maintainers write `leaderboard/`.** The Tests
  workflow fails any pull request that touches `leaderboard/`; do not merge
  one that does. Logins are compared case-insensitively everywhere.

## What if it goes viral?

Say it makes the front page of Hacker News and 100,000 people play. The
original design (one workflow run, one commit and one Pages build per score)
would have fallen over: Actions queues, Pages' build limit, a repository of
100,000 commits, and GitHub's terms, which rule out using Actions
[as part of a serverless application or with a disproportionate burden](https://docs.github.com/en/site-policy/github-terms/github-terms-for-additional-products-and-features#actions).
Hence the batches. The numbers, checked against GitHub's docs in December 2026:

**Actions.** Free for public repositories. The referee runs at most every 10
minutes (6 runs an hour, 144 a day), one at a time (a `concurrency` group).
A round referees for at most 2 minutes, stops commenting 5 minutes after it
started, and the job times out at 8. An empty round takes well under a minute.
Worst case about 144 × 6 ≈ 860 runner-minutes a day, hard ceiling 144 × 8 =
1,152. GitHub may [delay, or under heavy load drop](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule),
scheduled runs; a dropped round just means the next one picks up the queue.
Commits made by the referee do not start the Tests workflow (it ignores
`leaderboard/**`).

**Pages.** One commit per round, and only if `scores.json` changed, so at most
6 Pages builds an hour from the referee, against a
[soft limit of 10 builds an hour](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits)
(that leaves 4 for humans pushing to `main` in a busy hour; the limit does not
apply if Pages is ever published by a custom Actions workflow). A round that
changes nothing commits nothing and builds nothing.

**Bandwidth.** Pages has a soft limit of 100 GB a month. What a first visit to
`/play/` downloads, measured on the files in this repository (text sizes with
`gzip -6`; Pages serves text gzipped, `Content-Encoding: gzip`, and sets
`Cache-Control: max-age=600`; PNGs are not compressed further):

| File | Raw | Gzipped |
|---|---:|---:|
| `play/index.html` (with the inline sounds) | 33.5 KB | 14.3 KB |
| `css/play.css` | 7.0 KB | 2.3 KB |
| `js/engine.js` | 104.5 KB | 23.5 KB |
| `js/sim.js`, `js/mods.js` | 11.4 KB | 4.3 KB |
| `js/hatdash.js` | 30.0 KB | 8.9 KB |
| `js/hats.js` | 14.3 KB | 4.6 KB |
| `js/cheats.js` | 40.1 KB | 11.5 KB |
| `mods/index.json` | 3.5 KB | 1.0 KB |
| `mods/secret-doors.js` (the one `"default": true` mod) | 100.8 KB | 26.2 KB |
| `img/100-hat-dash-sprite.png`, `img/hat-error-offline.png` | 25.2 KB | 25.2 KB |
| `leaderboard/scores.json`, empty | 0.1 KB | 0.1 KB |
| **Total** | **370 KB** | **≈ 122 KB** |

(Since then Through the years became the default look: in December 2026 a
first visit was about 750 KB raw, **about 231 KB compressed**, 24 files; see
[GO-LIVE.md](GO-LIVE.md#1-where-the-static-site-lives). The site is now
planned on Cloudflare, where bandwidth is not limited.)

Add roughly 10 KB of HTTP headers for 13 requests. (The page used to load the
2x sprite as well, 33.9 KB that the engine never draws because high-DPI mode is
switched off in `engine.js`; it is gone, which cut a first visit by a fifth.
Should `IS_HIDPI` ever be switched on, put the
`offline-resources-2x-new` image back.) The first game loads
`js/ghost-worker.js` (0.5 KB), which reuses the cached engine.

`scores.json` grows as the boards fill: about 110 KB gzipped with 7 busy
categories, at most about 390 KB (see *Keeping `scores.json` small*). So a
first visit costs between about 130 KB (empty boards) and 520 KB (every board
full), which is **about 190,000 to 750,000 first visits per 100 GB**; 100,000
players fit in one month's allowance even in the worst case. Return visits
within 10 minutes come from the browser cache, and `scores.json` is
revalidated (a 304 when it has not changed).

**Throughput.** At most 40 issues a round, 240 an hour, about 5,760 a day.
The cap comes from GitHub's
[secondary rate limits](https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api#about-secondary-rate-limits):
no more than 80 content-generating requests a minute and 500 an hour. Each
issue takes a comment and a close; the docs do not say whether closing counts,
so it is assumed to: 80 writes a round, 480 an hour, paced at under one a
second. Listing takes a few more requests, well inside the
[1,000 requests an hour](https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api#primary-rate-limit-for-github_token-in-github-actions)
that the workflow's token gets. Refereeing itself is not the bottleneck: a
run verifies in well under a second.

**What a player sees at 100,000 players.** Only runs that would make a board
get a Submit button, judged against the `scores.json` the page loaded. Once
the classic all-time board has its 50, only a top-50 run can be submitted; each
daily board takes 25 per category per day. So the queue is made of runs that
matter, plus some that stopped mattering while the page's copy was up to
about 20 minutes old; those are closed without being refereed. The first hours,
with empty boards, are the busiest. If more than 240 an hour arrive, the queue
grows: issues wait in order and nobody is lost, but "about 10 minutes" becomes
hours. One player opening a thousand issues gets 3 refereed per round and
their extras are only dealt with when nobody else is waiting.

**The escape hatches, in order:**

1. **Off switch.** `gh variable set LEADERBOARD --body off`. The game keeps
   working; challenge links need no backend at all.
2. **Raise the gate.** Smaller boards (`LIMITS` in `tools/leaderboard.js`;
   the game reads them from `scores.json`, so one constant), or
   `LEADERBOARD_PER_USER=1`.
3. **A CDN in front of Pages.** Cloudflare's free plan on a custom domain takes
   the bandwidth off Pages' 100 GB.
4. **Hosted mode** (below), if instant or anonymous submission is wanted. (A
   Cloudflare Worker was considered and set aside; see the table at the end.)

**Keep it alive.** In a public repository, scheduled workflows are
[disabled automatically after 60 days without repository activity](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule).
A quiet season will switch the referee off; `gh workflow enable leaderboard.yml`
switches it back on.

**Not bounded, or not known:**

- Whether closing an issue counts as content-generating (assumed yes; if not,
  `LEADERBOARD_MAX_ISSUES` could go to about 80).
- How late GitHub runs scheduled workflows under load, and how often it drops
  them.
- The queue length. If people submit faster than 240 an hour for a long time,
  they wait; nothing caps that wait.
- Sockpuppets: every GitHub account gets its own 3 per round. GitHub's own
  abuse limits on opening issues are the only limit on accounts.
- Repository growth: at most 144 commits a day touching one file of at most
  about 2.4 MB (raw, worst case); git stores the changes as deltas, but how much
  that adds up to has not been measured.
- The issue tracker fills with closed `Score:` issues. Bug reports still
  work, but searching needs `-in:title Score`.
- Pages' own request-rate limiting (it answers 429 when it kicks in; the
  threshold is not published).
- While the repository is private, Actions is not free: 144 rounds a day would
  use more than the roughly 2,000 Linux minutes that GitHub Free's
  [$12 of included usage](https://docs.github.com/en/billing/concepts/product-billing/github-actions)
  buys. Keep `LEADERBOARD=off` until it is public.

### Things to do once when the repository goes public

*Launch plan, December 2026 ([GO-LIVE.md](GO-LIVE.md)): the site is served by
Cloudflare at its own domain, not by this repository's GitHub Pages, and this
board stays off at launch. If it is switched on later, `scores.json` should be
published from a separate repository's Pages (as hosted mode does): with the
site on Cloudflare, every referee commit to this repository would also be a
site deploy.* For a GitHub-Pages-only setup:
enable Issues and Pages (deploy from `main`, root) and set `LEADERBOARD=on`
(or delete the variable). Nothing else: no label, no secrets (the workflow uses
its own token). The full pre-launch list, including branch protection, is at
the end of the [README](../README.md#before-this-goes-public).

## Option B: `tools/server.js`

One Node process with no dependencies that serves the game and a JSON-file
leaderboard using the same referee. For a talk, an office, a LAN party:

    node tools/server.js 8787
    # http://localhost:8787/play/?api=/api

Names are whatever people type. Fine for a room, not for the internet.

## Hosted mode

Option A needs a GitHub account and takes 10 to 20 minutes to answer. Hosted
mode takes a typed name, answers in seconds, and closes two holes that no
static design can: offline search for a perfect run, and handing in somebody
else's replay. It costs one small fixed-price server. Setting it up:
[deploy/README.md](../deploy/README.md). The code: `tools/hosted/` (no
dependencies), moderation: `tools/server-admin.js`.

    browser                                          GitHub Pages
    ───────                                          ────────────
    the game  <──────────── static files ─────────── you.github.io/hat-dash/
    the board <──────────── scores.json ──────────── you.github.io/hatdash-scores/
        │                                                     ▲
        │ GET  /api/course         -> signed course token     │ git push, every 10 min,
        │ POST /api/submit         -> 202 received + receipt  │ only if the board changed
        │ GET  /api/result/<receipt> -> the verdict           │ (deploy key: that repo only)
        │ POST /api/me             -> a player's hat and link │
        │ POST /api/count          -> games and jumps, 204    │ (counts.json goes with it)
        ▼                                                     │
    [Cloudflare free proxy] ──> Lightsail box ───────────────┘
                                 ufw: 443 from Cloudflare only
                                 Caddy (HTTPS, real client IP)
                                  └─> node tools/hosted/server.js   (127.0.0.1 only, serves no files)
                                        tokens ─ rate limits ─ cheap checks ─ queue.jsonl (on disk)
                                          └─> referee processes (tools/verify.js; empty environment, no secret)
                                        ─ private judge (optional) ─ board.json ─ audit log

The game, the board and ghosts never touch the server. It only does writes.
`play/js/config.js` switches it on (two lines, shipped empty; the page's
Content-Security-Policy `connect-src` must list the two origins too); with
them empty the game behaves exactly as in Option A. The URL cannot switch it
on: only the same-origin `?api=/path` of Option B exists as a query parameter.

**Ranked is on by default; a run goes up in one click.** A bar above the
game shows "Ranked: on" and the player's name ("Playing as Ann · change"),
or "Pick your leaderboard name". Ranked starts on, so the very first good run
can go on the board. A player who switches it off is remembered and plays
casually (the page then asks for no course and sends no run; finished games are
still counted, *Games and jumps* below); after such a run on a
Random or Daily course the card offers **Play ranked**, with the place that
run would have had. "Not now" hides the offer for the rest of the visit.

When a ranked run makes the board, the card says "You'd place #7 on the
leaderboard!" in a box of its own. With a saved name the button is **Put it
on the board as Ann**: one click. Without one, the name field is right there
(and an optional profile link, below, with **Import name**, which fills the
name from that GitHub or Stack Exchange profile through the site's public
API, asked only when pressed, or from a LinkedIn link's own words). The name
is checked against the server's rule before anything is sent and kept for
next time. A line under the button stays put and says what happened:
sending, received, the referee's verdict, or plainly why not ("several runs
went up from here in a short time", "the leaderboard is busy", "could not be
reached"), and a busy or unreachable leaderboard is tried once more by itself
after the server's own wait (`retryAfter`, in the reply body as well as the
`Retry-After` header, because a page on another origin cannot read that
header). The place is worked out from the published board, so it can be a
few minutes stale. Unranked and offline runs work as always: ghosts, races,
personal bests.

**Load.** A course is an HMAC with nothing stored, refused beyond
`courseGlobal` (12,000 a minute by default) and `coursePerIp`. A page asks for
one at load (only if the tab is visible), after each run, and while it is in
use; a refused or failed request is not repeated before the server's
`retryAfter` and backs off up to 5 minutes. For a busy day the switch
`rankedDefault: false` makes every player who never chose start unranked
(they stop asking for courses within one publish of scores.json); `tokens:
false` stops courses altogether. A flood from attackers does not depend on
any of this: that is the per-address limits and whatever sits in front of the
server.

### Games and jumps

The home page and the play page show how many games were finished and how many
jumps made, all time and today (`site/counts.js`, `tools/hosted/counts.js`).
**They are for fun and not audited**: pages report their own numbers.

- **The report**: `POST /api/count { games, jumps, seconds }`, for games a
  person finished, in any mode, Ranked or not (the bot's do not count). At most
  one every 20 seconds per page, and one when the page is hidden or closed. No
  name, device id, cookie, score or mode. A failed one is dropped.
- **The numbers**: `counts.json`, published next to `scores.json` in the same
  round. A file of its own, so `scores.json` does not change every ten minutes
  just because somebody played. Pages never ask the server for them. "Today" is
  the UTC day. Counting starts (`since`) when the server first runs this code.
- **Load**: a few additions in memory. No log line, no disk per report (the
  file is written once a minute; a crash loses at most that).
- **Made-up numbers**: jumps are capped by the seconds played (15 a second, the
  engine's own limit), an address can add at most `counts.gamesPerAddressDay`
  and `counts.jumpsPerAddressDay` in a day, and `limits.countPerIp` and
  `limits.countGlobal` bound the requests. Many addresses can still inflate
  them: `server-admin.js counts set` corrects them. The board, the referee and
  the judge never read any of it.
- **Off**: `switches.counts: false`. Pages send only after `counts.json` said
  `"on": true`, and stop at the first refusal.

### Courses come from the server

With Ranked on, at the start of a ranked run (a random course or the daily)
the game already holds a **course token** that it fetched in the background
(after page load, after every run, and again whenever it is older than about
60 seconds and the page is in use, so starting a run never waits for the
network):

    { v: 1, seed, issuedAt, mode: "random" | "daily", day, ev, sig }
    sig = HMAC-SHA256(key, "HDT1|seed|issuedAt|mode|day|ev")

`ev` is `Runner.ENGINE_VERSION`. The key is derived from a server secret;
nothing is stored when a token is issued. The game's `Runner.seedProvider`
returns the token's seed, and that is the only thing hosted mode changes about
a run: the engine and the replay code are exactly the same. A random course is
a random 32-bit number; **the daily course is `HMAC(daily key, "YYYY-MM-DD")`**,
the same for everybody but not computable before the day (the published
`scores.json` carries today's and yesterday's daily seeds, for ghosts and for
offline play).

If the server cannot be reached, the run is played on a local seed and the
result card says it cannot be submitted. A race link or `?seed=` course has
no token, so in hosted mode those runs are for fun only.

Fetching courses "to shop" for an easy one was measured to be worthless (the
courses do not differ enough in difficulty to matter), so `/api/course` is
only rate-limited modestly per address and overall.

### The freshness rule

A submission is `{ name, deviceId, token, code, engineVersion, pauses?, link? }`.
The server checks the signature, that the replay's seed is the token's seed,
and when it arrived. With `run = ticks / 60` seconds and
`elapsed = received − issuedAt`:

    run × (1 − 0.02) − 2 s   ≤   elapsed   ≤   run + 120 s grace + 600 s pause allowance

- The **upper bound** gives the network, menus, the game over screen and a
  slow start 2 minutes, and allows up to 10 minutes of pauses (the game pauses
  while its tab is hidden). It also bounds the total: no run is accepted more
  than 72 minutes after its course was issued. After that the token is dead:
  there is no time to search offline for a better run on that course.
- The **lower bound** is what kills brute force and rewinding: a run cannot
  arrive sooner than it takes to play (2% and 2 s of slack for clocks and frame
  timing). Computing a perfect run faster than real time gains nothing.
- `pauses` (`{ count, ms }`) is what the page says about its own pauses. It is
  **advisory only**: the page could say anything, so no rule uses it; it is
  handed to the private judge as one more hint.
- **Each token is accepted once**, whatever the verdict. The checks up to
  spending it run synchronously, so two requests racing with one token cannot
  both get in. Spent tokens are remembered (on disk too) for the longest
  possible window, 72 minutes; the table is bounded and, if it ever fills, the
  server refuses submissions (503) rather than forget one. An identical retry
  (same token, same code, for example after a dropped connection) gets the
  same answer again.

Worked example: a token issued at 12:00:00.000 and a 3-minute run (10,800
ticks). The run is accepted if it arrives between 12:02:54.4 (180 × 0.98 − 2 =
174.4 s) and 12:15:00 (180 + 120 + 600 = 900 s). Arriving at 12:00:20 says the
run was not played in real time: refused, `too-early`, no strike (and the
token is not spent, so the same run is accepted if it is sent again later).
Arriving at 12:16 is `token-expired`. A one-minute run on a token fetched 50
seconds before the player pressed space arrives at about elapsed = 110 s, well
inside both bounds.

All five numbers are in the config (`freshness`). For tests with a hand-stepped
browser there is `testRelaxLowerBound`, false by default, settable only in the
server's config file, and announced in the log at every start.

### Profile links

A player may put a profile link next to their name: `link` in the
submission, optional. Only these kinds are taken, never any other link:

| Site | Form |
|---|---|
| GitHub | `github.com/<user>` |
| GitLab | `gitlab.com/<user>` |
| LinkedIn | `linkedin.com/in/<name>` |
| Bluesky | `bsky.app/profile/<handle>` (a handle such as `name.bsky.social`, kept in lower case) |
| Mastodon | `<instance>/@<user>`, or typed as `@user@instance`. Only the instances listed as `MASTODON` in `play/js/links.js`: the instance is a host name, and a free host name would be a link to any site |
| X | `x.com/<handle>` (`twitter.com` is rewritten to it) |
| YouTube | `youtube.com/@<handle>` or `youtube.com/channel/UC...`. Never a video |
| Twitch | `twitch.tv/<user>`, kept in lower case |
| Instagram | `instagram.com/<user>`. Never a post |
| Stack Overflow | `stackoverflow.com/users/<id>`, also `meta.` and the language sites (`ru.`, `pt.` ...) |
| Stack Exchange | `<site>.stackexchange.com/users/<id>`, and the network profile `stackexchange.com/users/<id>` |

The rule is one file, `play/js/links.js`, used by the page and the server
alike. The link is **rebuilt** from the parts that matched: https, no port, no
user name or password, no query, no `#fragment`, and the profile path only. So
`http://www.github.com/octocat/?tab=repos` becomes `https://github.com/octocat`.
Anything else is refused with code `link` (400) and a message saying what is
wanted, before the token is spent, so the player can fix it and send the same
run again.

The rebuilt link goes into the queue with the run, and onto the board row as
`link` when the run is accepted. A row with no link has no `link` field. In
`scores.json` the row's `link` is published only if it passes the same rule
again as it stands, and only while the switch `links` is on. The page shows it
with `rel="nofollow ugc noopener noreferrer"`. The audit log keeps it with the
submission. `links.js` also exports `SITES`, the same list in words, which the
page uses in its label.

A player can also add, change or remove the link on rows already up, with
`POST /api/me` (below). The same rule and the same ban list apply.

Moderation: `server-admin.js unlink id <run id>` (or `unlink name <name>`)
takes the link off every row of that player; the runs stay.
`server-admin.js ban link <link> [why]` refuses that link from then on
("Please use another link.") and takes it off every row that has it. The
switch `links: false` turns all links off at once (see below).

### A player's hat and link (`POST /api/me`)

A player is the browser's device id, as on submit. The same browser can read
and change two things on all of its rows: the hat they wear and the profile
link. `scores.json` says `"edit": true` when the server takes this; a page that
does not see it shows no editing.

    POST /api/me   { "deviceId": "<32 hex>", "hat"?: "<Wardrobe id>" | "", "link"?: "<url>" | "" }
    -> 200 { ok: true, rows, name, hats, hat, link, message }

- Only `deviceId`: a read. Nothing changes.
- `hat`: a Wardrobe id from the player's own proven hats. All of their rows
  then wear it. `""` clears the pick. Any other id: 400 `hat`.
- `link`: cleaned by `play/js/links.js` exactly as on submit, then put on
  every row of the player, on the boards and in the shadow list. `""` takes it
  off. A refused or banned link: 400 `link`, with the same message as on
  submit. Nothing in a refused request changes.
- The answer: `rows` (the player's rows, the shadow list included, so a held
  back player sees what an accepted one sees), `name` (on the newest row, or
  null), `hats` (the proven hats, rarest first), `hat` (the pick, or null),
  `link` (the newest row's, or `""`) and a `message` that says what changed and
  that the board on the site follows within about 10 minutes.
- No rows from this browser: a read answers `rows: 0, hats: []`; a write
  answers 404 `no-rows`.
- A banned device or address, or one in the penalty box: 403 `banned`, as on
  submit. `submits: false`: writes answer 503 `paused`; reads still work.
- Its own rate limits: `limits.mePerDevice` (10 a minute) and `limits.mePerIp`
  (30 a minute). 429 `rate` with the wait.
- A change bumps the board's revision, so the next publish round carries it,
  and writes one audit line (`ev: "me"`, the device hash, what changed, the
  link in full). Reads are not logged.
- Unknown keys: 400 `bad-request`. `/api/submit` is not changed and still
  takes no other keys.

**The hat rule.** The server decides it, never the page. It keeps, per player
key, every Wardrobe hat the referee proved in any of that player's runs that
went on a board or into the shadow list, and the player's pick. A row wears
the pick when there is one (even a row whose own run proved no hat), else the
rarest hat its own run proved, as before. In `scores.json` that hat simply
comes first in the row's `hats`, so a page that knows nothing of picks shows
it already. A verdict message for a player with a pick says so: "This run
earned the Moonlit Nightcap. Your rows wear the Stratosphere Tiara, the hat
you picked."

**What is stored.** `board.json` has a `players` map beside the boards:
`{ "<player key>": { "hats": [...], "wear": "<id>" | null } }`. The key is the
same private key the board entries carry (a keyed hash of the device id). The
map is never published; `publicView` only reads it to put the worn hat first.
A player with no row left on any board and none in the shadow list is dropped
from it, once a minute and after `remove` or `ban`. An older `board.json`
without the map loads as an empty one. Hats proven before this map existed
are not in it: they count again from the player's next run that goes up.

**Moderation.** `ban link` keeps a link off for good: `/api/me` refuses it
like submit does. `unlink` takes it off, and the player may put it back
(`ban link` stops that). `remove` and `ban` drop a player's record with their
last row. A pick is always a hat the referee proved, so there is nothing to
moderate in it and no command to clear it.

### Accept now, referee later

`POST /api/submit` does only the cheap checks: the shape of the request, name,
link and bans, the token (signature, single use, freshness), the replay decoded,
mods, the run's id against everything already refereed or waiting (so a
stolen daily replay is a duplicate), and whether the run could change any
board (including the current `minScore`). If all pass, the run is appended to
a queue file on disk and the answer is **202 "received"** with a receipt, the
same for every run. The page then asks `GET /api/result/<receipt>` a few times
(after about 2, 6 and 18 seconds, with jitter: three tries), and if the
verdict is not in yet it keeps the receipt and asks once on the next visit.

The queue (`queue.jsonl`, append-only, bounded by `queue.max`, 503 +
Retry-After when full) survives restarts: everything answered "received" is
refereed, even after a crash. Results are kept for 48 hours.

### Then the referee, then the judge

From the queue, **the public referee**, `tools/verify.js`, plays each run back
in **a service of its own**, `tools/hosted/verifier.js`
(`deploy/hatdash-verifier.service`), which the server reaches over one unix
socket that only the server's user can open (`verify.socket`). The engine and
the mods run inside `vm` worlds of their own (verify.js), which is not a
security boundary, so the service is: it runs as a throwaway user
(`DynamicUser`), with **no network**, without sight of `/etc/hatdash` (the
secret), `/var/lib/hatdash` (the data, the deploy key) or the server's
processes, on a read-only file system, with its own memory limit; each run is
played in a child process with a memory cap and a time budget. Code that
escaped the `vm` there could make the referee *answer wrongly* (call a fake run
verified), and nothing more. Without `verify.socket` (testing, small setups)
the referee runs as child processes of the server, started with an empty
environment but as the same user: then such code could read what the server
can read, including `/proc/<pid>/environ`. The server also takes the secret
out of its own `process.env` at start, so nothing it launches (git, ssh)
inherits it.

A replay that does not hold up is rejected with the referee's reason and
counts as a strike (unless `strikes` is off), exactly as in Option A.

A run that holds up can then be shown to an optional **private judge**
(`private/judge.js`, git-ignored, never published; the interface and a
harmless example are in [deploy/judge.example.js](../deploy/judge.example.js)).
It runs in the server process, on data the referee has already checked. It
sees the decoded replay, timing (and queue wait), the advisory pauses, name,
keyed hashes of the device and address, recent history, and helper statistics
(intervals between presses, jump hold durations, and, measured by playing the
run once more in a referee process, how far away the next obstacle was at each
jump). It answers `ok`, `shadow` or `reject`. **Shadowed and judge-rejected
runs look exactly like accepted ones**: the 202 is the same for every run, and
the verdict has the same fields, the rank the run would have had, and the same
message. They are kept in a separate list that is never published. Only the
public referee ever says "rejected", so the judge's rules cannot be probed by
submitting runs. The owner reviews the list with `server-admin.js shadow` and
`promote`s mistakes.

### Switches, without a restart

In the config file, re-read within seconds of saving it (or on SIGHUP, or
`server-admin.js reload`; a config with errors is refused and the running one
kept), together with the rate limits and the freshness rule:

| Switch | Effect | Shown on the page |
|---|---|---|
| `minScore` | runs below it are not taken | Submit is hidden for them (`limits.minScore` in scores.json) |
| `shadow: "all"` / `"except-daily"` | accepted runs are held for review instead of published | nothing (that is the point) |
| `submits: false` | `/api/submit` answers 503 "paused" | the `notice`, and runs say submissions are paused |
| `tokens: false` | no courses are handed out | the `notice`; the page stops asking |
| `notice` | a short text | next to the Ranked switch |
| `rankedDefault: false` | nothing on the server; `scores.json` says `"rankedDefault": false` | players who never chose start unranked and ask for no courses (a player's own choice is kept) |
| `links: false` | runs are still taken, with their links; `scores.json` publishes none (`"links": false` in it) | no profile links |
| `counts: false` | `/api/count` answers 503; `counts.json` says `"on": false` | no games and jumps line; pages stop sending |
| `strikes: false` | failed replays are still refused, nobody collects strikes | nothing |

The runbook for when to use which is in [deploy/README.md](../deploy/README.md)
(*Capacity, and the runbook for a busy day*).

### Public and private

| Public (in this repository or in `scores.json`) | Private (only on the server) |
|---|---|
| the engine, the referee, the freshness rule and its defaults, the token format, this document | the HMAC secret (`/etc/hatdash/hatdash.env`) |
| display names, profile links (Profile links), scores, times, jump counts, run ids, replay codes of the top 10, the hats the referee proved (Verified hats), the hat each row wears first | device-id and address hashes, strikes, penalty box, ban list, the `players` map (proven hats and pick per player key) |
| today's and yesterday's daily seeds, `engineVersion`, the switches and notice | spent tokens, the queue, results, the shadow list, the audit log |
| the example judge | the real judge |

`scores.json` is built field by field from an allowlist (`publicView` in
`tools/hosted/board.js`), never by copying board entries, so a private field
cannot leak into it by accident; the tests feed it a board stuffed with hashes,
tokens and unknown fields and check that none come out.

### Failure modes

| What happens | What players see | What to do |
|---|---|---|
| Server down, restarting or flooded | runs marked "offline: cannot be submitted"; board still shown (Pages) | `journalctl -u hatdash`; it restarts by itself |
| Queue full | "The leaderboard is busy. Try Submit again in a minute." (503 + Retry-After; the token is not spent) | the runbook: raise `minScore`, then shadow |
| Referee slow | "received", the verdict later (or on the next visit) | the runbook |
| Too many requests from one address | "Slow down a little" (429 + Retry-After) | raise `limits` if a school shares one address |
| Pages build slow or failing | the board lags; submissions still answered | check the scores repository's Actions tab |
| Push fails (key removed, GitHub down) | the board on Pages stops updating | logged; retried with backoff; `server-admin.js publish` |
| Page older than the server's engine | "The game has been updated, reload" (409, no strike) | nothing |
| Secret lost | the daily course changes, hashes change | restore it from the nightly backup |
| Box lost | submissions unavailable; the last published board stays up | restore the backup on a new box |
| Judge throws or is slow (2 s) | nothing: the run counts as `ok` (logged) | fix the judge |
| Server crashes mid-write | nothing: writes are atomic, the queue is on disk | nothing |
| A data file is damaged | submissions unavailable: the server **refuses to start** rather than continue with an empty board | look at it; copy its `.bak` over it |

### Abuse limits on a small box

Token buckets per address (IPv4, or IPv6 per /64; generous, because schools,
offices and mobile carriers put many players behind one address), per device
and overall, for courses, submissions, results and `/api/me`; bounded maps everywhere.
Bodies over 72 KB get 413 before they are read in full; anything but
`application/json` gets 415; JSON with unknown or missing fields gets 400.
Verification happens off the request path, from the bounded queue, in
separate processes with a memory cap and a time budget per run. Request and
header timeouts, no stack traces in answers, security headers on every answer,
no static files at all (and any path with `~ : % \ ..` or `//` is refused
before routing), CORS only for exactly the configured origins (a missing or
`null` Origin is refused). Proxy headers are believed only when the config says
so and only from the proxy on the same box (Caddy, which in turn believes
Cloudflare's `CF-Connecting-IP` only from Cloudflare's address ranges; with
Cloudflare, the host firewall accepts port 443 from those ranges only), so
nobody can choose their own address for the rate limits by sending a header.
systemd restarts it, caps its memory and gives it a read-only file system
apart from its own state directory.

**Identity is weak, on purpose.** A player is a typed name plus a device id
the browser makes up and keeps in local storage. Strikes and the penalty box
are keyed on the device id (`strikeByIp` is off by default, so a shared
address is never punished for one player); a name ban only refuses the name.
All of it can be evaded by clearing the browser's storage: it stops the casual,
not the determined. "Sign in with GitHub" has a marked extension point in
`tools/hosted/server.js` if stronger identity is ever wanted.

### Privacy

What the server stores, and for how long (defaults):

- **Display name**, **profile link** (if given) and **replay code**: on the board as long as the entry is
  (published), in the audit log (rotated at 10 MB × 5 files, rotated files
  deleted after 30 days), in the shadow list if shadowed (90 days, at most
  1,000 runs), in the queue until refereed, in results for 48 hours.
- **Device id**: a random number the game makes and keeps in the browser's
  local storage. The server never stores it: only a keyed hash (HMAC with a
  key derived from the server secret, 16 hex digits), in board entries (not
  published), the audit log, strikes (30 days) and the penalty box (7 days).
- **IP address**: never stored or logged in the clear. It is used for rate
  limiting (in memory only, forgotten on restart or when the map is full) and
  kept only as a keyed hash whose key **changes every UTC day** (derived from
  the secret and the date), so hashes cannot be linked from one day to the
  next. Without the secret the hashes say nothing. **With the secret, an IPv4
  hash can be reversed by trying all four billion addresses**, so a leaked
  secret means the audit log's address hashes are as good as addresses: guard
  the secret and the backups (they contain it). Caddy keeps no access log in
  the shipped configuration. Cloudflare, if used, sees the traffic like any
  CDN, under its own policy.
- **Games and jumps** (`counts.json`): totals and one line per UTC day, nothing
  about who. The address is used for the limits, in memory, and forgotten when
  the UTC day ends.
- **Hats and pick**: per player key (the device id's keyed hash), the hats the
  referee proved in that player's runs and the hat they picked. Kept while the
  player has a row on a board or in the shadow list. Only the worn hat shows,
  first in each row's `hats`.
- **Timing**: when the course was issued and when the run arrived, and the
  page's own pause report (audit log).
- No cookies, no accounts, no emails, nothing sent to anybody else by the
  leaderboard. (The site's Google Analytics, off until a visitor allows it,
  never sees names, scores or replays: see `site/analytics.js`.) The board
  repository on GitHub gets display names, scores and the top-10 replays only.
  Nightly backups on the box keep 14 days.

Players can ask for their entries to be removed: `server-admin.js remove <id>`
(the id is on the board), plus `ban name` if they want their name kept off it.
To keep the run and drop only the link: `server-admin.js unlink id <id>`.

### What hosted mode closes, and what it does not

It closes offline brute force and rewinding (the lower bound), replay theft
(one token per run, daily seeds secret until the day, duplicates refused), and
it bounds the cost. It does not detect a bot that plays in real time and plays
like a person; the private judge makes that more expensive, not impossible.
See [CHEATING.md](../CHEATING.md).

## Options that were considered and not built

| Option | Why not (yet) |
|---|---|
| **DynamoDB + Lambda + API Gateway** | Works, but it is the one design here with an open-ended bill: every junk request costs money, and capping it means WAF rules, usage plans and budget alarms. If it is ever wanted, verify the replay in the Lambda before writing, throttle at API Gateway, and set an AWS Budget action that disables the API. |
| **Cloudflare Worker + D1/KV** | Looked at again in December 2026 ([GO-LIVE.md](GO-LIVE.md#4-the-leaderboard-at-launch)) and set aside for the launch: the free plan's 10 ms of CPU per request is less than refereeing even a 30-second run (16 ms on an i9); Workers Paid ($5 a month) has a spending limit, but it is not exact and does not cover Durable Objects or KV; and `tools/verify.js` loads the engine and mods into `node:vm` contexts from source, which Workers do not allow, so the referee would need rebuilding as a bundle. Hosted mode on a fixed-price box was kept. |
| **Supabase / Firebase** | Free tiers exist, but verification would have to live in an edge function anyway, and both pause or bill under load. |
| **GitHub Discussions / Gists as storage** | Same idea as issues with worse ergonomics. |
| **No global board, only challenge links** | Already works (it needs no backend at all), and is arguably the most fun: a score is a link, and the link is a race. |

## What verification does and does not prove

It proves the run is *possible*: these inputs on this course really do score
this. It does not prove a human pressed the keys. A bot's run is a valid run
(there is a category for that: play with the `autopilot` mod and you are in the
bot league). And somebody with patience can search for a perfect run on a known
seed, which for the daily course means everyone gets the same puzzle and
tool-assisted runs are a legitimate sport. The leaderboard is a list of things
that definitely happened, which is more than could be said in 2020. Touch
devices get a slightly different course (pennants never fly low when there is
no way to duck, see `Runner.touchMode`). Since 20 December 2026 they share the
keyboard boards all the same (the owner's call: one leaderboard): the hosted
server drops the `@touch` the category would get, marks the row `touch`, and
merges lists it stored apart before that when it starts
(`tools/hosted/board.js`, `boardCat` and `mergeTouchBoards`). The page shows
each row as "keyboard" or "touch". The page's default
rules, *Arcade*, are the `relaxed` mod: its board is `relaxed` (shown as
Arcade). `classic` is the 2020 rules, the board of every run with no gameplay
mod; the page plays it when the player picks Classic (`?classic`).

Known soft spots are listed in [CHEATING.md](../CHEATING.md), along with what
you get for finding a new one.
