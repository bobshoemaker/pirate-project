#!/usr/bin/env python3
"""Voxel pictures of the rare finds (src/sim/rares.js), drawn as tools/build_supplies.py draws the supplies and trade
goods, with its helpers, into the same sprite stacks (assets/supplies) and icons (assets/inventory).

    python3 tools/build_rares.py                 build every rare find
    python3 tools/build_rares.py --only a,b      build just these
    python3 tools/build_rares.py --icons [--only a,b]   bake their inventory icons
"""
from __future__ import annotations

import importlib.util
import math
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent.parent
spec = importlib.util.spec_from_file_location("build_supplies", ROOT / "tools/build_supplies.py")
BS = importlib.util.module_from_spec(spec)
spec.loader.exec_module(BS)
Model, upright, lying, ellipsoid, _shade, h3 = BS.Model, BS.upright, BS.lying, BS.ellipsoid, BS._shade, BS.h3
hexc = BS.hexc

GILT = BS.COIN_GOLD
BRASS = ["#b8893a", "#a07432", "#c4964a"]
STEEL = ["#9aa0a8", "#8a9098", "#a8aeb6"]
DARKSTEEL = ["#5d636c", "#535961"]
PARCH = ["#e6d6a8", "#dccb9a", "#efe0b6"]
INKLINE = ["#5a4a3a", "#4a3c2e"]
WAX = ["#a8282a", "#962022", "#b4302e"]
RIBBON = ["#8a1e24", "#7a1a20"]
CLAY = BS.CLAY
IRON = BS.IRON
RUST = BS.RUST
PEAR = ["#c89a62", "#b8894f", "#d2a670"]
DARKWOOD = ["#6a4a2c", "#5e4126", "#74502f"]
OAK = ["#8a6a42", "#7c5e3a", "#96744a"]
BARK = BS.BARK
LACQUER = ["#7a1e1a", "#661814", "#84241e"]
JADE = ["#3f8f6a", "#4aa078", "#358060"]
JADE_W = ["#e8eadf", "#dcdfd2"]
IVORY = ["#efe6cf", "#e4d9bc", "#f4ecd8"]
BONE = ["#e6dcc2", "#d8cdb0"]
AMBERGRIS = ["#8e8a80", "#a29e93", "#7c786f", "#b4b0a4"]
LEATHER = BS.LEATHER
VELVET = BS.VELVET
NAVYCLOTH = ["#1f2c48", "#1a263f"]
BLUE = ["#2f4f86", "#284679"]
WHITE = ["#ece8dc", "#e2ddd0"]
GLASS = ["#5f8f6c", "#6d9e7a"]
SEA = ["#3f6f8a", "#4a7d98"]
SAIL = ["#ece4cc", "#e0d6ba"]
VANILLA = ["#2a1d16", "#33241b", "#3d2c20"]
RAFFIA = ["#c9a95a", "#b8964a"]
BARKQUILL = ["#8a6448", "#7a573e", "#96704f"]
BLACKPEARL = ["#2a2830", "#3a3644", "#4a4458"]
SHELL = ["#7d7466", "#6e6658", "#8a8172"]
NACRE = ["#dcd6d0", "#cfc8d4", "#e6e0dc"]
STONE = ["#8f8678", "#9a9182", "#857c6e"]
DRUM_BODY = ["#2f4f86", "#2a4778"]
DRUM_HOOP = ["#a33a2c", "#8f3226"]
SKIN = ["#e6d8b8", "#dccca8"]
ROPE = BS.ROPE
SOOT = ["#1c1a1a", "#262222"]
CORK = ["#a87a4a", "#966a3e"]


def uv(M, cx, cy, ang):
    """Coordinates turned by ang round (cx, cy): along and across."""
    ca, sa = math.cos(ang), math.sin(ang)
    dx, dy = M.CX - cx, M.CY - cy
    return dx * ca + dy * sa, -dx * sa + dy * ca


def flat(M, m, col, seed=0, amt=0.14):
    """Shade a mask lit from the upper left about its own middle."""
    if not m.any():
        return
    cx, cy, cz = M.CX[m].mean(), M.CY[m].mean(), M.CZ[m].mean()
    r = max(1.0, (M.CX[m].max() - M.CX[m].min()) / 2, (M.CY[m].max() - M.CY[m].min()) / 2)
    _shade(M, m, cx, cy, cz, r, col, seed, amt)


def darken(M, m, f=0.8):
    m = m & (M.a[..., 3] > 0)
    M.a[m, :3] = (M.a[m, :3].astype(np.float32) * f).astype(np.uint8)


def rect(M, x0, x1, y0, y1, z0, z1):
    return (M.CX >= x0) & (M.CX < x1) & (M.CY >= y0) & (M.CY < y1) & (M.CZ >= z0) & (M.CZ < z1)


def ball(M, x, y, z, r, col, seed=0, amt=0.35):
    m = (M.CX - x) ** 2 + (M.CY - y) ** 2 + (M.CZ - z) ** 2 <= r * r
    _shade(M, m, x, y, z, r, col, seed, amt)
    return m


def rod(M, x0, y0, x1, y1, z, r, col, seed=0, amt=0.25, zr=None):
    """A thin round bar from (x0, y0) to (x1, y1) at height z."""
    L = math.hypot(x1 - x0, y1 - y0)
    u, v = uv(M, x0, y0, math.atan2(y1 - y0, x1 - x0))
    m = (u >= 0) & (u <= L) & (np.hypot(v, (M.CZ - z) * (r / (zr or r))) <= r)
    _shade(M, m, (x0 + x1) / 2, (y0 + y1) / 2, z, r, col, seed, amt)
    return m


def cloth(M, cx, cy, rx, ry, col, z=0.6):
    """A scrap of cloth or velvet under something small, its edge a little ragged."""
    d = ((M.CX - cx) / rx) ** 2 + ((M.CY - cy) / ry) ** 2
    m = (d < 1 - 0.08 * h3(M.IX // 2, M.IY // 2, 0, 3)) & (M.CZ < z)
    M.paint(m, col)
    return m


def paper(M, x0, x1, y0, y1, z0, seed=0, lines=True, col=PARCH):
    """A sheet lying flat, written on in lines."""
    m = rect(M, x0, x1, y0, y1, z0, z0 + 0.5)
    flat(M, m, col, seed, 0.08)
    if lines:
        ln = m & (((M.CY - y0) % 2.0) < 0.5) & (M.CY > y0 + 1.5) & (M.CY < y1 - 1.5) & (M.CX > x0 + 1.2) & (M.CX < x1 - 1.2 - 3 * h3(np.floor(M.CY / 2).astype(int), 0, 0, seed))
        M.paint(ln, INKLINE)
    return m


def seal(M, x, y, z, r, col=WAX):
    m = (np.hypot(M.CX - x, M.CY - y) < r) & (M.CZ >= z) & (M.CZ < z + 1.0)
    _shade(M, m, x, y, z + 0.5, r, col, 0, 0.3)
    darken(M, m & (np.abs(np.hypot(M.CX - x, M.CY - y) - r * 0.55) < 0.35), 0.75)
    return m


# --------------------------------------------------------------------------
# Mara Vane's: the shipwright and gunsmith
# --------------------------------------------------------------------------
def gun_mold() -> BS.BA.Vol:
    # a founder's mold opened in its two halves, side by side, flat faces up: baked clay in iron straps, the hollow
    # shape of a small gun in each, muzzle to the right and the knob of the cascabel at the left
    M = Model(38, 20, 7)
    for k, y in enumerate((5.0, 14.6)):
        t = np.clip((M.CX - 2) / 33, 0, 1)
        r = 4.4 - 0.8 * t
        d = np.hypot(M.CY - y, M.CZ - 4.4)
        body = (d <= r) & (M.CX >= 2) & (M.CX < 35) & (M.CZ < 4.4)
        flat(M, body, CLAY, k, 0.2)
        top = body & (M.CZ >= 3.4)
        M.paint(top, ["#c27a50", "#b86e46"])
        # the gun's hollow, sunk into the face: a tapering barrel with its moldings, and the breech knob
        gt = np.clip((M.CX - 6) / 27, 0, 1)
        hollow = top & (((np.abs(M.CY - y) < 2.6 - 0.9 * gt) & (M.CX > 6) & (M.CX < 34)) | (np.hypot(M.CX - 4.6, M.CY - y) < 1.6))
        M.paint(hollow, ["#4a2416", "#3e1e12"])
        M.paint(hollow & ((np.abs(M.CX - 14) < 0.5) | (np.abs(M.CX - 22) < 0.5)), ["#6a3422"])
        for x in (9, 19, 30):
            strap = body & (np.abs(M.CX - x) < 0.9) & ((d > r - 0.9) | (M.CZ >= 3.6))
            flat(M, strap & ~hollow, IRON, k, 0.25)
    return M.done()


def fine_gunlock() -> BS.BA.Vol:
    # a great gun's flintlock lying on a scrap of oiled cloth: the long bright plate, the dark cock standing up with its
    # flint in its jaws, the frizzen ahead of it over the pan, and brass screws
    M = Model(22, 20, 9)
    cloth(M, 11, 10, 10.4, 8.6, ["#5a4630", "#4e3c28"])
    u, v = M.CX - 11, M.CY - 11
    plate = ((u / 9.6) ** 2 + (v / 3.0) ** 2 < 1) & (M.CZ >= 0.6) & (M.CZ < 1.6)
    flat(M, plate, ["#c4c9d0", "#b4bac2"], 0, 0.3)
    M.paint(plate & (((u / 9.6) ** 2 + (v / 3.0) ** 2) > 0.8), ["#868c95"])
    # the cock: a thick curved neck rising from a round tumbler, leaning forward, with jaws at its top
    tumb = (np.hypot(u + 3.5, v) < 1.8) & (M.CZ >= 1.6) & (M.CZ < 2.6)
    neck = (np.abs(u + 2.6 - (M.CZ - 2.6) * 0.55) < 0.9) & (np.abs(v) < 0.9) & (M.CZ >= 1.6) & (M.CZ < 6.4)
    jaws = (np.abs(u + 0.3) < 1.5) & (np.abs(v) < 1.0) & (M.CZ >= 6.0) & (M.CZ < 7.6)
    flat(M, tumb | neck | jaws, ["#3c4047", "#454a52"], 1, 0.35)
    M.paint((np.abs(u - 1.6) < 0.7) & (np.abs(v) < 0.8) & (M.CZ >= 6.2) & (M.CZ < 7.4), ["#2a2a2e", "#5a5a60"])
    # the frizzen, standing over the pan
    friz = (np.abs(u - 3.6) < 0.6) & (np.abs(v) < 1.3) & (M.CZ >= 1.6) & (M.CZ < 6.0)
    pan = (np.abs(u - 4.0) < 1.6) & (np.abs(v + 0.4) < 1.4) & (M.CZ >= 1.6) & (M.CZ < 2.4)
    flat(M, friz | pan, ["#7a8088", "#6c727a"], 2, 0.35)
    for su in (-7.5, 7.5):
        M.paint((np.hypot(u - su, v) < 0.9) & (M.CZ >= 1.6) & (M.CZ < 2.2), BRASS)
    return M.done()


def half_model() -> BS.BA.Vol:
    # a builder's half model on its backing board: half a hull carved in lifts of pale and dark wood, flat side down
    M = Model(36, 18, 9)
    board = rect(M, 2, 34, 2.5, 15.5, 0, 1.0)
    flat(M, board, DARKWOOD, 0, 0.12)
    t = (M.CX - 18) / 15
    beam = 5.6 * np.sqrt(np.clip(1 - np.abs(t) ** 2.4, 0, 1)) * np.where(t < 0, 1, 1 - 0.25 * t)
    depth = 5.0 * np.sqrt(np.clip(1 - np.abs(t) ** 3, 0, 1))
    hull = (np.abs(t) < 1) & (np.abs(M.CY - 9) <= beam) & (M.CZ >= 1.0) & (((M.CY - 9) / np.maximum(beam, 0.1)) ** 2 + ((M.CZ - 1.0) / np.maximum(depth, 0.1)) ** 2 <= 1)
    lift = np.floor((M.CZ - 1.0) / 1.0).astype(int) % 2
    m0, m1 = hull & (lift == 0), hull & (lift == 1)
    _shade(M, m0, 18, 9, 3, 6, PEAR, 0, 0.3)
    _shade(M, m1, 18, 9, 3, 6, ["#9c6a3c", "#8e5f34"], 1, 0.3)
    # the station lines scribed across it
    darken(M, hull & (np.abs(((M.CX - 18) % 5) - 2.5) > 2.2), 0.82)
    return M.done()


def caulking_irons() -> BS.BA.Vol:
    # a leather roll opened out, four caulking irons of different widths in it, and the making iron's mallet head beside
    M = Model(20, 20, 6)
    roll = rect(M, 1.5, 18.5, 2, 15, 0, 0.6)
    flat(M, roll, LEATHER, 0, 0.12)
    for k, (x, w) in enumerate(((4, 1.0), (7.5, 1.6), (11, 2.2), (14.5, 1.3))):
        shaft = (np.abs(M.CX - x) < 0.7) & (M.CY >= 4) & (M.CY < 11) & (np.abs(M.CZ - 1.3) < 0.7)
        blade = (np.abs(M.CX - x) < 0.7 + (M.CY - 11) / 4 * (w - 0.7)) & (M.CY >= 11) & (M.CY < 14.5) & (np.abs(M.CZ - 1.3) < 0.55)
        head = (np.abs(M.CX - x) < 1.1) & (M.CY >= 2.8) & (M.CY < 4.2) & (np.abs(M.CZ - 1.3) < 1.0)
        flat(M, shaft | blade, STEEL, k, 0.3)
        flat(M, head, DARKSTEEL, k, 0.3)
        M.paint(blade & (M.CY > 13.8), ["#d4d8de"])
    # the mallet: a long head of dark wood bound with iron, lying across the foot
    hd = lying(M, 3, 16, 17.6, 2.0, 1.9, DARKWOOD, seed=2)
    M.paint(hd & ((np.abs(M.CX - 4.2) < 0.6) | (np.abs(M.CX - 14.8) < 0.6)), IRON)
    return M.done()


def oak_knee() -> BS.BA.Vol:
    # a knee of live oak: a crook grown in the bend a ship's frame wants, two arms adzed square, bark left on the curve
    M = Model(36, 18, 8)
    # the long arm along x, curving round into the short arm toward the far side
    R, cx, cy = 6.0, 9.0, 9.5
    ang = np.arctan2(M.CY - cy, M.CX - cx)
    d = np.hypot(M.CX - cx, M.CY - cy)
    bend = (d > R - 2.4) & (d < R + 2.4) & (M.CX < cx) & (M.CY < cy + 0.01)
    arm1 = (M.CX >= cx) & (M.CX < 33) & (np.abs(M.CY - (cy - R)) < 2.4 - (M.CX - cx) * 0.03)
    arm2 = (M.CX > cx - R - 2.4) & (M.CX < cx - R + 2.4) & (M.CY >= cy) & (M.CY < 16.5)
    body = (bend | arm1 | arm2) & (M.CZ < 4.6)
    flat(M, body, OAK, 0, 0.22)
    grain = body & (h3(M.IX // 3, M.IY // 3, M.IZ, 1) < 0.18)
    darken(M, grain, 0.85)
    skin = bend & (d > R + 1.4) & (M.CZ < 4.6)
    M.paint(skin & (h3(M.IX // 2, M.IY // 2, M.IZ // 2, 4) < 0.7), BARK)
    # the end grain of each arm, pale and ringed
    for m in (arm1 & (M.CX >= 32.2), arm2 & (M.CY >= 15.7)):
        M.paint(m & (M.CZ < 4.6), ["#c4a070", "#b08c5e"])
    return M.done()


def foundry_drawings() -> BS.BA.Vol:
    # three rolled drawings, the top one tied with red ribbon and sealed, the paper's spiral showing at the ends
    M = Model(20, 20, 9)
    for k, (y, z, x0, x1) in enumerate(((5.5, 2.2, 2, 18), (11, 2.2, 1.5, 17.5), (8.2, 6.0, 2.6, 17.8))):
        body = lying(M, x0, x1, y, z, 2.2, PARCH, seed=k, ends=["#efe0b6", "#c8b688"])
    rib = (np.abs(M.CX - 10) < 0.7) & (np.hypot(M.CY - 8.2, M.CZ - 6.0) < 2.6) & (np.hypot(M.CY - 8.2, M.CZ - 6.0) > 1.6)
    M.paint(rib, RIBBON)
    s = (np.hypot(M.CX - 10, M.CY - 8.2) < 1.5) & (M.CZ >= 7.6) & (M.CZ < 8.8)
    _shade(M, s, 10, 8.2, 8.2, 1.5, WAX, 0, 0.3)
    # the ribbon's tails trailing off the roll
    for dy in (-1, 1):
        M.paint((np.abs(M.CX - 10 - dy * 0.6) < 0.5) & (np.abs(M.CY - 12.6 - (M.CX - 10) * 0.5 * dy) < 0.5) & (M.CY > 10) & (M.CY < 15) & (M.CZ < 4.6) & (M.CZ > 3.8), RIBBON)
    return M.done()


def ship_bottle() -> BS.BA.Vol:
    # a little three-masted ship rigged inside a green bottle lying on its side, corked, on a sea of blue putty
    M = Model(36, 18, 13)
    cy, cz, r = 9, 6.0, 5.6
    t = np.clip((M.CX - 2) / 32, 0, 1)
    d = np.hypot(M.CY - cy, M.CZ - cz)
    body = (M.CX >= 2) & (M.CX < 26) & (d <= r)
    neck = (M.CX >= 26) & (M.CX < 32) & (d <= np.where(M.CX < 28.5, r - (M.CX - 26) * 1.5, 2.0))
    glass = (body | neck) & (d > np.where(body, r - 0.7, 1.4))
    # the glass: drawn on the far half and the bottom, and a gleam along the top, so the ship shows through
    seen = glass & ((M.CY < cy - 1.5) | (M.CZ < cz - 1.5) | (M.CX < 2.8) | neck)
    gleam = glass & (np.abs(M.CY - cy + 1.0) < 0.6) & (M.CZ > cz + 3.5) & (M.CX > 5) & (M.CX < 22)
    flat(M, seen, GLASS, 0, 0.18)
    M.paint(gleam, ["#cfe6d4", "#bcdcc4"])
    M.paint((M.CX >= 31) & (M.CX < 34.5) & (d < 1.9), CORK)
    # the sea of putty in the bottom, and the ship on it
    M.paint((M.CX >= 3) & (M.CX < 25) & (d < r - 0.7) & (M.CZ < cz - 2.6), SEA)
    hull = (M.CX >= 7) & (M.CX < 21) & (np.abs(M.CY - cy) < 1.6 - np.abs(M.CX - 14) * 0.06) & (M.CZ >= cz - 2.6) & (M.CZ < cz - 1.0)
    flat(M, hull, DARKWOOD, 1, 0.25)
    for k, x in enumerate((10, 14, 18)):
        M.paint((np.abs(M.CX - x) < 0.4) & (np.abs(M.CY - cy) < 0.4) & (M.CZ >= cz - 1.0) & (M.CZ < cz + 4.0), DARKWOOD)
        for z0, half in ((cz - 0.4, 1.6), (cz + 1.6, 1.2)):
            sail = (np.abs(M.CX - x) < half) & (np.abs(M.CY - cy - 0.3) < 0.4) & (M.CZ >= z0) & (M.CZ < z0 + 1.6)
            M.paint(sail, SAIL)
    return M.done()


# --------------------------------------------------------------------------
# Inez Salcedo's: the quartermaster
# --------------------------------------------------------------------------
def fever_bark() -> BS.BA.Vol:
    # quills of fever bark, curled as they dried, in a bundle tied with twine, and a little heap of it ground
    M = Model(20, 20, 8)
    for k, (y, z, x0, x1) in enumerate(((7, 1.6, 2, 16), (10, 1.6, 3, 17), (13, 1.6, 2.5, 15.5), (8.5, 4.0, 3, 16.5), (11.5, 4.0, 2, 15))):
        body = lying(M, x0, x1, y, z, 1.6, BARKQUILL, seed=k)
        d = np.hypot(M.CY - y, M.CZ - z)
        M.a[body & (d < 0.8) & ((M.CX < x0 + 0.9) | (M.CX > x1 - 0.9))] = [70, 45, 30, 255]
        darken(M, body & (h3(M.IX, M.IY // 2, M.IZ, k) < 0.25), 0.82)
        M.paint(body & (d > 1.2) & (M.CZ > z + 0.8) & (h3(M.IX // 2, M.IY, 0, k + 9) < 0.3), ["#a89a84", "#9a8c76"])
    tie = (np.abs(M.CX - 9.5) < 0.6) & (M.CY > 4.8) & (M.CY < 15.2) & (M.CZ < 6.0)
    M.paint(tie & (M.a[..., 3] > 0), ROPE)
    heap = (np.hypot(M.CX - 16, M.CY - 16.5) < 3.0 - M.CZ * 1.2) & (M.CZ >= 0)
    flat(M, heap, ["#9a6a46", "#8a5e3e"], 3, 0.3)
    return M.done()


def saffron() -> BS.BA.Vol:
    # a small casket of dark wood with brass corners and a lock, and a pinch of red saffron threads spilled before it
    M = Model(20, 20, 10)
    box = rect(M, 3, 17, 3.5, 13.5, 0, 6.0)
    flat(M, box, DARKWOOD, 0, 0.25)
    lid = rect(M, 2.6, 17.4, 3.1, 13.9, 6.0, 7.6)
    flat(M, lid, ["#5e3f22", "#553820"], 1, 0.25)
    darken(M, box & (M.CZ > 5.4), 0.7)
    corners = (box | lid) & ((np.abs(M.CX - 3) < 1.0) | (np.abs(M.CX - 17) < 1.0)) & ((np.abs(M.CY - 3.5) < 1.0) | (np.abs(M.CY - 13.5) < 1.0))
    M.paint(corners, BRASS)
    band = lid & (np.abs(M.CY - 8.5) < 0.6)
    M.paint(band, BRASS)
    M.paint(rect(M, 9, 11, 13.2, 14.2, 3.6, 6.6), GILT)
    M.paint(rect(M, 9.7, 10.3, 13.9, 14.3, 4.4, 5.4), ["#2a2420"])
    for k in range(18):
        x, y, a = 6 + 9 * h3(k, 1, 2), 15.5 + 3 * h3(k, 3, 4), 6.3 * h3(k, 5, 6)
        u, v = uv(M, x, y, a)
        M.paint((np.abs(u) < 1.0) & (np.abs(v) < 0.3) & (M.CZ < 0.6), ["#c8341e", "#d84a20", "#b42a18"])
    return M.done()


def purser_ledger() -> BS.BA.Vol:
    # a fat ledger bound in calf, closed with a brass clasp, the page edges showing, and a quill laid across it
    M = Model(20, 20, 8)
    pages = rect(M, 3.4, 16.6, 3.4, 16, 0.8, 4.6)
    M.paint(pages, ["#e8dcbc", "#dccfae"])
    darken(M, pages & ((M.IZ % 2) == 0), 0.9)
    for z0 in (0, 4.6):
        cov = rect(M, 3, 17, 3, 16.4, z0, z0 + 0.8)
        flat(M, cov, ["#6a3a22", "#5e3320", "#744228"], 0, 0.22)
    spine = rect(M, 2.4, 3.4, 3, 16.4, 0, 5.4)
    flat(M, spine, ["#5a301c", "#4e2a18"], 1, 0.25)
    M.paint(spine & ((np.abs(M.CY - 6) < 0.4) | (np.abs(M.CY - 13.4) < 0.4)), GILT)
    clasp = rect(M, 15.6, 17.6, 8.6, 10.6, 1.4, 5.6)
    M.paint(clasp, BRASS)
    # the quill, white, with its feathered vane and an inked tip
    u, v = uv(M, 10, 10, 0.75)
    quill = (np.abs(v) < 0.35) & (u > -9) & (u < 8) & (M.CZ >= 5.4) & (M.CZ < 6.0)
    vane = (np.abs(v) < 1.4 * np.clip((u + 4) / 6, 0, 1)) & (u > -4) & (u < 8) & (M.CZ >= 5.4) & (M.CZ < 5.9)
    M.paint(vane, WHITE)
    M.paint(quill, ["#f4f0e6"])
    M.paint(quill & (u < -7.5), ["#2a2420"])
    return M.done()


def bone_saw() -> BS.BA.Vol:
    # a surgeon's saw from his case: a broad steel blade with its teeth along the near edge and a stiff back along the
    # far one, and a handle of bone with an open grip, held on with brass rivets
    M = Model(36, 18, 6)
    blade = rect(M, 3, 26, 4.5, 13, 0, 0.8)
    flat(M, blade, ["#b4bac2", "#a8aeb6", "#bec4cc"], 0, 0.3)
    tooth = blade & (M.CY >= 12.0) & (((M.CX * 1.5).astype(int) % 2) == 1)
    M.a[blade & (M.CY >= 12.0) & ~tooth] = 0
    darken(M, tooth, 0.75)
    back = rect(M, 3, 26, 3.6, 5.2, 0, 1.8)
    flat(M, back, ["#4a4f57", "#555a62"], 1, 0.3)
    hd = ((M.CX - 29.4) / 4.4) ** 2 + ((M.CY - 8.4) / 5.4) ** 2 < 1
    hole = ((M.CX - 30.0) / 2.0) ** 2 + ((M.CY - 8.6) / 2.8) ** 2 < 1
    flat(M, hd & ~hole & (M.CZ < 2.0), BONE, 2, 0.3)
    darken(M, hd & ~hole & (M.CZ < 2.0) & (np.abs(((M.CX - 29.4) / 4.4) ** 2 + ((M.CY - 8.4) / 5.4) ** 2 - 0.85) < 0.1), 0.85)
    for y in (5.6, 11.2):
        M.paint((np.hypot(M.CX - 26.4, M.CY - y) < 0.7) & (M.CZ < 2.4), BRASS)
    return M.done()


def vanilla() -> BS.BA.Vol:
    # seven long vanilla pods, black and wrinkled, tied round the middle with raffia, their ends fanning out
    M = Model(22, 20, 5)
    for k in range(7):
        y0 = 10 + (k - 3) * 1.25
        t = (M.CX - 11) / 9.2
        fan = (k - 3) * 0.55 * t * t
        bow = 0.5 * (h3(k, 1, 1) - 0.5) * (1 - t * t)
        z = 0.9 if k % 2 == 0 else 1.6
        rad = 0.62 * np.sqrt(np.clip(1 - np.abs(t) ** 6, 0, 1)) + 0.12
        pod = (np.abs(t) < 1) & (np.hypot(M.CY - y0 - fan - bow, M.CZ - z) < rad)
        flat(M, pod, VANILLA, k, 0.45)
        M.paint(pod & (h3(M.IX, M.IY, M.IZ, k) < 0.18), ["#5a4030"])
    tie = (np.abs(M.CX - 11) < 0.9) & (M.CY > 5.4) & (M.CY < 14.6) & (M.CZ < 3.0) & (M.a[..., 3] > 0)
    M.paint(tie, RAFFIA)
    M.paint((np.abs(M.CX - 11.6 - (M.CY - 14) * 0.4) < 0.5) & (M.CY > 14) & (M.CY < 17) & (M.CZ < 0.6), RAFFIA)
    return M.done()


def dripstone() -> BS.BA.Vol:
    # a filter stone: a bowl of porous stone in a wooden stand, water in it, and a clay jar under it for what drips through
    M = Model(20, 20, 18)
    for x, y in ((4, 4), (16, 4), (4, 16), (16, 16)):
        M.paint((np.abs(M.CX - x) < 0.8) & (np.abs(M.CY - y) < 0.8) & (M.CZ < 11), DARKWOOD)
    rail = (M.CZ >= 9.4) & (M.CZ < 10.6) & (((np.abs(M.CX - 4) < 0.7) | (np.abs(M.CX - 16) < 0.7)) & (M.CY > 3.2) & (M.CY < 16.8) | ((np.abs(M.CY - 4) < 0.7) | (np.abs(M.CY - 16) < 0.7)) & (M.CX > 3.2) & (M.CX < 16.8))
    flat(M, rail, DARKWOOD, 1, 0.2)
    upright(M, 10, 10, 9.0, 16.0, 3.4, 7.4, STONE, seed=0, hollow=1.2, fill=BS.WATER, fill_at=14.6)
    darken(M, (np.hypot(M.CX - 10, M.CY - 10) > 3) & (M.CZ >= 9) & (M.CZ < 16) & (h3(M.IX, M.IY, M.IZ, 7) < 0.2), 0.82)
    upright(M, 10, 10, 0, 6.5, 2.6, 2.2, CLAY, seed=1, bulge=1.2, hollow=0.8)
    return M.done()


# --------------------------------------------------------------------------
# Elias Rook's: the fleet broker
# --------------------------------------------------------------------------
def ship_register() -> BS.BA.Vol:
    # a ship's papers: sheets folded in three, written close, tied with red tape and sealed
    M = Model(20, 20, 6)
    for k, (dx, dy, a) in enumerate(((0, 0, 0.1), (0.6, -0.4, -0.08), (0.2, 0.5, 0.02))):
        u, v = uv(M, 10 + dx, 10 + dy, a)
        m = (np.abs(u) < 7.4) & (np.abs(v) < 5.6) & (M.CZ >= k * 0.5) & (M.CZ < k * 0.5 + 0.5)
        flat(M, m, PARCH, k, 0.08)
        if k == 2:
            ln = m & ((v % 1.8) < 0.45) & (np.abs(v) < 4.6) & (np.abs(u) < 6.2 - 2 * h3(np.floor(v / 1.8).astype(int), 0, 0, 1))
            M.paint(ln, INKLINE)
            M.paint(m & ((np.abs(u - 2.5) < 0.3) | (np.abs(u + 2.5) < 0.3)), ["#cbbb8c"])
    tape = (np.abs(M.CY - 10.3) < 0.7) & (M.CX > 2.2) & (M.CX < 17.8) & (M.CZ >= 1.5) & (M.CZ < 2.0)
    M.paint(tape, ["#c0303a", "#b02a34"])
    seal(M, 10, 10.3, 2.0, 1.9)
    return M.done()


def letter_marque() -> BS.BA.Vol:
    # a commission on parchment, one end still rolled, a great red seal hanging from it on a ribbon
    M = Model(20, 20, 6)
    sheet = rect(M, 2, 15, 2.5, 17.5, 0, 0.5)
    flat(M, sheet, PARCH, 0, 0.08)
    lying(M, 14.5, 18.5, 10, 1.4, 1.5, PARCH, seed=1)
    M.a[(M.CX >= 14.5) & (M.CX < 18.5) & (np.abs(M.CY - 10) > 7.4)] = 0
    M.paint(rect(M, 14.5, 18.5, 2.5, 17.5, 0, 2.9) & (np.hypot(M.CY - 10, M.CZ - 1.4) <= 1.5), PARCH)
    darken(M, rect(M, 17.5, 18.5, 2.5, 17.5, 0, 3), 0.85)
    # a heading in large hand, then lines
    M.paint(rect(M, 4, 12.5, 4, 5.2, 0.5, 0.9), INKLINE)
    ln = sheet & ((M.CY % 1.6) < 0.4) & (M.CY > 6.6) & (M.CY < 13) & (M.CX > 3.4) & (M.CX < 13.4 - 2 * h3(np.floor(M.CY / 1.6).astype(int), 0, 0, 2))
    M.paint(ln, INKLINE)
    M.paint((np.abs(M.CX - 6) < 0.5) & (M.CY > 13.4) & (M.CY < 17.6) & (M.CZ < 1.0), RIBBON)
    seal(M, 6, 16, 0.5, 2.4)
    return M.done()


def porcelain() -> BS.BA.Vol:
    # a blue and white porcelain vase standing on its foot: a round body, a tall neck, flowers and bands painted in blue
    M = Model(20, 20, 22)
    t = M.CZ
    r = np.where(t < 1.4, 3.2, np.where(t < 12, 3.2 + 3.6 * np.sin(np.clip((t - 1.4) / 10.6, 0, 1) * np.pi * 0.82), np.where(t < 18, 2.2, 2.2 + (t - 18) * 0.9)))
    d = np.hypot(M.CX - 10, M.CY - 10)
    body = (d <= r) & (t >= 0) & (t < 20.4)
    body &= ~((d < r - 0.8) & (t > 19))
    _shade(M, body, 10, 10, 9, 6, WHITE, 0, 0.34)
    ang = np.arctan2(M.CY - 10, M.CX - 10)
    blue = body & (d > r - 0.9) & (((np.abs(t - 2.0) < 0.5) | (np.abs(t - 12.6) < 0.45) | (np.abs(t - 17.4) < 0.45) | (np.abs(t - 19.6) < 0.5))
                                   | ((t > 4) & (t < 11) & (np.sin(ang * 5 + t * 0.9) > 0.55))
                                   | ((t > 13.4) & (t < 16.8) & (np.sin(ang * 8) > 0.7)))
    lit = np.clip(((M.CX - 10) * -0.5 + (M.CY - 10) * -0.5 + (M.CZ - 9) * 0.7) / 6, -1, 1)
    rgb = np.array(hexc("#2c4a9a"), np.float32)[None, :] * (0.88 + 0.3 * lit[blue])[:, None]
    M.paint(blue, rgb)
    return M.done()


def rutter() -> BS.BA.Vol:
    # a small thick book bound in limp vellum, its ties hanging loose, a pair of brass dividers lying open on it
    M = Model(20, 20, 8)
    pages = rect(M, 4.2, 15.8, 3.6, 15.4, 0.6, 4.2)
    M.paint(pages, ["#e8dcbc", "#dccfae"])
    darken(M, pages & ((M.IZ % 2) == 0), 0.9)
    cover = (rect(M, 3.8, 16.4, 3.2, 15.8, 0, 0.6) | rect(M, 3.8, 16.4, 3.2, 15.8, 4.2, 4.9) | rect(M, 3.2, 4.2, 3.2, 15.8, 0, 4.9))
    flat(M, cover, ["#e2d6b0", "#d6c9a0", "#ece2c0"], 0, 0.22)
    for y in (7, 12):
        M.paint((np.abs(M.CY - y) < 0.4) & (M.CX > 16) & (M.CX < 18.6) & (M.CZ < 0.6), ["#6a4a2c"])
    # the dividers: two thin brass legs from a hinge
    for a in (-0.22, 0.22):
        rod(M, 6, 9.5, 6 + 10 * math.cos(a), 9.5 + 10 * math.sin(a), 5.4, 0.45, BRASS, amt=0.3)
    ball(M, 6, 9.5, 5.4, 1.0, BRASS)
    return M.done()


def ambergris() -> BS.BA.Vol:
    # a lump of ambergris: waxy and gray, rounded and pitted, marbled with paler streaks
    M = Model(20, 20, 10)
    m = np.zeros(M.CX.shape, bool)
    for k, (x, y, z, rx, ry, rz) in enumerate(((9, 10, 3.6, 6.5, 5.2, 3.6), (13.5, 8.5, 3.0, 4.0, 4.0, 3.0), (6, 12.5, 2.6, 3.4, 3.2, 2.6))):
        m |= ((M.CX - x) / rx) ** 2 + ((M.CY - y) / ry) ** 2 + ((M.CZ - z) / rz) ** 2 <= 1
    m &= M.CZ >= 0
    m &= h3(M.IX // 2, M.IY // 2, M.IZ // 2, 5) > 0.06
    _shade(M, m, 10, 10, 3, 6, AMBERGRIS, 0, 0.32)
    streak = m & (np.sin((M.CX + M.CY * 0.6) * 0.9 + M.CZ * 1.3) > 0.82)
    M.paint(streak, ["#c8c4b6", "#bdb9ab"])
    darken(M, m & (h3(M.IX, M.IY, M.IZ, 9) < 0.08), 0.7)
    return M.done()


def backstaff() -> BS.BA.Vol:
    # a backstaff of boxwood: the long staff, a great arc and a small one on it, and the brass vanes that sight along it
    M = Model(36, 18, 6)
    staff = rect(M, 2, 34, 8.4, 9.6, 0, 1.2)
    flat(M, staff, PEAR, 0, 0.2)
    for cx, R, a0, a1, w in ((32, 26, 2.85, 3.43, 1.1), (6, 7.5, -0.5, 0.5, 1.0)):
        d = np.hypot(M.CX - cx, M.CY - 9)
        a = np.arctan2(M.CY - 9, M.CX - cx)
        arc = (np.abs(d - R) < w) & (((a - a0) % (2 * np.pi)) < (a1 - a0)) & (M.CZ < 1.0)
        flat(M, arc, PEAR, 1, 0.2)
        M.paint(arc & (np.abs(d - R) < 0.35) & ((np.round(a * 40) % 2) == 0), INKLINE)
        # the arc's brace back to the staff
    for x0, y0, x1, y1 in ((8.6, 2.6, 13, 8.6), (8.6, 15.4, 13, 9.4)):
        rod(M, x0, y0, x1, y1, 0.6, 0.5, PEAR)
    for x, y in ((33.4, 9), (6.0 + 7.5 * math.cos(0.32), 9 + 7.5 * math.sin(0.32)), (32 - 26 * math.cos(0.15), 9 - 26 * math.sin(0.15))):
        M.paint((np.abs(M.CX - x) < 0.9) & (np.abs(M.CY - y) < 0.4) & (M.CZ < 3.2), BRASS)
    return M.done()


def jade_chess() -> BS.BA.Vol:
    # a chessboard of green and white jade squares on a red lacquer box, a few pieces standing on it and more beside
    M = Model(36, 18, 10)
    box = rect(M, 2, 18, 1, 17, 0, 2.0)
    flat(M, box, LACQUER, 0, 0.2)
    sq = rect(M, 2.8, 17.2, 1.8, 16.2, 2.0, 2.5)
    chk = ((np.floor((M.CX - 2.8) / 1.8) + np.floor((M.CY - 1.8) / 1.8)) % 2) == 0
    M.paint(sq & chk, JADE)
    M.paint(sq & ~chk, JADE_W)
    def piece(x, y, z0, col, tall, seed):
        upright(M, x, y, z0, z0 + 1.2, 1.2, 0.9, col, seed=seed)
        upright(M, x, y, z0 + 1.2, z0 + tall - 1, 0.6, 0.5, col, seed=seed)
        ball(M, x, y, z0 + tall - 0.6, 0.9, col, seed=seed)
    for k, (x, y, col, tall) in enumerate(((5.5, 4.5, JADE, 4.5), (9.1, 8.1, JADE_W, 5.5), (12.7, 11.7, JADE, 4.0), (14.5, 4.5, JADE_W, 4.0), (7.3, 13.5, JADE_W, 4.5))):
        piece(x, y, 2.5, col, tall, k)
    # the lid lying beside it, and pieces waiting in it
    lid = rect(M, 20, 34, 2, 16, 0, 1.4)
    flat(M, lid, LACQUER, 1, 0.2)
    M.paint(lid & (M.CZ >= 0.9) & ((np.abs(M.CX - 20.6) < 0.5) | (np.abs(M.CX - 33.4) < 0.5) | (np.abs(M.CY - 2.6) < 0.5) | (np.abs(M.CY - 15.4) < 0.5)), GILT)
    for k, (x, y, col) in enumerate(((23.5, 5, JADE), (27, 6, JADE_W), (30.5, 5.5, JADE), (24.5, 11.5, JADE_W), (29, 12, JADE))):
        piece(x, y, 1.4, col, 4.0, k + 5)
    return M.done()


# --------------------------------------------------------------------------
# Nessa Bell's: the crew recruiter
# --------------------------------------------------------------------------
def officer_sword() -> BS.BA.Vol:
    # a navy officer's sword out of its scabbard: a straight steel blade, a gilt hilt with its knuckle bow, the black
    # scabbard with gilt mounts lying beside it
    M = Model(52, 18, 6)
    bt = np.clip((M.CX - 4) / 34, 0, 1)
    blade = (M.CX >= 4) & (M.CX < 38) & (np.abs(M.CY - 6) < 1.1 - 0.6 * bt ** 3) & (M.CZ < 0.9)
    flat(M, blade, STEEL, 0, 0.3)
    M.paint(blade & (np.abs(M.CY - 6) < 0.25) & (M.CX > 8), ["#c4c9d0"])
    guard = rect(M, 37.5, 39.5, 3.2, 9.2, 0, 1.2)
    flat(M, guard, GILT, 1, 0.35)
    grip = (M.CX >= 39.5) & (M.CX < 46) & (np.abs(M.CY - 6) < 1.0) & (M.CZ < 1.8)
    flat(M, grip, ["#1e1c1c", "#2a2626"], 2, 0.3)
    M.paint(grip & (((M.CX * 2).astype(int) % 3) == 0), GILT)
    ball(M, 47, 6, 0.9, 1.4, GILT)
    # the knuckle bow, from the guard round to the pommel
    d = np.hypot((M.CX - 42.5) / 4.6, (M.CY - 6) / 3.4)
    bow = (np.abs(d - 1) < 0.14) & (M.CY > 6.2) & (M.CZ < 1.0)
    flat(M, bow, GILT, 3, 0.35)
    # the scabbard
    sc = (M.CX >= 6) & (M.CX < 38) & (np.abs(M.CY - 13.5) < 1.4 - 0.4 * np.clip((M.CX - 6) / 32, 0, 1) ** 2) & (M.CZ < 1.6)
    flat(M, sc, ["#1e1a18", "#262120"], 4, 0.3)
    M.paint(sc & ((M.CX < 8) | ((M.CX > 34.4) & (M.CX < 38)) | (np.abs(M.CX - 26) < 0.8)), GILT)
    return M.done()


def bosun_call() -> BS.BA.Vol:
    # a bosun's call in silver on navy cloth: the curved pipe, the ball at its end, the keel under, and its chain
    M = Model(20, 20, 7)
    cloth(M, 10, 10, 9.4, 8.2, NAVYCLOTH)
    t = np.clip((M.CX - 3) / 11, 0, 1)
    yc = 9 - 2.2 * np.sin(t * np.pi * 0.5)
    gun = (M.CX >= 3) & (M.CX < 14) & (np.hypot(M.CY - yc, M.CZ - 1.6) < 1.0 - 0.3 * t)
    _shade(M, gun, 8, 8, 1.6, 1.5, BS.SILVER, 0, 0.45)
    buoy = ball(M, 15, 6.4, 2.2, 2.2, BS.SILVER, 1, 0.5)
    M.a[buoy & (np.hypot(M.CX - 15, M.CY - 6.4) < 0.9) & (M.CZ > 3.6)] = [40, 44, 50, 255]
    keel = (np.abs(M.CY - yc - 1.4) < 0.5) & (M.CX > 4) & (M.CX < 13) & (M.CZ >= 0.6) & (M.CZ < 1.6)
    _shade(M, keel, 8, 9, 1, 1, BS.SILVER, 2, 0.4)
    M.paint((np.hypot(M.CX - 9, M.CY - 11.4) < 1.0) & (np.hypot(M.CX - 9, M.CY - 11.4) > 0.4) & (M.CZ < 2.0) & (M.CZ >= 0.6), BS.SILVER)
    for i in range(22):
        a = i / 22 * 2 * math.pi
        x, y = 10 + 5.8 * math.cos(a) * 1.15, 13 + 3.0 * math.sin(a)
        ring = (np.abs(np.hypot(M.CX - x, M.CY - y) - 0.55) < 0.3) & (M.CZ >= 0.6) & (M.CZ < 1.2)
        M.paint(ring, ["#bfc4cc", "#a8aeb6"])
    return M.done()


def ship_articles() -> BS.BA.Vol:
    # a crew's articles: a sheet of rules in a close hand, and below them rows of names and marks; an inkpot and quill
    M = Model(20, 20, 8)
    sheet = rect(M, 2, 15, 2, 18, 0, 0.5)
    flat(M, sheet, PARCH, 0, 0.08)
    ln = sheet & ((M.CY % 1.5) < 0.4) & (M.CY > 3) & (M.CY < 9.5) & (M.CX > 3.2) & (M.CX < 13.8 - 1.6 * h3(np.floor(M.CY / 1.5).astype(int), 0, 0, 3))
    M.paint(ln, INKLINE)
    # the names: short strokes in two columns, some only a cross
    for k in range(12):
        x, y = (3.6 if k % 2 == 0 else 9.2), 11 + (k // 2) * 1.2
        w = 1.2 if h3(k, 7, 7) < 0.3 else 2.5 + 1.5 * h3(k, 2, 2)
        M.paint(sheet & (M.CX > x) & (M.CX < x + w) & (np.abs(M.CY - y) < 0.3), ["#3a2e24"])
    upright(M, 17, 5, 0, 3.6, 2.2, 1.6, ["#2a2a30", "#32323a"], seed=0)
    M.paint((np.hypot(M.CX - 17, M.CY - 5) < 0.9) & (M.CZ >= 3.3) & (M.CZ < 3.7), ["#0e0e12"])
    rod(M, 17, 5, 13, 15, 3.6 - 0.0, 0.3, WHITE)
    u, v = uv(M, 15, 10, math.atan2(10, -4))
    M.paint((np.abs(v) < 0.9 * np.clip((u + 1) / 3, 0, 1)) & (u > -1) & (u < 5) & (np.abs(M.CZ - 3.4 + u * 0.05) < 0.3), WHITE)
    return M.done()


def tattoo_needles() -> BS.BA.Vol:
    # a cloth unrolled with the tattooer's bone needles in it, a pot of soot ink, and a rag
    M = Model(20, 20, 6)
    wrap = rect(M, 1.5, 18.5, 3, 17, 0, 0.6)
    flat(M, wrap, ["#6a5a44", "#5e503c"], 0, 0.12)
    M.paint(wrap & ((np.abs(M.CY - 4) < 0.5) | (np.abs(M.CY - 16) < 0.5)), ["#4a3e30"])
    for k, x in enumerate((3.4, 5.6, 7.8, 10.0)):
        n = (np.abs(M.CX - x) < 0.6) & (M.CY > 5) & (M.CY < 14) & (np.abs(M.CZ - 1.1) < 0.6)
        flat(M, n, BONE, k, 0.3)
        M.paint(n & (M.CY > 12.6), SOOT)
        M.paint((np.abs(M.CX - x) < 0.8) & (np.abs(M.CY - 7.5) < 0.4) & (M.CZ < 1.9) & (M.CZ > 0.5), ["#3a2e22"])
    upright(M, 15, 8.5, 0, 4.4, 2.6, 2.0, CLAY, seed=2, bulge=0.5, hollow=0.7, fill=SOOT, fill_at=3.8)
    rag = (np.hypot(M.CX - 15, M.CY - 14) < 2.6) & (M.CZ < 1.2 + 0.6 * h3(M.IX // 2, M.IY // 2, 0, 1)) & (M.CZ >= 0.6)
    flat(M, rag, ["#a89880", "#988870"], 3, 0.2)
    darken(M, rag & (h3(M.IX, M.IY, 0, 6) < 0.35), 0.6)
    return M.done()


def bone_dice() -> BS.BA.Vol:
    # a leather dice cup standing, and two bone dice thrown before it, their pips black
    M = Model(20, 20, 12)
    upright(M, 7, 8, 0, 10, 3.6, 4.2, LEATHER, seed=0, hollow=0.8, bands=(0.6, 9.4), band=["#3a2416"])
    M.paint((np.hypot(M.CX - 7, M.CY - 8) < 3.4) & (M.CZ >= 1.0) & (M.CZ < 1.6), ["#2a1a10"])
    for k, (x, y, a) in enumerate(((14, 13, 0.3), (9.5, 15.5, -0.5))):
        u, v = uv(M, x, y, a)
        cube = (np.abs(u) < 1.8) & (np.abs(v) < 1.8) & (M.CZ < 3.6)
        flat(M, cube, BONE, k, 0.3)
        darken(M, cube & ((np.abs(u) > 1.4) & (np.abs(v) > 1.4)), 0.85)
        top = cube & (M.CZ >= 3.1)
        pips = [(0, 0)] if k == 0 else [(-0.9, -0.9), (0.9, 0.9), (0.9, -0.9), (-0.9, 0.9)]
        for pu, pv in pips:
            M.paint(top & (np.hypot(u - pu, v - pv) < 0.45), SOOT)
        side = cube & (np.abs(v + 1.6) < 0.25) & (M.CZ < 3.1)
        M.paint(side & (np.hypot(u - 0.8, M.CZ - 1.0) < 0.45), SOOT)
        M.paint(side & (np.hypot(u + 0.8, M.CZ - 2.4) < 0.45), SOOT)
    return M.done()


def recruiting_drum() -> BS.BA.Vol:
    # a garrison drum: the shell painted blue, red hoops, the cords laced in a zigzag between them, and its two sticks
    M = Model(36, 36, 20)
    cx, cy, R = 18, 18, 12.5
    d = np.hypot(M.CX - cx, M.CY - cy)
    ang = np.arctan2(M.CY - cy, M.CX - cx)
    shell = (d <= R - 0.5) & (M.CZ >= 1.8) & (M.CZ < 13.2)
    _shade(M, shell, cx, cy, 7, R, DRUM_BODY, 0, 0.3)
    for z0 in (0, 13.2):
        hoop = (d <= R) & (d > R - 2.2) & (M.CZ >= z0) & (M.CZ < z0 + 1.8)
        _shade(M, hoop, cx, cy, z0 + 1, R, DRUM_HOOP, 1, 0.3)
    head = (d <= R - 2.2) & (M.CZ >= 14.0) & (M.CZ < 14.8)
    _shade(M, head, cx, cy, 14, R, SKIN, 2, 0.2)
    # the cords: a zigzag round the shell between the hoops
    n = 10
    zt = (M.CZ - 1.8) / 11.4
    zig = np.abs(((ang / (2 * np.pi) * n + 0.5) % 1.0) * 2 - 1)
    cord = shell & (d > R - 1.3) & (np.abs(zig - zt) < 0.09)
    M.paint(cord, ["#e8dcbc", "#d8ccaa"])
    # a painted crest, a gold star on the side toward us
    M.paint(shell & (d > R - 1.3) & (np.hypot(ang - 2.2, (M.CZ - 7.5) / 6) < 0.22) & ~cord, GILT)
    for k, (a, y) in enumerate(((0.3, 16), (-0.25, 21))):
        rod(M, 9, y, 9 + 16 * math.cos(a), y + 16 * math.sin(a), 15.6, 0.6, PEAR, seed=k)
        ball(M, 9 + 16 * math.cos(a), y + 16 * math.sin(a), 15.6, 1.0, PEAR, seed=k)
    return M.done()


# --------------------------------------------------------------------------
# Old Tom's: the fence
# --------------------------------------------------------------------------
def crucifix() -> BS.BA.Vol:
    # a gold crucifix on dark velvet, a red stone at each arm's end and a great one where they cross
    M = Model(20, 20, 5)
    cloth(M, 10, 10, 9.2, 9.4, VELVET)
    cross = ((np.abs(M.CX - 10) < 1.3) & (M.CY > 2) & (M.CY < 18)) | ((np.abs(M.CY - 7.4) < 1.3) & (M.CX > 4) & (M.CX < 16))
    cross &= (M.CZ >= 0.6) & (M.CZ < 1.8)
    _shade(M, cross, 10, 9, 1.2, 8, GILT, 0, 0.35)
    darken(M, cross & ((np.abs(M.CX - 10) > 0.9) & (np.abs(M.CY - 7.4) > 0.9)), 0.86)
    for k, (x, y, r) in enumerate(((10, 7.4, 1.4), (10, 3.2, 0.8), (10, 16.6, 0.8), (5.2, 7.4, 0.8), (14.8, 7.4, 0.8))):
        ball(M, x, y, 1.9, r, ["#b01828", "#c42232", "#d83040"], k, 0.5)
    return M.done()


def black_pearl() -> BS.BA.Vol:
    # an oyster shell lying open, rough outside and pearly within, and in it one great black pearl
    M = Model(20, 20, 8)
    for k, (cy, flip) in enumerate(((11.5, 0), (5.0, 1))):
        e = ((M.CX - 10) / 7.4) ** 2 + ((M.CY - cy) / (5.0 if not flip else 3.6)) ** 2
        cup = (e < 1) & (M.CZ < 1.6 + 1.6 * (1 - e))
        inner = cup & (M.CZ > 0.9 + 1.4 * (1 - e)) & (e < 0.8)
        flat(M, cup & ~inner, SHELL, k, 0.3)
        M.paint(inner, NACRE)
        darken(M, cup & ~inner & (np.sin(np.sqrt(e) * 18) > 0.6), 0.82)
    ball(M, 10, 11.5, 3.4, 2.4, BLACKPEARL, 0, 0.6)
    M.paint((np.hypot(M.CX - 9.2, M.CY - 10.7) < 0.55) & (M.CZ > 5.0), ["#9a94ac"])
    return M.done()


def narwhal_tusk() -> BS.BA.Vol:
    # a narwhal's tusk lying along its length: ivory, twisted in a long left-hand spiral, tapering to a point
    M = Model(52, 18, 8)
    t = np.clip((M.CX - 2) / 48, 0, 1)
    r = 2.9 - 2.4 * t
    d = np.hypot(M.CY - 9, M.CZ - 2.9)
    body = (M.CX >= 2) & (M.CX < 50) & (d <= r)
    _shade(M, body, 26, 9, 2.9, 3, IVORY, 0, 0.35)
    ang = np.arctan2(M.CZ - 2.9, M.CY - 9)
    groove = body & (np.sin(ang - M.CX * 0.55) > 0.55) & (d > r - 0.8)
    darken(M, groove, 0.78)
    M.paint(body & (M.CX < 3.2), ["#c8b890", "#bca880"])
    return M.done()


def snuffbox() -> BS.BA.Vol:
    # a merchant's gold snuffbox, oval, its lid engraved round the edge and with his initials
    M = Model(20, 20, 6)
    e = ((M.CX - 10) / 7.2) ** 2 + ((M.CY - 10) / 5.2) ** 2
    box = (e < 1) & (M.CZ < 2.6)
    _shade(M, box, 10, 10, 1.3, 7, GILT, 0, 0.35)
    lid = (e < 1.04) & (M.CZ >= 2.6) & (M.CZ < 3.6)
    _shade(M, lid, 10, 10, 3, 7, GILT, 1, 0.4)
    darken(M, lid & (np.abs(e - 0.78) < 0.06), 0.72)
    darken(M, box & (M.CZ >= 2.2), 0.7)
    # the initials: two letters of strokes in the middle
    for x0 in (7.6, 10.6):
        strokes = (np.abs(M.CX - x0) < 0.3) | (np.abs(M.CX - x0 - 1.6) < 0.3) | ((np.abs(M.CY - 10) < 0.3) & (M.CX > x0) & (M.CX < x0 + 1.6))
        darken(M, lid & strokes & (np.abs(M.CY - 10) < 1.6) & (M.CX > x0 - 0.4) & (M.CX < x0 + 2.0), 0.7)
    M.paint((np.abs(M.CX - 17.2) < 0.5) & (np.abs(M.CY - 10) < 0.9) & (M.CZ >= 2.0) & (M.CZ < 3.4), GILT)
    return M.done()


def governor_seal() -> BS.BA.Vol:
    # the governor's silver seal standing on its face, a turned handle, beside a stick of red wax and an impression in it
    M = Model(20, 20, 13)
    upright(M, 7, 8, 0, 1.6, 3.6, 3.4, BS.SILVER, seed=0)
    upright(M, 7, 8, 1.6, 8.0, 1.6, 1.1, BS.SILVER, seed=1, bands=(3.2, 6.2), band=["#9aa0a8"])
    ball(M, 7, 8, 9.4, 2.0, BS.SILVER, 2, 0.5)
    seal(M, 14, 14, 0, 3.2)
    darken(M, (np.hypot(M.CX - 14, M.CY - 14) < 1.6) & (M.CZ < 1.2) & (((M.IX + M.IY) % 3) == 0), 0.7)
    stick = rod(M, 3, 15.5, 10, 17.5, 0.8, 0.8, WAX, amt=0.3)
    M.paint(stick & (M.CX < 3.8), ["#2a1a14"])
    return M.done()


def signet_ring() -> BS.BA.Vol:
    # a gold signet ring lying on a scrap of dark cloth, its flat oval face cut with a crest
    M = Model(20, 20, 6)
    cloth(M, 10, 10, 8.4, 8.0, ["#2a2a34", "#24242e"])
    rr = np.hypot(M.CX - 10, M.CY - 11)
    band = (np.hypot(rr - 4.2, M.CZ - 1.4) < 0.95)
    _shade(M, band, 10, 11, 1.4, 5, GILT, 0, 0.4)
    face = (((M.CX - 10) / 2.9) ** 2 + ((M.CY - 6.4) / 2.3) ** 2 < 1) & (M.CZ >= 0.6) & (M.CZ < 2.8)
    _shade(M, face, 10, 6.4, 1.8, 3, GILT, 1, 0.4)
    top = face & (M.CZ >= 2.2)
    crest = top & ((np.abs(M.CX - 10) < 0.3) | ((np.abs(M.CY - 6.0) < 0.3) & (np.abs(M.CX - 10) < 1.4)) | (np.abs(np.hypot(M.CX - 10, M.CY - 6.6) - 1.7) < 0.25))
    darken(M, crest, 0.68)
    return M.done()


RARES = {
    "gun_mold": gun_mold, "fine_gunlock": fine_gunlock, "half_model": half_model, "caulking_irons": caulking_irons,
    "oak_knee": oak_knee, "foundry_drawings": foundry_drawings, "ship_bottle": ship_bottle,
    "fever_bark": fever_bark, "saffron": saffron, "purser_ledger": purser_ledger, "bone_saw": bone_saw,
    "vanilla": vanilla, "dripstone": dripstone,
    "ship_register": ship_register, "letter_marque": letter_marque, "porcelain": porcelain, "rutter": rutter,
    "ambergris": ambergris, "backstaff": backstaff, "jade_chess": jade_chess,
    "officer_sword": officer_sword, "bosun_call": bosun_call, "ship_articles": ship_articles,
    "tattoo_needles": tattoo_needles, "bone_dice": bone_dice, "recruiting_drum": recruiting_drum,
    "crucifix": crucifix, "black_pearl": black_pearl, "narwhal_tusk": narwhal_tusk, "snuffbox": snuffbox,
    "governor_seal": governor_seal, "signet_ring": signet_ring,
}
BS.ITEMS.update(RARES)

if __name__ == "__main__":
    import sys
    # with no --only, build just the rare finds: the supplies have tools/build_supplies.py
    if "--only" not in sys.argv:
        sys.argv += ["--only", ",".join(RARES)]
    BS.main()
