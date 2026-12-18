#!/usr/bin/env python3
"""
python3 tools/build_chart_engravings.py [--preview out.png]

The pictures on the voyage chart are taken from real charts of the age, not drawn new: the ships,
sea monsters, beasts, trees and mountains of Willem Blaeu's wall maps of Africa and Asia in Nicolaes
Visscher's edition of 1657 (Library of Congress, Geography and Map Division, items 2017585765 and
2017585761; public domain). tools/chart-engravings/ holds one crop of each, the scan's red channel,
in which the colorist's red wash vanishes and the engraver's ink stays.

Each crop is cleaned of the paper's stains, cut loose from the names and rhumb lines around it,
reduced to the size it is drawn at and laid down in the chart's own three inks (ink, faded ink and
the paper's edge color; src/client/pix.js), a character per screen pixel. The chart draws them at
one screen pixel to the picture's pixel, finer than its own coasts, as an engraver's burin is finer
than a colorist's brush. Writes assets/chart-engravings.js.
"""
import sys, os
from PIL import Image, ImageFilter, ImageDraw
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(HERE, 'chart-engravings')
OUT = os.path.join(HERE, '..', 'assets', 'chart-engravings.js')
INK, FADED, EDGE, PAPER = (56, 38, 22), (128, 96, 62), (186, 150, 92), (228, 208, 156)
BAYER = np.array([0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5]).reshape(4, 4) / 16 + 1 / 32

# name: the width it is drawn at (screen pixels), then how it is cut loose from the chart around it:
#   src    the crop it is taken from, where that is not its own name
#   keep   an outline drawn by hand round the picture (fractions of the crop); or else
#   seeds  points inside the picture: ink that does not hang together with one of them is dropped
#   erase  boxes wiped first
#   fade   how far in from the left, top, right and bottom edges the picture fades out
#   reach  how far the picture's ink is taken to spread (fraction of the crop's width; smaller cuts closer)
PICTURES = {
    'ship_quarter':   dict(width=80, seeds=[(0.45, 0.55)], erase=[(0, 0, 0.3, 0.13)], fade=(0.08, 0, 0.08, 0.1)),
    'ship_broad':     dict(width=76, seeds=[(0.5, 0.55)], erase=[(0.08, 0, 0.3, 0.16)], fade=(0.08, 0, 0.06, 0.1)),
    'ship_great':     dict(width=64, seeds=[(0.5, 0.6)], fade=(0.06, 0, 0.06, 0.08)),
    'monster_tusk':   dict(width=66, keep=[(0.05, 0.6), (0.2, 0.5), (0.28, 0.3), (0.5, 0.1), (0.75, 0.25), (0.9, 0.08), (0.93, 0.4), (1, 0.45),
                                           (1, 0.7), (0.75, 0.8), (0.5, 0.92), (0.2, 0.95), (0, 0.85), (0, 0.7)]),
    'monster_pair':   dict(width=84, keep=[(0, 0.7), (0.2, 0.55), (0.33, 0.52), (0.48, 0.45), (0.55, 0.3), (0.8, 0.15), (0.83, 0.05), (0.97, 0.05),
                                           (0.97, 0.3), (0.8, 0.42), (0.6, 0.55), (0.6, 0.8), (0.45, 0.92), (0.1, 0.95), (0, 0.9)]),
    'monster_turtle': dict(width=72, keep=[(0.05, 0.5), (0.2, 0.38), (0.35, 0.28), (0.42, 0.1), (0.55, 0.1), (0.68, 0.3), (0.78, 0.2), (0.97, 0.18),
                                           (0.97, 0.6), (0.85, 0.8), (0.6, 0.92), (0.3, 0.88), (0.1, 0.75)]),
    'elephant':       dict(width=56, keep=[(0.03, 0.42), (0.12, 0.38), (0.27, 0.42), (0.3, 0.28), (0.45, 0.15), (0.65, 0.12), (0.82, 0.22), (0.97, 0.5),
                                           (0.95, 0.85), (0.6, 0.9), (0.25, 0.88), (0.22, 0.78), (0.05, 0.62)]),
    'rhinoceros':     dict(width=56, keep=[(0.03, 0.62), (0.1, 0.45), (0.15, 0.28), (0.28, 0.25), (0.33, 0.15), (0.5, 0.1), (0.62, 0.08), (0.8, 0.2),
                                           (0.9, 0.42), (0.97, 0.7), (0.95, 0.97), (0.2, 0.97), (0.05, 0.85)]),
    'lion':           dict(width=46, keep=[(0.03, 0.85), (0.05, 0.65), (0.2, 0.55), (0.22, 0.3), (0.35, 0.2), (0.6, 0.17), (0.78, 0.22), (0.88, 0.4),
                                           (0.88, 0.62), (0.9, 0.85), (0.6, 0.92), (0.1, 0.92)]),
    'dragon':         dict(width=78, keep=[(0.02, 0.03), (0.12, 0.1), (0.28, 0.25), (0.4, 0.38), (0.6, 0.27), (0.86, 0.13), (0.88, 0.2), (0.8, 0.38),
                                           (0.9, 0.28), (0.97, 0.3), (0.95, 0.48), (0.9, 0.62), (0.75, 0.72), (0.62, 0.78), (0.62, 0.95), (0.25, 0.98),
                                           (0.1, 0.92), (0.05, 0.72), (0.08, 0.5), (0.2, 0.45), (0.12, 0.3), (0.03, 0.12)]),
    'serpent':        dict(width=56, keep=[(0.04, 0.2), (0.12, 0.08), (0.28, 0.1), (0.42, 0.25), (0.5, 0.2), (0.55, 0.08), (0.75, 0.15), (0.88, 0.3),
                                           (0.93, 0.55), (0.85, 0.8), (0.7, 0.92), (0.45, 0.92), (0.3, 0.78), (0.1, 0.65), (0.08, 0.4), (0.25, 0.4),
                                           (0.2, 0.33), (0.06, 0.3)]),
    'trees':          dict(width=46, cuts=(0.2, 0.45, 0.75), keep=[(0.05, 0.03), (0.4, 0.03), (0.42, 0.42), (0.5, 0.48), (0.6, 0.6), (0.55, 0.72), (0.3, 0.75), (0.1, 0.7),
                                           (0.05, 0.5)]),
    'hill':           dict(src='mountains_c', width=30, cuts=(0.24, 0.5, 0.8),
                           keep=[(0.3, 0.42), (0.44, 0.26), (0.56, 0.16), (0.6, 0.19), (0.68, 0.28), (0.82, 0.36), (0.82, 0.45), (0.62, 0.44), (0.5, 0.36),
                                 (0.4, 0.43)]),
    'range':          dict(src='mountains_c', width=64, strike=[(0.085, 0, 0.385, 1, 0.07)], cuts=(0.24, 0.5, 0.8),
                           keep=[(0.2, 0.2), (0.5, 0.03), (0.97, 0.03), (0.97, 0.97), (0.44, 0.97), (0.3, 0.6)]),
}


def darkness(im):
    """0 for paper to 1 for ink, with the stains and the washes of color taken out."""
    bg = im.filter(ImageFilter.MaxFilter(21)).filter(ImageFilter.GaussianBlur(14))
    a = np.asarray(im).astype(np.float32)
    b = np.asarray(bg).astype(np.float32)
    d = np.clip((b - a) / (b + 1e-6), 0, 1)
    return np.clip(d / max(0.2, float(np.percentile(d, 99.5))), 0, 1)


def picture_only(d, seeds, reach, keep=None):
    """Keep the ink that hangs together with the picture, and drop the names and rhumb lines near it."""
    h, w = d.shape
    if keep:                                                          # an outline drawn by hand round the picture
        m = Image.new('L', (w, h), 0)
        ImageDraw.Draw(m).polygon([(x * w, y * h) for x, y in keep], fill=255)
        m = m.filter(ImageFilter.GaussianBlur(max(1, w * 0.012)))
        return d * np.asarray(m).astype(np.float32) / 255
    r = max(2, w * reach)
    blur = Image.fromarray((d * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(r))
    dense = Image.fromarray(((np.asarray(blur).astype(np.float32) / 255 > 0.14) * 255).astype(np.uint8))
    k = int(r * 1.6) * 2 + 1
    core = np.asarray(dense.filter(ImageFilter.MinFilter(k))) > 0      # a lone line is too thin to outlast this
    todo = []
    for sx, sy in seeds:
        x, y = int(sx * w), int(sy * h)
        near = sorted((i * i + j * j, x + i, y + j) for i in range(-w // 8, w // 8 + 1, 2) for j in range(-w // 8, w // 8 + 1, 2)
                      if 0 <= x + i < w and 0 <= y + j < h and core[y + j, x + i])
        if near: todo.append(near[0][1:])                             # the nearest of the picture to the point given
    got = np.zeros((h, w), bool)
    for x, y in todo: got[y, x] = True
    while todo:
        x, y = todo.pop()
        for u, v in ((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)):
            if 0 <= u < w and 0 <= v < h and core[v, u] and not got[v, u]:
                got[v, u] = True; todo.append((u, v))
    grown = Image.fromarray((got * 255).astype(np.uint8)).filter(ImageFilter.MaxFilter(k + 2))
    grown = Image.fromarray(np.minimum(np.asarray(grown), np.asarray(dense))).filter(ImageFilter.GaussianBlur(max(1, r * 0.5)))
    return d * np.clip(np.asarray(grown).astype(np.float32) / 255 * 1.5, 0, 1)


def build(name, width, src=None, seeds=(), erase=(), strike=(), fade=(0, 0, 0, 0), keep=None, reach=0.018, cuts=(0.15, 0.33, 0.55), grain=0.12):
    d = darkness(Image.open(os.path.join(SRC, (src or name) + '.jpg')).convert('L'))
    h, w = d.shape
    for x0, y0, x1, y1 in erase:
        d[int(y0 * h):int(y1 * h), int(x0 * w):int(x1 * w)] = 0
    if strike:                                                         # a rhumb line struck out where it crosses the picture
        m = Image.new('L', (w, h), 255)
        for x0, y0, x1, y1, t in strike: ImageDraw.Draw(m).line((x0 * w, y0 * h, x1 * w, y1 * h), fill=0, width=int(t * w))
        d = d * (np.asarray(m) > 0)
    d = picture_only(d, seeds, reach, keep)
    xs, ys = np.arange(w) / w, np.arange(h) / h
    for edge, t in ((xs, fade[0]), (1 - xs, fade[2])):
        if t: d *= np.clip(edge / t, 0, 1)[None, :]
    for edge, t in ((ys, fade[1]), (1 - ys, fade[3])):
        if t: d *= np.clip(edge / t, 0, 1)[:, None]
    there = d > 0.2
    if not there.any(): raise SystemExit(f'{name}: nothing left of it; move its seeds')
    cols, lines = np.where(there.any(0))[0], np.where(there.any(1))[0]
    d = d[lines[0]:lines[-1] + 1, cols[0]:cols[-1] + 1]                # the picture alone, so that its width is the width asked for
    h, w = d.shape
    height = int(round(width * h / w))
    v = np.asarray(Image.fromarray((d * 255).astype(np.uint8)).resize((width, height), Image.BOX)).astype(np.float32) / 255
    soft = np.asarray(Image.fromarray((v * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(1.2))).astype(np.float32) / 255
    v = np.clip(v + (v - soft), 0, 1)                                    # the burin's lines kept sharp
    rows = []
    for y in range(height):
        row = ''
        for x in range(width):
            q = v[y, x] + (BAYER[y & 3, x & 3] - 0.5) * grain
            row += 'k' if q > cuts[2] else 'f' if q > cuts[1] else 'e' if q > cuts[0] else ' '
        rows.append(row)
    return rows


def main():
    made = {name: build(name, **opt) for name, opt in PICTURES.items()}
    with open(OUT, 'w') as f:
        f.write("// Generated by tools/build_chart_engravings.py from Blaeu's wall maps of Africa and Asia (Visscher, 1657;\n"
                "// Library of Congress, public domain). A character per screen pixel: k ink, f faded ink, e the paper's edge color.\n"
                'export const ENGRAVINGS = {\n')
        for name, rows in made.items():
            f.write(f'  {name}: [\n' + ''.join(f"    '{r}',\n" for r in rows) + '  ],\n')
        f.write('};\n')
    print(', '.join(f'{n} {len(r[0])}x{len(r)}' for n, r in made.items()))
    if '--preview' in sys.argv:
        z, pad = 4, 6
        W = 1800 // z
        x = y = pad; line = 0; spots = []
        for name, rows in made.items():
            if x + len(rows[0]) + pad > W: x = pad; y += line + pad; line = 0
            spots.append((name, x, y)); x += len(rows[0]) + pad; line = max(line, len(rows))
        sheet = Image.new('RGB', (W, y + line + pad), PAPER); px = sheet.load()
        for name, x0, y0 in spots:
            for j, row in enumerate(made[name]):
                for i, c in enumerate(row):
                    if c != ' ': px[x0 + i, y0 + j] = {'k': INK, 'f': FADED, 'e': EDGE}[c]
        sheet.resize((sheet.width * z, sheet.height * z), Image.NEAREST).save(sys.argv[sys.argv.index('--preview') + 1])


if __name__ == '__main__':
    main()
