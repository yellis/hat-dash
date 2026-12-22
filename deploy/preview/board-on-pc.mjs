#!/usr/bin/env node
/*
 * Hat Dash - the preview's leaderboard, run from your own computer ($0).
 *
 * Starts the hosted server (tools/hosted/server.js) on 127.0.0.1, opens a
 * free Cloudflare quick tunnel to it (cloudflared, no account needed, a new
 * random https://*.trycloudflare.com address each time), and tells the
 * preview Worker that address (the BOARD_ORIGIN secret), so the preview's
 * /play/api reaches this server behind the preview password.
 * docs/GO-LIVE.md, "The preview's leaderboard".
 *
 *   node deploy/preview/board-on-pc.mjs           (Ctrl-C stops both; the board's data stays)
 *
 * Needs: cloudflared (winget install --id Cloudflare.cloudflared) and
 * `npx wrangler login` done once. Run it from a clean checkout of main (the
 * same commit the preview was deployed from): the referee must run the same
 * engine as the page.
 *
 * Data, the HMAC secret and the log live in %LOCALAPPDATA%\hatdash-preview-board
 * (or ~/.hatdash-preview-board), outside the repository. Only for the preview:
 * the quick tunnel has no uptime promise, and the board is down whenever this
 * computer is off. Launch uses Lightsail (deploy/README.md).
 */
import { spawn, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const PREVIEW = process.env.PREVIEW_ORIGIN || 'https://hat-dash-preview.yellis.workers.dev';
const PORT = Number(process.env.BOARD_PORT || 18790);
const HOME = process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'hatdash-preview-board') : path.join(os.homedir(), '.hatdash-preview-board');
const DATA = path.join(HOME, 'data');
const WRANGLER = ['--yes', 'wrangler@4'];
const CONFIG = path.join(ROOT, 'deploy', 'preview', 'wrangler.jsonc');

fs.mkdirSync(DATA, { recursive: true });
const secretFile = path.join(HOME, 'secret');
if (!fs.existsSync(secretFile)) fs.writeFileSync(secretFile, crypto.randomBytes(32).toString('hex'), { mode: 0o600 });
const log = fs.createWriteStream(path.join(HOME, 'server.log'), { flags: 'a' });
const say = (s) => console.log('[board] ' + s);

function findCloudflared() {
    const candidates = ['cloudflared', 'C:\\Program Files (x86)\\cloudflared\\cloudflared.exe', 'C:\\Program Files\\cloudflared\\cloudflared.exe'];
    for (const c of candidates) {
        const r = spawnSync(c, ['--version'], { stdio: 'ignore' });
        if (r.status === 0) return c;
    }
    console.error('cloudflared not found: winget install --id Cloudflare.cloudflared');
    process.exit(1);
}

const children = [];
let stopping = false;
function stop(code) {
    stopping = true;
    for (const c of children) try { c.kill(); } catch (e) { }
    process.exit(code);
}
process.on('SIGINT', () => { say('stopping'); stop(0); });

// 1. the leaderboard server
const server = spawn(process.execPath, [path.join(ROOT, 'tools', 'hosted', 'server.js')], {
    cwd: ROOT,
    env: Object.assign({}, process.env, {
        HATDASH_SECRET: fs.readFileSync(secretFile, 'utf8').trim(),
        HATDASH_HOST: '127.0.0.1',
        HATDASH_PORT: String(PORT),
        HATDASH_ADMIN_PORT: String(PORT + 1),
        HATDASH_DATA_DIR: DATA,
        HATDASH_ALLOWED_ORIGINS: PREVIEW,
        // the preview Worker sends the player's address as X-Real-IP; cloudflared connects from 127.0.0.1
        HATDASH_TRUST_PROXY: 'x-real-ip'
    }),
    stdio: ['ignore', 'pipe', 'pipe']
});
children.push(server);
server.stdout.pipe(log);
server.stderr.pipe(log);
server.on('exit', (c) => { say('server exited (' + c + '), see ' + path.join(HOME, 'server.log') + ' (port busy? set BOARD_PORT)'); setTimeout(() => stop(1), 200); });
say('server on 127.0.0.1:' + PORT + ', data in ' + DATA);

// 2. the quick tunnel; it prints its address on stderr. HTTP/2, because many
// networks block the default QUIC (UDP). If it fails or drops, a new one is
// started after a pause (Cloudflare answers 429 to quick tunnels asked for too
// often), and the preview is told the new address.
const CLOUDFLARED = findCloudflared();
let tunnel = null;
function startTunnel(attempt) {
    tunnel = spawn(CLOUDFLARED, ['tunnel', '--no-autoupdate', '--protocol', 'http2', '--url', 'http://127.0.0.1:' + PORT], { stdio: ['ignore', 'pipe', 'pipe'] });
    children.push(tunnel);
    // connect once cloudflared has both an address and a live connection to Cloudflare
    // (not by fetching the address from here: this computer's DNS may not know it yet)
    let origin = null, registered = false, done = false;
    const watch = (chunk) => {
        log.write(chunk);
        const text = String(chunk);
        const m = !origin && /https:\/\/[a-z0-9-]+\.trycloudflare\.com/.exec(text);
        if (m) { origin = m[0]; say('tunnel ' + origin); }
        if (/Registered tunnel connection/.test(text)) registered = true;
        if (origin && registered && !done) { done = true; connect(origin); }
    };
    tunnel.stdout.on('data', watch);
    tunnel.stderr.on('data', watch);
    tunnel.on('exit', (c) => {
        if (stopping) return;
        const wait = Math.min(10, attempt + 1) * 60;
        say('tunnel ' + (done ? 'dropped' : 'failed') + ' (' + c + '; see ' + path.join(HOME, 'server.log') + '), trying again in ' + wait / 60 + ' min');
        setTimeout(() => startTunnel(done ? 0 : attempt + 1), wait * 1000);
    });
}
startTunnel(0);

// 3. tell the preview Worker (a secret, so it survives redeploys and the address is not in the repository)
function connect(origin) {
    const r = spawnSync('npx', WRANGLER.concat(['secret', 'put', 'BOARD_ORIGIN', '-c', CONFIG]), { input: origin + '\n', cwd: ROOT, shell: process.platform === 'win32', encoding: 'utf8' });
    if (r.status !== 0) {
        say('could not set BOARD_ORIGIN (is `npx wrangler login` done?):\n' + (r.stderr || r.stdout));
        stop(1);
    }
    say('the preview now uses this board: ' + PREVIEW + '/play/  (a new tunnel address can take about 5 minutes to answer; until then ranked runs say offline. Ctrl-C to stop)');
}
