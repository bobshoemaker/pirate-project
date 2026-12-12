// Drives the real game on a virtual clock: the page's timers and animation frames only move when we step them,
// so every captured frame is exactly 1/30 s of game time after the last, however slowly this machine draws.
const { chromium } = require('playwright');
const fs = require('fs');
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
(async () => {
  const mode = process.argv[2] || 'scout';
  const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const [VW, VH] = (process.env.VIEW || '540x960').split('x').map(Number);        // VIEW=1280x800 HUD=1: the game as a player sees it, for the home page
  const ctx = await b.newContext({ viewport: { width: VW, height: VH }, deviceScaleFactor: 1 });
  const p = await ctx.newPage();
  p.on('pageerror', e => console.log('ERR', String(e).slice(0, 300)));
  p.on('console', m => { if (m.type() === 'error') console.log('CON', m.text().slice(0, 200)); });
  await p.addInitScript(SHIM);
  await p.goto('http://localhost:8090/?voyage=strait&ship=frigate&name=Anne&debug&offline&mute&origin=navy&voice=m&seed=' + (process.env.SEED || 1));
  const step = (ms, draw = true) => p.evaluate(([ms, draw]) => window.__step(ms, draw), [ms, draw]);
  for (let i = 0; i < 400; i++) {
    await step(33); await new Promise(r => setTimeout(r, 25));
    if (i % 10 === 9 && await p.evaluate(() => !!(window.__game && window.__game.me && window.__world))) break;
  }
  console.log('loaded', await p.evaluate(() => !!(window.__game && window.__game.me)));
  for (let i = 0; i < 60; i++) await step(33);
  await p.addStyleTag({ content: (process.env.HUD ? '' : 'body > *:not(canvas) { display: none !important; } ') + '* { cursor: none !important; }' });
  await p.evaluate(() => { const g = window.__game; g.net.send({ t: 'cmd', c: 'debugAmmo' }); g.actions.sailUp(); g.actions.sailUp(); g.actions.spawnEnemy(); g.actions.spawnEnemy(); });

  await p.mouse.move(VW / 2, VH / 2);
  await p.mouse.wheel(0, -(Number(process.env.ZOOM) || 300));
  await p.evaluate(() => {
    window.__camSnap = true;
    window.__pilot = () => {
      const g = window.__game, w = window.__world, me = g.me;
      const all = [...w.ships.values()];
      const foes = all.filter((s) => s.ai && s.ai.debug && !s.sinking && !s.gone).map((s) => ({ s, d: Math.hypot(s.x - me.x, s.y - me.y) })).sort((a, b) => a.d - b.d);
      const out = { n: foes.length, hull: Math.round(me.hull), rp: +me.reloadPort.toFixed(2), rs: +me.reloadStbd.toFixed(2), hot: !!g.aimHot, sp: Math.round(me.speed), sail: me.sail };
      g.held.delete('left'); g.held.delete('right');
      if (!foes.length) return out;
      const { s: t, d } = foes[0];
      const norm = (a) => Math.atan2(Math.sin(a), Math.cos(a));
      const bearing = Math.atan2(t.y - me.y, t.x - me.x), rel = norm(bearing - me.heading);       // + to starboard? found by trying
      // bring her abeam: the heading that puts the foe at 90 degrees on the nearer side, closing a little while far
      const side = rel >= 0 ? 1 : -1, off = d > 230 ? 1.15 : d < 120 ? 1.9 : 1.57;
      const want = norm(bearing - side * off), err = norm(want - me.heading);
      if (err > 0.06) g.held.add('right'); else if (err < -0.06) g.held.add('left');
      // swing the camera so the foe lies up the screen from her: a tall frame holds both ships that way
      const wantA = bearing + Math.PI / 2, da = norm(wantA - g.cam.angle);
      g.cam.angle += da * (window.__camSnap ? 1 : 0.035); window.__camSnap = false;
      g.cam.cos = Math.cos(g.cam.angle); g.cam.sin = Math.sin(g.cam.angle);
      const sc = document.getElementById('game').width / (2 * g.renderer.mid[0]) / devicePixelRatio;      // art px to client px
      const [ax, ay] = g.renderer.project(g.cam, t.x, t.y), mx = ax * sc, my = ay * sc;
      Object.assign(out, { sc: +sc.toFixed(2), d: Math.round(d), rel: +rel.toFixed(2), err: +err.toFixed(2), mx: Math.round(mx), my: Math.round(my), fh: Math.round(t.hull), cls: t.cls, abeam: Math.abs(Math.abs(rel) - 1.57) < 0.5 });
      return out;
    };
  });
  const N = Number(process.env.FRAMES) || 240, EVERY = Number(process.env.EVERY) || 6, tag = process.env.TAG || 'scout';
  const PRE = Number(process.env.PRE) || 0;
  let space = false, log = [], heldFor = 0, fires = [], prev = null, wait = null;
  for (let f = 0; f < N; f++) {
    for (let k = 0; k < EVERY; k++) {
      const o = await p.evaluate(() => window.__pilot());
      // a broadside shows as one side's reload jumping: hold fire until that side has loaded again
      if (prev) for (const k of ['rp', 'rs']) if (o[k] > prev[k] + 0.5) { fires.push(f); wait = k; }
      prev = o;
      const loaded = !wait || o[wait] < 0.05;
      if (!space && o.abeam && o.d < 330 && loaded) { await p.keyboard.down('Space'); space = true; heldFor = 0; }
      else if (space && ((o.hot && heldFor > 14) || !o.abeam || heldFor > 60)) { await p.keyboard.up('Space'); space = false; }
      if (space) heldFor++;
      // the pointer lies on the foe while the guns are laid, and short of her otherwise (so the game does not outline her)
      if (o.mx !== undefined) {
        const k = space ? 1 : 0.45, x = VW / 2 + (o.mx - VW / 2) * k, y = VH / 2 + (o.my - VH / 2) * k;
        await p.mouse.move(Math.max(5, Math.min(535, x)), Math.max(5, Math.min(955, y)));
      }
      await step(1000 / 30, k === EVERY - 1 && (f >= PRE - 30 || f % 5 === 0));
      if (k === EVERY - 1) log.push({ f, ...o });
    }
    if (f >= (Number(process.env.PRE) || 0)) await p.screenshot({ path: `battle/${tag}_${String(f).padStart(4, '0')}.png` });
    if (f % 30 === 0) console.log(new Date().toISOString().slice(11, 19), JSON.stringify(log[log.length - 1]));
  }
  fs.writeFileSync(`battle/${tag}.json`, JSON.stringify({ fires, log }));
  await b.close();
})();
