/**
 * How her fittings show on her, at sea and in the inventory's portrait. Two ways:
 * - what the stack shaders change on the voxels her art tags (LOOK_GLSL in src/shaders.js; the tags are made by
 *   tools/build_assets.py): the metal of her guns and how far they stand out of their ports, her sails' cloth, what
 *   covers her bottom, and her side's planking;
 *   (and marks on two: a gunlock's brass at each gun's breech, and a red band across sails that set quickly);
 * - the fittings drawn as stacks of their own with her hull (<art>_fit_<fitting> in assets/manifest.js): swivel guns
 *   on her rails, chase guns at her bow and stern, spare spars lashed on deck, and the rest (SHOWN); and those drawn
 *   with one of her rigs, turning with its yards (<rig>_fit_<fitting>): studding sails, chain slings.
 * Every fitting shows on her one way or another, each its own way (tests/fitlook.test.js): what is below decks by
 * what it shows above (ribs as wales and riders, bracing as a hogging truss, bulkheads as tarpaulined hatches, a
 * lined magazine as fire buckets), her specialists by what they keep on deck, her hold's fittings by what they add.
 */
import { CLASSES, baseOf } from '../ships.js';
import manifest from '../../assets/manifest.js';

const BRONZE = [0.66, 0.47, 0.22];
const BLACK = [0.13, 0.13, 0.15];
/** Each battery: the barrels' metal (null: the iron they are drawn in) and how many of a barrel's 11 voxels show, from
 * the breech: her art has medium guns, run out a little way; a short gun stands no further out than her side. */
const STEEL = [0.56, 0.6, 0.67];
const GUNS = {
  light: [null, 9], falconet: [BRONZE, 8], medium: [null, 11], heavy: [BLACK, 11],
  long: [STEEL, 11], carronade: [BLACK, 8], culverin: [BRONZE, 11],
};
/** Fittings that recolor her: a multiplier for her sails' cloth, a cover for her bottom, her side. */
const CLOTH = { racing: [1.14, 1.14, 1.12], canvas: [0.8, 0.72, 0.6] };
const COPPER = [0.72, 0.4, 0.2];
const BANDS = 14;                    // voxels between iron bands along her side
const OAK = 0.62;                    // doubled oak planking darkens her side
/** Fittings drawn as stacks of their own with her (and with her rigs). */
export const SHOWN = ['swivels', 'chasers', 'spars', 'ribs', 'stern', 'bulkheads', 'pumps', 'magazine', 'maneuvering',
  'studding', 'slings', 'tight', 'quarters', 'gunners', 'carpenter', 'sailmaker', 'surgeon', 'marines', 'bosun', 'hold', 'strongbox',
  'furnace', 'mortar', 'hoist', 'grapnels', 'ram'];
/** Fittings that change how her own voxels are drawn instead (see fitLook's look). */
export const SHADED = ['copper', 'ironbands', 'oak', 'racing', 'canvas', 'sprinter', 'locks'];
/** Each class's rigs, by its art: what a fitting that goes with a rig may be drawn with. */
const RIGS = {};
for (const [name, m] of Object.entries(manifest)) if (m.parent) (RIGS[m.parent] ||= []).push(name);

/** As she is drawn, whatever is fitted: other ships, whose fittings are not known here. */
export const PLAIN = Object.freeze({ gun: [0, 0, 0, 11], cloth: [1, 1, 1], bottom: [0, 0, 0, 0], side: [0, 1, 2], mark: [0, 0, 0, 0], fits: [] });

/** What a loadout ({ cls, battery, upgrades }) shows on her. */
export function fitLook(loadout) {
  if (!loadout || typeof loadout !== 'object') return PLAIN;
  const up = new Set((loadout.upgrades || []).map(baseOf));      // a modified fitting looks as the plain one does
  const [metal, reach] = GUNS[baseOf(loadout.battery)] || GUNS.medium;
  const cloth = [1, 1, 1];
  for (const id of Object.keys(CLOTH)) if (up.has(id)) CLOTH[id].forEach((k, i) => { cloth[i] *= k; });
  const art = CLASSES[loadout.cls]?.art;
  return {
    gun: [...(metal || [0, 0, 0]), reach],
    cloth,
    bottom: up.has('copper') ? [...COPPER, 1] : [0, 0, 0, 0],
    side: [up.has('ironbands') ? BANDS : 0, up.has('oak') ? OAK : 1, 2],
    mark: [up.has('locks') ? 1 : 0, up.has('sprinter') ? 1 : 0, 0, 0],
    // the stacks of what shows on her that her art has, on her hull and with each of her rigs
    fits: SHOWN.filter((id) => up.has(id)).flatMap((id) => [art, ...(RIGS[art] || [])].map((at) => `${at}_fit_${id}`)).filter((n) => manifest[n]),
  };
}

/** Set a stack program's look uniforms (uLookGun, uLookCloth, uLookBottom, uLookSide, uLookMark) from a look. */
export function lookUniforms(gl, u, look = PLAIN) {
  gl.uniform4f(u.uLookGun, ...look.gun);
  gl.uniform3f(u.uLookCloth, ...look.cloth);
  gl.uniform4f(u.uLookBottom, ...look.bottom);
  gl.uniform3f(u.uLookSide, ...look.side);
  gl.uniform4f(u.uLookMark, ...(look.mark || PLAIN.mark));
}
