// Rolls thousands of hits through src/damage.js and prints what each kind of
// shot does on average, by where it lands and from how far.
//   node tools/odds.mjs
import { AMMO, resolveHull, resolveRig } from '../src/damage.js';

const N = 20000;
const GUNS = [-8.7, -3.7, 1.3, 6.3, 11.3];

function freshShip() {
  return {
    hull: 1e9, crew: 1e9, leak: 0, rudderHp: 100, pumpsHp: 100, fire: 0, guns: GUNS,
    gunsUp: { [-1]: GUNS.map(() => true), [1]: GUNS.map(() => true) },
    anchors: { starboard: { lost: false }, port: { lost: false } }, bower: null,
    masts: { fore: 1e9, main: 1e9, mizzen: 1e9 }, felled: {},
    rigs: [{ part: 'main', kind: 'square', along: 0, hp: 1e9 }],
  };
}

// where a hit lands: [label, hit]
const HULL = [
  ['side, waterline', { al: 0, ac: 9, z: 3, top: 8, dirAl: 0 }],
  ['side, gun deck', { al: 0, ac: 9, z: 6, top: 8, dirAl: 0 }],
  ['side, oblique 45°', { al: 0, ac: 9, z: 6, top: 8, dirAl: 0.71 }],
  ['raked from astern', { al: -28, ac: 2, z: 7, top: 12, dirAl: 0.97 }],
  ['raked through the bow', { al: 28, ac: 2, z: 6, top: 8, dirAl: -0.97 }],
  ['quarter (near the rudder)', { al: -25, ac: 9, z: 6, top: 12, dirAl: 0 }],
  ['bow (near the anchors)', { al: 22, ac: 9, z: 6, top: 8, dirAl: 0 }],
];
const pct = (v) => (v * 100).toFixed(v < 0.1 ? 1 : 0) + '%';

for (const dist of [40, 110]) {
  console.log(`\n=== range ${dist} px ===`);
  for (const [kind, ammo] of Object.entries(AMMO)) {
    console.log(`\n${ammo.name}`);
    console.log('where'.padEnd(28) + 'through  hull  leak/s  crew   gun   rudder  pumps  fire  anchor');
    for (const [label, h] of HULL) {
      const tot = { pen: 0, hull: 0, leak: 0, crew: 0, gun: 0, rudder: 0, pumps: 0, fire: 0, anchor: 0 };
      for (let i = 0; i < N; i++) {
        const s = freshShip();
        const r = resolveHull(s, ammo, { ...h, dist });
        tot.pen += r.pen; tot.hull += 1e9 - s.hull; tot.leak += s.leak; tot.crew += r.killed;
        tot.gun += (10 - s.gunsUp[-1].filter(Boolean).length - s.gunsUp[1].filter(Boolean).length) > 0;
        tot.rudder += s.rudderHp < 100; tot.pumps += s.pumpsHp < 100; tot.fire += s.fire > 0;
        tot.anchor += s.anchors.port.lost || s.anchors.starboard.lost;
      }
      const m = (k) => tot[k] / N;
      console.log(label.padEnd(28) + [pct(m('pen')).padStart(7), m('hull').toFixed(1).padStart(5), m('leak').toFixed(2).padStart(7),
        m('crew').toFixed(2).padStart(5), pct(m('gun')).padStart(5), pct(m('rudder')).padStart(7), pct(m('pumps')).padStart(6),
        pct(m('fire')).padStart(5), pct(m('anchor')).padStart(7)].join(' '));
    }
    // through the sails: a spread of points over the rig's sail area
    let canvas = 0, mastHits = 0, mastPts = 0, crew = 0, yard = 0;
    for (let i = 0; i < N; i++) {
      const s = freshShip();
      const r = resolveRig(s, s.rigs[0], ammo, { al: (Math.random() * 2 - 1) * 7, ac: (Math.random() * 2 - 1) * 13, z: 20, dist });
      canvas += 1e9 - s.rigs[0].hp; mastPts += 1e9 - s.masts.main; crew += r.killed;
      mastHits += r.events.some((e) => e.text.includes('mast hit'));
      yard += r.events.some((e) => e.text.includes('yard'));
    }
    console.log(`through the rig: canvas -${(canvas / N).toFixed(1)}, mast -${(mastPts / N).toFixed(1)} (struck the mast ${pct(mastHits / N)}), yard shot away ${pct(yard / N)}, crew ${(crew / N).toFixed(2)}`);
  }
}
