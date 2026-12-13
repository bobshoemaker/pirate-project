// The shadows painted into the cove (inShadow in src/client/haven.js): cast by what stands between a spot and the sun.
import test from 'node:test';
import assert from 'node:assert/strict';
import { inShadow, HAVEN_SUN, SHADE } from '../src/client/haven.js';

// flat ground at z 0 with a post 20 high standing at (50, 50)
const post = (x, y, z) => (z <= 0 ? 1 : x === 50 && y === 50 && z <= 20 ? 1 : 0);
const lit = (solid, x, y, z = 0) => !inShadow(solid, x, y, z, 40);

test('the sun stands in the west as it does at sea, and a thing\'s shadow is 0.62 of its height long', () => {
  assert.ok(HAVEN_SUN[0] < 0 && HAVEN_SUN[1] < 0, 'toward the sun: west and a little north');
  assert.ok(Math.abs(Math.hypot(...HAVEN_SUN) - 0.62) < 1e-9);
  const along = (d) => [Math.round(50 - HAVEN_SUN[0] / 0.62 * d), Math.round(50 - HAVEN_SUN[1] / 0.62 * d)];   // d px down-sun of the post
  assert.equal(lit(post, ...along(6)), false, 'in its shadow');
  assert.equal(lit(post, ...along(11)), false);
  assert.equal(lit(post, ...along(16)), true, 'past the end of it: 20 high casts about 12');
  assert.equal(lit(post, 40, 48), true, 'the ground on its sunward side');
  assert.equal(lit(post, 50, 60), true, 'and off to the side');
  assert.equal(lit(post, 50, 50, 21), true, 'its own top is in the sun');
});

test('rolling ground and the face of a wall do not shade themselves', () => {
  const slope = (x, y, z) => (z <= Math.floor((60 - x) / 3) ? 1 : 0);   // rising gently toward the sun
  for (let x = 20; x < 60; x += 3) assert.equal(lit(slope, x, 30, Math.floor((60 - x) / 3)), true, `at ${x}`);
  const wall = (x, y, z) => (z <= 0 || (x >= 30 && x <= 34 && z <= 30) ? 1 : 0);
  assert.equal(lit(wall, 30, 30, 15), true, 'the sunward face of a wall');
  assert.equal(lit(wall, 38, 30, 0), false, 'the ground behind it');
});

test('shade is a little cool: it keeps more of its blue than its red', () => {
  assert.ok(SHADE[0] < SHADE[1] && SHADE[1] < SHADE[2] && SHADE[2] < 1 && SHADE[0] > 0.5);
});
