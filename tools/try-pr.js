#!/usr/bin/env node
/*
 * Hat Dash - try somebody's pull request on your own machine, safely.
 *
 *     node tools/try-pr.js 42               pull request #42 (uses `gh` if installed, else plain git)
 *     node tools/try-pr.js --branch my-mod  a local branch instead (also how this tool is tested)
 *     node tools/try-pr.js --clean          remove anything an earlier run left behind
 *
 * A pull request from a stranger is untrusted code. This tool:
 *   1. fetches it into a separate git worktree in the OS temp folder (never
 *      inside this repository, which lives in Dropbox), detached, without
 *      touching your working folder, its index, branch or stash;
 *   2. lists what it changes, riskiest first, with warnings worked out from
 *      the diff as TEXT (nothing from the pull request runs yet);
 *   3. stops and asks you to read the whole diff (default: No);
 *   4. runs the test steps your OWN `node tools/test.js --list` names, inside
 *      the worktree, only where the step's scripts are identical to yours, in
 *      a child `node` with an empty environment and Node's permission model
 *      (read the worktree only; no writes, no programs, no threads);
 *      then your own browser smoke test against it, if you have one;
 *   5. serves the worktree with YOUR tests/lib/static-server.js on port 8790,
 *      a different origin from your usual http://localhost:8777, so the pull
 *      request's page code cannot see your real saved game;
 *   6. on Ctrl+C (or any exit) removes the worktree, the temp ref and the
 *      temp folders. --keep keeps them.
 *
 * It never pushes, merges, approves, comments, or changes your branches.
 * The only state-changing git commands it runs are `git fetch` into
 * refs/try-pr/*, `git worktree add --detach`, `git worktree remove --force`
 * and `git update-ref -d refs/try-pr/...`.
 *
 * Options:
 *     --yes          do not ask before running the tests (you read the diff already)
 *     --full         all the test steps, not just the quick ones
 *     --base <ref>   compare against this instead of main (with --branch)
 *     --port <n>     serve on this port instead of 8790 (never 8777 or 8787)
 *     --open         open the pages in an installed Chrome/Edge with a throwaway profile
 *     --no-tests     skip the test steps;  --no-smoke  skip the browser smoke test
 *     --no-serve     do not serve; clean up as soon as the tests are done
 *     --stop-after <seconds>   stop serving after this long (for scripts)
 *     --keep         keep the worktree, ref and temp folders afterwards
 *
 * Exit code: 1 when a test step failed (or the tool itself failed), 0 when
 * everything that ran passed or you answered No, 2 for bad arguments. For a
 * script, use --yes with --no-serve or --stop-after; serving until Ctrl+C
 * always ends with 130.
 *
 * Node standard library only. Windows, macOS, Linux.
 */
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const readline = require('readline');
const { spawn, spawnSync } = require('child_process');

// Your checkout: the trusted copy every script below is taken from.
const REPO = path.join(__dirname, '..');
// Everything this tool creates on disk lives under here, one folder per run.
const TEMP_BASE = path.join(os.tmpdir(), 'hatdash-try-pr');
const REF_PREFIX = 'refs/try-pr/';
const DEFAULT_PORT = 8790;
// Your usual dev servers (CONTRIBUTING.md): the origins that hold your real saved game.
const RESERVED_PORTS = { 8777: 'your usual dev server (python -m http.server 8777)', 8787: 'node tools/server.js 8787' };

const USAGE = [
    'usage: node tools/try-pr.js <pull request number> [options]',
    '       node tools/try-pr.js --branch <name> [--base <ref>] [options]',
    '       node tools/try-pr.js --clean',
    'options: --yes --full --port <n> --open --keep --no-tests --no-smoke --no-serve --stop-after <s>',
    'details: the comment at the top of tools/try-pr.js, and docs/REVIEWING.md'
].join('\n');

// ---------------------------------------------------------------- small helpers

/** Text from a pull request (titles, file names) may hold terminal escape codes: show it inert. */
function clean(s) {
    return String(s).replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f​-‏‪-‮⁦-⁩]/g, '?');
}

function say(line) {
    process.stdout.write((line === undefined ? '' : line) + '\n');
}

function heading(text) {
    say();
    say('== ' + text + ' ' + '='.repeat(Math.max(3, 74 - text.length)));
}

function quote(p) {
    return /[\s"'$&|;<>()]/.test(p) ? '"' + p + '"' : p;
}

function sleepMs(ms) {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

/** Run git in your checkout. Read-only unless the caller is one of the few allowed commands. */
function git(args, opts) {
    opts = opts || {};
    const r = spawnSync('git', ['-C', REPO].concat(args), {
        encoding: opts.buffer ? 'buffer' : 'utf8',
        maxBuffer: 256 * 1024 * 1024,
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe']
    });
    if (r.error) throw new Error('could not run git: ' + r.error.message);
    if (r.status !== 0 && !opts.allowFail) {
        throw new Error('git ' + args.join(' ') + ' failed:\n' + String(r.stderr).trim());
    }
    return opts.allowFail ? r : r.stdout;
}

/** A file's bytes at a commit, or null if it does not exist there. */
function blob(rev, file) {
    const r = git(['cat-file', 'blob', rev + ':' + file], { buffer: true, allowFail: true });
    return r.status === 0 ? r.stdout : null;
}

function blobText(rev, file) {
    const b = blob(rev, file);
    return b === null ? null : b.toString('utf8');
}

function readJson(text) {
    try {
        return JSON.parse(text);
    } catch (e) {
        return null;
    }
}

// ---------------------------------------------------------------- arguments

function parseArgs(argv) {
    const o = { yes: false, full: false, open: false, keep: false, tests: true, smoke: true, serve: true, port: DEFAULT_PORT };
    for (let i = 0; i < argv.length; i++) {
        const a = argv[i];
        const value = () => {
            if (i + 1 >= argv.length) throw new Error(a + ' needs a value');
            return argv[++i];
        };
        if (a === '--yes' || a === '-y') o.yes = true;
        else if (a === '--full') o.full = true;
        else if (a === '--open') o.open = true;
        else if (a === '--keep') o.keep = true;
        else if (a === '--no-tests') o.tests = false;
        else if (a === '--no-smoke') o.smoke = false;
        else if (a === '--no-serve') o.serve = false;
        else if (a === '--clean') o.clean = true;
        else if (a === '--help' || a === '-h') o.help = true;
        else if (a === '--branch') o.branch = value();
        else if (a === '--base') o.base = value();
        else if (a === '--port') o.port = Number(value());
        else if (a === '--stop-after') o.stopAfter = Number(value());
        else if (/^\d+$/.test(a) && o.number === undefined) o.number = a;
        else if (/^#\d+$/.test(a) && o.number === undefined) o.number = a.slice(1);
        else throw new Error('do not understand "' + clean(a) + '"');
    }
    // names that git could take for options, or that are not plain ref names
    for (const k of ['branch', 'base']) {
        if (o[k] !== undefined && (!/^[\w][\w./@{}^~-]*$/.test(o[k]) || o[k].includes('..'))) {
            throw new Error('--' + k + ' "' + clean(o[k]) + '" is not a plain branch or ref name');
        }
    }
    if (!o.clean && !o.help && (o.number === undefined) === (o.branch === undefined)) {
        throw new Error('give a pull request number or --branch <name> (one of them)');
    }
    if (!Number.isInteger(o.port) || o.port < 1 || o.port > 65535) throw new Error('--port needs a number from 1 to 65535');
    if (RESERVED_PORTS[o.port]) {
        throw new Error('not port ' + o.port + ': that is ' + RESERVED_PORTS[o.port] + '. Saved scores and hats are kept per origin '
            + '(scheme, host and port), so serving a pull request there would let its code read and change your real saved game.');
    }
    if (o.stopAfter !== undefined && !(o.stopAfter > 0)) throw new Error('--stop-after needs a number of seconds');
    return o;
}

// ---------------------------------------------------------------- clean-up (synchronous, so it also works on exit)

const state = { runDir: null, worktree: null, refs: [], browser: null, server: null, cleaned: false, keep: false };

function removeWorktree(dir) {
    for (let attempt = 0; attempt < 4; attempt++) {
        const r = git(['worktree', 'remove', '--force', dir], { allowFail: true });
        if (r.status === 0) return true;
        // Windows: a process that just exited may still hold a file for a moment
        sleepMs(500);
    }
    return false;
}

function rmrf(dir) {
    try {
        fs.rmSync(dir, { recursive: true, force: true, maxRetries: 6, retryDelay: 300 });
        return !fs.existsSync(dir);
    } catch (e) {
        return false;
    }
}

function killBrowser() {
    const b = state.browser;
    state.browser = null;
    if (!b || b.exitCode !== null) return;
    if (process.platform === 'win32') {
        // Chrome starts helper processes: end the whole tree
        spawnSync('taskkill', ['/PID', String(b.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
    } else {
        try {
            b.kill('SIGTERM');
        } catch (e) { /* already gone */ }
    }
    sleepMs(700);
}

function cleanup() {
    if (state.cleaned) return;
    state.cleaned = true;
    killBrowser();
    if (state.server) {
        try {
            state.server.server.close();
            if (state.server.server.closeAllConnections) state.server.server.closeAllConnections();
        } catch (e) { /* closing anyway */ }
        state.server = null;
    }
    if (!state.runDir) return;
    if (state.keep) {
        heading('Kept (--keep)');
        if (state.worktree) say('worktree:  ' + state.worktree);
        state.refs.forEach((r) => say('ref:       ' + r));
        say('remove them later with:  node tools/try-pr.js --clean');
        return;
    }
    const problems = [];
    if (state.worktree && fs.existsSync(state.worktree) && !removeWorktree(state.worktree)) {
        problems.push('git worktree remove --force ' + quote(state.worktree));
    }
    for (const ref of state.refs) {
        const r = git(['update-ref', '-d', ref], { allowFail: true });
        if (r.status !== 0) problems.push('git update-ref -d ' + ref);
    }
    if (!rmrf(state.runDir)) problems.push('delete the folder ' + quote(state.runDir));
    say();
    if (problems.length) {
        say('Clean-up did not finish. Try `node tools/try-pr.js --clean`, or by hand:');
        problems.forEach((p) => say('    ' + p));
    } else {
        say('Cleaned up: the worktree' + (state.refs.length ? ', the temp refs' : '') + ' and the temp folders are gone.');
    }
}

function installExitHandlers() {
    process.on('exit', cleanup);
    for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
        process.on(sig, () => {
            say();
            say('Stopping (' + sig + ').');
            cleanup();
            process.exit(130);
        });
    }
    process.on('uncaughtException', (e) => {
        process.stderr.write('\ntry-pr: ' + (e && e.stack || e) + '\n');
        cleanup();
        process.exit(1);
    });
    process.on('unhandledRejection', (e) => {
        process.stderr.write('\ntry-pr: ' + (e && e.stack || e) + '\n');
        cleanup();
        process.exit(1);
    });
}

/** node tools/try-pr.js --clean: remove leftovers of earlier runs (kept, or killed hard). */
function cleanLeftovers() {
    let n = 0;
    const realBase = fs.existsSync(TEMP_BASE) ? fs.realpathSync(TEMP_BASE) : TEMP_BASE;
    const under = (p) => {
        const a = path.resolve(p).toLowerCase(), b = path.resolve(realBase).toLowerCase(), c = path.resolve(TEMP_BASE).toLowerCase();
        return a.startsWith(b + path.sep.toLowerCase()) || a.startsWith(c + path.sep.toLowerCase());
    };
    const list = git(['worktree', 'list', '--porcelain']).split('\n')
        .filter((l) => l.startsWith('worktree ')).map((l) => l.slice(9));
    for (const wt of list) {
        if (!under(wt)) continue;
        const ok = removeWorktree(wt);
        say((ok ? 'removed worktree ' : 'could NOT remove worktree ') + wt);
        if (ok) n++;
    }
    const refs = git(['for-each-ref', '--format=%(refname)', REF_PREFIX]).split('\n').filter(Boolean);
    for (const ref of refs) {
        const ok = git(['update-ref', '-d', ref], { allowFail: true }).status === 0;
        say((ok ? 'deleted ref ' : 'could NOT delete ref ') + ref);
        if (ok) n++;
    }
    if (fs.existsSync(TEMP_BASE)) {
        for (const d of fs.readdirSync(TEMP_BASE)) {
            const p = path.join(TEMP_BASE, d);
            const ok = rmrf(p);
            say((ok ? 'deleted folder ' : 'could NOT delete folder ') + p);
            if (ok) n++;
        }
        rmrf(TEMP_BASE);
    }
    say(n ? 'Done.' : 'Nothing to clean.');
    const stale = git(['worktree', 'list', '--porcelain']).split('\n').filter((l) => l.startsWith('worktree ') && under(l.slice(9)));
    if (stale.length) {
        say('git still lists a worktree whose folder is gone. `git worktree prune` forgets it (it only drops');
        say('the records of worktrees whose folders no longer exist); this tool does not run it for you.');
    }
}

// ---------------------------------------------------------------- 1. fetch

function haveGh() {
    const r = spawnSync('gh', ['--version'], { stdio: 'ignore', windowsHide: true });
    return !r.error && r.status === 0;
}

function githubUrl() {
    const r = git(['remote', 'get-url', 'origin'], { allowFail: true });
    if (r.status !== 0) return null;
    const m = String(r.stdout).trim().match(/github\.com[:/]+([\w.-]+)\/([\w.-]+?)(\.git)?\/?$/);
    return m ? 'https://github.com/' + m[1] + '/' + m[2] : null;
}

function fetchPullRequest(o) {
    const n = o.number;
    const pr = { number: n, label: 'pull request #' + n, refs: [], url: null };
    let info = null;
    if (haveGh()) {
        const fields = 'number,title,author,url,state,isCrossRepository,headRepository,headRepositoryOwner,headRefName,headRefOid,baseRefName,changedFiles,additions,deletions';
        // gh uses its own login; this tool never sees or passes a token
        const r = spawnSync('gh', ['pr', 'view', n, '--json', fields], {
            cwd: REPO, encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'pipe']
        });
        if (r.status === 0) info = readJson(r.stdout);
        if (!info) say('(gh could not read the pull request: ' + clean(String(r.stderr || '').trim().split('\n')[0] || 'no answer') + '; using plain git)');
    } else {
        say('(gh is not installed: using plain git; title and author come from the commit instead)');
    }
    let baseBranch = 'main';
    if (info) {
        pr.title = info.title;
        pr.author = info.author && info.author.login;
        pr.url = info.url;
        pr.state = info.state;
        pr.fork = info.isCrossRepository;
        pr.from = (info.headRepositoryOwner && info.headRepositoryOwner.login || '?') + '/' + (info.headRepository && info.headRepository.name || '?')
            + ':' + info.headRefName;
        pr.expectSha = info.headRefOid;
        pr.ghCounts = info.changedFiles + ' files, +' + info.additions + ' -' + info.deletions;
        if (/^[\w][\w./-]*$/.test(info.baseRefName || '') && !info.baseRefName.includes('..')) baseBranch = info.baseRefName;
    }
    if (!pr.url) {
        const u = githubUrl();
        pr.url = u ? u + '/pull/' + n : '(no GitHub remote called origin)';
    }
    const headRef = REF_PREFIX + n;
    const baseRef = REF_PREFIX + n + '-base';
    say('fetching pull/' + n + '/head and ' + baseBranch + ' from origin into ' + REF_PREFIX + '...');
    state.refs.push(headRef, baseRef);
    git(['fetch', '--no-tags', '--no-write-fetch-head', '--quiet', 'origin',
        '+refs/pull/' + n + '/head:' + headRef, '+refs/heads/' + baseBranch + ':' + baseRef]);
    pr.sha = git(['rev-parse', '--verify', headRef + '^{commit}']).trim();
    pr.base = baseRef;
    pr.baseName = 'origin/' + baseBranch;
    if (pr.expectSha && pr.expectSha !== pr.sha) {
        pr.warnSha = 'GitHub says the head is ' + pr.expectSha.slice(0, 10) + ' but the fetch got ' + pr.sha.slice(0, 10)
            + ': the pull request changed while you were looking. Run this again.';
    }
    return pr;
}

function resolveBranch(o) {
    const sha = git(['rev-parse', '--verify', '--quiet', o.branch + '^{commit}'], { allowFail: true });
    if (sha.status !== 0) throw new Error('no branch or commit called "' + clean(o.branch) + '" here');
    let base = o.base;
    if (!base) {
        base = git(['rev-parse', '--verify', '--quiet', 'refs/heads/main'], { allowFail: true }).status === 0 ? 'main' : 'origin/main';
    }
    if (git(['rev-parse', '--verify', '--quiet', base + '^{commit}'], { allowFail: true }).status !== 0) {
        throw new Error('no base "' + clean(base) + '" to compare with (use --base <ref>)');
    }
    return {
        label: 'branch ' + o.branch, branch: o.branch, sha: String(sha.stdout).trim(), base, baseName: base, refs: [],
        url: '(a local branch: no pull request)'
    };
}

function makeWorktree(pr) {
    fs.mkdirSync(TEMP_BASE, { recursive: true });
    const tag = (pr.number ? 'pr-' + pr.number : 'branch-' + pr.branch.replace(/[^\w.-]+/g, '_')).slice(0, 40);
    state.runDir = fs.mkdtempSync(path.join(TEMP_BASE, tag + '-'));
    // never inside the repository (Dropbox would sync it, and git would see it)
    const rel = path.relative(fs.realpathSync(REPO), fs.realpathSync(state.runDir));
    if (!rel.startsWith('..') && !path.isAbsolute(rel)) throw new Error('the temp folder is inside the repository: ' + state.runDir);
    const wt = path.join(state.runDir, 'worktree');
    git(['worktree', 'add', '--detach', '--quiet', wt, pr.sha]);
    state.worktree = wt;
    for (const d of ['home', 'tmp']) fs.mkdirSync(path.join(state.runDir, d));
    return wt;
}

// ---------------------------------------------------------------- 2. report (text only: nothing from the pull request runs)

const GROUPS = [
    { key: 'config', title: 'Workflows, repository and editor config (can run code on GitHub, in deploys, or when you open the folder)' },
    { key: 'node', title: 'Code that runs in Node with your privileges (tools/, tests/)' },
    { key: 'core', title: 'Engine and referee core (decides every score)' },
    { key: 'leaderboard', title: 'Leaderboard data (a pull request may NEVER change this)' },
    { key: 'page', title: 'Page code (runs in players\' browsers on the game\'s origin)' },
    { key: 'mods', title: 'Mods' },
    { key: 'museum', title: 'The museum (original/ never changes)' },
    { key: 'docs', title: 'Docs and other files' }
];
const CORE = ['play/js/engine.js', 'play/js/sim.js', 'play/js/mods.js', 'play/js/ghost-worker.js'];
const CONFIG_FILES = ['package.json', 'package-lock.json', 'tsconfig.json', 'jsconfig.json', 'wrangler.jsonc', 'wrangler.json', 'wrangler.toml',
    '_headers', '_redirects', '.assetsignore', '.gitattributes', '.gitmodules', '.gitignore', '.npmrc', '.nvmrc', '.node-version', 'CODEOWNERS'];

function groupOf(file) {
    if (file.startsWith('.github/') || file.startsWith('deploy/') || CONFIG_FILES.includes(file)
        || /^\.(claude|vscode|devcontainer|idea|husky)\//.test(file) || /(^|\/)\.git(hooks)?\//.test(file)) return 'config';
    if (file.startsWith('tools/') || file.startsWith('tests/')) return 'node';
    if (CORE.includes(file)) return 'core';
    if (file.startsWith('leaderboard/')) return 'leaderboard';
    if (file.startsWith('original/')) return 'museum';
    if (file.startsWith('mods/')) return 'mods';
    if (file.startsWith('play/') || file.startsWith('wardrobe/') || /\.(html?|m?js|cjs|css)$/i.test(file)) return 'page';
    return 'docs';
}

/** Changed files between the merge base and the pull request head, from `git diff --raw -z`. */
function changedFiles(mb, sha) {
    const out = git(['diff', '--raw', '-z', '-M', '--no-abbrev', '--no-ext-diff', mb, sha]);
    const parts = out.split('\0');
    const files = [];
    for (let i = 0; i < parts.length - 1;) {
        const meta = parts[i++];
        if (!meta.startsWith(':')) continue;
        const [oldMode, newMode, , , status] = meta.slice(1).split(' ');
        const letter = status[0];
        const from = parts[i++];
        const to = letter === 'R' || letter === 'C' ? parts[i++] : from;
        files.push({ status: letter, from, path: to, oldMode, newMode });
    }
    const num = git(['diff', '--numstat', '-z', '-M', '--no-ext-diff', mb, sha]).split('\0');
    const binary = new Set();
    for (let i = 0; i < num.length - 1;) {
        const rec = num[i++];
        const m = rec.match(/^(-|\d+)\t(-|\d+)\t(.*)$/);
        if (!m) continue;
        let p = m[3];
        if (p === '') { i++; p = num[i++]; } // a rename: "from\0to"
        if (m[1] === '-') binary.add(p);
    }
    files.forEach((f) => { f.binary = binary.has(f.path); });
    return files;
}

/** Lines the pull request adds, per file, with their line numbers in the new version. */
function addedLines(mb, sha) {
    const out = git(['diff', '-U0', '-M', '--no-color', '--no-ext-diff', mb, sha]);
    const added = {};
    let file = null, line = 0;
    for (const l of out.split('\n')) {
        if (l.startsWith('+++ ')) {
            file = l === '+++ /dev/null' ? null : l.replace(/^\+\+\+ b\//, '').replace(/^"b\//, '').replace(/"$/, '');
            continue;
        }
        const h = l.match(/^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/);
        if (h) { line = Number(h[1]); continue; }
        if (file && l.startsWith('+')) {
            (added[file] = added[file] || []).push({ line, text: l.slice(1) });
            line++;
        }
    }
    return added;
}

function cspOf(html) {
    const m = html && html.match(/<meta[^>]+http-equiv\s*=\s*["']?Content-Security-Policy["']?[^>]*>/i);
    if (!m) return null;
    const c = m[0].match(/content\s*=\s*("([^"]*)"|'([^']*)')/i);
    return c ? (c[2] !== undefined ? c[2] : c[3]).replace(/\s+/g, ' ').trim() : m[0];
}

/** Hints that a file is minified or generated: long lines, almost no whitespace. */
function looksMinified(text, lineNumbers) {
    const lines = text.split('\n');
    let longest = 0, longestAt = 0;
    lines.forEach((l, i) => { if (l.length > longest) { longest = l.length; longestAt = lineNumbers ? lineNumbers[i] : i + 1; } });
    const ws = (text.match(/\s/g) || []).length / Math.max(1, text.length);
    const why = [];
    if (longest > 400) why.push('line ' + longestAt + ' is ' + longest + ' characters long');
    if (text.length > 1500 && ws < 0.1) why.push('only ' + Math.round(ws * 100) + '% whitespace');
    return why;
}

/** Storage keys a source touches, as written: HatDash.store.get('x'), localStorage.getItem('hatdash.x'), 'hatdash.x'. */
function storageKeys(src) {
    const keys = new Set();
    const res = [
        /\bstore\s*\.\s*(?:get|set|remove|del)\s*\(\s*(['"`])([^'"`]+)\1/g,
        /localStorage\s*\.\s*(?:getItem|setItem|removeItem)\s*\(\s*(['"`])([^'"`]+)\1/g,
        /localStorage\s*\[\s*(['"`])([^'"`]+)\1/g,
        /(['"`])(hatdash\.[\w.-]+)\1/g
    ];
    for (const re of res) {
        let m;
        while ((m = re.exec(src))) keys.add(m[2].replace(/^hatdash\./, ''));
    }
    return keys;
}

function report(pr, wt, ownScan) {
    const mb = git(['merge-base', pr.base, pr.sha]).trim();
    pr.mergeBase = mb;
    const files = changedFiles(mb, pr.sha);
    const added = addedLines(mb, pr.sha);
    const commits = git(['log', '--format=%h %an: %s', mb + '..' + pr.sha]).trim().split('\n').filter(Boolean);

    heading('What this is');
    say(clean(pr.label) + (pr.title ? ': ' + clean(pr.title) : ''));
    if (pr.author) say('author:   ' + clean(pr.author) + (pr.fork ? '  (from a fork: ' + clean(pr.from) + ')' : '  (' + clean(pr.from || '') + ')'));
    if (pr.state && pr.state !== 'OPEN') say('state:    ' + clean(pr.state));
    say('head:     ' + pr.sha.slice(0, 12) + '   compared with ' + clean(pr.baseName) + ' at the merge base ' + mb.slice(0, 12));
    say('commits:  ' + commits.length + (pr.ghCounts ? '   (GitHub: ' + pr.ghCounts + ')' : ''));
    commits.slice(0, 8).forEach((c) => say('          ' + clean(c)));
    if (commits.length > 8) say('          ...');
    say('url:      ' + pr.url);
    say('worktree: ' + wt);
    if (pr.warnSha) say('WARNING:  ' + pr.warnSha);

    // group the files
    const byGroup = {};
    for (const f of files) {
        f.group = groupOf(f.path);
        if (f.group === 'mods') {
            if (f.path === 'mods/index.json') f.kind = 'index.json';
            else if (/^mods\/[^/]+\.js$/.test(f.path)) f.kind = f.status === 'A' ? 'new mod' : f.status === 'D' ? 'removed mod' : 'changed mod';
            else f.kind = 'other';
        }
        (byGroup[f.group] = byGroup[f.group] || []).push(f);
    }
    heading('Changed files, riskiest first (' + files.length + ')');
    const STATUS = { A: 'added', M: 'changed', D: 'deleted', R: 'renamed', C: 'copied', T: 'type changed' };
    for (const g of GROUPS) {
        const list = byGroup[g.key];
        if (!list) continue;
        say(g.title + ':');
        for (const f of list) {
            say('    ' + (STATUS[f.status] || f.status).padEnd(9) + clean(f.path)
                + (f.status === 'R' ? '  (from ' + clean(f.from) + ')' : '') + (f.kind ? '  [' + f.kind + ']' : '')
                + (f.binary ? '  [binary]' : ''));
        }
    }
    if (!files.length) say('(none: the pull request changes nothing compared with ' + clean(pr.baseName) + ')');

    // warnings, worked out from the text of the diff
    const warn = [];
    const W = (s) => warn.push(s);
    if (byGroup.leaderboard) W('It changes leaderboard/ (' + byGroup.leaderboard.map((f) => clean(f.path)).join(', ') + '). Only the referee and maintainers write there; CI fails this. Refuse.');
    if (byGroup.museum) W('It changes original/, the museum, which never changes.');
    if (byGroup.config) W('It changes workflows, repository or editor config. Read every line; do not open the worktree in an editor or agent that runs its config (.vscode/tasks, .claude/settings).');
    if (byGroup.node) W('It changes tools/ or tests/: code that runs on your machine with your privileges, and in CI. Line-by-line review.');
    if (byGroup.core) {
        const before = blobText(mb, 'play/js/engine.js'), after = blobText(pr.sha, 'play/js/engine.js');
        const ver = (t) => { const m = t && t.match(/Runner\.ENGINE_VERSION\s*=\s*(\d+)/); return m ? m[1] : '?'; };
        W('It changes the engine or referee core (' + byGroup.core.map((f) => clean(f.path)).join(', ') + '). Runner.ENGINE_VERSION: '
            + ver(before) + ' -> ' + ver(after) + '. If old replays play out differently it must be bumped; the golden replays must still pass.');
    }
    const golden = files.filter((f) => f.path.startsWith('tests/golden/'));
    if (golden.length) W('It changes the golden replays (' + golden.map((f) => clean(f.path)).join(', ') + '). Were they regenerated to make a failure go away? Only legitimate with an ENGINE_VERSION bump or a deliberately retired mod board (docs/TESTING.md).');
    for (const f of files) {
        if (f.newMode === '120000') W(clean(f.path) + ' is a symbolic link. It can point anywhere on your disk; Node\'s sandbox follows links. Refuse unless there is a very good reason.');
        if (f.newMode === '160000') W(clean(f.path) + ' is a git submodule: code from somewhere else. Refuse.');
        if (f.newMode === '100755' && f.oldMode !== '100755') W(clean(f.path) + ' is made executable.');
    }
    // Content-Security-Policy
    for (const f of files) {
        if (!/\.html?$/i.test(f.path) || f.status === 'D') continue;
        const before = cspOf(f.status === 'A' ? null : blobText(mb, f.from));
        const after = cspOf(blobText(pr.sha, f.path));
        if (f.status === 'A' && !after && !f.path.startsWith('original/')) W(clean(f.path) + ' is a new page with no Content-Security-Policy meta tag.');
        else if (before !== after) {
            W('Content-Security-Policy changed in ' + clean(f.path) + ':\n        before: ' + clean(before || '(none)') + '\n        after:  ' + clean(after || '(none)'));
        }
    }
    // binaries and images: where are they from?
    const media = files.filter((f) => f.status !== 'D' && (f.binary || /\.(png|jpe?g|gif|webp|svg|ico|bmp|mp3|ogg|wav|m4a|flac|woff2?|ttf|otf|eot)$/i.test(f.path)));
    if (media.length) W('New or changed binary, image, sound or font files (licence question: original, or compatibly licensed and credited in THIRD-PARTY-NOTICES.md?):\n        ' + media.map((f) => clean(f.path)).join('\n        '));
    // minified or generated code
    for (const f of files) {
        if (f.status === 'D' || f.binary || !/\.(m?js|cjs|css|html?)$/i.test(f.path)) continue;
        // a new file is judged whole; a changed one by the lines it adds (old pages have long inline data)
        const whole = f.status === 'A' || f.status === 'C';
        const lines = whole ? null : added[f.path] || [];
        const text = whole ? blobText(pr.sha, f.path) : lines.map((l) => l.text).join('\n');
        const why = text ? looksMinified(text, lines && lines.map((l) => l.line)) : [];
        if (why.length) W(clean(f.path) + ' looks minified or generated (' + why.join(', ') + '). Refuse code you cannot read.');
    }
    // escape comments for the scan
    for (const [file, lines] of Object.entries(added)) {
        for (const l of lines) {
            if (/\/\/\s*reviewed:/.test(l.text) || /cosmetic-ok/.test(l.text)) {
                W('escape comment added at ' + clean(file) + ':' + l.line + ' (read this line closely):\n        ' + clean(l.text.trim()).slice(0, 200));
            }
        }
    }
    // mods/index.json entries
    const idxBefore = readJson(blobText(mb, 'mods/index.json') || '[]') || [];
    const idxAfter = readJson(blobText(pr.sha, 'mods/index.json') || 'null');
    if (byGroup.mods && !Array.isArray(idxAfter)) W('mods/index.json is not valid JSON in this pull request.');
    const entries = Array.isArray(idxAfter) ? idxAfter : [];
    const entryOf = (id) => entries.find((e) => e && e.id === id);
    const FLAGS = ['gameplay', 'ranked', 'default', 'hidden'];
    for (const e of entries) {
        if (!e || typeof e.id !== 'string') continue;
        const old = idxBefore.find((x) => x && x.id === e.id);
        if (!old) {
            if (e.default === true) W('new mod "' + clean(e.id) + '" has "default": true: it would switch on for EVERY player. A new mod almost never wants that.');
            if (e.hidden === true) W('new mod "' + clean(e.id) + '" has "hidden": true: left out of the mod list. Why?');
            if (e.gameplay === true && e.ranked !== false) W('new mod "' + clean(e.id) + '" is a ranked gameplay mod: the referee will load it to re-run replays (it runs in the referee\'s Node process).');
            if (!files.some((f) => f.path === 'mods/' + e.id + '.js')) W('new index.json entry "' + clean(e.id) + '" but no mods/' + clean(e.id) + '.js in this pull request.');
        } else {
            const changed = FLAGS.filter((k) => old[k] !== e[k]);
            if (changed.length) W('mod "' + clean(e.id) + '" changes ' + changed.map((k) => k + ': ' + old[k] + ' -> ' + e[k]).join(', ') + ' in index.json.');
        }
    }
    // the mod files themselves: storage keys and YOUR copy of the check-mods scan
    const modFiles = files.filter((f) => /^mods\/[^/]+\.js$/.test(f.path) && f.status !== 'D');
    for (const f of modFiles) {
        const id = path.basename(f.path, '.js');
        const src = blobText(pr.sha, f.path) || '';
        const oldSrc = f.status === 'A' ? '' : blobText(mb, f.from) || '';
        const keysNow = storageKeys(src), keysBefore = storageKeys(oldSrc);
        const fresh = [...keysNow].filter((k) => !keysBefore.has(k));
        if (fresh.length) {
            const odd = fresh.filter((k) => !(k === id || k.startsWith(id + '.') || k.startsWith(id + '-') || k.startsWith(id + ':')));
            W(clean(f.path) + ' touches storage keys: ' + fresh.map(clean).join(', ')
                + (odd.length ? '. Not namespaced with the mod id: ' + odd.map(clean).join(', ') + ' (is it reading the game\'s or another mod\'s data?)' : ''));
        }
        if (/localStorage\s*\.\s*(key|length)\b|Object\.(keys|entries|values)\s*\(\s*localStorage|for\s*\([^)]*\bin\s+localStorage/.test(src)) {
            W(clean(f.path) + ' lists everything in localStorage: why would a mod need other keys?');
        }
        let entry = entryOf(id);
        if (!entry) {
            W(clean(f.path) + ' has no entry in mods/index.json; scanned with the strictest rules (as a ranked gameplay mod).');
            entry = { gameplay: true };
        }
        if (!ownScan) continue;
        const errs = ownScan(src, entry);
        if (errs.length) W('scan (your tools/check-mods.js rules) on ' + clean(f.path) + ':\n        ' + errs.map(clean).join('\n        '));
    }
    if (!ownScan && modFiles.length) W('your tools/check-mods.js does not export scan(), so the mod scan was not applied here.');

    heading('Warnings from the diff (' + warn.length + ')');
    if (!warn.length) say('none. That proves little: the scan is a tripwire, and you still read the whole diff.');
    warn.forEach((w) => say('  ! ' + w));

    pr.files = files;
    pr.byGroup = byGroup;
    pr.modIds = modFiles.map((f) => path.basename(f.path, '.js'));
    pr.highRisk = !!(byGroup.config || byGroup.node);
    return pr;
}

// ---------------------------------------------------------------- 3. ask

function ask(question) {
    return new Promise((resolve) => {
        const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
        rl.question(question, (a) => {
            rl.close();
            resolve(a);
        });
        rl.on('SIGINT', () => {
            rl.close();
            process.emit('SIGINT', 'SIGINT');
        });
    });
}

async function confirm(pr, wt, o) {
    heading('Stop: read the whole diff first');
    say('    git -C ' + quote(wt) + ' diff ' + pr.mergeBase.slice(0, 12) + '...HEAD');
    say('    ' + pr.url);
    if (pr.highRisk) {
        say();
        say('THIS PULL REQUEST CHANGES ' + [pr.byGroup.config && '.github/ OR OTHER CONFIG', pr.byGroup.node && 'tools/ OR tests/'].filter(Boolean).join(' AND ')
            + '. ITS OWN TOOLS WOULD RUN WITH YOUR PRIVILEGES.');
        say('This tool runs only the test steps whose scripts are identical to your checkout\'s, and only inside the');
        say('sandbox; the rest are skipped and listed. Review those files line by line before anything else.');
    }
    say();
    if (o.yes) {
        say('--yes: going ahead.');
        return true;
    }
    if (!process.stdin.isTTY) {
        say('Run the tests and serve it? No (stdin is not a terminal, so the answer is No; use --yes to go ahead).');
        return false;
    }
    const a = await ask('Have you read it, and should it run the tests and serve it now? [y/N] ');
    return /^\s*y(es)?\s*$/i.test(a);
}

// ---------------------------------------------------------------- 4. tests

/** Which flag switches Node's permission model on here, if any. Found by trying. */
function permissionFlag() {
    for (const flag of ['--permission', '--experimental-permission']) {
        const r = spawnSync(process.execPath, [flag, '-e', 'process.exit(process.permission && !process.permission.has("fs.write") ? 0 : 3)'],
            { stdio: 'ignore', windowsHide: true, env: scrubbedEnv(os.tmpdir(), os.tmpdir()) });
        if (r.status === 0) return flag;
    }
    return null;
}

function nodeAccepts(flag) {
    return spawnSync(process.execPath, [flag, '-e', '0'], { stdio: 'ignore', windowsHide: true }).status === 0;
}

const SECRET_NAME = /TOKEN|KEY|SECRET|PASSW|CREDENTIAL|AUTH|COOKIE|SESSION|^GH_|^GITHUB_|^AWS_|^CLOUDFLARE_|^CF_|^NPM_|^AZURE_|^GOOGLE_/i;

/** Only what Node needs; home and temp point at empty folders of this run. */
function scrubbedEnv(home, tmp) {
    const env = {};
    const keep = ['PATH', 'Path', 'SystemRoot', 'SYSTEMROOT', 'windir', 'SystemDrive', 'PATHEXT', 'LANG', 'TZ'];
    for (const k of keep) if (process.env[k] !== undefined) env[k] = process.env[k];
    Object.assign(env, { HOME: home, USERPROFILE: home, TEMP: tmp, TMP: tmp, TMPDIR: tmp, NO_COLOR: '1' });
    for (const k of Object.keys(env)) if (SECRET_NAME.test(k)) delete env[k];
    return env;
}

/** Your environment minus anything that looks like a secret (for your own smoke test, which needs to find a browser). */
function filteredEnv() {
    const env = {};
    for (const [k, v] of Object.entries(process.env)) if (!SECRET_NAME.test(k)) env[k] = v;
    return env;
}

function sameFile(a, b) {
    try {
        // line endings may differ with git's autocrlf; nothing else may
        const norm = (p) => fs.readFileSync(p, 'utf8').replace(/\r\n/g, '\n');
        return norm(a) === norm(b);
    } catch (e) {
        return false;
    }
}

/** The step list from YOUR checkout's runner (trusted code, run normally). */
function stepList(o) {
    const runner = path.join(REPO, 'tools', 'test.js');
    if (!fs.existsSync(runner)) return { problem: 'your checkout has no tools/test.js' };
    const r = spawnSync(process.execPath, [runner, '--list'].concat(o.full ? ['--full'] : []), {
        cwd: REPO, encoding: 'utf8', windowsHide: true, maxBuffer: 16 * 1024 * 1024
    });
    const data = r.status === 0 && readJson(r.stdout);
    if (!data || !Array.isArray(data.steps)) return { problem: 'node tools/test.js --list did not print a step list' };
    return { steps: data.steps };
}

/** Run one command in the worktree; resolves with { code, out, seconds }. */
function runChild(args, cwd, env, timeoutMs) {
    return new Promise((resolve) => {
        const started = Date.now();
        let out = '';
        const child = spawn(process.execPath, args, { cwd, env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
        const add = (d) => {
            out += d;
            if (out.length > 400000) out = out.slice(-200000);
        };
        child.stdout.on('data', add);
        child.stderr.on('data', add);
        const timer = setTimeout(() => {
            add('\n(timed out after ' + Math.round(timeoutMs / 1000) + ' s)');
            child.kill();
        }, timeoutMs);
        child.on('close', (code, signal) => {
            clearTimeout(timer);
            resolve({ code: code === null ? (signal ? 1 : 0) : code, out, seconds: (Date.now() - started) / 1000 });
        });
        child.on('error', (e) => {
            clearTimeout(timer);
            resolve({ code: 1, out: out + String(e.message), seconds: (Date.now() - started) / 1000 });
        });
    });
}

function plainLines(text) {
    return clean(text.replace(/\r\n/g, '\n')).replace(/\?\[[0-9;]*m/g, '').trimEnd().split('\n');
}

function tail(text, lines) {
    const all = plainLines(text);
    return (all.length > lines ? ['    ...'] : []).concat(all.slice(-lines)).map((l) => '    | ' + l).join('\n');
}

// In a TAP failure block, the keys worth reading (the stack is long and points into node:test).
const TAP_KEYS = /^(location|error|expected|actual|operator|code|failureType):/;

/**
 * What to show for a failed step. For TAP output (node:test, which prints TAP
 * when its output is not a terminal): every "not ok" block with its name,
 * error and location, then the totals, because the end of the output is
 * usually the last tests that passed. For anything else: the last lines.
 */
function failureReport(text, maxLines) {
    const all = plainLines(text);
    const out = [];
    for (let i = 0; i < all.length; i++) {
        const m = all[i].match(/^(\s*)not ok \d+ - (.*)$/);
        if (!m || /#\s*TODO\b/i.test(m[2])) continue;
        const indent = m[1].length;
        const block = [all[i]];
        let keep = false, parentOnly = false;
        // the YAML block under it: "  ---" ... "  ...", indented two more
        for (let j = i + 1; j < all.length; j++) {
            const l = all[j];
            const ind = l.length - l.trimStart().length;
            const t = l.trim();
            if (t === '---') continue;
            if (t === '...' || (t && ind <= indent)) {
                i = j - (t === '...' ? 0 : 1);
                break;
            }
            if (ind === indent + 2 && /^\w+:/.test(t)) keep = TAP_KEYS.test(t);
            if (/^failureType:\s*'?subtestsFailed/.test(t)) parentOnly = true;
            if (keep) block.push(l);
            i = j;
        }
        // "2 subtests failed" adds nothing to the subtests' own blocks
        if (!parentOnly) out.push(...block);
    }
    if (!out.length) return tail(text, maxLines);
    const totals = all.filter((l) => /^# (tests|suites|pass|fail|cancelled|skipped|todo) \d+/.test(l));
    const shown = out.length > maxLines ? out.slice(0, maxLines).concat(['... (' + (out.length - maxLines) + ' more lines)']) : out;
    return shown.concat(totals.length ? [''].concat(totals) : []).map((l) => '    | ' + l).join('\n');
}

async function runTests(pr, wt, o) {
    heading('Tests' + (o.full ? ' (--full)' : ' (quick; --full for all)'));
    say('Protections (a seat belt, not a guarantee):');
    say('  - worktree: the code sits in a temp folder; your working folder, branch and saved files are not touched.');
    say('  - scrubbed environment: each step sees PATH and an empty home and temp folder; no tokens, keys, gh or git login.');
    const flag = permissionFlag();
    if (flag) say('  - Node permission model (' + flag + '): a step may read only the worktree; no writing files, no programs, no threads.');
    else say('  - Node permission model: NOT available in this Node (' + process.version + '); steps run without it.');
    say('  - not covered: Node 22\'s permission model does not block the network, it follows symbolic links, and');
    say('    the browser later runs the page code for real. Reading the diff is the real control.');
    say();

    const list = stepList(o);
    if (list.problem) {
        say('No test steps: ' + list.problem + '. (The contract is in docs/TESTING.md: node tools/test.js --list.)');
        return { failed: 0, ran: 0 };
    }
    const isolation = nodeAccepts('--test-isolation=none') ? '--test-isolation=none'
        : nodeAccepts('--experimental-test-isolation=none') ? '--experimental-test-isolation=none' : null;
    const home = path.join(state.runDir, 'home'), tmp = path.join(state.runDir, 'tmp');
    const env = scrubbedEnv(home, tmp);
    const realWt = fs.realpathSync(wt);
    const rows = [];
    let failed = 0, ran = 0;
    for (const step of list.steps) {
        const name = clean(step.name || step.command.join(' '));
        if (step.skip) {
            rows.push([name, 'skipped', '', 'runner: ' + clean(step.skip)]);
            continue;
        }
        const cmd = Array.isArray(step.command) ? step.command.slice() : [];
        if (cmd[0] !== 'node' || cmd.some((a) => typeof a !== 'string')) {
            rows.push([name, 'skipped', '', 'not a plain node command']);
            continue;
        }
        const args = cmd.slice(1);
        // which of the arguments are scripts that will RUN (with --check, files are only parsed)
        const checkOnly = args.includes('--check') || args.includes('-c');
        const scripts = args.filter((a) => !a.startsWith('-') && /\.(c|m)?js$/.test(a));
        const changed = checkOnly ? [] : scripts.filter((s) => !sameFile(path.join(REPO, s), path.join(wt, s)));
        if (changed.length) {
            rows.push([name, 'NOT RUN', '', 'changed by this pull request: not run automatically (' + changed.join(', ') + ')']);
            continue;
        }
        if (!flag && pr.highRisk) {
            rows.push([name, 'NOT RUN', '', 'no sandbox in this Node, and the pull request changes tools/tests/config']);
            continue;
        }
        let extra = [];
        // the built-in test runner starts a process per file unless told not to; processes are blocked in the sandbox
        if (args.includes('--test') && isolation) extra = [isolation];
        const sandbox = flag ? [flag, '--allow-fs-read=' + realWt] : [];
        let r = await runChild(sandbox.concat(extra, args), wt, env, (o.full ? 15 : 3) * 60 * 1000);
        let note = flag ? 'sandboxed' : 'NO SANDBOX';
        if (flag && r.code !== 0 && /ERR_ACCESS_DENIED/.test(r.out)) {
            if (pr.highRisk) {
                note = 'blocked by the sandbox (ERR_ACCESS_DENIED); not re-run without it, because this pull request changes tools/tests/config';
            } else {
                say('  ' + name + ': blocked by the sandbox (ERR_ACCESS_DENIED). Running it again WITHOUT the sandbox (scrubbed environment only).');
                r = await runChild(extra.concat(args), wt, env, (o.full ? 15 : 3) * 60 * 1000);
                note = 'NO SANDBOX: the step needs something the sandbox blocks';
            }
        }
        ran++;
        if (r.code !== 0) failed++;
        rows.push([name, r.code === 0 ? '✓' : '✗', r.seconds.toFixed(1) + ' s', note]);
        say('  ' + (r.code === 0 ? '✓ ' : '✗ ') + name + '  (' + r.seconds.toFixed(1) + ' s, ' + note + ')');
        if (r.code !== 0) say(failureReport(r.out, 120));
    }
    say();
    const w = Math.min(40, Math.max(...rows.map((r) => r[0].length), 4));
    for (const r of rows) say('  ' + r[0].padEnd(w) + '  ' + r[1].padEnd(8) + r[2].padStart(8) + '  ' + r[3]);
    say();
    say(failed ? failed + ' step(s) failed.' : ran ? 'All ' + ran + ' step(s) that ran passed.' : 'No step ran.');
    return { failed, ran };
}

async function runSmoke(wt, o) {
    const smoke = path.join(REPO, 'tools', 'smoke.js');
    heading('Browser smoke test');
    if (!fs.existsSync(smoke)) {
        say('skipped: your checkout has no tools/smoke.js yet.');
        return;
    }
    say('your tools/smoke.js against the worktree (headless browser, throwaway profile; the pages\' code runs for real here)');
    const r = await new Promise((resolve) => {
        const child = spawn(process.execPath, [smoke, '--root', wt], {
            cwd: REPO, env: filteredEnv(), stdio: ['ignore', 'inherit', 'inherit'], windowsHide: true
        });
        child.on('close', (code) => resolve(code));
        child.on('error', () => resolve(1));
    });
    if (r === 2) say('skipped: no Chrome, Edge or Chromium found (smoke.js exit 2).');
    else say(r === 0 ? '✓ smoke test passed' : '✗ smoke test failed (exit ' + r + ')');
    return r !== 0 && r !== 2;
}

// ---------------------------------------------------------------- 5. serve

function findBrowser() {
    const finder = path.join(REPO, 'tests', 'smoke', 'find-browser.js');
    if (fs.existsSync(finder)) {
        try {
            const f = require(finder).findBrowser();
            if (f && f.path) return f.path;
        } catch (e) { /* fall through to the short list */ }
    }
    const candidates = process.platform === 'win32'
        ? [process.env.PROGRAMFILES, process.env['PROGRAMFILES(X86)'], process.env.LOCALAPPDATA].filter(Boolean).flatMap((r) => [
            path.join(r, 'Google', 'Chrome', 'Application', 'chrome.exe'), path.join(r, 'Microsoft', 'Edge', 'Application', 'msedge.exe')])
        : process.platform === 'darwin'
            ? ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge']
            : ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/microsoft-edge'];
    return candidates.find((p) => fs.existsSync(p)) || null;
}

async function serveIt(pr, wt, o) {
    heading('Try it in a browser');
    const { serve } = require(path.join(REPO, 'tests', 'lib', 'static-server.js'));
    try {
        state.server = await serve(wt, { port: o.port });
    } catch (e) {
        say('Could not serve on port ' + o.port + ' (' + e.code + '): pick another with --port <n>.');
        return;
    }
    const base = state.server.url;
    const urls = pr.modIds.map((id) => base + 'play/?mods=' + encodeURIComponent(id)).concat([base + 'play/', base + 'wardrobe/']);
    say('Serving the worktree with your tests/lib/static-server.js (files only) at ' + base);
    urls.forEach((u) => say('    ' + u));
    say();
    say('Why port ' + state.server.port + ': saved scores and hats live in the browser\'s localStorage, which is kept per origin.');
    say('http://localhost:8777 and ' + base.replace(/\/$/, '') + ' are different origins, so the pull request\'s code cannot read or damage your real saved game.');
    if (o.open) {
        const exe = findBrowser();
        if (!exe) say('--open: no Chrome or Edge found; open the links yourself.');
        else {
            const profile = path.join(state.runDir, 'browser-profile');
            fs.mkdirSync(profile);
            state.browser = spawn(exe, ['--user-data-dir=' + profile, '--no-first-run', '--no-default-browser-check',
                '--disable-sync', '--new-window'].concat(urls), { stdio: 'ignore', windowsHide: false, env: filteredEnv() });
            state.browser.on('error', (e) => say('--open: could not start ' + exe + ': ' + e.message));
            say('Opened ' + path.basename(exe) + ' with a throwaway profile (' + profile + '): none of your cookies,');
            say('logins or extensions, and it is deleted when this stops.');
        }
    } else {
        say('(--open launches Chrome or Edge with a throwaway profile, which isolates cookies, logins and extensions too.)');
    }
    say();
    say('Things to click: the mod on, off, and with others; a few runs, day and night; Large and Full screen;');
    say('the result card; the Wardrobe. Keep the console open (F12) and watch for errors and CSP reports.');
    say();
    say('When you are done (a reminder only; this tool never runs these):');
    const n = pr.number || '<number>';
    say('    gh pr review ' + n + ' --approve        (or --request-changes -b "...")');
    say('    gh pr merge ' + n + ' --squash');
    say();
    if (o.stopAfter) {
        say('Stopping in ' + o.stopAfter + ' s (--stop-after).');
        await new Promise((r) => setTimeout(r, o.stopAfter * 1000));
        return;
    }
    say('Press Ctrl+C to stop the server and clean up.');
    await new Promise(() => { /* until Ctrl+C */ });
}

// ---------------------------------------------------------------- main

async function main() {
    let o;
    try {
        o = parseArgs(process.argv.slice(2));
    } catch (e) {
        process.stderr.write('try-pr: ' + e.message + '\n' + USAGE + '\n');
        process.exit(2);
    }
    if (o.help) {
        say(USAGE);
        return;
    }
    if (o.clean) {
        cleanLeftovers();
        return;
    }
    state.keep = o.keep;
    installExitHandlers();

    heading('Fetching');
    const pr = o.branch ? resolveBranch(o) : fetchPullRequest(o);
    const wt = makeWorktree(pr);
    say('checked out ' + pr.sha.slice(0, 12) + ' (detached) in ' + wt);

    let ownScan = null;
    try {
        ownScan = require(path.join(REPO, 'tools', 'check-mods.js')).scan || null;
    } catch (e) { /* reported in the warnings */ }
    report(pr, wt, ownScan);

    if (!(await confirm(pr, wt, o))) {
        say('Not running anything.' + (o.keep ? '' : ' (--keep keeps the worktree so you can read it there.)'));
        return;
    }
    let result = { failed: 0 };
    if (o.tests) result = await runTests(pr, wt, o);
    const smokeFailed = o.smoke && o.tests ? await runSmoke(wt, o) : false;
    // set before serving, so --stop-after ends with it too
    process.exitCode = result.failed || smokeFailed ? 1 : 0;
    if (process.exitCode) say('\nSomething failed: this run will end with exit code 1.');
    if (o.serve) await serveIt(pr, wt, o);
}

if (require.main === module) {
    main().then(() => {
        cleanup();
        process.exit(process.exitCode || 0);
    }, (e) => {
        process.stderr.write('\ntry-pr: ' + (e && e.message || e) + '\n');
        cleanup();
        process.exit(1);
    });
}

module.exports = { groupOf, looksMinified, storageKeys, cspOf, scrubbedEnv, clean, failureReport };
