/**
 * Little pixel-art pictures, 10 by 10, one letter a pixel ('.' clear), drawn as runs of rects in an SVG: her condition
 * (hull, sails, crew, fire, weight, guns, trim). Shared by the ledger (src/client/inventory.js) and the ship's panel at sea.
 */
// little pixel-art pictures for her condition card (10 by 10, one letter a pixel, '.' clear), drawn as runs of rects
export const PIXEL_INK = { k: '#2a1a0c', w: '#8a5228', l: '#c4874a', s: '#f4ead0', S: '#cbb98c', r: '#a6301e', f: '#e3a877', d: '#4a4850', g: '#8e8c96', y: '#deb254', b: '#3f78a8', B: '#9ccbe4', o: '#e0702a' };
export function pixelIcon(rows, ink = PIXEL_INK) {
  let rects = '';
  rows.forEach((row, y) => { for (let x = 0; x < row.length;) {
    const c = row[x]; let n = 1; while (row[x + n] === c) n++;
    if (ink[c]) rects += `<rect x="${x}" y="${y}" width="${n}" height="1" fill="${ink[c]}"/>`;
    x += n;
  } });
  return `<svg viewBox="0 0 ${rows[0].length} ${rows.length}" shape-rendering="crispEdges" aria-hidden="true">${rects}</svg>`;
}
export const CONDITION_ICONS = {
  hull: pixelIcon([   // her hull side on: planking, a gunwale and a raised stern
    '..........',
    '.......kkk',
    '.......klk',
    'k......kwk',
    'kkkkkkkkwk',
    'klllllllwk',
    'kwwwwwwwwk',
    '.klllllllk',
    '..kwwwwwk.',
    '...kkkkk..',
  ]),
  sails: pixelIcon([  // a square sail bellied out on its yards, a pennant at the masthead
    '....kr....',
    '....krr...',
    'kwwwwwwwwk',
    '.ksssssSk.',
    '.ksssssSk.',
    '.ksssssSk.',
    '..ksssSk..',
    'kwwwwwwwwk',
    '....kw....',
    '....kw....',
  ]),
  crew: pixelIcon([   // a hand in a red bandana and a striped shirt, one eye under a patch
    '...kkkk...',
    '..krrrrk..',
    '.krrrrrrkr',
    '.kffffffk.',
    '.kfkffkkk.',
    '.kffffffk.',
    '..kffffk..',
    '.kkkffkkk.',
    '.ksrsrsrk.',
    '.ksrsrsrk.',
  ]),
  weight: pixelIcon([ // a cargo crate, cross-braced
    '..........',
    'kkkkkkkkkk',
    'kllllllllk',
    'kwlwwwwlwk',
    'kwwlwwlwwk',
    'kwwwllwwwk',
    'kwwlwwlwwk',
    'kwlwwwwlwk',
    'kllllllllk',
    'kkkkkkkkkk',
  ]),
  guns: pixelIcon([   // a gun on its carriage
    '..........',
    '..........',
    'kkkkkkkkk.',
    'kgggggggkk',
    'kddddddddk',
    'kkkkkkkkkk',
    '.kwwwwwwk.',
    '.kwwwwwwk.',
    'kkk....kkk',
    'kdk....kdk',
  ]),
  trim: pixelIcon([   // an hourglass: how she is now
    'kkkkkkkkkk',
    '.kssssssk.',
    '..kyyyyk..',
    '...kyyk...',
    '....kk....',
    '....kk....',
    '...ksyk...',
    '..ksyyyk..',
    '.kyyyyyyk.',
    'kkkkkkkkkk',
  ]),
  fire: pixelIcon([   // a flame
    '....r.....',
    '...rr.....',
    '...rrr..r.',
    '..rryrr.r.',
    '..ryyyrrr.',
    '.rryyyyrr.',
    '.ryyssyyr.',
    '.ryysssyr.',
    '..ryyyyr..',
    '...rrrr...',
  ]),
};

// the three kinds of shot, 8 by 8
export const SHOT_ICONS = {
  round: pixelIcon(['..kkkk..', '.kddddk.', 'kdggdddk', 'kdgddddk', 'kddddddk', 'kddddddk', '.kddddk.', '..kkkk..']),
  chain: pixelIcon(['.kkk....', 'kdgdk...', 'kdddkk..', '.kkk.k..', '..k.kkk.', '...kkgdk', '....kddk', '.....kk.']),
  grape: pixelIcon(['.kk..kk.', 'kgdkkgdk', 'kddkkddk', '.kkkkkk.', '.kgdkgdk', '.kddkddk', '..kk.kk.', '........']),
};

// an anchor, 10 by 10, in iron: its ring, stock, shank and the two flukes
export const ANCHOR_ICON = pixelIcon([   // 8 by 8, to sit beside the shot pictures at the same scale
  '...dd...',
  '..d..d..',
  '...dd...',
  '.ddgddd.',
  '...gd...',
  'd..gd..d',
  '.ddgddd.',
  '...dd...',
]);


// the departure review (src/client/departure.js), 10 by 10: her side's colors, the way out, what is lost, and a gun run out
export const REVIEW_ICONS = {
  none: pixelIcon([   // no colors: a plain white flag on its staff
    '.k........',
    '.kkkkkkkk.',
    '.ksssssSk.',
    '.kssssSk..',
    '.ksssssSk.',
    '.kkkkkkkk.',
    '.k........',
    '.k........',
    '.k........',
    'kkk.......',
  ]),
  crown: pixelIcon([  // the Crown's: a gold crown with red stones
    '..........',
    '.y..yy..y.',
    '.y..yy..y.',
    '.yy.yy.yy.',
    '.yyyyyyyy.',
    '.yryyyyry.',
    '.yyyyyyyy.',
    '.kkkkkkkk.',
    '..........',
    '..........',
  ]),
  pirate: pixelIcon([ // the Brethren's: a plain black flag on its staff
    '.k........',
    '.kkkkkkkk.',
    '.kkddkkkk.',
    '.kkkkkkkk.',
    '.kkkkkdkk.',
    '.kkkkkkkk.',
    '.k........',
    '.k........',
    '.k........',
    'kkk.......',
  ]),
  exit: pixelIcon([   // a way out: an arrow off the chart, into the dotted ring she must hold inside
    '......k...',
    '.......k..',
    '...k......',
    '...kk...k.',
    'kkkkyk..k.',
    'kyyyyyk...',
    'kkkkyk..k.',
    '...kk...k.',
    '...k......',
    '......kk..',
  ]),
  wreck: pixelIcon([  // lost: her stern going under, the mast aslant
    '..k.......',
    '...k......',
    '...ksk....',
    '....ksk...',
    '....kssk..',
    '.....k.k..',
    '..kwwwkw..',
    'b..kwwwk.b',
    'BbBbkkbBbB',
    'bBbBbBbBbB',
  ]),
  ready: pixelIcon([  // a gun on its carriage with a ball beside it
    '..........',
    '..........',
    'kkkkkkk...',
    'kddddddkk.',
    'kkkkkkkkk.',
    '.kwwwwk...',
    '.kwkkwk.kk',
    '.kkwwkkkgd',
    '..kk.kk.dd',
    '..........',
  ]),
};
