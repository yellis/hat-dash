/*
 * Verified hats (tools/hats-proof.js): after a replay verifies, the referee
 * plays it once more with the game's own hat code watching, and keeps only
 * the hats on its allow-list. These tests check that
 *   - the hat pass changes no score and no verdict (every golden replay),
 *   - a run proves the hats it should, and a short one proves none with art,
 *   - a hat the game code awards but a replay cannot prove (Tinkerer's
 *     Welding Mask) is never passed on,
 *   - Arcade (relaxed) cannot earn the score hats, and bots earn nothing,
 *   - Festive Bobble Hat follows the server's date, injected here, never today,
 *   - every hat the referee can name has art in the Wardrobe, under that id.
 *
 *     node tests/unit/hats-proof.test.js
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..', '..');
const H = require(path.join(ROOT, 'tools', 'hats-proof.js'));
const { verify, makeWorld } = require(path.join(ROOT, 'tools', 'verify.js'));
const sim = require(path.join(ROOT, 'play', 'js', 'sim.js'));
const golden = JSON.parse(fs.readFileSync(path.join(ROOT, 'tests', 'golden', 'replays.json'), 'utf8')).cases;
const gold = (name) => {
    const c = golden.find((x) => x.name === name);
    assert.ok(c, 'golden case "' + name + '" exists (tests/golden/replays.json)');
    return c.code;
};

// a day outside the season, so only the replay decides
const NOT_SEASON = Date.UTC(2026, 5, 1, 12);
// the built-in bot on Arcade (relaxed), 1134 points: past 1000, but Arcade cannot earn the score hats
// (botPlay(94011, ['relaxed'], 60 * 75) in tools/verify.js; re-made whenever Arcade's rules change)
const ARCADE_RUN = 'HD1:20jf:4632:1134:0:relaxed:267J5j4D8d55J5j4D8d42J5j3D7d54J5j3D7d46J5j9D8d78J5j2D7d60J5j5D8d76J5j5D8d77J5j4D8d64J5j2D7d30J5j6D8d6' +
    '8J5j4D8d64J5j4D8d68J5j6D8d68J5j2D7d46J5j2D7d33J5j2D7d208J5j5D8d60J5j2D7d124J5j3D8d44J5j2D7d95J5j3D8d52J5j3D8d52J5D7d25J5j4D8d53J5j' +
    '2D7d53J5j3D8d52J5j4D8d53J5j2D7d115J5j1D7d42J5j4D8d50J5j1D7d52J5D7d167J5j4D8d52J5D7d27J5j2D7d54J5j3D8d112J5D7d93J4j4D7d42J4j3D7d47J' +
    '5j4D8d53J4j5D7d46J5j2D7d34J5j2D7d48J4j3D7d47J4j3D7d112J4j3D7d46J4j1D6d23J5j2D7d48J5j4D8d47J4j1D6d26J5j4D8d47J5j4D8d104J5j2D7d';

function withoutHats(v) {
    const o = Object.assign({}, v);
    delete o.hats; delete o.gameHats; delete o.hatsProblem;
    return o;
}

test('the hat pass changes no score and no verdict: every golden replay', () => {
    for (const c of golden) {
        const plain = verify(c.code);
        const withHats = H.verifyWithHats(c.code, { date: NOT_SEASON });
        assert.deepEqual(withoutHats(withHats), plain, c.name + ': verify() fields are identical with the hat pass on');
        assert.equal(withHats.ok, true, c.name + ' verifies');
        assert.equal(withHats.hatsProblem, undefined, c.name + ': the hat pass agreed with the verified run');
        assert.ok(Array.isArray(withHats.hats) && Array.isArray(withHats.gameHats), c.name + ': hats are listed');
    }
});

test('a run that does not verify gets no hats, and a hat pass that disagrees proves nothing', () => {
    const code = gold('classic 3 min');
    const forged = code.replace(/^(HD1:[^:]+:\d+:)(\d+)/, (m, a, s) => a + (Number(s) + 1));
    const v = H.verifyWithHats(forged, { date: NOT_SEASON });
    assert.equal(v.ok, false);
    assert.equal(v.hats, undefined);
    // proveHats handed a verdict that is not this run's
    const real = verify(code);
    const wrong = H.proveHats(code, Object.assign({}, real, { score: real.score + 1 }), {});
    assert.deepEqual(wrong.hats, []);
    assert.match(wrong.problem, /did not end as the verified run did/);
    assert.deepEqual(H.proveHats(code, { ok: false }, {}).hats, []);
});

test('a long classic run proves the score hats and the night sky, rarest first', () => {
    const v = H.verifyWithHats(gold('classic 3 min'), { date: NOT_SEASON });
    assert.deepEqual(v.hats, ['stratosphere-tiara', 'four-digit-top-hat', 'moonlit-nightcap']);
    for (const g of ['first-hoof', 'score-1000', 'score-2000', 'night-mode']) assert.ok(v.gameHats.includes(g), g);
});

test('touch, chaos and Moonlit Nightcap each come from their own run', () => {
    assert.deepEqual(H.verifyWithHats(gold('touch 30 s'), { date: NOT_SEASON }).hats, ['thumb-runner-phone-hat']);
    assert.deepEqual(H.verifyWithHats(gold('mod chaos'), { date: NOT_SEASON }).hats, ['roll-the-dice-cap', 'moonlit-nightcap']);
    assert.deepEqual(H.verifyWithHats(gold('classic 1 min'), { date: NOT_SEASON }).hats, ['moonlit-nightcap']);
});

test('a short run proves no hat that has art (but its game hats are still listed)', () => {
    const v = H.verifyWithHats(gold('classic 20 s'), { date: NOT_SEASON });
    assert.equal(v.ok, true);
    assert.deepEqual(v.hats, []);
    assert.deepEqual(v.gameHats, ['first-hoof', 'score-100']);
});

test('a hat the game code awards but a replay cannot prove is never passed on (Tinkerer\'s Welding Mask)', () => {
    // play the chaos run the way proveHats does, and look at everything play/js/hats.js awarded
    const code = gold('mod chaos');
    const replay = sim.decode(code);
    const g = makeWorld(replay.mods);
    g.__index = fs.readFileSync(path.join(ROOT, 'mods', 'index.json'), 'utf8');
    vm.runInContext('HatDash.modIndex = JSON.parse(__index);', g);
    vm.runInContext(fs.readFileSync(path.join(ROOT, 'play', 'js', 'hats.js'), 'utf8'), g);
    g.__replay = JSON.stringify(replay);
    const awarded = JSON.parse(vm.runInContext('HatDashSim.simulate(globalThis, JSON.parse(__replay)); JSON.stringify(Object.keys(HatDash.hats.earned()))', g));
    assert.ok(awarded.includes('tinkerer'), 'the game code itself awards tinkerer here: ' + awarded.join(', '));
    assert.equal(H.PROVABLE.includes('tinkerer'), false);
    const v = H.verifyWithHats(code, { date: NOT_SEASON });
    assert.equal(v.gameHats.includes('tinkerer'), false, 'the referee does not pass it on');
    for (const id of v.gameHats) assert.ok(H.PROVABLE.includes(id) || id === H.DATED, id + ' is on the allow-list');
});

test('Arcade (relaxed) past 1000 points earns no score hat; the night sky still counts', () => {
    const v = H.verifyWithHats(ARCADE_RUN, { date: NOT_SEASON });
    assert.equal(v.ok, true);
    assert.equal(v.score, 1134);
    assert.equal(v.gameHats.includes('score-1000'), false);
    assert.deepEqual(v.hats, ['moonlit-nightcap']);
});

test('bot runs (autopilot, the bot league) earn no hats, not even in the season', () => {
    for (const name of ['mod autopilot', 'autopilot daily 2026-01-15, ten minutes', 'mods autopilot+chaos']) {
        const v = H.verifyWithHats(gold(name), { date: Date.UTC(2026, 11, 24) });
        assert.equal(v.ok, true, name);
        assert.deepEqual(v.hats, [], name);
        assert.deepEqual(v.gameHats, [], name);
    }
});

test('Festive Bobble Hat: the server\'s date, 16 December to 4 January (UTC)', () => {
    const code = gold('classic 20 s');
    const at = (iso) => H.verifyWithHats(code, { date: Date.parse(iso) }).hats;
    assert.deepEqual(at('2026-12-15T23:59:59Z'), []);
    assert.deepEqual(at('2026-12-16T00:00:00Z'), ['festive-bobble-hat']);
    assert.deepEqual(at('2026-12-31T12:00:00Z'), ['festive-bobble-hat']);
    assert.deepEqual(at('2027-01-04T23:59:59Z'), ['festive-bobble-hat']);
    assert.deepEqual(at('2027-01-05T00:00:00Z'), []);
    assert.deepEqual(H.verifyWithHats(code, {}).hats, [], 'no date given: no bobble hat');
    // the rarest goes first; the bobble hat is the commonest
    assert.deepEqual(H.verifyWithHats(gold('touch 30 s'), { date: Date.parse('2026-12-22T10:00:00Z') }).hats,
        ['thumb-runner-phone-hat', 'festive-bobble-hat']);
    assert.ok(H.inSeason(Date.UTC(2027, 0, 1)) && !H.inSeason(NaN) && !H.inSeason(undefined));
});

test('every hat the referee can name is a Wardrobe hat with that `need`, and in the rarity order once', () => {
    const w = {};
    vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'wardrobe', 'hats.js'), 'utf8'), { window: w });
    const byNeed = {}, names = {};
    for (const h of w.HatWardrobe.HATS) if (h.need) { byNeed[h.need] = h.id; names[h.id] = h.n; }
    for (const [game, ward] of Object.entries(H.ART)) {
        assert.equal(byNeed[game], ward, 'wardrobe/hats.js: the hat for ' + game + ' is ' + ward);
        assert.ok(H.PROVABLE.includes(game) || game === H.DATED, game + ' is provable');
        assert.equal(H.NAMES[ward], names[ward], 'the name of ' + ward);
    }
    assert.deepEqual(H.RARITY.slice().sort(), Object.values(H.ART).sort(), 'RARITY lists each hat with art once');
    // provable hats that have art but are missing from ART would never show on a row
    for (const g of H.PROVABLE) if (byNeed[g]) assert.equal(H.ART[g], byNeed[g], g + ' has art, so it belongs in ART');
});

test('the line for the player names the row\'s hat and the others', () => {
    assert.equal(H.hatLine([]), '');
    assert.equal(H.hatLine(['moonlit-nightcap']), 'Your row wears the Moonlit Nightcap, which this run earned.');
    assert.equal(H.hatLine(['stratosphere-tiara', 'four-digit-top-hat', 'moonlit-nightcap']),
        'Your row wears the Stratosphere Tiara, which this run earned (it also earned the Four-Digit Top Hat, the Moonlit Nightcap).');
    assert.deepEqual(H.withDate({ gameHats: ['night-mode', 'tinkerer'] }, Date.UTC(2026, 11, 20)),
        { hats: ['moonlit-nightcap', 'festive-bobble-hat'], gameHats: ['night-mode', 'winter-bash'] }, 'withDate keeps to the allow-list');
    assert.deepEqual(H.withDate({ gameHats: [], bot: true }, Date.UTC(2026, 11, 20)).hats, [], 'a bot run stays bare');
    assert.deepEqual(H.withDate(null, Date.UTC(2026, 11, 20)).hats, [], 'no proof (the pass failed): bare');
});

test('the GitHub-issue referee puts the proven hats on the row, and the apply step accepts the file', () => {
    const lb = require(path.join(ROOT, 'tools', 'leaderboard.js'));
    const apply = require(path.join(ROOT, 'tools', 'leaderboard-apply.js'));
    const data = lb.empty();
    // a long classic run in the season (an ordinary seed, not the daily course)
    const r1 = lb.referee(data, 'ann', gold('classic 3 min'), 1, new Date(Date.UTC(2026, 11, 22, 9)), []);
    assert.equal(r1.ok, true, r1.message);
    assert.match(r1.message, /Your row wears the Stratosphere Tiara, which this run earned/);
    const a = data.top.classic.find((e) => e.user === 'ann');
    assert.deepEqual(a.hats, ['stratosphere-tiara', 'four-digit-top-hat', 'moonlit-nightcap', 'festive-bobble-hat']);
    assert.equal(a.score, 4979, 'the score is the verified one, as before');
    // a short run out of season: no hats field at all (as old rows)
    const r2 = lb.referee(data, 'bob', gold('classic 20 s'), 2, new Date(Date.UTC(2026, 5, 2, 9)), []);
    assert.equal(r2.ok, true, r2.message);
    assert.doesNotMatch(r2.message, /Your row wears/);
    assert.equal('hats' in JSON.parse(JSON.stringify(data)).top.classic.find((e) => e.user === 'bob'), false, 'not in the file');
    // the file the referee hands over passes the apply step's checks
    const text = JSON.stringify(data);
    assert.doesNotThrow(() => apply.checkScores(text));
});

test('the apply step: hats are optional, a list of 1 to 8 distinct ids; old rows stay valid', () => {
    const apply = require(path.join(ROOT, 'tools', 'leaderboard-apply.js'));
    const e = { user: 'ann', score: 1, seconds: 1, jumps: 1, at: '2026-12-20T12:00:00.000Z', id: '0123456789abcdef' };
    const doc = (x) => JSON.stringify({ updated: null, limits: {}, top: { classic: [Object.assign({}, e, x)] }, daily: {}, whiteHats: [], seen: [], strikes: {}, penaltyBox: {} });
    for (const ok of [{}, { hats: ['moonlit-nightcap'] }, { hats: H.RARITY.slice() }, { inputs: 12 }]) {
        assert.doesNotThrow(() => apply.checkScores(doc(ok)), JSON.stringify(ok));
    }
    for (const bad of [{ hats: [] }, { hats: 'moonlit-nightcap' }, { hats: ['Moonlit'] }, { hats: ['a', 'a'] },
        { hats: H.RARITY.concat(['one-more']) }, { hats: ['x'.repeat(41)] }, { inputs: -1 }, { inputs: 1.5 }]) {
        assert.throws(() => apply.checkScores(doc(bad)), /bad (hats|inputs)/, JSON.stringify(bad));
    }
    assert.doesNotThrow(() => apply.checkScores(fs.readFileSync(path.join(ROOT, 'leaderboard', 'scores.json'), 'utf8')), 'the committed scores.json');
});

test('exactly 404 points proves the Four-Oh-Four Fez, the rarest', () => {
    // the built-in bot, letting go at tick 1950 (botPlay(2525, [], 1950) in tools/verify.js)
    const code = 'HD1:1y5:1991:404:0::267J5j8D8d39J5j8D8d40J5j6D8d29J5j8D8d34J5j9D8d52J5j6D8d34J5j9D8d70J5j3D7d24J5j8D8d75J5j6D8d41' +
        'J5j6D8d37J5j5D8d44J5j7D8d61J5j3D7d22J5j6D8d44J5j5D8d45J5j10D8d131J5j4D8d52J5j9D8d56J5j5D8d32J5j5D8d56J5j9D8d120J5j2D7d18J5j4D8d49J5j5D';
    const v = H.verifyWithHats(code, { date: Date.UTC(2026, 11, 22) });
    assert.equal(v.score, 404);
    assert.deepEqual(v.hats, ['four-oh-four-fez', 'festive-bobble-hat']);
    assert.ok(v.gameHats.includes('hat-not-found'));
});
