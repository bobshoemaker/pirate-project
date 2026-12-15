/**
 * A ship on open water, outside the game: the home page (home/) sails one under its sign-up form, and the promo film
 * (promo/ship-isnt-3d/) takes one apart. It is the game's own model (the slice strips in assets/), drawn by the
 * inventory portrait's renderer (shipstack.js) with controls those two need and the game does not: the stack can be
 * pulled apart, laid flat, built up a slice at a time, and each step of how she is drawn (thickness, light, wind,
 * shadow and foam) can be switched off to show her without it, on either side of a wipe.
 * The shaders are that renderer's, with those controls added; the water, cloth and fitting code are the game's, unchanged.
 */
import manifest from '../../assets/manifest.js';
import { WATER_NOISE, CLOTH_GLSL, JIB_GLSL, LOOK_GLSL, jibUniforms } from '../shaders.js';
import { PLAIN, lookUniforms, fitPartsOf } from './fitlook.js';
import { SQUASH, LIFT, SUN, pixels, at } from './shipstack.js';

const UNIT = 2, AO = 10, CLOTH_ROOM = 8;

const loadImage = (src) => new Promise((resolve, reject) => {
  const img = new Image();
  img.onload = () => resolve(img);
  img.onerror = () => reject(new Error('Could not load ' + src));
  img.src = new URL('../../' + src, import.meta.url).href;
});

async function loadStack(name, m) {
  const [img, nrm, tag] = await Promise.all([m.file, m.normals, m.tags].map((f) => (f ? loadImage(f) : null)));
  const s = { name, m, w: m.w, h: m.h, count: m.count, cols: m.cols, aw: img.width, ah: img.height, img, nrm, tag, vs: UNIT / (m.res || 1) };
  const rgba = pixels(img);
  s.rects = [];
  for (let z = 0; z < s.count; z++) {
    let x0 = s.w, y0 = s.h, x1 = -1, y1 = -1;
    for (let v = 0; v < s.h; v++) for (let u = 0; u < s.w; u++) if (rgba[at(s, z, u, v) + 3] > 127) { if (u < x0) x0 = u; if (u > x1) x1 = u; if (v < y0) y0 = v; if (v > y1) y1 = v; }
    s.rects.push(x1 < 0 ? null : [(z % s.cols) * s.w + x0, Math.floor(z / s.cols) * s.h + y0, x0, y0, x1 - x0 + 1, y1 - y0 + 1]);
  }
  return s;
}

/** A class's hull (nobody on deck: her company are figures of their own, deckcrew.js) and her rigs, and any fitting stacks named. */
export async function loadShip(art, { fits = [] } = {}) {
  const rigs = Object.keys(manifest).filter((k) => manifest[k].parent === art);
  const [hull, ...rest] = await Promise.all([loadStack(art, manifest[art]), ...rigs.map((r) => loadStack(r, manifest[r])), ...fits.map((f) => loadStack(f, manifest[f]))]);
  return { art, hull, rigs: rest.slice(0, rigs.length), fits: rest.slice(rigs.length) };
}

const STACK_VS = `#version 300 es
layout(location = 0) in vec2 aCorner;
layout(location = 1) in vec4 aBox;
layout(location = 2) in vec3 aSrc;
layout(location = 3) in vec3 aCell;
layout(location = 4) in vec4 aClip;
uniform vec2 uView;
uniform vec3 uCam;
uniform vec2 uRot;
uniform float uSub;
uniform float uVs;
uniform float uTop;       // the height of the tallest thing, units, as she stands
uniform vec2 uExp;        // pulled apart: how far (1 as she stands), and how far along the pull is (0..1, the top goes first)
uniform float uLiftK;     // 0 laid flat on the water .. 1 standing
uniform vec4 uBuild;      // slices below x (units) have landed; y the band still coming down; z how far they fall (units); w sideways
out vec2 vTex;
out vec3 vPos;
out float vSide;          // 1 on a slice's top copy, less on the copies that make its sides
flat out vec4 vBox;
flat out vec3 vCell;
void main() {
  vec2 p = aBox.xy + aCorner * aBox.zw;
  vBox = aClip;
  vCell = aCell;
  float z0 = aSrc.z;
  float zn = clamp(z0 / uTop, 0.0, 1.0);
  float e = clamp(uExp.y * 1.7 - (1.0 - zn) * 0.7, 0.0, 1.0);
  e = e * e * (3.0 - 2.0 * e);
  float sp = 1.0 + (uExp.x - 1.0) * e;
  float z = z0 * sp + uSub * uVs;
  float land = clamp((uBuild.x - z0) / max(uBuild.y, 0.001), 0.0, 1.0);
  float fly = (1.0 - land) * (1.0 - land);
  vec2 s = vec2(p.x * uRot.x - p.y * uRot.y, (p.x * uRot.y + p.y * uRot.x) * ${SQUASH} - z * ${LIFT.toFixed(1)} * uLiftK);
  s.y -= fly * uBuild.z;
  s.x += fly * uBuild.w * (mod(floor(z0 / uVs), 2.0) * 2.0 - 1.0);
  vec2 px = uCam.xy + s * uCam.z;
  gl_Position = vec4(px.x / uView.x * 2.0 - 1.0, 1.0 - px.y / uView.y * 2.0, 0.98 - 1.96 * z / (uTop * uExp.x + 4.0), 1.0);
  if (land <= 0.0) gl_Position = vec4(3.0, 3.0, 3.0, 1.0);
  vTex = aSrc.xy + aCorner * aBox.zw / uVs;
  vPos = vec3(p, aSrc.z);
  vSide = uSub;
}`;

const STACK_FS = `#version 300 es
precision highp float;
precision highp int;
in vec2 vTex;
in vec3 vPos;
in float vSide;
flat in vec4 vBox;
flat in vec3 vCell;
uniform sampler2D uCol, uNrm, uTag;
uniform ivec2 uSizeI;
${CLOTH_GLSL}
${JIB_GLSL}
${LOOK_GLSL}
uniform vec2 uLight, uEye;
uniform float uSet;
uniform float uDither;
uniform float uWipeX;       // the wipe's line on the canvas, px: left of it she is drawn the first way, right of it the second
uniform vec2 uLit;          // the game's light, 0 off .. 1 on, either side of the wipe
uniform vec2 uNrm2;         // the normal strip shown as it is, either side
uniform float uEdge;        // how much a slice's sides are darkened, to tell the slices apart when pulled apart
uniform float uTopCopy;     // the uSub of the top copy
out vec4 o;

const int BAYER[16] = int[16](0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5);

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
  float sh = 0.0;
  vec2 tex = vTex;
  if (uRipple > 0) {
    tex = vCell.xy + (vTex - vCell.xy) + clothShift(vTex - vCell.xy, vCell.z, sh);
    if (tex.x < vBox.x || tex.y < vBox.y || tex.x >= vBox.z || tex.y >= vBox.w) discard;
  } else if (vTex.x < vBox.x || vTex.y < vBox.y || vTex.x >= vBox.z || vTex.y >= vBox.w) discard;
  else {
    float jsh, dj = jibShift(vTex - vCell.xy, vCell.z, jsh);   // her headsails fill out (JIB_GLSL)
    if (abs(dj) >= 0.5) {
      if (jibAt(vTex + vec2(dj, 0.0))) { tex.x += dj; sh = jsh; }
      else if (jibAt(vTex)) discard;
    } else if (uJibFull != 0.0) sh = jsh;
  }
  ivec2 t = ivec2(floor(tex));
  vec4 c = texelFetch(uCol, t, 0);
  if (c.a < 0.5) discard;
  vec2 tg = texelFetch(uTag, t, 0).rg * 255.0;
  int kind = int(tg.x + 0.5);
  vec3 dressed = c.rgb;
  if (!fitLook(kind, tg.y, ivec2(floor(vTex - vCell.xy)), dressed)) discard;
  c.rgb = dressed;
  ivec2 dc = ivec2(mod(floor(gl_FragCoord.xy / uDither), 4.0));
  float dth = (float(BAYER[dc.y * 4 + dc.x]) + 0.5) / 16.0;
  if (uSet > dth ? (kind == 3 || kind == 4) : (kind == 1 || kind == 2)) discard;

  bool first = gl_FragCoord.x < uWipeX;
  float lit = first ? uLit.x : uLit.y, showN = first ? uNrm2.x : uNrm2.y;
  vec3 rgb = c.rgb;
  vec3 nc = texelFetch(uNrm, t, 0).rgb;
  vec3 n = normalize(nc * 2.0 - 1.0);
  float ao = mix(0.74, 1.0, clamp(vPos.z / ${AO.toFixed(1)}, 0.0, 1.0));
  float away = dot(n.xy, uEye);
  if (away < 0.0) n.xy -= 2.0 * away * uEye;
  float edge = vSide < uTopCopy - 0.001 ? 1.0 - 0.30 * uEdge : 1.0;
  float glow = step(0.93, rgb.r) * step(0.8, rgb.g) * (1.0 - step(0.75, rgb.b));
  vec3 flat_ = rgb * 0.95;
  vec3 shaded = glow > 0.5 ? rgb * 1.08 : light(rgb, n, ao) * (1.0 + 0.075 * sh);
  vec3 col = mix(flat_, shaded, lit) * edge;
  col = mix(col, nc * edge, showN);
  o = vec4(col, 1.0);
}`;

const FULL_VS = `#version 300 es
void main() { gl_Position = vec4(vec2(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0), 0.0, 1.0); }`;

const SEA_FS = `#version 300 es
precision highp float;
precision highp int;
uniform vec2 uView;
uniform vec3 uCam;
uniform vec2 uRot;
uniform float uTime;
uniform vec2 uSwell;
uniform vec2 uSun;
uniform vec2 uDrift;
uniform float uLively;
uniform sampler2D uShip;
uniform sampler2D uCol;
uniform vec4 uHull;
uniform vec4 uWater[3];
uniform vec4 uWaterSize[3];
uniform float uWipeX;
uniform vec2 uShadowK;       // her shadow on the water, either side of the wipe
uniform vec2 uFoamK;         // the foam along her side, either side
uniform vec4 uFlat;          // rgb a plain backdrop, a how much of it instead of the sea
out vec4 o;
${WATER_NOISE}
float hullAt(vec2 g, int i) {
  vec2 p = vec2(g.x * uRot.x + g.y * uRot.y, -g.x * uRot.y + g.y * uRot.x) / uHull.w + uHull.xy * 0.5;
  vec2 q = floor(p) - uWater[i].zw;
  if (q.x < 0.0 || q.y < 0.0 || q.x >= uWaterSize[i].x || q.y >= uWaterSize[i].y) return 0.0;
  return texelFetch(uCol, ivec2(uWater[i].xy + q), 0).a;
}
void main() {
  vec4 sp = texelFetch(uShip, ivec2(gl_FragCoord.xy), 0);
  if (sp.a > 0.5) { o = vec4(sp.rgb, 1.0); return; }
  bool first = gl_FragCoord.x < uWipeX;
  float shadowK = first ? uShadowK.x : uShadowK.y, foamK = first ? uFoamK.x : uFoamK.y;
  vec2 px = vec2(gl_FragCoord.x, uView.y - gl_FragCoord.y);
  vec2 g = (px - uCam.xy) / uCam.z;  g.y /= ${SQUASH};
  vec2 w = g * 0.5 + uDrift;
  vec2 vh = vec2(0.0, 1.0);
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

  vec2 away = -uSun * 1.6;
  float shadow = max(max(hullAt(g - away * 1.0, 0), hullAt(g - away * 4.0, 1)), hullAt(g - away * 9.0, 2));
  shadow = max(shadow, 0.6 * max(hullAt(g - away * 2.5, 0), hullAt(g - away * 6.5, 1)));
  shadow *= shadowK;
  float near = 0.0, wide = 0.0;
  for (int i = 0; i < 8; i++) {
    float a = float(i) * 0.7854;
    vec2 d = vec2(cos(a), sin(a) );
    near += hullAt(g + d * 1.6 + N.xy * 1.5, 0);
    wide += hullAt(g + d * 4.2 + N.xy * 3.0, 0);
  }
  float side = (near / 8.0 * 0.65 + wide / 8.0 * 0.5) * foamK;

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
  vec3 plain = uFlat.rgb * (1.0 - dot(vq, vq) * 0.55);
  o = vec4(mix(col, plain, uFlat.a), 1.0);
}`;

function program(gl, vs, fs) {
  const p = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error('Film shader: ' + gl.getShaderInfoLog(s));
    gl.attachShader(p, s);
  }
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error('Film shader: ' + gl.getProgramInfoLog(p));
  const u = {};
  for (let i = 0, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i < n; i++) {
    const name = gl.getActiveUniform(p, i).name.replace(/\[0\]$/, '');
    u[name] = gl.getUniformLocation(p, name);
  }
  return { p, u };
}

const pair = (v) => (Array.isArray(v) ? v : [v, v]);

/**
 * draw(st): the portrait's state (cam, yaw, set, time, drift, lively, look) and the film's:
 *   spread (1 as she stands), explode (0..1), lift (0 flat .. 1), thick (0 a slice drawn once .. 1 through its thickness),
 *   build ({ z, band, fall, side } or null), wind (0/1), wipe (canvas px), and, each a number or [left, right] of the wipe:
 *   lit, normals, shadow, foam; flat ([r, g, b, a] backdrop instead of the sea); edge; sun ([x, y] towards the light on the
 *   screen, where the film moves it).
 */
export class FilmGL {
  constructor(canvas) {
    this.canvas = canvas;
    const gl = this.gl = canvas.getContext('webgl2', { antialias: false, alpha: false, depth: false, preserveDrawingBuffer: true });
    if (!gl) throw new Error('WebGL2 is not available');
    this.stack = program(gl, STACK_VS, STACK_FS);
    this.sea = program(gl, FULL_VS, SEA_FS);
    this.corners = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.corners);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
    this.blank = this.texture(null);
    this.fbo = gl.createFramebuffer(); this.shipTex = gl.createTexture(); this.depth = gl.createRenderbuffer();
    this.size = [0, 0]; this.parts = [];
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

  /** Keep a ship ready under her art's name; use(art) then draws her. */
  addShip(model) {
    this.setShip(model);
    (this.models ||= {})[model.art] = { parts: this.parts, top: this.top, water: this.water };
  }
  use(art) {
    const m = this.models[art];
    this.parts = m.parts; this.top = m.top; this.water = m.water;
  }

  setShip(model) {
    const gl = this.gl;
    this.top = 8;
    this.parts = [model.hull, ...model.rigs, ...(model.fits || [])].map((s, i) => {
      const off = i ? (s.m.along || 0) * UNIT : 0, zBase = (i ? s.m.zBase || 0 : 0) * s.vs, data = [];
      for (let z = s.count - 1; z >= 0; z--) {
        const r = s.rects[z];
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
      const m = s.m, sails = new Float32Array(6);
      (m.sails || []).slice(0, 3).forEach((q, k) => { sails[k * 2] = q[0]; sails[k * 2 + 1] = q[1]; });
      const cloth = { ripple: i ? { square: 1, foreaft: 2, flag: 3 }[m.kind] || 0 : 0, sails, reach: m.reach || 1, gaff: m.gaff || [0, 0, 1, 1, 1], phase: i * 1.7, ...jibUniforms(i ? null : m.jibs) };
      return { s, vao, buf, n: data.length / 14, cloth, col: this.texture(s.img), nrm: this.texture(s.nrm), tag: s.tag ? this.texture(s.tag) : this.blank };
    });
    const h = model.hull;
    this.water = [0, 2, 6].map((u) => h.rects[Math.min(h.count - 1, Math.round(u / h.vs))] || [0, 0, 0, 0, 0, 0]);
  }

  resize(w, h) {
    const gl = this.gl;
    if (this.canvas.width !== w || this.canvas.height !== h) { this.canvas.width = w; this.canvas.height = h; }
    if (this.size[0] === w && this.size[1] === h) return;
    this.size = [w, h];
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

  drawShip(st) {
    const gl = this.gl, { p, u } = this.stack, [w, h] = this.size, cs = Math.cos(st.yaw), sn = Math.sin(st.yaw);
    const spread = st.spread ?? 1, lift = st.lift ?? 1, wind = st.wind ?? 1, thick = st.thick ?? 1;
    const b = st.build;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
    gl.viewport(0, 0, w, h);
    gl.clearColor(0, 0, 0, 0); gl.clearDepth(1);
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LESS); gl.depthMask(true); gl.disable(gl.BLEND);
    if (!st.keep) gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);     // keep: she is drawn in with what is there already
    if (st.hide) { gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.disable(gl.DEPTH_TEST); return; }
    gl.useProgram(p);
    gl.uniform2f(u.uView, w, h); gl.uniform3f(u.uCam, ...st.cam); gl.uniform2f(u.uRot, cs, sn);
    gl.uniform1f(u.uTop, this.top);
    gl.uniform2f(u.uExp, spread, st.explode ?? 1); gl.uniform1f(u.uLiftK, lift);
    gl.uniform4f(u.uBuild, b ? b.z : 1e6, b ? b.band : 1, b ? b.fall : 0, b ? b.side || 0 : 0);
    const sun = st.sun || SUN;
    gl.uniform2f(u.uLight, sun[0] * cs + sun[1] * sn, -sun[0] * sn + sun[1] * cs);
    gl.uniform2f(u.uEye, sn, cs);
    gl.uniform1f(u.uSet, st.set ?? 1); gl.uniform1f(u.uDither, Math.max(1, Math.round(st.px || 1)));
    gl.uniform1f(u.uTime, st.time || 0); gl.uniform1f(u.uFlap, 0.12 * (st.lively || 0));
    gl.uniform1f(u.uWipeX, st.wipe ?? 1e6);
    gl.uniform2f(u.uLit, ...pair(st.lit ?? 1)); gl.uniform2f(u.uNrm2, ...pair(st.normals ?? 0));
    gl.uniform1f(u.uEdge, st.edge ?? Math.min(1, Math.max(0, (spread - 1) * (st.explode ?? 1))));
    gl.uniform1i(u.uCol, 0); gl.uniform1i(u.uNrm, 1); gl.uniform1i(u.uTag, 2);
    lookUniforms(gl, u, st.look || PLAIN);
    for (const part of this.parts) {
      gl.uniform3f(u.uLookFit, ...fitPartsOf(st.look, part.s.m?.fitting));
      [part.col, part.nrm, part.tag].forEach((t, i) => { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, t); });
      gl.uniform1f(u.uVs, part.s.vs);
      const cl = part.cloth;
      gl.uniform2i(u.uSizeI, part.s.w, part.s.h);
      gl.uniform1i(u.uRipple, wind ? cl.ripple : 0); gl.uniform2fv(u.uSails, cl.sails); gl.uniform1f(u.uReach, cl.reach);
      gl.uniform4f(u.uGaff, cl.gaff[0], cl.gaff[1], cl.gaff[2], cl.gaff[3]); gl.uniform4f(u.uGaff2, cl.gaff[4], wind ? 0.8 : 0.0, cl.gaff[5] || 0, cl.gaff[6] || 0);
      gl.uniform1f(u.uPhase, cl.phase);
      gl.uniform4fv(u.uJib, cl.jib); gl.uniform2fv(u.uJibTack, cl.jibTack); gl.uniform1f(u.uJibFull, wind && cl.jibs ? 0.8 : 0);
      gl.bindVertexArray(part.vao);
      const full = Math.max(1, Math.min(48, Math.ceil(st.cam[2] * part.s.vs * LIFT * Math.max(lift, 0.05))));
      const steps = Math.max(1, Math.round(1 + (full - 1) * thick));
      gl.uniform1f(u.uTopCopy, (steps - 1) / steps);
      for (let k = steps - 1; k >= 0; k--) {
        gl.uniform1f(u.uSub, k / steps * (steps === 1 ? 0 : 1) * (thick < 1 && steps < full ? steps / full : 1));
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, part.n);
      }
    }
    gl.bindVertexArray(null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.disable(gl.DEPTH_TEST);
  }

  draw(st) {
    if (!this.parts.length || !this.size[0]) return;
    this.drawShip(st);
    this.drawSea(st);
  }

  /**
   * Several models in one picture: [{ art, ...state }], each drawn as its own state says, then the water (or the
   * plain backdrop) by the last one's, so the last is the one that lies on the sea.
   */
  drawAll(list) {
    if (!list.length || !this.size[0]) return;
    list.forEach((q, i) => { this.use(q.art); this.drawShip(i ? { ...q, keep: true } : q); });
    this.drawSea(list[list.length - 1]);
  }

  drawSea(st) {
    const gl = this.gl;
    const { p, u } = this.sea, [w, h] = this.size, hull = this.parts[0];
    gl.viewport(0, 0, w, h);
    gl.useProgram(p);
    gl.uniform2f(u.uView, w, h); gl.uniform3f(u.uCam, ...st.cam); gl.uniform2f(u.uRot, Math.cos(st.yaw), Math.sin(st.yaw));
    gl.uniform1f(u.uTime, st.time || 0); gl.uniform2f(u.uSwell, 0.83, 0.56); gl.uniform2f(u.uSun, ...(st.sun || SUN));
    gl.uniform2f(u.uDrift, ...(st.drift || [0, 0])); gl.uniform1f(u.uLively, st.lively ?? 0.6);
    gl.uniform1f(u.uWipeX, st.wipe ?? 1e6);
    gl.uniform2f(u.uShadowK, ...pair(st.shadow ?? 1)); gl.uniform2f(u.uFoamK, ...pair(st.foam ?? 1));
    gl.uniform4f(u.uFlat, ...(st.flat || [0, 0, 0, 0]));
    gl.uniform4f(u.uHull, hull.s.w, hull.s.h, hull.s.cols, hull.s.vs);
    gl.uniform4fv(u.uWater, this.water.flatMap((r) => [r[0], r[1], r[2], r[3]]));
    gl.uniform4fv(u.uWaterSize, this.water.flatMap((r) => [r[4], r[5], 0, 0]));
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.shipTex); gl.uniform1i(u.uShip, 0);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, hull.col); gl.uniform1i(u.uCol, 1);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
}
