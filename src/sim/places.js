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
import { YARD_CORNERS, coveToWorld } from './bases.js';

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

/**
 * The trade routes of the Caribbean, sailed both ways by merchantmen bound
 * between ports that will trade with them (src/sim/lanes.js). via: ports by id,
 * and [lon, lat] points where the route has to keep to a passage or open sea.
 */
export const TRADE_ROUTES = [
  { name: 'The Treasure Road', via: ['portobelo', 'cartagena', [-80.0, 15.2], [-85.2, 21.1], 'havana'] },
  { name: 'The Jamaica Road', via: ['port-royal', [-76.2, 14.0], 'cartagena'] },
  { name: 'The Windward Passage', via: ['santiago', [-74.1, 19.85], [-71.5, 20.35], [-68.2, 19.0], 'san-juan'] },
  { name: 'The Island Chain', via: ['port-of-spain', 'bridgetown', 'saint-pierre', 'st-johns', 'st-thomas'] },
  { name: 'The Mona Passage', via: ['santo-domingo', [-67.9, 17.9], 'san-juan'] },
  { name: 'The Curaçao Trade', via: ['willemstad', 'riohacha', 'cartagena'] },
  { name: 'The Spanish Main', via: ['willemstad', [-65.5, 11.3], 'port-of-spain'] },
  { name: 'The Leeward Run', via: ['st-johns', [-66.5, 17.2], 'santo-domingo', [-73.2, 17.6], 'port-royal'] },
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
export function placeCays(chart, ports, count = 2400) {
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
    if (d < 140 || d > (rnd() < 0.85 ? 1300 : 4500)) continue;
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

/**
 * The regions a new captain chooses between. Each base site belongs to the
 * region whose centre is nearest.
 */
export const REGIONS = [
  { id: 'bahamas', name: 'The Bahamas', lon: -77, lat: 24.5, blurb: 'Shoals and cays north of Cuba, close by Nassau and the Brethren.' },
  { id: 'cuba', name: 'Cuba', lon: -80.5, lat: 22.2, blurb: 'Long coasts under the guns of Havana, rich lanes to the north.' },
  { id: 'hispaniola', name: 'Hispaniola', lon: -71.5, lat: 19.6, blurb: 'Tortuga’s stronghold and the Windward Passage, where everyone passes.' },
  { id: 'jamaica', name: 'Jamaica', lon: -77.3, lat: 18.0, blurb: 'Port Royal, the Crown’s stronghold, with Île-à-Vache across the water.' },
  { id: 'antilles', name: 'The Lesser Antilles', lon: -62.5, lat: 15.5, blurb: 'A chain of islands to windward: Crown colonies and free ports.' },
  { id: 'main', name: 'The Spanish Main', lon: -73, lat: 11, blurb: 'The southern coast: Cartagena, Portobelo and treasure on the move.' },
  { id: 'honduras', name: 'The Bay of Honduras', lon: -86.5, lat: 16.5, blurb: 'Logwood cutters and pirate coves round Belize and Roatán.' },
].map((r) => { const [x, y] = project(r.lon, r.lat); return { ...r, x, y }; });

export const SITE_GAP = 600;       // art px between base sites along the coasts
export const BASE_RADIUS = 240;    // art px from a base's berth within which a ship is at her base
export const SLOTS = [0, 85, -85]; // berths along the shore at each site: a site holds a small settlement

/**
 * Coves for captains' bases, the same every time: sheltered water a little
 * way off the shore, spaced along every coast, clear of ports and cays. Each
 * site has up to three berths side by side, each with its outpost ashore.
 */
export function placeSites(chart, ports, cays) {
  const G = SITE_GAP, grid = new Map(), sites = [];
  const key = (gx, gy) => gx * 100000 + gy;
  const EDGE = 300;   // not hard by the edge of the world, where a berth would be half off the chart
  for (let y = 0; y < chart.h * CELL; y += 48) {
    for (let x = 0; x < chart.w * CELL; x += 48) {
      if (x < EDGE || y < EDGE || x > chart.w * CELL - EDGE || y > chart.h * CELL - EDGE) continue;
      const d = chart.dist(x, y);
      if (d < 115 || d > 175) continue;
      if (ports.some((p) => Math.hypot(p.x - x, p.y - y) < 900)) continue;
      if (cays.near(x, y).some((o) => Math.hypot(o.x - x, o.y - y) < o.r + 160)) continue;
      const gx = Math.floor(x / G), gy = Math.floor(y / G);
      let close = false;
      for (let i = -1; i <= 1 && !close; i++) for (let j = -1; j <= 1 && !close; j++) {
        for (const s of grid.get(key(gx + i, gy + j)) || []) if (Math.hypot(s.x - x, s.y - y) < G) { close = true; break; }
      }
      if (close) continue;
      const [nx, ny] = chart.normal(x, y);
      const slots = [];
      for (const along of SLOTS) {
        const bx = x - ny * along, by = y + nx * along;
        const bd = chart.dist(bx, by);
        if (bd < 90) continue;
        const [mx, my] = chart.normal(bx, by);
        // the jetty starts at the water's edge behind the berth; the yard stands
        // behind that, moved inland until it is all on dry land (or as near as it gets)
        const jx = bx - mx * (bd + 4), jy = by - my * (bd + 4), heading = Math.atan2(my, mx);
        let push = 0, most = -1;
        for (let k = 0; k <= 80; k += 4) {
          const dry = YARD_CORNERS.filter(([cx, cy]) => chart.dist(...coveToWorld(jx, jy, heading, cx, cy - k)) < -2).length;
          if (dry > most) { most = dry; push = k; }
          if (dry === YARD_CORNERS.length) break;
        }
        const [sx, sy] = coveToWorld(jx, jy, heading, 0, -push);
        slots.push({ x: bx, y: by, jx, jy, sx, sy, heading, fits: most === YARD_CORNERS.length });
      }
      if (!slots.length) continue;
      let region = REGIONS[0], rd = Infinity;
      for (const r of REGIONS) { const dd = Math.hypot(r.x - x, r.y - y); if (dd < rd) { rd = dd; region = r; } }
      const site = { id: sites.length, x, y, region: region.id, slots };
      sites.push(site);
      const k = key(gx, gy);
      if (!grid.has(k)) grid.set(k, []);
      grid.get(k).push(site);
    }
  }
  return sites;
}
