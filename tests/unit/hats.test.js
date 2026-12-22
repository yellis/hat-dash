/*
 * Hats (play/js/hats.js), earned by playing real runs on the headless page
 * and read back from localStorage ('hatdash.hats'), the same entry the
 * Wardrobe reads. Who may earn what is the point: a cheated run, the bot's
 * run and a practice run earn nothing and are not recorded.
 *
 *     node tests/unit/hats.test.js
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { bootPage, modIndex } = require('../lib/page.js');

const hats = (page) => Object.keys(page.stored('hats') || {}).sort();
const has = (page, id) => hats(page).indexOf(id) >= 0;
const index = modIndex();

test('a first run earns Fresh Hoof, and is recorded in Your games', async () => {
    const page = await bootPage('/play/');
    assert.deepEqual(hats(page), []);
    page.startRun({ seed: 1234 });
    const run = await page.runUntilCrash();
    assert.ok(has(page, 'first-hoof'), 'earned: ' + hats(page).join(', '));
    assert.equal(page.stored('stats').games, 1);
    assert.equal(page.stored('stats').top[0].code, run.code);
    assert.equal(page.stored('hatprog').games, 1);
    // the hat grid shows it
    assert.equal(page.$('[data-hat="first-hoof"]').classList.contains('locked'), false);
    assert.equal(page.$('[data-hat="score-1000"]').classList.contains('locked'), true);
});

test('the score hats follow the score of the run', async () => {
    const page = await bootPage('/play/?plain');
    const run = await page.botRun({ seed: 1234, ticks: 2600 });
    assert.ok(run.score >= 100, 'this test needs a run of 100 or more (got ' + run.score + ')');
    for (const t of [100, 500, 1000, 2000]) {
        assert.equal(has(page, 'score-' + t), run.score >= t, 'score-' + t + ' after a run of ' + run.score);
    }
});

test('Hat Not Found is for exactly 404 (the hat test itself, with a made-up result)', async () => {
    const page = await bootPage('/play/?plain');
    const test404 = (score) => page.eval('HatDash.hats.list.filter(function (h) { return h.id == "hat-not-found"; })[0].test({ score: ' + score + ' })');
    assert.equal(test404(404), true);
    assert.equal(test404(403), false);
    assert.equal(test404(405), false);
});

test('a run tainted by a gameplay cheat code earns nothing and is not recorded', async () => {
    const page = await bootPage('/play/');
    page.startRun({ seed: 1234 });
    page.step(30);
    assert.equal(page.eval('HatDash.cheats.enter("bounty")'), true);
    assert.equal(page.eval('HatDash.tainted'), true);
    const run = await page.runUntilCrash();
    assert.ok(run.score >= 500, 'BOUNTY added 500 points: ' + run.score);
    for (const id of ['first-hoof', 'score-100', 'score-500']) assert.ok(!has(page, id), id + ' must not be earned by a cheated run');
    assert.equal(page.stored('stats'), undefined, 'not in Your games');
    assert.equal(page.stored('hatprog'), undefined, 'no progress counted');
    assert.match(page.text('#result-verdict'), /Cheat code used/);
    assert.equal(page.$('#btn-submit').hidden, true, 'no Submit');
    assert.equal(page.$('#btn-race').hidden, true, 'no Challenge');
});

test('the bot\'s run does not count (HatDash.runCounts) and earns nothing', async () => {
    const page = await bootPage('/play/?mods=autopilot');
    assert.equal(page.eval('HatDash.botRunning'), true);
    assert.equal(page.eval('HatDash.runCounts()'), false);
    page.startRun({ seed: 1234 });
    page.step(900);
    assert.equal(page.runner.crashed, false, 'the autopilot is playing');
    const run = await page.crash();
    assert.ok(run.score >= 100);
    assert.deepEqual(hats(page), []);
    assert.equal(page.stored('stats'), undefined);
    assert.match(page.text('#result-verdict'), /The bot played this one/);
});

test('a practice run (Continue) does not count and earns nothing', { skip: !index.some((m) => m.id == 'practice') && 'no practice mod' }, async () => {
    const page = await bootPage('/play/?mods=practice', { storage: { 'hatdash.practice': { score: 300, speed: 8 } } });
    assert.equal(page.eval('HatDash.runCounts()'), false);
    const run = await page.botRun({ seed: 1234, ticks: 300 });
    assert.ok(run.score >= 300, 'a practice run starts from the stored point: ' + run.score);
    assert.deepEqual(hats(page), []);
    assert.equal(page.stored('stats'), undefined);
    assert.match(page.text('#result-verdict'), /Practice/);
});

test('Defender of the Unicorn: not for the Konami code, nor the run it was typed in; the next clean run of 100+ earns it', async () => {
    const page = await bootPage('/play/');
    page.startRun({ seed: 1234 });
    page.step(60);
    await page.advance(1000); // the back door is found after this run began
    page.run('HatDash.cheats.enter("konami")');
    assert.ok(!has(page, 'defender-of-the-unicorn'), 'the code itself gives no hat');
    const backdoor = page.stored('hatprog').backdoor;
    assert.equal(backdoor, page.clock.now, 'the back door is noted');
    assert.equal(page.eval('HatDash.tainted'), false, 'Konami is cosmetic: the run still counts');

    const first = await page.botRun({ keep: true, ticks: 900 });
    assert.ok(first.score >= 100, 'run of ' + first.score);
    assert.ok(first.startedAt < backdoor);
    assert.ok(has(page, 'score-100'), 'the run counted');
    assert.ok(!has(page, 'defender-of-the-unicorn'), 'the run the code was typed in does not earn it');

    const second = await page.botRun({ seed: 99, ticks: 900 });
    assert.ok(second.score >= 100, 'run of ' + second.score);
    assert.ok(has(page, 'defender-of-the-unicorn'), 'the next clean run of 100+ earns it: ' + hats(page).join(', '));
});

test('Defender of the Unicorn: a short or a cheated run after the back door does not earn it', async () => {
    const page = await bootPage('/play/');
    page.run('HatDash.cheats.enter("konami")');
    page.startRun({ seed: 1234 });
    const short = await page.runUntilCrash();
    assert.ok(short.score < 100, 'a short run: ' + short.score);
    assert.ok(!has(page, 'defender-of-the-unicorn'));

    page.startRun({ seed: 1234 });
    page.step(10);
    page.run('HatDash.cheats.enter("bounty")');
    const cheated = await page.runUntilCrash();
    assert.ok(cheated.score >= 100);
    assert.ok(!has(page, 'defender-of-the-unicorn'), 'not with a cheat code');
});

test('HatDash.hats.register ignores an id that exists, and adds a new one', async () => {
    const page = await bootPage('/play/?plain');
    const name = page.eval('HatDash.hats.list.filter(function (h) { return h.id == "first-hoof"; })[0].name');
    const count = page.eval('HatDash.hats.list.length');
    assert.equal(page.eval('HatDash.hats.register({ id: "first-hoof", name: "Impostor", icon: "x", desc: "x" })'), false);
    assert.equal(page.eval('HatDash.hats.list.filter(function (h) { return h.id == "first-hoof"; })[0].name'), name);
    assert.equal(page.eval('HatDash.hats.list.length'), count);
    assert.equal(page.eval('HatDash.hats.register({ id: "test-new-hat", name: "New", icon: "x", desc: "x" })'), true);
    assert.equal(page.eval('HatDash.hats.list.length'), count + 1);
    assert.equal(page.eval('HatDash.hats.register(null)'), false);
    assert.equal(page.eval('HatDash.hats.register({ name: "no id" })'), false);
    // award works for a registered hat, and only once
    assert.equal(page.eval('HatDash.hats.award("test-new-hat")'), true);
    assert.equal(page.eval('HatDash.hats.award("test-new-hat")'), false);
    assert.ok(has(page, 'test-new-hat'));
    assert.equal(page.eval('HatDash.hats.award("no-such-hat")'), false);
});

test('derived hats follow stored state: a door found in secret-doors gives the Doorknob Bowler', async () => {
    const found = await bootPage('/play/?plain', { storage: { 'hatdash.secret-doors': { found: { squall: 1700000000000 } } } });
    assert.ok(has(found, 'door-found'), 'earned: ' + hats(found).join(', '));
    for (const v of [{ found: {} }, { found: { squall: 0 } }, { found: 'yes' }, 'garbage', null]) {
        const page = await bootPage('/play/?plain', { storage: { 'hatdash.secret-doors': v } });
        assert.ok(!has(page, 'door-found'), 'no door hat for ' + JSON.stringify(v));
        assert.deepEqual(page.errors, []);
    }
});

test('the Four-Door Trophy Hat comes when all four mini-game hats are there (either store)', async () => {
    const four = { 'door-squall': 1, 'door-snarl': 1, 'door-rally': 1 };
    const three = await bootPage('/play/?plain', { storage: { 'hatdash.hats': four } });
    assert.ok(!has(three, 'door-grand-slam'));
    const all = await bootPage('/play/?plain', { storage: { 'hatdash.hats': four, 'hatdash.secret-doors': { hats: { 'door-tower': 1 } } } });
    assert.ok(has(all, 'door-grand-slam'), 'earned: ' + hats(all).join(', '));
});

test('the Tinkerer hat ignores default mods, and comes with any other mod', async () => {
    const bare = await bootPage('/play/');
    assert.ok(bare.eval('HatDash.enabledMods').length > 0, 'the default mods are on');
    bare.startRun({ seed: 1234 });
    await bare.runUntilCrash();
    assert.ok(!has(bare, 'tinkerer'), 'default mods do not make a tinkerer: ' + hats(bare).join(', '));

    const extra = index.find((m) => !m.gameplay && !m['default'] && !m.hidden && m.id != 'cheat-museum');
    const modded = await bootPage('/play/?mods=' + extra.id);
    modded.startRun({ seed: 1234 });
    await modded.runUntilCrash();
    assert.ok(has(modded, 'tinkerer'), 'with ' + extra.id + ': ' + hats(modded).join(', '));
});

test('malformed hat storage does not break the page', async () => {
    for (const v of ['not json', '"x"', '42', 'null']) {
        const page = await bootPage('/play/', { storage: { 'hatdash.hats': v, 'hatdash.hatprog': v } });
        page.startRun({ seed: 1234 });
        await page.runUntilCrash();
        assert.deepEqual(page.errors, [], 'hats = ' + v);
        assert.ok(has(page, 'first-hoof'), 'a run still earns its hat with hats = ' + v);
    }
});

// BUG (found by this test, left for the play-tester session to fix in play/js/hats.js):
// earnedAll() and progress() accept any object, arrays included. With '[]' stored,
// hats are written onto the array and JSON.stringify drops them, so on that
// browser no hat can ever be earned again (and progress never counts). The
// Wardrobe already refuses arrays (wardrobe.js plain()); hats.js should too.
test('a stored array in hatdash.hats does not stop hats from being earned', async () => {
    const page = await bootPage('/play/', { storage: { 'hatdash.hats': '[]', 'hatdash.hatprog': '[]' } });
    page.startRun({ seed: 1234 });
    await page.runUntilCrash();
    assert.ok(has(page, 'first-hoof'), 'stored hats after the run: ' + JSON.stringify(page.storage['hatdash.hats']));
    assert.equal(page.stored('hatprog').games, 1);
});
