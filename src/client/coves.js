/**
 * The captains' coves as they are seen from the sea: a sketch of each one's
 * inside on the real shore (src/sim/hideout.js markOf). A lagoon the shape of
 * its bay is let into the coast, its sea stacks stand off it as rocks, and
 * its buildings stand round the lagoon on the sides its captain put them on.
 * The land shader draws the lagoon, from the coast handed to
 * it here (flats and fields); the buildings are their own sprite stacks.
 * Worked out in the background by src/client/coveworker.js, then kept.
 */
import { MARK, markOf, markToWorld, coveFor } from '../sim/hideout.js';
import { unpackLevels } from '../sim/bases.js';

/** The art for a building at a level, if it has any there; the walls are a gatehouse. */
const artFor = (id, n) => (id === 'palisade' ? (n ? `cove_gate_${n}` : null) : id === 'slipway' && !n ? null : `cove_${id}_${n}`);

/**
 * A cove's sketch, from the chart and a public base: { field, placed }. field,
 * two bytes a world px over MARK.w by MARK.h: its coast with the lagoon
 * let in, as a distance (128 at the shore, a step every two px, more out to sea), and
 * how cleared the ground is round its buildings (0 not at all, 255 flat and bare); placed: its
 * buildings, [{ id, n, x, y, heading }] in the local frame.
 */
export function sketch(chart, b) {
  const cove = coveFor(chart, b), lv = unpackLevels(b.lv);
  const m = markOf(cove, b, chart, cove.cleanLayout(b.layout, lv, b.building));
  const field = new Uint8Array(MARK.w * MARK.h * 2);
  for (let y = 0; y < MARK.h; y++) for (let x = 0; x < MARK.w; x++) {
    const lx = MARK.x0 + x + 0.5, ly = MARK.y0 + y + 0.5, i = (y * MARK.w + x) * 2;
    field[i] = Math.max(1, Math.min(255, Math.round(128 + m.dist(lx, ly) / 2)));
    // how cleared the ground is: flat and bare of trees under each building, fading out into the country round it
    let c = 0;
    for (const p of m.placed) {
      const f = Math.min(1, Math.max(0, (Math.hypot(lx - p.x, ly - p.y) - p.r - 3) / 16));
      c = Math.max(c, 1 - f * f * (3 - 2 * f));
    }
    field[i + 1] = Math.round(c * 255);
  }
  return { field, islets: m.islets, placed: m.placed.map((p) => ({ id: p.id, n: lv[p.id] || 0, x: p.x, y: p.y, heading: p.heading })) };
}

const keyOf = (b) => `${b.id}:${Math.round(b.jx * 10)}:${Math.round(b.jy * 10)}:${Math.round(b.heading * 1000)}:` + JSON.stringify([b.layout || null, b.lv, b.building || null]);

export class SeaCoves {
  /** chart: the sea's (src/sim/chart.js); tex: the loaded art by name. */
  constructor(chart, tex) {
    this.chart = chart; this.tex = tex;
    this.done = new Map();             // key -> { field, placed }, or 'wait' while it is worked out
    this.last = new Map();             // base id -> its last sketch, shown while a new one is worked out
    this.queue = [];                   // what to work out next when there's no worker
    this.changed = false;
    try {
      this.worker = new Worker(new URL('./coveworker.js', import.meta.url), { type: 'module' });
      this.worker.onmessage = ({ data }) => this.got(data.key, data);
      this.worker.onerror = () => {      // no module workers here: work them out on the main thread instead
        this.worker = null;
        for (const [k, v] of this.done) if (v === 'wait') this.done.delete(k);
      };
    } catch { this.worker = null; }
  }

  got(key, r) { this.done.set(key, { field: r.field, placed: r.placed, islets: r.islets }); this.changed = true; }

  /** Start on these coves (nearest first), so they're ready by the time they're in sight. */
  want(list) {
    for (const b of list) {
      const key = keyOf(b);
      if (this.done.has(key)) continue;
      this.done.set(key, 'wait');
      const pub = { id: b.id, jx: b.jx, jy: b.jy, heading: b.heading, lv: b.lv, layout: b.layout || null, building: b.building || null };
      if (this.worker) this.worker.postMessage({ key, b: pub });
      else this.queue.push({ key, b: pub });
    }
  }

  /** Each frame: with no worker, work out one cove at most. */
  tick() {
    const job = this.queue.shift();
    if (job) this.got(job.key, sketch(this.chart, job.b));
  }

  /** A cove's sketch, once worked out (the last one while it changes), or null. */
  get(b) {
    const s = this.done.get(keyOf(b));
    if (s && s !== 'wait') { this.last.set(b.id, s); return s; }
    return this.last.get(b.id) || null;
  }

  /** The sprite stacks of one cove: its buildings, at the level built, and scaffolding where work is in hand. */
  stacks(b) {
    const s = this.get(b), out = [];
    if (!s) return out;
    const turn = b.heading - Math.PI / 2;
    s.islets.forEach((q, i) => {
      // its sea stacks: rocks standing out of the water, with the surf round them
      const t = this.tex[`rocks_${(b.id.length + i) % 3}`];
      if (!t) return;
      const [x, y] = markToWorld(b, q.x, q.y);
      out.push({ tex: t, x, y, heading: b.heading + i * 2.1, size: Math.min(1, (q.r * 2.4) / t.w), ao: 3, shallows: false, foamRing: 0.42 });
    });
    for (const p of s.placed) {
      const [x, y] = markToWorld(b, p.x, p.y);
      for (const name of [artFor(p.id, p.n), b.building === p.id ? 'cove_scaffold' : null]) {
        const t = name && this.tex[name];
        if (t) out.push({ tex: t, x, y, heading: p.heading + turn, ao: name === 'cove_scaffold' ? 0 : 2, shallows: false, foamRing: 0 });
      }
    }
    return out;
  }
}
