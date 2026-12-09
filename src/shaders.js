// All GLSL lives here. Everything is drawn into a small "art pixel" buffer
// and scaled up with nearest filtering, so one texel is one chunky pixel.

// ---------------------------------------------------------------------------
// Sprite stack: one instance per slice. Rotate, squash for pitch, lift 1px.
// ---------------------------------------------------------------------------
export const STACK_VS = `#version 300 es
layout(location=0) in vec2 aPos;
uniform vec2 uRes;
uniform vec2 uSize;      // one slice, in texels
uniform vec2 uCenter;    // ground contact point on screen
uniform vec2 uRot;       // cos, sin of the on-screen turn
uniform vec2 uScale;     // footprint scale (used by the water masks)
uniform float uSquash;
uniform float uSpacing;
uniform float uLift;     // whole-stack lift (bobbing)
uniform vec2 uShear;     // screen px per slice: roll and pitch tilt
uniform vec2 uShadow;    // screen px per slice: where the sun throws it
uniform int uMode;       // 0 colour, 1 shadow, 2 flat footprint
uniform int uFirst;
out vec2 vTex;
flat out int vSlice;
void main() {
  int slice = uFirst + gl_InstanceID;
  float z = float(slice);
  vec2 l = (aPos - 0.5) * uSize * uScale;
  vec2 r = vec2(l.x * uRot.x - l.y * uRot.y, l.x * uRot.y + l.y * uRot.x);
  r.y *= uSquash;
  vec2 p = uCenter + r;
  if (uMode == 1) p += uShadow * z;
  else if (uMode == 0) p += vec2(0.0, -(z * uSpacing + uLift)) + uShear * z;
  vec2 c = p / uRes * 2.0 - 1.0;
  gl_Position = vec4(c.x, -c.y, 0.0, 1.0);
  vTex = aPos * uSize;
  vSlice = slice;
}`;

export const STACK_FS = `#version 300 es
precision highp float;
precision highp int;
uniform sampler2D uTex;
uniform sampler2D uNrm;  // matching strip of normals: x across, y towards the nose, z up
uniform ivec2 uSizeI;
uniform int uCount;
uniform int uMode;
uniform vec2 uLight;     // horizontal direction to the sun, in slice space
uniform vec2 uView;      // horizontal direction to the camera, in slice space
uniform vec4 uMaskColor;
uniform float uAO;       // how many slices near the water get darkened
uniform float uFlash;    // muzzle-flash glow
in vec2 vTex;
flat in int vSlice;
out vec4 o;

void main() {
  ivec2 p = clamp(ivec2(floor(vTex)), ivec2(0), uSizeI - 1);
  ivec2 tc = ivec2(vSlice * uSizeI.x + p.x, p.y);
  vec4 c = texelFetch(uTex, tc, 0);
  if (c.a < 0.5) discard;
  if (uMode != 0) { o = uMaskColor; return; }

  // Lit in a few flat steps, like hand-shaded pixel art, with cool shadows and warm light.
  vec3 n = normalize(texelFetch(uNrm, tc, 0).xyz * 2.0 - 1.0);
  // Whatever we can see is facing us: turn normals on the far side of thin
  // things (sails, rails, flags) round so both faces of a sheet shade alike.
  float away = dot(n.xy, uView);
  if (away < 0.0) n.xy -= 2.0 * away * uView;
  float d = dot(n, vec3(uLight * 0.66, 0.75));
  float k;
  vec3 tint = vec3(1.0);
  if (d > 0.86)       { k = 1.14; tint = vec3(1.04, 1.02, 0.95); }
  else if (d > 0.50)  { k = 1.05; }
  else if (d > 0.12)  { k = 0.95; }
  else if (d > -0.25) { k = 0.85; tint = vec3(0.95, 0.96, 1.04); }
  else                { k = 0.75; tint = vec3(0.91, 0.93, 1.07); }
  k *= mix(0.74, 1.0, clamp(float(vSlice) / max(uAO, 0.001), 0.0, 1.0));

  float glow = step(0.93, c.r) * step(0.8, c.g) * (1.0 - step(0.75, c.b));  // lantern and window yellow stays lit
  vec3 col = mix(c.rgb * k * tint, c.rgb * 1.08, glow);
  col += vec3(1.0, 0.62, 0.25) * uFlash * 0.35;
  o = vec4(col, 1.0);
}`;

// ---------------------------------------------------------------------------
// Discs: foam blobs, smoke puffs, cannonballs. One instance per disc.
// ---------------------------------------------------------------------------
export const DISC_VS = `#version 300 es
layout(location=0) in vec2 aPos;
layout(location=1) in vec2 aCenter;
layout(location=2) in vec2 aRadius;
layout(location=3) in vec4 aColor;
uniform vec2 uRes;
out vec2 vLocal;
out vec4 vColor;
void main() {
  vLocal = aPos * 2.0 - 1.0;
  vec2 p = aCenter + vLocal * aRadius;
  vec2 c = p / uRes * 2.0 - 1.0;
  gl_Position = vec4(c.x, -c.y, 0.0, 1.0);
  vColor = aColor;
}`;

export const DISC_FS = `#version 300 es
precision highp float;
in vec2 vLocal;
in vec4 vColor;
out vec4 o;
void main() {
  if (dot(vLocal, vLocal) > 1.0) discard;
  o = vColor;
}`;

// ---------------------------------------------------------------------------
// Full-screen pass: the ocean, then the sprites composited over it.
// ---------------------------------------------------------------------------
export const FULL_VS = `#version 300 es
layout(location=0) in vec2 aPos;
void main() { gl_Position = vec4(aPos * 2.0 - 1.0, 0.0, 1.0); }`;

export const OCEAN_FS = `#version 300 es
precision highp float;
precision highp int;
uniform vec2 uRes;
uniform vec2 uCam;
uniform vec2 uCamRot;
uniform float uSquash;
uniform float uTime;
uniform vec2 uWind;
uniform sampler2D uMask;     // R shadow, G foam, B shallows
uniform sampler2D uSprites;
out vec4 o;

const vec3 DEEP0  = vec3(0.047, 0.196, 0.376);
const vec3 DEEP1  = vec3(0.063, 0.259, 0.451);
const vec3 MID    = vec3(0.082, 0.329, 0.529);
const vec3 LIGHT  = vec3(0.114, 0.408, 0.604);
const vec3 RIPPLE = vec3(0.196, 0.529, 0.694);
const vec3 CREST  = vec3(0.500, 0.800, 0.880);
const vec3 FOAM   = vec3(0.925, 0.975, 0.960);
const vec3 FOAM2  = vec3(0.640, 0.870, 0.900);
const vec3 SHAL1  = vec3(0.125, 0.490, 0.620);
const vec3 SHAL2  = vec3(0.190, 0.640, 0.690);
const vec3 SHAL3  = vec3(0.360, 0.800, 0.760);
const vec3 SHADE  = vec3(0.030, 0.090, 0.200);
const vec3 INK    = vec3(0.070, 0.075, 0.125);

float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x),
             mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
float fbm(vec2 p) {
  float a = 0.5, s = 0.0;
  for (int i = 0; i < 4; i++) { s += a * vnoise(p); p = p * 2.03 + 17.0; a *= 0.5; }
  return s;
}
float bayer(ivec2 p) {
  const int m[16] = int[16](0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5);
  return (float(m[(p.y & 3) * 4 + (p.x & 3)]) + 0.5) / 16.0;
}

// Little arc-shaped wavelets that drift with the wind, swell up and die away.
// Returns 1 on the bright crest line and -1 on the dark trough just behind it.
float wavelets(vec2 w, float t, vec2 cell, float speed, float density, float seed) {
  vec2 wp = vec2(dot(w, uWind) - t * speed, dot(w, vec2(-uWind.y, uWind.x)));
  vec2 g = wp / cell;
  g.y += floor(g.x) * 0.37;                        // stagger the rows
  vec2 id = floor(g);
  float h1 = hash(id + seed), h2 = hash(id * 1.73 + seed + 3.1);
  if (h2 > density) return 0.0;
  float life = fract(h1 * 7.0 + t * (0.10 + 0.10 * h2));
  float env = sin(life * 3.14159);
  vec2 d = (fract(g) - 0.5) * cell - (vec2(h1, fract(h1 * 13.3)) - 0.5) * cell * 0.35;
  float hw = (0.16 + 0.22 * fract(h2 * 9.1)) * cell.y * env;   // half-length of the arc
  if (hw < 1.0 || abs(d.y) > hw) return 0.0;
  float u = d.y / hw;
  float x = d.x + u * u * (1.0 + 2.0 * h1) * min(1.0, hw / 7.0);        // the ends trail behind the middle
  if (x > -0.6 && x <= 0.6) return 1.0;
  if (x > -2.6 && x <= -0.6 && abs(u) < 0.8) return -1.0;
  return 0.0;
}

void main() {
  ivec2 ip = ivec2(gl_FragCoord.xy);
  vec2 px = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y);
  vec2 r = vec2(px.x - uRes.x * 0.5, (px.y - uRes.y * 0.5) / uSquash);
  vec2 w = uCam + vec2(r.x * uCamRot.x - r.y * uCamRot.y, r.x * uCamRot.y + r.y * uCamRot.x);
  float t = uTime;
  float dth = bayer(ip);

  // ---- open water: slow swell bands, dithered where they meet
  float swell = fbm(w * 0.0042 + uWind * t * 0.012);
  float lvl = swell * 5.2 - 1.15 + (dth - 0.5) * 0.55;
  vec3 col = lvl < 0.7 ? DEEP0 : lvl < 1.45 ? DEEP1 : lvl < 2.2 ? MID : LIGHT;

  // ---- soft mottling so flat areas are never one colour
  float mot = vnoise(w * 0.05 + vec2(t * 0.06, -t * 0.04));
  if (mot + (dth - 0.5) * 0.25 > 0.78) col = mix(col, RIPPLE, 0.28);

  // ---- wind crests, two scales
  float c2 = wavelets(w + 31.0, t, vec2(13.0, 26.0), 4.0, 0.50, 9.0);
  float c1 = wavelets(w, t, vec2(24.0, 52.0), 7.0, 0.42, 0.0);
  if (c2 > 0.0) col = RIPPLE;
  if (c1 < 0.0) col = mix(col, DEEP0, 0.6);
  if (c1 > 0.0) col = CREST;

  // ---- sun glints
  vec2 cell = floor(w / 3.0);
  float h = hash(cell);
  if (h > 0.992 && fract(h * 91.0 + t * 0.6) < 0.22) {
    vec2 gd = (cell + 0.5) * 3.0 - uCam;             // light just the one pixel at the cell's middle
    vec2 gp = uRes * 0.5 + vec2(gd.x * uCamRot.x + gd.y * uCamRot.y, (-gd.x * uCamRot.y + gd.y * uCamRot.x) * uSquash);
    if (ivec2(floor(gp)) == ivec2(floor(px))) col = FOAM;
  }

  // ---- drifting cloud shadows
  float cloud = fbm((w + uWind * t * 7.0) * 0.0021 + 40.0);
  float inCloud = step(0.565, cloud + (dth - 0.5) * 0.05);

  // ---- shallows around land: the footprint rings wobble like lapping water
  vec2 wob = vec2(sin(t * 1.3 + w.y * 0.11), cos(t * 1.1 + w.x * 0.11)) * 1.6;
  vec4 mk = texelFetch(uMask, clamp(ip + ivec2(round(wob)), ivec2(0), ivec2(uRes) - 1), 0);
  vec4 m0 = texelFetch(uMask, ip, 0);
  float sh = mk.b + (dth - 0.5) * 0.10;
  if (sh > 0.20) col = mix(SHAL1, col, 0.35);
  if (sh > 0.45) col = SHAL2;
  if (sh > 0.70) col = SHAL3;
  if (sh > 0.20 && c1 > 0.0) col = FOAM2;
  if (mk.b > 0.92) {
    float lap = vnoise(w * 0.16 + vec2(t * 0.35, t * 0.2)) + 0.25 * sin(t * 1.7 + w.x * 0.05 + w.y * 0.07);
    col = lap > 0.42 ? FOAM : SHAL3;
  }

  col = mix(col, col * 0.80 + SHADE * 0.10, inCloud);

  // ---- shadows thrown by the stacks
  if (m0.r > 0.5) col = mix(col, SHADE, 0.50);

  // ---- foam: wakes, bow waves, splashes. Noise eats it away as it fades.
  float fo = m0.g;
  if (fo > 0.01) {
    float grain = vnoise(w * 0.42 + vec2(t * 0.5, -t * 0.3)) * 0.65 + vnoise(w * 0.13 + 7.0) * 0.35;
    float v = fo * 1.25 - grain * 0.95 + (dth - 0.5) * 0.14;
    if (v > 0.42) col = FOAM;
    else if (v > 0.16) col = FOAM2;
    else if (v > 0.02) col = mix(col, RIPPLE, 0.7);
  }

  // ---- gentle vignette
  vec2 q = (px / uRes - 0.5) * vec2(1.0, 0.9);
  float vig = dot(q, q);
  if (vig * 2.2 + (dth - 0.5) * 0.12 > 0.62) col *= 0.90;

  // ---- sprites, with a single ink outline traced around the finished stacks
  vec4 sp = texelFetch(uSprites, ip, 0);
  if (sp.a > 0.5) col = sp.rgb;
  else {
    ivec2 lim = ivec2(uRes) - 1;
    // Only solid sprites (alpha 1) are inked; smoke and spray are drawn at lower alpha.
    float a = step(0.9, texelFetch(uSprites, clamp(ip + ivec2(1, 0), ivec2(0), lim), 0).a)
            + step(0.9, texelFetch(uSprites, clamp(ip + ivec2(-1, 0), ivec2(0), lim), 0).a)
            + step(0.9, texelFetch(uSprites, clamp(ip + ivec2(0, 1), ivec2(0), lim), 0).a)
            + step(0.9, texelFetch(uSprites, clamp(ip + ivec2(0, -1), ivec2(0), lim), 0).a);
    if (a > 0.5) col = mix(col, INK, 0.82);
  }
  o = vec4(col, 1.0);
}`;
