/**
 * The card for a ship clicked at sea (src/main.js pins it, and draws it where the boarding card goes): who she is, the
 * state she is in, and what can be done with her from where you lie, with buttons for what can be done now and a word on
 * what it takes for the rest. Everything here is what the browser already knows about her: the snapshot's ship (hull,
 * crew, faction, struck, prize, sinking, outlaw...), her name, the profile's boarding target, prizes and loot in reach.
 *
 *   shipCard(ctx) -> { key, html }
 *
 * ctx: { id, ship (her view's Ship), name, player, me (our Ship), profile, treasure (the voyage's galleon id),
 *        confirm (the prize id whose scuttling is to be confirmed), esc }
 *
 * Buttons: data-board (board her, T), data-hold="<loot id>" (open her hold in the ledger), data-cmd='<json>' (a command
 * as it is sent: prize orders), data-confirm="<id>" (ask before scuttling). src/main.js acts on them.
 */
import { CLASSES } from '../ships.js';
import { FACTIONS } from '../sim/factions.js';
import { boardHull, UNREST_WARN, RANSOM } from '../sim/boarding.js';
import { LOOT_SPEED } from '../sim/inventory.js';
import { miles } from './hud.js';

const KN = 0.2;                // knots per px/s, as the HUD reckons speed (src/main.js)
const ALONGSIDE = 250;         // px: prize orders that send men need her this near (src/sim/boarding.js)

const article = (w) => (/^[aeiou]/i.test(w) ? 'an' : 'a');
const pct = (f) => Math.round(Math.max(0, Math.min(1, f)) * 100);

export function shipCard({ id, ship: s, name, player, me, profile, treasure, confirm, esc }) {
  const cls = CLASSES[s.cls]?.name || 'ship', f = FACTIONS[s.faction] || FACTIONS.none;
  const mine = s.prize && profile?.prizes?.find((q) => q.id === id);
  const risen = !!profile?.fleetInfo?.risen?.includes(id);
  const target = !profile?.boarding && profile?.target?.id === id ? profile.target : null;
  const hold = profile?.nearbyLoot?.find((l) => l.ship && l.id === -id);
  const gold = treasure === id;
  const d = me ? Math.hypot(me.x - s.x, me.y - s.y) : Infinity;
  const hull = Math.round(s.hull), crew = Math.round(s.crew);
  const title = name || `${article(cls)} ${cls.toLowerCase()}`;

  // who she is: her class, and whose she is
  const whose = mine ? 'your prize' : risen ? 'your prize no longer' : s.prize ? 'a prize' : player ? `a captain's ship · ${f.short}` : gold ? 'the treasure galleon' : f.name;
  // the state she is in, worst first
  const state = s.sinking ? 'Going down.'
    : mine ? (mine.unrest >= UNREST_WARN ? 'Your prize, following you. There is trouble below: her prisoners are restless.' : 'Your prize, following you under a prize crew.')
    : risen ? 'Her prisoners have risen and taken her back. She is running.'
    : s.prize ? "Another captain's prize, sailing under a prize crew."
    : s.struck ? 'She has struck her colors: her people have given up the fight.'
    : s.outlaw ? 'An outlaw: anyone may take her without a mark against them.'
    : player ? "A captain's ship, sailing for herself."
    : '';
  const lines = [];
  if (state) lines.push(state);
  if (gold && !s.sinking) lines.push('Her hold is full of treasure.');
  if (s.fire > 0 && !s.sinking) lines.push('She is afire.');
  if (s.sinking) lines.push('What she carried will float up in crates where she goes down, to be searched.');

  const acts = [], hints = [];
  if (!s.sinking) {
    // her hold: open to us alongside when she has struck or is our prize
    if (hold) acts.push(`<button data-hold="${hold.id}">Open her hold · take what she carries</button>`);
    else if (s.struck || mine) hints.push(`Come alongside her and heave to (under ${Math.round(LOOT_SPEED * KN)} kn) to open her hold.`);

    // boarding: the one the server offers us, else what it would take
    if (target) {
      const odds = target.odds >= 2 ? 'good odds' : target.odds >= 1.25 ? 'fair odds' : target.odds >= 0.8 ? 'even odds' : 'poor odds';
      lines.push(`Your ${target.ours} men against her ${target.theirs}: ${odds}. Carry her for about ${target.loot.toLocaleString('en')} in plunder; her crew may strike and follow you as a prize.`);
      acts.push(`<button data-board${target.block ? ' disabled' : ''}>${target.block ? esc(target.block) : 'Board her (T)'}</button>`);
    } else if (!player && !s.prize && !mine) {
      if (s.hull > boardHull(me)) hints.push(`Batter her below ${boardHull(me)}% to board her.`);
      else hints.push('Run alongside her, matching her speed, to board her (T).');
    } else if (player) hints.push("A captain's ship cannot be boarded: sink her, or leave her be.");

    // our prize: her guard, her prisoners, and orders for her
    if (mine) {
      const near = d <= ALONGSIDE;
      lines.push(`Guard ${mine.guard} · prisoners ${mine.prisoners}${mine.prisoners ? ` (${(mine.prisoners * RANSOM).toLocaleString('en')} in ransom when you get out)` : ''} · worth ${Math.round(mine.value).toLocaleString('en')}`);
      const cmd = (act, label, cls = '', off = false) => `<button class="${cls}" data-cmd='${JSON.stringify({ c: 'prize', id, act })}'${off ? ' disabled' : ''}>${label}</button>`;
      acts.push(`<div class="row2">${cmd('guard', near ? 'Send 2 men across' : 'Close her to send men', '', !near)}${cmd('recall', near ? 'Call 2 back' : 'Close her to call men back', 'alt', !near || !mine.guard)}</div>`);
      if (mine.prisoners) acts.push(cmd('release', 'Set her prisoners adrift', 'alt'));
      acts.push(confirm === id ? cmd('scuttle', 'Really scuttle her?') : `<button class="alt" data-confirm="${id}">Scuttle her</button>`);
    }
    if (risen) hints.push('Batter her and board her again to take her back.');
  }

  const bar = `<div class="bar ${s.sinking ? 'theirs' : 'hull'}"><i style="width:${pct(s.hull / 100)}%"></i></div>`;
  const facts = `<p class="facts">${s.sinking ? 'Sinking' : `Hull ${hull}%`} · ${crew} of ${Math.round(s.crewMax)} hands · ${d < 120 ? 'alongside' : miles(d) + ' off'}</p>`;
  const html = `<button class="close" data-close aria-label="Close" title="Close (X or Esc)">×</button><h2>${esc(title)}</h2>`
    + `<small>${esc(cap(cls))} · ${esc(whose)}</small>${bar}${facts}`
    + lines.map((l) => `<p>${esc(l)}</p>`).join('') + acts.join('')
    + hints.map((h) => `<p class="hint">${esc(h)}</p>`).join('');
  // drawn again only when something shown changes
  const key = JSON.stringify([id, title, whose, hull, crew, s.crewMax, Math.round(d / 40), lines, acts, hints]);
  return { key, html };
}
const cap = (w) => w[0].toUpperCase() + w.slice(1);
