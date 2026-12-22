# tests/

Run everything with `node tools/test.js` (quick) or `node tools/test.js --full`.
The guide is [docs/TESTING.md](../docs/TESTING.md).

    golden/replays.json        saved replay codes that must keep playing out exactly as recorded
    golden/golden.test.js      plays them through the referee (tools/verify.js)
    golden/regen.js            records them: --add for a new ranked mod; anything else only
                               with an ENGINE_VERSION bump or a deliberate mod rule change
    unit/*.test.js             page and logic tests (node:test); tools/test.js finds them all
    lib/page.js                boots the real page in Node with a small fake DOM, for unit tests
    lib/static-server.js       a tiny static file server for the browser smoke test
    smoke/                     helpers for tools/smoke.js (the browser smoke test)

Every `*.test.js` runs on its own (`node tests/unit/x.test.js`), writes
nothing inside the repository, and uses no network.
