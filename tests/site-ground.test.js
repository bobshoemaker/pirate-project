// The ground a fort or a village stands on (drawnCoast in src/client/coast.js, coast() in the land shader): dry all
// round its walls, but not a round pad set down on the shore.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MAPS, mapFrame } from '../src/sim/maps.js';
import { layout } from '../src/sim/voyage.js';
import { Chart } from '../src/sim/chart.js';
import { drawnCoast } from '../src/client/coast.js';
import polys from '../assets/maps/strait.js';

const m = Object.values(MAPS).find((o) => o.id === 'strait'), chart = new Chart(polys, mapFrame(m)), lay = layout(m, chart);
const rings = lay.places.map((q) => [q.fort.x, q.fort.y, q.radius]);
const drawn = drawnCoast(chart, rings, 1), wild = drawnCoast(chart, [], 1);
/** How far from a site's middle its shore lies along a bearing (art px), or Infinity where the land runs on. */
function shoreAt(q, a) {
  for (let r = q.radius; r < q.radius * 2.6 + 40; r += 0.5) if (drawn(q.fort.x + Math.cos(a) * r, q.fort.y + Math.sin(a) * r) > 0) return r;
  return Infinity;
}

test('every site has dry ground under it and a little way past its walls, all round', () => {
  for (const q of lay.places) {
    for (let a = 0; a < Math.PI * 2; a += 0.05) for (const k of [0.3, 0.7, 1, 1.08]) {
      const x = q.fort.x + Math.cos(a) * q.radius * k, y = q.fort.y + Math.sin(a) * q.radius * k;
      assert.ok(drawn(x, y) < 0, `${q.name}: wet at ${k} of its radius`);
    }
  }
});

test('where a castle stands out past the shore, its ground is not a round pad: it runs out unevenly', () => {
  const q = lay.places.find((o) => o.name === 'Gibraltar');
  // the bearings on which the land was made for it (open water without the castle)
  const made = [];
  for (let a = 0; a < Math.PI * 2; a += 0.05) {
    if (wild(q.fort.x + Math.cos(a) * q.radius * 1.1, q.fort.y + Math.sin(a) * q.radius * 1.1) > 4) made.push(shoreAt(q, a));
  }
  assert.ok(made.length > 20, `${made.length} bearings of made ground`);
  assert.ok(made.every((r) => r >= q.radius * 1.08), 'never closer than its walls');
  const near = Math.min(...made), far = Math.max(...made.filter(Number.isFinite));
  assert.ok(far - near > 12, `the shore lies ${near.toFixed(0)} to ${far.toFixed(0)} px off its middle, not at one distance`);
  assert.ok(far < q.radius * 2.2, 'and no great way out to sea');
});

test('away from the sites the shore is left as it was', () => {
  // somewhere far from every site the two coasts are the same
  let n = 0;
  for (let y = 500; y < chart.frame.h - 500; y += 211) for (let x = 500; x < chart.frame.w - 500; x += 197) {
    if (rings.some(([sx, sy, r]) => Math.hypot(x - sx, y - sy) < r * 1.7 + 170)) continue;
    assert.equal(drawn(x, y), wild(x, y)); n++;
  }
  assert.ok(n > 50);
});
