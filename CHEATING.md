# Do you see a way to cheat at Hat Dash?

On 16 December 2020, a few hours after Hat Dash launched, its author posted
[a question with that title](https://meta.stackexchange.com/questions/358104)
on Meta Stack Exchange and invited everyone to break the game. They did, more
than twenty different ways. The people who reported how got a bounty, a place in
the White Hat Hall of Fame at the bottom of the leaderboard, and a hat made for
the occasion: *Defender of the Unicorn*.

The offer stands.

## What counts

Getting a score **accepted by the referee** (`tools/verify.js`, or the live
leaderboard) that was not earned by a unicorn actually making those jumps on
that course. For example:

- a replay code that verifies but that the engine could not really have produced
- a way to make the referee and the browser disagree about a run
- a way to get credit for somebody else's run (one soft spot is already known,
  see below)
- anything that makes the leaderboard workflow do something it should not
  (that one is a security report: please use a private advisory, not an issue;
  see [SECURITY.md](SECURITY.md))

Changing the game in your own browser does not count on its own: the page is
yours, do what you like, and the [cheat museum](https://github.com/yellis/hat-dash/blob/main/mods/cheat-museum.js)
has buttons for the classics. It counts when the referee believes you.

## What does not count

- Bots. A bot presses the same keys you do, and its replay is a real run. There
  is a category for it (the `autopilot` mod), though see the soft spots below.
- Searching for a good seed, or computing a perfect run for a known one.
- Gameplay mods. They are separate categories, and the referee loads the same
  mod.

## Known soft spots

- **Replay theft.** A challenge link contains the replay. If you share yours
  before you submit it, somebody else can hand it in first, and a run only
  counts once. Submit, then share.
- **No proof of humanity.** See above. It is not obvious there can be one.
- **A bot run can pass as a classic run.** The `autopilot` mod changes no rules;
  it only presses keys, and the inputs are in the replay. Take a bot's replay
  code, remove the mod name from it, and it verifies as an ordinary classic
  run. Verification proves a run is *possible*, not that a human did it.
- **The bot league ranks laziness, and verification is all it checks.** In
  *The Lazy League* (every category with `autopilot` in it) a run must be on
  the daily course and last the full ten minutes, and the fewest inputs wins.
  The `autopilot` mod changes no rules, so any replay that verifies there
  counts, whoever (or whatever) pressed the keys; that is the point. There a
  run is identified by its inputs too, so a copied leader's code is a
  duplicate, and a tweaked copy with the same input count ties and loses to
  the earlier one. See [docs/LEADERBOARD.md](docs/LEADERBOARD.md#the-bot-league-the-lazy-league).
- **The daily course is known in advance (GitHub-issue leaderboard, not the
  one hat-dash.com runs).** Its seed
  is a public hash of the date (`hat-dash-daily-YYYY-MM-DD`), so anybody can
  practise, or let a program search, any future day's course with `?seed=`
  long before that day. The daily board is a fun ranking, not a fair race. The
  hosted leaderboard (below) keys the daily seed with a server secret.
- **Touch and keyboard are different courses.** On a touch screen pennants
  never fly low (a finger cannot duck). They share one leaderboard all the
  same, each row marked keyboard or touch; a replay says which course it ran.

### On hat-dash.com: the hosted leaderboard

hat-dash.com runs the hosted leaderboard ([docs/LEADERBOARD.md](docs/LEADERBOARD.md#hosted-mode)):
the server chooses every ranked course, signs it, accepts one run per course,
and only if the run arrives no sooner than it takes to play it and within a
few minutes after. That closes:

- **Replay theft.** Somebody else's replay is on somebody else's course; a
  daily replay handed in again is a duplicate.
- **Offline brute force and rewinding.** A course is unknown until the server
  hands it out (the daily one too), and a run that arrives faster than real
  time is refused. Searching for the perfect run on a known seed is no use on
  the hosted board.

What remains: **a bot that plays in real time**, presses keys the way a person
would, and plays well but not impossibly well. Every run it hands in really
happened. The server has a second, private look at runs for signs of a
machine, and holds suspicious ones back without saying so; that makes such a
bot more work, not impossible. (Breaking the private judge by probing it does
not count as a finding: it never answers differently.)

## How to report

- **A working exploit** against the referee, the leaderboard server or the
  site: report it privately, with GitHub's *Report a vulnerability*, so nobody
  else can use it before it is fixed. How, and what is fine to discuss in
  public: [SECURITY.md](SECURITY.md).
- **Everything else** about cheating (the soft spots above, bots that play
  honestly, ideas for a stronger referee) is welcome in
  [Discussions](https://github.com/yellis/hat-dash/discussions) or as an issue.

Test on your own copy, not on the live board: `node tools/verify.js` is the
same referee, and `node tools/server.js` gives you a board of your own. On
hat-dash.com a replay that does not hold up when played back is a strike
against the device that sent it, and three in 30 days put it in a 7-day
penalty box (see *Moderation* in [docs/LEADERBOARD.md](docs/LEADERBOARD.md)).

If it holds up, you go into the White Hat Hall of Fame, which the game shows
under the leaderboard, and the fix gets a comment with your name on it, the
way [WBT's 2021 report](https://meta.stackexchange.com/a/359238) has one in
`play/js/engine.js` today.
