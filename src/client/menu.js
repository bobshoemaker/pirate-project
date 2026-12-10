/**
 * The home screen: pick a map (the Caribbean or one of the voyage maps), the
 * ship to sail it in and a name, then launch. Launching loads the page again
 * with the session's settings in the address, so a session can be bookmarked
 * or shared:
 *
 *   ?voyage=<map id>   a voyage map (src/sim/maps.js); ?sea=caribbean for the open world
 *   &ship=<class>      the ship to sail (src/ships.js), swapped in when she joins
 *   &debug             the debug panel in the session: change ship or map at any time
 *   &offline           sail alone in the browser even when a server is there
 *   &name=<name>       the captain's name (a new captain in the Caribbean picks a home on the opening chart instead)
 *
 * A bare address shows this menu. Anything that names a session (voyage, sea,
 * name) goes straight to it, as before.
 */
import { CLASSES, PLAYABLE, WATERS, classesIn } from '../ships.js';
import { MAPS, SIZES, CLIMATES } from '../sim/maps.js';

const SAVE = 'pirate.menu';

/** The map ids the menu offers, the Caribbean first. */
export const MENU_MAPS = ['caribbean', ...MAPS.map((m) => m.id)];

/** The address of a session. opts: { map, ship, name, debug, offline }. */
export function sessionURL({ map, ship, name, debug, offline }) {
  const q = new URLSearchParams();
  if (map && map !== 'caribbean') q.set('voyage', map);
  else q.set('sea', 'caribbean');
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
    map: MENU_MAPS.includes(saved.map) ? saved.map : 'caribbean',
    ship: PLAYABLE.includes(saved.ship) ? saved.ship : 'frigate',
    debug: saved.debug !== false,
    offline: !!saved.offline,
  };
  const name0 = localStorage.getItem('pirate.name') || '';

  const mapCard = (id) => {
    const on = id === state.map ? ' on' : '';
    if (id === 'caribbean') {
      return `<button class="map${on}" data-map="caribbean"><b>The Caribbean</b><small>The open world · tropical · every captain together</small>`
        + '<span>The shared sea you live in: ports to trade in and fight over, your own cove to build up, the Crown and the Brethren of the Coast.</span>'
        + `<em>${esc(classesIn('caribbean').map((c) => CLASSES[c].name).join(', '))}</em></button>`;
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
    const groups = Object.keys(SIZES).map((size) => {
      const maps = MAPS.filter((m) => m.size === size);
      return maps.length ? `<h3>${SIZES[size].name} voyages</h3><div class="maps">${maps.map((m) => mapCard(m.id)).join('')}</div>` : '';
    }).join('');
    el.innerHTML = `
      <div class="menu-head"><h1>Set a course</h1><span class="dim">Pick a sea and a ship, and launch</span></div>
      <div class="menu-body">
        <div class="menu-left">
          <h3>The open world</h3><div class="maps one">${mapCard('caribbean')}</div>
          ${groups}
        </div>
        <div class="menu-right">
          <label for="menuName">Your name, captain</label>
          <input id="menuName" maxlength="20" autocomplete="off" spellcheck="false" value="${esc(name0)}">
          <h3>Ship</h3>
          <div class="ships">${PLAYABLE.map(shipButton).join('')}</div>
          <div class="ship-card">
            <b>${esc(c.name)}</b> <small>${esc(c.origin)}</small>
            <div>${esc(c.blurb)}</div>
            <div class="stats"><span>Hull <i>${c.hull}</i></span><span>Crew <i>${c.crew}</i></span><span>Speed <i>${pct(c.speed)}</i></span>
              <span>Turning <i>${pct(c.turn)}</i></span><span>Hold <i>${(c.hold * 24).toLocaleString('en')}</i></span><span>Price <i>${c.value.toLocaleString('en')}</i></span></div>
            <small>Sails ${esc(c.waters.map((w) => WATERS[w].replace(/^The /, 'the ').replace(/:.*$/, '')).join(', '))}</small>
          </div>
          <label class="check"><input type="checkbox" id="menuDebug"${state.debug ? ' checked' : ''}> Debug panel: change ship and map in the session</label>
          <label class="check"><input type="checkbox" id="menuOffline"${state.offline ? ' checked' : ''}> Sail alone (offline, in this browser)</label>
          <button class="go" id="menuGo">Launch: ${esc(state.map === 'caribbean' ? 'the Caribbean' : MAPS.find((m) => m.id === state.map).name)}</button>
        </div>
      </div>`;
  };

  const launch = () => {
    const name = el.querySelector('#menuName').value.trim().slice(0, 20);
    if (name) localStorage.setItem('pirate.name', name);
    localStorage.setItem(SAVE, JSON.stringify(state));
    sound?.ui('bell', 0.8);
    // a new captain in the Caribbean first marks a home on the opening chart, which asks the name itself
    const fresh = !localStorage.getItem('pirate.token');
    location.href = sessionURL({ ...state, name: state.map === 'caribbean' && fresh ? '' : (name || 'Captain') });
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
    if (e.target.id === 'menuDebug') state.debug = e.target.checked;
    if (e.target.id === 'menuOffline') state.offline = e.target.checked;
  });
  el.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.id === 'menuName') launch(); });
  render();
  el.hidden = false;
  el.querySelector('#menuGo').focus();
  return new Promise(() => {});
}
