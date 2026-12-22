#!/usr/bin/env node
/*
 * Hat Dash hosted mode - the referee as a service of its own.
 *
 *     node tools/hosted/verifier.js --socket <path> [--workers N] [--timeout-ms 15000] [--memory-mb 160]
 *     (or started by systemd socket activation: deploy/hatdash-verifier.socket)
 *
 * Why: refereeing runs the engine and the gameplay mods, and a Node vm
 * context is not a security boundary. Children of the leaderboard server run
 * as the server's user, so code that escaped the vm there could read what
 * that user can read: /proc/<server>/environ (the HMAC secret), the data
 * directory, the deploy key; and use the network. As its own systemd service
 * (deploy/hatdash-verifier.service) the referee runs as a throwaway user
 * (DynamicUser) with no network, no view of /etc/hatdash or /var/lib/hatdash,
 * and a read-only file system. The leaderboard server talks to it over one
 * unix socket that only the server's user can open (pool.js, RemotePool).
 *
 * What a compromised referee can still do: answer wrongly (say a forged run
 * verified). That is the same trust as before; nothing more.
 *
 * Protocol: newline-delimited JSON in both directions.
 *     -> { "id": 1, "code": "HD1:...", "trace": false }
 *     <- { "id": 1, "out": { "verify": {...}, "reactions": [...] } }  or  { "id": 1, "error": "busy" | "timeout" | "bad request" }
 */
'use strict';

const net = require('net');
const fs = require('fs');
const os = require('os');
const { Pool } = require('./pool.js');

const MAX_LINE = 80000;      // a replay code is at most 60,000 characters
const MAX_WAITING = 2000;    // jobs waiting for a free process, across all connections

function arg(name, fallback) {
    const i = process.argv.indexOf(name);
    return i >= 0 ? process.argv[i + 1] : fallback;
}

function start(opts) {
    const log = opts.log || ((m) => console.error(new Date().toISOString() + ' verifier: ' + m));
    const pool = new Pool({ workers: opts.workers, timeoutMs: opts.timeoutMs, workerMemoryMb: opts.memoryMb }, log);
    const waiting = [];

    function pump() {
        while (pool.free && waiting.length) {
            const w = waiting.shift();
            if (w.sock.destroyed) continue;
            pool.run({ code: w.job.code, trace: !!w.job.trace }).then(
                (out) => reply(w.sock, { id: w.job.id, out }),
                (e) => reply(w.sock, { id: w.job.id, error: e && e.code === 'busy' ? 'busy' : 'timeout' })
            );
        }
    }
    pool.onIdle = pump;

    function reply(sock, msg) {
        if (!sock.destroyed) sock.write(JSON.stringify(msg) + '\n');
    }

    const server = net.createServer((sock) => {
        let buf = '';
        sock.setEncoding('utf8');
        sock.on('data', (chunk) => {
            buf += chunk;
            let nl;
            while ((nl = buf.indexOf('\n')) >= 0) {
                const line = buf.slice(0, nl);
                buf = buf.slice(nl + 1);
                let job = null;
                try { job = JSON.parse(line); } catch (e) { }
                if (!job || !Number.isInteger(job.id) || typeof job.code != 'string' || job.code.length > MAX_LINE) {
                    reply(sock, { id: job && Number.isInteger(job.id) ? job.id : null, error: 'bad request' });
                    continue;
                }
                if (waiting.length >= MAX_WAITING) { reply(sock, { id: job.id, error: 'busy' }); continue; }
                waiting.push({ sock, job });
            }
            if (buf.length > MAX_LINE) { log('a line longer than ' + MAX_LINE + ' bytes: closing that connection'); sock.destroy(); }
            pump();
        });
        sock.on('error', () => { });
    });
    server.on('error', (e) => { log('socket error: ' + e.message); process.exit(1); });

    const listenFds = Number(process.env.LISTEN_FDS || 0);
    if (listenFds >= 1 && Number(process.env.LISTEN_PID) === process.pid) {
        server.listen({ fd: 3 }, () => log('listening on the socket systemd handed over, ' + opts.workers + ' process(es)'));
    } else {
        if (!opts.socket) { log('give --socket <path> (or start me with systemd socket activation)'); process.exit(2); }
        if (process.platform !== 'win32') { try { fs.unlinkSync(opts.socket); } catch (e) { } }
        server.listen(opts.socket, () => {
            if (process.platform !== 'win32') { try { fs.chmodSync(opts.socket, 0o600); } catch (e) { } }
            log('listening on ' + opts.socket + ', ' + opts.workers + ' process(es)');
        });
    }
    const stop = () => { server.close(); pool.close().then(() => process.exit(0)); };
    process.on('SIGTERM', stop);
    process.on('SIGINT', stop);
    return { server, pool };
}

module.exports = { start };

if (require.main === module) {
    const auto = Math.max(1, Math.min(os.cpus().length, Math.floor(os.totalmem() / (110 * 1024 * 1024)), 8));
    const w = arg('--workers', process.env.HATDASH_VERIFY_WORKERS || 'auto');
    start({
        socket: arg('--socket', process.env.HATDASH_VERIFY_SOCKET || null),
        workers: w === 'auto' ? auto : Math.max(1, Math.min(16, Number(w) || 1)),
        timeoutMs: Number(arg('--timeout-ms', 15000)) || 15000,
        memoryMb: Number(arg('--memory-mb', 160)) || 160
    });
}
