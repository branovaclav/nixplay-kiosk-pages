# Design mock — playback info panel (approved)

Static 1024×768 scenes matching the **approved** visual (mode icon + title,
`procesujem` spinner, square-ended tracks, `Spolu N fotografií`). Live behaviour
is implemented in `slideshow.js` + `lib/playback-panel.js`.

| File | Scene |
|---|---|
| `a-postupne-cached.html` | Postupne, 2 albums, all ready |
| `b-postupne-caching.html` | Postupne, 3 albums, one still processing |
| `c-nahodne.html` | Náhodne, 3 albums (no cycle block) |

Invented album names only. Backdrop is a canvas gradient. Skipped from Pages
build (`tools/build.py` skips `designs/`).
