import test from 'node:test';
import assert from 'node:assert/strict';
import { World } from '../src/sim/world.js';
import { ITEMS, footprint, bonusLoot, crateLoot, raidLoot, useBlocked, CONSUMABLES } from '../src/sim/inventory.js';
import { ownerOf, TRADERS } from '../src/sim/traders.js';
import { resolveHull, AMMO } from '../src/damage.js';
import { defaultLoadout } from '../src/ships.js';

const w = new World({ freeRoam: true, npcs: { trader: 0, navy: 0, raider: 0 } });
const make = () => w.join({ loadout: defaultLoadout('sloop') });
const cmd = (p, action, item, qty = 1) => w.command(p.id, { c: 'inventory', action, item, qty, trader: ownerOf(item) });
const NEW_SUPPLIES = ['oakum', 'sailcloth', 'buckets', 'medicine', 'powder'];
const NEW_VALUABLES = ['doubloons', 'silver', 'rum', 'idol'];

/** A sloop at sea with one of each new supply aboard. */
function atSea() {
  const p = make(), inv = p.profile.inventory;
  p.profile.gold = 10000;
  for (const id of NEW_SUPPLIES) inv.stash[id] = 1;
  for (const id of NEW_SUPPLIES) cmd(p, 'load', id);
  for (const id of NEW_SUPPLIES) assert.equal(inv.cargo[id], 1, id + ' aboard');
  w.command(p.id, { c: 'exit' }); assert.equal(p.inside, false);
  return p;
}

test('PC-005 catalog: every new item has an effect or a buyer, and a footprint', () => {
  for (const id of NEW_SUPPLIES) {
    assert.equal(ITEMS[id].kind, 'consumable'); assert.ok(CONSUMABLES[id], id + ' has an effect');
    assert.equal(ownerOf(id), 'inez', id + ' is sold by the quartermaster');
  }
  for (const id of NEW_VALUABLES) { assert.equal(ITEMS[id].kind, 'loot'); assert.equal(ownerOf(id), 'tom'); }
  for (const id of Object.keys(ITEMS)) if (ITEMS[id].kind === 'consumable') assert.ok(CONSUMABLES[id], id + ' has an effect');
  assert.deepEqual(footprint('sailcloth'), [2, 1]); assert.deepEqual(footprint('rum'), [2, 2]);
  assert.deepEqual(footprint('idol'), [1, 2]); assert.deepEqual(footprint('idol~'), [2, 1]);
  assert.deepEqual(footprint('doubloons'), [1, 1]);
  // existing footprints are unchanged
  assert.deepEqual(footprint('fruit'), [2, 1]); assert.deepEqual(footprint('jewels'), [2, 2]); assert.deepEqual(footprint('battery_light'), [2, 1]);
});

test('tar & oakum stops every leak and nothing else', () => {
  const p = atSea(), s = p.ship, inv = p.profile.inventory;
  assert.equal(useBlocked('oakum', s, false), 'She is not leaking');
  cmd(p, 'use', 'oakum'); assert.equal(inv.cargo.oakum, 1);
  s.hull = 50; s.leak = 8;
  cmd(p, 'use', 'oakum');
  assert.equal(s.leak, 0); assert.equal(s.hull, 50); assert.equal(s.repairCooldown, 0); assert.equal(inv.cargo.oakum, undefined);
});

test('sailcloth patches standing canvas to 60%, never a fallen mast', () => {
  const p = atSea(), s = p.ship;
  assert.ok(useBlocked('sailcloth', s, false));
  s.rigs[0].hp = 10; s.rigs[1].hp = 90;
  const down = s.rigs.at(-1); down.hp = 0; down.felled = true;
  cmd(p, 'use', 'sailcloth');
  assert.equal(s.rigs[0].hp, 60); assert.equal(s.rigs[1].hp, 90); assert.equal(down.hp, 0); assert.equal(down.felled, true);
  assert.equal(p.profile.inventory.cargo.sailcloth, undefined);
});

test('fire buckets put a fire out and make fresh fires rarer for 30 seconds', () => {
  const p = atSea(), s = p.ship;
  s.fire = 0.6;
  cmd(p, 'use', 'buckets');
  assert.equal(s.fire, 0); assert.equal(s.dousedLeft, 30);
  assert.equal(useBlocked('buckets', s, false), 'The buckets are already standing by');
  // the same shots start a quarter as many fires
  const fires = (doused) => {
    let n = 0, seed = 1;
    const rng = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    for (let i = 0; i < 4000; i++) {
      Object.assign(s, { fire: 0, hull: 100, crew: s.crewMax, dousedLeft: doused ? 30 : 0 });
      resolveHull(s, AMMO.round, { dist: 30, u: 0, al: 0, dirAl: 0, z: 6, top: 8, ac: 1, power: 1 }, rng);
      if (s.fire > 0) n++;
    }
    return n;
  };
  const plain = fires(false), doused = fires(true);
  assert.ok(plain > 40, 'close shots start fires: ' + plain);
  assert.ok(doused < plain * 0.4, `doused ${doused} vs ${plain}`);
  // the timer runs down at sea
  s.dousedLeft = 1; s.step(2, w.env); assert.equal(s.dousedLeft, 0);
});

test('surgeon’s chest returns 15% of the complement, only at sea', () => {
  const p = make(), s = p.ship, inv = p.profile.inventory;
  inv.stash.medicine = 2; cmd(p, 'load', 'medicine', 2);
  s.crew = s.crewMax - 10;
  assert.equal(useBlocked('medicine', s, true), 'Recrew at home instead');
  cmd(p, 'use', 'medicine'); assert.equal(inv.cargo.medicine, 2);
  w.command(p.id, { c: 'exit' });
  s.crew = 1;
  cmd(p, 'use', 'medicine'); assert.equal(s.crew, 1 + Math.ceil(s.crewMax * 0.15));
  s.crew = s.crewMax - 1;
  cmd(p, 'use', 'medicine'); assert.equal(s.crew, s.crewMax);
  assert.equal(inv.cargo.medicine, undefined);
});

test('fine powder makes her shot 20% heavier for 45 seconds, without stacking', () => {
  const p = atSea(), s = p.ship;
  const power = () => { const before = w.balls.length; w.shoot(s, 1, 0); const b = w.balls.slice(before); w.balls.length = before; return b[0].power; };
  const plain = power();
  cmd(p, 'use', 'powder'); assert.equal(s.powderLeft, 45);
  assert.ok(Math.abs(power() - plain * 1.2) < 1e-9);
  assert.equal(useBlocked('powder', s, false), 'Fine powder is already in the guns');
  s.powderLeft = 0.5; s.step(1, w.env); assert.equal(s.powderLeft, 0);
  assert.equal(power(), plain);
});

test('consumable timers survive a reconnect and are cleared at home', () => {
  const p = atSea(), s = p.ship;
  cmd(p, 'use', 'powder'); cmd(p, 'use', 'buckets');
  w.checkpoint(p);
  const saved = structuredClone(p.profile); w.leave(p.id);
  const q = w.join(saved);
  assert.equal(q.ship.powderLeft, 45); assert.equal(q.ship.dousedLeft, 30);
  q.inside = true; w.tick();
  assert.equal(q.ship.powderLeft, 0); assert.equal(q.ship.dousedLeft, 0);
  w.leave(q.id); void s;
});

test('home-only refusals: timed supplies are not wasted in the hideout', () => {
  const p = make(), inv = p.profile.inventory;
  for (const id of ['buckets', 'powder']) { inv.stash[id] = 1; cmd(p, 'load', id); cmd(p, 'use', id); assert.equal(inv.cargo[id], 1, id); }
});

test('quartermaster sells the new supplies by tier', () => {
  const tiers = Object.fromEntries(TRADERS.inez.offers.map((o) => [o.item, o.tier]));
  assert.deepEqual(tiers, { repair: 1, oakum: 1, sailcloth: 1, boost: 2, buckets: 2, medicine: 2, repair_large: 3, powder: 3 });
  const p = make(); p.profile.gold = 1000;
  w.command(p.id, { c: 'inventory', action: 'buy', item: 'oakum', trader: 'inez' });
  assert.equal(p.profile.inventory.stash.oakum, 1); assert.equal(p.profile.gold, 970);
  w.command(p.id, { c: 'inventory', action: 'buy', item: 'powder', trader: 'inez' });
  assert.equal(p.profile.inventory.stash.powder, undefined);
});

test('bonus loot: one extra find per crate; raidLoot itself unchanged', () => {
  assert.deepEqual(bonusLoot('Merchant ship', 0.1), { rum: 1 });
  assert.deepEqual(bonusLoot('Pirate ship', 0.55), { idol: 1 });
  assert.deepEqual(bonusLoot('Wreck', 0.95), {});
  assert.deepEqual(bonusLoot('Other wreck', 0), {});
  // dense valuables go first, so an auto-search takes them before fruit; others after
  assert.deepEqual(Object.keys(crateLoot('Merchant ship', 0.5, 0.25)), ['silver', 'fruit', 'pearls', 'repair']);
  assert.deepEqual(Object.keys(crateLoot('Merchant ship', 0.5, 0.1)), ['fruit', 'pearls', 'repair', 'rum']);
  assert.deepEqual(crateLoot('Wreck', 0.9, 0.99), raidLoot('Wreck', 0.9));
  // expected extra sale value per crate stays modest, and lowest for near-home wrecks
  const ev = (src) => { let v = 0; for (let i = 0; i < 1000; i++) for (const [id, n] of Object.entries(bonusLoot(src, (i + 0.5) / 1000))) v += ITEMS[id].kind === 'loot' ? ITEMS[id].price * n : Math.floor(ITEMS[id].price / 2) * n; return v / 1000; };
  const [m, pi, wr] = ['Merchant ship', 'Pirate ship', 'Wreck'].map(ev);
  assert.ok(wr < 20 && wr < m && wr < pi, JSON.stringify({ m, pi, wr }));
  assert.ok(m < 70 && pi < 70, JSON.stringify({ m, pi, wr }));
});

test('a searched crate brings the new valuables home to sell to Old Tom', () => {
  const p = make(), inv = p.profile.inventory;
  w.command(p.id, { c: 'exit' });
  const id = w.nextCrate++;
  w.crates.set(id, { id, x: p.ship.x, y: p.ship.y, value: 50, t0: w.t, source: 'Pirate ship', items: { doubloons: 1, idol: 1 } });
  p.ship.speed = 0; w.command(p.id, { c: 'search', id });
  assert.equal(inv.cargo.doubloons, 1); assert.equal(inv.cargo.idol, 1);
  inv.stash.doubloons = 1; inv.stash.idol = 1; p.inside = true; p.atBase = p.profile.base;
  const g = p.profile.gold;
  w.command(p.id, { c: 'inventory', action: 'sell', item: 'idol', trader: 'tom' });
  w.command(p.id, { c: 'inventory', action: 'sell', item: 'doubloons', trader: 'tom' });
  assert.equal(p.profile.gold, g + 450 + 110);
});
