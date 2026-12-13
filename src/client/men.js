/**
 * The people in a fight, as little voxel figures: the landing party ashore
 * and the villagers or the garrison against them (raid.js), and the boarders
 * and the other ship's hands in a boarding (main.js). Each is a sprite stack
 * like the men at the oars of the landing boats (rowboat.js), cut to the same
 * size, so a man who jumps out of a boat is the man who rowed it: about a
 * pixel and a half across the shoulders and six high, with a head, a hat, a
 * shirt, arms and legs of his own, and what he carries in his hands.
 *
 * A figure is carved for a look (who he is and what he wears), a pose and a
 * frame of it: carve(look, pose, frame) gives the voxels, and a Crowd keeps
 * the stack textures made from them. A figure faces +y, as a stack's heading
 * has it, and stands on z = 0.
 *
 * No DOM in carve() or makeLook(), so they can be tested in Node.
 */
import { packStack } from './voxstack.js';

export const RES = 2;                       // voxels to an art px, as the ships and the boats
export const W = 17, L = 21, H = 17;        // the block a figure is carved in: across, along (front at +y), up
const CX = 8, CY = 8;

/** The poses, and how many frames each has. */
export const POSES = { stand: 1, talk: 2, walk: 4, run: 4, flee: 4, carry: 4, fight: 4, aim: 1, load: 1, fall: 2, dead: 1, paddle: 8 };

const SKIN = ['#d9a070', '#c98d5a', '#a8693e', '#7a4a2a', '#e6b88e'];
const HAIR = ['#2a1e18', '#4a3020', '#1e1a1c', '#7a5230', '#8a8a86'];
const STEEL = [0xd6, 0xdc, 0xe4], IRON = [0x4e, 0x52, 0x5c], GUNWOOD = [0x6e, 0x46, 0x28], POLE = [0x9a, 0x74, 0x48];
const GOLD = [0xd8, 0xb0, 0x48], CHEST = [0x7a, 0x4a, 0x22], BOOT = [0x2a, 0x22, 0x20], WHITE = [0xee, 0xe8, 0xda];
const STRAW = [0xd8, 0xc2, 0x7a], BLACK = [0x24, 0x22, 0x2a];

const hex = (s) => [parseInt(s.slice(1, 3), 16), parseInt(s.slice(3, 5), 16), parseInt(s.slice(5, 7), 16)];
const shade = (c, k) => [Math.min(255, Math.round(c[0] * k)), Math.min(255, Math.round(c[1] * k)), Math.min(255, Math.round(c[2] * k))];
const pick = (a, rnd) => a[Math.floor(rnd() * a.length)];

/**
 * Someone to draw. kind: pirate, soldier, villager, woman, child or sailor
 * (a merchantman's hand). arm: what he fights with (cutlass, musket, fork or
 * none). The colors are CSS hex strings. key names the look, for a Crowd.
 */
export function makeLook(kind, arm = 'none', rnd = Math.random) {
  const o = { kind, arm, skin: pick(SKIN, rnd), hair: pick(HAIR, rnd), beard: false, sash: null, stripes: false, hat: 'none', hatCol: '#24222a' };
  if (kind === 'soldier') {
    Object.assign(o, { shirt: '#b3322a', sleeve: '#b3322a', legs: '#e9e2cf', hat: 'tricorne', sash: '#e9e2cf' });
  } else if (kind === 'sailor') {
    const top = pick(['#e9e2cf', '#3d5a8a', '#e9e2cf', '#9aa6b4'], rnd);
    Object.assign(o, { shirt: top, sleeve: top, stripes: rnd() < 0.5, legs: pick(['#e0d8c4', '#cfc6ae', '#3a4258'], rnd),
      hat: pick(['cap', 'cap', 'none', 'straw'], rnd), hatCol: pick(['#b23a2e', '#3d5a8a', '#2e3440'], rnd), beard: rnd() < 0.3 });
  } else if (kind === 'woman') {
    const dress = pick(['#8a3e34', '#4e6282', '#6a7446', '#b08a3e', '#7a5a78'], rnd);
    Object.assign(o, { shirt: dress, sleeve: pick(['#e9e2cf', dress], rnd), legs: shade(hex(dress), 0.86).reduce((s, v) => s + v.toString(16).padStart(2, '0'), '#'),
      hat: pick(['bonnet', 'bonnet', 'none'], rnd), hatCol: '#eee8da' });
  } else if (kind === 'villager' || kind === 'child') {
    const top = pick(['#d9c9a0', '#8a6a48', '#6a7b3c', '#5c7088', '#c9b48a', '#a8553e'], rnd);
    Object.assign(o, { shirt: top, sleeve: top, legs: pick(['#5a4432', '#3a2c22', '#6e6046'], rnd),
      hat: kind === 'child' ? 'none' : pick(['straw', 'straw', 'none', 'cap'], rnd), hatCol: pick(['#6a5a48', '#4a4038'], rnd), beard: kind !== 'child' && rnd() < 0.3 });
  } else {
    // a pirate: a shirt, often a waistcoat over it, a scarf or an old hat, a sash for his pistols
    const shirt = pick(['#e9e2cf', '#e9e2cf', '#b23a2e', '#3d5a8a', '#d9c9a0', '#6a7b3c'], rnd);
    const vest = rnd() < 0.4 ? pick(['#3a2c22', '#2e3440', '#5a2a26', '#4a4432'], rnd) : shirt;
    Object.assign(o, { shirt: vest, sleeve: shirt, stripes: vest === shirt && rnd() < 0.25, legs: pick(['#3a2c22', '#2e3048', '#6e6046', '#4a2e2a'], rnd),
      hat: pick(['scarf', 'scarf', 'scarf', 'tricorne', 'none', 'none'], rnd), hatCol: pick(['#b23a2e', '#1e1e24', '#c9a23a', '#3d5a8a', '#e9e2cf'], rnd),
      sash: rnd() < 0.6 ? pick(['#b23a2e', '#c9a23a', '#7a2a5a'], rnd) : null, beard: rnd() < 0.4 });
    if (o.hat === 'tricorne') o.hatCol = '#24222a';
  }
  o.key = keyOf(o);
  return o;
}
const keyOf = (o) => [o.kind, o.arm, o.skin, o.hair, o.shirt, o.sleeve, o.legs, o.hat, o.hatCol, o.sash, +o.beard, +o.stripes, +!!o.small].join();

/** The same person dressed otherwise: any of a look's fields changed (small: cut a size smaller, for a ship's deck). */
export function dressed(look, changes) {
  const o = { ...look, ...changes };
  o.key = keyOf(o);
  return o;
}

/**
 * How a pose stands, at one frame: the legs' swing and the arms' (pitch: 0
 * hanging, a quarter turn straight ahead, a half turn overhead; out: away
 * from the body), how far the body leans ahead, how high it is off the ground.
 */
function stance(pose, frame, arm) {
  const s = { legL: 0, legR: 0, armL: [0.1, 0.1], armR: [0.1, 0.1], lean: 0, bob: 0, kneel: false, sit: false, hold: 'low' };
  const stride = (k, bob) => {
    const a = [1, 0.25, -1, -0.25][frame % 4] * k;
    s.legL = a; s.legR = -a;
    s.armL = [-a * 0.9, 0.15]; s.armR = [a * 0.9, 0.15];
    if (bob && frame % 2) s.bob = 1;
  };
  if (pose === 'walk') stride(0.5, false);
  else if (pose === 'run') { stride(0.95, true); s.lean = 1; s.hold = 'trail'; }
  else if (pose === 'flee') {
    stride(0.95, true); s.lean = 1;
    s.armL = [2.6 + (frame % 2) * 0.3, 0.5]; s.armR = [2.9 - (frame % 2) * 0.3, 0.5]; s.hold = 'drop';
  } else if (pose === 'carry') { stride(0.5, false); s.armL = [2.8, 0.1]; s.armR = [2.8, 0.1]; s.hold = 'chest'; }
  else if (pose === 'talk') { if (frame % 2) s.armR = [1.3, 0.5]; }
  else if (pose === 'aim') { s.armL = [1.57, -0.5]; s.armR = [1.57, 0]; s.legL = 0.35; s.legR = -0.35; s.hold = 'aim'; }
  else if (pose === 'load') { s.armR = [1.1, -0.3]; s.armL = [1.5, -0.6]; s.hold = 'upright'; }
  else if (pose === 'fight') {
    const f = frame % 4;
    s.legR = f >= 2 ? 0.8 : 0.5; s.legL = f >= 2 ? -0.7 : -0.45;
    s.lean = f === 1 ? -1 : f >= 2 ? 1 : 0;
    s.armL = [-0.7, 0.6];
    if (arm === 'cutlass' || arm === 'none') { s.armR = [[1.9, 2.75, 1.5, 0.85][f], 0.15]; s.hold = ['guard', 'raised', 'slash', 'follow'][f]; }
    else { s.armR = [1.3, 0]; s.armL = [1.5, -0.5]; s.hold = ['ready', 'back', 'thrust', 'ready'][f]; if (f === 2) s.lean = 1; }
  } else if (pose === 'paddle') {
    // sitting in a canoe facing her bow, paddling: frames 0 to 3 on his right, 4 to 7 on his left, through the stroke:
    // reaching forward for the catch, the pull, the finish by his hip, and the recovery with the blade out of the water
    const f = frame % 4, right = frame < 4, reach = [1.35, 0.95, 0.35, 1.05][f];
    s.sit = true; s.hold = 'drop'; s.lean = [1, 0, -1, 0][f];
    const low = [reach, 0.55], high = [reach + 0.45, -0.55];         // the lower hand down by the water, the upper across his body
    s.armR = right ? low : high; s.armL = right ? high : low;
  } else if (pose === 'fall') {
    if (frame % 2 === 0) { s.lean = -2; s.armL = [1.3, 1.2]; s.armR = [1.3, 1.2]; s.legL = 0.3; s.legR = -0.2; s.hold = 'drop'; }
    else { s.kneel = true; s.lean = 2; s.armL = [0.3, 0.4]; s.armR = [0.3, 0.4]; s.hold = 'drop'; }
  }
  return s;
}

/**
 * The voxels of a figure: RGBA bytes, W by L by H (x fastest, then y, then z),
 * for packStack. look: from makeLook; pose: a name in POSES; frame: which of its frames.
 */
export function carve(look, pose = 'stand', frame = 0) {
  const a = new Uint8ClampedArray(W * L * H * 4);
  const small = !!look.small;                                       // a size smaller: a body two voxels across, and shorter
  const set = (x, y, z, c) => {
    x = Math.round(x); y = Math.round(y) + CY; z = Math.round(z);
    if (small && x < 0) x += 1;                                     // his left side drawn in by a voxel
    x += CX;
    if (x < 0 || y < 0 || z < 0 || x >= W || y >= L || z >= H) return;
    const i = ((z * L + y) * W + x) * 4;
    a[i] = c[0]; a[i + 1] = c[1]; a[i + 2] = c[2]; a[i + 3] = 255;
  };
  const line = (p0, p1, col) => {
    const n = Math.ceil(Math.max(Math.abs(p1[0] - p0[0]), Math.abs(p1[1] - p0[1]), Math.abs(p1[2] - p0[2])) * 1.5) + 1;
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      set(p0[0] + (p1[0] - p0[0]) * t, p0[1] + (p1[1] - p0[1]) * t, p0[2] + (p1[2] - p0[2]) * t, typeof col === 'function' ? col(t) : col);
    }
  };
  const skin = hex(look.skin), hair = hex(look.hair), shirt = hex(look.shirt), sleeve = hex(look.sleeve), legs = hex(look.legs);
  const hatCol = hex(look.hatCol), sash = look.sash && hex(look.sash);
  const child = look.kind === 'child', woman = look.kind === 'woman', soldier = look.kind === 'soldier';
  const LEG = child ? 2 : small ? 3 : 4, TORSO = child || small ? 3 : 4, ARM = child ? 2.2 : small ? 2.4 : 3.2;

  if (pose === 'dead') { lying(set, line, look, { skin, hair, shirt, sleeve, legs, hatCol, sash }, LEG, TORSO); return a; }

  const st = stance(pose, frame, look.arm);
  const z0 = st.kneel || st.sit ? 1 : LEG + st.bob;                // the foot of his body
  const lean = (z) => Math.round(st.lean * (z - z0) / (TORSO + 1));   // how far ahead of his hips he is, that high up

  // ---- legs (or a skirt)
  if (woman) {
    const sway = pose === 'stand' || pose === 'talk' ? 0 : [1, 0, -1, 0][frame % 4];
    for (let z = 0; z < z0; z++) {
      const wide = z < 2 ? 2 : 1, dy = z < 2 ? sway : 0;
      for (let x = -wide; x <= wide; x++) {
        for (let y = -wide + 1; y <= wide; y++) {
          if (wide === 2 && Math.abs(x) === 2 && (y === -1 || y === 2)) continue;
          set(x, y + dy, z, shade(legs, z === 0 ? 0.82 : (x + z) % 2 ? 1 : 0.93));
        }
      }
    }
    for (let z = 1; z < z0; z++) set(0, (z < 2 ? 2 + sway : 1), z, WHITE);                          // her apron
  } else if (st.kneel) {
    for (const hx of [-1, 1]) { set(hx, 0, 0, legs); set(hx, 1, 0, legs); set(hx, -1, 0, legs); set(hx, -2, 0, BOOT); set(hx, 1, 1, legs); }
  } else if (st.sit) {
    // sitting on the bottom boards: his legs out ahead of him, bare feet
    for (const hx of [-1, 1]) { for (let y = 0; y < LEG; y++) set(hx, y, 0, legs); set(hx, LEG, 0, skin); }
  } else {
    for (const [hx, sw] of [[-1, st.legL], [1, st.legR]]) {
      const top = z0 - 1, len = LEG - 0.4;
      const fy = Math.sin(sw) * len, fz = Math.max(st.bob ? 0.6 : 0, top - Math.cos(sw) * len);
      const lower = soldier ? BLACK : legs;
      line([hx, 0.5, top], [hx, 0.5 + fy, fz], (t) => (t > 0.55 ? lower : legs));
      if (Math.abs(sw) < 0.3) for (let z = Math.ceil(fz); z <= top; z++) set(hx, 0, z, z < 2 && soldier ? BLACK : legs);   // standing: a leg two deep
      set(hx, 0.5 + fy, fz, BOOT); set(hx, 1.5 + fy, fz, BOOT);                                     // his shoe, toe ahead
    }
  }

  // ---- body
  const zTop = z0 + TORSO;                                           // where his head begins
  for (let z = z0; z < zTop; z++) {
    const k = (z - z0) / (TORSO - 1);
    for (let x = -1; x <= 1; x++) {
      for (let y = 0; y <= 1; y++) {
        let c = shade(shirt, 0.9 + 0.16 * k);
        if (look.stripes && (z - z0) % 2 === 1) c = shade(shirt, 0.62);
        if (z === z0 && sash) c = sash;
        if (soldier && x === 0 && z > z0) c = WHITE;                                                 // his cross-belts
        if (woman && z === z0 && y === 1 && x === 0) c = WHITE;
        set(x, y + lean(z), z, c);
      }
    }
  }
  if (sash && !soldier) set(-2, lean(z0), z0 - 1, shade(sash, 0.85));                                // its end, hanging at his hip

  // ---- head and hat
  const hy = lean(zTop + 1);
  for (let z = zTop; z <= zTop + 1; z++) {
    for (let x = -1; x <= 1; x++) {
      set(x, hy, z, hair);
      set(x, hy + 1, z, z === zTop && look.beard ? shade(hair, 1.1) : shade(skin, z === zTop ? 0.94 : 1.04));
    }
  }
  if (woman) for (let z = zTop - 1; z <= zTop + 1; z++) for (let x = -1; x <= 1; x++) set(x, hy - 1, z, look.hat === 'bonnet' && z > zTop - 1 ? hatCol : hair);
  hat(set, look.hat, hatCol, hair, hy, zTop + 2, soldier);

  // ---- arms, and what is in his hands
  const hands = [];
  for (const [side, [pitch, out]] of [[-1, st.armL], [1, st.armR]]) {
    const sh = [side * 2, 0.5 + lean(zTop - 1), zTop - 1];
    const d = [side * Math.sin(out), Math.sin(pitch) * Math.cos(out), -Math.cos(pitch) * Math.cos(out)];
    const hand = [sh[0] + d[0] * ARM, sh[1] + d[1] * ARM, sh[2] + d[2] * ARM];
    line(sh, hand, (t) => (t > 0.8 ? skin : soldier && t > 0.55 ? WHITE : shade(sleeve, 0.94)));
    hands.push({ hand, d });
  }
  held(set, line, look, st.hold, hands[1], hands[0], zTop);
  return a;
}

function hat(set, kind, col, hair, hy, z, soldier) {
  const crown = (c, zz) => { for (let x = -1; x <= 1; x++) for (let y = 0; y <= 1; y++) set(x, hy + y, zz, c); };
  if (kind === 'scarf') {
    crown(col, z);
    set(1, hy - 1, z - 1, shade(col, 0.85)); set(1, hy - 1, z - 2, shade(col, 0.8));                 // its knot and tail behind
  } else if (kind === 'cap') {
    crown(col, z); set(0, hy, z + 1, shade(col, 1.1)); set(0, hy + 1, z + 1, shade(col, 1.1));
  } else if (kind === 'bonnet') {
    crown(col, z);
  } else if (kind === 'tricorne' || kind === 'straw') {
    const c = kind === 'straw' ? STRAW : col;
    for (let x = -2; x <= 2; x++) {
      for (let y = -1; y <= 2; y++) {
        if (Math.abs(x) === 2 && (y === -1 || y === 2)) continue;                                    // its corners cut
        set(x, hy + y, z, shade(c, (x + y) % 2 ? 1 : 0.9));
      }
    }
    if (kind === 'tricorne') { set(0, hy + 3, z, c); if (soldier) set(1, hy + 2, z + 1, WHITE); }   // its point ahead, and a cockade
    crown(shade(c, 1.15), z + 1);
  } else crown(hair, z);
}

/** What he holds. R: his right hand ({ hand, d: the way that arm points }); Lh: his left. */
function held(set, line, look, hold, R, Lh, zTop) {
  const h = R.hand, soldier = look.kind === 'soldier';
  if (hold === 'chest') {
    // a chest on his shoulders, a hand each side of it
    for (let x = -1; x <= 1; x++) for (let y = -1; y <= 2; y++) for (let z = zTop + 3; z <= zTop + 5; z++) {
      set(x, y, z, y === 0 || y === 1 ? (z === zTop + 5 || x !== 0 ? shade(CHEST, z === zTop + 5 ? 1.15 : 1) : GOLD) : shade(CHEST, 0.9));
    }
    return;
  }
  if (hold === 'drop' || look.arm === 'none') return;
  if (look.arm === 'cutlass') {
    // the blade, from his fist the way the stroke has it
    const dir = { guard: [0, 0.45, 0.9], raised: [0, -0.45, 0.9], slash: [0, 1, 0.12], follow: [0, 0.8, -0.6], trail: [0, 0.75, 0.66], low: [0, 0.6, -0.8], aim: [0, 1, 0], upright: [0, 0, 1] }[hold] || [0, 0.6, -0.8];
    const tip = [h[0] + dir[0] * 4.4, h[1] + dir[1] * 4.4, h[2] + dir[2] * 4.4];
    line(h, tip, (t) => (t < 0.2 ? GOLD : t > 0.9 ? shade(STEEL, 1.1) : STEEL));
    return;
  }
  // a long arm: a musket (with a bayonet, for a soldier) or a pitchfork
  const gun = look.arm === 'musket';
  const paint = (t) => (gun ? (t < 0.5 ? GUNWOOD : t > 0.86 && soldier ? STEEL : IRON) : t > 0.86 ? IRON : POLE);
  const len = gun ? (soldier ? 9 : 8) : 9;
  let butt, tip;
  if (hold === 'aim') { butt = [1, h[1] - 3.2, h[2]]; tip = [1, butt[1] + len, h[2]]; }
  else if (hold === 'upright') { butt = [2, h[1], 1]; tip = [2, h[1], 1 + len]; }
  else if (hold === 'ready' || hold === 'back' || hold === 'thrust') {
    const push = hold === 'thrust' ? 2.5 : hold === 'back' ? -1.5 : 0;
    butt = [2, -3 + push, zTop - 2]; tip = [2, -3 + push + len, zTop - 1.4];
  } else { butt = [3, -2, zTop - 3]; tip = [3, -2 + len * 0.82, zTop - 3 + len * 0.5]; }                   // at the trail, or at his side
  line(butt, tip, paint);
  if (!gun) { const t = tip; set(t[0] - 1, t[1], t[2], IRON); set(t[0] + 1, t[1], t[2], IRON); set(t[0] - 1, t[1] + 1, t[2], IRON); set(t[0] + 1, t[1] + 1, t[2], IRON); }
}

/** Down: on his back, his head away from the way he faced, his hat and what he held beside him. */
function lying(set, line, look, c, LEG, TORSO) {
  const woman = look.kind === 'woman';
  for (let i = 0; i < LEG; i++) {
    const y = 2 + TORSO - 2 + i;
    for (const x of woman ? [-1, 0, 1] : [-1, 1]) set(x, y, 0, i === LEG - 1 && !woman ? BOOT : c.legs);
    if (woman) for (const x of [-1, 0, 1]) set(x, y, 1, shade(c.legs, 1.05));
  }
  for (let i = 0; i < TORSO; i++) {
    const y = 1 - i + (TORSO - 2);
    for (let x = -1; x <= 1; x++) { set(x, y, 0, shade(c.shirt, 0.85)); set(x, y, 1, look.kind === 'soldier' && x === 0 ? WHITE : i === 0 && c.sash ? c.sash : c.shirt); }
  }
  const sy = 1 - (TORSO - 1) + (TORSO - 2);                          // his shoulders
  line([-2, sy, 0], [-4, sy - 1, 0], (t) => (t > 0.7 ? c.skin : c.sleeve));
  line([2, sy, 0], [4, sy + 1, 0], (t) => (t > 0.7 ? c.skin : c.sleeve));
  for (let i = 1; i <= 2; i++) for (let x = -1; x <= 1; x++) { set(x, sy - i, 0, c.hair); set(x, sy - i, 1, i === 1 && look.beard ? c.hair : c.skin); }
  if (look.hat !== 'none') { const hc = look.hat === 'straw' ? STRAW : c.hatCol; for (let x = 2; x <= 4; x++) for (let y = sy - 4; y <= sy - 3; y++) set(x, y, 0, hc); set(3, sy - 3, 1, shade(hc, 1.12)); }
  if (look.arm === 'cutlass') line([4, sy + 2, 0], [5, sy + 6, 0], (t) => (t < 0.25 ? GOLD : STEEL));
  else if (look.arm !== 'none') line([-4, sy, 0], [-5, sy + 8, 0], (t) => (look.arm === 'musket' ? (t < 0.5 ? GUNWOOD : IRON) : POLE));
}

/** The same person with something else in his hands. */
export function armed(look, arm) {
  if (look.arm === arm) return look;
  return dressed(look, { arm });
}

/**
 * The figures' stack textures, made as they are first wanted and kept; the
 * longest unused go when there are too many.
 * texture(image, meta, normals) and drop(tex): the renderer's.
 */
export class Crowd {
  constructor(texture, drop, max = 900) {
    this.texture = texture; this.drop = drop; this.max = max;
    this.kept = new Map();
  }

  tex(look, pose, frame = 0) {
    const f = frame % POSES[pose], key = `${look.key}|${pose}|${f}`;
    let t = this.kept.get(key);
    if (t) { this.kept.delete(key); this.kept.set(key, t); return t; }
    const { image, normals, meta } = packStack(carve(look, pose, f), W, L, H, { file: 'man', res: RES });
    t = this.texture(image, meta, normals);
    this.kept.set(key, t);
    if (this.kept.size > this.max) {
      const [old, gone] = this.kept.entries().next().value;
      this.kept.delete(old);
      this.drop(gone);
    }
    return t;
  }

  /** A figure as a stack for the renderer: standing on (x, y) at height z (art px), facing `heading`. */
  stack(look, pose, frame, x, y, z, heading) {
    return { tex: this.tex(look, pose, frame), x, y, heading, lift: z, sunk: 0, ground: z, foot: 0, ao: -1, shallows: false, foamRing: 0 };
  }
}
