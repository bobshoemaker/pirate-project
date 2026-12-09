/**
 * The ports of the Caribbean, loosely as they stood around 1715, and the cays
 * and rocks scattered along its coasts.
 *
 * `control` is where each port starts (-100 pirate .. +100 Crown); the world
 * remembers where players have pushed it since. A stronghold never falls: its
 * control stays at least 60 on its own side, so each side always has a home.
 */
import manifest from '../../assets/manifest.js';
import { project, CELL } from './chart.js';

export const PORTS = [
  // the Crown
  { id: 'port-royal', name: 'Port Royal', lon: -76.84, lat: 17.94, control: 100, stronghold: 'crown' },
  { id: 'havana', name: 'Havana', lon: -82.36, lat: 23.16, control: 60 },
  { id: 'san-juan', name: 'San Juan', lon: -66.11, lat: 18.48, control: 50 },
  { id: 'cartagena', name: 'Cartagena', lon: -75.56, lat: 10.42, control: 60 },
  { id: 'bridgetown', name: 'Bridgetown', lon: -59.63, lat: 13.09, control: 55 },
  { id: 'santo-domingo', name: 'Santo Domingo', lon: -69.89, lat: 18.46, control: 40 },
  { id: 'portobelo', name: 'Portobelo', lon: -79.65, lat: 9.56, control: 40 },
  // the Brethren
  { id: 'tortuga', name: 'Tortuga', lon: -72.78, lat: 20.06, control: -100, stronghold: 'pirate' },
  { id: 'nassau', name: 'Nassau', lon: -77.35, lat: 25.08, control: -70 },
  { id: 'roatan', name: 'Roatán', lon: -86.53, lat: 16.30, control: -55 },
  { id: 'ile-a-vache', name: 'Île-à-Vache', lon: -73.65, lat: 18.06, control: -40 },
  { id: 'belize', name: 'Belize', lon: -88.19, lat: 17.49, control: -30 },
  // free ports, there for the taking
  { id: 'willemstad', name: 'Willemstad', lon: -68.93, lat: 12.10, control: 0 },
  { id: 'st-thomas', name: 'St. Thomas', lon: -64.93, lat: 18.33, control: 0 },
  { id: 'saint-pierre', name: 'Saint-Pierre', lon: -61.18, lat: 14.74, control: 10 },
  { id: 'santiago', name: 'Santiago de Cuba', lon: -75.83, lat: 19.98, control: 10 },
  { id: 'riohacha', name: 'Riohacha', lon: -72.91, lat: 11.56, control: -10 },
  { id: 'port-of-spain', name: 'Port of Spain', lon: -61.52, lat: 10.64, control: 0 },
  { id: 'st-johns', name: 'St. John’s', lon: -61.85, lat: 17.13, control: 20 },
];

export const PORT_RADIUS = 320;    // art px from the anchorage within which a ship can put in
export const FORT_RANGE = 360;

/**
 * Place each port on the chart: the anchorage is the nearest water a
 * comfortable distance off the shore, the fort stands on the shore behind it.
 */
export function placePorts(chart) {
  return PORTS.map((p) => {
    const [tx, ty] = project(p.lon, p.lat);
    let best = null, bd = Infinity;
    for (let r = 0; r <= 3000 && !best; r += 40) {
      for (let a = 0; a < Math.PI * 2; a += 0.12) {
        const x = tx + Math.cos(a) * r, y = ty + Math.sin(a) * r, d = chart.dist(x, y);
        if (d > 90 && d < 200 && r < bd) { bd = r; best = [x, y]; }
      }
    }
    if (!best) throw new Error(`No anchorage found for ${p.name}`);
    const [x, y] = best;
    const [nx, ny] = chart.normal(x, y), d = chart.dist(x, y);
    return { ...p, x, y, fort: { x: x - nx * (d + 12), y: y - ny * (d + 12) }, base: p.control };
  });
}

const CAY_KINDS = ['island_a', 'island_b', 'island_b', 'island_c', 'island_c', 'rocks_0', 'rocks_1', 'rocks_2', 'rocks_0', 'rocks_1'];

/**
 * Small islands and rocks off the coasts, the same every time, so the server
 * and every browser agree on where they are. Indexed on a grid for collisions.
 */
export function placeCays(chart, ports, count = 900) {
  let seed = 1715;
  const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
  const list = [];
  const G = 512, grid = new Map();
  const key = (gx, gy) => gx * 100000 + gy;
  const near = (x, y, out = []) => {
    out.length = 0;
    const gx = Math.floor(x / G), gy = Math.floor(y / G);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      const c = grid.get(key(gx + i, gy + j));
      if (c) out.push(...c);
    }
    return out;
  };
  const W = chart.w * CELL, H = chart.h * CELL, tmp = [];
  for (let tries = 0; list.length < count && tries < count * 400; tries++) {
    const x = rnd() * W, y = rnd() * H, d = chart.dist(x, y);
    // most lie in the shallows close in; a few stand further out
    if (d < 140 || d > (rnd() < 0.85 ? 900 : 2600)) continue;
    if (ports.some((p) => Math.hypot(p.x - x, p.y - y) < 700)) continue;
    if (near(x, y, tmp).some((o) => Math.hypot(o.x - x, o.y - y) < 260)) continue;
    const kind = CAY_KINDS[Math.floor(rnd() * CAY_KINDS.length)];
    const land = kind.startsWith('island');
    const r = manifest[kind].w / 2 * (land ? 0.8 : 0.55);
    if (d < r + 60) continue;
    const c = { kind, x, y, heading: rnd() * Math.PI * 2, r };
    list.push(c);
    const k = key(Math.floor(x / G), Math.floor(y / G));
    if (!grid.has(k)) grid.set(k, []);
    grid.get(k).push(c);
  }
  return { list, near: (x, y) => near(x, y, tmp) };
}
