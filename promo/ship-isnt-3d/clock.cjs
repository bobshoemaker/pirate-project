// A virtual clock for the real game: the page's timers and animation frames only move when the script steps them
// (window.__step(ms)), so every captured frame is exactly 1/30 s of game time after the last, however slowly this
// machine draws. Math.random is seeded from ?seed= so that a run can be made again.
const SHIM = () => {
  let now = 0, nextId = 1, rafs = [];
  let seed = (Number(new URLSearchParams(location.search).get('seed')) || 1) >>> 0;
  Math.random = () => { seed = (seed + 0x6D2B79F5) >>> 0; let t = seed; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const timers = new Map();
  performance.now = () => now;
  const D0 = 1796000000000; Date.now = () => D0 + now;
  window.setTimeout = (fn, d = 0, ...a) => { const id = nextId++; timers.set(id, { fn, at: now + (d || 0), a }); return id; };
  window.setInterval = (fn, d = 0, ...a) => { const id = nextId++; timers.set(id, { fn, at: now + (d || 0), every: Math.max(1, d || 0), a }); return id; };
  window.clearTimeout = window.clearInterval = (id) => { timers.delete(id); };
  window.requestAnimationFrame = (fn) => { rafs.push(fn); return rafs.length; };
  window.cancelAnimationFrame = () => {};
  window.__step = (ms, draw = true) => {
    const end = now + ms;
    for (let guard = 0; guard < 20000; guard++) {
      let best = null;
      for (const e of timers) if (e[1].at <= end && (!best || e[1].at < best[1].at)) best = e;
      if (!best) break;
      const [id, t] = best;
      now = Math.max(now, t.at);
      if (t.every) t.at += t.every; else timers.delete(id);
      try { typeof t.fn === 'function' && t.fn(...t.a); } catch (e) { console.error('timer', e); }
    }
    now = end;
    if (draw) { const r = rafs; rafs = []; for (const fn of r) try { fn(now); } catch (e) { console.error('raf', e); } }
  };
};
module.exports = { SHIM };
