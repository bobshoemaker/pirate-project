// All GLSL lives here. Everything is drawn into a small "art pixel" buffer
// and scaled up with nearest filtering, so one texel is one chunky pixel.

// ---------------------------------------------------------------------------
// Sprite stack: one instance per slice. Rotate, squash for pitch, lift 1px.
// ---------------------------------------------------------------------------
export const STACK_VS = `#version 300 es
precision highp float;
precision highp int;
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
uniform int uCount;
uniform int uMirror;     // 1 draws the stack hanging downwards, as its reflection in the water
uniform int uGrid;       // 1: drawing at full screen resolution on the object's own art-pixel grid
uniform float uZBase;    // a rig starts this many slices up its ship
out vec2 vTex;
flat out int vSlice;
void main() {
  int slice = uMirror == 1 ? uCount - 1 - gl_InstanceID : uFirst + gl_InstanceID;
  float z = float(slice) + uZBase;
  vec2 pad = uGrid == 1 ? vec2(3.0) : vec2(0.0);
  vec2 l = (aPos - 0.5) * (uSize + pad) * uScale;
  vec2 r = vec2(l.x * uRot.x - l.y * uRot.y, l.x * uRot.y + l.y * uRot.x);
  r.y *= uSquash;
  vec2 p = uCenter + r;
  if (uMode == 1) p += uShadow * z;
  else if (uMode == 0) p += (vec2(0.0, -(z * uSpacing + uLift)) + uShear * z) * (uMirror == 1 ? -1.0 : 1.0);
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
uniform sampler2D uTags; // animated parts: R kind (1/2 sail of group A/B, 3/4 furled), G position along it
uniform int uHasTags;
uniform vec2 uDeploy;    // how far sail groups A and B are set, 0 furled .. 1 set
uniform vec2 uAnchor;    // starboard, port: 1 when that anchor is off its cathead (let go or lost)
uniform float uHoles;    // share of the canvas shot away
uniform vec3 uMasts;     // fore, main, mizzen: 0 standing, else the slice it was shot away above
uniform ivec2 uSizeI;
uniform int uCount;
uniform int uMode;
uniform vec2 uLight;     // horizontal direction to the sun, in slice space
uniform vec2 uView;      // horizontal direction to the camera, in slice space
uniform vec4 uMaskColor;
uniform float uAO;       // how many slices near the water get darkened
uniform float uFlash;    // muzzle-flash glow
uniform int uGrid;
uniform float uPix;      // screen pixels per art pixel
uniform float uCell;     // this object's pixel, in art pixels (0.5 for a double-density ship)
uniform float uAlpha;    // written to alpha so the outline pass knows the object's pixel size
uniform int uCols;       // slices per row in the atlas
uniform float uTargetH;  // render target height in screen pixels
uniform vec2 uCenter;
uniform vec2 uRot;
uniform vec2 uScale;
uniform vec2 uShear;
uniform float uSquash;
uniform float uSpacing;
uniform float uLift;
uniform float uZBase;
uniform float uDepthLift; // the bob, for the depth test (in grid mode it is folded into uCenter)
uniform int uMirror;
uniform int uTrueDepth;   // 1: nearer is lower on the screen as well as higher up (for stacks too big to sort whole)
uniform float uTime;
uniform int uRipple;      // cloth motion: 0 none, 1 square sails, 2 fore-and-aft sail, 3 flag
uniform vec2 uSails[3];   // square sails: head and foot slice of each
uniform float uReach;     // texels aft of the mast a fore-and-aft sail runs before its flag starts
uniform vec4 uGaff;       // fore-and-aft sail: boom, throat and peak slices, and the gaff's reach aft of the mast (texels)
uniform vec2 uGaff2;      // the boom's reach aft of the mast, and how full she draws: + bellies to -x, - to +x
uniform float uFlap;      // 0 drawing, 1 luffing and slatting about
uniform float uPhase;     // so the masts do not all ripple in step
in vec2 vTex;
flat in int vSlice;
out vec4 o;

// Where to read a slice texel from so waves run through the cloth. The shift is
// across the sheet: fore and aft for a square sail, sideways for the others.
// sh comes back as -1, 0 or 1: the light and dark bands that travel with it.
vec2 clothShift(vec2 tex, float z, out float sh) {
  sh = 0.0;
  if (uRipple == 0) return vec2(0.0);
  float T = uTime, fl = uFlap, w = 0.0, d = 0.0, band = 0.0;
  if (uRipple == 1) {
    for (int i = 0; i < 3; i++) {
      vec2 s = uSails[i];
      if (s.x > s.y) {
        float t = (s.x - z) / (s.x - s.y);              // 0 at the yard .. 1 at the foot
        if (t > 0.04 && t < 1.06) w = max(w, sin(clamp(t, 0.0, 1.0) * 2.6));
      }
    }
    if (w <= 0.0) return vec2(0.0);
    float sp = 1.0 + 2.6 * fl;
    // gentle along the height: neighbouring slices must shift alike or the thin sheet tears
    float p1 = 0.21 * tex.x + 0.10 * z - 2.3 * sp * T + uPhase;
    float p2 = -0.13 * tex.x + 0.16 * z - 1.4 * sp * T + 2.3 * uPhase;
    float a = 0.6 + 2.2 * fl;
    d = w * a * (sin(p1) + 0.5 * sin(p2));
    band = w * (cos(p1) + 0.4 * cos(p2)) * (0.75 + 0.6 * fl);
    sh = band > 0.55 ? 1.0 : (band < -0.55 ? -1.0 : 0.0);
    return vec2(0.0, d);
  }
  float aft = float(uSizeI.y) * 0.5 - tex.y;           // texels aft of the mast
  float twist = 0.0;
  if (uRipple == 2) {
    // A gaff sail is built flat; here it takes its shape. It bellies out to
    // leeward, deepest a little forward of the middle and fading to nothing at
    // the mast, the leech, the boom and the gaff, and its head twists off to
    // leeward more than its foot, taking the gaff (and the ensign) with it.
    float bz = uGaff.x, tz = uGaff.y, pz = uGaff.z, gl = uGaff.w, bl = uGaff2.x, full = uGaff2.y;
    bool flag = z > pz + 1.5;
    float hs = clamp((min(z, pz) - bz) / max(1.0, pz - bz), 0.0, 1.0);    // 0 at the boom .. 1 at the peak
    twist = full * 0.07 * bl * pow(hs, 1.5) * clamp((flag ? gl : aft) / bl, 0.0, 1.0);
    if (!flag) {
      float chord = mix(bl, gl, hs);                                       // where the leech is at this height
      float u = clamp(aft / chord, 0.0, 1.0);
      float head = aft < gl ? mix(tz, pz, clamp(aft / gl, 0.0, 1.0)) : pz;
      float t = clamp((z - bz) / max(1.0, head - bz), 0.0, 1.0);          // 0 at the boom .. 1 at the gaff
      float belly = full * 0.11 * chord * sin(3.1416 * pow(u, 0.76)) * sin(3.1416 * t);
      // and ripples run aft through it, gently while she draws, hard when she luffs
      w = u * sin(t * 3.1416);
      float sp = 1.0 + 2.6 * fl;
      float p1 = 0.24 * aft + 0.15 * z - 2.6 * sp * T + uPhase;
      d = belly + twist + w * (0.35 + 2.4 * fl) * (sin(p1) + 0.4 * sin(0.5 * p1 + 1.7 * T));
      band = w * cos(p1) * (0.8 + 0.6 * fl);
      sh = band > 0.55 ? 1.0 : (band < -0.55 ? -1.0 : 0.0);
      return vec2(d, 0.0);
    }
  }
  // a flag (the pennant, or the ensign at the gaff's peak) streams and snaps
  float from = uRipple == 2 ? uReach : 0.0;
  float a = aft - from;
  w = clamp(a / 8.0, 0.0, 1.0);
  float p1 = 0.42 * a - 7.5 * T + uPhase;
  d = w * (1.1 + 0.9 * fl) * (sin(p1) + 0.35 * sin(1.9 * p1 + 1.3)) + twist;
  band = w * cos(p1);
  sh = band > 0.55 ? 1.0 : (band < -0.55 ? -1.0 : 0.0);
  return vec2(d, 0.0);
}

void main() {
  vec2 tex = vTex;
  float zw = float(vSlice) + uZBase;          // height in this object's slices
  // Nearer the camera is higher up, whatever the object: at one screen pixel,
  // a higher voxel is always in front (in the reflection, behind).
  float hgt = zw * uSpacing + uDepthLift;
  gl_FragDepth = uMirror == 1 ? 0.5 + hgt / 1024.0 : 0.5 - hgt / 1024.0;
  if (uGrid == 1) {
    // Find which of this object's art pixels the screen pixel is in, then
    // look up the slice texel at that art pixel's centre. The grid is
    // anchored to the object, so it glides with it instead of snapping.
    vec2 fa = vec2(gl_FragCoord.x, uTargetH - gl_FragCoord.y) / uPix;
    vec2 c = uCenter + (floor((fa - uCenter) / uCell) + 0.5) * uCell;
    vec2 rel = c - uCenter - vec2(0.0, -(zw * uSpacing + uLift)) - uShear * zw;
    rel.y /= uSquash;
    tex = vec2(rel.x * uRot.x + rel.y * uRot.y, -rel.x * uRot.y + rel.y * uRot.x) / uScale + vec2(uSizeI) * 0.5;
  }
  float sh;
  tex += clothShift(tex, float(vSlice), sh);
  if (tex.x < 0.0 || tex.y < 0.0 || tex.x >= float(uSizeI.x) || tex.y >= float(uSizeI.y)) discard;
  ivec2 p = clamp(ivec2(floor(tex)), ivec2(0), uSizeI - 1);
  ivec2 tc = ivec2((vSlice % uCols) * uSizeI.x + p.x, (vSlice / uCols) * uSizeI.y + p.y);
  vec4 c = texelFetch(uTex, tc, 0);
  if (c.a < 0.5) discard;
  if (uHasTags == 1) {
    vec2 tg = texelFetch(uTags, tc, 0).rg * 255.0;
    int kind = int(tg.x + 0.5);
    if (kind > 0 && kind <= 2 && uRipple == 0) {
      // the jibs stay on the hull: give them travelling bands of light instead
      float b = cos(0.33 * tex.y + 0.27 * float(vSlice) - (3.0 + 6.0 * uFlap) * uTime);
      sh = b > 0.6 ? 1.0 : (b < -0.6 ? -1.0 : 0.0);
    }
    if (kind == 6) {
      float cut = int(tg.y + 0.5) == 1 ? uMasts.x : (int(tg.y + 0.5) == 2 ? uMasts.y : uMasts.z);
      if (cut > 0.0 && float(vSlice) > cut) discard;            // gone by the board: only a stump is left
    } else if (kind == 5 || kind == 7) {
      if ((kind == 5 ? uAnchor.x : uAnchor.y) > 0.0) discard;   // let go: the game draws it, and its cable
    } else if (kind > 0) {
      if (uHoles > 0.0) {
        // shot holes, a few voxels across, that open up as the canvas is shot through
        ivec3 q = ivec3(p / 3, vSlice / 3);
        uint h = uint(q.x) * 73856093u ^ uint(q.y) * 19349663u ^ uint(q.z) * 83492791u;
        h = (h ^ (h >> 13)) * 1274126177u;
        if (float(h & 1023u) / 1023.0 < uHoles) discard;
      }
      float d = (kind == 1 || kind == 3) ? uDeploy.x : uDeploy.y;
      if (uRipple == 1) {
        // the sails on one mast are let fall one after another, not all at once
        float zs = float(vSlice);
        for (int i = 0; i < 3; i++) {
          vec2 s = uSails[i];
          if (s.x > s.y && zs >= s.y && zs <= s.x) d = clamp((d - 0.15 * float(i)) / 0.7, 0.0, 1.0);
        }
      }
      if (kind <= 2) {
        // A sail drops from its yard (or runs out along its spar): show the
        // cloth down to the deployed fraction, edged with a darker foot.
        float f = tg.y / 255.0;
        if (d < 0.002 || f > d + 0.001) discard;
        if (d < 0.998 && f > d - 0.045) c.rgb *= 0.84;
      } else {
        // the furled bundle shrinks row by row as the cloth is let fall
        int row = int(tg.y + 0.5);
        float gone = row == 0 ? 0.80 : (row == 1 ? 0.52 : 0.26);
        if (d >= gone) discard;
      }
    }
  }
  if (uMode != 0) { o = uMaskColor; return; }
  if (uTrueDepth == 1) {
    // Where this voxel's foot is on the screen: further down is nearer the
    // camera, and so is higher up, at the camera's pitch.
    vec2 l = (tex - vec2(uSizeI) * 0.5) * uScale;
    float gy = uCenter.y + (l.x * uRot.y + l.y * uRot.x) * uSquash + (uGrid == 1 ? uDepthLift : 0.0);
    float near = gy + uSquash * uSquash * hgt;
    gl_FragDepth = uMirror == 1 ? 0.5 - (gy - uSquash * uSquash * hgt) / 8192.0 : 0.5 - near / 8192.0;
  }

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
  if (uAO >= 0.0) k *= mix(0.74, 1.0, clamp(zw / max(uAO, 0.001), 0.0, 1.0));   // ao below 0: no darkening at the foot at all
  k *= 1.0 + 0.075 * sh;

  float glow = step(0.93, c.r) * step(0.8, c.g) * (1.0 - step(0.75, c.b));  // lantern and window yellow stays lit
  vec3 col = mix(c.rgb * k * tint, c.rgb * 1.08, glow);
  col += vec3(1.0, 0.62, 0.25) * uFlash * 0.35;
  o = vec4(col, uAlpha);
}`;

// ---------------------------------------------------------------------------
// Discs: foam blobs, smoke puffs, cannonballs. One instance per disc.
// ---------------------------------------------------------------------------
export const DISC_VS = `#version 300 es
precision highp float;
precision highp int;
layout(location=0) in vec2 aPos;
layout(location=1) in vec2 aCenter;
layout(location=2) in vec2 aRadius;
layout(location=3) in vec4 aColor;
uniform vec2 uRes;
uniform int uGrid;
out vec2 vLocal;
out vec4 vColor;
flat out vec2 vCenter;
flat out vec2 vRadius;
void main() {
  vLocal = aPos * 2.0 - 1.0;
  vec2 p = aCenter + vLocal * (aRadius + (uGrid == 1 ? 1.0 : 0.0));
  vec2 c = p / uRes * 2.0 - 1.0;
  gl_Position = vec4(c.x, -c.y, 0.0, 1.0);
  vColor = aColor;
  vCenter = aCenter;
  vRadius = aRadius;
}`;

export const DISC_FS = `#version 300 es
precision highp float;
precision highp int;
uniform int uGrid;
uniform float uPix;
uniform float uTargetH;
uniform int uCable;      // 1: rope, alpha carries its height so it goes behind or in front of the ship
uniform float uCell;     // grid cell in art px
in vec2 vLocal;
in vec4 vColor;
flat in vec2 vCenter;
flat in vec2 vRadius;
out vec4 o;
void main() {
  vec2 d = vLocal;
  if (uGrid == 1) {
    vec2 fa = vec2(gl_FragCoord.x, uTargetH - gl_FragCoord.y) / uPix;
    vec2 c = vCenter + (floor((fa - vCenter) / uCell) + 0.5) * uCell;
    d = (c - vCenter) / vRadius;
  }
  if (dot(d, d) > 1.0) discard;
  if (uCable == 1) {
    gl_FragDepth = 0.5 - vColor.a / 1024.0;   // the same depth the stacks write for this height
    o = vec4(vColor.rgb, 0.6);
  } else {
    gl_FragDepth = gl_FragCoord.z;
    o = vColor;
  }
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
uniform vec2 uSwell;      // the prevailing trade wind: the water is laid out and drifts along it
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

// Integer hashes (PCG): exact at any coordinate. The sea is tens of thousands of
// art px across, where the usual fract(sin(...)) hashes run out of float
// precision and turn blocky, striped or constant.
uvec2 pcg2d(uvec2 v) {
  v = v * 1664525u + 1013904223u;
  v.x += v.y * 1664525u; v.y += v.x * 1664525u;
  v ^= v >> 16u;
  v.x += v.y * 1664525u; v.y += v.x * 1664525u;
  v ^= v >> 16u;
  return v;
}
float hash(vec2 p) { return float(pcg2d(floatBitsToUint(p)).x) * (1.0 / 4294967296.0); }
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
  vec2 wp = vec2(dot(w, uSwell) - t * speed, dot(w, vec2(-uSwell.y, uSwell.x)));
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
  float swell = fbm(w * 0.0042 + uSwell * t * 0.012);
  float lvl = swell * 5.2 - 1.15 + (dth - 0.5) * 0.55;
  vec3 col = lvl < 0.7 ? DEEP0 : lvl < 1.45 ? DEEP1 : lvl < 2.2 ? MID : LIGHT;

  // ---- soft mottling so flat areas are never one colour
  float mot = vnoise(w * 0.05 + vec2(t * 0.06, -t * 0.04));
  if (mot + (dth - 0.5) * 0.25 > 0.78) col = mix(col, RIPPLE, 0.28);

  // ---- wind crests, two scales
  float c2 = wavelets(w + 31.0, t, vec2(13.0, 26.0), 3.0, 0.50, 9.0);
  float c1 = wavelets(w, t, vec2(24.0, 52.0), 5.0, 0.42, 0.0);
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
  float cloud = fbm((w + uSwell * t * 7.0) * 0.0021 + 40.0);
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

// ---------------------------------------------------------------------------
// Realistic water. Not pixel art and not sprite based: a wave height field
// evaluated per screen pixel at full resolution, shaded with sky reflection,
// sun glitter, light scattering through the crests, soft foam and see-through
// shallows. The sprite stacks are composited on top, still as crisp pixels.
// ---------------------------------------------------------------------------
export const WATER_FS = `#version 300 es
precision highp float;
precision highp int;
uniform vec2 uRes;       // art-pixel buffer size
uniform vec2 uCanvas;    // real canvas size
uniform float uScale;    // canvas pixels per art pixel
uniform vec2 uShake;
uniform vec2 uCam;
uniform vec2 uCamRot;
uniform float uSquash;
uniform float uTime;
uniform vec2 uSwell;      // the prevailing trade wind: the water is laid out and drifts along it
uniform vec2 uSun;       // horizontal direction to the sun
uniform int uDetail;     // swell octaves; lowered on slow machines
uniform sampler2D uMask;     // R shadow, G foam, B distance-to-land
uniform sampler2D uSprites;
uniform sampler2D uRefl;     // the stacks mirrored in the water
out vec4 o;

const float WAVE_SCALE = 0.05;    // world art px to wave space
const float WAVE_HEIGHT = 3.2;    // art px from trough to crest
const float LEAN = 0.88;          // how far a point one unit up shifts on the ground plane (cos/sin of the camera pitch)

// Integer hashes (PCG): exact at any coordinate. The sea is tens of thousands of
// art px across, where the usual fract(sin(...)) hashes run out of float
// precision and turn blocky, striped or constant.
uvec2 pcg2d(uvec2 v) {
  v = v * 1664525u + 1013904223u;
  v.x += v.y * 1664525u; v.y += v.x * 1664525u;
  v ^= v >> 16u;
  v.x += v.y * 1664525u; v.y += v.x * 1664525u;
  v ^= v >> 16u;
  return v;
}
float hash(vec2 p) { return float(pcg2d(floatBitsToUint(p)).x) * (1.0 / 4294967296.0); }
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x),
             mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
float fbm(vec2 p) {
  float a = 0.5, s = 0.0;
  for (int i = 0; i < 5; i++) { s += a * vnoise(p); p = p * 2.03 + 17.0; a *= 0.5; }
  return s;
}
// Gradient noise: smooth slopes, so lighting it never turns to grit.
vec2 hash2(vec2 p) { return vec2(pcg2d(floatBitsToUint(p))) * (2.0 / 4294967296.0) - 1.0; }
float gnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  return mix(mix(dot(hash2(i), f), dot(hash2(i + vec2(1, 0)), f - vec2(1, 0)), u.x),
             mix(dot(hash2(i + vec2(0, 1)), f - vec2(0, 1)), dot(hash2(i + vec2(1, 1)), f - vec2(1, 1)), u.x), u.y);
}

// The swell: a sum of sharp-crested waves from a spread of directions; each
// one drags the next sideways, which gives rolling, irregular water. 0..1.
float waves(vec2 p, int n) {
  float iter = 0.0, f = 1.0, tm = 1.3, wt = 1.0, sv = 0.0, sw = 0.0;
  for (int i = 0; i < n; i++) {
    vec2 d = normalize(vec2(sin(iter), cos(iter)) + uSwell * 0.6);
    float x = dot(d, p) * f - uTime * tm;
    float wv = exp(sin(x) - 1.0);
    float dx = -wv * cos(x);
    p += d * dx * wt * 0.38;
    sv += wv * wt; sw += wt;
    wt *= 0.82; f *= 1.18; tm *= 1.07; iter += 1232.399963;
  }
  return sv / sw;
}

// Wind ripples riding on the swell, stretched across the wind.
float ripples(vec2 p, float t, float fine) {
  vec2 a = vec2(dot(p, uSwell) * 1.7, dot(p, vec2(-uSwell.y, uSwell.x)));
  float r = gnoise(a * 0.30 - vec2(t * 0.55, 0.0));
  r += 0.50 * gnoise(a.yx * 0.62 + vec2(t * 0.25, -t * 0.60) + 7.3);
  r += 0.26 * fine * gnoise(a * 1.35 - vec2(t * 0.90, t * 0.30) + 3.1);
  return r;
}

vec3 skyColor(vec3 r, vec2 w) {
  float up = clamp(r.z, 0.0, 1.0);
  vec3 sky = mix(vec3(0.66, 0.82, 0.95), vec3(0.16, 0.42, 0.86), pow(up, 0.55));
  vec2 cp = (w + r.xy / max(r.z, 0.25) * 420.0) * 0.0016 + uSwell * uTime * 0.006;
  float cl = smoothstep(0.50, 0.78, fbm(cp));
  return mix(sky, vec3(1.0, 0.99, 0.97), cl * 0.75);
}

void main() {
  vec2 pa = vec2(gl_FragCoord.x, uCanvas.y - gl_FragCoord.y) / uScale - uShake;   // art px, y down
  vec2 r = vec2(pa.x - uRes.x * 0.5, (pa.y - uRes.y * 0.5) / uSquash);
  vec2 w = uCam + vec2(r.x * uCamRot.x - r.y * uCamRot.y, r.x * uCamRot.y + r.y * uCamRot.x);
  vec2 vh = vec2(-uCamRot.y, uCamRot.x);               // horizontal direction towards the camera
  float t = uTime;

  // Real seas are patchy: livelier in places, glassier in others.
  float calm = mix(0.50, 1.20, smoothstep(0.30, 0.70, fbm(w * 0.0045 + uSwell * t * 0.012 + 5.0)));

  // ---- find the point on the wave surface this pixel actually looks at.
  // Crests stand up towards the camera, so they hide the troughs behind them.
  vec2 q = w;
  int coarse = max(uDetail / 2 - 1, 4);
  for (int i = 0; i < 2; i++) q = w + vh * LEAN * WAVE_HEIGHT * calm * (waves(q * WAVE_SCALE, coarse) - 0.42);

  const float E = 0.6;
  float h  = waves(q * WAVE_SCALE, uDetail);
  float hx = waves((q + vec2(E, 0.0)) * WAVE_SCALE, uDetail);
  float hy = waves((q + vec2(0.0, E)) * WAVE_SCALE, uDetail);
  vec2 slope = vec2(hx - h, hy - h) / E * WAVE_HEIGHT * 1.6 * calm;

  const float E2 = 0.2;
  float fine = clamp((uScale - 2.0) / 3.0, 0.0, 1.0);  // the smallest ripples only when there are pixels to show them
  float r0 = ripples(q, t, fine);
  vec2 rs = vec2(ripples(q + vec2(E2, 0.0), t, fine) - r0, ripples(q + vec2(0.0, E2), t, fine) - r0) / E2 * 0.40 * (0.55 + 0.5 * calm);

  vec3 Nb = normalize(vec3(-slope, 1.0));              // the swell alone
  vec3 N = normalize(vec3(-(slope + rs), 1.0));        // swell and ripples

  // The view direction fans out a little across the screen, as from a real
  // camera, so the sun's glitter gathers into a path instead of covering everything.
  vec2 sc = (pa / uRes - 0.5) * 2.0;
  vec3 V = normalize(vec3(vh * 0.661 - uCamRot * sc.x * 0.30 - vh * sc.y * 0.22, 0.75 + sc.y * 0.08));
  vec3 L = normalize(vec3(uSun * 0.77, 0.64));
  vec3 R = reflect(-V, N);

  // ---- masks, sampled softly (they are drawn small)
  vec2 muv = vec2(pa.x / uRes.x, 1.0 - pa.y / uRes.y);
  vec2 tx = 1.0 / uRes;
  vec2 nscr = vec2(N.x * uCamRot.x + N.y * uCamRot.y, -(-N.x * uCamRot.y + N.y * uCamRot.x) * uSquash);  // normal in mask uv directions
  vec4 mk = texture(uMask, muv) * 0.4;
  float land = 0.0;
  for (int i = 0; i < 8; i++) {
    float a = float(i) * 0.7854;
    vec2 d = vec2(cos(a), sin(a));
    if ((i & 1) == 0) mk += texture(uMask, muv + d * tx * 1.3) * 0.15;
    land += texture(uMask, muv + d * tx * 5.0 + nscr * tx * 4.0).b;
  }
  land = land / 8.0 * 0.75 + texture(uMask, muv + nscr * tx * 4.0).b * 0.25;   // 0 open sea .. 1 at the shore
  float shadow = smoothstep(0.15, 0.75, mk.r);

  // ---- the body of the water: clear tropical green, with the seabed showing through
  vec2 bed = w + N.xy * 6.0;                                   // the bottom, wobbling with refraction
  float depth = fbm(bed * 0.0035 + 3.0);                       // broad deeper and shallower water
  float weed = smoothstep(0.52, 0.70, fbm(bed * 0.013 + 11.0)) * smoothstep(0.35, 0.60, vnoise(bed * 0.004 + 2.0));
  vec3 deep = mix(vec3(0.020, 0.360, 0.420), vec3(0.030, 0.560, 0.530), smoothstep(0.32, 0.68, depth));
  deep *= 1.0 - weed * 0.32;                                   // dark patches of weed and reef
  vec3 scatter = vec3(0.180, 0.800, 0.690);
  vec3 body = mix(deep, scatter, smoothstep(0.35, 1.0, h) * 0.18 * calm + max(dot(Nb.xy, L.xy), 0.0) * 0.22);
  body *= 1.0 + clamp(dot(N.xy, L.xy), -0.5, 0.5) * 0.30;      // the lit and shaded faces of each ripple
  float cloud = smoothstep(0.50, 0.72, fbm((w + uSwell * t * 7.0) * 0.0021 + 40.0));
  body *= 1.0 - cloud * 0.20;

  // ---- shallows: you can see the sand, with caustics rippling over it
  float sh = smoothstep(0.03, 0.88, land);
  vec2 cq = q * 0.11 + N.xy * 1.6;
  float ca = 1.0 - abs(2.0 * vnoise(cq + vec2(t * 0.35, t * 0.2)) - 1.0);
  float cb = 1.0 - abs(2.0 * vnoise(cq * 1.7 - vec2(t * 0.28, -t * 0.31) + 9.0) - 1.0);
  float caustic = pow(ca * cb, 3.0);
  vec3 lagoon = mix(vec3(0.090, 0.700, 0.640), vec3(0.640, 0.930, 0.800), smoothstep(0.40, 1.0, sh));
  lagoon += caustic * vec3(0.55, 0.60, 0.42) * sh * (1.0 - shadow * 0.7);
  body = mix(body, lagoon, sh * sh * (3.0 - 2.0 * sh) * 0.96);

  body *= 1.0 - shadow * 0.36;

  // ---- reflection: sky and clouds, plus the ships and land mirrored and wobbling
  float ndv = max(dot(N, V), 0.0);
  float fres = clamp(0.035 + 1.1 * pow(1.0 - ndv, 3.6), 0.0, 0.85);
  vec3 refl = skyColor(R, q);
  vec4 mir = texture(uRefl, muv + nscr * tx * 16.0);
  refl = mix(refl, mir.rgb * 0.85, mir.a * 0.85);
  vec3 col = mix(body, refl, fres * (1.0 - sh * 0.45));
  col = mix(col, mir.rgb * 0.8 + body * 0.2, mir.a * 0.10 * (1.0 - sh * 0.5));   // a faint mirror image even on flat water

  // ---- the sun on the water: a soft sheen on the faces turned towards it...
  float rl = max(dot(R, L), 0.0);
  float sheen = pow(rl, 90.0) * 0.50 + pow(rl, 16.0) * 0.09;
  // ...and separate sparkles: each tiny patch of water has its own tilt, and
  // flashes only for the moment it lines the sun up with the camera.
  vec2 gc = q * 1.3;
  vec2 gi = floor(gc), gf = fract(gc) - 0.5;
  vec2 rnd = hash2(gi);
  float ph = t * 0.9 + rnd.x * 20.0;
  vec2 tilt = vec2(cos(ph + rnd.y * 6.283), sin(ph * 1.13 + rnd.x * 6.283)) * 0.30 * (0.35 + 0.65 * abs(rnd.y));
  vec3 Ng = normalize(vec3(N.xy + tilt, N.z));
  float glint = pow(max(dot(reflect(-V, Ng), L), 0.0), 380.0) * smoothstep(0.40, 0.12, length(gf - rnd * 0.18));
  float spec = min(sheen + glint * 6.0, 1.6);
  col += vec3(1.0, 0.96, 0.86) * spec * (1.0 - shadow) * (1.0 - cloud * 0.6);

  // ---- foam: wakes and splashes, whitecaps on the tallest crests, surf at the shore
  float grain = fbm(q * 0.55 + vec2(t * 0.12, -t * 0.08));
  float fizz = vnoise(q * 2.3 - vec2(t * 0.2, t * 0.15));
  float lace = vnoise(q * 5.5 + vec2(t * 0.3, -t * 0.25));
  float wake = smoothstep(0.0, 0.34, mk.g * 1.5 - grain * 0.66 - fizz * 0.20 - lace * 0.10);
  col = mix(col, vec3(0.60, 0.93, 0.87), smoothstep(0.0, 0.30, mk.g) * 0.42 * (1.0 - shadow * 0.4));   // churned, aerated water lingers pale
  float cap = smoothstep(0.80, 0.93, h + (grain - 0.5) * 0.22) * smoothstep(0.40, 0.62, vnoise(q * 0.05 + t * 0.03)) * (1.0 - sh);
  float swash = 0.5 + 0.5 * sin(t * 0.9 + w.x * 0.03 + w.y * 0.04);
  float surf = smoothstep(0.915, 0.985, land + (grain - 0.5) * 0.10 + swash * 0.035);
  float lines = smoothstep(0.075, 0.02, abs(fract(land * 3.2 - t * 0.13 + grain * 0.30) - 0.5))
              * smoothstep(0.50, 0.70, land) * (1.0 - smoothstep(0.88, 0.95, land));
  surf = max(surf, lines * 0.45);
  float foam = clamp(max(max(wake, cap * 0.85), surf), 0.0, 1.0);
  vec3 foamCol = vec3(0.93, 0.97, 0.99) * (0.74 + 0.26 * clamp(dot(N, L) * 1.4, 0.0, 1.0)) * (1.0 - shadow * 0.30);
  col = mix(col, foamCol, foam * (0.80 + 0.20 * fizz));

  // ---- gentle vignette
  vec2 vq = pa / uRes - 0.5;
  col *= 1.0 - dot(vq, vq) * 0.38;

  // ---- sprite stacks on top, crisp, with an ink outline one of their own pixels wide.
  // Alpha tells the two apart: 1.0 for ordinary stacks, 0.93 for double-density ones.
  ivec2 lim = ivec2(uCanvas) - 1;
  ivec2 ip = ivec2(gl_FragCoord.xy) + ivec2(round(-uShake.x * uScale), round(uShake.y * uScale));
  if (ip.x >= 0 && ip.y >= 0 && ip.x <= lim.x && ip.y <= lim.y) {
    vec4 sp = texelFetch(uSprites, ip, 0);
    if (sp.a > 0.5) col = sp.rgb;
    else {
      int k = int(uScale + 0.5);
      int kh = max(1, int(uScale * 0.5 + 0.5));
      float a = step(0.9, texelFetch(uSprites, clamp(ip + ivec2(kh, 0), ivec2(0), lim), 0).a)
              + step(0.9, texelFetch(uSprites, clamp(ip + ivec2(-kh, 0), ivec2(0), lim), 0).a)
              + step(0.9, texelFetch(uSprites, clamp(ip + ivec2(0, kh), ivec2(0), lim), 0).a)
              + step(0.9, texelFetch(uSprites, clamp(ip + ivec2(0, -kh), ivec2(0), lim), 0).a)
              + step(0.965, texelFetch(uSprites, clamp(ip + ivec2(k, 0), ivec2(0), lim), 0).a)
              + step(0.965, texelFetch(uSprites, clamp(ip + ivec2(-k, 0), ivec2(0), lim), 0).a)
              + step(0.965, texelFetch(uSprites, clamp(ip + ivec2(0, k), ivec2(0), lim), 0).a)
              + step(0.965, texelFetch(uSprites, clamp(ip + ivec2(0, -k), ivec2(0), lim), 0).a);
      if (a > 0.5) col = mix(col, vec3(0.05, 0.07, 0.13), 0.78);
      else if (sp.a > 0.3) col = sp.rgb;                     // smoke and spray (drawn at lower alpha)
    }
  }
  o = vec4(col, 1.0);
}`;

// ---------------------------------------------------------------------------
// The land of the chart: coasts, beaches, jungle and hills, drawn from the
// distance field (R: 128 on the shore, 2 art px a step, below 128 inland).
// uMode 0 paints the land into the sprite layer; uMode 1 writes the shallows
// into the water mask's blue channel, as island footprints do.
// ---------------------------------------------------------------------------
export const LAND_FS = `#version 300 es
precision highp float;
precision highp int;
uniform sampler2D uChart;
uniform vec2 uChartSize;   // cells
uniform float uCell;       // art px per cell
uniform vec2 uOrigin;      // where the chart's corner lies in the world
uniform float uRough;      // how much to roughen the coast (1 for the Caribbean)
uniform vec2 uRes;         // art-pixel buffer size
uniform vec2 uCam;
uniform vec2 uCamRot;
uniform float uSquash;
uniform int uGrid;         // 1: drawing at the canvas's full resolution
uniform float uPix;        // canvas pixels per art pixel
uniform float uTargetH;
uniform vec2 uAnchor;      // where the world's art-pixel grid falls on the screen, so the land doesn't swim
uniform int uMode;
uniform int uBands;        // 1: shallows in four flat bands (pixel water)
uniform vec2 uSun;
uniform float uTime;
out vec4 o;

// Integer hashes (PCG): exact at any coordinate. The sea is tens of thousands of
// art px across, where the usual fract(sin(...)) hashes run out of float
// precision and turn blocky, striped or constant.
uvec2 pcg2d(uvec2 v) {
  v = v * 1664525u + 1013904223u;
  v.x += v.y * 1664525u; v.y += v.x * 1664525u;
  v ^= v >> 16u;
  v.x += v.y * 1664525u; v.y += v.x * 1664525u;
  v ^= v >> 16u;
  return v;
}
float hash(vec2 p) { return float(pcg2d(floatBitsToUint(p)).x) * (1.0 / 4294967296.0); }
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
float rawDist(vec2 w) {
  vec2 uv = ((w - uOrigin) / uCell + 0.5) / uChartSize;
  return (texture(uChart, uv).r * 255.0 - 128.0) * 2.0;
}
// the shore, roughened so it isn't the smooth curve of the distance field
float coast(vec2 w) {
  return rawDist(w) + ((fbm(w * 0.018) - 0.5) * 26.0 + (vnoise(w * 0.11) - 0.5) * 5.0) * uRough;
}
// a rough height for shading: rising inland, broken by noise into hills
float height(vec2 w, float e) {
  return clamp(e / 500.0, 0.0, 1.0) * (0.45 + 0.9 * fbm(w * 0.0045 + 3.0)) * 60.0 + fbm(w * 0.03) * 4.0;
}

const vec3 WET   = vec3(0.780, 0.700, 0.500);
const vec3 SAND  = vec3(0.930, 0.840, 0.600);
const vec3 SAND2 = vec3(0.860, 0.760, 0.520);
const vec3 SCRUB = vec3(0.560, 0.620, 0.300);
const vec3 GRASS = vec3(0.300, 0.560, 0.240);
const vec3 JUNG  = vec3(0.150, 0.420, 0.200);
const vec3 JUNG2 = vec3(0.090, 0.300, 0.160);
const vec3 HILL  = vec3(0.400, 0.440, 0.260);
const vec3 ROCK  = vec3(0.520, 0.480, 0.420);
const vec3 PALM  = vec3(0.110, 0.380, 0.150);

void main() {
  vec2 px;
  ivec2 ip;
  if (uGrid == 1) {
    vec2 fa = vec2(gl_FragCoord.x, uTargetH - gl_FragCoord.y) / uPix;
    px = floor(fa - uAnchor) + uAnchor + 0.5;
    ip = ivec2(floor(fa - uAnchor));
  } else {
    px = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y);
    ip = ivec2(gl_FragCoord.xy);
  }
  vec2 r = vec2(px.x - uRes.x * 0.5, (px.y - uRes.y * 0.5) / uSquash);
  vec2 w = uCam + vec2(r.x * uCamRot.x - r.y * uCamRot.y, r.x * uCamRot.y + r.y * uCamRot.x);

  float raw = rawDist(w);
  if (uMode == 1) {
    // the shallows reach out about 130 art px from the shore
    if (raw > 160.0) discard;
    float d = coast(w);
    float v;
    if (uBands == 1) v = d < 14.0 ? 1.0 : d < 40.0 ? 0.8 : d < 75.0 ? 0.55 : d < 120.0 ? 0.3 : 0.0;
    else v = clamp(1.0 - d / 130.0, 0.0, 1.0);
    o = vec4(0.0, 0.0, v, 1.0);
    return;
  }
  if (raw > 20.0) discard;
  float d = coast(w);
  if (d >= 0.0) discard;
  float e = -d;
  float dth = bayer(ip);

  vec3 col;
  if (e < 5.0) col = WET;
  else if (e < 16.0 + fbm(w * 0.05) * 10.0) col = (dth + vnoise(w * 0.3) * 0.5 > 0.9) ? SAND2 : SAND;
  else {
    // inland: scrub behind the beach, then grass and jungle, hills and bare rock far inland
    float lush = fbm(w * 0.006 + 9.0) + (dth - 0.5) * 0.12;
    col = lush < 0.42 ? SCRUB : lush < 0.52 ? GRASS : lush < 0.66 ? JUNG : JUNG2;
    if (e < 30.0 && dth > 0.6) col = mix(col, SCRUB, 0.5);
    float hgt = height(w, e);
    if (hgt > 44.0 + (dth - 0.5) * 4.0) col = HILL;
    if (hgt > 58.0 + (dth - 0.5) * 4.0) col = ROCK;
    // shade the slopes by the sun
    const float E = 3.0;
    float h0 = hgt, hx = height(w + vec2(E, 0.0), e), hy = height(w + vec2(0.0, E), e);
    float lit = dot(vec2(hx - h0, hy - h0) / E, -uSun) * 1.6;
    if (lit + (dth - 0.5) * 0.25 > 0.35) col *= 1.16;
    else if (lit + (dth - 0.5) * 0.25 < -0.35) col *= 0.78;
    // palms along the back of the beach, a dark crown with a lit edge
    vec2 cell = floor(w / 7.0);
    float hp = hash(cell + 3.7);
    if (e < 90.0 && hp > 0.78) {
      vec2 c = (cell + 0.5 + (vec2(hash(cell + 1.1), hash(cell + 2.3)) - 0.5) * 0.4) * 7.0;
      vec2 dd = w - c;
      float rr = dot(dd, dd);
      if (rr < 6.5) col = dot(dd, uSun) > 0.8 ? PALM * 1.45 : PALM;
    }
  }
  o = vec4(col, 0.6);   // drawn like a sprite, but not inked like one
}`;
