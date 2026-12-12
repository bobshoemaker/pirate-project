/**
 * The shipwright's workshop: Mara Vane mods a battery or a fitting in the stash at home, for gold and what she needs
 * from the stash (iron, silk or pearls, brought home from a voyage). What each mod does is in src/ships.js (WORK); a
 * modified piece is an item of its own ('battery_long+bored'), so it goes everywhere a plain one does, and is lost with
 * a ship as a plain one is: fitted, it goes down with her and floats up in her wreck for whoever finds it.
 *
 * A piece takes as many mods as its condition has slots (a worn one 1, a sound one 2, a pristine one 3), each once;
 * a mod can't be taken off again. Mara does more as she trusts you more
 * (her tier, from the deliveries she is brought): the simple jobs at once, the finest last.
 */
import { BATTERY, UPGRADES, WORK, GRADES, workFits, workCost, withWork, workOf, gradeOf, baseOf } from '../ships.js';
import { ITEMS, item, add, entryId, isTurned, turnEntry, takeLots } from './inventory.js';
import { progress } from './traders.js';

/** Mara's tier a mod needs. */
export const WORK_TIER = { sights: 1, carriages: 1, lightened: 1, bored: 2, tackle: 2, eased: 2, fine: 3 };
/** The trader who does the work. */
export const SHIPWRIGHT = 'mara';

/** The plain battery and fitting a piece (an item id) is made from: [b, u], one of them null; or null if it is neither. */
function plainOf(id) {
  const d = item(id);
  if (d?.kind === 'battery') return [BATTERY[baseOf(id.slice(8))], null];
  if (d?.kind === 'equipment') return [null, UPGRADES[baseOf(id.slice(8))]];
  return null;
}

/**
 * The mods that could go on a piece (an item id, plain or modified), each with what it does and costs:
 * { work, name, desc, cost: { gold, iron... }, tier, into (the item it would become), why (why not, or null) }.
 * stash and gold and tier (Mara's) are only for the why.
 */
export function workOptions(id, { stash = {}, gold = 0, tier = 3 } = {}) {
  const plain = plainOf(id);
  if (!plain) return [];
  const [b, u] = plain, have = workOf(id.slice(8)), slots = gradeOf(id.slice(8));
  return Object.keys(WORK).filter((w) => workFits(w, b, u)).map((w) => {
    const cost = workCost(w, b, u), into = (b ? 'battery_' : 'upgrade_') + withWork(id.slice(8), w);
    let why = null;
    if (have.includes(w)) why = 'Already done';
    else if (have.length >= slots) why = `${GRADES[slots].name}: no slot left`;
    else if (tier < WORK_TIER[w]) why = `Mara does this at tier ${WORK_TIER[w]}`;
    else if (gold < cost.gold) why = 'Not enough gold';
    else for (const [m, n] of Object.entries(cost)) if (m !== 'gold' && (stash[m] || 0) < n) { why = `Needs ${n} ${ITEMS[m].name.toLowerCase()} in the stash`; break; }
    return { work: w, name: WORK[w].name, desc: WORK[w].desc, cost, tier: WORK_TIER[w], into, why };
  });
}

/** msg: { action: 'mod', item (the piece in the stash), work, index (which lot of it, in the stash's grid) }. At home only. */
export function workshopCommand(world, p, msg, say) {
  const { profile, ship } = p, inv = profile.inventory;
  if (!p.inside || world.bases.get(p.atBase)?.owner !== profile.uid || ship.sinking || profile.fleet.pendingLoss) return say('Mara works at your own hideout');
  if (typeof msg.item !== 'string' || !inv.stash[msg.item]) return say('Put it in the stash for Mara to work on');
  const tier = progress(profile.traders?.[SHIPWRIGHT], SHIPWRIGHT).tier;
  const opt = workOptions(msg.item, { stash: inv.stash, gold: profile.gold, tier }).find((o) => o.work === msg.work);
  if (!opt) return say('Mara can’t do that to this');
  if (opt.why) return say(opt.why);
  // the piece itself, where it lies in the stash (the one picked, or the last of them), becomes the modified one there
  const cells = inv.layout.stash;
  const at = Number.isInteger(msg.index) && msg.index >= 0 && entryId(cells[msg.index]) === msg.item ? msg.index : cells.findLastIndex((e) => e && entryId(e) === msg.item);
  for (const [m, n] of Object.entries(opt.cost)) if (m !== 'gold') takeLots(inv, 'stash', m, n);
  profile.gold -= opt.cost.gold;
  add(inv.stash, msg.item, -1); add(inv.stash, opt.into, 1);
  if (at >= 0) cells[at] = turnEntry(opt.into, isTurned(cells[at]));
  return say(`Mara’s work: ${ITEMS[opt.into].name}`);
}
