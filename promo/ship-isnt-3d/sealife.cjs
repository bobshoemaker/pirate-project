// The game's sea life for the camera: the frigate under full sail on open water, with animals brought on beside her
// at set frames (the game's own console hook, __game.sealife.spawn). Run like battle.cjs, with the game on :8090:
//   EVENTS="0:dolphins,140:breach:0.45:0.66,215:fish:0.3:0.75" FRAMES=340 PRE=240 ZOOM=-300 TAG=s node sealife.cjs
// An event is frame:kind:fx:fy, the last two being where in the frame it comes up (0.5:0.5 is the middle). Dolphins
// take no place: they come up alongside her and keep pace.
// Frames go to battle/<tag>_0000.png onward, counted from the first one kept (PRE frames are sailed first, unseen).
const { chromium } = require('playwright');
const { SHIM } = require('./clock.cjs');
(async () => {
  const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const p = await (await b.newContext({ viewport: { width: 540, height: 960 }, deviceScaleFactor: 1 })).newPage();
  p.on('pageerror', (e) => console.log('ERR', String(e).slice(0, 300)));
  await p.addInitScript(SHIM);
  await p.goto('http://localhost:8090/?voyage=strait&ship=frigate&name=Anne&debug&offline&mute&origin=navy&voice=m&seed=' + (process.env.SEED || 1));
  const step = (ms, draw = true) => p.evaluate(([ms, draw]) => window.__step(ms, draw), [ms, draw]);
  for (let i = 0; i < 400; i++) {
    await step(33); await new Promise((r) => setTimeout(r, 25));
    if (i % 10 === 9 && await p.evaluate(() => !!(window.__game && window.__game.me && window.__world))) break;
  }
  for (let i = 0; i < 60; i++) await step(33);
  await p.addStyleTag({ content: 'body > *:not(canvas) { display: none !important; } * { cursor: none !important; }' });
  await p.evaluate(() => { const g = window.__game; g.actions.sailUp(); g.actions.sailUp(); g.sealife.clear(); });
  await p.mouse.move(270, 480);
  await p.mouse.wheel(0, Number(process.env.ZOOM) || 0);
  const TURN = Number(process.env.TURN ?? 0.95);       // how far round from "up the screen" she sails
  await p.evaluate((turn) => {
    window.__bring = (kind, fx, fy) => {
      const g = window.__game, m = g.me, c = Math.cos(m.heading), s = Math.sin(m.heading), L = g.sealife;
      L.next = 1e9;                                      // nothing turns up that the script did not ask for
      if (kind === 'dolphins') {
        // a pod that comes up alongside and keeps pace is one of the two ways the game brings dolphins on, chosen by
        // chance; here the first few draws are fixed so that it is that one, on the side nearer the camera
        const real = Math.random, fixed = [0.5, 0.5, 0.1, 0.9, 0.3, 0.5];
        Math.random = () => (fixed.length ? fixed.shift() : real());
        const th = L.spawn('dolphins'); Math.random = real;
        if (!th) return 'dolphins: no room';
        const q = th.pos(); return 'dolphins, ' + Math.round(Math.hypot(q[0] * 0.5 - m.x, q[1] * 0.5 - m.y)) + ' px from her';
      }
      // anything else comes up at a place in the frame: (fx, fy) of the way across and down it, where the camera will be
      // looking once the animal is up (the camera goes with the ship, and a whale takes a second and a half to rise)
      const R = g.renderer, cam = g.cam, lead = kind === 'breach' ? 1.4 : 0.6;
      const dx = (fx * 2 - 1) * R.mid[0], dy = (fy * 2 - 1) * R.mid[1] / 0.75;
      const x = cam.x + dx * cam.cos - dy * cam.sin + c * m.speed * lead, y = cam.y + dx * cam.sin + dy * cam.cos + s * m.speed * lead;
      return L.spawn(kind, { x, y, h: m.heading }) ? kind : kind + ': no room';
    };
    window.__look = () => {
      const g = window.__game, a = g.me.heading + Math.PI / 2 + turn;
      g.cam.angle = a; g.cam.cos = Math.cos(a); g.cam.sin = Math.sin(a);
      return { sp: Math.round(g.me.speed), sc: +(document.getElementById('game').width / (2 * g.renderer.mid[0]) / devicePixelRatio).toFixed(2), n: g.sealife.things.length };
    };
  }, TURN);
  const events = (process.env.EVENTS || '0:dolphins').split(',').map((e) => { const [f, kind, fx, fy] = e.split(':'); return { f: Number(f), kind, fx: Number(fx ?? 0.5), fy: Number(fy ?? 0.7) }; });
  const N = Number(process.env.FRAMES) || 300, PRE = Number(process.env.PRE) || 240, EVERY = Number(process.env.EVERY) || 1, tag = process.env.TAG || 's';
  for (let f = -PRE; f < N; f++) {
    for (const e of events) if (e.f === f) console.log(f, await p.evaluate(([k, a, s]) => window.__bring(k, a, s), [e.kind, e.fx, e.fy]));
    const o = await p.evaluate(() => window.__look());
    const keep = f >= 0 && f % EVERY === 0;
    await step(1000 / 30, keep || f % 5 === 0);
    if (keep) await p.screenshot({ path: `battle/${tag}_${String(f).padStart(4, '0')}.png` });
    if (f % 30 === 0) console.log(new Date().toISOString().slice(11, 19), f, JSON.stringify(o));
  }
  await b.close();
})();
