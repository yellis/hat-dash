/*
 * Hat Dash - EXAMPLE private judge for the hosted leaderboard.
 *
 * ############################################################################
 * #  THIS FILE IS AN EXAMPLE AND IT IS PUBLIC. DO NOT PUT REAL RULES HERE.    #
 * #                                                                          #
 * #  Real rules go in private/judge.js on the server (that path is in        #
 * #  .gitignore). Never commit it, never push it, never paste it into an      #
 * #  issue. A judge whose rules are known is a checklist for bot authors.     #
 * ############################################################################
 *
 * How it fits in (tools/hosted/judge.js has the details):
 *
 *   1. Every run is played back by the public referee (tools/verify.js).
 *      A run that does not replay is rejected, and the player is told why.
 *   2. Only then is judge(ctx) called. It may answer
 *        { verdict: 'ok' }                         the run goes on the board
 *        { verdict: 'shadow', reason, score }      the player sees exactly what
 *                                                  an accepted run gets; the run
 *                                                  is kept in shadow.json and not
 *                                                  published. Review it with
 *                                                  `hatdash-admin shadow`, and
 *                                                  `hatdash-admin promote <id>`
 *                                                  if the judge was wrong.
 *        { verdict: 'reject', reason }             the same as shadow to the
 *                                                  outside world, marked
 *                                                  differently for you
 *      It may return a Promise. If it throws, takes longer than 2 seconds, or
 *      answers anything else, the run counts as 'ok'. The reason is never
 *      shown to the player.
 *
 * ctx (everything is already checked; nothing here can be trusted to be human):
 *
 *   ctx.replay    { seed, ticks, score, touchMode, mods: [...], inputs: [tick, type, tick, type, ...] }
 *                 type: 'J' jump pressed, 'j' released, 'D' duck pressed, 'd' released; 60 ticks a second
 *   ctx.verified  { score, ticks, jumps, seconds }     from the referee
 *   ctx.course    { mode: 'random'|'daily', day, issuedAt }
 *   ctx.timing    { issuedAt, receivedAt, elapsedMs, runMs }   wall clock (ms) vs. the run's own length
 *   ctx.name      the display name
 *   ctx.deviceId  keyed hash of the device id (16 hex)
 *   ctx.ipHash    keyed hash of the address (16 hex; IPv6 by /64)
 *   ctx.history   { device: [...], ip: [...] }  up to 20 recent submissions each:
 *                 { at, score, ticks, verdict, name }  (memory only, empty after a restart)
 *   ctx.stats     helper numbers (tools/hosted/judge.js, inputStats):
 *                   inputs, presses, pressesPerMinute,
 *                   interPress, jumpHold, duckHold      summaries in ticks:
 *                                                       { n, min, max, mean, sd, p10, median, p90, distinct }
 *                   reactionDistancePx, reactionTicks   at each jump press: how far away the next
 *                                                       obstacle was (pixels) and how many ticks
 *                                                       until it would reach the unicorn
 *                   reactions                           the raw list: [{ tick, dist, ticksToContact, speed }]
 *   ctx.board     { category, day }
 *
 * Things to keep in mind:
 *   - False positives cost a real player their score, silently. Prefer
 *     'shadow' and review over anything automatic, and look at the shadow
 *     list regularly.
 *   - Short runs have few inputs: statistics on 5 jumps mean nothing.
 *   - The autopilot mod is a legal category: its runs are bot runs by design.
 *   - Touch players (ctx.replay.touchMode) cannot duck on the ground and
 *     their timing looks different.
 *
 * To install the real one on the server:
 *   sudo install -o root -g hatdash -m 0640 my-judge.js /opt/hatdash/hat-dash/private/judge.js
 *   sudo systemctl restart hatdash        (the log says "private judge loaded")
 */
'use strict';

function judge(ctx) {
    // The bot league is bots by definition.
    if (ctx.replay.mods.includes('autopilot')) return { verdict: 'ok' };

    const s = ctx.stats;

    // ILLUSTRATION 1: every jump held for exactly the same number of ticks.
    // A human's thumb is not that regular over 30+ jumps; a naive script is.
    if (s.jumpHold.n >= 30 && s.jumpHold.distinct === 1) {
        return { verdict: 'shadow', reason: 'example: zero-variance jump holds (' + s.jumpHold.n + ' jumps, all ' + s.jumpHold.min + ' ticks)', score: 0.9 };
    }

    // ILLUSTRATION 2: a long run handed in suspiciously close to the earliest
    // moment the server would accept it. (Humans look at the game over
    // screen, type a name, click Submit.)
    if (ctx.timing.runMs > 120000 && ctx.timing.elapsedMs - ctx.timing.runMs < 1500) {
        return { verdict: 'shadow', reason: 'example: submitted ' + (ctx.timing.elapsedMs - ctx.timing.runMs) + ' ms after a ' + Math.round(ctx.timing.runMs / 1000) + ' s run', score: 0.5 };
    }

    return { verdict: 'ok' };
}

module.exports = { judge };
