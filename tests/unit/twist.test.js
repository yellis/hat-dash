/*
 * Today's twist (play/js/hatdash.js dailyTwist / paintTwist): one of the
 * twists (Crescendo, Chaos, Moon unicorn, Nine lives), picked from the UTC
 * date so it is the same for everybody, never the same two days running,
 * played on top of Arcade with a board of its own, and every twist still
 * there under More choices any day.
 *
 *     node tests/unit/twist.test.js
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { bootPage } = require('../lib/page.js');

const TWISTS = ['chaos', 'crescendo', 'moon', 'nine-lives'];
const twist = (page, day) => page.eval('HatDash.dailyTwist(' + JSON.stringify(day) + ')');

test('the twist is picked from the date: the same on every page that day, never two days running', async () => {
    const a = await bootPage('/play/');
    const b = await bootPage('/play/?classic', { now: Date.UTC(2026, 0, 15, 23, 50) });
    b.run('for (var i = 0; i < 1000; i++) Math.random();');
    assert.deepEqual(twist(b, '2026-01-15'), twist(a, '2026-01-15'));
    assert.equal(a.eval('HatDash.dailyTwist().id'), twist(a, '2026-01-15').id, 'no day given means today (UTC)');
    const seen = new Set();
    let prev = twist(a, '2026-02-28').id;
    for (let d = 1; d <= 31; d++) {
        const t = twist(a, '2026-03-' + String(d).padStart(2, '0'));
        assert.ok(TWISTS.indexOf(t.id) >= 0, t.id);
        assert.notEqual(t.id, prev, 'not the same as the day before (' + d + ' March)');
        seen.add(t.id);
        prev = t.id;
    }
    assert.equal(seen.size, 4, 'a month shows every twist');
});

test('Arcade shows today\'s twist with a link that plays it on top of Arcade, and when it changes', async () => {
    const page = await bootPage('/play/');
    const t = twist(page, '2026-01-15');
    const box = page.$('#twist');
    assert.equal(box.hidden, false);
    assert.match(box.textContent, new RegExp('Today\'s twist: ' + t.name));
    assert.match(box.textContent, /a new twist in 12 h 0 min/);
    assert.match(box.title, /midnight UTC/, 'the fine print is in the tooltip');
    const link = box.querySelector('a');
    assert.equal(link.getAttribute('href'), '/play/?mods=' + [t.id, 'relaxed'].sort().join(','));
    assert.equal(t.url, link.getAttribute('href'));

    const classic = await bootPage('/play/?classic');
    assert.equal(classic.$('#twist').hidden, true, 'Classic has no twist');

    const on = await bootPage(link.getAttribute('href'));
    assert.match(on.$('#twist').textContent, /you are playing it/);
    assert.equal(on.$('#twist').querySelector('a'), null);
    assert.deepEqual(on.eval('HatDash.gameplayMods()'), [t.id, 'relaxed'].sort(), 'Arcade plus the twist: a board of its own');
    assert.deepEqual(on.errors, []);
});

test('every twist is under More choices any day, on top of Arcade', async () => {
    const page = await bootPage('/play/');
    for (const id of TWISTS) {
        const a = page.$$('#more-choices a').find((x) => (x.getAttribute('href') || '').indexOf(id) >= 0);
        assert.ok(a, id + ' is under More choices');
        assert.equal(a.getAttribute('href'), '/play/?mods=' + [id, 'relaxed'].sort().join(','));
    }
    // playing one: it is the current rule, and Arcade on its own is not
    const moon = await bootPage('/play/?mods=moon,relaxed');
    const cur = moon.$$('#difficulty a[aria-current="true"]').map((x) => x.textContent);
    assert.deepEqual(cur, ['Moon unicorn']);
});

test('the time to midnight UTC counts down', async () => {
    const page = await bootPage('/play/', { now: Date.UTC(2026, 0, 15, 22, 15) });
    assert.match(page.$('#twist').textContent, /in 1 h 45 min/);
});
