# TypeScript and Hat Dash

**Short version:** Hat Dash stays JavaScript. It ships hand-written type
declarations for the mod API instead, so mod authors get editor completion and
mistake-spotting with nothing to install. A full conversion is not ruled out
forever; the last section says what it would take.

## The question

"Can we refactor it all to TypeScript?" The honest answer is yes, it could be
done, and no, it should not be done now. The point of types here is to help
people write mods. There is a much cheaper way to get that.

## Why not convert

1. **Fork it, serve the folder, play.** Today the game is plain files. What the
   browser runs is exactly what is in the repository, with no build step and
   no npm dependencies. Anyone can fork it and serve the folder as it is.
   TypeScript needs a compile step, or a tool that strips types, before a
   browser can use it.
2. **Review is a security review.** Reviewing a mod means reading the whole
   file before it runs for every player. If a compile step sat between the
   diff and the browser, a reviewer would be reading something other than what
   executes, or would have to trust a generated copy.
3. **The engine is a 2020 artifact that replays depend on.** `play/js/engine.js`
   must behave bit for bit as it does now, because every replay on the
   leaderboard is re-run through it. A mass conversion touches 3,200 lines whose
   whole value is that nothing changes. All risk, no player-visible gain.
4. **Mods are single plain files by hobbyists.** "One file, no tooling" is the
   contribution model. Asking for a toolchain or a `.ts` file would lose
   contributors for little in return.
5. **The real benefit is the mod API.** That is a small surface: `registerMod`,
   `game`, the hooks, a few engine classes. A `.d.ts` file and some comments
   cover it without touching any of the above.
6. **Other work was in flight.** Several sessions were editing the game files at
   the time of the decision, so converting them would have collided.

## What was done instead

- [`types/hatdash.d.ts`](../types/hatdash.d.ts): hand-written declarations for
  the globals `HatDash`, `Runner` and `HatDashSim`. `game.on('crash', ...)`
  knows its arguments from the hook name. Each item has a comment saying what
  it is for and the rule that goes with it (for example: gameplay mods use
  `game.rng()`, cosmetic mods never call it). The engine's own names are kept,
  typos included (`Trex`, `INIITAL_JUMP_VELOCITY`).
- [`tsconfig.json`](../tsconfig.json): for the optional check.
- [`types/example-mod.js`](../types/example-mod.js): a small, complete,
  commented mod. It is the template to copy, and it is how the declarations
  test themselves.

### For a mod author

Paste two lines at the top of your mod:

```js
// @ts-check
/// <reference path="../types/hatdash.d.ts" />
```

That is all. In VS Code (or any editor using TypeScript's language service)
you now get completion for `game.`, for the hook names, for what each hook
receives, and for `runner.tRex`, `obstacle.typeConfig` and so on, plus red
underlines for a misspelt hook (`'landed'`) or a wrong argument type. Nothing
is installed; the editor already contains TypeScript. The game ignores both
lines: they are comments.

To check from a terminal (optional, needs Node and network once):

```
npx --yes -p typescript tsc --noEmit -p tsconfig.json
```

It takes a couple of seconds, writes nothing, and is also `npm run typecheck`.
It checks the declarations and `types/example-mod.js`. A mod in `mods/` is
checked only when it has `// @ts-check` on its first line. It is never part of
`npm test`, and never a build: the game never reads `tsconfig.json`.

Choices made so a hobbyist is not buried in noise: `strictNullChecks` is off
(code like `var run = null;` then assigning later is everywhere in the mods),
and so is `noImplicitAny`. Page-only members (`HatDash.hats`, `toast`,
`addPanel`, `store`, `runCounts`, `mode`, `modIndex`, `tainted`) are declared
optional and documented as absent headless, but with null checks off the editor
will not make you guard them. The rule still stands: check they exist, or keep
the code behind `if (!game.headless)`.

`tools/` is not included. Checking it properly needs `@types/node`, which is a
dependency, and the project has none. Add it only if tools grow enough to want it.

## What it does not do

Types are erased. They prove nothing about determinism, about whether a mod's
replays verify, or about whether it is safe. The referee
(`node tools/verify.js`, including `--selftest`), the golden replays in
`tests/golden/` and the review of the mod's code do that. The declarations
also describe the engine only as far as mods use it; the rest of each engine
class is `any`.

## If a full conversion is still wanted later

What it would involve, honestly:

- **Option A, compile.** Write `.ts` and compile to `.js`.
  - *Commit the output:* the repository still serves as is, but every change
    is two files, and a reviewer must trust that the `.js` matches the `.ts`
    (CI could check that it does). Mod review is then reading generated code or
    reading the `.ts` and trusting the build.
  - *Build in CI only:* the repository no longer runs without a build, so "fork
    and serve the folder" is gone, and what the browser runs is not in the repo.
- **Option B, erasable syntax.** Write only type annotations that can be
  deleted (TypeScript 5.8's `erasableSyntaxOnly` enforces this: no enums,
  namespaces, or parameter properties) and strip them. Node can run such files
  directly: type stripping is on by default from Node 22.18 (before that, 22.6+
  needs `--experimental-strip-types`; checked here on 22.22). Browsers cannot,
  so pages still need a strip step, or the stripped `.js` committed. Smaller
  than A, with the same fork-and-serve cost for pages.
- **Order, lowest risk first.**
  1. `tools/` (Node only, runs type-stripped `.ts` directly on 22.18 or later).
  2. Page files one at a time, behind the test suite.
  3. Mods last, or never: they stay plain files.
  4. The engine last, or never. Safety net throughout: the golden replays
     (`tests/golden/`) and `node tools/verify.js --selftest`; any difference in
     a golden replay means stop.
- **Size** (lines of `.js`, counted with `find <dir> -name "*.js" | xargs cat | wc -l`):
  page code `play/js` about 9,100 (engine alone 3,200); `mods/` about 9,400;
  `tools/` about 4,700; `wardrobe/` about 2,900; tests about 600 and growing.
  Roughly 27,000 lines in all, nearly all of it needing types written, none of
  it with any gain for players.

**Recommendation:** revisit only if the mod API grows large, or several regular
contributors ask for it. Until then the `.d.ts` gives most of the benefit at
none of the cost.
