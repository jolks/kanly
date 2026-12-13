# Writing the middle lines of kanji strokes by hand, on Klee One

Kanly draws each kanji stroke by stroke. A stroke is a middle line (an SVG path in a 109×109 box) and its kind; a
brush turns the line into an outline that should look like the schoolbook typeface Klee One. You write the middle
lines of the kanji you are given BY HAND: you read where Klee One's ink is with a ruler and write each stroke as a
few path segments. No script of yours may generate, trace or fit lines.

Run every command from the root of the repository (your working directory). Change nothing in the repository. Write
only into the output directory you are given. Never use rm. No installs. H = scripts/hand

## Tools
- `node $H/info.mjs 木口` — per kanji: the width (write it on the kanji's line), then each stroke in order: its
  kind and a rough machine-laid line. Take from it ONLY the number, order, direction and kind of the strokes. Its
  coordinates are off by up to 3 and it has extra legs the ink does not have: never copy a number from it.
- `uv run -q $H/ruler.py 木 3` — where the ink is, along level lines (every 3 units of y) and along upright lines:
  for each run of ink its middle and (thickness), or [from..to] when the run is long. Step 1.5 for small parts.
- `uv run -q $H/check.py p.txt p.json 木口` — converts your text to JSON and checks every stroke. For each rule
  broken it prints a line `FIX: …` that says what to move and by how much. This is the acceptance test.
- `S=560 node $H/overlay.mjs /abs/p.json src/brush.ts /abs/out.png 木口 2` — picture: your drawing (red) under
  Klee One's outline (blue). Absolute paths. Read the PNG. At most 6 kanji a picture.

## Format
Exactly as `$H/examples.txt` (eleven finished kanji: read all of it first). A block per kanji, a blank line
between blocks: `kanji width`, then one line per stroke, in the order info.mjs gives: kind, mark if any, a space, the
path. Path commands, absolute coordinates, one decimal: M, L (straight), Q (one arc: bend point, end), C (arc with two
bend points).

## Rules. Each has a number the checker enforces
1. **Segments = movements of the pen.** ㇐ ㇑ ㇔ ㇀: `M L`. ㇒ ㇓ ㇏: `M C` (or `M Q`). ㇕ ㇇ ㇖ ㇄ ㇗: `M L L` (the second
   leg of ㇇ is a C when it bows). ㇚ ㇁ ㇃: upright or bowed body, then the hook: `M L L` or `M C L`. ㇆: `M L L L` or
   `M L C L` (level, down, hook). ㇈: `M L C L` (level, the bend down and round as ONE C, hook). ㇟: `M L C L L`
   (down, round corner as one C, level, hook up). ㇛: `M L Q` or `M C C`. Never a segment more. A straight stroke that
   bows less than 0.5 is an L.
2a. **A long left sweep that first runs straight down and then bends away** (the left side of 月 用 周, the ㇒ of 大 火
   人, ㇓): it is still ONE C. Put the first bend point straight below the start, on the straight part's middle, at 35
   to 50% of the stroke's height; the second at 72 to 80% of the height, at about the straight part's x (from 10 left
   of it to 3 right of it). Example, 月's ㇓: `M36.2,17.2 C36.5,52 39,80 10.2,104.7`. A first bend point lower than
   55% of the height makes the curve leave the ink in its lower half.
2. **The line runs through the middle of the ink.** Read the middle off the ruler at three places at least along each
   segment. Within 0.6 everywhere except in the first and last tenth of a stroke.
3. **A free end is AT the ink's edge.** Start and end alike, dots included: the point lies on the edge of the ink where
   the stroke's middle leaves it (for ㇐ starting at ink x 15.2 the start is x 15.2; for a ㇑ whose ink ends at y 104.5
   the end is y 104.5). The checker allows up to 0.9 of ink beyond the point and none missing under it. Do not stop
   short "because the brush adds an end": it does not. ONE exception: the end of a right sweep ㇏ lies 0.5 SHORT
   of its ink's tip (0.2 to 1.0), because the brush gives that end a slanted face.
4. **An end inside another stroke lies ON that stroke's middle line**, and gets a mark (rule 7). Never at that stroke's
   near edge, never through to its far edge. The checker wants at least 1.2 of ink beyond such a point; typically
   there is half that stroke's thickness, 2.5 to 4.
5. **A sharp corner (㇕ ㇆ ㇇ ㇈, where level turns down)** is the point where the middle line of the level leg and the
   middle line of the down leg meet: read each leg's middle at two places at least 8 units away from the corner and
   continue both. Check: going on level past the corner there is 0.55 × width of ink (0.4 to 0.75).
6. **The corner of a hook (㇚ ㇆ ㇈ ㇁ ㇃ ㇟ ㇖)** is where the body's middle line meets the hook's middle line. Check:
   going on past the corner the way the body came there is 0.46 × width of ink (0.27 to 0.8). If the corner sits lower
   the outline pokes out under Klee One's heel; if higher the heel is cut. The hook's end is a free end (rule 3).
7. **Marks**, written right after the kind, say how the stroke meets others in Klee One. Decide each end separately,
   from the ruler, by this test: follow the stroke's ink to its end. Does it end in white, or does it run into the ink
   of another stroke and stop there?
   - start in white, end in white: no mark
   - end inside another stroke: `|`
   - start inside another stroke (its head is hidden in that stroke): `^`
   - both: `+`
   - start in white, but ANOTHER stroke starts at this one's head (the left side of every box 口 日 目 田 国; the ㇓ of
     月 用): `h`; and if it also ends inside another stroke: `H`
   - start beside another stroke with its own head still visible next to it (rare; 道 stroke 4): `v`, with end inside
     another: `V`
   A stroke that only CROSSES another (the upright of 木 through its bar) has free ends: no mark.
8. **A box** (口 and the frames of 日 目 田 国 囗): left side `h`, free at both ends. The top-and-right stroke ㇕ starts
   on the left side's middle line. At the lower right corner read off the ruler which stroke sticks out. In Klee One it
   is nearly always the bottom stroke, about 2.5 past the right side: then ㇕ is `+` and ends on the bottom stroke's
   middle line, and the bottom ㇐ is `^` with a FREE end at its ink's tip (never `+` there). If instead the right side
   runs below the bottom stroke, ㇕ is `^` with a free end and the bottom ㇐ is `+`. Inner bars of 日 目: `+`.
9. **Where the brush is pressed anew after a corner** (kinds ㇜ and ㇙: the two turns of 糸, the foot of 食 衣 長): the
   second leg begins with a head that sticks out behind the corner. Write the stroke as two runs in one path: the first
   leg to the corner, then a new `M` at the tip of that head (a free start, rule 3) and the second leg from there
   through the corner region to its end. See 糸 and 食 in the examples.
10. **Write what the ink shows.** If info.mjs gives a kind the ink contradicts (a ㇚ with no hook), keep the kind
    letter, write the line the ink has, and say so in notes.txt. Never bend a line off the ink's middle to make the
    brush's outline look better: a wrong outline over a right line is the brush's fault; note it.

## Work, per kanji
1. info.mjs and the ruler (step 3; step 1.5 where strokes are short or close).
2. Write every stroke by the rules.
3. Run check.py. Apply each FIX as it says. Repeat until it prints `0 to fix`. A FIX you believe is wrong for this
   stroke (the checker cannot read a place where two strokes run side by side) you may leave, with one line in
   notes.txt saying which and why. At most four rounds a kanji.
4. Make the picture and compare these five things, in this order, fixing the line where they differ: (a) every free
   end reaches Klee One's tip and does not pass it; (b) no gap and no lump where a stroke meets another; (c) each sweep
   bends as Klee One's does along its whole length; (d) corners and hook heels do not poke out of the blue outline;
   (e) parallel strokes are as far apart as in Klee One. Then run check.py once more.

## Output
`p.txt` (all your kanji), `p.json` (from check.py), `notes.txt` (one line per doubt: kanji, stroke number, what and
why; empty file if none). Report back one line: kanji done, FIX lines left, lines in notes.txt.
