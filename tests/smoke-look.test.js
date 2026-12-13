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

test("a gun's smoke thins away see-through: it keeps its size and loses its body, and is drawn in the smoke's own batch", () => {
  clear();
  fx.balls.clear();
  fx.muzzle({ x: 0, y: 0, z: 5, balls: [] }, 0, 1, { x: 0, y: 0 });
  const renderer = { w: 2000, h: 2000, project: (cam, x, y, z = 0) => [x + 1000, y + 1000 - z], projectDir: (cam, x, y) => [x, y] };
  const drawn = () => {
    const b = { foam: new DiscBatch(), shadows: new DiscBatch(), air: new DiscBatch(), spray: new SprayBatch(), puffs: new DiscBatch() };
    fx.draw(renderer, {}, { x: 0.5, y: -0.5 }, b);
    return { b, puffs: [...Array(b.puffs.count)].map((_, i) => [...b.puffs.data.subarray(i * 8, i * 8 + 8)]) };
  };
  const young = drawn();
  assert.equal(young.puffs.length, 4);
  assert.ok(young.puffs.every((v) => v[7] === 1 && v[4] === 0), 'fresh smoke is solid and pale');
  assert.equal(young.b.air.count, 1, 'only the flash is left among the solid things in the air');
  for (let i = 0; i < 12; i++) fx.update(0.05);      // 0.6 s: every puff is past the first third of its life
  const old = drawn();
  assert.ok(old.puffs.length >= 1);
  assert.ok(old.puffs.every((v) => v[7] > 0 && v[7] < 1), 'older smoke is see-through');
  assert.ok(old.puffs.every((v) => v[2] > 1.5), 'and has not shrunk away');
  // how solid: whole, then falling steadily to nothing, never climbing again
  let last = 1;
  for (let a = 0; a <= 1.0001; a += 0.05) { const s = fx.puffSolid(a); assert.ok(s <= last + 1e-9 && s >= 0); last = s; }
  assert.equal(fx.puffSolid(0.2), 1);
  assert.ok(fx.puffSolid(1) < 1e-6);
});
