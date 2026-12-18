/** Individual vessel ownership. Compatibility inventory fields refer only to the active vessel. */
import { defaultLoadout, CLASSES, PLAYABLE, OWNABLE, computeStats } from '../ships.js';
export const FLEET_CAP = 5;
export const SERVICE_PRICE = 35;
export const CREW_PRICE = 8;
export function servicePrice(s, stats = s.stats) {
  const missing = Math.max(0, s.crewMax - s.crew);
  const spares = Math.max(0, (stats?.jury || 0) - (s.spares || 0));
  return missing || spares ? Math.max(SERVICE_PRICE, Math.ceil(missing * CREW_PRICE + spares * SERVICE_PRICE)) : 0;
}
/** What the yards ask for a whole hull, from a wreck: the port yards' rate for hull damage. */
export const REPAIR_RATE = 200;
/**
 * At home: the fee to make her whole. Your own carpenters patch the hull up to `patch` (the shipyard's patch level)
 * and her rigging and guns for nothing, so only the hull above that is paid for.
 */
export function repairPrice(s, patch = 0) {
  const missing = 100 - Math.max(s.hull, patch);
  return missing >= 0.5 ? Math.max(10, Math.round(missing / 100 * REPAIR_RATE)) : 0;
}
export const OWNED_CLASSES = ['sloop', 'brig', 'frigate'];
export const vessel = (profile, id = profile.fleet.activeId) => id === 'starter' ? profile.fleet.starter : profile.fleet.owned.find(v => v.id === id);
const record = (id, cls, loadout = defaultLoadout(cls)) => ({ id, cls, loadout: structuredClone(loadout), cargo: {}, layout: [], condition: null });
export function initFleet(profile, legacy) {
  if (!profile.fleet) {
    const inv = profile.inventory;
    const fleet = profile.fleet = { version: 1, nextId: 1, activeId: 'starter', owned: [], starter: record('starter', 'starter'), pendingLoss: null };
    if (legacy) {
      const cls = PLAYABLE.includes(profile.loadout?.cls) && profile.loadout.cls !== 'starter' ? profile.loadout.cls : 'sloop';
      const active = record('v' + fleet.nextId++, cls, profile.loadout || defaultLoadout(cls));
      active.cargo = inv.cargo; active.layout = inv.layout.cargo;
      active.condition = inv.raid?.ship || inv.dockedShip || null;
      fleet.owned.push(active); fleet.activeId = active.id;
      for (const other of new Set(inv.ships || [])) if (OWNED_CLASSES.includes(other) && other !== cls) fleet.owned.push(record('v' + fleet.nextId++, other, {cls:other,battery:'light',upgrades:[]}));
      fleet.migrationNotice = 'Your previous ships are separate vessels. Reserve hulls use light guns; stored equipment is unchanged.';
      if (inv.raid) inv.raid.vesselId = active.id;
    }
  }
  const active = vessel(profile);
  if (active && !profile.fleet.pendingLoss) bindVessel(profile, active);
}
export function bindVessel(profile, selected) {
  profile.fleet.activeId = selected.id;
  profile.loadout = structuredClone(selected.loadout);
  profile.inventory.cargo = structuredClone(selected.cargo);
  profile.inventory.layout.cargo = [...selected.layout];
}
export function snapshotVessel(p) {
  if (p.profile.fleet.pendingLoss) return;
  const active = vessel(p.profile);
  if (!active) return;
  active.loadout = structuredClone(p.ship.loadout);
  active.cargo = structuredClone(p.profile.inventory.cargo);
  active.layout = [...p.profile.inventory.layout.cargo];
  active.condition = p.ship.state();
}
export function buyVessel(profile, cls) {
  const fleet = profile.fleet;
  if (!OWNED_CLASSES.includes(cls)) return 'Unknown purchasable ship';
  if (fleet.owned.length >= FLEET_CAP) return 'Fleet full: five owned ships. Sell one in the Fleet tab to make room.';
  if (profile.gold < CLASSES[cls].value) return 'Not enough gold for that ship';
  const next = record('v' + fleet.nextId, cls);
  fleet.owned.push(next); fleet.nextId++; profile.gold -= CLASSES[cls].value;
  return null;
}
export function beginLoss(p) {
  const f = p.profile.fleet;
  if (f.pendingLoss) return;
  const id = f.activeId;
  f.pendingLoss = {vesselId:id,wasStarter:id==='starter',elapsed:0};
  if (id === 'starter') f.starter = record('starter','starter');
  else f.owned = f.owned.filter(v=>v.id!==id);
  p.profile.inventory.cargo = {}; p.profile.inventory.layout.cargo = [];
}
export function fleetSummary(p, guns) {
  if (!p.voyage?.done) snapshotVessel(p);
  const f=p.profile.fleet;
  return {activeId:f.activeId, capacity:FLEET_CAP, count:f.owned.length, migrationNotice:f.migrationNotice,
    vessels:[f.starter,...f.owned].map(v=>({id:v.id,cls:v.cls,loadout:v.loadout,cargo:v.cargo,hull:v.condition?.hull ?? 100,
      capacity:computeStats(v.loadout,guns(v.cls)).cargoSlots}))};
}

/** What Elias gives for a ship of the fleet: half what she costs new (her hull and rig: her fittings and hold come out first). */
export const SHIP_RESALE = 0.5;
export const resaleValue = (cls) => Math.round(SHIP_RESALE * (CLASSES[cls]?.value || 0));

/** Why a ship of the fleet cannot be sold just now, or null if she can. */
export function saleBlocked(profile, id) {
  const fleet = profile.fleet;
  if (!fleet || fleet.pendingLoss) return 'Sell ships at your hideout';
  if (id === 'starter') return 'The beginner boat is not for sale';
  if (!fleet.owned.some((v) => v.id === id)) return 'That vessel is not in your fleet';
  if (id === fleet.activeId) return 'Select another vessel before selling this one';
  return null;
}

/**
 * A ship taken as a prize joins the fleet, if there is a berth for her: her class, her guns and fittings as she was taken,
 * her condition (a prize crew, her hull as patched), and `lots` (entries) laid out in her own hold as far as it takes them.
 * hold: { cls, holdMax }. Returns { record, left: the lots her hold had no room for }, or null if the fleet is full or she
 * is not a class a captain can own.
 */
export function joinFleet(profile, cls, loadout, condition, lots, hold, putLot) {
  const fleet = profile.fleet;
  if (!fleet || fleet.owned.length >= FLEET_CAP || !OWNABLE.includes(cls) || cls === 'starter') return null;
  const next = record('v' + fleet.nextId++, cls, { cls, battery: loadout.battery, upgrades: [...loadout.upgrades] });
  const bag = { cargo: {}, layout: { cargo: [] } }, left = [];
  for (const e of lots) if (!putLot(bag, 'cargo', e, hold.holdMax, hold)) left.push(e);
  next.cargo = bag.cargo; next.layout = bag.layout.cargo.map((e) => e || null);
  next.condition = condition;
  fleet.owned.push(next);
  return { record: next, left };
}
