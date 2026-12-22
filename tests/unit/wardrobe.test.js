/*
 * The Wardrobe (wardrobe/) and the hats earned in the game. The Wardrobe
 * reads the game's own storage ('hatdash.hats', and the copy the secret-doors
 * mod keeps in 'hatdash.secret-doors'.hats): a hat with a `need` stays locked
 * until that game hat is there. These tests check that every such `need`
 * names a hat the game can really give, that locked and unlocked follow the
 * stored hats, that a secret hat's name stays '???' until it is earned, and
 * that broken storage just means "nothing earned".
 *
 *     node tests/unit/wardrobe.test.js
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { bootPage, modIndex } = require('../lib/page.js');

/** every hat id the game knows, with every mod on (mods register hats of their own) */
async function gameHatIds() {
    const page = await bootPage('/play/?mods=' + modIndex().map((m) => m.id).join(','));
    assert.deepEqual(page.errors, [], 'the game booted with every mod on');
    return page.eval('HatDash.hats.list.map(function (h) { return h.id; })');
}

/** the Wardrobe's hats that are earned in the game: [{ id, need, name, secret }] */
const earnable = (w) => w.eval('HatWardrobe.HATS.filter(function (h) { return h.need; })' +
    '.map(function (h) { return { id: h.id, need: h.need, name: h.n, secret: !!h.secret }; })');

/** open the "Earned in the game" shelf and read its buttons: { wardrobe id: { locked, name } } */
function earnedShelf(w) {
    const tab = () => w.$('#years button[data-group="earned"]');
    assert.ok(tab(), 'the Wardrobe has an "Earned in the game" group button (#years [data-group=earned])');
    if (tab().getAttribute('aria-pressed') != 'true') tab().click(); // (the buttons are built again on a click)
    assert.equal(tab().getAttribute('aria-pressed'), 'true', 'the earned shelf is open');
    const out = {};
    for (const b of w.$$('#hat-grid .hat-btn')) {
        out[b.dataset.hat] = { locked: b.classList.contains('locked'), name: b.querySelector('.hn').textContent };
    }
    return out;
}

test('every Wardrobe hat earned in the game names a hat the game can give', async () => {
    const game = await gameHatIds();
    const w = await bootPage('/wardrobe/');
    const hats = earnable(w);
    assert.ok(hats.length >= 10, 'the Wardrobe has earned hats: ' + hats.length);
    for (const h of hats) {
        assert.ok(game.indexOf(h.need) >= 0,
            'Wardrobe hat ' + h.id + ' needs game hat "' + h.need + '", which no game script or mod registers. ' +
            'Fix the `need` in wardrobe/hats.js, or register the hat in play/js/hats.js or the mod.');
    }
});

test('locked and unlocked follow hatdash.hats and the secret-doors copy', async () => {
    const w0 = await bootPage('/wardrobe/');
    const hats = earnable(w0);
    const fromHats = hats.find((h) => !h.secret);
    const fromDoors = hats.find((h) => h.need != fromHats.need && !h.secret);
    const secret = hats.find((h) => h.secret);
    const storage = {
        'hatdash.hats': { [fromHats.need]: 1700000000000, 'not-a-hat': 1 },
        'hatdash.secret-doors': { found: {}, hats: { [fromDoors.need]: 1700000000000, [secret.need]: 1 } }
    };
    const w = await bootPage('/wardrobe/', { storage });
    const shelf = earnedShelf(w);
    for (const h of hats) {
        const want = [fromHats.need, fromDoors.need, secret.need].indexOf(h.need) < 0;
        assert.ok(shelf[h.id], h.id + ' is on the earned shelf');
        assert.equal(shelf[h.id].locked, want, h.id + (want ? ' is locked' : ' is unlocked') + ' (needs ' + h.need + ')');
    }
    assert.equal(shelf[secret.id].name, secret.name, 'an earned secret hat shows its name');
    assert.deepEqual(w.errors, []);
});

test('a hat stored with a falsy time is not earned', async () => {
    const w0 = await bootPage('/wardrobe/');
    const h = earnable(w0).find((x) => !x.secret);
    const w = await bootPage('/wardrobe/', { storage: { 'hatdash.hats': { [h.need]: 0 } } });
    assert.equal(earnedShelf(w)[h.id].locked, true);
});

test('a secret hat shows "???" until it is earned; an open one shows its name', async () => {
    const w = await bootPage('/wardrobe/');
    const shelf = earnedShelf(w);
    for (const h of earnable(w)) {
        assert.equal(shelf[h.id].locked, true, h.id + ' locked with nothing stored');
        assert.equal(shelf[h.id].name, h.secret ? '???' : h.name, h.id + (h.secret ? ' hides its name' : ' shows its name'));
    }
    assert.ok(earnable(w).some((h) => h.secret), 'there are secret hats to test');
});

test('broken or blocked storage means nothing earned, with no errors', async () => {
    const values = ['not json', '[]', '["first-hoof"]', '42', '"x"', 'null', 'true', '{"first-hoof":"yes"'];
    const cases = values.map((v) => ({ 'hatdash.hats': v, 'hatdash.secret-doors': v }));
    cases.push({ 'hatdash.secret-doors': { hats: ['door-found'] } });
    cases.push({ 'hatdash.secret-doors': { hats: 'door-found' } });
    cases.push('blocked');
    for (const storage of cases) {
        const what = JSON.stringify(storage);
        const w = await bootPage('/wardrobe/', { storage });
        const shelf = earnedShelf(w);
        for (const h of earnable(w)) assert.equal(shelf[h.id].locked, true, h.id + ' stays locked with storage ' + what);
        assert.deepEqual(w.errors, [], 'no errors with storage ' + what);
    }
});
