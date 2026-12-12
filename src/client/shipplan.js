/**
 * The ship's panel at sea: her own model seen from straight above, bow up, port on the left. Every column of her
 * stacks (hull, rigs and the fittings that show) gives the highest voxel in it, lit by its height from the top left as
 * the game lights her. Each voxel knows what part of her it belongs to (her hull, a gun's place along her side, a mast
 * and the canvas on it), so when a part is hurt the voxels of that part are turned red: tinted, each keeping its own
 * light and shade, more as the harm is worse, and flashed when she is struck there.
 */
import { loadShip, pixels } from './shipstack.js';
import { fitLook } from './fitlook.js';
import { CLASSES } from '../ships.js';
import { MASTS } from '../damage.js';
import { BAYER, hash } from './pix.js';

// what the art tags voxels as (tools/build_assets.py)
const MAST = 6, GUN = 10;
// what a voxel belongs to: her hull, a mast and its canvas (MASTED + which), a gun's place (GUNS + 16 for starboard + which)
const HULL = 1, MASTED = 16, GUNS = 32;
const plans = new Map();          // her plans made so far, by ship, fittings and sails
const RED = [196, 36, 24];
// a flame on her deck, 5 by 7, in two shapes it flickers between: dark red at its edge, orange, yellow, a white-hot heart
const FLAME = [
  ['..r..', '..or.', '.ryor', '.oyyo', 'royyo', 'oywyo', '.ooo.'],
  ['.r...', '.ro..', '.oyr.', 'royo.', 'oyyyo', 'oywyo', '.ooo.'],
];
const FLAME_INK = { r: [150, 30, 18], o: [236, 110, 32], y: [255, 206, 84], w: [255, 248, 214] };
const CANVAS = [236, 226, 198];   // her sails, seen from above: the canvas color, each voxel keeping its own light
const STUMP = [92, 58, 30];
const RIM = [255, 251, 238];       // the white rim round her       // what is left of a mast gone by the board
const FLASH = 0.6;                // s a part shows red brighter after it is struck
const G = 4;                      // the groups a column keeps: her hull (0), and each mast with its canvas (1 to 3)

/**
 * Every column of her stacks, in her own texels (X across, + port; Y along, + bow; Z up): the top voxel of her hull and
 * of each mast with its canvas, so she can be drawn with any of her masts gone; and where a mast's trunk stands on her
 * deck, for its stump.
 */
const read = new WeakMap();
const pixelsOf = (img) => { if (!read.has(img)) read.set(img, pixels(img)); return read.get(img); };
function columns(stacks, look, rigs, sails) {
  const cols = new Map();
  stacks.forEach((s, i) => {
    const rgba = pixelsOf(s.img), tags = s.tag ? pixelsOf(s.tag) : null;
    const off = i ? Math.round((s.m.along || 0) * 2) : 0, zBase = i ? s.m.zBase || 0 : 0;
    const rigMast = i > 0 && i <= rigs ? MASTS.indexOf(s.m.mast) : -1;
    for (let z = 0; z < s.count; z++) {
      const r = s.rects[z];
      if (!r) continue;
      const [ax, ay, x0, y0, w, h] = r;
      for (let v = 0; v < h; v++) for (let u = 0; u < w; u++) {
        const k = ((ay + v) * s.aw + ax + u) * 4;
        if (rgba[k + 3] < 128) continue;
        const kind = tags ? tags[k] : 0, g = tags ? tags[k + 1] : 0;
        // each group of her sails set (1, 2) or furled on its yards (3, 4), as she has them now
        if (kind >= 1 && kind <= 4 && !!(sails & (1 << ((kind - 1) % 2))) !== kind <= 2) continue;
        let c = [rgba[k], rgba[k + 1], rgba[k + 2]];
        const lum = (0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2]) / 255;
        if (kind === GUN) {
          if (g < 11.5 - look.gun[3]) continue;                    // a short gun stands no further out than her side
          if (look.gun[0] + look.gun[1] + look.gun[2] > 0) c = look.gun.slice(0, 3).map((m) => m * 255 * Math.min(1.5, Math.max(0.6, lum / 0.18)));
        } else if (kind >= 1 && kind <= 4) c = CANVAS.map((q, j) => Math.min(255, q * Math.min(1.1, 0.2 + 0.95 * lum) * look.cloth[j]));
        const X = Math.floor(x0 + u - s.w / 2), Y = Math.floor(y0 + v - s.h / 2) + off, Z = z + zBase, key = X + ',' + Y;
        const mast = i === 0 && kind === MAST ? g - 1 : rigMast;
        const grp = mast >= 0 && mast < 3 ? 1 + mast : 0;
        let e = cols.get(key);
        if (!e) cols.set(key, e = { X, Y, z: [-1, -1, -1, -1], c: [], low: [Infinity, Infinity, Infinity], tall: [0, 0, 0] });
        if (Z > e.z[grp]) { e.z[grp] = Z; e.c[grp] = c; }
        if (i === 0 && kind === MAST && grp) { e.low[grp - 1] = Math.min(e.low[grp - 1], Z); e.tall[grp - 1]++; }
      }
    }
  });
  return cols;
}

/** Her plan, made once for each hull and set of fittings: every column's groups, set out as the picture's texels. */
async function makePlan(art, fits, look, sails = 3) {
  const model = await loadShip(art, fits);
  const hull = model.hull.m.hull || {};
  const cols = columns([model.hull, ...model.rigs, ...(model.fits || [])], look, model.rigs.length, sails);
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const e of cols.values()) { x0 = Math.min(x0, e.X); x1 = Math.max(x1, e.X); y0 = Math.min(y0, e.Y); y1 = Math.max(y1, e.Y); }
  const pad = 2, W = x1 - x0 + 1 + pad * 2, H = y1 - y0 + 1 + pad * 2, n = W * H;
  const z = new Float32Array(n * G).fill(-1), c = new Uint8ClampedArray(n * G * 3), low = new Float32Array(n * 3).fill(Infinity);
  for (const e of cols.values()) {
    const i = (pad + y1 - e.Y) * W + pad + (x1 - e.X);           // port on the left, bow at the top
    for (let g = 0; g < G; g++) if (e.z[g] >= 0) { z[i * G + g] = e.z[g]; c.set(e.c[g], (i * G + g) * 3); }
    // the foot of a trunk: a column with a mast's voxels standing tall in it (a shroud crosses a column in a few)
    for (let m = 0; m < 3; m++) low[i * 3 + m] = e.tall[m] >= 12 ? e.low[m] : Infinity;
  }
  // her gun places: the texels of her side within a gun's reach of where it stands along her, on its side
  const half = new Float32Array(H), mid = pad + x1;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (z[(y * W + x) * G] >= 0) half[y] = Math.max(half[y], Math.abs(x - mid));
  const gunRow = (hull.guns || []).map((a) => pad + Math.round(y1 - a * 2));
  const gunAt = new Int8Array(n).fill(-1);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const across = mid - x;                                        // + port
    if (!half[y] || Math.abs(across) < half[y] * 0.55) continue;
    gunRow.forEach((gy, g) => { if (Math.abs(y - gy) <= 3) gunAt[y * W + x] = (across > 0 ? 0 : 16) + g; });
  }
  return { W, H, n, z, c, low, gunAt, views: new Map() };
}

/**
 * Her plan as she stands, for a set of masts gone by the board (a bit for each): each texel the top voxel of what is
 * left, what it belongs to, and lit: the higher the brighter, a shadow down and to the right of what stands above.
 */
function view(plan, felled) {
  if (plan.views.has(felled)) return plan.views.get(felled);
  const { W, H, n } = plan, z = new Float32Array(n).fill(-1), c = new Uint8ClampedArray(n * 3), area = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    let best = -1, top = -1;
    for (let g = 0; g < G; g++) {
      if (g && felled & (1 << (g - 1))) continue;
      if (plan.z[i * G + g] > top) { top = plan.z[i * G + g]; best = g; }
    }
    // where a fallen mast's trunk stood on her deck, a stump a little above it
    for (let m = 0; m < 3; m++) {
      if (!(felled & (1 << m)) || plan.low[i * 3 + m] > plan.z[i * G] + 2) continue;
      top = Math.max(plan.z[i * G], plan.low[i * 3 + m]) + 3; best = -2 - m;
    }
    if (best === -1) continue;
    z[i] = top;
    if (best <= -2) { c.set(STUMP, i * 3); area[i] = MASTED - 2 - best; }
    else {
      c.set(plan.c.subarray((i * G + best) * 3, (i * G + best) * 3 + 3), i * 3);
      area[i] = best ? MASTED + best - 1 : plan.gunAt[i] >= 0 ? GUNS + plan.gunAt[i] : HULL;
    }
  }
  const lit = new Uint8ClampedArray(n * 3);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x, h = z[i];
    if (h < 0) continue;
    let k = 0.82 + 0.28 * Math.min(1, h / 40), shade = 0;
    for (let d = 1; d <= 4 && y - d >= 0 && x - d >= 0; d++) if (z[(y - d) * W + x - d] > h + d * 1.5) { shade = 1 - d * 0.18; break; }
    k *= 1 - 0.38 * shade;
    // an edge where she steps down: a dark line, as the ledger's pictures have
    if ((x + 1 < W ? z[i + 1] : -1) < h - 3 || (y + 1 < H ? z[i + W] : -1) < h - 3) k *= 0.82;
    for (let j = 0; j < 3; j++) lit[i * 3 + j] = c[i * 3 + j] * k;
  }
  // the places on her deck a fire can be drawn: her hull inside its rail
  const decks = [];
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    const i = y * W + x;
    if (area[i] === HULL && z[i - 1] >= 0 && z[i + 1] >= 0 && z[i - W] >= 0 && z[i + W] >= 0) decks.push(i);
  }
  const v = { z, area, lit, decks };
  plan.views.set(felled, v);
  return v;
}

/** A voxel's color turned toward red by k (0 to 1), keeping its light: the darker it was, the deeper the red. */
function redden(r, g, b, k) {
  const lum = Math.min(1.25, (0.3 * r + 0.59 * g + 0.11 * b) / 150);
  return [r + (RED[0] * lum - r) * k, g + (RED[1] * lum - g) * k, b + (RED[2] * lum - b) * k];
}

/**
 * Draws her plan into a canvas, as she is now. The canvas holds a texel a pixel; its size on the screen is set here,
 * the largest whole number of device pixels to a texel that fits `box` (CSS px, [w, h]).
 */
export class ShipPlan {
  constructor(canvas, box) {
    this.canvas = canvas; this.box = box; this.key = ''; this.plan = null; this.was = null; this.flash = {}; this.drawnAt = -1;
  }

  /** How hurt each part is, 0 to 1: her hull, each mast and its canvas, each gun's place. */
  harm(p) {
    const parts = { [HULL]: hullHarm(p) };
    MASTS.forEach((m, k) => {
      if (!p.mastNames.includes(m)) return;
      const rigs = p.rigs.filter((r) => r.mast === m), hp = rigs.length ? rigs.reduce((a, r) => a + r.hp, 0) / rigs.length : 100;
      parts[MASTED + k] = p.felled[m] ? 1 : Math.max(0, Math.min(1, (100 - hp) / 70));
    });
    for (const side of [1, -1]) (p.gunsUp[side] || []).forEach((up, g) => { parts[GUNS + (side > 0 ? 0 : 16) + g] = up ? 0 : 1; });
    return parts;
  }

  draw(p, t) {
    // her sails as she has them: each group set (a bit each) once it is more than half let fall
    const sails = (p.set?.[0] ?? 1) > 0.5 | ((p.set?.[1] ?? 1) > 0.5) << 1;
    const art = (CLASSES[p.cls] || CLASSES.sloop).art, look = fitLook(p.loadout), key = [art, sails, JSON.stringify(look)].join(' ');
    if (key !== this.key) {
      const ship = [art, JSON.stringify(look)].join(' '), same = ship === this.ship;
      this.key = key; this.ship = ship;
      if (!same) { this.plan = null; this.was = null; }            // the same ship with her sails changed: keep her till it is ready
      if (!plans.has(key)) plans.set(key, makePlan(art, look.fits, look, sails));
      plans.get(key).then((plan) => { if (this.key === key) { this.plan = plan; this.size(); this.drawnAt = -1; } })
        .catch((e) => console.error('The ship plan could not be drawn:', e));
    }
    const plan = this.plan;
    if (!plan) return;
    const parts = this.harm(p);
    // a part struck since last time flashes
    if (this.was) for (const k in parts) if (parts[k] > (this.was[k] ?? 0) + 0.004) this.flash[k] = t;
    this.was = parts;
    const flashing = Object.values(this.flash).some((s) => t - s < FLASH);
    const sig = JSON.stringify(parts) + (p.fire > 0 ? Math.floor(t * 10) : '');
    if (!flashing && sig === this.sig && this.drawnAt >= 0) return;
    this.sig = sig; this.drawnAt = t;
    const { W, H } = plan, g = this.canvas.getContext('2d'), img = g.createImageData(W, H), d = img.data;
    const v = view(plan, MASTS.reduce((m, name, k) => m | (p.felled[name] ? 1 << k : 0), 0));
    for (let i = 0, n = W * H; i < n; i++) {
      if (v.z[i] < 0) continue;
      const a = v.area[i];
      let [r, gg, b] = [v.lit[i * 3], v.lit[i * 3 + 1], v.lit[i * 3 + 2]];
      const harm = parts[a] || 0, f = this.flash[a] !== undefined && t - this.flash[a] < FLASH ? 1 - (t - this.flash[a]) / FLASH : 0;
      // the redder the worse: her hull, hurt all over, only tinted; a part lost (a gun off its carriage, a mast down)
      // deep red; a fresh hit flashes
      let k = harm > 0.01 ? (a === HULL ? 0.1 + 0.45 * harm : 0.3 + 0.55 * harm) : 0;
      k = Math.min(0.92, k + 0.5 * f);
      if (k > 0) {
        // dithered at the edge of each step, so the tint reads as pixels laid on her and not a wash
        const x = i % W, y = (i / W) | 0;
        k += (BAYER[(y & 3) * 4 + (x & 3)] - 0.5) * 0.12;
        [r, gg, b] = redden(r, gg, b, Math.max(0, Math.min(1, k)));
      }
      d[i * 4] = r; d[i * 4 + 1] = gg; d[i * 4 + 2] = b; d[i * 4 + 3] = 255;
    }
    // fire on her deck: little pixel flames, more of them the more she burns, each flickering between its two shapes
    if (p.fire > 0) {
      const cells = v.decks, n = Math.min(5, 1 + Math.floor(p.fire * 6)), spots = [];
      for (let j = 0; spots.length < n && j < 40; j++) {
        const i = cells[Math.floor(hash(j, 5, 11) * cells.length)];
        if (i !== undefined && spots.every((q) => Math.abs(q % W - i % W) + Math.abs(((q / W) | 0) - ((i / W) | 0)) > 10)) spots.push(i);
      }
      spots.forEach((i, j) => {
        const rows = FLAME[(Math.floor(t * 7 + j * 0.6)) % 2], fx = i % W - 2, fy = ((i / W) | 0) - rows.length + 1;
        rows.forEach((row, y) => [...row].forEach((ch, x) => {
          const c = FLAME_INK[ch], X = fx + x, Y = fy + y;
          if (!c || X < 0 || Y < 0 || X >= W || Y >= H) return;
          const k = (Y * W + X) * 4;
          d[k] = c[0]; d[k + 1] = c[1]; d[k + 2] = c[2]; d[k + 3] = 255;
        }));
      });
    }
    // a white rim a texel wide round her, so she stands off the parchment as a cut-out
    const own = new Uint8Array(W * H);
    for (let i = 0; i < W * H; i++) own[i] = d[i * 4 + 3] > 0 ? 1 : 0;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = y * W + x;
      if (own[i]) continue;
      let near = false;
      for (let dy = -1; dy <= 1 && !near; dy++) for (let dx = -1; dx <= 1; dx++) {
        const X = x + dx, Y = y + dy;
        if (X >= 0 && Y >= 0 && X < W && Y < H && own[Y * W + X]) { near = true; break; }
      }
      if (near) { d[i * 4] = RIM[0]; d[i * 4 + 1] = RIM[1]; d[i * 4 + 2] = RIM[2]; d[i * 4 + 3] = 255; }
    }
    g.putImageData(img, 0, 0);
  }

  /** The canvas a texel a pixel, shown at whole device pixels to the texel, as large as fits the box. */
  size() {
    const { W, H } = this.plan, dpr = window.devicePixelRatio || 1;
    const k = Math.max(1, Math.floor(Math.min(this.box[0] * dpr / W, this.box[1] * dpr / H)));
    this.canvas.width = W; this.canvas.height = H;
    this.canvas.style.width = `${W * k / dpr}px`; this.canvas.style.height = `${H * k / dpr}px`;
  }
}

/** Her hull's harm, 0 to 1. */
function hullHarm(p) { return Math.max(0, Math.min(1, (100 - p.hull) / 100)); }
// for looking at a plan on its own in a browser
export { makePlan, view };
