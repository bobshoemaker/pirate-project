/**
 * The chart (M): the whole Caribbean, who holds each port, and where you are.
 */
import { WORLD_W, WORLD_H } from '../sim/chart.js';
import { portOwner, FACTIONS } from '../sim/factions.js';

const OWNER_COLOR = { crown: FACTIONS.crown.color, pirate: '#f3e9cf', neutral: '#e8b84a' };

export class MapView {
  constructor(canvas, polys) {
    this.canvas = canvas;
    const W = 1200, H = Math.round(W * WORLD_H / WORLD_W);
    canvas.width = W; canvas.height = H;
    this.k = W / WORLD_W;
    // the coasts, drawn once
    const base = this.base = document.createElement('canvas');
    base.width = W; base.height = H;
    const g = base.getContext('2d');
    g.fillStyle = '#123a63';
    g.fillRect(0, 0, W, H);
    // a faint graticule, every two degrees
    g.strokeStyle = 'rgba(243,233,207,0.10)';
    g.lineWidth = 1;
    for (let i = 0; i <= 31; i += 2) { const x = Math.round(i / 31 * W) + 0.5; g.beginPath(); g.moveTo(x, 0); g.lineTo(x, H); g.stroke(); }
    for (let i = 0; i <= 20; i += 2) { const y = Math.round(i / 20 * H) + 0.5; g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke(); }
    g.fillStyle = '#c9b486';
    g.strokeStyle = '#7a6a48';
    for (const p of polys) {
      g.beginPath();
      for (let i = 0; i < p.length; i += 2) {
        const x = p[i] * this.k, y = p[i + 1] * this.k;
        if (i === 0) g.moveTo(x, y); else g.lineTo(x, y);
      }
      g.closePath();
      g.fill();
      g.stroke();
    }
  }

  get open() { return !this.canvas.hidden; }
  toggle() { this.canvas.hidden = !this.canvas.hidden; }

  /** ports: with control; me: { x, y, heading } or null. */
  draw(ports, me) {
    if (this.canvas.hidden) return;
    const g = this.canvas.getContext('2d'), k = this.k;
    g.drawImage(this.base, 0, 0);
    g.font = '11px Silkscreen, monospace';
    g.textBaseline = 'middle';
    for (const p of ports) {
      const owner = portOwner(p.control);
      const x = p.x * k, y = p.y * k;
      g.fillStyle = '#121320';
      g.fillRect(x - 5, y - 5, 10, 10);
      g.fillStyle = OWNER_COLOR[owner];
      g.fillRect(x - 3, y - 3, 6, 6);
      if (p.stronghold) { g.strokeStyle = OWNER_COLOR[owner]; g.strokeRect(x - 7.5, y - 7.5, 15, 15); }
      // names near the right edge go on the left of their port
      const w = g.measureText(p.name).width;
      const tx = x + 8 + w > this.canvas.width - 4 ? x - 8 - w : x + 8;
      g.fillStyle = '#121320';
      g.fillText(p.name, tx + 1, y + 1);
      g.fillStyle = OWNER_COLOR[owner];
      g.fillText(p.name, tx, y);
    }
    if (me) {
      const x = me.x * k, y = me.y * k;
      g.save();
      g.translate(x, y);
      g.rotate(me.heading);
      g.fillStyle = '#121320';
      g.beginPath(); g.moveTo(11, 0); g.lineTo(-7, -7); g.lineTo(-3, 0); g.lineTo(-7, 7); g.closePath(); g.fill();
      g.fillStyle = '#6fd0f0';
      g.beginPath(); g.moveTo(8, 0); g.lineTo(-5, -5); g.lineTo(-2, 0); g.lineTo(-5, 5); g.closePath(); g.fill();
      g.restore();
    }
    // the key
    const keys = [['crown', 'Held for the Crown'], ['pirate', 'Held by the Brethren'], ['neutral', 'Free port']];
    g.fillStyle = 'rgba(11,26,48,0.85)';
    g.fillRect(10, this.canvas.height - 72, 190, 62);
    keys.forEach(([o, label], i) => {
      const y = this.canvas.height - 60 + i * 18;
      g.fillStyle = OWNER_COLOR[o];
      g.fillRect(20, y - 3, 6, 6);
      g.fillText(label, 34, y);
    });
  }
}
