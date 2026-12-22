'use strict';
/*
 * The referee's waiting line, on disk: <dataDir>/queue.jsonl, append-only.
 *
 *   {"op":"add","job":{...}}     a run was received (POST /api/submit answered 202)
 *   {"op":"done","id":"..."}     it was refereed and the result is saved
 *
 * At start the file is read back: every "add" without a "done" is waiting
 * again, in the same order, so a restart loses nothing that was answered
 * "received". A crash in the middle of an append leaves a partial last line,
 * which is dropped (and the file trimmed to the last full line); damage
 * anywhere else refuses to start (fail closed: the owner looks first).
 *
 * The file is rewritten (atomically) with only the waiting jobs when it
 * passes 5 MB, and emptied when nothing is waiting.
 */
const fs = require('fs');
const path = require('path');
const { atomicWrite } = require('./store.js');

class JobQueue {
    constructor(dir, max, log) {
        this.file = path.join(dir, 'queue.jsonl');
        this.max = max;
        this.log = log || (() => { });
        this.jobs = new Map();   // id -> job, in arrival order
        this.size = 0;
        this.fd = null;
    }

    open() {
        let text = '';
        try { text = fs.readFileSync(this.file, 'utf8'); } catch (e) { if (e.code !== 'ENOENT') throw e; }
        const lines = text.split('\n');
        const tail = lines.pop(); // '' if the file ends with a newline
        if (tail) {
            this.log('queue.jsonl ended in a half-written line (a crash during an append): dropped it');
            fs.truncateSync(this.file, Buffer.byteLength(text) - Buffer.byteLength(tail));
        }
        lines.forEach((l, i) => {
            if (!l) return;
            let r;
            try { r = JSON.parse(l); } catch (e) { throw new Error('queue.jsonl line ' + (i + 1) + ' is damaged; refusing to start. Inspect it (and keep a copy) before removing that line.'); }
            if (r.op === 'add' && r.job && typeof r.job.id == 'string') this.jobs.set(r.job.id, r.job);
            else if (r.op === 'done') this.jobs.delete(r.id);
            else throw new Error('queue.jsonl line ' + (i + 1) + ' is not a queue record; refusing to start.');
        });
        this.size = Buffer.byteLength(text) - Buffer.byteLength(tail || '');
        this.fd = fs.openSync(this.file, 'a', 0o600);
        if (this.jobs.size) this.log(this.jobs.size + ' runs were waiting in the queue: refereeing them now');
        return this;
    }

    append(rec) {
        const line = JSON.stringify(rec) + '\n';
        fs.writeSync(this.fd, line);
        fs.fdatasyncSync(this.fd);
        this.size += Buffer.byteLength(line);
    }

    get length() { return this.jobs.size; }
    get full() { return this.jobs.size >= this.max; }

    /** Durable before it returns: the caller answers 202 only after this. */
    add(job) {
        this.append({ op: 'add', job });
        this.jobs.set(job.id, job);
    }

    has(id) { return this.jobs.has(id); }

    /** The oldest jobs not in `busy`. */
    next(busy, n) {
        const out = [];
        for (const [id, job] of this.jobs) {
            if (out.length >= n) break;
            if (!busy.has(id)) out.push(job);
        }
        return out;
    }

    oldestAgeMs(now) {
        const first = this.jobs.values().next().value;
        return first ? now - first.receivedAt : 0;
    }

    done(ids) {
        for (const id of ids) {
            if (!this.jobs.has(id)) continue;
            this.append({ op: 'done', id });
            this.jobs.delete(id);
        }
        if (!this.jobs.size && this.size > 64 * 1024) this.rewrite();
        else if (this.size > 5 * 1024 * 1024) this.rewrite();
    }

    rewrite() {
        const text = Array.from(this.jobs.values()).map((job) => JSON.stringify({ op: 'add', job }) + '\n').join('');
        fs.closeSync(this.fd);
        atomicWrite(this.file, text, false);
        this.size = Buffer.byteLength(text);
        this.fd = fs.openSync(this.file, 'a', 0o600);
    }

    close() {
        if (this.fd != null) fs.closeSync(this.fd);
        this.fd = null;
    }
}

module.exports = { JobQueue };
