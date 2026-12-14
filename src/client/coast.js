/**
 * The coast as the land shader draws it (src/shaders.js, coast()): the chart's
 * distance field roughened by the same noise, and the dry ground a voyage's
 * forts and villages stand on. The chart's own distance (src/sim/chart.js) is
 * the coast the ships sail by; this is the one people see, which can lie a fair
 * way off it round a site, so it is what a boat running up a beach must find.
 *
 * Coves are left out: they have their own coast, and no landing party goes there.
 */

// the shader's integer hash (PCG) on the bits of a pair of floats
const f32 = new Float32Array(2), u32 = new Uint32Array(f32.buffer);
const mul = (a, b) => Math.imul(a, b) >>> 0;
function hash(x, y) {
  f32[0] = x; f32[1] = y;
  let a = (mul(u32[0], 1664525) + 1013904223) >>> 0, b = (mul(u32[1], 1664525) + 1013904223) >>> 0;
  a = (a + mul(b, 1664525)) >>> 0; b = (b + mul(a, 1664525)) >>> 0;
  a = (a ^ (a >>> 16)) >>> 0; b = (b ^ (b >>> 16)) >>> 0;
  a = (a + mul(b, 1664525)) >>> 0;
  return a / 4294967296;
}

function vnoise(x, y) {
  const ix = Math.floor(x), iy = Math.floor(y);
  let fx = x - ix, fy = y - iy;
  fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
  const a = hash(ix, iy), b = hash(ix + 1, iy), c = hash(ix, iy + 1), d = hash(ix + 1, iy + 1);
  return (a + (b - a) * fx) * (1 - fy) + (c + (d - c) * fx) * fy;
}

function fbm(x, y) {
  let a = 0.5, s = 0;
  for (let i = 0; i < 4; i++) { s += a * vnoise(x, y); x = x * 2.03 + 17; y = y * 2.03 + 17; a *= 0.5; }
  return s;
}

/**
 * chart: src/sim/chart.js; sites: [[x, y, radius]] as given to the renderer's
 * setChart; rough: as given to it too. Returns (x, y) -> the drawn coast's
 * signed distance, negative ashore, in art px.
 */
export function drawnCoast(chart, sites = [], rough = 1) {
  const drawn = (x, y) => {
    let d = chart.dist(x, y) + ((fbm(x * 0.018, y * 0.018) - 0.5) * 26 + (vnoise(x * 0.11, y * 0.11) - 0.5) * 5) * rough;
    // the ground a site stands on: just past its walls all round, running out farther in lobes, and faired into the
    // shore on either side (the land shader's coast(), in src/shaders.js)
    let lobe = null, edge = 0;
    for (const [sx, sy, r] of sites) {
      const far = Math.hypot(x - sx, y - sy) - r * 1.12 - 6;
      if (far > 120 + r) continue;
      if (lobe === null) { lobe = smooth(0.32, 0.72, fbm(x * 0.019 + 41, y * 0.019 + 41)); edge = (fbm(x * 0.05 + 17, y * 0.05 + 17) - 0.5) * 10; }
      d = fair(d, far - lobe * (r * 0.5 + 8) + edge, 36);
    }
    return d;
  };
  // the shader's siteClear(): 1 on a site, fading to 0 a little way beyond its walls
  drawn.clear = (x, y) => {
    let c = 0;
    for (const [sx, sy, r] of sites) c = Math.max(c, 1 - smooth(r * 1.25, r * 2.2, Math.hypot(x - sx, y - sy)));
    return c;
  };
  return drawn;
}

/** Two shores run into one: the corner where they meet is filled in over about k px (the shader's fair()). */
const fair = (a, b, k) => { const h = Math.min(1, Math.max(0, 0.5 + 0.5 * (b - a) / k)); return b + (a - b) * h - k * h * (1 - h); };
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const mix = (a, b, t) => a + (b - a) * t;

/**
 * How high the land shader raises the ground at a point, in art px (slices):
 * its beach, rising ground, hills, mountains and cliffs (src/shaders.js,
 * TERRAIN_FS), leaving out the rivers, the coves and the outcrops of rock. drawn: drawnCoast's
 * function; cliffs: the climate's cliffiness (CLIMATES[..].cliffs).
 */
export function groundHeight(drawn, cliffs, x, y) {
  const e = -drawn(x, y);
  if (e <= 0) return 0;
  // no cliff runs through a fort or a village: the ground there slopes up from its beach (drawn.clear, where it has sites)
  const cl = smooth(0.48 - cliffs, 0.76 - cliffs, fbm(x * 0.0015 + 31, y * 0.0015 + 31)) * (1 - (drawn.clear ? drawn.clear(x, y) : 0));
  const tall = smooth(0.12, 0.90, cl);
  const bw = mix(mix(8, 32, fbm(x * 0.004 + 5, y * 0.004 + 5)), 2, smooth(0.30, 0.95, cl)) + (vnoise(x * 0.15, y * 0.15) - 0.5) * 3;
  if (e < bw * 0.5) return 0;
  const hill = fbm(x * 0.0032 + 3, y * 0.0032 + 3);
  const rise = smooth(0, 1200, e);
  const mtn = Math.pow(rise, 1.3) * smooth(0.48, 0.78, fbm(x * 0.0017 + 8, y * 0.0017 + 8)) * 34;
  const inland = smooth(0, 14, e - bw);
  let h = 1 + inland * (2 + 10 * smooth(0, 260, e - bw) * (0.4 + hill) + 18 * rise * hill * hill + mtn);
  const cliffH = (9 + 15 * vnoise(x * 0.012, y * 0.012)) * tall;
  const steep = mix(1, 4, smooth(0.25, 0.85, tall));
  return Math.max(h, Math.min(h * 0.4 + cliffH, Math.max(0, e - bw) * steep));
}
