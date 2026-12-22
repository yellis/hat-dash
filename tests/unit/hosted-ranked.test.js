/*
 * Hosted mode on the play page (play/js/hosted.js, the hosted branch of the
 * result card in play/js/hatdash.js): Ranked starts on (unless the player
 * switched it off, or scores.json says rankedDefault: false), an unranked run
 * is offered "Play ranked", a ranked run that makes the board goes up in one
 * click or asks for the name (and an optional profile link, with Import name)
 * in the card, never in a browser prompt; typing in that field does not play
 * the game; a refusal says plainly why and a busy board is retried by itself.
 *
 *     node tests/unit/hosted-ranked.test.js
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { bootPage } = require('../lib/page.js');

const API = 'http://localhost:8777/api';

/** a fake hosted server: course tokens, submits, results, and the published board */
function fakeServer(opts) {
    opts = opts || {};
    const s = { course: 0, submits: [], seed: 7000, imports: [] };
    s.fetch = (href, init) => {
        const u = new URL(href);
        if (href.startsWith(API + '/course')) {
            s.course++;
            return { body: { ok: true, maxAgeMs: 90000, token: { v: 1, seed: ++s.seed, issuedAt: 1, mode: 'random', day: '', ev: 1, sig: 'sig' + s.seed } } };
        }
        if (href === API + '/submit') {
            const body = JSON.parse(init.body);
            s.submits.push(body);
            const busy = opts.busy && opts.busy[s.submits.length - 1];
            if (busy) return busy;
            if (opts.refuse) return { status: 400, body: { ok: false, code: opts.refuse.code, message: opts.refuse.message } };
            return { status: 202, body: { ok: true, status: 'received', receipt: '0123456789abcdef0123', message: 'Received.' } };
        }
        if (u.origin == 'https://api.github.com' || u.origin == 'https://api.stackexchange.com') {
            s.imports.push(href);
            return opts.profiles && opts.profiles[href] || { status: 404, body: {} };
        }
        if (href.startsWith(API + '/result/')) return { body: { status: 'done', ok: true, message: 'Verified.' } };
        if (/scores\.json$/.test(u.pathname)) {
            return {
                body: {
                    limits: { top: 50, daily: 25, minScore: opts.minScore || 0 }, submits: true, tokens: true, links: true, dailySeeds: {}, daily: {},
                    rankedDefault: opts.rankedDefault !== false,
                    top: {
                        classic: [
                            { user: 'Ann', link: 'https://github.com/ann', score: 999999, seconds: 9, id: 'a1' },
                            { user: 'Bob', link: 'https://evil.example/github.com/bob', score: 999998, seconds: 9, id: 'b1' },
                            { user: 'Cy', link: 'https://github.com/cy/', score: 999997, seconds: 9, id: 'c1' }
                        ]
                    }
                }
            };
        }
        return null;
    };
    return s;
}

async function boot(server, storage) {
    const page = await bootPage('/play/?classic', {
        storage: storage || {},
        fetch: server.fetch,
        afterScript: { 'play/js/config.js': 'HatDash.config.api = ' + JSON.stringify(API) + ';' }
    });
    page.run('window.prompt = function () { throw new Error("window.prompt was called"); };');
    return page;
}
const q = (page, sel) => page.eval('(function (e) { return e ? { text: e.textContent, hidden: !!e.hidden } : null; })(document.querySelector(' + JSON.stringify(sel) + '))');

const OFF = { 'hatdash.ranked': false };
const BUSY = { status: 503, body: { ok: false, code: 'busy', message: 'The leaderboard is busy. Try Submit again in a minute.', retryAfter: 5 } };
const RATE = { status: 429, body: { ok: false, code: 'rate', message: 'Slow down a little, please.', retryAfter: 5 } };

test('Ranked starts on: a course is fetched at load, and the bar above the game asks for a name', async () => {
    const server = fakeServer();
    const page = await boot(server);
    assert.equal(page.eval('HatDash.hosted.enabled'), true);
    await page.advance(1000);
    assert.equal(page.eval('HatDash.hosted.state().ranked'), true);
    assert.equal(server.course, 1, 'one course at hand');
    assert.match(q(page, '#player-bar .ranked-toggle').text, /Ranked: on/);
    assert.match(q(page, '#player-bar .player-change').text, /Pick your leaderboard name/);
    assert.equal(page.stored('ranked'), undefined, 'the default is not saved as a choice');
    assert.deepEqual(page.errors, []);
});

test('rankedDefault false (a busy day): a player who never chose plays unranked and stops asking for courses', async () => {
    const server = fakeServer({ rankedDefault: false });
    const page = await boot(server);
    await page.advance(1000);
    assert.equal(page.eval('HatDash.hosted.state().ranked'), false);
    const atLoad = server.course;
    assert.ok(atLoad <= 1, 'at most the one asked for before the board said so');
    await page.advance(5 * 60000);
    await page.botRun({ ticks: 300 });
    await page.advance(60000);
    assert.equal(server.course, atLoad, 'no more courses');
    assert.ok(q(page, '#result .ranked-offer'), 'Play ranked is offered instead');
});

test('switched off by the player: no course at all, and an unranked run is offered Play ranked; the next run is on a course from the server; the name is asked in the card', async () => {
    const server = fakeServer();
    const page = await boot(server, OFF);
    await page.advance(30000);
    assert.equal(server.course, 0, 'no course token for casual play');
    assert.match(q(page, '#player-bar .ranked-toggle').text, /Ranked: off/);
    await page.botRun({ ticks: 300 });
    const offer = q(page, '#result .ranked-offer');
    assert.ok(offer, 'the offer is on the card');
    assert.match(offer.text, /That would have been #4 on the leaderboard/);
    assert.equal(q(page, '#btn-submit').hidden, true);

    // Play ranked: Ranked on, a course fetched, a new run started on it
    page.run('document.querySelector(".ranked-offer .btn-primary").click()');
    await page.advance(500);
    assert.equal(server.course >= 1, true);
    assert.equal(page.eval('HatDash.hosted.state().ranked'), true);
    assert.equal(page.stored('ranked'), true);
    assert.equal(q(page, '#result .ranked-offer'), null, 'the offer is gone');

    const course = server.seed;
    const run = await page.botRun({ keep: true, ticks: 300 });
    assert.equal(run.seed, course, 'played on the server\'s course');
    assert.match(q(page, '#result .board-step .result-congrats').text, /You'd place #4 on the leaderboard/);
    assert.ok(q(page, '#result .board-step .name-form'), 'the name field is in the card');
    assert.match(page.eval('document.querySelector("#result .name-form button[type=submit]").textContent'), /Put it on the board/);
    assert.equal(page.eval('document.activeElement.tagName'), 'BODY', 'not focused at once: Space still means Play again');

    // typing in the field never plays the game
    page.run('document.querySelector("#result .name-form input").focus()');
    const input = page.eval('document.activeElement.id');
    assert.match(input, /^hd-name-/);
    await page.type('  ');
    page.key('ArrowUp');
    page.key('Space');
    await page.advance(1000);
    assert.equal(page.eval('Runner.instance_.crashed'), true, 'no new run started from the name field');

    // a bad name is explained before anything is sent
    page.run('var f = document.querySelector("#result .name-form"); f.querySelector("input").value = "admin"; f.dispatchEvent(new Event("submit", { cancelable: true }));');
    await page.advance(100);
    assert.equal(server.submits.length, 0);
    assert.match(q(page, '#result .name-form .name-hint').text, /pick another name/);
    // so is a bad link
    page.run('var f = document.querySelector("#result .name-form"); var i = f.querySelectorAll("input"); i[0].value = "Ann Lee"; i[1].value = "evil.com/github.com/x"; f.dispatchEvent(new Event("submit", { cancelable: true }));');
    await page.advance(100);
    assert.equal(server.submits.length, 0);
    assert.match(page.eval('document.querySelectorAll("#result .name-form .name-hint")[1].textContent'), /GitHub,.*LinkedIn,.*Stack Overflow or Stack Exchange/);

    // a good name and link: sent, saved, shown at the top, and the card says what happened
    page.run('var f = document.querySelector("#result .name-form"); var i = f.querySelectorAll("input"); i[1].value = "http://github.com/ann-lee/?tab=1"; f.dispatchEvent(new Event("submit", { cancelable: true }));');
    await page.advance(30000);
    assert.equal(server.submits.length, 1);
    assert.equal(server.submits[0].name, 'Ann Lee');
    assert.equal(server.submits[0].link, 'https://github.com/ann-lee', 'the link is sent rebuilt');
    assert.equal(page.stored('name'), 'Ann Lee');
    assert.equal(page.stored('raceName'), 'Ann Lee', 'challenge links take the name too');
    assert.equal(q(page, '#result .name-form'), null);
    assert.equal(q(page, '#btn-submit').hidden, true, 'submitted');
    assert.match(q(page, '#result .submit-status').text, /Verified/);
    assert.match(q(page, '#player-bar .player-name').text, /Ann Lee/);
    assert.deepEqual(page.errors, []);
});

test('with a saved name, a ranked run goes up as that name in one click', async () => {
    const server = fakeServer();
    const page = await boot(server, { 'hatdash.name': '"Dee"' });
    await page.advance(1000);
    const course = server.seed;
    const run = await page.botRun({ ticks: 300 });
    assert.equal(run.seed, course, 'played on the course fetched at load');
    assert.equal(q(page, '#result .name-form'), null, 'no field: the name is known');
    assert.match(q(page, '#btn-submit').text, /Put it on the board as Dee/);
    assert.match(q(page, '#result .board-who').text, /Not Dee\?/);
    page.run('document.querySelector("#btn-submit").click()');
    await page.advance(30000);
    assert.equal(server.submits.length, 1);
    assert.equal(server.submits[0].name, 'Dee');
    assert.equal('link' in server.submits[0], false, 'no link given, none sent');
    assert.match(q(page, '#result .submit-status').text, /Verified/);
});

test('already on the board with a better run under the saved name: the card says so instead of offering', async () => {
    const server = fakeServer();
    const page = await boot(server, { 'hatdash.name': '"ann"' });
    await page.advance(1000);
    await page.botRun({ ticks: 300 });
    assert.equal(q(page, '#btn-submit').hidden, true);
    assert.equal(q(page, '#result .board-step'), null);
    assert.match(q(page, '#result-board').text, /Your best on the leaderboard is 999999 \(as ann\)/);
});

test('runs that miss the board, with no name yet: "Pick your leaderboard name now" once a visit, not every time', async () => {
    const server = fakeServer({ minScore: 10000000 });
    const page = await boot(server, { 'hatdash.games': '3' });
    await page.advance(1000);
    let shown = 0;
    for (let i = 0; i < 3; i++) {
        await page.botRun({ ticks: 300 });
        assert.equal(q(page, '#btn-submit').hidden, true, 'a miss offers no button');
        if (/Pick your leaderboard name now/.test(q(page, '#result-board').text)) shown++;
    }
    assert.equal(shown, 1);
});

test('a name the server refuses opens the field again with its message', async () => {
    const server = fakeServer({ refuse: { code: 'name', message: 'Please pick another name.' } });
    const page = await boot(server, { 'hatdash.name': '"Dee"' });
    await page.advance(1000);
    await page.botRun({ ticks: 300 });
    page.run('document.querySelector("#btn-submit").click()');
    await page.advance(1000);
    assert.ok(q(page, '#result .name-form'), 'the field is back');
    assert.match(q(page, '#result .name-form .name-hint').text, /Please pick another name/);
});

test('a busy leaderboard: the card says so and tries again by itself after the server\'s wait', async () => {
    const server = fakeServer({ busy: [BUSY] });
    const page = await boot(server, { 'hatdash.name': '"Dee"' });
    await page.advance(1000);
    await page.botRun({ ticks: 300 });
    page.run('document.querySelector("#btn-submit").click()');
    await page.advance(1000);
    assert.equal(server.submits.length, 1);
    const st = q(page, '#result .submit-status');
    assert.match(st.text, /busy refereeing other runs\. Trying again in \d s/);
    assert.equal(q(page, '#btn-submit').hidden, true, 'no second button while it waits');
    await page.advance(6000);
    assert.equal(server.submits.length, 2, 'sent again by itself');
    await page.advance(30000);
    assert.match(q(page, '#result .submit-status').text, /Verified/);
    assert.deepEqual(page.errors, []);
});

test('too many runs in a short time, twice: the reason stays on the card with Try again', async () => {
    const server = fakeServer({ busy: [RATE, RATE] });
    const page = await boot(server, { 'hatdash.name': '"Dee"' });
    await page.advance(1000);
    await page.botRun({ ticks: 300 });
    page.run('document.querySelector("#btn-submit").click()');
    await page.advance(8000);
    assert.equal(server.submits.length, 2);
    assert.match(q(page, '#result .submit-status').text, /Several runs went up from here in a short time.*Try again/);
    page.run('document.querySelector("#result .submit-status button").click()');
    await page.advance(30000);
    assert.equal(server.submits.length, 3);
    assert.match(q(page, '#result .submit-status').text, /Verified/);
});

test('no connection: the card says the leaderboard could not be reached', async () => {
    const server = fakeServer({ busy: [{ error: true }, { error: true }] });
    const page = await boot(server, { 'hatdash.name': '"Dee"' });
    await page.advance(1000);
    await page.botRun({ ticks: 300 });
    page.run('document.querySelector("#btn-submit").click()');
    await page.advance(1000);
    assert.match(q(page, '#result .submit-status').text, /could not be reached.*Trying again in/);
});

test('Import name fills the name from a GitHub or Stack Exchange profile, fitted to the board\'s rule', async () => {
    const server = fakeServer({
        profiles: {
            'https://api.github.com/users/ann-lee': { body: { login: 'ann-lee', name: 'Ann Lee 🦄' } },
            'https://api.stackexchange.com/2.3/users/12345?site=stackoverflow.com': { body: { items: [{ display_name: 'Bob &amp; Co&#39;s' }] } }
        }
    });
    const page = await boot(server);
    page.run('document.querySelector("#player-bar .player-change").click()');
    const fill = (link) => page.run('var f = document.querySelector(".name-form"); f.querySelectorAll("input")[1].value = ' + JSON.stringify(link) + '; f.querySelector(".name-import").click();');
    fill('github.com/ann-lee');
    await page.advance(100);
    assert.equal(page.eval('document.querySelector(".name-form input").value'), 'Ann Lee');
    assert.match(q(page, '.name-form .name-hint').text, /From your GitHub profile/);
    fill('https://stackoverflow.com/users/12345/bob');
    await page.advance(100);
    assert.equal(page.eval('document.querySelector(".name-form input").value'), "Bob Co's");
    fill('linkedin.com/in/carla-diaz-0a1b2c3');
    await page.advance(100);
    assert.equal(page.eval('document.querySelector(".name-form input").value'), 'Carla Diaz');
    assert.equal(server.imports.length, 2, 'LinkedIn is read from the link itself');
    fill('evil.example/x');
    await page.advance(100);
    assert.match(page.eval('document.querySelectorAll(".name-form .name-hint")[1].textContent'), /Only a GitHub/);
    assert.equal(server.imports.length, 2, 'nothing asked for a link the rule refuses');
    assert.equal(page.eval('HatDash.hosted.fitName("Maria Anna Theresa Smith")'), 'Maria Smith');
    assert.equal(page.eval('HatDash.hosted.fitName("Maximilian Alexander von Habsburg-Lothringen")'), 'Maximilian Alexander');
    assert.equal(page.eval('HatDash.hosted.fitName("<b>")'), '');
    assert.deepEqual(page.errors, []);
});

test('the board shows a profile link only in its rebuilt form, nofollow, in a new tab', async () => {
    const server = fakeServer();
    const page = await boot(server);
    const links = page.eval('Array.prototype.map.call(document.querySelectorAll("#leaderboard .board-link"), function (a) { return { href: a.getAttribute("href"), rel: a.getAttribute("rel"), target: a.getAttribute("target"), text: a.textContent }; })');
    assert.deepEqual(links, [{ href: 'https://github.com/ann', rel: 'nofollow ugc noopener noreferrer', target: '_blank', text: 'GitHub' }]);
});

test('Not now hides the offer; the switch above the game turns Ranked on and off', async () => {
    const server = fakeServer();
    const page = await boot(server, OFF);
    await page.botRun({ ticks: 300 });
    page.run('document.querySelector(".ranked-offer .link-btn").click()');
    assert.equal(q(page, '#result .ranked-offer'), null);
    await page.botRun({ ticks: 300 });
    assert.equal(q(page, '#result .ranked-offer'), null, 'not again in this visit');
    page.run('document.querySelector("#player-bar .ranked-toggle").click()');
    await page.advance(500);
    assert.equal(page.stored('ranked'), true);
    assert.equal(server.course >= 1, true);
    page.run('document.querySelector("#player-bar .ranked-toggle").click()');
    assert.equal(page.stored('ranked'), false);
});
