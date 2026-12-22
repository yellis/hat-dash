'use strict';
/*
 * A fixed set of verification processes (verify-child.js).
 *
 *   run(job) -> Promise<{ verify, reactions } | { error }>
 *
 * Child processes rather than worker threads: a worker shares the server's
 * process, so its environment variables (the secret), its memory and its
 * file descriptors; a child started with env {} has none of them. They cost
 * about 40 MB each more than a thread would, which a 1 GB box can afford.
 *
 * Rejects with err.code = 'timeout' when a job runs past its budget (that
 * process is killed and replaced). The caller (the queue) never offers more
 * jobs than there are idle processes.
 */
const path = require('path');
const { fork } = require('child_process');

class Pool {
    constructor(opts, log) {
        this.opts = opts;
        this.log = log || (() => { });
        this.idle = [];
        this.all = new Set();
        this.seq = 0;
        this.closed = false;
        for (let i = 0; i < opts.workers; i++) this.spawn();
    }

    spawn() {
        const c = fork(path.join(__dirname, 'verify-child.js'), [], {
            env: {},
            execArgv: ['--max-old-space-size=' + (this.opts.workerMemoryMb || 160)],
            stdio: ['ignore', 'ignore', 'pipe', 'ipc'],
            serialization: 'json'
        });
        c.job = null;
        c.stderr.on('data', (d) => this.log('verify process: ' + String(d).trim().split('\n')[0]));
        c.on('message', (m) => {
            const job = c.job;
            if (!job || !m || m.id !== job.id) return;
            clearTimeout(job.timer);
            c.job = null;
            job.resolve(m.out);
            if (this.all.has(c)) this.idle.push(c);
            if (this.onIdle) this.onIdle();
        });
        c.on('error', (e) => this.log('verify process error: ' + e.message));
        c.on('exit', () => {
            this.all.delete(c);
            this.idle = this.idle.filter((x) => x !== c);
            if (c.job) {
                clearTimeout(c.job.timer);
                const e = new Error('verification failed');
                e.code = 'timeout';
                c.job.reject(e);
                c.job = null;
            }
            if (!this.closed) {
                setTimeout(() => {
                    if (this.closed) return;
                    this.spawn();
                    if (this.onIdle) this.onIdle();
                }, 200);
            }
        });
        this.all.add(c);
        this.idle.push(c);
        return c;
    }

    get free() { return this.idle.length; }
    get busy() { return this.all.size - this.idle.length; }

    run(payload) {
        return new Promise((resolve, reject) => {
            const c = this.idle.shift();
            if (this.closed || !c) {
                const e = new Error('no verifier free');
                e.code = 'busy';
                return reject(e);
            }
            const job = { id: ++this.seq, resolve, reject };
            c.job = job;
            job.timer = setTimeout(() => {
                this.log('verification took longer than ' + this.opts.timeoutMs + ' ms: restarting that process');
                c.kill('SIGKILL');
            }, this.opts.timeoutMs);
            c.send(Object.assign({ id: job.id }, payload));
        });
    }

    async close() {
        this.closed = true;
        await Promise.all(Array.from(this.all).map((c) => new Promise((r) => {
            c.once('exit', r);
            c.kill('SIGKILL');
            setTimeout(r, 2000).unref();
        })));
    }
}

/**
 * The same interface, but the referee is a separate service (verifier.js)
 * behind a unix socket: on a real server it runs as another user with no
 * network and no view of the secret or the data (deploy/hatdash-verifier.*).
 * `workers` is how many jobs are in flight at once (match the verifier's).
 */
class RemotePool {
    constructor(opts, log) {
        this.opts = opts;
        this.log = log || (() => { });
        this.capacity = opts.workers;
        this.jobs = new Map();       // id -> { resolve, reject, timer }
        this.seq = 0;
        this.closed = false;
        this.sock = null;
        this.buf = '';
        this.downUntil = 0;
    }

    connect() {
        if (this.sock || this.closed) return this.sock;
        const net = require('net');
        const s = net.createConnection(this.opts.socket);
        s.setEncoding('utf8');
        s.on('data', (chunk) => {
            this.buf += chunk;
            let nl;
            while ((nl = this.buf.indexOf('\n')) >= 0) {
                const line = this.buf.slice(0, nl);
                this.buf = this.buf.slice(nl + 1);
                let m = null;
                try { m = JSON.parse(line); } catch (e) { continue; }
                const job = m && this.jobs.get(m.id);
                if (!job) continue;
                this.jobs.delete(m.id);
                clearTimeout(job.timer);
                if (m.error) {
                    const e = new Error('verifier: ' + m.error);
                    e.code = m.error === 'busy' ? 'busy' : 'timeout';
                    job.reject(e);
                } else {
                    job.resolve(m.out && typeof m.out == 'object' ? m.out : { error: 'bad answer from the verifier' });
                }
                if (this.onIdle) setImmediate(this.onIdle);
            }
        });
        const gone = (why) => {
            if (this.sock !== s) return;
            this.sock = null;
            this.buf = '';
            this.downUntil = Date.now() + 2000;
            if (!this.closed) this.log('verifier connection lost (' + why + '): retrying');
            for (const [id, job] of this.jobs) {
                clearTimeout(job.timer);
                const e = new Error('verifier unavailable');
                e.code = 'down';
                job.reject(e);
                this.jobs.delete(id);
            }
            if (!this.closed && this.onIdle) setTimeout(this.onIdle, 2100).unref();
        };
        s.on('error', (e) => gone(e.code || e.message));
        s.on('close', () => gone('closed'));
        this.sock = s;
        return s;
    }

    get free() { return this.closed || Date.now() < this.downUntil ? 0 : Math.max(0, this.capacity - this.jobs.size); }
    get busy() { return this.jobs.size; }

    run(payload) {
        return new Promise((resolve, reject) => {
            const s = this.free > 0 ? this.connect() : null;
            if (!s) {
                const e = new Error('no verifier free');
                e.code = 'busy';
                return reject(e);
            }
            const id = ++this.seq;
            const job = { resolve, reject };
            job.timer = setTimeout(() => {
                this.jobs.delete(id);
                const e = new Error('verification timed out');
                e.code = 'timeout';
                reject(e);
            }, this.opts.timeoutMs + 5000);
            this.jobs.set(id, job);
            s.write(JSON.stringify({ id, code: payload.code, trace: !!payload.trace }) + '\n');
        });
    }

    async close() {
        this.closed = true;
        if (this.sock) this.sock.destroy();
    }
}

/** A RemotePool when cfg.verify.socket is set (production), else local child processes. */
function makePool(opts, log) {
    return opts.socket ? new RemotePool(opts, log) : new Pool(opts, log);
}

module.exports = { Pool, RemotePool, makePool };
