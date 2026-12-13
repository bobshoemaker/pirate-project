/**
 * Status icons: a row of little pictures over a ship's name at sea, one for each thing in effect on her (her stores
 * working, a fire, her wounded, the hands' cooldowns), and the card that says what one means while the pointer is on
 * it. Her own ship's row stands over her alone; she has no name over her.
 *
 * What she knows of her own ship is exact, with the seconds left. Of another ship she sees only what shows from
 * outside, carried in the snapshot's flags (src/sim/protocol.js): fire, smoke, grog, tallow, a wet deck, a stimulant.
 */
import { pixelIcon, CONDITION_ICONS } from './pixicons.js';
import { STORE_USE } from '../sim/ship.js';

const pct = (k) => Math.round((k - 1) * 100) + '%';

/**
 * Each status: its picture, its name, and what it does, said for her own ship (own) or another (theirs). own(s) and
 * theirs(s) read her state; left(s) is the seconds it has to run, on her own ship. In the order the row shows them:
 * what hurts first, then her stores at work, then the hands' cooldowns.
 */
export const STATUSES = [
  {
    key: 'fire', title: 'On fire', icon: CONDITION_ICONS.fire,
    on: (s) => s.fire > 0 && !s.sinking,
    own: 'She is burning, and the hands are fighting it. If it reaches the magazine she blows up. Fire buckets knock it well down.',
    theirs: 'She is burning. If it reaches her magazine she blows up.',
  },
  {
    key: 'wounded', title: 'Wounded below', mine: true, icon: pixelIcon([   // a hand with his head bandaged
      '...kkkk...',
      '..kssssk..',
      '.ksssrssk.',
      '.kffffffk.',
      '.kfkffkfk.',
      '.kffffffk.',
      '..kffffk..',
      '.kkkffkkk.',
      '.ksSsSsSk.',
      '.ksSsSsSk.',
    ]),
    on: (s) => s.wounded > 0,
    count: (s) => s.wounded,
    own: (s) => `${s.wounded} of her hands lie below, out of the fight, until a surgeon, a surgeon’s chest, fresh provisions or home sees to them.`,
  },
  {
    key: 'smoke', title: 'In smoke', left: 'smokeLeft', flag: 'smoke', icon: pixelIcon([   // smoke billowing off a clay pot
      '...ggg....',
      '..gsssg...',
      '.gsSsSgg..',
      'gsSSgsssg.',
      'gSSgsSSSSg',
      '.gggSSSgg.',
      '....kgk...',
      '...krrrk..',
      '..krrrrrk.',
      '...kkkkk..',
    ]),
    own: `Her smoke pots are lit. Shot laid toward her from within ${STORE_USE.smoke.range} px scatters ${STORE_USE.smoke.scatter} times as wide, and swivels and muskets hit her far less.`,
    theirs: `She lies in smoke: shot laid toward her scatters ${STORE_USE.smoke.scatter} times as wide.`,
  },
  {
    key: 'grog', title: 'Grog served', left: 'grogLeft', flag: 'grog', icon: pixelIcon([   // a tankard, foaming over
      '..ssss....',
      '.ssSsss...',
      '.kkkkkkk..',
      '.klwlwlkkk',
      '.klwlwlk.k',
      '.klwlwlk.k',
      '.klwlwlkkk',
      '.klwlwlk..',
      '.kkkkkkk..',
      '..........',
    ]),
    own: `Her guns load ${pct(STORE_USE.grog.reload)} faster and her boarders fight ${pct(STORE_USE.grog.board)} harder.`,
    theirs: `Her hands have had their grog: her guns load and her boarders fight ${pct(STORE_USE.grog.reload)} better.`,
  },
  {
    key: 'tallow', title: 'Bottom greased', left: 'tallowLeft', flag: 'tallow', icon: pixelIcon([   // a tub of tallow, a swab in it
      '..........',
      '.....l....',
      '.....lw...',
      '.kkkklkkk.',
      'kssSssSssk',
      'kllllllllk',
      'kwwwwwwwwk',
      'kllllllllk',
      '.kwwwwwwk.',
      '..kkkkkk..',
    ]),
    own: `Tallow on her bottom: she sails ${pct(STORE_USE.tallow.speed)} faster, gathers way quicker and loses half as much of it in a turn.`,
    theirs: `Her bottom is greased: she sails ${pct(STORE_USE.tallow.speed)} faster and keeps her way in a turn.`,
  },
  {
    key: 'boost', title: 'Sail stimulant', left: 'boostLeft', flag: 'boost', icon: pixelIcon([   // a sail drawing hard, the wind behind it
      '.....kr...',
      '.....krr..',
      '...kwwwwwk',
      'y...ksssSk',
      '.yy.ksssSk',
      'y...ksssSk',
      '.yy.kssSk.',
      '...kwwwwwk',
      '......kw..',
      '......kw..',
    ]),
    own: 'She sails 25% faster.',
    theirs: 'She sails 25% faster.',
  },
  {
    key: 'douse', title: 'Deck awash', left: 'douseLeft', flag: 'douse', icon: pixelIcon([   // a bucket, the water slopping out
      '...B..B...',
      '..BbB.bB..',
      '...b...b..',
      '.kkkkkkkk.',
      '.kbbBbbbk.',
      '.kwlwlwlk.',
      '..kwlwlk..',
      '..kwlwlk..',
      '..kkkkkk..',
      '..........',
    ]),
    own: 'Her deck is wet from the fire buckets: a fire dies faster, and new ones take half as often.',
    theirs: 'Her deck is awash: fires take on her half as often.',
  },
  {
    key: 'busy', title: 'Hands busy', left: 'mendCooldown', mine: true, icon: pixelIcon([   // a carpenter's mallet
      '..........',
      '.kkkkkk...',
      '.kllllwk..',
      '.kwwwwwk..',
      '..kkklkk..',
      '....klk...',
      '....klk...',
      '....kwk...',
      '....kwk...',
      '....kkk...',
    ]),
    own: 'The hands are at a job: fire buckets, canvas, the surgeon’s chest and a spare spar wait till it is done.',
  },
  {
    key: 'repair', title: 'Repair kit cooling', left: 'repairCooldown', mine: true, icon: pixelIcon([   // planks, nailed
      '..........',
      'kkkkkkkkkk',
      'kllllllllk',
      'kwdwwwwdwk',
      'kkkkkkkkkk',
      'kllllllllk',
      'kwdwwwwdwk',
      'kkkkkkkkkk',
      '..........',
      '..........',
    ]),
    own: 'The carpenter is still at the last patch: the next hull repair kit waits till this runs out.',
  },
];
const BY_KEY = new Map(STATUSES.map((d) => [d.key, d]));

/**
 * What is in effect on a ship: for her own ship (own), from her state with the seconds left; for another, from what
 * shows from outside (the flags her snapshot carries). Each is { key, left }, left in seconds or null.
 */
export function statusesOf(s, own) {
  const out = [];
  if (!s) return out;
  for (const d of STATUSES) {
    if (d.mine && !own) continue;
    const on = d.on ? d.on(s) : own ? s[d.left] > 0 : !!s[d.flag];
    if (on) out.push({ key: d.key, left: own && d.left ? s[d.left] : null });
  }
  return out;
}

/** The card for one: its name, what it does, and how long it has left. */
export function statusCard(key, s, own, left) {
  const d = BY_KEY.get(key);
  if (!d) return null;
  const say = own ? d.own : d.theirs;
  const text = typeof say === 'function' ? say(s) : say || '';
  return { title: d.title, text, left: left > 0 ? `${Math.ceil(left)} s left` : '' };
}

/**
 * The row of icons in a label (el.fx), brought up to date with list: each icon a <b> with its picture, kept from
 * frame to frame so the pointer can rest on it. Each knows what it stands for (b.status), for the card.
 */
export function showStatuses(el, list, ship, own) {
  const fx = el.fx;
  fx.hidden = !list.length;
  while (fx.children.length < list.length) { const b = document.createElement('b'); b.className = 'status'; fx.append(b); }
  for (let i = 0; i < fx.children.length; i++) {
    const b = fx.children[i], q = list[i];
    b.hidden = !q;
    if (!q) { b.status = null; continue; }
    if (b.dataset.k !== q.key) { b.dataset.k = q.key; b.innerHTML = BY_KEY.get(q.key).icon; b.setAttribute('aria-label', BY_KEY.get(q.key).title); }
    b.status = { key: q.key, left: q.left, ship, own };
  }
}

/**
 * The card for the icon the pointer is on, in the ledger's style (.inventory-pop), below and right of the pointer.
 * It follows the icon's status as it changes (the seconds counting down), and goes when the pointer leaves it or the
 * icon goes.
 */
export class StatusTip {
  constructor(root) {
    this.el = Object.assign(document.createElement('div'), { className: 'inventory-pop status-pop' });
    this.el.setAttribute('role', 'tooltip');
    this.on = null; this.at = [0, 0]; this.key = '';
    root.addEventListener('pointerover', (e) => { const b = e.target.closest?.('b.status'); if (b) { this.on = b; this.at = [e.clientX, e.clientY]; this.update(); } });
    root.addEventListener('pointermove', (e) => { if (this.on) { this.at = [e.clientX, e.clientY]; this.place(); } });
    root.addEventListener('pointerout', (e) => { if (this.on && !this.on.contains(e.relatedTarget)) this.hide(); });
  }
  hide() { this.on = null; this.key = ''; this.el.remove(); }
  /** Called every frame: the card kept in step with its icon. */
  update() {
    const b = this.on;
    if (!b) return;
    const q = b.status;
    if (!q || b.hidden || !b.isConnected || b.closest('.label')?.hidden) { this.hide(); return; }
    const c = statusCard(q.key, q.ship, q.own, q.left);
    if (!c) { this.hide(); return; }
    const key = c.title + c.text + c.left;
    if (key !== this.key) {
      this.key = key;
      this.el.replaceChildren();
      const strong = document.createElement('strong'); strong.textContent = c.title;
      const p = document.createElement('p'); p.textContent = c.text;
      this.el.append(strong, p);
      if (c.left) { const em = document.createElement('em'); em.textContent = c.left; this.el.append(em); }
    }
    if (!this.el.isConnected) document.body.append(this.el);
    this.place();
  }
  place() {
    const [x, y] = this.at, w = this.el.offsetWidth, h = this.el.offsetHeight;
    const left = x + 14 + w > innerWidth ? x - 10 - w : x + 14, top = y + 16 + h > innerHeight ? y - 10 - h : y + 16;
    this.el.style.left = Math.max(4, left) + 'px'; this.el.style.top = Math.max(4, top) + 'px';
  }
}
