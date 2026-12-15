import test from 'node:test';
import assert from 'node:assert/strict';
import { fitChange, fitTarget, keyChanges } from '../src/client/fitchange.js';
import { CLASSES } from '../src/ships.js';

const brig = { cls: 'brig', battery: 'medium', upgrades: [] };
const row = (f, label) => f.rows.find((r) => r.label === label);

test('a fitting card says what fitting it would change on her, better and worse', () => {
  const f = fitChange(brig, 8, 'upgrade_copper');
  assert.match(row(f, 'Speed').change, /^\+[78]%$/, 'a little less than 8%, for the weight'); assert.equal(row(f, 'Speed').good, true);
  assert.equal(row(f, 'Turning').good, false, 'and what it costs her');
  assert.match(row(f, 'Fittings').change, /→/);
  const sw = fitChange(brig, 8, 'upgrade_swivels');
  assert.deepEqual(sw.adds, ['Swivel guns: fire on their own at close range']);
});

test('a battery against hers, and the one fitted against medium guns', () => {
  const f = fitChange(brig, 8, 'battery_heavy');
  assert.equal(row(f, 'Power').change, '+50%');
  assert.equal(row(f, 'Fires every').good, false);
  assert.equal(row(f, 'Shot').change, 'round, chain');
  assert.equal(fitChange(brig, 8, 'battery_medium').note, 'The same as the guns she has.');
  assert.equal(fitChange({ ...brig, battery: 'long' }, 8, 'battery_long', true).title, 'Against medium guns');
});

test('a full socket is fitted in place of what is in it; a fitted one says what it gives her; no socket, no change', () => {
  const full = { ...brig, upgrades: Array.from({ length: CLASSES.brig.slots.guns }, (_, i) => ['swivels', 'chasers'][i]) };
  const f = fitChange(full, 8, 'upgrade_locks');
  assert.match(f.note, /^In place of her swivel guns/);
  assert.deepEqual(f.loses, ['Swivel guns: fire on their own at close range']);
  const g = fitChange(full, 8, 'upgrade_swivels', true);
  assert.equal(g.title, 'What it gives her'); assert.deepEqual(g.adds, ['Swivel guns: fire on their own at close range']);
  assert.equal(fitChange(full, 8, 'upgrade_swivels').note, 'She has one fitted already.');
  const noHold = Object.keys(CLASSES).find((c) => !CLASSES[c].slots.hold);
  assert.match(fitChange({ cls: noHold, battery: 'light', upgrades: [] }, 8, 'upgrade_hold').note, /no hold socket/);
});

test('each number changed says how much better it leaves her, for the card\'s gauges; words only where it is no ratio', () => {
  const f = fitChange(brig, 8, 'battery_heavy');
  assert.ok(Math.abs(row(f, 'Power').better - 1.5) < 1e-9, 'half as hard again');
  assert.ok(row(f, 'Fires every').better < 1, 'slower to reload is worse, though the number grows');
  assert.equal(row(f, 'Shot').better, null);
  assert.equal(row(f, 'Fittings').better, null);
  for (const r of f.rows) if (r.better !== null) assert.equal(r.better > 1, r.good, r.label);
  const c = fitChange(brig, 8, 'upgrade_copper');
  assert.ok(row(c, 'Speed').better > 1 && row(c, 'Turning').better < 1);
});

test('compact comparison keeps ammo compatibility and a tradeoff alongside the main gain', () => {
  const rows = keyChanges(fitChange(brig, 8, 'battery_heavy').rows);
  assert.deepEqual(rows.map((r) => r.label), ['Shot', 'Power', 'Fires every']);
  assert.deepEqual(keyChanges([]), []);
});

test('a new grade replaces the matching fitting even with a free socket or another fitting first', () => {
  for (const upgrades of [['swivels'], ['chasers', 'swivels']]) {
    const active = { ...brig, upgrades };
    const id = 'upgrade_swivels#3';
    assert.deepEqual(fitTarget(active, id), { slot: 'guns', index: upgrades.indexOf('swivels'), old: 'swivels' });
    const change = fitChange(active, 8, id);
    assert.match(change.note, /swivel guns/);
    assert.deepEqual(change.loses, []);
    assert.deepEqual(change.rows, []);
  }
});
