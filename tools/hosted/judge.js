'use strict';
/*
 * The private judge: an optional second opinion after the public referee.
 *
 * tools/verify.js is the hard guarantee and it is public: a run that does not
 * replay is rejected, and the player is told why. A run that DOES replay can
 * still look machine-made. If a file exists at cfg.judge.path (by default
 * private/judge.js, which is in .gitignore), it is loaded at start and asked
 * about every run that passed the referee:
 *
 *     module.exports.judge = function (ctx) { return { verdict, reason, score } }
 *                                               (or a Promise of that)
 *     verdict: 'ok'     -> on the board as usual
 *              'shadow' -> answered exactly like 'ok', kept in shadow.json, not published
 *              'reject' -> the same as 'shadow' as far as anybody outside can tell
 *     reason:  for the audit log and the admin CLI only; never sent to the player
 *     score:   optional number (a suspicion score), logged
 *
 * The judge never makes a run look rejected: only the public referee does
 * that, so the judge's rules cannot be probed by submitting runs and reading
 * the answers. An example with the ctx shape: deploy/judge.example.js. The
 * real rules belong in the private, uncommitted file.
 *
 * A judge that throws, times out or answers nonsense counts as 'ok' (and is
 * logged): the judge can only hold runs back, never break the leaderboard.
 */
const fs = require('fs');

function summary(xs) {
    const n = xs.length;
    if (!n) return { n: 0 };
    const s = xs.slice().sort((a, b) => a - b);
    const mean = s.reduce((a, b) => a + b, 0) / n;
    const sd = Math.sqrt(s.reduce((a, b) => a + (b - mean) * (b - mean), 0) / n);
    const q = (p) => s[Math.min(n - 1, Math.floor(p * n))];
    return {
        n, min: s[0], max: s[n - 1], mean: Math.round(mean * 100) / 100, sd: Math.round(sd * 100) / 100,
        p10: q(0.1), median: q(0.5), p90: q(0.9), distinct: new Set(s).size
    };
}

/**
 * Helper statistics from the inputs (and, if the worker measured them, the
 * reaction distances). All in ticks (1/60 s) unless named otherwise.
 */
function inputStats(replay, reactions) {
    const inputs = replay.inputs;
    const presses = [], holds = [], ducks = [];
    let jumpAt = null, duckAt = null;
    for (let i = 0; i < inputs.length; i += 2) {
        const t = inputs[i], k = inputs[i + 1];
        if (k === 'J') { presses.push(t); jumpAt = t; }
        else if (k === 'j' && jumpAt != null) { holds.push(t - jumpAt); jumpAt = null; }
        else if (k === 'D') duckAt = t;
        else if (k === 'd' && duckAt != null) { ducks.push(t - duckAt); duckAt = null; }
    }
    const intervals = presses.slice(1).map((t, i) => t - presses[i]);
    const out = {
        inputs: inputs.length / 2,
        presses: presses.length,
        pressesPerMinute: replay.ticks ? Math.round(presses.length / (replay.ticks / 3600) * 10) / 10 : 0,
        interPress: summary(intervals),
        jumpHold: summary(holds),
        duckHold: summary(ducks)
    };
    if (Array.isArray(reactions)) {
        out.reactionDistancePx = summary(reactions.filter((r) => r.dist != null).map((r) => r.dist));
        out.reactionTicks = summary(reactions.filter((r) => r.ticksToContact != null).map((r) => r.ticksToContact));
        out.reactions = reactions; // one entry per jump press
    }
    return out;
}

class Judge {
    constructor(cfg, log) {
        this.cfg = cfg.judge;
        this.log = log || (() => { });
        this.fn = null;
        if (this.cfg.path && fs.existsSync(this.cfg.path)) {
            try {
                const m = require(this.cfg.path);
                this.fn = typeof m === 'function' ? m : m && typeof m.judge === 'function' ? m.judge : null;
                if (!this.fn) this.log('private judge at ' + this.cfg.path + ' exports no judge(ctx): ignored');
                else this.log('private judge loaded');
            } catch (e) {
                this.log('private judge failed to load (' + e.message + '): running without it');
            }
        }
    }

    get present() { return !!this.fn; }
    get wantsTrace() { return this.present && this.cfg.stats !== false; }

    /** -> { verdict: 'ok'|'shadow'|'reject', reason, score } (never throws) */
    async decide(ctx) {
        if (!this.fn) return { verdict: 'ok', reason: 'no judge' };
        let timer;
        try {
            const res = await Promise.race([
                Promise.resolve().then(() => this.fn(ctx)),
                new Promise((_, rej) => { timer = setTimeout(() => rej(new Error('judge timed out')), this.cfg.timeoutMs); })
            ]);
            clearTimeout(timer);
            const verdict = res && ['ok', 'shadow', 'reject'].includes(res.verdict) ? res.verdict : null;
            if (!verdict) {
                this.log('private judge answered without a valid verdict: treated as ok');
                return { verdict: 'ok', reason: 'judge gave no verdict' };
            }
            return { verdict, reason: String(res.reason || '').slice(0, 500), score: typeof res.score == 'number' ? res.score : undefined };
        } catch (e) {
            clearTimeout(timer);
            this.log('private judge failed (' + e.message + '): treated as ok');
            return { verdict: 'ok', reason: 'judge error' };
        }
    }
}

module.exports = { Judge, inputStats, summary };
