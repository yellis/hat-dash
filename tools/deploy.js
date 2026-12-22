#!/usr/bin/env node
/*
 * Hat Dash - put a commit live on the preview or on hat-dash.com, then check it.
 *
 *   node tools/deploy.js preview        the private preview (hat-dash-preview.*.workers.dev)
 *   node tools/deploy.js prod           https://hat-dash.com/
 *   node tools/deploy.js status         which commit each one is running
 *
 * Options:
 *   --ref <git ref>   what to deploy (default origin/main, after a fetch: what
 *                     is pushed, so what GitHub's tests ran on)
 *   --dir <path>      the clean checkout to deploy from (default: this
 *                     repository's worktree named hatdash-deploy)
 *   --here            deploy this checkout as it is (GitHub Actions); its
 *                     tracked files must be unchanged
 *   --no-test         skip `node tools/test.js` first (the Deploy workflow
 *                     passes it when the Tests workflow already passed on
 *                     that exact commit)
 *   --dry-run         everything except the upload and the checks
 *
 * Which config "prod" uses: deploy/soon/wrangler.jsonc (the countdown, real
 * site behind the password) until LAUNCH_AT in deploy/soon/worker.js, then
 * wrangler.jsonc at the root (assets only). The preview is
 * deploy/preview/wrangler.jsonc. Secrets (PREVIEW_PASSWORD) are not touched.
 *
 * Credentials: wrangler's own. On the owner's PC, `npx wrangler login` (already
 * done); in GitHub Actions, CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID.
 * Nothing here reads, prints or stores them.
 *
 * Every deploy is labelled with its commit (wrangler --tag/--message), so
 * `status` and the Cloudflare dashboard say what is live. Roll back: Workers &
 * Pages -> the Worker -> Deployments -> an earlier one -> Rollback, or
 * `node tools/deploy.js prod --ref <older commit>`.
 * The plan this belongs to: docs/GO-LIVE.md and docs/RUNBOOK.md, "Deploying".
 */
'use strict';

const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

// One wrangler version everywhere (it runs with the deploy token in CI).
const WRANGLER = 'wrangler@4.168.0';

const TARGETS = {
    preview: { config: 'deploy/preview/wrangler.jsonc', url: 'https://hat-dash-preview.yellis.workers.dev' },
    soon: { config: 'deploy/soon/wrangler.jsonc', url: 'https://hat-dash.com' },
    site: { config: 'wrangler.jsonc', url: 'https://hat-dash.com' }
};

function fail(msg) {
    console.error('\ndeploy: ' + msg);
    process.exit(1);
}

// On Windows npx is a .cmd, which needs a shell, so arguments are quoted here.
const WIN = process.platform === 'win32';
const quote = (a) => (WIN && /[\s"]/.test(a) ? '"' + a.replace(/"/g, '') + '"' : a);

function run(cmd, args, opts) {
    const shell = WIN && cmd === 'npx';
    const r = spawnSync(cmd, shell ? args.map(quote) : args, Object.assign({ encoding: 'utf8', shell }, opts));
    if (r.error) fail(cmd + ': ' + r.error.message);
    return r;
}

function git(dir, args) {
    const r = run('git', ['-C', dir].concat(args));
    if (r.status !== 0) fail('git ' + args.join(' ') + ' failed:\n' + r.stderr);
    return r.stdout.trim();
}

function wrangler(dir, args, capture) {
    const r = run('npx', ['--yes', WRANGLER].concat(args), {
        cwd: dir,
        stdio: capture ? ['ignore', 'pipe', 'pipe'] : 'inherit'
    });
    return r;
}

function parseArgs(argv) {
    const o = { cmd: argv[0], ref: 'origin/main', dir: null, here: false, test: true, dryRun: false };
    for (let i = 1; i < argv.length; i++) {
        const a = argv[i];
        if (a === '--ref') o.ref = argv[++i];
        else if (a === '--dir') o.dir = argv[++i];
        else if (a === '--here') o.here = true;
        else if (a === '--no-test') o.test = false;
        else if (a === '--dry-run') o.dryRun = true;
        else fail('unknown option ' + a);
    }
    if (!['preview', 'prod', 'status'].includes(o.cmd)) {
        fail('usage: node tools/deploy.js preview|prod|status [--ref <ref>] [--dir <path>] [--here] [--no-test] [--dry-run]');
    }
    return o;
}

const ROOT = path.resolve(__dirname, '..');

/** The worktree of this repository whose folder is named hatdash-deploy. */
function deployDir(o) {
    if (o.here) return ROOT;
    if (o.dir) return path.resolve(o.dir);
    const list = git(ROOT, ['worktree', 'list', '--porcelain']);
    const found = list.split('\n')
        .filter((l) => l.startsWith('worktree '))
        .map((l) => l.slice(9))
        .find((p) => path.basename(p) === 'hatdash-deploy');
    if (!found) fail('no worktree named hatdash-deploy; make one (docs/GO-LIVE.md, "The private preview" step 2) or pass --dir');
    return found;
}

function launchAt(dir) {
    const src = fs.readFileSync(path.join(dir, 'deploy/soon/worker.js'), 'utf8');
    const m = /const LAUNCH_AT = '([^']+)'/.exec(src);
    if (!m || isNaN(Date.parse(m[1]))) fail('could not read LAUNCH_AT in deploy/soon/worker.js');
    return Date.parse(m[1]);
}

function targetFor(cmd, dir) {
    if (cmd === 'preview') return Object.assign({ name: 'preview' }, TARGETS.preview);
    return Date.now() < launchAt(dir)
        ? Object.assign({ name: 'prod (countdown until launch)' }, TARGETS.soon)
        : Object.assign({ name: 'prod' }, TARGETS.site);
}

async function get(url, headers) {
    const res = await fetch(url, { redirect: 'manual', headers: headers || {}, cache: 'no-store' });
    const body = Buffer.from(await res.arrayBuffer());
    return { status: res.status, body };
}

/** What must be true of the live site once the new version is serving. */
async function check(target, dir) {
    const local = (p) => fs.readFileSync(path.join(dir, p));
    const checks = [];
    if (target.config === TARGETS.preview.config) {
        checks.push(['/ asks for the password (401)', async () => (await get(target.url + '/')).status === 401]);
    } else if (target.config === TARGETS.soon.config) {
        checks.push(['/ shows the countdown (200)', async () => {
            const r = await get(target.url + '/');
            return r.status === 200 && r.body.toString('utf8').includes('/_soon/soon.js');
        }]);
        checks.push(['/play/img/icon-192.png is this commit\'s file', async () => {
            const r = await get(target.url + '/play/img/icon-192.png');
            return r.status === 200 && r.body.equals(local('play/img/icon-192.png'));
        }]);
    } else {
        for (const p of ['play/js/config.js', 'play/index.html', 'index.html']) {
            // Cloudflare redirects /x/index.html to /x/, so ask for the folder.
            const at = '/' + p.replace(/index\.html$/, '');
            checks.push([at + ' is this commit\'s ' + p, async () => {
                const r = await get(target.url + at);
                return r.status === 200 && r.body.equals(local(p));
            }]);
        }
    }
    // A new version can take a few seconds to reach every Cloudflare location.
    for (const [label, test] of checks) {
        let ok = false;
        for (let i = 0; i < 12 && !ok; i++) {
            try { ok = await test(); } catch (e) { ok = false; }
            if (!ok) await new Promise((r) => setTimeout(r, 5000));
        }
        console.log((ok ? '  ok    ' : '  FAIL  ') + label);
        if (!ok) return false;
    }
    return true;
}

function status(dir) {
    for (const [name, t] of [['preview', TARGETS.preview], ['hat-dash.com', TARGETS.site]]) {
        const r = wrangler(dir, ['deployments', 'status', '-c', t.config], true);
        const out = (r.stdout || '') + (r.stderr || '');
        const created = /Created:\s+(\S+)/.exec(out);
        const msg = /^\s*Message:\s+(.*)$/m.exec(out);
        console.log(name.padEnd(14) + (created ? created[1] : '?') + '  ' + (msg && msg[1].trim() !== '-' ? msg[1].trim() : '(no label: deployed by hand)'));
    }
}

async function main() {
    const o = parseArgs(process.argv.slice(2));
    const dir = deployDir(o);

    if (o.cmd === 'status') return status(dir);

    let sha;
    if (o.here) {
        if (git(dir, ['status', '--porcelain', '--untracked-files=no'])) fail('this checkout has changed files; --here deploys only a clean checkout');
        sha = git(dir, ['rev-parse', 'HEAD']);
    } else {
        if (git(dir, ['status', '--porcelain', '--untracked-files=no'])) fail(dir + ' has changed files; it is only for deploying, so it should not');
        git(ROOT, ['fetch', '--quiet', 'origin']);
        sha = git(ROOT, ['rev-parse', '--verify', o.ref + '^{commit}']);
        git(dir, ['checkout', '--quiet', '--detach', sha]);
    }
    const subject = git(dir, ['log', '-1', '--format=%s', sha]);
    const target = targetFor(o.cmd, dir);
    console.log('Deploying ' + sha.slice(0, 7) + ' "' + subject + '"\n  to ' + target.name + ' (' + target.url + ', ' + target.config + ')\n  from ' + dir);

    if (o.test) {
        console.log('\nTests first (node tools/test.js)...');
        const t = run('node', ['tools/test.js'], { cwd: dir, stdio: 'inherit' });
        if (t.status !== 0) fail('tests failed: nothing was deployed');
    }

    // plain characters only: it passes through a shell on Windows
    const label = (sha.slice(0, 7) + ' ' + subject).replace(/[^A-Za-z0-9 ,.:()'\/-]/g, '').slice(0, 100);
    const args = ['deploy', '-c', target.config, '--tag', sha.slice(0, 7), '--message', label];
    if (o.dryRun) args.push('--dry-run');
    console.log('\nwrangler ' + args.join(' '));
    const d = wrangler(dir, args, false);
    if (d.status !== 0) fail('wrangler deploy failed: see above; the site still runs the previous version');
    if (o.dryRun) return console.log('\nDry run: nothing uploaded.');

    console.log('\nChecking ' + target.url + ' ...');
    if (!(await check(target, dir))) fail('deployed, but a check failed. Look at the site; roll back with --ref <the previous commit> or in the dashboard (Deployments -> Rollback)');
    console.log('\nLive: ' + sha.slice(0, 7) + ' on ' + target.name + '.');
}

main().catch((e) => fail(e && e.stack || String(e)));
