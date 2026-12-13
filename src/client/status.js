/**
 * Status icons: a row of little pictures over a ship's name at sea, one for each thing in effect on her (her stores
 * working, a fire, her wounded, the hands' cooldowns), and the card that says what one means while the pointer is on
 * it. Her own ship's row stands over her alone; she has no name over her.
 *
 * Each sits in a thin ring, green for a buff and red for a nerf, that drains as its time runs out.
 *
 * The row holds four pictures. With more than that in effect the rest fold into a "+N" at its end (foldStatuses), whose
 * card lists them; one of those with only seconds left takes a place in the row to be seen out.
 *
 * Of her own ship she knows everything. Of another ship she sees only what shows from outside, carried in the
 * snapshot's flags (src/sim/protocol.js): fire, smoke, grog, tallow, a wet deck, a stimulant, with the seconds each has
 * left sent alongside (src/sim/host.js), not her wounded nor her hands' cooldowns.
 */
import { pixelIcon } from './pixicons.js';
import { STORE_USE } from '../sim/ship.js';

/**
 * The pictures' colors, one letter a pixel: ink; ivory and canvas (h s S m); wood (L l w W); iron and smoke (I i n N);
 * fire and blood (Y y o r R p); water and glass (U u b B); bottle green (G g e E). Each picture is 16 by 16, shaded
 * from the top left as everything is, and kept inside the disc its ring leaves (STATUS_ROOM).
 */
const ART = { k: '#17100a', h: '#fff6dc', s: '#e9dab2', S: '#bfa97c', m: '#8a7450', L: '#e0b06a', l: '#c08a48', w: '#8c5c2c', W: '#5c3a1a', I: '#dfe3e8', i: '#9aa1ac', n: '#5f6672', N: '#3a3f49', Y: '#fff0a0', y: '#ffc94a', o: '#f08228', r: '#c63a22', R: '#7e1c14', p: '#f58a6c', U: '#d8f0fa', u: '#84bde0', b: '#4682b4', B: '#2a5684', G: '#a8d8a0', g: '#4f8f5a', e: '#2c5a3a', E: '#173622' };
/** Art px from the middle of a picture to the farthest a pixel of it may lie, to stay inside its ring. */
export const STATUS_ROOM = 8.7;

const pct = (k) => Math.round((k - 1) * 100) + '%';
const BOOST_TIME = 20, REPAIR_TIME = 15;     // a sail stimulant's run and a repair kit's cooldown (CONSUMABLES, src/sim/inventory.js)

/**
 * The ring round a status icon, 28 px at one px to the pixel (painted by ringURL in src/client/gilt.js): the gauge's rim bent into a
 * circle and given color. Ink outside and in, and between them a rounded band three px wide, carved as a torus and
 * lit from the top left like everything gilt, so its crest shines at the top left and falls into shade at the bottom
 * right. `kind`: 'buff' in green enamel, 'nerf' in red, or 'off', the dull bronze groove left where the ring has
 * drained, which also carries the dark disc the picture sits on.
 */
export const RING = { size: 28, band: 3 };
export const RING_RAMPS = {
  buff: [[22, 48, 15], [42, 82, 24], [63, 122, 36], [92, 158, 52], [127, 191, 74], [168, 220, 108], [220, 245, 168]],
  nerf: [[58, 12, 8], [106, 20, 14], [152, 30, 20], [192, 50, 32], [222, 82, 54], [243, 132, 96], [255, 200, 172]],
  off: [[26, 20, 14], [36, 27, 19], [46, 35, 24], [58, 45, 31], [70, 55, 38], [82, 66, 46], [94, 76, 54]],
};
/** What the ring is at (x, y): null (clear), 'ink', 'disc', or how brightly its band is lit there, 0 to 1. */
const LIGHT = (() => { const v = [-0.5, -0.7, 0.85], l = Math.hypot(...v); return v.map((c) => c / l); })();   // the gilt's light (src/client/gilt.js)
export function ringAt(x, y, L = LIGHT) {
  const N = RING.size, c = (N - 1) / 2, Ro = N / 2, dx = x - c, dy = y - c, d = Math.hypot(dx, dy);
  if (d > Ro - 0.05) return null;
  const inner = Ro - 1 - RING.band;
  if (d > Ro - 1 || (d <= inner && d > inner - 1)) return 'ink';
  if (d <= inner) return 'disc';
  const t = (Ro - 1 - d) / RING.band, nr = Math.cos(Math.PI * t), nz = Math.sin(Math.PI * t);
  return Math.max(0, Math.min(1, (nr * (dx / d) * L[0] + nr * (dy / d) * L[1] + nz * L[2] + 0.35) / 1.3));
}
/**
 * Each status: its picture, its name, and what it does, said for her own ship (own) or another (theirs). kind: a buff
 * (green ring) or a nerf (red ring), for the ship it is on. left: the field holding the seconds it has to run, of
 * total; the ring round it drains as they run out. A fire has no time to run: its ring is how far it has spread.
 * In the order the row shows them: what hurts first, then her stores at work, then the hands' cooldowns.
 */
export const STATUSES = [
  {
    key: 'fire', title: 'On fire', kind: 'nerf', ring: (s) => Math.min(1, s.fire), icon: pixelIcon([   // a flame
      '................',
      '.......r........',
      '.......rr.......',
      '......rro.......',
      '......roor......',
      '.....rrooor.....',
      '.....rooyor..r..',
      '....rrooyoor.rr.',
      '....rooyyyorrrr.',
      '...rrooyyyooror.',
      '...rooyyYyyooor.',
      '...rooyYYYyyoor.',
      '...rroyYYYyyorr.',
      '....rroyYYyorr..',
      '.....rrooyorr...',
      '................',
    ], ART),
    on: (s) => s.fire > 0 && !s.sinking,
    own: 'She is burning, and the hands are fighting it. If it reaches the magazine she blows up. Fire buckets knock it well down.',
    theirs: 'She is burning. If it reaches her magazine she blows up.',
  },
  {
    key: 'wounded', title: 'Wounded below', kind: 'nerf', mine: true, icon: pixelIcon([   // a drop of blood
      '................',
      '.......r........',
      '.......rr.......',
      '......rrr.......',
      '......rprr......',
      '.....rrprrr.....',
      '.....rpprrr.....',
      '....rrpprrrr....',
      '....rpprrrrR....',
      '...rrpprrrrRR...',
      '...rrprrrrrRR...',
      '...rrrrrrrrRR...',
      '...rrrrrrrRRR...',
      '....rrrrrRRR....',
      '.....RRRRRR.....',
      '................',
    ], ART),
    on: (s) => s.wounded > 0,
    count: (s) => s.wounded,
    own: (s) => `${s.wounded} of her hands lie below, out of the fight, until a surgeon, a surgeon’s chest, fresh provisions or home sees to them.`,
  },
  {
    key: 'smoke', title: 'In smoke', kind: 'buff', total: STORE_USE.smoke.time, left: 'smokeLeft', flag: 'smoke', icon: pixelIcon([   // a billow of smoke
      '................',
      '................',
      '................',
      '.......III......',
      '......IIIIi.....',
      '.....IIIIIin....',
      '.....IIIIiin....',
      '...IIIIIiinnIi..',
      '..IIIIiiinnIIin.',
      '..IIIiinnnNIiin.',
      '..iiiiIiiIIiinN.',
      '...nnniiniinnN..',
      '................',
      '................',
      '................',
      '................',
    ], ART),
    own: `Her smoke pots are lit. Shot laid toward her from within ${STORE_USE.smoke.range} px scatters ${STORE_USE.smoke.scatter} times as wide, and swivels and muskets hit her far less.`,
    theirs: `She lies in smoke: shot laid toward her scatters ${STORE_USE.smoke.scatter} times as wide.`,
  },
  {
    key: 'grog', title: 'Grog served', kind: 'buff', total: STORE_USE.grog.time, left: 'grogLeft', flag: 'grog', icon: pixelIcon([   // a squat bottle of rum, corked
      '................',
      '.......LL.......',
      '.......lw.......',
      '.......gg.......',
      '.......Gg.......',
      '.......Gg.......',
      '......gGge......',
      '.....gGggee.....',
      '....gGGgggee....',
      '...gGGggggeeE...',
      '...gGgggggeeE...',
      '...gGgggggeeE...',
      '...ggggggeeeE...',
      '....ggggeeeE....',
      '.....eeeeEE.....',
      '................',
    ], ART),
    own: `Her guns load ${pct(STORE_USE.grog.reload)} faster and her boarders fight ${pct(STORE_USE.grog.board)} harder.`,
    theirs: `Her hands have had their grog: her guns load and her boarders fight ${pct(STORE_USE.grog.reload)} better.`,
  },
  {
    key: 'tallow', title: 'Bottom greased', kind: 'buff', total: STORE_USE.tallow.time, left: 'tallowLeft', flag: 'tallow', icon: pixelIcon([   // a ship, her bottom pale with tallow, slipping along
      '................',
      '.......l........',
      '....lllllll.....',
      '.......l........',
      '.......l....WW..',
      '.......l....LW..',
      'W......l....LlW.',
      '.WW....l.WWWLlW.',
      '..WLLLLLLLLLLlW.',
      '..WwwwwwwwwwwwW.',
      '...hhhhhhhhhhs..',
      '...shhhhhhhhsS..',
      '....sssssssSS...',
      '................',
      '..uu.uuuu.uuu...',
      '................',
    ], ART),
    own: `Tallow on her bottom: she sails ${pct(STORE_USE.tallow.speed)} faster, gathers way quicker and loses half as much of it in a turn.`,
    theirs: `Her bottom is greased: she sails ${pct(STORE_USE.tallow.speed)} faster and keeps her way in a turn.`,
  },
  {
    key: 'boost', title: 'Sail stimulant', kind: 'buff', total: BOOST_TIME, left: 'boostLeft', flag: 'boost', icon: pixelIcon([   // a mast under full sail, her pennant streaming
      '................',
      '.......lrr......',
      '.......lr.......',
      '....llllllll....',
      '.....hhhhhs.....',
      '.....hhhhhsS....',
      '.....hhhhssS....',
      '.......l........',
      '..llllllllllll..',
      '...hhhhhhhhsS...',
      '...hhhhhhhssS...',
      '...hhhhhhhssS...',
      '...shh..hssSS...',
      '.......l........',
      '................',
      '................',
    ], ART),
    own: 'She sails 25% faster.',
    theirs: 'She sails 25% faster.',
  },
  {
    key: 'douse', title: 'Deck awash', kind: 'buff', total: STORE_USE.douse.time, left: 'douseLeft', flag: 'douse', icon: pixelIcon([   // a bucket, the water slopping out
      '................',
      '.....u....u.....',
      '....uUu..uUu....',
      '....ubu..ubu....',
      '.....b....b.....',
      '..NnnnnnnnnnnN..',
      '..luuUuuuuuubw..',
      '..lLlLlLlLlwww..',
      '..NnnnnnnnnnnN..',
      '...lLlLlLlwww...',
      '...lLlLlLlwww...',
      '...NnnnnnnnnN...',
      '....lLlLlwww....',
      '....wwwwwwww....',
      '................',
      '................',
    ], ART),
    own: 'Her deck is wet from the fire buckets: a fire dies faster, and new ones take half as often.',
    theirs: 'Her deck is awash: fires take on her half as often.',
  },
  {
    key: 'busy', title: 'Hands busy', kind: 'nerf', total: STORE_USE.mend, left: 'mendCooldown', mine: true, icon: pixelIcon([   // a sandglass, the sand running
      '................',
      '...WLLLLLLLLW...',
      '...WwwwwwwwwW...',
      '....Us....sU....',
      '....UyyyyyyU....',
      '.....UyyyyU.....',
      '......UyyU......',
      '.......yy.......',
      '......U.yU......',
      '.....U..y.U.....',
      '....U..yy..U....',
      '....U.yyyy.U....',
      '....UyyyyyyU....',
      '...WLLLLLLLLW...',
      '...WwwwwwwwwW...',
      '................',
    ], ART),
    own: 'The hands are at a job: fire buckets, canvas, the surgeon’s chest and a spare spar wait till it is done.',
  },
  {
    key: 'repair', title: 'Repair kit cooling', kind: 'nerf', total: REPAIR_TIME, left: 'repairCooldown', mine: true, icon: pixelIcon([   // a carpenter's hammer
      '................',
      '................',
      '................',
      '.......in.......',
      '......Iiin......',
      '......iIiin.....',
      '.......iIiin....',
      '........iIiin...',
      '.......LwiiinN..',
      '......Lw..inn...',
      '.....Lw....N....',
      '....Lw..........',
      '...Lw...........',
      '..Lw............',
      '................',
      '................',
    ], ART),
    own: 'The carpenter is still at the last patch: the next hull repair kit waits till this runs out.',
  },
];
const BY_KEY = new Map(STATUSES.map((d) => [d.key, d]));

/**
 * What is in effect on a ship: for her own ship (own), from her state; for another, from what shows from outside (the
 * flags her snapshot carries), with the seconds left as the server last sent them (timers, the same fields). Each is
 * { key, kind, left, ring }: left in seconds or null, ring the share of the ring drawn, 0 to 1.
 */
export function statusesOf(s, own, timers = own ? s : null) {
  const out = [];
  if (!s) return out;
  for (const d of STATUSES) {
    if (d.mine && !own) continue;
    const on = d.on ? d.on(s) : own ? s[d.left] > 0 : !!s[d.flag];
    if (!on) continue;
    const left = d.left && timers?.[d.left] > 0 ? timers[d.left] : null;
    const ring = d.ring ? d.ring(s) : left != null && d.total ? Math.min(1, left / d.total) : 1;
    out.push({ key: d.key, kind: d.kind, left, ring });
  }
  return out;
}

/**
 * How many pictures a row holds (what fits the width of a ship's name), and how few seconds a folded one must have left
 * to take a place in the row.
 */
export const STATUS_ROW = 4, STATUS_SOON = 5;

/**
 * A ship's statuses (statusesOf) split into those the row shows and those folded into the "+N" after them:
 * { shown, more }, both in the order they came. Up to one past the row's count all show, since a "+1" would take the
 * room of the picture it hides. Past that the first four show: what hurts, then her stores at work, so the hands'
 * cooldowns fold first. A folded one with under STATUS_SOON seconds left changes places with the last in the row whose
 * time is not as short, so it is seen running out; one with no time to run (a fire, her wounded) keeps its place.
 */
export function foldStatuses(list, row = STATUS_ROW) {
  if (list.length <= row + 1) return { shown: list, more: [] };
  const soon = (q) => q.left != null && q.left < STATUS_SOON;
  const pick = new Set(list.slice(0, row));
  for (const q of list.slice(row)) {
    if (!soon(q)) continue;
    const out = list.filter((p) => pick.has(p) && p.left != null && !soon(p)).pop();
    if (!out) break;
    pick.delete(out); pick.add(q);
  }
  return { shown: list.filter((q) => pick.has(q)), more: list.filter((q) => !pick.has(q)) };
}

/** The card for one: its name, what it does, and how long it has left. */
export function statusCard(key, s, own, left) {
  const d = BY_KEY.get(key);
  if (!d) return null;
  const say = own ? d.own : d.theirs;
  const text = typeof say === 'function' ? say(s) : say || '';
  return { title: d.title, text, left: left > 0 ? `${Math.ceil(left)} s left` : key === 'fire' ? `${Math.round(Math.min(1, s.fire) * 100)}% spread` : '' };
}

/** The card for the "+N": each folded status by name, with its ring and how long it has left. */
export function moreCard(more, s, own) {
  return { title: `${more.length} more in effect`, rows: more.map((q) => ({ key: q.key, kind: q.kind, ring: q.ring, title: BY_KEY.get(q.key).title, left: statusCard(q.key, s, own, q.left).left })) };
}

const ringStep = (ring) => (Math.round(ring * 200) / 200).toFixed(3);   // in steps of half a percent, so the style is not set every frame for nothing

/**
 * The row of icons in a label (el.fx), brought up to date with list: each icon a <b> with its picture, kept from
 * frame to frame so the pointer can rest on it, and after them the "+N" for those folded away (foldStatuses). Each
 * knows what it stands for (b.status), for the card.
 */
export function showStatuses(el, list, ship, own) {
  const fx = el.fx, { shown, more } = foldStatuses(list);
  fx.hidden = !list.length;
  const badge = fx.more ||= (() => { const b = document.createElement('b'); b.className = 'status more'; b.innerHTML = '<i></i>'; b.hidden = true; fx.append(b); return b; })();
  while (fx.children.length - 1 < shown.length) { const b = document.createElement('b'); b.className = 'status'; fx.insertBefore(b, badge); }
  for (let i = 0; i < fx.children.length - 1; i++) {
    const b = fx.children[i], q = shown[i];
    b.hidden = !q;
    if (!q) { b.status = null; continue; }
    if (b.dataset.k !== q.key) {
      b.dataset.k = q.key; b.className = 'status ' + q.kind;
      b.innerHTML = `<i>${BY_KEY.get(q.key).icon}</i>`; b.setAttribute('aria-label', BY_KEY.get(q.key).title);
    }
    const p = ringStep(q.ring);   // the ring: what is left of it
    if (b._p !== p) { b._p = p; b.style.setProperty('--p', p); }
    b.status = { key: q.key, left: q.left, ship, own };
  }
  badge.hidden = !more.length;
  badge.status = more.length ? { more, ship, own } : null;
  if (more.length && badge._n !== more.length) { badge._n = more.length; badge.firstChild.textContent = '+' + more.length; badge.setAttribute('aria-label', `${more.length} more in effect`); }
}

/**
 * The card for the icon the pointer is on, in the ledger's style (.inventory-pop), below and right of the pointer:
 * what one status does, or for the "+N" the list of those folded into it.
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
    const c = q.more ? moreCard(q.more, q.ship, q.own) : statusCard(q.key, q.ship, q.own, q.left);
    if (!c) { this.hide(); return; }
    const key = c.title + (c.rows ? c.rows.map((r) => r.key + r.left + ringStep(r.ring)).join() : c.text + c.left);
    if (key !== this.key) {
      this.key = key;
      this.el.replaceChildren();
      const strong = document.createElement('strong'); strong.textContent = c.title;
      this.el.append(strong);
      if (c.rows) {
        const ul = document.createElement('ul');
        for (const r of c.rows) {
          const li = document.createElement('li'), icon = document.createElement('b'), name = document.createElement('span');
          icon.className = 'status ' + r.kind; icon.innerHTML = `<i>${BY_KEY.get(r.key).icon}</i>`; icon.style.setProperty('--p', ringStep(r.ring));
          name.textContent = r.title;
          li.append(icon, name);
          if (r.left) { const em = document.createElement('em'); em.textContent = r.left; li.append(em); }
          ul.append(li);
        }
        this.el.append(ul);
      } else {
        const p = document.createElement('p'); p.textContent = c.text;
        this.el.append(p);
        if (c.left) { const em = document.createElement('em'); em.textContent = c.left; this.el.append(em); }
      }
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
