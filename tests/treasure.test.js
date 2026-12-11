// The treasure galleon: sighted halfway through, on every captain's chart, under escort, and worth taking.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Voyage, TREASURE_HOLD } from '../src/sim/voyage.js';
import { prizeValue } from '../src/sim/boarding.js';
import { beaten } from '../src/sim/ai.js';
import { ITEMS } from '../src/sim/inventory.js';
import { DT } from '../src/sim/ship.js';
import { VIEW } from '../src/sim/protocol.js';
import polys from '../assets/maps/strait.js';

const quiet = { npcs: { trader: 0, navy: 0, raider: 0 } };
const worth = Object.entries(TREASURE_HOLD).reduce((a, [id, n]) => a + ITEMS[id].price * n, 0);

function sighted(opts = {}) {
  const w = new Voyage('strait', polys, { ...quiet, treasureAt: 5, ...opts });
  const p = w.join({ name: 'Anne', gold: 100 });
  const events = [];
  while (!w.treasure) { w.tick(); events.push(...w.drain()); }
  events.push(...w.drain());
  return { w, p, events, T: w.treasure, s: w.ships.get(w.treasure.id) };
}

test('the treasure galleon is sighted halfway through, under escort, and every captain is told where she is', () => {
  const plain = new Voyage('strait', polys, quiet);
  assert.ok(Math.abs(plain.treasureAt - plain.length * 0.45) < 1, 'sighted a little before halfway by default');
  const { w, p, events, T, s } = sighted();
  assert.equal(s.cls, 'galleon');
  assert.ok(w.offChart(s.x, s.y) > VIEW, 'she comes in from beyond anyone\'s sight');
  assert.equal(T.state, 'sailing');
  assert.ok(T.from !== T.to, 'bound out by another way than she came in by');
  assert.equal([...w.ships.values()].filter((o) => o.ai?.role === 'escort' && o.ai.ward === s.id).length, 3);
  assert.ok(events.some((e) => e.t === 'news' && /treasure galleon/.test(e.text)));
  assert.ok(events.some((e) => e.t === 'toast' && e.to === p.id && /treasure galleon/.test(e.text)));
  const word = events.find((e) => e.t === 'treasure');
  assert.ok(word?.all && word.treasure.id === s.id && word.treasure.value === worth);
  assert.deepEqual(w.voyageInfo().treasure.id, s.id, 'a captain who joins later gets her too');
  // and keeps being told where she is
  let n = 0;
  for (let i = 0; i < 3 / DT; i++) { w.tick(); n += w.drain().filter((e) => e.t === 'treasure').length; }
  assert.ok(n >= 2);
  assert.ok(Math.hypot(w.treasure.x - s.x, w.treasure.y - s.y) < 1);
});

test('she does not strike like a merchantman', () => {
  const { w, p, s } = sighted();
  s.x = p.ship.x + 400; s.y = p.ship.y;
  s.hull = 70;
  assert.equal(beaten(s, p.ship), false);
  s.hull = 35;
  assert.equal(beaten(s, p.ship), true);
  assert.ok(prizeValue(s) >= worth + 2000, 'taken as a prize, she sells with her treasure');
});

test('sunk, her treasure and her coin float in her crates for whoever gets there first', () => {
  const { w, p, s } = sighted();
  s.x = p.ship.x + 300; s.y = p.ship.y;
  s.lastHit = { by: p.ship.id, t: w.t };
  s.founder(w.env);
  const news = w.drain().filter((e) => e.t === 'news').map((e) => e.text).join('|');
  assert.match(news, /going down, sunk by Anne/);
  assert.equal(w.treasure.state, 'sunk');
  const crates = w.treasure.wrecks.map((id) => w.crates.get(id));
  assert.equal(crates.length, 3, 'a galleon leaves three crates');
  assert.ok(crates.every(Boolean), 'all of them marked');
  assert.equal(w.treasure.wreck, crates[0].id, 'the chart marks the first');
  const all = {};
  for (const c of crates) for (const [id, n] of Object.entries(c.items)) all[id] = (all[id] || 0) + n;
  for (const [id, n] of Object.entries(TREASURE_HOLD)) assert.ok((all[id] || 0) >= n, `${id} in her crates`);
  assert.ok(all.coin >= 4, 'and her coin, in piles');
  assert.equal(p.voyage.sunk, 1);
  // picked clean, the word goes round
  for (const c of crates) c.items = {};
  w.tick();
  assert.equal(w.treasure.state, 'emptied');
  assert.ok(w.drain().some((e) => e.t === 'news' && /picked clean/.test(e.text)));
});

test('none at all when the voyage is set up without her', () => {
  const w = new Voyage('strait', polys, { ...quiet, treasureAt: false });
  for (let i = 0; i < 20 / DT; i++) w.tick();
  assert.equal(w.treasure, null);
});
