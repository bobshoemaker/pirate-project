/**
 * The home screen: a name, and home to your cove, where you fit out and pick
 * a voyage to put to sea on. With the debug panel ticked it also offers the
 * voyage maps to go straight to, and a ship to be swapped into on arrival.
 * Launching loads the page again with the session's settings in the address,
 * so a session can be bookmarked or shared:
 *
 *   ?home              your cove (?sea=caribbean, from when the Caribbean was open, means the same)
 *   ?voyage=<map id>   a voyage map (src/sim/maps.js)
 *   &ship=<class>      debug: the ship to sail (src/ships.js), swapped in when she joins
 *   &debug             the debug panel in the session: change ship or map at any time
 *   &offline           sail alone in the browser even when a server is there
 *   &name=<name>       the captain's name (a new captain first picks where the cove is on the opening chart instead)
 *
 * A bare address shows this menu. Anything that names a session (home, voyage,
 * sea, name) goes straight to it.
 */
import { CLASSES, PLAYABLE, WATERS, classesIn } from '../ships.js';
import { MAPS, SIZES, CLIMATES } from '../sim/maps.js';
import { accountPanel, isFreshCaptain } from './account.js';

const SAVE = 'pirate.menu';

/** Where the menu (and the debug panel) can send a captain: home first, then the voyage maps. */
export const MENU_MAPS = ['home', ...MAPS.map((m) => m.id)];

/** The address of a session. opts: { map ('home' or a voyage map id), ship, name, debug, offline }. */
export function sessionURL({ map, ship, name, debug, offline }) {
  const q = new URLSearchParams();
  if (map && MAPS.some((m) => m.id === map)) q.set('voyage', map);
  else q.set('home', '');
  if (ship) q.set('ship', ship);
  if (name) q.set('name', name);
  if (debug) q.set('debug', '');
  if (offline) q.set('offline', '');
  return location.pathname + '?' + q.toString().replace(/=(&|$)/g, '$1');
}

/** The address of the menu itself. */
export const menuURL = () => location.pathname;

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const pct = (v) => `${Math.round(v * 100)}%`;

/** Show the menu in el. Resolves never: launching loads the page again. */
export function showMenu(el, { sound } = {}) {
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(SAVE) || '{}') || {}; } catch { /* an old save */ }
  const state = {
    map: MENU_MAPS.includes(saved.map) ? saved.map : 'home',
    ship: PLAYABLE.includes(saved.ship) ? saved.ship : 'frigate',
    debug: saved.debug !== false,
    offline: !!saved.offline,
  };
  const name0 = localStorage.getItem('pirate.name') || '';
  // the account panel (src/client/account.js) is made once and kept: the menu around it is drawn again as things are picked
  const acctEl = Object.assign(document.createElement('div'), { className: 'acct' });
  accountPanel(acctEl, { sound, onCaptain: (c) => { const f = el.querySelector('#menuName'); if (f && c.name) f.value = c.name; } });

  const mapCard = (id) => {
    const on = id === state.map ? ' on' : '';
    if (id === 'home') {
      return `<button class="map${on}" data-map="home"><b>Your shipyard</b><small>Home on the Caribbean shore · safe</small>`
        + '<span>Your stash, your fleet, the traders and the shipyard. Fit out a ship, then choose a voyage to put to sea on (V). '
        + 'What you bring back out is yours; sink or run out of time and the ship and her hold are lost.</span></button>';
    }
    const m = MAPS.find((q) => q.id === id), size = SIZES[m.size];
    const ships = [...new Set(m.waters.flatMap((w) => classesIn(w)))].map((c) => CLASSES[c].name);
    return `<button class="map${on}" data-map="${m.id}"><b>${esc(m.name)}</b>`
      + `<small>${esc(m.region)} · ${CLIMATES[m.climate].name.toLowerCase()} · ${size.minutes} min · up to ${size.captains} captains</small>`
      + `<span>${esc(m.blurb)}</span><em>${esc(ships.join(', '))}</em></button>`;
  };
  const shipButton = (k) => `<button class="ship${k === state.ship ? ' on' : ''}" data-ship="${k}">${esc(CLASSES[k].name)}</button>`;

  const render = () => {
    const c = CLASSES[state.ship];
    if (!state.debug && state.map !== 'home') state.map = 'home';      // only debug goes straight to a voyage
    const groups = !state.debug ? '' : '<p class="dim">Debug: straight to a voyage, without calling at your shipyard.</p>' + Object.keys(SIZES).map((size) => {
      const maps = MAPS.filter((m) => m.size === size);
      return maps.length ? `<h3>${SIZES[size].name} voyages</h3><div class="maps">${maps.map((m) => mapCard(m.id)).join('')}</div>` : '';
    }).join('');
    el.innerHTML = `
      <div class="menu-head"><h1>Set a course</h1><span class="dim">Home to your shipyard, and from there out on a voyage</span></div>
      <div class="menu-body">
        <div class="menu-left">
          <h3>Home</h3><div class="maps one">${mapCard('home')}</div>
          ${groups}
        </div>
        <div class="menu-right">
          <label for="menuName">Your name, captain</label>
          <input id="menuName" maxlength="20" autocomplete="off" spellcheck="false" value="${esc(name0)}">
          ${state.debug ? `<h3>Ship · debug: swapped in when you arrive</h3>
          <div class="ships">${PLAYABLE.map(shipButton).join('')}</div>
          <div class="ship-card">
            <b>${esc(c.name)}</b> <small>${esc(c.origin)}</small>
            <div>${esc(c.blurb)}</div>
            <div class="stats"><span>Hull <i>${c.hull}</i></span><span>Crew <i>${c.crew}</i></span><span>Speed <i>${pct(c.speed)}</i></span>
              <span>Turning <i>${pct(c.turn)}</i></span><span>Hold <i>${(c.hold * 24).toLocaleString('en')}</i></span><span>Price <i>${c.value.toLocaleString('en')}</i></span></div>
            <small>Sails ${esc(c.waters.map((w) => WATERS[w].replace(/^The /, 'the ').replace(/:.*$/, '')).join(', '))}</small>
          </div>` : ''}
          <label class="check"><input type="checkbox" id="menuDebug"${state.debug ? ' checked' : ''}> Debug: change ship and map in the session, and go straight to a voyage</label>
          <label class="check"><input type="checkbox" id="menuOffline"${state.offline ? ' checked' : ''}> Sail alone (offline, in this browser)</label>
          <button class="go" id="menuGo">${state.map === 'home' ? 'Home to your shipyard' : 'Launch: ' + esc(MAPS.find((m) => m.id === state.map).name)}</button>
        </div>
      </div>`;
    el.querySelector('.menu-right').prepend(acctEl);
  };

  const launch = () => {
    const name = el.querySelector('#menuName').value.trim().slice(0, 20);
    if (name) localStorage.setItem('pirate.name', name);
    localStorage.setItem(SAVE, JSON.stringify(state));
    sound?.ui('bell', 0.8);
    // a new captain first marks where the cove is on the opening chart, which asks the name itself
    const fresh = isFreshCaptain();
    location.href = sessionURL({ ...state, ship: state.debug ? state.ship : null, name: state.map === 'home' && fresh ? '' : (name || 'Captain') });
  };

  el.addEventListener('click', (e) => {
    const m = e.target.closest('[data-map]'), s = e.target.closest('[data-ship]');
    if (m) { state.map = m.dataset.map; sound?.ui('quill', 0.7); }
    else if (s) { state.ship = s.dataset.ship; sound?.ui('page', 0.6); }
    else if (e.target.id === 'menuGo') return launch();
    else return;
    const name = el.querySelector('#menuName').value;
    render();
    el.querySelector('#menuName').value = name;
  });
  el.addEventListener('dblclick', (e) => { if (e.target.closest('[data-map]')) launch(); });
  el.addEventListener('change', (e) => {
    if (e.target.id === 'menuOffline') state.offline = e.target.checked;
    if (e.target.id !== 'menuDebug') return;
    state.debug = e.target.checked;
    const name = el.querySelector('#menuName').value;
    render();                                   // the voyages and ships come and go with it
    el.querySelector('#menuName').value = name;
  });
  el.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.id === 'menuName') launch(); });
  render();
  el.hidden = false;
  el.querySelector('#menuGo').focus();
  return new Promise(() => {});
}
