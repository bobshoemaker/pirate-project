/**
 * The chart (M): the same old chart of the West Indies the game opens on,
 * with what is happening now marked over it: who holds each port, the
 * captains' coves, your own, the trade routes and where your ship is.
 *
 * The parchment, coasts, roses and towns are painted by the opening's own
 * code (once per size); only the marks are redrawn as the game goes on.
 */
import { Opening, Pix } from './opening.js';
import { portOwner } from '../sim/factions.js';
import { C, text, measure } from './pix.js';
import { paintGilt } from './gilt.js';
import manifest from '../../assets/manifest.js';
import { CLASSES } from '../ships.js';
import { EXIT_TIME } from '../sim/voyage.js';
import { PARTY_INK } from './party.js';

const GILT = 30;                     // screen px the gilt frame stands out round the chart on each side

// a port's flag, in its holder's colours: the Crown's red, the Brethren's black with a white skull, a free port's ochre
const FLAG = { crown: C.crown, pirate: C.pirate, neutral: C.none };
const BONE = [236, 228, 206];
const ROUTE = [92, 66, 44];          // the trade routes' ink: darker than the rhumb lines, so they read through them
const GOLD = [214, 156, 36];       // the treasure galleon and her wreck
const GOLD_INK = [132, 88, 14];     // ...and their names
/** Chart px to a voxel of a ship's model h voxels long: a sloop is drawn 32 px long, a galleon a little longer. */
const shipK = (h) => (32 + (h - 136) * 0.08) / h;
const SHIP_SS = 4;                   // samples a side taken in each chart px of her, so she comes out smooth

/**
 * A ship as seen from straight above: the slices of her hull (nobody on deck) and of her rigs
 * with their sails set (a furled sail's texels left out: tags R 3 or 4, as in src/shaders.js), laid one over the next
 * from the keel up, so what is highest shows. Her flag is left out. { w, h, d } in the hull's voxels, the bow toward
 * +y as in the strips; null until it has loaded, and then onLoad is called.
 */
const tops = new Map();
const loadPixels = (src) => new Promise((ok, fail) => {
  const img = new Image();
  img.onload = () => { const cv = document.createElement('canvas'); cv.width = img.width; cv.height = img.height; const g = cv.getContext('2d'); g.drawImage(img, 0, 0); ok({ w: img.width, d: g.getImageData(0, 0, img.width, img.height).data }); };
  img.onerror = fail;
  img.src = src;
});
function topView(art, onLoad) {
  if (tops.has(art)) return tops.get(art);
  tops.set(art, null);
  const hull = manifest[art];
  if (!hull) return null;
  const parts = [{ m: hull, file: hull.file, ox: 0, oy: 0, z0: 0 }];
  for (const m of Object.values(manifest)) {
    if (m.parent !== art || m.kind === 'flag') continue;
    // a rig stands centered across her, along her by m.along art px (two voxels to the px), from m.zBase up
    parts.push({ m, file: m.file, tags: m.tags, ox: Math.round((hull.w - m.w) / 2), oy: Math.round((hull.h - m.h) / 2 + (m.along || 0) * 2), z0: (m.zBase || 0) * 2 });
  }
  Promise.all(parts.map((q) => Promise.all([loadPixels(q.file), q.tags ? loadPixels(q.tags) : null]))).then((imgs) => {
    const { w, h } = hull, d = new Uint8ClampedArray(w * h * 4), slices = [];
    parts.forEach((q, i) => { for (let z = 0; z < q.m.count; z++) slices.push([q.z0 + z, i, z]); });
    slices.sort((a, b) => a[0] - b[0]);
    for (const [, i, z] of slices) {
      const q = parts[i], { m } = q, [img, tag] = imgs[i], sx = (z % m.cols) * m.w, sy = Math.floor(z / m.cols) * m.h;
      for (let v = 0; v < m.h; v++) {
        const y = v + q.oy;
        if (y < 0 || y >= h) continue;
        for (let u = 0; u < m.w; u++) {
          const x = u + q.ox, o = ((sy + v) * img.w + sx + u) * 4;
          if (x < 0 || x >= w || img.d[o + 3] < 128) continue;
          if (tag && (tag.d[o] === 3 || tag.d[o] === 4)) continue;      // furled
          d.set(img.d.subarray(o, o + 4), (y * w + x) * 4);
        }
      }
    }
    tops.set(art, { w, h, d });
    onLoad();
  }).catch(() => {});
  return null;
}

/** A twinkle of gold on the chart: a little four-pointed star r px out, white at its heart. */
function sparkle(pix, x, y, r) {
  for (let d = 1; d <= r; d++) for (const [a, b] of [[d, 0], [-d, 0], [0, d], [0, -d]]) pix.plot(x + a, y + b, d === r ? GOLD_INK : GOLD);
  for (const [a, b] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) pix.plot(x + a, y + b, GOLD);
  pix.plot(x, y, C.paperHi);
}

export class MapView extends Opening {
  /** el: the #map container; world: { chart, ports, cays }. */
  constructor(el, world) {
    super(el, world);
    this.fill = [0.94, 0.88];      // leave the edges of the screen to the game going on behind it
    this.live = { ports: [], me: null, bases: [], mine: null };
    // a voyage's key folds away to a small slip: pointing at it (or focusing it) opens it, and a click keeps it open
    // till the next. The chart lets the pointer through to the game behind it; only this button over the key takes it
    this.keyOpen = false; this.keyPinned = false;
    const hit = this.keyHit = document.createElement('button');
    hit.type = 'button'; hit.className = 'keyhit'; hit.hidden = true;
    hit.setAttribute('aria-label', 'Chart key: what the marks mean');
    hit.setAttribute('aria-expanded', 'false');
    const open = (v) => { this.keyOpen = v; this.drawPins(); };
    hit.addEventListener('pointerenter', () => open(true));
    hit.addEventListener('pointerleave', () => open(false));
    hit.addEventListener('focus', () => open(true));
    hit.addEventListener('blur', () => open(false));
    hit.addEventListener('click', (e) => { e.stopPropagation(); this.keyPinned = !this.keyPinned; if (!this.keyPinned) this.keyOpen = false; this.drawPins(); });
    el.querySelector('.sheet').append(hit);
  }

  get open() { return !this.el.hidden; }

  toggle() {
    if (this.el.hidden) this.show({ pickable: false });
    else this.el.hidden = true;
  }

  // the chart stays in the page between openings; only lay it out while it is up
  hide() { this.el.hidden = true; }
  // and hang it in a gilt frame, leaving room for the frame round it
  layout() {
    if (this.el.hidden) return;
    this.fill = [Math.max(0.5, 0.94 - 2 * GILT / window.innerWidth), Math.max(0.5, 0.92 - 2 * GILT / window.innerHeight)];
    super.layout();
    this.gild();
  }

  /** The grand gilt frame (src/client/gilt.js) round the sheet, at two screen pixels to its pixel, as on the HUD. */
  gild() {
    const sheet = this.el.querySelector('.sheet');
    if (!this.gilt) {
      this.gilt = document.createElement('canvas');
      this.gilt.className = 'gilt';
      sheet.append(this.gilt);
      sheet.classList.add('gilded');
    }
    const w = Math.ceil((this.base.offsetWidth + 2 * GILT) / 2), h = Math.ceil((this.base.offsetHeight + 2 * GILT) / 2);
    if (this.giltKey === w + 'x' + h) return;
    this.giltKey = w + 'x' + h;
    paintGilt(this.gilt, w, h);
    Object.assign(this.gilt.style, { left: -GILT + 'px', top: -GILT + 'px', width: w * 2 + 'px', height: h * 2 + 'px' });
  }

  /** ports: with control; me: { x, y, heading } or null; bases: public bases; mine: her base's id. */
  draw(ports, me, bases = [], mine = null) {
    if (this.el.hidden || !this.W) return;
    this.live = { ports, me, bases: [...bases], mine };
    this.drawPins();
  }

  drawPins() {
    if (!this.W || !this.live) return;
    const { ports, me, bases, mine } = this.live;
    const pix = new Pix(this.W, this.H);
    if (!this.world.voyage && this.keyHit) this.keyHit.hidden = true;
    const P = (x, y) => { const [a, b] = this.at(x, y); return [Math.round(a), Math.round(b)]; };
    this.routes(pix, P);
    if (this.world.voyage) { this.voyagePins(pix, P, me); return; }

    // other captains' coves: a dot in their side's colour
    let own = null;
    for (const b of bases) {
      if (b.id === mine) { own = b; continue; }
      const [x, y] = P(b.bx, b.by);
      pix.disc(x, y, 2, C.ink);
      pix.plot(x, y, C[b.faction] || C.none);
    }

    // the ports: a flag over each town in the colours of whoever holds it now
    for (const p of ports) {
      const [x, y] = P(p.fort.x, p.fort.y);
      const owner = portOwner(p.control), col = FLAG[owner];
      if (p.stronghold) {
        // the castle's own flag, recoloured
        for (const [dx, dy] of [[-1, -6], [-1, -5], [0, -5]]) pix.plot(x + dx, y + dy, col);
      } else this.flag(pix, x, y - 3, owner);    // on a pole up from the town, clear of its name
    }

    // your cove, ringed in red
    if (own) {
      const [x, y] = P(own.bx, own.by);
      pix.ring(x, y, 6, C.ink);
      pix.ring(x, y, 5, C.red);
      pix.disc(x, y, 1, C.red);
      text(pix, 'YOUR SHIPYARD', x, y - 12, { col: C.red });
    }

    // your ship: her own hull from above, the way she is heading, with her wake behind her
    if (me) {
      const [x, y] = P(me.x, me.y);
      const c = Math.cos(me.heading), s = Math.sin(me.heading);
      for (let i = 3; i <= 12; i += 3) pix.plot(Math.round(x - c * (i + 10)), Math.round(y - s * (i + 10)), C.faded);
      if (performance.now() % 1000 < 600) pix.ring(x, y, 22, C.red);     // you are here, blinking
      this.ownShip(pix, x, y, me);
    }

    this.key(pix);
    this.pins.getContext('2d').putImageData(pix.img, 0, 0);
  }

  /**
   * A voyage's marks: each fort a castle with a red flag while its guns are
   * up and struck once they're silenced, each village a town (crossed out once
   * sacked), the ways out (wayMarks), and your ship, with a key to the marks. world.sites and world.edges are
   * kept up to date by the game.
   */
  voyagePins(pix, P, me) {
    const { sites = [], edges = [] } = this.world;
    const marks = this.wayMarks(P);
    for (const m of marks) this.wayRing(pix, m);
    for (const q of sites) {
      const [x, y] = P(q.fx, q.fy), bare = q.sacked || (q.loot < 10 && q.people <= 0), settled = q.kind === 'village' || q.kind === 'town';
      if (q.kind === 'tribe' && !this.world.found?.has(q.id)) continue;      // a camp is a discovery: on the chart once sighted
      if (q.kind === 'tribe') {
        // a little hut: a cone of thatch over a doorway, in ink
        for (let r = 0; r <= 4; r++) for (let i = -r; i <= r; i++) pix.plot(x + i, y - 4 + r, r === 4 || Math.abs(i) === r ? C.ink : C.faded);
        for (const dx of [-2, 2]) pix.plot(x + dx, y + 1, C.ink);
        text(pix, q.name.toUpperCase(), x + 7, y, { align: 'left', col: C.ink });
        text(pix, (q.noun || 'Tribe').toUpperCase(), x + 7, y + 9, { align: 'left', col: C.faded });
        continue;
      }
      if (q.kind === 'town') { pix.sprite('town', x - 4, y - 3); pix.sprite('town', x + 1, y - 1); }
      else if (settled) pix.sprite('town', x - 2, y - 2);
      else {
        pix.sprite('castle', x - 3, y - 6);
        const col = q.hp > 0 ? C.red : C.faded;
        for (const [dx, dy] of [[-1, -6], [-1, -5], [0, -5]]) pix.plot(x + dx, y + dy, col);
      }
      if (bare) for (let i = -3; i <= 3; i++) { pix.plot(x + i, y + i, C.ink); pix.plot(x + i, y - i, C.ink); }
      const state = bare ? 'SACKED' : q.kind === 'town' ? 'TOWN' : settled ? '' : q.hp > 0 ? `${Math.ceil(q.hp / q.hpMax * 100)}%` : 'SILENCED';
      text(pix, q.name.toUpperCase(), x + 7, y, { align: 'left', col: settled ? C.ink : C.red });
      if (state) text(pix, state, x + 7, y + 9, { align: 'left', col: C.faded });
    }
    // the derelicts a captain has heard of: a cross where she lies
    for (const w of this.world.wrecks || []) {
      if (w.emptied) continue;
      const [x, y] = P(w.x, w.y);
      for (let i = -2; i <= 2; i++) { pix.plot(x + i, y + i, C.red); pix.plot(x + i, y - i, C.red); }
      text(pix, `WRECK OF THE ${w.name.toUpperCase()}`, x + 6, y, { align: 'left', col: C.faded });
    }
    for (const m of marks) this.wayMark(pix, m);
    // the key clear of the ways out and of her (a ringed ship 22 px round)
    const ship = me ? (([x, y]) => [{ x: x - 26, y: y - 26, w: 52, h: 52 }])(P(me.x, me.y)) : [];
    // and of her party's ships, with the names over them
    for (const q of this.world.party || []) { const [x, y] = P(q.x, q.y); ship.push({ x: x - 26, y: y - 30, w: 52, h: 56 }); }
    const names = sites.filter((q) => q.kind !== 'tribe' || this.world.found?.has(q.id)).map((q) => { const [x, y] = P(q.fx, q.fy); return { x: x - 5, y: y - 8, w: measure(q.name.toUpperCase(), 8, 0) + 14, h: 22 }; });
    this.voyageKey(pix, [...marks.map((m) => m.arrow), ...(this.titleBox ? [this.titleBox] : [])], names, marks.map((m) => ({ x: m.x - m.r, y: m.y - m.r, w: 2 * m.r, h: 2 * m.r })), ship);
    this.treasurePin(pix, P, edges);
    // her party, wherever they are on the chart (Voyage.partyOf): each one's ship edged in the party's ink, her name over her
    for (const q of this.world.party || []) {
      if (q.sinking) continue;
      const [x, y] = P(q.x, q.y), c = Math.cos(q.heading), s = Math.sin(q.heading);
      const top = topView(CLASSES[q.cls]?.art, () => this.drawPins());
      if (top) this.shipFrom(pix, top, x, y, c, s, shipK(top.h), [C.ink, PARTY_INK]);
      else this.pointer(pix, x, y, c, s, false, PARTY_INK);
      // over her, or under her where she is close under the top of the chart
      text(pix, q.name.toUpperCase(), x, y - 18 < this.B + 10 ? y + 18 : y - 18, { col: PARTY_INK });
    }
    if (me) {
      const [x, y] = P(me.x, me.y);
      if (performance.now() % 1000 < 600) pix.ring(x, y, 22, C.red);
      this.ownShip(pix, x, y, me);
    }
    this.pins.getContext('2d').putImageData(pix.img, 0, 0);
  }

  /**
   * Where each way off a voyage's chart is marked. They lie on the chart's edge, so each has an arrow just inside the
   * frame pointing off the chart: green open, ochre closing, red closed (and crossed out). The key says which is which,
   * so there are no words by them on the chart. At sea, the compass points to the nearest, and pointing at one gives
   * its name and when it closes (src/client/poi.js).
   */
  wayMarks(P) {
    const { W, H, B } = this, edges = this.world.edges || [];
    const lo = B + 3, marks = [];
    for (const e of edges) {
      const [x, y] = P(e.x, e.y);
      // which side of the chart it leads off: the nearest
      const side = [[x - B, -1, 0], [W - B - x, 1, 0], [y - B, 0, -1], [H - B - y, 0, 1]].sort((a, b) => a[0] - b[0])[0];
      const [, dx, dy] = side;
      const soon = this.world.closesIn?.(e) ?? null;
      const state = e.closed ? 'closed' : soon !== null ? 'closing' : 'open';
      const col = state === 'closed' ? C.red : state === 'closing' ? GOLD_INK : C.green;
      const fill = state === 'closing' ? C.none : col;
      // the arrow: its point at the frame, 14 px long, 13 across
      const ax = dx ? (dx < 0 ? lo : W - lo) : Math.max(lo + 7, Math.min(W - lo - 7, x));
      const ay = dy ? (dy < 0 ? lo : H - lo) : Math.max(lo + 7, Math.min(H - lo - 7, y));
      const arrow = { x: Math.min(ax, ax - dx * 14) - (dy ? 7 : 0), y: Math.min(ay, ay - dy * 14) - (dx ? 7 : 0), w: 15, h: 15 };
      marks.push({ e, x, y, r: Math.max(6, Math.round(e.r * this.k)), dx, dy, ax, ay, col, fill, state, arrow });
    }
    return marks;
  }

  /** The water a way out takes in, dotted round it (half of it lies off the chart), under the other marks. */
  wayRing(pix, m) {
    const n = Math.max(24, Math.round(m.r * 4));
    for (let j = 0; j < n; j += 2) { const t = j / n * Math.PI * 2; pix.plot(Math.round(m.x + Math.cos(t) * m.r), Math.round(m.y + Math.sin(t) * m.r), m.col); }
  }

  /** A way out's arrow off the chart. */
  wayMark(pix, m) {
    this.wayArrow(pix, m.ax, m.ay, m.dx, m.dy, m.fill, m.state === 'closed');
  }

  /** An arrow pointing (dx, dy) with its point at (x, y): filled in col, edged in ink; crossed out if closed. */
  wayArrow(pix, x, y, dx, dy, col, closed, len = 14, half = 6) {
    const px = -dy, py = dx;                                         // across it
    const bx = x - dx * len, by = y - dy * len, nx = x - dx * 7, ny = y - dy * 7;
    // the head, and a shaft back from it
    pix.tri(x, y, nx + px * half, ny + py * half, nx - px * half, ny - py * half, col);
    for (let w = -2; w <= 2; w++) pix.line(nx + px * w, ny + py * w, bx + px * w, by + py * w, col);
    pix.line(x, y, nx + px * (half + 1), ny + py * (half + 1), C.ink); pix.line(x, y, nx - px * (half + 1), ny - py * (half + 1), C.ink);
    pix.line(nx + px * (half + 1), ny + py * (half + 1), nx + px * 3, ny + py * 3, C.ink); pix.line(nx - px * (half + 1), ny - py * (half + 1), nx - px * 3, ny - py * 3, C.ink);
    pix.line(nx + px * 3, ny + py * 3, bx + px * 3, by + py * 3, C.ink); pix.line(nx - px * 3, ny - py * 3, bx - px * 3, by - py * 3, C.ink);
    pix.line(bx + px * 3, by + py * 3, bx - px * 3, by - py * 3, C.ink);
    if (closed) {
      const cx = x - dx * 7, cy = y - dy * 7;
      for (let i = -5; i <= 5; i++) for (const o of [0, 1]) { pix.plot(cx + i + o, cy + i, C.ink); pix.plot(cx + i + o, cy - i, C.ink); }
    }
  }

  /**
   * The key to a voyage's chart, in a corner clear of the ways out and of its title, or wherever it hides least: how a way
   * out is marked and what getting out by one takes, and your ship and the trade routes.
   */
  voyageKey(pix, keepOff, names = [], rings = [], her = []) {
    // folded, a slip with the three arrows on it and KEY; open, every mark and what getting out takes (on a line of its
    // own under the first, faded, so the key stays narrow)
    const rows = [['open', 'WAY OUT', `HOLD ${EXIT_TIME} S INSIDE`], ['closing', 'CLOSING SOON'], ['closed', 'CLOSED'], ['ship', 'YOUR SHIP'], ['route', 'TRADE ROUTE']];
    const lh = 13, sub = 9, w = Math.max(...rows.flatMap((r) => r.slice(1).map((l) => measure(l, 8, 0)))) + 30;
    const h = rows.length * lh + rows.filter((r) => r[2]).length * sub + 6;
    const tw = 3 * 13 + measure('KEY', 8, 1) + 16, th = 14;
    const { W, H, B } = this, m = B + 5;
    const over = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
    // the slip in a corner clear of the arrows, the title, her, the names of places and the rings of the ways out; else
    // wherever on the chart hides least: never an arrow or the title if it can help it, then as few names as it can,
    // then rings, the rose and the chart's own names (this.taken), and over land rather than sea. That place is worked
    // out once for the chart (her ship goes over it, so she never hides under it), so it does not wander as she sails
    const corners = [[W - m - tw, m], [W - m - tw, H - m - th], [m, H - m - th]].map(([x, y]) => ({ x, y, w: tw, h: th }));
    const hides = (b) => (keepOff.some((q) => over(b, q)) ? 1000 : 0) + names.filter((q) => over(b, q)).length * 10 + rings.filter((q) => over(b, q)).length * 5;
    let at = corners.find((b) => !hides(b) && !her.some((q) => over(b, q)));
    const fit = `${W}x${H}:${names.length}`;
    if (!at && this.keyAt?.fit === fit) at = this.keyAt.at;
    if (!at) {
      const { dm } = this, drawn = this.taken || [];
      const wet = (b) => { let n = 0, k = 0; for (let y = b.y; y <= b.y + th; y += 4) for (let x = b.x; x <= b.x + tw; x += 4) { k++; if (dm[y * W + x] > 0) n++; } return n / k; };
      let best = Infinity;
      for (let y = m; y <= H - m - th; y += 4) for (let x = m; x <= W - m - tw; x += 4) {
        const b = { x, y, w: tw, h: th }, c = hides(b) + drawn.filter((q) => over(b, q)).length * 10 + wet(b) * 4;
        if (c < best) { best = c; at = b; }
      }
      at ||= corners[0];
      this.keyAt = { fit, at };
    }
    const open = this.keyOpen || this.keyPinned;
    // open, it grows from the slip's corner toward the middle of the chart
    const box = open ? {
      x: Math.max(m, Math.min(W - m - w, at.x + tw / 2 > W / 2 ? at.x + tw - w : at.x)),
      y: Math.max(m, Math.min(H - m - h, at.y + th / 2 > H / 2 ? at.y + th - h : at.y)), w, h,
    } : at;
    const x0 = Math.round(box.x), y0 = Math.round(box.y), x1 = x0 + box.w, y1 = y0 + box.h;
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) pix.plot(x, y, (x + y) % 9 === 0 ? C.paper : C.paperHi);
    pix.line(x0, y0, x1, y0, C.ink); pix.line(x0, y1, x1, y1, C.ink); pix.line(x0, y0, x0, y1, C.ink); pix.line(x1, y0, x1, y1, C.ink);
    pix.line(x0 + 1, y1 + 1, x1 + 1, y1 + 1, C.edge); pix.line(x1 + 1, y0 + 1, x1 + 1, y1 + 1, C.edge);
    this.placeKeyHit({ x: x0, y: y0, w: box.w + 2, h: box.h + 2 }, open);
    if (!open) {
      ['open', 'closing', 'closed'].forEach((kind, i) => this.wayArrow(pix, x0 + 13 + i * 13, y0 + 7, 1, 0, kind === 'closed' ? C.red : kind === 'closing' ? C.none : C.green, kind === 'closed', 9, 3));
      text(pix, 'KEY', x0 + 3 * 13 + 7, y0 + 7, { align: 'left', col: C.ink, halo: null, spacing: 1 });
      return;
    }
    let cy = y0 + 9 - lh;
    rows.forEach(([kind, label, more]) => {
      cy += lh;
      const ix = x0 + 11;
      if (kind === 'open' || kind === 'closing' || kind === 'closed') {
        this.wayArrow(pix, ix + 6, cy, 1, 0, kind === 'closed' ? C.red : kind === 'closing' ? C.none : C.green, kind === 'closed', 11, 4);
      } else if (kind === 'ship') {
        const top = this.live?.me && tops.get(CLASSES[this.live.me.ship?.cls]?.art);
        if (top) this.shipFrom(pix, top, ix + 1, cy, 1, 0, 15 / top.h); else this.pointer(pix, ix, cy, 1, 0);
      } else for (let d = -6; d <= 6; d += 3) pix.plot(ix + d, cy, ROUTE);
      text(pix, label, x0 + 23, cy, { align: 'left', col: C.ink, halo: null });
      if (more) { cy += sub; text(pix, more, x0 + 23, cy, { align: 'left', col: C.faded, halo: null }); }
    });
  }

  /** The button over the key, in screen pixels over the chart's own (b, in the chart's pixels). */
  placeKeyHit(b, open) {
    const hit = this.keyHit, s = this.pins.offsetWidth / this.W || 1;
    if (!hit) return;
    hit.hidden = false;
    Object.assign(hit.style, { left: b.x * s + 'px', top: b.y * s + 'px', width: b.w * s + 'px', height: b.h * s + 'px' });
    hit.setAttribute('aria-expanded', String(open));
    hit.title = open ? (this.keyPinned ? 'Click to fold the key away' : 'Click to keep the key open') : '';
  }

  /**
   * The treasure galleon (world.treasure, src/sim/voyage.js), as every captain is told of her: her own model, outlined in gilt,
   * where she is, with a dotted line to the way out she is bound for, or a gold cross where her wreck lies.
   */
  treasurePin(pix, P, edges) {
    const T = this.world.treasure;
    if (!T || !['sailing', 'struck', 'taken', 'sunk'].includes(T.state)) return;
    const [x, y] = P(T.x, T.y);
    const blink = performance.now() % 1200 < 700;
    // her name on a slip of paper, over whatever else is drawn there, on the side of her with room for it
    const slip = (lines) => {
      const w = Math.max(...lines.map((l) => measure(l[0], 8, 0))) + 6, h = lines.length * 9 + 3;
      const lo = this.B + 4, hi = this.W - this.B - 4 - w, gap = T.state === 'sunk' ? 12 : 28;
      const right = x + gap + w <= this.W - this.B - 4 || x - gap - w < lo;
      const x0 = Math.max(lo, Math.min(hi, right ? x + gap : x - gap - w)), y0 = Math.max(this.B + 4, Math.min(this.H - this.B - 4 - h, y - 6));
      for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) pix.plot(x0 + i, y0 + j, C.paperHi);
      pix.line(x0 - 1, y0 - 1, x0 + w, y0 - 1, GOLD); pix.line(x0 - 1, y0 + h, x0 + w, y0 + h, GOLD);
      pix.line(x0 - 1, y0 - 1, x0 - 1, y0 + h, GOLD); pix.line(x0 + w, y0 - 1, x0 + w, y0 + h, GOLD);
      lines.forEach(([str, col], i) => text(pix, str, x0 + 3, y0 + 6 + i * 9, { align: 'left', col, halo: null }));
    };
    if (T.state === 'sunk') {
      for (let i = -3; i <= 3; i++) for (const d of [0, 1]) { pix.plot(x + i + d, y + i, GOLD); pix.plot(x + i + d, y - i, GOLD); }
      if (blink) pix.ring(x, y, 8, GOLD);
      slip([['TREASURE WRECK', GOLD_INK], [`THE ${T.name.toUpperCase()}`, C.faded]]);
      return;
    }
    const to = edges.find((e) => e.id === T.to);
    if (to && T.state === 'sailing') {
      const [ex, ey] = P(to.x, to.y), L = Math.hypot(ex - x, ey - y);
      for (let d = 27; d < L; d += 4) pix.plot(Math.round(x + (ex - x) * d / L), Math.round(y + (ey - y) * d / L), GOLD);
    }
    // her own model, as your ship is drawn but gilt: edged in ink, a band of gold, and dark gold outside it, with
    // sparkles of gold going round her; until her model has loaded, a gold pointer
    const c = Math.cos(T.heading), s = Math.sin(T.heading), top = topView(CLASSES.galleon.art, () => this.drawPins());
    pix.ring(x, y, 24, blink ? GOLD : GOLD_INK);
    if (top) {
      this.shipFrom(pix, top, x, y, c, s, shipK(top.h), [C.ink, GOLD, GOLD_INK]);
      const t = performance.now() / 1000;
      for (let i = 0; i < 3; i++) {
        const a = t * 0.6 + i * Math.PI * 2 / 3, r = 2 + Math.round(1.5 + 1.5 * Math.sin(t * 3 + i * 2.1));
        sparkle(pix, Math.round(x + Math.cos(a) * 24), Math.round(y + Math.sin(a) * 24), r);      // going round her ring
      }
    } else this.pointer(pix, x, y, c, s, true, GOLD);
    const sub = T.state === 'struck' ? 'STRUCK HER COLORS' : T.state === 'taken' ? `TAKEN BY ${(T.by || 'A CAPTAIN').toUpperCase()}` : to ? `BOUND OUT BY ${to.name.toUpperCase()}` : '';
    slip([['TREASURE GALLEON', GOLD_INK], ...(sub ? [[sub, C.faded]] : [])]);
  }

  /**
   * The trade routes (world.routes, from the server): a dotted line along each,
   * the way the merchantmen go, both ways, and its name beside it, out at sea
   * and clear of the towns and the other names.
   */
  routes(pix, P) {
    const routes = this.world.routes || [];
    for (const r of routes) {
      const pts = r.pts.map(([x, y]) => P(x, y));
      let run = 0;
      for (let i = 1; i < pts.length; i++) {
        const [ax, ay] = pts[i - 1], [bx, by] = pts[i], L = Math.hypot(bx - ax, by - ay);
        for (let d = 0; d < L; d += 1, run += 1) if (run % 3 === 0) pix.plot(Math.round(ax + (bx - ax) * d / L), Math.round(ay + (by - ay) * d / L), ROUTE);
      }
    }
    for (const l of this.routeLabels(routes, P)) text(pix, l.str, l.x, l.y, { col: ROUTE });
  }

  /** Where each route's name goes: worked out once for each size of the chart. */
  routeLabels(routes, P) {
    const own = this.live?.bases?.find((b) => b.id === this.live.mine);
    const key = `${this.W}x${this.H}:${routes.map((r) => r.name).join()}:${own ? own.bx + ',' + own.by : ''}`;
    if (this.labelKey === key) return this.labels;
    const { W, H, B, dm } = this;
    const taken = [...(this.taken || [])];
    const box = (x, y, w, h) => ({ x, y, w, h });
    // your cove, ringed and named
    if (own) { const [x, y] = P(own.bx, own.by); taken.push(box(x - 26, y - 18, 52, 26)); }
    // a voyage's marks are drawn over the chart, not painted into it: keep clear of them too
    for (const q of this.world.voyage ? (this.world.sites || []).filter((q) => q.kind !== 'tribe' || this.world.found?.has(q.id)) : []) { const [x, y] = P(q.fx, q.fy); taken.push(box(x - 5, y - 8, measure(q.name.toUpperCase(), 8, 0) + 14, 22)); }
    if (this.world.voyage) for (const m of this.wayMarks(P)) taken.push(m.arrow);
    const over = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
    const sea = (x, y) => { const v = dm?.[Math.round(y) * W + Math.round(x)]; return v === undefined ? 1 : v; };
    const out = [];
    for (const r of routes) {
      if (!r.name) continue;
      const str = r.name.toUpperCase(), w = measure(str, 8, 0) + 2, pts = r.pts.map(([x, y]) => P(x, y));
      // where along the route, by its length on the chart: the point there and the way it runs
      const run = [0];
      for (let i = 1; i < pts.length; i++) run.push(run[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
      const total = run[run.length - 1];
      const at = (d) => {
        d = Math.max(0, Math.min(total, d));
        let i = 1;
        while (i < pts.length - 1 && run[i] < d) i++;
        const f = (d - run[i - 1]) / ((run[i] - run[i - 1]) || 1);
        return [pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * f, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * f];
      };
      let best = null, bs = -Infinity;
      if (total < w * 0.8) continue;
      for (const f of [0.5, 0.4, 0.6, 0.3, 0.7, 0.2, 0.8]) for (const side of [1, -1]) for (const off of [8, 14]) {
        const [mx, my] = at(total * f), [ax, ay] = at(total * f - 15), [bx, by] = at(total * f + 15);
        const L = Math.hypot(bx - ax, by - ay) || 1, nx = -(by - ay) / L, ny = (bx - ax) / L;
        const cx = mx + nx * side * off, cy = my + ny * side * off;
        const b = box(cx - w / 2, cy - 5, w, 10);
        if (b.x < B + 3 || b.x + b.w > W - B - 3 || b.y < B + 3 || b.y + b.h > H - B - 3) continue;
        let score = -Math.abs(f - 0.5) * 20 - off * 0.5;
        for (const t of taken) if (over(t, b)) score -= 100;
        // out at sea, where the name can be read over the water
        for (const [sx, sy] of [[b.x, cy], [cx, cy], [b.x + b.w, cy]]) if (sea(sx, sy) < 3) score -= 15;
        // and not lying across its own line
        for (let k = 0; k <= 8; k++) { const [px, py] = at(total * f + (k - 4) * w / 8); if (over(b, box(px - 1, py - 1, 2, 2))) score -= 8; }
        if (score > bs) { bs = score; best = { str, x: Math.round(cx), y: Math.round(cy), b }; }
      }
      if (!best) continue;
      out.push(best); taken.push(best.b);
    }
    this.labelKey = key; this.labels = out;
    return out;
  }

  /** A little flag on a pole, the pole's foot at x, y. */
  flag(pix, x, y, owner) {
    for (let j = 0; j <= 6; j++) pix.plot(x, y - j, C.ink);
    for (let j = 0; j < 4; j++) for (let i = 1; i <= 5; i++) {
      const edge = j === 0 || j === 3 || i === 5;
      pix.plot(x + i, y - 6 + j, edge ? C.ink : FLAG[owner]);
    }
    if (owner === 'pirate') { pix.plot(x + 2, y - 5, BONE); pix.plot(x + 3, y - 4, BONE); pix.plot(x + 2, y - 4, BONE); }
  }

  /**
   * Your ship where she is: her own hull as seen from above (topView), turned the way she is heading, with a line of
   * paper round her so she stands out over coasts and other marks. Until her model has loaded, a red pointer.
   */
  ownShip(pix, x, y, me) {
    const c = Math.cos(me.heading), s = Math.sin(me.heading);
    const top = topView(CLASSES[me.ship?.cls]?.art, () => this.drawPins());
    if (!top) { this.pointer(pix, x, y, c, s, true); return; }
    this.shipFrom(pix, top, x, y, c, s, shipK(top.h));
  }

  /** A model seen from above (topView), k chart px to a voxel, centered on (x, y) and turned to (c, s), with a line of each of rims round her. */
  shipFrom(pix, top, x, y, c, s, k, rims = [C.ink, C.paperHi]) {
    const R = Math.ceil(Math.max(top.w, top.h) * k / 2) + 1 + rims.length, N = 2 * R + 1, on = new Uint8Array(N * N), col = new Float32Array(N * N * 3);
    const cu = top.w / 2, cv = top.h / 2, n = SHIP_SS * SHIP_SS;
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      // sample the model under this chart px: its bow, down the strip, turned to lie along her heading
      let a = 0, r = 0, g = 0, b = 0;
      for (let q = 0; q < n; q++) {
        const dx = i - R - 0.5 + ((q % SHIP_SS) + 0.5) / SHIP_SS, dy = j - R - 0.5 + (Math.floor(q / SHIP_SS) + 0.5) / SHIP_SS;
        const u = Math.floor(cu + (dx * s - dy * c) / k), v = Math.floor(cv + (dx * c + dy * s) / k);
        if (u < 0 || v < 0 || u >= top.w || v >= top.h) continue;
        const o = (v * top.w + u) * 4, al = top.d[o + 3] / 255;
        a += al; r += top.d[o] * al; g += top.d[o + 1] * al; b += top.d[o + 2] * al;
      }
      if (a / n < 0.4) continue;      // too little of her in it: the paper shows
      const t = j * N + i;
      on[t] = 1; col[t * 3] = r / a; col[t * 3 + 1] = g / a; col[t * 3 + 2] = b / a;
    }
    // a line round her for each of rims, from the inside out: an edge of ink, then a line of paper, unless told otherwise
    const at = (i, j, v) => i >= 0 && j >= 0 && i < N && j < N && on[j * N + i] === v;
    for (let v = 2; v <= rims.length + 1; v++) for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      if (!on[j * N + i] && (at(i - 1, j, v - 1) || at(i + 1, j, v - 1) || at(i, j - 1, v - 1) || at(i, j + 1, v - 1))) on[j * N + i] = v;
    }
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const t = j * N + i;
      if (on[t] === 1) pix.plot(x - R + i, y - R + j, [col[t * 3], col[t * 3 + 1], col[t * 3 + 2]].map(Math.round));
      else if (on[t]) pix.plot(x - R + i, y - R + j, rims[on[t] - 2]);
    }
  }

  pointer(pix, x, y, c, s, big = false, col = C.red) {
    const k = big ? 1.3 : 1;
    const pt = (f, side) => [x + (c * f - s * side) * k, y + (s * f + c * side) * k];
    const [tx, ty] = pt(6, 0), [lx, ly] = pt(-4, -3.5), [rx, ry] = pt(-4, 3.5), [bx, by] = pt(-2, 0);
    if (big) {
      // a halo of paper round it, so it stands out over coasts and other marks
      for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
        pix.line(tx + dx, ty + dy, lx + dx, ly + dy, C.paperHi); pix.line(lx + dx, ly + dy, bx + dx, by + dy, C.paperHi);
        pix.line(bx + dx, by + dy, rx + dx, ry + dy, C.paperHi); pix.line(rx + dx, ry + dy, tx + dx, ty + dy, C.paperHi);
      }
    }
    pix.tri(tx, ty, lx, ly, bx, by, col);
    pix.tri(tx, ty, bx, by, rx, ry, col);
    pix.line(tx, ty, lx, ly, C.ink); pix.line(lx, ly, bx, by, C.ink);
    pix.line(bx, by, rx, ry, C.ink); pix.line(rx, ry, tx, ty, C.ink);
  }

  /** The key, on a slip of paper in the empty Atlantic at the top right. */
  key(pix) {
    const rows = [['flag', 'crown', 'HELD FOR THE CROWN'], ['flag', 'pirate', 'HELD BY THE BRETHREN'], ['flag', 'neutral', 'A FREE PORT'],
      ['ship', null, 'YOUR SHIP'], ['cove', null, 'YOUR SHIPYARD'], ['dot', null, 'OTHER CAPTAINS'], ['route', null, 'TRADE ROUTE']];
    const lh = 11, w = Math.max(...rows.map((r) => measure(r[2], 8, 0))) + 26, h = rows.length * lh + 8;
    const x1 = this.W - this.B - 5, x0 = x1 - w, y0 = this.B + 5, y1 = y0 + h;
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) pix.plot(x, y, (x + y) % 9 === 0 ? C.paper : C.paperHi);
    pix.line(x0, y0, x1, y0, C.ink); pix.line(x0, y1, x1, y1, C.ink); pix.line(x0, y0, x0, y1, C.ink); pix.line(x1, y0, x1, y1, C.ink);
    pix.line(x0 + 1, y1 + 1, x1 + 1, y1 + 1, C.edge); pix.line(x1 + 1, y0 + 1, x1 + 1, y1 + 1, C.edge);
    rows.forEach(([kind, owner, label], i) => {
      const cy = y0 + 8 + i * lh, ix = x0 + 9;
      if (kind === 'flag') this.flag(pix, ix - 3, cy + 3, owner);
      else if (kind === 'ship') {
        // your ship as she is drawn on the chart, small, bow to the right
        const top = this.live?.me && tops.get(CLASSES[this.live.me.ship?.cls]?.art);
        if (top) this.shipFrom(pix, top, ix, cy, 1, 0, 5 / top.w); else this.pointer(pix, ix, cy, 1, 0);
      }
      else if (kind === 'cove') { pix.ring(ix, cy, 4, C.red); pix.disc(ix, cy, 1, C.red); }
      else if (kind === 'route') { for (let d = -6; d <= 6; d += 3) pix.plot(ix + d, cy, ROUTE); }
      else { pix.disc(ix, cy, 2, C.ink); pix.plot(ix, cy, C.none); }
      text(pix, label, x0 + 19, cy, { align: 'left', col: C.ink, halo: null });
    });
  }
}
