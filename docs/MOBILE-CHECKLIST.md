# Real-device checklist

Things an emulator cannot tell you. Run through this on at least one iPhone
(Safari) and one Android phone (Chrome) before a talk or a launch, on the
deployed site (https: some features, such as the share sheet and the
clipboard, only exist on a secure page). Tick what works; write down what does
not, with the phone and browser.

## The ten-minute pass

The short version, in order: what only a real phone can show. Phone off
silent, volume up, on the preview (or the real site). The full list follows.

1. **Sound.** Open `/play/`, tap the big pad under the game. A jump makes a
   short blip, a crash a thud, every 100 points a ding. (Until December 2026
   the sounds were Ogg only, which Safari before 18.4 cannot play: an MP3
   copy of each is now there for it. Nobody has heard it on an iPhone yet.)
2. **The tap pad.** A quick tap is a hop, a held press a high jump, a swipe
   down mid-jump drops faster. The page never zooms, scrolls sideways or
   selects text, however fast you tap.
3. **Gears.** Mid-run (Arcade), « and » sit at the two ends of the pad.
   » turns gold and the game shows "» ×1.5"; « turns blue, "« ×0.5". Pressing
   them never makes the unicorn jump.
4. **Rotation.** Turn the phone sideways mid-run: the game grows to the full
   width and keeps running; turn it back.
5. **Full screen.** Android: the **Full screen** button fills the screen with
   the game and the pad; the back gesture leaves. iPhone: there is no such
   button (expected); instead Share → **Add to Home Screen**, open it from the
   icon: the game fills the screen without Safari's bars.
6. **Share a picture** (on the result card after a crash) → **Share image…**:
   the system share sheet opens *with the picture*. Send it to yourself on
   WhatsApp or Messages. Cancel once: no error.
7. **Challenge a friend**: the share sheet with a link. Open that link on the
   phone: "Race: beat N", the ghost runs beside you, the result says who won.
8. **A door.** From about 150 points a see-through door stands between two
   stacks and **▼ ENTER** appears at the top of the game: tap it. The
   mini-game's words are readable, sliding a finger moves, ✕ leaves, 3-2-1
   and the run goes on.
9. **Ranked** (needs the board running): after a run, one tap on **Put it on
   the board**, a name (use a test name), and the run is refereed and shows
   on the board.
10. **Wardrobe**: **From your device** → a photo from the camera roll, drag a
    hat with a finger, **Fit in frame**, **Save PNG** (lands in Photos or
    Files) and **Share…**.
11. Switch to another app for 10 seconds and come back: the run is paused;
    sound still plays when it goes on.

## Starting and playing

- [ ] Tapping the jump pad starts the game, without zooming the page or
      selecting any text, and with sound (if the phone is not on silent).
      iPhone: the sounds come from their MP3 copies (`play/index.html`,
      `offline-sound-*-mp3`); Safari 18.4 and later may play the Ogg ones.
- [ ] One thumb: a quick tap is a hop, a held press is a high jump.
- [ ] Swiping down on the pad mid-jump drops the unicorn faster.
- [ ] Frantic tapping right after a crash keeps the result card on screen and
      never pans the page sideways.
- [ ] After a crash in portrait, can you tell there is a result card (score,
      Share, Challenge)? In a 375×812 emulator it sits about 300 px below the
      bottom of the screen, under the mode rows.

## Arcade: gears, laps, the boss, rifts

- [ ] « and » appear at the ends of the pad once a run starts (not before:
      the words under the pad mention them first). A press shifts gear and
      never jumps; a press on the pad between them still jumps.
- [ ] With the pad narrower, do thumbs hit « or » by accident while jumping?
- [ ] At 1,050 points the Hat Tyrant comes in at the top right and throws
      hats and pennants; the captions ("Wave 1: …", "Boss beaten!") are
      readable at phone size.
- [ ] At 2,100 points "Lap 2: round the years again, and faster"; the boss
      comes back about 1,000 points later.
- [ ] A rift (rare: about 3 runs in 10, between 200 and 600 points): the
      cracks, the shatter, 20 seconds of another look (tunnel, upside down or
      green screen), and back. Upside down flips the hearts and any text
      drawn in the game too.

## The stairway

- [ ] Steps of light over a wide gap: a tap that lands on the first one stops
      the run ("Jump to climb"); two more taps climb; the flight collects sky
      stars; the 3-2-1 shows the course before it goes on.

## Ranked and the leaderboard

- [ ] Ranked is on by default; after a run **Put it on the board** is one tap;
      the name field, **Import name** from a profile link, and the run shows
      as refereed on the board. Use an obvious test name and have it removed.
- [ ] With the board down: the result card says so plainly, the game plays on.

## After a run

- [ ] **Share** opens the share dialog (see "Sharing a card" below).
- [ ] **Challenge a friend** shares or copies a link; opening it on another
      phone starts a race against the ghost.
- [ ] **Copy replay code** copies.
- [ ] **Submit to the leaderboard** opens the GitHub issue. Does the GitHub app
      (if installed) keep the pre-filled title and replay code? (The code is
      also copied to the clipboard, in case it does not.)

## Sharing a card

On iPhone Safari and Android Chrome, on https:

- [ ] **Share** opens the dialog full screen; it scrolls, ✕ closes it, and the
      game behind does not jump or restart while it is open.
- [ ] Tall (stories) is picked by default on a phone; the preview is sharp.
- [ ] **Share image…** opens the system share sheet *with the picture* (not
      only a link). Try Instagram (stories), WhatsApp (chat and status),
      Messages and Mail. Does the text arrive with it? (Some apps drop either
      the text or the picture: write down which.)
- [ ] Cancelling the share sheet shows no error.
- [ ] **Save image**: iOS asks to download, the file lands in Files (or
      Photos via the share button); Android saves to Downloads. Pressing and
      holding the preview offers "Save to Photos" / "Download image".
- [ ] **Copy image** (shown only where the browser can) puts a picture on the
      clipboard that pastes into WhatsApp / Messages / Notes.
- [ ] **Copy text and link** copies; the link starts a ghost race on another
      phone.
- [ ] The network buttons open the right app or page with the text and link
      filled in: WhatsApp, Telegram, LinkedIn, Facebook, X, Bluesky, Reddit,
      Email. LinkedIn and Facebook show the game's preview picture (needs the
      absolute `og:image`, see the README).
- [ ] A moment thumbnail on the result card opens the dialog on that moment.
- [ ] A new hat's **Share this hat** button, and **Share your trophy case** in
      the Hats panel, make the right card.
- [ ] First person and Through the years runs: the card shows that view.
- [ ] Night mode at the crash: the card's picture is dark, as on screen.
- [ ] VoiceOver / TalkBack: the dialog is announced, the preview has a
      description, focus returns to the button that opened it.

## Landscape

- [ ] Turning the phone sideways and tapping the pad scrolls the whole game
      into view.
- [ ] First person works in landscape.

## Size and full screen

- [ ] iPhone Safari: no Normal/Large buttons (they would do nothing at phone
      width) and no Full screen button (no Fullscreen API for a page element).
- [ ] Android Chrome: **Full screen** fills the screen with the game and the
      jump pad, in portrait and in landscape; the pad still jumps; after a
      crash the compact bar (Run again, Copy, Challenge, Share, Exit) works;
      Share's dialog shows on top; the back gesture leaves full screen and a
      run in progress pauses.
- [ ] iPad Safari (it has element full screen): the same, with a keyboard if
      one is attached (F, Esc).

## Explanations and hats

- [ ] "ⓘ What do these buttons do?" under the result card and "ⓘ What are the
      modes and buttons?" under the game open readable lists.
- [ ] The first run that earns a hat ends with the hats popout: readable,
      buttons reachable, ✕ and Got it close it, it never covers a run.
- [ ] The Hats panel is a one-column list; Share and "Wear it in the Wardrobe"
      work.

## The secret doors

- [ ] When a door comes by, **▼ ENTER** (at the top of the game, not on the
      pad) works. It shows as soon as the door does.
- [ ] During a mini-game the pad and its « » stay under the game: harmless,
      or confusing?
- [ ] Mini-game text is readable; drag steering works; ✕ leaves.
- [ ] Rotating the phone inside a mini-game does not break it.
- [ ] Leaving a mini-game: after the 3-2-1, is there time to see and jump the
      stack the door stood in front of? (On a desktop the unicorn comes back
      about 10 px from it and a wide stack can end the run.)

## The Wardrobe

- [ ] **From your device** opens the camera roll (and the camera); the photo
      appears; nothing is uploaded.
- [ ] Dragging a hat with a finger moves the hat, not the page; the corner
      knob resizes and turns it.
- [ ] **Fit in frame**: a picture with empty edges gets them filled to match;
      **Undo fit** takes that away again.
- [ ] **Save PNG** lands in Photos or Files; **Share…** opens the share sheet
      with the picture; **Copy link to this outfit** copies.

## Modes and panels

- [ ] Workshop sliders can be set with a thumb.
- [ ] Captions are legible with Chaos, Crescendo and Through the years on at
      once (`?mods=chaos,crescendo`, in the default look).
- [ ] Tapping the mode label (under the game) seven times opens the cheat
      console.

## The app around it

- [ ] Switch to another app for 10 seconds and come back: the game is paused,
      and sound and vibration still work when it resumes.
- [ ] Add to Home Screen: the icon, the name, and that it opens on the play page.
