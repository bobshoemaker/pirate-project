import test from 'node:test';
import assert from 'node:assert/strict';
import { BATTERY, UPGRADES, allowedAmmo, computeStats, defaultLoadout } from '../src/ships.js';

const stats = (upgrades = [], battery = 'medium') => computeStats({ ...defaultLoadout('frigate'), battery, upgrades }, 5);

test('equipment catalog: ammunition restrictions preserve the universal fallback and copied lists', () => {
  for (const [id, battery] of Object.entries(BATTERY)) {
    assert.ok(allowedAmmo(id).includes('round'), id);
    assert.equal(new Set(battery.ammoTypes).size, battery.ammoTypes.length);
    assert.ok(battery.ammoTypes.every(type => ['round', 'chain', 'grape'].includes(type)));
    assert.deepEqual(stats([], id).ammoTypes, allowedAmmo(id));
    const copy = allowedAmmo(id); copy.push('invalid');
    assert.ok(!allowedAmmo(id).includes('invalid'));
  }
  for (const id of ['heavy', 'long', 'culverin']) assert.deepEqual(allowedAmmo(id), ['round', 'chain']);
  assert.deepEqual(allowedAmmo('carronade'), ['round', 'grape']);
  assert.deepEqual(allowedAmmo('missing'), ['round']);
});

test('equipment catalog: new batteries buy distinct tactical roles instead of strict power upgrades', () => {
  const { falconet: rapid, light, culverin: escort, medium, long } = BATTERY;
  assert.ok(rapid.reload < light.reload && rapid.weight < light.weight);
  assert.ok(rapid.power / rapid.reload < light.power / light.reload);
  assert.ok(rapid.range < light.range && rapid.spread > light.spread);
  assert.ok(escort.range > medium.range && escort.spread < medium.spread);
  assert.ok(escort.reload > medium.reload && escort.weight > medium.weight);
  assert.ok(escort.range < long.range && escort.spread > long.spread);
  assert.ok(escort.reload < long.reload && escort.power > long.power);
});

test('equipment catalog: turn, acceleration and speed sails retain different costs', () => {
  const baseline = stats(), turn = stats(['maneuvering']), acceleration = stats(['sprinter']), speed = stats(['racing']);
  for (const st of [turn, acceleration, speed]) {
    assert.ok(st.ok);
    assert.equal(st.reload, baseline.reload, 'sails cannot change reload');
    assert.equal(st.spread, baseline.spread, 'sails cannot change accuracy');
  }
  assert.ok(turn.turn > baseline.turn && turn.speed < baseline.speed);
  assert.ok(acceleration.acceleration > baseline.acceleration && acceleration.turn < baseline.turn);
  assert.ok(speed.speed > baseline.speed && speed.acceleration < baseline.acceleration);
  assert.ok(speed.rigDamage > baseline.rigDamage);
  assert.equal(acceleration.acceleration / baseline.acceleration, 1.3);
});

test('equipment catalog: hull health and reduction are separate equipment choices with mobility costs', () => {
  const baseline = stats(), health = stats(['ribs']), armor = stats(['ironbands']);
  assert.ok(health.ok && armor.ok);
  assert.equal(health.hullMax, baseline.hullMax * 1.4);
  assert.equal(health.armor, baseline.armor);
  assert.equal(armor.hullMax, baseline.hullMax);
  assert.equal(armor.armor, 0.6);
  for (const st of [health, armor]) {
    assert.ok(st.speed < baseline.speed && st.turn < baseline.turn && st.acceleration < baseline.acceleration);
  }
  const stacked = computeStats({ cls: 'galleon', battery: 'light', upgrades: ['ironbands', 'oak', 'bulkheads'] }, 5);
  assert.ok(stacked.armor >= 0.4, 'stacked protection obeys the global reduction cap');
  for (const id of ['ribs', 'ironbands', 'maneuvering', 'sprinter', 'racing']) assert.ok(UPGRADES[id].value > 0);
});
