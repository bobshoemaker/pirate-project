# The home page

`/home/` on the game's server: a page where people leave an email address for early access. The game itself still
opens at `/`.

- `index.html` is the page and its styles. It uses the game's own look: Silkscreen, the chart-maker's palette, paper
  panels in a gilt moulding, a gold-rimmed gauge.
- `home.js` paints those sprites with the game's own code (`src/client/gilt.js`), sails the frigate at the top
  (`src/client/shipsea.js`, the renderer the promo film also uses), and sends the form.
- The form posts to `/signup`. The server (`server/server.js`, `server/signups.js`) checks the address and keeps the
  list in `server/data/signups.json` as `[{ "email": "...", "at": "..." }]`, oldest first. An address is kept once,
  however it is typed, and the answer is the same whether or not it was already there. Nothing is emailed to anyone:
  the list is for you to write to when early access opens.
- Where the page's script does not run, the form still posts and the server answers with a small page of its own.
  Where WebGL2 is missing, the ship is a still picture and the "Pull her apart" gauge is hidden.
- The gauge pulls the frigate into a tower of her slices for as long as it is held, and she closes up again when it
  is let go. She shrinks as she comes apart so that the tower fits between the top of the page and the foot of her
  berth.
- The link preview's picture (`og:image`) is a relative address. Once the page has a public address, write the full
  one there, or links to the page will unfurl without a picture.

The game's name is written in `index.html` in four places (the title, the link preview's title, the plaque and the
footer); change them together.

## Behind a proxy

The server allows eight sign-up tries in ten minutes from one address. Behind a proxy every visitor arrives from the
proxy's address, so start the server with `TRUST_PROXY=1` and it counts by `X-Forwarded-For` instead.

## The pictures

`img/ship-*.png`, `img/hero.png` (what shows until the sea is drawn), `img/sea.png` (open water, behind the closing
section) and `img/share.png` (what a link to the page unfurls with) are painted by the page's own renderer:

```bash
PORT=8090 npm start
```

```bash
node tools/build_home_art.cjs
```

`share.png` is then enlarged three times, to 1200 by 630, without smoothing.

The three screenshots are the game itself, and each has a narrower cut (`-s`) that phones get instead:

- `img/cove.png` and `img/chart.png` are the game at 1280 by 800, started with `?home&debug&offline&mute`: the
  inventory (I) cropped to the ship and her fittings, and the voyage board (V) cropped to its first seas. They are
  shown at their own size, never scaled up.
- `img/fight.png` is a frame of the fight that `promo/ship-isnt-3d/battle.cjs` records, cropped to the two ships and
  doubled in size without smoothing; `img/fight-s.png` is the same cut at its own size.
