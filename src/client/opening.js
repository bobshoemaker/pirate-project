/**
 * The opening: an old chart of the West Indies, painted in the game's own
 * pixels, where a new captain marks the waters they'll make their home in.
 *
 * The coasts are the game's, inked with a wobble the way an old chart-maker
 * would have drawn them, so a mark on the chart lands near where the cove
 * really is. Everything else, the compass roses, the rhumb lines, the serpent,
 * is decoration.
 */
import { WORLD_W, WORLD_H, SCALE, project } from '../sim/chart.js';
import { REGIONS, placeSites } from '../sim/places.js';

const C = {
  paperHi: [238, 224, 182], paper: [228, 208, 156], paperLo: [210, 184, 128], edge: [186, 150, 92], burn: [140, 99, 55],
  land: [222, 199, 142], landLo: [205, 177, 118],
  ink: [56, 38, 22], faded: [128, 96, 62], red: [166, 48, 30], seaWash: [196, 204, 168],
  hull: [122, 74, 42], serpent: [118, 140, 104], serpentLo: [86, 106, 78],
  crown: [190, 52, 38], pirate: [40, 30, 24], none: [214, 160, 60],
};
// hand-coloured coasts, a wash for each stretch of the sea
const WASH = {
  bahamas: [140, 178, 162], cuba: [156, 176, 104], hispaniola: [206, 140, 118], jamaica: [222, 180, 88],
  antilles: [172, 146, 172], main: [212, 152, 90], honduras: [178, 170, 98],
};
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v + 0.5) / 16);

const hash = (x, y, s = 0) => {
  let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(s | 0, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
const vnoise = (x, y, s) => {
  const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  const a = hash(xi, yi, s), b = hash(xi + 1, yi, s), c = hash(xi, yi + 1, s), d = hash(xi + 1, yi + 1, s);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
};
const fbm = (x, y, s, o = 4) => {
  let a = 0.5, t = 0;
  for (let i = 0; i < o; i++) { t += a * vnoise(x, y, s + i * 17); x = x * 2.03 + 5.1; y = y * 2.03 + 1.7; a *= 0.5; }
  return t;
};

// little pictures, a character per pixel: k ink, L light paper, D shade, r red, b hull, g/G serpent
const SPRITES = {
  hill: ['...k...', '..kLk..', '.kLLDk.', 'kLLDDDk'],
  town: ['.kkk.', 'kLLLk', 'kLrLk', 'kLLLk', '.kkk.'],
  castle: ['..r....', '..rr...', '..k....', 'k.k.k.k', 'kkkkkkk', 'kLLkLLk', 'kLLkLLk', 'kkkkkkk'],
  wave: ['.kk.kk.', 'k..k..k'],
  serpentHead: ['...kkk..', '..kgggk.', '.kkggkgk', 'kggggggk', 'rkkkGGk.', 'r...Gk..'],
  ship: [
    '......r......',
    '......k......',
    '..k..kLk..k..',
    '.kLk.kLLk.kLk',
    '.kLLkkLLkkLLk',
    '.kLL.kLL.kLL.',
    '..k...k...k..',
    'kkkkkkkkkkkkk',
    '.kbbbbbbbbbk.',
    '..kkkkkkkkk..',
  ],
};
const SPRITE_COL = { k: C.ink, L: C.paperHi, D: C.faded, r: C.red, b: C.hull, g: C.serpent, G: C.serpentLo };

/** A buffer of pixels to paint into, with the few drawing tools an old chart needs. */
class Pix {
  constructor(w, h) { this.w = w; this.h = h; this.img = new ImageData(w, h); this.d = this.img.data; }
  plot(x, y, c, a = 1) {
    x |= 0; y |= 0;
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return;
    const i = (y * this.w + x) * 4, d = this.d;
    if (a >= 1) { d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2]; d[i + 3] = 255; return; }
    d[i] += (c[0] - d[i]) * a; d[i + 1] += (c[1] - d[i + 1]) * a; d[i + 2] += (c[2] - d[i + 2]) * a; d[i + 3] = Math.max(d[i + 3], 255 * a);
  }
  line(x0, y0, x1, y1, c, a = 1, keep = null) {
    x0 = Math.round(x0); y0 = Math.round(y0); x1 = Math.round(x1); y1 = Math.round(y1);
    const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
    let e = dx + dy;
    for (;;) {
      if (!keep || keep(x0, y0)) this.plot(x0, y0, c, a);
      if (x0 === x1 && y0 === y1) break;
      const e2 = 2 * e;
      if (e2 >= dy) { e += dy; x0 += sx; }
      if (e2 <= dx) { e += dx; y0 += sy; }
    }
  }
  tri(ax, ay, bx, by, cx, cy, c) {
    const x0 = Math.floor(Math.min(ax, bx, cx)), x1 = Math.ceil(Math.max(ax, bx, cx));
    const y0 = Math.floor(Math.min(ay, by, cy)), y1 = Math.ceil(Math.max(ay, by, cy));
    const ed = (px, py, qx, qy, x, y) => (qx - px) * (y - py) - (qy - py) * (x - px);
    const area = ed(ax, ay, bx, by, cx, cy);
    if (!area) return;
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const px = x + 0.5, py = y + 0.5;
      const w0 = ed(bx, by, cx, cy, px, py) / area, w1 = ed(cx, cy, ax, ay, px, py) / area, w2 = ed(ax, ay, bx, by, px, py) / area;
      if (w0 >= 0 && w1 >= 0 && w2 >= 0) this.plot(x, y, c);
    }
  }
  ring(cx, cy, r, c, a = 1) {
    for (let i = 0, n = Math.ceil(r * 7); i < n; i++) { const t = i / n * Math.PI * 2; this.plot(Math.round(cx + Math.cos(t) * r), Math.round(cy + Math.sin(t) * r), c, a); }
  }
  disc(cx, cy, r, c) {
    for (let y = -Math.ceil(r); y <= r; y++) for (let x = -Math.ceil(r); x <= r; x++) if (x * x + y * y <= r * r) this.plot(cx + x, cy + y, c);
  }
  sprite(name, x, y, flip = false, k = 1) {
    const rows = SPRITES[name];
    rows.forEach((row, j) => {
      for (let i = 0; i < row.length; i++) {
        const c = SPRITE_COL[row[flip ? row.length - 1 - i : i]];
        if (c) for (let a = 0; a < k; a++) for (let b = 0; b < k; b++) this.plot(x + i * k + a, y + j * k + b, c);
      }
    });
  }
}

/** Text as hard pixels, in the game's pixel font, with a knocked-out halo so it reads over the linework. */
const scratch = document.createElement('canvas');
function measure(str, size, spacing) {
  const g = scratch.getContext('2d');
  g.font = `${size}px Silkscreen, monospace`;
  return Math.ceil(g.measureText(str).width + spacing * Math.max(0, str.length - 1));
}
function text(pix, str, x, y, { size = 8, col = C.ink, align = 'center', halo = C.paperHi, spacing = 0 } = {}) {
  const w = measure(str, size, spacing) + 4, h = size + 6;
  scratch.width = w; scratch.height = h;
  const g = scratch.getContext('2d', { willReadFrequently: true });
  g.font = `${size}px Silkscreen, monospace`;
  g.textBaseline = 'top';
  g.fillStyle = '#000';
  if (spacing) { let cx = 2; for (const ch of str) { g.fillText(ch, cx, 2); cx += g.measureText(ch).width + spacing; } } else g.fillText(str, 2, 2);
  const a = g.getImageData(0, 0, w, h).data;
  const x0 = Math.round(align === 'center' ? x - (w - 4) / 2 : align === 'right' ? x - (w - 4) : x) - 2, y0 = Math.round(y - size / 2) - 2;
  const on = (i, j) => i >= 0 && j >= 0 && i < w && j < h && a[(j * w + i) * 4 + 3] > 110;
  if (halo) for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) if (!on(i, j) && (on(i - 1, j) || on(i + 1, j) || on(i, j - 1) || on(i, j + 1))) pix.plot(x0 + i, y0 + j, halo);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) if (on(i, j)) pix.plot(x0 + i, y0 + j, col);
  return { x: x0 + 1, y: y0 + 1, w: w - 2, h: h - 2 };
}
const overlaps = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

export class Opening {
  /** el: the container; world: { chart, ports, cays }. */
  constructor(el, world) {
    this.el = el;
    this.world = world;
    this.base = el.querySelector('canvas.base');
    this.pins = el.querySelector('canvas.pins');
    this.coves = [];
    this.mine = null;        // a returning captain's own cove
    this.pick = null;        // { x, y, site }
    this.hover = null;
    this.onPick = () => {};
    this.pins.addEventListener('pointermove', (e) => { if (!this.pickable) return; const s = this.slotAt(e); if (s !== this.hover) { this.hover = s; this.drawPins(); } });
    this.pins.addEventListener('pointerleave', () => { this.hover = null; this.drawPins(); });
    this.pins.addEventListener('click', (e) => {
      if (!this.pickable) return;
      const s = this.slotAt(e);
      if (!s) return;
      this.pick = s;
      this.drawPins();
      this.onPick(s);
    });
    let timer = 0;
    this.onResize = () => { clearTimeout(timer); timer = setTimeout(() => this.layout(), 150); };
    window.addEventListener('resize', this.onResize);
  }

  /** Every free berth a new captain could be given, worked out the same way the server does. */
  get slots() {
    if (this._slots) return this._slots;
    const { chart, ports, cays } = this.world;
    const out = [];
    for (const site of placeSites(chart, ports, cays)) for (const s of site.slots) out.push({ x: s.x, y: s.y, region: site.region, fits: s.fits });
    return (this._slots = out);
  }

  async show({ pickable }) {
    this.pickable = pickable;
    this.el.hidden = false;
    this.pins.style.cursor = pickable ? 'crosshair' : 'default';
    try { await Promise.race([document.fonts.load('8px Silkscreen'), new Promise((r) => setTimeout(r, 1500))]); } catch {}
    this.layout();
    // work out the coves now, while the captain reads, so the first mark is instant
    if (pickable) setTimeout(() => this.slots, 30);
  }

  hide() { this.el.hidden = true; window.removeEventListener('resize', this.onResize); }

  /** Size the chart in whole screen pixels per chart pixel, as large as the window allows, and paint it. */
  layout() {
    const availW = window.innerWidth * 0.97, availH = window.innerHeight * 0.95;
    const A = WORLD_W / WORLD_H, B = 8;
    // about 450 chart pixels tall: whole screen pixels each once there's room for two, a fraction below that
    const fit = Math.min(availH, availW / A) / 450;
    const s = fit >= 2 ? Math.floor(fit) : Math.max(1, fit);
    let mh = Math.floor(availH / s) - 2 * B, mw = Math.round(mh * A);
    if ((mw + 2 * B) * s > availW) { mw = Math.floor(availW / s) - 2 * B; mh = Math.round(mw / A); }
    const W = mw + 2 * B, H = mh + 2 * B;
    for (const c of [this.base, this.pins]) { c.width = W; c.height = H; c.style.width = W * s + 'px'; c.style.height = H * s + 'px'; }
    this.el.querySelector('.sheet').style.width = W * s + 'px';
    if (this.W !== W || this.H !== H) { this.W = W; this.H = H; this.B = B; this.k = mw / WORLD_W; const t0 = performance.now(); this.paint(); this.paintMs = Math.round(performance.now() - t0); }
    this.base.getContext('2d').putImageData(this.pix.img, 0, 0);
    this.drawPins();
  }

  /** Where a world point falls on the chart, in chart pixels. */
  at(x, y) { return [this.B + x * this.k, this.B + y * this.k]; }
  atLL(lon, lat) { const [x, y] = project(lon, lat); return this.at(x, y); }

  slotAt(e) {
    const r = this.pins.getBoundingClientRect();
    const ix = (e.clientX - r.left) / r.width * this.W, iy = (e.clientY - r.top) / r.height * this.H;
    const wx = (ix - this.B) / this.k, wy = (iy - this.B) / this.k;
    if (wx < 0 || wy < 0 || wx > WORLD_W || wy > WORLD_H) return null;
    const taken = (s) => this.coves.some((c) => Math.hypot(c.x - s.x, c.y - s.y) < 20);
    let best = null, bd = Infinity;
    // as the server chooses: a berth whose yard fits on land, unless there's none within fifteen leagues
    for (const s of this.slots) { const d = Math.hypot(s.x - wx, s.y - wy) + (s.fits ? 0 : 1500); if (d < bd && !taken(s)) { bd = d; best = s; } }
    return best;
  }

  /** The chart itself: paper, coasts, pictures and names. Painted once per size. */
  paint() {
    const { W, H, B, k } = this, { chart, ports } = this.world;
    const pix = this.pix = new Pix(W, H);
    const dm = this.dm = new Float32Array(W * H);
    const per = 1 / k;
    const G = SCALE / 2000;      // the wobble is the same on the parchment whatever the world's scale
    const regions = REGIONS.map((r) => ({ id: r.id, x: r.x, y: r.y }));
    // ---- the coasts, wobbled like a hand-drawn line, and the paper under everything
    for (let py = 0; py < H; py++) {
      for (let px = 0; px < W; px++) {
        const i = py * W + px;
        const wx0 = (px - B + 0.5) * per, wy0 = (py - B + 0.5) * per;
        const ux = wx0 / G, uy = wy0 / G;
        const wx = wx0 + ((fbm(ux / 2600, uy / 2600, 1, 3) - 0.47) * 560 + (vnoise(ux / 520, uy / 520, 3) - 0.5) * 110) * G;
        const wy = wy0 + ((fbm(ux / 2600, uy / 2600, 7, 3) - 0.47) * 560 + (vnoise(ux / 520, uy / 520, 5) - 0.5) * 110) * G;
        const d = dm[i] = chart.dist(wx, wy) * k;
        const th = BAYER[(py & 3) * 4 + (px & 3)];
        // the paper: blotchy, stained here and there, browned towards the edges
        const edge = Math.min(px, W - 1 - px, py, H - 1 - py) / Math.min(W, H);
        const stain = Math.max(0, fbm(px * 0.011 + 40, py * 0.011, 21, 3) - 0.62) * 2.6;
        let v = 0.3 + (fbm(px * 0.035, py * 0.035, 11, 3) - 0.47) * 0.8 + stain + Math.max(0, 0.1 - edge) * 7;
        v += (th - 0.5) * 0.22;
        let col;
        if (d < 0) {
          col = v < 0.42 ? C.land : v < 0.7 ? C.landLo : v < 0.9 ? C.edge : C.burn;
          if (d > -1.7 || (d > -3.4 && th < 0.5)) {
            let best = regions[0], bd = Infinity;
            for (const r of regions) { const dd = (r.x - wx0) ** 2 + (r.y - wy0) ** 2; if (dd < bd) { bd = dd; best = r; } }
            col = WASH[best.id];
          }
          if (d > -0.9) col = C.ink;
        } else {
          col = v < 0.15 ? C.paperHi : v < 0.45 ? C.paper : v < 0.72 ? C.paperLo : v < 0.92 ? C.edge : C.burn;
          if (d < 0.55) col = C.ink;
          else if (d < 2.2 && th < 0.45) col = C.seaWash;
          else if (d >= 2.4 && d < 3.1) col = C.faded;
          else if (d >= 4.6 && d < 5.2 && ((px + py) & 1)) col = C.faded;
          else if (d >= 7.2 && d < 7.8 && (px * 7 + py * 3) % 4 === 0) col = C.faded;
        }
        pix.plot(px, py, col);
      }
    }
    const sea = (x, y, m = 1.5) => { x |= 0; y |= 0; return x >= B && y >= B && x < W - B && y < H - B && dm[y * W + x] > m; };

    // ---- the decorations' places, in degrees, so they sit in open water whatever the size
    const rose = this.atLL(-70.3, 24.9), rose2 = this.atLL(-76.3, 13.6);
    const R = Math.max(18, Math.round(1.6 * SCALE * k)), R2 = Math.round(R * 0.55);
    const boxes = [];
    const avoid = (b) => boxes.push(b);
    avoid({ x: rose[0] - R - 4, y: rose[1] - R - 12, w: 2 * R + 8, h: 2 * R + 16 });
    avoid({ x: rose2[0] - R2 - 4, y: rose2[1] - R2 - 10, w: 2 * R2 + 8, h: 2 * R2 + 14 });

    // ---- rhumb lines out from the roses, over the sea only
    const far = Math.hypot(W, H);
    for (const [[cx, cy], r, n] of [[rose, R, 32], [rose2, R2, 16]]) {
      for (let j = 0; j < n; j++) {
        const t = j / n * Math.PI * 2, main = j % (n / 8) === 0;
        pix.line(cx + Math.cos(t) * (r + 2), cy + Math.sin(t) * (r + 2), cx + Math.cos(t) * far, cy + Math.sin(t) * far,
          main ? C.red : C.faded, main ? 0.5 : 0.35, (x, y) => sea(x, y, 2.2));
      }
    }

    // ---- the names of the lands, placed first so the hills keep clear of them
    const lands = [['FLORIDA', -81.2, 27.1], ['CUBA', -78.9, 21.95], ['HISPANIOLA', -71.1, 19.1, 1], ['YUCATAN', -88.2, 19.9], ['TIERRA FIRME', -72.6, 9.5], ['HONDURAS', -86.4, 14.6]]
      .map(([str, lon, lat, sp = 2]) => { const [x, y] = this.atLL(lon, lat), w = measure(str, 8, sp) + 4; return { str, x, y, sp, box: { x: x - w / 2 - 1, y: y - 7, w: w + 2, h: 13 } }; });
    for (const l of lands) avoid(l.box);

    // ---- hills inland, waves at sea
    for (let gy = B; gy < H - B; gy += 9) for (let gx = B; gx < W - B; gx += 10) {
      const x = gx + Math.floor(hash(gx, gy, 31) * 6), y = gy + Math.floor(hash(gx, gy, 37) * 5);
      if (hash(gx, gy, 41) < 0.4) continue;
      const ok = [0, 3, 6].every((i) => { const q = dm[(y + 4) * W + x + i]; return q !== undefined && q < -4.5; });
      if (ok && !lands.some((l) => overlaps(l.box, { x, y, w: 7, h: 4 }))) pix.sprite('hill', x, y, hash(gx, gy, 43) < 0.5);
    }
    for (let gy = B; gy < H - B; gy += 24) for (let gx = B; gx < W - B; gx += 30) {
      const x = gx + Math.floor(hash(gx, gy, 51) * 18), y = gy + Math.floor(hash(gx, gy, 53) * 14);
      if (hash(gx, gy, 57) < 0.55 || !sea(x, y, 14) || !sea(x + 7, y + 2, 14)) continue;
      if ([[rose, R], [rose2, R2]].some(([[cx, cy], r]) => Math.hypot(cx - x, cy - y) < r + 10)) continue;
      for (const [j, row] of SPRITES.wave.entries()) for (let i = 0; i < row.length; i++) if (row[i] === 'k') pix.plot(x + i, y + j, C.faded, 0.75);
    }

    // ---- compass roses
    this.paintRose(pix, rose[0], rose[1], R, true);
    this.paintRose(pix, rose2[0], rose2[1], R2, false);

    // ---- a ship under sail, and a serpent, where the chart is empty
    const [shx, shy] = this.atLL(-69.6, 14.6);
    pix.sprite('ship', Math.round(shx) - 13, Math.round(shy) - 19, false, 2);
    for (let i = -4; i <= 4; i++) pix.plot(Math.round(shx) + i * 4, Math.round(shy) + 3, C.faded, 0.8);
    avoid({ x: shx - 16, y: shy - 22, w: 32, h: 28 });
    const [spx, spy] = this.atLL(-79.5, 14.9);
    this.paintSerpent(pix, Math.round(spx), Math.round(spy));
    avoid({ x: spx - 48, y: spy - 16, w: 74, h: 20 });

    // ---- the cartouche, out in the Gulf
    // (on a small screen there's no room for it; the card carries the title)
    const [c0x, c0y] = this.atLL(-89.6, 27.7), [c1x, c1y] = this.atLL(-83.6, 24.1);
    if (measure('& THE SPANISH MAIN', 8, 1) < c1x - c0x - 10) {
      this.paintCartouche(pix, Math.round(c0x), Math.round(c0y), Math.round(c1x), Math.round(c1y));
      avoid({ x: c0x, y: c0y, w: c1x - c0x, h: c1y - c0y + 12 });
    }

    // ---- the seas and the lands, in spaced letters
    const name = (str, lon, lat, opt = {}) => { const [x, y] = this.atLL(lon, lat); const b = text(pix, str, x, y, { spacing: 2, col: C.faded, ...opt }); avoid(b); };
    name('MAR DEL NORTE', -74.6, 27.3, { col: C.ink, spacing: 3 });
    name('THE CARIBBEAN SEA', -72.6, 16.2, { col: C.ink, spacing: 3 });
    for (const l of lands) text(pix, l.str, l.x, l.y, { spacing: l.sp, col: [92, 62, 36], halo: C.land });

    // ---- the ports: a town on the shore, its name beside it where there's room
    const order = [...ports].sort((a, b) => (b.stronghold ? 1 : 0) - (a.stronghold ? 1 : 0));
    this.portAt = new Map();
    for (const p of order) {
      const [x, y] = this.at(p.fort.x, p.fort.y);
      const rx = Math.round(x), ry = Math.round(y);
      if (p.stronghold) pix.sprite('castle', rx - 3, ry - 6); else pix.sprite('town', rx - 2, ry - 2);
      const mark = p.stronghold ? { x: rx - 4, y: ry - 7, w: 9, h: 10 } : { x: rx - 3, y: ry - 3, w: 7, h: 7 };
      avoid(mark);
      const label = p.name.toUpperCase();
      const w = measure(label, 8, 0) + 2;
      const tries = [[rx + 6, ry, 'left'], [rx - 6, ry, 'right'], [rx, ry - 9, 'center'], [rx, ry + 9, 'center']];
      for (const [tx, ty, align] of tries) {
        const bx = align === 'left' ? tx - 1 : align === 'right' ? tx - w + 1 : tx - w / 2;
        const box = { x: bx, y: ty - 5, w, h: 10 };
        if (box.x < B + 2 || box.x + box.w > W - B - 2 || box.y < B + 2 || box.y + box.h > H - B - 2) continue;
        if (boxes.some((b) => overlaps(b, box))) continue;
        text(pix, label, tx, ty, { align, col: p.stronghold ? C.red : C.ink });
        avoid(box);
        break;
      }
    }

    // ---- the frame: a double rule with the degrees marked off in black and white
    const ink = C.ink;
    for (let x = 0; x < W; x++) for (let y = 0; y < B; y++) { pix.plot(x, y, C.paperLo); pix.plot(x, H - 1 - y, C.paperLo); }
    for (let y = 0; y < H; y++) for (let x = 0; x < B; x++) { pix.plot(x, y, C.paperLo); pix.plot(W - 1 - x, y, C.paperLo); }
    pix.line(1, 1, W - 2, 1, ink); pix.line(1, H - 2, W - 2, H - 2, ink); pix.line(1, 1, 1, H - 2, ink); pix.line(W - 2, 1, W - 2, H - 2, ink);
    pix.line(B - 1, B - 1, W - B, B - 1, ink); pix.line(B - 1, H - B, W - B, H - B, ink); pix.line(B - 1, B - 1, B - 1, H - B, ink); pix.line(W - B, B - 1, W - B, H - B, ink);
    for (let lon = -90; lon < -59; lon++) {
      const [x0] = this.atLL(lon, 0), [x1] = this.atLL(lon + 1, 0);
      if (lon % 2) continue;
      for (let x = Math.round(x0); x < Math.round(x1); x++) for (let y = 3; y < B - 3; y++) { pix.plot(x, y, ink); pix.plot(x, H - 1 - y, ink); }
    }
    for (let lat = 8; lat < 28; lat++) {
      const [, y0] = this.atLL(0, lat + 1), [, y1] = this.atLL(0, lat);
      if (lat % 2) continue;
      for (let y = Math.round(y0); y < Math.round(y1); y++) for (let x = 3; x < B - 3; x++) { pix.plot(x, y, ink); pix.plot(W - 1 - x, y, ink); }
    }
  }

  paintRose(pix, cx, cy, R, big) {
    const pts = big ? [[16, 0.42], [8, 0.68], [4, 1]] : [[8, 0.6], [4, 1]];
    pix.ring(cx, cy, R * 0.86, C.ink);
    if (big) { pix.ring(cx, cy, R * 0.86 - 2, C.faded); for (let j = 0; j < 32; j++) { const t = j / 32 * Math.PI * 2; pix.plot(Math.round(cx + Math.cos(t) * (R * 0.86 - 1)), Math.round(cy + Math.sin(t) * (R * 0.86 - 1)), C.ink); } }
    for (const [n, len] of pts) {
      const w = R * len * (n === 4 ? 0.2 : 0.17);
      for (let j = 0; j < n; j++) {
        const t = j / n * Math.PI * 2 - Math.PI / 2 + (n === 16 ? Math.PI / 16 : n === 8 && big ? Math.PI / 8 : 0);
        const tx = cx + Math.cos(t) * R * len, ty = cy + Math.sin(t) * R * len;
        const lx = cx + Math.cos(t - Math.PI / 2) * w, ly = cy + Math.sin(t - Math.PI / 2) * w;
        const rx = cx + Math.cos(t + Math.PI / 2) * w, ry = cy + Math.sin(t + Math.PI / 2) * w;
        pix.tri(cx, cy, tx, ty, lx, ly, n === 4 && j === 0 ? C.red : C.ink);
        pix.tri(cx, cy, tx, ty, rx, ry, C.paperHi);
        pix.line(cx, cy, tx, ty, C.ink); pix.line(tx, ty, lx, ly, C.ink); pix.line(tx, ty, rx, ry, C.ink);
      }
    }
    pix.disc(cx, cy, Math.max(1, R * 0.08), C.red);
    text(pix, 'N', cx, cy - R - 5, { col: C.red });
  }

  paintSerpent(pix, x, y) {
    // three coils out of the water, a head with a red tongue, a curl of tail
    [[-24, 7], [-7, 6], [9, 5]].forEach(([dx, r]) => {
      for (let j = -r; j <= 0; j++) for (let i = -r; i <= r; i++) {
        const q = Math.hypot(i, j);
        if (q <= r + 0.3) pix.plot(x + dx + i, y + j, q > r - 1.3 ? C.ink : j < -r * 0.45 ? C.serpent : C.serpentLo);
      }
      for (let i = -r + 2; i <= r - 2; i += 3) pix.plot(x + dx + i, y - r + 3, C.serpentLo);   // scales along the back
    });
    pix.sprite('serpentHead', x - 47, y - 13, false, 2);
    pix.line(x + 14, y, x + 19, y - 5, C.ink); pix.line(x + 15, y, x + 20, y - 5, C.ink); pix.plot(x + 21, y - 6, C.ink); pix.plot(x + 21, y - 4, C.ink);
    for (let i = -48; i <= 24; i += 4) pix.plot(x + i, y + 1, C.faded, 0.8);
  }

  paintCartouche(pix, x0, y0, x1, y1) {
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) pix.plot(x, y, (x + y) % 9 === 0 ? C.paper : C.paperHi);
    // a double frame with curled corners
    pix.line(x0, y0, x1, y0, C.ink); pix.line(x0, y1, x1, y1, C.ink); pix.line(x0, y0, x0, y1, C.ink); pix.line(x1, y0, x1, y1, C.ink);
    pix.line(x0 + 2, y0 + 2, x1 - 2, y0 + 2, C.faded); pix.line(x0 + 2, y1 - 2, x1 - 2, y1 - 2, C.faded);
    pix.line(x0 + 2, y0 + 2, x0 + 2, y1 - 2, C.faded); pix.line(x1 - 2, y0 + 2, x1 - 2, y1 - 2, C.faded);
    for (const [cx, cy] of [[x0, y0], [x1, y0], [x0, y1], [x1, y1]]) { pix.disc(cx, cy, 3, C.paperHi); pix.ring(cx, cy, 3, C.ink); pix.plot(cx, cy, C.red); }
    pix.line(x0 + 1, y1 + 1, x1 + 1, y1 + 1, C.edge); pix.line(x1 + 1, y0 + 1, x1 + 1, y1 + 1, C.edge);
    const mx = (x0 + x1) / 2, h = y1 - y0;
    const big = measure('THE WEST INDIES', 16, 1) < x1 - x0 - 12 ? 16 : 8;
    text(pix, 'A CHART OF', mx, y0 + h * 0.2, { col: C.faded, halo: null, spacing: 1 });
    text(pix, 'THE WEST INDIES', mx, y0 + h * 0.43, { size: big, col: C.red, halo: null, spacing: 1 });
    text(pix, '& THE SPANISH MAIN', mx, y0 + h * 0.66, { col: C.ink, halo: null, spacing: 1 });
    text(pix, 'ANNO 1715', mx, y0 + h * 0.85, { col: C.faded, halo: null, spacing: 1 });
    // a scale of leagues beneath it: a degree is twenty
    const [a] = this.atLL(-89, 0), [b] = this.atLL(-87, 0), sy = y1 + 9;
    const ax = Math.round(a), bx = Math.round(b);
    for (let x = ax; x <= bx; x++) { pix.plot(x, sy, C.ink); pix.plot(x, sy + 3, C.ink); if (Math.floor((x - ax) / ((bx - ax) / 4)) % 2 === 0) { pix.plot(x, sy + 1, C.ink); pix.plot(x, sy + 2, C.ink); } }
    pix.line(ax, sy, ax, sy + 3, C.ink); pix.line(bx, sy, bx, sy + 3, C.ink);
    text(pix, '40 LEAGUES', bx + 4, sy + 2, { align: 'left', col: C.faded, halo: null });
  }

  /** What changes as you move about the chart: other captains' coves, your own, and your mark. */
  drawPins() {
    if (!this.W) return;
    const pix = new Pix(this.W, this.H);
    for (const c of this.coves) {
      const [x, y] = this.at(c.x, c.y), rx = Math.round(x), ry = Math.round(y);
      pix.disc(rx, ry, 2, C.ink);
      pix.plot(rx, ry, C[c.f] || C.none);
    }
    if (this.mine) {
      const [x, y] = this.at(this.mine.x, this.mine.y), rx = Math.round(x), ry = Math.round(y);
      this.cross(pix, rx, ry);
      pix.ring(rx, ry, 7, C.red);
      text(pix, 'YOUR COVE', rx, ry - 13, { col: C.red });
    }
    if (this.hover && this.hover !== this.pick) {
      const [x, y] = this.at(this.hover.x, this.hover.y);
      const rx = Math.round(x), ry = Math.round(y);
      for (let j = 0; j < 16; j++) if (j % 2 === 0) { const t = j / 16 * Math.PI * 2; pix.plot(Math.round(rx + Math.cos(t) * 5), Math.round(ry + Math.sin(t) * 5), C.red); }
    }
    if (this.pick) {
      const [x, y] = this.at(this.pick.x, this.pick.y);
      this.cross(pix, Math.round(x), Math.round(y));
    }
    this.pins.getContext('2d').putImageData(pix.img, 0, 0);
  }

  /** X marks the spot: red, two pixels thick, outlined in ink. */
  cross(pix, x, y) {
    for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, 1], [1, -1], [-1, 1]]) {
      for (let i = -4; i <= 4; i++) { pix.plot(x + i + dx, y + i + dy, C.ink); pix.plot(x + i + dx, y - i + dy, C.ink); }
    }
    for (let i = -4; i <= 4; i++) { pix.plot(x + i, y + i, C.red); pix.plot(x + i, y - i, C.red); pix.plot(x + i + 1, y + i, C.red); pix.plot(x + i + 1, y - i, C.red); }
  }
}
