// The chart only chooses a destination. The existing departure review owns deployment.
import { bounds, spans, width } from '../../assets/voyage-chart.js';
import { stamp, sizeOf, serpent } from './chartdeco.js';
import { C, BAYER, fbm, hash, text } from './pix.js';
import { Opening, Pix, WASH } from './opening.js';
import { CONDITION_ICONS } from './pixicons.js';

const labels = {
  strait: 'Gibraltar', sound: 'The Sound', pearl: 'Pearl River',
  stmarie: 'Sainte-Marie', cyclades: 'Cyclades', malacca: 'Malacca',
};
const height = spans.length;
const project = (lon, lat) => [(lon - bounds.west) / (bounds.east - bounds.west), (bounds.north - lat) / (bounds.north - bounds.south)];

// The overview is drawn as a chart of 1715, the year the game is set: the coasts as
// Europeans then knew them, inked and hand-coloured on paper, in the game's pixels.
// Only the coastline is baked (tools/build_voyage_chart.mjs); what was not yet known
// is taken off it here.
const lonAt = (x) => bounds.west + (x + 0.5) / width * (bounds.east - bounds.west);
const latAt = (y) => bounds.north - (y + 0.5) / height * (bounds.north - bounds.south);
const xAt = (lon) => Math.round(project(lon, 0)[0] * width), yAt = (lat) => Math.round(project(0, lat)[1] * height);

/**
 * The survey's errors. A chart of 1715 had its latitudes nearly right and its longitudes
 * poorly, each coast drawn from its own pilots' reckoning, and the places its makers
 * knew best (or wanted most) drawn too large. So the coastline (already generalized to
 * plain strokes by the build tool) is bent before it is inked: a slow drift, mostly east
 * and west, a slight wobble of the pen, and a few lands swollen as the old charts swell them. `drift(x, y)` is how far, in chart pixels, the
 * true place of what is drawn at (x, y) lies from it.
 */
const SWELL = [   // lon, lat, radius in degrees, how much larger (smaller if negative), [east-west only]
  [81, 7.5, 5, 0.55],        // Ceylon, the Taprobana of the ancients, always too large
  [137, 36, 9, 0.12],        // Japan, known from the Jesuits' and the Dutch factors' reports (the build tool's brush broadens her too)
  [102, 2, 9, 0.08],         // the Malay peninsula and Sumatra, where the spice ships went
  [47, -19, 8, 0.28],        // Madagascar
  [22, -22, 16, 0.12],       // the south of Africa, too broad
  [16, 64, 9, 0.2],          // Scandinavia
  [47, 22, 9, 0.14],         // Arabia
  [78, 16, 11, -0.14],       // India, a little too slight
  [18, 37, 20, 0.13, true],  // the Mediterranean, drawn too long since Ptolemy
];
function drift(x, y) {
  let dx = (fbm(x / 60, y / 60, 3, 3) - 0.47) * 22 + (fbm(x / 17, y / 17, 5, 2) - 0.47) * 4;
  let dy = (fbm(x / 60, y / 60, 9, 3) - 0.47) * 11 + (fbm(x / 17, y / 17, 13, 2) - 0.47) * 3;
  const px = width / (bounds.east - bounds.west), py = height / (bounds.north - bounds.south);
  for (const [lon, lat, r, k, flat] of SWELL) {
    const cx = (lon - bounds.west) * px, cy = (bounds.north - lat) * py;
    const g = k * Math.exp(-(((x - cx) / (r * px)) ** 2 + ((y - cy) / ((flat ? r * 0.4 : r) * py)) ** 2));
    dx -= g * (x - cx);
    if (!flat) dy -= g * (y - cy);
  }
  return [dx, dy];
}
/** Where a true place falls on the chart as drawn, as fractions of its width and height. */
function drawnAt(lon, lat) {
  const [u, v] = project(lon, lat), tx = u * width, ty = v * height;
  let x = tx, y = ty;
  for (let i = 0; i < 12; i++) { const [dx, dy] = drift(x, y); x = tx - dx; y = ty - dy; }
  return [x / width, y / height];
}

/** How well a coast was charted in 1715: 2 surveyed, 1 guessed at (drawn dotted), 0 not at all. */
function charted(lon, lat) {
  if (lat < -10.5 && lon > 142.5) return 0;                 // New Holland's east coast: Cook, 1770
  if (lat < -31 && lon > 134) return 0;                     // its south coast beyond Nuyts' landfall
  if (lat < -6 && lon > 141) return 0;                      // Torres Strait, unknown, so New Guinea runs into New Holland
  if (lat > 50 && lon > 128) return 1;                      // Okhotsk and Kamchatka, before Bering
  if (lat > 41.3 && lon > 139.6) return 1;                  // Yesso and the isles beyond Japan
  if (lat > 69 && lon > 60) return 1;                       // the Arctic shore of Tartary
  return 2;
}
/** Each coast's wash of colour, as the chart-maker's colourist laid it on (see WASH in opening.js). */
function washOf(lon, lat) {
  if (lat < -8 && lon > 110) return WASH.antilles;                                    // New Holland
  if (lat > 35.5 && (lon < 26 || (lat > 44 && lon < 52))) return WASH.hispaniola;      // Europe
  if (lat < 12 ? lon < 52 : lat < 37.2 && lon < 43.3 - 0.6 * (lat - 12)) return WASH.jamaica;   // Africa
  if (lon < 60 && lat < 32) return WASH.main;                                         // Arabia
  return WASH.cuba;                                                                   // Asia and the Indies
}

let background;
function paintChart() {
  if (background) return background;
  const W = width, H = height, B = 4;                       // B: the frame with its degrees
  const pix = new Pix(W, H);
  const earth = new Uint8Array(W * H);
  spans.forEach((row, y) => {
    for (let i = 0; i < row.length; i += 2) earth.fill(1, y * W + row[i], y * W + row[i + 1]);
  });
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const lon = lonAt(x), lat = latAt(y), i = y * W + x;
    // the Caspian as it was drawn before Peter's survey of 1720: a broad oval
    if (lon > 45 && lon < 56.5 && lat > 35.8 && lat < 48) earth[i] = ((lon - 51.2) / 6.6) ** 2 + ((lat - 42) / 4.6) ** 2 > 1;
    if (lon > 141 && lon < 143.6 && lat < -9 && lat > -11) earth[i] = 1;               // Torres Strait, not yet sailed
  }
  // bend the true coasts as the survey had them; `from` keeps each pixel's true place, for what was known of it
  const truth = earth.slice(), from = new Float32Array(W * H * 2);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const [dx, dy] = drift(x, y), sx = x + dx, sy = y + dy, i = y * W + x;
    from[i * 2] = lonAt(sx); from[i * 2 + 1] = latAt(sy);
    earth[i] = truth[Math.max(0, Math.min(H - 1, Math.round(sy))) * W + Math.max(0, Math.min(W - 1, Math.round(sx)))];
  }
  // drawn from a pilot's sketch, not a survey: the small ins and outs of the shore are rounded away
  const sketch = earth.slice();
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    let n = 0;
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) n += sketch[(y + j) * W + x + i];
    earth[y * W + x] = n > 4;
  }
  // how far each pixel is from the coast: + out at sea, - inland (a two-pass chamfer)
  const far = 99, d = new Int16Array(W * H);
  for (const wet of [0, 1]) {
    const t = new Int16Array(W * H).fill(far);
    for (let i = 0; i < W * H; i++) if (earth[i] === wet) t[i] = 0;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = y * W + x;
      if (x) t[i] = Math.min(t[i], t[i - 1] + 1);
      if (y) t[i] = Math.min(t[i], t[i - W] + 1);
    }
    for (let y = H - 1; y >= 0; y--) for (let x = W - 1; x >= 0; x--) {
      const i = y * W + x;
      if (x < W - 1) t[i] = Math.min(t[i], t[i + 1] + 1);
      if (y < H - 1) t[i] = Math.min(t[i], t[i + W] + 1);
    }
    for (let i = 0; i < W * H; i++) if (earth[i] !== wet) d[i] = wet ? t[i] : -t[i];
  }
  const sea = (x, y, m = 1) => x >= B && y >= B && x < W - B && y < H - B && d[y * W + x] > m;
  // ---- the paper, the coasts and their colouring
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x, q = d[i], lon = from[i * 2], lat = from[i * 2 + 1], known = charted(lon, lat);
    const th = BAYER[(y & 3) * 4 + (x & 3)];
    const edge = Math.min(x, W - 1 - x, y, H - 1 - y) / Math.min(W, H);
    const stain = Math.max(0, fbm(x * 0.015 + 40, y * 0.015, 21, 3) - 0.64) * 2;
    const v = 0.2 + (fbm(x * 0.025, y * 0.025, 11, 3) - 0.47) * 0.6 + stain + Math.max(0, 0.08 - edge) * 6 + (th - 0.5) * 0.18;
    let col = v < 0.15 ? C.paperHi : v < 0.45 ? C.paper : v < 0.72 ? C.paperLo : v < 0.92 ? C.edge : C.burn;
    if (known === 2) {
      if (q === -1) col = C.ink;
      else if (q < 0 && (q > -4 || (q === -4 && th < 0.5))) col = washOf(lon, lat);
      else if (q === 3 && (x + y) & 1) col = C.faded;                          // one fine dotted line off the shore
    } else if (known === 1 && q === -1 && (x + y) % 3 !== 0) col = C.faded;    // a coast only guessed at, dotted
    pix.plot(x, y, col);
  }
  // ---- the lines of the sphere: every fifteen degrees, the equator and the tropics, over open sea
  for (let lon = -30; lon <= bounds.east; lon += 15) {
    const x = xAt(lon);
    for (let y = B; y < H - B; y++) if (y % 3 && sea(x, y, 2)) pix.plot(x, y, C.faded, 0.4);
  }
  for (let lat = -30; lat <= 60; lat += 15) {
    const y = yAt(lat);
    for (let x = B; x < W - B; x++) if (x % 3 && sea(x, y, 2)) pix.plot(x, y, C.faded, 0.4);
  }
  for (const lat of [23.5, -23.5, 66.5]) {
    const y = yAt(lat);
    for (let x = B; x < W - B; x++) if (x % 4 < 2 && sea(x, y, 2)) pix.plot(x, y, C.red, 0.45);
  }
  // ---- what fills the empty places (src/client/chartdeco.js): the lines and the waves keep clear of it
  const AT_SEA = [['indiaman', 290, 221], ['pink', 22, 28], ['junk', 392, 138], ['dhow', 225, 119], ['whale', 72, 169]];   // name, left, top
  const SERPENT = [190, 241];
  const kept = [...AT_SEA.map(([n, x, y]) => ({ x, y, ...sizeOf(n) })), { x: SERPENT[0] - 2, y: SERPENT[1] - 12, w: 63, h: 14 }];
  const off = (x, y, m) => !kept.some((k) => x >= k.x - m && x < k.x + k.w + m && y >= k.y - m && y < k.y + k.h + m);
  const clear = (x, y) => sea(x, y, 2) && off(x, y, 1);
  { const y = yAt(0); for (let x = B; x < W - B; x++) if (clear(x, y)) { pix.plot(x, y, C.ink, 0.55); if (x % 6 < 3) pix.plot(x, y + 1, C.ink, 0.55); } }
  // ---- a compass rose out in the Western Ocean, its rhumb lines over the sea
  const cx = 35, cy = yAt(0);          // on the Line, so its east and west rhumbs lie along it
  for (let i = 0; i < 16; i++) {
    const a = Math.PI * i / 8;
    pix.line(cx + 25 * Math.cos(a), cy + 25 * Math.sin(a), cx + 520 * Math.cos(a), cy + 520 * Math.sin(a), i % 4 ? C.faded : C.red, i % 4 ? 0.22 : 0.32, clear);
  }
  Opening.prototype.paintRose(pix, cx, cy, 22, true);
  // ---- molehill mountains inland, waves and a ship at sea
  for (const [lon, lat, count] of [[-5, 29, 4], [26, -9, 5], [26, -27, 3], [39, 11, 3], [73, 37, 6], [85, 31, 4], [94, 50, 5], [60, 55, 3], [134, -17, 3], [44, 39, 3]]) {
    for (let i = 0; i < count; i++) {
      const [u, v] = drawnAt(lon, lat), x = Math.round(u * W) + i * 5, y = Math.round(v * H + 2 * Math.sin(i + lat));
      if (d[y * W + x] < -4 && d[(y + 3) * W + x + 6] < -4) pix.sprite('hill', x, y, i % 2);
    }
  }
  for (let y = B + 6; y < H - B - 6; y += 11) for (let x = B + 6; x < W - B - 10; x += 13) {
    const wx = x + Math.floor(hash(x, y, 61) * 8), wy = y + Math.floor(hash(x, y, 67) * 6);
    if (hash(x, y, 71) < 0.86 || !sea(wx, wy, 9) || !sea(wx + 7, wy + 2, 9) || Math.hypot(wx - cx, wy - cy) < 32 || Math.abs(wy - cy) < 6 || !off(wx, wy, 8) || !off(wx + 6, wy + 1, 8)) continue;   // clear of the rose and the Line
    pix.sprite('wave', wx, wy);
  }
  for (const [n, x, y] of AT_SEA) {
    stamp(pix, n, x, y);
    const { w, h } = sizeOf(n);
    if (n !== 'whale') for (let i = -3; i < w + 3; i += 3) pix.plot(x + i, y + h, C.faded, 0.8);   // the sea she sits in
  }
  serpent(pix, ...SERPENT);
  // ashore, each where its country falls on the chart as drawn: the Nile out of her two lakes under the
  // Mountains of the Moon, the wall of China, and the beasts and tents that stand for what was not known
  const spot = (lon, lat) => { const [u, v] = drawnAt(lon, lat); return [Math.round(u * W), Math.round(v * H)]; };
  const NILE = [[31, 31], [31.5, 26], [33, 21], [34, 15], [33.5, 9], [32, 3]];
  const river = (a, b) => {   // a wandering line, as a pen draws a river it has only heard of
    const [x0, y0] = spot(...a), [x1, y1] = spot(...b), n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0));
    for (let i = 0; i <= n; i++) { const y = Math.round(y0 + (y1 - y0) * i / n); pix.plot(Math.round(x0 + (x1 - x0) * i / n + Math.sin(y * 0.9)), y, C.faded); }
  };
  for (let i = 1; i < NILE.length; i++) river(NILE[i - 1], NILE[i]);
  for (const at of [[29.5, -3.5], [35.5, -3.5]]) {
    river([32, 3], at);
    const [x, y] = spot(...at);
    for (let j = -1; j <= 1; j++) for (let i = -3; i <= 3; i++) if (Math.abs(i) < 3 || !j) pix.plot(x + i, y + j, Math.abs(i) === 3 || j ? C.ink : C.seaWash);
  }
  { // the wall of China: a crenellated line with a tower every few leagues
    const [x0, y0] = spot(102, 40), [x1, y1] = spot(118, 41);
    for (let x = x0; x <= x1; x++) {
      const y = Math.round(y0 + (y1 - y0) * (x - x0) / (x1 - x0)), i = x - x0;
      pix.plot(x, y, C.ink);
      if (i % 9 < 3) { pix.plot(x, y - 1, C.ink); pix.plot(x, y - 2, C.ink); } else if (i % 2) pix.plot(x, y - 1, C.ink);
    }
  }
  const ASHORE = [   // name, the longitude and latitude of its middle
    ['elephant', 2, 19], ['palm', -9, 13], ['palm', 24, 19], ['pyramids', 28, 27], ['lion', 22, -15], ['camel', 56, 32],
    ['town', 2, 47], ['town', 13, 48.5], ['town', 50, 54], ['town', 77.5, 21.5], ['tent', 70, 50], ['tent', 73, 48], ['tent', 76, 50.5], ['bear', 77, 61], ['dragon', 113, 51],
    ...[[54, 62], [57, 60], [60, 62.5], [63, 60.5], [66, 62], [58, 64]].map(([lon, lat]) => ['fir', lon, lat]),
  ];
  for (const [n, lon, lat] of ASHORE) { const [x, y] = spot(lon, lat), { w, h } = sizeOf(n); stamp(pix, n, x - (w >> 1), y - (h >> 1)); }
  // ---- the names, in the Latin of the day
  const name = (str, lon, lat, opt = {}) => { const [u, v] = drawnAt(lon, lat); return text(pix, str, Math.round(u * W), Math.round(v * H), { spacing: 2, col: C.faded, ...opt }); };
  name('EUROPA', 31, 49.5, { col: C.ink, spacing: 3 });
  name('ASIA', 92, 44, { col: C.ink, spacing: 4 });
  name('TARTARIA', 100, 62);
  name('AFRICA', 18, 11, { col: C.ink, spacing: 4 });
  name('ARABIA', 47.5, 22, { spacing: 0 });
  name('INDIA', 77, 28, { spacing: 1 });
  name('CHINA', 106, 33);
  name('IAPONIA', 134.5, 28.5, { spacing: 1 });
  name('NOVA', 128, -21.5, { col: C.ink, spacing: 2 });
  name('HOLLANDIA', 128, -25.5, { col: C.ink, spacing: 1 });
  name('MARE INDICUM', 86, -9.5, { col: C.ink, spacing: 2 });
  name('MARE CHINENSE', 122, 13.5, { spacing: 0 });
  name('AEQUATOR', 61, 1.8, { col: C.ink, spacing: 1 });
  name('TROPICUS CAPRICORNI', 74, -26, { col: C.red, spacing: 0 });
  // ---- the title, in a cartouche out in the Aethiopian Ocean
  cartouche(pix, 7, 186, 108, 242);
  frame(pix, B);
  return background = pix.img;
}

/** A framed title with curled corners, as on the opening chart, and a scale of leagues under it. */
function cartouche(pix, x0, y0, x1, y1) {
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) pix.plot(x, y, (x + y) % 9 === 0 ? C.paper : C.paperHi);
  pix.line(x0, y0, x1, y0, C.ink); pix.line(x0, y1, x1, y1, C.ink); pix.line(x0, y0, x0, y1, C.ink); pix.line(x1, y0, x1, y1, C.ink);
  pix.line(x0 + 2, y0 + 2, x1 - 2, y0 + 2, C.faded); pix.line(x0 + 2, y1 - 2, x1 - 2, y1 - 2, C.faded);
  pix.line(x0 + 2, y0 + 2, x0 + 2, y1 - 2, C.faded); pix.line(x1 - 2, y0 + 2, x1 - 2, y1 - 2, C.faded);
  for (const [cx, cy] of [[x0, y0], [x1, y0], [x0, y1], [x1, y1]]) { pix.disc(cx, cy, 3, C.paperHi); pix.ring(cx, cy, 3, C.ink); pix.plot(cx, cy, C.red); }
  pix.line(x0 + 1, y1 + 1, x1 + 1, y1 + 1, C.edge); pix.line(x1 + 1, y0 + 1, x1 + 1, y1 + 1, C.edge);
  const mx = Math.round((x0 + x1) / 2);
  text(pix, 'A NEW CHART OF', mx, y0 + 10, { col: C.faded, halo: null, spacing: 0 });
  text(pix, 'THE EASTERN', mx, y0 + 22, { col: C.red, halo: null, spacing: 0 });
  text(pix, 'SEAS', mx, y0 + 32, { col: C.red, halo: null, spacing: 2 });
  text(pix, 'ANNO 1715', mx, y0 + 45, { col: C.faded, halo: null, spacing: 0 });
}

/** The frame: a rule round the chart with every five degrees marked off in black and white. */
function frame(pix, B) {
  const W = width, H = height;
  for (let x = 0; x < W; x++) for (let y = 0; y < B; y++) { pix.plot(x, y, C.paperLo); pix.plot(x, H - 1 - y, C.paperLo); }
  for (let y = 0; y < H; y++) for (let x = 0; x < B; x++) { pix.plot(x, y, C.paperLo); pix.plot(W - 1 - x, y, C.paperLo); }
  for (let lon = Math.ceil(bounds.west / 5) * 5; lon < bounds.east; lon += 5) {
    if ((lon / 5) % 2) continue;
    for (let x = Math.max(B, xAt(lon)); x < Math.min(W - B, xAt(lon + 5)); x++) for (let y = 1; y < B - 1; y++) { pix.plot(x, y, C.ink); pix.plot(x, H - 1 - y, C.ink); }
  }
  for (let lat = Math.ceil(bounds.south / 5) * 5; lat < bounds.north; lat += 5) {
    if ((lat / 5) % 2) continue;
    for (let y = Math.max(B, yAt(lat + 5)); y < Math.min(H - B, yAt(lat)); y++) for (let x = 1; x < B - 1; x++) { pix.plot(x, y, C.ink); pix.plot(W - 1 - x, y, C.ink); }
  }
  pix.line(B - 1, B - 1, W - B, B - 1, C.ink); pix.line(B - 1, H - B, W - B, H - B, C.ink);
  pix.line(B - 1, B - 1, B - 1, H - B, C.ink); pix.line(W - B, B - 1, W - B, H - B, C.ink);
}

const facts = [
  ['enemies', 'Enemy presence', 'guns'], ['loot', 'Loot value', 'weight'],
  ['duration', 'Time limit', 'trim'], ['players', 'Players', 'crew'],
];

/** Display the selected map in the ledger. Hover and keyboard focus preview
 * other waters without changing the pinned destination. */
export function mountVoyageMap(dialog, { maps, previous, details }) {
  dialog.innerHTML = `
    <header><h2>Choose a voyage</h2><button type="button" data-close>Close (V)</button></header>
    <div class="voyage-atlas">
      <div class="voyage-sheet" role="group" aria-label="Voyage destinations">
        <canvas width="${width}" height="${height}" aria-hidden="true"></canvas>
      </div>
      <section class="voyage-brief">
        <div aria-live="polite" aria-atomic="true">
          <div class="chart-state"></div>
          <h3></h3>
          <dl>${facts.map(([, label, icon]) => `<div><dt>${CONDITION_ICONS[icon]}${label}</dt><dd></dd></div>`).join('')}</dl>
        </div>
        <button type="button" class="chart-review">Review loadout<small></small></button>
      </section>
    </div>`;
  const sheet = dialog.querySelector('.voyage-sheet');
  sheet.querySelector('canvas').getContext('2d').putImageData(paintChart(), 0, 0);
  const brief = dialog.querySelector('.voyage-brief');
  const review = brief.querySelector('.chart-review');
  const values = brief.querySelectorAll('dd');
  let selected = maps.find(m => m.id === previous) || maps[0];
  const pins = maps.map((m) => {
    const pin = document.createElement('button');
    const { west, east, north, south } = m.bounds;
    const [x, y] = drawnAt((west + east) / 2, (north + south) / 2);
    pin.type = 'button';
    pin.dataset.pin = m.id;
    pin.setAttribute('aria-label', m.name);
    pin.dataset.at = `${x},${y}`;
    pin.innerHTML = '<span class="chart-seal" aria-hidden="true"></span><span class="chart-caption"></span>';
    pin.lastElementChild.textContent = labels[m.id] || m.name;
    pin.addEventListener('pointerenter', e => { if (e.pointerType !== 'touch') show(m); });
    pin.addEventListener('pointerleave', () => {
      const focused = pins.findIndex(p => p.matches(':focus-visible'));
      show(maps[focused] || selected);
    });
    pin.addEventListener('focus', () => show(m));
    pin.addEventListener('blur', () => show(selected));
    pin.addEventListener('click', () => {
      selected = m;
      show(m);
    });
    pin.addEventListener('keydown', e => {
      const delta = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
      if (!delta) return;
      e.preventDefault();
      pins[(pins.indexOf(pin) + delta + pins.length) % pins.length].focus();
    });
    sheet.append(pin);
    return pin;
  });
  // Whole pixels, so the seals' pixel art stays crisp wherever the chart is drawn.
  // The sheet is nudged onto a whole pixel too, so its chart isn't resampled when the dialog centers on a half pixel.
  const place = () => {
    sheet.style.translate = '';
    const r = sheet.getBoundingClientRect(), left = r.left + sheet.clientLeft, top = r.top + sheet.clientTop;
    sheet.style.translate = `${Math.round(left) - left}px ${Math.round(top) - top}px`;
    for (const pin of pins) {
      const [x, y] = pin.dataset.at.split(',').map(Number);
      pin.style.left = `${Math.round(x * sheet.clientWidth)}px`;
      pin.style.top = `${Math.round(y * sheet.clientHeight)}px`;
    }
  };
  place();
  new ResizeObserver(place).observe(sheet);
  requestAnimationFrame(place);   // again once the dialog has settled where it opens
  function show(m) {
    const info = details(m);
    for (const [i, pin] of pins.entries()) {
      pin.setAttribute('aria-pressed', String(maps[i] === selected));
      pin.classList.toggle('previewing', maps[i] === m);
    }
    brief.querySelector('.chart-state').textContent = m === selected ? 'Selected voyage' : 'Preview · Select to pin';
    brief.querySelector('h3').textContent = m.name;
    facts.forEach(([key], i) => { values[i].textContent = info[key]; });
    review.dataset.voyage = selected.id;
    review.querySelector('small').textContent = labels[selected.id] || selected.name;
  }
  pins[maps.indexOf(selected)].focus({ preventScroll: true });
  show(selected);
}
