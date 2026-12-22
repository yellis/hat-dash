# Third-party notices

Hat Dash stands on other people's work. This file lists every part of the
repository that came from somewhere else, where it came from, and the notice
its licence asks us to keep. The licence for Hat Dash itself is in
[LICENSE](LICENSE).

## 1. The Chromium offline game ("T-Rex runner")

**What:** the game engine. Hat Dash began in December 2020 as a reskin of the
dinosaur game that Chrome shows when there is no network connection.

**Where it is in this repository**

| File | Relation to the Chromium code |
|---|---|
| `original/js/hatdash.js` | Chromium's runner with the Winter Bash 2020 changes (unicorn, hats, pennants, scoring, server calls, anti-cheat). The 2020 changes are © Stack Exchange, Inc., BSD 3-Clause (section 3). |
| `play/js/engine.js` | The same file, further changed by Yaakov Ellis for this edition (fixed timestep, seeded randomness, hooks, touch; © Yaakov Ellis, BSD 3-Clause). Changes are listed in [CHANGELOG.md](CHANGELOG.md). |
| The three sound effects embedded as `data:audio/ogg` in `original/Game.html` and `play/index.html` | Unchanged from Chromium's offline page. |
| The overall page structure of `original/Game.html` | Follows Chromium's offline page. |

The sprite artwork is **not** Chromium's: the dinosaur, cacti and pterodactyls
were replaced in 2020 by the unicorn, hats and pennants (see LICENSE, section 2).

**Upstream**

- Chromium source: `components/neterror/resources/offline.js` (and the
  neighbouring `offline.html` / sound resources) in
  <https://chromium.googlesource.com/chromium/src/>.
- **Where the 2020 game actually got it:** not from Chromium directly, but from
  the standalone copy extracted from the Chromium source by @liuwayong (牛さん):
  <https://github.com/wayou/t-rex-runner> (`index.js`, `index.html`,
  `index.css`). The header line "extract from chromium source code by
  @liuwayong" is kept in both engine files.

**Licence:** BSD 3-Clause (not MIT). The code in wayou/t-rex-runner is
Chromium's and carries Chromium's notice; in 2022 that repository also added a
BSD 3-Clause licence file of its own for the extraction. Both notices are
reproduced here, as the licence requires for source and binary redistribution.
Both engine files keep the original header.

Chromium's notice:

```
Copyright 2015 The Chromium Authors. All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are
met:

   * Redistributions of source code must retain the above copyright
notice, this list of conditions and the following disclaimer.
   * Redistributions in binary form must reproduce the above
copyright notice, this list of conditions and the following disclaimer
in the documentation and/or other materials provided with the
distribution.
   * Neither the name of Google Inc. nor the names of its
contributors may be used to endorse or promote products derived from
this software without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS
"AS IS" AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT
LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR
A PARTICULAR PURPOSE ARE DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT
OWNER OR CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL,
SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT
LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE,
DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY
THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
(INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
```

The notice in wayou/t-rex-runner's LICENSE file:

```
BSD 3-Clause License

Copyright (c) 2022, 牛さん
All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are met:

1. Redistributions of source code must retain the above copyright notice, this
   list of conditions and the following disclaimer.

2. Redistributions in binary form must reproduce the above copyright notice,
   this list of conditions and the following disclaimer in the documentation
   and/or other materials provided with the distribution.

3. Neither the name of the copyright holder nor the names of its
   contributors may be used to endorse or promote products derived from
   this software without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS"
AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE
IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE
FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL
DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR
SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER
CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY,
OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
```

In keeping with the third clause of each: Hat Dash is not endorsed by Google or by the
Chromium project or by the author of wayou/t-rex-runner, and "Chrome" and
"Chromium" are used here only to say where the engine came from.

## 2. Stacks

**What:** `original/css/stacks.1.6.5.min.css`, the Stack Overflow design
system's stylesheet, kept so that the 2020 original looks as it did.
Used only by `original/Game.html`.

**Upstream:** <https://github.com/StackExchange/Stacks>, <https://stackoverflow.design/>

**Licence:** MIT.

```
The MIT License (MIT)

Copyright 2017-2024 Stack Exchange Inc.

Permission is hereby granted, free of charge, to any person obtaining a copy of
this software and associated documentation files (the "Software"), to deal in
the Software without restriction, including without limitation the rights to
use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of
the Software, and to permit persons to whom the Software is furnished to do so,
subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS
FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR
COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER
IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN
CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
```

## 3. The 2020 originals (Stack Exchange, Inc.) and the names

The unicorn, hat and pennant artwork from the original 2020 files
(`original/img`, the same sprites in `play/img`, and the icons and link-preview
picture cut from them) and the Winter Bash 2020 changes to the game code are
© Stack Exchange, Inc. Yaakov Ellis wrote the code changes while working at
Stack Overflow. Both are published here, in this open-source project, with the
permission Jody Bailey and Philippe Beaudette of Stack Overflow gave Yaakov
Ellis to present and open-source the 2020 game. The 2020 artwork and the 2020
code changes are both released under BSD 3-Clause with that permission
(copyright Stack Exchange, Inc.). See LICENSE, section 2. "Stack Exchange",
"Stack Overflow" and "Winter Bash" are names of Stack Exchange, Inc., and the
licence does not cover them. This is a fan tribute, not an official Stack
Exchange or Stack Overflow product, and Stack Exchange, Inc. has not endorsed it.

The hats in the Wardrobe (`wardrobe/hats.js`) are new drawings made for this
project, named after the kinds of hats Winter Bash gave out. They are not
copies of the official hat artwork.

## 4. Quoted posts

Posts from Meta Stack Exchange that are quoted in the history
(`docs/HISTORY.md`, `history/`) are licensed CC BY-SA by their authors, who are
named and linked next to each quote.

## 5. No other dependencies

There are no npm packages or fonts. The tools under `tools/` use only Node's
standard library. Two things load from elsewhere: the 2020 original
(`original/Game.html`) loads jQuery 3.5.1 from `code.jquery.com`, as it did in
2020; and every page can load Google Analytics (`gtag.js` from
`www.googletagmanager.com`), but only after the visitor allows it on the
cookie banner (`site/analytics.js`, `privacy/`). Google's code is not part of
this repository and is used under Google's terms.
