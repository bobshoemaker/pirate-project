/**
 * Home: the captain's cove, a small hand-made harbor to walk about in between voyages.
 *
 * The same place for every captain, laid out by hand below (MAP and PLACES): a beach and a jetty on a sheltered bay,
 * a packed-earth square with a well, and round it the five traders, each at their own place: Elias Rook's office,
 * Nessa Bell's tavern, Inez Salcedo's provisions, Mara Vane's shipwright's shed and Old Tom's shack. The storehouse
 * (the stash) stands by the jetty, and the voyage board at its head. The captain's ship lies at anchor in the bay.
 *
 * It is drawn at a person's scale: an art pixel is about 6 cm, a person some 28 art px tall (src/client/figure.js,
 * four voxels to the art px), the ground, buildings and props one voxel to the art px. The scene is sculpted as voxels
 * the first time the captain comes home and cut into tiles of sprite stacks, as the islands are.
 *
 * WASD or the arrow keys walk (relative to the camera, Shift to stroll), Q / E or a drag swing the camera round, the
 * wheel zooms, a click on the ground walks there. F (or a click on them) talks to the trader nearest, or uses the
 * storehouse or the voyage board. Nothing here is sent to the server: where the captain walks is her own business.
 */
import { vnoise } from '../sim/hideout.js';
import { TRADERS } from '../sim/traders.js';
import { SQUASH, SPACING } from '../renderer.js';
import { Q, carveFrame, OUTFITS, palette, strips, walkSpeed, IDLE_FPS, WALK_T, WALK_N } from './figure.js';

const CELL = 16;                                   // art px to a character of MAP
const TILE = 32;                                   // art px a terrain tile covers
const ZMAX = 120;
const FIG_RES = 4;                                 // a person's voxels to the art px
const SHIP_SIZE = 1.6;                             // her ship at anchor, drawn larger than at sea, to stand among people
const REACH = 34;                                  // art px: how near the captain must be to talk to someone
const STEP_UNIT = Q / FIG_RES;                   // art px to a unit of the figure (Q voxels)

/**
 * The cove, a character to every 16 art px: ^ rock, T woods, , grass, : packed earth, . sand, ~ water. North is up;
 * the bay opens to the south.
 */
const MAP = [
  '^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^',
  '^^^^^TTTTTTTTTTTTTTTTTTTTTTT^^^^',
  '^^^TTTTTTTTTTTTTTTTTTTTTTTTTTT^^',
  '^^TTTTTTT,,,,,,,,,,,,,,TTTTTTT^^',
  '^^TTT,,,,,,,,,,,,,,,,,,,,,,TTT^^',
  '^TTT,,,,,,,,,,,,,,,,,,,,,,,,,TT^',
  '^TT,,,,,,,,,,,,,,,,,,,,,,,,,,TT^',
  '^TT,,,,,,,,,,,,,::,,,,,,,,,,,TT^',
  '^TT,,,,,,,,,,,,::::,,,,,,,,,,TT^',
  '^TT,,,,,,,,::::::::::,,,,,,,,TT^',
  '^TT,,,,,,,::::::::::::::,,,,,TT^',
  '^T,,,,,,,::::::::::::::::,,,,,T^',
  '^T,,,,,,,,:::::::::::::::,,,,,T^',
  '^T,,,,,,,,,:::::::::::::,,,,,,T^',
  '^T,,,,,,,,,,,,:::::::,,,,,,,,,T^',
  '^T,,,,,,,,,,,,,,:::,,,,,,,,,,,T^',
  '^T..,,,,,,,,,,,,,::,,,,,,,,,,.T^',
  '^^....,,,,,,,,,,,::,,,,,,,,....^',
  '^^.......,,,,,,,,::,,,,,,......^',
  '^^.............................^',
  '^^^...........................^^',
  '^^^~~.......................~~^^',
  '^^~~~~~~~.................~~~~^^',
  '^^~~~~~~~~~~~~~~~~~~~~~~~~~~~~^^',
  '^~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~^',
  '^~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~',
  '~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~',
  '~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~',
  '~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~',
  '~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~',
];
export const HW = MAP[0].length * CELL, HH = MAP.length * CELL;

/** Where the jetty runs out into the bay: its middle, its landward and seaward ends, and its deck's height. */
const JETTY = { x: 264, y0: 292, y1: 452, w: 26, deck: 7 };

/**
 * The places at the cove. kind: trader (id one of TRADERS), store, voyage or ship. x, y: where the captain stands to
 * use it; a trader stands at (tx, ty) facing `face` (radians, 0 east, PI/2 south).
 */
export const PLACES = [
  { kind: 'trader', id: 'elias', x: 264, y: 162, tx: 264, ty: 140, face: Math.PI / 2, what: 'Fleet broker’s office' },
  { kind: 'trader', id: 'nessa', x: 132, y: 168, tx: 132, ty: 152, face: Math.PI / 2, what: 'The Drowned Rat tavern' },
  { kind: 'trader', id: 'inez', x: 404, y: 172, tx: 404, ty: 156, face: Math.PI / 2, what: 'Provisions' },
  { kind: 'trader', id: 'mara', x: 172, y: 254, tx: 152, ty: 254, face: 0, what: 'Shipwright’s shed' },
  { kind: 'trader', id: 'tom', x: 362, y: 258, tx: 382, ty: 258, face: Math.PI, what: 'Chandlery' },
  { kind: 'store', x: 330, y: 318, name: 'The storehouse', verb: 'Open', what: 'Your stash' },
  { kind: 'voyage', x: 236, y: 296, name: 'The voyage board', verb: 'Read', what: 'Choose a voyage' },
  { kind: 'voyage', x: JETTY.x, y: JETTY.y1 - 14, name: 'The boat to your ship', verb: 'Row out', what: 'Choose a voyage' },
];
const START = { x: 264, y: 280, face: -Math.PI / 2 };

// ---------------------------------------------------------------------------
// The palette (the islands' own colors, and what the cove is built of): index 0 is empty
// ---------------------------------------------------------------------------
const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const PAL = [[0, 0, 0]];
const C = {};
function color(name, list) { C[name] = list.map((h) => { PAL.push(hex(h)); return PAL.length - 1; }); }
color('sand', ['#d9c182', '#ecd99f', '#f3e4b4', '#c8ae70']);
color('grass', ['#3c7040', '#4c8446', '#5f974d', '#76a858', '#8fb868']);     // the land shader's greens (TGRASS, TLEAF in src/shaders.js)
color('rock', ['#5d626c', '#747a85', '#8d939d', '#a7adb6']);
color('leaf', ['#285e3a', '#357642', '#4b8d4a', '#6ba558']);
color('jungle', ['#18402e', '#235638', '#307041', '#47874a']);                // the darker trees of the deep woods (TJUNG)
color('trunk', ['#6b4a2e', '#7d5836']);
color('earth', ['#9a7a52', '#a8875c', '#8a6c48', '#b49468']);
color('plank', ['#a37848', '#8f6a42', '#7d5836', '#6b4a2e', '#b88a56']);
color('beam', ['#5a3e26', '#4a3220']);
color('shingle', ['#6a4a3a', '#5a3c30', '#7a5644']);
color('thatch', ['#c9a85e', '#b8954e', '#d8bb72']);
color('stone', ['#8a8478', '#9c968a', '#787266', '#aea89a']);
color('plaster', ['#e8dcc0', '#d8cbae']);
color('cloth', ['#b3322a', '#8e2620', '#ece2c8', '#3d6a8a', '#2f5470']);
color('iron', ['#3a3c44', '#55585f']);
color('glow', ['#ffd98a', '#f3b04a']);
color('rope', ['#c9b07a']);
color('dark', ['#2a1e16', '#1c1410']);
color('paper', ['#efe6cc', '#d9cca8']);
color('flag', ['#1c1a1e', '#e8e0d0']);

function hash(x, y, z) {
  let h = (x * 73856093) ^ (y * 19349663) ^ (z * 83492791);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }

class Vox {
  constructor() { this.v = new Uint8Array(HW * HH * ZMAX); }
  set(x, y, z, c) {
    x = Math.round(x); y = Math.round(y); z = Math.round(z);
    if (x >= 0 && y >= 0 && z >= 0 && x < HW && y < HH && z < ZMAX) this.v[(z * HH + y) * HW + x] = c;
  }
  get(x, y, z) { return x >= 0 && y >= 0 && z >= 0 && x < HW && y < HH && z < ZMAX ? this.v[(z * HH + y) * HW + x] : 0; }
  /** A box, inclusive; col(x, y, z) gives the color, or 0 for none. */
  box(x0, y0, z0, x1, y1, z1, col) {
    for (let z = z0; z <= z1; z++) for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const c = typeof col === 'function' ? col(x, y, z) : col;
      if (c) this.set(x, y, z, c);
    }
  }
  ball(cx, cy, cz, r, col) {
    const R = Math.ceil(r);
    for (let dz = -R; dz <= R; dz++) for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) {
      if (dx * dx + dy * dy + dz * dz <= r * r + 0.3) this.set(cx + dx, cy + dy, cz + dz, col(dx, dy, dz));
    }
  }
  clear(x0, y0, z0, x1, y1, z1) { this.box(x0, y0, z0, x1, y1, z1, () => 0); for (let z = z0; z <= z1; z++) for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (x >= 0 && y >= 0 && z >= 0 && x < HW && y < HH && z < ZMAX) this.v[(z * HH + y) * HW + x] = 0; }
}

// ---------------------------------------------------------------------------
// The ground
// ---------------------------------------------------------------------------
const kindAt = (cx, cy) => (cy < 0 || cy >= MAP.length || cx < 0 || cx >= MAP[0].length ? '^' : MAP[cy][cx]);
/** What the ground is at an art px, its edges roughened so the map's squares don't show. */
function groundAt(x, y) {
  const wx = x + (vnoise(x * 0.07, y * 0.07, 41) - 0.5) * 18 + (vnoise(x * 0.3, y * 0.3, 42) - 0.5) * 4;
  const wy = y + (vnoise(x * 0.07, y * 0.07, 43) - 0.5) * 18 + (vnoise(x * 0.3, y * 0.3, 44) - 0.5) * 4;
  return kindAt(Math.floor(wx / CELL), Math.floor(wy / CELL));
}
const BASE = { '^': 8, T: 7, ',': 6, ':': 6, '.': 3, '~': -1 };

/** The ground's top voxel at each art px (-1 for water), and what it is. */
function lay() {
  const top = new Int16Array(HW * HH), kind = new Uint8Array(HW * HH);
  // the heights blurred over a few cells, so the ground rolls gently down to the beach
  const soft = new Float32Array(HW * HH);
  for (let y = 0; y < HH; y++) for (let x = 0; x < HW; x++) {
    const k = groundAt(x, y);
    kind[y * HW + x] = k.charCodeAt(0);
    soft[y * HW + x] = k === '~' ? -2 : k === '^' ? 7 : BASE[k];
  }
  const tmp = new Float32Array(HW * HH), R = 10;
  for (let pass = 0; pass < 2; pass++) {
    for (let y = 0; y < HH; y++) { let s = 0; for (let x = -R; x <= R; x++) s += soft[y * HW + Math.max(0, Math.min(HW - 1, x))]; for (let x = 0; x < HW; x++) { tmp[y * HW + x] = s / (2 * R + 1); s += soft[y * HW + Math.min(HW - 1, x + R + 1)] - soft[y * HW + Math.max(0, x - R)]; } }
    for (let x = 0; x < HW; x++) { let s = 0; for (let y = -R; y <= R; y++) s += tmp[Math.max(0, Math.min(HH - 1, y)) * HW + x]; for (let y = 0; y < HH; y++) { soft[y * HW + x] = s / (2 * R + 1); s += tmp[Math.min(HH - 1, y + R + 1) * HW + x] - tmp[Math.max(0, y - R) * HW + x]; } }
  }
  for (let y = 0; y < HH; y++) for (let x = 0; x < HW; x++) {
    const i = y * HW + x, k = String.fromCharCode(kind[i]);
    if (k === '~') { top[i] = -1; continue; }
    let h = Math.max(1, Math.round(soft[i]));
    if (k === '^') h = Math.max(h, Math.round(22 + vnoise(x * 0.045, y * 0.045, 61) * 34 + (vnoise(x * 0.2, y * 0.2, 62) - 0.5) * 6));
    top[i] = h;
  }
  return { top, kind };
}

/** A palm: a leaning trunk and drooping fronds, a person's size. */
function palm(V, x, y, z0, h, lean, r) {
  const a = r() * Math.PI * 2, lx = Math.cos(a) * lean, ly = Math.sin(a) * lean;
  for (let i = 0; i < h; i++) {
    const t = i / Math.max(1, h - 1), px = x + lx * t * t, py = y + ly * t * t, c = C.trunk[(i >> 1) % 2];
    V.box(Math.round(px) - 1, Math.round(py) - 1, z0 + i, Math.round(px) + 1, Math.round(py) + 1, z0 + i, c);
  }
  const tx = x + lx, ty = y + ly, tz = z0 + h;
  for (let k = 0; k < 8; k++) {
    const b = k / 8 * Math.PI * 2 + r() * 0.4;
    for (let d = 0; d < 20; d++) {
      const droop = Math.round((d / 19) ** 2 * 10), col = C.leaf[d > 14 ? 1 : d > 6 ? 2 : 3];
      const px = tx + Math.cos(b) * d, py = ty + Math.sin(b) * d, wid = d < 3 || d > 16 ? 1 : 2;
      for (let s = -wid; s <= wid; s++) V.set(px - Math.sin(b) * s, py + Math.cos(b) * s, tz - droop, col);
    }
  }
  V.ball(tx, ty, tz, 3, (dx, dy, dz) => (dz < 0 ? C.trunk[1] : C.leaf[1]));
}

/** A round leafy tree: a trunk under a ball of leaves, lit from above. */
function tree(V, x, y, z0, rad, r) {
  const trunk = 10 + Math.floor(r() * 8);
  V.box(x - 2, y - 2, z0, x + 2, y + 2, z0 + trunk, (px, py) => C.trunk[(px + py) & 1]);
  // no two alike: most are the dark trees of the woods around the cove, some the lighter green, and the leaves sit in clumps
  const kind = hash(x, y, 71), leaves = kind < 0.6 ? C.jungle : C.leaf, cap = kind > 0.85 ? 0.8 : 0.88;
  V.ball(x, y, z0 + trunk + rad * 0.7, rad, (dx, dy, dz) => {
    const k = (dz + rad) / (2 * rad);
    let i = k < 0.32 ? 0 : k < 0.6 ? 1 : k < cap ? 2 : 3;
    const clump = hash((x + dx + 400) >> 2, (y + dy + 400 + ((dz + 64) >> 2) * 3) >> 2, 72);
    if (clump < 0.28 && i > 0) i--;
    else if (clump > 0.9 && i < 3) i++;
    return leaves[i];
  });
}

// ---------------------------------------------------------------------------
// What is built: walls of planks or stone, roofs of shingle or thatch, doors, windows, awnings, and the things about
// ---------------------------------------------------------------------------
/**
 * A house on a footprint (x0..x1, y0..y1) standing on the ground at z0: walls `wh` high, a gabled roof with its ridge
 * running east and west, `over` px of eaves. o: { wall: 'plank' | 'stone' | 'plaster', roof: 'shingle' | 'thatch',
 * door: [x, side] (side: 's' or 'n'), windows: [[x, side]], lit }.
 */
function house(V, x0, y0, x1, y1, z0, wh, o) {
  const wall = (x, y, z) => {
    const corner = (x === x0 || x === x1) && (y === y0 || y === y1);
    if (o.wall === 'stone') {
      const row = Math.floor((z - z0) / 5), off = row % 2 ? 4 : 0, joint = (z - z0) % 5 === 4 || ((x + y + off) % 9 === 0);
      return joint ? C.stone[2] : C.stone[hash(Math.floor((x + y + off) / 9), row, 1) < 0.5 ? 0 : hash(Math.floor((x + y + off) / 9), row, 2) < 0.5 ? 1 : 3];
    }
    if (corner) return C.beam[0];
    if (o.wall === 'plaster') return z - z0 < 4 ? C.stone[2] : (z - z0) % 18 === 0 ? C.beam[0] : C.plaster[hash(x, y, z) < 0.1 ? 1 : 0];
    const row = Math.floor((z - z0) / 3);
    return (z - z0) % 3 === 2 ? C.plank[3] : C.plank[hash(Math.floor((x + y) / 23), row, 3) < 0.5 ? 1 : (row % 3 ? 0 : 2)];
  };
  // the walls, two voxels thick, filled within so the roof sits on something
  V.box(x0, y0, z0, x1, y1, z0 + wh, (x, y, z) => (x <= x0 + 1 || x >= x1 - 1 || y <= y0 + 1 || y >= y1 - 1 ? wall(x, y, z) : C.dark[1]));
  // door and windows: openings with their frames
  const face = (side) => (side === 's' ? y1 : y0);
  if (o.door) {
    const [dx, side] = o.door, y = face(side);
    V.box(dx - 8, y - 1, z0, dx + 8, y + 1, z0 + 30, (x, yy, z) => (x === dx - 8 || x === dx + 8 || z === z0 + 30 ? C.beam[1] : yy === y + (side === 's' ? 1 : -1) ? 0 : x === dx ? C.plank[3] : C.plank[(x + z) % 7 === 0 ? 3 : 2]));
    V.box(dx - 7, y + (side === 's' ? 1 : -1), z0 + 1, dx + 7, y + (side === 's' ? 1 : -1), z0 + 29, () => 0);
    V.set(dx + 5, y + (side === 's' ? 1 : -1), z0 + 15, C.iron[1]);
  }
  for (const [wx, side] of o.windows || []) {
    const y = face(side);
    V.box(wx - 6, y - 1, z0 + 14, wx + 6, y + 1, z0 + 26, (x, yy, z) => (x === wx - 6 || x === wx + 6 || z === z0 + 14 || z === z0 + 26 ? C.beam[1] : x === wx || z === z0 + 20 ? C.beam[1] : o.lit ? C.glow[(x + z) % 3 ? 0 : 1] : C.dark[0]));
    // shutters thrown open either side
    for (const sx of [wx - 9, wx + 9]) V.box(sx - 2, y + (side === 's' ? 1 : -1), z0 + 14, sx + 2, y + (side === 's' ? 1 : -1), z0 + 26, (x, yy, z) => (z % 3 === 0 ? C.cloth[4] : C.cloth[3]));
  }
  // the roof: rising from the eaves to a ridge along the middle, with its gable ends filled in
  const cy = (y0 + y1) / 2, half = (y1 - y0) / 2 + (o.over || 4), pitch = o.pitch || 0.8, top = z0 + wh + 1;
  for (let y = Math.floor(cy - half); y <= Math.ceil(cy + half); y++) {
    const rise = Math.round((half - Math.abs(y - cy)) * pitch);
    for (let x = x0 - (o.over || 4); x <= x1 + (o.over || 4); x++) {
      for (let t = 0; t < 2; t++) {
        const z = top + rise - t;
        let c;
        if (o.roof === 'thatch') c = C.thatch[hash(x, y, 7) < 0.3 ? 1 : (Math.abs(y - cy) % 6 < 1 ? 1 : hash(x, y, 8) < 0.15 ? 2 : 0)];
        else c = Math.round(Math.abs(y - cy)) % 4 === 0 ? C.shingle[1] : C.shingle[hash(Math.floor(x / 5), Math.round(y / 4), 9) < 0.3 ? 2 : 0];
        if (Math.abs(y - cy) < 1.5) c = o.roof === 'thatch' ? C.thatch[1] : C.beam[1];
        V.set(x, y, z, c);
      }
      // the gable ends
      if ((x === x0 || x === x1) && y >= y0 && y <= y1) for (let z = z0 + wh; z < top + rise - 1; z++) V.set(x, y, z, o.wall === 'stone' ? wall(x, y, z) : C.plank[(z % 3 === 2) ? 3 : 1]);
    }
  }
  return top + Math.round(half * pitch);
}

function barrel(V, x, y, z0, h = 13, r = 4.5) {
  for (let z = 0; z < h; z++) {
    const rr = r + Math.sin(z / (h - 1) * Math.PI) * 0.9;
    for (let dy = -6; dy <= 6; dy++) for (let dx = -6; dx <= 6; dx++) {
      const d = Math.hypot(dx, dy);
      if (d > rr) continue;
      const hoop = z === 1 || z === h - 2 || z === Math.floor(h / 2);
      V.set(x + dx, y + dy, z0 + z, z === h - 1 ? C.plank[d > rr - 1.2 ? 3 : 1] : hoop ? C.iron[0] : C.plank[(Math.round(Math.atan2(dy, dx) * 4) & 1) ? 1 : 2]);
    }
  }
}
function crate(V, x, y, z0, s = 10, h = s) {
  V.box(x - s / 2, y - s / 2, z0, x + s / 2 - 1, y + s / 2 - 1, z0 + h - 1, (px, py, z) => {
    const edgeX = px === Math.round(x - s / 2) || px === Math.round(x + s / 2 - 1), edgeY = py === Math.round(y - s / 2) || py === Math.round(y + s / 2 - 1);
    const edgeZ = z === z0 || z === z0 + h - 1;
    return (edgeX && edgeY) || (edgeX && edgeZ) || (edgeY && edgeZ) ? C.plank[3] : C.plank[(px + py + z) % 4 === 0 ? 1 : 4];
  });
}
function post(V, x, y, z0, h, c = C.beam[0]) { V.box(x - 1, y - 1, z0, x + 1, y + 1, z0 + h, c); }
function lantern(V, x, y, z0) {
  post(V, x, y, z0, 34);
  V.box(x - 1, y, z0 + 34, x + 5, y, z0 + 35, C.beam[1]);
  V.box(x + 3, y - 2, z0 + 27, x + 7, y + 2, z0 + 32, (px, py, z) => (z === z0 + 32 || z === z0 + 27 ? C.iron[0] : C.glow[(px + z) & 1]));
}
function table(V, x, y, z0) {
  V.box(x - 9, y - 6, z0 + 12, x + 9, y + 6, z0 + 13, C.plank[0]);
  for (const [dx, dy] of [[-7, -4], [7, -4], [-7, 4], [7, 4]]) post(V, x + dx, y + dy, z0, 11, C.plank[2]);
  for (const s of [-1, 1]) {
    V.box(x - 9, y + s * 11 - 2, z0 + 7, x + 9, y + s * 11 + 2, z0 + 8, C.plank[1]);
    for (const dx of [-7, 7]) V.box(x + dx, y + s * 11, z0, x + dx, y + s * 11, z0 + 6, C.plank[3]);
  }
  V.box(x + 2, y - 2, z0 + 14, x + 4, y, z0 + 18, C.iron[1]);      // a tankard
}
function flagpole(V, x, y, z0) {
  V.box(x - 1, y - 1, z0, x, y, z0 + 78, C.beam[0]);
  V.box(x + 1, y, z0 + 56, x + 26, y, z0 + 76, (px, py, z) => {
    const u = px - x - 1, v = z - z0 - 56;
    if (Math.abs(u - 12) < 4 && Math.abs(v - 12) < 4 && (u + v) % 2 === 0) return C.flag[1];    // a skull of sorts
    return C.flag[0];
  });
}
function awning(V, x0, x1, y, z, depth, cols) {
  for (let d = 0; d <= depth; d++) for (let x = x0; x <= x1; x++) V.set(x, y + d, z - Math.round(d * 0.5), cols[Math.floor((x - x0) / 6) % 2]);
  for (const px of [x0, x1]) post(V, px, y + depth, z - Math.round(depth * 0.5) - 26, 26);
}
function sign(V, x, y, z, w, c, side = 1) {
  // a painted board hanging from a bracket off the wall
  V.box(x, y, z, x, y + side * 12, z, C.iron[0]);
  V.box(x - w / 2, y + side * 6, z - 12, x + w / 2, y + side * 6, z - 2, (px, py, pz) => (px === x - w / 2 || px === x + w / 2 || pz === z - 12 || pz === z - 2 ? C.beam[1] : c));
}

/** The shipwright's shed: an open roof on posts over a hull in frame on the stocks. */
function shed(V, x0, y0, x1, y1, z0) {
  for (const x of [x0, (x0 + x1) >> 1, x1]) for (const y of [y0, y1]) post(V, x, y, z0, 40);
  // a back wall of planks to the west
  V.box(x0, y0, z0, x0 + 1, y1, z0 + 38, (x, y, z) => C.plank[z % 3 === 2 ? 3 : 1]);
  house(V, x0, y0, x1, y1, z0 + 40, 0, { wall: 'plank', roof: 'shingle', over: 6, pitch: 0.55 });
  V.clear(x0 + 2, y0 + 2, z0 + 40, x1 - 2, y1 - 2, z0 + 40);
  // the hull in frame: a keel on blocks and her ribs standing up from it
  const ky = (y0 + y1) >> 1, kx0 = x0 + 12, kx1 = x1 - 14;
  for (let x = kx0; x <= kx1; x += 14) V.box(x - 2, ky - 4, z0, x + 2, ky + 4, z0 + 5, C.beam[1]);
  V.box(kx0 - 4, ky - 1, z0 + 6, kx1 + 6, ky + 1, z0 + 8, C.beam[0]);
  for (let x = kx0; x <= kx1; x += 6) {
    const f = (x - kx0) / (kx1 - kx0), r = 15 * Math.sin(Math.PI * (0.15 + 0.8 * f)) + 2;
    for (let a = -1; a <= 1.001; a += 0.04) {
      const yy = ky + Math.sin(a * Math.PI / 2) * r, zz = z0 + 8 + (1 - Math.cos(a * Math.PI / 2)) * r * 1.2;
      V.set(x, yy, zz, C.plank[4]); V.set(x + 1, yy, zz, C.plank[1]);
    }
  }
  // a few strakes of planking already on her lower ribs
  for (let x = kx0; x <= kx1; x++) {
    const f = (x - kx0) / (kx1 - kx0), r = 15 * Math.sin(Math.PI * (0.15 + 0.8 * f)) + 2;
    for (const a of [-0.32, -0.22, 0.22, 0.32]) V.set(x, ky + Math.sin(a * Math.PI / 2) * r * 1.02, z0 + 8 + (1 - Math.cos(a * Math.PI / 2)) * r * 1.2, C.plank[0]);
  }
}

/** The jetty: a deck of planks on piles, running out from the beach into the bay, a boat at its end. */
function jetty(V, top) {
  const { x, y0, y1, w, deck } = JETTY, x0 = x - (w >> 1), x1 = x + (w >> 1);
  for (let y = y0; y <= y1; y++) {
    for (let px = x0; px <= x1; px++) {
      const g = top[y * HW + px];
      if (g >= deck) continue;
      const seam = y % 6 === 5, edge = px <= x0 + 1 || px >= x1 - 1;
      V.set(px, y, deck, edge ? C.plank[3] : seam ? C.plank[3] : C.plank[hash(Math.floor(y / 6), px >> 3, 11) < 0.5 ? 0 : 4]);
    }
  }
  for (let y = y0 + 20; y <= y1; y += 24) for (const px of [x0 + 1, x1 - 1]) {
    for (let z = 0; z < deck + 6; z++) V.box(px - 1, y - 1, z, px + 1, y + 1, z, z > deck ? C.beam[0] : C.beam[1]);
  }
  // a rowboat at the end, tied off
  const bx = x1 + 14, by = y1 - 22;
  for (let dy = -18; dy <= 18; dy++) {
    const r = 7 * Math.sqrt(Math.max(0, 1 - (dy / 18) ** 2)) + (dy > 0 ? 0 : 1);
    for (let dx = -Math.ceil(r); dx <= Math.ceil(r); dx++) {
      const d = Math.abs(dx) / Math.max(1, r);
      if (d > 1) continue;
      const z = 1 + Math.round(d * d * 3);
      V.set(bx + dx, by + dy, z, d > 0.8 ? C.plank[3] : C.plank[1]);
      if (d > 0.8) V.set(bx + dx, by + dy, z + 1, C.plank[2]);
    }
  }
  for (const dy of [-6, 6]) V.box(bx - 6, by + dy, 2, bx + 6, by + dy + 1, 2, C.plank[0]);
  for (let k = 0; k < 14; k++) V.set(bx - 6 - k * 0.5, by - 10 + k * 0.4, 4 + Math.sin(k / 13 * Math.PI) * -1, C.rope[0]);
}

/** The voyage board: a notice board on two posts, pinned with bills and a chart. */
function board(V, x, y, z0) {
  for (const dx of [-12, 12]) post(V, x + dx, y, z0, 34);
  V.box(x - 13, y, z0 + 14, x + 13, y + 1, z0 + 32, (px, py, z) => (px === x - 13 || px === x + 13 || z === z0 + 14 || z === z0 + 32 ? C.beam[1] : C.plank[2]));
  const bills = [[-9, 18, 6, 8, 0], [-1, 22, 7, 7, 1], [6, 17, 5, 9, 0], [-8, 27, 4, 3, 1]];
  for (const [dx, dz, bw, bh, k] of bills) V.box(x + dx, y + 2, z0 + dz, x + dx + bw, y + 2, z0 + dz + bh, (px, py, z) => (z === z0 + dz + bh - 2 && px % 2 ? C.dark[0] : C.paper[k]));
  V.box(x - 14, y - 2, z0 + 33, x + 14, y + 3, z0 + 34, C.shingle[0]);
}

/** The storehouse: a squat stone lockup with an iron-bound door. */
function lockup(V, x0, y0, x1, y1, z0) {
  const top = house(V, x0, y0, x1, y1, z0, 30, { wall: 'stone', roof: 'shingle', pitch: 0.5, over: 3 });
  const dx = (x0 + x1) >> 1;
  V.box(dx - 7, y1, z0, dx + 7, y1 + 1, z0 + 24, (x, y, z) => (x === dx - 7 || x === dx + 7 || z === z0 + 24 ? C.stone[2] : (z - z0) % 8 === 4 ? C.iron[0] : C.plank[3]));
  V.set(dx + 4, y1 + 2, z0 + 12, C.iron[1]);
  return top;
}

/** A well: a ring of stone, a little roof on two posts and its bucket. */
function well(V, x, y, z0) {
  for (let z = 0; z < 9; z++) for (let dy = -10; dy <= 10; dy++) for (let dx = -10; dx <= 10; dx++) {
    const d = Math.hypot(dx, dy);
    if (d > 9.5 || (d < 6.5 && z > 0)) continue;
    V.set(x + dx, y + dy, z0 + z, d < 6.5 ? C.dark[1] : C.stone[hash(Math.floor((Math.atan2(dy, dx) + 4) * 3), z >> 2, 3) < 0.5 ? (z % 4 === 3 ? 2 : 0) : 1]);
  }
  for (const dx of [-8, 8]) post(V, x + dx, y, z0 + 9, 22);
  V.box(x - 9, y, z0 + 26, x + 9, y, z0 + 27, C.beam[1]);
  for (let dx = -11; dx <= 11; dx++) for (let dy = -6; dy <= 6; dy++) V.set(x + dx, y + dy, z0 + 33 - Math.round(Math.abs(dy) * 0.6), C.shingle[(dx + dy) & 1]);
  for (let z = 14; z < 26; z++) V.set(x, y, z0 + z, C.rope[0]);
  V.box(x - 2, y - 2, z0 + 10, x + 2, y + 2, z0 + 14, (px, py, z) => (z === z0 + 14 ? C.iron[0] : C.plank[2]));
}

/** Sculpt the whole cove: { V, stand, blocked } (stand: the height a person stands at on each art px). */
function sculpt() {
  const V = new Vox(), { top, kind } = lay(), r = rng(1715);
  const k = (x, y) => String.fromCharCode(kind[y * HW + x]);
  // level the pads the buildings stand on
  const pads = [];
  const pad = (x0, y0, x1, y1, z) => { pads.push([x0, y0, x1, y1, z]); for (let y = y0 - 3; y <= y1 + 3; y++) for (let x = x0 - 3; x <= x1 + 3; x++) if (x >= 0 && y >= 0 && x < HW && y < HH && top[y * HW + x] >= 0) top[y * HW + x] = z; };
  // the buildings' footprints: [x0, y0, x1, y1]
  const B = {
    elias: [224, 72, 304, 124], nessa: [76, 86, 188, 138], inez: [368, 92, 452, 136],
    mara: [56, 220, 128, 284], tom: [404, 228, 460, 280], store: [312, 280, 348, 308],
  };
  for (const [x0, y0, x1, y1] of Object.values(B)) pad(x0, y0, x1, y1, 5);

  const blocked = new Uint8Array(HW * HH);
  const block = (x0, y0, x1, y1) => { for (let y = Math.max(0, y0); y <= Math.min(HH - 1, y1); y++) for (let x = Math.max(0, x0); x <= Math.min(HW - 1, x1); x++) blocked[y * HW + x] = 1; };

  for (let y = 0; y < HH; y++) for (let x = 0; x < HW; x++) {
    const t = top[y * HW + x];
    if (t < 0) continue;
    const kk = k(x, y), lo = Math.min(...[[1, 0], [-1, 0], [0, 1], [0, -1]].map(([dx, dy]) => (x + dx < 0 || y + dy < 0 || x + dx >= HW || y + dy >= HH ? 0 : top[(y + dy) * HW + x + dx])));
    for (let z = 0; z <= t; z++) {
      let c;
      if (kk === '^') {
        const f = z / Math.max(1, t);
        let i = f < 0.3 ? 0 : f < 0.6 ? 1 : f < 0.88 ? 2 : 3;
        if (hash(x, y, z) < 0.15) i = Math.max(0, i - 1);
        c = z === t && t > 30 && vnoise(x * 0.1, y * 0.1, 63) > 0.55 ? C.grass[1] : C.rock[i];
      } else if (kk === '.') c = z === t ? C.sand[hash(x, y, 5) < 0.08 ? 2 : vnoise(x * 0.2, y * 0.2, 8) > 0.6 ? 1 : 0] : C.sand[3];
      else if (kk === ':') {
        const stone = vnoise(x * 0.35, y * 0.35, 21) > 0.7 && hash(x, y, 22) < 0.7;
        c = z === t ? (stone ? C.stone[hash(x >> 2, y >> 2, 23) < 0.5 ? 1 : 3] : C.earth[hash(x, y, 24) < 0.15 ? 2 : vnoise(x * 0.15, y * 0.15, 25) > 0.55 ? 1 : 0]) : C.earth[2];
      } else {
        let g = Math.floor(2.2 + (vnoise(x * 0.05, y * 0.05, 9) * 0.6 + vnoise(x * 0.19, y * 0.19, 27) * 0.4 - 0.5) * 4.6);
        if (hash(x, y, 26) < 0.06) g++;
        c = z === t ? C.grass[Math.max(0, Math.min(4, g))] : z >= t - 1 ? C.grass[0] : C.earth[2];
      }
      if (z < t - 2 && t - lo < 2 && kk !== '^') { if (z < t - 4) continue; }      // the ground is hollow far below where nobody sees it
      V.set(x, y, z, c);
    }
    if (kk === '^' || kk === 'T') blocked[y * HW + x] = 1;
  }

  // the woods: round trees close together, and palms along the beach under the rocks
  const placed = [];
  const clear = (x, y, d) => placed.every(([px, py]) => (x - px) ** 2 + (y - py) ** 2 >= d * d);
  for (let n = 0; n < 6000; n++) {
    const x = 6 + Math.floor(r() * (HW - 12)), y = 6 + Math.floor(r() * (HH - 12)), kk = k(x, y), t = top[y * HW + x];
    if (t < 0) continue;
    if (kk === 'T') {
      const rad = 13 + Math.floor(r() * 7);
      if (!clear(x, y, rad + 4)) continue;
      placed.push([x, y]);
      tree(V, x, y, t + 1, rad, r);
    } else if (kk === '.' && y < 330 && (x < 70 || x > 440) && clear(x, y, 30) && r() < 0.3) {
      placed.push([x, y]);
      palm(V, x, y, t + 1, 44 + Math.floor(r() * 16), 6 + r() * 8, r);
      block(x - 3, y - 3, x + 3, y + 3);
    }
  }

  // the buildings
  const z = 6;
  house(V, ...B.elias, z, 40, { wall: 'plaster', roof: 'shingle', door: [264, 's'], windows: [[238, 's'], [290, 's']] });
  flagpole(V, 312, 132, z);
  sign(V, 250, 125, z + 40, 14, C.cloth[3]);
  house(V, ...B.nessa, z, 36, { wall: 'plank', roof: 'thatch', door: [132, 's'], windows: [[100, 's'], [164, 's']], lit: true, pitch: 0.9 });
  V.box(84, 96, z + 36, 92, 104, z + 78, (x, y, zz) => C.stone[(zz >> 2) % 2 ? 0 : 2]);        // the chimney
  sign(V, 118, 139, z + 36, 16, C.cloth[0]);
  table(V, 92, 168, 6); table(V, 172, 172, 6);
  barrel(V, 190, 132, 6); barrel(V, 196, 142, 6, 11, 4);
  house(V, ...B.inez, z, 32, { wall: 'plank', roof: 'shingle', door: [436, 's'], windows: [[384, 's']] });
  awning(V, 368, 412, 137, z + 34, 16, [C.cloth[0], C.cloth[2]]);
  V.box(372, 144, z, 410, 150, z + 12, (x, y, zz) => (zz === z + 12 ? C.plank[0] : C.plank[(x % 5 === 0) ? 3 : 1]));      // the counter
  crate(V, 378, 140, z + 13, 8); barrel(V, 396, 141, z + 13, 7, 3);
  for (const [cx, cy] of [[460, 148], [470, 160], [458, 162]]) crate(V, cx, cy, 6, 12);
  barrel(V, 352, 150, 6); barrel(V, 346, 162, 6);
  shed(V, ...B.mara, z);
  for (let i = 0; i < 4; i++) V.box(62, 290 + i * 3, 6, 118, 291 + i * 3, 6 + i * 2 + 1, C.plank[(i & 1) ? 1 : 0]);     // a stack of planks
  barrel(V, 136, 226, 6);
  house(V, ...B.tom, z, 28, { wall: 'plank', roof: 'shingle', door: [404, 'w'], windows: [[444, 's']], lit: true, pitch: 0.7 });
  // Tom's door is on the west wall, towards the square
  V.box(403, 244, z, 405, 260, z + 26, (x, y, zz) => (y === 244 || y === 260 || zz === z + 26 ? C.beam[1] : x === 403 ? 0 : C.plank[2]));
  lantern(V, 398, 236, 6);
  crate(V, 416, 290, 6, 10); crate(V, 428, 292, 6, 8); barrel(V, 450, 296, 6);
  lockup(V, ...B.store, z);
  well(V, 264, 206, 6);
  lantern(V, 222, 186, 6); lantern(V, 306, 186, 6);
  board(V, 236, 286, 4);
  jetty(V, top);

  for (const [x0, y0, x1, y1] of Object.values(B)) block(x0 - 4, y0 - 4, x1 + 4, y1 + 4);
  // the shed is open to the east: the captain can walk in under its roof, but not into the hull on the stocks
  block(B.mara[0] - 4, B.mara[1] - 4, B.mara[2] + 4, B.mara[3] + 4);
  block(156, 158, 204, 186); block(80, 154, 104, 182); block(184, 124, 202, 150);    // tables, barrels
  block(366, 136, 414, 152); block(450, 140, 478, 170); block(340, 144, 360, 170);  // the stall and its goods
  block(394, 232, 402, 240); block(406, 282, 458, 304); block(58, 286, 122, 304);   // lantern, crates, planks
  block(252, 194, 276, 218); block(218, 182, 226, 190); block(302, 182, 310, 190); // the well, the lanterns
  block(222, 282, 250, 290); block(306, 128, 316, 136);                              // the voyage board, the flagpole

  // where a person stands: on the ground, or on the jetty's deck (which is walkable, over the water)
  const stand = new Int16Array(HW * HH);
  for (let y = 0; y < HH; y++) for (let x = 0; x < HW; x++) {
    const i = y * HW + x, t = top[i];
    const onJetty = Math.abs(x - JETTY.x) <= (JETTY.w >> 1) - 3 && y >= JETTY.y0 && y <= JETTY.y1 - 2;
    if (onJetty) { stand[i] = Math.max(t + 1, JETTY.deck + 1); blocked[i] = 0; continue; }
    stand[i] = t + 1;
    if (t < 1) blocked[i] = 1;                                      // the water, and the wet sand at its edge
  }
  return { V, top, stand, blocked };
}

/** Soft normals from the shape of the solid around each voxel (2 voxels each way), as the islands have. */
const W5 = [1, 2, 3, 2, 1];
function normalOf(V, x, y, z) {
  let nx = 0, ny = 0, nz = 0;
  for (let dz = -2; dz <= 2; dz++) for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
    if (!dx && !dy && !dz) continue;
    const zz = z + dz;
    if (!(zz < 0 || V.get(x + dx, y + dy, zz))) continue;
    const w = W5[dx + 2] * W5[dy + 2] * W5[dz + 2];
    nx -= dx * w; ny -= dy * w; nz -= dz * w;
  }
  const l = Math.hypot(nx, ny, nz);
  return l < 1e-3 ? [0, 0, 1] : [nx / l, ny / l, nz / l];
}

/** The coast as the land shader's chart: one byte a cell, 128 at the shore, 2 art px a step. */
const HCELL = 4, PAD = 40;
function coastField(top) {
  const GW = HW / HCELL, GH = HH / HCELL, w = GW + 2 * PAD, h = GH + 2 * PAD;
  const land = (cx, cy) => {
    if (cx < 0 || cy < 0 || cx >= GW || cy >= GH) return cy < GH * 0.6 ? 1 : 0;     // the rocks run on round the bay to the north
    let n = 0;
    for (let y = 0; y < HCELL; y++) for (let x = 0; x < HCELL; x++) if (top[(cy * HCELL + y) * HW + cx * HCELL + x] >= 0) n++;
    return n >= 8 ? 1 : 0;
  };
  const L = new Uint8Array(w * h);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) L[j * w + i] = land(i - PAD, j - PAD);
  const D = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const x = i % w, y = (i / w) | 0, l = L[i];
    const other = (x > 0 && L[i - 1] !== l) || (x < w - 1 && L[i + 1] !== l) || (y > 0 && L[i - w] !== l) || (y < h - 1 && L[i + w] !== l);
    D[i] = other ? 1 : 1e9;
  }
  const step = (i, j, c) => { if (L[j] === L[i] && D[j] + c < D[i]) D[i] = D[j] + c; };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    if (x > 0) step(i, i - 1, 1);
    if (y > 0) { step(i, i - w, 1); if (x > 0) step(i, i - w - 1, Math.SQRT2); if (x < w - 1) step(i, i - w + 1, Math.SQRT2); }
  }
  for (let y = h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) {
    const i = y * w + x;
    if (x < w - 1) step(i, i + 1, 1);
    if (y < h - 1) { step(i, i + w, 1); if (x < w - 1) step(i, i + w + 1, Math.SQRT2); if (x > 0) step(i, i + w - 1, Math.SQRT2); }
  }
  const bytes = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const d = (Math.min(D[i], 200) - 0.5) * HCELL * (L[i] ? -1 : 1);
    bytes[i] = Math.max(0, Math.min(255, Math.round(128 + d / 2)));
  }
  return { bytes, w, h };
}

/**
 * The cove's sun: the same one that shines at sea (SUN in src/main.js, towards it on the ground), standing as high,
 * so a thing casts a shadow 0.62 of its height long (SHADOW_LEN in src/renderer.js), away to the east.
 */
export const HAVEN_SUN = (() => { const l = Math.hypot(-0.92, -0.25); return [-0.92 / l * 0.62, -0.25 / l * 0.62]; })();
/** How much of a color is left in shadow: a little cool, as shade is under a clear sky. */
export const SHADE = [0.62, 0.66, 0.76];
/**
 * Is the voxel at (x, y, z) in the shadow of something that stands between it and the sun? `solid(x, y, z)` says what is
 * there; `zTop` is the height nothing stands above. The first two steps toward the sun are passed over, so rolling ground
 * and the face of a wall don't shade themselves: the stacks' own light (their normals) already turns those from the sun.
 */
export function inShadow(solid, x, y, z, zTop, sun = HAVEN_SUN) {
  for (let k = 2; z + k < zTop; k++) if (solid(Math.round(x + sun[0] * k), Math.round(y + sun[1] * k), z + k)) return true;
  return false;
}

/** How tall a person stands, art px: the shade on them is taken at their feet, their middle and their head. */
const PERSON_TALL = 28;
/**
 * How much of a person standing on each art px is in shadow: a byte a cell, 0 in the sun to 3 with feet, middle and
 * head all shaded. `stand` is the height they stand at there (sculpt's), w by h cells.
 */
export function shadeMap(solid, stand, zTop, w, h, tall = PERSON_TALL, sun = HAVEN_SUN) {
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, z = stand[i];
    let n = 0;
    for (const up of [1, tall / 2, tall - 2]) if (inShadow(solid, x, y, Math.round(z + up), zTop, sun)) n++;
    out[i] = n;
  }
  return out;
}
/** The color a person is drawn with when `dark` (0 to 1) of them is in shadow: white in the sun, SHADE in full shade. */
export const shadeTint = (dark) => SHADE.map((k) => 1 + (k - 1) * Math.max(0, Math.min(1, dark)));

/** Build the cove for a renderer: its tiles, its coast, and where people may walk. */
export function buildHaven(renderer) {
  const { V, top, stand, blocked } = sculpt();
  // how high the cove stands, so a ray toward the sun can stop once it is clear of everything
  let zTop = 0;
  for (let z = ZMAX - 1; z >= 0 && !zTop; z--) { const lo = z * HH * HW; for (let i = 0; i < HH * HW; i++) if (V.v[lo + i]) { zTop = z + 1; break; } }
  const solid = (x, y, z) => V.get(x, y, z);
  const tiles = [];
  const P = 1, T = TILE + 2 * P;
  for (let ty = 0; ty < HH / TILE; ty++) for (let tx = 0; tx < HW / TILE; tx++) {
    const x0 = tx * TILE - P, y0 = ty * TILE - P;
    let count = 0;
    for (let z = ZMAX - 1; z >= 0 && !count; z--) {
      for (let y = 0; y < TILE && !count; y++) for (let x = 0; x < TILE; x++) if (V.get(tx * TILE + x, ty * TILE + y, z)) { count = z + 1; break; }
    }
    if (!count) continue;
    const cols = Math.min(count, Math.floor(4096 / T)), rows = Math.ceil(count / cols);
    const img = new ImageData(T * cols, T * rows), nrm = new ImageData(T * cols, T * rows);
    for (let z = 0; z < count; z++) for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) {
      const gx = x0 + x, gy = y0 + y, c = V.get(gx, gy, z);
      if (!c) continue;
      const open = !V.get(gx - 1, gy, z) || !V.get(gx + 1, gy, z) || !V.get(gx, gy - 1, z) || !V.get(gx, gy + 1, z) || !V.get(gx, gy, z + 1);
      if (!open && z < count - 1 && V.get(gx, gy, z + 1)) {
        // buried: never seen, but kept so the stack is solid under what shows
      }
      const px = (z % cols) * T + x, py = Math.floor(z / cols) * T + y, o = (py * T * cols + px) * 4;
      const [r, g, b] = PAL[c], [nx, ny, nz] = open ? normalOf(V, gx, gy, z) : [0, 0, 1];
      // the shadows the buildings, trees and posts cast are painted into the ground and walls they fall on: nothing
      // here moves, and the sun stands still
      const k = open && !C.glow.includes(c) && inShadow(solid, gx, gy, z, zTop) ? SHADE : null;   // (a lit window or lantern shines all the same)
      img.data[o] = k ? r * k[0] : r; img.data[o + 1] = k ? g * k[1] : g; img.data[o + 2] = k ? b * k[2] : b; img.data[o + 3] = 255;
      nrm.data[o] = (nx * 0.5 + 0.5) * 255; nrm.data[o + 1] = (ny * 0.5 + 0.5) * 255; nrm.data[o + 2] = (nz * 0.5 + 0.5) * 255; nrm.data[o + 3] = 255;
    }
    const meta = { file: `haven ${tx},${ty}`, w: T, h: T, count, cols, res: 1 };
    tiles.push({ tex: renderer.texture(img, meta, nrm), x: tx * TILE + TILE / 2, y: ty * TILE + TILE / 2, heading: Math.PI / 2, ao: -1, shallows: false, foamRing: 0 });
  }
  const f = coastField(top);
  const chart = renderer.makeChart(f.bytes, f.w, f.h, HCELL, { rough: 0.25, origin: [-PAD * HCELL, -PAD * HCELL], terrain: true });
  // ...and where a person standing about is in those shadows, so they darken as they walk into one
  const shade = shadeMap(solid, stand, zTop, HW, HH);
  return { tiles, chart, stand, blocked, shade };
}

// ---------------------------------------------------------------------------
// People: carved a frame at a time while the cove is up, so it never stalls
// ---------------------------------------------------------------------------
class Person {
  constructor(id, renderer, n = 12) {
    this.id = id; this.renderer = renderer; this.outfit = OUTFITS[id]; this.pal = palette(this.outfit);
    this.idleN = n;
    this.anims = { idle: { n, frames: [] }, walk: { n: id === 'captain' ? WALK_N : 0, frames: [] } };
  }
  /** Carve one more frame, if any is wanted. True if one was. */
  work() {
    for (const name of ['idle', 'walk']) {
      const a = this.anims[name];
      if (a.frames.length >= a.n) continue;
      const fr = carveFrame(this.outfit, name, a.frames.length, a.n);
      a.frames.push(this.toStack(fr));
      (a.raw ||= []).push({ footY: fr.footY });
      if (name === 'walk' && a.frames.length === a.n) this.speed = walkSpeed(a.raw);
      return true;
    }
    return false;
  }
  toStack(fr) {
    const s = strips(fr, this.pal, FIG_RES);
    return { tex: this.renderer.texture(s.img, s.meta, s.nrm), ox: fr.ox / FIG_RES, oy: fr.oy / FIG_RES, footY: fr.footY };
  }
  ready(name) { const a = this.anims[name]; return a.n > 0 && a.frames.length >= a.n; }
  drop() { for (const a of Object.values(this.anims)) for (const f of a.frames) this.renderer.dropTexture(f.tex); }
}

/**
 * A person's stack to draw: the frame, turned to face `heading`, standing at (x, y) on ground `z` high, `dark` (0 to 1)
 * of them in the shadow of something.
 */
function personStack(frame, x, y, z, heading, dark = 0) {
  // the frame was cropped to what it fills: put the figure's own middle, not the crop's, on the spot
  const turn = heading - Math.PI / 2, c = Math.cos(turn), s = Math.sin(turn);
  const dx = -frame.ox, dy = -frame.oy;
  return { tex: frame.tex, x: x + dx * c - dy * s, y: y + dx * s + dy * c, heading, lift: z, ao: 1, shallows: false, foamRing: 0, shade: shadeTint(dark) };
}

export class Haven {
  /**
   * opts: { renderer, makeView(loadout), canvas, held, actions: { trader(id), store(), voyages() } }
   */
  constructor(opts) {
    Object.assign(this, opts);
    this.active = false;
    this.scene = null;
    this.keys = new Set();
    this.hover = null;
    this.me = { x: START.x, y: START.y, heading: START.face, moving: 0, t: 0, goal: null };
    this.people = null;
    this.moored = null; this.mooredKey = '';
    this.prompt = document.createElement('div');
    this.prompt.className = 'haven-prompt';
    this.prompt.hidden = true;
    document.body.append(this.prompt);
    this.near = null;
  }

  /** Come home: build the cove (the first time) and stand the captain on the beach by the jetty. */
  enter(cam) {
    if (!this.scene) this.scene = buildHaven(this.renderer);
    if (!this.people) {
      this.people = { captain: new Person('captain', this.renderer, 12) };
      for (const p of PLACES) if (p.kind === 'trader') this.people[p.id] = new Person(p.id, this.renderer, 6);
    }
    this.seaChart = this.renderer.chart;
    this.renderer.chart = this.scene.chart;
    this.active = true;
    Object.assign(this.me, { x: START.x, y: START.y, heading: START.face, moving: 0, goal: null, dark: null });
    cam.x = this.me.x; cam.y = this.me.y - 20; cam.spin = 0; cam.angle = 0;
    this.keys.clear();
  }

  leave(cam) {
    if (this.seaChart) this.renderer.chart = this.seaChart;
    this.active = false;
    this.prompt.hidden = true;
    cam.spin = 0;
  }

  /** A key went down: true if it was ours. */
  keyDown(e, actions) {
    const c = e.code;
    if (['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'KeyQ', 'KeyE', 'ShiftLeft', 'ShiftRight'].includes(c)) { this.keys.add(c); this.me.goal = null; return true; }
    if (e.repeat) return true;
    if (c === 'KeyF' || c === 'Enter') { if (this.near) this.use(this.near); }
    else if (c === 'KeyH' || c === 'KeyV') actions.voyages();
    else if (c === 'KeyY') actions.yard();
    else if (c === 'KeyM') actions.map();
    else return false;
    return true;
  }
  keyUp(e) { this.keys.delete(e.code); }

  /** Use a place: talk to its trader, open the storehouse, or read the voyage board. */
  use(p) {
    this.me.goal = null;
    if (p.kind === 'trader') {
      // turn to face them
      const t = PLACES.find((q) => q.id === p.id);
      this.me.heading = Math.atan2(t.ty - this.me.y, t.tx - this.me.x);
      this.actions.trader(p.id);
    } else if (p.kind === 'store') this.actions.store();
    else this.actions.voyages();
  }

  /**
   * A way to (x, y) round whatever is in the way, as points to walk to in turn (A* over a 4 px grid, then straightened
   * where there is a clear line). If (x, y) can't be stood on, to the nearest place that can. Null if there is no way.
   */
  route(x, y) {
    const S = 4, W = HW / S, H = HH / S;
    if (!this.grid) {
      this.grid = new Uint8Array(W * H);
      for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) this.grid[j * W + i] = this.free(i * S + S / 2, j * S + S / 2) ? 1 : 0;
    }
    const cell = (px, py) => Math.max(0, Math.min(W - 1, Math.floor(px / S))) + Math.max(0, Math.min(H - 1, Math.floor(py / S))) * W;
    let goal = cell(x, y);
    if (!this.grid[goal]) {
      let best = -1, bd = 1e9;
      for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
        if (!this.grid[j * W + i]) continue;
        const d = (i * S + S / 2 - x) ** 2 + (j * S + S / 2 - y) ** 2;
        if (d < bd) { bd = d; best = j * W + i; }
      }
      if (best < 0 || bd > 40 * 40) return null;
      goal = best;
    }
    const start = cell(this.me.x, this.me.y);
    const g = new Float32Array(W * H).fill(Infinity), from = new Int32Array(W * H).fill(-1), done = new Uint8Array(W * H);
    const gx = goal % W, gy = (goal / W) | 0;
    const h = (c) => { const dx = Math.abs(c % W - gx), dy = Math.abs(((c / W) | 0) - gy); return Math.max(dx, dy) + (Math.SQRT2 - 1) * Math.min(dx, dy); };
    // a binary heap of [f, cell]
    const heap = [];
    const push = (f, c) => { heap.push([f, c]); let k = heap.length - 1; while (k) { const q = (k - 1) >> 1; if (heap[q][0] <= heap[k][0]) break; [heap[q], heap[k]] = [heap[k], heap[q]]; k = q; } };
    const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let k = 0; for (;;) { const a = 2 * k + 1, b = a + 1; let m = k; if (a < heap.length && heap[a][0] < heap[m][0]) m = a; if (b < heap.length && heap[b][0] < heap[m][0]) m = b; if (m === k) break; [heap[m], heap[k]] = [heap[k], heap[m]]; k = m; } } return top; };
    g[start] = 0; push(h(start), start);
    while (heap.length) {
      const [, c] = pop();
      if (done[c]) continue;
      done[c] = 1;
      if (c === goal) break;
      const cx = c % W, cy = (c / W) | 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue;
        const nx = cx + dx, ny = cy + dy;
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const n = ny * W + nx;
        if (!this.grid[n] || done[n]) continue;
        if (dx && dy && (!this.grid[cy * W + nx] || !this.grid[ny * W + cx])) continue;     // no cutting corners
        const ng = g[c] + (dx && dy ? Math.SQRT2 : 1);
        if (ng < g[n]) { g[n] = ng; from[n] = c; push(ng + h(n), n); }
      }
    }
    if (!done[goal]) return null;
    const pts = [];
    for (let c = goal; c !== start && c >= 0; c = from[c]) pts.push({ x: (c % W) * S + S / 2, y: ((c / W) | 0) * S + S / 2 });
    pts.reverse();
    if (this.grid[cell(x, y)]) pts[pts.length - 1] = { x, y };                     // to the very spot, not the middle of its cell
    // straighten: from each point, on to the farthest one that can be walked to in a line
    const clear = (a, b) => { const n = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 2); for (let k = 1; k <= n; k++) if (!this.free(a.x + (b.x - a.x) * k / n, a.y + (b.y - a.y) * k / n)) return false; return true; };
    const out = [];
    let at = { x: this.me.x, y: this.me.y }, i = 0;
    while (i < pts.length) {
      let j = pts.length - 1;
      while (j > i && !clear(at, pts[j])) j--;
      out.push(pts[j]); at = pts[j]; i = j + 1;
    }
    return out;
  }

  /** Is this spot clear to stand on? */
  free(x, y) {
    const R = 4;
    for (const [dx, dy] of [[0, 0], [R, 0], [-R, 0], [0, R], [0, -R]]) {
      const px = Math.round(x + dx), py = Math.round(y + dy);
      if (px < 0 || py < 0 || px >= HW || py >= HH || this.scene.blocked[py * HW + px]) return false;
    }
    return true;
  }

  update(dt, cam) {
    if (!this.scene) return;
    // carve people a frame at a time: the captain first, then the traders
    const order = ['captain', ...Object.keys(this.people).filter((k) => k !== 'captain')];
    for (const id of order) if (this.people[id].work()) break;
    const k = this.keys, me = this.me;
    const right = (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0);
    const down = (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0) - (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0);
    const c = Math.cos(cam.angle), s = Math.sin(cam.angle);
    let vx = right * c - down * s, vy = right * s + down * c;
    if (!right && !down && me.goal) {
      const way = me.goal.path, next = way?.[0] || me.goal;
      const gx = next.x - me.x, gy = next.y - me.y, d = Math.hypot(gx, gy);
      if (d < 2.5 && way?.length > 1) { way.shift(); vx = gx; vy = gy; }
      else if (d < 2.5) { const g = me.goal; me.goal = null; if (g.place) this.use(g.place); vx = vy = 0; }
      else { vx = gx / d; vy = gy / d; }
    }
    const len = Math.hypot(vx, vy);
    const cap = this.people.captain, walkReady = cap.ready('walk');
    const speed = (walkReady ? cap.speed || 64 : 64) * STEP_UNIT * (k.has('ShiftLeft') || k.has('ShiftRight') ? 0.55 : 1);
    if (len > 0) {
      vx /= len; vy /= len;
      const want = Math.atan2(vy, vx);
      let da = want - me.heading;
      da = Math.atan2(Math.sin(da), Math.cos(da));
      me.heading += da * Math.min(1, dt * 14);
      const step = speed * dt, nx = me.x + vx * step, ny = me.y + vy * step;
      let moved = false;
      if (this.free(nx, ny)) { me.x = nx; me.y = ny; moved = true; }
      else if (this.free(nx, me.y)) { me.x = nx; moved = true; }
      else if (this.free(me.x, ny)) { me.y = ny; moved = true; }
      if (!moved && me.goal) me.goal = null;                          // walked into something: stop there
      me.moving = moved ? speed / (cap.speed * STEP_UNIT || 32) : 0;
      if (moved) me.t += dt * me.moving;
    } else me.moving = 0;
    me.idleT = (me.idleT || 0) + dt;
    // the camera follows, a little ahead of where she looks
    const fx = me.x + Math.cos(me.heading) * 8, fy = me.y + Math.sin(me.heading) * 8 - 6;
    const f = 1 - Math.exp(-dt * 5);
    cam.x += (fx - cam.x) * f; cam.y += (fy - cam.y) * f;
    const want = (k.has('KeyE') || this.held?.has('camRight') ? 1 : 0) - (k.has('KeyQ') || this.held?.has('camLeft') ? 1 : 0);
    cam.spin += (want * 1.5 - cam.spin) * (1 - Math.exp(-dt * 8));
    cam.angle += cam.spin * dt;
    // what is in reach
    let best = null, bd = REACH;
    for (const p of PLACES) {
      const d = Math.hypot(p.x - me.x, p.y - me.y);
      if (d < bd) { bd = d; best = p; }
    }
    this.near = best;
    this.showPrompt();
  }

  showPrompt() {
    const p = this.near;
    const html = !p ? '' : p.kind === 'trader'
      ? `<kbd>F</kbd> Talk to <b>${TRADERS[p.id].name}</b> <span>${TRADERS[p.id].role}</span>`
      : `<kbd>F</kbd> ${p.verb} <b>${p.name}</b> <span>${p.what}</span>`;
    if (html !== this.promptHtml) { this.promptHtml = html; this.prompt.innerHTML = html; }
    this.prompt.hidden = !p;
  }

  /** The ground under a point on the canvas (client px): { x, y } in art px. */
  pick(clientX, clientY, cam) {
    const r = this.canvas.getBoundingClientRect(), dpr = Math.min(window.devicePixelRatio || 1, 2), R = this.renderer;
    const ax = (clientX - r.left) * dpr / R.scale, ay = (clientY - r.top) * dpr / R.scale;
    const c = Math.cos(cam.angle), s = Math.sin(cam.angle), z = 7;
    const u = ax - R.mid[0], v = (ay - R.mid[1] + z * SPACING) / SQUASH;
    return { x: cam.x + u * c - v * s, y: cam.y + u * s + v * c };
  }
  /** A person or place under the pointer, within a few px. */
  placeAt(p) {
    let best = null, bd = 18;
    for (const q of PLACES) {
      const tx = q.tx ?? q.x, ty = q.ty ?? q.y, d = Math.min(Math.hypot(tx - p.x, ty - p.y + 12), Math.hypot(q.x - p.x, q.y - p.y));
      if (d < bd) { bd = d; best = q; }
    }
    return best;
  }

  // the pointer: a drag swings the camera, a click walks there (or to whoever is clicked, and talks to them)
  pressDown() { return false; }
  pressMove() {}
  pressUp() {}
  pressCancel() {}
  drag(dx, dy, cam) { cam.angle -= dx * 0.006; }
  click(clientX, clientY, cam) {
    const p = this.pick(clientX, clientY, cam), place = this.placeAt(p);
    if (place && Math.hypot(place.x - this.me.x, place.y - this.me.y) < REACH) { this.use(place); return; }
    this.walkTo(place ? place.x : p.x, place ? place.y : p.y, place);
  }
  /** Set off for (x, y), round whatever is in the way; and use `place` on getting there. */
  walkTo(x, y, place = null) {
    const path = this.route(x, y);
    this.me.goal = path ? { x, y, place, path } : null;
  }

  /** Everything to draw. ship: our sim ship (her loadout and damage). */
  stacks(base, ship, t, dt, wind) {
    const out = [...this.scene.tiles];
    const standAt = (x, y) => { const i = Math.round(y) * HW + Math.round(x); return i >= 0 && i < this.scene.stand.length ? this.scene.stand[i] : 0; };
    // how much of someone standing there is in the shadow of a building or a tree
    const darkAt = (x, y) => { const i = Math.round(y) * HW + Math.round(x); return i >= 0 && i < this.scene.shade.length ? this.scene.shade[i] / 3 : 0; };
    // the traders at their places, idling, and the captain
    for (const p of PLACES) {
      if (p.kind !== 'trader') continue;
      const who = this.people[p.id];
      if (!who.ready('idle')) continue;
      const a = who.anims.idle, f = Math.floor((t * IDLE_FPS * 0.8 + p.tx * 0.37) % a.n);
      // a trader looks round at the captain when she comes near
      const near = Math.hypot(this.me.x - p.tx, this.me.y - p.ty) < 70;
      const face = near ? Math.atan2(this.me.y - p.ty, this.me.x - p.tx) : p.face;
      p.look = p.look == null ? face : p.look + Math.atan2(Math.sin(face - p.look), Math.cos(face - p.look)) * Math.min(1, dt * 4);
      out.push(personStack(a.frames[f], p.tx, p.ty, standAt(p.tx, p.ty), p.look, darkAt(p.tx, p.ty)));
    }
    const cap = this.people.captain, me = this.me;
    const walking = me.moving > 0 && cap.ready('walk');
    if (walking || cap.ready('idle')) {
      const a = walking ? cap.anims.walk : cap.anims.idle;
      const f = walking ? Math.floor(me.t / WALK_T * a.n) % a.n : Math.floor(me.idleT * IDLE_FPS) % a.n;
      // the shade comes over her in a few steps as she walks into it, not all at once
      const dark = darkAt(me.x, me.y);
      me.dark = me.dark == null ? dark : me.dark + (dark - me.dark) * Math.min(1, dt * 9);
      out.push(personStack(a.frames[f], me.x, me.y, standAt(me.x, me.y), me.heading, me.dark));
    }
    // her own ship at anchor in the bay, as she is fitted and as battered as she is
    const mk = JSON.stringify(ship.loadout || ship.cls);
    if (mk !== this.mooredKey) {
      this.mooredKey = mk;
      this.moored = this.makeView(ship.loadout || ship.cls);
      if (this.moored.crew) this.moored.crew.captainAshore = true;   // she is the one walking about
      Object.assign(this.moored.ship, { x: MOOR.x, y: MOOR.y, heading: MOOR.heading, speed: 0, sail: 0, set: [0, 0] });
    }
    const m = this.moored.ship;
    for (const key of ['hull', 'masts', 'felled']) if (ship[key] !== undefined) m[key] = ship[key];
    for (const r of m.rigs) { const o = ship.rigs?.find((q) => q.name === r.name); if (o) { r.hp = o.hp; r.felled = o.felled; } }
    this.moored.animate(dt, t, wind);
    for (const s of this.moored.stacks) out.push({ ...s, x: MOOR.x + (s.x - MOOR.x) * SHIP_SIZE, y: MOOR.y + (s.y - MOOR.y) * SHIP_SIZE, lift: (s.lift || 0) * SHIP_SIZE, size: SHIP_SIZE });
    return out;
  }

  /** The panel at the side while at home. */
  panel(profile, btn) {
    const b = profile.base;
    let html = '<h2>Your cove</h2><p>Walk about with WASD or the arrow keys, or click where to go. Press F to talk to whoever is near.</p>';
    html += '<button data-inventory>Inventory and loadout (I)</button>';
    if (b) html += btn(b.patch < 100 ? `Patch her up (hull to ${b.patch}%)` : 'Make her good', { c: 'patch' }, '', b.patch < 100 && profile.ship.hull >= b.patch);
    html += '<button data-yard class="alt">Shipyard: class, guns, upgrades (Y)</button>';
    html += '<button data-voyages class="crown">Choose a voyage (V)</button>';
    html += '<p class="hint">Mara at her shed fits guns and gear, Inez sells provisions and shot, Elias deals in ships, Nessa hires hands at the tavern and Old Tom buys what you bring home. Your stash is in the storehouse by the jetty. Q / E or a drag turns the view, the wheel zooms.</p>';
    return html;
  }
  panelKey() { return ''; }
  ui() {}
}
const MOOR = { x: 392, y: 430, heading: Math.PI * 0.08 };
