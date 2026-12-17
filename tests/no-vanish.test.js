// Ships nobody sails never vanish in front of a captain: one that gets where she is bound in a captain's sight lies
// there a while and sets off again, and is let go only once nobody can see her.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Voyage } from '../src/sim/voyage.js';
import { DT } from '../src/sim/ship.js';
import { VIEW } from '../src/sim/protocol.js';
import polys from '../assets/maps/strait.js';

test('no ship leaves the sea in a captain\'s sight without sinking', () => {
  const w = new Voyage('strait', polys, { minutes: 60, treasureAt: false });
  const s = w.join({ name: 'Anne', gold: 100 }).ship;
  // she lies off a village, where its fishing boats come home and its coasters put in
  const town = w.places.find((q) => q.id === 'algeciras');
  const [hx, hy] = w.openNear(town.x, town.y, 500);
  let lay = 0, onward = 0, away = 0;
  for (let i = 0; i < 300 / DT; i++) {
    Object.assign(s, { x: hx, y: hy, speed: 0, sail: 0, aggro: null, hull: 100, water: 0, fire: 0 });
    const before = [...w.ships.values()].filter((o) => o.ai).map((o) => [o, !!o.ai.moored]);
    w.tick(); w.drain();
    for (const [o, moored] of before) {
      if (!moored && o.ai.moored) lay++;
      if (moored && !o.ai.moored && w.ships.has(o.id)) onward++;
      if (w.ships.has(o.id) || o.sinking || o.gone) continue;
      const d = Math.hypot(o.x - s.x, o.y - s.y);
      assert.ok(d > VIEW, `a ${o.ai.fisher ? 'fishing boat' : o.ai.coaster ? 'coaster' : o.ai.role} vanished ${d | 0} px from her at ${w.t | 0} s`);
      away++;
    }
  }
  assert.ok(lay > 0, 'ships put in where she could see them');
  assert.ok(onward > 0, 'and set off again');
  assert.ok(away > 0, 'ships out of her sight are still let go');
});
