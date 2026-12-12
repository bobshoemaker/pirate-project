// Paints the home page's pictures of the ships (home/img/) with the page's own renderer, in a headless browser.
//   PORT=8090 npm start        then        node tools/build_home_art.cjs [http://localhost:8090]
// Needs Playwright with Chromium. The three screenshots of the game on the page are not made here: see home/README.md.
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const OUT = path.join(__dirname, '..', 'home', 'img');
const SHIPS = ['sloop', 'schooner', 'brig', 'brigantine', 'xebec', 'dhow', 'junk', 'fluyt', 'piragua', 'trader', 'frigate', 'galleon'];
(async () => {
  const base = process.argv[2] || 'http://localhost:8090';
  const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const p = await b.newPage();
  p.on('pageerror', (e) => console.log('ERR', String(e).slice(0, 300)));
  await p.goto(base + '/home/stills.html');
  await p.waitForFunction('window.ready === true', null, { timeout: 60000 });
  const save = async (name, ...args) => {
    const url = await p.evaluate(([a]) => window.still(...a), [args]);
    fs.writeFileSync(path.join(OUT, name), Buffer.from(url.split(',')[1], 'base64'));
    console.log(name);
  };
  fs.mkdirSync(OUT, { recursive: true });
  for (const s of SHIPS) await save(`ship-${s}.png`, s, 80, 80, { room: 0.92 });
  await save('hero.png', 'frigate', 480, 300, { x: 0.68, y: 0.46, room: 0.62 });        // what shows until the sea is drawn, or where it cannot be
  await save('sea.png', 'frigate', 360, 200, { hide: true });                           // open water, behind the page's last section
  await save('share.png', 'frigate', 400, 210, { x: 0.5, y: 0.5, room: 0.86 });         // the picture a link to the page unfurls with
  await b.close();
})();
