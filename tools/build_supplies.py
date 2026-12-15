#!/usr/bin/env python3
"""Sprite stacks for the supplies a ship takes on a voyage: round shot, chain
shot and grapeshot in lots of one cell, and planks for repairs in three sizes;
and the plunder she brings home, coin in piles of a cell each, counted out in stacks,
more of them as they fill.

Built the way tools/build_assets.py builds the ships: a voxel volume per
object in the same timber and iron palette, written out as a strip of
top-down slices (ground slice first) with a matching strip of normals, so the
game lights them in the same flat steps as everything else at sea.

    python3 tools/build_supplies.py [out_dir]     # default assets/supplies
    python3 tools/build_supplies.py --icons       # bake the inventory icons from them
    python3 tools/build_supplies.py --only rum,silver [--icons]   # just these, keeping the rest as they are

Each is drawn in units and modeled RES (2) voxels to a unit, twice as fine as the ships' art pixels, so balls come out
round, chain links and grape cords show, and boards have a grain; res in the manifest says so. Writes <name>.png,
<name>_n.png and manifest.json. --icons reads those back and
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
LEAD = ["#6c7078", "#5f636b", "#777b83"]           # swivel balls: small, cast in lead, duller and bluer than iron


def h3(x, y, z, s=0):
    """A stable 0..1 hash of integer coordinates (numpy arrays or ints)."""
    x, y, z = (np.asarray(v, np.int64) for v in (x, y, z))
    h = (x * 73856093) ^ (y * 19349663) ^ (z * 83492791) ^ (s * 2654435761)
    h = (h ^ (h >> 13)) * 1274126177
    return ((h >> 8) & 1023).astype(np.float32) / 1023.0


RES = 2                            # voxels to a unit of the drawings below: each thing is modeled RES times finer


class Model:
    """A voxel volume, x across, y along, z up, filled by masks over the whole grid. The drawing is in units, each RES
    voxels on a side: X, Y, Z are where each voxel starts, in units (voxel k of unit n starts at n + k / RES), and
    IX, IY, IZ its index, for texture that should be as fine as the voxels."""

    def __init__(self, W, L, H):
        self.W, self.L, self.H = W * RES, L * RES, H * RES
        self.a = np.zeros((self.H, self.L, self.W, 4), np.uint8)
        self.IZ, self.IY, self.IX = np.indices((self.H, self.L, self.W))
        self.Z, self.Y, self.X = (v.astype(np.float32) / RES for v in (self.IZ, self.IY, self.IX))
        # the voxel's middle, offset so that a round thing drawn about (cx, cy, cz) sits where it did at one voxel a unit
        self.CX, self.CY, self.CZ = (v + 0.5 / RES - 0.5 for v in (self.X, self.Y, self.Z))

    def cell(self, v):
        """The unit a coordinate lies in, for walls and seams one unit thick."""
        return np.floor(v)

    def paint(self, mask, col):
        """col: one '#hex', a list of them picked per voxel by hash, or an (N,3) array for the mask's voxels."""
        n = int(mask.sum())
        if not n:
            return
        if isinstance(col, str):
            rgb = np.tile(np.array(hexc(col), np.float32), (n, 1))
        elif isinstance(col, list):
            pal = np.array([hexc(c) for c in col], np.float32)
            idx = (h3(self.IX[mask], self.IY[mask], self.IZ[mask]) * len(col)).astype(int) % len(col)
            rgb = pal[idx]
        else:
            rgb = col
        self.a[mask, :3] = np.clip(rgb, 0, 255).astype(np.uint8)
        self.a[mask, 3] = 255

    def ball(self, cx, cy, cz, r, seed=0):
        """A cast iron ball, each one its own shade, with a fleck or two of rust."""
        m = (self.CX - cx) ** 2 + (self.CY - cy) ** 2 + (self.CZ - cz) ** 2 <= r * r
        base = np.array(hexc(IRON[seed % 3]), np.float32)
        n = h3(self.IX[m], self.IY[m], self.IZ[m], seed)
        rgb = base[None, :] * (0.95 + 0.07 * n[:, None])
        rust = h3(self.IX[m] // 2, self.IY[m] // 2, self.IZ[m] // 2, seed + 7) < 0.03
        rgb[rust] = np.array(hexc(RUST[seed % 2]), np.float32)
        self.paint(m, rgb)

    def board(self, x0, y0, z0, length, width, thick, ang=0.0, seed=0, pal=PLANK, ends=True):
        """A sawn plank lying flat: grain along its length, a darker seam at its edges, end grain pale."""
        ca, sa = math.cos(ang), math.sin(ang)
        dx, dy = self.X + 0.5 / RES - x0, self.Y + 0.5 / RES - y0
        u, v = dx * ca + dy * sa, -dx * sa + dy * ca           # along and across the board
        m = (u >= 0) & (u < length) & (np.abs(v) < width / 2) & (self.Z >= z0) & (self.Z < z0 + thick)
        if not m.any():
            return
        base = np.array(hexc(pal[seed % len(pal)]), np.float32)
        um, vm = u[m], v[m]
        # streaks run the board's length, a voxel wide, broken now and then along it
        grain = h3(np.floor(um / 7), np.floor(vm * RES * 1.5), self.IZ[m], seed)
        knot = (np.floor(um / 3) % 5 == seed % 5) & (np.abs(vm - (h3(seed, 1, 2) - 0.5) * (width - 2)) < 0.6)
        f = 0.9 + 0.16 * grain
        f[np.abs(vm) > width / 2 - 0.6] *= 0.84
        f[knot] *= 0.7
        f[self.Z[m] < z0 + 1 / RES] *= 0.82                     # its underside: a dark line between courses
        rgb = base[None, :] * f[:, None]
        if ends:
            end = (um < 0.5) | (um >= length - 0.5)
            rgb[end] = np.array(hexc(RAW[seed % 2]), np.float32) * (0.95 + 0.08 * grain[end, None])
        self.paint(m, rgb)

    def box(self, x0, x1, y0, y1, z0, z1, col):
        """The units x0..x1, y0..y1, z0..z1, ends included."""
        m = (self.X >= x0) & (self.X < x1 + 1) & (self.Y >= y0) & (self.Y < y1 + 1) & (self.Z >= z0) & (self.Z < z1 + 1)
        self.paint(m, col)

    def crate(self, x0, x1, y0, y1, h, seed=0, floor=True):
        """An open crate: boarded sides with dark corner posts, boards along x on the walls."""
        X, Y, Z = self.cell(self.X), self.cell(self.Y), self.cell(self.Z)
        inside = (X >= x0) & (X <= x1) & (Y >= y0) & (Y <= y1)
        wall = inside & ((X == x0) | (X == x1) | (Y == y0) | (Y == y1)) & (Z >= 0) & (Z <= h)
        if floor:
            wall |= inside & (Z == 0)
        course = (Z // 2).astype(int)
        shade = 0.9 + 0.16 * h3(course, np.where((X == x0) | (X == x1), X, Y) // 9, seed)
        grain = h3(self.IX, self.IY, self.IZ // 2, seed + 5)[wall]
        base = np.array(hexc(PLANK[0]), np.float32)
        rgb = base[None, :] * (shade[wall] * (0.95 + 0.08 * grain))[:, None]
        seam = (self.Z[wall] % 2 >= 2 - 1 / RES) & (Z[wall] < h)          # the top voxel of each board, darker
        rgb[seam] *= 0.8
        self.paint(wall, rgb)
        post = inside & (((X == x0) | (X == x1)) & ((Y == y0) | (Y == y1))) & (Z <= h + 1)
        self.paint(post, DARK)
        rim = wall & (Z == h)
        self.paint(rim, PLANK[1])
        # a nail head in each board near each corner post
        nail = wall & ~rim & ((self.Z % 2) >= 0.5) & ((self.Z % 2) < 0.5 + 1 / RES) & (
            ((np.abs(self.X - x0 - 1.25) < 0.5 / RES) | (np.abs(self.X - x1 + 0.25) < 0.5 / RES)) & ((Y == y0) | (Y == y1))
            | ((np.abs(self.Y - y0 - 1.25) < 0.5 / RES) | (np.abs(self.Y - y1 + 0.25) < 0.5 / RES)) & ((X == x0) | (X == x1)))
        self.paint(nail, "#2a2622")

    def lashing(self, x, y0, y1, zlo, zhi, w=1.0):
        """A rope band round a bundle, across y at x, from zlo up to zhi."""
        X, Y, Z = self.CX, self.cell(self.Y), self.cell(self.Z)
        band = (np.abs(X - x) <= w) & (Y >= y0) & (Y <= y1) & (Z >= zlo) & (Z <= zhi)
        shell = band & ((Y <= y0 + 0) | (Y >= y1 - 0) | (Z >= zhi) | (Z <= zlo))
        twist = (self.IX + self.IY + self.IZ) % 4 < 2          # the strands, laid diagonally a voxel or two wide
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


def chain_shot(M: Model, cx, cy, z, ang, seed=0, sag=0.0, lift=0.0, bow=1.5, length=CHAIN_LEN):
    """One chain shot lying at angle ang about (cx, cy). The chain between the balls lies
    slack, bowed out sideways by bow, sagging by sag; lift raises one end (resting on another)."""
    ca, sa = math.cos(ang), math.sin(ang)
    CHAIN_LEN = length
    half = CHAIN_LEN / 2
    for i, d in enumerate((-1, 1)):
        M.ball(cx + ca * half * d, cy + sa * half * d, z + R_CHAIN + (lift if d > 0 else 0), R_CHAIN, seed + i)
    # the chain: links one after another, alternately light and dark so each reads
    n = 40 * RES
    for k in range(n + 1):
        t = k / n
        u = (t - 0.5) * CHAIN_LEN
        side = bow * math.sin(math.pi * t)
        x, y = cx + ca * u - sa * side, cy + sa * u + ca * side
        zz = z + 1.3 + lift * t + (R_CHAIN - 1.3) * (abs(t - 0.5) * 2) ** 3 - sag * math.sin(math.pi * t)
        phase = t * CHAIN_LEN / 2.2
        link, part = int(phase), phase % 1
        col = CHAIN[link % 2]
        pinch = 0.45 if part < 0.18 or part > 0.82 else 1.0            # narrow where one link passes through the next
        m = (M.CX - x) ** 2 + (M.CY - y) ** 2 <= (0.55 + (0.45 if link % 2 else 0)) * pinch
        m &= np.abs(M.CZ - zz) <= (0.5 if link % 2 else 0.95) * (0.7 if pinch < 1 else 1)
        m &= M.a[..., 3] == 0
        M.paint(m, col)


def chain_shots(tier: int) -> BA.Vol:
    if tier == 1:
        # a pair crossed, the second lying over the first, small enough for one cell like a pile of round shot
        M = Model(24, 24, 14)
        chain_shot(M, 12, 12, 0, math.pi / 4, seed=1, bow=1.2, length=12.0)
        chain_shot(M, 12, 12, 2.2, -math.pi / 4, seed=3, sag=-0.6, bow=-1.2, length=12.0)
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
    for k in range(5 * RES):
        z = 6 + k / RES
        x = 42 if z < 8 else 41.5 if z < 9 else 41
        M.paint((np.abs(M.CX - x) < 0.6) & (np.abs(M.CY - 22) < 0.6) & (M.Z >= z) & (M.Z < z + 1 / RES), CHAIN[(k // 2) % 2])
    return M.done()


# --------------------------------------------------------------------------
# Grapeshot: a stand of grape, small balls round a spindle on a wooden base,
# sewn up in canvas and quilted with cord so the balls stand out like grapes
# --------------------------------------------------------------------------

def grape_stand(M: Model, cx, cy, z0, seed=0, lying=False):
    if lying:
        return grape_lying(M, cx, cy, z0, seed)
    base_r, body_r, rb, h = 4.2, 3.5, 2.05, 10
    r2 = (M.CX - cx) ** 2 + (M.CY - cy) ** 2
    disc = (r2 <= base_r ** 2) & (M.Z >= z0) & (M.Z < z0 + 2)
    M.paint(disc, PLANK[seed % 2])
    M.paint(disc & (M.Z >= z0 + 1.5) & (r2 > (base_r - 0.6) ** 2), DARK)
    # the balls, in three courses of six round the spindle, one above another so the cords can run up between them
    canvas = np.array(hexc(CANVAS[seed % 3]), np.float32)
    courses, gap = 3, 2.75
    zs = [z0 + 2 + rb + c * gap for c in range(courses)]
    turn = seed * 0.7
    for c, zc in enumerate(zs):
        for k in range(6):
            a = k * math.tau / 6 + turn
            rr = body_r - rb + 0.9
            bx, by = cx + math.cos(a) * rr, cy + math.sin(a) * rr
            d2 = (M.CX - bx) ** 2 + (M.CY - by) ** 2 + (M.CZ - zc) ** 2
            m = (d2 <= rb * rb) & (M.a[..., 3] == 0)
            # each ball shows through the canvas: lighter at its crown, darker where it meets its neighbors
            f = 1.12 - 0.3 * np.sqrt(d2[m]) / rb + 0.04 * h3(M.IX[m], M.IY[m], M.IZ[m], seed)
            M.paint(m, canvas[None, :] * f[:, None])
    top = zs[-1] + rb * 0.6
    core = (r2 <= (body_r - 0.6) ** 2) & (M.Z >= z0 + 2) & (M.CZ <= top)
    M.paint(core & (M.a[..., 3] == 0), canvas * 0.62)
    # the cord: a ring between each course and round the top and foot, and six cords up between the columns of balls
    occ = M.a[..., 3] > 0
    rel = np.arctan2(M.CY - cy, M.CX - cx)
    bag = occ & ~disc & (M.Z >= z0 + 2) & (r2 >= (body_r - 1.4) ** 2)
    rings = [z0 + 2.15] + [zc + gap / 2 for zc in zs[:-1]] + [top - 0.2]
    ring = np.zeros_like(bag)
    for zr in rings:
        ring |= np.abs(M.CZ - zr) < 0.5 / RES + 0.01
    upright = np.abs(((rel - turn - math.tau / 12) % (math.tau / 6)) - math.tau / 12) > math.tau / 12 - 0.09
    M.paint(bag & (ring | upright) & (M.CZ <= top + 0.3), ["#5e4428", "#523a22"])
    # a spindle head and the tie at the top
    head = (r2 <= 0.8) & (M.Z >= z0 + h - 1) & (M.Z < z0 + h + 2)
    M.paint(head, PLANK[2])
    M.paint((r2 <= 0.35) & (M.Z >= z0 + h + 2) & (M.Z < z0 + h + 2.5), CORD[0])


def grape_lying(M: Model, cx, cy, z0, seed):
    """A stand fallen on its side, base towards -x: drawn by building it upright in a scratch model and laying it down."""
    S = Model(12, 12, 16)
    grape_stand(S, 6, 6, 0, seed)
    occ = S.a[..., 3] > 0
    zz, yy, xx = np.nonzero(occ)
    ox, oy, oz = round((cx - 6) * RES), round((cy - 6) * RES), round((z0 - 2) * RES)
    for z, y, x in zip(zz, yy, xx):
        nx, ny, nz = ox + z, oy + y, oz + x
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
# Swivel shot: a little open box heaped with small lead balls, the charges for
# the swivel guns on the rail (they fire nothing else)
# --------------------------------------------------------------------------

def swivel_shot() -> BA.Vol:
    M = Model(16, 16, 11)
    M.crate(2, 13, 2, 13, 4, seed=3)
    # the balls: a course of nine packed in the box, four nested on them and one on top, each shaded round (lit from
    # the upper left) so it reads as a ball, and each its own shade of lead
    r, step, k = 1.45, 2.95, 0
    course = [(4.6 + i * step, 4.6 + j * step, 1 + r) for j in range(3) for i in range(3)]
    course += [(4.6 + step / 2 + i * step, 4.6 + step / 2 + j * step, 1 + r + 2.0) for j in range(2) for i in range(2)]
    course += [(4.6 + step, 4.6 + step, 1 + r + 4.0)]
    for x, y, z in course:
        d2 = (M.CX - x) ** 2 + (M.CY - y) ** 2 + (M.CZ - z) ** 2
        m = (d2 <= r * r) & (M.a[..., 3] == 0)
        lit = ((M.CX[m] - x) * -0.5 + (M.CY[m] - y) * -0.5 + (M.CZ[m] - z) * 0.7) / r
        f = 0.86 + 0.22 * lit + 0.05 * h3(M.IX[m], M.IY[m], M.IZ[m], k)
        M.paint(m, np.array(hexc(LEAD[k % 3]), np.float32)[None, :] * f[:, None])
        k += 1
    return M.done()


# --------------------------------------------------------------------------
# Mortar shells: four hollow iron shells filled with powder, each with a brass
# fuse plug and a twist of fuse, bedded in straw in an open crate (the mortar
# fires nothing else)
# --------------------------------------------------------------------------
SHELL = ["#2c2f35", "#33363d", "#272a30"]            # darker and smoother than shot: blacked against the damp
STRAW = ["#c9a95a", "#b8964a", "#d6b96c"]
BRASS = ["#b8893a", "#a07432"]


def mortar_shells() -> BA.Vol:
    M = Model(20, 20, 14)
    M.crate(1, 18, 1, 18, 4, seed=5)
    # straw bedding, ragged on top
    X, Y, Z = M.cell(M.X), M.cell(M.Y), M.cell(M.Z)
    inside = (X >= 2) & (X <= 17) & (Y >= 2) & (Y <= 17) & (M.a[..., 3] == 0)
    tuft = h3(M.IX, M.IY, 0, 11)
    straw = inside & (M.Z >= 1) & (M.Z < 2.2 + 1.2 * tuft)
    for i, c in enumerate(STRAW):
        M.paint(straw & (h3(M.IX, M.IY, M.IZ, 12) * 3 // 1 == i), c)
    r, k = 3.4, 0
    for x, y in [(5.6, 5.6), (13.4, 5.8), (5.8, 13.4), (13.6, 13.6)]:
        z = 1.2 + r
        d2 = (M.CX - x) ** 2 + (M.CY - y) ** 2 + (M.CZ - z) ** 2
        m = d2 <= r * r
        lit = ((M.CX[m] - x) * -0.5 + (M.CY[m] - y) * -0.5 + (M.CZ[m] - z) * 0.7) / r
        f = 0.84 + 0.26 * lit + 0.04 * h3(M.IX[m], M.IY[m], M.IZ[m], k)
        M.paint(m, np.array(hexc(SHELL[k % 3]), np.float32)[None, :] * f[:, None])
        # the fuse plug on top, and the fuse standing out of it
        plug = ((M.CX - x) ** 2 + (M.CY - y) ** 2 <= 1.1 ** 2) & (M.CZ >= z + r - 0.6) & (M.CZ < z + r + 0.6)
        M.paint(plug, BRASS[k % 2])
        fuse = (np.abs(M.CX - x - 0.3) < 0.3) & (np.abs(M.CY - y) < 0.3) & (M.CZ >= z + r + 0.5) & (M.CZ < z + r + 1.6)
        M.paint(fuse, CORD[0])
        k += 1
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


# --------------------------------------------------------------------------
# Coin: pieces of eight and doubloons in heaps, each coin a thin disc dropped on
# the pile so it comes to rest on whatever is under it, with a stack or two of
# counted coin beside the bigger heaps
# --------------------------------------------------------------------------
COIN_GOLD = ["#f0c550", "#e3b23e", "#f7d466", "#d9a634"]
COIN_SILVER = ["#d6d9de", "#c4c8cf"]
COIN_RIM = 0.62                    # the milled edge, darker than the face
R_COIN = 2.3


def _coin(M: Model, H, X2, Y2, x, y, z, r, base):
    """One coin lying flat at voxel height z, centred (x, y): a rim darker than its face, the face lit from the upper
    left, a struck mark in the middle."""
    d2 = (X2 - x) ** 2 + (Y2 - y) ** 2
    disc = d2 <= r * r
    d = np.sqrt(d2[disc])
    lit = 1.04 - 0.1 * ((X2[disc] - x) + (Y2[disc] - y)) / r          # brighter toward the sun
    f = np.where(d > r - 0.6, COIN_RIM, lit)
    f = np.where((np.abs(X2[disc] - x) < 0.5) & (np.abs(Y2[disc] - y) < 0.5), 0.8, f)
    layer = np.zeros(M.a.shape[:3], bool)
    layer[z][disc] = True
    M.paint(layer, np.clip(base[None, :] * f[:, None], 0, 255))
    H[disc] = np.maximum(H[disc], z + 1)


def coin_heap(M: Model, cx, cy, sx, sy, top, seed=0, tries=6000):
    """Coins poured into a heap round (cx, cy), sx by sy units at its foot and top units high in the middle: each
    dropped at random comes to rest on the highest thing under it, and is kept only if that leaves it within the
    heap's dome, so the heap fills up from the boards to a rounded top with coins lying every way over it. One in
    eight is silver."""
    rng = np.random.default_rng(seed)
    yy, xx = np.indices((M.L, M.W))
    X2, Y2 = (xx + 0.5) / RES, (yy + 0.5) / RES
    H = getattr(M, "heights", None)
    if H is None:
        H = M.heights = np.zeros((M.L, M.W), np.int32)
    for k in range(tries):
        a, t = rng.uniform(0, math.tau), math.sqrt(rng.uniform(0, 1))
        x, y = cx + math.cos(a) * t * sx, cy + math.sin(a) * t * sy
        dome = top * max(0.0, 1 - t * t) ** 0.6
        r = R_COIN * rng.uniform(0.9, 1.1)
        disc = (X2 - x) ** 2 + (Y2 - y) ** 2 <= r * r
        if not disc.any():
            continue
        z = int(H[disc].max())
        if z / RES > dome + 0.25 or z >= M.H:
            continue
        pal = COIN_SILVER if rng.random() < 1 / 8 else COIN_GOLD
        _coin(M, H, X2, Y2, x, y, z, r, np.array(hexc(pal[k % len(pal)]), np.float32) * rng.uniform(0.95, 1.05))


def coin_stack(M: Model, cx, cy, h, seed=0):
    """A column of h coins counted out on the boards, each a little off the one below."""
    rng = np.random.default_rng(seed + 99)
    yy, xx = np.indices((M.L, M.W))
    X2, Y2 = (xx + 0.5) / RES, (yy + 0.5) / RES
    H = M.heights
    z = int(H[((X2 - cx) ** 2 + (Y2 - cy) ** 2) <= R_COIN ** 2].max())
    for k in range(h):
        if z + k >= M.H:
            break
        x, y = cx + rng.uniform(-0.3, 0.3), cy + rng.uniform(-0.3, 0.3)
        _coin(M, H, X2, Y2, x, y, z + k, R_COIN, np.array(hexc(COIN_GOLD[seed % len(COIN_GOLD)]), np.float32) * rng.uniform(0.94, 1.06))


def coin_scatter(M: Model, cx, cy, sx, sy, n, seed=0, below=1):
    """n loose coins dropped round (cx, cy), sx by sy units: each lies where it falls, if that is no higher than below
    voxels (on the boards, or on another loose coin), else it is dropped again; one in six is silver."""
    rng = np.random.default_rng(seed + 7)
    yy, xx = np.indices((M.L, M.W))
    X2, Y2 = (xx + 0.5) / RES, (yy + 0.5) / RES
    H = M.heights
    put = 0
    for _ in range(n * 40):
        if put >= n:
            break
        a, t = rng.uniform(0, math.tau), math.sqrt(rng.uniform(0, 1))
        x, y = cx + math.cos(a) * t * sx, cy + math.sin(a) * t * sy
        disc = (X2 - x) ** 2 + (Y2 - y) ** 2 <= R_COIN ** 2
        z = int(H[disc].max())
        if z > below:
            continue
        pal = COIN_SILVER if rng.random() < 1 / 6 else COIN_GOLD
        _coin(M, H, X2, Y2, x, y, z, R_COIN, np.array(hexc(pal[put % len(pal)]), np.float32) * rng.uniform(0.95, 1.05))
        put += 1


# Each look of a pile of coin: its height in units, and its stacks of counted coin, (x, y, coins), in rough rows, with
# a few loose coins about them (and, in the fullest, a heap in the middle not yet counted), so it is counted out but
# not too neatly
COIN_PILES = {
    1: (4, [(5.6, 6.4, 4), (11.0, 8.2, 2)], 4, 0),
    2: (6, [(4.4, 4.8, 6), (9.6, 4.2, 8), (14.0, 6.0, 5), (5.6, 10.4, 7), (10.8, 9.8, 8), (8.6, 14.6, 4)], 5, 0),
    3: (8, [(3.6, 3.8, 9), (8.6, 3.4, 11), (13.6, 4.0, 8), (3.2, 8.8, 10), (13.8, 9.0, 12), (4.0, 13.8, 7),
            (9.0, 13.6, 10), (13.6, 14.0, 6)], 3, 3.2),
}


def gold(tier: int) -> BA.Vol:
    """A pile of coin, one cell of the hold whatever is in it (src/sim/inventory.js COIN_PILE): a couple of short stacks
    while it is a third full or less, more to two thirds, and above that stacks all round a heap."""
    h, stacks, loose, heap = COIN_PILES[tier]
    M = Model(17, 17, h)
    M.heights = np.zeros((M.L, M.W), np.int32)
    for i, (x, y, n) in enumerate(stacks):
        coin_stack(M, x, y, n, seed=tier * 10 + i)
    if heap:
        coin_heap(M, 8.6, 8.8, 3.4, 3.4, heap, seed=tier, tries=1500)      # what is not yet counted, heaped in the middle
    coin_scatter(M, 8.5, 8.5, 8.0, 8.0, loose, seed=tier)
    return M.done()


# --------------------------------------------------------------------------
# Stores for a fight: fire buckets, a bolt of canvas, a surgeon's chest, a spare
# spar, a grog ration and smoke pots (consumables in src/sim/inventory.js)
# --------------------------------------------------------------------------
LEATHER = ["#5e3b22", "#6a4428", "#553420"]
TAR = "#2a2420"
WATER = ["#3f6f8a", "#4a7d98"]
SAILCLOTH = ["#d8c49a", "#cdb88c", "#e0cea6"]
CLAY = ["#a65a3a", "#b4663f", "#985033"]
STAVE = ["#8a6238", "#7a5530", "#94693c"]
HOOP = ["#3c3f46", "#474a52"]
TIN = ["#a7adb5", "#959ba4"]
LINT = ["#ece6d6", "#ddd6c4"]
GLASS = ["#3d6b4a", "#47795a"]
TALLOW = ["#e8dcb4", "#ddd0a4", "#efe4c0"]         # hard white fat, a little yellowed
POWDER = ["#4a3424", "#3c2a1d", "#52392a"]         # a powder keg's staves, tarred dark
COPPER = ["#b0683a", "#c47a46"]                    # its hoops: copper, so no iron strikes a spark
SPAR = ["#c9a36a", "#bb955e", "#d2ad76"]


def _shade(M, m, cx, cy, cz, r, col, seed=0, amt=0.24):
    """Paint mask m in col, lit from the upper left as the balls are, round (cx, cy, cz)."""
    lit = ((M.CX[m] - cx) * -0.5 + (M.CY[m] - cy) * -0.5 + (M.CZ[m] - cz) * 0.7) / max(r, 1e-3)
    base = np.array(hexc(col[seed % len(col)] if isinstance(col, list) else col), np.float32)
    f = 0.88 + amt * np.clip(lit, -1, 1) + 0.05 * h3(M.IX[m], M.IY[m], M.IZ[m], seed)
    M.paint(m, base[None, :] * f[:, None])


def upright(M, cx, cy, z0, z1, r0, r1, col, seed=0, hollow=0.0, fill=None, fill_at=None, bands=(), band=HOOP, bulge=0.0):
    """A round thing standing up: radius r0 at its foot, r1 at its top (a bucket widens, a cask bulges by bulge in the
    middle). hollow: the wall's thickness, the rest open at the top (and filled to fill_at with fill). bands: heights
    of hoops round it."""
    t = np.clip((M.CZ - z0) / max(1e-3, z1 - z0), 0, 1)
    r = r0 + (r1 - r0) * t + bulge * np.sin(np.pi * t)
    d = np.hypot(M.CX - cx, M.CY - cy)
    body = (d <= r) & (M.CZ >= z0) & (M.CZ < z1)
    if hollow:
        inner = body & (d < r - hollow) & (M.CZ >= z0 + 1)
        if fill is not None:
            M.paint(inner & (M.CZ < fill_at), fill)
        body &= ~inner
    _shade(M, body, cx, cy, (z0 + z1) / 2, max(r0, r1), col, seed)
    for zb in bands:
        ring = body & (np.abs(M.CZ - zb) < 0.6) & (d > r - 1.2)
        M.paint(ring, band[seed % len(band)])


def lying(M, x0, x1, cy, cz, r, col, seed=0, ends=None, taper=0.0):
    """A round thing lying along x from x0 to x1, radius r (less taper toward x1); ends: colors for the end grain."""
    t = np.clip((M.CX - x0) / max(1e-3, x1 - x0), 0, 1)
    rr = r - taper * t
    d = np.hypot(M.CY - cy, M.CZ - cz)
    body = (d <= rr) & (M.CX >= x0) & (M.CX < x1)
    _shade(M, body, (x0 + x1) / 2, cy, cz, r, col, seed)
    if ends:
        for xe in (x0, x1):
            end = body & (np.abs(M.CX - xe) < 0.75)
            ring = np.floor(d[end] * 1.2).astype(int) % 2
            rgb = np.array([hexc(ends[k % len(ends)]) for k in ring], np.float32)
            M.paint(end, rgb)
    return body


def fire_buckets() -> BA.Vol:
    # two leather buckets standing, tarred black at the rims, one full of water, and a third tipped over beside them
    M = Model(26, 26, 16)
    upright(M, 8, 9, 0, 11, 3.6, 4.6, LEATHER, seed=0, hollow=1.0, fill=WATER, fill_at=9.5, bands=(1, 10.4), band=[TAR])
    upright(M, 17.5, 8.5, 0, 11, 3.6, 4.6, LEATHER, seed=1, hollow=1.0, bands=(1, 10.4), band=[TAR])
    # the rope handles, arched over each
    for cx, cy in ((8, 9), (17.5, 8.5)):
        a = np.hypot(M.CX - cx, M.CZ - 11) 
        M.paint((np.abs(M.CY - cy) < 0.5) & (np.abs(a - 4.2) < 0.55) & (M.CZ > 11), ROPE[0])
    lying(M, 6, 16, 19, 4.4, 4.0, LEATHER, seed=2, taper=-0.8)
    M.paint((np.hypot(M.CY - 19, M.CZ - 4.4) < 4.6) & (np.abs(M.CX - 15.4) < 0.6), TAR)
    return M.done()


def canvas_bolt() -> BA.Vol:
    # a fat roll of sailcloth lying on its side, the cloth's layers showing at its ends, lashed, with a ball of twine
    M = Model(38, 20, 14)
    body = lying(M, 3, 33, 10, 6.2, 6.0, SAILCLOTH, seed=0, ends=["#cbb68b", "#a8936a"])
    # the seam where the outer turn ends, along its length
    M.paint(body & (np.abs(M.CY - 5.2) < 0.45) & (M.CZ > 7), "#b29d72")
    for x in (9, 27):
        band = (np.abs(M.CX - x) < 0.8) & (np.hypot(M.CY - 10, M.CZ - 6.2) < 6.7) & ~body
        M.paint(band, ROPE[0])
    m = (M.CX - 35) ** 2 + (M.CY - 16) ** 2 + (M.CZ - 1.8) ** 2 <= 2.2 ** 2
    M.paint(m, ["#8a7356", "#9a8262"])
    return M.done()


def surgeon_chest() -> BA.Vol:
    # a stout chest, brass at the corners, with a roll of lint and a green bottle of laudanum on its lid
    M = Model(34, 20, 16)
    M.box(2, 29, 3, 16, 0, 8, STAVE)
    M.box(2, 29, 3, 16, 9, 9, ["#6e4a2a"])                        # the lid
    X, Y, Z = M.cell(M.X), M.cell(M.Y), M.cell(M.Z)
    box = (X >= 2) & (X <= 29) & (Y >= 3) & (Y <= 16) & (Z <= 9)
    corner = box & (((X <= 3) | (X >= 28)) & ((Y <= 4) | (Y >= 15)))
    M.paint(corner, BRASS)
    M.paint(box & (Z == 8), "#4a3220")                            # the line under the lid
    M.paint(box & (np.abs(M.X - 16) < 1.5) & (Y == 3) & (Z >= 6) & (Z <= 8), BRASS)   # the hasp
    for x in (0, 31):
        M.box(x, x + 1, 8, 11, 5, 6, HOOP)                       # the iron handles at its ends
    lying(M, 6, 15, 9.5, 12.4, 2.4, LINT, seed=0, ends=["#f2ede0", "#d0c8b3"])
    upright(M, 22, 9.5, 10, 15, 1.9, 1.9, GLASS, seed=0)
    upright(M, 22, 9.5, 15, 17, 0.8, 0.8, "#c9b48c")
    return M.done()


def spare_spar() -> BA.Vol:
    # a long pale spar, tapering, with a coil of its rope and a block lying at its heel
    M = Model(52, 16, 10)
    lying(M, 3, 46, 7, 3.0, 2.8, SPAR, seed=0, ends=RAW, taper=0.9)
    for x in (6, 40):
        M.paint((np.abs(M.CX - x) < 0.6) & (np.hypot(M.CY - 7, M.CZ - 3.0) < 3.3), DARK)   # iron at the ends
    d = np.hypot(M.CX - 47.5, M.CY - 10)
    M.paint((d > 1.5) & (d < 3.6) & (M.CZ < 1.6), ROPE)
    M.box(45, 47, 3, 5, 0, 2, PLANK[0])
    return M.done()


def grog() -> BA.Vol:
    # a small cask on end, iron hoops, its bung, and a tin cup beside it
    M = Model(22, 22, 18)
    upright(M, 9, 9, 0, 13, 4.6, 4.6, STAVE, seed=0, bulge=1.0, bands=(1.2, 4.5, 8.5, 11.8))
    # staves: a darker line every so often round it
    ang = np.arctan2(M.CY - 9, M.CX - 9)
    stave = (np.floor((ang + np.pi) / (2 * np.pi) * 14) % 2 == 0) & (M.a[..., 3] > 0) & (np.hypot(M.CX - 9, M.CY - 9) > 4.2) & (M.CZ < 13)
    M.a[stave, :3] = (M.a[stave, :3].astype(np.float32) * 0.9).astype(np.uint8)
    M.paint((np.hypot(M.CX - 10.5, M.CY - 8) < 0.9) & (np.abs(M.CZ - 13.2) < 0.6), DARK)
    upright(M, 17, 16, 0, 3.5, 1.8, 2.0, TIN, seed=0, hollow=0.6)
    return M.done()


def smoke_pots() -> BA.Vol:
    # three round clay pots, stoppered, each with a fuse of slow match standing out of its mouth
    M = Model(24, 24, 15)
    for k, (x, y) in enumerate([(7.5, 8), (16, 8.5), (11.5, 16)]):
        m = (M.CX - x) ** 2 + (M.CY - y) ** 2 + ((M.CZ - 4.2) * 1.1) ** 2 <= 4.2 ** 2
        _shade(M, m, x, y, 4.2, 4.2, CLAY, seed=k, amt=0.3)
        M.paint((np.hypot(M.CX - x, M.CY - y) < 1.6) & (M.CZ >= 7.6) & (M.CZ < 9), TAR)     # the stopper, pitched
        M.paint((np.abs(M.CX - x - 0.4) < 0.5) & (np.abs(M.CY - y) < 0.5) & (M.CZ >= 9) & (M.CZ < 10.5), ROPE[0])
    # one of them lit: a wisp of gray smoke curling off its match
    for i, (dx, dz, r) in enumerate([(0.6, 11.6, 1.3), (1.6, 13.0, 1.6)]):
        m = (M.CX - 11.9 - dx) ** 2 + (M.CY - 16) ** 2 + (M.CZ - dz) ** 2 <= r * r
        _shade(M, m, 11.9 + dx, 16, dz, r, ["#c9cdd2", "#b9bec5"], seed=i, amt=0.2)
    return M.done()


def tallow() -> BA.Vol:
    # a squat tub of tallow and slush, filled near to the brim, with a swab of oakum on a stick standing in it
    M = Model(22, 22, 16)
    upright(M, 10, 10, 0, 8, 5.2, 5.8, STAVE, seed=1, hollow=0.9, fill=TALLOW[0], fill_at=7, bands=(1.2, 6.4))
    lump = (np.hypot(M.CX - 11.5, M.CY - 9) < 2.2) & (M.CZ >= 7) & (M.CZ < 7.4 + 1.2 * (1 - np.hypot(M.CX - 11.5, M.CY - 9) / 2.2))
    _shade(M, lump, 11.5, 9, 7.5, 2.2, TALLOW, seed=2, amt=0.3)
    M.paint((np.hypot(M.CX - 8 - (M.CZ - 7) * 0.35, M.CY - 11) < 0.6) & (M.CZ >= 6) & (M.CZ < 15), SPAR[0])   # the stick
    swab = (np.hypot(M.CX - 8 - 0.35, M.CY - 11) < 1.5) & (M.CZ >= 6.5) & (M.CZ < 8)
    _shade(M, swab, 8.3, 11, 7.2, 1.5, ROPE, seed=0, amt=0.3)
    return M.done()


def powder_keg() -> BA.Vol:
    # a small keg on end, tarred dark, copper hoops, with a length of slow match standing out of its bung, lit
    M = Model(20, 20, 20)
    upright(M, 9, 9, 0, 12, 4.4, 4.4, POWDER, seed=0, bulge=0.9, bands=(1.3, 3.0, 9.0, 10.7), band=COPPER)
    ang = np.arctan2(M.CY - 9, M.CX - 9)
    stave = (np.floor((ang + np.pi) / (2 * np.pi) * 12) % 2 == 0) & (M.a[..., 3] > 0) & (np.hypot(M.CX - 9, M.CY - 9) > 4.0) & (M.CZ < 12)
    M.a[stave, :3] = (M.a[stave, :3].astype(np.float32) * 0.86).astype(np.uint8)
    M.paint((np.hypot(M.CX - 10, M.CY - 9) < 1.0) & (np.abs(M.CZ - 12.2) < 0.6), TAR)                    # the bung
    M.paint((np.abs(M.CX - 10) < 0.5) & (np.abs(M.CY - 9) < 0.5) & (M.CZ >= 12) & (M.CZ < 15.5), ROPE[0])  # the match
    M.paint((np.abs(M.CX - 10.6) < 0.5) & (np.abs(M.CY - 9) < 0.5) & (M.CZ >= 15) & (M.CZ < 16), ROPE[1])
    M.paint((np.abs(M.CX - 11.3) < 0.6) & (np.abs(M.CY - 9) < 0.6) & (M.CZ >= 15) & (M.CZ < 16.2), "#ff9a30")   # its lit end
    wisp = (M.CX - 12.2) ** 2 + (M.CY - 9) ** 2 + (M.CZ - 17.6) ** 2 <= 1.3 ** 2
    _shade(M, wisp, 12.2, 9, 17.6, 1.3, ["#c9cdd2", "#b9bec5"], seed=0, amt=0.2)
    return M.done()


# --------------------------------------------------------------------------
# Trade goods: what a captain carries home to sell, each wanted by one trader
# at the hideout (src/sim/traders.js GOOD_BUYERS). Each model is about the size
# of its footprint in the hold, 18 units to a cell, lying as it is stowed.
# --------------------------------------------------------------------------
MAHOGANY = ["#8a3f26", "#7a3620", "#96482c"]       # the heartwood, red-brown
BARK = ["#4d3424", "#5a3d2a", "#43301f"]
PITCH = ["#241d19", "#2e2520", "#1c1714"]          # pine tar: black, with a brown gloss
SUGAR = ["#efe6cf", "#e6dbbd", "#f5eedb"]          # loaf sugar, white going to cream
SUGAR_PAPER = ["#3d5a8c", "#355083", "#46639a"]    # the blue paper a sugar loaf is sold in
PEPPER = ["#2b2420", "#3a302a"]
CINNAMON = ["#9a5a2e", "#8a4e26", "#a8673a"]
CLOVE = ["#5a3424", "#4d2c1e"]
SILKS = [["#9e1f2e", "#b02a38", "#8c1a28"], ["#1f6e5a", "#277d67", "#1a604e"], ["#c9a23a", "#d6b04a", "#b8922f"]]
INDIGO = ["#2a2f6e", "#232861", "#33397c"]
BURLAP = ["#a8895a", "#9a7c50", "#b59664"]
CACAO = ["#5a3320", "#4d2b1b", "#68402a"]
POD = ["#b4652a", "#a85a24", "#c07232"]
LEAF = ["#7a5428", "#6c4a22", "#86602e", "#5e3f1c"]  # cured tobacco
PEARL = ["#f1ece0", "#e6e0d2", "#faf6ec"]
VELVET = ["#4a1f2a", "#3f1a24"]
SILVER = ["#cfd3d9", "#bfc4cc", "#dde0e5"]


def ellipsoid(M, cx, cy, cz, rx, ry, rz, col, seed=0, amt=0.26):
    m = ((M.CX - cx) / rx) ** 2 + ((M.CY - cy) / ry) ** 2 + ((M.CZ - cz) / rz) ** 2 <= 1
    _shade(M, m, cx, cy, cz, max(rx, ry, rz), col, seed, amt)
    return m


def iron() -> BA.Vol:
    # salvaged iron: two pigs of ballast iron, rusted, a bent bar across them and a few loose bolts
    M = Model(36, 20, 9)
    for k, (y, x0) in enumerate(((5.5, 3), (12.5, 5))):
        m = (M.CX >= x0) & (M.CX < x0 + 26) & (np.abs(M.CY - y) < 3.2) & (M.CZ < 4.2 - np.abs(M.CY - y) * 0.35)
        _shade(M, m, x0 + 13, y, 2, 4, IRON, seed=k, amt=0.2)
        rust = m & (h3(M.IX // 2, M.IY // 2, M.IZ, k + 3) < 0.35)
        M.paint(rust, RUST)
    ang = 0.35
    u = (M.CX - 6) * math.cos(ang) + (M.CY - 3) * math.sin(ang)
    v = -(M.CX - 6) * math.sin(ang) + (M.CY - 3) * math.cos(ang)
    bar = (u >= 0) & (u < 28) & (np.abs(v) < 0.9) & (np.abs(M.CZ - 4.6) < 0.9)
    _shade(M, bar, 18, 9, 4.6, 1, CHAIN, seed=1, amt=0.2)
    M.paint(bar & (h3(M.IX // 2, M.IY, M.IZ, 9) < 0.4), RUST[1])
    for k, (x, y) in enumerate(((31, 4), (32.5, 16.5), (2.5, 17))):
        _shade(M, (np.hypot(M.CX - x, M.CY - y) < 1.0) & (M.CZ < 1.2), x, y, 0.6, 1, RUST, seed=k)
        _shade(M, (np.hypot(M.CX - x, M.CY - y) < 0.5) & (M.CZ < 2.6), x, y, 1.5, 1, IRON, seed=k)
    return M.done()


def mahogany() -> BA.Vol:
    # three hewn logs of mahogany, two side by side and one on top, the red end grain in rings, the bark left in strips
    M = Model(52, 18, 13)
    for k, (y, z, x0, x1, r) in enumerate(((5, 3.6, 2, 49, 3.6), (12.6, 3.6, 3, 48, 3.6), (8.8, 9.6, 5, 47, 3.3))):
        body = lying(M, x0, x1, y, z, r, MAHOGANY, seed=k, ends=["#b0603a", "#8e4628", "#a3563a"])
        # hewn: the bark taken off in long strips, left where the adze missed it
        d = np.hypot(M.CY - y, M.CZ - z)
        skin = body & (d > r - 0.9) & (np.abs(M.CX - x0) > 0.8) & (np.abs(M.CX - x1) > 0.8)
        strip = skin & (h3(np.floor(M.CX / 9), np.floor(np.arctan2(M.CZ - z, M.CY - y) * 3), 0, k) < 0.45)
        M.paint(strip, BARK)
    return M.done()


def pine_tar() -> BA.Vol:
    # a small barrel of pine tar on end, black and glossy, iron-hooped, pitch run down from under its lid
    M = Model(20, 20, 17)
    upright(M, 9.5, 9.5, 0, 13, 5.0, 5.0, STAVE, seed=2, bulge=0.9, bands=(1.2, 4.2, 8.8, 11.8))
    ang = np.arctan2(M.CY - 9.5, M.CX - 9.5)
    stave = (np.floor((ang + np.pi) / (2 * np.pi) * 14) % 2 == 0) & (M.a[..., 3] > 0) & (np.hypot(M.CX - 9.5, M.CY - 9.5) > 4.6)
    M.a[stave, :3] = (M.a[stave, :3].astype(np.float32) * 0.88).astype(np.uint8)
    # the lid, pitched black, and runs of tar down the staves
    top = (np.hypot(M.CX - 9.5, M.CY - 9.5) < 5.2) & (M.CZ >= 12.6) & (M.CZ < 13.6)
    _shade(M, top, 9.5, 9.5, 13, 5, PITCH, seed=0, amt=0.35)
    for k, a in enumerate((0.9, 1.7, 2.5)):              # the runs on the side toward us, down from the lid
        x, y = 9.5 + 5.3 * math.cos(a), 9.5 + 5.3 * math.sin(a)
        run = (np.hypot(M.CX - x, M.CY - y) < 0.8) & (M.CZ < 13.2) & (M.CZ > 13.2 - (2 + 3 * h3(k, 1, 2)))
        _shade(M, run, x, y, 11, 0.8, PITCH, seed=k, amt=0.35)
    return M.done()


def sugar() -> BA.Vol:
    # three sugar loaves standing, each a tall cone wrapped to the shoulder in blue paper, the white sugar at its tip
    M = Model(36, 18, 17)
    for k, (x, y) in enumerate(((8, 9.5), (18, 8.5), (28, 9.5))):
        t = np.clip(M.CZ / 15.5, 0, 1)
        r = 4.4 * (1 - t) + 0.6 * t
        cone = (np.hypot(M.CX - x, M.CY - y) <= r) & (M.CZ < 15.5)
        _shade(M, cone & (M.CZ < 9.5), x, y, 5, 4.4, SUGAR_PAPER, seed=k, amt=0.3)
        _shade(M, cone & (M.CZ >= 9.5), x, y, 12, 2.4, SUGAR, seed=k, amt=0.25)
        M.paint(cone & (np.abs(M.CZ - 9.4) < 0.5) & (np.hypot(M.CX - x, M.CY - y) > r - 0.9), CORD)   # the string round its paper
    return M.done()


def spices() -> BA.Vol:
    # a small chest open to show its spices: black pepper at one end, cloves at the other, cinnamon bark laid across,
    # its lid thrown back behind it
    M = Model(36, 20, 13)
    M.crate(2, 33, 4, 18, 8, seed=3)
    X, Y = M.cell(M.X), M.cell(M.Y)
    inside = (X > 2) & (X < 33) & (Y > 4) & (Y < 18) & (M.CZ >= 1) & (M.CZ < 7.5 + 0.8 * h3(M.IX // 2, M.IY // 2, 0, 4))
    M.paint(inside & (X < 17), PEPPER)
    M.paint(inside & (X >= 17), CLOVE)
    M.paint(inside & (X == 17), DARK)                     # the board between them
    for k, (x, y) in enumerate(((10, 8.5), (12, 13), (24, 9.5), (26, 14))):
        lying(M, x - 5, x + 5, y, 8.2, 0.9, CINNAMON, seed=k, ends=["#6e3a1a"])
    # the lid, standing up behind it on its hinges
    lid = (M.CX >= 2) & (M.CX < 34) & (Y >= 2) & (Y <= 3) & (M.CZ < 12)
    _shade(M, lid, 18, 2.5, 6, 6, STAVE, seed=1, amt=0.2)
    M.paint(lid & ((M.CX < 4) | (M.CX >= 32) | (M.CZ >= 11)), BRASS)
    return M.done()


def silk() -> BA.Vol:
    # three bolts of silk side by side, crimson, green and gold, the cloth's layers showing at their ends
    M = Model(52, 18, 7)
    for k, y in enumerate((3.4, 9.0, 14.6)):
        col, r = SILKS[k], 2.7
        body = lying(M, 3 + k, 48 - k, y, r, r, col, seed=k, ends=[col[0], "#f0e6d0"])
        # a sheen along the top of each, where the cloth catches the light
        M.paint(body & (M.CZ > r * 1.55) & (np.abs(M.CY - y + 0.6) < 0.7), col[1])
        # the paper band round its middle
        M.paint(body & (np.abs(M.CX - 25.5) < 2.0) & (np.hypot(M.CY - y, M.CZ - r) > r - 0.8), SAILCLOTH)
    return M.done()


def indigo() -> BA.Vol:
    # cakes of indigo, deep blue, stacked on a scrap of sacking, one broken to show the copper sheen inside
    M = Model(20, 20, 10)
    M.paint((M.CX > 1) & (M.CX < 19) & (M.CY > 1) & (M.CY < 19) & (M.CZ < 0.6), BURLAP)
    for k, (x, y, z) in enumerate(((3, 3, 0.5), (10, 3, 0.5), (3, 10, 0.5), (10, 10, 0.5), (6.5, 6.5, 4.2))):
        m = (M.CX >= x) & (M.CX < x + 6.6) & (M.CY >= y) & (M.CY < y + 6.6) & (M.CZ >= z) & (M.CZ < z + 3.6)
        _shade(M, m, x + 3.3, y + 3.3, z + 1.8, 3.6, INDIGO, seed=k, amt=0.3)
        M.paint(m & (M.CZ >= z + 3.2) & (h3(M.IX, M.IY, k, 2) < 0.12), "#4d4f8a")   # a bloom of dye on the top
    # a broken piece lying by the stack
    m = ellipsoid(M, 16, 16, 1.2, 2.0, 1.6, 1.2, INDIGO, seed=6)
    M.paint(m & (M.CX > 16.6), "#6a5a7a")
    return M.done()


def cacao() -> BA.Vol:
    # two sacks of cacao, tied at the neck, with a ripe pod and a few beans spilled beside them
    M = Model(36, 18, 13)
    for k, (x, y) in enumerate(((9, 9), (23, 8.5))):
        sack = ellipsoid(M, x, y, 5.0, 6.2, 6.6, 5.0, BURLAP, seed=k, amt=0.3)
        weave = sack & ((M.IX + M.IY + M.IZ) % 3 == 0)
        M.a[weave, :3] = (M.a[weave, :3].astype(np.float32) * 0.9).astype(np.uint8)
        neck = (np.hypot(M.CX - x, M.CY - y) < 1.6) & (M.CZ >= 9.5) & (M.CZ < 11.5)
        _shade(M, neck, x, y, 10.5, 1.6, BURLAP, seed=k + 2)
        M.paint((np.hypot(M.CX - x, M.CY - y) < 1.9) & (np.abs(M.CZ - 10) < 0.5), CORD)
        M.paint(sack & (np.abs(M.CX - x) < 2.2) & (np.abs(M.CY - y + 4) < 1.4) & (M.CZ > 4) & (M.CZ < 6.5), "#6a4c2c")   # a stencilled mark
    ellipsoid(M, 32, 14, 2.2, 3.4, 2.0, 2.0, POD, seed=0, amt=0.3)
    for k, (x, y) in enumerate(((30.5, 4), (32.5, 5.5), (33.5, 3.4))):
        ellipsoid(M, x, y, 0.6, 0.9, 0.7, 0.6, CACAO, seed=k)
    return M.done()


def rum() -> BA.Vol:
    # a big cask of rum lying on its side, iron-hooped, with a bottle of it stood beside
    M = Model(36, 36, 20)
    cz, cy, r = 9.2, 16.5, 9.2
    t = np.clip((M.CX - 3) / 28, 0, 1)
    rr = r - 1.4 + 1.4 * np.sin(np.pi * t)
    d = np.hypot(M.CY - cy, M.CZ - cz)
    body = (d <= rr) & (M.CX >= 3) & (M.CX < 31)
    _shade(M, body, 17, cy, cz, r, STAVE, seed=4)
    ang = np.arctan2(M.CZ - cz, M.CY - cy)
    stave = body & (np.floor((ang + np.pi) / (2 * np.pi) * 18) % 2 == 0) & (d > rr - 1.2)
    M.a[stave, :3] = (M.a[stave, :3].astype(np.float32) * 0.88).astype(np.uint8)
    for xb in (4.5, 9, 25, 29.5):
        M.paint(body & (np.abs(M.CX - xb) < 0.7) & (d > rr - 1.4), HOOP)
    for xe in (3, 30.5):
        M.paint(body & (np.abs(M.CX - xe) < 0.75), ["#a07a4c", "#946e42"])
    M.paint(body & (np.hypot(M.CY - cy, M.CX - 17) < 1.0) & (M.CZ > cz + rr.max() - 1.5), DARK)   # the bung
    # the bottle: dark green glass, a cork
    upright(M, 32, 31.5, 0, 7, 2.0, 2.0, GLASS, seed=1)
    upright(M, 32, 31.5, 7, 10, 0.9, 0.9, GLASS, seed=1)
    upright(M, 32, 31.5, 10, 11, 0.9, 0.9, "#c9b48c")
    return M.done()


def tobacco() -> BA.Vol:
    # two bales of cured leaf, wrapped in sacking and bound with cord, the leaves' tips spilling out at their ends
    M = Model(36, 18, 12)
    for k, (x0, x1, h) in enumerate(((3, 16, 8.5), (20, 33, 10))):
        m = (M.CX >= x0) & (M.CX < x1) & (M.CY >= 3) & (M.CY < 15) & (M.CZ < h)
        _shade(M, m, (x0 + x1) / 2, 9, h / 2, 7, BURLAP, seed=k, amt=0.22)
        weave = m & ((M.IX + M.IZ) % 3 == 0)
        M.a[weave, :3] = (M.a[weave, :3].astype(np.float32) * 0.9).astype(np.uint8)
        for xb in (x0 + 3.5, x1 - 3.5):
            band = (np.abs(M.CX - xb) < 0.6) & (M.CY >= 2.5) & (M.CY < 15.5) & (M.CZ < h + 0.5) & ~m
            M.paint(band, CORD)
        # leaf tips out of each end, golden brown, in tufts
        for xe, sgn in ((x0, -1), (x1, 1)):
            for j, (y, z) in enumerate(((5, 2), (8.5, 4.5), (12, 2.5), (6.5, 6.5), (11, 6))):
                if z > h - 1:
                    continue
                tip = ((M.CX - xe) * sgn >= 0) & ((M.CX - xe) * sgn < 2.4) & (np.abs(M.CY - y) < 1.6 - (M.CX - xe) * sgn * 0.4) & (np.abs(M.CZ - z) < 1.2)
                _shade(M, tip, xe + sgn, y, z, 1.6, LEAF, seed=j + k, amt=0.3)
    return M.done()


def pearls() -> BA.Vol:
    # a string of pearls coiled on a scrap of dark velvet, its gold clasp at one end
    M = Model(20, 20, 5)
    M.paint((np.hypot(M.CX - 10, M.CY - 10) < 8.6) & (M.CZ < 0.6), VELVET)
    n = 26
    for i in range(n):
        a = i / n * 2 * math.pi * 1.4
        rad = 6.6 - 2.6 * i / n
        x, y = 10 + rad * math.cos(a), 10 + rad * math.sin(a)
        m = (M.CX - x) ** 2 + (M.CY - y) ** 2 + (M.CZ - 1.5) ** 2 <= 1.05 ** 2
        _shade(M, m, x, y, 1.5, 1.05, PEARL, seed=i, amt=0.35)
    M.paint((np.hypot(M.CX - 16.6, M.CY - 10) < 0.9) & (M.CZ >= 0.6) & (M.CZ < 2), BRASS)
    return M.done()


def silver() -> BA.Vol:
    # bars of cast silver stacked as a strongroom stacks them: three along, two across on top, each stamped
    M = Model(20, 20, 9)
    def bar(cx, cy, z0, along_x, seed):
        u, v = (M.CX - cx, M.CY - cy) if along_x else (M.CY - cy, M.CX - cx)
        k = (M.CZ - z0) * 0.45                              # the sides slope in: it was cast in an open mould
        m = (np.abs(u) < 7.4 - k) & (np.abs(v) < 2.1 - k) & (M.CZ >= z0) & (M.CZ < z0 + 2.4)
        _shade(M, m, cx, cy, z0 + 1.2, 2.5, SILVER, seed=seed, amt=0.45)
        edge = m & ((np.abs(v) > 1.5 - k) | (np.abs(u) > 6.8 - k)) & (M.CZ < z0 + 2.0)
        M.a[edge, :3] = (M.a[edge, :3].astype(np.float32) * 0.78).astype(np.uint8)
        M.paint(m & (M.CZ >= z0 + 2.0) & (np.abs(u) < 1.6) & (np.abs(v) < 0.6), "#8c929b")   # the assay stamp
    for k, y in enumerate((4.6, 10, 15.4)):
        bar(10, y, 0, True, k)
    for k, x in enumerate((6.8, 13.2)):
        bar(x, 10, 2.4, False, k + 3)
    return M.done()


def fruit() -> BA.Vol:
    # a shallow crate of fruit from the islands: a pineapple, mangoes, limes and a hand of bananas over the side
    M = Model(36, 18, 13)
    M.crate(2, 33, 2, 15, 4, seed=5)
    # the pineapple, lying, its crown toward the end
    pine = ellipsoid(M, 12, 8.5, 6.0, 5.2, 3.4, 3.4, ["#c08a2a", "#b07a22", "#cc9a36"], seed=0, amt=0.3)
    M.paint(pine & ((np.floor(M.CX * 1.2) + np.floor(M.CY * 1.2)) % 3 == 0), "#7a5418")
    for k, dy in enumerate((-1.4, 0, 1.4)):
        leaf = (np.abs(M.CY - 8.5 - dy - (M.CX - 17) * dy * 0.25) < 0.6) & (M.CX >= 16.6) & (M.CX < 21.5) & (np.abs(M.CZ - 6.4 - (M.CX - 17) * 0.25) < 0.7)
        M.paint(leaf, ["#3f7a34", "#4a8a3c"])
    for k, (x, y, col) in enumerate(((25, 6, ["#e09a2a", "#d8842a", "#c8a030"]), (29, 10.5, ["#e09a2a", "#d07a2a"]), (24.5, 11.5, ["#7aa23a", "#6a9232"]), (5.5, 6, ["#7aa23a", "#6a9232"]))):
        ellipsoid(M, x, y, 4.6, 2.6, 2.2, 2.0, col, seed=k + 1, amt=0.32)
    # the bananas, curved, lying across the near side
    for k in range(4):
        t = np.clip((M.CX - 6) / 22, 0, 1)
        y = 15.6 - k * 0.9 + 2.2 * np.sin(np.pi * t)
        b = (M.CX >= 6) & (M.CX < 28) & (np.abs(M.CY - y) < 0.9) & (np.abs(M.CZ - 4.8 - k * 0.6) < 0.9)
        _shade(M, b, 17, 15, 5, 1, ["#e8cc48", "#dcbc3c", "#f0d85a"], seed=k, amt=0.3)
    return M.done()


def jewels() -> BA.Vol:
    # an emerald necklace on a scrap of dark velvet: a gold chain coiled round, a great green stone at its pendant
    M = Model(20, 20, 5)
    M.paint((np.hypot(M.CX - 10, M.CY - 10) < 8.6) & (M.CZ < 0.6), ["#1f3a2a", "#1a3224"])
    n = 34
    for i in range(n):
        a = i / n * 2 * math.pi
        x, y = 10 + 6.2 * math.cos(a), 9 + 5.6 * math.sin(a)
        m = (M.CX - x) ** 2 + (M.CY - y) ** 2 + (M.CZ - 1.2) ** 2 <= 0.75 ** 2
        _shade(M, m, x, y, 1.2, 0.75, COIN_GOLD, seed=i, amt=0.4)
        if i % 6 == 3:
            g = (M.CX - x) ** 2 + (M.CY - y) ** 2 + (M.CZ - 1.6) ** 2 <= 1.0 ** 2
            _shade(M, g, x, y, 1.6, 1.0, ["#2f9a5a", "#3aae68"], seed=i, amt=0.45)
    # the pendant: a big cut emerald in a gold setting, at the bottom of the loop
    _shade(M, (np.hypot(M.CX - 10, M.CY - 16.2) < 2.3) & (M.CZ >= 0.6) & (M.CZ < 1.8), 10, 16.2, 1.2, 2.3, COIN_GOLD, seed=2, amt=0.3)
    _shade(M, (np.abs(M.CX - 10) + np.abs(M.CY - 16.2) < 1.9) & (M.CZ >= 1.8) & (M.CZ < 3.2), 10, 16.2, 2.5, 1.9, ["#2a8a4e", "#34a05c", "#48c070"], seed=3, amt=0.5)
    return M.done()



# --------------------------------------------------------------------------
# Kits for the hull, and the sail stimulant (consumables in src/sim/inventory.js)
# --------------------------------------------------------------------------
OAKUM = ["#8a6a40", "#7a5c36", "#94744a"]          # old rope picked to fiber and tarred, for the seams
FLASK = ["#2f6a7a", "#357686", "#2a5f6e"]          # the stimulant's bottle, blue-green glass
PENNANT = ["#b02a2a", "#c43a34"]
LABEL = ["#e8dcc0", "#d9cba8"]


def mallet(M, x0, x1, y, z, head=2.2):
    """A caulking mallet lying along x: its head at x0, the handle running on to x1."""
    lying(M, x0, x0 + 4.4, y, z, head, STAVE, seed=2, ends=["#5e3f24"])
    lying(M, x0 + 4.4, x1, y, z - 0.6, 0.65, SPAR, seed=1)
    for xe in (x0 + 0.5, x0 + 3.9):
        M.paint((np.abs(M.CX - xe) < 0.4) & (np.hypot(M.CY - y, M.CZ - z) <= head + 0.25) & (np.hypot(M.CY - y, M.CZ - z) > head - 0.4), HOOP)


def repair() -> BA.Vol:
    # a few short boards, a caulking mallet laid across them, a hank of oakum and some nails
    M = Model(18, 18, 9)
    M.board(1.5, 5, 0, 14, 4.2, 1.0, seed=0)
    M.board(1.5, 9.6, 0, 14, 4.2, 1.0, seed=1)
    M.board(2.5, 7.3, 1.0, 12, 4.0, 1.0, seed=2, ang=0.08)
    ellipsoid(M, 12.5, 8.2, 3.2, 3.0, 2.4, 1.3, OAKUM, seed=1, amt=0.3)
    mallet(M, 1.5, 15, 14.5, 2.2)
    for x, y in ((4, 3.4), (5.5, 3.0), (13.5, 3.6)):
        M.paint((np.abs(M.CX - x) < 0.5) & (np.abs(M.CY - y) < 0.3) & (M.CZ < 0.6), "#2a2622")
    return M.done()


def repair_large() -> BA.Vol:
    # a crate of boards bound with iron, a sheet of lead and the mallet on top, oakum spilling over its side
    M = Model(18, 18, 13)
    M.crate(1, 16, 2, 15, 6)
    for k, y in enumerate((5, 8.5, 12)):
        M.board(0.6, y, 6.5 + 0.2 * k, 17, 3.4, 1.0, seed=k, ang=0.03 * (k - 1))
    M.box(4, 12, 5, 11, 8, 8, ["#6c7078", "#5f636b"])                    # the sheet of lead, for a patch below the line
    mallet(M, 3, 16.5, 11.5, 10.2, head=1.9)
    ellipsoid(M, 15.5, 16.2, 2.0, 2.4, 1.6, 2.0, OAKUM, seed=3, amt=0.3)
    return M.done()


def boost() -> BA.Vol:
    # a squat bottle of the stimulant, corked and labeled, a red pennant tied round its neck and streaming
    M = Model(20, 18, 17)
    upright(M, 8, 9, 0, 7, 3.8, 3.8, FLASK, seed=0)
    upright(M, 8, 9, 7, 9.4, 3.8, 1.4, FLASK, seed=1)
    upright(M, 8, 9, 9.4, 12, 1.2, 1.2, FLASK, seed=2)
    upright(M, 8, 9, 12, 13.6, 1.35, 1.2, ["#b08a5a", "#a07a4c"], seed=0)
    d = np.hypot(M.CX - 8, M.CY - 9)
    M.paint((d > 3.2) & (d <= 3.9) & (M.CY > 9.4) & (M.CZ >= 2) & (M.CZ < 5.6), LABEL)
    M.paint((d > 3.2) & (d <= 3.9) & (M.CY > 9.4) & (np.abs(M.CX - 8) < 1.2) & (M.CZ >= 2.8) & (M.CZ < 4.8), PENNANT[0])
    M.paint((d > 1.1) & (d <= 1.7) & (np.abs(M.CZ - 10.6) < 0.5), ROPE[0])
    t = (M.CX - 9.2) / 7.8                                      # along the pennant, 0 at the neck
    fly = (t >= 0) & (t <= 1) & (np.abs(M.CY - 9) < 0.55) & (np.abs(M.CZ - 10.9 + 0.8 * t * t) < 1.8 * (1 - 0.7 * t))
    fly &= ~((t > 0.78) & (np.abs(M.CZ - 10.9 + 0.8 * t * t) < 0.35 * (t - 0.7) / 0.3))     # a swallowtail
    M.paint(fly, PENNANT)
    return M.done()

ITEMS = {
    # shot comes in lots of one cell each (src/sim/inventory.js): the trays and crates of it are no longer drawn
    "round_shot_1": lambda: round_shot(1),
    "chain_shot_1": lambda: chain_shots(1),
    "grapeshot_1": lambda: grapeshot(1),
    "swivel_shot_1": swivel_shot,
    "mortar_shell_1": mortar_shells,
    **{f"planks_{t}": (lambda t=t: planks(t)) for t in (1, 2, 3)},
    **{f"gold_{t}": (lambda t=t: gold(t)) for t in (1, 2, 3)},
    "fire_buckets": fire_buckets,
    "canvas_bolt": canvas_bolt,
    "surgeon_chest": surgeon_chest,
    "spare_spar": spare_spar,
    "grog": grog,
    "smoke_pots": smoke_pots,
    "tallow": tallow,
    "powder_keg": powder_keg,
    "repair": repair,
    "repair_large": repair_large,
    "boost": boost,
    # trade goods
    "iron": iron,
    "mahogany": mahogany,
    "pine_tar": pine_tar,
    "sugar": sugar,
    "spices": spices,
    "silk": silk,
    "indigo": indigo,
    "cacao": cacao,
    "rum": rum,
    "tobacco": tobacco,
    "pearls": pearls,
    "silver": silver,
    "fruit": fruit,
    "jewels": jewels,
}


SQUASH = 0.75                      # the camera's pitch, as at sea
LIGHT = (-0.6, -0.8)               # the sun, from the upper left
INK = (24, 30, 42, 255)            # the outline round everything at sea
SHADOW = (14, 22, 30, 92)          # what the stack throws on the boards under it, down and to the right


def bake_icon(col: np.ndarray, nrm: np.ndarray, w: int, h: int, n: int, deg: float, res: int = 1, box=None, full=False):
    """One stack (strips of n slices, each w x h) seen as the camera sees it at sea but square on, turned deg degrees
    (0: as it lies in the strips, its top and its front face to the viewer; 90: a quarter turn), lit in the game's five
    flat steps, outlined, over the shadow it throws down and to the right. Every pixel is one voxel, as in the strips.
    Returns the picture cropped to what is drawn, the depth in pixels of its foot (the ground it stands on), and the
    box [left, top, width, height] of the thing itself within the picture, without its shadow. With box, the picture
    is cropped to that box instead (so pictures of the same thing done another way line up); with full, it is not
    cropped at all, and the box of what is drawn comes back in place of the thing's own (tools/build_equipment.py, for
    its parts' overlays)."""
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
        sh = np.roll(np.roll(ok, int(round(z * 0.25)) + res, 0), int(round(z * 0.55)) + res, 1)
        shadow |= sh
    for z in range(n):
        ok, syc, sxc = sample(z, z)
        c = col[syc, sxc].astype(np.float32); m = nrm[syc, sxc].astype(np.float32) / 127.5 - 1
        m /= np.maximum(np.linalg.norm(m, axis=-1, keepdims=True), 1e-6)
        d = (m[..., 0] * lx + m[..., 1] * ly) * 0.66 + m[..., 2] * 0.75
        k = np.select([d > 0.86, d > 0.5, d > 0.12, d > -0.25], [1.14, 1.05, 0.95, 0.85], 0.75)
        band = np.select([d > 0.86, d > 0.5, d > 0.12, d > -0.25], [0, 1, 2, 3], 4)
        tint = np.array([[1.04, 1.02, 0.95], [1, 1, 1], [1, 1, 1], [0.95, 0.96, 1.04], [0.91, 0.93, 1.07]])[band]
        k = k * (0.74 + 0.26 * min(1, z / (4 * res)))          # the bottom few units in the shade of what stands on them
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
    if full:
        return img, int(math.ceil(deep)), img.getbbox()
    box = box or img.getbbox()
    ob = Image.fromarray(obj, "RGBA").getbbox()                 # the thing itself, without its shadow
    own = [ob[0] - box[0], ob[1] - box[1], ob[2] - ob[0], ob[3] - ob[1]]
    return img.crop(box), int(math.ceil(deep)), own


def icons(src=ROOT / "assets/supplies", names=None):
    """Two views of each for the inventory: as stowed, and turned a quarter (<name>-turned.png), with
    assets/inventory/views.js giving each view's size and the depth of its foot, so the inventory can stand it in
    its cells. src is the folder of stacks to bake (tools/build_equipment.py --icons passes assets/equipment); what
    views.js already holds for other things is kept."""
    from PIL import Image
    dest = ROOT / "assets/inventory"
    man = json.loads((src / "manifest.json").read_text())
    known = dest / "views.js"
    views = json.loads(known.read_text().split("export default ", 1)[1].rstrip().rstrip(";")) if known.exists() else {}
    for name, e in man.items():
        if names and name not in names:
            continue
        col = np.array(Image.open(src / e["file"]).convert("RGBA"))
        nrm = np.array(Image.open(src / e["normals"]).convert("RGBA"))
        views[name] = {}
        for key, deg, file in (("flat", 0, name), ("turned", 90, name + "-turned")):
            img, foot, own = bake_icon(col, nrm, e["w"], e["h"], e["count"], deg, e.get("res", 1))
            img.save(dest / f"{file}.png")
            views[name][key] = [img.width, img.height, foot, *own]
        print(f"{name}: {views[name]}")
    (dest / "views.js").write_text(
        "// Made by tools/build_supplies.py --icons and tools/build_equipment.py --icons: for each item drawn square on, as stowed (flat) and turned a quarter\n"
        "// (turned), in pixels of its picture: [width, height, depth of its foot, and the box of the thing itself without\n"
        "// its shadow: left, top, width, height].\n"
        "export default " + json.dumps(views, indent=1) + ";\n")


def only():
    """--only a,b,c: the names to build or bake; None for all of them."""
    for i, arg in enumerate(sys.argv):
        if arg == "--only" and i + 1 < len(sys.argv):
            return set(sys.argv[i + 1].split(","))
    return None


def main():
    if "--icons" in sys.argv:
        return icons(names=only())
    args = [a for i, a in enumerate(sys.argv[1:], 1) if not a.startswith("--") and sys.argv[i - 1] != "--only"]
    out = Path(args[0]) if args else ROOT / "assets/supplies"
    out.mkdir(parents=True, exist_ok=True)
    names = only()
    known = out / "manifest.json"
    manifest = json.loads(known.read_text()) if names and known.exists() else {}
    for name, make in ITEMS.items():
        if names and name not in names:
            continue
        vol = make()
        vol.strip().save(out / f"{name}.png")
        BA.normals_strip(vol).save(out / f"{name}_n.png")
        manifest[name] = {"file": f"{name}.png", "normals": f"{name}_n.png", "w": vol.W, "h": vol.L, "count": vol.H, "res": RES}
        print(f"{name}: {vol.W}x{vol.L}x{vol.H}")
    (out / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n")


if __name__ == "__main__":
    main()
