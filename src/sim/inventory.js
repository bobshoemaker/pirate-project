import { traderCommand } from './traders.js';
import { partCommand } from './parts.js';
/** Persistent item ownership. All mutations are validated by the simulation. */
import { CLASSES, BATTERY, UPGRADES, WORK, MOUNTS, GRADES, SOUND, defaultLoadout, baseOf, workFits, withWork, withGrade, gradeOf, workOf, pieceOf, pieceId } from '../ships.js';
import { STORE_USE } from './ship.js';
import { RARE_ITEMS, LEGENDARY } from './rares.js';
const PACKING = { battery_falconet: {size:[2,1],weight:20}, battery_culverin: {size:[3,2],weight:45}, upgrade_ribs: {size:[2,2]}, upgrade_ironbands: {size:[2,2]}, upgrade_racing: {size:[3,1]} };
// Equipment with a model of its own (tools/build_equipment.py): its picture is assets/inventory/<id>.png, stood in its
// cells like the supplies. Every gun and fitting has one now; iconFor()'s shared icons are only a fallback.
const MODELED = new Set(['battery_light', 'battery_falconet', 'battery_medium', 'battery_heavy', 'battery_long', 'battery_carronade', 'battery_culverin',
  ...['ribs', 'ironbands', 'oak', 'copper', 'stern', 'bulkheads', 'pumps', 'magazine', 'maneuvering', 'sprinter', 'racing', 'canvas', 'studding', 'spars', 'slings', 'tight', 'chasers', 'swivels', 'locks', 'furnace', 'grapnels', 'mortar', 'hoist', 'ram',
    'quarters', 'gunners', 'carpenter', 'sailmaker', 'surgeon', 'marines', 'bosun', 'hold', 'strongbox'].map((id) => 'upgrade_' + id)]);
const modeled = (id) => MODELED.has(id) ? { icon: id } : {};
const PLAIN_ITEMS = ({
  repair: { name: 'Hull repair kit', kind: 'consumable', weight: 20, price: 35, icon: 'repair', description: 'Restores 30% of your hull. After using one, wait 15 seconds before the next repair kit.' },
  repair_large: { name: 'Reinforced repair kit', kind: 'consumable', weight: 20, price: 95, icon: 'repair_large', description: 'Restores 55% of your hull. Uses the same 15-second wait as the small kit. Mends the hull only: not the crew, sails or masts.' },
  boost: { name: 'Sail stimulant', kind: 'consumable', weight: 10, price: 45, icon: 'boost', description: 'Your ship sails 25% faster for 20 seconds. Using a second one while it lasts does nothing.' },
  // stores for what a fight does to her besides holing the hull (CONSUMABLES below; their numbers are STORE_USE in
  // src/sim/ship.js). Buckets, canvas, the chest and the spar keep the hands busy a while: one of them at a time
  fire_buckets: { name: 'Fire buckets', kind: 'consumable', weight: 12, price: 40, icon: 'fire_buckets', description: 'Puts out a small fire at once and cuts a big one nearly in half. For the next 20 seconds the wet deck makes the rest burn out faster, and new fires start half as often. Keeps the crew busy for 8 seconds.' },
  canvas_bolt: { name: 'Bolt of canvas', kind: 'consumable', size: [2,1], weight: 15, price: 55, icon: 'canvas_bolt', description: 'Repairs every sail that is still standing by 35% of its strength. Works even without a sailmaker. Keeps the crew busy for 8 seconds.' },
  surgeon_chest: { name: 'Surgeon’s chest', kind: 'consumable', size: [2,1], weight: 12, price: 140, icon: 'surgeon_chest', description: 'Sends all your wounded crew straight back to work, as many as there are empty places. Keeps the crew busy for 8 seconds.' },
  spare_spar: { name: 'Spare spar', kind: 'consumable', size: [3,1], weight: 30, price: 120, icon: 'spare_spar', description: 'Puts up a temporary mast where one was shot down. The fallen mast must be cut away first. Works even without the Spare spars fitting. The new mast is weak and its sails start at 30%. Keeps the crew busy for 8 seconds.' },
  grog: { name: 'Grog ration', kind: 'consumable', weight: 15, price: 50, icon: 'grog', description: 'For 30 seconds your guns reload 20% faster and your boarders fight 20% harder. Only at sea.' },
  smoke_pots: { name: 'Smoke pots', kind: 'consumable', weight: 8, price: 90, icon: 'smoke_pots', description: 'Hides your ship in thick smoke for 15 seconds. Enemy shots aimed at you scatter far more widely, and their swivels and muskets hit less.' },
  tallow: { name: 'Cask of tallow', kind: 'consumable', weight: 14, price: 60, icon: 'tallow', description: 'For 60 seconds your ship sails 12% faster, speeds up quicker and loses only half as much speed in turns.' },
  powder_keg: { name: 'Powder keg', kind: 'consumable', weight: 18, price: 75, icon: 'powder_keg', description: 'A floating bomb you drop behind your ship. After a few seconds it is ready, and it explodes when any ship touches it, yours too. A cannonball or an explosion close by also sets it off, and it blows up on its own after 40 seconds.' },
  // Trade goods (kind 'loot'). Each is wanted by one trader at the hideout (src/sim/traders.js GOOD_BUYERS), who pays
  // its full price for it; Old Tom fences any of them, for less. What each is found in: src/sim/inventory.js GOODS_FINDS,
  // the raids' SITE_GOODS, the parties' finds ashore (src/sim/settlements.js) and the treasure galleon's hold.
  // Mara Vane, the shipwright
  iron: { name: 'Salvaged iron', kind: 'loot', size: [2,1], weight: 35, price: 60, icon: 'iron', description: 'Old fastenings and ballast pigs from a wreck: heavy and worth little, except to a shipwright.' },
  mahogany: { name: 'Mahogany logs', kind: 'loot', size: [3,1], weight: 45, price: 95, icon: 'mahogany', description: 'Hard red timber cut ashore: long and heavy. A shipwright builds with it.' },
  pine_tar: { name: 'Pine tar barrel', kind: 'loot', size: [1,1], weight: 25, price: 45, icon: 'pine_tar', description: 'Pitch for paying seams and tarring rigging: small, but heavy for what it is worth.' },
  // Inez Salcedo, the quartermaster
  fruit: { name: 'Tropical fruit', kind: 'loot', size: [2,1], price: 28, icon: 'fruit', description: 'Cheap and bulky, but a quartermaster always needs fresh food for the next voyage.' },
  sugar: { name: 'Sugar loaves', kind: 'loot', size: [2,1], weight: 25, price: 40, icon: 'sugar', description: 'Cones of brown sugar wrapped in paper: bulky, cheap, and wanted for a ship’s stores.' },
  spices: { name: 'Spice chest', kind: 'loot', size: [2,1], weight: 15, price: 140, icon: 'spices', description: 'Pepper, cloves and nutmeg: valuable for the room it takes, and kept by a quartermaster.' },
  // Elias Rook, the fleet broker
  silk: { name: 'Silk bolts', kind: 'loot', size: [3,1], weight: 12, price: 220, icon: 'silk', description: 'Light and valuable cloth. Press R while carrying it to turn it and fit it into a crowded hold.' },
  indigo: { name: 'Indigo cakes', kind: 'loot', size: [1,1], weight: 8, price: 150, icon: 'indigo', description: 'Blue dye pressed into cakes: tiny, light and dear. Fine goods for a broker’s buyers.' },
  cacao: { name: 'Cacao sacks', kind: 'loot', size: [2,1], weight: 20, price: 75, icon: 'cacao', description: 'Sacks of cacao beans, for chocolate in the colonies’ houses: middling value for the room.' },
  // Nessa Bell, the crew recruiter
  rum: { name: 'Rum cask', kind: 'loot', size: [2,2], weight: 45, price: 110, icon: 'rum', description: 'A full cask of island rum: big and heavy, and the surest way to good hands at the hideout.' },
  tobacco: { name: 'Tobacco bales', kind: 'loot', size: [2,1], weight: 18, price: 85, icon: 'tobacco', description: 'Cured leaf in bales: what a crew wants after the rum.' },
  // Old Tom, the fence
  jewels: { name: 'Emerald necklace', kind: 'loot', size: [1,1], weight: 3, price: 240, icon: 'jewels', description: 'Gold and green stones: small and very valuable. A fence asks no questions.' },
  pearls: { name: 'Pearl necklace', kind: 'loot', size: [1,1], weight: 3, price: 80, icon: 'pearls', description: 'A string of pearls: small and valuable. A fence asks no questions.' },
  silver: { name: 'Silver bars', kind: 'loot', size: [1,1], weight: 30, price: 320, icon: 'silver', description: 'Cast bars from a fort’s strongroom or a treasure galleon: the most value a cell of hold can carry.' },
  // Rare finds (src/sim/rares.js): curiosities from one kind of place each, wanted by a trader nobody names
  ...RARE_ITEMS,
  // Supplies for a voyage (sprite stacks and icons: tools/build_supplies.py); count is how many a full lot holds (shown
  // on its cell), unit what they are. Shot comes in lots of one cell each, so a captain chooses how many to carry; planks
  // in three sizes. Shot is used up as the guns fire (spendAmmo): the count says how much is left in a lot
  round_shot_1: { count: 24, unit: 'balls', name: 'Round shot', kind: 'supply', size: [1,1], weight: 10, price: 12, icon: 'round_shot_1', description: 'Plain iron cannonballs, best for making holes in a hull. Each gun uses one ball every time it fires.' },
  chain_shot_1: { count: 8, unit: 'shot', name: 'Chain shot', kind: 'supply', size: [1,1], weight: 8, price: 20, icon: 'chain_shot_1', description: 'Two balls joined by a chain. They spin through the air and tear sails and ropes, slowing the enemy down.' },
  grapeshot_1: { count: 6, unit: 'stands', name: 'Grapeshot', kind: 'supply', size: [1,1], weight: 6, price: 16, icon: 'grapeshot_1', description: 'A bag of small iron balls that spread out like a giant shotgun blast. Best against the enemy’s crew at close range.' },
  swivel_shot_1: { count: 12, unit: 'charges', name: 'Swivel shot', kind: 'supply', size: [1,1], weight: 5, price: 10, icon: 'swivel_shot_1', description: 'Ammunition for swivel guns, and the only thing they can fire. Each charge is a handful of small lead balls.' },
  mortar_shell_1: { count: 4, unit: 'shells', name: 'Mortar shells', kind: 'supply', size: [1,1], weight: 16, price: 40, icon: 'mortar_shell_1', description: 'Ammunition for the mortar, and the only thing it can fire. Each shell is a hollow iron ball full of powder, with a fuse that sets it off where it lands.' },
  planks_1: { count: 3, unit: 'boards', name: 'Planks', kind: 'supply', size: [2,1], weight: 10, price: 20, icon: 'planks_1', description: 'A few sawn boards. Not used for repairs yet: for now they are cargo to sell.' },
  planks_2: { count: 8, unit: 'boards', name: 'Stack of planks', kind: 'supply', size: [3,1], weight: 25, price: 55, icon: 'planks_2', description: 'A stack of eight boards. Not used for repairs yet: for now they are cargo to sell.' },
  planks_3: { count: 15, unit: 'boards', name: 'Bundle of planks', kind: 'supply', size: [3,2], weight: 50, price: 110, icon: 'planks_3', description: 'A bundle of fifteen boards. Not used for repairs yet: for now they are cargo to sell.' },
  // Plunder in gold: coins in piles, each a lot of one cell whose count is how much gold is left in it, COIN_PILE at most, as shot is in lots. It looks a handful, a heap or a mound as it fills (coinArt).
  // Coin comes home as gold to the captain's name (takeGold). A chest to carry more in less room is meant to come later,
  // as something a captain brings
  coin: { count: 100, unit: 'gold', name: 'Gold', kind: 'gold', size: [1,1], weight: 5, price: 100, icon: 'gold_3', description: 'Gold coins, up to 100 to a pile. They are yours once you get them home.' },
  ...Object.fromEntries(Object.keys(BATTERY).map((id) => ['battery_' + id, batteryItem(id)])),
  ...Object.fromEntries(Object.keys(UPGRADES).map((id) => ['upgrade_' + id, upgradeItem(id)])),
  ...Object.fromEntries(Object.keys(WORK).map((w) => ['part_' + w, partItem(w)])),
});
/**
 * A battery as an item, in any condition and with any mods (src/ships.js): it takes the plain one's room and picture,
 * and goes by the plain one's name (its condition and mods are shown beside it).
 */
function batteryItem(id) {
  const v = BATTERY[id], b = baseOf(id), plain = BATTERY[b];
  return { name: plain.name, kind: 'battery', weight: 30, price: b === 'light' ? Math.max(0, v.value - plain.value) : v.value, description: v.desc + ' Ammo: ' + v.ammoTypes.map(a => ({round:'round shot',chain:'chain shot',grape:'grapeshot'})[a]).join(', ') + '.', ...PACKING['battery_'+b], ...modeled('battery_'+b), ...pieceFields(id, 'battery_' + b) };
}
function upgradeItem(id) {
  const v = UPGRADES[id], b = baseOf(id);
  return { name: UPGRADES[b].name, kind: 'equipment', slot: v.slot, weight: Math.max(10, v.weight * 10), price: v.value, description: v.desc, ...PACKING['upgrade_'+b], ...modeled('upgrade_'+b), ...pieceFields(id, 'upgrade_' + b) };
}
/** A part (src/sim/parts.js): a thing of its own, a cell's worth, that goes into a gun's or a fitting's socket. */
function partItem(w) {
  const W = WORK[w];
  const fits = W.on.map((m) => MOUNTS[m]).join(' or ');
  // the guns and fittings it goes into, as their item ids: the card under the pointer lists them under a ruby socket
  const fitsInto = [...Object.keys(BATTERY).filter((b) => workFits(w, BATTERY[b], null)).map((b) => 'battery_' + b),
    ...Object.keys(UPGRADES).filter((u) => workFits(w, null, UPGRADES[u])).map((u) => 'upgrade_' + u)];
  const pieces = fitsInto.map((id) => (id.startsWith('battery_') ? BATTERY : UPGRADES)[id.replace(/^[a-z]+_/, '')].name);
  return { name: W.name, kind: 'part', fits, fitsInto, about: W.about, what: W.what, part: w, ...(W.sold ? {} : { found: true }), size: [1, 1], weight: 4, price: W.price, icon: 'part_' + w,
    description: `${W.about} Fits ${fits}: ${pieces.join(', ')}.` };
}
/** What every battery and fitting item has: its condition (grade: how many mods it takes) and the mods on it (work). */
function pieceFields(id, plain) { return { grade: gradeOf(id), work: workOf(id), ...(/[+#]/.test(id) ? { base: plain } : {}) }; }
/** The condition of a piece in words: Worn, Sound, Pristine. */
export const gradeName = (id) => GRADES[item(id)?.grade ?? SOUND]?.name || '';
/**
 * Everything a captain can own, by id. A modified battery or fitting ('battery_long+bored', 'upgrade_ribs+fine') is an
 * item of its own, made when it is first asked for, as BATTERY and UPGRADES make its numbers; only the plain ones are
 * listed (Object.keys).
 */
const moddedItems = new Map();
export const ITEMS = new Proxy(PLAIN_ITEMS, {
  get: (t, k) => (typeof k === 'string' ? itemDef(k) : t[k]),
  has: (t, k) => (typeof k === 'string' ? itemDef(k) !== undefined : k in t),
  getOwnPropertyDescriptor: (t, k) => {
    if (typeof k !== 'string' || Object.hasOwn(t, k)) return Object.getOwnPropertyDescriptor(t, k);
    const v = itemDef(k);
    return v === undefined ? undefined : { value: v, writable: false, enumerable: false, configurable: true };
  },
  set: () => false, defineProperty: () => false, deleteProperty: () => false,
});
function itemDef(k) {
  if (Object.hasOwn(PLAIN_ITEMS, k)) return PLAIN_ITEMS[k];
  if (!/[+#]/.test(k)) return undefined;
  if (!moddedItems.has(k)) {
    const kind = k.startsWith('battery_') ? 'battery' : k.startsWith('upgrade_') ? 'upgrade' : null, id = kind && k.slice(8);
    const ok = kind === 'battery' ? Object.hasOwn(BATTERY, id) : kind === 'upgrade' ? Object.hasOwn(UPGRADES, id) : false;
    moddedItems.set(k, ok ? Object.freeze(kind === 'battery' ? batteryItem(id) : upgradeItem(id)) : undefined);
  }
  return moddedItems.get(k);
}
/** The plain item a modified one was made from ('battery_long+bored' is 'battery_long'); a plain one is itself. */
/**
 * Debug: what the debug panel can hand a captain, in its order: every battery, every fitting and every consumable,
 * plain. debugItem(id, grade) is the id of one in a condition (GRADES), or null for anything else.
 */
export const DEBUG_KINDS = Object.freeze(['battery', 'equipment', 'part', 'consumable', 'loot']);
export const debugItems = () => Object.keys(PLAIN_ITEMS).filter((id) => DEBUG_KINDS.includes(PLAIN_ITEMS[id].kind));
export function debugItem(id, grade = SOUND) {
  if (typeof id !== 'string' || !Object.hasOwn(PLAIN_ITEMS, id) || !DEBUG_KINDS.includes(PLAIN_ITEMS[id].kind)) return null;
  if (['consumable', 'part', 'loot'].includes(PLAIN_ITEMS[id].kind)) return id;
  const g = GRADES[grade] ? Number(grade) : SOUND, prefix = id.startsWith('battery_') ? 'battery_' : 'upgrade_';
  return prefix + withGrade(id.slice(prefix.length), g);
}
export const plainItem = (id) => (typeof id === 'string' ? id.split(/[+#]/)[0] : id);
export const item = (id) => Object.hasOwn(ITEMS, id) ? ITEMS[id] : null;
/**
 * A layout entry is an item id, or the id with TURNED after it for an item
 * stowed a quarter turn round: its footprint is then [h, w]. Counts in the bags
 * are always kept by plain id.
 */
export const TURNED = '~';
/** A lot partly used (shot fired from it) carries what is left in it after this: 'round_shot_1@17', 'planks_2~@5'. */
export const LEFT = '@';
const base = (e) => { const i = typeof e === 'string' ? e.indexOf(LEFT) : -1; return i < 0 ? e : e.slice(0, i); };
export const entryId = (e) => { const b = base(e); return typeof b === 'string' && b.endsWith(TURNED) ? b.slice(0, -1) : b; };
export const isTurned = (e) => { const b = base(e); return typeof b === 'string' && b.endsWith(TURNED); };
/** How many are left in a lot: what a partly used one says, else a full lot's count (1 for a thing that has none). */
export function entryLeft(e) {
  const full = item(entryId(e))?.count ?? 1, i = typeof e === 'string' ? e.indexOf(LEFT) : -1;
  const n = i < 0 ? full : Number(e.slice(i + 1));
  return Number.isSafeInteger(n) && n >= 0 ? Math.min(n, full) : full;
}
/** The entry with n left in it: a full lot is written without the count. */
export function withLeft(e, n) { const b = base(e), full = item(entryId(e))?.count ?? 1; return n >= full ? b : b + LEFT + n; }
// Dimensions are in grid cells. Equipment stations remain typed, single fittings.
export function footprint(entry) {
  const id = entryId(entry), d = item(id);
  const wh = d?.size ? d.size : d?.kind === 'battery' ? [2, plainItem(id) === 'battery_light' ? 1 : 2]
    : d?.kind === 'equipment' ? (d.slot === 'crew' ? [1, 2] : [2, 1])
    : [1, 1];
  return isTurned(entry) ? [wh[1], wh[0]] : wh;
}
/** The entry for an item stowed turned or not. A square one turned takes the same cells, but shows another side. */
export function turnEntry(entry, turned) {
  return withLeft(turned ? entryId(entry) + TURNED : entryId(entry), entryLeft(entry));
}
/** Shot for the guns, by kind: the supplies each kind is drawn from. */
export const AMMO_SUPPLIES = Object.freeze({ round: ['round_shot_1'], chain: ['chain_shot_1'], grape: ['grapeshot_1'], swivel: ['swivel_shot_1'], bomb: ['mortar_shell_1'] });
/** Shot once sold in trays and crates, from saves of before it came only in lots of one cell: what each held, and in what lots it now comes. */
const OLD_SHOT = { round_shot_2: ['round_shot_1', 60], round_shot_3: ['round_shot_1', 120], chain_shot_2: ['chain_shot_1', 20], chain_shot_3: ['chain_shot_1', 40], grapeshot_2: ['grapeshot_1', 15], grapeshot_3: ['grapeshot_1', 30] };
/**
 * A tray or crate of shot in a save becomes lots of one cell holding as much: what was left in it, the last lot holding
 * the odd ones. The first lot keeps the old one's place in the grid (part of where it lay); the rest are stowed afresh.
 */
function unpackOldShot(inv) {
  for (const bag of ['stash', 'cargo']) {
    const b = inv[bag] ||= {}, cells = inv.layout?.[bag] || [];
    const left = Object.fromEntries(Object.keys(OLD_SHOT).map((id) => [id, []]));
    cells.forEach((e, i) => {
      const id = typeof e === 'string' ? entryId(e) : null;
      if (!Object.hasOwn(OLD_SHOT, id)) return;
      const at = e.indexOf(LEFT), n = at < 0 ? OLD_SHOT[id][1] : Number(e.slice(at + 1));
      left[id].push([Number.isSafeInteger(n) && n >= 0 ? Math.min(n, OLD_SHOT[id][1]) : OLD_SHOT[id][1], i]);
      cells[i] = null;
    });
    for (const [id, [into, full]] of Object.entries(OLD_SHOT)) {
      const lots = b[id] || 0; if (!lots) continue;
      delete b[id];
      const unit = ITEMS[into].count;
      for (let k = 0; k < lots; k++) {
        const [n, i] = left[id][k] || [full, -1];
        if (n <= 0) continue;
        add(b, into, Math.ceil(n / unit));
        if (i >= 0 && n % unit) cells[i] = into + LEFT + (n % unit);      // the odd ones, where it lay
      }
    }
  }
}
/** Supplies (and coin) that come in sizes of lot: some can be split off one into a smaller lot, and lots of a line put together. */
export const GOLD = Object.freeze(['coin']);
/** The most coin one pile holds. */
export const COIN_PILE = 100;
/** How a pile of coin looks with n pieces in it: a handful, a heap, a mound (assets/inventory/gold_1..3). */
export const coinArt = (n) => (n <= COIN_PILE / 3 ? 'gold_1' : n <= (2 * COIN_PILE) / 3 ? 'gold_2' : 'gold_3');
export const SUPPLY_LINES = Object.freeze({ ...AMMO_SUPPLIES, planks: ['planks_1', 'planks_2', 'planks_3'], gold: GOLD });
const lineOf = (id) => Object.values(SUPPLY_LINES).find((l) => l.includes(id)) || null;
/** Whether a lot (entry a) can be put into another (entry b): the same line of supplies, and b not full. */
export const canMerge = (a, b) => !!a && !!b && !!lineOf(entryId(a)) && lineOf(entryId(a)) === lineOf(entryId(b)) && entryLeft(b) < (item(entryId(b))?.count ?? 1);
/** The lot n split off from a lot becomes: the smallest of its line that holds n, with n in it. */
export function splitLot(entry, n) {
  const id = entryId(entry), into = (lineOf(id) || [id]).find((k) => (item(k)?.count ?? 1) >= n) || id;
  return withLeft(into, n);
}
export const isGold = (e) => GOLD.includes(entryId(e));
/** What a lot is worth: coin its count; anything else its price, a part-used lot its share. */
export function entryValue(e) {
  const d = item(entryId(e));
  if (!d) return 0;
  return d.count ? Math.round((d.price || 0) * entryLeft(e) / d.count) : d.price || 0;
}
/** How much coin a layout (a list of entries) holds. */
export const goldIn = (cells) => (cells || []).reduce((n, e) => n + (e && isGold(e) ? entryLeft(e) : 0), 0);
/** n gold as piles: as many full piles as it makes, then one of what is left. 270 is two piles and one of 70. */
export function goldEntries(n) {
  n = Math.max(0, Math.round(n || 0));
  const out = [];
  while (n >= COIN_PILE) { out.push('coin'); n -= COIN_PILE; }
  if (n > 0) out.push(withLeft('coin', n));
  return out;
}
/** The plain bag (item -> lots) of a list of entries. */
export function bagOf(entries) { const bag = {}; for (const e of entries) if (e) add(bag, entryId(e), 1); return bag; }
/**
 * Coin put into a ship's hold, as far as it goes: first topping up the piles already there, then in new piles, each
 * in a clear cell. limit and hold as for putLot. Returns how much went in.
 */
export function stowGold(inv, n, limit = Infinity, hold = limit) {
  let left = Math.max(0, Math.round(n || 0));
  const cells = inv.layout.cargo;
  cells.forEach((e, i) => {
    if (!left || !e || !isGold(e)) return;
    const k = Math.min(COIN_PILE - entryLeft(e), left);
    if (k > 0) { cells[i] = withLeft(e, entryLeft(e) + k); left -= k; }
  });
  while (left > 0) {
    const k = Math.min(left, COIN_PILE);
    if (!putLot(inv, 'cargo', withLeft('coin', k), limit, hold)) break;
    left -= k;
  }
  return Math.round(n || 0) - left;
}
/** How much coin there is in a bag's piles. */
export const coinAboard = (inv, bag = 'cargo') => goldIn(inv.layout?.[bag]);
/** Coin taken out of a bag's piles, the last piles first, as much as there is up to n: returns how much. */
export function spendCoin(inv, n, bag = 'cargo') {
  const cells = inv.layout?.[bag] || [];
  let left = Math.max(0, Math.round(n || 0));
  for (let i = cells.length - 1; i >= 0 && left > 0; i--) {
    const e = cells[i];
    if (!e || !isGold(e)) continue;
    const have = entryLeft(e), k = Math.min(have, left);
    left -= k;
    if (k === have) { cells[i] = null; add(inv[bag], entryId(e), -1); } else cells[i] = withLeft(e, have - k);
  }
  return Math.round(n || 0) - left;
}
/** Coin put in the storehouse at home is banked: it is gold to the captain's name, and is gone from the stash. */
export function bankCoin(profile) {
  const inv = profile.inventory;
  if (!inv?.layout || !GOLD.some((id) => inv.stash?.[id])) return 0;
  const n = takeGold(inv, 'stash');
  profile.gold = (profile.gold || 0) + n;
  return n;
}
/** The coin in a hold taken out of it (it comes home as gold): returns how much. */
export function takeGold(inv, bag = 'cargo') {
  const cells = inv.layout?.[bag] || [];
  let n = 0;
  cells.forEach((e, i) => { if (e && isGold(e)) { n += entryLeft(e); cells[i] = null; } });
  for (const id of GOLD) delete inv[bag]?.[id];
  return n;
}
/**
 * A loot box for a list of entries: a grid five cells wide, two rows at least, each thing laid in the first clear space,
 * the biggest first. Returns { size, layout } (lootBox keeps it up to date after).
 */
export function boxOf(entries) {
  const list = entries.filter(Boolean).map((e) => turnEntry(e, false)).sort((a, b) => { const [aw, ah] = footprint(a), [bw, bh] = footprint(b); return bw * bh - aw * ah || bh - ah; });
  const layout = [];
  for (const e of list) {
    let i = 0;
    while (!fits(layout, e, i, 'loot')) i++;
    layout[i] = e;
  }
  const end = layout.reduce((m, e, i) => (e ? Math.max(m, ...(cellsFor(e, i, 'loot') || [i])) : m), -1) + 1;
  return { size: Math.max(10, Math.ceil(end / 5) * 5), layout: Array.from(layout, (e) => e || null) };
}
const ammoKindOf = (id) => Object.keys(AMMO_SUPPLIES).find((k) => AMMO_SUPPLIES[k].includes(id));
/** How much shot of a kind is in the hold: what is left in every lot of it. */
export function ammoLeft(inv, kind) {
  return (inv?.layout?.cargo || []).reduce((n, e) => n + (e && ammoKindOf(entryId(e)) === kind ? entryLeft(e) : 0), 0);
}
/**
 * The guns take n of a kind of shot from the hold, or as many as there are: from the lot with least left first, so
 * one lot is finished before the next is broached. A lot used up is gone, and its cells are clear. Returns how many
 * were taken.
 */
export function spendAmmo(inv, kind, n) {
  const cells = inv?.layout?.cargo;
  let taken = 0;
  while (cells && taken < n) {
    let at = -1;
    cells.forEach((e, i) => { if (e && ammoKindOf(entryId(e)) === kind && (at < 0 || entryLeft(e) < entryLeft(cells[at]))) at = i; });
    if (at < 0) break;
    const left = entryLeft(cells[at]), use = Math.min(left, n - taken);
    taken += use;
    if (use < left) cells[at] = withLeft(cells[at], left - use);
    else { add(inv.cargo, entryId(cells[at]), -1); cells[at] = null; }
  }
  return taken;
}
/**
 * Take qty lots of an item out of a bag (the last of them in its grid, as a smaller bag's layout would lose them),
 * keeping what is left in each: the entries are returned, to be put elsewhere with putLot.
 */
export function takeLots(inv, bag, id, qty) {
  const cells = inv.layout[bag], out = [];
  for (let i = cells.length - 1; i >= 0 && out.length < qty; i--) if (cells[i] && entryId(cells[i]) === id) { out.push(cells[i]); cells[i] = null; }
  add(inv[bag], id, -out.length);
  return out;
}
/** Put a lot (an entry, with what is left in it) in the first clear space of a bag's grid that takes it, turned if only that fits. */
export function putLot(inv, bag, entry, limit = Infinity, hold = limit) {
  const cells = inv.layout[bag], end = bag === 'cargo' ? (planOf(hold)?.end ?? cells.length + 30) : Math.max(30, cells.length + 30);
  for (const e of [turnEntry(entry, isTurned(entry)), turnEntry(entry, !isTurned(entry))]) {
    for (let i = 0; i < end; i++) if (fits(cells, e, i, bag, limit, hold)) { cells[i] = e; add(inv[bag], entryId(e), 1); return true; }
  }
  return false;
}
export const occupiedSlots = (bag) => Object.entries(bag).reduce((n, [id, count]) => { const [w,h] = footprint(id); return n + count*w*h; }, 0);
/**
 * How many cells across a plain grid is. The stash is five. A hold with no plan of its own is four until that would be
 * more than seven rows (28 cells); a bigger one is as near square as it comes. `size` is the hold's size in cells.
 */
export const columns = (bag, size = 0) => bag !== 'cargo' ? 5 : Number.isFinite(size) && size > 28 ? Math.ceil(Math.sqrt(size)) : 4;
/**
 * The plan of a ship's hold: which cells of a grid are hers. Each class draws its own, one for every size its hold can
 * be (CLASSES[cls].holds: rows from the bow aft, '#' a cell), so a sloop's hold and a fluyt's are different shapes and
 * take different things. A hold of a size nobody has drawn is a plain grid, by the rule in columns().
 *   { cols, rows, size, end (cols x rows), open: the grid indices of her cells in order, ord: index -> which of them it is }
 */
const plans = new Map();
export function holdPlan(cls, size) {
  const key = cls + ':' + size;
  if (!plans.has(key)) {
    const drawn = CLASSES[cls]?.holds?.[size], cols = drawn ? drawn[0].length : columns('cargo', size), open = [];
    if (drawn) drawn.forEach((row, y) => [...row].forEach((c, x) => { if (c === '#') open.push(y * cols + x); }));
    else for (let i = 0; i < (Number.isFinite(size) ? size : 0); i++) open.push(i);
    const rows = open.length ? Math.floor(open.at(-1) / cols) + 1 : 0;
    plans.set(key, { cols, rows, size: open.length, end: cols * rows, open, ord: new Map(open.map((c, i) => [c, i])) });
  }
  return plans.get(key);
}
/** A hold given as its ship ({ cls, holdMax }) or as a plan is that plan; a bare number of cells is a plain grid (null). */
const planOf = (hold) => (hold && typeof hold === 'object' ? (hold.open ? hold : holdPlan(hold.cls, hold.holdMax)) : null);
/**
 * The cells an item takes with its corner at index, or null if it does not lie in the grid. limit is how many cells may
 * be used (the first that many of a hold's own). hold says what grid a cargo is in: the ship or her plan, or the
 * number of cells of a plain one.
 */
export function cellsFor(id, index, bag, limit = Infinity, hold = limit) {
  const plan = bag === 'cargo' ? planOf(hold) : null;
  const [w,h] = footprint(id), cols = plan ? plan.cols : columns(bag, hold);
  if (index < 0 || index % cols + w > cols) return null;
  const cells = Array.from({length:h}, (_,y) => Array.from({length:w}, (_,x) => index+y*cols+x)).flat();
  if (plan) return cells.every(c => plan.ord.get(c) < limit) ? cells : null;      // a cell that is not hers has no place in the order
  if (cells.at(-1) >= limit || (bag === 'stash' && Math.floor(index/30) !== Math.floor(cells.at(-1)/30))) return null;
  return cells;
}
export function fits(layout, id, index, bag, limit = Infinity, hold = limit) {
  const cells = cellsFor(id,index,bag,limit,hold); if (!cells) return false;
  const used = new Set(layout.flatMap((v,i) => v ? cellsFor(v,i,bag,Infinity,hold) || [] : []));
  return cells.every(i => !used.has(i));
}
export function pack(bag, name, limit = Infinity, previous = [], hold = limit) {
  const remaining = {...bag}, result = [], used = new Set(), plan = name === 'cargo' ? planOf(hold) : null;
  const place = (id,i) => {
    const cells = cellsFor(id,i,name,limit,hold);
    if (!cells || cells.some(c=>used.has(c))) return false;
    cells.forEach(c=>used.add(c)); result[i]=id; return true;
  };
  previous.forEach((e,i) => { const id = entryId(e); if (typeof e === 'string' && Object.hasOwn(remaining, id) && remaining[id] > 0 && place(e,i)) remaining[id]--; });
  const ids = Object.keys(remaining).sort((a,b) => occupiedSlots({[b]:1})-occupiedSlots({[a]:1}) || footprint(b)[1]-footprint(a)[1]);
  for (const id of ids) {
    let i=0;
    for (let n=0;n<remaining[id];n++) {
      const end = plan ? plan.end : Number.isFinite(limit) ? limit : result.length+30;
      while (i<end && !place(id,i)) i++;
      if (i===end) return null;
      i++;
    }
  }
  return Array.from(result, id => id || null);
}
/** Whether a hold with `capacity` of its cells free for items takes the bag. hold: the ship or her plan, or the size of a plain grid. */
export const canPack = (bag, capacity, hold = capacity) => !!pack(bag, 'cargo', capacity, [], hold);

export const cargoWeight = bag => Object.entries(bag || {}).reduce((total, [id, n]) => total + n * (item(id)?.weight ?? (footprint(id)[0] * footprint(id)[1] * 10)), 0);
export const weight = occupiedSlots; // Compatibility for existing HUD consumers.
/**
 * Loot adrift (a sunk ship's cargo, a wreck's): a ship must be this near (art px) and this slow (px/s) to work at it.
 * Searching it takes SEARCH_TIME seconds, hove to beside it (World.searchLoot); after that, what is in it can be taken
 * aboard one thing at a time, each into a cell of the hold the captain chooses ('take'), and what is in the hold can be
 * left in it to make room ('leave'). A captain's own search shows him what is in it: c.searched lists who has searched.
 */
/** Floating cargo with goods in it is searched from alongside: within LOOT_REACH art px, hove to (LOOT_SPEED px/s), for SEARCH_TIME seconds. */
export const LOOT_REACH = 140, LOOT_SPEED = 14, SEARCH_TIME = 2.5;
/** Why a captain cannot work at this loot now, or null. */
export function lootBlocked(p, c, t = 0) {
  const s = p.ship;
  if (p.inside || s.sinking || !c?.items || Math.hypot(c.x - s.x, c.y - s.y) > LOOT_REACH) return 'No searchable wreck or ship cargo within reach';
  // the wreck of a ship sunk under her boarder is the boarder's alone for a while (src/sim/boarding.js, CLAIM_TIME)
  if (c.claim && c.claim.uid !== p.profile.uid && c.claim.until > t) return `${c.claim.name}'s boarders have first claim on this wreck: ${Math.ceil(c.claim.until - t)} s`;
  if (Math.abs(s.speed) > LOOT_SPEED) return 'Slow down to search';
  return null;
}
export const searchedBy = (c, p) => !!c?.searched?.includes(p.profile.uid);
/**
 * The box a crate's goods lie in once searched: a grid five cells wide, sized once from what it first held (two rows
 * at least) and never smaller after, with each thing kept in the cell it lies in. Taking something leaves its cells
 * empty; nothing else moves. Brought up to date with the crate's counts each time it is asked for.
 */
export function lootBox(c) {
  if (!c.box) {
    const first = pack(c.items, 'loot') || [];
    c.box = { size: Math.max(10, Math.ceil(first.length / 5) * 5), layout: first };
  }
  const b = c.box;
  b.layout = pack(c.items, 'loot', b.size, b.layout) || pack(c.items, 'loot', b.size) || pack(c.items, 'loot') || [];
  if (b.layout.length > b.size) b.size = Math.ceil(b.layout.length / 5) * 5;     // only if something was put in that has no room
  return b;
}
/**
 * The loot box of a captain's wreck: what was in her hold (bag, and its layout there), each lot with as much left in it
 * as it had, so a part-spent lot of shot is no fuller for having gone down with her.
 */
export function wreckBox(bag, layout = []) {
  const first = pack(bag, 'loot') || [], left = {};
  for (const e of layout) if (typeof e === 'string') (left[entryId(e)] ||= []).push(entryLeft(e));
  const out = first.map((e) => (e && left[entryId(e)]?.length ? withLeft(e, left[entryId(e)].shift()) : e));
  return { size: Math.max(10, Math.ceil(out.length / 5) * 5), layout: out };
}
/**
 * There was once an item called Plunder, worth a gold piece each, for value carried home that was not yet coin. It is
 * gone: whatever a captain still had of it, in the stash or the hold, is paid to them in gold.
 */
function oldPlunder(profile) {
  const inv = profile.inventory;
  let n = 0;
  for (const bag of ['stash', 'cargo']) {
    const k = inv[bag]?.treasure;
    if (Number.isSafeInteger(k) && k > 0) n += k;
    if (inv[bag]) delete inv[bag].treasure;
    if (inv.layout?.[bag]) inv.layout[bag] = inv.layout[bag].map((e) => (e && entryId(e) === 'treasure' ? null : e));
  }
  if (n) profile.gold = (profile.gold || 0) + Math.min(n, 1e9);
}
/** A legendary find, set aside for now (src/sim/rares.js LEGENDARY), that a captain still holds is paid for at its worth. */
function setAsideLegends(profile) {
  const inv = profile.inventory, finds = LEGENDARY.finds;
  let n = 0;
  for (const bag of ['stash', 'cargo']) {
    for (const id of Object.keys(finds)) {
      const k = inv[bag]?.[id];
      if (Number.isSafeInteger(k) && k > 0) n += Math.min(k, 1000) * finds[id].price;
      if (inv[bag]) delete inv[bag][id];
    }
    if (inv.layout?.[bag]) inv.layout[bag] = inv.layout[bag].map((e) => (e && Object.hasOwn(finds, entryId(e)) ? null : e));
  }
  if (n) profile.gold = (profile.gold || 0) + n;
}
export function cleanBag(bag) {
  return Object.fromEntries(Object.entries(bag || {}).filter(([id, n]) => item(id) && Number.isSafeInteger(n) && n > 0 && n <= 1000000));
}
export function add(bag, id, n) { bag[id] = (bag[id] || 0) + n; if (!bag[id]) delete bag[id]; }
/** Parts there once were, and no longer: what each was worth, paid back to a captain whose pieces had them. */
const RETIRED_PARTS = { fine: 450, eased: 320, lightened: 240 };
/**
 * A piece's id as it may be written now, if it has parts in it that no longer go on it (from before parts had mounts):
 * { id, parts (the keys of those taken out that are still parts), gold (what those that are not were worth) }, or null
 * if it is fine as it is. Works on a bare piece ('medium+sights'), an item ('battery_medium+sights') or a laid-out cell
 * ('battery_medium+sights~').
 */
export function mendPiece(entry) {
  const m = typeof entry === 'string' ? /^(battery_|upgrade_)?([a-z]+(?:#[13])?(?:\+[a-z]+)+)(~?)$/.exec(entry) : null;
  if (!m) return null;
  const pc = pieceOf(m[2]), gun = Object.hasOwn(BATTERY, pc.base) && m[1] !== 'upgrade_', table = gun ? BATTERY : UPGRADES;
  if (!Object.hasOwn(table, pc.base) || (m[1] === 'battery_' && !gun) || Object.hasOwn(table, m[2])) return null;
  const keep = [];
  for (const w of pc.work) if (keep.length < pc.grade && !keep.includes(w) && workFits(w, gun ? BATTERY[pc.base] : null, gun ? null : UPGRADES[pc.base])) keep.push(w);
  const out = pc.work.filter((w) => !keep.includes(w));
  return { id: (m[1] || '') + pieceId(pc.base, pc.grade, keep) + m[3], parts: out.filter((w) => Object.hasOwn(WORK, w)), gold: out.reduce((g, w) => g + (RETIRED_PARTS[w] || 0), 0) };
}
/**
 * Once, for a captain from before parts had mounts: every piece of hers with a part in it that no longer goes on it has
 * that part taken out, wherever the piece is (her stash, her hold, her ships' holds, fitted). A part that still is one
 * goes into her stash, and one that no longer is, she is paid for. Each piece is paid for once, though her active ship
 * is written down twice (her loadout and hold, and her fleet's record of them).
 */
export function mendParts(profile) {
  const inv = profile.inventory;
  if (!inv || inv.partsMended) return;
  const refund = { parts: {}, gold: 0 };
  const pay = (fix, n) => { for (const w of fix.parts) add(refund.parts, 'part_' + w, n); refund.gold += fix.gold * n; };
  const bag = (b, paid) => {
    if (!b || typeof b !== 'object') return;
    for (const [id, n] of Object.entries(b)) {
      const fix = mendPiece(id);
      if (!fix || !Number.isSafeInteger(n) || n <= 0) continue;
      delete b[id]; add(b, fix.id, n);
      if (paid) pay(fix, n);
    }
  };
  const cells = (list) => { if (Array.isArray(list)) list.forEach((e, i) => { const fix = mendPiece(e); if (fix) list[i] = fix.id; }); };
  const loadout = (l, paid) => {
    if (!l || typeof l !== 'object') return;
    const fix = mendPiece(l.battery);
    if (fix) { l.battery = fix.id; if (paid) pay(fix, 1); }
    if (Array.isArray(l.upgrades)) l.upgrades = l.upgrades.map((id) => { const f = mendPiece(id); if (f && paid) pay(f, 1); return f ? f.id : id; });
  };
  bag(inv.stash, true); bag(inv.cargo, true);
  for (const k of ['stash', 'cargo']) cells(inv.layout?.[k]);
  loadout(profile.loadout, true);
  const fleet = profile.fleet, active = fleet?.activeId;
  for (const v of fleet ? [fleet.starter, ...(fleet.owned || [])] : []) {
    if (!v) continue;
    const paid = v.id !== active;              // the active ship's are her loadout and hold, paid for above
    loadout(v.loadout, paid); bag(v.cargo, paid); cells(v.layout); loadout(v.condition?.loadout, false);
  }
  if (inv.raid) { loadout(inv.raid.ship?.loadout, false); for (const c of inv.raid.crates || []) bag(c.items, false); }
  for (const [id, n] of Object.entries(refund.parts)) add(inv.stash, id, n);
  if (refund.gold) profile.gold = (profile.gold || 0) + refund.gold;
  inv.partsMended = true;
}
export function initInventory(profile) {
  if (!profile.inventory) {
    profile.loadout ||= defaultLoadout('sloop');
    // a new captain starts with shot aboard for the first voyage, and as much again at home (STARTING_SHOT)
    profile.inventory = { version: 2, stash: { repair: 4, boost: 3, upgrade_stern: 1, upgrade_swivels: 1, round_shot_1: 3, grapeshot_1: 1, swivel_shot_1: 2 }, cargo: { round_shot_1: 3 }, ships: [profile.loadout.cls], raid: null, shotGiven: true, swivelShotGiven: true };
  }
  const inv = profile.inventory;
  // a captain from before shot was counted (when the guns never ran dry) is given a stock to start from, once
  if (!inv.shotGiven) { inv.stash ||= {}; add(inv.stash, 'round_shot_1', 5); inv.shotGiven = true; }
  // and, once swivels took only their own shot, a captain from before is given some for them
  if (!inv.swivelShotGiven) { inv.stash ||= {}; add(inv.stash, 'swivel_shot_1', 2); inv.swivelShotGiven = true; }
  unpackOldShot(inv);
  mendParts(profile);
  oldPlunder(profile);
  setAsideLegends(profile);
  inv.stash = cleanBag(inv.stash); inv.cargo = cleanBag(inv.cargo);
  inv.ships = [...new Set((inv.ships || []).filter((id) => ['sloop', 'brig', 'frigate'].includes(id)))];
  if (!inv.ships.includes(profile.loadout.cls)) inv.ships.push(profile.loadout.cls);
  inv.layout ||= { stash: [], cargo: [] };
  bankCoin(profile);
  return inv;
}
export function equipmentIds(loadout) { return ['battery_' + loadout.battery, ...loadout.upgrades.map((id) => 'upgrade_' + id)]; }
/**
 * What she has fitted, as lots to go down with her: a captain who loses a ship loses her guns and fittings, mods and
 * all, and they float up in her wreck for whoever finds it. Only the plain light guns every ship is given are left out.
 */
export const fittedLots = (loadout) => (loadout ? equipmentIds(loadout).filter((id) => id !== 'battery_light' && item(id)) : []);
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
/**
 * What each consumable does. blocked(ship, home) says why it can't be used now
 * (or nothing): the server refuses with it, the inventory greys out the button.
 * It reads only what a ship's state() snapshot carries, so both can ask.
 */
export const REPAIR_COOLDOWN = 15;      // seconds after a hull repair kit before the next
export const CONSUMABLES = {
  repair: {
    blocked: (s) => s.repairCooldown > 0 ? 'Repair kit is cooling down' : s.hull >= 100 ? 'No hull repairs needed' : null,
    apply: (s) => { s.hull = Math.min(100, s.hull + 30); s.repairCooldown = REPAIR_COOLDOWN; },
  },
  repair_large: {
    blocked: (s) => CONSUMABLES.repair.blocked(s),
    apply: (s) => { s.hull = Math.min(100, s.hull + 55); s.repairCooldown = REPAIR_COOLDOWN; },
  },
  boost: {
    blocked: (s, home) => home ? 'Use the speed boost during a raid' : s.boostLeft > 0 ? 'Speed boost is already active' : null,
    apply: (s) => { s.boostLeft = 20; },
  },
  fire_buckets: {
    blocked: (s) => !(s.fire > 0) ? 'Nothing is burning' : mending(s),
    apply: (s) => {
      s.fire = Math.max(0, s.fire - STORE_USE.douse.out); s.douseLeft = STORE_USE.douse.time; s.mendCooldown = STORE_USE.mend;
      return s.fire > 0 ? 'Buckets on the fire: the deck is awash' : 'The buckets drowned the fire';
    },
  },
  canvas_bolt: {
    blocked: (s) => !sailsTorn(s) ? 'The sails are sound' : mending(s),
    apply: (s) => { for (const r of s.rigs) if (!r.felled) r.hp = Math.min(100, r.hp + STORE_USE.canvas); s.mendCooldown = STORE_USE.mend; return 'The sails are patched'; },
  },
  surgeon_chest: {
    blocked: (s) => !(s.wounded > 0) ? 'No wounded aboard' : mending(s),
    apply: (s) => {
      const n = Math.min(s.wounded, Math.max(0, s.crewMax - s.crew));
      s.crew += n; s.wounded = 0; s.woundT = 0; s.mendCooldown = STORE_USE.mend;
      return `${n} wounded back at the guns`;
    },
  },
  spare_spar: {
    blocked: (s) => !mastDown(s) ? 'No mast is down' : s.wreck ? 'Cut the wreckage away first' : mending(s),
    apply: (s) => {
      const down = s.mastNames.find((m) => s.felled[m]);
      s.felled[down] = false; s.masts[down] = 35; s.juryT = 0;
      for (const r of s.rigs) if (r.mast === down) { r.felled = false; r.hp = 30; }
      s.mendCooldown = STORE_USE.mend;
      return 'Jury mast rigged';
    },
  },
  grog: {
    blocked: (s, home) => home ? 'Save the grog for a fight' : s.grogLeft > 0 ? 'The grog is already served' : null,
    apply: (s) => { s.grogLeft = STORE_USE.grog.time; return 'Grog served out: the guns load faster'; },
  },
  smoke_pots: {
    blocked: (s, home) => home ? 'Smoke is for a fight at sea' : s.smokeLeft > 0 ? 'She is already in smoke' : null,
    apply: (s) => { s.smokeLeft = STORE_USE.smoke.time; return 'Smoke pots over the side'; },
  },
  tallow: {
    blocked: (s, home) => home ? 'Grease her bottom when there is somewhere to run' : s.tallowLeft > 0 ? 'Her bottom is still greased' : null,
    apply: (s) => { s.tallowLeft = STORE_USE.tallow.time; return 'Tallow paid down her sides: she slips along'; },
  },
  powder_keg: {
    // the world floats it astern (World.dropKeg); a test of the ship alone only starts the wait for the next
    blocked: (s, home) => home ? 'Kegs go over the side at sea' : s.lashed ? 'Your people are fighting hand to hand' : s.kegCooldown > 0 ? 'The last keg is still going over' : null,
    apply: (s, world) => { if (world?.dropKeg) world.dropKeg(s); else s.kegCooldown = STORE_USE.keg.every; return 'A powder keg over the stern, its match lit'; },
  },
};
/** Whether any mast is down: the server's ship keeps them by name, a snapshot of her (state()) in a list. */
const mastDown = (s) => Object.values(s.felled || {}).some(Boolean);
/** Whether any sail still standing has been shot through: on the server's ship or a snapshot of her. */
const sailsTorn = (s) => (s.rigs ? s.rigs.some((r) => !r.felled && r.hp < 100) : (s.rigHp || []).some((hp, i) => !s.rigDown?.[i] && hp < 100));
/** Why the hands can't take on another of the jobs that keep them busy (STORE_USE.mend), or nothing. */
const mending = (s) => (s.mendCooldown > 0 ? 'The hands are still at the last job' : null);
/**
 * The wait a consumable leaves before the next can be used: the field on the ship that counts it down, and how long it
 * starts at. The quick bar shows it on the socket (src/client/quickbar.js). Grog, smoke, tallow and a boost have no wait
 * of their own, only their own run wearing off, which the status icons over the ship show.
 */
export const COOLDOWNS = {
  repair: { left: 'repairCooldown', total: REPAIR_COOLDOWN },
  repair_large: { left: 'repairCooldown', total: REPAIR_COOLDOWN },
  fire_buckets: { left: 'mendCooldown', total: STORE_USE.mend },
  canvas_bolt: { left: 'mendCooldown', total: STORE_USE.mend },
  surgeon_chest: { left: 'mendCooldown', total: STORE_USE.mend },
  spare_spar: { left: 'mendCooldown', total: STORE_USE.mend },
  powder_keg: { left: 'kegCooldown', total: STORE_USE.keg.every },
};
/**
 * How far into its wait a consumable is on this ship: { left, total } in seconds, or null when it is not waiting.
 * `gone`: seconds since the ship was read, taken off what was left (the client counts down between the server's ticks).
 */
export function cooldownOf(id, ship, gone = 0) {
  const c = Object.hasOwn(COOLDOWNS, id) ? COOLDOWNS[id] : null;
  const left = c && ship ? Math.max(0, (ship[c.left] || 0) - gone) : 0;
  return left > 0 ? { left, total: c.total } : null;
}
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
    const said = CONSUMABLES[msg.item].apply(ship, world);
    add(inv.cargo, msg.item, -1); return say(said || `${def.name} used`);
  }
  if (msg.action === 'overboard') {
    // something in the hold thrown over the side at sea: it floats beside her in a crate of her jetsam (World.jetsamFor),
    // as it was (turned as it was carried, with what is left in a lot), for her or anyone to search and take again
    if (p.inside || !world.jetsamFor) return say('Things go over the side at sea');
    if (ship.sinking) return say('She is going down');
    const held = Number.isInteger(msg.from) && msg.from >= 0 ? inv.layout.cargo[msg.from] : null, id = held && entryId(held);
    if (!id || !inv.cargo[id]) return say('Invalid item slot');
    const entry = typeof msg.turned === 'boolean' ? turnEntry(held, msg.turned) : held;
    const c = world.jetsamFor(p), box = lootBox(c), slots = [...box.layout];
    let to = -1;
    while (to < 0) {
      for (let i = 0; to < 0 && i < box.size; i++) if (fits(slots, entry, i, 'loot', box.size)) to = i;
      if (to < 0) box.size += 5;      // a crate takes whatever is thrown in: it is only a box drawn round it
    }
    slots[to] = entry; box.layout = slots;
    add(inv.cargo, id, -1); add(c.items, id, 1); inv.layout.cargo[msg.from] = null;
    return say(`${ITEMS[id].name} thrown overboard`);
  }
  if (msg.action === 'take' || msg.action === 'leave' || msg.action === 'arrange' || (msg.action === 'split' && msg.bag === 'loot')) {
    // a crate adrift, or the hold of a ship that struck to her or is her prize (World.lootSource)
    const { c, why } = world.lootSource ? world.lootSource(p, Number(msg.crate)) : (() => { const c = world.crates?.get(Number(msg.crate)); return { c, why: lootBlocked(p, c, world.t) }; })();
    if (why) return say(why);
    if (!c.ship && !searchedBy(c, p)) return say('Search it first');
    if (msg.action === 'split') {
      // some split off a lot in the box into a smaller one of its own, in the first clear space in the box
      const box = lootBox(c), slots = [...box.layout], at = msg.index, e = Number.isInteger(at) && at >= 0 ? slots[at] : null, left = e ? entryLeft(e) : 0;
      if (!e || !item(entryId(e))?.count) return say('That cannot be split');
      if (!Number.isInteger(msg.n) || msg.n < 1 || msg.n >= left) return say(`Split off between 1 and ${left - 1}`);
      slots[at] = withLeft(e, left - msg.n);
      const lot = splitLot(e, msg.n);
      for (const t of [turnEntry(lot, isTurned(lot)), turnEntry(lot, !isTurned(lot))]) {
        const i = Array.from({ length: box.size }, (_, k) => k).find((k) => fits(slots, t, k, 'loot', box.size));
        if (i === undefined) continue;
        slots[i] = t; box.layout = slots; add(c.items, entryId(t), 1);
        return say(`${msg.n} split off`);
      }
      return say('No room in the box to split it off');
    }
    if (msg.action === 'arrange') {
      // moved about inside the box, turned as it was carried; dropped on another thing, the two change places
      const box = lootBox(c), slots = [...box.layout], { from, to } = msg;
      if (!Number.isInteger(from) || !Number.isInteger(to) || from < 0 || to < 0 || to >= box.size || !slots[from]) return say('Invalid item slot');
      const moving = typeof msg.turned === 'boolean' ? turnEntry(slots[from], msg.turned) : slots[from], displaced = slots[to] || null;
      if (from === to && moving === slots[from]) return;
      slots[from] = null; slots[to] = null;
      if (!fits(slots, moving, to, 'loot', box.size)) return say('It needs a clear space in the box');
      slots[to] = moving;
      if (displaced) {
        if (!fits(slots, displaced, from, 'loot', box.size)) return say('The other thing does not fit where this came from');
        slots[from] = displaced;
      }
      box.layout = slots;
      return say('Moved in the box');
    }
    if (msg.action === 'take') {
      // one thing aboard: into the cell it was dropped on (turned as it was carried), or wherever it first fits
      if (!def || !c.items[msg.item]) return say('That is not in the loot');
      // the lot as it lies in the box (with what is left in it), turned as it was carried
      const box = lootBox(c);
      const from = Number.isInteger(msg.from) && entryId(box.layout[msg.from]) === msg.item ? msg.from : box.layout.findLastIndex((e) => entryId(e) === msg.item);
      const cells = [...inv.layout.cargo], room = ship.holdMax - ship.cargo, entry = turnEntry(box.layout[from] ?? msg.item, msg.turned === true);
      if (msg.to !== undefined) {
        if (!Number.isInteger(msg.to) || msg.to < 0 || !fits(cells, entry, msg.to, 'cargo', room, ship)) return say('Item needs a clear rectangle of cargo slots');
        cells[msg.to] = entry;
      } else {
        // into the first clear space, turned if only that fits
        const scratch = { cargo: { ...inv.cargo }, layout: { cargo: cells } };
        if (!putLot(scratch, 'cargo', entry, room, ship)) return say('No room in the hold for it');
      }
      // it leaves its own cells of the box empty, and nothing else in the box moves
      if (from >= 0) box.layout[from] = null;
      add(inv.cargo, msg.item, 1); add(c.items, msg.item, -1); inv.layout.cargo = cells;
      // the last thing taken out of a crate adrift: it is gone. A wreck's crate stays, picked clean, and only a search
      // shows another captain so; a ship's hold stays with her, empty
      if (!Object.keys(c.items).length && !c.ship && !c.wreck) world.crates.delete(c.id);
      return say(`${def.name} taken aboard`);
    }
    // something from the hold left in the loot, to make room for better
    const held = Number.isInteger(msg.from) && msg.from >= 0 ? inv.layout.cargo[msg.from] : null, id = held && entryId(held);
    if (!id || !inv.cargo[id]) return say('Invalid item slot');
    const entry = typeof msg.turned === 'boolean' ? turnEntry(held, msg.turned) : held;     // turned as it was carried
    // into the cells it was dropped on, and nowhere else if they are taken; dropped on the box but no cell of it, the
    // first clear space. The box is no bigger for it
    const box = lootBox(c), slots = [...box.layout];
    if (msg.to !== undefined && !(Number.isInteger(msg.to) && msg.to >= 0 && fits(slots, entry, msg.to, 'loot', box.size))) return say('It needs a clear space in the box');
    let to = msg.to ?? -1;
    for (let i = 0; to < 0 && i < box.size; i++) if (fits(slots, entry, i, 'loot', box.size)) to = i;
    if (to < 0) return say(`No room left in the ${c.source.toLowerCase()}`);
    slots[to] = entry; box.layout = slots;
    add(inv.cargo, id, -1); add(c.items, id, 1); inv.layout.cargo[msg.from] = null;
    return say(`${ITEMS[id].name} left in the ${c.source.toLowerCase()}`);
  }
  if (msg.action === 'move' || msg.action === 'reorder') {
    const source = msg.source || msg.bag, destination = msg.destination || msg.bag, {from,to} = msg;
    if (![source,destination].every(b => ['cargo','stash'].includes(b)) || (!p.inside && (source !== 'cargo' || destination !== 'cargo'))) return say('Return home to access storage');
    const a = [...inv.layout[source]], b = source === destination ? a : [...inv.layout[destination]];
    const limit = name => name === 'cargo' ? ship.holdMax : Math.max(30,inv.layout[name].length+30);
    const end = name => name === 'cargo' ? holdPlan(ship.cls, ship.holdMax).end : limit(name);      // a hold's grid has cells that are not hers
    if (!Number.isInteger(from) || !Number.isInteger(to) || !a[from] || from<0 || to<0 || to>=end(destination)) return say('Invalid item slot');
    const moving=typeof msg.turned === 'boolean' ? turnEntry(a[from], msg.turned) : a[from], displaced=b[to] || null;
    if (source === destination && from === to && moving === a[from]) return;
    a[from]=null; b[to]=null;
    if (!fits(b,moving,to,destination,limit(destination),ship)) return say('Item needs a clear rectangle of cargo slots');
    b[to]=moving;
    if (displaced && !fits(a,displaced,from,source,limit(source),ship)) return say('The swapped item does not fit');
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
    if (!fits(cells, turned, at, name, limit, ship)) return say('No room to turn it there');
    cells[at] = turned; inv.layout[name] = cells;
    return say('Item turned');
  }
  if (msg.action === 'merge') {
    // one lot put into another of its line: as much as the other has room for goes in, and the rest stays where it
    // was as a smaller lot (57 put into 50 of a hundred: 100 and 7). Within the hold, the stash (at home) or a loot box
    // (searched), or between the hold and the stash or a box. Lots weigh the same however full, so no hold gets heavier
    const into = msg.into ?? msg.bag, names = [msg.bag, into];
    if (!names.every((n) => ['cargo', 'stash', 'loot'].includes(n))) return say('Those do not go together');
    if (names.includes('stash') && (!p.inside || names.includes('loot'))) return say('Return home to access storage');
    let crate = null;
    if (names.includes('loot')) {
      const { c, why } = world.lootSource ? world.lootSource(p, Number(msg.crate)) : (() => { const c = world.crates?.get(Number(msg.crate)); return { c, why: lootBlocked(p, c, world.t) }; })();
      if (why) return say(why);
      if (!c.ship && !searchedBy(c, p)) return say('Search it first');
      crate = c;
    }
    const box = crate && lootBox(crate), bag = (n) => n === 'loot' ? { cells: box.layout, count: crate.items } : { cells: inv.layout[n], count: inv[n] };
    const src = bag(msg.bag), dst = bag(into), { from, to } = msg;
    const a = Number.isInteger(from) && from >= 0 ? src.cells[from] : null, b = Number.isInteger(to) && to >= 0 ? dst.cells[to] : null;
    if (!a || !b || (msg.bag === into && from === to) || !canMerge(a, b)) return say('Those do not go together');
    const room = item(entryId(b)).count - entryLeft(b), n = Math.min(room, entryLeft(a));
    dst.cells[to] = withLeft(b, entryLeft(b) + n);
    if (n < entryLeft(a)) src.cells[from] = withLeft(a, entryLeft(a) - n);
    else {
      src.cells[from] = null; add(src.count, entryId(a), -1);
      // the last thing out of a crate adrift: it is gone, as when taken (a wreck's crate and a ship's hold stay, empty)
      if (crate && msg.bag === 'loot' && !Object.keys(crate.items).length && !crate.ship && !crate.wreck) world.crates.delete(crate.id);
    }
    // (and what stays behind is said: a lot only holds so many)
    const d = item(entryId(b)), rest = entryLeft(a) - n, what = isGold(entryId(b)) ? 'a pile' : 'a lot';
    return say(rest > 0 ? `${n} put in: ${what} holds ${d.count} ${d.unit}, so ${rest} stay${rest === 1 ? 's' : ''} where ${rest === 1 ? 'it was' : 'they were'}` : `${n} put in`);
  }
  if (msg.action === 'split') {
    // split some off a lot into a smaller one, in the first clear space
    const name = msg.bag;
    if (!['cargo', 'stash'].includes(name) || (!p.inside && name !== 'cargo')) return say('Return home to access storage');
    const cells = inv.layout[name], limit = name === 'cargo' ? ship.holdMax - ship.cargo : Infinity, hold = name === 'cargo' ? ship : Infinity;
    {
      const at = msg.index, e = Number.isInteger(at) && at >= 0 ? cells[at] : null, left = e ? entryLeft(e) : 0;
      if (!e || !item(entryId(e))?.count) return say('That cannot be split');
      if (!Number.isInteger(msg.n) || msg.n < 1 || msg.n >= left) return say(`Split off between 1 and ${left - 1}`);
      cells[at] = withLeft(e, left - msg.n);
      if (!putLot(inv, name, splitLot(e, msg.n), limit, hold)) { cells[at] = e; return say('No room to split it off'); }
      return say(`${msg.n} split off`);
    }
  }
  // Fitting and taking off: at home from and to the storehouse or the hold, at sea from and to the hold only
  // (World.shipyard says when; at sea it swaps what comes off into the hold).
  const home = p.inside;
  if (msg.action === 'equip') {
    // at sea, also straight out of a searched crate or a struck ship's hold: what comes off goes into her hold
    let crate = null, from = -1;
    if (msg.source === 'loot' && !home) {
      const { c, why } = world.lootSource ? world.lootSource(p, Number(msg.crate)) : (() => { const c = world.crates?.get(Number(msg.crate)); return { c, why: lootBlocked(p, c, world.t) }; })();
      if (why) return say(why);
      if (!c.ship && !searchedBy(c, p)) return say('Search it first');
      if (!def || !c.items[msg.item]) return say('That is not in the loot');
      const box = lootBox(c);
      from = Number.isInteger(msg.from) && entryId(box.layout[msg.from]) === msg.item ? msg.from : box.layout.findLastIndex((e) => entryId(e) === msg.item);
      crate = c;
    }
    if (!def || !['battery', 'equipment'].includes(def.kind) || !(home ? ['cargo', 'stash'] : ['cargo', 'loot']).includes(msg.source) || !(crate || inv[msg.source]?.[msg.item])) return say(home ? 'That equipment is not available' : 'Only what is in her hold or the loot can be fitted at sea');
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
    if (home && msg.source === 'cargo') { add(inv.cargo, msg.item, -1); add(inv.stash, msg.item, 1); }
    // out of the loot: counted into her hold for the refit (which takes it from there), so out of the box only if it goes on
    if (crate) add(inv.cargo, msg.item, 1);
    if (!world.shipyard(p, next, say)) { inv.stash = stash; inv.cargo = cargo; return; }
    if (crate) {
      const box = lootBox(crate);
      if (from >= 0) box.layout[from] = null;
      add(crate.items, msg.item, -1);
      if (!Object.keys(crate.items).length && !crate.ship && !crate.wreck) world.crates.delete(crate.id);
    }
    return;
  }
  if (msg.action === 'unequip') {
    if (!def || def.kind !== 'equipment' || !ship.loadout.upgrades.includes(msg.item.slice(8)) || !['stash', 'cargo'].includes(msg.destination)) return say('That item cannot be removed');
    if (!home && msg.destination !== 'cargo') return say('At sea what comes off goes into her hold');
    if (msg.destination === 'cargo' && occupiedSlots(inv.cargo) + occupiedSlots({[msg.item]:1}) > ship.holdMax) return say('Cargo slots are full');
    const slots = inv.layout[msg.destination];
    if (msg.to !== undefined && (!Number.isInteger(msg.to) || msg.to < 0 || msg.to >= (msg.destination === 'cargo' ? holdPlan(ship.cls, ship.holdMax).end : Math.max(30, slots.length + 30)) || !fits(slots,msg.item,msg.to,msg.destination,msg.destination === 'cargo' ? ship.holdMax : Infinity,ship))) return say('Choose an empty item slot');
    const oldStash = { ...inv.stash }, oldCargo = { ...inv.cargo };
    // Reserve the destination cell before checking a smaller hold after removal.
    if (home && msg.destination === 'cargo') add(inv.cargo, msg.item, 1);
    const next = { ...ship.loadout, upgrades: ship.loadout.upgrades.filter((id) => id !== msg.item.slice(8)) };
    if (!world.shipyard(p, next, say)) { inv.stash = oldStash; inv.cargo = oldCargo; }
    else {
      if (home && msg.destination === 'cargo') add(inv.stash, msg.item, -1);
      syncLayout(inv, p.ship);
      if (msg.to !== undefined) {
        // put it where it was dropped, if it still lies there in the hold she has now (taking a hold fitting out changes its plan)
        const cells = inv.layout[msg.destination], from = cells.lastIndexOf(msg.item), rest = [...cells];
        if (from >= 0) rest[from] = null;
        if (from >= 0 && fits(rest, msg.item, msg.to, msg.destination, msg.destination === 'cargo' ? p.ship.holdMax : Infinity, p.ship)) { cells[from] = null; while (cells.length <= msg.to) cells.push(null); cells[msg.to] = msg.item; }
      }
    }
    return;
  }
  if (msg.action === 'fitPart' || msg.action === 'removePart') return partCommand(world, p, msg, say);
  if (!p.inside) return say('Return to your hideout to manage the stash and equipment');

  if (msg.action === 'service') return world.serviceVessel(p, say);
  if (msg.action === 'repair') return world.repairVessel(p, say);
  if (['buy','sell','ship','claim','show'].includes(msg.action)) return traderCommand(world,p,msg,say);
  if (msg.action === 'selectShip') return world.selectVessel(p, msg.item, say);
  if (msg.action === 'sellShip') return world.sellVessel(p, msg.item, say);
  if (!def) return say('Unknown item');
  if (msg.action === 'load' || msg.action === 'unload') {
    const [from, to] = msg.action === 'load' ? [inv.stash, inv.cargo] : [inv.cargo, inv.stash];
    if ((from[msg.item] || 0) < qty) return say('Not enough items');
    if (msg.action === 'load' && (!canPack({...inv.cargo, [msg.item]:(inv.cargo[msg.item] || 0)+qty}, ship.holdMax - ship.cargo, ship))) return say('Not enough cargo space');
    // the lots themselves go across, each with what is left in it: the one picked (index) first
    const [src, dst] = msg.action === 'load' ? ['stash', 'cargo'] : ['cargo', 'stash'], cells = inv.layout[src];
    const lots = Number.isInteger(msg.index) && entryId(cells[msg.index]) === msg.item ? [cells[msg.index]] : [];
    if (lots.length) { cells[msg.index] = null; add(inv[src], msg.item, -1); }
    lots.push(...takeLots(inv, src, msg.item, qty - lots.length));
    for (const e of lots) if (!putLot(inv, dst, e, dst === 'cargo' ? ship.holdMax - ship.cargo : Infinity, dst === 'cargo' ? ship : Infinity)) add(inv[dst], msg.item, 1);
  } else return say('Unknown inventory action');
  say('Inventory updated');
}

/** A bag that does not fit its grid at all is laid out past the grid's end rather than lost: in rows after a hold's own. */
function overflow(bag, name, hold) {
  const plan = name === 'cargo' ? planOf(hold) : null;
  if (!plan) return pack(bag, name);
  const open = [...plan.open];
  for (let i = plan.end; i < plan.end + plan.cols * (occupiedSlots(bag) + 2); i++) open.push(i);
  return pack(bag, name, Infinity, [], { cols: plan.cols, rows: Math.floor(open.at(-1) / plan.cols) + 1, size: open.length, end: open.at(-1) + 1, open, ord: new Map(open.map((c, i) => [c, i])) });
}
/**
 * Retain grid positions while reconciling quantities changed by looting or equipment. hold is the ship whose hold the
 * cargo is in ({ cls, holdMax }: its plan is used), or the number of cells of a plain one.
 */
export function syncLayout(inv, hold = Infinity) {
  inv.layout ||= {cargo:[],stash:[]};
  const capacity = hold && typeof hold === 'object' ? hold.holdMax : hold;
  for (const name of ['cargo','stash']) {
    const limit = name === 'cargo' ? capacity : Infinity, grid = name === 'cargo' ? hold : Infinity;
    inv.layout[name] = pack(inv[name],name,limit,inv.layout[name],grid) || pack(inv[name],name,limit,[],grid) || overflow(inv[name],name,grid);
  }
}
export function inventoryCommand(world, p, msg, say) {
  syncLayout(p.profile.inventory, p.ship);
  const result = performCommand(world, p, msg, say);
  syncLayout(p.profile.inventory, p.ship);
  bankCoin(p.profile);
  p.ship.itemCargoWeight = cargoWeight(p.profile.inventory.cargo);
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
 * One bonus per container; weights total 100 and are percentages. Basics keep delivery goods obtainable. Every gun
 * battery, fitting and part (bar the free light guns) is somewhere among them: a merchantman carries fittings and the
 * parts for them, a pirate guns and gun parts, a wreck a little of everything. 'parts' is one part from the source's
 * pool (LOOT_PARTS), each as likely as the next.
 */
export const LOOT_TABLES = Object.freeze({
  'Merchant ship': {base:{fruit:2,pearls:1}, bonus:[
    ['battery_medium',10],['upgrade_canvas',6],['repair',20],['spices',18],['silk',11],['upgrade_maneuvering',4],
    ['upgrade_sprinter',3],['upgrade_bulkheads',3],['battery_falconet',6],['upgrade_racing',1],['upgrade_copper',2],['parts',9],
    ['upgrade_hoist',1],['upgrade_studding',1],['upgrade_quarters',1],
    ['upgrade_bosun',1],['upgrade_magazine',1],['upgrade_strongbox',1],['upgrade_sailmaker',1],
  ]},
  'Pirate ship': {base:{jewels:1,boost:1}, bonus:[
    ['upgrade_swivels',12],['battery_falconet',9],['battery_carronade',8],['battery_heavy',7],['battery_culverin',7],['upgrade_maneuvering',4],
    ['upgrade_sprinter',4],['upgrade_ribs',4],['upgrade_ironbands',3],['battery_long',3],['upgrade_gunners',8],['upgrade_racing',1],
    ['upgrade_grapnels',5],['upgrade_hoist',3],['upgrade_furnace',2],['upgrade_mortar',1],['parts',11],
    ['upgrade_chasers',1],['upgrade_locks',2],['upgrade_marines',2],['upgrade_slings',2],
    ['upgrade_tight',1],
  ]},
  Wreck: {base:{fruit:1,repair:1}, bonus:[
    ['upgrade_stern',8],['upgrade_carpenter',8],['upgrade_hold',8],['iron',21],['spices',9],['pearls',7],
    ['upgrade_pumps',5],['battery_medium',5],['upgrade_ribs',4],['upgrade_sprinter',3],['upgrade_ironbands',2],['battery_long',2],
    ['jewels',3],['upgrade_ram',1],['upgrade_mortar',1],['parts',5],
    ['upgrade_furnace',1],['upgrade_grapnels',1],['upgrade_spars',2],['upgrade_oak',1],['upgrade_surgeon',1],['upgrade_magazine',1],
    ['upgrade_chasers',1],
  ]},
});
/**
 * The supplies a ship carried, found among her cargo when she is taken or wrecked, apart from the loot tables (whose
 * rolls and budgets stay as they are): often none, else one lot, mostly small. A merchant carries timber and some round
 * shot, a pirate shot of every kind, a wreck what timber is left.
 */
const SUPPLY_FINDS = { 'Merchant ship': ['planks', 'planks', 'round_shot'], 'Pirate ship': ['round_shot', 'chain_shot', 'swivel_shot', 'grapeshot'], Wreck: ['planks'] };
export function supplyLoot(source, roll = Math.random(), pick = Math.random()) {
  const kinds = Object.hasOwn(SUPPLY_FINDS, source) ? SUPPLY_FINDS[source] : SUPPLY_FINDS.Wreck;
  if (!(roll < 0.55)) return {};
  const kind = kinds[Math.min(kinds.length - 1, Math.floor(Math.max(0, pick) * kinds.length))];
  const tier = roll < 0.06 ? 3 : roll < 0.22 ? 2 : 1;
  // shot comes in lots of one cell: a bigger find is more of them
  return Object.hasOwn(AMMO_SUPPLIES, kind === 'grapeshot' ? 'grape' : kind.replace('_shot', '')) ? { [kind + '_1']: [1, 2, 4][tier - 1] } : { [kind + '_' + tier]: 1 };
}
/**
 * The ship's stores found aboard her, apart from the loot tables as her supplies are: a little over a third of the time
 * one of what a ship of her kind keeps. A merchantman keeps buckets, canvas, grog and tallow for her bottom; a pirate
 * grog, smoke, kegs and a surgeon's chest for the fighting; a wreck what was below when she went down.
 */
export const STORE_FINDS = Object.freeze({
  'Merchant ship': ['fire_buckets', 'canvas_bolt', 'grog', 'tallow'],
  'Pirate ship': ['grog', 'smoke_pots', 'surgeon_chest', 'fire_buckets', 'powder_keg'],
  Wreck: ['canvas_bolt', 'spare_spar', 'surgeon_chest'],
});
export const STORE_CHANCE = 0.35;
export function storeLoot(source, roll = Math.random(), pick = Math.random()) {
  const kinds = Object.hasOwn(STORE_FINDS, source) ? STORE_FINDS[source] : STORE_FINDS.Wreck;
  if (!(roll < STORE_CHANCE)) return {};
  return { [kinds[Math.min(kinds.length - 1, Math.floor(Math.max(0, pick) * kinds.length))]]: 1 };
}
/**
 * The trade goods a ship carries, apart from the loot tables as her supplies and stores are: a merchantman most often
 * a lot or two of what the islands ship, a pirate some of what she drinks and smokes, a wreck what was in her when she
 * went down. Each good is somebody's at the hideout (src/sim/traders.js GOOD_BUYERS), so where a captain hunts says
 * whose trust she earns.
 */
export const GOODS_FINDS = Object.freeze({
  'Merchant ship': { chance: 0.75, two: 0.3, goods: ['sugar', 'sugar', 'tobacco', 'cacao', 'indigo', 'rum', 'pine_tar'] },
  'Pirate ship': { chance: 0.4, two: 0, goods: ['rum', 'rum', 'tobacco'] },
  Wreck: { chance: 0.5, two: 0.15, goods: ['mahogany', 'pine_tar', 'pine_tar', 'sugar'] },
});
export function goodsLoot(source, roll = Math.random) {
  const f = Object.hasOwn(GOODS_FINDS, source) ? GOODS_FINDS[source] : GOODS_FINDS.Wreck;
  const bag = {};
  if (!(roll() < f.chance)) return bag;
  const n = roll() < f.two ? 2 : 1;
  for (let i = 0; i < n; i++) add(bag, f.goods[Math.min(f.goods.length - 1, Math.floor(roll() * f.goods.length))], 1);
  return bag;
}
/**
 * A ship's cargo set adrift: what the loot table gives, any supplies she carried, any of her stores and any trade goods. Every gun and
 * fitting found is in some condition (lootGrades), and a pirate's may be modded (moddedLoot).
 */
export const cargoLoot = (source) => {
  const bag = moddedLoot(lootGrades(raidLoot(source)), MODDED_LOOT[source] || 0);
  for (const [id, n] of [...Object.entries(supplyLoot(source)), ...Object.entries(storeLoot(source)), ...Object.entries(goodsLoot(source))]) add(bag, id, n);
  return bag;
};
/** How often a battery or fitting found aboard a ship of each kind has had a shipwright's work done on it: pirates look after their guns. */
export const MODDED_LOOT = Object.freeze({ 'Pirate ship': 0.25 });
/** How likely a gun or fitting found at sea is to be worn (one mod slot), sound (two) or pristine (three). */
export const FOUND_GRADES = Object.freeze({ 1: 0.45, 2: 0.4, 3: 0.15 });
/** A bag with each sound battery and fitting in it put in a condition by chance (FOUND_GRADES). */
export function lootGrades(bag, roll = Math.random) {
  const out = {};
  for (const [id, n] of Object.entries(bag)) for (let k = 0; k < n; k++) {
    const d = item(id);
    let got = id;
    if ((d?.kind === 'battery' || d?.kind === 'equipment') && d.grade === SOUND && !d.work.length) {
      const r = roll();
      got = withGrade(id, r < FOUND_GRADES[1] ? 1 : r < FOUND_GRADES[1] + FOUND_GRADES[2] ? 2 : 3);
    }
    add(out, got, 1);
  }
  return out;
}
/** A bag with each battery and fitting in it that has a slot free modded, by chance, with one mod that goes on it (src/ships.js WORK). */
export function moddedLoot(bag, chance, roll = Math.random) {
  const out = {};
  for (const [id, n] of Object.entries(bag)) for (let k = 0; k < n; k++) {
    const d = item(id), kind = d?.kind === 'battery' ? 'battery' : d?.kind === 'equipment' ? 'upgrade' : null;
    let got = id;
    if (kind && d.work.length < d.grade && roll() < chance) {
      const plain = baseOf(id.slice(8)), b = kind === 'battery' ? BATTERY[plain] : null, u = kind === 'upgrade' ? UPGRADES[plain] : null;
      const ws = Object.keys(WORK).filter((w) => workFits(w, b, u) && !d.work.includes(w));
      if (ws.length) got = id.slice(0, 8) + withWork(id.slice(8), ws[Math.min(ws.length - 1, Math.floor(roll() * ws.length))]);
    }
    add(out, got, 1);
  }
  return out;
}
/** Specialists who fight, and the mounts of the deck guns and boarders: their parts are found aboard pirates. */
const FIGHTING = new Set(['chaser', 'swivel', 'gunnery', 'locks', 'furnace', 'hoist', 'boarding', 'grapnels', 'mortar', 'gunners', 'marines']);
const fighting = (w) => !!WORK[w].stats || WORK[w].on.some((m) => FIGHTING.has(m));
/** The parts each kind of ship may carry: a merchant's are for hulls, rigs, hands and holds, a pirate's for guns, a wreck's anything. */
export const LOOT_PARTS = Object.freeze({
  'Merchant ship': Object.keys(WORK).filter((w) => !fighting(w)).map((w) => 'part_' + w),
  'Pirate ship': Object.keys(WORK).filter(fighting).map((w) => 'part_' + w),
  Wreck: Object.keys(WORK).map((w) => 'part_' + w),
});
/** What a bonus entry in a loot table may be: itself, or for 'parts' any part in the source's pool. */
export const lootChoices = (source, id) => (id === 'parts' ? LOOT_PARTS[Object.hasOwn(LOOT_PARTS, source) ? source : 'Wreck'] : [id]);
export function raidLoot(source, roll = Math.random()) {
  const table = Object.hasOwn(LOOT_TABLES,source) ? LOOT_TABLES[source] : LOOT_TABLES.Wreck;
  let pick = Math.max(0,Math.min(1-Number.EPSILON,Number.isFinite(roll)?roll:0))*100;
  const result = {...table.base};
  for (const [id,weight] of table.bonus) {
    if (pick < weight) {
      const choices = lootChoices(Object.hasOwn(LOOT_TABLES,source) ? source : 'Wreck', id);
      add(result, choices[Math.min(choices.length - 1, Math.floor(pick / weight * choices.length))], 1);
      return result;
    }
    pick -= weight;
  }
  return result;
}
