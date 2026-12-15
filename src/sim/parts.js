/**
 * Parts: a captain fits her own guns and fittings. Each part (src/ships.js WORK) is a thing of its own in the hold or
 * the stash, a 'part_<key>' item. It goes into a free socket of a battery or a fitting with its mount (src/ships.js MOUNTS), and comes out again
 * whole, to go into another. A piece has as many sockets as its condition gives it (a worn one 1, a sound one 2, a
 * pristine one 3), and takes each kind of part once.
 *
 * A piece with parts in it is an item of its own ('battery_long+bored'), so it goes everywhere a plain one does, and
 * is lost with a ship as a plain one is: fitted, it goes down with her and floats up in her wreck, parts and all, for
 * whoever finds it to strip.
 *
 * Parts are fitted where the guns and fittings are fitted: at home in the stash or the hold, at sea in the hold only.
 * A piece fitted to the ship is taken off first.
 */
import { BATTERY, UPGRADES, WORK, GRADES, MOUNTS, workFits, withWork, workOf, gradeOf, baseOf, pieceId } from '../ships.js';
import { ITEMS, item, add, entryId, isTurned, turnEntry, putLot, plainItem } from './inventory.js';
import { deed } from './deeds.js';

export const PART = 'part_';
/** The item a part is, by its key in WORK. */
export const partId = (w) => PART + w;
/** The key in WORK of a part (an item id), or null if it is not one. */
export const workOfPart = (id) => (typeof id === 'string' && id.startsWith(PART) && Object.hasOwn(WORK, id.slice(PART.length)) ? id.slice(PART.length) : null);

/** A piece (an item id) taken apart: { prefix, piece (its id in the tables), b (the plain battery) or u (the plain fitting) }, or null. */
function pieceParts(id) {
  const d = item(id);
  if (d?.kind !== 'battery' && d?.kind !== 'equipment') return null;
  const prefix = d.kind === 'battery' ? 'battery_' : 'upgrade_', piece = id.slice(prefix.length), plain = baseOf(piece);
  return { prefix, piece, b: d.kind === 'battery' ? BATTERY[plain] : null, u: d.kind === 'equipment' ? UPGRADES[plain] : null };
}

/** The parts that suit a piece (an item id) at all, by their keys in WORK; none for anything that is not a gun or a fitting. */
export function partsFor(id) {
  const pc = pieceParts(id);
  return pc ? Object.keys(WORK).filter((w) => workFits(w, pc.b, pc.u)) : [];
}

/** What a part goes on, in words: 'wheeled carriages', 'sails or running rigging'. */
export const mountsOf = (w) => WORK[w].on.map((m) => MOUNTS[m]).join(' or ');

/** Why a part (an item id) can't go into a piece (an item id) as it is now, or null if it can. */
export function fitWhy(id, part) {
  const w = workOfPart(part), pc = pieceParts(id);
  if (!w) return 'That is not a part';
  if (!pc) return 'Parts go on guns and fittings';
  if (WORK[w].stats && !pc.b) return `That part is for guns: it needs ${mountsOf(w)}`;
  if (!WORK[w].stats && pc.b) return `That part is for a fitting, not the guns: it needs ${mountsOf(w)}`;
  if (!workFits(w, pc.b, pc.u)) return `That part needs ${mountsOf(w)}`;
  const have = workOf(pc.piece), slots = gradeOf(pc.piece);
  if (have.includes(w)) return 'It has that part already';
  if (have.length >= slots) return `${GRADES[slots].name}: no socket free`;
  return null;
}

/** The piece (an item id) with a part put in, or taken out. */
export const withPart = (id, w) => { const pc = pieceParts(id); return pc.prefix + withWork(pc.piece, w); };
export const withoutPart = (id, w) => { const pc = pieceParts(id); return pc.prefix + pieceId(baseOf(pc.piece), gradeOf(pc.piece), workOf(pc.piece).filter((x) => x !== w)); };

/**
 * msg: { action: 'fitPart', bag, index (the piece, where it lies), part, partBag, partIndex (the part, where it lies) }
 * or { action: 'removePart', bag, index, work (the key of the part to take out) }. What comes out goes into the same
 * bag as the piece, or at home into the other if that is full.
 */
export function partCommand(world, p, msg, say) {
  const inv = p.profile.inventory, ship = p.ship, home = p.inside, bags = home ? ['stash', 'cargo'] : ['cargo'];
  if (!bags.includes(msg.bag)) return say(home ? 'Parts are fitted in the stash or the hold' : 'At sea, parts are fitted in the hold');
  const cells = inv.layout[msg.bag], at = msg.index, held = Number.isInteger(at) && at >= 0 ? cells[at] : null, id = held && entryId(held);
  if (!id || !pieceParts(id)) return say('Pick a gun or a fitting to work on');
  if (msg.action === 'fitPart') {
    if (!bags.includes(msg.partBag)) return say(home ? 'The part must be in the stash or the hold' : 'At sea, the part must be in the hold');
    const pcells = inv.layout[msg.partBag], pat = msg.partIndex, pheld = Number.isInteger(pat) && pat >= 0 ? pcells[pat] : null;
    if (!pheld || entryId(pheld) !== msg.part) return say('That part is not there');
    const why = fitWhy(id, msg.part);
    if (why) return say(why);
    const into = withPart(id, workOfPart(msg.part));
    // a part fitted into a piece of a kind it has never gone into for this captain counts for the shipwright's
    // contracts (src/sim/deeds.js): taking one out and fitting it again does not
    const combo = plainItem(id) + '+' + workOfPart(msg.part), fitted = (p.profile.fitted ||= []);
    if (!fitted.includes(combo)) { fitted.push(combo); deed(p, 'mod'); }
    pcells[pat] = null; add(inv[msg.partBag], msg.part, -1);
    cells[at] = turnEntry(into, isTurned(held)); add(inv[msg.bag], id, -1); add(inv[msg.bag], into, 1);
    return say(`Fitted: ${ITEMS[msg.part].name.toLowerCase()} in the ${ITEMS[id].name.toLowerCase()}`);
  }
  if (msg.action === 'removePart') {
    const w = typeof msg.work === 'string' && workOf(pieceParts(id).piece).includes(msg.work) ? msg.work : null;
    if (!w) return say('It has no such part');
    const part = partId(w), order = [msg.bag, ...bags.filter((b) => b !== msg.bag)];
    const put = order.find((b) => (b === 'cargo' ? putLot(inv, 'cargo', part, ship.holdMax - ship.cargo, ship) : putLot(inv, b, part)));
    if (!put) return say(home ? 'No room for the part in the stash or the hold' : 'No room in the hold for the part');
    const into = withoutPart(id, w);
    cells[at] = turnEntry(into, isTurned(held)); add(inv[msg.bag], id, -1); add(inv[msg.bag], into, 1);
    return say(`Taken out: ${ITEMS[part].name.toLowerCase()}${put !== msg.bag ? `, into the ${put === 'cargo' ? 'hold' : 'stash'}` : ''}`);
  }
  return say('Unknown order');
}
