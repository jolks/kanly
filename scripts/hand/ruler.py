# /// script
# requires-python = ">=3.12"
# dependencies = ["numpy==2.3.4", "fonttools==4.69.1", "scipy==1.16.3", "shapely==2.1.2", "pillow==12.0.0"]
# ///
# A ruler, nothing more: where Klee One's ink is, read along level and upright lines. Each run of ink is given as
# its middle and (its thickness). No stroke is found or fitted here: the reading is done by whoever writes the strokes.
import sys
sys.path.insert(0, 'scripts')
import numpy as np, klee_lines as K
f = K.Font('data/raw/fonts/KleeOne.ttf')
step = float(sys.argv[2]) if len(sys.argv) > 2 else 3
for ch in sys.argv[1]:
    mask, D = K.raster(f.glyph(ch))
    P, PAD = K.PX, K.PAD
    def runs(line):
        out, on, a = [], False, 0
        for i, v in enumerate(list(line) + [False]):
            if v and not on: a, on = i, True
            if not v and on:
                on = False; x0, x1 = a / P - PAD, i / P - PAD
                out.append(f'{(x0 + x1) / 2:.1f}({x1 - x0:.1f})' if x1 - x0 < 9 else f'[{x0:.1f}..{x1:.1f}]')
        return ' '.join(out)
    print(f'=== {ch}: along level lines (y: x of each run of ink; middle(thickness), or [from..to] if long)')
    for y in np.arange(4, 108, step):
        r = runs(mask[int((y + PAD) * P)])
        if r: print(f'y{y:5.1f}: {r}')
    print(f'=== {ch}: along upright lines (x: y of each run)')
    for x in np.arange(4, 108, step):
        r = runs(mask[:, int((x + PAD) * P)])
        if r: print(f'x{x:5.1f}: {r}')
