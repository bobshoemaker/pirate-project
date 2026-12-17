import test from 'node:test';
import assert from 'node:assert/strict';
import { bounds, width, spans } from '../assets/voyage-chart.js';
import { MAPS } from '../src/sim/maps.js';

test('the overview covers every voyage and contains complete, ordered land spans', () => {
  for (const m of MAPS) {
    assert.ok(m.bounds.west >= bounds.west && m.bounds.east <= bounds.east &&
      m.bounds.south >= bounds.south && m.bounds.north <= bounds.north, m.name);
  }
  for (const row of spans) {
    assert.equal(row.length % 2, 0);
    assert.ok(row.every((x, i) => Number.isInteger(x) && x >= 0 && x <= width && (!i || x > row[i - 1])));
  }
});

test('large land masses and open oceans stay on the correct sides of the coastline', () => {
  const isLand = (lon, lat) => {
    const row = spans[Math.floor((bounds.north - lat) * spans.length / (bounds.north - bounds.south))];
    const x = (lon - bounds.west) * width / (bounds.east - bounds.west);
    return row.filter(startOrEnd => startOrEnd <= x).length % 2 === 1;
  };
  assert.equal(isLand(0, 67.5), false, 'Norwegian Sea');
  assert.equal(isLand(90, 67.5), true, 'Siberia');
  assert.equal(isLand(20, 20), true, 'Sahara');
  assert.equal(isLand(78, -20), false, 'Indian Ocean');
});
