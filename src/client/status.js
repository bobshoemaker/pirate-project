/**
 * Status icons: a row of little pictures over a ship's name at sea, one for each thing in effect on her (her stores
 * working, a fire, her wounded, the hands' cooldowns), and the card that says what one means while the pointer is on
 * it. Her own ship's row stands over her alone; she has no name over her.
 *
 * Each sits in a thin ring, green for a buff and red for a nerf, that drains as its time runs out.
 *
 * Of her own ship she knows everything. Of another ship she sees only what shows from outside, carried in the
 * snapshot's flags (src/sim/protocol.js): fire, smoke, grog, tallow, a wet deck, a stimulant, with the seconds each has
 * left sent alongside (src/sim/host.js), not her wounded nor her hands' cooldowns.
 */
import { pixelIcon } from './pixicons.js';
import { STORE_USE } from '../sim/ship.js';

const pct = (k) => Math.round((k - 1) * 100) + '%';
const BOOST_TIME = 20, REPAIR_TIME = 15;     // a sail stimulant's run and a repair kit's cooldown (CONSUMABLES, src/sim/inventory.js)

/**
 * Each status: its picture, its name, and what it does, said for her own ship (own) or another (theirs). kind: a buff
 * (green ring) or a nerf (red ring), for the ship it is on. left: the field holding the seconds it has to run, of
 * total; the ring round it drains as they run out. A fire has no time to run: its ring is how far it has spread.
 * In the order the row shows them: what hurts first, then her stores at work, then the hands' cooldowns.
 */
export const STATUSES = [
  {
    key: 'fire', title: 'On fire', kind: 'nerf', ring: (s) => Math.min(1, s.fire), icon: pixelIcon([
      '................',
      '.......o........',
      '......ro........',
      '......roo....o..',
      '.....rooo...ro..',
      '.....royoo..roo.',
      '....rroyyoo.roo.',
      '...rooyyyyoooyo.',
      '...royyyyyyyyyo.',
      '..rroyyysyyyyyo.',
      '..royyysssyyyor.',
      '..royyssssssyor.',
      '..rryysssssyyrr.',
      '...rryyyyyyyrr..',
      '....rrrooorrr...',
      '................',
    ]),
    on: (s) => s.fire > 0 && !s.sinking,
    own: 'She is burning, and the hands are fighting it. If it reaches the magazine she blows up. Fire buckets knock it well down.',
    theirs: 'She is burning. If it reaches her magazine she blows up.',
  },
  {
    key: 'wounded', title: 'Wounded below', kind: 'nerf', mine: true, icon: pixelIcon([
      '................',
      '.....kkkkkk.....',
      '....ksssssSk....',
      '...ksssrrssSk...',
      '...ksssrrsssk...',
      '...kffffffffk...',
      '...kfkkffkkfk...',
      '...kffffffffk...',
      '...kffffffffk...',
      '....kffkkffk....',
      '.....kffffk.....',
      '...kkkkffkkkk...',
      '..kssSssssSssk..',
      '..ksSsSssSsSsk..',
      '...kkkkkkkkkk...',
      '................',
    ]),
    on: (s) => s.wounded > 0,
    count: (s) => s.wounded,
    own: (s) => `${s.wounded} of her hands lie below, out of the fight, until a surgeon, a surgeon’s chest, fresh provisions or home sees to them.`,
  },
  {
    key: 'smoke', title: 'In smoke', kind: 'buff', total: STORE_USE.smoke.time, left: 'smokeLeft', flag: 'smoke', icon: pixelIcon([
      '................',
      '.....gggg.......',
      '...ggsssSg.ggg..',
      '..gssSsSSggsssg.',
      '.gsSSgsssSSsSSg.',
      '.gSSgsSSSSgSSSg.',
      '..ggSSSSgSSSgg..',
      '....gggggggg....',
      '.......kk.......',
      '......kggk......',
      '.....kkkkkk.....',
      '....krrrrrrk....',
      '...krrrrrrrwk...',
      '...krrrrrrwwk...',
      '....kwwwwwwk....',
      '.....kkkkkk.....',
    ]),
    own: `Her smoke pots are lit. Shot laid toward her from within ${STORE_USE.smoke.range} px scatters ${STORE_USE.smoke.scatter} times as wide, and swivels and muskets hit her far less.`,
    theirs: `She lies in smoke: shot laid toward her scatters ${STORE_USE.smoke.scatter} times as wide.`,
  },
  {
    key: 'grog', title: 'Grog served', kind: 'buff', total: STORE_USE.grog.time, left: 'grogLeft', flag: 'grog', icon: pixelIcon([
      '................',
      '.....sSss.......',
      '...sssssSss.....',
      '...sSsssssSs....',
      '..kkkkkkkkkk....',
      '..kllwllwllk....',
      '..kllwllwllklll.',
      '..kddddddddk..l.',
      '..kllwllwllk..l.',
      '..kllwllwllk..l.',
      '..kllwllwllklll.',
      '..kddddddddk....',
      '..kllwllwllk....',
      '..kllwllwllk....',
      '...kkkkkkkk.....',
      '................',
    ]),
    own: `Her guns load ${pct(STORE_USE.grog.reload)} faster and her boarders fight ${pct(STORE_USE.grog.board)} harder.`,
    theirs: `Her hands have had their grog: her guns load and her boarders fight ${pct(STORE_USE.grog.reload)} better.`,
  },
  {
    key: 'tallow', title: 'Bottom greased', kind: 'buff', total: STORE_USE.tallow.time, left: 'tallowLeft', flag: 'tallow', icon: pixelIcon([
      '................',
      '...........kl...',
      '..........klw...',
      '.........klw....',
      '........klw.....',
      '.......kSSk.....',
      '..kkkkkSssSkkk..',
      '.kssSsssssssSsk.',
      '.kSssSssSssSSsk.',
      '.kkkkkkkkkkkkkk.',
      '.kllllllllllllk.',
      '.kwwwwwwwwwwwwk.',
      '.kllllllllllllk.',
      '..kwwwwwwwwwwk..',
      '...kkkkkkkkkk...',
      '................',
    ]),
    own: `Tallow on her bottom: she sails ${pct(STORE_USE.tallow.speed)} faster, gathers way quicker and loses half as much of it in a turn.`,
    theirs: `Her bottom is greased: she sails ${pct(STORE_USE.tallow.speed)} faster and keeps her way in a turn.`,
  },
  {
    key: 'boost', title: 'Sail stimulant', kind: 'buff', total: BOOST_TIME, left: 'boostLeft', flag: 'boost', icon: pixelIcon([
      '................',
      '.........kr.....',
      '.........krr....',
      '.........krrr...',
      '......kwwwwwwk..',
      '.......ksssssSk.',
      'yy.....kssssssk.',
      '..yyy..kssssssk.',
      '.......kssssssk.',
      'yyyy...kssssssk.',
      '.......ksssssSk.',
      '..yyy..kssssSk..',
      '......kwwwwwwk..',
      '.........kw.....',
      '.........kw.....',
      '................',
    ]),
    own: 'She sails 25% faster.',
    theirs: 'She sails 25% faster.',
  },
  {
    key: 'douse', title: 'Deck awash', kind: 'buff', total: STORE_USE.douse.time, left: 'douseLeft', flag: 'douse', icon: pixelIcon([
      '................',
      '....B....B......',
      '...BbB..BbB..B..',
      '...BbB..BbB.BbB.',
      '....b....b...b..',
      '..kkkkkkkkkkkk..',
      '..kbbBbbbBbbbk..',
      '..kdddddddddddk.',
      '..kwlwlwlwlwlk..',
      '...kwlwlwlwlk...',
      '...kdddddddk....',
      '...kwlwlwlwlk...',
      '....kwlwlwlk....',
      '....kwlwlwlk....',
      '.....kkkkkk.....',
      '................',
    ]),
    own: 'Her deck is wet from the fire buckets: a fire dies faster, and new ones take half as often.',
    theirs: 'Her deck is awash: fires take on her half as often.',
  },
  {
    key: 'busy', title: 'Hands busy', kind: 'nerf', total: STORE_USE.mend, left: 'mendCooldown', mine: true, icon: pixelIcon([
      '................',
      '................',
      '..kkkkkkkkk.....',
      '.kllllllllwk....',
      '.klwwwwwwwwk....',
      '.kllllllllwk....',
      '..kkkkkkkkk.....',
      '.....klk........',
      '.....klk........',
      '.....kwk........',
      '.....klk........',
      '.....kwk........',
      '.....klk........',
      '.....kwk........',
      '.....kkk........',
      '................',
    ]),
    own: 'The hands are at a job: fire buckets, canvas, the surgeon’s chest and a spare spar wait till it is done.',
  },
  {
    key: 'repair', title: 'Repair kit cooling', kind: 'nerf', total: REPAIR_TIME, left: 'repairCooldown', mine: true, icon: pixelIcon([
      '................',
      '................',
      '..kkkkkkkkkkkk..',
      '.kllllllllllllk.',
      '.kwdwwwwwwwwdwk.',
      '.kwwwwwwwwwwwwk.',
      '..kkkkkkkkkkkk..',
      '..kkkkkkkkkkkk..',
      '.kllllllllllllk.',
      '.kwdwwwwwwwwdwk.',
      '.kwwwwwwwwwwwwk.',
      '..kkkkkkkkkkkk..',
      '................',
      '................',
      '................',
      '................',
    ]),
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

/** The card for one: its name, what it does, and how long it has left. */
export function statusCard(key, s, own, left) {
  const d = BY_KEY.get(key);
  if (!d) return null;
  const say = own ? d.own : d.theirs;
  const text = typeof say === 'function' ? say(s) : say || '';
  return { title: d.title, text, left: left > 0 ? `${Math.ceil(left)} s left` : key === 'fire' ? `${Math.round(Math.min(1, s.fire) * 100)}% spread` : '' };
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
    if (b.dataset.k !== q.key) {
      b.dataset.k = q.key; b.className = 'status ' + q.kind;
      b.innerHTML = `<i>${BY_KEY.get(q.key).icon}</i>`; b.setAttribute('aria-label', BY_KEY.get(q.key).title);
    }
    // the ring: what is left of it, in steps of half a percent so the style is not set every frame for nothing
    const p = (Math.round(q.ring * 200) / 200).toFixed(3);
    if (b._p !== p) { b._p = p; b.style.setProperty('--p', p); }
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
