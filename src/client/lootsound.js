/**
 * The sounds of loot: a box adrift searched (the lid prised up, then opened), and things moved in and out of
 * the hold, the stash and the ship's fittings, each put down with the sound of what it is made of.
 *
 * It listens to the server's word on our captain (update, from onMe in src/main.js), so a sound means that a
 * thing really moved, not that it was asked to. The inventory adds what can't wait for that: a thing picked up,
 * and a thing that won't go where it is dropped (lift, deny).
 */
import { ITEMS, entryId, isTurned, equipmentIds } from '../sim/inventory.js';

/** What a thing sounds like when it is put down: one of the loot_ sounds. */
const MATERIAL = {
  jewels: 'jewels', pearls: 'jewels', treasure: 'jewels',
  fruit: 'crate', spices: 'crate', repair: 'crate', repair_large: 'crate',
  silk: 'cloth', boost: 'glass', iron: 'iron',
  upgrade_ironbands: 'iron', upgrade_copper: 'iron', upgrade_slings: 'iron', upgrade_chasers: 'iron', upgrade_swivels: 'iron', upgrade_locks: 'iron',
  upgrade_ribs: 'wood', upgrade_oak: 'wood', upgrade_spars: 'wood', upgrade_stern: 'wood', upgrade_bulkheads: 'wood', upgrade_pumps: 'wood',
  upgrade_maneuvering: 'cloth', upgrade_sprinter: 'cloth', upgrade_racing: 'cloth', upgrade_canvas: 'cloth', upgrade_studding: 'cloth', upgrade_tight: 'cloth',
};
export function materialOf(id) {
  if (MATERIAL[id]) return MATERIAL[id];
  if (/^(round_shot|chain_shot|grapeshot)_|^battery_/.test(id)) return 'iron';
  if (/^planks_/.test(id)) return 'wood';
  return ITEMS[id] ? 'crate' : null;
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

  put(id, vol = 1) {
    const m = materialOf(id);
    if (m) this.audio.play('loot_' + m, { ui: true, vol: 0.8 * vol, voices: 2, spread: 0.06 });
  }
  /** A thing picked up in the inventory. */
  lift() { this.audio.play('loot_lift', { ui: true, vol: 0.55, voices: 2, spread: 0.08 }); }
  /** A thing dropped where it won't go. */
  deny() { this.audio.play('loot_deny', { ui: true, vol: 0.7, voices: 1 }); }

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
        // the search begins: the lid prised up, nail by nail, as long as it takes (two takes, one after the other)
        const a = this.audio.play('crate_pry', { ui: true, vol: 0.75, voices: 2 }), b = this.audio.play('crate_pry', { ui: true, vol: 0.75, voices: 2, delay: 1.1 });
        this.prying.set(id, [a, b].filter(Boolean));
      }
      if (c.searched && was && !was.searched) { this.prying.delete(id); this.audio.play('crate_open', { ui: true, vol: 0.9, voices: 1 }); }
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
    const a = counts(prev), b = counts(m), changed = [];
    for (const k of new Set([...a.keys(), ...b.keys()])) if ((a.get(k) || 0) !== (b.get(k) || 0)) changed.push(k.slice(k.indexOf(':') + 1));
    // a kit or a dose used up is the use's own sound, not a thing put down
    const total = (c, id) => [...c].reduce((n, [k, v]) => n + (k.endsWith(':' + id) ? v : 0), 0);
    const moved = changed.filter((id) => !(ITEMS[id]?.kind === 'consumable' && total(b, id) < total(a, id)));
    if (moved.length) { this.put(moved[0]); return; }
    if (changed.length) return;
    // nothing came or went, but something was moved about or turned where it lies: the same sound, softer
    const inv0 = prev.inventory?.layout || {}, inv1 = m.inventory?.layout || {};
    const box = (p) => (p.nearbyLoot || []).filter((c) => c.searched).map((c) => [c.id, c.box?.layout]);
    const lists = [[inv0.cargo, inv1.cargo], [inv0.stash, inv1.stash], ...box(m).map(([id, l]) => [new Map(box(prev)).get(id), l])];
    for (const [x, y] of lists) {
      if (!x || !y) continue;
      const cx = cells(x), cy = cells(y);
      const i = cy.findIndex((e, j) => e && e !== cx[j]);
      if (i >= 0) { this.put(cy[i].replace('~', ''), 0.6); return; }
    }
  }
}
