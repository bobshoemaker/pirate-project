// What a ship's fittings change on how she is drawn (src/client/fitlook.js), and that the art has what it needs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import manifest from '../assets/manifest.js';
import { fitLook, PLAIN, SHOWN, SHADED } from '../src/client/fitlook.js';
import { CLASSES, UPGRADES, BATTERY, PLAYABLE, WORK, baseOf } from '../src/ships.js';

test('a plain ship, or one whose loadout is not known, is drawn as her art is', () => {
  assert.equal(fitLook('frigate'), PLAIN);
  assert.deepEqual(fitLook({ cls: 'frigate', battery: 'medium', upgrades: [] }), { ...PLAIN });
});

test('the battery, the hull and the rig change her look, and the fittings that show are stacks of her own', () => {
  const look = fitLook({ cls: 'frigate', battery: 'culverin', upgrades: ['copper', 'ironbands', 'racing', 'swivels', 'chasers'] });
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

// What each fitting looks like on her, taken one at a time, as fitLook gives it: so two can be told apart.
const lookOf = (cls, battery, upgrades) => {
  const l = fitLook({ cls, battery, upgrades });
  return JSON.stringify({ ...l, fits: l.fits.map((f) => f.replace(`${CLASSES[cls].art}_`, '')) });
};

test('every fitting shows on her, on every class that can take it, each its own way', () => {
  const fittings = Object.keys(UPGRADES).filter((id) => id === baseOf(id));
  for (const id of fittings) assert.ok(SHOWN.includes(id) || SHADED.includes(id), `${id} shows`);
  for (const cls of PLAYABLE) {
    const plain = lookOf(cls, 'medium', []), seen = new Map();
    for (const id of fittings) {
      if (!CLASSES[cls].slots[UPGRADES[id].slot]) continue;          // a class with no socket for it never has it
      const look = lookOf(cls, 'medium', [id]);
      assert.notEqual(look, plain, `${id} shows on a ${cls}`);
      assert.ok(!seen.has(look), `${id} looks like ${seen.get(look)} on a ${cls}`);
      seen.set(look, id);
      if (SHOWN.includes(id)) for (const f of fitLook({ cls, battery: 'medium', upgrades: [id] }).fits) assert.ok(existsSync(manifest[f].file), `${f} is there`);
    }
  }
});

test('every battery looks its own: its metal and how far its guns run out', () => {
  const batteries = Object.keys(BATTERY).filter((id) => id === baseOf(id));
  const seen = new Map();
  for (const id of batteries) {
    const look = lookOf('brig', id, []);
    assert.ok(!seen.has(look), `${id} looks like ${seen.get(look)}`);
    seen.set(look, id);
  }
});

test('a fitting that goes with a rig is cut out about the same mast, and is not a rig of her own', () => {
  const look = fitLook({ cls: 'brig', battery: 'medium', upgrades: ['studding', 'slings'] });
  const onRigs = look.fits.filter((f) => manifest[f].rigOf);
  assert.ok(onRigs.length >= 3, 'studding sails on each square rig, slings on every yard');
  for (const f of onRigs) {
    const rig = manifest[manifest[f].rigOf];
    assert.equal(rig.parent, 'brig');
    assert.equal(manifest[f].parent, undefined);
    assert.equal(manifest[f].along, rig.along, 'about the same mast');
    assert.equal(manifest[f].kind, rig.kind);
  }
  // a ship with no square yards shows studding sails as a spritsail under her bow
  assert.deepEqual(fitLook({ cls: 'xebec', battery: 'medium', upgrades: ['studding'] }).fits, ['xebec_fit_studding']);
});

test('the parts in her battery and her fittings show on her, and a fitting stack is shaded by its own parts', async () => {
  const { fitPartsOf } = await import('../src/client/fitlook.js');
  const look = fitLook({ cls: 'brig', battery: 'long#3+carriages+sights', upgrades: ['stern#3+knees+treenails', 'ironbands+backing', 'spars'] });
  assert.deepEqual(look.parts, [1, 0, 0, 1], 'sights (brass) and light carriages (pale), by uLookParts\' order');
  assert.deepEqual(look.fitParts.stern, [1, 1, 0], 'iron knees (brass) and treenails (flecks)');
  assert.equal(look.mark[2], 1, 'iron bands with a brass-marked part are brass');
  assert.deepEqual(fitPartsOf(look, 'stern'), [1, 1, 0]);
  // every part shows somehow: a mark its kind has
  for (const [w, W] of Object.entries(WORK)) assert.ok((W.stats ? ['brass', 'band', 'rope', 'pale'] : ['brass', 'fleck', 'pale']).includes(W.mark), w);
  assert.deepEqual(fitPartsOf(look, 'spars'), [0, 0, 0], 'a plain fitting');
  assert.deepEqual(fitPartsOf(look, undefined), [0, 0, 0], 'her hull and rigs');
  // a modified piece still looks as the plain one does otherwise
  assert.deepEqual(look.fits, fitLook({ cls: 'brig', battery: 'long', upgrades: ['stern', 'ironbands', 'spars'] }).fits);
});

test('her guns\' carriages are tagged, for the parts that change them', async () => {
  const { readFileSync } = await import('node:fs');
  assert.match(readFileSync(new URL('../src/shaders.js', import.meta.url), 'utf8'), /kind == 12/);
  for (const c of Object.values(CLASSES)) assert.ok(manifest[c.art].tags, `${c.art} has tags`);
});

test('the ledger has a picture for each part each modeled gun and fitting takes', async () => {
  const VIEWS = (await import('../assets/inventory/views.js')).default;
  const { partsFor } = await import('../src/sim/parts.js');
  for (const id of [...Object.keys(BATTERY).map((b) => 'battery_' + b), ...Object.keys(UPGRADES).map((u) => 'upgrade_' + u)]) {
    const v = VIEWS[id];
    if (!v) continue;                                    // drawn flat: its parts are pinned in its corner instead
    const takes = partsFor(id);
    assert.deepEqual([...(v.parts || [])].sort(), [...takes].sort(), `${id} shows every part it takes`);
    for (const p of v.parts || []) for (const end of ['', '-turned']) assert.ok(existsSync(new URL(`../assets/inventory/${id}+${p}${end}.png`, import.meta.url)), `${id}+${p}${end}`);
  }
});
