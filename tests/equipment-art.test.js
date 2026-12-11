import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { ITEMS, footprint, iconFor } from '../src/sim/inventory.js';
import VIEWS from '../assets/inventory/views.js';

const CELL = 36;   // voxels to a cell (VOX_PER_CELL in src/client/inventory.js)
const modeled = Object.keys(ITEMS).filter((id) => (ITEMS[id].kind === 'battery' || ITEMS[id].kind === 'equipment') && iconFor(id) === id);

test('equipment art: every battery and every hull, rigging and gun fitting has a model of its own', () => {
  for (const id of Object.keys(ITEMS)) {
    const d = ITEMS[id];
    if (d.kind === 'battery' || (d.kind === 'equipment' && ['hull', 'rig', 'guns'].includes(d.slot))) assert.ok(modeled.includes(id), id);
  }
});

test('equipment art: each model is baked as stowed and turned, and fits the cells it takes', () => {
  for (const id of modeled) {
    for (const f of [id, id + '-turned']) assert.ok(existsSync(new URL(`../assets/inventory/${f}.png`, import.meta.url)), f);
    const v = VIEWS[id];
    assert.ok(v?.flat && v?.turned, id);
    const [w, h] = footprint(id);
    const [, , , , , ow] = v.flat, [, , , , , tw] = v.turned;
    assert.ok(ow <= w * CELL, `${id}: ${ow} wide for ${w} cells`);       // drawn at full size, not shrunk to fit
    assert.ok(tw <= h * CELL, `${id} turned: ${tw} wide for ${h} cells`);
  }
});
