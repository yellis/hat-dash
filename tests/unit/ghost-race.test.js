/*
 * Ghost races (play/js/race.js, the race parts of play/js/hatdash.js and the
 * `points` that play/js/sim.js records for the ghost): the challenge link
 * round trip, the ghost's trace matching the replay it came from, the gap
 * maths, and the page while racing (the gap beside the score, the pass
 * moment, the end of the race).
 *
 *     node tests/unit/ghost-race.test.js
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..', '..');
const sim = require(path.join(ROOT, 'play', 'js', 'sim.js'));
const race = require(path.join(ROOT, 'play', 'js', 'race.js'));
const { makeWorld } = require(path.join(ROOT, 'tools', 'verify.js'));
const { bootPage } = require('../lib/page.js');
const golden = require('../golden/replays.json');

const ARCADE = golden.cases.find((c) => c.code.split(':')[5] === 'relaxed').code;
const CLASSIC = golden.cases.find((c) => c.code.split(':')[5] === '').code;
const BASE = 'http://localhost:8777/play/';

/** What the ghost worker hands the page: the replay re-run with its trace. */
function ghostOf(code) {
    const rep = sim.decode(code);
    const g = makeWorld(rep.mods);
    g.__replay = JSON.stringify(rep);
    return JSON.parse(vm.runInContext('JSON.stringify(HatDashSim.simulate(globalThis, JSON.parse(__replay), { trace: true }))', g));
}

// ------------------------------------------------------------------ the link

test('a challenge link carries the replay code and the name, and comes back the same', () => {
    for (const code of [ARCADE, CLASSIC]) {
        const url = race.link(BASE, code, 'Sam');
        const u = new URL(url);
        assert.equal(u.origin + u.pathname, BASE);
        assert.deepEqual([...u.searchParams.keys()].sort(), ['from', 'race'], 'nothing else in the link');
        const back = race.parse(u.search);
        assert.equal(back.code, code);
        assert.equal(back.name, 'Sam');
        assert.deepEqual(sim.decode(back.code), sim.decode(code));
    }
});

test('no name, no from=; a link that is not a race is not one', () => {
    const url = race.link(BASE, CLASSIC, '   ');
    assert.ok(!/from=/.test(url));
    assert.equal(race.parse(new URL(url).search).name, '');
    assert.equal(race.parse('?daily'), null);
    assert.equal(race.parse(''), null);
});

test('names are cleaned: letters, digits, spaces, at most 20', () => {
    assert.equal(race.cleanName('<b>Sam</b>'), 'bSamb');
    assert.equal(race.cleanName('  Zoë   O\'Neil  '), 'Zoë O\'Neil');
    assert.equal(race.cleanName('נועה'), 'נועה');
    assert.equal(race.cleanName('a'.repeat(50)).length, race.NAME_MAX);
    assert.equal(race.cleanName('me@example.com'), 'meexample.com');
    assert.equal(race.cleanName('🦄'), '');
    assert.equal(race.cleanName(null), '');
    // a name from a link is cleaned on the way in too
    assert.equal(race.parse('?race=x&from=' + encodeURIComponent('<img src=x>Sam')).name, 'img srcxSam');
});

// ------------------------------------------------------------ the ghost trace

test('the ghost trace matches its replay: one entry a tick, ending on the score', () => {
    for (const code of [ARCADE, CLASSIC]) {
        const rep = sim.decode(code);
        const out = ghostOf(code);
        assert.equal(out.ok, true, out.reason);
        assert.equal(out.score, rep.score);
        assert.equal(out.trace.length, out.points.length * 2);
        assert.equal(out.points.length, rep.ticks + 1);
        assert.equal(out.points[0], 0);
        for (let i = 1; i < out.points.length; i++) assert.ok(out.points[i] >= out.points[i - 1], 'the score never goes down');
        assert.equal(race.scoreAt(out, rep.ticks + 50), rep.score, 'after its run, the ghost stays at its score');
    }
});

test('racing your own replay on the page: level every single tick', async () => {
    const ghost = ghostOf(ARCADE);
    const page = await bootPage('/play/?race=' + encodeURIComponent(ARCADE));
    page.window.__ghost = ghost;
    page.eval('(function () { var g = __ghost; HatDash.ghost = function () { return g; }; ' +
        'window.__gaps = []; Runner.on("draw", function (c, r) { if (r.runActive) ' +
        '__gaps.push(HatDashRace.gap(r.distanceMeter.getActualDistance(Math.ceil(r.distanceRan)), g, r.tick + 1)); }); })()');
    const res = await page.playReplay(ARCADE);
    assert.equal(res.score, ghost.score);
    const gaps = page.eval('__gaps');
    assert.ok(gaps.length > 1000);
    assert.deepEqual(gaps.filter((g) => g !== 0), [], 'the same run is never ahead or behind itself');
});

// ------------------------------------------------------------------ the maths

test('gap and its words', () => {
    const g = { points: [0, 5, 10, 20], score: 25 };
    assert.equal(race.scoreAt(g, 2), 10);
    assert.equal(race.scoreAt(g, 4), 25, 'past the end: the final score');
    assert.equal(race.scoreAt(g, -1), 0);
    assert.equal(race.gap(52, g, 3), 32);
    assert.equal(race.gap(8, g, 2), -2);
    assert.equal(race.gapText(42), '+42 ahead');
    assert.equal(race.gapText(-17), '−17 behind');
    assert.equal(race.gapText(0), 'level');
});

test('the tracker says pass once, when you take the lead', () => {
    const t = race.tracker();
    assert.deepEqual([0, 0, 0, 1, 2, 3, 3].map(t.feed), [null, null, null, 'pass', null, null, null]);
    assert.deepEqual([0, -1, -2, 1].map(t.feed), [null, 'passed', null, 'pass'], 'level keeps the lead where it was');
});

test('the end of the race', () => {
    assert.equal(race.verdict(824, 812, 'Sam').text, 'You beat Sam\'s run by 12!');
    assert.equal(race.verdict(824, 812, '').text, 'You beat their run by 12!');
    assert.equal(race.verdict(809, 812, 'Sam').text, 'So close: 3 points short.');
    assert.equal(race.verdict(811, 812, 'Sam').text, 'So close: 1 point short.');
    assert.equal(race.verdict(700, 812, 'Sam').text, 'Sam\'s run wins by 112 (812).');
    assert.equal(race.verdict(156, 167, 'Sam').text, 'So close: 11 points short.', 'a short run: 15 points is close');
    assert.equal(race.verdict(1950, 2000, 'Sam').text, 'So close: 50 points short.');
    assert.equal(race.verdict(1949, 2000, 'Sam').text, "Sam's run wins by 51 (2000).", 'never more than 50');
    assert.equal(race.verdict(60, 100, '').text, 'Their run wins by 40 (100).', 'more than a tenth short is not close');
    assert.equal(race.verdict(812, 812, 'Sam').kind, 'tie');
    assert.match(race.sendBackText(824, 812), /beat your 812 by 12/);
    assert.match(race.sendBackText(800, 812), /held off my 800/);
});

// --------------------------------------------------------------- the page

test('a race link with a name: the banner, the gap, the pass, the result card', async () => {
    const ghost = Object.assign(ghostOf(CLASSIC), { label: 'ghost' }); // as js/hatdash.js loadGhost labels it
    const page = await bootPage('/play/?race=' + encodeURIComponent(CLASSIC) + '&from=Sam&plain');
    assert.equal(page.eval('HatDash.raceName'), 'Sam');
    assert.match(page.eval('document.querySelector(".race-banner strong").textContent'), /^🏁 Sam ran \d+ points/);
    page.window.__ghost = ghost;
    page.eval('(function () { var g = __ghost; HatDash.ghost = function () { return g; }; })()');
    // the ghost's own run, then 200 ticks further with nobody pressing: it passes at the ghost's end
    const rep = sim.decode(CLASSIC);
    const r = page.startRun({ seed: rep.seed, touch: false });
    const pill = () => page.eval('(function (p) { return p ? { text: p.textContent, cls: p.className, hidden: !!p.hidden } : null; })(document.querySelector(".race-gap"))');
    let i = 0;
    const seen = new Set();
    const T = page.window.Runner.TICK_MS;
    // the ghost's own inputs: the unicorn crashes on the same obstacle at the same tick, a dead heat,
    // and the gap says level all the way
    while (!r.crashed && r.tick <= rep.ticks) {
        while (i < rep.inputs.length && rep.inputs[i] === r.tick) { r.input(rep.inputs[i + 1]); i += 2; }
        r.step(T);
        if (r.tick % 100 === 0 && !r.crashed) seen.add(pill().text);
    }
    assert.deepEqual([...seen], ['Sam: level']);
    await page.advance(0);
    assert.equal(page.eval('document.querySelector("#result-verdict").textContent'), 'A dead heat with Sam\'s run: ' + rep.score + ' each.');
    assert.equal(page.eval('document.querySelector("#btn-race").textContent'), 'Send it back');
    assert.match(page.eval('document.querySelector("#btn-again").textContent'), /^Race again/);

    // Race again, and this time outlast the ghost: the bot plays on past its crash
    await page.botRun({ seed: rep.seed, ticks: 5000 });
    const last = page.lastRun();
    assert.ok(last.score > rep.score, 'the bot outlasts the ghost (' + last.score + ' vs ' + rep.score + ')');
    assert.equal(page.eval('document.querySelector("#result-verdict").textContent'), "You beat Sam's run by " + (last.score - rep.score) + '!');
});

test('the pass moment: the gap flashes "You passed Sam" when the ghost is out and you are not', async () => {
    const ghost = { points: [0, 1, 2, 3], score: 3, label: 'ghost', trace: [] };
    const page = await bootPage('/play/?race=' + encodeURIComponent(CLASSIC) + '&from=Sam&plain');
    page.window.__ghost = ghost;
    page.eval('(function () { var g = __ghost; HatDash.ghost = function () { return g; }; })()');
    page.startRun({ seed: 7, touch: false });
    page.step(60);
    const p = page.eval('(function (p) { return { text: p.textContent, cls: p.className }; })(document.querySelector(".race-gap"))');
    assert.equal(p.text, 'You passed Sam\'s 3!');
    assert.match(p.cls, /race-pass/);
    page.step(120);
    const q = page.eval('(function (p) { return { text: p.textContent, cls: p.className }; })(document.querySelector(".race-gap"))');
    assert.match(q.text, /^Sam: \+\d+ ahead$/);
    assert.match(q.cls, /ahead/);
});

test('the name typed under the result card goes on challenge links, cleaned', async () => {
    const page = await bootPage('/play/?plain', { storage: { 'hatdash.raceName': '"Sam"' } });
    await page.botRun({ seed: 7, ticks: 300 });
    assert.equal(page.eval('document.querySelector("#race-name").value'), 'Sam');
    page.eval('document.querySelector("#btn-race").click()');
    await page.advance(0);
    const text = page.clipboard.join('\n');
    const url = text.match(/https?:\S+/)[0];
    const back = race.parse(new URL(url).search);
    assert.equal(back.name, 'Sam');
    assert.equal(back.code, page.lastRun().code);
});
