/*
 * Hat Dash - site configuration.
 *
 * The site runs the hosted leaderboard (api.hat-dash.com, from 17 Dec 2026).
 * With both lines below commented out the game goes back to the GitHub-issue
 * leaderboard (docs/LEADERBOARD.md, Option A), exactly as before.
 *
 * The hosted leaderboard (deploy/README.md, step 5) needs:
 *   api             the hosted server, https only, ending in /api
 *   leaderboardUrl  scores.json in the scores repository's GitHub Pages site
 *                   (the play page asks the server first, GET api/scores, and reads
 *                   this file when that fails or Ranked is off; the home page reads this)
 *
 * and add both origins to connect-src in the Content-Security-Policy line at
 * the top of play/index.html (the page may talk to no other host):
 *   connect-src 'self' https://scores.your-domain.example https://YOUR-USER.github.io;
 *
 * These can only be set here, never from the page's address. Ranked is on
 * by default; a player who switches it off (above the game) plays casually
 * and the page never calls the server for them.
 */
window.HatDash = window.HatDash || {};
HatDash.config = Object.assign(HatDash.config || {}, {
    // GitHub-issue leaderboard only: set to false while the referee is switched
    // off (the LEADERBOARD repository variable), so the result card does not
    // offer "Submit to the leaderboard" for issues nobody will process.
    issueSubmissions: false, // the GitHub referee is switched off (LEADERBOARD=off); remove this line when it is on

    // the hosted leaderboard: the Lightsail box behind Cloudflare, and the board on
    // the hatdash-scores repository's Pages site (docs/GO-LIVE.md, section 4)
    api: 'https://api.hat-dash.com/api',
    leaderboardUrl: 'https://board.hat-dash.com/scores.json'
});
