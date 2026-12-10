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
  return (x, y) => {
    let d = chart.dist(x, y) + ((fbm(x * 0.018, y * 0.018) - 0.5) * 26 + (vnoise(x * 0.11, y * 0.11) - 0.5) * 5) * rough;
    for (const [sx, sy, r] of sites) {
      d = Math.min(d, Math.hypot(x - sx, y - sy) - r * 1.15 - 8 + (fbm(x * 0.05 + 17, y * 0.05 + 17) - 0.5) * 10);
    }
    return d;
  };
}
