/**
 * Trade routes: the lanes merchantmen sail, laid out once per map and marked
 * on the chart (M), so a captain knows where to lie in wait.
 *
 * A route is named and runs through a list of places, by id (ports, a
 * voyage's ways out and sites), or by longitude and latitude where it has to
 * go round something; between them the NPC sea routes (src/sim/nav.js) find
 * the way round the land. The result is then eased into curves, the way a lane
 * is drawn on a chart and sailed: long legs bow gently one way or the other and
 * the corners are rounded off, wherever that keeps clear of the land. Every
 * route is sailed both ways.
 *
 * A merchantman follows her route only roughly, the way real shipping keeps
 * to a lane: she holds her own distance off its line, on her starboard side
 * (so the ships going each way pass on either side of it), and drifts slowly
 * nearer it and further off as she goes, never closer to the land than the route itself goes.
 * Driven off it by a fight, she makes her way back to it rather than straight
 * for port.
 */
import { TAU } from './ship.js';

const CLEAR_POINT = 140;    // art px a wandering waypoint keeps off the land
const CLEAR_LEG = 60;       // ...and a leg to it
const WANDER = 2600;        // art px along the route over which a merchantman's distance off it swings in and out
const BOW = 1400;           // a leg of the route longer than this bows out into a curve
const BOW_DEPTH = 0.09;     // ...by this share of its length at the middle
const ROUND = 3;            // times the corners are rounded off

/**
 * Lay a route out on the chart. via: place ids (resolved by `at`) and [lon, lat]
 * points (projected by `project`). Returns { name, from, to, route: [[x, y], ...] }.
 */
export function placeRoute(def, chart, nav, at, project) {
  const via = Array.isArray(def) ? def : def.via;
  const pts = via.map((p) => {
    if (typeof p === 'string') {
      const q = at(p);
      if (!q) throw new Error(`A trade route goes to ${p}, which isn't on the map`);
      return [q.x, q.y];
    }
    return openWater(chart, ...project(p[0], p[1]));
  });
  const route = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    const leg = nav.route(pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1]) || [pts[i]];
    route.push(...leg);
  }
  const from = via[0], to = via[via.length - 1];
  return { name: def.name || '', from, to, route: curve(tidy(route), chart, def.name || '') };
}

/**
 * Ease a route into curves: bow each long leg out to one side (which side is
 * chosen from the route's name, so the server and every browser agree), then
 * round the corners off by cutting them, a few times over. A bow or a cut that
 * would bring it nearer the land than the route went already is left out.
 */
function curve(route, chart, name) {
  let seed = 7;
  for (const ch of name) seed = (seed * 31 + ch.charCodeAt(0)) >>> 0;
  const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
  // the long legs bow out, each bow on the other side from the last more often than not
  let side = rnd() < 0.5 ? 1 : -1;
  const bowed = [route[0]];
  for (let i = 1; i < route.length; i++) {
    const a = route[i - 1], b = route[i], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (L > BOW) {
      side = rnd() < 0.75 ? -side : side;
      const depth = L * BOW_DEPTH * (0.6 + 0.4 * rnd()) * side;
      const nx = -(b[1] - a[1]) / L, ny = (b[0] - a[0]) / L;
      // three points along the bow, so the rounding below makes a smooth arc of it
      const bow = [0.25, 0.5, 0.75].map((f) => {
        const k = Math.sin(f * Math.PI) * depth;
        return [a[0] + (b[0] - a[0]) * f + nx * k, a[1] + (b[1] - a[1]) * f + ny * k];
      });
      const pts = [a, ...bow, b];
      if (bow.every((p) => chart.dist(p[0], p[1]) >= CLEAR_POINT) && pts.slice(1).every((p, k) => legClear(chart, pts[k], p))) bowed.push(...bow);
    }
    bowed.push(b);
  }
  // round the corners: each corner gives way to two points a quarter of the way along its legs
  let pts = bowed;
  for (let n = 0; n < ROUND; n++) {
    const out = [pts[0]];
    for (let i = 1; i < pts.length - 1; i++) {
      const a = pts[i - 1], b = pts[i], c = pts[i + 1];
      const q = [b[0] * 0.75 + a[0] * 0.25, b[1] * 0.75 + a[1] * 0.25];
      const r = [b[0] * 0.75 + c[0] * 0.25, b[1] * 0.75 + c[1] * 0.25];
      const prev = out[out.length - 1];
      if (chart.dist(q[0], q[1]) >= CLEAR_LEG && chart.dist(r[0], r[1]) >= CLEAR_LEG && legClear(chart, prev, q) && legClear(chart, q, r)) out.push(q, r);
      else out.push(b);
    }
    out.push(pts[pts.length - 1]);
    pts = out;
  }
  return pts.map(([x, y]) => [Math.round(x), Math.round(y)]);
}

/** The nearest open water to a point that fell on the land. */
function openWater(chart, x, y) {
  if (chart.dist(x, y) >= 260) return [x, y];
  for (let r = 40; r < 3000; r += 40) {
    for (let a = 0; a < TAU; a += 0.2) {
      const cx = x + Math.cos(a) * r, cy = y + Math.sin(a) * r;
      if (chart.dist(cx, cy) >= 260) return [cx, cy];
    }
  }
  return [x, y];
}

/** Drop points that double back on themselves where two legs meet at a place. */
function tidy(route) {
  const out = [];
  for (const p of route) {
    const q = out[out.length - 1];
    if (q && Math.hypot(p[0] - q[0], p[1] - q[1]) < 60) continue;
    out.push(p);
  }
  return out;
}

/**
 * One merchantman's own way along a route: reversed if she sails it the other
 * way, held `off` px to starboard of its line and wandering by up to `wander`
 * px, wherever that leaves her clear of the land. rnd: a random number source.
 */
export function sailRoute(route, chart, { reverse = false, off = 0, wander = 0, rnd = Math.random } = {}) {
  const pts = reverse ? route.slice().reverse() : route;
  if (pts.length < 2) return pts.map((p) => p.slice());
  const phase = rnd() * Math.PI * 2, phase2 = rnd() * Math.PI * 2;
  const out = [];
  let prev = null, run = 0;
  for (let i = 0; i < pts.length; i++) {
    if (i) run += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    // starboard of her way along the lane here: the way in to this point and out of it, averaged
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
    let dx = b[0] - a[0], dy = b[1] - a[1];
    const d = Math.hypot(dx, dy) || 1; dx /= d; dy /= d;
    const sx = -dy, sy = dx;
    // her distance off swings slowly in and out as she goes, never quite the same twice
    const want = off + wander * (0.7 * Math.sin(run / WANDER * Math.PI * 2 + phase) + 0.3 * Math.sin(run / (WANDER * 0.43) * Math.PI * 2 + phase2));
    const ends = i === 0 || i === pts.length - 1;     // she starts and ends at the place itself
    let p = pts[i];
    if (!ends) {
      for (const f of [1, 0.5, 0.25]) {
        const q = [pts[i][0] + sx * want * f, pts[i][1] + sy * want * f];
        if (chart.dist(q[0], q[1]) < CLEAR_POINT) continue;
        if (prev && !legClear(chart, prev, q)) continue;
        p = q; break;
      }
    }
    out.push([p[0], p[1]]);
    prev = p;
  }
  return out;
}

/** Whether a straight leg stays clear of the land. */
function legClear(chart, [ax, ay], [bx, by]) {
  const n = Math.ceil(Math.hypot(bx - ax, by - ay) / 40);
  for (let k = 1; k < n; k++) if (chart.dist(ax + (bx - ax) * k / n, ay + (by - ay) * k / n) < CLEAR_LEG) return false;
  return true;
}

/** How far along a route from point i to its end. */
function lengthFrom(route, i) {
  let s = 0;
  for (let k = i + 1; k < route.length; k++) s += Math.hypot(route[k][0] - route[k - 1][0], route[k][1] - route[k - 1][1]);
  return s;
}

/**
 * Back to her lane after a fight drove her off it: the way round the land to
 * whichever of her remaining waypoints gets her soonest to her journey's end,
 * then on along the lane from there. Null if she has no lane left.
 */
export function rejoin(ship, nav, rest) {
  if (!rest || !rest.length) return null;
  let best = 0, bd = Infinity;
  for (let i = 0; i < rest.length; i++) {
    const d = Math.hypot(rest[i][0] - ship.x, rest[i][1] - ship.y) + lengthFrom(rest, i);
    if (d < bd) { bd = d; best = i; }
  }
  const [x, y] = rest[best];
  const back = nav.route(ship.x, ship.y, x, y) || [[x, y]];
  return [...back.slice(0, -1), ...rest.slice(best).map((p) => p.slice())];
}

/** The routes as the chart draws them: names and points, rounded. */
export function routeList(lanes) {
  return lanes.map((l) => ({ name: l.name, from: l.from, to: l.to, pts: l.route.map(([x, y]) => [Math.round(x), Math.round(y)]) }));
}
