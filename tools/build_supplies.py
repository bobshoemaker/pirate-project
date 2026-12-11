#!/usr/bin/env python3
"""Sprite stacks for the supplies a ship takes on a voyage: round shot, chain
shot, grapeshot and planks for repairs, each in three sizes of stock.

Built the way tools/build_assets.py builds the ships: a voxel volume per
object in the same timber and iron palette, written out as a strip of
top-down slices (ground slice first) with a matching strip of normals, so the
game lights them in the same flat steps as everything else at sea.

    python3 tools/build_supplies.py [out_dir]     # default assets/supplies
    python3 tools/build_supplies.py --icons       # bake the inventory icons from them

Writes <name>.png, <name>_n.png and manifest.json. --icons reads those back and
bakes one inventory icon for each, assets/inventory/<name>.png: the stack drawn
at a fixed turn with the game's five flat light steps and a dark outline, the
way it looks at sea. Needs Pillow and NumPy.
"""
from __future__ import annotations

import importlib.util
import json
import math
import sys
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent.parent
spec = importlib.util.spec_from_file_location("build_assets", ROOT / "tools/build_assets.py")
BA = importlib.util.module_from_spec(spec)
spec.loader.exec_module(BA)
hexc, PLANK, RAW, DARK = BA.hexc, BA.PLANK, BA.RAW, BA.DARK

IRON = ["#464a53", "#4e525c", "#3f434b"]          # cast shot, a little lighter than the guns
RUST = ["#6b4a32", "#5a3f2c"]
CHAIN = ["#6d727c", "#585d67"]
CANVAS = ["#c4ab7c", "#b89f70", "#ccb486"]         # the grape bag, the same cloth as the sails, tarred and worn
CORD = ["#7a5a36", "#6a4c2c"]
ROPE = ["#a8875a", "#94744a"]


def h3(x, y, z, s=0):
    """A stable 0..1 hash of integer coordinates (numpy arrays or ints)."""
    x, y, z = (np.asarray(v, np.int64) for v in (x, y, z))
    h = (x * 73856093) ^ (y * 19349663) ^ (z * 83492791) ^ (s * 2654435761)
    h = (h ^ (h >> 13)) * 1274126177
    return ((h >> 8) & 1023).astype(np.float32) / 1023.0


class Model:
    """A voxel volume, x across, y along, z up, filled by masks over the whole grid."""

    def __init__(self, W, L, H):
        self.W, self.L, self.H = W, L, H
        self.a = np.zeros((H, L, W, 4), np.uint8)
        self.Z, self.Y, self.X = np.indices((H, L, W)).astype(np.float32)

    def paint(self, mask, col):
        """col: one '#hex', a list of them picked per voxel by hash, or an (N,3) array for the mask's voxels."""
        n = int(mask.sum())
        if not n:
            return
        if isinstance(col, str):
            rgb = np.tile(np.array(hexc(col), np.float32), (n, 1))
        elif isinstance(col, list):
            pal = np.array([hexc(c) for c in col], np.float32)
            idx = (h3(self.X[mask], self.Y[mask], self.Z[mask]) * len(col)).astype(int) % len(col)
            rgb = pal[idx]
        else:
            rgb = col
        self.a[mask, :3] = np.clip(rgb, 0, 255).astype(np.uint8)
        self.a[mask, 3] = 255

    def ball(self, cx, cy, cz, r, seed=0):
        """A cast iron ball, each one its own shade, with a fleck or two of rust."""
        m = (self.X - cx) ** 2 + (self.Y - cy) ** 2 + (self.Z - cz) ** 2 <= r * r
        base = np.array(hexc(IRON[seed % 3]), np.float32)
        n = h3(self.X[m], self.Y[m], self.Z[m], seed)
        rgb = base[None, :] * (0.92 + 0.14 * n[:, None])
        rust = h3(self.X[m], self.Y[m], self.Z[m], seed + 7) < 0.025
        rgb[rust] = np.array(hexc(RUST[seed % 2]), np.float32)
        self.paint(m, rgb)

    def board(self, x0, y0, z0, length, width, thick, ang=0.0, seed=0, pal=PLANK, ends=True):
        """A sawn plank lying flat: grain along its length, a darker seam at its edges, end grain pale."""
        ca, sa = math.cos(ang), math.sin(ang)
        dx, dy = self.X + 0.5 - x0, self.Y + 0.5 - y0
        u, v = dx * ca + dy * sa, -dx * sa + dy * ca           # along and across the board
        m = (u >= 0) & (u < length) & (np.abs(v) < width / 2) & (self.Z >= z0) & (self.Z < z0 + thick)
        if not m.any():
            return
        base = np.array(hexc(pal[seed % len(pal)]), np.float32)
        um, vm = u[m], v[m]
        grain = h3(np.zeros_like(um), np.floor(vm * 2), self.Z[m], seed)           # streaks run the board's length
        knot = h3(np.floor(um / 3), np.floor(vm), np.zeros_like(um), seed + 3) < 0.04
        f = 0.9 + 0.16 * grain
        f[np.abs(vm) > width / 2 - 0.9] *= 0.86
        f[knot] *= 0.72
        rgb = base[None, :] * f[:, None]
        if ends:
            end = (um < 1) | (um >= length - 1)
            rgb[end] = np.array(hexc(RAW[seed % 2]), np.float32) * (0.95 + 0.08 * grain[end, None])
        self.paint(m, rgb)

    def box(self, x0, x1, y0, y1, z0, z1, col):
        m = (self.X >= x0) & (self.X <= x1) & (self.Y >= y0) & (self.Y <= y1) & (self.Z >= z0) & (self.Z <= z1)
        self.paint(m, col)

    def crate(self, x0, x1, y0, y1, h, seed=0, floor=True):
        """An open crate: boarded sides with dark corner posts, boards along x on the walls."""
        X, Y, Z = self.X, self.Y, self.Z
        inside = (X >= x0) & (X <= x1) & (Y >= y0) & (Y <= y1)
        wall = inside & ((X == x0) | (X == x1) | (Y == y0) | (Y == y1)) & (Z >= 0) & (Z <= h)
        if floor:
            wall |= inside & (Z == 0)
        course = (Z // 2).astype(int)
        shade = 0.9 + 0.16 * h3(course, np.where((X == x0) | (X == x1), X, Y) // 9, seed)
        base = np.array(hexc(PLANK[0]), np.float32)
        rgb = base[None, :] * shade[wall][:, None]
        seam = (Z[wall] % 2 == 1) & (Z[wall] < h)
        rgb[seam] *= 0.82
        self.paint(wall, rgb)
        post = inside & (((X == x0) | (X == x1)) & ((Y == y0) | (Y == y1))) & (Z <= h + 1)
        self.paint(post, DARK)
        rim = wall & (Z == h)
        self.paint(rim, PLANK[1])

    def lashing(self, x, y0, y1, zlo, zhi, w=1.0):
        """A rope band round a bundle, across y at x, from zlo up to zhi."""
        X, Y, Z = self.X, self.Y, self.Z
        band = (np.abs(X - x) <= w) & (Y >= y0) & (Y <= y1) & (Z >= zlo) & (Z <= zhi)
        shell = band & ((Y <= y0 + 0) | (Y >= y1 - 0) | (Z >= zhi) | (Z <= zlo))
        twist = ((X + Y + Z) % 3 == 0)
        self.paint(shell & twist, ROPE[1])
        self.paint(shell & ~twist, ROPE[0])

    def done(self):
        """Trim empty sky, keep the ground slice, and leave a voxel of air round the sides."""
        occ = self.a[..., 3] > 0
        zs = np.nonzero(occ.any(axis=(1, 2)))[0]
        ys = np.nonzero(occ.any(axis=(0, 2)))[0]
        xs = np.nonzero(occ.any(axis=(0, 1)))[0]
        a = self.a[: zs.max() + 1, max(0, ys.min() - 1): ys.max() + 2, max(0, xs.min() - 1): xs.max() + 2]
        v = BA.Vol(a.shape[2], a.shape[1], a.shape[0])
        v.a = np.ascontiguousarray(a)
        v.t = np.zeros(a.shape[:3] + (2,), np.uint8)
        return v


# --------------------------------------------------------------------------
# Round shot: piled as gunners pile it, each course nesting in the one below
# --------------------------------------------------------------------------
R_SHOT = 3.0
STEP = 2 * R_SHOT + 0.6          # centre to centre in a course
RISE = STEP / math.sqrt(2)       # one course up in a square pyramid


def pyramid(M: Model, ox, oy, n, z0, seed=0):
    k = 0
    for level in range(n):
        side = n - level
        off = level * STEP / 2
        for j in range(side):
            for i in range(side):
                M.ball(ox + off + i * STEP, oy + off + j * STEP, z0 + R_SHOT + level * RISE, R_SHOT, seed + k)
                k += 1


def round_shot(tier: int) -> BA.Vol:
    if tier == 1:
        # four balls in a little pile, small enough for one cell at the size everything is drawn: three in a cluster
        # and one sat in their saddle
        M = Model(30, 30, 16)
        c = [(10, 10), (10 + STEP, 10), (10 + STEP / 2, 10 + STEP * 0.87)]
        for i, (x, y) in enumerate(c):
            M.ball(x, y, R_SHOT, R_SHOT, i)
        M.ball(10 + STEP / 2, 10 + STEP * 0.29, R_SHOT + RISE * 1.15, R_SHOT, 5)
        return M.done()
    n = 3 if tier == 2 else 4
    size = int(n * STEP + 10)
    M = Model(size, size, int(n * RISE + 12))
    # a low shot tray of plank, the balls stacked inside it
    lo, hi = 1, int(n * STEP + 4)
    M.crate(lo, hi, lo, hi, 2 if tier == 2 else 3, seed=tier)
    pyramid(M, lo + 2 + R_SHOT, lo + 2 + R_SHOT, n, 1, seed=tier * 10)
    if tier == 3:
        # rope handles at the tray's ends
        for y in (lo + n * STEP / 2 - 1, lo + n * STEP / 2 + 3):
            M.box(lo - 1, lo - 1, y, y, 2, 3, ROPE[0]); M.box(hi + 1, hi + 1, y, y, 2, 3, ROPE[0])
    return M.done()


# --------------------------------------------------------------------------
# Chain shot: two balls joined by a short length of chain, for cutting rigging
# --------------------------------------------------------------------------
R_CHAIN = 3.0
CHAIN_LEN = 17.0


def chain_shot(M: Model, cx, cy, z, ang, seed=0, sag=0.0, lift=0.0, bow=1.5):
    """One chain shot lying at angle ang about (cx, cy). The chain between the balls lies
    slack, bowed out sideways by bow, sagging by sag; lift raises one end (resting on another)."""
    ca, sa = math.cos(ang), math.sin(ang)
    half = CHAIN_LEN / 2
    for i, d in enumerate((-1, 1)):
        M.ball(cx + ca * half * d, cy + sa * half * d, z + R_CHAIN + (lift if d > 0 else 0), R_CHAIN, seed + i)
    # the chain: links one after another, alternately light and dark so each reads
    n = 40
    for k in range(n + 1):
        t = k / n
        u = (t - 0.5) * CHAIN_LEN
        side = bow * math.sin(math.pi * t)
        x, y = cx + ca * u - sa * side, cy + sa * u + ca * side
        zz = z + 1.3 + lift * t + (R_CHAIN - 1.3) * (abs(t - 0.5) * 2) ** 3 - sag * math.sin(math.pi * t)
        link = int(t * CHAIN_LEN / 2.2)
        col = CHAIN[link % 2]
        m = (M.X - x) ** 2 + (M.Y - y) ** 2 <= 0.85 + (0.4 if link % 2 else 0)
        m &= np.abs(M.Z - zz) <= (0.6 if link % 2 else 1.1)
        m &= M.a[..., 3] == 0
        M.paint(m, col)


def chain_shots(tier: int) -> BA.Vol:
    if tier == 1:
        # a pair, side by side
        M = Model(30, 24, 10)
        chain_shot(M, 14, 8, 0, 0.0, seed=1, bow=1.5)
        chain_shot(M, 15, 16, 0, 0.0, seed=3, bow=-1.5)
        return M.done()
    if tier == 2:
        # five: three side by side, two laid across them
        M = Model(34, 34, 16)
        for i, y in enumerate((9, 17, 25)):
            chain_shot(M, 16 + (i % 2), y, 0, 0.0, seed=i * 2, bow=1.2 * (1 - 2 * (i % 2)))
        chain_shot(M, 11, 17, 5.5, math.pi / 2, seed=9, sag=1.5, bow=1.0)
        chain_shot(M, 22, 17, 5.5, math.pi / 2, seed=11, sag=1.5, bow=-1.0)
        return M.done()
    # a crate of them, heaped above the rim, and one hung over the side
    M = Model(46, 40, 22)
    M.crate(3, 40, 3, 34, 7, seed=4)
    for i, y in enumerate((10, 18.5, 27)):
        chain_shot(M, 21.5, y, 1, 0.0, seed=i * 4, bow=1.2 * (1 - 2 * (i % 2)))
    for i, x in enumerate((13, 21.5, 30)):
        chain_shot(M, x, 18.5, 7, math.pi / 2, seed=20 + i, sag=1.5, bow=1.0 - i)
    chain_shot(M, 21.5, 18.5, 13, 0.15, seed=30, sag=1.0)
    # over the rim: the chain over the edge, the ball hanging outside
    M.ball(43.5, 22, 4, R_CHAIN, 33)
    for k, z in enumerate((6, 7, 8, 9)):
        M.box(42 if z < 8 else 41, 42 if z < 8 else 41, 22, 22, z, z, CHAIN[k % 2])
    return M.done()


# --------------------------------------------------------------------------
# Grapeshot: a stand of grape, small balls round a spindle on a wooden base,
# sewn up in canvas and quilted with cord so the balls stand out like grapes
# --------------------------------------------------------------------------

def grape_stand(M: Model, cx, cy, z0, seed=0, lying=False):
    if lying:
        return grape_lying(M, cx, cy, z0, seed)
    base_r, body_r, rb, h = 4.2, 3.4, 1.9, 10
    disc = ((M.X - cx) ** 2 + (M.Y - cy) ** 2 <= base_r ** 2) & (M.Z >= z0) & (M.Z <= z0 + 1)
    M.paint(disc, PLANK[seed % 2])
    M.paint(disc & (M.Z == z0 + 1) & ((M.X - cx) ** 2 + (M.Y - cy) ** 2 > (base_r - 1) ** 2), DARK)
    # the balls, in courses of six round the spindle, each course turned a little
    canvas = np.array(hexc(CANVAS[seed % 3]), np.float32)
    courses = int((h - 2) // (rb * 1.6)) + 1
    for c in range(courses):
        zc = z0 + 2 + rb + c * rb * 1.6
        top = c == courses - 1
        for k in range(5 if top else 6):
            a = k * math.tau / (5 if top else 6) + c * 0.5 + seed
            rr = body_r - rb + 0.7 if not top else body_r - rb
            bx, by = cx + math.cos(a) * rr, cy + math.sin(a) * rr
            m = (M.X - bx) ** 2 + (M.Y - by) ** 2 + (M.Z - zc) ** 2 <= rb * rb
            f = 0.9 + 0.14 * h3(M.X[m], M.Y[m], M.Z[m], seed)
            M.paint(m, canvas[None, :] * f[:, None])
    core = ((M.X - cx) ** 2 + (M.Y - cy) ** 2 <= (body_r - 1.2) ** 2) & (M.Z >= z0 + 2) & (M.Z <= z0 + h - 1)
    M.paint(core, [CANVAS[1]])
    # the cord quilting: a spiral each way over the bag
    occ = M.a[..., 3] > 0
    rel = np.arctan2(M.Y - cy, M.X - cx)
    near = ((M.X - cx) ** 2 + (M.Y - cy) ** 2 <= (body_r + 1.2) ** 2) & (M.Z >= z0 + 2) & (M.Z <= z0 + h) & occ & ~disc
    tz = (M.Z - z0) * 0.75
    cord = near & ((np.abs(((rel * 3 / math.pi + tz) % 2) - 1) < 0.16) | (np.abs(((rel * 3 / math.pi - tz) % 2) - 1) < 0.16))
    M.paint(cord, CORD)
    # a spindle head and the tie at the top
    M.box(cx - 0.5, cx + 0.5, cy - 0.5, cy + 0.5, z0 + h - 1, z0 + h + 1, PLANK[2])
    M.box(cx, cx, cy, cy, z0 + h + 2, z0 + h + 2, CORD[0])


def grape_lying(M: Model, cx, cy, z0, seed):
    """A stand fallen on its side, base towards -x: drawn by building it upright in a scratch model and laying it down."""
    S = Model(12, 12, 16)
    grape_stand(S, 6, 6, 0, seed)
    occ = S.a[..., 3] > 0
    zz, yy, xx = np.nonzero(occ)
    for z, y, x in zip(zz, yy, xx):
        nx, ny, nz = cx - 6 + z, cy - 6 + y, z0 + (x - 2)
        if 0 <= nx < M.W and 0 <= ny < M.L and 0 <= nz < M.H:
            M.a[int(nz), int(ny), int(nx)] = S.a[z, y, x]


def grapeshot(tier: int) -> BA.Vol:
    if tier == 1:
        M = Model(14, 14, 16)
        grape_stand(M, 7, 7, 0, seed=1)
        return M.done()
    if tier == 2:
        M = Model(26, 24, 16)
        for i, (x, y) in enumerate([(7, 7), (16, 7), (11.5, 15)]):
            grape_stand(M, x + 1, y + 1, 0, seed=i)
        return M.done()
    # a pallet of six in two rows, and one more laid on its side in front
    M = Model(38, 32, 18)
    for i in range(5):
        M.board(2, 3 + i * 5.2, 0, 33, 5, 1, 0, seed=i)
    for x in (5, 18, 31):
        M.box(x, x + 1, 3, 26, 1, 1, PLANK[2])
    for i, (x, y) in enumerate([(8, 9), (17.5, 9), (27, 9), (8, 18.5), (17.5, 18.5), (27, 18.5)]):
        grape_stand(M, x, y, 2, seed=i + 3)
    grape_lying(M, 12, 27, 0, 12)
    return M.done()


# --------------------------------------------------------------------------
# Planks: sawn timber for the carpenter to patch shot holes with
# --------------------------------------------------------------------------

def planks(tier: int) -> BA.Vol:
    if tier == 1:
        # three boards thrown down, one across the others
        M = Model(34, 22, 8)
        M.board(2, 7, 0, 28, 5, 2, 0, seed=0)
        M.board(3, 13, 0, 26, 5, 2, 0.04, seed=1)
        M.board(4, 18, 2, 27, 5, 2, -0.35, seed=2)
        return M.done()
    if tier == 2:
        # a neat stack: two wide, four courses, with stickers between courses to keep them dry
        M = Model(38, 16, 14)
        z = 0
        for c in range(4):
            for j in range(2):
                M.board(2 + (c % 2), 4 + j * 5.2, z, 32, 5, 2, 0, seed=c * 2 + j)
            z += 2
            if c < 3:
                for x in (6, 18, 30):
                    M.box(x, x + 1, 1, 13, z, z, PLANK[2])
                z += 1
        return M.done()
    # a big bundle, three wide and five deep, lashed with rope at either end, on bearers
    M = Model(46, 22, 20)
    for x in (6, 36):
        M.box(x, x + 2, 1, 20, 0, 1, DARK)
    z = 2
    for c in range(5):
        for j in range(3):
            M.board(2 + (j + c) % 2, 3.5 + j * 5.2, z, 40, 5, 2, 0, seed=c * 3 + j)
        z += 2
    for x in (10, 32):
        M.lashing(x, 0, 19, 1, z, 0.7)
    return M.done()


ITEMS = {
    **{f"round_shot_{t}": (lambda t=t: round_shot(t)) for t in (1, 2, 3)},
    **{f"chain_shot_{t}": (lambda t=t: chain_shots(t)) for t in (1, 2, 3)},
    **{f"grapeshot_{t}": (lambda t=t: grapeshot(t)) for t in (1, 2, 3)},
    **{f"planks_{t}": (lambda t=t: planks(t)) for t in (1, 2, 3)},
}


SQUASH = 0.75                      # the camera's pitch, as at sea
LIGHT = (-0.6, -0.8)               # the sun, from the upper left
INK = (24, 30, 42, 255)            # the outline round everything at sea
SHADOW = (14, 22, 30, 92)          # what the stack throws on the boards under it, down and to the right


def bake_icon(col: np.ndarray, nrm: np.ndarray, w: int, h: int, n: int, deg: float):
    """One stack (strips of n slices, each w x h) seen as the camera sees it at sea but square on, turned deg degrees
    (0: as it lies in the strips, its top and its front face to the viewer; 90: a quarter turn), lit in the game's five
    flat steps, outlined, over the shadow it throws down and to the right. Every pixel is one voxel, as in the strips.
    Returns the picture cropped to what is drawn, the depth in pixels of its foot (the ground it stands on), and the
    box [left, top, width, height] of the thing itself within the picture, without its shadow."""
    from PIL import Image
    diag = int(math.ceil(math.hypot(w, h))) + 4
    cw, ch = diag + n + 6, int(math.ceil(diag * SQUASH)) + n + 8
    obj = np.zeros((ch, cw, 4), np.uint8)
    shadow = np.zeros((ch, cw), bool)
    r = math.radians(deg); ca, sa = math.cos(r), math.sin(r)
    lx, ly = LIGHT[0] * ca + LIGHT[1] * sa, -LIGHT[0] * sa + LIGHT[1] * ca
    cx, base = diag // 2 + 3, ch - int(math.ceil(diag * SQUASH / 2)) - n // 3 - 4
    Y, X = np.indices((ch, cw)).astype(np.float32)

    def sample(z, lift):
        dy = (Y - (base - lift)) / SQUASH; dx = X - cx
        sx = np.rint(dx * ca + dy * sa + (w - 1) / 2).astype(int)
        sy = np.rint(-dx * sa + dy * ca + (h - 1) / 2).astype(int)
        ok = (sx >= 0) & (sx < w) & (sy >= 0) & (sy < h)
        sxc, syc = np.clip(sx, 0, w - 1), np.clip(sy, 0, h - 1)
        return ok & (col[syc, z * w + sxc, 3] > 0), syc, z * w + sxc

    for z in range(n):                                  # the shadow: each slice laid on the boards, pushed from the light
        ok, _, _ = sample(z, 0)
        sh = np.roll(np.roll(ok, int(round(z * 0.25)) + 1, 0), int(round(z * 0.55)) + 1, 1)
        shadow |= sh
    for z in range(n):
        ok, syc, sxc = sample(z, z)
        c = col[syc, sxc].astype(np.float32); m = nrm[syc, sxc].astype(np.float32) / 127.5 - 1
        m /= np.maximum(np.linalg.norm(m, axis=-1, keepdims=True), 1e-6)
        d = (m[..., 0] * lx + m[..., 1] * ly) * 0.66 + m[..., 2] * 0.75
        k = np.select([d > 0.86, d > 0.5, d > 0.12, d > -0.25], [1.14, 1.05, 0.95, 0.85], 0.75)
        band = np.select([d > 0.86, d > 0.5, d > 0.12, d > -0.25], [0, 1, 2, 3], 4)
        tint = np.array([[1.04, 1.02, 0.95], [1, 1, 1], [1, 1, 1], [0.95, 0.96, 1.04], [0.91, 0.93, 1.07]])[band]
        k = k * (0.74 + 0.26 * min(1, z / 4))
        rgb = np.clip(c[..., :3] * k[..., None] * tint, 0, 255)
        obj[ok, :3] = rgb[ok].astype(np.uint8); obj[ok, 3] = 255
    solid = obj[..., 3] > 0
    ring = np.zeros_like(solid)
    for ddx, ddy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
        ring |= np.roll(np.roll(solid, ddy, 0), ddx, 1)
    obj[ring & ~solid] = INK
    out = np.zeros_like(obj)
    out[shadow] = SHADOW
    drawn = obj[..., 3] > 0
    out[drawn] = obj[drawn]
    img = Image.fromarray(out, "RGBA")
    deep = (h if abs(ca) > abs(sa) else w) * SQUASH + 2
    box = img.getbbox()
    ob = Image.fromarray(obj, "RGBA").getbbox()                 # the thing itself, without its shadow
    own = [ob[0] - box[0], ob[1] - box[1], ob[2] - ob[0], ob[3] - ob[1]]
    return img.crop(box), int(math.ceil(deep)), own


def icons():
    """Two views of each for the inventory: as stowed, and turned a quarter (<name>-turned.png), with
    assets/inventory/views.js giving each view's size and the depth of its foot, so the inventory can stand it in
    its cells."""
    from PIL import Image
    src, dest = ROOT / "assets/supplies", ROOT / "assets/inventory"
    man = json.loads((src / "manifest.json").read_text())
    views = {}
    for name, e in man.items():
        col = np.array(Image.open(src / e["file"]).convert("RGBA"))
        nrm = np.array(Image.open(src / e["normals"]).convert("RGBA"))
        views[name] = {}
        for key, deg, file in (("flat", 0, name), ("turned", 90, name + "-turned")):
            img, foot, own = bake_icon(col, nrm, e["w"], e["h"], e["count"], deg)
            img.save(dest / f"{file}.png")
            views[name][key] = [img.width, img.height, foot, *own]
        print(f"{name}: {views[name]}")
    (dest / "views.js").write_text(
        "// Made by tools/build_supplies.py --icons: for each item drawn square on, as stowed (flat) and turned a quarter\n"
        "// (turned), in pixels of its picture: [width, height, depth of its foot, and the box of the thing itself without\n"
        "// its shadow: left, top, width, height].\n"
        "export default " + json.dumps(views, indent=1) + ";\n")


def main():
    if "--icons" in sys.argv:
        return icons()
    out = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "assets/supplies"
    out.mkdir(parents=True, exist_ok=True)
    manifest = {}
    for name, make in ITEMS.items():
        vol = make()
        vol.strip().save(out / f"{name}.png")
        BA.normals_strip(vol).save(out / f"{name}_n.png")
        manifest[name] = {"file": f"{name}.png", "normals": f"{name}_n.png", "w": vol.W, "h": vol.L, "count": vol.H}
        print(f"{name}: {vol.W}x{vol.L}x{vol.H}")
    (out / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n")


if __name__ == "__main__":
    main()
