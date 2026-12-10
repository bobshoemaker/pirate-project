import { initTraders } from './traders.js';
/**
 * The shared world: every ship, cannonball, port and floating cargo in the
 * Caribbean, advanced one fixed step at a time.
 *
 * It knows nothing about networks or screens. The Node server runs one World
 * for everyone (server/server.js); with no server to reach, the browser runs
 * its own (src/client/net.js). Either way players talk to it through join,
 * input, command and leave, and hear back through the events it collects.
 */
import { initInventory, inventoryCommand, weight, add, exchange, syncLayout, raidLoot, canPack } from './inventory.js';
import { initFleet, vessel, bindVessel, snapshotVessel, buyVessel, beginLoss, fleetSummary, SERVICE_PRICE } from './fleet.js';
import polys from '../../assets/chart.js';
import manifest from '../../assets/manifest.js';
import { Chart, project, unproject } from './chart.js';
import LEGACY_COVES from './legacy-coves.js';
import { AMMO, AMMO_ORDER, MASTS, resolveHull, resolveRig, fell, poisson, energy, loseCrew, crowd } from '../damage.js';
import { CLASSES as SHIP_CLASSES, computeStats, defaultLoadout, validLoadout } from '../ships.js';
import { Ship, DT, GRAVITY, windAt, clamp, wrap, smoothstep, TAU, CARGO_PER_HOLD } from './ship.js';
import { placePorts, placeCays, placeSites, REGIONS, PORT_RADIUS, FORT_RANGE, BASE_RADIUS } from './places.js';
import { BUILDING, cleanLevels, coveStats, nextLevel, packLevels, plotAt } from './bases.js';
import { FOOT, coveFor } from './hideout.js';
import { Nav } from './nav.js';
import { think } from './ai.js';
import { FACTIONS, portOwner, fortHostile, welcome, isOutlaw, hostile } from './factions.js';

const rand = (a, b) => a + Math.random() * (b - a);
const BASE_ORDERS = new Set(['stow', 'load', 'lock', 'unlock', 'patch', 'raid', 'build', 'enter', 'exit', 'move']);
const ENTER_CLEAR = 450;          // no enemy within this many px when a captain takes her ship in
const pick = (list) => list[Math.floor(Math.random() * list.length)];

const GRID = 512;                        // art px per cell of the ship index
const CRATE_LIFE = 600;                  // seconds floating cargo lasts before it sinks
const OUTLAW_TIME = 300;                 // seconds a Crown captain caught at piracy is outlawed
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
// what each kind of NPC sails: merchantmen, navy frigates, and pirate brigs with swivels for boarding range
const LOADOUT_OF = {
  trader: { cls: 'trader', battery: 'light', upgrades: [] },
  navy: { cls: 'frigate', battery: 'medium', upgrades: ['locks', 'marines'] },
  raider: { cls: 'brig', battery: 'medium', upgrades: ['swivels'] },
};
const CHASE_RELOAD = 6;                  // seconds for a full crew to reload the chase guns
const CHASER = { power: 0.9, falloff: 0.6, speed: 1.2, spread: 0.6 };   // they are long guns
const SWIVEL_RANGE = 60, MUSKET_RANGE = 75;
const DEBUG_MAX = 6;                     // spawned enemies a captain may have afloat at once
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
    this.ports = placePorts(this.chart);
    this.portById = new Map(this.ports.map((p) => [p.id, p]));
    for (const [id, c] of Object.entries(opts.saved?.ports || {})) if (this.portById.has(id)) this.portById.get(id).control = c;
    this.cays = placeCays(this.chart, this.ports);
    this.nav = new Nav(this.chart);
    this.sites = placeSites(this.chart, this.ports, this.cays);
    this.bases = new Map();
    this.baseGrid = new Map();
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
    this.npcCounts = { ...NPC_COUNTS, ...(opts.npcs || {}) };
    this.startPort = this.portById.has(opts.startPort) ? opts.startPort : null;
    this.debug = opts.debug !== false;
    this.buildScale = opts.buildScale > 0 ? opts.buildScale : 1;   // < 1 builds faster, for testing
    this.buildClock = 0;
    this.t = 0;
    this.wind = windAt(0);
    this.ships = new Map();
    this.balls = [];
    this.pending = [];
    this.crates = new Map();
    this.players = new Map();
    this.events = [];
    this.grid = new Map();
    this.nextBall = 1;
    this.nextCrate = 1;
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
    };
    // the seas start out busy
    for (const [role, n] of Object.entries(this.npcCounts)) for (let i = 0; i < n; i++) this.spawnNpc(role, true);
    this.index();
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

  routeTo(ship, portId) {
    const p = this.portById.get(portId);
    return this.nav.route(ship.x, ship.y, p.x, p.y) || [[p.x, p.y]];
  }

  // -------------------------------------------------------------------------
  // NPCs
  // -------------------------------------------------------------------------
  spawnNpc(role, anywhere = false) {
    const ship = new Ship(LOADOUT_OF[role]);
    ship.faction = FACTION_OF[role];
    ship.name = (role === 'navy' ? 'HMS ' : '') + pick(NAMES[role]);
    ship.ai = { role };
    let from;
    if (role === 'trader') {
      // between two ports that will trade with her (not pirate havens), well apart
      const ok = this.ports.filter((p) => portOwner(p.control) !== 'pirate');
      from = pick(ok);
      const far = ok.filter((p) => p !== from && Math.hypot(p.x - from.x, p.y - from.y) > 12000);
      const to = pick(far.length ? far : ok.filter((p) => p !== from));
      ship.ai.dest = to.id;
      ship.cargo = Math.round(rand(150, 500));
      const route = this.nav.route(from.x, from.y, to.x, to.y, from.id + '>' + to.id);
      ship.ai.route = route ? route.map((p) => p.slice()) : [[to.x, to.y]];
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
   * coming for her. A pirate captain gets a navy frigate; anyone else a pirate brig.
   */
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
    const e = new Ship(LOADOUT_OF[role]);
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
    say(`Debug: ${role === 'navy' ? 'a navy frigate' : 'a pirate brig'}, the ${e.name}, bears down on you`);
  }

  // -------------------------------------------------------------------------
  // Players
  // -------------------------------------------------------------------------
  /** A captain comes aboard. profile: { name, faction, gold, standing, port } as saved. Returns the player. */
  join(profile, opts = {}) {
    const id = this.nextPlayer++;
    const p = {
      id, profile: { name: 'Captain', faction: 'none', gold: START_GOLD, standing: { crown: 0, pirate: 0 }, port: null, ...profile },
      inputs: [], ack: 0, atPort: null, respawn: 0, ship: null,
    };
    if (!FACTIONS[p.profile.faction] || p.profile.faction === 'trade') p.profile.faction = 'none';
    p.profile.uid ||= Array.from({ length: 4 }, () => Math.floor(Math.random() * 0x10000).toString(16).padStart(4, '0')).join('');
    p.profile.vault ||= 0;
    const legacyFleet = !!(p.profile.inventory || p.profile.loadout);
    initInventory(p.profile);
    initFleet(p.profile, legacyFleet);
    initTraders(p.profile);
    this.t = Math.max(this.t,p.profile.fleet.time || 0);
    this.players.set(id, p);
    p.ship = new Ship(loadoutOf(p.profile));
    p.ship.owner = id;
    this.ships.set(p.ship.id, p.ship);
    const fresh = !p.profile.base;
    const base = this.assignBase(p, opts.region, opts.at);
    if (!p.profile.inventory.legacyStorageMigrated) {
      add(p.profile.inventory.stash, 'treasure', Math.max(0, base.warehouse || 0) + Math.max(0, p.profile.vault || 0));
      base.warehouse = 0; p.profile.vault = 0;
      p.profile.inventory.legacyStorageMigrated = true;
    }
    if (fresh || !this.startPort) this.launchHome(p, fresh && this.startPort ? this.portById.get(this.startPort) : null);
    else this.launch(p, this.homePort(p));
    const savedRaid = p.profile.inventory.raid;
    if (savedRaid?.ship && savedRaid.ship.cls === p.ship.cls) {
      p.inside = false;
      p.ship.setState(savedRaid.ship);
      this.t = Math.max(this.t, savedRaid.time || 0);
      for (const c of savedRaid.crates || []) { this.crates.set(c.id, c); this.nextCrate = Math.max(this.nextCrate, c.id + 1); }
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
        for (let i=0;i<n && !canPack(inv.cargo,p.ship.holdMax-p.ship.cargo);i++) { add(inv.cargo,id,-1); add(inv.stash,id,1); }
      }
      const extra = Math.max(0,p.ship.cargo-p.ship.holdMax);
      if (extra) { add(inv.stash,'treasure',extra); p.ship.cargo-=extra; }
      inv.version=3;
    }
    syncLayout(inv, p.ship.holdMax);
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
    if (had === undefined && prof.base) this.emit({ t: 'toast', to: p.id, text: 'Your old cove was given up while you were away; your vault is safe' });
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

  leave(id) {
    const p = this.players.get(id);
    if (!p) return;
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
    let msg = null;
    if (inp.act === 'fire') msg = this.fireBroadsides(s);
    else if (inp.act === 'chase') msg = this.fireChasers(s);
    else if (inp.act === 'anchor') msg = s.toggleAnchor();
    else if (inp.act === 'turn') msg = s.anchorTurn(Math.sign(inp.dir) || 1);
    if (AMMO[inp.ammo]) s.ammo = inp.ammo;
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
    if (prof.fleet.pendingLoss && msg.c !== 'name') return say('Your deployed ship was lost. Recovery is underway.');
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
    const port = p.atPort && this.portById.get(p.atPort);
    if (!port) return say('You must be at anchor in a port');
    const owner = portOwner(port.control);
    if (msg.c === 'sell') {
      if (s.cargo <= 0) return say('Your hold is empty');
      // a port held by a side deals only through that side; at a free port the captain chooses
      const buyer = owner === 'neutral' ? (msg.to === 'crown' ? 'crown' : 'pirate') : owner;
      const rate = (buyer === 'crown' ? 0.85 : 1) * (prof.faction === buyer ? 1.1 : 1);
      const value = s.cargo, gold = Math.round(value * rate);
      prof.gold += gold;
      prof.standing[buyer] = (prof.standing[buyer] || 0) + Math.round(value / 100);
      s.cargo = 0;
      this.shiftPort(port, (buyer === 'crown' ? 1 : -1) * Math.min(12, value / 50), p);
      say(buyer === 'crown' ? `Declared to the Crown’s customs for ${gold} pieces of eight` : `Fenced to the smugglers for ${gold} pieces of eight`);
    } else if (msg.c === 'repair') {
      const cost = Math.round(s.wear * 400);
      if (cost <= 0) return say('She needs nothing the yard can give');
      if (prof.gold < cost) return say(`The yard wants ${cost} pieces of eight`);
      prof.gold -= cost;
      const keep = { cargo: s.cargo, x: s.x, y: s.y, heading: s.heading, sail: s.sail, ammo: s.ammo };
      s.refit(keep.x, keep.y, keep.heading);
      Object.assign(s, { cargo: keep.cargo, sail: keep.sail, ammo: keep.ammo, set: [keep.sail >= 1 ? 1 : 0, keep.sail >= 2 ? 1 : 0] });
      say(`Refitted for ${cost} pieces of eight`);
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
      if (prof.gold < 100) return say('That takes 100 pieces of eight');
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
    if (prof.gold < SERVICE_PRICE) return say('Recrewing and provisioning costs '+SERVICE_PRICE+' gold');
    prof.gold -= SERVICE_PRICE;
    s.crew=s.crewMax; s.wounded=0; s.spares=s.stats.jury;
    snapshotVessel(p);
    say('Crew and fitted spares replenished. Hull and system damage are unchanged.');
  }

  acquireVessel(p, cls, say) {
    if (!p.inside || p.profile.fleet.pendingLoss) return say('Buy ships at your hideout');
    const error = buyVessel(p.profile, cls);
    say(error || 'Ship added to your fleet. Select it to prepare its loadout.');
  }

  selectVessel(p, id, say) {
    if (!p.inside || p.ship.sinking || p.profile.fleet.pendingLoss) return say('Switch vessels at your hideout');
    const selected = vessel(p.profile, id);
    if (!selected) return say('That vessel is not in your fleet');
    if (id === p.profile.fleet.activeId) return;
    syncLayout(p.profile.inventory,p.ship.holdMax); snapshotVessel(p);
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
    syncLayout(p.profile.inventory,next.holdMax);snapshotVessel(p);this.index();
    this.emit({t:'info',ship:next.id,x:next.x,y:next.y});
  }

  shipyard(p, loadout, say) {
    const s = p.ship, prof = p.profile;
    if (!p.inside) return say('Fit equipment at your hideout');
    const own = p.atBase && this.bases.get(p.atBase)?.owner === prof.uid;
    if (!p.atPort && !own) return say('There is a shipyard in any port that will have you, and at your own cove');
    if (!validLoadout(loadout)) return say('The yard can’t build that');
    loadout = { cls: loadout.cls, battery: loadout.battery, upgrades: loadout.upgrades.slice(0, 12) };
    if (loadout.cls !== s.cls) return say('Select an owned vessel in the Fleet tab before fitting it');
    const stash = exchange(prof.inventory.stash, s.loadout, loadout);
    if (!stash) return say('Buy or find the required equipment first');
    const st = computeStats(loadout, guns(loadout.cls));
    if (!st.ok) return say(st.problems[0]);
    if (s.sinking) return say('Too late for a refit: she’s going down');
    if (s.fire > 0) return say('Put the fire out first');
    if (s.lastHit && this.t - s.lastHit.t < 30) return say('Not in the middle of a fight');
    if (s.wear > 0.05) return say(p.atPort ? 'The yard won’t refit a damaged ship: have her repaired first' : 'Patch her up before she’s refitted');
    const holdMax = st.cargoSlots;
    if (!canPack(prof.inventory.cargo, holdMax-s.cargo)) return say(`Her new hold takes only ${holdMax}: put some cargo ashore first`);
    const next = new Ship(loadout, s.x, s.y, s.heading, s.id);
    const condition = s.state();
    next.setState({...condition, crewMax:next.stats.crewMax, crew:Math.min(condition.crew,next.stats.crewMax)});
    Object.assign(next, {owner:s.owner, name:s.name, outlawUntil:s.outlawUntil, warned:s.warned});
    for (let i = this.pending.length - 1; i >= 0; i--) if (this.pending[i].ship === s) this.pending.splice(i, 1);
    for (const b of this.balls) if (b.from === s) b.from = next;
    if (!p.inside) this.ships.set(s.id, next);
    p.ship = next;
    prof.loadout = loadout;
    prof.inventory.stash = stash;
    syncLayout(prof.inventory, next.holdMax);
    this.index();
    this.emit({ t: 'info', ship: next.id, x: next.x, y: next.y });
    say(`Fitted out: a ${st.name.toLowerCase()} worth ${st.value.toLocaleString('en')}`);
    return true;
  }

  /** Orders given at a base: the captain's own (stow, load, lock, unlock, patch) or another's (raid). */
  baseCommand(p, msg, say) {
    const s = p.ship, prof = p.profile;
    const b = p.atBase && this.bases.get(p.atBase);
    if (!b) return say('You must be lying still off a cove');
    const amount = (want, most) => Math.max(0, Math.min(most, Math.floor(Number(want) || most)));
    if (b.owner !== prof.uid) {
      if (msg.c !== 'raid') return say('That cove is not yours');
      if (p.raid) return say('Your raiding party is already ashore');
      if ((prof.faction === 'crown' || prof.faction === 'pirate') && b.faction === prof.faction) {
        return say(prof.faction === 'crown' ? 'You do not raid a fellow servant of the Crown' : 'The Articles forbid robbing your own Brethren');
      }
      if (Date.now() - b.raidedAt < RAID_COOLDOWN) return say('This cove was stripped lately; its people are watchful');
      if (b.warehouse < 20) return say('Their warehouse is all but empty');
      if (s.cargo >= s.holdMax) return say('Your hold is full');
      p.raid = { base: b.id, t: 0 };
      // a Crown captain plundering anyone but pirates has turned pirate
      if (prof.faction === 'crown' && b.faction !== 'pirate' && !isOutlaw(s, this.t)) {
        s.outlawUntil = this.t + OUTLAW_TIME;
        say('Piracy! The Crown has declared you an outlaw');
      }
      b.battery = 1;
      say(`A raiding party goes ashore at ${b.name}’s cove. Hold her still for ${b.stats.raidTime} seconds`);
      const owner = this.online(b.owner);
      if (owner) this.emit({ t: 'toast', to: owner.id, text: `${prof.name} is raiding your warehouse!` });
      this.news(`${prof.name} is raiding ${b.name}’s cove`);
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
      const keep = { cargo: s.cargo, x: s.x, y: s.y, heading: s.heading, sail: s.sail, ammo: s.ammo, hull: s.hull };
      s.refit(keep.x, keep.y, keep.heading);
      Object.assign(s, { cargo: keep.cargo, sail: keep.sail, ammo: keep.ammo, set: [keep.sail >= 1 ? 1 : 0, keep.sail >= 2 ? 1 : 0] });
      // a cove's carpenters and local hands make her whole aloft, but her hull only so far
      s.hull = Math.max(keep.hull, to);
      say(to < 100 ? 'Patched up by your own carpenters' : 'Made good on your own slipway');
    } else if (msg.c === 'build') {
      if (b.build) return say(`Your people are still at work on the ${BUILDING[b.build.id].name.toLowerCase()}`);
      const next = nextLevel(b.lv, msg.b);
      if (!next) return say(BUILDING[msg.b] ? 'That is built as far as it goes' : 'Build what?');
      if (prof.gold < next.cost) return say(`That wants ${next.cost} pieces of eight`);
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
      if (!p.inside) return say('Go ashore to lay out your cove');
      const layout = this.layoutOf(b);
      if (!layout[msg.b]) return say('That isn’t built yet');
      if (b.build?.id === msg.b) return say('Not while your people are at work on it');
      const pos = { x: msg.x, y: msg.y, a: msg.a };
      const why = this.coveOf(b).canPlace(layout, msg.b, pos);
      if (why) return say(why);
      b.layout[msg.b] = pos;
    } else if (msg.c === 'enter') {
      if (p.inside) return;
      if (s.sinking) return say('She’s going down');
      if (s.fire > 0) return say('Put the fire out first');
      if (s.lastHit && this.t - s.lastHit.t < 30) return say('Not in the middle of a fight');
      const foe = this.shipsNear(s.x, s.y, ENTER_CLEAR).find((o) => o !== s && !o.sinking && (hostile(o, s, this.t) || o.aggro?.by === s.id));
      if (foe) return say('Not with an enemy in sight: they would follow you in');
      p.inside = true;
      add(prof.inventory.cargo, 'treasure', s.cargo); s.cargo = 0;
      prof.inventory.raid = null;
      p.raid = null;
      this.ships.delete(s.id);
      for (let i = this.pending.length - 1; i >= 0; i--) if (this.pending[i].ship === s) this.pending.splice(i, 1);
      this.index();
      say('You take her in through the rocks to your hidden anchorage');
    } else if (msg.c === 'exit') {
      if (!p.inside) return;
      p.inside = false;
      // Each departure starts a fresh private expedition population.
      for (const [id, other] of this.ships) if (!other.owner) this.ships.delete(id);
      this.crates.clear(); this.balls.length = 0; this.pending.length = 0;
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
        if (owner) this.emit({ t: 'toast', to: owner.id, text: `The raid on your cove was beaten off` });
        p.raid = null;
        continue;
      }
      if ((b.battery -= dt) <= 0) {
        b.battery = b.stats.every;
        const [gx, gy] = plotAt(b, 'battery');
        for (let g = 0; g < b.stats.guns; g++) this.fortFire({ fort: { x: gx, y: gy }, name: `${b.name}’s cove`, id: 'base:' + b.id }, s);
      }
      if ((p.raid.t += dt) < b.stats.raidTime) continue;
      const n = Math.min(Math.floor(b.warehouse * b.stats.raidShare), s.holdMax - s.cargo);
      b.warehouse -= n; s.cargo += n;
      b.raidedAt = Date.now();
      b.log.unshift({ at: b.raidedAt, by: p.profile.name, amount: n });
      b.log.length = Math.min(b.log.length, 10);
      p.raid = null;
      say(`Your party comes back with ${n} worth of plunder`);
      const owner = this.online(b.owner);
      if (owner) this.emit({ t: 'toast', to: owner.id, text: `${p.profile.name} carried off ${n} from your warehouse` });
      this.news(`${p.profile.name} plundered ${b.name}’s cove`);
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
        this.emit({ t: 'toast', to: owner.id, text: `At your cove: the ${def.levels[to].name.toLowerCase()} is finished` });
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
  fireBroadsides(ship, sides = [-1, 1]) {
    if (ship.reload > 0 || ship.sinking) return null;
    if (sides.every((s) => !ship.gunsReady(s))) return 'No guns left on that side';
    ship.reload = ship.reloadTime / ship.hands;
    for (const side of sides) {
      ship.guns.forEach((along, i) => {
        if (ship.gunsUp[side][i]) this.pending.push({ ship, side, along, t: i * 0.055 + rand(0, 0.05) });
      });
    }
    return null;
  }

  /** The bow and stern chasers (an upgrade): one long gun firing ahead and one astern. */
  fireChasers(ship) {
    if (!ship.stats.chasers) return 'No chase guns fitted (the shipyard can fit them)';
    if (ship.reloadChase > 0 || ship.sinking) return null;
    ship.reloadChase = CHASE_RELOAD / ship.hands;
    this.pending.push({ ship, side: 0, end: 1, along: ship.info.bow - 3, t: 0 }, { ship, side: 0, end: -1, along: ship.info.stern + 3, t: 0.15 });
    return null;
  }

  /**
   * One gun goes off. side is -1/+1 for a broadside gun; end is +1/-1 for a
   * chase gun firing ahead or astern.
   */
  shoot(ship, side, along, end = 0) {
    const fx = Math.cos(ship.heading), fy = Math.sin(ship.heading), rx = -fy, ry = fx;
    const dx = end ? fx * end : rx * side, dy = end ? fy * end : ry * side;   // the way the gun points
    const px = -dy, py = dx;                                                   // and across it
    const off = end ? 0 : ship.info.beam + 2.3;
    const x = ship.x + fx * along + rx * side * off, y = ship.y + fy * along + ry * side * off;
    const ammo = AMMO[ship.ammo], st = ship.stats;
    const gun = end ? CHASER : { power: st.power, falloff: st.falloff, speed: st.ballSpeed, spread: st.spread };
    // a faster ball flies the same arc, only sooner (so the same shot lands in the same place)
    const g = GRAVITY * gun.speed * gun.speed;
    const list = [];
    for (let k = 0; k < ammo.n; k++) {
      const spread = rand(-ammo.spread, ammo.spread) * gun.spread, out = ammo.speed * gun.speed * rand(0.94, 1.06);
      const b = {
        id: this.nextBall++, x, y, z: 5.5, x0: x, y0: y,
        vx: fx * ship.speed + px * spread + dx * out, vy: fy * ship.speed + py * spread + dy * out,
        vz: rand(ammo.vz[0], ammo.vz[1]) * gun.speed, g,
        from: ship, ammo, kind: ship.ammo, power: gun.power, falloff: gun.falloff,
      };
      this.balls.push(b);
      list.push([b.id, r1(b.vx), r1(b.vy), r1(b.vz)]);
    }
    this.emit({ t: 'shot', ship: ship.id, side, end, x: r1(x), y: r1(y), z: 5.5, ammo: ship.ammo, g: r1(g), balls: list });
  }

  /** Who a ship is fighting, if anyone near enough for small arms: she fired on them, or they on her, lately. */
  foeOf(s) {
    let best = null, bd = MUSKET_RANGE;
    for (const o of this.shipsNear(s.x, s.y, MUSKET_RANGE)) {
      if (o === s || o.sinking || o.gone) continue;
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
      const volley = (n, text, puffs) => {
        this.emit({ t: 'volley', ship: s.id, at: foe.id, n: puffs, x: r1(s.x), y: r1(s.y) });
        const k = loseCrew(foe, n);
        if (k) { this.report(foe, s, { killed: k, events: [{ text }] }); this.struck(foe, { from: s }); }
      };
      if (st.swivels && d < SWIVEL_RANGE && s.swivelT <= 0) {
        s.swivelT = 3 / s.hands;
        volley(poisson((1.2 * smoothstep(SWIVEL_RANGE, 20, d) + 0.5) * crowd(foe)), 'Swivels sweep the deck', 3);
      }
      if (st.marines && d < MUSKET_RANGE && s.musketT <= 0) {
        s.musketT = 2.5;
        volley(poisson(0.7 * s.crewFrac * crowd(foe)), 'Marines’ musketry', 5);
      }
    }
  }

  /** A fort fires on a hostile ship in range, leading her. */
  fortFire(port, target) {
    const z0 = 9, sp = 170;
    let tx = target.x, ty = target.y;
    for (let i = 0; i < 2; i++) {
      const T = Math.hypot(tx - port.fort.x, ty - port.fort.y) / sp;
      tx = target.x + Math.cos(target.heading) * target.speed * T;
      ty = target.y + Math.sin(target.heading) * target.speed * T;
    }
    const list = [];
    for (let k = 0; k < 2; k++) {
      const ax = tx + rand(-10, 10), ay = ty + rand(-10, 10);
      const d = Math.hypot(ax - port.fort.x, ay - port.fort.y), T = d / sp;
      const b = {
        id: this.nextBall++, x: port.fort.x, y: port.fort.y, z: z0, x0: port.fort.x, y0: port.fort.y,
        vx: (ax - port.fort.x) / T, vy: (ay - port.fort.y) / T, vz: (4 - z0) / T + 0.5 * GRAVITY * T,
        from: null, fort: port, ammo: AMMO.round, kind: 'round',
      };
      this.balls.push(b);
      list.push([b.id, r1(b.vx), r1(b.vy), r1(b.vz)]);
    }
    this.emit({ t: 'shot', ship: 0, side: 0, x: r1(port.fort.x), y: r1(port.fort.y), z: z0, ammo: 'round', balls: list });
    if (target.owner && !target.warned?.[port.id]) {
      (target.warned ||= {})[port.id] = true;
      this.emit({ t: 'toast', to: target.owner, text: `The fort at ${port.name} opens fire!` });
    }
  }

  /** A ball struck a ship: who fired it matters for retaliation, outlawry and the kill. */
  struck(target, b) {
    const from = b.from;
    if (from) {
      target.aggro = { by: from.id, t: this.t };
      target.lastHit = { by: from.id, t: this.t };
      // a Crown captain who fires on merchantmen or the Crown's own ships is a pirate in all but name
      if (from.faction === 'crown' && (target.faction === 'trade' || (target.faction === 'crown' && !isOutlaw(target, this.t)))) {
        if (!isOutlaw(from, this.t) && from.owner) this.emit({ t: 'toast', to: from.owner, text: 'Piracy! The Crown has declared you an outlaw' });
        from.outlawUntil = this.t + OUTLAW_TIME;
      }
    }
  }

  updateBalls(dt) {
    for (let i = this.balls.length - 1; i >= 0; i--) {
      const b = this.balls[i];
      b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt; b.vz -= (b.g ?? GRAVITY) * dt;
      let hit = null;
      for (const s of this.shipsNear(b.x, b.y, 40)) {
        if (s === b.from || s.gone) continue;
        const fx = Math.cos(s.heading), fy = Math.sin(s.heading);
        const dx = b.x - s.x, dy = b.y - s.y;
        const al = dx * fx + dy * fy, ac = -dx * fy + dy * fx;     // along the ship, and across it
        // the height of her rail here: the poop and forecastle stand higher than the waist
        const rail = s.info.rail.find((r) => al >= r[0] && al < r[1]) || s.info.rail[s.info.rail.length - 1];
        const top = rail[2] - s.sunk;
        const sp = Math.hypot(b.vx, b.vy) || 1;
        const imp = {
          al, ac, z: b.z, top, dist: Math.hypot(b.x - b.x0, b.y - b.y0), dirAl: (b.vx * fx + b.vy * fy) / sp,
          u: al * 31 / s.half, power: b.power, falloff: b.falloff,
        };
        const aboard = Math.abs(al) < s.half - 1 && Math.abs(ac) < s.info.beam - 0.5;
        if (aboard && b.z >= top && b.z < top + 4 && b.swept !== s) {
          // skimming across the deck at head height: it carries on, but not through everyone
          b.swept = s;
          const n = loseCrew(s, poisson(b.ammo.sweep * 0.6 * energy(imp.dist, imp.falloff ?? 1) * (imp.power ?? 1) * crowd(s)));
          if (n) { this.report(s, b.from, { killed: n, events: [] }); this.struck(s, b); }
        }
        if (aboard && b.z < top) {
          this.report(s, b.from, resolveHull(s, b.ammo, imp));
          this.struck(s, b);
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
      if (!hit && b.z < 9) {
        if (this.chart.dist(b.x, b.y) < 0) hit = { k: 'land' };
        else if (this.cays.near(b.x, b.y).some((o) => Math.hypot(b.x - o.x, b.y - o.y) < o.r * 0.95)) hit = { k: 'land' };
      }
      if (!hit && b.z <= 0) hit = { k: 'water' };
      // a ball that flew off the edge of anything that matters is forgotten
      if (!hit && Math.hypot(b.x - b.x0, b.y - b.y0) > 900) { this.balls.splice(i, 1); continue; }
      if (hit) {
        this.emit({ t: 'hit', id: b.id, x: r1(b.x), y: r1(b.y), z: r1(b.z), ...hit });
        this.balls.splice(i, 1);
      }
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
    if (owner) beginLoss(owner);
    const salvage = ship.cargo * (ship.owner ? 0.8 : 0.75) + (ship.owner ? 0 : rand(20, 60));
    ship.cargo = 0;
    const n = Math.max(1, Math.min(6, Math.round(salvage / 90)));
    for (let i = 0; i < n && salvage > 0; i++) {
      const a = rand(0, TAU), r = rand(8, 40);
      const c = { id: this.nextCrate++, x: ship.x + Math.cos(a) * r, y: ship.y + Math.sin(a) * r, value: Math.round(salvage / n), t0: this.t };
      if (!ship.owner) { c.source = ship.ai?.role === 'trader' ? 'Merchant ship' : 'Pirate ship'; c.items = raidLoot(c.source); }
      this.crates.set(c.id, c);
    }
    const killer = ship.lastHit && this.t - ship.lastHit.t < 60 ? this.ships.get(ship.lastHit.by) : null;
    if (!killer || killer === ship) return;
    this.feed(ship, killer, `The ${ship.name} is sinking!`, true);
    // only captains move the ports: the NPCs' own fights leave the balance where it is
    const near = this.nearestPort(ship.x, ship.y);
    const close = near && Math.hypot(near.x - ship.x, near.y - ship.y) < 9000 ? near : null;
    const kp = killer.owner && this.players.get(killer.owner);
    if (killer.faction === 'crown' && (ship.faction === 'pirate' || isOutlaw(ship, this.t))) {
      if (kp) {
        const bounty = ship.owner ? 150 : 80;
        kp.profile.gold += bounty; kp.profile.standing.crown += 5;
        this.emit({ t: 'toast', to: kp.id, text: `The Crown pays a bounty of ${bounty} pieces of eight` });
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

  updateCrates(dt) {
    for (const c of this.crates.values()) {
      c.x += this.wind.x * 2 * dt; c.y += this.wind.y * 2 * dt;
      if (this.t - c.t0 > CRATE_LIFE || this.chart.dist(c.x, c.y) < 0) { this.crates.delete(c.id); continue; }
      if (c.items) continue;
      for (const s of this.shipsNear(c.x, c.y, 30)) {
        if (s.sinking || s.cargo >= s.holdMax || Math.hypot(s.x - c.x, s.y - c.y) > 26) continue;
        const take = Math.max(0, Math.min(c.value, s.holdMax - s.cargo - weight(this.players.get(s.owner)?.profile.inventory.cargo || {})));
        if (!take) continue;
        s.cargo += take; c.value -= take;
        if (s.owner) this.emit({ t: 'toast', to: s.owner, text: `Hauled aboard ${take} pieces of eight in cargo` });
        if (c.value <= 0) { this.crates.delete(c.id); break; }
      }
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

  // -------------------------------------------------------------------------
  // The step
  // -------------------------------------------------------------------------
  tick() {
    const dt = DT;
    this.t += dt;
    windAt(this.t, this.wind);
    this.takeInputs();
    for (const s of this.ships.values()) if (s.ai) think(s, this, this.env);
    for (const s of this.ships.values()) s.step(dt, this.env);
    this.index();

    for (let i = this.pending.length - 1; i >= 0; i--) {
      const p = this.pending[i];
      if ((p.t -= dt) <= 0) { if (!p.ship.sinking) this.shoot(p.ship, p.side, p.along, p.end); this.pending.splice(i, 1); }
    }
    this.updateBalls(dt);
    this.smallArms(dt);
    this.updateCrates(dt);
    this.updateForts(dt);

    for (const p of this.players.values()) {
      const s = p.ship;
      if (p.inside) {
        s.repairCooldown = Math.max(0, (s.repairCooldown || 0) - dt);
        s.boostLeft = 0;
        const b = this.bases.get(p.profile.base);
        p.atPort = null; p.atBase = b ? b.id : null;
        if (b) b.lastSeen = Date.now();
        else p.inside = false, this.ships.set(s.id, s);
        continue;
      }
      if (s.sinking) {
        p.atPort = null; p.atBase = null;
        const loss = p.profile.fleet.pendingLoss;
        if (!loss) beginLoss(p);
        p.profile.fleet.pendingLoss.elapsed += dt;
        if (p.profile.fleet.pendingLoss.elapsed > 7) {
          p.profile.fleet.pendingLoss = null;
          p.profile.inventory.raid = null;
          this.activateVessel(p, p.profile.fleet.starter);
          this.emit({ t: 'toast', to: p.id, text: 'Deployed vessel, equipment and cargo lost. Your beginner boat awaits; parked possessions are safe.' });
        }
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
      if (s.ai && (s.gone || (s.sinking && this.t - s.sunkTime > 30) || s.ai.arrived)) this.ships.delete(id);
    }
    if ((this.spawnClock -= dt) <= 0) { this.spawnClock = 2; this.restock(); }
  }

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

  searchLoot(p, id, say) {
    const c = this.crates.get(id), s = p.ship;
    if (p.inside || s.sinking || !c?.items || Math.hypot(c.x - s.x, c.y - s.y) > 140) return say('No searchable wreck or ship cargo within reach');
    if (Math.abs(s.speed) > 14) return say('Slow down to search');
    const bag = p.profile.inventory.cargo;
    let room = s.holdMax - s.cargo - weight(bag), taken = 0;
    for (const [itemId, n] of Object.entries(c.items)) {
      const unit = weight({ [itemId]: 1 });
      let count = Math.min(n, Math.floor(room / unit));
      while (count > 0 && !canPack({...bag,[itemId]:(bag[itemId] || 0)+count},s.holdMax-s.cargo)) count--;
      if (count > 0) { add(bag, itemId, count); add(c.items, itemId, -count); room -= count * unit; taken += count; }
    }
    if (!Object.keys(c.items).length) this.crates.delete(id);
    say(taken ? `Searched ${c.source.toLowerCase()}: ${taken} items recovered` : 'Cargo hold is full');
  }

  checkpoint(p) {
    p.profile.fleet.time = this.t;
    const inv = p.profile.inventory;
    syncLayout(inv, p.ship.holdMax);
    snapshotVessel(p);
    if (!p.inside) inv.raid = { ...(inv.raid || {}), vesselId:p.profile.fleet.activeId, ship: p.ship.state(), time: this.t, crates: [...this.crates.values()] };
    else { inv.raid = null; inv.dockedShip = p.ship.state(); }
  }

  /** The ports as a player first needs them. */
  portList() { return this.ports.map((p) => ({ id: p.id, name: p.name, x: r1(p.x), y: r1(p.y), fx: r1(p.fort.x), fy: r1(p.fort.y), control: p.control, stronghold: p.stronghold || null })); }

  /** What a player's own browser needs about her and her ship. */
  me(p) {
    const s = p.ship;
    syncLayout(p.profile.inventory, s.holdMax);
    return {
      ship: s.state(), ack: p.ack, atPort: p.atPort, outlaw: isOutlaw(s, this.t) ? Math.ceil(s.outlawUntil - this.t) : 0,
      name: p.profile.name, faction: p.profile.faction, gold: p.profile.gold, standing: p.profile.standing,
      repair: Math.round(s.wear * 400),
      inside: !!p.inside,
      fleet: fleetSummary(p, guns),
      traders: p.profile.traders,
      inventory: { version: 3, layout: p.profile.inventory.layout, stash: p.profile.inventory.stash, cargo: p.profile.inventory.cargo, ships: p.profile.inventory.ships, raid: p.profile.inventory.raid ? { id: p.profile.inventory.raid.id } : null },
      nearbyLoot: p.inside ? [] : [...this.crates.values()].filter((c) => c.items && Math.hypot(c.x - s.x, c.y - s.y) <= 140).map((c) => ({ id: c.id, source: c.source, items: c.items })),
      vault: p.profile.vault, vaultMax: this.bases.get(p.profile.base)?.stats.vault || VAULT_MAX, base: this.baseFor(p), atBase: p.atBase,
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
export { hostile };
