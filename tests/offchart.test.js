// Merchantmen and the other ships nobody sails come in over the horizon and go off it again:
// never popping into sight or out of it on the chart, or anywhere a captain could see.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Voyage } from '../src/sim/voyage.js';
import { DT } from '../src/sim/ship.js';
import { VIEW } from '../src/sim/protocol.js';
import polys from '../assets/maps/strait.js';

test('NPCs sail off the chart, out of sight, before they are let go', () => {
  const w = new Voyage('strait', polys, { npcs: { trader: 8, navy: 0, raider: 2 }, minutes: 60 });
  const seen = new Map();
  let left = 0, came = 0;
  for (let i = 0; i < 900 / DT; i++) {
    const before = new Map([...w.ships.values()].filter((s) => s.ai).map((s) => [s.id, s]));
    w.tick(); w.drain();
    for (const [id, s] of before) {
      const off = w.offChart(s.x, s.y);
      if (!seen.has(id)) { seen.set(id, true); if (off > 0) { came++; assert.ok(off > VIEW, `a ${s.ai.role} came in ${off | 0} px off the chart, within sight`); } }
      if (w.ships.has(id) || s.sinking || s.gone) continue;
      // gone without sinking: off past everyone's sight, or arrived at a harbor, or taken
      if (off > 0) { left++; assert.ok(off > VIEW, `a ${s.ai.role} was let go ${off | 0} px off the chart, within sight`); }
    }
  }
  assert.ok(came > 0, 'some ships came in from beyond the chart');
  assert.ok(left > 0, 'some ships sailed off it');
});
