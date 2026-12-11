import { traderCommand } from './traders.js';
/** Persistent item ownership. All mutations are validated by the simulation. */
import { CLASSES, BATTERY, UPGRADES, defaultLoadout } from '../ships.js';
export const ITEMS = Object.freeze({
  repair: { name: 'Hull repair kit', kind: 'consumable', weight: 20, price: 35, description: 'Restore 30% hull and seal half the leaks. 15-second cooldown.' },
  repair_large: { name: 'Reinforced repair kit', kind: 'consumable', weight: 20, price: 95, description: 'Restore 55% hull and seal half the leaks. Shares the 15-second repair cooldown. No crew or mast repair.' },
  boost: { name: 'Sail stimulant', kind: 'consumable', weight: 10, price: 45, description: '25% more sailing speed for 20 seconds. Does not stack.' },
  jewels: { name: 'Emerald necklace', kind: 'loot', price: 240, icon: 'jewels', description: 'Gold filigree and a sea-green stone. A valuable find for the hideout merchant.' },
  fruit: { name: 'Tropical fruit', kind: 'loot', price: 28, icon: 'fruit', description: 'A crate of oranges and bananas. Trade goods to sell at home.' },
  pearls: { name: 'Pearl necklace', kind: 'loot', price: 80, icon: 'jewels', description: 'A string of lustrous pearls recovered from a merchant chest.' },
  // PC-005: supplies with one sharp job each, and valuables to make a hold worth defending.
  // Their icons borrow the placeholder art until each item has its own.
  oakum: { name: 'Tar & oakum', kind: 'consumable', weight: 10, price: 30, icon: 'repair', description: 'Caulk every shot hole: all leaks stop at once. No hull repair, no cooldown.' },
  sailcloth: { name: 'Sailcloth bundle', kind: 'consumable', weight: 10, price: 50, icon: 'hull', size: [2, 1], description: 'Patch shot-through canvas: every standing sail back to at least 60%. Cannot raise a fallen mast.' },
  buckets: { name: 'Sand & fire buckets', kind: 'consumable', weight: 10, price: 40, icon: 'repair', description: 'Smother any fire at once, and for 30 seconds fires start a quarter as often. Does not stack.' },
  medicine: { name: 'Surgeon’s chest', kind: 'consumable', weight: 10, price: 70, icon: 'crew', description: 'Patch up the injured: up to 15% of her complement back at their stations. Only at sea.' },
  powder: { name: 'Fine corned powder', kind: 'consumable', weight: 10, price: 60, icon: 'cannon', description: 'Her guns hit 20% harder for 45 seconds, broadside and chasers alike. Does not stack.' },
  doubloons: { name: 'Pouch of doubloons', kind: 'loot', price: 110, icon: 'jewels', description: 'Spanish gold, struck in Mexico. Small, heavy and worth a great deal.' },
  silver: { name: 'Silver ingots', kind: 'loot', price: 190, icon: 'jewels', size: [2, 1], description: 'Three bars of Potosí silver, stamped with the assayer’s mark.' },
  rum: { name: 'Cask of rum', kind: 'loot', price: 90, icon: 'fruit', size: [2, 2], description: 'Barbados rum by the hogshead. Bulky for what it fetches: worth it only with room to spare.' },
  idol: { name: 'Golden idol', kind: 'loot', price: 450, icon: 'jewels', size: [1, 2], description: 'A gold figure from the mainland, carried off by someone else first. A rare prize.' },
  treasure: { name: 'Plunder', kind: 'loot', weight: 1, price: 1, icon: 'jewels', description: 'Sell safely at the hideout for one gold per unit.' },
  ...Object.fromEntries(Object.entries(BATTERY).map(([id, v]) => ['battery_' + id, { name: v.name, kind: 'battery', weight: 30, price: id === 'light' ? 0 : v.value, description: v.desc }])),
  ...Object.fromEntries(Object.entries(UPGRADES).map(([id, v]) => ['upgrade_' + id, { name: v.name, kind: 'equipment', slot: v.slot, weight: Math.max(10, v.weight * 10), price: v.value, description: v.desc }])),
});
export const item = (id) => Object.hasOwn(ITEMS, id) ? ITEMS[id] : null;
/**
 * A layout entry is an item id, or the id with TURNED after it for an item
 * stowed a quarter turn round: its footprint is then [h, w]. Counts in the bags
 * are always kept by plain id.
 */
export const TURNED = '~';
export const entryId = (e) => typeof e === 'string' && e.endsWith(TURNED) ? e.slice(0, -1) : e;
export const isTurned = (e) => typeof e === 'string' && e.endsWith(TURNED);
// Dimensions are in grid cells. Equipment stations remain typed, single fittings.
export function footprint(entry) {
  const id = entryId(entry), d = item(id);
  const wh = d?.size ? d.size : d?.kind === 'battery' ? [2, id === 'battery_light' ? 1 : 2]
    : d?.kind === 'equipment' ? (d.slot === 'crew' ? [1, 2] : [2, 1])
    : id === 'fruit' ? [2, 1] : id === 'jewels' ? [2, 2] : [1, 1];
  return isTurned(entry) ? [wh[1], wh[0]] : wh;
}
/** The entry for an item stowed turned or not: a square item is never marked turned. */
export function turnEntry(entry, turned) {
  const id = entryId(entry), [w, h] = footprint(id);
  return turned && w !== h ? id + TURNED : id;
}
export const occupiedSlots = (bag) => Object.entries(bag).reduce((n, [id, count]) => { const [w,h] = footprint(id); return n + count*w*h; }, 0);
export const columns = (bag) => bag === 'cargo' ? 4 : 5;
export function cellsFor(id, index, bag, limit = Infinity) {
  const [w,h] = footprint(id), cols = columns(bag);
  if (index < 0 || index % cols + w > cols) return null;
  const cells = Array.from({length:h}, (_,y) => Array.from({length:w}, (_,x) => index+y*cols+x)).flat();
  if (cells.at(-1) >= limit || (bag === 'stash' && Math.floor(index/30) !== Math.floor(cells.at(-1)/30))) return null;
  return cells;
}
export function fits(layout, id, index, bag, limit = Infinity) {
  const cells = cellsFor(id,index,bag,limit); if (!cells) return false;
  const used = new Set(layout.flatMap((v,i) => v ? cellsFor(v,i,bag) || [] : []));
  return cells.every(i => !used.has(i));
}
export function pack(bag, name, limit = Infinity, previous = []) {
  const remaining = {...bag}, result = [], used = new Set();
  const place = (id,i) => {
    const cells = cellsFor(id,i,name,limit);
    if (!cells || cells.some(c=>used.has(c))) return false;
    cells.forEach(c=>used.add(c)); result[i]=id; return true;
  };
  previous.forEach((e,i) => { const id = entryId(e); if (typeof e === 'string' && Object.hasOwn(remaining, id) && remaining[id] > 0 && place(e,i)) remaining[id]--; });
  const ids = Object.keys(remaining).sort((a,b) => occupiedSlots({[b]:1})-occupiedSlots({[a]:1}) || footprint(b)[1]-footprint(a)[1]);
  for (const id of ids) {
    let i=0;
    for (let n=0;n<remaining[id];n++) {
      const end = Number.isFinite(limit) ? limit : result.length+30;
      while (i<end && !place(id,i)) i++;
      if (i===end) return null;
      i++;
    }
  }
  return Array.from(result, id => id || null);
}
export const canPack = (bag, capacity) => !!pack(bag, 'cargo', capacity);

export const weight = occupiedSlots; // Compatibility for existing HUD consumers.
export function cleanBag(bag) {
  return Object.fromEntries(Object.entries(bag || {}).filter(([id, n]) => item(id) && Number.isSafeInteger(n) && n > 0 && n <= 1000000));
}
export function add(bag, id, n) { bag[id] = (bag[id] || 0) + n; if (!bag[id]) delete bag[id]; }
export function initInventory(profile) {
  if (!profile.inventory) {
    profile.loadout ||= defaultLoadout('sloop');
    profile.inventory = { version: 2, stash: { repair: 4, boost: 3, upgrade_stern: 1, upgrade_swivels: 1 }, cargo: {}, ships: [profile.loadout.cls], raid: null };
  }
  const inv = profile.inventory;
  inv.stash = cleanBag(inv.stash); inv.cargo = cleanBag(inv.cargo);
  inv.ships = [...new Set((inv.ships || []).filter((id) => ['sloop', 'brig', 'frigate'].includes(id)))];
  if (!inv.ships.includes(profile.loadout.cls)) inv.ships.push(profile.loadout.cls);
  inv.layout ||= { stash: [], cargo: [] };
  return inv;
}
export function equipmentIds(loadout) { return ['battery_' + loadout.battery, ...loadout.upgrades.map((id) => 'upgrade_' + id)]; }
/** Stage an equipment exchange first, so invalid drafts never consume anything. */
export function exchange(stash, oldLoadout, nextLoadout) {
  const next = { ...stash };
  for (const id of equipmentIds(oldLoadout)) add(next, id, 1);
  for (const id of equipmentIds(nextLoadout)) {
    if (!next[id]) return null;
    add(next, id, -1);
  }
  return next;
}
const SAIL_PATCH = 60, CREW_TREAT = 0.15;
/** A ship's canvas as hit points of the sails still standing; works on a live Ship or on its state() snapshot. */
const standingSails = (s) => s.rigs ? s.rigs.filter((r) => !r.felled).map((r) => r.hp) : (s.rigHp || []);
/**
 * What each consumable does. blocked(ship, home) says why it can't be used now
 * (or nothing): the server refuses with it, the inventory greys out the button.
 * It reads only what a ship's state() snapshot carries, so both can ask.
 */
export const CONSUMABLES = {
  repair: {
    blocked: (s) => s.repairCooldown > 0 ? 'Repair kit is cooling down' : s.hull >= 100 && s.leak <= 0 ? 'No hull repairs needed' : null,
    apply: (s) => { s.hull = Math.min(100, s.hull + 30); s.leak *= 0.5; s.repairCooldown = 15; },
  },
  repair_large: {
    blocked: (s) => CONSUMABLES.repair.blocked(s),
    apply: (s) => { s.hull = Math.min(100, s.hull + 55); s.leak *= 0.5; s.repairCooldown = 15; },
  },
  boost: {
    blocked: (s, home) => home ? 'Use the speed boost during a raid' : s.boostLeft > 0 ? 'Speed boost is already active' : null,
    apply: (s) => { s.boostLeft = 20; },
  },
  oakum: {
    blocked: (s) => s.leak > 0 ? null : 'She is not leaking',
    apply: (s) => { s.leak = 0; },
  },
  sailcloth: {
    blocked: (s) => standingSails(s).some((hp) => hp < SAIL_PATCH) ? null : 'Her standing canvas is sound enough',
    apply: (s) => { for (const r of s.rigs) if (!r.felled) r.hp = Math.max(r.hp, SAIL_PATCH); },
  },
  buckets: {
    blocked: (s, home) => home ? 'Keep the buckets for a voyage' : s.dousedLeft > 0 ? 'The buckets are already standing by' : null,
    apply: (s) => { s.fire = 0; s.dousedLeft = 30; },
  },
  medicine: {
    blocked: (s, home) => home ? 'Recrew at home instead' : s.crew >= s.crewMax ? 'No hands need the surgeon' : null,
    apply: (s) => { s.crew = Math.min(s.crewMax, s.crew + Math.ceil(s.crewMax * CREW_TREAT)); },
  },
  powder: {
    blocked: (s, home) => home ? 'Save the powder for a fight' : s.powderLeft > 0 ? 'Fine powder is already in the guns' : null,
    apply: (s) => { s.powderLeft = 45; },
  },
};
/** Why this consumable can't be used now on this ship, or null when it can. */
export function useBlocked(id, ship, home) {
  const c = Object.hasOwn(CONSUMABLES, id) ? CONSUMABLES[id] : null;
  return c ? c.blocked(ship, !!home) : 'Unknown consumable effect';
}

function performCommand(world, p, msg, say) {
  const inv = p.profile.inventory, ship = p.ship, def = item(msg.item);
  const qty = msg.qty === undefined ? 1 : msg.qty;
  if (!Number.isSafeInteger(qty) || qty < 1 || qty > 1000000) return say('Choose a positive whole quantity');
  if (ship.sinking) return say('The ship is sinking');
  if (msg.action === 'use') {
    if (!def || def.kind !== 'consumable' || !inv.cargo[msg.item]) return say('That consumable is not aboard');
    const why = useBlocked(msg.item, ship, p.inside);
    if (why) return say(why);
    CONSUMABLES[msg.item].apply(ship);
    add(inv.cargo, msg.item, -1); return say(`${def.name} used`);
  }
  if (msg.action === 'move' || msg.action === 'reorder') {
    const source = msg.source || msg.bag, destination = msg.destination || msg.bag, {from,to} = msg;
    if (![source,destination].every(b => ['cargo','stash'].includes(b)) || (!p.inside && (source !== 'cargo' || destination !== 'cargo'))) return say('Return home to access storage');
    const a = [...inv.layout[source]], b = source === destination ? a : [...inv.layout[destination]];
    const limit = name => name === 'cargo' ? ship.holdMax : Math.max(30,inv.layout[name].length+30);
    if (!Number.isInteger(from) || !Number.isInteger(to) || !a[from] || from<0 || to<0 || to>=limit(destination)) return say('Invalid item slot');
    const moving=typeof msg.turned === 'boolean' ? turnEntry(a[from], msg.turned) : a[from], displaced=b[to] || null;
    if (source === destination && from === to && moving === a[from]) return;
    a[from]=null; b[to]=null;
    if (!fits(b,moving,to,destination,limit(destination))) return say('Item needs a clear rectangle of cargo slots');
    b[to]=moving;
    if (displaced && !fits(a,displaced,from,source,limit(source))) return say('The swapped item does not fit');
    if (displaced) a[from]=displaced;
    if (source !== destination) {
      add(inv[source],entryId(moving),-1); add(inv[destination],entryId(moving),1);
      if (displaced) { add(inv[destination],entryId(displaced),-1); add(inv[source],entryId(displaced),1); }
    }
    inv.layout[source]=a; inv.layout[destination]=b;
    return say('Item moved');
  }
  if (msg.action === 'rotate') {
    // a quarter turn where it lies: the cargo at sea, the stash only at home
    const name = msg.bag, at = msg.index;
    if (!['cargo','stash'].includes(name) || (!p.inside && name !== 'cargo')) return say('Return home to access storage');
    const cells = [...inv.layout[name]], limit = name === 'cargo' ? ship.holdMax : Math.max(30,cells.length+30);
    if (!Number.isInteger(at) || at < 0 || !cells[at]) return say('Invalid item slot');
    const turned = turnEntry(cells[at], !isTurned(cells[at]));
    if (turned === cells[at]) return;
    cells[at] = null;
    if (!fits(cells, turned, at, name, limit)) return say('No room to turn it there');
    cells[at] = turned; inv.layout[name] = cells;
    return say('Item turned');
  }
  if (!p.inside) return say('Return to your hideout to manage the stash and equipment');
  if (msg.action === 'equip') {
    if (!def || !['battery', 'equipment'].includes(def.kind) || !['cargo', 'stash'].includes(msg.source) || !inv[msg.source][msg.item]) return say('That equipment is not available');
    const kind = def.kind === 'battery' ? 'battery' : def.slot;
    if (msg.slot !== kind) return say('This item does not fit that equipment slot');
    const next = structuredClone(ship.loadout), index = msg.index;
    const limit = kind === 'battery' ? 1 : CLASSES[ship.cls].slots[kind];
    if (!Number.isInteger(index) || index < 0 || index >= limit) return say('This ship has no such slot');
    if (kind === 'battery') next.battery = msg.item.slice(8);
    else {
      const old = next.upgrades.filter((id) => UPGRADES[id].slot === kind)[index];
      if (old) next.upgrades.splice(next.upgrades.indexOf(old), 1, msg.item.slice(8));
      else next.upgrades.push(msg.item.slice(8));
    }
    const stash = { ...inv.stash }, cargo = { ...inv.cargo };
    if (msg.source === 'cargo') { add(inv.cargo, msg.item, -1); add(inv.stash, msg.item, 1); }
    if (!world.shipyard(p, next, say)) { inv.stash = stash; inv.cargo = cargo; }
    return;
  }
  if (msg.action === 'unequip') {
    if (!def || def.kind !== 'equipment' || !ship.loadout.upgrades.includes(msg.item.slice(8)) || !['stash', 'cargo'].includes(msg.destination)) return say('That item cannot be removed');
    if (msg.destination === 'cargo' && occupiedSlots(inv.cargo) + occupiedSlots({[msg.item]:1}) > ship.holdMax) return say('Cargo slots are full');
    const slots = inv.layout[msg.destination];
    if (msg.to !== undefined && (!Number.isInteger(msg.to) || msg.to < 0 || msg.to >= (msg.destination === 'cargo' ? ship.holdMax : Math.max(30, slots.length + 30)) || !fits(slots,msg.item,msg.to,msg.destination,msg.destination === 'cargo' ? ship.holdMax : Infinity))) return say('Choose an empty item slot');
    const oldStash = { ...inv.stash }, oldCargo = { ...inv.cargo };
    // Reserve the destination cell before checking a smaller hold after removal.
    if (msg.destination === 'cargo') add(inv.cargo, msg.item, 1);
    const next = { ...ship.loadout, upgrades: ship.loadout.upgrades.filter((id) => id !== msg.item.slice(8)) };
    if (!world.shipyard(p, next, say)) { inv.stash = oldStash; inv.cargo = oldCargo; }
    else {
      if (msg.destination === 'cargo') add(inv.stash, msg.item, -1);
      syncLayout(inv, ship.holdMax);
      if (msg.to !== undefined && msg.to < (msg.destination === 'cargo' ? ship.holdMax : Infinity)) {
        const cells = inv.layout[msg.destination], from = cells.lastIndexOf(msg.item);
        if (from >= 0 && !cells[msg.to]) { cells[from] = null; while (cells.length <= msg.to) cells.push(null); cells[msg.to] = msg.item; }
      }
    }
    return;
  }

  if (msg.action === 'service') return world.serviceVessel(p, say);
  if (['buy','sell','ship','deliver'].includes(msg.action)) return traderCommand(world,p,msg,say);
  if (msg.action === 'selectShip') return world.selectVessel(p, msg.item, say);
  if (!def) return say('Unknown item');
  if (msg.action === 'load' || msg.action === 'unload') {
    const [from, to] = msg.action === 'load' ? [inv.stash, inv.cargo] : [inv.cargo, inv.stash];
    if ((from[msg.item] || 0) < qty) return say('Not enough items');
    if (msg.action === 'load' && (!canPack({...inv.cargo, [msg.item]:(inv.cargo[msg.item] || 0)+qty}, ship.holdMax - ship.cargo))) return say('Not enough cargo space');
    add(from, msg.item, -qty); add(to, msg.item, qty);
  } else return say('Unknown inventory action');
  say('Inventory updated');
}

/** Retain grid positions while reconciling quantities changed by looting or equipment. */
export function syncLayout(inv, capacity = Infinity) {
  inv.layout ||= {cargo:[],stash:[]};
  for (const name of ['cargo','stash']) {
    const limit = name === 'cargo' ? capacity : Infinity;
    inv.layout[name] = pack(inv[name],name,limit,inv.layout[name]) || pack(inv[name],name,limit) || pack(inv[name],name);
  }
}
export function inventoryCommand(world, p, msg, say) {
  syncLayout(p.profile.inventory, p.ship.holdMax);
  const result = performCommand(world, p, msg, say);
  syncLayout(p.profile.inventory, p.ship.holdMax);
  return result;
}
export function iconFor(id) {
  const d = item(id);
  if (!d) return 'repair';
  if (d.icon) return d.icon;
  if (d.kind === 'battery' || d.slot === 'guns') return 'cannon';
  if (d.slot === 'crew') return 'crew';
  if (d.slot === 'hull' || d.slot === 'rig' || d.slot === 'hold') return 'hull';
  return d.kind === 'loot' ? 'jewels' : 'repair';
}
/**
 * What else a crate may hold besides its raidLoot: one roll for one extra find
 * (or none). Kept apart from raidLoot so its odds stand as they were.
 */
export function bonusLoot(source, roll = Math.random()) {
  const table = {
    'Merchant ship': [[0.18, 'rum'], [0.30, 'silver'], [0.38, 'doubloons'], [0.52, 'oakum'], [0.62, 'sailcloth']],
    'Pirate ship': [[0.22, 'doubloons'], [0.34, 'powder'], [0.44, 'buckets'], [0.52, 'medicine'], [0.56, 'idol'], [0.64, 'rum']],
    Wreck: [[0.10, 'doubloons'], [0.22, 'oakum'], [0.30, 'sailcloth']],
  }[source] || [];
  const hit = table.find(([p]) => roll < p);
  return hit ? { [hit[1]]: 1 } : {};
}
/**
 * A crate's whole contents. A search takes items in order while they fit, so a
 * dense valuable (80 gold a cell or more) goes first, not behind the fruit.
 */
export function crateLoot(source, roll = Math.random(), bonus = Math.random()) {
  const extra = bonusLoot(source, bonus), base = raidLoot(source, roll);
  const valuable = Object.keys(extra).some((id) => ITEMS[id].kind === 'loot' && ITEMS[id].price / occupiedSlots({ [id]: 1 }) >= 80);
  return valuable ? { ...extra, ...base } : { ...base, ...extra };
}
export function raidLoot(source, roll = Math.random()) {
  if (source === 'Merchant ship') return { fruit: 2, pearls: 1, ...(roll < 0.20 ? { battery_medium: 1 } : roll < 0.35 ? { upgrade_canvas: 1 } : { repair: 1 }) };
  if (source === 'Pirate ship') return { jewels: 1, boost: 1, [roll < 0.5 ? 'upgrade_swivels' : 'upgrade_gunners']: 1 };
  const bonus = roll < 0.20 ? 'upgrade_stern' : roll < 0.40 ? 'upgrade_carpenter' : roll < 0.60 ? 'upgrade_hold' : roll < 0.80 ? 'jewels' : null;
  return { fruit: 1, repair: 1, ...(bonus ? { [bonus]: 1 } : {}) };
}
