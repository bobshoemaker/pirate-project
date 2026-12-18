/**
 * The captain's account, in the menu (src/client/menu.js): sign up or log in with a code sent by email, and the
 * account's own page: log out, log out everywhere, delete. The server's side is server/accounts.js; the routes are
 * listed in server/server.js (accountRoute).
 *
 * The browser keeps, in local storage:
 *   pirate.session      the session secret while signed in (sent with hello, and to /account as a Bearer token)
 *   pirate.email        the address signed in with, to show
 *   pirate.token        a guest's captain, as before. Signing up from it makes that captain the account's, and the
 *                       token is let go; logging in to an account made elsewhere leaves it, and logging out plays it again
 *   pirate.newCaptain   '1' while an account has no captain yet, so the opening chart lets them pick their waters
 *
 * With no server (the page served as plain files, or sailing offline) there are no accounts: the panel says so.
 */

const KEY = { session: 'pirate.session', email: 'pirate.email', token: 'pirate.token', fresh: 'pirate.newCaptain' };
const get = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const put = (k, v) => { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* private mode */ } };

/** The session secret, while signed in. */
export const sessionSecret = () => get(KEY.session);

/** Whether this browser starts a new captain, who first picks their waters on the opening chart. */
export const isFreshCaptain = () => !get(KEY.token) && (!get(KEY.session) || get(KEY.fresh) === '1');

/** Signed out by the server (the session ran out, or every browser was signed out): forget it here. */
export function forgetSession() { put(KEY.session, null); put(KEY.email, null); put(KEY.fresh, null); }

/** The server welcomed this captain aboard: a signed-in browser keeps no token (it is the account's), a guest does. */
export function welcomed(token, online) {
  if (!(online && sessionSecret())) put(KEY.token, token);
  put(KEY.fresh, null);
}

const WHY = {
  invalid: "That doesn't look right. Check the address, or ask for a new code.",
  wrong: 'That code is not right. Check the email and try again.',
  expired: 'That code has run out. Ask for a new one.',
  wait: 'A code was just sent. Wait a moment before asking for another.',
  busy: 'Too many tries. Wait a while and try again.',
  throwaway: "Throwaway email addresses can't be used for an account. Use an address you keep.",
  tooMany: 'Too many new accounts have been made from here today. Try again tomorrow, or log in to one you have.',
  mail: "The email couldn't be sent. Try again in a minute.",
  signedOut: 'You were logged out. Log in again.',
  offline: 'Accounts need the game server: they are not available here.',
};
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/** A call to the server's /account routes. Resolves to its JSON (with status), or { ok: false, error: 'offline' }. */
async function api(route, body) {
  const session = sessionSecret();
  try {
    const res = await fetch('/account' + route, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { 'content-type': 'application/json', ...(session ? { authorization: 'Bearer ' + session } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (!(res.headers.get('content-type') || '').includes('application/json')) return { ok: false, error: 'offline', status: res.status };
    return { status: res.status, ...(await res.json()) };
  } catch { return { ok: false, error: 'offline' }; }
}

/**
 * The account panel, drawn into el. onCaptain({ name }) is told the captain's name when an account brings one, so
 * the menu's name field can show it. sound: the menu's sounds.
 */
export function accountPanel(el, { onCaptain = () => {}, sound } = {}) {
  // stage: 'checking', 'guest', 'email', 'code', 'signed', 'delete', 'deleteCode', 'offline'
  const st = { stage: sessionSecret() ? 'checking' : 'guest', email: get(KEY.email) || '', error: '', note: '', busy: false, account: null };

  const render = () => {
    const err = st.error ? `<p class="acct-error" role="alert">${esc(WHY[st.error] || st.error)}</p>` : '';
    const note = st.note ? `<p class="acct-note">${esc(st.note)}</p>` : '';
    const dis = st.busy ? ' disabled' : '';
    let body = '';
    if (st.stage === 'checking') body = '<p class="dim">Checking your account…</p>';
    else if (st.stage === 'offline') body = `<p class="dim">${esc(WHY.offline)}</p>`;
    else if (st.stage === 'guest') {
      body = `<p>${get(KEY.token) ? 'You are playing as a guest: this captain lives only in this browser.' : 'Play as a guest, or keep your captain in an account.'}</p>
        <p class="dim">Save your captain to an account to play from any device. No password: we email you a code.</p>
        <button data-acct="start"${dis}>Sign up or log in</button>`;
    } else if (st.stage === 'email') {
      body = `<label for="acctEmail">Your email</label>
        <input id="acctEmail" type="email" autocomplete="email" spellcheck="false" maxlength="254" value="${esc(st.email)}">
        <div class="acct-row"><button data-acct="send"${dis}>Email me a code</button><button data-acct="cancel"${dis}>Cancel</button></div>
        ${get(KEY.token) ? '<p class="dim">A new account keeps the captain you are playing now.</p>' : ''}`;
    } else if (st.stage === 'code') {
      body = `<p>We sent a 6-digit code to <b>${esc(st.email)}</b>. It works for 10 minutes.</p>
        <label for="acctCode">Code</label>
        <input id="acctCode" inputmode="numeric" autocomplete="one-time-code" maxlength="7" placeholder="123456">
        <div class="acct-row"><button data-acct="verify"${dis}>Log in</button><button data-acct="resend"${dis}>Send again</button><button data-acct="cancel"${dis}>Other email</button></div>`;
    } else if (st.stage === 'signed' || st.stage === 'delete' || st.stage === 'deleteCode') {
      const a = st.account || {}, cap = a.captain || {};
      body = `<p>Logged in as <b>${esc(a.email || st.email)}</b></p>
        <dl class="acct-facts"><dt>Captain</dt><dd>${esc(cap.name || 'not named yet')}</dd>
        ${a.created ? `<dt>Since</dt><dd>${esc(new Date(a.created).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' }))}</dd>` : ''}
        ${a.devices ? `<dt>Devices</dt><dd>${a.devices} logged in</dd>` : ''}</dl>`;
      if (st.stage === 'signed') {
        body += `<div class="acct-row"><button data-acct="logout"${dis}>Log out</button><button data-acct="logoutAll"${dis}>Log out everywhere</button></div>
          <button class="acct-danger" data-acct="delete"${dis}>Delete account…</button>`;
      } else if (st.stage === 'delete') {
        body += `<div class="acct-warn"><p><b>Delete your account and your captain for good?</b> Your ships, gold, shipyard and everything in your stash are lost. This can't be undone.</p>
          <div class="acct-row"><button class="acct-danger" data-acct="deleteSend"${dis}>Email me a code to confirm</button><button data-acct="back"${dis}>Keep my account</button></div></div>`;
      } else {
        body += `<div class="acct-warn"><p>Enter the code we sent to <b>${esc(a.email || st.email)}</b> to delete your account for good.</p>
          <input id="acctCode" inputmode="numeric" autocomplete="one-time-code" maxlength="7" placeholder="123456">
          <div class="acct-row"><button class="acct-danger" data-acct="deleteNow"${dis}>Delete for good</button><button data-acct="back"${dis}>Keep my account</button></div></div>`;
      }
    }
    el.innerHTML = `<h3>Account</h3>${body}${err}${note}`;
    el.querySelector('#acctCode, #acctEmail')?.focus();
  };
  const set = (patch) => { Object.assign(st, { error: '', note: '' }, patch); render(); };

  /** Signed in (or still): what the server says of the account. */
  const refresh = async () => {
    const r = await api('');
    if (r.error === 'offline') return set({ stage: 'offline' });
    if (r.status === 401) { forgetSession(); return set({ stage: 'guest', error: 'signedOut' }); }
    if (!r.ok) return set({ stage: 'signed', error: r.error });
    put(KEY.email, r.email);
    set({ stage: 'signed', account: r, email: r.email });
    if (r.captain?.name) onCaptain(r.captain);
  };

  const act = async (what) => {
    // read what was typed before the panel is drawn again
    const typed = { code: el.querySelector('#acctCode')?.value || '', email: el.querySelector('#acctEmail')?.value.trim() ?? st.email };
    const code = () => typed.code;
    if (what === 'start') return set({ stage: 'email' });
    if (what === 'cancel') return set({ stage: 'email' === st.stage ? 'guest' : 'email' });
    if (what === 'back') return set({ stage: 'signed' });
    if (what === 'delete') return set({ stage: 'delete' });
    set({ busy: true });
    let r;
    if (what === 'send' || what === 'resend') {
      const email = what === 'send' ? typed.email : st.email;
      r = await api('/code', { email });
      if (r.ok) { sound?.ui('quill', 0.7); return set({ busy: false, stage: 'code', email, note: what === 'resend' ? 'A new code is on its way.' : '' }); }
      return set({ busy: false, email, error: r.error === 'wait' ? 'wait' : r.error });
    }
    if (what === 'verify') {
      r = await api('/verify', { email: st.email, code: code(), guest: get(KEY.token) || undefined });
      if (!r.ok) return set({ busy: false, error: r.error });
      put(KEY.session, r.session); put(KEY.email, r.email);
      if (r.linked) put(KEY.token, null);                 // the guest's captain is the account's now
      put(KEY.fresh, r.captain?.fresh ? '1' : null);
      if (r.captain?.name) { put('pirate.name', r.captain.name); onCaptain(r.captain); }
      if (r.captain?.origin) { put('pirate.origin', r.captain.origin); put('pirate.voice', r.captain.voice || ''); }
      sound?.ui('bell', 0.6);
      st.busy = false;
      await refresh();
      return set({ note: r.created ? (r.linked ? 'Account made: your captain is saved to it.' : 'Account made. Welcome aboard.') : 'Logged in.' });
    }
    if (what === 'logout' || what === 'logoutAll') {
      r = await api(what === 'logout' ? '/logout' : '/logout-all', {});
      forgetSession();
      return set({ busy: false, stage: 'guest', account: null, note: what === 'logout' ? 'Logged out of this browser.' : 'Logged out on every device.' });
    }
    if (what === 'deleteSend') {
      r = await api('/delete-code', {});
      if (r.status === 401) { forgetSession(); return set({ busy: false, stage: 'guest', error: 'signedOut' }); }
      return r.ok ? set({ busy: false, stage: 'deleteCode' }) : set({ busy: false, error: r.error });
    }
    if (what === 'deleteNow') {
      r = await api('/delete', { code: code() });
      if (!r.ok) return set({ busy: false, error: r.status === 401 && r.error === 'signedOut' ? 'signedOut' : r.error });
      forgetSession(); put(KEY.token, null); put('pirate.name', null);
      return set({ busy: false, stage: 'guest', account: null, note: 'Your account and captain are deleted.' });
    }
    set({ busy: false });
  };

  el.addEventListener('click', (e) => {
    const b = e.target.closest('[data-acct]');
    if (b && !b.disabled) act(b.dataset.acct);
  });
  el.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    e.stopPropagation();
    if (e.target.id === 'acctEmail') act('send');
    else if (e.target.id === 'acctCode') act(st.stage === 'deleteCode' ? 'deleteNow' : 'verify');
  });
  render();
  if (st.stage === 'checking') refresh();
  else api('').then((r) => { if (r.error === 'offline' && st.stage === 'guest') set({ stage: 'offline' }); });
  return { refresh };
}
