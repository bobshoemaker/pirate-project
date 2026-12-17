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
uniform float uShadeBase;  // slices of footing under its floor (a piece ashore): its shadow starts above them
uniform float uShadeLift;  // how high the ground it stands on lies, art px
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
  if (uMode == 1) p += uShadow * max(z - uShadeBase, 0.0) - vec2(0.0, uShadeLift);   // thrown from its floor, onto the ground it stands on
  else if (uMode == 0) p += (vec2(0.0, -(z * uSpacing + uLift)) + uShear * z) * (uMirror == 1 ? -1.0 : 1.0);
  vec2 c = p / uRes * 2.0 - 1.0;
  gl_Position = vec4(c.x, -c.y, 0.0, 1.0);
  vTex = aPos * uSize;
  vSlice = slice;
}`;

/**
 * What her fittings change on her (src/client/fitlook.js), for a stack shader: the voxels her art tags
 * (tools/build_assets.py) recolored, 8 her bottom, 9 her side's planking, 10 a gun's barrel (g: 1 at the muzzle to 11
 * at the breech, 12 the knob), 12 a gun's carriage (g: 2 to 7 inboard from her side, + 10 its bed, + 20 the step
 * under the breech), the cloth of her sails (1 to 4), and in a stack drawn for a fitting what is untagged (0) by the
 * parts in it. fitLook() changes c, or says to leave the voxel
 * out (false: a short gun stands no further out than her side). p is the texel in its slice (x across, y along her).
 * With every uniform as PLAIN has it she is left as drawn. Shared by STACK_FS and the inventory's portrait.
 */
export const LOOK_GLSL = `
uniform vec4 uLookGun;     // rgb the barrels' metal (all 0: as drawn), a how many of a barrel's 11 voxels show, from the breech
uniform vec3 uLookCloth;   // her sails' cloth, a multiplier
uniform vec4 uLookBottom;  // rgb what covers her bottom, a how much
uniform vec3 uLookSide;    // x an iron band every this many voxels along her (0 none), y her planking's shade, z a band's width
uniform vec4 uLookMark;    // x gunlocks: brass at each gun's breech; y quick-setting sails: a red band across them; z brass iron bands
uniform vec4 uLookParts;   // the parts in her battery, by their marks (src/client/fitlook.js): x brass at each muzzle, y a
                           // copper band round the barrel, z rope at the rear of each carriage, w pale pine carriages
uniform vec3 uLookFit;     // the parts in the fitting this stack draws, by their marks: x brass studs on its iron, y flecks
                           // of tallow or pitch, z its timber pale pine
bool fitLook(int kind, float g, ivec2 p, inout vec3 c) {
  float lum = dot(c, vec3(0.3, 0.59, 0.11));
  if (kind == 10) {
    if (g < 11.5 - uLookGun.a) return false;
    if (uLookGun.r + uLookGun.g + uLookGun.b > 0.0) c = uLookGun.rgb * clamp(lum / 0.18, 0.6, 1.5);
    if (uLookMark.x > 0.5 && g > 9.5) c = vec3(0.9, 0.7, 0.28) * clamp(lum / 0.2, 0.8, 1.4);
    if (uLookParts.x > 0.5 && g < 1.5) c = vec3(0.95, 0.76, 0.32) * clamp(lum / 0.2, 0.85, 1.4);
    if (uLookParts.y > 0.5 && abs(g - 7.0) < 0.5) c = vec3(0.8, 0.43, 0.2) * clamp(lum / 0.2, 0.85, 1.4);
  } else if (kind == 12) {
    float k = mod(g, 10.0);
    bool truck = g < 10.0 && (abs(k - 2.0) < 0.5 || abs(k - 6.0) < 0.5);
    if (uLookParts.w > 0.5 && !truck) c = vec3(0.84, 0.68, 0.43) * clamp(lum / 0.3, 0.75, 1.2);
    if (uLookParts.z > 0.5 && k > 6.5) c = vec3(0.7, 0.56, 0.36) * clamp(lum / 0.3, 0.75, 1.2);
  } else if (kind == 0 && uLookFit.x + uLookFit.y + uLookFit.z > 0.0) {
    float sat = max(c.r, max(c.g, c.b)) - min(c.r, min(c.g, c.b));
    if (uLookFit.z > 0.5 && c.r > c.g && c.g > c.b && c.r - c.b > 0.1 && lum < 0.7) c = mix(c, vec3(0.79, 0.64, 0.42), 0.5);
    if (uLookFit.x > 0.5 && lum < 0.32 && sat < 0.1 && (p.x + p.y) % 2 == 0) c = vec3(0.92, 0.74, 0.3) * clamp(lum / 0.2, 0.9, 1.4);
    if (uLookFit.y > 0.5 && (p.x * 7 + p.y * 13) % 11 == 0) c = vec3(0.93, 0.89, 0.76);
  } else if (kind >= 1 && kind <= 4) {
    c = min(c * uLookCloth, vec3(1.0));
    if (uLookMark.y > 0.5 && kind <= 2 && g > 34.0 && g < 72.0) c = vec3(0.72, 0.16, 0.12) * clamp(lum / 0.75, 0.7, 1.2);
  } else if (kind == 8) {
    c = mix(c, uLookBottom.rgb * clamp(lum / 0.15, 0.7, 1.4), uLookBottom.a);
  } else if (kind == 9) {
    c *= uLookSide.y;
    if (uLookSide.x > 0.0 && mod(float(p.y), uLookSide.x) < uLookSide.z) c = (uLookMark.z > 0.5 ? vec3(0.86, 0.68, 0.3) : vec3(0.17, 0.18, 0.21)) * clamp(lum / 0.2, 0.8, 1.3);
  }
  return true;
}`;

/**
 * Cloth in the wind, for a stack shader: where to read a slice's texel from so ripples run through its sails and its flag.
 * Shared by the game's stack shader (STACK_FS) and the inventory's portrait (src/client/shipstack.js). It needs uSizeI, the
 * slice's size in texels, declared before it.
 */
export const CLOTH_GLSL = `
uniform float uTime;
uniform int uRipple;      // cloth motion: 0 none, 1 square sails, 2 fore-and-aft sail, 3 flag
uniform vec2 uSails[3];   // square sails: head and foot slice of each
uniform float uReach;     // texels aft of the mast a fore-and-aft sail runs before its flag starts
uniform vec4 uGaff;       // fore-and-aft sail: boom, throat and peak slices, and the gaff's reach aft of the mast (texels)
uniform vec4 uGaff2;      // the boom's reach aft of the mast (a lateen's foot, to its clew), how full she draws (+ bellies
                          // to -x, - to +x), how far forward of the mast a lateen's tack is (0 for a gaff sail), and
                          // how much a lateen's yard bows up in its middle (slices)
uniform float uFlap;      // 0 drawing, 1 luffing and slatting about
uniform float uPhase;     // so the masts do not all ripple in step
uniform vec4 uJib[2];     // her headsails, which stay on the hull: each one's clew and tack along her (texels), and its clew's
uniform vec2 uJibTack;    // and head's heights (slices); and each one's tack's height. A jib of no length is none
uniform float uJibFull;   // how full they draw (+ bellies to -x, - to +x); 0 leaves them flat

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
    // A lateen's cloth runs on forward of the mast under its yard, to its tack
    // (lead): it bellies from there, and its head follows the yard down. It is
    // loose-footed and big, so it draws deeper, breathes with the gusts (a slow
    // swell of fullness running aft through it) and ripples more.
    float bz = uGaff.x, tz = uGaff.y, pz = uGaff.z, gl = uGaff.w, bl = uGaff2.x, full = uGaff2.y, lead = uGaff2.z, bow = uGaff2.w;
    bool lat = lead > 0.0;
    bool flag = z > pz + 1.5;
    float hs = clamp((min(z, pz) - bz) / max(1.0, pz - bz), 0.0, 1.0);    // 0 at the boom .. 1 at the peak
    twist = full * 0.07 * bl * pow(hs, 1.5) * clamp((flag ? gl : aft) / bl, 0.0, 1.0);
    if (!flag) {
      float chord = mix(bl, gl, hs);                                       // where the leech is at this height
      float u = clamp((aft + lead) / (chord + lead), 0.0, 1.0);
      float head = lat ? min(pz, tz + (pz - tz) * (aft - 3.0) / max(1.0, gl - 4.0) + bow * sin(3.1416 * clamp((aft + lead) / (gl + lead), 0.0, 1.0)))
                       : (aft < gl ? mix(tz, pz, clamp(aft / gl, 0.0, 1.0)) : pz);
      float t = clamp((z - bz) / max(1.0, head - bz), 0.0, 1.0);          // 0 at the boom .. 1 at the gaff
      float belly = full * (lat ? 0.16 : 0.11) * chord * sin(3.1416 * pow(u, 0.76)) * sin(3.1416 * t);
      if (lat) belly *= 1.0 + 0.22 * sin(1.2 * T - 0.04 * (aft + lead) + uPhase) * (1.0 - 0.6 * fl);   // breathing with the gusts
      // and ripples run aft through it, gently while she draws, hard when she luffs
      w = u * sin(t * 3.1416);
      float sp = 1.0 + 2.6 * fl;
      float p1 = 0.24 * aft + 0.15 * z - 2.6 * sp * T + uPhase;
      d = belly + twist + w * ((lat ? 0.6 : 0.35) + 2.4 * fl) * (sin(p1) + 0.4 * sin(0.5 * p1 + 1.7 * T));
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
`;

/**
 * Her headsails (the jibs and staysails) are part of the hull's stack, so they cannot turn or be shifted as a whole the
 * way a rig is. jibShift gives how far across to read a hull texel from so they belly out to leeward like her other
 * canvas, breathe with the gusts and ripple: 0 off them. Read the texel there only if it is a jib's (kind 1 or 2); a
 * jib's texel where the shifted read finds none has moved away, so nothing shows there. Each jib is a triangle, its luff
 * on its stay (where it stays put), its leech up from the clew and its foot along to the tack; where two overlap, the
 * one built later is the one in the art, so its shape is the one used. Needs CLOTH_GLSL.
 */
export const JIB_GLSL = `
float jibShift(vec2 tex, float z, out float sh) {
  sh = 0.0;
  if (uJibFull == 0.0) return 0.0;
  float d = 0.0;
  for (int i = 0; i < 2; i++) {
    vec4 j = uJib[i];
    float foot = j.y - j.x;
    if (foot <= 0.0) continue;
    float s = (tex.y - j.x) / foot;                        // 0 at the clew .. 1 at the tack
    if (s < -0.02 || s > 1.0) continue;
    s = clamp(s, 0.0, 1.0);
    float zl = mix(j.z, uJibTack[i], s), zh = mix(j.w, uJibTack[i], s);
    if (z < zl - 1.0 || z > zh + 1.0) continue;
    float v = clamp((z - zl) / max(1.0, zh - zl), 0.0, 1.0);   // 0 at the foot .. 1 at the stay
    float c = (1.0 - s) * (1.0 - v);                       // nearness to the clew: 0 all along the stay, 1 at the clew
    float w = sin(3.1416 * pow(c, 0.75));                  // deepest a little in from the clew, nothing at the stay or the clew
    float T = uTime, fl = uFlap, along = j.y - tex.y;      // texels aft of the tack
    float belly = uJibFull * 0.06 * (foot + j.w - j.z) * w;
    belly *= 1.0 + 0.22 * sin(1.2 * T - 0.04 * along + uPhase + float(i)) * (1.0 - 0.6 * fl);   // breathing with the gusts
    float sp = 1.0 + 2.6 * fl;
    float p1 = 0.24 * along + 0.15 * z - 2.6 * sp * T + uPhase + 1.3 * float(i);
    d = belly + w * (0.6 + 2.4 * fl) * (sin(p1) + 0.4 * sin(0.5 * p1 + 1.7 * T));
    float band = w * cos(p1) * (0.8 + 0.6 * fl);
    sh = band > 0.55 ? 1.0 : (band < -0.55 ? -1.0 : 0.0);
  }
  return d;
}
`;

/** The uniforms JIB_GLSL takes for a hull's `jibs` (from the manifest: clew and tack along her, clew, head and tack heights). */
export function jibUniforms(jibs) {
  const jib = new Float32Array(8), jibTack = new Float32Array(2);
  (jibs || []).slice(0, 2).forEach((j, i) => { jib.set(j.slice(0, 4), i * 4); jibTack[i] = j[4]; });
  return { jib, jibTack, jibs: !!(jibs && jibs.length) };
}

export const STACK_FS = `#version 300 es
precision highp float;
precision highp int;
uniform sampler2D uTex;
uniform sampler2D uNrm;  // matching strip of normals: x across, y towards the nose, z up
uniform sampler2D uTags; // animated parts: R kind (1/2 sail of group A/B, 3/4 furled), G position along it; and what fittings change (LOOK_GLSL)
uniform int uHasTags;
uniform vec2 uDeploy;    // how far sail groups A and B are set, 0 furled .. 1 set
uniform vec2 uAnchor;    // starboard, port: 1 when that anchor is off its cathead (let go or lost)
uniform float uFade;     // 1 in plain sight; less as she comes out of the mist or goes into it (src/sim/sight.js)
uniform vec3 uShade;     // what is left of her color in the shadow she stands in (a person in the cove): 1 in the sun
uniform int uOars;       // 1: her oars (kind 11) are drawn by the game, pulling (src/client/view.js oarPoints)
uniform float uHoles;    // share of the canvas shot away
uniform vec2 uWear;      // her hull: x how shot up (0 sound to 1 sinking), y how much of her is burned black
uniform vec3 uMasts;     // fore, main, mizzen: 0 standing, else the slice it was shot away above
uniform ivec2 uSizeI;
uniform int uCount;
uniform int uMode;
uniform int uSolid;      // 1: just its shape, in uMaskColor, where it is drawn (for an outline round it)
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
in vec2 vTex;
flat in int vSlice;
layout(location=0) out vec4 o;
layout(location=1) out vec4 oSee;   // how see-through she is here: 0 solid, toward 1 as she fades into the mist
${CLOTH_GLSL}
${JIB_GLSL}
${LOOK_GLSL}
// What a fight leaves on her hull and upperworks (kind 0 the untagged timber, 8 her bottom, 9 her side's planking):
// black where she has burned, in ragged patches that spread as more of her chars; and shot holes with raw torn wood
// beside them, more of them as her hull goes, thickest along her sides. Each is fixed to her own voxels, so a mark
// stays where it is as she turns.
float wearHash(ivec3 q) {
  uint h = uint(q.x) * 73856093u ^ uint(q.y) * 19349663u ^ uint(q.z) * 83492791u;
  h = (h ^ (h >> 13)) * 1274126177u;
  return float((h ^ (h >> 16)) & 1023u) / 1023.0;
}
float wearNoise(vec3 v) {
  ivec3 i = ivec3(floor(v));
  vec3 f = fract(v);
  f = f * f * (3.0 - 2.0 * f);
  float a = mix(mix(wearHash(i), wearHash(i + ivec3(1, 0, 0)), f.x), mix(wearHash(i + ivec3(0, 1, 0)), wearHash(i + ivec3(1, 1, 0)), f.x), f.y);
  float b = mix(mix(wearHash(i + ivec3(0, 0, 1)), wearHash(i + ivec3(1, 0, 1)), f.x), mix(wearHash(i + ivec3(0, 1, 1)), wearHash(i + ivec3(1, 1, 1)), f.x), f.y);
  return mix(a, b, f.z);
}
bool jibAt(vec2 tex) {                         // a headsail's texel in this slice, there
  if (tex.x < 0.0 || tex.y < 0.0 || tex.x >= float(uSizeI.x) || tex.y >= float(uSizeI.y)) return false;
  ivec2 p = ivec2(floor(tex));
  int k = int(texelFetch(uTags, ivec2((vSlice % uCols) * uSizeI.x + p.x, (vSlice / uCols) * uSizeI.y + p.y), 0).r * 255.0 + 0.5);
  return k == 1 || k == 2;
}
vec3 wear(int kind, ivec2 p, int z, vec3 col) {
  if (uWear.x > 0.0) {
    float h = wearHash(ivec3(p / 3, z / 3) + 11);
    float k = uWear.x * (kind == 0 ? 0.10 : 0.22);
    if (h < k) col *= kind == 0 ? 0.42 : 0.24;                               // a shot hole
    else if (h < k * 1.8) col = kind == 0 ? col * 0.76                       // her decks and rails gouged and scuffed
      : mix(col, vec3(0.92, 0.78, 0.54), 0.72);                              // raw wood where a ball tore along her side
  }
  if (uWear.y > 0.0) {
    float n = wearNoise(vec3(vec2(p) / 10.0, float(z) / 8.0) + 3.7) + (wearHash(ivec3(p, z) + 5) - 0.5) * 0.10;
    float edge = mix(0.18, 0.80, pow(uWear.y, 1.2));
    if (n < edge) col = mix(col, vec3(0.085, 0.075, 0.08), 0.84);            // burned black
    else if (n < edge + 0.05) col *= vec3(0.58, 0.52, 0.50);                 // singed at its edge
  }
  return col;
}
void main() {
  oSee = vec4(1.0 - uFade);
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
  float jsh = 0.0;
  if (uRipple == 0 && uHasTags == 1) {
    // her headsails belly out to leeward (JIB_GLSL): a jib's texel is read from across, and the hull's stay put
    float dj = jibShift(tex, float(vSlice), jsh);
    if (abs(dj) >= 0.5) {
      if (jibAt(tex + vec2(dj, 0.0))) tex.x += dj;
      else if (jibAt(tex)) discard;
    }
  }
  if (tex.x < 0.0 || tex.y < 0.0 || tex.x >= float(uSizeI.x) || tex.y >= float(uSizeI.y)) discard;
  ivec2 p = clamp(ivec2(floor(tex)), ivec2(0), uSizeI - 1);
  ivec2 tc = ivec2((vSlice % uCols) * uSizeI.x + p.x, (vSlice / uCols) * uSizeI.y + p.y);
  vec4 c = texelFetch(uTex, tc, 0);
  if (c.a < 0.5) discard;
  if (uHasTags == 0 && uLookFit.x + uLookFit.y + uLookFit.z > 0.0) {
    vec3 d = c.rgb;                                // a fitting's stack has no tags: the parts in it shade the whole of it
    fitLook(0, 0.0, p, d);
    c.rgb = d;
  }
  if (uHasTags == 1) {
    vec2 tg = texelFetch(uTags, tc, 0).rg * 255.0;
    int kind = int(tg.x + 0.5);
    vec3 dressed = c.rgb;
    if (!fitLook(kind, tg.y, p, dressed)) discard;   // what her fittings change on her
    c.rgb = dressed;
    if ((kind == 0 || kind == 8 || kind == 9) && uWear.x + uWear.y > 0.0) c.rgb = wear(kind, p, vSlice, c.rgb);
    if (kind > 0 && kind <= 2 && uRipple == 0) {
      // the jibs' bands of light run with their ripples; with no wind to fill them, travelling bands of light instead
      float b = cos(0.33 * tex.y + 0.27 * float(vSlice) - (3.0 + 6.0 * uFlap) * uTime);
      sh = uJibFull != 0.0 ? jsh : (b > 0.6 ? 1.0 : (b < -0.6 ? -1.0 : 0.0));
    }
    if (kind == 6) {
      float cut = int(tg.y + 0.5) == 1 ? uMasts.x : (int(tg.y + 0.5) == 2 ? uMasts.y : uMasts.z);
      if (cut > 0.0 && float(vSlice) > cut) discard;            // gone by the board: only a stump is left
    } else if (kind == 5 || kind == 7) {
      if ((kind == 5 ? uAnchor.x : uAnchor.y) > 0.0) discard;   // let go: the game draws it, and its cable
    } else if (kind == 11) {
      if (uOars == 1) discard;
    } else if (kind > 0 && kind <= 4) {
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
        float panel = (uRipple==1 ? tex.x : tex.y);
        float curve = sin(3.14159*f);
        float seam = mod(floor(panel), 8.0);
        c.rgb *= mix(vec3(0.82,0.85,0.94),vec3(1.07,1.05,1.0),smoothstep(0.02,0.82,curve));
        if(seam < 1.0) c.rgb *= 0.94;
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
  if (uMode != 0 || uSolid == 1) { o = uMode == 1 && uSolid == 0 ? uMaskColor * uFade : uMaskColor; return; }   // her shadow fades with her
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
  if (d > 0.86)       { k = 1.19; tint = vec3(1.04, 1.02, 0.95); }
  else if (d > 0.50)  { k = 1.05; }
  else if (d > 0.12)  { k = 0.95; }
  else if (d > -0.25) { k = 0.85; tint = vec3(0.95, 0.96, 1.04); }
  else                { k = 0.65; tint = vec3(0.82, 0.92, 1.13); }
  if (uAO >= 0.0) k *= mix(0.74, 1.0, clamp(zw / max(uAO, 0.001), 0.0, 1.0));   // ao below 0: no darkening at the foot at all
  k *= 1.0 + 0.075 * sh;

  float glow = step(0.93, c.r) * step(0.8, c.g) * (1.0 - step(0.75, c.b));  // lantern and window yellow stays lit
  vec3 col = mix(c.rgb * k * tint * uShade, c.rgb * 1.08, glow);
  if(uHasTags==1 && uRipple==0 && c.r>c.b*1.22) {
     col = mix(vec3(dot(col,vec3(.3,.6,.1))),col,1.14)*vec3(1.04,1.015,0.98);
  }
  col += vec3(1.0, 0.62, 0.25) * uFlash * 0.35;
  col = mix(col, vec3(0.78, 0.84, 0.86), (1.0 - uFade) * 0.45);   // paled by the mist she is in
  o = vec4(col, uMirror == 1 ? uAlpha * uFade : uAlpha);   // her reflection fades with her (the water weighs it by alpha)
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

// A puff of smoke (a gun's, a fire's): a round of flat color on the art-pixel grid with a lit cap on its sunward
// side, as solid as its alpha says. Drawn with DISC_VS into the smoke's own layer (the renderer's _smoke), so a puff
// thins away see-through as it ages instead of shrinking.
export const PUFF_FS = `#version 300 es
precision highp float;
precision highp int;
uniform float uPix;
uniform float uTargetH;
uniform float uCell;     // grid cell in art px
in vec2 vLocal;
in vec4 vColor;          // r: its tone, 0 fresh and pale to 3 old and gray; a: how solid
flat in vec2 vCenter;
flat in vec2 vRadius;
out vec4 o;
const vec3 TONE[4] = vec3[4](vec3(0.97, 0.95, 0.9), vec3(0.86, 0.84, 0.8), vec3(0.7, 0.69, 0.68), vec3(0.55, 0.55, 0.57));
void main() {
  vec2 fa = vec2(gl_FragCoord.x, uTargetH - gl_FragCoord.y) / uPix;
  vec2 c = vCenter + (floor((fa - vCenter) / uCell) + 0.5) * uCell;
  vec2 d = (c - vCenter) / vRadius;
  if (dot(d, d) > 1.0) discard;
  int k = clamp(int(vColor.r + 0.5), 0, 3);
  vec3 col = TONE[k];
  vec2 e = (d - vec2(-0.28, -0.3)) / 0.62;
  if (vRadius.x > 1.6 && dot(e, e) <= 1.0) col = min(TONE[max(k - 1, 0)] * 1.03, vec3(1.0));   // the lit cap
  o = vec4(col, vColor.a);
}`;

// ---------------------------------------------------------------------------
// Debris: planks, broken timbers and splinters as real boxes, tumbling in 3D.
// Each is a quad over where it can fall on the screen; the fragment shader
// casts the camera's ray through the middle of each art-pixel cell into the
// box, so it comes out crisp pixel art at any angle, lit in the same steps as
// the sprite stacks.
// ---------------------------------------------------------------------------
export const BOX_VS = `#version 300 es
precision highp float;
layout(location=0) in vec2 aPos;
layout(location=1) in vec4 aA;      // screen x, y (art px), world height, nearness of the centre
layout(location=2) in vec4 aB;      // half sizes along its own axes, and a seed for the grain
layout(location=3) in vec3 aR0;     // its rotation, by rows: world = R * local
layout(location=4) in vec3 aR1;
layout(location=5) in vec3 aR2;
layout(location=6) in vec4 aC;      // colour, and 1 to cut it off at the waterline
uniform vec2 uRes;
uniform float uSquash;
flat out vec4 vA;
flat out vec4 vB;
flat out mat3 vRt;
flat out vec4 vC;
void main() {
  float rad = length(aB.xyz);
  vec2 ext = vec2(rad, rad * (uSquash + 1.0)) + 1.0;
  vec2 p = aA.xy + (aPos * 2.0 - 1.0) * ext;
  vec2 c = p / uRes * 2.0 - 1.0;
  gl_Position = vec4(c.x, -c.y, 0.0, 1.0);
  vA = aA; vB = aB; vC = aC;
  vRt = mat3(aR0, aR1, aR2);        // columns are R's rows: this is R transposed, world to local
}`;

export const BOX_FS = `#version 300 es
precision highp float;
uniform float uPix;
uniform float uTargetH;
uniform float uCell;       // art px per cell: 0.5, the ships' double density
uniform float uSquash;
uniform vec2 uCam;         // the camera's turn: cos, sin
uniform vec2 uSun;         // horizontal direction towards the sun
uniform int uDepthMode;    // 0: by nearness to the camera (in the air); 1: by height, like the stacks (afloat, under the ships)
flat in vec4 vA;
flat in vec4 vB;
flat in mat3 vRt;
flat in vec4 vC;
out vec4 o;
vec3 toWorld(vec3 a) { return vec3(a.x * uCam.x - a.y * uCam.y, a.x * uCam.y + a.y * uCam.x, a.z); }
float hash(vec3 q) {
  uvec3 u = uvec3(ivec3(floor(q)) + 4096);
  uint h = u.x * 73856093u ^ u.y * 19349663u ^ u.z * 83492791u;
  h = (h ^ (h >> 13)) * 1274126177u;
  return float(h & 1023u) / 1023.0;
}
void main() {
  vec2 fa = vec2(gl_FragCoord.x, uTargetH - gl_FragCoord.y) / uPix;
  vec2 q = (floor((fa - vA.xy) / uCell) + 0.5) * uCell;
  // the line of sight through this cell, from high above, in screen-aligned ground axes (u across, v down the screen, z up)
  const float ZT = 60.0;
  vec3 P0 = vec3(q.x, (q.y + ZT) / uSquash, ZT);
  vec3 D = vec3(0.0, -1.0 / uSquash, -1.0);
  vec3 p = vRt * toWorld(P0), d = vRt * toWorld(D);
  vec3 h = vB.xyz;
  vec3 inv = 1.0 / mix(d, vec3(1e-6), lessThan(abs(d), vec3(1e-6)));
  vec3 t1 = (-h - p) * inv, t2 = (h - p) * inv;
  vec3 tn3 = min(t1, t2), tf3 = max(t1, t2);
  float tn = max(max(tn3.x, tn3.y), tn3.z), tf = min(min(tf3.x, tf3.y), tf3.z);
  if (tn > tf || tf < 0.0) discard;
  // the face it enters by
  vec3 nl = tn == tn3.x ? vec3(-sign(d.x), 0.0, 0.0) : (tn == tn3.y ? vec3(0.0, -sign(d.y), 0.0) : vec3(0.0, 0.0, -sign(d.z)));
  vec3 hit = p + d * tn;
  float zw = vA.z + ZT - tn;                       // its height above the sea there
  if (vC.a > 0.5 && zw < -0.05) discard;           // under the water
  if (uDepthMode == 1) gl_FragDepth = 0.5 - max(zw, 0.0) / 1024.0;
  else gl_FragDepth = clamp(0.5 - (vA.w + (P0.y + D.y * tn) / uSquash + zw - vA.z) / 8192.0, 0.0, 1.0);

  // lit in a few flat steps, warm light and cool shade, as the stacks are
  vec3 n = transpose(vRt) * nl;
  float dl = dot(n, vec3(uSun * 0.66, 0.75));
  float k; vec3 tint = vec3(1.0);
  if (dl > 0.86)       { k = 1.14; tint = vec3(1.04, 1.02, 0.95); }
  else if (dl > 0.50)  { k = 1.05; }
  else if (dl > 0.12)  { k = 0.95; }
  else if (dl > -0.25) { k = 0.85; tint = vec3(0.95, 0.96, 1.04); }
  else                 { k = 0.75; tint = vec3(0.91, 0.93, 1.07); }
  // the grain runs along it, and the broken ends and edges are darker
  float g = hash(vec3(hit.x * 0.9, hit.y * 2.5, hit.z * 2.5) + vB.w * 17.0);
  k *= 0.94 + 0.1 * g;
  vec3 e = h - abs(hit);
  vec3 a = abs(nl);
  float edge = min(a.x > 0.5 ? 9.0 : (h.x > 0.6 ? e.x : 9.0), min(a.y > 0.5 ? 9.0 : (h.y > 0.6 ? e.y : 9.0), a.z > 0.5 ? 9.0 : (h.z > 0.6 ? e.z : 9.0)));
  if (edge < uCell * 0.7) k *= 0.8;
  if (a.x > 0.5 && h.x > h.y * 1.8) k *= 0.82;     // the splintered end grain of a plank
  o = vec4(vC.rgb * k * tint, 1.0);
}`;

// ---------------------------------------------------------------------------
// Water in the air: drops drawn as little lit beads trailing a streak along
// their flight (the streak thinned by an ordered dither, as in hand-made pixel
// art), and white water and mist as solid shaded puffs that shrink away, as
// the gun smoke does. All in half-art-pixel cells.
//
// The bank of smoke from a ship's smoke pots is drawn here too (kind 2): each
// puff a billow with a lumpy outline, lit in four flat tones on its sunward
// lumps and dark in its hollows, dirty brown-gray where it boils off the pots
// and paling as it rolls away, then thinning by the same ordered dither from
// its rim inward till it is a few wisps and gone.
// ---------------------------------------------------------------------------
export const SPRAY_VS = `#version 300 es
precision highp float;
layout(location=0) in vec2 aPos;
layout(location=1) in vec4 aA;      // head x, y (art px), streak back to the tail (art px); smoke: how dirty it is, and unused
layout(location=2) in vec4 aB;      // radius, opacity (smoke: how thick, 3 solid .. 0 gone), kind (0 drop, 1 mist, 2 smoke, 3 column), seed
uniform vec2 uRes;
flat out vec4 vA;
flat out vec4 vB;
void main() {
  vec2 back = aB.z > 1.5 && aB.z < 2.5 ? vec2(0.0) : aA.zw;
  vec2 lo = min(aA.xy, aA.xy - back) - aB.x - 1.0, hi = max(aA.xy, aA.xy - back) + aB.x + 1.0;
  vec2 p = mix(lo, hi, aPos);
  vec2 c = p / uRes * 2.0 - 1.0;
  gl_Position = vec4(c.x, -c.y, 0.0, 1.0);
  vA = aA; vB = aB;
}`;

export const SPRAY_FS = `#version 300 es
precision highp float;
uniform float uPix;
uniform float uTargetH;
uniform float uCell;
uniform vec2 uSunScr;      // towards the sun on the screen
uniform int uSoft;         // 1: smoke drawn into its own layer, see-through where it is thin (SMOKE_OVER_FS lays it over the frame)
flat in vec4 vA;
flat in vec4 vB;
out vec4 o;
float bayer(ivec2 p) {
  const int m[16] = int[16](0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5);
  return (float(m[(p.y & 3) * 4 + (p.x & 3)]) + 0.5) / 16.0;
}
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
// smooth noise, 0..1: the lumps of a billow
float lumps(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}
void main() {
  vec2 fa = vec2(gl_FragCoord.x, uTargetH - gl_FragCoord.y) / uPix;
  ivec2 cell = ivec2(floor(fa / uCell));
  vec2 c = (vec2(cell) + 0.5) * uCell;              // on one half-pixel grid for all of them, so neighbouring drops agree
  float r = vB.x, op = vB.y, alpha = 0.6;
  vec3 col;
  if (vB.z > 2.5) {
    // a column of water thrown up by a shot: a pillar from its foot on the sea (back from the head) up to its head,
    // widest at the foot, its sides ragged a row at a time, lit down its sunward side and pale blue down the other.
    // Solid, with no dither (its holes showed the dark sea through as black specks): as it falls back it narrows
    vec2 head = vA.xy, back = vA.zw;
    float L2 = dot(back, back);
    float t = L2 > 1e-4 ? clamp(dot(head - c, back) / L2, 0.0, 1.0) : 1.0;   // 0 at the head, 1 at the foot
    vec2 near = head - back * t;
    float row = floor(t * sqrt(L2) / uCell);
    float rr = r * (0.45 + 0.55 * t) * (0.78 + 0.34 * hash(vec2(row, vB.w * 97.0))) * mix(0.35, 1.0, op);
    vec2 d = (c - near) / max(rr, 0.01);
    if (dot(d, d) > 1.0) discard;
    float lit = dot(d, uSunScr) + (hash(vec2(row, vB.w * 13.0)) - 0.5) * 0.5;
    col = lit > 0.3 ? vec3(1.0, 1.0, 0.98) : lit > -0.25 ? vec3(0.88, 0.96, 0.98) : vec3(0.74, 0.89, 0.94);
  } else if (vB.z > 1.5) {
    // smoke: a billow. Its lumps are fixed in the puff, so they swell with it as it grows
    vec2 d = (c - vA.xy) / max(r, 0.01);
    float q = length(d);
    vec2 sd = d + vB.w * vec2(37.0, 91.0);
    float big = lumps(sd * 1.7), small = lumps(sd * 4.3 + 11.0);
    float edge = 0.6 + 0.3 * big + 0.12 * small;     // a lumpy outline, never a circle
    if (q > edge) discard;
    float rim = smoothstep(0.45, 1.0, q / edge);
    float cover = op * (1.0 - 0.72 * rim) + (small - 0.5) * 0.35;   // thick in its middle, thinning from the rim inward
    // thin smoke is see-through, more so toward its rim and as it dies, not dotted: its own layer is laid over the
    // finished frame (uSoft). Without that layer it thins by an ordered dither, as water in the air does
    if (uSoft == 1) { alpha = clamp(cover, 0.0, 1.0); if (alpha < 0.02) discard; }
    else if (bayer(cell) > cover) discard;
    // lit where a lump faces the sun, dark in the hollows between lumps and underneath
    float lit = dot(d, uSunScr) * 0.8 + (big - 0.5) * 1.3 + (small - 0.5) * 0.7;
    int tone = lit > 0.42 ? 0 : (lit > 0.02 ? 1 : (lit > -0.4 ? 2 : 3));
    const vec3 clean[4] = vec3[4](vec3(0.93, 0.92, 0.88), vec3(0.81, 0.80, 0.77), vec3(0.66, 0.66, 0.67), vec3(0.50, 0.51, 0.55));
    const vec3 dirty[4] = vec3[4](vec3(0.80, 0.75, 0.64), vec3(0.65, 0.60, 0.52), vec3(0.49, 0.45, 0.40), vec3(0.35, 0.33, 0.31));
    float dirt = floor(clamp(vA.z, 0.0, 1.0) * 3.0 + 0.5) / 3.0;   // in steps, so the colors stay few
    col = mix(clean[tone], dirty[tone], dirt);
  } else if (vB.z < 0.5) {
    // a drop: its head, and a tapering streak behind it
    vec2 head = vA.xy, back = vA.zw;
    float L2 = dot(back, back);
    float t = L2 > 1e-4 ? clamp(dot(head - c, back) / L2, 0.0, 1.0) : 0.0;
    vec2 near = head - back * t;
    float rr = r * (1.0 - 0.6 * t);
    vec2 d = (c - near) / max(rr, 0.01);
    if (dot(d, d) > 1.0) discard;
    float dens = op * (1.0 - 0.75 * t);             // the streak is thinner water than the drop
    if (bayer(cell) > dens) discard;
    vec2 n = (c - head) / max(r, 0.01);
    float lit = dot(n, uSunScr);
    col = t > 0.3 ? vec3(0.80, 0.92, 0.95)
        : lit > 0.35 ? vec3(1.0, 1.0, 0.97)          // the glint on the sunward side
        : n.y > 0.35 ? vec3(0.55, 0.76, 0.84)        // the shaded underside, the sea's own colour
        : vec3(0.84, 0.95, 0.97);
  } else {
    // white water and mist: a solid puff (it shrinks away rather than fading), lit on its sunward side,
    // the sea's blue in its shade, with a ragged edge
    vec2 d = (c - vA.xy) / max(r, 0.01);
    float q = dot(d, d);
    float rag = 0.82 + 0.18 * bayer(cell + ivec2(int(vB.w * 97.0)));
    if (q > rag) discard;
    float lit = dot(d, uSunScr);
    col = lit > 0.25 ? vec3(0.99, 1.0, 1.0) : (lit > -0.35 ? vec3(0.88, 0.95, 0.97) : vec3(0.68, 0.84, 0.9));
  }
  gl_FragDepth = gl_FragCoord.z;
  o = vec4(col, alpha);                             // 0.6: drawn as smoke and spray are, no ink outline (or, uSoft, how solid the smoke is)
}`;

// ---------------------------------------------------------------------------
// Sea life (src/client/sealife.js): pictures painted a frame at a time on a
// sheet, two texels to the art px, each laid over the sea where its animal is.
// The texels sit on the same half-pixel grid as the spray.
// ---------------------------------------------------------------------------
export const CRITTER_VS = `#version 300 es
precision highp float;
layout(location=0) in vec2 aPos;
uniform vec2 uRes;       // the layer, in art px
uniform vec4 uRect;      // the picture's place on it: x, y, w, h in art px
void main() {
  vec2 c = (uRect.xy + aPos * uRect.zw) / uRes * 2.0 - 1.0;
  gl_Position = vec4(c.x, -c.y, 0.0, 1.0);
}`;

export const CRITTER_FS = `#version 300 es
precision highp float;
precision highp int;
uniform sampler2D uTex;
uniform float uPix;
uniform float uTargetH;
uniform ivec2 uOrigin;   // the screen texel its corner is on
uniform ivec2 uSheet;    // and where it lies on the sheet
uniform ivec2 uSize;
out vec4 o;
void main() {
  vec2 fa = vec2(gl_FragCoord.x, uTargetH - gl_FragCoord.y) / uPix;
  ivec2 cell = ivec2(floor(fa * 2.0)) - uOrigin;
  if (cell.x < 0 || cell.y < 0 || cell.x >= uSize.x || cell.y >= uSize.y) discard;
  vec4 t = texelFetch(uTex, uSheet + cell, 0);
  if (t.a < 0.5) discard;
  o = vec4(t.rgb, 0.6);                               // drawn as smoke and spray are: no ink outline
}`;

// ---------------------------------------------------------------------------
// Full-screen passes: the ocean, with the sprites composited over it, and the land.
// ---------------------------------------------------------------------------
export const FULL_VS = `#version 300 es
layout(location=0) in vec2 aPos;
void main() { gl_Position = vec4(aPos * 2.0 - 1.0, 0.0, 1.0); }`;

// ---------------------------------------------------------------------------
// The water. Not pixel art and not sprite based: a wave height field
// evaluated per screen pixel at full resolution, shaded with sky reflection,
// sun glitter, light scattering through the crests, soft foam and see-through
// shallows. The sprite stacks are composited on top, still as crisp pixels.
// ---------------------------------------------------------------------------

// The sprite stacks over the water, crisp, with an ink outline one of their own
// pixels wide. Alpha tells them apart: 1.0 for ordinary stacks, 0.93 for
// double-density ones, 0.75 for the chart's land (inked a whole art px wide,
// like ordinary stacks); smoke and spray at lower alpha, not inked.
const OVERLAY = `
uniform sampler2D uSee;   // how see-through each sprite pixel is (a ship fading in or out of the mist): 0 solid
// a ship pixel's see-through share, taken as the most of it and its neighbors so the dark line round her fades with her
float seeAt(ivec2 ip, ivec2 lim) {
  float v = texelFetch(uSee, ip, 0).r;
  // as far out as overlay() draws that line: half an art px and a whole one
  int k = max(1, int(uScale + 0.5)), kh = max(1, int(uScale * 0.5 + 0.5));
  for (int i = 0; i < 2; i++) {
    int d = i == 0 ? kh : k;
    v = max(v, texelFetch(uSee, clamp(ip + ivec2(d, 0), ivec2(0), lim), 0).r);
    v = max(v, texelFetch(uSee, clamp(ip + ivec2(-d, 0), ivec2(0), lim), 0).r);
    v = max(v, texelFetch(uSee, clamp(ip + ivec2(0, d), ivec2(0), lim), 0).r);
    v = max(v, texelFetch(uSee, clamp(ip + ivec2(0, -d), ivec2(0), lim), 0).r);
  }
  return v;
}
float landFine(float a) { return step(0.785, a) * step(a, 0.84); }
float landCoarse(float a) { return step(0.72, a) * step(a, 0.78); }
vec3 overlay(vec3 col, vec4 sp, ivec2 ip, ivec2 lim, bool show) {
  if (!show) return col;
  if (sp.a > 0.5) return sp.rgb;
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
  // the chart's land: a whole art px of ink at art density, half of one at double, as the ships
  a += landCoarse(texelFetch(uSprites, clamp(ip + ivec2(k, 0), ivec2(0), lim), 0).a)
     + landCoarse(texelFetch(uSprites, clamp(ip + ivec2(-k, 0), ivec2(0), lim), 0).a)
     + landCoarse(texelFetch(uSprites, clamp(ip + ivec2(0, k), ivec2(0), lim), 0).a)
     + landCoarse(texelFetch(uSprites, clamp(ip + ivec2(0, -k), ivec2(0), lim), 0).a)
     + landFine(texelFetch(uSprites, clamp(ip + ivec2(kh, 0), ivec2(0), lim), 0).a)
     + landFine(texelFetch(uSprites, clamp(ip + ivec2(-kh, 0), ivec2(0), lim), 0).a)
     + landFine(texelFetch(uSprites, clamp(ip + ivec2(0, kh), ivec2(0), lim), 0).a)
     + landFine(texelFetch(uSprites, clamp(ip + ivec2(0, -kh), ivec2(0), lim), 0).a);
  if (a > 0.5) return mix(col, vec3(0.05, 0.07, 0.13), 0.78);
  if (sp.a > 0.3) return sp.rgb;
  return col;
}
`;

// The noise, the swell and the ripples, shared by the water and its wave field.
export const WATER_NOISE = `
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

// The same with its slope: (value, d/dx, d/dy), worked out together for the price of one
vec3 gnoised(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  vec2 du = 30.0 * f * f * (f * (f - 2.0) + 1.0);
  vec2 ga = hash2(i), gb = hash2(i + vec2(1, 0)), gc = hash2(i + vec2(0, 1)), gd = hash2(i + vec2(1, 1));
  float va = dot(ga, f), vb = dot(gb, f - vec2(1, 0)), vc = dot(gc, f - vec2(0, 1)), vd = dot(gd, f - vec2(1, 1));
  float k = va - vb - vc + vd;
  return vec3(va + u.x * (vb - va) + u.y * (vc - va) + u.x * u.y * k,
              ga + u.x * (gb - ga) + u.y * (gc - ga) + u.x * u.y * (ga - gb - gc + gd) + du * (u.yx * k + vec2(vb, vc) - va));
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
// ...and their slope across the water, in world art px (the same octaves, differentiated)
vec2 rippleSlope(vec2 p, float t, float fine) {
  vec2 a = vec2(dot(p, uSwell) * 1.7, dot(p, vec2(-uSwell.y, uSwell.x)));
  vec2 g = 0.30 * gnoised(a * 0.30 - vec2(t * 0.55, 0.0)).yz;
  g += 0.50 * 0.62 * gnoised(a.yx * 0.62 + vec2(t * 0.25, -t * 0.60) + 7.3).zy;
  if (fine > 0.0) g += 0.26 * fine * 1.35 * gnoised(a * 1.35 - vec2(t * 0.90, t * 0.30) + 3.1).yz;
  return g.x * 1.7 * uSwell + g.y * vec2(-uSwell.y, uSwell.x);
}

vec3 skyColor(vec3 r, vec2 w) {
  float up = clamp(r.z, 0.0, 1.0);
  vec3 sky = mix(vec3(0.66, 0.82, 0.95), vec3(0.16, 0.42, 0.86), pow(up, 0.55));
  vec2 cp = (w + r.xy / max(r.z, 0.25) * 420.0) * 0.0016 + uSwell * uTime * 0.006;
  float cl = smoothstep(0.50, 0.78, fbm(cp));
  return mix(sky, vec3(1.0, 0.99, 0.97), cl * 0.75);
}

`;

export const WATER_FIELD_FS = `#version 300 es
precision highp float;
precision highp int;
uniform vec2 uRes;
uniform vec2 uMid;       // the middle of the screen, art px: where the camera looks (not uRes / 2, which is rounded up to whole art px)
uniform vec2 uCam;
uniform vec2 uCamRot;
uniform float uSquash;
uniform float uTime;
uniform vec2 uSwell;
uniform int uDetail;
uniform vec2 uField;
uniform float uFD;
uniform float uFM;
layout(location = 0) out vec4 oA;
layout(location = 1) out vec4 oB;
${WATER_NOISE}
void main() {
  vec2 pa = vec2(gl_FragCoord.x, uField.y - gl_FragCoord.y) / uFD - uFM;   // art px of the view, y down
  vec2 r = vec2(pa.x - uMid.x, (pa.y - uMid.y) / uSquash);
  vec2 w = uCam + vec2(r.x * uCamRot.x - r.y * uCamRot.y, r.x * uCamRot.y + r.y * uCamRot.x);
  vec2 vh = vec2(-uCamRot.y, uCamRot.x);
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
  vec3 Nb = normalize(vec3(-slope, 1.0));
  vec2 bed = w + Nb.xy * 6.0;                                  // the bottom, wobbling with refraction
  float depth = fbm(bed * 0.0035 + 3.0);                       // broad deeper and shallower water
  float weed = smoothstep(0.52, 0.70, fbm(bed * 0.013 + 11.0)) * smoothstep(0.35, 0.60, vnoise(bed * 0.004 + 2.0));
  float cloud = smoothstep(0.50, 0.72, fbm((w + uSwell * t * 7.0) * 0.0021 + 40.0));
  oA = vec4(slope, h, dot(q - w, vh));
  oB = vec4(calm, depth, weed, cloud);
}`;

// The water itself: per screen pixel. waterFS(true) reads the swell from the wave field, worked out
// once per field texel (a texel or two per art px); waterFS(false) works it all out here, per pixel.
const waterFS = (field) => `#version 300 es
precision highp float;
precision highp int;
uniform vec2 uRes;       // the art-pixel view's size
uniform vec2 uMid;       // the middle of the screen, art px: where the camera looks (not uRes / 2, which is rounded up to whole art px)
uniform vec2 uBuf;       // the size of the buffers it is drawn into, from their corner (uMask, uRefl)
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
uniform sampler2D uMask;     // R shadow, G foam, B distance-to-land, A what lies under the water
uniform sampler2D uSprites;
uniform sampler2D uRefl;     // the stacks mirrored in the water
uniform vec3 uSeaTint;       // the sea's colour where it is (src/sim/maps.js CLIMATES): 1, 1, 1 for the Caribbean
uniform float uWRes;         // 1: the water at the canvas's resolution, the stacks laid over it here; less: the water alone into a smaller buffer
uniform sampler2D uSight;    // how far we see each way before the land hides the sea (src/sim/sight.js sightRays), art px
uniform vec3 uEye;           // where we see from, and 1 if there is a sight to draw
out vec4 o;
${OVERLAY}

${field ? `uniform sampler2D uFieldA;    // the wave field (WATER_FIELD_FS): the swell's slope, its height, how far the crests lift the surface
uniform sampler2D uFieldB;    // ...and how lively the sea is, the seabed's depth and weed, the clouds' shadows
uniform vec2 uField;          // its size, texels
uniform float uFD;            // its texels per art px
uniform float uFM;            // the art px it reaches past each edge of the view
` : ''}
${WATER_NOISE}
void main() {
  vec2 fc = gl_FragCoord.xy / uWRes;                     // where on the canvas
  vec2 pa = vec2(fc.x, uCanvas.y - fc.y) / uScale - uShake;   // art px, y down
  // what is drawn over this pixel; a river (alpha 0.7) is water, shaded here like the sea
  ivec2 lim = ivec2(uCanvas) - 1;
  ivec2 sh0 = ivec2(round(-uShake.x * uScale), round(uShake.y * uScale));
  ivec2 ip = ivec2(fc) + sh0;
  bool onCanvas = ip.x >= 0 && ip.y >= 0 && ip.x <= lim.x && ip.y <= lim.y;
  vec4 sp = onCanvas ? texelFetch(uSprites, ip, 0) : vec4(0.0);
  bool river = sp.a > 0.66 && sp.a < 0.72;
  // a ship, a cay or the land covers this pixel: none of the water below shows, so don't work it out.
  // In the smaller buffer a texel is blended into the canvas pixels about it, so all of those must be covered.
  float see = onCanvas ? seeAt(ip, lim) : 0.0;          // a ship half out of the mist shows the water through her
  bool covered = onCanvas && !river && sp.a > 0.5 && see < 0.004;
  if (covered && uWRes < 1.0) {
    float r = 1.0 / uWRes;
    for (int i = 0; i < 4; i++) {
      ivec2 q = clamp(ivec2(fc + vec2(i == 0 ? r : i == 1 ? -r : 0.0, i == 2 ? r : i == 3 ? -r : 0.0)) + sh0, ivec2(0), lim);
      float qa = texelFetch(uSprites, q, 0).a;
      covered = covered && qa > 0.5 && !(qa > 0.66 && qa < 0.72) && texelFetch(uSee, q, 0).r < 0.004;
    }
  }
  if (covered) { o = vec4(sp.rgb, 1.0); return; }
  float up = river ? smoothstep(0.0, 0.7, sp.b) : 0.0;   // 0 where a river meets the sea, 1 well upstream
  vec2 r = vec2(pa.x - uMid.x, (pa.y - uMid.y) / uSquash);
  vec2 w = uCam + vec2(r.x * uCamRot.x - r.y * uCamRot.y, r.x * uCamRot.y + r.y * uCamRot.x);
  vec2 vh = vec2(-uCamRot.y, uCamRot.x);               // horizontal direction towards the camera
  float t = uTime;

${field ? `  // the swell and the broad patterns, worked out once per field texel by WATER_FIELD_FS
  vec2 fuv = vec2((pa.x + uFM) * uFD, uField.y - (pa.y + uFM) * uFD) / uField;
  vec4 fa = texture(uFieldA, fuv), fb = texture(uFieldB, fuv);
  float calm = fb.x;
  vec2 q = w + vh * fa.w;
  float h = fa.z;
  vec2 slope = fa.xy;
` : `  // Real seas are patchy: livelier in places, glassier in others.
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
`}  if (river) { slope *= mix(1.0, 0.12, up); h *= mix(1.0, 0.3, up); }   // the swell dies away up a river, leaving ripples

  float fine = clamp((uScale - 2.0) / 3.0, 0.0, 1.0);  // the smallest ripples only when there are pixels to show them
  vec2 rs = rippleSlope(q, t, fine) * 0.40 * (0.55 + 0.5 * calm);

  vec3 Nb = normalize(vec3(-slope, 1.0));              // the swell alone
  vec3 N = normalize(vec3(-(slope + rs), 1.0));        // swell and ripples

  // The view direction fans out a little across the screen, as from a real
  // camera, so the sun's glitter gathers into a path instead of covering everything.
  vec2 sc = (pa - uMid) / uRes * 2.0;
  vec3 V = normalize(vec3(vh * 0.661 - uCamRot * sc.x * 0.30 - vh * sc.y * 0.22, 0.75 + sc.y * 0.08));
  vec3 L = normalize(vec3(uSun * 0.77, 0.64));
  vec3 R = reflect(-V, N);

  // ---- masks, sampled softly (they are drawn small)
  vec2 muv = vec2(pa.x, uRes.y - pa.y) / uBuf;
  vec2 tx = 1.0 / uBuf;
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
  float seaLand = land;
  if (river) { land *= 1.0 - up; shadow = max(shadow, sp.r * 0.85); }   // the surf runs a little way in; shaded by banks and trees

  // ---- the body of the water: clear tropical green, with the seabed showing through
${field ? `  float depth = fb.y, weed = fb.z;
` : `  vec2 bed = w + N.xy * 6.0;                                   // the bottom, wobbling with refraction
  float depth = fbm(bed * 0.0035 + 3.0);                       // broad deeper and shallower water
  float weed = smoothstep(0.52, 0.70, fbm(bed * 0.013 + 11.0)) * smoothstep(0.35, 0.60, vnoise(bed * 0.004 + 2.0));
`}  vec3 deep = mix(vec3(0.012, 0.174, 0.318), vec3(0.008, 0.471, 0.534), smoothstep(0.25, 0.74, depth)) * uSeaTint;
  deep *= 1.0 - weed * 0.24;                                   // dark patches of weed and reef
  vec3 scatter = vec3(0.180, 0.800, 0.690) * uSeaTint;
  vec3 body = mix(deep, scatter, smoothstep(0.35, 1.0, h) * 0.30 * calm + max(dot(Nb.xy, L.xy), 0.0) * 0.26);   // the crests stand paler, the light through them
  body *= 1.0 + clamp(dot(N.xy, L.xy), -0.5, 0.5) * 0.28;      // the lit and shaded faces of each ripple
  float cloud = ${field ? 'fb.w' : 'smoothstep(0.50, 0.72, fbm((w + uSwell * t * 7.0) * 0.0021 + 40.0))'};
  body *= 1.0 - cloud * 0.26;
  float shelf = smoothstep(0.05,0.66,land + (depth-0.5)*0.17);
  body = mix(body, vec3(0.008, 0.63, 0.658) * uSeaTint * (0.80 + 0.27*h), shelf * 0.88);

  // ---- shallows: you can see the sand, with caustics rippling over it
  float sh = river ? mix(smoothstep(0.03, 0.88, seaLand), 0.62 + 0.30 * sp.g, up) : smoothstep(0.03, 0.88, land);
  float caustic = 0.0;
  if (sh > 0.0) {                                    // (no sand to see in open water: skip the work)
    vec2 cq = q * 0.11 + N.xy * 1.6;
    float ca = 1.0 - abs(2.0 * vnoise(cq + vec2(t * 0.35, t * 0.2)) - 1.0);
    float cb = 1.0 - abs(2.0 * vnoise(cq * 1.7 - vec2(t * 0.28, -t * 0.31) + 9.0) - 1.0);
    caustic = pow(ca * cb, 3.0);
  }
  vec3 lagoon = mix(vec3(0.02, 0.71, 0.66), vec3(0.56, 0.92, 0.77), smoothstep(0.40, 1.0, sh)) * uSeaTint;
  // Keep the extra noise off open water and out of freshwater channels.
  if (!river && land > 0.16 && land < 0.94) {
    float coral = fbm(w * 0.060 + N.xy * 0.82);
    float beds = smoothstep(0.51,0.65,coral) * smoothstep(0.16,0.34,land) * (1.0-smoothstep(0.60,0.94,land));
    body *= 1.0 - beds * 0.22;
    lagoon *= 1.0 - beds * 0.24;
  }
  lagoon += caustic * vec3(0.55, 0.60, 0.42) * sh * (1.0 - shadow * 0.7);
  body = mix(body, lagoon, sh * sh * (3.0 - 2.0 * sh) * 0.96);
  if (river) body = mix(body, vec3(0.10, 0.50, 0.42), 0.22 * up);   // fresh water off the land, a little greener

  body *= 1.0 - shadow * 0.49;
  body = mix(body, vec3(0.016, 0.150, 0.215) * uSeaTint, mk.a);   // something big under the water (sea life): its dark shape

  // ---- reflection: sky and clouds, plus the ships and land mirrored and wobbling
  float ndv = max(dot(N, V), 0.0);
  float fres = clamp(0.035 + 1.1 * pow(1.0 - ndv, 3.6), 0.0, 0.85);
  vec3 refl = skyColor(R, q);
  vec4 mir = texture(uRefl, muv + nscr * tx * 16.0);
  refl = mix(refl, mir.rgb * 0.85, mir.a * 0.85);
  vec3 col = mix(body, refl, fres * (0.74 - sh * 0.35));
  col = mix(col, mir.rgb * 0.8 + body * 0.2, mir.a * 0.17 * (1.0 - sh * 0.5));   // a faint mirror image even on flat water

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
  float glint = pow(max(dot(reflect(-V, Ng), L), 0.0), 380.0) * (1.0 - smoothstep(0.10, 0.34, length(gf - rnd * 0.18)));
  float spec = min(sheen + glint * 3.8, 1.6);
  col += vec3(1.0, 0.96, 0.86) * spec * (1.0 - shadow) * (1.0 - cloud * 0.6);

  // ---- foam: wakes and splashes, whitecaps on the tallest crests, surf at the shore
  col = mix(col, vec3(0.35, 0.86, 0.81), smoothstep(0.0, 0.34, mk.g) * 0.50 * (1.0 - shadow * 0.4));   // churned, aerated water lingers pale
  // Foam needs a wake, a tall crest or the shore; open water between them has none, so skip the work there
  if (mk.g > 0.0 || h > 0.69 || land > 0.5) {
    float grain = fbm(q * 0.55 + vec2(t * 0.12, -t * 0.08));
    float fizz = vnoise(q * 2.3 - vec2(t * 0.2, t * 0.15));
    float lace = vnoise(q * 5.5 + vec2(t * 0.3, -t * 0.25));
    float wake = smoothstep(0.025, 0.32, mk.g * 1.45 - grain * 0.67 - fizz * 0.16 - lace * 0.07);
    float cap = smoothstep(0.80, 0.93, h + (grain - 0.5) * 0.22) * smoothstep(0.40, 0.62, vnoise(q * 0.05 + t * 0.03)) * (1.0 - sh);
    float swash = 0.5 + 0.5 * sin(t * 0.9 + w.x * 0.03 + w.y * 0.04);
    float surf = smoothstep(0.915, 0.985, land + (grain - 0.5) * 0.10 + swash * 0.035);
    float lines = (1.0 - smoothstep(0.02, 0.095, abs(fract(land * 3.2 - t * 0.13 + grain * 0.22) - 0.5)))
                * smoothstep(0.50, 0.70, land) * (1.0 - smoothstep(0.88, 0.95, land));
    surf = max(surf, lines * (0.35 + 0.32 * fizz));
    float foam = clamp(max(max(wake, cap * 0.85), surf), 0.0, 1.0);
    vec3 foamCol = vec3(0.93, 0.97, 0.99) * (0.74 + 0.26 * clamp(dot(N, L) * 1.4, 0.0, 1.0)) * (1.0 - shadow * 0.30);
    col = mix(col, foamCol, foam * (0.80 + 0.20 * fizz));
  }

  // ---- gentle vignette
  vec2 vq = (pa - uMid) / uRes;
  col *= 1.0 - dot(vq, vq) * 0.29;

  // ---- the sea behind the land, out of our sight: a pale mist lies over it, drifting. It thickens smoothly with the
  // distance past where the land hides the sea, and blends the rays either side of this one with soft weights, so it
  // reads as one gradient and not as a step for each ray.
  if (uEye.z > 0.5) {
    vec2 d = w - uEye.xy;
    int nRay = textureSize(uSight, 0).x;
    float u = fract(atan(d.y, d.x) / 6.2831853) * float(nRay), far = length(d);   // which ray this is, between two
    int u0 = int(floor(u));
    float reach[17], near = 1e9;
    for (int k = 0; k < 17; k++) {
      reach[k] = texelFetch(uSight, ivec2((u0 + k - 8 + nRay) % nRay, 0), 0).r;
      near = min(near, reach[k]);
    }
    if (far > near - 45.0) {          // short of the nearest land any of these rays meets: no mist to work out
      float drift = fbm(w * 0.007 + uSwell * t * 0.05 + 11.0);
      float hid = 0.0, wsum = 0.0, at = far + (drift - 0.5) * 60.0;
      for (int k = 0; k < 17; k++) {
        float off = float(u0 + k - 8) - u, wk = exp(-off * off / 18.0);   // a bell about three rays wide either way
        hid += smoothstep(reach[k] - 10.0, reach[k] + 250.0, at) * wk;
        wsum += wk;
      }
      hid /= wsum;
      vec3 mist = vec3(0.74, 0.82, 0.84) * (0.92 + 0.16 * drift) * mix(vec3(1.0), uSeaTint, 0.3);
      col = mix(col, mist, hid * (0.46 + 0.22 * drift));
    }
  }

  if (uWRes < 1.0) { o = vec4(col, 1.0); return; }   // the water alone, at less than full resolution: COMPOSITE_FS lays the rest over it
  col = mix(overlay(col, sp, ip, lim, onCanvas && !river), col, see);
  o = vec4(col, 1.0);
}`;
export const WATER_FS = waterFS(false);

// A haze over the whole picture, thickening toward the edges of the screen, drifting
// with the wind across the sea below: for thick weather only. In art px, like everything else.
export const MIST_FS = `#version 300 es
precision highp float;
precision highp int;
uniform vec2 uRes;       // the art-pixel view's size
uniform vec2 uMid;       // the middle of the screen, art px: where the camera looks (not uRes / 2, which is rounded up to whole art px)
uniform vec2 uCanvas;
uniform float uScale;
uniform vec2 uCam;
uniform vec2 uCamRot;
uniform float uSquash;
uniform float uTime;
uniform vec2 uSwell;
uniform float uThick;    // how much at the screen's edges: 0 on a clear day
uniform vec4 uFog;       // fog: where we see from (x, y), how far we see, art px, and how thick it lies (0 to 1)
uniform vec3 uTint;
out vec4 o;
${WATER_NOISE}
void main() {
  vec2 pa = floor(vec2(gl_FragCoord.x, uCanvas.y - gl_FragCoord.y) / uScale) + 0.5;
  vec2 r = vec2(pa.x - uMid.x, (pa.y - uMid.y) / uSquash);
  vec2 w = uCam + vec2(r.x * uCamRot.x - r.y * uCamRot.y, r.x * uCamRot.y + r.y * uCamRot.x);
  vec2 e = (pa - uMid) / uRes * 2.0;                // -1 to 1 across the screen
  float edge = length(e * vec2(1.0, 0.92));
  if (edge < 0.27 && uFog.w <= 0.0) discard;       // the middle of the screen is clear
  float n = fbm(w * 0.004 - uSwell * uTime * 0.05);   // drifting downwind, about 12 art px a second
  float a = smoothstep(0.50, 1.38, edge + (n - 0.5) * 0.45) * (0.42 + 0.30 * n) * uThick;
  vec3 col = uTint * (0.96 + 0.08 * n);
  if (uFog.w > 0.0) {
    // fog: a thin veil about us, thickening into a wall where we can see no further, in drifting banks
    float m = fbm(w * 0.009 - uSwell * uTime * 0.09 + 31.0);
    float far = length(w - uFog.xy) / uFog.z + (n - 0.5) * 0.35 + (m - 0.5) * 0.2;
    float fog = (0.22 + 0.10 * m + 0.66 * smoothstep(0.40, 1.0, far)) * uFog.w;
    a = max(a, fog);
    col = mix(col, vec3(0.80, 0.84, 0.85) * (0.94 + 0.1 * m), uFog.w);
  }
  o = vec4(col, clamp(a, 0.0, 0.9));
}`;
export const WATER_FIELD_MAIN_FS = waterFS(true);

// The water shaded into a smaller buffer (WATER_FS with uWRes < 1), blended up
// to the canvas, and the stacks laid over it at full resolution, crisp as ever.
export const COMPOSITE_FS = `#version 300 es
precision highp float;
precision highp int;
uniform vec2 uCanvas;
uniform float uScale;
uniform vec2 uShake;
uniform sampler2D uSprites;
uniform sampler2D uWater;
out vec4 o;
${OVERLAY}
void main() {
  ivec2 lim = ivec2(uCanvas) - 1;
  ivec2 ip = ivec2(gl_FragCoord.xy) + ivec2(round(-uShake.x * uScale), round(uShake.y * uScale));
  bool onCanvas = ip.x >= 0 && ip.y >= 0 && ip.x <= lim.x && ip.y <= lim.y;
  vec4 sp = onCanvas ? texelFetch(uSprites, ip, 0) : vec4(0.0);
  bool river = sp.a > 0.66 && sp.a < 0.72;
  float see = onCanvas ? seeAt(ip, lim) : 0.0;
  if (onCanvas && !river && sp.a > 0.5 && see < 0.004) { o = vec4(sp.rgb, 1.0); return; }
  vec3 col = texture(uWater, gl_FragCoord.xy / uCanvas).rgb;
  o = vec4(mix(overlay(col, sp, ip, lim, onCanvas && !river), col, see), 1.0);
}`;

// A thin line round whatever the pointer rests on: drawn over the finished
// frame, on every screen pixel just outside its shape (uMask, drawn with the
// stack shader's uSolid) within uWidth screen px of it.
// The smoke's own layer laid over the finished frame. The layer holds the billows already blended over one another
// (its color times how solid it is, and how solid), so where the bank is thin the sea and the ships show through it.
// Over the player's own ship it is thinned further, to drifting wisps with clear air between them, so she can see
// her ship inside her own bank: along a strip from her stern to her bow (uVeil), reaching further up the screen,
// where her masts and sails stand, than down it.
export const SMOKE_OVER_FS = `#version 300 es
precision highp float;
precision highp int;
uniform vec2 uCanvas;
uniform float uScale;
uniform vec2 uShake;
uniform sampler2D uSmoke;
uniform vec4 uVeil;        // the ends of her deck on the screen, art px
uniform float uVeilR;      // how far either side of it, art px (0: no veil)
uniform float uTime;
out vec4 o;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float lumps(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}
void main() {
  ivec2 lim = ivec2(uCanvas) - 1;
  ivec2 ip = ivec2(gl_FragCoord.xy) + ivec2(round(-uShake.x * uScale), round(uShake.y * uScale));
  if (ip.x < 0 || ip.y < 0 || ip.x > lim.x || ip.y > lim.y) discard;
  vec4 s = texelFetch(uSmoke, ip, 0);
  if (s.a < 0.004) discard;
  float keep = 1.0;
  if (uVeilR > 0.0) {
    vec2 c = vec2(float(ip.x) + 0.5, uCanvas.y - float(ip.y) - 0.5) / uScale;      // art px, as the spray is laid out
    vec2 ab = uVeil.zw - uVeil.xy, pc = c - uVeil.xy;
    vec2 dv = pc - ab * clamp(dot(pc, ab) / max(dot(ab, ab), 0.01), 0.0, 1.0);
    if (dv.y < 0.0) dv.y *= 0.4;
    float wisp = lumps(pc * 0.13 + vec2(uTime * 0.21, -uTime * 0.13)) * 0.65 + lumps(pc * 0.31 - vec2(uTime * 0.17, uTime * 0.26) + 7.0) * 0.35;
    float most = 0.10 + 0.42 * smoothstep(0.34, 0.74, wisp);                         // how solid it may be over her deck
    float far = length(dv) / uVeilR + (wisp - 0.5) * 0.5;                            // a ragged edge to the thinning
    keep = min(1.0, mix(most, 1.0, smoothstep(0.35, 1.1, far)) / s.a);
  }
  o = s * keep;
}`;

export const OUTLINE_FS = `#version 300 es
precision highp float;
precision highp int;
uniform vec2 uCanvas;
uniform float uScale;
uniform vec2 uShake;
uniform sampler2D uMask;
uniform int uWidth;
uniform vec4 uColor;
out vec4 o;
void main() {
  ivec2 lim = ivec2(uCanvas) - 1;
  ivec2 ip = ivec2(gl_FragCoord.xy) + ivec2(round(-uShake.x * uScale), round(uShake.y * uScale));
  if (ip.x < 0 || ip.y < 0 || ip.x > lim.x || ip.y > lim.y) discard;
  if (texelFetch(uMask, ip, 0).a > 0.5) discard;
  bool edge = false;
  for (int dy = -1; dy <= 1; dy++) for (int dx = -1; dx <= 1; dx++) {
    if (dx == 0 && dy == 0) continue;
    ivec2 q = clamp(ip + ivec2(dx, dy) * uWidth, ivec2(0), lim);
    if (texelFetch(uMask, q, 0).a > 0.5) edge = true;
  }
  if (!edge) discard;
  o = uColor;
}`;

// ---------------------------------------------------------------------------
// The land of the chart. The coast comes from the distance field (R: 128 on
// the shore, 2 art px a step, below 128 inland), roughened with noise.
//
// The Caribbean's land is built like the islands: TERRAIN_FS paints a terrain
// map around the camera, one texel per art px, holding the ground's height,
// what it is made of, and a second span above it for a tree's canopy or trunk.
// LAND_FS then looks up through that map for each screen pixel, as the sprite
// stacks lift each slice one art px up the screen, so beaches lie low, cliffs
// stand up out of the sea and trees have crowns, trunks and shadows.
// A chart without a terrain map (the cove ashore) gets the old flat painting.
//
// uMode 0 paints the land into the sprite layer; uMode 1 writes the shallows
// into the water mask's blue channel, as island footprints do.
// ---------------------------------------------------------------------------
const LAND_NOISE = `
uniform sampler2D uChart;
uniform vec2 uChartSize;   // cells
uniform float uCell;       // art px per cell
uniform vec2 uOrigin;      // where the chart's corner lies in the world
uniform float uRough;      // how much to roughen the coast (1 for the Caribbean)
uniform vec4 uFlats[8];    // the coves nearby: their shore point (xy), and the cos and sin of the way they face (zw)
uniform int uFlatCount;
uniform int uMiniOn;       // bit i: cove i's mark is worked out, and its coast is in uMiniMap
uniform vec4 uSites[48];   // a voyage's forts and villages: x, y, radius; dry ground under them, no river through them, no wood over them
uniform int uSiteCount;
uniform sampler2D uMiniMap;  // the marks, one under another: R their coast (the lagoon let in), 128 at the shore, two px a step; G how cleared the ground is
uniform vec4 uMiniBox;     // the box a cove's mark keeps within, across and seaward from its shore point: corner, size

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
float rawDist(vec2 w) {
  vec2 uv = ((w - uOrigin) / uCell + 0.5) / uChartSize;
  return (texture(uChart, uv).r * 255.0 - 128.0) * 2.0;
}
// A point in cove i's own frame: across, and out to sea, from its shore point, less the box's corner.
vec2 coveLocal(int i, vec2 w) {
  vec2 d = w - uFlats[i].xy, cs = uFlats[i].zw;
  return vec2(cs.y * d.x - cs.x * d.y, cs.x * d.x + cs.y * d.y) - uMiniBox.xy;
}
// Where a point lies against the nearest cove's clearing: an oval round its lagoon and buildings, 1 at its edge.
float coveRound(vec2 w) {
  float r = 1e9;
  for (int i = 0; i < 8; i++) {
    if (i >= uFlatCount) break;
    r = min(r, length((coveLocal(i, w) + uMiniBox.xy - vec2(0.0, -30.0)) / vec2(85.0, 70.0)));
  }
  return r;
}
// How far a point is from the nearest cove's clearing, in art px (0 inside it).
float coveDist(vec2 w) { return max(0.0, coveRound(w) - 1.0) * 70.0; }
// Where a point of cove i's box is in uMiniMap.
vec2 coveUV(int i, vec2 l) {
  return vec2(l.x / uMiniBox.z, (clamp(l.y, 0.5, uMiniBox.w - 0.5) + float(i) * uMiniBox.w) / (8.0 * uMiniBox.w));
}
// the shore, roughened so it isn't the smooth curve of the distance field.
// Not at a cove: there it is the coast of its mark, with its lagoon let in,
// blended into the chart's across the rim of its box.
// 1 on a voyage's site, fading to 0 a little way beyond its walls
float siteClear(vec2 w) {
  float c = 0.0;
  for (int i = 0; i < 48; i++) {
    if (i >= uSiteCount) break;
    vec4 q = uSites[i];
    c = max(c, 1.0 - smoothstep(q.z * 1.25, q.z * 2.2, length(w - q.xy)));
  }
  return c;
}
// What a site's people have made of the ground (src/client/sites.js lays its pieces out to match): x 1 on bare
// trodden earth, a fort's yard or a village's streets and square; y 1 on the worn grass beside them. A site's w says
// what it is (1 a fortification, 2 a village, 3 a town; 0 only a clearing) and, in its fraction, which way the sea lies.
float segDist(vec2 p, vec2 a, vec2 b) {
  vec2 d = b - a;
  return length(p - a - d * clamp(dot(p - a, d) / dot(d, d), 0.0, 1.0));
}
vec2 siteGround(vec2 w) {
  vec2 g = vec2(0.0);
  float n = (vnoise(w * 0.21 + 3.0) - 0.5) * 2.6 + (vnoise(w * 0.6 + 9.0) - 0.5) * 1.4;   // ragged edges
  for (int i = 0; i < 48; i++) {
    if (i >= uSiteCount) break;
    vec4 q = uSites[i];
    float kd = floor(q.w), R = q.z;
    vec2 d = w - q.xy;
    float r = length(d);
    if (kd < 0.5 || r > R * 1.6) continue;
    if (kd < 1.5) {
      g = max(g, vec2(1.0 - step(R * 0.56, r + n * 2.2), 1.0 - step(R * 1.0, r + n * 3.0)));
      continue;
    }
    float an = fract(q.w) * 6.2831853;
    vec2 s = vec2(cos(an), sin(an));
    vec2 l = vec2(dot(d, s), dot(d, vec2(-s.y, s.x))) / R;      // toward the sea, and across
    float sd = kd < 2.5
      ? min(segDist(l, vec2(0.0), vec2(1.3, 0.0)), segDist(l, vec2(0.0, -0.7), vec2(0.0, 0.7)))
      : min(min(segDist(l, vec2(-0.8, 0.0), vec2(1.3, 0.0)), segDist(l, vec2(0.0, -0.85), vec2(0.0, 0.85))), segDist(l, vec2(-0.45, -0.6), vec2(-0.45, 0.6)));
    sd = sd * R;
    float sq = kd < 2.5 ? 6.5 : 10.0;
    float way = min(sd - 2.2, r - sq) + n;
    g = max(g, vec2(1.0 - step(0.0, way), 1.0 - step(5.0, way + n)));
  }
  return g;
}
// The shore as the chart has it, roughened, before anything is built on it.
float wildCoast(vec2 w) {
  float r = uRough * smoothstep(10.0, 110.0, coveDist(w));
  return rawDist(w) + ((fbm(w * 0.018) - 0.5) * 26.0 + (vnoise(w * 0.11) - 0.5) * 5.0) * r;
}
// Two shores run into one: where they meet, the corner between them is filled in over about k px, not left as a crease.
float fair(float a, float b, float k) {
  float h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0);
  return mix(b, a, h) - k * h * (1.0 - h);
}
float coast(vec2 w) {
  float d = wildCoast(w);
  // A fort or a village on a narrow point stands on ground of its own. Not a round pad set down on the shore: it
  // reaches just past the walls all round and runs out farther in lobes, with bays between (the same lobes for every
  // site, so they lie where the country puts them), and it is faired into the shore on either side, so it reads as a
  // point of the land. (src/client/coast.js drawnCoast is the same shape for the game.)
  if (uSiteCount > 0) {
    float lobe = smoothstep(0.32, 0.72, fbm(w * 0.019 + 41.0)), edge = (fbm(w * 0.05 + 17.0) - 0.5) * 10.0;
    for (int i = 0; i < 48; i++) {
      if (i >= uSiteCount) break;
      vec4 q = uSites[i];
      float far = length(w - q.xy) - q.z * 1.12 - 6.0;
      if (far > 120.0 + q.z) continue;
      d = fair(d, far - lobe * (q.z * 0.5 + 8.0) + edge, 36.0);
    }
  }
  for (int i = 0; i < 8; i++) {
    if (i >= uFlatCount) break;
    if ((uMiniOn & (1 << i)) == 0) continue;
    vec2 l = coveLocal(i, w);
    float rim = min(min(l.x, uMiniBox.z - l.x), min(l.y, uMiniBox.w - l.y));
    if (rim <= 0.0) continue;
    float md = (texture(uMiniMap, coveUV(i, l)).r * 255.0 - 128.0) * 2.0;
    d = mix(d, md, smoothstep(0.0, 24.0, rim));
  }
  return d;
}
// How cleared the ground is round a cove's buildings: 1 flat and bare under them, fading to 0 round about.
float coveClear(vec2 w) {
  float c = 0.0;
  for (int i = 0; i < 8; i++) {
    if (i >= uFlatCount) break;
    if ((uMiniOn & (1 << i)) == 0) continue;
    vec2 l = coveLocal(i, w);
    if (min(min(l.x, uMiniBox.z - l.x), min(l.y, uMiniBox.w - l.y)) <= 0.0) continue;
    c = max(c, texture(uMiniMap, coveUV(i, l)).g);
  }
  return c;
}
`;

// Ground materials (high nibble of A) and canopies (low nibble), shared by both shaders.
// 0 sea, 1 wet sand, 2 sand, 3 pale sand, 4 lush grass, 5 meadow, 6 dry grass and scrub,
// 7 bare earth, 8 rock, 9 river, 10 mud bank, 11 flowers, 12 high grass.
// Canopies: 0 none, 1 broadleaf, 2 bush, 3 palm fronds, 4 trunk, 5 boulder, 6 dark jungle.
export const TERRAIN_FS = `#version 300 es
precision highp float;
precision highp int;
uniform vec2 uMapOrigin;   // the world point at the corner of texel 0, 0
uniform float uDen;        // texels per art px: 2 to match the ships' double density, else 1
uniform vec3 uClime;       // the climate (src/sim/maps.js CLIMATES): lusher (+x) or drier, palms (y, 0..1), cliffier (+z); the Caribbean 0, 1, 0
out vec4 o;
${LAND_NOISE}

float moisture(vec2 w) { return fbm(w * 0.0021 + 77.0) + uClime.x; }

void main() {
  vec2 w = uMapOrigin + gl_FragCoord.xy / uDen;
  float e = -coast(w);
  if (e <= 0.0) { o = vec4(0.0); return; }
  float dth = hash(floor(w) * 1.31 + 0.7);   // per art px: the ground's flecks stay art-px blocks at double density
  // a cove stands in a clearing that runs from its yard down to its jetty, with no cliff,
  // river or wood in it, and the ground rising gently away all round
  float cd = coveDist(w);
  float clr = coveClear(w);
  float sc = siteClear(w);
  float fl = 1.0 - clr;
  float near = smoothstep(0.0, 160.0, cd);

  // ---- the lie of the land: a beach, then rising ground, hills and mountains far inland.
  // How cliffy the coast is comes and goes gradually: dunes and low banks behind a wide beach,
  // then bluffs, then sheer walls with only a strip of shingle at their foot.
  // no cliff runs through a fort or a village: the ground there slopes up from its beach, and what stands on it follows the slope
  float cl = smoothstep(0.48 - uClime.z, 0.76 - uClime.z, fbm(w * 0.0015 + 31.0)) * near * (1.0 - sc);       // 0 a beach coast .. 1 a cliff coast
  float tall = smoothstep(0.12, 0.90, cl);                                  // how high the cliffs have grown
  float bw = mix(mix(8.0, 32.0, fbm(w * 0.004 + 5.0)), 2.0, smoothstep(0.30, 0.95, cl));
  bw = mix(bw, 9.0, 1.0 - near) + (vnoise(w * 0.15) - 0.5) * 3.0;          // beach width, with a ragged back
  float hill = fbm(w * 0.0032 + 3.0);
  float rise = smoothstep(0.0, 1200.0, e);
  float mtn = pow(rise, 1.3) * smoothstep(0.48, 0.78, fbm(w * 0.0017 + 8.0)) * 34.0;
  float inland = smoothstep(0.0, 14.0, e - bw);
  float h = 1.0 + inland * (2.0 + 10.0 * smoothstep(0.0, 260.0, e - bw) * (0.4 + hill) + 18.0 * rise * hill * hill + mtn);
  // cliffs rise from the back of the beach, a slope of bank steepening into a wall as they grow
  float cliffH = (9.0 + 15.0 * vnoise(w * 0.012)) * tall;
  float steep = mix(1.0, 4.0, smoothstep(0.25, 0.85, tall));
  float onFace = cliffH > 2.5 && e - bw < cliffH / steep + 1.5 ? 1.0 : 0.0;   // on the face or bank, seen from above
  h = max(h, min(h * 0.4 + cliffH, max(0.0, e - bw) * steep));
  if (e < bw * 0.5) h = 0.0;

  // ---- rivers wind down to the sea, in a valley of their own
  vec2 q = w * 0.0024 + vec2(fbm(w * 0.006 + 11.0), fbm(w * 0.006 + 23.0)) * 1.4;
  float rd = abs(fbm(q) - 0.5);
  float rw = (0.0035 + 0.013 * (1.0 - smoothstep(40.0, 900.0, e))) * smoothstep(0.40, 0.50, fbm(w * 0.0011 + 51.0)) * (1.0 - smoothstep(30.0, 42.0, h)) * near * (1.0 - sc);
  bool water = false, bank = false;
  if (rw > 0.0005) {
    h = mix(min(h, 1.0), h, smoothstep(rw, rw * 4.0 + 0.006, rd));
    water = rd < rw;
    bank = !water && rd < rw * 1.4;
  }
  h = clamp(floor(h * fl * uDen) / uDen, 0.0, 63.0);

  // ---- what the ground is made of
  // the edges between kinds of country are ragged and interleaved, never a clean line
  float m = moisture(w) + (vnoise(w * 0.07) - 0.5) * 0.06 + (dth - 0.5) * 0.035;
  float hr = h + (vnoise(w * 0.09 + 3.0) - 0.5) * 5.0 + (dth - 0.5) * 3.0;
  // a fort that stands out past the shore the chart gives it is on a ledge of rock there, not a ring of clean sand
  float ledge = 0.0;
  if (sc > 0.01 && !water && e < bw) {
    for (int i = 0; i < 48; i++) {
      if (i >= uSiteCount) break;
      vec4 st = uSites[i];
      if (floor(st.w) == 1.0) ledge = max(ledge, 1.0 - smoothstep(st.z * 1.3, st.z * 2.1, length(w - st.xy)));
    }
    if (ledge > 0.0) ledge *= smoothstep(-14.0, 4.0, wildCoast(w)) * 1.5;
  }
  float orc = fbm(w * 0.021 + 5.0);
  int mat;
  if (water) { h = 0.0; mat = 9; }
  else if (e < bw) {
    // the beach: wet at the water, and stonier under the cliffs, with shingle and fallen rock
    mat = e < 3.5 + (vnoise(w * 0.2) - 0.5) * 2.0 ? 1 : (dth > 0.85 ? 3 : 2);
    float stony = max(smoothstep(0.35, 1.0, tall), ledge);
    if (vnoise(w * 0.22 + 9.0) + (dth - 0.5) * 0.25 > 1.0 - stony * 0.55) mat = 8;   // shingle in drifts
  }
  else if (bank) mat = 10;
  else if (onFace > 0.5) {
    // the face of a bluff from above: sandy dune grass on the low banks, then bare earth and scree, then rock
    float r = tall + (dth - 0.5) * 0.35 + (vnoise(w * 0.1) - 0.5) * 0.3;
    mat = r < 0.30 ? 6 : r < 0.58 ? (vnoise(w * 0.3 + 21.0) + (dth - 0.5) * 0.3 > 0.55 ? 8 : 7) : 8;
  }
  else if (hr >= 46.0) mat = 8;                                             // bare peaks
  else if (h > 6.0 && orc > 0.64 && sc < 0.3) { mat = 8; h = min(63.0, h + 2.0 + floor((orc - 0.64) * 40.0)); }   // outcrops standing out of the hillside
  else if (h > 6.0 && orc > 0.60 && sc < 0.3) mat = vnoise(w * 0.33 + 14.0) + (dth - 0.5) * 0.3 > 0.62 ? 8 : 7;   // and the scree round them, in drifts
  else if (hr >= 36.0) mat = 12;
  else if (m < 0.36) mat = fbm(w * 0.043 + 71.0) + (vnoise(w * 0.37) - 0.5) * 0.16 + (dth - 0.5) * 0.10 > 0.63 ? 7 : 6;   // dry country, bare in ragged patches
  // one kind of country goes over to the next in tufts and patches a few px across, not pixel by pixel
  else if (m < 0.40) mat = vnoise(w * 0.31 + 2.0) + (dth - 0.5) * 0.30 > 0.2 + (m - 0.36) * 15.0 ? 6 : 5;   // dry grass going over to meadow
  else if (m < 0.46) mat = dth > 0.97 && vnoise(w * 0.12 + 8.0) > 0.62 ? 11 : 5;                            // open meadow, flowers in drifts
  else if (m < 0.49) mat = vnoise(w * 0.27 + 6.0) + (dth - 0.5) * 0.30 > 0.2 + (m - 0.46) * 20.0 ? 5 : 4;   // meadow going over to lush grass
  else mat = 4;
  // scrub behind the beach, thinning out inland
  if ((mat == 4 || mat == 5) && e < bw + 22.0 && vnoise(w * 0.26 + 5.0) + (dth - 0.5) * 0.25 > 0.30 + (e - bw) / 22.0 * 0.55) mat = 6;
  if (sc > 0.01 && (mat == 4 || mat == 5 || mat == 6 || mat == 11 || mat == 12)) {
    // a fort's yard, a village's streets and square: beaten earth, and worn grass beside it
    vec2 sg = siteGround(w);
    if (sg.x > 0.5) mat = 7;
    else if (sg.y > 0.5) mat = dth > 0.94 || vnoise(w * 0.17 + 31.0) > 0.78 ? 7 : 5;
  }
  if (clr > 0.05 && mat != 1 && mat != 2 && mat != 3 && mat != 9) {
    // round the cove's buildings: short grass, trodden bare in patches nearest them
    float k = clr + (vnoise(w * 0.07) - 0.5) * 0.5;
    if (k > 0.35) mat = (vnoise(w * 0.13) > 1.05 - k * 0.45 || dth > 1.0 - k * 0.05) ? 7 : 5;
  }

  // ---- what grows on it: a span of canopy above the ground, the tallest wins
  float top = 0.0, bot = 0.0, tv = 0.0;
  int kind = 0;
  bool grows = clr < 0.6 && ((mat >= 4 && mat <= 7) || mat >= 11);
  if (grows) {
    // broadleaf trees where it's wet enough, bushes dotted everywhere else
    vec2 c0 = floor(w / 9.0);
    for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
      vec2 cell = c0 + vec2(i, j);
      float h1 = hash(cell + 0.37), h2 = hash(cell * 1.7 + 7.1), h3 = hash(cell * 2.3 + 3.3);
      vec2 ctr = (cell + 0.5 + (vec2(h1, h2) - 0.5) * 0.7) * 9.0;
      if (rawDist(ctr) > -34.0 || coveClear(ctr) > 0.05 + 0.3 * h1 || siteClear(ctr) > 0.2 + 0.5 * h1) continue;
      float dens = smoothstep(0.40, 0.58, moisture(ctr)) * (mat == 12 ? 0.25 : 1.0);
      // the forest is not one sheet: glades open in it, and it stands old and tall in one place, young and low in another
      float glade = smoothstep(0.27, 0.40, fbm(ctr * 0.011 + 140.0));
      float age = vnoise(ctr * 0.017 + 33.0);
      // dry country grows its scrub in thickets, with open ground between
      float thicket = (1.0 - smoothstep(0.38, 0.46, moisture(ctr))) * smoothstep(0.50, 0.66, fbm(ctr * 0.019 + 200.0)) * 0.6;
      if (h3 > max(dens * mix(0.12, 0.92, glade), thicket) + 0.04) continue;
      bool big = dens > 0.55 && h3 < dens * 0.8 && glade > 0.5;
      float grown = mix(0.78, 1.28, age) * (h3 < 0.035 ? 1.3 : 1.0);            // and here and there one stands above the rest
      float r = big ? (4.2 + h1 * 2.3) * grown : 2.2 + h2 * 1.4;
      float dd = length(w - ctr);
      if (dd > r) continue;
      float trunk = big ? (3.0 + h2 * 4.0) * grown : 1.0 + h1;
      float t = h + trunk + sqrt(max(0.0, 1.0 - dd * dd / (r * r))) * r * 0.85 + 1.0;
      if (t > top) { top = t; bot = h + trunk * 0.6; kind = big ? (h2 > 0.5 ? 1 : 6) : 2; tv = h1; }
    }
  }
  if (clr < 0.6 && !water && mat != 8 && mat != 10 && tall < 0.5) {
    // palms along the back of the beach, leaning every which way
    vec2 c0 = floor(w / 13.0);
    for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
      vec2 cell = c0 + vec2(i, j);
      float h1 = hash(cell + 5.5), h2 = hash(cell * 1.3 + 9.2), h3 = hash(cell * 0.7 + 1.9);
      if (h3 > 0.55 * uClime.y) continue;
      vec2 foot = (cell + 0.5 + (vec2(h1, h2) - 0.5) * 0.5) * 13.0;
      float rb = rawDist(foot);
      if (rb > -16.0 || rb < -80.0 || coveClear(foot) > 0.05 + 0.2 * h2 || siteClear(foot) > 0.25 + 0.5 * h2) continue;
      float ang = h1 * 6.2832;
      vec2 L = vec2(cos(ang), sin(ang)) * (2.5 + h2 * 3.0);
      float th = 10.0 + h3 * 10.0;
      vec2 dd = w - foot - L;
      float dl = length(dd);
      // Nine arched fronds. Keep the crown inside the cells sampled above,
      // even at maximum lean, so its tips stay whole across cell boundaries.
      if (dl < 9.5) {
        float angle = dl < 0.01 ? 0.0 : atan(dd.y, dd.x);
        float blade = 9.0 * (angle / 6.2831853 - h2) + 0.5;
        float reach = 7.0 + 2.5 * fract(floor(blade) * (4.0 / 9.0) + h1);
        float f = dl / reach;
        float edge = abs(fract(blade) - 0.5) * 2.0;
        if (dl < 1.5 || (f < 1.0 && edge < 0.92 - 0.68 * f * f)) {
          float t = h + th + 0.8 + 7.0 * f * (1.0 - f) - 3.0 * f * f - 0.8 * edge;
          if (t > top) { top = t; bot = t - 1.6; kind = 3; tv = h1; }
        }
      }
      float s = clamp(dot(w - foot, L) / dot(L, L), 0.0, 1.0);
      if (length(w - foot - L * s) < 0.95) {
        float k = 0.9 / length(L);
        float zt = h + th * min(1.0, s + k) + 0.5;
        if (zt > top) { top = zt; bot = h + th * max(0.0, s - k); kind = 4; tv = 0.0; }
      }
    }
  }
  if (fl > 0.999 && (mat == 2 || mat == 3 || mat == 8 || mat == 12)) {
    // boulders on the beaches and the high ground
    vec2 cell = floor(w / 15.0);
    float h1 = hash(cell + 2.2), h2 = hash(cell * 1.9 + 4.4);
    if (h1 < (mat == 8 || mat == 12 ? 0.30 : 0.10 + 0.30 * tall)) {     // and fallen rock at the foot of the cliffs
      vec2 ctr = (cell + 0.25 + vec2(h2, fract(h2 * 7.3)) * 0.5) * 15.0;
      float r = 1.6 + h1 * 6.0, dd = length(w - ctr);
      if (dd < r) {
        float t = h + sqrt(1.0 - dd * dd / (r * r)) * r * 0.8 + 0.5;
        if (t > top) { top = t; bot = h; kind = 5; tv = h2; }
      }
    }
  }
  int v = int(kind == 0 ? floor(dth * 4.0) : floor(tv * 4.0));
  // R: height in half px and a bit of the variation; A: material, canopy and the variation's other bit
  o = vec4(float(int(round(h * 2.0)) * 2 + (v & 1)) / 255.0, round(min(top, 63.0) * 4.0) / 255.0,
           round(clamp(bot, 0.0, 63.0) * 4.0) / 255.0, float(mat * 16 + kind * 2 + (v >> 1)) / 255.0);
}`;

export const LAND_FS = `#version 300 es
precision highp float;
precision highp int;
uniform vec2 uRes;         // art-pixel buffer size
uniform vec2 uMid;       // the middle of the screen, art px: where the camera looks (not uRes / 2, which is rounded up to whole art px)
uniform vec2 uCam;
uniform vec2 uCamRot;
uniform float uSquash;
uniform int uGrid;         // 1: drawing at the canvas's full resolution; 2: into an art-pixel layer on the world's grid, for LAND_BLIT_FS
uniform float uPix;        // canvas pixels per art pixel
uniform float uTargetH;
uniform vec2 uAnchor;      // where the world's art-pixel grid falls on the screen, so the land doesn't swim
uniform float uDen;        // land pixels (and terrain texels) per art px: 2 at the ships' double density
uniform int uMode;
uniform vec2 uSun;         // horizontal direction towards the sun
uniform float uTime;
uniform int uTerrain;      // 1: there is a terrain map to draw from
uniform sampler2D uMap;      // the terrain map: RGBA8, read back as bytes
uniform vec2 uMapOrigin;
uniform float uMapSize;
uniform vec2 uS;           // uGrid 3: where the world's anchor point lies on the screen, art px
uniform ivec2 uGOff;       // uGrid 3: this texel of the ring plus uGOff is the land pixel's index from the anchor
out vec4 o;
${LAND_NOISE}
float bayer(ivec2 p) {
  const int m[16] = int[16](0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5);
  return (float(m[(p.y & 3) * 4 + (p.x & 3)]) + 0.5) / 16.0;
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

// The islands' own palette (tools/build_assets.py), so the coasts match the cays.
#define C(h) vec3(float((h >> 16) & 255), float((h >> 8) & 255), float(h & 255)) / 255.0
const vec3 TSAND[3] = vec3[3](C(0xbc7e51), C(0xedb56a), C(0xffe2a1));
const vec3 TWET[3] = vec3[3](C(0x925f40), C(0xb78050), C(0xce985e));
const vec3 TGRASS[5] = vec3[5](C(0x164e42), C(0x206b47), C(0x40934a), C(0x7daa46), C(0xb6c65c));
const vec3 TDRY[3] = vec3[3](C(0x7c8546), C(0x929853), C(0xa9a965));
const vec3 TEARTH[3] = vec3[3](C(0x6f5e40), C(0x8a7550), C(0xa08a62));
const vec3 TROCK[4] = vec3[4](C(0x293747), C(0x41566a), C(0x667684), C(0xada797));
const vec3 TLEAF[4] = vec3[4](C(0x103e37), C(0x146047), C(0x318650), C(0x80b547));
const vec3 TJUNG[4] = vec3[4](C(0x10352e), C(0x164d3b), C(0x24663b), C(0x428544));
const vec3 TPALM[4] = vec3[4](C(0x103f38), C(0x14614a), C(0x329649), C(0x75b536));
const vec3 TTRUNK[2] = vec3[2](C(0x6b4a2e), C(0x7d5836));
const vec3 TMUD[3] = vec3[3](C(0x6e6244), C(0x8b7b55), C(0x9e8c62));
const vec3 TRIVER[3] = vec3[3](C(0x2d8c97), C(0x3fa6a8), C(0x8fd0cc));
const vec3 TDIRT = C(0x7a6a4a);
// cliff faces: the islands' grey rock with two darker shades, and a warm limestone beside it
const vec3 TCLIFF[6] = vec3[6](C(0x172331), C(0x212e40), C(0x293747), C(0x41566a), C(0x667684), C(0xada797));
const vec3 TLIME[6] = vec3[6](C(0x4a4038), C(0x605448), C(0x786a58), C(0x92836c), C(0xae9e82), C(0xc8b896));
const vec3 TFLOWER[4] = vec3[4](C(0xf0d860), C(0xe8836e), C(0xf4f0e0), C(0xd98ad0));

struct Col { float g; float top; float bot; int mat; int kind; int v; };
Col cell(vec2 w) {
  Col c;
  ivec2 t = ivec2(floor((w - uMapOrigin) * uDen));
  int n = int(uMapSize);
  if (t.x < 0 || t.y < 0 || t.x >= n || t.y >= n) { c.mat = 0; c.kind = 0; c.g = 0.0; c.top = 0.0; c.bot = 0.0; c.v = 0; return c; }
  uvec4 b = uvec4(round(texelFetch(uMap, t, 0) * 255.0));
  c.g = float(b.r >> 1u) * 0.5; c.v = int(b.r & 1u) | (int(b.a & 1u) << 1);
  c.top = float(b.g) * 0.25; c.bot = float(b.b) * 0.25;
  c.mat = int(b.a >> 4u); c.kind = int((b.a >> 1u) & 7u);
  return c;
}
float surface(vec2 w, float fallback) {
  Col c = cell(w);
  return c.mat == 0 ? fallback : max(c.g, c.kind != 0 ? c.top : 0.0);
}
// whether the rock here is warm limestone or the islands' grey: broad regions, a ragged edge between
bool limestone(vec2 w) { return fbm(w * 0.004 + 90.0) + (vnoise(w * 0.08) - 0.5) * 0.05 > 0.52; }
vec2 toWorld(vec2 p) {
  vec2 r = vec2(p.x - uMid.x, (p.y - uMid.y) / uSquash);
  return uCam + vec2(r.x * uCamRot.x - r.y * uCamRot.y, r.x * uCamRot.y + r.y * uCamRot.x);
}

// The land with height: look up through the terrain map to the first thing standing in this pixel.
vec4 terrain(vec2 px, ivec2 ip) {
  int hitZ = -1;
  bool canopy = false;
  Col hc;
  vec2 hw;
  int zTop = int(60.0 * uDen);
  for (int z = zTop; z >= 0; z--) {
    float fz = float(z) / uDen;              // a land pixel's height steps, as the ships' slices do
    vec2 wz = toWorld(px + vec2(0.0, fz));
    Col c = cell(wz);
    if (c.mat == 0) continue;
    if (c.kind != 0 && fz <= c.top && fz >= c.bot) { hitZ = z; hc = c; hw = wz; canopy = true; break; }
    if (fz <= c.g) { hitZ = z; hc = c; hw = wz; break; }
  }
  if (hitZ < 0) return vec4(0.0);
  float fz = float(hitZ) / uDen, dth = bayer(ip);
  float dthA = bayer(ivec2(floor((vec2(ip) + 0.5) / uDen)));   // on the art-px grid, for the ground's flecks
  vec2 view = vec2(-uCamRot.y, uCamRot.x);          // across the ground towards the camera
  bool topFace = canopy ? fz >= hc.top - 1.0 / uDen : fz >= hc.g;
  // a low step in the ground is a slope, not a bank: it is shaded as ground, by how it lies to the sun,
  // so a hillside is one surface and not a stair of little earth faces
  bool slope = false;
  if (!canopy && !topFace && hc.mat != 9) {
    Col lo = cell(hw + view * 2.0);
    if (lo.mat != 0 && lo.mat != 9 && hc.g - lo.g <= 1.75) { topFace = true; slope = true; }
  }

  // light: the slope of the surface against a high sun, or for the faces the camera sees, which way they look
  float lam, occ = 0.0;
  if (topFace) {
    float s0 = canopy ? hc.top : hc.g;
    float gx, gy;
    if (canopy) {
      gx = surface(hw + vec2(1.0, 0.0), s0) - surface(hw - vec2(1.0, 0.0), s0);
      gy = surface(hw + vec2(0.0, 1.0), s0) - surface(hw - vec2(0.0, 1.0), s0);
    } else {
      // the ground's own lie, over a few px, so the hills are modelled and a tree beside it doesn't tip it
      // (a wide base, and two of them: the ground's half-px steps would show as stripes in the light over a narrow one)
      gx = 0.0; gy = 0.0;
      for (int i = 0; i < 2; i++) {
        float b = i == 0 ? 4.0 : 8.0;
        Col e1 = cell(hw + vec2(b, 0.0)), e2 = cell(hw - vec2(b, 0.0)), e3 = cell(hw + vec2(0.0, b)), e4 = cell(hw - vec2(0.0, b));
        gx += ((e1.mat == 0 ? s0 : e1.g) - (e2.mat == 0 ? s0 : e2.g)) / (b * 2.0);
        gy += ((e3.mat == 0 ? s0 : e3.g) - (e4.mat == 0 ? s0 : e4.g)) / (b * 2.0);
      }
    }
    vec3 n = normalize(vec3(-gx * 0.5, -gy * 0.5, 1.0));
    lam = dot(n, normalize(vec3(uSun, 1.6)));       // 0.62 px of shadow per px of height, as the stacks throw
    if (!canopy) lam = 0.848 + (lam - 0.848) * 2.2;  // level ground is 0.848: the hills' light and shade told more strongly
    // what stands close round about shuts out the sky: the ground under the trees and at a cliff's foot, the gaps between crowns
    for (int i = 0; i < 8; i++) {
      float a = float(i) * 0.7854, r = (i & 1) == 0 ? 2.5 : 5.0;
      occ += clamp((surface(hw + vec2(cos(a), sin(a)) * r, s0) - s0 - 0.5) / (canopy ? 5.0 : 7.0), 0.0, 1.0);
    }
    occ *= 0.125;
  } else lam = 0.50 + 0.30 * dot(view, uSun);
  // shadows: anything between here and the sun that stands higher than the sun's ray
  float shade = 0.0;
  for (int i = 1; i <= 12; i++) {
    float t = float(i) * 2.5;
    if (surface(hw + uSun * t, 0.0) > fz + t * 1.6 + 0.5) { shade = 1.0; break; }
  }
  float lv = lam + (dth - 0.5) * 0.10 - shade * 0.28 - occ * 0.40;
  int L = lv > 0.93 ? 3 : lv > 0.76 ? 2 : lv > 0.58 ? 1 : 0;
  // the country's colour is never one green: broad reaches of it lie yellower or bluer, lighter or darker, patches
  // within those, and it pales with height. These run smoothly from one to the next (in steps they drew contour
  // lines of their own across open ground); the light's steps and the art-px grid keep it pixel art.
  vec2 hwa = floor(hw) + 0.5;                                                     // per art px, as the ground's flecks are
  float warm = clamp((fbm(hwa * 0.0052 + 60.0) - 0.30) / 0.40, 0.0, 1.0);         // 0 cool and deep .. 1 warm and light
  float pv = clamp(vnoise(hwa * 0.041 + 12.0) * 0.7 + vnoise(hwa * 0.13 + 5.0) * 0.3, 0.0, 1.0);

  vec3 col;
  if (canopy) {
    int k = hc.kind;
    int i = clamp(L - (hc.v == 0 ? 1 : 0) + (topFace ? 0 : -1), 0, 3);
    // leaves in clumps: a lighter spray here, a darker hollow there, a few px across and different at each height
    float clump = hash(floor(hw * 0.55 + vec2(fz * 0.37, -fz * 0.23)) + 4.4);
    int lf = clump > 0.80 ? 1 : clump < 0.16 ? -1 : 0;
    if (k == 4) col = TTRUNK[(int(fz) & 1) ^ (topFace ? 1 : 0)] * (shade > 0.5 ? 0.85 : 1.0);
    else if (k == 5) col = TROCK[clamp(L + (hc.v == 3 ? 1 : 0), 0, 3)];
    else if (k == 3) col = TPALM[clamp(L + (topFace ? 0 : -1) + (lf > 0 ? 1 : 0), 0, 3)];
    else if (k == 6) col = TJUNG[clamp(i + lf, 0, 3)];
    else if (k == 2) col = TLEAF[clamp(i + 1 + lf, 0, 3)];
    else col = TLEAF[clamp(i + lf, 0, 3)];
    if (k == 1 || k == 2 || k == 6) {
      // no two trees quite the same green: by the tree, and by the reach of country it stands in
      if (hc.v == 1) col *= vec3(1.10, 1.03, 0.82);
      else if (hc.v == 2) col *= vec3(0.90, 0.98, 1.00);
      col *= mix(vec3(0.92, 0.98, 1.02), vec3(1.07, 1.03, 0.90), warm);
      if (hc.mat == 6 || hc.mat == 7) col = mix(col, dot(col, vec3(0.3, 0.6, 0.1)) * vec3(0.98, 1.0, 0.60), 0.62);   // maquis on dry ground: dusty olive
    }
  } else if (topFace) {
    int m = hc.mat;
    bool fleck = hc.v == 0 && dthA > 0.75;
    if (m == 1) col = TWET[clamp(L - 1, 0, 2)];
    else if (m == 2) col = TSAND[clamp(L - 1 + (fleck ? 1 : 0), 0, 2)];
    else if (m == 3) col = TSAND[clamp(L, 0, 2)];
    else if (m == 4) col = TGRASS[clamp(L - 1 + (fleck ? 1 : 0), 0, 4)];
    else if (m == 5) col = TGRASS[clamp(L + (fleck ? 1 : 0), 0, 4)];
    else if (m == 6) col = TDRY[clamp(L - 1 + (fleck ? 1 : 0), 0, 2)];
    else if (m == 7) col = TEARTH[clamp(L - 1, 0, 2)];
    else if (m == 8) {
      // bare rock is jointed: dark cracks wander across it, and it breaks into slabs that each catch the light a little differently
      float crack = abs(vnoise(hw * 0.19 + 3.0) - 0.5), crack2 = abs(vnoise(hw * 0.23 + vec2(40.0, 9.0)) - 0.5);
      int rk = (min(crack, crack2) < 0.028 ? -1 : 0) + (hash(floor(hw * 0.16 + vec2(vnoise(hw * 0.05) * 2.0)) + 7.7) > 0.6 ? 1 : 0) - 1;
      col = limestone(hw) ? TLIME[clamp(L + 2 + rk + (fleck ? -1 : 0), 0, 5)] : TROCK[clamp(L + rk + 1 + (fleck ? -1 : 0), 0, 3)];
    }
    else if (m == 9) {
      col = TRIVER[shade > 0.5 ? 0 : 1];
      if (hash(floor(hw / 2.0) + floor(uTime * 1.5)) > 0.94) col = TRIVER[2];   // glints on the current
    }
    else if (m == 10) col = TMUD[clamp(L - 1, 0, 2)];
    else if (m == 11) col = TFLOWER[hc.v];
    else col = mix(TGRASS[clamp(L - 1, 0, 4)], TROCK[clamp(L, 0, 3)], fleck ? 0.6 : 0.25);
    if (m == 4 || m == 5 || m == 6 || m == 12) {
      col *= m == 6 ? mix(vec3(0.95), vec3(1.04, 1.02, 0.94), warm) : mix(vec3(0.90, 0.97, 1.00), vec3(1.10, 1.04, 0.86), warm);   // the reach it lies in
      col *= mix(vec3(0.93, 0.95, 0.94), vec3(1.05, 1.04, 0.98), pv);            // patches within it
      col = mix(col, vec3(0.66, 0.70, 0.56), clamp((hc.g - 14.0) / 60.0, 0.0, 0.30));   // thinner and paler on the heights
    } else if (m == 2 || m == 3 || m == 7 || m == 8) col *= mix(0.95, 1.04, pv);
  } else {
    // the faces the camera sees: sand banks, a lip of turf over earth, rock in the tall cliffs
    int m = hc.mat;
    float below = hc.g - fz;
    // which way the face looks: down the slope of the ground it is the edge of
    vec2 gs = vec2(cell(hw + vec2(2.0, 0.0)).g - cell(hw - vec2(2.0, 0.0)).g,
                   cell(hw + vec2(0.0, 2.0)).g - cell(hw - vec2(0.0, 2.0)).g);
    vec2 fn = dot(gs, gs) > 0.01 ? normalize(normalize(-gs) + view * 0.35) : view;
    float sl = 0.58 + 0.42 * dot(fn, uSun) - shade * 0.12 + (dth - 0.5) * 0.10;
    int base = sl > 0.86 ? 4 : sl > 0.64 ? 3 : sl > 0.40 ? 2 : 1;
    // strata: bands a few px tall that wander up and down along the cliff, each its own shade
    float sz = fz + vnoise(hw * 0.07) * 3.0 + vnoise(hw * 0.021 + 4.0) * 5.0;
    float band = floor(sz / 3.0), inBand = sz - band * 3.0;
    float bh = hash(vec2(band, floor(dot(hw, vec2(0.031, 0.027)))));
    int off = bh < 0.22 ? -1 : bh > 0.80 ? 1 : 0;
    if (inBand > 2.0) off += 1;                                     // the ledge at the top of each band catches the light
    else if (inBand < 0.9 && bh > 0.4) off -= 1;                    // and throws a line of shadow under it
    vec2 cc = floor(hw * 0.6);
    if (hash(cc + band * 17.0) > 0.86) off -= 1;                    // cracks down through a band
    if (below < 2.5) off += 1;                                      // the sunlit brow
    if (fz < 1.5 && m != 9) off -= 1;                               // wet at the foot
    bool lime = limestone(hw);
    // moss and creepers hang down from green tops; damp streaks run down from the brow
    bool green = m == 4 || m == 5 || m == 11 || m == 12;
    float vine = hash(floor(hw * 0.8) + 3.1);
    bool creeper = green && vine > 0.62 && below < (vine - 0.62) * 34.0;
    bool moss = green && vnoise(hw * 0.25 + vec2(0.0, fz * 0.35)) > 0.74;
    bool streak = !green && hash(cc + 9.7) > 0.88 && below < 10.0;
    if (m <= 3) col = TSAND[0] * (L == 0 ? 0.88 : 1.0);
    else if (below < 1.0 && m != 7 && m != 8 && m != 10) col = m == 6 ? TDRY[0] : TGRASS[clamp(L - 1, 0, 1)];   // the turf's edge
    else if (m == 8 || (hc.g > 5.0 + vnoise(hw * 0.12) * 7.0 && below > 1.0 + vnoise(hw * 0.3 + 7.0) * 2.0)) {   // rock shows through where the bank is tall
      int i = clamp(base + off, 0, 5);
      col = lime ? TLIME[i] : TCLIFF[i];
      if (creeper) col = TLEAF[clamp(base - 1 + (vine > 0.9 ? 1 : 0), 0, 3)];
      else if (moss) col = mix(col, TGRASS[clamp(base - 2, 0, 1)], 0.65);
      else if (streak) col *= 0.86;
    } else {
      col = TEARTH[clamp(base - 1 + min(off, 1), 0, 2)] * 0.92;
      if (creeper) col = TLEAF[clamp(base - 1, 0, 3)];
    }
  }
  // the rivers are left to the water shader: tell it how shaded, how near the bank and how far from the sea
  if (!canopy && topFace && hc.mat == 9) {
    float dry = 0.0;
    for (int i = 0; i < 4; i++) {
      vec2 d = vec2(i == 0 ? 2.0 : i == 1 ? -2.0 : 0.0, i == 2 ? 2.0 : i == 3 ? -2.0 : 0.0);
      dry += cell(hw + d).mat == 9 ? 0.0 : 0.25;
    }
    return vec4(shade, dry, clamp(-coast(hw) / 70.0, 0.0, 1.0), 0.7);
  }
  // drawn like a sprite and inked round its coast like the cays: 0.75 at art density, 0.81 at double
  return vec4(col, uDen > 1.5 ? 0.81 : 0.75);
}

void main() {
  vec2 px;
  ivec2 ip;
  if (uGrid == 1) {
    vec2 fa = vec2(gl_FragCoord.x, uTargetH - gl_FragCoord.y) / uPix;
    px = floor(fa - uAnchor) + uAnchor + 0.5;
    ip = ivec2(floor(fa - uAnchor));
  } else if (uGrid == 2) {
    // one texel per art pixel of the canvas's grid, with a pixel's border all round
    ip = ivec2(int(gl_FragCoord.x) - 1, int(uTargetH) - 2 - int(gl_FragCoord.y));
    px = (vec2(ip) + 0.5) / uDen + uAnchor;
  } else if (uGrid == 3) {
    // into the ring the land is kept in: each land pixel is counted from the world's anchor point,
    // so it holds the same ground however the camera moves (see Renderer._landRing)
    ip = ivec2(gl_FragCoord.xy) + uGOff;
    px = uS + (vec2(ip) + 0.5) / uDen;
  } else {
    px = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y);
    ip = ivec2(gl_FragCoord.xy);
  }
  vec2 w = toWorld(px);

  float raw = rawDist(w);
  if (uMode == 1) {
    // the shallows reach out about 130 art px from the shore
    if (raw > 160.0) discard;
    float d = coast(w);
    float v;
    v = clamp(1.0 - d / 130.0, 0.0, 1.0);
    o = vec4(0.0, 0.0, v, 1.0);
    return;
  }
  if (uTerrain == 1) {
    // land standing 60 px tall can reach this far up the screen from its shore
    if (raw > 20.0 + 60.0 / uSquash) discard;
    o = terrain(px, ip);
    if (o.a == 0.0) discard;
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


// The land layer drawn at art resolution (LAND_FS with uGrid 2), laid onto the
// canvas a whole art pixel at a time, exactly where uGrid 1 would have drawn it.
export const LAND_BLIT_FS = `#version 300 es
precision highp float;
uniform sampler2D uLand;
uniform vec2 uLandSize;
uniform float uPix;
uniform float uTargetH;
uniform vec2 uAnchor;
uniform float uDen;
uniform int uRing;       // 0: uLand is the screen's land layer; else the ring of that many texels a side (Renderer._landRing)
uniform vec2 uS;         // the ring: where the world's anchor point lies on the screen, art px
uniform vec2 uMid;       // the camera, as LAND_FS has it, to find the world point under a pixel
uniform vec2 uCam;
uniform vec2 uCamRot;
uniform float uSquash;
uniform vec2 uSwell;     // the clouds drift with the swell, as their shadows on the sea do
uniform float uTime;
uniform sampler2D uMask; // R: the shadows the stacks throw (the water's mask), for those that fall on the land
uniform vec2 uRes;       // the view in art px, and the mask's buffer
uniform vec2 uBuf;
out vec4 o;
${WATER_NOISE}
// The clouds' shadows cross the land as they cross the sea: the same clouds (WATER_FIELD_FS), on the land pixel's own
// grid so the shadow's edge is told in land pixels. The land itself is kept from frame to frame; only this moves.
vec4 clouded(vec4 c, vec2 fa) {
  if (c.a < 0.72) return c;                                  // a river: not a color but word for the water shader
  vec2 q = (floor(fa * uDen) + 0.5) / uDen;
  vec2 r = vec2(q.x - uMid.x, (q.y - uMid.y) / uSquash);
  vec2 w = uCam + vec2(r.x * uCamRot.x - r.y * uCamRot.y, r.x * uCamRot.y + r.y * uCamRot.x);
  float cloud = smoothstep(0.50, 0.72, fbm((w + uSwell * uTime * 7.0) * 0.0021 + 40.0));
  c.rgb *= mix(vec3(1.0), vec3(0.74, 0.78, 0.84), cloud);
  // what stands on the land throws its shadow on it: a wall, a house, a ship close under the beach
  float shade = step(0.4, texture(uMask, vec2(q.x, uRes.y - q.y) / uBuf).r);
  c.rgb *= mix(vec3(1.0), vec3(0.66, 0.70, 0.80), shade * (1.0 - cloud * 0.5));
  return c;
}
void main() {
  vec2 fa = vec2(gl_FragCoord.x, uTargetH - gl_FragCoord.y) / uPix;
  if (uRing > 0) {
    ivec2 g = ivec2(floor((fa - uS) * uDen)) & (uRing - 1);   // a power of two: & wraps negative indices too
    vec4 c = texelFetch(uLand, g, 0);
    if (c.a == 0.0) discard;
    o = clouded(c, fa);
    return;
  }
  ivec2 a = ivec2(floor((fa - uAnchor) * uDen));
  ivec2 t = ivec2(a.x + 1, int(uLandSize.y) - 2 - a.y);
  if (t.x < 0 || t.y < 0 || t.x >= int(uLandSize.x) || t.y >= int(uLandSize.y)) discard;
  vec4 c = texelFetch(uLand, t, 0);
  if (c.a == 0.0) discard;
  o = clouded(c, fa);
}`;
