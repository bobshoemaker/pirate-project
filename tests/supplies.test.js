import test from 'node:test';
import assert from 'node:assert/strict';
import { ITEMS, footprint, iconFor, supplyLoot, canPack } from '../src/sim/inventory.js';
import { ownerOf } from '../src/sim/traders.js';
import { existsSync } from 'node:fs';

const SUPPLIES = ['round_shot', 'chain_shot', 'grapeshot', 'planks'].flatMap((k) => [1, 2, 3].map((t) => `${k}_${t}`));

test('supplies: each of the three sizes of stock is an item with its baked icon, sold by the quartermaster', () => {
  for (const id of SUPPLIES) {
    const d = ITEMS[id];
    assert.equal(d.kind, 'supply', id);
    assert.ok(existsSync(new URL(`../assets/inventory/${iconFor(id)}.png`, import.meta.url)), id);
    assert.equal(ownerOf(id), 'inez');
    assert.ok(canPack({ [id]: 1 }, 12), id);
    assert.ok(Number.isInteger(d.count) && d.count > 0 && typeof d.unit === 'string', id);   // shown on its cell
  }
  for (const k of ['round_shot', 'chain_shot', 'grapeshot', 'planks']) {
    const area = [1, 2, 3].map((t) => footprint(`${k}_${t}`).reduce((a, b) => a * b));
    assert.ok(area[0] < area[1] && area[1] < area[2], k);         // more stock takes more room
    assert.ok(ITEMS[`${k}_1`].weight < ITEMS[`${k}_3`].weight, k);
    assert.ok(ITEMS[`${k}_1`].count < ITEMS[`${k}_2`].count && ITEMS[`${k}_2`].count < ITEMS[`${k}_3`].count, k);
  }
});

test('supplies: a ship\'s cargo sometimes holds one lot, of the kinds her trade would carry', () => {
  assert.deepEqual(supplyLoot('Merchant ship', 0.9), {});
  assert.deepEqual(supplyLoot('Wreck', 0.4, 0.5), { planks_1: 1 });
  assert.deepEqual(supplyLoot('Pirate ship', 0.1, 0.99), { grapeshot_2: 1 });
  assert.deepEqual(supplyLoot('Pirate ship', 0.01, 0.4), { chain_shot_3: 1 });
  assert.deepEqual(supplyLoot('Someone else', 0.3, 0), { planks_1: 1 });
  for (let i = 0; i < 200; i++) {
    const bag = supplyLoot(['Merchant ship', 'Pirate ship', 'Wreck'][i % 3], i / 200, (i * 37 % 100) / 100);
    for (const id of Object.keys(bag)) assert.ok(SUPPLIES.includes(id), id);
    assert.ok(Object.keys(bag).length <= 1);
  }
});
