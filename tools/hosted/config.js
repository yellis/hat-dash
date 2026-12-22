'use strict';
/*
 * Hat Dash hosted server - configuration.
 *
 * Read from, in order (later wins):
 *   1. the defaults below
 *   2. a JSON file: --config <file> or HATDASH_CONFIG=<file> (keep it OUTSIDE the repository;
 *      deploy/config.example.json is a starting point)
 *   3. environment variables (HATDASH_*, listed in ENV below)
 *
 * The HMAC secret comes from HATDASH_SECRET (deploy/setup.sh writes it into a
 * root-only env file that systemd reads). It may also be given as "secret" in
 * the JSON file, which --check-config warns about.
 *
 *     node tools/hosted/server.js --check-config [--config file]
 */
const fs = require('fs');
const path = require('path');
const os = require('os');

const ROOT = path.join(__dirname, '..', '..');

const DEFAULTS = {
    host: '127.0.0.1',          // Caddy (or Cloudflare Tunnel) sits in front; never expose this port directly
    port: 8790,
    adminPort: 8791,            // 127.0.0.1 only, for tools/server-admin.js; 0 = off
    dataDir: null,              // default: $STATE_DIRECTORY (systemd) or ../hatdash-data next to the repository
    allowedOrigins: [],         // e.g. ["https://yellis.github.io"]; exact match, no wildcards
    requireOrigin: true,        // POST/GET on /api/course and /api/submit must carry an allowed Origin
    trustProxy: false,          // false | "x-real-ip" | "cloudflare" (see docs/LEADERBOARD.md, Hosted mode)
    trustedProxies: ['127.0.0.1', '::1'], // proxy headers are believed only from these socket addresses
    publish: {
        repoPath: null,         // a local clone of the scores repository; null = do not publish
        branch: 'main',
        file: 'scores.json',
        intervalSec: 600,
        deployKey: null,        // path to the private deploy key (ssh); null = git's own ssh setup
        gitName: 'hat-dash-referee',
        gitEmail: 'hat-dash-referee@users.noreply.github.com',
        squashDays: 0           // > 0: replace the scores repository's history by one commit this often (force push)
    },
    freshness: {
        graceSec: 120,          // network, menus, the game over screen, a slow start
        pauseSec: 600,          // the game pauses while the tab is hidden; at most this much in total
        earlyTolerance: 0.02,   // a run may arrive this fraction faster than its length ...
        earlySlackSec: 2,       // ... minus this many seconds (clock and frame jitter)
        tokenMaxAgeSec: 90      // the client refetches a course older than this before starting a run
    },
    limits: {                   // token buckets: burst, refill per minute
        // per address (IPv4, or IPv6 per /64): generous, because a school, an
        // office or a mobile carrier puts many players behind one address
        coursePerIp: { burst: 120, perMin: 60 },
        courseGlobal: { burst: 600, perMin: 12000 },
        submitPerIp: { burst: 30, perMin: 30 },
        submitPerDevice: { burst: 6, perMin: 6 }, // device ids are chosen by the client: a courtesy limit, not a defence
        submitGlobal: { burst: 60, perMin: 1200 },
        resultPerIp: { burst: 120, perMin: 120 },
        scoresPerIp: { burst: 10, perMin: 30 },
        mePerIp: { burst: 30, perMin: 30 },        // POST /api/me (a player's hat and link)
        mePerDevice: { burst: 10, perMin: 10 },
        countPerIp: { burst: 120, perMin: 120 },   // POST /api/count (games and jumps): a page sends at most 3 a minute
        countGlobal: { burst: 600, perMin: 12000 },
        maxKeys: 50000          // buckets remembered per limiter (oldest forgotten first)
    },
    // verification runs in separate child processes with an empty environment
    // (no secret). workers "auto" = min(CPU cores, memory / 110 MB), at most 8.
    // socket: the separate verifier service (tools/hosted/verifier.js, deploy/hatdash-verifier.*),
    // which runs as another user with no network and no access to the secret or the data.
    // null = child processes of this server (same user: for testing and small setups).
    verify: { workers: 'auto', timeoutMs: 15000, workerMemoryMb: 160, socket: null },
    queue: { max: 500 },        // runs waiting to be refereed (on disk, survives restarts); full = 503
    // Switches, changeable WITHOUT a restart: edit the config file (it is
    // re-read within seconds) or send SIGHUP. Published in scores.json, so the
    // page can say what is going on.
    switches: {
        submits: true,          // false: /api/submit answers 503 "paused"
        tokens: true,           // false: no new courses; every run is offline
        shadow: 'off',          // 'off' | 'all' | 'except-daily': hold accepted runs back for review
        minScore: 0,            // runs below this are not taken (the page hides Submit for them too)
        notice: null,           // a short text shown on the page, e.g. "Submissions paused for maintenance"
        links: true,            // false: scores.json publishes no profile links (runs are still taken)
        rankedDefault: true,    // false: players who never chose start unranked (fewer course requests on a busy day)
        counts: true            // false: games and jumps are not counted; pages stop sending and show no numbers
    },
    // The public games and jumps (counts.js) are the pages' own word. The most one address can add
    // in a UTC day; more is dropped without saying so. A school or office shares one address.
    counts: { gamesPerAddressDay: 2000, jumpsPerAddressDay: 60000 },
    strikes: true,              // false: failed replays are rejected but nobody collects strikes
    bodyMaxBytes: 72000,        // a replay code is at most 60,000 characters
    usedTokensMax: 100000,      // spent course tokens remembered (for their validity window); full = 503
    shadowMax: 1000,            // shadowed runs kept for review
    shadowDays: 90,
    historyPerPlayer: 20,       // recent submissions per device / IP hash handed to the judge (memory only)
    audit: { maxBytes: 10 * 1024 * 1024, files: 5, retentionDays: 30 },
    judge: { path: path.join(ROOT, 'private', 'judge.js'), timeoutMs: 2000, stats: 'auto' },
    blocklistFile: null,        // default: <dataDir>/blocklist.txt (one word per line)
    responseJitterMs: [20, 120],// every submit answer waits a random time in this range
    // Strikes and the penalty box also on the (daily-rotating) address hash.
    // Off by default: many players can share one address.
    strikeByIp: false,
    flushMs: 1000,              // state is written at most this often (and on shutdown)
    // TEST ONLY. Accept runs that arrive sooner than they could have been played
    // (hand-stepped browser tests). Never set this on a real server: it brings
    // back offline brute force. It can only be set here, never by a client.
    testRelaxLowerBound: false
};

const ENV = {
    HATDASH_SECRET: 'secret',
    HATDASH_HOST: 'host',
    HATDASH_PORT: 'port',
    HATDASH_ADMIN_PORT: 'adminPort',
    HATDASH_DATA_DIR: 'dataDir',
    HATDASH_ALLOWED_ORIGINS: 'allowedOrigins',   // comma separated
    HATDASH_TRUST_PROXY: 'trustProxy',
    HATDASH_SCORES_REPO: 'publish.repoPath',
    HATDASH_SCORES_BRANCH: 'publish.branch',
    HATDASH_DEPLOY_KEY: 'publish.deployKey',
    HATDASH_PUBLISH_INTERVAL: 'publish.intervalSec',
    HATDASH_VERIFY_SOCKET: 'verify.socket'
};

const isMap = (x) => !!x && typeof x == 'object' && !Array.isArray(x);

function merge(into, from) {
    for (const k of Object.keys(from || {})) {
        if (isMap(from[k]) && isMap(into[k])) merge(into[k], from[k]);
        else into[k] = from[k];
    }
    return into;
}

function setPath(obj, dotted, value) {
    const parts = dotted.split('.');
    let o = obj;
    for (const p of parts.slice(0, -1)) o = o[p] = isMap(o[p]) ? o[p] : {};
    o[parts[parts.length - 1]] = value;
}

function argValue(argv, name) {
    const i = argv.indexOf(name);
    return i >= 0 ? argv[i + 1] : null;
}

/** Returns { cfg, errors, warnings, file }. Never throws for bad values: --check-config reports them. */
function load(argv, env) {
    argv = argv || process.argv.slice(2);
    env = env || process.env;
    const cfg = merge({}, JSON.parse(JSON.stringify(DEFAULTS)));
    const errors = [], warnings = [];
    const file = argValue(argv, '--config') || env.HATDASH_CONFIG || null;
    let fileHadSecret = false;
    if (file) {
        try {
            const json = JSON.parse(fs.readFileSync(file, 'utf8'));
            if (!isMap(json)) throw new Error('not a JSON object');
            for (const k of Object.keys(json)) {
                if (k.startsWith('_')) continue; // "_comment" keys
                if (!(k in DEFAULTS) && k !== 'secret') warnings.push('unknown setting "' + k + '" (ignored)');
            }
            fileHadSecret = 'secret' in json;
            merge(cfg, json);
        } catch (e) {
            errors.push('config file ' + file + ': ' + e.message);
        }
    }
    for (const [name, key] of Object.entries(ENV)) {
        if (env[name] == null || env[name] === '') continue;
        let v = env[name];
        if (key === 'allowedOrigins') v = v.split(',').map((s) => s.trim()).filter(Boolean);
        else if (/port|intervalSec/i.test(key)) v = Number(v);
        else if (key === 'trustProxy' && /^(false|off|0|none)$/i.test(v)) v = false;
        setPath(cfg, key, v);
    }
    if (!cfg.dataDir) cfg.dataDir = env.STATE_DIRECTORY ? env.STATE_DIRECTORY.split(':')[0] : path.join(ROOT, '..', 'hatdash-data');
    cfg.dataDir = path.resolve(cfg.dataDir);
    if (!cfg.blocklistFile) cfg.blocklistFile = path.join(cfg.dataDir, 'blocklist.txt');

    // ------------------------------------------------------------ validation
    if (typeof cfg.secret != 'string' || cfg.secret.length < 32) {
        errors.push('HATDASH_SECRET must be set to at least 32 characters (deploy/setup.sh generates one)');
    } else if (fileHadSecret) {
        warnings.push('the secret is in the config file; prefer HATDASH_SECRET in a root-only env file');
    }
    const port = (p) => Number.isInteger(p) && p >= 0 && p < 65536;
    if (!port(cfg.port) || cfg.port === 0) errors.push('port must be 1..65535');
    if (!port(cfg.adminPort)) errors.push('adminPort must be 0..65535 (0 = off)');
    if (cfg.adminPort && cfg.adminPort === cfg.port) errors.push('adminPort must differ from port');
    if (!Array.isArray(cfg.allowedOrigins) || cfg.allowedOrigins.some((o) => typeof o != 'string' || !/^https?:\/\/[A-Za-z0-9.-]+(:\d+)?$/.test(o))) {
        errors.push('allowedOrigins must be a list like ["https://user.github.io"] (scheme://host[:port], no path, no slash at the end)');
    } else if (!cfg.allowedOrigins.length) {
        warnings.push('allowedOrigins is empty: no browser will be able to use this server');
    } else if (cfg.allowedOrigins.some((o) => o.startsWith('http://') && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(o))) {
        warnings.push('an allowed origin uses plain http');
    }
    if (![false, 'x-real-ip', 'cloudflare'].includes(cfg.trustProxy)) errors.push('trustProxy must be false, "x-real-ip" or "cloudflare"');
    if (cfg.trustProxy === 'cloudflare') {
        warnings.push('trustProxy "cloudflare" reads CF-Connecting-IP from the proxy: only right when Cloudflare connects straight to this process. Behind deploy/Caddyfile (which removes that header and sets X-Real-IP) use "x-real-ip", or every player shares one address');
    } else if (!cfg.trustProxy && (cfg.host === '127.0.0.1' || cfg.host === '::1' || cfg.host === 'localhost')) {
        warnings.push('trustProxy is off and the server listens on localhost: behind a proxy every player would share the address of the proxy, and its rate limits. With deploy/Caddyfile use "x-real-ip"');
    }
    if (cfg.trustProxy && cfg.host !== '127.0.0.1' && cfg.host !== '::1' && cfg.host !== 'localhost') {
        warnings.push('trustProxy is on but host is ' + cfg.host + ': anybody who can reach this port directly can pick their own address');
    }
    if (!Array.isArray(cfg.trustedProxies)) errors.push('trustedProxies must be a list of addresses');
    const p = cfg.publish;
    if (p.repoPath != null && typeof p.repoPath != 'string') errors.push('publish.repoPath must be a path or null');
    if (p.repoPath && !fs.existsSync(path.join(p.repoPath, '.git'))) warnings.push('publish.repoPath ' + p.repoPath + ' is not a git clone (yet)');
    if (!p.repoPath) warnings.push('publish.repoPath is not set: the board will not be published to GitHub Pages');
    if (!/^[A-Za-z0-9._\/-]{1,100}$/.test(String(p.branch)) || String(p.branch).startsWith('-')) errors.push('publish.branch looks wrong');
    if (!/^[A-Za-z0-9._-]{1,100}\.json$/.test(String(p.file))) errors.push('publish.file must be a plain file name ending in .json');
    if (!(Number(p.intervalSec) >= 5)) errors.push('publish.intervalSec must be at least 5');
    if (!(Number(p.squashDays) >= 0)) errors.push('publish.squashDays must be a number >= 0 (0 = never)');
    // the key path ends up inside GIT_SSH_COMMAND, which git hands to a shell: plain characters only
    if (p.deployKey != null && !/^[A-Za-z0-9_.\/:\\-]{1,200}$/.test(String(p.deployKey))) errors.push('publish.deployKey: use a path made of letters, digits, . _ - / only');
    else if (p.deployKey && !fs.existsSync(p.deployKey)) warnings.push('publish.deployKey ' + p.deployKey + ' does not exist');
    if (!/^[A-Za-z0-9 ._-]{1,60}$/.test(String(p.gitName)) || !/^[A-Za-z0-9._+@-]{3,100}$/.test(String(p.gitEmail))) errors.push('publish.gitName / gitEmail: plain characters only');
    const f = cfg.freshness;
    for (const k of ['graceSec', 'pauseSec', 'earlySlackSec', 'tokenMaxAgeSec']) if (!(Number(f[k]) >= 0)) errors.push('freshness.' + k + ' must be a number >= 0');
    if (!(f.earlyTolerance >= 0 && f.earlyTolerance < 0.5)) errors.push('freshness.earlyTolerance must be between 0 and 0.5');
    if (f.tokenMaxAgeSec >= f.graceSec) warnings.push('freshness.tokenMaxAgeSec should be well below graceSec, or a course fetched just before a long idle can expire');
    for (const [k, v] of Object.entries(cfg.limits)) {
        if (k === 'maxKeys') { if (!(v >= 100)) errors.push('limits.maxKeys must be >= 100'); continue; }
        if (!isMap(v) || !(v.burst >= 1) || !(v.perMin > 0)) errors.push('limits.' + k + ' needs { burst >= 1, perMin > 0 }');
    }
    const vf = cfg.verify;
    if (vf.workers === 'auto') vf.workers = Math.max(1, Math.min(os.cpus().length, Math.floor(os.totalmem() / (110 * 1024 * 1024)), 8));
    if (!(Number.isInteger(vf.workers) && vf.workers >= 1 && vf.workers <= 16)) errors.push('verify.workers must be "auto" or 1..16');
    if (!(vf.timeoutMs >= 1000)) errors.push('verify.timeoutMs must be >= 1000');
    if (vf.socket != null && (typeof vf.socket != 'string' || !vf.socket)) errors.push('verify.socket must be a path or null');
    if (vf.socket == null) warnings.push('verify.socket is not set: replays are refereed by child processes running as the same user as this server (see deploy/hatdash-verifier.service)');
    if (!(Number.isInteger(cfg.queue.max) && cfg.queue.max >= 1)) errors.push('queue.max must be an integer >= 1');
    const sw = cfg.switches;
    if (typeof sw.submits != 'boolean' || typeof sw.tokens != 'boolean') errors.push('switches.submits and switches.tokens must be true or false');
    if (!['off', 'all', 'except-daily'].includes(sw.shadow)) errors.push('switches.shadow must be "off", "all" or "except-daily"');
    if (!(Number.isInteger(sw.minScore) && sw.minScore >= 0)) errors.push('switches.minScore must be an integer >= 0');
    if (sw.notice != null && (typeof sw.notice != 'string' || sw.notice.length > 300)) errors.push('switches.notice must be null or text of at most 300 characters');
    if (typeof sw.links != 'boolean') errors.push('switches.links must be true or false');
    if (typeof sw.rankedDefault != 'boolean') errors.push('switches.rankedDefault must be true or false');
    if (typeof sw.counts != 'boolean') errors.push('switches.counts must be true or false');
    for (const k of ['gamesPerAddressDay', 'jumpsPerAddressDay']) if (!isMap(cfg.counts) || !(Number.isInteger(cfg.counts[k]) && cfg.counts[k] >= 0)) errors.push('counts.' + k + ' must be an integer >= 0');
    if (typeof cfg.strikes != 'boolean' || typeof cfg.strikeByIp != 'boolean') errors.push('strikes and strikeByIp must be true or false');
    if (!(cfg.bodyMaxBytes >= 1000 && cfg.bodyMaxBytes <= 1000000)) errors.push('bodyMaxBytes must be 1000..1000000');
    if (!Array.isArray(cfg.responseJitterMs) || cfg.responseJitterMs.length !== 2 || !(cfg.responseJitterMs[0] >= 0) || !(cfg.responseJitterMs[1] >= cfg.responseJitterMs[0])) {
        errors.push('responseJitterMs must be [min, max]');
    }
    if (cfg.testRelaxLowerBound === true) {
        warnings.push('testRelaxLowerBound is ON: runs may arrive sooner than they could be played. TEST ONLY, never on a real server.');
    } else if (cfg.testRelaxLowerBound !== false) {
        errors.push('testRelaxLowerBound must be true or false');
    }
    return { cfg, errors, warnings, file };
}

/** The config with the secret blanked, for printing. */
function redacted(cfg) {
    const c = JSON.parse(JSON.stringify(cfg));
    if (c.secret) c.secret = '(set, ' + c.secret.length + ' characters)';
    return c;
}

module.exports = { load, redacted, DEFAULTS, ROOT };
