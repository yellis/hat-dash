# Security review, December 2026

Before launch, Hat Dash had a red-team pass: somebody whose job for a day was
to forge scores, break the referee, crash the servers and embarrass the site.
This is the honest summary: what was tried, what was found and fixed, and what
is still true and why. Finding something new is welcome: see
[CHEATING.md](../CHEATING.md).

## What was tested

- **The referee** (`tools/verify.js`, `play/js/sim.js`): malformed and edge-case
  replay codes (leading zeros, huge numbers, inputs after the end, same-tick
  inputs, whitespace, alternative encodings of one run), every mod and every
  pair and triple of ranked mods, worst-case length (one hour of the densest
  input), and whether one verification can affect the next.
- **Browser vs referee**: about 11,000 runs played in long-lived simulated
  "pages" (random key and touch events between ticks, key repeat, two-finger
  touches, pauses, hidden tabs, restarts, every cosmetic mod including the
  secret doors) whose every run was re-verified from scratch; plus a pass over
  the engine for anything that could differ between browsers.
- **The GitHub-issue leaderboard** (`tools/leaderboard.js`, the workflows):
  injection through issue text and logins, mention spam, regex denial of
  service, duplicate detection, strikes, penalty box and ban list, workflow
  permissions and what a malicious mod could do in CI.
- **The room server** (`tools/server.js`) over HTTP: path tricks, Windows
  quirks, malformed JSON, rate limits, concurrency, slow and large requests.
- **The site**: every URL parameter, everything rendered from `scores.json`,
  `mods/index.json`, `localStorage` and the Stack Exchange API, links, the
  ghost worker, the wardrobe's shareable links, and what a merged mod can reach.

## Found and fixed

| Finding | Severity | Fix |
|---|---|---|
| With `chaos` + `crescendo`, an honest run could fail the referee (and earn a strike): a jump that ended the run (the 2020 "jumping too fast" check, which ran even with the checks off) was not written into the replay; and crescendo's gaps leaked from one run into the next. | High | The input is logged before it takes effect; that check now only runs with the 2020 checks on; every run starts from the same horizon gaps. The selftest plays every pair and triple of ranked mods. |
| The issue referee cut replay codes off at 12,000 inputs (runs of about 30+ minutes), and then struck the honest player for the shortened replay. | High | The code is found loosely and judged by the decoder; a code that looks cut short or broken across lines is "damaged, copy it again", never a strike. |
| `{"name": {"toString": 1}}` crashed the room server. | High (room mode) | Type checks, error handling, and a server that logs rather than dies. |
| Mods run in the referee in a Node VM context that shared `Math`, `JSON` and `console` with the referee: a mod could change later verifications, or reach `process` (and so the workflow's write token). | Medium | Each referee world has its own built-ins and holds no object from the referee process; a regression test checks both. The workflow now referees with no token at all (below). |
| The leaderboard workflow ran game code with a token that could push to `main`. | Medium | Two jobs: the referee job (no write permission, no token, no saved credentials) hands its results to an apply job that never runs game code and checks what it is handed. Actions are pinned to commit SHAs; the test workflow has a read-only token. |
| On Windows, the room server served `.git` and other dotfiles through 8.3 short names (`/GIT~1/config`). | Medium (room mode) | Only an allowlist of top-level folders is served; no `~` or `:` in paths; the real path is checked too. |
| `?api=//2130706433` (a protocol-relative URL: 127.0.0.1) pointed the page's leaderboard at another host. | Medium | Only same-origin paths are accepted. |
| Flipping a replay's touch flag made it a "new" run (a stolen challenge link could be handed in again), and touch runs (no low pennants) shared the keyboard boards. | Medium | The run id ignores the flag; touch runs have boards of their own (`classic@touch`). |
| A login called `constructor` could never collect a strike (it found `Object.prototype.constructor` in the strikes map). | Low | Prototype-free maps. |
| A damaged `scores.json` was silently read as empty and then saved over. | Medium | Reading fails closed; writes are atomic (temporary file, then rename). Same for `banned.json`. |
| Room mode: anybody could type a victim's name three times and put them in the penalty box; the rate limit was trivially rotated round (and cleared itself at 5,000 addresses); JSON came in as any content type. | Medium (room mode) | Strikes are off in room mode by default; per-/64 limits with least-recently-used eviction; JSON only; `nosniff` and cache headers. |
| Internal error text could end up in a public issue comment. | Low | Logged, not posted. Bot comments cannot mention anyone. |
| Corrupt or old `localStorage` could stop the page from starting. | Low | Stored data is checked for shape before use. |

Also added: a Content-Security-Policy on every page (`<meta>`, since GitHub
Pages cannot send headers) that allows scripts, styles, workers and
connections only from the site itself (plus the Stack Exchange API on the
wardrobe page); styles that used to be injected as `<style>` elements are now
constructed stylesheets or files. And `CODEOWNERS` asks for the owner's
review of `mods/`, `play/js/`, `tools/` and `.github/`.

Tried and held: XSS through any rendered data (everything is set with
`textContent`); shell or markdown injection through issues; ReDoS (the worst
adversarial 100 KB body takes under half a millisecond); cross-browser
floating point (the simulation uses only `+ - * /`, `floor`, `ceil`, `round`,
`min`, `max`, `abs` and `imul`, which every engine must compute identically;
the mod check now flags `sin`, `pow` and friends in gameplay code); path
traversal by encoding, backslashes, NUL, device names and UNC paths;
concurrent submissions (no corruption); state leaking between runs in one tab
(beyond the crescendo case above).

## What remains, and why

- **A replay proves a run is possible, not that a person played it.** A bot's
  replay, with the `autopilot` name removed, verifies as a classic run. On the
  GitHub-issue board there is no defence; the hosted board's freshness rules
  force a bot to play in real time, and nothing stops a real-time bot.
- **The daily course can be practised in advance** on the GitHub-issue board:
  its seed is a public hash of the date.
- **The mod scan is a tripwire.** `tools/check-mods.js` catches the obvious and
  the lazy; a determined author can get round any regular expression. What
  protects players is a maintainer reading every line of every mod.
- **A VM context is not a sandbox.** The referee's worlds no longer share
  anything with the referee process, and the workflow referees without a
  token, but a merged malicious mod could still write a wrong (well-formed)
  `scores.json`.
- **Shared origin.** On `user.github.io/hat-dash/`, every other project page of
  the same GitHub user shares the origin, so they share `localStorage` and the
  CSP's `'self'`. A custom domain gives Hat Dash an origin of its own.
- **CSP limits.** A meta-tag CSP cannot stop framing (`frame-ancestors`) and
  cannot stop a script from the site itself from navigating the page away.
- **Sound on older Safari / iOS.** The sounds are Ogg Vorbis (as in 2020);
  browsers that cannot decode Vorbis play silently. Re-encoding them (AAC or
  MP3) would fix it; nothing else depends on it.
- **Room mode blocks while it verifies** (about a second for a one-hour replay
  on a fast machine). Fine for a room; the hosted server verifies off the main
  thread.

## Second pass: the hosted leaderboard

The hosted server (`tools/hosted/`, `deploy/`, `play/js/hosted.js`) was then
attacked locally: forged, reused and racing course tokens, freshness at both
edges and across UTC midnight, rate limits and IPv6 grouping, spoofed client
addresses, origin tricks, path tricks, the admin port, malformed bodies, a
crash between answering and saving, the referee dying mid-burst, a full
queue, and a load test.

Held: forged tokens (seed, time, mode, signature, extra or prototype keys)
are refused; a token is spent once even with 30 submissions racing for it; a
run that arrives sooner than it could have been played is refused, and a
token issued just before midnight still counts for that day's board; spoofed
`X-Real-IP` / `X-Forwarded-For` / `CF-Connecting-IP` are ignored unless they
come from the configured proxy (Caddy overwrites `X-Real-IP` and, behind
Cloudflare, believes `CF-Connecting-IP` only from Cloudflare's ranges, and the
firewall lets only Cloudflare in); origins are matched exactly (`null`,
suffixes, prefixes, case, trailing slash refused); the server serves no files
and refuses `..`, `//`, `%`, `~`, `:` and backslashes before routing;
receipts are 80 random bits; the published `scores.json` is built field by
field from an allowlist; every rendered server message goes through
`textContent`; no token or device id goes into a challenge link.

| Finding | Severity | Fix |
|---|---|---|
| The referee ran as child processes of the server, as the same user: code escaping the `vm` could read the server's `/proc/<pid>/environ` (the secret), the data and the deploy key, and use the network. | High (needs a vm escape) | The referee is a service of its own (`tools/hosted/verifier.js`, `deploy/hatdash-verifier.{socket,service}`): a throwaway user, no network, no view of `/etc/hatdash`, `/var/lib/hatdash` or the server's processes, read-only file system; reached over a socket only the server's user can open. The server also removes the secret from its `process.env` at start. Escaped code can now only answer wrongly. |
| A crash (or kill) between answering "received" and the next save of `board.json` un-spent that run's token: the same course could then be handed in again with a different run. | Medium | The spent token is written with the queue entry (synced before the answer) and restored from the queue at start. Tested with SIGKILL. |
| A shadowed (held-back) player could tell: a slightly worse second run was "received" where an accepted player is told "not a new best". | Medium | A shadowed run counts as that player's best when deciding. (The public board not showing the run remains a slower tell.) |
| The admin port accepted requests from a browser page on the same machine if it ever learned the token. | Low | It refuses anything carrying `Origin` or `Sec-Fetch-Mode`, and requires an `x-hatdash-admin` header (which needs a CORS preflight that port never answers). |
| A full disk while queueing a run spent the token and answered 500. | Low | The token is given back and the answer is 503 "busy". |
| The referee service restarting failed the runs in flight after two tries. | Low | Those runs wait in the queue for it instead. |
| The page could wait for ever on a request that hangs (no new courses for the rest of the visit). | Low | Every request to the server has a time limit (10 to 20 s). |
| `trustProxy: "cloudflare"` behind the shipped Caddyfile, or `trustProxy` off behind any proxy, puts every player behind one address and one rate limit. | Medium (misconfiguration) | `--check-config` warns about both; the example config uses `x-real-ip`. |
| `setup.sh`: ufw would lock out an `sshd` on another port; the health check gave up after 2 s; automatic security updates were assumed. | Low | It opens the configured SSH port, retries the health check for 20 s, and switches unattended upgrades on. |

What remains: a real-time bot cannot be told from a person; a device id is
made by the player's browser, so bans and the penalty box can be dodged by
clearing storage, and anyone can type anyone's display name; a run missing
from the public board is itself a sign of shadowing; the secret, if it leaks,
reverses address hashes for IPv4 (they rotate daily) and signs courses.
Only a deployment can confirm: the systemd sandboxing (the units are written
for Ubuntu's systemd but were not started here), Caddy and Cloudflare header
handling end to end, the firewall, and the numbers in
[RUNBOOK.md](RUNBOOK.md) on the real instance.

### Profile links

The hosted board lets a player put a profile link next to their name. A free
link on a public board is an invitation: spam, phishing, malware, a
`javascript:` link, a link that looks like one site and goes to another. So
the board takes no free links at all.

- **Only a fixed list of profile pages.** GitHub (`github.com/<user>`), LinkedIn
  (`linkedin.com/in/<name>`), Stack Overflow and Stack Exchange
  (`<site>/users/<id>`), and since December 2026 GitLab, Bluesky, X, YouTube,
  Twitch, Instagram and Mastodon. Mastodon is the one where the host is the
  player's choice, so only the instances listed in `play/js/links.js` are
  taken: any other host would be a free link. The full table is in
  docs/LEADERBOARD.md. The host must be exactly one of those sites or its own
  subdomains: `github.com.evil.com`, `evil.com/github.com/x` and look-alike
  names are refused. GitHub pages that are not people (`/login`,
  `/settings` ...) are refused too.
- **Rebuilt, not passed through.** The server never stores what the player
  typed. It keeps only a user name or a number from the matching parts and
  writes the link out itself: https, the canonical host, no port, no user name
  or password, no query, no `#fragment`. Quotes, angle brackets, spaces,
  backslashes and anything outside printable ASCII are refused before parsing.
  The same file (`play/js/links.js`) runs on the page and on the server.
- **Checked again on the way out.** `publicView` publishes a row's link only
  if it is already in that rebuilt form, so a hand-edited or damaged
  `board.json` cannot put another link on the board.
- **On the page:** `rel="nofollow ugc noopener noreferrer"`, so the board
  passes no search ranking (no reason to spam it for SEO) and the profile
  page gets no handle on the board's tab and no referrer.
- **Moderation.** `switches.links: false` turns every link off at once,
  without a restart; runs are still taken. `server-admin.js unlink id <id>`
  (or `unlink name <name>`) takes a player's link off their rows;
  `server-admin.js ban link <link>` refuses that link from then on and takes
  it off every row. A bad or banned link is refused before the course token
  is spent, so the player can send the same run again without it.

What remains: a profile page itself can hold anything its owner writes,
including links elsewhere; the board vouches only for which site it is on.
Anyone can link someone else's profile and pass as them, just as anyone can
type anyone's display name. The answer to both is the same as for names:
`unlink`, and `ban link` if it comes back.
