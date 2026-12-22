/*
 * Hosted mode, after "Put it on the board" (play/js/hatdash.js, hosted branch of
 * the result card): the card shows where the run is (Sent, Received, Checked by
 * the referee, On the public board), the name field is compact (its button
 * beside the name, the profile link folded away), and a verified run that
 * placed shows on this page's board at once, marked pending, until the
 * published board file has it. Also: the page holds the game's space while it
 * loads (play/js/boot.js) and lets go once the game is ready.
 *
 *     node tests/unit/hosted-submit-states.test.js
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { bootPage } = require('../lib/page.js');

const API = 'http://localhost:8777/api';
const PLACED = 'Verified: 120 points in 9 seconds (8 jumps). #4 on the all-time Classic board. The board on the site updates within about 10 minutes.';

function fakeServer(opts) {
    opts = opts || {};
    const s = { seed: 7000, submits: [], results: 0, published: [] };
    s.fetch = (href, init) => {
        const u = new URL(href);
        if (href.startsWith(API + '/course')) {
            return { body: { ok: true, maxAgeMs: 90000, token: { v: 1, seed: ++s.seed, issuedAt: 1, mode: 'random', day: '', ev: 1, sig: 'sig' + s.seed } } };
        }
        if (href === API + '/submit') {
            s.submits.push(JSON.parse(init.body));
            return { status: 202, body: { ok: true, status: 'received', receipt: '0123456789abcdef0123', message: 'Received. The referee is playing your run back now.' } };
        }
        if (href.startsWith(API + '/result/')) {
            s.results++;
            return { body: { status: 'done', ok: opts.ok !== false, code: opts.code, message: opts.verdict || PLACED } };
        }
        if (/scores\.json$/.test(u.pathname)) {
            return {
                body: {
                    limits: { top: 50, daily: 25, minScore: 0 }, submits: true, tokens: true, links: true, dailySeeds: {}, daily: {},
                    top: {
                        classic: [
                            { user: 'Ann', score: 999999, seconds: 9, id: 'a1' },
                            { user: 'Bob', score: 999998, seconds: 9, id: 'b1' },
                            { user: 'Cy', score: 999997, seconds: 9, id: 'c1' }
                        ].concat(s.published)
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
        afterScript: {
            'play/js/boot.js': 'window.__heldAtFirst = document.documentElement.classList.contains("hd-loading");',
            'play/js/config.js': 'HatDash.config.api = ' + JSON.stringify(API) + ';'
        }
    });
    page.run('window.prompt = function () { throw new Error("window.prompt was called"); };');
    return page;
}
const q = (page, sel) => page.eval('(function (e) { return e ? { text: e.textContent, hidden: !!e.hidden, cls: e.className } : null; })(document.querySelector(' + JSON.stringify(sel) + '))');
const steps = (page) => page.eval('Array.prototype.map.call(document.querySelectorAll("#result .submit-steps li"), function (li) { return li.className.replace("step-", "") + ":" + li.textContent; })');
const board = (page) => page.eval('Array.prototype.map.call(document.querySelectorAll("#leaderboard ol")[0].children, function (li) { return li.textContent.trim(); })');

test('the page holds the game\'s space while it loads, and lets go once the game is ready', async () => {
    const page = await boot(fakeServer());
    assert.equal(page.eval('window.__heldAtFirst'), true, 'js/boot.js holds the space from the first script');
    assert.equal(page.eval('document.documentElement.classList.contains("hd-loading")'), false, 'ready: the hold is off');
    assert.equal(page.eval('document.documentElement.classList.contains("hd-pre-big")'), false);
    assert.ok(q(page, '#messageBox .js-loading'), 'a "Loading the game" line for the wait');
    assert.equal(page.eval('document.querySelectorAll("#player-bar").length'), 1, 'the bar fills the line held for it, no second one');
    assert.equal(page.eval('document.querySelector("#player-bar").nextElementSibling.id'), 'btn-options', 'under the game, just above the options');
    assert.match(q(page, '#player-bar .ranked-toggle').text, /Ranked: on/);
    assert.deepEqual(page.errors, []);
});

test('no name yet: the card\'s field is compact, its button beside the name, the profile link folded away', async () => {
    const page = await boot(fakeServer());
    await page.advance(1000);
    await page.botRun({ ticks: 300 });
    assert.ok(q(page, '#result .board-step .name-form.name-compact'), 'the field is in the board step');
    assert.equal(page.eval('document.querySelector("#result .name-form button[type=submit]").parentNode === document.querySelector("#result .name-form input").parentNode'), true,
        'Put it on the board sits on the name\'s own row');
    assert.match(page.eval('document.querySelector("#result .name-form button[type=submit]").textContent'), /Put it on the board/);
    assert.equal(page.eval('document.querySelector("#result .name-form details.name-more").hasAttribute("open")'), false, 'no link saved: folded');
    assert.ok(page.eval('!!document.querySelector("#result .name-form details.name-more input[type=url]")'));
    // a bad link opens the fold to say why
    page.run('var f = document.querySelector("#result .name-form"); var i = f.querySelectorAll("input"); i[0].value = "Ann Lee"; i[1].value = "evil.com/x"; f.dispatchEvent(new Event("submit", { cancelable: true }));');
    await page.advance(100);
    assert.equal(page.eval('document.querySelector("#result .name-form details.name-more").hasAttribute("open")'), true);
    assert.deepEqual(page.errors, []);
});

test('sent, received, being checked, verified: each step shows, and a placed run is on this page\'s board at once, marked pending', async () => {
    const server = fakeServer();
    const page = await boot(server, { 'hatdash.name': '"Dee"' });
    await page.advance(1000);
    const run = await page.botRun({ ticks: 300 });
    page.run('document.querySelector("#btn-submit").click()');
    await page.advance(200);
    assert.equal(server.submits.length, 1);
    assert.equal(server.results, 0, 'no verdict yet');
    assert.deepEqual(steps(page), ['done:Sent', 'done:Received', 'now:Checked by the referee…', 'todo:On the public board']);
    assert.match(q(page, '#result .submit-status').text, /Received\. The referee is playing your run back now/);
    assert.equal(q(page, '#result .submit-next'), null);

    await page.advance(30000);
    assert.deepEqual(steps(page), ['done:Sent', 'done:Received', 'done:Checked by the referee', 'soon:On the public board within ~10 min']);
    assert.match(q(page, '#result .submit-status').text, /#4 on the all-time Classic board/);
    assert.match(q(page, '#result .submit-next').text, /^It's in. Your row is on this page's leaderboard now, marked "pending". See it$/);
    const rows = board(page);
    assert.match(rows[3], new RegExp('^Dee ' + run.score + ' in .*pending'), 'the player\'s row, fourth, pending');
    assert.equal(page.eval('document.querySelectorAll("#leaderboard .board-pending").length'), 1);
    assert.ok(page.stored('pendingRows').length === 1, 'kept for a reload');

    // the published board catches up: the row is the real one, no longer pending
    server.published.push({ user: 'Dee', score: run.score, seconds: 9, id: 'd1' });
    await page.advance(11 * 60000);
    assert.equal(page.eval('document.querySelectorAll("#leaderboard .board-pending").length'), 0);
    assert.match(board(page)[3], new RegExp('^Dee ' + run.score));
    assert.deepEqual(page.errors, []);
});

test('verified but not a new best: no pending row; a refused run says so in the steps', async () => {
    const server = fakeServer({ verdict: 'Verified: 120 points in 9 seconds (8 jumps). Not a new best for you, so the boards stay as they are. The board on the site updates within about 10 minutes.' });
    const page = await boot(server, { 'hatdash.name': '"Dee"' });
    await page.advance(1000);
    await page.botRun({ ticks: 300 });
    page.run('document.querySelector("#btn-submit").click()');
    await page.advance(30000);
    assert.deepEqual(steps(page), ['done:Sent', 'done:Received', 'done:Checked by the referee', 'skip:On the public board']);
    assert.equal(q(page, '#result .submit-next'), null);
    assert.equal(page.eval('document.querySelectorAll("#leaderboard .board-pending").length'), 0);

    const bad = fakeServer({ ok: false, code: 'rejected', verdict: 'The referee played your run back and it does not hold up: a jump that never happened.' });
    const page2 = await boot(bad, { 'hatdash.name': '"Dee"' });
    await page2.advance(1000);
    await page2.botRun({ ticks: 300 });
    page2.run('document.querySelector("#btn-submit").click()');
    await page2.advance(30000);
    assert.deepEqual(steps(page2), ['done:Sent', 'done:Received', 'bad:Did not hold up', 'todo:On the public board']);
    assert.match(q(page2, '#result .submit-status').cls, /submit-bad/);
});
