/*
 * Hat Dash - the page that is not there (404.html).
 *
 * Years ago the Winter Bash site kept a few paths that were not linked from
 * anywhere. This page does the same. What it has to say is in
 * site/trail-data.js, and every entry there is locked with the path that
 * opens it (PBKDF2, then AES-GCM): the address somebody types is the key, and
 * nothing in this repository says what the addresses are. Reading this file
 * will not get you far. Typing will.
 *
 * (Yes, short words can be guessed by a script. If you get in that way, the
 * offer in CHEATING.md stands: say how.)
 *
 * Nothing here touches the game: it reads no run, changes no score and never
 * talks to the leaderboard.
 *
 *   HatTrail.norm(path)            '/Some Path/' -> 'some-path' (or '' when it cannot be a key)
 *   HatTrail.open(word, data)      -> the entry for that word, or null
 *   HatTrail.seal(word, entry, d)  -> [id, blob]   (Node only: tests and the generator)
 *   HatTrail.code(secret, name)    -> 'XXXX-XXXX', the guest book code for a name
 */
(function (root) {
    'use strict';

    var subtle = root.crypto && root.crypto.subtle;
    var enc = new TextEncoder(), dec = new TextDecoder();

    function norm(p) {
        var s = String(p == null ? '' : p);
        try { s = decodeURIComponent(s); } catch (e) { }
        s = s.replace(/index\.html$/i, '').replace(/^[\s\/]+|[\s\/]+$/g, '').toLowerCase();
        s = s.replace(/[\s_]+/g, '-').replace(/-+/g, '-');
        return /^[a-z0-9][a-z0-9.-]{0,79}$/.test(s) ? s : '';
    }

    function hex(buf) {
        return Array.prototype.map.call(new Uint8Array(buf), function (b) { return (b < 16 ? '0' : '') + b.toString(16); }).join('');
    }
    function b64(buf) {
        var s = '', a = new Uint8Array(buf);
        for (var i = 0; i < a.length; i++) s += String.fromCharCode(a[i]);
        return btoa(s);
    }
    function unb64(s) {
        var bin = atob(s), a = new Uint8Array(bin.length);
        for (var i = 0; i < bin.length; i++) a[i] = bin.charCodeAt(i);
        return a;
    }

    /** word -> { id: 32 hex characters (which entry), key: the AES key that opens it } */
    function derive(word, data) {
        return subtle.importKey('raw', enc.encode(word), 'PBKDF2', false, ['deriveBits']).then(function (k) {
            return subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode(data.salt), iterations: data.iter }, k, 384);
        }).then(function (bits) {
            var b = new Uint8Array(bits);
            return subtle.importKey('raw', b.slice(16), 'AES-GCM', false, ['encrypt', 'decrypt']).then(function (key) {
                return { id: hex(b.slice(0, 16)), key: key };
            });
        });
    }

    function open(word, data) {
        word = norm(word);
        if (!word || !subtle || !data || !data.entries) return Promise.resolve(null);
        return derive(word, data).then(function (d) {
            var blob = data.entries[d.id];
            if (!blob) return null;
            var raw = unb64(blob);
            return subtle.decrypt({ name: 'AES-GCM', iv: raw.slice(0, 12) }, d.key, raw.slice(12)).then(function (plain) {
                return JSON.parse(dec.decode(plain));
            });
        }).catch(function () { return null; });
    }

    function seal(word, entry, data) {
        return derive(norm(word), data).then(function (d) {
            var iv = root.crypto.getRandomValues(new Uint8Array(12));
            return subtle.encrypt({ name: 'AES-GCM', iv: iv }, d.key, enc.encode(JSON.stringify(entry))).then(function (ct) {
                var out = new Uint8Array(12 + ct.byteLength);
                out.set(iv); out.set(new Uint8Array(ct), 12);
                return [d.id, b64(out)];
            });
        });
    }

    function cleanName(name) {
        var s = String(name == null ? '' : name);
        try { s = s.normalize('NFKC'); } catch (e) { }
        return s.replace(/\s+/g, ' ').trim().slice(0, 40);
    }

    /** the guest book code: only somebody who reached the end can make one for a name */
    function code(secret, name) {
        var A = 'ABCDEFGHJKMNPQRSTVWXYZ23456789'; // no I, L, O, U, 0, 1
        return subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']).then(function (k) {
            return subtle.sign('HMAC', k, enc.encode(cleanName(name).toLowerCase()));
        }).then(function (sig) {
            var b = new Uint8Array(sig), s = '';
            for (var i = 0; i < 8; i++) s += A[b[i] % A.length] + (i == 3 ? '-' : '');
            return s;
        });
    }

    var api = { norm: norm, open: open, code: code, cleanName: cleanName };
    if (typeof module == 'object' && module.exports) { api.seal = seal; module.exports = api; }
    root.HatTrail = api;

    // ------------------------------------------------------------------ the page
    var doc = root.document;
    if (!doc || !doc.getElementById) return;

    var STORE = 'hatdash.trail', HATS = 'hatdash.hats';
    function load(key) {
        try { var v = JSON.parse(root.localStorage.getItem(key)); return v && typeof v == 'object' && !Array.isArray(v) ? v : {}; } catch (e) { return {}; }
    }
    function save(key, v) { try { root.localStorage.setItem(key, JSON.stringify(v)); } catch (e) { } }

    function el(tag, text, cls) {
        var e = doc.createElement(tag);
        if (text != null) e.textContent = text;
        if (cls) e.className = cls;
        return e;
    }
    /** links go to this site or to the public record, nowhere else */
    function safeHref(h) {
        return typeof h == 'string' && /^(\/[a-z0-9\/?=._-]*|https:\/\/(meta\.stackexchange\.com|stackoverflow\.com|stackoverflow\.blog|github\.com\/yellis\/hat-dash)\/[^\s"<>]*)$/i.test(h) ? h : null;
    }
    function link(l) {
        var href = safeHref(l && l.href);
        if (!href) return null;
        var a = el('a', l.text || href);
        a.href = href;
        if (href.charAt(0) != '/') { a.rel = 'noopener'; a.target = '_blank'; }
        return a;
    }

    function go(value) {
        var w = norm(value);
        if (w) root.location.assign('/' + w);
        return !!w;
    }
    function wireBox() {
        var box = doc.getElementById('trail-go'), btn = doc.getElementById('trail-go-btn');
        if (!box || !btn) return;
        var act = function () { if (!go(box.value)) box.focus(); };
        btn.addEventListener('click', act);
        box.addEventListener('keydown', function (e) { if (e.key == 'Enter') { e.preventDefault(); act(); } });
    }

    function poem(lines) {
        var p = el('p', null, 'trail-poem');
        (lines || []).forEach(function (l) { p.appendChild(el('span', l)); });
        return p;
    }

    function prints(entry) {
        var st = load(STORE);
        st.prints = st.prints && typeof st.prints == 'object' ? st.prints : {};
        if (entry.print && entry.print.n) { st.prints[entry.print.n] = String(entry.print.word); save(STORE, st); }
        var ns = Object.keys(st.prints).map(Number).filter(function (n) { return n > 0; }).sort(function (a, b) { return a - b; });
        if (!ns.length) return null;
        var box = el('div', null, 'trail-prints');
        if (entry.print) box.appendChild(el('p', 'Hoofprint ' + entry.print.n + ' of ' + entry.print.of + ': ' + entry.print.word, 'trail-print'));
        box.appendChild(el('p', 'Hoofprints this browser has seen: ' + ns.map(function (n) { return n + ' ' + st.prints[n]; }).join(' · '), 'muted'));
        return box;
    }

    function guestBook(entry, into) {
        var sec = el('section', null, 'panel trail-book');
        sec.appendChild(el('h2', 'Sign the guest book'));
        sec.appendChild(el('p', 'In 2020 the people who got this far were listed by hand. Same here. Type the name you want on the list; you get a code that only somebody standing on this page can make.'));
        var row = el('p', null, 'trail-row');
        var name = el('input'); name.type = 'text'; name.maxLength = 40; name.id = 'trail-name';
        name.setAttribute('aria-label', 'The name to put in the guest book'); name.placeholder = 'Your name';
        var btn = el('button', 'Make my code'); btn.type = 'button';
        row.appendChild(name); row.appendChild(btn);
        sec.appendChild(row);
        var out = el('div'); out.id = 'trail-code'; out.setAttribute('aria-live', 'polite');
        sec.appendChild(out);
        var make = function () {
            var n = cleanName(name.value);
            if (!n) { name.focus(); return; }
            code(entry.secret, n).then(function (c) {
                out.textContent = '';
                out.appendChild(el('p', c, 'trail-code'));
                var p = el('p', 'Send the name and the code to Yaakov: ');
                var a = el('a', 'open an issue on GitHub');
                a.href = 'https://github.com/yellis/hat-dash/issues/new?title=' + encodeURIComponent('Guest book') +
                    '&body=' + encodeURIComponent('Name: ' + n + '\nCode: ' + c + '\n');
                a.rel = 'noopener'; a.target = '_blank';
                p.appendChild(a);
                p.appendChild(doc.createTextNode(' (it is public, so pick the name with that in mind). Please do not post how you got here.'));
                out.appendChild(p);
            });
        };
        btn.addEventListener('click', make);
        name.addEventListener('keydown', function (e) { if (e.key == 'Enter') { e.preventDefault(); make(); } });

        var list = el('div'); list.id = 'trail-finders';
        sec.appendChild(list);
        into.appendChild(sec);
        try {
            root.fetch('/site/trail-guests.json').then(function (r) { return r.ok ? r.json() : []; }).then(function (g) {
                if (!Array.isArray(g) || !g.length) { list.appendChild(el('p', 'Nobody has signed yet. You could be the first.', 'muted')); return; }
                list.appendChild(el('h3', 'Signed so far'));
                var ol = el('ol');
                g.slice(0, 500).forEach(function (x) { if (x && typeof x.name == 'string') ol.appendChild(el('li', cleanName(x.name) + (typeof x.date == 'string' ? ' (' + x.date.slice(0, 10) + ')' : ''))); });
                list.appendChild(ol);
            }).catch(function () { });
        } catch (e) { }
    }

    function show(entry, word) {
        var main = doc.getElementById('trail');
        if (!main || !entry || typeof entry != 'object') return;
        main.textContent = '';
        main.className = 'trail-found trail-' + (entry.t == 'end' ? 'end' : entry.t == 'decoy' ? 'decoy' : 'stop');
        doc.title = (entry.title || 'Hat Dash') + ' - Hat Dash';
        if (entry.emoji) { var em = el('div', entry.emoji, 'trail-emoji'); em.setAttribute('aria-hidden', 'true'); main.appendChild(em); }
        main.appendChild(el('h1', entry.title || ''));
        main.appendChild(poem(entry.lines));
        if (entry.note) main.appendChild(el('p', entry.note, 'muted'));
        (entry.links || []).forEach(function (l) { var a = link(l); if (a) { var p = el('p'); p.appendChild(a); main.appendChild(p); } });
        if (entry.hint) main.appendChild(doc.createComment(' ' + String(entry.hint).replace(/--/g, '- -') + ' '));

        if (entry.t == 'end') {
            if (entry.hat) {
                var hats = load(HATS);
                if (!hats[entry.hat]) { hats[entry.hat] = Date.now(); save(HATS, hats); }
                var p = el('p', 'A new hat is waiting for you: ');
                var a = el('a', 'see it under the game'); a.href = '/play/';
                p.appendChild(a); p.appendChild(doc.createTextNode(', or '));
                var b = el('a', 'wear it in the Wardrobe'); b.href = '/wardrobe/';
                p.appendChild(b); p.appendChild(doc.createTextNode('.'));
                main.appendChild(p);
            }
            if (entry.secret) guestBook(entry, main);
            return;
        }

        var pr = entry.t == 'decoy' ? null : prints(entry);
        if (pr) main.appendChild(pr);
        var row = el('p', null, 'trail-row');
        var box = el('input'); box.type = 'text'; box.id = 'trail-go'; box.maxLength = 80;
        box.setAttribute('autocapitalize', 'none'); box.setAttribute('autocomplete', 'off'); box.setAttribute('spellcheck', 'false');
        box.setAttribute('aria-label', 'The next path'); box.placeholder = 'hat-dash.com/…';
        var btn = el('button', 'Go'); btn.type = 'button'; btn.id = 'trail-go-btn';
        row.appendChild(box); row.appendChild(btn);
        main.appendChild(row);
        wireBox();
    }

    function start() {
        wireBox();
        var word = norm(root.location.pathname);
        if (!word || !root.HatTrailData) return;
        open(word, root.HatTrailData).then(function (entry) { if (entry) show(entry, word); });
    }
    if (doc.readyState == 'loading') doc.addEventListener('DOMContentLoaded', start);
    else start();
})(typeof window != 'undefined' ? window : globalThis);
