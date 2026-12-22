<!--
Two parts: "The story" (plain prose, links inline) and "More, for the curious"
(the detail, with numbered sources). history/index.html shows the same story,
with this detail in collapsed sections; keep the two in step.
-->

# Hat Dash: a unicorn, some hats, and the people who broke it

*Winter Bash 2020, and what happened when I asked people to cheat.*

For years, every December, Stack Overflow and the rest of the Stack Exchange network held Winter Bash. For a few weeks you could earn silly hats for doing things on the sites, and wear them on your profile picture. In 2020 it came with a small secret game: a pixel-art unicorn in a hat, running across the screen and jumping over stacks of hats. It was called Hat Dash.

People started cheating at it on the first day. That evening I asked them to cheat on purpose, and to show me how. This is that story.

## How it came about

Winter Bash was [balpha](https://stackoverflow.com/users/115866/balpha)'s creation. [Benjamin Dumke-von der Ehe](https://github.com/balpha), as he is known outside of Stack Exchange, invented it, wrote it, and ran it with love, on his own, year after year, until he left the company in March 2019. He is one of the most talented developers I've ever worked with. He also left behind a detailed guide for getting started, and in December 2019 I became the first person other than him to ever touch the code.

I already had a soft spot for it. When I interviewed at Stack Overflow, one of my interview questions, from [Marc Gravell](https://stackoverflow.com/users/23354/marc-gravell), was to write a database query for awarding Winter Bash hats.

2019 was a hard year between the company and its community (the reasons are out there if you want to look them up). There was no time or bandwidth for a redesign, so at the last minute I put Winter Bash 2019 out by copying the 2018 site.

2020 was different. It was the first fresh Winter Bash in a couple of years, and it was the middle of Covid, when the sites actually made a bit of a comeback. Every Winter Bash had some kind of gimmick, and my idea for this one was a game. I found Chrome's offline dinosaur game (the one you get when your internet is down), the designers drew a unicorn and a lot of hats to go with that year's theme, and it took off from there. It was a unicorn from the start.

To be clear: I was the main developer on Winter Bash 2020, not the whole show. There was a design team and a community team, with [Catija](https://meta.stackexchange.com/users/284336/catija) and [Nicolas Chabanovsky](https://meta.stackexchange.com/users/nicolas-chabanovsky) as the main community managers. And the architecture underneath all of it was balpha's. What I did have was time: I live and work in Israel, and I didn't take off the last week of the year the way most of my colleagues did. So I was the one running the show.

The game was hidden. If you wore one of that year's mask hats for long enough, a notification told you that you had earned the right to "run fast and jump for joy". There was also a back door (the [Konami code](https://en.wikipedia.org/wiki/Konami_Code) on the Winter Bash homepage), but scores from that route never made the leaderboard. [Kyle Pollard](https://meta.stackexchange.com/users/718314/kyle-pollard) [worked both of them out](https://meta.stackexchange.com/q/358088).

## Then people cheated

Hat Dash went live on December 16, 2020. Within hours I had bug reports (and answered most of them with a haiku), and by that evening the leaderboard had scores that the game couldn't produce: 999K points in 20 seconds. A few days later there was one of 193 million in 13 seconds, and 99,999,999 points, which was "arguably even more impressive, since it was achieved in -1 seconds".

My first reaction: oh, yeah. I should have known this was going to happen. The game ran in the browser, and a lot of the people playing it were programmers.

So instead of fighting it quietly, I posted ["Do you see a way to cheat at Hat Dash?"](https://meta.stackexchange.com/q/358104) on Meta Stack Exchange. If you could show me a working cheat I didn't already know about, or a way to catch one, you would get a bounty and a shout-out on the leaderboard. I wanted to give people a reason to help fix the game, not just to break it.

The first working cheat arrived 27 minutes later. [Zoe](https://meta.stackexchange.com/users/332043/zoe) paused the game in the debugger and set the distance run to nine million. ("It's not every day I'm told I can break stuff.") Others replaced the game-over function with one that did nothing, and ran into hats all night. Zoe turned off gravity, so the unicorn floated away and scored by itself. When I fixed that, she turned off the unicorn's own gravity. When I fixed *that*, she emptied out the obstacles instead. [fredley](https://meta.stackexchange.com/users/150214/fredley) wrote a script that checked the leaderboard and posted a score one point higher than whoever was first. [Zach Lipton](https://meta.stackexchange.com/users/346672/zach-lipton) never touched the game's code at all: his script read the pixels on the screen and pressed space when a hat was coming.

And Kyle Pollard found that phones and tablets never got the low-flying obstacles, and played on a tablet with a keyboard. My ruling: "Not cheating. Just clever."

## The fixes

I didn't have a sophisticated algorithm to prove that a score was possible. What I did have was time. So the game started sending the server a heartbeat when you started, and again as you passed certain points in the run. Those are predictable from when you started and when you finished, so the server could tell what a believable score looked like. I couldn't always tell *how* someone was faking their heartbeats, but I could tell when the information didn't add up. Other checks looked at things like how often people were reloading, and the game itself watched for tampering: changed gravity, a game-over that didn't actually end the game, ten seconds with no obstacles.

A lot of the best ideas came from the cheaters themselves. fredley, for one, suggested that the server get a timestamp for every single jump.

When someone was caught, I could block them, shadow-block them, or just send them somewhere special every time they came back (more on that below). This was before AI, and every cheat was somebody working it out by hand, so I was able to catch a lot of them this way.

On December 22 I reset the leaderboard and put a **White Hat Hall of Fame** under it. Everyone on it got a bounty and a brand new secret hat that I made up myself: **Defender of the Unicorn**. It hadn't existed a week earlier. When [Bergi](https://meta.stackexchange.com/users/183280/bergi) spotted it in the code, I owned up: "I made the hat myself this morning (using a retired hat from an old winterbash as a template). No more design time available for this year." I awarded every one of them by hand. Catija is on the list too, not for a cheat, but because she was my MVP community manager and my partner in crime for all of the hands-on parts of Winter Bash.

Then they broke it again: autoplay bots, invisible hitboxes, obstacles moved to 1337 pixels below the screen (of course it was 1337). That's the game.

## Rickrolls, old URLs, and a lost unicorn

Getting caught replaced the whole page with one line, "You have been caught cheating and your scores are now banned from the leaderboard", and a "See here for more info" link. [The link](https://meta.stackexchange.com/q/358791) went to ten hours of Rick Astley mixed with Epic Sax Guy. (The game reported each ban to the server at an address that made the point: `/hat-dash/ban-me-please-because-i-cheated`.)

Years earlier, balpha had hidden some secrets in the Winter Bash site: go to certain paths named after animals, and you'd get an emoji of a different animal, and following the chain led to a riddle. I knew that people would remember those and try them again. So I reprogrammed them: some led into new unicorn quests, and if you were trying to be devious, they led to the Rickroll.

I also wanted a way for people who didn't cheat to earn the hat. I've always written poetry on Meta: most of the bug reports I answered got a haiku, and there was even once [a poetry contest in my honor](https://meta.stackexchange.com/q/349555) (I won first and second prize). So on December 23 I posted [a parody of Poe's "The Raven"](https://meta.stackexchange.com/q/358638) about the cheating ("While I tried, nearly succeeding, to prevent the mounds of cheating"). The unicorn, now named Sparkles, was stuck in a never-ending loop of dashing and jumping, and the way to rescue Sparkles was a hidden ten-question quiz. This time the answers were checked on the server. A wrong answer meant a short wait, and anyone who tried to get around the wait got the Rickroll too. As I said at the time, "Every Rick Roll is equally important." (And no, no AI was involved in the Raven. It was 2020.)

## Why bring it back

Winter Bash 2020 ended on January 4, 2021, and Stack Overflow [later reported](https://stackoverflow.blog/2021/03/10/state-of-the-stack-community-product-q1-2021/) more participation than in several years. Sparkles came back for two more quizzes. In 2023 [Winter Bash was retired](https://meta.stackexchange.com/q/392846), and that December was my last at Stack Overflow.

Hat Dash is a very good memory for me, as a long-time user of the sites and as a developer there. And I had a lot of fun with the white hat and black hat sides of it: people trying to break it in real time, and me trying to keep up with fixes.

So here it is again. You can play the 2020 game as it shipped, or a new version where every run is a replay that a referee re-runs before it counts (roughly what fredley suggested, six years late). You can dress up the unicorn and play with the hats, and maybe make some new ones of your own. And the offer still stands: [if you can cheat it, show me how](https://github.com/yellis/hat-dash/blob/main/CHEATING.md).

Thank you to [Jody Bailey](https://meta.stackexchange.com/users/jody-bailey) and [Philippe Beaudette](https://meta.stackexchange.com/users/philippe), who gave me permission to open-source the game while I was still at the company. Thank you to balpha, who built Winter Bash in the first place, and to Catija, Nicolas, the design team and the community team, who made 2020 happen. And thank you to everyone who played, and to everyone who cheated.

*Hat Dash is a fan site, not an official Stack Exchange or Stack Overflow product, and not endorsed by them. The 2020 artwork and 2020 game code belong to Stack Exchange, Inc. and are open source here, under BSD 3-Clause, with permission; everything since is mine. The details are on the [credits page](https://hat-dash.com/credits/).*

---

## More, for the curious

Everything below links to where it happened, mostly to timestamped Meta Stack Exchange posts. The small numbers are footnotes to the sources, listed at the end.

### Timeline

| Date (UTC) | What happened |
|---|---|
| Dec 2011 | "Hat Dash" is the name of a holiday hat event on Gaming Stack Exchange (Arqade), hosted at hatdash.com. [^1][^2] |
| Dec 19, 2012 | The idea goes network-wide under a new name: Winter Bash. [^3] |
| Dec 15, 2020 | The Winter Bash 2020 announcement hints at "a way to run fast and jump for joy". [^4] |
| Dec 16, 00:00 | Winter Bash 2020 starts. It runs until Jan 4, 2021, 11:59. [^4] |
| Dec 16, 02:42 | First bug report: Hat Dash needs a space bar, so it doesn't work on phones. Fixed that morning. [^5][^6] |
| Dec 16, 14:47 | [Yusuf T](https://meta.stackexchange.com/users/897212/yusuf-t)'s "explorations of the capabilities of the API endpoints" get caught. I ask them to put their white hat on and post a repro. [^62] |
| Dec 16, 22:04 | I post "Do you see a way to cheat at Hat Dash?" The first working cheat shows up 27 minutes later. [^10][^11] |
| Dec 17 | The leaderboard gets a `<title>`. Time spent paused stops counting. [Zoe](https://meta.stackexchange.com/users/332043/zoe) breaks gravity for the third time. [^7][^8][^14] |
| Dec 20 | I explain why the same time doesn't always give the same score: each game's physics are slightly randomised. [^9] |
| Dec 22, 11:02 | New anti-cheat, a leaderboard reset, the White Hat Hall of Fame and a new hat, Defender of the Unicorn. [^24] |
| Dec 23, 18:49 | "Can you help a poor unicorn to find its way back home?" introduces Sparkles and the quiz. [^33] |
| Dec 30 | Last day for white hat entries to count. [^24] |
| Jan 2, 2021 | [Hack5](https://meta.stackexchange.com/users/345025/hack5) sets the post-reset high score, then posts how he did it. [^28][^31] |
| Jan 4, 11:59 | Winter Bash 2020 ends. [^4] |
| Jan 13, 2021 | All bounties have been awarded. [^10] |
| Dec 2021, Dec 2022 | Sparkles comes back for two more quizzes. [^37][^38] |
| Sep 6, 2023 | Stack Exchange announces that Winter/Summer Bash is ending. [^41] |
| Dec 7, 2023 | My last day at Stack Overflow. [^42] |

### What the game was

Winter Bash began as an Arqade event called Hat Dash in 2011 (a nod to Team Fortress 2, according to [balpha](https://meta.stackexchange.com/users/115866/balpha)). The rest of the network got it the following year, as Winter Bash. [^1][^3] [Panda](https://meta.stackexchange.com/users/327561/panda) later went looking for the 2011 hat images and found that hatdash.com had not kept them. [^2]

When people asked how to unlock the game, I didn't say: "Part of the fun is to figure out how to earn the privilege to jump for joy", plus a haiku ([a/357996](https://meta.stackexchange.com/a/357996)). Players worked out that wearing one of the mask hats unlocked it. [^12][^13] The Konami code on the Winter Bash homepage also started the game; those scores were recorded but not shown on the leaderboard. [^13]

The game itself was the Chromium offline T-Rex runner, re-skinned and re-tuned. (Our own wrap-up post called it "a reskinned version of the dino jumping game in Chrome". [^71]) The dinosaur became a unicorn wearing a hat, the cacti became stacks of hats, and the pterodactyl became a flying downvote pennant. The code still calls it `PTERODACTYL`, with a comment saying it "is now a down vote". The top speed doubled, from Chromium's 13 to 26. Space, ↑ or a tap jumped, and ↓ ducked or dropped you out of a jump faster. [^13][^code]

### Day one

The bug reports came in fast, and I answered most of them with a fix and a haiku. By mid-morning I had noticed the problem with that plan:

> writing a Haiku / for every single new post / will be challenging ([a/357990](https://meta.stackexchange.com/a/357990)) [^63]

Hat Dash needed a space bar, so it didn't work on phones (62 votes). Tapping was working by mid-morning UTC. [^5][^6] Safari crashed on `AudioContext`. I did my development work on a Windows machine, so [Panda](https://meta.stackexchange.com/users/327561/panda) helped me debug it long-distance, and the fix was to mute the game there ("Safari on Mac / Why do you hate audio / Muted now, play on"). [^15] The leaderboard had no usernames, linked people to random site profiles and had no `<title>` (52 votes). All three were fixed within a day or so. [^16][^17][^7]

[THelper](https://meta.stackexchange.com/users/164138/thelper) noticed that if you switched tabs, the game paused but the clock kept counting, which made "time played" easy to inflate. [^8] I said I wasn't going to go into implementation details. [double-beep](https://meta.stackexchange.com/users/435726/double-beep) went into them anyway: any game whose window lost focus simply ended. [^18] A later report from someone who "tripped on a speck of dust" got this reply: "There was a reason / for your untimely demise. / Next time, keep focus". [^19] One bug, "Hat dash inception", made the game draw copies of itself inside itself on Firefox for macOS. I didn't have a Mac to work on, so I closed it as no-repro, with a haiku that included "unicorns all the way down" ([a/358541](https://meta.stackexchange.com/a/358541)). [^20]

[David K](https://meta.stackexchange.com/users/260884/david-k) asked why a longer run could score less than a shorter one. Start speed, acceleration and top speed were all very slightly randomised per game, and points depend on speed ("that's strange, my speed changed / ok, it's really by design"). [^9] The preserved code shows how far that went: gravity, the unicorn's own gravity, acceleration and starting speed were each picked from a range at page load. [^code]

### Every cheat in round one

The first warning came on the afternoon of launch day. [Yusuf T](https://meta.stackexchange.com/users/897212/yusuf-t)'s "explorations of the capabilities of the API endpoints" had been caught and kept off the board, and I answered with a haiku: "being devious? / make sure your "white hat" is on / and post repro here". [^62] That evening came the bogus board: "full of games between 50K and 193 million", and 99,999,999, "arguably even more impressive, since it was achieved in -1 seconds". [^10][^21] [Ollie](https://meta.stackexchange.com/users/798831/ollie) reported that I was going to bed and had told everyone to behave. [^22] (They did not.)

| Who | What they did | What came after |
|---|---|---|
| Zoe | Set a breakpoint and set `distanceRan` to nine million. [^11] | The server began dropping implausible results. [^11] |
| [Spevacus](https://meta.stackexchange.com/users/622284/spevacus), Ollie | Set the score directly. Replaced `gameOver` with an empty function and ran into obstacles all night. Ollie also set the speed to 10,000. [^23][^25][^26] | The client started checking whether a crash actually ended the game, and banned you with `"rewrote gameOver function"` if it didn't. [^code] |
| Zoe (rounds 2 and 3) | Gravity set to zero, so the unicorn floated off and could be left alone to score. When gravity was fixed, she set the unicorn's own gravity and drop velocity to zero instead. [^27][^14] | Once a second, the client checked gravity, drop velocity and jump velocity against allowed values. [^code] |
| Zoe (round 4) | Emptied the obstacle list every 10 ms, on the theory that the obstacles should be more afraid of the unicorn. [^29] | An automatic ban after 10 seconds with no obstacles. [^code] |
| [double-beep](https://meta.stackexchange.com/users/435726/double-beep), [hiineedhelp](https://meta.stackexchange.com/users/906999/hiineedhelp) | Skipped the game and sent `/hat-dash/start` and `/hat-dash/end` requests by hand. [^30][^32] | Server checks. Later games also sent jump counts and a checkpoint every 10 seconds. [^24][^34][^code] |
| [fredley](https://meta.stackexchange.com/users/150214/fredley) | A script that checked the leaderboard and, if he wasn't first, posted a score one point higher than the leader's. He suggested the server get the timestamp of every jump, which would be much harder to fake. [^35] | Banned the next day, which he took in good humour. [^35] |
| [Bergi](https://meta.stackexchange.com/users/183280/bergi) | Wrapped `gameOver` so the game kept going through collisions until 133.7 seconds had passed. [^36] | The all-event board still shows his runs at just over 134 seconds. [^31] |
| [iBug](https://meta.stackexchange.com/users/350567/ibug) | Used the Resource Override extension to serve a modified script that never spawned obstacles. [^39] | Grouped with the other "modified client" methods. |
| [Kyle Pollard](https://meta.stackexchange.com/users/718314/kyle-pollard) | Found that devices detected as mobile never got the low pennant you have to duck under, and played on a tablet with a keyboard. [^40][^43] | My ruling: "Not cheating. Just clever." ([comment](https://meta.stackexchange.com/posts/comments/1196189)) |

Not everyone thought the bounties were fair. [SPArcheon](https://meta.stackexchange.com/users/171199/sparcheon) pointed out that since this was a re-skin of the Chrome dinosaur game, many of the cheats were a quick search away. My reply: "You are assuming that it is only a reskin and that I left that game logic completely intact. Also, a cheat can be on time score submission, and not touch the game play at all." [^21] [val](https://meta.stackexchange.com/users/319683/val) argued that a game validated in the browser, handed to a community of programmers, was asking for trouble. [jrh](https://meta.stackexchange.com/users/321006/jrh) renamed it "Hack Dash". [^21] There was collateral damage too. Early heuristics removed some honest scores, including Kyle Pollard's best at the time, 2,455. I promised refinements that would probably bring a number of them back. [^21] That 2,455 appears on the archived leaderboard. [^31]

### Round two and the Hall of Fame

The December 22 post [^24] added new anti-cheat checks on the client and the server, plus a "pretty aggressive user auto-ban mechanism", so: caveat emptor. You could look up your own status at `/hat-dash/status`. If you were already banned, the console now printed `[Date] | Is Game Suspect | (true/false)` after every game, so white hats could keep testing. The leaderboard restarted under the heading "Overall Stats (from 2020-12-22)" (I asked for a better name), with the older all-event tables moved to the bottom. I signed off with "May the odds be ever in your favor & happy jumping." [^24] Bergi's spotting of the new hat and my reply are in the comments there. [^44]

Defender of the Unicorn was only awarded on Meta Stack Exchange, to keep things simpler and fairer for people competing for most hats per site. [^45] [balpha](https://meta.stackexchange.com/users/115866/balpha) also got one, for helping fix an unrelated bug with duplicated hats. [^46]

Round two had stricter rules: get an illegitimate score onto the board and explain how, by the end of December 30. [^24] People did it again:

- **[Panda](https://meta.stackexchange.com/users/327561/panda)** and **[SPArcheon](https://meta.stackexchange.com/users/171199/sparcheon)** adapted existing T-Rex autoplay bots. Both were banned while testing, possibly for something else. [^47][^48]
- **[Tuqay](https://meta.stackexchange.com/users/847244/tuqay)** emptied each obstacle's collision boxes and jumped anyway, so the jump count would look normal. [^49]
- **[iBug](https://meta.stackexchange.com/users/350567/ibug)** combined those approaches into one bot and kept its speed just under the limit to avoid the client-side check. [^50]
- **[nobody](https://meta.stackexchange.com/users/906149/nobody)** set an obstacle type's `yPos` to 1337, which moved it below the screen. [^51]
- **[double-beep](https://meta.stackexchange.com/users/435726/double-beep)** came back with a version of the original exploit that also sent a jump count. [^34]
- **[k170](https://meta.stackexchange.com/users/278479/k170)** moved collision boxes off the screen, but only while speed was below 25, so the speed check never fired. [^52]
- **[Zach Lipton](https://meta.stackexchange.com/users/346672/zach-lipton)** never touched the game's code at all. A Playwright script read pixels from the canvas and pressed space when it saw something coming. It always printed `Is Game Suspect = false`. [^53]

When k170 asked what else was needed to get the hat, the honest answer was that I was on vacation: "Nothing else is needed from you. Required: for me to either no longer be on vacation, or for me to take time from my vacation to evaluate new HOF entrants and award the hat." The haiku ended "oh vaunted patience". [^65]

After the deadline came [Hack5](https://meta.stackexchange.com/users/345025/hack5), who changed the script so collisions were ignored and then ended each run by switching away from the tab, since losing focus ended the game. [^28] Last was [WBT](https://meta.stackexchange.com/users/287315/wbt), who gave the unicorn extra lives and in the process found a real bug: speed could creep just past `MAX_SPEED`, and the client-side check would then ban an honest player for "jumping too fast". [^54]

The Rickroll is reported by [Ollie](https://meta.stackexchange.com/users/798831/ollie), who filed a bug when the embed wouldn't load. [^55]

### Sparkles after 2020

[Zoe](https://meta.stackexchange.com/users/332043/zoe) liked that the quiz answers were checked on the server this time. [^57] A wrong answer meant a short wait, [^56] and the music for people dodging the wait is in the same comments. [^66] After the event I posted the Raven again on [Mithical](https://meta.stackexchange.com/users/294691/mithical)'s poetry contest, which had closed months earlier: "I know that the contest is closed, but I feel like I still have to post this here anyway". [^64]

In December 2021 I posted "Oh no! Can you find our unicorn?", in which Sparkles had been kidnapped ("oh where, oh where has / my unicorn gone?"). [^37] That year everyone got 10 of 15 questions, in random order. [^68] I closed 2021 with a haiku thank-you to the team that made it happen, which included "It takes a village / to prep all the hats for you." [^67] In December 2022 [Adam Lear](https://meta.stackexchange.com/users/155160/adam-lear) invited everyone to visit Sparkles at home. That year a new hat, "Yes, a Robot", went to people who failed. [^38][^58]

### The numbers

From the Wayback Machine copy of the leaderboard (captured June 2021) and the Meta threads: [^31]

- **Top score after the reset:** [Hack5](https://meta.stackexchange.com/users/345025/hack5), 3,615 points in 152.15 s (Jan 2, 16:41). His explanation was posted 21 minutes later. [^28] The best score after that was [Kyle Pollard](https://meta.stackexchange.com/users/718314/kyle-pollard)'s 2,781 in 133.41 s, then barhatsor's 2,680.
- **All-event board:** three 6,145-point entries by [double-beep](https://meta.stackexchange.com/users/435726/double-beep), all stamped Dec 16 16:00, with different durations. Then accdias with 3,748.
- **Most time playing:** double-beep, 369.95 minutes and 1,059 games, on the all-event board. After the reset, Cendolt led with 163.77 minutes.
- **White Hat Hall of Fame (as archived):** [fredley](https://meta.stackexchange.com/users/150214/fredley), [SPArcheon](https://meta.stackexchange.com/users/171199/sparcheon), [Bergi](https://meta.stackexchange.com/users/183280/bergi), [Catija](https://meta.stackexchange.com/users/284336/catija), [Panda](https://meta.stackexchange.com/users/327561/panda), [Zoe](https://meta.stackexchange.com/users/332043/zoe), [Zach Lipton](https://meta.stackexchange.com/users/346672/zach-lipton), [iBug](https://meta.stackexchange.com/users/350567/ibug), double-beep, [Spevacus](https://meta.stackexchange.com/users/622284/spevacus), Kyle Pollard, [Ollie](https://meta.stackexchange.com/users/798831/ollie), [Tuqay](https://meta.stackexchange.com/users/847244/tuqay) and [nobody](https://meta.stackexchange.com/users/906149/nobody), plus me.
- **The threads:** the cheating question has 20 answers and a score of 59. The Hall of Fame post has 11 answers. [^10][^24]

The Q1 2021 report said Winter Bash 2020 had more participation than the previous several years, and mentioned the hat created on the fly for people who found cheats or passed the trivia quiz. [^59]

### What happened to Winter Bash

Reactions afterwards were mostly warm, especially about the unicorn hat. [Panda](https://meta.stackexchange.com/users/327561/panda) called it his favourite part. [^60] Not everyone agreed: [Mari-Lou A](https://meta.stackexchange.com/users/223820/mari-lou-a) wrote that seeing others cheat soured the game for her. [^60] Winter Bash ran twice more. In September 2023, [Rosie](https://meta.stackexchange.com/users/943183/rosie) announced it was ending. The published reasons were that few visitors wore hats, that participants contributed less than non-participants, and that the event had become stale and costly to run (three engineers for two months in 2022, plus community, product and design staff). [^41] My answer there was a haiku:

> All good things must come / to an end; Winter Bash, we'll / remember the fun. ([a/392874](https://meta.stackexchange.com/a/392874)) [^69]

[Catija](https://meta.stackexchange.com/users/284336/catija)'s farewell post when I left remembered me as Winter Bash's primary developer for several years, and mentioned the Sparkles adventures. [^42] My reply was an acrostic, and two of its lines were "Rescue Sparkles please" and "Long Live Winter Bash!" [^70]

### What's in this repo now

- `/original` is the game as it shipped, with the calls to the server removed. The client-side checks described above are still in it, including `banMe` and the once-a-second `focusCheck`.
- `/play` runs the same engine on a fixed 60 Hz timestep with seeded randomness. That means a run is fully described by its seed and its inputs, and a score is shared as a replay code. `tools/verify.js` re-runs the code and accepts the score only if the unicorn crashes on exactly the tick, with exactly the score, the code claims.
- The 2020 anti-cheat checks are kept as a museum piece. Instead of reporting anyone to a server, they fire a hook; the page shows the famous caught-cheating screen and keeps that browser out for a day. The [cheat museum](../play/?mods=cheat-museum) sets them off on purpose.
- Clicking the mouse now jumps, as [U13-Forward](https://meta.stackexchange.com/users/441695/u13-forward) asked in 2020. [^61] (I'm aware this is a few years late.)
- [WBT](https://meta.stackexchange.com/users/287315/wbt)'s speed bug is fixed, and the fix credits him.
- Mods are single files in `/mods`.
- Everything that is new around the game (a daily course, ghost races, every Winter Bash as scenery, a first-person view, The Wardrobe) is listed in the [changelog](../CHANGELOG.md).

---

*Quoted and paraphrased content from Meta Stack Exchange is licensed CC BY-SA 4.0 by its respective authors. Hat Dash is based on the Chromium T-Rex runner (BSD licence). Hat Dash is a fan site, not an official Stack Exchange or Stack Overflow product; who owns what is in [LICENSE](../LICENSE). The parts about my own side (how the idea came about, who worked on it, the heartbeats, the old animal URLs, why Catija is on the Hall of Fame, the permission to open-source it) are from my own memory, not from a public source.*

[^1]: balpha, answer on the origin of hats (Hat Dash 2011): [a/270983](https://meta.stackexchange.com/a/270983)
[^2]: Panda, "Images of the hats from Arqade's 2011 Hat Dash": [q/320696](https://meta.stackexchange.com/q/320696)
[^3]: Stack Overflow Blog, "Welcome to Winter Bash 2012": [stackoverflow.blog](https://stackoverflow.blog/2012/12/19/welcome-to-winter-bash-2012/)
[^4]: Stack Overflow Blog, "Hat season is on its way! Join us for Winter Bash 2020": [stackoverflow.blog](https://stackoverflow.blog/2020/12/15/hat-season-is-on-its-way-join-us-for-winter-bash-2020/)
[^5]: AncientSwordRage, "Hat dash doesn't work on mobile?": [q/357934](https://meta.stackexchange.com/q/357934)
[^6]: Yaakov Ellis, mobile fix: [a/357998](https://meta.stackexchange.com/a/357998)
[^7]: Panda, "Can we get a &lt;title&gt; for the Hat Dash leaderboard?": [q/358128](https://meta.stackexchange.com/q/358128) and fix [a/358220](https://meta.stackexchange.com/a/358220)
[^8]: THelper, "Hat dash records time while the game is paused": [q/358174](https://meta.stackexchange.com/q/358174) and fix [a/358222](https://meta.stackexchange.com/a/358222)
[^9]: David K, "How do the Hat Dash points work?": [q/358307](https://meta.stackexchange.com/q/358307) and answer [a/358414](https://meta.stackexchange.com/a/358414)
[^10]: Yaakov Ellis, "Do you see a way to cheat at Hat Dash?": [q/358104](https://meta.stackexchange.com/q/358104)
[^11]: Zoe, distanceRan via debugger: [a/358108](https://meta.stackexchange.com/a/358108)
[^12]: Glorfindel, Winter Bash 2020 secret hat list: [a/357917](https://meta.stackexchange.com/a/357917) (also Yaakov's hint [a/357996](https://meta.stackexchange.com/a/357996))
[^13]: Kyle Pollard, "Hat Dash Strategy and Mechanics" (the two ways in: a mask hat, or the Konami code on the homepage, whose scores were not shown on the board; SPArcheon's comment of Dec 17): [q/358088](https://meta.stackexchange.com/q/358088)
[^14]: Zoe, gravity round 3: [a/358165](https://meta.stackexchange.com/a/358165)
[^15]: Panda, "Unable to play Hat Dash in Safari 14": [q/357936](https://meta.stackexchange.com/q/357936) and fix [a/358000](https://meta.stackexchange.com/a/358000)
[^16]: Luuklag, "No usernames on leaderboard for Hat Dash": [q/357945](https://meta.stackexchange.com/q/357945) and fix [a/357984](https://meta.stackexchange.com/a/357984)
[^17]: Kyle Pollard, leaderboard profile links: [q/357969](https://meta.stackexchange.com/q/357969) and fix [a/357979](https://meta.stackexchange.com/a/357979)
[^18]: double-beep, on focusCheck: [a/358305](https://meta.stackexchange.com/a/358305)
[^19]: Kroltan, "Tripped on a speck of dust in Hat Dash": [q/358298](https://meta.stackexchange.com/q/358298) and reply [a/358547](https://meta.stackexchange.com/a/358547)
[^20]: Dan, "Hat dash inception": [q/358273](https://meta.stackexchange.com/q/358273) and reply [a/358541](https://meta.stackexchange.com/a/358541)
[^21]: Comments on q/358104: [SPArcheon](https://meta.stackexchange.com/posts/comments/1196224); [Yaakov's reply](https://meta.stackexchange.com/posts/comments/1196235); [Kyle Pollard](https://meta.stackexchange.com/posts/comments/1196700); [jrh](https://meta.stackexchange.com/posts/comments/1196705); [Yaakov on refinements](https://meta.stackexchange.com/posts/comments/1196840); [Yaakov on 193 million](https://meta.stackexchange.com/posts/comments/1197062); [val](https://meta.stackexchange.com/posts/comments/1197123)
[^22]: Comments on a/358116: [Ollie](https://meta.stackexchange.com/posts/comments/1196127); [Zoe](https://meta.stackexchange.com/posts/comments/1196130)
[^23]: Spevacus: [a/358113](https://meta.stackexchange.com/a/358113)
[^24]: Yaakov Ellis, "Hat Dash White Hat Hall of Fame and Leaderboard Refresh": [q/358546](https://meta.stackexchange.com/q/358546)
[^25]: Ollie, gameOver replaced: [a/358111](https://meta.stackexchange.com/a/358111)
[^26]: Ollie, speed 10000: [a/358117](https://meta.stackexchange.com/a/358117)
[^27]: Zoe, zero gravity: [a/358116](https://meta.stackexchange.com/a/358116)
[^28]: Hack5: [a/359060](https://meta.stackexchange.com/a/359060)
[^29]: Zoe, clearing obstacles: [a/358186](https://meta.stackexchange.com/a/358186)
[^30]: double-beep, hand-made requests: [a/358187](https://meta.stackexchange.com/a/358187)
[^31]: Hat Dash leaderboard, Wayback Machine capture of June 14, 2021: [Wayback Machine](https://web.archive.org/web/20210614141316/https://winterbash2020.stackexchange.com/hat-dash/leaderboard)
[^32]: hiineedhelp: [a/358306](https://meta.stackexchange.com/a/358306)
[^33]: Yaakov Ellis, "Can you help a poor unicorn to find its way back home?": [q/358638](https://meta.stackexchange.com/q/358638)
[^34]: double-beep, round two: [a/358626](https://meta.stackexchange.com/a/358626)
[^35]: fredley: [a/358212](https://meta.stackexchange.com/a/358212) and comment [comment](https://meta.stackexchange.com/posts/comments/1196636)
[^36]: Bergi: [a/358331](https://meta.stackexchange.com/a/358331)
[^37]: Yaakov Ellis, "Oh no! Can you find our unicorn?" (2021): [q/374461](https://meta.stackexchange.com/q/374461); Glorfindel's 2021 hat list [a/373001](https://meta.stackexchange.com/a/373001)
[^38]: Adam Lear, "Let's check in on Sparkles the Unicorn!" (2022): [q/385137](https://meta.stackexchange.com/q/385137)
[^39]: iBug, Resource Override: [a/358350](https://meta.stackexchange.com/a/358350)
[^40]: Kyle Pollard, touchscreen loophole: [a/358130](https://meta.stackexchange.com/a/358130) and [a/358131](https://meta.stackexchange.com/a/358131)
[^41]: Rosie, "Sunsetting Winter/Summer Bash: Rationale and Next Steps": [q/392846](https://meta.stackexchange.com/q/392846)
[^42]: Catija, "Farewell Yaakov and thanks for the haiku!": [q/395234](https://meta.stackexchange.com/q/395234)
[^43]: Yaakov Ellis, "Not cheating. Just clever.": [comment](https://meta.stackexchange.com/posts/comments/1196189)
[^44]: Comments on q/358546: [Bergi](https://meta.stackexchange.com/posts/comments/1197266); [Yaakov](https://meta.stackexchange.com/posts/comments/1197288)
[^45]: Yaakov Ellis, hat only on MSE: [comment](https://meta.stackexchange.com/posts/comments/1197479)
[^46]: Yaakov Ellis, hat for balpha: [a/358561](https://meta.stackexchange.com/a/358561)
[^47]: Panda, autoplay bot: [a/358558](https://meta.stackexchange.com/a/358558)
[^48]: SPArcheon, bot and network notes: [a/358574](https://meta.stackexchange.com/a/358574)
[^49]: Tuqay, empty collision boxes: [a/358568](https://meta.stackexchange.com/a/358568)
[^50]: iBug, combined bot: [a/358579](https://meta.stackexchange.com/a/358579)
[^51]: nobody, yPos 1337: [a/358618](https://meta.stackexchange.com/a/358618)
[^52]: k170: [a/358855](https://meta.stackexchange.com/a/358855) and [q/358955](https://meta.stackexchange.com/q/358955)
[^53]: Zach Lipton, Playwright: [a/358885](https://meta.stackexchange.com/a/358885)
[^54]: WBT, extra lives and the MAX_SPEED bug: [a/359238](https://meta.stackexchange.com/a/359238)
[^55]: Ollie, "Hat Dash cheat-punishment music won't connect to YouTube": [q/358791](https://meta.stackexchange.com/q/358791)
[^56]: Culver Kwan, "The Winter Bash 2020 has ended. What are your thoughts?": [q/359187](https://meta.stackexchange.com/q/359187)
[^57]: Comments on q/358638: [Yaakov](https://meta.stackexchange.com/posts/comments/1197483); [Sebastian Simon](https://meta.stackexchange.com/posts/comments/1197602); [Zoe](https://meta.stackexchange.com/posts/comments/1197559)
[^58]: Glorfindel, 2022 hat list: [a/384709](https://meta.stackexchange.com/a/384709)
[^59]: Stack Overflow Blog, "State of the Stack: Community & Product, Q1 2021": [stackoverflow.blog](https://stackoverflow.blog/2021/03/10/state-of-the-stack-community-product-q1-2021/)
[^60]: Answers to q/359187: Panda [a/359222](https://meta.stackexchange.com/a/359222); Mari-Lou A [a/359240](https://meta.stackexchange.com/a/359240)
[^61]: U13-Forward, "Can we make the Hat Dash game able to jump with a mouse?": [q/358606](https://meta.stackexchange.com/q/358606)
[^62]: Yusuf T, "Where can I report scoring bugs?": [q/358044](https://meta.stackexchange.com/q/358044) and Yaakov's answer [a/358050](https://meta.stackexchange.com/a/358050)
[^63]: Yaakov Ellis, "writing a Haiku / for every single new post": [a/357990](https://meta.stackexchange.com/a/357990)
[^64]: Mithical, "A Yaakov Ellis-inspired Meta.SE poetry contest" (June 2020): [q/349555](https://meta.stackexchange.com/q/349555); Yaakov's late Raven entry [a/359213](https://meta.stackexchange.com/a/359213)
[^65]: Yaakov Ellis, answer to k170: [a/358964](https://meta.stackexchange.com/a/358964)
[^66]: Yaakov Ellis, "Every Rick Roll is equally important": [comment](https://meta.stackexchange.com/posts/comments/1197611)
[^67]: Yaakov Ellis, Winter Bash 2021 thank-you haiku: [a/374849](https://meta.stackexchange.com/a/374849)
[^68]: Yaakov Ellis, 10 of 15 questions (2021): [comment](https://meta.stackexchange.com/posts/comments/1248040)
[^69]: Yaakov Ellis, haiku on the sunset of Winter Bash: [a/392874](https://meta.stackexchange.com/a/392874)
[^70]: Yaakov Ellis, farewell acrostic: [a/395248](https://meta.stackexchange.com/a/395248)
[^71]: Stack Overflow Blog, "Ciao Winter Bash 2020!": [stackoverflow.blog](https://stackoverflow.blog/2021/01/05/ciao-winter-bash-2020/); Yaakov's feedback post [q/359237](https://meta.stackexchange.com/q/359237)

[^code]: This repository: `original/js/hatdash.js` (`banMe`, `removeGame`, `focusCheck`, `startJump`, the `Runner.config` ranges, `yPosMobile`), and `play/js/engine.js`, `play/js/sim.js`, `tools/verify.js`.
