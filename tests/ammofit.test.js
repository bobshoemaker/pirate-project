import test from 'node:test';
import assert from 'node:assert/strict';
import { ammoFit } from '../src/client/ammofit.js';
import { AMMO_SUPPLIES } from '../src/sim/inventory.js';
import { BATTERY, defaultLoadout, withGrade, withWork } from '../src/ships.js';

const names = rows => rows.map(row => row.name);
const fitted = (item, loadout) => names(ammoFit(item, loadout).weapons.filter(w => w.equipped));

test('each ammo lot lists every compatible family once, including partial lots', () => {
  for (const [kind, lots] of Object.entries(AMMO_SUPPLIES)) {
    for (const lot of lots) {
      const card = ammoFit(lot);
      assert.ok(card.role);
      assert.deepEqual(card, ammoFit(lot + '~@1'));
      const expected = Object.values(BATTERY).filter(b => b.ammoTypes.includes(kind)).map(b => b.name);
      expected.push(({ swivel: 'Swivel guns', bomb: 'Mortar' })[kind] ?? 'Chase guns');
      assert.deepEqual(names(card.weapons), expected);
      assert.deepEqual(fitted(lot), []);
    }
  }
  for (const id of ['fruit', 'repair', 'planks_1', 'battery_medium', undefined]) assert.equal(ammoFit(id), null);
});

test('chase guns share the fitted battery limits even when modified', () => {
  const ship = { cls: 'brig', battery: withGrade(withWork('long', 'bored'), 3), upgrades: [withGrade('chasers', 1)] };
  assert.deepEqual(fitted('round_shot_1', ship), ['Long guns', 'Chase guns']);
  assert.deepEqual(fitted('chain_shot_1', ship), ['Long guns', 'Chase guns']);
  assert.deepEqual(fitted('grapeshot_1', ship), []);
  ship.battery = 'carronade';
  assert.deepEqual(fitted('grapeshot_1', ship), ['Carronades', 'Chase guns']);
  assert.deepEqual(fitted('chain_shot_1', ship), []);
});

test('dedicated ammo recognizes native and fitted weapons without marking unrelated guns', () => {
  const brig = defaultLoadout('brig');
  assert.deepEqual(fitted('swivel_shot_1', brig), []);
  assert.deepEqual(fitted('mortar_shell_1', brig), []);
  for (const cls of ['piragua', 'xebec']) assert.deepEqual(fitted('swivel_shot_1', defaultLoadout(cls)), ['Swivel guns']);
  brig.upgrades = [withWork('swivels', 'stocks'), withGrade('mortar', 3)];
  assert.deepEqual(fitted('swivel_shot_1', brig), ['Swivel guns']);
  assert.deepEqual(fitted('mortar_shell_1', brig), ['Mortar']);
  assert.deepEqual(fitted('round_shot_1', brig), [BATTERY[brig.battery].name]);
});
