import test from 'node:test';
import assert from 'node:assert/strict';
import { usePreview } from '../src/client/usepreview.js';
import { Ship } from '../src/sim/ship.js';
import { CONSUMABLES, useBlocked } from '../src/sim/inventory.js';

const brig = () => new Ship({ cls: 'brig', battery: 'medium', upgrades: ['stern'] }, 0, 0, 0);
const row = (card, key) => new Map(card.rows).get(key);

test('consumable cards cover every store and use the server restrictions without changing a ship', () => {
  const ship = brig().state(), before = structuredClone(ship);
  for (const home of [true, false]) for (const id of Object.keys(CONSUMABLES)) {
    const card = usePreview(id, ship, home);
    assert.ok(card.effect, id);
    assert.equal(card.blocked, useBlocked(id, ship, home), id);
    for (const [k, v] of card.rows) assert.doesNotMatch(k + v, /undefined|NaN/);
  }
  assert.deepEqual(ship, before);
  assert.equal(usePreview('fruit', ship, false), null);
});

test('kit preview uses fitted HP, caps healing and shares the kit cooldown', () => {
  for (const id of ['repair', 'repair_large']) {
    const s = brig();
    for (const hull of [23.5, 90]) {
      s.hull = hull;
      s.repairCooldown = 0;
      const card = usePreview(id, s.state(), false);
      const hp = () => Math.ceil(s.stats.hullMax * s.hull / 100);
      const start = hp();
      CONSUMABLES[id].apply(s);
      assert.equal(row(card, 'Hull'), start + ' → ' + hp() + ' / ' + s.stats.hullMax);
      assert.equal(row(card, 'Unused healing'), hull === 90 ? (id === 'repair' ? '20%' : '45%') + ' of max hull' : undefined);
      assert.equal(row(usePreview('repair_large', s.state(), false), 'Cooldown left'), s.repairCooldown + 's');
    }
  }
});

test('active buffs, partial crew recovery and disabled use are explicit', () => {
  const s = brig();
  s.boostLeft = 4.3;
  const boost = usePreview('boost', s.state(), false);
  assert.equal(row(boost, 'Active for'), '5s');
  assert.match(row(boost, 'Duration'), /20s.*No refresh/);
  assert.ok(boost.blocked);
  s.wounded = 4;
  s.crew -= 2;
  assert.equal(row(usePreview('surgeon_chest', s.state(), false), 'Crew'), s.crew + ' → ' + s.crewMax);
  s.sinking = true;
  assert.match(usePreview('surgeon_chest', s.state(), false).blocked, /sinking/);
});
