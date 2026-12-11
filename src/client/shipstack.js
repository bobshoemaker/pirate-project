/**
 * The ship's real model, for the inventory: the same slice strips the game
 * stacks at sea (assets/<class>.png and its rigs), drawn big, on water, and
 * free to turn.
 *
 * It is a small WebGL renderer of its own. At sea the stack shader
 * (src/shaders.js) draws a voxel to about a screen pixel; here a voxel is
 * many pixels across, so every slice is drawn as a turned, squashed quad and
 * repeated up through its own thickness, which gives the slices sides. A depth
 * buffer keyed on height keeps the game's rule that the higher voxel is in
 * front. The lighting is the stack shader's, from the normal strip: the same
 * five flat steps, cool in shadow and warm in light, the darkening at the
 * waterline, lantern yellow left lit. The light stays where it is on the
 * screen while she turns.
 *
 * The hold is cut out of the real voxels, in the shader: everything over the
 * hold's floor goes, and so does whatever would hide that floor from the camera
 * as she lies (her near side, whatever of the stern or bow stands in the way).
 * What the cut lays bare is drawn as the inside of a hull at a finer grain
 * than a voxel: a planked floor with its seams, butts and nails, strakes and
 * frames up the sides. The cut opens, and the masts, sails and rigging thin
 * away, through an ordered dither.
 *
 * The water behind her is the game's sea in small: its swell and ripples
 * (WATER_NOISE in src/shaders.js), sky in the reflection, the sun's glitter,
 * her shadow and a lace of foam round her waterline.
 *
 * Coordinates: a slice is w by h voxels, u across and v along, nose at +v; z is
 * the slice, counted up from the water. Everything here is measured in units
 * of half an art px from the hull's centre, which is one voxel of the game's
 * ships (res 2); a finer model's voxels are a fraction of a unit. On the screen
 * a point (u, v, z) lies at
 *   x = u cos(yaw) - v sin(yaw),  y = (u sin(yaw) + v cos(yaw)) * SQUASH - z * LIFT
 * which is how the game's camera sees a ship (SQUASH and SPACING in src/renderer.js).
 */
import manifest from '../../assets/manifest.js';
import { WATER_NOISE } from '../shaders.js';

export const SQUASH = 0.75;      // the camera's pitch, as at sea
export const LIFT = 1;           // screen units of lift per unit of height, as at sea
export const FLOOR_Z = 3;        // the slice (of the res 2 model) the hold's floor is: the grid lies on top of it
export const SUN = [-0.78, -0.62];   // towards the light, on the screen: up and to the left
const UNIT = 2;                  // units per art px
const AO = 10;                   // units above the water that are darkened (a ship's ao of 5 art px)

const loadImage = (src) => new Promise((resolve, reject) => {
  const img = new Image();
  img.onload = () => resolve(img);
  img.onerror = () => reject(new Error('Could not load ' + src));
  img.src = new URL(src, document.baseURI).href;
});
function pixels(img) {
  const c = document.createElement('canvas');
  c.width = img.width; c.height = img.height;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(img, 0, 0);
  return g.getImageData(0, 0, img.width, img.height).data;
}
/** Where a slice's texel is in its atlas's pixel data. */
const at = (s, z, u, v) => ((Math.floor(z / s.cols) * s.h + v) * s.aw + (z % s.cols) * s.w + u) * 4;

/** One stack: its images, and for every slice the box of what is set in it and where that box is in the atlas. */
async function loadStack(name, m, keep) {
  const [img, nrm, tag] = await Promise.all([m.file, m.normals, m.tags].map((f) => (f ? loadImage(f) : null)));
  const s = { name, m, w: m.w, h: m.h, count: m.count, cols: m.cols, aw: img.width, ah: img.height, img, nrm, tag, vs: UNIT / (m.res || 1) };
  if (m.rects) s.rects = m.rects;      // a packed atlas says where its slices are: [ax, ay, x, y, w, h] each, or null
  else {
    const rgba = pixels(img);
    s.rects = [];
    for (let z = 0; z < s.count; z++) {
      let x0 = s.w, y0 = s.h, x1 = -1, y1 = -1;
      for (let v = 0; v < s.h; v++) for (let u = 0; u < s.w; u++) if (rgba[at(s, z, u, v) + 3] > 127) { if (u < x0) x0 = u; if (u > x1) x1 = u; if (v < y0) y0 = v; if (v > y1) y1 = v; }
      s.rects.push(x1 < 0 ? null : [(z % s.cols) * s.w + x0, Math.floor(z / s.cols) * s.h + y0, x0, y0, x1 - x0 + 1, y1 - y0 + 1]);
    }
    if (keep) s.rgba = rgba;
  }
  return s;
}
const ships = new Map();
/**
 * A class's hull and rigs: { art, hull, rigs, fine }. `hull` and `rigs` are the game's own
 * model, which the hold is fitted to; `fine`, where the class has one (assets/hd, made by
 * tools/build_assets.py), is the same ship at twice the grain, { hull, rigs }, and is what gets drawn.
 */
export function loadShip(art) {
  if (!ships.has(art)) {
    const rigs = Object.keys(manifest).filter((k) => manifest[k].parent === art);
    const base = Promise.all([loadStack(art, manifest[art], true), ...rigs.map((r) => loadStack(r, manifest[r]))]);
    // the fine model is a module of its own (assets/hd/<art>.js), fetched only when her ledger is opened
    const fine = import(`../../assets/hd/${art}.js`)
      .then(({ default: f }) => Promise.all([loadStack(art, f.hull), ...f.rigs.map((r, i) => loadStack(art + ':' + i, r))]))
      .catch(() => null);
    ships.set(art, Promise.all([base, fine]).then(([[hull, ...rigs], f]) => ({ art, hull, rigs, fine: f && { hull: f[0], rigs: f.slice(1) } })));
  }
  return ships.get(art);
}

/**
 * Fit a hold of cols by rows cells into the hull: square cells of c units, as big as
 * will go inside the hull at the floor's level, centred on the keel in the waist. The
 * grid's columns run across the beam and its rows along the keel, or the other way
 * about if that lets the cells be bigger.
 * Returns { c, u0, v0, nu, nv, keelRows }: the rectangle in voxels of the slice and its cells each way.
 */
export function fitHold(hull, cols, rows) {
  const { w, h, m } = hull, res = m.res || 1;
  const solid = (u, v) => u >= 0 && v >= 0 && u < w && v < h && hull.rgba[at(hull, FLOOR_Z, u, v) + 3] > 127 && hull.rgba[at(hull, FLOOR_Z + 1, u, v) + 3] > 127;
  // the waist: where the rail is lowest
  const rail = m.hull?.rail || [[0, 0, 0]], low = rail.reduce((a, b) => (b[2] < a[2] ? b : a));
  const waist = h / 2 + (low[0] + low[1]) / 2 * res;
  let best = null;
  for (const keelRows of rows === cols ? [true] : [true, false]) {
    const nu = keelRows ? cols : rows, nv = keelRows ? rows : cols;
    for (let c = 8; c >= 2; c--) {
      const U = nu * c, V = nv * c, u0 = Math.round(w / 2 - U / 2);
      const fits = (v0) => {
        for (let v = v0 - 2; v <= v0 + V + 1; v++) if (!solid(u0 - 2, v) || !solid(u0 + U + 1, v)) return false;
        return true;
      };
      let v0 = null;
      for (let d = 0; d < h && v0 == null; d++) for (const t of [Math.round(waist - V / 2) + d, Math.round(waist - V / 2) - d]) if (fits(t)) { v0 = t; break; }
      if (v0 == null) continue;
      if (!best || c > best.c) best = { c, u0, v0, nu, nv, keelRows };
      break;
    }
  }
  return best || { c: 2, u0: Math.round(w / 2 - cols), v0: Math.round(h / 2 - rows), nu: cols, nv: rows, keelRows: true };
}

// ---- shaders -------------------------------------------------------------------------------

const STACK_VS = `#version 300 es
layout(location = 0) in vec2 aCorner;     // a corner of the slice's box: 0..1
layout(location = 1) in vec4 aBox;        // the box in units from the hull's centre: corner, size
layout(location = 2) in vec3 aSrc;        // where the box is in the atlas (texels), and the slice's height (units)
uniform vec2 uView;       // the canvas, px
uniform vec3 uCam;        // where the hull's centre is on it (px), and px to the unit
uniform vec2 uRot;        // cos and sin of her yaw
uniform float uSub;       // how far up through the slice's thickness this copy is: 0..1
uniform float uVs;        // units to the voxel
uniform float uTop;       // the height of the tallest thing, units
out vec2 vTex;
out vec3 vPos;
void main() {
  vec2 p = aBox.xy + aCorner * aBox.zw;
  float z = aSrc.z + uSub * uVs;
  vec2 s = vec2(p.x * uRot.x - p.y * uRot.y, (p.x * uRot.y + p.y * uRot.x) * ${SQUASH} - z * ${LIFT.toFixed(1)});
  vec2 px = uCam.xy + s * uCam.z;
  gl_Position = vec4(px.x / uView.x * 2.0 - 1.0, 1.0 - px.y / uView.y * 2.0, 0.98 - 1.96 * z / uTop, 1.0);   // the higher, the nearer
  vTex = aSrc.xy + aCorner * aBox.zw / uVs;
  vPos = vec3(p, aSrc.z);
}`;

const STACK_FS = `#version 300 es
precision highp float;
precision highp int;
in vec2 vTex;
in vec3 vPos;
uniform sampler2D uCol, uNrm, uTag;
uniform vec2 uLight, uEye;    // towards the light and towards the camera, in the slice's own axes
uniform float uVs, uSub;
uniform float uSet;           // how far her sails are set: 0 furled on their yards .. 1 set (between, one dissolves into the other)
uniform float uFade;          // how far the masts, sails and rigging have thinned away: 0..1
uniform float uCut;           // how far the hold has been opened: 0..1
uniform float uDither;        // px to a cell of the dither
uniform vec4 uHold;           // the hold's floor: its corners in units from the hull's centre
uniform vec2 uHide;           // how far along the floor a voxel hides, for each unit it stands above it
uniform float uFloor;         // the height of the floor's top
uniform float uAloft;         // above this height everything goes with the rigging
uniform int uRig;             // 1: this stack is a rig
out vec4 o;

const int BAYER[16] = int[16](0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5);
float hash(vec2 p) { p = fract(p * vec2(0.1031, 0.1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }

// the stack shader's light: five flat steps, warm where it is brightest and cool in shadow
vec3 light(vec3 c, vec3 n, float ao) {
  float d = dot(n, vec3(uLight * 0.66, 0.75));
  float k; vec3 tint = vec3(1.0);
  if (d > 0.86) { k = 1.14; tint = vec3(1.04, 1.02, 0.95); }
  else if (d > 0.50) k = 1.05;
  else if (d > 0.12) k = 0.95;
  else if (d > -0.25) { k = 0.85; tint = vec3(0.95, 0.96, 1.04); }
  else { k = 0.75; tint = vec3(0.91, 0.93, 1.07); }
  return c * k * ao * tint;
}

const float F = 4.0;      // the inside of the hold is drawn this many texels to the unit

// the hold's floor: planks laid fore and aft, each its own shade, with seams, staggered butts and nails
vec3 floorAt(vec2 p) {
  vec2 f = floor(p * F);
  float plank = floor(f.x / 6.0), across = mod(f.x, 6.0);
  float run = f.y + floor(hash(vec2(plank, 3.0)) * 56.0), board = floor(run / 56.0), along = mod(run, 56.0);
  float tone = hash(vec2(plank, board));
  vec3 c = mix(vec3(0.44, 0.29, 0.165), vec3(0.53, 0.36, 0.21), tone);
  c *= 0.95 + 0.10 * hash(vec2(f.x, floor(f.y / 7.0) + plank * 13.0));            // grain, running with the plank
  c *= 0.90 + 0.14 * smoothstep(0.25, 0.75, hash(floor(p / 5.0) + 71.0) * 0.5 + hash(floor(p / 11.0)) * 0.5);   // worn and stained in patches
  if (across == 0.0) c = vec3(0.20, 0.125, 0.07);                                   // the seam, payed with pitch
  else if (across == 1.0) c *= 1.10;                                                // its lit edge
  if (along == 0.0 && across != 0.0) c = vec3(0.23, 0.145, 0.08);                   // a butt
  if ((along == 2.0 || along == 53.0) && (across == 2.0 || across == 4.0)) c = vec3(0.16, 0.11, 0.08);   // nails
  return c;
}

// her side from within: strakes with their seams and butts, and the frames standing against them
vec3 wallAt(float a, float up) {
  vec2 f = floor(vec2(a, up) * F);
  float strake = floor(f.y / 5.0), row = mod(f.y, 5.0);
  float run = f.x + floor(hash(vec2(strake, 9.0)) * 44.0), board = floor(run / 44.0);
  vec3 c = mix(vec3(0.36, 0.235, 0.135), vec3(0.43, 0.285, 0.165), hash(vec2(strake, board)));
  c *= 0.95 + 0.10 * hash(vec2(floor(f.x / 6.0) + strake * 7.0, f.y));
  if (row == 4.0) c = vec3(0.17, 0.105, 0.06);
  else if (row == 3.0) c *= 0.88;
  if (mod(run, 44.0) == 0.0 && row != 4.0) c = vec3(0.19, 0.12, 0.07);
  float frame = mod(f.x + 4.0, 20.0);                                                // a frame every five units, three texels wide
  if (frame < 4.0) {
    c = frame == 0.0 ? vec3(0.50, 0.34, 0.20) : frame == 3.0 ? vec3(0.15, 0.095, 0.055) : vec3(0.31, 0.20, 0.115);
    if (mod(f.y, 9.0) == 4.0 && frame == 1.0) c = vec3(0.13, 0.09, 0.07);            // a trenail
  } else if (frame == 4.0) c *= 0.80;                                                // its shadow on the planking
  return c;
}

void main() {
  ivec2 t = ivec2(floor(vTex));
  vec4 c = texelFetch(uCol, t, 0);
  if (c.a < 0.5) discard;
  int kind = int(texelFetch(uTag, t, 0).r * 255.0 + 0.5);
  ivec2 dc = ivec2(mod(floor(gl_FragCoord.xy / uDither), 4.0));
  float dth = (float(BAYER[dc.y * 4 + dc.x]) + 0.5) / 16.0;
  if (uSet > dth ? (kind == 3 || kind == 4) : (kind == 1 || kind == 2)) discard;
  bool aloft = uRig == 1 || kind == 6 || (kind >= 1 && kind <= 4) || vPos.z >= uAloft;
  if (aloft && uFade > dth) discard;

  vec3 rgb = c.rgb;
  vec3 n = normalize(texelFetch(uNrm, t, 0).rgb * 2.0 - 1.0);
  float ao = mix(0.74, 1.0, clamp(vPos.z / ${AO.toFixed(1)}, 0.0, 1.0));
  bool inside = false;
  if (uRig == 0 && !aloft && uCut > dth) {
    vec2 vox = (floor(vPos.xy / uVs) + 0.5) * uVs;
    vec2 lo = uHold.xy, hi = uHold.zw;
    bool over = all(greaterThan(vox, lo)) && all(lessThan(vox, hi));
    if (vPos.z > uFloor - 0.01) {
      vec2 q = vox + uHide * (vPos.z - uFloor);
      if (over || (all(greaterThan(q, lo)) && all(lessThan(q, hi)))) discard;
      vec2 d = max(lo - vox, vox - hi);                 // how far outside the hold it stands, each way
      if (max(d.x, d.y) < uVs * 1.01) {                 // against it: the inside of her planking
        float up = vPos.z + uSub * uVs - uFloor;
        if (d.x > 0.0 && d.y > 0.0) { rgb = vec3(0.27, 0.175, 0.10); n = vec3(0.0, 0.0, 1.0); }
        else if (d.x > 0.0) { rgb = wallAt(vPos.y, up); n = vec3(vox.x < lo.x ? 1.0 : -1.0, 0.0, 0.0); }
        else { rgb = wallAt(vPos.x, up); n = vec3(0.0, vox.y < lo.y ? 1.0 : -1.0, 0.0); }
        ao = 0.80 + 0.20 * smoothstep(0.0, 2.5, up);    // darker down where the side meets the floor
        inside = true;
      }
    } else if (over && vPos.z + uVs > uFloor - 0.01) {
      rgb = floorAt(vPos.xy); n = vec3(0.0, 0.0, 1.0);
      vec2 e = min(vPos.xy - lo, hi - vPos.xy);
      ao = 0.74 + 0.20 * smoothstep(0.0, 3.0, min(e.x, e.y));   // and the floor darker along its edges
      inside = true;
    }
  }
  if (!inside) {
    float away = dot(n.xy, uEye);                       // what we can see is facing us
    if (away < 0.0) n.xy -= 2.0 * away * uEye;
    float glow = step(0.93, rgb.r) * step(0.8, rgb.g) * (1.0 - step(0.75, rgb.b));   // lantern and window yellow stays lit
    if (glow > 0.5) { o = vec4(rgb * 1.08, 1.0); return; }
  }
  o = vec4(light(rgb, n, ao), 1.0);
}`;

const FULL_VS = `#version 300 es
void main() { gl_Position = vec4(vec2(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0), 0.0, 1.0); }`;

// The sea she lies on, and the ship laid over it. The water is the game's (waterFS in src/shaders.js),
// without the land: the swell, the ripples on it, the sky mirrored, the sun's sheen and sparkle.
const SEA_FS = `#version 300 es
precision highp float;
precision highp int;
uniform vec2 uView;
uniform vec3 uCam;
uniform vec2 uRot;
uniform float uTime;
uniform vec2 uSwell;
uniform vec2 uSun;
uniform vec2 uDrift;         // how far the water has slid past her, art px
uniform float uLively;       // 0 a harbour's calm .. 1 the open sea
uniform sampler2D uShip;     // the ship as drawn
uniform sampler2D uCol;      // the hull's strip, for her waterline
uniform vec4 uHull;          // a slice's size in voxels, and (w) units to the voxel
uniform vec4 uWater[3];      // three of her slices (at the water, a unit up, three up): where each one's box is in the strip (xy) and in the slice (zw)
uniform vec4 uWaterSize[3];  // ...and its size
out vec4 o;
${WATER_NOISE}
// how much hull stands over a point of the water, at one of three heights
float hullAt(vec2 g, int i) {
  vec2 p = vec2(g.x * uRot.x + g.y * uRot.y, -g.x * uRot.y + g.y * uRot.x) / uHull.w + uHull.xy * 0.5;
  vec2 q = floor(p) - uWater[i].zw;
  if (q.x < 0.0 || q.y < 0.0 || q.x >= uWaterSize[i].x || q.y >= uWaterSize[i].y) return 0.0;
  return texelFetch(uCol, ivec2(uWater[i].xy + q), 0).a;
}
void main() {
  vec4 sp = texelFetch(uShip, ivec2(gl_FragCoord.xy), 0);
  if (sp.a > 0.5) { o = vec4(sp.rgb, 1.0); return; }
  vec2 px = vec2(gl_FragCoord.x, uView.y - gl_FragCoord.y);
  vec2 g = (px - uCam.xy) / uCam.z;  g.y /= ${SQUASH};          // the point of the water, units from her centre
  vec2 w = g * 0.5 + uDrift;                                     // art px, as the game's sea is measured
  vec2 vh = vec2(0.0, 1.0);                                      // towards the camera
  float t = uTime, calm = mix(0.34, 0.95, uLively);
  vec2 q = w;
  for (int i = 0; i < 2; i++) q = w + vh * LEAN * WAVE_HEIGHT * calm * (waves(q * WAVE_SCALE, 5) - 0.42);
  const float E = 0.6;
  float h = waves(q * WAVE_SCALE, 9);
  float hx = waves((q + vec2(E, 0.0)) * WAVE_SCALE, 9), hy = waves((q + vec2(0.0, E)) * WAVE_SCALE, 9);
  vec2 slope = vec2(hx - h, hy - h) / E * WAVE_HEIGHT * 1.6 * calm;
  vec2 rs = rippleSlope(q, t, 1.0) * 0.40 * (0.55 + 0.5 * calm);
  vec3 Nb = normalize(vec3(-slope, 1.0)), N = normalize(vec3(-(slope + rs), 1.0));
  vec2 sc = (px / uView - 0.5) * 2.0;
  vec3 V = normalize(vec3(vh * 0.661 - vec2(1.0, 0.0) * sc.x * 0.30 - vh * sc.y * 0.22, 0.75 + sc.y * 0.08));
  vec3 L = normalize(vec3(uSun * 0.77, 0.64));
  vec3 R = reflect(-V, N);

  // her shadow, and how near her side is
  vec2 away = -uSun * 1.6;
  float shadow = max(max(hullAt(g - away * 1.0, 0), hullAt(g - away * 4.0, 1)), hullAt(g - away * 9.0, 2));
  shadow = max(shadow, 0.6 * max(hullAt(g - away * 2.5, 0), hullAt(g - away * 6.5, 1)));
  float near = 0.0, wide = 0.0;
  for (int i = 0; i < 8; i++) {
    float a = float(i) * 0.7854;
    vec2 d = vec2(cos(a), sin(a) );
    near += hullAt(g + d * 1.6 + N.xy * 1.5, 0);
    wide += hullAt(g + d * 4.2 + N.xy * 3.0, 0);
  }
  float side = near / 8.0 * 0.65 + wide / 8.0 * 0.5;

  vec2 bed = w + N.xy * 6.0;
  float depth = fbm(bed * 0.0035 + 3.0);
  vec3 deep = mix(vec3(0.020, 0.360, 0.420), vec3(0.030, 0.560, 0.530), smoothstep(0.32, 0.68, depth));
  vec3 scatter = vec3(0.180, 0.800, 0.690);
  vec3 body = mix(deep, scatter, smoothstep(0.35, 1.0, h) * 0.18 * calm + max(dot(Nb.xy, L.xy), 0.0) * 0.22);
  body *= 1.0 + clamp(dot(N.xy, L.xy), -0.5, 0.5) * 0.30;
  float cloud = smoothstep(0.50, 0.72, fbm((w + uSwell * t * 7.0) * 0.0021 + 40.0));
  body *= 1.0 - cloud * 0.20;
  body *= 1.0 - shadow * 0.42;

  float ndv = max(dot(N, V), 0.0);
  float fres = clamp(0.035 + 1.1 * pow(1.0 - ndv, 3.6), 0.0, 0.85);
  vec3 col = mix(body, skyColor(R, q), fres * (1.0 - shadow * 0.5));

  float rl = max(dot(R, L), 0.0);
  float sheen = pow(rl, 90.0) * 0.50 + pow(rl, 16.0) * 0.09;
  vec2 gc = q * 1.3, gi = floor(gc), gf = fract(gc) - 0.5, rnd = hash2(gi);
  float ph = t * 0.9 + rnd.x * 20.0;
  vec2 tilt = vec2(cos(ph + rnd.y * 6.283), sin(ph * 1.13 + rnd.x * 6.283)) * 0.30 * (0.35 + 0.65 * abs(rnd.y));
  float glint = pow(max(dot(reflect(-V, normalize(vec3(N.xy + tilt, N.z))), L), 0.0), 380.0) * smoothstep(0.40, 0.12, length(gf - rnd * 0.18));
  col += vec3(1.0, 0.96, 0.86) * min(sheen + glint * 6.0, 1.6) * (1.0 - shadow) * (1.0 - cloud * 0.6);

  // foam: a lace of it where the water works against her side, and whitecaps on the tallest crests at sea
  col = mix(col, vec3(0.60, 0.93, 0.87), smoothstep(0.0, 0.30, side) * 0.36 * (1.0 - shadow * 0.4));
  if (side > 0.0 || h > 0.69) {
    float grain = fbm(q * 0.55 + vec2(t * 0.12, -t * 0.08));
    float fizz = vnoise(q * 2.3 - vec2(t * 0.2, t * 0.15));
    float lace = vnoise(q * 5.5 + vec2(t * 0.3, -t * 0.25));
    float swash = 0.5 + 0.5 * sin(t * 1.1 + w.x * 0.21 + w.y * 0.17);
    float wake = smoothstep(0.0, 0.34, side * (1.25 + 0.5 * swash) - grain * 0.66 - fizz * 0.20 - lace * 0.10);
    float cap = smoothstep(0.80, 0.93, h + (grain - 0.5) * 0.22) * smoothstep(0.40, 0.62, vnoise(q * 0.05 + t * 0.03)) * uLively;
    float foam = clamp(max(wake, cap * 0.85), 0.0, 1.0);
    vec3 foamCol = vec3(0.93, 0.97, 0.99) * (0.74 + 0.26 * clamp(dot(N, L) * 1.4, 0.0, 1.0)) * (1.0 - shadow * 0.30);
    col = mix(col, foamCol, foam * (0.80 + 0.20 * fizz));
  }
  vec2 vq = px / uView - 0.5;
  col *= 1.0 - dot(vq, vq) * 0.38;
  o = vec4(col, 1.0);
}`;

// ---- the renderer --------------------------------------------------------------------------

function program(gl, vs, fs) {
  const p = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error('Ship shader: ' + gl.getShaderInfoLog(s));
    gl.attachShader(p, s);
  }
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error('Ship shader: ' + gl.getProgramInfoLog(p));
  const u = {};
  for (let i = 0, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i < n; i++) {
    const name = gl.getActiveUniform(p, i).name.replace(/\[0\]$/, '');
    u[name] = gl.getUniformLocation(p, name);
  }
  return { p, u };
}

/**
 * Draws a ship on a canvas. setShip(model) takes what loadShip gives; draw(state) paints a frame:
 *   state: { cam: [x, y, scale] in canvas px, yaw, set (sails), fade and cut (0..1), px (canvas px to the CSS px),
 *            hold ([u0, v0, u1, v1], the floor's corners in units from the hull's centre, or null),
 *            time (seconds), drift ([x, y] art px the water has slid), lively (0..1) }
 * The ship is drawn again only when something about her has changed; the water moves every frame.
 */
export class ShipGL {
  constructor(canvas) {
    this.canvas = canvas;
    const gl = this.gl = canvas.getContext('webgl2', { antialias: false, alpha: false, depth: false, powerPreference: 'low-power' });
    if (!gl) throw new Error('WebGL2 is not available');
    this.stack = program(gl, STACK_VS, STACK_FS);
    this.sea = program(gl, FULL_VS, SEA_FS);
    this.corners = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.corners);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
    this.blank = this.texture(null);
    this.fbo = gl.createFramebuffer(); this.shipTex = gl.createTexture(); this.depth = gl.createRenderbuffer();
    this.size = [0, 0]; this.key = ''; this.parts = [];
    canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.lost = true; });
  }

  texture(img) {
    const gl = this.gl, t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    if (img) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
    else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
    for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.NEAREST);
    for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
    return t;
  }

  /** Take a ship's stacks onto the card: a texture for each strip, and a box for every slice. */
  setShip(model) {
    const gl = this.gl;
    for (const p of this.parts) { for (const t of [p.col, p.nrm, p.tag]) if (t !== this.blank) gl.deleteTexture(t); gl.deleteBuffer(p.buf); gl.deleteVertexArray(p.vao); }
    const drawn = model.fine || model, base = model.hull;
    const res = base.m.res || 1, rail = base.m.hull?.rail || [[0, 0, 8]];
    this.aloft = Math.max(...rail.map((r) => r[2])) * res * base.vs + 16;      // the tops and whoever stands in them go with the rigging
    this.top = 8;
    this.parts = [drawn.hull, ...drawn.rigs].map((s, i) => {
      const off = i ? s.m.along * UNIT : 0, zBase = (i ? s.m.zBase || 0 : 0) * s.vs, data = [];
      // highest first, so that what is hidden is thrown out before it is shaded
      for (let z = s.count - 1; z >= 0; z--) {
        const r = s.rects[z];
        if (r) data.push((r[2] - s.w / 2) * s.vs, (r[3] - s.h / 2) * s.vs + off, r[4] * s.vs, r[5] * s.vs, r[0], r[1], z * s.vs + zBase);
      }
      this.top = Math.max(this.top, s.count * s.vs + zBase + 2);
      const vao = gl.createVertexArray(), buf = gl.createBuffer();
      gl.bindVertexArray(vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.corners);
      gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 28, 0); gl.vertexAttribDivisor(1, 1);
      gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 3, gl.FLOAT, false, 28, 16); gl.vertexAttribDivisor(2, 1);
      gl.bindVertexArray(null);
      return { s, vao, buf, n: data.length / 7, rig: i ? 1 : 0, col: this.texture(s.img), nrm: this.texture(s.nrm), tag: s.tag ? this.texture(s.tag) : this.blank };
    });
    // the slices the water reads her waterline and her shadow from: at the water, and two higher
    const h = drawn.hull;
    this.water = [0, 2, 6].map((u) => h.rects[Math.min(h.count - 1, Math.round(u / h.vs))] || [0, 0, 0, 0, 0, 0]);
    this.key = '';
  }

  resize(w, h) {
    const gl = this.gl;
    if (this.canvas.width !== w || this.canvas.height !== h) { this.canvas.width = w; this.canvas.height = h; }
    if (this.size[0] === w && this.size[1] === h) return;
    this.size = [w, h]; this.key = '';
    gl.bindTexture(gl.TEXTURE_2D, this.shipTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.NEAREST);
    gl.bindRenderbuffer(gl.RENDERBUFFER, this.depth);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, w, h);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.shipTex, 0);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, this.depth);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  /** The ship alone, into her own layer. */
  drawShip(st) {
    const gl = this.gl, { p, u } = this.stack, [w, h] = this.size, cs = Math.cos(st.yaw), sn = Math.sin(st.yaw);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
    gl.viewport(0, 0, w, h);
    gl.clearColor(0, 0, 0, 0); gl.clearDepth(1);
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LESS); gl.depthMask(true); gl.disable(gl.BLEND);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.useProgram(p);
    gl.uniform2f(u.uView, w, h); gl.uniform3f(u.uCam, ...st.cam); gl.uniform2f(u.uRot, cs, sn);
    gl.uniform1f(u.uTop, this.top);
    // the light is fixed on the screen and the camera looks from below it: both turned into the slice's axes
    gl.uniform2f(u.uLight, SUN[0] * cs + SUN[1] * sn, -SUN[0] * sn + SUN[1] * cs);
    gl.uniform2f(u.uEye, sn, cs);
    gl.uniform1f(u.uSet, st.set); gl.uniform1f(u.uFade, st.fade * 1.07); gl.uniform1f(u.uDither, Math.max(1, Math.round(st.px || 1)));
    const hold = st.hold;      // the floor's corners, with a unit's margin all round
    gl.uniform1f(u.uCut, hold ? st.cut * 1.07 : 0);
    if (hold) gl.uniform4f(u.uHold, hold[0] - 1, hold[1] - 1, hold[2] + 1, hold[3] + 1);
    gl.uniform2f(u.uHide, -sn * LIFT / SQUASH, -cs * LIFT / SQUASH);
    gl.uniform1f(u.uFloor, FLOOR_Z + 1); gl.uniform1f(u.uAloft, this.aloft);
    gl.uniform1i(u.uCol, 0); gl.uniform1i(u.uNrm, 1); gl.uniform1i(u.uTag, 2);
    for (const part of this.parts) {
      [part.col, part.nrm, part.tag].forEach((t, i) => { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, t); });
      gl.uniform1f(u.uVs, part.s.vs); gl.uniform1i(u.uRig, part.rig);
      gl.bindVertexArray(part.vao);
      // a copy of every slice for each px it is thick, the top one first
      const steps = Math.max(1, Math.min(48, Math.ceil(st.cam[2] * part.s.vs * LIFT)));
      for (let k = steps - 1; k >= 0; k--) {
        gl.uniform1f(u.uSub, k / steps);
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, part.n);
      }
    }
    gl.bindVertexArray(null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.disable(gl.DEPTH_TEST);
  }

  draw(st) {
    const gl = this.gl;
    if (this.lost || !this.parts.length || !this.size[0]) return;
    const key = [this.size, st.cam.map((n) => n.toFixed(2)), st.yaw.toFixed(4), st.set.toFixed(3), st.fade.toFixed(3), st.cut.toFixed(3), st.hold].join();
    if (key !== this.key) { this.key = key; this.drawShip(st); }
    const { p, u } = this.sea, [w, h] = this.size, hull = this.parts[0];
    gl.viewport(0, 0, w, h);
    gl.useProgram(p);
    gl.uniform2f(u.uView, w, h); gl.uniform3f(u.uCam, ...st.cam); gl.uniform2f(u.uRot, Math.cos(st.yaw), Math.sin(st.yaw));
    gl.uniform1f(u.uTime, st.time); gl.uniform2f(u.uSwell, 0.83, 0.56); gl.uniform2f(u.uSun, SUN[0], SUN[1]);
    gl.uniform2f(u.uDrift, st.drift[0], st.drift[1]); gl.uniform1f(u.uLively, st.lively);
    gl.uniform4f(u.uHull, hull.s.w, hull.s.h, hull.s.cols, hull.s.vs);
    gl.uniform4fv(u.uWater, this.water.flatMap((r) => [r[0], r[1], r[2], r[3]]));
    gl.uniform4fv(u.uWaterSize, this.water.flatMap((r) => [r[4], r[5], 0, 0]));
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.shipTex); gl.uniform1i(u.uShip, 0);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, hull.col); gl.uniform1i(u.uCol, 1);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
}
