# Contributing

There is no build step. Clone, serve the folder, edit, reload.

    python -m http.server 8777        # or: node tools/server.js 8787
    node tools/test.js                # the quick tests (about a second; or: npm test)
    node tools/test.js --full         # everything CI runs (about 2 minutes). docs/TESTING.md

New to the code? [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) is a tour: the
engine, replay codes, the referee, mods, and the three leaderboards.

## Write a mod

A mod is one file in `mods/` plus one line in `mods/index.json`. People switch
mods on from the list under the game, or with `/play/?mods=your-mod`.

```js
// mods/tiny.js
HatDash.registerMod({
    id: 'tiny',                 // same as the file name
    name: 'Tiny example',
    description: 'Counts jumps on the canvas.',
    author: 'you',
    gameplay: false,            // true if it can change anybody's score
    setup: function (game) {
        var jumps = 0;
        game.on('beginRun', function () { jumps = 0; });
        game.on('jump', function () { jumps++; });
        game.on('draw', function (ctx) {
            ctx.fillText('jumps: ' + jumps, 8, 14);
        });
    }
});
```

```json
{ "id": "tiny", "name": "Tiny example", "description": "Counts jumps on the canvas.", "author": "you", "gameplay": false }
```

The `index.json` fields: `id`, `name`, `description`, `author`, `gameplay`
(required, and they must match what the file registers), plus optional
`ranked` (gameplay mods only; `false` means the leaderboard refuses it),
`default` (cosmetic mods only; on for everybody, switched off by `?plain`;
the one visible default, Through the years, is also the page's *Look* switch) and
`hidden` (left out of the mod list). The last two are for things meant to be
found, and a new mod almost certainly does not want them.

The hooks, the `game` object and the rules are documented at the top of
[`play/js/mods.js`](play/js/mods.js) and in [`mods/README.md`](mods/README.md).
The existing mods are meant to be copied.

Two things that trip people up. `setup(game)` runs before `Runner.instance_`
exists and before the page decides whether the 2020 anti-cheat stays armed, so
anything that needs the running game (the DOM, the runner, panels) goes in the
`ready` hook. And a mod can add hats to the achievement grid with
`HatDash.hats.register({id, name, icon, desc, secret})` and `HatDash.hats.award(id)`;
register is a no-op for an id that exists.

**Cosmetic mods** (`gameplay: false`) draw, play sounds, add panels. They must
not change what happens to the unicorn. Scores stay in the normal category.

**Gameplay mods** (`gameplay: true`) change the rules. Runs get their own
leaderboard category named after the mod, and the referee loads your mod when it
re-runs a replay, so:

- `setup` has to work with no page (`game.headless` is true in the referee):
  keep DOM work behind that check or inside `draw`.
- be deterministic: use `game.rng()`, never `Math.random()`, never the clock.
- check it: `node tools/verify.js --bot 1 your-mod` prints a replay code played
  by the bot; `node tools/verify.js "<that code>"` must say `"ok": true`.

### How a mod gets accepted

1. Open a pull request with your file and your `index.json` line.
2. CI runs `node tools/check-mods.js` (run it yourself first; the pull request
   template has the checklist): the mod must load without a page, must
   not talk to the network or `eval` anything (mods run on the game's own
   origin), must not use `Math.random` or the clock if it is a gameplay mod, and
   if it is a ranked gameplay mod, a bot plays it and every replay has to
   verify.
3. A maintainer reads it (it is one file) and plays it. The bar is: it works,
   it is safe, and somebody will enjoy it. How, and what they check:
   [docs/REVIEWING.md](docs/REVIEWING.md) (maintainers try a pull request with
   `node tools/try-pr.js <number>`).

**The scan is a tripwire, not a guard.** `check-mods.js` looks for the obvious
(network calls, `eval`, `self['fe'+'tch']`, `.constructor(...)`, setting `src`
or `href`, navigation, HTML from strings, CSS `url()` to other hosts,
transcendental `Math` in gameplay code) and anyone determined can write their
way round a regular expression. A mod runs on the site's own origin, next to
players' saved scores and hats, and a ranked mod also runs inside the referee,
so **the real control is a maintainer reading the whole file** (CODEOWNERS
asks for that review on `mods/`, `play/js/`, `tools/` and `.github/`).
Reviewers: refuse minified or obfuscated code, read every line marked
`// reviewed: ...` (the escape for the scan) and every `cosmetic-ok`, and be
suspicious of string building around globals. Styles: use
`game.Runner.addStyles(css)`, not a `<style>` element (the play page's
Content-Security-Policy blocks those).
4. Merged mods show up in the list under the game. Popular ones get a button in
   the modes row.

Mark a gameplay mod `"ranked": false` in `index.json` if it is a sandbox whose
runs should not be on the leaderboard (see `workshop`).

You can also reach past the hooks: `game.internals` has `Trex`, `Obstacle`,
`Horizon` and friends, and monkey-patching them is in keeping with the history
of this game.

## Change the engine

`play/js/engine.js` is the 2020 file with a short list of changes (see its
header, [CHANGELOG.md](CHANGELOG.md) and
[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md#changing-the-engine-without-breaking-replays)).
Two rules:

1. If a change alters how an existing replay plays out, bump
   `Runner.ENGINE_VERSION` and say so in the pull request: old replay codes on
   the leaderboard will stop verifying.
2. `original/` is a museum. Nothing in it changes.

## Fix the story

`docs/HISTORY.md` and `history/index.html` are sourced from public posts. If you
were there and something is wrong or missing, open a pull request or an issue.
Link a source if one exists; say so if it is from memory.

## Style

Plain JavaScript that runs without transpiling, in the style of the file you are
editing. No dependencies.

## Talk, and be kind

Questions, ideas and show-and-tell go in
[Discussions](https://github.com/yellis/hat-dash/discussions); bugs and pull
requests go here. Everyone is expected to follow the
[code of conduct](CODE_OF_CONDUCT.md). A working exploit against the referee,
the leaderboard server or the site goes in a private report, not in
Discussions: see [SECURITY.md](SECURITY.md).
