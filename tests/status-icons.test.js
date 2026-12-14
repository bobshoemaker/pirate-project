// The status icons over the ships at sea (src/client/status.js): what each ship shows, and what its card says.
import test from 'node:test';
import assert from 'node:assert/strict';
import { STATUSES, statusesOf, statusCard } from '../src/client/status.js';
import { Ship, STORE_USE } from '../src/sim/ship.js';
import { CONSUMABLES } from '../src/sim/inventory.js';
import { encodeSnapshot, decodeSnapshot } from '../src/sim/protocol.js';
import { defaultLoadout } from '../src/ships.js';

const ship = () => new Ship(defaultLoadout('brig'), 0, 0, 0);
const keys = (list) => list.map((q) => q.key);

test('her own ship shows each thing in effect on her, with the seconds it has left', () => {
  const s = ship();
  assert.deepEqual(statusesOf(s.state(), true), [], 'nothing at all: no row');
  for (const id of ['grog', 'smoke_pots', 'tallow']) CONSUMABLES[id].apply(s);
  s.fire = 0.2; s.wounded = 3; s.mendCooldown = 5; s.repairCooldown = 9; s.boostLeft = 12; s.douseLeft = 4;
  const list = statusesOf(JSON.parse(JSON.stringify(s.state())), true);
  assert.deepEqual(keys(list), ['fire', 'smoke', 'grog', 'tallow', 'boost', 'douse', 'busy', 'repair'], 'what hurts first, then her stores, then the cooldowns (her wounded are on the crew gauge, not here)');
  assert.equal(list.find((q) => q.key === 'grog').left, STORE_USE.grog.time);
  assert.equal(list.find((q) => q.key === 'fire').left, null, 'a fire has no time to run');
  const c = statusCard('grog', s, true, 12.3);
  assert.equal(c.title, 'Grog served');
  assert.match(c.text, /20% faster/);
  assert.equal(c.left, '13 s left');
});

test('another ship shows only what can be seen from outside her, as her snapshot carries it', () => {
  const s = ship();
  s.id = 7; s.fire = 0.3; s.wounded = 4; s.mendCooldown = 6; s.repairCooldown = 3;
  for (const id of ['grog', 'smoke_pots', 'tallow']) CONSUMABLES[id].apply(s);
  s.douseLeft = 5; s.boostLeft = 8;
  const seen = decodeSnapshot(encodeSnapshot(1, [s], [])).ships[0];
  for (const k of ['smoke', 'grog', 'tallow', 'douse', 'boost']) assert.equal(seen[k], true, k);
  seen.fire = s.fire;     // the client has her fire from her snapshot too (applyRemote)
  assert.deepEqual(keys(statusesOf(seen, false)), ['fire', 'smoke', 'grog', 'tallow', 'boost', 'douse'], 'not her wounded nor her hands\' cooldowns');
  assert.ok(statusesOf(seen, false).every((q) => q.left === null && q.ring === (q.key === 'fire' ? 0.3 : 1)), 'until the seconds are sent, full rings (and the fire as far as it has spread)');
  assert.equal(statusCard('tallow', seen, false, null).left, '');
  const plain = decodeSnapshot(encodeSnapshot(1, [Object.assign(ship(), { id: 8 })], [])).ships[0];
  assert.deepEqual(statusesOf(plain, false), []);
});

test('every status has a picture, a name and words for both her own ship and, if it shows, another', () => {
  for (const d of STATUSES) {
    assert.match(d.icon, /^<svg/, d.key);
    assert.ok(d.title, d.key);
    assert.ok(d.own, d.key);
    if (!d.mine) assert.ok(d.theirs, `${d.key} shows on other ships, so it needs words for them`);
  }
});

test('each sits in a ring, green for a buff and red for a nerf, that drains as its time runs out', () => {
  const s = ship();
  CONSUMABLES.grog.apply(s); s.grogLeft = STORE_USE.grog.time / 4;
  s.fire = 0.3; s.mendCooldown = STORE_USE.mend;
  const by = Object.fromEntries(statusesOf(s.state(), true).map((q) => [q.key, q]));
  assert.equal(by.grog.kind, 'buff');
  assert.ok(Math.abs(by.grog.ring - 0.25) < 1e-9, 'a quarter of its time left, a quarter of its ring');
  assert.equal(by.busy.kind, 'nerf');
  assert.equal(by.busy.ring, 1, 'just begun');
  assert.equal(by.fire.kind, 'nerf');
  assert.ok(Math.abs(by.fire.ring - 0.3) < 1e-9, 'a fire has no time to run: its ring is how far it has spread');
  assert.equal(statusCard('fire', s, true, null).left, '30% spread');
  for (const d of STATUSES) assert.ok(d.kind === 'buff' || d.kind === 'nerf', d.key);
  // a hull repair kit has just patched her: its ring is green, though what it counts down is the wait for the next
  const k = ship(); k.hull = 40; CONSUMABLES.repair.apply(k);
  assert.equal(statusesOf(k.state(), true).find((q) => q.key === 'repair').kind, 'buff');
});

test('another ship\'s rings drain too, from the seconds the server sends with what is in sight', () => {
  const s = ship();
  s.id = 9; CONSUMABLES.smoke_pots.apply(s); s.smokeLeft = STORE_USE.smoke.time / 2;
  const seen = decodeSnapshot(encodeSnapshot(1, [s], [])).ships[0];
  const [q] = statusesOf(seen, false, { smokeLeft: s.smokeLeft });
  assert.equal(q.key, 'smoke');
  assert.equal(q.left, s.smokeLeft);
  assert.ok(Math.abs(q.ring - 0.5) < 1e-9);
  assert.equal(statusCard('smoke', seen, false, q.left).left, `${Math.ceil(s.smokeLeft)} s left`);
});

test('each picture is 16 by 16 and stays inside the disc its ring leaves; the ring is lit from the top left', async () => {
  const { STATUS_ROOM, ringAt, RING } = await import('../src/client/status.js');
  for (const d of STATUSES) {
    assert.match(d.icon, /viewBox="0 0 16 16"/, d.key);
    for (const [, x, y, w] of d.icon.matchAll(/<rect x="(\d+)" y="(\d+)" width="(\d+)"/g)) {
      for (const px of [+x, +x + +w - 1]) assert.ok(Math.hypot(px - 7.5, +y - 7.5) <= STATUS_ROOM, `${d.key} at ${px},${y}`);
    }
  }
  const N = RING.size, mid = (N - 1) / 2, at = (a, r) => ringAt(Math.round(mid + Math.cos(a) * r), Math.round(mid + Math.sin(a) * r));
  const crest = N / 2 - 1 - RING.band / 2;
  assert.equal(ringAt(0, 0), null, 'clear outside the ring');
  assert.equal(at(0, N / 2 - 0.6), 'ink');
  assert.equal(ringAt(Math.round(mid), Math.round(mid)), 'disc');
  assert.ok(at(-Math.PI * 0.75, crest) > at(Math.PI * 0.25, crest) + 0.3, 'bright at the top left, in shade at the bottom right');
});

test('a row holds four: more fold into a "+N", the cooldowns first, and one about to run out takes a place to be seen out', async () => {
  const { foldStatuses, moreCard, STATUS_ROW, STATUS_SOON } = await import('../src/client/status.js');
  const s = ship();
  s.fire = 0.3; s.wounded = 4; s.mendCooldown = STORE_USE.mend; s.repairCooldown = 12;
  for (const id of ['grog', 'smoke_pots', 'tallow']) CONSUMABLES[id].apply(s);
  s.douseLeft = 8; s.boostLeft = 15;
  const all = statusesOf(s.state(), true);
  assert.equal(all.length, 8);
  const { shown, more } = foldStatuses(all);
  assert.equal(shown.length, STATUS_ROW);
  assert.deepEqual(keys(shown), ['fire', 'smoke', 'grog', 'tallow'], 'what hurts, then her stores at work');
  assert.deepEqual(keys(more), ['boost', 'douse', 'busy', 'repair']);
  const card = moreCard(more, s, true);
  assert.equal(card.title, '4 more in effect');
  assert.deepEqual(card.rows.map((r) => r.title), ['Sail stimulant', 'Deck awash', 'Hands busy', 'Repair kit cooling']);
  assert.equal(card.rows[0].left, '15 s left');
  assert.equal(card.rows[0].kind, 'buff');

  // up to one past the row, all show: a "+1" would take the room of the picture it hides
  assert.deepEqual(foldStatuses(all.slice(0, 5)), { shown: all.slice(0, 5), more: [] });
  assert.equal(foldStatuses(all.slice(0, 6)).more.length, 2);
  assert.deepEqual(foldStatuses([]), { shown: [], more: [] });

  // the repair kit's cooldown nearly out: it takes the place of the last in the row with time to spare
  s.repairCooldown = STATUS_SOON - 1;
  let f = foldStatuses(statusesOf(s.state(), true));
  assert.deepEqual(keys(f.shown), ['fire', 'smoke', 'grog', 'repair']);
  assert.deepEqual(keys(f.more), ['tallow', 'boost', 'douse', 'busy']);
  // three more nearly out: only those with time to run give up their places, never the fire
  s.douseLeft = 2; s.boostLeft = 3; s.tallowLeft = 4;
  f = foldStatuses(statusesOf(s.state(), true));
  assert.deepEqual(keys(f.shown), ['fire', 'tallow', 'boost', 'douse']);
  assert.equal(f.shown.length + f.more.length, 8, 'none lost');
  // one in the row already running out keeps its place
  s.douseLeft = 8; s.boostLeft = 15; s.tallowLeft = 30; s.repairCooldown = 12; s.grogLeft = 2; s.mendCooldown = 1;
  f = foldStatuses(statusesOf(s.state(), true));
  assert.deepEqual(keys(f.shown), ['fire', 'smoke', 'grog', 'busy']);
});
