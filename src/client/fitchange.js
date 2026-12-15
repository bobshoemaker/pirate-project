/**
 * What a fitting would do for her: the stats a captain cares about, before and after, for the card shown over a battery
 * or an upgrade (the inventory's hover card, src/client/inventory.js). Shared stats come from computeStats in
 * src/ships.js, so the card says exactly what fitting it does in the game.
 *
 *   fitChange(loadout, guns, id, fitted) -> { title, note, rows: [{ label, change, good, better }], adds: [], loses: [] }
 *
 * better is how much better that number leaves her, as a ratio (1.1: a tenth better, 0.9: a tenth worse, whichever way
 * round the number goes), drawn as a gauge on the card as a mod's are; null where it is not a number that scales (the
 * shot she can fire, the points closer to the wind, the weight against her tonnage), which the card says in words only.
 *
 * id is an item id (battery_<id> or upgrade_<id>). fitted: it is the one fitted to her (a socket), so the card says what
 * it gives her against going without it (a battery, against medium guns). Otherwise it is one she could fit: what it
 * would change on her as she is, into a free socket of its kind or in place of what is in the first one.
 */
import { CLASSES, BATTERY, UPGRADES, SLOT_NAMES, computeStats, baseOf } from '../ships.js';

const MINUS = '−';
const signed = (n, unit = '%') => `${n > 0 ? '+' : MINUS}${Math.abs(n)}${unit}`;
// stats against one another: [label, value of the stats, higher is better]
const RELATIVE = [
  ['Speed', (s) => s.speed, true],
  ['Turning', (s) => s.turn, true],
  ['Acceleration', (s) => s.acceleration, true],
  ['Speed downwind', (s) => s.downwind, true],
  ['Helm response', (s) => s.helmResponse, true],
  ['Sail handling', (s) => s.handling / s.sailTime, true],
  ['Power', (s) => s.power, true],
  ['Reach', (s) => s.range, true],
  ['Accuracy', (s) => 1 / s.spread, true],
  ['Sail damage taken', (s) => s.rigDamage, false],
  ['Mast damage taken', (s) => s.mastDamage, false],
  ['Yards shot away', (s) => s.yardCrit, false],
  ['Raking harm', (s) => s.rakeResist, false],
  ['Fires starting', (s) => s.fireStart, false],
  ['Fire spreading', (s) => s.fireRate, false],
  ['Repairs', (s) => s.repair, true],
];
// what a fitting adds to what she can do, not a number
const FEATURES = {
  chasers: 'Chase guns, bow and stern (X)',
  swivels: 'Swivel guns: fire on their own at close range',
  marines: 'Musket fire into an enemy crew close by',
  boarder: 'Boarding at half hull',
  sailmaker: 'Patches torn sails at sea',
  surgeon: 'Saves some of the wounded',
  jury: 'A spare spar for a jury mast',
  heated: 'Red-hot round shot: 5× chance to start a fire',
  grapnels: 'Boards at 65% hull, from farther off',
  mortar: 'A mortar: bombs over land at the pointer (Z)',
  hoist: 'Changes shot without drawing loaded guns',
  ram: 'An iron ram: twice the harm bow first',
};

/** Compare and equip into the same socket. A different grade of an existing piece must replace it. */
export function fitTarget(loadout, id) {
  if (id.startsWith('battery_')) return { slot: 'battery', index: 0, old: loadout.battery };
  const up = id.slice(8), slot = UPGRADES[up]?.slot, limit = CLASSES[loadout.cls].slots[slot];
  if (!limit) return null;
  const same = loadout.upgrades.filter((x) => UPGRADES[x]?.slot === slot);
  const match = same.findIndex((x) => baseOf(x) === baseOf(up));
  const index = match >= 0 ? match : same.length < limit ? same.length : 0;
  return { slot, index, old: same[index] };
}

/** Keep a gain and a tradeoff in view. Ammo compatibility and larger capacity changes matter before small handling shifts. */
export function keyChanges(rows) {
  const priority = ['Shot', 'Hold cells', 'Crew berths', 'Hull', 'Armor', 'Power', 'Fires every', 'To windward'];
  const rank = (r) => priority.includes(r.label) ? 100 - priority.indexOf(r.label) : Math.abs((r.better ?? 1) - 1);
  const ordered = [...rows].sort((a, b) => rank(b) - rank(a));
  const result = ordered.slice(0, 3);
  const other = ordered.find((r) => r.good !== result[0].good);
  if (other && !result.includes(other)) result[2] = other;
  return result;
}

export function fitChange(loadout, guns, id, fitted = false) {
  const C = CLASSES[loadout?.cls];
  if (!C) return null;
  const battery = id.startsWith('battery_') ? id.slice(8) : null, up = id.startsWith('upgrade_') ? id.slice(8) : null;
  if (battery ? !BATTERY[battery] : !UPGRADES[up]) return null;
  let base = loadout, next = loadout, title, note = '';
  if (battery) {
    if (fitted) { base = { ...loadout, battery: 'medium' }; title = 'Against medium guns'; }
    else { next = { ...loadout, battery }; title = `Compared with ${BATTERY[loadout.battery].name}`; if (battery === loadout.battery) note = 'The same as the guns she has.'; }
  } else {
    const u = UPGRADES[up];
    if (fitted) { base = { ...loadout, upgrades: loadout.upgrades.filter((x) => x !== up) }; title = 'What it gives her'; }
    else {
      title = `On your ${C.name.toLowerCase()}`;
      if (!(C.slots[u.slot] > 0)) return { title, note: `A ${C.name.toLowerCase()} has no ${u.slot === 'hold' ? 'hold socket for a cargo upgrade' : SLOT_NAMES[u.slot].toLowerCase() + ' socket for it'}.`, rows: [], adds: [], loses: [] };
      if (loadout.upgrades.includes(up)) return { title, note: 'She has one fitted already.', rows: [], adds: [], loses: [] };
      const { old } = fitTarget(loadout, id);
      if (!old) next = { ...loadout, upgrades: [...loadout.upgrades, up] };
      else { next = { ...loadout, upgrades: loadout.upgrades.map((x) => (x === old ? up : x)) }; note = `In place of her ${UPGRADES[old].name.toLowerCase()}.`; }
    }
  }
  const a = computeStats(base, guns), b = computeStats(next, guns), rows = [];
  const ratio = (from, to, higher) => (from > 0 && to > 0 ? (higher ? to / from : from / to) : null);
  const absolute = (label, from, to, higher, fmt = String, better = ratio(from, to, higher)) => {
    if (fmt(from) !== fmt(to)) rows.push({ label, change: `${fmt(from)} → ${fmt(to)}`, good: (to > from) === higher, better });
  };
  absolute('Hull', a.hullMax, b.hullMax, true);
  // armor as the share of harm turned aside; on the gauge, how much less harm gets through
  absolute('Armor', Math.round((1 - a.armor) * 100), Math.round((1 - b.armor) * 100), true, (n) => n + '%', ratio(a.armor, b.armor, false));
  absolute('Fires every', a.reload, b.reload, false, (n) => n.toFixed(1) + 's');
  for (const [label, get, higher] of RELATIVE) {
    const n = Math.round((get(b) / get(a) - 1) * 100);
    if (n) rows.push({ label, change: signed(n), good: (n > 0) === higher, better: ratio(get(a), get(b), higher) });
  }
  const deg = Math.round((b.upwind - a.upwind) * 180 / Math.PI);
  if (deg) rows.push({ label: 'To windward', change: `${deg > 0 ? deg + '° closer' : -deg + '° further off'}`, good: deg > 0, better: null });
  absolute('Crew berths', a.crewMax, b.crewMax, true);
  absolute('Hold cells', a.cargoSlots, b.cargoSlots, true);
  const shot = (s) => s.ammoTypes.join(', ');
  if (shot(a) !== shot(b)) rows.push({ label: 'Shot', change: shot(b), good: b.ammoTypes.length >= a.ammoTypes.length, better: null });
  if (a.weight.toFixed(1) !== b.weight.toFixed(1)) rows.push({ label: 'Fittings', change: `${a.weight.toFixed(1)} → ${b.weight.toFixed(1)} / ${b.tonnage}t`, good: b.weight < a.weight, better: null });
  if (!fitted && b.load > 1.0001) note = (note ? note + ' ' : '') + `Too heavy for her: over her ${b.tonnage} tons.`;
  const adds = Object.keys(FEATURES).filter((k) => b[k] > a[k]).map((k) => FEATURES[k]);
  const loses = Object.keys(FEATURES).filter((k) => b[k] < a[k]).map((k) => FEATURES[k]);
  if (!rows.length && !adds.length && !loses.length && !note) note = battery === 'medium' && fitted ? 'The standard battery.' : 'No change to her.';
  return { title, note, rows, adds, loses };
}
