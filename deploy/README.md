# Deploying the hosted leaderboard

This sets up **hosted mode**: anonymous submission (a typed name, no GitHub
account), an answer in about a second instead of 10 to 20 minutes, and courses
handed out by the server so that a run cannot be computed offline. The design,
the freshness rule and what is and is not protected are in
[docs/LEADERBOARD.md](../docs/LEADERBOARD.md#hosted-mode). This page is the
how-to.

What you end up with:

    players' browsers
       |  the game (static)            GitHub Pages: you.github.io/hat-dash/
       |  the board (static)           GitHub Pages: you.github.io/hatdash-scores/scores.json
       |
       |  course tokens + submissions  https://scores.your-domain.example/api/...
       v
    [Cloudflare free proxy, optional] -> Lightsail box: Caddy (HTTPS) -> node tools/hosted/server.js
                                                                          |  every 10 minutes, if the board changed:
                                                                          v  git push (deploy key, that repo only)
                                                                        hatdash-scores repository -> Pages

**The launch plan ([docs/GO-LIVE.md](../docs/GO-LIVE.md)) differs from this
picture in three places:** the game is served by Cloudflare at its own domain
(so `ORIGIN=https://your-domain.example`, plus the private preview's origin
during the rehearsal: `ORIGIN` takes several, separated by spaces); the API is
`api.your-domain.example` behind Cloudflare (step 3b); and the scores
repository's Pages site gets a custom domain, `board.your-domain.example`,
behind Cloudflare's cache. While the game repository is still private, the box
gets the code from a git bundle instead of a clone (GO-LIVE.md, section 4).

Reading the board never touches your box. The box only hands out courses and
referees runs. If it is down, the game still works; runs are marked "offline"
and cannot be submitted.

**Time needed:** about 1 to 1.5 hours the first time, most of it waiting for
DNS and certificates. **Cost:** one small Lightsail instance (the recommended
2 vCPU / 1 GB bundle was about $7 a month at the time of writing; check), plus
a domain if you do not have one.

You will need: an AWS account, a domain whose DNS you control (a subdomain of
one you already have is fine), your GitHub account, and a computer with `ssh`.

---

## 1. The scores repository (10 minutes)

The server pushes `scores.json` here; Pages serves it to every player.

1. On GitHub: **New repository**, name it e.g. `hatdash-scores`, **Public**
   (Pages on a private repository needs a paid plan), tick **Add a README**.
2. **Settings → Pages**: Source **Deploy from a branch**, branch `main`, folder
   `/ (root)`. Save. After a minute it shows the address, e.g.
   `https://you.github.io/hatdash-scores/`.
3. Do not add anything else yet. The deploy key comes in step 4 (setup.sh
   makes it and prints it).

Pages sends `Access-Control-Allow-Origin: *`, and if the game is on the same
`you.github.io` it is same-origin anyway, so the game can read the file.

## 2. The Lightsail instance (15 minutes)

1. Sign in to the [Lightsail console](https://lightsail.aws.amazon.com/).
   **Create instance**.
2. Region: one close to most of your players. Platform **Linux/Unix**,
   blueprint **OS Only → Ubuntu 24.04 LTS** (or the newest LTS offered).
3. Plan: **the 2 vCPU / 1 GB memory bundle with a public IPv4 address**
   (about $7/month at the time of writing). The smaller 512 MB bundle works
   for a quiet launch (set `"workers": 1` in the config and `--workers 1`,
   `MemoryMax=250M` in `/etc/systemd/system/hatdash-verifier.service`), but it
   has room for only one referee process. The cheapest
   plans are IPv6-only and will not do. **Check current pricing**:
   <https://aws.amazon.com/lightsail/pricing/>.
4. Name it `hatdash`. **Create instance**.
5. **Networking → Create static IP**, attach it to `hatdash`. (A static IP is
   free while attached to a running instance; an unattached one is billed, so
   release it if you ever delete the instance.)
6. **Networking → IPv4 Firewall** on the instance:
   - keep **HTTPS 443** (any IPv4 address),
   - keep **HTTP 80** (needed for Let's Encrypt; with Cloudflare and an origin
     certificate, step 3b, you can delete it),
   - **SSH 22**: click edit, **Restrict to IP address**, enter your own address
     (and tick "Allow Lightsail browser SSH" if you want the browser console).
   - delete anything else. Do the same on the **IPv6 Firewall** tab.

   Port 8790 (the server) and 8791 (its admin port) are never opened: they
   listen on 127.0.0.1 only.
7. **Connect**: download the default SSH key from **Account → SSH keys** and
   `ssh -i LightsailDefaultKey.pem ubuntu@<static IP>`, or use the browser SSH.

Ubuntu installs security updates by itself (`unattended-upgrades` is on by
default). Leave it on.

## 3. DNS (5 minutes, then waiting)

Pick a name such as `scores.your-domain.example`.

### 3a. Without Cloudflare

At your DNS provider add an **A record**: `scores` → the static IP. Wait until
`nslookup scores.your-domain.example` shows it (minutes to an hour). Caddy will
get a Let's Encrypt certificate by itself in step 4.

### 3b. With Cloudflare's free proxy (recommended)

Cloudflare in front hides the box's address, absorbs floods before they reach
it, and caches nothing here (every response is `no-store`), so it does not get
in the way.

1. Your domain must use Cloudflare's nameservers (Cloudflare walks you through
   adding a site on the free plan).
2. **DNS → Add record**: type A, name `scores`, IPv4 the static IP, **Proxied**
   (orange cloud).
3. **SSL/TLS → Overview**: encryption mode **Full (strict)**.
4. **SSL/TLS → Origin Server → Create Certificate**: RSA or ECC, hostname
   `scores.your-domain.example`, validity 15 years. Copy the **certificate**
   into `/etc/caddy/cloudflare-origin.pem` and the **private key** into
   `/etc/caddy/cloudflare-origin.key` on the box (after step 4 installs Caddy,
   or create `/etc/caddy` yourself first: `sudo install -d /etc/caddy`, then
   `sudo nano /etc/caddy/cloudflare-origin.pem` and paste). The key is shown
   once; keep a copy in your password manager.
5. Run setup.sh with `CLOUDFLARE=yes`. That makes Caddy use the origin
   certificate (no renewals) and believe the visitor address Cloudflare sends
   only when the connection really comes from Cloudflare's published address
   ranges.
6. setup.sh (with `CLOUDFLARE=yes`) also sets the box's own firewall (ufw) so
   that port 443 accepts only [Cloudflare's address ranges](https://www.cloudflare.com/ips/)
   and port 80 is closed: nobody can reach the server except through
   Cloudflare, so its address can leak without consequence and nobody can
   send their own `CF-Connecting-IP`. If Cloudflare ever adds ranges, update
   the list in `deploy/Caddyfile` and `deploy/setup.sh` and run setup again.
   (For belt and braces you can also turn on Cloudflare's **Authenticated
   Origin Pulls**; it needs a client-certificate line in the Caddyfile, not
   included here.)

## 4. Run setup.sh on the box (15 minutes)

On the box:

    sudo apt-get update && sudo apt-get install -y git
    git clone https://github.com/yellis/hat-dash.git /tmp/hat-dash
    sudo DOMAIN=scores.your-domain.example \
         ORIGIN=https://you.github.io \
         SCORES_REPO=git@github.com:you/hatdash-scores.git \
         EMAIL=you@example.com \
         CLOUDFLARE=no \
         bash /tmp/hat-dash/deploy/setup.sh

(Use your fork's address in `GAME_REPO=https://github.com/you/hat-dash.git`
if the game is your fork. `ORIGIN` is where the game is served from: scheme
and host only, no path.)

It prints each step. What it does is listed at the top of
[setup.sh](setup.sh); in short: Node.js 22 and Caddy from their official apt
repositories, a `hatdash` system user, the game code in `/opt/hatdash/hat-dash`,
a random secret in `/etc/hatdash/hatdash.env` (root only), the config in
`/etc/hatdash/config.json`, a deploy key, the systemd services (the server,
and the referee as a separate sandboxed service: a throwaway user, no network,
no access to the secret or the data, reached over `/run/hatdash-verify.sock`),
the Caddyfile, the firewall (it also opens a non-standard SSH port if `sshd`
uses one), time sync, automatic security updates and a nightly backup.

The first time, it ends with **"NEXT: add this deploy key"** and a line
starting `ssh-ed25519`. On GitHub: the **scores** repository → **Settings →
Deploy keys → Add deploy key**, title `hatdash server`, paste the line, tick
**Allow write access**, **Add key**. Then run the same `sudo ... setup.sh`
command again. A deploy key can only write to that one repository: if the box
is ever compromised, the game repository and your account are not.

Back up `/etc/hatdash/hatdash.env` now (for example in your password manager:
`sudo cat /etc/hatdash/hatdash.env`). Without it the daily course changes and
device and address hashes no longer match.

Check from your own computer:

    curl https://scores.your-domain.example/health
    {"ok":true,"engineVersion":1}

## 5. Point the game at it (5 minutes)

In the game repository, edit **`play/js/config.js`** and fill in the two lines:

    api: 'https://scores.your-domain.example/api',
    leaderboardUrl: 'https://you.github.io/hatdash-scores/scores.json',

and in **`play/index.html`**, add both origins to `connect-src` in the
Content-Security-Policy line at the top (the page may talk to no other host):

    connect-src 'self' https://api.github.com https://api.stackexchange.com https://scores.your-domain.example https://you.github.io;

(If the game itself is on `you.github.io`, the second one is already `'self'`.)
Commit and push. Once Pages has rebuilt, open the game: the leaderboard box
reads from the scores repository (empty until the first run is published, so
"not reachable" for up to 10 minutes is normal). Next to the mode there is a
**Ranked** switch above the game: on by default (a player who switches it
off plays casually: no courses and no runs, only the count of games and jumps; `"rankedDefault": false`
sends everyone who never chose back to casual on a busy day). After a
qualifying run, **Put it on the board** (one click once a name is saved)
answers "received" at once and the verdict a few seconds later. The board on
the page follows within about 10 minutes (the publish interval, plus Pages).

To check from the box that publishing works without waiting:
`sudo hatdash-admin publish`.

## 6. A budget alert (5 minutes)

In the AWS console: **Billing and Cost Management → Budgets → Create budget →
Use a template → Monthly cost budget**, amount e.g. **$8**, your email. AWS
emails you at 85% and 100% of it, and when the forecast goes over. (The first
budgets are free.)

What can cost more than the plan's price: **data transfer out beyond the
plan's monthly allowance** (inbound and outbound both count towards the
allowance; only the outbound overage is billed, per GB; see the pricing page),
snapshots if you keep them, and a static IP left unattached. CPU does not bill
extra: a busy box gets slow, not expensive. Each answer this server sends is
under 1 KB and the board itself is served by Pages, so reaching the allowance
would take a very large flood; with Cloudflare in front, most of a flood never
reaches the box at all.

## 7. Operations

### Capacity, and the runbook for a busy day

The numbers (measured locally, and what to expect on a small instance), what
to watch, the thresholds and the switches in order are in one place:
**[docs/RUNBOOK.md](../docs/RUNBOOK.md)**. In short: courses are cheap,
refereeing is what fills up; watch `sudo hatdash-admin stats` (`queue`,
`oldestWaitSec`); the switches are lines in `/etc/hatdash/config.json`
(`"strikes"`, `"minScore"`, `"shadow"`, `"submits"`/`"notice"`, `"rankedDefault"`, `"counts"`, `"tokens"`),
picked up within seconds without a restart.

### Logs

    sudo journalctl -u hatdash -f          # the server: starts, publishes, errors
    sudo journalctl -u hatdash-verifier -f # the referee service
    sudo journalctl -u caddy -f            # HTTPS, certificates
    sudo hatdash-admin audit 50            # the last 50 submissions with verdicts

The audit log (`/var/lib/hatdash/data/audit/`) has one JSON line per
submission: time, keyed hashes of the device id and the address, name,
outcome, the judge's verdict and reason, the replay code. It rotates at 10 MB,
keeps 5 files, and rotated files older than 30 days are deleted.

### Moderation

    sudo hatdash-admin stats
    sudo hatdash-admin shadow                # runs the private judge held back, with its reasons
    sudo hatdash-admin promote 3fa2c1d0      # a shadowed run onto the board (judge was wrong)
    sudo hatdash-admin demote 3fa2c1d0       # off the board, into the shadow list
    sudo hatdash-admin remove 3fa2c1d0       # off the board and out of the shadow list
    sudo hatdash-admin ban name "Some Name" spam
    sudo hatdash-admin ban device 9c1e0b7a44d2e816 bot   # hashes from `shadow` / `audit`
    sudo hatdash-admin ban ip 51d0f3a2be19c774 flood
    sudo hatdash-admin unban device 9c1e0b7a44d2e816     # also clears its strikes and penalty box
    sudo hatdash-admin bans
    sudo hatdash-admin unlink name "Some Name"           # take a player's profile link off their rows
    sudo hatdash-admin unlink id 3fa2c1d0                # ... found by one of their run ids
    sudo hatdash-admin ban link github.com/someone spam  # off every row, and refused from now on (submit and /api/me)
    sudo hatdash-admin whitehat "Name"       # White Hat Hall of Fame
    sudo hatdash-admin counts                # games and jumps, all time and by day
    sudo hatdash-admin counts set today 120 2400         # correct them (or: set total), after made-up numbers
    sudo hatdash-admin publish               # do not wait for the next round

Run ids are the `id` in `scores.json` and in the audit log; the first 6+
characters are enough. A player can change the hat and the link on their own
rows from the same browser (`POST /api/me`, docs/LEADERBOARD.md). So after
`unlink` they may put the link back; `ban link` is what keeps it off. A picked
hat is always one the referee proved, so there is nothing to moderate there:
`remove` and `ban` forget a player's hats with their last row. Those changes
are in the audit log as lines with `"ev":"me"`. To hide every profile link at once, set
`"links": false` under `switches` in the config file (re-read without a restart). Changes appear on the public board with the next
publish. Strikes and the penalty box work as in GitHub mode (three replays
that do not hold up in 30 days: 7 days out), keyed on the **device id** only
(`"strikeByIp": false` by default: one address can be a whole school, office
or mobile carrier). Be clear about what that means: **the device id is made
up by the player's browser, so every ban and penalty box can be evaded** by
clearing the browser's storage. They stop the casual and the careless, not
the determined. A name ban only refuses that name ("please pick another
name"); it never tells anybody off, since anyone can type any name. Address
hashes change every day (see *Privacy* in docs/LEADERBOARD.md), so an address
ban lasts until midnight UTC: it is for floods, not people.

### Changing settings without a restart

`switches`, `limits`, `counts`, `freshness`, `strikes`, `strikeByIp`, `allowedOrigins`
and `responseJitterMs` are re-read when `/etc/hatdash/config.json` is saved (or
on `sudo hatdash-admin reload` or `sudo systemctl reload hatdash`). A
config with errors is refused and the running one kept (the log says why).
Everything else needs `sudo systemctl restart hatdash`.

### Updating

    cd /opt/hatdash/hat-dash && sudo git pull --ff-only && sudo systemctl restart hatdash-verifier hatdash

(or run setup.sh again). Update the box **at the same time** as the game on
Pages: the server referees with its own copy of `play/js/engine.js` and
`mods/index.json`. Players with the old page open get "The game has been
updated, reload" instead of a strike. **Changing `Runner.ENGINE_VERSION`**
(only done when a change alters how replays play out) invalidates every course
token in flight, and old replay codes no longer verify; entries already on the
board stay.

The config is not overwritten by updates; compare it with
`deploy/config.example.json` now and then, and run
`sudo hatdash-admin --check-config` after editing it.

### Backups

What matters is in `/var/lib/hatdash/data/` (`board.json`, `shadow.json`,
`banned.json`, `results.json`, `queue.jsonl`) and the secret in
`/etc/hatdash/hatdash.env`. setup.sh installs a nightly backup of both
(`hatdash-backup.timer`, 03:30 UTC, the last 14 kept in
`/var/backups/hatdash/`). That is on the same disk, so copy one off now and
then (they contain the secret: keep them private):

    sudo cp /var/backups/hatdash/hatdash-$(date -u +%F).tgz /tmp/ && sudo chown ubuntu /tmp/hatdash-*.tgz
    scp ubuntu@<static IP>:/tmp/hatdash-*.tgz .        # then delete it from /tmp on the box

or turn on Lightsail's automatic daily snapshots (billed per GB-month).
To restore: `sudo systemctl stop hatdash`, unpack over `/` (owner `hatdash`
for the data), start it. The public board is also in the scores repository,
as a last resort (without the private fields).

Every write of those files is atomic (written in full, then renamed) and the
previous version is kept as `*.bak`. **The server fails closed**: if a data
file exists but does not parse, it refuses to start and says which file,
rather than carry on with an empty board. Look at it, keep a copy, and if it
is beyond repair copy its `.bak` over it. Writes are batched once a second, so
a power cut loses at most the last second; runs that were answered "received"
are on disk in the queue before that answer is sent, and are refereed after a
restart.

The clock matters (the freshness rule compares the time a course was issued
with the time the run arrived), so setup.sh installs `chrony`. Check it with
`chronyc tracking`.

### Rotating the secret

Only if it leaked. It is disruptive: courses in flight become invalid
("play another run"), **today's daily course changes**, and device and address
hashes change, so device/address bans, strikes and the penalty box stop
matching (name bans still work) and returning players get a fresh board entry.
Do it just after midnight UTC:

    sudo systemctl stop hatdash
    sudo sh -c 'umask 077; printf "HATDASH_SECRET=%s\n" "$(node -e "process.stdout.write(require(\"crypto\").randomBytes(32).toString(\"hex\"))")" > /etc/hatdash/hatdash.env'
    sudo systemctl start hatdash

### Installing a private judge

The public referee is the hard guarantee. The judge is an optional second
look at runs that do replay, for patterns that suggest a bot (see
[judge.example.js](judge.example.js) for the interface and the warnings).
Write yours **outside the repository**, then:

    sudo install -o root -g hatdash -m 0640 my-judge.js /opt/hatdash/hat-dash/private/judge.js
    sudo systemctl restart hatdash
    sudo journalctl -u hatdash -n 20       # "private judge loaded"

`private/` is in `.gitignore`. Never commit it. If you suspect it has leaked,
change the rules. Look at `sudo hatdash-admin shadow` regularly: every entry
there is a player who was told their run counted.

### Squashing the scores repository

The server makes at most one small commit per 10 minutes (only when the board
changed). If the history ever bothers you:

    sudo systemctl stop hatdash
    cd /var/lib/hatdash/scores
    sudo -u hatdash git checkout --orphan fresh
    sudo -u hatdash git -c user.name=hat-dash-referee -c user.email=hat-dash-referee@users.noreply.github.com commit -q -m "Leaderboard (history squashed)"
    sudo -u hatdash git branch -D main && sudo -u hatdash git branch -m main
    sudo -u hatdash env GIT_SSH_COMMAND="ssh -i /var/lib/hatdash/.ssh/hatdash_scores -o IdentitiesOnly=yes" git push --force origin main
    sudo systemctl start hatdash

### Turning it off

- **Pause submissions, keep the box:** `sudo systemctl stop hatdash`. The game
  keeps working; runs are marked offline. The last published board stays up.
- **Back to the GitHub-issue leaderboard:** in `play/js/config.js` comment out
  the two lines again (or set them to `null`), push. The game goes back to
  `leaderboard/scores.json` and Submit opens a GitHub issue (turn the referee
  workflow on: `gh variable set LEADERBOARD --body on`). The two boards are
  separate; the hosted one stays readable in the scores repository.
- **Delete everything:** Lightsail → delete the instance, **release the static
  IP**, delete snapshots; delete the DNS record; archive or delete the scores
  repository and remove its deploy key; delete the budget if you like.

## What this does and does not protect

Honestly:

- **A flood (DDoS)** can make submissions unavailable: rate limits, a bounded
  verification queue and Cloudflare keep the box standing and the bill flat,
  but a big enough flood still wins. **The game is unaffected**: it is on
  Pages, and so is the board. Runs during an outage are "offline".
- **The bill** is fixed except for outbound transfer beyond the allowance
  (step 6). There is no per-request pricing anywhere in this design.
- **Every accepted run really happened**: the public referee replays it on a
  course this server chose, once, within the time it takes to play. That
  closes offline search for perfect runs, rewinding ("tool-assisted") runs and
  replay theft.
- **It cannot tell a human from a good bot that plays in real time.** The
  private judge raises the cost of that (a bot has to look human, not just
  play well), it does not make it impossible, and it can be wrong. Its mistakes
  are silent for the player, which is why the shadow list and `promote` exist:
  review them.
- **Names are not identities.** Anybody can type any name (rude ones are
  filtered). Device ids are in the browser's storage and can be reset; they
  are for rate limits and moderation, not accounts. "Sign in with GitHub" has
  a marked place to go in `tools/hosted/server.js` if it is ever wanted.
- **The box itself** is as safe as Ubuntu with automatic updates, SSH limited
  to your address, and a service with no privileges in a read-only file system.
  If it were taken over, the attacker gets the board, the secret and a key that
  can write to the scores repository, and nothing else.
