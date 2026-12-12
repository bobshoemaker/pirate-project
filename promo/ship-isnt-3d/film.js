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
  its: cue("we're making"), pictures: cue('a hundred and sixteen'), stacked: cue('stacked like'),
  p1: cue("you can't really"), f1: cue('but if you rotate'), restack: cue('and stack them'),
  p2: cue('the problem is'), f2: cue('so every slice'), twin: cue('hidden twin'), tells: cue('that tells'), faces: endOf('is facing'),
  p3: cue('but the sails'), f3: cue("so we've got"),
  p4: cue("and she'd just"), f4: cue('if the sea'), shadow: cue('her shadow'), foam: cue('a bit of foam'),
  pay: cue('a hundred and sixteen', 1), zero: cue('not one'), and: cue('there are twelve'), fight: cue('sail out'), follow: cue('follow along'),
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

// ---- the ships -----------------------------------------------------------------------------
const FLEET = ['brig', 'sloop', 'schooner', 'xebec', 'junk', 'dhow', 'fluyt', 'brigantine', 'piragua', 'trader', 'galleon'];
const NAMES = { brig: 'Brig', sloop: 'Sloop', schooner: 'Schooner', xebec: 'Xebec', junk: 'Junk', dhow: 'Dhow', fluyt: 'Fluyt', brigantine: 'Brigantine', piragua: 'War canoe', trader: 'Trader', galleon: 'Galleon', frigate: 'Frigate' };
const gl = new FilmGL($('c'));
gl.resize(W, H);
for (const art of ['frigate', ...FLEET]) gl.addShip(await loadShip(art));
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

// ---- the fights: frames of the real game, taken by battle.js (battle/clips.json says how many of each there are) ----
const CLIPS = { a: { n: 0, frames: [] }, b: { n: 0, frames: [] } };
try {
  const meta = await (await fetch('battle/clips.json')).json();
  for (const k of ['a', 'b']) {
    CLIPS[k].n = meta[k]?.n || 0;
    CLIPS[k].frames = await Promise.all(Array.from({ length: CLIPS[k].n }, (_, i) => new Promise((res, rej) => {
      const im = new Image(); im.onload = () => res(im); im.onerror = rej; im.src = `battle/${k}_${String(i).padStart(3, '0')}.png`;
    })));
  }
} catch (e) { console.warn('No battle clips: the film runs without them', e); }
const CROP = [90, 30, 360, 640];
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
  ['This pirate ship', 3], ["isn't actually <b>3D.</b>", 3], ["We're making", 2], ['a pirate game,', 3], ['and every ship in it', 5], ['is a stack of', 4], ['flat drawings.', 2],
  ["This one's", 2], ['<b>116</b> of them,', 6], ['stacked like', 2], ['sliced bread.', 2],
  ["You can't really", 3], ['rotate pixel art,', 3], ['but if you rotate', 4], ['every slice', 2], ['and stack them', 3], ['back up,', 2], ['the whole ship <b>turns.</b>', 4],
  ['The problem is', 3], ['it looks totally flat', 4], ['that way,', 2], ["like there's no sun.", 4],
  ['So every slice', 3], ['has a <b>hidden twin</b>', 4], ['that tells the light', 4], ['which way', 2], ['each pixel is facing.', 4],
  ['That helps,', 2], ['but the sails', 3], ['still look like plywood,', 4], ["so we've got wind", 4], ['rippling through', 2], ['the cloth.', 2],
  ["And she'd just sit", 4], ['on the water', 3], ['like a sticker', 3], ["if the sea didn't", 4], ['draw her shadow', 3], ['and a bit of foam.', 5],
  ["So that's", 2], ['<b>116</b> flat pictures,', 6], ['and <b>not one</b>', 3], ['3D model.', 2],
  ['There are', 2], ['<b>twelve ships</b>', 2], ['like this in the game,', 5], ['and the whole point', 4], ['is to sail out,', 4], ['grab what you can,', 4], ['and make it home <b>alive.</b>', 5],
  ['Follow along', 2], ['if you want to', 4], ['watch us build it.', 4],
];
const CAPS = [];
{ let i = 0; for (const [html, n] of CHUNKS) { CAPS.push({ html, s: words[i].s, e: words[i + n - 1].e }); i += n; } if (i !== words.length) throw new Error('Captions count ' + i + ' words, the narration has ' + words.length); }
for (let i = 0; i < CAPS.length; i++) CAPS[i].e = i + 1 < CAPS.length ? Math.min(CAPS[i + 1].s, CAPS[i].e + 0.45) : CAPS[i].e + 0.5;

const CARDS = [
  { p: T.p1, f: T.f1, end: T.p2, problem: "Pixel art can't rotate", fix: 'Rotate every slice. Restack.' },
  { p: T.p2, f: T.f2, end: T.p3, problem: 'Looks flat: no sun', fix: 'A hidden twin for every slice' },
  { p: T.p3, f: T.f3, end: T.p4, problem: 'Sails like plywood', fix: 'Wind in the cloth' },
  { p: T.p4, f: T.f4, end: T.pay, problem: 'Sits like a sticker', fix: 'Shadow and foam' },
];

const show = (el, on) => { el.style.display = on ? '' : 'none'; };
const pop = (t, at, d = 0.18) => 0.6 + 0.4 * out(ramp(t, at, at + d));          // a scale that pops in

const SUN_A = Math.atan2(-0.62, -0.78);

// ---- a frame ----------------------------------------------------------------------------------
const FLIP0 = T.and + 0.05, FLIP = (T.fight - 0.05 - FLIP0) / FLEET.length;      // the other eleven, one after another

function shipState(t, i) {
  const st = { yaw: YAW[i], drift: [DRIFT[i * 2], DRIFT[i * 2 + 1]], time: t, lively: 0.6, set: 1, px: 1, wind: 1 };
  const WHOLE = [W / 2, H * 0.60, 2.5], TOWER = [W / 2, H * 0.855, 1.6];
  if (t < T.p1) {                                   // the hook: she comes apart, the file runs past, she closes
    const t0 = CLIPS.a.n ? T.its - 0.12 : 0.25;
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
  } else {                                          // and the other eleven
    st.cam = WHOLE;
    st.lively = 0.8;
  }
  return st;
}

window.seek = (t) => {
  const i = Math.min(N - 1, Math.round(t * FPS));
  const st = shipState(t, i);
  const k = t >= FLIP0 && t < T.fight - 0.05 ? Math.min(FLEET.length - 1, Math.floor((t - FLIP0) / FLIP)) : -1;
  const art = k < 0 ? 'frigate' : FLEET[k];
  gl.use(art);
  if (k >= 0) {                                      // each drops in with a little bounce
    const u = (t - FLIP0) - k * FLIP;
    st.cam = [W / 2, H * 0.60 - 14 * (1 - out(u / 0.12)), 2.5 * (art === 'galleon' ? 0.92 : art === 'piragua' ? 1.25 : 1)];
  }
  gl.draw(st);

  // --- the game itself: a fight under the hook, and another to end on ---
  const ca = CLIPS.a.n && t < T.its - 0.12, cb = CLIPS.b.n && t >= T.fight - 0.05;
  show(clipC, ca || cb);
  if (ca || cb) {
    const c = ca ? CLIPS.a : CLIPS.b, f = Math.round((ca ? t : t - (T.fight - 0.05)) * FPS);
    clipG.imageSmoothingEnabled = false;
    clipG.drawImage(c.frames[Math.min(c.n - 1, Math.max(0, f))], ...CROP, 0, 0, W, H);      // closer in on the two ships
  }
  const flash = $('flash'), fa = CLIPS.a.n ? 1 - ramp(t, T.its - 0.12, T.its + 0.1) : 0, fb = CLIPS.b.n ? 1 - ramp(t, T.fight - 0.05, T.fight + 0.15) : 0;
  const fl = t >= T.its - 0.12 && t < T.its + 0.1 ? fa : t >= T.fight - 0.05 && t < T.fight + 0.15 ? fb : 0;
  show(flash, fl > 0); flash.style.opacity = fl;

  // --- the words over her ---
  const title = $('title');
  show(title, t < T.its - 0.12);
  title.innerHTML = "This ship<br>isn't <b>3D</b>";

  const strip = $('strip'), sOn = t >= T.stacked - 0.15 && t < T.p1 - 0.5;
  show(strip, sOn);
  if (sOn) drawStrip((t - (T.stacked - 0.15)) * 1100 - sc.width);

  const count = $('count'), cOn = t >= T.its + 0.5 && t < T.p1 - 0.5;
  show(count, cOn);
  if (cOn) count.innerHTML = `${Math.round(1 + 115 * ease(ramp(t, T.its + 0.5, T.pictures + 0.9)))}<small>flat pictures</small>`;

  const card = $('card'), ci = CARDS.findIndex((c) => t >= c.p && t < c.end);
  show(card, ci >= 0);
  show($('tick'), false);
  if (ci >= 0) {
    const c = CARDS[ci], fixed = t >= c.f;
    card.querySelector('.tag').className = 'tag ' + (fixed ? 'fix' : 'problem');
    card.querySelector('.tag').textContent = fixed ? `Fix ${ci + 1} of 4` : `Problem ${ci + 1} of 4`;
    card.querySelector('.txt').textContent = fixed ? c.fix : c.problem;
    card.querySelector('.plate').style.transform = `scale(${pop(t, fixed ? c.f : c.p)})`;
    card.querySelector('.plate').style.borderColor = fixed ? '#7be07b' : '#ff5a47';
    [...$('dots').children].forEach((d, j) => { d.className = j < ci || (j === ci && t >= c.end - 0.7) ? 'done' : j === ci ? 'now' : ''; });
  }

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

  const fleet = $('fleet');
  show(fleet, k >= 0 && !cb);
  if (k >= 0) fleet.innerHTML = `${NAMES[art]}<small>ship ${k + 2} of 12</small>`;

  const end = $('end'), eOn = t >= T.follow - 0.1;
  show(end, eOn);
  if (eOn) { end.querySelector('.plate').innerHTML = "Follow: we're building<br>this pirate game"; end.querySelector('.plate').style.transform = `scale(${pop(t, T.follow - 0.1)})`; }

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
