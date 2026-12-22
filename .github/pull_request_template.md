<!-- Thanks! Delete whatever does not apply. The maintainer reviews with
     docs/REVIEWING.md; this checklist is the same list from your side. -->

## What is this?

- [ ] A new mod
- [ ] A change to an existing mod
- [ ] A change to the game / engine
- [ ] A correction or addition to the story
- [ ] Something else

What does it do, and why is it fun?

## Tests

- [ ] `node tools/test.js` passes (or `npm test`; no install needed)
- [ ] `node tools/test.js --full` passes (everything CI runs, about 2 minutes)

## For a mod

- [ ] One file in `mods/`, one entry in `mods/index.json`, and the entry matches what the file registers
- [ ] It is not minified or generated: a person can read every line
- [ ] Cosmetic (`"gameplay": false`) really is: it does not touch the runner or obstacles, call `game.rng()`, return `false` from `crash` or press keys
- [ ] Gameplay (`"gameplay": true`): only `game.rng()` for randomness, no clock, no transcendental `Math` outside drawing code, logic in hooks, works headless; `node tools/verify.js --bot 1 my-mod` gives a code that `node tools/verify.js "<code>"` says is `"ok": true`
- [ ] No network or other hosts (no `fetch`, image/script `src` to anywhere, `eval`); every `// reviewed:` line says why
- [ ] Its storage keys are named after it, and it does not read the game's or other mods' keys
- [ ] Nothing allocated every frame; it is fine on a phone
- [ ] It is easy to see in day and night and in the years' looks, never covers the unicorn or the next obstacle, nothing decorative looks like an obstacle, and it calms down with reduced motion
- [ ] Any hats are registered only when `HatDash.hats` exists and awarded only when `HatDash.runCounts()` is true
- [ ] Not `default` or `hidden` (or I explained why)
- [ ] I tried it at `/play/?mods=my-mod`, alone and with other mods

## Art, sound, text from anywhere else

- [ ] It is all my own, or I said where it is from and its licence, and added it to `THIRD-PARTY-NOTICES.md` (no Stack Exchange or other third-party artwork)

## For an engine change

- [ ] If old replay codes play out differently now, `Runner.ENGINE_VERSION` is bumped and I said so here
- [ ] I did not regenerate the golden replays (`tests/golden/`) to make a failure go away (see `docs/TESTING.md`)

## Docs

- [ ] `mods/README.md` / `CHANGELOG.md` updated if players or mod authors would notice
