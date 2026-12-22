# Reviewing a pull request

For the maintainer. Most pull requests will be a new mod: one file in `mods/`
and one line in `mods/index.json`. This is how to look at one without putting
your machine, your accounts or the players at risk.

## 1. Safety first

**A pull request from a stranger is untrusted code.** A mod runs on the
game's own origin, next to every player's saved scores and hats. A ranked mod
also runs inside the referee. And anything in `tools/` or `tests/` runs on
your computer, as you, the moment you run the tests.

**What CI proves.** `.github/workflows/test.yml` runs on `pull_request`, with
`permissions: contents: read`, `persist-credentials: false` and no secrets.
It never uses `pull_request_target` (which would hand the workflow a write
token and the secrets while running the pull request's code). The other
workflow, `leaderboard.yml`, runs only on a schedule or by hand, never for a
pull request. So a green tick means: the pull request's own code ran on
GitHub's machine, with nothing to steal, and the tests passed. CI also fails
any pull request that changes `leaderboard/`.

**First-time contributors.** On a public repository GitHub's default is that a
first-time contributor's workflow runs wait until you click *Approve and run*.
Approving runs the pull request's code on GitHub's machine (with the
read-only token above), not on yours. It is fine to approve once you have
glanced at the diff, but read `.github/` changes first: a pull request can
edit the workflow it is about to run. (While the repository is private, pull
requests from forks do not run workflows at all unless that is switched on in
the repository settings.)

**What CI cannot prove.** That the code is honest. The mod scan in
`tools/check-mods.js` is a tripwire: it catches the obvious and the lazy, and
anyone determined can write their way round a regular expression. A test only
checks what someone thought to test.

**The rules.**

- Read the whole diff before running anything locally. All of it.
- Refuse minified, obfuscated or generated code. If you cannot read it, it
  does not go in.
- A pull request that changes `.github/`, `tools/` or `tests/` (or
  `package.json`, `deploy/`, `_headers`, `wrangler.jsonc`) gets a slower,
  line-by-line review, because that code runs with your privileges or in
  CI or in the deploy. Do not open its worktree in an editor or agent that
  runs a folder's own config (`.vscode/tasks.json`, `.claude/settings.json`).

## 2. The routine

    node tools/try-pr.js 42          # pull request #42 (or: --branch some-branch)

It needs only Node and git; with the GitHub CLI (`gh`) installed and signed
in it also shows the title and the author. What it prints, in order:

1. **Fetching.** It fetches the pull request into a temporary ref
   (`refs/try-pr/42`) and checks it out, detached, in a separate folder under
   your temp directory. Your working folder, branch, index and stash are never
   touched.
2. **What this is and changed files, riskiest first:** workflows and config,
   then `tools/`/`tests/`, the engine and referee core, `leaderboard/` (never
   allowed), page code, mods (new, changed, `index.json`), the museum, docs.
3. **Warnings, worked out from the diff as text** (nothing from the pull
   request has run yet): a changed Content-Security-Policy, new images or
   binaries, minified-looking files, `// reviewed:` and `cosmetic-ok` lines
   (each one listed), a new mod marked `default` or `hidden`, new storage keys
   and keys not named after the mod, and your own copy of the `check-mods.js`
   scan applied to the new mod files.
4. **Stop.** It prints the command to read the whole diff and the pull
   request's link, and asks. The default is No. If the pull request touches
   `.github/`, `tools/` or `tests/` it says so in capitals.
5. **Tests.** The steps come from *your* `node tools/test.js --list`. A step
   runs only if its scripts are identical to yours; one the pull request
   changed is listed as "not run automatically". Each step runs in a child
   `node` with an empty home folder, no tokens in its environment, and Node's
   permission model: it may read the worktree and nothing else, and may not
   write files, start programs or threads. That is a seat belt, not a
   guarantee: it does not block the network, it follows symbolic links, and
   the browser later runs the page code for real. Then your browser smoke test
   (`tools/smoke.js`) runs against the pull request's pages, if you have
   Chrome or Edge. For a failed step it prints the failing tests (name, error,
   file and line) and the totals, and the run ends with exit code 1.
6. **Serving.** Your own static server serves the worktree on port 8790 and
   prints links: `/play/?mods=<each new or changed mod>`, `/play/` and
   `/wardrobe/`. Saved scores and hats live in the browser's `localStorage`,
   which is kept per origin, and `http://localhost:8777` and
   `http://localhost:8790` are different origins, so the pull request's code
   cannot read or damage your real saved game. Add `--open` to get a separate
   Chrome or Edge window with a throwaway profile (no cookies, logins or
   extensions), deleted afterwards.
7. **Ctrl+C** stops the server and removes the worktree, the temporary ref and
   the temp folders. `--keep` keeps them; `node tools/try-pr.js --clean`
   removes anything left from earlier runs.

Other switches: `--full` (every test step, a few minutes), `--yes` (skip the
question, for when you have already read the diff), `--no-tests`,
`--no-serve`, `--port <n>`.

**In the browser:** switch the mod on, off, and together with two or three
others; play a few runs, into the night and back; try Large and Full screen;
look at the result card and the Wardrobe; keep the console open (F12) and
look for errors and CSP reports. For anything that draws, also look at it on
a phone (below).

## 3. The checklist for a mod

- **Cosmetic or gameplay, truthfully.** A "cosmetic" mod (`gameplay: false`)
  only draws, plays sounds or adds panels. One that touches the runner or the
  obstacles, calls `game.rng()` (that takes random numbers from the course and
  changes it), returns `false` from `crash`, or presses keys is a gameplay mod,
  whatever it says.
- **Gameplay mods are deterministic.** Randomness only from `game.rng()`; no
  `Math.random`, `Date`, `performance.now` or timers; no transcendental `Math`
  (`sin`, `pow`, `sqrt`...) or `**` outside drawing code (and then marked
  `cosmetic-ok`); rule changes inside hooks (`beginRun`, `tick`, `crash`...),
  not page events; drawing behind `if (!game.headless)`; it works headless:
  `node tools/verify.js --bot 1 <id>` and feeding that code back to
  `node tools/verify.js` says `"ok": true`.
- **No network, no other origins.** No `fetch`, `XMLHttpRequest`, `WebSocket`,
  `sendBeacon`, `new Image().src = ...`, `<link>`/`<script>`/`<iframe>`, CSS
  `url()` to another host, `postMessage`, navigation, `eval` or strings
  turned into code. Be suspicious of string building around globals
  (`self['fe' + 'tch']`). Read every `// reviewed:` line as if it were the
  attack.
- **Storage.** Keys are named after the mod (`HatDash.store.set('<id>.best')`),
  and it does not read or list other keys: the game's (`stats`, `hats`,
  `look`, `practice`...) or another mod's.
- **Phones.** Nothing allocated in `tick` or `draw` (no new arrays, objects,
  gradients or strings per frame); no layout reads (`getBoundingClientRect`,
  `offsetWidth`) per frame; offscreen canvases scaled for Large (see
  `mods/README.md`, "Drawing at every size"). Run the relevant parts of
  [MOBILE-CHECKLIST.md](MOBILE-CHECKLIST.md) on a real phone.
- **Readable.** The rules are written for *Through the years* in
  `mods/README.md` ("Writing a year") and in code at the top of
  `mods/time-machine.js`. For any mod that draws, check by eye: the unicorn and
  the obstacles stay the highest-contrast things on screen, in day and night
  and in the years' looks; nothing decorative looks like an obstacle (stacked
  and upright on the lane); nothing covers the unicorn or the next obstacle;
  floating things stay high (above y 45 in the 600×150 world); text is
  readable at Normal size; motion calms down under
  `prefers-reduced-motion: reduce` (`mods/confetti.js` shows how).
- **Licence and IP.** Art, sounds and text are the author's own or under a
  licence compatible with the project's, and credited in
  `THIRD-PARTY-NOTICES.md`. No Stack Exchange or other third-party artwork
  that is not already cleared there. Ask where an image came from.
- **Hats.** Registered with `HatDash.hats.register({...})` only when
  `HatDash.hats` exists (not headless), with an id of its own, and awarded
  only when `HatDash.runCounts()` is true (not for bot, cheat or practice
  runs).
- **`index.json`** matches what the file registers (`id`, `name`,
  `description`, `author`, `gameplay`), and `ranked`, `default` and `hidden`
  make sense. A new mod almost never wants `default` or `hidden`.
- **Docs.** `mods/README.md` if it adds a pattern others will copy;
  `CHANGELOG.md` for anything players notice.
- **Engine changes** (`play/js/engine.js`, `sim.js`, `mods.js`): if old replays
  would play out differently, `Runner.ENGINE_VERSION` is bumped and the pull
  request says so. The golden replays (`tests/golden/`, see
  [TESTING.md](TESTING.md)) were **not** regenerated just to make a failure
  go away: that is only legitimate together with an `ENGINE_VERSION` bump, or
  for a mod whose rules were deliberately changed and whose old board is being
  retired.

## 4. Merging

- **Squash and merge** (`gh pr merge 42 --squash`), so `main` gets one
  commit per pull request. Keep the author's name on the commit (GitHub does
  this when squashing) and add `Co-authored-by:` for anyone else who helped.
- Credit them: the `author` field in `index.json`, and a line in
  `CHANGELOG.md`.
- After merging, watch: the next CI run on `main`, the next leaderboard
  referee run (for a ranked mod), and the live site's console with the mod
  switched on. If something is wrong, revert first and talk second.

`try-pr` prints the `gh pr review` and `gh pr merge` commands as a reminder.
It never runs them.

## 5. Why there are no preview deployments for pull requests

A link per pull request on Cloudflare would be convenient, but deploying
needs the Cloudflare API token, and a workflow started by a fork's pull
request correctly gets no secrets. The ways round that,
`pull_request_target` or a privileged `workflow_run` job that picks up the
fork's build, are exactly the patterns that leak tokens or publish
unreviewed code under your account. So for now the answer is local:
`tools/try-pr.js`.

A possible later step, if it is ever worth it: a `workflow_dispatch` workflow,
"preview pull request N", that you start by hand after reading the diff. It
would check out the pull request's files as data, never run its code or
scripts in the job that holds the token, and only upload the static files to
the password-protected preview Worker (`docs/GO-LIVE.md`, "The private
preview"). It has not been built.
