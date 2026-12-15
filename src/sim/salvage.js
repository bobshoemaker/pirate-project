/**
 * What drifts on a voyage's sea besides the ships: derelict wrecks to salvage
 * and castaways to pick up.
 *
 *   wrecks     hulks abandoned off the lanes, low in the water, dismasted. A
 *              captain who lies alongside (WRECK_REACH), hove to, sends her boats
 *              across: a while later they come back with what was left aboard,
 *              some coin and some goods, as much as her hold will take. Some are
 *              there from the start, more turn up as the voyage goes on, and an
 *              exploring party ashore (src/sim/settlements.js) can hear of one.
 *   castaways  survivors clinging to wreckage, drifting with the wind. Sail
 *              slowly through them (CAST_REACH, under CAST_SPEED) and they are
 *              hauled aboard and sign on. They don't last forever. Some are put
 *              there at random; some are the crews of ships sunk in sight.
 *
 * Everyone sees the same ones: the Voyage sends the lot as a 'flotsam' event
 * whenever something changes and every few seconds besides (the castaways move).
 */
import { deed } from './deeds.js';
import { rareFind } from './rares.js';
import { NAMES, pick, rand } from './world.js';
import { stow } from './settlements.js';
import { cargoLoot, weight, stowGold } from './inventory.js';
import { TAU } from './ship.js';
import { SCALE } from './chart.js';

export const WRECK_REACH = 120;        // art px: near enough to send the boats across
export const WRECK_SPEED = 14;         // px/s: she must be hove to
export const SALVAGE_TIME = 14;        // seconds the boats take over it
const WRECK_GONE = 120;                // seconds an emptied hulk stays afloat
export const CAST_REACH = 46;          // art px: near enough to throw them a line
export const CAST_SPEED = 26;          // px/s: no faster, or she runs them down
const CAST_LIFE = [200, 320];          // seconds they hold on
const SYNC = 3;                        // seconds between updates to everyone
// how many of each a voyage's sea keeps, by the map's size, and how often new ones turn up (seconds)
const KEEP = { small: [2, 2], medium: [3, 3], large: [4, 4] };
const EVERY = [110, 200];

let nextId = 1;

/** A derelict, off one of the lanes, clear of the land, the edges and the ways out. */
export function placeWreck(world, near = null) {
  const { w, h } = world.chart.frame;
  for (let k = 0; k < 60; k++) {
    let x, y;
    if (near) { const a = rand(0, TAU), d = rand(500, 1600); x = near.x + Math.cos(a) * d; y = near.y + Math.sin(a) * d; }
    else { const p = pick(pick(world.lanes).route); [x, y] = world.openNear(p[0], p[1], 1300); }
    if (x < 500 || y < 500 || x > w - 500 || y > h - 500 || world.chart.dist(x, y) < 160) continue;
    if (world.edges.some((e) => Math.hypot(e.x - x, e.y - y) < 900)) continue;
    if ([...world.wrecks.values()].some((o) => Math.hypot(o.x - x, o.y - y) < 900)) continue;
    const cls = pick(['trader', 'fluyt', 'brig', 'sloop', 'schooner']);
    const items = cargoLoot(Math.random() < 0.6 ? 'Merchant ship' : 'Wreck');
    const r = rareFind('wreck');
    if (r) items[r] = (items[r] || 0) + 1;
    const wr = { id: nextId++, x, y, heading: rand(0, TAU), cls, name: pick(NAMES.trader), items, coin: Math.round(rand(70, 240)), emptied: 0, t0: world.t };
    world.wrecks.set(wr.id, wr);
    return wr;
  }
  return null;
}

/** Survivors in the water at a point: from a ship that went down there, or nobody knows which. */
export function placeCastaways(world, x, y, n, from = null) {
  if (world.chart.dist(x, y) < 40) return null;
  const c = { id: nextId++, x, y, n, from: from || pick(NAMES.trader), t0: world.t, life: rand(CAST_LIFE[0], CAST_LIFE[1]) };
  world.castaways.set(c.id, c);
  return c;
}

function randomCastaways(world) {
  const { w, h } = world.chart.frame;
  for (let k = 0; k < 40; k++) {
    const p = pick(pick(world.lanes).route);
    const [x, y] = world.openNear(p[0], p[1], 1100);
    if (x < 400 || y < 400 || x > w - 400 || y > h - 400 || world.chart.dist(x, y) < 140) continue;
    return placeCastaways(world, x, y, Math.round(rand(2, 5)));
  }
  return null;
}

/** At the start of a voyage: the wrecks and castaways already out there. */
export function seedSea(world) {
  world.wrecks = new Map(); world.castaways = new Map();
  const [wn, cn] = KEEP[world.map.size] || KEEP.medium;
  for (let i = 0; i < wn; i++) placeWreck(world);
  for (let i = 0; i < Math.max(1, cn - 1); i++) randomCastaways(world);
  world.seaClock = rand(EVERY[0], EVERY[1]);
  world.seaSync = 0;
}

/** Each step: the castaways drift, are picked up or are lost; new ones turn up; everyone is told. */
export function updateSea(world, dt) {
  let changed = false;
  for (const c of world.castaways.values()) {
    c.x += world.wind.x * 2 * dt; c.y += world.wind.y * 2 * dt;
    if (world.t - c.t0 > c.life || world.chart.dist(c.x, c.y) < 10) {
      world.castaways.delete(c.id); changed = true;
      for (const s of world.shipsNear(c.x, c.y, 900)) if (s.owner && !s.sinking) world.feed(s, null, `The ${c.from}'s survivors are lost`);
      continue;
    }
    for (const s of world.shipsNear(c.x, c.y, CAST_REACH + 40)) {
      if (!s.owner || s.sinking || Math.hypot(s.x - c.x, s.y - c.y) > CAST_REACH + s.half * 0.5) continue;
      if (s.speed > CAST_SPEED) { if (!c.told) { c.told = true; world.emit({ t: 'toast', to: s.owner, text: 'Too fast to throw them a line: slow down' }); } continue; }
      const take = Math.min(c.n, Math.floor(s.crewMax - s.crew));
      if (take <= 0) { if (!c.full) { c.full = true; world.emit({ t: 'toast', to: s.owner, text: 'No room aboard for them: she has all the hands she can berth' }); } continue; }
      s.crew += take; c.n -= take; changed = true;
      deed(world.players.get(s.owner), 'recruit', take);
      world.emit({ t: 'toast', to: s.owner, text: `${take} of the ${c.from}'s people hauled aboard: they sign on` });
      world.emit({ t: 'rescue', to: s.owner, x: c.x, y: c.y });
      // now and then one of them knows where something lies
      const p = world.players.get(s.owner);
      if (p && Math.random() < 0.3) rumour(world, p, 'One of them says the');
      if (c.n <= 0) { world.castaways.delete(c.id); break; }
    }
  }
  for (const wr of world.wrecks.values()) if (wr.emptied && world.t - wr.emptied > WRECK_GONE) { world.wrecks.delete(wr.id); changed = true; }
  if ((world.seaClock -= dt) <= 0) {
    world.seaClock = rand(EVERY[0], EVERY[1]);
    const [wn, cn] = KEEP[world.map.size] || KEEP.medium;
    const live = [...world.wrecks.values()].filter((o) => !o.emptied).length;
    if (Math.random() < 0.5 && live < wn) changed = !!placeWreck(world) || changed;
    else if (world.castaways.size < cn) changed = !!randomCastaways(world) || changed;
  }
  if (changed || (world.seaSync -= dt) <= 0) { world.seaSync = SYNC; sendSea(world); }
}

/** A ship went down: some of her people may be left in the water. */
export function survivors(world, ship) {
  if (ship.owner || Math.random() > 0.5) return;
  const n = Math.max(1, Math.min(6, Math.round((ship.crew || 4) * rand(0.15, 0.35))));
  const a = rand(0, TAU);
  if (placeCastaways(world, ship.x + Math.cos(a) * 30, ship.y + Math.sin(a) * 30, n, ship.name)) sendSea(world);
}

/** A captain hears of a wreck: one still unsalvaged, or a new one, and which way it lies from her. */
export function rumour(world, p, lead = 'They say the') {
  const s = p.ship;
  let wr = null, bd = Infinity;
  for (const o of world.wrecks.values()) { const d = Math.hypot(o.x - s.x, o.y - s.y); if (!o.emptied && d < bd && d > 400) { bd = d; wr = o; } }
  if (!wr) { wr = placeWreck(world, s); if (!wr) return; sendSea(world); bd = Math.hypot(wr.x - s.x, wr.y - s.y); }
  const brg = (Math.atan2(wr.y - s.y, wr.x - s.x) * 180 / Math.PI + 90 + 360) % 360;
  const point = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'][Math.round(brg / 45) % 8];
  const nm = bd / (SCALE / 60);            // as the HUD reckons a sea mile (src/client/hud.js)
  world.emit({ t: 'toast', to: p.id, text: `${lead} ${wr.name} lies a derelict about ${nm < 10 ? nm.toFixed(1) : Math.round(nm)} miles to the ${point}. It is marked on your chart` });
  world.emit({ t: 'rumour', to: p.id, wreck: wr.id, x: wr.x, y: wr.y });
}

/** The boats are back from a wreck: what they found, into her hold as far as it goes. */
export function salvaged(world, p, wr) {
  const s = p.ship;
  if (!wr.salvagedBy?.includes(p.profile.uid)) { (wr.salvagedBy ||= []).push(p.profile.uid); deed(p, 'salvage'); }
  const items0 = { ...wr.items };
  const got = stow(p, wr.items);
  // her coin comes back in piles, as far as the hold has room for them
  const coin = stowGold(p.profile.inventory, wr.coin, s.holdMax - s.cargo, s);
  const items = Object.values(items0).reduce((a, b) => a + b, 0);
  wr.coin -= coin;
  if (wr.coin < 1 && !Object.keys(wr.items).length) wr.emptied = world.t;
  sendSea(world);
  const left = wr.emptied ? '' : ' Your hold is full: there is more aboard her.';
  return `Your boats come back from the ${wr.name} with ${coin} gold${got ? ` and ${got} of ${items} things worth keeping` : ''}.${left}`;
}

/** The wrecks and castaways as everyone's browser needs them. */
export function seaState(world) {
  const r1 = (v) => Math.round(v * 10) / 10;
  return {
    wrecks: [...world.wrecks.values()].map((w) => ({ id: w.id, x: r1(w.x), y: r1(w.y), heading: Math.round(w.heading * 1000) / 1000, cls: w.cls, name: w.name, emptied: !!w.emptied, busy: !!w.busy })),
    castaways: [...world.castaways.values()].map((c) => ({ id: c.id, x: r1(c.x), y: r1(c.y), n: c.n, from: c.from, left: Math.max(0, Math.round(c.life - (world.t - c.t0))) })),
    wind: [r1(world.wind.x * 2), r1(world.wind.y * 2)],
  };
}

export function sendSea(world) { world.emit({ t: 'flotsam', all: true, ...seaState(world) }); }
