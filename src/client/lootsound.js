/**
 * The sounds of loot: a box adrift searched (the lid wrenched up, rummaged through, then thrown open), and things moved in and out of
 * the hold, the stash and the ship's fittings, each put down with the sound of what it is made of.
 *
 * They are played on the main bus with the rest of what happens aboard, not the quieter one for buttons: a thing put
 * down in the hold is as loud as a crate hauled aboard.
 *
 * It listens to the server's word on our captain (update, from onMe in src/main.js), so a sound means that a
 * thing really moved, not that it was asked to. The inventory adds what can't wait for that: a thing picked up,
 * and a thing that won't go where it is dropped (lift, deny).
 *
 * Supplies that come in lots (shot, planks, coin) have a sound of their own for a lot split in two or two put
 * together: shot rolled out of a pile or back into it, boards slid off a stack or laid on it, coins counted out or
 * swept together.
 */
import { ITEMS, SUPPLY_LINES, entryId, entryLeft, isTurned, equipmentIds } from '../sim/inventory.js';

/** What a thing sounds like when it is put down: one of the loot_ sounds. */
const MATERIAL = {
  jewels: 'jewels', pearls: 'jewels', silver: 'iron',
  fruit: 'crate', spices: 'crate', repair: 'crate', repair_large: 'crate',
  silk: 'cloth', boost: 'glass', iron: 'iron', coin: 'jewels',
  mahogany: 'wood', pine_tar: 'wood', rum: 'wood', cacao: 'cloth', tobacco: 'cloth', sugar: 'crate', indigo: 'crate',
  upgrade_ironbands: 'iron', upgrade_copper: 'iron', upgrade_slings: 'iron', upgrade_chasers: 'iron', upgrade_swivels: 'iron', upgrade_locks: 'iron',
  upgrade_furnace: 'iron', upgrade_grapnels: 'iron', upgrade_mortar: 'iron', upgrade_hoist: 'iron', upgrade_ram: 'iron',
  upgrade_ribs: 'wood', upgrade_oak: 'wood', upgrade_spars: 'wood', upgrade_stern: 'wood', upgrade_bulkheads: 'wood', upgrade_pumps: 'wood',
  upgrade_maneuvering: 'cloth', upgrade_sprinter: 'cloth', upgrade_racing: 'cloth', upgrade_canvas: 'cloth', upgrade_studding: 'cloth', upgrade_tight: 'cloth',
};
export function materialOf(id) {
  if (MATERIAL[id]) return MATERIAL[id];
  if (/^(round_shot|chain_shot|grapeshot|swivel_shot|mortar_shell)_|^battery_/.test(id)) return 'iron';
  if (/^planks_/.test(id)) return 'wood';
  return ITEMS[id] ? 'crate' : null;
}

/**
 * How heavy a thing is to handle, 0 (a necklace, a handful of grapeshot) to 1 (a full tray of shot, a bundle of
 * planks), by its weight in the rules. A thing the rules give no weight (a necklace, a crate of fruit) is light.
 */
export function heft(id) {
  const w = ITEMS[id]?.weight ?? 6;
  return Math.max(0, Math.min(1, Math.log(w / 6) / Math.log(60 / 6)));
}
// these ring or rustle however heavy they are: no deck-shaking thud under them
const DELICATE = new Set(['jewels', 'cloth', 'glass']);

/** Which split_ and merge_ sounds each line of supplies uses: grape and swivel shot are both small balls. */
const FAMILY = { round: 'shot', chain: 'chain', grape: 'balls', swivel: 'balls', planks: 'planks', gold: 'coins' };
const LINE = new Map(Object.entries(SUPPLY_LINES).flatMap(([line, ids]) => ids.map((id) => [id, line])));
/** The split_/merge_ sound a thing's lots make, or null for a thing that doesn't come in lots. */
export const lotFamily = (id) => FAMILY[LINE.get(id)] || null;
/** Each line's lots in a list of cells: what is left in each, smallest first. */
function lots(list) {
  const out = new Map();
  for (const e of list || []) {
    const line = e ? LINE.get(entryId(e)) : null;
    if (!line) continue;
    if (!out.has(line)) out.set(line, []);
    out.get(line).push(entryLeft(e));
  }
  for (const l of out.values()) l.sort((x, y) => x - y);
  return out;
}
/**
 * A lot split or put together between two lists of cells: as much of the line as before, in one lot more (split)
 * or fewer (merge), or in as many lots holding different amounts (some put into another, which filled up).
 */
function regrouped(x, y) {
  const a = lots(x), b = lots(y), sum = (l) => l.reduce((n, v) => n + v, 0);
  for (const [line, now] of b) {
    const was = a.get(line);
    if (!was || sum(was) !== sum(now)) continue;
    if (now.length === was.length + 1) return ['split', FAMILY[line]];
    if (now.length < was.length || now.some((v, i) => v !== was[i])) return ['merge', FAMILY[line]];
  }
  // a lot put wholly into another of its line and the line still there: caught above, as one lot fewer
  return null;
}

/** How many of each thing, wherever it is: the hold, the stash, and what is fitted to the ship. */
function counts(m) {
  const out = new Map(), inv = m?.inventory;
  const bump = (id, n) => out.set(id, (out.get(id) || 0) + n);
  for (const bag of ['cargo', 'stash']) for (const [id, n] of Object.entries(inv?.[bag] || {})) bump(`${bag}:${id}`, n);
  const fit = m?.ship?.loadout;
  if (fit?.battery) for (const id of equipmentIds({ upgrades: [], ...fit })) bump(`fitted:${id}`, 1);
  return out;
}
/** Where each thing lies in the hold, the stash and the box being looked into, turned or not; not how much is left in a lot (that is the guns' business). */
const cells = (list) => (list || []).map((e) => e ? entryId(e) + (isTurned(e) ? '~' : '') : '');

export class LootSound {
  constructor(audio) {
    this.audio = audio;
    this.prying = new Map();      // crate id -> the sources of its search, to cut short if it is given up
  }

  /**
   * A thing put down: the sound of what it is made of, lower and louder the heavier it is (a tray of shot lands
   * deep, a single ball high and light), and under the heaviest a thud that shakes the boards.
   */
  put(id, vol = 1) {
    const m = materialOf(id);
    if (!m) return;
    const h = heft(id);
    this.audio.play('loot_' + m, { vol: (0.8 + 0.3 * h) * vol, rate: 1.18 - 0.36 * h, voices: 2, spread: 0.05 });
    if (h > 0.55 && !DELICATE.has(m)) this.audio.play('loot_heavy', { vol: (h - 0.3) * 1.4 * vol, rate: 1.05 - 0.15 * h, voices: 2, spread: 0.04 });
  }
  /** The lid thrown open with a wooden clank: the search is done, or a searched box is opened again. */
  open() { this.audio.play('crate_open', { vol: 1, voices: 1, spread: 0.04 }); }
  /** A thing picked up in the inventory: a light scrape, or for a heavy thing a heave across the planks. */
  lift(id) {
    const h = id ? heft(id) : 0.3;
    if (h > 0.55 && !DELICATE.has(materialOf(id))) this.audio.play('loot_heave', { vol: 0.6 + 0.3 * h, rate: 1.05 - 0.15 * h, voices: 2, spread: 0.05 });
    else this.audio.play('loot_lift', { vol: 0.6 + 0.3 * h, rate: 1.15 - 0.3 * h, voices: 2, spread: 0.08 });
  }
  /** A lot split in two (what: 'split') or put into another (what: 'merge'), by what the lots are of. */
  regroup(what, fam) { this.audio.play(`${what}_${fam}`, { vol: 0.95, voices: 2, spread: 0.05 }); }
  /** A thing dropped where it won't go. */
  deny() { this.audio.play('loot_deny', { vol: 0.85, voices: 1 }); }

  /** What changed between the server's last word on our captain and this one. open: the inventory is open. */
  update(prev, m, open) {
    if (!prev || !m) return;
    this.searches(prev, m);
    // things move only by the captain's hand in the inventory; with it shut, shot spent at the guns is not a thing put down
    if (open) this.moves(prev, m);
  }

  searches(prev, m) {
    const before = new Map((prev.nearbyLoot || []).map((c) => [c.id, c])), now = new Map((m.nearbyLoot || []).map((c) => [c.id, c]));
    for (const [id, c] of now) {
      const was = before.get(id);
      if (c.left != null && was?.left == null && !c.searched) {
        // the search begins: the lid wrenched up, then hands rummaging through what is inside until the search is done
        const a = this.audio.play('crate_pry', { vol: 0.85, voices: 2 }), b = this.audio.play('loot_rummage', { vol: 0.95, voices: 2, delay: 0.9 });
        this.prying.set(id, [a, b].filter(Boolean));
      }
      if (c.searched && was && !was.searched) { this.prying.delete(id); this.open(); }
    }
    // given up (she made way, or drifted out of reach): the prying stops
    for (const [id, srcs] of this.prying) {
      const c = now.get(id);
      if (c?.left != null) continue;
      if (!c?.searched) for (const s of srcs) { try { s.stop(); } catch { /* already over */ } }
      this.prying.delete(id);
    }
  }

  moves(prev, m) {
    // the hold, the stash and each box searched and looked into, before and after
    const inv0 = prev.inventory?.layout || {}, inv1 = m.inventory?.layout || {};
    const box = (p) => (p.nearbyLoot || []).filter((c) => c.searched).map((c) => [c.id, c.box?.layout]);
    const lists = [[inv0.cargo, inv1.cargo], [inv0.stash, inv1.stash], ...box(m).map(([id, l]) => [new Map(box(prev)).get(id), l])];
    // a lot split or put together: its own sound, not a thing put down (a split makes one lot more in the bag, a merge may make one fewer)
    for (const [x, y] of lists) {
      const r = x && y && regrouped(x, y);
      if (r) { this.regroup(...r); return; }
    }
    const a = counts(prev), b = counts(m), changed = [];
    for (const k of new Set([...a.keys(), ...b.keys()])) if ((a.get(k) || 0) !== (b.get(k) || 0)) changed.push(k.slice(k.indexOf(':') + 1));
    // a kit or a dose used up is the use's own sound, not a thing put down
    const total = (c, id) => [...c].reduce((n, [k, v]) => n + (k.endsWith(':' + id) ? v : 0), 0);
    const moved = changed.filter((id) => !(ITEMS[id]?.kind === 'consumable' && total(b, id) < total(a, id)));
    if (moved.length) { this.put(moved[0]); return; }
    if (changed.length) return;
    // nothing came or went, but something was moved about or turned where it lies: the same sound, softer
    for (const [x, y] of lists) {
      if (!x || !y) continue;
      const cx = cells(x), cy = cells(y);
      const i = cy.findIndex((e, j) => e && e !== cx[j]);
      if (i >= 0) { this.put(cy[i].replace('~', ''), 0.6); return; }
    }
  }
}
