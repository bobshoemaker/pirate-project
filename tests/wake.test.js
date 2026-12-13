// What a ship leaves on the water (leaveWake in src/client/view.js): a V from her bow, quarter waves and a churned band astern.
import test from 'node:test';
import assert from 'node:assert/strict';
import { leaveWake, WAKE_OPEN } from '../src/client/view.js';

const INFO = { bow: 30, stern: -30, beam: 9 };
const mid = (lo, hi) => (lo + hi) / 2;                 // no chance in it
const wake = (speed, way = speed / 45, seen = 1) => { const out = []; leaveWake(out, 100, 50, 1, 0, INFO, speed, way, seen, mid); return out; };

test('a ship under way leaves a bow wave either side, a quarter wave either side, and churned water astern', () => {
  const w = wake(40);
  assert.equal(w.length, 7);
  const arms = w.filter((f) => f.x > 120 && f.drag < 0.2);
  assert.equal(arms.length, 2, 'an arm either side of her bow');
  assert.ok(arms[0].vy * arms[1].vy < 0, 'opening away from each other');
  for (const a of arms) {
    assert.ok(Math.abs(a.vx) < 1e-9, 'standing still along her track, so the arms open into a V behind her');
    assert.ok(Math.abs(Math.abs(a.vy) - 40 * WAKE_OPEN) < 1e-9, 'at a fixed share of her speed: the same angle at any speed');
  }
  const quarters = w.filter((f) => f.x < 80 && f.drag < 0.2);
  assert.equal(quarters.length, 2);
  assert.ok(Math.abs(quarters[0].vy) < Math.abs(arms[0].vy), 'a narrower V from her stern');
  const churn = w.filter((f) => f.fade > 3);
  assert.equal(churn.length, 1);
  assert.ok(churn[0].x < 75 && Math.abs(churn[0].y - 50) <= INFO.beam / 2, 'dead astern, within her beam');
  assert.ok(churn[0].life > Math.max(...arms.map((a) => a.life)), 'the churned water lingers longest');
});

test('the faster she goes the more she leaves; barely moving, nothing; in the mist, fainter', () => {
  assert.deepEqual(wake(2), [], 'drifting');
  const slow = wake(8), fast = wake(40);
  assert.equal(slow.length, 7);
  slow.forEach((f, i) => { assert.ok(f.k < fast[i].k, 'fainter'); assert.ok(f.life < fast[i].life, 'and sooner gone'); });
  wake(40, 40 / 45, 0.5).forEach((f, i) => assert.ok(Math.abs(f.k - fast[i].k / 2) < 1e-9));
});
