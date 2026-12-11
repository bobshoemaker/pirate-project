// For tests: search loot adrift, then take aboard everything in it that fits, one thing at a time, as a captain
// dragging each into the hold would (each goes wherever it first fits).
import { DT } from '../src/sim/ship.js';
import { SEARCH_TIME } from '../src/sim/inventory.js';

export function searchAndTake(w, p, id) {
  w.command(p.id, { c: 'search', id });
  for (let i = 0; i < Math.ceil(SEARCH_TIME / DT) + 2 && p.search; i++) w.tick();
  for (const item of Object.keys(w.crates.get(id)?.items || {})) {
    for (;;) {
      const before = w.crates.get(id)?.items[item];
      if (!before) break;
      w.command(p.id, { c: 'inventory', action: 'take', crate: id, item });
      if (w.crates.get(id)?.items[item] === before) break;
    }
  }
}

/** A new captain starts with shot aboard (initInventory); a test about packing the hold starts from an empty one. */
export function emptyHold(p) {
  p.profile.inventory.cargo = {}; p.profile.inventory.layout.cargo = [];
  return p;
}
