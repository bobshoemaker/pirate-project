/**
 * The party panel at the hideout: sail with friends (server/parties.js, its routes in server/server.js).
 *
 * Start a party and give friends its code, or type in a friend's code to join theirs. Up to four captains: each row
 * says where that captain is now (at home, out on which sea and for how long, or not playing), so friends can see who
 * to follow out. The panel holds still: four rows always, open places shown as such, and one line kept for news.
 * It asks the server again every few seconds while it is open. Parties need an account: a guest is told so, with
 * the way to log in.
 */
import { sessionSecret, forgetSession } from './account.js';

/** The color a party's names are written in at sea (src/main.js), and its ink on the chart (src/client/map.js). */
export const PARTY_COLOR = '#7ee0c8';
export const PARTY_INK = [28, 104, 96];

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const minutes = (s) => `${Math.max(1, Math.round(s / 60))} min`;

const WHY = {
  noParty: 'No party has that code. Check it with your friend.',
  full: 'That party is full: four captains at most.',
  notLeader: 'Only the party leader can do that.',
  notMember: 'That captain is no longer in the party.',
  busy: 'Too many tries. Wait a moment and try again.',
  signedOut: 'You were logged out. Log in again to sail with a party.',
  offline: 'Parties need the game server: they are not available here.',
};

/** Where a member is, in a few words. */
export function whereText(m) {
  if (m.at === 'sea') return `At sea · ${m.sea} · ${minutes(m.left)} left${m.follow ? '' : ' · too late to join'}`;
  return m.at === 'home' ? 'At home' : 'Not playing now';
}

/** A call to the server's /party routes: its JSON (with status), or { ok: false, error: 'offline' }. */
async function api(route = '', body) {
  const session = sessionSecret();
  try {
    const res = await fetch('/party' + route, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { 'content-type': 'application/json', ...(session ? { authorization: 'Bearer ' + session } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (!(res.headers.get('content-type') || '').includes('application/json')) return { ok: false, error: 'offline', status: res.status };
    return { status: res.status, ...(await res.json()) };
  } catch { return { ok: false, error: 'offline' }; }
}

/** The panel's HTML for a state: { stage: 'guest'|'loading'|'offline'|'ready', party, note, error, busy }. */
export function partyHTML(st) {
  const head = '<button class="close" data-close aria-label="Close" title="Close (Esc)">×</button><h2 tabindex="-1">Party</h2>'
    + '<p class="hint">Sail with up to three friends. A party goes into the same voyage, can\'t fire on each other, and sees each other on the chart.</p>';
  const news = `<p class="party-news${st.error ? ' warn' : ''}" role="status">${esc(st.error ? WHY[st.error] || st.error : st.note) || '&nbsp;'}</p>`;
  if (st.stage === 'guest') {
    return head + '<p>Parties sail shared voyages, which need an account. Log in on the start page, then come back to your hideout.</p>'
      + '<div class="acts"><button data-login>Log in or sign up</button></div>' + news;
  }
  if (st.stage === 'offline') return head + `<p>${WHY.offline}</p>` + news;
  if (st.stage === 'loading') return head + '<p class="hint">Asking the harbor master…</p>' + news;
  const dis = st.busy ? ' disabled' : '';
  const join = `<form class="party-join" data-join><label>Friend's code <input name="code" maxlength="8" autocomplete="off" spellcheck="false" placeholder="ABC123"${dis}></label><button${dis}>Join</button></form>`;
  const p = st.party;
  if (!p) {
    return head + `<div class="acts"><button data-new${dis}>Start a party</button></div>`
      + '<p class="hint">You get a code to give your friends.</p>' + join + news;
  }
  const rows = Array.from({ length: p.max }, (_, i) => {
    const m = p.members[i];
    if (!m) return '<li class="open"><span>Open place</span><small>Give a friend the code</small></li>';
    const remove = p.leader && !m.me ? `<button class="alt" data-remove="${esc(m.id)}"${dis}>Remove</button>` : '';
    return `<li${m.me ? ' class="me"' : ''}><span>${esc(m.name)}${m.me ? ' (you)' : ''}${m.leader ? ' · leader' : ''}</span><small>${esc(whereText(m))}</small>${remove}</li>`;
  }).join('');
  return head
    + `<div class="party-code"><span>Party code</span><b>${esc(p.code)}</b><button class="alt" data-copy>Copy</button></div>`
    + `<ul class="party-members">${rows}</ul>`
    + '<p class="hint">To sail together, choose the same voyage. The first of you to set sail starts it; the rest join that voyage if they set sail before 40% of its time has gone.</p>'
    + `<div class="acts"><button class="alt" data-leave${dis}>Leave party</button></div>`
    + `<details><summary>Join a different party</summary>${join}</details>` + news;
}

/**
 * The panel, in a dialog. onLogin(): go to the start page to log in. Returns { open(), close(), get open() }.
 */
export function partyPanel(dialog, { sound, onLogin = () => {} } = {}) {
  const st = { stage: 'loading', party: null, note: '', error: '', busy: false };
  let timer = 0, shown = '';
  const render = () => {
    const html = partyHTML(st);
    if (html === shown) return;          // the same as before: nothing moves, nothing being typed is touched
    shown = html;
    const focused = dialog.contains(document.activeElement) ? document.activeElement : null;
    const typed = dialog.querySelector('input[name=code]')?.value || '';
    const folded = dialog.querySelector('details')?.open;
    const key = focused?.dataset && Object.keys(focused.dataset)[0];
    dialog.innerHTML = html;
    // keep what was being typed, the fold open and the focus where it was
    const input = dialog.querySelector('input[name=code]');
    if (input) input.value = typed;
    const details = dialog.querySelector('details');
    if (details && folded) details.open = true;
    if (focused?.name === 'code') input?.focus();
    else if (key) dialog.querySelector(`[data-${key}]`)?.focus();
  };
  const set = (patch) => { Object.assign(st, patch); render(); };
  const take = (r, note = '') => {
    if (r.error === 'offline') return set({ stage: 'offline', busy: false });
    if (r.status === 401) { forgetSession(); return set({ stage: 'guest', busy: false, error: 'signedOut' }); }
    if (r.error === 'account') return set({ stage: 'guest', busy: false });
    set({ stage: 'ready', party: r.party ?? st.party, busy: false, error: r.ok ? '' : r.error, note: r.ok ? note : '' });
  };
  const refresh = async () => {
    if (!sessionSecret()) return set({ stage: 'guest' });
    const r = await api();
    if (dialog.open) take(r, st.note);
  };
  const act = async (route, body, note) => {
    set({ busy: true, error: '', note: '' });
    const r = await api(route, body);
    take(r, note);
    if (r.ok) sound?.ui('quill', 0.7);
  };
  dialog.addEventListener('click', (e) => {
    const b = e.target.closest('button:enabled');
    if (!b) return;
    const d = b.dataset;
    if ('close' in d) return panel.close();
    if ('login' in d) return onLogin();
    if ('new' in d) return act('/new', {}, 'Party started. Give your friends the code.');
    if ('leave' in d) return act('/leave', {}, 'You left the party.');
    if (d.remove) return act('/remove', { id: d.remove }, 'Removed from the party.');
    if ('copy' in d && st.party) {
      navigator.clipboard?.writeText(st.party.code).then(() => set({ note: 'Code copied.', error: '' }), () => set({ note: `The code is ${st.party.code}.`, error: '' }));
    }
  });
  dialog.addEventListener('submit', (e) => {
    e.preventDefault();
    const code = e.target.closest('[data-join]')?.querySelector('input[name=code]')?.value.trim();
    if (!code) return set({ error: '', note: "Type in your friend's code first." });
    act('/join', { code }, 'You joined the party.');
    e.target.querySelector('input[name=code]').value = '';
  });
  dialog.addEventListener('cancel', (e) => { e.preventDefault(); panel.close(); });
  // typing a code doesn't sail the ship
  dialog.addEventListener('keydown', (e) => e.stopPropagation());
  const panel = {
    get open() { return dialog.open; },
    open() {
      shown = '';
      Object.assign(st, { note: '', error: '', busy: false, stage: sessionSecret() ? (st.party ? 'ready' : 'loading') : 'guest' });
      dialog.hidden = false;
      if (!dialog.open) dialog.showModal();
      render();
      dialog.querySelector('h2')?.focus();
      refresh();
      clearInterval(timer);
      timer = setInterval(refresh, 3000);
    },
    close() {
      clearInterval(timer);
      if (!dialog.open) return;
      dialog.close(); dialog.hidden = true;
      sound?.ui('page', 0.8);
    },
  };
  return panel;
}
