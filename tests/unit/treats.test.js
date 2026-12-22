/*
 * Treats (mods/treats.js): the tally is a pure function of the replay (seed,
 * inputs and gameplay mods), so it can be recomputed headless, and treats
 * never touch the score or the replay code. A long bot run on seed 99 picks
 * up a handful of treats; the same run is then counted again in the page, in
 * a page with a cosmetic mod on, and in a headless referee world.
 *
 *     node tests/unit/treats.test.js
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { bootPage } = require('../lib/page.js');
const { verify, makeWorld } = require('../../tools/verify.js');
const sim = require('../../play/js/sim.js');

const ROOT = path.join(__dirname, '..', '..');
const SEED = 99;

/** the tally recomputed headless, the way the comment at the top of mods/treats.js says */
function headlessCount(code) {
    const replay = sim.decode(code);
    const g = makeWorld(replay.mods);
    vm.runInContext(fs.readFileSync(path.join(ROOT, 'mods', 'treats.js'), 'utf8'), g, { filename: 'treats.js' });
    vm.runInContext('HatDash.enableMod("treats")', g);
    g.__replay = JSON.stringify(replay);
    const out = JSON.parse(vm.runInContext('JSON.stringify({ result: HatDashSim.simulate(globalThis, JSON.parse(__replay)), last: HatDash.treats.lastRun })', g));
    assert.equal(out.result.ok, true, 'the replay plays headless: ' + out.result.reason);
    return out.last.count;
}

const pageCount = (page) => page.eval('HatDash.treats && HatDash.treats.lastRun ? HatDash.treats.lastRun.count : null');

let first; // { code, score, count }: the bot's run, played once for all the tests
async function botRun() {
    if (first) return first;
    const page = await bootPage('/play/');
    assert.ok(page.eval('HatDash.enabledMods').indexOf('treats') >= 0, 'treats is on by default');
    const run = await page.botRun({ seed: SEED, ticks: 2500 });
    first = { code: run.code, score: run.score, count: pageCount(page) };
    assert.ok(first.count > 0, 'this test needs a run that picks up treats (seed ' + SEED + ' got ' + first.count +
        '); if the treat rules changed, pick another seed');
    return first;
}

test('the headless tally equals the page\'s', async () => {
    const run = await botRun();
    assert.equal(headlessCount(run.code), run.count);
});

test('the same replay gives the same tally, with or without a cosmetic mod on', async () => {
    const run = await botRun();
    for (const url of ['/play/', '/play/?mods=time-machine', '/play/?mods=rainbow']) {
        const page = await bootPage(url);
        const again = await page.playReplay(run.code);
        assert.equal(again.score, run.score, 'score on ' + url);
        assert.equal(pageCount(page), run.count, 'treat tally on ' + url);
        assert.deepEqual(page.errors, [], 'no errors on ' + url);
    }
});

test('treats never touch the score or the code: the run verifies, and plays the same with treats off', async () => {
    const run = await botRun();
    const v = verify(run.code);
    assert.equal(v.ok, true, 'a run with treats on verifies: ' + v.reason);
    assert.equal(sim.decode(run.code).mods.indexOf('treats'), -1, 'treats is cosmetic: never in a replay code');
    const plain = await bootPage('/play/?plain&mods=relaxed');   // the same (Arcade) rules, no extras
    assert.equal(plain.eval('HatDash.enabledMods').indexOf('treats'), -1, '?plain has treats off');
    const again = await plain.playReplay(run.code);
    assert.equal(again.score, run.score);
    assert.equal(again.ticks, sim.decode(run.code).ticks);
    assert.equal(pageCount(plain), null, 'no tally with treats off');
});
