/**
 * Draw the game's charts from Natural Earth's 1:10m land polygons (the
 * world-atlas package): the Caribbean of the open world to assets/chart.js,
 * and each voyage map (src/sim/maps.js) to assets/maps/<id>.js.
 *
 *   npm install && npm run chart            all of them
 *   node tools/build_chart.mjs sound pearl  only these maps (and not the Caribbean)
 *
 * The voyage maps are drawn far larger than the Caribbean, where the 1:10m
 * coast would show its straight edges, so theirs is broken up with fractal
 * detail (the same every time), and the islets the data leaves out are drawn in.
 *
 * The coastlines are clipped to the sea the game covers, projected into world
 * units (art pixels) with the same projection as src/sim/chart.js, simplified,
 * and stripped of islets too small to sail round. The game rasterises them into
 * a distance field at start-up, on the server and in the browser alike.
 */
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { feature } from 'topojson-client';
import { BOUNDS, project } from '../src/sim/chart.js';
import { MAPS, mapFrame } from '../src/sim/maps.js';

const require = createRequire(import.meta.url);
const topo = JSON.parse(fs.readFileSync(require.resolve('world-atlas/land-10m.json'), 'utf8'));
const land = feature(topo, topo.objects.land);

const TOL = 9;            // art px a simplified coast may stray from the real one
const MIN_AREA = 2600;    // art px²: smaller islets are left off the chart

/** Clip a ring to a chart's bounds in degrees (Sutherland-Hodgman, one edge at a time). */
function clip(ring, BOUNDS) {
  const edges = [
    [(p) => p[0] >= BOUNDS.west, (a, b) => cut(a, b, 0, BOUNDS.west)],
    [(p) => p[0] <= BOUNDS.east, (a, b) => cut(a, b, 0, BOUNDS.east)],
    [(p) => p[1] >= BOUNDS.south, (a, b) => cut(a, b, 1, BOUNDS.south)],
    [(p) => p[1] <= BOUNDS.north, (a, b) => cut(a, b, 1, BOUNDS.north)],
  ];
  let out = ring;
  for (const [inside, at] of edges) {
    const inp = out;
    out = [];
    for (let i = 0; i < inp.length; i++) {
      const a = inp[i], b = inp[(i + 1) % inp.length];
      if (inside(b)) { if (!inside(a)) out.push(at(a, b)); out.push(b); }
      else if (inside(a)) out.push(at(a, b));
    }
    if (!out.length) return out;
  }
  return out;
}
function cut(a, b, axis, v) {
  const t = (v - a[axis]) / (b[axis] - a[axis]);
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}

/** Douglas-Peucker on a closed ring. */
function simplify(pts, tol) {
  if (pts.length < 4) return pts;
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    const [ax, ay] = pts[a], [bx, by] = pts[b];
    const dx = bx - ax, dy = by - ay, len = Math.hypot(dx, dy) || 1;
    let best = -1, bd = tol;
    for (let i = a + 1; i < b; i++) {
      const d = Math.abs((pts[i][0] - ax) * dy - (pts[i][1] - ay) * dx) / len;
      if (d > bd) { bd = d; best = i; }
    }
    if (best >= 0) { keep[best] = 1; stack.push([a, best], [best, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}

const area = (r) => Math.abs(r.reduce((s, p, i) => { const q = r[(i + 1) % r.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0) / 2);

/** A hash of a point, the same whichever way round an edge is walked. */
function hash2(x, y) {
  let h = Math.imul(Math.round(x * 4) | 0, 0x27d4eb2d) ^ Math.imul(Math.round(y * 4) | 0, 0x165667b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca77);
  h ^= h >>> 13;
  return ((h >>> 0) % 100000) / 100000;
}

/**
 * Fractal detail along a coast: each edge longer than `min` is split at a
 * midpoint pushed out sideways by up to `rough` of its length, and the halves
 * again, the same every run. Edges along the chart's own border stay straight.
 */
function roughen(ring, w, h, min = 18, rough = 0.2) {
  const onBorder = (a, b) => (Math.abs(a[0]) < 1 && Math.abs(b[0]) < 1) || (Math.abs(a[0] - w) < 1 && Math.abs(b[0] - w) < 1)
    || (Math.abs(a[1]) < 1 && Math.abs(b[1]) < 1) || (Math.abs(a[1] - h) < 1 && Math.abs(b[1] - h) < 1);
  const out = [];
  const split = (a, b, depth) => {
    const dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy);
    if (len < min || depth > 12 || onBorder(a, b)) { out.push(b); return; }
    const k = (hash2(a[0] + b[0], a[1] + b[1]) - 0.5) * 2 * rough * Math.min(len, 400);
    const m = [(a[0] + b[0]) / 2 - dy / len * k, (a[1] + b[1]) / 2 + dx / len * k];
    split(a, m, depth + 1); split(m, b, depth + 1);
  };
  for (let i = 0; i < ring.length; i++) split(ring[i], ring[(i + 1) % ring.length], 0);
  return out;
}

/** An islet as an outline: an ellipse rx by ry km, turned a degrees, round (lon, lat). */
function islet(frame, { lon, lat, rx, ry, a = 0 }) {
  const [cx, cy] = frame.project(lon, lat), km = frame.scale / 111.32, t = a * Math.PI / 180, out = [];
  for (let i = 0; i < 28; i++) {
    const u = i / 28 * Math.PI * 2, bump = 1 + 0.12 * Math.sin(u * 3 + lon) + 0.06 * Math.sin(u * 5 + lat);
    const x = Math.cos(u) * rx * km * bump, y = Math.sin(u) * ry * km * bump;
    out.push([cx + x * Math.cos(t) - y * Math.sin(t), cy + x * Math.sin(t) + y * Math.cos(t)]);
  }
  return out;
}

/** An outline with no jumps of more than half a turn of longitude between one point and the next. */
function unwrap(ring) {
  if (!ring.some((p, i) => i && Math.abs(p[0] - ring[i - 1][0]) > 180)) return ring;
  let prev = ring[0][0];
  const out = ring.map(([lon, lat]) => {
    while (lon - prev > 180) lon -= 360;
    while (lon - prev < -180) lon += 360;
    prev = lon;
    return [lon, lat];
  });
  out.wrapped = true;
  return out;
}

/** The land of one chart, as flattened rings in world units. */
function draw(bounds, proj, opts = {}) {
  const polys = [];
  let kept = 0, dropped = 0;
  const add = (ring) => {
    ring.push(ring[0]);
    // split the start in two, so the far half of a ring is simplified on its own too
    const half = Math.floor(ring.length / 2);
    ring = [...simplify(ring.slice(0, half + 1), opts.tol ?? TOL).slice(0, -1), ...simplify(ring.slice(half), opts.tol ?? TOL)];
    ring.pop();
    if (ring.length < 3 || area(ring) < (opts.minArea ?? MIN_AREA)) { dropped++; return; }
    if (opts.frame) ring = roughen(ring, opts.frame.w, opts.frame.h);
    polys.push(ring.flatMap(([x, y]) => [Math.round(x), Math.round(y)]));
    kept++;
  };
  for (const f of land.features) {
    const g = f.geometry;
    for (const poly of g.type === 'Polygon' ? [g.coordinates] : g.coordinates) {
      // lakes (the holes) are left out: the game's land is solid. An outline that crosses the
      // antimeridian (Fiji's, Eurasia's at Chukotka) jumps from 180° to -180°, and clipped as
      // it is that edge would make a band right round the world: it is unwrapped into one
      // continuous outline first, and clipped as it lies and a whole turn either way.
      const ring = unwrap(poly[0]);
      for (const turn of ring.wrapped ? [-360, 0, 360] : [0]) {
        const clipped = clip(turn ? ring.map(([lon, lat]) => [lon + turn, lat]) : ring, bounds);
        if (clipped.length < 3) continue;
        add(clipped.map(([lon, lat]) => proj(lon, lat)));
      }
    }
  }
  for (const i of opts.islands || []) add(islet(opts.frame, i));
  polys.sort((a, b) => b.length - a.length);
  return { polys, kept, dropped };
}

function write(file, polys, what) {
  const body = polys.map((p) => '  [' + p.join(',') + ']').join(',\n');
  fs.writeFileSync(file, `// Generated by tools/build_chart.mjs from Natural Earth (public domain) via world-atlas${what}.
// Land polygons in world units (art px), outer rings only, flattened [x0, y0, x1, y1, ...].
export default [
${body}
];
`);
}

const only = process.argv.slice(2);
if (!only.length) {
  const { polys, kept, dropped } = draw(BOUNDS, project);
  write(new URL('../assets/chart.js', import.meta.url), polys, '');
  console.log(`Caribbean: ${kept} coasts, ${polys.reduce((n, p) => n + p.length / 2, 0)} points (${dropped} islets left off)`);
}
fs.mkdirSync(new URL('../assets/maps/', import.meta.url), { recursive: true });
for (const map of MAPS) {
  if (only.length && !only.includes(map.id)) continue;
  const frame = mapFrame(map);
  const { polys, kept, dropped } = draw(map.bounds, frame.project, { frame, tol: 3, minArea: 1800, islands: map.islands });
  write(new URL(`../assets/maps/${map.id}.js`, import.meta.url), polys, `, for the voyage map ${map.name} (src/sim/maps.js)`);
  console.log(`${map.name}: ${frame.w} x ${frame.h} px, ${kept} coasts, ${polys.reduce((n, p) => n + p.length / 2, 0)} points (${dropped} islets left off)`);
}
