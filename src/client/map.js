/**
 * The chart (M): the same old chart of the West Indies the game opens on,
 * with what is happening now marked over it: who holds each port, the
 * captains' coves, your own, and where your ship is.
 *
 * The parchment, coasts, roses and towns are painted by the opening's own
 * code (once per size); only the marks are redrawn as the game goes on.
 */
import { Opening, Pix } from './opening.js';
import { portOwner } from '../sim/factions.js';
import { C, text, measure } from './pix.js';

// a port's flag, in its holder's colours: the Crown's red, the Brethren's black with a white skull, a free port's ochre
const FLAG = { crown: C.crown, pirate: C.pirate, neutral: C.none };
const BONE = [236, 228, 206];

export class MapView extends Opening {
  /** el: the #map container; world: { chart, ports, cays }. */
  constructor(el, world) {
    super(el, world);
    this.fill = [0.94, 0.88];      // leave the edges of the screen to the game going on behind it
    this.live = { ports: [], me: null, bases: [], mine: null };
  }

  get open() { return !this.el.hidden; }

  toggle() {
    if (this.el.hidden) this.show({ pickable: false });
    else this.el.hidden = true;
  }

  // the chart stays in the page between openings; only lay it out while it is up
  hide() { this.el.hidden = true; }
  layout() { if (!this.el.hidden) super.layout(); }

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
    const P = (x, y) => { const [a, b] = this.at(x, y); return [Math.round(a), Math.round(b)]; };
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
      text(pix, 'YOUR COVE', x, y - 12, { col: C.red });
    }

    // your ship: a red pointer the way she is heading, with her wake behind her
    if (me) {
      const [x, y] = P(me.x, me.y);
      const c = Math.cos(me.heading), s = Math.sin(me.heading);
      for (let i = 3; i <= 12; i += 3) pix.plot(Math.round(x - c * (i + 4)), Math.round(y - s * (i + 4)), C.faded);
      if (performance.now() % 1000 < 600) pix.ring(x, y, 10, C.red);     // you are here, blinking
      this.pointer(pix, x, y, c, s, true);
    }

    this.key(pix);
    this.pins.getContext('2d').putImageData(pix.img, 0, 0);
  }

  /**
   * A voyage's marks: each fort a castle with a red flag while its guns are
   * up and struck once they're silenced, each village a town (crossed out once
   * sacked), the ways out ringed in green, and your ship. world.sites and
   * world.edges are kept up to date by the game.
   */
  voyagePins(pix, P, me) {
    const { sites = [], edges = [] } = this.world;
    for (const e of edges) {
      const [x, y] = P(e.x, e.y), r = Math.max(4, Math.round(e.r * this.k));
      for (let j = 0; j < 24; j++) if (j % 2 === 0) { const t = j / 24 * Math.PI * 2; pix.plot(Math.round(x + Math.cos(t) * r), Math.round(y + Math.sin(t) * r), C.green); }
      text(pix, e.name.toUpperCase(), x, y + r + 6, { col: C.green });
    }
    for (const q of sites) {
      const [x, y] = P(q.fx, q.fy), bare = q.loot < 10 && q.people <= 0;
      if (q.kind === 'village') pix.sprite('town', x - 2, y - 2);
      else {
        pix.sprite('castle', x - 3, y - 6);
        const col = q.hp > 0 ? C.red : C.faded;
        for (const [dx, dy] of [[-1, -6], [-1, -5], [0, -5]]) pix.plot(x + dx, y + dy, col);
      }
      if (bare) for (let i = -3; i <= 3; i++) { pix.plot(x + i, y + i, C.ink); pix.plot(x + i, y - i, C.ink); }
      const state = bare ? 'SACKED' : q.kind === 'village' ? '' : q.hp > 0 ? `${Math.ceil(q.hp / q.hpMax * 100)}%` : 'SILENCED';
      text(pix, q.name.toUpperCase(), x + 7, y, { align: 'left', col: q.kind === 'village' ? C.ink : C.red });
      if (state) text(pix, state, x + 7, y + 9, { align: 'left', col: C.faded });
    }
    if (me) {
      const [x, y] = P(me.x, me.y);
      const c = Math.cos(me.heading), s = Math.sin(me.heading);
      if (performance.now() % 1000 < 600) pix.ring(x, y, 10, C.red);
      this.pointer(pix, x, y, c, s, true);
    }
    this.pins.getContext('2d').putImageData(pix.img, 0, 0);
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

  pointer(pix, x, y, c, s, big = false) {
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
    pix.tri(tx, ty, lx, ly, bx, by, C.red);
    pix.tri(tx, ty, bx, by, rx, ry, C.red);
    pix.line(tx, ty, lx, ly, C.ink); pix.line(lx, ly, bx, by, C.ink);
    pix.line(bx, by, rx, ry, C.ink); pix.line(rx, ry, tx, ty, C.ink);
  }

  /** The key, on a slip of paper in the empty Atlantic at the top right. */
  key(pix) {
    const rows = [['flag', 'crown', 'HELD FOR THE CROWN'], ['flag', 'pirate', 'HELD BY THE BRETHREN'], ['flag', 'neutral', 'A FREE PORT'],
      ['ship', null, 'YOUR SHIP'], ['cove', null, 'YOUR COVE'], ['dot', null, 'OTHER CAPTAINS']];
    const lh = 11, w = Math.max(...rows.map((r) => measure(r[2], 8, 0))) + 26, h = rows.length * lh + 8;
    const x1 = this.W - this.B - 5, x0 = x1 - w, y0 = this.B + 5, y1 = y0 + h;
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) pix.plot(x, y, (x + y) % 9 === 0 ? C.paper : C.paperHi);
    pix.line(x0, y0, x1, y0, C.ink); pix.line(x0, y1, x1, y1, C.ink); pix.line(x0, y0, x0, y1, C.ink); pix.line(x1, y0, x1, y1, C.ink);
    pix.line(x0 + 1, y1 + 1, x1 + 1, y1 + 1, C.edge); pix.line(x1 + 1, y0 + 1, x1 + 1, y1 + 1, C.edge);
    rows.forEach(([kind, owner, label], i) => {
      const cy = y0 + 8 + i * lh, ix = x0 + 9;
      if (kind === 'flag') this.flag(pix, ix - 3, cy + 3, owner);
      else if (kind === 'ship') this.pointer(pix, ix, cy, 1, 0);
      else if (kind === 'cove') { pix.ring(ix, cy, 4, C.red); pix.disc(ix, cy, 1, C.red); }
      else { pix.disc(ix, cy, 2, C.ink); pix.plot(ix, cy, C.none); }
      text(pix, label, x0 + 19, cy, { align: 'left', col: C.ink, halo: null });
    });
  }
}
