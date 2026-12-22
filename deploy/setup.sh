#!/usr/bin/env bash
# Hat Dash hosted leaderboard - set up (or update) a fresh Ubuntu LTS box.
#
#   sudo DOMAIN=scores.example.com \
#        ORIGIN="https://your-domain.example" \
#        SCORES_REPO=git@github.com:YOUR-USER/hatdash-scores.git \
#        EMAIL=you@example.com \
#        CLOUDFLARE=no \
#        bash deploy/setup.sh
#
# Safe to run again: every step checks what is already there. Run it again
# after adding the deploy key to GitHub (it says when).
#
# What it does, in order (deploy/README.md explains each):
#   1. a 1 GB swap file if the box has under 1 GB of memory and no swap
#   2. packages: git, curl, gnupg, openssh-client from Ubuntu
#   3. Node.js 22 LTS from NodeSource's apt repository (Ubuntu's own nodejs is
#      too old). Their key and repository are added by hand below, the way
#      their install script would; nothing downloaded is executed.
#   4. Caddy from Caddy's official apt repository (Cloudsmith), the same way.
#   5. a system user "hatdash" (no login shell, no password)
#   6. the game repository in /opt/hatdash/hat-dash (owned by root: the
#      service cannot change its own code)
#   7. the HMAC secret: /etc/hatdash/hatdash.env, root only, made once
#   8. /etc/hatdash/config.json from deploy/config.example.json, made once
#   9. the deploy key for the scores repository, and GitHub's host key
#      (checked against the fingerprint GitHub publishes)
#  10. the scores repository cloned to /var/lib/hatdash/scores (once the
#      deploy key has been added to GitHub)
#  11. /usr/local/bin/hatdash-admin (the moderation CLI with the secret loaded)
#  12. the systemd units: the server, and the referee as its own sandboxed
#      service behind a socket only the server can open; enabled and (re)started
#  13. /etc/caddy/Caddyfile, validated, Caddy reloaded
#  14. the host firewall (ufw): SSH, and 443 (+80) from anywhere, or with
#      CLOUDFLARE=yes 443 from Cloudflare's published ranges only
#  15. time sync (chrony): the freshness rule compares wall clocks;
#      unattended security upgrades switched on
#  16. a nightly backup of the data and the secret to /var/backups/hatdash
#  17. a health check
set -euo pipefail

say()  { printf '\n\033[1m== %s\033[0m\n' "$*"; }
note() { printf '   %s\n' "$*"; }
die()  { printf '\n\033[31mERROR: %s\033[0m\n' "$*" >&2; exit 1; }

[ "$(id -u)" = 0 ] || die "run with sudo"
. /etc/os-release
[ "${ID:-}" = ubuntu ] || die "this script is written for Ubuntu LTS (found ${ID:-unknown})"

DOMAIN="${DOMAIN:-}"
ORIGIN="${ORIGIN:-}"
SCORES_REPO="${SCORES_REPO:-}"
EMAIL="${EMAIL:-}"
CLOUDFLARE="${CLOUDFLARE:-no}"
GAME_REPO="${GAME_REPO:-https://github.com/yellis/hat-dash.git}"
GAME_BRANCH="${GAME_BRANCH:-main}"
# GitHub's published ED25519 host key fingerprint:
# https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/githubs-ssh-key-fingerprints
GITHUB_FP="${GITHUB_FP:-SHA256:+DiY3wvvV6TuJJhbpZisF/zLDA0zPMSvHdkr4UvCOqU}"

# values end up in files: plain characters only
[[ "$DOMAIN" =~ ^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$ ]] || die "set DOMAIN=scores.your-domain.example (lower case)"
# one origin, or several separated by spaces (the site and, during the rehearsal, the private preview)
[ -n "$ORIGIN" ] || die "set ORIGIN=https://your-domain.example (no path, no trailing slash; several separated by spaces)"
for o in $ORIGIN; do
    [[ "$o" =~ ^https://[A-Za-z0-9.-]+$ ]] || die "ORIGIN: $o is not https://host (no path, no trailing slash)"
done
[[ "$SCORES_REPO" =~ ^git@github\.com:[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+\.git$ ]] || die "set SCORES_REPO=git@github.com:YOUR-USER/hatdash-scores.git"
[[ "$EMAIL" =~ ^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+$ ]] || die "set EMAIL=you@example.com (Let's Encrypt expiry notices)"
[[ "$CLOUDFLARE" =~ ^(yes|no)$ ]] || die "CLOUDFLARE must be yes or no"
[[ "$GAME_REPO" =~ ^https://[A-Za-z0-9./_-]+$ ]] || die "GAME_REPO must be an https URL"
[[ "$GAME_BRANCH" =~ ^[A-Za-z0-9._/-]+$ ]] || die "GAME_BRANCH looks wrong"

APP=/opt/hatdash/hat-dash
STATE=/var/lib/hatdash
ETC=/etc/hatdash
KEY="$STATE/.ssh/hatdash_scores"
export DEBIAN_FRONTEND=noninteractive

say "1. swap"
mem_kb=$(awk '/MemTotal/ {print $2}' /proc/meminfo)
if [ "$mem_kb" -lt 1000000 ] && [ "$(swapon --noheadings | wc -l)" = 0 ]; then
    fallocate -l 1G /swapfile && chmod 600 /swapfile && mkswap /swapfile >/dev/null && swapon /swapfile
    grep -q '^/swapfile ' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
    note "1 GB swap file added"
else
    note "not needed"
fi

say "2. packages from Ubuntu"
apt-get update -qq
apt-get install -y -qq git curl ca-certificates gnupg openssh-client debian-keyring debian-archive-keyring apt-transport-https ufw chrony >/dev/null
install -d -m 0755 /etc/apt/keyrings

say "3. Node.js 22 LTS (NodeSource apt repository)"
node_major=$(node -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo 0)
if [ "$node_major" -lt 22 ]; then
    # NodeSource's signing key and repository, as documented at https://github.com/nodesource/distributions
    curl -fsSL https://deb.nodesource.com/gpgkey/nodesource-repo.gpg.key | gpg --dearmor --yes -o /etc/apt/keyrings/nodesource.gpg
    echo "deb [signed-by=/etc/apt/keyrings/nodesource.gpg] https://deb.nodesource.com/node_22.x nodistro main" > /etc/apt/sources.list.d/nodesource.list
    apt-get update -qq
    apt-get install -y -qq nodejs >/dev/null
fi
note "node $(node -v)"

say "4. Caddy (official apt repository)"
if ! command -v caddy >/dev/null; then
    # as documented at https://caddyserver.com/docs/install#debian-ubuntu-raspbian
    curl -fsSL 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --dearmor --yes -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
    curl -fsSL 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' > /etc/apt/sources.list.d/caddy-stable.list
    apt-get update -qq
    apt-get install -y -qq caddy >/dev/null
fi
note "$(caddy version | head -1)"

say "5. the hatdash user"
if ! id hatdash >/dev/null 2>&1; then
    useradd --system --home-dir "$STATE" --shell /usr/sbin/nologin hatdash
fi
install -d -o hatdash -g hatdash -m 0700 "$STATE" "$STATE/.ssh" "$STATE/data"
install -d -o root -g hatdash -m 0750 "$ETC"

say "6. the game code in $APP"
install -d -m 0755 /opt/hatdash
if [ -d "$APP/.git" ]; then
    git -C "$APP" fetch --quiet origin "$GAME_BRANCH"
    git -C "$APP" checkout --quiet "$GAME_BRANCH"
    git -C "$APP" merge --quiet --ff-only "origin/$GAME_BRANCH"
else
    git clone --quiet --branch "$GAME_BRANCH" "$GAME_REPO" "$APP"
fi
install -d -o root -g hatdash -m 0750 "$APP/private"
note "at $(git -C "$APP" log -1 --format='%h %s')"

say "7. the secret"
if [ ! -s "$ETC/hatdash.env" ]; then
    ( umask 077; printf 'HATDASH_SECRET=%s\n' "$(node -e 'process.stdout.write(require("crypto").randomBytes(32).toString("hex"))')" > "$ETC/hatdash.env" )
    note "made $ETC/hatdash.env (root only). Back it up somewhere safe: without it, today's daily course and the hashes change."
else
    note "kept the existing one"
fi
chown root:root "$ETC/hatdash.env"
chmod 600 "$ETC/hatdash.env"

say "8. the config"
if [ ! -s "$ETC/config.json" ]; then
    # built by node from the example, so no value is ever pasted into JSON by the shell
    ORIGIN="$ORIGIN" node -e '
        const fs = require("fs");
        const c = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
        c.allowedOrigins = process.env.ORIGIN.split(/\s+/).filter(Boolean);
        fs.writeFileSync(process.argv[2], JSON.stringify(c, null, 2) + "\n");
    ' "$APP/deploy/config.example.json" "$ETC/config.json"
    note "made $ETC/config.json"
else
    note "kept the existing one (compare with $APP/deploy/config.example.json after updates)"
fi
# configs made before the referee became its own service: point them at its socket (adds the one key, nothing else)
node -e '
    const fs = require("fs");
    const f = process.argv[1], c = JSON.parse(fs.readFileSync(f, "utf8"));
    c.verify = c.verify || {};
    if (c.verify.socket === undefined) {
        c.verify.socket = "/run/hatdash-verify.sock";
        fs.writeFileSync(f + ".tmp", JSON.stringify(c, null, 2) + "\n");
        fs.renameSync(f + ".tmp", f);
        console.log("   added verify.socket to the config");
    }
' "$ETC/config.json"
chown root:hatdash "$ETC/config.json"
chmod 640 "$ETC/config.json"

say "9. the deploy key and GitHub's host key"
if [ ! -s "$KEY" ]; then
    runuser -u hatdash -- ssh-keygen -q -t ed25519 -N '' -C "hatdash-scores@$DOMAIN" -f "$KEY"
    note "made a new deploy key"
fi
KH="$STATE/.ssh/known_hosts"
if ! runuser -u hatdash -- ssh-keygen -F github.com -f "$KH" >/dev/null 2>&1; then
    tmp=$(mktemp)
    ssh-keyscan -t ed25519 github.com 2>/dev/null > "$tmp"
    fp=$(ssh-keygen -lf "$tmp" | awk '{print $2}')
    if [ "$fp" != "$GITHUB_FP" ]; then
        rm -f "$tmp"
        die "github.com answered with host key $fp, but GitHub publishes $GITHUB_FP. Check https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/githubs-ssh-key-fingerprints ; if GitHub really changed it, run again with GITHUB_FP=<new fingerprint>."
    fi
    cat "$tmp" >> "$KH"
    rm -f "$tmp"
    chown hatdash:hatdash "$KH"
    chmod 600 "$KH"
    note "github.com host key matches the published fingerprint"
fi

say "10. the scores repository"
scores_ready=no
if [ -d "$STATE/scores/.git" ]; then
    scores_ready=yes
    note "already cloned"
elif runuser -u hatdash -- env GIT_SSH_COMMAND="ssh -i $KEY -o IdentitiesOnly=yes -o BatchMode=yes" \
        git clone --quiet "$SCORES_REPO" "$STATE/scores" 2>/dev/null; then
    scores_ready=yes
    note "cloned $SCORES_REPO"
else
    note "could not clone $SCORES_REPO yet: the deploy key is probably not added. See the end."
fi

say "11. hatdash-admin"
cat > /usr/local/bin/hatdash-admin <<'EOF'
#!/bin/sh
# Hat Dash moderation CLI (tools/server-admin.js) with the secret loaded. Run with sudo.
#   sudo hatdash-admin stats | shadow | promote <id> | demote <id> | remove <id> | ban ... | unban ... | bans | publish | audit
#   sudo hatdash-admin --check-config
set -eu
[ "$(id -u)" = 0 ] || { echo "run with sudo" >&2; exit 1; }
set -a; . /etc/hatdash/hatdash.env; set +a
cd /opt/hatdash/hat-dash
if [ "${1:-}" = "--check-config" ]; then
    exec runuser -u hatdash -- /usr/bin/node tools/hosted/server.js --check-config --config /etc/hatdash/config.json
fi
exec runuser -u hatdash -- /usr/bin/node tools/server-admin.js --config /etc/hatdash/config.json "$@"
EOF
chmod 755 /usr/local/bin/hatdash-admin

say "12. the service"
install -m 0644 "$APP/deploy/hatdash.service" /etc/systemd/system/hatdash.service
install -m 0644 "$APP/deploy/hatdash-verifier.socket" /etc/systemd/system/hatdash-verifier.socket
install -m 0644 "$APP/deploy/hatdash-verifier.service" /etc/systemd/system/hatdash-verifier.service
systemctl daemon-reload
hatdash-admin --check-config | tail -n 8
systemctl enable --quiet hatdash-verifier.socket hatdash
systemctl restart hatdash-verifier.socket
systemctl restart hatdash-verifier.service 2>/dev/null || true   # new code for the referee too (it starts on demand otherwise)
systemctl restart hatdash

say "13. Caddy"
caddyfile=$(mktemp)
sed -e "s/scores\.example\.com/$DOMAIN/g" -e "s/you@example\.com/$EMAIL/" "$APP/deploy/Caddyfile" > "$caddyfile"
if [ "$CLOUDFLARE" = yes ]; then
    sed -i -e 's/^\(\s*\)#CF /\1/' "$caddyfile"
    if [ ! -s /etc/caddy/cloudflare-origin.pem ] || [ ! -s /etc/caddy/cloudflare-origin.key ]; then
        rm -f "$caddyfile"
        die "CLOUDFLARE=yes needs the Cloudflare Origin Certificate in /etc/caddy/cloudflare-origin.pem and .key first (deploy/README.md, step 3b)"
    fi
    chown root:caddy /etc/caddy/cloudflare-origin.key && chmod 640 /etc/caddy/cloudflare-origin.key
fi
if [ -s /etc/caddy/Caddyfile ] && ! grep -q 'Hat Dash hosted leaderboard' /etc/caddy/Caddyfile; then
    cp /etc/caddy/Caddyfile "/etc/caddy/Caddyfile.before-hatdash.$(date +%s)"
    note "kept the old Caddyfile next to it"
fi
caddy validate --adapter caddyfile --config "$caddyfile" >/dev/null 2>&1 || { caddy validate --adapter caddyfile --config "$caddyfile"; die "the Caddyfile did not validate"; }
install -m 0644 "$caddyfile" /etc/caddy/Caddyfile
rm -f "$caddyfile"
systemctl enable --quiet caddy
systemctl reload caddy 2>/dev/null || systemctl restart caddy

say "14. firewall (ufw)"
# Cloudflare's published ranges (https://www.cloudflare.com/ips/): keep in step with deploy/Caddyfile
CF_RANGES="173.245.48.0/20 103.21.244.0/22 103.22.200.0/22 103.31.4.0/22 141.101.64.0/18 108.162.192.0/18 190.93.240.0/20 188.114.96.0/20 197.234.240.0/22 198.41.128.0/17 162.158.0.0/15 104.16.0.0/13 104.24.0.0/14 172.64.0.0/13 131.0.72.0/22 2400:cb00::/32 2606:4700::/32 2803:f800::/32 2405:b500::/32 2405:8100::/32 2a06:98c0::/29 2c0f:f248::/32"
ufw default deny incoming >/dev/null
ufw default allow outgoing >/dev/null
ufw allow OpenSSH >/dev/null   # the Lightsail firewall limits SSH to your own address (deploy/README.md, step 2)
# sshd on another port? open that too, or enabling ufw would lock you out
for p in $(sshd -T 2>/dev/null | awk '$1 == "port" {print $2}'); do
    [ "$p" = 22 ] || { ufw allow "$p/tcp" >/dev/null; note "also allowed SSH on port $p"; }
done
if [ "$CLOUDFLARE" = yes ]; then
    # only Cloudflare may reach the web ports: nobody can bypass the proxy (or spoof CF-Connecting-IP)
    ufw delete allow 443/tcp >/dev/null 2>&1 || true
    ufw delete allow 80/tcp >/dev/null 2>&1 || true
    for r in $CF_RANGES; do ufw allow proto tcp from "$r" to any port 443 >/dev/null; done
    note "443 open to Cloudflare's ranges only; 80 closed"
else
    ufw allow 80/tcp >/dev/null
    ufw allow 443/tcp >/dev/null
    note "80 and 443 open (Let's Encrypt needs 80)"
fi
ufw --force enable >/dev/null
note "$(ufw status | head -1)"

say "15. time sync (chrony)"
# the Amazon Time Sync Service, when reachable from the instance; Ubuntu's pool otherwise
if ! grep -q '169.254.169.123' /etc/chrony/chrony.conf; then
    echo 'server 169.254.169.123 prefer iburst minpoll 4 maxpoll 4' >> /etc/chrony/chrony.conf
fi
systemctl enable --quiet chrony
systemctl restart chrony
# security updates without anybody logging in (Ubuntu's default; made sure of here)
apt-get install -y -qq unattended-upgrades >/dev/null
printf 'APT::Periodic::Update-Package-Lists "1";
APT::Periodic::Unattended-Upgrade "1";
' > /etc/apt/apt.conf.d/20auto-upgrades
note "$(chronyc tracking 2>/dev/null | grep -E '^(Reference ID|System time)' | tr -s ' ' | paste -sd ';' -)"

say "16. nightly backup"
install -d -m 0700 /var/backups/hatdash
cat > /usr/local/sbin/hatdash-backup <<'EOF'
#!/bin/sh
# Hat Dash: the data directory and the secret, once a night; the last 14 are kept.
set -eu
umask 077
out=/var/backups/hatdash/hatdash-$(date -u +%Y-%m-%d).tgz
tar czf "$out.tmp" -C / var/lib/hatdash/data etc/hatdash
mv "$out.tmp" "$out"
ls -1t /var/backups/hatdash/hatdash-*.tgz | tail -n +15 | xargs -r rm -f
EOF
chmod 700 /usr/local/sbin/hatdash-backup
cat > /etc/systemd/system/hatdash-backup.service <<'EOF'
[Unit]
Description=Hat Dash nightly backup
[Service]
Type=oneshot
ExecStart=/usr/local/sbin/hatdash-backup
EOF
cat > /etc/systemd/system/hatdash-backup.timer <<'EOF'
[Unit]
Description=Hat Dash nightly backup
[Timer]
OnCalendar=*-*-* 03:30:00
RandomizedDelaySec=30m
Persistent=true
[Install]
WantedBy=timers.target
EOF
systemctl daemon-reload
systemctl enable --quiet --now hatdash-backup.timer
note "to /var/backups/hatdash (14 kept). Copy them off the box now and then: they hold the secret."

say "17. health"
ok=no
for i in 1 2 3 4 5 6 7 8 9 10; do
    if curl -fsS http://127.0.0.1:8790/health; then echo; ok=yes; break; fi
    sleep 2
done
[ "$ok" = yes ] || die "the server is not answering: sudo journalctl -u hatdash -n 50"
systemctl is-active --quiet hatdash-verifier.socket || die "the referee socket is not up: sudo systemctl status hatdash-verifier.socket"

say "done"
if [ "$scores_ready" != yes ]; then
    echo
    echo "   NEXT: add this deploy key to the scores repository, with write access:"
    echo "   GitHub -> the scores repository -> Settings -> Deploy keys -> Add deploy key -> 'Allow write access'"
    echo
    sed 's/^/      /' "$KEY.pub"
    echo
    echo "   Then run this script again (same command)."
fi
echo
echo "   Check from your own computer:  curl https://$DOMAIN/health"
echo "   Logs:                          sudo journalctl -u hatdash -f"
echo "   Moderation:                    sudo hatdash-admin stats"
