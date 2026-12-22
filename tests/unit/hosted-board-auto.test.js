/*
 * Hosted mode, the board step on the result card (play/js/hatdash.js, hosted
 * branch; play/js/hosted.js): once a player has put a run up by pressing the
 * button, a later run that would have been offered goes up by itself as the
 * card opens ("Going on the board as X…"), never on a browser's first card;
 * "Ask me first" turns that off (and pressing the button later does not turn
 * it back on). The step sits at the top of the card. A row of the player's own
 * that is up but not yet published counts as their best. A run that takes
 * a place in the top 10 throws confetti (not with reduced motion). The hat and link on
 * rows already up can be changed only when the published board says
 * "edit": true and the server has POST /api/me.
 *
 *     node tests/unit/hosted-board-auto.test.js
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { bootPage } = require('../lib/page.js');

const API = 'http://localhost:8777/api';
const PLACED = 'Verified: 120 points in 9 seconds (8 jumps). #4 on the all-time Classic board. The board on the site updates within about 10 minutes.';
const FIRST = 'Verified: 120 points in 9 seconds (8 jumps). #1 on the all-time Classic board. The board on the site updates within about 10 minutes.';

/** a fake hosted server: course tokens, submits, results, /api/me (opts.me), and the published board */
function fakeServer(opts) {
    opts = opts || {};
    const s = { seed: 7000, submits: [], me: [], hosts: new Set(), meState: { rows: 1, name: 'Dee', hats: ['moonlit-nightcap', 'rubber-duck'], hat: null, link: '' } };
    s.fetch = (href, init) => {
        const u = new URL(href);
        s.hosts.add(u.origin);
        if (href.startsWith(API + '/course')) {
            return { body: { ok: true, maxAgeMs: 90000, token: { v: 1, seed: ++s.seed, issuedAt: 1, mode: 'random', day: '', ev: 1, sig: 'sig' + s.seed } } };
        }
        if (href === API + '/submit') {
            s.submits.push(JSON.parse(init.body));
            const answer = opts.submit && opts.submit[s.submits.length - 1];
            if (answer) return answer;
            return { status: 202, body: { ok: true, status: 'received', receipt: '0123456789abcdef0123', message: 'Received. The referee is playing your run back now.' } };
        }
        if (href.startsWith(API + '/result/')) return { body: { status: 'done', ok: true, message: opts.verdict || PLACED } };
        if (href === API + '/me') {
            const body = JSON.parse(init.body);
            s.me.push(body);
            if (!opts.me) return { status: 404, body: { ok: false, code: 'not-found' } };
            if (typeof body.hat == 'string') {
                if (body.hat && s.meState.hats.indexOf(body.hat) < 0) return { status: 400, body: { ok: false, code: 'hat', message: 'That hat is not one of yours.' } };
                s.meState.hat = body.hat || null;
            }
            if (typeof body.link == 'string') s.meState.link = body.link;
            const changed = 'hat' in body || 'link' in body;
            return { body: Object.assign({ ok: true, message: changed ? 'Saved. The public board shows it within about 10 minutes.' : '' }, s.meState) };
        }
        if (/scores\.json$/.test(u.pathname)) {
            return {
                body: {
                    limits: { top: 50, daily: 25, minScore: 0 }, submits: true, tokens: true, links: true, dailySeeds: {}, daily: {},
                    edit: !!opts.edit,
                    top: { classic: [{ user: 'Ann', score: 999999, seconds: 9, id: 'a1' }, { user: 'Bob', score: 999998, seconds: 9, id: 'b1' }, { user: 'Cy', score: 999997, seconds: 9, id: 'c1' }] }
                }
            };
        }
        return null;
    };
    return s;
}

async function boot(server, storage, more) {
    const page = await bootPage('/play/?classic', Object.assign({
        storage: storage || {},
        fetch: server.fetch,
        afterScript: { 'play/js/config.js': 'HatDash.config.api = ' + JSON.stringify(API) + ';' }
    }, more || {}));
    page.run('window.prompt = function () { throw new Error("window.prompt was called"); };');
    return page;
}
const q = (page, sel) => page.eval('(function (e) { return e ? { text: e.textContent, hidden: !!e.hidden, cls: e.className } : null; })(document.querySelector(' + JSON.stringify(sel) + '))');
const shown = (page, sel) => page.eval('(function (e) { if (!e) return false; for (; e; e = e.parentNode) if (e.hidden) return false; return true; })(document.querySelector(' + JSON.stringify(sel) + '))');
const press = (page, sel, re) => page.run('Array.prototype.filter.call(document.querySelectorAll(' + JSON.stringify(sel) + '), function (b) { return ' + re + '.test(b.textContent); })[0].click()');
// a player who has played before (so this is not the browser's first card), with a name
const PLAYER = { 'hatdash.name': '"Dee"', 'hatdash.stats': JSON.stringify({ games: 3 }), 'hatdash.hatIntro': JSON.stringify({ done: true }) };
const AUTO = Object.assign({ 'hatdash.auto': 'true' }, PLAYER);

test('the first run put up by pressing the button turns sending by itself on; the next good run goes up as the card opens', async () => {
    const server = fakeServer();
    const page = await boot(server, PLAYER);
    await page.advance(1000);
    await page.botRun({ ticks: 300 });
    assert.equal(page.stored('auto'), undefined, 'unset until a run is put up');
    assert.equal(server.submits.length, 0, 'nothing sent without a press');
    assert.equal(page.eval('document.querySelector("#result h2").nextElementSibling.className'), 'board-step', 'the step is at the top of the card');
    assert.equal(page.eval('!!document.querySelector("#result .board-step #btn-submit")'), true, 'its button is in the step');
    page.run('document.querySelector("#btn-submit").click()');
    await page.advance(30000);
    assert.equal(page.stored('auto'), true, 'on once a press was received');
    assert.match(q(page, '#result .board-auto').text, /Runs that beat your best go up as Dee while Ranked is on\. Ask me firstNot Dee\?/);
    assert.match(q(page, '#result .result-congrats').text, /^On the board as Dee: #4$/);

    // the next run (a better one: the row just put up counts as the best): up by itself, nothing pressed
    await page.botRun({ ticks: 900 });
    assert.equal(server.submits.length, 2, 'sent as the card opened');
    assert.equal(server.submits[1].name, 'Dee');
    assert.match(q(page, '#result .result-congrats').text, /^Going on the board as Dee…$/);
    assert.equal(q(page, '#btn-submit').hidden, true, 'no button to press');
    assert.equal(page.eval('document.activeElement.tagName'), 'BODY', 'nothing took the focus: Space still means Play again');
    await page.advance(30000);
    assert.match(q(page, '#result .result-congrats').text, /^On the board as Dee: #4$/);
    assert.match(q(page, '#result .submit-status').text, /#4 on the all-time Classic board\.$/, 'the "10 minutes" is said once, in the last step');
    // the step at the top stays short: the headline and the steps; the rest comes after the buttons
    assert.deepEqual(page.eval('Array.prototype.filter.call(document.querySelector("#result .board-step").children, function (e) { return !e.hidden && Array.prototype.some.call(e.children.length ? e.children : [e], function (c) { return !c.hidden && c.textContent.trim(); }); }).map(function (e) { return e.className; })'), ['board-line', 'submit-steps small']);
    assert.deepEqual(page.eval('Array.prototype.map.call(document.querySelectorAll("#result .board-after > :not([hidden])"), function (e) { return e.className; })'), ['submit-status submit-good', 'submit-next small', 'board-auto small muted']);
    assert.equal(page.eval('!!(document.querySelector("#result .actions").compareDocumentPosition(document.querySelector("#result .board-after")) & 4)'), true, 'after the buttons');
    assert.deepEqual(page.eval('Array.prototype.map.call(document.querySelectorAll("#result .submit-steps li"), function (li) { return li.className; })'),
        ['step-done', 'step-done', 'step-done', 'step-soon']);

    // a new card puts the button back in its row before the old step goes
    await page.botRun({ ticks: 300 });
    assert.equal(page.eval('document.querySelectorAll("#btn-submit").length'), 1);
    assert.equal(page.eval('document.querySelector("#btn-submit").parentNode.className'), 'actions', 'a worse run: no step, the button back in its row (hidden)');
    assert.equal(q(page, '#btn-submit').hidden, true);
    assert.deepEqual(page.errors, []);
});

test('never on a browser\'s first card, and never without a saved name', async () => {
    const server = fakeServer();
    const page = await boot(server, { 'hatdash.name': '"Dee"', 'hatdash.auto': 'true' });
    await page.advance(1000);
    await page.botRun({ ticks: 300 });
    assert.equal(page.eval('document.querySelector("#result").classList.contains("result-first")'), true);
    assert.equal(server.submits.length, 0, 'the first card waits for a press');
    assert.equal(q(page, '#btn-submit').hidden, false);

    const server2 = fakeServer();
    const page2 = await boot(server2, { 'hatdash.stats': JSON.stringify({ games: 3 }), 'hatdash.auto': 'true' });
    await page2.advance(1000);
    await page2.botRun({ ticks: 300 });
    assert.equal(server2.submits.length, 0, 'no name: nothing sent');
    assert.ok(q(page2, '#result .board-step .name-form'), 'a first-time player sees the name field in the step at the top');
    assert.equal(page2.eval('document.querySelector("#result h2").nextElementSibling.className'), 'board-step');
    assert.equal(page2.eval('document.activeElement.tagName'), 'BODY');
});

test('Ask me first: the next card waits for a press, and pressing does not turn it back on; "Send my bests by themselves" does', async () => {
    const server = fakeServer();
    const page = await boot(server, AUTO);
    await page.advance(1000);
    await page.botRun({ ticks: 300 });
    assert.equal(server.submits.length, 1);
    press(page, '#result .board-auto button', /^Ask me first$/);
    assert.equal(page.stored('auto'), false);
    assert.match(q(page, '#result .board-auto').text, /Send my bests by themselves/);

    await page.botRun({ ticks: 300 });
    assert.equal(server.submits.length, 1, 'not sent');
    assert.equal(q(page, '#btn-submit').hidden, false);
    assert.match(q(page, '#result .result-congrats').text, /You'd place #4/);
    page.run('document.querySelector("#btn-submit").click()');
    await page.advance(30000);
    assert.equal(server.submits.length, 2);
    assert.equal(page.stored('auto'), false, 'a press does not flip "ask me first" back');

    await page.botRun({ ticks: 300 });
    press(page, '#result .board-auto button', /by themselves/);
    assert.equal(page.stored('auto'), true);
    await page.botRun({ ticks: 300 });
    assert.equal(server.submits.length, 3, 'by itself again');
    assert.deepEqual(page.errors, []);
});

test('"Not Dee?" changes the name for the next runs only', async () => {
    const server = fakeServer();
    const page = await boot(server, AUTO);
    await page.advance(1000);
    await page.botRun({ ticks: 300 });
    assert.equal(server.submits[0].name, 'Dee');
    press(page, '#result .board-auto button', /^Not Dee/);
    assert.match(q(page, '#result .name-form .name-label').text, /next runs/);
    assert.equal(page.eval('!!document.querySelector("#result .name-form input[type=url]")'), false, 'just the name');
    page.run('var f = document.querySelector("#result .name-form"); f.querySelector("input").value = "Test Pilot"; f.dispatchEvent(new Event("submit", { cancelable: true }));');
    await page.advance(100);
    assert.equal(page.stored('name'), 'Test Pilot');
    assert.equal(server.submits.length, 1, 'this run is not sent again');
    assert.equal(q(page, '#btn-submit').hidden, true);
    await page.advance(30000);
    await page.botRun({ ticks: 300 });
    assert.equal(server.submits[1].name, 'Test Pilot');
});

test('sent by itself, refused or held up: the card lands somewhere sensible without taking the focus', async () => {
    // the name refused: the field opens with the reason, unfocused
    let server = fakeServer({ submit: [{ status: 400, body: { ok: false, code: 'name', message: 'Please pick another name.' } }] });
    let page = await boot(server, AUTO);
    await page.advance(1000);
    await page.botRun({ ticks: 300 });
    await page.advance(1000);
    assert.match(q(page, '#result .result-congrats').text, /Not on the board yet/);
    assert.match(q(page, '#result .name-form .name-hint').text, /Please pick another name/);
    assert.equal(page.eval('document.activeElement.tagName'), 'BODY');

    // the link refused: the link field opens with the reason, unfocused
    server = fakeServer({ submit: [{ status: 400, body: { ok: false, code: 'link', message: 'That link is not allowed.' } }] });
    page = await boot(server, Object.assign({ 'hatdash.link': '"https://github.com/dee"' }, AUTO));
    await page.advance(1000);
    await page.botRun({ ticks: 300 });
    await page.advance(1000);
    assert.equal(page.eval('document.querySelector("#result .name-form details.name-more").hasAttribute("open")'), true);
    assert.match(page.eval('document.querySelectorAll("#result .name-form .name-hint")[1].textContent'), /That link is not allowed/);
    assert.equal(page.eval('document.activeElement.tagName'), 'BODY');

    // too many at once: the countdown, then once more by itself
    const RATE = { status: 429, body: { ok: false, code: 'rate', retryAfter: 5 } };
    server = fakeServer({ submit: [RATE] });
    page = await boot(server, AUTO);
    await page.advance(1000);
    await page.botRun({ ticks: 300 });
    await page.advance(1000);
    assert.match(q(page, '#result .submit-status').text, /Several runs went up from here.*Trying again in \d s/);
    await page.advance(6000);
    assert.equal(server.submits.length, 2);
    await page.advance(30000);
    assert.match(q(page, '#result .result-congrats').text, /On the board as Dee: #4/);

    // paused: says so, and the button is there for later
    server = fakeServer({ submit: [{ status: 503, body: { ok: false, code: 'paused' } }] });
    page = await boot(server, AUTO);
    await page.advance(1000);
    await page.botRun({ ticks: 300 });
    await page.advance(1000);
    assert.match(q(page, '#result .submit-status').text, /not taking runs right now/);
    assert.equal(q(page, '#btn-submit').hidden, false);
    assert.equal(page.eval('document.activeElement.tagName'), 'BODY');

    // offline: says so, and tries again by itself
    server = fakeServer({ submit: [{ error: true }] });
    page = await boot(server, AUTO);
    await page.advance(1000);
    await page.botRun({ ticks: 300 });
    await page.advance(1000);
    assert.match(q(page, '#result .submit-status').text, /could not be reached.*Trying again in/);
    await page.advance(60000);
    assert.equal(server.submits.length, 2);

    // a new run before the answer: the verdict comes as a note
    server = fakeServer();
    page = await boot(server, AUTO);
    await page.advance(1000);
    await page.botRun({ ticks: 300 });
    page.startRun();
    await page.advance(4000);
    assert.ok(page.toasts().some((t) => /#4 on the all-time/.test(t)), 'the verdict as a note');
    assert.deepEqual(page.errors, []);
});

test('a row of the player\'s own that is up but not yet published counts: a worse run is not offered', async () => {
    const server = fakeServer();
    const page = await boot(server, AUTO);
    await page.advance(1000);
    page.run('localStorage.setItem("hatdash.pendingRows", JSON.stringify([{ user: "Dee", score: 999990, seconds: 99, cat: "classic", day: null, at: Date.now() }]))');
    await page.botRun({ ticks: 300 });
    assert.equal(server.submits.length, 0, 'not sent by itself either');
    assert.equal(q(page, '#btn-submit').hidden, true);
    assert.equal(q(page, '#result .board-step'), null);
    assert.match(q(page, '#result-board').text, /Your best on the leaderboard is 999990 \(as Dee\)/);
});

test('a place in the top 10 throws confetti once (not with reduced motion); the rank is read from the verdict', async () => {
    const page = await boot(fakeServer({ verdict: FIRST }), AUTO);
    assert.deepEqual([
        'Verified. #4 on the all-time Classic board.', 'Verified. #12 on the all-time board and #1 on the daily course.',
        'Verified. #2 in the bot league.', 'Verified. Not a new best for you.', ''
    ].map((m) => page.eval('HatDash.boardRank(' + JSON.stringify(m) + ')')), [4, 1, 2, 0, 0]);
    await page.advance(1000);
    await page.botRun({ ticks: 300 });
    await page.advance(5000);
    assert.match(q(page, '#result .result-congrats').text, /#1$/);
    assert.equal(page.eval('document.querySelectorAll(".hd-confetti").length'), 1, 'confetti');
    await page.advance(4000);
    assert.equal(page.eval('document.querySelectorAll(".hd-confetti").length'), 0, 'gone after a few seconds');
    assert.deepEqual(page.errors, []);

    const calm = await boot(fakeServer({ verdict: FIRST }), AUTO, { reducedMotion: true });
    await calm.advance(1000);
    await calm.botRun({ ticks: 300 });
    await calm.advance(5000);
    assert.match(q(calm, '#result .result-congrats').text, /#1$/);
    assert.equal(calm.eval('document.querySelectorAll(".hd-confetti").length'), 0, 'reduced motion: none');

    // the top 10 the page lists gets confetti; a place below it does not
    const tenth = await boot(fakeServer({ verdict: FIRST.replace('#1 on', '#10 on') }), AUTO);
    await tenth.advance(1000);
    await tenth.botRun({ ticks: 300 });
    await tenth.advance(5000);
    assert.equal(tenth.eval('document.querySelectorAll(".hd-confetti").length'), 1, '#10: confetti');

    const eleventh = await boot(fakeServer({ verdict: FIRST.replace('#1 on', '#11 on') }), AUTO);
    await eleventh.advance(1000);
    await eleventh.botRun({ ticks: 300 });
    await eleventh.advance(5000);
    assert.equal(eleventh.eval('document.querySelectorAll(".hd-confetti").length'), 0, '#11: none');
});

test('no "edit" flag on the board: no hat or link editing anywhere, and /api/me is never asked', async () => {
    const server = fakeServer({ me: true });
    const page = await boot(server, AUTO);
    await page.advance(1000);
    await page.botRun({ ticks: 300 });
    await page.advance(30000);
    assert.match(q(page, '#result .result-congrats').text, /On the board as Dee/);
    assert.equal(q(page, '#result .me-edit'), null);
    assert.equal(shown(page, '#player-bar .player-edit'), false);
    assert.doesNotMatch(q(page, '#result .submit-next').text, /profile link/);
    assert.equal(server.me.length, 0);
    assert.deepEqual([...server.hosts].filter((h) => h != 'http://localhost:8777' && h != 'https://board.hat-dash.com'), [], 'no other host asked (the API and the published board only)');
});

test('"edit" on the board but no /api/me (an older server): editing hides itself and nothing breaks', async () => {
    const server = fakeServer({ edit: true });
    const page = await boot(server, AUTO);
    await page.advance(1000);
    assert.equal(shown(page, '#player-bar .player-edit'), true, 'offered at first');
    await page.botRun({ ticks: 300 });
    await page.advance(30000);
    assert.equal(server.me.length, 1, 'asked once');
    assert.equal(q(page, '#result .me-edit'), null, 'gone');
    assert.equal(shown(page, '#player-bar .player-edit'), false, 'and not offered again this visit');
    assert.match(q(page, '#result .submit-next').text, /^It's in\..*See it$/);
    assert.deepEqual(page.errors, []);
});

test('"edit" on the board: after a placed run the card says which hat the rows wear; another can be picked, and a link added', async () => {
    const server = fakeServer({ edit: true, me: true });
    const page = await boot(server, AUTO);
    await page.advance(1000);
    await page.botRun({ ticks: 300 });
    await page.advance(30000);
    assert.deepEqual(server.me[0], { deviceId: page.stored('device') }, 'a read first');
    assert.match(q(page, '#result .me-hat').text, /rarest hat its run earned/);
    assert.match(q(page, '#result .submit-next').text, /See itAdd a profile link$/, 'the link offer is on the "it\'s in" line');
    // pick a hat
    press(page, '#result .me-hat .link-btn', /Pick another/);
    assert.equal(q(page, '#result .me-pick').hidden, false);
    assert.equal(page.eval('document.querySelectorAll("#result .me-pick button").length'), 3, 'each run\'s rarest, and the two proven hats');
    page.run('document.querySelectorAll("#result .me-pick button")[2].click()');
    await page.advance(1000);
    assert.equal(server.me[1].hat, 'rubber-duck');
    assert.equal(page.stored('wear'), 'rubber-duck', 'remembered here');
    assert.match(q(page, '#result .me-hat').text, /Your rows wear the /);
    assert.match(q(page, '#result .me-status').text, /Saved/);
    assert.equal(page.eval('document.querySelectorAll("#result .me-pick button")[2].getAttribute("aria-pressed")'), 'true');
    // add a link from the "it's in" line
    press(page, '#result .submit-next button', /profile link/);
    assert.match(q(page, '#result .me-link-form .name-label').text, /^Profile link: GitHub/);
    page.run('var f = document.querySelector("#result .me-link-form"); f.querySelector("input").value = "evil.example/x"; f.dispatchEvent(new Event("submit", { cancelable: true }));');
    await page.advance(100);
    assert.equal(server.me.length, 2, 'a link the rule refuses is not sent');
    page.run('var f = document.querySelector("#result .me-link-form"); f.querySelector("input").value = "github.com/dee"; f.dispatchEvent(new Event("submit", { cancelable: true }));');
    await page.advance(1000);
    assert.equal(server.me[2].link, 'https://github.com/dee');
    assert.equal(page.stored('link'), 'https://github.com/dee', 'and sent with later runs');
    assert.match(q(page, '#result .me-link').text, /Your link: GitHub/);
    // remove it
    press(page, '#result .me-link button', /^Remove$/);
    await page.advance(1000);
    assert.equal(server.me[3].link, '');
    assert.equal(page.stored('link'), '');

    // the next placed run: the hat picked here is sent again if the server has another
    server.meState.hat = null;
    await page.botRun({ ticks: 900 });
    await page.advance(30000);
    assert.equal(server.me[server.me.length - 1].hat, 'rubber-duck');

    // from the bar under the game
    page.run('document.querySelector("#player-bar .player-edit").click()');
    await page.advance(1000);
    assert.ok(q(page, '.me-edit.me-bar'), 'the same, under the bar');
    assert.match(q(page, '.me-edit.me-bar .me-hat').text, /Your rows wear the /);
    assert.match(q(page, '.me-edit.me-bar .me-link').text, /Add a profile link/);
    page.run('document.querySelector("#player-bar .player-edit").click()');
    assert.equal(q(page, '.me-edit.me-bar'), null, 'and closed again');
    assert.deepEqual(page.errors, []);
});

test('nothing up from this browser yet (no-rows): the panel says so plainly', async () => {
    const server = fakeServer({ edit: true, me: true });
    server.meState = { rows: 0, name: '', hats: [], hat: null, link: '' };
    const page = await boot(server, PLAYER);
    await page.advance(1000);
    page.run('document.querySelector("#player-bar .player-edit").click()');
    await page.advance(1000);
    assert.match(q(page, '.me-edit.me-bar .me-status').text, /Nothing on the board from this browser yet/);
    assert.equal(q(page, '.me-edit.me-bar .me-pick').hidden, true);
    assert.deepEqual(page.errors, []);
});
