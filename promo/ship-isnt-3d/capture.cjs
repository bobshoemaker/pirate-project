// Renders the film a frame at a time: opens film.html in headless Chromium (several pages at once), seeks to each
// frame and saves it to out/frames. Serve the repository's root first (python3 -m http.server 8091) and run from here:
//   node capture.cjs [pages]
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
(async () => {
  const PAGES = Number(process.argv[2]) || 3, URL = process.env.FILM_URL || 'http://localhost:8091/promo/ship-isnt-3d/film.html';
  const out = path.join(__dirname, 'out', 'frames');
  const FROM = Number(process.env.FROM) || 0, TO = process.env.TO ? Number(process.env.TO) : Infinity;      // seconds: only part of it again
  if (!process.env.FROM && !process.env.TO) fs.rmSync(out, { recursive: true, force: true });
  fs.mkdirSync(out, { recursive: true });
  const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const pages = [];
  for (let i = 0; i < PAGES; i++) {
    const p = await b.newPage({ viewport: { width: 1080, height: 1920 }, deviceScaleFactor: 1 });
    p.on('pageerror', (e) => console.log('ERR', String(e).slice(0, 300)));
    await p.goto(URL);
    await p.waitForFunction('window.ready === true', null, { timeout: 180000 });
    pages.push(p);
  }
  const { DURATION, FPS } = await pages[0].evaluate(() => ({ DURATION: window.DURATION, FPS: window.FPS }));
  const N = Math.round(DURATION * FPS);
  console.log(N, 'frames,', DURATION.toFixed(2), 's');
  let next = Math.floor(FROM * FPS);
  const END = Math.min(N, Math.ceil(TO * FPS));
  await Promise.all(pages.map(async (p) => {
    for (;;) {
      const f = next++;
      if (f >= END) return;
      await p.evaluate((t) => window.seek(t), f / FPS);
      await p.screenshot({ path: path.join(out, String(f).padStart(5, '0') + '.png') });
      if (f % 100 === 0) console.log(f);
    }
  }));
  await b.close();
})();
