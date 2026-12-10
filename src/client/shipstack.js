/**
 * The ship's real model, for the inventory: the same slice strips the game
 * stacks at sea (assets/<class>.png and its rigs), drawn big.
 *
 * At sea the stack shader (src/shaders.js) draws a voxel to about a screen
 * pixel. Here every voxel is several pixels across, so each slice is drawn as a
 * turned, squashed quad and repeated up through its own thickness, which gives
 * the slices sides. The lighting is the shader's, worked out once per texel from
 * the normal strip: the same five flat steps, cool in shadow and warm in light,
 * the darkening at the waterline, lantern yellow left lit.
 *
 * The hold is cut out of the real voxels. Everything that would hide the hold's
 * floor from this camera is taken away: the deck over it, the near side of the
 * hull, whatever of the stern or bow stands in the way. What the cut lays bare
 * is planked as the inside of a hull. Masts, shrouds, sails and the rigs go on a
 * layer of their own, drawn over the cargo, which the stage fades out when the
 * camera goes down into the hold; a mast that stood on the deck that was cut
 * away is carried on down to the hold's floor, where a mast is stepped.
 *
 * Coordinates: a slice is w by h voxels, u across and v along, nose at +v; z is
 * the slice, counted up from the water. On the screen a voxel at (u, v, z),
 * measured from the hull's centre, lies at
 *   x = u cos(yaw) - v sin(yaw),  y = (u sin(yaw) + v cos(yaw)) * SQUASH - z * LIFT
 * which is how the game's camera sees a ship (SQUASH and SPACING in src/renderer.js).
 */
import manifest from '../../assets/manifest.js';

export const SQUASH = 0.75;      // the camera's pitch, as at sea
export const LIFT = 1;           // screen voxels of lift per slice, as at sea (SPACING / res)
export const FLOOR_Z = 3;        // the slice the hold's floor is: the grid lies on top of it
const AO = 10;                   // slices above the water that are darkened (a ship's ao of 5, at res 2)
const MAX_SIDE = 2200;           // px: the longest side a layer's canvas may have

const loadImage = (src) => new Promise((resolve, reject) => {
  const img = new Image();
  img.onload = () => resolve(img);
  img.onerror = () => reject(new Error('Could not load ' + src));
  img.src = new URL(src, document.baseURI).href;
});
function pixels(img) {
  const c = document.createElement('canvas');
  c.width = img.width; c.height = img.height;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(img, 0, 0);
  return g.getImageData(0, 0, img.width, img.height).data;
}
async function loadStack(name) {
  const m = manifest[name];
  const [a, n, t] = await Promise.all([m.file, m.normals, m.tags].map((f) => (f ? loadImage(f) : null)));
  return { name, m, w: m.w, h: m.h, count: m.count, cols: m.cols, aw: a.width, ah: a.height, rgba: pixels(a), nrm: pixels(n), tags: t ? pixels(t) : null };
}
const ships = new Map();
/** A class's hull and rigs, as loaded pixels: { hull, rigs }. Loaded once. */
export function loadShip(art) {
  if (!ships.has(art)) {
    const rigs = Object.keys(manifest).filter((k) => manifest[k].parent === art);
    ships.set(art, Promise.all([art, ...rigs].map(loadStack)).then(([hull, ...r]) => ({ art, hull, rigs: r })));
  }
  return ships.get(art);
}

/** Where a slice's texel is in its atlas's pixel data. */
const at = (s, z, u, v) => ((Math.floor(z / s.cols) * s.h + v) * s.aw + (z % s.cols) * s.w + u) * 4;

/**
 * Fit a hold of cols by rows cells into the hull: square cells of c voxels, as big as
 * will go inside the hull at the floor's level, centred on the keel in the waist. The
 * grid's columns run across the beam and its rows along the keel, or the other way
 * about if that lets the cells be bigger.
 * Returns { c, u0, v0, nu, nv, keelRows }: the rectangle in voxels and its cells each way.
 */
export function fitHold(hull, cols, rows) {
  const { w, h, m } = hull, res = m.res || 1;
  const solid = (u, v) => u >= 0 && v >= 0 && u < w && v < h && hull.rgba[at(hull, FLOOR_Z, u, v) + 3] > 127 && hull.rgba[at(hull, FLOOR_Z + 1, u, v) + 3] > 127;
  // the waist: where the rail is lowest
  const rail = m.hull?.rail || [[0, 0, 0]], low = rail.reduce((a, b) => (b[2] < a[2] ? b : a));
  const waist = h / 2 + (low[0] + low[1]) / 2 * res;
  let best = null;
  for (const keelRows of rows === cols ? [true] : [true, false]) {
    const nu = keelRows ? cols : rows, nv = keelRows ? rows : cols;
    for (let c = 8; c >= 2; c--) {
      const U = nu * c, V = nv * c, u0 = Math.round(w / 2 - U / 2);
      const fits = (v0) => {
        for (let v = v0 - 2; v <= v0 + V + 1; v++) if (!solid(u0 - 2, v) || !solid(u0 + U + 1, v)) return false;
        return true;
      };
      let v0 = null;
      for (let d = 0; d < h && v0 == null; d++) for (const t of [Math.round(waist - V / 2) + d, Math.round(waist - V / 2) - d]) if (fits(t)) { v0 = t; break; }
      if (v0 == null) continue;
      if (!best || c > best.c) best = { c, u0, v0, nu, nv, keelRows };
      break;
    }
  }
  return best || { c: 2, u0: Math.round(w / 2 - cols), v0: Math.round(h / 2 - rows), nu: cols, nv: rows, keelRows: true };
}

/** The shader's lighting: the dot of the normal with the light, in five flat steps. */
function shade(out, o, r, g, b, nx, ny, nz, L, V, zw, ao) {
  const len = Math.hypot(nx, ny, nz) || 1;
  nx /= len; ny /= len; nz /= len;
  const away = nx * V[0] + ny * V[1];           // what we can see is facing us
  if (away < 0) { nx -= 2 * away * V[0]; ny -= 2 * away * V[1]; }
  const d = (nx * L[0] + ny * L[1]) * 0.66 + nz * 0.75;
  let k, tr = 1, tg = 1, tb = 1;
  if (d > 0.86) { k = 1.14; tr = 1.04; tg = 1.02; tb = 0.95; }
  else if (d > 0.50) k = 1.05;
  else if (d > 0.12) k = 0.95;
  else if (d > -0.25) { k = 0.85; tr = 0.95; tg = 0.96; tb = 1.04; }
  else { k = 0.75; tr = 0.91; tg = 0.93; tb = 1.07; }
  if (ao > 0) k *= 0.74 + 0.26 * Math.min(1, Math.max(0, zw / ao));
  const glow = r > 237 && g > 204 && b < 191;   // lantern and window yellow stays lit
  out[o] = glow ? r * 1.08 : r * k * tr; out[o + 1] = glow ? g * 1.08 : g * k * tg; out[o + 2] = glow ? b * 1.08 : b * k * tb; out[o + 3] = 255;
}

/** The inside of the hull, where the cut lays it bare. */
const FLOOR = [[112, 74, 42], [94, 61, 33]], WALL = [[92, 60, 34], [76, 48, 27]], RIB = [44, 27, 15];

/**
 * Light a stack's texels and sort them into the two layers.
 * Returns { under, over }: atlases of the stack's own layout (null if empty), and
 * for each the box of what is set in every slice.
 */
function prepare(s, { L, V, set, zBase = 0, ao = 0, hold = null, yaw = 0, mastFeet = [], aloftZ = Infinity }) {
  const { w, h, count } = s, n = s.aw * s.ah * 4;
  const hull = !!hold;
  const under = hull ? new Uint8ClampedArray(n) : null, over = new Uint8ClampedArray(n);
  const sn = Math.sin(yaw), cs = Math.cos(yaw);
  // a voxel hides the floor point this far up the screen from it, for each slice it stands above the floor
  const du = -sn * LIFT / SQUASH, dv = -cs * LIFT / SQUASH;
  const R = hold && { u0: hold.u0 - 1, v0: hold.v0 - 1, u1: hold.u0 + hold.nu * hold.c + 1, v1: hold.v0 + hold.nv * hold.c + 1 };
  const cut = hull ? new Uint8Array(w * h * count) : null;     // 1: taken away to show the hold
  const kindOf = (i) => (s.tags ? s.tags[i] : 0);
  const isCut = (u, v, z) => {
    if (z <= FLOOR_Z) return false;
    const k = (z - FLOOR_Z - 1), qu = u + 0.5 + du * k, qv = v + 0.5 + dv * k;
    return qu >= R.u0 && qu < R.u1 && qv >= R.v0 && qv < R.v1;
  };
  if (hull) for (let z = FLOOR_Z + 1; z < count; z++) for (let v = 0; v < h; v++) for (let u = 0; u < w; u++) {
    const j = (z * h + v) * w + u;
    if (isCut(u, v, z)) cut[j] = 1;
    // and over the hold itself, whatever stood on something that was taken away goes with it
    else if (z > FLOOR_Z + 1 && u >= R.u0 && u < R.u1 && v >= R.v0 && v < R.v1 && cut[j - w * h] && s.rgba[at(s, z - 1, u, v) + 3] > 127 && kindOf(at(s, z - 1, u, v)) !== 6) cut[j] = 1;
  }
  const wasCut = (u, v, z) => u >= 0 && v >= 0 && u < w && v < h && z < count && cut[(z * h + v) * w + u] === 1;
  for (let z = 0; z < count; z++) {
    for (let v = 0; v < h; v++) {
      for (let u = 0; u < w; u++) {
        const i = at(s, z, u, v);
        if (s.rgba[i + 3] < 128) continue;
        const kind = kindOf(i);
        if ((kind === 1 || kind === 2) && !set) continue;         // sails: set, or furled on their yards
        if ((kind === 3 || kind === 4) && set) continue;
        // masts, shrouds and sails, and whoever stands in the tops, go on the layer aloft
        const aloft = !hull || kind === 6 || (kind >= 1 && kind <= 4) || z > aloftZ;
        if (!aloft && cut[(z * h + v) * w + u]) continue;
        const out = aloft ? over : under;
        let r = s.rgba[i], g = s.rgba[i + 1], b = s.rgba[i + 2];
        let nx = s.nrm[i] / 127.5 - 1, ny = s.nrm[i + 1] / 127.5 - 1, nz = s.nrm[i + 2] / 127.5 - 1;
        if (hull && !aloft) {
          // laid bare by the cut: the floor of the hold, or the inside of her planking
          const inside = u >= hold.u0 - 1 && u <= hold.u0 + hold.nu * hold.c && v >= hold.v0 - 1 && v <= hold.v0 + hold.nv * hold.c;
          const wx = (wasCut(u + 1, v, z) ? 1 : 0) - (wasCut(u - 1, v, z) ? 1 : 0), wy = (wasCut(u, v + 1, z) ? 1 : 0) - (wasCut(u, v - 1, z) ? 1 : 0);
          const side = wasCut(u + 1, v, z) || wasCut(u - 1, v, z) || wasCut(u, v + 1, z) || wasCut(u, v - 1, z);
          if (z === FLOOR_Z && inside) {
            [r, g, b] = FLOOR[(u % 3 === 0) ? 1 : 0]; nx = ny = 0; nz = 1;
          } else if (side) {
            const along = Math.abs(wx) >= Math.abs(wy) ? v : u;
            [r, g, b] = along % 7 === 3 ? RIB : WALL[z % 2];
            nx = wx; ny = wy; nz = wx || wy ? 0 : 1;
          } else if (wasCut(u, v, z + 1)) {
            [r, g, b] = WALL[0]; nx = ny = 0; nz = 1;
          }
        }
        shade(out, i, r, g, b, nx, ny, nz, L, V, z + zBase, ao);
      }
    }
  }
  // a mast whose deck was cut from under it goes on down to the floor
  for (const [mu, mv, base] of mastFeet) {
    if (!wasCut(Math.floor(mu), Math.floor(mv), base) && !wasCut(Math.floor(mu), Math.floor(mv), base - 1)) continue;
    for (let dvv = -3; dvv <= 3; dvv++) for (let duu = -3; duu <= 3; duu++) {
      const u = Math.floor(mu) + duu, v = Math.floor(mv) + dvv;
      if (u < 0 || v < 0 || u >= w || v >= h) continue;
      const src = at(s, base + 2, u, v);
      if (over[src + 3] === 0 || kindOf(src) !== 6) continue;
      for (let z = FLOOR_Z + 1; z <= base + 1; z++) { const dst = at(s, z, u, v); if (over[dst + 3] === 0) over.set(over.subarray(src, src + 4), dst); }
    }
  }
  const boxes = (data) => {
    const out = [];
    for (let z = 0; z < count; z++) {
      let x0 = w, y0 = h, x1 = -1, y1 = -1;
      for (let v = 0; v < h; v++) for (let u = 0; u < w; u++) if (data[at(s, z, u, v) + 3]) { if (u < x0) x0 = u; if (u > x1) x1 = u; if (v < y0) y0 = v; if (v > y1) y1 = v; }
      out.push(x1 < 0 ? null : [x0, y0, x1 - x0 + 1, y1 - y0 + 1]);
    }
    return out;
  };
  const canvasOf = (data) => {
    const c = document.createElement('canvas');
    c.width = s.aw; c.height = s.ah;
    c.getContext('2d').putImageData(new ImageData(data, s.aw, s.ah), 0, 0);
    return c;
  };
  return {
    under: under && { img: canvasOf(under), boxes: boxes(under) },
    over: { img: canvasOf(over), boxes: boxes(over) },
  };
}

/**
 * Draw a ship: { under, over } canvases (the hull with her hold cut open; the
 * masts, sails and rigs), `scale` canvas px to the voxel, and where the canvases
 * lie: `x0`, `y0` their top left corner in screen voxels from the hull's centre,
 * `wv`, `hv` their size in voxels. opts: yaw (radians), set (sails set or furled),
 * hold (from fitHold).
 */
export function drawShip(ship, { yaw, set, hold }) {
  const { hull, rigs } = ship, res = hull.m.res || 1;
  const cs = Math.cos(yaw), sn = Math.sin(yaw);
  // light from the upper left of the screen, the camera from screen-down: both turned into slice space
  const sun = [-0.78, -0.62];
  const L = [sun[0] * cs + sun[1] * sn, -sun[0] * sn + sun[1] * cs], V = [sn, cs];
  const mastFeet = rigs.filter((r) => r.m.mast && hull.m.mastBase?.[r.m.mast] != null)
    .map((r) => [hull.w / 2, hull.h / 2 + r.m.along * res, hull.m.mastBase[r.m.mast]]);
  const aloftZ = Math.max(...(hull.m.hull?.rail || [[0, 0, 8]]).map((r) => r[2])) * res + 16;
  const parts = [{ s: hull, off: 0, zBase: 0, ...prepare(hull, { L, V, set, ao: AO, hold, yaw, mastFeet, aloftZ }) }];
  for (const r of rigs) parts.push({ s: r, off: r.m.along * res, zBase: r.m.zBase || 0, ...prepare(r, { L, V, set, zBase: r.m.zBase || 0 }) });
  // every slice of every stack, lowest first: at one screen pixel the higher voxel is in front
  const list = { under: [], over: [] };
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of parts) for (const layer of ['under', 'over']) {
    const a = p[layer];
    if (!a) continue;
    a.boxes.forEach((b, z) => {
      if (!b) return;
      const lx = b[0] - p.s.w / 2, ly = b[1] - p.s.h / 2 + p.off, zz = z + p.zBase;
      list[layer].push({ img: a.img, sx: (z % p.s.cols) * p.s.w + b[0], sy: Math.floor(z / p.s.cols) * p.s.h + b[1], w: b[2], h: b[3], lx, ly, z: zz });
      for (const [x, y] of [[lx, ly], [lx + b[2], ly], [lx, ly + b[3]], [lx + b[2], ly + b[3]]]) {
        const X = x * cs - y * sn, Y = (x * sn + y * cs) * SQUASH;
        x0 = Math.min(x0, X); x1 = Math.max(x1, X); y0 = Math.min(y0, Y - (zz + 1) * LIFT); y1 = Math.max(y1, Y - zz * LIFT);
      }
    });
  }
  x0 = Math.floor(x0) - 2; y0 = Math.floor(y0) - 2; x1 = Math.ceil(x1) + 2; y1 = Math.ceil(y1) + 4;
  const wv = x1 - x0, hv = y1 - y0;
  const scale = Math.max(2, Math.min(8, Math.floor(MAX_SIDE / Math.max(wv, hv))));
  const canvas = () => {
    const c = document.createElement('canvas');
    c.width = wv * scale; c.height = hv * scale;
    const g = c.getContext('2d');
    g.imageSmoothingEnabled = false;
    return [c, g];
  };
  const byHeight = (a, b) => a.z - b.z;
  const ox = -x0 * scale, oy = -y0 * scale, a = scale * cs, b = scale * SQUASH * sn, cc = -scale * sn, d = scale * SQUASH * cs;
  const steps = Math.ceil(scale * LIFT);
  const stack = (g, items) => {
    for (const it of items) {
      // on the layer aloft, the hull rubs out whatever of the rigging stands behind it
      g.globalCompositeOperation = it.rub ? 'destination-out' : 'source-over';
      for (let k = 0; k < steps; k++) {
        g.setTransform(a, b, cc, d, ox, oy - it.z * scale * LIFT - k);
        g.drawImage(it.img, it.sx, it.sy, it.w, it.h, it.lx, it.ly, it.w, it.h);
      }
    }
  };
  list.under.sort(byHeight);
  const [under, gu] = canvas();
  if (list.under.length) {
    // her shadow on the water: the waterline slice, dark and soft, a little down the screen
    const it = list.under[0];
    gu.save();
    gu.shadowColor = 'rgba(12, 34, 48, 0.55)'; gu.shadowBlur = 3 * scale; gu.shadowOffsetX = 1.5 * scale; gu.shadowOffsetY = 2.5 * scale;
    gu.setTransform(a, b, cc, d, ox, oy);
    gu.drawImage(it.img, it.sx, it.sy, it.w, it.h, it.lx, it.ly, it.w, it.h);
    gu.restore();
  }
  stack(gu, list.under);
  const [over, go] = canvas();
  stack(go, list.over.concat(list.under.map((it) => ({ ...it, rub: true }))).sort(byHeight));
  return { under, over, scale, x0, y0, wv, hv };
}
