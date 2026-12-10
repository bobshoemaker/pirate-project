import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { World } from '../src/sim/world.js';
import { ORIGINS, origin } from '../src/sim/origins.js';
import SFX from '../assets/sfx/manifest.js';

test('a captain chooses where they hail from; it is kept and sent back, and nothing else changes', () => {
  const w = new World({ npcs: { trader: 0, navy: 0, raider: 0 } }), p = w.join({});
  assert.equal(w.me(p).origin, null);
  const before = p.profile.faction;
  w.command(p.id, { c: 'origin', origin: 'spanish' });
  assert.equal(p.profile.origin, 'spanish');
  assert.equal(w.me(p).origin, 'spanish');
  assert.equal(p.profile.faction, before);                 // an origin is not a side
  assert.equal(w.me(p).voice, 'm');
  w.command(p.id, { c: 'origin', origin: 'french', voice: 'f' });
  assert.deepEqual([p.profile.origin, w.me(p).voice], ['french', 'f']);
  w.command(p.id, { c: 'origin', origin: 'french', voice: 'x' });
  assert.equal(p.profile.voice, 'm');
  w.command(p.id, { c: 'origin', origin: 'spanish' });
  for (const bad of ['klingon', '__proto__', 'constructor', 42, null]) w.command(p.id, { c: 'origin', origin: bad });
  assert.equal(p.profile.origin, 'spanish');
  assert.equal(origin('toString'), null);
});

test('every origin has the full set of captain lines on disk', () => {
  const captain = Object.keys(SFX).filter((n) => /^vo_/.test(n) && !SFX[n].origin && SFX[`${n}.navy`]);
  assert.ok(captain.length >= 10);
  for (const o of Object.keys(ORIGINS)) for (const n of captain) {
    const set = SFX[`${n}.${o}`];
    assert.ok(set && set.origin === o, `${n}.${o}`);
    for (const f of set.files) assert.ok(fs.existsSync(new URL(`../assets/sfx/${f}`, import.meta.url)), f);
    // a woman captain, where there is one, has every line too
    if (SFX[`vo_setsail.${o}-f`]) assert.ok(SFX[`${n}.${o}-f`]?.origin === `${o}-f`, `${n}.${o}-f`);
  }
});

test('every captain has the lines of both sides, loaded with their set', () => {
  const keys = [...new Set(Object.values(SFX).map((s) => s.origin).filter(Boolean))];
  assert.equal(keys.length, 12);                          // six origins, a man and a woman each
  for (const k of keys) {
    for (const n of ['vo_setsail', 'vo_fire', 'vo_board', 'vo_join']) for (const side of ['crown', 'pirate']) assert.equal(SFX[`${n}.${k}.${side}`]?.origin, k, `${n}.${k}.${side}`);
    assert.equal(SFX[`vo_outlaw.${k}.crown`]?.origin, k);  // only the Crown names a captain outlaw
  }
});
