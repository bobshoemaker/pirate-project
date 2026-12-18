import { vessel, snapshotVessel, beginLoss, bindVessel } from './fleet.js';
import { deed, shipKind, bankDeeds } from './deeds.js';
import { rareFind } from './rares.js';
import { TRADERS } from './traders.js';
import { weight, syncLayout, stowGold, takeGold, goldEntries, turnEntry, fittedLots, putLot, occupiedSlots } from './inventory.js';
import { dropCrates, crateCount, sourceOf } from './plunder.js';
/**
 * A voyage: one sitting of one of the maps in src/sim/maps.js, which a few
 * captains sail out to from the open world and compete over.
 *
 * Each captain comes in by one of the ways in on the chart's edge, with an
 * empty hold, and the clock starts. Ashore stand castles, forts and outposts
 * whose guns must be silenced (their walls take round shot) before a landing
 * party can storm them for their stores and set their prisoners free, and
 * villages and towns that deal in peace (trade, and parties sent to explore
 * inland: src/sim/settlements.js) or can be raided for plunder and men. Wrecks
 * drift off the lanes to salvage, and castaways to pick up (src/sim/salvage.js).
 * Merchantmen sail the lanes, some with an escort; the garrison's warships
 * patrol round the forts; pirates cruise for the same prizes. A captain keeps
 * what's in her hold only if she gets out by one of the ways out before the
 * time is up: sunk, or still on the chart when it runs out, and the haul is lost.
 *
 * It is a World (src/sim/world.js) with its own chart and none of the open
 * world's ports or coves, so the ships, guns, damage and AI all work the same.
 * The server runs one per sitting (server/server.js); offline, the browser runs one.
 */
import { World, NAMES, pick, rand, MERCHANT_SPEED, ENGAGE_TIME, isDebugOrder } from './world.js';
import { ITEMS } from './inventory.js';
import { CLASSES, classesIn } from '../ships.js';
import { Chart, CELL } from './chart.js';
import { Ship, TAU, DT } from './ship.js';
import { placeCays } from './places.js';
import { Nav } from './nav.js';
import { placeRoute, sailRoute, rejoin } from './lanes.js';
import { MAP_BY_ID, SIZES, SITE_KINDS, mapFrame } from './maps.js';
import { VIEW } from './protocol.js';
import { planWeather, fogAt, sightRange, windward, rolledFor, DEBUG_ROLL, WARN as FOG_WARN } from './weather.js';
import { engage, flee, steer, avoid } from './ai.js';
import { loseCrew, poisson } from '../damage.js';
import { prizesOf, dismissFleet, homePrize } from './boarding.js';
import { MARKETS, PATCH_SECS, TRIBE, refusal, deal, exploreFind, tribeFind, stow, market, pay, purse } from './settlements.js';
import { seedSea, updateSea, survivors, rumour, salvaged, seaState, WRECK_REACH, WRECK_SPEED, SALVAGE_TIME } from './salvage.js';
import { isOutlaw, spared } from './factions.js';
import { sideDeed, bankNotoriety, claimBounty, bountyOf, tierOf, titleOf, markDebug, RAIDER_BOUNTY } from './sides.js';

const EXIT_RADIUS = 480;       // art px round a way out within which a ship is leaving by it
const EXIT_TIME = 10;          // seconds she must hold inside it to get clear away
const ADRIFT_TIME = 60;        // seconds a ship stays on the sea when her captain quits a fight, for the other side to finish
const LAND_RANGE = 330;        // art px from a site's anchorage within which a party can land
const LAND_SPEED = 14;         // px/s: she must be hove to or at anchor to put a boat over
const BREAK_RANGE = 420;       // ...and if she drifts this far off, the party comes back aboard
const ALARM_RANGE = 3200;      // patrols this near a site come when it is attacked
// No captain sails long alone: one who has had no ship within LONELY_R for LONELY seconds has the nearest pirate or
// patrol at large (within LONELY_SEND) sent her way, or else a coaster over the horizon (LONELY_FAR off) bound across
// her path (see Voyage.lonely).
const LONELY = 45, LONELY_R = 1000, LONELY_SEND = 2000, LONELY_FAR = VIEW * 1.45;
const WALL_TOP = 16;           // a ball lower than this over a fort strikes its walls (or, over a village, its houses)
const WALL_AT = 0.9;           // of a site's radius: where its walls (or its outer houses) stand, and a ball strikes them
const GLACIS = 46;             // art px beyond its walls the ground is kept clear: a low ball there flies on till it strikes them or the ground
const EDGE_IN = 300;           // art px inside the chart's edge a way out is centred
const ENTRY_CLEAR = 1500;      // art px: a captain comes in at least this far from every way out, so she has to sail to get out
const ENTRY_SEA = 260;         // ...in open water at least this far from any shore
const ENTRY_SITES = 1100;      // ...and this far from every fort, town and village, out of reach of their guns
const ENTRY_FAR = 6000;        // where there is the choice, no further than this from the nearest way out
const WARN = [300, 120, 60];   // seconds left when everyone is told
const PRIZE_ESCAPE = 2500;     // art px: prizes this near their captain when she gets out go with her
const HUNT_DELAY = 180;        // seconds into her voyage the Crown's hunters come in after a notorious captain
const HUNT_WARN = 60;          // ...she hears of them this long before
const HUNT_REPORT = 60;        // seconds between reports of where she is, for them to make for
const HUNT_SLOP = 300;         // art px a report may be out by
const HUNT_CAP = 6;            // hunters on one chart at most, whoever they are after
/** The point of the compass an angle (screen: x east, y south) looks toward. */
const compass = (a) => ['east', 'southeast', 'south', 'southwest', 'west', 'northwest', 'north', 'northeast'][((Math.round(a / (Math.PI / 4)) % 8) + 8) % 8];
// Ships the captains don't sail come in from beyond the chart and go off it the same way, and are
// let go only this far past its edge: further than any captain, kept on the chart, can see (VIEW).
// They come in from OFF_CHART - 250 (an escort a little further out on her quarter).
const OFF_CHART = VIEW + 400;
// A ship nobody sails that gets where she is bound in a captain's sight lies there this long (s) before she goes on
// (Voyage.letGo), and is let go only when no captain is within VIEW + WATCH_SLACK of her.
const MOOR_MIN = 20, MOOR_MAX = 45, WATCH_SLACK = 300;
// The treasure galleon: sighted when this share of the voyage has gone, she comes in by one way and makes for another,
// timed to get there about TREASURE_RUN of the time then left, under an escort of TREASURE_ESCORTS warships. What she
// carries (TREASURE_HOLD, about 2,000 gold's worth) goes down into her wreck if she is sunk, and goes with her as a prize.
const TREASURE_AT = 0.45;
const TREASURE_RUN = 0.7;
const TREASURE_ESCORTS = 3;
const TREASURE_SPEED = 0.65;   // her speed against a galleon's in a captain's hands
export const TREASURE_HOLD = Object.freeze({ silver: 4, jewels: 2, pearls: 3, indigo: 1 });
/**
 * What a landing party carries off from a place besides its coin, each paid for out of the place's plunder: a fort's
 * strongroom holds silver, a town's warehouses its fine goods, a village what it grows and cuts. Each good is
 * somebody's at the hideout (src/sim/traders.js GOOD_BUYERS). n: how many lots, at most, picked from goods.
 */
export const SITE_GOODS = Object.freeze({
  castle: { n: 2, goods: ['silver'] },
  fort: { n: 1, goods: ['silver'] },
  town: { n: 2, goods: ['tobacco', 'rum', 'indigo'] },
  village: { n: 1, goods: ['sugar', 'cacao', 'mahogany'] },
});
const TREASURE_NAMES = ['San Felipe', 'Santa Rosa', 'Concepción', 'San Mateo', 'Santísima Trinidad', 'San Joaquín', 'Nuestra Señora del Rosario', 'San José'];
const TREASURE_EVERY = 1;       // seconds between word of where she is, to every captain
// Late in the voyage the ways out close one by one, the navy lying across them, till one is left: the first a quarter of
// the voyage from the end (CLOSE_FIRST, within 3 to 7 minutes), the last 8% from it (no sooner than a minute and a half),
// each told to everyone CLOSE_WARN seconds before. Which ones close is drawn at random. KEEP_OPEN of them never close,
// so a captain at the far end of the chart from one still has another to make for.
const CLOSE_FIRST = 0.25, CLOSE_LAST = 0.08, CLOSE_WARN = 60;
export const KEEP_OPEN = 2;

const r1 = (v) => Math.round(v * 10) / 10;
/** What a bag of goods fetches at home. */
const treasureWorth = (bag) => Object.entries(bag).reduce((a, [id, n]) => a + (ITEMS[id]?.price || 0) * n, 0);

/** The deterministic random numbers a voyage places things with: the same map comes out the same. */
function shuffled(list) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

function seeded(seed) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

/** A site on the shore nearest its real place: its anchorage off the shore, its walls on the land behind. */
function placeSite(chart, map, s) {
  const kind = SITE_KINDS[s.kind];
  const [tx, ty] = s.at || chart.frame.project(s.lon, s.lat);
  let best = null, bd = Infinity;
  for (let r = 0; r <= 4000 && !best; r += 30) {
    for (let a = 0; a < TAU; a += 0.1) {
      const x = tx + Math.cos(a) * r, y = ty + Math.sin(a) * r, d = chart.dist(x, y);
      if (d > 110 && d < 220 && r < bd && x > 400 && y > 400 && x < chart.frame.w - 400 && y < chart.frame.h - 400) { bd = r; best = [x, y]; }
    }
  }
  if (!best) throw new Error(`${map.name}: no anchorage for ${s.name}`);
  const [x, y] = best;
  const [nx, ny] = chart.normal(x, y);
  // the walls stand inland of the shore, far enough that they are all on dry land, or on
  // a narrow headland (the Rock of Gibraltar) as far from the water as it goes
  let fx = x, fy = y, low = Infinity, lx = x, ly = y;
  for (let k = 0; k < 120; k++) {
    fx -= nx * 6; fy -= ny * 6;
    const d = chart.dist(fx, fy);
    if (d < low) { low = d; lx = fx; ly = fy; }
    if (d < -(kind.radius * 0.85 + 6) || (low < 0 && d > low + 12)) break;
  }
  fx = lx; fy = ly;
  const rnd = seeded(s.id.length * 7919 + Math.round(tx));
  const site = {
    id: s.id, kind: s.kind, name: s.name, x, y, fort: { x: fx, y: fy }, heading: Math.atan2(ny, nx),
    walls: s.walls || map.walls, houses: map.houses, snap: Math.round(bd),
    hpMax: kind.hp, hp: kind.hp, guns: kind.guns, range: kind.range, reload: kind.reload, radius: kind.radius,
    loot: Math.round(kind.loot[0] + rnd() * (kind.loot[1] - kind.loot[0])),
    people: Math.round(kind.people[0] + rnd() * (kind.people[1] - kind.people[0])),
    storm: kind.storm, fortClock: rnd() * 3, seed: Math.floor(rnd() * 1e6), warn: `${s.name} opens fire!`,
  };
  // a village or a town: what it wants of the goods its coast is short of, and what it has to sell (src/sim/settlements.js)
  if (kind.settled) Object.assign(site, market(s.kind, SITE_GOODS[s.kind]?.goods || [], map.wants, rnd));
  return site;
}

/** A way in and out, on the chart's edge: the open water nearest where the map puts it. */
function placeEdge(chart, map, e) {
  const { w, h } = chart.frame;
  const [px, py] = chart.frame.project(e.lon, e.lat);
  // which side it is on, and the way inward from there
  const sides = [[Math.abs(px), 1, 0], [Math.abs(px - w), -1, 0], [Math.abs(py), 0, 1], [Math.abs(py - h), 0, -1]].sort((a, b) => a[0] - b[0]);
  const [, ix, iy] = sides[0];
  // as wide a stretch of open water as there is near the spot: a river mouth or a narrow channel will do if that's all there is
  let best = null, bd = Infinity;
  for (const [clear, mouth] of [[420, 200], [260, 110], [170, 60]]) {
    for (let off = 0; off <= 3000 && !best; off += 40) {
      for (const sgn of [1, -1]) {
        const ax = ix ? (ix > 0 ? 0 : w) : Math.min(w, Math.max(0, px + sgn * off));
        const ay = iy ? (iy > 0 ? 0 : h) : Math.min(h, Math.max(0, py + sgn * off));
        const x = ax + ix * EDGE_IN, y = ay + iy * EDGE_IN;
        if (x < EDGE_IN || y < EDGE_IN || x > w - EDGE_IN || y > h - EDGE_IN) continue;
        if (chart.dist(x, y) > clear && chart.dist(ax + ix * 40, ay + iy * 40) > mouth && off < bd) { bd = off; best = [x, y]; }
      }
    }
    if (best) break;
  }
  if (!best) throw new Error(`${map.name}: no open water for the way out ${e.name}`);
  return { id: e.id, name: e.name, x: best[0], y: best[1], inward: Math.atan2(iy, ix), snap: Math.round(bd) };
}

/**
 * Where captains come in: open water just inside the chart's edge, heading inward, well clear of every
 * way out (ENTRY_CLEAR), so where she comes in is never where she gets out. If the chart's edge has no
 * such water (a narrow strait), anywhere on the chart that is clear of the ways out will do.
 */
function placeEntries(chart, edges, sites) {
  const { w, h } = chart.frame, out = [];
  const add = (x, y, heading, side) => {
    if (chart.dist(x, y) > ENTRY_SEA && edges.every((e) => Math.hypot(e.x - x, e.y - y) > ENTRY_CLEAR)
      && sites.every((q) => Math.hypot(q.x - x, q.y - y) > ENTRY_SITES)) out.push({ x, y, heading, side });
  };
  for (let t = EDGE_IN; t <= w - EDGE_IN; t += 200) { add(t, EDGE_IN, Math.PI / 2, 'north'); add(t, h - EDGE_IN, -Math.PI / 2, 'south'); }
  for (let t = EDGE_IN; t <= h - EDGE_IN; t += 200) { add(EDGE_IN, t, 0, 'west'); add(w - EDGE_IN, t, Math.PI, 'east'); }
  if (out.length) return near(out, edges);
  for (let y = EDGE_IN; y <= h - EDGE_IN; y += 400) for (let x = EDGE_IN; x <= w - EDGE_IN; x += 400) add(x, y, Math.atan2(h / 2 - y, w / 2 - x), null);
  return near(out, edges);
}
/** Those within ENTRY_FAR of a way out, if there are any: nobody should spend half the voyage just getting out. */
function near(entries, edges) {
  const close = entries.filter((c) => edges.some((e) => Math.hypot(e.x - c.x, e.y - c.y) <= ENTRY_FAR));
  return close.length ? close : entries;
}

// What a voyage's ships sail, from the classes that belong in its waters: the carriers trade, the handy and
// the fast go raiding, the big and the well-gunned keep the peace for the forts. RICHES: a carrier's cargo, against a trader's.
const ROLE_CLASSES = {
  trader: ['trader', 'fluyt', 'galleon', 'junk', 'dhow'],
  raider: ['piragua', 'sloop', 'schooner', 'xebec', 'dhow', 'brigantine', 'brig', 'junk'],
  navy: ['frigate', 'galleon', 'brig', 'xebec', 'junk'],
};
const FALLBACK = { trader: 'trader', raider: 'brig', navy: 'frigate', fisher: 'sloop' };
ROLE_CLASSES.fisher = ['piragua', 'sloop'];        // the smallest craft of her waters: a canoe or a sloop
ROLE_CLASSES.coaster = ['sloop', 'schooner', 'dhow', 'xebec', 'brigantine'];   // the handy craft that run along the coast
FALLBACK.coaster = 'sloop';
const FISHER_SPEED = 0.7;                           // a fishing boat sails slow and deep with her nets
const FISHER_NAMES = ['Little Mary', 'Two Sisters', 'Herring', 'Saint Peter', 'Good Intent', 'Gull', 'Faithful', 'Patience',
  'Saint Andrew', 'Mackerel', 'Brothers', 'Content', 'Sea Pie', 'Kittiwake', 'Plover', 'Jenny'];
const RICHES = { galleon: 2, fluyt: 1.6, junk: 1.2, dhow: 0.8 };

/** A loadout for one of a map's ships: role is trader, raider or navy (patrols and escorts). */
export function fleetLoadout(map, role) {
  const here = [...new Set(map.waters.flatMap((w) => classesIn(w, true)))].filter((c) => ROLE_CLASSES[role].includes(c));
  const cls = here.length ? pick(here) : FALLBACK[role];
  const C = CLASSES[cls], guns = C.slots.guns > 0;
  // raiders carry swivels for boarding range, warships gunlocks
  return { cls, battery: C.battery, upgrades: role === 'raider' && guns ? ['swivels'] : role === 'navy' ? navyFit(cls) : [] };
}

/**
 * What a warship of the garrison carries in her gun slot: gunlocks, but not on a xebec, whose light guns load quickly
 * enough already. With them she would reload faster than the beginner boat, with five guns a side to its three.
 */
export const navyFit = (cls) => (CLASSES[cls].slots.guns > 0 && cls !== 'xebec' ? ['locks'] : []);

/**
 * Where everything on a voyage's map stands: its sites on the real shore, its
 * ways out on the chart's edge, and the cays, the same every time, so the
 * browser works out the same as the server. map: from src/sim/maps.js; chart: its Chart.
 */
export function layout(map, chart) {
  const places = map.sites.map((s) => placeSite(chart, map, s));
  const edges = map.edges.map((e) => placeEdge(chart, map, e));
  const points = new Map();      // id -> { x, y }: every site and way out, for routes
  for (const p of [...places, ...edges]) points.set(p.id, p);
  const camps = placeCamps(chart, map, [...places, ...edges]);
  const cays = placeCays(chart, [...places, ...edges, ...camps], Math.round(chart.frame.w * chart.frame.h / 4e6));
  return { places, edges, points, cays, camps };
}

const CAMP_CLEAR = 750;      // art px a camp's spot keeps from the map's places and ways out
const CAMP_APART = 900;      // ...and from another camp's
export const CAMP_SIGHT = 900;   // art px off (less in fog) at which a captain sights a camp ashore, and it goes on her chart

/**
 * Where a tribe's camp can stand on a map (maps.js, tribes): spots on the shore with room ashore for the huts, well
 * clear of its towns, villages, forts and ways out, the same every time, so the browser clears the ground for them as
 * the server does. Each voyage settles some of them (Voyage, constructor); the rest are only a glade by the shore.
 */
function placeCamps(chart, map, taken) {
  const T = map.tribes;
  if (!T) return [];
  const rnd = seeded([...map.id].reduce((a, c) => (Math.imul(a, 31) + c.charCodeAt(0)) >>> 0, 17));
  const { w, h } = chart.frame, out = [];
  for (let tries = 0; out.length < T.spots && tries < 8000; tries++) {
    const x = 600 + rnd() * (w - 1200), y = 600 + rnd() * (h - 1200), d = chart.dist(x, y);
    if (d < 120 || d > 210) continue;
    if (taken.some((o) => Math.hypot(o.x - x, o.y - y) < CAMP_CLEAR) || out.some((o) => Math.hypot(o.x - x, o.y - y) < CAMP_APART)) continue;
    const q = placeSite(chart, map, { id: `camp${out.length}`, kind: 'tribe', name: '', at: [x, y] });
    if (chart.dist(q.fort.x, q.fort.y) > -(q.radius * 0.85 + 6)) continue;     // no room ashore: a sandbar, a spit
    out.push(q);
  }
  return out;
}

export class Voyage extends World {
  /**
   * map: a map's id (src/sim/maps.js); polys: its coastline (assets/maps/<id>.js).
   * opts.chart: its Chart if already built; opts.debug as for a World; opts.minutes to shorten it for testing.
   */
  constructor(map, polys, opts = {}) {
    const def = MAP_BY_ID[map];
    if (!def) throw new Error(`No voyage map called ${map}`);
    const frame = mapFrame(def);
    super({ ...opts, chart: opts.chart || new Chart(polys, frame), map: def });
    this.length = (opts.minutes || SIZES[def.size].minutes) * 60;
    this.endsAt = this.length;
    this.wreckLife = Infinity;    // every wreck lies where she went down until the voyage is over
    this.warned = new Set();
    this.over = false;
    this.created = Date.now();
    this.results = [];            // how each captain's voyage ended, for the news
    this.raided = new Map();      // captain's uid -> the village or town she raided first: no settlement will deal with her
    // the treasure galleon: when she is sighted (opts.treasureAt in seconds, or false for none), and once she is, how she fares
    this.treasureAt = opts.treasureAt === false ? Infinity : opts.treasureAt ?? this.length * TREASURE_AT;
    this.treasure = null;
    this.treasureClock = 0;
    this.scheduleClosings(opts.closings !== false);
    // the weather (src/sim/weather.js): mostly clear, now and then a fog; opts.weather false for none, or a list of events
    this.weather = Array.isArray(opts.weather) ? opts.weather : opts.weather === false ? [] : planWeather(this.length, def.climate);
    this.fog = 0;
  }

  /** How far a captain sees now, in art px: less in fog. The server sends her only what lies within it (src/sim/host.js). */
  sightRange() { return sightRange(this.fog); }

  /** The fog: how thick it lies now, a minute's warning in the news before it rolls in, and word when it lifts. */
  updateWeather() {
    this.fog = fogAt(this.weather, this.t);
    for (const e of this.weather) {
      if (!e.warned && this.t >= e.start - FOG_WARN && this.t < e.end) {
        e.warned = true;
        this.news(`A fog bank is rolling in from the ${windward(this.wind.angle)}. In a minute you will see little past your own guns`);
      }
      if (!e.lifted && this.t >= e.end) { e.lifted = true; this.news('The fog has lifted'); }
    }
  }

  /** The weather as the captains' browsers need it, to draw the same fog at the same time. */
  weatherInfo() { return this.weather.map((e) => ({ kind: e.kind, start: e.start, end: e.end, ...(e.roll ? { roll: e.roll } : {}) })); }

  sendWeather() { this.emit({ t: 'weather', all: true, weather: this.weatherInfo() }); }

  /** Debug: fog rolls in now, in a few seconds, and lies for two minutes; or, if fog is in, it clears as quickly. */
  debugFog(p, say) {
    if (!this.debug) return say('Debug orders are switched off on this server');
    const now = this.weather.find((e) => this.t > e.start && this.t < e.end);
    if (now) {
      // thinning from as thick as it is now, over a few seconds at most
      const end = this.t + DEBUG_ROLL * rolledFor(fogAt([now], this.t));
      now.start = Math.min(now.start, this.t - DEBUG_ROLL); now.end = Math.min(now.end, end); now.roll = DEBUG_ROLL;
      say('The fog is clearing');
    } else {
      this.weather.push({ kind: 'fog', start: this.t, end: this.t + DEBUG_ROLL * 2 + 120, roll: DEBUG_ROLL, warned: true });
      this.weather.sort((a, b) => a.start - b.start);
      say('A fog rolls in');
    }
    this.sendWeather();
  }

  // -------------------------------------------------------------------------
  // Placing it all on the real shore
  // -------------------------------------------------------------------------
  place(opts) {
    const map = this.map = opts.map, chart = this.chart;
    this.size = SIZES[map.size];
    this.ports = []; this.portById = new Map(); this.sites = [];
    const L = layout(map, chart);
    this.places = L.places; this.edges = L.edges; this.points = L.points; this.cays = L.cays;
    // which of the map's camp spots have a tribe living there this voyage, and who: off the chart till sighted
    const T = map.tribes;
    if (T && L.camps.length) {
      const spots = shuffled(L.camps), names = shuffled(T.names);
      for (const q of spots.slice(0, Math.min(T.settled, names.length))) {
        q.name = names.pop();
        q.noun = T.noun || 'Tribe';           // what it is called: a tribe, or where none lived, a camp
        if (T.gifts) q.gifts = T.gifts;       // what its people have to give
        this.places.push(q);
        this.points.set(q.id, q);
      }
    }
    this.nav = new Nav(chart);
    this.entries = placeEntries(chart, this.edges, this.places);
    this.lanes = map.lanes.map((l) => placeRoute(l, chart, this.nav, (id) => this.points.get(id), (lon, lat) => chart.frame.project(lon, lat)));
    const t = map.traffic;
    this.npcCounts = { trader: t.traders, navy: t.patrols, raider: t.raiders, fisher: t.fishers || 0, coaster: t.coasters || 0 };
  }

  // -------------------------------------------------------------------------
  // NPCs: merchantmen on the lanes (some escorted), patrols round the forts, pirates
  // -------------------------------------------------------------------------
  populate() {
    for (const [role, n] of Object.entries(this.npcCounts)) for (let i = 0; i < n; i++) this.spawnNpc(role, true);
    seedSea(this);
  }

  spawnNpc(role, anywhere = false) {
    if (role === 'fisher') return this.spawnFisher(anywhere);
    if (role === 'coaster') return this.spawnCoaster(anywhere);
    const loadout = fleetLoadout(this.map, role);
    const ship = new Ship(loadout);
    ship.ai = { role };
    ship.faction = role === 'trader' ? 'trade' : role === 'navy' ? 'garrison' : 'pirate';
    ship.name = pick(NAMES[role]);
    let x, y, heading = rand(0, TAU);
    if (role === 'trader') {
      // along one of the trade routes, either way, keeping her own distance off its line
      const lane = pick(this.lanes), reverse = Math.random() < 0.5;
      const route = sailRoute(lane.route, this.chart, { reverse, off: rand(40, 220), wander: 90 });
      ship.ai.dest = reverse ? lane.from : lane.to;
      // bound for a way out, she sails on past it and off the chart
      const out = this.edgeById(ship.ai.dest);
      if (out) route.push(ship.ai.exit = this.beyond(out, OFF_CHART + 300));
      ship.cargo = Math.round(rand(180, 520) * (RICHES[loadout.cls] || 1));
      ship.maxSpeed *= MERCHANT_SPEED;
      let k = 1;
      if (anywhere && route.length > 2) k = 1 + Math.floor(rand(0, route.length - 2));
      const [ax, ay] = route[k - 1], [bx, by] = route[k];
      const f = anywhere ? Math.random() : 0;
      x = ax + (bx - ax) * f; y = ay + (by - ay) * f;
      heading = Math.atan2(by - ay, bx - ax);
      ship.ai.route = route.slice(k);
      // come in by a way in, she was sighted coming over the horizon beyond it
      const into = !anywhere && this.edgeById(reverse ? lane.to : lane.from);
      if (into) { [x, y] = this.beyond(into, OFF_CHART - 250); heading = into.inward; ship.ai.route = route; }
    } else if (role === 'navy') {
      const forts = this.places.filter((p) => p.hpMax > 0);
      const home = forts.length ? pick(forts) : pick(this.places);
      ship.ai.patrol = { x: home.x, y: home.y };
      ship.ai.home = home.id;
      ship.cargo = Math.round(rand(40, 120));
      [x, y] = this.openNear(home.x, home.y, anywhere ? 2000 : 600);
    } else {
      const lane = pick(this.lanes), p = pick(lane.route);
      ship.cargo = Math.round(rand(100, 300));
      if (anywhere) [x, y] = this.openNear(p[0], p[1], 1500);
      else {
        // in from beyond the way in she came by, then off cruising
        const e = this.points.get(lane.from), into = this.edgeById(lane.from);
        if (into) { [x, y] = this.beyond(into, OFF_CHART - 250); heading = into.inward; ship.ai.route = [[e.x, e.y]]; }
        else { x = e.x; y = e.y; }
      }
    }
    ship.refit(x, y, heading);
    ship.sail = 2; ship.set = [1, 1]; ship.speed = 20;
    this.ships.set(ship.id, ship);
    // some merchantmen sail with a warship on their quarter
    if (role === 'trader' && Math.random() < this.map.traffic.escorts) {
      const e = new Ship(fleetLoadout(this.map, 'navy'));
      e.ai = { role: 'escort', ward: ship.id, station: Math.random() < 0.5 ? 1 : -1 };
      e.faction = 'garrison';
      e.name = pick(NAMES.navy);
      e.cargo = Math.round(rand(30, 90));
      const fx = Math.cos(heading), fy = Math.sin(heading);
      let ex = x - fx * 150 - fy * 80, ey = y - fy * 150 + fx * 80;
      if (this.chart.dist(ex, ey) < 120) { ex = x - fx * 180; ey = y - fy * 180; }
      e.refit(ex, ey, heading);
      e.sail = 2; e.set = [1, 1]; e.speed = 20;
      this.ships.set(e.id, e);
    }
    return ship;
  }

  /**
   * A fishing boat out of a village or town still standing: a small craft that sails out to its grounds a mile or so
   * off, works them, and comes home, where she is gone and another puts out. She sails as a merchantman does (src/sim/
   * ai.js): she runs from trouble and strikes when caught, and the pirates are glad of her, though she carries little.
   */
  spawnFisher(anywhere = false) {
    const homes = this.places.filter((q) => SITE_KINDS[q.kind].settled && !q.sacked && !q.raider);
    if (!homes.length) return null;
    const home = pick(homes);
    const ship = new Ship(fleetLoadout(this.map, 'fisher'));
    ship.ai = { role: 'trader', fisher: true, dest: home.id, home: home.id };
    ship.faction = 'trade';
    ship.name = pick(FISHER_NAMES);
    ship.cargo = Math.round(rand(30, 90));
    ship.maxSpeed *= FISHER_SPEED;
    const route = this.fishingTrip(home, home.x, home.y);
    let k = 0;
    if (anywhere) k = Math.floor(rand(0, route.length - 1));
    const [x, y] = k ? route[k - 1] : [home.x, home.y], [bx, by] = route[k];
    ship.ai.route = route.slice(k);
    ship.refit(x, y, Math.atan2(by - y, bx - x));
    ship.sail = 1; ship.set = [1, 1]; ship.speed = 12;
    this.ships.set(ship.id, ship);
    return ship;
  }

  /** A fishing boat's trip from (x, y): out to her grounds a mile or so off home, a few casts there, and home. */
  fishingTrip(home, x, y) {
    const grounds = this.openNear(home.x, home.y, 1100), way = [];
    for (let k = 0; k < 3; k++) way.push(this.openNear(grounds[0], grounds[1], 350));
    const out = this.nav.route(x, y, way[0][0], way[0][1]) || [way[0]];
    const back = this.nav.route(way[2][0], way[2][1], home.x, home.y) || [[home.x, home.y]];
    return [...out, ...way.slice(1), ...back];
  }

  /**
   * A ship nobody sails has got where she was bound (src/sim/world.js asks). Off past the chart's edge, or where no
   * captain can see her, she is let go. In a captain's sight she is not: no ship vanishes in front of anyone. She lies
   * there a while instead (a fishing boat in her harbor, a coaster or merchantman at her town, an escort by her charge),
   * then sets off again (onward); she is let go once nobody can see her (tick).
   */
  letGo(s) {
    if (this.offChart(s.x, s.y) > OFF_CHART || !this.watched(s)) return true;
    s.ai.arrived = false;
    s.ai.moored = { until: this.t + rand(MOOR_MIN, MOOR_MAX) };
    s.sail = 0;
    return false;
  }

  /** Whether any captain still on the sea could have this ship in sight (or nearly: the server sends ships within VIEW). */
  watched(s) {
    for (const p of this.players.values()) {
      const o = p.ship;
      if (o && o !== s && this.ships.has(o.id) && Math.hypot(o.x - s.x, o.y - s.y) < VIEW + WATCH_SLACK) return true;
    }
    return false;
  }

  /**
   * Where a ship that lay at her journey's end in a captain's sight goes next: a fishing boat out on another trip, a
   * coaster on to another village or town, a merchantman out over the horizon by one of the ways out. False if there is
   * nowhere (she lies on). An escort has no journey of her own: she goes back to her charge, or patrols if it has gone.
   */
  onward(s) {
    const a = s.ai;
    if (a.role !== 'trader' || a.treasure) return a.role === 'escort';
    if (a.fisher) {
      const home = this.points.get(a.home);
      if (!home || home.sacked) return false;
      a.route = this.fishingTrip(home, s.x, s.y);
      return true;
    }
    if (a.coaster) {
      const ports = this.places.filter((q) => SITE_KINDS[q.kind].settled && !q.sacked && q.id !== a.dest);
      for (let k = 0; k < 6 && ports.length; k++) {
        const to = pick(ports), route = this.nav.route(s.x, s.y, to.x, to.y);
        if (route?.length) { a.route = route; a.dest = to.id; return true; }
      }
      return false;
    }
    for (let k = 0; k < 4; k++) {
      const out = pick(this.edges), route = this.nav.route(s.x, s.y, out.x, out.y);
      if (route?.length) { a.route = [...route, a.exit = this.beyond(out, OFF_CHART + 300)]; a.dest = out.id; return true; }
    }
    return false;
  }

  /**
   * A coaster: a small merchantman running from one village or town of the map to another, through the channels and
   * along the shore away from the trade routes. Arrived, she is gone and another sets out. She sails as a merchantman.
   */
  spawnCoaster(anywhere = false) {
    const ports = this.places.filter((q) => SITE_KINDS[q.kind].settled && !q.sacked);
    if (ports.length < 2) return null;
    // two places the sea joins (an island's harbor may lie in water of its own on the nav grid)
    let from, to, route = null;
    for (let k = 0; k < 8 && !route?.length; k++) {
      from = pick(ports); to = pick(ports.filter((q) => q !== from));
      route = this.nav.route(from.x, from.y, to.x, to.y);
    }
    if (!route?.length) return null;
    const ship = new Ship(fleetLoadout(this.map, 'coaster'));
    ship.ai = { role: 'trader', coaster: true, dest: to.id };
    ship.faction = 'trade';
    ship.name = pick(NAMES.trader);
    ship.cargo = Math.round(rand(100, 260));
    ship.maxSpeed *= MERCHANT_SPEED;
    let k = 0;
    if (anywhere) k = Math.floor(rand(0, route.length));
    const [x, y] = k ? route[k - 1] : [from.x, from.y], [bx, by] = route[k];
    ship.ai.route = route.slice(k);
    ship.refit(x, y, Math.atan2(by - y, bx - x));
    ship.sail = 2; ship.set = [1, 1]; ship.speed = 16;
    this.ships.set(ship.id, ship);
    return ship;
  }

  /** Open water within r of a point, clear of the land and the edge. */
  openNear(x0, y0, r) {
    const { w, h } = this.chart.frame;
    for (let i = 0; i < 40; i++) {
      const a = rand(0, TAU), d = rand(r * 0.3, r);
      const x = x0 + Math.cos(a) * d, y = y0 + Math.sin(a) * d;
      if (x > 300 && y > 300 && x < w - 300 && y < h - 300 && this.chart.dist(x, y) > 220) return [x, y];
    }
    return [x0, y0];
  }

  /**
   * Where a pirate cruises next (src/sim/ai.js asks): half the time somewhere off a lane, lying in wait; otherwise a
   * sweep to open water anywhere on the chart, the bays and the channels away from the lanes too.
   */
  cruise(ship) {
    let x, y;
    if (Math.random() < 0.5) { const p = pick(pick(this.lanes).route); [x, y] = this.openNear(p[0], p[1], 900); }
    else {
      const { w, h } = this.chart.frame;
      [x, y] = this.openNear(rand(500, w - 500), rand(500, h - 500), 1500);
    }
    return this.nav.route(ship.x, ship.y, x, y) || [[x, y]];
  }

  /** A merchantman's way to where she was bound, after she ran from a fight. */
  routeTo(ship, id) {
    const back = rejoin(ship, this.nav, ship.ai?.route);
    if (back) return back;
    const p = this.points.get(id) || this.edges[0];
    const way = this.nav.route(ship.x, ship.y, p.x, p.y) || [[p.x, p.y]];
    const out = this.edgeById(p.id);
    if (out) way.push(ship.ai.exit = this.beyond(out, OFF_CHART + 300));
    return way;
  }

  /**
   * Where a captain comes in (placeEntries): as far as can be from the other captains, or anywhere if she is
   * alone, so long as the sea joins it to a way out. Failing all that, on a way out as it used to be.
   */
  entryFor(p) {
    const others = [...this.players.values()].filter((o) => o !== p && !o.voyage?.done).map((o) => o.ship);
    const score = (c) => (others.length ? Math.min(...others.map((s) => Math.hypot(s.x - c.x, s.y - c.y))) : Math.random());
    for (const c of this.entries.map((c) => [score(c), c]).sort((a, b) => b[0] - a[0]).map((a) => a[1])) {
      if (c.reach === undefined) c.reach = this.edges.some((e) => this.nav.route(c.x, c.y, e.x, e.y));
      if (c.reach) return c;
    }
    const e = this.edges[0];
    return { x: e.x, y: e.y, heading: e.inward, side: null };
  }

  edgeById(id) { return this.edges.find((e) => e.id === id) || null; }

  /** d art px out past a way out, off the chart: the NPCs come in from just inside OFF_CHART and make for beyond it. */
  beyond(edge, d) {
    const back = EDGE_IN + d;
    return [edge.x - Math.cos(edge.inward) * back, edge.y - Math.sin(edge.inward) * back];
  }

  /** How far past the chart's edge a point lies (0 on it). */
  offChart(x, y) {
    const { w, h } = this.chart.frame;
    return Math.max(0, -x, -y, x - w, y - h);
  }

  // -------------------------------------------------------------------------
  // The treasure galleon
  // -------------------------------------------------------------------------
  /**
   * Halfway through, a treasure galleon is sighted coming in by one way and bound out by another, under a strong escort,
   * and every captain is told where she is from then on (treasureState). The pair of ways is the one whose passage
   * takes nearest TREASURE_RUN of the time left, so she is still on the chart for most of the rest of the voyage.
   */
  spawnTreasure() {
    const ship = new Ship({ cls: 'galleon', battery: CLASSES.galleon.battery, upgrades: ['locks'] });
    ship.maxSpeed *= TREASURE_SPEED;     // deep with treasure: slow, and anyone can run her down
    const pace = ship.maxSpeed * 50 * 0.7;     // px/s she makes good on average, on and off the wind
    const want = (this.endsAt - this.t) * TREASURE_RUN;
    let best = null;
    for (const a of this.edges) for (const b of this.edges) {
      if (a === b) continue;
      const way = this.nav.route(a.x, a.y, b.x, b.y) || [[b.x, b.y]];
      let len = 2 * (OFF_CHART + EDGE_IN), px = a.x, py = a.y;
      for (const [x, y] of way) { len += Math.hypot(x - px, y - py); px = x; py = y; }
      const score = Math.abs(len / pace - want) * rand(1, 1.15);
      if (!best || score < best.score) best = { a, b, way, score };
    }
    const { a: from, b: to, way } = best;
    ship.ai = { role: 'trader', treasure: true, dest: to.id };
    ship.faction = 'trade';
    ship.name = pick(TREASURE_NAMES);
    ship.cargo = Math.round(rand(600, 900));       // her specie, all in coin (src/sim/plunder.js holdOf)
    ship.treasure = { ...TREASURE_HOLD };
    ship.ai.route = [[from.x, from.y], ...way, ship.ai.exit = this.beyond(to, OFF_CHART + 300)];
    const [x, y] = this.beyond(from, OFF_CHART - 250);
    ship.refit(x, y, from.inward);
    ship.sail = 2; ship.set = [1, 1]; ship.speed = 20;
    this.ships.set(ship.id, ship);
    // her escort: the heaviest warships in these waters, on either quarter and astern
    const here = [...new Set(this.map.waters.flatMap((w) => classesIn(w, true)))];
    const cls = ['frigate', 'galleon', 'junk', 'brig', 'xebec'].find((c) => here.includes(c)) || 'frigate';
    const fx = Math.cos(from.inward), fy = Math.sin(from.inward);
    for (let i = 0; i < TREASURE_ESCORTS; i++) {
      const station = [1, -1, 0][i % 3];
      const e = new Ship({ cls, battery: CLASSES[cls].battery, upgrades: navyFit(cls) });
      e.ai = { role: 'escort', ward: ship.id, station };
      e.faction = 'garrison';
      e.name = pick(NAMES.navy);
      e.cargo = Math.round(rand(30, 90));
      e.refit(x - fx * (station ? 150 : 200) - fy * station * 80, y - fy * (station ? 150 : 200) + fx * station * 80, from.inward);
      e.sail = 2; e.set = [1, 1]; e.speed = 20;
      this.ships.set(e.id, e);
    }
    this.treasure = { id: ship.id, name: ship.name, from: from.id, to: to.id, state: 'sailing', x, y, heading: from.inward, by: null, wreck: null, value: treasureWorth(ship.treasure) };
    this.news(`A treasure galleon, the ${ship.name}, is sighted coming in by ${from.name}, bound out by ${to.name} under a strong escort`);
    for (const p of this.players.values()) {
      if (!p.voyage?.done) this.emit({ t: 'toast', to: p.id, text: `The treasure galleon ${ship.name} is sighted! She is on your chart (M), bound out by ${to.name}` });
    }
    this.sendTreasure();
  }

  /** How the treasure galleon is doing, each step: struck, taken, sunk, got away, or her wreck picked clean. */
  updateTreasure() {
    const T = this.treasure;
    if (!T) return;
    const s = this.ships.get(T.id);
    const was = T.state;
    if (T.state === 'sunk') {
      const left = (T.wrecks || [T.wreck]).some((id) => Object.values(this.crates.get(id)?.items || {}).some((n) => n > 0));
      if (!left) { T.state = 'emptied'; this.news(`The ${T.name}'s treasure has been picked clean`); }
    } else if (!s) {
      if (T.state === 'taken') { T.state = 'carried'; }
      else if (T.state !== 'carried' && T.state !== 'gone' && T.state !== 'emptied') { T.state = 'gone'; this.news(`The treasure galleon ${T.name} got away by ${this.points.get(T.to).name}, her treasure with her`); }
    } else if (!s.sinking) {
      T.x = s.x; T.y = s.y; T.heading = s.heading;
      if (s.prizeOf && T.state !== 'taken') {
        const p = this.players.get(s.prizeOf);
        T.state = 'taken'; T.by = p?.profile.name || null;
        this.news(`${T.by || 'A captain'} has taken the treasure galleon ${T.name} as a prize!`);
      } else if (!s.prizeOf && s.ai?.struck && T.state === 'sailing') {
        const by = this.ships.get(s.ai.struck.by);
        T.state = 'struck'; T.by = by?.owner ? this.players.get(by.owner)?.profile.name || null : null;
        this.news(`The treasure galleon ${T.name} has struck her colors${T.by ? ` to ${T.by}` : ''}`);
      } else if (!s.prizeOf && !s.ai?.struck && (T.state === 'struck' || T.state === 'taken')) {
        T.state = 'sailing'; T.by = null;      // she made sail again, or her people rose and took her back
        this.news(`The treasure galleon ${T.name} is under way again`);
      }
    }
    if (T.state !== was || (this.treasureClock -= DT) <= 0) this.sendTreasure();
  }

  /**
   * When each way out but KEEP_OPEN closes: in seconds of the voyage (edge.shut), warned (edge.warned) and then shut
   * (edge.closed). Spread from CLOSE_FIRST of the voyage from its end to CLOSE_LAST from it, in a random order.
   */
  scheduleClosings(on) {
    for (const e of this.edges) { e.shut = Infinity; e.warned = false; e.closed = false; }
    if (!on || this.edges.length <= KEEP_OPEN) return;
    const first = Math.min(420, Math.max(180, this.length * CLOSE_FIRST), this.length * 0.5);   // (a short test voyage: half of it)
    const last = Math.min(first, Math.max(Math.min(90, first), this.length * CLOSE_LAST));
    const order = this.edges.slice().sort(() => Math.random() - 0.5).slice(0, this.edges.length - KEEP_OPEN);
    order.forEach((e, k) => { e.shut = this.endsAt - (order.length > 1 ? first - k * (first - last) / (order.length - 1) : first); });
  }

  /** The ways out closing: warned a minute before, then shut, and anyone counting in one turned away. */
  updateClosings() {
    for (const e of this.edges) {
      if (e.closed || this.t < e.shut - CLOSE_WARN) continue;
      if (!e.warned) {
        e.warned = true;
        this.news(`The navy is coming down on ${e.name}: that way out closes in one minute`);
        this.sendEdges();
      }
      if (this.t < e.shut) continue;
      e.closed = true;
      const open = this.edges.filter((o) => !o.closed).map((o) => o.name);
      this.news(`${e.name} is closed, a squadron lying across it. ${open.length === 1 ? `The only way out left is ${open[0]}` : `Still open: ${open.join(', ')}`}`);
      for (const p of this.players.values()) {
        const v = p.voyage;
        if (!v || v.done || v.exit?.id !== e.id) continue;
        v.exit = null;
        this.emit({ t: 'toast', to: p.id, text: `${e.name} is closed! Make for ${open.join(' or ')}` });
      }
      this.sendEdges();
    }
  }

  /** Which ways out are open, closing (and when, as time left on the voyage) or closed. */
  edgeState(e) { return { id: e.id, closed: e.closed, warned: e.warned, shutLeft: Number.isFinite(e.shut) ? Math.round(this.endsAt - e.shut) : null }; }

  sendEdges() { this.emit({ t: 'edges', all: true, edges: this.edges.map((e) => this.edgeState(e)) }); }

  /** Where the treasure galleon is and how she fares, for every captain's chart. */
  treasureState() {
    const T = this.treasure;
    if (!T) return null;
    return { id: T.id, name: T.name, from: T.from, to: T.to, state: T.state, by: T.by, x: r1(T.x), y: r1(T.y), heading: Math.round(T.heading * 100) / 100, value: T.value };
  }

  sendTreasure() {
    this.treasureClock = TREASURE_EVERY;
    this.emit({ t: 'treasure', all: true, treasure: this.treasureState() });
  }

  restock() {
    const have = { trader: 0, navy: 0, raider: 0, fisher: 0, coaster: 0 };
    for (const s of this.ships.values()) {
      const role = s.ai?.fisher ? 'fisher' : s.ai?.coaster ? 'coaster' : s.ai?.role;
      if (s.ai && !s.sinking && !s.ai.debug && !s.ai.extra && have[role] !== undefined) have[role]++;
    }
    if (this.over) return;
    for (const role of Object.keys(have)) if (have[role] < this.npcCounts[role]) { this.spawnNpc(role); break; }
  }

  // -------------------------------------------------------------------------
  // Captains
  // -------------------------------------------------------------------------
  /** A captain comes in by the way in furthest from the others, hold empty. */
  join(profile) {
    const p = this.newPlayer(profile);
    // A disconnected voyage is abandoned; a pending loss cannot deploy again.
    if (p.profile.fleet.pendingLoss || p.profile.inventory.raid) {
      beginLoss(p);
      p.profile.fleet.pendingLoss = null;
      bindVessel(p.profile, p.profile.fleet.starter);
      p.ship.loadout = p.profile.loadout;
      this.ships.delete(p.ship.id);
      p.ship = new Ship(p.profile.loadout);
      p.ship.owner = p.id;
      this.ships.set(p.ship.id, p.ship);
    }
    const at = this.entryFor(p);
    // side by side if someone else is already there
    let x = at.x, y = at.y;
    const across = at.heading + Math.PI / 2;
    for (const k of [0, 1, -1, 2, -2, 3, -3]) {
      const cx = at.x + Math.cos(across) * k * 90, cy = at.y + Math.sin(across) * k * 90;
      if (this.chart.dist(cx, cy) > 120 && !this.shipsNear(cx, cy, 60).some((o) => o !== p.ship)) { x = cx; y = cy; break; }
    }
    this.fitOut(p, x, y, at.heading);
    const condition = vessel(p.profile)?.condition;
    if (condition) p.ship.setState({ ...condition, x, y, heading: at.heading, speed: 0, sail: 0, set: [0, 0], anchored: false, drop: 0, cableOut: 0, anchorAt: null, bower: null, club: null, taut: 0 });
    p.profile.inventory.raid = { id: `${p.profile.uid}-${Date.now()}`, map: this.map.id };
    syncLayout(p.profile.inventory, p.ship);
    p.voyage = { from: at.side || 'sea', landing: null, exit: null, done: null, taken: [], sunk: 0, started: this.t };
    // the price on her head and her title, for everyone who sights her (src/sim/host.js info, src/client/status.js)
    p.ship.bounty = bountyOf(p.profile); p.ship.title = titleOf(p.profile);
    // the Crown's hunters, if she is notorious enough: sent after her a while in (updateHunters)
    const tier = tierOf(p.profile.sides?.notoriety || 0);
    if (tier.hunters) p.voyage.hunt = { n: tier.hunters, at: this.t + HUNT_DELAY, warned: false, sent: false, tier: tier.name };
    this.news(at.side ? `${p.profile.name} comes in from the ${at.side}` : `${p.profile.name} is sighted`);
    this.emit({ t: 'toast', to: p.id, text: `${this.map.name}: ${Math.round((this.endsAt - this.t) / 60)} minutes to plunder what you can and get out` });
    return p;
  }

  /**
   * A captain who leaves before getting out leaves her haul behind, and it floats: her cargo goes over the side where she
   * was. One who quits in the middle of a fight with another captain leaves her ship as well: she stays on the sea, drifting
   * under the sail she had, for ADRIFT_TIME, so whoever was fighting her can still sink her and take what she carried.
   */
  leave(id) {
    const p = this.players.get(id);
    let adrift = null;
    if (p && !p.voyage?.done) {
      // her hold lot by lot as it lay (coin and part-spent shot as they were), and her guns and fittings
      syncLayout(p.profile.inventory, p.ship);
      const s = p.ship, lots = [...(p.profile.inventory.layout?.cargo || []).filter(Boolean).map((e) => turnEntry(e, false)), ...fittedLots(s.loadout)], fled = this.engaged(s) && !s.sinking;
      this.finish(p, fled ? 'fled' : 'abandoned', fled);
      if (fled) adrift = this.setAdrift(s, lots, p.profile.name);
      else if (!s.sinking) { this.spill(s, lots, s.cargo, 'Abandoned ship'); s.cargo = 0; }
    }
    super.leave(id);
    if (adrift) this.ships.set(adrift.id, adrift);
  }

  // -------------------------------------------------------------------------
  // A captain away: the connection dropped, and her people keep the ship till they come back
  // -------------------------------------------------------------------------
  /** Can this captain's ship be held at sea while they are away (rather than given up)? */
  canHold(id) {
    const p = this.players.get(id);
    return !!p && !!p.voyage && !p.voyage.done && !p.ship.sinking && !this.over;
  }

  /**
   * The captain's connection has gone. Her ship stays, under her own people (steerAway): they keep her where she is,
   * out of trouble, fight back if attacked, and finish a count at a way out she was already in, but never set out
   * for one. She stays at sea till her captain comes back (back), gives her up (abandon), or the voyage ends.
   */
  away(id) {
    const p = this.players.get(id);
    if (!this.canHold(id)) return false;
    const v = p.voyage;
    this.endLanding(p, 'back'); this.endTask(p);
    p.inputs.length = 0;
    p.away = { since: this.t, counting: !!v.exit && !v.exit.blocked, ai: {} };
    p.ship.helm = 0;
    return true;
  }

  /** The captain is back aboard: her people hand the ship over as she is. */
  back(id) {
    const p = this.players.get(id);
    if (!p?.away) return;
    const gone = Math.round(this.t - p.away.since);
    p.away = null;
    p.ship.helm = 0;
    const v = p.voyage;
    this.emit({ t: 'toast', to: p.id, text: v.done ? 'Your voyage is over' : `Back aboard after ${gone >= 60 ? `${Math.round(gone / 60)} min` : `${gone} s`}. ${Math.ceil((this.endsAt - this.t) / 60)} minutes left` });
  }

  /** The captain gives the voyage up from ashore: the ship goes down where she lies, her hold into her wreck. */
  abandon(id) {
    const p = this.players.get(id);
    if (!p) return;
    const s = p.ship;
    if (!p.voyage.done) {
      if (!s.sinking) { s.crew = 0; s.founder(this.env); }      // her hold goes down into her wreck (World.onSinking)
      this.finish(p, 'abandoned');
    }
    p.away = null;
    super.leave(id);
    if (s.sinking) this.ships.set(s.id, s);     // she goes down on the chart for everyone to see, and is gone (tick)
  }

  /** One step of a captain-less ship's people: hold still, keep clear of the forts, fight back, finish a count already begun. */
  steerAway(p) {
    const s = p.ship, v = p.voyage, A = p.away, env = this.env;
    if (s.sinking || s.held) return;
    if (A.counting && v.exit && !v.exit.blocked) { s.sail = 0; s.helm = 0; return; }   // lying in the ring for the count to run out
    A.counting = false;
    const by = s.lastHit && this.t - s.lastHit.t < 30 ? this.ships.get(s.lastHit.by) : null;
    if (by && !by.sinking && by !== s && Math.hypot(by.x - s.x, by.y - s.y) < 1300 && this.inSight(s, by, true)) {
      // attacked: give as good as she gets, or run once she is badly hurt or has no guns to fight with
      if (s.hull < 40 || !(s.gunsReady?.(1) || s.gunsReady?.(-1))) flee(s, by, env, this, A.ai);
      else engage(s, by, env, this, A.ai);
      return;
    }
    // under a fort's guns: away from them
    const fort = this.places.find((q) => q.hp > 0 && Math.hypot(q.fort.x - s.x, q.fort.y - s.y) < q.range + 120);
    if (fort) {
      s.sail = 1;
      steer(s, avoid(s, Math.atan2(s.y - fort.fort.y, s.x - fort.fort.x), env, A.ai));
      return;
    }
    // otherwise she lies hove to where she is, clear of the rocks and out of the ways out
    const ring = this.edges.find((e) => Math.hypot(e.x - s.x, e.y - s.y) < EXIT_RADIUS + 60);
    if (ring || this.chart.dist(s.x, s.y) < 140) {
      s.sail = 1;
      const h = ring ? ring.inward : Math.atan2(...this.chart.normal(s.x, s.y).reverse());
      steer(s, avoid(s, h, env, A.ai));
      return;
    }
    s.sail = 0; s.helm = 0;
  }

  /** Her captain gone, a ship drifts on, nobody's, with what she carried aboard. */
  setAdrift(s, lots, captain) {
    s.owner = null;
    s.adrift = { until: this.t + ADRIFT_TIME, lots, captain };
    this.news(`${captain} quit the fight, leaving ${s.name === captain ? 'their ship' : `the ${s.name}`} adrift with nobody in command`);
    return s;
  }

  /** A ship given up: what was in her hold (lots, and any plunder counted in gold) left in crates where she lies, to be searched. */
  spill(s, lots, value, source) {
    dropCrates(this, s.x, s.y, [...lots, ...goldEntries(value)], source, crateCount(s), true);
  }

  /** Sunk on a voyage: the haul is lost, and the voyage is over (World calls this some seconds after she goes down). */
  lost(p) {
    if (!p.voyage?.done) this.finish(p, 'sunk');
  }

  /** A captain whose voyage is over gives no more orders. */
  applyInput(p, inp) {
    if (p.voyage?.done) { p.ack = inp.seq; return; }
    super.applyInput(p, inp);
  }

  /**
   * A captain's voyage is over. Only a captain who got out keeps her haul:
   * it is banked to her name (the plunder a captain brings home from a voyage
   * goes through here, for whatever the hideout does with it).
   */
  finish(p, result, keep = false) {
    const s = p.ship, v = p.voyage;
    if (v.done) return;
    // the prizes in company with her get out too: each joins her fleet with what she carries, or is sold if it is full
    // (homePrize); the rest are lost
    const prizes = result === 'escaped' ? prizesOf(this, p).filter((q) => Math.hypot(q.x - s.x, q.y - s.y) < PRIZE_ESCAPE) : [];
    const prizeList = prizes.map((q) => homePrize(p.profile, q));
    dismissFleet(this, p, ['escaped', 'abandoned', 'fled'].includes(result) ? 'remove' : 'scuttle');
    const full = occupiedSlots(p.profile.inventory.cargo) >= s.holdMax / 2;
    // got out: the coin in her hold comes home as gold to her captain's name, with her prizes' coin, ransoms and sales
    const coin = result === 'escaped' ? takeGold(p.profile.inventory) : 0;
    const haul = result === 'escaped' ? coin + Math.round(s.cargo) + prizeList.reduce((a, q) => a + q.gold, 0) : 0;
    const prof = p.profile;
    const rec = prof.voyages ||= { made: 0, escaped: 0, lost: 0, plunder: 0, best: 0 };
    rec.made++;
    let contracts = [];
    if (result === 'escaped') {
      // what she did on the voyage counts on her captain's contracts now she is home with it (src/sim/deeds.js)
      deed(p, 'escape');
      if (s.hull > 50) deed(p, 'escape_sound');
      if (full) deed(p, 'escape_full');
      if (haul >= 400) deed(p, 'escape_rich');
      deed(p, 'prize_home', prizeList.length);
      contracts = bankDeeds(prof, v.deeds || {});
      rec.escaped++;
      rec.plunder += haul;
      rec.best = Math.max(rec.best, haul);
      prof.gold += haul;
      s.cargo = 0;
      snapshotVessel(p);
    } else {
      rec.lost++;
      beginLoss(p);
      p.profile.fleet.pendingLoss = null;
      bindVessel(prof, prof.fleet.starter);
    }
    prof.inventory.raid = null;
    const notoriety = bankNotoriety(p, result);
    v.done = { result, haul, map: this.map.id, sides: (v.sides || []).slice(), notoriety, minutes: Math.round((this.t - v.started) / 6) / 10, taken: v.taken.slice(), sunk: v.sunk, boarded: v.boarded || 0, prizes: prizeList,
      contracts: contracts.map(([t, c]) => ({ trader: TRADERS[t]?.name || t, name: c.name })) };
    // over while she was away: her captain hears how it ended next time they come ashore (World.join)
    if (p.away) prof.whileAway = { result, haul, map: this.map.name };
    this.endLanding(p, 'back'); this.endTask(p); v.exit = null;
    if (!s.sinking && !keep) this.ships.delete(s.id);       // (one left adrift stays on the sea: see leave())
    p.inputs.length = 0;
    this.emit({ t: 'voyageEnd', to: p.id, ...v.done });
    const words = { escaped: `made it home with ${haul} gold`, sunk: 'went down with her haul', lost: 'was still on the chart when the time ran out', abandoned: 'gave up the voyage', fled: 'fled a fight and gave up the voyage' };
    this.news(`${prof.name} ${words[result]}`);
    this.results.push({ name: prof.name, result, haul });
  }

  command(id, msg) {
    const p = this.players.get(id);
    if (!p || !msg) return;
    const say = (text) => this.emit({ t: 'toast', to: id, text });
    if (p.voyage?.done) return;
    if (this.debug && isDebugOrder(msg.c)) markDebug(p.profile);     // never ranked on the Tally after (src/sim/sides.js)
    if (msg.c === 'inventory' || msg.c === 'search' || msg.c === 'prize') return super.command(id, msg);
    if (msg.c === 'land') return this.land(p, say);
    if (msg.c === 'deal' || msg.c === 'explore') return this.dealings(p, msg, say);
    if (msg.c === 'salvage') return this.salvage(p, msg, say);
    if (msg.c === 'debugHome') return this.debugHome(p, say);
    if (msg.c === 'debugFog') return this.debugFog(p, say);
    if (msg.c === 'name' || msg.c === 'spawnEnemy' || msg.c === 'debugShip' || msg.c === 'debugWind' || msg.c === 'debugBoardable' || msg.c === 'debugLoot' || msg.c === 'debugWreck' || msg.c === 'debugAmmo' || msg.c === 'debugAssortment' || msg.c === 'debugItem' || msg.c === 'debugContracts' || msg.c === 'board') return super.command(id, msg);
    say('That can wait till you are home');
  }

  /** Put a landing party ashore at the site she lies off. */
  land(p, say) {
    const s = p.ship, v = p.voyage;
    if (s.sinking) return;
    if (v.landing) { this.endLanding(p, 'back'); return say('Your party comes back aboard'); }
    let site = null, bd = LAND_RANGE, camp = null;
    for (const q of this.places) {
      const d = Math.hypot(q.x - s.x, q.y - s.y);
      if (SITE_KINDS[q.kind].native) { if (d < LAND_RANGE) camp = q; continue; }     // nothing there worth a raid
      if (d < bd) { bd = d; site = q; }
    }
    if (!site && camp) return say(`The ${camp.name} have nothing worth taking: send a party to explore their camp instead`);
    if (!site) return say('Bring her in close off a fort or a village to land a party');
    if (site.loot < 10 && site.people <= 0) return say(`There is nothing left at ${site.name}`);
    if (site.hp > 0) return say(`Silence the guns of ${site.name} before you land`);
    if (s.speed > LAND_SPEED) return say('Heave to or let go the anchor before you put the boats over');
    if (s.crew < s.crewMax * 0.3) return say('Too few hands to spare for a landing party');
    if (v.task) this.endTask(p);
    this.outlaw(s);               // a Crown privateer who raids the Crown's coast is an outlaw
    v.landing = { site: site.id, t: 0, clock: 0 };
    if (SITE_KINDS[site.kind].settled) {
      (site.foes ||= new Set()).add(p.profile.uid);     // they won't deal with her again,
      // and word goes round: no village or town on this coast will deal with her for the rest of the voyage
      if (!this.raided.has(p.profile.uid)) {
        this.raided.set(p.profile.uid, site.name);
        this.emit({ t: 'toast', to: p.id, text: `Word of the raid on ${site.name} will spread: no village or town on this coast will deal with you now` });
      }
    }
    site.raider = s.id; site.raidEnd = null;     // everyone in sight sees the boats go in and the fight (src/client/raid.js)
    this.siteChanged(site);
    this.alarm(site, s);
    say(SITE_KINDS[site.kind].settled ? `Your party goes ashore at ${site.name}, armed` : `Your party storms ${site.name}`);
  }

  /** The settlement she lies off, near enough and slow enough to deal with, or null and why not. */
  settlementFor(p, id) {
    const s = p.ship, q = this.points.get(id);
    if (!q || !(SITE_KINDS[q.kind]?.settled || SITE_KINDS[q.kind]?.native)) return [null, 'There is nobody there to deal with'];
    if (Math.hypot(q.x - s.x, q.y - s.y) > LAND_RANGE) return [null, `Bring her in within hail of ${q.name}`];
    if (s.speed > LAND_SPEED) return [null, 'Heave to or let go the anchor first'];
    if (SITE_KINDS[q.kind].native) return [q, null];     // a tribe pays no heed to what is said along the coast: it takes its chances
    const why = refusal(q, p, this.raided.get(p.profile.uid));
    return why ? [null, why] : [q, null];
  }

  /** Peaceable dealings at a village or town: a trade (src/sim/settlements.js), or a party sent to explore inland. */
  dealings(p, msg, say) {
    const s = p.ship, v = p.voyage;
    if (s.sinking) return;
    const [q, why] = this.settlementFor(p, msg.site);
    if (!q) return say(why);
    const native = !!SITE_KINDS[q.kind].native;
    if (msg.c === 'deal' && native) return say(`The ${q.name} have nothing to trade: send a party to explore their camp`);
    if (msg.c === 'deal' && msg.act === 'patch') return this.patch(p, q, say);
    if (msg.c === 'deal') return deal(this, p, q, msg, say);
    if (v.task?.kind === 'patch') return say('The yard is at work on her: wait till it is done');
    if (v.landing || v.task) return say('Your boats are already away');
    if ((q.explored ||= new Set()).has(p.profile.uid)) return say(`Your people have seen all there is to see at ${q.name}`);
    if (s.crew < 6) return say('Too few hands to spare a party');
    v.task = { kind: 'explore', id: q.id, t: 0, need: native ? TRIBE.explore : MARKETS[q.kind].explore };
    q.visitor = s.id; q.visitEnd = null;
    this.siteChanged(q);
    say(native ? `A party goes ashore to the camp of the ${q.name}, unarmed: they may make it welcome, or not` : `A party goes ashore at ${q.name} in peace, to look about`);
  }

  /**
   * A town's yard patches her hull, up to what it can (MARKETS patchTo), a point at a time while she lies there: slowly,
   * and paid for point by point, coin aboard first. It stops when she gets under way, or when she can pay no more.
   */
  patch(p, q, say) {
    const s = p.ship, v = p.voyage, m = MARKETS[q.kind];
    if (!m.patch) return say(`There are no carpenters to spare at ${q.name}: a town's yard can patch her`);
    if (v.task?.kind === 'patch') return say('The yard is already at work on her');
    if (v.landing || v.task) return say('Your boats are away: wait till they are back');
    if (s.hull >= m.patchTo) return say(`The yard at ${q.name} can do no more for her`);
    if (purse(p) < m.patch) return say(`The yard wants ${m.patch} gold for each point of her hull`);
    const pts = Math.ceil(m.patchTo - s.hull);
    v.task = { kind: 'patch', id: q.id, t: 0, need: pts * PATCH_SECS, clock: 0, paid: 0 };
    say(`The yard at ${q.name} sets to work on her: keep her lying here. ${m.patch} gold a point as it is done`);
  }

  /** Send the boats across to a wreck she lies alongside. */
  salvage(p, msg, say) {
    const s = p.ship, v = p.voyage, wr = this.wrecks.get(Number(msg.id));
    if (s.sinking) return;
    if (!wr || wr.emptied) return say('There is nothing left aboard her');
    if (Math.hypot(wr.x - s.x, wr.y - s.y) > WRECK_REACH) return say(`Bring her alongside the ${wr.name} first`);
    if (s.speed > WRECK_SPEED) return say('Heave to before you put the boats over');
    if (v.landing || v.task) return say('Your boats are already away');
    if (wr.busy && wr.busy !== s.id) return say('Another crew is already picking her over');
    v.task = { kind: 'salvage', id: wr.id, t: 0, need: SALVAGE_TIME };
    wr.busy = s.id;
    say(`The boats pull across to the ${wr.name}`);
  }

  /** A party exploring or salvaging: done, or broken off if she drifts away or gets under way. */
  updateTask(p) {
    const v = p.voyage, s = p.ship, T = v.task;
    if (!T) return;
    const ashore = T.kind !== 'salvage', at = ashore ? this.points.get(T.id) : this.wrecks.get(T.id);
    const reach = ashore ? BREAK_RANGE : WRECK_REACH + 60;
    if (!at || Math.hypot(at.x - s.x, at.y - s.y) > reach || s.speed > LAND_SPEED + 6) {
      this.endTask(p);
      this.emit({ t: 'toast', to: p.id, text: T.kind === 'patch' ? `She got under way: the yard stopped work with her hull at ${Math.round(s.hull)}%` : 'She got under way: your boats come back empty-handed' });
      return;
    }
    T.t += DT;
    if (T.kind === 'patch') { this.updatePatch(p, at, T); return; }
    if (T.t < T.need) return;
    this.endTask(p);
    if (T.kind === 'salvage') { this.emit({ t: 'toast', to: p.id, text: salvaged(this, p, at) }); return; }
    // home from exploring: what they found
    at.explored.add(p.profile.uid);
    deed(p, 'explore');
    const f = SITE_KINDS[at.kind].native ? tribeFind(at, s, Math.random(), this.raided.has(p.profile.uid)) : exploreFind(at, s);
    if (f.attack) {
      const n = loseCrew(s, f.attack);
      f.text += n ? `: ${n} ${n === 1 ? 'man' : 'men'} lost` : '';
      this.feed(s, null, 'Your party is driven off');
    }
    // what the party is given the place no longer has: what a find is worth comes out of its strongbox, the men who go
    // with her out of its people, and the coin is put aboard as coin, hers if she gets it home
    if (f.items) {
      const items = { ...f.items }, got = stow(p, f.items);
      if (!got) f.text += ', but there was no room for it in the hold';
      else for (const [id] of Object.entries(items)) if (!ITEMS[id]?.rare) at.loot = Math.max(0, at.loot - ITEMS[id].price);
    }
    if (f.men) { const was = s.crew; s.crew = Math.min(s.crewMax, s.crew + f.men); at.people = Math.max(0, at.people - (s.crew - was)); deed(p, 'recruit', s.crew - was); }
    if (f.heal) { s.crew = Math.min(s.crewMax, s.crew + s.wounded); s.wounded = 0; }
    if (f.gold) {
      const coin = stowGold(p.profile.inventory, f.gold, s.holdMax - s.cargo, s);
      at.loot = Math.max(0, at.loot - coin);
      if (coin < f.gold) f.text += coin ? `, but only ${coin} of it would go in the hold` : ', but there was no room in the hold for the coin';
    }
    this.siteChanged(at);
    this.emit({ t: 'toast', to: p.id, text: f.text });
    if (f.rumour) rumour(this, p, 'The');
  }

  /** The yard at work: a point of hull each PATCH_SECS, paid for as it is done. */
  updatePatch(p, q, T) {
    const s = p.ship, m = MARKETS[q.kind];
    let broke = false;
    for (T.clock += DT; T.clock >= PATCH_SECS && s.hull < m.patchTo; T.clock -= PATCH_SECS) {
      if (!pay(p, m.patch)) { broke = true; break; }
      s.hull = Math.min(m.patchTo, s.hull + 1);
      s.leak *= 0.9;
      T.paid += m.patch;
    }
    T.need = T.t + Math.max(0, Math.ceil(m.patchTo - s.hull)) * PATCH_SECS - T.clock;    // she may be hit while it works
    if (!broke && s.hull < m.patchTo) return;
    this.endTask(p);
    if (T.paid) this.emit({ t: 'trade', to: p.id, site: q.id, x: q.x, y: q.y });
    this.emit({ t: 'toast', to: p.id, text: broke
      ? `The yard at ${q.name} stops work: you can't pay for more. Her hull is ${Math.round(s.hull)}% (${T.paid} gold)`
      : `The yard at ${q.name} has done what it can: her hull is ${Math.round(s.hull)}% (${T.paid} gold)` });
  }

  endTask(p) {
    const T = p.voyage.task;
    if (!T) return;
    p.voyage.task = null;
    if (T.kind === 'explore') { const q = this.points.get(T.id); if (q && q.visitor === p.ship.id) { q.visitor = 0; q.visitEnd = 'back'; this.siteChanged(q); } }
    else { const wr = this.wrecks.get(T.id); if (wr && wr.busy === p.ship.id) wr.busy = 0; }
  }

  /** Word of an attack goes round: the nearest patrol that isn't already fighting comes, one at a time. */
  alarm(site, ship) {
    this.provoke(ship);
    let best = null, bd = ALARM_RANGE;
    for (const o of this.ships.values()) {
      if (o.ai?.role !== 'navy' || o.sinking || o.ai.broke || o.ai.struck) continue;
      if ((o.ai.target === ship.id && o.ai.hunting) || (o.aggro?.by === ship.id && this.t - o.aggro.t < 60)) return;   // one is already on her way
      if (o.ai.hunting) continue;
      const d = Math.hypot(o.x - site.x, o.y - site.y);
      if (d < bd) { bd = d; best = o; }
    }
    if (best) best.aggro = { by: ship.id, t: this.t };
  }

  // -------------------------------------------------------------------------
  // The forts' walls and guns
  // -------------------------------------------------------------------------
  /**
   * A ball that has reached a fort's walls, low enough to strike them: the fort takes it. One that reaches a village's
   * or a town's houses stops among them and does them no harm. Only a ball that gets there counts: one that falls
   * short of the walls is spent on the ground or the water. (World.updateBalls asks.)
   */
  hitSite(b, reach = 0) {
    if (b.z >= WALL_TOP) return null;
    for (const q of this.places) {
      if (b.fort === q) continue;
      const R = q.radius * WALL_AT + reach;   // reach: a bomb bursting this far outside the walls still shakes them
      if (Math.abs(b.x - q.fort.x) > R || Math.abs(b.y - q.fort.y) > R || Math.hypot(b.x - q.fort.x, b.y - q.fort.y) > R) continue;
      if (q.hp > 0 && b.from) {
        this.outlaw(b.from);      // a Crown privateer who fires on the Crown's forts is an outlaw
        q.hp = Math.max(0, q.hp - b.ammo.hull * 2 * (b.power ?? 1));
        q.lastHit = { by: b.from.id, t: this.t };
        if (!q.alarmed || this.t - q.alarmed > 30) { q.alarmed = this.t; this.alarm(q, b.from); }
        if (q.hp <= 0) {
          this.news(`The guns of ${q.name} fall silent`);
          if (b.from.owner) this.emit({ t: 'toast', to: b.from.owner, text: `${q.name} is silenced. Lie off it and land a party (H) to storm it` });
        }
        this.siteChanged(q);
      }
      return { k: 'land', site: q.id };
    }
    return null;
  }

  /**
   * Is the ball over the cleared ground before a site's walls or houses? There the rough country that stops a low
   * ball anywhere else on the land is cut back, so it flies on until it strikes them or comes down. (World.updateBalls asks.)
   */
  clearedGround(b) {
    for (const q of this.places) {
      const R = q.radius + GLACIS;
      if (Math.abs(b.x - q.fort.x) <= R && Math.abs(b.y - q.fort.y) <= R && Math.hypot(b.x - q.fort.x, b.y - q.fort.y) <= R) return true;
    }
    return false;
  }

  updateForts(dt) {
    for (const q of this.places) {
      if (q.hp <= 0) continue;
      q.fortClock -= dt;
      if (q.fortClock > 0) continue;
      q.fortClock = q.reload * rand(0.9, 1.1);
      // the guns reach only as far as the gunners can see: less in fog
      let best = null, bd = Math.min(q.range, this.sightRange());
      for (const s of this.shipsNear(q.fort.x, q.fort.y, bd)) {
        if (s.gone || s.sinking || !(s.owner || s.faction === 'pirate')) continue;
        if (s.faction === 'crown' && !isOutlaw(s, this.t)) continue;      // a Crown privateer, let alone (src/sim/sides.js)
        if (spared(s)) continue;                                          // a beginner boat that has done no harm
        const d = Math.hypot(s.x - q.fort.x, s.y - q.fort.y);
        if (d < bd) { bd = d; best = s; }
      }
      if (!best) continue;
      // fewer guns answer as the walls come down, two balls to a gun's crew
      const guns = Math.ceil(q.guns * q.hp / q.hpMax);
      for (let i = 0; i < Math.ceil(guns / 2); i++) this.fortFire(q, best, 10 + bd * 0.07);
    }
  }

  // -------------------------------------------------------------------------
  // The step
  // -------------------------------------------------------------------------
  tick() {
    // an NPC far enough off the chart is gone for good, out of every captain's sight (her escort follows her: src/sim/ai.js)
    for (const s of this.ships.values()) if (s.ai && s.ai.role !== 'prize' && this.offChart(s.x, s.y) > OFF_CHART) s.ai.arrived = true;
    for (const p of this.players.values()) if (p.away && !p.voyage?.done) this.steerAway(p);
    super.tick();
    const { w, h } = this.chart.frame;
    for (const s of this.ships.values()) {
      // the chart's edge: only the ways out lead off it, for the captains; the NPCs sail on over the horizon
      if (s.ai && s.ai.role !== 'prize') continue;
      if (s.x < 20 || s.y < 20 || s.x > w - 20 || s.y > h - 20) {
        s.x = Math.min(w - 20, Math.max(20, s.x)); s.y = Math.min(h - 20, Math.max(20, s.y));
        s.speed *= 0.9;
        if (s.owner && !s.edgeWarned) { s.edgeWarned = true; this.emit({ t: 'toast', to: s.owner, text: 'The chart ends here. Make for one of the ways out' }); }
      }
    }
    for (const p of this.players.values()) {
      const v = p.voyage, s = p.ship;
      if (!v || v.done) continue;
      if (s.sinking) { this.endLanding(p, 'driven'); this.endTask(p); v.exit = null; continue; }
      this.updateLanding(p);
      this.updateTask(p);
      this.lonely(p);
      this.sightCamps(p);
      this.updateHunters(p);
      // a captain away: only a count already running goes on (steerAway keeps her in the ring)
      if (!p.away || p.away.counting) this.updateExit(p);
    }
    updateSea(this, DT);
    if (!this.treasure && !this.over && this.t >= this.treasureAt) this.spawnTreasure();
    if (!this.over) this.updateClosings();
    this.updateWeather();
    this.updateTreasure();
    // ships whose captains quit a fight: sunk, they go down; left afloat long enough, they are given up and their cargo floats
    for (const sh of [...this.ships.values()]) {
      if (!sh.adrift) continue;
      if (sh.sinking) { if (this.t - sh.sunkTime > 30) this.ships.delete(sh.id); continue; }
      if (this.t < sh.adrift.until) continue;
      this.spill(sh, sh.adrift.lots, sh.cargo, 'Abandoned ship'); sh.cargo = 0;
      this.news(`${sh.adrift.captain}'s abandoned ship is given up: her cargo floats free`);
      this.ships.delete(sh.id);
    }
    // ships lying where they were bound: let go once nobody can see them, or off again when they have lain long enough
    for (const sh of [...this.ships.values()]) {
      const m = sh.ai?.moored;
      if (!m || sh.sinking || sh.ai.role === 'prize' || sh.ai.struck) continue;
      if (!this.watched(sh)) { this.ships.delete(sh.id); continue; }
      if (this.t < m.until) continue;
      sh.ai.moored = null;
      if (!this.onward(sh)) sh.ai.moored = { until: this.t + MOOR_MIN };
    }
    // the sunk captains' wrecks go down and are gone
    for (const p of this.players.values()) if (p.voyage?.done && p.ship.sinking && this.t - p.ship.sunkTime > 30) this.ships.delete(p.ship.id);
    const left = this.endsAt - this.t;
    for (const wn of WARN) {
      if (left <= wn && !this.warned.has(wn)) {
        this.warned.add(wn);
        this.news(wn >= 120 ? `${wn / 60} minutes left to get out` : 'One minute left to get out!');
      }
    }
    if (left <= 0 && !this.over) {
      this.over = true;
      for (const p of this.players.values()) if (!p.voyage?.done) this.finish(p, 'lost');
    }
  }

  /**
   * A captain who has sailed a minute with nobody in sight: a pirate or a patrol at large close enough to come up with
   * her soon is sent her way; failing that, a coaster comes over the horizon ahead of her, beyond what she can see
   * (VIEW), bound across her path for one of the map's villages or towns, where she is gone. One such passer-by at a
   * time for each captain, and none counted against the map's traffic. Checked once a second.
   */
  lonely(p) {
    const v = p.voyage, s = p.ship;
    if (Math.floor(this.t) === Math.floor(this.t - DT)) return;
    if (p.away || this.over || s.speed < LAND_SPEED) { v.alone = 0; return; }     // lying off a place is no voyage alone
    // the passer-by already on her way keeps coming at her, till she has come within hail or given up
    const pb = v.passer && this.ships.get(v.passer);
    if (pb?.ai && !pb.sinking && !pb.ai.met) {
      const d = Math.hypot(pb.x - s.x, pb.y - s.y);
      // she has come within hail, or left it astern where it cannot come up with her: free to send another
      const astern = (pb.x - s.x) * Math.cos(s.heading) + (pb.y - s.y) * Math.sin(s.heading) < 0 && d > VIEW;
      if (d < 500 || astern || this.t - pb.ai.bornAt > 150 || pb.ai.fled) {
        pb.ai.met = true;
        if (d >= 500) v.alone = Math.max(v.alone || 0, LONELY - 10);
      } else if (!pb.ai.struck) {
        const ahead = Math.min(400, d * 0.3);
        const mx = s.x + Math.cos(s.heading) * ahead, my = s.y + Math.sin(s.heading) * ahead;
        const there = this.nav.route(pb.x, pb.y, mx, my);
        if (there) pb.ai.route = [...there, ...pb.ai.onward];
      }
    }
    let alone = true;
    for (const o of this.ships.values()) if (o !== s && !o.sinking && Math.hypot(o.x - s.x, o.y - s.y) < LONELY_R) { alone = false; break; }
    v.alone = alone ? (v.alone || 0) + 1 : 0;
    if (v.alone < LONELY) return;
    v.alone = 0;
    // a meeting point ahead of her on open water, or where she is if land lies ahead
    let mx = s.x, my = s.y;
    for (const ahead of [Math.min(1000, 400 + s.speed * 12), 450, 200]) {
      const x = s.x + Math.cos(s.heading) * ahead, y = s.y + Math.sin(s.heading) * ahead;
      if (this.chart.dist(x, y) > 220 && !this.offChart(x, y)) { mx = x; my = y; break; }
    }
    let best = null, bd = LONELY_SEND;     // near enough to come up with her
    for (const o of this.ships.values()) {
      const ai = o.ai;
      if (!ai || o.sinking || (ai.role !== 'raider' && ai.role !== 'navy') || ai.hunting || ai.target || ai.struck || ai.broke || ai.search) continue;
      if (ai.role === 'navy' && spared(s)) continue;        // a warship has no business with a beginner boat that has done no harm
      if (ai.sentAt && this.t - ai.sentAt < 120) continue;
      const d = Math.hypot(o.x - s.x, o.y - s.y);
      if (d < bd) { bd = d; best = o; }
    }
    if (best) { best.ai.route = this.nav.route(best.x, best.y, mx, my) || [[mx, my]]; best.ai.sentAt = this.t; }
    if (pb?.ai && !pb.sinking && !pb.ai.met) return;
    const passer = this.passerBy(s, mx, my);
    if (passer) v.passer = passer.id;
  }

  /** A tribe's camp ashore within sight of her (once a second): she has found it, and it goes on her chart. */
  sightCamps(p) {
    if (Math.floor(this.t) === Math.floor(this.t - DT)) return;
    const v = p.voyage, s = p.ship, r = Math.min(CAMP_SIGHT, this.sightRange());
    for (const q of this.places) {
      if (q.kind !== 'tribe' || v.found?.has(q.id) || Math.hypot(q.fort.x - s.x, q.fort.y - s.y) > r) continue;
      (v.found ||= new Set()).add(q.id);
      this.emit({ t: 'toast', to: p.id, text: `A camp ashore: ${q.noun === 'Tribe' ? 'the ' : ''}${q.name}. It is on your chart now. Lie off it to send a party` });
    }
  }

  /** A coaster over the horizon from a ship, routed by a point (mx, my) near her and on to a village or town. */
  passerBy(s, mx, my) {
    const ports = this.places.filter((q) => SITE_KINDS[q.kind].settled && !q.sacked);
    if (!ports.length) return null;
    let from = null, there = null;
    for (let k = 0; k < 24 && !there; k++) {
      // ahead of her, where she sails into it, but out of her sight; wider off her bow when that is land, anywhere at
      // last, and nearer in, just over the horizon, among the islands; on water the sea joins to hers
      const a = s.heading + (Math.random() < 0.5 ? 1 : -1) * rand(0, k < 12 ? 0.4 + k * 0.08 : Math.PI);
      const r = k < 16 ? LONELY_FAR + rand(0, 400) : VIEW + rand(150, 500);
      const x = s.x + Math.cos(a) * r, y = s.y + Math.sin(a) * r;
      if (x < 300 || y < 300 || x > this.chart.frame.w - 300 || y > this.chart.frame.h - 300 || this.chart.dist(x, y) < 200) continue;
      there = this.nav.route(x, y, mx, my);
      if (there) from = [x, y];
    }
    if (!there) return null;
    // on for the farthest of them the sea joins to the meeting point, or else back the way she came, over the horizon
    ports.sort((a, b) => Math.hypot(b.x - mx, b.y - my) - Math.hypot(a.x - mx, a.y - my));
    let to = null, on = null;
    for (const q of ports) if ((on = this.nav.route(mx, my, q.x, q.y))) { to = q; break; }
    if (!on) on = [...there.slice(0, -1).reverse(), from];
    const ship = new Ship(fleetLoadout(this.map, 'coaster'));
    ship.ai = { role: 'trader', coaster: true, extra: true, dest: to?.id, route: [...there, ...on], onward: on, bornAt: this.t };
    ship.faction = 'trade';
    ship.name = pick(NAMES.trader);
    ship.cargo = Math.round(rand(100, 260));
    ship.maxSpeed *= MERCHANT_SPEED;
    ship.refit(from[0], from[1], Math.atan2(there[0][1] - from[1], there[0][0] - from[0]));
    ship.sail = 2; ship.set = [1, 1]; ship.speed = 16;
    this.ships.set(ship.id, ship);
    return ship;
  }

  updateLanding(p) {
    const v = p.voyage, s = p.ship, L = v.landing;
    if (!L) return;
    const q = this.points.get(L.site);
    if (Math.hypot(q.x - s.x, q.y - s.y) > BREAK_RANGE || s.speed > LAND_SPEED + 6) {
      this.endLanding(p, 'driven');
      this.emit({ t: 'toast', to: p.id, text: 'She drifted off: your party scrambles back aboard empty-handed' });
      return;
    }
    L.t += DT;
    // the garrison's survivors, or the villagers, fight back
    if ((L.clock -= DT) <= 0) {
      L.clock = 4;
      const n = loseCrew(s, poisson(q.kind === 'village' ? 0.5 : q.kind === 'town' ? 0.9 : q.kind === 'castle' ? 1.3 : 0.8));
      if (n) {
        this.emit({ t: 'skirmish', all: true, site: q.id, lost: n });   // that many of the party fall, for everyone watching
        this.feed(s, null, SITE_KINDS[q.kind].settled ? 'Musket fire from the houses' : 'The garrison fights back');
        this.feed(s, null, 'crew down', false, n);
      }
      if (s.crew < s.crewMax * 0.2) {
        this.endLanding(p, 'driven');
        this.emit({ t: 'toast', to: p.id, text: `Your party is driven off from ${q.name}` });
        return;
      }
    }
    if (L.t < q.storm) return;
    // carried: what the hold will take, and the people
    this.endLanding(p, 'carried', false);
    // the place's goods come off first, each paid for out of its plunder, then the rest in piles of coin, as far as
    // the hold has room for them
    const inv = p.profile.inventory, carried = [];
    syncLayout(inv, s);
    const sg = SITE_GOODS[q.kind];
    for (let i = 0; sg && i < sg.n; i++) {
      const id = pick(sg.goods), price = ITEMS[id].price;
      if (q.loot < price || !putLot(inv, 'cargo', id, s.holdMax - s.cargo, s)) break;
      q.loot -= price; carried.push(ITEMS[id].name.toLowerCase());
    }
    // and now and then a curiosity of the place's own (src/sim/rares.js), on top of its plunder
    const rare = rareFind(q.kind === 'outpost' ? 'fort' : q.kind);
    if (rare && putLot(inv, 'cargo', rare, s.holdMax - s.cargo, s)) carried.push(ITEMS[rare].name.toLowerCase());
    const take = stowGold(inv, q.loot, s.holdMax - s.cargo, s);
    q.loot -= take;
    const join = Math.max(0, Math.min(q.people, s.crewMax - s.crew));
    s.crew += join; q.people -= join;
    v.taken.push(q.id);
    deed(p, q.kind === 'castle' ? 'raid_castle' : q.kind === 'town' ? 'raid_town' : q.kind === 'village' ? 'raid_village' : 'raid_fort');
    sideDeed(p, SITE_KINDS[q.kind].settled ? 'raid_town' : 'raid_fort', `raided ${q.name}`);
    deed(p, 'recruit', join);
    if (SITE_KINDS[q.kind].settled) q.sacked = true;
    const who = SITE_KINDS[q.kind].settled ? `${join} ${join === 1 ? 'man signs' : 'men sign'} on` : `${join} freed ${join === 1 ? 'prisoner joins' : 'prisoners join'} the crew`;
    const left = q.loot >= 10 ? ` Your hold is full: ${Math.round(q.loot)} is left ashore.` : '';
    const goods = carried.length ? `${carried.join(', ')} and ` : '';
    this.emit({ t: 'toast', to: p.id, text: `Your people carry off ${goods}${Math.round(take)} gold${join ? `, and ${who}` : ''}.${left}` });
    this.news(`${p.profile.name} raided ${q.name}`);
    this.siteChanged(q);
  }

  /**
   * The landing party is done: 'carried' the place, 'driven' off (or the ship
   * left them), or called 'back'. The site tells everyone, so the fight ashore
   * ends the right way (send false when the caller sends the site itself).
   */
  endLanding(p, how, send = true) {
    const L = p.voyage.landing;
    if (!L) return;
    p.voyage.landing = null;
    const q = this.points.get(L.site);
    if (q && q.raider === p.ship.id) { q.raider = 0; q.raidEnd = how; if (send) this.siteChanged(q); }
  }

  /** Debug: home to the cove at once, as if she had got out by a way off the chart, with her hold and her prizes. */
  debugHome(p, say) {
    if (!this.debug) return say('Debug orders are switched off on this server');
    if (p.ship.sinking) return say('She is going down');
    this.finish(p, 'escaped');
  }

  updateExit(p) {
    const v = p.voyage, s = p.ship;
    let edge = null, shut = null;
    for (const e of this.edges) if (Math.hypot(e.x - s.x, e.y - s.y) < EXIT_RADIUS) { if (e.closed) shut = e; else edge = e; }
    // she comes in on a way out, so the ways out only open once she has stood clear of them
    if (!v.clear) { if (!edge && !shut) v.clear = true; return; }
    // a closed way out is no way out: she is told so once as she comes into it
    if (shut && !edge && v.shutSeen !== shut.id) {
      v.shutSeen = shut.id;
      this.emit({ t: 'toast', to: p.id, text: `${shut.name} is closed: make for ${this.edges.filter((o) => !o.closed).map((o) => o.name).join(' or ')}` });
    }
    if (!shut) v.shutSeen = null;
    if (!edge) { if (v.exit) this.emit({ t: 'toast', to: p.id, text: 'Back from the way out: she must stay in it to get clear' }); v.exit = null; return; }
    if (!v.exit || v.exit.id !== edge.id) v.exit = { id: edge.id, t: 0 };
    // in a fight with another captain she can't slip away: the count waits, and starts again, till the fight is off her
    if (this.engaged(s)) {
      if (!v.exit.blocked) this.emit({ t: 'toast', to: p.id, text: 'Under fire: no getting off the chart till the fight is broken off' });
      v.exit.blocked = true; v.exit.t = 0;
      return;
    }
    v.exit.blocked = false;
    v.exit.t += DT;
    if (v.exit.t >= EXIT_TIME) this.finish(p, 'escaped');
  }

  /**
   * What a sinking does to her sides (src/sim/sides.js): her standing, the crime of it, the Crown's prize money for a raider
   * sunk by a privateer, and the bounty on a captain's head. A ship she already took by boarding counted then.
   */
  sinkSides(kp, ship, kind) {
    if (ship.sidesDone) return;
    ship.sidesDone = true;
    if (kind) sideDeed(kp, kind === 'treasure' ? 'treasure' : 'sink_' + kind, `sank the ${ship.name}`);
    if (kind === 'pirate' && kp.profile.faction === 'crown' && kp.ship.faction === 'crown' && !isOutlaw(kp.ship, this.t)) this.payBounty(kp, RAIDER_BOUNTY, `The Crown’s prize money for the ${ship.name}`);
    const vp = ship.owner && this.players.get(ship.owner);
    if (vp && vp !== kp) {
      const was = bountyOf(vp.profile);
      const c = claimBounty(kp, vp);
      if (was) {
        sideDeed(kp, 'sink_wanted', `sank ${vp.profile.name}, wanted by the Crown`);
        if (c.gold) this.payBounty(kp, c.gold, `The bounty on ${vp.profile.name}`);
        else if (c.why) this.emit({ t: 'toast', to: kp.id, text: c.why });
        this.news(`${kp.profile.name} sank ${vp.profile.name}, wanted by the Crown${c.gold ? `, and claims ${c.gold} gold` : ''}`);
      }
    }
  }

  /**
   * The Crown's hunters after a notorious captain (src/sim/sides.js TIERS): she is warned HUNT_WARN seconds before they
   * come in over the horizon by the way out nearest her, then they hunt her alone (src/sim/ai.js), knowing where she is
   * only from the reports that reach them every HUNT_REPORT seconds. No more than HUNT_CAP of them on one chart.
   */
  updateHunters(p) {
    const H = p.voyage.hunt, s = p.ship;
    if (!H || s.sinking) return;
    if (!H.sent) {
      const edge = this.edges.reduce((a, e) => (Math.hypot(e.x - s.x, e.y - s.y) < Math.hypot(a.x - s.x, a.y - s.y) ? e : a), this.edges[0]);
      if (!H.warned && this.t >= H.at - HUNT_WARN) {
        H.warned = true; H.edge = edge.id;
        this.emit({ t: 'toast', to: p.id, text: `${H.tier}: the Crown has sent ${H.n === 1 ? 'a warship' : `a squadron of ${H.n}`} after you. ${H.n === 1 ? 'She comes' : 'They come'} in from the ${compass(edge.inward + Math.PI)} soon` });
      }
      if (this.t < H.at) return;
      H.sent = true;
      const hunting = [...this.ships.values()].filter((o) => o.ai?.hunter && !o.sinking).length;
      const n = Math.min(H.n, Math.max(0, HUNT_CAP - hunting));
      if (!n) return;
      const at = this.edgeById(H.edge) || edge;
      H.ids = this.hunterLoadouts(n).map((loadout, i) => {
        const e = new Ship(loadout);
        e.ai = { role: 'navy', hunter: true, extra: true, quarry: s.id, patrol: { x: s.x, y: s.y }, report: { x: s.x, y: s.y, t: this.t } };
        e.faction = 'garrison';
        e.name = pick(NAMES.navy);
        e.cargo = Math.round(rand(60, 160));
        const [bx, by] = this.beyond(at, OFF_CHART - 250 - i * 160);
        e.refit(bx + Math.cos(at.inward + Math.PI / 2) * (i - (n - 1) / 2) * 140, by + Math.sin(at.inward + Math.PI / 2) * (i - (n - 1) / 2) * 140, at.inward);
        e.sail = 2; e.set = [1, 1]; e.speed = 20;
        this.ships.set(e.id, e);
        return e.id;
      });
      H.report = this.t;
      this.news(`A Crown squadron comes in from the ${compass(at.inward + Math.PI)}, hunting ${p.profile.name}`);
      return;
    }
    if (this.t - (H.report || 0) < HUNT_REPORT) return;
    H.report = this.t;
    // a report of where she was: near enough to find her by, if she does not move off
    const off = rand(0, HUNT_SLOP), a = rand(0, TAU);
    for (const id of H.ids || []) {
      const e = this.ships.get(id);
      if (e?.ai?.quarry === s.id) e.ai.report = { x: s.x + Math.cos(a) * off, y: s.y + Math.sin(a) * off, t: this.t };
    }
  }

  /** The warships the Crown sends, from the navy's classes in these waters: heavier the more notorious she is. */
  hunterLoadouts(n) {
    const here = [...new Set(this.map.waters.flatMap((w) => classesIn(w, true)))].filter((c) => ['frigate', 'galleon', 'brig', 'xebec', 'junk'].includes(c));
    const list = (here.length ? here : ['frigate', 'brig']).sort((a, b) => (CLASSES[b].value || 0) - (CLASSES[a].value || 0));
    // Noticed: the lightest; Wanted: the next heaviest and the lightest; Most Wanted: the heaviest, the next and the lightest
    const last = list[list.length - 1], second = list[Math.min(1, list.length - 1)];
    const pickCls = n === 1 ? [last] : n === 2 ? [second, last] : [list[0], second, last];
    return pickCls.map((cls) => ({ cls, battery: CLASSES[cls].battery, upgrades: navyFit(cls) }));
  }

  /** Prize money in coin, stowed in her hold: hers when she gets home with it, like any plunder. What will not fit floats. */
  payBounty(kp, gold, what) {
    const s = kp.ship, inv = kp.profile.inventory;
    syncLayout(inv, s);
    const took = stowGold(inv, gold, s.holdMax - s.cargo, s);
    if (took < gold) this.wreckAt(s.x, s.y, {}, gold - took, 'Prize money');
    this.emit({ t: 'toast', to: kp.id, text: `${what}: ${gold} gold${took < gold ? `, ${took} of it in your hold and the rest in a crate alongside (your hold is full)` : ' in your hold'}. Get it home to keep it.` });
  }

  /** Sinking someone on a voyage counts on her record, then World's usual reckoning. */
  onSinking(ship) {
    // a ship her captain quit: World leaves what was in her hold (ship.adrift.lots) in her crates
    const killer = ship.lastHit && this.t - ship.lastHit.t < 60 ? this.ships.get(ship.lastHit.by) : null;
    const kp = killer?.owner && this.players.get(killer.owner);
    if (kp?.voyage && kp.ship !== ship) {
      kp.voyage.sunk++;
      const kind = shipKind(ship);
      if (kind === 'treasure') { if (!ship.treasureTaken) { ship.treasureTaken = true; deed(kp, 'treasure'); } }
      else if (kind) deed(kp, 'sink_' + kind);
      this.sinkSides(kp, ship, kind);
    }
    super.onSinking(ship);
    if (ship.adrift) ship.adrift.lots = [];
    const T = this.treasure;
    if (T && ship.id === T.id) {
      // her treasure floats up in her crates (World.onSinking), for whoever gets to them first
      const crates = [...this.crates.values()].filter((c) => c.t0 === this.t && c.source === sourceOf(ship) && Math.hypot(c.x - ship.x, c.y - ship.y) < 60);
      T.state = 'sunk'; T.wrecks = crates.map((c) => c.id); T.wreck = T.wrecks[0] ?? null; T.x = ship.x; T.y = ship.y;
      const by = killer?.owner ? this.players.get(killer.owner)?.profile.name : null;
      T.by = by || null;
      this.news(`The treasure galleon ${T.name} is going down${by ? `, sunk by ${by}` : ''}: her treasure floats in crates where she sank`);
      this.sendTreasure();
    }
    survivors(this, ship);
  }

  // -------------------------------------------------------------------------
  // What the captains are told
  // -------------------------------------------------------------------------
  siteChanged(q) { this.emit({ t: 'site', all: true, site: this.siteState(q) }); }

  siteState(q) {
    return { id: q.id, hp: Math.round(q.hp), loot: Math.round(q.loot), people: q.people, raider: q.raider || 0, raidEnd: q.raidEnd || null, storm: q.storm,
      sacked: !!q.sacked, visitor: q.visitor || 0, visitEnd: q.visitEnd || null,
      ...(q.wants ? { wants: q.wants, stock: q.stock, sold: q.sold } : {}) };
  }

  /** The voyage as a captain first needs it: the map, its sites and ways out. */
  voyageInfo() {
    return {
      map: this.map.id, ends: this.endsAt,
      sites: this.places.map((q) => ({
        id: q.id, kind: q.kind, name: q.name, x: r1(q.x), y: r1(q.y), fx: r1(q.fort.x), fy: r1(q.fort.y), heading: Math.round(q.heading * 1000) / 1000,
        walls: q.walls, houses: q.houses, hpMax: q.hpMax, range: q.range, radius: q.radius, seed: q.seed, ...(q.noun ? { noun: q.noun } : {}), ...this.siteState(q),
      })),
      edges: this.edges.map((e) => ({ name: e.name, x: r1(e.x), y: r1(e.y), r: EXIT_RADIUS, ...this.edgeState(e) })),
      sea: seaState(this),
      treasure: this.treasureState(),
      weather: this.weatherInfo(),
    };
  }

  // Finished voyages must never checkpoint the lost ship over the recovery vessel.
  checkpoint(p) {
    if (p.voyage?.done) return;
    super.checkpoint(p);
    p.profile.inventory.raid.map = this.map.id;
  }

  me(p) {
    const out = super.me(p);
    const v = p.voyage;
    if (!v) return out;
    const site = v.landing && this.points.get(v.landing.site);
    out.voyage = {
      left: Math.max(0, Math.ceil(this.endsAt - this.t)),
      landing: site ? { name: site.name, left: Math.ceil(site.storm - v.landing.t), total: site.storm } : null,
      exit: v.exit ? { name: this.points.get(v.exit.id).name, left: Math.ceil(EXIT_TIME - v.exit.t), blocked: !!v.exit.blocked } : null,
      // seconds till a fight with another captain is off her (no way out till then)
      engaged: Math.max(0, Math.ceil((p.ship.engagedUntil || 0) - this.t)),
      task: v.task ? { kind: v.task.kind, id: v.task.id, left: Math.ceil(v.task.need - v.task.t), total: v.task.need } : null,
      // the places that won't deal with her, and those her people have explored
      unwelcome: this.places.filter((q) => q.foes?.has(p.profile.uid)).map((q) => q.id),
      raided: this.raided.get(p.profile.uid) || null,       // the place she raided: word of it shuts every settlement to her
      explored: this.places.filter((q) => q.explored?.has(p.profile.uid)).map((q) => q.id),
      found: [...(v.found || [])],     // the tribes' camps she has sighted
      party: this.partyOf(p),
      done: v.done,
    };
    return out;
  }

  /** The ports a player first needs: none, on a voyage. */
  portList() { return []; }
  baseList() { return []; }
  save() { return null; }

  /** For the matchmaker: can another captain still join this one? */
  joinable(extra = 0) {
    const live = [...this.players.values()].filter((p) => !p.voyage?.done).length;
    return !this.over && live < this.size.captains + extra && this.t < this.length * 0.4;
  }

  /** The others of her party still out on this voyage, wherever they are on the chart: for her chart, and their names. */
  partyOf(p) {
    if (p.party == null) return [];
    return [...this.players.values()].filter((q) => q !== p && q.party === p.party && !q.voyage?.done && q.ship && !q.ship.gone)
      .map((q) => ({ ship: q.ship.id, name: q.profile.name || 'Captain', cls: q.ship.cls, x: Math.round(q.ship.x), y: Math.round(q.ship.y),
        heading: Math.round(q.ship.heading * 100) / 100, sinking: !!q.ship.sinking, away: !!q.away }));
  }

  /** Over, and nobody left aboard: the server can let it go. */
  finished() { return this.over && ![...this.players.values()].some((p) => !p.voyage?.done); }
}

export { EXIT_RADIUS, EXIT_TIME, ADRIFT_TIME, LAND_RANGE, LAND_SPEED, CELL, WRECK_REACH, WRECK_SPEED };
