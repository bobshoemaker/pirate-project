/**
 * How her fittings show on her, at sea and in the inventory's portrait. Two ways:
 * - what the stack shaders change on the voxels her art tags (LOOK_GLSL in src/shaders.js; the tags are made by
 *   tools/build_assets.py): the metal of her guns and how far they stand out of their ports, her sails' cloth, what
 *   covers her bottom, and her side's planking;
 * - the fittings drawn as stacks of their own with her hull (<art>_fit_<fitting> in assets/manifest.js): swivel guns
 *   on her rails, chase guns at her bow and stern, spare spars lashed on deck.
 * What is below decks (her ribs, bracing, bulkheads, magazine), her specialists and her hold do not show.
 */
import { CLASSES, baseOf } from '../ships.js';
import manifest from '../../assets/manifest.js';

const BRONZE = [0.66, 0.47, 0.22];
const BLACK = [0.13, 0.13, 0.15];
/** Each battery: the barrels' metal (null: the iron they are drawn in) and how many of a barrel's 11 voxels show, from
 * the breech: her art has medium guns, run out a little way; a short gun stands no further out than her side. */
const GUNS = {
  light: [null, 9], falconet: [BRONZE, 8], medium: [null, 11], heavy: [BLACK, 11],
  long: [null, 11], carronade: [BLACK, 8], culverin: [BRONZE, 11],
};
/** Fittings that recolor her: a multiplier for her sails' cloth, a cover for her bottom, her side. */
const CLOTH = { racing: [1.14, 1.14, 1.12], canvas: [0.8, 0.72, 0.6] };
const COPPER = [0.72, 0.4, 0.2];
const BANDS = 14;                    // voxels between iron bands along her side
const OAK = 0.8;                     // doubled oak planking darkens her side
/** Fittings drawn as stacks of their own with her. */
export const SHOWN = ['swivels', 'chasers', 'spars'];

/** As she is drawn, whatever is fitted: other ships, whose fittings are not known here. */
export const PLAIN = Object.freeze({ gun: [0, 0, 0, 11], cloth: [1, 1, 1], bottom: [0, 0, 0, 0], side: [0, 1, 2], fits: [] });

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
    // the stacks of what shows on her that her art has (a class whose art has none shows none)
    fits: SHOWN.filter((id) => up.has(id) && manifest[`${art}_fit_${id}`]).map((id) => `${art}_fit_${id}`),
  };
}

/** Set a stack program's look uniforms (uLookGun, uLookCloth, uLookBottom, uLookSide) from a look. */
export function lookUniforms(gl, u, look = PLAIN) {
  gl.uniform4f(u.uLookGun, ...look.gun);
  gl.uniform3f(u.uLookCloth, ...look.cloth);
  gl.uniform4f(u.uLookBottom, ...look.bottom);
  gl.uniform3f(u.uLookSide, ...look.side);
}
