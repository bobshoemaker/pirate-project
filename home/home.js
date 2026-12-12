/**
 * The home page: the game's own frigate under sail on the game's own sea (src/client/shipsea.js), which a visitor can
 * turn by dragging and pull apart into her slices, and the early-access form, which posts an address to /signup.
 * The panels, gauges, paper and boards are the game's sprites (src/client/gilt.js), so the page changes when they do.
 */
import { giltURL, gaugeURL, plaqueURL, paperURL, boardsURL } from '../src/client/gilt.js';

const root = document.documentElement;
const $ = (id) => document.getElementById(id);
for (const [name, url] of [['--parch', giltURL()], ['--gauge', gaugeURL()], ['--plaque', plaqueURL()], ['--paperTile', paperURL()],
  ['--boards', boardsURL()]]) root.style.setProperty(name, `url(${url})`);

// ---- the form -----------------------------------------------------------------------------------
const SAID = {
  done: "You're on the muster roll. We'll write when there's a berth for you.",
  invalid: "That doesn't look like an email address. Check it and try again.",
  busy: 'Too many tries from here just now. Wait a few minutes and try again.',
  full: "The muster roll is full for now. Come back soon and we'll have made room.",
  down: "We couldn't reach the server. Check your connection and try again.",
};
function settle(form, state) {
  const note = form.querySelector('.note'), ok = state === 'done';
  note.textContent = SAID[state] || SAID.down;
  note.classList.toggle('bad', !ok);
  form.classList.toggle('signed', ok);
  if (ok) for (const el of form.querySelectorAll('input, button')) el.disabled = true;
  else form.querySelector('input[type=email]').focus();
}
for (const form of document.querySelectorAll('form.sign')) {
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const button = form.querySelector('button'), was = button.textContent;
    button.disabled = true; button.textContent = 'Signing on';
    let state = 'down';
    try {
      const res = await fetch(form.action, { method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email: form.email.value, website: form.website.value }) });
      const said = await res.json().catch(() => ({}));
      state = said.ok ? 'done' : said.error || 'down';
    } catch { /* offline, or no server behind the page */ }
    button.disabled = false; button.textContent = was;
    if (state === 'done') for (const f of document.querySelectorAll('form.sign')) settle(f, state);     // both forms are the one list
    else settle(form, state);
  });
}
// ---- the ship -----------------------------------------------------------------------------------
const hero = $('top'), canvas = $('sea'), berth = $('berth'), pull = $('pull'), fill = $('pullFill');
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;

async function sail() {
  const { FilmGL, loadShip } = await import('../src/client/shipsea.js');
  const { SQUASH } = await import('../src/client/shipstack.js');
  const gl = new FilmGL(canvas);                       // throws where WebGL2 is missing: the still picture stays
  const model = await loadShip('frigate');
  gl.addShip(model);
  const LEN = model.hull.h * model.hull.vs, TOP = gl.top;

  let px = 3, w = 0, h = 0, cam = [0, 0, 1], spread = 4.2, towerCam = cam;
  function fit() {
    const r = hero.getBoundingClientRect(), b = berth.getBoundingClientRect();
    px = Math.max(2, Math.min(4, Math.round(r.width / 420)));
    w = Math.ceil(r.width / px); h = Math.ceil(r.height / px);
    gl.resize(w, h);
    // she fills her berth at any heading: her length across it, and her length foreshortened plus her masts up it
    const bw = b.width / px, bh = b.height / px;
    const k = Math.max(0.8, Math.min(3.4, bw / (LEN * 0.94), bh / (LEN * SQUASH * 0.6 + TOP * 0.66)));
    const cx = (b.left - r.left + b.width * 0.46) / px, cy = (b.top - r.top + b.height / 2) / px + TOP * k * 0.36;
    cam = [cx, cy, k];
    // pulled apart she is a tower: as tall as the page allows above her keel, smaller if that is not much
    const stacked = b.width > r.width * 0.8;             // one column: the headline is above her, so the tower stops under it
    const room = Math.max(60, cy + LEN * SQUASH * k * 0.2 - 8 - (stacked ? (b.top - r.top) / px : 0));
    const kt = Math.min(k, Math.max(0.55, room / (TOP * 2.6)));
    spread = Math.max(1.6, Math.min(4.2, room / (TOP * kt)));
    towerCam = [cx, Math.min(h - 6 - LEN * SQUASH * kt * 0.45, cy + (k - kt) * TOP * 0.5 + 10), kt];
  }

  let yaw = 0.95, drift = [0, 0], t = 0, last = 0, apart = 0, want = 0, held = null, spin = 0.16, on = true, queued = false;
  const ease = (x) => x * x * (3 - 2 * x);
  function draw() {
    const e = ease(apart);
    gl.draw({ yaw, drift, time: t, lively: 0.9, set: 1, px: 1, wind: 1,
      cam: cam.map((v, i) => v + (towerCam[i] - v) * e), spread, explode: e, flat: [0.05, 0.13, 0.19, 0.6 * e] });
  }
  function frame(now) {
    queued = false;
    const dt = Math.min(0.05, last ? (now - last) / 1000 : 0); last = now;
    if (!still) {
      t += dt;
      if (!held) yaw += spin * dt * (1 - 0.7 * apart);
      const way = 5 * (1 - apart);                     // she makes less way through the water as she comes apart
      drift = [drift[0] - Math.sin(yaw) * way * dt, drift[1] + Math.cos(yaw) * way * dt];
    }
    apart += (want - apart) * Math.min(1, dt * 9 + (still ? 1 : 0));
    if (Math.abs(want - apart) < 0.002) apart = want;
    draw();
    if (on && (!still || apart !== want)) ask();
  }
  const ask = () => { if (!queued) { queued = true; requestAnimationFrame(frame); } };

  canvas.addEventListener('pointerdown', (e) => { held = { x: e.clientX, id: e.pointerId }; canvas.setPointerCapture(e.pointerId); canvas.classList.add('held'); });
  canvas.addEventListener('pointermove', (e) => {
    if (!held || e.pointerId !== held.id) return;
    const dx = e.clientX - held.x; held.x = e.clientX;
    yaw -= dx * 0.008; spin = dx < 0 ? 0.16 : -0.16;   // she keeps turning the way she was last pushed
    ask();
  });
  const drop = () => { held = null; canvas.classList.remove('held'); };
  canvas.addEventListener('pointerup', drop); canvas.addEventListener('pointercancel', drop);
  canvas.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    yaw += e.key === 'ArrowLeft' ? 0.2 : -0.2; e.preventDefault(); ask();
  });
  pull.addEventListener('input', () => { want = pull.value / 100; fill.style.width = pull.value + '%'; ask(); });

  new ResizeObserver(() => { fit(); last = 0; ask(); }).observe(hero);
  new IntersectionObserver(([s]) => { on = s.isIntersecting; last = 0; if (on) ask(); }).observe(hero);
  document.addEventListener('visibilitychange', () => { last = 0; if (!document.hidden) ask(); });
  fit(); draw();
  hero.classList.add('afloat');
  canvas.tabIndex = 0;
  if (location.search.includes('apart=')) { pull.value = Number(new URLSearchParams(location.search).get('apart')) || 0; pull.dispatchEvent(new Event('input')); }
  ask();
}
sail().catch((err) => { console.warn('The ship is a still picture here:', err); hero.classList.add('aground'); });
