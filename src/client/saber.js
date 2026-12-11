/**
 * The mouse pointer is a cutlass: a short, curved 1700s sea saber in pixel art, its point
 * up and to the left (where the click lands), a brass shell guard and knuckle bow, a dark
 * grip and a brass pommel. It is drawn here once, at start, into two small images: the
 * plain saber, and one with the light running down its blade for anything that can be
 * clicked. They go on the page as CSS variables, --saber and --saber-hot, used wherever
 * the page sets a cursor (index.html, src/client/inventory.css).
 */

// one letter a pixel, '.' clear; the ink outline is added round whatever is drawn
const ART = [
  's...............',
  '.ms.............',
  '..mms...........',
  '...mms..........',
  '....mms.........',
  '.....mms........',
  '......mms.......',
  '.......mms..b...',
  '........mmsbB...',
  '.........mbB....',
  '.........bgg....',
  '........b..gg...',
  '........b...bB..',
  '.........b..BB..',
  '..........bb....',
  '................',
];
const INK = {
  k: '#1b120a',              // the outline
  s: '#eef3f5', m: '#9aa7b0', // the blade: its bright edge, its flat
  b: '#e0ab46', B: '#8f5f1e', // brass, and brass in shadow
  g: '#5b3519',               // the grip, bound in dark leather
};
const GLINT = { s: '#ffffff', m: '#d6e2ea' };   // a clickable thing: the blade catches the light

/** The art with an ink line round it, as rows of letters. */
function outlined(rows) {
  const h = rows.length, w = rows[0].length;
  const at = (x, y) => (x >= 0 && y >= 0 && x < w && y < h ? rows[y][x] : '.');
  return rows.map((row, y) => [...row].map((c, x) => {
    if (c !== '.') return c;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if ((dx || dy) && at(x + dx, y + dy) !== '.' && at(x + dx, y + dy) !== 'k') return 'k';
    return '.';
  }).join(''));
}

/** A png of the art, each of its pixels k by k. */
function paint(rows, inks, k) {
  const c = document.createElement('canvas');
  c.width = rows[0].length * k; c.height = rows.length * k;
  const g = c.getContext('2d');
  rows.forEach((row, y) => [...row].forEach((ch, x) => {
    if (ch === '.') return;
    g.fillStyle = inks[ch];
    g.fillRect(x * k, y * k, k, k);
  }));
  return c.toDataURL('image/png');
}

/** Put the two cursors on the page. The hotspot is the point of the blade. */
export function useSaber(root = document.documentElement) {
  const rows = outlined(ART);
  // the outline grows the picture by nothing (it is drawn inside the 16 by 16), so the point is at 0, 0
  const make = (inks, fallback) => {
    const one = paint(rows, inks, 2), two = paint(rows, inks, 4);
    const sharp = `image-set(url("${one}") 1x, url("${two}") 2x) 1 1, ${fallback}`;
    if (CSS.supports('cursor', sharp)) return sharp;
    const webkit = `-webkit-image-set(url("${one}") 1x, url("${two}") 2x) 1 1, ${fallback}`;
    if (CSS.supports('cursor', webkit)) return webkit;
    return `url("${one}") 1 1, ${fallback}`;
  };
  root.style.setProperty('--saber', make(INK, 'auto'));
  root.style.setProperty('--saber-hot', make({ ...INK, ...GLINT }, 'pointer'));
}
