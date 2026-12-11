// What a ship's fittings change on how she is drawn (src/client/fitlook.js), and that the art has what it needs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import manifest from '../assets/manifest.js';
import { fitLook, PLAIN, SHOWN } from '../src/client/fitlook.js';
import { CLASSES } from '../src/ships.js';

test('a plain ship, or one whose loadout is not known, is drawn as her art is', () => {
  assert.equal(fitLook('frigate'), PLAIN);
  assert.deepEqual(fitLook({ cls: 'frigate', battery: 'medium', upgrades: [] }), { ...PLAIN });
});

test('the battery, the hull and the rig change her look, and the fittings that show are stacks of her own', () => {
  const look = fitLook({ cls: 'frigate', battery: 'culverin', upgrades: ['copper', 'ironbands', 'racing', 'swivels', 'chasers', 'pumps'] });
  assert.notDeepEqual(look.gun.slice(0, 3), [0, 0, 0], 'culverins are bronze');
  assert.equal(look.bottom[3], 1, 'copper covers her bottom');
  assert.ok(look.side[0] > 0, 'iron bands down her side');
  assert.ok(look.cloth[0] > 1, 'racing canvas is whiter');
  assert.deepEqual(look.fits, ['frigate_fit_swivels', 'frigate_fit_chasers']);
  assert.ok(fitLook({ cls: 'sloop', battery: 'falconet', upgrades: [] }).gun[3] < 11, 'short guns stand less far out');
});

test('every class but the trader has a stack for each fitting that shows, and her art is tagged', () => {
  for (const [cls, c] of Object.entries(CLASSES)) {
    if (cls === 'trader') continue;
    assert.ok(manifest[c.art].tags, `${cls} has tags`);
    for (const id of SHOWN) {
      const m = manifest[`${c.art}_fit_${id}`];
      if (!m) continue;                    // a hull with nowhere to put one goes without
      assert.equal(m.fitOf, c.art);
      assert.ok(existsSync(m.file) && existsSync(m.normals), `${m.file} is there`);
      assert.equal(m.w, manifest[c.art].w, 'drawn in her own frame');
    }
    assert.ok(manifest[`${c.art}_fit_swivels`], `${cls} can show swivels`);
  }
});
