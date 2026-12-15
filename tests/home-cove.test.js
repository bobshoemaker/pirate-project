import test from 'node:test';
import assert from 'node:assert/strict';
import { World } from '../src/sim/world.js';

// The Caribbean is home only: captains stay in their cove and put to sea on the voyage maps.
test('home cove: no free roam on the Caribbean, and no NPCs sailing it', () => {
  const w = new World();
  assert.equal([...w.ships.values()].filter((s) => s.ai).length, 0);
  const p = w.join({});
  assert.equal(p.inside, true);
  w.command(p.id, { c: 'exit' });
  assert.equal(p.inside, true);
  assert.ok(w.drain().some((e) => e.t === 'toast' && e.to === p.id && /voyage/i.test(e.text)));
});

test('home cove: a captain left at sea on the old open Caribbean comes home with her cargo', () => {
  const roam = new World({ freeRoam: true, npcs: { trader: 0, navy: 0, raider: 0 } });
  const p = roam.join({});
  roam.command(p.id, { c: 'exit' });
  assert.equal(p.inside, false);
  p.ship.cargo = 40;
  roam.checkpoint(p);
  const saved = structuredClone(p.profile);
  assert.ok(saved.inventory.raid?.ship);
  const home = new World({ chart: roam.chart, saved: roam.save() });
  const q = home.join(saved);
  assert.equal(q.inside, true);
  assert.equal(q.profile.inventory.raid, null);
  assert.equal(q.profile.gold, (saved.gold || 0) + 40, 'what she carried as a sum comes home as gold');
  assert.equal(q.profile.fleet.pendingLoss, null);
});
