/*
 * Cheat codes (play/js/cheats.js) and the rule at the top of play/js/ui.js
 * for sharing the keyboard between letter shortcuts and typed codes:
 *   1. a letter that continues or completes a code is never a shortcut,
 *   2. a letter that can begin a code waits 0.6 s, and is dropped if the next
 *      key carries a code on,
 *   3. no shortcut in a text box.
 * Everything is typed as real keydown/keyup events through the page's own
 * listeners, on the page's clock (no real time passes).
 *
 *     node tests/unit/cheats.test.js
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { bootPage } = require('../lib/page.js');
const { verify } = require('../../tools/verify.js');

async function codesOf() {
    const page = await bootPage('/play/?plain');
    return page.eval('HatDash.cheats.codes.map(function (c) { return { id: c.id, seq: c.seq, kind: c.kind }; })');
}
const found = (page) => page.eval('HatDash.cheats.state().found');

/** what a stray shortcut would change */
function snapshot(page) {
    return {
        muted: page.eval('Runner.muted'),
        size: page.eval('HatDash.ui.size.get()'),
        storedSize: page.stored('size') === undefined ? null : page.stored('size'),
        href: page.window.location.href,
        navigations: page.navigations.slice(),
        paused: page.eval('!!Runner.instance_.paused'),
        pausedClass: page.document.body.classList.contains('paused'),
        crashed: page.eval('!!Runner.instance_.crashed'),
        clipboard: page.clipboard.length,
        dialogs: page.$$('dialog[open]').length,
        sizeToasts: page.toasts().filter((t) => /full screen|larger game|size/i.test(t)).length
    };
}

test('typing a code\'s letters triggers it', async () => {
    const page = await bootPage('/play/');
    await page.type('WHOAMI');
    assert.deepEqual(found(page), ['whoami']);
    assert.match(page.toasts().join(' '), /Sparkles/);
});

test('a gameplay code typed during a run taints that run at once', async () => {
    const page = await bootPage('/play/');
    page.startRun({ seed: 1234 });
    page.step(30);
    await page.type('GOWILD');
    assert.equal(page.eval('HatDash.tainted'), true);
    assert.deepEqual(page.eval('HatDash.cheats.state().active'), ['gowild']);
    assert.equal(page.runner.tRex.config.GRAVITY, 0.2);
    assert.equal(page.eval('Runner.antiCheat'), false, 'the 2020 checks are off while the code is on');
});

test('typing in a text box does not trigger a code', async () => {
    const page = await bootPage('/play/');
    const input = page.document.createElement('input');
    page.document.body.appendChild(input);
    input.focus();
    const before = snapshot(page);
    await page.type('WHOAMI', { target: input });
    await page.type('TMP', { target: input });
    await page.advance(1000);
    assert.deepEqual(found(page), []);
    assert.deepEqual(snapshot(page), before, 'no shortcut fired either');
});

test('a shortcut letter that begins no code fires at once (T: Large size)', async () => {
    const page = await bootPage('/play/');
    const codes = page.eval('HatDash.cheats.codes.map(function (c) { return c.seq[0]; })');
    assert.ok(codes.indexOf('T') < 0, 'this test assumes no code starts with T');
    const before = page.eval('HatDash.ui.size.get()');
    page.key('KeyT');
    assert.notEqual(page.eval('HatDash.ui.size.get()'), before);
});

test('a letter that begins a code waits 0.6 s before its shortcut fires (M: sound)', async () => {
    const page = await bootPage('/play/');
    assert.ok(page.eval('HatDash.cheats.codes.some(function (c) { return c.seq[0] == "M"; })'), 'a code starts with M');
    assert.equal(page.eval('Runner.muted'), false);
    page.key('KeyM');
    await page.advance(599);
    assert.equal(page.eval('Runner.muted'), false, 'not yet');
    await page.advance(1);
    assert.equal(page.eval('Runner.muted'), true, 'after 0.6 s');
    assert.equal(page.$('#btn-mute').textContent, 'Sound: off');
});

test('the waiting shortcut is dropped when the next key carries a code on (M, E)', async () => {
    const page = await bootPage('/play/');
    page.key('KeyM');
    await page.advance(150);
    page.key('KeyE');
    await page.advance(2000);
    assert.equal(page.eval('Runner.muted'), false);
});

test('the waiting shortcut fires at once when the next key carries no code on (M, X)', async () => {
    const page = await bootPage('/play/');
    page.key('KeyM');
    await page.advance(100);
    page.key('KeyX');
    assert.equal(page.eval('Runner.muted'), true);
});

test('the shortcuts the next test watches really work here (so it cannot pass by accident)', async () => {
    const page = await bootPage('/play/');
    page.startRun({ seed: 1234 });
    page.step(20);
    page.key('KeyP');
    await page.advance(700); // P can begin a code (PRISM): it waits
    assert.equal(page.eval('Runner.instance_.paused'), true, 'P paused the run');
    assert.equal(page.document.body.classList.contains('paused'), true);
    page.key('KeyP');
    await page.advance(700);
    assert.equal(page.eval('Runner.instance_.paused'), false, 'P again carried on');
    await page.runUntilCrash();
    await page.advance(2000);
    page.key('KeyC');
    await page.advance(10);
    assert.equal(page.clipboard[page.clipboard.length - 1], page.eval('HatDash.lastCode'), 'C copied the replay code');
    page.key('KeyR');
    await page.advance(700);
    assert.equal(page.eval('Runner.instance_.crashed'), false, 'R ran again');
    page.runner.gameOver();
    await page.advance(2000);
    page.key('KeyD');
    await page.advance(700);
    assert.equal(page.navigations.length, 1, 'D went to the daily course');
    assert.match(page.navigations[0], /[?&]daily/);
});

test('no letter of any fully typed code fires a shortcut: start screen, mid-run and after a run, slow and fast', async () => {
    const codes = await codesOf();
    assert.ok(codes.length >= 10, 'the codes are there: ' + codes.length);
    for (const c of codes) {
        for (const gap of [40, 250]) {
            const page = await bootPage('/play/');
            const where = c.id + ' typed ' + gap + ' ms apart';
            // arrows are game keys too (that is tradition): Up starts the game, jumps, and runs
            // again after a crash. That is the game, not a shortcut, so the run's state is left out.
            const arrows = c.seq.some((t) => /^(up|down|left|right)$/.test(t));
            const snap = (p) => {
                const s = snapshot(p);
                if (arrows) { delete s.crashed; delete s.paused; delete s.pausedClass; }
                return s;
            };

            let before = snap(page);
            await page.type(c.seq, { gap });
            await page.advance(1000);
            assert.ok(found(page).indexOf(c.id) >= 0, where + ' on the start screen: the code was recognised');
            let after = snap(page);
            // an arrow key is also a game key: on the start screen it may start the game, which is not a shortcut
            assert.deepEqual(after, before, where + ' on the start screen');

            page.startRun({ seed: 1234 });
            page.step(20);
            before = snap(page);
            await page.type(c.seq, { gap });
            await page.advance(1000);
            after = snap(page);
            assert.deepEqual(after, before, where + ' during a run');

            if (!page.runner.crashed) {
                // (LOCKED makes the unicorn invincible: end that run the runner's own way)
                page.step(3000);
                if (!page.runner.crashed) page.runner.gameOver();
                await page.advance(0);
            }
            await page.advance(2000); // past the restart guard: R would restart now
            before = snap(page);
            await page.type(c.seq, { gap });
            await page.advance(1000);
            after = snap(page);
            assert.deepEqual(after, before, where + ' after a run');
            assert.deepEqual(page.errors, [], where + ': no errors');
        }
    }
});

test('a gameplay code lasts one run: the next run is clean, with everything put back, and verifies', async () => {
    const page = await bootPage('/play/?classic');   // the classic board is the guarded one
    assert.equal(page.eval('Runner.antiCheat'), true);
    const proto = page.eval('typeof Object.getPrototypeOf(Runner.instance_).step');
    page.startRun({ seed: 1234 });
    const gravity = page.runner.tRex.config.GRAVITY;
    page.step(30);
    await page.type('GOWILD');
    await page.advance(300);
    await page.type('RATELIMIT');
    assert.equal(page.eval('HatDash.tainted'), true);
    assert.equal(page.eval('Runner.instance_.hasOwnProperty("step")'), true, 'RATELIMIT patched this runner');
    const cheated = await page.runUntilCrash();
    assert.match(page.text('#result-verdict'), /Cheat code used/);
    assert.equal(page.stored('stats'), undefined, 'the cheated run is not recorded');
    // put back at game over
    assert.equal(page.eval('Runner.antiCheat'), true, '2020 checks back on');
    assert.equal(page.eval('Runner.instance_.hasOwnProperty("step")'), false, 'step() is the engine\'s again');
    assert.equal(proto, 'function');
    assert.equal(page.runner.tRex.config.GRAVITY, gravity, 'gravity back');
    assert.deepEqual(page.eval('HatDash.cheats.state().active'), []);

    // the next run: clean, recorded, and the same as a run on a page that never saw a cheat
    page.startRun({ seed: 1234 });
    assert.equal(page.eval('HatDash.tainted'), false);
    const clean = await page.runUntilCrash();
    assert.equal(page.stored('stats').games, 1, 'recorded');
    assert.equal(page.text('#result-verdict').indexOf('Cheat'), -1);
    const v = verify(clean.code);
    assert.equal(v.ok, true, 'the next run verifies: ' + v.reason);

    const fresh = await bootPage('/play/?classic');
    fresh.startRun({ seed: 1234 });
    const control = await fresh.runUntilCrash();
    assert.equal(clean.code, control.code, 'identical to a run on a fresh page');
    assert.ok(cheated.code);
});

test('a gameplay code typed before a run is armed for the next run only', async () => {
    const page = await bootPage('/play/');
    await page.type('BOUNTY');
    assert.deepEqual(page.eval('HatDash.cheats.state().armed'), ['bounty']);
    assert.equal(page.eval('HatDash.tainted'), undefined, 'nothing tainted before the run');
    page.startRun({ seed: 1234 });
    page.step(2);
    assert.equal(page.eval('HatDash.tainted'), true, 'the armed code took effect');
    await page.runUntilCrash();
    page.startRun({ seed: 1234 });
    page.step(2);
    assert.equal(page.eval('HatDash.tainted'), false, 'the run after is clean');
    assert.deepEqual(page.eval('HatDash.cheats.state().armed'), []);
});

test('a cosmetic code does not taint (MEGAHAT), and typing it again switches it off', async () => {
    const page = await bootPage('/play/');
    page.startRun({ seed: 1234 });
    page.step(30);
    await page.type('MEGAHAT');
    assert.equal(page.eval('HatDash.cheats.state().look.scale'), 2);
    assert.equal(page.eval('!!HatDash.tainted'), false);
    await page.advance(3000);
    await page.type('MEGAHAT');
    assert.equal(page.eval('HatDash.cheats.state().look.scale'), 1);
    const run = await page.runUntilCrash();
    assert.equal(page.stored('stats').games, 1, 'the run counted');
    assert.equal(verify(run.code).ok, true);
});

test('the Konami code typed with the arrow keys opens the console and finds the back door', async () => {
    const page = await bootPage('/play/');
    await page.type(['up', 'up', 'down', 'down', 'left', 'right', 'left', 'right', 'B', 'A']);
    assert.ok(found(page).indexOf('konami') >= 0);
    assert.equal(page.eval('HatDash.cheats.state().console'), true);
    assert.equal(typeof page.stored('hatprog').backdoor, 'number');
});
