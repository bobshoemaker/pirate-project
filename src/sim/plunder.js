/**
 * Plunder as things in a hold. What a ship carries is a hold of lots, gold among them in piles
 * (GOLD in src/sim/inventory.js), not a number: a captain's in her inventory, an NPC's made up from what she is worth
 * the first time anyone needs it (holdOf). A ship that strikes, or a prize, has her hold opened from alongside and
 * what is wanted dragged across; a ship that goes down leaves one to three crates (dropCrates) with everything that
 * was in her.
 */
import { CLASSES } from '../ships.js';
import { ITEMS, cargoLoot, goldEntries, bagOf, boxOf, entryValue, entryId, isGold, goldIn, entryLeft, lootBox, footprint, LOOT_REACH, LOOT_SPEED, add } from './inventory.js';
import { rareFind } from './rares.js';

/** Where in src/sim/rares.js an NPC's rare find comes from, by her role. */
const RARE_SHIPS = Object.freeze({ trader: 'merchant', navy: 'warship', escort: 'warship', raider: 'pirate' });

/** A merchantman's wealth is part coin, part goods; a pirate's, or a treasure ship's specie, is all coin. */
export const TRADER_COIN = 0.6;
/** Coin that goes down with her when an NPC is sunk rather than taken: the share that is lost. */
export const SUNK_LOSS = 0.25;

/** What a ship's loot is called on the ledger's loot page. */
export function sourceOf(ship) {
  if (ship.adrift) return 'Abandoned ship';
  if (ship.owner) return "Captain's ship";
  if (ship.ai?.treasure || ship.treasure) return 'Treasure galleon';
  return ship.ai?.role === 'trader' ? 'Merchant ship' : 'Pirate ship';
}

/** A bag (item -> lots) as entries, one a lot. */
export const entriesOf = (bag) => Object.entries(bag || {}).flatMap(([id, n]) => (ITEMS[id] && n > 0 ? Array(Math.floor(n)).fill(id) : []));

/**
 * An NPC's hold, made up the first time it is wanted from what she was worth: her goods (a treasure galleon's treasure,
 * or what the loot table gives a ship of her kind), and her wealth (ship.cargo) as coin, a merchant's part of it.
 * From then on it is what she carries: ship.cargo is nothing, and what is taken out of it is gone from her.
 * Shaped like a crate ({ id, source, items, box }), so the inventory's take, leave and arrange work on it the same.
 */
export function holdOf(ship) {
  if (ship.hold) return ship.hold;
  const source = sourceOf(ship), trader = ship.ai?.role === 'trader' && !ship.treasure;
  const goods = { ...(ship.treasure || cargoLoot(source)) };
  // now and then a curiosity: what a ship of her kind carries (src/sim/rares.js), and the galleon always has one
  const place = ship.owner || ship.adrift ? null : ship.ai?.treasure || ship.treasure ? 'galleon' : RARE_SHIPS[ship.ai?.role];
  const r = place && rareFind(place);
  if (r) goods[r] = (goods[r] || 0) + 1;
  const entries = [...entriesOf(goods), ...goldEntries((ship.cargo || 0) * (trader ? TRADER_COIN : 1))];
  ship.cargo = 0; ship.treasure = null;
  ship.hold = { id: -ship.id, ship: ship.id, source: ship.name || source, items: bagOf(entries), box: boxOf(entries) };
  return ship.hold;
}

/** What is in a crate or a hold, lot by lot (what is left in each as it lies). */
export const lotsIn = (c) => (c?.items ? lootBox(c).layout.filter(Boolean) : []);
/** What a crate or a hold is worth. */
export const lootValue = (c) => lotsIn(c).reduce((n, e) => n + entryValue(e), 0);
/** What a ship carries is worth: her hold if it has been opened, else what it would be made of. */
export function holdValue(s) {
  if (s.hold) return lootValue(s.hold) + (s.cargo || 0);
  return Math.round(s.cargo || 0) + Object.entries(s.treasure || {}).reduce((a, [id, n]) => a + (ITEMS[id]?.price || 0) * n, 0);
}
/** Whether there is anything left in a ship's hold. */
export const holdEmpty = (s) => (s.hold ? !Object.keys(s.hold.items).length : (s.cargo || 0) < 1 && !Object.keys(s.treasure || {}).length);

/** How many crates a ship leaves when she goes down: one for a small hold, two for a middling one, three for a big one. */
export function crateCount(ship) {
  const cells = CLASSES[ship.cls]?.cargoSlots ?? ship.holdMax ?? 12;
  return cells <= 18 ? 1 : cells <= 40 ? 2 : 3;
}

/**
 * Crates with these lots in them, round (x, y): up to n, what she carried shared out evenly among them. Her coin is
 * split into equal shares, one to each crate (an odd piece or two to the poorest); her other things are dealt out the
 * biggest first, each to the crate with the least room taken (the least worth, where that is even), so each holds
 * about as much. None is empty unless `always` (a ship gone down or given up), which makes one crate even with nothing
 * to put in it, so every wreck can be searched and only a search shows it empty. Each lies where it was put for
 * world.wreckLife (the whole of a voyage), emptied or not (World.updateCrates). Returns them.
 */
export function dropCrates(world, x, y, entries, source, n = 1, always = false) {
  const all = entries.filter(Boolean), coin = goldIn(all);
  const goods = all.filter((e) => !isGold(e)).sort((a, b) => area(b) - area(a) || worthOf(b) - worthOf(a));
  const k = Math.max(1, Math.min(n, goods.length + coin));
  const parts = Array.from({ length: k }, () => ({ lots: [], room: 0, worth: 0 }));
  const least = () => parts.reduce((a, b) => (b.room < a.room || (b.room === a.room && b.worth < a.worth) ? b : a));
  for (const e of goods) { const p = least(); p.lots.push(e); p.room += area(e); p.worth += worthOf(e); }
  const share = Math.floor(coin / k);
  let odd = coin - share * k;
  for (const p of [...parts].sort((a, b) => a.worth - b.worth)) { const c = share + (odd > 0 ? 1 : 0); odd--; p.lots.push(...goldEntries(c)); p.worth += c; }
  const out = [], turn = Math.random() * Math.PI * 2;
  parts.forEach((part, i) => {
    if (!part.lots.length && !always) return;
    // a crate or two either side of where she went down, not on the shore
    let cx = x, cy = y;
    if (k > 1) {
      const a = turn + (i / k) * Math.PI * 2, r = 22 + Math.random() * 10;
      if (!world.chart || world.chart.dist(x + Math.cos(a) * r, y + Math.sin(a) * r) > 12) { cx = x + Math.cos(a) * r; cy = y + Math.sin(a) * r; }
    }
    const c = { id: world.nextCrate++, x: cx, y: cy, t0: world.t, source, items: bagOf(part.lots), box: boxOf(part.lots), wreck: true };
    world.crates.set(c.id, c);
    out.push(c);
  });
  return out;
}
const worthOf = entryValue;
const area = (e) => { const [w, h] = footprint(e); return w * h; };

/** The coin in a list of lots, cut by a share (what goes down with a ship sunk), as fresh piles with the rest. */
export function loseCoin(entries, share) {
  const coin = entries.reduce((n, e) => n + (e && isGold(e) ? entryLeft(e) : 0), 0);
  return [...entries.filter((e) => e && !isGold(e)), ...goldEntries(coin * (1 - share))];
}

/**
 * Why a captain cannot open this ship's hold now, or null: she must have struck her colors to someone (and not be
 * held in a boarding), or be the captain's own prize; and lie within LOOT_REACH with the captain's ship hove to beside her.
 */
export function holdBlocked(p, s) {
  const me = p.ship;
  if (!s || s.sinking || s.gone || p.inside) return 'She is gone';
  const open = (s.ai?.struck && !s.held) || s.prizeOf === p.id;
  if (!open) return 'She has not struck her colors';
  if (Math.hypot(s.x - me.x, s.y - me.y) > LOOT_REACH + s.half) return 'Come alongside her';
  if (Math.abs(me.speed) > LOOT_SPEED) return 'Heave to alongside her';
  return null;
}

/** The ships whose holds a captain could open from where she lies: struck ships and her own prizes, nearest first. */
export function openHolds(world, p) {
  const me = p.ship;
  if (p.inside || me.sinking) return [];
  return world.shipsNear(me.x, me.y, LOOT_REACH + 120)
    .filter((s) => s !== me && !s.sinking && ((s.ai?.struck && !s.held) || s.prizeOf === p.id) && Math.hypot(s.x - me.x, s.y - me.y) <= LOOT_REACH + s.half)
    .sort((a, b) => Math.hypot(a.x - me.x, a.y - me.y) - Math.hypot(b.x - me.x, b.y - me.y));
}

/** Lots put into a hold (or crate) among what is there, the box laid out afresh. */
export function addToHold(h, lots) {
  const all = [...lotsIn(h), ...lots.filter(Boolean)];
  h.items = bagOf(all); h.box = boxOf(all);
  return h;
}

/** An NPC takes one lot out of a ship's hold: its worth goes into her own cargo (she has no hold of lots). Returns its worth. */
export function takeOneLot(s, by) {
  const h = holdOf(s), box = lootBox(h), i = box.layout.findLastIndex(Boolean);
  if (i < 0) return 0;
  const e = box.layout[i], v = entryValue(e);
  box.layout[i] = null; add(h.items, entryId(e), -1);
  by.cargo = (by.cargo || 0) + v;
  return v;
}
