import { initTraders, contractById } from './traders.js';
/**
 * The shared world: every ship, cannonball, port and floating cargo in the
 * Caribbean, advanced one fixed step at a time.
 *
 * It knows nothing about networks or screens. The Node server runs one World
 * for everyone (server/server.js); with no server to reach, the browser runs
 * its own (src/client/net.js). Either way players talk to it through join,
 * input, command and leave, and hear back through the events it collects.
 */
import { deed } from './deeds.js';
import { initInventory, inventoryCommand, fittedLots, cargoWeight, weight, add, exchange, syncLayout, raidLoot, cargoLoot, canPack, cleanBag, LOOT_REACH, LOOT_SPEED, SEARCH_TIME, lootBlocked, searchedBy, lootBox, spendAmmo, ammoLeft, putLot, debugItem, ITEMS, gradeName, goldEntries, bagOf, boxOf, footprint, entryId, turnEntry } from './inventory.js';
import { holdOf, holdValue, holdEmpty, lootValue, lotsIn, entriesOf, dropCrates, crateCount, loseCoin, sourceOf, holdBlocked, openHolds, takeOneLot, SUNK_LOSS } from './plunder.js';
import { initFleet, vessel, bindVessel, snapshotVessel, buyVessel, beginLoss, fleetSummary, servicePrice, repairPrice, saleBlocked, resaleValue } from './fleet.js';
import { putLot as stowLot, isGold as goldLot, entryLeft as lotLeft, stowGold, debugItem as debugPiece } from './inventory.js';
import polys from '../../assets/chart.js';
import manifest from '../../assets/manifest.js';
import { Chart, project, unproject } from './chart.js';
import LEGACY_COVES from './legacy-coves.js';
import { AMMO, MASTS, resolveHull, resolveRig, fell, poisson, energy, loseCrew, crowd, wetDeck } from '../damage.js';
import { CLASSES as SHIP_CLASSES, allowedAmmo, computeStats, defaultLoadout, validLoadout, baseOf, BATTERY as SHIP_BATTERY, UPGRADES as SHIP_UPGRADES } from '../ships.js';
import { Ship, ground, DT, GRAVITY, windAt, clamp, wrap, smoothstep, TAU, CARGO_PER_HOLD, JETTISON_TIME, STORE_USE } from './ship.js';
import { placePorts, placeCays, placeSites, REGIONS, PORT_RADIUS, FORT_RANGE, BASE_RADIUS, TRADE_ROUTES } from './places.js';
import { placeRoute, sailRoute, rejoin, routeList } from './lanes.js';
import { BUILDING, cleanLevels, coveStats, nextLevel, packLevels, plotAt } from './bases.js';
import { FOOT, coveFor, markOf, markToWorld } from './hideout.js';
import { Nav } from './nav.js';
import { launch, cleanAim, chaseLaunch, chaseAlong, chaseArc, CHASER, CHASE_RELOAD, SWIVEL_RANGE, mortarAim, mortarLaunch, cleanMortar, MORTAR_RELOAD, MORTAR_SCATTER, BOMB_SLOP, BOMB_R } from './guns.js';
import { think } from './ai.js';
import { SLACK as SIGHT_SLACK } from './weather.js';
import { VIEW } from './protocol.js';
import { collide, blowHarm } from './collide.js';
import { startBoarding, updateBoarding, updateFleet, boardInfo, dismissFleet, prizesOf, prizeValue, prizeOrder, CLAIM_TIME } from './boarding.js';
import { origin as originOf, voiceOf } from './origins.js';
import { FACTIONS, portOwner, fortHostile, welcome, isOutlaw, hostile, spared } from './factions.js';
import { initSides, sideCommand, sidesSummary, tallyFor, markDebug } from './sides.js';
/** A debug order (the debug panel's): a captain who gives one is never ranked on the Tally. */
export const isDebugOrder = (c) => typeof c === 'string' && (c.startsWith('debug') || c === 'spawnEnemy');

const rand = (a, b) => a + Math.random() * (b - a);
const BASE_ORDERS = new Set(['stow', 'load', 'lock', 'unlock', 'patch', 'raid', 'build', 'enter', 'exit', 'move']);
const ENTER_CLEAR = 450;          // no enemy within this many px when a captain takes her ship in
const pick = (list) => list[Math.floor(Math.random() * list.length)];

const GRID = 512;                        // art px per cell of the ship index
const CRATE_LIFE = 600;                  // seconds floating cargo lasts before it sinks
const DEBUG_SHOT = { round_shot_1: 3, chain_shot_1: 1, grapeshot_1: 1, swivel_shot_1: 2, mortar_shell_1: 1 };   // the debug panel's stock of shot: a new captain's, and chain
const WRECK_LIFE = 1200;                 // and what is left of a sunk ship on the open sea, to be searched: it lies where she went down
const FORT_POWER = 1.8;                  // a fort's heavy guns: fewer of their balls hit than a ship's, but they hit harder
const HEAT_FIRE = 5;                     // red-hot shot (a shot furnace) starts fires this many times as often
// what a mortar's bomb does bursting on a deck, and near one: hull points (through any armor), mean hands lost (on a
// full deck), the chance of a fire
export const BOMB = { direct: 6, near: 1.5, crew: 1, nearCrew: 0.3, fire: 0.25, nearFire: 0.05,
  // and on a fort's walls, as so many round shot would: bursting on them, and bursting within BOMB_R outside them
  walls: 10, nearWalls: 5 };
// and a powder keg's (STORE_USE.keg in src/sim/ship.js), in the same terms: it goes off against her side at the waterline
const KEG_BLOW = (() => { const k = STORE_USE.keg; return { direct: k.hull, near: k.near, crew: k.crew, nearCrew: k.nearCrew, fire: k.fire, nearFire: k.nearFire, text: 'A powder keg goes off against her side!' }; })();
const WARNING_SHOT = 60;                 // art px: a ball landing this close to a merchantman is a shot across her bows
export const MERCHANT_SPEED = 0.85;      // merchantmen sail shorthanded and deep, slower than the same class in a captain's hands
const PRIZE_RANGE = 60;                  // art px: alongside a struck merchantman, close enough to plunder her
const PRIZE_RATE = 70;                   // gold's worth a second her people carry across
/** Seconds a captain stays engaged after firing on, or being hit by, another captain: no slipping off the chart till it runs out. */
export const ENGAGE_TIME = 30;
const LASHED_RELOAD = 2;                 // a ship lashed in a boarding reloads her far side's guns this much slower
const OUTLAW_TIME = 300;                 // seconds a Crown captain caught at piracy is outlawed
const OUTLAW_VOYAGE = 1e9;               // ...on a voyage: till it ends
const START_GOLD = 200;
const VAULT_MAX = 400;                   // a captain's vault without a cove (the strongroom sets it; see bases.js)
const RAID_COOLDOWN = 30 * 60 * 1000;    // ms a raided warehouse is left alone after
const BASE_ACTIVE = 7 * 24 * 3600 * 1000;      // a base whose captain came by this recently counts as lived in
const BASE_ABANDONED = 14 * 24 * 3600 * 1000;  // after this long without its captain, a base is given up
const NEIGHBOUR = 1200;                  // art px a new base likes to be from the nearest lived-in one
const BG = 1024;                         // art px per cell of the base index
export const NPC_COUNTS = { trader: 90, navy: 26, raider: 36 };

const NAMES = {
  trader: ['Good Hope', 'Mary Ann', 'Prosperous', 'Endeavour', 'Swift', 'Dolphin', 'Providence', 'Charming Sally', 'Expedition',
    'Fortune', 'Industry', 'Speedwell', 'Bonetta', 'Sea Flower', 'Two Brothers', 'Diligence', 'Hopewell', 'Concord'],
  navy: ['Swallow', 'Greyhound', 'Pearl', 'Lyme', 'Scarborough', 'Winchelsea', 'Diamond', 'Adventure', 'Seahorse', 'Rose', 'Phoenix', 'Shoreham'],
  raider: ['Revenge', 'Ranger', 'Fancy', 'Night Rambler', 'Black Joke', 'Happy Delivery', 'Royal Fortune', 'Flying Dragon',
    'Delight', 'Good Fortune', 'Defiance', 'Bachelor’s Delight', 'Scowrer', 'Kingston'],
};
// what each kind of NPC sails: merchantmen, navy frigates, and pirate brigs,
// schooners and brigantines with swivels for boarding range (one of the list, at random)
const LOADOUT_OF = {
  trader: [{ cls: 'trader', battery: 'light', upgrades: [] }],
  navy: [{ cls: 'frigate', battery: 'medium', upgrades: ['locks'] }],
  raider: [{ cls: 'brig', battery: 'medium', upgrades: ['swivels'] },
    { cls: 'schooner', battery: 'light', upgrades: ['swivels'] },
    { cls: 'brigantine', battery: 'light', upgrades: ['swivels'] }],
};
const npcLoadout = (role) => pick(LOADOUT_OF[role]);
const MUSKET_RANGE = 75;
const DEBUG_MAX = 6;                     // spawned enemies a captain may have afloat at once
const BUMP_LIGHT = 5;                    // hull points: a blow up to this (a hard knock, not planking stove in) can be a mishap
const BUMP_MEETING = 3;                  // s: blows this soon after the first are the same collision
const BUMP_MEMORY = 120;                 // s: a second collision with the same ship within this is no mishap
const FIGHT_MEMORY = 60;                 // seconds a ship counts as in a fight after shots were exchanged

/** The loadout a captain sails, or the standard frigate if she has none (or one no longer allowed). */
export function loadoutOf(profile) {
  const l = profile.loadout;
  if (validLoadout(l) && computeStats(l, guns(l.cls)).ok) return l;
  return defaultLoadout('frigate');
}
const guns = (cls) => manifest[SHIP_CLASSES[cls].art].hull.guns.length;
const FACTION_OF = { trader: 'trade', navy: 'crown', raider: 'pirate' };

export class World {
  /**
   * opts.chart: a Chart, if one is already built (the browser shares its own)
   * opts.npcs: how many of each kind of NPC ship to keep at sea
   * opts.saved: { ports: { id: control } } from an earlier run
   * opts.startPort: where every new captain first puts to sea, for testing (otherwise at their base)
   * opts.saved.bases: captains' bases from an earlier run
   * opts.debug: false to refuse debug orders such as spawning an enemy (they are allowed by default)
   */
  constructor(opts = {}) {
    this.chart = opts.chart || new Chart(polys);
    this.bases = new Map();
    this.baseGrid = new Map();
    // The Caribbean is only home now: captains put to sea on the voyage maps (src/sim/voyage.js),
    // picked from their cove. freeRoam: true lets them out of the cove onto this sea again, as
    // the tests do to try ships at sea; without it nobody sails here, so no NPCs either.
    this.freeRoam = opts.freeRoam === true;
    this.npcCounts = { ...NPC_COUNTS, ...(this.freeRoam ? {} : { trader: 0, navy: 0, raider: 0 }), ...(opts.npcs || {}) };
    this.place(opts);
    this.startPort = this.portById.has(opts.startPort) ? opts.startPort : null;
    this.debug = opts.debug !== false;
    this.buildScale = opts.buildScale > 0 ? opts.buildScale : 1;   // < 1 builds faster, for testing
    this.buildClock = 0;
    this.t = 0;
    this.windShift = 0;        // the debug order turns the wind round by this much (see debugWind)
    this.wind = windAt(0);
    this.ships = new Map();
    this.balls = [];
    this.pending = [];
    this.crates = new Map();
    this.kegs = new Map();             // powder kegs dropped astern, afloat with their fuses lit (dropKeg)
    this.nextKeg = 1;
    this.boardings = new Map();        // attacker's ship id -> a boarding fight (src/sim/boarding.js)
    this.players = new Map();
    this.events = [];
    this.grid = new Map();
    this.contacts = new Map();        // ships touching, for one blow per meeting (collide.js)
    this.nextBall = 1;
    this.nextCrate = 1;
    this.wreckLife = WRECK_LIFE;    // how long a wreck lies to be searched (a voyage keeps them all while it lasts)
    this.nextPlayer = 1;
    this.spawnClock = 0;
    for (const p of this.ports) p.fortClock = Math.random() * 3;

    const world = this;
    this.env = {
      wind: this.wind, chart: this.chart, cays: this.cays,
      emit: (ev) => world.emit(ev),
      tell: (ship, kind, text) => { if (ship.owner) world.emit({ t: kind, to: ship.owner, text }); },
      feed: (target, from, text, big = false, n = 0) => world.feed(target, from, text, big, n),
      explode: (ship) => world.explode(ship),
      onSinking: (ship) => world.onSinking(ship),
      near: (x, y, r) => world.shipsNear(x, y, r),   // ships about a point, for the NPCs to keep clear of
      kegs: (x, y, r) => world.kegsNear(x, y, r),    // and powder kegs afloat (dropKeg)
    };
    this.populate();
    this.index();
  }

  /**
   * Put everything on the chart: the ports, the cays, the base sites, and the
   * captains' coves saved from an earlier run. (A voyage, src/sim/voyage.js, places its own.)
   */
  place(opts) {
    this.ports = placePorts(this.chart);
    this.portById = new Map(this.ports.map((p) => [p.id, p]));
    for (const [id, c] of Object.entries(opts.saved?.ports || {})) if (this.portById.has(id)) this.portById.get(id).control = c;
    this.cays = placeCays(this.chart, this.ports);
    this.nav = new Nav(this.chart);
    this.lanes = TRADE_ROUTES.map((r) => placeRoute(r, this.chart, this.nav, (id) => this.portById.get(id), project));
    this.sites = placeSites(this.chart, this.ports, this.cays);
    // a saved cove goes back to the free berth nearest where it stood, so coves
    // survive the chart being redrawn (the most recently seen captains first)
    const saved = [...(opts.saved?.bases || [])].sort((a, b) => (b.lastSeen || 0) - (a.lastSeen || 0));
    const taken = new Set();
    for (const b of saved) {
      const ll = b.lon != null ? [b.lon, b.lat] : LEGACY_COVES[b.site]?.[b.slot];
      if (!ll) continue;
      const [tx, ty] = project(ll[0], ll[1]);
      let best = null, bd = Infinity;
      for (const site of this.sites) {
        if (Math.abs(site.x - tx) > bd + 300 || Math.abs(site.y - ty) > bd + 300) continue;
        site.slots.forEach((slot, i) => {
          const d = Math.hypot(slot.x - tx, slot.y - ty);
          if (d < bd && !taken.has(site.id + '.' + i)) { bd = d; best = { site, i, slot }; }
        });
      }
      if (!best) continue;
      taken.add(best.site.id + '.' + best.i);
      this.addBase({ ...b, id: best.site.id + '.' + best.i, site: best.site.id, slot: best.i, region: best.site.region, ...best.slot, battery: 0 });
    }
  }

  /** The seas start out busy. */
  populate() {
    for (const [role, n] of Object.entries(this.npcCounts)) for (let i = 0; i < n; i++) this.spawnNpc(role, true);
  }

  // -------------------------------------------------------------------------
  // Events: what the players need to hear about, each tagged with where it
  // happened (for those near enough to see it) or whom it is for.
  // -------------------------------------------------------------------------
  emit(ev) { ev.time = this.t; this.events.push(ev); }
  /** Hand over the events since the last call. */
  drain() { const e = this.events; this.events = []; return e; }

  /** Put what a hit did in the feed of the captains involved. */
  feed(target, from, text, big = false, n = 0) {
    if (target.owner) this.emit({ t: 'feed', to: target.owner, us: true, text, big, n });
    if (from && from !== target && from.owner) this.emit({ t: 'feed', to: from.owner, us: false, text, big, n });
  }
  report(target, from, r) {
    for (const e of r.events) this.feed(target, from, e.text, e.big);
    if (r.killed) this.feed(target, from, 'crew down', false, r.killed);
  }
  news(text) { this.emit({ t: 'news', all: true, text }); }

  /** How far anyone sees now, captains and lookouts alike, in art px (less in fog on a voyage: Voyage.sightRange). */
  sightRange() { return VIEW; }

  /**
   * Whether a lookout at a can make out b (a ship, or anything with x and y) in this weather: within the sight range,
   * a little past it if she is already following her (held), so she doesn't lose her and find her again at the edge.
   */
  inSight(a, b, held = false) { return Math.hypot(b.x - a.x, b.y - a.y) <= this.sightRange() + (held ? SIGHT_SLACK : 0); }

  // -------------------------------------------------------------------------
  // Finding things
  // -------------------------------------------------------------------------
  /** Rebuild the grid index of ships. */
  index() {
    this.grid.clear();
    for (const s of this.ships.values()) {
      const k = Math.floor(s.x / GRID) * 100000 + Math.floor(s.y / GRID);
      let c = this.grid.get(k);
      if (!c) this.grid.set(k, c = []);
      c.push(s);
    }
  }

  shipsNear(x, y, r) {
    const out = [];
    const g0x = Math.floor((x - r) / GRID), g1x = Math.floor((x + r) / GRID);
    const g0y = Math.floor((y - r) / GRID), g1y = Math.floor((y + r) / GRID);
    for (let gx = g0x; gx <= g1x; gx++) for (let gy = g0y; gy <= g1y; gy++) {
      const c = this.grid.get(gx * 100000 + gy);
      if (c) for (const s of c) if (Math.abs(s.x - x) <= r && Math.abs(s.y - y) <= r) out.push(s);
    }
    return out;
  }

  cratesNear(x, y, r) {
    const out = [];
    for (const c of this.crates.values()) if (Math.abs(c.x - x) <= r && Math.abs(c.y - y) <= r) out.push(c);
    return out;
  }

  nearestPort(x, y, filter = () => true) {
    let best = null, bd = Infinity;
    for (const p of this.ports) {
      if (!filter(p)) continue;
      const d = Math.hypot(p.x - x, p.y - y);
      if (d < bd) { bd = d; best = p; }
    }
    return best;
  }

  /** A merchantman's way on to port after a fight drove her off her route: back to her lane, or straight there. */
  routeTo(ship, portId) {
    const back = rejoin(ship, this.nav, ship.ai?.route);
    if (back) return back;
    const p = this.portById.get(portId);
    return this.nav.route(ship.x, ship.y, p.x, p.y) || [[p.x, p.y]];
  }

  /** The trade routes, as the chart marks them. */
  routeList() { return routeList(this.lanes); }

  // -------------------------------------------------------------------------
  // NPCs
  // -------------------------------------------------------------------------
  spawnNpc(role, anywhere = false) {
    const ship = new Ship(npcLoadout(role));
    ship.faction = FACTION_OF[role];
    ship.name = (role === 'navy' ? 'HMS ' : '') + pick(NAMES[role]);
    ship.ai = { role };
    let from;
    if (role === 'trader') {
      // along one of the trade routes, either way, between two ports that will trade with her (not pirate havens)
      const trades = (id) => portOwner(this.portById.get(id).control) !== 'pirate';
      const open = this.lanes.filter((l) => trades(l.from) && trades(l.to));
      ship.cargo = Math.round(rand(150, 500));
      ship.maxSpeed *= MERCHANT_SPEED;
      if (open.length) {
        const lane = pick(open), reverse = Math.random() < 0.5;
        from = this.portById.get(reverse ? lane.to : lane.from);
        ship.ai.dest = reverse ? lane.from : lane.to;
        ship.ai.route = sailRoute(lane.route, this.chart, { reverse, off: rand(60, 380), wander: 160 }).slice(1);
      } else {
        // every route ends at a pirate haven: any two ports that will have her
        const ok = this.ports.filter((p) => portOwner(p.control) !== 'pirate');
        from = pick(ok);
        const to = pick(ok.filter((p) => p !== from));
        ship.ai.dest = to.id;
        const route = this.nav.route(from.x, from.y, to.x, to.y, from.id + '>' + to.id);
        ship.ai.route = route ? route.map((p) => p.slice()) : [[to.x, to.y]];
      }
    } else if (role === 'navy') {
      from = pick(this.ports.filter((p) => portOwner(p.control) === 'crown'));
      ship.ai.home = from.id;
      ship.cargo = Math.round(rand(30, 90));
    } else {
      const havens = this.ports.filter((p) => portOwner(p.control) === 'pirate');
      from = pick(anywhere ? this.ports : havens.length ? havens : this.ports);
      ship.cargo = Math.round(rand(80, 260));
    }
    let x = from.x, y = from.y, heading = rand(0, TAU);
    if (anywhere && ship.ai.route?.length > 1) {
      // somewhere along her route, so the lanes are already busy
      const k = Math.floor(rand(0, ship.ai.route.length - 1));
      const [ax, ay] = k === 0 ? [from.x, from.y] : ship.ai.route[k - 1], [bx, by] = ship.ai.route[k];
      const f = Math.random();
      x = ax + (bx - ax) * f; y = ay + (by - ay) * f;
      heading = Math.atan2(by - ay, bx - ax);
      ship.ai.route.splice(0, k);
    } else if (anywhere) {
      for (let i = 0; i < 20; i++) {
        const a = rand(0, TAU), r = rand(2000, 12000);
        if (this.chart.dist(from.x + Math.cos(a) * r, from.y + Math.sin(a) * r) > 300) { x = from.x + Math.cos(a) * r; y = from.y + Math.sin(a) * r; break; }
      }
    }
    ship.refit(x, y, heading);
    ship.sail = 2; ship.set = [1, 1]; ship.speed = 20;
    this.ships.set(ship.id, ship);
    return ship;
  }

  /** Keep the seas stocked: replace NPCs that were sunk or reached port. */
  restock() {
    const have = { trader: 0, navy: 0, raider: 0 };
    for (const s of this.ships.values()) if (s.ai && !s.sinking && !s.ai.debug) have[s.ai.role]++;
    for (const role of Object.keys(have)) if (have[role] < this.npcCounts[role]) { this.spawnNpc(role); break; }
  }

  /**
   * Debug: put an enemy ship to sea a little way off a captain's ship, already
   * coming for her. A pirate captain gets a navy frigate; anyone else a pirate brig, schooner or brigantine.
   */
  /** Debug: a pirate ship's cargo set adrift beside her, as if she had just sunk one, to search and take from. */
  debugWreck(p, say) {
    const s = p.ship;
    if (!this.debug) return say('Debug orders are switched off on this server');
    if (!s || s.sinking || p.inside) return say('You need a ship at sea');
    const c = { id: this.nextCrate++, x: s.x + Math.cos(s.heading + 1.6) * 24, y: s.y + Math.sin(s.heading + 1.6) * 24, value: 350, t0: this.t, source: 'Pirate ship', items: { ...raidLoot('Pirate ship'), ...raidLoot('Merchant ship'), round_shot_1: 2, chain_shot_1: 1, grapeshot_1: 1, swivel_shot_1: 1, planks_1: 1 } };
    this.crates.set(c.id, c);
    say('Loot set adrift alongside');
  }

  spawnEnemy(p, say) {
    const s = p.ship;
    if (!this.debug) return say('Debug orders are switched off on this server');
    if (!s || s.sinking || s.gone || p.inside) return say('You need a ship at sea to be attacked');
    if ([...this.ships.values()].filter((o) => o.ai?.debug === p.id && !o.sinking).length >= DEBUG_MAX) return say(`No more than ${DEBUG_MAX} spawned enemies at a time`);
    // open water a long gunshot off, clear of land and cays
    let at = null;
    for (let i = 0; i < 40 && !at; i++) {
      const a = rand(0, TAU), r = rand(450, 650);
      const x = s.x + Math.cos(a) * r, y = s.y + Math.sin(a) * r;
      if (this.chart.dist(x, y) > 150 && !this.cays.near(x, y).some((c) => Math.hypot(c.x - x, c.y - y) < c.r + 40)) at = [x, y];
    }
    if (!at) return say('No open water nearby to put an enemy');
    const role = p.profile.faction === 'pirate' ? 'navy' : 'raider';
    const e = new Ship(npcLoadout(role));
    e.faction = FACTION_OF[role];
    e.name = (role === 'navy' ? 'HMS ' : '') + pick(NAMES[role]);
    e.ai = { role, debug: p.id, target: s.id, look: 30, hunting: true };
    if (role === 'navy') e.ai.home = this.nearestPort(at[0], at[1], (q) => portOwner(q.control) === 'crown')?.id;
    e.cargo = Math.round(rand(80, 260));
    e.refit(at[0], at[1], Math.atan2(s.y - at[1], s.x - at[0]));
    e.sail = 2; e.set = [1, 1]; e.speed = 20;
    e.aggro = { by: s.id, t: this.t };      // she comes for this captain, not the nearest merchantman
    this.ships.set(e.id, e);
    this.index();
    say(`Debug: ${role === 'navy' ? 'a navy' : 'a pirate'} ${SHIP_CLASSES[e.cls].name.toLowerCase()}, the ${e.name}, bears down on you`);
  }

  // -------------------------------------------------------------------------
  // Players
  // -------------------------------------------------------------------------
  /** A captain comes aboard. profile: { name, faction, gold, standing, port } as saved. Returns the player. */
  join(profile, opts = {}) {
    const p = this.newPlayer(profile), id = p.id;
    // An interrupted map voyage has no resumable World here: settle its loss once.
    if (p.profile.inventory.raid?.map) {
      beginLoss(p);
      p.profile.fleet.pendingLoss = null;
      bindVessel(p.profile, p.profile.fleet.starter);
      this.ships.delete(p.ship.id);
      p.ship = new Ship(p.profile.loadout);
      p.ship.owner = p.id;
      p.profile.inventory.raid = null;
    }
    // a voyage that ended while the captain was away from it (src/sim/voyage.js): how it went
    const awayEnd = p.profile.whileAway;
    if (awayEnd) {
      delete p.profile.whileAway;
      const how = { escaped: `got her out with ${awayEnd.haul} gold`, lost: 'could not get her off the chart before the time ran out: she was lost', sunk: 'could not save her: she was sunk',
        abandoned: 'gave her up', fled: 'gave her up' }[awayEnd.result] || 'lost her';
      this.emit({ t: 'toast', to: id, text: `While you were away, your crew in ${awayEnd.map} ${how}` });
    }
    const fresh = !p.profile.base;
    const base = this.assignBase(p, opts.region, opts.at);
    if (!p.profile.inventory.legacyStorageMigrated) {
      p.profile.gold = (p.profile.gold || 0) + Math.max(0, base.warehouse || 0) + Math.max(0, p.profile.vault || 0);
      base.warehouse = 0; p.profile.vault = 0;
      p.profile.inventory.legacyStorageMigrated = true;
    }
    if (fresh || !this.startPort) this.launchHome(p, fresh && this.startPort ? this.portById.get(this.startPort) : null);
    else this.launch(p, this.homePort(p));
    const savedRaid = p.profile.inventory.raid;
    if (savedRaid?.ship && !this.freeRoam && !p.profile.fleet.pendingLoss) {
      // at sea on the open Caribbean from before it was closed: she comes home with what she carries
      if (savedRaid.ship.cls === p.ship.cls) { p.ship.setState(savedRaid.ship); p.profile.gold = (p.profile.gold || 0) + Math.max(0, p.ship.cargo || 0); p.ship.cargo = 0; }
      p.profile.inventory.raid = null;
      p.inside = true; p.atBase = base.id;
      this.ships.delete(p.ship.id);
    } else if (savedRaid?.ship && savedRaid.ship.cls === p.ship.cls) {
      p.inside = false;
      p.ship.setState(savedRaid.ship);
      this.t = Math.max(this.t, savedRaid.time || 0);
      for (const c of savedRaid.crates || []) { if (c.items) c.items = cleanBag(c.items); this.crates.set(c.id, c); this.nextCrate = Math.max(this.nextCrate, c.id + 1); }
    } else {
      const parked = vessel(p.profile)?.condition;
      if (parked?.cls === p.ship.cls) p.ship.setState(parked);
      p.inside = true; p.atBase = base.id;
      this.ships.delete(p.ship.id);
    }
    if (p.profile.fleet.pendingLoss) {
      p.inside = false; p.ship.sinking = true;
      this.ships.set(p.ship.id, p.ship);
    }
    // Old weight-based saves may carry more items than the new slot budget.
    // Preserve overflow in safe storage once during migration; never discard it.
    const inv = p.profile.inventory;
    if ((inv.version || 0) < 3) {
      for (const [id,n] of Object.entries(inv.cargo)) {
        for (let i=0;i<n && !canPack(inv.cargo,p.ship.holdMax-p.ship.cargo,p.ship);i++) { add(inv.cargo,id,-1); add(inv.stash,id,1); }
      }
      const extra = Math.max(0,p.ship.cargo-p.ship.holdMax);
      if (extra) { p.profile.gold = (p.profile.gold || 0) + extra; p.ship.cargo-=extra; }
      inv.version=3;
    }
    syncLayout(inv, p.ship);
    snapshotVessel(p);
    this.index();
    this.news(`${p.profile.name} has arrived`);
    // what happened at their base while they were away
    const missed = base.log.filter((e) => e.at > (p.profile.seen || 0));
    for (const e of missed.slice(0, 3)) {
      this.emit({ t: 'toast', to: id, text: e.built ? `While you were away, your people finished the ${e.built.toLowerCase()}` : `While you were away, ${e.by} raided your warehouse for ${e.amount}` });
    }
    p.profile.seen = Date.now();
    return p;
  }

  /** A captain and her ship, in the world but not yet put anywhere. */
  newPlayer(profile) {
    const id = this.nextPlayer++;
    const p = {
      id, profile: { name: 'Captain', faction: 'none', gold: START_GOLD, standing: { crown: 0, pirate: 0 }, port: null, ...profile },
      inputs: [], ack: 0, atPort: null, respawn: 0, ship: null,
    };
    if (!FACTIONS[p.profile.faction] || p.profile.faction === 'trade' || p.profile.faction === 'garrison') p.profile.faction = 'none';
    initSides(p.profile);      // sides, standing and notoriety (src/sim/sides.js)
    p.profile.uid ||= Array.from({ length: 4 }, () => Math.floor(Math.random() * 0x10000).toString(16).padStart(4, '0')).join('');
    p.profile.vault ||= 0;
    const legacyFleet = !!(p.profile.inventory || p.profile.loadout);
    initInventory(p.profile);
    initFleet(p.profile, legacyFleet);
    initTraders(p.profile);
    if (!this.map) this.t = Math.max(this.t, p.profile.fleet.time || 0);
    this.players.set(id, p);
    p.ship = new Ship(loadoutOf(p.profile));
    p.ship.owner = id;
    this.ships.set(p.ship.id, p.ship);
    return p;
  }

  // -------------------------------------------------------------------------
  // Bases: every captain has one, in the region they chose, near other
  // captains who actually play. The warehouse can be raided; the vault (kept
  // in the captain's profile, not at the base) never can.
  // -------------------------------------------------------------------------
  addBase(b) {
    b.log ||= [];
    b.battery = 0;
    b.lv = cleanLevels(b.lv);
    if (b.build && !BUILDING[b.build.id]) b.build = null;
    b.build ||= null;
    b.stats = coveStats(b.lv);
    b.layout ||= {};
    b.laid = false;                 // checked against its cove's ground the first time it's wanted (layoutOf)
    this.bases.set(b.id, b);
    const k = Math.floor(b.x / BG) * 100000 + Math.floor(b.y / BG);
    if (!this.baseGrid.has(k)) this.baseGrid.set(k, []);
    this.baseGrid.get(k).push(b);
    return b;
  }

  /** A cove's inside (src/sim/hideout.js), made from the chart round it. */
  coveOf(b) { return coveFor(this.chart, b); }

  /** Where a cove's buildings stand inside it, made valid against its ground the first time. */
  layoutOf(b) {
    if (!b.laid) { b.layout = this.coveOf(b).cleanLayout(b.layout, b.lv, b.build?.id); b.laid = true; }
    return b.layout;
  }

  removeBase(b) {
    this.bases.delete(b.id);
    const k = Math.floor(b.x / BG) * 100000 + Math.floor(b.y / BG);
    const c = this.baseGrid.get(k);
    if (c) c.splice(c.indexOf(b), 1);
    this.emit({ t: 'base', all: true, id: b.id, gone: true });
  }

  baseNear(x, y, r) {
    let best = null, bd = r;
    const gx = Math.floor(x / BG), gy = Math.floor(y / BG);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      for (const b of this.baseGrid.get((gx + i) * 100000 + gy + j) || []) {
        const d = Math.hypot(b.x - x, b.y - y);
        if (d < bd) { bd = d; best = b; }
      }
    }
    return best;
  }

  online(uid) { for (const p of this.players.values()) if (p.profile.uid === uid) return p; return null; }

  /** A base as everyone may know it: where, whose, which side. Not what's in it. */
  publicBase(b) {
    return {
      id: b.id, x: r1(b.sx), y: r1(b.sy), sx: r1(b.sx), sy: r1(b.sy), jx: r1(b.jx), jy: r1(b.jy), bx: r1(b.x), by: r1(b.y), heading: Math.round(b.heading * 1000) / 1000, name: b.name, faction: b.faction, region: b.region,
      lv: packLevels(b.lv), building: b.build?.id || null,     // what stands ashore can be seen from the water
      layout: b.layout,                                         // and where (checked by each browser against its cove)
    };
  }

  /**
   * The captain's base, or a new one: at the free berth nearest the point they
   * marked on the opening chart, or else in the region asked for, near lived-in
   * bases.
   */
  assignBase(p, region, at = null) {
    const MISFIT = 1500;
    const prof = p.profile, now = Date.now();
    let had = this.bases.get(prof.base);
    // a cove moved to another berth when the chart was redrawn is still theirs
    if (!had || had.owner !== prof.uid) had = [...this.bases.values()].find((b) => b.owner === prof.uid) || had;
    if (had && had.owner === prof.uid) { prof.base = had.id; prof.region = had.region; this.touchBase(had, p); return had; }
    if (at) {
      // the region is the one of the cove nearest the mark
      let near = null, nd = Infinity;
      for (const site of this.sites) { const d = Math.hypot(site.x - at.x, site.y - at.y); if (d < nd) { nd = d; near = site; } }
      if (near) region = near.region;
    }
    if (!REGIONS.some((r) => r.id === region)) region = REGIONS.some((r) => r.id === prof.region) ? prof.region : null;
    if (!region) {
      // a captain from before there were bases: the region nearest the port they last put in to
      const last = this.portById.get(prof.port);
      const from = last || pick(this.ports);
      let rd = Infinity;
      for (const r of REGIONS) { const d = Math.hypot(r.x - from.x, r.y - from.y); if (d < rd) { rd = d; region = r.id; } }
    }
    const taken = new Set([...this.bases.values()].map((b) => b.site + '.' + b.slot));
    // berths left by captains long gone go back to the pool
    for (const b of [...this.bases.values()]) {
      if (b.region === region && now - b.lastSeen > BASE_ABANDONED && !this.online(b.owner)) { this.removeBase(b); taken.delete(b.site + '.' + b.slot); }
    }
    const nearest = () => {
      let best = null, bs = Infinity;
      for (const site of this.sites) {
        if (Math.abs(site.x - at.x) > bs + 300 || Math.abs(site.y - at.y) > bs + 300) continue;
        site.slots.forEach((slot, i) => {
          if (taken.has(site.id + '.' + i)) return;
          // a berth whose yard would stand in the water only if there's none that fits within fifteen leagues
          const score = Math.hypot(slot.x - at.x, slot.y - at.y) + (slot.fits ? 0 : MISFIT);
          if (score < bs) { bs = score; best = { site, i, slot }; }
        });
      }
      return best;
    };
    const choose = (inRegion) => {
      const active = [...this.bases.values()].filter((b) => (!inRegion || b.region === region) && (now - b.lastSeen < BASE_ACTIVE || this.online(b.owner)));
      const centre = REGIONS.find((r) => r.id === region);
      let best = null, bs = Infinity;
      for (const site of this.sites) {
        if (inRegion && site.region !== region) continue;
        site.slots.forEach((slot, i) => {
          if (taken.has(site.id + '.' + i)) return;
          let score;
          if (active.length) {
            let near = Infinity;
            for (const b of active) near = Math.min(near, Math.hypot(b.x - slot.x, b.y - slot.y));
            score = Math.abs(near - NEIGHBOUR);
          } else score = Math.hypot(centre.x - slot.x, centre.y - slot.y);
          score += Math.random() * 150;          // so the same cove isn't always first
          if (!slot.fits) score += 3000;         // a berth whose yard would stand in the water, only if nothing else is free
          if (score < bs) { bs = score; best = { site, i, slot }; }
        });
      }
      return best;
    };
    const spot = (at && nearest()) || choose(true) || choose(false);
    if (!spot) throw new Error('No berth left anywhere in the Caribbean');
    const b = this.addBase({
      id: spot.site.id + '.' + spot.i, site: spot.site.id, slot: spot.i, ...spot.slot, region: spot.site.region,
      owner: prof.uid, name: prof.name, faction: prof.faction, warehouse: 0, raidedAt: 0, lastSeen: now, log: [],
      lv: prof.strongroom ? { strongroom: prof.strongroom } : null,     // the strongroom is the captain's, wherever they settle
    });
    if (had === undefined && prof.base) this.emit({ t: 'toast', to: p.id, text: 'Your old shipyard was given up while you were away; your vault is safe' });
    prof.base = b.id;
    prof.region = b.region;
    this.emit({ t: 'base', all: true, base: this.publicBase(b) });
    return b;
  }

  /** Keep a base's name, side and last visit in step with its captain. */
  touchBase(b, p) {
    const prof = p.profile;
    b.lastSeen = Date.now();
    prof.strongroom = Math.max(prof.strongroom || 0, b.lv.strongroom);
    if (b.name !== prof.name || b.faction !== prof.faction) {
      b.name = prof.name; b.faction = prof.faction;
      this.emit({ t: 'base', all: true, base: this.publicBase(b) });
    }
  }

  /** Put to sea from the captain's base (or, the first time when testing, from a given port). */
  launchHome(p, port = null) {
    const b = this.bases.get(p.profile.base);
    if (port || !b) return this.launch(p, port || this.homePort(p));
    this.fitOut(p, b.x, b.y, b.heading);
  }

  /** A lost deployed vessel is replaced only by the always-available beginner boat. */
  lost(p) {
    if (!p.profile.fleet.pendingLoss) beginLoss(p);
    p.profile.fleet.pendingLoss = null;
    p.profile.inventory.raid = null;
    this.activateVessel(p, p.profile.fleet.starter);
    this.emit({ t: 'toast', to: p.id, text: 'Deployed vessel, equipment and cargo lost. Your beginner boat awaits; parked possessions are safe.' });
  }

  leave(id) {
    const p = this.players.get(id);
    if (!p) return;
    dismissFleet(this, p, 'remove');
    this.ships.delete(p.ship.id);
    this.players.delete(id);
    p.profile.seen = Date.now();
    const b = this.bases.get(p.profile.base);
    if (b) b.lastSeen = Date.now();
  }

  /** Where a captain fits out: a port of their own side near where they last were, or a free port. */
  homePort(p) {
    const f = p.profile.faction;
    const last = this.portById.get(p.profile.port);
    const ok = (port) => (f === 'none' ? portOwner(port.control) === 'neutral' : portOwner(port.control) === f);
    if (last && ok(last)) return last;
    if (!last && this.startPort) return this.portById.get(this.startPort);
    if (!last) { const list = this.ports.filter(ok); if (list.length) return pick(list); }
    const from = last || p.ship;
    return this.nearestPort(from.x, from.y, ok)
      || this.nearestPort(from.x, from.y, (port) => welcome(portOwner(port.control), f, false))
      || this.ports[0];
  }

  /** A fresh ship at a port's anchorage, sails furled, bows to seaward. */
  launch(p, port) {
    const s = p.ship;
    const [nx, ny] = this.chart.normal(port.x, port.y);
    // the first free berth along the anchorage, so captains fitting out together lie side by side
    let x = port.x, y = port.y;
    for (const along of [0, 70, -70, 140, -140, 210, -210, 280, -280]) {
      const cx = port.x - ny * along, cy = port.y + nx * along;
      if (this.chart.dist(cx, cy) < 70) continue;
      if (this.shipsNear(cx, cy, 50).some((o) => o !== s && !o.sinking)) continue;
      x = cx; y = cy;
      break;
    }
    this.fitOut(p, x, y, Math.atan2(ny, nx));
    p.profile.port = port.id;
  }

  /** A fresh ship at (x, y), sails furled, hold empty. */
  fitOut(p, x, y, heading) {
    const s = p.ship;
    s.refit(x, y, heading);
    s.sail = 0; s.set = [0, 0];
    s.cargo = 0;
    s.faction = p.profile.faction;
    s.name = p.profile.name;
    s.outlawUntil = 0;
    p.respawn = 0;
    p.raid = null;
    p.inputs.length = 0;
    this.emit({ t: 'info', ship: s.id, x: s.x, y: s.y });
  }

  /** The captain's orders for one step: { seq, helm, sail, act, dir, ammo }. */
  input(id, inp) {
    const p = this.players.get(id);
    if (!p || typeof inp?.seq !== 'number') return;
    p.inputs.push(inp);
    if (p.inputs.length > 60) p.inputs.splice(0, p.inputs.length - 60);
  }

  applyInput(p, inp) {
    const s = p.ship;
    p.ack = inp.seq;
    if (s.sinking || p.inside) return;
    s.helm = clamp(Number(inp.helm) || 0, -1, 1);
    s.sail = clamp(Math.round(Number(inp.sail) || 0), 0, 2);
    const ammoTypes = allowedAmmo(s.loadout.battery);
    if (ammoTypes.includes(inp.ammo)) s.loadShot(inp.ammo);       // drawing a loaded broadside, unless she has a powder hoist
    if (!ammoTypes.includes(s.ammo)) s.ammo = 'round';
    let msg = null;
    if (inp.act === 'fire') {
      // aimed: one side, laid where the captain pointed; unaimed (a touch screen): both, square out
      // aimed ahead or astern (within the chase guns' narrow arc): that chase gun, laid where the captain pointed
      const aim = cleanAim(inp.aim, chaseArc(s));
      msg = aim?.end ? this.fireChasers(s, aim) : aim ? this.fireBroadsides(s, [aim.side], aim) : this.fireBroadsides(s);
    }
    else if (inp.act === 'mortar') msg = this.fireMortar(s, cleanMortar(inp.aim));
    else if (inp.act === 'chase') msg = this.fireChasers(s, null, inp.end === 1 || inp.end === -1 ? inp.end : 0);
    else if (inp.act === 'anchor') msg = s.toggleAnchor();
    else if (inp.act === 'turn') msg = s.anchorTurn(Math.sign(inp.dir) || 1);
    else if (inp.act === 'jettison') msg = this.toggleJettison(s);
    if (msg) this.emit({ t: 'toast', to: p.id, text: msg });
  }

  /** Work through the orders that have come in: one a step, catching up if they have piled up. */
  takeInputs() {
    for (const p of this.players.values()) {
      if (!p.inputs.length) continue;
      const n = p.inputs.length > 4 ? p.inputs.length - 2 : 1;
      for (let i = 0; i < n; i++) this.applyInput(p, p.inputs.shift());
    }
  }

  /** Orders given in port: sell, repair, donate, join a side. Replies with a toast. */
  command(id, msg) {
    const p = this.players.get(id);
    if (!p || !msg) return;
    const say = (text) => this.emit({ t: 'toast', to: id, text });
    const s = p.ship, prof = p.profile;
    if (this.debug && isDebugOrder(msg.c)) markDebug(prof);     // never ranked on the Tally after (src/sim/sides.js)
    if (prof.fleet.pendingLoss && msg.c !== 'name' && msg.c !== 'origin') return say('Your deployed ship was lost. Recovery is underway.');
    if (msg.c === 'origin') {                // where the captain hails from, and a man's voice or a woman's: nothing more
      const o = originOf(msg.origin);
      if (o) { prof.origin = o; prof.voice = voiceOf(msg.voice); }
      return;
    }
    if (msg.c === 'name') {
      const name = String(msg.name || '').replace(/[^\p{L}\p{N} '.-]/gu, '').trim().slice(0, 20);
      if (name) { prof.name = name; s.name = name; this.emit({ t: 'info', ship: s.id, x: s.x, y: s.y }); }
      const b = this.bases.get(prof.base);
      if (b) this.touchBase(b, p);
      return;
    }
    if (['stow', 'load', 'lock', 'unlock', 'raid'].includes(msg.c)) return say('Manage safe storage through Inventory (I) at your hideout');
    if (msg.c === 'sell' && !p.inside) return say('Extract to your hideout before selling loot');
    if (msg.c === 'search') return this.searchLoot(p, msg.id, say);
    if (msg.c === 'inventory') return inventoryCommand(this, p, msg, say);
    if (BASE_ORDERS.has(msg.c)) return this.baseCommand(p, msg, say);
    if (msg.c === 'yard') return this.shipyard(p, msg.loadout, say);
    if (msg.c === 'spawnEnemy') return this.spawnEnemy(p, say);
    if (msg.c === 'debugShip') return this.debugShip(p, msg.cls, say, msg.fit);
    if (msg.c === 'debugWind') return this.debugWind(p, say);
    if (msg.c === 'debugWreck') return this.debugWreck(p, say);
    if (msg.c === 'board') return startBoarding(this, p, say);
    if (msg.c === 'debugBoardable') return this.debugBoardable(p, msg.role, say);
    if (msg.c === 'debugLoot') return this.debugLoot(p, say);
    if (msg.c === 'debugAmmo') return this.debugAmmo(p, say);
    if (msg.c === 'debugAssortment') return this.debugAssortment(p, say);
    if (msg.c === 'debugItem') return this.debugItem(p, msg.item, msg.grade, say);
    if (msg.c === 'debugContracts') return this.debugContracts(p, say);
    if (msg.c === 'prize') return prizeOrder(this, p, msg, say);
    if (msg.c === 'side') return sideCommand(p, msg, say);
    if (msg.c === 'tally') return this.emit({ t: 'tally', to: id, board: tallyFor(prof.uid) });
    const port = p.atPort && this.portById.get(p.atPort);
    if (!port) return say('You must be at anchor in a port');
    const owner = portOwner(port.control);
    if (msg.c === 'sell') {
      // her prizes in harbour with her are sold too, with what they carry
      const prizes = prizesOf(this, p).filter((q) => Math.hypot(q.x - s.x, q.y - s.y) < 900);
      if (s.cargo <= 0 && !prizes.length) return say('Your hold is empty');
      // a port held by a side deals only through that side; at a free port the captain chooses
      const buyer = owner === 'neutral' ? (msg.to === 'crown' ? 'crown' : 'pirate') : owner;
      const rate = (buyer === 'crown' ? 0.85 : 1) * (prof.faction === buyer ? 1.1 : 1);
      const prizeGold = prizes.reduce((a, q) => a + prizeValue(q), 0);
      for (const q of prizes) this.ships.delete(q.id);
      if (prizes.length) say(`${prizes.length === 1 ? `The ${prizes[0].name} is` : `${prizes.length} prizes are`} condemned and sold for ${Math.round(prizeGold * rate)} gold`);
      const value = s.cargo + prizeGold, gold = Math.round(value * rate);
      prof.gold += gold;
      prof.standing[buyer] = (prof.standing[buyer] || 0) + Math.round(value / 100);
      s.cargo = 0;
      this.shiftPort(port, (buyer === 'crown' ? 1 : -1) * Math.min(12, value / 50), p);
      say(buyer === 'crown' ? `Declared to the Crown’s customs for ${gold} gold` : `Fenced to the smugglers for ${gold} gold`);
    } else if (msg.c === 'repair') {
      const cost = Math.round(s.wear * 400);
      if (cost <= 0) return say('She needs nothing the yard can give');
      if (prof.gold < cost) return say(`The yard wants ${cost} gold`);
      prof.gold -= cost;
      const keep = { crew: s.crew, wounded: s.wounded, cargo: s.cargo, x: s.x, y: s.y, heading: s.heading, sail: s.sail, ammo: s.ammo };
      s.refit(keep.x, keep.y, keep.heading);
      Object.assign(s, { crew: keep.crew, wounded: keep.wounded, cargo: keep.cargo, sail: keep.sail, ammo: keep.ammo, set: [keep.sail >= 1 ? 1 : 0, keep.sail >= 2 ? 1 : 0] });
      say(`Refitted for ${cost} gold`);
    } else if (msg.c === 'join') {
      const f = msg.faction;
      if (f !== 'crown' && f !== 'pirate') return;
      if (owner !== f) return say(f === 'crown' ? 'Only a Crown governor can grant a letter of marque' : 'The Articles are signed in a pirate haven');
      if (prof.faction === f) return say('You already sail for them');
      const was = prof.faction;
      prof.faction = f;
      if (was !== 'none') prof.standing[was] = Math.min(0, (prof.standing[was] || 0) - 20);
      s.faction = f; s.outlawUntil = 0;
      this.emit({ t: 'info', ship: s.id, x: s.x, y: s.y });
      say(f === 'crown' ? 'You hold the Crown’s letter of marque' : 'You have signed the Articles');
      this.news(`${prof.name} ${f === 'crown' ? 'now sails for the Crown' : 'has gone on the account'}${was !== 'none' ? ', turning coat' : ''}`);
      const b = this.bases.get(prof.base);
      if (b) this.touchBase(b, p);
    } else if (msg.c === 'donate') {
      if (prof.faction !== 'crown' && prof.faction !== 'pirate') return say('Choose a side first');
      if (prof.gold < 100) return say('That takes 100 gold');
      prof.gold -= 100;
      prof.standing[prof.faction] += 2;
      this.shiftPort(port, prof.faction === 'crown' ? 4 : -4, p);
      say(prof.faction === 'crown' ? 'The garrison is paid and drilled' : 'The taverns drink to the Brethren');
    }
  }

  /**
   * The shipyard: a new class, battery or upgrades, fitted where she lies.
   * Only in a port that will have her or at her own cove, with her sound, out
   * of a fight, and with no more cargo aboard than the new hold takes.
   */
  serviceVessel(p, say) {
    const s=p.ship, prof=p.profile;
    if (!p.inside || this.bases.get(p.atBase)?.owner !== prof.uid || s.sinking || prof.fleet.pendingLoss) return say('Provision your active vessel at your hideout');
    if (s.crew >= s.crewMax && s.spares >= s.stats.jury) return say('Crew and fitted spares are ready');
    const cost = servicePrice(s);
    if (prof.gold < cost) return say('Recrewing and provisioning costs '+cost+' gold');
    prof.gold -= cost;
    s.crew=s.crewMax; s.wounded=0; s.spares=s.stats.jury;
    snapshotVessel(p);
    say('Crew and fitted spares replenished. Hull and system damage are unchanged.');
  }

  /** The yard at home, for a fee: her hull made whole past what the carpenters patch, and rigging, guns and anchors with it. Crew, cargo, sail and ammo stay as they are. */
  repairVessel(p, say) {
    const s = p.ship, prof = p.profile;
    if (!p.inside || this.bases.get(p.atBase)?.owner !== prof.uid || s.sinking || prof.fleet.pendingLoss) return say('Repair your active vessel at your shipyard');
    const cost = repairPrice(s, this.bases.get(p.atBase).stats.patch);
    if (cost <= 0) return say(s.hull < 100 || s.rigging < 1 ? 'Patch her: your own carpenters do that for nothing' : 'She is sound');
    if (prof.gold < cost) return say(`Repairs cost ${cost} gold`);
    prof.gold -= cost;
    const keep = { crew: s.crew, wounded: s.wounded, cargo: s.cargo, x: s.x, y: s.y, heading: s.heading, sail: s.sail, ammo: s.ammo };
    s.refit(keep.x, keep.y, keep.heading);
    Object.assign(s, { crew: keep.crew, wounded: keep.wounded, cargo: keep.cargo, sail: keep.sail, ammo: keep.ammo, set: [keep.sail >= 1 ? 1 : 0, keep.sail >= 2 ? 1 : 0] });
    snapshotVessel(p);
    say(`Repaired for ${cost} gold. Hull, rigging and guns are sound.`);
  }

  acquireVessel(p, cls, say) {
    if (!p.inside || p.profile.fleet.pendingLoss) return say('Buy ships at your hideout');
    const error = buyVessel(p.profile, cls);
    say(error || 'Ship added to your fleet. Select it to prepare its loadout.');
    return !error;
  }

  /**
   * Sell a ship of the fleet to Elias Rook, at home: half what she costs new. Her fittings and what is in her hold go
   * into the storehouse first, and any coin aboard into the purse. Not her captain's active ship, nor the beginner boat.
   */
  sellVessel(p, id, say) {
    const prof = p.profile, why = !p.inside ? 'Sell ships at your hideout' : saleBlocked(prof, id);
    if (why) return say(why);
    const v = vessel(prof, id), held = (v.layout || []).filter(Boolean);
    const lots = [...fittedLots(v.loadout), ...(held.length ? held : entriesOf(v.cargo))];
    let coin = 0;
    for (const e of lots) { if (goldLot(e)) coin += lotLeft(e); else stowLot(prof.inventory, 'stash', e); }
    const price = resaleValue(v.cls);
    prof.fleet.owned = prof.fleet.owned.filter((x) => x !== v);
    prof.gold += price + coin;
    say(`Sold the ${SHIP_CLASSES[v.cls].name.toLowerCase()} to Elias Rook for ${price.toLocaleString('en')} gold. Her fittings and hold are in your storehouse.`);
    return true;
  }

  selectVessel(p, id, say) {
    if (!p.inside || p.ship.sinking || p.profile.fleet.pendingLoss) return say('Switch vessels at your hideout');
    const selected = vessel(p.profile, id);
    if (!selected) return say('That vessel is not in your fleet');
    if (id === p.profile.fleet.activeId) return;
    syncLayout(p.profile.inventory,p.ship); snapshotVessel(p);
    this.activateVessel(p, selected);
    say('Selected '+SHIP_CLASSES[selected.cls].name+' · '+selected.id);
  }

  activateVessel(p, selected) {
    const old = p.ship;
    const next = new Ship(selected.loadout,0,0,0,old.id);
    const b = this.bases.get(p.profile.base);
    if (selected.condition) next.setState(selected.condition);
    Object.assign(next,{x:b.x,y:b.y,heading:b.heading,speed:0,slip:0,spin:0,rudder:0,helm:0,sail:0,set:[0,0],anchored:false,drop:0,cableOut:0,anchorAt:null,bower:null,club:null,taut:0,boostLeft:0,owner:p.id,name:p.profile.name,faction:p.profile.faction});
    this.ships.delete(old.id);
    this.pending = this.pending.filter(v=>v.ship!==old);
    bindVessel(p.profile,selected); p.ship=next;
    p.inside=true;p.atBase=b.id;p.atPort=null;p.respawn=0;p.inputs=[];
    p.profile.inventory.raid=null;
    syncLayout(p.profile.inventory,next);snapshotVessel(p);this.index();
    this.emit({t:'info',ship:next.id,x:next.x,y:next.y});
  }

  /**
   * Refit her to `loadout`. At home the yard takes the fittings from the storehouse and puts back what comes off; at sea
   * her own crew fit what is in her hold, and what comes off goes into the hold, so nothing is fitted at sea that she
   * does not carry. Either way not while she is fighting, burning or going down.
   */
  shipyard(p, loadout, say, quiet = false) {
    const s = p.ship, prof = p.profile, home = p.inside;
    if (home) {
      const own = p.atBase && this.bases.get(p.atBase)?.owner === prof.uid;
      if (!p.atPort && !own) return say('There is a shipyard in any port that will have you, and your own at home');
    }
    if (!validLoadout(loadout)) return say('The yard can’t build that');
    loadout = { cls: loadout.cls, battery: loadout.battery, upgrades: loadout.upgrades.slice(0, 12) };
    if (loadout.cls !== s.cls) return say('Select an owned vessel in the Fleet tab before fitting it');
    const bag = home ? 'stash' : 'cargo';
    const pool = exchange(prof.inventory[bag], s.loadout, loadout);
    if (!pool) return say(home ? 'Buy or find the required equipment first' : 'Only what is in her hold can be fitted at sea');
    const st = computeStats(loadout, guns(loadout.cls));
    if (!st.ok) return say(st.problems[0]);
    if (s.sinking) return say('Too late for a refit: she’s going down');
    if (s.fire > 0) return say('Put the fire out first');
    if (s.lastHit && this.t - s.lastHit.t < 30) return say('Not in the middle of a fight');
    if (home && s.wear > 0.05) {
      if (p.atPort) return say('Repair your ship at the yard before refitting.');
      if (s.hull < 90) return say('Before refitting, load a hull repair kit into Cargo and select Use.');
      return say('Restore the crew and damaged rigging before refitting.');
    }
    const holdMax = st.cargoSlots;
    if (!canPack(home ? prof.inventory.cargo : pool, holdMax-s.cargo, { cls: loadout.cls, holdMax })) return say(home ? `Her new hold takes only ${holdMax}: put some cargo ashore first` : 'No room in her hold for what comes off');
    const next = new Ship(loadout, s.x, s.y, s.heading, s.id);
    const condition = s.state();
    next.setState({...condition, crewMax:next.stats.crewMax, crew:Math.min(condition.crew,next.stats.crewMax)});
    Object.assign(next, {owner:s.owner, name:s.name, outlawUntil:s.outlawUntil, provoked:s.provoked, warned:s.warned});
    for (let i = this.pending.length - 1; i >= 0; i--) if (this.pending[i].ship === s) this.pending.splice(i, 1);
    for (const b of this.balls) if (b.from === s) b.from = next;
    if (!p.inside) this.ships.set(s.id, next);
    p.ship = next;
    prof.loadout = loadout;
    prof.inventory[bag] = pool;
    syncLayout(prof.inventory, next);
    this.index();
    this.emit({ t: 'info', ship: next.id, x: next.x, y: next.y });
    // (a fitting dragged on in the ledger is seen on her: only a refit ordered at the yard is told)
    if (!quiet) say(`Fitted out: a ${st.name.toLowerCase()} worth ${st.value.toLocaleString('en')}`);
    return true;
  }

  /** Put a captain in a new ship where her old one lies, keeping her name, colours, cargo (as far as the hold takes) and sails. */
  replaceShip(p, loadout) {
    const s = p.ship;
    const next = new Ship(loadout, s.x, s.y, s.heading, s.id);
    Object.assign(next, {
      owner: s.owner, faction: s.faction, name: s.name, cargo: Math.min(s.cargo, next.holdMax), outlawUntil: s.outlawUntil, provoked: s.provoked,
      sail: s.sail, set: s.set.slice(), ammo: allowedAmmo(next.loadout.battery).includes(s.ammo) ? s.ammo : 'round', speed: Math.min(s.speed, 50 * next.maxSpeed),
      warned: s.warned, lastHit: s.lastHit,
    });
    for (let i = this.pending.length - 1; i >= 0; i--) if (this.pending[i].ship === s) this.pending.splice(i, 1);
    for (const b of this.balls) if (b.from === s) b.from = next;
    if (!p.inside) this.ships.set(s.id, next);
    p.ship = next;
    this.index();
    this.emit({ t: 'info', ship: next.id, x: next.x, y: next.y });
    return next;
  }

  /**
   * Debug: swap her into any class at once, wherever she is and whatever state
   * she is in (sound, with her standard guns). A playable class is kept as her
   * loadout, so she sails it on the next map too.
   */
  /** Debug: a crippled ship of the given kind (trader, navy, raider) right alongside, ready to be boarded. */
  debugBoardable(p, role, say) {
    const s = p.ship;
    if (!this.debug) return say('Debug orders are switched off on this server');
    if (!s || s.sinking || s.gone || p.inside) return say('You need a ship at sea');
    if (!LOADOUT_OF[role]) role = 'trader';
    const e = new Ship(npcLoadout(role));
    let x = 0, y = 0;
    for (const side of [1, -1]) {
      const gap = s.info.beam + e.info.beam + 22;
      x = s.x - Math.sin(s.heading) * gap * side; y = s.y + Math.cos(s.heading) * gap * side;
      if (this.chart.dist(x, y) > 60) break;
    }
    e.faction = FACTION_OF[role];
    if (this.map && role === 'navy') e.faction = 'garrison';
    e.name = pick(NAMES[role]);
    // she lies hove to, waiting to be boarded (src/sim/ai.js)
    e.ai = { role, debug: p.id, hove: true };
    e.cargo = Math.round(rand(150, 400));
    e.refit(x, y, s.heading);
    e.hull = 35; e.crew = Math.round(e.crewMax * 0.6);
    e.sail = 0; e.set = [0, 0]; e.speed = s.speed;
    this.ships.set(e.id, e);
    this.index();
    say(`Debug: the ${e.name}, a crippled ${SHIP_CLASSES[e.cls].name.toLowerCase()} (${role}), alongside. T to board her`);
  }

  /**
   * Debug: a stock of every kind of shot (DEBUG_SHOT): at sea into her hold, wherever each lot fits; at home into the
   * storehouse.
   */
  debugAmmo(p, say) {
    const s = p.ship, inv = p.profile.inventory, home = p.inside;
    if (!this.debug) return say('Debug orders are switched off on this server');
    if (!home && (!s || s.sinking || s.gone)) return say('You need a ship at sea, or to be at home');
    syncLayout(inv, s);
    let given = 0, left = 0;
    for (const [id, n] of Object.entries(DEBUG_SHOT)) for (let i = 0; i < n; i++) {
      if (home ? putLot(inv, 'stash', id) : putLot(inv, 'cargo', id, s.holdMax - s.cargo, s)) given++;
      else left++;
    }
    syncLayout(inv, s);
    if (s) s.itemCargoWeight = cargoWeight(inv.cargo);
    say(given ? `Debug: ${given} lots of shot ${home ? 'in the storehouse' : 'in the hold'}${left ? `; no room for ${left} more` : ''}` : 'No room in the hold for any shot');
  }

  /** Debug: every contract open with the traders done, ready to claim at home. */
  debugContracts(p, say) {
    if (!this.debug) return say('Debug orders are switched off on this server');
    let n = 0;
    for (const st of Object.values(p.profile.traders || {})) for (const a of st.active || []) { const c = contractById(a.id); if (c && a.have < c.n) { a.have = c.n; n++; } }
    say(n ? `Debug: ${n} contract${n > 1 ? 's' : ''} done. Claim them from the traders at home.` : 'Debug: no contracts left to finish');
  }

  /**
   * Debug: one battery, fitting or consumable (debugItem in inventory.js), in the condition asked for: at sea into her
   * hold, wherever it fits; at home into the storehouse.
   */
  debugItem(p, id, grade, say) {
    const s = p.ship, inv = p.profile.inventory, home = p.inside;
    if (!this.debug) return say('Debug orders are switched off on this server');
    if (!home && (!s || s.sinking || s.gone)) return say('You need a ship at sea, or to be at home');
    const it = debugItem(id, grade);
    if (!it) return say('Debug: there is no such equipment');
    syncLayout(inv, s);
    const put = home ? putLot(inv, 'stash', it) : putLot(inv, 'cargo', it, s.holdMax - s.cargo, s);
    syncLayout(inv, s);
    if (s) s.itemCargoWeight = cargoWeight(inv.cargo);
    const name = ITEMS[it].name, cond = ['consumable', 'loot'].includes(ITEMS[it].kind) ? '' : ` (${gradeName(it).toLowerCase()})`;
    say(put ? `Debug: ${name}${cond} ${home ? 'in the storehouse' : 'in the hold'}` : `No room ${home ? 'in the storehouse' : 'in the hold'} for the ${name.toLowerCase()}`);
  }

  /**
   * Debug: an assortment of everything a hold can carry, for trying the inventory out: a few lots of plunder, shot and
   * planks, stores, guns, fittings and parts (each at a random grade: worn, sound or pristine), and some coin. A
   * different mix each time; at sea into her hold, till it is full, at home into the storehouse (no coin there, as
   * coin brought home is banked).
   */
  debugAssortment(p, say) {
    const s = p.ship, inv = p.profile.inventory, home = p.inside;
    if (!this.debug) return say('Debug orders are switched off on this server');
    if (!home && (!s || s.sinking || s.gone)) return say('You need a ship at sea, or to be at home');
    const of = (kind) => Object.keys(ITEMS).filter((id) => ITEMS[id].kind === kind && !id.includes('+') && !id.includes('#'));
    const some = (kind, n) => of(kind).sort(() => Math.random() - 0.5).slice(0, n);
    const graded = (id) => debugPiece(id, 1 + Math.floor(Math.random() * 3)) || id;
    const wanted = [...some('loot', 3), ...some('supply', 3), ...some('consumable', 3),
      ...some('battery', 1).map(graded), ...some('equipment', 2).map(graded), ...some('part', 2)];
    syncLayout(inv, s);
    const room = () => (home ? Infinity : s.holdMax - s.cargo);
    let given = 0, left = 0;
    for (const id of wanted) {
      if (home ? stowLot(inv, 'stash', id) : stowLot(inv, 'cargo', id, room(), s)) given++;
      else left++;
    }
    const coin = home ? 0 : stowGold(inv, Math.round(rand(40, 120)), room(), s);
    syncLayout(inv, s);
    if (s) s.itemCargoWeight = cargoWeight(inv.cargo);
    const where = home ? 'the storehouse' : 'the hold';
    say(given || coin ? `Debug: ${given} assorted lots${coin ? ` and ${coin} gold` : ''} in ${where}${left ? `; no room for ${left} more` : ''}` : `No room in ${where} for any of it`);
  }

  /** Debug: a scatter of floating cargo just ahead of her, to sail over and haul aboard. */
  debugLoot(p, say) {
    const s = p.ship;
    if (!this.debug) return say('Debug orders are switched off on this server');
    if (!s || s.sinking || s.gone || p.inside) return say('You need a ship at sea');
    const fx = Math.cos(s.heading), fy = Math.sin(s.heading);
    let n = 0;
    for (let i = 0; i < 6; i++) {
      const a = rand(s.half + 30, s.half + 140), b = rand(-45, 45);
      const x = s.x + fx * a - fy * b, y = s.y + fy * a + fx * b;
      if (this.chart.dist(x, y) < 12) continue;            // not on the shore
      const c = { id: this.nextCrate++, x, y, value: Math.round(rand(40, 140)), t0: this.t, source: 'Cargo' };
      this.crates.set(c.id, c);
      n++;
    }
    say(n ? `Debug: ${n} crates of cargo floating ahead. Heave to by them and search them` : 'No open water ahead for it');
  }

  /**
   * Debug: bring the wind round to blow the way a captain's ship is heading, dead
   * astern of her. It goes on veering and backing a little as it always does,
   * from there; everyone on this sea gets the same wind.
   */
  debugWind(p, say) {
    if (!this.debug) return say('Debug orders are switched off on this server');
    const s = p.ship;
    if (!s || s.sinking || s.gone || p.inside) return say('You need a ship at sea');
    const now = windAt(this.t, {}, 0).angle;
    this.windShift = wrap(s.heading - now);
    windAt(this.t, this.wind, this.windShift);
    this.emit({ t: 'wind', all: true, shift: this.windShift });
    say('The wind comes round to blow from dead astern');
  }

  /**
   * Debug: swap her for a ship of another class, with her standard guns; or, given fit ({ battery, upgrades }), with
   * those fitted, whether her sockets would take them or not, to see how they look on her (kept only if they would).
   */
  debugShip(p, cls, say, fit = null) {
    if (!this.debug) return say('Debug orders are switched off on this server');
    if (!SHIP_CLASSES[cls]) return say('No such class');
    if (p.ship.sinking) return say('Too late: she’s going down');
    const loadout = defaultLoadout(cls);
    if (fit && typeof fit === 'object') {
      if (SHIP_BATTERY[fit.battery]) loadout.battery = fit.battery;
      if (Array.isArray(fit.upgrades)) loadout.upgrades = fit.upgrades.filter((id) => SHIP_UPGRADES[id]).slice(0, 40);
    }
    this.replaceShip(p, loadout);
    if (validLoadout(loadout)) {
      p.profile.loadout = loadout;
      const active = vessel(p.profile);
      if (active) { active.cls = cls; snapshotVessel(p); }
    }
    say(`Debug: now sailing a ${SHIP_CLASSES[cls].name.toLowerCase()}`);

  }

  /** Orders given at a base: the captain's own (stow, load, lock, unlock, patch) or another's (raid). */
  baseCommand(p, msg, say) {
    const s = p.ship, prof = p.profile;
    const b = p.atBase && this.bases.get(p.atBase);
    if (!b) return say('You must be lying still off a shipyard');
    const amount = (want, most) => Math.max(0, Math.min(most, Math.floor(Number(want) || most)));
    if (b.owner !== prof.uid) {
      if (msg.c !== 'raid') return say('That shipyard is not yours');
      if (p.raid) return say('Your raiding party is already ashore');
      if ((prof.faction === 'crown' || prof.faction === 'pirate') && b.faction === prof.faction) {
        return say(prof.faction === 'crown' ? 'You do not raid a fellow servant of the Crown' : 'The Articles forbid robbing your own Brethren');
      }
      if (Date.now() - b.raidedAt < RAID_COOLDOWN) return say('This shipyard was stripped lately; its people are watchful');
      if (b.warehouse < 20) return say('Their warehouse is all but empty');
      if (s.cargo >= s.holdMax) return say('Your hold is full');
      p.raid = { base: b.id, t: 0 };
      // a Crown captain plundering anyone but pirates has turned pirate
      if (prof.faction === 'crown' && b.faction !== 'pirate' && !isOutlaw(s, this.t)) {
        s.outlawUntil = this.t + OUTLAW_TIME;
        say('Piracy! The Crown has declared you an outlaw');
      }
      b.battery = 1;
      say(`A raiding party goes ashore at ${b.name}’s shipyard. Hold her still for ${b.stats.raidTime} seconds`);
      const owner = this.online(b.owner);
      if (owner) this.emit({ t: 'toast', to: owner.id, text: `${prof.name} is raiding your warehouse!` });
      this.news(`${prof.name} is raiding ${b.name}’s shipyard`);
      return;
    }
    if (msg.c === 'stow') {
      const n = amount(msg.n, Math.min(s.cargo, b.stats.warehouse - b.warehouse));
      if (s.cargo <= 0) return say('Your hold is empty');
      if (n <= 0) return say('The warehouse is full');
      s.cargo -= n; b.warehouse += n;
      say(`${n} stowed in the warehouse`);
    } else if (msg.c === 'load') {
      const n = amount(msg.n, Math.min(b.warehouse, s.holdMax - s.cargo));
      if (b.warehouse <= 0) return say('The warehouse is empty');
      if (n <= 0) return say('Your hold is full');
      b.warehouse -= n; s.cargo += n;
      say(`${n} taken aboard`);
    } else if (msg.c === 'lock') {
      const n = amount(msg.n, Math.min(b.warehouse, b.stats.vault - prof.vault));
      if (b.warehouse <= 0) return say('The warehouse is empty');
      if (n <= 0) return say('The strongroom is full');
      b.warehouse -= n; prof.vault += n;
      say(`${n} locked in the strongroom, where no raider can reach it`);
    } else if (msg.c === 'unlock') {
      const n = amount(msg.n, Math.min(prof.vault, b.stats.warehouse - b.warehouse));
      if (prof.vault <= 0) return say('The strongroom is empty');
      if (n <= 0) return say('The warehouse is full');
      prof.vault -= n; b.warehouse += n;
      say(`${n} brought up from the strongroom`);
    } else if (msg.c === 'patch') {
      const to = b.stats.patch;
      if (s.wear <= 0.3 * (100 - to) / 30) return say(to < 100 ? 'Your own hands can do no more; a shipyard could' : 'She needs nothing');
      const keep = { crew: s.crew, wounded: s.wounded, cargo: s.cargo, x: s.x, y: s.y, heading: s.heading, sail: s.sail, ammo: s.ammo, hull: s.hull };
      s.refit(keep.x, keep.y, keep.heading);
      Object.assign(s, { crew: keep.crew, wounded: keep.wounded, cargo: keep.cargo, sail: keep.sail, ammo: keep.ammo, set: [keep.sail >= 1 ? 1 : 0, keep.sail >= 2 ? 1 : 0] });
      // a cove's carpenters and local hands make her whole aloft, but her hull only so far
      s.hull = Math.max(keep.hull, to);
      say(to < 100 ? 'Patched up by your own carpenters' : 'Made good on your own slipway');
    } else if (msg.c === 'build') {
      if (b.build) return say(`Your people are still at work on the ${BUILDING[b.build.id].name.toLowerCase()}`);
      const next = nextLevel(b.lv, msg.b);
      if (!next) return say(BUILDING[msg.b] ? 'That is built as far as it goes' : 'Build what?');
      if (prof.gold < next.cost) return say(`That wants ${next.cost} gold`);
      // something new needs a place inside the cove: where the captain chose, or the first that fits
      const cove = this.coveOf(b), layout = this.layoutOf(b);
      if (FOOT[msg.b] && !layout[msg.b]) {
        const pos = msg.x !== undefined ? { x: msg.x, y: msg.y, a: msg.a } : null;
        if (pos) {
          const why = cove.canPlace(layout, msg.b, pos);
          if (why) return say(why);
          b.layout[msg.b] = pos;
        }
      }
      prof.gold -= next.cost;
      b.build = { id: msg.b, to: next.n, start: Date.now(), done: Date.now() + next.mins * 60000 * this.buildScale };
      b.layout = cove.cleanLayout(b.layout, b.lv, b.build.id);
      say(`Work begins on the ${next.name.toLowerCase()}`);
      this.emit({ t: 'base', all: true, base: this.publicBase(b) });
    } else if (msg.c === 'move') {
      if (!p.inside) return say('Go ashore to lay out your shipyard');
      const layout = this.layoutOf(b);
      if (!layout[msg.b]) return say('That isn’t built yet');
      if (b.build?.id === msg.b) return say('Not while your people are at work on it');
      const pos = { x: msg.x, y: msg.y, a: msg.a };
      const why = this.coveOf(b).canPlace(layout, msg.b, pos);
      if (why) return say(why);
      b.layout[msg.b] = pos;
      this.emit({ t: 'base', all: true, base: this.publicBase(b) });
    } else if (msg.c === 'enter') {
      if (p.inside) return;
      if (s.sinking) return say('She’s going down');
      if (s.fire > 0) return say('Put the fire out first');
      if (s.lastHit && this.t - s.lastHit.t < 30) return say('Not in the middle of a fight');
      const foe = this.shipsNear(s.x, s.y, ENTER_CLEAR).find((o) => o !== s && !o.sinking && (hostile(o, s, this.t) || o.aggro?.by === s.id));
      if (foe) return say('Not with an enemy in sight: they would follow you in');
      p.inside = true;
      prof.gold = (prof.gold || 0) + Math.max(0, s.cargo || 0); s.cargo = 0;      // anything she carried as a sum, not as lots, comes home as gold
      prof.inventory.raid = null;
      p.raid = null;
      this.ships.delete(s.id);
      for (let i = this.pending.length - 1; i >= 0; i--) if (this.pending[i].ship === s) this.pending.splice(i, 1);
      this.index();
      say('You take her in through the rocks to your hidden anchorage');
    } else if (msg.c === 'exit') {
      if (!p.inside) return;
      if (!this.freeRoam) return say('Choose a voyage to put to sea (V)');
      p.inside = false;
      // Each departure starts a fresh private expedition population.
      for (const [id, other] of this.ships) if (!other.owner) this.ships.delete(id);
      this.crates.clear(); this.kegs.clear(); this.balls.length = 0; this.pending.length = 0;
      for (const [role, count] of Object.entries(this.npcCounts)) for (let i = 0; i < count; i++) this.spawnNpc(role, true);
      prof.inventory.raid = { id: `${prof.uid}-${Date.now()}`, time: this.t };
      Object.assign(s, {
        x: b.x, y: b.y, heading: b.heading, speed: 0, slip: 0, spin: 0, rudder: 0, helm: 0, sail: 0, set: [0, 0],
        anchored: false, drop: 0, cableOut: 0, anchorAt: null, bower: null, club: null, taut: 0,
      });
      for (let i = 0; i < 3; i++) {
        const a = b.heading + (i - 1) * 0.45, r = 220 + i * 160;
        const x = b.x + Math.cos(a) * r, y = b.y + Math.sin(a) * r;
        if (this.chart.dist(x, y) > 25) {
          const id = this.nextCrate++;
          this.crates.set(id, { id, x, y, value: 50, t0: this.t, source: 'Wreck', items: raidLoot('Wreck') });
        }
      }
      p.inputs.length = 0;
      this.ships.set(s.id, s);
      this.index();
      this.emit({ t: 'info', ship: s.id, x: s.x, y: s.y });
      say('Out through the rocks and back to sea');
    }
  }

  /** A raid ashore: it needs the raider still, close and afloat; the battery fires on the raider meanwhile. */
  updateRaids(dt) {
    for (const p of this.players.values()) {
      if (!p.raid) continue;
      const b = this.bases.get(p.raid.base), s = p.ship;
      const say = (text) => this.emit({ t: 'toast', to: p.id, text });
      if (!b || s.sinking || p.atBase !== b.id) {
        if (b && !s.sinking) say('Your raiding party scrambles back aboard empty-handed');
        const owner = b && this.online(b.owner);
        if (owner) this.emit({ t: 'toast', to: owner.id, text: `The raid on your shipyard was beaten off` });
        p.raid = null;
        continue;
      }
      if ((b.battery -= dt) <= 0) {
        b.battery = b.stats.every;
        // from the battery where it stands at the cove as everyone at sea sees it
        const at = markOf(this.coveOf(b), b, this.chart, this.layoutOf(b)).placed.find((q) => q.id === 'battery');
        const [gx, gy] = at ? markToWorld(b, at.x, at.y) : plotAt(b, 'battery');
        for (let g = 0; g < b.stats.guns; g++) this.fortFire({ fort: { x: gx, y: gy }, name: `${b.name}’s shipyard`, id: 'base:' + b.id }, s);
      }
      if ((p.raid.t += dt) < b.stats.raidTime) continue;
      const n = Math.min(Math.floor(b.warehouse * b.stats.raidShare), s.holdMax - s.cargo);
      b.warehouse -= n; s.cargo += n;
      b.raidedAt = Date.now();
      b.log.unshift({ at: b.raidedAt, by: p.profile.name, amount: n });
      b.log.length = Math.min(b.log.length, 10);
      p.raid = null;
      say(`Your party comes back with ${n} gold's worth of plunder`);
      const owner = this.online(b.owner);
      if (owner) this.emit({ t: 'toast', to: owner.id, text: `${p.profile.name} carried off ${n} from your warehouse` });
      this.news(`${p.profile.name} plundered ${b.name}’s shipyard`);
    }
  }

  /** Finish whatever building work is due, whether or not its captain is aboard. */
  updateBuilding() {
    const now = Date.now();
    for (const b of this.bases.values()) {
      if (!b.build || now < b.build.done) continue;
      const { id, to } = b.build, def = BUILDING[id];
      b.lv[id] = to;
      b.build = null;
      b.stats = coveStats(b.lv);
      b.log.unshift({ at: now, built: def.levels[to].name });
      b.log.length = Math.min(b.log.length, 10);
      const owner = this.online(b.owner);
      if (owner) {
        if (id === 'strongroom') owner.profile.strongroom = to;
        this.emit({ t: 'toast', to: owner.id, text: `At your shipyard: the ${def.levels[to].name.toLowerCase()} is finished` });
      }
      this.emit({ t: 'base', all: true, base: this.publicBase(b) });
    }
  }

  /** Push a port's control towards one side; announce it if it changes hands. */
  shiftPort(port, delta, by = null) {
    const before = portOwner(port.control);
    let c = clamp(port.control + delta, -100, 100);
    if (port.stronghold === 'crown') c = Math.max(60, c);
    if (port.stronghold === 'pirate') c = Math.min(-60, c);
    port.control = c;
    const after = portOwner(c);
    this.emit({ t: 'port', all: true, id: port.id, control: Math.round(c * 10) / 10 });
    if (after !== before) {
      const who = by ? ` thanks to ${by.profile.name}` : '';
      this.news(after === 'neutral' ? `${port.name} is now a free port${who}` : `${port.name} has gone over to ${FACTIONS[after].name}${who}`);
    }
  }

  // -------------------------------------------------------------------------
  // Guns
  // -------------------------------------------------------------------------
  /**
   * Fire the broadsides on these sides (-1 starboard, +1 port) that are loaded.
   * Each side is loaded on its own. aim: { range, trav } from guns.js, or null
   * to fire square out at the usual elevation.
   */
  fireBroadsides(ship, sides = [-1, 1], aim = null) {
    if (ship.sinking || ship.hull <= 0) return null;
    if (!allowedAmmo(ship.loadout.battery).includes(ship.ammo)) ship.ammo = 'round';
    // lashed in a boarding: the side against the other ship is at grips, not at the guns; the far side's guns can be
    // worked, but slowly, most of her people being across the planks
    if (ship.lashed) {
      const against = this.lashedSide(ship);
      sides = sides.filter((s) => s !== against);
      if (!sides.length) return aim ? 'That side is lashed to her: your people are fighting hand to hand' : null;
    }
    const loaded = sides.filter((s) => ship.reloadOf(s) <= 0);
    if (!loaded.length) return aim ? `The ${sides[0] > 0 ? 'port' : 'starboard'} guns are still loading` : null;
    const ready = loaded.filter((s) => ship.gunsReady(s));
    if (!ready.length) return 'No guns left on that side';
    // each gun that fires takes a ball (a chain shot, a stand of grape) from her hold; with too few, only so many fire
    let fired = 0;
    for (const side of ready) {
      const guns = ship.guns.map((along, i) => [along, i]).filter(([, i]) => ship.gunsUp[side][i]);
      const n = this.takeShot(ship, ship.ammo, guns.length);
      if (!n) continue;
      fired += n;
      ship.setReload(side, ship.reloadTime * (ship.lashed ? LASHED_RELOAD : 1));
      for (const [along, i] of guns.slice(0, n)) this.pending.push({ ship, side, along, aim, ammoKind: ship.ammo, t: i * ship.stats.volleyGap + rand(0, ship.stats.volleyJitter) });
    }
    return fired ? null : this.outOf(ship.ammo);
  }

  /** The side (+1 port, -1 starboard) of a ship lashed in a boarding that lies against the other ship; 0 if she is not lashed. */
  lashedSide(ship) {
    const b = ship.lashed && this.boardings.get(ship.lashed), o = b && (b.a === ship ? b.d : b.a);
    if (!o) return 0;
    return -(o.x - ship.x) * Math.sin(ship.heading) + (o.y - ship.y) * Math.cos(ship.heading) > 0 ? 1 : -1;
  }

  /**
   * A captain's own ship draws her shot from her hold: n of a kind are taken, or as many as are left, and how many is
   * returned. Every other ship (and a prize sailed by a scratch crew) has all the shot she wants.
   */
  takeShot(ship, kind, n) {
    const p = ship.owner && this.players.get(ship.owner);
    if (!p || p.ship !== ship) return n;
    const k = spendAmmo(p.profile.inventory, kind, n);
    if (k) ship.itemCargoWeight = cargoWeight(p.profile.inventory.cargo);
    return k;
  }
  /** Whether she has any of a kind of shot: a captain's own ship, in her hold; every other ship always has. */
  hasShot(ship, kind) {
    const p = ship.owner && this.players.get(ship.owner);
    return !p || p.ship !== ship || ammoLeft(p.profile.inventory, kind) > 0;
  }
  outOf(kind) { return `No ${AMMO[kind].name.toLowerCase()} left in the hold`; }

  /**
   * The bow and stern chasers (an upgrade): a long gun firing ahead and one astern. Laid (aim, from guns.js chaseAim),
   * only the gun at that end fires, where the captain pointed; unaimed, the gun at `end`, straight along her keel, or
   * with no end given both of them.
   */
  fireChasers(ship, aim = null, end = 0) {
    if (!ship.stats.chasers) return 'No chase guns fitted (the shipyard can fit them)';
    if (ship.reloadChase > 0 || ship.sinking) return null;
    const ammoKind = ship.ammo;      // whatever shot the broadside has loaded
    const ends = aim ? [aim.end] : end ? [end] : [1, -1];
    // the same shot as the broadside guns, from the same hold: the bow gun first if there is only one left
    const n = this.takeShot(ship, ammoKind, ends.length);
    if (!n) return this.outOf(ammoKind);
    ship.reloadChase = CHASE_RELOAD * ship.stats.chaseReload;
    this.pending.push(...ends.slice(0, n).map((e, i) => ({ ship, ammoKind, side: 0, end: e, along: chaseAlong(ship, e), aim, t: i * 0.15 })));
    return null;
  }

  /**
   * The mortar (a fitting) lobs a bomb at a point: brought within its reach, and falling wide of it. It takes a round
   * shot from her hold; the bomb bursts where it comes down (updateBalls, burst).
   */
  fireMortar(ship, at) {
    if (!ship.stats.mortar) return 'No mortar fitted (the shipwright can fit one)';
    if (!at || ship.sinking) return null;
    if (ship.lashed) return 'Your people are fighting hand to hand';
    if (ship.reloadMortar > 0) return 'The mortar is still loading';
    if (!this.takeShot(ship, 'bomb', 1)) return 'No mortar shells left in the hold';
    ship.reloadMortar = MORTAR_RELOAD * ship.stats.mortarReload;
    const aim = mortarAim(ship, at.x, at.y), d = Math.max(1, Math.hypot(aim.x - ship.x, aim.y - ship.y));
    const smoke = this.smokeAhead(ship, ship.x, ship.y, (aim.x - ship.x) / d, (aim.y - ship.y) / d);
    const off = (MORTAR_SCATTER * ship.stats.mortarScatter * aim.d + BOMB_SLOP) * ship.performance.spread * smoke, a = rand(0, TAU), r = off * Math.sqrt(Math.random());
    const L = mortarLaunch(ship, aim.x + Math.cos(a) * r, aim.y + Math.sin(a) * r);
    const b = { id: this.nextBall++, x: L.x, y: L.y, z: L.z, x0: L.x, y0: L.y, vx: L.vx, vy: L.vy, vz: L.vz, g: L.g, from: ship, ammo: AMMO.round, kind: 'round', bomb: true, power: ship.weak || 1, bombHull: ship.stats.bombHull, bombFire: ship.stats.bombFire };
    this.balls.push(b);
    this.emit({ t: 'shot', ship: ship.id, side: 0, end: 0, mortar: true, x: r1(L.x), y: r1(L.y), z: L.z, ammo: 'round', battery: 'mortar', flash: 1.4, smoke: 1.8, recoil: 0.5, g: r1(L.g), balls: [[b.id, r1(b.vx), r1(b.vy), r1(b.vz)]] });
    return null;
  }

  /**
   * A powder keg (a consumable) goes over her stern with its fuse lit. It floats where it fell, drifting a little with
   * the wind, and once armed goes off against the first hull that touches it, hers too; shot or a burst near it sets it
   * off at any time, and its fuse burns down in the end (updateKegs).
   */
  dropKeg(ship) {
    const k = STORE_USE.keg, fx = Math.cos(ship.heading), fy = Math.sin(ship.heading), back = ship.half + k.touch + 4;
    const keg = { id: this.nextKeg++, x: ship.x - fx * back, y: ship.y - fy * back, from: ship, armAt: this.t + k.arm, endAt: this.t + k.life };
    this.kegs.set(keg.id, keg);
    ship.kegCooldown = k.every;
    this.emit({ t: 'keg', id: keg.id, x: r1(keg.x), y: r1(keg.y), ship: ship.id });
    return keg;
  }

  /** The powder kegs afloat within r of (x, y). */
  kegsNear(x, y, r) {
    const out = [];
    for (const g of this.kegs.values()) if (Math.abs(g.x - x) <= r && Math.abs(g.y - y) <= r) out.push(g);
    return out;
  }

  /** Kegs within r of (x, y) go off a moment later, one after another: a burst or a ball in the water beside them. */
  setOffKegs(x, y, r) {
    for (const g of this.kegs.values()) if (!g.boom && Math.hypot(g.x - x, g.y - y) <= r) { g.boom = true; g.endAt = Math.min(g.endAt, this.t + 0.18); }
  }

  /** The kegs afloat (dropKeg): they drift, arm, and go off when touched, hit, set off or burned down. */
  updateKegs(dt) {
    const k = STORE_USE.keg;
    for (const g of [...this.kegs.values()]) {
      g.x += this.wind.x * 2 * dt; g.y += this.wind.y * 2 * dt;
      if (this.chart.dist(g.x, g.y) < 0) { this.kegs.delete(g.id); this.emit({ t: 'kegGone', id: g.id, x: r1(g.x), y: r1(g.y) }); continue; }
      let on = null;
      if (this.t >= g.armAt) {
        // a keg lets the ships of its dropper's party sail by (it does not go off under them)
        on = this.shipsNear(g.x, g.y, 60).find((s) => !s.gone && !s.sinking && !this.allied(g.from, s) && (() => {
          const fx = Math.cos(s.heading), fy = Math.sin(s.heading), dx = g.x - s.x, dy = g.y - s.y;
          return Math.abs(dx * fx + dy * fy) < s.half + k.touch && Math.abs(-dx * fy + dy * fx) < s.info.beam + k.touch;
        })()) || null;
      }
      if (!on && !g.boom) {
        // a ball skipping along the surface beside it
        for (const b of this.balls) if (!b.bomb && b.z < 4 && Math.hypot(b.x - g.x, b.y - g.y) < 6) { g.boom = true; g.endAt = this.t; if (b.from) g.by = b.from; break; }
      }
      if (on || this.t >= g.endAt) this.kegBurst(g, on);
    }
  }

  /** A keg goes off: against the hull that touched it (on), or in open water; anything near takes a share. */
  kegBurst(g, on = null) {
    this.kegs.delete(g.id);
    const from = g.by || g.from;
    this.burst({ from: from && !from.gone ? from : null, power: 1 }, g.x, g.y, on, KEG_BLOW, STORE_USE.keg.reach);
    this.emit({ t: 'hit', id: 0, x: r1(g.x), y: r1(g.y), z: 0, k: 'keg', keg: g.id, on: on ? on.id : 0, ...(on ? { ship: on.id } : {}) });
  }

  /**
   * How much worse shot fired from (x, y) the way (dx, dy) scatters for smoke: STORE_USE.smoke.scatter when it is laid
   * toward a ship in smoke (smoke pots, a consumable) within range, near enough along that line; 1 when not.
   */
  smokeAhead(from, x, y, dx, dy) {
    const sm = STORE_USE.smoke;
    for (const s of this.grid ? this.shipsNear(x, y, sm.range) : this.ships?.values() || []) {
      if (s === from || !(s.smokeLeft > 0) || s.sinking) continue;
      const ox = s.x - x, oy = s.y - y, d = Math.hypot(ox, oy);
      if (d <= sm.range && (ox * dx + oy * dy) / Math.max(1, d) > Math.cos(sm.cone)) return sm.scatter;
    }
    return 1;
  }

  /**
   * A mortar's bomb bursts at (x, y), on a ship's deck (on) or in the water or on the shore: the ship it falls on takes
   * the full blow, from above, so her armor is no help; any within BOMB_R of it a share of splinters and fire.
   */
  burst(b, x, y, on = null, blow = BOMB, reach = BOMB_R) {
    this.setOffKegs(x, y, reach);
    for (const s of this.shipsNear(x, y, reach + 40)) {
      if (s.sinking || s.gone || this.allied(b.from, s)) continue;
      const fx = Math.cos(s.heading), fy = Math.sin(s.heading), dx = x - s.x, dy = y - s.y;
      const al = dx * fx + dy * fy, ac = -dx * fy + dy * fx;
      // how far the burst is from her hull: 0 on her deck
      const d = s === on ? 0 : Math.hypot(Math.max(0, Math.abs(al) - s.half), Math.max(0, Math.abs(ac) - s.info.beam));
      if (d > reach) continue;
      const k = s === on ? 1 : 1 - d / reach, power = b.power ?? 1;
      s.hull = Math.max(0, s.hull - (s === on ? blow.direct : blow.near * k) * power * (b.bombHull ?? 1) * (s.hullScale ?? 1));
      const r = { killed: loseCrew(s, poisson((s === on ? blow.crew : blow.nearCrew * k) * power * crowd(s))), events: [] };
      if (s === on) r.events.push({ text: blow.text || 'A bomb bursts on deck!', big: true });
      if (Math.random() < (s === on ? blow.fire : blow.nearFire * k) * (b.bombFire ?? 1) * (s.stats.fireStart ?? 1) * wetDeck(s)) {
        if (s.fire <= 0) r.events.push({ text: 'Fire!', big: true });
        s.fire = Math.min(0.99, Math.max(s.fire, 0) + 0.25);
      }
      this.report(s, b.from, r);
      this.struck(s, b);
      if (s.hull <= 0) s.founder(this.env);
    }
  }

  /**
   * One gun goes off. side is -1/+1 for a broadside gun; end is +1/-1 for a
   * chase gun firing ahead or astern.
   */
  shoot(ship, side, along, end = 0, aim = null, ammoKind = ship.ammo) {
    const fx = Math.cos(ship.heading), fy = Math.sin(ship.heading);
    const legalAmmo = allowedAmmo(ship.loadout.battery);      // the chase guns fire what the broadside has loaded
    if (!legalAmmo.includes(ammoKind)) ammoKind = 'round';
    const ammo = AMMO[ammoKind], st = ship.stats;
    const gun = end ? CHASER : { power: st.power, falloff: st.falloff, speed: st.ballSpeed, range: st.range, spread: st.spread };
    // both kinds of gun are laid by guns.js: a broadside gun out to her side, a chase gun ahead or astern
    const L = end ? chaseLaunch(ship, end, ammo, aim) : launch(ship, side, along, ammo, aim);
    const dx = L.dx, dy = L.dy;                                                // the way the gun points
    const px = -dy, py = dx;                                                   // and across it
    const x = L.x, y = L.y;
    // a faster ball flies the same arc, only sooner (so the same shot lands in the same place)
    const g = GRAVITY * gun.speed * gun.speed;
    // laid guns scatter a little in elevation; unlaid ones fire anywhere in the shot's usual band
    const band = (ammo.vz[1] - ammo.vz[0]) / 2;
    const crewScatter = ship.performance.spread, scatter = gun.spread * crewScatter * this.smokeAhead(ship, x, y, dx, dy);
    const list = [];
    for (let k = 0; k < ammo.n; k++) {
      const spread = rand(-ammo.spread, ammo.spread) * scatter, out = ammo.speed * gun.speed * (gun.range || 1) * rand(1 - 0.06 * scatter, 1 + 0.06 * scatter);
      const vz = end && !aim ? ((ammo.vz[0] + ammo.vz[1]) / 2 + rand(-1, 1) * band * crewScatter) * gun.speed : L.vz + rand(-1, 1) * band * (aim ? 0.35 : 1) * gun.speed * scatter;
      const b = {
        id: this.nextBall++, x, y, z: 5.5, x0: x, y0: y,
        vx: fx * ship.speed + px * spread + dx * out, vy: fy * ship.speed + py * spread + dy * out,
        vz: Math.max(0, vz), g,
        from: ship, ammo, kind: ammoKind, power: gun.power * (ship.weak || 1), falloff: gun.falloff,   // a prize's scratch crew fires weakly
        hot: !!st.heated && ammoKind === 'round',                     // red-hot from a shot furnace
      };
      this.balls.push(b);
      list.push([b.id, r1(b.vx), r1(b.vy), r1(b.vz)]);
    }
    this.emit({ t: 'shot', ship: ship.id, side, end, x: r1(x), y: r1(y), z: 5.5, ammo: ammoKind, ...(st.heated && ammoKind === 'round' ? { hot: true } : {}), battery: end ? 'long' : baseOf(ship.loadout.battery), flash: end ? 0.9 : st.flash, smoke: end ? 0.8 : st.smoke, recoil: end ? 0.9 : st.recoil, g: r1(g), balls: list });
  }

  /** Who a ship is fighting, if anyone near enough for small arms: she fired on them, or they on her, lately. */
  foeOf(s) {
    const reach = Math.max(MUSKET_RANGE * (s.stats.musketRange ?? 1), SWIVEL_RANGE * (s.stats.swivelRange ?? 1));
    let best = null, bd = reach;
    for (const o of this.shipsNear(s.x, s.y, reach)) {
      if (o === s || o.sinking || o.gone || (s.lashed && s.lashed === o.lashed)) continue;   // the two lashed together fight it out in the boarding itself
      const fighting = (s.aggro?.by === o.id && this.t - s.aggro.t < FIGHT_MEMORY) || (o.aggro?.by === s.id && this.t - o.aggro.t < FIGHT_MEMORY);
      if (!fighting) continue;
      const d = Math.hypot(o.x - s.x, o.y - s.y);
      if (d < bd) { bd = d; best = o; }
    }
    return best && { foe: best, d: bd };
  }

  /** Swivel guns and marines' muskets (upgrades) fire on their own at close range, into the enemy's crew. */
  smallArms(dt) {
    for (const s of this.ships.values()) {
      const st = s.stats;
      if ((!st.swivels && !st.marines) || s.sinking) continue;
      s.swivelT -= dt; s.musketT -= dt;
      if (s.swivelT > 0 && s.musketT > 0) continue;
      const f = this.foeOf(s);
      if (!f) continue;
      const { foe, d } = f;
      const hid = foe.smokeLeft > 0 ? 1 / STORE_USE.smoke.scatter : 1;      // firing blind into her smoke
      const volley = (n, text, puffs, kind) => {
        this.emit({ t: 'volley', ship: s.id, at: foe.id, n: puffs, kind, x: r1(s.x), y: r1(s.y) });
        const k = loseCrew(foe, n);
        if (k) { this.report(foe, s, { killed: k, events: [{ text }] }); this.struck(foe, { from: s }); }
      };
      // a swivel volley takes a charge of swivel shot from her hold, and nothing else; with none, the swivels are silent
      const swivelReach = SWIVEL_RANGE * st.swivelRange;
      if (st.swivels && d < swivelReach && s.swivelT <= 0) {
        s.swivelT = 3 * st.swivelTime / s.hands;
        if (this.takeShot(s, 'swivel', 1)) volley(poisson((1.2 * smoothstep(swivelReach, 20, d) + 0.5) * st.swivelHits * crowd(foe) * hid), 'Swivels sweep the deck', 3, 'swivels');
      }
      if (st.marines && d < MUSKET_RANGE * st.musketRange && s.musketT <= 0) {
        s.musketT = 2.5 * st.musketTime;
        volley(poisson(0.7 * s.crewFrac * st.musketHits * crowd(foe) * hid), 'Marines’ musketry', 5, 'muskets');
      }
    }
  }

  /** A fort fires on a hostile ship in range, leading her. spread: how far off the balls may fall, in art px. */
  fortFire(port, target, spread = 10) {
    const z0 = 9, sp = 170;
    // the gunners judge her way by eye, and often wrongly, and the farther she is the worse they guess the range
    const lead = rand(0.3, 1.3);
    let tx = target.x, ty = target.y;
    for (let i = 0; i < 2; i++) {
      const T = Math.hypot(tx - port.fort.x, ty - port.fort.y) / sp;
      tx = target.x + Math.cos(target.heading) * target.speed * T * lead;
      ty = target.y + Math.sin(target.heading) * target.speed * T * lead;
    }
    const D = Math.hypot(tx - port.fort.x, ty - port.fort.y) || 1;
    const ux = (tx - port.fort.x) / D, uy = (ty - port.fort.y) / D;
    const over = rand(-1, 1) * D * 0.1;       // the salvo falls short or over together
    tx += ux * over; ty += uy * over;
    spread *= 1.8;
    const list = [];
    for (let k = 0; k < 2; k++) {
      const ax = tx + rand(-spread, spread), ay = ty + rand(-spread, spread);
      const d = Math.hypot(ax - port.fort.x, ay - port.fort.y), T = d / sp;
      const b = {
        id: this.nextBall++, x: port.fort.x, y: port.fort.y, z: z0, x0: port.fort.x, y0: port.fort.y,
        vx: (ax - port.fort.x) / T, vy: (ay - port.fort.y) / T, vz: (4 - z0) / T + 0.5 * GRAVITY * T,
        from: null, fort: port, ammo: AMMO.round, kind: 'round', power: FORT_POWER,
      };
      this.balls.push(b);
      list.push([b.id, r1(b.vx), r1(b.vy), r1(b.vz)]);
    }
    this.emit({ t: 'shot', ship: 0, side: 0, x: r1(port.fort.x), y: r1(port.fort.y), z: z0, ammo: 'round', balls: list });
    if (target.owner && !target.warned?.[port.id]) {
      (target.warned ||= {})[port.id] = true;
      this.emit({ t: 'toast', to: target.owner, text: port.warn || `The fort at ${port.name} opens fire!` });
    }
  }

  /** Whether a ship is in a fight with another captain's (see struck()). */
  engaged(s) { return (s.engagedUntil || 0) > this.t; }

  /**
   * Whether two ships sail for captains of one party, or are their prizes (a party: server/parties.js, set on the
   * player as they join a voyage). They can't harm each other: shot passes them by, bursts and kegs spare them, and
   * running into each other does no harm.
   */
  allied(a, b) {
    if (!a || !b || a === b) return false;
    const party = (s) => this.players.get(s.prizeOf ?? s.owner)?.party ?? null;
    const pa = party(a);
    return pa !== null && pa === party(b);
  }

  /** A ball struck a ship: who fired it matters for retaliation, outlawry and the kill. */
  struck(target, b) {
    const from = b.from;
    if (from && from !== target) {      // not her own keg come back on her
      target.lastHit = { by: from.id, t: this.t };
      // a ball gone astray from a ship on her own side (an escort firing past her charge or her consort): no grudge, and
      // no outlawry, for neither is a captain's
      if (!from.owner && !from.prizeOf && !target.owner && !target.prizeOf && !hostile(from, target, this.t) && !hostile(target, from, this.t)) return;
      target.aggro = { by: from.id, t: this.t };
      // captain against captain: both are in a fight now, and neither may slip away while it is on (src/sim/voyage.js)
      if (from.owner && target.owner && from !== target) from.engagedUntil = target.engagedUntil = this.t + ENGAGE_TIME;
      // a Crown captain who fires on merchantmen or the Crown's own ships (on a voyage, its garrison's navy) is a pirate
      // in all but name
      if (from.faction === 'crown' && (target.faction === 'trade' || (target.faction === 'garrison' && target.ai?.quarry !== from.id) || (target.faction === 'crown' && !isOutlaw(target, this.t)))) this.outlaw(from);
      if (target.faction === 'garrison') this.provoke(from);
    }
  }

  /**
   * A captain has fired on the garrison (a warship, a fort, a place ashore) or landed a party: from now till the voyage
   * ends its ships and forts fire on her, even in the beginner boat (src/sim/factions.js spared). She is told, once.
   */
  provoke(s) {
    if (!s?.owner || s.provoked) return;
    const was = spared(s);
    s.provoked = true;
    if (was && this.map) this.emit({ t: 'toast', to: s.owner, text: 'You have fired on the garrison: its warships and forts will fire on you for the rest of the voyage' });
  }

  /**
   * A Crown captain caught at piracy: an outlaw for OUTLAW_TIME, or on a voyage till it ends, treated as a pirate by the
   * Crown's ships and forts (src/sim/factions.js isOutlaw).
   */
  outlaw(s) {
    if (s.faction !== 'crown') return;
    if (!isOutlaw(s, this.t) && s.owner) this.emit({ t: 'toast', to: s.owner, text: this.map ? 'Piracy! You are an outlaw for the rest of this voyage: the navy and the forts will fire on you' : 'Piracy! The Crown has declared you an outlaw' });
    s.outlawUntil = this.map ? OUTLAW_VOYAGE : this.t + OUTLAW_TIME;
  }

  updateBalls(dt) {
    for (let i = this.balls.length - 1; i >= 0; i--) {
      const b = this.balls[i];
      b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt; b.vz -= (b.g ?? GRAVITY) * dt;
      let hit = null;
      if (b.bomb) {
        // a bomb comes down from on high: onto a deck, the shore or the water, and bursts there
        if (b.z < 9) {
          const on = this.shipsNear(b.x, b.y, 40).find((s) => !s.gone && !s.sinking && s !== b.from && !this.allied(b.from, s) && b.z < Math.max(...s.info.rail.map((r) => r[2])) + 2 - s.sunk && (() => {
            const fx = Math.cos(s.heading), fy = Math.sin(s.heading), dx = b.x - s.x, dy = b.y - s.y;
            return Math.abs(dx * fx + dy * fy) < s.half - 1 && Math.abs(-dx * fy + dy * fx) < s.info.beam - 0.5;
          })());
          // on a fort (a voyage's), it bursts on its walls as BOMB.walls balls would (more with a heavier charge)
          const site = !on && this.hitSite ? this.hitSite({ ...b, power: (b.power ?? 1) * BOMB.walls * (b.bombHull ?? 1) }) : null;
          const land = !on && (site || this.chart.dist(b.x, b.y) < 0 || this.cays.near(b.x, b.y).some((o) => Math.hypot(b.x - o.x, b.y - o.y) < o.r * 0.95));
          if (on || land || b.z <= 0) {
            // bursting just outside a fort's walls, it still shakes them: half as hard
            if (!on && !site && this.hitSite) this.hitSite({ ...b, power: (b.power ?? 1) * BOMB.nearWalls * (b.bombHull ?? 1) }, BOMB_R);
            this.burst(b, b.x, b.y, on);
            this.emit({ t: 'hit', id: b.id, x: r1(b.x), y: r1(b.y), z: r1(Math.max(0, b.z)), k: 'bomb', on: on ? on.id : 0, ...(on ? { ship: on.id } : {}) });
            this.balls.splice(i, 1);
          }
        }
        continue;
      }
      for (const s of this.shipsNear(b.x, b.y, 40)) {
        if (s === b.from || s.gone || this.allied(b.from, s)) continue;      // a party's shot flies past its own
        const fx = Math.cos(s.heading), fy = Math.sin(s.heading);
        const dx = b.x - s.x, dy = b.y - s.y;
        const al = dx * fx + dy * fy, ac = -dx * fy + dy * fx;     // along the ship, and across it
        // the height of her rail here: the poop and forecastle stand higher than the waist
        const rail = s.info.rail.find((r) => al >= r[0] && al < r[1]) || s.info.rail[s.info.rail.length - 1];
        const top = rail[2] - s.sunk;
        const sp = Math.hypot(b.vx, b.vy) || 1;
        const imp = {
          al, ac, z: b.z, top, dist: Math.hypot(b.x - b.x0, b.y - b.y0), dirAl: (b.vx * fx + b.vy * fy) / sp,
          u: al * 31 / s.half, power: b.power, falloff: b.falloff, heated: b.hot ? HEAT_FIRE * (b.from?.stats?.heatFire ?? 1) : 1,
        };
        const aboard = Math.abs(al) < s.half - 1 && Math.abs(ac) < s.info.beam - 0.5;
        if (aboard && b.z >= top && b.z < top + 4 && b.swept !== s) {
          // skimming across the deck at head height: it carries on, but not through everyone
          b.swept = s;
          const n = loseCrew(s, poisson(b.ammo.sweep * 0.21 * energy(imp.dist, imp.falloff ?? 1) * (imp.power ?? 1) * crowd(s)));
          if (n) { this.report(s, b.from, { killed: n, events: [] }); this.struck(s, b); }
        }
        if (aboard && b.z < top) {
          this.report(s, b.from, resolveHull(s, b.ammo, imp));
          this.struck(s, b);
          if (s.hull <= 0) s.founder(this.env);
          hit = { k: 'hull', ship: s.id };
        } else if (b.z >= top && b.z < s.info.masthead * 0.6 - s.sunk && Math.abs(ac) < s.info.beam + 3.3) {
          const rig = s.rigs.find((r) => !r.felled && ((r.kind === 'square' && Math.abs(al - r.along) < 7)
            || (r.kind === 'foreaft' && al < r.along - 2 && al > r.along - r.reach * 0.9 && Math.abs(ac) < 6)));
          if (rig) {
            const r = resolveRig(s, rig, b.ammo, imp);
            if (r.felled) this.emit({ t: 'fell', ship: s.id, mast: r.felled, side: s.wreck.side, x: s.x, y: s.y });
            this.report(s, b.from, r);
            this.struck(s, b);
            hit = { k: 'rig', ship: s.id };
          }
        }
        if (hit) break;
      }
      if (!hit && this.hitSite) hit = this.hitSite(b);     // a voyage's forts take the shot on their walls
      // the rough country and its trees stop a low ball over the land; the ground before a fort's walls or a village's
      // houses is clear, and there it flies on until it comes down
      if (!hit && (b.z <= 0 || (b.z < 9 && !this.clearedGround?.(b)))) {
        if (this.chart.dist(b.x, b.y) < 0) hit = { k: 'land' };
        else if (this.cays.near(b.x, b.y).some((o) => Math.hypot(b.x - o.x, b.y - o.y) < o.r * 0.95)) hit = { k: 'land' };
      }
      if (!hit && b.z <= 0) { hit = { k: 'water' }; if (b.from) this.acrossBows(b); }
      // a ball that flew off the edge of anything that matters is forgotten
      if (!hit && Math.hypot(b.x - b.x0, b.y - b.y0) > 900) { this.balls.splice(i, 1); continue; }
      if (hit) {
        this.emit({ t: 'hit', id: b.id, x: r1(b.x), y: r1(b.y), z: r1(b.z), ...hit });
        this.balls.splice(i, 1);
      }
    }
  }

  /** A ball splashing close to a merchantman is a shot across her bows: she knows who means her harm, hit or not. */
  acrossBows(b) {
    for (const s of this.shipsNear(b.x, b.y, WARNING_SHOT)) {
      if (s === b.from || s.ai?.role !== 'trader' || s.sinking || Math.hypot(s.x - b.x, s.y - b.y) > WARNING_SHOT) continue;
      if (!s.aggro || s.aggro.by !== b.from.id) s.aggro = { by: b.from.id, t: this.t };
    }
  }

  /** The fire reaches the powder. */
  explode(ship) {
    ship.exploded = true;
    ship.fire = 0; ship.hull = 0;
    loseCrew(ship, Math.round(ship.crew * 0.6));
    for (const m of ship.mastNames) if (!ship.felled[m]) fell(ship, m, Math.random() < 0.5 ? -1 : 1);
    ship.wreck = null;
    this.emit({ t: 'boom', ship: ship.id, x: ship.x, y: ship.y });
    this.feed(ship, null, 'The magazine went up!', true);
    ship.founder(this.env);
  }

  /** She's going down: her cargo floats free, and whoever sank her gets the credit. */
  onSinking(ship) {
    ship.sunkTime = this.t;
    const owner = ship.owner && this.players.get(ship.owner);
    // what was in a captain's hold goes down with her, lot by lot as it lay (coin and part-spent shot as they were)
    if (owner && owner.ship === ship) syncLayout(owner.profile.inventory, ship);
    // and her guns and fittings with it (fittedLots): what she was fitted with is lost to her captain, and found by whoever searches
    const hold = owner && owner.ship === ship ? [...(owner.profile.inventory.layout?.cargo || []).filter(Boolean), ...fittedLots(ship.loadout)] : null;
    if (owner) beginLoss(owner);
    // everything she carried floats up in one to three crates where she went down (src/sim/plunder.js), for whoever
    // searches them: a captain's hold, what one left adrift carried (src/sim/voyage.js), or an NPC's hold, a share of
    // her coin lost with her
    const theirs = ship.owner || ship.adrift;
    if (!ship.wrecked) {
      ship.wrecked = true;
      let lots;
      if (hold) lots = hold.map((e) => turnEntry(e, false));
      else if (ship.adrift) lots = [...(ship.adrift.lots || entriesOf(ship.adrift.goods)), ...goldEntries(ship.cargo)];
      else if (theirs) lots = goldEntries(ship.cargo);
      else lots = loseCoin([...lotsIn(holdOf(ship)), ...goldEntries(ship.cargo)], SUNK_LOSS);
      ship.cargo = 0;
      if (ship.hold) { ship.hold.items = {}; ship.hold.box = { size: 10, layout: [] }; }
      const crates = dropCrates(this, ship.x, ship.y, lots, sourceOf(ship), crateCount(ship), true);
      // sunk under her boarder (src/sim/boarding.js): her crates are the boarder's alone to search for a while
      const c = ship.claimFor;
      if (c && (c.until == null || c.until >= this.t)) for (const k of crates) k.claim = { uid: c.uid, name: c.name, until: this.t + CLAIM_TIME };
    }
    const killer = ship.lastHit && this.t - ship.lastHit.t < 60 ? this.ships.get(ship.lastHit.by) : null;
    if (!killer || killer === ship) return;
    this.feed(ship, killer, `The ${ship.name} is sinking!`, true);
    // only captains move the ports: the NPCs' own fights leave the balance where it is
    const near = this.nearestPort(ship.x, ship.y);
    const close = near && Math.hypot(near.x - ship.x, near.y - ship.y) < 9000 ? near : null;
    const kp = killer.owner && this.players.get(killer.owner);
    // (on a voyage the bounty and standing go by src/sim/sides.js: Voyage.onSinking)
    if (this.map) {
      if (ship.owner || killer.owner) this.news(`The ${killer.name} sank the ${ship.name}`);
      return;
    }
    if (killer.faction === 'crown' && (ship.faction === 'pirate' || isOutlaw(ship, this.t))) {
      if (kp) {
        const bounty = ship.owner ? 150 : 80;
        kp.profile.gold += bounty; kp.profile.standing.crown += 5;
        this.emit({ t: 'toast', to: kp.id, text: `The Crown pays a bounty of ${bounty} gold` });
      }
      if (close && kp) this.shiftPort(close, 3, kp);
    } else if (killer.faction === 'pirate' && ship.faction !== 'pirate') {
      if (kp) kp.profile.standing.pirate += 5;
      if (close && kp) this.shiftPort(close, -3, kp);
    }
    if (ship.owner || killer.owner) {
      const where = close ? ` off ${close.name}` : '';
      this.news(`The ${killer.name} sank the ${ship.name}${where}`);
    }
  }

  /**
   * A crate to be searched where something was left: goods (a bag, item -> lots), and plunder worth `value` in piles of
   * coin. It lies where it is, this.wreckLife seconds, or till it is emptied. Nothing in it, no crate.
   */
  wreckAt(x, y, items, value, source = 'Cargo') {
    return dropCrates(this, x, y, [...entriesOf(cleanBag(items)), ...goldEntries(value)], source, 1)[0] || null;
  }

  /**
   * What a captain would take from or leave in, by the id the ledger gives it: a crate adrift, or (a negative id) the
   * hold of a ship alongside that has struck, or is her prize. { c, why }: why it cannot be worked at now, if it cannot.
   */
  lootSource(p, id) {
    if (id < 0) {
      const s = this.ships.get(-id), why = holdBlocked(p, s);
      return { c: why ? null : holdOf(s), why };
    }
    const c = this.crates.get(id);
    return { c, why: lootBlocked(p, c, this.t) };
  }

  /**
   * The crate a captain's things thrown over the side go into: her own jetsam still within reach, or a new one floating
   * beside her. Like loot adrift, anyone may search it and take what is in it (she knows what she threw in); it drifts,
   * and sinks after a while, or once emptied.
   */
  jetsamFor(p) {
    const s = p.ship, uid = p.profile.uid;
    for (const c of this.crates.values()) if (c.jetsam === uid && c.items && Math.hypot(c.x - s.x, c.y - s.y) <= LOOT_REACH) return c;
    const a = s.heading + Math.PI / 2, off = 18 + Math.random() * 6;
    const c = { id: this.nextCrate++, x: s.x + Math.cos(a) * off, y: s.y + Math.sin(a) * off, value: 0, t0: this.t, source: 'Jetsam', items: {}, jetsam: uid, searched: [uid] };
    this.crates.set(c.id, c);
    return c;
  }

  /** Start or stop heaving the cargo over the side, to lighten her and run. Returns what the crew says. */
  toggleJettison(s) {
    const cells = this.players.get(s.owner)?.profile.inventory.layout?.cargo;
    if (s.jettison) { s.jettison = false; this.dropDumped(s); return cells ? `Belay that: ${cells.filter(Boolean).length} lots left in the hold` : `Belay that: ${Math.round(s.cargo)} left in the hold`; }
    if (cells ? !cells.some(Boolean) : s.cargo < 1) return 'The hold is empty';
    s.jettison = true; s.dumpClock = 0.6;
    return 'All hands: heave the cargo over the side!';
  }

  /** What has gone over the side since the last crate, set floating in her wake. */
  dropDumped(s) {
    const value = Math.round(s.dumped), lots = s.dumpLots || [];
    s.dumped = 0; s.dumpLots = []; s.dumpClock = 1.2;
    if (value < 1 && !lots.length) return;
    const back = s.half + 6, side = (Math.random() - 0.5) * 10;
    const fx = Math.cos(s.heading), fy = Math.sin(s.heading);
    const all = [...lots, ...goldEntries(value)];
    const c = { id: this.nextCrate++, x: s.x - fx * back - fy * side, y: s.y - fy * back + fx * side, t0: this.t, by: s.id, source: 'Cargo', items: bagOf(all), box: boxOf(all) };
    this.crates.set(c.id, c);
  }

  /** Ships heaving cargo over the side: a full hold goes in JETTISON_TIME, a crate bobbing astern every second or so. */
  updateJettison(dt) {
    for (const s of this.ships.values()) {
      if (!s.jettison) continue;
      if (s.sinking) { s.jettison = false; s.dumped = 0; s.dumpLots = []; continue; }
      const inv = this.players.get(s.owner)?.profile.inventory;
      if (inv) {
        // a captain's people heave her hold over a lot at a time, the heaviest first, a full hold in JETTISON_TIME
        s.dumpLeft = (s.dumpLeft || 0) - dt; s.dumpClock -= dt;
        const cells = inv.layout.cargo;
        if (s.dumpLeft <= 0) {
          const i = cells.reduce((b, e, k) => (e && (b < 0 || cargoWeight({ [entryId(e)]: 1 }) > cargoWeight({ [entryId(cells[b])]: 1 })) ? k : b), -1);
          if (i >= 0) {
            const e = cells[i]; cells[i] = null; add(inv.cargo, entryId(e), -1);
            (s.dumpLots ||= []).push(turnEntry(e, false));
            s.dumpLeft = JETTISON_TIME / Math.max(4, s.holdMax / 2);
          }
          if (!cells.some(Boolean)) {
            s.jettison = false; this.dropDumped(s);
            this.emit({ t: 'toast', to: s.owner, text: 'The hold is empty: she sails light' });
            continue;
          }
        }
        if (s.dumpClock <= 0) this.dropDumped(s);
        continue;
      }
      const n = Math.min(s.cargo, s.holdMax / JETTISON_TIME * dt);
      s.cargo -= n; s.dumped += n;
      s.dumpClock -= dt;
      if (s.cargo < 0.5) {
        s.dumped += s.cargo; s.cargo = 0; s.jettison = false;
        this.dropDumped(s);
        if (s.owner) this.emit({ t: 'toast', to: s.owner, text: 'The hold is empty: she sails light' });
      } else if (s.dumpClock <= 0) this.dropDumped(s);
    }
  }

  /** A merchantman gives up to `by`: she heaves to, and whoever comes alongside may plunder her. */
  strike(ship, by) {
    ship.ai.struck = { t: this.t, seen: this.t, by: by.id, stripped: 0, took: {} };
    ship.sail = 0;
    if (by.owner) {
      const what = !holdEmpty(ship) ? 'Come alongside and heave to, and open her hold (I)' : 'Her hold is empty';
      this.emit({ t: 'feed', to: by.owner, us: false, text: `The ${ship.name} strikes her colors! ${what}`, big: true, n: 0 });
    }
  }

  /**
   * Struck merchantmen. A captain hove to alongside opens her hold in the ledger and drags across what she wants
   * (World.lootSource); while she lies there the merchantman stays struck. An NPC pirate alongside has her people
   * carry it across a lot at a time. Once her hold is empty she is stripped, and makes sail again.
   */
  updatePrizes(dt) {
    for (const s of this.ships.values()) {
      const st = s.ai?.struck;
      if (!st || s.sinking || st.stripped || s.held) continue;   // held: boarded, and the fight settles it (src/sim/boarding.js)
      if (holdEmpty(s)) { st.stripped = this.t; continue; }
      for (const o of this.shipsNear(s.x, s.y, LOOT_REACH + s.half)) {
        if (o === s || o.sinking) continue;
        const d = Math.hypot(o.x - s.x, o.y - s.y);
        if (o.owner) {
          if (d <= LOOT_REACH + s.half && Math.abs(o.speed) <= LOOT_SPEED) {
            st.seen = this.t;
            if (!st.took[o.id]) { st.took[o.id] = 1; this.emit({ t: 'toast', to: o.owner, text: `Alongside the ${s.name}: open her hold (I) and take what you want` }); }
          }
          continue;
        }
        if (o.faction !== 'pirate' || d > PRIZE_RANGE || o.speed > 35) continue;
        st.seen = this.t;
        if (o.cargo >= o.holdMax) continue;
        // a pirate's people carry it across: her wealth as it stands, or lot by lot once her hold has been opened
        if (!s.hold) { const n = Math.min(s.cargo, o.holdMax - o.cargo, PRIZE_RATE * dt); s.cargo -= n; o.cargo += n; }
        else if ((st.clock = (st.clock || 0) - dt) <= 0) { st.clock = 1; takeOneLot(s, o); }
        break;
      }
    }
  }

  updateCrates(dt) {
    for (const c of this.crates.values()) {
      // a wreck lies where she went down; anything else afloat drifts with the wind, unless held alongside by a ship hove
      // to within reach (her crew have a line on it), so it does not drift off mid-search
      const held = c.wreck || (c.items && this.shipsNear(c.x, c.y, LOOT_REACH).some((s) => !s.sinking && Math.abs(s.speed) <= LOOT_SPEED && Math.hypot(s.x - c.x, s.y - c.y) <= LOOT_REACH));
      if (!held) { c.x += this.wind.x * 2 * dt; c.y += this.wind.y * 2 * dt; }
      if (this.t - c.t0 > (c.wreck ? this.wreckLife : CRATE_LIFE) || this.chart.dist(c.x, c.y) < 0) { this.crates.delete(c.id); continue; }
      // plunder counted in gold (an old save's, or one made that way) is coin in the crate, like the rest
      if (c.value >= 1 || !c.items) {
        const lots = [...(c.items ? lotsIn(c) : []), ...goldEntries(c.value)];
        c.items = bagOf(lots); c.box = boxOf(lots); c.value = 0;
      }
      if (!Object.keys(c.items).length && !c.wreck) this.crates.delete(c.id);      // emptied adrift: gone (a wreck's crate stays, picked clean)
    }
  }

  updateForts(dt) {
    for (const port of this.ports) {
      const owner = portOwner(port.control);
      if (owner === 'neutral') continue;
      port.fortClock -= dt;
      if (port.fortClock > 0) continue;
      port.fortClock = 3.5;
      let best = null, bd = FORT_RANGE;
      for (const s of this.shipsNear(port.fort.x, port.fort.y, FORT_RANGE)) {
        const d = Math.hypot(s.x - port.fort.x, s.y - port.fort.y);
        if (d < bd && fortHostile(owner, s, this.t)) { bd = d; best = s; }
      }
      if (best) this.fortFire(port, best);
    }
  }

  /** Hulls never pass through each other, and a hard blow does harm (src/sim/collide.js). */
  collisions() {
    collide(this.ships.values(), (x, y, r) => this.shipsNear(x, y, r), this.t, this.contacts, (ev) => this.emit(ev),
      (s, by, pts, part, other, close, ironRam) => this.rammed(s, by, pts, part, close, other, ironRam),
      (s) => { if (!s.sinking) ground(s, this.env); },
      // two ships lashed together for boarding lie where the boarding puts them (src/sim/boarding.js)
      (a, b) => this.boardings.size > 0 && [...this.boardings.values()].some((x) => (x.a === a && x.d === b) || (x.a === b && x.d === a)));
  }

  /**
   * She took a blow from another hull: by is the ship that ran into her, if it was the other, and ironRam whether it was
   * the iron ram on her bow that struck.
   */
  rammed(s, by, pts, part, close, other, ironRam = false) {
    // a captain's prizes keep station on her: they bump, but they don't hole each other
    const fleet = (x) => x.prizeOf ?? x.owner;
    if ((s.prizeOf || other.prizeOf) && fleet(s) === fleet(other)) return;
    // nor do the ships of one party
    if (this.allied(s, other)) return;
    // NPCs jostling in a convoy or a harbour mouth knock each other about, but don't wreck the traffic
    if (!s.owner && !other.owner && other.ai?.target !== s.id && s.ai?.target !== other.id) pts *= 0.25;
    const r = blowHarm(s, pts, part);
    // deliberately running into her is an attack: she fights back, and the Crown takes note. NPCs jostling don't start a war,
    // and a captain's first light bump is taken for a mishap (see bumpExcused)
    const attack = by && pts > 1.5 && (by.owner || by.ai?.target === s.id);
    const mishap = attack && by.owner && this.bumpExcused(s, by, pts, ironRam);
    if (r.text) {
      // by is null when she did the ramming: her own bow is only news if it was badly hurt
      if (s.owner && (by || pts > 5)) this.emit({ t: 'feed', to: s.owner, us: true, text: by ? `${r.text}: the ${by.name} ran into us` : 'Our bow is stove in by the blow', big: pts > 8, n: r.killed });
      if (by?.owner && !mishap) this.emit({ t: 'feed', to: by.owner, us: false, text: `Rammed the ${s.name}! ${pts > 8 ? 'Her side caves in' : 'Planking stove in'}`, big: pts > 8, n: r.killed });
    }
    if (mishap) {
      const b = by.bumps.get(s.id);
      if (!b.warned) this.emit({ t: 'toast', to: by.owner, text: `You ran into the ${s.name}. Do it again and she'll take it as an attack` });
      b.warned = true;
    } else if (attack) this.struck(s, { from: by });
  }

  /**
   * A captain who runs into a ship by mistake: the first light blow she gives a ship isn't taken as an attack (no grudge,
   * no fight to hold her, no outlawry), though the harm is done all the same. The blows of the one meeting (a bounce and a
   * second knock within BUMP_MEETING) count as one mishap, as long as together they stay light. Another meeting within
   * BUMP_MEMORY is an attack, and so is a heavy blow, a blow of an iron ram, and any blow between ships already fighting.
   */
  bumpExcused(s, by, pts, ironRam) {
    if (ironRam || pts > BUMP_LIGHT) return false;
    const fighting = (x, y) => x.aggro?.by === y.id && this.t - x.aggro.t < FIGHT_MEMORY;
    if (fighting(s, by) || fighting(by, s) || (s.ai?.target === by.id && s.ai.hunting)) return false;
    const bumps = (by.bumps ||= new Map());
    for (const [id, b] of bumps) if (this.t - b.t > BUMP_MEMORY) bumps.delete(id);
    const b = bumps.get(s.id);
    if (!b) { bumps.set(s.id, { t: this.t, at: this.t, pts, warned: false }); return true; }
    if (this.t - b.at > BUMP_MEETING || b.pts + pts > BUMP_LIGHT) return false;
    b.t = this.t; b.pts += pts;
    return true;
  }

  // -------------------------------------------------------------------------
  // The step
  // -------------------------------------------------------------------------
  tick() {
    const dt = DT;
    this.t += dt;
    windAt(this.t, this.wind, this.windShift);
    this.takeInputs();
    for (const s of this.ships.values()) if (s.ai) think(s, this, this.env);
    for (const p of this.players.values()) p.ship.itemCargoWeight = cargoWeight(p.profile.inventory.cargo);
    for (const s of this.ships.values()) s.step(dt, this.env);
    updateBoarding(this, dt);
    updateFleet(this, dt);
    this.index();
    this.collisions();

    for (let i = this.pending.length - 1; i >= 0; i--) {
      const p = this.pending[i];
      if ((p.t -= dt) <= 0) { if (!p.ship.sinking) this.shoot(p.ship, p.side, p.along, p.end, p.aim, p.ammoKind); this.pending.splice(i, 1); }
    }
    this.updateBalls(dt);
    this.smallArms(dt);
    this.updateJettison(dt);
    this.updatePrizes(dt);
    this.updateCrates(dt);
    this.updateKegs(dt);
    this.updateSearches(dt);
    this.updateForts(dt);

    for (const p of this.players.values()) {
      const s = p.ship;
      if (p.inside) {
        s.repairCooldown = Math.max(0, (s.repairCooldown || 0) - dt);
        s.mendCooldown = Math.max(0, (s.mendCooldown || 0) - dt);
        s.boostLeft = 0; s.grogLeft = 0; s.smokeLeft = 0; s.douseLeft = 0; s.tallowLeft = 0;
        const b = this.bases.get(p.profile.base);
        p.atPort = null; p.atBase = b ? b.id : null;
        if (b) b.lastSeen = Date.now();
        else p.inside = false, this.ships.set(s.id, s);
        continue;
      }
      if (p.voyage?.done) continue;
      if (s.sinking) {
        p.atPort = null; p.atBase = null;
        if (!p.profile.fleet.pendingLoss) beginLoss(p);
        p.profile.fleet.pendingLoss.elapsed += dt;
        if (p.profile.fleet.pendingLoss.elapsed > 7) this.lost(p);
        continue;
      }
      const port = this.nearestPort(s.x, s.y);
      const near = port && Math.hypot(port.x - s.x, port.y - s.y) < PORT_RADIUS && s.speed < 14;
      p.atPort = near && welcome(portOwner(port.control), s.faction, isOutlaw(s, this.t)) ? port.id : null;
      if (p.atPort) p.profile.port = p.atPort;
      const b = s.speed < 14 ? this.baseNear(s.x, s.y, BASE_RADIUS) : null;
      p.atBase = b ? b.id : null;
      if (b && b.owner === p.profile.uid) b.lastSeen = Date.now();
    }
    this.updateRaids(dt);
    if ((this.buildClock -= dt) <= 0) { this.buildClock = 1; this.updateBuilding(); }
    for (const [id, s] of this.ships) {
      if (s.ai && (s.gone || (s.sinking && this.t - s.sunkTime > 30) || (s.ai.arrived && this.letGo(s)))) this.ships.delete(id);
    }
    if ((this.spawnClock -= dt) <= 0) { this.spawnClock = 2; this.restock(); }
  }

  /** A ship nobody sails has got where she was bound: whether she is let go now (a voyage keeps those a captain can see). */
  letGo(ship) { return true; }

  /** Port control to save between runs. */
  save() {
    return {
      ports: Object.fromEntries(this.ports.map((p) => [p.id, Math.round(p.control * 10) / 10])),
      bases: [...this.bases.values()].map(({ id, site, slot, x, y, region, owner, name, faction, warehouse, raidedAt, lastSeen, log, lv, build, layout }) => {
        const [lon, lat] = unproject(x, y).map((v) => Math.round(v * 1e5) / 1e5);
        return { id, site, slot, lon, lat, region, owner, name, faction, warehouse, raidedAt, lastSeen, log, lv, build, layout };
      }),
    };
  }

  /** Every base as everyone may know it. */
  baseList() { return [...this.bases.values()].map((b) => this.publicBase(b)); }

  /** How many captains have bases in each region, for the region picker. */
  regionCounts() {
    const n = Object.fromEntries(REGIONS.map((r) => [r.id, 0]));
    const now = Date.now();
    for (const b of this.bases.values()) if (now - b.lastSeen < BASE_ACTIVE) n[b.region]++;
    return REGIONS.map((r) => ({ id: r.id, name: r.name, blurb: r.blurb, x: r1(r.x), y: r1(r.y), captains: n[r.id] }));
  }

  /** For the opening chart, before anyone joins: where captains live and who holds each port. No names. */
  openingInfo() {
    const now = Date.now(), coves = [];
    for (const b of this.bases.values()) if (now - b.lastSeen < BASE_ACTIVE || this.online(b.owner)) coves.push({ x: r1(b.x), y: r1(b.y), f: b.faction });
    return { coves, ports: Object.fromEntries(this.ports.map((p) => [p.id, Math.round(p.control)])) };
  }

  /**
   * Begin searching loot adrift. It takes SEARCH_TIME, hove to beside it (updateSearches); then she knows what is in it,
   * and each thing is taken aboard into a cell of her hold by the inventory's 'take'. Nothing comes aboard by itself.
   */
  searchLoot(p, id, say) {
    const c = this.crates.get(id), why = lootBlocked(p, c, this.t);
    if (why) return say(why);
    if (searchedBy(c, p)) return say(`The ${c.source.toLowerCase()} is searched: drag what you want into the hold`);
    if (p.search?.id === id) return;
    p.search = { id, left: SEARCH_TIME };
    say(`Searching the ${c.source.toLowerCase()}…`);
  }

  /** Searches under way: one that sails off or makes way is given up; one that has had its time is done. */
  updateSearches(dt) {
    for (const p of this.players.values()) {
      const q = p.search; if (!q) continue;
      const c = this.crates.get(q.id), why = lootBlocked(p, c, this.t);
      if (why) { p.search = null; this.emit({ t: 'toast', to: p.ship.owner, text: why === 'Slow down to search' ? 'Search given up: she made way' : 'Search given up' }); continue; }
      if ((q.left -= dt) > 0) continue;
      p.search = null; (c.searched ||= []).push(p.profile.uid);
      deed(p, 'search');
      const n = Object.values(c.items).reduce((a, b) => a + b, 0), worth = lootValue(c);
      this.emit({ t: 'toast', to: p.ship.owner, text: `Searched the ${c.source.toLowerCase()}: ${n ? `${n} ${n === 1 ? 'thing' : 'things'} in it, worth about ${worth} gold. Drag what you want into the hold` : 'nothing left in it'}` });
    }
  }

  checkpoint(p) {
    p.profile.fleet.time = this.t;
    const inv = p.profile.inventory;
    syncLayout(inv, p.ship);
    snapshotVessel(p);
    if (!p.inside) inv.raid = { ...(inv.raid || {}), vesselId:p.profile.fleet.activeId, ship: p.ship.state(), time: this.t, crates: [...this.crates.values()] };
    else { inv.raid = null; inv.dockedShip = p.ship.state(); }
  }

  /** The ports as a player first needs them. */
  portList() { return this.ports.map((p) => ({ id: p.id, name: p.name, x: r1(p.x), y: r1(p.y), fx: r1(p.fort.x), fy: r1(p.fort.y), control: p.control, stronghold: p.stronghold || null })); }

  /**
   * What she could take from, nearest first: the holds of ships alongside that struck or are her prizes (open at once,
   * with a negative id), then crates within reach (searched or not).
   */
  nearbyLoot(p) {
    const s = p.ship;
    if (p.inside) return [];
    const holds = openHolds(this, p).map((o) => {
      const h = holdOf(o);
      return { id: h.id, source: o.name, ship: true, prize: o.prizeOf === p.id, searched: true, items: h.items, box: lootBox(h), left: null };
    });
    const crates = [...this.crates.values()].filter((c) => c.items && Math.hypot(c.x - s.x, c.y - s.y) <= LOOT_REACH).sort((a, b) => Math.hypot(a.x - s.x, a.y - s.y) - Math.hypot(b.x - s.x, b.y - s.y))
      .map((c) => ({ id: c.id, source: c.source, searched: searchedBy(c, p), items: searchedBy(c, p) ? c.items : null, box: searchedBy(c, p) ? lootBox(c) : null, left: p.search?.id === c.id ? Math.round(p.search.left * 10) / 10 : null }));
    return [...holds, ...crates];
  }

  /** What a player's own browser needs about her and her ship. */
  me(p) {
    const s = p.ship;
    s.itemCargoWeight = cargoWeight(p.profile.inventory.cargo);
    if (!p.voyage?.done) syncLayout(p.profile.inventory, s);
    return {
      ship: s.state(), ack: p.ack, atPort: p.atPort, outlaw: isOutlaw(s, this.t) ? Math.ceil(Math.min(s.outlawUntil - this.t, 1e6)) : 0, outlawVoyage: !!this.map && isOutlaw(s, this.t),
      sides: sidesSummary(p.profile),
      name: p.profile.name, origin: p.profile.origin || null, voice: p.profile.voice || 'm', voyages: p.profile.voyages || null, faction: p.profile.faction, gold: p.profile.gold, standing: p.profile.standing,
      repair: Math.round(s.wear * 400), serviceCost: servicePrice(s), repairCost: p.inside ? repairPrice(s, this.bases.get(p.atBase)?.stats.patch) : 0,
      inside: !!p.inside,
      fleet: fleetSummary(p, guns),
      purchaseRevision: p.profile.purchaseRevision || 0, traders: p.profile.traders, rares: p.profile.rares,
      inventory: { version: 3, layout: p.profile.inventory.layout, stash: p.profile.inventory.stash, cargo: p.profile.inventory.cargo, ships: p.profile.inventory.ships, raid: p.profile.inventory.raid ? { id: p.profile.inventory.raid.id } : null },
      // loot adrift within reach, nearest first: what is in it only once she has searched it
      nearbyLoot: this.nearbyLoot(p),
      vault: p.profile.vault, vaultMax: this.bases.get(p.profile.base)?.stats.vault || VAULT_MAX, base: this.baseFor(p), atBase: p.atBase,
      ...boardInfo(this, p),
      raid: p.raid ? { id: p.raid.base, left: Math.ceil((this.bases.get(p.raid.base)?.stats.raidTime || 0) - p.raid.t), total: this.bases.get(p.raid.base)?.stats.raidTime } : null,
    };
  }

  /** The captain's own base in full; whichever base they lie off, as much as can be seen from the water. */
  baseFor(p) {
    const own = this.bases.get(p.profile.base);
    const out = own ? {
      id: own.id, x: r1(own.x), y: r1(own.y), warehouse: own.warehouse, max: own.stats.warehouse, region: own.region, log: own.log.slice(0, 3),
      lv: own.lv, patch: own.stats.patch, layout: this.layoutOf(own), jx: r1(own.jx), jy: r1(own.jy), heading: Math.round(own.heading * 1000) / 1000,
      build: own.build && { id: own.build.id, to: own.build.to, left: Math.max(0, Math.ceil((own.build.done - Date.now()) / 1000)), total: Math.round((own.build.done - (own.build.start || Date.now())) / 1000) },
    } : null;
    if (p.atBase && p.atBase !== own?.id) {
      const b = this.bases.get(p.atBase);
      if (b) {
        const cool = Math.max(0, Math.ceil((RAID_COOLDOWN - (Date.now() - b.raidedAt)) / 60000));
        const stores = b.warehouse < 20 ? 'bare' : b.warehouse < 600 ? 'some' : b.warehouse < 1800 ? 'well stocked' : 'bursting';
        const walls = ['', 'a stockade', 'a stone wall'][b.lv.palisade];
        return { ...out, other: { id: b.id, name: b.name, faction: b.faction, stores, cool, raidTime: b.stats.raidTime, walls } };
      }
    }
    return out;
  }
}

const r1 = (v) => Math.round(v * 10) / 10;
export { hostile, LOADOUT_OF, NAMES, FACTION_OF, pick, rand };
