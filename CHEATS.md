# Cheat codes

Hat Dash has cheat codes. In December 2020 the Konami code on the Winter Bash
homepage was a back door into the game; in 2026 there are more doors.

- Type a code anywhere on the play page (not in a text box). Letters are not
  game keys, so typing does not get in the way of a run.
- Start with the oldest code in the book. It opens the **cheat console**, which
  lists the codes you have found and a cryptic hint for each one you have not.
- No keyboard? Tap the course name under the game ("Random course", "Daily
  course ...") seven times. The console has a box to type codes into and a
  button for every code you have found.
- **Cheated runs never count.** A code that changes the game marks the run as
  not counting the moment it takes effect: it is not recorded, it cannot be
  submitted, it earns no hats, and the canvas says *CHEATS ON*. Gameplay codes
  last for one run; the next run is clean and verifies as usual. Cosmetic codes
  only change what you see, and the run still counts.
- One code is a trap.

---

## Spoilers below

<details>
<summary>Every code (click to open)</summary>

Codes are not case sensitive. Typing a toggle code again switches it off.
A gameplay code typed between runs (or before the first one) is armed for the
next run, which then does not count; type it again to cancel.

**Taints?** says whether the run stops counting. **2020 checks** says what the
2020 client side anti-cheat (`Runner.antiCheat`, `antiCheatCheck` in
`play/js/engine.js`) does about it. For gameplay codes those checks are switched
off for the rest of that run, so the code is usable; they are switched back on
(if they were on) when the run ends. The trap leaves them armed on purpose,
even when a gameplay mod had switched them off for the page.

| Code | What it does | Taints? | 2020 checks |
| --- | --- | --- | --- |
| ↑ ↑ ↓ ↓ ← → ← → B A | Opens the cheat console; finds the back door, the first step towards the *Defender of the Unicorn* hat (a clean run of 100 or more afterwards earns it). The arrows also jump and duck, as is traditional (from the start screen ↑ starts the run). | No | Nothing to catch |
| `LOCKED` | Invincible: no hat or pennant can end the run. Type it again to be mortal. | Yes | Off for the run. Would not catch it anyway (nothing is out of range) |
| `GOWILD` | Low gravity (0.2): long, floaty jumps. A nod to [Zoe](https://meta.stackexchange.com/users/332043/zoe)'s "release the unicorn into the wild". | Yes | Off for the run. Would catch it within a second: "The unicorn has been released back into the wild" |
| `RATELIMIT` | Slow motion: the game runs at half speed. | Yes | Off for the run. Would not catch it (and the replay itself would still verify: only real time changes, so it is marked as not counting by hand) |
| `BOUNTY` | +500 points on the spot. One shot; type it again for another 500. | Yes | Off for the run. Would not catch it (none of the 2020 checks looks at the distance) |
| `WAYBACK` | With *Through the years* on (the default look): warps the score to the next Winter Bash year. With the 2020 look: switches Through the years back on (no reload; after the current run if one is going). | Yes for the warp; no for switching the mod on | Off for the run. Would not catch the warp |
| `FASTESTGUN` | **The trap.** Faster and faster, nothing can hit you, the score races up... for about three seconds. Then the speed passes the limit and the 2020 checks ban you: the caught-cheating page, the reason on file, and the famous "See here for more info" link. Reload to play again (no 24-hour ban: the game asked for it). Awards *Took the Bait Bonnet*. | Yes | Left armed (forced on): caught, "Illegal speed" (or "Jumping too fast" if you jump) |
| `MEGAHAT` | A giant unicorn (twice the size). Drawn only: the hitboxes stay as they are. | No | Nothing to catch |
| `MINIMOD` | A tiny unicorn (half size). Drawn only: the hitboxes stay as they are, so hats still hit where they always did. | No | Nothing to catch |
| `WINTERBASH` | Disco: party lights over the run. | No | Nothing to catch |
| `HATRAIN` | It rains hats, behind the run. They hit nothing. | No | Nothing to catch |
| `PRISM` | The unicorn cycles through every colour. | No | Nothing to catch |
| `KNOCKKNOCK` | Summons a secret door in front of the next stack of hats (needs the secret doors, which are on unless the page has `?plain`). | No | Nothing to catch |
| `WHOAMI` | The unicorn says its name (Sparkles) and a line of 2020 lore. | No | Nothing to catch |
| `HELPCENTER` | Adds a plain clue to every hint in the console. | No | Nothing to catch |

Secret hats: *Back Door Beanie* (find a code other than the Konami code),
*Keeper of the Codes* (find all 15), *Took the Bait Bonnet* (fall for the trap).

### How the "does not count" part works

- The moment a gameplay code takes effect, `HatDash.tainted` is set. The page
  does not record a tainted run and hides the submit and share buttons; hats
  skip it; the result card says "Cheat code used: this run does not count."
- After the run the page still asks the replay referee about it. A code that
  changed what the replay sees (`LOCKED`, `BOUNTY`, `GOWILD` if it saved you)
  gets "Is Game Suspect | true", like a cheat museum exhibit. `RATELIMIT` only
  changes real time, so its replay verifies: it is the taint, not the referee,
  that keeps it off the board.
- When the run ends everything the codes changed is put back, and the next
  `beginRun` clears the taint and restores the 2020 checks. Cosmetic codes
  never call the game's seeded random numbers and do not touch the run, so they
  can stay on across runs.

### Getting caught

The trap (and any cheat museum exhibit) is a demonstration: the caught-cheating
page lasts until you reload. Getting caught by the 2020 checks *without* a code
or an exhibit (by editing the game from the console, say) bans that browser
from playing for 24 hours. The ban lives in `localStorage`, so it is a joke
with a timer rather than a wall; for a demo that went wrong, open
`play/?parole` to lift it.

Source: [`play/js/cheats.js`](play/js/cheats.js).

</details>
