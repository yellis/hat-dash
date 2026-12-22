/*
 * Hat Dash - the headless page harness: boots the REAL play page (or the
 * Wardrobe) in Node, with no dependencies and no browser, so the page logic
 * (which mods load, hats, cheat codes, sharing, the result card) can be
 * unit-tested in milliseconds.
 *
 *     const { bootPage } = require('../lib/page.js');
 *     const page = await bootPage('/play/?mods=moon', {
 *         storage: { 'hatdash.look': '2020' },   // values that are not strings are JSON-encoded
 *         now: Date.UTC(2026, 0, 15, 12),         // the page's clock (default: that same moment)
 *         touch: false                            // matchMedia says "(hover: none) and (pointer: coarse)"
 *     });
 *     page.eval('HatDash.enabledMods')           // a value from the page, copied out as JSON
 *     await page.botRun({ seed: 7, ticks: 600 }) // the built-in bot plays, then lets the unicorn crash
 *     await page.playReplay(code)                // feed a replay code's inputs to the real Runner
 *     page.stored('hats')                        // localStorage 'hatdash.hats', parsed
 *     await page.type('MOON')                    // keydown/keyup through the page's own listeners
 *     await page.advance(600)                    // move the page's clock; due timers run
 *     page.errors, page.warnings, page.unsupported, page.navigations, page.clipboard
 *
 *   Other options: fetch(href, init) -> { status, body } | { error: true } | null answers
 *   requests first (null: the repository file as usual); afterScript: { 'play/js/config.js':
 *   'code' } runs code right after that script (hosted mode: set HatDash.config.api there).
 *
 * How it works. The page's HTML is parsed into the small DOM in
 * tests/lib/mini-dom.js inside a fresh vm context (one per boot, so tests
 * cannot leak into each other), and the page's own <script src> files run in
 * order, as a browser would run them. Around them: a fake location and
 * history, localStorage, fetch (reads files from the repository, same origin
 * only), matchMedia, <script> elements that run their file and fire onload,
 * images that "load" (with the real size of a PNG in the repo), and timers,
 * animation frames, Date and performance.now on a clock the test moves.
 * Nothing waits on real time, and Math.random is seeded, so a test does the
 * same thing every time.
 *
 * The game itself is driven tick by tick: startRun() is what the engine's own
 * restart() does (a fresh run on a given seed), step(n) runs n fixed ticks.
 * Animation frames never run by themselves.
 *
 * Fails soft. A DOM feature this harness does not have gives undefined and is
 * listed in page.unsupported; console.error calls and exceptions thrown by the
 * page's scripts, listeners and timers are collected in page.errors instead of
 * stopping the test. Tests decide what to assert about them.
 *
 * Cross-realm trap: objects made inside the page (arrays, plain objects) are
 * not instances of this file's Array or Object, so assert.deepStrictEqual on
 * them fails. Use page.eval(expression), which copies the value out as JSON.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const dom = require('./mini-dom.js');

const ROOT = path.join(__dirname, '..', '..');
const ORIGIN = 'http://localhost:8777';
const DEFAULT_NOW = Date.UTC(2026, 0, 15, 12, 0, 0); // a Thursday in January: outside Winter Bash, not 2-4 am anywhere near Europe

// compiled scripts are kept across boots: the engine alone is 3,000 lines
const scriptCache = new Map();
function compiled(file) {
    const st = fs.statSync(file);
    const key = file + ':' + st.mtimeMs + ':' + st.size;
    let s = scriptCache.get(key);
    if (!s) {
        s = new vm.Script(fs.readFileSync(file, 'utf8'), { filename: file });
        scriptCache.set(key, s);
    }
    return s;
}

/** A repository file for a same-origin URL path, or null (outside the repository, or missing). */
function repoFile(pathname) {
    let p;
    try { p = decodeURIComponent(pathname); } catch (e) { return null; }
    if (p.endsWith('/')) p += 'index.html';
    const file = path.resolve(ROOT, '.' + p);
    if (file !== ROOT && !file.startsWith(ROOT + path.sep)) return null;
    try {
        const st = fs.statSync(file);
        if (st.isDirectory()) return repoFile(pathname.replace(/\/?$/, '/'));
        return file;
    } catch (e) { return null; }
}

/** width and height of a PNG from its header, or null */
function pngSize(file) {
    try {
        const fd = fs.openSync(file, 'r');
        const b = Buffer.alloc(24);
        fs.readSync(fd, b, 0, 24, 0);
        fs.closeSync(fd);
        if (b.toString('ascii', 1, 4) != 'PNG') return null;
        return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
    } catch (e) { return null; }
}

// a small seeded generator for the page's Math.random (mulberry32)
function mulberry32(a) {
    return function () {
        a |= 0; a = a + 0x6D2B79F5 | 0;
        let t = Math.imul(a ^ a >>> 15, 1 | a);
        t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
        return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
}

const KEYCODES = {
    Space: [32, ' '], ArrowUp: [38, 'ArrowUp'], ArrowDown: [40, 'ArrowDown'], ArrowLeft: [37, 'ArrowLeft'],
    ArrowRight: [39, 'ArrowRight'], Enter: [13, 'Enter'], Escape: [27, 'Escape'], Tab: [9, 'Tab'],
    Backspace: [8, 'Backspace'], ShiftLeft: [16, 'Shift'], Slash: [191, '/']
};
const TOKENS = { up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight', ' ': 'Space' };
function keyInfo(code, shift) {
    if (KEYCODES[code]) return { keyCode: KEYCODES[code][0], key: code == 'Slash' && shift ? '?' : KEYCODES[code][1] };
    let m = /^Key([A-Z])$/.exec(code);
    if (m) return { keyCode: m[1].charCodeAt(0), key: shift ? m[1] : m[1].toLowerCase() };
    m = /^Digit(\d)$/.exec(code);
    if (m) return { keyCode: 48 + Number(m[1]), key: m[1] };
    throw new Error('page.key: unknown key code "' + code + '" (use KeyboardEvent.code names: KeyA, Space, ArrowUp, ...)');
}

class Storage_ {
    constructor(map, blocked) { this._map = map; this._blocked = blocked; }
    _check() {
        if (this._blocked) { const e = new Error('The operation is insecure.'); e.name = 'SecurityError'; throw e; }
    }
    getItem(k) { this._check(); k = String(k); return this._map.has(k) ? this._map.get(k) : null; }
    setItem(k, v) { this._check(); this._map.set(String(k), String(v)); }
    removeItem(k) { this._check(); this._map.delete(String(k)); }
    clear() { this._check(); this._map.clear(); }
    key(i) { this._check(); return Array.from(this._map.keys())[i] ?? null; }
    get length() { this._check(); return this._map.size; }
}

class Location_ {
    constructor(page, url) { this._page = page; this._url = new URL(url); }
    get href() { return this._url.href; }
    set href(v) { this._page._navigate(v); }
    get origin() { return this._url.origin; }
    get protocol() { return this._url.protocol; }
    get host() { return this._url.host; }
    get hostname() { return this._url.hostname; }
    get port() { return this._url.port; }
    get pathname() { return this._url.pathname; }
    set pathname(v) { const u = new URL(this._url.href); u.pathname = v; this._page._navigate(u.href); }
    get search() { return this._url.search; }
    set search(v) { const u = new URL(this._url.href); u.search = v; this._page._navigate(u.href); }
    get hash() { return this._url.hash; }
    set hash(v) { const u = new URL(this._url.href); u.hash = v; this._page._navigate(u.href); }
    assign(v) { this._page._navigate(v); }
    replace(v) { this._page._navigate(v); }
    reload() { this._page.navigations.push('reload'); }
    toString() { return this._url.href; }
}

class Page {
    constructor(url, opts) {
        this.opts = opts;
        this.url = url;
        this.errors = [];
        this.warnings = [];
        this.logs = [];
        this._unsupported = new Set();
        this.navigations = [];
        this.clipboard = [];
        this.opened = [];
        this.prompts = [];
        this._pending = 0;
        this.clock = { now: opts.now != null ? opts.now : DEFAULT_NOW };
        this.clock.start = this.clock.now;
        this._timers = new Map();
        this._timerSeq = 0;
        this._rafs = new Map();
        this._rafSeq = 0;
        this._store = new Map();
        const st = opts.storage || {};
        Object.keys(st).forEach((k) => this._store.set(k, typeof st[k] == 'string' ? st[k] : JSON.stringify(st[k])));
        this._session = new Map();
        this._build();
    }

    // ------------------------------------------------------------ recording
    get unsupported() { return Array.from(this._unsupported); }
    _error(where, e) {
        const msg = e && e.stack ? e.stack : String(e);
        this.errors.push(where + ': ' + msg);
        if (this.opts.echo) process.stderr.write('[page error] ' + where + ': ' + msg + '\n');
    }
    _navigate(v) {
        const loc = this.window.location;
        const u = new URL(String(v), loc.href);
        // same document, other #hash: no navigation, a hashchange
        if (u.origin == loc.origin && u.pathname == loc._url.pathname && u.search == loc._url.search && u.hash != loc._url.hash) {
            loc._url = u;
            this._later(() => this.window.dispatchEvent(new dom.Event('hashchange')));
            return;
        }
        if (u.href == loc.href && u.hash) return;
        // a real browser would leave the page: the test sees where it went, the page stays
        this.navigations.push(u.href);
    }
    _later(fn) {
        this._pending++;
        setImmediate(() => {
            this._pending--;
            try { fn(); } catch (e) { this._error('async callback', e); }
        });
    }

    // ---------------------------------------------------------------- build
    _build() {
        const page = this;
        const opts = this.opts;
        const touch = !!opts.touch;
        const env = this.env = {
            error: (where, e) => page._error(where, e),
            unsupported: (what) => { page._unsupported.add(what); },
            baseUrl: () => page.window.location.href,
            later: (fn) => page._later(fn),
            follow: (a) => {
                const href = a.getAttribute('href');
                if (href == null) return;
                if (a.getAttribute('target') == '_blank') { page.opened.push(a.href); return; }
                page._navigate(a.href);
            },
            window: null,
            windowTarget: new dom.EventTarget(),
            ImageData: null
        };
        const g = {};
        this.window = g;
        env.window = g;
        const doc = this.document = new dom.Document(env);
        const loc = new Location_(this, this.url.href);
        const clock = this.clock;

        const media = (q) => {
            q = String(q).trim();
            const one = (part) => {
                part = part.trim();
                if (part == 'all' || part == 'screen') return true;
                const m = /^\(\s*([a-z-]+)\s*(?::\s*([^)]+?))?\s*\)$/.exec(part);
                if (!m) { env.unsupported('matchMedia ' + part); return false; }
                const f = m[1], v = (m[2] || '').trim();
                switch (f) {
                    case 'hover': case 'any-hover': return v == (touch ? 'none' : 'hover');
                    case 'pointer': case 'any-pointer': return v == (touch ? 'coarse' : 'fine');
                    case 'prefers-reduced-motion': return v == (opts.reducedMotion ? 'reduce' : 'no-preference');
                    case 'prefers-color-scheme': return v == (opts.dark ? 'dark' : 'light');
                    case 'prefers-contrast': return v == 'no-preference';
                    case 'orientation': return v == (g.innerWidth >= g.innerHeight ? 'landscape' : 'portrait');
                    case 'max-width': return g.innerWidth <= parseFloat(v);
                    case 'min-width': return g.innerWidth >= parseFloat(v);
                    case 'max-height': return g.innerHeight <= parseFloat(v);
                    case 'min-height': return g.innerHeight >= parseFloat(v);
                    case 'display-mode': return v == 'browser';
                    case 'min-resolution': case 'max-resolution': return false;
                }
                env.unsupported('matchMedia (' + f + ')');
                return false;
            };
            const matches = q.split(',').some((alt) => alt.split(/\s+and\s+/).every(one));
            return {
                matches, media: q, onchange: null,
                addEventListener() { }, removeEventListener() { }, addListener() { }, removeListener() { }
            };
        };

        // ------------------------------------------------- window globals
        Object.assign(g, {
            document: doc,
            location: loc,
            history: {
                length: 1, state: null, scrollRestoration: 'auto',
                pushState(state, title, u) { page._replaceUrl(u); this.state = state; },
                replaceState(state, title, u) { page._replaceUrl(u); this.state = state; },
                back() { page.navigations.push('back'); }, forward() { }, go() { }
            },
            navigator: {
                userAgent: touch ? 'Mozilla/5.0 (Linux; Android 14) HatDashTestHarness' : 'Mozilla/5.0 (HatDashTestHarness) Node',
                platform: 'HatDashTestHarness', language: 'en-GB', languages: ['en-GB', 'en'], onLine: true,
                cookieEnabled: true, maxTouchPoints: touch ? 5 : 0, hardwareConcurrency: 4, doNotTrack: null,
                webdriver: false, vendor: '',
                clipboard: { writeText: (t) => { page.clipboard.push(String(t)); return Promise.resolve(); },
                    readText: () => Promise.resolve(page.clipboard[page.clipboard.length - 1] || '') },
                vibrate: () => true
            },
            screen: { width: touch ? 390 : 1920, height: touch ? 844 : 1080, availWidth: touch ? 390 : 1920,
                availHeight: touch ? 844 : 1040, colorDepth: 24, pixelDepth: 24,
                orientation: { type: touch ? 'portrait-primary' : 'landscape-primary', angle: 0, addEventListener() { }, removeEventListener() { } } },
            devicePixelRatio: 1,
            innerWidth: touch ? 390 : 1280, innerHeight: touch ? 844 : 800,
            outerWidth: touch ? 390 : 1280, outerHeight: touch ? 844 : 800,
            scrollX: 0, scrollY: 0, pageXOffset: 0, pageYOffset: 0,
            isSecureContext: true, origin: this.url.origin, name: '', closed: false,
            localStorage: new Storage_(this._store, opts.storage === 'blocked' || opts.blockStorage),
            sessionStorage: new Storage_(this._session, !!opts.blockStorage),
            matchMedia: media,
            getComputedStyle: (el) => {
                const s = dom.makeStyle();
                Object.assign(s, { paddingLeft: '0px', paddingRight: '0px', paddingTop: '0px', paddingBottom: '0px',
                    marginLeft: '0px', marginTop: '0px', borderLeftWidth: '0px', borderTopWidth: '0px',
                    display: el && el._shown && !el._shown() ? 'none' : 'block', visibility: 'visible', position: 'static',
                    width: (el && el.offsetWidth || 0) + 'px', height: (el && el.offsetHeight || 0) + 'px',
                    fontSize: '16px', lineHeight: 'normal', color: 'rgb(0, 0, 0)', backgroundColor: 'rgba(0, 0, 0, 0)' });
                if (el && el.style) Object.keys(el.style).forEach((k) => { s[k] = el.style[k]; });
                return s;
            },
            requestAnimationFrame: (fn) => { const id = ++page._rafSeq; page._rafs.set(id, fn); return id; },
            cancelAnimationFrame: (id) => { page._rafs.delete(id); },
            setTimeout: (fn, ms, ...args) => page._addTimer(fn, ms, args, false),
            setInterval: (fn, ms, ...args) => page._addTimer(fn, ms, args, true),
            clearTimeout: (id) => { page._timers.delete(id); },
            clearInterval: (id) => { page._timers.delete(id); },
            requestIdleCallback: (fn) => page._addTimer(() => fn({ didTimeout: false, timeRemaining: () => 50 }), 1, [], false),
            cancelIdleCallback: (id) => { page._timers.delete(id); },
            queueMicrotask: (fn) => queueMicrotask(() => { try { fn(); } catch (e) { page._error('microtask', e); } }),
            fetch: (input, init) => page._fetch(input, init),
            alert: (t) => { page.prompts.push(['alert', String(t)]); },
            confirm: (t) => { page.prompts.push(['confirm', String(t)]); return false; },
            prompt: (t, d) => { page.prompts.push(['prompt', String(t), d]); return null; },
            open: (u) => { page.opened.push(String(u)); return null; },
            close() { }, focus() { }, blur() { }, print() { }, stop() { },
            scrollTo() { }, scroll() { }, scrollBy() { },
            postMessage() { },
            getSelection: () => ({ removeAllRanges() { }, addRange() { }, toString() { return ''; }, rangeCount: 0 }),
            addEventListener: (t, f, o) => env.windowTarget.addEventListener(t, f, o),
            removeEventListener: (t, f, o) => env.windowTarget.removeEventListener(t, f, o),
            dispatchEvent: (ev) => dom.dispatch(env, env.windowTarget, ev),
            URL: class URL_ extends URL {
                static createObjectURL() { return 'blob:' + ORIGIN + '/harness-' + (++page._timerSeq); }
                static revokeObjectURL() { }
            },
            URLSearchParams, TextEncoder, TextDecoder, Blob, AbortController, AbortSignal,
            atob: (s) => Buffer.from(String(s), 'base64').toString('latin1'),
            btoa: (s) => Buffer.from(String(s), 'latin1').toString('base64'),
            crypto: { getRandomValues: (a) => { for (let i = 0; i < a.length; i++) a[i] = Math.floor(rnd() * 256); return a; },
                randomUUID: () => '00000000-0000-4000-8000-' + String(++page._timerSeq).padStart(12, '0') },
            structuredClone: (v) => JSON.parse(JSON.stringify(v)),
            Event: dom.Event, UIEvent: dom.UIEvent, KeyboardEvent: dom.KeyboardEvent, MouseEvent: dom.MouseEvent,
            PointerEvent: dom.PointerEvent, TouchEvent: dom.TouchEvent, FocusEvent: dom.FocusEvent,
            CustomEvent: dom.CustomEvent, StorageEvent: dom.StorageEvent, EventTarget: dom.EventTarget,
            Node: dom.Node, Element: dom.Element, HTMLElement: dom.Element, SVGElement: dom.Element, Text: dom.Text,
            Comment: dom.Comment, DocumentFragment: dom.DocumentFragment, Document: dom.Document,
            MutationObserver: class { observe() { } disconnect() { } takeRecords() { return []; } },
            ResizeObserver: class { observe() { } unobserve() { } disconnect() { } },
            IntersectionObserver: class { observe() { } unobserve() { } disconnect() { } takeRecords() { return []; } },
            CSSStyleSheet: class { constructor() { this.cssRules = []; } replaceSync(t) { this.text = t; } replace(t) { this.text = t; return Promise.resolve(this); } insertRule() { return 0; } },
            DOMException: class DOMException extends Error { constructor(m, n) { super(m); this.name = n || 'Error'; } },
            HATDASH_TEST_HARNESS: true
        });
        // element kinds that pages test with instanceof
        const kind = (tag) => ({ [Symbol.hasInstance]: (x) => !!x && x.nodeType === 1 && x.localName === tag });
        Object.assign(g, {
            HTMLCanvasElement: kind('canvas'), HTMLImageElement: kind('img'), HTMLInputElement: kind('input'),
            HTMLDialogElement: kind('dialog'), HTMLAnchorElement: kind('a'), HTMLButtonElement: kind('button'),
            HTMLTemplateElement: kind('template'), HTMLScriptElement: kind('script')
        });
        g.window = g.self = g.top = g.parent = g.frames = g;
        g.Image = function Image(w, h) {
            const img = doc.createElement('img');
            if (w != null) img.width = w;
            if (h != null) img.height = h;
            return img;
        };
        g.console = {
            log: (...a) => page.logs.push(a.map(String).join(' ')),
            info: (...a) => page.logs.push(a.map(String).join(' ')),
            debug: (...a) => page.logs.push(a.map(String).join(' ')),
            warn: (...a) => page.warnings.push(a.map(String).join(' ')),
            error: (...a) => page._error('console.error', a.map((x) => (x && x.stack) || String(x)).join(' ')),
            trace() { }, group() { }, groupEnd() { }, table() { }, time() { }, timeEnd() { }, assert() { }, dir() { }, count() { }
        };
        const rnd = mulberry32(opts.random != null ? opts.random : 1);

        vm.createContext(g, { name: 'hatdash page ' + this.url.pathname });
        this.realm = vm.runInContext('({ JSON: JSON, Uint8ClampedArray: Uint8ClampedArray, Array: Array })', g);
        const realm = this.realm;
        g.ImageData = env.ImageData = class ImageData {
            constructor(a, b, c) {
                if (typeof a == 'object') { this.data = a; this.width = b; this.height = c || (a.length / 4 / b); }
                else { this.width = a; this.height = b; this.data = new realm.Uint8ClampedArray(a * b * 4); }
            }
        };
        // the page's clock: Date, Date.now and performance.now follow page.clock; Math.random is seeded
        g.__hdClock = clock;
        g.__hdRandom = rnd;
        vm.runInContext(`(function (clock, rnd) {
            var RealDate = Date;
            function FakeDate() {
                if (!new.target) return new RealDate(clock.now).toString();
                var args = arguments.length ? Array.prototype.slice.call(arguments) : [clock.now];
                return Reflect.construct(RealDate, args, new.target);
            }
            FakeDate.prototype = RealDate.prototype;
            FakeDate.now = function () { return clock.now; };
            FakeDate.UTC = RealDate.UTC;
            FakeDate.parse = RealDate.parse;
            globalThis.Date = FakeDate;
            globalThis.performance = { now: function () { return clock.now - clock.start + 1000; },
                timeOrigin: clock.start - 1000, mark: function () { }, measure: function () { },
                getEntriesByName: function () { return []; } };
            Math.random = rnd;
        })(__hdClock, __hdRandom); delete globalThis.__hdClock; delete globalThis.__hdRandom;`, g);

        // scripts and images the page creates: <script src> runs its file, <img src> "loads"
        doc._inserted = (n) => {
            const each = (x) => {
                if (x.nodeType !== 1) return;
                if (x.localName == 'script' && !x._parserInserted && !x._started && x.getAttribute('src')) this._loadScript(x);
                x.childNodes.forEach(each);
            };
            each(n);
        };
        doc._srcChanged = (el, attr) => {
            if (el.localName == 'img' && attr == 'src') this._loadImage(el);
            if (el.localName == 'script' && attr == 'src' && el.isConnected && !el._parserInserted && !el._started) this._loadScript(el);
        };
    }

    _replaceUrl(u) {
        if (u == null) return;
        const loc = this.window.location;
        const next = new URL(String(u), loc.href);
        if (next.origin != loc.origin) throw new Error('SecurityError: history.replaceState to another origin');
        loc._url = next;
    }

    _addTimer(fn, ms, args, repeat) {
        if (typeof fn != 'function') { this._unsupported.add('setTimeout with a string'); return 0; }
        const id = ++this._timerSeq;
        const delay = Math.max(0, Number(ms) || 0);
        this._timers.set(id, { id, due: this.clock.now + delay, fn, args, every: repeat ? Math.max(1, delay) : 0 });
        return id;
    }

    _fetch(input, init) {
        const href = typeof input == 'string' ? input : input && input.url ? input.url : String(input);
        const u = new URL(href, this.window.location.href);
        const realm = this.realm;
        const respond = (status, text) => ({
            ok: status >= 200 && status < 300, status, statusText: status == 200 ? 'OK' : 'Not Found', url: u.href,
            redirected: false, type: 'basic',
            headers: { get: () => null, has: () => false },
            text: () => Promise.resolve(text),
            json: () => new Promise((res, rej) => { try { res(realm.JSON.parse(text)); } catch (e) { rej(e); } }),
            clone() { return respond(status, text); }
        });
        if (this.opts.fetch) {
            const r = this.opts.fetch(u.href, init);
            if (r) {
                return new Promise((res, rej) => {
                    this._later(() => (r.error ? rej(new TypeError('Failed to fetch')) :
                        res(respond(r.status || 200, typeof r.body == 'string' ? r.body : JSON.stringify(r.body)))));
                });
            }
        }
        if (u.origin != this.window.location.origin) {
            this._unsupported.add('fetch to another origin: ' + u.origin);
            return new Promise((res, rej) => this._later(() => rej(new TypeError('Failed to fetch'))));
        }
        const file = repoFile(u.pathname);
        return new Promise((res) => {
            this._later(() => res(file ? respond(200, fs.readFileSync(file, 'utf8')) : respond(404, 'Not Found')));
        });
    }

    _run(file, label) {
        try {
            compiled(file).runInContext(this.window);
            return true;
        } catch (e) {
            this._error('running ' + label, e);
            return false;
        }
    }

    _loadScript(el) {
        el._started = true;
        const src = el.src;
        let u;
        try { u = new URL(src); } catch (e) { u = null; }
        const file = u && u.origin == this.window.location.origin ? repoFile(u.pathname) : null;
        this._later(() => {
            if (!file) {
                dom.dispatch(this.env, el, new dom.Event('error'));
                return;
            }
            this._run(file, path.relative(ROOT, file));
            dom.dispatch(this.env, el, new dom.Event('load'));
        });
    }

    _loadImage(el) {
        const src = el.getAttribute('src') || '';
        let size = null, ok = true;
        if (/^(data|blob):/.test(src)) size = { w: 1, h: 1 };
        else {
            let u;
            try { u = new URL(src, this.window.location.href); } catch (e) { u = null; }
            const file = u && u.origin == this.window.location.origin ? repoFile(u.pathname) : null;
            if (file) size = pngSize(file) || { w: 1, h: 1 };
            else if (u && u.origin != this.window.location.origin) size = { w: 1, h: 1 }; // somebody's profile picture
            else ok = false;
        }
        el.complete = false;
        this._later(() => {
            el.complete = true;
            if (ok) { el.naturalWidth = size.w; el.naturalHeight = size.h; }
            dom.dispatch(this.env, el, new dom.Event(ok ? 'load' : 'error'));
        });
    }

    async _load(html) {
        const doc = this.document;
        dom.parseHTML(html, doc, doc);
        // images in the markup are there from the start (the sprite sheet)
        doc.querySelectorAll('img').forEach((img) => {
            const u = new URL(img.getAttribute('src') || '', this.window.location.href);
            const file = repoFile(u.pathname);
            const size = file && pngSize(file);
            img.complete = true;
            if (size) { img.naturalWidth = size.w; img.naturalHeight = size.h; }
        });
        // the page's scripts, in document order (they are at the end of <body>)
        for (const s of doc.querySelectorAll('script')) {
            if (!s.getAttribute('src')) {
                const code = s.textContent;
                if (code.trim()) {
                    try { vm.runInContext(code, this.window, { filename: 'inline script' }); } catch (e) { this._error('inline script', e); }
                }
                continue;
            }
            s._started = true;
            const u = new URL(s.getAttribute('src'), this.window.location.href);
            const file = repoFile(u.pathname);
            if (!file) { this._error('loading', 'no such script: ' + u.pathname); continue; }
            this._run(file, path.relative(ROOT, file));
            // opts.afterScript: { 'play/js/config.js': 'HatDash.config.api = ...' } runs right after that file
            const after = this.opts.afterScript && this.opts.afterScript[path.relative(ROOT, file).split(path.sep).join('/')];
            if (after) {
                try { vm.runInContext(after, this.window, { filename: 'afterScript' }); } catch (e) { this._error('afterScript', e); }
            }
        }
        doc.readyState = 'interactive';
        dom.dispatch(this.env, doc, new dom.Event('DOMContentLoaded', { bubbles: true }));
        await this.settle();
        doc.readyState = 'complete';
        this.window.dispatchEvent(new dom.Event('load'));
        await this.settle();
        await this.advance(0);
    }

    // =========================================================== public API

    /** Let the page's pending work finish: fetches, script and image loads, promise chains. No time passes. */
    async settle() {
        for (let i = 0; i < 1000; i++) {
            await new Promise((r) => setImmediate(r));
            if (!this._pending) {
                await new Promise((r) => setImmediate(r));
                if (!this._pending) return;
            }
        }
        throw new Error('page.settle: the page kept loading things for 1000 turns');
    }

    /** Move the page's clock forward by ms, running every timer that falls due, in order. */
    async advance(ms) {
        const end = this.clock.now + Math.max(0, Number(ms) || 0);
        for (let guard = 0; guard < 100000; guard++) {
            await this.settle();
            let next = null;
            for (const t of this._timers.values()) {
                if (t.due <= end && (!next || t.due < next.due || (t.due == next.due && t.id < next.id))) next = t;
            }
            if (!next) break;
            if (next.due > this.clock.now) this.clock.now = next.due;
            if (next.every) next.due += next.every; else this._timers.delete(next.id);
            try { next.fn.apply(this.window, next.args); } catch (e) { this._error('timer', e); }
        }
        this.clock.now = end;
        await this.settle();
    }

    /** Run n animation frames, ms apart (the game itself is stepped with step(), not frames). */
    frame(n, ms) {
        n = n == null ? 1 : n;
        ms = ms == null ? 1000 / 60 : ms;
        for (let i = 0; i < n; i++) {
            this.clock.now += ms;
            const due = Array.from(this._rafs.values());
            this._rafs.clear();
            const t = this.clock.now - this.clock.start + 1000;
            due.forEach((fn) => { try { fn(t); } catch (e) { this._error('animation frame', e); } });
        }
    }

    /** Evaluate an expression in the page and copy the result out as JSON (safe to deepStrictEqual). */
    eval(expr) {
        const s = vm.runInContext('JSON.stringify((function () { return (' + expr + '); })())', this.window);
        return s === undefined ? undefined : JSON.parse(s);
    }
    /** Evaluate code in the page and return the raw value (objects stay in the page's realm). */
    run(code) { return vm.runInContext(code, this.window); }

    /** localStorage 'hatdash.<key>', parsed (undefined when not there). */
    stored(key) {
        const v = this._store.get('hatdash.' + key);
        return v == null ? undefined : JSON.parse(v);
    }
    /** a copy of everything in localStorage */
    get storage() { return Object.fromEntries(this._store); }

    $(sel) { return this.document.querySelector(sel); }
    $$(sel) { return this.document.querySelectorAll(sel); }
    text(sel) { const e = this.$(sel); return e ? e.textContent.replace(/\s+/g, ' ').trim() : null; }
    /** the toasts on screen right now */
    toasts() { return this.$$('#toasts .toast').map((t) => t.textContent); }

    // ------------------------------------------------------------- keyboard

    /** keydown (and keyup, unless opts.up === false) of one key, by KeyboardEvent.code. Returns the keydown event. */
    key(code, opts) {
        opts = opts || {};
        code = TOKENS[code] || code;
        const info = keyInfo(code, opts.shift);
        const target = opts.target || this.document.activeElement || this.document.body;
        const init = {
            bubbles: true, cancelable: true, key: info.key, code, keyCode: info.keyCode, which: info.keyCode,
            shiftKey: !!opts.shift, ctrlKey: !!opts.ctrl, altKey: !!opts.alt, metaKey: !!opts.meta, repeat: !!opts.repeat
        };
        const down = new dom.KeyboardEvent('keydown', init);
        dom.dispatch(this.env, target, down);
        if (opts.up !== false) dom.dispatch(this.env, target, new dom.KeyboardEvent('keyup', init));
        return down;
    }
    /**
     * Type letters (a string) or tokens (an array: 'up', 'down', 'left', 'right', 'B', ...),
     * gap ms apart on the page's clock (timers that fall due in between run).
     */
    async type(what, opts) {
        opts = opts || {};
        const gap = opts.gap == null ? 80 : opts.gap;
        const list = Array.isArray(what) ? what : String(what).split('');
        for (let i = 0; i < list.length; i++) {
            const t = list[i];
            const code = TOKENS[t] || (/^[a-zA-Z]$/.test(t) ? 'Key' + t.toUpperCase() : /^\d$/.test(t) ? 'Digit' + t : t);
            this.key(code, { target: opts.target });
            if (gap && i < list.length - 1) await this.advance(gap);
        }
        await this.settle();
    }

    // ------------------------------------------------------------- the game

    get runner() { return this.window.Runner && this.window.Runner.instance_ || null; }

    /**
     * Start a fresh run, as the engine's restart() does (seed: the course;
     * default: whatever the page's mode gives). The intro is skipped.
     */
    startRun(opts) {
        opts = opts || {};
        const R = this.window.Runner;
        const r = this.runner;
        if (!r) throw new Error('page.startRun: the page has no Runner (did it boot? page.errors: ' + this.errors.slice(0, 3).join(' | ') + ')');
        if (opts.touch != null) R.touchMode = !!opts.touch;
        const sp = R.seedProvider;
        if (opts.seed != null) R.seedProvider = () => opts.seed >>> 0;
        try {
            r.activated = true;
            r.playingIntro = false;
            if (r.tRex) r.tRex.playingIntro = false;
            this._idle(r);
            r.restart();
        } finally {
            if (opts.seed != null) R.seedProvider = sp;
        }
        this._idle(r); // the harness steps the ticks itself, no animation frames
        return r;
    }
    _idle(r) {
        if (r.raqId) this.window.cancelAnimationFrame(r.raqId);
        r.raqId = 0;
        r.updatePending = false;
    }

    /** Run up to n ticks of the current run (stops at a crash). Returns the runner. */
    step(n) {
        const r = this.runner;
        const T = this.window.Runner.TICK_MS;
        for (let i = 0; i < (n == null ? 1 : n) && !r.crashed; i++) r.step(T);
        return r;
    }

    /** Step until the unicorn crashes (nobody pressing anything), then let the after-game timers run. */
    async runUntilCrash(maxTicks) {
        this.step(maxTicks || 60 * 60 * 5);
        if (!this.runner.crashed) throw new Error('page.runUntilCrash: still running after ' + (maxTicks || 18000) + ' ticks');
        await this.advance(0);
        return this.lastRun();
    }

    /** End the run now (the runner's own gameOver()), then let the after-game timers run. */
    async crash() {
        const r = this.runner;
        if (!r.crashed) r.gameOver();
        this._idle(r);
        await this.advance(0);
        return this.lastRun();
    }

    /**
     * Play a replay code on the page: a run on its seed (and touch flag), its
     * inputs fed to runner.input() on their ticks, as tools/verify.js does.
     * The page's mods are whatever it booted with.
     */
    async playReplay(code, opts) {
        opts = opts || {};
        const rep = this.window.HatDashSim.decode(code);
        const r = this.startRun({ seed: rep.seed, touch: rep.touchMode });
        const T = this.window.Runner.TICK_MS;
        const inputs = rep.inputs;
        let i = 0;
        while (!r.crashed && r.tick <= rep.ticks) {
            while (i < inputs.length && inputs[i] === r.tick) {
                r.input(inputs[i + 1]);
                i += 2;
            }
            r.step(T);
        }
        if (!r.crashed && opts.end !== false) r.gameOver();
        this._idle(r);
        await this.advance(0);
        return this.lastRun();
    }

    /**
     * The built-in bot (mods/autopilot.js, its brain) plays the first `ticks`
     * ticks, then nobody presses anything until the unicorn crashes. The run
     * is the player's (it is fed from outside, like a keyboard), unless the
     * page itself has the autopilot mod on, in which case the page's bot plays.
     * opts: { seed, touch, ticks (default 600), keep (carry on the current run) }
     */
    async botRun(opts) {
        opts = opts || {};
        const g = this.window;
        if (!g.HatDash.mods.autopilot) this._run(path.join(ROOT, 'mods', 'autopilot.js'), 'mods/autopilot.js');
        const brain = g.HatDash.mods.autopilot.brain;
        const pageBot = g.HatDash.enabledMods.indexOf('autopilot') >= 0;
        // keep: carry on the run that is going on (a test did something mid-run)
        const r = opts.keep ? this.runner : this.startRun({ seed: opts.seed, touch: opts.touch });
        const T = g.Runner.TICK_MS;
        const until = opts.ticks == null ? 600 : opts.ticks;
        while (!r.crashed && r.tick < until) {
            if (!pageBot) {
                const a = brain.decide(brain.snapshot(r, g.Runner.internals, T));
                if (a) r.input(a);
            }
            r.step(T);
        }
        if (r.tRex && r.tRex.ducking && !r.crashed) r.input('d');
        for (let n = 0; !r.crashed && n < 60 * 60; n++) r.step(T);
        if (!r.crashed) r.gameOver();
        this._idle(r);
        await this.advance(0);
        return this.lastRun();
    }

    /** The last run: { score, ticks, seed, touchMode, jumps, code } (code: HatDash.lastCode). */
    lastRun() {
        return this.eval('(function (r) { var x = r && r.lastResult; return x ? { score: x.score, ticks: x.ticks, seed: x.seed, ' +
            'touchMode: x.touchMode, jumps: x.jumps, startedAt: x.startedAt, code: HatDash.lastCode || null } : null; })(Runner.instance_)');
    }
}

/**
 * Boot a page of the site. url: a path such as '/play/?daily' or '/wardrobe/'
 * (or a full http://localhost:8777/... URL). Resolves once the page has
 * loaded its scripts, its mods and everything they fetch.
 */
async function bootPage(url, opts) {
    opts = opts || {};
    const u = new URL(url, (opts.origin || ORIGIN) + '/');
    const file = repoFile(u.pathname);
    if (!file || !/\.html$/.test(file)) throw new Error('bootPage: no page at ' + u.pathname);
    const page = new Page(u, opts);
    await page._load(fs.readFileSync(file, 'utf8'));
    return page;
}

/** mods/index.json, read now (other pull requests add mods: tests read the list instead of hard-coding it) */
function modIndex() {
    return JSON.parse(fs.readFileSync(path.join(ROOT, 'mods', 'index.json'), 'utf8'));
}

module.exports = { bootPage, modIndex, ROOT, ORIGIN, DEFAULT_NOW, repoFile };
