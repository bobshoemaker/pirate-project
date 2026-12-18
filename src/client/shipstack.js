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
 * Her sails dissolve between set and furled through an ordered dither, and the
 * wind runs through them, and her flag, as it does at sea (CLOTH_GLSL).
 *
 * The water behind her is the game's sea in small: its swell and ripples
 * (WATER_NOISE in src/shaders.js), sky in the reflection, the sun's glitter,
 * her shadow and a lace of foam round her waterline.
 *
 * Coordinates: a slice is w by h voxels, u across and v along, nose at +v; z is
 * the slice, counted up from the water. Everything here is measured in units
 * of half an art px from the hull's centre, which is one voxel of the game's
 * ships (res 2). On the screen
 * a point (u, v, z) lies at
 *   x = u cos(yaw) - v sin(yaw),  y = (u sin(yaw) + v cos(yaw)) * SQUASH - z * LIFT
 * which is how the game's camera sees a ship (SQUASH and SPACING in src/renderer.js).
 */
import manifest from '../../assets/manifest.js';
import { WATER_NOISE, CLOTH_GLSL, JIB_GLSL, LOOK_GLSL, jibUniforms } from '../shaders.js';
import { PLAIN, lookUniforms, fitPartsOf } from './fitlook.js';

export const SQUASH = 0.75;      // the camera's pitch, as at sea
export const LIFT = 1;           // screen units of lift per unit of height, as at sea
export const SUN = [-0.78, -0.62];   // towards the light, on the screen: up and to the left
const UNIT = 2;                  // units per art px
const AO = 10;                   // units above the water that are darkened (a ship's ao of 5 art px)
const CLOTH_ROOM = 8;            // texels round a sail's slice that the wind may blow its cloth into

const loadImage = (src) => new Promise((resolve, reject) => {
  const img = new Image();
  img.onload = () => resolve(img);
  img.onerror = () => reject(new Error('Could not load ' + src));
  img.src = new URL(src, document.baseURI).href;
});
export function pixels(img) {
  const c = document.createElement('canvas');
  c.width = img.width; c.height = img.height;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(img, 0, 0);
  return g.getImageData(0, 0, img.width, img.height).data;
}
/** Where a slice's texel is in its atlas's pixel data. */
export const at = (s, z, u, v) => ((Math.floor(z / s.cols) * s.h + v) * s.aw + (z % s.cols) * s.w + u) * 4;

/** One stack: its images, and for every slice the box of what is set in it and where that box is in the atlas. */
async function loadStack(name, m) {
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
  }
  return s;
}
const ships = new Map(), fitted = new Map();
/**
 * A class's hull and rigs, as the game sails them but with nobody on deck (her company are figures of their own: deckcrew.js), and the stacks of
 * the fittings named that show on her (src/client/fitlook.js): { art, hull, rigs, fits }.
 */
export function loadShip(art, fits = []) {
  if (!ships.has(art)) {
    const rigs = Object.keys(manifest).filter((k) => manifest[k].parent === art);
    ships.set(art, Promise.all([loadStack(art, manifest[art]), ...rigs.map((r) => loadStack(r, manifest[r]))]).then(([hull, ...rigs]) => ({ art, hull, rigs })));
  }
  for (const f of fits) if (!fitted.has(f)) fitted.set(f, loadStack(f, manifest[f]));
  return Promise.all([ships.get(art), ...fits.map((f) => fitted.get(f))]).then(([ship, ...stacks]) => ({ ...ship, fits: stacks }));
}

// ---- shaders -------------------------------------------------------------------------------

const STACK_VS = `#version 300 es
layout(location = 0) in vec2 aCorner;     // a corner of the slice's box: 0..1
layout(location = 1) in vec4 aBox;        // the box in units from the hull's centre: corner, size
layout(location = 2) in vec3 aSrc;        // where the box is in the atlas (texels), and the slice's height (units)
layout(location = 3) in vec3 aCell;       // where the slice's own texel 0, 0 is in the atlas, and which slice it is
layout(location = 4) in vec4 aClip;       // what is set in the slice, in the atlas (texels): from, to
uniform vec2 uView;       // the canvas, px
uniform vec3 uCam;        // where the hull's centre is on it (px), and px to the unit
uniform vec2 uRot;        // cos and sin of her yaw
uniform float uSub;       // how far up through the slice's thickness this copy is: 0..1
uniform float uVs;        // units to the voxel
uniform float uTop;       // the height of the tallest thing, units
out vec2 vTex;
out vec3 vPos;
flat out vec4 vBox;       // the box in the atlas, texels: from, to
flat out vec3 vCell;
void main() {
  vec2 p = aBox.xy + aCorner * aBox.zw;
  vBox = aClip;
  vCell = aCell;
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
flat in vec4 vBox;
flat in vec3 vCell;
uniform sampler2D uCol, uNrm, uTag;
uniform ivec2 uSizeI;         // a slice, texels
${CLOTH_GLSL}
${JIB_GLSL}
${LOOK_GLSL}
uniform vec2 uLight, uEye;    // towards the light and towards the camera, in the slice's own axes
uniform float uSet;           // how far her sails are set: 0 furled on their yards .. 1 set (between, one dissolves into the other)
uniform float uDither;        // px to a cell of the dither
out vec4 o;

const int BAYER[16] = int[16](0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5);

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

bool jibAt(vec2 at) {           // a headsail's texel in this slice, there (at is in the atlas)
  if (at.x < vBox.x || at.y < vBox.y || at.x >= vBox.z || at.y >= vBox.w) return false;
  int k = int(texelFetch(uTag, ivec2(floor(at)), 0).r * 255.0 + 0.5);
  return k == 1 || k == 2;
}

void main() {
  // the wind in her canvas, as at sea: the texel is read from a little along the sheet, and bands of light run with the ripples
  float sh = 0.0;
  vec2 tex = vTex;
  float jsh = 0.0;
  if (uRipple > 0) {
    tex = vCell.xy + (vTex - vCell.xy) + clothShift(vTex - vCell.xy, vCell.z, sh);
    if (tex.x < vBox.x || tex.y < vBox.y || tex.x >= vBox.z || tex.y >= vBox.w) discard;
  } else {
    float dj = jibShift(vTex - vCell.xy, vCell.z, jsh);   // her headsails fill out (JIB_GLSL)
    if (abs(dj) >= 0.5) {
      if (jibAt(vTex + vec2(dj, 0.0))) tex.x += dj;
      else if (jibAt(vTex)) discard;
    }
  }
  ivec2 t = ivec2(floor(tex));
  vec4 c = texelFetch(uCol, t, 0);
  if (c.a < 0.5) discard;
  vec2 tg = texelFetch(uTag, t, 0).rg * 255.0;
  int kind = int(tg.x + 0.5);
  vec3 dressed = c.rgb;
  if (!fitLook(kind, tg.y, ivec2(floor(vTex - vCell.xy)), dressed)) discard;   // what her fittings change on her
  c.rgb = dressed;
  if (uRipple == 0 && (kind == 1 || kind == 2)) {      // the jibs' bands of light run with their ripples; unfilled, travelling bands
    float b = cos(0.33 * (vTex.y - vCell.y) + 0.27 * vCell.z - (3.0 + 6.0 * uFlap) * uTime);
    sh = uJibFull != 0.0 ? jsh : (b > 0.6 ? 1.0 : (b < -0.6 ? -1.0 : 0.0));
  }
  ivec2 dc = ivec2(mod(floor(gl_FragCoord.xy / uDither), 4.0));
  float dth = (float(BAYER[dc.y * 4 + dc.x]) + 0.5) / 16.0;
  if (uSet > dth ? (kind == 3 || kind == 4) : (kind == 1 || kind == 2)) discard;

  vec3 rgb = c.rgb;
  vec3 n = normalize(texelFetch(uNrm, t, 0).rgb * 2.0 - 1.0);
  float ao = mix(0.74, 1.0, clamp(vPos.z / ${AO.toFixed(1)}, 0.0, 1.0));
  float away = dot(n.xy, uEye);                         // what we can see is facing us
  if (away < 0.0) n.xy -= 2.0 * away * uEye;
  float glow = step(0.93, rgb.r) * step(0.8, rgb.g) * (1.0 - step(0.75, rgb.b));   // lantern and window yellow stays lit
  if (glow > 0.5) { o = vec4(rgb * 1.08, 1.0); return; }
  o = vec4(light(rgb, n, ao) * (1.0 + 0.075 * sh), 1.0);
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

// No sea: the ship alone on the page (the ledger's carousels), ringed in the art's dark ink and casting a soft shadow
// on the paper below her, as if she floated over it. Written premultiplied, for a canvas that lets the page show through.
const BARE_FS = `#version 300 es
precision highp float;
precision highp int;
uniform vec2 uView;
uniform vec3 uCam;
uniform vec2 uRot;
uniform float uPx;           // canvas px to the CSS px
uniform sampler2D uShip;
uniform sampler2D uCol;
uniform vec4 uHull;
uniform vec4 uWater[3];
uniform vec4 uWaterSize[3];
out vec4 o;
float hullAt(vec2 g, int i) {
  vec2 p = vec2(g.x * uRot.x + g.y * uRot.y, -g.x * uRot.y + g.y * uRot.x) / uHull.w + uHull.xy * 0.5;
  vec2 q = floor(p) - uWater[i].zw;
  if (q.x < 0.0 || q.y < 0.0 || q.x >= uWaterSize[i].x || q.y >= uWaterSize[i].y) return 0.0;
  return texelFetch(uCol, ivec2(uWater[i].xy + q), 0).a;
}
void main() {
  ivec2 f = ivec2(gl_FragCoord.xy);
  vec4 sp = texelFetch(uShip, f, 0);
  if (sp.a > 0.5) { o = vec4(sp.rgb, 1.0); return; }
  // the ink line round her, two CSS px wide
  float r = 2.0 * uPx, ink = 0.0;
  for (int y = -4; y <= 4; y++) for (int x = -4; x <= 4; x++) {
    if (float(x * x + y * y) > r * r + 0.5) continue;
    ink = max(ink, step(0.5, texelFetch(uShip, f + ivec2(x, y), 0).a));
  }
  if (ink > 0.5) { o = vec4(vec3(0.165, 0.102, 0.047), 1.0); return; }
  // her shadow on the paper: her hull at the water, lit from the upper left, a little below and to the right of her
  vec2 px = vec2(gl_FragCoord.x, uView.y - gl_FragCoord.y);
  vec2 g = (px - uCam.xy) / uCam.z;  g.y /= ${SQUASH};
  vec2 drop = vec2(5.0, 30.0);
  float sh = 0.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) sh += hullAt(g - drop + vec2(x, y) * 3.0, 1);
  float a = sh / 9.0 * 0.22;
  o = vec4(vec3(0.165, 0.102, 0.047) * a, a);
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
 *   state: { cam: [x, y, scale] in canvas px, yaw, set (how far her sails are set, 0..1), px (canvas px to the CSS px),
 *            time (seconds), drift ([x, y] art px the water has slid), lively (0..1) }
 * Ship and water are both drawn every frame: her canvas ripples in the wind as at sea (CLOTH_GLSL in src/shaders.js).
 */
export class ShipGL {
  /** opts.bare: no sea, the ship alone over a see-through canvas (BARE_FS). */
  constructor(canvas, opts = {}) {
    this.canvas = canvas; this.bare = !!opts.bare;
    const gl = this.gl = canvas.getContext('webgl2', { antialias: false, alpha: this.bare, premultipliedAlpha: true, depth: false, powerPreference: 'low-power' });
    if (!gl) throw new Error('WebGL2 is not available');
    this.stack = program(gl, STACK_VS, STACK_FS);
    this.sea = program(gl, FULL_VS, this.bare ? BARE_FS : SEA_FS);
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
    const drawn = model;
    this.top = 8;
    // her fittings that show stand in her own frame, from their first slice up
    this.parts = [drawn.hull, ...drawn.rigs, ...(drawn.fits || [])].map((s, i) => {
      const off = i ? (s.m.along || 0) * UNIT : 0, zBase = (i ? s.m.zBase || 0 : 0) * s.vs, data = [];
      // highest first, so that what is hidden is thrown out before it is shaded
      for (let z = s.count - 1; z >= 0; z--) {
        const r = s.rects[z];
        // canvas and flags are drawn over a margin round what is set in the slice, for the wind to blow the cloth into
        const M = i && { square: 1, foreaft: 1, flag: 1 }[s.m.kind] ? CLOTH_ROOM : 0;
        if (r) data.push((r[2] - M - s.w / 2) * s.vs, (r[3] - M - s.h / 2) * s.vs + off, (r[4] + 2 * M) * s.vs, (r[5] + 2 * M) * s.vs, r[0] - M, r[1] - M, z * s.vs + zBase,
          r[0] - r[2], r[1] - r[3], z, r[0], r[1], r[0] + r[4], r[1] + r[5]);
      }
      this.top = Math.max(this.top, s.count * s.vs + zBase + 2);
      const vao = gl.createVertexArray(), buf = gl.createBuffer();
      gl.bindVertexArray(vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.corners);
      gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 56, 0); gl.vertexAttribDivisor(1, 1);
      gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 3, gl.FLOAT, false, 56, 16); gl.vertexAttribDivisor(2, 1);
      gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 3, gl.FLOAT, false, 56, 28); gl.vertexAttribDivisor(3, 1);
      gl.enableVertexAttribArray(4); gl.vertexAttribPointer(4, 4, gl.FLOAT, false, 56, 40); gl.vertexAttribDivisor(4, 1);
      gl.bindVertexArray(null);
      // how its cloth moves in the wind, as the game's renderer has it (src/renderer.js)
      const m = s.m, sails = new Float32Array(6);
      (m.sails || []).slice(0, 3).forEach((q, k) => { sails[k * 2] = q[0]; sails[k * 2 + 1] = q[1]; });
      const cloth = { ripple: i ? { square: 1, foreaft: 2, flag: 3 }[m.kind] || 0 : 0, sails, reach: m.reach || 1, gaff: m.gaff || [0, 0, 1, 1, 1], phase: i * 1.7, ...jibUniforms(i ? null : m.jibs) };
      return { s, vao, buf, n: data.length / 14, cloth, col: this.texture(s.img), nrm: this.texture(s.nrm), tag: s.tag ? this.texture(s.tag) : this.blank };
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
    gl.uniform1f(u.uSet, st.set); gl.uniform1f(u.uDither, Math.max(1, Math.round(st.px || 1)));
    gl.uniform1f(u.uTime, st.time || 0); gl.uniform1f(u.uFlap, 0.12 * (st.lively || 0));
    gl.uniform1i(u.uCol, 0); gl.uniform1i(u.uNrm, 1); gl.uniform1i(u.uTag, 2);
    lookUniforms(gl, u, st.look || PLAIN);          // what her fittings change on her
    for (const part of this.parts) {
      gl.uniform3f(u.uLookFit, ...fitPartsOf(st.look, part.s.m?.fitting));   // and the parts in a fitting, on its stack
      [part.col, part.nrm, part.tag].forEach((t, i) => { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, t); });
      gl.uniform1f(u.uVs, part.s.vs);
      const cl = part.cloth;
      gl.uniform2i(u.uSizeI, part.s.w, part.s.h);
      gl.uniform1i(u.uRipple, cl.ripple); gl.uniform2fv(u.uSails, cl.sails); gl.uniform1f(u.uReach, cl.reach);
      gl.uniform4f(u.uGaff, cl.gaff[0], cl.gaff[1], cl.gaff[2], cl.gaff[3]); gl.uniform4f(u.uGaff2, cl.gaff[4], 0.8, cl.gaff[5] || 0, cl.gaff[6] || 0);
      gl.uniform1f(u.uPhase, cl.phase);
      gl.uniform4fv(u.uJib, cl.jib); gl.uniform2fv(u.uJibTack, cl.jibTack); gl.uniform1f(u.uJibFull, cl.jibs ? 0.8 : 0);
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
    // the ship is drawn every frame now that her canvas moves in the wind
    this.drawShip(st);
    const { p, u } = this.sea, [w, h] = this.size, hull = this.parts[0];
    gl.viewport(0, 0, w, h);
    gl.useProgram(p);
    if (this.bare) {
      gl.uniform2f(u.uView, w, h); gl.uniform3f(u.uCam, ...st.cam); gl.uniform2f(u.uRot, Math.cos(st.yaw), Math.sin(st.yaw));
      gl.uniform1f(u.uPx, st.px || 1);
      gl.uniform4f(u.uHull, hull.s.w, hull.s.h, hull.s.cols, hull.s.vs);
      gl.uniform4fv(u.uWater, this.water.flatMap((r) => [r[0], r[1], r[2], r[3]]));
      gl.uniform4fv(u.uWaterSize, this.water.flatMap((r) => [r[4], r[5], 0, 0]));
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.shipTex); gl.uniform1i(u.uShip, 0);
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, hull.col); gl.uniform1i(u.uCol, 1);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      return;
    }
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
