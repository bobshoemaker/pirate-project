/**
 * "This ship isn't 3D": the film's timeline. Every cue is taken from the narration's word timings (audio/vo.json),
 * so a new recording re-times the film. window.seek(t) draws the frame at t seconds; capture.js steps through it.
 */
import { FilmGL, loadShip } from '../../src/client/shipsea.js';
import manifest from '../../assets/manifest.js';

const W = 540, H = 960, FPS = 30;
const $ = (id) => document.getElementById(id);
const words = await (await fetch('audio/vo.json')).json();
const norm = (s) => s.toLowerCase().replace(/[^a-z0-9']/g, '');
/** When a phrase starts (nth time it is said). */
function cue(phrase, nth = 0) {
  const want = phrase.split(/\s+/).map(norm);
  for (let i = 0, seen = 0; i <= words.length - want.length; i++) {
    if (want.every((w, k) => norm(words[i + k].w) === w) && seen++ === nth) return words[i].s;
  }
  throw new Error('No cue: ' + phrase);
}
const endOf = (phrase, nth = 0) => { const want = phrase.split(/\s+/); const t = cue(phrase, nth); const i = words.findIndex((w) => w.s === t); return words[i + want.length - 1].e; };

const T = {
  always: cue("i've always"), this: cue('and this ship'), isnt: cue("isn't actually"), shes: cue("she's a stack"), pictures: cue('a hundred and sixteen'), stacked: cue('stacked like'),
  p1: cue("you can't really"), f1: cue('but if you rotate'), restack: cue('and stack them'),
  p2: cue('the problem is'), f2: cue('so every slice'), twin: cue('hidden twin'), tells: cue('that tells'), faces: endOf('is facing'),
  p3: cue('but the sails'), f3: cue("so i've got"),
  p4: cue("and she'd just"), f4: cue('if the sea'), shadow: cue('her shadow'), foam: cue('a bit of foam'),
  pay: cue('a hundred and sixteen', 1), zero: cue('not one'), and: cue("and it's not"), house: cue('every house'), fort: cue('every fort'), barrels: cue('even the barrels'), same: cue('are stacked'),
  whole: cue('the whole point'), grab: cue('grab what'), follow: cue('follow along'),
  last: words[words.length - 1].e,
};
export const DURATION = T.last + 1.3;
window.DURATION = DURATION; window.FPS = FPS;

// ---- helpers -------------------------------------------------------------------------------
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const ease = (x) => { x = clamp(x); return x * x * (3 - 2 * x); };
const out = (x) => 1 - Math.pow(1 - clamp(x), 3);
const ramp = (t, a, b) => clamp((t - a) / (b - a));
/** A value through keys [[t, v], ...], eased between them. v may be a number or an array. */
function key(t, keys) {
  if (t <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i++) {
    if (t <= keys[i][0]) {
      const [t0, a] = keys[i - 1], [t1, b] = keys[i], k = ease((t - t0) / (t1 - t0));
      return Array.isArray(a) ? a.map((v, j) => v + (b[j] - v) * k) : a + (b - a) * k;
    }
  }
  return keys[keys.length - 1][1];
}

// ---- the ship, and what else in the game is a stack: houses, the pieces of a fort, cargo adrift ---------------
// [model, x, the word it comes in on, how long after it, how far round it stands]; a row is [the ground's y, scale, ...]
const SHELF = [
  [352, 2.4, ['poi_house_tile_2', 72, 'house', 0, 0.3], ['poi_house_thatch_3', 205, 'house', 0.08, 1.4], ['poi_house_white_1', 335, 'house', 0.16, 2.3], ['poi_house_timber_4', 468, 'house', 0.24, -0.5]],
  [562, 2.3, ['poi_keep_stone_1', 84, 'fort', 0, 0.5], ['poi_tower_sand_1', 198, 'fort', 0.07, 0], ['poi_gate_brick', 288, 'fort', 0.14, 1.9], ['poi_bastion_laterite', 386, 'fort', 0.21, 0.8], ['poi_rampart_stone_gun', 482, 'fort', 0.28, -1.2]],
  [652, 3.3, ['flotsam_cask', 48, 'barrels', 0, 0], ['flotsam_keg', 132, 'barrels', 0.03, 1.1], ['flotsam_crate_cask', 222, 'barrels', 0.06, 0.4], ['poi_crates', 316, 'barrels', 0.09, 2.0], ['poi_boat', 408, 'barrels', 0.12, 0.9], ['poi_well', 494, 'barrels', 0.15, 0]],
].flatMap(([y, k, ...row]) => row.map(([art, x, word, late, turn]) => ({ art, x, y, k, word, late, turn })));
const gl = new FilmGL($('c'));
gl.resize(W, H);
for (const art of ['frigate', ...SHELF.map((q) => q.art)]) gl.addShip(await loadShip(art));
const TOP = gl.models.frigate.top;

// the real strip, for the band across the top and the inset: slices as they lie in assets/frigate.png
const fm = manifest.frigate;
const stripImg = await new Promise((res) => { const i = new Image(); i.onload = () => res(i); i.src = new URL('../../' + fm.file, import.meta.url).href; });
const SK = 1.25, SFROM = 8, SN = 44;
const sc = $('stripc'); sc.width = Math.ceil(1080 / SK); sc.height = fm.h; sc.style.width = sc.width * SK + 'px'; sc.style.height = fm.h * SK + 'px';
const sg = sc.getContext('2d');
/** The strip's slices, side by side as they lie in the file, slid x strip px to the left. */
function drawStrip(x) {
  sg.clearRect(0, 0, sc.width, sc.height);
  for (let k = 0; k < SN; k++) {
    const z = SFROM + k, at = k * fm.w - x;
    if (at > sc.width || at < -fm.w) continue;
    sg.drawImage(stripImg, (z % fm.cols) * fm.w, Math.floor(z / fm.cols) * fm.h, fm.w, fm.h, Math.round(at), 0, fm.w, fm.h);
  }
}
const ic = $('insetc'); ic.width = fm.w; ic.height = fm.h; ic.style.width = fm.w * 2 + 'px'; ic.style.height = fm.h * 2 + 'px';
ic.getContext('2d').drawImage(stripImg, 0, 0, fm.w, fm.h, 0, 0, fm.w, fm.h);

// ---- the game itself: two fights (a, b: battle.cjs), the sea's own life beside her (c the dolphins, d the whale:
// sealife.cjs), and her sailing past a town and a castle (e, f: ashore.cjs). battle/clips.json says how many frames
// there are of each. ----
const CLIPS = Object.fromEntries([...'abcdef'].map((k) => [k, { n: 0, frames: [] }]));
try {
  const meta = await (await fetch('battle/clips.json')).json();
  for (const k of Object.keys(CLIPS)) {
    CLIPS[k].n = meta[k]?.n || 0;
    CLIPS[k].frames = await Promise.all(Array.from({ length: CLIPS[k].n }, (_, i) => new Promise((res, rej) => {
      const im = new Image(); im.onload = () => res(im); im.onerror = rej; im.src = `battle/${k}_${String(i).padStart(3, '0')}.png`;
    })));
  }
} catch (e) { console.warn('No clips of the game: the film runs without them', e); }
const CROP = [90, 30, 360, 640], FULL = [0, 0, 540, 960];      // the fights are shown closer in; the sea life as it was taken
const clipC = $('clip'), clipG = clipC.getContext('2d');
clipC.width = W; clipC.height = H;

// ---- the turn and the water's drift, summed a frame at a time so that seeking is exact ----------
const rate = (t) => {
  if (t < T.p1) return 0.42;
  if (t < T.f1) return key(t, [[T.p1, 0.42], [T.p1 + 0.3, 3.4], [T.f1 - 0.2, 3.4], [T.f1 + 0.3, 1.0]]);
  if (t < T.p2) return 1.0;
  if (t < T.tells) return 0.28;
  if (t < T.p3) return key(t, [[T.tells, 0.28], [T.tells + 0.5, 1.5], [T.p3 - 0.4, 1.5], [T.p3, 0.2]]);
  if (t < T.p4) return 0.10;
  if (t < T.pay) return 0.16;
  return 0.55;
};
const speed = (t) => (t >= T.p3 && t < T.pay ? 9 : t < T.p1 ? 5 : 3);     // art px a second the water slides past her
const N = Math.ceil(DURATION * FPS) + 2;
const YAW = new Float32Array(N), DRIFT = new Float32Array(N * 2);
YAW[0] = 0.95;
for (let i = 1; i < N; i++) {
  const t = (i - 1) / FPS;
  YAW[i] = YAW[i - 1] + rate(t) / FPS;
  DRIFT[i * 2] = DRIFT[i * 2 - 2] + -Math.sin(YAW[i]) * speed(t) / FPS;
  DRIFT[i * 2 + 1] = DRIFT[i * 2 - 1] + Math.cos(YAW[i]) * speed(t) / FPS;
}

// ---- captions: sense units, counted off against the words -------------------------------------
const CHUNKS = [
  ['<b>Day one</b>', 2], ['of building', 2], ['the pirate game', 3], ["I've always wanted.", 3], ['And this ship', 3], ["isn't actually <b>3D.</b>", 3],
  ["She's a stack", 3], ['of flat drawings,', 3], ['<b>116</b> of them,', 6], ['stacked like', 2], ['sliced bread.', 2],
  ["You can't really", 3], ['rotate pixel art,', 3], ['but if you rotate', 4], ['every slice', 2], ['and stack them', 3], ['back up,', 2], ['the whole ship <b>turns.</b>', 4],
  ['The problem is', 3], ['it looks totally flat', 4], ['that way,', 2], ["like there's no sun.", 4],
  ['So every slice', 3], ['has a <b>hidden twin</b>', 4], ['that tells the light', 4], ['which way', 2], ['each pixel is facing.', 4],
  ['That helps,', 2], ['but the sails', 3], ['still look like plywood,', 4], ["so I've got wind", 4], ['rippling through', 2], ['the cloth.', 2],
  ["And she'd just sit", 4], ['on the water', 3], ['like a sticker', 3], ["if the sea didn't", 4], ['draw her shadow', 3], ['and a bit of foam.', 5],
  ["So that's", 2], ['<b>116</b> flat pictures,', 6], ['and <b>not one</b>', 3], ['3D model.', 2],
  ["And it's not", 3], ['just the ships.', 3], ['Every <b>house,</b>', 2], ['every <b>fort,</b>', 2], ['even the <b>barrels</b>', 3], ['are stacked', 2], ['the same way.', 3],
  ['The whole point', 3], ['is to sail out,', 4], ['grab what you can,', 4], ['and make it home <b>alive.</b>', 5],
  ['Follow along', 2], ['for <b>day two.</b>', 3],
];
const CAPS = [];
{ let i = 0; for (const [html, n] of CHUNKS) { CAPS.push({ html, s: words[i].s, e: words[i + n - 1].e }); i += n; } if (i !== words.length) throw new Error('Captions count ' + i + ' words, the narration has ' + words.length); }
for (let i = 0; i < CAPS.length; i++) CAPS[i].e = i + 1 < CAPS.length ? Math.min(CAPS[i + 1].s, CAPS[i].e + 0.45) : CAPS[i].e + 0.5;

const show = (el, on) => { el.style.display = on ? '' : 'none'; };
const pop = (t, at, d = 0.18) => 0.6 + 0.4 * out(ramp(t, at, at + d));          // a scale that pops in

const SUN_A = Math.atan2(-0.62, -0.78);

// ---- a frame ----------------------------------------------------------------------------------
const SHELF_TOP = [W / 2, 176, 1.0];      // where the frigate goes, to head the shelf

function shipState(t, i) {
  const st = { yaw: YAW[i], drift: [DRIFT[i * 2], DRIFT[i * 2 + 1]], time: t, lively: 0.6, set: 1, px: 1, wind: 1 };
  const WHOLE = [W / 2, H * 0.60, 2.5], TOWER = [W / 2, H * 0.855, 1.6];
  if (t < T.p1) {                                   // the hook: she comes apart, the file runs past, she closes
    const t0 = T.isnt - 0.1;
    const open = ramp(t, t0, t0 + 1.5), shut = ramp(t, T.p1 - 0.6, T.p1 - 0.12);
    st.spread = 4.2; st.explode = ease(open) * (1 - ease(shut));
    st.cam = key(t, [[t0, [W / 2, H * 0.60, 2.7]], [t0 + 1.5, TOWER], [T.p1 - 0.6, TOWER], [T.p1 - 0.1, WHOLE]]);
    st.flat = [0.05, 0.13, 0.19, 0.55 * st.explode];
  } else if (t < T.f1) {                            // problem 1: one flat picture, spun like a coaster
    st.lift = 1 - out(ramp(t, T.p1, T.p1 + 0.3));
    st.cam = key(t, [[T.p1, WHOLE], [T.p1 + 0.4, [W / 2, H * 0.55, 3.0]]]);
    st.shadow = 1 - ramp(t, T.p1, T.p1 + 0.3);
  } else if (t < T.p2) {                            // fix 1: the slices come down onto her, one on another, as she turns
    const z = key(t, [[T.f1, 40], [T.f1 + 0.25, 40], [T.restack + 0.75, TOP + 30]]);      // her lowest slices are down from the start
    st.build = { z, band: 26, fall: 300, side: 0 };
    st.cam = key(t, [[T.f1, [W / 2, H * 0.55, 3.0]], [T.f1 + 0.5, WHOLE]]);
    st.shadow = ramp(t, T.f1 + 0.3, T.restack);
  } else if (t < T.p3) {                            // 2: no light; her hidden twin wipes across; then the sun
    const CLOSE = [W / 2, H * 0.635, 3.0];
    st.cam = key(t, [[T.p2, WHOLE], [T.p2 + 0.5, CLOSE]]);
    const w = ramp(t, T.f2 + 0.25, T.twin + 0.75);
    st.wipe = t < T.tells ? ease(w) * (W + 4) - 2 : 1e6;
    const sun = ease(ramp(t, T.tells, T.tells + 0.45));
    st.lit = t < T.tells ? 0 : sun;
    st.normals = t < T.tells ? [1, 0] : 1 - sun;
    // and the sun goes once round her, to show the light is worked out and not painted on
    const a = SUN_A + 6.2832 * ease(ramp(t, T.tells + 0.5, T.p3 - 0.25));
    st.sun = [Math.cos(a), Math.sin(a)];
    st.sunOn = t >= T.tells + 0.15;
  } else if (t < T.p4) {                            // 3: no wind in her canvas; then it runs through it
    st.cam = key(t, [[T.p3, [W / 2, H * 0.635, 3.0]], [T.p3 + 0.6, [W / 2, H * 0.80, 3.7]]]);
    st.wind = t < T.f3 ? 0 : 1;
    st.lively = t < T.f3 ? 0.6 : key(t, [[T.f3, 4.2], [T.f3 + 1.6, 4.2], [T.p4 - 0.3, 1.6]]);
  } else if (t < T.pay) {                           // 4: no shadow, no foam; then the water reads her lowest slices
    st.cam = key(t, [[T.p4, [W / 2, H * 0.80, 3.7]], [T.p4 + 0.6, [W / 2, H * 0.60, 3.3]]]);
    st.shadow = ease(ramp(t, T.shadow - 0.1, T.shadow + 0.35));
    st.foam = ease(ramp(t, T.foam - 0.1, T.foam + 0.4));
    st.lively = 0.9;
  } else if (t < T.and) {                           // the payoff: apart once more, and shut
    const open = ramp(t, T.pay, T.pay + 0.7), shut = ramp(t, T.zero - 0.12, T.zero + 0.22);
    st.spread = 4.2; st.explode = out(open) * (1 - out(shut));
    st.cam = key(t, [[T.pay, [W / 2, H * 0.60, 3.3]], [T.pay + 0.7, TOWER], [T.zero - 0.12, TOWER], [T.zero + 0.25, WHOLE]]);
    st.flat = [0.05, 0.13, 0.19, 0.55 * st.explode];
  } else {                                          // and not only her: she goes up to head a shelf of the game's other stacks
    const k = ease(ramp(t, T.and, T.and + 0.7));
    st.cam = key(t, [[T.and, WHOLE], [T.and + 0.7, SHELF_TOP]]);
    st.flat = [0.05, 0.13, 0.19, k]; st.shadow = 1 - k; st.foam = 1 - k;
    st.lively = 0.8;
  }
  return st;
}

/** A thing on the shelf at t: nothing until its word, then its slices come down one on another. */
function shelfState(q, t, i) {
  const t0 = T[q.word] - 0.12 + q.late, top = gl.models[q.art].top;
  if (t < t0) return { art: q.art, hide: true, cam: [q.x, q.y, q.k], yaw: 0 };
  return { art: q.art, cam: [q.x, q.y, q.k], yaw: YAW[i] * 1.6 + q.turn, time: t, px: 1,
    build: { z: (top + 12) * ramp(t, t0, t0 + 0.42), band: 10, fall: 70, side: 0 } };
}

window.seek = (t) => {
  const i = Math.min(N - 1, Math.round(t * FPS));
  const st = shipState(t, i);
  if (t >= T.and) gl.drawAll([...SHELF.map((q) => shelfState(q, t, i)), { art: 'frigate', ...st }]);
  else { gl.use('frigate'); gl.draw(st); }

  // --- the game itself: a fight and then dolphins beside her under the opening line; after the shelf, the same
  // stacks where the game has them (a town, a castle), then another fight and a whale. A later clip takes over from
  // an earlier one; the two at the opening give way to the ship at "and this ship". ---
  const real = CLIPS.e.n || CLIPS.f.n;
  const SEGS = [['a', 0, CROP, T.this - 0.12], ['c', T.always - 0.05, FULL, T.this - 0.12], ['e', T.same - 0.05, FULL], ['f', T.whole - 0.08, FULL],
    ['b', real ? T.grab - 0.05 : T.whole - 0.08, CROP], ['d', T.follow - 0.1, FULL]].filter((q) => CLIPS[q[0]].n);
  const on = SEGS.filter((q) => t >= q[1] && t < (q[3] ?? 1e9)).pop();
  show(clipC, !!on);
  if (on) {
    const c = CLIPS[on[0]], f = Math.round((t - on[1]) * FPS);
    clipG.imageSmoothingEnabled = false;
    clipG.drawImage(c.frames[Math.min(c.n - 1, Math.max(0, f))], ...on[2], 0, 0, W, H);
  }
  // a flash on each cut into or out of the game
  const flash = $('flash'), cut = [...SEGS.map((q) => q[1]), T.this - 0.12].find((c) => c > 0 && t >= c && t < c + 0.2);
  const fl = cut === undefined ? 0 : 1 - ramp(t, cut, cut + 0.2);
  show(flash, fl > 0); flash.style.opacity = fl;

  // --- the words over her ---
  const title = $('title');
  show(title, t < T.this - 0.12);
  title.innerHTML = '<b>Day 1</b>';

  const strip = $('strip'), sOn = t >= T.stacked - 0.15 && t < T.p1 - 0.5;
  show(strip, sOn);
  if (sOn) drawStrip((t - (T.stacked - 0.15)) * 1100 - sc.width);

  const count = $('count'), cOn = t >= T.shes + 0.35 && t < T.p1 - 0.5;
  show(count, cOn);
  if (cOn) count.innerHTML = `${Math.round(1 + 115 * ease(ramp(t, T.shes + 0.35, T.pictures + 0.9)))}<small>flat pictures</small>`;

  const wipe = $('wipe'), wOn = st.wipe !== undefined && st.wipe < W && st.wipe > 0;
  show(wipe, wOn);
  if (wOn) wipe.style.left = Math.round(st.wipe * 2 - 4) + 'px';

  const sunEl = $('sun');
  show(sunEl, !!st.sunOn);
  if (st.sunOn) { sunEl.style.left = Math.round(540 + 400 * st.sun[0] - 45) + 'px'; sunEl.style.top = Math.round(st.cam[1] * 2 - 150 + 400 * st.sun[1] - 45) + 'px'; }

  const inset = $('inset'), iOn = t >= T.f4 + 0.1 && t < T.pay - 0.1;
  show(inset, iOn);
  if (iOn) { inset.style.transform = `scale(${pop(t, T.f4 + 0.1)})`; inset.querySelector('span').textContent = 'the water reads slice 1'; }

  const big = $('big'), bOn = t >= T.zero && t < T.and;
  show(big, bOn);
  if (bOn) { big.innerHTML = 'not one<br>3D model'; big.style.transform = `scale(${pop(t, T.zero)})`; }

  const end = $('end'), eOn = t >= T.follow - 0.1;
  show(end, eOn);
  if (eOn) { end.querySelector('.plate').innerHTML = 'Follow for <b>Day 2</b>'; end.querySelector('.plate').style.transform = `scale(${pop(t, T.follow - 0.1)})`; }

  const cap = $('cap'), c = CAPS.find((q) => t >= q.s && t < q.e);
  show(cap, !!c);
  if (c) { cap.innerHTML = c.html; cap.style.transform = `scale(${pop(t, c.s, 0.1)})`; }
};

await document.fonts.load('700 60px Silkscreen');
await document.fonts.ready;
const q = new URLSearchParams(location.search);
window.seek(Number(q.get('t') || 0));
window.T = T;
window.ready = true;
