#!/usr/bin/env python3
"""Builds the sprite-stack slice strips used by the game.

Every object is sculpted as a small voxel volume and written out as a
horizontal strip of top-down slices, ground slice on the left, in the same
layout the sprite-stacking tool (github.com/danielwh2/sprite-stacking)
produces: the nose points DOWN (+y) in every slice. A strip carved by that
tool from a 4-view sheet can be dropped into assets/ and listed in the
manifest the same way.

    python3 tools/build_assets.py            # writes assets/*.png + manifest.js
    python3 tools/build_assets.py --preview  # also writes a turntable check sheet
    python3 tools/build_assets.py --fine     # instead writes the ships at twice the grain to assets/hd (nothing uses them now)

Needs Pillow and NumPy.
"""
from __future__ import annotations

import argparse
import json
import math
import re
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "assets"


def hexc(h: str) -> tuple[int, int, int]:
    h = h.lstrip("#")
    return tuple(int(h[i : i + 2], 16) for i in (0, 2, 4))


def lerp(a, b, t):
    return a + (b - a) * t


def smooth(t):
    t = max(0.0, min(1.0, t))
    return t * t * (3 - 2 * t)


def shade(c, k):
    return tuple(max(0, min(255, int(round(v * k)))) for v in c)


class Vol:
    """A voxel volume: x across, y along (nose at +y), z up."""

    def __init__(self, W: int, L: int, H: int):
        self.W, self.L, self.H = W, L, H
        self.res = 1                      # voxels per art pixel
        self.a = np.zeros((H, L, W, 4), np.uint8)
        self.t = np.zeros((H, L, W, 2), np.uint8)   # per-voxel tag for animated parts (see SAIL_* below)

    def set(self, x, y, z, c, tag=(0, 0)):
        x, y, z = int(round(x)), int(round(y)), int(round(z))
        if 0 <= x < self.W and 0 <= y < self.L and 0 <= z < self.H:
            self.a[z, y, x, :3] = c
            self.a[z, y, x, 3] = 255
            self.t[z, y, x] = tag

    def clear(self, x, y, z):
        if 0 <= x < self.W and 0 <= y < self.L and 0 <= z < self.H:
            self.a[z, y, x] = 0
            self.t[z, y, x] = 0

    def has(self, x, y, z) -> bool:
        if 0 <= x < self.W and 0 <= y < self.L and 0 <= z < self.H:
            return self.a[z, y, x, 3] > 0
        return False

    def box(self, x0, x1, y0, y1, z0, z1, c):
        for z in range(z0, z1 + 1):
            for y in range(y0, y1 + 1):
                for x in range(x0, x1 + 1):
                    self.set(x, y, z, c)

    def ball(self, cx, cy, cz, r, colfn):
        ir = int(math.ceil(r))
        for dz in range(-ir, ir + 1):
            for dy in range(-ir, ir + 1):
                for dx in range(-ir, ir + 1):
                    if dx * dx + dy * dy + dz * dz <= r * r:
                        self.set(cx + dx, cy + dy, cz + dz, colfn(dx, dy, dz))

    def tube(self, p0, p1, r, c):
        n = int(max(abs(p1[i] - p0[i]) for i in range(3)) * 2) + 1
        ir = int(math.ceil(r))
        for i in range(n + 1):
            t = i / n
            px, py, pz = (lerp(p0[k], p1[k], t) for k in range(3))
            for dy in range(-ir, ir + 1):
                for dx in range(-ir, ir + 1):
                    if dx * dx + dy * dy <= r * r + 0.01:
                        self.set(px + dx, py + dy, pz, c)

    def trimmed(self) -> "Vol":
        top = self.H
        while top > 1 and not self.a[top - 1, :, :, 3].any():
            top -= 1
        v = Vol(self.W, self.L, top)
        v.res = self.res
        v.a = self.a[:top].copy()
        v.t = self.t[:top].copy()
        return v

    def strip(self) -> Image.Image:
        return Image.fromarray(np.concatenate(list(self.a), axis=1), "RGBA")

    def has_tags(self) -> bool:
        return bool(self.t[..., 0].any())

    def tag_strip(self) -> Image.Image:
        """Tags as an opaque image (R kind, G value) so no browser alters them on load."""
        t = np.zeros(self.t.shape[:3] + (4,), np.uint8)
        t[..., :2] = self.t
        t[..., 3] = 255
        return Image.fromarray(np.concatenate(list(t), axis=1), "RGBA")


# --------------------------------------------------------------------------
# Ship
# --------------------------------------------------------------------------

SAIL_A, SAIL_B = 1, 2      # sail groups; furled bundles are tagged group + 2
ANCHOR_S, ANCHOR_P = 5, 7  # the starboard and port bowers on their catheads (the game draws their cables)
MAST = 6                   # a mast or its shrouds; G is which mast (1 fore, 2 main, 3 mizzen), so one can be shot away
MAST_IDS = dict(fore=1, main=2, mizzen=3)
# What fittings may change on her (the game recolors these by what she has fitted, src/client/fitlook.js): her
# bottom below the waterline (copper sheathing), her side's planking (iron bands, doubled oak) and her guns' barrels,
# G how far in from the muzzle a barrel's voxel is (1 at the muzzle to 11 at the breech, 12 the knob), so a short
# battery can be drawn without the part that stands out of the port
BOTTOM, SIDE, GUN = 8, 9, 10
# a gun's carriage, so the parts in her battery can change it (src/client/fitlook.js): G how far inboard of her side it
# is (2 to 7), plus 10 for the bed between the cheeks and 20 for the step under the breech
CARRIAGE = 12
# oars or paddles: the game hides these and draws them itself, pulling through their stroke (src/client/view.js
# oarPoints); the inventory's portrait keeps them as built. The manifest's `oars` gives where each one's loom rests
OAR = 11
# what a voxel of a hull's bare shell is: her planking outside, the deck, the inside of her bulwarks, the cap rail
SHELL_SIDE, SHELL_DECK, SHELL_INNER, SHELL_CAP = 1, 2, 3, 4

PLAYER = dict(
    tar="#1f1b23", hull_a="#4c3122", hull_b="#573926", wale="#2a1f1a",
    accent="#8f6236", accent_b="#82582f", cap="#c9955c",
    deck_a="#cfa56e", deck_b="#bb8f5a", fill="#7b5334",
    mast="#80583a", mast_b="#674530", spar="#4a3020",
    sail="#f5ecd4", sail_b="#ebdfc1", sail_c="#d3c198", emblem="#2c2a30",
    flag="#c22f2f", flag_b="#8f1f24", gold="#e8b84a", glass="#ffe08a",
    iron="#2a2c33", iron_b="#3c3f48", rope="#b79a6a",
    stripes=False, skull=True,
)

MERCHANT = dict(
    PLAYER,
    hull_a="#3f4a5c", hull_b="#4b5870", wale="#e9e2cf", tar="#22252d",
    accent="#2f6f7d", accent_b="#25596a", cap="#c9b48c",
    sail="#f6f1e4", sail_b="#b9433a", sail_c="#93302c",
    flag="#f0c040", flag_b="#c9962c",
    stripes=True, skull=False,
)

SKULL = [
    ".#####.",
    "#######",
    "#..#..#",
    "#..#..#",
    "###.###",
    ".#####.",
    ".#.#.#.",
]


# A hull's lines, as fractions of her half-beam and of her length (0 stern, 1 bow):
# stern is how full she is at the transom, filling out over stern_len; entry is
# where the bow starts to narrow, bow_pow and bow_exp how bluff (high pow, low
# exp) or fine it is; tumble is how much narrower she is at the rail than at
# her widest, from tumble_from art px up, with tumble_aft more at the stern;
# bow_min leaves a flat transom across the bow, as on a junk; round is how far
# forward the transom's corners are rounded off, counter how far the stern
# overhangs the water (it rakes aft from the waterline up).
HULL = dict(stern=0.72, stern_len=0.34, entry=0.56, bow_pow=2.2, bow_exp=0.72,
            tumble=0.0, tumble_aft=0.0, tumble_from=4, bow_min=0.0, round=0.06, counter=0.05)

# Ship classes. Sizes and heights are in art pixels unless marked voxels; the
# builder multiplies by R. decks: (s up to which / from which it runs, height);
# s runs 0 at the stern to 1 at the bow. masts: (name, s, truck height, top
# height, deck it steps on). square: each mast's square sails as (head, foot,
# half-width at the head, at the foot, belly, group, options). gaffs: fore-and-aft
# sails with a boom and gaff. headsails: (clearance ahead of the foremost mast,
# reach past the bow in voxels, foot at the mast end, at the bow end, head at the
# mast end, at the bow end). drive: each rig's share of her driving canvas.
FRIGATE = dict(
    W=37, L=90, H=64, HL=62, beam=9.7,
    decks=dict(poop=(0.12, 11), quarter=(0.30, 9), fore=(0.80, 8), waist=6),
    wale=5, accent=6,
    ports=(0.36, 0.44, 0.52, 0.60, 0.68),           # lidded ports on the gun deck below; her guns are drawn above them
    guns=(0.37, 0.46, 0.55, 0.66),                  # where the guns stand on a ship with no ports (the trader's are her own)
    stern_rows=((7, 8), (10, 11)), galleries=True,
    lanterns=((-7, 0), (0, 2), (7, 0)),
    hatches=((0.575, 6, 7), (0.695, 4, 4)),
    barrels=((-9, 0.505, 0), (-9, 0.505, 5), (-4.5, 0.505, 2), (9, 0.735, 0), (9, 0.735, -5)),
    crates=((-12, 0.72, 0, 5, 5, 4), (-11, 0.72, -6, 4, 5, 3), (6, 0.40, 0, 5, 5, 4)),
    coils=((5, 0.47, -5), (-5, 0.745, 5)),
    capstan=0.395, wheel=0.265, boat=0.60,
    masts=(("fore", 0.745, 47, 29, "fore"), ("main", 0.47, 56, 31, "waist"), ("mizzen", 0.205, 41, 27, "quarter")),
    square=dict(
        fore=((28, 14, 11, 12, 4.0, "B"), (43, 31, 8, 10, 3.2, "A", dict(patch=(-9, 6)))),
        main=((30, 13, 12, 13, 4.5, "B", dict(emblem=True)), (45, 33, 9, 11, 3.5, "A"), (54, 47, 6, 8, 2.2, "B")),
        mizzen=((37, 26, 7, 9, 3.0, "A", dict(patch=(4, 8))),),
    ),
    gaffs=(dict(name="spanker", mast="mizzen", n=14, boom=21, throat=25, peak=34),),
    headsails=((9, 22, 13, 16.5, 33, 16.5), (9, 8, 12, 15, 23, 15)),
    pennant="main",
    drive=dict(fore=0.3, main=0.4, mizzen=0.15, spanker=0.15),
    delay=dict(main=0, fore=0.25, hull=0.45, mizzen=0.6, spanker=0.85, pennant=0),
    brace=dict(fore=0.8, main=0.7, mizzen=0.62),
    sailors=((-0.5, ("wheel", -3), "quarter", "red", "dark"), (-13, (0.46, 4), "waist", "white", "red"),
             (11, (0.56, 0), "waist", "blue", "dark"), (10, (0.64, 0), "waist", "white", "dark"),
             (-2.5, (0.85, 0), "fore", "red", "white"), (3, ("main", -3), ("top", "main"), "white", "red")),
)

# a trader: the same hull, but she carries cargo where the frigate has her gun deck
TRADER = dict(FRIGATE, beam=10.3, ports=(), guns=(0.40, 0.53, 0.66),
              hatches=((0.58, 7, 8), (0.70, 5, 5), (0.43, 5, 5)))

BRIG = dict(
    W=37, L=80, H=58, HL=52, beam=8.6,
    decks=dict(quarter=(0.22, 7), fore=(0.86, 7), waist=5),
    wale=4, accent=5,
    ports=(), guns=(0.34, 0.45, 0.56, 0.67),
    stern_rows=((5, 6),), galleries=False,
    lanterns=((0, 0),),
    hatches=((0.53, 5, 6), (0.75, 3, 3)),
    barrels=((-7, 0.62, 0), (-7, 0.62, 5), (7, 0.80, 0)),
    crates=((5, 0.30, 0, 4, 5, 3),),
    coils=((4, 0.50, -6), (-4, 0.78, 4)),
    capstan=0.40, wheel=0.15, boat=(0.565, 9),
    masts=(("fore", 0.70, 44, 26, "waist"), ("main", 0.43, 50, 28, "waist")),
    square=dict(
        fore=((25, 12, 10, 11, 3.6, "B", dict(emblem=True)), (39, 28, 7.5, 9, 3.0, "A", dict(patch=(-7, 5)))),
        main=((41, 30, 8, 10, 3.2, "A"), (49, 43, 5, 7, 2.0, "B")),
    ),
    gaffs=(dict(name="spanker", mast="main", n=19, boom=16, throat=25, peak=33),),
    headsails=((9, 20, 11, 14, 29, 14), (9, 6, 10, 13, 21, 13)),
    pennant="main",
    drive=dict(fore=0.45, main=0.3, spanker=0.25),
    delay=dict(fore=0, hull=0.4, main=0.25, spanker=0.7, pennant=0),
    brace=dict(fore=0.8, main=0.7),
    sailors=((-0.5, ("wheel", -3), "quarter", "red", "dark"), (-10, (0.45, 4), "waist", "white", "red"),
             (9, (0.56, -4), "waist", "blue", "dark"), (-2.5, (0.9, 0), "fore", "white", "dark"),
             (3, ("main", -3), ("top", "main"), "white", "red")),
)

# a topsail sloop: one mast with a big fore-and-aft mainsail and a square topsail above it
SLOOP = dict(
    W=37, L=68, H=52, HL=40, beam=7.0,
    decks=dict(waist=5),
    wale=3, accent=4,
    ports=(), guns=(0.36, 0.50, 0.64),
    stern_rows=((4, 5),), galleries=False,
    lanterns=(),
    hatches=((0.47, 4, 4),),
    barrels=((-5, 0.78, 0), (5, 0.30, 0)),
    crates=(),
    coils=((-4, 0.70, 3), (4, 0.22, -4)),
    capstan=None, wheel=0.12,
    masts=(("main", 0.62, 44, 33, "waist"),),
    square=dict(main=((43, 35, 7, 8.5, 2.4, "B"),)),
    gaffs=(dict(name="mainsail", mast="main", n=21, boom=9, throat=28, peak=36),),
    headsails=((4, 24, 8, 11, 30, 11), (4, 8, 7, 10, 22, 10)),
    pennant="main",
    drive=dict(main=0.2, mainsail=0.8),
    delay=dict(mainsail=0, hull=0.3, main=0.6, pennant=0),
    brace=dict(main=0.8),
    top_r=5.6,
    sailors=((-0.5, ("wheel", -3), "waist", "red", "dark"), (-6, (0.50, 4), "waist", "white", "red"),
             (2, (0.86, 0), "waist", "blue", "dark")),
)

# a Baltimore-style schooner: a long, low, narrow hull with a fine bow, two raked
# masts with big fore-and-aft sails, a small square fore topsail and a long bowsprit
SCHOONER = dict(
    W=37, L=88, H=60, HL=50, beam=6.4,
    shape=dict(stern=0.6, stern_len=0.4, entry=0.30, bow_pow=1.5, bow_exp=0.95),
    decks=dict(waist=4),
    wale=3, accent=4,
    ports=(), guns=(0.30, 0.44, 0.58, 0.71),
    stern_rows=((3, 4),), galleries=False,
    lanterns=((0, 1),),
    hatches=((0.51, 4, 5), (0.25, 3, 3)),
    barrels=((-5, 0.80, 0), (5, 0.20, 0)),
    crates=(),
    coils=((-4, 0.64, 3), (4, 0.36, -4), (-4, 0.15, 0)),
    capstan=None, wheel=0.08,
    rake=0.07, sprit=1.3, sheer=(0.8, 2.0),
    masts=(("fore", 0.66, 48, 35, "waist"), ("main", 0.37, 53, 38, "waist")),
    square=dict(fore=((47, 39, 6.5, 8, 2.2, "B"),)),
    gaffs=(dict(name="foresail", mast="fore", n=12, boom=10, throat=30, peak=38),
           dict(name="mainsail", mast="main", n=24, boom=10, throat=33, peak=44)),
    headsails=((5, 32, 9, 12, 33, 12), (5, 12, 8, 11, 23, 11)),
    pennant="main",
    drive=dict(fore=0.1, foresail=0.38, mainsail=0.52),
    delay=dict(mainsail=0, foresail=0.2, hull=0.3, fore=0.6, pennant=0),
    brace=dict(fore=0.85),
    top_r=5.6,
    sailors=((-0.5, ("wheel", -3), "waist", "red", "dark"), (-5, (0.50, 3), "waist", "white", "red"),
             (4, (0.62, -3), "waist", "blue", "dark"), (1, (0.88, 0), "waist", "white", "dark")),
)

# a Dutch fluyt: a short, bluff, pear-shaped hull whose sides lean in to a narrow
# deck, with a tall rounded stern; square sails on the fore and main (no
# topgallants) and a lateen mizzen; few guns and the decks stacked with cargo
FLUYT = dict(
    W=37, L=86, H=62, HL=56, beam=10.4,
    shape=dict(stern=0.88, stern_len=0.22, entry=0.66, bow_pow=2.8, bow_exp=0.5,
               tumble=0.24, tumble_aft=0.22, tumble_from=3),
    decks=dict(poop=(0.13, 13), quarter=(0.30, 10), fore=(0.85, 7), waist=5),
    wale=3, accent=6,
    ports=(), guns=(0.42, 0.56, 0.69),
    stern_rows=((9, 10),), galleries=False,
    lanterns=((0, 3),),
    hatches=((0.61, 6, 6), (0.39, 5, 4)),
    barrels=((-7, 0.70, 0), (-7, 0.70, 5), (-2.5, 0.70, 2), (7, 0.53, 0), (7, 0.53, 5), (8, 0.81, 0)),
    crates=((-10, 0.535, -4, 5, 5, 4), (-10, 0.535, 2, 4, 4, 3), (5, 0.36, -2, 5, 5, 4), (-9, 0.36, -2, 4, 5, 3),
            (4, 0.66, -3, 4, 5, 4)),
    coils=((5, 0.45, -5), (-5, 0.79, 3)),
    capstan=None, wheel=0.22, sheer=(1.6, 1.2),
    masts=(("fore", 0.755, 43, 26, "fore"), ("main", 0.49, 49, 28, "waist"), ("mizzen", 0.20, 40, 35, "quarter")),
    square=dict(
        fore=((25, 13, 10.5, 11.5, 4.0, "B"), (38, 28, 7.5, 9.5, 3.2, "A", dict(patch=(-8, 5)))),
        main=((27, 12, 11.5, 12.5, 4.5, "B", dict(emblem=True)), (43, 30, 8.5, 10.5, 3.5, "A")),
    ),
    gaffs=(dict(name="lateen", mast="mizzen", n=16, boom=19, throat=31, peak=46, lateen=True),),
    headsails=((9, 18, 12, 15, 27, 15),),
    pennant="main",
    drive=dict(fore=0.42, main=0.44, lateen=0.14),
    delay=dict(main=0, fore=0.25, hull=0.45, lateen=0.7, pennant=0),
    brace=dict(fore=0.7, main=0.6),
    sailors=((-0.5, ("wheel", -3), "quarter", "red", "dark"), (-9, (0.47, 4), "waist", "white", "red"),
             (8, (0.60, -4), "waist", "blue", "dark"), (-2.5, (0.9, 0), "fore", "white", "dark")),
)

# a Spanish galleon: a huge, slow treasure ship with towering castles fore and
# aft, a beak under the bowsprit, sides that lean in, three tiers of guns and a
# lateen mizzen
GALLEON = dict(
    W=39, L=102, H=72, HL=66, beam=10.8,
    shape=dict(stern=0.86, stern_len=0.24, entry=0.62, bow_pow=2.4, bow_exp=0.6,
               tumble=0.22, tumble_aft=0.16, tumble_from=4),
    decks=dict(poop=(0.14, 16), quarter=(0.32, 12), fore=(0.80, 11), waist=6),
    wale=4, accent=7,
    ports=(0.30, 0.39, 0.48, 0.57, 0.66, 0.75), port_rows=(3, 5),
    guns=(0.40, 0.52, 0.64),
    stern_rows=((9, 10), (12, 13)), galleries=True,
    lanterns=((-8, 0), (0, 3), (8, 0)),
    hatches=((0.61, 6, 6), (0.40, 4, 4)),
    barrels=((-9, 0.46, 0), (-9, 0.46, 5), (9, 0.66, 0)),
    crates=((7, 0.45, -2, 5, 5, 4),),
    coils=((-5, 0.67, 5), (5, 0.57, -5)),
    capstan=0.72, wheel=0.26, boat=0.62,
    beak=8, sheer=(1.0, 0.8),
    masts=(("fore", 0.775, 52, 31, "fore"), ("main", 0.50, 60, 34, "waist"), ("mizzen", 0.22, 50, 46, "quarter")),
    square=dict(
        fore=((31, 17, 12, 13, 4.2, "B"), (46, 34, 8, 10.5, 3.2, "A")),
        main=((34, 16, 13, 14, 4.8, "B", dict(emblem=True)), (52, 37, 9, 11.5, 3.6, "A"), (59, 54, 5, 7, 2.0, "B")),
    ),
    gaffs=(dict(name="lateen", mast="mizzen", n=18, boom=25, throat=40, peak=58, lateen=True),),
    headsails=((9, 22, 14, 18, 37, 18), (9, 8, 13, 17, 27, 17)),
    pennant="main",
    drive=dict(fore=0.38, main=0.48, lateen=0.14),
    delay=dict(main=0, fore=0.25, hull=0.45, lateen=0.7, pennant=0),
    brace=dict(fore=0.62, main=0.55),
    sailors=((-0.5, ("wheel", -3), "quarter", "red", "dark"), (-11, (0.47, 4), "waist", "white", "red"),
             (10, (0.56, -4), "waist", "blue", "dark"), (10, (0.66, 0), "waist", "white", "dark"),
             (-3, (0.88, 0), "fore", "red", "white"), (3, (0.10, 0), "poop", "red", "dark")),
)

# a Barbary xebec: long, narrow and low, overhanging at both ends with a beak,
# three lateen masts (the foremast raked forward) and a row of sweeps
XEBEC = dict(
    W=37, L=92, H=60, HL=54, beam=6.4,
    shape=dict(stern=0.42, stern_len=0.42, entry=0.42, bow_pow=1.6, bow_exp=0.9),
    decks=dict(quarter=(0.16, 6), waist=4),
    wale=3, accent=4,
    ports=(), guns=(0.30, 0.41, 0.52, 0.63, 0.74),
    stern_rows=(), galleries=False,
    lanterns=((0, 1),),
    hatches=((0.46, 3, 3),),
    barrels=((-4, 0.83, 0),),
    crates=(),
    coils=((3, 0.57, 0), (-3, 0.36, 0)),
    capstan=None, wheel=None,
    sprit=0, beak=7, head=False, tops=False, shrouds=False, sheer=(1.4, 1.4),
    rake=dict(fore=-0.12, main=-0.03, mizzen=0.0),
    masts=(("fore", 0.80, 30, 28, "waist"), ("main", 0.50, 35, 33, "waist"), ("mizzen", 0.17, 29, 27, "quarter")),
    square=dict(),
    gaffs=(dict(name="foresail", mast="fore", n=13, boom=11, throat=27, peak=42, lateen=True),
           dict(name="mainsail", mast="main", n=17, boom=11, throat=32, peak=50, lateen=True),
           dict(name="mizzensail", mast="mizzen", n=11, boom=12, throat=26, peak=38, lateen=True)),
    headsails=(),
    oars=dict(n=7, s0=0.27, s1=0.73, reach=8, rake=2),
    pennant="main",
    drive=dict(foresail=0.32, mainsail=0.45, mizzensail=0.23),
    delay=dict(mainsail=0, foresail=0.2, mizzensail=0.4, hull=0.3, pennant=0),
    brace=dict(),
    sailors=((0, (0.10, 0), "quarter", "red", "dark"), (-3, (0.44, 0), "waist", "white", "red"),
             (3, (0.60, 0), "waist", "red", "white"), (-2.5, (0.70, 0), "waist", "white", "dark"),
             (2.5, (0.36, 0), "waist", "blue", "white")),
)

# an Arab dhow (a baghlah): a long raked stem, a high carved transom, two lateen
# masts raked forward, steered by tiller, her bottom greased white
DHOW = dict(
    W=37, L=82, H=58, HL=50, beam=8.0,
    shape=dict(stern=0.78, stern_len=0.24, entry=0.42, bow_pow=1.7, bow_exp=0.85),
    decks=dict(poop=(0.20, 10), waist=5),
    wale=3, accent=7,
    ports=(), guns=(0.46, 0.64),
    stern_rows=((7, 8),), galleries=False,
    lanterns=(),
    hatches=((0.50, 5, 4), (0.71, 3, 3)),
    barrels=((-6, 0.38, 0), (-6, 0.38, 5), (6, 0.36, 0), (6, 0.80, 0), (-5, 0.80, 0)),
    crates=((3, 0.27, -2, 4, 4, 3), (-8, 0.62, -2, 4, 5, 3)),
    coils=((4, 0.66, 3),),
    capstan=None, wheel=None,
    sprit=0, head=False, tops=False, shrouds=False, sheer=(1.0, 2.6),
    rake=dict(main=-0.10, mizzen=-0.06),
    masts=(("main", 0.58, 33, 31, "waist"), ("mizzen", 0.27, 30, 28, "waist")),
    square=dict(),
    gaffs=(dict(name="mizzensail", mast="mizzen", n=13, boom=17, throat=27, peak=40, lateen=True),
           dict(name="mainsail", mast="main", n=20, boom=13, throat=30, peak=50, lateen=True)),
    headsails=(),
    pennant="main",
    drive=dict(mainsail=0.68, mizzensail=0.32),
    delay=dict(mainsail=0, mizzensail=0.3, hull=0.3, pennant=0),
    brace=dict(),
    sailors=((0, (0.10, 0), "poop", "white", "white"), (-4, (0.45, 3), "waist", "white", "white"),
             (4, (0.70, -3), "waist", "blue", "white"), (1, (0.86, 0), "waist", "white", "dark")),
)

# a Chinese junk: a flat transom bow with an eye either side, a high stern with a
# great rudder, and three unstayed masts with battened lugsails of tanned canvas
JUNK = dict(
    W=37, L=84, H=62, HL=56, beam=9.6,
    shape=dict(stern=0.80, stern_len=0.2, entry=0.6, bow_pow=2.6, bow_exp=0.6, bow_min=0.45),
    decks=dict(poop=(0.16, 13), quarter=(0.30, 9), fore=(0.86, 8), waist=5),
    wale=3, accent=7,
    ports=(), guns=(0.40, 0.52, 0.64, 0.76),
    stern_rows=((9, 11),), galleries=False,
    lanterns=((0, 4),),
    hatches=((0.47, 5, 6), (0.68, 4, 3)),
    barrels=((-8, 0.60, 0), (8, 0.60, 0), (8, 0.60, 5)),
    crates=((-11, 0.37, 0, 4, 5, 3), (6, 0.36, 0, 4, 4, 3)),
    coils=((-5, 0.74, 4),),
    capstan=None, wheel=None,
    sprit=0, head=False, tops=False, shrouds=False, oculus=0.93, sheer=(1.6, 2.8),
    rake=dict(fore=-0.10),
    masts=(("fore", 0.84, 41, 39, "fore"), ("main", 0.55, 55, 53, "waist"), ("mizzen", 0.22, 42, 40, "quarter")),
    square=dict(),
    gaffs=(dict(name="foresail", mast="fore", n=13, boom=13, throat=35, peak=40, gaff=0.9, battens=6),
           dict(name="mainsail", mast="main", n=19, boom=12, throat=45, peak=52, gaff=0.9, battens=6),
           dict(name="mizzensail", mast="mizzen", n=12, boom=17, throat=36, peak=41, gaff=0.9, battens=6)),
    headsails=(),
    pennant="main",
    drive=dict(foresail=0.3, mainsail=0.48, mizzensail=0.22),
    delay=dict(mainsail=0, foresail=0.2, mizzensail=0.35, hull=0.3, pennant=0),
    brace=dict(),
    sailors=((0, (0.08, 0), "poop", "blue", "dark"), (-6, (0.45, 4), "waist", "blue", "dark"),
             (6, (0.62, -3), "waist", "white", "dark"), (-2, (0.92, 0), "fore", "blue", "dark")),
)

# a war canoe (piragua): a long open dugout crammed with paddlers and boarders,
# one mast with a small spritsail, and a light gun on each side
PIRAGUA = dict(
    W=25, L=50, H=36, HL=34, beam=3.8,
    shape=dict(stern=0.3, stern_len=0.45, entry=0.5, bow_pow=1.6, bow_exp=0.9),
    decks=dict(waist=2),
    wale=1, accent=2,
    ports=(), guns=(0.50,),
    stern_rows=(), galleries=False,
    lanterns=(),
    hatches=(),
    barrels=((0, 0.26, 0),),
    crates=(),
    coils=((0, 0.80, 0),),
    capstan=None, wheel=None,
    sprit=0, head=False, tops=False, shrouds=False, sheer=(1.4, 1.8),
    masts=(("main", 0.64, 26, 24, "waist"),),
    square=dict(),
    gaffs=(dict(name="mainsail", mast="main", n=12, boom=5, throat=20, peak=25, gaff=0.85),),
    headsails=(),
    oars=dict(n=5, s0=0.24, s1=0.76, reach=4, rake=1),
    pennant="main",
    drive=dict(mainsail=1.0),
    delay=dict(mainsail=0, hull=0.3, pennant=0),
    brace=dict(),
    sailors=((0, (0.12, 0), "waist", "red", "dark"), (-1.5, (0.30, 0), "waist", "white", "red"),
             (1.5, (0.40, 0), "waist", "blue", "dark"), (-1.5, (0.56, 0), "waist", "white", "dark"),
             (1.5, (0.74, 0), "waist", "red", "white"), (-1.5, (0.84, 0), "waist", "white", "red")),
)

# a brigantine: a light privateer square-rigged on the fore with course,
# topsail and topgallant, and a big fore-and-aft mainsail on the main
BRIGANTINE = dict(
    W=37, L=80, H=56, HL=48, beam=7.6,
    shape=dict(stern=0.68, entry=0.50, bow_pow=1.9, bow_exp=0.8),
    decks=dict(quarter=(0.20, 7), waist=5),
    wale=3, accent=5,
    ports=(), guns=(0.33, 0.45, 0.57, 0.69),
    stern_rows=((5, 6),), galleries=False,
    lanterns=((0, 0),),
    hatches=((0.53, 4, 5), (0.76, 3, 3)),
    barrels=((-6, 0.63, 0), (6, 0.81, 0)),
    crates=((4, 0.27, 0, 4, 4, 3),),
    coils=((4, 0.47, -5), (-4, 0.79, 4)),
    capstan=0.36, wheel=0.13,
    masts=(("fore", 0.70, 46, 26, "waist"), ("main", 0.42, 50, 36, "waist")),
    square=dict(fore=((25, 12, 9.5, 10.5, 3.6, "B", dict(emblem=True)), (39, 28, 7, 8.5, 3.0, "A"),
                      (45, 40, 4.5, 6, 1.8, "B"))),
    gaffs=(dict(name="mainsail", mast="main", n=22, boom=10, throat=29, peak=41),),
    headsails=((9, 20, 11, 14, 30, 14), (9, 6, 10, 13, 22, 13)),
    pennant="main",
    drive=dict(fore=0.45, mainsail=0.55),
    delay=dict(fore=0, hull=0.4, mainsail=0.2, pennant=0),
    brace=dict(fore=0.8),
    top_r=6.4,
    sailors=((-0.5, ("wheel", -3), "quarter", "red", "dark"), (-8, (0.46, 4), "waist", "white", "red"),
             (7, (0.60, -4), "waist", "blue", "dark"), (-2, (0.88, 0), "waist", "white", "dark")),
)

CLASSES = dict(frigate=FRIGATE, brig=BRIG, sloop=SLOOP, trader=TRADER, schooner=SCHOONER, fluyt=FLUYT,
               galleon=GALLEON, xebec=XEBEC, dhow=DHOW, junk=JUNK, piragua=PIRAGUA, brigantine=BRIGANTINE)

# What each class is built of. A ship comes in bare timber: tarred below, a
# black wale, oiled upperworks, a scrubbed deck. Her class shows in her lines
# and rig, and in her timber: pitch-dark schooner, pale Mediterranean pine,
# teak over a limed bottom, the junk's dark camphor and tanned sails.
TIMBER = dict(
    frigate={},
    trader={},
    sloop=dict(hull_a="#5e422c", hull_b="#694b32", wale="#33271f", accent="#a07a4b", accent_b="#94703f", cap="#cfa772"),
    schooner=dict(hull_a="#3b2f29", hull_b="#463831", wale="#272020", accent="#5c4837", accent_b="#524030",
                  cap="#8a6b47"),
    brigantine=dict(hull_a="#553826", hull_b="#60402b", wale="#2e221c", accent="#8c6540", accent_b="#805a37",
                    cap="#c69a63"),
    brig=dict(hull_a="#432d20", hull_b="#4d3425", wale="#261c18", accent="#7a5535", accent_b="#6e4b2e", cap="#b98a58"),
    fluyt=dict(hull_a="#5f4427", hull_b="#6b4d2d", wale="#35271c", accent="#9a7a4a", accent_b="#8d6e41", cap="#d2b27a"),
    galleon=dict(hull_a="#3f2a1c", hull_b="#49311f", wale="#241a15", accent="#6f4a2c", accent_b="#634127",
                 cap="#a87c4e"),
    xebec=dict(hull_a="#9a7444", hull_b="#a67f4d", wale="#5a4028", accent="#b9925c", accent_b="#ad8752",
               cap="#d9bd8a", deck_a="#d8b47a", deck_b="#c4a06a"),
    dhow=dict(hull_a="#8a5d34", hull_b="#97693d", wale="#3b2a1e", accent="#a3723f", accent_b="#966838",
              cap="#e2d6b6", tar="#e6dfcd"),
    junk=dict(hull_a="#3a2a20", hull_b="#453225", wale="#5c4630", accent="#6a452c", accent_b="#5e3c26",
              cap="#2b201a", sail="#b9582f", sail_b="#a54c29", sail_c="#8a3d24"),
    piragua=dict(hull_a="#6e4a2c", hull_b="#7a5432", wale="#6e4a2c", accent="#7f5836", accent_b="#73502f",
                 cap="#5a3b22", sail="#d6c597", sail_b="#c5b283", sail_c="#a8946a"),
)

# A blue sheer and honey-colored rail on the three classic hulls.
# Keep their individual planking and leave the merchant's stripes intact.
for cls in ("brig", "frigate", "sloop"):
    TIMBER[cls].update(accent="#175269", accent_b="#103547", cap="#e5ad59", wale="#1e222d",
                       mast="#784327", mast_b="#56301c", deck_a="#c39056", deck_b="#bc8150")

# Paint jobs: cosmetics a captain can earn or buy, laid over her timber. None is
# on a ship as built (see main); build_ship takes any of them as part of her palette.
PAINT_JOBS = dict(
    frigate=dict(wale="#d9a43e", accent="#9c3427", accent_b="#84291f"),
    brig=dict(hull_a="#29272b", hull_b="#322f34", wale="#29272b", accent="#cf9a3e", accent_b="#bb8832",
              cap="#2f2b2d", tar="#1e1c1f"),
    sloop=dict(hull_a="#7a5737", hull_b="#876341", wale="#ece3cc", accent="#3d6b95", accent_b="#335d83",
               cap="#ece3cc"),
    schooner=dict(hull_a="#1d2523", hull_b="#232d2a", wale="#eadcae", accent="#1d2523", accent_b="#232d2a",
                  cap="#2c3b36", tar="#9a5a33"),
    fluyt=dict(hull_a="#70502b", hull_b="#7e5a32", wale="#e1b240", accent="#3e6c3d", accent_b="#355e35",
               cap="#41703f"),
    galleon=dict(hull_a="#4a2c1e", hull_b="#56331f", wale="#e2b13c", accent="#9c2a22", accent_b="#87231d",
                 cap="#e2b13c"),
    xebec=dict(hull_a="#b8862f", hull_b="#c49238", wale="#a5302a", accent="#2f6b4a", accent_b="#285c3f",
               cap="#a5302a", deck_a="#d8b47a", deck_b="#c4a06a"),
    dhow=dict(hull_a="#8a5d34", hull_b="#97693d", wale="#3b2a1e", accent="#2e5f7e", accent_b="#285370",
              cap="#e2d6b6", tar="#e6dfcd"),
    junk=dict(hull_a="#3a2a20", hull_b="#453225", wale="#c8a24a", accent="#a63a2a", accent_b="#8f3123",
              cap="#2b201a", sail="#b9582f", sail_b="#a54c29", sail_c="#8a3d24"),
    piragua=dict(hull_a="#6e4a2c", hull_b="#7a5432", wale="#6e4a2c", accent="#8f3a26", accent_b="#7d3221",
                 cap="#5a3b22", sail="#d6c597", sail_b="#c5b283", sail_c="#a8946a"),
    brigantine=dict(hull_a="#7a2e24", hull_b="#86352a", wale="#ece3cc", accent="#26252b", accent_b="#2e2d33",
                    cap="#ece3cc"),
)


# What a ship can be dressed in over her bare timber: cosmetics, to be earned
# or bought. gilding is gold leaf on her carving; ensign the flag at the gaff's
# peak; emblem the device on her mainsail. A paint job is a palette (PAINT_JOBS).
PLAIN = dict(gilding=False, ensign=False, emblem=False)
FULL_DRESS = dict(gilding=True, ensign=True, emblem=True)


def build_ship(P: dict, K: dict = FRIGATE, R: int = 2, dress: dict = PLAIN) -> tuple[Vol, list[dict]]:
    """A ship of class K at R voxels per art pixel. Same size in art pixels
    whatever R is; a higher R only adds detail. dress says which decorations
    she wears (see PLAIN).

    Every sail is built both set and furled. Sail voxels carry a tag, and the
    game shows or hides them to animate the sails being set or taken in.

    Returns the hull and its rigs. Each rig (a mast's yards and square sails,
    the spanker, the pennant) is its own small stack that the game turns about
    its mast to trim it to the wind."""
    C = {k: hexc(v) for k, v in P.items() if isinstance(v, str)}
    C["brass"] = C["gold"]                     # small fittings: lantern tops, the wheel, the truck
    if not dress["gilding"]:
        C["gold"] = shade(C["cap"], 0.69)       # her carving and mouldings are bare wood
    # Read the sheer at sea: a sun-bleached cap against a tar-dark moulding,
    # with a warm band of oiled wood over the cooler, wet strakes below.
    C["cap"] = tuple(round(lerp(c, light, 0.32)) for c, light in zip(C["cap"], (255, 213, 135)))
    W, L, H = K["W"] * R, K["L"] * R, K["H"] * R
    v = Vol(W, L, H)
    v.res = R
    cx = (W - 1) / 2             # the keel runs between two voxel columns, so the hull is symmetric
    HL = K["HL"] * R             # hull length
    y0 = (L - HL) // 2           # stern
    bow = y0 + HL
    BMAX = K["beam"] * R
    DK = K["decks"]
    xs = np.arange(W)

    def S(y):
        return (y + 0.5 - y0) / HL

    def y_at(s):
        return int(round(y0 + s * HL))

    def deck_h(s):
        if "poop" in DK and s < DK["poop"][0]:
            return DK["poop"][1] * R
        if "quarter" in DK and s < DK["quarter"][0]:
            return DK["quarter"][1] * R
        if "fore" in DK and s > DK["fore"][0]:
            return DK["fore"][1] * R
        return DK["waist"] * R

    # sheer: her rail sweeps up towards the stern and the bow (art px at each end)
    SHEER = K.get("sheer", (1.2, 1.8))

    def sh(s):
        a = max(0.0, (0.45 - s) / 0.45)
        f = max(0.0, (s - 0.45) / 0.55)
        return int(round(R * (SHEER[0] * a * a + SHEER[1] * f * f)))

    def rail(s):
        """The slice her cap rail is at."""
        return deck_h(s) + 2 * R + sh(s)

    # the hull's lines (see HULL): how full the stern is and how far forward it
    # fills out, where the bow starts to narrow and how sharply, and how far her
    # sides tumble home (lean in) towards the rail, more so aft
    SH = dict(HULL, **K.get("shape", {}))

    def half_beam(s, za):
        if s < 0 or s > 1:
            return -1
        stern = SH["stern"] + (1 - SH["stern"]) * smooth(s / SH["stern_len"])
        t = max(0.0, (s - SH["entry"]) / (1 - SH["entry"]))
        bowf = max(SH["bow_min"], max(0.0, 1 - t ** SH["bow_pow"]) ** SH["bow_exp"])
        flare = 0.72 + 0.28 * math.sin(math.pi / 2 * min(1.0, za / 5))       # a round bilge
        hb = BMAX * stern * bowf * flare * (1 - 0.06 * ((s - 0.47) / 0.53) ** 2)
        if s < SH["round"]:                                                  # the transom's corners are rounded
            hb *= 0.6 + 0.4 * math.sqrt(1 - (1 - s / SH["round"]) ** 2)
        if SH["tumble"] and za > SH["tumble_from"]:
            k = (za - SH["tumble_from"]) / max(1.0, deck_h(s) / R + 2 - SH["tumble_from"])
            hb *= 1 - (SH["tumble"] + SH["tumble_aft"] * (1 - smooth(s / 0.5))) * min(1.0, k) ** 1.3
        return hb

    def jit(*k):
        """A steady pseudo-random number in [0, 1) for plank-to-plank variation."""
        h = 2166136261
        for n in k:
            h = ((h ^ (int(n) & 0xFFFFFFFF)) * 16777619) & 0xFFFFFFFF
        return (h >> 8) / float(1 << 24)

    # ---- hull mask per layer
    ARCH = int(K.get("taffrail", 1.5 if K["stern_rows"] else 0) * R)   # the taffrail arches up amidships
    TAFF = 3                                                             # and is this many voxels thick
    HZ = (max(h for k, h in ((k, d if k == "waist" else d[1]) for k, d in DK.items())) * R + 2 * R + 1
          + int(math.ceil(max(SHEER) * R)) + ARCH)
    mask = np.zeros((HZ, L, W), bool)
    z_stern = (deck_h(0.02) / R + 2) * 0.85                             # where her counter meets the transom, art px up
    for z in range(HZ):
        za = (z + 0.5) / R
        aft = SH["counter"] * max(0.0, 1 - za / z_stern)                # the stern rakes aft from the waterline up
        first = True
        for y in range(L):
            s = S(y)
            if s < aft or s > 1:
                continue
            top = rail(s)
            if z > top + (ARCH if first else 0):
                continue
            rake = 0.92 + 0.08 * min(1.0, za / 6)
            hb = half_beam((s - aft) / (1 - aft) / rake, za)
            if hb < 0.6:
                continue
            row = np.abs(xs - cx) <= hb
            if z > top:                                                  # the arch of the taffrail
                row &= (z - top) <= ARCH * (1 - ((xs - cx) / max(1.0, hb)) ** 2)
            mask[z, y] = row
            first = first and (y - y_at(aft)) < TAFF - 1

    def erode(m):
        e = np.zeros_like(m)
        e[1:-1, 1:-1] = m[1:-1, 1:-1] & m[:-2, 1:-1] & m[2:, 1:-1] & m[1:-1, :-2] & m[1:-1, 2:]
        return e

    WALE = (K["wale"] * R, K["wale"] * R + 1)

    WEED = (96, 104, 84)                           # the green-grey that grows along a waterline

    def hull_col(z, y, s):
        dh = deck_h(s)
        top = rail(s)
        if z >= top:
            return shade(C["cap"], 0.94 + 0.1 * jit(y // 9, 5))
        if z == top - 1:
            return C["gold"]                       # a moulding under the cap rail (gilded, if she is)
        if z <= 1:
            return shade(C["tar"], 0.9)
        if z <= 3:
            return C["tar"]
        # her strakes follow the sheer: level at the waterline, sweeping up with the rail above
        zz = z - int(round(sh(s) * min(1.0, (z - 3) / max(1, top - 3))))
        if zz in WALE:
            return shade(C["wale"], 0.95 + 0.1 * jit(y // 11, zz, 3))
        row = zz // 2
        run = y + row * 13
        seg = run // 15                            # planks butt end to end along the hull
        k = 0.97 + 0.07 * jit(seg, row, 7)
        if jit(seg, row, 11) < 0.08:
            k *= 0.87                              # a plank let in after some fight, not yet weathered to match
        if run % 15 == 0:
            k *= 0.86                              # the butt between two planks
        k *= 0.94 + 0.3 * (z - 4) / max(1, top - 4)  # sun-bleached towards the rail, damp and dark below
        if jit(y // 2, 19) < 0.07 and zz < K["wale"] * R:
            k *= 0.88                              # a streak run down from a scupper
        if zz >= K["accent"] * R:
            base = C["accent"] if row % 2 else C["accent_b"]
        else:
            base = C["hull_a"] if row % 2 else C["hull_b"]
        if zz == WALE[1] + 1:
            return shade(C["cap"], 0.92)         # narrow rubbing strake just over the black wale
        col = shade(base, k)
        if z <= 5 and jit(y // 3, z, 23) < (0.75 if z == 4 else 0.3):
            col = tuple(int(lerp(c, w, 0.45)) for c, w in zip(col, WEED))   # weed and salt along the waterline
        return col

    def hull_tag(z, top):
        """Her bottom, tarred below the waterline, or her side's planking up to the moulding under her rail."""
        return (BOTTOM, 0) if z <= 5 else (SIDE, 0) if z < top - 1 else (0, 0)

    inner_wall = shade(C["accent_b"], 0.78)
    # What each voxel of the bare shell is (see SHELL), and which strake each row of her side lies in.
    # fine() draws her planking in closer from these.
    mat = np.zeros((H, L, W), np.uint8)
    strake = np.zeros((H, L), np.int16)
    for z in range(HZ):
        m = mask[z]
        e1 = erode(m)
        e2 = erode(e1)
        for y in range(L):
            if not m[y].any():
                continue
            s = S(y)
            dh = deck_h(s)
            top = rail(s)
            xr = np.nonzero(m[y])[0]
            hw_deck = max(1.0, (xr[-1] - xr[0]) / 2)
            strake[z, y] = z - int(round(sh(s) * min(1.0, (z - 3) / max(1, top - 3)))) if z > 3 else -1
            for x in xr:
                if not e1[y, x]:
                    v.set(x, y, z, hull_col(z, y, s), hull_tag(z, top))
                    mat[z, y, x] = SHELL_CAP if z >= top else SHELL_SIDE if z < top - 1 else 0
                elif not e2[y, x]:
                    if z >= top:
                        v.set(x, y, z, C["cap"])
                        mat[z, y, x] = SHELL_CAP
                    elif z > dh:
                        v.set(x, y, z, inner_wall)
                        mat[z, y, x] = SHELL_INNER
                    else:
                        v.set(x, y, z, hull_col(z, y, s), hull_tag(z, top))
                        mat[z, y, x] = SHELL_SIDE
                elif z == dh:
                    mat[z, y, x] = SHELL_DECK
                    px = int(math.floor(x - cx + 0.5 + 300))
                    plank = px // 3
                    # holystoned pale where feet go, grey and grimy along the waterways
                    off = abs(x - cx) / hw_deck
                    wear = (1.03 - 0.13 * off ** 3) * (0.97 + 0.06 * jit(x // 5, y // 7, 29))
                    if px % 3 == 0:
                        col = shade(C["deck_b"], wear)          # caulked seam between planks
                    else:
                        col = shade(C["deck_a"], (0.95 + 0.08 * jit(plank, (y + plank * 11) // 19, 3)) * wear)
                        if (y + plank * 11) % 19 == 0:
                            col = shade(C["deck_b"], 0.95 * wear)
                    v.set(x, y, z, col)
                elif z < dh:
                    v.set(x, y, z, C["fill"])

    bare = v.a.copy()

    def edge_x(y, z):
        if z >= HZ:
            return None
        xx = np.nonzero(mask[z, y])[0]
        return (int(xx[0]), int(xx[-1])) if len(xx) else None

    def cyl(xc, yc, z0, z1, r, colfn, tag=(0, 0)):
        """An upright cylinder; colfn(dz, edge) gives the colour."""
        ir = int(math.ceil(r)) + 1
        for z in range(z0, z1 + 1):
            for dy in range(-ir, ir + 1):
                for dx in range(-ir, ir + 1):
                    px, py = math.floor(xc) + dx, math.floor(yc) + dy
                    d = math.hypot(px + 0.5 - xc, py + 0.5 - yc)
                    if d <= r:
                        v.set(px, py, z, colfn(z - z0, d > r - 1.0), tag)

    def line(p0, p1, col, thick=2, tag=(0, 0)):
        """A rope or spar: a run of thick x thick squares along a 3D line."""
        n = int(max(abs(p1[i] - p0[i]) for i in range(3)) * 2) + 1
        for i in range(n + 1):
            t = i / n
            px, py, pz = (lerp(p0[k], p1[k], t) for k in range(3))
            bx, by = math.floor(px - (thick - 1) / 2), math.floor(py - (thick - 1) / 2)
            for dy in range(thick):
                for dx in range(thick):
                    v.set(bx + dx, by + dy, pz, col, tag)

    # ---- gun deck: lidded ports below the wale, with gilded frames
    PORTS = K["ports"]
    for s, zr in ((s, zr) for zr in K.get("port_rows", (3,)) for s in PORTS):
        y = y_at(s) - 2
        for yy in range(y, y + 5):
            for z in range(zr * R - 1, zr * R + 3):
                e = edge_x(yy, z)
                if not e:
                    continue
                frame = yy in (y, y + 4) or z in (zr * R - 1, zr * R + 2)
                col = C["tar"] if frame else C["accent"]
                v.set(e[0], yy, z, col)
                v.set(e[1], yy, z, col)

    # ---- guns run out through the bulwarks of her upper deck: one at each place along her that the game fires a gun
    # from (hull.info guns, below), so as many as her broadside has. A ship with a gun deck fires from its ports.
    GUNS = K["ports"] or K["guns"]
    for s in GUNS:
        dw = deck_h(s)
        y = y_at(s) - 2
        for side in (-1, 1):
            # cut the port through the bulwark
            for yy in range(y, y + 4):
                for z in range(dw + 2, dw + 4):
                    e = edge_x(yy, z)
                    if not e:
                        continue
                    for k in range(3):
                        x = e[0] + k if side < 0 else e[1] - k
                        v.clear(x, yy, z)
            e = edge_x(y + 2, dw + 1)
            if not e:
                continue
            wall = e[0] if side < 0 else e[1]
            # carriage with its little wheels
            for k in range(2, 8):
                x = wall - side * k
                for yy in range(y, y + 4):
                    cheek = yy in (y, y + 3)
                    v.set(x, yy, dw + 1, C["spar"] if cheek else C["hull_b"], (CARRIAGE, k if cheek else k + 10))
                    if k in (2, 6) and cheek:
                        v.set(x, yy, dw + 1, C["iron"], (CARRIAGE, k))
                v.set(x, y + 1, dw + 2, C["hull_b"], (CARRIAGE, k + 20))
                v.set(x, y + 2, dw + 2, C["hull_b"], (CARRIAGE, k + 20))
            # the barrel, a little proud of the hull
            for k in range(-3, 8):
                x = wall - side * k
                col = C["iron_b"] if k > -3 else C["iron"]
                for yy in (y + 1, y + 2):
                    for z in (dw + 2, dw + 3):
                        v.set(x, yy, z, shade(col, 1.15) if z == dw + 3 and k > -3 else col, (GUN, k + 4))
            v.set(wall - side * 8, y + 1, dw + 3, C["iron"], (GUN, 12))   # breech knob
            v.set(wall - side * 8, y + 2, dw + 3, C["iron"], (GUN, 12))

    # ---- stern: two rows of gallery windows, carved trim, lanterns, rudder
    def stern_y(z):
        for y in range(L):
            if mask[min(z, HZ - 1), y].any():
                return y
        return None

    def stern_face(z):
        """The transom at slice z: for each column across it, the aftermost voxel (it curves round at the corners)."""
        ys = stern_y(z)
        if ys is None:
            return {}
        lim = ys + int(SH["round"] * HL * 0.6) + 1
        m = mask[min(z, HZ - 1)]
        return {int(x): int(np.argmax(m[:, x])) for x in np.nonzero(m[ys:lim + 1].any(axis=0))[0]}

    dp = deck_h(0.05)
    for z in range(2 * R, rail(0.0) + 1):
        face = stern_face(z)
        if not face:
            continue
        e = (min(face), max(face))
        rows = K["stern_rows"]
        bands = [(lo - 1) * R + 1 for lo, hi in rows] + [rail(0.0) - 1]
        for x in range(e[0] + 1, e[1]):
            ys = face[x]
            if z in bands:
                v.set(x, ys, z, C["gold"])                       # carved bands
            elif any(lo * R <= z <= hi * R + 1 for lo, hi in rows) and e[0] + 2 < x < e[1] - 2:
                pane = int(math.floor(x - cx + 0.5 + 300)) % 4
                v.set(x, ys, z, C["spar"] if pane == 0 else C["glass"])
            elif rows and (z == rows[0][1] * R + 2 or z == rows[0][0] * R - 1):
                v.set(x, ys, z, C["cap"])
    if K["galleries"]:
        lo, hi = K["stern_rows"][-1]
        for z in range(lo * R, hi * R + 2):                      # quarter galleries
            for y0w in (6, 14):
                ys = stern_y(z)
                for yy in range(ys + y0w, ys + y0w + 3):
                    e = edge_x(yy, z)
                    if e:
                        v.set(e[0], yy, z, C["glass"])
                        v.set(e[1], yy, z, C["glass"])
    ys = stern_y(4)
    rz = min(6 * R, dp)
    v.box(int(cx), int(cx) + 1, ys - 3, ys, 0, rz, C["tar"])        # rudder
    v.box(int(cx), int(cx) + 1, ys - 3, ys - 3, 2, rz, shade(C["tar"], 1.3))
    for dx, tall in K["lanterns"]:                               # stern lanterns, on the taffrail
        lx = int(cx) + dx
        col_ = mask[:, :, lx]
        top = int(max(z for z in range(HZ) if col_[z, :y_at(0.1)].any()))
        ys_top = int(np.argmax(col_[top]))
        v.box(lx, lx + 1, ys_top + 1, ys_top + 2, top + 1, top + 5 + tall, C["spar"])
        z0 = top + 6 + tall
        v.box(lx - 1, lx + 2, ys_top, ys_top + 3, z0, z0 + 4, C["glass"])
        v.box(lx - 1, lx + 2, ys_top, ys_top + 3, z0 + 5, z0 + 5, C["brass"])
        v.box(lx, lx + 1, ys_top + 1, ys_top + 2, z0 + 6, z0 + 6, C["brass"])
        for c in ((lx - 1, ys_top), (lx + 2, ys_top), (lx - 1, ys_top + 3), (lx + 2, ys_top + 3)):
            for z in range(z0, z0 + 5):
                v.set(c[0], c[1], z, C["spar"])

    # ---- the fronts of the raised decks: doors, windows, a balustrade
    def break_face(y, z_lo, z_hi, facing, door=True):
        e = edge_x(y, z_lo)
        if not e:
            return
        for z in range(z_lo + 1, z_hi + 1):
            for x in range(e[0] + 2, e[1] - 1):
                dx = x + 0.5 - (cx + 0.5)
                col = C["hull_b"] if (z // 2) % 2 else C["hull_a"]
                if door and abs(dx) <= 2.5 and z <= z_lo + 6:
                    col = C["spar"] if z < z_lo + 6 else C["gold"]
                elif 6 <= abs(dx) <= 9 and z_lo + 3 <= z <= z_lo + 5:
                    col = C["glass"]
                elif z == z_hi:
                    col = C["gold"]
                v.set(x, y, z, col)
        # balustrade along the deck edge above
        for x in range(e[0] + 2, e[1] - 1):
            for yy in (y, y - facing):
                v.set(x, yy, z_hi + 4, C["cap"])
            if (x + 300) % 3 == 0:
                for z in range(z_hi + 1, z_hi + 4):
                    v.set(x, y, z, C["cap"])

    dq = deck_h(0.2)
    df = deck_h(0.9)
    if "quarter" in DK:
        yq = max(y for y in range(L) if S(y) < DK["quarter"][0] and ("poop" not in DK or S(y) >= DK["poop"][0]))
        break_face(yq, dw, dq, facing=1)
    if "poop" in DK:
        yp = max(y for y in range(L) if 0 <= S(y) < DK["poop"][0])
        break_face(yp, dq, dp, facing=1, door=False)
    if "fore" in DK:
        yf = min(y for y in range(L) if DK["fore"][0] < S(y) <= 1)
        break_face(yf, dw, df, facing=-1)
    if "quarter" in DK:
        for side in (-1, 1):                                     # steps up to the quarterdeck
            e = edge_x(yq + 2, dw + 1)
            x0 = e[0] + 3 if side < 0 else e[1] - 6
            for i in range(dq - dw):
                for x in range(x0, x0 + 4):
                    v.set(x, yq + 1 + i // 2, dw + 1 + i, C["deck_b"])

    # ---- deck furniture
    def hatch(s, hx, hy):
        yc = y_at(s)
        for y in range(yc - hy, yc + hy):
            for x in range(int(cx) - hx + 1, int(cx) + hx + 1):
                edge = y in (yc - hy, yc + hy - 1) or x in (int(cx) - hx + 1, int(cx) + hx)
                if edge:
                    v.set(x, y, dw + 1, C["spar"])
                    v.set(x, y, dw + 2, C["cap"])
                else:
                    v.set(x, y, dw + 1, C["mast_b"] if (x + y) % 2 else C["spar"])

    for hs, hx, hy in K["hatches"]:
        hatch(hs, hx, hy)

    def barrel(xc, yc, z0):
        def col(dz, edge):
            if dz == 6:
                return C["cap"] if not edge else C["hull_b"]
            if dz in (1, 5):
                return C["iron"]
            return C["hull_b"] if edge else C["hull_a"]
        cyl(xc, yc, z0, z0 + 6, 2.3, col)

    def crate(x0, y0c, z0, sx=5, sy=5, sz=4):
        for z in range(z0, z0 + sz):
            for y in range(y0c, y0c + sy):
                for x in range(x0, x0 + sx):
                    rim = (x in (x0, x0 + sx - 1)) + (y in (y0c, y0c + sy - 1)) + (z in (z0, z0 + sz - 1))
                    col = shade(C["deck_b"], 0.78) if rim >= 2 else shade(C["deck_a"], 0.92)
                    if z == z0 + sz - 1 and rim < 2 and (x - x0) % 2 == 0:
                        col = shade(C["deck_b"], 0.9)
                    v.set(x, y, z, col)

    def coil(xc, yc, z0, r=2.6):
        for dy in range(-4, 5):
            for dx in range(-4, 5):
                d = math.hypot(dx, dy)
                if r - 1.2 <= d <= r + 0.4:
                    v.set(math.floor(xc) + dx, math.floor(yc) + dy, z0, C["rope"])
                    if d > r - 0.4:
                        v.set(math.floor(xc) + dx, math.floor(yc) + dy, z0 + 1, shade(C["rope"], 0.85))

    def boat(yc, z0, n=11):
        """The ship's boat, stowed on skids over the hatch: n voxels each way from her middle."""
        for dy in (-n + 4, n - 5):                                   # the skids she sits on
            for x in range(int(cx) - 6, int(cx) + 8):
                v.set(x, yc + dy, z0 - 1, C["spar"])
        for dy in range(-n, n + 1):
            t = dy / n
            hw = 4.2 * (1 - abs(t) ** 2.4) ** 0.6 if t > 0 else 4.2 * (0.55 + 0.45 * (1 - abs(t) ** 2.2))
            for x in range(int(math.floor(cx + 0.5 - hw)), int(math.ceil(cx + 0.5 + hw))):
                d = abs(x + 0.5 - (cx + 0.5)) / hw
                edge = d > 1 - 1.3 / hw or abs(dy) == n
                v.set(x, yc + dy, z0, shade(C["hull_b"], 0.8))
                if edge:
                    v.set(x, yc + dy, z0 + 1, shade(C["cap"], 0.92))
                    v.set(x, yc + dy, z0 + 2, shade(C["cap"], 1.05))
                elif dy % 5 == 0:
                    v.set(x, yc + dy, z0 + 1, C["deck_b"])           # a thwart
                else:
                    v.set(x, yc + dy, z0, shade(C["deck_b"], 0.7 if (x + dy) % 3 else 0.78))

    if K.get("boat") is not None:
        bs_, bn = K["boat"] if isinstance(K["boat"], tuple) else (K["boat"], 11)
        boat(y_at(bs_), dw + 4, bn)

    for bx, bs, by in K["barrels"]:
        barrel(cx + bx, y_at(bs) + by, dw + 1)
    for bx, bs, by, sx, sy, sz in K["crates"]:
        crate(int(cx) + bx, y_at(bs) + by, dw + 1, sx, sy, sz)
    for bx, bs, by in K["coils"]:
        coil(cx + bx, y_at(bs) + by, dw + 1)

    # capstan
    if K["capstan"] is not None:
        cpy = y_at(K["capstan"])
        cyl(cx, cpy + 0.5, dw + 1, dw + 5, 2.6,
            lambda dz, edge: C["cap"] if dz == 4 else (C["iron"] if dz == 2 else C["hull_b"]))
        for a in range(4):
            ang = a * math.pi / 2 + 0.4
            line((cx + math.cos(ang) * 2, cpy + 0.5 + math.sin(ang) * 2, dw + 4),
                 (cx + math.cos(ang) * 6.5, cpy + 0.5 + math.sin(ang) * 6.5, dw + 4), C["spar"])

    # ship's wheel aft, with the binnacle in front (none on a ship steered by tiller)
    wy = y_at(K["wheel"] if K["wheel"] is not None else 0.1)
    if K["wheel"] is not None:
        dq = deck_h(K["wheel"])                                  # the deck the helm stands on
        for z in range(dq + 1, dq + 6):
            for x in (int(cx) - 2, int(cx) + 2):
                v.set(x, wy, z, C["spar"])
                v.set(x, wy + 1, z, C["spar"])
        wz = dq + 8
        for i in range(48):
            a = i / 48 * math.tau
            for rr in (4.6, 4.1):
                v.set(math.floor(cx + 0.5 + math.cos(a) * rr), wy, math.floor(wz + math.sin(a) * rr), C["brass"] if rr > 4.4 else C["spar"])
        for k in range(8):
            a = k / 8 * math.tau
            for rr in (1, 2, 3, 4, 5.5):
                col = C["spar"] if rr < 5 else C["brass"]
                v.set(math.floor(cx + 0.5 + math.cos(a) * rr), wy, math.floor(wz + math.sin(a) * rr), col)
        v.box(int(cx), int(cx) + 1, wy, wy, wz - 1, wz, C["brass"])
        v.box(int(cx) - 1, int(cx) + 2, wy + 4, wy + 6, dq + 1, dq + 5, C["hull_b"])
        v.box(int(cx) - 1, int(cx) + 2, wy + 4, wy + 6, dq + 6, dq + 6, C["brass"])

    # ---- bowsprit, jib boom, figurehead, catheads and anchors
    SP = K.get("sprit", 1.0)                                     # how far the bowsprit reaches (0: none)
    if SP:
        line((cx, bow - 14, df + 3), (cx, bow + 14 * SP, df + 12), C["mast"], thick=3)
        line((cx, bow + 12 * SP, df + 11), (cx, bow + 26 * SP, df + 17), C["mast"], thick=2)

    def stem(z):
        """The first clear voxel ahead of her stem at this height. The stem rakes, so low down it is well aft
        of `bow`: a beak or a knee begun at `bow` there hangs in the air ahead of her."""
        y = bow
        while y > bow - 12 * R and not v.has(int(cx), y - 1, z):
            y -= 1
        return y if y > bow - 12 * R else bow

    BEAK = K.get("beak", 0) * R                                  # a beak: a long low platform out over the stem
    for k in range(stem(4 * R) - bow if BEAK else 0, BEAK):      # (and back to the stem it is built out from)
        kk = max(k, 0)
        hw = max(1.0, 3.2 * R * (1 - kk / BEAK) ** 0.7)
        zb = 4 * R + int(kk * 0.25)
        for x in range(int(cx - hw + 1), int(cx + hw + 1)):
            edge = abs(x + 0.5 - (cx + 0.5)) > hw - 1.5
            for z, c in ((zb, C["cap"] if edge else C["deck_b"]), (zb - 1, C["accent"] if edge else C["fill"]),
                         (zb + 1, C["gold"] if edge else None)):
                if c and (k >= 0 or not v.has(x, bow + k, z)):
                    v.set(x, bow + k, z, c)
    head = min(7 * R, df - R) if K.get("head", True) else 0
    reach = 2
    for z in range(3 * R, head):                                  # the knee of the head, out from the stem
        reach = 2 + (z - 3 * R) // 3
        for y in range(bow if BEAK else stem(z), bow + reach):
            for x in (int(cx), int(cx) + 1):
                if not v.has(x, y, z):
                    v.set(x, y, z, C["gold"])
    if head:
        hy = bow + reach - 1 if head > 3 * R or BEAK else stem(head)   # the carved head, on the end of the knee
        v.box(int(cx), int(cx) + 1, hy, hy + 2, head, head + 2, C["gold"])
        v.set(int(cx), hy + 2, head + 1, C["iron"])
        v.set(int(cx) + 1, hy + 2, head + 1, C["iron"])
    ya = y_at(0.86)
    catheads = {}
    for side in (-1, 1):
        e = edge_x(ya, df)
        if not e:
            continue
        x = (e[0] - 1) if side < 0 else (e[1] + 1)
        cz = rail(S(ya)) - 2
        for k in range(3):                                        # cathead beam
            v.set(x + side * k, ya, cz, C["spar"])
            v.set(x + side * k, ya + 1, cz, C["spar"])
        # the bower is catted and fished: hauled up till its stock lies close under the beam, and lashed along
        # the bow. Hung lower or further out, the stock shows as two lumps of wood adrift beside a small ship.
        ax = x
        tg = (ANCHOR_S if side < 0 else ANCHOR_P, 0)             # slice -x is starboard
        for z in range(3, cz):                                    # shank
            v.set(ax, ya, z, C["iron"], tg)
            v.set(ax, ya + 1, z, C["iron"], tg)
        for k in range(-4, 5):                                    # the stock, following the curve of the bow
            ek = edge_x(ya + k, df)
            xk = ax if not ek else (ek[0] - 1) if side < 0 else (ek[1] + 1)
            v.set(xk, ya + k, cz - 1, C["spar"], tg)
        for k in range(1, 4):                                     # the flukes
            for yk in (ya - k, ya + 1 + k):
                if not v.has(ax, yk, 3 + k):                      # (never a bite out of the planking)
                    v.set(ax, yk, 3 + k, C["iron_b"], tg)
        # where its cable leaves the ship: art px forward of centre, across (+x), and up
        catheads["starboard" if side < 0 else "port"] = [
            round((ya + 1 - L / 2) / R, 2), round((ax + 0.5 - W / 2) / R, 2), round((cz - 1) / R, 2)]

    # ---- masts
    masts = {name: (y_at(ms), top * R, DK[deck][1] * R + 1 if deck != "waist" else dw + 1, top_at * R)
             for name, ms, top, top_at, deck in K["masts"]}
    TOP_R = K.get("top_r", 7.6)
    RAKE = K.get("rake", 0.0)                  # one rake for every mast, or a rake for each by name
    CUR = ["main"]                             # the mast being built, for rk()

    def rk(z, m=None):
        """How far aft a raked mast (and all it carries) stands at height z; forward if the rake is negative."""
        r = RAKE.get(m or CUR[0], 0.0) if isinstance(RAKE, dict) else RAKE
        return r * (z - dw)

    def mast(my, top, base, top_at, idx):
        tg = (MAST, idx)
        for z in range(base, top + 1):
            cyy = my + 0.5 - rk(z)
            if z < top_at:
                r = 2.15 - 0.3 * (z - base) / max(1, top_at - base)
            elif z < top_at + (top - top_at) * 0.62:
                r = 1.6
            else:
                r = 1.05
            band = (z - base) % 14 == 0 and z < top_at
            col = C["mast_b"] if band else C["mast"]
            cyl(cx, cyy, z, z, r + (0.45 if band else 0), lambda dz, edge, col=col: col, tg)
        if not K.get("tops", True):
            return
        # the top: a platform with a rim
        for dy in range(-7, 7):
            for dx in range(-8, 8):
                px, py = int(cx) + dx + 1, int(round(my - rk(top_at))) + dy
                d = math.hypot(dx + 0.5, (dy + 0.5) * 1.15)
                if d <= TOP_R:
                    v.set(px, py, top_at, C["spar"], tg)
                    if d >= TOP_R - 1.2:
                        v.set(px, py, top_at + 1, C["cap"], tg)
        # crosstrees at the topmast head
        ct = int(top_at + (top - top_at) * 0.62)
        for k in range(-7, 9):
            v.set(int(cx - 0.5) + k, my - rk(ct), ct, C["spar"], tg)
            v.set(int(cx - 0.5) + k, my + 1 - rk(ct), ct, C["spar"], tg)

    def put(my, xr, yr, z, col, tag=(0, 0)):
        """Set a voxel given coordinates relative to the mast (yards square across the ship)."""
        v.set(cx + 0.5 + xr, my + 0.5 + yr - rk(z), z, col, tag)

    def halves(lo, hi):
        return [lo + i * 0.5 for i in range(int(round((hi - lo) * 2)) + 1)]

    def jolly_roger(u, w):
        """Skull and crossbones, centred on (0, 0) with w downwards: 'ink', 'hole' or None."""
        sk = (u / 7.2) ** 2 + ((w + 2.0) / 6.6) ** 2 <= 1.0 or (abs(u) <= 4.4 and 2.0 <= w <= 8.0)
        if sk:
            if math.hypot(abs(u) - 3.0, w + 0.6) <= 2.2:
                return "hole"                                  # eyes
            if 1.5 <= w <= 3.6 and abs(u) <= (w - 1.2) * 0.55:
                return "hole"                                  # nose
            if 5.6 <= w <= 6.6 and int(math.floor(u + 0.5)) % 2 == 0 and abs(u) <= 3.5:
                return "hole"                                  # teeth
            return "ink"
        for sx in (-1, 1):                                     # the bones, crossed behind
            ax, ay, bx, by = -11.0 * sx, -9.0, 11.0 * sx, 13.0
            dx, dy = bx - ax, by - ay
            t = max(0.0, min(1.0, ((u - ax) * dx + (w - ay) * dy) / (dx * dx + dy * dy)))
            if math.hypot(u - (ax + t * dx), w - (ay + t * dy)) <= 1.25:
                return "ink"
            nx, ny = -dy / math.hypot(dx, dy), dx / math.hypot(dx, dy)
            for ex, ey in ((ax, ay), (bx, by)):
                for k in (-1.3, 1.3):
                    if math.hypot(u - (ex + nx * k), w - (ey + ny * k)) <= 1.55:
                        return "ink"
        return None

    def yard(my, z, hw):
        for xr in halves(-hw - 2, hw + 2):
            thick = abs(xr) < hw * 0.7
            for yr in (4, 4.5, 5) if thick else (4, 4.5):
                put(my, xr, yr, z, C["spar"])
                if thick:
                    put(my, xr, yr, z + 1, C["spar"])

    def canvas(col, u, h):
        """Broad steps around the belly of the cloth, cast into shade at the yard.
        u runs from -1 to 1 across a sail, h from foot to head. The normal
        strip still supplies the moving sunlight as the rig turns."""
        fold = abs(u) ** 2 + 1.2 * (h - 0.43) ** 2
        if h > 0.9 or fold > 0.92:
            return tuple(round(c * f) for c, f in zip(col, (0.76, 0.79, 0.85)))
        if fold > 0.57 or h < 0.09:
            return shade(col, 0.91)
        return shade(col, 1.06 if fold < 0.23 else 1.0)

    def square_sail(my, z_top, z_bot, hw_top, hw_bot, bulge, group, emblem=False, patch=None):
        yard(my, z_top, hw_top)
        for xr in halves(-hw_top + 1, hw_top - 1):                 # furled on the yard
            tie = int(math.floor(xr + 0.25 + 300)) % 6 in (0, 1)
            for yr in (3.5, 4, 4.5, 5, 5.5):
                put(my, xr, yr, z_top - 1, C["rope"] if tie else C["sail_c"], (group + 2, 0))
            for yr in (4, 4.5, 5):
                put(my, xr, yr, z_top - 2, C["rope"] if tie else C["sail"], (group + 2, 1))
                put(my, xr, yr, z_top - 3, C["rope"] if tie else C["sail_b"], (group + 2, 2))
        rows = z_top - z_bot
        prev = {}
        for z in range(z_bot, z_top):
            t = (z - z_bot) / rows                                 # 0 foot .. 1 head
            hw = lerp(hw_bot, hw_top, t)
            for xr in halves(-math.floor(hw), math.floor(hw)):
                xi = int(math.floor(xr + 0.25 + 300)) - 300
                u = xr / max(1.0, hw)
                # The clews hang down on either side of a shallow, arched foot.
                foot = z_bot + round(min(4, rows * 0.20) * (1 - u * u))
                if z < foot:
                    continue
                b = bulge * math.sin(math.pi / 2 * min(1.0, (1 - t) * 1.7)) * (1 - 0.6 * u * u)
                if t < 0.12:
                    b *= 0.85
                col = C["sail"]
                if P["stripes"]:
                    if ((xi + 300) // 5) % 2 == 0:
                        col = C["sail_b"]
                else:
                    if xi % 4 == 0:
                        col = C["sail_b"]                          # seams between cloths
                    if z == z_top - 5 and xi % 2 == 0:
                        col = C["sail_c"]                          # a row of reef points
                    if patch and patch[0] <= xi < patch[0] + 5 and patch[1] <= z_top - z < patch[1] + 5:
                        col = shade(C["sail_c"], 1.02)             # a patch, sewn in after some fight
                if not P["stripes"]:
                    # each cloth has weathered a little differently, and the foot is grey with salt
                    col = shade(col, 0.965 + 0.05 * jit((xi + 300) // 4, z_top, 31) - 0.03 * (1 - t) ** 2)
                col = canvas(col, u, t)
                if not P["stripes"]:
                    if abs(u) > 0.87 and t > 0.14:
                        col = hexc("#a73726")
                    elif abs(u) > 0.77 and t > 0.14:
                        col = hexc("#d89b4c")
                    if z == foot + 1 and rows > 10:
                        col = hexc("#943729")
                if z == foot or abs(u) > 0.95:
                    col = shade(C["sail_c"], 0.97)                 # bolt rope
                if emblem:
                    kind = jolly_roger(xi, (z_top + z_bot) / 2 + 1 - z)
                    if kind == "ink":
                        col = C["emblem"]
                yy = 6 + int(round(b))
                lo = min(yy, prev.get(xr, yy))                     # bridge steps so the cloth has no holes
                hi = max(yy, prev.get(xr, yy)) + 1.5             # a voxel thicker than it needs, so it holds together as it ripples
                frac = (z_top - 1 - z) / max(1, rows - 1)        # 0 at the yard .. 1 at the foot
                for yr in halves(lo, hi):
                    put(my, xr, yr, z, col, (group, round(frac * 255)))
                prev[xr] = yy

        # what two fittings add to every square sail, each into a volume of its own in the rig's frame (into_fit)
        def studding():
            # a studding sail out beyond each leech, on a boom run out past the yardarm; it sets and furls with her sail
            sw = max(3.0, 0.42 * hw_top)
            bot = z_top - max(3, int(rows * 0.8))
            for side in (-1, 1):
                for xr in halves(hw_top + 1, hw_top + 2 + sw):
                    for yr in (4, 4.5):
                        put(my, side * xr, yr, z_top, C["spar"])
                prev = {}
                for z in range(bot, z_top):
                    t = (z - z_bot) / rows
                    edge = math.floor(lerp(hw_bot, hw_top, t))
                    w_ = sw * (0.75 + 0.25 * (z - bot) / max(1, z_top - bot))
                    b = bulge * 0.8 * math.sin(math.pi / 2 * min(1.0, (1 - t) * 1.7))
                    yy = 6 + int(round(b))
                    frac = (z_top - 1 - z) / max(1, rows - 1)
                    for xr in halves(edge + 1, edge + 1 + w_):
                        col = C["sail_b"] if int(xr) % 4 == 0 else C["sail"]
                        if z == bot or xr > edge + w_ - 0.6:
                            col = shade(C["sail_c"], 0.97)
                        lo, hi = min(yy, prev.get(xr, yy)), max(yy, prev.get(xr, yy)) + 1.5
                        for yr in halves(lo, hi):
                            put(my, side * xr, yr, z, col, (group, round(frac * 255)))
                        prev[xr] = yy

        def slings():
            # the yard hung from the mast by two iron chains, an iron truss at its middle and iron bands at the yardarms
            for xr in (-2, -1.5, 1.5, 2):
                for k in range(8):
                    put(my, xr, 4.5 - k * 0.4, z_top + 2 + k, FIT_IRON if k % 2 else FIT_IRON_B)
            for side in (-1, 1):
                for xr in (hw_top - 1, hw_top - 0.5, hw_top + 0.5, hw_top + 1):
                    ring = abs(xr) % 1 == 0
                    for yr in (3, 3.5, 5.5, 6):
                        put(my, side * xr, yr, z_top, FIT_IRON)
                        put(my, side * xr, yr, z_top + 1, FIT_IRON_B if ring else FIT_IRON)
                    for yr in (4, 4.5, 5):
                        put(my, side * xr, yr, z_top - 1, FIT_IRON)
                        put(my, side * xr, yr, z_top + 2, FIT_IRON_B)
            for xr in halves(-1.5, 1.5):
                for yr in (3, 3.5, 5.5, 6):
                    for dz in (0, 1):
                        put(my, xr, yr, z_top + dz, FIT_IRON_B)

        into_fit("studding", studding)
        into_fit("slings", slings)


    # ---- standing rigging: shrouds from the chainplates up to each top
    shroud = (88, 70, 54)
    for name, (yy, top, base, top_at) in masts.items():
        idx = MAST_IDS[name]
        CUR[0] = name
        for side in (-1, 1) if K.get("shrouds", True) else ():
            feet = []
            for k, dy in enumerate((-8, -2)):
                fyy = yy + dy
                e = edge_x(fyy, rail(S(fyy)))
                if not e:
                    continue
                fx = (e[0] - 0.5) if side < 0 else (e[1] + 1.5)
                p0 = (fx, fyy, rail(S(fyy)))
                p1 = (cx + 0.5 + side * 6.5, yy - 1 + k - rk(top_at), top_at - 1)
                line(p0, p1, shroud, tag=(MAST, idx))
                feet.append((p0, p1))
            if len(feet) == 2:
                # ratlines: rope rungs between the shrouds, for the hands to go aloft by
                (a0, a1), (b0, b1) = feet
                n = max(1, (a1[2] - a0[2]) // 4)
                for i in range(1, n):
                    t = i / n
                    line(tuple(lerp(a0[j], a1[j], t) for j in range(3)), tuple(lerp(b0[j], b1[j], t) for j in range(3)),
                         shade(shroud, 0.85), thick=1, tag=(MAST, idx))
                # the channel: a ledge outside the hull that spreads the shrouds, with their deadeyes on it
                for cy in range(yy - 10, yy + 1):
                    zc = rail(S(cy)) - R
                    e = edge_x(cy, zc)
                    if e:
                        x = e[0] - 1 if side < 0 else e[1] + 1
                        v.set(x, cy, zc, shade(C["tar"], 1.15))
                        if (cy - yy) % 3 == 0:
                            v.set(x, cy, zc + 1, C["iron"])
            # a backstay from the topmast head down to the rail abaft the shrouds
            ct = int(top_at + (top - top_at) * 0.62)
            byy = yy - 15
            e = edge_x(byy, rail(S(byy))) if K.get("tops", True) and top - top_at > 8 * R else None
            if e:
                bx = (e[0] - 0.5) if side < 0 else (e[1] + 1.5)
                line((bx, byy, rail(S(byy))), (cx + 0.5 + side * 2, yy - 1 - rk(ct), ct), shade(shroud, 0.9), thick=1,
                     tag=(MAST, idx))

    for name, (yy, top, base, top_at) in masts.items():
        CUR[0] = name
        mast(yy, top, base, top_at, MAST_IDS[name])
    # the slice each mast steps on at the deck, so the game can leave a stump when one is shot away
    v.mast_base = {name: base for name, (yy, top, base, top_at) in masts.items()}

    # group A (topsails, jibs) is set first for battle sail; group B (courses,
    # topgallant, spanker) joins them for full sail
    A, B = SAIL_A, SAIL_B
    GROUP = dict(A=A, B=B)
    hull = v
    rigs = []
    rig_fits = {}           # what fittings add to the rig being built: {fitting: Vol in the rig's frame}

    def into_fit(fit, draw):
        """Run draw (which sets voxels with put, line and the rest) into a fitting's own volume for the rig being
        built, so it can be drawn with that rig, turning with its yards, only when the fitting is fitted."""
        nonlocal v
        keep = v
        if fit not in rig_fits:
            rig_fits[fit] = Vol(W, L, H)
            rig_fits[fit].res = R
        v = rig_fits[fit]
        try:
            draw()
        finally:
            v = keep

    def begin_rig():
        nonlocal v
        v = Vol(W, L, H)
        v.res = R

    def end_rig(name, mast_y, kind, sails=(), reach=0, mast_name=None, gaff=None):
        nonlocal v
        rigs.append(dict(name=name, vol=v, mast_y=mast_y, kind=kind, sails=list(sails), reach=reach,
                         mast=mast_name, drive=K["drive"].get(name, 0), delay=K["delay"].get(name, 0.5),
                         braceRate=K["brace"].get(name), gaff=gaff, fits=dict(rig_fits)))
        rig_fits.clear()
        v = hull

    def sails_of(specs, my_):
        for (zt, zb, ht, hb, bl, grp, *rest) in specs:
            kw = dict(rest[0]) if rest else {}
            if kw.get("emblem"):
                kw["emblem"] = P["skull"] and dress["emblem"]
            square_sail(my_, zt * R, zb * R, ht * R, hb * R, bl * R, GROUP[grp], **kw)
        return [(zt * R, zb * R) for (zt, zb, *_) in specs]

    for name, specs in K["square"].items():
        CUR[0] = name
        begin_rig()
        end_rig(name, masts[name][0], "square", sails_of(specs, masts[name][0]), mast_name=name)

    # fore-and-aft sails: swung out to leeward in the game. The boom rides above
    # anything on the deck it sweeps (lanterns, the wheel, heads); the gaff starts
    # under the top and peaks up aft. The gaff is shorter than the boom, so the
    # leech runs up and forward from the boom's end to the peak, with a little
    # roach (an outward curve). The sail is built flat: the game bellies it out
    # to leeward and twists its head off (see the shader), so it can do so on
    # either tack.
    for gi, g in enumerate(K["gaffs"]):
        begin_rig()
        CUR[0] = g["mast"]
        zy = masts[g["mast"]][0]
        n = g["n"] * R
        gn = max(4, int(round(n * g.get("gaff", 0.68))))                 # the gaff's length
        BOOM, THROAT, PEAK = g["boom"] * R, g["throat"] * R, g["peak"] * R
        lateen = g.get("lateen", False)       # a lateen: a long slanting yard and no boom
        if lateen:
            gn = n
        roach = 0.07 * n
        grp = GROUP[g["group"]] if "group" in g else (A if g["name"] == "mainsail" else B)

        def head(i):                                                      # the gaff, over column i
            return THROAT + (PEAK - THROAT) * min(i, gn - 1) / (gn - 1)

        def leech(z):                                                     # how far aft the cloth reaches at height z
            h = (z - BOOM) / (PEAK - BOOM)
            return (n - 1) + (gn - 1 - (n - 1)) * h + roach * math.sin(math.pi * h)

        lead, clew = 0, n - 1
        if lateen:
            # A lateen hangs from a long straight yard slung near the masthead: its heel low and well forward, its
            # peak high aft. The sail is a triangle under the whole of it: the luff along the yard, from the tack
            # (where the yard comes down to the foot, forward of the mast) up past the mast to the peak; a level
            # foot from the tack aft to the clew; and the leech from the clew up and aft to the peak.
            slope = (PEAK - THROAT) / (n - 1)
            lead = int((THROAT - BOOM - 1) / slope)                       # columns forward of the first to the tack
            clew = (n - 1) * g.get("clew", 0.78)
            # a long yard is two spars fished together, and bends under its sail: it bows up a little in the
            # middle, so its peak droops a touch and its heel comes down
            sag = 0.035 * (n - 1 + lead)

            def head(i, slope=slope, lead=lead, sag=sag):                  # the yard, over column i (forward is negative)
                return THROAT + slope * i + sag * math.sin(math.pi * (i + lead) / (n - 1 + lead))

            def leech(z):
                h = (z - BOOM) / (PEAK - BOOM)
                return clew + (n - 1 - clew) * h + roach * math.sin(math.pi * h)

        for i in range(-lead, n):
            y = zy - 3 - i
            x = cx + 0.5
            if not lateen:
                line((x, y - rk(BOOM), BOOM), (x, y - rk(BOOM), BOOM), C["spar"])
            top = int(round(head(i))) if i < gn else PEAK
            frac = round(i / (n - 1) * 255)                                # brailed in to the mast, so it sets outwards
            for z in range(BOOM + 1, top + 1):
                if lateen:                                                 # loosed from its yard, it drops to its foot
                    frac = round((top - z) / max(1, top - BOOM - 1) * 255)
                lz = leech(z)
                if i > lz + 0.5:
                    continue
                seam = (z - BOOM) % 6 == 0
                col = C["sail_b"] if seam else C["sail"]
                if not P["stripes"]:
                    col = shade(col, 0.965 + 0.05 * jit((z - BOOM) // 6, gi, 37))   # each cloth weathers its own way
                u = (i + lead) / max(1, lz + lead)
                col = canvas(col, 2 * u - 1, (z - BOOM) / max(1, top - BOOM))
                if g.get("battens") and (z - BOOM) % g["battens"] == 0:
                    col = C["spar"]                                        # a bamboo batten across the sail
                if i + 1 > lz + 0.5 or z == top or z == BOOM + 1:
                    col = shade(C["sail_c"], 0.97)                         # roped edges
                if P["stripes"] and ((z - BOOM) // 5) % 2 == 0:
                    col = C["sail_b"]
                line((x, y - rk(z), z), (x, y - rk(z), z), col, tag=(grp, frac))
            # furled, it lies along the boom (a lateen's along its yard) beside where the set sail hangs
            fz = top - 1 if lateen else BOOM + 1
            line((x - 2, y - rk(fz), fz), (x - 2, y - rk(fz), fz), C["sail_c"], tag=(grp + 2, 0))
            line((x - 2, y - rk(fz), fz + 1), (x - 2, y - rk(fz), fz + 1), C["sail"], tag=(grp + 2, 1))
            if i < gn:
                line((x, y - rk(top + 1), top + 1), (x, y - rk(top + 1), top + 1), C["spar"])   # the gaff along the head
        if lateen:
            # the yard's heel runs on a little past the tack, down toward the deck it is made fast to
            for j in range(1, 3 * R + 1):
                i = -lead - j
                z = int(round(head(i))) + 1
                line((cx + 0.5, zy - 3 - i - rk(z), z), (cx + 0.5, zy - 3 - i - rk(z), z), C["spar"])

        gx, gy = cx + 0.5, zy - 3 - (gn - 1) - rk(PEAK)
        flag_z = None
        def gaff_slings(zy=zy, THROAT=THROAT, PEAK=PEAK, gn=gn, lateen=lateen, mtop=masts[g["mast"]][3 if K.get("tops", True) else 1]):
            # a chain from the mast down to the jaws of the gaff (a lateen's yard, from its masthead or top), iron
            # bands at the jaws and the peak
            for k in range(min(9, mtop - THROAT - 1) if lateen else 9):
                z = (mtop if lateen else THROAT + 10) - k
                for dx in (-1, 1):
                    line((cx + 0.5 + dx, zy - 1 - k * 0.25 - rk(z), z), (cx + 0.5 + dx, zy - 1 - k * 0.25 - rk(z), z),
                         FIT_IRON if k % 2 else FIT_IRON_B, thick=1)
            for i, zc in ((0, THROAT + 1), (gn - 1, PEAK + 1)):
                y = zy - 3 - i
                for yy in (y, y - 1):
                    for dx, dz in ((-1, 0), (1, 0), (0, -1), (0, 1), (-1, 1), (1, 1), (-1, -1), (1, -1)):
                        line((cx + 0.5 + dx, yy - rk(zc + dz), zc + dz), (cx + 0.5 + dx, yy - rk(zc + dz), zc + dz), FIT_IRON, thick=1)

        into_fit("slings", gaff_slings)
        if gi == len(K["gaffs"]) - 1 and dress["ensign"]:
            # the ensign flies from a short staff at the gaff's peak, above the
            # sail, so it clears the leech and everything on the deck
            gz = PEAK + 3
            for z in range(PEAK + 2, gz + 13):
                line((gx, gy, z), (gx, gy, z), C["spar"])
            for i in range(16):
                y = gy - 1 - i
                for z in range(gz, gz + 12):
                    r_ = gz + 11 - z
                    if P["skull"]:
                        col = C["emblem"]
                        cc = i - 5
                        if 0 <= cc < 7 and 2 <= r_ < 9 and SKULL[r_ - 2][cc] == "#":
                            col = (236, 232, 222)
                    else:
                        col = C["flag"] if (r_ // 3) % 2 == 0 else C["flag_b"]
                    line((gx, y, z), (gx, y, z), col)
        # for the shader: boom, throat and peak heights, the gaff's and the boom's
        # reach aft of the mast, and which sail group it is
        # (a lateen's boom is its foot, out to the clew, and lead how far forward of the mast its tack is)
        gaff = dict(boom=BOOM, throat=THROAT, peak=PEAK, gaffLen=gn + 3, boomLen=int(round(clew)) + 3 if lateen else n + 3, group=0 if grp == A else 1)
        if lateen:
            gaff["lead"] = lead - 3
            gaff["bow"] = round(sag, 2)
        end_rig(g["name"], zy, "foreaft", [(PEAK + 1, BOOM)], reach=gn + 4, mast_name=g["mast"], gaff=gaff)

    # headsails from the jib boom back towards the foremost mast. Their after edges
    # stop short of it: square sails hang ahead of their mast and belly out further,
    # and would otherwise cut through them.
    fn = max(masts, key=lambda m: masts[m][0])                          # the foremost mast
    fm = masts[fn]
    fy = fm[0]
    jibs = []
    for (clear, past, zl0, zl1, zh0, zh1) in K["headsails"]:
        ya_, yb_ = fy + clear * R, bow + past
        zl0, zl1, zh0, zh1 = zl0 * R, zl1 * R, zh0 * R, zh1 * R
        # for the shader, which bellies them out like the rest of her canvas though they stay on the hull: the
        # clew's and the tack's y, and the clew's, the head's and the tack's heights (a triangle: zh1 is zl1)
        jibs.append([ya_, yb_, zl0, zh0, zl1])
        for y in range(ya_, yb_ + 1):
            t = (y - ya_) / (yb_ - ya_)
            frac = round((1 - t) * 255)                                  # hoisted from the tack, up the stay
            z_lo = int(round(lerp(zl0, zl1, t)))
            z_hi = int(round(lerp(zh0, zh1, t)))
            for z in range(z_lo, z_hi + 1):
                edge = z >= z_hi - 0 or z == z_lo
                col = shade(C["sail_c"], 0.97) if edge else (C["sail_b"] if (y + z) % 8 == 0 else C["sail"])
                if P["stripes"] and ((z + y) // 5) % 2 == 0 and not edge:
                    col = C["sail_b"]
                if not edge:
                    col = canvas(col, 2 * t - 1, (z - z_lo) / (z_hi - z_lo))
                v.set(int(cx), y, z, col, (A, frac))
                v.set(int(cx) + 1, y, z, col, (A, frac))
        line((cx + 0.5, ya_, zh0), (cx + 0.5, yb_, zh1), C["rope"])      # the stay it is hanked to
        # ...and the stay runs on up to the mast it holds, though the sail stops short: otherwise, with her
        # sails furled, it hangs in the air ahead of the mast. It goes by the board with that mast.
        rise = (zh0 - zh1) / (yb_ - ya_)
        for i in range(1, 400):
            y, z = ya_ - i / 2, zh0 + rise * i / 2
            if z > fm[1] or y < fy + 0.5 - rk(z, fn):                    # made fast to the mast, raked or not
                break
            for dy in (0, 1):
                for dx in (0, 1):
                    if not v.has(int(cx) + dx, math.floor(y - 0.5) + dy, int(round(z))):
                        v.set(int(cx) + dx, math.floor(y - 0.5) + dy, z, C["rope"], (MAST, MAST_IDS[fn]))

    # pennant streaming downwind from the truck, and the gilded truck itself
    my, mtop, _, _ = masts[K["pennant"]]
    CUR[0] = K["pennant"]
    begin_rig()
    for i in range(0, 22):
        y = my - 1 - i - rk(mtop)
        x = cx + 0.5
        # A forked fly and a sunlit hem keep the direction legible at a distance.
        for z in range(mtop + 2, mtop + 8):
            hem = min(z - mtop - 2, mtop + 7 - z)
            if i >= 22 - 5 * hem:
                continue
            col = C["flag_b"] if 5 <= i < 9 or 14 <= i < 17 else C["flag"]
            if z == mtop + 7:
                col = shade(col, 1.32)
            line((x, y, z), (x, y, z), col)
    end_rig("pennant", my, "flag", reach=24, mast_name=K["pennant"])
    cyl(cx, my + 0.5 - rk(mtop), mtop + 1, mtop + 3, 1.6, lambda dz, edge: C["brass"])

    # ---- sweeps: a row of long oars out of each side, blades in the water
    oars = None
    if K.get("oars"):
        o = K["oars"]
        oars = dict(reach=o["reach"], rake=o.get("rake", 2), shaft=list(C["spar"]), blade=list(C["mast"]), locks=[])
        for i in range(o["n"]):
            os_ = lerp(o["s0"], o["s1"], i / max(1, o["n"] - 1))
            oy = y_at(os_)
            zr = deck_h(os_) + R
            e = edge_x(oy, zr)
            if not e:
                continue
            for side in (-1, 1):
                x0 = (e[0] - 0.5) if side < 0 else (e[1] + 1.5)
                x1 = x0 + side * o["reach"] * R
                y1 = oy - o.get("rake", 2) * R                       # pulled through, blades trail aft
                line((x0, oy, zr), (x1, y1, R), C["spar"], thick=1, tag=(OAR, 0))
                for k in range(3 * R):                               # the blade
                    t = k / (3 * R)
                    v.set(x1 - side * t * 2, y1 + 0.5 - t, R + t * 2, C["mast"], (OAR, 0))
                    v.set(x1 - side * t * 2, y1 - 0.5 - t, R + t * 2, C["mast"], (OAR, 0))
                # where its loom rests on the rail: art px forward of centre, across (+x, port), up
                oars["locks"].append([round((oy + 0.5 - L / 2) / R, 2), round((x0 + 0.5 - W / 2) / R, 2), round(zr / R, 2)])

    # ---- an eye painted either side of the bow, to see the way
    if K.get("oculus"):
        oy, oz = y_at(K["oculus"]), int(deck_h(K["oculus"]) * 0.62)
        for yy in range(oy - 3 * R, oy + 3 * R + 1):
            for z in range(oz - 2 * R, oz + 2 * R + 1):
                d = ((yy - oy) / (3 * R)) ** 2 + ((z - oz) / (2 * R)) ** 2
                if d > 1:
                    continue
                e = edge_x(yy, z)
                if not e:
                    continue
                col = (240, 236, 226) if d > 0.3 else (30, 26, 28)
                if d > 0.82:
                    col = (178, 44, 38)
                v.set(e[0], yy, z, col)
                v.set(e[1], yy, z, col)

    # ---- a few hands on deck
    def sailor(x, y, z0, shirt, hat):
        x, y = int(x), int(y)
        v.box(x, x + 1, y, y + 1, z0, z0 + 1, (52, 50, 66))           # breeches
        for z in range(z0 + 2, z0 + 5):
            col = shirt if (z - z0) % 2 == 0 or shirt == (236, 232, 222) else shade(shirt, 0.85)
            v.box(x, x + 1, y, y + 1, z, z, col)
        v.box(x, x + 1, y, y + 1, z0 + 5, z0 + 5, (226, 172, 128))    # face
        v.box(x, x + 1, y, y + 1, z0 + 6, z0 + 6, hat)

    SHIRT = dict(white=(236, 232, 222), red=(190, 52, 46), blue=(64, 92, 150), dark=(40, 36, 44))
    # Each hand sculpted here only marks a place: the hull is written without them (see main), with where each stood
    # in the manifest, and the game stands a figure there (src/client/deckcrew.js). So does the fine hull, for
    # tools/build_crew.mjs. The first of them is her captain.
    hull.sailors = []
    for i, (dx, at, on, shirt, hat) in enumerate(K["sailors"]):
        if at[0] == "wheel":
            yy = wy + at[1]
        elif isinstance(at[0], str):
            yy = masts[at[0]][0] + at[1] - (rk(masts[on[1]][3], on[1]) if isinstance(on, tuple) else 0)
        else:
            yy = y_at(at[0]) + at[1]
        if isinstance(on, tuple):
            z0 = masts[on[1]][3] + 1                                  # in a mast's top
        else:
            z0 = (DK[on] if on == "waist" else DK[on][1]) * R + 1
        x, y = int(cx + dx), int(yy)
        under = v.a[z0:z0 + 7, y:y + 2, x:x + 2].copy()               # what stood there before the hand did
        under_t = v.t[z0:z0 + 7, y:y + 2, x:x + 2].copy()
        sailor(cx + dx, yy, z0, SHIRT[shirt], SHIRT[hat])
        if i == 0:
            fig, face = f"captain_{shirt}_{'wheel' if at[0] == 'wheel' else 'stand'}", 0
        elif isinstance(on, tuple):
            fig, face = f"hand_{shirt}_{hat}_look", 0                 # the lookout, a hand to the brow
        else:
            fig = f"hand_{shirt}_{hat}_{('stand', 'akimbo', 'ease')[i % 3]}"
            # by the rail a hand looks out over the side; amidships, forward or a little off it
            face = (-90 if dx > 0 else 90) + (i * 37 % 50 - 25) if abs(dx) >= 4 else i * 77 % 130 - 65
        hull.sailors.append(dict(box=(x, y, z0), under=under, under_t=under_t, fig=fig, face=face))

    hull.catheads = catheads
    hull.oars = oars
    hull.jibs = jibs
    # for the game's hit tests: the hull's length and beam, and where her rail stands along her
    edges = sorted({0.0, 1.0} | {d[0] for k, d in DK.items() if k != "waist"})
    tops = []
    for a, b in zip(edges, edges[1:]):
        tops.append([round((y_at(a) + 0.5 - L / 2) / R, 2), round((y_at(b) + 0.5 - L / 2) / R, 2),
                     round(rail((a + b) / 2) / R, 2)])
    gun_s = K["ports"] or K["guns"]
    hull.info = dict(
        length=K["HL"], beam=K["beam"], rail=tops,
        guns=[round((y_at(gs) + 0.5 - L / 2) / R, 2) for gs in gun_s],
        bow=round((bow - L / 2) / R, 2), stern=round((y0 - L / 2) / R, 2),
        # the top of her rig: her tallest mast, or a lateen yard's peak standing higher than it
        masthead=max([m[2] for m in K["masts"]] + [g["peak"] for g in K["gaffs"] if g.get("lateen")]),
    )
    # the shell where nothing has since been built on it or cut out of it
    hull.shell = dict(mat=np.where((hull.a == bare).all(-1), mat, 0), strake=strake)
    # where her decks and rail are along her, for the fittings that stand on them (fitting_items)
    hull.geo = dict(cx=cx, y0=y0, bow=bow, deck=[deck_h(S(y)) for y in range(L)], rail=[rail(S(y)) for y in range(L)],
                    masts=masts, square=bool(K["square"]))
    return hull, rigs


FIT_IRON, FIT_IRON_B = hexc("#2a2c33"), hexc("#3c3f48")
FIT_SPAR, FIT_SPAR_B = hexc("#7a5230"), hexc("#6a4628")      # tarred spare spars, dark against her pale deck
FIT_SPAR_END = hexc("#e8e0cc")                                    # their ends painted white
FIT_ROPE = hexc("#e2cf9c")
C_SPAR = hexc("#4a3020")                                          # yards and the jigger's mast, as her own spars


def fitting_items(hull: Vol) -> dict[str, tuple[Vol, int]]:
    """The fittings that show on her, each a stack in the hull's own frame (her slice size and centre, from the slice
    it starts at up), which the game draws with her when she has it fitted: swivel guns on her rails, a chase gun at
    her bow and one at her stern, spare spars lashed on her deck. Returns {fitting: (stack, first slice)}."""
    g, W, L, R = hull.geo, hull.W, hull.L, hull.res
    occ = hull.a[..., 3] > 0
    span = g["bow"] - g["y0"]
    cx = int(round(g["cx"]))

    def across(y, z):
        xs = np.nonzero(occ[min(z, hull.H - 1), y])[0]
        return (int(xs[0]), int(xs[-1])) if len(xs) else None

    def along(x, z):
        ys = np.nonzero(occ[min(z, hull.H - 1), :, x])[0]
        return (int(ys[0]), int(ys[-1])) if len(ys) else None

    def done(v):
        zs = np.nonzero(v.a[..., 3].any(axis=(1, 2)))[0]
        if not len(zs):
            return None
        out = Vol(W, L, int(zs[-1] - zs[0] + 1))
        out.res = R
        out.a = v.a[zs[0]: zs[-1] + 1].copy()
        out.t = v.t[zs[0]: zs[-1] + 1].copy()
        return out, int(zs[0])

    items = {}
    # swivels: one on each rail forward and aft, its pin stepped in the cap rail, barrel trained out over the side
    v = Vol(W, L, hull.H)
    for s in (0.2, 0.8):
        y = int(round(g["y0"] + s * span))
        top = g["rail"][y]
        e = across(y, top)
        if not e:
            continue
        for side, wall in ((-1, e[0]), (1, e[1])):
            out = lambda k, wall=wall, side=side: wall + side * k                 # k voxels outboard of the rail
            for z in range(top + 1, top + 3):                                     # the pin
                v.set(out(0), y, z, FIT_IRON)
            for yy in (y - 1, y + 1):                                             # the yoke's arms
                v.set(out(0), yy, top + 3, FIT_IRON)
            for k in range(-4, 9):                                                # the barrel
                for yy in (y, y + 1):
                    v.set(out(k), yy, top + 3, FIT_IRON_B if k < 8 else FIT_IRON)
                    v.set(out(k), yy, top + 4, shade(FIT_IRON_B, 1.5) if k < 8 else FIT_IRON)
            for k in range(-9, -4):                                               # the tiller
                v.set(out(k), y, top + 3 - (k < -7), FIT_IRON)
    items["swivels"] = done(v)
    # chase guns: a long gun run out at the bow, one at the stern, either side of her centreline
    v = Vol(W, L, hull.H)
    for end, x in ((1, cx + 3), (-1, cx - 3)):
        y = int(round(g["y0"] + (0.9 if end > 0 else 0.1) * span))
        z = max(g["deck"][y] + 2, g["rail"][y] - 1)
        reach = along(x, z)
        if not reach:
            continue
        ye = reach[1] if end > 0 else reach[0]
        for k in range(-11, 8):                                                    # inboard .. outboard of her end
            yy = ye + end * k
            col = FIT_IRON if k in (7, -11) else FIT_IRON_B
            for xx in (x, x + 1):
                v.set(xx, yy, z, col)
                v.set(xx, yy, z + 1, shade(col, 1.5) if k < 7 else col)
        for k in range(-10, -3):                                                    # the carriage under it
            for xx in (x - 1, x + 2):
                v.set(xx, ye + end * k, z - 1, hexc(PLANK[0]))
    items["chasers"] = done(v)
    # spare spars: two pale spars along her waist either side of the masts, lashed down at each end
    v = Vol(W, L, hull.H)
    ym = int(round(g["y0"] + 0.5 * span))
    z = g["deck"][ym] + 4                                          # up on crutches, where they are seen over her deck
    e = across(ym, g["rail"][ym])
    if e:
        half = (e[1] - e[0]) / 2
        n = int(round(span * 0.5))
        for off in (-0.55, 0.55):
            x = int(round(cx + off * half)) - 1
            for i in range(n):
                yy = ym - n // 2 + i
                lash = i in (3, 4, n - 5, n - 4)
                if i in (5, n - 6):                                               # a crutch under them
                    for zz in range(g["deck"][yy] + 1, z):
                        v.set(x + 1, yy, zz, FIT_SPAR_B)
                        v.set(x + 2, yy, zz, FIT_SPAR_B)
                for xx, zz in ((x, z), (x + 2, z), (x + 1, z + 2)):              # two spars and a third on top
                    col = FIT_ROPE if lash else FIT_SPAR_END if i < 2 or i >= n - 2 else FIT_SPAR if ((i + xx) // 6) % 2 else FIT_SPAR_B
                    for dx in (0, 1):
                        v.set(xx + dx, yy, zz, col)
                        v.set(xx + dx, yy, zz + 1, col if lash else shade(col, 1.25))
    items["spars"] = done(v)
    items.update(deck_fittings(hull, occ, across, along, done))
    return {k: x for k, x in items.items() if x}


# what more fittings are made of, as they show on her
FIT_TAR, FIT_TAR_B = hexc("#1f1d1b"), hexc("#3a342c")           # tarred wales and tarpaulins
FIT_RIDER = hexc("#5a3a22")                                       # the riders' dark timber
FIT_PLATE, FIT_RIVET = hexc("#4a4e57"), hexc("#8a8f99")           # iron plating and its rivet heads
FIT_TRUSS, FIT_TRUSS_B = hexc("#c09058"), hexc("#a07444")         # fresh pale timber, for the bracing truss
FIT_BUCKET, FIT_BUCKET_B = hexc("#d29a2e"), hexc("#3a2410")       # ochre fire buckets with black hoops
FIT_SAIL, FIT_SAIL_B, FIT_SAIL_C = hexc("#efe6cf"), hexc("#d8ccad"), hexc("#bba98a")
FIT_STAY = hexc("#0c0c0e")                                        # tarred black stays
FIT_HAMMOCK, FIT_HAMMOCK_B = hexc("#f1ece0"), hexc("#b8b2a0")     # hammocks rolled in the rail nettings
FIT_SHOT, FIT_SHOT_B = hexc("#15161a"), hexc("#5a5e68")           # round shot and its shine
FIT_PLANK, FIT_PLANK_B = hexc("#e2c48c"), hexc("#c9a66a")         # fresh-sawn planks
FIT_BENCH, FIT_CHEST = hexc("#6e4a2a"), hexc("#a8322c")           # a workbench, a red tool chest
FIT_AWNING, FIT_AWNING_B = hexc("#f4f1e6"), hexc("#7da07a")       # the sick berth's awning, green-striped
FIT_RED, FIT_GOLD = hexc("#b02a2c"), hexc("#e0b443")              # marines' red waistcloths, gilt trim
FIT_BOAT, FIT_BOAT_B, FIT_BOAT_IN = hexc("#2f6f6c"), hexc("#f0ead8"), hexc("#8a6440")   # the bosun's boat
FIT_CASK, FIT_CRATE, FIT_CRATE_B = hexc("#8a5a30"), hexc("#d0ac70"), hexc("#7a5a34")
FIT_STRONG, FIT_STRONG_B = hexc("#3a2a1e"), hexc("#f2c84a")       # an ironbound strongbox, its gilt corners and lock
FIT_BRICK, FIT_BRICK_B = hexc("#a4472e"), hexc("#7c3322")         # the shot furnace's brickwork, and its courses
FIT_GLOW, FIT_SOOT = hexc("#ff9a2e"), hexc("#26221f")                # its fire, and the soot at its chimney's mouth
FIT_MORTAR, FIT_MORTAR_B = hexc("#22242a"), hexc("#4a4e58")           # the mortar's black iron, and the light on it
FIT_POWDER = hexc("#3b2a1c")                                           # a powder keg, brass hooped
FIT_BRASS = hexc("#d2a843")
FIT_RAM, FIT_RAM_B = hexc("#3e434c"), hexc("#7d848f")                 # the iron ram, and its rivets and edge


def deck_fittings(hull: Vol, occ, across, along, done) -> dict:
    """The fittings that stand on her deck, hang on her side or reach up into her rigging, each a stack of its own in
    her frame (see fitting_items). Every one has a place of its own on the deck, claimed in turn, so that any of them
    can be fitted together and none stands in another or in a mast. Sizes go with her beam, so a war canoe's are small."""
    g, W, L, H = hull.geo, hull.W, hull.L, hull.H
    span = g["bow"] - g["y0"]
    cx = int(round(g["cx"]))
    Y = lambda s: int(round(g["y0"] + s * span))
    # nothing of a fitting is drawn inside her: where she is solid (her hands are not), it gives way
    solid = occ.copy()
    for s_ in hull.sailors:
        x, y, z = s_["box"]
        solid[z:z + 7, y:y + 2, x:x + 2] = s_["under"][..., 3] > 0
    crop = done

    def done(v):
        v.a[solid] = 0
        v.t[solid] = 0
        return crop(v)

    deck = lambda y: g["deck"][max(0, min(L - 1, y))]
    railz = lambda y: g["rail"][max(0, min(L - 1, y))]
    ym = Y(0.5)
    e = across(ym, railz(ym))
    half = (e[1] - e[0]) / 2 if e else 10
    q = max(0.45, min(1.0, half / 15))                     # her size against a brig's
    n = lambda k: max(1, int(round(k * q)))
    masts = {k: m[0] for k, m in g["masts"].items()}
    main = masts.get("main", next(iter(masts.values()), Y(0.5)))
    # her waterline: the top of her bottom's tagged voxels amidships
    wl = int(max([z for z in range(H) if (hull.t[z, ym, :, 0] == BOTTOM).any()] or [deck(ym) - 6]))

    def inner(y):
        """The deck's clear width at y: inside her bulwarks, measured at her rail."""
        r = across(y, railz(y))
        return (r[0] + 2, r[1] - 2) if r else (cx, cx)

    taken = np.zeros((L, W), bool)                         # the deck claimed so far
    for my in masts.values():                              # round each mast
        taken[max(0, my - 4):my + 4, cx - 4:cx + 5] = True
    for end, x in ((1, cx + 3), (-1, cx - 3)):              # the chase guns' run at bow and stern
        y = Y(0.9 if end > 0 else 0.1)
        r = along(x, max(deck(y) + 2, railz(y) - 1))
        if r:
            ye = r[1] if end > 0 else r[0]
            a_, b_ = sorted((ye, ye - end * 12))
            taken[a_:b_ + 1, x - 1:x + 3] = True             # the gun and its carriage
    for off in (-0.55, 0.55):                              # the spare spars along her waist
        x = int(round(cx + off * half)) - 1
        taken[ym - int(span * 0.25):ym + int(span * 0.25), x:x + 4] = True

    slots = slots_of(getattr(hull, "cls", ""))
    claiming = {"slot": None}                              # the slot the fitting being placed goes in

    def spot(s0, s1, where, wmax, lmax, wmin=3, lmin=4):
        """The biggest clear patch of deck, up to wmax across and lmax along, between s0 and s1 along her (0 stern,
        1 bow), on her port or starboard side ('port', 'star', clear of the centreline; +x is her port side) or on it
        ('mid'). Claims it and returns (x0, y0, w, l), or None if there is not wmin by lmin clear there."""
        if claiming["slot"] and not slots.get(claiming["slot"], 1):
            return None                                    # she can't carry it: it takes no room from what she can
        rows = []
        for y in range(Y(s0), Y(s1) + 1):
            lo, hi = inner(y)
            a, b = {"star": (lo, cx - 3), "port": (cx + 3, hi), "mid": (cx - 5, cx + 5)}[where]
            a, b = max(a, lo), min(b, hi)
            free = [x for x in range(a, b + 1) if not taken[y, x]]
            rows.append((y, set(free)))
        best = None
        for i in range(len(rows)):
            common = rows[i][1]
            for j in range(i, len(rows)):
                common = common & rows[j][1] if j > i else common
                if not common:
                    break
                # the widest run of clear columns common to these rows
                xs, run, cur = sorted(common), [], []
                for x in xs:
                    cur = cur + [x] if cur and x == cur[-1] + 1 else [x]
                    if len(cur) > len(run):
                        run = cur
                w, l = min(len(run), wmax), min(j - i + 1, lmax)
                if w >= wmin and l >= lmin and (not best or w * l > best[2] * best[3]):
                    # inboard on either side, clear of the guns along her rails; in the middle on her centreline
                    x0 = run[-1] - w + 1 if where == "star" else run[0] if where == "port" else run[0] + (len(run) - w) // 2
                    best = (x0, rows[i][0] + (j - i + 1 - l) // 2, w, l)
        if best:
            x0, y0, w, l = best
            taken[y0:y0 + l, x0:x0 + w] = True
        return best

    def place(s0, s1, where, wmax, lmax, wmin=3, lmin=4):
        """spot, or failing that (a narrow deck, a war canoe's) anywhere clear along her, a little smaller."""
        return (spot(s0, s1, where, wmax, lmax, wmin, lmin) or spot(0.08, 0.92, where, wmax, lmax, 3, 4)
                or spot(0.08, 0.92, "mid", wmax, lmax, 3, 4)
                or spot(0.08, 0.92, "port" if where == "star" else "star", wmax, lmax, 3, 4)
                or spot(0.05, 0.95, "mid", wmax, lmax, 3, 3))

    def vol():
        return Vol(W, L, H)

    items = {}
    # -- hull ---------------------------------------------------------------------------------------------------
    # reinforced ribs: two heavy tarred wales the length of her side, and dark riders bolted between them
    v = vol()
    z1, z2 = (wl + deck(ym)) // 2, deck(ym) - 1
    for y in range(Y(0.06), Y(0.94)):
        for z in (z1, z1 + 1, z2, z2 + 1):
            r = across(y, z)
            if r:
                for x in (r[0] - 1, r[1] + 1):
                    v.set(x, y, z, FIT_TAR if z in (z1, z2) else FIT_TAR_B)
        if (y - Y(0.06)) % 8 in (0, 1):
            for z in range(z1 + 2, z2):
                r = across(y, z)
                if r:
                    for x in (r[0] - 1, r[1] + 1):
                        v.set(x, y, z, FIT_RIDER)
    items["ribs"] = done(v)
    # reinforced stern: her stern and quarters plated in riveted iron, waterline to rail
    v = vol()
    for z in range(wl, railz(g["y0"] + 2) + 1):
        for x in range(W):
            r = along(x, z)
            if r and r[0] < Y(0.12):
                v.set(x, r[0] - 1, z, FIT_RIVET if (x % 4 == 0 and z % 3 == 0) else FIT_PLATE)
        for y in range(g["y0"], Y(0.14)):
            r = across(y, z)
            if r:
                for x in (r[0] - 1, r[1] + 1):
                    v.set(x, y, z, FIT_RIVET if (y % 4 == 0 and z % 3 == 0) else FIT_PLATE)
    items["stern"] = done(v)
    # internal bracing: a hogging truss either side of her centreline, an arch of pale timber on posts, iron-strapped
    v = vol()
    a_, b_ = Y(0.16), Y(0.84)
    for off in (-1, 1):
        x = cx + off * max(3, int(round(0.38 * half)))
        for y in range(a_, b_ + 1):
            t = (y - a_) / (b_ - a_)
            top = deck(y) + 2 + int(round(n(9) * math.sin(math.pi * t)))
            for dx in (0, 1):
                v.set(x + dx, y, top, FIT_TRUSS)
                v.set(x + dx, y, top - 1, FIT_TRUSS_B)
                if (y - a_) % 12 == 0:
                    for z in range(deck(y) + 1, top - 1):
                        v.set(x + dx, y, z, FIT_TRUSS_B)
                    v.set(x + dx, y, top + 1, FIT_IRON)
    items["pumps"] = done(v)
    claiming["slot"] = "hull"
    # watertight bulkheads: her hatches battened down under black tarpaulins, iron bars across
    v = vol()
    for s0, s1 in ((0.18, 0.5), (0.5, 0.86)):
        at = spot(s0, s1, "mid", n(11), n(9), 4, 4)
        if not at:
            continue
        x0, y0, w, l = at
        # over whatever stands on her deck there (a hatch's coaming, its grating), and down to the deck round it
        zt = max([deck(y) + 1] + [int(z) + 1 for y in range(y0, y0 + l) for x in range(x0, x0 + w)
                                  for z in np.nonzero(solid[deck(y) + 1:deck(y) + 6, y, x])[0] + deck(y) + 1])
        for y in range(y0, y0 + l):
            for x in range(x0, x0 + w):
                edge = x in (x0, x0 + w - 1) or y in (y0, y0 + l - 1)
                for z in range(deck(y) + 1, zt + 1) if edge else (zt,):
                    v.set(x, y, z, FIT_TAR_B if (y - y0) % 3 == 1 and not edge else FIT_TAR)
        for y in (y0 + 1, y0 + l - 2):
            for x in range(x0 - 1, x0 + w + 1):
                v.set(x, y, zt + 1, FIT_IRON)
                v.set(x, y, deck(y) + 1, FIT_IRON)
    items["bulkheads"] = done(v)
    # lined magazine: a ring of ochre fire buckets about her mainmast
    v = vol()
    rr = max(5, n(7))
    for k in range(10):
        a = k / 10 * 2 * math.pi
        bx, by = int(round(cx + rr * math.cos(a))), int(round(main + rr * math.sin(a)))
        lo, hi = inner(by)
        if not lo + 1 <= bx <= hi - 1:
            continue
        for dx in (0, 1):
            for dy in (0, 1):
                for dz in (1, 2, 3):
                    v.set(bx + dx, by + dy, deck(by) + dz, FIT_BUCKET_B if dz == 2 else FIT_BUCKET)
        v.set(bx, by, deck(by) + 4, FIT_BUCKET_B)
    items["magazine"] = done(v)
    # -- rig ------------------------------------------------------------------------------------------------------
    # handy lateen sails: a lateen jigger stepped right aft, its long yard raked up over the stern
    v = vol()
    jy, jx = Y(0.05) + 1, cx + 1
    jd = deck(jy)
    jh = n(28) + 6
    for z in range(jd + 1, jd + jh):
        for dx in (0, 1):
            v.set(jx + dx, jy, z, C_SPAR)
    ln = n(30) + 6                                          # the yard, tack forward and low, peak aft and high
    tack, peak = (jy + int(ln * 0.62), jd + 6), (jy - int(ln * 0.38), jd + jh + 4)
    for i in range(ln + 1):
        t = i / ln
        y, z = lerp(tack[0], peak[0], t), lerp(tack[1], peak[1], t)
        v.set(jx, y, z, C_SPAR)
        v.set(jx + 1, y, z, C_SPAR)
    for z in range(tack[1] - 1, peak[1] - 1):              # the sail: under the yard, its foot along the deck aft
        t = (z - tack[1]) / max(1, peak[1] - tack[1])
        y_hi = int(lerp(tack[0], peak[0], max(0.0, t))) - 1
        y_lo = peak[0] + 1
        for y in range(y_lo, y_hi + 1):
            f = (y_hi - y) / max(1, y_hi - y_lo)
            col = FIT_SAIL_B if (z - tack[1]) % 6 == 0 else FIT_SAIL
            if y in (y_lo, y_hi):
                col = FIT_SAIL_C
            v.set(jx + 2, y, z, col, (SAIL_A, round(min(1.0, f) * 255)))
    for i in range(1, ln):                                  # furled along the yard
        t = i / ln
        y, z = lerp(tack[0], peak[0], t), lerp(tack[1], peak[1], t) - 1
        v.set(jx + 2, y, z, FIT_SAIL_C, (SAIL_A + 2, 0))
        v.set(jx + 2, y, z - 1, FIT_SAIL, (SAIL_A + 2, 1))
    items["maneuvering"] = done(v)
    # tight rigging: tarred black stays from each masthead down to her rails, set up hard
    v = vol()

    def stay(p0, p1, thick=2):
        k = int(max(abs(p1[i] - p0[i]) for i in range(3)) * 2) + 1
        for i in range(k + 1):
            px, py, pz = (lerp(p0[j], p1[j], i / k) for j in range(3))
            for dx in range(thick):
                v.set(px + dx, py, pz, FIT_STAY)

    for name, (yy, top, base, top_at) in g["masts"].items():
        for side in (-1, 1):
            for dy in (-18, 10):
                fy = yy + int(dy * q)
                r = across(fy, railz(fy))
                if not r:
                    continue
                fx = r[0] - 1 if side < 0 else r[1] + 1
                stay((fx, fy, railz(fy) + 1), (cx + side * 2, yy, top_at - 2))
        stay((cx, yy - 1, top - 4), (cx, g["y0"] + 2, railz(g["y0"] + 2) + 2), 1)
    items["tight"] = done(v)
    # studding sails, on a ship without a yard for them: a spritsail under her bow, set and furled with her sails
    if not g["square"]:
        v = vol()
        stem = max((r[1] for x in range(cx - 1, cx + 2) for r in [along(x, railz(g["bow"] - 2) + 1)] if r), default=g["bow"])
        sy, sz = stem + n(3), railz(g["bow"] - 2) + 1
        hw = n(11)
        for x in range(cx - hw - 1, cx + hw + 2):
            v.set(x, sy, sz, C_SPAR)
            v.set(x, sy, sz + 1, C_SPAR)
        drop = n(14)
        for z in range(sz - drop, sz):
            t = (sz - z) / drop
            for x in range(cx - hw, cx + hw + 1):
                col = FIT_SAIL_B if (x - cx) % 4 == 0 else FIT_SAIL
                if z == sz - drop or abs(x - cx) == hw:
                    col = FIT_SAIL_C
                v.set(x, sy + int(round(2 * math.sin(math.pi * t))), z, col, (SAIL_B, round(t * 255)))
        for x in range(cx - hw + 1, cx + hw):
            v.set(x, sy, sz - 1, FIT_SAIL_C, (SAIL_B + 2, 0))
            v.set(x, sy - 1, sz - 1, FIT_SAIL, (SAIL_B + 2, 1))
        items["studding"] = done(v)
    # -- specialists and the hold ----------------------------------------------------------------------------------
    # extra quarters: the people's hammocks, rolled and stowed in nettings along her rails
    v = vol()
    for y in range(Y(0.26), Y(0.74)):
        r = across(y, railz(y))
        if not r:
            continue
        for x in (r[0], r[0] + 1, r[1] - 1, r[1]):
            for dz in (1, 2):
                v.set(x, y, railz(y) + dz, FIT_HAMMOCK_B if (y % 3 == 0 or dz == 1 and x in (r[0], r[1])) else FIT_HAMMOCK)
    items["quarters"] = done(v)
    # marines: red waistcloths hung outside her bulwarks, gilt along their top
    v = vol()
    for y in range(Y(0.22), Y(0.78)):
        r = across(y, railz(y))
        if not r:
            continue
        for x in (r[0] - 1, r[1] + 1):
            for dz in (-2, -1, 0):
                v.set(x, y, railz(y) + dz, FIT_RED if dz < 0 else FIT_GOLD)
            if (y // 6) % 2 == 0:
                v.set(x, y, railz(y) - 3, FIT_RED)          # it hangs in folds
    items["marines"] = done(v)
    claiming["slot"] = "crew"
    # master gunner: round shot in garlands inside her bulwarks, and a pyramid of it either side of a mast
    v = vol()
    for y in range(Y(0.3), Y(0.7), 2):
        lo, hi = inner(y)
        for x in (lo, hi):
            v.set(x, y, railz(y) - 1, FIT_BENCH)
            v.set(x, y, railz(y), FIT_SHOT_B if y % 4 == 0 else FIT_SHOT)
    at = place(0.74, 0.95, "mid", 7, 7, 3, 3)                 # a pyramid of shot on her forecastle
    if at:
        x0, y0, w, l = at
        k = min(w, l)
        for lev in range((k + 1) // 2):
            for dx in range(lev, k - lev):
                for dy in range(lev, k - lev):
                    v.set(x0 + dx, y0 + dy, deck(y0 + dy) + 1 + lev, FIT_SHOT_B if (dx + dy + lev) % 3 == 0 else FIT_SHOT)
    items["gunners"] = done(v)
    claiming["slot"] = "hold"
    # strongbox: a great ironbound chest on her quarterdeck, gilt at its corners and its lock
    v = vol()
    at = place(0.04, 0.3, "mid", n(9), n(7) + 1, 4, 4)
    if at:
        x0, y0, w, l = at
        l -= 1                                                        # room for the lock
        for y in range(y0, y0 + l):
            for x in range(x0, x0 + w):
                for dz in range(1, 8):
                    corner = x in (x0, x0 + w - 1) and y in (y0, y0 + l - 1)
                    band = (x - x0) % 3 == 0 or dz == 4
                    col = FIT_STRONG_B if corner or (dz == 7 and band) else FIT_IRON if band else FIT_STRONG
                    v.set(x, y, deck(y) + dz, col)
        for dz in (3, 4, 5):                                          # the lock, facing forward
            v.set(x0 + w // 2, y0 + l, deck(y0) + dz, FIT_STRONG_B)
    items["strongbox"] = done(v)
    claiming["slot"] = "crew"
    # carpenter's crew: a stack of fresh-sawn planks, a workbench and a red tool chest, on her deck aft
    v = vol()
    at = place(0.04, 0.26, "port", n(8) + 1, n(14), 5, 7)
    if at:
        x0, y0, w, l = at
        pw = max(2, w // 2 - 1)
        for y in range(y0, y0 + l):
            for x in range(x0, x0 + pw):                               # the planks, four deep, a little staggered
                for dz in range(1, 5):
                    if (y - y0) < dz - 1 or (y0 + l - 1 - y) < 4 - dz:
                        continue
                    v.set(x, y, deck(y) + dz, FIT_PLANK_B if (y - y0) % 5 == 0 or x == x0 + pw - 1 else FIT_PLANK)
            if y - y0 < l - 4:                                         # the bench, on its legs
                for x in range(x0 + pw + 1, x0 + w):
                    v.set(x, y, deck(y) + 4, FIT_BENCH)
                    if (y - y0) in (0, l - 5):
                        for dz in (1, 2, 3):
                            v.set(x, y, deck(y) + dz, FIT_BENCH)
                if (y - y0) % 4 == 2:
                    v.set(x0 + pw + 2, y, deck(y) + 5, FIT_IRON)       # tools on it
            else:                                                      # the chest
                for x in range(x0 + pw + 1, x0 + w):
                    for dz in (1, 2, 3, 4):
                        v.set(x, y, deck(y) + dz, FIT_GOLD if dz == 4 and x == x0 + pw + 2 else FIT_CHEST)
    items["carpenter"] = done(v)
    # sailmaker: bolts of new canvas, white and roped, stacked on her deck aft, and a sail laid over them to sew
    v = vol()
    at = place(0.04, 0.26, "star", n(9), n(13), 4, 6)
    if at:
        x0, y0, w, l = at
        rolls = [(x0 + 1, 2), (x0 + 4, 2), (x0 + 2.5, 4.5)] if w >= 6 else [(x0 + 1, 2), (x0 + 1, 4.5)]
        for rx, rz in rolls:
            for y in range(y0 + 1, y0 + l - 1):
                tie = (y - y0) % 5 == 2
                for dx in (-1, 0, 1):
                    for dz in (-1, 0, 1):
                        if abs(dx) + abs(dz) > 1 and not tie:
                            continue
                        col = FIT_ROPE if tie else FIT_SAIL if dz >= 0 else FIT_SAIL_B
                        v.set(rx + dx, y, deck(y) + rz + dz, col)
        for y in range(y0, y0 + l):                                    # a sail laid over the end of them
            for x in range(x0, x0 + w):
                if (y - y0) < 3 or (y - y0) >= l - 2:
                    v.set(x, y, deck(y) + (6 if (y - y0) < 3 else 1), FIT_SAIL if (x + y) % 3 else FIT_SAIL_C)
    items["sailmaker"] = done(v)
    # surgeon: a sick berth on her forecastle under a green-striped awning on four posts
    v = vol()
    at = place(0.72, 0.95, "star", n(10), n(11), 4, 5)
    if at:
        x0, y0, w, l = at
        hh = n(8) + 2
        for x, y in ((x0, y0), (x0 + w - 1, y0), (x0, y0 + l - 1), (x0 + w - 1, y0 + l - 1)):
            for z in range(deck(y) + 1, deck(y) + hh):
                v.set(x, y, z, FIT_BENCH)
        for y in range(y0, y0 + l):
            for x in range(x0, x0 + w):
                ridge = hh + 2 - int(round(abs(x - (x0 + w / 2 - 0.5)) * 2 / w * 2))
                v.set(x, y, deck(y0) + ridge, FIT_AWNING_B if (y - y0) % 4 < 2 else FIT_AWNING)
        for y in range(y0 + 2, y0 + 5):
            for x in range(x0 + 2, x0 + w - 2):
                v.set(x, y, deck(y) + 1, FIT_HAMMOCK)       # a cot under it
    items["surgeon"] = done(v)
    # bosun: the ship's boat on chocks amidships, painted green with a white sheer
    v = vol()
    w = max(4, n(9))
    clear = [y for y in range(Y(0.2), Y(0.85)) if all(abs(y - my) > 5 for my in masts.values())]
    runs, cur = [], []
    for y in clear:
        cur = cur + [y] if cur and y == cur[-1] + 1 else [y]
        runs.append(list(cur))
    between = lambda r: sum(1 for my in masts.values() if my < r[0]) and sum(1 for my in masts.values() if my > r[-1])
    run = max(runs, key=lambda r: len(r) + (len(r) // 2 + 6 if between(r) else 0), default=[])
    l = min(len(run), n(22))
    at = (cx - w // 2 + (0 if w % 2 else 1) - 1, run[0] + (len(run) - l) // 2) if l >= 8 else None
    boat = None
    if at:
        x0, y0 = at
        boat = (x0, y0, w, l)
        bc = x0 + (w - 1) / 2
        for y in range(y0, y0 + l):
            t = (y - y0) / (l - 1)
            hw = (w / 2) * math.sqrt(max(0.0, 1 - ((t - 0.45) / 0.56) ** 2))
            if hw < 1:
                continue
            zb = deck(y) + 4                                # on chocks, over her hatch
            for x in range(int(math.floor(bc - hw + 0.5)), int(math.floor(bc + hw + 0.5)) + 1):
                edge = abs(x - bc) > hw - 1.5
                v.set(x, y, zb, FIT_BOAT)
                if edge:
                    v.set(x, y, zb + 1, FIT_BOAT)
                    v.set(x, y, zb + 2, FIT_BOAT_B)
                elif (y - y0) % 5 == 0:
                    v.set(x, y, zb + 1, FIT_BOAT_IN)        # a thwart
                else:
                    v.set(x, y, zb, FIT_BOAT_IN)
            if (y - y0) % 7 == 3:
                for z in range(deck(y) + 1, zb):
                    v.set(int(bc), y, z, FIT_BENCH)         # a chock under her
    items["bosun"] = done(v)
    claiming["slot"] = "hold"
    # extra hold: a great heap of deck cargo forward to port, casks on their sides two tiers high and pale crates
    # stacked three high beside them, all under a lashed cargo net
    v = vol()
    at = place(0.66, 0.95, "port", n(12), n(16), 5, 6)
    if at:
        x0, y0, w, l = at
        cw = max(3, min(5, w // 2))                                  # the casks' width across
        tops = {}
        for tier, (ys, zs) in enumerate(((range(y0, y0 + l), 1), (range(y0 + 2, y0 + l - 2), 4))):
            ys = list(ys)
            for k in range(0, len(ys) - 2, 4):                        # casks end to end, hooped at either end
                for y in ys[k:k + 3]:
                    rim = y in (ys[k], ys[min(k + 2, len(ys) - 1)])
                    for x in range(x0, x0 + cw):
                        for dz in range(zs, zs + 3):
                            col = FIT_IRON if rim else FIT_CASK if (x + dz) % 3 else shade(FIT_CASK, 0.8)
                            v.set(x, y, deck(y) + dz, col)
                            tops[(x, y)] = max(tops.get((x, y), 0), dz)
        for y in range(y0, y0 + l):                                   # crates, stepped down toward her bow
            for x in range(x0 + cw + 1, x0 + w):
                hgt = 6 if y < y0 + l // 2 else 4
                bx, by = (x - x0 - cw - 1) % 4, (y - y0) % 4
                for dz in range(1, hgt + 1):
                    edge = bx in (0, 3) or by in (0, 3) or dz in (hgt, 3)
                    v.set(x, y, deck(y) + dz, FIT_CRATE_B if edge else FIT_CRATE)
                tops[(x, y)] = hgt
        for (x, y), t in tops.items():                                # a cargo net over the lot
            if (x + y) % 3 == 0:
                v.set(x, y, deck(y) + t + 1, FIT_ROPE)
        for y in (y0 + 1, y0 + l // 2, y0 + l - 2):                   # and its lashings down to her deck
            for x in range(x0 - 1, x0 + w + 1):
                v.set(x, y, deck(y) + max(tops.get((x, y), 1), 1) + 1, FIT_ROPE)
    items["hold"] = done(v)
    claiming["slot"] = "guns"
    if boat:                                               # nothing of the deck guns' under the boat
        taken[boat[1]:boat[1] + boat[3], boat[0] - 1:boat[0] + boat[2] + 1] = True
    r_ = max(5, n(7)) + 1                                  # nor among the fire buckets round her mainmast
    taken[max(0, main - r_):main + r_ + 1, cx - r_:cx + r_ + 1] = True
    items.update(gun_deck_fittings(hull, occ, across, along, Y, deck, railz, inner, cx, n, wl, place, vol, done, taken))
    return items


def slots_of(art: str) -> dict:
    """How many fittings of each slot a ship of this art can carry, from the classes in src/ships.js (the most of any
    class drawn with it)."""
    text = (ROOT / "src/ships.js").read_text()
    arts = list(re.finditer(r"art: '(\w+)'", text))
    found = []
    for i, m in enumerate(arts):
        if m.group(1) == art:
            k = re.search(r"slots: \{([^}]*)\}", text[m.end(): arts[i + 1].start() if i + 1 < len(arts) else len(text)])
            if k:
                found.append({a: int(b) for a, b in re.findall(r"(\w+): (\d+)", k.group(1))})
    return {k: max(f.get(k, 0) for f in found) for k in found[0]} if found else {}


def gun_deck_fittings(hull, occ, across, along, Y, deck, railz, inner, cx, n, wl, place, vol, done, taken) -> dict:
    """The deck guns' fittings that stand on her (shot furnace, mortar, powder hoist, grapnels) and the iron ram at her
    bow: claimed after the rest (deck_fittings), so that what was there keeps its place. On a deck too crowded for
    another (a war canoe's, with one deck gun's place), one may take the room another of them took, as only one of
    them can be fitted there."""
    g, L = hull.geo, hull.L
    items = {}
    before = taken.copy()
    gun_slots = slots_of(getattr(hull, "cls", "")).get("guns", 2)

    def place(*a, _place=place):
        at = _place(*a)
        if not at and gun_slots <= 1:
            taken[:] = before
            at = _place(*a)
        return at
    # shot furnace: a squat brick oven amidships to starboard, its fire glowing at the mouth, a chimney above it
    v = vol()
    at = place(0.3, 0.7, "star", n(7), n(8), 4, 5)
    if at:
        x0, y0, w, l = at
        top = 6
        for y in range(y0, y0 + l):
            for x in range(x0, x0 + w):
                for dz in range(1, top + 1):
                    course = dz % 2 == 0 or (x + y + dz) % 4 == 0
                    v.set(x, y, deck(y) + dz, FIT_BRICK_B if course else FIT_BRICK)
        for dz in (2, 3):                                             # the fire, at its mouth facing forward
            for x in range(x0 + 1, x0 + w - 1):
                v.set(x, y0 + l - 1, deck(y0) + dz, FIT_GLOW)
        cxx, cyy = x0 + w // 2 - 1, y0 + l // 2 - 1                    # the chimney
        for dz in range(top + 1, top + 9):
            for x in (cxx, cxx + 1):
                for y in (cyy, cyy + 1):
                    v.set(x, y, deck(y) + dz, FIT_SOOT if dz >= top + 7 else FIT_BRICK_B if dz % 2 else FIT_BRICK)
    items["furnace"] = done(v)
    # mortar: a squat black pot on a heavy bed amidships, its wide mouth open to the sky
    v = vol()
    at = place(0.36, 0.66, "mid", n(9), n(9), 5, 5)
    if at:
        x0, y0, w, l = at
        k = min(w, l)
        bx, by = x0 + (w - k) // 2, y0 + (l - k) // 2
        for y in range(by, by + k):                                    # the bed, a block of oak
            for x in range(bx, bx + k):
                for dz in (1, 2):
                    v.set(x, y, deck(y) + dz, FIT_BENCH if (x - bx) % 3 else FIT_RIDER)
        c = (k - 1) / 2
        for dz in range(3, 3 + max(4, k - 1)):                         # the pot: wide at the base and the lip
            t = (dz - 3) / max(1, k - 2)
            r = c * (0.95 - 0.25 * math.sin(math.pi * min(1.0, t)))
            for y in range(by, by + k):
                for x in range(bx, bx + k):
                    d = math.hypot(x - bx - c, y - by - c)
                    if d <= r + 0.3:
                        lip = dz == 2 + max(4, k - 1)
                        hollow = lip and d < r - 1.2
                        v.set(x, y, deck(y) + dz, FIT_SOOT if hollow else FIT_MORTAR_B if (x - bx < c and y - by > c) else FIT_MORTAR)
    items["mortar"] = done(v)
    # powder hoist: a tall gallows over a hatch abaft the mainmast, a powder keg swung up on its whip
    v = vol()
    at = place(0.16, 0.5, "port", n(8), n(8), 4, 4)
    if at:
        x0, y0, w, l = at
        for y in range(y0, y0 + l):                                    # the hatch and its coaming
            for x in range(x0, x0 + w):
                edge = x in (x0, x0 + w - 1) or y in (y0, y0 + l - 1)
                v.set(x, y, deck(y) + 1, FIT_BENCH if edge else FIT_SOOT)
        hh = 14
        xm = x0 + w // 2
        for y in (y0, y0 + l - 1):                                     # two posts and a beam across them
            for dz in range(2, hh + 1):
                v.set(xm, y, deck(y) + dz, FIT_BENCH)
        for y in range(y0, y0 + l):
            v.set(xm, y, deck(y) + hh + 1, FIT_RIDER)
        ym = y0 + l // 2
        v.set(xm, ym, deck(ym) + hh, FIT_IRON)                         # the block, and the whip down to the keg
        for dz in range(10, hh):
            v.set(xm, ym, deck(ym) + dz, FIT_ROPE)
        for dz in range(4, 10):                                        # the keg, hooped in brass, swung up
            for dx in (-2, -1, 0, 1, 2):
                for dy in (-2, -1, 0, 1, 2):
                    if abs(dx) + abs(dy) < 3 or (dz in (6, 7) and max(abs(dx), abs(dy)) < 2):
                        v.set(xm + dx, ym + dy, deck(ym) + dz, FIT_BRASS if dz in (4, 9) or abs(dx) + abs(dy) == 2 and dz in (5, 8) else FIT_POWDER)
    items["hoist"] = done(v)
    # grapnels: four-pronged irons standing ready on their lines, the lines coiled down on her deck, one each side aft
    v = vol()
    for side in ("star", "port"):
        at = place(0.14, 0.5, side, 6, 6, 4, 4)
        if not at:
            continue
        x0, y0, w, l = at
        c = ((w - 1) / 2, (l - 1) / 2)
        for y in range(y0, y0 + l):                                    # the coil of line
            for x in range(x0, x0 + w):
                d = math.hypot(x - x0 - c[0], y - y0 - c[1])
                if d <= c[0] + 0.4:
                    v.set(x, y, deck(y) + 1, FIT_ROPE if d > 0.9 else FIT_BENCH)
                    if d > c[0] - 0.8:
                        v.set(x, y, deck(y) + 2, FIT_ROPE)
        xm, ym = x0 + w // 2, y0 + l // 2                              # the iron stood on it, flukes up and out
        for dz in range(2, 8):
            v.set(xm, ym, deck(ym) + dz, FIT_IRON)
        for dx, dy in ((-1, -1), (1, -1), (-1, 1), (1, 1)):
            v.set(xm + dx, ym + dy, deck(ym) + 7, FIT_IRON_B)
            v.set(xm + 2 * dx, ym + 2 * dy, deck(ym) + 8, FIT_IRON)
            v.set(xm + 2 * dx, ym + 2 * dy, deck(ym) + 9, FIT_IRON_B)
        items["grapnels"] = done(v)
    # iron ram: an iron-shod beak at her forefoot, running out ahead of her at the waterline, strapped up her stem
    v = vol()
    top = None
    for z in range(wl, wl + 4):
        r = along(cx, z)
        if r:
            top = max(top or 0, r[1])
    if top is not None:
        lr = max(5, n(12))
        for i in range(lr + 3):
            y = top - 2 + i
            t = max(0.0, (i - 2) / lr)
            half = 2.2 * (1 - t) + 0.4
            hz = 2.6 * (1 - t) + 0.6
            zc = wl + 1
            for x in range(int(cx - half - 1), int(cx + half + 2)):
                for z in range(int(zc - hz), int(zc + hz) + 1):
                    if abs(x - cx) <= half and abs(z - zc) <= hz:
                        edge = abs(x - cx) > half - 1 or i == lr + 2
                        v.set(x, y, z, FIT_RAM_B if edge and (i % 3 == 0 or i == lr + 2) else FIT_RAM)
        for z in range(wl + 3, deck(L - 1) + 1, 2):                    # iron straps up her stem
            r = along(cx, z)
            if r:
                for x in (cx - 1, cx, cx + 1):
                    v.set(x, r[1] + 1, z, FIT_RAM)
    items["ram"] = done(v)
    return items


def deck_beat(bare: Vol, rigs: list, s: dict, reach: int = 8) -> list:
    """How far aft and forward of his place (art px) a hand has the same deck under him and nothing in his way: no
    step, hatch coaming, gun, mast or rope. Neither the captain at the wheel nor the lookout in the top goes anywhere."""
    x, y, z = s["box"]
    if s["fig"].startswith("captain") or s["fig"].endswith("_look"):
        return [0, 0]
    solid = bare.a[..., 3] > 0
    for rig in rigs:
        occ = rig["vol"].a[..., 3] > 0
        h = min(occ.shape[0], solid.shape[0])
        solid[:h] |= occ[:h]
    def clear(yy):
        if yy < 0 or yy + 2 > solid.shape[1]:
            return False
        return bool(solid[z - 1, yy:yy + 2, x:x + 2].all()) and not solid[z:z + 10, yy:yy + 2, x:x + 2].any()
    out = []
    for step in (-1, 1):
        n = 0
        while n < reach and clear(y + step * (n + 1)):
            n += 1
        out.append(max(0, n - 1) / bare.res)             # and a voxel short of whatever stops him
    return out


def crew_role(s: dict) -> list:
    """Who a sculpted hand is, his shirt and his hat, from the name of his figure (build_ship)."""
    who, shirt, *rest = s["fig"].split("_")
    if who == "captain":
        return ["helm" if rest[0] == "wheel" else "captain", shirt, "dark"]
    return ["lookout" if rest[1] == "look" else "hand", shirt, rest[0]]


def crop_rig(rig: dict, L: int) -> tuple[Vol, dict]:
    """Cut a rig out of its full-size volume, centred on its mast so the game can
    turn it about the mast, and work out where it sits on the hull."""
    src: Vol = rig["vol"]
    R, my = src.res, rig["mast_y"]
    occ = src.a[..., 3] > 0
    zs, ys, xs = np.nonzero(occ)
    px = src.W // 2                                    # the mast's centre is on this voxel boundary
    m = 4                                              # room for the cloth to ripple
    g = rig.get("gaff")
    mx = m + (int(math.ceil(0.2 * g["boomLen"])) if g else 0)   # and for a fore-and-aft sail to belly out
    hx = int(max(px - xs.min(), xs.max() + 1 - px)) + mx
    hy = int(np.abs(ys - my).max()) + m                # and on the centre of voxel row my
    z0, z1 = int(zs.min()), int(zs.max())
    W, Lc, H = 2 * hx, 2 * hy + 1, z1 - z0 + 1
    out = Vol(W, Lc, H)
    out.res = R
    x0, y0 = px - hx, my - hy
    for arr_out, arr_in in ((out.a, src.a), (out.t, src.t)):
        sx0, sy0 = max(0, x0), max(0, y0)
        sx1, sy1 = min(src.W, x0 + W), min(src.L, y0 + Lc)
        arr_out[:, sy0 - y0:sy1 - y0, sx0 - x0:sx1 - x0] = arr_in[z0:z1 + 1, sy0:sy1, sx0:sx1]
    meta = dict(kind=rig["kind"], along=round((my + 0.5 - L / 2) / R, 3), zBase=z0,
                mast=rig["mast"], drive=rig["drive"], delay=rig["delay"])
    if rig["braceRate"]:
        meta["braceRate"] = rig["braceRate"]
    if rig["sails"]:
        meta["sails"] = [[zt - z0, zb - z0] for zt, zb in rig["sails"]]
    if rig["reach"]:
        meta["reach"] = rig["reach"]
    if g:
        meta["gaff"] = [g["boom"] - z0, g["throat"] - z0, g["peak"] - z0, g["gaffLen"], g["boomLen"]] + ([g["lead"], g["bow"]] if "lead" in g else [])
        meta["group"] = g["group"]
    return out, meta


# --------------------------------------------------------------------------
# Islands and rocks
# --------------------------------------------------------------------------

def noise2(n: int, seed: int, octaves=((8, 1.0), (16, 0.5), (32, 0.25))) -> np.ndarray:
    rng = np.random.default_rng(seed)
    out = np.zeros((n, n), np.float32)
    tot = 0.0
    for cells, amp in octaves:
        g = rng.random((cells + 1, cells + 1)).astype(np.float32)
        im = Image.fromarray((g * 255).astype(np.uint8), "L").resize((n, n), Image.BICUBIC)
        out += np.asarray(im, np.float32) / 255.0 * amp
        tot += amp
    return out / tot


SAND = ["#d9c182", "#ecd99f", "#f3e4b4"]
GRASS = ["#3c7040", "#4c8446", "#5f974d", "#76a858", "#8fb868"]
ROCK = ["#5d626c", "#747a85", "#8d939d", "#a7adb6"]
LEAF = ["#285e3a", "#357642", "#4b8d4a", "#6ba558"]
TRUNK = ["#6b4a2e", "#7d5836"]


CAY_SAND = ["#bc7e51", "#edb56a", "#ffe2a1"]
CAY_GRASS = ["#164e42", "#206b47", "#40934a", "#7daa46", "#b6c65c"]
CAY_ROCK = ["#293747", "#41566a", "#667684", "#ada797"]
CAY_LEAF = ["#103e37", "#146047", "#318650", "#80b547"]


def palm(v, x, y, z, h, lean, rng):
    a = rng.random() * math.tau
    h += 6
    for i in range(h + 1):
        f = i / h
        cx = x + math.cos(a) * lean * 1.55 * f * f
        cy = y + math.sin(a) * lean * 1.55 * f * f
        for dx in (-1, 0, 1):
            v.set(
                cx + dx,
                cy,
                z + i,
                hexc(["#714330", "#d1944b", "#553126"][dx + 1] if i % 4 else "#623723"),
            )
            v.set(cx + dx, cy + 1, z + i, hexc("#70412e"))
    for k in range(9):
        angle = a + k * 2.4
        R = 9 + k % 4
        for i in range(R * 2):
            f = i / (2 * R)
            height = z + h + math.sin(f * math.pi) * 3.3 - f * f * (3 + k % 3)
            width = int(2.6 * math.sin(f * math.pi) ** 0.65)
            for j in range(-width, width + 1):
                if abs(j) == 2 and (i + k) % 5 == 0:
                    continue
                d = f * R - abs(j) * 0.75
                u = cx + math.cos(angle) * d - math.sin(angle) * j
                w = cy + math.sin(angle) * d + math.cos(angle) * j
                col = (
                    ["#125241", "#238344", "#6cb942", "#a2ca4a"]
                    if k % 2
                    else ["#103f38", "#14614a", "#329649", "#75b536"]
                )
                v.set(
                    u,
                    w,
                    height - abs(j) * 0.57,
                    hexc(col[3 if j == 0 else 2 if j < 0 else 1 if j == 1 else 0]),
                )
    v.ball(cx, cy, z + h - 1, 1.7, lambda *_: hexc("#815328"))


def bush(v: Vol, x, y, z0, r, rng):
    trunk = 2 + int(rng.random() * 3)
    for i in range(trunk):
        v.set(x, y, z0 + i, hexc(TRUNK[0]))
        v.set(x + 1, y, z0 + i, hexc(TRUNK[0]))
    cz = z0 + trunk + r * 0.6

    def col(dx, dy, dz):
        k = (dz + r) / (2 * r)
        i = 0 if k < 0.3 else (1 if k < 0.55 else (2 if k < 0.82 else 3))
        if (dx * 3 + dy * 5 + dz * 7) % 11 == 0 and i > 0:
            i -= 1
        return hexc(CAY_LEAF[i])

    v.ball(x, y, cz, r, col)


def build_island(seed: int, size: int, peak: float) -> Vol:
    rng = np.random.default_rng(seed)
    H = 46
    v = Vol(size, size, H)
    c = (size - 1) / 2
    n = noise2(size, seed)
    yy, xx = np.mgrid[0:size, 0:size]
    ang = np.arctan2(yy - c, xx - c)
    wob = 1 + 0.10 * np.sin(ang * 3 + seed) + 0.07 * np.sin(ang * 5 + seed * 2.3)
    r = np.hypot(xx - c, yy - c) / (c * 0.93 * wob)
    hf = (1 - r ** 1.8) * 0.75 + (n - 0.5) * 0.55
    hf = np.where(r > 1, -1, hf)
    height = np.zeros((size, size), int)
    for y in range(size):
        for x in range(size):
            h = hf[y, x]
            if h <= 0.02:
                continue
            if h < 0.13:
                top, mat = 0, "sand"
            elif h < 0.22:
                top, mat = 1, "sand"
            else:
                top = 2 + int((h - 0.22) * peak)
                mat = "grass"
            height[y, x] = top + 1
            rocky = n[y, x] > 0.62 and h > 0.55
            for z in range(top + 1):
                if mat == "sand" or z < 1:
                    col = hexc(CAY_SAND[min(2, z + (1 if h > 0.08 else 0))])
                elif rocky and z >= top - 3:
                    col = hexc(CAY_ROCK[min(3, max(0, 3 - (top - z)))])
                elif z == top or z >= top - 1:
                    # lighter with height, the bands' edges broken up by the island's own noise so they are
                    # not contour lines; the lip of each step a shade darker, not a line of earth
                    g = int(min(4, max(1, 1 + (top - 2) / 2 + (n[y, x] - 0.5) * 2.2)))
                    if z == top and (x * 5 + y * 3) % 13 == 0:
                        g = min(4, g + 1)
                    col = hexc(CAY_GRASS[g if z == top else max(0, g - 1)])
                else:
                    col = hexc("#7a6a4a")
                v.set(x, y, z, col)

    def spot(cond, tries=400):
        for _ in range(tries):
            x, y = int(rng.integers(6, size - 6)), int(rng.integers(6, size - 6))
            if cond(x, y):
                return x, y
        return None

    placed = []

    def far(x, y, d):
        return all((x - px) ** 2 + (y - py) ** 2 >= d * d for px, py in placed)

    for _ in range(int(size * 0.12)):
        p = spot(lambda x, y: 0.10 < hf[y, x] < 0.26 and far(x, y, 7))
        if p:
            placed.append(p)
            palm(v, p[0], p[1], height[p[1], p[0]], 7 + int(rng.integers(0, 6)), 2 + rng.random() * 3, rng)
    for _ in range(int(size * 0.22)):
        p = spot(lambda x, y: hf[y, x] > 0.30 and far(x, y, 6))
        if p:
            placed.append(p)
            bush(v, p[0], p[1], height[p[1], p[0]], 3 + int(rng.integers(0, 3)), rng)

    return v.trimmed()


def build_rocks(seed: int, size: int) -> Vol:
    rng = np.random.default_rng(seed)
    v = Vol(size, size, 26)
    c = (size - 1) / 2
    for _ in range(3 + int(rng.integers(0, 3))):
        ox, oy = c + (rng.random() - 0.5) * size * 0.5, c + (rng.random() - 0.5) * size * 0.5
        rad = 2.5 + rng.random() * (size * 0.16)
        hgt = int(5 + rng.random() * 14)
        for z in range(hgt):
            t = z / hgt
            rr = rad * (1 - t ** 1.6 * 0.85)
            for dy in range(-int(rr) - 1, int(rr) + 2):
                for dx in range(-int(rr) - 1, int(rr) + 2):
                    wob = 1 + 0.18 * math.sin(math.atan2(dy, dx) * 3 + ox)
                    if math.hypot(dx, dy) <= rr * wob:
                        i = 0 if z < 2 else (1 if t < 0.45 else (2 if t < 0.8 else 3))
                        if (dx * 3 + dy * 7 + z * 5) % 9 == 0:
                            i = max(0, i - 1)
                        col = hexc(CAY_ROCK[i])
                        if z == 0:
                            col = hexc("#3d4a52")
                        v.set(ox + dx, oy + dy, z, col)
            if z == hgt - 1 and rng.random() < 0.6:
                v.set(ox, oy, z + 1, hexc(CAY_GRASS[2]))
                v.set(ox + 1, oy, z + 1, hexc(CAY_GRASS[3]))
    return v.trimmed()


# --------------------------------------------------------------------------
# A captain's cove: a yard ashore with a building on each plot, each its own
# small stack at every level it can be built to, so the game can show what
# each captain has built. Coordinates are art px in the cove's frame: x along
# the shore, y out to sea (negative is inland). Keep PLOTS in step with PLOTS
# in src/sim/bases.js.
# --------------------------------------------------------------------------
PLOTS = {
    "ground": (0, -30), "warehouse": (-18, -33), "strongroom": (19, -33), "palisade": (0, -33),
    "battery": (29, 0), "jetty": (0, 15), "slipway": (-27, 0),
    "origin": (0, 0),               # for things drawn about their own centre (the gatehouses inside the cove)
}
EARTH = ["#a08458", "#b39565", "#c4a674"]
PLANK = ["#7d5836", "#8f6a42", "#6b4a2e"]
RAW = ["#e2bd85", "#cfa468"]                  # fresh-cut timber, for work in hand
DARK = "#3b2a1c"
IRON = "#2a2c33"
TILE = ["#8f3b2a", "#a5462f", "#7a3124"]
STONE = ["#8c8578", "#a39c8d", "#b9b2a2"]


class Plot:
    """A small volume centred on one plot, drawn in the cove's frame."""

    def __init__(self, where: str, W: int, L: int, H: int):
        self.v = Vol(W, L, H)
        px, py = PLOTS[where]
        self.ox, self.oy = W // 2 - px, L // 2 - py

    def set(self, x, y, z, c):
        self.v.set(x + self.ox, y + self.oy, z, hexc(c) if isinstance(c, str) else c)

    def box(self, x0, x1, y0, y1, z0, z1, c):
        for z in range(z0, z1 + 1):
            for y in range(y0, y1 + 1):
                for x in range(x0, x1 + 1):
                    self.set(x, y, z, c)

    def palm(self, x, y, h, lean, rng):
        palm(self.v, x + self.ox, y + self.oy, 1, h, lean, rng)

    def done(self) -> Vol:
        return self.v.trimmed()


def timber_house(P: Plot, x0, x1, y0, y1, h, roof=TILE, door=None):
    """Plank walls, corner posts, a pitched roof with its ridge along x, and a door to seaward."""
    for z in range(1, h + 1):
        for y in range(y0, y1 + 1):
            for x in range(x0, x1 + 1):
                if x in (x0, x1) or y in (y0, y1):
                    col = PLANK[(x + z // 3) % 2] if y in (y0, y1) else PLANK[(y + z // 3) % 2]
                    if x in (x0, x1) and y in (y0, y1):
                        col = DARK
                    P.set(x, y, z, col)
    if door:
        for z in range(1, min(h, door[2] + 1)):
            for x in range(door[0], door[1] + 1):
                P.set(x, y1, z, DARK)
    mid, half = (y0 + y1) / 2, (y1 - y0) / 2
    for y in range(y0 - 1, y1 + 2):
        rz = h + 1 + int(round(max(0.0, half + 0.5 - abs(y - mid)) * 0.6))
        for x in range(x0 - 1, x1 + 2):
            P.set(x, y, rz, roof[(x // 2 + y) % 3] if abs(y - mid) > 0.6 else roof[2])
            if x in (x0 - 1, x1 + 1):
                for z in range(h + 1, rz):
                    P.set(x, y, z, PLANK[1])


def stone_block(P: Plot, x0, x1, y0, y1, z0, z1, crenels=True):
    for z in range(z0, z1 + 1):
        for y in range(y0, y1 + 1):
            for x in range(x0, x1 + 1):
                edge = x in (x0, x1) or y in (y0, y1)
                P.set(x, y, z, STONE[(x + y * 2 + z) % 3] if edge or z == z1 else STONE[0])
    if crenels:
        for y in range(y0, y1 + 1):
            for x in range(x0, x1 + 1):
                if (x in (x0, x1) or y in (y0, y1)) and (x + y) % 2 == 0:
                    P.set(x, y, z1 + 1, STONE[1])


def iron_door(P: Plot, x0, x1, y, h):
    for z in range(1, h + 1):
        for x in range(x0, x1 + 1):
            P.set(x, y, z, IRON)
    P.set((x0 + x1) // 2, y, max(1, h - 1), "#e8b84a")             # the lock


def crate(P: Plot, x, y, k=0):
    col = ["#b8894f", "#9c7040"][k % 2]
    z0 = 1 + 3 * k
    P.box(x, x + 2, y, y + 2, z0, z0 + 2, col)
    P.box(x, x + 2, y + 1, y + 1, z0 + 1, z0 + 1, DARK)


def barrel(P: Plot, x, y, h=4):
    for z in range(1, h + 1):
        for dy in (-1, 0, 1):
            for dx in (-1, 0, 1):
                if dx * dx + dy * dy <= 1:
                    P.set(x + dx, y + dy, z, DARK if z in (2, h) else PLANK[0])


def cannon(P: Plot, x, y, z=2, length=6):
    """A gun on its carriage, muzzle to seaward (+y)."""
    P.box(x - 1, x + 1, y - 2, y + 1, z - 1, z - 1, PLANK[2])                 # carriage
    P.set(x - 1, y - 1, z, PLANK[2]); P.set(x + 1, y - 1, z, PLANK[2])
    for i in range(length):
        P.set(x, y - 2 + i, z, IRON)
    P.set(x, y - 3, z, IRON)                                                  # the cascabel
    P.set(x, y - 2 + length - 1, z + (0), "#1c1d22")


def build_ground(seed: int = 5) -> Vol:
    """The yard: trampled earth round the buildings with the grass showing through at its ragged
    edges, a sandy path down to the jetty, palms, the flag. Where nothing is drawn the land shows."""
    rng = np.random.default_rng(seed)
    P = Plot("ground", 112, 68, 30)
    nz = noise2(128, seed + 1, ((6, 1.0), (14, 0.6), (30, 0.35)))
    dirt = [hexc(c) for c in ("#b29a6c", "#a68e60", "#bba476", "#9d8558")]
    for y in range(-63, 4):
        for x in range(-50, 51):
            dx, dy = max(0, abs(x) - 32), max(0, abs(y + 33) - 16)
            n = nz[(y + 64) % 128, (x + 56) % 128] - 0.5
            d = math.hypot(dx, dy) / 13 + n * 0.9
            wob = 1.2 * math.sin(y * 0.4) + 0.8 * math.sin(y * 0.13 + 1)
            path = abs(x - wob) <= 2.5 + n * 2 and y > -16
            r = rng.random()
            if path and d > 0.55:
                if r < 0.85:
                    P.set(x, y, 0, hexc(SAND[int(r * 3) % 3]) if r < 0.6 else dirt[2])
            elif d < 0.55 or (d < 0.85 and r < (0.85 - d) / 0.3):
                P.set(x, y, 0, dirt[int(rng.integers(0, 4))] if d < 0.45 or r < 0.5 else hexc(SAND[0]))
    # the flagpole, with a long pennant
    for z in range(1, 25):
        P.set(8, -5, z, "#4a3020")
    for i in range(1, 9):
        for z in range(22 - (i > 5), 25 - (i > 3)):
            P.set(8 + i, -5, z, "#f3e9cf" if (i + z) % 4 else "#2c2a30")
    for (cx, cy, k) in ((10, -2, 0), (13, -2, 0), (10, -2, 1)):
        crate(P, cx, cy, k)
    barrel(P, -8, -3)
    for (px, py) in ((-50, -46), (50, -22), (-49, -8), (47, -60)):
        P.palm(px, py, 8 + int(rng.integers(0, 5)), 1.5 + rng.random() * 2, rng)
    for (bx, by, br) in ((-46, -62, 2.5), (44, -6, 2), (-44, -28, 2)):
        bush(P.v, bx + P.ox, by + P.oy, 1, br, rng)
    return P.done()


def build_jetty() -> Vol:
    P = Plot("jetty", 14, 48, 8)
    for y in range(-6, 37):
        for x in range(-3, 4):
            P.set(x, y, 2, PLANK[(y // 2) % 2] if x not in (-3, 3) else PLANK[2])
        if y % 6 == 2:
            for z in range(0, 2):
                P.set(-3, y, z, DARK)
                P.set(3, y, z, DARK)
            P.set(-3, y, 3, PLANK[2])
            P.set(3, y, 3, PLANK[2])
    P.box(-1, 1, 34, 35, 3, 3, DARK)                                # a bollard at the end
    P.set(3, 35, 4, IRON)
    P.set(3, 35, 5, "#ffe08a")                                      # the lantern
    return P.done()


def build_warehouse(level: int) -> Vol:
    P = Plot("warehouse", 36, 36, 20)
    if level == 0:
        # a timber shed with a lean-to roof
        x0, x1, y0, y1 = -25, -11, -40, -30
        for z in range(1, 7):
            for y in range(y0, y1 + 1):
                for x in range(x0, x1 + 1):
                    if x in (x0, x1) or y in (y0, y1):
                        P.set(x, y, z, DARK if x in (x0, x1) and y in (y0, y1) else PLANK[(x + y + z // 3) % 2])
        for y in range(y0 - 1, y1 + 2):
            rz = 8 - int((y - y0 + 1) * 2 / (y1 - y0 + 2))
            for x in range(x0 - 1, x1 + 2):
                P.set(x, y, rz, PLANK[2] if x % 3 else PLANK[0])
            for z in range(7, rz):
                P.set(x0, y, z, PLANK[1]); P.set(x1, y, z, PLANK[1])
        for z in range(1, 5):
            for x in range(-20, -16):
                P.set(x, y1, z, DARK)
        crate(P, -13, -27); barrel(P, -23, -26)
    elif level == 1:
        timber_house(P, -28, -9, -41, -26, 8, door=(-21, -15, 6))
        crate(P, -11, -23); crate(P, -8, -23); crate(P, -11, -23, 1); barrel(P, -25, -22); barrel(P, -27, -20)
    else:
        timber_house(P, -34, -13, -49, -33, 9, door=(-27, -20, 7))
        # a lean-to store against its front
        for z in range(1, 6):
            for y in range(-31, -21):
                for x in (-34, -25):
                    P.set(x, y, z, PLANK[(y + z) % 2])
            for x in range(-34, -24):
                P.set(x, -22, z, PLANK[(x + z) % 2] if not (-31 <= x <= -28 and z < 5) else DARK)
        for y in range(-32, -20):
            for x in range(-35, -23):
                P.set(x, y, 7 - (y + 32) // 6, TILE[(x + y) % 3])
        # the crane: a post, a jib out to seaward, a fall with a crate on it
        for z in range(1, 19):
            P.set(-9, -26, z, PLANK[2]); P.set(-8, -26, z, PLANK[2])
        for i in range(0, 10):
            P.set(-9, -26 + i, 18 - i // 4, PLANK[0])
        for z in range(9, 16):
            P.set(-9, -17, z, DARK)
        crate(P, -10, -18, 2)
        for (cx, cy, k) in ((-20, -20, 0), (-17, -20, 0), (-20, -20, 1), (-6, -21, 0)):
            crate(P, cx, cy, k)
        for (bx, by) in ((-14, -24), (-14, -21), (-3, -30)):
            barrel(P, bx, by)
    return P.done()


def build_strongroom(level: int) -> Vol:
    P = Plot("strongroom", 24, 24, 34)
    if level == 0:
        stone_block(P, 14, 24, -38, -28, 1, 7)
        iron_door(P, 18, 20, -28, 4)
    elif level == 1:
        x0, x1, y0, y1 = 12, 26, -40, -27
        stone_block(P, x0, x1, y0, y1, 1, 7, crenels=False)
        # a barrel vault along y, and buttresses at the corners
        cx = (x0 + x1) / 2
        for y in range(y0, y1 + 1):
            for x in range(x0, x1 + 1):
                top = 8 + int(round(3.5 * math.sqrt(max(0.0, 1 - ((x - cx) / ((x1 - x0) / 2 + 0.5)) ** 2))))
                for z in range(8, top + 1):
                    P.set(x, y, z, STONE[2] if z == top else STONE[(x + y) % 2])
        for (bx, by) in ((x0 - 1, y0), (x1 + 1, y0), (x0 - 1, y1), (x1 + 1, y1)):
            P.box(bx, bx, by, by, 1, 5, STONE[0])
        iron_door(P, 17, 21, y1, 5)
    else:
        stone_block(P, 13, 25, -39, -27, 1, 20)
        for z in (8, 14):
            for x in (16, 22):
                P.set(x, -27, z, IRON); P.set(x, -27, z + 1, IRON)
            P.set(13, -33, z, IRON); P.set(25, -33, z, IRON)
        P.box(12, 26, -40, -26, 17, 17, STONE[1])                    # a string course under the battlements
        iron_door(P, 17, 21, -27, 5)
        for z in range(22, 28):
            P.set(19, -33, z, "#4a3020")
        for i in range(1, 5):
            for z in range(25, 28):
                P.set(19 + i, -33, z, "#e8b84a" if z != 26 else "#c9962e")
    return P.done()


def build_palisade(level: int) -> Vol:
    P = Plot("palisade", 86, 52, 16)
    x0, x1, y0, y1 = -38, 38, -54, -12
    ring = [(x, y0) for x in range(x0, x1 + 1)] + [(x, y1) for x in range(x0, x1 + 1) if abs(x) > 4]
    ring += [(x0, y) for y in range(y0 + 1, y1)] + [(x1, y) for y in range(y0 + 1, y1)]
    if level == 1:
        for (x, y) in ring:
            h = 7 + (x + y) % 2
            for z in range(1, h + 1):
                P.set(x, y, z, TRUNK[(x + y) % 2] if z < h else PLANK[2])
        for gx in (-5, 5):
            for z in range(1, 11):
                P.set(gx, y1, z, DARK)
        for x in range(-5, 6):
            P.set(x, y1, 10, PLANK[2])
    else:
        for (x, y) in ring:
            for t in (0, 1):
                xx, yy = (x + (t if x == x0 else -t if x == x1 else 0), y + (t if y == y0 else -t if y == y1 else 0))
                for z in range(1, 7):
                    P.set(xx, yy, z, STONE[(xx + yy * 2 + z) % 3])
            if (x + y) % 2 == 0:
                P.set(x, y, 7, STONE[1])
        for (cx, cy) in ((x0, y0), (x1, y0), (x0, y1), (x1, y1)):
            stone_block(P, cx - 3, cx + 3, cy - 3, cy + 3, 1, 9)
        for gx in (-8, 5):
            stone_block(P, gx, gx + 3, y1 - 2, y1 + 1, 1, 10)
        for x in range(-5, 6):
            for z in (9, 10):
                P.set(x, y1, z, STONE[2]); P.set(x, y1 - 1, z, STONE[1])
        for x in range(-4, 5):
            P.set(x, y1, 8, IRON if x % 2 == 0 else STONE[0])        # the portcullis, up
    return P.done()


def build_gate(level: int) -> Vol:
    """The walls as they stand inside a cove: a gatehouse on the path up from the anchorage, with a
    stretch of wall either side. 28 x 16 art px (src/sim/hideout.js FOOT), gate to +y."""
    P = Plot("origin", 30, 18, 16)
    if level == 1:
        # log towers and a timber gate, palisade stakes either side
        for x in range(-14, 15):
            if abs(x) <= 6:
                continue
            for y in (3, 4):
                h = 7 + (x + y) % 2
                for z in range(1, h + 1):
                    P.set(x, y, z, TRUNK[(x + y) % 2] if z < h else PLANK[2])
        for tx in (-6, 4):
            P.box(tx, tx + 2, -1, 5, 1, 11, TRUNK[0])
            P.box(tx - 1, tx + 3, -2, 6, 12, 12, PLANK[2])
            for (x, y) in ((tx - 1, -2), (tx + 3, -2), (tx - 1, 6), (tx + 3, 6)):
                P.set(x, y, 13, PLANK[1])
        for x in range(-3, 4):
            for z in range(1, 9):
                P.set(x, 4, z, PLANK[(x + z // 3) % 2] if z < 8 else DARK)
        for x in range(-6, 7):
            P.set(x, 4, 10, PLANK[2]); P.set(x, 3, 10, PLANK[2])
        for x in (-5, -4, 5, 6):                                         # a walkway behind the stakes
            P.set(x, 1, 6, PLANK[1])
    else:
        for x in range(-14, 15):
            for y in (2, 3, 4):
                for z in range(1, 7):
                    P.set(x, y, z, STONE[(x + y * 2 + z) % 3])
            if (x + 4) % 2 == 0:
                P.set(x, 4, 7, STONE[1])
        stone_block(P, -8, -3, -4, 6, 1, 11)
        stone_block(P, 3, 8, -4, 6, 1, 11)
        for x in range(-3, 4):
            for z in (9, 10, 11):
                P.set(x, 6, z, STONE[2]); P.set(x, 5, z, STONE[1])
        for x in range(-2, 3):                                           # the portcullis, up, and the arch's shadow
            P.set(x, 5, 8, IRON if x % 2 == 0 else STONE[0])
            for z in range(1, 8):
                P.set(x, 2, z, DARK)
        for z in range(12, 16):                                          # a flag on the left tower
            P.set(-6, 0, z, DARK)
        for i in range(1, 4):
            for z in range(14, 16):
                P.set(-6 + i, 0, z, "#e8b84a" if z == 15 else "#c9962e")
    return P.done()


def build_battery(level: int) -> Vol:
    P = Plot("battery", 26, 22, 12)
    if level == 0:
        P.box(23, 35, -5, 4, 1, 1, PLANK[1])
        cannon(P, 29, 0, 3)
        for gx in (24, 26, 32, 34):                                  # gabions: baskets of earth
            for z in range(1, 5):
                for dy in (-1, 0, 1):
                    for dx in (-1, 0, 1):
                        if dx * dx + dy * dy <= 1:
                            P.set(gx + dx, 7 + dy, z, "#8a6a3e" if (z + dx) % 2 else "#6f5330")
    elif level == 1:
        # an earthwork with two embrasures
        for y in range(3, 10):
            h = 5 - abs(y - 6)
            for x in range(18, 41):
                if abs(x - 24) <= 1 or abs(x - 34) <= 1:
                    h2 = 1
                else:
                    h2 = h
                for z in range(1, h2 + 1):
                    P.set(x, y, z, EARTH[(x + y + z) % 3] if z < h2 else hexc(GRASS[1]))
        P.box(19, 39, -6, 2, 1, 1, PLANK[1])
        cannon(P, 24, 0, 3); cannon(P, 34, 0, 3)
        barrel(P, 29, -4, 3)
    else:
        # a stone redoubt for four guns, with its magazine behind
        for y in range(4, 8):
            for x in range(17, 42):
                emb = any(abs(x - g) <= 1 for g in (20, 26, 32, 38))
                for z in range(1, (2 if emb else 5) + 1):
                    P.set(x, y, z, STONE[(x + y + z) % 3])
        for x in (17, 41):
            for y in range(-6, 4):
                for z in range(1, 5):
                    P.set(x, y, z, STONE[(y + z) % 3])
        P.box(18, 40, -6, 3, 1, 1, STONE[0])
        for g in (20, 26, 32, 38):
            cannon(P, g, 0, 3)
        stone_block(P, 26, 32, -10, -7, 1, 4, crenels=False)
        for x in range(25, 34):
            for y in range(-11, -5):
                P.set(x, y, 5, TILE[(x + y) % 3])
    return P.done()


def build_slipway(level: int) -> Vol:
    P = Plot("slipway", 22, 34, 14)
    if level == 1:
        # a careening beach: a capstan, posts with tackle, timber and tar
        for z in range(1, 5):
            for dy in (-1, 0, 1):
                for dx in (-1, 0, 1):
                    if dx * dx + dy * dy <= 1:
                        P.set(-27 + dx, -9 + dy, z, PLANK[0])
        for d in range(-3, 4):
            P.set(-27 + d, -9, 4, PLANK[2]); P.set(-27, -9 + d, 4, PLANK[2])
        for (px, py) in ((-32, 6), (-22, 6)):
            for z in range(1, 9):
                P.set(px, py, z, DARK)
            P.set(px, py + 1, 7, IRON)
        for k in range(3):
            for y in range(-8, 0):
                P.set(-34 + k, y, 1, RAW[k % 2]); P.set(-34 + k, y, 2, RAW[(k + 1) % 2] if k < 2 else RAW[0])
        barrel(P, -20, -10, 3)
        P.box(-21, -19, -5, -3, 1, 2, IRON)                          # the pitch kettle
    elif level == 2:
        # a slipway running down into the water, a hull in frame on it, and a shed
        for y in range(-12, 15):
            z = max(0, int(round(3 - 3 * (y + 12) / 26)))
            for x in range(-31, -22):
                P.set(x, y, z, PLANK[(y // 2) % 2] if x not in (-31, -23) else PLANK[2])
            if y % 4 == 0:
                for x in range(-32, -21):
                    P.set(x, y, max(0, z - 1), DARK)
        for y in range(-7, 11):
            base = max(0, int(round(3 - 3 * (y + 12) / 26))) + 1
            P.set(-27, y, base, PLANK[2])                            # the keel
            if y % 3 == 0:
                half = 4 - abs(y - 2) // 4
                for dx in range(-half, half + 1):
                    rz = base + int(round((abs(dx) / max(1, half)) ** 2 * 6))
                    P.set(-27 + dx, y, rz, RAW[0])
                for z in range(base, base + 7):
                    P.set(-27 - half, y, z, RAW[1]); P.set(-27 + half, y, z, RAW[1])
        for y in range(-7, 11):
            P.set(-27, y, 1 + max(0, int(round(3 - 3 * (y + 12) / 26))) + 6, RAW[1] if y % 2 else RAW[0])
        for (px, py) in ((-36, -15), (-19, -15), (-36, -11), (-19, -11)):
            for z in range(1, 8):
                P.set(px, py, z, DARK)
        for y in range(-16, -9):
            for x in range(-37, -17):
                P.set(x, y, 8, PLANK[(x + y) % 2])
    return P.done()


def build_scaffold() -> Vol:
    """Work in hand: poles, ledgers, a ladder and a pile of fresh timber, shown on a plot being built."""
    P = Plot("ground", 22, 20, 18)
    ox, oy = 0, -30                                                  # drawn about the plot's centre
    for (x, y) in ((-8, -7), (8, -7), (-8, 7), (8, 7), (0, -7), (0, 7)):
        for z in range(1, 19):
            P.set(ox + x, oy + y, z, RAW[1])
    for z in (6, 12, 18):
        for x in range(-8, 9):
            P.set(ox + x, oy - 7, z, RAW[0]); P.set(ox + x, oy + 7, z, RAW[0])
        for y in range(-7, 8):
            P.set(ox - 8, oy + y, z, RAW[0]); P.set(ox + 8, oy + y, z, RAW[0])
    for x in range(-8, 9):
        for y in (6, 7, 8):
            P.set(ox + x, oy + y, 11, PLANK[1] if x % 3 else PLANK[2])
    for z in range(1, 12):                                           # a ladder
        P.set(ox + 10, oy + 8, z, RAW[1]); P.set(ox + 10, oy + 6, z, RAW[1])
        if z % 2 == 0:
            P.set(ox + 10, oy + 7, z, RAW[0])
    for k in range(3):
        for x in range(-6, 5):
            P.set(ox + x, oy + 9 - k % 2, 1 + k, RAW[k % 2])
    return P.done()


def cove_items() -> dict[str, Vol]:
    items = {"cove_ground": build_ground(), "cove_jetty": build_jetty(), "cove_scaffold": build_scaffold()}
    for lv in range(3):
        items[f"cove_warehouse_{lv}"] = build_warehouse(lv)
        items[f"cove_strongroom_{lv}"] = build_strongroom(lv)
        items[f"cove_battery_{lv}"] = build_battery(lv)
    for lv in (1, 2):
        items[f"cove_palisade_{lv}"] = build_palisade(lv)
        items[f"cove_slipway_{lv}"] = build_slipway(lv)
        items[f"cove_gate_{lv}"] = build_gate(lv)
    return items


# --------------------------------------------------------------------------
# What stands ashore on the voyage maps (src/sim/maps.js): castles, forts and
# outposts in the stone of their part of the world, and the houses of its
# villages. None is one block: each is a piece (a length of wall, a tower, a
# gate, a keep, a house, a well) that the game sets down where it belongs
# (src/client/sites.js), at the height of the ground under it, so walls step
# up a hillside and no two forts are laid out alike. Every piece stands on a
# footing FOOT voxels deep, of which the game shows as much as the fall of the
# ground under it needs. Fortifications and houses come again as ruins, for
# once they have been stormed or burned. Outward (seaward, for a gate) is +y.
# Drawn as the ships are, two voxels to an art px.
# --------------------------------------------------------------------------

PR = 2                       # voxels to an art px
FOOT = 10                    # voxels of footing under the floor: keep in step with FOOT in src/client/sites.js (art px there)

WALLS = {
    # stone: grey ashlar under slate, with copper-green spires (the Sound, Gibraltar's Rock)
    "stone": dict(wall=["#8c8578", "#a39c8d", "#b9b2a2"], roof=["#4a505c", "#5a6170", "#3c414b"], spire=["#5f9e8a", "#73b19b", "#4d8573"],
                  flag=["#b8402f", "#8a2a22"], top="cone"),
    # sand: limestone and whitewash under flat roofs (the Mediterranean)
    "sand": dict(wall=["#cbb68c", "#dac69c", "#e8d6ae"], roof=["#b8a27a", "#c8b28a", "#a8926a"], spire=["#3b74b8", "#2f5f9e", "#4a86c8"],
                 flag=["#e8b84a", "#c9962e"], top="flat"),
    # laterite: red-brown blocks of the tropics, thatch over the towers (Malacca, Madagascar)
    "laterite": dict(wall=["#93553a", "#a86646", "#ba7653"], roof=["#c4a564", "#b39454", "#a18446"], spire=["#c4a564", "#b39454", "#a18446"],
                     flag=["#e4ddcc", "#c9bfa8"], top="thatch"),
    # brick: grey brick under dark curved tile (the coast of China)
    "brick": dict(wall=["#6c737c", "#7c838d", "#8d949e"], roof=["#3a3f45", "#4a5057", "#2c3035"], spire=["#a03028", "#b8402f", "#8a2a22"],
                  flag=["#e8b84a", "#a03028"], top="curved"),
}
WHITE = ["#e4ddcc", "#d6cebb", "#ece6d8"]   # whitewash, a shade under white so the light still models it
ROOF = ["#c9bfa8", "#bdb39b", "#d2c8b2"]    # a flat roof: lime plaster gone gray
THATCH = ["#c8aa6a", "#b89a5a", "#a88a4a"]
WOVEN = ["#a07a48", "#8a6a3e", "#b08a56"]
CHAR = ["#2e2a26", "#3d3833", "#4e4842"]
BLUE = ["#2f5f9e", "#3b74b8", "#27528a"]
GREYBRICK = ["#6c737c", "#7c838d", "#8d949e"]
DARKTILE = ["#3a3f45", "#4a5057", "#2c3035"]
RED = "#a03028"
LIT = "#ffe08a"              # a window with a lamp behind it (the stack shader keeps this yellow lit)
CANVAS = ["#d8cdb0", "#c8bc9c", "#e6dcc2"]


def _hash3(a, b, c):
    h = (np.asarray(a).astype(np.int64) * 73856093) ^ (np.asarray(b).astype(np.int64) * 19349663) ^ (np.asarray(c).astype(np.int64) * 83492791)
    h = (h ^ (h >> 13)) * 1274126177
    return ((h >> 8) & 1023).astype(np.float32) / 1023.0


def _rgb(cols):
    return np.array([hexc(c) if isinstance(c, str) else c for c in cols], np.float32)


def _pick(w, k):
    return w[np.minimum(len(w) - 1, (k * len(w)).astype(int))]


def m_flat(col, grain=0.06):
    """One color with a little grain."""
    c = np.array(hexc(col) if isinstance(col, str) else col, np.float32)
    return lambda X, Y, Z: c * (1 - grain / 2 + grain * _hash3(X, Y, Z))[..., None]


def m_mix(cols, grain=0.06, size=1):
    """A few shades in flecks size voxels across: plaster, earth, canvas."""
    w = _rgb(cols)
    return lambda X, Y, Z: _pick(w, _hash3(X // size, Y // size, Z // size)) * (1 - grain / 2 + grain * _hash3(X, Y, Z + 9))[..., None]


def m_stone(cols, course=3, block=6, k=1.0):
    """Coursed masonry: each block its own shade, the joints a little darker and staggered from course to course."""
    w = _rgb(cols)

    def f(X, Y, Z):
        c = Z // course
        run = X + Y + (c % 2) * (block // 2)
        rgb = _pick(w, _hash3(c, run // block, c * 0 + 7))
        s = 0.96 + 0.07 * _hash3(X, Y, Z)
        s = np.where((Z % course == 0) | (run % block == 0), s * 0.87, s)
        return rgb * (s * k)[..., None]
    return f


def m_tile(cols, axis="x"):
    """Roof tiles: courses down the slope, the tiles of each a shade apart."""
    w = _rgb(cols)

    def f(X, Y, Z):
        along = X if axis == "x" else Y
        rgb = _pick(w, _hash3((along + (Z % 2)) // 2, Z, Z * 0 + 3))
        return rgb * np.where(Z % 2 == 0, 1.0, 0.85)[..., None]
    return f


def m_thatch(cols, axis="x"):
    """Thatch: streaks running down the slope, ragged at the ends."""
    w = _rgb(cols)

    def f(X, Y, Z):
        along = X if axis == "x" else Y
        rgb = _pick(w, _hash3(along, Z // 3, Z * 0 + 5))
        return rgb * (0.93 + 0.12 * _hash3(along, Z * 0, Z * 0 + 6))[..., None]
    return f


def m_wood(cols, upright=True, board=2):
    """Boards: upright (a palisade, a door) or laid along (clapboard, a deck), each its own shade, a dark seam between."""
    w = _rgb(cols)

    def f(X, Y, Z):
        u = (X + Y) if upright else Z
        rgb = _pick(w, _hash3(u // board, (Z * 0 if upright else (X + Y) // 7), Z * 0 + 11))
        s = np.where(u % board == 0, 0.86, 1.0) * (0.96 + 0.07 * _hash3(X, Y, Z))
        return rgb * s[..., None]
    return f


def m_frame(plaster, beam=DARK, post=6, rail=8):
    """Half-timbering: plaster between dark posts and rails, with a brace here and there."""
    w, b = _rgb(plaster), np.array(hexc(beam), np.float32)

    def f(X, Y, Z):
        u = X + Y
        on = (u % post == 0) | (Z % rail == 0) | ((((u % post) == (Z % rail)) | ((u % post) == post - (Z % rail))) & (_hash3(u // post, Z // rail, Z * 0 + 2) < 0.3))
        rgb = _pick(w, _hash3(X // 2, Y // 2, Z // 2)) * (0.97 + 0.05 * _hash3(X, Y, Z))[..., None]
        return np.where(on[..., None], b * (0.92 + 0.14 * _hash3(X, Y, Z))[..., None], rgb)
    return f


def m_weave(cols):
    """Woven palm matting."""
    w = _rgb(cols)
    return lambda X, Y, Z: _pick(w, _hash3((X + Y) // 2, Z // 2, Z * 0 + 4)) * np.where(((X + Y) // 2 + Z // 2) % 2 == 0, 1.0, 0.86)[..., None]


class Part:
    """A piece drawn about its own centre, floor at z 0, on FOOT voxels of footing below it."""

    def __init__(self, W, L, H, foot=FOOT):
        self.v = Vol(W, L, H + foot)
        self.v.res = PR
        self.ox, self.oy, self.f = W // 2, L // 2, foot

    def _clip(self, x0, x1, y0, y1, z0, z1):
        x0, x1 = max(int(x0), -self.ox), min(int(x1), self.v.W - 1 - self.ox)
        y0, y1 = max(int(y0), -self.oy), min(int(y1), self.v.L - 1 - self.oy)
        z0, z1 = max(int(z0), -self.f), min(int(z1), self.v.H - 1 - self.f)
        if x0 > x1 or y0 > y1 or z0 > z1:
            return None
        Z, Y, X = np.meshgrid(np.arange(z0, z1 + 1), np.arange(y0, y1 + 1), np.arange(x0, x1 + 1), indexing="ij")
        sl = (slice(z0 + self.f, z1 + self.f + 1), slice(y0 + self.oy, y1 + self.oy + 1), slice(x0 + self.ox, x1 + self.ox + 1))
        return X, Y, Z, sl

    def put(self, x0, x1, y0, y1, z0, z1, col, where=None, only=None):
        """Fill a box (or where(X, Y, Z) of it) with a color or a material; only: 'empty' or 'solid' voxels alone."""
        g = self._clip(x0, x1, y0, y1, z0, z1)
        if g is None:
            return
        X, Y, Z, sl = g
        m = np.ones(X.shape, bool) if where is None else np.broadcast_to(where(X, Y, Z), X.shape).copy()
        a = self.v.a[sl]
        if only == "empty":
            m &= a[..., 3] == 0
        elif only == "solid":
            m &= a[..., 3] > 0
        if not m.any():
            return
        if callable(col):
            rgb = np.broadcast_to(col(X, Y, Z), X.shape + (3,))
        else:
            rgb = np.broadcast_to(np.array(hexc(col) if isinstance(col, str) else col, np.float32), X.shape + (3,))
        a[m, :3] = np.clip(rgb[m], 0, 255).astype(np.uint8)
        a[m, 3] = 255

    def cut(self, x0, x1, y0, y1, z0, z1, where=None):
        g = self._clip(x0, x1, y0, y1, z0, z1)
        if g is None:
            return
        X, Y, Z, sl = g
        m = np.ones(X.shape, bool) if where is None else np.broadcast_to(where(X, Y, Z), X.shape)
        self.v.a[sl][m] = 0

    def done(self) -> Vol:
        return self.v.trimmed()


def disc(cx, cy, r):
    return lambda X, Y, Z: (X - cx) ** 2 + (Y - cy) ** 2 <= r * r + r * 0.6


def footing(P, x0, x1, y0, y1, mat, where=None):
    """What a piece stands on: its walls carried down into the ground, a voxel wider all round, darker toward the bottom."""
    P.put(x0 - 1, x1 + 1, y0 - 1, y1 + 1, -P.f, -1, lambda X, Y, Z: mat(X, Y, Z) * np.clip(0.9 + Z * 0.012, 0.7, 0.9)[..., None], where)


def gable(P, x0, x1, y0, y1, z0, pitch, axis, roofc, wallc, over=1, thick=2, bow=0.0):
    """A pitched roof on a box, its ridge along axis, the gable ends walled up under it. bow: eaves that curve up."""
    half = ((y1 - y0) if axis == "x" else (x1 - x0)) / 2 + over
    mid = ((y0 + y1) if axis == "x" else (x0 + x1)) / 2
    a0, a1 = (x0 - over, x1 + over) if axis == "x" else (y0 - over, y1 + over)

    def top(X, Y):
        d = np.abs((Y if axis == "x" else X) - mid)
        t = z0 + np.floor((half - over - d) * pitch)
        if bow:
            end = np.minimum((X if axis == "x" else Y) - a0, a1 - (X if axis == "x" else Y))
            t = t + np.floor(np.clip(bow - end, 0, bow) * np.clip(d / half, 0, 1)) + np.floor(np.clip(d / half - 0.75, 0, 1) * bow * 2)
        return t
    zt = int(z0 + (half - over) * pitch + bow + 2)
    P.put(x0, x1, y0, y1, z0, zt, wallc, lambda X, Y, Z: Z <= top(X, Y) - thick)
    P.put(x0 - over, x1 + over, y0 - over, y1 + over, z0 - int(over * pitch) - thick - 1, zt, roofc,
          lambda X, Y, Z: (Z <= top(X, Y)) & (Z > top(X, Y) - thick))
    return zt


def hip(P, x0, x1, y0, y1, z0, pitch, roofc, over=1, thick=2, cap=None):
    """A roof sloping in from all four sides."""
    def top(X, Y):
        return z0 + np.floor(np.minimum(np.minimum(X - x0, x1 - X), np.minimum(Y - y0, y1 - Y)) * pitch)
    zt = int(z0 + min(x1 - x0, y1 - y0) / 2 * pitch + 2)
    if cap is not None:
        zt = min(zt, z0 + cap)
    P.put(x0 - over, x1 + over, y0 - over, y1 + over, z0 - int(over * pitch) - thick - 1, zt, roofc,
          lambda X, Y, Z: (Z <= np.minimum(top(X, Y), zt)) & (Z > np.minimum(top(X, Y), zt) - thick))
    return zt


def cone(P, cx, cy, r, z0, pitch, roofc, cap=None):
    """A conical roof on a round tower."""
    def top(X, Y):
        return z0 + np.floor((r - np.hypot(X - cx, Y - cy)) * pitch)
    P.put(cx - r - 1, cx + r + 1, cy - r - 1, cy + r + 1, z0, z0 + int(r * pitch) + 1, roofc,
          lambda X, Y, Z: (np.hypot(X - cx, Y - cy) <= r + 0.3) & (Z <= top(X, Y)))
    if cap:
        P.put(cx, cx, cy, cy, z0 + int(r * pitch), z0 + int(r * pitch) + 3, cap)


def crenels(P, x0, x1, y0, y1, z0, mat, h=3, sides="nsew", every=5, gap=2):
    """Merlons round the top of a wall (those sides of it), a gap between each."""
    for s in sides:
        if s in "ns":
            y = y1 if s == "s" else y0
            P.put(x0, x1, y, y, z0, z0 + h - 1, mat, lambda X, Y, Z: (X - x0) % every < every - gap)
            P.put(x0, x1, y, y, z0, z0, mat)
        else:
            x = x1 if s == "e" else x0
            P.put(x, x, y0, y1, z0, z0 + h - 1, mat, lambda X, Y, Z: (Y - y0) % every < every - gap)
            P.put(x, x, y0, y1, z0, z0, mat)


def ring_crenels(P, cx, cy, r, z0, mat, h=3):
    """Merlons round the top of a round tower."""
    def w(X, Y, Z):
        d = np.hypot(X - cx, Y - cy)
        a = np.floor((np.arctan2(Y - cy, X - cx) + math.pi) / (2 * math.pi) * max(6, int(r * 1.3)) * 2)
        return (d <= r + 0.4) & (d > r - 1.3) & ((a % 2 == 0) | (Z == z0))
    P.put(cx - r - 1, cx + r + 1, cy - r - 1, cy + r + 1, z0, z0 + h - 1, mat, w)


def piece_gun(P, x, y, z, dx, dy):
    """A gun on its carriage, pointing along (dx, dy)."""
    px, py = -dy, dx
    for i in range(-2, 2):                                   # the carriage: two cheeks and its trucks
        for s in (-1, 1):
            P.put(x + dx * i + px * s, x + dx * i + px * s, y + dy * i + py * s, y + dy * i + py * s, z, z + 1, PLANK[2] if i % 2 else PLANK[0])
    for i in range(-2, 6):                                   # the barrel, swelling at the breech
        P.put(x + dx * i, x + dx * i, y + dy * i, y + dy * i, z + 2, z + 2, IRON if i != 5 else "#15161a")
    P.put(x - dx, x - dx, y - dy, y - dy, z + 3, z + 3, "#3a3d46")


def banner(P, x, y, z, h, cols, dx=1, dy=0):
    """A flagstaff and its flag, flying out along (dx, dy)."""
    P.put(x, x, y, y, z, z + h, DARK)
    P.put(x, x, y, y, z + h + 1, z + h + 1, "#e8b84a")
    for i in range(1, 8):
        drop = i // 3
        P.put(x + dx * i, x + dx * i, y + dy * i, y + dy * i, z + h - 4 - drop, z + h - drop, cols[0] if (i // 2) % 2 == 0 else cols[1])


def slit(P, x, y, z, lit=False, h=3):
    """An arrow slit, or a narrow window with a lamp behind it."""
    P.put(x, x, y, y, z, z + h - 1, LIT if lit else "#1e1a1c", only="solid")


def roof_of(P, pal, x0, x1, y0, y1, z0, axis="x", big=False):
    """A building's roof in the manner of its part of the world."""
    wallc = m_stone(pal["wall"])
    kind = pal["top"]
    if kind == "flat":
        P.put(x0, x1, y0, y1, z0, z0, m_mix(ROOF, size=2))
        crenels(P, x0, x1, y0, y1, z0 + 1, wallc, h=2)
        return z0 + 2
    if kind == "thatch":
        return gable(P, x0, x1, y0, y1, z0, 1.1, axis, m_thatch(pal["roof"], axis), wallc, over=2, thick=3)
    if kind == "curved":
        return gable(P, x0, x1, y0, y1, z0, 0.7, axis, m_tile(pal["roof"], axis), wallc, over=3, thick=2, bow=3)
    return gable(P, x0, x1, y0, y1, z0, 1.0 if big else 0.9, axis, m_tile(pal["roof"], axis), wallc, over=1)


# ---- fortifications ------------------------------------------------------

def build_wall(style: str, kind: str = "wall", gun: bool = False) -> Vol:
    """
    A length of wall, 10 art px of it along x (the game laps each over the next), its outer face to +y.
    wall: a castle's curtain, tall and thin, a walk behind its battlements. rampart: a fort's, low and thick,
    its outer face leaning back, earth on top behind a parapet cut for guns.
    """
    pal = WALLS[style]
    st = m_stone(pal["wall"])
    if kind == "wall":
        P = Part(20, 12, 30)
        footing(P, -10, 9, -4, 3, st)
        P.put(-10, 9, -4, 3, 0, 21, st)
        P.put(-10, 9, -4, 3, 0, 1, lambda X, Y, Z: st(X, Y, Z) * 0.86)                       # damp at the foot
        P.put(-10, 9, 4, 4, 17, 21, st, lambda X, Y, Z: (Z >= 20) | ((X + 100) % 5 < 2))       # corbels under the battlements
        P.put(-10, 9, -3, 2, 21, 21, m_mix(pal["wall"][1:], size=2))                            # the wall walk
        crenels(P, -10, 9, 4, 4, 22, st, h=4, sides="s")
        P.put(-10, 9, -4, -4, 22, 22, st)                                                       # a curb on the inner side
        for x in (-6, 4):
            slit(P, x, 3, 9, h=4)
    else:
        P = Part(20, 18, 22)
        lean = lambda X, Y, Z: Y <= 7 - Z // 4                                                   # the outer face leans back
        footing(P, -10, 9, -7, 7, st)
        P.put(-10, 9, -7, 8, 0, 13, st, lean)
        P.put(-10, 9, -7, 8, 0, 1, lambda X, Y, Z: st(X, Y, Z) * 0.86, lean)
        P.put(-10, 9, 3, 4, 13, 13, st)
        P.put(-10, 9, -6, 2, 13, 13, m_mix(EARTH, size=2))                                      # the terreplein: beaten earth
        P.put(-10, 9, -6, 2, 13, 13, m_mix(GRASS[1:3], size=2), lambda X, Y, Z: _hash3(X // 3, Y // 3, Z) < 0.3)
        P.put(-10, 9, -7, -7, 13, 14, st)
        P.put(-10, 9, 3, 4, 14, 17, st, lambda X, Y, Z: (Z <= 14) | (np.abs(X) > 2))            # the parapet, an embrasure in the middle
        P.put(-10, 9, 3, 4, 17, 17, lambda X, Y, Z: st(X, Y, Z) * 1.06, lambda X, Y, Z: np.abs(X) > 2)
        if gun:
            piece_gun(P, 0, 0, 14, 0, 1)
            P.put(-5, -4, -3, -2, 14, 15, IRON)                                                 # shot piled by the gun
            P.put(4, 6, -4, -2, 14, 16, m_wood(PLANK, False))                                   # and a cask of powder
    return P.done()


def build_tower(style: str, k: int) -> Vol:
    """A corner tower: 0 round, under a roof where they build them so; 1 square and open-topped, a gun on it."""
    pal = WALLS[style]
    st = m_stone(pal["wall"])
    if k == 0:
        r, h = 11, 34
        P = Part(30, 30, 60)
        footing(P, -r, r, -r, r, st, disc(0, 0, r + 1))
        P.put(-r, r, -r, r, 0, h, st, disc(0, 0, r))
        P.put(-r, r, -r, r, 0, 1, lambda X, Y, Z: st(X, Y, Z) * 0.86, disc(0, 0, r))
        P.put(-r - 1, r + 1, -r - 1, r + 1, h - 3, h, st, disc(0, 0, r + 1))                    # the head swells out on corbels
        P.put(-r, r, -r, r, h, h, m_mix(pal["wall"][1:], size=2), disc(0, 0, r))
        ring_crenels(P, 0, 0, r + 1, h + 1, st, 4)
        for (x, y) in ((0, r), (r, 0), (-r, 0), (0, -r)):
            slit(P, x, y, 12, h=4)
            slit(P, x, y, 24, lit=(x > 0), h=3)
        if pal["top"] == "cone":
            cone(P, 0, 0, r - 2, h + 1, 1.5, m_tile(pal["roof"]), pal["spire"][0])
        elif pal["top"] == "thatch":
            cone(P, 0, 0, r, h + 3, 1.1, m_thatch(pal["roof"]))
            for a in range(8):
                x, y = round(math.cos(a * math.pi / 4) * (r - 1)), round(math.sin(a * math.pi / 4) * (r - 1))
                P.put(x, x, y, y, h + 1, h + 3, TRUNK[0])
        elif pal["top"] == "curved":
            hip(P, -r + 2, r - 2, -r + 2, r - 2, h + 4, 0.8, m_tile(pal["roof"]), over=4)
            for (x, y) in ((-r + 3, -r + 3), (r - 3, -r + 3), (-r + 3, r - 3), (r - 3, r - 3)):
                P.put(x, x, y, y, h + 1, h + 4, RED)
        else:
            banner(P, 0, 0, h + 1, 12, pal["flag"])
    else:
        r, h = 10, 28
        P = Part(28, 28, 48)
        footing(P, -r, r, -r, r, st)
        P.put(-r, r, -r, r, 0, h, st)
        P.put(-r, r, -r, r, 0, 1, lambda X, Y, Z: st(X, Y, Z) * 0.86)
        P.put(-r - 1, r + 1, -r - 1, r + 1, h - 2, h, st)
        P.put(-r, r, -r, r, h, h, m_mix(pal["wall"][1:], size=2))
        crenels(P, -r - 1, r + 1, -r - 1, r + 1, h + 1, st, h=4)
        for s in (-1, 1):                                                                       # buttresses at the corners
            for t in (-1, 1):
                P.put(s * r - (1 if s < 0 else -0), s * r + (1 if s > 0 else 0), t * r - 1, t * r + 1, 0, 12, st)
        for (x, y) in ((0, r), (r, 0), (-r, 0)):
            slit(P, x, y, 10, h=4)
            slit(P, x, y, 20, lit=(y > 0), h=3)
        piece_gun(P, 0, 3, h + 1, 0, 1)
        P.put(-6, -5, -6, -5, h + 1, h + 3, m_wood(PLANK, False))
        banner(P, 6, -6, h + 1, 12, pal["flag"])
    return P.done()


def build_bastion(style: str) -> Vol:
    """A fort's corner: an arrowhead of rampart pointing out (+y), earth on top, a gun to each face."""
    pal = WALLS[style]
    st = m_stone(pal["wall"])
    P = Part(36, 36, 26)
    R, h = 15, 15
    arrow = lambda g: (lambda X, Y, Z: np.abs(X) * 1.0 + np.maximum(Y, -Y * 0.55) <= R - g - np.maximum(Z, 0) // 4)
    footing(P, -R, R, -R, R, st, lambda X, Y, Z: np.abs(X) + np.maximum(Y, -Y * 0.55) <= R + 1)
    P.put(-R, R, -R, R, 0, h, st, arrow(0))
    P.put(-R, R, -R, R, 0, 1, lambda X, Y, Z: st(X, Y, Z) * 0.86, arrow(0))
    inner = lambda X, Y, Z: np.abs(X) + np.maximum(Y, -Y * 0.55) <= R - 6
    P.put(-R, R, -R, R, h, h, m_mix(EARTH, size=2), inner)
    P.put(-R, R, -R, R, h, h, m_mix(GRASS[1:3], size=2), lambda X, Y, Z: inner(X, Y, Z) & (_hash3(X // 3, Y // 3, Z) < 0.25))
    rim = lambda X, Y, Z: (np.abs(X) + np.maximum(Y, -Y * 0.55) <= R - 3) & ~inner(X, Y, Z)
    P.put(-R, R, -R, R, h, h + 3, st, lambda X, Y, Z: rim(X, Y, Z) & ((Z <= h) | ((X - Y) % 9 > 2) | (Y < -2)))
    piece_gun(P, -3, 2, h + 1, -1, 1)
    piece_gun(P, 3, 2, h + 1, 1, 1)
    P.put(-1, 1, -4, -2, h + 1, h + 2, IRON, lambda X, Y, Z: (Z == h + 1) | ((X == 0) & (Y == -3)))   # a pile of shot
    banner(P, 0, -7, h + 1, 12, pal["flag"])
    return P.done()


def build_gatehouse(style: str) -> Vol:
    """The gatehouse: an arch between two turrets, doors of oak studded with iron, the way out to +y."""
    pal = WALLS[style]
    st = m_stone(pal["wall"])
    P = Part(38, 20, 58)
    footing(P, -15, 15, -6, 6, st)
    P.put(-8, 8, -5, 5, 0, 26, st)
    for s in (-1, 1):
        cx = s * 11
        footing(P, cx - 6, cx + 6, -5, 7, st, disc(cx, 1, 7))
        P.put(cx - 6, cx + 6, -5, 7, 0, 32, st, disc(cx, 1, 6))
        P.put(cx - 7, cx + 7, -6, 8, 30, 32, st, disc(cx, 1, 7))
        P.put(cx - 6, cx + 6, -5, 7, 32, 32, m_mix(pal["wall"][1:], size=2), disc(cx, 1, 6))
        ring_crenels(P, cx, 1, 7, 33, st, 3)
        slit(P, cx, 7, 12, h=4)
        slit(P, cx, 7, 22, lit=(s > 0))
        if pal["top"] == "cone":
            cone(P, cx, 1, 5, 33, 1.5, m_tile(pal["roof"]), pal["spire"][0])
    arch = lambda X, Y, Z: (np.abs(X) <= 4) & ((Z <= 9) | ((X * X + (Z - 9) ** 2) <= 20))
    P.put(-5, 5, 3, 5, 0, 14, "#1e1a1c", arch)                                                   # the passage, dark
    P.put(-5, 5, 2, 2, 0, 14, m_wood(PLANK), arch)                                               # the doors, shut
    P.put(-5, 5, 2, 2, 0, 14, IRON, lambda X, Y, Z: arch(X, Y, Z) & (((Z % 4 == 2) & (X % 2 == 0)) | (X == 0)))
    P.put(-8, 8, -4, 4, 26, 26, m_mix(pal["wall"][1:], size=2))
    crenels(P, -8, 8, 5, 5, 27, st, h=3, sides="s")
    P.put(-2, 2, 6, 6, 17, 22, pal["flag"][0], lambda X, Y, Z: (np.abs(X) + (22 - Z) // 2) <= 3)  # arms over the arch
    P.put(-1, 1, 6, 6, 19, 21, pal["flag"][1], lambda X, Y, Z: X == 0)
    if pal["top"] == "curved":                                                                   # a gate tower under tile
        P.put(-7, 7, -3, 3, 27, 33, m_stone(pal["wall"]), lambda X, Y, Z: (np.abs(X) == 7) | (np.abs(Y) == 3))
        for (x, y) in ((-7, 4), (7, 4), (-7, -4), (7, -4), (0, 4)):
            P.put(x, x, y, y, 27, 33, RED)
        gable(P, -7, 7, -3, 3, 34, 0.7, "x", m_tile(pal["roof"], "x"), st, over=3, bow=3)
    elif pal["top"] == "thatch":
        gable(P, -8, 8, -4, 4, 30, 1.1, "x", m_thatch(pal["roof"], "x"), st, over=2, thick=3)
    else:
        banner(P, 0, -3, 27, 14, pal["flag"])
    return P.done()


def build_keep(style: str, k: int) -> Vol:
    """The strong place inside: 0 a square donjon with turrets at its corners, 1 a great hall with a stair tower."""
    pal = WALLS[style]
    st = m_stone(pal["wall"])
    if k == 0:
        r, h = 16, 42
        P = Part(48, 48, 84)
        footing(P, -r, r, -r, r, st)
        P.put(-r, r, -r, r, 0, h, st)
        P.put(-r - 1, r + 1, -r - 1, r + 1, 0, 5, st, lambda X, Y, Z: np.maximum(np.abs(X), np.abs(Y)) <= r + 1 - Z // 3)   # a battered plinth
        P.put(-r - 1, r + 1, -r - 1, r + 1, h - 2, h, st)
        P.put(-r, r, -r, r, h, h, m_mix(pal["wall"][1:], size=2))
        crenels(P, -r - 1, r + 1, -r - 1, r + 1, h + 1, st, h=4)
        for s in (-1, 1):
            for t in (-1, 1):
                cx, cy = s * r, t * r
                P.put(cx - 5, cx + 5, cy - 5, cy + 5, 6, h + 8, st, disc(cx, cy, 4))
                P.put(cx - 5, cx + 5, cy - 5, cy + 5, h + 8, h + 8, m_mix(pal["wall"][1:]), disc(cx, cy, 4))
                if pal["top"] == "cone":
                    cone(P, cx, cy, 5, h + 9, 1.6, m_tile(pal["roof"]), pal["spire"][0])
                elif pal["top"] == "thatch":
                    cone(P, cx, cy, 6, h + 9, 1.0, m_thatch(pal["roof"]))
                else:
                    ring_crenels(P, cx, cy, 5, h + 9, st, 3)
        for z, lit in ((10, 0), (20, 1), (31, 2)):                                               # three floors of windows
            for u in (-9, -3, 3, 9):
                for (x, y) in ((u, r), (r, u), (-r, u)):
                    slit(P, x, y, z, lit=(lit == 1 and u == 3) or (lit == 2 and u == -3 and y == r), h=4)
        P.put(-3, 3, r + 1, r + 4, 0, 5, st, lambda X, Y, Z: Z <= 5 - (Y - r - 1) * 2)           # steps up to the door
        P.put(-2, 2, r, r, 5, 12, m_wood(PLANK), lambda X, Y, Z: (Z <= 10) | (np.abs(X) <= 1))
        P.put(-2, 2, r, r, 5, 12, IRON, lambda X, Y, Z: (Z == 8) & (X % 2 == 0))
        if pal["top"] == "curved":                                                               # a hall on top, two tiers of tile
            P.put(-10, 10, -8, 8, h + 1, h + 9, st)
            for x in (-10, -4, 4, 10):
                P.put(x, x, 9, 9, h + 1, h + 9, RED)
            gable(P, -10, 10, -8, 8, h + 10, 0.7, "x", m_tile(pal["roof"], "x"), st, over=4, bow=4)
            banner(P, 0, 0, h + 22, 10, pal["flag"])
        elif pal["top"] == "cone":
            hip(P, -r + 4, r - 4, -r + 4, r - 4, h + 1, 1.0, m_tile(pal["roof"]), over=0, cap=10)
            banner(P, 0, 0, h + 11, 14, pal["flag"])
        elif pal["top"] == "flat":
            P.put(-6, 6, -6, 6, h + 1, h + 4, m_mix(WHITE, size=2), disc(0, 0, 6))               # a whitewashed lantern and its dome
            dome = lambda X, Y, Z: X * X + Y * Y + ((Z - h - 5) * 1.3) ** 2 <= 40
            P.put(-7, 7, -7, 7, h + 5, h + 11, m_mix(pal["spire"], size=2), dome)
            banner(P, 9, -9, h + 1, 14, pal["flag"])
        else:
            hip(P, -r + 3, r - 3, -r + 3, r - 3, h + 1, 0.9, m_thatch(pal["roof"]), over=0, thick=3)
            banner(P, 0, 0, h + 14, 12, pal["flag"])
    else:
        P = Part(60, 44, 70)
        x0, x1, y0, y1, h = -24, 16, -11, 11, 22
        footing(P, x0, x1, y0, y1, st)
        P.put(x0, x1, y0, y1, 0, h, st)
        P.put(x0, x1, y0, y1, 0, 1, lambda X, Y, Z: st(X, Y, Z) * 0.86)
        for x in range(x0 + 4, x1, 9):                                                           # buttresses down both sides
            for (ya, yb) in ((y1 + 1, y1 + 2), (y0 - 2, y0 - 1)):
                P.put(x, x + 1, ya, yb, 0, 16, st, lambda X, Y, Z: (np.abs(Y) <= 12) | (Z <= 10))
        for x in range(x0 + 8, x1 - 2, 9):                                                       # tall windows between them
            slit(P, x, y1, 8, lit=(x % 2 == 0), h=8)
            slit(P, x + 1, y1, 8, lit=(x % 2 == 0), h=8)
            slit(P, x, y0, 8, h=8)
        zt = roof_of(P, pal, x0, x1, y0, y1, h + 1, "x", big=True)
        if pal["top"] in ("cone", "thatch"):
            P.put(x0 + 6, x0 + 9, y0 + 2, y0 + 5, h, zt + 3, st)                                 # a chimney
            P.put(x0 + 7, x0 + 8, y0 + 3, y0 + 4, zt + 4, zt + 4, "#1e1a1c")
        P.put(x0, x0, -2, 2, 0, 9, m_wood(PLANK), lambda X, Y, Z: (Z <= 7) | (np.abs(Y) <= 1))   # the door in the end wall
        # the stair tower at the other end, taller than the hall
        cx, r, th = x1 + 4, 8, 38
        footing(P, cx - r, cx + r, -r, r, st, disc(cx, 0, r + 1))
        P.put(cx - r, cx + r, -r, r, 0, th, st, disc(cx, 0, r))
        P.put(cx - r - 1, cx + r + 1, -r - 1, r + 1, th - 2, th, st, disc(cx, 0, r + 1))
        P.put(cx - r, cx + r, -r, r, th, th, m_mix(pal["wall"][1:]), disc(cx, 0, r))
        ring_crenels(P, cx, 0, r + 1, th + 1, st, 3)
        for z in (9, 19, 29):
            slit(P, cx + r, 0, z, lit=(z == 29), h=4)
            slit(P, cx, r, z + 3, h=4)
        if pal["top"] == "cone":
            cone(P, cx, 0, r - 1, th + 1, 1.6, m_tile(pal["roof"]), pal["spire"][0])
        elif pal["top"] == "thatch":
            cone(P, cx, 0, r + 1, th + 2, 1.0, m_thatch(pal["roof"]))
        elif pal["top"] == "curved":
            hip(P, cx - r + 2, cx + r - 2, -r + 2, r - 2, th + 4, 0.8, m_tile(pal["roof"]), over=4)
            for (x, y) in ((cx - r + 3, -r + 3), (cx + r - 3, -r + 3), (cx - r + 3, r - 3), (cx + r - 3, r - 3)):
                P.put(x, x, y, y, th + 1, th + 4, RED)
        banner(P, cx, 0, th + (16 if pal["top"] != "flat" else 1), 12, pal["flag"])
    return P.done()


def build_barrack(style: str) -> Vol:
    """A long low building for the yard: a barrack, a store, a powder house."""
    pal = WALLS[style]
    st = m_stone(pal["wall"])
    P = Part(40, 26, 34)
    x0, x1, y0, y1, h = -15, 15, -6, 6, 10
    footing(P, x0, x1, y0, y1, st)
    P.put(x0, x1, y0, y1, 0, h, st)
    P.put(x0, x1, y0, y1, 0, 1, lambda X, Y, Z: st(X, Y, Z) * 0.86)
    for x in (-10, 0, 10):
        P.put(x - 1, x + 1, y1, y1, 0, 6, m_wood(PLANK))
        P.put(x - 1, x + 1, y1, y1, 6, 6, DARK)
    for x in (-5, 5):
        slit(P, x, y1, 4, lit=(x > 0), h=3)
        slit(P, x + 1, y1, 4, lit=(x > 0), h=3)
    zt = roof_of(P, pal, x0, x1, y0, y1, h + 1, "x")
    if pal["top"] != "flat":
        P.put(x1 - 5, x1 - 3, y0 + 1, y0 + 3, h, zt + 2, st)
        P.put(x1 - 4, x1 - 4, y0 + 2, y0 + 2, zt + 3, zt + 3, "#1e1a1c")
    P.put(x0 - 4, x0 - 2, y1 - 3, y1, 0, 3, m_wood(PLANK, False), lambda X, Y, Z: (Z < 3) | (X == x0 - 3))   # casks by the end wall
    return P.done()


def build_watch(style: str, k: int) -> Vol:
    """An outpost's lookout: 0 a slender tower of stone with a beacon on it, 1 a platform on timber legs under thatch."""
    pal = WALLS[style]
    st = m_stone(pal["wall"])
    if k == 0:
        r, h = 7, 36
        P = Part(28, 28, 62)
        footing(P, -r, r, -r, r, st, disc(0, 0, r + 1))
        P.put(-r - 1, r + 1, -r - 1, r + 1, 0, h, st, lambda X, Y, Z: X * X + Y * Y <= (r + 1 - np.minimum(Z, 12) / 12.0) ** 2 + r * 0.6)
        P.put(-r - 3, r + 3, -r - 3, r + 3, h - 1, h, m_wood(PLANK, False), disc(0, 0, r + 3))      # a timber gallery round the head
        P.put(-r - 3, r + 3, -r - 3, r + 3, h + 1, h + 3, DARK, lambda X, Y, Z: disc(0, 0, r + 3)(X, Y, Z) & ~disc(0, 0, r + 2)(X, Y, Z) & ((Z == h + 3) | ((X + Y) % 3 == 0)))
        P.put(-r, r, -r, r, h + 1, h + 6, st, disc(0, 0, r - 2))
        for a in range(8):                                                                         # struts under the gallery
            x, y = round(math.cos(a * math.pi / 4) * (r + 1)), round(math.sin(a * math.pi / 4) * (r + 1))
            P.put(x, x, y, y, h - 5, h - 2, DARK)
        P.put(-1, 1, r, r, 0, 6, m_wood(PLANK))
        for z in (12, 22):
            slit(P, 0, r, z, lit=(z == 22), h=4)
            slit(P, r, 0, z + 3, h=4)
        P.put(-3, 3, -3, 3, h + 7, h + 7, IRON, disc(0, 0, 3))                                     # the beacon: an iron basket of fire
        P.put(-2, 2, -2, 2, h + 8, h + 10, lambda X, Y, Z: np.where((_hash3(X, Y, Z) < 0.5)[..., None], np.array(hexc(LIT), np.float32), np.array(hexc("#f08a2e"), np.float32)),
              lambda X, Y, Z: X * X + Y * Y <= 5 - (Z - h - 8) * 2)
        banner(P, -r + 1, -r + 1, h + 1, 12, pal["flag"])
    else:
        P = Part(26, 26, 56)
        legs = ((-5, -5), (5, -5), (-5, 5), (5, 5))
        for (x, y) in legs:
            P.put(x - 1, x, y - 1, y, -P.f, 27, m_wood(TRUNK))
        for z0, z1 in ((2, 13), (14, 25)):                                                         # cross braces from leg to leg
            for i in range(0, 11):
                z = z0 + round(i * (z1 - z0) / 10)
                for (ax, ay, bx, by) in ((-5, 5, 1, 0), (-5, -5, 1, 0), (-5, -5, 0, 1), (5, -5, 0, 1)):
                    P.put(ax + bx * i, ax + bx * i, ay + by * i, ay + by * i, z, z, PLANK[2])
        P.put(-7, 7, -7, 7, 27, 28, m_wood(PLANK, False))
        P.put(-7, 7, -7, 7, 29, 32, m_wood(PLANK), lambda X, Y, Z: (np.maximum(np.abs(X), np.abs(Y)) == 7) & ((Z <= 30) | ((X + Y) % 4 == 0)))
        for (x, y) in ((-6, -6), (6, -6), (-6, 6), (6, 6)):
            P.put(x, x, y, y, 29, 38, TRUNK[0])
        hip(P, -6, 6, -6, 6, 39, 1.1, m_thatch(THATCH), over=2, thick=3)
        for z in range(-2, 28):                                                                    # the ladder
            P.put(-1, 1, 6, 6, z, z, PLANK[0], lambda X, Y, Z: (np.abs(X) == 1) | (Z % 3 == 0))
        banner(P, 7, -7, 29, 14, pal["flag"])
        piece_gun(P, -2, 2, 29, 0, 1)
    return P.done()


def build_stockade(gate: bool = False) -> Vol:
    """A length of palisade (10 art px of it along x), logs sharpened at the top; or its gate, between two taller posts."""
    P = Part(20, 8, 24)
    log = m_wood(TRUNK + PLANK[:1], True, 2)
    top = lambda X, Y, Z: Z <= 9 + ((X + 100) // 2 % 3) + ((X + 100) % 2 == 0)
    if not gate:
        P.put(-10, 9, -1, 1, -P.f, 14, log, lambda X, Y, Z: top(X, Y, Z) & ((np.abs(Y) < 1) | ((X + 100) % 2 == 0) | (Z < 8)))
        P.put(-10, 9, -2, -2, 5, 6, PLANK[2])                                                      # a rail lashed along the inside
    else:
        for s in (-1, 1):
            P.put(s * 8 - 1, s * 8 + 1, -1, 1, -P.f, 17, m_wood(TRUNK))
        P.put(-9, 9, -1, 1, 15, 16, m_wood(PLANK, False))
        P.put(-6, 6, 0, 0, 0, 10, m_wood(PLANK), lambda X, Y, Z: X != 0)
        P.put(-6, 6, 0, 0, 0, 10, IRON, lambda X, Y, Z: (Z % 5 == 3) & (X != 0))
    return P.done()


def build_tent() -> Vol:
    """A soldier's tent of canvas, pegged down."""
    P = Part(20, 24, 16, foot=4)
    cv = m_mix(CANVAS, size=2)
    P.put(-6, 6, -8, 8, -P.f, 9, cv, lambda X, Y, Z: (Z <= 9 - np.abs(X) * 1.4) & (Z >= 0))
    P.put(-6, 6, -8, 8, -P.f, -1, m_mix(EARTH, size=2), lambda X, Y, Z: np.abs(X) <= 6)
    P.put(0, 0, -9, 9, 0, 10, DARK, lambda X, Y, Z: (np.abs(Y) == 9))
    P.put(-2, 2, 8, 8, 0, 6, "#1e1a1c", lambda X, Y, Z: Z <= 6 - np.abs(X) * 2.4)                 # the flap, open
    return P.done()


# ---- houses --------------------------------------------------------------

def _chimney(P, x, y, z0, z1, mat):
    P.put(x, x + 2, y, y + 2, z0, z1, mat)
    P.put(x + 1, x + 1, y + 1, y + 1, z1, z1, "#1e1a1c")


def _door(P, x, y, z, w=2, h=6, col=None, face="y"):
    c = m_wood(PLANK) if col is None else col
    if face == "y":
        P.put(x, x + w - 1, y, y, z, z + h - 1, c, only="solid")
        P.put(x - 1, x + w, y, y, z + h, z + h, DARK, only="solid")
    else:
        P.put(x, x, y, y + w - 1, z, z + h - 1, c, only="solid")
        P.put(x, x, y - 1, y + w, z + h, z + h, DARK, only="solid")


def _window(P, x, y, z, lit=False, shutter=None, w=2, h=3, face="y"):
    glass = LIT if lit else "#2a3038"
    if face == "y":
        P.put(x, x + w - 1, y, y, z, z + h - 1, glass, only="solid")
        if shutter:
            P.put(x - 1, x - 1, y, y, z, z + h - 1, shutter, only="solid")
            P.put(x + w, x + w, y, y, z, z + h - 1, shutter, only="solid")
    else:
        P.put(x, x, y, y + w - 1, z, z + h - 1, glass, only="solid")
        if shutter:
            P.put(x, x, y - 1, y - 1, z, z + h - 1, shutter, only="solid")
            P.put(x, x, y + w, y + w, z, z + h - 1, shutter, only="solid")


def _house_timber(P, k):
    """Half-timbered, white plaster between dark beams on a stone footing, under red tile (the north)."""
    fr, st, tl = m_frame(WHITE), m_stone(STONE), TILE

    def wing(x0, x1, y0, y1, h, axis, pitch=1.0):
        footing(P, x0, x1, y0, y1, st)
        P.put(x0, x1, y0, y1, 0, 2, st)
        P.put(x0, x1, y0, y1, 3, h, fr)
        for (x, y) in ((x0, y0), (x1, y0), (x0, y1), (x1, y1)):
            P.put(x, x, y, y, 3, h, DARK)
        return gable(P, x0, x1, y0, y1, h + 1, pitch, axis, m_tile(tl, axis), fr, over=1)
    if k == 0:                      # a cottage
        zt = wing(-9, 9, -6, 6, 10, "x")
        _door(P, -1, 6, 0); _window(P, -6, 6, 5, True); _window(P, 5, 6, 5)
        _chimney(P, 5, -3, 10, zt + 1, st)
    elif k == 1:                    # a cottage with a lean-to and a woodpile
        zt = wing(-10, 6, -6, 6, 10, "x")
        P.put(7, 12, -5, 5, 0, 7, m_wood(PLANK), lambda X, Y, Z: Z <= 8 - (X - 7) * 0.5)
        P.put(7, 13, -6, 6, 0, 9, m_wood(PLANK, False, 3), lambda X, Y, Z: (Z == np.floor(9 - (X - 7) * 0.5)))
        footing(P, 7, 12, -5, 5, st)
        _door(P, -3, 6, 0); _window(P, -8, 6, 5); _window(P, 2, 6, 5, True)
        _chimney(P, -8, -2, 10, zt + 1, st)
        P.put(-10, -4, 8, 9, 0, 3, m_wood(TRUNK + PLANK, False, 1), lambda X, Y, Z: Z <= 3 - (Y - 8))
    elif k == 2:                    # an L of two wings round a yard
        wing(-12, 6, -9, 0, 10, "x")
        zt = wing(0, 12, -9, 10, 10, "y")
        _door(P, -5, 0, 0); _window(P, -10, 0, 5, True); _door(P, 5, 10, 0); _window(P, 9, 10, 5)
        _window(P, 12, -4, 5, face="x"); _window(P, 12, 3, 5, True, face="x")
        _chimney(P, -10, -8, 10, zt, st)
    elif k == 3:                    # two floors, the upper jettied out over the street
        footing(P, -8, 8, -6, 6, st)
        P.put(-8, 8, -6, 6, 0, 2, st)
        P.put(-8, 8, -6, 6, 3, 10, fr)
        P.put(-9, 9, -7, 7, 11, 19, fr)
        P.put(-9, 9, -7, 7, 11, 11, DARK)
        zt = gable(P, -9, 9, -7, 7, 20, 1.1, "y", m_tile(tl, "y"), fr, over=1)
        _door(P, -1, 6, 0); _window(P, -6, 6, 5); _window(P, 5, 6, 5, True)
        _window(P, -5, 7, 14, True); _window(P, 0, 7, 14); _window(P, 5, 7, 14)
        _window(P, 9, -2, 14, face="x"); _window(P, -9, 2, 14, True, face="x")
        _chimney(P, 4, -5, 19, zt + 1, st)
    else:                           # the church: a nave, and a tower under a copper spire
        zt = wing(-16, 6, -7, 7, 14, "x", 1.2)
        for x in (-12, -6, 0):
            _window(P, x, 7, 5, x == -6, h=6); _window(P, x, -7, 5, h=6)
        footing(P, 7, 17, -5, 5, st)
        P.put(7, 17, -5, 5, 0, 34, m_mix(WHITE, size=2))
        P.put(7, 17, -5, 5, 0, 2, st)
        for (x, y) in ((7, -5), (17, -5), (7, 5), (17, 5)):
            P.put(x, x, y, y, 0, 34, st)
        _door(P, 17, -1, 0, 3, 7, face="x")
        P.put(17, 17, -2, 2, 26, 30, "#2a3038", lambda X, Y, Z: (np.abs(Y) <= 1) | (Z <= 28))    # the belfry's louvres
        P.put(10, 14, 5, 5, 26, 30, "#2a3038", lambda X, Y, Z: (np.abs(X - 12) <= 1) | (Z <= 28))
        P.put(11, 13, 5, 5, 16, 18, "#e8b84a", lambda X, Y, Z: (X - 12) ** 2 + (Z - 17) ** 2 <= 2)   # a clock
        hip(P, 7, 17, -5, 5, 35, 2.2, m_mix(["#5f9e8a", "#73b19b", "#4d8573"], size=2), over=1)
        P.put(12, 12, 0, 0, 48, 52, "#e8b84a", lambda X, Y, Z: Z != 49)
        P.put(11, 13, 0, 0, 51, 51, "#e8b84a")


def _house_white(P, k):
    """Whitewashed cubes under flat roofs, blue doors and shutters, a stair to the roof (the Mediterranean)."""
    wh = m_mix(WHITE, 0.04, 2)

    def cube(x0, x1, y0, y1, z0, h, foot=True):
        if foot:
            footing(P, x0, x1, y0, y1, m_stone(["#a9a08c", "#b9b09c", "#99907c"]))
            P.put(x0, x1, y0, y1, 0, 0, "#a9a08c")
        P.put(x0, x1, y0, y1, max(z0, 1), z0 + h, wh)
        P.put(x0 + 1, x1 - 1, y0 + 1, y1 - 1, z0 + h, z0 + h, m_mix(ROOF, size=2))
        P.put(x0, x1, y0, y1, z0 + h + 1, z0 + h + 1, wh, lambda X, Y, Z: (X == x0) | (X == x1) | (Y == y0) | (Y == y1))
        for (x, y) in ((x0, y0), (x1, y0), (x0, y1), (x1, y1)):                               # corners rounded by coats of lime
            P.cut(x, x, y, y, z0 + h + 1, z0 + h + 1)

    def stair(x, y0, y1, z1):                                                                   # up the end wall to the roof
        n = y1 - y0
        P.put(x, x + 1, y0, y1, 0, z1, wh, lambda X, Y, Z: Z <= (Y - y0) * z1 / max(1, n))

    def pergola(x0, x1, y0, y1, z):
        for (x, y) in ((x0, y0), (x1, y0), (x0, y1), (x1, y1)):
            P.put(x, x, y, y, 0, z, PLANK[0], only="empty")
        P.put(x0, x1, y0, y1, z + 1, z + 1, m_mix(["#4f7a34", "#6a9a3e", "#3f6a2c"]), lambda X, Y, Z: _hash3(X, Y, Z) < 0.8)
    if k == 0:
        cube(-8, 8, -6, 6, 0, 10)
        _door(P, -2, 6, 1, col=BLUE[0]); _window(P, 4, 6, 5, shutter=BLUE[1]); _window(P, -7, 6, 5, True, BLUE[1])
        stair(9, -6, 4, 10)
        _chimney(P, -6, -5, 11, 14, wh)
    elif k == 1:
        cube(-10, 4, -7, 5, 0, 10)
        cube(5, 12, -3, 8, 0, 7)
        _door(P, -4, 5, 1, col=BLUE[0]); _window(P, 1, 5, 5, shutter=BLUE[1]); _door(P, 8, 8, 1, col=BLUE[2])
        pergola(-10, 3, 6, 11, 8)
        P.put(-9, -8, 9, 10, 0, 2, "#b5673f")                                                   # an oil jar in its shade
    elif k == 2:
        cube(-11, 11, -7, 7, 0, 10)
        cube(-11, 1, -7, 2, 11, 9, foot=False)
        _door(P, 4, 7, 1, col=BLUE[0]); _window(P, -7, 7, 5, True, BLUE[1]); _window(P, -1, 7, 5, shutter=BLUE[1])
        _window(P, -6, 2, 15, shutter=BLUE[1]); _window(P, -11, -3, 15, face="x", shutter=BLUE[1])
        stair(12, -7, 5, 10)
        P.put(4, 9, -4, 4, 11, 11, CANVAS[1], lambda X, Y, Z: (X + Y) % 3 == 0)                 # washing laid out on the roof
    elif k == 3:                    # a mill: a round tower under a cap of thatch, its sails of canvas
        footing(P, -7, 7, -7, 7, m_stone(["#a9a08c", "#b9b09c", "#99907c"]), disc(0, 0, 8))
        P.put(-8, 8, -8, 8, 0, 20, wh, lambda X, Y, Z: X * X + Y * Y <= (7.5 - Z * 0.08) ** 2)
        cone(P, 0, 0, 7, 21, 1.0, m_thatch(THATCH))
        _door(P, -1, 7, 0, col=BLUE[0]); P.put(0, 0, 7, 7, 12, 14, "#2a3038", only="solid")
        for a in range(8):
            ca, sa = math.cos(a * math.pi / 4), math.sin(a * math.pi / 4)
            for i in range(1, 12):
                x, z = round(ca * i), 22 + round(sa * i)
                P.put(x, x, 8, 8, z, z, DARK)
                if i > 3 and a % 2 == 0:
                    P.put(x - round(sa), x - round(sa), 9, 9, z + round(ca), z + round(ca), CANVAS[0])
        P.put(0, 0, 6, 8, 22, 22, DARK)
    else:                           # the chapel: a blue dome on a drum, a bell gable over the door
        cube(-9, 9, -11, 9, 0, 12)
        P.put(-7, 7, -8, 6, 13, 16, wh, disc(0, -1, 7))
        P.put(-8, 8, -9, 7, 17, 26, m_mix(BLUE, size=2), lambda X, Y, Z: X * X + (Y + 1) ** 2 + ((Z - 17) * 1.25) ** 2 <= 52)
        P.put(0, 0, -1, -1, 23, 27, "#e8b84a", lambda X, Y, Z: Z >= 24)
        P.put(-1, 1, -1, -1, 26, 26, "#e8b84a")
        P.put(-4, 4, 9, 10, 13, 22, wh, lambda X, Y, Z: (np.abs(X) <= 4 - np.maximum(0, Z - 18)) & ~((np.abs(X) <= 1) & (Z >= 15) & (Z <= 18)))
        P.put(0, 0, 9, 10, 15, 16, "#8a6a2a")                                                   # the bell
        _door(P, -1, 9, 1, 3, 7, col=BLUE[0])
        _window(P, 9, -5, 5, True, face="x", h=5); _window(P, -9, -5, 5, face="x", h=5)
        cube(10, 15, -8, 0, 0, 6)


def _house_thatch(P, k):
    """On stilts, walls of woven palm, a steep thatched roof coming low over a veranda (the tropics)."""
    wv, th = m_weave(WOVEN), THATCH

    def hut(x0, x1, y0, y1, floor, h, axis, pitch=1.3, over=2, veranda=0):
        for x in sorted({x0, x1, (x0 + x1) // 2}):
            for y in sorted({y0, y1 + veranda, (y0 + y1) // 2}):
                P.put(x, x, y, y, -P.f, floor - 1, m_wood(TRUNK))
        P.put(x0 - 1, x1 + 1, y0 - 1, y1 + 1 + veranda, floor, floor, m_wood(PLANK, False))
        P.put(x0, x1, y0, y1, floor + 1, floor + h, wv)
        for (x, y) in ((x0, y0), (x1, y0), (x0, y1), (x1, y1)):
            P.put(x, x, y, y, floor + 1, floor + h, TRUNK[0])
        if veranda:
            for x in (x0, x1):
                P.put(x, x, y1 + veranda, y1 + veranda, floor + 1, floor + h, TRUNK[1])
            P.put(x0, x1, y1 + veranda, y1 + veranda, floor + 3, floor + 3, PLANK[0])
        return gable(P, x0, x1, y0, y1 + veranda, floor + h + 1, pitch, axis, m_thatch(th, axis), wv, over=over, thick=3)

    def ladder(x, y, floor):
        P.put(x - 1, x + 1, y, y, -2, floor, PLANK[0], lambda X, Y, Z: (X != x) | (Z % 3 == 0))
    if k == 0:
        hut(-7, 7, -6, 5, 6, 7, "x")
        P.put(-1, 1, 5, 5, 7, 12, "#1e1a1c", only="solid"); ladder(0, 7, 6)
    elif k == 1:
        hut(-9, 9, -7, 3, 6, 7, "x", veranda=4)
        P.put(-5, -3, 3, 3, 7, 12, "#1e1a1c", only="solid"); ladder(6, 9, 6)
        P.put(2, 3, 5, 6, 7, 9, "#b5673f")
    elif k == 2:                    # a house and its cook house, a walk between them
        hut(-12, 0, -7, 5, 6, 7, "y")
        hut(4, 12, -3, 5, 4, 6, "y", 1.2, 2)
        P.put(1, 3, 0, 2, 5, 5, m_wood(PLANK, False))
        P.put(-7, -5, 5, 5, 7, 12, "#1e1a1c", only="solid"); ladder(-6, 7, 6)
        P.put(8, 8, 1, 1, 14, 17, "#8a8a8a", lambda X, Y, Z: _hash3(X, Y, Z) < 0.7)              # smoke through the thatch
    elif k == 3:                    # a rice barn, high off the ground, its roof bellying out
        for (x, y) in ((-5, -5), (5, -5), (-5, 5), (5, 5)):
            P.put(x, x + 1, y, y + 1, -P.f, 9, m_wood(TRUNK))
            P.put(x - 1, x + 2, y - 1, y + 2, 8, 8, PLANK[2])                                    # rat guards
        P.put(-7, 8, -7, 8, 10, 10, m_wood(PLANK, False))
        P.put(-6, 7, -6, 7, 11, 17, wv, lambda X, Y, Z: np.maximum(np.abs(X - 0.5), np.abs(Y - 0.5)) <= 4.5 + (Z - 11) * 0.4)
        hip(P, -7, 8, -7, 8, 18, 1.4, m_thatch(th), over=3, thick=3)
    else:                           # the long house of the chief, horns of carved wood at its gables
        zt = hut(-18, 18, -7, 5, 7, 8, "x", 1.4, 3, veranda=4)
        for x in (-10, 0, 10):
            P.put(x - 1, x + 1, 5, 5, 8, 14, "#1e1a1c", only="solid")
        ladder(-5, 11, 7); ladder(5, 11, 7)
        for s in (-1, 1):
            for i in range(6):
                P.put(s * (20 + i // 2), s * (20 + i // 2), -1 - i // 3, -1 - i // 3, zt - 3 + i, zt - 3 + i, DARK)
                P.put(s * (20 + i // 2), s * (20 + i // 2), 1 + i // 3, 1 + i // 3, zt - 3 + i, zt - 3 + i, DARK)
        P.put(-16, -14, 7, 8, 8, 10, "#b5673f", lambda X, Y, Z: X != -15)


def _house_tile(P, k):
    """Gray brick, red doors and pillars, dark tile with the eaves turned up (the coast of China)."""
    bk = m_stone(GREYBRICK, 2, 4)

    def hall(x0, x1, y0, y1, h, axis, bow=3, over=3, z0=0, pillars=True):
        if z0 == 0:
            footing(P, x0, x1, y0, y1, m_stone(STONE))
            P.put(x0 - 1, x1 + 1, y0 - 1, y1 + 1, 0, 0, m_stone(STONE))
        P.put(x0, x1, y0, y1, z0 + 1, z0 + h, bk)
        if pillars and axis == "x":
            for x in range(x0, x1 + 1, max(3, (x1 - x0) // 3)):
                P.put(x, x, y1 + 2, y1 + 2, z0 + 1, z0 + h, RED)
        P.put(x0, x1, y0, y1, z0 + h, z0 + h, "#e4ddcc", lambda X, Y, Z: (X == x0) | (X == x1) | (Y == y0) | (Y == y1))   # a white band under the eaves
        return gable(P, x0, x1, y0, y1, z0 + h + 1, 0.75, axis, m_tile(DARKTILE, axis), bk, over=over, bow=bow)

    def reddoor(x, y, z=1, w=3):
        _door(P, x, y, z, w, 6, col=RED)
        P.put(x + w // 2, x + w // 2, y, y, z + 2, z + 3, "#e8b84a", only="solid")
    if k == 0:
        hall(-9, 9, -6, 5, 9, "x")
        reddoor(-1, 5); _window(P, -7, 5, 4, True); _window(P, 6, 5, 4)
    elif k == 1:                    # a shop, its front open under an awning
        hall(-9, 9, -6, 4, 9, "x", pillars=False)
        P.put(-7, 7, 4, 4, 1, 6, "#1e1a1c", only="solid")
        P.put(-7, 7, 5, 5, 1, 3, m_wood(PLANK, False))
        P.put(-6, 6, 5, 5, 4, 4, lambda X, Y, Z: np.where((X % 4 < 2)[..., None], np.array(hexc("#b5673f"), np.float32), np.array(hexc("#e4ddcc"), np.float32)), lambda X, Y, Z: X % 2 == 0)
        P.put(-9, 9, 5, 9, 6, 8, RED, lambda X, Y, Z: Z == 8 - (Y - 5) // 2)
        for x in (-9, 9):
            P.put(x, x, 9, 9, 0, 7, DARK)
        P.put(-11, -10, 6, 7, 0, 5, RED, lambda X, Y, Z: (Z % 3 != 2))                           # a pair of lanterns
    elif k == 2:                    # a courtyard house: three halls round a yard, a wall and a gate across the front
        hall(-13, 13, -11, -4, 9, "x")
        hall(-13, -7, -3, 9, 7, "y", 2, 2, pillars=False)
        hall(7, 13, -3, 9, 7, "y", 2, 2, pillars=False)
        P.put(-6, 6, 9, 10, 1, 6, bk)
        P.put(-6, 6, 8, 11, 7, 7, m_tile(DARKTILE, "x"))
        reddoor(-1, 10); reddoor(-1, -4)
        P.put(-6, 6, -3, 8, 0, 0, m_mix(["#8c8578", "#a39c8d"], size=2), only="empty")
        P.put(3, 4, 2, 3, 1, 4, m_mix(LEAF[1:], size=1))                                         # a tree in a pot
    elif k == 3:                    # two floors, a balcony along the upper
        hall(-9, 9, -6, 5, 8, "x", bow=2, over=2)
        P.cut(-12, 12, -9, 9, 9, 40)
        P.put(-9, 9, -6, 5, 9, 17, bk)
        P.put(-10, 10, 6, 7, 9, 9, m_wood(PLANK, False))
        P.put(-10, 10, 7, 7, 10, 12, RED, lambda X, Y, Z: (Z == 12) | (X % 3 == 0))
        for x in (-10, 10):
            P.put(x, x, 7, 7, 1, 17, RED)
        gable(P, -9, 9, -6, 5, 18, 0.75, "x", m_tile(DARKTILE, "x"), bk, over=3, bow=3)
        reddoor(-1, 5); _window(P, -7, 5, 4); _window(P, 6, 5, 4, True)
        reddoor(-5, 5, 10, 2); _window(P, 3, 5, 12, True)
    else:                           # the temple: a hall of two tiers on a terrace, an incense burner before it
        footing(P, -16, 16, -12, 12, m_stone(STONE))
        P.put(-16, 16, -12, 12, 0, 2, m_stone(STONE))
        P.put(-4, 4, 13, 15, 0, 2, m_stone(STONE), lambda X, Y, Z: Z <= 2 - (Y - 13))
        P.put(-12, 12, -9, 6, 3, 11, m_mix(["#a03028", "#8a2a22", "#b8402f"], 0.05, 2))
        for x in range(-12, 13, 6):
            P.put(x, x, 8, 8, 3, 11, RED)
        gable(P, -12, 12, -9, 6, 12, 0.7, "x", m_tile(DARKTILE, "x"), bk, over=4, bow=4)
        P.cut(-9, 9, -6, 3, 16, 60)
        P.put(-8, 8, -5, 2, 16, 21, m_mix(["#a03028", "#8a2a22", "#b8402f"], 0.05, 2))
        P.put(-8, 8, 2, 2, 18, 19, LIT, lambda X, Y, Z: X % 4 == 0)
        zt = gable(P, -8, 8, -5, 2, 22, 0.75, "x", m_tile(DARKTILE, "x"), bk, over=3, bow=3)
        P.put(-9, 9, -2, -1, zt - 2, zt - 1, "#e8b84a", lambda X, Y, Z: (np.abs(X) == 9) | ((X == 0) & (Z == zt - 1)))
        _door(P, -2, 6, 3, 5, 7, col="#1e1a1c")
        P.put(-1, 1, 10, 11, 3, 5, IRON, lambda X, Y, Z: (Z < 5) | (X == 0))
        P.put(0, 0, 10, 10, 6, 7, "#9a9a9a")


HOUSES = {"timber": (_house_timber, (48, 40, 72)), "white": (_house_white, (40, 40, 48)),
          "thatch": (_house_thatch, (56, 40, 48)), "tile": (_house_tile, (48, 44, 56))}
HOUSE_KINDS = 5              # of each style, the last the big one (a church, a chapel, a long house, a temple): keep in step with src/client/sites.js


def build_house(style: str, k: int) -> Vol:
    fn, (W, L, H) = HOUSES[style]
    P = Part(W, L, H)
    fn(P, k)
    return P.done()


# ---- what stands about a village ------------------------------------------

def build_prop(name: str) -> Vol:
    P = Part(28, 28, 26, foot=6)
    st = m_stone(STONE)
    if name == "well":
        P.put(-4, 4, -4, 4, -P.f, 4, st, lambda X, Y, Z: disc(0, 0, 4)(X, Y, Z) & ((Z < 4) | ~disc(0, 0, 2)(X, Y, Z)))
        P.put(-3, 3, -3, 3, 3, 3, "#1e2a34", disc(0, 0, 2))
        for x in (-4, 4):
            P.put(x, x, 0, 0, 5, 13, DARK)
        P.put(-4, 4, 0, 0, 11, 11, PLANK[0])
        gable(P, -4, 4, -2, 2, 13, 1.0, "x", m_wood(PLANK, False), m_wood(PLANK), over=1, thick=1)
        P.put(0, 0, 0, 0, 6, 10, "#a8875a")
        P.put(-1, 1, 0, 0, 5, 6, PLANK[2])
    elif name == "stall":
        for (x, y) in ((-7, -4), (7, -4), (-7, 4), (7, 4)):
            P.put(x, x, y, y, -P.f, 11, DARK)
        P.put(-8, 8, -6, 6, 11, 14, lambda X, Y, Z: np.where(((X + 100) // 3 % 2 == 0)[..., None], np.array(hexc("#b8402f"), np.float32), np.array(hexc("#e4ddcc"), np.float32)),
              lambda X, Y, Z: Z == np.floor(14 - (Y + 6) * 0.25))
        P.put(-6, 6, 1, 4, 0, 4, m_wood(PLANK, False))
        P.put(-6, 6, 1, 4, 5, 5, lambda X, Y, Z: _pick(_rgb(["#c9962e", "#8f3b2a", "#6a9a3e", "#d8cdb0"]), _hash3(X // 2, Y // 2, Z)), lambda X, Y, Z: _hash3(X // 2, Y // 2, Z + 1) < 0.75)
        P.put(-8, -7, 5, 6, 0, 3, m_wood(PLANK, False))
        P.put(7, 8, -2, 0, 0, 3, "#b5673f")
    elif name == "boat":                # a fishing boat hauled up, her oars across her
        hull = lambda X, Y, Z: (np.abs(X) <= (3.6 - (Y / 11.0) ** 2 * 3.4) * (0.55 + Z * 0.15)) & (np.abs(Y) <= 11)
        P.put(-4, 4, -11, 11, 0, 3, m_wood(PLANK, False, 1), hull)
        P.put(-4, 4, -11, 11, 2, 3, DARK, lambda X, Y, Z: hull(X, Y, Z) & (np.abs(X) <= (3.6 - (Y / 11.0) ** 2 * 3.4) * (0.55 + Z * 0.15) - 1) & (np.abs(Y) <= 9))
        for y in (-4, 3):
            P.put(-3, 3, y, y, 3, 3, PLANK[1])
        P.put(-1, -1, -8, 8, 4, 4, RAW[1]); P.put(1, 1, -7, 9, 4, 4, RAW[1])
        P.put(-5, -5, -6, 6, -P.f, 1, TRUNK[0], lambda X, Y, Z: Y % 6 == 0)                       # props under her bilge
        P.put(5, 5, -6, 6, -P.f, 1, TRUNK[0], lambda X, Y, Z: Y % 6 == 0)
    elif name == "racks":               # nets and fish drying on poles
        for x in (-8, 0, 8):
            for y in (-3, 3):
                P.put(x, x, y, y, -P.f, 9, TRUNK[0])
        for y in (-3, 3):
            P.put(-9, 9, y, y, 9, 9, PLANK[0])
        P.put(-8, 8, -3, 3, 5, 8, m_mix(["#7a7462", "#8c8672", "#6a6454"]), lambda X, Y, Z: ((X + Z) % 2 == 0) & (np.abs(Y) == 3) & (X < 1))
        P.put(1, 8, -3, 3, 6, 8, "#c8c0b0", lambda X, Y, Z: (X % 2 == 0) & (np.abs(Y) == 3) & (Z >= 8 - (X % 3)))
        P.put(-9, -6, 5, 7, 0, 2, m_weave(WOVEN))                                                 # baskets
    elif name == "stack":               # a hayrick, and a cart by it
        P.put(-6, 6, -6, 6, -P.f, 12, m_thatch(THATCH), lambda X, Y, Z: X * X + Y * Y <= (6.5 - np.maximum(0, Z - 4) * 0.75) ** 2)
        P.put(0, 0, 0, 0, 12, 14, DARK)
        P.put(8, 12, -3, 3, 2, 3, m_wood(PLANK, False))
        P.put(8, 12, -3, 3, 4, 5, m_wood(PLANK), lambda X, Y, Z: (X == 8) | (X == 12) | (np.abs(Y) == 3))
        for y in (-4, 4):
            P.put(9, 11, y, y, 0, 3, DARK, lambda X, Y, Z: (X - 10) ** 2 + (Z - 1.5) ** 2 <= 3)
        P.put(10, 10, 4, 9, 3, 3, PLANK[2])
    elif name == "crates":              # casks and bales set down by the shore
        P.put(-5, -1, -4, 0, -P.f, 4, m_wood(PLANK, False))
        P.put(-5, -1, -4, 0, 4, 4, m_wood(PLANK, True))
        P.put(-4, -2, -3, -1, 5, 7, m_wood(PLANK, False))
        for (cx, cy) in ((3, -3), (5, 2), (0, 4)):
            P.put(cx - 2, cx + 2, cy - 2, cy + 2, -P.f, 5, m_wood(PLANK + TRUNK), disc(cx, cy, 1.6))
            P.put(cx - 2, cx + 2, cy - 2, cy + 2, 1, 4, IRON, lambda X, Y, Z, cx=cx, cy=cy: disc(cx, cy, 1.6)(X, Y, Z) & ((Z == 1) | (Z == 4)))
        P.put(-7, -3, 3, 6, 0, 2, m_mix(CANVAS, size=2))
    elif name == "plot":                # a kitchen garden: rows of green in dug earth, a fence of sticks round it
        P.put(-11, 11, -8, 8, -P.f, 0, m_mix(["#7a5c3c", "#8a6a46", "#6b5034"], size=1))
        P.put(-10, 10, -7, 7, 1, 2, m_mix(["#4f8a3a", "#6aa64a", "#3f7a34", "#8fb868"]), lambda X, Y, Z: (Y % 3 == 0) & ((Z == 1) | (_hash3(X, Y, Z) < 0.35)))
        P.put(-11, 11, -8, 8, 1, 3, PLANK[2], lambda X, Y, Z: ((np.abs(X) == 11) | (np.abs(Y) == 8)) & (((X + Y) % 3 == 0) | (Z == 2)) & ~((np.abs(X) <= 1) & (Y == 8)))
    elif name == "hut":                 # a tribe's round house: woven walls under a tall cone of thatch, a low doorway seaward
        wall = lambda X, Y, Z: (X * X + Y * Y <= 9.5 ** 2) & (X * X + Y * Y >= 8.0 ** 2)
        P.put(-10, 10, -10, 10, -P.f, 0, m_mix(EARTH, size=2), disc(0, 0, 9.5))
        P.put(-10, 10, -10, 10, 1, 6, m_weave(WOVEN), lambda X, Y, Z: wall(X, Y, Z) & ~((np.abs(X) <= 1) & (Y > 0)))
        P.put(-1, 1, 8, 10, 1, 4, "#1e1a1c")                                                         # the doorway
        cone = lambda X, Y, Z: X * X + Y * Y <= (11.5 - (Z - 7) * 0.78) ** 2
        P.put(-12, 12, -12, 12, 7, 21, m_thatch(THATCH), cone)
        P.put(0, 0, 0, 0, 21, 23, TRUNK[0])                                                          # the ridge pole through the top
    elif name == "fire":                # a cooking fire in a ring of stones, logs by it, a pot on a tripod
        ring = lambda X, Y, Z: (X * X + Y * Y <= 4.2 ** 2) & (X * X + Y * Y >= 2.6 ** 2)
        P.put(-5, 5, -5, 5, -P.f, 1, m_stone(STONE), ring)
        P.put(-3, 3, -3, 3, 0, 0, m_mix(CHAR), disc(0, 0, 2.6))
        P.put(-2, 2, -2, 2, 1, 1, lambda X, Y, Z: _pick(_rgb(["#e8743a", "#ffb04a", "#c4462a", "#3d3833"]), _hash3(X, Y, Z)), disc(0, 0, 2))
        for t in range(7):                                                                          # the tripod's legs
            for (lx, ly) in ((-3, -3), (3, -3), (0, 4)):
                x, y = round(lx * (1 - t / 7)), round(ly * (1 - t / 7))
                P.put(x, x, y, y, t + 1, t + 1, DARK)
        P.put(-1, 1, -1, 1, 4, 5, IRON)                                                            # the pot
        P.put(6, 12, -3, -2, 0, 1, m_wood(TRUNK, False))                                            # logs
        P.put(6, 11, 1, 2, 0, 1, m_wood(TRUNK, False))
    elif name == "canoe":               # a dugout: one trunk hollowed, drawn up on the beach, a paddle in her
        hull = lambda X, Y, Z: (np.abs(X) <= (2.6 - (Y / 12.0) ** 2 * 2.4) * (0.7 + Z * 0.15)) & (np.abs(Y) <= 12)
        P.put(-3, 3, -12, 12, 0, 2, m_wood(TRUNK, False), hull)
        P.put(-2, 2, -10, 10, 2, 2, DARK, lambda X, Y, Z: (np.abs(X) <= (2.6 - (Y / 12.0) ** 2 * 2.4) * (0.7 + Z * 0.15) - 1))
        P.put(0, 0, -6, 5, 3, 3, PLANK[1])
        P.put(-1, 1, 5, 7, 3, 3, PLANK[1])
    return P.done()


PROPS = ("well", "stall", "boat", "racks", "stack", "crates", "plot", "hut", "fire", "canoe")


# ---- ruins ----------------------------------------------------------------

def ruin(vol: Vol, seed: int, foot: int = FOOT) -> Vol:
    """The same piece stormed and burned: broken down to stumps of wall, blackened, with rubble round it."""
    rnd = np.random.default_rng(seed)
    v = Vol(vol.W, vol.L, vol.H)
    v.res = vol.res
    v.a = vol.a.copy()
    v.t = vol.t.copy()
    H, L, W = vol.H, vol.L, vol.W
    # a broken height for each column, wandering across the piece; its footing stays
    nz = noise2(max(W, L, 8), seed, ((5, 1.0), (11, 0.6), (23, 0.3)))[:L, :W]
    top = (foot + 3 + (0.12 + 0.62 * nz) * (H - foot) * 0.7).astype(int)
    alpha = v.a[..., 3] > 0
    zs = np.arange(H)[:, None, None]
    cut = zs > top[None, :, :]
    fallen = alpha & cut
    v.a[cut] = 0
    v.t[cut] = 0
    # what fell lies round about as rubble, a few voxels high
    cols = fallen.any(axis=0)
    ys, xs = np.nonzero(cols)
    stones = [hexc(c) for c in STONE]
    for (y, x) in zip(ys, xs):
        if rnd.random() < 0.3:
            nx, ny = x + int(rnd.integers(-4, 5)), y + int(rnd.integers(-4, 5))
            if 0 <= nx < W and 0 <= ny < L:
                base = v.a[foot, y, x, :3] if v.a[foot, y, x, 3] else stones[int(rnd.integers(0, 3))]
                for z in range(foot, foot + int(rnd.integers(1, 4))):
                    if not v.a[z, ny, nx, 3]:
                        v.a[z, ny, nx, :3] = base
                        v.a[z, ny, nx, 3] = 255
    # scorched: darkened all over, black where it burned worst, nothing left alight
    a = v.a[..., :3].astype(np.float32)
    lit = (v.a[..., 0] > 235) & (v.a[..., 1] > 200) & (v.a[..., 2] < 190)
    a[lit] = hexc("#1e1a1c")
    scorch = noise2(max(W, L, 8), seed + 5, ((4, 1.0), (9, 0.5)))[:L, :W]
    burn = ((rnd.random(a.shape[:3]) < 0.22) | (scorch[None] > 0.62))[..., None]
    a = a * 0.74
    a = np.where(burn, a * 0.5 + np.array(hexc(CHAR[0]), np.float32) * 0.4, a)
    v.a[..., :3] = np.clip(a, 0, 255).astype(np.uint8)
    v.a[v.a[..., 3] == 0] = 0
    return v.trimmed()


SKIN_DEEP = 2      # how many voxels in from its skin a layer keeps the skin's color


def hollow(v: Vol) -> Vol:
    """
    What is buried in the middle of a wall can never be seen: make it all one color, so the image packs small.

    What lies just behind the skin can be seen, though. Each slice is drawn a little higher up the screen than the one
    under it, so a strip of the lower slice shows along the near edge of the upper one, and that strip is deeper than
    one voxel: with a wall or a roof square on to the camera it takes in a third of the voxel behind the skin. That
    strip stands for the side of the skin above it, so the voxels behind the skin take the skin's color, a layer at a
    time, SKIN_DEEP voxels in. (Painted the buried color, or left as whatever the building was filled with, they show
    as dark or pale lines across walls and roofs at some angles.) The skin is whatever has nothing on top of it or an
    empty place beside it in its own layer.
    """
    occ = v.a[..., 3] > 0
    Hh, Ll, Ww = occ.shape
    p = np.pad(occ, 1)
    side = np.ones_like(occ)
    for dy in (-1, 0, 1):
        for dx in (-1, 0, 1):
            side &= p[1:1 + Hh, 1 + dy:1 + dy + Ll, 1 + dx:1 + dx + Ww]
    done = occ & ~(side & p[2:2 + Hh, 1:1 + Ll, 1:1 + Ww])
    col = v.a[..., :3].copy()
    for _ in range(SKIN_DEEP):
        dp, cp = np.pad(done, ((0, 0), (1, 1), (1, 1))), np.pad(col, ((0, 0), (1, 1), (1, 1), (0, 0)))
        new = np.zeros_like(done)
        for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0), (1, 1), (1, -1), (-1, 1), (-1, -1)):      # a face neighbor's before a corner's
            take = occ & ~done & ~new & dp[:, 1 + dy:1 + dy + Ll, 1 + dx:1 + dx + Ww]
            col[take] = cp[:, 1 + dy:1 + dy + Ll, 1 + dx:1 + dx + Ww][take]
            new |= take
        done |= new
    col[occ & ~done] = INSIDE
    v.a[..., :3] = col
    return v


def poi_items() -> tuple[dict[str, Vol], dict[str, dict]]:
    """Every piece, and for each what the game's loader needs to know of it: whose style it is in (a map loads only its own)."""
    items: dict[str, Vol] = {}
    meta: dict[str, dict] = {}

    def add(name, vol, style, ruins=1, foot=FOOT):
        for i in range(ruins):
            key = f"{name}_ruin" + (str(i) if ruins > 1 else "")
            items[key] = hollow(ruin(vol, sum(map(ord, name)) * 7 + i * 131, foot))
            meta[key] = dict(style=style)
        items[name] = hollow(vol)
        meta[name] = dict(style=style)
    for style in WALLS:
        s = f"walls:{style}"
        add(f"poi_wall_{style}", build_wall(style, "wall"), s, 2)
        add(f"poi_rampart_{style}", build_wall(style, "rampart"), s, 2)
        add(f"poi_rampart_{style}_gun", build_wall(style, "rampart", True), s, 0)
        for k in (0, 1):
            add(f"poi_tower_{style}_{k}", build_tower(style, k), s)
            add(f"poi_keep_{style}_{k}", build_keep(style, k), s)
            add(f"poi_watch_{style}_{k}", build_watch(style, k), s)
        add(f"poi_bastion_{style}", build_bastion(style), s)
        add(f"poi_gate_{style}", build_gatehouse(style), s)
        add(f"poi_barrack_{style}", build_barrack(style), s)
    add("poi_stockade", build_stockade(), "all", 2)
    add("poi_stockgate", build_stockade(True), "all")
    add("poi_tent", build_tent(), "all", 0, 4)
    for style in HOUSES:
        for k in range(HOUSE_KINDS):
            add(f"poi_house_{style}_{k}", build_house(style, k), f"houses:{style}")
    for name in PROPS:
        add(f"poi_{name}", build_prop(name), "all", 0, 6)
    return items, meta


# --------------------------------------------------------------------------
# Cargo adrift: what a sunk ship leaves floating, at the ships' own resolution
# (two voxels to an art px), so it sits beside them in the same grain. Each is
# built whole; the game sinks its lower slices into the sea and bobs it.
# --------------------------------------------------------------------------

FLOTSAM_R = 2
ROPE = ["#a8875a", "#94744a"]


def _fl_crate(v: Vol, x0, y0, z0, w, l, h, k=0):
    """A boarded crate: side boards two voxels high with a dark seam, corner posts, a lid of boards with battens across."""
    x1, y1, z1 = x0 + w - 1, y0 + l - 1, z0 + h - 1
    for z in range(z0, z1 + 1):
        for y in range(y0, y1 + 1):
            for x in range(x0, x1 + 1):
                edge_x, edge_y = x in (x0, x1), y in (y0, y1)
                if z == z1:                                            # the lid: boards along x, a seam between each
                    seam = (y - y0) % 3 == 2
                    batten = x in (x0 + 1, x1 - 1)
                    c = hexc(DARK) if edge_x and edge_y else hexc(PLANK[2]) if batten else shade(hexc(PLANK[(y - y0) // 3 % 2]), 0.8 if seam else 1.0)
                elif edge_x and edge_y:
                    c = hexc(DARK)                                     # corner posts
                elif edge_x or edge_y:
                    board = (z - z0) // 2
                    c = shade(hexc(PLANK[(board + k) % 2]), 0.78 if (z - z0) % 2 == 1 else 1.0 + 0.04 * ((x + y) % 3 - 1))
                else:
                    c = hexc(DARK)                                     # the inside, never seen
                v.set(x, y, z, c)


def _fl_cask(v: Vol, cx, y0, cz, length, r, axis="y"):
    """A cask on its side along y (or x): bellied staves, iron hoops near each end and either side of the middle, pale heads."""
    for i in range(length):
        t = i / (length - 1)
        rr = r * (0.82 + 0.18 * math.sin(math.pi * t))
        mid = (length - 1) / 2
        hoop = i in (1, length - 2, round(mid - 2), round(mid + 2))
        head = i in (0, length - 1)
        for dz in range(-r - 1, r + 2):
            for dx in range(-r - 1, r + 2):
                d = math.hypot(dx, dz)
                if d > rr + 0.35:
                    continue
                if head:
                    c = hexc(RAW[0]) if d < rr - 0.8 else hexc(PLANK[2])
                elif hoop:
                    c = hexc("#4a4d55")
                else:
                    stave = int((math.atan2(dz, dx) + math.pi) / (2 * math.pi) * 10) % 2
                    c = hexc(PLANK[stave])
                if axis == "y":
                    v.set(cx + dx, y0 + i, cz + dz, c)
                else:
                    v.set(y0 + i, cx + dx, cz + dz, c)


def _fl_rope(v: Vol, x0, x1, y, z0, z1):
    """A rope lashed round, across x at y, over the top from z0 up to z1 and down the far side."""
    for x in range(x0, x1 + 1):
        for z in range(z0, z1 + 1):
            if x in (x0, x1) or z == z1:
                v.set(x, y, z, hexc(ROPE[(x + z) % 2]))


def _fl_keg(v: Vol, cx, cy, r, h):
    """A powder keg on end: tarred staves bellied in the middle, copper hoops (no iron to strike a spark), a pale head
    with a bung, and a short length of slow match standing out of it (its lit end is drawn by the game)."""
    for z in range(h):
        t = z / (h - 1)
        rr = r * (0.84 + 0.16 * math.sin(math.pi * t))
        hoop = z in (1, h - 2)
        for dy in range(-r - 1, r + 2):
            for dx in range(-r - 1, r + 2):
                d = math.hypot(dx, dy)
                if d > rr + 0.35:
                    continue
                if z == h - 1:
                    c = hexc("#9a7a52") if d < rr - 0.8 else hexc("#3a2a1e")
                elif hoop:
                    c = hexc("#b0683a" if (dx + dy) % 3 else "#d08850")
                else:
                    stave = int((math.atan2(dy, dx) + math.pi) / (2 * math.pi) * 10) % 2
                    c = hexc(["#4a3424", "#3c2a1d"][stave])
                v.set(cx + dx, cy + dy, z, c)
    v.set(cx + 1, cy, h - 1, hexc("#2a1d14"))                          # the bung
    for z in range(h, h + 3):
        v.set(cx, cy - (1 if z == h + 2 else 0), z, hexc(ROPE[z % 2]))  # the match, bent over at its end


def flotsam_items() -> dict[str, Vol]:
    items = {}
    # Standalone salvage. Keep the lid in the albedo strip so the brass turns
    # with the crate while the renderer lights its normals in world space.
    v = Vol(14, 14, 9)
    v.res = FLOTSAM_R
    boards = ("412738", "412738", "824226", "9b4825", "c8692f",
              "9b4825", "c8692f", "f6a144", "ffc467")
    for z, board in enumerate(boards):
        for y in range(v.L):
            for x in range(v.W):
                u, w = min(x, 13 - x), min(y, 13 - y)
                edge = min(u, w)
                color = board
                if z == 8 and edge:
                    color = "873522" if y % 3 == 1 else "ba5322"
                if 2 in (u, w) and (edge == 0 or z == 8):
                    color = "ffe79b" if z == 8 else "5d3930" if z < 3 else "edc77d"
                if max(u, w) < 2:
                    color = "ffe587" if z == 8 else "fab74c" if z == 6 else "45313a"
                if z == 8 and edge >= 3:
                    d = abs(x - 6.5) + abs(y - 6.5)
                    color = "fff3b0" if d <= 1 else "f7b446" if d <= 3 else "8b2524"
                v.set(x, y, z, hexc(color))
    items["flotsam_crate"] = v
    # a cask on her side
    v = Vol(12, 14, 10); v.res = FLOTSAM_R
    _fl_cask(v, 6, 2, 4, 11, 4)
    items["flotsam_cask"] = v.trimmed()
    # a crate with a cask lashed alongside
    v = Vol(22, 16, 10); v.res = FLOTSAM_R
    _fl_crate(v, 1, 3, 0, 10, 10, 8, k=1)
    _fl_cask(v, 8, 12, 4, 9, 3, axis="x")
    _fl_rope(v, 0, 21, 8, 1, 8)
    items["flotsam_crate_cask"] = v.trimmed()
    items["flotsam_coin"] = _fl_coin()
    # a powder keg dropped astern, its match lit (a consumable: World.dropKeg)
    v = Vol(10, 10, 12); v.res = FLOTSAM_R
    _fl_keg(v, 5, 5, 3, 8)
    items["flotsam_keg"] = v.trimmed()
    return items


def _fl_coin() -> Vol:
    """The glint over unsearched loot: a gold coin standing on its edge (it spins about the up axis as it is drawn),
    two voxels thick, a darker milled rim round a bright face with a cross struck in it."""
    n = 10
    v = Vol(n, 2, n); v.res = FLOTSAM_R
    rim, face, cross, shine = hexc("#b9771f"), hexc("#f2c040"), hexc("#d29a2c"), hexc("#fff0a6")
    m = (n - 1) / 2
    for z in range(n):
        for x in range(n):
            r = ((x - m) ** 2 + (z - m) ** 2) ** 0.5
            if r > n / 2 - 0.1:
                continue
            for y in range(2):
                if r > n / 2 - 1.3:
                    c = rim
                elif x in (4, 5) and 3 <= z <= 6 or z in (4, 5) and 3 <= x <= 6:
                    c = cross
                elif x + (n - 1 - z) <= n - 5:
                    c = shine                                        # the light catching its upper left
                else:
                    c = face
                v.set(x, y, z, c)
    return v


# --------------------------------------------------------------------------
# The buildings as they stand inside a cove, at the ship's resolution there
# (she is drawn at half size, so four voxels to an art pixel): the same
# buildings, filled in solid under their roofs so nothing shows through,
# made four times finer with their edges rounded, and given the grain of what
# they are made of (boards, coursed stone, rows of roof tiles).
# --------------------------------------------------------------------------

HD = 4
INSIDE = hexc("#2e2116")


def _enclosed(empty: np.ndarray) -> np.ndarray:
    """Empty cells of a slice that can't be reached from its border without crossing something."""
    reach = np.zeros_like(empty)
    reach[0, :] = empty[0, :]; reach[-1, :] = empty[-1, :]; reach[:, 0] = empty[:, 0]; reach[:, -1] = empty[:, -1]
    while True:
        grow = reach.copy()
        grow[1:, :] |= reach[:-1, :]; grow[:-1, :] |= reach[1:, :]; grow[:, 1:] |= reach[:, :-1]; grow[:, :-1] |= reach[:, 1:]
        grow &= empty
        if (grow == reach).all():
            return empty & ~reach
        reach = grow


def solid(vol: Vol) -> Vol:
    """Fill the inside of everything walled in and roofed over, so no gap shows the ground under it."""
    v = Vol(vol.W, vol.L, vol.H)
    v.a = vol.a.copy(); v.t = vol.t.copy(); v.res = vol.res
    occ = v.a[..., 3] > 0
    inside = np.zeros(occ.shape[1:], bool)
    for z in range(1, v.H):
        inside |= _enclosed(~occ[z])
    for y, x in zip(*np.nonzero(inside)):
        col = occ[:, y, x]
        above = np.nonzero(col[1:])[0]
        if not len(above):
            continue                        # open to the sky (a courtyard): leave it
        z = 1
        while z < v.H and not col[z]:
            v.a[z, y, x, :3] = INSIDE; v.a[z, y, x, 3] = 255
            z += 1
    return v


def hd(vol: Vol, R: int = HD) -> Vol:
    v = solid(vol)
    a = v.a.repeat(R, 0).repeat(R, 1).repeat(R, 2)
    occ = a[..., 3] > 0
    # round off the outer edges and corners: a voxel with few solid neighbours goes
    o = np.pad(occ, 1).astype(np.int16)
    cnt = sum(o[1 + dz:o.shape[0] - 1 + dz, 1 + dy:o.shape[1] - 1 + dy, 1 + dx:o.shape[2] - 1 + dx]
              for dz in (-1, 0, 1) for dy in (-1, 0, 1) for dx in (-1, 0, 1))
    zz = np.arange(a.shape[0])[:, None, None]
    occ &= ~((cnt <= 12) & (zz >= R))
    a[~occ] = 0
    # what each voxel is made of, from the colour it was given
    key = (a[..., 0].astype(np.int32) << 16) | (a[..., 1].astype(np.int32) << 8) | a[..., 2]
    cls = np.zeros(key.shape, np.int8)
    k = lambda c: (c[0] << 16) | (c[1] << 8) | c[2]
    for code, cols in ((1, PLANK + TRUNK), (2, STONE), (3, TILE), (4, [IRON]), (5, [DARK]), (6, EARTH + SAND + GRASS + RAW)):
        for c in cols:
            cls[key == k(hexc(c))] = code
    Z, Y, X = np.indices(key.shape)
    pad = np.pad(occ, 1)
    side = ~(pad[1:-1, 1:-1, :-2] & pad[1:-1, 1:-1, 2:] & pad[1:-1, :-2, 1:-1] & pad[1:-1, 2:, 1:-1])
    top = ~pad[2:, 1:-1, 1:-1]
    f = np.ones(key.shape, np.float32)
    rgb = a[..., :3].astype(np.float32)
    def toward(m, c, t):
        rgb[m] = rgb[m] * (1 - t) + np.array(hexc(c), np.float32) * t
    noise = _hash3(X, Y, Z)
    # boards: clapboard seams on the walls, planking on what faces up, each board its own shade
    m = cls == 1
    toward(m, PLANK[1], 0.5)
    along = X + Y
    board = np.where(top & ~side, _hash3(X // R, Y // (4 * R), Z * 0), _hash3(Z // R, along // (3 * R), Z * 0 + 1))
    f[m] *= 0.93 + 0.14 * board[m] + 0.05 * (noise[m] - 0.5)
    f[m & side & (Z % R == R - 1)] *= 0.8
    f[m & top & ~side & (X % R == 0)] *= 0.84
    # dark timber (posts, doors): a vertical grain
    m = cls == 5
    f[m] *= 0.92 + 0.16 * _hash3(X, Y, Z // 3)[m]
    # coursed stone with mortar lines, each block its own shade
    m = cls == 2
    toward(m, STONE[1], 0.6)
    course = Z // R
    run = along + (course % 2) * R
    f[m] *= 0.9 + 0.16 * _hash3(course, run // (2 * R), Z * 0 + 2)[m] + 0.05 * (noise[m] - 0.5)
    f[m & side & ((Z % R == R - 1) | (run % (2 * R) == 2 * R - 1))] *= 0.76
    f[m & top & ~side & ((X % (2 * R) == 0) | (Y % (2 * R) == 0))] *= 0.85
    # roof tiles in rows, the joints staggered
    m = cls == 3
    toward(m, TILE[1], 0.5)
    f[m] *= 0.94 + 0.1 * _hash3(X // 3, Y // 3, Z * 0 + 3)[m]
    f[m & ~side & (Y % 3 == 2)] *= 0.78
    f[m & ~side & ((X + (Y // 3) * 2) % 5 == 0)] *= 0.88
    f[m & side & (Z % 2 == 0)] *= 0.88
    # iron, earth and the rest: a little grain
    m = cls == 4
    f[m] *= 0.95 + 0.1 * noise[m]
    f[m & top] *= 1.12
    m = (cls == 6) | (cls == 0)
    f[m] *= 0.94 + 0.12 * noise[m]
    a[..., :3] = np.clip(rgb * f[..., None], 0, 255).astype(np.uint8)
    out = Vol(v.W * R, v.L * R, v.H * R)
    out.a = a; out.t = np.zeros(a.shape[:3] + (2,), np.uint8); out.res = R
    return out.trimmed()


def cove_hd_items(items: dict[str, Vol]) -> dict[str, Vol]:
    """The buildings that stand inside a cove, made at the ship's resolution there."""
    out = {}
    for name, vol in items.items():
        if name.startswith(("cove_warehouse", "cove_strongroom", "cove_battery", "cove_gate", "cove_slipway")) or name == "cove_scaffold":
            out[name.replace("cove_", "cove_hd_", 1)] = hd(vol)
    return out


# --------------------------------------------------------------------------
# The ships seen close (--fine). Nothing draws these at present: the inventory's
# portrait uses the game's own model, and assets/hd is not kept in the
# repository. They were made for a view where a ship fills the screen. The same
# ship as the game sails, voxel for voxel, made twice as fine: her edges and
# the steps of her curves rounded off, and her timber drawn in at that grain.
# Her side is strakes with a seam between each, butts and trenails; her deck
# is planks with a line of pitch between them and nails at their ends; the
# bulwarks have their stanchions, the masts their hoops, the sails their
# cloths. Cloth keeps its shape exactly, so sails set and furl as at sea.
# --------------------------------------------------------------------------

FINE = 2


def _blur(occ: np.ndarray) -> np.ndarray:
    """How much of the space about each voxel is filled: 1 deep inside, 3/4 on a flat face, less on an edge."""
    o = np.pad(occ.astype(np.float32), 1)
    o[0] = o[1]                                              # what stands in the water goes on down into it
    for axis in range(3):
        o = (np.roll(o, 1, axis) + 2 * o + np.roll(o, -1, axis)) * 0.25
    return o[1:-1, 1:-1, 1:-1]


def fine(vol: Vol, shell: dict | None = None, kind: str | None = None, K: int = FINE) -> Vol:
    """vol made K times finer. shell is build_ship's note of what the hull's own voxels are;
    kind is a rig's kind ('square', 'foreaft', 'flag'), which says which way its cloths run."""
    up = lambda m: m.repeat(K, 0).repeat(K, 1).repeat(K, 2)
    H, L, W = vol.a.shape[:3]
    a, t = up(vol.a), up(vol.t)
    cloth = (vol.t[..., 0] >= 1) & (vol.t[..., 0] <= 4)
    body = (vol.a[..., 3] > 0) & ~cloth
    # what is thick enough to round: whatever is part of a solid block two voxels each way
    p = np.pad(body, 1)
    blk = np.ones((H + 1, L + 1, W + 1), bool)
    for dz, dy, dx in np.ndindex(2, 2, 2):
        blk &= p[dz:dz + H + 1, dy:dy + L + 1, dx:dx + W + 1]
    thick = np.zeros_like(body)
    for dz, dy, dx in np.ndindex(2, 2, 2):
        thick |= blk[dz:dz + H, dy:dy + L, dx:dx + W]
    occ, thickF, clothF = up(body), up(thick), up(cloth)
    del p, blk
    # round her off: an edge or a corner of something thick goes, and the inside of a step is filled
    f = _blur(occ)
    gone = thickF & (f < 0.6)
    occ &= ~gone
    a[gone] = 0
    t[gone] = 0
    near = np.zeros_like(occ)
    solid = occ & thickF
    for axis in range(3):
        for d in (1, -1):
            near |= np.roll(solid, d, axis)
    fill = ~occ & ~clothF & ~gone & (f > 0.42) & near
    fill[0] = fill[-1] = False; fill[:, 0] = fill[:, -1] = False; fill[:, :, 0] = fill[:, :, -1] = False
    todo = fill.copy()
    for axis, d in ((2, 1), (2, -1), (1, 1), (1, -1), (0, 1), (0, -1)):   # it is made of what stands beside it, or failing that under it
        src = np.roll(occ, d, axis) & todo
        a[src] = np.roll(a, d, axis)[src]
        t[src] = np.roll(t, d, axis)[src]
        todo &= ~src
    fill &= ~todo
    occ |= fill
    del near, solid, todo, f

    Z, Y, X = np.ogrid[:H * K, :L * K, :W * K]
    z, y, x = Z // K, Y // K, X // K                         # the voxel of the ship as built that each came from
    k = np.ones(occ.shape, np.float32)
    rgb = a[..., :3]
    lit = (rgb[..., 0] >= 238) & (rgb[..., 1] >= 204) & (rgb[..., 2] < 191)     # lantern and window glass: left as it is
    # light on what stands proud and shadow in the creases
    fb = _blur(occ | clothF)
    k *= np.clip(1 + 0.55 * (0.72 - fb), 0.88, 1.12)
    deep = fb > 0.999                                        # never seen: left plain, which packs smaller
    del fb
    noise = _hash3(X, Y, Z)
    mat = np.zeros(occ.shape, np.uint8)
    if shell is not None:
        mat = up(shell["mat"][:H])
        mat[fill | gone] = 0
        strake = shell["strake"][:H].repeat(K, 0).repeat(K, 1)[:, :, None]          # per row and frame
        # her side: strakes two voxels deep, so four rows of this grain, the lowest of them the seam
        m = (mat == SHELL_SIDE) & (strake >= 0)
        row = strake // 2
        pos = (strake % 2) * K + Z % K
        run = y + row * 13
        k[m] *= (0.955 + 0.09 * _hash3(Y // 6 + row * 7, Z, X * 0))[m]
        k[m & (pos == 0)] *= 0.76
        k[m & (pos == 2 * K - 1)] *= 1.05
        butt = m & (run % 15 == 0)
        k[butt & (Y % K == 0)] *= 0.85                       # the butt is a line, not a voxel
        k[butt & (Y % K != 0)] *= 1 / 0.86
        nail = m & (run % 5 == 2)
        k[nail & (Y % K == 0) & (pos == 1)] *= 0.7           # trenails, two to a frame
        k[nail & (Y % K == K - 1) & (pos == 2)] *= 0.7
        m = (mat == SHELL_SIDE) & (strake < 0)               # tarred below the waterline
        k[m] *= (0.95 + 0.1 * _hash3(Y // 4, Z, X * 0 + 5))[m]
        # the deck: planks three voxels wide with a seam voxel between; the seam becomes a line of pitch
        m = mat == SHELL_DECK
        px = np.floor(x - (W - 1) / 2 + 300.5).astype(np.int64)
        plank, rem = px // 3, (y + (px // 3) * 11) % 19
        seam = m & (px % 3 == 0)
        half = seam & (X % K != 0) & np.roll(m, -1, 2)
        rgb[half] = np.roll(rgb, -1, 2)[half]                # the rest of the seam's voxel is the plank beside it
        k[half] = np.roll(k, -1, 2)[half] * 1.06
        k[seam & (X % K == 0)] *= 0.66
        board = m & ~(seam & (X % K == 0))
        k[board] *= (0.96 + 0.08 * _hash3(X, Y // 7 + plank * 5, Z * 0 + 2))[board]
        butt = board & (rem == 0) & ~seam
        end = butt & (Y % K != 0) & np.roll(m, -1, 1)
        rgb[end] = np.roll(rgb, -1, 1)[end]
        k[butt & (Y % K == 0)] *= 0.78
        col = (px % 3) * K + X % K                           # across the plank: 0 the pitch, then the wood
        nail = board & ((col == 2) | (col == 3 * K - 2)) & (((rem == 1) & (Y % K == K - 1)) | ((rem == 18) & (Y % K == 0)))
        k[nail] *= 0.6
        # inside the bulwarks: boards, and a stanchion every three art px
        m = mat == SHELL_INNER
        k[m & (Z % (2 * K) == 0)] *= 0.86
        k[m & (y % 6 == 0) & (Y % K == 0)] *= 1.16
        k[m & (y % 6 == 0) & (Y % K != 0)] *= 0.84
        # the cap rail: lengths scarphed end to end
        m = mat == SHELL_CAP
        k[m] *= (0.96 + 0.08 * _hash3(Y // 5, X, Z * 0 + 9))[m]
        k[m & (y % 14 == 0) & (Y % K == 0)] *= 0.8
    kindt = t[..., 0]
    # masts: a grain up and down, and hoops
    m = (kindt == MAST) & thickF
    k[m] *= (0.94 + 0.12 * _hash3(X, Y, Z // 7))[m]
    k[m & (Z % 16 == 0)] *= 0.78
    # sails: cloths sewn edge to edge; a furled one is lashed with gaskets
    across = X if kind == "square" else Y
    m = (kindt == SAIL_A) | (kindt == SAIL_B)
    k[m] *= (0.985 + 0.03 * noise)[m]
    k[m & (across % 8 == 0)] *= 0.9
    m = (kindt == SAIL_A + 2) | (kindt == SAIL_B + 2)
    k[m & (across % 12 == 0)] *= 0.72
    # everything else: a little grain
    m = (mat == 0) & (kindt == 0)
    k[m] *= (0.97 + 0.06 * noise)[m]
    k[lit | deep] = 1
    a[..., :3] = np.clip(rgb.astype(np.float32) * k[..., None], 0, 255).astype(np.uint8)
    a[~(occ | clothF)] = 0
    out = Vol(W * K, L * K, H * K)
    out.a, out.t, out.res = a, t, vol.res * K
    return out


def pack_slices(vol: Vol):
    """Lay a volume's slices out close: each slice's box of what is set in it, packed in rows.
    Returns the boxes, [atlas x, atlas y, x, y, w, h] for each slice or None for an empty one,
    and a function that lays out an array of slices (z, y, x, 4) the same way."""
    alpha = vol.a[..., 3] > 0
    boxes = []
    for z in range(vol.H):
        ys, xs = alpha[z].any(1), alpha[z].any(0)
        if not ys.any():
            boxes.append(None)
            continue
        y0, y1 = int(np.argmax(ys)), vol.L - int(np.argmax(ys[::-1]))
        x0, x1 = int(np.argmax(xs)), vol.W - int(np.argmax(xs[::-1]))
        boxes.append((x0, y0, x1 - x0, y1 - y0))
    live = [z for z in range(vol.H) if boxes[z]]
    area = sum((boxes[z][2] + 1) * (boxes[z][3] + 1) for z in live)
    aw = min(MAX_ATLAS, max(max(boxes[z][2] for z in live), int(math.sqrt(area) * 1.1)))
    rects = [None] * vol.H
    ax = ay = shelf = 0
    for z in sorted(live, key=lambda z: -boxes[z][3]):      # tallest first, on shelves
        bx, by, bw, bh = boxes[z]
        if ax + bw > aw:
            ax, ay, shelf = 0, ay + shelf + 1, 0
        rects[z] = [ax, ay, bx, by, bw, bh]
        ax += bw + 1
        shelf = max(shelf, bh)
    ah = ay + shelf
    assert ah <= MAX_ATLAS, "a fine atlas is too tall"

    def lay(arr: np.ndarray) -> Image.Image:
        out = np.zeros((ah, aw, 4), np.uint8)
        for z, r in enumerate(rects):
            if r:
                out[r[1]:r[1] + r[5], r[0]:r[0] + r[4]] = arr[z, r[3]:r[3] + r[5], r[2]:r[2] + r[4]]
        return Image.fromarray(out, "RGBA")
    return rects, lay


def write_fine(name: str, parts: list[tuple[str, Vol, dict]], out: Path) -> int:
    """Write a ship's fine model: packed strips for the hull and each rig, and out/<name>.js saying where
    everything is. parts is [(file name, volume, what the game's manifest says of it)], hull first."""
    out.mkdir(exist_ok=True)
    entries, size = [], 0
    for stem, vol, meta in parts:
        rects, lay = pack_slices(vol)
        solid = vol.a[..., 3] > 0
        n = np.asarray(normals_strip(vol)).reshape(vol.L, vol.H, vol.W, 4).transpose(1, 0, 2, 3).copy()
        n[..., :3] = (n[..., :3] & 0xF8) | 4                 # the light has five steps: the low bits are only weight
        n[~solid] = 0
        e = dict(file=f"assets/hd/{stem}.png", normals=f"assets/hd/{stem}_n.png", w=vol.W, h=vol.L, count=vol.H,
                 res=vol.res, **meta)
        strips = [(e["file"], vol.a), (e["normals"], n)]
        if vol.has_tags():
            tags = np.zeros(vol.t.shape[:3] + (4,), np.uint8)
            tags[..., :2] = vol.t
            tags[..., 3] = 255
            e["tags"] = f"assets/hd/{stem}_t.png"
            strips.append((e["tags"], tags))
        for f, arr in strips:
            lay(arr).save(ROOT / f, optimize=True)
            size += (ROOT / f).stat().st_size
        e["rects"] = rects
        entries.append(e)
    (out / f"{name}.js").write_text(
        f"// Generated by tools/build_assets.py: the {name} at {entries[0]['res']} voxels to the art pixel, for the inventory\n"
        "// (src/client/shipstack.js). As assets/manifest.js, but the slices are packed close: rects gives, for each slice\n"
        "// from the water up, [x and y in the strip, x and y in the slice, width, height] of what is set in it, or null.\n"
        "// hull.crew is where the game's sailors stood (the fine hull has none): [across, forward, up] in half art px from the\n"
        "// hull's centre at the water, the way each faces (degrees from the bow) and which figure tools/build_crew.mjs would carve.\n"
        "export default " + json.dumps(dict(hull=entries[0], rigs=entries[1:]), separators=(",", ":")) + ";\n")
    return size


# --------------------------------------------------------------------------
# Normals: a matching strip the game lights at run time, so the sun stays
# fixed in the world while the object turns. (The sprite-stacking tool's
# --normals flag writes the same kind of strip.)
# --------------------------------------------------------------------------

def normals_strip(vol: Vol) -> Image.Image:
    occ = (vol.a[..., 3] > 0).astype(np.float32)            # z, y, x
    pad = 4
    o = np.pad(occ, pad)
    o[:pad] = o[pad]                                         # whatever stands on the ground continues into it
    kernel = (1, 2, 3, 2, 1)
    for axis in range(3):
        o = sum(np.roll(o, i - 2, axis) * k for i, k in enumerate(kernel)) / 9.0
    gz, gy, gx = np.gradient(o)
    n = -np.stack([gx, gy, gz], -1)[pad:-pad, pad:-pad, pad:-pad]
    ln = np.linalg.norm(n, axis=-1, keepdims=True)
    n = np.where(ln > 1e-4, n / np.maximum(ln, 1e-6), np.array([0.0, 0.0, 1.0]))
    rgb = np.clip((n * 0.5 + 0.5) * 255.0 + 0.5, 0, 255).astype(np.uint8)
    rgba = np.concatenate([rgb, np.full(rgb.shape[:3] + (1,), 255, np.uint8)], -1)
    rgba[occ == 0] = (128, 128, 255, 255)
    return Image.fromarray(np.concatenate(list(rgba), axis=1), "RGBA")


# --------------------------------------------------------------------------
# Preview (the same loop the game runs: rotate, squash, lift 1px per slice)
# --------------------------------------------------------------------------

def render(vol: Vol, deg: float, squash: float = 0.75) -> Image.Image:
    d = int(math.ceil(math.hypot(vol.W, vol.L))) + 2
    out = Image.new("RGBA", (d, d + vol.H), (0, 0, 0, 0))
    for z in range(vol.H):
        sl = Image.fromarray(vol.a[z], "RGBA").rotate(-deg, Image.NEAREST, expand=True)
        sl = sl.resize((sl.width, max(1, int(round(sl.height * squash)))), Image.NEAREST)
        out.alpha_composite(sl, ((d - sl.width) // 2, vol.H + (d - sl.height) // 2 - z))
    return out


MAX_ATLAS = 4096                          # widest texture every GPU can take


def atlas(strip: Image.Image, vol: Vol, cols: int) -> Image.Image:
    """Re-lay a horizontal strip of slices as rows of `cols` slices, ground slice first."""
    rows = -(-vol.H // cols)
    out = Image.new("RGBA", (cols * vol.W, rows * vol.L), (0, 0, 0, 0))
    for z in range(vol.H):
        sl = strip.crop((z * vol.W, 0, (z + 1) * vol.W, vol.L))
        out.paste(sl, ((z % cols) * vol.W, (z // cols) * vol.L))
    return out


def check_sheet(items: dict[str, Vol], path: Path, scale: int = 3):
    angles = [0, 45, 90, 135, 180, 225, 270, 315]
    rows = []
    for name, vol in items.items():
        tiles = [render(vol, a) for a in angles]
        w = sum(t.width for t in tiles)
        h = max(t.height for t in tiles)
        row = Image.new("RGBA", (w, h), (27, 84, 122, 255))
        x = 0
        for t in tiles:
            row.alpha_composite(t, (x, h - t.height))
            x += t.width
        rows.append(row)
    W = max(r.width for r in rows)
    Hh = sum(r.height for r in rows)
    sheet = Image.new("RGBA", (W, Hh), (27, 84, 122, 255))
    y = 0
    for r in rows:
        sheet.alpha_composite(r, (0, y))
        y += r.height
    sheet = sheet.resize((sheet.width * scale, sheet.height * scale), Image.NEAREST)
    sheet.save(path)


def write_manifest(manifest: dict):
    (OUT / "manifest.js").write_text(
        "// Generated by tools/build_assets.py. w/h are one slice, count is the number of slices,\n"
        "// laid out `cols` to a row, ground slice first. res is voxels per art pixel.\n"
        "// tags: R is the kind of voxel (1/2 sail of group A/B, 3/4 that group furled),\n"
        "// G how far along the sail it is (0-255) or which row of the furled bundle.\n"
        "// Kind 6 is a mast or its shrouds, G which mast (1 fore, 2 main, 3 mizzen); mastBase is the\n"
        "// slice each one steps on at the deck. Kinds 5 and 7 are the starboard and port anchors on their catheads, kind 11 the oars. catheads gives where\n"
        "// each cable leaves the ship: art px forward of the hull's centre, across (+x in a slice), up.\n"
        "// Rigs (parent set) turn about their mast: along is the mast's distance forward of\n"
        "// the hull's centre in art px, zBase the slice they start at, sails each square\n"
        "// sail's head and foot slices, reach how far aft a fore-and-aft sail or flag runs.\n"
        "// A hull has nobody on deck: her crew is where each of her company stands, for src/client/deckcrew.js: [across, forward, up]\n"
        "// in art px from the hull's middle at the water, the way he faces (degrees from the bow), who he is (helm, captain,\n"
        "// lookout or hand), his shirt and hat (colors by name), and how far aft and forward of there he can walk.\n"
        "// Kinds 8, 9 and 10 are what a fitting may change on her: her bottom, her side's planking, a gun's barrel (G 1 at\n"
        "// the muzzle to 11 at the breech, 12 the knob); kind 12 a gun's carriage (G 2 to 7 inboard from her side, + 10 its bed,\n"
        "// + 20 the step under the breech). <ship>_fit_<fitting> is a fitting that shows on her (fitting, fitOf),\n"
        "// in the hull's own frame from slice zBase up, drawn with her when she has it fitted. <rig>_fit_<fitting> is one that\n"
        "// goes with a rig (rigOf): cut out about the same mast, with that rig's own entries, it turns with its yards.\n"
        "export default " + json.dumps(manifest, indent=2) + ";\n"
    )


def save_atlas(image: Image.Image, path: Path):
    """Avoid compression-only changes across Pillow and zlib versions."""
    if path.exists():
        with Image.open(path) as old:
            if old.size == image.size and old.mode == image.mode and old.tobytes() == image.tobytes():
                return
    image.save(path, optimize=True)


def write_entry(manifest: dict, name: str, vol: Vol, **more):
    """One stack's atlas and normals written out, and its manifest entry."""
    cols = min(vol.H, max(1, MAX_ATLAS // vol.W))
    save_atlas(atlas(vol.strip(), vol, cols), OUT / f"{name}.png")
    save_atlas(atlas(normals_strip(vol), vol, cols), OUT / f"{name}_n.png")
    manifest[name] = dict(file=f"assets/{name}.png", normals=f"assets/{name}_n.png",
                          w=vol.W, h=vol.L, count=vol.H, cols=cols, res=vol.res, **more)
    print(f"{name:16s} {vol.W}x{vol.L} x{vol.H} slices at {vol.res}x, {cols} per row")


def scenery_items():
    items = {}
    items["island_a"] = build_island(7, 121, 26)
    items["island_b"] = build_island(23, 91, 20)
    items["island_c"] = build_island(41, 67, 16)
    for i, (seed, size) in enumerate(((3, 31), (11, 39), (19, 27))):
        items[f"rocks_{i}"] = build_rocks(seed, size)
    return items


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--preview", type=Path, default=None, nargs="?", const=ROOT / "check.png")
    ap.add_argument("--only", default=None)
    ap.add_argument("--fine", default=None, nargs="?", const="",
                    help="build the ships' fine models (assets/hd) and nothing else: all of them, or those named, comma separated")
    ap.add_argument("--flotsam", action="store_true",
                    help="build only the cargo adrift (flotsam_*) and update their entries in the existing manifest")
    ap.add_argument("--ships", default=None,
                    help="build only the ships named, comma separated (hull, rigs and fittings), and update their entries in the existing manifest")
    ap.add_argument("--scenery", action="store_true", help="rebuild the standalone islands and rocks")
    ap.add_argument("--poi", action="store_true",
                    help="build only what stands at a voyage's places (poi_*) and update their entries in the existing manifest")
    args = ap.parse_args()
    OUT.mkdir(exist_ok=True)
    if args.scenery and (args.flotsam or args.poi or args.ships or args.fine is not None or args.only):
        ap.error("run --scenery separately from other asset families")
    if args.poi:
        text = (OUT / "manifest.js").read_text()
        manifest = json.loads(text.split("export default ", 1)[1].rstrip().rstrip(";"))
        built, meta = poi_items()
        for name, vol in built.items():
            write_entry(manifest, name, vol, **meta[name], voyage=True)
        write_manifest(manifest)
        if args.preview:
            check_sheet(built, args.preview)
        return
    if args.flotsam or args.scenery:
        text = (OUT / "manifest.js").read_text()
        manifest = json.loads(text.split("export default ", 1)[1].rstrip().rstrip(";"))
        built = scenery_items() if args.scenery else flotsam_items()
        for name in [k for k in manifest if not args.scenery and k.startswith("flotsam_") and k not in built]:
            del manifest[name]                                          # a model no longer made
            for f in (OUT / f"{name}.png", OUT / f"{name}_n.png"):
                f.unlink(missing_ok=True)
        for name, vol in built.items():
            write_entry(manifest, name, vol)
        write_manifest(manifest)
        if args.preview:
            check_sheet(built, args.preview)
        return
    want_fine = lambda name: args.fine is not None and (not args.fine or name in args.fine.split(","))

    items: dict[str, Vol] = {}
    extra: dict[str, dict] = {}
    only_ships = args.ships.split(",") if args.ships else None
    for name in CLASSES:
        if only_ships and name not in only_ships:
            continue
        # a ship as built is bare timber; the merchantman keeps her company's livery
        if name == "trader":
            hull, rigs = build_ship(MERCHANT, CLASSES[name], dress=FULL_DRESS)
        else:
            hull, rigs = build_ship(dict(PLAYER, **TIMBER[name]), CLASSES[name])
        items[name] = hull.trimmed()
        extra[name] = dict(catheads=hull.catheads, mastBase=hull.mast_base, hull=hull.info)
        if hull.oars:
            extra[name]["oars"] = hull.oars
        if hull.jibs:
            extra[name]["jibs"] = [[round(float(x), 2) for x in j] for j in hull.jibs]
        # the game stands figures on her deck (src/client/deckcrew.js), so the hull is written with nobody aboard:
        # what was under each sculpted hand is put back
        bare = items[name]
        if name != "trader":                                    # what she can have fitted that shows on her
            hull.cls = name
            for fit, (fv, z0) in fitting_items(hull).items():
                items[f"{name}_fit_{fit}"] = fv
                extra[f"{name}_fit_{fit}"] = dict(fitting=fit, fitOf=name, zBase=z0)
        for s in hull.sailors:
            x, y, z = s["box"]
            bare.a[z:z + 7, y:y + 2, x:x + 2] = s["under"]
            bare.t[z:z + 7, y:y + 2, x:x + 2] = s["under_t"]
        # where each hand stands, for the figures the game draws there (src/client/deckcrew.js): [across, forward, up]
        # in art px from the hull's middle at the water, the way he faces (degrees from the bow), who he is (helm: the
        # captain at the wheel; captain: standing; lookout: in a mast's top; hand), his shirt and his hat (colors
        # by name), and how far aft and forward of there he can walk
        extra[name]["crew"] = [[round((s["box"][0] + 1 - bare.W / 2) / bare.res, 2), round((s["box"][1] + 1 - bare.L / 2) / bare.res, 2),
                                round(s["box"][2] / bare.res, 2), s["face"], *crew_role(s), *deck_beat(bare, rigs, s)] for s in hull.sailors]
        parts = None
        if want_fine(name):
            # the fine hull's crew, for tools/build_crew.mjs
            crew = []
            for s in hull.sailors:
                x, y, z = s["box"]
                u = 2 / bare.res                                       # units (half an art px) to the voxel
                crew.append([round((x + 1 - bare.W / 2) * u, 2), round((y + 1 - bare.L / 2) * u, 2), round(z * u, 2), s["face"], s["fig"]])
            parts = [(name, fine(bare, hull.shell), dict(crew=crew))]
        for rig in rigs:
            vol, meta = crop_rig(rig, hull.L)
            items[f"{name}_{rig['name']}"] = vol
            extra[f"{name}_{rig['name']}"] = dict(meta, parent=name)
            # what a fitting adds to this rig, cut out about the same mast and drawn with it (not a rig of her own:
            # no parent; rigOf says which rig it goes with)
            for fit, fv in rig["fits"].items():
                if name == "trader" or not fv.a[..., 3].any():
                    continue
                fvol, fmeta = crop_rig(dict(rig, vol=fv), hull.L)
                key = f"{name}_{rig['name']}_fit_{fit}"
                items[key] = fvol
                extra[key] = dict(fmeta, fitting=fit, fitOf=name, rigOf=f"{name}_{rig['name']}")
            if parts:
                parts.append((f"{name}_{rig['name']}", fine(vol, kind=meta["kind"]),
                              dict(kind=meta["kind"], along=meta["along"], zBase=meta["zBase"] * FINE)))
        if parts:
            # The game's sailor may stand inside a mast, where he is never seen: the place noted for a carved one is
            # out to port of it (and a captain who was at the wheel there stands by it instead).
            for c in parts[0][2]["crew"]:
                for _, _, m in parts[1:]:
                    if m["kind"] != "flag" and abs(c[0]) < 3 and abs(c[1] - m["along"] * 2) < 3 and not c[4].endswith("_look"):
                        c[0], c[4] = c[0] + 4.5, c[4].replace("_wheel", "_stand")      # +x is her port side
            size = write_fine(name, parts, OUT / "hd")
            print(f"{name:16s} fine: {parts[0][1].W}x{parts[0][1].L} x{parts[0][1].H} slices, {size / 1e6:.2f} MB")
    if args.fine is not None:
        return
    if only_ships:
        # just these ships: their entries rewritten where they stand in the manifest, any of theirs no longer built
        # taken out, and new ones added at the end
        text = (OUT / "manifest.js").read_text()
        old = json.loads(text.split("export default ", 1)[1].rstrip().rstrip(";"))
        ours = lambda k: any(k == s_ or k.startswith(s_ + "_") for s_ in only_ships)
        built = {}
        for name, vol in items.items():
            write_entry(built, name, vol, **extra.get(name, {}))
            if vol.has_tags():
                cols = built[name]["cols"]
                save_atlas(atlas(vol.tag_strip(), vol, cols), OUT / f"{name}_t.png")
                built[name]["tags"] = f"assets/{name}_t.png"
        manifest = {k: built.get(k, v) for k, v in old.items() if k in built or not ours(k)}
        manifest.update({k: v for k, v in built.items() if k not in manifest})
        write_manifest(manifest)
        return
    items.update(scenery_items())
    items.update(cove_items())
    items.update(cove_hd_items(items))
    poi, poi_meta = poi_items()
    items.update(poi)
    extra.update(poi_meta)
    items.update(flotsam_items())

    manifest = {}
    for name, vol in items.items():
        cols = min(vol.H, max(1, MAX_ATLAS // vol.W))
        save_atlas(atlas(vol.strip(), vol, cols), OUT / f"{name}.png")
        save_atlas(atlas(normals_strip(vol), vol, cols), OUT / f"{name}_n.png")
        manifest[name] = dict(file=f"assets/{name}.png", normals=f"assets/{name}_n.png",
                              w=vol.W, h=vol.L, count=vol.H, cols=cols, res=vol.res, **extra.get(name, {}))
        if name.startswith("cove_hd_"):
            manifest[name]["lazy"] = True    # loaded the first time a captain goes ashore
        if name.startswith("poi_"):
            manifest[name]["voyage"] = True  # loaded only on a voyage
        if vol.has_tags():
            save_atlas(atlas(vol.tag_strip(), vol, cols), OUT / f"{name}_t.png")
            manifest[name]["tags"] = f"assets/{name}_t.png"
        print(f"{name:16s} {vol.W}x{vol.L} x{vol.H} slices at {vol.res}x, {cols} per row")
    write_manifest(manifest)
    if args.preview:
        sel = {k: v for k, v in items.items() if not args.only or k.startswith(args.only)}
        check_sheet(sel, args.preview)
        print("preview:", args.preview)


if __name__ == "__main__":
    main()
