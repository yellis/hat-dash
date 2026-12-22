/*
 * Modes and seeds on the play page (play/js/hatdash.js): ?daily, ?seed=,
 * a damaged ?race= link, and ?api= (which must only ever point at the same
 * site). The daily seed must be the one the leaderboard's referee uses
 * (tools/leaderboard.js), or every daily run lands on the wrong board.
 *
 *     node tests/unit/modes-seeds.test.js
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const page_ = require('../lib/page.js');
// These tests are about the page's own logic, without the hosted leaderboard
// that play/js/config.js switches on for the site (hosted mode hands out the
// daily course itself and moves the board): take those two lines out again.
const WITHOUT_HOSTED = 'delete HatDash.config.api; delete HatDash.config.leaderboardUrl;';
function bootPage(url, opts) {
    return page_.bootPage(url, Object.assign({ afterScript: { 'play/js/config.js': WITHOUT_HOSTED } }, opts || {}));
}
const leaderboard = require('../../tools/leaderboard.js');

// FNV-1a, written out again here so a change to either copy is noticed
function fnv1a(s) {
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
}

const DAY = '2026-01-15';
const NOW = Date.UTC(2026, 0, 15, 12);

test('?daily: the course is FNV-1a of "hat-dash-daily-YYYY-MM-DD" for the UTC day', async () => {
    const page = await bootPage('/play/?daily', { now: NOW });
    const expected = fnv1a('hat-dash-daily-' + DAY);
    assert.equal(page.eval('HatDash.mode.type'), 'daily');
    assert.equal(page.eval('HatDash.mode.day'), DAY);
    assert.equal(page.eval('HatDash.mode.seed'), expected);
    assert.equal(page.eval('HatDash.dailySeed("' + DAY + '")'), expected);
    assert.equal(page.eval('HatDash.dailySeed()'), expected, 'no argument: today');
    // a run really is on that course
    page.startRun();
    assert.equal(page.runner.seed, expected);
});

test('the page and the referee agree on the daily seed, every day of a year', async () => {
    const page = await bootPage('/play/?plain', { now: NOW });
    const days = [];
    for (let t = Date.UTC(2026, 0, 1); t < Date.UTC(2027, 0, 1); t += 86400000) days.push(new Date(t).toISOString().slice(0, 10));
    const pageSeeds = page.eval(JSON.stringify(days) + '.map(function (d) { return HatDash.dailySeed(d); })');
    days.forEach((d, i) => {
        assert.equal(pageSeeds[i], leaderboard.dailySeed(d), 'daily seed for ' + d);
        assert.equal(pageSeeds[i], fnv1a('hat-dash-daily-' + d));
    });
});

test('the daily day is the UTC day: just before midnight UTC in Israel is still the UTC day', async () => {
    // 23:30 UTC on the 15th is 01:30 on the 16th in Israel: the course is the 15th's
    const page = await bootPage('/play/?daily', { now: Date.UTC(2026, 0, 15, 23, 30) });
    assert.equal(page.eval('HatDash.mode.day'), '2026-01-15');
});

test('a daily page left open past midnight UTC plays the new day on the next run', async () => {
    const page = await bootPage('/play/?daily', { now: Date.UTC(2026, 0, 15, 23, 59) });
    page.clock.now = Date.UTC(2026, 0, 16, 0, 1);
    page.startRun();
    assert.equal(page.runner.seed, fnv1a('hat-dash-daily-2026-01-16'));
    assert.equal(page.eval('HatDash.mode.day'), '2026-01-16');
});

test('?seed=abc is a base-36 course; any other text is hashed', async () => {
    const a = await bootPage('/play/?seed=abc');
    assert.equal(a.eval('HatDash.mode.type'), 'seed');
    assert.equal(a.eval('HatDash.mode.seed'), parseInt('abc', 36));
    a.startRun();
    assert.equal(a.runner.seed, parseInt('abc', 36));

    const b = await bootPage('/play/?seed=' + encodeURIComponent('Hello World'));
    assert.equal(b.eval('HatDash.mode.seed'), fnv1a('Hello World'));
});

test('a bare page plays a random course; the harness seeds Math.random, so it is the same every time', async () => {
    const a = await bootPage('/play/');
    assert.equal(a.eval('HatDash.mode.type'), 'random');
    a.startRun();
    const b = await bootPage('/play/');
    b.startRun();
    assert.equal(a.runner.seed, b.runner.seed);
});

test('a damaged ?race= link sets HatDash.badRaceLink, says so, and plays an ordinary course', async () => {
    const page = await bootPage('/play/?race=' + encodeURIComponent('HD1:abc:508:86:0::259J65'));
    assert.equal(page.eval('HatDash.badRaceLink'), true);
    assert.equal(page.eval('HatDash.mode.type'), 'random');
    assert.match(page.toasts().join(' '), /race link is damaged/);
    assert.equal(page.eval('!!Runner.instance_'), true);
});

test('a good ?race= link is a race on the code\'s course, and no badRaceLink', async () => {
    const code = 'HD1:imuw3v:508:86:0::259J65J63J58J35J';
    const page = await bootPage('/play/?race=' + encodeURIComponent(code));
    assert.equal(page.eval('HatDash.badRaceLink'), undefined);
    assert.equal(page.eval('HatDash.mode.type'), 'race');
    assert.equal(page.eval('HatDash.mode.seed'), parseInt('imuw3v', 36));
    assert.equal(page.eval('HatDash.mode.target'), 86);
});

test('a keyboard ghost on a touch screen is a race for fun only', async () => {
    const page = await bootPage('/play/?race=' + encodeURIComponent('HD1:imuw3v:508:86:0::259J65J63J58J35J'), { touch: true });
    assert.equal(page.eval('HatDash.mode.mismatch'), true);
    assert.equal(page.eval('HatDash.mode.target'), null);
    // the course is the ghost's: keyboard (low pennants), even on a touch screen
    assert.equal(page.eval('Runner.touchMode'), false);
});

test('?api= accepts only a path on the same site', async () => {
    const ok = await bootPage('/play/?api=/api');
    assert.equal(ok.eval('HatDash.config.apiUrl'), '/api');
    assert.equal(ok.eval('HatDash.config.leaderboardUrl'), '/api/scores');

    const refused = ['//2130706433', '//evil.example/api', 'https://evil.example/api', 'http://localhost:8777/api',
        '/api/../x', '/a.b', 'api', '/api?x=1', '/\\evil.example', ' /api', '/%2F/evil.example'];
    for (const v of refused) {
        const page = await bootPage('/play/?api=' + encodeURIComponent(v));
        assert.equal(page.eval('HatDash.config.apiUrl'), null, '?api=' + v + ' must be refused');
        assert.equal(page.eval('HatDash.config.leaderboardUrl'), '../leaderboard/scores.json', '?api=' + v + ' must not move the board');
    }
});
