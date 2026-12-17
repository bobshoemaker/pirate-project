// The chart only chooses a destination. The existing departure review owns deployment.
import { bounds, spans, width } from '../../assets/voyage-chart.js';
import { C, fbm, hash } from './pix.js';
import { Opening, Pix } from './opening.js';
import { CONDITION_ICONS } from './pixicons.js';

const labels = {
  strait: 'Gibraltar', sound: 'The Sound', pearl: 'Pearl River',
  stmarie: 'Sainte-Marie', cyclades: 'Cyclades', malacca: 'Malacca',
};
const height = spans.length;
const project = (lon, lat) => [(lon - bounds.west) / (bounds.east - bounds.west), (bounds.north - lat) / (bounds.north - bounds.south)];

// Reuse the in-game chart's ink, grain, compass rose and ship. The only data
// baked for the overview is its coastline (tools/build_voyage_chart.mjs).
let background;
function paintChart() {
  if (background) return background;
  const pix = new Pix(width, height);
  const earth = new Uint8Array(width * height);
  spans.forEach((row, y) => {
    for (let i = 0; i < row.length; i += 2) earth.fill(1, y * width + row[i], y * width + row[i + 1]);
  });
  const land = (x, y) => earth[Math.max(0, Math.min(height - 1, y)) * width + Math.max(0, Math.min(width - 1, x))];
  const color = (a, b, f) => a.map((v, i) => v + (b[i] - v) * f);
  const sea = color(C.seaWash, C.serpent, 0.3);
  const coast = color(C.ink, C.faded, 0.5);
  const waves = [];
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const dry = land(x, y);
    const n = fbm(x / 32, y / 32, 17) + hash(x, y) * 0.12;
    const edge = Math.min(x, width - x, y, height - y);
    const near = (d) => dry !== land(x - d, y) || dry !== land(x + d, y) || dry !== land(x, y - d) || dry !== land(x, y + d);
    if (dry) {
      pix.plot(x, y, near(1) ? coast : near(2) ? C.edge : color(C.paperHi, C.landLo, n));
    } else {
      pix.plot(x, y, color(sea, C.seaWash, n));
      if (near(2)) pix.plot(x, y, C.paperHi, 0.7);
      else if (near(3) || (near(5) && (x + y) % 2)) pix.plot(x, y, C.serpentLo, 0.45);
      else if (hash(x, y, 61) < 0.00075 && !near(8)) waves.push([x, y]);
    }
    if (edge < 15) pix.plot(x, y, C.burn, (15 - edge) * 0.017);
  }
  for (const [x, y] of waves) {
    if (Math.hypot(x - 47, y - 191) > 35 && !land(x + 6, y + 1)) pix.sprite('wave', x, y);
  }
  // Sparse chains of hills in the interior, leaving room for chart labels.
  for (const [lon, lat, count] of [[-5, 29, 4], [14, 1, 4], [26, -27, 3], [39, 11, 3], [73, 37, 6], [85, 31, 4], [94, 50, 5], [60, 55, 3], [130, -24, 3]]) {
    const [u, v] = project(lon, lat);
    for (let i = 0; i < count; i++) {
      const x = Math.round(u * width) + i * 5, y = Math.round(v * height + 2 * Math.sin(i + lat));
      if (land(x, y) && land(x + 6, y + 3)) pix.sprite('hill', x, y, i % 2);
    }
  }
  const cx = 47, cy = 191;
  for (let i = 0; i < 24; i++) {
    const a = Math.PI * i / 12;
    pix.line(cx, cy, cx + 500 * Math.cos(a), cy + 500 * Math.sin(a), i % 3 ? C.faded : C.red, i % 3 ? 0.19 : 0.29, (x, y) => !land(x, y));
  }
  Opening.prototype.paintRose(pix, cx, cy, 26, true);
  pix.sprite('ship', 250, 149, false, 2);
  pix.sprite('ship', 32, 37);
  for (let i = 0; i < 5; i++) pix.sprite('wave', 240 + i * 11, 171 + i % 2 * 3);
  return background = pix.img;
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
        <div class="chart-labels" aria-hidden="true">
          <span style="left:29%;top:51%">Africa</span><span style="left:64%;top:15%">Asia</span>
          <span style="left:63%;top:89%">Indian Ocean</span>
        </div>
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
    const [x, y] = project((west + east) / 2, (north + south) / 2);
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
  const place = () => {
    const r = sheet.getBoundingClientRect(), left = r.left + sheet.clientLeft, top = r.top + sheet.clientTop;
    for (const pin of pins) {
      const [x, y] = pin.dataset.at.split(',').map(Number);
      pin.style.left = `${Math.round(left + x * sheet.clientWidth) - left}px`;
      pin.style.top = `${Math.round(top + y * sheet.clientHeight) - top}px`;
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
