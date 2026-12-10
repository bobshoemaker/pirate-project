/**
 * The chart: where the land is.
 *
 * The coastlines (assets/chart.js) are polygons in world units. At start-up
 * they are rasterised into a signed distance field on a grid of CELL art px:
 * negative on land, positive at sea, zero on the shore. Bilinear lookups into
 * it give a smooth coast for collisions, for steering the NPC ships off the
 * rocks, and (as a texture) for drawing the land and its shallows.
 *
 * The same code runs on the server and in the browser, so both agree on where
 * a ship runs aground.
 */

// The sea the game covers, and the projection from longitude and latitude to
// world units: equirectangular, true to scale at 18°N, north up (y grows south).
export const BOUNDS = { west: -90, east: -59, south: 8, north: 28 };
export const SCALE = 4000;                               // art px per degree of latitude
const KX = SCALE * Math.cos(18 * Math.PI / 180);
export const WORLD_W = Math.ceil((BOUNDS.east - BOUNDS.west) * KX);
export const WORLD_H = Math.ceil((BOUNDS.north - BOUNDS.south) * SCALE);

export const project = (lon, lat) => [(lon - BOUNDS.west) * KX, (BOUNDS.north - lat) * SCALE];
export const unproject = (x, y) => [x / KX + BOUNDS.west, BOUNDS.north - y / SCALE];

/**
 * A frame: a stretch of the real world and how it maps onto world units, the
 * same way as the Caribbean above. Each voyage map (src/sim/maps.js) has its
 * own, true to scale at its middle latitude. bounds: { west, east, south, north }
 * in degrees; scale: art px per degree of latitude.
 */
export function makeFrame(bounds, scale, lat0 = (bounds.south + bounds.north) / 2) {
  const kx = scale * Math.cos(lat0 * Math.PI / 180);
  return {
    bounds, scale, kx,
    w: Math.ceil((bounds.east - bounds.west) * kx),
    h: Math.ceil((bounds.north - bounds.south) * scale),
    project: (lon, lat) => [(lon - bounds.west) * kx, (bounds.north - lat) * scale],
    unproject: (x, y) => [x / kx + bounds.west, bounds.north - y / scale],
  };
}
/** The Caribbean of the open world, as a frame. */
export const CARIBBEAN = makeFrame(BOUNDS, SCALE, 18);

export const CELL = 32;                                  // art px per distance-field cell
const FAR = 1e9;

/** Exact squared distance transform in one dimension (Felzenszwalb and Huttenlocher). */
function edt1(f, n, d, v, z) {
  let k = 0;
  v[0] = 0; z[0] = -FAR; z[1] = FAR;
  for (let q = 1; q < n; q++) {
    let s;
    while (true) {
      const p = v[k];
      s = ((f[q] + q * q) - (f[p] + p * p)) / (2 * q - 2 * p);
      if (s <= z[k] && k > 0) k--; else break;
    }
    if (s <= z[k]) { v[0] = q; z[0] = -FAR; z[1] = FAR; k = 0; continue; }
    k++; v[k] = q; z[k] = s; z[k + 1] = FAR;
  }
  k = 0;
  for (let q = 0; q < n; q++) {
    while (z[k + 1] < q) k++;
    const p = v[k];
    d[q] = (q - p) * (q - p) + f[p];
  }
}

/** Squared distance from every cell to the nearest cell where `mask` is set. */
function edt(mask, w, h) {
  const out = new Float32Array(w * h);
  // down each column first: a plain distance in cells to the nearest set cell above or below,
  // scanned a row at a time so it runs through memory in order
  for (let x = 0; x < w; x++) out[x] = mask[x] ? 0 : FAR;
  for (let y = 1; y < h; y++) {
    for (let x = 0, i = y * w; x < w; x++, i++) out[i] = mask[i] ? 0 : out[i - w] + 1;
  }
  for (let y = h - 2; y >= 0; y--) {
    for (let x = 0, i = y * w; x < w; x++, i++) if (out[i + w] + 1 < out[i]) out[i] = out[i + w] + 1;
  }
  for (let i = 0; i < w * h; i++) out[i] = out[i] >= FAR ? FAR : out[i] * out[i];
  // then along each row, the exact transform over those squared column distances
  const f = new Float64Array(w), d = new Float64Array(w), v = new Int32Array(w), z = new Float64Array(w + 1);
  for (let y = 0; y < h; y++) {
    const o = y * w;
    for (let x = 0; x < w; x++) f[x] = out[o + x];
    edt1(f, w, d, v, z);
    for (let x = 0; x < w; x++) out[o + x] = d[x];
  }
  return out;
}

export class Chart {
  /**
   * polys: flattened rings in world units, as in assets/chart.js.
   * frame: the stretch of the world they cover (makeFrame); the Caribbean if left out.
   */
  constructor(polys, frame = CARIBBEAN) {
    this.polys = polys;
    this.frame = frame;
    const w = this.w = Math.ceil(frame.w / CELL) + 1;
    const h = this.h = Math.ceil(frame.h / CELL) + 1;
    const land = new Uint8Array(w * h);
    // scanline fill at each cell's centre, polygon by polygon
    const xs = [];
    for (const p of polys) {
      let y0 = Infinity, y1 = -Infinity;
      for (let i = 1; i < p.length; i += 2) { y0 = Math.min(y0, p[i]); y1 = Math.max(y1, p[i]); }
      const r0 = Math.max(0, Math.floor(y0 / CELL)), r1 = Math.min(h - 1, Math.ceil(y1 / CELL));
      const n = p.length / 2;
      for (let r = r0; r <= r1; r++) {
        const cy = r * CELL;
        xs.length = 0;
        for (let i = 0, j = n - 1; i < n; j = i++) {
          const ay = p[j * 2 + 1], by = p[i * 2 + 1];
          if ((ay > cy) !== (by > cy)) {
            const ax = p[j * 2], bx = p[i * 2];
            xs.push(ax + (cy - ay) / (by - ay) * (bx - ax));
          }
        }
        xs.sort((a, b) => a - b);
        for (let k = 0; k + 1 < xs.length; k += 2) {
          if (xs[k + 1] <= xs[k]) continue;   // no width: an outline doubling back on itself (one runs up and down the chart's west edge)
          const c0 = Math.max(0, Math.ceil(xs[k] / CELL)), c1 = Math.min(w - 1, Math.floor(xs[k + 1] / CELL));
          for (let c = c0; c <= c1; c++) land[r * w + c] = 1;
        }
      }
    }
    this.land = land;
    // distance to land for sea cells, distance to the sea for land cells;
    // the shore lies half a cell between them
    const sea = new Uint8Array(w * h);
    for (let i = 0; i < w * h; i++) sea[i] = land[i] ? 0 : 1;
    const toLand = edt(land, w, h), toSea = edt(sea, w, h);
    const sdf = this.sdf = new Float32Array(w * h);
    for (let i = 0; i < w * h; i++) {
      sdf[i] = land[i] ? -(Math.sqrt(toSea[i]) - 0.5) * CELL : (Math.sqrt(toLand[i]) - 0.5) * CELL;
    }
  }

  /** Signed distance to the shore at a world point: negative on land. Beyond the chart's edge is open sea. */
  dist(x, y) {
    const gx = x / CELL, gy = y / CELL;
    const x0 = Math.floor(gx), y0 = Math.floor(gy);
    if (x0 < 0 || y0 < 0 || x0 >= this.w - 1 || y0 >= this.h - 1) {
      // off the chart: keep counting the distance from the nearest edge cell
      const cx = Math.min(this.w - 1, Math.max(0, Math.round(gx))), cy = Math.min(this.h - 1, Math.max(0, Math.round(gy)));
      return this.sdf[cy * this.w + cx] + Math.hypot(gx - cx, gy - cy) * CELL;
    }
    const fx = gx - x0, fy = gy - y0, i = y0 * this.w + x0, s = this.sdf;
    return (s[i] * (1 - fx) + s[i + 1] * fx) * (1 - fy) + (s[i + this.w] * (1 - fx) + s[i + this.w + 1] * fx) * fy;
  }

  isLand(x, y) { return this.dist(x, y) < 0; }

  /** The direction away from the land, as a unit vector. */
  normal(x, y) {
    const e = CELL * 0.5;
    const dx = this.dist(x + e, y) - this.dist(x - e, y), dy = this.dist(x, y + e) - this.dist(x, y - e);
    const l = Math.hypot(dx, dy) || 1;
    return [dx / l, dy / l];
  }

  /** Is the straight line between two points clear of anything closer than `margin` to the land? */
  clear(x0, y0, x1, y1, margin) {
    const d = Math.hypot(x1 - x0, y1 - y0), n = Math.ceil(d / (CELL * 0.75));
    for (let i = 0; i <= n; i++) {
      const t = i / (n || 1);
      if (this.dist(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t) < margin) return false;
    }
    return true;
  }

  /** The distance field as bytes for a texture: 128 on the shore, 2 art px a step, sea above. */
  bytes() {
    const out = new Uint8Array(this.w * this.h);
    for (let i = 0; i < out.length; i++) out[i] = Math.max(0, Math.min(255, Math.round(128 + this.sdf[i] / 2)));
    return out;
  }
}
