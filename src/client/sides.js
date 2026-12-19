/**
 * Sides, standing and notoriety in the browser (src/sim/sides.js has the rules; docs/content/PC-008-sides-and-notoriety.md).
 *
 *   - the badge in the top bar: her side and her title, in its color; the pointer on it (or focus) shows her record card:
 *     standing with both sides, the next title, her notoriety and what it brings;
 *   - at home, the Crown's agent and the Brethren's agent (src/client/yard.js), each a panel to take or leave
 *     their side, and at the Crown's agent a pardon;
 *   - the notice board: the Tally (server/tally.js) and her own record, her title and whether her name shows on the
 *     public page.
 * Every order goes to the server ({ t: 'cmd', c: 'side' | 'tally' }); what it says back comes as a toast.
 */
import { JOIN_FEE, LETTER, FENCE_BONUS, TITLES, NOTORIETY, TIERS, RAIDER_BOUNTY, sideName, pardonPrice } from '../sim/sides.js';
import { FACTIONS } from '../sim/factions.js';

/** The people who stand for each side at home. */
export const SIDE_PEOPLE = Object.freeze({
  crown: { name: 'Edmund Ashby', role: 'The Crown’s agent' },
  pirate: { name: 'Moll Teague', role: 'The Brethren’s agent' },
});

/** What each side means on a voyage, in a few lines: shown before a captain joins it. */
export const SIDE_TERMS = Object.freeze({
  crown: [
    'The navy and the forts hold their fire.',
    `Raiders you sink or take pay ${RAIDER_BOUNTY} gold of prize money, in your hold.`,
    'Attack a merchant ship, the navy, a fort or a town and you are an outlaw for the rest of that voyage.',
    'Raiders fire on you on sight.',
  ],
  pirate: [
    'Raiders hold their fire.',
    `The traders at home pay ${Math.round(FENCE_BONUS * 100)}% more for plunder.`,
    'The navy and the forts fire on you on sight.',
    'The Crown will not sell you a pardon.',
  ],
  none: ['Every ship is fair game, and every ship is against you.'],
});

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const pct = (v) => Math.max(0, Math.min(100, Math.round(v)));
const gauge = (v, label) => `<div class="bar thin" role="meter" aria-label="${esc(label)}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct(v)}"><i style="width:${pct(v)}%"></i></div>`;
const btn = (label, cmd, cls = '', why = '') => `<button data-side='${JSON.stringify(cmd)}' class="${cls}"${why ? ` disabled title="${esc(why)}"` : ''}>${esc(label)}</button>${why ? `<small class="why">${esc(why)}</small>` : ''}`;

/** What the badge in the top bar says: her title if she has one, else her side. */
/** A captain's side and title in a few words ("Brethren · Buccaneer"), for her badge and her ship's name at sea. */
export function sideTitle(faction, title) {
  const side = faction === 'crown' ? 'Crown' : faction === 'pirate' ? 'Brethren' : '';
  return side && title ? `${side} · ${title}` : title || '';
}

export function badgeText(profile) {
  const f = FACTIONS[profile?.faction] || FACTIONS.none;
  return sideTitle(profile?.faction, profile?.sides?.title) || f.short;
}

/** The progress to the next title, as a share, and the words for it; null at the top. */
function titleProgress(sd) {
  const n = sd.next;
  if (!n) return null;
  const have = sd.standing[sd.faction] || 0;
  return { share: (have - n.from) / Math.max(1, n.at - n.from) * 100, text: `${n.at - have} more ${sd.faction === 'crown' ? 'Crown' : 'Brethren'} standing to ${n.name}` };
}

/** What notoriety brings, in words. */
function notorietyText(sd) {
  if (!sd.tier) return sd.notoriety > 0 ? 'The Crown has heard of you, no more' : 'The Crown has nothing against you';
  const hunt = sd.hunters === 1 ? 'a warship hunts you' : `a squadron of ${sd.hunters} hunts you`;
  return `${sd.tier}: ${hunt} on every voyage${sd.bounty ? `, and ${sd.bounty} gold is on your head` : ''}`;
}

/** How notoriety moves, and how far she is from the next level of it. */
function notorietyRule(sd) {
  const next = TIERS.find((t) => t.at > sd.notoriety);
  const rule = `+${NOTORIETY.voyage} for each voyage you get home from with a crime; −${NOTORIETY.claimed} when a captain claims your bounty`;
  return next ? `${rule}. ${next.at - sd.notoriety} more to ${next.name}.` : `${rule}.`;
}

/** What moves her standing with each side, in a line. */
const STANDING_MOVES = Object.freeze({
  crown: 'Goes up when you sink pirate ships or captains with a price on their head; down when you attack merchant ships, the navy, forts or towns.',
  pirate: 'Goes up when you attack merchant ships, the navy, the treasure galleon, forts or towns; down when you sink pirate ships.',
});

/**
 * How a side sees her, at its agent: her standing with it as a gauge to its next title. Standing is kept with both sides
 * whether she has joined one or not (src/sim/sides.js STANDING), and a side she joins keeps what she had with it, so a
 * captain who has not joined sees what she would start as.
 */
function standingBlock(id, sd, mine) {
  const have = sd.standing[id] || 0, list = TITLES[id];
  const i = list.findIndex(([at]) => at > have), next = i < 0 ? null : list[i];
  const from = i > 0 ? list[i - 1][0] : i < 0 ? list[list.length - 1][0] : 0;
  const now = have >= 0 ? (i < 0 ? list[list.length - 1] : list[i - 1]) : null;
  const share = have < 0 ? 0 : next ? (have - from) / Math.max(1, next[0] - from) * 100 : 100;
  const sees = id === 'crown' ? 'How the Crown sees you' : 'How the Brethren see you';
  let where;
  if (have < 0) where = `Below zero: ${id === 'crown' ? 'the Crown holds' : 'the Brethren hold'} what you have done against you. ${-have} more to reach zero.`;
  else if (mine) where = next ? `${next[0] - have} more to ${next[1]}.` : 'You hold their highest title.';
  else where = `Join now and you start as ${now[1]}${next ? `; ${next[0] - have} more to ${next[1]}` : ''}.`;
  return `<h3>${sees}</h3><p class="kv"><span>Standing</span><b>${have}</b></p>${gauge(share, sees)}<p class="small">${esc(where)}</p><p class="small">${esc(STANDING_MOVES[id])} It counts whether or not you have joined.</p>`;
}

/** The card the badge shows: her side and title, her standing, her next title and her notoriety. */
export function recordCard(profile) {
  const sd = profile?.sides;
  if (!sd) return '';
  const f = FACTIONS[sd.faction] || FACTIONS.none;
  const head = sd.faction === 'none' ? 'Unaligned' : `${sd.faction === 'crown' ? 'Crown privateer' : 'Brethren of the Coast'}${sd.title ? ` · ${sd.title}` : ''}`;
  const tp = titleProgress(sd);
  let html = `<h3 style="color:${f.color === '#f3e9cf' ? 'var(--ink)' : 'var(--val)'}">${esc(head)}</h3>`;
  html += `<p class="kv"><span>Crown standing</span><b>${sd.standing.crown}</b></p><p class="kv"><span>Brethren standing</span><b>${sd.standing.pirate}</b></p>`;
  if (tp) html += `<p class="small">${esc(tp.text)}</p>${gauge(tp.share, 'Progress to the next title')}`;
  html += `<p class="kv"><span>Notoriety</span><b>${sd.notoriety} / ${NOTORIETY.max}</b></p>${gauge(sd.notoriety, 'Notoriety')}`;
  html += `<p class="small">${esc(notorietyText(sd))}</p><p class="small">${esc(notorietyRule(sd))}</p>`;
  if (sd.faction === 'none') html += '<p class="small">Take a side at home, with the Crown’s agent or the Brethren’s agent.</p>';
  return html;
}

/** A panel at home: 'crown' or 'pirate' (that side's person), or 'board' (the notice board). board: the Tally as last sent. */
export function sidePanel(id, profile, board) {
  const sd = profile?.sides;
  if (!sd) return '<p>Loading…</p>';
  if (id === 'board') return boardPanel(profile, board);
  const who = SIDE_PEOPLE[id], mine = sd.faction === id, other = sd.faction !== 'none' && !mine;
  let html = `<h2>${esc(who.name)}</h2><p class="hint">${esc(who.role)}</p>`;
  html += `<h3>${mine ? 'You sail for ' + esc(sideName(id)) : 'What ' + esc(sideName(id)) + (id === 'pirate' ? ' offer' : ' offers')}</h3><ul class="terms">${SIDE_TERMS[id].map((t) => `<li>${esc(t)}</li>`).join('')}</ul>`;
  html += standingBlock(id, sd, mine);
  if (mine) {
    html += `<p class="small">Titles: ${TITLES[id].map(([at, n]) => `${esc(n)} (${at})`).join(' · ')}</p>`;
  } else {
    const letter = id === 'crown' && (profile.inventory?.stash?.[LETTER] || 0) > 0;
    const broke = profile.gold < JOIN_FEE ? `You have ${profile.gold} gold` : '';
    html += '<div class="acts">';
    if (letter) html += btn('Join with the letter of marque you found', { do: 'join', side: id, letter: true }, 'crown');
    html += btn(`Join ${id === 'crown' ? 'the Crown' : 'the Brethren'} · ${JOIN_FEE} gold`, { do: 'join', side: id }, id === 'crown' ? 'crown' : '', broke);
    html += '</div>';
    if (other) html += `<p class="small warn">You sail for ${esc(sideName(sd.faction))}. Joining ${esc(sideName(id))} ends that, and your standing with ${esc(sideName(sd.faction))} drops to nothing.</p>`;
    if (id === 'crown' && !letter) html += '<p class="small">A letter of marque found aboard a warship is taken in place of the fee.</p>';
  }
  if (id === 'crown') {
    // (on every captain, whatever side she sails for or none: it is the Crown that keeps it, and its agent who sells pardons)
    html += `<h3>How wanted you are</h3><p class="small">The Crown keeps this count on every captain, whatever side you sail for. Its agent sells pardons to bring it down.</p><p class="kv"><span>Notoriety</span><b>${sd.notoriety} / ${NOTORIETY.max}</b></p>${gauge(sd.notoriety, 'Notoriety')}<p class="small">${esc(notorietyText(sd))}</p><p class="small">${esc(notorietyRule(sd))}</p>`;
    if (sd.notoriety > 0) {
      if (sd.faction === 'pirate') html += '<p class="small">The Crown pardons none of the Brethren.</p>';
      else {
        const ten = Math.min(10, sd.notoriety);
        const all = sd.notoriety;
        const p10 = pardonPrice({ standing: sd.standing }, ten);
        html += '<div class="acts">';
        if (all > ten) html += btn(`Buy a pardon for ${ten} points · ${p10} gold`, { do: 'pardon', points: ten }, 'alt', profile.gold < p10 ? `You have ${profile.gold} gold` : '');
        html += btn(`Buy a full pardon · ${sd.pardon} gold`, { do: 'pardon', points: all }, 'alt', profile.gold < sd.pardon ? `You have ${profile.gold} gold` : '');
        html += '</div><p class="small">Crown standing makes a pardon cheaper.</p>';
      }
    }
  }
  // Leaving is at the foot of the panel, well away from where Join was: a second click on Join never lands on it
  if (mine) html += `<h3>Leave ${esc(sideName(id))}</h3><p class="small">Leaving costs nothing, but your standing with ${esc(sideName(id))} drops to nothing and its titles go with it.</p><div class="acts">${btn(`Leave ${sideName(id)}`, { do: 'leave' }, 'alt')}</div>`;
  return html;
}

/** The notice board: each side's roll and the wanted list, then her own record. */
function boardPanel(profile, board) {
  const sd = profile.sides;
  let html = '<h2>The notice board</h2>';
  if (board === undefined) html += '<p class="hint">Reading the Tally…</p>';
  else if (!board) html += '<p class="hint">The Tally is kept on the game server: it is not posted when you sail alone (offline).</p>';
  else {
    const days = Math.max(0, Math.ceil((board.ends - Date.now()) / 864e5));
    html += `<p class="hint">Season ${board.season}, ${days} ${days === 1 ? 'day' : 'days'} left. At its end the top captain of each roll keeps a title for good. Only captains with an account are ranked.</p>`;
    const list = (part, num, empty) => {
      const rows = part.top.map((r) => row(r, num(r))).join('') + (part.me ? `<li class="gap">…</li>${row(part.me, num(part.me))}` : '');
      return `<ol class="tally">${rows || `<li class="empty">${esc(empty)}</li>`}</ol>`;
    };
    html += '<div class="rolls">';
    html += `<section><h3>The Crown’s roll</h3>${list(board.crown, (r) => r.standing, 'Nobody yet this season')}</section>`;
    html += `<section><h3>The Brethren’s roll</h3>${list(board.pirate, (r) => r.standing, 'Nobody yet this season')}</section>`;
    html += `<section><h3>Wanted by the Crown</h3>${list(board.wanted, (r) => (r.bounty ? `${r.bounty} gold` : r.tier), 'Nobody is wanted')}</section>`;
    html += '</div>';
  }
  // her own record: her title, what moved her standing lately, and the public page
  html += '<h3>Your record</h3>';
  html += `<p class="small">${sd.faction === 'none' ? 'You sail for no side, so you are on neither roll.' : `This season: ${sd.season[sd.faction]} ${sd.faction === 'crown' ? 'Crown' : 'Brethren'} standing.`}</p>`;
  if (sd.titles.length) {
    html += `<p class="small">Your title</p><div class="acts">${sd.titles.map((t) => `<button data-side='${JSON.stringify({ do: 'title', title: t })}' class="${t === sd.title ? 'on' : 'alt'}" aria-pressed="${t === sd.title}">${esc(t)}</button>`).join('')}</div>`;
  }
  if (sd.log.length) html += `<ul class="log">${sd.log.map((l) => `<li>${esc(l.text)}</li>`).join('')}</ul>`;
  html += `<label class="web"><input type="checkbox" data-web${sd.hideWeb ? '' : ' checked'}> Show my name on the public Tally page</label>`;
  if (board) html += ' <a href="home/tally.html" target="_blank" rel="noopener">Open the public page</a>';
  return html;
}

function row(r, num) {
  return `<li${r.me ? ' class="me"' : ''}><span class="rank">${r.rank}</span><span class="who"><b>${esc(r.name)}</b>${r.title ? `<small>${esc(r.title)}</small>` : ''}</span><span class="num">${esc(num)}</span></li>`;
}
