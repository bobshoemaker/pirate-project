// The game's towns and forts for the camera: the frigate under sail close along the shore of one of the voyage map's
// places, with the camera looking part of the way from her to it, so that both are in the picture. Run like
// battle.cjs, with the game on :8090:
//   SITE=5 DIST=150 SIDE=100 LOOK=0.6 ZOOM=-60 FRAMES=64 TAG=e node ashore.cjs     # Algeciras, a town
//   SITE=0 DIST=150 SIDE=75 LOOK=0.6 ZOOM=-60 FRAMES=72 TAG=f node ashore.cjs      # Gibraltar, a castle
// SITE is the place's number in the map's list (the script prints the list), DIST how far off it she sails, SIDE how
// far short of it she starts, LOOK how far from her toward it the camera looks (0 at her, 1 at the place).
// Frames go to battle/<tag>_000.png onward.
const { chromium } = require('playwright');
const { SHIM } = require('./clock.cjs');
(async () => {
  const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const p = await (await b.newContext({ viewport: { width: 540, height: 960 }, deviceScaleFactor: 1 })).newPage();
  p.on('pageerror', (e) => console.log('ERR', String(e).slice(0, 300)));
  await p.addInitScript(SHIM);
  await p.goto('http://localhost:8090/?voyage=' + (process.env.MAP || 'strait') + '&ship=frigate&name=Anne&debug&offline&mute&origin=navy&voice=m&seed=' + (process.env.SEED || 1));
  const step = (ms, draw = true) => p.evaluate(([ms, draw]) => window.__step(ms, draw), [ms, draw]);
  for (let i = 0; i < 400; i++) {
    await step(33); await new Promise((r) => setTimeout(r, 25));
    if (i % 10 === 9 && await p.evaluate(() => !!(window.__game && window.__game.me && window.__world))) break;
  }
  for (let i = 0; i < 60; i++) await step(33);
  await p.addStyleTag({ content: 'body > *:not(canvas) { display: none !important; } * { cursor: none !important; }' });
  console.log(JSON.stringify(await p.evaluate(() => window.__game.voyage.sites.map((q, i) => [i, q.kind, q.name]))));
  if (process.env.SITE === undefined) { await b.close(); return; }
  await p.mouse.move(270, 480);
  await p.mouse.wheel(0, Number(process.env.ZOOM) || 0);
  await p.mouse.move(536, 956);      // off the place: a pointer resting on one outlines it
  const SITE = Number(process.env.SITE), DIST = Number(process.env.DIST) || 150, SIDE = Number(process.env.SIDE ?? 100), LOOK = Number(process.env.LOOK ?? 0.6);
  await p.evaluate(([i, dist, side, look]) => {
    const w = window.__world, g = window.__game, q = g.voyage.sites[i];
    // the place stands at (fx, fy), and the water off it is toward (x, y): she is put that way out from it, a little
    // short of it, heading along the shore across its front
    const fx = q.fx ?? q.x, fy = q.fy ?? q.y, a = Math.atan2(q.y - fy, q.x - fx);
    for (const s of [g.me, ...[...w.ships.values()].filter((s) => !s.ai)]) {
      s.x = fx + Math.cos(a) * dist + Math.sin(a) * side; s.y = fy + Math.sin(a) * dist - Math.cos(a) * side; s.heading = a + Math.PI / 2; s.speed = 30;
    }
    // the game's camera goes with the ship; here it looks part of the way from her to the place, the place up the screen
    const cam = g.cam; let cx = cam.x, cy = cam.y;
    Object.defineProperty(cam, 'x', { get: () => cx + (fx - cx) * look, set: (v) => { cx = v; } });
    Object.defineProperty(cam, 'y', { get: () => cy + (fy - cy) * look, set: (v) => { cy = v; } });
    window.__look = () => { cam.angle = a - Math.PI / 2; cam.cos = Math.cos(cam.angle); cam.sin = Math.sin(cam.angle); return { x: Math.round(g.me.x), y: Math.round(g.me.y), sp: Math.round(g.me.speed), hull: Math.round(g.me.hull) }; };
    g.actions.sailUp(); g.actions.sailUp(); g.sealife.clear(); g.sealife.next = 1e9;
  }, [SITE, DIST, SIDE, LOOK]);
  const N = Number(process.env.FRAMES) || 64, PRE = Number(process.env.PRE) || 30, tag = process.env.TAG || 'e';
  for (let f = -PRE; f < N; f++) {
    const o = await p.evaluate(() => window.__look());
    await step(1000 / 30, true);
    if (f >= 0) await p.screenshot({ path: `battle/${tag}_${String(f).padStart(3, '0')}.png` });
    if (f % 30 === 0) console.log(f, JSON.stringify(o));
  }
  await b.close();
})();
