// The little people of a raid ashore and a boarding: voxel figures, carved for a look, a pose and a frame.
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeLook, armed, carve, POSES, W, L, H } from '../src/client/men.js';

const seeded = (seed) => () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
/** Where a figure's voxels are: how many, and the box they fill (x across, y ahead, z up, from its middle). */
function box(a) {
  const b = { n: 0, x0: 99, x1: -99, y0: 99, y1: -99, z0: 99, z1: -99 };
  for (let z = 0; z < H; z++) for (let y = 0; y < L; y++) for (let x = 0; x < W; x++) {
    if (!a[((z * L + y) * W + x) * 4 + 3]) continue;
    b.n++;
    b.x0 = Math.min(b.x0, x - 8); b.x1 = Math.max(b.x1, x - 8); b.y0 = Math.min(b.y0, y - 8); b.y1 = Math.max(b.y1, y - 8);
    b.z0 = Math.min(b.z0, z); b.z1 = Math.max(b.z1, z);
  }
  return b;
}
const KINDS = [['pirate', 'cutlass'], ['pirate', 'musket'], ['soldier', 'musket'], ['villager', 'fork'], ['villager', 'musket'], ['villager', 'none'],
  ['woman', 'none'], ['child', 'none'], ['sailor', 'cutlass'], ['sailor', 'fork']];

test('men: every kind of person carves in every pose, inside the block', () => {
  const rnd = seeded(11);
  for (const [kind, arm] of KINDS) {
    const look = makeLook(kind, arm, rnd);
    for (const [pose, frames] of Object.entries(POSES)) {
      for (let f = 0; f < frames; f++) {
        const a = carve(look, pose, f);
        assert.equal(a.length, W * L * H * 4);
        const b = box(a);
        assert.ok(b.n > 20, `${kind} ${pose} ${f}: ${b.n} voxels`);
        // nothing runs into the side of the block (where it would be cut off): a voxel to spare all round
        assert.ok(b.x0 > -8 && b.x1 < W - 9 && b.y0 > -8 && b.y1 < L - 9 && b.z1 < H - 1, `${kind}/${arm} ${pose} ${f} fits: ${JSON.stringify(b)}`);
        assert.ok(b.z0 <= 1, `${kind} ${pose} ${f} stands on the ground`);
      }
    }
  }
});

test('men: a figure is the size of the boats\' crews, a child smaller, a fallen man flat', () => {
  const rnd = seeded(3);
  const man = box(carve(makeLook('villager', 'none', rnd), 'stand', 0));
  assert.equal(man.z0, 0);
  assert.ok(man.z1 >= 9 && man.z1 <= 12, `about six art px tall: ${man.z1 + 1} voxels`);
  assert.ok(man.x1 - man.x0 <= 5, 'and under three across');
  const child = box(carve(makeLook('child', 'none', rnd), 'stand', 0));
  assert.ok(child.z1 < man.z1 - 1, 'a child is shorter');
  const down = box(carve(makeLook('pirate', 'cutlass', rnd), 'dead', 0));
  assert.ok(down.z1 <= 1, 'a fallen man lies on the ground');
  assert.ok(down.y1 - down.y0 >= 9, 'at his length');
});

test('men: what he holds shows, and the frames of a pose differ', () => {
  const rnd = seeded(5);
  const bare = makeLook('soldier', 'none', rnd), gun = armed(bare, 'musket');
  assert.notEqual(bare.key, gun.key, 'a look with a musket is another look');
  assert.equal(armed(gun, 'musket'), gun);
  assert.equal(armed(gun, 'none').key, bare.key);
  // a leveled musket reaches well out ahead of him; shouldered, it stands above his hat
  assert.ok(box(carve(gun, 'aim', 0)).y1 >= box(carve(bare, 'aim', 0)).y1 + 3);
  assert.ok(box(carve(gun, 'load', 0)).z1 >= box(carve(bare, 'load', 0)).z1);
  const same = (a, b) => a.every((v, i) => v === b[i]);
  const pirate = makeLook('pirate', 'cutlass', rnd);
  for (const pose of ['walk', 'run', 'flee', 'carry', 'fight']) {
    for (let f = 1; f < POSES[pose]; f++) assert.ok(!same(carve(pirate, pose, f), carve(pirate, pose, f - 1)), `${pose} ${f} moves`);
  }
  // the stroke: the blade is up at frame 1 and out ahead at frame 2
  assert.ok(box(carve(pirate, 'fight', 1)).z1 > box(carve(pirate, 'fight', 2)).z1);
  assert.ok(box(carve(pirate, 'fight', 2)).y1 > box(carve(pirate, 'fight', 1)).y1);
  // a chest on his shoulders stands above his head
  assert.ok(box(carve(pirate, 'carry', 0)).z1 > box(carve(pirate, 'walk', 0)).z1);
});

test('men: looks come from the dice given, and say who is who', () => {
  assert.deepEqual(makeLook('pirate', 'cutlass', seeded(9)), makeLook('pirate', 'cutlass', seeded(9)));
  const keys = new Set();
  const rnd = seeded(1);
  for (let i = 0; i < 40; i++) keys.add(makeLook('pirate', 'cutlass', rnd).key);
  assert.ok(keys.size >= 15, `${keys.size} different pirates in 40`);
  const s = makeLook('soldier', 'musket', rnd);
  assert.equal(s.shirt, '#b3322a', 'a soldier wears the red coat');
  assert.equal(s.hat, 'tricorne');
  for (const kind of ['pirate', 'soldier', 'villager', 'woman', 'child', 'sailor']) {
    const o = makeLook(kind, 'none', rnd);
    for (const c of [o.skin, o.hair, o.shirt, o.sleeve, o.legs, o.hatCol]) assert.match(c, /^#[0-9a-f]{6}$/, `${kind}: ${c}`);
  }
});
