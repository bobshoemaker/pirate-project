/**
 * The home page: the game's own frigate under sail on the game's own sea (src/client/shipsea.js), which a visitor can
 * turn by dragging and pull apart into her slices, and the early-access form, which posts an address to /signup.
 * The panels, gauges, paper and boards are the game's sprites (src/client/gilt.js), so the page changes when they do.
 */
import { giltURL, gaugeURL, plaqueURL, paperURL, boardsURL, knobURL } from '../src/client/gilt.js';

const root = document.documentElement;
const $ = (id) => document.getElementById(id);
for (const [name, url] of [['--parch', giltURL()], ['--gauge', gaugeURL()], ['--plaque', plaqueURL()], ['--paperTile', paperURL()],
  ['--boards', boardsURL()], ['--knob', knobURL()]]) root.style.setProperty(name, `url(${url})`);

// ---- the form -----------------------------------------------------------------------------------
const WRONG = {
  invalid: "That doesn't look like an email address. Check it and try again.",
  busy: 'Too many tries from here just now. Wait a few minutes and try again.',
  full: "We couldn't add you just now. Try again in a little while.",
  down: "We couldn't reach the server. Check your connection and try again.",
};
const forms = [...document.querySelectorAll('form.sign')];
function signed(form, focus) {
  form.classList.add('signed');
  const h = form.querySelector('h2'), done = form.querySelector('.done');
  if (h) h.textContent = "You're signed on";
  done.hidden = false;
  if (focus) done.focus();
}
function refuse(form, why) {
  form.querySelector('.err').textContent = WRONG[why] || WRONG.down;
  form.email.setAttribute('aria-invalid', 'true');
  form.email.focus();
}
for (const form of forms) {
  form.email.addEventListener('input', () => { form.email.removeAttribute('aria-invalid'); form.querySelector('.err').textContent = ''; });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!form.email.value.trim()) { refuse(form, 'invalid'); return; }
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
    if (state === 'done') for (const f of forms) signed(f, f === form);       // both forms are the one list
    else refuse(form, state);
  });
}

// ---- the ship -----------------------------------------------------------------------------------
const hero = $('top'), canvas = $('sea'), berth = $('berth'), pull = $('pull'), gauge = pull.parentElement, pitch = hero.querySelector('.pitch');
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;

async function sail() {
  const { FilmGL, loadShip } = await import('../src/client/shipsea.js');
  const { SQUASH } = await import('../src/client/shipstack.js');
  const gl = new FilmGL(canvas);                       // throws where WebGL2 is missing: the still picture stays
  const model = await loadShip('frigate');
  gl.addShip(model);
  const LEN = model.hull.h * model.hull.vs, TOP = gl.top;

  let px = 2, w = 0, h = 0, cam = [0, 0, 1], spread = 2, towerCam = cam, stacked = false;
  function fit() {
    const r = hero.getBoundingClientRect(), b = berth.getBoundingClientRect();
    px = r.width < 520 ? 1 : r.width < 2300 ? 2 : 3;   // a phone's own pixels are coarse enough
    w = Math.ceil(r.width / px); h = Math.ceil(r.height / px);
    gl.resize(w, h);
    stacked = b.width > r.width * 0.8;                 // one column: the headline is above her
    // she fills her berth at any heading: her length across it, and her length foreshortened plus her masts up it
    const bw = b.width / px, bh = b.height / px;
    const k = Math.max(1.6 / px, Math.min(7 / px, bw / (LEN * 0.94), bh / (LEN * SQUASH * 0.6 + TOP * 0.66)));
    const cx = (b.left - r.left + b.width * (stacked ? 0.5 : 0.46)) / px, cy = (b.top - r.top + b.height / 2) / px + TOP * k * 0.36;
    cam = [cx, cy, k];
    // pulled apart she is a tower from the foot of her berth to the top of the page. She is already as big as her
    // berth allows, so she shrinks as she comes apart: that leaves room for clear steps from one slice to the next
    const foot = (b.bottom - r.top) / px - 4, hang = LEN * SQUASH * 0.34, STEP = 3;   // a step is three slices deep
    const gap = Math.min(8, (foot - 6) * 0.97 / (TOP + hang * 0.97 / STEP));          // canvas px between slices
    const kt = Math.min(k, gap / STEP);
    spread = gap / kt;
    towerCam = [cx, foot - hang * kt, kt];
  }

  let yaw = 0.95, drift = [0, 0], t = 0, last = 0, apart = 0, want = 0, held = null, spin = 0.16, on = true, queued = false, back = false;
  const ease = (x) => x * x * (3 - 2 * x);
  function draw() {
    const e = ease(apart);
    gl.draw({ yaw, drift, time: t, lively: 0.9, set: 1, px: 1, wind: 1, thick: 1 - e, edge: e,
      cam: cam.map((v, i) => v + (towerCam[i] - v) * e), spread, explode: e, flat: [0.05, 0.13, 0.19, 0.62 * e] });
    pitch.style.opacity = stacked ? String(1 - e) : '';           // on a phone the tower rises through the headline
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
    apart += (want - apart) * Math.min(1, still ? 1 : dt * (back ? 5 : 10));
    if (Math.abs(want - apart) < 0.003) apart = want;
    if (back) { setGauge(Math.round(apart * 100)); if (apart === 0) back = false; }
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

  // the gauge: she comes apart as far as it is pulled, and closes up again when it is let go
  const setGauge = (v) => { pull.value = v; gauge.style.setProperty('--v', v); };
  pull.addEventListener('input', () => { back = false; want = pull.value / 100; gauge.style.setProperty('--v', pull.value); ask(); });
  const letGo = () => { if (want === 0 && apart === 0) return; want = 0; back = true; ask(); };
  pull.addEventListener('pointerup', letGo); pull.addEventListener('pointercancel', letGo); pull.addEventListener('blur', letGo);

  new ResizeObserver(() => { fit(); last = 0; ask(); }).observe(hero);
  new IntersectionObserver(([s]) => { on = s.isIntersecting; last = 0; if (on) ask(); }).observe(hero);
  document.addEventListener('visibilitychange', () => { last = 0; if (!document.hidden) ask(); });
  fit(); draw();
  hero.classList.add('afloat');
  canvas.tabIndex = 0;
  ask();
}
sail().catch((err) => { console.warn('The ship is a still picture here:', err); hero.classList.add('aground'); });
