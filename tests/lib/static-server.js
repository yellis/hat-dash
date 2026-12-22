/*
 * Hat Dash - a tiny static file server for tests and for trying out pull
 * requests (tools/smoke.js, tools/try-pr.js). Node standard library only.
 *
 *     const { serve } = require('./tests/lib/static-server.js');
 *     const s = await serve(folder, { port: 8790 });   // port 0 = any free port
 *     s.url      // 'http://localhost:8790/'
 *     await s.close();
 *
 * It serves files and nothing else: no directory listings, nothing outside
 * the folder (symlinks included), no dot-files (.git, .claude), GET and HEAD
 * only, on the loopback interface only. It never runs anything from the
 * folder it serves, which is the point when that folder is somebody's pull
 * request: this file is loaded from YOUR checkout, the folder is only data.
 */
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');

const TYPES = {
    '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
    '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
    '.json': 'application/json; charset=utf-8', '.webmanifest': 'application/manifest+json; charset=utf-8',
    '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif',
    '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.webp': 'image/webp',
    '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf',
    '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.wav': 'audio/wav',
    '.txt': 'text/plain; charset=utf-8', '.md': 'text/plain; charset=utf-8'
};

/**
 * @param {string} root folder to serve
 * @param {{port?: number, host?: string, log?: (line: string) => void}} [opts]
 * @returns {Promise<{url: string, port: number, server: import('http').Server, close: () => Promise<void>}>}
 */
function serve(root, opts) {
    opts = opts || {};
    const realRoot = fs.realpathSync(root);
    const host = opts.host || '127.0.0.1';

    const server = http.createServer((req, res) => {
        const send = (status, body, type) => {
            res.writeHead(status, {
                'Content-Type': type || 'text/plain; charset=utf-8',
                'Cache-Control': 'no-store',
                'X-Content-Type-Options': 'nosniff'
            });
            res.end(req.method === 'HEAD' ? undefined : body);
            if (opts.log) opts.log(status + ' ' + req.method + ' ' + req.url);
        };
        if (req.method !== 'GET' && req.method !== 'HEAD') return send(405, 'GET only');
        let rel;
        try {
            rel = decodeURIComponent(new URL(req.url, 'http://x').pathname);
        } catch (e) {
            return send(400, 'bad path');
        }
        if (rel.includes('\0') || rel.split('/').some((p) => p.startsWith('.') && p !== '.')) return send(404, 'not found');
        let file = path.join(realRoot, rel);
        try {
            if (fs.statSync(file).isDirectory()) {
                if (!rel.endsWith('/')) {
                    res.writeHead(302, { Location: rel + '/' });
                    return res.end();
                }
                file = path.join(file, 'index.html');
            }
            // after symlinks are resolved, still inside the folder?
            const real = fs.realpathSync(file);
            if (real !== realRoot && !real.startsWith(realRoot + path.sep)) return send(404, 'not found');
            const data = fs.readFileSync(real);
            send(200, data, TYPES[path.extname(real).toLowerCase()] || 'application/octet-stream');
        } catch (e) {
            send(404, 'not found');
        }
    });

    return new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(opts.port || 0, host, () => {
            const port = server.address().port;
            resolve({
                // "localhost", not 127.0.0.1: the same kind of origin as the usual dev server
                url: 'http://localhost:' + port + '/',
                port,
                server,
                close: () => new Promise((done) => {
                    server.close(() => done());
                    if (server.closeAllConnections) server.closeAllConnections();
                })
            });
        });
    });
}

module.exports = { serve, TYPES };

if (require.main === module) {
    // node tests/lib/static-server.js [folder] [port]
    const folder = path.resolve(process.argv[2] || path.join(__dirname, '..', '..'));
    serve(folder, { port: Number(process.argv[3]) || 8790 }).then((s) => {
        console.log('serving ' + folder + ' at ' + s.url + '  (Ctrl+C to stop)');
    }, (e) => { console.error(e.message); process.exit(1); });
}
