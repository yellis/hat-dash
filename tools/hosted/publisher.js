'use strict';
/*
 * Publishes the public board to a small GitHub repository with Pages switched
 * on, so that reading the leaderboard costs this server nothing.
 *
 * Every publish.intervalSec (default 10 minutes), and only if the public file
 * would change: write <repoPath>/<file>, commit with one fixed message, push.
 * Small extra files (counts.json) go out in the same commit; the same rule
 * holds: a round in which no file changed makes no commit.
 * git is run with execFile and fixed argument lists; no data ever reaches a
 * shell or a command line (the board goes into the file, nothing else).
 * The deploy key path (checked to be plain characters by config.js) goes into
 * GIT_SSH_COMMAND. The deploy key can write to that one repository only.
 *
 * A failed push is logged and tried again (a commit that is already made is
 * pushed then, even if nothing else changed). After a failure the attempts
 * back off: every round, then every 2nd, 4th, up to every 6th. The server
 * keeps taking runs meanwhile. If the remote moved (somebody committed to the
 * scores repository by hand), the clone is reset to it and the current board
 * is committed on top: this server owns that file.
 *
 * History grows by at most one small commit per round. With
 * publish.squashDays > 0 (opt-in), once that many days have passed the branch
 * is replaced by one commit holding the current file and force-pushed.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFile } = require('child_process');
const { atomicWrite } = require('./store.js');

class Publisher {
    constructor(cfg, render, log, extra) {
        this.cfg = cfg.publish;
        this.render = render; // () -> the public board
        // file name -> () -> the public object; the board first
        this.files = Object.assign({ [this.cfg.file]: render }, extra);
        this.log = log || (() => { });
        this.lastHash = null;
        this.pendingPush = false;
        this.running = false;
        this.timer = null;
        this.lastOk = null;
        this.lastError = null;
        this.commits = 0;
        this.failures = 0;
        this.skip = 0;
    }

    get enabled() { return !!this.cfg.repoPath; }
    get stampFile() { return path.join(this.cfg.repoPath, '.git', 'hatdash-last-squash'); }

    git(args) {
        const env = Object.assign({}, process.env, { GIT_TERMINAL_PROMPT: '0' });
        delete env.HATDASH_SECRET; // git and ssh have no use for it
        if (this.cfg.deployKey) {
            env.GIT_SSH_COMMAND = 'ssh -i ' + this.cfg.deployKey + ' -o IdentitiesOnly=yes -o BatchMode=yes -o StrictHostKeyChecking=accept-new';
        }
        return new Promise((resolve) => {
            execFile('git', ['-C', this.cfg.repoPath].concat(args), { env, timeout: 120000, maxBuffer: 4 * 1024 * 1024 }, (err, stdout, stderr) => {
                resolve({ code: err ? (typeof err.code == 'number' ? err.code : 1) : 0, stdout: String(stdout), stderr: String(stderr).trim() });
            });
        });
    }

    async mustGit(args) {
        const r = await this.git(args);
        if (r.code) throw new Error('git ' + args[0] + ': ' + (r.stderr.split('\n').pop() || 'exit ' + r.code));
        return r;
    }

    commit(message) {
        return this.mustGit(['-c', 'user.name=' + this.cfg.gitName, '-c', 'user.email=' + this.cfg.gitEmail,
            'commit', '--quiet', '--no-verify', '-m', message]);
    }

    start() {
        if (!this.enabled) return;
        const first = setTimeout(() => this.tick(), 5000); // soon after start: today's daily seed, a board recovered from disk
        first.unref();
        this.timer = setInterval(() => this.tick(), this.cfg.intervalSec * 1000);
        this.timer.unref();
    }

    stop() { clearInterval(this.timer); }

    squashDue(now) {
        if (!(this.cfg.squashDays > 0)) return false;
        let last = 0;
        try { last = Number(fs.readFileSync(this.stampFile, 'utf8')) || 0; } catch (e) { }
        if (!last) {
            try { fs.writeFileSync(this.stampFile, String(now)); } catch (e) { }
            return false;
        }
        return now - last > this.cfg.squashDays * 86400000;
    }

    /** Every file as it should be now: [{ file, text }]. */
    renderAll() {
        return Object.keys(this.files).map((name) => ({ file: path.join(this.cfg.repoPath, name), text: JSON.stringify(this.files[name](), null, 1) + '\n' }));
    }

    /** Write what differs, and stage it all. */
    async stage(out) {
        for (const f of out) {
            let onDisk = null;
            try { onDisk = fs.readFileSync(f.file, 'utf8'); } catch (e) { }
            if (onDisk !== f.text) atomicWrite(f.file, f.text, false);
        }
        await this.mustGit(['add', '--'].concat(Object.keys(this.files)));
    }

    async squash(out) {
        const b = this.cfg.branch;
        await this.git(['branch', '-D', 'hatdash-squash']); // left over from a failed attempt, if any
        await this.mustGit(['checkout', '--quiet', '--orphan', 'hatdash-squash']);
        await this.mustGit(['rm', '-r', '--cached', '--quiet', '--ignore-unmatch', '.']);
        await this.stage(out);
        await this.commit('Leaderboard (history squashed)');
        const r = await this.git(['push', '--quiet', '--force', 'origin', 'HEAD:refs/heads/' + b]);
        if (r.code) throw new Error('squash push: ' + (r.stderr.split('\n').pop() || 'exit ' + r.code));
        await this.mustGit(['branch', '-M', 'hatdash-squash', b]);
        await this.git(['gc', '--quiet', '--prune=now']);
        fs.writeFileSync(this.stampFile, String(Date.now()));
        this.pendingPush = false;
        this.log('scores repository history squashed to one commit');
    }

    /**
     * One round. Returns 'off' | 'busy' | 'waiting' (backing off) | 'unchanged' |
     * 'pushed' | 'squashed' | 'failed'. force: ignore the backoff (admin "publish").
     */
    async tick(force) {
        if (!this.enabled) return 'off';
        if (this.running) return 'busy';
        if (this.skip > 0 && !force) { this.skip--; return 'waiting'; }
        this.running = true;
        try {
            const out = this.renderAll();
            const hash = crypto.createHash('sha256').update(out.map((f) => f.text).join('\0')).digest('hex');
            if (this.squashDue(Date.now())) {
                await this.squash(out);
                this.lastHash = hash;
                this.failures = 0;
                this.lastOk = new Date().toISOString();
                return 'squashed';
            }
            if (hash === this.lastHash && !this.pendingPush) return 'unchanged';
            await this.stage(out);
            if ((await this.git(['diff', '--cached', '--quiet'])).code) {
                await this.commit('Leaderboard update');
                this.commits++;
                this.pendingPush = true;
            }
            this.lastHash = hash;
            if (!this.pendingPush) return 'unchanged';
            await this.push(out);
            this.lastOk = new Date().toISOString();
            this.lastError = null;
            this.failures = 0;
            return 'pushed';
        } catch (e) {
            this.lastError = e.message;
            this.failures++;
            this.skip = Math.min(5, Math.pow(2, this.failures - 1) - 1);
            this.log('publish failed (' + this.failures + ' in a row; next try in ' + (this.skip + 1) + ' round(s)): ' + e.message);
            return 'failed';
        } finally {
            this.running = false;
        }
    }

    async push(out) {
        const b = this.cfg.branch;
        let r = await this.git(['push', '--quiet', 'origin', 'HEAD:refs/heads/' + b]);
        if (r.code && /rejected|non-fast-forward|fetch first/i.test(r.stderr)) {
            // the remote moved: take it, put our file back on top, push again
            this.log('scores repository moved under us: resetting to it and committing the board on top');
            await this.mustGit(['fetch', '--quiet', 'origin', b]);
            await this.mustGit(['reset', '--quiet', '--hard', 'FETCH_HEAD', '--']);
            await this.stage(out);
            if ((await this.git(['diff', '--cached', '--quiet'])).code) {
                await this.commit('Leaderboard update');
                this.commits++;
            }
            r = await this.git(['push', '--quiet', 'origin', 'HEAD:refs/heads/' + b]);
        }
        if (r.code) throw new Error('push: ' + (r.stderr.split('\n').pop() || 'exit ' + r.code));
        this.pendingPush = false;
    }
}

module.exports = { Publisher };
