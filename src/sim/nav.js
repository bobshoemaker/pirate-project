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
    const { w, h } = this;
    const g = new Float32Array(w * h).fill(Infinity), from = new Int32Array(w * h).fill(-1);
    const closed = new Uint8Array(w * h);
    const bx = b % w, by = (b / w) | 0;
    const heur = (i) => { const dx = Math.abs(i % w - bx), dy = Math.abs(((i / w) | 0) - by); return Math.max(dx, dy) + 0.414 * Math.min(dx, dy); };
    // a binary heap of [f, cell]
    const heap = [];
    const push = (f, i) => {
      heap.push([f, i]);
      let k = heap.length - 1;
      while (k > 0) { const p = (k - 1) >> 1; if (heap[p][0] <= heap[k][0]) break; [heap[p], heap[k]] = [heap[k], heap[p]]; k = p; }
    };
    const pop = () => {
      const top = heap[0], last = heap.pop();
      if (heap.length) {
        heap[0] = last;
        let k = 0;
        while (true) {
          const l = k * 2 + 1, r = l + 1;
          let m = k;
          if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
          if (r < heap.length && heap[r][0] < heap[m][0]) m = r;
          if (m === k) break;
          [heap[m], heap[k]] = [heap[k], heap[m]]; k = m;
        }
      }
      return top;
    };
    g[a] = 0;
    push(heur(a), a);
    const DIRS = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, 1.414], [1, -1, 1.414], [-1, 1, 1.414], [-1, -1, 1.414]];
    let found = false;
    while (heap.length) {
      const [, i] = pop();
      if (closed[i]) continue;
      if (i === b) { found = true; break; }
      closed[i] = 1;
      const x = i % w, y = (i / w) | 0;
      for (const [dx, dy, c] of DIRS) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const n = ny * w + nx;
        if (!this.open[n] || closed[n]) continue;
        // no cutting the corner of a headland
        if (dx && dy && (!this.open[y * w + nx] || !this.open[ny * w + x])) continue;
        const ng = g[i] + c;
        if (ng < g[n]) { g[n] = ng; from[n] = i; push(ng + heur(n), n); }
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
