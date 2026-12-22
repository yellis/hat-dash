# Testing Hat Dash

Nothing to install but Node (version 22 or newer). No `npm install`: the
tests use only what comes with Node.

    node tools/test.js            # quick: about a second. Run it all the time.
    node tools/test.js --full     # everything CI runs: about two minutes. Run it before a pull request.
    node tools/test.js --browser  # also the browser smoke test (needs Chrome, Edge or Chromium)

If you like npm, the same commands are `npm test`, `npm run test:full` and
`npm run test:browser`. They are only shortcuts: `package.json` has no
dependencies and never will.

Each run ends with a table, one line per step, and exits with code 0 when
everything passed (a skipped step is fine) or 1 when something failed. When a
step fails, its whole output is printed above the table.

## What each step proves

| Step | Mode | Time | What a pass means |
|---|---|---|---|
| syntax | quick | < 1 s | Every script in `play/js`, `mods`, `tools`, `tests`, `types`, `wardrobe` and `deploy/preview` parses. Nothing is run. |
| mods index | quick | < 1 s | `mods/index.json` is valid, every entry has its fields, and it lists exactly the files in `mods/`. |
| golden replays (short set) | quick | < 1 s | A dozen saved replay codes still play out tick for tick as they were recorded (see below). |
| unit tests | quick | seconds | Every `tests/unit/*.test.js` passes: the real page, booted headless in Node, does what it should. |
| preview Worker test | full | < 1 s | The password gate in front of the private preview (`deploy/preview/`) behaves. |
| golden replays (full set) | full | ~1 s | All the saved replays, including a ten-minute run. Replaces the short set. |
| mod check | full | ~80 s | Every mod loads without a page, matches `index.json`, passes the safety scan, and the bot's runs with each ranked mod verify (`tools/check-mods.js`). |
| referee selftest | full | ~100 s | Bots play many games, with every ranked mod and every pair and triple of them; every replay verifies, forgeries do not, a mod cannot reach outside its sandbox, the bot league ranks correctly (`tools/verify.js --selftest`). |
| browser smoke | --browser | ~30 s | The real pages in a real headless browser: no console errors, failed requests or CSP violations, a short run, the result card. |

In `--full` the four slow steps run side by side, so the whole run takes
about as long as the slowest one. `node tools/test.js --list` prints the steps
as JSON (`tools/try-pr.js` uses it to run them on a pull request).

## Golden replays

A score on a leaderboard is a replay code: the course's seed and every key
press. The referee (`tools/verify.js`) plays it again through the engine,
and the unicorn has to crash on exactly the same tick with exactly the same
score. So if any change to the engine, or to a gameplay mod, makes a run play
out even slightly differently, every score already on the boards stops
verifying.

`tests/golden/replays.json` holds 24 replay codes recorded once by the
built-in bot at fixed seeds: plain runs of several lengths, touch-screen
runs, every ranked gameplay mod on its own, some pairs and triples of mods,
and the autopilot's ten-minute daily run. `tests/golden/golden.test.js` plays
every one again and expects the same result. It also fails when
`Runner.ENGINE_VERSION` changes, and when a ranked mod has no golden case.

### When a golden replay fails

It means: **your change alters how the game plays out**. Real players' scores
would stop verifying. In almost every case the right fix is to find what you
changed that the simulation can feel and undo it or move it into drawing code.
The usual suspects:

- a new call to `rng()` (or one moved), in a cosmetic mod or the page: it
  shifts every random number after it. Cosmetic randomness uses `Math.random`.
- a change to a speed, gravity, gap, size or timing constant;
- a change to what a fresh run starts with, or to the order things happen in
  a tick.

The failure prints the name of the case, what the referee said, and the full
code, so you can replay it yourself:

    node tools/verify.js "HD1:..."

What it looks like, after changing one number in `play/js/engine.js`
(`GAP_COEFFICIENT` from 0.65 to 0.66; trimmed):

```
not ok 4 - golden: classic 20 s
  error: |-
    The golden replay "classic 20 s" no longer plays out as recorded.
      recorded:  208 points, crash on tick 1216, board classic
      now:       rejected by the referee: run ended at tick 931, code says 1216
      the code (paste it into: node tools/verify.js "<code>"):
    HD1:1dakd0e:1216:208:0::267J5j8D8d36J5j8D8d53J5j...

===== 18 of 24 golden replays no longer play out as recorded =====
  ✗ classic 20 s: run ended at tick 931, code says 1216
  ✗ classic 1 min: run ended at tick 763, code says 3607
  ✗ mod moon: run ended at tick 2008, code says 2775
  ...
  ✗ autopilot daily 2026-01-15, ten minutes: run ended at tick 573, code says 36019

This change alters how runs play out, so scores already on the leaderboards would stop verifying.
Undo it; if it is meant, read docs/TESTING.md, "When a golden replay fails" first.
```

### When re-recording is legitimate

`node tests/golden/regen.js` re-records the goldens. It is **not** a way to
make the test pass. It is right only when you have decided that old replays
may break, and there are just two such cases:

1. **An engine change on purpose**, with a `Runner.ENGINE_VERSION` bump at the
   bottom of `play/js/engine.js` (rules in
   [ARCHITECTURE.md](ARCHITECTURE.md), "Changing the engine without breaking
   replays"). Then: `node tests/golden/regen.js` (everything). Every score on
   every board stops verifying; the hosted server tells old pages to reload.
2. **A gameplay mod whose rules you changed on purpose.** Then:
   `node tests/golden/regen.js --mod <id>` (only the cases that use that mod).
   Every score on that mod's boards, and on every combination that includes
   it, stops verifying. Say so in the pull request; the maintainer decides.

**A new ranked gameplay mod** is different: it has no scores to break yet.
Its pull request runs `node tests/golden/regen.js --add`, which adds a case
for every ranked mod that has none and never changes an existing case, and
commits `tests/golden/replays.json` along with the mod.

Re-recording is deterministic: on an unchanged engine it produces the same
file byte for byte, and it reports which cases changed.

## Add a test

A test is a file named `something.test.js` that uses Node's built-in test
runner. Put page and logic tests in `tests/unit/`: `tools/test.js` finds
every `tests/unit/*.test.js` by itself.

```js
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');      // the repo (or a copy of it)
const { botPlay, verify } = require(path.join(ROOT, 'tools', 'verify.js'));

test('ten seconds of the bot on the moon makes a replay that verifies', () => {
    const out = botPlay(42, ['moon'], 60 * 10);      // seed, mods, ticks (60 a second)
    const v = verify(out.code);
    assert.equal(v.ok, true, 'the referee rejected the bot run: ' + v.reason);
});
```

Run it alone with `node tests/unit/your.test.js`. Rules, so the suite stays
reliable for everybody:

- No writing inside the repository, no network, no dependence on the clock or
  the time zone (pin dates: CI runs in UTC).
- Find files from `__dirname` as above, never from the current folder.
- A failure message says what the reader should do next, in plain words.
- Testing the real page: `tests/lib/page.js` boots `play/index.html` in Node
  with a small fake DOM (see the files in `tests/unit/` for examples).

## The browser smoke test (optional)

[`tools/smoke.js`](../tools/smoke.js) opens the real pages in an installed
Chrome, Edge or Chromium, headless, over a local server, and fails on console
errors, failed requests, CSP violations or a run that does not produce a
result card. It installs nothing: it uses the browser you already have
(`CHROME_PATH` picks one). Without a browser `node tools/test.js --browser`
marks it skipped instead of failing (`--require-browser` makes that a
failure); CI has Chrome, so there it must pass. `node tools/smoke.js --headed` shows the window.

## The type check (optional)

`npm run typecheck` checks the mod API declarations in `types/` with the
TypeScript compiler, fetched for the occasion by `npx` (nothing is added to
the repository). It is optional and not part of `tools/test.js`. Why the game
stays JavaScript, and how mod authors get editor help from the types:
[TYPESCRIPT.md](TYPESCRIPT.md).

## CI

`.github/workflows/test.yml` runs on every push and pull request, in two jobs
side by side: `node tools/test.js --full`, and the browser smoke test on its
own (`node tools/smoke.js`, where a missing browser is a failure). Pull
requests get a read-only token and no secrets.
