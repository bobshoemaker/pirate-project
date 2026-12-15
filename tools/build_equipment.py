#!/usr/bin/env python3
"""Sprite stacks for the ship's equipment: the gun batteries and the hull,
rigging and gun fittings, each modeled as a voxel volume the size of its footprint in
the hold (18 units to a cell, as the supplies are drawn: tools/build_supplies.py).

Built with the supplies' Model and the ships' timber and iron palette, written
out the same way: a strip of top-down slices (ground slice first) with a
matching strip of normals.

    python3 tools/build_equipment.py [out_dir]     # default assets/equipment
    python3 tools/build_equipment.py --icons       # bake the inventory icons from them

--icons bakes assets/inventory/<item>.png and <item>-turned.png for each, as
tools/build_supplies.py --icons does for the supplies, and adds them to
assets/inventory/views.js, and for each part a gun or fitting can take, the picture of what that part changes on
it (<item>+<part>.png, laid over the piece's own by the ledger). Each model lies as it is stowed: long things along
x, the length of the footprint, and the side the viewer sees at +y. Needs
Pillow and NumPy.
"""
from __future__ import annotations

import importlib.util
import json
import math
import sys
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent.parent
spec = importlib.util.spec_from_file_location("build_supplies", ROOT / "tools/build_supplies.py")
BS = importlib.util.module_from_spec(spec)
spec.loader.exec_module(BS)
BA, Model, h3, hexc = BS.BA, BS.Model, BS.h3, BS.hexc
PLANK, RAW, DARK, ROPE, CANVAS, CHAIN = BS.PLANK, BS.RAW, BS.DARK, BS.ROPE, BS.CANVAS, BS.CHAIN

GUN = ["#34373e", "#2e3137", "#3a3d45"]           # cast iron guns, blacked
BRONZE = ["#a87a3c", "#b88a46", "#97692f"]        # bronze pieces: falconets and culverins
BRASS = ["#c9a24a", "#b8913e"]
OAK = ["#5e3f24", "#6a482a", "#543820"]            # seasoned oak, darker than the deck planking
OAK_LIGHT = ["#7a5634", "#86603a", "#704e2e"]      # the second course, newer
PINE = ["#c9a46a", "#b8935c", "#d2b078"]           # spars, fresh and pale
COPPER = ["#b8693a", "#c97a45", "#a85f33"]
VERDIGRIS = ["#5e9c86", "#4f8c78"]
LEAD = ["#7d828a", "#8a8f97", "#727780"]
TAR = ["#4d3c28", "#5a4730", "#43341f"]            # tarred rope
WHITE_CANVAS = ["#ece4cf", "#e2d9c0", "#f2ebd8"]   # racing canvas, fine and bleached
HEAVY_CANVAS = ["#8e7752", "#806a47", "#9a835c"]   # heavy canvas, tarred and doubled
PAINT_RED = ["#9a3226", "#8a2b21"]
GILT = ["#d2a640", "#c0942f"]
GLASS = ["#2a3a4a", "#344a5c"]
CARRIAGE_RED = ["#7e3524", "#8c3d29", "#6e2e20"]   # red-ochre paint on the heavy carriages
KNEE = ["#b08654", "#a27848"]                     # grown timber, a little weathered


# The parts (src/sim/parts.js) fitted to the piece being built: a battery's are modeled on its guns (sights on each
# barrel, a ladle laid by, tackle at each carriage, carriages of pale pine); a fitting's are worked over its finished
# voxels by PART_LOOKS. Empty for the plain piece.
ACTIVE: set = set()


# --------------------------------------------------------------------------
# Shapes
# --------------------------------------------------------------------------

def seg(M: Model, p0, p1, r, col, keep=False):
    """A round bar from p0 to p1 (units), flat ended. r: a radius, or a function of t (0 at p0, 1 at p1)."""
    p0, p1 = np.array(p0, np.float32), np.array(p1, np.float32)
    d = p1 - p0
    dd = float(d @ d)
    t = ((M.CX - p0[0]) * d[0] + (M.CY - p0[1]) * d[1] + (M.CZ - p0[2]) * d[2]) / dd
    qx, qy, qz = M.CX - (p0[0] + t * d[0]), M.CY - (p0[1] + t * d[1]), M.CZ - (p0[2] + t * d[2])
    rr = r(np.clip(t, 0, 1)) if callable(r) else r
    m = (t >= 0) & (t <= 1) & (qx * qx + qy * qy + qz * qz <= rr * rr)
    if keep:
        m &= M.a[..., 3] == 0
    M.paint(m, col)
    return m


def disc_y(M: Model, cx, cy, cz, r, half, col, hub=None):
    """A wheel standing upright, facing the viewer (its axle along y): a gun carriage's truck."""
    d2 = (M.CX - cx) ** 2 + (M.CZ - cz) ** 2
    m = (d2 <= r * r) & (np.abs(M.CY - cy) <= half)
    M.paint(m, col)
    M.paint(m & (d2 >= (r - 0.6) ** 2), DARK)                  # the rim, worn dark
    if hub:
        M.paint(m & (d2 <= 0.7), hub)


def disc_z(M: Model, cx, cy, z0, r, thick, col):
    """A round thing lying flat."""
    m = ((M.CX - cx) ** 2 + (M.CY - cy) ** 2 <= r * r) & (M.Z >= z0) & (M.Z < z0 + thick)
    M.paint(m, col)
    return m


def slab(M: Model, x0, x1, y0, y1, z0, z1, col):
    """A box by its faces in units (x0 <= x < x1 and so on), finer than Model.box, which takes whole units."""
    m = (M.X >= x0) & (M.X < x1) & (M.Y >= y0) & (M.Y < y1) & (M.Z >= z0) & (M.Z < z1)
    M.paint(m, col)
    return m


def dots(M: Model, mask, every, col, seed=0, z_top=True):
    """Nail or rivet heads: a voxel here and there on the top of a mask, on a grid every `every` units."""
    occ = mask.copy()
    top = occ & ~np.roll(occ, -1, 0) if z_top else occ
    gx = (M.IX % int(every * BS.RES)) == int(every * BS.RES) // 2
    gy = (M.IY % int(every * BS.RES)) == int(every * BS.RES) // 2
    M.paint(top & gx & gy, col)


# --------------------------------------------------------------------------
# Guns
# --------------------------------------------------------------------------

def barrel(M: Model, x0, length, cy, cz, rb, rm, metal, rings=(0.32, 0.58), swell=0.5, cup=0.0, dolphins=False, seed=0):
    """A gun barrel lying along x, breech at x0, muzzle at x0 + length: base ring, reinforce rings, a muzzle swell (or a
    carronade's cup), the bore dark at the mouth, a cascabel knob behind and trunnions out to the sides."""
    def prof(t):
        r = rb + (rm - rb) * t
        r = np.where(t < 0.05, rb + 0.35, r)                                   # the base ring
        for k in rings:
            r = np.where(np.abs(t - k) < 0.022, r + 0.35, r)
        sw = np.clip((t - (1 - 1.6 / length)) / (1.6 / length), 0, 1)
        r = r + np.sin(sw * math.pi * 0.9) * swell + sw ** 2 * cup
        return r
    seg(M, (x0, cy, cz), (x0 + length, cy, cz), prof, metal)
    # the bore
    bore = ((M.CY - cy) ** 2 + (M.CZ - cz) ** 2 <= (rm * 0.55 + cup * 0.5) ** 2) & (M.CX >= x0 + length - 0.8) & (M.CX <= x0 + length + 0.6)
    M.paint(bore & (M.a[..., 3] > 0), "#0e0f12")
    # the cascabel: a neck and a knob behind the breech
    seg(M, (x0 - 1.3, cy, cz), (x0, cy, cz), rb * 0.35, metal)
    M.paint((M.CX - (x0 - 1.8)) ** 2 + (M.CY - cy) ** 2 + (M.CZ - cz) ** 2 <= (rb * 0.42) ** 2, metal)
    if "sights" in ACTIVE:
        # a brass bead on the muzzle's swell and a notched brass leaf standing on the base ring, to lay her by
        top_m, top_b = cz + rm + swell * 0.9 + cup, cz + rb + 0.3
        M.paint((M.CX >= x0 + length - 1.3) & (M.CX <= x0 + length - 0.3) & (np.abs(M.CY - cy) < 0.55)
                & (M.CZ >= top_m - 0.4) & (M.CZ <= top_m + 0.9), BRASS[0])
        leaf = (M.CX >= x0 + 0.2) & (M.CX <= x0 + 1.2) & (np.abs(M.CY - cy) < 1.0) & (M.CZ >= top_b - 0.4) & (M.CZ <= top_b + 1.5)
        M.paint(leaf & ~((np.abs(M.CY - cy) < 0.35) & (M.CZ > top_b + 0.7)), BRASS[1])
    # trunnions
    tx = x0 + length * 0.42
    seg(M, (tx, cy - rb - 0.8, cz - 0.2), (tx, cy + rb + 0.8, cz - 0.2), 0.75, metal)
    if dolphins:
        # the handles cast on a bronze piece's back over the trunnions
        for dx in (-1.2, 1.2):
            for k in range(14):
                a = k / 13 * math.pi
                M.paint((np.abs(M.CX - (tx + dx)) < 0.45) & ((M.CY - cy - math.cos(a) * 1.3) ** 2 + (M.CZ - cz - rb * 0.9 - math.sin(a) * 1.2) ** 2 < 0.3), metal)
    return tx


def truck_carriage(M: Model, x0, x1, cy, half, z_axle=2.4, wheel=2.4, cheek=4.6, seed=0, pal=PLANK, wheel_pal=None):
    """A ship's gun carriage: two stepped cheeks with a bed and transoms between them, two axletrees and four trucks.
    x0 the rear, x1 the front; the barrel's trunnions sit on the cheeks' highest step at the front."""
    if "carriages" in ACTIVE:
        pal, wheel_pal = PINE, None                      # light carriages: pale pine, whatever she had
    wheel_pal = wheel_pal or [pal[2], pal[0]]
    if "tackle" in ACTIVE:
        tackle(M, x0, cy, half, z_axle + 1.0)
    L = x1 - x0
    for side in (-1, 1):
        y = cy + side * half
        # the cheek: three steps rising from the rear to the front
        for k, (a, b) in enumerate(((0.0, 0.42), (0.42, 0.7), (0.7, 1.0))):
            top = z_axle + 0.6 + cheek * (0.62 + 0.19 * k)
            slab(M, x0 + a * L, x0 + b * L + 0.01, y - 0.7, y + 0.7, z_axle - 0.6, top, pal[k % 2])
        # an iron cap square over the trunnion
        slab(M, x0 + 0.78 * L, x0 + 0.94 * L, y - 0.8, y + 0.8, z_axle + 0.6 + cheek, z_axle + 1.1 + cheek, GUN[0])
    # the bed and the front transom between the cheeks
    slab(M, x0 + 0.08 * L, x1 - 0.05 * L, cy - half, cy + half, z_axle - 0.3, z_axle + 0.6, pal[1])
    slab(M, x1 - 0.18 * L, x1 - 0.04 * L, cy - half, cy + half, z_axle + 0.5, z_axle + cheek * 0.7, pal[2])
    # a quoin under the breech
    q = (M.X >= x0 + 0.02 * L) & (M.X < x0 + 0.3 * L) & (np.abs(M.CY - cy) < half - 0.7)
    q &= (M.Z >= z_axle + 0.6) & (M.Z < z_axle + 0.6 + 1.6 * (1 - (M.X - x0) / (0.3 * L + 1e-3)) + 0.8)
    M.paint(q, RAW)
    # axletrees and trucks
    for ax, r in ((x0 + 0.2 * L, wheel * 0.9), (x1 - 0.2 * L, wheel)):
        seg(M, (ax, cy - half - 1.6, z_axle), (ax, cy + half + 1.6, z_axle), 0.6, DARK)
        for side in (-1, 1):
            disc_y(M, ax, cy + side * (half + 1.3), z_axle, r, 0.6, wheel_pal, hub=GUN[0])


def tackle(M: Model, xr, cy, half, z):
    """Quick tackle: a block hooked to each cheek at the rear of a carriage, its fall led aft to the deck."""
    for side in (-1, 1):
        by = cy + side * (half + 0.3)
        M.paint(((M.CX - xr - 0.4) / 1.0) ** 2 + ((M.CY - by) / 0.9) ** 2 + ((M.CZ - z) / 1.4) ** 2 <= 1.0, OAK_LIGHT)
        M.paint((np.abs(M.CX - xr - 0.4) < 0.35) & (np.abs(M.CY - by) < 1.0) & (np.abs(M.CZ - z - 1.3) < 0.35), BRASS[0])
        seg(M, (xr - 0.4, by, z - 0.3), (max(0.6, xr - 3.0), by + side * 0.8, 0.5), 0.45, ROPE)


def ladle(M: Model, x0, x1, y):
    """A powder ladle laid on the deck: an ash stave and a copper scoop open on top, for a full charge."""
    seg(M, (x0, y, 0.7), (x1 - 6.0, y, 0.7), 0.55, PINE)
    d = np.hypot(M.CY - y, M.CZ - 1.9)
    M.paint((M.CX >= x1 - 6.2) & (M.CX <= x1) & (d <= 1.9) & (d >= 1.1) & (M.CZ <= 2.6), COPPER)
    M.paint((M.CX >= x1 - 0.5) & (M.CX <= x1) & (d <= 1.9) & (M.CZ <= 2.6), COPPER[2])


def gun_on_carriage(M: Model, x0, cy, length, rb, rm, metal, half=None, seed=0, pal=PLANK, **kw):
    """A gun on a truck carriage, breech at x0, sized from its barrel."""
    half = half if half is not None else rb + 1.4
    cl = length * 0.62
    z_axle = max(2.2, rb * 0.9)
    cheek = rb * 1.25 + 1.4
    truck_carriage(M, x0 + 0.4, x0 + 0.4 + cl, cy, half, z_axle=z_axle, wheel=z_axle, cheek=cheek, seed=seed, pal=pal)
    cz = z_axle + 0.6 + cheek + 0.4
    barrel(M, x0, length, cy, cz, rb, rm, metal, seed=seed, **kw)


def light_guns() -> BA.Vol:
    M = Model(36, 18, 12)
    gun_on_carriage(M, 4, 8.5, 26, 2.1, 1.5, GUN, seed=1)
    if "bored" in ACTIVE:
        ladle(M, 7, 35.6, 15.9)
    return M.done()


def falconets() -> BA.Vol:
    """A small bronze piece on a light carriage with two tall wheels and a trail, a tiller out behind the breech."""
    M = Model(36, 18, 12)
    cy, cz = 8.5, 6.6
    tx = barrel(M, 9, 22, cy, cz, 1.5, 1.05, BRONZE, rings=(0.3,), swell=0.4, seed=2)
    # the tiller, an iron bar out of the cascabel that the gunner aims her by
    seg(M, (2.2, cy, cz + 0.1), (7.5, cy, cz), 0.45, GUN)
    M.paint((M.CX - 2.0) ** 2 + (M.CY - cy) ** 2 + (M.CZ - cz - 0.1) ** 2 <= 0.6, GUN)
    # the yoke: an iron fork holding the trunnions
    for side in (-1, 1):
        seg(M, (tx, cy + side * 2.2, cz - 0.2), (tx, cy + side * 2.2, 2.5), 0.5, GUN)
    # a trail of timber back to the deck, an axle and two tall wheels
    wood = PINE if "carriages" in ACTIVE else PLANK
    seg(M, (tx + 1, cy, 3.0), (3.5, cy, 0.8), 1.0, wood)
    slab(M, tx - 2, tx + 2, cy - 2.2, cy + 2.2, 2.0, 3.2, wood[1])
    seg(M, (tx, cy - 3.8, 3.2), (tx, cy + 3.8, 3.2), 0.5, DARK)
    for side in (-1, 1):
        disc_y(M, tx, cy + side * 3.4, 3.2, 3.2, 0.5, [wood[2], wood[0]], hub=BRONZE[0])
    if "tackle" in ACTIVE:
        tackle(M, 5.5, cy, 1.2, 1.8)
    if "bored" in ACTIVE:
        ladle(M, 8, 35.6, 15.6)
    return M.done()


def pair(M: Model, ys, fn):
    """Two guns of a battery, side by side, the far one a little forward of the near one."""
    for i, y in enumerate(ys):
        fn(M, y, i)


def medium_guns() -> BA.Vol:
    M = Model(36, 36, 13)
    pair(M, (7.5, 27.5), lambda M, y, i: gun_on_carriage(M, 3.5 + (1 - i) * 1.5, y, 27, 2.6, 1.9, GUN, seed=i))
    if "bored" in ACTIVE:
        ladle(M, 8, 35.6, 17.5)
    return M.done()


def heavy_guns() -> BA.Vol:
    M = Model(36, 36, 17)
    # fat-breeched pieces on heavy carriages painted red, as a ship's great guns were
    pair(M, (8, 27.5), lambda M, y, i: gun_on_carriage(M, 3.0 + (1 - i) * 1.2, y, 28, 3.9, 2.8, GUN, half=4.6,
                                                       rings=(0.2, 0.34, 0.5, 0.66), swell=0.8, seed=i, pal=CARRIAGE_RED))
    if "bored" in ACTIVE:
        ladle(M, 8, 35.6, 17.75)
    return M.done()


def long_guns() -> BA.Vol:
    M = Model(36, 36, 12)
    pair(M, (7.5, 27.5), lambda M, y, i: gun_on_carriage(M, 2.5 + (1 - i) * 1.0, y, 31, 2.2, 1.45, GUN, half=3.3,
                                                     rings=(0.25, 0.5, 0.75), swell=0.4, seed=i))
    if "bored" in ACTIVE:
        ladle(M, 8, 35.6, 17.5)
    return M.done()


def carronade(M: Model, x0, cy, seed=0):
    """A short gun with a cupped mouth on a slide: two long rails and the bed it slides on, a lug under the barrel
    bolted to the bed instead of trunnions, and small trucks at the rear only."""
    length, rb, rm = 15, 3.4, 3.0
    cz = 5.6
    rails = (x0 + 1, x0 + 29)
    wood = PINE if "carriages" in ACTIVE else PLANK
    for side in (-1, 1):
        slab(M, rails[0], rails[1], cy + side * 2.6 - 0.8, cy + side * 2.6 + 0.8, 0.8, 2.4, wood[seed % 2])
    for xx in (rails[0] + 1, rails[1] - 3):
        slab(M, xx, xx + 2, cy - 3.6, cy + 3.6, 0.0, 1.0, wood[2])
    slab(M, x0 + 4, x0 + 20, cy - 3.0, cy + 3.0, 2.4, 3.2, wood[1])            # the bed on the slide
    disc_y(M, rails[0] + 2, cy - 4.0, 1.3, 1.3, 0.5, [wood[2]], hub=GUN[0])
    disc_y(M, rails[0] + 2, cy + 4.0, 1.3, 1.3, 0.5, [wood[2]], hub=GUN[0])
    if "tackle" in ACTIVE:
        tackle(M, x0 + 3.0, cy, 3.4, 3.4)
    barrel(M, x0 + 5, length, cy, cz, rb, rm, GUN, rings=(0.12,), swell=0.0, cup=1.1, seed=seed)
    slab(M, x0 + 10, x0 + 13, cy - 0.9, cy + 0.9, 3.0, cz - rb + 0.6, GUN[1])        # the lug
    # the elevating screw behind the breech
    seg(M, (x0 + 3.2, cy, 3.0), (x0 + 3.2, cy, cz), 0.5, GUN)


def carronades() -> BA.Vol:
    M = Model(36, 36, 11)
    carronade(M, 2.5, 8.5, 0)
    carronade(M, 4.0, 27, 1)
    if "bored" in ACTIVE:
        ladle(M, 8, 35.6, 17.75)
    return M.done()


def culverins() -> BA.Vol:
    M = Model(54, 36, 13)
    pair(M, (7.5, 27.5), lambda M, y, i: gun_on_carriage(M, 4 + (1 - i) * 1.5, y, 46, 2.8, 1.8, BRONZE,
                                                       rings=(0.18, 0.36, 0.55, 0.75), swell=0.5, dolphins=True, seed=i))
    if "bored" in ACTIVE:
        ladle(M, 12, 53.6, 17.5)
    return M.done()


# --------------------------------------------------------------------------
# Hull fittings
# --------------------------------------------------------------------------

def reinforced_ribs() -> BA.Vol:
    """Five frames of a hull, each a U of oak in the x-z plane, standing one behind another on a keel, with a ribband
    along their heads: the viewer looks into the front one."""
    M = Model(36, 36, 14)
    cx, a, h = 18, 14.5, 11.0
    ys = [5, 11, 17, 23, 29]
    dx = M.CX - cx
    u = np.clip(np.abs(dx) / a, 0, 1)
    zc = 1.6 + h * u ** 1.7
    slope = h * 1.7 * u ** 0.7 / a
    near = np.abs(M.CZ - zc) <= 1.1 * np.sqrt(1 + slope * slope)
    for i, y in enumerate(ys):
        m = near & (np.abs(dx) <= a) & (np.abs(M.CY - y) <= 1.2)
        base = np.array(hexc(OAK[i % 3]), np.float32)
        g = h3(M.IX[m] // 3, M.IY[m], M.IZ[m], i)
        M.paint(m, base[None, :] * (0.92 + 0.14 * g[:, None]))
        # a floor timber across the bottom of each frame, bolted to the keel
        slab(M, cx - 4, cx + 4, y - 1.2, y + 1.2, 0.8, 2.4, OAK[(i + 1) % 3])
        M.paint((np.abs(M.CX - cx) < 0.5) & (np.abs(M.CY - y) < 0.5) & (M.Z >= 2.4) & (M.Z < 2.9), GUN[0])
    slab(M, cx - 1.6, cx + 1.6, 3, 31, 0, 1.4, DARK)                                   # the keel
    for side in (-1, 1):                                                                 # ribbands
        x = cx + side * (a - 0.6)
        seg(M, (x, 3, 12.6), (x, 31, 12.6), 0.9, PLANK)
        x = cx + side * (a * 0.72)
        seg(M, (x, 3, 1.6 + h * 0.72 ** 1.7), (x, 31, 1.6 + h * 0.72 ** 1.7), 0.7, PLANK)
    return M.done()


def iron_bands() -> BA.Vol:
    """A curved panel of hull planking with three iron bands strapped across it, their rivets catching the light."""
    M = Model(36, 36, 10)
    x0, x1, cy, hw = 2, 34, 18, 15
    v = (M.CY - cy) / hw
    surf = 1.5 + 5.0 * (1 - v ** 2)
    shell = (M.CX >= x0) & (M.CX <= x1) & (np.abs(v) <= 1) & (M.CZ <= surf) & (M.CZ >= surf - 2.0)
    course = np.floor((M.CY - cy + hw) / 4.4).astype(int)
    base = np.array(hexc(PLANK[0]), np.float32)
    f = 0.9 + 0.16 * h3(course, np.floor(M.CX / 9), 0, 3)
    seam = ((M.CY - cy + hw) % 4.4) < 0.55
    rgb = base[None, :] * f[shell][:, None]
    rgb[seam[shell]] *= 0.72
    M.paint(shell, rgb)
    for bx in (7, 18, 29):
        band = (np.abs(M.CX - bx) <= 1.6) & (np.abs(v) <= 1.02) & (M.CZ <= surf + 0.8) & (M.CZ > surf - 0.2)
        M.paint(band, GUN)
        rivet = band & (M.CZ > surf + 0.3) & (np.abs(M.CX - bx) < 0.9) & (((M.CY - cy + hw) % 4.4) > 1.6) & (((M.CY - cy + hw) % 4.4) < 2.3)
        M.paint(rivet, "#6a6f7a")
        # the band's ends turned down under the panel's edges
        for side in (-1, 1):
            slab(M, bx - 1.6, bx + 1.6, cy + side * hw - (1 if side > 0 else 0), cy + side * hw + (0 if side > 0 else 1), 0, 2.2, GUN[1])
    return M.done()


def oak_planking() -> BA.Vol:
    """Two layers of thick oak boards, the upper course laid half a board over so the seams don't meet, the pair
    pinned through with treenails."""
    M = Model(36, 18, 7)
    for j in range(3):
        M.board(2, 3.5 + j * 5, 0, 31, 5, 2, 0, seed=j, pal=OAK)
    for j in range(3):
        M.board(6.5, 6 + j * 5 - (2.5 if j == 2 else 0), 2, 24, 5, 2, 0, seed=j + 3, pal=OAK_LIGHT)
    top = M.a[..., 3] > 0
    nails = top & ~np.roll(top, -1, 0) & (M.Z >= 3.5) & (((M.CX - 6.5) % 4) < 0.5) & (((M.CY - 4.5) % 5) < 0.5)
    M.paint(nails, RAW[1])
    return M.done()


def copper_sheathing() -> BA.Vol:
    """A stack of copper sheets, each a little askew, nail holes along their edges and verdigris creeping in."""
    M = Model(36, 18, 6)
    for k in range(6):
        ox, oy = (h3(k, 1, 2) - 0.5) * 1.8, (h3(k, 3, 4) - 0.5) * 1.2
        m = slab(M, 3 + ox, 32 + ox, 3 + oy, 15 + oy, k * 0.5, k * 0.5 + 0.5, COPPER)
        green = m & (h3(M.IX // 2, M.IY // 2, M.IZ, k) < 0.12) & ((np.abs(M.CX - 17.5 - ox) > 12) | (np.abs(M.CY - 9 - oy) > 4.5))
        M.paint(green, VERDIGRIS)
    top = (M.Z >= 2.5) & (M.Z < 3.0) & (M.a[..., 3] > 0)
    holes = top & ((((M.CX - 3) % 2.5) < 0.5) & ((np.abs(M.CY - 3.9) < 0.3) | (np.abs(M.CY - 14.1) < 0.3))
                   | (((M.CY - 3) % 2.5) < 0.5) & ((np.abs(M.CX - 3.9) < 0.3) | (np.abs(M.CX - 31.1) < 0.3)))
    M.paint(holes, "#5a2e18")
    # a sheet bent up at the corner, as one is when it has been worked
    M.paint((M.X >= 27) & (M.X < 32) & (M.Y >= 11) & (M.Y < 15) & (M.Z >= 3.0) & (M.Z < 3.0 + (M.CX - 27) * 0.35), COPPER)
    return M.done()


def reinforced_stern() -> BA.Vol:
    """A transom lying face up: broad at the rail, narrowing to the post, with two gallery windows, a gilt rail
    along her head, a red band, and iron knees strapping it from inside."""
    M = Model(36, 18, 6)
    v = (M.CY - 2.5) / 13                     # 0 at the rail (back), 1 at the post (front)
    half = 15.5 - 6.5 * np.clip(v, 0, 1) ** 1.4
    face = (np.abs(M.CX - 18) <= half) & (v >= 0) & (v <= 1) & (M.Z < 2.0)
    course = np.floor((M.CY - 2.5) / 2.6).astype(int)
    base = np.array(hexc(PLANK[1]), np.float32)
    rgb = base[None, :] * (0.88 + 0.16 * h3(course, np.floor(M.CX / 10), 1, 7))[face][:, None]
    rgb[((M.CY - 2.5) % 2.6 < 0.5)[face]] *= 0.75
    M.paint(face, rgb)
    M.paint(face & (v >= 0.1) & (v < 0.22), PAINT_RED)
    # the taffrail, gilt, standing proud of the face
    rail = (np.abs(M.CX - 18) <= 15.8) & (M.CY >= 1.8) & (M.CY < 3.4) & (M.Z < 3.0)
    M.paint(rail, GILT)
    # two windows
    for wx in (12, 24):
        win = (np.abs(M.CX - wx) <= 3) & (M.CY >= 6) & (M.CY < 10.5) & (M.Z >= 1.5) & (M.Z < 2.0)
        M.paint(win, GLASS)
        M.paint(win & (M.CX - wx + (M.CY - 8.25) * 0.8 > 0.6) & (M.CX - wx + (M.CY - 8.25) * 0.8 < 1.6), "#6f8aa0")   # a glint
        M.paint(win & ((np.abs(M.CX - wx) < 0.3) | (np.abs(M.CY - 8.25) < 0.3)), DARK)
        frame = (np.abs(M.CX - wx) <= 3.6) & (M.CY >= 5.4) & (M.CY < 11.1) & (M.Z >= 1.5) & (M.Z < 2.5) & ~((np.abs(M.CX - wx) <= 3) & (M.CY >= 6) & (M.CY < 10.5))
        M.paint(frame, GILT[1])
    # the stern post down the middle and two iron knees
    slab(M, 16.8, 19.2, 10.5, 15.6, 0, 3.0, OAK)
    for kx in (5.5, 30.5):
        slab(M, kx - 0.8, kx + 0.8, 4, 12, 2.0, 2.6, GUN)
        M.paint((np.abs(M.CX - kx) < 0.4) & (((M.CY - 4) % 2.5) < 0.5) & (M.CY < 12) & (M.Z >= 2.5) & (M.Z < 3.0), "#6a6f7a")
    return M.done()


def bulkheads() -> BA.Vol:
    """A section of bulkhead lying flat: a heavy frame of dark timber, boards set across it caulked at the seams,
    braced corner to corner with a pair of timbers and bolted with iron."""
    M = Model(36, 18, 6)
    x0, x1, y0, y1 = 2.5, 33.5, 2.5, 15.5
    inner = slab(M, x0, x1, y0, y1, 0, 1.5, [PLANK[1], "#9a7448"])
    seams = inner & (((M.CX - x0) % 3.2) < 0.45)
    M.paint(seams, "#2a2018")
    for (a, b, c, d) in ((x0, x1, y0, y0 + 2), (x0, x1, y1 - 2, y1), (x0, x0 + 2, y0, y1), (x1 - 2, x1, y0, y1), (16.8, 19.2, y0, y1)):
        slab(M, a, b, c, d, 0, 2.8, OAK)
    for (p, q) in (((x0 + 1.5, y0 + 1.5), (16.8, y1 - 1.5)), ((19.2, y1 - 1.5), (x1 - 1.5, y0 + 1.5)),
                   ((x0 + 1.5, y1 - 1.5), (16.8, y0 + 1.5)), ((19.2, y0 + 1.5), (x1 - 1.5, y1 - 1.5))):
        seg(M, (p[0], p[1], 2.4), (q[0], q[1], 2.4), 1.0, OAK[1], keep=True)
    for bx in (x0 + 1, 18, x1 - 1):
        for by in (y0 + 1, y1 - 1):
            M.paint((np.abs(M.CX - bx) < 0.6) & (np.abs(M.CY - by) < 0.6) & (M.Z >= 2.5) & (M.Z < 3.2), "#6a6f7a")
    return M.done()


def knee(M: Model, x, y, flip, seed):
    """A hanging knee lying flat: an L of grown timber with a curved throat, bolted through each arm."""
    arm, w = 11, 3.2
    sx = -1 if flip else 1
    lx, ly = (M.CX - x) * sx, M.CY - y
    L = ((lx >= 0) & (lx <= arm) & (ly >= 0) & (ly <= w)) | ((lx >= 0) & (lx <= w) & (ly >= 0) & (ly <= arm * 0.9))
    throat = (lx > w) & (ly > w) & ((lx - w - 3) ** 2 + (ly - w - 3) ** 2 > 9) & (lx < w + 3) & (ly < w + 3)
    m = (L | throat) & (M.Z < 3.0)
    base = np.array(hexc(KNEE[seed % 2]), np.float32)
    grain = h3(np.floor((lx + ly) * 1.2), 0, M.IZ, seed)
    M.paint(m, base[None, :] * (0.85 + 0.15 * grain[m])[:, None])
    for (bx, by) in ((arm - 2, w / 2), (w / 2, arm * 0.9 - 2), (w + 1.2, w + 1.2)):
        M.paint((np.abs(lx - bx) < 0.6) & (np.abs(ly - by) < 0.6) & (M.Z >= 2.5) & (M.Z < 3.4), GUN[0])


def internal_bracing() -> BA.Vol:
    M = Model(36, 18, 5)
    knee(M, 2, 2.5, False, 0)
    knee(M, 22.5, 2.5, True, 1)
    knee(M, 22, 6.5, False, 2)
    return M.done()


def keg(M: Model, cx, cy, cz, r, length, seed=0):
    """A powder keg lying on its side, its axis toward the viewer: bellied staves, iron hoops, the head toward you."""
    y0 = cy - length / 2
    t = (M.CY - y0) / length
    rr = r * (0.86 + 0.14 * np.sin(np.clip(t, 0, 1) * math.pi))
    d2 = (M.CX - cx) ** 2 + (M.CZ - cz) ** 2
    m = (t >= 0) & (t <= 1) & (d2 <= rr * rr)
    ang = np.arctan2(M.CZ - cz, M.CX - cx)
    stave = np.floor((ang + math.pi) / (math.tau / 14)).astype(int)
    base = np.array(hexc(PLANK[seed % 3]), np.float32)
    M.paint(m, base[None, :] * (0.86 + 0.18 * h3(stave, seed, 0, 5))[m][:, None])
    hoop = m & ((np.abs(t - 0.12) < 0.05) | (np.abs(t - 0.88) < 0.05) | (np.abs(t - 0.35) < 0.03) | (np.abs(t - 0.65) < 0.03)) & (d2 >= (rr - 0.7) ** 2)
    M.paint(hoop, GUN)
    head = m & (t > 0.97)
    M.paint(head, RAW[seed % 2])
    M.paint(head & (d2 < 0.9), "#7a1f18")          # the bung, red-waxed: powder


def lined_magazine() -> BA.Vol:
    """An open powder chest lined with lead, two kegs of powder laid in it."""
    M = Model(36, 18, 11)
    x0, x1, y0, y1, h = 2, 33, 2, 16, 5
    walls = slab(M, x0, x1 + 1, y0, y1 + 1, 0, h, PLANK)
    hollow = (M.X >= x0 + 1) & (M.X < x1) & (M.Y >= y0 + 1) & (M.Y < y1) & (M.Z >= 1)
    M.a[hollow] = 0
    # the lead lining: a skin on the inside of the walls and floor
    skin = (M.X >= x0 + 1) & (M.X < x1) & (M.Y >= y0 + 1) & (M.Y < y1) & (M.Z >= 1) & (M.Z < h) & (
        (M.X < x0 + 1.5) | (M.X >= x1 - 0.5) | (M.Y < y0 + 1.5) | (M.Y >= y1 - 0.5) | (M.Z < 1.5))
    M.paint(skin, LEAD)
    lip = (M.Z >= h - 0.5) & (M.Z < h) & (M.a[..., 3] > 0)
    M.paint(lip, LEAD[1])
    for (a, b) in ((x0, x0 + 1.2), (x1 - 0.2, x1 + 1)):          # dark corner posts
        for (c, d) in ((y0, y0 + 1.2), (y1 - 0.2, y1 + 1)):
            slab(M, a, b, c, d, 0, h + 0.5, DARK)
    keg(M, 11, 9.5, 5.6, 4.6, 12, 0)
    keg(M, 24.5, 9.5, 5.6, 4.6, 12, 1)
    return M.done()


# --------------------------------------------------------------------------
# Rigging
# --------------------------------------------------------------------------

def cloth(M: Model, inside, z0, pal, seams=None, folds=0.0, seed=0):
    """Sailcloth lying flat over a mask of (x, y): one unit thick, panels sewn along seams (a function of x, y giving
    a coordinate whose whole numbers are the seams), rumpled by folds units."""
    lift = folds * (0.5 + 0.5 * np.sin(M.CX * 0.7 + seed) * np.sin(M.CY * 0.9 + seed * 2))
    m = inside & (M.Z >= z0 + np.floor(lift * BS.RES) / BS.RES) & (M.Z < z0 + 1 + np.floor(lift * BS.RES) / BS.RES)
    base = np.array(hexc(pal[seed % len(pal)]), np.float32)
    f = 0.95 + 0.07 * h3(M.IX // 3, M.IY // 3, 0, seed)
    rgb = base[None, :] * f[m][:, None]
    if seams is not None:
        s = seams(M.CX, M.CY)
        rgb[(np.abs(s - np.round(s)) < 0.06)[m]] *= 0.84
    M.paint(m, rgb)
    return m


def furled(M: Model, x0, x1, cy, cz, r, pal, gaskets=5, seed=0):
    """A sail furled on its yard: a soft lumpy roll of canvas along x over the spar, tied with gaskets."""
    lump = r * (0.93 + 0.07 * np.sin(M.CX * 0.9 + seed) * np.sin(M.CX * 0.31 + seed))
    taper = np.clip(np.minimum(M.CX - x0, x1 - M.CX) / 4, 0.35, 1)
    d2 = (M.CY - cy) ** 2 + ((M.CZ - cz) * 1.15) ** 2
    m = (M.CX >= x0) & (M.CX <= x1) & (d2 <= (lump * taper) ** 2)
    base = np.array(hexc(pal[0]), np.float32)
    wrinkle = np.sin(np.arctan2(M.CZ - cz, M.CY - cy) * 3 + M.CX * 0.8)
    M.paint(m, base[None, :] * (0.93 + 0.08 * wrinkle[m])[:, None])
    for k in range(gaskets):
        gx = x0 + (x1 - x0) * (k + 0.5) / gaskets
        M.paint(m & (np.abs(M.CX - gx) < 0.45) & (d2 >= ((lump * taper) - 0.5) ** 2), ROPE)


def yard(M: Model, x0, x1, cy, cz, r=1.0, pal=PINE):
    seg(M, (x0, cy, cz), (x1, cy, cz), lambda t: r * (0.65 + 0.35 * np.sin(t * math.pi)), pal)


def block(M: Model, cx, cy, z0, seed=0):
    """A rigging block lying flat: an oval shell of timber, a brass-bound sheave in it."""
    d = ((M.CX - cx) / 1.4) ** 2 + ((M.CY - cy) / 1.0) ** 2
    m = (d <= 1) & (M.Z >= z0) & (M.Z < z0 + 1.5)
    M.paint(m, PLANK[seed % 2])
    M.paint(m & (d <= 0.35) & (M.Z >= z0 + 1), BRASS)
    M.paint(m & (d > 0.75), BRASS[1])


def handy_lateen() -> BA.Vol:
    """A lateen sail spread on the deck, its long yard along the head, the clew drawn forward and its sheet coiled."""
    M = Model(36, 18, 5)
    A, B, C = (2.5, 3.0), (33.5, 4.5), (23.5, 15.5)
    def side(p, q):
        return (q[0] - p[0]) * (M.CY - p[1]) - (q[1] - p[1]) * (M.CX - p[0])
    inside = (side(A, B) >= 0) & (side(B, C) >= 0) & (side(C, A) >= 0)
    cloth(M, inside, 0, CANVAS, seams=lambda x, y: (x - 0.25 * y) / 3.4, folds=0.6, seed=1)
    # the bolt rope round the edges
    edge = inside & ~((side(A, B) > 1.4) & (side(B, C) > 1.6) & (side(C, A) > 1.6)) & (M.Z < 2)
    M.paint(edge & (M.a[..., 3] > 0), ROPE[1])
    seg(M, (A[0] - 1, A[1] - 0.6, 1.4), (B[0] + 1, B[1] - 0.6, 1.4), lambda t: 0.6 + 0.6 * np.sin(t * math.pi), PINE)
    # the sheet from the clew, in a small coil
    seg(M, (C[0], C[1], 1.2), (29, 14.5, 0.6), 0.4, ROPE[0])
    for k in range(2):
        ring = (np.abs(np.hypot(M.CX - 31.5, M.CY - 13) - (1.3 + 0.7 * k)) < 0.35) & (M.Z >= 0) & (M.Z < 1)
        M.paint(ring, ROPE[k % 2])
    return M.done()


def quick_setting() -> BA.Vol:
    """A square sail furled on its yard, rigged with brass-bound blocks for its clewlines and buntlines, so it can be
    let fall and sheeted home in moments."""
    M = Model(36, 18, 8)
    yard(M, 1.5, 34.5, 6, 3.4, 1.2)
    furled(M, 4, 32, 7.5, 3.6, 3.0, CANVAS, gaskets=6, seed=2)
    for i, bx in enumerate((7, 14, 21, 28)):
        block(M, bx, 13.5, 0, i)
        seg(M, (bx, 10, 3.0), (bx, 12.8, 1.0), 0.35, ROPE[1])
    seg(M, (7, 14.8, 0.6), (28, 14.8, 0.6), 0.35, ROPE[0])          # the fall running through them
    for k in (1.5, 34.5):                                             # iron at the yardarms
        M.paint((np.abs(M.CX - (2.6 if k < 10 else 33.4)) < 0.5) & ((M.CY - 6) ** 2 + (M.CZ - 3.4) ** 2 < 1.4 ** 2), GUN)
    return M.done()


def racing_canvas() -> BA.Vol:
    """A long yard with a light sail of fine bleached canvas furled on it, and a red racing pennant laid out along it."""
    M = Model(54, 18, 8)
    yard(M, 1.5, 52.5, 6.5, 3.4, 1.15)
    furled(M, 4.5, 49.5, 7.5, 3.5, 2.7, WHITE_CANVAS, gaskets=8, seed=4)
    # the pennant: a long red tail swallowed at the end, lying in loose waves
    t = (M.CX - 6) / 40
    width = 2.2 * (1 - 0.7 * np.clip(t, 0, 1))
    wave = 13 + 0.9 * np.sin(t * 9)
    m = (t >= 0) & (t <= 1) & (np.abs(M.CY - wave) <= width / 2 + 0.3) & (M.Z < 1)
    m &= ~((t > 0.92) & (np.abs(M.CY - wave) < width * 0.25))
    M.paint(m, PAINT_RED)
    M.paint(m & (np.abs(M.CY - wave) < 0.3), "#e8dcc0")
    seg(M, (5, 9.5, 2.5), (6.4, 12.6, 0.6), 0.35, ROPE[0])
    return M.done()


def heavy_canvas() -> BA.Vol:
    """A stack of heavy canvas folded in four, the folds rounded at the front, double-stitched seams, a rope round it."""
    M = Model(36, 18, 9)
    x0, x1, y0, y1 = 3, 33, 3, 14.5
    for k in range(4):
        z = k * 1.6
        dx = (h3(k, 9, 1) - 0.5) * 1.4
        layer = (M.CX >= x0 + dx) & (M.CX <= x1 + dx) & (M.CY >= y0) & (M.CY <= y1 - 0.8) & (M.Z >= z) & (M.Z < z + 1.5)
        # the fold at the front, rounded
        fold = (M.CX >= x0 + dx) & (M.CX <= x1 + dx) & ((M.CY - (y1 - 0.8)) ** 2 + (M.CZ - z - 0.75) ** 2 <= 0.85 ** 2) & (M.CY > y1 - 0.8)
        m = layer | fold
        base = np.array(hexc(HEAVY_CANVAS[k % 3]), np.float32)
        f = 0.94 + 0.08 * h3(M.IX // 2, M.IY // 3, M.IZ, k)
        rgb = base[None, :] * f[m][:, None]
        seam = (((M.CX - x0 - dx) % 7.5) < 0.5) | ((((M.CX - x0 - dx) % 7.5) > 1.0) & (((M.CX - x0 - dx) % 7.5) < 1.5))
        rgb[seam[m]] *= 0.8
        M.paint(m, rgb)
    for x in (9, 27):
        M.lashing(x, 2, 15, 0, 6, 0.6)
    return M.done()


def studding_sails() -> BA.Vol:
    """A studding sail spread out: light canvas, wider at the foot, its small yard along the head, the boom along the
    foot with an iron boom-iron at its end."""
    M = Model(36, 18, 5)
    # the head runs along the back, the foot (longer) along the front
    t = np.clip((M.CY - 3.5) / 10.5, 0, 1)
    left, right = 7 - 4.5 * t, 29 + 4.5 * t
    inside = (M.CY >= 3.5) & (M.CY <= 14) & (M.CX >= left) & (M.CX <= right)
    cloth(M, inside, 0, ["#d6c49c", "#ccb990"], seams=lambda x, y: (x - 18) / (3.0 + 0.04 * (y - 3.5)), folds=0.5, seed=3)
    seg(M, (6, 3.0, 1.2), (30, 3.0, 1.2), 0.75, PINE)                         # the yard
    seg(M, (1.0, 14.8, 1.3), (35, 14.8, 1.3), lambda tt: 1.0 - 0.3 * tt, PINE)  # the boom
    for bx in (1.6, 33.8):
        M.paint((np.abs(M.CX - bx) < 0.6) & ((M.CY - 14.8) ** 2 + (M.CZ - 1.3) ** 2 <= 1.6 ** 2), GUN)
    seg(M, (31.5, 14.4, 1.0), (33, 10, 0.5), 0.35, ROPE[0])                    # tack line
    return M.done()


def spare_spars() -> BA.Vol:
    """Three spars of pine, tapered, two below and one in the groove between them, lashed at two points, their heels
    capped in iron."""
    M = Model(36, 18, 8)
    for i, (y, z, r, x0, x1) in enumerate(((6.5, 2.0, 2.0, 1.5, 34), (11.0, 2.0, 2.0, 2.5, 34.5), (8.75, 5.4, 1.7, 3.5, 33.5))):
        prof = lambda tt, r=r: r * (1 - 0.35 * tt)
        m = seg(M, (x0, y, z), (x1, y, z), prof, PINE[i % 3:] + PINE[: i % 3])
        # the end grain at the heel, paler, then an iron ferrule
        M.paint(m & (M.CX < x0 + 0.5), RAW[0])
        M.paint(m & (M.CX >= x0 + 0.5) & (M.CX < x0 + 1.5), GUN)
        M.paint(m & (M.CX > x1 - 0.5), RAW[1])
    for x in (10, 26):
        M.lashing(x, 3.5, 14, 0, 7.6, 0.7)
    return M.done()


def chain_path(M: Model, pts, z, pal=CHAIN, step=1.15):
    """Iron chain laid along a polyline (x, y) at height z: links one after another, alternately lying flat (an oval
    ring with a hole) and on edge (a bar), so it reads as chain."""
    pts = np.array(pts, np.float32)
    seglen = np.hypot(*np.diff(pts, axis=0).T)
    total, k, s = seglen.sum(), 0, 0.0
    cum = np.concatenate([[0], np.cumsum(seglen)])
    while s < total:
        i = min(np.searchsorted(cum, s, side="right") - 1, len(seglen) - 1)
        f = (s - cum[i]) / seglen[i]
        c = pts[i] + (pts[i + 1] - pts[i]) * f
        d = (pts[i + 1] - pts[i]) / seglen[i]
        u = (M.CX - c[0]) * d[0] + (M.CY - c[1]) * d[1]
        v = -(M.CX - c[0]) * d[1] + (M.CY - c[1]) * d[0]
        zz = M.CZ - z
        if k % 2 == 0:
            e = (u / 1.25) ** 2 + (v / 0.85) ** 2
            m = (e <= 1) & (e > 0.3) & (np.abs(zz) <= 0.45)
        else:
            e = (u / 1.25) ** 2 + (zz / 0.85) ** 2
            m = (e <= 1) & (e > 0.3) & (np.abs(v) <= 0.45)
        M.paint(m, pal[k % 2])
        s += step
        k += 1


def chain_slings() -> BA.Vol:
    """A heavy iron chain laid in loops, as it is when it comes out of the yard's slings, a shackle at one end and a
    hook at the other."""
    M = Model(36, 18, 5)
    pts = []
    for k in range(64):
        a = k / 63 * math.tau * 1.6
        pts.append((9 + 5.2 * math.cos(a) + k * 0.12, 9 + 5.2 * math.sin(a)))
    pts += [(22, 13.5), (26, 6), (30, 9.5)]
    chain_path(M, pts, 1.0)
    # the hook: a thick J of iron
    hx, hy = 31.5, 9.5
    r = np.hypot(M.CX - (hx + 1.4), M.CY - hy)
    ang = np.arctan2(M.CY - hy, M.CX - (hx + 1.4))
    jm = (np.abs(r - 1.6) < 0.65) & (ang > -2.3) & (np.abs(M.CZ - 1.0) <= 0.7)
    M.paint(jm, GUN)
    M.paint((M.CX - 30.3) ** 2 + (M.CY - 9.5) ** 2 + (M.CZ - 1.0) ** 2 <= 0.9 ** 2, GUN)
    # the shackle at the inner end
    sx, sy = pts[0]
    M.paint((np.abs(np.hypot(M.CX - sx + 1.5, M.CY - sy) - 1.3) < 0.45) & (np.abs(M.CZ - 1.0) <= 0.6), GUN)
    seg(M, (sx - 1.5, sy - 1.6, 1.0), (sx - 1.5, sy + 1.6, 1.0), 0.4, "#6a6f7a")
    return M.done()


def deadeye(M: Model, cx, cy, z0, seed=0):
    """A deadeye lying flat: a round block of hardwood with three holes for the lanyard, an iron strop round it."""
    d = np.hypot(M.CX - cx, M.CY - cy)
    m = (d <= 2.4) & (M.Z >= z0) & (M.Z < z0 + 1.5)
    M.paint(m, OAK[seed % 2])
    M.paint(m & (d > 1.9), GUN)
    for k in range(3):
        a = k * math.tau / 3 + 0.5
        M.paint(m & (np.hypot(M.CX - cx - math.cos(a) * 1.0, M.CY - cy - math.sin(a) * 1.0) < 0.5), "#1c140e")


def tight_rigging() -> BA.Vol:
    """A coil of tarred shroud-laid rope flaked down flat, and a pair of deadeyes set up with their lanyard, the
    chainplate below."""
    M = Model(36, 18, 5)
    cx, cy = 9.5, 9
    r = np.hypot(M.CX - cx, M.CY - cy)
    a = np.arctan2(M.CY - cy, M.CX - cx)
    turn = (r - 1.5 - (a + math.pi) / math.tau * 1.2) / 1.2      # a spiral, one rope's width a turn
    coil = (r >= 1.5) & (r <= 7.2) & (np.abs(turn - np.round(turn)) < 0.42) & (M.Z < 1.5 + 0.5 * (r < 4.5))
    twist = ((M.IX + M.IY) % 3) == 0
    M.paint(coil & ~twist, TAR)
    M.paint(coil & twist, "#2e2418")
    # the rope's end led across to the upper deadeye
    seg(M, (16.5, 9, 0.6), (21.5, 5, 0.8), 0.6, TAR)
    deadeye(M, 23.5, 5, 0, 0)
    deadeye(M, 23.5, 13, 0, 1)
    for k in range(3):                                            # the lanyard rove between them
        seg(M, (22.5 + k, 6.5, 1.4), (22.5 + k, 11.5, 1.4), 0.35, ROPE[k % 2])
    slab(M, 22.9, 24.1, 15.3, 17.0, 0, 1.0, GUN)                  # the chainplate
    seg(M, (27, 5, 0.8), (34, 4, 0.6), 0.65, TAR)                 # the shroud's end
    M.paint((np.abs(M.CX - 26.2) < 0.6) & (np.abs(M.CY - 5) < 1.0) & (M.Z < 1.6), ROPE[1])
    return M.done()


# --------------------------------------------------------------------------
# Gun fittings
# --------------------------------------------------------------------------

def chocks(M: Model, xs, y0, y1, h=2.2):
    """Timber chocks under a stowed barrel: a block across y at each x, notched where the barrel lies in it."""
    for i, x in enumerate(xs):
        slab(M, x - 1.4, x + 1.4, y0, y1, 0, h, PLANK[i % 2])


def chase_guns() -> BA.Vol:
    """A pair of long, slim chase guns off their mounts, laid on chocks muzzle to breech: one for the bow, one for the
    stern."""
    M = Model(36, 18, 8)
    chocks(M, (9, 27), 1.5, 16.5)
    barrel(M, 4.5, 29, 4.6, 3.9, 1.9, 1.3, GUN, rings=(0.22, 0.45, 0.7), swell=0.35, seed=0)
    # the other gun the other way round: drawn in a scratch model and turned end for end
    S = Model(36, 18, 8)
    barrel(S, 4.5, 29, 13.6, 3.9, 1.9, 1.3, GUN, rings=(0.22, 0.45, 0.7), swell=0.35, seed=1)
    flip = S.a[:, :, ::-1]
    on = flip[..., 3] > 0
    M.a[on] = flip[on]
    # a tompion of wood in each mouth, its brass boss catching the light
    for (x, y) in ((33.6, 4.6), (2.4, 13.6)):
        m = (np.abs(M.CX - x) < 0.5) & ((M.CY - y) ** 2 + (M.CZ - 3.9) ** 2 < 0.9 ** 2)
        M.paint(m, RAW[1])
        M.paint(m & ((M.CY - y) ** 2 + (M.CZ - 3.9) ** 2 < 0.3 ** 2), BRASS)
    return M.done()


def swivel(M: Model, x0, cy, z_rail, seed=0):
    """A swivel gun stepped on a rail: a short iron barrel in a forked yoke, the yoke's pin down into the timber, a
    tiller out behind the breech to train it by."""
    rb, length = 1.8, 14
    cz = z_rail + 4.6
    tx = barrel(M, x0, length, cy, cz, rb, 1.3, GUN, rings=(0.35,), swell=0.45, seed=seed)
    w = rb + 1.0
    for side in (-1, 1):                                                        # the fork's arms
        seg(M, (tx, cy + side * w, cz - 0.2), (tx, cy + side * w, cz - rb - 1.3), 0.5, GUN)
    seg(M, (tx, cy - w, cz - rb - 1.3), (tx, cy + w, cz - rb - 1.3), 0.55, GUN)  # its crown
    seg(M, (tx, cy, cz - rb - 1.3), (tx, cy, z_rail - 0.5), 0.55, GUN)          # the pin
    m = ((M.CX - tx) ** 2 + (M.CY - cy) ** 2 <= 1.3 ** 2) & (M.Z >= z_rail) & (M.Z < z_rail + 0.5)
    M.paint(m, GUN[1])                                                          # the iron plate it turns on
    seg(M, (x0 - 1.6, cy, cz), (x0 - 6.0, cy, cz - 1.4), 0.4, GUN)              # the tiller
    M.paint((M.CX - (x0 - 6.3)) ** 2 + (M.CY - cy) ** 2 + (M.CZ - (cz - 1.5)) ** 2 <= 0.65 ** 2, GUN)


def turned_into(M: Model, S: Model, src, dst, deg):
    """Lay what is drawn in S into M, turned deg degrees about the upright through src (units, in S) and set down with
    that upright at dst (units, in M)."""
    r = math.radians(deg)
    ca, sa = math.cos(r), math.sin(r)
    iy, ix = np.indices((M.L, M.W)).astype(np.float32)
    dx, dy = (ix + 0.5) / BS.RES - dst[0], (iy + 0.5) / BS.RES - dst[1]
    sx = np.floor((dx * ca + dy * sa + src[0]) * BS.RES).astype(int)
    sy = np.floor((-dx * sa + dy * ca + src[1]) * BS.RES).astype(int)
    ok = (sx >= 0) & (sx < S.W) & (sy >= 0) & (sy < S.L)
    h = min(M.H, S.H)
    got = S.a[:h, np.clip(sy, 0, S.L - 1), np.clip(sx, 0, S.W - 1)]
    on = (got[..., 3] > 0) & ok[None]
    M.a[:h][on] = got[on]


def swivel_guns() -> BA.Vol:
    """Two swivel guns stepped on a length of ship's rail, each trained out over the side, ready to sweep a deck."""
    M = Model(36, 18, 10)
    cy, top = 6.0, 1.6
    slab(M, 2.0, 34.0, cy - 2.4, cy + 2.4, 0, top, OAK)                         # the rail's cap
    slab(M, 2.0, 34.0, cy + 1.8, cy + 2.4, 0, top + 0.5, OAK[1])                 # its moulding
    for i, px in enumerate((11.5, 26.5)):
        S = Model(36, 18, 10)
        swivel(S, 18 - 14 * 0.42, 9, top, i)          # drawn with its pin at (18, 9)
        turned_into(M, S, (18, 9), (px, cy), 25)
    return M.done()


def gunlock(M: Model, x0, cy, z0, L=12.0, seed=0):
    """A flintlock for a great gun lying on its side, L units long: the lock plate, the cock holding its flint, the
    frizzen standing over the pan, screws of brass."""
    k = L / 8
    u = (M.CX - x0) / L
    halfw = k * (1.4 * (1 - 0.45 * np.clip(u, 0, 1)) + 0.2 * np.sin(np.clip(u, 0, 1) * math.pi))
    plate = (u >= 0) & (u <= 1) & (np.abs(M.CY - cy) <= halfw) & (M.Z >= z0) & (M.Z < z0 + 0.5)
    M.paint(plate, ["#a3a8b0", "#989da6"])
    M.paint(plate & (np.abs(M.CY - cy) > halfw - 0.5), "#6c7079")
    # the pan, a little brass trough at the front, and the frizzen standing up behind it, bright where the flint strikes
    slab(M, x0 + 6.2 * k, x0 + 7.6 * k, cy - 0.8 * k, cy + 0.8 * k, z0 + 0.5, z0 + 1.2, BRASS)
    slab(M, x0 + 5.6 * k, x0 + 6.2 * k, cy - 0.7 * k, cy + 0.7 * k, z0 + 0.5, z0 + 3.0 * k, ["#c4c8cf", "#b4b9c1"])
    # the cock: a dark neck curving up from its tumbler, its jaws holding a black flint toward the frizzen
    pts = [(1.6, 0.4), (2.2, 1.8), (3.2, 2.6), (4.2, 2.8)]
    for a, b in zip(pts, pts[1:]):
        seg(M, (x0 + a[0] * k, cy, z0 + a[1] * k), (x0 + b[0] * k, cy, z0 + b[1] * k), 0.45 * k, ["#4a4e56", "#42454c"])
    slab(M, x0 + 3.8 * k, x0 + 4.8 * k, cy - 0.6 * k, cy + 0.6 * k, z0 + 2.2 * k, z0 + 3.4 * k, "#3c3f46")
    slab(M, x0 + 4.8 * k, x0 + 5.5 * k, cy - 0.5 * k, cy + 0.5 * k, z0 + 2.5 * k, z0 + 3.1 * k, "#16171a")
    for (dx, dy) in ((1.0, 0.0), (6.9, 0.0), (3.6, 0.8)):
        M.paint(((M.CX - x0 - dx * k) ** 2 + (M.CY - cy - dy * k) ** 2 < 0.45) & (M.Z >= z0 + 0.5) & (M.Z < z0 + 1.0), BRASS[0])


def gunlocks() -> BA.Vol:
    """An open case of gunlocks: two in their places on green baize, spare flints and a coiled firing lanyard in
    the third."""
    M = Model(36, 18, 7)
    x0, x1, y0, y1, h = 2, 34, 3, 15.5, 2.5
    slab(M, x0, x1, y0, y1, 0, h, PLANK)
    hollow = (M.X >= x0 + 0.5) & (M.X < x1 - 0.5) & (M.Y >= y0 + 0.5) & (M.Y < y1 - 0.5) & (M.Z >= 1)
    M.a[hollow] = 0
    slab(M, x0 + 0.5, x1 - 0.5, y0 + 0.5, y1 - 0.5, 1.0, 1.5, ["#3e5a3c", "#36513a"])          # the baize
    for x in (16, 29):                                                                        # dividers
        slab(M, x - 0.25, x + 0.25, y0, y1, 0, h - 0.5, PLANK[2])
    slab(M, x0, x1, y0, y0 + 0.6, 0, h + 0.4, PLANK[2])                                       # the hinge side
    for x, g in ((x0, 0), (x1 - 0.5, 1)):
        slab(M, x, x + 0.5, y1 - 2, y1, h - 0.6, h + 0.01, BRASS[g])                           # corner plates
    for i, x in enumerate((3.0, 16.8)):
        gunlock(M, x, 9.3, 1.5, 11.6, i)
    # spare flints and a little coil of lanyard
    for k, (fx, fy) in enumerate(((30, 4.6), (31.6, 6.0), (30.2, 7.4))):
        slab(M, fx, fx + 1.6, fy, fy + 1.1, 1.5, 2.1, ["#2e3036", "#3b3d44", "#25272c"][k])
    r = np.hypot(M.CX - 31.5, M.CY - 12.2)
    coil = ((np.abs(r - 1.2) < 0.4) | (np.abs(r - 2.2) < 0.4)) & (M.Z >= 1.5) & (M.Z < 2.2)
    M.paint(coil, ROPE)
    return M.done()


def shot_furnace() -> BA.Vol:
    """A shot furnace knocked down for stowing: a squat brick oven, its iron door open on a red-hot glow, a short
    length of stovepipe beside it, and the long iron tongs for carrying the shot."""
    M = Model(36, 18, 12)
    BRICK = ["#a4472e", "#9a3f28", "#b04f34"]
    x0, x1, y0, y1, h = 3, 21, 2, 15, 9
    oven = slab(M, x0, x1, y0, y1, 0, h, BRICK)
    course = oven & ((np.floor(M.Z) % 2 == 0) & (M.Z - np.floor(M.Z) < 0.34))
    M.paint(course, "#d9c7a8")                                                     # the mortar between courses
    arch = (np.abs(M.CX - 12) < 4.2) & (M.Y >= y1 - 0.5) & (M.Z < 5.5) & (M.Z >= 1)
    M.a[arch & (M.Y >= y1 - 0.5)] = 0
    M.paint((np.abs(M.CX - 12) < 4.0) & (M.Y >= y1 - 2.5) & (M.Y < y1 - 0.5) & (M.Z >= 1) & (M.Z < 5.2), ["#ff9a2e", "#ffb84a", "#f07a1c"])
    for gx in (9.5, 12, 14.5):                                                    # the grate bars across the fire
        slab(M, gx - 0.3, gx + 0.3, y1 - 3, y1, 1.0, 1.6, GUN)
    slab(M, 7.5, 8.1, y1 - 0.2, y1 + 1.8, 0.8, 5.6, GUN)                           # the iron door, swung open
    slab(M, x0 + 4, x1 - 4, y0 + 3, y1 - 3, h, h + 0.6, GUN)                       # an iron plate over the fire, to heat the shot on
    for k, (bx, by) in enumerate(((10, 6.5), (13.5, 7), (12, 10))):
        M.ball(bx, by, h + 1.4, 1.2, k)
    seg(M, (27, 5, 2.4), (33, 5, 2.4), 2.2, GUN)                                     # the stovepipe, laid down
    M.paint((np.abs(M.CX - 33) < 0.6) & ((M.CY - 5) ** 2 + (M.CZ - 2.4) ** 2 < 1.6 ** 2), "#16171a")
    seg(M, (24, 11, 0.6), (34, 13.5, 0.6), 0.45, GUN)                                # the tongs
    seg(M, (24, 12.4, 0.6), (34, 13.9, 0.6), 0.45, GUN[1])
    M.ball(23.4, 11.7, 1.4, 1.3, 2)                                                 # and a ball in their jaws
    return M.done()


def grapnel(M: Model, cx, cy, z0, L=12.0, deg=0.0, seed=0):
    """A grappling iron lying on its side: the shank with its ring, and four curved flukes at the crown."""
    r = math.radians(deg)
    ux, uy = math.cos(r), math.sin(r)
    ex, ey = cx + ux * L, cy + uy * L
    seg(M, (cx, cy, z0 + 0.8), (ex, ey, z0 + 0.8), 0.55, GUN)                       # the shank
    ring = (np.abs(np.hypot(M.CX - (cx - ux * 1.3), M.CY - (cy - uy * 1.3)) - 1.1) < 0.35) & (np.abs(M.CZ - z0 - 0.8) < 0.4)
    M.paint(ring, GUN[1])
    for k, a in enumerate((-1.1, -0.45, 0.45, 1.1)):                                # the flukes, curling back
        fx, fy = math.cos(r + a), math.sin(r + a)
        p1 = (ex + fx * 2.4, ey + fy * 2.4, z0 + 0.8 + (0.9 if k in (1, 2) else 0))
        seg(M, (ex, ey, z0 + 0.8), p1, 0.45, GUN)
        seg(M, p1, (p1[0] - ux * 1.4, p1[1] - uy * 1.4, p1[2]), 0.4, GUN[k % 2])


def grapnels() -> BA.Vol:
    """Two grappling irons on a coil of their line, ready to be thrown at an enemy's rigging."""
    M = Model(36, 18, 6)
    r = np.hypot(M.CX - 9, M.CY - 9)
    for k, rr in enumerate((2.0, 3.2, 4.4, 5.6, 6.8)):                              # the line, coiled down flat
        M.paint((np.abs(r - rr) < 0.55) & (M.Z < 1.1 + 0.25 * (k % 2)), ROPE)
    seg(M, (15.6, 9, 0.5), (21, 6.5, 0.5), 0.5, ROPE)                               # and led off to the irons
    grapnel(M, 21.5, 6.2, 0, 9.0, -10, 0)
    grapnel(M, 19.5, 12.5, 0, 9.0, 12, 1)
    seg(M, (15.0, 11.5, 0.5), (19.0, 12.3, 0.5), 0.5, ROPE)
    return M.done()


def mortar() -> BA.Vol:
    """A sea mortar on its bed: a squat, thick-walled iron pot cocked up in a heavy oak bed, its trunnions in iron
    capsquares, a bomb with its fuse beside it."""
    M = Model(36, 18, 14)
    slab(M, 2, 22, 2, 16, 0, 3, OAK)                                                 # the bed
    slab(M, 2, 22, 2, 16, 2.6, 3, OAK[1])
    for y in (2.6, 14.6):                                                           # the cheeks holding the trunnions
        slab(M, 7, 17, y, y + 1.0, 3, 7, OAK_LIGHT)
        slab(M, 10.4, 13.6, y - 0.2, y + 1.2, 6.6, 7.4, GUN)                          # the capsquares
    seg(M, (12, 3.4, 6.2), (12, 14.6, 6.2), 1.0, GUN)                                # the trunnions
    # the pot: a short fat barrel cocked up at 45 degrees, its mouth wide and black
    ax = np.array([math.cos(math.radians(45)), 0.0, math.sin(math.radians(45))], np.float32)
    c0 = np.array([12 - 3.0, 9, 6.2 - 3.0], np.float32)
    t = (M.CX - c0[0]) * ax[0] + (M.CY - c0[1]) * ax[1] + (M.CZ - c0[2]) * ax[2]
    qx, qy, qz = M.CX - (c0[0] + t * ax[0]), M.CY - (c0[1] + t * ax[1]), M.CZ - (c0[2] + t * ax[2])
    d = np.sqrt(qx * qx + qy * qy + qz * qz)
    rr = 4.6 - 0.6 * np.sin(np.clip(t / 9, 0, 1) * math.pi)
    body = (t >= 0) & (t <= 9) & (d <= rr)
    M.paint(body, GUN)
    M.paint(body & (np.abs(t - 7.6) < 0.5), GUN[2])                                  # the reinforcing ring
    M.paint(body & (t > 8.4) & (d >= rr - 1.0), GUN[2])                               # the lip
    M.a[body & (t > 6.0) & (d < rr - 1.3)] = 0                                      # the bore
    M.paint((t >= 6.0) & (t < 6.5) & (d < rr - 1.3), "#16171a")
    M.ball(28.5, 9, 3.2, 3.2, 1)                                                     # a bomb, with its wooden fuse
    seg(M, (28.5, 9, 6.0), (28.5, 9, 7.6), 0.5, RAW[0])
    return M.done()


def powder_hoist() -> BA.Vol:
    """A powder hoist taken down: the gallows' two posts and its beam, the block and whip, and a powder keg."""
    M = Model(36, 18, 8)
    slab(M, 1, 35, 2, 4, 0, 1.8, PINE)                                               # the beam
    for x in (2, 26):                                                               # the two posts, shorter
        slab(M, x, x + 8, 6, 8, 0, 1.8, PINE[1:])
    slab(M, 15, 18.5, 1.6, 4.4, 1.8, 3.2, OAK)                                       # the block on the beam
    M.paint((np.hypot(M.CX - 16.7, M.CY - 3) < 0.9) & (M.Z >= 3.2) & (M.Z < 3.6), BRASS)
    for k, rr in enumerate((1.4, 2.4, 3.4)):                                        # the whip, coiled
        M.paint((np.abs(np.hypot(M.CX - 21, M.CY - 12.5) - rr) < 0.45) & (M.Z < 0.9 + 0.2 * k), ROPE)
    keg(M, 9, 13, 3.2, 3.1, 7.5, 1)                                                  # a keg to be swung up
    seg(M, (34, 7, 0.5), (34, 16, 0.5), 0.45, GUN)                                   # its can hook
    return M.done()


def iron_ram() -> BA.Vol:
    """An iron ram: a long, tapering beak of riveted plate to be fitted over her forefoot, its point blunt and bright,
    and the straps that bolt it to her stem."""
    M = Model(36, 18, 8)
    t = np.clip((M.CX - 2) / 30, 0, 1)
    half = 6.2 * (1 - t) + 0.9
    hz = 4.6 * (1 - t) + 0.8
    beak = (M.CX >= 2) & (M.CX <= 32) & (np.abs(M.CY - 9) <= half) & (M.Z < hz)
    M.paint(beak, ["#3e434c", "#444952", "#393e46"])
    M.paint(beak & (np.abs(M.CY - 9) > half - 0.6), "#5c626c")                       # its plate edges
    M.paint(beak & (M.CX > 29), ["#9aa1ac", "#8a919b"])                               # the point, worn bright
    dots(M, beak, 3, "#8a919b")                                                      # rivet heads
    for x in (4, 9):                                                                # the straps to her stem
        slab(M, x, x + 1.4, 1.0, 17.0, 0, 1.0, GUN)
        for y in (1.6, 16.0):
            M.paint((np.hypot(M.CX - x - 0.7, M.CY - y) < 0.5) & (M.Z >= 1.0) & (M.Z < 1.5), BRASS)
    return M.done()


# --------------------------------------------------------------------------
# Parts: things a captain fits into a gun's or a fitting's sockets herself
# (src/sim/parts.js). Each takes one cell.
# --------------------------------------------------------------------------

def full_charge_ladles() -> BA.Vol:
    """Two powder ladles crossed: long copper scoops on ash staves, for a full charge of powder."""
    M = Model(18, 18, 6)
    for k, (p0, p1) in enumerate((((2.5, 3.5), (15.5, 14.5)), ((2.5, 14.5), (15.5, 3.5)))):
        z = 1.0 + 1.4 * k
        ux, uy = p1[0] - p0[0], p1[1] - p0[1]
        L = math.hypot(ux, uy); ux, uy = ux / L, uy / L
        mid = (p0[0] + ux * 9.5, p0[1] + uy * 9.5)
        seg(M, (p0[0], p0[1], z), (mid[0], mid[1], z), 0.5, PINE)                    # the stave
        # the scoop: a copper half-cylinder open on top, round its end of the stave
        t = (M.CX - mid[0]) * ux + (M.CY - mid[1]) * uy
        q = np.hypot(M.CX - (mid[0] + t * ux), M.CY - (mid[1] + t * uy))
        d = np.hypot(q, M.CZ - (z + 0.2))
        scoop = (t >= 0) & (t <= 5.2) & (d <= 1.9) & (d >= 1.2) & (M.CZ <= z + 0.9)
        M.paint(scoop, COPPER)
        M.paint((t >= 5.0) & (t <= 5.4) & (d <= 1.9) & (M.CZ <= z + 0.9), COPPER[2])   # its closed end
    return M.done()


def sights_and_quoins() -> BA.Vol:
    """Two oak quoins, the wedges that lay a gun's elevation, each with its handle, and a brass sight bar between."""
    M = Model(18, 18, 6)
    for k, (y, col) in enumerate(((1.2, OAK_LIGHT), (12.6, KNEE))):
        # a wedge: thick at the back, thin at its point, scored across its sloping face
        t = np.clip((M.CX - 3) / 12, 0, 1)
        wedge = (M.CX >= 3) & (M.CX <= 15) & (M.Y >= y) & (M.Y < y + 4.0) & (M.Z < 0.6 + 3.4 * (1 - t))
        M.paint(wedge, col)
        for sx in (6.0, 9.0, 12.0):
            M.paint(wedge & (np.abs(M.CX - sx) < 0.3), OAK[2])
        seg(M, (1.2, y + 2.0, 2.4), (3.2, y + 2.0, 2.4), 0.7, OAK[2])                 # the handle peg
    # the sight: a bright brass bar on its block, a notched leaf standing at one end and a bead at the other
    slab(M, 2.5, 15.5, 7.2, 10.8, 0, 1.0, OAK)
    slab(M, 3, 15, 8.0, 10.0, 1.0, 1.8, BRASS)
    slab(M, 13.6, 15.0, 8.0, 10.0, 1.8, 4.4, BRASS[0])
    M.a[(M.X >= 13.6) & (M.X < 15.0) & (np.abs(M.CY - 9.0) < 0.45) & (M.Z >= 3.2)] = 0   # the notch
    M.paint((np.hypot(M.CY - 9.0, M.CZ - 2.4) < 0.7) & (np.abs(M.CX - 3.6) < 0.5), BRASS[1])
    return M.done()


def quick_tackle() -> BA.Vol:
    """Gun tackle: two oak blocks with brass sheaves, reeved with new rope coiled down beside them."""
    M = Model(18, 18, 6)
    r = np.hypot(M.CX - 11.5, M.CY - 11)
    for k, rr in enumerate((1.4, 2.5, 3.6, 4.7)):                                   # the fall, coiled flat
        M.paint((np.abs(r - rr) < 0.5) & (M.Z < 1.0 + 0.2 * (k % 2)), ROPE)
    for k, (bx, by) in enumerate(((4.2, 4.0), (9.6, 3.2))):
        body = ((M.CX - bx) / 2.0) ** 2 + ((M.CY - by) / 2.8) ** 2 <= 1.0
        M.paint(body & (M.Z < 2.6), OAK if k else OAK_LIGHT)
        M.paint(body & (M.Z >= 2.4) & (M.Z < 2.6) & (np.abs(M.CX - bx) < 0.5), "#16171a")        # the swallow
        M.paint((np.abs(M.CX - bx) < 0.4) & (np.abs(M.CY - by) < 1.2) & (M.Z >= 2.6) & (M.Z < 3.0), BRASS)
        M.paint(((M.CX - bx) ** 2 + (M.CY - by - 3.1) ** 2 < 0.7) & (M.Z < 1.6), GUN)           # the hook's eye
    seg(M, (4.2, 6.6, 0.8), (7.0, 10.0, 0.6), 0.45, ROPE)                           # reeved, and led to the coil
    seg(M, (9.6, 5.8, 0.8), (10.5, 8.0, 0.6), 0.45, ROPE)
    return M.done()


def light_carriages() -> BA.Vol:
    """A light gun carriage's side, the cheek stepped down to the rear, on its two trucks: the pattern for the set."""
    M = Model(18, 18, 9)
    # the cheek: a stepped plank standing on edge along x
    for x0, x1, top in ((2, 7, 7.0), (7, 11, 5.6), (11, 16, 4.2)):
        slab(M, x0, x1, 7.5, 9.5, 1.6, top, PINE if x0 == 2 else PINE[1:])
    M.paint((M.CX > 2) & (M.CX < 16) & (M.Y >= 7.5) & (M.Y < 9.5) & (np.abs(M.Z - 5.0) < 0.25) & (M.CX < 7), DARK)  # the trunnion's bed
    for x in (4.5, 13.0):                                                          # the trucks, on an axle across
        seg(M, (x, 4.0, 1.6), (x, 13.0, 1.6), 0.45, GUN)
        for y in (5.0, 12.0):
            disc_y(M, x, y, 1.8, 1.8, 0.6, OAK, hub=GUN[0])
    M.paint((np.hypot(M.CX - 9, M.CY - 8.5) < 0.5) & (M.Z >= 5.6) & (M.Z < 6.0), GUN)  # a ringbolt for the tackle
    return M.done()


# --------------------------------------------------------------------------
# More parts: small things a captain fits herself, each in one cell. A few shapes, put together a different way for
# each part, on a square of 18 units.
# --------------------------------------------------------------------------
FELT = ["#5a5048", "#4e463f"]
TALLOW = ["#ece6cc", "#ddd3b4"]
LEATHER = ["#6b4423", "#5c3a1e", "#764a27"]
SILVER = ["#c8ccd2", "#b4b9c0"]
PAPER = ["#e8dcc0", "#d9cba8"]
BRICK = ["#a24a32", "#8e3f2b", "#b05238"]
FLINT = ["#3a3a40", "#55555c"]
FLANNEL = ["#c8b89a", "#b8a888"]
WOOL = ["#8f8a7c", "#7f7a6d"]
STEEL = ["#9aa0a8", "#8b9199"]
SOOT = ["#2a2622", "#332e29"]


def chest(M, x0, x1, y0, y1, h, pal=OAK, trim=BRASS, lock=True):
    """A chest with its lid shut: a dark line under the lid, brass at the corners and a lock plate facing the viewer."""
    m = slab(M, x0, x1, y0, y1, 0, h, pal)
    M.paint(m & (np.abs(M.Z - (h - 1.0)) < 0.26), DARK)
    corner = m & (((M.X < x0 + 0.8) | (M.X >= x1 - 0.8)) & ((M.Y < y0 + 0.8) | (M.Y >= y1 - 0.8)))
    M.paint(corner, trim)
    if lock:
        M.paint(m & (M.Y >= y1 - 0.5) & (np.abs(M.CX - (x0 + x1) / 2) < 0.8) & (M.Z >= h - 2.2) & (M.Z < h - 0.6), trim[0])
    return m


def tub(M, cx, cy, r, h, fill=None, pal=PLANK, hoop=GUN):
    """An open tub, hooped, with what is in it showing at the top."""
    d = np.hypot(M.CX - cx, M.CY - cy)
    M.paint((d <= r) & (M.Z < h), pal)
    M.paint((d <= r) & (d >= r - 0.6) & ((np.abs(M.Z - 0.8) < 0.3) | (np.abs(M.Z - (h - 1.0)) < 0.3)), hoop)
    M.a[(d < r - 0.6) & (M.Z >= h - 0.6)] = 0
    if fill:
        M.paint((d < r - 0.6) & (M.Z >= h - 1.2) & (M.Z < h - 0.6), fill)


def coil(M, cx, cy, rings=4, pal=ROPE, z0=0.0, step=1.1):
    """A rope coiled down flat."""
    r = np.hypot(M.CX - cx, M.CY - cy)
    for k in range(rings):
        M.paint((np.abs(r - (0.8 + step * k)) < 0.48) & (M.Z >= z0) & (M.Z < z0 + 1.0 + 0.2 * (k % 2)), pal)


def book(M, x0, x1, y0, y1, h, cover):
    """A bound book lying shut: its cover, and the pale edges of its pages."""
    slab(M, x0, x1, y0, y1, 0, h, cover)
    slab(M, x0 + 0.5, x1, y0 + 0.4, y1 - 0.4, 0.5, h - 0.5, PAPER)
    slab(M, x0, x0 + 0.8, y0, y1, 0, h, cover[1:] or cover)              # the spine


def bottle(M, cx, cy, r, h, pal, stopper=OAK_LIGHT):
    d = np.hypot(M.CX - cx, M.CY - cy)
    M.paint((d <= r) & (M.Z < h * 0.7), pal)
    M.paint((d <= r * 0.45) & (M.Z >= h * 0.7) & (M.Z < h), pal)
    M.paint((d <= r * 0.45) & (M.Z >= h) & (M.Z < h + 0.8), stopper)


def sphere(M, cx, cy, cz, r, pal):
    M.paint((M.CX - cx) ** 2 + (M.CY - cy) ** 2 + (M.CZ - cz) ** 2 <= r * r, pal)


def axe(M, x0, y, L=13.0, head=GUN, z=0.7):
    """An axe lying flat along x: an ash helve, an iron head at its far end, its edge toward the viewer."""
    seg(M, (x0, y, z), (x0 + L, y, z), 0.5, PINE)
    slab(M, x0 + L - 2.2, x0 + L, y - 1.0, y + 2.6, 0.2, 1.3, head)
    slab(M, x0 + L - 2.6, x0 + L + 0.4, y + 2.2, y + 3.0, 0.2, 1.3, STEEL)


def screwrod(M, p0, p1, r, pal=GUN, thread=BRASS):
    m = seg(M, p0, p1, r, pal)
    M.paint(m & (((M.IX + M.IY) // 2 + M.IZ) % 3 == 0), thread)


def plate(M, x0, x1, y0, y1, z0, t, pal, rivet=None, every=2.5):
    m = slab(M, x0, x1, y0, y1, z0, z0 + t, pal)
    if rivet:
        dots(M, m, every, rivet)
    return m


def fold(M, x0, x1, y0, y1, layers, pal, t=0.6):
    """Cloth folded flat, a layer on a layer, each a little in from the last, a dark line between."""
    for k in range(layers):
        m = slab(M, x0 + 0.3 * k, x1 - 0.3 * k, y0 + 0.2 * k, y1 - 0.2 * k, k * t, (k + 1) * t, pal)
        M.paint(m & (M.Z < k * t + 0.26), [hexs(c, 0.82) for c in pal])


def hexs(c, k):
    r, g, b = hexc(c)
    return "#%02x%02x%02x" % (int(r * k), int(g * k), int(b * k))


def wheel_flat(M, cx, cy, r, z0, pal=OAK, hub=GUN, spokes=0):
    m = disc_z(M, cx, cy, z0, r, 1.0, pal)
    d = np.hypot(M.CX - cx, M.CY - cy)
    M.paint(m & (d >= r - 0.6), DARK if pal != STEEL else GUN)
    if spokes:
        a = np.arctan2(M.CY - cy, M.CX - cx)
        M.a[m & (d > 1.2) & (d < r - 0.6) & (np.cos(a * spokes) < 0.3)] = 0
    M.paint(m & (d <= 0.9), hub)


# Each part's picture: what is laid out for it.
def _icon(h, draw):
    def make():
        M = Model(18, 18, h)
        draw(M)
        return M.done()
    return make


def clear(M, mask):
    M.a[mask] = 0


PART_ICONS = {
    # guns
    "trucks": _icon(8, lambda M: ([disc_y(M, x, y, 3.2, 3.2, 0.8, OAK, hub=GUN[0]) for x, y in ((5, 5), (13, 5))],
                                  [M.paint((np.hypot(M.CX - x, M.CZ - 3.2) >= 2.6) & (np.hypot(M.CX - x, M.CZ - 3.2) <= 3.2) & (np.abs(M.CY - 5) <= 0.8), GUN) for x in (5, 13)],
                                  seg(M, (2, 12, 0.6), (16, 12, 0.6), 0.6, GUN))),
    "gauge": _icon(5, lambda M: ([M.paint((np.abs(np.hypot(M.CX - x, M.CY - y) - r) < 0.55) & (M.Z < 0.8), GUN) for x, y, r in ((5, 5, 3.2), (12.5, 6, 2.6), (8, 13, 2.1))],
                                 seg(M, (11, 13, 0.6), (16, 15, 0.6), 0.4, GUN[1]), M.ball(14.5, 12, 1.3, 1.3))),
    "polished": _icon(6, lambda M: (seg(M, (2, 9, 1.2), (12.5, 9, 1.2), 0.5, PINE), disc_y(M, 13.5, 9, 2.2, 2.2, 1.0, WOOL),
                                    fold(M, 3, 11, 12.5, 16.5, 2, TALLOW), sphere(M, 5, 4, 1.2, 1.4, BRASS))),
    "chamber": _icon(7, lambda M: (seg(M, (3, 9, 3), (15, 9, 3), lambda t: 3.0 - 0.8 * t, BRONZE),
                                   M.paint((np.hypot(M.CY - 9, M.CZ - 3) < 1.2) & (M.CX > 14.5), "#16171a"),
                                   M.paint((np.abs(M.CX - 6) < 0.5) & (np.hypot(M.CY - 9, M.CZ - 3) <= 3.1), BRASS[1]))),
    "rammers": _icon(4, lambda M: ([(seg(M, (1.5, y, 0.8), (16.5, y, 0.8), 0.5, PINE), disc_y(M, 16.2, y, 0.8, 1.1, 0.5, OAK),
                                     slab(M, 8.6, 9.6, y - 0.6, y + 0.6, 0.2, 1.4, BRASS)) for y in (5, 9, 13)])),
    "screws": _icon(6, lambda M: (screwrod(M, (3, 6, 1.0), (14, 6, 1.0), 0.9), screwrod(M, (3, 12, 1.0), (14, 12, 1.0), 0.9),
                                  [wheel_flat(M, 15, y, 2.0, 0.0, BRASS, GUN[0], spokes=4) for y in (6, 12)])),
    "rollers": _icon(5, lambda M: ([seg(M, (2, y, 1.1), (16, y, 1.1), 1.1, GUN[k % 3]) for k, y in enumerate((4, 7.5, 11, 14.5))],
                                   [M.paint((np.abs(M.CX - x) < 0.4) & (M.Z >= 1.9), BRASS) for x in (2.2, 15.8)])),
    "tillers": _icon(4, lambda M: ([(seg(M, (2, y, 0.8), (14, y, 0.8), 0.55, GUN[k]), sphere(M, 15, y, 0.8, 0.9, GUN[k])) for k, y in enumerate((5, 9.5, 14))])),
    "pivots": _icon(6, lambda M: ([(seg(M, (x, y, 0.0), (x, y, 4.5), 0.7, GUN), disc_z(M, x, y, 1.0, 1.4, 0.6, BRASS)) for x, y in ((5, 5), (12, 6), (8.5, 13))],
                                  tub(M, 14, 13.5, 2.4, 2.4, TALLOW))),
    "yokes": _icon(5, lambda M: ([(seg(M, (x - 3, y, 0.6), (x + 3, y, 0.6), 0.5, GUN), seg(M, (x - 3, y, 0.6), (x - 3, y + 4, 0.6), 0.5, GUN),
                                   seg(M, (x + 3, y, 0.6), (x + 3, y + 4, 0.6), 0.5, GUN), seg(M, (x, y, 0.6), (x, y - 3, 0.6), 0.55, GUN[1])) for x, y in ((5, 6), (13, 9))])),
    "breeching": _icon(5, lambda M: (coil(M, 9, 9, 6, ["#8a6a40", "#7e5f38"], step=1.15), [M.paint((np.hypot(M.CX - x, M.CY - y) < 1.2) & (M.Z < 1.6), GUN) for x, y in ((2.5, 3), (15.5, 15))])),
    "wads": _icon(6, lambda M: ([disc_z(M, 6, 6, k * 0.8, 3.0, 0.7, FELT[k % 2]) for k in range(5)], [disc_z(M, 13, 12, k * 0.8, 2.6, 0.7, FELT[k % 2]) for k in range(3)],
                                 seg(M, (11, 4, 0.5), (16, 6, 0.5), 0.35, GUN))),
    # hull
    "treenails": _icon(4, lambda M: [seg(M, (2 + (k % 3) * 0.6, 2.5 + k * 2.2, 0.6 + (k % 2) * 0.9), (15 - (k % 2), 2.5 + k * 2.2, 0.6 + (k % 2) * 0.9), 0.55, KNEE) for k in range(7)]),
    "knees": _icon(5, lambda M: (knee(M, 1.5, 1.5, False, 0), knee(M, 16.5, 5.5, True, 1), M.paint(M.a[..., 3] > 0, GUN),
                                 M.paint((M.a[..., 3] > 0) & (M.IZ == M.IZ.max()) , BRASS))),
    "seasoned": _icon(6, lambda M: ([M.board(1.5, y, z, 15.0, 2.6, 1.5, seed=k, pal=["#b89468", "#a8865c"]) for k, (y, z) in enumerate(((5.0, 0), (8.0, 0), (11.0, 0), (6.5, 1.5), (9.5, 1.5)))],
                                    [M.lashing(x, 3.6, 12.4, 0, 3, w=0.6) for x in (3.5, 14.0)])),
    "riders": _icon(6, lambda M: (M.board(1.5, 6, 0, 15, 3.0, 2.0, seed=1, pal=OAK), M.board(1.5, 12, 0, 15, 3.0, 2.0, seed=2, pal=OAK),
                                  [M.paint((np.hypot(M.CX - x, M.CY - y) < 0.6) & (M.Z >= 1.6) & (M.Z < 2.2), GUN[0]) for x in (4, 9, 14) for y in (6, 12)])),
    "shores": _icon(6, lambda M: (seg(M, (2, 4, 1.0), (16, 8, 1.0), 1.0, OAK_LIGHT), seg(M, (2, 12, 1.0), (16, 15, 1.0), 1.0, OAK_LIGHT),
                                  [slab(M, x, x + 2.4, y - 1.2, y + 1.2, 0, 2.4, KNEE) for x, y in ((14.5, 5.5), (5, 9.5))])),
    "caulking": _icon(7, lambda M: (tub(M, 6, 7, 4.2, 5.0, SOOT), coil(M, 13.5, 12.5, 3, ["#a8925e", "#98834f"]), seg(M, (10, 3, 0.6), (16, 6, 0.6), 0.45, GUN))),
    "whitestuff": _icon(7, lambda M: (tub(M, 7, 8, 4.6, 5.0, TALLOW), seg(M, (12, 13, 0.8), (16.5, 15.5, 0.8), 0.5, PINE), disc_z(M, 12.2, 13.0, 0.3, 1.4, 0.8, TALLOW))),
    "backing": _icon(5, lambda M: (M.board(1.5, 5, 0, 15, 4.0, 1.5, seed=0, pal=OAK), M.board(1.5, 9.5, 0, 15, 4.0, 1.5, seed=1, pal=OAK_LIGHT),
                                   plate(M, 3, 15, 4, 11.5, 1.5, 0.6, GUN, GUN[2], 3.0), [seg(M, (x, 14.5, 0.6), (x + 3, 14.5, 0.6), 0.45, GUN[1]) for x in (3, 9)])),
    "sloped": _icon(6, lambda M: [M.paint((M.CX > 2) & (M.CX < 16) & (np.abs(M.CY - 3 - k * 3.2) < 1.4) & (M.CZ < 0.5 + (M.CY - 1.5 - k * 3.2) * 0.9), OAK if k % 2 else OAK_LIGHT) for k in range(4)]),
    "rolled": _icon(4, lambda M: [plate(M, 2 + k * 0.4, 16 - k * 0.4, 3 + k * 0.6, 15 - k * 0.6, k * 0.5, 0.5, STEEL, GUN[0], 3.0) for k in range(4)]),
    "felt": _icon(5, lambda M: (fold(M, 2, 16, 4, 14, 4, ["#3e3226", "#463a2c"]), M.lashing(9, 3.5, 14.5, 0, 2.4, w=0.6))),
    "thinsheet": _icon(4, lambda M: [plate(M, 2 + k * 0.3, 15.5 - k * 0.3, 3 + k * 0.8, 15 - k * 0.2, k * 0.5, 0.5, COPPER, COPPER[2], 2.5) for k in range(5)]),
    "burnished": _icon(4, lambda M: (plate(M, 2, 13, 3, 12, 0, 0.6, ["#e08a52", "#d67f48"], "#f2b07a", 2.5), fold(M, 11, 16.5, 11, 16, 2, WOOL))),
    "beak": _icon(6, lambda M: (M.paint((M.CX > 2) & (M.CX < 16) & (np.abs(M.CY - 9) < 4.5 * (1 - (M.CX - 2) / 14) + 0.4) & (M.Z < 2.6), BRONZE),
                                 M.paint((np.abs(M.CX - 5) < 0.5) & (np.abs(M.CY - 9) < 3.6) & (M.Z >= 2.0) & (M.Z < 2.6), BRASS[1]))),
    "spur": _icon(5, lambda M: (seg(M, (2, 9, 1.2), (15, 9, 1.2), lambda t: 1.4 * (1 - t) + 0.3, GUN),
                                [seg(M, (x, 9, 1.2), (x - 2.4, 9 + s * 2.4, 1.2), 0.45, GUN[1]) for x in (8, 12) for s in (-1, 1)])),
    "bowknees": _icon(5, lambda M: (knee(M, 1.5, 2.0, False, 0), knee(M, 16.5, 4.0, True, 1))),
    "cutwater": _icon(6, lambda M: (M.paint((M.CX > 2) & (M.CX < 16) & (np.abs(M.CY - 9) < 1.2) & (M.CZ < 0.6 + 4.0 * np.sin(np.clip((M.CX - 2) / 14, 0, 1) * 1.6)), OAK_LIGHT),
                                    M.paint((M.CX > 2) & (M.CX < 16) & (np.abs(M.CY - 9) < 1.3) & (M.CZ < 1.0), PINE))),
    "copperlined": _icon(7, lambda M: (chest(M, 2, 11, 4, 12, 4.5, PLANK, COPPER),
                                       plate(M, 3, 10, 5, 11, 4.5, 0.4, COPPER), plate(M, 12, 16.5, 10, 16, 0, 0.5, COPPER, COPPER[2], 2.0))),
    "screens": _icon(5, lambda M: (fold(M, 2, 16, 3, 15, 3, WOOL), [M.paint((M.a[..., 3] > 0) & ((M.IX + 2 * M.IY) % 7 == 0) & (M.Z >= 1.2), "#6f6a60")])),
    "blankets": _icon(6, lambda M: (fold(M, 2, 12, 3, 13, 4, ["#7a6e5c", "#6e6352"]), tub(M, 14, 13.5, 2.8, 3.2, ["#4a6a78", "#3e5e6c"]))),
    "scuttles": _icon(4, lambda M: (slab(M, 2, 16, 2, 16, 0, 1.2, OAK),
                                     slab(M, 5, 13, 5, 13, 0.6, 1.2, SOOT), [slab(M, x, x + 0.8, 4.2, 13.8, 1.2, 1.8, GUN) for x in (4.5, 12.6)],
                                     M.paint((np.hypot(M.CX - 9, M.CY - 9) < 1.4) & (M.Z >= 1.2) & (M.Z < 1.8), BRASS))),
    # rig
    "boltropes": _icon(5, lambda M: (fold(M, 3, 16, 3, 13, 3, CANVAS), coil(M, 5, 13, 3, ROPE, z0=1.8))),
    "flax": _icon(5, lambda M: (fold(M, 2, 16, 3, 15, 4, WHITE_CANVAS), M.lashing(5, 2.5, 15.5, 0, 2.8, w=0.6), M.lashing(13, 2.5, 15.5, 0, 2.8, w=0.6))),
    "reefs": _icon(4, lambda M: (fold(M, 2, 16, 4, 14, 2, CANVAS), [seg(M, (x, 6, 1.4), (x + 0.6, 2.0, 0.6), 0.4, ROPE) for x in (4, 7, 10, 13)],
                                 [seg(M, (x, 12, 1.4), (x - 0.6, 16.0, 0.6), 0.4, ROPE) for x in (4, 7, 10, 13)])),
    "leeches": _icon(5, lambda M: (fold(M, 2, 16, 3, 15, 3, HEAVY_CANVAS), M.paint((M.a[..., 3] > 0) & ((M.CY < 4.2) | (M.CY > 13.8)) & (M.Z >= 0.6), ["#6e5c3e", "#64533a"]))),
    "sheaves": _icon(5, lambda M: ([block(M, x, y, 0, k) for k, (x, y) in enumerate(((5, 5), (12.5, 5), (8.5, 12.5)))],
                                   [disc_z(M, x, y, 0, 1.8, 0.7, BRASS) for x, y in ((14, 13), (15, 9))])),
    "hemp": _icon(5, lambda M: (coil(M, 9, 9, 7, TAR, step=1.1),)),
    "preventers": _icon(5, lambda M: (coil(M, 6.5, 7, 5, ROPE), deadeye(M, 14, 12, 0, 0), deadeye(M, 13.5, 4.5, 0, 1))),
    "rigscrews": _icon(6, lambda M: ([(screwrod(M, (3, y, 1.2), (15, y, 1.2), 0.8, GUN), slab(M, 7.5, 10.5, y - 1.2, y + 1.2, 0.2, 2.2, GUN[1]),
                                       M.paint((np.abs(np.hypot(M.CX - 2.2, M.CY - y) - 1.1) < 0.4) & (M.Z < 2.0), GUN)) for y in (5, 12.5)])),
    "fishplates": _icon(4, lambda M: [plate(M, 2, 16, y - 1.5, y + 1.5, 0, 0.7, GUN, BRASS[0], 2.4) for y in (4.5, 9, 13.5)]),
    "pinespars": _icon(6, lambda M: ([yard(M, 1, 17, y, 1.4 + (k % 2) * 1.6, 1.3, ["#e0c48e", "#d4b682"]) for k, y in enumerate((5.5, 9, 12.5, 7.2, 10.8))],
                                     [M.lashing(x, 3.5, 14.5, 0, 4, w=0.6) for x in (4, 14)])),
    "topmast": _icon(6, lambda M: (yard(M, 0.5, 17.5, 9, 2.0, 2.0, PINE), slab(M, 15, 17.5, 7.6, 10.4, 0.5, 3.6, PINE[1:]),
                                   M.paint((np.abs(M.CX - 16.2) < 0.4) & (np.abs(M.CY - 9) < 1.6) & (M.Z >= 1.5) & (M.Z < 2.5), "#1c140e"))),
    "woolding": _icon(5, lambda M: (M.board(1.5, 6, 0, 15, 3.0, 1.6, seed=0, pal=OAK_LIGHT), M.board(1.5, 10, 0, 15, 3.0, 1.6, seed=1, pal=OAK_LIGHT),
                                    coil(M, 13.5, 14.5, 2, ROPE, z0=0), [M.lashing(x, 4, 12, 0, 2, w=0.55) for x in (5, 9, 13)])),
    # deck guns
    "travbeds": _icon(5, lambda M: (wheel_flat(M, 9, 9, 7.0, 0, OAK, GUN[0]), M.paint((np.abs(np.hypot(M.CX - 9, M.CY - 9) - 5.2) < 0.5) & (M.Z >= 0.6) & (M.Z < 1.2), BRASS),
                                    slab(M, 5, 13, 7.5, 10.5, 1.0, 2.2, OAK_LIGHT))),
    "chasetackle": _icon(5, lambda M: (coil(M, 6, 12, 4), block(M, 12.5, 5, 0, 0), block(M, 15, 9, 0, 1), seg(M, (12.5, 6, 0.8), (9, 10, 0.6), 0.45, ROPE))),
    "chaseports": _icon(5, lambda M: (slab(M, 2, 16, 3, 15, 0, 1.4, CARRIAGE_RED),
                                      slab(M, 6, 12, 6, 12, 0, 1.4, "#16171a"), [seg(M, (x, 4, 1.6), (x, 14, 1.6), 0.35, GUN) for x in (5.5, 12.5)])),
    "chaselockers": _icon(6, lambda M: (chest(M, 2, 10, 4, 12, 4, OAK, GUN), [M.ball(x, y, 0.9, 0.9) for x, y in ((12, 5), (14, 5), (13, 7), (12.5, 13), (14.5, 12), (15, 14.5))])),
    "wide": _icon(5, lambda M: (seg(M, (2, 9, 1.8), (15, 9, 1.8), lambda t: 1.2 + 1.2 * t ** 3, GUN), M.paint((np.hypot(M.CY - 9, M.CZ - 1.8) < 1.6) & (M.CX > 14.6), "#16171a"),
                                M.paint((np.abs(M.CX - 14.6) < 0.5) & (np.hypot(M.CY - 9, M.CZ - 1.8) <= 2.5), BRASS))),
    "longswivels": _icon(4, lambda M: [seg(M, (1, y, 1.1), (17, y, 1.1), lambda t: 1.0 - 0.3 * t, GUN[k]) for k, y in enumerate((6, 12))]),
    "stocks": _icon(5, lambda M: ([(M.board(2, y, 0, 13, 2.6, 1.5, seed=k, pal=OAK_LIGHT), M.paint((np.hypot(M.CX - 13, M.CY - y) < 0.8) & (M.Z >= 1.0) & (M.Z < 2.0), GUN)) for k, y in enumerate((5, 12))])),
    "cartridges": _icon(6, lambda M: [seg(M, (x, y, 1.3), (x + 5.5, y, 1.3), 1.3, FLANNEL) for x, y in ((2, 4), (9, 4), (2, 9), (9, 9), (5.5, 14))]),
    "matchtubs": _icon(7, lambda M: (tub(M, 8, 9, 5.2, 5.4, ["#4a6a78", "#3e5e6c"]), [M.paint((np.abs(np.hypot(M.CX - 8, M.CY - 9) - 4.4) < 0.4) & (M.Z >= 5.0) & (M.Z < 5.6) & (np.cos(np.arctan2(M.CY - 9, M.CX - 8) * 3) > 0.7), ROPE)])),
    "pans": _icon(4, lambda M: [(slab(M, x, x + 4, y, y + 2.4, 0, 0.8, BRASS), slab(M, x + 0.5, x + 3.5, y + 0.5, y + 1.9, 0.5, 0.8, BRASS[1])) for x, y in ((2, 3), (9, 3), (2, 9), (9, 9), (5.5, 14))]),
    "flints": _icon(4, lambda M: (slab(M, 2, 16, 10, 16, 0, 0.6, LEATHER), [slab(M, x, x + 2.6, y, y + 1.8, 0, 1.2 if y < 10 else 1.8, FLINT) for x, y in ((2, 3), (6, 4), (10, 3), (13.5, 5), (4, 11.5), (9, 12.5))])),
    "quills": _icon(3, lambda M: [seg(M, (2.5 + (k % 2), 2.5 + k * 1.8, 0.5), (15.5, 2.0 + k * 1.8, 0.5), 0.4, ["#efe6cf", "#e2d6b8"]) for k in range(8)]),
    "grate": _icon(4, lambda M: (plate(M, 2, 16, 3, 15, 0, 0.8, GUN), [clear(M, (np.abs(M.CY - y) < 0.6) & (M.CX > 3) & (M.CX < 15)) for y in (5, 7.5, 10, 12.5)])),
    "firebrick": _icon(6, lambda M: [slab(M, x, x + 4.4, y, y + 2.2, z, z + 1.4, BRICK) for z, (dx) in ((0, 0), (1.5, 1.2), (3.0, 0)) for x, y in ((2 + dx, 3), (7 + dx, 3), (2 + dx, 6), (7 + dx, 6), (12, 11 + z))]),
    "bellows": _icon(6, lambda M: (M.paint((np.abs(M.CY - 9) < 4.5 * np.clip(1 - (M.CX - 2) / 12, 0.25, 1)) & (M.CX > 2) & (M.CX < 14) & (M.Z < 1.0), OAK_LIGHT),
                                   M.paint((np.abs(M.CY - 9) < 4.2 * np.clip(1 - (M.CX - 2) / 12, 0.25, 1)) & (M.CX > 2.5) & (M.CX < 12) & (M.Z >= 1.0) & (M.Z < 2.6), LEATHER),
                                   M.paint((np.abs(M.CY - 9) < 4.5 * np.clip(1 - (M.CX - 2) / 12, 0.25, 1)) & (M.CX > 2) & (M.CX < 14) & (M.Z >= 2.6) & (M.Z < 3.4), OAK_LIGHT),
                                   seg(M, (13, 9, 1.6), (17, 9, 1.6), 0.5, BRASS))),
    "doublewhip": _icon(5, lambda M: (block(M, 5, 5, 0, 0), block(M, 5, 9, 0, 1), coil(M, 12, 11, 4), seg(M, (6.2, 5, 0.8), (9, 9, 0.6), 0.4, ROPE))),
    "hoses": _icon(4, lambda M: (coil(M, 9, 9, 6, LEATHER, step=1.2),)),
    "axes": _icon(4, lambda M: (axe(M, 2, 3.5), axe(M, 2.5, 10.5))),
    "grenadoes": _icon(5, lambda M: [(sphere(M, x, y, 1.6, 1.6, GUN), seg(M, (x, y, 3.0), (x + 0.6, y - 0.6, 3.9), 0.35, OAK_LIGHT)) for x, y in ((5, 5), (10, 5.5), (14, 9), (7, 11), (11.5, 14))]),
    "nettings": _icon(3, lambda M: (M.paint((M.CX > 1.5) & (M.CX < 16.5) & (M.CY > 1.5) & (M.CY < 16.5) & (M.Z < 0.6) & ((np.abs(((M.CX + M.CY) % 3) - 1.5) < 0.35) | (np.abs(((M.CX - M.CY) % 3) - 1.5) < 0.35)), ROPE),)),
    "chainlines": _icon(3, lambda M: (chain_path(M, [(2, 3), (16, 3), (16, 8), (2, 8), (2, 13), (16, 13)], 0.0),)),
    "throwlines": _icon(4, lambda M: (coil(M, 9, 9, 7, ["#c8b07a", "#b8a06a"], step=1.05),)),
    "flukes": _icon(5, lambda M: (grapnel(M, 3, 9, 0, 9.0, 0.0, 0), [M.paint((M.a[..., 3] > 0) & (M.CX > 13) & ((M.IX + M.IY) % 3 == 0), STEEL)])),
    "bed": _icon(5, lambda M: (plate(M, 2, 16, 3, 15, 0, 1.2, GUN, GUN[2], 3.0), disc_z(M, 9, 9, 1.2, 4.0, 0.8, GUN[1]), M.paint((np.hypot(M.CX - 9, M.CY - 9) < 1.2) & (M.Z >= 1.2) & (M.Z < 2.6), GUN[0]))),
    "plummet": _icon(4, lambda M: (M.paint((np.abs(np.hypot(M.CX - 3, M.CY - 3) - 11) < 0.7) & (M.CX > 2) & (M.CY > 2) & (M.Z < 0.8), BRASS),
                                    seg(M, (3, 3, 0.5), (14, 3, 0.5), 0.5, BRASS[1]), seg(M, (3, 3, 0.5), (3, 14, 0.5), 0.5, BRASS[1]),
                                    seg(M, (3, 3, 0.6), (10, 11, 0.6), 0.2, "#e8dcc0"), sphere(M, 10.5, 11.5, 1.0, 1.0, LEAD))),
    "carcass": _icon(4, lambda M: [seg(M, (2.5, y, 0.6), (15.5, y + (k % 2) * 0.6, 0.6), 0.5, ["#8a3a24", "#7a3220"]) for k, y in enumerate((3, 5.5, 8, 10.5, 13, 15.5))]),
    "heavycharge": _icon(7, lambda M: (keg(M, 6, 9, 3.2, 3.2, 10, 0), keg(M, 13, 9.5, 2.4, 2.4, 8, 1))),
    "crane": _icon(8, lambda M: (seg(M, (4, 9, 0), (4, 9, 7), 0.8, OAK), seg(M, (4, 9, 7), (14, 9, 5.0), 0.6, OAK_LIGHT), seg(M, (14, 9, 5), (14, 9, 2.5), 0.25, ROPE),
                                 sphere(M, 14, 9, 1.6, 1.6, GUN), slab(M, 2, 6.5, 6.5, 11.5, 0, 0.8, OAK))),
    # specialists
    "rum": _icon(8, lambda M: (keg(M, 7, 9, 3.0, 3.0, 10, 1), bottle(M, 14, 13, 1.4, 4.5, ["#3a5a3a", "#335233"]), bottle(M, 14.5, 5, 1.4, 4.5, ["#3a5a3a", "#335233"]))),
    "articles": _icon(3, lambda M: (slab(M, 2.5, 15.5, 2, 16, 0, 0.4, PAPER), [slab(M, 4, 14 - (k % 3), 3.5 + k * 1.6, 4.0 + k * 1.6, 0.4, 0.6, "#3a2e22") for k in range(7)],
                                    disc_z(M, 12.5, 14, 0.4, 1.2, 0.5, PAINT_RED))),
    "quadrant": _icon(4, lambda M: (M.paint((np.hypot(M.CX - 3, M.CY - 15) < 11) & (M.CX > 3) & (M.CY < 15) & (np.hypot(M.CX - 3, M.CY - 15) > 9.6) & (M.Z < 0.7), BRASS),
                                    seg(M, (3, 15, 0.4), (14, 15, 0.4), 0.5, BRASS[1]), seg(M, (3, 15, 0.4), (3, 4, 0.4), 0.5, BRASS[1]), seg(M, (3, 15, 0.7), (16, 15, 0.7), 0.6, OAK))),
    "measures": _icon(6, lambda M: [(tub(M, x, y, r, h, SOOT, COPPER, COPPER[2]), seg(M, (x + r, y, h - 0.6), (x + r + 2, y, h - 0.6), 0.35, COPPER[2])) for x, y, r, h in ((5, 5, 3.0, 4.4), (12, 6, 2.4, 3.6), (7, 13, 2.0, 3.0))]),
    "drillbook": _icon(3, lambda M: (book(M, 3, 15, 3, 15, 2.0, ["#5a2a20", "#4a2218"]), slab(M, 6, 12, 7, 11, 2.0, 2.2, GILT))),
    "linstocks": _icon(4, lambda M: [(seg(M, (2, y, 0.6), (14, y, 0.6), 0.45, OAK_LIGHT), seg(M, (14, y, 0.6), (16.5, y + 1.2, 0.6), 0.35, GUN), seg(M, (14, y, 0.6), (16.5, y - 1.2, 0.6), 0.35, GUN),
                                      sphere(M, 16.6, y + 1.3, 0.6, 0.5, "#e05a20")) for y in (5, 9.5, 14)]),
    "toolchest": _icon(7, lambda M: (chest(M, 2, 13, 3, 11, 4.5, OAK_LIGHT, GUN), seg(M, (3, 14, 0.6), (15, 14, 0.6), 0.45, PINE), slab(M, 14, 16.5, 12.5, 15.5, 0.1, 1.2, STEEL),
                                     seg(M, (14.5, 3, 0.6), (14.5, 10, 0.6), 0.4, STEEL))),
    "plugs": _icon(5, lambda M: [seg(M, (x, y, 0.0), (x, y, 2.4), lambda t: 1.6 - 0.8 * t, KNEE) for x, y in ((4, 4), (9, 4), (14, 4.5), (6, 9), (11, 9.5), (4, 14), (9, 14), (14, 13.5))]),
    "sparetimber": _icon(6, lambda M: ([M.board(1, y, z, 16, 2.8, 1.2, seed=k, pal=PLANK) for k, (y, z) in enumerate(((4, 0), (7, 0), (10, 0), (13, 0), (5.5, 1.2), (8.5, 1.2), (11.5, 1.2)))],)),
    "palm": _icon(4, lambda M: (M.paint((((M.CX - 6) / 4.0) ** 2 + ((M.CY - 8) / 3.0) ** 2 <= 1) & (M.Z < 1.2), LEATHER), disc_z(M, 6, 6.2, 1.0, 1.0, 0.5, BRASS),
                                 [seg(M, (11, y, 0.4), (16.5, y + 0.4, 0.4), 0.2, SILVER) for y in (4, 6, 8, 10, 12)], coil(M, 6, 14, 2, PAPER, step=0.8))),
    "sparecanvas": _icon(7, lambda M: ([seg(M, (2, y, 2.0), (16, y, 2.0), 2.0, CANVAS) for y in (5, 9.5)], seg(M, (2, 14, 2.0), (16, 14, 2.0), 2.0, HEAVY_CANVAS),
                                       [M.lashing(x, 2.5, 16.5, 0, 4, w=0.5) for x in (4, 14)])),
    "twine": _icon(5, lambda M: ([disc_z(M, x, y, 0, 2.6, 2.2, ["#d8c89a", "#ccbc8e"]) for x, y in ((5, 5), (12, 6), (8, 13))], [disc_z(M, x, y, 2.2, 0.9, 0.4, "#16171a") for x, y in ((5, 5), (12, 6), (8, 13))],
                                 tub(M, 14.5, 13.5, 2.2, 2.0, TALLOW))),
    "medicine": _icon(7, lambda M: (chest(M, 2, 12, 3, 11, 4.5, ["#3e2a1a", "#46301e"], BRASS), [bottle(M, x, 14, 1.1, 3.8, GLASS) for x in (4, 7, 10)], bottle(M, 14.5, 7, 1.3, 4.0, ["#7a5a2a", "#6e5026"]))),
    "amputation": _icon(3, lambda M: (slab(M, 2, 16, 3, 15, 0, 0.6, ["#5c1f18", "#4e1a14"]), slab(M, 4, 14, 5, 6.4, 0.6, 1.0, STEEL), slab(M, 4, 6.5, 4.6, 6.8, 0.6, 1.4, OAK),
                                      seg(M, (4, 9.5, 0.9), (14, 9.5, 0.9), 0.3, STEEL), seg(M, (4, 12.5, 0.9), (12, 12.5, 0.9), 0.35, SILVER))),
    "loblolly": _icon(6, lambda M: (tub(M, 6, 7, 4.0, 4.4, ["#8a2a20", "#7a2418"]), fold(M, 10, 16.5, 10, 16, 3, ["#e8e2d2", "#ddd6c4"]))),
    "rifles": _icon(4, lambda M: [(seg(M, (2, y, 0.8), (16.5, y, 0.8), 0.4, GUN), M.paint((M.CX > 1.5) & (M.CX < 7) & (np.abs(M.CY - y) < 1.0 + 0.4 * (7 - M.CX) / 5) & (M.Z < 1.6), OAK)) for y in (5, 12)]),
    "pouches": _icon(5, lambda M: [(slab(M, x, x + 5, y, y + 4, 0, 2.0, LEATHER), slab(M, x, x + 5, y + 2.6, y + 4, 2.0, 2.3, LEATHER[1:]), disc_z(M, x + 2.5, y + 3.4, 1.8, 0.6, 0.6, BRASS))
                                    for x, y in ((2, 3), (10, 4), (6, 11))]),
    "tops": _icon(6, lambda M: (M.paint((np.abs(M.CX - 9) <= 7) & (np.abs(M.CY - 9) <= 5) & (((M.CX - 9) / 7.5) ** 2 + ((M.CY - 4) / 10) ** 2 <= 1) & (M.Z < 1.0), OAK_LIGHT),
                                 clear(M, np.hypot(M.CX - 9, M.CY - 9) < 1.6), [seg(M, (x, 13.6, 1.0), (x, 13.6, 4.0), 0.3, GUN) for x in (3, 9, 15)],
                                 seg(M, (3, 13.6, 4.0), (15, 13.6, 4.0), 0.3, ROPE))),
    "hammocks": _icon(5, lambda M: ([seg(M, (2, y, 1.2), (16, y, 1.2), 1.2, ["#d8ccae", "#cfc2a2"]) for y in (4, 7.5, 11)], [M.lashing(x, 2.5, 12.5, 0, 2.4, w=0.5) for x in (5, 9, 13)],
                                    coil(M, 14, 15, 2, ROPE))),
    "armschest": _icon(6, lambda M: (chest(M, 2, 11, 4, 12, 4, OAK, GUN), [seg(M, (12, y, 0.6), (17, y + 0.8, 0.6), 0.3, STEEL) for y in (4, 7)], seg(M, (12, 12, 0.6), (16, 14, 0.6), 0.45, OAK), slab(M, 15, 17, 13, 15.5, 0.2, 1.4, GUN))),
    "call": _icon(4, lambda M: (seg(M, (3, 9, 1.2), (12, 9, 1.2), 0.6, SILVER), sphere(M, 13, 9, 1.4, 1.5, SILVER), seg(M, (6, 9, 0.6), (6, 13, 0.6), 0.35, SILVER), coil(M, 7, 14, 2, ["#2e3a5a", "#26324e"], step=0.9))),
    "watchbill": _icon(4, lambda M: (slab(M, 2, 16, 2, 16, 0, 1.0, OAK_LIGHT), slab(M, 3, 15, 3, 15, 1.0, 1.2, PAPER), [slab(M, 4, 14, 4.5 + k * 2, 5.0 + k * 2, 1.2, 1.4, "#3a2e22") for k in range(5)],
                                     [M.paint((np.hypot(M.CX - x, M.CY - 15.0) < 0.4) & (M.Z >= 1.0) & (M.Z < 1.6), BRASS) for x in (4, 14)])),
    # the hold
    "dunnage": _icon(5, lambda M: ([M.board(1.5, y, 0, 15, 2.0, 1.0, seed=k, pal=RAW) for k, y in enumerate((3, 6, 9, 12, 15))], [slab(M, x, x + 2, 2, 16, 1.0, 2.2, PLANK) for x in (4, 12)])),
    "stowplan": _icon(3, lambda M: (slab(M, 1.5, 16.5, 2, 16, 0, 0.4, PAPER), [slab(M, x, x + 3.2, y, y + 2.4, 0.4, 0.6, "#7a5a3a") for x, y in ((3, 4), (7, 4), (11, 4), (4, 8), (9, 8), (6, 12))],
                                    M.paint((M.Z >= 0.4) & (M.Z < 0.6) & ((np.abs(M.CY - 2.6) < 0.25) | (np.abs(M.CY - 15.4) < 0.25)) & (M.CX > 2) & (M.CX < 16), "#3a2e22"))),
    "ballast": _icon(5, lambda M: [slab(M, x, x + 4.4, y, y + 2.2, z, z + 1.6, ["#5e5e64", "#55555b"]) for z, dx in ((0, 0), (1.6, 1.4)) for x, y in ((2 + dx, 3), (7 + dx, 3), (2 + dx, 6.5), (7 + dx, 6.5))] + [M.ball(13, 12, 1.6, 1.8), M.ball(9, 14, 1.4, 1.6)]),
    "cargonets": _icon(4, lambda M: (M.paint((np.hypot(M.CX - 9, M.CY - 9) < 7.5) & (M.Z < 0.8) & ((np.abs(((M.CX + M.CY) % 2.6) - 1.3) < 0.3) | (np.abs(((M.CX - M.CY) % 2.6) - 1.3) < 0.3)), ["#a8925e", "#98834f"]),
                                     M.paint((np.abs(np.hypot(M.CX - 9, M.CY - 9) - 7.5) < 0.5) & (M.Z < 1.2), ROPE))),
}



# --------------------------------------------------------------------------
# The crew's fittings (one cell across, two along: x 0..18, y 0..36) and the hold's (two across, one along), each
# laid out as what the men it stands for bring aboard
# --------------------------------------------------------------------------
HAMMOCK = ["#d8ccae", "#cfc2a2"]
IVORY = ["#e6d8b4", "#d8c8a0", "#eee2c2"]           # a powder horn, scraped thin
TWINE = ["#b89c6a", "#a88c5a"]
LINEN = ["#ece6d6", "#ddd6c4"]
REDCOAT = ["#a3262a", "#8e2024", "#b02e30"]
LANYARD = ["#2e3a5a", "#26324e"]
SAILCLOTH = ["#e0d2b0", "#d4c6a2", "#e8dcbe"]
CASE = ["#3e2a1a", "#46301e"]


def extra_quarters() -> BA.Vol:
    # a hammock rolled and lashed for the day, and a seaman's chest with his blanket folded on its lid
    M = Model(18, 36, 11)
    seg(M, (1.5, 9, 2.8), (16.5, 9, 2.8), 2.8, HAMMOCK)
    for x in (4.5, 9, 13.5):
        M.paint((np.abs(M.CX - x) < 0.55) & (np.hypot(M.CY - 9, M.CZ - 2.8) <= 3.3) & (np.hypot(M.CY - 9, M.CZ - 2.8) > 2.6), ROPE)
    M.paint((np.hypot(M.CY - 9, M.CZ - 2.8) <= 2.8) & ((np.abs(M.CX - 1.7) < 0.4) | (np.abs(M.CX - 16.3) < 0.4)), ["#bfb294", "#b3a688"])
    chest(M, 2, 16, 18, 34, 7, OAK, BRASS)
    for k in range(3):
        m = slab(M, 4 + 0.4 * k, 14 - 0.4 * k, 20.5 + 0.3 * k, 31 - 0.3 * k, 7 + 0.6 * k, 7.6 + 0.6 * k, WOOL)
        M.paint(m & (M.Z < 7 + 0.6 * k + 0.26), [hexs(c, 0.82) for c in WOOL])
    return M.done()


def master_gunner() -> BA.Vol:
    # his linstock, a powder horn on its cord, a copper powder measure and his brass quadrant
    M = Model(18, 36, 10)
    seg(M, (15, 6, 0.8), (15, 34, 0.8), 0.55, OAK_LIGHT)
    for dx in (-1.4, 1.4):
        seg(M, (15, 6, 0.8), (15 + dx, 2.2, 0.8), 0.4, GUN)
        M.paint((np.hypot(M.CX - 15 - dx, M.CY - 2.4) < 0.9) & (M.Z < 1.8), ROPE)       # slow match wound on the fork
    seg(M, (3, 3, 1.6), (6, 9, 1.8), lambda t: 0.5 + 0.9 * t, IVORY)
    seg(M, (6, 9, 1.8), (9.5, 15, 2.0), lambda t: 1.4 + 0.8 * t, IVORY)
    disc_y(M, 9.6, 15.2, 2.0, 2.3, 0.5, BRASS)
    seg(M, (3, 3, 1.0), (10, 16, 0.4), 0.28, TAR)                                         # its cord
    d = np.hypot(M.CX - 8.5, M.CY - 21)
    M.paint((d <= 2.2) & (M.Z < 4.5), COPPER)
    M.a[(d < 1.6) & (M.Z >= 3.9)] = 0
    M.paint((d < 1.6) & (M.Z >= 3.4) & (M.Z < 3.9), SOOT)
    r = np.hypot(M.CX - 2, M.CY - 34)
    M.paint((M.CX >= 2) & (M.CY <= 34) & (r > 6.8) & (r < 8.6) & (M.Z < 0.8), BRASS)
    slab(M, 2, 11, 33, 34, 0, 0.8, BRASS)
    slab(M, 2, 3, 25, 34, 0, 0.8, BRASS)
    seg(M, (2.5, 33.5, 0.6), (8, 28.5, 0.6), 0.2, GUN)                                    # the plummet's line
    sphere(M, 8.2, 28.3, 0.8, 0.8, GUN)
    return M.done()


def carpenters_crew() -> BA.Vol:
    # a maul and an axe laid by, and the carpenter's chest with a saw on its lid
    M = Model(18, 36, 10)
    slab(M, 1.5, 6, 1, 6, 0, 4.2, OAK)
    M.paint((M.X >= 1.5) & (M.X < 6) & (M.Y >= 1) & (M.Y < 6) & ((np.abs(M.X - 1.8) < 0.3) | (np.abs(M.X - 5.7) < 0.3)), GUN)
    seg(M, (6, 3.5, 2.0), (16.5, 3.5, 1.0), 0.55, PINE)
    axe(M, 2, 9.2, L=13.0)
    chest(M, 2, 16, 18, 34, 6, OAK_LIGHT, GUN)
    m = slab(M, 3.5, 12.5, 22, 25, 6, 6.4, STEEL)
    M.paint(m & (M.Y >= 24.5), GUN)                                                       # its teeth
    slab(M, 12.5, 15.5, 21.4, 25.6, 6, 6.9, OAK)
    M.a[(M.X >= 13.4) & (M.X < 14.6) & (M.Y >= 22.6) & (M.Y < 24.4) & (M.Z >= 6)] = 0   # the hand hole
    for x, y in ((4, 29), (6, 30), (5, 31)):
        slab(M, x, x + 0.6, y, y + 0.6, 6, 6.6, RAW)                                      # a few treenails
    return M.done()


def sailmaker() -> BA.Vol:
    # a ball of twine, his palm and a fid, and a stack of sailcloth folded, needles stuck in it
    M = Model(18, 36, 10)
    sphere(M, 13.5, 5.5, 2.4, 2.6, TWINE)
    M.paint(((M.CX - 13.5) ** 2 + (M.CY - 5.5) ** 2 + (M.CZ - 2.4) ** 2 <= 2.6 ** 2) & ((M.IX + M.IZ) % 3 == 0), "#8e7448")
    seg(M, (11.5, 6.5, 0.4), (7, 16, 0.4), 0.25, TWINE)
    M.paint((((M.CX - 5) / 3.6) ** 2 + ((M.CY - 5.5) / 2.8) ** 2 <= 1) & (M.Z < 1.2), LEATHER)
    disc_z(M, 5, 4.4, 1.0, 1.0, 0.5, BRASS)
    seg(M, (2, 12.5, 1.0), (15, 12.5, 1.0), lambda t: 1.1 - 0.85 * t, PINE)
    for k in range(5):
        m = slab(M, 2 + 0.3 * k, 16 - 0.3 * k, 17 + 0.25 * k, 34 - 0.25 * k, k * 0.8, (k + 1) * 0.8, SAILCLOTH)
        M.paint(m & (M.Z < k * 0.8 + 0.26), [hexs(c, 0.8) for c in SAILCLOTH])
    M.paint((M.Y >= 32) & (M.Y < 33.6) & (M.X >= 3) & (M.X < 15) & (M.Z >= 3.8) & (M.Z < 4.2), "#b7a684")   # the bolt-rope seam
    for y, x0 in ((21, 5), (24, 7)):
        seg(M, (x0, y, 4.3), (x0 + 6, y + 1, 4.3), 0.22, STEEL)
    return M.done()


def ships_surgeon() -> BA.Vol:
    # a bone saw, a roll of lint and a bottle of laudanum, and his instrument case, shut
    M = Model(18, 36, 10)
    m = slab(M, 2, 11.5, 3.5, 7, 0, 0.5, STEEL)
    M.paint(m & (M.Y >= 6.5), GUN)
    seg(M, (2, 2.5, 0.3), (2, 2.5, 3.2), 0.3, STEEL)
    seg(M, (2, 2.5, 3.2), (11.5, 2.5, 3.2), 0.3, STEEL)                                   # the bow of the saw
    slab(M, 11.5, 15.5, 2, 7.5, 0, 1.4, OAK)
    seg(M, (2.5, 12.5, 1.3), (9.5, 12.5, 1.3), 1.3, LINEN)
    M.paint((np.hypot(M.CY - 12.5, M.CZ - 1.3) <= 1.3) & (np.abs(M.CX - 2.6) < 0.4) & ((np.floor(np.hypot(M.CY - 12.5, M.CZ - 1.3) * 2) % 2) == 0), "#cfc8b3")
    bottle(M, 13.5, 13, 1.7, 6.0, ["#3d6b4a", "#47795a"])
    chest(M, 2, 16, 20, 34, 5, CASE, BRASS)
    M.paint((M.X >= 2) & (M.X < 16) & (M.Y >= 20) & (M.Y < 34) & (np.abs(M.Z - 4.8) < 0.3) & (np.abs(M.Y - 27) < 0.5), BRASS)
    return M.done()


def marines() -> BA.Vol:
    # two muskets, a red coat folded with its buttons and white facings, and a black cartridge box
    M = Model(18, 36, 8)
    for x in (4, 9.5):
        seg(M, (x, 1, 1.0), (x, 25, 1.0), 0.45, GUN)
        stock = (M.CY >= 20) & (M.CY < 35) & (np.abs(M.CX - x) < 0.8 + 0.07 * np.clip(M.CY - 20, 0, 15)) & (M.Z < 1.8)
        M.paint(stock, OAK_LIGHT)
        M.paint(stock & (M.CY >= 33.8), GUN)                                              # the butt plate
        slab(M, x + 0.6, x + 1.8, 23, 25.5, 0.4, 1.6, BRASS)                                # the lock
    for k in range(3):
        m = slab(M, 12 + 0.3 * k, 17 - 0.3 * k, 2 + 0.3 * k, 17 - 0.3 * k, k * 0.8, (k + 1) * 0.8, REDCOAT)
        M.paint(m & (M.Z < k * 0.8 + 0.26), [hexs(c, 0.8) for c in REDCOAT])
    slab(M, 12.6, 13.8, 2.6, 16.4, 2.4, 2.7, LINEN)                                         # the facings
    for y in (4, 7, 10, 13):
        slab(M, 14.6, 15.4, y, y + 0.8, 2.4, 2.9, BRASS)
    slab(M, 12, 17, 21, 30, 0, 3.2, ["#24201c", "#2c2722"])
    slab(M, 12, 17, 28.6, 30, 3.2, 3.5, ["#24201c"])
    disc_z(M, 14.5, 25, 3.2, 1.3, 0.4, BRASS)
    return M.done()


def bosun() -> BA.Vol:
    # his silver call on its lanyard, a rope's end knotted for a starter, and a coil of new rope
    M = Model(18, 36, 8)
    seg(M, (3.5, 6, 1.1), (11.5, 6, 1.1), 0.6, SILVER)
    sphere(M, 12.6, 6, 1.4, 1.6, SILVER)
    seg(M, (6, 6, 0.6), (6, 8.5, 0.4), 0.35, SILVER)
    r = np.hypot(M.CX - 5.5, M.CY - 3.6)
    M.paint((np.abs(r - 2.6) < 0.4) & (M.Z < 0.7) & ~((M.CX > 4) & (M.CX < 7) & (M.CY > 5)), LANYARD)
    seg(M, (2.5, 13.5, 0.7), (15, 12.5, 0.7), 0.6, TAR)
    sphere(M, 15.4, 12.4, 0.9, 1.3, TAR)
    sphere(M, 9, 13, 0.9, 1.0, TAR)
    r = np.hypot(M.CX - 9, M.CY - 26)
    for k in range(7):                                                                     # its turns, each its own shade
        ring = (np.abs(r - (0.9 + 1.15 * k)) < 0.5) & (M.Z < 1.4 + 0.6 * (k < 5))
        M.paint(ring, ROPE if k % 2 else ["#8a6a40", "#7e5f38"])
    return M.done()


def extra_hold() -> BA.Vol:
    # an empty crate, ready for more cargo, its lid boards laid loose across it (one off), and a cask lying by it
    M = Model(36, 18, 11)
    M.crate(1, 17, 2, 15, 7)
    for k, y in enumerate((7.5, 10.5, 13.5)):
        M.board(1.2 + 0.4 * k, y, 8, 16.2, 2.8, 0.8, seed=k, ang=0.02 * (k - 1))
    keg(M, 26, 9, 4.6, 4.6, 13, seed=1)
    return M.done()


def strongbox() -> BA.Vol:
    # an oak chest bound all round in iron, studded, with a padlock hanging from its hasp
    M = Model(36, 18, 12)
    m = chest(M, 3, 33, 3, 15, 9, OAK, GUN, lock=False)
    for x in (6, 17, 28):
        band = (M.X >= x) & (M.X < x + 2) & (M.Y >= 2.7) & (M.Y < 15.3) & (M.Z < 9.3)
        M.paint(band, GUN)
        dots(M, band, 2, "#5a5e66")
    edge = m & ((M.Y >= 14.5) | (M.Y < 3.5)) & ((M.Z < 0.6) | (np.abs(M.Z - 8.0) < 0.4))
    M.paint(edge, GUN)
    slab(M, 16.6, 19.4, 15, 15.8, 4.2, 8.2, GUN)                                             # the hasp
    r = np.hypot(M.CX - 18, M.CZ - 3.4)
    M.paint((np.abs(M.CY - 16.4) < 0.5) & (r < 1.9) & (M.CZ < 3.4), ["#4a4e56"])            # the padlock's body
    M.paint((np.abs(M.CY - 16.4) < 0.4) & (np.abs(r - 1.3) < 0.35) & (M.CZ >= 3.4) & (M.CZ < 5), STEEL)
    M.paint((np.abs(M.CY - 16.9) < 0.3) & (np.abs(M.CX - 18) < 0.3) & (np.abs(M.CZ - 2.4) < 0.5), BRASS)
    return M.done()

ITEMS = {
    "battery_light": light_guns,
    "battery_falconet": falconets,
    "battery_medium": medium_guns,
    "battery_heavy": heavy_guns,
    "battery_long": long_guns,
    "battery_carronade": carronades,
    "battery_culverin": culverins,
    "upgrade_ribs": reinforced_ribs,
    "upgrade_ironbands": iron_bands,
    "upgrade_oak": oak_planking,
    "upgrade_copper": copper_sheathing,
    "upgrade_stern": reinforced_stern,
    "upgrade_bulkheads": bulkheads,
    "upgrade_pumps": internal_bracing,
    "upgrade_magazine": lined_magazine,
    "upgrade_maneuvering": handy_lateen,
    "upgrade_sprinter": quick_setting,
    "upgrade_racing": racing_canvas,
    "upgrade_canvas": heavy_canvas,
    "upgrade_studding": studding_sails,
    "upgrade_spars": spare_spars,
    "upgrade_slings": chain_slings,
    "upgrade_tight": tight_rigging,
    "upgrade_chasers": chase_guns,
    "upgrade_swivels": swivel_guns,
    "upgrade_locks": gunlocks,
    "upgrade_furnace": shot_furnace,
    "upgrade_grapnels": grapnels,
    "upgrade_mortar": mortar,
    "upgrade_hoist": powder_hoist,
    "upgrade_ram": iron_ram,
    "upgrade_quarters": extra_quarters,
    "upgrade_gunners": master_gunner,
    "upgrade_carpenter": carpenters_crew,
    "upgrade_sailmaker": sailmaker,
    "upgrade_surgeon": ships_surgeon,
    "upgrade_marines": marines,
    "upgrade_bosun": bosun,
    "upgrade_hold": extra_hold,
    "upgrade_strongbox": strongbox,
    "part_bored": full_charge_ladles,
    "part_sights": sights_and_quoins,
    "part_tackle": quick_tackle,
    "part_carriages": light_carriages,
    **{"part_" + k: make for k, make in PART_ICONS.items()},
}


def _tops(a):
    """Each column's highest voxel (-1 where it is empty), and the mask of those voxels."""
    occ = a[..., 3] > 0
    H = a.shape[0]
    top = np.where(occ.any(0), H - 1 - np.argmax(occ[::-1], axis=0), -1)
    Z = np.arange(H)[:, None, None]
    return top, occ & (Z == top[None])


def _is(a, pal, tol=10):
    """The voxels drawn in one of these colors (a rope's, a chain's: worked as they are, not bound in brass)."""
    rgb = a[..., :3].astype(np.int16)
    return np.any([(np.abs(rgb - np.array(hexc(c), np.int16)).max(-1) <= tol) for c in pal], axis=0)


def _lum(a):
    return a[..., 0] * 0.3 + a[..., 1] * 0.59 + a[..., 2] * 0.11


# --------------------------------------------------------------------------
# What a part does to how a gun or a fitting looks, worked over its finished voxels (a: z, y, x, rgba, at the model's
# full size). The pieces are all shapes, so these go by what is there: what each voxel is made of, top edges, and room
# on top to stand a small model of the part itself.
# --------------------------------------------------------------------------

def _mat(a, name):
    """The voxels of one material, by their color: wood, iron, bronze, copper, canvas or rope."""
    occ = a[..., 3] > 0
    r, g, b = (a[..., k].astype(np.float32) for k in range(3))
    lum, spread = _lum(a), np.max(a[..., :3], -1).astype(np.float32) - np.min(a[..., :3], -1)
    # cloth by how little color it has for how light it is (pine, as light, is far yellower), rope by its own colors
    cloth = occ & (spread < 0.5 * lum) & (lum >= 105) & ~_is(a, PINE + KNEE + PLANK + RAW, 10)
    rope = _is(a, ROPE + TAR + ["#8a6a40", "#7e5f38"], 6) & ~cloth
    copper = occ & (r > 150) & (r - g > 60)
    bronze = occ & _is(a, BRONZE + BRASS + GILT, 16)
    if name == "rope":
        return occ & rope
    if name == "copper":
        return copper
    if name == "bronze":
        return bronze
    if name == "iron":
        return occ & (spread < 30) & (lum < 125)
    if name == "canvas":
        return cloth & ~rope
    if name == "wood":
        return occ & (r > g) & (g > b) & (r - b > 25) & (lum < 190) & ~copper & ~bronze & ~rope
    raise KeyError(name)


def _tint(a, mask, col, k):
    a[mask, :3] = np.clip(a[mask, :3] * (1 - k) + np.array(hexc(col), np.float32) * k, 0, 255).astype(np.uint8)


def _edges(a):
    """The top voxels that stand at an edge of a real surface."""
    top, at = _tops(a)
    low = np.full_like(top, 10 ** 6)
    for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
        low = np.minimum(low, np.roll(np.roll(np.pad(top, 1, constant_values=-1), dy, 0), dx, 1)[1:-1, 1:-1])
    flat = sum((np.roll(np.roll(np.pad(top, 1, constant_values=-9), dy, 0), dx, 1)[1:-1, 1:-1] == top).astype(int)
               for dy in (-1, 0, 1) for dx in (-1, 0, 1) if dy or dx)
    return at & (((top - low) >= 2) & (flat >= 3))[None]


def look_tint(material, col, k=0.55):
    def go(a):
        _tint(a, _mat(a, material), col, k)
    return go


def look_edge(col, material=None):
    """Its top edges in another color: brass binding, a bolt-rope, a seam of pitch."""
    def go(a):
        m = _edges(a) & (_lum(a) < 200)
        if material:
            m &= _mat(a, material)
        else:
            m &= ~_is(a, TAR + ROPE + CHAIN)
        a[m, :3] = np.array(hexc(col))
    return go


def look_studs(col=BRASS[1], material="iron"):
    """Brass studs or caps on its tops, every two units."""
    def go(a):
        _, at = _tops(a)
        Z, Y, X = np.indices(a.shape[:3])
        m = at & _mat(a, material) & (X // 2 % 2 == 0) & (Y // 2 % 2 == 0)         # a unit's worth, every two
        a[m, :3] = np.array(hexc(col))
    return go


def look_flecks(material, col, every=3):
    """Pegs, flecks or points on its tops, on a grid."""
    def go(a):
        _, at = _tops(a)
        Z, Y, X = np.indices(a.shape[:3])
        m = at & _mat(a, material) & ((X // 2) % every == every // 2) & ((Y // 2) % every == every // 2)   # a unit each
        a[m, :3] = np.array(hexc(col))
    return go


def look_bands(material, col, every=8, along=False, width=1):
    """Bands across its tops (or along, for seams), every so many voxels."""
    def go(a):
        _, at = _tops(a)
        Z, Y, X = np.indices(a.shape[:3])
        q = Y if along else X
        m = at & _mat(a, material) & (q % every < max(2, width))                 # no thinner than a unit
        a[m, :3] = np.array(hexc(col))
    return go


def _mini(key, size):
    """A part's own model, made small: its voxels sampled down so its longest side is `size`."""
    v = PART_ICONS[key]()
    src = v.a
    H, L, W = src.shape[:3]
    f = size / max(L, W)
    h, l, w = max(1, round(H * f)), max(1, round(L * f)), max(1, round(W * f))
    out = np.zeros((h, l, w, 4), np.uint8)
    # each small voxel takes the first of the big ones it stands for that is there, so thin rods keep a voxel
    k = int(math.ceil(1 / f))
    for dz in range(k):
        for dy in range(k):
            for dx in range(k):
                zi = np.minimum((np.arange(h) / f).astype(int) + dz, H - 1)
                yi = np.minimum((np.arange(l) / f).astype(int) + dy, L - 1)
                xi = np.minimum((np.arange(w) / f).astype(int) + dx, W - 1)
                got = src[zi][:, yi][:, :, xi]
                empty = out[..., 3] == 0
                out[empty] = got[empty]
    return out


SLOT = {"i": 0, "n": 1}       # where along the piece this part's model stands: set for each piece as it is baked


def look_place(key):
    """The part itself, small, set down on the piece in a place of its own along its near side."""
    def go(a):
        occ = a[..., 3] > 0
        top, _ = _tops(a)
        H, L, W = a.shape[:3]
        ys, xs = np.nonzero(occ.any(0))
        n, i = max(1, SLOT["n"]), SLOT["i"]
        span, depth = xs.max() - xs.min() + 1, ys.max() - ys.min() + 1
        rows = 2 if depth >= 28 and n > 2 else 1               # a deep piece has a row along its far side too
        cols = -(-n // rows)
        size = int(max(8, min(20, span / cols - 1, depth * (0.45 if rows == 2 else 0.8))))
        m = _mini(key, size)
        h, l, w = m.shape[:3]
        row, col = i % rows, i // rows
        cx = int(xs.min() + (col + 0.5) * span / cols - w / 2)
        cx = min(max(cx, 0), W - w)
        cy = ys.max() - l - 1 if row == 0 else ys.min() + 1
        cy = min(max(cy, 0), L - l)
        z = int(top[cy:cy + l, cx:cx + w].max()) + 1
        z = min(z, H - h)
        sub = a[z:z + h, cy:cy + l, cx:cx + w]
        put = m[..., 3] > 0
        sub[put] = m[put]
    return go


def look_all(*fns):
    def go(a):
        for f in fns:
            f(a)
    return go


PINE_PALE = "#d8b882"
# How each part shows on what it is fitted to (those of the guns' parts not modeled on the guns themselves). A part with
# no look of its own stands beside them as itself.
PART_LOOKS = {
    "polished": look_tint("bronze", "#e4b45e", 0.6),
    "pivots": look_studs(BRASS[1], "iron"),
    "yokes": look_tint("iron", STEEL[0], 0.5),
    "treenails": look_flecks("wood", "#d8bc8a", 3),
    "seasoned": look_tint("wood", PINE_PALE, 0.5),
    "riders": look_bands("wood", OAK[2], 10, width=2),
    "caulking": look_bands("wood", TAR[2], 4, along=True),
    "whitestuff": look_flecks("wood", TALLOW[0], 2),
    "sloped": look_bands("wood", OAK_LIGHT[0], 6, width=2),
    "rolled": look_tint("iron", STEEL[0], 0.55),
    "felt": look_edge(TAR[0]),
    "thinsheet": look_tint("copper", "#e8a878", 0.45),
    "burnished": look_all(look_tint("copper", "#f4a466", 0.6), look_edge(BRASS[0], "copper")),
    "beak": look_tint("iron", BRONZE[1], 0.75),
    "cutwater": look_edge(PINE_PALE, "wood"),
    "copperlined": look_edge(COPPER[1]),
    "boltropes": look_edge(ROPE[0], "canvas"),
    "flax": look_tint("canvas", "#fbf6ea", 0.7),
    "reefs": look_flecks("canvas", ROPE[1], 3),
    "leeches": look_edge(HEAVY_CANVAS[0], "canvas"),
    "hemp": look_tint("rope", TAR[0], 0.7),
    "fishplates": look_bands("wood", GUN[0], 8, width=2),
    "pinespars": look_tint("wood", PINE_PALE, 0.55),
    "woolding": look_bands("wood", ROPE[0], 6, width=2),
    "pans": look_studs(BRASS[0], "iron"),
}
# the parts of the guns modeled on the guns themselves (ACTIVE), and not worked over them
HOOKED = {"sights", "bored", "tackle", "carriages"}


def _parts_for():
    """Which parts each gun and fitting takes, from the game's own rules (src/sim/parts.js partsFor)."""
    import subprocess
    js = ("import { partsFor } from './src/sim/parts.js'; import { ITEMS } from './src/sim/inventory.js';"
          "const o = {}; for (const id of Object.keys(ITEMS)) if (/^(battery|upgrade)_[a-z]+$/.test(id)) o[id] = partsFor(id);"
          "console.log(JSON.stringify(o));")
    return json.loads(subprocess.run(["node", "--input-type=module", "-e", js], cwd=ROOT, capture_output=True, text=True, check=True).stdout)


def _raw(make, parts=(), place=False):
    """The model's voxels at its full size, with these parts on it (place: each stands on it as itself, whatever its look)."""
    global ACTIVE
    ACTIVE = set(parts)
    got = {}
    done = Model.done
    Model.done = lambda self: (got.setdefault("a", self.a.copy()), done(self))[1]
    try:
        make()
    finally:
        Model.done, ACTIVE = done, set()
    a = got["a"]
    worked = [w for w in parts if w not in HOOKED]
    if not worked:
        return a
    a = np.concatenate([a, np.zeros((12,) + a.shape[1:], a.dtype)])     # head room for what stands on it
    for w in worked:
        was = a.copy()
        (look_place(w) if place else PART_LOOKS.get(w, look_place(w)))(a)
        if np.array_equal(was, a):                                      # nothing of what it works on: it stands by instead
            look_place(w)(a)
    return a


BATTERY_MAKERS = {"light_guns", "falconets", "medium_guns", "heavy_guns", "long_guns", "carronades", "culverins"}


def _vol(a):
    v = BA.Vol(a.shape[2], a.shape[1], a.shape[0])
    v.a = np.ascontiguousarray(a)
    v.t = np.zeros(a.shape[:3] + (2,), np.uint8)
    return v


def icons():
    """Bake the inventory's pictures of every piece (as tools/build_supplies.py --icons does) and, for each part a gun or
    fitting can take, the picture of what that part changes on it: assets/inventory/<item>+<part>.png (and -turned),
    the same size as the piece's own and lined up with it, clear wherever the part changes nothing, so the ledger lays
    the pictures of the parts in a piece over its own. views.js lists them under each piece's `parts`."""
    from PIL import Image
    dest = ROOT / "assets/inventory"
    known = dest / "views.js"
    views = json.loads(known.read_text().split("export default ", 1)[1].rstrip().rstrip(";")) if known.exists() else {}
    takes = _parts_for()
    for old in dest.glob("*+*.png"):
        old.unlink()
    for name, make in ITEMS.items():
        # laid over the piece's picture in this order: what recolors it first, what stands on it last
        rank = lambda w: 0 if w == "carriages" else 1 if w in PART_LOOKS else 2 if w in HOOKED else 3
        parts = sorted(takes.get(name, []), key=rank)
        raws = {"": _raw(make)}
        for k, w in enumerate(w for w in parts if w not in HOOKED):     # each part that is worked over it its own place
            SLOT["i"], SLOT["n"] = k, len([x for x in parts if x not in HOOKED])
            raws[w] = _raw(make, [w])
        raws |= {w: _raw(make, [w]) for w in parts if w in HOOKED}
        Hm = max(r.shape[0] for r in raws.values())
        raws = {k: np.concatenate([r, np.zeros((Hm - r.shape[0],) + r.shape[1:], r.dtype)]) for k, r in raws.items()}
        # a look that shows nothing in the picture (too fine, or on what can't be seen) has the part stand on it instead
        worked = [x for x in parts if x not in HOOKED]
        snap = lambda r: (lambda v: np.array(BS.bake_icon(np.array(v.strip().convert("RGBA")), np.array(BA.normals_strip(v).convert("RGBA")), v.W, v.L, v.H, 0, BS.RES)[0]))(_vol(r))
        plain0 = snap(raws[""])
        for k, w in enumerate(worked):
            if np.array_equal(snap(raws[w]), plain0):
                SLOT["i"], SLOT["n"] = k, len(worked)
                r = _raw(make, [w], place=True)
                raws[w] = np.concatenate([r, np.zeros((Hm - r.shape[0],) + r.shape[1:], r.dtype)])
        occ = np.any([r[..., 3] > 0 for r in raws.values()], axis=0)        # all of them, trimmed as Model.done trims
        zs, ys, xs = (np.nonzero(occ.any(axis=ax))[0] for ax in ((1, 2), (0, 2), (0, 1)))
        cut = lambda r: r[: zs.max() + 1, max(0, ys.min() - 1): ys.max() + 2, max(0, xs.min() - 1): xs.max() + 2]
        vols = {k: _vol(cut(r)) for k, r in raws.items()}
        views[name] = {}
        drawn = set()
        for key, deg, file in (("flat", 0, name), ("turned", 90, name + "-turned")):
            strips = {k: (np.array(v.strip().convert("RGBA")), np.array(BA.normals_strip(v).convert("RGBA"))) for k, v in vols.items()}
            v0 = vols[""]
            bake = lambda k, **kw: BS.bake_icon(*strips[k], v0.W, v0.L, v0.H, deg, BS.RES, **kw)
            boxes = [bake(k, full=True)[2] for k in vols]
            box = (min(b[0] for b in boxes), min(b[1] for b in boxes), max(b[2] for b in boxes), max(b[3] for b in boxes))
            img, foot, own = bake("", box=box)
            img.save(dest / f"{file}.png", optimize=True)
            views[name][key] = [img.width, img.height, foot, *own]
            plain = np.array(img)
            for w in parts:
                pic = np.array(bake(w, box=box)[0])
                pic[(pic == plain).all(-1)] = 0
                if pic[..., 3].any():
                    Image.fromarray(pic, "RGBA").save(dest / f"{name}+{w}{'-turned' if deg else ''}.png", optimize=True)
                    drawn.add(w)
        if drawn:
            views[name]["parts"] = [w for w in parts if w in drawn]
        print(f"{name}: {views[name]}")
    known.write_text(
        "// Made by tools/build_supplies.py --icons and tools/build_equipment.py --icons: for each item drawn square on, as stowed (flat) and turned a quarter\n"
        "// (turned), in pixels of its picture: [width, height, depth of its foot, and the box of the thing itself without\n"
        "// its shadow: left, top, width, height]; and for a gun or fitting, the parts that have a picture to lay over its own\n"
        "// (<item>+<part>.png, and -turned).\n"
        "export default " + json.dumps(views, indent=1) + ";\n")


def main():
    if "--icons" in sys.argv:
        return icons()
    out = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "assets/equipment"
    out.mkdir(parents=True, exist_ok=True)
    only = [a for a in sys.argv[2:] if a in ITEMS]
    manifest = json.loads((out / "manifest.json").read_text()) if only and (out / "manifest.json").exists() else {}
    for name in only or ITEMS:
        vol = ITEMS[name]()
        vol.strip().save(out / f"{name}.png")
        BA.normals_strip(vol).save(out / f"{name}_n.png")
        manifest[name] = {"file": f"{name}.png", "normals": f"{name}_n.png", "w": vol.W, "h": vol.L, "count": vol.H, "res": BS.RES}
        print(f"{name}: {vol.W}x{vol.L}x{vol.H}")
    (out / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n")


if __name__ == "__main__":
    main()
