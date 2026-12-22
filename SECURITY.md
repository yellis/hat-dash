# Security and cheating reports

Hat Dash invites people to break it ([CHEATING.md](CHEATING.md)). Most of that
conversation is public and welcome. A few reports are not, because posting
them would hand everybody the exploit before it is fixed.

## Report privately

If you have a **working exploit** against

- the referee (`tools/verify.js`, the replay engine) or the leaderboard
  workflow,
- the hosted leaderboard server or the room server, or
- the site itself (the pages, their Content-Security-Policy, mods running on
  the site's origin),

use GitHub's **Report a vulnerability**: on the repository, Security, then
*Report a vulnerability*, or go straight to
<https://github.com/yellis/hat-dash/security/advisories/new>. Describe how to
reproduce it, with a replay code if there is one. Do not post it in
Discussions or an issue, and do not test by submitting forged scores.

## What happens next

In the spirit of CHEATING.md: a maintainer reads it, reproduces it and fixes
it, and the fix gets a comment with your name on it. If the report holds up,
you go into the White Hat Hall of Fame, shown under the leaderboard. A private report does not collect strikes.
Once it is fixed, you are welcome to write about how it worked.

## Fine in public

- How the **2020 exploits** worked: that is history, and it is in the
  [cheat museum](https://github.com/yellis/hat-dash/blob/main/mods/cheat-museum.js)
  and on Meta Stack Exchange.
- **Bots that play honestly**, and the known soft spots listed in
  CHEATING.md. Bring them to Discussions.
- Ideas for making the referee stronger.

Not sure which side yours is on? Report it privately; we will say so if it is
fine to talk about.
