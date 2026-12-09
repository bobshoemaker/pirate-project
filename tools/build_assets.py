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

PLAYER = dict(
    tar="#2b2422", hull_a="#5d3c25", hull_b="#70482b", wale="#d9a43e",
    accent="#9c3427", accent_b="#84291f", cap="#c08a57",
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


def build_ship(P: dict, R: int = 2) -> tuple[Vol, list[dict]]:
    """A three-masted ship at R voxels per art pixel. Same size in art pixels
    whatever R is; a higher R only adds detail.

    Every sail is built both set and furled. Sail voxels carry a tag, and the
    game shows or hides them to animate the sails being set or taken in.

    Returns the hull and its rigs. Each rig (a mast's yards and square sails,
    the spanker, the pennant) is its own small stack that the game turns about
    its mast to trim it to the wind."""
    C = {k: hexc(v) for k, v in P.items() if isinstance(v, str)}
    W, L, H = 37 * R, 90 * R, 64 * R
    v = Vol(W, L, H)
    v.res = R
    cx = (W - 1) / 2             # the keel runs between two voxel columns, so the hull is symmetric
    HL = 62 * R                  # hull length
    y0 = (L - HL) // 2           # stern
    bow = y0 + HL
    BMAX = 9.7 * R
    xs = np.arange(W)

    def S(y):
        return (y + 0.5 - y0) / HL

    def y_at(s):
        return int(round(y0 + s * HL))

    def deck_h(s):
        if s < 0.12:
            return 11 * R        # poop
        if s < 0.30:
            return 9 * R         # quarterdeck
        if s > 0.80:
            return 8 * R         # forecastle
        return 6 * R             # waist

    def half_beam(s, za):
        if s < 0 or s > 1:
            return -1
        stern = 0.72 + 0.28 * smooth(s / 0.34)
        t = max(0.0, (s - 0.56) / 0.44)
        bowf = max(0.0, 1 - t ** 2.2) ** 0.72
        flare = 0.76 + 0.24 * min(1.0, za / 5)
        return BMAX * stern * bowf * flare

    def jit(*k):
        """A steady pseudo-random number in [0, 1) for plank-to-plank variation."""
        h = 2166136261
        for n in k:
            h = ((h ^ (int(n) & 0xFFFFFFFF)) * 16777619) & 0xFFFFFFFF
        return (h >> 8) / float(1 << 24)

    # ---- hull mask per layer
    HZ = 13 * R + 1
    mask = np.zeros((HZ, L, W), bool)
    for z in range(HZ):
        za = (z + 0.5) / R
        for y in range(L):
            s = S(y)
            if s < 0 or s > 1 or z > deck_h(s) + 2 * R:
                continue
            if s < max(0.0, 3 - za) * 0.014:     # stern tucks in near the water
                continue
            rake = 0.92 + 0.08 * min(1.0, za / 6)
            hb = half_beam(s / rake, za)
            if hb < 0.6:
                continue
            mask[z, y] = np.abs(xs - cx) <= hb

    def erode(m):
        e = np.zeros_like(m)
        e[1:-1, 1:-1] = m[1:-1, 1:-1] & m[:-2, 1:-1] & m[2:, 1:-1] & m[1:-1, :-2] & m[1:-1, 2:]
        return e

    WALE = (5 * R, 5 * R + 1)

    def hull_col(z, y, s):
        dh = deck_h(s)
        top = dh + 2 * R
        if z == top:
            return C["cap"]
        if z == top - 1:
            return C["gold"]                       # a thin gilded line under the cap rail
        if z <= 1:
            return shade(C["tar"], 0.9)
        if z <= 3:
            return C["tar"]
        if z in WALE:
            return C["wale"]
        row = z // 2
        seg = (y + row * 13) // 15                 # planks butt end to end along the hull
        k = 0.95 + 0.09 * jit(seg, row, 7)
        if z >= 6 * R:
            base = C["accent"] if row % 2 else C["accent_b"]
        else:
            base = C["hull_a"] if row % 2 else C["hull_b"]
        return shade(base, k)

    inner_wall = shade(C["accent_b"], 0.78)
    for z in range(HZ):
        m = mask[z]
        e1 = erode(m)
        e2 = erode(e1)
        for y in range(L):
            if not m[y].any():
                continue
            s = S(y)
            dh = deck_h(s)
            top = dh + 2 * R
            for x in np.nonzero(m[y])[0]:
                if not e1[y, x]:
                    v.set(x, y, z, hull_col(z, y, s))
                elif not e2[y, x]:
                    if z == top:
                        v.set(x, y, z, C["cap"])
                    elif z > dh:
                        v.set(x, y, z, inner_wall)
                    else:
                        v.set(x, y, z, hull_col(z, y, s))
                elif z == dh:
                    px = int(math.floor(x - cx + 0.5 + 300))
                    plank = px // 3
                    if px % 3 == 0:
                        col = C["deck_b"]          # caulked seam between planks
                    else:
                        col = shade(C["deck_a"], 0.96 + 0.07 * jit(plank, 3))
                        if (y + plank * 11) % 19 == 0:
                            col = shade(C["deck_b"], 0.95)
                    v.set(x, y, z, col)
                elif z < dh:
                    v.set(x, y, z, C["fill"])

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
    PORTS = (0.36, 0.44, 0.52, 0.60, 0.68)
    for s in PORTS:
        y = y_at(s) - 2
        for yy in range(y, y + 5):
            for z in range(3 * R - 1, 3 * R + 3):
                e = edge_x(yy, z)
                if not e:
                    continue
                frame = yy in (y, y + 4) or z in (3 * R - 1, 3 * R + 2)
                col = C["tar"] if frame else C["accent"]
                v.set(e[0], yy, z, col)
                v.set(e[1], yy, z, col)

    # ---- upper deck guns run out through the bulwarks of the waist
    dw = deck_h(0.5)
    GUNS = (0.37, 0.46, 0.55, 0.66)
    for s in GUNS:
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
                    v.set(x, yy, dw + 1, C["spar"] if yy in (y, y + 3) else C["hull_b"])
                    if k in (2, 6) and yy in (y, y + 3):
                        v.set(x, yy, dw + 1, C["iron"])
                v.set(x, y + 1, dw + 2, C["hull_b"])
                v.set(x, y + 2, dw + 2, C["hull_b"])
            # the barrel, a little proud of the hull
            for k in range(-3, 8):
                x = wall - side * k
                col = C["iron_b"] if k > -3 else C["iron"]
                for yy in (y + 1, y + 2):
                    for z in (dw + 2, dw + 3):
                        v.set(x, yy, z, shade(col, 1.15) if z == dw + 3 and k > -3 else col)
            v.set(wall - side * 8, y + 1, dw + 3, C["iron"])   # breech knob
            v.set(wall - side * 8, y + 2, dw + 3, C["iron"])

    # ---- stern: two rows of gallery windows, carved trim, lanterns, rudder
    def stern_y(z):
        for y in range(L):
            if mask[min(z, HZ - 1), y].any():
                return y
        return None

    dp = deck_h(0.05)
    for z in range(2 * R, dp + 2 * R + 1):
        ys = stern_y(z)
        e = edge_x(ys, z) if ys is not None else None
        if not e:
            continue
        for x in range(e[0] + 1, e[1]):
            dx = abs(x + 0.5 - (cx + 0.5))
            if z in (6 * R + 1, 9 * R + 1, dp + 2 * R - 1):
                v.set(x, ys, z, C["gold"])                       # carved bands
            elif (7 * R <= z <= 8 * R + 1 or 10 * R <= z <= 11 * R + 1) and e[0] + 2 < x < e[1] - 2:
                pane = int(math.floor(x - cx + 0.5 + 300)) % 4
                v.set(x, ys, z, C["spar"] if pane == 0 else C["glass"])
            elif z == 8 * R + 2 or z == 7 * R - 1:
                v.set(x, ys, z, C["cap"])
    for z in range(10 * R, 11 * R + 2):                          # quarter galleries
        for y0w in (6, 14):
            ys = stern_y(z)
            for yy in range(ys + y0w, ys + y0w + 3):
                e = edge_x(yy, z)
                if e:
                    v.set(e[0], yy, z, C["glass"])
                    v.set(e[1], yy, z, C["glass"])
    ys = stern_y(4)
    v.box(int(cx), int(cx) + 1, ys - 3, ys, 0, 6 * R, C["tar"])      # rudder
    v.box(int(cx), int(cx) + 1, ys - 3, ys - 3, 2, 6 * R, shade(C["tar"], 1.3))
    ys_top = stern_y(dp)
    top = dp + 2 * R
    for dx, tall in ((-7, 0), (0, 2), (7, 0)):                  # three stern lanterns
        lx = int(cx) + dx
        v.box(lx, lx + 1, ys_top + 1, ys_top + 2, top + 1, top + 5 + tall, C["spar"])
        z0 = top + 6 + tall
        v.box(lx - 1, lx + 2, ys_top, ys_top + 3, z0, z0 + 4, C["glass"])
        v.box(lx - 1, lx + 2, ys_top, ys_top + 3, z0 + 5, z0 + 5, C["gold"])
        v.box(lx, lx + 1, ys_top + 1, ys_top + 2, z0 + 6, z0 + 6, C["gold"])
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
    yq = max(y for y in range(L) if 0.12 <= S(y) < 0.30)
    break_face(yq, dw, dq, facing=1)
    yp = max(y for y in range(L) if 0 <= S(y) < 0.12)
    break_face(yp, dq, dp, facing=1, door=False)
    df = deck_h(0.9)
    yf = min(y for y in range(L) if 0.80 < S(y) <= 1)
    break_face(yf, dw, df, facing=-1)
    for side in (-1, 1):                                         # steps up to the quarterdeck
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

    hatch(0.575, 6, 7)
    hatch(0.695, 4, 4)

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

    barrel(cx - 9, y_at(0.505), dw + 1)
    barrel(cx - 9, y_at(0.505) + 5, dw + 1)
    barrel(cx - 4.5, y_at(0.505) + 2, dw + 1)
    barrel(cx + 9, y_at(0.735), dw + 1)
    barrel(cx + 9, y_at(0.735) - 5, dw + 1)
    crate(int(cx) - 12, y_at(0.72), dw + 1)
    crate(int(cx) - 11, y_at(0.72) - 6, dw + 1, 4, 5, 3)
    crate(int(cx) + 6, y_at(0.40), dw + 1)
    coil(cx + 5, y_at(0.47) - 5, dw + 1)
    coil(cx - 5, y_at(0.745) + 5, dw + 1)

    # capstan between the main and mizzen
    cpy = y_at(0.395)
    cyl(cx, cpy + 0.5, dw + 1, dw + 5, 2.6,
        lambda dz, edge: C["cap"] if dz == 4 else (C["iron"] if dz == 2 else C["hull_b"]))
    for a in range(4):
        ang = a * math.pi / 2 + 0.4
        line((cx + math.cos(ang) * 2, cpy + 0.5 + math.sin(ang) * 2, dw + 4),
             (cx + math.cos(ang) * 6.5, cpy + 0.5 + math.sin(ang) * 6.5, dw + 4), C["spar"])

    # ship's wheel on the quarterdeck, with the binnacle in front
    wy = y_at(0.265)
    for z in range(dq + 1, dq + 6):
        for x in (int(cx) - 2, int(cx) + 2):
            v.set(x, wy, z, C["spar"])
            v.set(x, wy + 1, z, C["spar"])
    wz = dq + 8
    for i in range(48):
        a = i / 48 * math.tau
        for rr in (4.6, 4.1):
            v.set(math.floor(cx + 0.5 + math.cos(a) * rr), wy, math.floor(wz + math.sin(a) * rr), C["gold"] if rr > 4.4 else C["spar"])
    for k in range(8):
        a = k / 8 * math.tau
        for rr in (1, 2, 3, 4, 5.5):
            col = C["spar"] if rr < 5 else C["gold"]
            v.set(math.floor(cx + 0.5 + math.cos(a) * rr), wy, math.floor(wz + math.sin(a) * rr), col)
    v.box(int(cx), int(cx) + 1, wy, wy, wz - 1, wz, C["gold"])
    v.box(int(cx) - 1, int(cx) + 2, wy + 4, wy + 6, dq + 1, dq + 5, C["hull_b"])
    v.box(int(cx) - 1, int(cx) + 2, wy + 4, wy + 6, dq + 6, dq + 6, C["gold"])

    # ---- bowsprit, jib boom, figurehead, catheads and anchors
    line((cx, bow - 14, df + 3), (cx, bow + 14, df + 12), C["mast"], thick=3)
    line((cx, bow + 12, df + 11), (cx, bow + 26, df + 17), C["mast"], thick=2)
    for z in range(3 * R, 7 * R):
        reach = 2 + (z - 3 * R) // 3
        for k in range(reach):
            v.set(int(cx), bow + k, z, C["gold"])
            v.set(int(cx) + 1, bow + k, z, C["gold"])
    v.box(int(cx), int(cx) + 1, bow + 4, bow + 6, 7 * R, 7 * R + 2, C["gold"])   # the carved head
    v.set(int(cx), bow + 6, 7 * R + 1, C["iron"])
    v.set(int(cx) + 1, bow + 6, 7 * R + 1, C["iron"])
    ya = y_at(0.86)
    catheads = {}
    for side in (-1, 1):
        e = edge_x(ya, df)
        if not e:
            continue
        x = (e[0] - 1) if side < 0 else (e[1] + 1)
        for k in range(4):                                        # cathead beam
            v.set(x + side * k, ya, df + 2, C["spar"])
            v.set(x + side * k, ya + 1, df + 2, C["spar"])
        ax = x + side * 2
        tg = (ANCHOR_S if side < 0 else ANCHOR_P, 0)             # slice -x is starboard
        for z in range(3, df + 1):                                # shank
            v.set(ax, ya, z, C["iron"], tg)
            v.set(ax, ya + 1, z, C["iron"], tg)
        for k in range(-4, 5):                                    # stock and crown
            v.set(ax, ya + k, df - 1, C["spar"], tg)
        for k in range(1, 4):
            v.set(ax, ya - k, 3 + k, C["iron_b"], tg)
            v.set(ax, ya + 1 + k, 3 + k, C["iron_b"], tg)
        # where its cable leaves the ship: art px forward of centre, across (+x), and up
        catheads["starboard" if side < 0 else "port"] = [
            round((ya + 1 - L / 2) / R, 2), round((ax + 0.5 - W / 2) / R, 2), round((df + 1) / R, 2)]

    # ---- masts
    masts = dict(fore=(y_at(0.745), 47 * R, df + 1, 29 * R),
                 main=(y_at(0.47), 56 * R, dw + 1, 31 * R),
                 mizzen=(y_at(0.205), 41 * R, dq + 1, 27 * R))

    def mast(my, top, base, top_at, idx):
        tg = (MAST, idx)
        cyy = my + 0.5
        for z in range(base, top + 1):
            if z < top_at:
                r = 2.15 - 0.3 * (z - base) / max(1, top_at - base)
            elif z < top_at + (top - top_at) * 0.62:
                r = 1.6
            else:
                r = 1.05
            band = (z - base) % 14 == 0 and z < top_at
            col = C["mast_b"] if band else C["mast"]
            cyl(cx, cyy, z, z, r + (0.45 if band else 0), lambda dz, edge, col=col: col, tg)
        # the top: a platform with a rim
        for dy in range(-7, 7):
            for dx in range(-8, 8):
                px, py = int(cx) + dx + 1, my + dy
                d = math.hypot(dx + 0.5, (dy + 0.5) * 1.15)
                if d <= 7.6:
                    v.set(px, py, top_at, C["spar"], tg)
                    if d >= 6.4:
                        v.set(px, py, top_at + 1, C["cap"], tg)
        # crosstrees at the topmast head
        ct = int(top_at + (top - top_at) * 0.62)
        for k in range(-7, 9):
            v.set(int(cx - 0.5) + k, my, ct, C["spar"], tg)
            v.set(int(cx - 0.5) + k, my + 1, ct, C["spar"], tg)

    def put(my, xr, yr, z, col, tag=(0, 0)):
        """Set a voxel given coordinates relative to the mast (yards square across the ship)."""
        v.set(cx + 0.5 + xr, my + 0.5 + yr, z, col, tag)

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
                if z == z_bot or abs(u) > 0.95:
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


    fy, ftop, fbase, ftopat = masts["fore"]
    my, mtop, mbase, mtopat = masts["main"]
    zy, ztop, zbase, ztopat = masts["mizzen"]

    # ---- standing rigging: shrouds from the chainplates up to each top
    shroud = (88, 70, 54)
    for idx, (yy, base, top_at) in enumerate(((fy, fbase, ftopat), (my, mbase, mtopat), (zy, zbase, ztopat)), 1):
        for side in (-1, 1):
            feet = []
            for k, dy in enumerate((-8, -2)):
                fyy = yy + dy
                e = edge_x(fyy, deck_h(S(fyy)) + 2 * R)
                if not e:
                    continue
                fx = (e[0] - 0.5) if side < 0 else (e[1] + 1.5)
                p0 = (fx, fyy, deck_h(S(fyy)) + 2 * R)
                p1 = (cx + 0.5 + side * 6.5, yy - 1 + k, top_at - 1)
                line(p0, p1, shroud, tag=(MAST, idx))
                feet.append((p0, p1))

    mast(fy, ftop, fbase, ftopat, 1)
    mast(my, mtop, mbase, mtopat, 2)
    mast(zy, ztop, zbase, ztopat, 3)
    # the slice each mast steps on at the deck, so the game can leave a stump when one is shot away
    v.mast_base = dict(fore=fbase, main=mbase, mizzen=zbase)

    # group A (topsails, jibs) is set first for battle sail; group B (courses,
    # topgallant, spanker) joins them for full sail
    A, B = SAIL_A, SAIL_B
    hull = v
    rigs = []

    def begin_rig():
        nonlocal v
        v = Vol(W, L, H)
        v.res = R

    def end_rig(name, mast_y, kind, sails=(), reach=0):
        nonlocal v
        rigs.append(dict(name=name, vol=v, mast_y=mast_y, kind=kind, sails=list(sails), reach=reach))
        v = hull

    def sails_of(specs, my_):
        for (zt, zb, ht, hb, bl, grp, *rest) in specs:
            kw = rest[0] if rest else {}
            square_sail(my_, zt, zb, ht, hb, bl, grp, **kw)
        return [(zt, zb) for (zt, zb, *_) in specs]

    begin_rig()
    end_rig("fore", fy, "square", sails_of([
        (28 * R, 14 * R, 11 * R, 12 * R, 4.0 * R, B),
        (43 * R, 31 * R, 8 * R, 10 * R, 3.2 * R, A, dict(patch=(-9, 6)))], fy))
    begin_rig()
    end_rig("main", my, "square", sails_of([
        (30 * R, 13 * R, 12 * R, 13 * R, 4.5 * R, B, dict(emblem=P["skull"])),
        (45 * R, 33 * R, 9 * R, 11 * R, 3.5 * R, A),
        (54 * R, 47 * R, 6 * R, 8 * R, 2.2 * R, B)], my))
    begin_rig()
    end_rig("mizzen", zy, "square", sails_of([
        (37 * R, 26 * R, 7 * R, 9 * R, 3.0 * R, A, dict(patch=(4, 8)))], zy))

    # spanker: fore-and-aft sail on the mizzen, swung out to leeward in the game
    begin_rig()
    n = 14 * R
    for i in range(n):
        y = zy - 3 - i
        x = cx + 0.5
        line((x, y, 13 * R), (x, y, 13 * R), C["spar"])
        top = int(round(19 * R + i * 6 * R / (n - 1)))                # the gaff peaks up aft, as a real one does
        frac = round(i / (n - 1) * 255)                                # brailed in to the mast, so it sets outwards
        for z in range(13 * R + 1, top + 1):
            seam = (z - 13 * R) % 6 == 0
            col = C["sail_b"] if seam else C["sail"]
            if i >= n - 1 or z == top or z == 13 * R + 1:
                col = shade(C["sail_c"], 0.97)
            if P["stripes"] and ((z - 13 * R) // 5) % 2 == 0:
                col = C["sail_b"]
            line((x, y, z), (x, y, z), col, tag=(B, frac))
        # furled, it lies along the boom beside where the set sail hangs
        line((x - 2, y, 13 * R + 1), (x - 2, y, 13 * R + 1), C["sail_c"], tag=(B + 2, 0))
        line((x - 2, y, 13 * R + 2), (x - 2, y, 13 * R + 2), C["sail"], tag=(B + 2, 1))
        line((x, y, top + 1), (x, y, top + 1), C["spar"])              # the gaff along the head

    # the ensign flies from the gaff's peak (the game makes it wave), high enough that
    # it clears the poop, the stern lanterns and the rail however far the boom swings out
    gx, gy, gz = cx + 0.5, zy - 3 - (n - 1), 25 * R + 1
    for i in range(16):
        y = gy - 1 - i
        wave = 0.0
        for z in range(gz - 11, gz + 1):
            r_ = gz - z
            if P["skull"]:
                col = C["emblem"]
                cc = i - 5
                if 0 <= cc < 7 and 2 <= r_ < 9 and SKULL[r_ - 2][cc] == "#":
                    col = (236, 232, 222)
            else:
                col = C["flag"] if (r_ // 3) % 2 == 0 else C["flag_b"]
            line((gx + wave, y, z), (gx + wave, y, z), col)
    end_rig("spanker", zy, "foreaft", [(25 * R + 1, 13 * R)], reach=n + 3)

    # jib and fore-topmast staysail, from the jib boom up to the foremast
    for (ya_, yb_, zl0, zl1, zh0, zh1) in ((fy + 6, bow + 22, 13 * R, 16.5 * R, 39 * R, 16.5 * R),
                                          (fy + 4, bow + 8, 12 * R, 15 * R, 27 * R, 15 * R)):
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
                v.set(int(cx), y, z, col, (A, frac))
                v.set(int(cx) + 1, y, z, col, (A, frac))
        line((cx + 0.5, ya_, zh0), (cx + 0.5, yb_, zh1), C["rope"])      # the stay it is hanked to

    # pennant streaming downwind from the main truck, and the gilded truck itself
    begin_rig()
    for i in range(0, 22):
        y = my - 1 - i
        x = cx + 0.5
        h = 6 if i < 10 else (4 if i < 17 else 2)
        for z in range(mtop + 2, mtop + 2 + h):
            col = C["flag"] if (i // 4) % 2 == 0 else C["flag_b"]
            line((x, y, z), (x, y, z), col)
    end_rig("pennant", my, "flag", reach=24)
    cyl(cx, my + 0.5, mtop + 1, mtop + 3, 1.6, lambda dz, edge: C["gold"])

    # ---- a few hands on deck
    def sailor(x, y, z0, shirt, hat):
        x, y = int(x), int(y)
        v.box(x, x + 1, y, y + 1, z0, z0 + 1, (52, 50, 66))           # breeches
        for z in range(z0 + 2, z0 + 5):
            col = shirt if (z - z0) % 2 == 0 or shirt == (236, 232, 222) else shade(shirt, 0.85)
            v.box(x, x + 1, y, y + 1, z, z, col)
        v.box(x, x + 1, y, y + 1, z0 + 5, z0 + 5, (226, 172, 128))    # face
        v.box(x, x + 1, y, y + 1, z0 + 6, z0 + 6, hat)

    white, red, blue = (236, 232, 222), (190, 52, 46), (64, 92, 150)
    sailor(cx - 0.5, wy - 3, dq + 1, red, (40, 36, 44))              # at the helm
    sailor(cx - 13, y_at(0.46) + 4, dw + 1, white, red)              # at the guns
    sailor(cx + 11, y_at(0.55) - 4, dw + 1, blue, (40, 36, 44))
    sailor(cx + 2, y_at(0.62), dw + 1, white, (40, 36, 44))
    sailor(cx - 2.5, y_at(0.85), df + 1, red, white)                 # on the forecastle
    sailor(cx + 3, my - 3, mtopat + 1, white, red)                   # lookout in the maintop

    hull.catheads = catheads
    return hull, rigs


def crop_rig(rig: dict, L: int) -> tuple[Vol, dict]:
    """Cut a rig out of its full-size volume, centred on its mast so the game can
    turn it about the mast, and work out where it sits on the hull."""
    src: Vol = rig["vol"]
    R, my = src.res, rig["mast_y"]
    occ = src.a[..., 3] > 0
    zs, ys, xs = np.nonzero(occ)
    px = src.W // 2                                    # the mast's centre is on this voxel boundary
    m = 4                                              # room for the cloth to ripple
    hx = int(max(px - xs.min(), xs.max() + 1 - px)) + m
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
    meta = dict(kind=rig["kind"], along=round((my + 0.5 - L / 2) / R, 3), zBase=z0)
    if rig["sails"]:
        meta["sails"] = [[zt - z0, zb - z0] for zt, zb in rig["sails"]]
    if rig["reach"]:
        meta["reach"] = rig["reach"]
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


def build_base(seed: int = 5) -> Vol:
    """A captain's cove: a timber warehouse, a stone strongroom for the vault,
    crates and barrels, a flagpole and a jetty running out to sea (+y)."""
    rng = np.random.default_rng(seed)
    W, L = 56, 64
    v = Vol(W, L, 30)
    earth = [hexc("#a08458"), hexc("#b39565"), hexc("#c4a674")]
    plank = [hexc("#7d5836"), hexc("#8f6a42"), hexc("#6b4a2e")]
    dark = hexc("#3b2a1c")
    # the clearing: packed earth fading into sand at the water's edge
    for y in range(0, 40):
        for x in range(W):
            d = ((x - 28) / 27) ** 2 + ((y - 20) / 20) ** 2
            if d <= 1.0:
                v.set(x, y, 0, earth[(x * 7 + y * 3) % 3] if d < 0.8 else hexc(SAND[1]))
    # the jetty: planks on posts, out into the water
    for y in range(32, L):
        for x in range(25, 32):
            v.set(x, y, 2, plank[(y // 2) % 2] if x not in (25, 31) else plank[2])
        if y % 6 == 2:
            for z in range(0, 2):
                v.set(25, y, z, dark)
                v.set(31, y, z, dark)
            v.set(25, y, 3, plank[2])
            v.set(31, y, 3, plank[2])
    v.box(27, 29, 61, 62, 3, 3, dark)                           # a bollard at the end
    v.set(31, 62, 4, hexc("#2a2c33"))
    v.set(31, 62, 5, hexc("#ffe08a"))                            # the lantern
    # the warehouse: timber walls, a wide door to seaward, a pitched roof
    x0, x1, y0, y1 = 7, 26, 6, 21
    for z in range(1, 9):
        for y in range(y0, y1 + 1):
            for x in range(x0, x1 + 1):
                if x in (x0, x1) or y in (y0, y1):
                    col = plank[(x + z // 3) % 2] if y in (y0, y1) else plank[(y + z // 3) % 2]
                    if x in (x0, x1) and y in (y0, y1):
                        col = dark
                    v.set(x, y, z, col)
    for z in range(1, 7):
        for x in range(14, 20):
            v.set(x, y1, z, dark)                                # the door
    tile = [hexc("#8f3b2a"), hexc("#a5462f"), hexc("#7a3124")]
    mid = (y0 + y1) / 2
    for y in range(y0 - 1, y1 + 2):
        rz = 9 + int(round((mid - abs(y - mid)) * 0.75))
        for x in range(x0 - 1, x1 + 2):
            v.set(x, y, rz, tile[(x // 2 + y) % 3] if abs(y - mid) > 0.6 else tile[2])
            if x in (x0 - 1, x1 + 1):
                for z in range(9, rz):
                    v.set(x, y, z, plank[1])
    # the strongroom: squat stone with an iron door, where the vault is kept
    stone = [hexc("#8c8578"), hexc("#a39c8d"), hexc("#b9b2a2")]
    sx0, sx1, sy0, sy1 = 32, 42, 7, 17
    for z in range(1, 9):
        for y in range(sy0, sy1 + 1):
            for x in range(sx0, sx1 + 1):
                edge = x in (sx0, sx1) or y in (sy0, sy1)
                if z <= 7 or (edge and (x + y) % 2 == 0):
                    v.set(x, y, z, stone[(x + y * 2 + z) % 3] if edge or z == 7 else stone[0])
    for z in range(1, 5):
        for x in range(36, 39):
            v.set(x, sy1, z, hexc("#2a2c33"))
    v.set(37, sy1, 3, hexc("#e8b84a"))                            # the lock
    # crates and barrels waiting on the quay
    crate = [hexc("#b8894f"), hexc("#9c7040")]
    for (cx, cy, h) in ((33, 24, 2), (36, 24, 1), (33, 27, 1), (19, 26, 1)):
        for k in range(h):
            v.box(cx, cx + 2, cy, cy + 2, 1 + k * 3, 3 + k * 3, crate[k % 2])
            v.box(cx, cx + 2, cy + 1, cy + 1, 2 + k * 3, 2 + k * 3, dark)
    for (bx, by) in ((22, 27), (23, 30), (39, 28)):
        for z in range(1, 5):
            for dy in (-1, 0, 1):
                for dx in (-1, 0, 1):
                    if dx * dx + dy * dy <= 1:
                        v.set(bx + dx, by + dy, z, dark if z in (2, 4) else hexc("#7d5836"))
    # the flagpole, with a long pennant
    for z in range(1, 25):
        v.set(46, 22, z, hexc("#4a3020"))
    for i in range(1, 9):
        for z in range(22 - (i > 5), 25 - (i > 3)):
            v.set(46 + i, 22, z, hexc("#f3e9cf") if (i + z) % 4 else hexc("#2c2a30"))
    # palms round the clearing
    for (px, py) in ((4, 30), (51, 9), (50, 33), (3, 8)):
        palm(v, px, py, 1, 8 + int(rng.integers(0, 5)), 1.5 + rng.random() * 2, rng)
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


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--preview", type=Path, default=None, nargs="?", const=ROOT / "check.png")
    ap.add_argument("--only", default=None)
    args = ap.parse_args()
    OUT.mkdir(exist_ok=True)

    items: dict[str, Vol] = {}
    extra: dict[str, dict] = {}
    for name, pal in (("ship", PLAYER), ("merchant", MERCHANT)):
        hull, rigs = build_ship(pal)
        items[name] = hull.trimmed()
        extra[name] = dict(catheads=hull.catheads, mastBase=hull.mast_base)
        for rig in rigs:
            vol, meta = crop_rig(rig, hull.L)
            items[f"{name}_{rig['name']}"] = vol
            extra[f"{name}_{rig['name']}"] = dict(meta, parent=name)
    items["island_a"] = build_island(7, 121, 26, True)
    items["island_b"] = build_island(23, 91, 20, False)
    items["island_c"] = build_island(41, 67, 16, False)
    for i, (seed, size) in enumerate(((3, 31), (11, 39), (19, 27))):
        items[f"rocks_{i}"] = build_rocks(seed, size)
    items["base"] = build_base()

    manifest = {}
    for name, vol in items.items():
        cols = min(vol.H, max(1, MAX_ATLAS // vol.W))
        atlas(vol.strip(), vol, cols).save(OUT / f"{name}.png", optimize=True)
        atlas(normals_strip(vol), vol, cols).save(OUT / f"{name}_n.png", optimize=True)
        manifest[name] = dict(file=f"assets/{name}.png", normals=f"assets/{name}_n.png",
                              w=vol.W, h=vol.L, count=vol.H, cols=cols, res=vol.res, **extra.get(name, {}))
        if vol.has_tags():
            atlas(vol.tag_strip(), vol, cols).save(OUT / f"{name}_t.png", optimize=True)
            manifest[name]["tags"] = f"assets/{name}_t.png"
        print(f"{name:16s} {vol.W}x{vol.L} x{vol.H} slices at {vol.res}x, {cols} per row")
    (OUT / "manifest.js").write_text(
        "// Generated by tools/build_assets.py. w/h are one slice, count is the number of slices,\n"
        "// laid out `cols` to a row, ground slice first. res is voxels per art pixel.\n"
        "// tags: R is the kind of voxel (1/2 sail of group A/B, 3/4 that group furled),\n"
        "// G how far along the sail it is (0-255) or which row of the furled bundle.\n"
        "// Kind 6 is a mast or its shrouds, G which mast (1 fore, 2 main, 3 mizzen); mastBase is the\n"
        "// slice each one steps on at the deck. Kinds 5 and 7 are the starboard and port anchors on their catheads. catheads gives where\n"
        "// each cable leaves the ship: art px forward of the hull's centre, across (+x in a slice), up.\n"
        "// Rigs (parent set) turn about their mast: along is the mast's distance forward of\n"
        "// the hull's centre in art px, zBase the slice they start at, sails each square\n"
        "// sail's head and foot slices, reach how far aft a fore-and-aft sail or flag runs.\n"
        "export default " + json.dumps(manifest, indent=2) + ";\n"
    )
    if args.preview:
        sel = {k: v for k, v in items.items() if not args.only or k.startswith(args.only)}
        check_sheet(sel, args.preview)
        print("preview:", args.preview)


if __name__ == "__main__":
    main()
