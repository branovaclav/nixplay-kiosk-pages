# Design mock — playback info panel

**Mock-up only.** Not wired into the live slideshow. Owner review of layout
before implementation.

## What this is

A brief centred panel (same visual family as the shuffle toast: semi-transparent
black rounded card, body sans stack) that would appear for a few seconds when:

1. the page becomes visible again and playback resumes (`syncVisibility`), and
2. the owner toggles overlay labels (Enter).

Shown over a synthetic demo photo. No album keys, real names, GPS, or family
photos.

## Scenes (1024×768)

| File / `?scene=` | Mode | Situation |
|---|---|---|
| `a-postupne-cached.html` | Postupne | 2 albums, all cached, playing album 2 |
| `b-postupne-caching.html` | Postupne | 3 albums, one still caching |
| `c-nahodne.html` | Náhodne | shuffle-bag cycle progress across albums |

Open any HTML in a 1024×768 window, or `index.html` for links.

## Design decisions (for review)

- **Same family as the shuffle toast:** `rgba(0,0,0,0.55)`, 22px radius, Roboto/Noto
  sans stack — larger card (~440px) because it carries rows, not a single label.
- **Centred** over the photo (same placement as the toast). Brief show + fade would
  match the toast’s opacity transition when implemented.
- **Current album at full opacity; others ~48%.** Thin video-style track + white
  marker; fill follows the numeric position.
- **Cache line** (`N / M pripravených`) only when `ready < total`; omitted when
  that album is fully prepared.
- **Postupne:** per-album marker = index within that album (finished albums sit
  at `N / N`). Config order, top → bottom.
- **Náhodne:** top row is cycle progress (`Zobrazených v tomto kole X / total`);
  each album row is “already shown from this album this cycle / album size”.
  Current photo’s album stays highlighted.
- **Footer:** `Spolu N fotiek` across all albums.
- Invented album names only (`Dovolenka 2025`, `Víkendy`, `Rodinné`). Backdrop is
  a canvas gradient, not a real photo.

## Open questions

1. **Album display names:** CloudKit `records/resolve` returns `share.title`
   (see `notes/icloud-protocol.md`), but the live client never stores or shows
   it today (`README` §6 “Album name … Not used”). Confirm we should persist
   `share.title` per album key, and what to show if title is empty.
2. **Fade duration / triggers:** toast is ~1.5 s; this panel may need longer
   (more text). Same triggers on labels-on and labels-off?
3. **Sequential finished albums:** keep a full bar at `N / N`, or collapse /
   omit finished albums above the current one?
4. **Náhodne wording:** is “zobrazených v tomto kole” clear enough, or prefer
   “v tomto miešaní” / something shorter?

## Not for the frame

`tools/build.py` skips `designs/` for photo-slideshow, so this folder is not
copied into `site/photo-slideshow/`.
