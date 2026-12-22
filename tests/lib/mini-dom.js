/*
 * Hat Dash - a small home-grown DOM for the headless page harness
 * (tests/lib/page.js). Node standard library only.
 *
 * Just enough of a browser document for the game's own pages
 * (play/index.html, wardrobe/index.html) and their scripts to run in Node:
 * elements, attributes, classList, dataset, style, text, events that bubble,
 * querySelector / querySelectorAll / closest / matches for the selectors the
 * pages use, <template>, <dialog>, <details>, canvas contexts that accept any
 * drawing call, and a tiny HTML parser for the repository's own well-formed
 * pages (it is not a general HTML5 parser, and does not try to be).
 *
 * Two rules, so that a page change in another pull request does not turn
 * every test red for a reason that has nothing to do with game logic:
 *   - Anything this DOM does not know fails soft: reading an unknown property
 *     of an element gives undefined and is noted in env.unsupported (the
 *     harness shows it as page.unsupported), an unknown :pseudo-class matches
 *     nothing, a canvas context swallows any call.
 *   - An exception thrown by a page's event listener is recorded (env.error)
 *     and the event carries on to the next listener, as in a browser.
 *
 * Everything here lives in the test's own realm; tests/lib/page.js exposes
 * the constructors inside the page's vm context.
 */
'use strict';

const SVG_NS = 'http://www.w3.org/2000/svg';
const HTML_NS = 'http://www.w3.org/1999/xhtml';
const VOID = new Set('area base br col embed hr img input link meta param source track wbr'.split(' '));
const RAW_TEXT = new Set(['script', 'style', 'textarea', 'title']);
// an open <p> is closed by these (the parts of the HTML rules the pages rely on)
const CLOSES_P = new Set('address article aside blockquote details dialog div dl fieldset figcaption figure footer form h1 h2 h3 h4 h5 h6 header hr main menu nav ol p pre section table ul'.split(' '));

// property reads that are not a sign of a missing DOM feature (inspection, promise checks, ...)
const QUIET_KEYS = new Set(['toJSON', 'then', 'constructor', 'inspect', 'nodeType', 'asymmetricMatch', '$$typeof',
    'prototype', 'length', 'call', 'apply', 'valueOf', 'toString']);

// ------------------------------------------------------------------ events

class Event_ {
    constructor(type, init) {
        init = init || {};
        this.type = String(type);
        this.bubbles = !!init.bubbles;
        this.cancelable = !!init.cancelable;
        this.composed = !!init.composed;
        this.defaultPrevented = false;
        this.target = null;
        this.currentTarget = null;
        this.eventPhase = 0;
        this.isTrusted = false;
        this.timeStamp = 0;
        this._stop = false;
        this._stopNow = false;
        this._passive = false;
    }
    preventDefault() { if (this.cancelable && !this._passive) this.defaultPrevented = true; }
    stopPropagation() { this._stop = true; }
    stopImmediatePropagation() { this._stop = true; this._stopNow = true; }
    composedPath() { return this._path ? this._path.slice() : []; }
    get returnValue() { return !this.defaultPrevented; }
}
class UIEvent_ extends Event_ {
    constructor(type, init) {
        super(type, init);
        init = init || {};
        this.detail = init.detail || 0;
        this.view = init.view || null;
    }
}
const MODIFIERS = ['ctrlKey', 'shiftKey', 'altKey', 'metaKey'];
class KeyboardEvent_ extends UIEvent_ {
    constructor(type, init) {
        super(type, init);
        init = init || {};
        this.key = init.key || '';
        this.code = init.code || '';
        this.keyCode = init.keyCode || 0;
        this.which = init.which || init.keyCode || 0;
        this.charCode = init.charCode || 0;
        this.location = init.location || 0;
        this.repeat = !!init.repeat;
        this.isComposing = !!init.isComposing;
        MODIFIERS.forEach((m) => { this[m] = !!init[m]; });
    }
    getModifierState(k) { return !!this[String(k).toLowerCase() + 'Key']; }
}
class MouseEvent_ extends UIEvent_ {
    constructor(type, init) {
        super(type, init);
        init = init || {};
        this.button = init.button || 0;
        this.buttons = init.buttons || 0;
        ['clientX', 'clientY', 'screenX', 'screenY', 'pageX', 'pageY', 'offsetX', 'offsetY', 'movementX', 'movementY']
            .forEach((k) => { this[k] = init[k] || 0; });
        this.relatedTarget = init.relatedTarget || null;
        MODIFIERS.forEach((m) => { this[m] = !!init[m]; });
    }
}
class PointerEvent_ extends MouseEvent_ {
    constructor(type, init) {
        super(type, init);
        init = init || {};
        this.pointerId = init.pointerId || 1;
        this.pointerType = init.pointerType || 'mouse';
        this.isPrimary = init.isPrimary !== false;
    }
}
class TouchEvent_ extends UIEvent_ {
    constructor(type, init) {
        super(type, init);
        init = init || {};
        this.touches = init.touches || [];
        this.changedTouches = init.changedTouches || [];
        this.targetTouches = init.targetTouches || [];
        MODIFIERS.forEach((m) => { this[m] = !!init[m]; });
    }
}
class FocusEvent_ extends UIEvent_ {
    constructor(type, init) { super(type, init); this.relatedTarget = (init && init.relatedTarget) || null; }
}
class CustomEvent_ extends Event_ {
    constructor(type, init) { super(type, init); this.detail = init && init.detail !== undefined ? init.detail : null; }
}
class StorageEvent_ extends Event_ {
    constructor(type, init) {
        super(type, init);
        init = init || {};
        this.key = init.key === undefined ? null : init.key;
        this.oldValue = init.oldValue === undefined ? null : init.oldValue;
        this.newValue = init.newValue === undefined ? null : init.newValue;
        this.storageArea = init.storageArea || null;
        this.url = init.url || '';
    }
}

class EventTarget_ {
    addEventListener(type, fn, opts) {
        if (!fn) return;
        const capture = typeof opts == 'boolean' ? opts : !!(opts && opts.capture);
        const once = !!(opts && typeof opts == 'object' && opts.once);
        const passive = !!(opts && typeof opts == 'object' && opts.passive);
        if (!this._listeners) this._listeners = Object.create(null);
        const list = this._listeners[type] || (this._listeners[type] = []);
        if (list.some((l) => l.fn === fn && l.capture === capture)) return;
        list.push({ fn, capture, once, passive });
    }
    removeEventListener(type, fn, opts) {
        const capture = typeof opts == 'boolean' ? opts : !!(opts && opts.capture);
        const list = this._listeners && this._listeners[type];
        if (!list) return;
        const i = list.findIndex((l) => l.fn === fn && l.capture === capture);
        if (i >= 0) list.splice(i, 1);
    }
    dispatchEvent(ev) {
        return dispatch(envOf(this), this, ev);
    }
}

function envOf(t) {
    if (!t) return null;
    if (t._env) return t._env;
    return t.ownerDocument ? t.ownerDocument._env : null;
}

/**
 * Capture, target and bubble phases over the node's ancestors, the document
 * and the window. `on<type>` properties run after the listeners of a node.
 */
function dispatch(env, target, ev) {
    const path = [];
    for (let n = target; n; n = n.parentNode) path.push(n);
    if (env && path[path.length - 1] && path[path.length - 1].nodeType === 9) path.push(env.windowTarget);
    ev.target = target === env.windowTarget ? env.window : target;
    ev._path = path.map((n) => (n === env.windowTarget ? env.window : n));
    ev._stop = false;
    ev._stopNow = false;
    for (let i = path.length - 1; i >= 1 && !ev._stop; i--) invoke(env, path[i], ev, 1);
    if (!ev._stop) invoke(env, path[0], ev, 2);
    if (ev.bubbles) for (let i = 1; i < path.length && !ev._stop; i++) invoke(env, path[i], ev, 3);
    ev.currentTarget = null;
    ev.eventPhase = 0;
    return !ev.defaultPrevented;
}

function invoke(env, node, ev, phase) {
    const current = node === (env && env.windowTarget) ? env.window : node;
    ev.currentTarget = current;
    ev.eventPhase = phase;
    const list = node._listeners && node._listeners[ev.type];
    if (list && list.length) {
        for (const l of list.slice()) {
            if (ev._stopNow) break;
            if (phase == 1 && !l.capture) continue;
            if (phase == 3 && l.capture) continue;
            if (list.indexOf(l) < 0) continue; // removed by an earlier listener
            if (l.once) node.removeEventListener(ev.type, l.fn, l.capture);
            ev._passive = l.passive;
            try {
                if (typeof l.fn == 'function') l.fn.call(current, ev);
                else if (l.fn && typeof l.fn.handleEvent == 'function') l.fn.handleEvent(ev);
            } catch (e) {
                if (env) env.error('in a "' + ev.type + '" listener', e);
            }
            ev._passive = false;
        }
    }
    if (phase != 1 && !ev._stopNow) {
        const handler = current && current['on' + ev.type];
        if (typeof handler == 'function') {
            try {
                if (handler.call(current, ev) === false) ev.preventDefault();
            } catch (e) {
                if (env) env.error('in an on' + ev.type + ' handler', e);
            }
        }
    }
}

// ------------------------------------------------------------------- style

function camel(name) { return name.replace(/-([a-z])/g, (m, c) => c.toUpperCase()); }
function kebab(name) { return name.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase()); }

function makeStyle() {
    const custom = Object.create(null);
    const s = {};
    Object.defineProperties(s, {
        setProperty: { value: function (k, v) {
            k = String(k);
            if (k.startsWith('--')) custom[k] = String(v == null ? '' : v);
            else s[camel(k)] = String(v == null ? '' : v);
        } },
        getPropertyValue: { value: function (k) {
            k = String(k);
            if (k.startsWith('--')) return custom[k] || '';
            const v = s[camel(k)];
            return v == null ? '' : String(v);
        } },
        removeProperty: { value: function (k) {
            k = String(k);
            const old = s.getPropertyValue(k);
            if (k.startsWith('--')) delete custom[k]; else delete s[camel(k)];
            return old;
        } },
        cssText: {
            get: function () {
                return Object.keys(s).map((k) => kebab(k) + ': ' + s[k] + ';')
                    .concat(Object.keys(custom).map((k) => k + ': ' + custom[k] + ';')).join(' ');
            },
            set: function (v) {
                Object.keys(s).forEach((k) => delete s[k]);
                Object.keys(custom).forEach((k) => delete custom[k]);
                String(v || '').split(';').forEach((decl) => {
                    const i = decl.indexOf(':');
                    if (i > 0) s.setProperty(decl.slice(0, i).trim(), decl.slice(i + 1).trim());
                });
            }
        },
        length: { get: function () { return Object.keys(s).length + Object.keys(custom).length; } }
    });
    return s;
}

// ----------------------------------------------------------------- canvas

function makeContext2d(canvas, env) {
    const state = {
        canvas, fillStyle: '#000000', strokeStyle: '#000000', font: '10px sans-serif', globalAlpha: 1,
        lineWidth: 1, lineCap: 'butt', lineJoin: 'miter', miterLimit: 10, textAlign: 'start', textBaseline: 'alphabetic',
        direction: 'ltr', globalCompositeOperation: 'source-over', imageSmoothingEnabled: true, imageSmoothingQuality: 'low',
        shadowBlur: 0, shadowColor: 'rgba(0, 0, 0, 0)', shadowOffsetX: 0, shadowOffsetY: 0, filter: 'none',
        letterSpacing: '0px', lineDashOffset: 0
    };
    const gradient = () => ({ addColorStop() { } });
    const imageData = (w, h) => {
        w = Math.max(1, Math.min(4096, Math.floor(Math.abs(w)) || 1));
        h = Math.max(1, Math.min(4096, Math.floor(Math.abs(h)) || 1));
        return new env.ImageData(w, h);
    };
    const methods = {
        measureText(text) {
            const m = /(\d+(?:\.\d+)?)px/.exec(state.font);
            const px = m ? parseFloat(m[1]) : 10;
            const width = String(text).length * px * 0.55;
            return { width, actualBoundingBoxLeft: 0, actualBoundingBoxRight: width, actualBoundingBoxAscent: px * 0.8,
                actualBoundingBoxDescent: px * 0.2, fontBoundingBoxAscent: px * 0.8, fontBoundingBoxDescent: px * 0.2 };
        },
        getImageData(x, y, w, h) { return imageData(w, h); },
        createImageData(w, h) { return w && typeof w == 'object' ? imageData(w.width, w.height) : imageData(w, h); },
        createLinearGradient: gradient,
        createRadialGradient: gradient,
        createConicGradient: gradient,
        createPattern() { return { setTransform() { } }; },
        getTransform() { return { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0, is2D: true, isIdentity: true, inverse() { return this; } }; },
        getLineDash() { return []; },
        isPointInPath() { return false; },
        isPointInStroke() { return false; },
        getContextAttributes() { return { alpha: true }; }
    };
    const noop = function () { };
    return new Proxy(state, {
        get(t, k) {
            if (k in methods) return methods[k];
            if (k in t) return t[k];
            if (typeof k == 'symbol') return undefined;
            return noop; // any other drawing call: accepted and ignored
        },
        set(t, k, v) { t[k] = v; return true; }
    });
}

// -------------------------------------------------------------------- nodes

const nodeHandler = {
    get(t, k, receiver) {
        if (typeof k == 'symbol' || k in t) return Reflect.get(t, k, receiver);
        // not a sign of a missing feature: our own and the page's _expandos, on<event>
        // handler slots nobody set, and vendor-prefixed feature checks
        if (!QUIET_KEYS.has(k) && !/^(_|on[a-z]|webkit|moz|ms[A-Z])/.test(k)) {
            const env = envOf(t);
            if (env) env.unsupported((t.nodeType === 9 ? 'document' : t.nodeType === 1 ? t.localName : t.nodeName) + '.' + String(k));
        }
        return undefined;
    }
};

class Node_ extends EventTarget_ {
    constructor(doc) {
        super();
        this.ownerDocument = doc || null;
        this.parentNode = null;
        this.childNodes = [];
    }
    get parentElement() { const p = this.parentNode; return p && p.nodeType === 1 ? p : null; }
    get firstChild() { return this.childNodes[0] || null; }
    get lastChild() { return this.childNodes[this.childNodes.length - 1] || null; }
    get nextSibling() {
        const p = this.parentNode;
        return p ? p.childNodes[p.childNodes.indexOf(this) + 1] || null : null;
    }
    get previousSibling() {
        const p = this.parentNode;
        return p ? p.childNodes[p.childNodes.indexOf(this) - 1] || null : null;
    }
    get isConnected() {
        let n = this;
        while (n.parentNode) n = n.parentNode;
        return n.nodeType === 9;
    }
    getRootNode() { let n = this; while (n.parentNode) n = n.parentNode; return n; }
    hasChildNodes() { return this.childNodes.length > 0; }
    appendChild(c) { return this.insertBefore(c, null); }
    insertBefore(c, ref) {
        if (!c || typeof c != 'object' || !('nodeType' in c)) throw new TypeError('insertBefore: not a node');
        if (c.nodeType === 11) {
            c.childNodes.slice().forEach((k) => this.insertBefore(k, ref));
            return c;
        }
        if (c.contains && c.contains(this)) throw new Error('HierarchyRequestError: a node cannot go inside itself');
        if (c.parentNode) c.parentNode.removeChild(c);
        const i = ref ? this.childNodes.indexOf(ref) : -1;
        if (i < 0) this.childNodes.push(c); else this.childNodes.splice(i, 0, c);
        c.parentNode = this;
        const doc = this.nodeType === 9 ? this : this.ownerDocument;
        if (doc && doc._inserted && this.isConnected) doc._inserted(c);
        return c;
    }
    removeChild(c) {
        const i = this.childNodes.indexOf(c);
        if (i < 0) throw new Error('NotFoundError: not a child of this node');
        this.childNodes.splice(i, 1);
        c.parentNode = null;
        const doc = this.nodeType === 9 ? this : this.ownerDocument;
        if (doc && doc._removed) doc._removed(c);
        return c;
    }
    replaceChild(n, o) { this.insertBefore(n, o); this.removeChild(o); return o; }
    remove() { if (this.parentNode) this.parentNode.removeChild(this); }
    contains(n) {
        for (; n; n = n.parentNode) if (n === this) return true;
        return false;
    }
    get textContent() {
        let s = '';
        const walk = (n) => {
            n.childNodes.forEach((k) => {
                if (k.nodeType === 3) s += k.data;
                else if (k.nodeType === 1) walk(k);
            });
        };
        walk(this);
        return s;
    }
    set textContent(v) {
        this.childNodes.slice().forEach((k) => this.removeChild(k));
        v = v == null ? '' : String(v);
        if (v !== '') this.appendChild(this._doc().createTextNode(v));
    }
    _doc() { return this.nodeType === 9 ? this : this.ownerDocument; }
    get children() { return this.childNodes.filter((n) => n.nodeType === 1); }
    get firstElementChild() { return this.children[0] || null; }
    get lastElementChild() { const c = this.children; return c[c.length - 1] || null; }
    get childElementCount() { return this.children.length; }
    querySelector(sel) { return select(this, sel, true)[0] || null; }
    querySelectorAll(sel) { return select(this, sel, false); }
    getElementsByTagName(tag) { return select(this, tag, false); }
    getElementsByClassName(names) { return select(this, String(names).trim().split(/\s+/).map((c) => '.' + c).join(''), false); }
    append(...nodes) { nodes.forEach((n) => this.appendChild(typeof n == 'object' ? n : this._doc().createTextNode(String(n)))); }
    prepend(...nodes) {
        const first = this.firstChild;
        nodes.forEach((n) => this.insertBefore(typeof n == 'object' ? n : this._doc().createTextNode(String(n)), first));
    }
    replaceChildren(...nodes) { this.textContent = ''; this.append(...nodes); }
    normalize() { }
    compareDocumentPosition(other) {
        if (this === other) return 0;
        const order = [];
        const walk = (n) => { order.push(n); n.childNodes.forEach(walk); };
        walk(this.getRootNode());
        const a = order.indexOf(this), b = order.indexOf(other);
        if (b < 0) return 1;
        return b > a ? 4 : 2;
    }
}

class Text_ extends Node_ {
    constructor(doc, data) { super(doc); this.nodeType = 3; this.data = String(data); }
    get nodeName() { return '#text'; }
    get textContent() { return this.data; }
    set textContent(v) { this.data = v == null ? '' : String(v); }
    get nodeValue() { return this.data; }
    set nodeValue(v) { this.data = String(v); }
    get wholeText() { return this.data; }
    get length() { return this.data.length; }
    cloneNode() { return new Text_(this.ownerDocument, this.data); }
}

class Comment_ extends Node_ {
    constructor(doc, data) { super(doc); this.nodeType = 8; this.data = String(data); }
    get nodeName() { return '#comment'; }
    get textContent() { return this.data; }
    set textContent(v) { this.data = String(v); }
    cloneNode() { return new Comment_(this.ownerDocument, this.data); }
}

class Fragment_ extends Node_ {
    constructor(doc) {
        super(doc);
        this.nodeType = 11;
        this.localName = null;
        this.namespaceURI = null;
        return new Proxy(this, nodeHandler);
    }
    get nodeName() { return '#document-fragment'; }
    getElementById(id) { return select(this, '#' + cssEscape(id), true)[0] || null; }
    cloneNode(deep) {
        const f = this.ownerDocument.createDocumentFragment();
        if (deep) this.childNodes.forEach((n) => f.appendChild(n.cloneNode(true)));
        return f;
    }
    get innerHTML() { return this.childNodes.map(serialize).join(''); }
}

function cssEscape(s) { return String(s).replace(/([^\w-])/g, '\\$1'); }

// properties that mirror an attribute (name -> attribute)
const STRING_ATTRS = {
    id: 'id', title: 'title', lang: 'lang', dir: 'dir', name: 'name', rel: 'rel', target: 'target', alt: 'alt',
    role: 'role', placeholder: 'placeholder', htmlFor: 'for', download: 'download', accept: 'accept',
    autocomplete: 'autocomplete', min: 'min', max: 'max', step: 'step', pattern: 'pattern', inputMode: 'inputmode',
    media: 'media', httpEquiv: 'http-equiv', charset: 'charset', crossOrigin: 'crossorigin',
    referrerPolicy: 'referrerpolicy', loading: 'loading', decoding: 'decoding', enterKeyHint: 'enterkeyhint', label: 'label',
    accessKey: 'accesskey', slot: 'slot', translate: 'translate', spellcheck: 'spellcheck', draggable: 'draggable'
};
const BOOL_ATTRS = {
    hidden: 'hidden', disabled: 'disabled', required: 'required', readOnly: 'readonly', multiple: 'multiple',
    autofocus: 'autofocus', defer: 'defer', async: 'async', noValidate: 'novalidate', inert: 'inert', default: 'default'
};
const URL_ATTRS = { href: 'href', src: 'src', action: 'action', poster: 'poster' };

class Element_ extends Node_ {
    constructor(doc, tag, ns) {
        super(doc);
        this.nodeType = 1;
        this.namespaceURI = ns || HTML_NS;
        this.localName = ns === SVG_NS ? String(tag) : String(tag).toLowerCase();
        this.tagName = ns === SVG_NS ? String(tag) : String(tag).toUpperCase();
        this._attrs = new Map();
        this.style = makeStyle();
        this._classList = null;
        this._dataset = null;
        if (this.localName == 'template') this._content = doc.createDocumentFragment();
        if (this.localName == 'canvas') this._ctx = null;
        if (this.localName == 'img') { this.complete = true; this.naturalWidth = 0; this.naturalHeight = 0; }
        return new Proxy(this, nodeHandler);
    }
    get nodeName() { return this.tagName; }
    /** <template>: its fragment; <meta>: the content attribute */
    get content() { return this.localName == 'template' ? this._content : this.getAttribute('content') ?? ''; }
    set content(v) { if (this.localName != 'template') this.setAttribute('content', v); }

    // --- attributes
    getAttribute(n) { n = String(n).toLowerCase(); return this._attrs.has(n) ? this._attrs.get(n) : null; }
    setAttribute(n, v) {
        n = String(n).toLowerCase();
        v = String(v);
        this._attrs.set(n, v);
        if (n == 'style') this.style.cssText = v;
        if (n == 'src' || n == 'href') this._srcChanged(n);
    }
    removeAttribute(n) { this._attrs.delete(String(n).toLowerCase()); }
    hasAttribute(n) { return this._attrs.has(String(n).toLowerCase()); }
    hasAttributes() { return this._attrs.size > 0; }
    toggleAttribute(n, force) {
        const on = force === undefined ? !this.hasAttribute(n) : !!force;
        if (on) { if (!this.hasAttribute(n)) this.setAttribute(n, ''); } else this.removeAttribute(n);
        return on;
    }
    getAttributeNames() { return Array.from(this._attrs.keys()); }
    get attributes() { return Array.from(this._attrs, ([name, value]) => ({ name, value })); }
    setAttributeNS(ns, n, v) { this.setAttribute(n, v); }
    getAttributeNS(ns, n) { return this.getAttribute(n); }

    get className() { return this.getAttribute('class') || ''; }
    set className(v) { this.setAttribute('class', v); }
    get classList() {
        if (this._classList) return this._classList;
        const el = this;
        const get = () => (el.getAttribute('class') || '').split(/\s+/).filter(Boolean);
        const put = (list) => el.setAttribute('class', list.join(' '));
        const cl = {
            add(...cs) { const l = get(); cs.forEach((c) => { if (l.indexOf(c) < 0) l.push(c); }); put(l); },
            remove(...cs) { put(get().filter((c) => cs.indexOf(c) < 0)); },
            contains(c) { return get().indexOf(c) >= 0; },
            toggle(c, force) {
                const has = get().indexOf(c) >= 0;
                const on = force === undefined ? !has : !!force;
                if (on && !has) cl.add(c);
                if (!on && has) cl.remove(c);
                return on;
            },
            replace(a, b) { const l = get(), i = l.indexOf(a); if (i < 0) return false; l[i] = b; put(l); return true; },
            item(i) { return get()[i] || null; },
            forEach(fn, self) { get().forEach(fn, self); },
            toString() { return el.className; },
            [Symbol.iterator]() { return get()[Symbol.iterator](); }
        };
        Object.defineProperty(cl, 'length', { get: () => get().length });
        Object.defineProperty(cl, 'value', { get: () => el.className, set: (v) => { el.className = v; } });
        return (this._classList = cl);
    }
    get dataset() {
        if (this._dataset) return this._dataset;
        const el = this;
        return (this._dataset = new Proxy({}, {
            get(t, k) { return typeof k == 'string' ? (el.getAttribute('data-' + kebab(k)) ?? undefined) : undefined; },
            set(t, k, v) { el.setAttribute('data-' + kebab(String(k)), v); return true; },
            deleteProperty(t, k) { el.removeAttribute('data-' + kebab(String(k))); return true; },
            has(t, k) { return el.hasAttribute('data-' + kebab(String(k))); },
            ownKeys() { return el.getAttributeNames().filter((n) => n.startsWith('data-')).map((n) => camel(n.slice(5))); },
            getOwnPropertyDescriptor(t, k) {
                const v = el.getAttribute('data-' + kebab(String(k)));
                return v == null ? undefined : { value: v, enumerable: true, configurable: true, writable: true };
            }
        }));
    }

    // --- tree helpers
    get nextElementSibling() {
        for (let n = this.nextSibling; n; n = n.nextSibling) if (n.nodeType === 1) return n;
        return null;
    }
    get previousElementSibling() {
        for (let n = this.previousSibling; n; n = n.previousSibling) if (n.nodeType === 1) return n;
        return null;
    }
    matches(sel) { return parseSelector(sel, envOf(this)).some((c) => matchComplex(this, c)); }
    closest(sel) {
        const groups = parseSelector(sel, envOf(this));
        for (let n = this; n && n.nodeType === 1; n = n.parentNode) if (groups.some((c) => matchComplex(n, c))) return n;
        return null;
    }
    before(...nodes) { const p = this.parentNode; if (p) nodes.forEach((n) => p.insertBefore(this._node(n), this)); }
    after(...nodes) {
        const p = this.parentNode;
        if (!p) return;
        let ref = this.nextSibling;
        nodes.forEach((n) => p.insertBefore(this._node(n), ref));
    }
    replaceWith(...nodes) { const p = this.parentNode; if (!p) return; this.before(...nodes); p.removeChild(this); }
    _node(n) { return typeof n == 'object' ? n : this.ownerDocument.createTextNode(String(n)); }
    insertAdjacentElement(pos, el) {
        pos = String(pos).toLowerCase();
        if (pos == 'beforebegin') { if (!this.parentNode) return null; this.parentNode.insertBefore(el, this); }
        else if (pos == 'afterbegin') this.insertBefore(el, this.firstChild);
        else if (pos == 'beforeend') this.appendChild(el);
        else if (pos == 'afterend') { if (!this.parentNode) return null; this.parentNode.insertBefore(el, this.nextSibling); }
        return el;
    }
    insertAdjacentHTML(pos, html) {
        const f = this.ownerDocument.createDocumentFragment();
        parseHTML(String(html), this.ownerDocument, f);
        this.insertAdjacentElement(pos, f);
    }
    insertAdjacentText(pos, text) { this.insertAdjacentElement(pos, this.ownerDocument.createTextNode(String(text))); }
    get innerHTML() { return (this.localName == 'template' ? this.content : this).childNodes.map(serialize).join(''); }
    set innerHTML(html) {
        const target = this.localName == 'template' ? this.content : this;
        target.childNodes.slice().forEach((k) => target.removeChild(k));
        parseHTML(String(html == null ? '' : html), this.ownerDocument, target);
    }
    get outerHTML() { return serialize(this); }
    get innerText() { return this.textContent; }
    set innerText(v) { this.textContent = v; }
    get outerText() { return this.textContent; }
    cloneNode(deep) {
        const c = this.ownerDocument.createElementNS(this.namespaceURI, this.localName);
        this._attrs.forEach((v, k) => c.setAttribute(k, v));
        if (deep) {
            this.childNodes.forEach((n) => c.appendChild(n.cloneNode(true)));
            if (this.content) this.content.childNodes.forEach((n) => c.content.appendChild(n.cloneNode(true)));
        }
        return c;
    }

    // --- behaviour
    click() {
        if (this.disabled) return;
        const env = envOf(this);
        const type = (this.getAttribute('type') || '').toLowerCase();
        const toggles = this.localName == 'input' && (type == 'checkbox' || type == 'radio');
        const before = toggles ? this.checked : null;
        if (toggles) {
            if (type == 'radio') this.checked = true; else this.checked = !this.checked;
        }
        const ev = new MouseEvent_('click', { bubbles: true, cancelable: true, detail: 0 });
        const ok = dispatch(env, this, ev);
        if (toggles) {
            if (!ok) { this.checked = before; return; }
            if (this.checked !== before) {
                dispatch(env, this, new Event_('input', { bubbles: true }));
                dispatch(env, this, new Event_('change', { bubbles: true }));
            }
            return;
        }
        if (!ok) return;
        // default actions the pages rely on
        const a = this.closest('a[href]');
        if (a && env && env.follow) { env.follow(a); return; }
        const summary = this.closest('summary');
        if (summary && summary.parentNode && summary.parentNode.localName == 'details') {
            summary.parentNode.open = !summary.parentNode.open;
        }
        const label = this.closest('label');
        if (label && this.localName != 'input') {
            const ctl = label.getAttribute('for') ? this.ownerDocument.getElementById(label.getAttribute('for')) : label.querySelector('input');
            if (ctl && ctl !== this) ctl.click();
        }
    }
    focus() {
        const doc = this.ownerDocument;
        if (!doc || doc._active === this) return;
        const prev = doc.activeElement;
        doc._active = this;
        const env = envOf(this);
        if (prev && prev !== this && prev.nodeType === 1 && prev !== doc.body) {
            dispatch(env, prev, new FocusEvent_('blur', {}));
            dispatch(env, prev, new FocusEvent_('focusout', { bubbles: true }));
        }
        dispatch(env, this, new FocusEvent_('focus', {}));
        dispatch(env, this, new FocusEvent_('focusin', { bubbles: true }));
    }
    blur() {
        const doc = this.ownerDocument;
        if (doc && doc._active === this) {
            doc._active = null;
            const env = envOf(this);
            dispatch(env, this, new FocusEvent_('blur', {}));
            dispatch(env, this, new FocusEvent_('focusout', { bubbles: true }));
        }
    }
    _shown() {
        for (let n = this; n && n.nodeType === 1; n = n.parentNode) {
            if (n.hasAttribute('hidden') || n.style.display == 'none') return false;
        }
        return this.isConnected;
    }
    getBoundingClientRect() {
        const w = this._shown() ? (this.localName == 'canvas' ? this.width : 600) : 0;
        const h = this._shown() ? (this.localName == 'canvas' ? this.height : 20) : 0;
        return { x: 0, y: 0, left: 0, top: 0, right: w, bottom: h, width: w, height: h, toJSON() { return this; } };
    }
    getClientRects() { return this._shown() ? [this.getBoundingClientRect()] : []; }
    get offsetWidth() { return this.getBoundingClientRect().width; }
    get offsetHeight() { return this.getBoundingClientRect().height; }
    get clientWidth() { return this.getBoundingClientRect().width; }
    get clientHeight() { return this.getBoundingClientRect().height; }
    get scrollWidth() { return this.clientWidth; }
    get scrollHeight() { return this.clientHeight; }
    get offsetLeft() { return 0; }
    get offsetTop() { return 0; }
    get offsetParent() { return this.parentElement; }
    get scrollTop() { return 0; }
    set scrollTop(v) { }
    get scrollLeft() { return 0; }
    set scrollLeft(v) { }
    get isContentEditable() { return false; }
    get contentEditable() { return 'inherit'; }
    scrollIntoView() { }
    scrollTo() { }
    scrollBy() { }
    setPointerCapture() { }
    releasePointerCapture() { }
    hasPointerCapture() { return false; }
    animate() {
        const env = envOf(this);
        if (env) env.unsupported(this.localName + '.animate (inert)');
        return { cancel() { }, finish() { }, pause() { }, play() { }, finished: Promise.resolve(), onfinish: null, addEventListener() { } };
    }
    attachShadow() { throw new Error('mini-dom: shadow DOM is not supported'); }

    // --- form controls
    get type() {
        const t = this.getAttribute('type');
        if (t) return t.toLowerCase();
        return this.localName == 'input' ? 'text' : this.localName == 'button' ? 'submit' : this.localName == 'select' ? 'select-one' : '';
    }
    set type(v) { this.setAttribute('type', v); }
    get value() {
        if (this._value !== undefined) return this._value;
        if (this.localName == 'select') { const o = this.options[this.selectedIndex]; return o ? o.value : ''; }
        if (this.localName == 'textarea') return this.textContent;
        if (this.localName == 'option') return this.hasAttribute('value') ? this.getAttribute('value') : this.textContent.trim();
        if (this.localName == 'output') return this.textContent;
        if (this.localName == 'input' && /^(checkbox|radio)$/.test(this.type)) return this.getAttribute('value') ?? 'on';
        return this.getAttribute('value') ?? '';
    }
    set value(v) {
        v = v == null ? '' : String(v);
        if (this.localName == 'select') {
            const i = this.options.findIndex((o) => o.value === v);
            this._selected = i;
            return;
        }
        if (this.localName == 'output') { this.textContent = v; return; }
        this._value = v;
    }
    get defaultValue() { return this.getAttribute('value') ?? ''; }
    get valueAsNumber() { return parseFloat(this.value); }
    set valueAsNumber(n) { this.value = String(n); }
    get checked() { return this._checked !== undefined ? this._checked : this.hasAttribute('checked'); }
    set checked(v) {
        v = !!v;
        if (v && this.type == 'radio' && this.name && this.ownerDocument) {
            this.ownerDocument.querySelectorAll('input[type="radio"]').forEach((r) => {
                if (r !== this && r.name === this.name) r._checked = false;
            });
        }
        this._checked = v;
    }
    get defaultChecked() { return this.hasAttribute('checked'); }
    get selected() {
        const sel = this.closest('select');
        if (!sel) return this.hasAttribute('selected');
        return sel.options[sel.selectedIndex] === this;
    }
    set selected(v) { const sel = this.closest('select'); if (sel && v) sel._selected = sel.options.indexOf(this); }
    get options() { return this.querySelectorAll('option'); }
    get selectedIndex() {
        const opts = this.options;
        if (this._selected !== undefined && this._selected < opts.length) return this._selected;
        const i = opts.findIndex((o) => o.hasAttribute('selected'));
        return i >= 0 ? i : opts.length ? 0 : -1;
    }
    set selectedIndex(i) { this._selected = i; }
    get form() { return this.closest('form'); }
    get labels() { return this.id ? this.ownerDocument.querySelectorAll('label[for="' + this.id + '"]') : []; }
    select() { }
    setSelectionRange() { }
    setCustomValidity() { }
    checkValidity() { return true; }
    reportValidity() { return true; }
    get validity() { return { valid: true }; }
    get files() { return []; }
    get tabIndex() {
        const v = this.getAttribute('tabindex');
        if (v != null) return parseInt(v, 10) || 0;
        return /^(a|button|input|select|textarea)$/.test(this.localName) ? 0 : -1;
    }
    set tabIndex(v) { this.setAttribute('tabindex', String(v)); }

    // --- details and dialog
    get open() { return this.hasAttribute('open'); }
    set open(v) {
        const was = this.hasAttribute('open');
        this.toggleAttribute('open', !!v);
        if (was !== !!v && this.localName == 'details') dispatch(envOf(this), this, new Event_('toggle', {}));
    }
    show() { this.open = true; }
    showModal() {
        if (this.open) throw new Error('InvalidStateError: the dialog is already open');
        this.open = true;
        this._modal = true;
    }
    close(rv) {
        if (!this.open) return;
        if (rv !== undefined) this.returnValue = String(rv);
        this.open = false;
        this._modal = false;
        dispatch(envOf(this), this, new Event_('close', {}));
    }
    requestClose(rv) { this.close(rv); }

    // --- canvas
    get width() {
        const v = this.getAttribute('width');
        if (v != null) return parseInt(v, 10) || 0;
        if (this.localName == 'canvas') return 300;
        if (this.localName == 'img') return this.naturalWidth || 0;
        return 0;
    }
    set width(v) { this.setAttribute('width', String(Math.max(0, Math.floor(Number(v) || 0)))); }
    get height() {
        const v = this.getAttribute('height');
        if (v != null) return parseInt(v, 10) || 0;
        if (this.localName == 'canvas') return 150;
        if (this.localName == 'img') return this.naturalHeight || 0;
        return 0;
    }
    set height(v) { this.setAttribute('height', String(Math.max(0, Math.floor(Number(v) || 0)))); }
    getContext(kind) {
        if (this.localName != 'canvas') return undefined;
        if (kind != '2d') return null;
        return this._ctx || (this._ctx = makeContext2d(this, envOf(this)));
    }
    toDataURL() { return 'data:image/png;base64,iVBORw0KGgo='; }
    toBlob(cb, type) {
        const env = envOf(this);
        const blob = new Blob([Buffer.from('iVBORw0KGgo=', 'base64')], { type: type || 'image/png' });
        if (env) env.later(() => cb(blob)); else cb(blob);
    }
    captureStream() { return null; }
    transferControlToOffscreen() { throw new Error('mini-dom: no OffscreenCanvas'); }

    // --- images and scripts
    decode() { return Promise.resolve(); }
    _srcChanged(n) {
        const doc = this.ownerDocument;
        if (doc && doc._srcChanged) doc._srcChanged(this, n);
    }
}

Object.keys(STRING_ATTRS).forEach((prop) => {
    const attr = STRING_ATTRS[prop];
    Object.defineProperty(Element_.prototype, prop, {
        get() { return this.getAttribute(attr) ?? ''; },
        set(v) { this.setAttribute(attr, v); },
        configurable: true
    });
});
Object.keys(BOOL_ATTRS).forEach((prop) => {
    const attr = BOOL_ATTRS[prop];
    Object.defineProperty(Element_.prototype, prop, {
        get() { return this.hasAttribute(attr); },
        set(v) { this.toggleAttribute(attr, !!v); },
        configurable: true
    });
});
Object.keys(URL_ATTRS).forEach((prop) => {
    const attr = URL_ATTRS[prop];
    Object.defineProperty(Element_.prototype, prop, {
        get() {
            const v = this.getAttribute(attr);
            if (v == null) return '';
            const env = envOf(this);
            try { return env ? new URL(v, env.baseUrl()).href : v; } catch (e) { return v; }
        },
        set(v) { this.setAttribute(attr, v); },
        configurable: true
    });
});

class Document_ extends Node_ {
    constructor(env) {
        super(null);
        this._env = env;
        this.nodeType = 9;
        this.localName = null;
        this.namespaceURI = null;
        this._inserted = null;
        this._removed = null;
        this._srcChanged = null;
        this.readyState = 'loading';
        this.hidden = false;
        this.visibilityState = 'visible';
        this._active = null;
        this.adoptedStyleSheets = [];
        this.cookie = '';
        this.referrer = '';
        this.fullscreenEnabled = false;
        this.fullscreenElement = null;
        this.pictureInPictureElement = null;
        this.characterSet = 'UTF-8';
        this.compatMode = 'CSS1Compat';
        this.contentType = 'text/html';
        return new Proxy(this, nodeHandler);
    }
    get nodeName() { return '#document'; }
    get documentElement() { return this.children[0] || null; }
    get head() { const h = this.documentElement; return h ? h.children.find((c) => c.localName == 'head') || null : null; }
    get body() { const h = this.documentElement; return h ? h.children.find((c) => c.localName == 'body') || null : null; }
    get activeElement() { return this._active && this._active.isConnected ? this._active : this.body; }
    get defaultView() { return this._env.window; }
    get location() { return this._env.window.location; }
    get URL() { return this._env.baseUrl(); }
    get documentURI() { return this._env.baseUrl(); }
    get baseURI() { return this._env.baseUrl(); }
    get title() { const t = this.querySelector('title'); return t ? t.textContent.trim() : ''; }
    set title(v) { const t = this.querySelector('title'); if (t) t.textContent = v; }
    get scrollingElement() { return this.documentElement; }
    get forms() { return this.querySelectorAll('form'); }
    get images() { return this.querySelectorAll('img'); }
    get links() { return this.querySelectorAll('a[href]'); }
    get scripts() { return this.querySelectorAll('script'); }
    createElement(tag) { return new Element_(this, tag, HTML_NS); }
    createElementNS(ns, tag) { return new Element_(this, tag, ns === SVG_NS ? SVG_NS : ns || HTML_NS); }
    createTextNode(s) { return new Text_(this, s); }
    createComment(s) { return new Comment_(this, s); }
    createDocumentFragment() { return new Fragment_(this); }
    createEvent(kind) { return new Event_(''); }
    createRange() {
        return { selectNodeContents() { }, setStart() { }, setEnd() { }, collapse() { }, getBoundingClientRect() { return { width: 0, height: 0 }; }, getClientRects() { return []; } };
    }
    getElementById(id) { return select(this, '#' + cssEscape(id), true)[0] || null; }
    getElementsByName(n) { return this.querySelectorAll('[name="' + n + '"]'); }
    execCommand() { return false; }
    queryCommandSupported() { return false; }
    hasFocus() { return true; }
    elementFromPoint() { return null; }
    elementsFromPoint() { return []; }
    getSelection() { return this._env.window.getSelection(); }
    exitFullscreen() { return Promise.resolve(); }
    open() { }
    close() { }
    write() { this._env.unsupported('document.write'); }
}

// ------------------------------------------------------------------ parser

const ENTITIES = {
    amp: '&', lt: '<', gt: '>', quot: '"', apos: '\'', nbsp: ' ', middot: '·', mdash: '—', ndash: '–',
    hellip: '…', times: '×', rarr: '→', larr: '←', uarr: '↑', darr: '↓', copy: '©',
    rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”', bull: '•', deg: '°', hearts: '♥',
    laquo: '«', raquo: '»', check: '✓', minus: '−', divide: '÷', trade: '™', reg: '®'
};
function decodeEntities(s) {
    if (s.indexOf('&') < 0) return s;
    return s.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z][a-zA-Z0-9]*);/g, (m, e) => {
        if (e[0] == '#') {
            const n = e[1] == 'x' || e[1] == 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
            try { return String.fromCodePoint(n); } catch (err) { return m; }
        }
        return Object.prototype.hasOwnProperty.call(ENTITIES, e) ? ENTITIES[e] : m;
    });
}

/**
 * Parse well-formed HTML into `parent` (a document, element or fragment).
 * Scripts it creates are marked parser-inserted: the harness runs them in
 * document order itself, as a browser runs the scripts of a page it loads.
 */
function parseHTML(html, doc, parent) {
    const stack = [parent];
    const top = () => stack[stack.length - 1];
    const into = (n) => (n.localName == 'template' ? n.content : n);
    const ATTR = /\s*([^\s"'>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/y;
    let i = 0;
    const len = html.length;
    function text(s) {
        if (!s) return;
        into(top()).appendChild(doc.createTextNode(decodeEntities(s)));
    }
    function closeTo(name) {
        for (let k = stack.length - 1; k >= 1; k--) {
            if (stack[k].localName === name) { stack.length = k; return; }
        }
    }
    while (i < len) {
        const lt = html.indexOf('<', i);
        if (lt < 0) { text(html.slice(i)); break; }
        if (lt > i) text(html.slice(i, lt));
        i = lt;
        if (html.startsWith('<!--', i)) {
            const end = html.indexOf('-->', i + 4);
            const stop = end < 0 ? len : end;
            into(top()).appendChild(doc.createComment(html.slice(i + 4, stop)));
            i = end < 0 ? len : end + 3;
            continue;
        }
        if (html[i + 1] == '!' || html[i + 1] == '?') {
            const end = html.indexOf('>', i);
            i = end < 0 ? len : end + 1;
            continue;
        }
        if (html[i + 1] == '/') {
            const m = /^<\/\s*([a-zA-Z][\w:-]*)\s*>/.exec(html.slice(i, i + 80));
            if (!m) { text('<'); i++; continue; }
            closeTo(m[1].toLowerCase());
            i += m[0].length;
            continue;
        }
        const nm = /^<([a-zA-Z][\w:-]*)/.exec(html.slice(i, i + 80));
        if (!nm) { text('<'); i++; continue; }
        const name = nm[1];
        const lname = name.toLowerCase();
        i += nm[0].length;
        const attrs = [];
        let selfClose = false;
        for (;;) {
            while (i < len && /\s/.test(html[i])) i++;
            if (i >= len) break;
            if (html[i] == '>') { i++; break; }
            if (html[i] == '/' && html[i + 1] == '>') { selfClose = true; i += 2; break; }
            if (html[i] == '/') { i++; continue; }
            ATTR.lastIndex = i;
            const a = ATTR.exec(html);
            if (!a || a[0].length == 0) { i++; continue; }
            const v = a[2] !== undefined ? a[2] : a[3] !== undefined ? a[3] : a[4] !== undefined ? a[4] : '';
            attrs.push([a[1], decodeEntities(v)]);
            i = ATTR.lastIndex;
        }
        // the few implied end tags the pages lean on
        const cur = top();
        if (CLOSES_P.has(lname) && cur.localName == 'p') stack.pop();
        if (lname == 'li' && top().localName == 'li') stack.pop();
        if (lname == 'option' && top().localName == 'option') stack.pop();
        if ((lname == 'dt' || lname == 'dd') && /^(dt|dd)$/.test(top().localName || '')) stack.pop();
        const inSvg = stack.some((n) => n.namespaceURI === SVG_NS) || lname == 'svg';
        const el = inSvg ? doc.createElementNS(SVG_NS, name) : doc.createElement(name);
        attrs.forEach(([k, v]) => el.setAttribute(k, v));
        if (lname == 'script') el._parserInserted = true;
        into(top()).appendChild(el);
        if (RAW_TEXT.has(lname) && !inSvg) {
            const re = new RegExp('</' + lname + '\\s*>', 'ig');
            re.lastIndex = i;
            const m = re.exec(html);
            const end = m ? m.index : len;
            const raw = html.slice(i, end);
            if (raw) el.appendChild(doc.createTextNode(lname == 'script' || lname == 'style' ? raw : decodeEntities(raw)));
            i = m ? end + m[0].length : len;
            continue;
        }
        if (selfClose || (VOID.has(lname) && !inSvg)) continue;
        stack.push(el);
    }
    return parent;
}

function serialize(n) {
    if (n.nodeType === 3) return n.data.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    if (n.nodeType === 8) return '<!--' + n.data + '-->';
    if (n.nodeType === 11) return n.childNodes.map(serialize).join('');
    if (n.nodeType !== 1) return '';
    const attrs = n.attributes.map((a) => ' ' + a.name + (a.value === '' ? '' : '="' + a.value.replace(/&/g, '&amp;').replace(/"/g, '&quot;') + '"')).join('');
    if (VOID.has(n.localName)) return '<' + n.localName + attrs + '>';
    const inner = (n.localName == 'template' ? n.content : n).childNodes.map(serialize).join('');
    return '<' + n.localName + attrs + '>' + inner + '</' + n.localName + '>';
}

// --------------------------------------------------------------- selectors

const selectorCache = new Map();
const IDENT = /(?:\\.|[-_a-zA-Z0-9 -￿])+/y;
const ATTR_SEL = /\[\s*([-\w:]+)\s*(?:([~|^$*]?=)\s*(?:"([^"]*)"|'([^']*)'|([^\s\]]+))\s*([iIsS])?\s*)?\]/y;

/** "a.b > c, d" -> [[{comb, c: {tag, id, classes, attrs, pseudos}}, ...], ...] */
function parseSelector(src, env) {
    src = String(src);
    if (selectorCache.has(src)) return selectorCache.get(src);
    const s = src.trim();
    const groups = [];
    let complex = [];
    let comp = blank();
    let comb = null;
    let i = 0;
    function blank() { return { tag: null, id: null, classes: [], attrs: [], pseudos: [] }; }
    function empty(c) { return !c.tag && !c.id && !c.classes.length && !c.attrs.length && !c.pseudos.length; }
    function push() {
        if (empty(comp)) throw new SyntaxError('mini-dom: bad selector "' + src + '"');
        complex.push({ comb, c: comp });
        comp = blank();
        comb = null;
    }
    function ident() {
        IDENT.lastIndex = i;
        const m = IDENT.exec(s);
        if (!m) throw new SyntaxError('mini-dom: bad selector "' + src + '"');
        i = IDENT.lastIndex;
        return m[0].replace(/\\(.)/g, '$1');
    }
    while (i < s.length) {
        const ch = s[i];
        if (/\s/.test(ch)) {
            while (i < s.length && /\s/.test(s[i])) i++;
            if (i < s.length && !/[,>+~]/.test(s[i]) && !empty(comp)) { push(); comb = ' '; }
            continue;
        }
        if (ch == '>' || ch == '+' || ch == '~') {
            if (!empty(comp)) push();
            comb = ch;
            i++;
            while (i < s.length && /\s/.test(s[i])) i++;
            continue;
        }
        if (ch == ',') {
            push();
            groups.push(complex);
            complex = [];
            i++;
            while (i < s.length && /\s/.test(s[i])) i++;
            continue;
        }
        if (ch == '#') { i++; comp.id = ident(); continue; }
        if (ch == '.') { i++; comp.classes.push(ident()); continue; }
        if (ch == '*') { i++; comp.tag = '*'; continue; }
        if (ch == '[') {
            ATTR_SEL.lastIndex = i;
            const m = ATTR_SEL.exec(s);
            if (!m) throw new SyntaxError('mini-dom: bad selector "' + src + '"');
            i = ATTR_SEL.lastIndex;
            const v = m[3] !== undefined ? m[3] : m[4] !== undefined ? m[4] : m[5];
            comp.attrs.push({ name: m[1].toLowerCase(), op: m[2] || null, value: v, ci: /i/i.test(m[6] || '') });
            continue;
        }
        if (ch == ':') {
            i++;
            if (s[i] == ':') i++;
            const name = ident().toLowerCase();
            let arg = null;
            if (s[i] == '(') {
                let depth = 0, j = i;
                for (; j < s.length; j++) {
                    if (s[j] == '(') depth++;
                    else if (s[j] == ')' && --depth == 0) break;
                }
                arg = s.slice(i + 1, j);
                i = j + 1;
            }
            comp.pseudos.push({ name, arg, sub: name == 'not' || name == 'is' || name == 'where' || name == 'has' ? parseSelector(arg, env) : null });
            continue;
        }
        comp.tag = ident().toLowerCase();
    }
    push();
    groups.push(complex);
    selectorCache.set(src, groups);
    return groups;
}

function matchComplex(el, complex, idx) {
    if (idx === undefined) idx = complex.length - 1;
    const part = complex[idx];
    if (!matchCompound(el, part.c)) return false;
    if (idx === 0) return true;
    const comb = part.comb;
    if (comb === '>') { const p = el.parentElement; return !!p && matchComplex(p, complex, idx - 1); }
    if (comb === ' ') {
        for (let p = el.parentElement; p; p = p.parentElement) if (matchComplex(p, complex, idx - 1)) return true;
        return false;
    }
    if (comb === '+') { const p = el.previousElementSibling; return !!p && matchComplex(p, complex, idx - 1); }
    if (comb === '~') {
        for (let p = el.previousElementSibling; p; p = p.previousElementSibling) if (matchComplex(p, complex, idx - 1)) return true;
        return false;
    }
    return false;
}

function matchCompound(el, c) {
    if (c.tag && c.tag != '*' && el.localName.toLowerCase() !== c.tag) return false;
    if (c.id !== null && el.getAttribute('id') !== c.id) return false;
    if (c.classes.length) {
        const cls = (el.getAttribute('class') || '').split(/\s+/);
        for (const k of c.classes) if (cls.indexOf(k) < 0) return false;
    }
    for (const a of c.attrs) {
        let v = el.getAttribute(a.name);
        if (v === null) return false;
        if (!a.op) continue;
        let want = a.value;
        if (a.ci) { v = v.toLowerCase(); want = want.toLowerCase(); }
        if (a.op == '=' && v !== want) return false;
        if (a.op == '~=' && v.split(/\s+/).indexOf(want) < 0) return false;
        if (a.op == '^=' && !(want && v.startsWith(want))) return false;
        if (a.op == '$=' && !(want && v.endsWith(want))) return false;
        if (a.op == '*=' && !(want && v.indexOf(want) >= 0)) return false;
        if (a.op == '|=' && !(v === want || v.startsWith(want + '-'))) return false;
    }
    for (const p of c.pseudos) if (!matchPseudo(el, p)) return false;
    return true;
}

function matchPseudo(el, p) {
    switch (p.name) {
        case 'not': return !p.sub.some((cx) => matchComplex(el, cx));
        case 'is': case 'where': return p.sub.some((cx) => matchComplex(el, cx));
        case 'has': return p.sub.some((cx) => select(el, null, false, cx).length > 0);
        case 'first-child': return !el.previousElementSibling;
        case 'last-child': return !el.nextElementSibling;
        case 'only-child': return !el.previousElementSibling && !el.nextElementSibling;
        case 'first-of-type': {
            for (let n = el.previousElementSibling; n; n = n.previousElementSibling) if (n.localName == el.localName) return false;
            return true;
        }
        case 'nth-child': {
            const parent = el.parentNode;
            const pos = parent ? parent.children.indexOf(el) + 1 : 1;
            const a = String(p.arg).trim();
            if (a == 'odd') return pos % 2 == 1;
            if (a == 'even') return pos % 2 == 0;
            if (/^\d+$/.test(a)) return pos == parseInt(a, 10);
            break;
        }
        case 'checked': return !!el.checked;
        case 'disabled': return !!el.disabled;
        case 'enabled': return !el.disabled;
        case 'empty': return el.childNodes.length == 0;
        case 'root': return el.ownerDocument && el.ownerDocument.documentElement === el;
        case 'focus': return el.ownerDocument && el.ownerDocument.activeElement === el;
        case 'focus-within': return el.ownerDocument && el.contains(el.ownerDocument.activeElement);
        case 'scope': return true;
        case 'hover': case 'active': case 'focus-visible': case 'visited': case 'target': return false;
        case 'link': case 'any-link': return el.localName == 'a' && el.hasAttribute('href');
        case 'open': return el.hasAttribute('open');
        case 'modal': return !!el._modal;
        case 'placeholder-shown': return !el.value;
    }
    const env = envOf(el);
    if (env) env.unsupported(':' + p.name + (p.arg != null ? '(' + p.arg + ')' : '') + ' (matches nothing here)');
    return false;
}

/** descendants of root (not root itself) matching sel, in document order */
function select(root, sel, firstOnly, onlyComplex) {
    const groups = onlyComplex ? [onlyComplex] : parseSelector(sel, envOf(root));
    const out = [];
    const walk = (n) => {
        for (const k of n.childNodes) {
            if (k.nodeType !== 1) continue;
            if (groups.some((cx) => matchComplex(k, cx))) {
                out.push(k);
                if (firstOnly) return true;
            }
            if (walk(k)) return true;
        }
        return false;
    };
    walk(root);
    return out;
}

module.exports = {
    SVG_NS, HTML_NS,
    Event: Event_, UIEvent: UIEvent_, KeyboardEvent: KeyboardEvent_, MouseEvent: MouseEvent_, PointerEvent: PointerEvent_,
    TouchEvent: TouchEvent_, FocusEvent: FocusEvent_, CustomEvent: CustomEvent_, StorageEvent: StorageEvent_,
    EventTarget: EventTarget_, Node: Node_, Element: Element_, Text: Text_, Comment: Comment_,
    DocumentFragment: Fragment_, Document: Document_,
    dispatch, parseHTML, parseSelector, serialize, makeStyle, decodeEntities
};
