// What a fight leaves on a ship's hull to be seen: burned timber (Ship.charred, in the rules so every captain sees
// the same) and shot scars (hullScars in src/client/view.js, from her hull points).
import test from 'node:test';
import assert from 'node:assert/strict';
import { Ship, CHAR_HULL } from '../src/sim/ship.js';
import { encodeSnapshot, decodeSnapshot } from '../src/sim/protocol.js';
import { defaultLoadout } from '../src/ships.js';
import { hullScars } from '../src/client/view.js';

const ship = () => new Ship(defaultLoadout('brig'), 0, 0, 0);
const env = { feed() {}, explode() {} };
const burn = (s, secs) => { for (let i = 0; i < secs * 20; i++) s.burn(0.05, env); };

test('a fire chars her as it burns, and the scorch stays when the fire is out', () => {
  const s = ship();
  s.hull = 60;
  assert.equal(s.charred, 0);
  s.fire = 0.5;
  burn(s, 2);
  const early = s.charred;
  assert.ok(early > 0.05 && early < 0.5, `two seconds of a middling fire: ${early.toFixed(2)}`);
  burn(s, 3);
  assert.ok(s.charred > early, 'more, the longer it burns');
  const left = s.charred;
  s.fire = 0;
  burn(s, 10);
  assert.equal(s.charred, left, 'out, and what burned is still burned');
  assert.ok(s.charred <= 1);
});

test('repairs take the scorch off with the damage: a sound ship shows none', () => {
  const s = ship();
  s.hull = 40; s.charred = 1;
  burn(s, 0.1);
  assert.equal(s.charred, 1, 'badly damaged: all of it shows');
  s.hull = 100 - CHAR_HULL / 2;
  burn(s, 0.1);
  assert.ok(Math.abs(s.charred - 0.5) < 1e-9, 'half repaired, half of it is left');
  s.hull = 100;
  burn(s, 0.1);
  assert.equal(s.charred, 0);
  s.hull = 50;
  burn(s, 0.1);
  assert.equal(s.charred, 0, 'and it does not come back with new damage');
});

test('other captains see it: it goes in her snapshot, and is kept with her condition', () => {
  const s = ship();
  s.id = 3; s.hull = 50; s.charred = 0.6;
  const seen = decodeSnapshot(encodeSnapshot(1, [s], [])).ships[0];
  assert.ok(Math.abs(seen.charred - 0.6) < 0.005);
  assert.ok(Math.abs(seen.hull - 50) < 0.5, 'and the bytes after it are still where they were');
  const t = ship();
  t.setState(s.state());
  assert.equal(t.charred, 0.6);
  const old = s.state(); delete old.charred;
  const u = ship();
  u.setState(old);
  assert.equal(u.charred, 0, 'a condition saved before there was any scorch');
});

test('shot scars come on as her hull goes: none on a sound ship, all of them as she sinks', () => {
  assert.equal(hullScars(100), 0);
  assert.equal(hullScars(97), 0, 'the first ball or two leave no mark to speak of');
  assert.equal(hullScars(0), 1);
  let last = 0;
  for (let h = 100; h >= 0; h -= 5) { const k = hullScars(h); assert.ok(k >= last && k <= 1); last = k; }
  assert.ok(hullScars(50) > 0.4 && hullScars(50) < 0.6);
});
