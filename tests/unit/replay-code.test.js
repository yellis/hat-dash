/*
 * Replay codes (play/js/sim.js): encode / decode, every way decode refuses a
 * code, the length limit, and simulate() refusing inputs that are out of
 * order or after the end of the run. A replay code is the whole score, so
 * a code that decodes when it should not, or the other way round, is a
 * leaderboard bug.
 *
 *     node tests/unit/replay-code.test.js
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const sim = require(path.join(ROOT, 'play', 'js', 'sim.js'));
const { makeWorld, botPlay } = require(path.join(ROOT, 'tools', 'verify.js'));

const SAMPLE = 'HD1:imuw3v:508:86:0::259J65J63J58J35J'; // the example in docs/ARCHITECTURE.md

test('decode reads every field of a code', () => {
    const r = sim.decode(SAMPLE);
    assert.equal(r.seed, parseInt('imuw3v', 36));
    assert.equal(r.ticks, 508);
    assert.equal(r.score, 86);
    assert.equal(r.touchMode, false);
    assert.deepEqual(r.mods, []);
    // inputs are absolute ticks: 259, 259+65, ...
    assert.deepEqual(r.inputs, [259, 'J', 324, 'J', 387, 'J', 445, 'J', 480, 'J']);
});

test('encode(decode(code)) gives the same code back', () => {
    const codes = [
        SAMPLE,
        'HD1:0:1:0:0::',
        'HD1:zz:99:12:1:moon:5J3j0D7d',
        'HD1:4gfpxa:1200:300:0:hard-hat,nine-lives:100J20j1D1d',
        'HD1:1z141z3:9999999:9999999:1:a,b-c,d0:9999999J'
    ];
    for (const c of codes) assert.equal(sim.encode(sim.decode(c)), c, 'round trip of ' + c);
});

test('decode(encode(result)) keeps seed, ticks, score, touch, mods and inputs', () => {
    const result = { seed: 4294967295, ticks: 700, score: 123, touchMode: true, inputs: [10, 'J', 15, 'j', 15, 'D', 40, 'd'] };
    const code = sim.encode(result, ['chaos', 'moon']);
    assert.equal(code, 'HD1:1z141z3:700:123:1:chaos,moon:10J5j0D25d');
    const back = sim.decode(code);
    assert.equal(back.seed, 4294967295);
    assert.equal(back.ticks, 700);
    assert.equal(back.score, 123);
    assert.equal(back.touchMode, true);
    assert.deepEqual(back.mods, ['chaos', 'moon']);
    assert.deepEqual(back.inputs, result.inputs);
});

test('encode takes the mods from the result when none are passed, and wraps the seed to 32 bits', () => {
    assert.equal(sim.encode({ seed: -1, ticks: 1, score: 0, inputs: [], mods: ['moon'] }), 'HD1:1z141z3:1:0:0:moon:');
});

test('decode trims whitespace around a pasted code', () => {
    assert.deepEqual(sim.decode('  \n' + SAMPLE + '\t '), sim.decode(SAMPLE));
});

test('decode refuses every kind of damaged code, each with its own reason', () => {
    const bad = [
        [42, /must be text/],
        [null, /must be text/],
        ['', /not a HD1 replay code/],
        ['HD2:imuw3v:508:86:0::259J', /not a HD1 replay code/],
        ['HD1:imuw3v:508:86:0:259J', /not a HD1 replay code/],          // a field missing
        ['HD1:imuw3v:508:86:0:::259J', /not a HD1 replay code/],        // one too many
        ['hd1:imuw3v:508:86:0::259J', /not a HD1 replay code/],
        ['HD1::508:86:0::', /bad seed/],
        ['HD1:IMUW3V:508:86:0::', /bad seed/],                         // base 36 is lower case
        ['HD1:12345678:508:86:0::', /bad seed/],                       // 8 digits
        ['HD1:zzzzzzz:508:86:0::', /bad seed/],                        // 7 digits, but more than 32 bits
        ['HD1:1z141z4:508:86:0::', /bad seed/],                        // 2^32 exactly
        ['HD1:abc:-1:86:0::', /bad tick count/],
        ['HD1:abc:12345678:86:0::', /bad tick count/],
        ['HD1:abc::86:0::', /bad tick count/],
        ['HD1:abc:1.5:86:0::', /bad tick count/],
        ['HD1:abc:508:x:0::', /bad score/],
        ['HD1:abc:508:12345678:0::', /bad score/],
        ['HD1:abc:508:86:2::', /bad touch flag/],
        ['HD1:abc:508:86:::', /bad touch flag/],
        ['HD1:abc:508:86:true::', /bad touch flag/],
        ['HD1:abc:508:86:0:Moon:', /bad mod list/],
        ['HD1:abc:508:86:0:moon,:', /bad mod list/],
        ['HD1:abc:508:86:0:,moon:', /bad mod list/],
        ['HD1:abc:508:86:0:moon,,chaos:', /bad mod list/],
        ['HD1:abc:508:86:0:moon_unicorn:', /bad mod list/],
        ['HD1:abc:508:86:0:' + 'a'.repeat(41) + ':', /bad mod list/],
        ['HD1:abc:508:86:0::5X', /bad input list/],
        ['HD1:abc:508:86:0::J', /bad input list/],
        ['HD1:abc:508:86:0::5J3', /bad input list/],
        ['HD1:abc:508:86:0::12345678J', /bad input list/],
        ['HD1:abc:508:86:0::-5J', /bad input list/],
        ['HD1:abc:508:86:0::5 J', /bad input list/]
    ];
    for (const [code, why] of bad) {
        assert.throws(() => sim.decode(code), why, 'decode should refuse ' + JSON.stringify(code) + ' with ' + why);
    }
});

test('a 40-character mod id is fine, and seed 2^32 - 1 is the largest', () => {
    assert.deepEqual(sim.decode('HD1:abc:1:0:0:' + 'a'.repeat(40) + ':').mods, ['a'.repeat(40)]);
    assert.equal(sim.decode('HD1:1z141z3:1:0:0::').seed, 4294967295);
});

test('MAX_CODE_LENGTH: a code of exactly that length decodes, one character more does not', () => {
    const max = sim.MAX_CODE_LENGTH;
    assert.equal(max, 60000);
    const head = 'HD1:abc:9999999:0:0::';
    const pairs = Math.floor((max - head.length) / 2);
    let code = head + '1J'.repeat(pairs);
    if (code.length < max) code = head + '10J' + '1J'.repeat(pairs - 1); // make it exactly max
    assert.equal(code.length, max);
    assert.doesNotThrow(() => sim.decode(code));
    assert.throws(() => sim.decode(code + 'J'), /too long/);
    // the limit is checked after trimming, so padding does not push a code over it
    assert.doesNotThrow(() => sim.decode('   ' + code + '   '));
});

test('simulate refuses inputs that go back in time', () => {
    const g = makeWorld([]);
    const out = sim.simulate(g, { seed: 1, ticks: 500, score: 0, touchMode: false, mods: [], inputs: [200, 'J', 100, 'j'] });
    assert.equal(out.ok, false);
    assert.equal(out.reason, 'inputs out of order');
});

test('simulate refuses an input after the tick the run ended on', () => {
    const g = makeWorld([]);
    const out = sim.simulate(g, { seed: 1, ticks: 50, score: 0, touchMode: false, mods: [], inputs: [10, 'J', 51, 'j'] });
    assert.equal(out.ok, false);
    assert.equal(out.reason, 'input after the end of the run');
});

test('simulate accepts an input on the very last tick, and two inputs on one tick', () => {
    // a real short run, so the check is against an honest code
    const run = botPlay(77, [], 120);
    const rep = sim.decode(run.code);
    assert.equal(sim.simulate(makeWorld([]), rep).ok, true, 'the bot run should verify: ' + run.code);
    const same = Object.assign({}, rep, { inputs: rep.inputs.concat([rep.ticks, 'J', rep.ticks, 'j']) });
    const out = sim.simulate(makeWorld([]), same);
    assert.notEqual(out.reason, 'input after the end of the run');
    assert.notEqual(out.reason, 'inputs out of order');
});

test('simulate says so when the score or the crash tick in a code is wrong', () => {
    const run = botPlay(77, [], 120);
    const rep = sim.decode(run.code);
    const wrongScore = sim.simulate(makeWorld([]), Object.assign({}, rep, { score: rep.score + 1 }));
    assert.equal(wrongScore.ok, false);
    assert.match(wrongScore.reason, /^score is \d+, code says \d+$/);
    const later = sim.simulate(makeWorld([]), Object.assign({}, rep, { ticks: rep.ticks - 1 }));
    assert.equal(later.ok, false);
    assert.match(later.reason, /still running at tick|run ended at tick/);
});
