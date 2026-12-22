# Going live

The plan for putting Hat Dash on the internet: where it is hosted, the
domain, a password-protected preview for friends, the leaderboard on launch
day, and the Cloudflare settings that keep a Hacker News spike harmless. What
to watch and which switch to flip on the day: [RUNBOOK.md](RUNBOOK.md).

Prices and limits were checked on **6 December 2026** on the pages cited in
[Sources](#sources). Where a number could not be confirmed on an official
page, it says so.

## The decisions

| | Decision | Cost |
|---|---|---|
| **Static site** | **Cloudflare Workers static assets**, assets only (no script runs), deployed from the private repository. Not GitHub Pages. | $0, unlimited requests and bandwidth |
| **Domain** | **`hat-dash.com`, bought 17 Dec 2026 at Porkbun**, DNS on Cloudflare (a free zone in the same account; nameservers moved). The site lives only at `https://hat-dash.com/`, forever; `www.` redirects there. Until **Mon 21 Dec 12:00 UTC** it shows a countdown, with the real site behind a password ([section 2](#set-up-what-was-done-17-dec-2026)). | Porkbun's yearly price |
| **Private preview** | A second Worker, **live since 15 Dec at `hat-dash-preview.yellis.workers.dev`**, with **HTTP Basic Auth** (any user name, one shared password in an encrypted secret), and the real leaderboard run from the owner's PC through a free tunnel (section 3). [deploy/preview/](../deploy/preview/). Different origin from the real site; it stays afterwards as a password-protected staging copy. | $0 |
| **Leaderboard on launch day** | **Hosted mode on one fixed-price Lightsail box behind Cloudflare**, if the rehearsal on the real box passes by L−3; otherwise launch with **no global board** and switch hosted mode on later (nothing breaks either way). The GitHub-issue referee stays off. **Built 17 Dec** (section 4, *What was built*): `api.hat-dash.com`, board at `board.hat-dash.com`, the preview plays against it. | $7 a month while it runs |
| **Worst case if it goes viral** | Static site: $0 (no metered product is subscribed). Domain: fixed. Lightsail: $7 plus outbound transfer above 2 TB at about $0.09/GB, which a box answering 1 KB through a Cloudflare-only firewall cannot plausibly reach. | bounded |

Never subscribe to Workers Paid for this project. Everything above works on
the free plan, and a free account has nothing to bill.

L is the launch day: the talk and the Show HN post. This plan assumes
**L = Tuesday 22 December 2026**; shift every date if it is not.

---

## 1. Where the static site lives

### What a visit costs (measured from the repository today)

A first visit to `/play/` loads 24 files: the page with its inline sounds,
3 stylesheets, 10 scripts, `wardrobe/hats.js`, the manifest, `mods/index.json`
and the three default mods (`time-machine`, `secret-doors`, `treats`), the
sprite and favicon, `scores.json`, and after the first run the ghost worker.

| | Raw | Compressed (gzip -6) |
|---|---:|---:|
| `/play/`, first visit, 24 files | 750 KB | **≈ 231 KB** (+ ≈ 12 KB of headers) |
| the landing page `/`, 5 files | 22 KB | ≈ 9 KB |

The biggest pieces: `mods/secret-doors.js` 27 KB, `engine.js` 25 KB, the
sprite 22 KB, `wardrobe/hats.js` 21 KB, `mods/time-machine.js` 20 KB. (The
numbers in LEADERBOARD.md, 122 KB, are from before Through the years became
the default look.) Return visits revalidate every file (304s, a few hundred
bytes each).

**100,000 players in a day**: 100,000 × ≈ 0.25 MB ≈ **25 GB a day**. The
busiest hour (18 %): 18,000 visitors, 5 a second, about 150 requests a
second, 4.5 GB.

### The options, for this project

| | GitHub Pages alone | GitHub Pages behind Cloudflare | **Cloudflare Workers static assets** | Cloudflare Pages |
|---|---|---|---|---|
| Bandwidth | soft limit **100 GB a month** [gh-limits]: four such days | Cloudflare caches what it is told to; Pages still sees misses and every revalidation | **static asset requests are free and unlimited** [cf-sa] | same, free and unlimited |
| Rate limit | unpublished; answers 429 [gh-limits] | as left | none for static assets | none for static assets |
| Repository private until launch | **no**: Free accounts publish Pages from public repositories only; private publishing needs Enterprise Cloud [gh-plans] | no | **yes** | yes |
| Real headers (CSP `frame-ancestors`, nosniff) | no | with Transform Rules | **`_headers` file** [cf-headers] | `_headers` file |
| Needs a domain | no | **yes** | no (`*.workers.dev`), yes for the final site (below) | no (`*.pages.dev`); a subdomain on outside DNS can CNAME to it |
| Deploys | push to `main`; 10 builds an hour soft limit | same | `npx wrangler deploy` or Workers Builds on push: 3,000 build minutes a month free [cf-builds] | Git integration, 500 builds a month [cf-pages-limits] |
| File limits vs this repo (65 files, 1.9 MB uploaded) | 1 GB site | same | 20,000 files, 25 MiB each [cf-limits] | 20,000 files, 25 MiB each [cf-pages-limits] |
| Fits a password-protected preview | no | no | **yes**, a separate Worker with the same files | yes, but a root `functions/` folder runs on production too |

**Recommendation: Cloudflare Workers static assets.** Free with no request or
bandwidth limit, real headers, deploys from a private repository, and the
same files and format as a preview Worker. It is also the product Cloudflare
now points new static sites to. Cloudflare Pages would work too; it lost on
one detail: its `functions/` folder is picked up by every deployment of the
project, so a password function for the preview would also sit in front of
production (and count every production request against the free 100,000 a
day). With Workers, production is a Worker with **no script at all**
(`wrangler.jsonc` at the repository root) and the preview is a second Worker
with a script (`deploy/preview/wrangler.jsonc`).

GitHub Pages stays possible: nothing in the site depends on Cloudflare, and
the new files (`_headers`, `.assetsignore`, `wrangler.jsonc`, `robots.txt`)
are inert there. But **do not turn on GitHub Pages for this repository**: it
would be a second origin with its own storage.

### What is in the repository for it

| File | What it does |
|---|---|
| `wrangler.jsonc` | Production: Worker `hat-dash`, assets only, from the repository root, at the custom domain `hat-dash.com` (`workers_dev: false`: no other address). This is what runs from launch on. |
| `deploy/soon/` | Production **until launch**: the same Worker name and route, with a script in front: a countdown for everybody, the real site behind a password (section 2). Opens by itself at Mon 21 Dec 12:00 UTC; then `wrangler.jsonc` goes back on. |
| `.assetsignore` | What is not uploaded: `.git`, `.github`, `deploy/`, `docs/`, `tools/`, Markdown, config. The upload is the 65 files the site uses (checked with `git ls-files -i --exclude-from=.assetsignore`), the same set `tools/server.js` serves. |
| `_headers` | `Content-Security-Policy: frame-ancestors 'none'`, `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy`, `Permissions-Policy`, HSTS (six months, no `includeSubDomains`), and `Cache-Control: public, max-age=0, must-revalidate, no-transform` (Cloudflare's default plus `no-transform`, so Cloudflare injects nothing into the pages; checked 17 Dec that the line replaces the default rather than adding to it). |
| `robots.txt` | Allow all (the preview serves its own `Disallow: /`). |
| `deploy/preview/` | The preview Worker, its config and its tests (section 3). |

Why the header CSP is so short: a header CSP and a meta CSP are both
enforced, so a full policy in two places would have to be kept identical by
hand, and a mismatch would silently break hosted mode's `connect-src`. The
meta tags stay the one place the policy lives; the header adds the one thing a
meta tag cannot say (`frame-ancestors`). Cache headers are left at
Cloudflare's default for assets, `public, max-age=0, must-revalidate` with an
ETag [cf-headers]: requests are free, so every visit revalidates and a deploy
reaches everybody at once; HTML and scripts can never disagree after an
engine change.

Checked in the site for the move: no path assumes `/hat-dash/`; the manifest's
`start_url` (`play/`) and `scope` (`./`) are relative to the manifest and
work at the root; `museum/` is a relative meta refresh and works anywhere;
there is no service worker. `.nojekyll` stays (harmless). `play/js/config.js`
is the same file in every environment; only hosted mode adds two hosts
(section 4).

---

## 2. The domain: how important

**Important, for one reason above all: the origin is where every player's
hats, bests, settings and ghosts live** (`localStorage` is per origin). Once
people have played on an address, moving the site to another address loses
all of it for everyone; there is no export. So the final address has to be
chosen before launch and kept forever, and an address you own is the only one
you can keep while changing everything behind it.

| | On a free `*.workers.dev` / `*.pages.dev` name | On your own domain |
|---|---|---|
| Players' progress if you ever change hosts | **lost**: the hostname belongs to the host (and the `workers.dev` part to your Cloudflare account's subdomain) | kept: change DNS, keep the origin |
| Its own origin (storage and CSP `'self'` not shared) | yes (unlike `user.github.io`) | yes |
| Cloudflare rules for a spike: WAF, rate limiting, cache rules, configuration rules | **no**: those are zone settings | yes |
| Cloudflare proxy in front of the Lightsail API (hide the box, absorb floods) and its HTTPS certificate | **no**: proxying needs a zone; so do Tunnel public hostnames and Workers custom domains [cf-custom-domains] | yes |
| A cached, Cloudflare-fronted host for `scores.json` | no | yes (`board.<domain>`) |
| Link previews (`og:image` must be absolute) | works with the long name | works, and reads better |
| Being shared out loud, on a slide, in a talk | `hat-dash.yellis.workers.dev` | `hat-dash.com` |
| HTTPS | yes | yes (Cloudflare issues it) |

Fine on a free name: the game itself, challenge links, share cards, the
preview.

**Which domain.** Cloudflare Registrar sells at cost with no markup
[cf-registrar]. Prices below are from a third-party tracker of Cloudflare's
prices updated 5 December 2026 [cfdomainpricing], **not confirmed on an
official Cloudflare page** (Cloudflare shows the price only in the dashboard
search; check it there before buying). Renewal is what matters:

| Name (available on 6 Dec 2026, by RDAP) | First year | Renewal | Notes |
|---|---:|---:|---|
| **`hat-dash.com`** | $10.46 | **$10.46** | matches the repository name; `.com` is flat-priced and trusted by office filters |
| `hatdash.org` | $8.50 | $11.20 | no hyphen; fits an open-source fan project |
| `hatdash.dev` | $8.20 | $12.20 | HTTPS-only by design |
| (`hatdash.com` is taken) | | | |
| `.link` $7.20, `.click` $10.20, `.fun`/`.site`/`.online` $4.99 then about $28–30 | | | cheap TLDs carry a spam reputation, and some jump at renewal: avoid |

**Recommendation: `hat-dash.com`, about $10.46 a year**, registered at
Cloudflare (the zone is set up with it; no nameserver changes). Tick
auto-renew. The site at the bare domain `https://hat-dash.com/`, the API (if
hosted) at `api.hat-dash.com`, the board at `board.hat-dash.com`.

**Or a subdomain of a domain you already own** (`hatdash.example.com`), $0
extra, if that domain's DNS can move to Cloudflare (a Workers custom domain
needs the whole zone on Cloudflare; partial "CNAME setup" is not on the free
plan). If its DNS must stay where it is, the subdomain can still point at a
**Cloudflare Pages** project by CNAME, but then the API cannot be proxied by
Cloudflare.

**The $0 fallback**: production on `hat-dash.<you>.workers.dev` (set
`"workers_dev": true` and no `routes` in `wrangler.jsonc`), no hosted
leaderboard, and accept that this address is the game's address forever. It
works; it gives up the spike controls and the option to move.

### Set up: what was done (17 Dec 2026)

- **Bought** `hat-dash.com` at **Porkbun** (not Cloudflare Registrar), so the
  zone was added to the Cloudflare account by hand (free plan) and Porkbun's
  four nameservers replaced with Cloudflare's two (`angelina`, `walt`
  .ns.cloudflare.com). DNSSEC was off at Porkbun, so nothing to undo there.
  The registry showed the change within minutes; the zone went Active the
  same evening. Renewal is Porkbun's: check auto-renew there.
- **Porkbun's records were not carried over**: Cloudflare's scan copied 10
  (parking `A` records, `*` and `www` CNAMEs, two `_acme-challenge`
  TXT, Porkbun email-forwarding `MX` and SPF); all deleted. No email at the
  domain (Cloudflare Email Routing, free, if ever wanted).
- **Zone settings** (section 5): SSL Full (strict), Always Use HTTPS, minimum
  TLS 1.2. The other switches in the dashboard had moved and were not all
  found; what matters about them is that nothing is injected, which is checked
  from outside instead (section 5). Cloudflare **Web Analytics was injecting
  its beacon** (only a browser sees it, not `curl`): turned off by the owner,
  and every answer now says `no-transform` as well.
- **`www.hat-dash.com`** → `https://hat-dash.com/` (301, path and query
  kept): a proxied `AAAA www 100::` record and the "Redirect from WWW to
  root" redirect rule.
- **The production Worker** (`wrangler.jsonc`, route `hat-dash.com`,
  custom domain) was deployed at 20:53 UTC and was **public, unannounced, for
  about 2½ minutes** (until 20:56 UTC): the owner then chose a countdown until
  launch instead. Anyone who came by in those minutes keeps what they saved.
- **Until launch, `deploy/soon/` runs at `hat-dash.com`**: every address
  shows a ticking clock to **Tuesday 22 December 2026, 12:00 UTC** (moved from Monday 21 on 20 Dec), with the
  Wardrobe's hats drifting behind it, the same Google Analytics question as the site (since 20 Dec; its
  visits show in GA under the page title "Hat Dash: opens ...", and
  `/privacy/` is open without the password), and "Have the password? Come in early" (`/enter`: Basic Auth,
  any user name, then a cookie `hatdash_early`, a digest of the password,
  for two weeks). With the password the whole real site is served, privately
  and noindex. `robots.txt` says `Disallow: /`. The password is the secret
  `PREVIEW_PASSWORD` of the Worker `hat-dash` (at least 12 characters;
  shorter ones are refused and `/enter` says so). What testers save there is
  on the real origin and carries over to launch.
- **At 12:00 UTC on Tuesday** the gate opens by itself (countdown pages reload
  into the site). The script still runs on every request then, and Worker
  requests are limited to 100,000 a day on the free plan, so **the same day**
  put the assets-only Worker back (`node tools/deploy.js prod`; RUNBOOK.md,
  *Deploying*).

To change the password: `npx wrangler@4 secret put PREVIEW_PASSWORD -c
deploy/soon/wrangler.jsonc` (from `../hatdash-deploy`). To change the
moment: `LAUNCH_AT` in `deploy/soon/worker.js` (a `LAUNCH_AT` variable on
the Worker overrides it), test, commit, redeploy.

---

## 3. The private preview

**What:** the whole site, behind a password prompt, at
`https://hat-dash-preview.<you>.workers.dev/`. Friends open the link, type any
user name and the password, and play. It is a separate Worker from
production, serving the same files, with `deploy/preview/worker.js` in front
of every request.

### How it works, and why this and not something else

| | **Basic Auth Worker (chosen)** | Cloudflare Access (one-time PIN to listed emails) | Unlisted URL, no password |
|---|---|---|---|
| What friends do | type one password, once per browser session | give you their email, then type a 6-digit code from an email each time the session expires | nothing |
| Private enough for "friends before launch" | yes | yes, better: per-person, revocable | no: hostnames leak through certificate logs and link previews |
| Cost | $0 | $0 (free Zero Trust plan, 50 users; from Cloudflare's own posts, not confirmed on a current pricing page) | $0 |
| Manifest and other credential-less fetches | open by an allowlist in the Worker | redirected to the login page unless bypassed | fine |

The owner asked for a simple password, and that is what this is. If you
would rather have names on it, Access is the upgrade (Zero Trust → Access →
Applications → Self-hosted, hostname `hat-dash-preview.<you>.workers.dev`,
policy "Emails: list", login method One-time PIN); the Worker can stay as a
second lock.

**What the Worker does** (`deploy/preview/worker.js`, no
dependencies):

- **Fails closed.** No `PREVIEW_PASSWORD` secret, or one under 12 characters,
  and the preview answers 503 to everything.
- **Constant-time check.** The given and expected passwords are hashed with
  SHA-256 and the 32-byte digests compared with a loop that always runs to
  the end. The user name is ignored.
- **Never in a URL.** Do not share `https://user:pass@…` links: browsers
  forward or log them, and **they break the game**: tested in Chrome, a page
  opened that way has the credentials in its base URL, and every relative
  `fetch` fails ("Request cannot be constructed from a URL that includes
  credentials"): no mods, no board.
- **Plain http** is redirected to https before a password is asked for.
- **`noindex`** on every answer (`X-Robots-Tag`), and `robots.txt` is
  `Disallow: /`. `Referrer-Policy: no-referrer`, so the preview's address does
  not reach GitHub or LinkedIn when a tester clicks out.
- **`Cache-Control: private, no-cache`**: no office proxy keeps a copy it
  could hand to someone without the password.
- **Open without the password, because browsers fetch them without
  credentials:** `/manifest.webmanifest` (a manifest is fetched with
  credentials "omit"; tested: a credential-less fetch of any other file gets
  401) and the icons it names, plus the favicon. Nothing else.
- Nothing is logged; Workers observability is off in its config.

**Tested** (`node deploy/preview/worker.test.mjs`, 19 tests including the leaderboard forwarding, also in CI):
no or wrong credentials → 401 with the Basic challenge and nothing served;
right password with any user name → the file with the preview headers;
passwords with colons and non-ASCII characters; malformed headers never throw;
missing or short password → 503 even for open paths; only the five listed
paths open (not lookalikes such as `/PLAY/img/icon-192.png` or
`//manifest.webmanifest`); http → https; 304s pass through. **And in a real
browser** (Chrome, through a local harness that runs the same `worker.js` in
front of the repository's files): after one login the page, all scripts, the
three default mods, `scores.json`, and the **ghost Web Worker** (`new
Worker('js/ghost-worker.js')` and its `importScripts`) all load with the
remembered credentials; a ghost replay played back to its score. Not tested
here: Cloudflare's own runtime (`npx wrangler dev` would have needed a
download), Safari and Firefox (do it on the preview; [MOBILE-CHECKLIST.md](MOBILE-CHECKLIST.md)).

**The CSP is unaffected**: the Worker serves the same pages with the same meta
tags and adds only `frame-ancestors 'none'`.

**Requests and the free limit.** Every preview request runs the Worker
(`run_worker_first`), so it counts against the free **100,000 requests a day**
[cf-limits]. A first visit is about 25 requests, plus a silent 401-and-retry
for the few files outside `/play/` (Chrome sends credentials pre-emptively
only below the path where it first asked): call it 35. That is about 3,000
page loads a day, far beyond what friends will do. Past the limit, requests
that must run the Worker get **429, not the files** [cf-sa]: it fails closed.

**Brute force.** Basic Auth has no lockout. It does not need one with a good
password: use four random words (about 51 bits), and even if someone spent the
whole daily quota guessing (100,000 a day) it would take billions of days.
What a guesser *can* do is use up the day's 100,000 requests and close the
preview until midnight UTC. That costs nothing. Accept it.

**A different origin from the real site, on purpose.** Preview progress (hats,
bests) stays on the preview and does not come along to `hat-dash.com`.
Decided this way because the preview runs code still being fixed (an engine
change can invalidate old replays and ghosts), because launch day should
start every player, friends included, from the same clean slate, and because
the preview can then live on as a staging copy behind its password. Tell
testers so.

**GitHub links on the pages** (licence, docs, "Break it") go to the private
repository and 404 for testers until the repository is public. Tell them.

### Bringing it up: what was done (15 Dec 2026)

**Live:** <https://hat-dash-preview.yellis.workers.dev/>, on the free plan of
the owner's Cloudflare account, password set, leaderboard connected (below).

1. **Cloudflare account** (owner, free) with the `workers.dev` subdomain
   `yellis`; `npx wrangler login` done on the owner's PC (Wrangler 4, fetched
   by `npx`; nothing installed in the repository).
2. **A clean checkout to deploy from**, outside Dropbox, so half-finished
   edits by other sessions are not what friends see. `main` is checked out in
   the working folder, so this one is detached:

        git worktree add --detach ../hatdash-deploy main
        git -C ../hatdash-deploy checkout --detach main     # before each deploy: the latest main

3. **Deploy** (from that checkout; about 15 seconds, 70 files):

        cd ../hatdash-deploy
        npx wrangler@4 deploy -c deploy/preview/wrangler.jsonc

4. **Password** (owner types it; it is never in a file, a chat or a URL):

        npx wrangler@4 secret put PREVIEW_PASSWORD -c deploy/preview/wrangler.jsonc

5. **Checked from outside, without the password** (curl, 15 Dec): every page,
   script, mod, image (including `play/img/social-card.png`), `scores.json`,
   `/docs/…`, `/.git/config`, `/play/api/scores` and a `POST
   /play/api/submit` answer **401** with `WWW-Authenticate: Basic`; a wrong
   password 401; `http://` → 301 to https; `robots.txt` → `Disallow: /`;
   open, as designed: `/manifest.webmanifest`, the three icons and the
   favicon. Right after a secret change a few edges answer 503 "closed" for
   some seconds: also closed, nothing leaks.
6. **Checked with the password** (Chrome, signed in, 15 Dec): the game loads
   and plays; a ranked run was refereed and shown on the board; a tampered
   code (score ×10) was refused ("score is 45, code says 450"); a challenge
   link (`?race=…&from=…`) opens as a race with the banner; no console errors.
7. **Share** the link and the password **separately**. Tell testers: any user
   name; GitHub links 404 until the repository is public; progress here does
   not carry over to the real site; link previews show no card (below).

**Link previews do not work for preview links.** A chat app's preview fetcher
has no password, so it gets the 401 and shows a bare link. That is the price
of the password, not a bug; `og:image` is absolute on `https://hat-dash.com/`
(since 17 Dec) and is checked there at launch.

Redeploying after fixes: automatic since 18 Dec. Every push to `main` whose
Tests pass goes to the preview (`.github/workflows/deploy.yml`, which runs
`tools/deploy.js`); by hand, `node tools/deploy.js preview`. RUNBOOK.md,
*Deploying*, has the whole story. Cloudflare's Workers Builds is not used.

### The preview's leaderboard ($0, from the owner's PC)

**Retired 17 Dec.** The preview now uses the Lightsail box like the real
site: `config.js` names `api.hat-dash.com`, the box allows the preview's
origin, and `BOARD_ORIGIN` was deleted from the preview Worker (forwarding
through the Worker would have made every friend one address to the box's
per-address limits). The script and the Worker's forwarding stay in the
repository for a future rehearsal without a box; what follows is how it worked.

The preview talks to the real hosted server (`tools/hosted/server.js`, the
same referee and board as launch day), run on the owner's PC instead of a
rented box. Chosen on 15 Dec for $0 while friends test; launch day still uses
Lightsail (section 4).

    node ../hatdash-deploy/deploy/preview/board-on-pc.mjs

in a terminal that stays open (Ctrl-C stops it). It starts the server on
`127.0.0.1:18790`, a free **Cloudflare quick tunnel** to it (`cloudflared`,
installed with `winget install --id Cloudflare.cloudflared`; no account), and
stores the tunnel's random `https://….trycloudflare.com` address as the
preview Worker's `BOARD_ORIGIN` secret. If the tunnel fails or drops it starts
a new one (a new address) and updates the secret. Data, the server's HMAC
secret and the log: `%LOCALAPPDATA%\hatdash-preview-board\` (outside the
repository and Dropbox).

How the page reaches it (`deploy/preview/worker.js`, tested in
`worker.test.mjs`): with `BOARD_ORIGIN` set, the Worker appends `api` and
`leaderboardUrl` to `/play/js/config.js`, both on the preview's own origin
(`/play/api`), so the page's CSP needs no change; `/play/api/(course|submit|
scores|result/…)` is forwarded to the server **after** the password check,
with an `Origin` (browsers omit it on same-origin GETs) and the player's
address as `X-Real-IP` (the server runs with `trustProxy: "x-real-ip"`), and
never the `Authorization` header. `play/js/hosted.js` now sends credentials
to its own origin only (`same-origin`), which changes nothing for a
cross-origin API at launch.

Checked (15 Dec): the per-address limits see each player's own address
(`/play/api/scores` gives 429 with `retry-after` after its burst of 10).
Admin on the PC (stats, audit, unban), with the same environment the script
sets:

    $env:HATDASH_SECRET = Get-Content $env:LOCALAPPDATA\hatdash-preview-board\secret
    $env:HATDASH_ADMIN_PORT = '18791'; $env:HATDASH_DATA_DIR = "$env:LOCALAPPDATA\hatdash-preview-board\data"
    node ../hatdash-deploy/tools/server-admin.js stats

**Limits of this arrangement** (fine for friends, not for launch):

- The board is up only while the PC is on and the script runs; otherwise
  ranked runs say "offline" and everything else works.
- A page opened before the board was connected has no leaderboard: reload.
- A **new tunnel address takes about 5 minutes** to answer after cloudflared
  connects (measured 15 Dec: Cloudflare answers 530, error 1016, until then),
  so every restart of the script costs a few minutes of "offline". Leave it
  running.
- Quick tunnels have no uptime promise, and Cloudflare answers **429** to
  quick tunnels requested too often (hit on 15 Dec after a few restarts);
  the script waits and retries. This network blocks QUIC, so the tunnel runs
  over HTTP/2 (`--protocol http2`).
- The random tunnel address is only in a Worker secret, but anyone who learnt
  it could reach the API without the preview password (with a forged
  `Origin`). It is the same API strangers will use at launch, guarded by its
  own tokens, limits and referee; restart the script for a new address.
- Not published to GitHub Pages (`publish.repoPath` unset); the board is read
  live from `/play/api/scores`.
- The referee runs as child processes of the same user (`verify.socket`
  unset): fine on a PC for friends, not the launch setup.

### Rotate the password (1 minute)

    npx wrangler@4 secret put PREVIEW_PASSWORD -c deploy/preview/wrangler.jsonc

Effective within seconds. Anyone with the old one gets the prompt again. Do it
if the password leaks, or once after launch (when the preview becomes staging).

### Close it, or remove it (tear-down)

- **The PC leaderboard** was disconnected on 17 Dec (script stopped,
  `BOARD_ORIGIN` deleted). Its data is still in
  `%LOCALAPPDATA%\hatdash-preview-board\`; delete the folder to wipe it.
- **Close at once, keep everything:** `npx wrangler@4 secret delete PREVIEW_PASSWORD -c deploy/preview/wrangler.jsonc` (503 for everyone). Put a password back to reopen.
- **Remove the preview:** `npx wrangler@4 delete -c deploy/preview/wrangler.jsonc`, or Workers & Pages → hat-dash-preview → Settings → Delete. Then `git worktree remove ../hatdash-deploy` and, if unwanted, `winget uninstall Cloudflare.cloudflared`.
- **At launch:** nothing to switch off. Production never had a password; it is
  a different Worker, and it never runs `worker.js` or the forwarding. The
  preview stays as password-protected staging (rotate the password at launch)
  and keeps using the box: remove it from `allowedOrigins` at L−1 if staging
  should not submit to the public board.

### How the public launch differs from the preview

| | Preview (now) | Launch |
|---|---|---|
| Address | `hat-dash-preview.yellis.workers.dev` | `https://hat-dash.com/`, production Worker in `wrangler.jsonc` (a countdown in front until Tue 22 Dec 12:00 UTC: `deploy/soon/`) |
| Password | yes, Basic Auth Worker | none; no script runs |
| Leaderboard server | Lightsail (`api.hat-dash.com`), since 17 Dec; before that the owner's PC | the same box |
| How the page finds it | `config.js` + `connect-src` in `play/index.html` (the same files) | the same |
| Board file | published `scores.json` at `board.hat-dash.com`, cached | the same (wiped at L−1) |
| Link previews | none (401) | absolute `og:image` on the domain |
| Players' progress | stays on the preview origin | starts fresh on the domain |


---

## 4. The leaderboard at launch

| | (a) No global board | (b) GitHub-issue referee | (c) **Hosted, Lightsail** | (d) Hosted on Cloudflare's free tier |
|---|---|---|---|---|
| Monthly cost | $0 | $0 once public | **$7** (2 vCPU, 1 GB, 2 TB transfer [lightsail]) | $0 is impossible (below); Workers Paid $5 + usage |
| At 100,000 players | nothing to fail | at most 40 issues a round, 240 an hour: **hours of waiting on day one**, the issue tracker flooded, and each referee commit is a redeploy of the site (up to 144 a day) | Ranked is opt-in and only qualifying runs are sent: about 7 a second at the first-hour peak (RUNBOOK.md), refereed from a persistent queue; switches degrade it gracefully; the game never depends on it | — |
| Players need | nothing | a GitHub account | a typed name | — |
| What it proves | runs are still verifiable (replay codes, challenge links) | runs are possible | runs are possible **and** played in real time on a server-issued course | — |
| Runaway bill | impossible | impossible | **fixed price**; see the worst case below | possible beyond the spending limit's reach |

**Why not (d), Cloudflare instead of Lightsail.** Three reasons, in order:

1. **CPU.** The Workers free plan allows **10 ms of CPU per request**
   [cf-limits]. Refereeing a 30-second run takes 16 ms and a 2-minute run
   43 ms on an i9 (RUNBOOK.md); a Worker's CPU will not be faster. The free
   plan cannot referee runs at all.
2. **The bill.** Workers Paid is $5 a month with 10 million requests and 30
   million CPU-ms included, then $0.30 per million requests and $0.02 per
   million CPU-ms [cf-pricing]. A launch day would fit (150,000 submissions ×
   about 50 ms ≈ 7.5 million CPU-ms). Overage is not open-ended any more:
   there is a **spending limit** (Billing → Spend Management) that blocks new
   Worker invocations at a threshold [cf-spend]. But it is "not an exact
   maximum" (usage keeps running while it catches up), it does not cover
   Durable Objects, KV or R2 (the token store and board would live there),
   and when it trips it stops **every** Worker on the account. That is close
   to, not the same as, "cannot produce a runaway bill".
3. **The code.** `tools/verify.js` loads the engine and every mod into
   `node:vm` contexts from source text. Workers do not allow code from strings
   (`eval`, `new Function`, `vm`), so the referee would have to be rebuilt as a
   bundle, losing the per-run world isolation the security review relies on,
   and the server (`fs`, child processes, a unix socket, `git push`) rewritten.

Free-tier storage would have been enough (D1: 5 million rows read and 100,000
written a day; Durable Objects: 100,000 requests a day [cf-pricing]); CPU and
the rewrite are what rule it out. Revisit if the board outlives the launch.

**Decision: (c) on launch day, gated.** The leaderboard is the story of this
project (a score nobody has to take on trust, and a crowd invited to break
it), hosted mode is the version built for strangers at scale (red-teamed three
times), and its price is fixed. The gate: **by L−3 the box passes the load
test in RUNBOOK.md and the friends' rehearsal**. If not, launch with (a) and
switch (c) on when ready. Either way:

- **(b) stays off** (`LEADERBOARD=off` and `issueSubmissions: false`, as now).
  It is a fine $0 board for a quiet season later, but not for a front page,
  and with the site on Cloudflare each referee commit would also be a site
  deploy (144 a day can exceed the free 3,000 build minutes a month
  [cf-builds]); if it is ever wanted, publish `scores.json` from a separate
  repository's GitHub Pages, as hosted mode does.
- **Switching on later breaks nothing.** (a) → (c) is two lines in
  `play/js/config.js` plus two hosts in `play/index.html`'s `connect-src`, one
  deploy. Players keep everything (same origin). (c) → (a): the reverse; the
  last published board stays readable.

**Day one with (a)** is still a complete game: personal bests and stats,
the daily course with its ghost, challenge links (a score is a link, and the
link is a race), share cards, hats. The page shows "the leaderboard is not
taking scores at the moment". *For whoever works on `play/`*: with no board,
the Leaderboard panel should say something warmer and point at challenge
links (today it shows an empty board).

**Hosted-mode hostnames and per-environment config** (with the domain):

| | Value |
|---|---|
| API (Lightsail, proxied, Full (strict), Cloudflare origin certificate) | `https://api.hat-dash.com` → `DOMAIN=api.hat-dash.com` in setup.sh |
| Board (`hatdash-scores` repository on GitHub Pages, custom domain, proxied, cached) | `https://board.hat-dash.com/scores.json` |
| `play/js/config.js` | `api: 'https://api.hat-dash.com/api'`, `leaderboardUrl: 'https://board.hat-dash.com/scores.json'` |
| `play/index.html` `connect-src` | `'self' https://api.github.com https://api.stackexchange.com https://api.hat-dash.com https://board.hat-dash.com` (the first two are for "Import name") |
| setup.sh `ORIGIN` (allowed origins) | `"https://hat-dash.com https://hat-dash-preview.yellis.workers.dev"` during the rehearsal (setup.sh now takes several, separated by spaces); remove the preview from `allowedOrigins` in `/etc/hatdash/config.json` at L−1 (re-read without a restart) |

Preview and production serve identical files, so the rehearsal uses the real
API; the board is wiped at L−1 (runbook).

**While the repository is private**, setup.sh cannot clone it. Ship the code as
a git bundle instead:

    git bundle create hat-dash.bundle main                      # on your computer
    scp hat-dash.bundle ubuntu@<static IP>:/tmp/
    sudo install -d -m 0755 /opt/hatdash                         # on the box
    sudo git clone --branch main /tmp/hat-dash.bundle /opt/hatdash/hat-dash
    sudo DOMAIN=api.hat-dash.com ORIGIN="https://hat-dash.com https://hat-dash-preview.yellis.workers.dev" \
         SCORES_REPO=git@github.com:yellis/hatdash-scores.git EMAIL=you@example.com CLOUDFLARE=yes \
         bash /opt/hatdash/hat-dash/deploy/setup.sh

setup.sh then updates from that bundle (`origin`); to update, copy a new bundle
to the same path and run it again. Once the repository is public:
`sudo git -C /opt/hatdash/hat-dash remote set-url origin https://github.com/yellis/hat-dash.git`.

**The board host.** On GitHub, `hatdash-scores` → Settings → Pages → Custom
domain `board.hat-dash.com` (set it before the box's first publish; the
publisher keeps the `CNAME` file GitHub commits). In Cloudflare DNS: `CNAME
board → yellis.github.io`, Proxied. A **configuration rule** for host
`board.hat-dash.com`: SSL **Full** (not strict: GitHub cannot renew its
certificate for a proxied name; this hop is GitHub's own certificate, and the
data is public). A **cache rule** for that host: eligible for cache, Edge TTL
60 seconds. GitHub then sees about one request a minute per Cloudflare data
centre instead of one per player.

**Kill switches** (all in RUNBOOK.md): `/etc/hatdash/config.json` `minScore`,
`shadow`, `submits: false` + `notice`, `tokens: false`; Cloudflare **Under
Attack mode via a configuration rule for `api.hat-dash.com` only** (zone-wide
it would also challenge the board host's fetches); `sudo systemctl stop
hatdash` (runs become "offline", the game is unaffected); remove the two
config.js lines and deploy (back to (a)).

**The Lightsail bill, bounded.** The plan price includes 2 TB of transfer, in
and out; only outbound above it is billed, $0.09/GB in the worked example on
the pricing page [lightsail]. With setup.sh's `CLOUDFLARE=yes` the box's
firewall accepts port 443 from Cloudflare's ranges only, answers are under
1 KB, and the free plan's rate-limiting rule drops floods at Cloudflare. CPU
never bills: a busy box gets slow, not expensive. Other charges to avoid: a
static IP left unattached ($0.005 an hour [lightsail-faq]) and snapshots
($0.05 per GB-month [lightsail-faq]). An AWS budget alert at $8 is free
[aws-budgets]; budget *actions* cannot be relied on to stop a Lightsail
instance (the pricing page names no Lightsail support), so the alert is a
warning, and the bound is the fixed plan. Lightsail's free-tier months: the
FAQ says new users can start free but gives no terms on the page read [lightsail-faq];
check in the console.

### What was built (17 Dec 2026)

| | |
|---|---|
| AWS | a new member account **`hat-dash`** in the owner's AWS Organization (its own bill line, closable on its own); budget `hat-dash-8usd` inside it, Monthly cost budget template, $8 |
| Box | Lightsail **`hatdash`**, **US East (Virginia), `us-east-1a`**, Ubuntu 24.04 LTS, the $7 plan (2 vCPU, 1 GB, 40 GB, 2 TB), dual-stack; static IP **`hatdash-ip`** = `<static IP>` |
| Lightsail firewall | IPv4: HTTPS 443 from anywhere; SSH 22 from the owner's home address only, plus Lightsail browser SSH. IPv6: HTTPS 443 only. HTTP 80 deleted. Behind it, setup.sh's ufw allows 443 from Cloudflare's ranges only |
| Code on the box | git bundle (repository private), `/opt/hatdash/hat-dash`; setup.sh run with `DOMAIN=api.hat-dash.com`, `ORIGIN="https://hat-dash.com https://hat-dash-preview.yellis.workers.dev"`, `SCORES_REPO=git@github.com:yellis/hatdash-scores.git`, `CLOUDFLARE=yes` |
| Certificate | Cloudflare Origin Certificate for `api.hat-dash.com` only, 15 years, in `/etc/caddy/cloudflare-origin.{pem,key}`; the key also in the owner's password manager, as is the box's `hatdash.env` secret |
| Scores repository | `yellis/hatdash-scores`, public, Pages from `main`, custom domain `board.hat-dash.com`; deploy key `hatdash server` with write access |
| Cloudflare DNS | `A api → <static IP>` and `CNAME board → yellis.github.io`, both proxied; SSL/TLS **Full (strict)** zone-wide |
| Cloudflare rules | configuration rule `board: SSL Full` (host `board.hat-dash.com`); cache rule `board: cache 60s` (eligible, Edge TTL 1 minute, ignoring the origin's header); rate limiting rule `api: flood` (section 5) |
| The game | `play/js/config.js`: `api: 'https://api.hat-dash.com/api'`, `leaderboardUrl: 'https://board.hat-dash.com/scores.json'`; both hosts in `connect-src` (`play/index.html`); the board's host also in `index.html`'s `connect-src` (the home page shows the top five) |
| The preview | `BOARD_ORIGIN` deleted, redeployed from `main`: friends' browsers call `api.hat-dash.com` themselves |

**Proved on 17 Dec** (all from outside, as they came out):

- `curl https://api.hat-dash.com/health` → `200`, `server: cloudflare`, `{"ok":true,"engineVersion":1}`.
- `https://<static IP>/health` and `http://<static IP>/` → no answer (timed out after 8 s): the box is unreachable by its address.
- A ranked run played on the preview in a browser (128 points, 12.07 s): received 22:02:47.603 UTC, refereed by the box 114 ms later, `accepted`, #1; the box published it to `hatdash-scores` at 22:07:53 and `board.hat-dash.com/scores.json` served it (`cf-cache-status` MISS, then HIT on the next request).
- The load test: RUNBOOK.md, *Capacity*.

Updating the box while the repository is private: `git bundle create
hat-dash.bundle main`, `scp` it to `/tmp/hat-dash.bundle`, then on the box
`sudo git -C /opt/hatdash/hat-dash pull --ff-only && sudo systemctl restart
hatdash-verifier hatdash` (or run setup.sh again with the same variables).
How to check on it during launch, the switches and the tear-down:
RUNBOOK.md, *The box*.

---

## 5. Cloudflare settings for a spike

The site itself needs nothing: static assets on Workers are served from
Cloudflare's network without a request limit. These are zone settings for
`hat-dash.com` (free plan).

**Turn on / check**

| Where | Setting | Why |
|---|---|---|
| SSL/TLS → Overview | **Full (strict)** | the API origin has a Cloudflare origin certificate (deploy/README.md 3b) |
| SSL/TLS → Edge Certificates | Always Use HTTPS **on**; Minimum TLS **1.2** | |
| Security → WAF → Managed rules | **Cloudflare Free Managed Ruleset: on** (default for free zones) | |
| Security → Security rules → Rate limiting rule (free: 1 rule, by IP, 10-second window, 10-second block, **path only** [cf-rl]) | **`api: flood`** (17 Dec): URI Path starts with `/api/`, more than 50 requests in 10 s → Block. The free plan cannot match on the hostname; only the API's paths start with `/api/` | the box has its own token buckets; this keeps junk off it. Measured: one address asking 200 courses got 52 through, then Cloudflare's 429 for 10 s |
| Rules → Configuration rules | host `board.hat-dash.com` → SSL Full | section 4 |
| Caching → Cache rules (free: 10 [cf-cache-rules]) | host `board.hat-dash.com` → eligible, Edge TTL 60 s | `scores.json` off GitHub Pages |
| Security → Settings → Email Address Obfuscation | **off** (it is on by default for new accounts [cf-email]) | it injects a script; there are no addresses on the pages anyway |

**Leave off (they inject scripts the strict CSP blocks, or interfere)**

| Setting | Why off |
|---|---|
| **Rocket Loader** | rewrites script loading and needs `ajax.cloudflare.com` in `script-src` [cf-csp]: it would break every page |
| **Bot Fight Mode** | turns on JavaScript Detections, which inject a script into HTML pages that cannot be switched off and needs nonces from a CSP *header* (meta-tag nonces are not supported) [cf-jsd]; it "may challenge API or mobile app traffic" and cannot be skipped by rules [cf-bfm]: it could challenge the game's `fetch` calls to the API. Not needed: the referee and publisher do not go through Cloudflare, and DDoS protection is on regardless |
| **Web Analytics** (automatic setup; **found on and turned off 17 Dec**), **Zaraz** | inject a beacon (`static.cloudflareinsights.com`) [cf-csp] into every page, before and regardless of the visitor's choice; the site counts visits with Google Analytics behind its own consent banner instead (below) |
| **Scrape Shield** (including hotlink protection) | needs `'unsafe-inline'` [cf-csp]; hotlink protection would block link-preview crawlers from `social-card.png` |
| Under Attack mode, zone-wide | an interstitial on every page and a challenge on every API call; use it per host (section 4) |
| Always Online | there is no origin to be offline for the site (it only works when an origin is unreachable [cf-always-online]), and it shares your URLs with the Internet Archive |
| Auto Minify | retired by Cloudflare; if anything like it appears, leave it off: the files are served as written |

**Analytics** (decided 17 Dec 2026: Google Analytics 4 with a consent
banner). `site/analytics.js` is on every page. It loads nothing from Google
until the visitor presses Allow (Global Privacy Control counts as no), runs
only at `hat-dash.com` / `www.hat-dash.com` (not localhost, not the
preview; `?analytics=debug` turns it on for one tab anywhere, into GA4's
DebugView), strips query and `#` from addresses (so no replay or race
codes; it turns off the Google tag's own first page view, which ignores
`config` and sends the whole address, and sends its own), and sends `run_start` / `run_end` (mode, mods, whether it counted;
no score), `ranked_submit`, `share_open` / `share` (which button) and
`wardrobe_save`. Each page's CSP allows exactly Google's GA4 hosts
(`*.googletagmanager.com` scripts; `*.google-analytics.com`,
`*.analytics.google.com`, `*.googletagmanager.com` for sending). What
visitors are told: `privacy/`, linked from every footer and the banner.
Owner settings in GA (Admin): **data retention: 14 months** (chosen 17 Dec 2026; privacy/
says so), leave **Google signals off**; in the web stream's **Enhanced
measurement**, switch off outbound clicks, site search, form interactions,
file downloads and page changes based on browser history events (they send
whole link addresses or page addresses, which can carry challenge codes or a
Wardrobe outfit; the code cannot turn them off); and mark the custom parameters
`mode`, `mods`, `counts`, `route`, `where`, `method`, `format` as
event-scoped custom dimensions to see them in reports. To switch analytics
off: set `ID` in `site/analytics.js` back to `G-XXXXXXXXXX` (it then does
nothing anywhere) and say so on `privacy/`.

**Hiding the Lightsail origin**: setup.sh with `CLOUDFLARE=yes` already
firewalls 443 to Cloudflare's published ranges and closes 80 (deploy/README.md
3b). That is enough. **Cloudflare Tunnel** (outbound-only, no open inbound
port [cf-tunnel]) would remove even that, at the cost of one more daemon and a
Caddy rework; not worth it for one box. (Tunnel's price is free by every
account I found, but not stated on the docs page read.)

**Check from outside** (at launch after the assets-only deploy, L−1, and again after any setting change):

    curl -sI https://hat-dash.com/play/ | grep -iE 'server|content-security|x-frame|strict-transport|cache-control'
        # server: cloudflare, frame-ancestors 'none', DENY, max-age=15552000, must-revalidate, no-transform
    curl -sI 'https://www.hat-dash.com/play/?daily' | grep -i location   # https://hat-dash.com/play/?daily
    curl -s https://hat-dash.com/play/ | grep -c 'cdn-cgi'          # 0: nothing injected
    curl -s https://hat-dash.com/ | grep -c 'cdn-cgi'               # 0
    curl -s https://api.hat-dash.com/health                         # {"ok":true,...}   (hosted)
    curl -sI https://board.hat-dash.com/scores.json | grep -iE 'cf-cache-status|access-control'   # HIT after a second request; ACAO *
    curl -m 5 -k https://<Lightsail static IP>/health               # times out: the box is not reachable directly

and in a browser: the console on `/`, `/play/`, `/wardrobe/`, `/history/`,
`/years/` and `/credits/` shows **no CSP violations** (a browser, not `curl`:
Cloudflare's Web Analytics beacon is only injected for browsers).

**Results, 17 Dec 2026** (the countdown in front): `/`, `/play/`, the
game's scripts, `/wardrobe/`, `/docs/…` all answer 200 with the countdown
and nothing of the site; `/robots.txt` `Disallow: /`; `/enter` 401;
`server: cloudflare`, HSTS `max-age=15552000`, `X-Robots-Tag: noindex`;
no `cdn-cgi`; `www.` redirects. In a browser the Web Analytics beacon was
there (blocked by the CSP, an error in the console); gone after the fixes
above. The real pages (`/`, `/play/`, `/wardrobe/`, `/history/`,
`/years/`, `/credits/`) showed **no CSP violations** served locally
(`tools/server.js`) from the same commit; from outside they are behind the
password until Tuesday, so **repeat this whole list on Tue 22 Dec after
12:00 UTC**. (Locally `/play/` logs one CORS refusal from
`api.hat-dash.com`: `localhost` is not an allowed origin; expected.)

---

## 6. Community

### Community: Discussions and private reports (owner steps, at the public flip)

Do these right after making the repository public.
Discussions is where players and contributors talk (no Discourse, no Discord);
the site links to it from every footer and the landing page. Nothing here
costs money. The links work only once step 1 is done.

1. **Enable Discussions**: Settings → General → Features → tick **Discussions**.
2. **Create the four categories** (Discussions tab → the pencil next to
   Categories → New category). The slug must equal the form's file name in
   `.github/DISCUSSION_TEMPLATE/`; GitHub makes the slug from the name, so use
   these names and check the slug in the address bar:

   | Name | Slug (form file) | Format |
   |---|---|---|
   | Show your run | `show-your-run` | Open-ended discussion |
   | Mods | `mods` | Open-ended discussion |
   | Ideas | `ideas` | Open-ended discussion |
   | Q&A | `q-a` | Question / Answer (so answers can be marked) |

   You may delete GitHub's default categories you do not use (General, Polls,
   Announcements); keep **Announcements** if you want a maintainers-only place
   for the welcome post. The forms are read from the default branch.
3. **Enable private vulnerability reporting**: Settings → Code security
   (Advanced Security) → Private vulnerability reporting → **Enable**. It
   backs [SECURITY.md](../SECURITY.md) and CHEATING.md; check that
   <https://github.com/yellis/hat-dash/security/advisories/new> opens for a
   logged-in non-owner (or ask a friend).
4. **Post and pin a welcome discussion** (in Announcements, or in Ideas if you
   deleted it), then Pin discussion (up to four can be pinned). Draft:

   > **Welcome to Hat Dash!**
   >
   > Hat Dash is a unicorn, a hat and a lot of pennants: the Winter Bash 2020
   > game, rebuilt so that a score is a replay anyone can check.
   >
   > - **Share a run**: submit it first (a replay only counts once, and a
   >   challenge link contains it), then post it in *Show your run* with the
   >   replay code or link.
   > - **Mods** go in *Mods*; a pull request is how one joins the list
   >   (CONTRIBUTING.md).
   > - **Ideas** go in *Ideas*, questions in *Q&A*.
   > - **Exploits**: if you can get the referee, the leaderboard server or the
   >   site to accept something it should not, please report it privately with
   >   *Report a vulnerability* (SECURITY.md) and you go in the White Hat Hall
   >   of Fame. How the 2020 exploits worked, and bots that play honestly, are
   >   fine to talk about right here.
   > - **Be kind.** We follow the Contributor Covenant (CODE_OF_CONDUCT.md).
5. **Moderation** needs nothing more: Discussions lets you hide, lock, delete
   and block, and CODE_OF_CONDUCT.md names you as the contact.

**If the project winds down.** Lock new activity instead of deleting history:
post a last note in the pinned welcome, then lock each category's open
threads (a discussion's sidebar → Lock conversation), or switch **Discussions
off** under Settings → General → Features (the existing discussions are kept
and come back if you turn it on again; GitHub documents that disabling does
not delete them, but check before relying on it). Then the site's "Talk about
it" links would 404 for a visitor: remove them from the four footers and the
landing card in the same change. Private vulnerability reporting can stay on.

---

## 7. What it costs

| Path | Per month | Per year | Worst case if it goes viral | What bounds it |
|---|---:|---:|---|---|
| **$0**: `*.workers.dev`, no board | $0 | $0 | $0 | free plan: static asset requests free and unlimited [cf-sa]; nothing subscribed; the preview fails closed (429) past 100,000 requests a day |
| **Recommended without the board**: domain + Cloudflare free | ≈ $0.87 | ≈ $10.46 | ≈ $10.46 | the same; the registrar fee is fixed |
| **Recommended with the hosted board** (launch month, then decide) | ≈ $7.87 | $17.46 for one month of the box; $94.46 if kept all year | the plan price, plus $0.09/GB of outbound above 2 TB | fixed Lightsail plan; Cloudflare-only firewall; 1 KB answers; rate limits at Cloudflare and on the box; CPU does not bill; budget alert at $8 |

To exceed 2 TB in a month the box would have to answer around two billion
requests that got past Cloudflare's rate limiting; that is the honest worst
case, and it is not a realistic one.

## What could still go wrong on launch day

| What | Sign | Response |
|---|---|---|
| A Cloudflare setting injects a script | CSP errors in the console, a feature silently dead | `curl … \| grep cdn-cgi`; switch the feature off (section 5) |
| A deploy breaks the page mid-spike | errors reported, console errors | roll back: Workers & Pages → hat-dash → Deployments → previous version → Rollback (seconds); then fix |
| Hosted queue grows / box slow | `oldestWaitSec` over 60, CPU credits falling | RUNBOOK.md switches 2–4 (`minScore`, `shadow`, `submits: false` + notice). The game is unaffected |
| Honest runs rejected (a game bug) | "run ended at tick …" from people who played normally | `"strikes": false` first, then investigate |
| A flood at the API | 429s/5xx, Cloudflare security events | rate rule tighter; Under Attack for `api.` only; `tokens: false` |
| `board.` misses or GitHub Pages hiccups | board "not reachable" | nothing breaks; the cache rule absorbs most; raise Edge TTL |
| The repo gets a wave of issues and pull requests | notifications | issue templates and CODEOWNERS are in place; branch protection means nothing merges by itself; lock threads if needed |
| Someone publishes a cheat | a CHEATING.md report, or a too-good score | that is the point of the project: hall of fame, `demote`/`remove`, a fix in a later release |
| The preview address leaks | strangers on staging | rotate the password (1 minute) |
| Safari plays no sound | reports from iPhones | re-encode the three sounds (inline in `play/index.html`) to AAC or MP3 alongside Ogg; until then it is silent, not broken |
| You are asleep | — | every failure here leaves the game playable; the board can wait |

## Sources

Checked 6 December 2026.

- [cf-sa] Cloudflare, Workers static assets, billing and limitations: <https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/> ("Requests to static assets are free and unlimited"; `run_worker_first` requests get 429 past free limits)
- [cf-limits] Cloudflare, Workers limits: <https://developers.cloudflare.com/workers/platform/limits/> (free: 100,000 requests a day, 10 ms CPU per request, error 1027; static assets 20,000 files, 25 MiB each)
- [cf-pricing] Cloudflare, Workers pricing: <https://developers.cloudflare.com/workers/platform/pricing/> (Paid $5/month, 10M requests and 30M CPU-ms, then $0.30/M and $0.02/M CPU-ms; D1, KV, Durable Objects free limits)
- [cf-spend] Cloudflare, Workers spend management: <https://developers.cloudflare.com/workers/platform/spend-management/> (page modified 2026-11-13)
- [cf-headers] Cloudflare, static assets headers: <https://developers.cloudflare.com/workers/static-assets/headers/> (`_headers`, 100 rules, default `public, max-age=0, must-revalidate`, ETag)
- Cloudflare, static assets binding (`.assetsignore`, `run_worker_first`): <https://developers.cloudflare.com/workers/static-assets/binding/>
- [cf-builds] Cloudflare, Workers Builds limits: <https://developers.cloudflare.com/workers/ci-cd/builds/limits-and-pricing/> (free: 3,000 build minutes a month)
- [cf-pages-limits] Cloudflare Pages limits: <https://developers.cloudflare.com/pages/platform/limits/> (500 builds a month, 20,000 files)
- [cf-custom-domains] Cloudflare, Workers custom domains: <https://developers.cloudflare.com/workers/configuration/routing/custom-domains/> (needs an active zone)
- [cf-rl] Cloudflare, rate limiting rules: <https://developers.cloudflare.com/waf/rate-limiting-rules/> (free: 1 rule, IP, 10 s)
- [cf-cache-rules] Cloudflare, cache rules: <https://developers.cloudflare.com/cache/how-to/cache-rules/> (free: 10 rules)
- Cloudflare, configuration rules settings: <https://developers.cloudflare.com/rules/configuration-rules/settings/> (SSL mode, Email Obfuscation, Rocket Loader per request; free-plan availability not stated on the page)
- [cf-always-online] <https://developers.cloudflare.com/cache/how-to/always-online/>
- [cf-csp] Cloudflare, CSP requirements: <https://developers.cloudflare.com/fundamentals/reference/policies-compliances/content-security-policies/>
- [cf-jsd] Cloudflare, JavaScript detections: <https://developers.cloudflare.com/cloudflare-challenges/challenge-types/javascript-detections/>
- [cf-bfm] Cloudflare, Bot Fight Mode: <https://developers.cloudflare.com/bots/get-started/bot-fight-mode/>
- [cf-email] Cloudflare, Email Address Obfuscation: <https://developers.cloudflare.com/waf/tools/scrape-shield/email-address-obfuscation/>
- [cf-tunnel] Cloudflare Tunnel: <https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/>
- Cloudflare Access one-time PIN: <https://developers.cloudflare.com/cloudflare-one/identity/one-time-pin/>; free plan "up to 50 users" from Cloudflare's posts (<https://blog.cloudflare.com/teams-plans>), not confirmed on a current pricing page
- [cf-registrar] Cloudflare Registrar: <https://www.cloudflare.com/products/registrar/> (at cost, no markup)
- [cfdomainpricing] third-party price tracker for Cloudflare Registrar: <https://cfdomainpricing.com/> (updated 2026-12-05; not official)
- Domain availability: RDAP at Verisign (`.com`, `.net`), PIR (`.org`), Google Registry (`.dev`, `.app`, `.page`), 6 Dec 2026
- [gh-limits] GitHub Pages limits: <https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits> (100 GB a month soft, 10 builds an hour, 429s)
- [gh-plans] GitHub plans: <https://docs.github.com/en/get-started/learning-about-github/githubs-plans> (Free: Pages in public repositories)
- [lightsail] Lightsail pricing: <https://aws.amazon.com/lightsail/pricing/> ($5 0.5 GB/1 TB, $7 1 GB/2 TB, $12 2 GB/3 TB with IPv4; IPv6-only from $3.50; inbound and outbound count; outbound overage, $0.09/GB in the example)
- [lightsail-faq] Lightsail FAQ: <https://aws.amazon.com/lightsail/faq/> (unattached static IP $0.005/hour; snapshots $0.05/GB-month; free tier mentioned without terms)
- [aws-budgets] AWS Budgets pricing: <https://aws.amazon.com/aws-cost-management/aws-budgets/pricing/> (monitoring and alerts free)

**Not confirmed**: official Cloudflare Registrar prices per TLD; Zero Trust
free-plan seat count on a current pricing page; whether Workers Builds' GitHub
connection lists private repositories (the docs page read does not say);
whether `_headers` applies to responses a Worker script returns from
`env.ASSETS.fetch` (the preview sets its headers itself, so it does not
matter); that `_headers` and `.assetsignore` are not themselves served (true
for Pages; check `curl -I https://hat-dash.com/_headers` → 404 after the first
deploy, harmless if not); Lightsail free-tier terms; whether AWS Budgets
actions can stop Lightsail; that Tunnel is free (every account says so; the
docs page read does not); whether configuration rules are on the free plan
(widely used on it; the page does not say).
