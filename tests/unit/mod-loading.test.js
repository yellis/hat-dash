/*
 * Which mods the play page switches on (play/js/hatdash.js: loadMods,
 * lookWanted, modsOff and the sorted enable order in boot), read from the real
 * page booted headless with different addresses and saved settings.
 *
 * The mod list comes from mods/index.json at test time, so adding a mod does
 * not need a test change. If one of these fails after you added a mod, check
 * its "default", "hidden" and "gameplay" flags in mods/index.json against
 * docs/ARCHITECTURE.md ("Mods").
 *
 *     node tests/unit/mod-loading.test.js
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { bootPage, modIndex } = require('../lib/page.js');
const { botPlay } = require('../../tools/verify.js');

const LOOK = 'time-machine';
const index = modIndex();
const byId = (id) => index.find((m) => m.id === id);
// default cosmetic mods: on for everybody (the look is the player's choice, but on by default)
const defaults = index.filter((m) => m['default'] && !m.gameplay).map((m) => m.id).sort();
const visibleDefaults = defaults.filter((id) => id !== LOOK && !byId(id).hidden);
const hiddenDefaults = defaults.filter((id) => byId(id).hidden);
const rankedGameplay = index.filter((m) => m.gameplay && m.ranked !== false).map((m) => m.id);
const cosmeticOptional = index.filter((m) => !m.gameplay && !m['default'] && !m.hidden).map((m) => m.id);

const sorted = (a) => a.slice().sort();
const without = (a, ...ids) => a.filter((x) => ids.indexOf(x) < 0);
// Arcade (mods/relaxed.js) is what a bare address plays: its rules and every default mod.
// Classic (?classic, or remembered) is the 2020 game: no mod at all.
const ARCADE = 'relaxed';
const arcade = sorted(defaults.concat(ARCADE));
async function enabled(url, opts) {
    const page = await bootPage(url, opts);
    return { page, mods: page.eval('HatDash.enabledMods') };
}

test('mods/index.json still has what these tests lean on', () => {
    assert.ok(byId(LOOK), 'the look mod "' + LOOK + '" is in mods/index.json');
    assert.ok(byId(LOOK)['default'], 'the look is a default mod');
    assert.ok(byId('first-person') && byId('cheat-museum'), 'first-person and cheat-museum exist');
    assert.ok(rankedGameplay.length >= 2, 'at least two ranked gameplay mods');
    assert.ok(cosmeticOptional.length >= 1, 'at least one optional cosmetic mod');
});

test('a bare address plays Arcade: its rules and every default mod, look included, and nothing else', async () => {
    const { page, mods } = await enabled('/play/');
    assert.deepEqual(mods, arcade);
    assert.deepEqual(page.errors, [], 'the page booted without errors');
    assert.equal(page.eval('!!Runner.instance_'), true, 'the game is there');
});

test('?classic is the 2020 game: no mod at all, and it is remembered for a bare address', async () => {
    const { page, mods } = await enabled('/play/?classic');
    assert.deepEqual(mods, []);
    assert.equal(page.stored('rules'), 'classic');
    assert.equal(page.eval('HatDash.classicRules()'), true);
    const again = await enabled('/play/', { storage: { 'hatdash.rules': '"classic"' } });
    assert.deepEqual(again.mods, [], 'a remembered Classic: ' + again.mods.join(', '));
    const back = await enabled('/play/?mods=' + ARCADE, { storage: { 'hatdash.rules': '"classic"' } });
    assert.deepEqual(back.mods, arcade, 'choosing Arcade brings everything back');
    assert.equal(back.page.stored('rules'), 'arcade');
});

test('an address with a game-changing mod plays as it says: no Arcade added', async () => {
    const id = rankedGameplay.filter((x) => x !== ARCADE)[0];
    const { mods } = await enabled('/play/?mods=' + id);
    assert.ok(mods.indexOf(id) >= 0 && mods.indexOf(ARCADE) < 0, 'enabled: ' + mods.join(', '));
});

test('?plain switches every default off, the look included', async () => {
    const { mods } = await enabled('/play/?plain');
    assert.deepEqual(mods, []);
});

test('?plain&look=years keeps the look but nothing else', async () => {
    const { page, mods } = await enabled('/play/?plain&look=years');
    assert.deepEqual(mods, [LOOK]);
    assert.equal(page.stored('look'), 'years', '?look= is remembered');
});

test('?look=2020 switches the look off and remembers it; the other defaults stay', async () => {
    const { page, mods } = await enabled('/play/?look=2020');
    assert.deepEqual(mods, without(arcade, LOOK));
    assert.equal(page.stored('look'), '2020');
    assert.equal(page.eval('HatDash.lookOn()'), false);
});

test('a remembered 2020 look is kept on a bare address', async () => {
    const { mods } = await enabled('/play/', { storage: { 'hatdash.look': '2020' } });
    assert.deepEqual(mods, without(arcade, LOOK));
});

test('?look=years wins over a remembered 2020 look, and replaces it', async () => {
    const { page, mods } = await enabled('/play/?look=years', { storage: { 'hatdash.look': '2020' } });
    assert.ok(mods.indexOf(LOOK) >= 0);
    assert.equal(page.stored('look'), 'years');
});

test('?mods=time-machine (older links) asks for the look by name, even over a remembered 2020', async () => {
    const { mods } = await enabled('/play/?mods=time-machine', { storage: { 'hatdash.look': '2020' } });
    assert.ok(mods.indexOf(LOOK) >= 0, 'enabled: ' + mods.join(', '));
});

for (const id of ['first-person', 'cheat-museum']) {
    test(id + ' keeps the 2020 look, whatever was remembered', async () => {
        const { page, mods } = await enabled('/play/?mods=' + id, { storage: { 'hatdash.look': 'years' } });
        assert.ok(mods.indexOf(id) >= 0, id + ' is on');
        assert.ok(mods.indexOf(LOOK) < 0, 'the look is off with ' + id + ': ' + mods.join(', '));
        // and pressing the Look button says why instead of switching it on
        page.$('#btn-look').click();
        await page.settle();
        assert.ok(page.eval('HatDash.enabledMods').indexOf(LOOK) < 0, 'the Look button does not switch it on');
        assert.match(page.toasts().join(' '), /keeps the 2020 look/);
    });
}

test('hatdash.modsOff switches a visible default off', { skip: !visibleDefaults.length && 'no visible default mod' }, async () => {
    const id = visibleDefaults[0];
    const { mods } = await enabled('/play/', { storage: { 'hatdash.modsOff': [id] } });
    assert.ok(mods.indexOf(id) < 0, id + ' should be off: ' + mods.join(', '));
    assert.deepEqual(mods, without(arcade, id));
});

test('hatdash.modsOff cannot switch a hidden default off', { skip: !hiddenDefaults.length && 'no hidden default mod' }, async () => {
    const { mods } = await enabled('/play/', { storage: { 'hatdash.modsOff': hiddenDefaults.concat(visibleDefaults) } });
    for (const id of hiddenDefaults) assert.ok(mods.indexOf(id) >= 0, 'hidden ' + id + ' stays on');
    for (const id of visibleDefaults) assert.ok(mods.indexOf(id) < 0, 'visible ' + id + ' is off');
});

test('a malformed hatdash.modsOff is ignored', async () => {
    for (const bad of ['"treats"', '{"0":"treats"}', 'not json', '[1,null,{}]']) {
        const { page, mods } = await enabled('/play/', { storage: { 'hatdash.modsOff': bad } });
        assert.deepEqual(mods, arcade, 'modsOff = ' + bad);
        assert.deepEqual(page.errors, [], 'no errors with modsOff = ' + bad);
    }
});

test('?mods= switches a mod on by name, next to the defaults', async () => {
    const id = cosmeticOptional[0];
    const { mods } = await enabled('/play/?mods=' + id);
    assert.deepEqual(mods, sorted(arcade.concat(id)));
});

test('an unknown mod in the link is reported, and the game still boots with the rest', async () => {
    const id = rankedGameplay[0];
    const { page, mods } = await enabled('/play/?mods=no-such-mod,' + id);
    assert.ok(mods.indexOf(id) >= 0, 'the known mod is on');
    assert.ok(mods.indexOf('no-such-mod') < 0);
    assert.match(page.toasts().join(' '), /Could not load the mod no-such-mod/);
    assert.equal(page.eval('!!Runner.instance_'), true, 'the game is there');
    const run = await page.botRun({ seed: 3, ticks: 120 });
    assert.ok(run && run.ticks > 0, 'a run can be played');
});

test('mods are switched on in sorted order, whatever order the link gives', async () => {
    const two = rankedGameplay.slice(0, 2).sort().reverse(); // the wrong way round on purpose
    const { mods } = await enabled('/play/?mods=' + two.join(','));
    assert.deepEqual(mods, sorted(mods), 'enable order: ' + mods.join(', '));
    for (const id of two) assert.ok(mods.indexOf(id) >= 0);
});

test('a ?race= link takes its mods from the code, not from ?mods=', async () => {
    const gameplay = rankedGameplay.filter((id) => id !== 'autopilot')[0];
    const run = botPlay(5, [gameplay], 200);
    const other = cosmeticOptional[0];
    const { page, mods } = await enabled('/play/?race=' + encodeURIComponent(run.code) + '&mods=' + other);
    assert.ok(mods.indexOf(gameplay) >= 0, gameplay + ' from the code is on: ' + mods.join(', '));
    assert.ok(mods.indexOf(other) < 0, '?mods= is ignored in a race');
    assert.equal(page.eval('HatDash.mode.type'), 'race');
    assert.equal(page.eval('HatDash.mode.seed'), 5);
    // and the race replays on the page exactly as the referee saw it
    const again = await page.playReplay(run.code);
    assert.equal(again.code, run.code);
});

test('a gameplay mod switches the 2020 anti-cheat off; cosmetic mods leave it on', async () => {
    const classic = await bootPage('/play/?classic');
    assert.equal(classic.eval('Runner.antiCheat'), true);
    const bare = await bootPage('/play/'); // Arcade is a gameplay mod
    assert.equal(bare.eval('Runner.antiCheat'), false);
    const cosmetic = await bootPage('/play/?classic&mods=' + cosmeticOptional[0]);
    assert.equal(cosmetic.eval('Runner.antiCheat'), true);
    const gameplay = await bootPage('/play/?mods=' + rankedGameplay[0]);
    assert.equal(gameplay.eval('Runner.antiCheat'), false);
});
