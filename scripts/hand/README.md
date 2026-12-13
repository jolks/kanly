# Drawings written by hand on Klee One

The app draws from `lines.json` (the build copies what it needs to `src/data/strokes.json`) with `src/brush.ts`.

- `lines.json`: all 2494 drawings, a kanji a line: the paths of its strokes (`d`), their kinds (`t`), the width (`w`)
  and a mark a stroke for how it meets others (`e`, explained in `BRIEF.md`). As written, not yet fitted to the font,
  except 38 of them (the eleven of `examples.txt` among them).
- `no-glyph.txt`: the 92 parts Klee One has no glyph for, and where each drawing comes from. They are in `lines.json`
  like the rest, in Klee One's style: written on a kanji that has the part, or taken from the hand-written strokes of
  one (电 from 亀, 甶 from 鬼, 蒦 from 獲), then moved and scaled to where the app draws the part.
- `BRIEF.md`, `examples.txt`: the rules a writer follows, each with a number, and eleven finished kanji.
  `check.py` checks a writer's text against the ink and the rules and says what to move and by how much.
- Who wrote what: 855 kanji by Claude Fable 5.2 under an earlier brief (free ends placed otherwise), the rest by
  Claude Opus 5.5 under this one, 38 fitted to the font. The texts as written are in this
  branch's history (commit 0067dd4, `written/` and `notes/`).
- `src/brush.ts`: the brush these are drawn with. A stroke with corners is one outline; a corner's shape is laid by
  the leg that arrives and the leg that leaves. Where the brush is pressed anew (糸 食) the line starts again (a second
  M) behind the corner; that head is not right yet (too thin in 食, a beak on top).
- `ruler.py`, `info.mjs`: what a writer reads from. `fit3.mjs`: fits lines, widths and end shapes to
  the font (area and the direction of the edge). `edges.mjs`, `closeup.mjs`, `overlay.mjs`, `pairs.mjs`:
  pictures beside the font.

The scripts are run from the root of the repository.
