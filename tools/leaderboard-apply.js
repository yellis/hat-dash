#!/usr/bin/env node
/*
 * Hat Dash - the half of the leaderboard workflow that holds the write token.
 *
 * The referee (tools/leaderboard.js) runs the game engine and the gameplay
 * mods. Mods are reviewed, but a Node VM context is not a security boundary,
 * so the referee runs in a job with no write permission and no token, and
 * hands over two files as an artifact:
 *
 *     results.json   [{ number, ok, kind, message }]  what to tell each issue
 *     scores.json    the new leaderboard (only if it changed)
 *
 * This file never loads the engine, a mod or anything under play/. It
 * checks the handover (shape, sizes, that each issue is a real open
 * "Score:" issue), commits scores.json, then comments and closes:
 *
 *     node tools/leaderboard-apply.js list > issues.json     (GH_TOKEN with issues: read)
 *     node tools/leaderboard-apply.js apply <dir>            (GH_TOKEN with contents + issues: write)
 *
 * The order is the same as before the split: the commit is pushed BEFORE any
 * issue is closed (see tools/leaderboard.js).
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');

const ROOT = path.join(__dirname, '..');
const FILE = path.join(ROOT, 'leaderboard', 'scores.json');
const TITLE_PREFIX = 'Score:';
const MAX_SCORES_BYTES = 4 * 1024 * 1024;
const MAX_MESSAGE = 3000;

function run(cmd, args, input) {
    return new Promise((resolve) => {
        const child = execFile(cmd, args, { maxBuffer: 256 * 1024 * 1024, cwd: ROOT }, (err, stdout, stderr) => {
            resolve({ code: err ? (typeof err.code == 'number' ? err.code : 1) : 0, stdout: String(stdout), stderr: String(stderr) });
        });
        if (input != null) child.stdin.end(input); else child.stdin.end();
    });
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const rateLimited = (r) => /rate limit|HTTP 429|abuse/i.test(r.stderr + r.stdout);

/** Open issues, oldest first, at most `pages` pages of 100 (REST, so no search-index lag). */
async function listIssues(repo, pages) {
    const out = [];
    for (let page = 1; page <= pages; page++) {
        const r = await run('gh', ['api', '-X', 'GET', 'repos/' + repo + '/issues',
            '-f', 'state=open', '-f', 'sort=created', '-f', 'direction=asc', '-f', 'per_page=100', '-f', 'page=' + page]);
        if (r.code) throw new Error('listing issues failed: ' + r.stderr.trim());
        const batch = JSON.parse(r.stdout);
        for (const i of batch) {
            if (i.pull_request) continue;
            out.push({ number: i.number, title: i.title || '', body: i.body || '', user: i.user && i.user.login, createdAt: i.created_at });
        }
        if (batch.length < 100) break;
    }
    return out;
}

async function git(args) {
    const r = await run('git', args);
    if (r.code) throw new Error('git ' + args[0] + ' failed: ' + r.stderr.trim());
    return r;
}

/** One commit per batch, pushed; retried on top of anything pushed meanwhile. */
async function commitAndPush(branch) {
    await git(['config', 'user.name', 'hat-dash-referee']);
    await git(['config', 'user.email', '41898282+github-actions[bot]@users.noreply.github.com']);
    await git(['add', 'leaderboard/scores.json']);
    if ((await run('git', ['diff', '--cached', '--quiet'])).code === 0) return false;
    await git(['commit', '--quiet', '-m', 'Leaderboard update']);
    for (let attempt = 1; attempt <= 5; attempt++) {
        if ((await run('git', ['push', '--quiet', 'origin', 'HEAD:' + branch])).code === 0) return true;
        // somebody else pushed: replay our commit on top (a conflict in scores.json aborts the run)
        await git(['pull', '--quiet', '--rebase', 'origin', branch]);
        await sleep(attempt * 2000);
    }
    throw new Error('could not push the leaderboard');
}

/** No pings from the bot, whatever ends up in a message. */
function tame(text) {
    return String(text).slice(0, MAX_MESSAGE).replace(/@/g, '@​');
}

/** Comment and close, one issue at a time, slowly. Stops at the first sign of a rate limit. */
async function tellPlayers(repo, results, deadline, delayMs) {
    let done = 0;
    for (const res of results) {
        if (Date.now() > deadline) { console.log('out of time; ' + (results.length - done) + ' issues wait for the next run'); break; }
        const body = (res.kind === 'later' ? '⏳ ' : res.kind === 'banned' ? '🚨 ' : res.ok ? '✅ ' : '❌ ') + tame(res.message) +
            (res.kind === 'refereed' ? '\n\nThe boards on the site update within about 10 minutes.' : '');
        const c = await run('gh', ['api', '-X', 'POST', 'repos/' + repo + '/issues/' + res.number + '/comments', '--input', '-'],
            JSON.stringify({ body }));
        if (c.code) {
            console.log('#' + res.number + ': comment failed: ' + c.stderr.trim());
            if (rateLimited(c)) { console.log('rate limited: stopping here, the rest wait for the next run'); break; }
            continue;
        }
        await sleep(delayMs);
        const x = await run('gh', ['api', '-X', 'PATCH', 'repos/' + repo + '/issues/' + res.number, '--input', '-'],
            JSON.stringify({ state: 'closed', state_reason: res.ok ? 'completed' : 'not_planned' }));
        if (x.code) {
            console.log('#' + res.number + ': close failed: ' + x.stderr.trim());
            if (rateLimited(x)) { console.log('rate limited: stopping here, the rest wait for the next run'); break; }
            continue;
        }
        done++;
        await sleep(delayMs);
    }
    return done;
}

/* --------------------------------------------------- checking the handover */

const isMap = (x) => !!x && typeof x == 'object' && !Array.isArray(x);
const USER_RE = /^[A-Za-z0-9-]{1,39}(\[bot\])?$/;
const ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{3})?Z$/;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const CAT_RE = /^[a-z0-9+-]{1,130}(@touch)?$/;
const HAT_RE = /^[a-z0-9-]{1,40}$/;
const MAX_HATS = 8;
const CODE_RE = /^HD1:[0-9a-z]{1,7}:\d{1,7}:\d{1,7}:[01]:[a-z0-9,-]{0,130}:[0-9JjDdFS]*$/;

function checkEntry(e, where) {
    if (!isMap(e)) throw new Error(where + ': not an object');
    for (const k of Object.keys(e)) {
        if (!['user', 'score', 'seconds', 'jumps', 'at', 'issue', 'touch', 'id', 'code', 'inputs', 'hats'].includes(k)) throw new Error(where + ': unexpected field ' + k);
    }
    if (!USER_RE.test(e.user || '')) throw new Error(where + ': bad user');
    for (const k of ['score', 'seconds', 'jumps']) if (typeof e[k] != 'number' || !isFinite(e[k]) || e[k] < 0) throw new Error(where + ': bad ' + k);
    if (!ISO_RE.test(e.at || '')) throw new Error(where + ': bad time');
    if (e.issue != null && !Number.isInteger(e.issue)) throw new Error(where + ': bad issue');
    if (e.touch != null && e.touch !== true) throw new Error(where + ': bad touch');
    if (!/^[0-9a-f]{16}$/.test(e.id || '')) throw new Error(where + ': bad id');
    if (e.code != null && (typeof e.code != 'string' || e.code.length > 60000 || !CODE_RE.test(e.code))) throw new Error(where + ': bad code');
    // the bot league's count of key presses (tools/leaderboard.js)
    if (e.inputs != null && (!Number.isInteger(e.inputs) || e.inputs < 0)) throw new Error(where + ': bad inputs');
    // the hats the referee proved (tools/hats-proof.js): Wardrobe ids, rarest first. Checked by shape only:
    // this file loads nothing from play/, and the page draws only ids it knows.
    if (e.hats != null && (!Array.isArray(e.hats) || !e.hats.length || e.hats.length > MAX_HATS ||
        !e.hats.every((h) => typeof h == 'string' && HAT_RE.test(h)) || new Set(e.hats).size !== e.hats.length)) throw new Error(where + ': bad hats');
}

function checkBoard(list, where) {
    if (!Array.isArray(list) || list.length > 100) throw new Error(where + ': bad list');
    list.forEach((e, i) => checkEntry(e, where + '[' + i + ']'));
}

/** Throws unless `text` is a scores.json of the expected shape. Returns the parsed data. */
function checkScores(text) {
    if (Buffer.byteLength(text) > MAX_SCORES_BYTES) throw new Error('scores.json is too big');
    const d = JSON.parse(text);
    if (!isMap(d)) throw new Error('scores.json: not an object');
    for (const k of Object.keys(d)) {
        if (!['updated', 'limits', 'top', 'daily', 'whiteHats', 'seen', 'strikes', 'penaltyBox'].includes(k)) throw new Error('scores.json: unexpected key ' + k);
    }
    if (d.updated != null && !ISO_RE.test(d.updated)) throw new Error('scores.json: bad updated');
    if (!isMap(d.top) || !isMap(d.daily)) throw new Error('scores.json: bad boards');
    for (const cat of Object.keys(d.top)) {
        if (!CAT_RE.test(cat)) throw new Error('scores.json: bad category');
        checkBoard(d.top[cat], 'top.' + cat);
    }
    for (const day of Object.keys(d.daily)) {
        if (!DAY_RE.test(day) || !isMap(d.daily[day])) throw new Error('scores.json: bad day');
        for (const cat of Object.keys(d.daily[day])) {
            if (!CAT_RE.test(cat)) throw new Error('scores.json: bad category');
            checkBoard(d.daily[day][cat], 'daily.' + day + '.' + cat);
        }
    }
    if (!Array.isArray(d.whiteHats) || !Array.isArray(d.seen) || !d.seen.every((x) => /^[0-9a-f]{16}$/.test(x))) throw new Error('scores.json: bad lists');
    if (!isMap(d.strikes) || !isMap(d.penaltyBox)) throw new Error('scores.json: bad moderation');
    return d;
}

/** Keeps only results for open "Score:" issues that exist, once each, in a known shape. */
function checkResults(results, openIssues) {
    if (!Array.isArray(results)) throw new Error('results.json: not a list');
    const open = new Map(openIssues.filter((i) => i.title.startsWith(TITLE_PREFIX)).map((i) => [i.number, i]));
    const seen = new Set();
    return results.filter((r) => {
        if (!isMap(r) || !Number.isInteger(r.number) || !open.has(r.number) || seen.has(r.number)) return false;
        if (typeof r.message != 'string' || !['refereed', 'rejected', 'banned', 'later'].includes(r.kind)) return false;
        seen.add(r.number);
        return true;
    }).map((r) => ({ number: r.number, ok: r.ok === true, kind: r.kind, message: r.message }));
}

/* ------------------------------------------------------------------- main */

function repoFromEnv() {
    const repo = process.env.GITHUB_REPOSITORY;
    if (!repo || !/^[\w.-]+\/[\w.-]+$/.test(repo)) throw new Error('set GITHUB_REPOSITORY=owner/name');
    return repo;
}

async function applyMain(dir) {
    const started = Date.now();
    const repo = repoFromEnv();
    const branch = process.env.BRANCH || 'main';
    const results = JSON.parse(fs.readFileSync(path.join(dir, 'results.json'), 'utf8'));
    // the issues as they are now, not as the referee job says they were
    const open = await listIssues(repo, 10);
    const checked = checkResults(results, open);
    console.log(results.length + ' results handed over, ' + checked.length + ' for open Score: issues');
    const newScores = path.join(dir, 'scores.json');
    if (fs.existsSync(newScores)) {
        const text = fs.readFileSync(newScores, 'utf8');
        checkScores(text);
        const tmp = FILE + '.' + process.pid + '.tmp';
        fs.writeFileSync(tmp, text);
        fs.renameSync(tmp, FILE);
        console.log(await commitAndPush(branch) ? 'pushed one commit' : 'nothing to commit');
    }
    // only now that the result is safely pushed: tell the players
    const told = await tellPlayers(repo, checked, started + 5 * 60 * 1000, 700);
    console.log('closed ' + told + ' issues');
}

module.exports = { run, listIssues, commitAndPush, tellPlayers, checkScores, checkResults, tame };

if (require.main === module) {
    const [cmd, a] = process.argv.slice(2);
    const fail = (e) => { console.error(e.message); process.exit(1); };
    if (cmd === 'list') {
        listIssues(repoFromEnv(), 10).then((issues) => process.stdout.write(JSON.stringify(issues))).catch(fail);
    } else if (cmd === 'apply' && a) {
        applyMain(a).catch(fail);
    } else {
        console.error('usage: node tools/leaderboard-apply.js list | apply <dir>');
        process.exit(2);
    }
}
