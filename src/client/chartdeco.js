/**
 * The pictures an old chart fills its empty places with: ships under sail and a sea serpent
 * in the open ocean, and inland, where the chart-maker knew little, beasts, tents and towns.
 * Each is a little picture, a character per pixel, drawn at the chart's own pixel size, lit
 * from the upper left and outlined in ink, in the chart-maker's palette (src/client/pix.js).
 */
import { C } from './pix.js';

// k ink, f faded ink, L light paper, p paper, l shaded paper, e edge, r red, b hull,
// g/G serpent green, n leaf green, o gilt
export const INK = { k: C.ink, f: C.faded, L: C.paperHi, p: C.paper, l: C.paperLo, e: C.edge, r: C.red, b: C.hull, g: C.serpent, G: C.serpentLo, n: C.green, o: C.none };

export const DECO = {
  // an East Indiaman running before the wind, bows to the east
  indiaman: [
    '..............r',
    '..............krr......r',
    '..............k........krr',
    '...........kkkkkkk.....k',
    '...........kLLLLLpk..kkkkkkk',
    '..........kLLLLLLLpk.kLLLLLpk',
    '......r...kLLLLLLLpk.kLLLLLpk',
    '......krr.kLLLLLLppkkLLLLLLppk',
    '......k...kkkkkkkkkkkkkkkkkkkk',
    '.......kk.....k........k',
    '......kLk..kkkkkkkkkkkkkkkkkkk',
    '.....kLLLk.kLLLLLLLpkLLLLLLLpk',
    '....kLLLLk.kLLLLLLLpkLLLLLLLppk',
    '...kLLLLpkkLLLLLLLLppkLLLLLLLpk',
    '..kLLLLppkkLLLLLLLLppkLLLLLLppk.k',
    '..kkkkkkkkkLLLLLLLpppkLLLLLpppkk',
    '......k...kkkkkkkkkkkkkkkkkkkkk',
    'kkkk..k.......k........k....kk',
    'kbbbkkkkkkkkkkkkkkkkkkkkkkkbbk',
    'kobobobbbbbbbbbbbbbbbbbbbbbbk',
    'kbbbbbbkbkbkbkbkbkbkbkbbbbbk',
    '.kbbbbbbbbbbbbbbbbbbbbbbbbk',
    '..kkbbbbbbbbbbbbbbbbbbbbkk',
    '....kkkkkkkkkkkkkkkkkkkk',
  ],
  // a smaller ship standing to the westward
  pink: [
    '............rr',
    '.....rr......rk',
    '......rk......k',
    '.......k...kkkkkkk',
    '....kkkkkk.kLLLLLpk',
    '....kLLLLpkkLLLLLpk',
    '...kLLLLLpkLLLLLLppk',
    '...kkkkkkkkkkkkkkkkk',
    '.......k......k',
    '..kkkkkkkkkkkkkkkkkk',
    '..kLLLLLLpkLLLLLLLpk',
    '.kLLLLLLppkLLLLLLLppk',
    '.kLLLLLpppkLLLLLLpppk',
    'k.kkkkkkkkkkkkkkkkkk',
    '.kk....k......k...kkk',
    '..kkkkkkkkkkkkkkkkbbk',
    '...kbbbbbbbbbbbbbbbok',
    '....kbkbkbkbkbkbbbbk',
    '.....kkkkkkkkkkkkkk',
  ],
  // a junk of the China Sea, her matted sails stiffened with battens
  junk: [
    '....k......k',
    '...kkk....kkk',
    '..kLLpk..kLLpk',
    '..kfffk..kfffk',
    '..kLLpk..kLLpk',
    '..kfffk..kfffk',
    '..kLLpk..kLLpk',
    '..kkkkk..kkkkk',
    '....k......k',
    'kk..k......k.kk',
    'kbkkkkkkkkkkkbk',
    '.kbbbbbbbbbbbk',
    '..kkkkkkkkkkk',
  ],
  // an Arab dhow under her one great lateen
  dhow: [
    '.........k',
    '........kk',
    '......kkLk',
    '.....kLLLk',
    '...kkLLLLk',
    '..kLLLLLpk',
    '.kLLLLLppk',
    'kkkkkkkkkk',
    'k....k....kk',
    'kkkkkkkkkkkbk',
    '.kbbbbbbbbbk',
    '..kkkkkkkkk',
  ],
  whale: [
    '...f.f',
    '..f.f.f',
    '....f',
    '..kkkkkkk',
    '.klllllllkk...k',
    'klkllllllllkkkkk',
    'klllllllllfffkk',
    '.kkLLLLLffkkk.k',
    '...kkkkkkk',
  ],
  serpentHead: [
    '.....k..k',
    '....kgk.kk',
    '..kkkggkgk',
    '.kggLkgggk',
    'kggggggggk',
    'kkkkGGggggk',
    'r..rkGGgggk',
    'kkk.kkGgggk',
    '.kGkkGGgggk',
    '..kkk.kGggk',
    '......kGggk',
  ],
  serpentTail: ['.....k.k', '....kgkgk', '....kggk', '...kggk', '..kgGk', '.kgGk', 'kgGk'],
  elephant: [
    '.....kkkkkkkk',
    '..kkklllllllkk',
    '.klllklllllllfk',
    'klllllklllllllfk',
    'klkllllklllllfkk',
    'kllllllklllllfkk',
    'klklllkllllllfk',
    'klkLkklkkklllfk',
    'klk..klk.klkfk',
    'klk..klk.klkfk',
    '.kk..kkk.kkkkk',
  ],
  lion: [
    '............k',
    '.kkk.......k.k',
    'keeek......k',
    'kekeekkkkkkk',
    'keeeeoooooook',
    '.keeeooooook',
    '..kkoookkook',
    '..ko.ko..kok',
    '..kk.kk..kkk',
  ],
  camel: [
    '.kk',
    'kllk...kkk',
    'kkllk.klllk',
    '..klkkllllkk',
    '..kllllllllfk',
    '..kllllllllfk',
    '...kllkkklfk',
    '...klk..klk',
    '...klk..klk',
    '...kk...kk',
  ],
  bear: [
    '.....kkkkkk',
    '.k.kkffffffk',
    'kfkfffffffffk',
    'kfffffffffffk',
    '.kkfffffffffk',
    '...kffkkkffk',
    '...kfk..kfk',
    '...kk...kk',
  ],
  dragon: [
    '..........kk',
    '.........kggk',
    '..k.k...kgGGgk',
    '.kgkgk.kgGkkGgk',
    'kgLgggkkgkk.kGgk',
    'kggggggkgk...kkk',
    'rkkkgggggkkkkk',
    'r..kGgggggggggkk',
    '....kGGgggggggggk...k',
    '....kgkkGGgkkkgggk.kgk',
    '....kgk.kkk..kkgggkgk',
    '....kk..........kkkk',
  ],
  tent: ['..r', '..k', '.kLk', 'kLLpk', 'kLkpk'],
  fir: ['.n', 'nnn', '.n', 'nnn', '.k'],
  palm: ['.nn.nn', 'n.nkn.n', 'n..k..n', '...k', '...k', '..k', '..k', '.kkk'],
  pyramids: ['...k', '..kLk...k', '.kLLfk.kLk', 'kLLLffkLLfk', 'kkkkkkkkkkk'],
  town: ['....r', '...rrr', '.r.kLk.r', 'rrrkLkrrr', 'kLkkLkkLk', 'kLkLLLkLk', 'kkkkkkkkk'],
};

/** A sea serpent: a horned head reared out of the water, three spined coils and a forked tail. (x, y) is the water under her chin. */
export function serpent(pix, x, y) {
  [[19, 6], [33, 5], [46, 5]].forEach(([dx, r]) => {
    for (let j = -r - 1; j <= 0; j++) for (let i = -r; i <= r; i++) {
      const q = Math.hypot(i, j);
      if (q > r + 0.4 || q < r - 3.5) continue;
      pix.plot(x + dx + i, y + j, q > r - 0.6 || q < r - 2.5 ? C.ink : q > r - 1.6 ? C.serpent : C.serpentLo);
    }
    for (let i = -r + 2; i <= r - 2; i += 2) pix.plot(x + dx + i, y - Math.round(Math.sqrt(r * r - i * i)) - 1, C.ink);   // the spines along her back
  });
  stamp(pix, 'serpentHead', x, y - 10);
  stamp(pix, 'serpentTail', x + 52, y - 6);
  for (let i = -2; i <= 60; i += 3) pix.plot(x + i, y + 1, C.faded, 0.8);
}

/** Paint one of the pictures with its top left corner at (x, y). */
export function stamp(pix, name, x, y) {
  DECO[name].forEach((row, j) => { for (let i = 0; i < row.length; i++) { const c = INK[row[i]]; if (c) pix.plot(x + i, y + j, c); } });
}
export const sizeOf = (name) => ({ w: Math.max(...DECO[name].map((r) => r.length)), h: DECO[name].length });
