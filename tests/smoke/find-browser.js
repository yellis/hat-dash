/*
 * Hat Dash - find an installed Chrome, Edge or Chromium for the browser
 * smoke test (tools/smoke.js). Node standard library only.
 *
 *     const { findBrowser } = require('./tests/smoke/find-browser.js');
 *     const found = findBrowser();   // { path, how } or { path: null, tried: [...], problem? }
 *
 * The order:
 *   1. CHROME_PATH, if it is set. It is an explicit choice, so if it points at
 *      nothing we say so and stop, rather than quietly testing some other
 *      browser than the one you asked for.
 *   2. The usual install places for the operating system (Chrome, then Edge,
 *      then Chromium; stable before beta/dev/canary).
 *   3. The usual command names on PATH (google-chrome, chromium, ...), looked
 *      up by hand: no shell is started, so nothing in PATH gets to run.
 *
 * Everything it reads (environment, platform, "does this file exist") can be
 * passed in, so the search can be tested without touching the machine.
 */
'use strict';

const fs = require('fs');
const path = require('path');

function defaultExists(p) {
    try {
        return fs.statSync(p).isFile();
    } catch (e) {
        return false;
    }
}

/** Install places, per OS, most likely first. */
function knownLocations(platform, env) {
    if (platform === 'win32') {
        const roots = [env.PROGRAMFILES, env['PROGRAMFILES(X86)'], env.LOCALAPPDATA, env.ProgramW6432]
            .filter(Boolean);
        const rel = [
            'Google\\Chrome\\Application\\chrome.exe',
            'Microsoft\\Edge\\Application\\msedge.exe',
            'Chromium\\Application\\chrome.exe',
            'Google\\Chrome Beta\\Application\\chrome.exe',
            'Google\\Chrome Dev\\Application\\chrome.exe',
            'Google\\Chrome SxS\\Application\\chrome.exe',
            'Microsoft\\Edge Beta\\Application\\msedge.exe',
            'Microsoft\\Edge Dev\\Application\\msedge.exe'
        ];
        const out = [];
        rel.forEach((r) => roots.forEach((root) => out.push(path.win32.join(root, r))));
        return out;
    }
    if (platform === 'darwin') {
        const apps = [
            'Google Chrome.app/Contents/MacOS/Google Chrome',
            'Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
            'Chromium.app/Contents/MacOS/Chromium',
            'Google Chrome Beta.app/Contents/MacOS/Google Chrome Beta',
            'Google Chrome Canary.app/Contents/MacOS/Google Chrome Canary'
        ];
        const dirs = ['/Applications'];
        if (env.HOME) dirs.push(path.posix.join(env.HOME, 'Applications'));
        const out = [];
        apps.forEach((a) => dirs.forEach((d) => out.push(path.posix.join(d, a))));
        return out;
    }
    // Linux and the rest: the packages' usual paths (PATH is searched as well)
    return [
        '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/opt/google/chrome/chrome',
        '/usr/bin/microsoft-edge', '/usr/bin/microsoft-edge-stable', '/opt/microsoft/msedge/msedge',
        '/usr/bin/chromium', '/usr/bin/chromium-browser', '/snap/bin/chromium'
    ];
}

const PATH_NAMES = ['google-chrome', 'google-chrome-stable', 'chrome', 'msedge', 'microsoft-edge',
    'microsoft-edge-stable', 'chromium', 'chromium-browser'];

/** `which`, without a shell. */
function onPath(platform, env, exists) {
    const sep = platform === 'win32' ? ';' : ':';
    const join = platform === 'win32' ? path.win32.join : path.posix.join;
    const dirs = String(env.PATH || env.Path || '').split(sep).filter(Boolean);
    const exts = platform === 'win32' ? ['.exe'] : [''];
    for (const name of PATH_NAMES) {
        for (const dir of dirs) {
            for (const ext of exts) {
                const p = join(dir.replace(/^"|"$/g, ''), name + ext);
                if (exists(p)) return p;
            }
        }
    }
    return null;
}

/**
 * @param {{env?: object, platform?: string, exists?: (p: string) => boolean}} [opts]
 * @returns {{path: string|null, how?: string, tried?: string[], problem?: string}}
 */
function findBrowser(opts) {
    opts = opts || {};
    const env = opts.env || process.env;
    const platform = opts.platform || process.platform;
    const exists = opts.exists || defaultExists;

    if (env.CHROME_PATH) {
        if (exists(env.CHROME_PATH)) return { path: env.CHROME_PATH, how: 'CHROME_PATH' };
        return {
            path: null, tried: [env.CHROME_PATH],
            problem: 'CHROME_PATH is set to "' + env.CHROME_PATH + '", but there is no file there.'
        };
    }
    const places = knownLocations(platform, env);
    for (const p of places) {
        if (exists(p)) return { path: p, how: 'install location' };
    }
    const p = onPath(platform, env, exists);
    if (p) return { path: p, how: 'PATH' };
    return { path: null, tried: places.concat(PATH_NAMES.map((n) => n + ' on PATH')) };
}

/** The one line to print when nothing was found. */
function howToPoint(platform) {
    const example = (platform || process.platform) === 'win32'
        ? '$env:CHROME_PATH = "C:\\path\\to\\chrome.exe"; node tools/smoke.js'
        : 'CHROME_PATH=/path/to/chrome node tools/smoke.js';
    return 'Install Chrome, Edge or Chromium, or point CHROME_PATH at one:  ' + example;
}

module.exports = { findBrowser, howToPoint, knownLocations };
