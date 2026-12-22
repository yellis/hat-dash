#!/usr/bin/env node
/*
 * Hat Dash - moderation for the hosted leaderboard (tools/hosted/server.js).
 *
 *   node tools/server-admin.js [--config file] <command> [args]
 *
 * On the server (deploy/README.md), with the secret from the env file:
 *   sudo -u hatdash node --env-file=/etc/hatdash/hatdash.env tools/server-admin.js stats
 *
 *   stats                         counters, board sizes, players with hats on record, publisher state
 *   shadow [n]                    the last n runs the private judge held back (default 50)
 *   promote <id>                  put a shadowed run on the board
 *   demote <id>                   take a run off the board, into the shadow list
 *   remove <id>                   take a run off the board and out of the shadow list (and its player's hats, if it was the last)
 *   ban name|device|ip <v> [why]  device / ip: the 16-character hashes shown by "shadow" and the audit log
 *   ban link <link> [why]         refuse a profile link; it comes off every row (the runs stay)
 *   unban name|device|ip|link <v> also clears that device's / address's strikes and penalty box
 *   unlink id <id>                take the profile link off every row of that run's player (they may put it back: ban link)
 *   unlink name <name>            take the profile link off every row with that display name
 *   bans                          the ban list, penalty box and strikes
 *   whitehat <name>               add a name to the White Hat Hall of Fame
 *   counts                        games and jumps: all time and the last 14 days (tools/hosted/counts.js)
 *   counts set total|today <games> <jumps>   correct them, after somebody made numbers up
 *   publish                       publish now instead of waiting for the next round
 *   reload                        re-read the config file now (switches, limits, freshness)
 *   audit [n]                     the last n lines of the audit log (default 20)
 *
 * <id> is a run id (the "id" in scores.json and the audit log); 6 or more
 * leading characters are enough.
 *
 * While the server runs, commands go to its admin port (127.0.0.1 only,
 * authenticated with a key derived from the secret), so nothing is written
 * behind its back. When it is stopped, they work on the files directly.
 */
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const config = require('./hosted/config.js');
const tokens = require('./hosted/tokens.js');
const { Store } = require('./hosted/store.js');
const ops = require('./hosted/ops.js');

function usage() {
    console.error(fs.readFileSync(__filename, 'utf8').split('\n').slice(2, 33).map((l) => l.replace(/^ \* ?/, '')).join('\n'));
    process.exit(2);
}

function viaServer(cfg, cmd, args) {
    const k = tokens.keys(cfg.secret);
    const token = crypto.createHmac('sha256', k.admin).update('admin-v1').digest('hex');
    const body = JSON.stringify({ cmd, args });
    return new Promise((resolve, reject) => {
        const req = http.request({
            host: '127.0.0.1', port: cfg.adminPort, path: '/admin', method: 'POST',
            headers: { 'content-type': 'application/json', authorization: 'Bearer ' + token, 'x-hatdash-admin': '1', 'content-length': Buffer.byteLength(body) }
        }, (res) => {
            let text = '';
            res.on('data', (c) => { text += c; });
            res.on('end', () => {
                try { resolve(JSON.parse(text)); } catch (e) { reject(new Error('the server answered ' + res.statusCode)); }
            });
        });
        req.on('error', reject);
        req.setTimeout(30000, () => req.destroy(new Error('timed out')));
        req.end(body);
    });
}

async function main() {
    const argv = process.argv.slice(2);
    const ci = argv.indexOf('--config');
    const rest = ci >= 0 ? argv.slice(0, ci).concat(argv.slice(ci + 2)) : argv;
    const [cmd, ...args] = rest;
    if (!cmd || cmd === 'help' || cmd === '--help') usage();
    const { cfg, errors } = config.load(argv);
    if (errors.length) {
        for (const e of errors) console.error('ERROR: ' + e);
        process.exit(1);
    }

    if (cmd === 'audit') {
        const n = Number(args[0]) || 20;
        const file = path.join(cfg.dataDir, 'audit', 'audit.jsonl');
        let lines = [];
        try { lines = fs.readFileSync(file, 'utf8').trim().split('\n').filter(Boolean); } catch (e) { }
        for (const l of lines.slice(-n)) {
            try {
                const r = JSON.parse(l);
                if (r.replay && r.replay.length > 80) r.replay = r.replay.slice(0, 77) + '...';
                console.log(JSON.stringify(r));
            } catch (e) { console.log(l); }
        }
        return;
    }

    let r;
    if (cfg.adminPort) {
        try {
            r = await viaServer(cfg, cmd, args);
        } catch (e) {
            if (e.code !== 'ECONNREFUSED') throw e;
        }
    }
    if (!r) {
        console.error('(server not running: working on the files in ' + cfg.dataDir + ')');
        const store = new Store(cfg, (m) => console.error(m)).open();
        r = await ops.run({ store }, cmd, args);
        store.flush();
    }
    console.log(r.text);
    process.exit(r.ok ? 0 : 1);
}

main().catch((e) => {
    console.error(e.message);
    process.exit(1);
});
