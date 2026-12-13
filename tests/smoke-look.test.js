import test from 'node:test';
import assert from 'node:assert/strict';
import * as fx from '../src/client/fx.js';
import { SprayBatch, DiscBatch } from '../src/renderer.js';

const ship = { half: 26, info: { beam: 8.6 }, speed: 0 };
const clear = () => { fx.bank.length = 0; fx.air.length = 0; };
const run = (view, wind, lit, after = 0) => {
  for (let i = 0; i < lit * 20; i++) { fx.smokeScreen(ship, view, 0.05, wind); fx.update(0.05); }
  for (let i = 0; i < after * 20; i++) fx.update(0.05);
};

test('smoke pots: the smoke pours from pots at her sides, not from all over her', () => {
  clear();
  const view = { x: 100, y: 50, heading: 0 };
  fx.smokeScreen(ship, view, 1, { x: 0, y: 0 });
  assert.ok(fx.bank.length >= 20, `${fx.bank.length} billows in a second`);
  for (const p of fx.bank) {
    assert.ok(Math.abs(Math.abs(p.y - 50) - (ship.info.beam + 1.5)) < 0.01, 'each starts just outside her side');
    assert.ok(Math.abs(p.x - 100) < ship.half, 'and within her length');
    assert.ok(p.z < 5 && p.vz > 0, 'low, and climbing');
  }
  const sides = new Set(fx.bank.map((p) => Math.sign(p.y - 50))), ends = new Set(fx.bank.map((p) => Math.sign(p.x - 100)));
  assert.equal(sides.size, 2); assert.equal(ends.size, 2);
});

test('smoke pots: the wind rolls the bank away down it, and it is gone a few seconds after the pots go out', () => {
  clear();
  const view = { x: 0, y: 0, heading: 0 };
  run(view, { x: -1, y: 0 }, 15);
  const xs = fx.bank.map((p) => p.x);
  assert.ok(Math.min(...xs) < -90, `the bank reaches ${Math.min(...xs).toFixed(0)} downwind`);
  assert.ok(Math.max(...xs) < ship.half + 10, 'and nothing of it goes far upwind');
  assert.ok(fx.bank.length > 100 && fx.bank.length < 400);
  run(view, { x: -1, y: 0 }, 0, 8.5);
  assert.equal(fx.bank.length, 0);
});

test('smoke pots: each billow is drawn as smoke, dirty off the pot and clean and thinning at the far end', () => {
  clear();
  const view = { x: 0, y: 0, heading: 0 };
  run(view, { x: -1, y: 0 }, 8);
  const b = { foam: new DiscBatch(), shadows: new DiscBatch(), air: new DiscBatch(), spray: new SprayBatch() };
  const renderer = { w: 2000, h: 2000, project: (cam, x, y, z = 0) => [x + 1000, y + 1000 - z], projectDir: (cam, x, y) => [x, y] };
  fx.draw(renderer, {}, { x: 0.5, y: -0.5 }, b);
  assert.equal(b.spray.count, fx.bank.length);
  const rows = [...Array(b.spray.count)].map((_, i) => [...b.spray.data.subarray(i * 8, i * 8 + 8)]);
  for (const [, , dirt, , r, thick, kind] of rows) {
    assert.equal(kind, 2);
    assert.ok(dirt >= 0 && dirt <= 1 && r > 0 && thick >= 0 && thick <= 3);
  }
  // drawn far to near, so the near billows lie over the far ones
  for (let i = 1; i < rows.length; i++) assert.ok(rows[i][1] >= rows[i - 1][1] - 30);
  const young = rows.filter((v) => v[4] < 6), old = rows.filter((v) => v[5] < 1.5);
  assert.ok(young.length && young.every((v) => v[2] > 0.5), 'fresh smoke is dirty');
  assert.ok(old.length && old.every((v) => v[2] < 0.5), 'thin old smoke is pale');
  assert.ok(b.shadows.count > 0 && b.shadows.count < rows.length, 'only the thick billows throw a shadow');
});
