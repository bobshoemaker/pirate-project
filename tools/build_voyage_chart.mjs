// node tools/build_voyage_chart.mjs
// The overview is a chart of 1715, so its coasts are a chart-maker's, not a survey's:
// each shore is reduced to the capes, gulfs and peninsulas a pilot would have reported,
// joined in smooth strokes, and the islets no chart of the day carried are left off.
// Baked as horizontal spans, so the browser can use the game's own pixel chart brushes
// (src/client/voyagemap.js bends and inks them).
import { createRequire } from 'node:module';
import { writeFileSync } from 'node:fs';
import { feature } from 'topojson-client';

const atlas = createRequire(import.meta.url)('world-atlas/land-50m.json');
const { features } = feature(atlas, atlas.objects.land);
const bounds = { west: -38, east: 150, north: 72, south: -42 };
const w = 414, h = 252;
const KEEP = 0.7;          // islands smaller than this many square degrees are left off
const COARSE = 0.9;  // a continent's shore keeps only what stands this many degrees off the stroke through it
const STROKES = 3;         // how many times the corners are cut to round the strokes

const area = (ring) => { let a = 0; for (let i = 1; i < ring.length; i++) a += ring[i - 1][0] * ring[i][1] - ring[i][0] * ring[i - 1][1]; return Math.abs(a) / 2; };
/** Douglas and Peucker's reduction of an open run of points: keep what stands more than `tol` off the chord. */
function reduce(pts, tol) {
  const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop(), [ax, ay] = pts[a], [bx, by] = pts[b], len = Math.hypot(bx - ax, by - ay) || 1e-9;
    let worst = 0, at = -1;
    for (let i = a + 1; i < b; i++) {
      const dist = Math.abs((bx - ax) * (ay - pts[i][1]) - (ax - pts[i][0]) * (by - ay)) / len;
      if (dist > worst) { worst = dist; at = i; }
    }
    if (worst > tol) { keep[at] = 1; stack.push([a, at], [at, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}
/** A closed shore, generalized: reduced between its two farthest points, then its corners cut round (Chaikin). */
function sketch(ring, tol) {
  const pts = ring.slice(0, -1);
  let far = 0, fd = 0;
  for (let i = 1; i < pts.length; i++) { const dd = Math.hypot(pts[i][0] - pts[0][0], pts[i][1] - pts[0][1]); if (dd > fd) { fd = dd; far = i; } }
  let out = [...reduce(pts.slice(0, far + 1), tol).slice(0, -1), ...reduce([...pts.slice(far), pts[0]], tol).slice(0, -1)];
  if (out.length < 3) return null;
  for (let k = 0; k < STROKES; k++) {
    const next = [];
    for (let i = 0; i < out.length; i++) {
      const [ax, ay] = out[i], [bx, by] = out[(i + 1) % out.length];
      next.push([ax * 0.75 + bx * 0.25, ay * 0.75 + by * 0.25], [ax * 0.25 + bx * 0.75, ay * 0.25 + by * 0.75]);
    }
    out = next;
  }
  return [...out, out[0]];
}

const land = new Uint8Array(w * h);
/** Fill (or, for a sea inside the land, clear) one closed shore on the grid. */
function fill(ring, value) {
  const rows = Array.from({ length: h }, () => []);
  for (let i = 1; i < ring.length; i++) {
    const [a, b] = ring[i - 1], [c, d] = ring[i];
    if (b === d) continue;
    const y0 = (bounds.north - b) * h / (bounds.north - bounds.south);
    const y1 = (bounds.north - d) * h / (bounds.north - bounds.south);
    const start = Math.max(0, Math.ceil(Math.min(y0, y1) - 0.5));
    for (let y = start; y < h && y + 0.5 < Math.max(y0, y1); y++) {
      const lon = a + (c - a) * (y + 0.5 - y0) / (y1 - y0);
      rows[y].push(Math.round((lon - bounds.west) * w / (bounds.east - bounds.west)));
    }
  }
  rows.forEach((row, y) => {
    row.sort((p, q) => p - q);
    for (let i = 0; i + 1 < row.length; i += 2) {
      const x0 = Math.max(0, row[i]), x1 = Math.min(w, row[i + 1]);
      if (x1 > x0) land.fill(value, y * w + x0, y * w + x1);
    }
  });
}

// The narrow lands a stroke that coarse would lose, which the old charts drew broader than life:
// each a run of [lon, lat] points, laid down with a brush of the given radius in degrees.
const NARROW = [
  [1.3, [99, 10.5], [100, 8], [101.3, 5.5], [102.8, 3.5], [103.9, 1.8]],          // the Malay peninsula
  [1.3, [94.8, 4.8], [97.6, 1.4], [100.5, -1.7], [103.5, -5], [104.8, -6]],         // Sumatra
  [1.0, [107, -7.3], [109.5, -7.6], [112, -7.9], [114.3, -8.3]],                // Java
  [1.15, [11.5, 44.2], [12.8, 42.6], [14.5, 41], [16, 39.8], [16.3, 38.4]],          // Italy, and her heel
  [0.75, [16, 40.6], [18, 40.2]],
  [0.8, [14.2, 37.6]], [0.9, [9, 40.4], [9, 39.6]], [0.4, [24, 35.3], [26, 35.1]], [0.45, [33.2, 35]],   // Sicily, Sardinia, Candia, Cyprus
  [0.9, [21.5, 39.5], [22.3, 37.6]],                                                // the Morea
  [0.9, [9, 54.2], [9.2, 55.5], [9.8, 57.2]], [0.6, [11.8, 55.5]],                  // Jutland, and Zealand on the Sound
  [1.3, [131.5, 34.4], [133.5, 34.8], [136, 35.3], [138.5, 35.8], [140.2, 37.5], [141, 40.3]],   // Japan
  [1.1, [130.8, 33], [130.8, 31.8]],
  [0.9, [121, 17.5], [121.2, 15], [122.5, 13.5]], [1.3, [125, 8]],                  // Luzon and Mindanao
  [0.6, [121, 24.8], [120.8, 22.8]], [0.8, [109.7, 19.2]],                          // Formosa, Hainan
  [1.1, [127, 38.6], [127.3, 36.8], [127.2, 35.3]],                                 // Corea
];
// And the narrow seas the same broad strokes would close, cut open again afterward.
const STRAITS = [
  [0.75, [-5.6, 51.6], [-4.9, 53.6], [-5.6, 55.4]],                                 // the Irish Sea
  [0.8, [13.4, 44.6], [15.6, 42.9], [17.9, 41.4], [19, 40]],                        // the Gulf of Venice
  [0.6, [105.6, -6.4], [106.3, -5.4]],                                              // the Straits of Sunda
  [0.7, [128.6, 33.6], [130, 35], [131.5, 36.2]],                                   // between Corea and Japan
  [0.55, [100.2, 3.4], [102, 1.9], [103.4, 0.9]],                                   // the Straits of Malacca
];
function brush(value, r, ...pts) {
  const px = w / (bounds.east - bounds.west), py = h / (bounds.north - bounds.south);
  const dab = (lon, lat) => {
    const cx = (lon - bounds.west) * px, cy = (bounds.north - lat) * py, rx = r * px, ry = r * py;
    for (let y = Math.max(0, Math.floor(cy - ry)); y <= Math.min(h - 1, Math.ceil(cy + ry)); y++)
      for (let x = Math.max(0, Math.floor(cx - rx)); x <= Math.min(w - 1, Math.ceil(cx + rx)); x++)
        if (((x + 0.5 - cx) / rx) ** 2 + ((y + 0.5 - cy) / ry) ** 2 <= 1) land[y * w + x] = value;
  };
  if (pts.length === 1) dab(...pts[0]);
  for (let i = 1; i < pts.length; i++) for (let t = 0; t <= 1; t += 0.05) dab(pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * t, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * t);
}

let kept = 0, dropped = 0;
for (const { geometry: g } of features) {
  for (const polygon of g.type === 'Polygon' ? [g.coordinates] : g.coordinates) {
    polygon.forEach((ring, n) => {
      // Unwrap Eurasia at the date line, then center the continuous ring on
      // the chart. Dropping that edge would flip land and water across Siberia.
      for (let i = 1; i < ring.length; i++) {
        const jump = ring[i][0] - ring[i - 1][0];
        ring[i][0] -= Math.round(jump / 360) * 360;
      }
      const lons = ring.map(p => p[0]);
      const center = (Math.min(...lons) + Math.max(...lons)) / 2;
      const shift = 360 * Math.round(((bounds.west + bounds.east) / 2 - center) / 360);
      for (const point of ring) point[0] += shift;
      const size = area(ring);
      if (size < KEEP) { dropped++; return; }
      const drawn = sketch(ring, Math.min(COARSE, 0.13 * Math.sqrt(size)));
      if (!drawn) { dropped++; return; }
      kept++;
      fill(drawn, n === 0 ? 1 : 0);          // a polygon's first ring is its shore, the rest the seas inside it
    });
  }
}
for (const stroke of NARROW) brush(1, ...stroke);
for (const stroke of STRAITS) brush(0, ...stroke);
const spans = Array.from({ length: h }, (_, y) => {
  const out = [];
  for (let x = 0; x < w; x++) {
    if (!land[y * w + x]) continue;
    let e = x; while (e < w && land[y * w + e]) e++;
    out.push(x, e); x = e;
  }
  return out;
});
console.log(`shores drawn: ${kept}, islets left off: ${dropped}`);
writeFileSync(new URL('../assets/voyage-chart.js', import.meta.url),
  '// Generated by tools/build_voyage_chart.mjs from Natural Earth 1:50m land, generalized to a chart-maker\'s strokes. Each row pairs start and end x.\n' +
  'export const bounds = ' + JSON.stringify(bounds) + ';\n' +
  'export const width = ' + w + ';\nexport const spans = [\n' + spans.map(row => '  ' + JSON.stringify(row)).join(',\n') + '\n];\n');
