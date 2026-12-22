# Official hat art (optional)

The Wardrobe draws all of its hats itself, in code (`../hats.js`). This folder is
for the day Stack Exchange says yes to using the original Winter Bash artwork.

**Only put images here with Stack Exchange's written permission.** The original
hats are Stack Exchange's artwork; they are not covered by this repository's
licence, and nothing in this folder should be added on the assumption that it is
fine.

## How it works

The Wardrobe loads `official/index.json` on start-up and shows its hats as an
extra **Official** year tab. It ships as an empty list (`[]`), so nothing
appears; if the file is missing, the page gets a 404 and carries on just the
same.

`index.json` is an array:

```json
[
  {
    "id": "santa-2012",
    "name": "Santa Hat",
    "year": 2012,
    "how": "Post or vote on December 25.",
    "src": "santa-2012.png",
    "anchor": { "x": 40, "y": 70, "w": 56 }
  }
]
```

| field    | meaning |
|----------|---------|
| `id`     | lowercase letters, digits and dashes; unique. It becomes `official-<id>` in share links. |
| `name`   | shown in the picker. |
| `year`   | shown with the name. |
| `how`    | one line on how it was earned. |
| `src`    | the PNG, relative to this folder. Transparent background; any size (around 100 to 300 px wide works well). |
| `anchor` | optional. In the image's own pixels: `x`, `y` is the point that sits on the head (the middle of the hat's opening, or of the brim's underside), and `w` is the width that should match the top of a head. Leave it out and the hat sits by (nearly) its bottom-centre, sized as if a head were 70% of its width. Add `"kind": "eyes"`, `"face"` or `"neck"` for things that are not worn on top. |

Images are loaded from the same site as the page, so they can be exported
without any cross-origin trouble.
