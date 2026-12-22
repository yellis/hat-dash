/*
 * Sharing (play/js/share.js): the replay reference on a card, the link a
 * share carries (the ?race= challenge when it is short enough, the plain
 * game link in the same mode otherwise), the share text, daily numbering
 * (16 December 2020 is daily #1), and the stamp on a cheated or sandbox card,
 * which must never carry a replay reference.
 *
 * The functions that build links and texts are private to share.js; it
 * exports them for tests as HatDash.share._test (one line at its end).
 *
 *     node tests/unit/share.test.js
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { bootPage, ORIGIN } = require('../lib/page.js');

const NOW = Date.UTC(2026, 0, 15, 12);
const PLAY = ORIGIN + '/play/';
const raceUrl = (code) => PLAY + '?race=' + encodeURIComponent(code);
const call = (page, fn, arg) => page.eval('HatDash.share._test.' + fn + '(' + (arg === undefined ? '' : JSON.stringify(arg)) + ')');
const dayNumber = (y, m, d) => Math.floor((Date.UTC(y, m, d) - Date.UTC(2020, 11, 16)) / 86400000) + 1;

async function after(url, how) {
    const page = await bootPage(url, { now: NOW });
    page.startRun(how && how.seed != null ? { seed: how.seed } : {});
    page.step(20);
    if (how && how.cheat) page.run('HatDash.cheats.enter(' + JSON.stringify(how.cheat) + ')');
    const run = await page.runUntilCrash();
    return { page, run, info: page.eval('HatDash.share.info') };
}

test('HatDash.share.ref(code) is a stable 7-character FNV-1a reference', async () => {
    const page = await bootPage('/play/?plain');
    const code = 'HD1:imuw3v:508:86:0::259J65J63J58J35J';
    assert.equal(page.eval('HatDash.share.ref(' + JSON.stringify(code) + ')'), '1hauw55');
    assert.equal(page.eval('HatDash.share.ref("HD1:0:1:0:0::")'), page.eval('HatDash.share.ref("HD1:0:1:0:0::")'));
    assert.notEqual(page.eval('HatDash.share.ref("HD1:0:1:0:0::")'), page.eval('HatDash.share.ref("HD1:0:2:0:0::")'));
    assert.match(page.eval('HatDash.share.ref("")'), /^[0-9a-z]{7}$/);
    // FNV-1a, base 36, padded: the same as a reader would compute it from the code
    let h = 2166136261;
    for (let i = 0; i < code.length; i++) { h ^= code.charCodeAt(i); h = Math.imul(h, 16777619); }
    assert.equal(('000000' + (h >>> 0).toString(36)).slice(-7), '1hauw55');
});

test('daily numbers count from 16 December 2020 = #1', async () => {
    const page = await bootPage('/play/?plain');
    const n = (d) => page.eval('HatDash.share.dailyNumber(' + JSON.stringify(d) + ')');
    assert.equal(n('2020-12-16'), 1);
    assert.equal(n('2020-12-17'), 2);
    assert.equal(n('2020-12-31'), 16);
    assert.equal(n('2021-12-16'), 366);
    assert.equal(n('2026-01-15'), dayNumber(2026, 0, 15));
    assert.equal(n('not a day'), null);
});

test('a clean run shares its ?race= challenge link, a reference and no stamp', async () => {
    const { page, run, info } = await after('/play/', { seed: 1234 });
    assert.equal(info.tainted, false);
    assert.equal(info.code, run.code);
    assert.deepEqual(page.eval('HatDash.share._test.linkFor({ kind: "run" }, 2000)'), { url: raceUrl(run.code), race: true });
    assert.equal(call(page, 'stampFor', info), null);
    assert.equal(call(page, 'refLabel', info), 'replay #' + page.eval('HatDash.share.ref(HatDash.lastCode)'));
    assert.match(call(page, 'shareText', { kind: 'run' }), new RegExp('\\b' + run.score + '\\b'));
    assert.equal(page.$('#btn-share').hidden, false);
});

test('a challenge link longer than the limit falls back to the plain game link', async () => {
    const { page, run } = await after('/play/?classic&seed=abc');
    assert.ok(raceUrl(run.code).length > 30);
    assert.deepEqual(page.eval('HatDash.share._test.linkFor({ kind: "run" }, 30)'),
        { url: PLAY + '?seed=abc&classic', race: false, tooLong: true });
    // the limits themselves: 2,000 for share URLs, 8,000 for the share sheet and the clipboard
    assert.equal(page.eval('HatDash.share._test.NET_URL_MAX'), 2000);
    assert.equal(page.eval('HatDash.share._test.SHEET_URL_MAX'), 8000);
    // a trophy or hat card has no run: the game's own address
    assert.deepEqual(page.eval('HatDash.share._test.linkFor({ kind: "trophy" }, 2000)'), { url: PLAY, race: false });
});

test('the plain game link keeps the mode and the rules: ?daily, ?seed=, Arcade or ?classic, and the mods that make a mode', async () => {
    const cases = [
        ['/play/', PLAY + '?mods=relaxed'],           // a bare address plays Arcade (mods/relaxed.js)
        ['/play/?classic', PLAY + '?classic'],        // Classic says so: a bare link would get the visitor's rules
        ['/play/?daily', PLAY + '?daily&mods=relaxed'],
        ['/play/?classic&daily', PLAY + '?daily&classic'],
        ['/play/?seed=abc', PLAY + '?seed=abc&mods=relaxed'],
        ['/play/?classic&seed=' + encodeURIComponent('Hello World'), PLAY + '?seed=' + (3012568359).toString(36) + '&classic'],
        ['/play/?mods=moon', PLAY + '?mods=moon'],
        ['/play/?daily&mods=hard-hat', PLAY + '?daily&mods=hard-hat'],
        ['/play/?mods=moon,hard-hat', PLAY + '?mods=hard-hat,moon'],
        ['/play/?mods=first-person', PLAY + '?mods=first-person,relaxed'],
        ['/play/?mods=rainbow', PLAY + '?mods=relaxed'],   // a small cosmetic mod is not a mode
        ['/play/?classic&mods=rainbow', PLAY + '?classic']
    ];
    for (const [url, want] of cases) {
        const page = await bootPage(url, { now: NOW });
        // (a comma may come out as %2C: the same link to a browser)
        assert.equal(call(page, 'playUrl').replace(/%2C/g, ','), want, 'playUrl() on ' + url);
    }
});

test('a daily run is shared as "daily #N", with its rules', async () => {
    const arcade = await after('/play/?daily');
    assert.ok(call(arcade.page, 'shareText', { kind: 'run' }).startsWith('Hat Dash daily #' + dayNumber(2026, 0, 15) + ' (Arcade rules): ' + arcade.run.score));
    const { page, run, info } = await after('/play/?classic&daily');
    assert.equal(info.mode, 'daily');
    assert.equal(info.dailyNo, dayNumber(2026, 0, 15));
    assert.ok(call(page, 'shareText', { kind: 'run' }).startsWith('Hat Dash daily #' + dayNumber(2026, 0, 15) + ' (Classic rules): ' + run.score));
    assert.deepEqual(page.eval('HatDash.share._test.linkFor({ kind: "run" }, 2000)'), { url: raceUrl(run.code), race: true });
});

test('a cheated run\'s card has the CHEAT CODE stamp, no replay reference and no challenge link', async () => {
    const { page, info } = await after('/play/?classic', { seed: 1234, cheat: 'bounty' });
    assert.equal(info.tainted, true);
    assert.equal(call(page, 'stampFor', info)[0], 'CHEAT CODE');
    assert.equal(call(page, 'refLabel', info), '');
    assert.deepEqual(page.eval('HatDash.share._test.linkFor({ kind: "run" }, 2000)'), { url: PLAY + '?classic', race: false });
    assert.match(call(page, 'shareText', { kind: 'run' }), /cheat code/i);
    assert.equal(page.$('#btn-share').hidden, false, 'Share stays (the card is stamped)');
    assert.equal(page.$('#btn-race').hidden, true, 'no Challenge');
});

test('a sandbox run\'s card has the SANDBOX stamp and no replay reference', async () => {
    const { page, info } = await after('/play/?mods=workshop', { seed: 1234 });
    assert.equal(info.unranked, true);
    assert.equal(call(page, 'stampFor', info)[0], 'SANDBOX');
    assert.equal(call(page, 'refLabel', info), '');
    assert.deepEqual(page.eval('HatDash.share._test.linkFor({ kind: "run" }, 2000)'), { url: PLAY + '?mods=workshop', race: false });
});

test('stamps: museum before cheat code before practice before sandbox; an honest card has none', async () => {
    const page = await bootPage('/play/?plain');
    const stamp = (info) => { const s = call(page, 'stampFor', info); return s && s[0]; };
    assert.equal(stamp({ museum: true, tainted: true, unranked: true }), 'MUSEUM EXHIBIT');
    assert.equal(stamp({ tainted: true, practice: true, unranked: true }), 'CHEAT CODE');
    assert.equal(stamp({ practice: true, unranked: true }), 'PRACTICE');
    assert.equal(stamp({ unranked: true }), 'SANDBOX');
    assert.equal(stamp({}), null);
    // never a replay reference on a card that does not count
    assert.equal(call(page, 'refLabel', { ref: 'abcdefg', tainted: true }), '');
    assert.equal(call(page, 'refLabel', { ref: 'abcdefg', unranked: true }), '');
    assert.equal(call(page, 'refLabel', { ref: 'abcdefg' }), 'replay #abcdefg');
});
