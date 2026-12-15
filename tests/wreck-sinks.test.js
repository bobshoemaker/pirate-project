import test from 'node:test';
import assert from 'node:assert/strict';
import { Flotsam } from '../src/client/poi.js';

// a texture for every hull, as the renderer has them
const tex = new Proxy({}, { get: () => ({}) });
const cam = { x: 0, y: 0 };
const wreck = (emptied) => ({ wrecks: [{ id: 3, x: 10, y: 10, heading: 0, cls: 'brig', name: 'Mary', emptied, busy: false }], castaways: [], wind: [0, 0] });

test('a derelict picked clean settles and goes down, however far the page clock runs ahead of the game clock', () => {
  const f = new Flotsam();
  // the page has been open a minute and a half, the game clock (what the wrecks are drawn by) has run for only 20 s
  f.set(wreck(false), 90);
  const afloat = f.stacks(tex, cam, 20)[0].sunk;
  assert.ok(afloat > 6 && afloat < 8, `riding low before: ${afloat}`);
  f.set(wreck(true), 95);
  let last = -Infinity;
  for (const t of [25, 40, 70, 110]) {
    const s = f.stacks(tex, cam, t)[0];
    assert.ok(s.sunk >= afloat - 0.7, `never rises out of the water (${s.sunk.toFixed(1)} at ${t} s)`);
    assert.ok(s.sunk > last - 0.7, 'and goes on down');
    last = s.sunk;
  }
  assert.ok(last > 25, `well down after 85 s: ${last.toFixed(1)}`);
  assert.equal(f.stacks(tex, cam, 160).length, 0, 'and gone under');
});

test('a derelict already picked clean when first seen goes down from then, never up', () => {
  const f = new Flotsam();
  f.set(wreck(true), 500);
  const first = f.stacks(tex, cam, 3)[0].sunk;
  assert.ok(first >= 6.5, `starts where a derelict rides: ${first}`);
  assert.ok(f.stacks(tex, cam, 63)[0].sunk > first + 15);
});
