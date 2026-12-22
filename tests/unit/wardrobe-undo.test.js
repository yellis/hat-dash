/*
 * The Wardrobe: "Surprise me" can be taken back (Undo surprise button and
 * Ctrl+Z), and the hats on the canvas are not all piled on one spot.
 *
 *     node tests/unit/wardrobe-undo.test.js
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { bootPage } = require('../lib/page.js');

const chips = (w) => w.$$('.layer-chip').map((b) => b.getAttribute('aria-label'));

test('Undo surprise brings back exactly the hats that were on', async () => {
    const w = await bootPage('/wardrobe/');
    assert.deepEqual(w.errors, []);
    const undo = () => w.$('#btn-undo');
    assert.ok(undo(), 'there is an Undo surprise button');
    assert.equal(undo().disabled, true, 'nothing to undo at first');
    const before = chips(w);
    w.$('#btn-surprise').click();
    assert.equal(undo().disabled, false, 'undo is offered after Surprise me');
    undo().click();
    assert.deepEqual(chips(w), before, 'the same hats are back');
    assert.equal(undo().disabled, true, 'one step only');
});

test('Ctrl+Z also undoes a surprise, and every hat button has a name', async () => {
    const w = await bootPage('/wardrobe/');
    const before = chips(w);
    w.$('#btn-surprise').click();
    w.eval("document.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true }))");
    assert.deepEqual(chips(w), before);
    for (const b of w.$$('.layer-chip')) assert.ok(b.getAttribute('aria-label'), 'a layer chip has an aria-label');
});

test('a "Wear it" link (#wear=hat) puts that hat on the unicorn and offers Save PNG', async () => {
    const w = await bootPage('/wardrobe/#wear=yer-a-wizard');
    assert.deepEqual(w.errors, []);
    assert.deepEqual(chips(w).map((s) => s.split(',')[0]), ['Yer a Wizard']);
    assert.equal(w.$('#btn-quicksave').hidden, false, 'Save PNG is offered at once');
    const plain = await bootPage('/wardrobe/');
    assert.equal(plain.$('#btn-quicksave').hidden, true, 'and only for a Wear it link');
    const bad = await bootPage('/wardrobe/#wear=no-such-hat');
    assert.deepEqual(bad.errors, []);
    assert.equal(bad.$('#btn-quicksave').hidden, true);
});

test('the hat search looks through every year, and every hat has a tooltip', async () => {
    const w = await bootPage('/wardrobe/');
    w.$('#hat-search').value = 'wizard';
    w.eval("document.getElementById('hat-search').dispatchEvent(new Event('input'))");
    const found = w.$$('#hat-grid .hat-btn');
    assert.ok(found.some((b) => b.dataset.hat === 'yer-a-wizard'));
    for (const b of found) assert.ok(b.title, 'a hat button has a tooltip');
});

test('a picture takes 40 hats at most, and Take all off can be taken back', async () => {
    const w = await bootPage('/wardrobe/');
    w.$('input[name="pickmode"][value="stack"]').checked = true;
    w.eval("document.querySelector('input[name=pickmode][value=stack]').dispatchEvent(new Event('change', { bubbles: true }))");
    for (let i = 0; i < 45; i++) w.$('#btn-surprise').click();
    assert.equal(chips(w).length, 40);
    w.$('#hat-grid .hat-btn').click();
    assert.equal(chips(w).length, 40, 'picking from the grid stops there too');
    assert.match(w.$('#status').textContent, /40 hats/);

    const clear = () => w.$('#btn-clear');
    const before = chips(w);
    clear().click();
    assert.deepEqual(chips(w), []);
    assert.equal(clear().textContent, 'Put them back');
    clear().click();
    assert.deepEqual(chips(w), before);
    clear().click();
    w.eval("document.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true }))");
    assert.deepEqual(chips(w), before, 'Ctrl+Z puts them back too');
    clear().click();
    w.$('#btn-surprise').click();
    assert.equal(clear().textContent, 'Take all off', 'a new hat ends the offer');
});
