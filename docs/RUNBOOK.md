# Launch-day runbook

What to watch when Hat Dash gets busy (a Hacker News front page, a Stack
Exchange blog post), what the numbers mean, and which switch to flip in which
order. This is the one runbook for both leaderboards (the GitHub-issue one and
the hosted one); deploy/README.md points here. Background:
[LEADERBOARD.md](LEADERBOARD.md), [SECURITY-REVIEW.md](SECURITY-REVIEW.md),
[deploy/README.md](../deploy/README.md) (setting up the hosted server).

**The game itself never needs a server.** Everything below is about the
leaderboard. If in doubt, switch the leaderboard off: the game, daily
courses and challenge links keep working.

## Before launch

The launch plan (hosting on Cloudflare, the domain, the preview,
the Cloudflare settings, repository settings) is [GO-LIVE.md](GO-LIVE.md);
these are the leaderboard items from it.

- [ ] `node tools/verify.js --selftest` and `node tools/check-mods.js` pass on `main`.
- [ ] Branch protection on `main`: require the **Tests** check, require a
      review, and tick **Require review from Code Owners** (`.github/CODEOWNERS`).
- [ ] GitHub-issue board only (it is off for launch, GO-LIVE.md section 4):
      `gh variable set LEADERBOARD_PER_USER --body 1` for the first day.
- [ ] Know where the switches are (below) and that you can run `gh` from your phone.
- [x] Hosted mode: origin firewalled to Cloudflare's ranges (setup.sh with
      `CLOUDFLARE=yes`; the bare IP times out, 17 Dec), `strikeByIp` off,
      `verify.socket` set (the referee as its own service), the load test
      repeated on the real box (*Capacity*, 17 Dec).
- [ ] Hosted mode, still to do: `chronyc tracking` shows a real reference
      (right after setup it showed none yet), a backup copied off the box
      (*Backups* in deploy/README.md), `sudo hatdash-admin --check-config`
      read once for warnings.

## The private preview

Live at <https://hat-dash-preview.yellis.workers.dev/> (password-protected;
GO-LIVE.md section 3 has how it was built and every command).

| Task | Command (from a clean detached checkout of `main` outside the working folder, a `git worktree`) |
|---|---|
| Redeploy after fixes | automatic on every push to `main` that passes the tests; by hand `node tools/deploy.js preview` (*Deploying*, below) |
| The leaderboard | the Lightsail box, the same as the real site (*The box*, below). The PC script (`board-on-pc.mjs`) was retired on 17 Dec; `BOARD_ORIGIN` is not set |
| Board admin (stats, audit, unban) | on the box: `sudo hatdash-admin ...` |
| Rotate the password | `npx wrangler@4 secret put PREVIEW_PASSWORD -c deploy/preview/wrangler.jsonc` |
| Close / remove | GO-LIVE.md section 3, *Close it, or remove it* |

The preview's runs go on the real board until L−1 (then the board is wiped
and the preview leaves `allowedOrigins`). Nothing about the preview affects
the launch site.

## Deploying

Nothing goes live from the Dropbox working folder. `tools/deploy.js` checks
out the commit in the clean worktree `../hatdash-deploy` (or, in
GitHub Actions, its own checkout), runs the tests, deploys with wrangler
labelled with the commit, then fetches the live site to check it.

| Where | How it gets updated | By hand |
|---|---|---|
| Preview | **automatically**: every push to `main` whose *Tests* workflow passes (`.github/workflows/deploy.yml`) | `node tools/deploy.js preview` |
| hat-dash.com | **only by hand**: GitHub → Actions → *Deploy* → *Run workflow* → `prod` (works from a phone), or the command; Claude runs the command when the owner says so | `node tools/deploy.js prod` |
| What is live where | | `node tools/deploy.js status` |
| The box (api.hat-dash.com) | by hand, only when `tools/hosted/`, `play/js/engine.js` or `mods/` change: deploy/README.md, *Updating* | |

- `prod` deploys `deploy/soon/` (the countdown) until 22 Dec 12:00 UTC and
  the root `wrangler.jsonc` after, by itself. Both deploy what is pushed
  (`origin/main`), never unpushed work; `--ref <commit>` picks another.
- **Roll back**: `node tools/deploy.js prod --ref <the previous commit>`, or
  Cloudflare → Workers & Pages → the Worker → Deployments → Rollback.
- **Stop automatic preview deploys**: GitHub → Actions → *Deploy* → ⋯ →
  Disable workflow.
- **The credentials**: on the PC, wrangler's login (`npx wrangler login`).
  In GitHub, the secrets `CLOUDFLARE_API_TOKEN` (from the *Edit Cloudflare
  Workers* template, this account and the zone hat-dash.com only) and
  `CLOUDFLARE_ACCOUNT_ID`. Revoke the token in Cloudflare → My Profile → API
  Tokens, and automatic deploys stop with nothing else changed.
- **Cost**: $0. Each deploy uses about a minute of GitHub Actions (2,000
  free minutes a month on a private repository, unlimited once public).

## The box

The hosted leaderboard since 17 Dec 2026: Lightsail `hatdash` in the AWS
member account `hat-dash`, US East (Virginia), static IP `<static IP>`,
behind Cloudflare at `https://api.hat-dash.com`; the board is
`https://board.hat-dash.com/scores.json` (GitHub Pages of `yellis/hatdash-scores`,
cached by Cloudflare). Everything that was set up: GO-LIVE.md section 4,
*What was built*.

**Getting in** (from the owner's PC; SSH is open to the home address only, the
Lightsail console's browser SSH works from anywhere):

    ssh -i $env:USERPROFILE\.ssh\<key>.pem ubuntu@<static IP>

### Checking on it on launch day (every 30 minutes for the first 6 hours)

| Look at | How | Fine | Act (the switches above) |
|---|---|---|---|
| Is it up | `curl -s https://api.hat-dash.com/health` from anywhere | `{"ok":true,...}` | not ok: `sudo systemctl status hatdash hatdash-verifier caddy` |
| The queue | `sudo hatdash-admin stats` | `queue` near 0, `oldestWaitSec` under 10 | over 60 s: switch 2, then 3 |
| Refusals and errors | `sudo hatdash-admin audit 50`; `sudo journalctl -u hatdash -n 50` | a few `refused`, no `error` | many honest-looking `rejected`: switch 1 |
| Held runs | `sudo hatdash-admin shadow` | empty, or runs you agree with | `promote` the ones the judge got wrong |
| Hat and link changes | `sudo hatdash-admin audit 50` (lines with `"ev":"me"`) | a few, `"status":200` | a link you do not want: `sudo hatdash-admin ban link <link>` |
| CPU credits | Lightsail → `hatdash` → Metrics → CPU utilization (the burst zone) | in the sustainable zone, credits not falling fast | under 30 %: switch 2 |
| Memory, disk | `free -m; df -h /` | under 70 %; disk under 80 % | restart `hatdash` if memory climbs; delete old `/var/backups/hatdash` files |
| Cloudflare | dashboard → `hat-dash.com` → Analytics, and Security → Events (`api: flood` blocks) | blocks are floods, not players | players blocked: raise the rule's 50, or remove it |
| The board | `curl -sI https://board.hat-dash.com/scores.json` | 200 | 5xx: nothing breaks; wait for GitHub |
| The bill | AWS (`hat-dash` account) → Billing → Bills | $7 a month plus pennies | any surprise: the budget email arrives first |

Updating the box (keep it in step with the site: it referees with its own
copy of the engine): GO-LIVE.md section 4, *What was built*, last paragraph.

### Kill switches, from gentle to total

1. Lines in `/etc/hatdash/config.json` (`sudo nano`, saved = live within
   seconds): `"strikes": false`, `"minScore"`, `"rankedDefault": false`,
   `"shadow": "except-daily"`, `"submits": false` + `"notice"`, `"tokens":
   false` (table *Switches, in order* above).
2. Cloudflare: Under Attack mode for `api.hat-dash.com` only (Rules →
   Configuration Rules → Create: Hostname equals `api.hat-dash.com` →
   Security Level: I'm Under Attack). Tighten `api: flood` (fewer requests).
3. `sudo systemctl stop hatdash`: every run becomes "offline", the game and
   the last published board are untouched. `start` to undo.
4. Lightsail → `hatdash` → **Stop**: the same from the console or a phone (the
   static IP stays attached and free). Stopping saves no money: Lightsail
   bills the plan for as long as the instance exists, running or not.
5. The game back to no global board: comment out `api` and `leaderboardUrl`
   in `play/js/config.js`, commit, deploy the site.

### Tear-down: back to $0 (after the launch month, ~L+30)

In this order; each step is undone only by rebuilding:

1. Copy a last backup off the box (deploy/README.md, *Backups*) and keep it
   private: it holds the secret.
2. The game: comment out `api` and `leaderboardUrl` in `play/js/config.js`
   (and the two hosts in `connect-src`), commit, deploy the site and the
   preview. The last board stays readable at `board.hat-dash.com` as long as
   the scores repository and its DNS record exist.
3. AWS, signed in to the `hat-dash` account, Lightsail:
   - `hatdash` → **Delete** (the instance; its disk goes with it),
   - Networking → `hatdash-ip` → **Delete** (release the static IP: an
     unattached one bills $0.005 an hour),
   - Snapshots → delete any (none were made on 17 Dec; automatic snapshots
     were not turned on).
4. Cloudflare: DNS → delete the `api` record; Rules → delete
   `api: flood` (if nothing else needs it); SSL/TLS → Origin Server → revoke
   the `api.hat-dash.com` certificate. Keep `board` and its two rules if the
   last board should stay up.
5. GitHub: `hatdash-scores` → Settings → Deploy keys → delete `hatdash server`.
   Later, if the board should go too: archive or delete the repository and
   the `board` DNS record and rules.
6. Check the next month's AWS bill for the `hat-dash` account: $0. Then,
   optionally, close the account (Organizations → AWS accounts → `hat-dash` →
   Close; AWS keeps a closed account for 90 days before it is gone, and the
   budget goes with it).

## What to watch

| Signal | Where | Healthy | Act when |
|---|---|---|---|
| Oldest open `Score:` issue | Issues, sorted oldest | under 20 min | over 1 h |
| Referee rounds | Actions, Leaderboard referee | one every ~10 min, green | two failures in a row, or rounds skipped |
| Rejections that say "still running" or "run ended at tick" for players who say they played normally | issue comments | rare | more than a couple an hour: suspect a game bug |
| Site errors (Cloudflare) | Cloudflare dashboard → the zone → Analytics; the site from a phone network | none | any: roll back the Worker deployment (GO-LIVE.md) |
| `board.` host (GitHub Pages behind Cloudflare's cache) | `curl -sI https://board.<domain>/scores.json` | 200, `cf-cache-status: HIT` | 5xx or MISS every time |
| Hosted: `queue`, `oldestWaitSec` | `sudo hatdash-admin stats`; the log warns past 60 s | under 10 s | over 60 s |
| Hosted: `busy` (503s: queue full) | `sudo hatdash-admin stats` | 0 | rising |
| Hosted: CPU credit balance | Lightsail metrics | over 30 % | under 30 % |
| Hosted: 5xx rate, memory | server log, `free -m` | under 0.5 %, under 70 % | over 2 %, over 85 % |

## Switches, in order

GitHub mode: repository variables (`gh variable set ...`). Hosted mode: lines in
`/etc/hatdash/config.json`, picked up within seconds without a restart (or
`sudo hatdash-admin reload`); a config with errors is refused and the running
one kept.

| # | When | GitHub mode | Hosted mode |
|---|---|---|---|
| 1 | **honest runs are failing** ("still running", "run ended at tick" from people who played normally) | `LEADERBOARD_STRIKES off` | `"strikes": false` |
| 2 | **queue growing**: oldest issue over an hour / oldest run waits over 60 s | `LEADERBOARD_PER_USER 1`; smaller `LIMITS` in `tools/leaderboard.js` | raise `"minScore"` (the page stops offering Submit below it); `"rankedDefault": false` (players who never switched Ranked on themselves play casually and ask for no courses, from the next publish of scores.json) |
| 3 | **still growing**, oldest run over 5 min, or CPU credits under 10 % | `LEADERBOARD_MAX_ISSUES 20` so rounds finish | `"shadow": "except-daily"` (held for review, nothing fake reaches the board) |
| 4 | **errors** (5xx over 2 %), or the box is struggling | `LEADERBOARD off` (issues wait, nothing is lost) | `"submits": false` and a `"notice"` (the page shows it; play goes on) |
| 5 | **attack** | (GitHub's own abuse limits) | Cloudflare **Under Attack mode for the API host only** (a configuration rule; zone-wide it would also challenge the site and the board's fetches); then `"tokens": false` |

Turning things back on is the same switches in reverse. Waiting issues (and
queued hosted runs, which are on disk) are refereed in order when the referee
is back.

## Capacity

Measured on an Intel i9-9900K (one core per process, Node 22):

| What | Measured |
|---|---|
| Referee, 30 s run | 16 ms |
| Referee, 2 min run | 43 ms |
| Referee, 5 min run (3 mods) | 82 ms (84 ms) |
| Referee, 10 min run | 147 ms |
| Referee, 59 min run (the worst allowed) | about 750 ms, about 110 MB of process memory |
| Setting up a referee world | about 1 ms |
| Signing a course token over local HTTP (keep-alive, 64 at a time, load generator on the same machine) | about 19,000 a second |
| Room server: a static request while six one-hour replays verify | waits about 2.2 s |

**The hosted server, measured locally** (the same machine, Windows, the
server and the load generator sharing the CPU; 2 referee processes, both as
child processes and as the separate verifier service over a socket, with
rate limits lifted and `testRelaxLowerBound` on so that runs did not have to
be waited for):

| What | Measured |
|---|---|
| `GET /api/course`, 20,000 requests, 64 at a time | about 12,300 a second; p50 4.4 ms, p99 13 ms |
| `POST /api/submit`, 700 valid runs, 64 at a time | about 240 to 320 a second (each one waits for an fsync of the queue); p50 about 260 ms under that load |
| Queue full (`queue.max` 500) | the rest answered `503 busy` with `Retry-After: 60` at once; nothing lost, token not spent |
| Refereeing the queued 20 s runs | about 77 to 89 runs a second with 2 processes |
| `/health` while 700 submits arrive | p50 0.4 ms, p99 about 400 ms (requests wait their turn behind the submits) |
| Server memory | 48 MB at start, 60 to 68 MB under that load, flat |
| Referee service killed with 40 runs queued, back 4 s later | all 40 refereed; the server kept answering |

**On the real box, measured 17 Dec 2026** (Lightsail $7 plan: 2 vCPU,
1 GB, US East; Ubuntu 24.04, Node 22; the referee as its own service, 2
processes). `tools/loadtest.js` ran on the box against a throwaway copy of the
server (own data folder, random secret, no publishing, so the real board was
untouched), with **the rate limits as configured** and every virtual player on
its own address (`--fake-ips`):

    node tools/loadtest.js --url http://127.0.0.1:18790 --fake-ips --courses 5000 --runs 200 --run-seconds 10

| What | Measured on the box |
|---|---|
| `GET /api/course`, 5,000 requests, 64 at a time, 5,000 addresses | 951 handed out, then `429 rate` for the other 4,049: the global course bucket (`courseGlobal`, burst 600 + 12,000 a minute) did its job. The answers it gave took p50 25 ms, p99 104 ms (2,817 answers a second, load generator on the same box) |
| `POST /api/submit`, 200 bot runs of about 10 s from 200 addresses, all at once | 64 `202 received`, 136 `429 rate` (the global submit bucket: `submitGlobal`, burst 60 + 1,200 a minute, so at most 20 a second sustained). p50 33 ms, p99 250 ms |
| Refereeing those 64 | all done 2.4 s after the first submit (polled once a second, so at least 27 a second): 63 accepted, 1 `no-change` (verified, but the board had filled past it while it waited) |
| `/health` meanwhile | p50 1.1 ms, p99 82 ms |
| Through Cloudflare from one address (a PC, 200 courses, 16 at a time) | 52 answered, then Cloudflare's `api: flood` rule answered 429 for 10 s; open again after it |

What that means: **the front door, not the referee, is the limit.** The box
takes at most about 20 runs a second (burst 60) and referees short runs faster
than that, so the queue cannot build up from short runs; longer runs cost more
(a 2-minute run is about 3 times a 30-second one, *Referee* rows above), so a
crowd of long runs is what would make `oldestWaitSec` grow. The first-hour
estimate below (about 7 submissions a second) is well inside it. Not measured:
the box with its CPU credits used up (burstable: expect several times slower),
and many minutes of sustained load.

### A front page, worked through

Assume 100,000 visitors over 24 hours, 18 % in the busiest hour (about 5 new
visitors a second), 6 runs each, empty boards in the first hour (so most runs
qualify) and 1 in 4 qualifying runs handed in.

| Flow | Peak | First bottleneck | What players see |
|---|---|---|---|
| Page files (Cloudflare static assets, GO-LIVE.md) | about 150 requests/s, about 4.5 GB in that hour (a first visit to `/play/` is about 0.25 MB compressed, December 2026) | none: static asset requests are free and unlimited | nothing (on GitHub Pages alone this would be its unpublished rate limit and the 100 GB/month soft limit: about 4 such days) |
| Course tokens (hosted) | about 30/s | none | nothing |
| Submissions, hosted, first hour | about 7/s | verification CPU, then CPU credits | "received, refereed shortly" waits grow |
| Submissions, hosted, once boards fill | well under 1/s | none | nothing |
| Submissions, GitHub issues | far above 240 an hour | the referee's 40 issues a round | hours of waiting on day one |

### Levers, most effective first

1. Only runs that would make a board can be handed in (already so), and the
   gate can be raised under load.
2. Ranked is on by default (courses are cheap: an HMAC, nothing stored), but a
   player who switches it off asks for none, and `"rankedDefault":
   false` turns it off for everyone who never chose. The count of games and
   jumps (at most 3 tiny requests a minute per player) stops with `"counts": false`.
3. Hosted: accept now, referee within a minute, from a persistent queue; a
   pool of verifiers sized to cores and memory.
4. Cheapest checks first (shape, token, freshness, ban, would it qualify,
   duplicate), verification last.
5. Clients back off (exponential, with jitter, a retry budget of 3) and keep a
   pending submission in `localStorage`.
6. The switches above, and a static "the leaderboard is resting" notice.

Not worth it: pre-computing course layouts (a token costs microseconds, and a
fixed pool of courses can be learned) and fighting "course shopping" (asking
for many courses and playing only easy ones): for an imperfect player the
course barely predicts the score (measured correlation between two attempts on
one course: about 0.0 to 0.03), so a modest limit on course requests is
plenty.
