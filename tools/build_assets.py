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

Needs Pillow and NumPy.
"""
from __future__ import annotations

import argparse
import json
import math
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
        self.a = np.zeros((H, L, W, 4), np.uint8)

    def set(self, x, y, z, c):
        x, y, z = int(round(x)), int(round(y)), int(round(z))
        if 0 <= x < self.W and 0 <= y < self.L and 0 <= z < self.H:
            self.a[z, y, x, :3] = c
            self.a[z, y, x, 3] = 255

    def clear(self, x, y, z):
        if 0 <= x < self.W and 0 <= y < self.L and 0 <= z < self.H:
            self.a[z, y, x] = 0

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
        v.a = self.a[:top].copy()
        return v

    def strip(self) -> Image.Image:
        return Image.fromarray(np.concatenate(list(self.a), axis=1), "RGBA")


# --------------------------------------------------------------------------
# Ship
# --------------------------------------------------------------------------

PLAYER = dict(
    tar="#2b2422", hull_a="#5d3c25", hull_b="#70482b", wale="#d9a43e",
    accent="#9c3427", accent_b="#84291f", cap="#c08a57",
    deck_a="#cfa56e", deck_b="#bb8f5a", fill="#7b5334",
    mast="#6f4a2d", mast_b="#573822", spar="#4a3020",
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


def build_ship(sail_level: int, P: dict) -> Vol:
    C = {k: hexc(v) for k, v in P.items() if isinstance(v, str)}
    W, L, H = 35, 89, 62
    v = Vol(W, L, H)
    cx = W // 2
    HL = 62                      # hull length
    y0 = (L - HL) // 2           # stern
    BMAX = 9.7

    def deck_h(s):
        if s < 0.12:
            return 11            # poop
        if s < 0.30:
            return 9             # quarterdeck
        if s > 0.80:
            return 8             # forecastle
        return 6                 # waist

    def half_beam(s, z):
        if s < 0 or s > 1:
            return -1
        stern = 0.72 + 0.28 * smooth(s / 0.34)
        t = max(0.0, (s - 0.56) / 0.44)
        bow = max(0.0, 1 - t ** 2.2) ** 0.72
        flare = 0.76 + 0.24 * min(1.0, z / 5)
        return BMAX * stern * bow * flare

    # ---- hull mask per layer
    HZ = 14
    mask = np.zeros((HZ, L, W), bool)
    for z in range(HZ):
        for y in range(L):
            s = (y - y0) / HL
            if s < 0 or s > 1:
                continue
            if z > deck_h(s) + 2:
                continue
            if s < max(0, 3 - z) * 0.014:      # stern tucks in near the water
                continue
            rake = 0.92 + 0.08 * min(1.0, z / 6)
            hb = half_beam(s / rake, z)
            if hb < 0.45:
                continue
            for x in range(W):
                if abs(x - cx) <= hb:
                    mask[z, y, x] = True

    def hull_col(z, s):
        dh = deck_h(s)
        if z == dh + 2:
            return C["cap"]
        if z <= 1:
            return C["tar"] if z == 0 else shade(C["tar"], 1.25)
        if z == 4:
            return C["wale"]
        if z >= 7:
            return C["accent"] if z % 2 else C["accent_b"]
        return C["hull_a"] if z % 2 else C["hull_b"]

    for z in range(HZ):
        m = mask[z]
        inner = np.zeros_like(m)
        inner[1:-1, 1:-1] = m[1:-1, 1:-1] & m[:-2, 1:-1] & m[2:, 1:-1] & m[1:-1, :-2] & m[1:-1, 2:]
        for y in range(L):
            s = (y - y0) / HL
            dh = deck_h(s)
            for x in range(W):
                if not m[y, x]:
                    continue
                if not inner[y, x]:
                    v.set(x, y, z, hull_col(z, s))
                elif z == dh:
                    plank = C["deck_b"] if (x - cx) % 3 == 0 else C["deck_a"]
                    if (x * 7 + y * 3) % 23 == 0:
                        plank = shade(plank, 0.9)
                    v.set(x, y, z, plank)
                elif z < dh:
                    v.set(x, y, z, C["fill"])

    def y_at(s):
        return int(round(y0 + s * HL))

    def edge_x(y, z):
        xs = np.nonzero(mask[z, y])[0]
        return (int(xs[0]), int(xs[-1])) if len(xs) else None

    # ---- gun ports and cannon
    for s in (0.36, 0.44, 0.52, 0.60, 0.68):
        y = y_at(s)
        for yy in (y, y + 1):
            e = edge_x(yy, 5)
            if not e:
                continue
            for side, x in ((-1, e[0]), (1, e[1])):
                v.set(x, yy, 5, C["iron"])
                v.set(x + side, yy, 5, C["iron_b"])
                v.set(x + 2 * side, yy, 5, C["iron"])

    # ---- stern: windows, trim, lantern, rudder
    ys = y0
    for z in range(5, 12):
        e = edge_x(ys + (1 if z < 3 else 0), z)
        if not e:
            continue
        for x in range(e[0] + 1, e[1]):
            if z in (8, 11):
                v.set(x, ys, z, C["gold"])
            elif z in (6, 7, 9, 10) and (x - cx) % 3 != 0:
                v.set(x, ys, z, C["glass"])
    # quarter-gallery windows on the sides of the stern castle
    for z in (9, 10):
        for y in (ys + 4, ys + 5, ys + 8, ys + 9):
            e = edge_x(y, z)
            if e:
                v.set(e[0], y, z, C["glass"])
                v.set(e[1], y, z, C["glass"])
    v.box(cx, cx, ys - 1, ys, 0, 4, C["tar"])                   # rudder
    v.box(cx, cx, ys, ys, 14, 16, C["spar"])                    # lantern post
    v.box(cx - 1, cx + 1, ys - 1, ys, 17, 18, C["glass"])
    v.box(cx - 1, cx + 1, ys - 1, ys, 19, 19, C["gold"])

    # ---- cabin bulkhead facing the waist: door and windows
    yb = max(y for y in range(L) if deck_h((y - y0) / HL) == 9 and (y - y0) / HL >= 0)
    for z in (7, 8):
        v.set(cx, yb, z, C["spar"])
        v.set(cx - 1, yb, z, C["spar"])
        for dx in (-5, -4, 4, 5):
            v.set(cx + dx, yb, z, C["glass"])
    # steps up to the quarterdeck
    for dx in (-7, 7):
        v.box(cx + dx - 1, cx + dx, yb + 1, yb + 2, 7, 7, C["deck_b"])
        v.box(cx + dx - 1, cx + dx, yb + 1, yb + 1, 8, 8, C["deck_b"])

    # ---- deck furniture
    hy = y_at(0.575)
    for y in range(hy - 3, hy + 4):                               # cargo hatch grating
        for x in range(cx - 3, cx + 4):
            edge = y in (hy - 3, hy + 3) or x in (cx - 3, cx + 3)
            v.set(x, y, 7, C["spar"] if edge or (x + y) % 2 else C["mast_b"])
    for (bx, by) in ((cx - 6, y_at(0.40)), (cx + 5, y_at(0.64)), (cx + 5, y_at(0.66) + 1)):
        v.box(bx, bx + 1, by, by + 1, 7, 8, C["hull_b"])            # barrels
        v.box(bx, bx + 1, by, by + 1, 9, 9, C["cap"])
    v.box(cx - 7, cx - 5, y_at(0.66), y_at(0.66) + 2, 7, 8, shade(C["deck_b"], 0.82))  # crate
    v.box(cx - 7, cx - 5, y_at(0.66), y_at(0.66) + 2, 9, 9, shade(C["deck_a"], 0.95))
    wy = y_at(0.27)                                                # ship's wheel
    v.box(cx, cx, wy, wy, 10, 11, C["spar"])
    v.box(cx - 1, cx + 1, wy, wy, 12, 12, C["gold"])
    v.box(cx, cx, wy, wy, 13, 13, C["gold"])
    v.box(cx - 2, cx + 2, y_at(0.88), y_at(0.88) + 1, 9, 9, C["spar"])   # capstan / bitts
    v.box(cx - 1, cx + 1, y_at(0.88), y_at(0.88) + 1, 10, 10, C["mast"])
    for side in (-1, 1):                                           # anchors at the bow
        e = edge_x(y_at(0.86), 5)
        if e:
            x = e[0] if side < 0 else e[1]
            v.box(x + side, x + side, y_at(0.86), y_at(0.86) + 1, 3, 6, C["iron"])
            v.set(x + side, y_at(0.86) - 1, 3, C["iron"])
            v.set(x + side, y_at(0.86) + 2, 3, C["iron"])

    # ---- bowsprit and figurehead
    bow = y0 + HL
    v.tube((cx, bow - 6, 10), (cx, bow + 12, 16), 0.8, C["mast"])
    v.box(cx, cx, bow - 1, bow + 1, 6, 8, C["gold"])
    v.set(cx, bow + 2, 8, C["gold"])

    # ---- masts
    masts = dict(fore=(y_at(0.745), 47), main=(y_at(0.47), 56), mizzen=(y_at(0.205), 41))

    def mast(my, top, base):
        for z in range(base, top + 1):
            col = C["mast_b"] if z % 7 == 0 else C["mast"]
            v.set(cx, my, z, col)
            if z < top - 6:
                for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                    v.set(cx + dx, my + dy, z, col)
            else:
                v.set(cx, my - 1, z, col)

    def nest(my, z):
        for dy in range(-3, 4):
            for dx in range(-3, 4):
                d = dx * dx + dy * dy
                if d <= 7.5:
                    v.set(cx + dx, my + dy, z, C["spar"])
                    if d >= 4:
                        v.set(cx + dx, my + dy, z + 1, C["cap"])

    BRACE = 0.40                                                   # yards are braced round so the sails show from the side
    bc, bs = math.cos(BRACE), math.sin(BRACE)

    def put(my, xr, yr, z, col):
        """Set a voxel given coordinates relative to the mast, before bracing."""
        v.set(cx + xr * bc - yr * bs, my + xr * bs + yr * bc, z, col)

    def halves(lo, hi):
        return [lo + i * 0.5 for i in range(int(round((hi - lo) * 2)) + 1)]

    def square_sail(my, z_top, z_bot, hw_top, hw_bot, bulge, set_, emblem=False, band=0):
        for xr in halves(-hw_top - 1, hw_top + 1):                 # the yard
            for yr in (2, 2.5, 3):
                put(my, xr, yr, z_top, C["spar"])
        if not set_:                                               # furled on the yard
            for xr in halves(-hw_top + 1, hw_top - 1):
                tie = int(math.floor(xr + 0.25)) % 4 == 0
                for yr in (2, 2.5, 3):
                    put(my, xr, yr, z_top - 1, C["rope"] if tie else C["sail_c"])
                    put(my, xr, yr, z_top - 2, C["rope"] if tie else C["sail"])
            return
        rows = z_top - z_bot
        prev = {}
        for z in range(z_bot, z_top):
            t = (z - z_bot) / rows                                 # 0 foot .. 1 head
            hw = lerp(hw_bot, hw_top, t)
            for xr in halves(-int(hw), int(hw)):
                xi = int(math.floor(xr + 0.25))
                u = xr / max(1.0, hw)
                b = bulge * math.sin(math.pi / 2 * min(1.0, (1 - t) * 1.7)) * (1 - 0.6 * u * u)
                if t < 0.12:
                    b *= 0.85
                col = C["sail"]
                if P["stripes"] and ((xi + 100) // 3) % 2 == 0:
                    col = C["sail_b"]
                elif not P["stripes"]:
                    if xi % 5 == 0:
                        col = C["sail_b"]                          # seams
                    if z == z_bot or abs(u) > 0.93:
                        col = C["sail_c"]                          # bolt rope
                if emblem:
                    er = (z_top - 3 - z) - band
                    ec = xi + 3
                    if 0 <= er < len(SKULL) and 0 <= ec < 7 and SKULL[er][ec] == "#":
                        col = C["emblem"]
                yy = 2 + int(round(b))
                lo = min(yy, prev.get(xr, yy))                     # bridge steps so the cloth has no holes
                hi = max(yy, prev.get(xr, yy)) + 1
                for yr in halves(lo, hi):
                    put(my, xr, yr, z, col)
                prev[xr] = yy

    full = sail_level >= 2
    some = sail_level >= 1

    fy, ftop = masts["fore"]
    my, mtop = masts["main"]
    zy, ztop = masts["mizzen"]
    mast(fy, ftop, 8)
    mast(my, mtop, 6)
    mast(zy, ztop, 9)
    nest(fy, 29)
    nest(my, 31)

    square_sail(fy, 28, 14, 11, 12, 4.0, full)
    square_sail(fy, 43, 31, 8, 10, 3.2, some)
    square_sail(my, 30, 13, 12, 13, 4.5, full, emblem=P["skull"], band=3)
    square_sail(my, 45, 33, 9, 11, 3.5, some)
    square_sail(my, 54, 47, 6, 8, 2.2, full)
    square_sail(zy, 37, 26, 7, 9, 3.0, some)

    # spanker: fore-and-aft sail on the mizzen, boom swung a little to starboard
    for i in range(0, 14):
        y = zy - 2 - i
        x = cx + int(round(i * 0.22))
        v.set(x, y, 13, C["spar"])
        v.set(x + 1, y, 13, C["spar"])
        if full:
            top = int(round(25 - i * 0.55))
            for z in range(14, top + 1):
                col = C["sail_b"] if (z % 4 == 0 or i == 13 or z == top) else C["sail"]
                if P["stripes"] and (z // 3) % 2 == 0:
                    col = C["sail_b"]
                v.set(x, y, z, col)
                v.set(x + 1, y, z, col)
        else:
            v.set(x, y, 14, C["sail_c"])
            v.set(x + 1, y, 14, C["sail_c"])

    # jib: triangular headsail from the bowsprit up to the foremast
    if some:
        ya, yb2 = fy + 3, bow + 11
        for y in range(ya, yb2 + 1):
            t = (y - ya) / (yb2 - ya)
            z_lo = int(round(lerp(13, 16.5, t)))
            z_hi = int(round(lerp(39, 16.5, t)))
            for z in range(z_lo, z_hi + 1):
                edge = z == z_hi or z == z_lo
                col = C["sail_c"] if edge else (C["sail_b"] if (y + z) % 6 == 0 else C["sail"])
                if P["stripes"] and ((z + y) // 3) % 2 == 0 and not edge:
                    col = C["sail_b"]
                v.set(cx, y, z, col)
                v.set(cx + 1, y, z, col)
    else:
        v.tube((cx, fy + 2, 39), (cx, bow + 11, 16.5), 0.5, C["rope"])

    # pennant streaming aft from the main top
    for i in range(0, 11):
        y = my - 1 - i
        x = cx + int(round(math.sin(i * 0.9) * 1.2))
        h = 3 if i < 6 else (2 if i < 9 else 1)
        for z in range(mtop + 1, mtop + 1 + h):
            col = C["flag"] if (i // 2) % 2 == 0 else C["flag_b"]
            v.set(x, y, z, col)
            v.set(x + 1, y, z, col)
    v.set(cx, my, mtop + 1, C["gold"])
    v.set(cx, my, mtop + 2, C["gold"])
    v.set(cx, my, mtop + 3, C["gold"])

    return v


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
GRASS = ["#3f8f4a", "#4fa652", "#62b85a", "#79c766", "#8fd472"]
ROCK = ["#5d626c", "#747a85", "#8d939d", "#a7adb6"]
LEAF = ["#2f7a45", "#3f9650", "#58b05c", "#7cc76a"]
TRUNK = ["#6b4a2e", "#7d5836"]


def palm(v: Vol, x, y, z0, h, lean, rng):
    ang = rng.random() * math.tau
    lx, ly = math.cos(ang) * lean, math.sin(ang) * lean
    for i in range(h):
        t = i / max(1, h - 1)
        px, py = x + lx * t * t, y + ly * t * t
        col = hexc(TRUNK[i % 2])
        v.set(px, py, z0 + i, col)
        v.set(px + 1, py, z0 + i, col)
        v.set(px, py + 1, z0 + i, col)
    tx, ty, tz = x + lx, y + ly, z0 + h
    for k in range(7):
        a = k / 7 * math.tau + rng.random() * 0.4
        for d in range(0, 8):
            droop = int(round((d / 7) ** 2 * 4))
            px, py = tx + math.cos(a) * d, ty + math.sin(a) * d
            col = hexc(LEAF[min(3, 3 - droop // 2 if d > 1 else 2)])
            v.set(px, py, tz - droop, col)
            v.set(px + 1, py, tz - droop, col)
            v.set(px, py + 1, tz - droop, col)
    v.ball(tx, ty, tz, 1.5, lambda dx, dy, dz: hexc(LEAF[2 if dz >= 0 else 1]))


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
        return hexc(LEAF[i])

    v.ball(x, y, cz, r, col)


def build_island(seed: int, size: int, peak: float, tower: bool) -> Vol:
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
                    col = hexc(SAND[min(2, z + (1 if h > 0.08 else 0))])
                elif rocky and z >= top - 3:
                    col = hexc(ROCK[min(3, max(0, 3 - (top - z)))])
                elif z == top:
                    col = hexc(GRASS[min(4, 1 + (top - 2) // 2)])
                    if (x * 5 + y * 3) % 13 == 0:
                        col = hexc(GRASS[min(4, 2 + (top - 2) // 2)])
                else:
                    col = hexc(GRASS[0]) if z >= top - 1 else hexc("#7a6a4a")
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

    tower_at = None
    if tower:
        p = spot(lambda x, y: hf[y, x] > 0.5 and abs(x - c) < size * 0.2 and abs(y - c) < size * 0.2)
        if p:
            tower_at = p
            placed.append(p)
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

    if tower_at:
        tx, ty = tower_at
        base = int(height[ty, tx]) - 1
        stone = [hexc("#8c8578"), hexc("#a39c8d"), hexc("#b9b2a2")]
        for z in range(base, base + 17):
            for dy in range(-5, 6):
                for dx in range(-5, 6):
                    d = math.hypot(dx, dy)
                    k = z - base
                    rad = 4.3 if k < 13 else 5.2
                    if d <= rad:
                        col = stone[(dx + dy + k * 2) % 3 if (k % 3) else 0]
                        if k >= 13 and d > 3.4 and k == 16 and (dx + dy) % 2 == 0:
                            continue                               # crenellations
                        if k in (6, 7, 10, 11) and 3.3 < d and (abs(dx) <= 0 or abs(dy) <= 0):
                            col = hexc("#ffe08a") if k in (10, 11) else hexc("#2c2a30")
                        if k >= 14 and d <= 3.4:
                            continue                               # open top
                        v.set(tx + dx, ty + dy, z, col)
        for z in range(base + 14, base + 22):                      # flag pole
            v.set(tx, ty, z, hexc("#4a3020"))
        for i in range(1, 7):
            for z in range(base + 19, base + 22):
                v.set(tx + i, ty, z, hexc("#c22f2f"))
                v.set(tx + i, ty + 1, z, hexc("#c22f2f"))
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
                        col = hexc(ROCK[i])
                        if z == 0:
                            col = hexc("#3d4a52")
                        v.set(ox + dx, oy + dy, z, col)
            if z == hgt - 1 and rng.random() < 0.6:
                v.set(ox, oy, z + 1, hexc(GRASS[2]))
                v.set(ox + 1, oy, z + 1, hexc(GRASS[3]))
    return v.trimmed()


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


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--preview", type=Path, default=None, nargs="?", const=ROOT / "check.png")
    ap.add_argument("--only", default=None)
    args = ap.parse_args()
    OUT.mkdir(exist_ok=True)

    items: dict[str, Vol] = {}
    for lvl in range(3):
        items[f"ship_s{lvl}"] = build_ship(lvl, PLAYER).trimmed()
    items["merchant"] = build_ship(2, MERCHANT).trimmed()
    items["island_a"] = build_island(7, 121, 26, True)
    items["island_b"] = build_island(23, 91, 20, False)
    items["island_c"] = build_island(41, 67, 16, False)
    for i, (seed, size) in enumerate(((3, 31), (11, 39), (19, 27))):
        items[f"rocks_{i}"] = build_rocks(seed, size)

    # every level of the ship must share one slice size so swapping never shifts it
    hmax = max(items[f"ship_s{l}"].H for l in range(3))
    for l in range(3):
        vol = items[f"ship_s{l}"]
        if vol.H < hmax:
            pad = Vol(vol.W, vol.L, hmax)
            pad.a[: vol.H] = vol.a
            items[f"ship_s{l}"] = pad

    manifest = {}
    for name, vol in items.items():
        vol.strip().save(OUT / f"{name}.png", optimize=True)
        normals_strip(vol).save(OUT / f"{name}_n.png", optimize=True)
        manifest[name] = dict(file=f"assets/{name}.png", normals=f"assets/{name}_n.png", w=vol.W, h=vol.L, count=vol.H)
        print(f"{name:10s} {vol.W}x{vol.L} x{vol.H} slices")
    (OUT / "manifest.js").write_text(
        "// Generated by tools/build_assets.py. w/h are one slice, count is the number of slices.\n"
        "export default " + json.dumps(manifest, indent=2) + ";\n"
    )
    if args.preview:
        sel = {k: v for k, v in items.items() if not args.only or k.startswith(args.only)}
        check_sheet(sel, args.preview)
        print("preview:", args.preview)


if __name__ == "__main__":
    main()
