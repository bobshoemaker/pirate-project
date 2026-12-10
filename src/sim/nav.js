/**
 * Sea routes for the NPC ships: A* over a coarse grid of open water, then
 * pulled tight so they sail straight legs between headlands. Routes between
 * the same two places are worked out once and remembered.
 */
const NAV = 160;          // art px per grid cell
const CLEAR = 80;         // a cell is open water if its centre is this far from the land
const LEG_MARGIN = 70;    // a straightened leg keeps this far off the land

export class Nav {
  constructor(chart) {
    this.chart = chart;
    this.w = Math.ceil(chart.w * 32 / NAV);
    this.h = Math.ceil(chart.h * 32 / NAV);
    this.open = new Uint8Array(this.w * this.h);
    for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w; x++) {
      this.open[y * this.w + x] = chart.dist((x + 0.5) * NAV, (y + 0.5) * NAV) > CLEAR ? 1 : 0;
    }
    this.cache = new Map();
  }

  cellOf(x, y) {
    return [Math.min(this.w - 1, Math.max(0, Math.floor(x / NAV))), Math.min(this.h - 1, Math.max(0, Math.floor(y / NAV)))];
  }

  /** The nearest open cell to a point, searching outwards. */
  nearestOpen(x, y) {
    const [cx, cy] = this.cellOf(x, y);
    for (let r = 0; r < 20; r++) {
      let best = -1, bd = Infinity;
      for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) {
        if (Math.max(Math.abs(i), Math.abs(j)) !== r) continue;
        const gx = cx + i, gy = cy + j;
        if (gx < 0 || gy < 0 || gx >= this.w || gy >= this.h || !this.open[gy * this.w + gx]) continue;
        const d = Math.hypot((gx + 0.5) * NAV - x, (gy + 0.5) * NAV - y);
        if (d < bd) { bd = d; best = gy * this.w + gx; }
      }
      if (best >= 0) return best;
    }
    return -1;
  }

  /** A list of waypoints from one point to another, or null if the sea doesn't join them. */
  route(x0, y0, x1, y1, key = null) {
    if (key && this.cache.has(key)) return this.cache.get(key).map((p) => p.slice());
    const a = this.nearestOpen(x0, y0), b = this.nearestOpen(x1, y1);
    if (a < 0 || b < 0) return null;
    const { w, h } = this, n = w * h;
    // search buffers kept between routes: a cell's g and from count only if its stamp is this search's
    if (!this.g) {
      this.g = new Float32Array(n); this.from = new Int32Array(n); this.stamp = new Uint32Array(n);
      this.heapF = new Float32Array(1024); this.heapI = new Int32Array(1024); this.search = 0;
    }
    const { g, from, stamp, open } = this;
    const run = ++this.search * 2, done = run + 1;      // stamp run: g is set; done: closed
    const bx = b % w, by = (b / w) | 0;
    const heur = (i) => { const dx = Math.abs(i % w - bx), dy = Math.abs(((i / w) | 0) - by); return dx > dy ? dx + 0.414 * dy : dy + 0.414 * dx; };
    // a binary heap of (f, cell) in two typed arrays
    let hf = this.heapF, hi = this.heapI, size = 0;
    const push = (f, i) => {
      if (size === hf.length) {
        const nf = new Float32Array(size * 2), ni = new Int32Array(size * 2);
        nf.set(hf); ni.set(hi); this.heapF = hf = nf; this.heapI = hi = ni;
      }
      let k = size++;
      while (k > 0) {
        const p = (k - 1) >> 1;
        if (hf[p] <= f) break;
        hf[k] = hf[p]; hi[k] = hi[p]; k = p;
      }
      hf[k] = f; hi[k] = i;
    };
    const pop = () => {
      const top = hi[0], lf = hf[--size], li = hi[size];
      let k = 0;
      while (true) {
        const l = k * 2 + 1;
        if (l >= size) break;
        const m = l + 1 < size && hf[l + 1] < hf[l] ? l + 1 : l;
        if (hf[m] >= lf) break;
        hf[k] = hf[m]; hi[k] = hi[m]; k = m;
      }
      hf[k] = lf; hi[k] = li;
      return top;
    };
    g[a] = 0; from[a] = -1; stamp[a] = run;
    push(heur(a), a);
    const DX = [1, -1, 0, 0, 1, 1, -1, -1], DY = [0, 0, 1, -1, 1, -1, 1, -1], COST = [1, 1, 1, 1, 1.414, 1.414, 1.414, 1.414];
    let found = false;
    while (size) {
      const i = pop();
      if (stamp[i] === done) continue;
      if (i === b) { found = true; break; }
      stamp[i] = done;
      const x = i % w, y = (i / w) | 0, gi = g[i];
      for (let d = 0; d < 8; d++) {
        const dx = DX[d], dy = DY[d], nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const c = ny * w + nx;
        if (!open[c] || stamp[c] === done) continue;
        // no cutting the corner of a headland
        if (dx && dy && (!open[y * w + nx] || !open[ny * w + x])) continue;
        const ng = gi + COST[d];
        if (stamp[c] !== run || ng < g[c]) { g[c] = ng; from[c] = i; stamp[c] = run; push(ng + heur(c), c); }
      }
    }
    if (!found) return null;
    const cells = [];
    for (let i = b; i >= 0; i = from[i]) cells.push([(i % w + 0.5) * NAV, (((i / w) | 0) + 0.5) * NAV]);
    cells.reverse();
    cells.push([x1, y1]);
    // pull the string tight: from each waypoint, skip ahead to the furthest one in clear sight
    const pts = [[x0, y0]];
    let k = 0;
    const all = [[x0, y0], ...cells];
    while (k < all.length - 1) {
      let j = all.length - 1;
      while (j > k + 1 && !this.chart.clear(all[k][0], all[k][1], all[j][0], all[j][1], LEG_MARGIN)) j--;
      pts.push(all[j]);
      k = j;
    }
    pts.shift();
    if (key) this.cache.set(key, pts.map((p) => p.slice()));
    return pts;
  }
}
