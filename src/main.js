/**
 * The game in the browser: input, the connection to the shared world, and
 * drawing it.
 *
 * The server decides everything that happens (src/sim/world.js). To keep the
 * helm feeling instant, the browser also sails its own ship ahead of the
 * server's word with the same code, and quietly corrects itself whenever
 * the server's word arrives (prediction and reconciliation). Every other
 * ship is drawn a little in the past, smoothly between two snapshots the
 * server has already sent (interpolation).
 *
 * With ?voyage=<map id> (src/sim/maps.js) the same game sails one of the
 * voyage maps instead (src/sim/voyage.js): its own chart, forts and villages
 * ashore, ways out on the edge, and the clock running. Captains pick one at their cove (V);
 * the Caribbean itself is only home now, with no sailing on it (?home, or the old ?sea=caribbean).
 */
import { LOOT_SPEED, weight, SEARCH_TIME, ammoLeft, goldIn } from './sim/inventory.js';
import { mountVoyageMap, chartVignette } from './client/voyagemap.js';
import { ShipView as ShipPortrait } from './client/shipview.js';
import { departureReview, manifestFor, voyageDetails } from './client/departure.js';
import { partyPanel, PARTY_COLOR } from './client/party.js';
import { Inventory } from './client/inventory.js';
import { QuickBar, QUICK_SLOTS } from './client/quickbar.js';
import manifest from '../assets/manifest.js';
import polys from '../assets/chart.js';
import { Renderer, DiscBatch, BoxBatch, SprayBatch, SQUASH } from './renderer.js';
import { AMMO, AMMO_ORDER } from './damage.js';
import { aimAt, launch, chaseAim, chaseLaunch, CHASE_RELOAD, SWIVEL_RANGE, mortarAim, mortarLaunch, MORTAR_RELOAD, MORTAR_SCATTER, BOMB_SLOP, BOMB_R } from './sim/guns.js';
import { keepClear } from './sim/collide.js';
import { Chart, CELL, project, unproject } from './sim/chart.js';
import { MAPS, MAP_BY_ID, CLIMATES, SITE_KINDS, mapFrame } from './sim/maps.js';
import { layout, EXIT_RADIUS, EXIT_TIME, LAND_RANGE, LAND_SPEED } from './sim/voyage.js';
import { Ship, DT, windAt, pointOfSail, SCOPE, clamp, wrap } from './sim/ship.js';
import { placePorts, placeCays, REGIONS } from './sim/places.js';
import { FACTIONS, portOwner, welcome, friendly } from './sim/factions.js';
import { decodeSnapshot, VIEW } from './sim/protocol.js';
import { sightRays } from './sim/sight.js';
import { fogAt, sightRange } from './sim/weather.js';
import { connect } from './client/net.js';
import * as fx from './client/fx.js';
import { SeaLife } from './client/sealife.js';
import { ShipView, applyRemote } from './client/view.js';
import { fitLook } from './client/fitlook.js';
import { MapView } from './client/map.js';
import { Raids } from './client/raid.js';
import { Crowd, makeLook, dressed } from './client/men.js';
import { drawnCoast, groundHeight } from './client/coast.js';
import { siteLayout, hamletLayout, wanted } from './client/sites.js';
import { placeHamlets, Flotsam, pickPoi, describePoi, poiCard } from './client/poi.js';
import { shipCard } from './client/shipcard.js';
import { MARKETS, PATCH_SECS, TRIBE, salePrice, buyPrice } from './sim/settlements.js';
import { WRECK_REACH, WRECK_SPEED } from './sim/salvage.js';
import { ITEMS, debugItems, iconFor } from './sim/inventory.js';
import { Opening } from './client/opening.js';
import { askOrigin } from './client/hail.js';
import { ORIGINS, origin as originOf, voiceOf } from './sim/origins.js';
import { captainKey } from './client/audio.js';
import { showMenu, sessionURL, menuURL, MENU_MAPS } from './client/menu.js';
import { sessionSecret, isFreshCaptain, welcomed, forgetSession } from './client/account.js';
import { CLASSES, allowedAmmo } from './ships.js';
import { boardHull, BOARD_GAP, UNREST_WARN } from './sim/boarding.js';
import { Shipyard } from './shipyard.js';
import { Yard } from './client/yard.js';
import { sidePanel, recordCard, badgeText, sideTitle } from './client/sides.js';
import { SeaCoves } from './client/coves.js';
import { MARK } from './sim/hideout.js';
import { shipReport, bearing, pointName, miles } from './client/hud.js';
import { Compass, WindVane, windFoul, parchmentURL } from './client/hudart.js';
import { ShipPlan } from './client/shipplan.js';
import { gaugeURL, ringURL, sheetURL, brassURL, sealURL, pennyURL } from './client/gilt.js';
import { CONDITION_ICONS, SHOT_ICONS, ANCHOR_ICON } from './client/pixicons.js';
import { statusesOf, showStatuses, StatusTip, RING_SMALL } from './client/status.js';
import { Soundscape } from './client/soundscape.js';
import { useSaber } from './client/saber.js';

useSaber();            // the mouse pointer is a cutlass

const SUN = (() => { const l = Math.hypot(-0.92, -0.25); return { x: -0.92 / l, y: -0.25 / l }; })();   // horizontal direction towards the sun
const ZOOM_MAX = 12;                     // screen pixels per art pixel at the closest; the farthest is 2 (1 for the debug free camera)
const INTERP = 0.15;                     // seconds in the past other ships are drawn
const params = new URLSearchParams(location.search);
const VOYAGE = MAP_BY_ID[params.get('voyage')] || null;    // the voyage map this page sails, if any
const DEBUG = params.has('debug');                          // a session launched with the debug panel (src/client/menu.js)
// a bare address shows the home menu; anything naming a session goes straight to it
const MENU = !VOYAGE && !['home', 'sea', 'name', 'at', 'region', 'voyage'].some((k) => params.has(k));

const $ = (id) => document.getElementById(id);
// No browser menu on a right-click anywhere in the page (the sea, the panels, the inventory, the menu screens,
// text boxes too): the right button is the game's, for its own actions (the inventory's turns an item).
document.addEventListener('contextmenu', (e) => e.preventDefault());
const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const canvas = $('game');
const hud = {
  sails: $('sails'), pips: [...document.querySelectorAll('#pips i')], speed: $('speed'), msg: $('msg'),
  anchor: $('anchor'), guns: $('guns'), log: $('log'), logList: $('logList'), ammo: $('ammo'), anchors: $('anchors'), toast: $('toast'),
  rows: Object.fromEntries([...document.querySelectorAll('#damage .row')].map((el) => [el.dataset.row, el])),
  shipState: $('shipState'), deck: $('deck'), deckLabel: $('deckLabel'), dgChase: $('dgChase'), dgSwivel: $('dgSwivel'), dgMortar: $('dgMortar'), mortarBar: $('mortarBar'), chaseBar: $('chaseBar'), shipPlan: $('shipPlan'), reloadPort: $('reloadPort'), reloadStbd: $('reloadStbd'), advice: $('advice'),
  compass: $('compass'), windVane: $('windVane'), voyTime: $('voyTime'), engaged: $('engaged'), homeMark: $('homeMark'),
  latlon: $('latlon'), labels: $('labels'), who: $('who'), fac: $('fac'), gold: $('gold'), purseGold: $('purseGold'),
  cargo: $('cargo'), stores: $('stores'), outlaw: $('outlaw'), harbour: $('harbour'), board: $('board'), name: $('name'), sail: $('sail'),
  net: $('net'), map: $('map'), shipName: $('shipName'),
};

// ---------------------------------------------------------------------------
// Input: the helm is read every step; orders (fire, anchor...) are queued and
// go to the server with the next step's input.
// ---------------------------------------------------------------------------
const held = new Set();
// The zoom glides: the wheel moves zoomTo, and zoom follows it smoothly. Both are powers of two
// against the scale that suits the screen, so a notch zooms by the same share wherever you are.
let zoom = 0, zoomTo = 0;
let seaZoom = null;            // the zoom she left the sea at, while she is at home (the yard has its own)
let pixScale = 4;                       // the renderer's scale this frame
// debug: a free camera, off the ship, to look over the land and sea. WASD / arrows
// (Shift for faster) or a drag pan it, Q / E turn it, the wheel zooms further out than usual
let freeCam = false;
const panKeys = new Set();
const PAN_KEYS = { KeyW: [0, -1], ArrowUp: [0, -1], KeyS: [0, 1], ArrowDown: [0, 1], KeyA: [-1, 0], ArrowLeft: [-1, 0], KeyD: [1, 0], ArrowRight: [1, 0] };
let waterDetail = 14;                   // wave octaves for the water; drops if the frame rate suffers
let waterRes = 1;                       // the water's resolution against the canvas's: halved if the machine still can't keep up
let waterField = null;                  // the wave field's texels per art px (null: the renderer's own choice, 0: none)
let landDouble = true;                  // the land at the ships' double density; shed before the water's resolution
let wantSail = 0;
let wantAmmo = 'round';
function selectAmmo(kind) {
  if (allowedAmmo(me?.loadout.battery).includes(kind)) loadAmmo(kind);
  else toast('These guns cannot use ' + AMMO[kind].name.toLowerCase());
}
/** Choose the shot to load: a loaded broadside is drawn for it (Ship.loadShot), unless she has a powder hoist. */
function loadAmmo(kind) {
  if (me && kind !== wantAmmo && !me.stats.hoist && (me.reloadPort <= 0 || me.reloadStbd <= 0)) toast(`Drawing the loaded guns to load ${AMMO[kind].name.toLowerCase()}`);
  wantAmmo = kind;
}
const orders = [];
let map = null;
let shipyard = null;                    // the refit screen (Y), in port or at your cove
let inside = null;                      // at home, in her shipyard (src/client/yard.js)
let seaCoves = null;                    // the coves seen from the sea (src/client/coves.js)
const sound = new Soundscape();         // what it all sounds like (src/client/soundscape.js)

const actions = {
  sailUp: () => { wantSail = Math.min(2, wantSail + 1); },
  sailDown: () => { wantSail = Math.max(0, wantSail - 1); },
  fire: () => orders.push({ act: 'fire' }),
  anchor: () => orders.push({ act: 'anchor' }),
  anchorTurn: () => orders.push({ act: 'turn', dir: (held.has('right') ? 1 : 0) - (held.has('left') ? 1 : 0) || 1 }),
  ammo: () => { const types = allowedAmmo(me?.loadout.battery); loadAmmo(types[(types.indexOf(wantAmmo) + 1) % types.length]); },
  map: () => { if (map) { map.toggle(); sound.ui('paper', 0.8); } },
  chase: () => orders.push({ act: 'chase', ...(pointerEnd() ? { end: pointerEnd() } : {}) }),
  jettison: () => orders.push({ act: 'jettison' }),
  yard: () => toggleShipyard(),
  spawnEnemy: () => net?.send({ t: 'cmd', c: 'spawnEnemy' }),   // debug
  windAstern: () => net?.send({ t: 'cmd', c: 'debugWind' }),   // debug: the wind round to where she's heading
  debugWreck: () => net?.send({ t: 'cmd', c: 'debugWreck' }),     // debug: a sunk ship's cargo adrift alongside
  debugAssort: () => net?.send({ t: 'cmd', c: 'debugAssortment' }),   // debug: a random mix of items into the hold
  debugFog: () => net?.send({ t: 'cmd', c: 'debugFog' }),
  debugContracts: () => net?.send({ t: 'cmd', c: 'debugContracts' }),   // debug: every open contract done, to claim         // debug: fog in for two minutes, or clear it
  goHome: () => { goingHome = performance.now(); net?.send({ t: 'cmd', c: 'debugHome' }); },   // debug: the voyage over, straight home to the cove
  freeCam: () => setFreeCam(!freeCam),                            // debug
  ashore: () => {
    if (VOYAGE) { net?.send({ t: 'cmd', c: 'land' }); return; }     // on a voyage, H puts a landing party ashore
    if (profile?.base && profile.atBase === profile.base.id) net?.send({ t: 'cmd', c: 'enter' });
  },
  voyages: () => toggleVoyages(),
  board: () => net?.send({ t: 'cmd', c: 'board' }),               // board a crippled ship alongside, or call the boarders back
  debugPanel: () => toggleDebugPanel(),                           // debug, in a session launched with &debug
  keys: () => setKeysMin(!document.getElementById('keys').classList.contains('min')),
  log: () => setLogMin(!hud.log.classList.contains('min')),
  debugBox: () => setDebugOpen(document.getElementById('debugBox').classList.contains('min')),
  mute: () => { const m = sound.toggleMute(); muteButton(); toast(m ? 'Sound off (N)' : 'Sound on (N)'); },
  // the quick bar's sockets, keys 1 to 6 (src/client/quickbar.js)
  ...Object.fromEntries(Array.from({ length: QUICK_SLOTS }, (_, i) => ['quick' + (i + 1), () => quick?.use(i)])),
};
function muteButton() { const b = document.getElementById('mute'); if (b) b.textContent = sound.muted ? 'Sound: off' : 'Sound: on'; }
const KEYMAP = { KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right', KeyQ: 'camLeft', KeyE: 'camRight', ShiftLeft: 'fast', ShiftRight: 'fast' };
const KEYACT = { KeyW: 'sailUp', ArrowUp: 'sailUp', KeyS: 'sailDown', ArrowDown: 'sailDown', KeyF: 'anchor',
  KeyR: 'anchorTurn', KeyC: 'ammo', ...Object.fromEntries(Array.from({ length: QUICK_SLOTS }, (_, i) => ['Digit' + (i + 1), 'quick' + (i + 1)])), KeyM: 'map', KeyX: 'chase', KeyY: 'yard', KeyH: 'ashore', KeyV: 'voyages', ...(DEBUG ? { KeyK: 'spawnEnemy', KeyG: 'freeCam', KeyB: 'debugPanel' } : {}), KeyJ: 'jettison', KeyT: 'board', KeyL: 'log', Slash: 'keys' };

/** Folds the list of controls down to its heading, or opens it again; remembered between visits. */
function setKeysMin(min) {
  document.getElementById('keys').classList.toggle('min', min);
  const b = document.getElementById('keysToggle');
  b.setAttribute('aria-expanded', String(!min));
  b.textContent = min ? 'All controls ▸ (/)' : 'Hide controls ▾ (/)';
  const list = $('keys');
  list.scrollTop = 0;
  if (!min && list.scrollHeight > list.clientHeight) b.textContent += ' · Scroll for more';
  try { localStorage.setItem('pirate.keysMin', min ? '1' : ''); } catch {}
}
try { setKeysMin(localStorage.getItem('pirate.keysMin') !== ''); } catch { setKeysMin(true); }
/** Opens the debug tools under the ship's panel, or folds them to their heading; remembered between visits. */
function setDebugOpen(open) {
  document.getElementById('debugBox').classList.toggle('min', !open);
  const b = document.getElementById('debugToggle');
  b.setAttribute('aria-expanded', String(open));
  b.textContent = open ? 'DEBUG ▾' : 'DEBUG ▸';
  try { localStorage.setItem('pirate.debugOpen', open ? '1' : ''); } catch {}
}
try { if (localStorage.getItem('pirate.debugOpen')) setDebugOpen(true); } catch {}

// Laying the guns: hold Space and the broadside on the side the pointer is off is
// trained on it, with the balls' path drawn; let go and that side fires. Without a
// mouse (or the touch button) Space fires both sides square out, as it used to.
let mouse = null;                       // where the mouse pointer last was, client px
let mouseOnSea = false;                 // and whether it is over the sea, not the HUD
let aiming = false;
let toWorld = null;                     // client px to the sea's surface in art px (set once the renderer exists)
function startAim() {
  if (!me || me.sinking) return;
  if (mouse && toWorld) { aiming = true; canvas.style.cursor = 'crosshair'; } else actions.fire();
}
function stopAim(fire) {
  if (!aiming) return;
  aiming = false; canvas.style.cursor = '';
  const aim = fire && currentAim();
  if (aim) orders.push({ act: 'fire', aim });
}
/** The mortar (a fitting): hold Z to lay it on the pointer, let go to fire, Esc to think better of it. */
let mortaring = false;
function startMortar() {
  if (!me || me.sinking) return;
  if (!me.stats.mortar) return toast('No mortar fitted (the shipwright can fit one)');
  if (mouse && toWorld) { mortaring = true; canvas.style.cursor = 'crosshair'; }
}
function stopMortar(fire) {
  if (!mortaring) return;
  mortaring = false; canvas.style.cursor = '';
  const at = fire && mortarTarget();
  if (at) orders.push({ act: 'mortar', aim: { x: Math.round(at.x * 10) / 10, y: Math.round(at.y * 10) / 10 } });
}
/** Where the mortar is laid, the pointer brought within its reach: { x, y, d }, or null. */
function mortarTarget() {
  if (!me || !mouse || !toWorld) return null;
  const [x, y] = toWorld(mouse.x, mouse.y);
  return mortarAim(me, x, y);
}
/**
 * The aim the guns would take on the pointer now, or null: a chase gun's, with the pointer within their narrow arc of
 * ahead or astern (and chase guns fitted), else the broadside on the side it is off, trained as far round as it goes.
 */
function currentAim() {
  if (!me || !mouse || !toWorld) return null;
  const [x, y] = toWorld(mouse.x, mouse.y);
  return (me.stats.chasers && chaseAim(me, AMMO[chaseShot()], x, y)) || aimAt(me, AMMO[wantAmmo], x, y);
}
/** The chase guns fire whatever shot the broadside has loaded: round, chain or grape. */
const chaseShot = () => wantAmmo;
/** Which end of her the pointer is nearer, ahead (+1) or astern (-1), for X; 0 without a pointer. */
function pointerEnd() {
  if (!me || !mouse || !toWorld) return 0;
  const [x, y] = toWorld(mouse.x, mouse.y);
  return (x - me.x) * Math.cos(me.heading) + (y - me.y) * Math.sin(me.heading) >= 0 ? 1 : -1;
}

function setFreeCam(on) {
  if (inside?.active) on = false;         // ashore the camera is free already
  freeCam = on;
  panKeys.clear();
  if (on) { held.delete('left'); held.delete('right'); }
  const b = document.getElementById('freeCam');
  b.classList.toggle('on', on);
  b.textContent = on ? 'Debug: free camera ON' : 'Debug: free camera';
  hudState = '';
}

window.addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey || e.target instanceof HTMLInputElement) return;
  if (document.querySelector('dialog[open]')) {
    if ($('voyages').open && !e.repeat && (e.code === 'KeyV' || e.code === 'KeyI')) {
      e.preventDefault();
      toggleVoyages();
      if (e.code === 'KeyI') openInventory('stash');
    }
    return;
  }
  if (e.target.closest?.('#keys') && ['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End'].includes(e.code)) return;
  if (e.code === 'KeyN' && !e.repeat) { actions.mute(); e.preventDefault(); return; }   // sound on or off, wherever we are
  if (e.code === 'KeyI' && !e.repeat) { held.clear(); inventory?.toggle(); e.preventDefault(); return; }
  if (inventory?.open) { if (e.code === 'Escape') inventory.toggle(); return; }
  if (shipyard?.open) {                   // the shipyard has the keyboard while it is open
    if (e.code === 'Escape' || e.code === 'KeyY') { shipyard.close(); e.preventDefault(); }
    return;
  }
  if (e.code === 'Enter' && e.target.closest?.('button, summary')) return;
  if (e.code === 'Space' && e.target.closest?.('button:not(#inventory-toggle), summary')) return;
  if (map?.open && e.code === 'Escape') { actions.map(); e.preventDefault(); return; }   // Esc closes the chart, at sea or ashore
  if (!document.getElementById('debugPanel').hidden && (e.code === 'Escape' || e.code === 'KeyB')) { toggleDebugPanel(); e.preventDefault(); return; }
  // at the cove too, B opens the debug panel (for the storehouse's equipment), in a debug session
  if (inside?.active && DEBUG && e.code === 'KeyB' && !e.repeat) { toggleDebugPanel(); e.preventDefault(); return; }
  if (inside?.active) { if (inside.keyDown(e, actions)) e.preventDefault(); return; }
  if (e.code === 'Space') { if (!e.repeat) startAim(); e.preventDefault(); return; }
  if (e.code === 'Escape' && aiming) { stopAim(false); e.preventDefault(); return; }
  if (e.code === 'KeyZ') { if (!e.repeat) startMortar(); e.preventDefault(); return; }
  if (e.code === 'Escape' && mortaring) { stopMortar(false); e.preventDefault(); return; }
  // a ship or a place picked: X or Esc puts her card away. (X is the chase guns' key again once it is gone.)
  if (pin && (e.code === 'KeyX' || e.code === 'Escape')) {
    if (!e.repeat) { pin = null; confirmScuttle = null; sound.ui('page', 0.5); }
    e.preventDefault(); return;
  }
  if (freeCam) {                          // the pan keys move the camera, not the ship
    if (PAN_KEYS[e.code]) { panKeys.add(e.code); e.preventDefault(); return; }
    if (e.code === 'Escape') { setFreeCam(false); e.preventDefault(); return; }
  }
  if (KEYMAP[e.code]) { held.add(KEYMAP[e.code]); e.preventDefault(); }
  if (KEYACT[e.code]) { if (!e.repeat) actions[KEYACT[e.code]](); e.preventDefault(); }
});
window.addEventListener('keyup', (e) => {
  if (KEYMAP[e.code]) held.delete(KEYMAP[e.code]);
  if (e.code === 'Space') stopAim(!inventory?.open && !voyagePicker.open);
  if (e.code === 'KeyZ') stopMortar(!inventory?.open && !voyagePicker.open);
  panKeys.delete(e.code); inside?.keyUp(e);
});
window.addEventListener('blur', () => { held.clear(); panKeys.clear(); inside?.keys.clear(); stopAim(false); stopMortar(false); });
// The wheel zooms smoothly: a notch of a mouse wheel is about a fifth closer or farther, a
// trackpad's stream of small scrolls zooms as finely as the fingers move, and a pinch (which
// the browser sends as a wheel with Ctrl held) zooms with the fingers too.
canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  let px = e.deltaY * (e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 600 : 1);
  if (e.ctrlKey) px *= 4;                                  // a pinch sends small steps
  zoomTo -= clamp(px, -300, 300) * 0.0025;
}, { passive: false });
/** The zoom's limits for this screen, as powers of two against the scale that suits it. */
function zoomRange(want) {
  return [Math.log2((freeCam ? 1 : Math.max(2, want * 0.5)) / want), Math.log2(ZOOM_MAX / want)];
}

// drag anywhere to swing the camera; at home in the yard a click opens the place it is on
let drag = null;
canvas.addEventListener('pointerdown', (e) => {
  // at sea only the left button drags the camera round; a right (or middle) click does nothing
  if (!inside?.active && e.pointerType === 'mouse' && e.button !== 0) return;
  // (a home scene may take the press for its own, as when something is in hand: the yard never does)
  drag = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: 0, button: e.button, turn: !!(inside?.active && e.button === 0 && inside.pressDown(e.clientX, e.clientY, cam)) };
  canvas.setPointerCapture(e.pointerId);
});
canvas.addEventListener('pointermove', (e) => {
  if (inside) inside.hover = { x: e.clientX, y: e.clientY };
  if (e.pointerType === 'mouse') mouse = { x: e.clientX, y: e.clientY };
  mouseOnSea = e.pointerType === 'mouse';
  if (!drag || drag.id !== e.pointerId) return;
  // the button came up somewhere we never heard of it (a menu, another window): the drag is over
  if (e.pointerType === 'mouse' && e.buttons === 0) { endDrag(e); return; }
  const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
  drag.moved += Math.abs(dx) + Math.abs(dy);
  if (drag.turn) { inside.pressMove(e.clientX, e.clientY, cam, e.shiftKey); return; }
  if (inside?.active && drag.button !== 0) cam.angle -= dx * 0.006;   // ashore, a right (or middle) drag swings the camera as at sea
  else if (inside?.active) { if (drag.moved > 4) inside.drag(dx, dy, cam); }
  else if (freeCam) {
    const k = Math.min(window.devicePixelRatio || 1, 2) / pixScale, u = -dx * k, v = -dy * k / SQUASH;
    cam.x += u * cam.cos - v * cam.sin; cam.y += u * cam.sin + v * cam.cos;
  }
  else if (Math.abs(dx) > 0) cam.angle -= dx * 0.006;
  drag.x = e.clientX; drag.y = e.clientY;
});
function endDrag(e) {
  if (!drag || drag.id !== e.pointerId) return;
  if (drag.turn) { if (e.type === 'pointerup') inside.pressUp(); else inside.pressCancel(); }
  else if (e.type === 'pointerup' && drag.moved <= 4 && drag.button === 0 && inside?.active) inside.click(e.clientX, e.clientY, cam);
  // at sea, a click on floating cargo within reach starts searching it (the server checks she is close and hove to); once searched, it opens the ledger
  else if (e.type === 'pointerup' && drag.moved <= 4 && drag.button === 0 && !inside?.active && hovered?.kind === 'crate' && profile?.nearbyLoot?.some((l) => l.id === hovered.ref.id)) {
    const loot = profile.nearbyLoot.find((l) => l.id === hovered.ref.id);
    if (loot.searched) { if (!inventory?.open) sound.loot.open(); inventory?.showLoot(loot.id); } else { net?.send({ t: 'cmd', c: 'search', id: hovered.ref.id }); sound.ui('click'); }
  }
  // at sea, a click on any ship, or on a place, wreck or the like, brings up its card (drawBoard); a click anywhere
  // else puts it away. Cargo is searched or opened by its click (above), and its hover card says what is in it.
  if (e.type === 'pointerup' && drag.moved <= 4 && drag.button === 0 && !inside?.active) {
    pin = shipHover != null ? { ship: shipHover } : hovered && hovered.kind !== 'crate' ? { poi: hovered } : null;
    confirmScuttle = null;
  }
  drag = null;
}
canvas.addEventListener('pointerup', endDrag);
canvas.addEventListener('pointerleave', () => { mouseOnSea = false; if (inside) inside.hover = null; });
canvas.addEventListener('pointercancel', endDrag);
canvas.addEventListener('lostpointercapture', endDrag);

for (const b of document.querySelectorAll('[data-hold]')) {
  const name = b.dataset.hold;
  const on = (e) => { e.preventDefault(); held.add(name); };
  const off = () => held.delete(name);
  b.addEventListener('pointerdown', on);
  b.addEventListener('pointerup', off);
  b.addEventListener('pointerleave', off);
  b.addEventListener('pointercancel', off);
}
for (const b of document.querySelectorAll('[data-tap]')) {
  b.addEventListener('pointerdown', (e) => { e.preventDefault(); actions[b.dataset.tap](); });
  b.addEventListener('click', (e) => { if (!e.detail) actions[b.dataset.tap](); });
}

// ---------------------------------------------------------------------------
// The world as this browser knows it
// ---------------------------------------------------------------------------
const cam = { x: 0, y: 0, angle: 0, spin: 0, cos: 1, sin: 0 };
let tex = null;                         // textures by manifest name
let deckMen = null;                     // the figures' textures, for the ships' companies on deck (set at boot: theCrowd)
let loadTex = null;                     // loads one more of them (set once the renderer exists)
const fitsAsked = new Set();            // the fittings' stacks, loaded the first time our ship shows one
const images = {};                      // the cove buildings' slice strips, as loaded
let chart, ports, cays, net = null;
let signedOut = false;          // the server logged this account out (src/client/account.js): say so, not that the line dropped
let toLL = unproject;                   // world point to longitude and latitude: the Caribbean's, or the voyage map's
// on a voyage: its sites and ways out, as the server keeps them (sites by id), and how it ended for us
const voyage = { sites: [], edges: [], byId: new Map(), done: null, hamlets: [], treasure: null, weather: [] };
const flotsam = new Flotsam();          // its wrecks and castaways (src/client/poi.js)
let raids = null;                       // landing parties ashore, as we see them (src/client/raid.js)
const bases = new Map();        // every captain's cove, as everyone may know it
let shipId = 0;                         // our ship's id on the server
let me = null, meView = null;           // our ship, as predicted here, and how she looks
let inventory = null;
let quick = null;                       // the quick bar along the bottom: consumables on the keys 1 to 6 (src/client/quickbar.js)
let profile = null;                     // the server's word on our captain: gold, side, port...
const views = new Map();                // every ship in sight, by id, ours included
const names = new Map();                // id -> { name, player }
const snaps = [];                       // recent snapshots, oldest first
let crates = [];
/**
 * Floating cargo as sprite stacks at the ships' resolution (assets flotsam_*, tools/build_assets.py): a crate, a
 * cask, or a crate with a cask lashed to it, chosen by its id, low in the water, bobbing and slowly turning. One
 * stack kept for each, by id, as the snapshots replace the crates.
 */
const FLOTSAM = ['flotsam_crate', 'flotsam_cask', 'flotsam_crate_cask'];
/**
 * Powder kegs afloat (a consumable: World.dropKeg), as the server last told us: [id, x, y, armed, fuse seconds left].
 * Each is a little keg on end bobbing in the water (flotsam_keg) with its match sputtering: a steady glow while it
 * arms, then spitting sparks, faster as the fuse runs down.
 */
let kegs = [];
const kegStacks = new Map();
function kegStack(g, t) {
  if (!tex?.flotsam_keg) return null;
  const [id, x, y] = g;
  let s = kegStacks.get(id);
  if (!s) kegStacks.set(id, s = { tex: tex.flotsam_keg, ao: 1, foamRing: 0.3, shallows: false });
  s.x = x; s.y = y;
  s.heading = id * 2.1 + Math.sin(t * 0.2 + id) * 0.5;
  s.sunk = 1.1 - Math.sin(t * 2.3 + id) * 0.3;
  s.roll = Math.sin(t * 1.6 + id) * 0.09; s.pitch = Math.sin(t * 1.3 + id * 2) * 0.08;
  return s;
}
function drawKegs(renderer, cam, t, dt) {
  for (const g of kegs) {
    const [id, x, y, armed, left] = g, bob = Math.sin(t * 2.3 + id) * 0.3;
    if (!tex?.flotsam_keg) {     // the stacks not loaded: a dark blob for it
      const [sx, sy] = renderer.project(cam, x, y, 1 + bob);
      batches.air.add(Math.round(sx) + 0.5, Math.round(sy) + 0.5, 1.8, 1.8, 0.25, 0.17, 0.11, 1);
    }
    // the lit end of the match: it glows while the keg arms, then sputters, faster as the fuse runs down. Big enough to
    // pick out across the water. (A disc lies on a grid of art px about its own middle: 0.9 is a block of four, 1.65 a
    // round dozen.)
    const top = 4.2 + bob, rate = armed ? (left < 6 ? 22 : 12) : 5;
    const on = armed ? Math.sin(t * rate + id * 3) > -0.3 : true, hot = 0.5 + 0.5 * Math.sin(t * rate + id);
    const [sx, sy] = renderer.project(cam, x, y, top);
    if (!armed) batches.air.add(sx, sy, 0.9, 0.9, 1, 0.5 + 0.12 * hot, 0.1, 1);          // arming: a steady orange coal
    else if (on) {                                                                          // armed: a red glow with a yellow heart
      batches.air.add(sx, sy, 1.65, 1.65, 1, 0.3 + 0.12 * hot, 0.06, 1);
      batches.air.add(sx, sy, 0.9, 0.9, 1, 0.8 + 0.17 * hot, 0.25 + 0.4 * hot, 1);
    } else batches.air.add(sx, sy, 0.9, 0.9, 0.7, 0.2, 0.06, 1);                            // between sputters: a dull ember, so it is never lost
    if (armed && Math.random() < dt * (left < 6 ? 14 : 6)) {
      const a = Math.random() * Math.PI * 2, v = 6 + Math.random() * 8;
      fx.air.push({ x, y, z: top, vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: 8 + Math.random() * 10, r0: 0.6, r1: 0.25, life: 0.4, age: 0, g: 60, col: [1, 0.75, 0.3] });
    }
    if (Math.random() < dt * 1.6) fx.air.push({ x, y, z: top + 0.5, vx: wind.x * 5, vy: wind.y * 5, vz: 5, r0: 0.5, r1: 1.6, life: 1.1, age: 0, g: 0, drag: 0.8, smoke: true });
    batches.foam.add(...renderer.project(cam, x, y), 2.4, 2.4 * SQUASH, 0, 0.3 + 0.12 * Math.sin(t * 3 + id), 0, 1);
  }
}
const crateStacks = new Map();
function crateStack(c, t) {
  const tx = tex?.[FLOTSAM[c.id % FLOTSAM.length]];
  if (!tx) return null;
  let s = crateStacks.get(c.id);
  if (!s) crateStacks.set(c.id, s = { tex: tx, ao: 1, foamRing: 0.32, shallows: false, heading: c.id * 2.4 });
  const ph = c.id * 1.7;
  s.x = c.x; s.y = c.y;
  s.heading = c.id * 2.4 + Math.sin(t * 0.13 + ph) * 0.6;          // turning a little this way and that on the swell
  s.sunk = 1.7 - Math.sin(t * 2 + c.id) * 0.3;
  s.roll = Math.sin(t * 1.3 + ph) * 0.07; s.pitch = Math.sin(t * 1.1 + ph * 2) * 0.06;
  return s;
}
/**
 * The glint over loot she has yet to search: a gold coin at the crates' resolution, standing on its edge a little
 * above the crate and spinning slowly, face on, then edge on, then face on again, rising and falling with the crate.
 */
const glintStacks = new Map();
function glintStack(c, t, cam) {
  if (glintStacks.size > 64) glintStacks.clear();   // loot long gone
  let g = glintStacks.get(c.id);
  if (!g) glintStacks.set(c.id, g = { tex: tex.flotsam_coin, ao: 0, foamRing: 0, shallows: false, flash: 0.25 });
  g.x = c.x; g.y = c.y;
  g.heading = t * 2.4 + c.id;                      // a turn every two and a half seconds or so
  g.lift = 6.5 + Math.sin(t * 2 + c.id) * 0.3;     // the crate's own bob (crateStack)
  return g;
}
const queued = [];                      // events waiting for the moment they happened to be drawn
const meHist = [];                      // where the server had our ship, by time: to line up our own shots
let seq = 0;
let pending = [];                       // inputs the server hasn't confirmed yet
const sentAt = new Map();               // seq -> when it was sent, to estimate the round trip
let rtt = 0;
let clockOffset = null;                 // server time minus local time
let shake = 0;
let windShift = 0;                 // the server's turn of the wind (its debug order puts the wind astern)
const wind = windAt(0);
let predEnv = null;

const nowS = () => performance.now() / 1000;
const serverNow = () => nowS() + (clockOffset ?? 0);

/** loadout: a class name (other ships: only their class is known here) or our own full loadout. */
function makeView(loadout, id) {
  const ship = new Ship(loadout, 0, 0, 0, id);
  const view = new ShipView(ship, tex, deckMen);
  // our own ship is drawn as she is fitted; other ships' loadouts aren't known here, so they go plain
  if (typeof loadout === 'object') {
    const look = fitLook(ship.loadout);
    view.dress(look);
    for (const f of look.fits) if (!fitsAsked.has(f) && loadTex) { fitsAsked.add(f); loadTex(f).catch(() => fitsAsked.delete(f)); }
  }
  return view;
}

// ---------------------------------------------------------------------------
// Messages from the world
// ---------------------------------------------------------------------------
function onMessage(data) {
  if (typeof data !== 'string') return onSnapshot(decodeSnapshot(data));
  const msg = JSON.parse(data);
  if (msg.t === 'welcome') {
    welcomed(msg.token, net?.mode === 'online');
    shipId = msg.ship;
    windShift = msg.windShift || 0;
    for (const p of msg.ports) { const local = ports.find((q) => q.id === p.id); if (local) local.control = p.control; }
    bases.clear();
    for (const b of msg.bases || []) bases.set(b.id, b);
    map.world.routes = msg.routes || [];
    if (msg.voyage) {
      voyage.sites = msg.voyage.sites; voyage.edges = msg.voyage.edges;
      voyage.byId = new Map(voyage.sites.map((q) => [q.id, q]));
      for (const q of voyage.sites) raids?.site(q, views);
      map.world.sites = voyage.sites; map.world.edges = voyage.edges;
      flotsam.set(msg.voyage.sea, nowS());
      voyage.treasure = map.world.treasure = msg.voyage.treasure || null;
      voyage.weather = msg.voyage.weather || [];
    }
    decorAt = -1;
    clockOffset = msg.time - nowS();
    hud.msg.hidden = true;
  } else if (msg.t === 's') {
    for (const [id, name, player, bounty, title] of msg.info) names.set(id, { name, player: !!player, bounty: bounty || 0, title: title || '' });
    onMe(msg.me);
    kegs = msg.kegs || [];
    shipFx = new Map((msg.fx || []).map(([id, ...t]) => [id, t])); shipFxAt = nowS(); meAt = nowS();
    for (const ev of msg.ev) onEvent(ev);
  } else if (msg.t === 'kicked') {
    showMsg('This captain has come aboard in another window');
  } else if (msg.t === 'signedOut') {
    // the session ran out, or the account was logged out everywhere (or deleted): back to the menu to log in again
    forgetSession();
    signedOut = true;
    showMsg('You were logged out of your account. Open the menu to log in again, or play on as a guest.');
  } else if (msg.t === 'atSea') showAtSea(msg);
}

function onSnapshot(snap) {
  const sample = snap.t - nowS();
  // the server's clock: follow it smoothly, but jump after a long gap
  if (clockOffset === null || Math.abs(sample - clockOffset) > 1) clockOffset = sample;
  else clockOffset += (sample - clockOffset) * 0.05;
  const byId = new Map();
  for (const s of snap.ships) {
    byId.set(s.id, s);
    if (s.id === shipId) continue;
    let v = views.get(s.id);
    if (!v || v.ship.cls !== s.cls) {
      v = makeView(s.cls, s.id); applyRemote(v.ship, s, s, 0); views.set(s.id, v);
      v.fade = snaps.length ? 0 : 1;          // a ship coming into sight fades in out of the mist (what is there when we arrive is just there)
    }
    v.seen = snap.t;
  }
  snaps.push({ t: snap.t, ships: byId });
  while (snaps.length > 30) snaps.shift();
  crates = snap.crates;
  // a ship long out of sight that hasn't faded away yet (the fade normally sees to it: fadeViews)
  for (const [id, v] of views) if (id !== shipId && snap.t - v.seen > 6) views.delete(id);
}

/** The server's word on our own ship: take it, then replay the orders it hasn't seen yet. */
let coveSaved = null, shipAsked = false;
function onMe(m) {
  const wasSinking = profile?.ship.sinking, prevMe = profile;
  profile = m;
  if (voyagePicker.open && selectedMap && reviewKey !== loadoutKey(m)) reviewVoyage(selectedMap);
  if (map?.world) map.world.found = new Set(m.voyage?.found || []);     // the tribes' camps she has sighted: on her chart
  if (m.origin && captainKey(m.origin, m.voice) !== sound.audio.origin) sound.audio.setOrigin(m.origin, m.voice);   // chosen on another device
  // the captain marks the day they take a side, and the day the Crown names them outlaw
  sound.setSide(m.faction);
  if (prevMe && m.faction !== prevMe.faction && (m.faction === 'crown' || m.faction === 'pirate')) sound.say('vo_join', { prio: 3, sided: 1, delay: 0.6 });
  if (prevMe && m.outlaw > 0 && !(prevMe.outlaw > 0)) sound.say('vo_outlaw', { prio: 3, sided: 1, delay: 0.6 });
  sound.loot.update(prevMe, m, !!inventory?.open);      // a box searched and opened, things put down in the hold
  // a search just done: the ledger opens on what is in it, to drag into the hold
  const done = prevMe && (m.nearbyLoot || []).find((c) => c.searched && prevMe.nearbyLoot?.some((q) => q.id === c.id && !q.searched));
  if (done) inventory?.showLoot(done.id, m);
  if (inside && !!m.inside !== inside.active) {
    sound.ui('oars', 0.8);
    if (m.inside) { setFreeCam(false); inside.enter(cam, { ...bases.get(m.base?.id), ...m.base }); seaZoom = zoomTo; zoomTo = inside.zoom ?? zoomTo; } else { inside.leave(cam); wantSail = 0; if (seaZoom !== null) zoomTo = seaZoom; seaZoom = null; }
    document.body.classList.toggle('inside', !!m.inside);
    pending = []; held.clear(); harbourState = '';
  }
  if (m.base) {
    // kept as longitude and latitude, so it still holds if the chart's scale changes
    const [lon, lat] = unproject(m.base.x, m.base.y), c = JSON.stringify({ lon: +lon.toFixed(5), lat: +lat.toFixed(5) });
    if (c !== coveSaved) localStorage.setItem('pirate.cove', coveSaved = c);
  }
  const st = m.ship;
  // a session launched with &ship: swap her into it once, as soon as she's aboard
  if (!shipAsked && DEBUG && st.cls && !st.sinking) {
    shipAsked = true;
    const want = params.get('ship');
    if (want && CLASSES[want] && want !== st.cls) net?.send({ t: 'cmd', c: 'debugShip', cls: want });
  }
  if (wasSinking && !st.sinking) { wantSail = 0; pending = []; }
  if (!me || me.cls !== st.cls || JSON.stringify(me.loadout) !== JSON.stringify(st.loadout)) {
    meView = makeView(st.loadout || st.cls, st.id);
    me = meView.ship;
    me.setState(st);
    if (!allowedAmmo(me.loadout.battery).includes(wantAmmo)) wantAmmo = 'round';
    views.set(st.id, meView);
    shipId = st.id;
  }
  if (sentAt.has(m.ack)) { const r = nowS() - sentAt.get(m.ack); rtt = rtt ? rtt * 0.9 + r * 0.1 : r; }
  for (const k of sentAt.keys()) if (k <= m.ack) sentAt.delete(k);
  const bx = me.x, by = me.y, bh = me.heading;
  me.setState(st);
  if (!allowedAmmo(me.loadout.battery).includes(wantAmmo)) wantAmmo = 'round';
  pending = pending.filter((i) => i.seq > m.ack);
  if (!st.sinking && !m.inside) { const near = hullsNear(); for (const inp of pending) { applyLocal(inp); me.step(DT, predEnv, true); keepClear(me, near); } }
  meView.correct(bx - me.x, by - me.y, wrap(bh - me.heading));
  const t = snaps.length ? snaps[snaps.length - 1].t : serverNow();
  meHist.push({ t, x: st.x, y: st.y });
  while (meHist.length > 40) meHist.shift();
}

function applyLocal(inp) {
  me.helm = inp.helm;
  me.sail = inp.sail;
  if (inp.act === 'anchor') me.toggleAnchor();
  else if (inp.act === 'turn') me.anchorTurn(inp.dir);
  me.loadShot(allowedAmmo(me.loadout.battery).includes(inp.ammo) ? inp.ammo : 'round');   // as the server does: a loaded broadside is drawn
}

const LATER = new Set(['shot', 'hit', 'splash', 'fell', 'boom', 'sinking', 'volley', 'ram', 'scrape', 'board', 'boardEnd', 'rising']);
function onEvent(ev) {
  if (LATER.has(ev.t)) { queued.push(ev); return; }
  if (ev.t === 'feed' || ev.t === 'toast') sound.message(ev);
  if (ev.t === 'feed') feedPush(ev.us, ev.text, ev.big, ev.n);
  else if (ev.t === 'toast') {
    toast(ev.text);
    const pack = voyagePicker.querySelector('[data-pack]:disabled');
    if (voyagePicker.open && pack && ['Not enough cargo space', 'Not enough items', 'Unknown item'].includes(ev.text)) {
      pack.disabled = false; voyagePicker.querySelector('[data-sail]').disabled = false;
      pack.textContent = ev.text + ' · Try again';
    }
  }
  else if (ev.t === 'wind') windShift = ev.shift || 0;
  else if (ev.t === 'news') newsPush(ev.text);
  else if (ev.t === 'site') { const q = voyage.byId.get(ev.site.id); if (q) { Object.assign(q, ev.site); q.stack = null; decorAt = -1; harbourState = ''; raids?.site(q, views); } }
  else if (ev.t === 'skirmish') raids?.skirmish(ev.site, ev.lost);
  else if (ev.t === 'treasure') voyage.treasure = map.world.treasure = ev.treasure;
  else if (ev.t === 'weather') voyage.weather = ev.weather || [];
  else if (ev.t === 'edges') for (const st of ev.edges) { const e = voyage.edges.find((o) => o.id === st.id); if (e) Object.assign(e, st); }
  else if (ev.t === 'flotsam') { flotsam.set(ev, nowS()); map.world.wrecks = [...flotsam.wrecks.values()].filter((w) => flotsam.rumours.has(w.id)); harbourState = ''; }
  else if (ev.t === 'rumour') { flotsam.rumours.add(ev.wreck); map.world.wrecks = [...flotsam.wrecks.values()].filter((w) => flotsam.rumours.has(w.id)); sound.ui('quill', 0.8); }
  else if (ev.t === 'trade') sound.audio.play('crates', { x: ev.x, y: ev.y, range: 600, vol: 0.8, voices: 1 });
  else if (ev.t === 'rescue') sound.audio.play('cheer', { x: ev.x, y: ev.y, range: 500, vol: 0.7, voices: 1 });
  else if (ev.t === 'voyageEnd') voyageEnd(ev);
  else if (ev.t === 'tally') { tallyBoard = ev.board; sidesKey = ''; if (sidesPanel.open) drawSides(); }
  else if (ev.t === 'port') { const p = ports.find((q) => q.id === ev.id); if (p) p.control = ev.control; harbourState = ''; }
  else if (ev.t === 'base') {
    if (ev.gone) bases.delete(ev.id); else bases.set(ev.base.id, ev.base);
    decorAt = -1; harbourState = '';
  }
}

/** Where our ship really was at time t, against where she's drawn now: our own shots start from where she's drawn. */
function shiftFor(id, t) {
  if (id !== shipId || !meView || !meHist.length) return [0, 0];
  let a = meHist[0], b = meHist[meHist.length - 1];
  for (let i = 0; i < meHist.length - 1; i++) if (meHist[i].t <= t && meHist[i + 1].t >= t) { a = meHist[i]; b = meHist[i + 1]; break; }
  const f = b.t > a.t ? clamp((t - a.t) / (b.t - a.t), 0, 1) : 1;
  return [meView.x - (a.x + (b.x - a.x) * f), meView.y - (a.y + (b.y - a.y) * f)];
}

function playEvent(ev) {
  const v = views.get(ev.ship);
  if (ev.t === 'board' || ev.t === 'boardEnd') {
    if (ev.t === 'board') boardFx.set(ev.ship, { at: ev.at }); else boardFx.delete(ev.ship);
    const d = views.get(ev.at);
    sound.event(ev, v && d ? (v.x + d.x) / 2 : ev.x, v && d ? (v.y + d.y) / 2 : ev.y, ev.ship === shipId);
    return;
  }
  if (ev.t === 'volley') {
    const foe = views.get(ev.at);
    if (v && foe) { fx.volley(v, foe, ev.n, wind); sound.event(ev, v.x, v.y); }
    if (ev.ship === shipId && ev.kind === 'swivels') swivelFlash = performance.now() + 450;     // the HUD's swivel lamp
  } else if (ev.t === 'shot') {
    const [dx, dy] = shiftFor(ev.ship, ev.time);
    let rx = 0, ry = 0;
    if (v && ev.end) { rx = Math.cos(v.heading) * ev.end; ry = Math.sin(v.heading) * ev.end; v.flash = 1; }   // a chase gun
    else if (v) { rx = -Math.sin(v.heading) * ev.side; ry = Math.cos(v.heading) * ev.side; v.flash = 1; v.kick -= ev.side * 0.012 * (ev.recoil || 1); }
    fx.muzzle(ev, rx, ry, wind, dx, dy);
    sealife.scare(ev.x + dx, ev.y + dy);
    sound.event(ev, ev.x + dx, ev.y + dy, ev.ship === shipId);
    if (ev.ship === shipId) shake = Math.max(shake, 0.16 * (ev.recoil || 1));
  } else if (ev.t === 'keg') {
    fx.splash(ev.x, ev.y, 0.5);
    sound.event(ev, ev.x, ev.y, ev.ship === shipId);
  } else if (ev.t === 'hit') {
    fx.balls.delete(ev.id);
    const [dx, dy] = shiftFor(ev.ship, ev.time);
    const x = ev.x + dx, y = ev.y + dy;
    sound.event(ev, x, y, ev.ship === shipId);
    if (ev.k === 'hull') {
      fx.hullHit(x, y, ev.z, wind);
      if (v) { v.flash = 0.5; v.kick += (Math.random() < 0.5 ? -1 : 1) * 0.05; }
    } else if (ev.k === 'rig') fx.burst(x, y, ev.z, fx.RIG_BITS, 7, 18, wind);
    else if (ev.k === 'land') {
      // on a fort's walls it knocks out stone; anywhere else on the land, earth and sand
      const wall = ev.site && voyage?.byId.get(ev.site)?.hpMax > 0;
      fx.burst(x, y, ev.z, wall ? fx.WALL_BITS : fx.LAND_BITS, wall ? 10 : 7, 34, wind);
    }
    else if (ev.k === 'keg') {
      // a powder keg goes off at the waterline: a great column of water, fire and smoke, and the staves flung about
      const on = views.get(ev.on);
      fx.splash(x, y, 2.6);
      fx.burst(x, y, 2, [[1, 0.85, 0.35], [1, 0.55, 0.15], [1, 0.7, 0.25], [0.35, 0.25, 0.18]], 30, 70, wind);
      for (let i = 0; i < 5; i++) fx.air.push({ x: x + fx.rand(-3, 3), y: y + fx.rand(-3, 3), z: 3, vx: fx.rand(-6, 6) + wind.x * 6, vy: fx.rand(-6, 6) + wind.y * 6, vz: fx.rand(6, 14), r0: 2.5, r1: fx.rand(5, 8), life: fx.rand(1.4, 2.2), age: 0, g: 0, drag: 1.5, smoke: true });
      fx.hullHit(x, y, 3, wind);
      if (on) { on.flash = 1; on.kick += (Math.random() < 0.5 ? -1 : 1) * 0.12; }
      if (meView && Math.hypot(x - meView.x, y - meView.y) < 260) shake = Math.max(shake, ev.on === shipId ? 0.6 : 0.3);
      kegs = kegs.filter((g) => g[0] !== ev.keg); kegStacks.delete(ev.keg);
    }
    else if (ev.k === 'bomb') {
      // a mortar's bomb bursts: fire and splinters, on a deck or over the water
      const on = views.get(ev.on);
      fx.burst(x, y, Math.max(2, ev.z), [[1, 0.8, 0.3], [1, 0.5, 0.15], [1, 0.65, 0.2]], 22, 60, wind);
      if (on) { fx.hullHit(x, y, ev.z + 2, wind); on.flash = 1; on.kick += (Math.random() < 0.5 ? -1 : 1) * 0.08; }
      else for (let i = 0; i < 2; i++) fx.splash(x + fx.rand(-6, 6), y + fx.rand(-4, 4), 1.4);
      if (meView && Math.hypot(x - meView.x, y - meView.y) < 220) shake = Math.max(shake, ev.on === shipId ? 0.45 : 0.2);
    }
    else fx.splash(x, y);
  } else if (ev.t === 'ram') {
    // two hulls come together: planks fly, both ships heel away from the blow, and ours shakes the screen
    const own = ev.a === shipId || ev.b === shipId;
    fx.ram(ev.x, ev.y, ev.nx, ev.ny, ev.p, wind);
    for (const [id, dir] of [[ev.a, -1], [ev.b, 1]]) {
      const w = views.get(id);
      if (!w) continue;
      // which way she heels: the blow's push across her deck
      const across = (-Math.sin(w.heading) * ev.nx + Math.cos(w.heading) * ev.ny) * dir;
      const along = (Math.cos(w.heading) * ev.nx + Math.sin(w.heading) * ev.ny) * dir;
      w.kick += across * (0.05 + 0.3 * ev.p) * (id === ev.by ? 0.6 : 1);
      w.jolt = (w.jolt || 0) - along * (0.04 + 0.16 * ev.p);
      w.flash = Math.max(w.flash, 0.3 + 0.5 * ev.p);
    }
    if (own) shake = Math.max(shake, 0.12 + 0.6 * ev.p);
    else if (meView && Math.hypot(ev.x - meView.x, ev.y - meView.y) < 200) shake = Math.max(shake, 0.2 * ev.p);
    sound.event(ev, ev.x, ev.y, own);
  } else if (ev.t === 'rising') {
    // her prisoners rise on a prize: shots and shouting aboard her (src/sim/boarding.js)
    sound.event(ev, v ? v.x : ev.x, v ? v.y : ev.y, false);
  } else if (ev.t === 'scrape') {
    fx.scrape(ev.x, ev.y, ev.p);
    sound.event(ev, ev.x, ev.y, ev.a === shipId || ev.b === shipId);
  } else if (ev.t === 'splash') {
    fx.splash(ev.x, ev.y);
    sound.event(ev, ev.x, ev.y);
  } else if (ev.t === 'fell' && v) {
    const fx0 = Math.cos(v.heading), fy0 = Math.sin(v.heading), side = ev.side;
    const al = v.rigs.find((r) => r.part === ev.mast)?.along ?? 0;
    for (let i = 0; i < 3; i++) fx.splash(v.x + fx0 * (al + fx.rand(-6, 6)) - fy0 * side * fx.rand(14, 26), v.y + fy0 * (al + fx.rand(-6, 6)) + fx0 * side * fx.rand(14, 26));
    fx.burst(v.x + fx0 * al, v.y + fy0 * al, 14, fx.RIG_BITS.slice(0, 2), 12, 30, wind);   // torn canvas
    fx.mastFall(v.x + fx0 * al, v.y + fy0 * al, 14, -fy0 * side, fx0 * side);         // and pieces of the spars
    v.kick += side * 0.12;
    sound.event(ev, v.x, v.y, ev.ship === shipId);
  } else if (ev.t === 'boom') {
    const x = v ? v.x : ev.x, y = v ? v.y : ev.y;
    fx.burst(x, y, 8, [[1, 0.8, 0.3], [1, 0.5, 0.15], [1, 0.65, 0.2]], 40, 90, wind);   // fire
    fx.blowUp(x, y);                                                                // and her timbers, every way
    for (let i = 0; i < 4; i++) fx.splash(x + fx.rand(-25, 25), y + fx.rand(-10, 10), 1.6);
    if (meView && Math.hypot(x - meView.x, y - meView.y) < 300) shake = 0.6;
    sound.event(ev, x, y, ev.ship === shipId);
  } else if (ev.t === 'sinking') {
    const x = v ? v.x : ev.x, y = v ? v.y : ev.y;
    for (let i = 0; i < 3; i++) fx.splash(x + fx.rand(-20, 20), y + fx.rand(-8, 8), 1.3);
    sound.event(ev, x, y, ev.ship === shipId);
  }
}

// ---------------------------------------------------------------------------
// Stepping
// ---------------------------------------------------------------------------
let acc = 0;
/** The other ships as they are drawn, for keeping our predicted hull out of theirs (the server settles the blows). */
function hullsNear() {
  const out = [];
  if (!me) return out;
  for (const [id, v] of views) {
    if (id === shipId || v.lost || v.ship.gone || (v.ship.sinking && v.ship.sunk > 10)) continue;
    if (Math.abs(v.x - me.x) < 120 && Math.abs(v.y - me.y) < 120) out.push({ x: v.x, y: v.y, heading: v.heading, half: v.ship.half, info: v.ship.info });
  }
  return out;
}
function stepInputs(dt) {
  acc = Math.min(acc + dt, DT * 8);
  const out = [];
  while (acc >= DT) {
    acc -= DT;
    const o = orders.shift() || {};
    const inp = { seq: ++seq, helm: (held.has('right') ? 1 : 0) - (held.has('left') ? 1 : 0), sail: wantSail, ammo: wantAmmo, ...o };
    out.push(inp);
    pending.push(inp);
    sentAt.set(inp.seq, nowS());
    if (me && !me.sinking) {
      windAt(serverNow() + rtt / 2, predEnv.wind, windShift);
      applyLocal(inp);
      me.step(DT, predEnv, true);
      keepClear(me, hullsNear());
    }
  }
  if (pending.length > 120) pending.splice(0, pending.length - 120);
  if (out.length && net) net.send({ t: 'in', list: out });
}

function interpolate(renderT) {
  if (!snaps.length) return;
  let a = snaps[0], b = snaps[0];
  if (renderT >= snaps[snaps.length - 1].t) a = b = snaps[snaps.length - 1];
  else for (let i = 0; i < snaps.length - 1; i++) if (snaps[i].t <= renderT && snaps[i + 1].t > renderT) { a = snaps[i]; b = snaps[i + 1]; break; }
  const f = b.t > a.t ? (renderT - a.t) / (b.t - a.t) : 0;
  for (const [id, v] of views) {
    if (id === shipId) continue;
    const sa = a.ships.get(id), sb = b.ships.get(id);
    v.lost = !sa && !sb;
    if (sa && sb) applyRemote(v.ship, sa, sb, f);
    else if (sb || sa) applyRemote(v.ship, sb || sa, sb || sa, 0);
  }
}

/**
 * Ships come into sight and go out of it (src/sim/sight.js: land hides them, and the server stops sending them):
 * one coming into sight fades in out of the mist; one gone out of it sails on as she was, fading away, and goes.
 */
const FADE_IN = 0.9, FADE_OUT = 1.2;      // seconds
function fadeViews(dt) {
  for (const [id, v] of views) {
    if (id === shipId) { v.fade = 1; continue; }
    v.fade ??= 1;
    if (!v.lost) { v.fade = Math.min(1, v.fade + dt / FADE_IN); continue; }
    const s = v.ship;
    s.x += (Math.cos(s.heading) * s.speed - Math.sin(s.heading) * (s.slip || 0)) * dt;
    s.y += (Math.sin(s.heading) * s.speed + Math.cos(s.heading) * (s.slip || 0)) * dt;
    s.heading += (s.spin || 0) * dt;
    v.fade -= dt / FADE_OUT;
    if (v.fade <= 0) views.delete(id);
  }
}

let frameDt = 0;
function update(dt, t) {
  frameDt = dt;
  seaCoves?.tick();
  if (inside?.active) {
    // at home: nothing to steer; the view is the captain's to move
    inside.update(dt, cam);
    windAt(serverNow(), wind, windShift);
    fx.update(dt);
    sealife.clear();          // the yard is its own picture: nothing of the open sea comes in with us
    return;
  }
  stepInputs(dt);
  const renderT = serverNow() - INTERP;
  interpolate(renderT);
  fadeViews(dt);
  queued.sort((a, b) => a.time - b.time);
  while (queued.length && queued[0].time <= renderT) playEvent(queued.shift());
  windAt(serverNow(), wind, windShift);

  const want = (held.has('camRight') ? 1 : 0) - (held.has('camLeft') ? 1 : 0);
  cam.spin += (want * 1.5 - cam.spin) * (1 - Math.exp(-dt * 8));
  cam.angle += cam.spin * dt;
  for (const v of views.values()) v.animate(dt, t, wind);
  if (freeCam) {
    let right = 0, down = 0;
    for (const c of panKeys) { right += PAN_KEYS[c][0]; down += PAN_KEYS[c][1]; }
    // a steady speed across the screen, whatever the zoom
    const speed = 900 / pixScale * (held.has('fast') ? 4 : 1);
    const c = Math.cos(cam.angle), s = Math.sin(cam.angle);
    cam.x = clamp(cam.x + (right * c - down * s) * speed * dt, 0, chart.frame.w);
    cam.y = clamp(cam.y + (right * s + down * c) * speed * dt, 0, chart.frame.h);
  } else if (meView) { cam.x = meView.x; cam.y = meView.y; }
  const landing = profile?.voyage?.landing;
  if (raids && landing) {
    const q = voyage.sites.find((o) => o.raider === shipId);
    if (q) raids.progress(q.id, 1 - landing.left / landing.total);
  }
  raids?.update(dt, views);
  if (chart) {
    seaEnv.w = canvas.width / pixScale; seaEnv.h = canvas.height / pixScale; seaEnv.chart = chart;
    seaEnv.me = me && meView && !freeCam ? { x: meView.x, y: meView.y, heading: me.heading, speed: me.speed } : null;
    seaEnv.ships.length = 0;
    for (const v of views.values()) seaEnv.ships.push({ x: v.x, y: v.y, vx: Math.cos(v.ship.heading) * (v.ship.speed || 0), vy: Math.sin(v.ship.heading) * (v.ship.speed || 0) });
    sealife.update(dt, seaEnv);
  }
  fx.update(dt);
  shake = Math.max(0, shake - dt);
}

// The animals of the open sea (src/client/sealife.js): only ever seen, so each player has their own.
const sealife = new SeaLife(fx, (name, x, y, o) => sound.audio.play(name, { x, y, ...o }));
const seaEnv = {
  cam, wind, w: 0, h: 0, chart: null, me: null, ships: [],
  // where gulls gather: harbors, settlements, wrecks
  haunts: () => [...(ports || []), ...voyage.sites, ...flotsam.wrecks.values()],
};

// ---------------------------------------------------------------------------
// Drawing
// ---------------------------------------------------------------------------
const outlineDots = new DiscBatch(256);   // castaways the pointer rests on, for their outline
const batches = { foam: new DiscBatch(), shadows: new DiscBatch(), air: new DiscBatch(), cable: new DiscBatch(), debris: new BoxBatch(), flotsam: new BoxBatch(), spray: new SprayBatch(), smoke: new SprayBatch(), puffs: new DiscBatch(), under: new DiscBatch() };
const cablePts = [];
let decor = [], decorAt = -1, decorX = 0, decorY = 0;

/** The cays near the camera, as sprite stacks. Picked again every half second, or at once when the camera has jumped. */
function nearbyCays(t) {
  if (t - decorAt < 0.5 && Math.abs(cam.x - decorX) < 300 && Math.abs(cam.y - decorY) < 300) return decor;
  decorAt = t; decorX = cam.x; decorY = cam.y;
  decor = cays.list.filter((c) => Math.abs(c.x - cam.x) < 1400 && Math.abs(c.y - cam.y) < 1400).map((c) => c.stack ||= {
    tex: tex[c.kind], x: c.x, y: c.y, heading: c.heading, ao: c.kind.startsWith('island') ? 0 : 3,
    shallows: c.kind.startsWith('island'), foamRing: c.kind.startsWith('island') ? 0 : 0.42,
  });
  // a voyage's forts and villages
  for (const q of voyage.sites) {
    if (Math.abs(q.fx - cam.x) > 1400 || Math.abs(q.fy - cam.y) > 1400) continue;
    decor.push(...siteStacks(q));
  }
  // and the farms, hamlets and old ruins scattered over the country inland
  for (const h of voyage.hamlets) {
    if (Math.abs(h.x - cam.x) > 1400 || Math.abs(h.y - cam.y) > 1400) continue;
    decor.push(...(h.stacks ||= hamletLayout(h, siteEnv).filter((p) => tex[p.name]).map(pieceStack)));
  }
  // captains' coves: a sketch of each one's inside on the shore, its buildings round its lagoon
  for (const b of bases.values()) {
    if (Math.abs(b.x - cam.x) > 1400 || Math.abs(b.y - cam.y) > 1400) continue;
    decor.push(...seaCoves.stacks(b));
  }
  return decor;
}

/**
 * What stands at a voyage's site, as sprite stacks: a fortification in its
 * region's stone, piece by piece (ruins once its guns are silenced), or a
 * village or town of its region's houses along its streets (burned out once
 * it is sacked). src/client/sites.js lays it out, the same every time, each
 * piece at the height of the ground under it.
 */
let siteEnv = null;       // the ground a voyage's sites stand on: { ground(x, y), drawn(x, y) }
const pieceStack = (p) => ({ tex: tex[p.name], x: p.x, y: p.y, heading: p.heading, lift: p.lift, sunk: p.sunk, ground: p.floor, foot: p.foot, ao: -1, shallows: false, foamRing: 0 });
function siteStacks(q) {
  const settled = !!SITE_KINDS[q.kind]?.settled || !!SITE_KINDS[q.kind]?.native;
  const ruin = SITE_KINDS[q.kind]?.native ? false : settled ? !!q.sacked : q.hp <= 0;
  if (q.stack && q.stack.ruin === ruin && !q.stack.missing) return q.stack.list;
  const lay = siteLayout(q, siteEnv, { ruin, sacked: ruin });
  const list = lay.list.filter((p) => tex[p.name]).map(pieceStack);
  q.stack = { ruin, list, missing: list.length < lay.list.length };     // a piece still loading: asked for again next time
  if (settled) q.homes = lay.homes;
  return list;
}

/**
 * The coves nearby, nearest first, for the land shader (their shore point and
 * the way they face, and whether their mark is worked out yet) and their fields.
 * Their marks are started on here, well before they come in sight.
 */
let flatsKey = '', flatsList = [], fieldsList = [];
function coveFlats() {
  const near = [...bases.values()].filter((b) => Math.abs(b.x - cam.x) < 2600 && Math.abs(b.y - cam.y) < 2600)
    .sort((a, b) => Math.hypot(a.x - cam.x, a.y - cam.y) - Math.hypot(b.x - cam.x, b.y - cam.y)).slice(0, 8);
  seaCoves.want(near);
  near.sort((a, b) => (a.id < b.id ? -1 : 1));
  const key = near.map((b) => b.id + (seaCoves.get(b) ? '+' : '')).join();
  if (key !== flatsKey || seaCoves.changed) {
    seaCoves.changed = false;
    decorAt = -1;
    flatsKey = key;
    flatsList = near.map((b) => [b.jx, b.jy, Math.cos(b.heading), Math.sin(b.heading), seaCoves.get(b) ? 1 : 0]);
    fieldsList = near.map((b) => seaCoves.get(b)?.field || null);
  }
  return flatsList;
}
const COVE_BOX = [MARK.x0, MARK.y0, MARK.w, MARK.h];

// ---------------------------------------------------------------------------
// Boarding, as it looks: the boarder comes alongside, two gangplanks run out
// from her rail onto the other's, and her people file across them while the
// defenders crowd the far rail. The fight itself is the server's (src/sim/boarding.js);
// this only draws it. The planks are dots in the depth-tested cable batch, and
// the people are the voxel figures of a raid ashore (src/client/men.js), each a
// stack standing at the height of the plank or the deck under him, so they pass
// in front of and behind the hulls and the rigging as they should.
// ---------------------------------------------------------------------------
/** The figures of a fight, ashore or on deck: their stack textures, made as they are wanted (src/client/men.js). */
let crowd = null;
const theCrowd = (renderer) => (crowd ||= new Crowd((img, meta, nrm) => renderer.texture(img, meta, nrm), (t) => renderer.dropTexture(t)));
const boardFx = new Map();          // boarder's ship id -> { at: the boarded ship's id, t0, lashed, cast }
const PLANK = [0.66, 0.48, 0.28], PLANK_EDGE = [0.42, 0.29, 0.17];
const railAt = (ship, al) => { const r = ship.info.rail; return (r.find((q) => al >= q[0] && al < q[1]) || r[r.length - 1])[2]; };
/** Who mans a ship, to look at: the Crown's and a garrison's are soldiers, a merchantman's are her hands, the rest pirates. */
const handsOf = (ship) => (ship.faction === 'crown' || ship.faction === 'garrison' ? 'soldier' : ship.faction === 'trade' ? 'sailor' : 'pirate');
// cut a size smaller, as everyone on a deck is (src/client/deckcrew.js)
const handOf = (ship, i) => { const kind = handsOf(ship); return dressed(makeLook(kind, kind === 'soldier' ? 'musket' : kind === 'sailor' && i % 2 ? 'fork' : 'cutlass'), { small: true }); };
// a stroke of a fight, a frame at a time: on guard, up, down, through
const STROKE = [0, 0, 1, 2, 3, 0, 0, 0, 1, 2, 3, 0];
/** The planks into the cable batch, and the people as stacks for the renderer. */
function drawBoardings(renderer, t) {
  const dot = (x, y, z, c, r = 0.48) => { const [sx, sy] = renderer.project(cam, x, y, z); batches.cable.add(sx, sy, r, r, c[0], c[1], c[2], z); };
  const men = theCrowd(renderer), out = [];
  for (const [id, b] of boardFx) {
    const va = views.get(id), vd = views.get(b.at);
    b.t0 ??= t;
    if (!va || !vd || t - b.t0 > 40) { boardFx.delete(id); continue; }
    const A = va.ship, D = vd.ship;
    // nothing to draw until she is alongside: then the planks run out over half a second
    if (b.lashed === undefined) {
      if (Math.hypot(va.x - vd.x, va.y - vd.y) > A.info.beam + D.info.beam + BOARD_GAP + 5) continue;
      b.lashed = t;
    }
    // the same faces for as long as it lasts: by each plank, three going over, one on her deck, and two of hers to meet them
    b.cast ||= [0, 1].map((k) => ({ over: [0, 1, 2].map((i) => handOf(A, k * 3 + i)), aboard: handOf(A, 6 + k), hers: [0, 1].map((i) => handOf(D, k * 2 + i)) }));
    const run = Math.min(1, (t - b.lashed) / 0.5);
    const fx = Math.cos(va.heading), fy = Math.sin(va.heading), nx = -fy, ny = fx;
    const s = Math.sign((vd.x - va.x) * nx + (vd.y - va.y) * ny) || 1;
    const dfx = Math.cos(vd.heading), dfy = Math.sin(vd.heading), dnx = -dfy, dny = dfx;
    // the hands on both decks turn to it, blades out
    if (run >= 1) { va.crew?.fight(s, t); vd.crew?.fight(Math.sign((va.x - vd.x) * dnx + (va.y - vd.y) * dny) || 1, t); }
    for (const [k, along] of [[0, -0.24], [1, 0.16]]) {
      // from her rail...
      const al = along * A.half;
      const x0 = va.x + fx * al + nx * s * A.info.beam * 0.85, y0 = va.y + fy * al + ny * s * A.info.beam * 0.85;
      const z0 = railAt(A, al) + va.lift;
      // ...across to the nearest point of the other's rail
      const ald = clamp((x0 - vd.x) * dfx + (y0 - vd.y) * dfy, -D.half * 0.7, D.half * 0.7);
      const sd = Math.sign((x0 - vd.x) * dnx + (y0 - vd.y) * dny) || 1;
      const x1 = vd.x + dfx * ald + dnx * sd * D.info.beam * 0.85, y1 = vd.y + dfy * ald + dny * sd * D.info.beam * 0.85;
      const z1 = railAt(D, ald) + vd.lift;
      const L = Math.hypot(x1 - x0, y1 - y0) || 1, ux = (x1 - x0) / L, uy = (y1 - y0) / L;
      for (let u = 0; u <= L * run; u += 0.35) {
        const f = u / L, z = z0 + (z1 - z0) * f;
        dot(x0 + ux * u, y0 + uy * u, z, PLANK, 0.42);
        dot(x0 + ux * u - uy * 0.55, y0 + uy * u + ux * 0.55, z, PLANK_EDGE, 0.42);
        dot(x0 + ux * u + uy * 0.55, y0 + uy * u - ux * 0.55, z, PLANK_EDGE, 0.42);
      }
      if (run < 1) continue;
      const cast = b.cast[k], over = Math.atan2(uy, ux), since = t - b.lashed;
      // the boarders go over in a file, at a run: from her deck, up over her rail, along the plank and down onto the other's
      for (let i = 0; i < 3; i++) {
        const f = (since * 0.42 + i / 3 + k * 0.17) % 1, g = -0.25 + f * 1.4;      // from a little inboard of her rail to a little inboard of the other's
        const on = clamp(g, 0, 1), z = z0 + (z1 - z0) * on + 0.4 - (g < 0 ? -g * 8 : g > 1 ? (g - 1) * 13 : 0);
        out.push(men.stack(cast.over[i], 'run', Math.floor(since * 10 + i * 1.3) % 4, x0 + (x1 - x0) * g, y0 + (y1 - y0) * g, z, over));
      }
      // her people crowd her rail at the end of the plank, laying about them
      const deck = z1 - 2, inx = -dnx * sd, iny = -dny * sd;                       // her deck there, and the way inboard
      [-2.2, 2.2].forEach((off, i) => {
        const sway = Math.sin(t * 3 + off + k) * 0.4, px = x1 + dfx * off + inx * (3.6 + sway), py = y1 + dfy * off + iny * (3.6 + sway);
        out.push(men.stack(cast.hers[i], 'fight', STROKE[Math.floor(t * 9 + i * 5 + k * 3) % STROKE.length], px, py, deck, Math.atan2(y1 + iny - py, x1 + inx - px)));
      });
      // and the first of the boarders on her deck, at grips with them
      if (since > 1.2) {
        const side = Math.sin(t * 1.7 + k * 2) * 1.2;
        out.push(men.stack(cast.aboard, 'fight', STROKE[Math.floor(t * 9 + 2 + k * 7) % STROKE.length], x1 + inx * 1.1 + dfx * side, y1 + iny * 1.1 + dfy * side, deck, Math.atan2(iny, inx)));
      }
    }
  }
  return out;
}

/**
 * How far we can see each way before the land hides the sea (src/sim/sight.js), for the water
 * to mist over the rest. The same rule as the server's, which sends only the ships in sight.
 * Worked out again when she has moved a little, or every so often.
 */
let sight = null;
/** The fog as it lies now (src/sim/weather.js), from the voyage's weather and the server's clock: where we see from, how far, how thick. */
function fogNow() {
  const amount = window.__fog ?? fogAt(voyage.weather, serverNow());
  return amount > 0.001 && me ? { x: me.x, y: me.y, amount, range: sightRange(amount) } : null;
}
function sightNow(t) {
  if (!me || !chart || window.__noSight) return null;
  if (!sight || t - sight.t > 0.5 || Math.hypot(me.x - sight.x, me.y - sight.y) > 10) {
    const rays = sightRays(chart, me.x, me.y, VIEW, 256);   // a new array each time: the renderer sends it on when it changes
    for (let i = 0; i < rays.length; i++) if (rays[i] >= VIEW) rays[i] = 6e4;   // no land that way: all in sight
    sight = { t, x: me.x, y: me.y, rays };
  }
  return sight;
}

/**
 * Where smoke is drawn thin so she can see her own ship in it (the spray shader's uVeil): a strip along her deck on
 * the screen, from stern to bow, as wide as her beam and a little more. Art px.
 */
function ownVeil(renderer) {
  if (!meView || !me || me.sinking) return null;
  const fx = Math.cos(meView.heading), fy = Math.sin(meView.heading), reach = me.half * 0.9;
  const a = renderer.project(cam, meView.x - fx * reach, meView.y - fy * reach, 4), b = renderer.project(cam, meView.x + fx * reach, meView.y + fy * reach, 4);
  return { a, b, r: (me.info?.beam || 8) + 7 };
}
function draw(renderer, t) {
  for (const b of Object.values(batches)) b.clear();
  cam.cos = Math.cos(cam.angle); cam.sin = Math.sin(cam.angle);
  if (inside?.active && profile && me) {
    // the yard is drawn as a voyage is: its own shore from the land shader, and what stands on it as stacks
    const stacks = inside.stacks(profile.base, me, t, frameDt, wind, batches);
    renderer.render({
      outline: inside.outline(),
      cam, time: t, sun: SUN, wind, stacks, waterDetail, waterRes: window.__waterRes || waterRes, waterField: window.__waterField ?? waterField, landDouble, ...inside.land(),
      foam: batches.foam, shadows: batches.shadows, air: batches.air, cable: batches.cable,
    });
    return;
  }
  fx.draw(renderer, cam, SUN, batches);
  const critters = sealife.draw(renderer, cam, SUN, batches);
  // floating cargo: little crates bobbing in the water
  const unsearched = new Set((profile?.nearbyLoot || []).filter((q) => !q.searched).map((q) => q.id));
  for (const c of crates) {
    const bob = Math.sin(t * 2 + c.id) * 0.4;
    if (!crateStack(c, t)) {    // the stacks not loaded: two blocks of color for it
      const [x, y] = renderer.project(cam, c.x, c.y, 1 + bob);
      batches.air.add(Math.round(x) + 0.5, Math.round(y) + 0.5, 2.2, 1.8, 0.55, 0.36, 0.2, 1);
      batches.air.add(Math.round(x) + 0.5, Math.round(y) - 0.5, 1.4, 0.8, 0.78, 0.6, 0.36, 1);
    }
    // loot within reach that she has yet to search: a gold coin spinning a little above it (glintStack), or a
    // gold dot where that stack is not loaded
    if (unsearched.has(c.id) && !tex?.flotsam_coin) {
      const [hx, hy] = renderer.project(cam, c.x, c.y, 12 + bob);
      batches.air.add(Math.round(hx) + 0.5, Math.round(hy) + 0.5, 1, 1, 1, 0.86, 0.4, 1);
    }
    batches.foam.add(...renderer.project(cam, c.x, c.y), 3.5, 3.5 * SQUASH, 0, 0.35 + 0.15 * Math.sin(t * 3 + c.id), 0, 1);
  }
  // anchor cables: alpha carries the height so they pass behind or in front of the hull
  const dot = 0.42;
  for (const v of views.values()) {
    if ((v.fade ?? 1) < 0.5) continue;      // half gone into the mist: her oars and cable go with her
    // her oars, pulling (src/client/view.js oarPoints), drawn the same way
    if (v.oarRig) {
      cablePts.length = 0;
      v.oarPoints(cablePts);
      for (const [x, y, z, c, r] of cablePts) {
        const [sx, sy] = renderer.project(cam, x, y, z);
        batches.cable.add(sx, sy, dot * r, dot * r, c[0] / 255, c[1] / 255, c[2] / 255, z);
      }
    }
    cablePts.length = 0;
    v.cablePoints(cablePts);
    for (const [x, y, z, kind] of cablePts) {
      const [sx, sy] = renderer.project(cam, x, y, z);
      const c = kind ? [0.17, 0.18, 0.21] : (Math.floor(z * 2) % 3 ? [0.8, 0.68, 0.48] : [0.66, 0.55, 0.38]);
      batches.cable.add(sx, sy, dot * (kind ? 1.4 : 1), dot * (kind ? 1.4 : 1), c[0], c[1], c[2], z);
    }
  }
  drawKegs(renderer, cam, t, frameDt);
  const boarders = drawBoardings(renderer, t);
  // castaways on their rafts, drifting
  if (VOYAGE) {
    flotsam.update(frameDt);
    flotsam.draw(
      (x, y, z, c, r = 0.48) => { const [sx, sy] = renderer.project(cam, x, y, z); batches.cable.add(sx, sy, r, r, c[0], c[1], c[2], z); },
      (x, y, r, a) => batches.foam.add(...renderer.project(cam, x, y), r, r * SQUASH, 0, a, 0, 1), cam, t);
  }
  const stacks = [...nearbyCays(t)];
  if (VOYAGE) stacks.push(...flotsam.stacks(tex, cam, t));   // the derelicts
  for (const c of crates) {     // the cargo adrift, and the glint over what she has yet to search
    const s = crateStack(c, t); if (s) stacks.push(s);
    if (unsearched.has(c.id) && tex?.flotsam_coin) stacks.push(glintStack(c, t, cam));
  }
  for (const g of kegs) { const s = kegStack(g, t); if (s) stacks.push(s); }
  if (kegStacks.size > kegs.length) { const ids = new Set(kegs.map((g) => g[0])); for (const id of kegStacks.keys()) if (!ids.has(id)) kegStacks.delete(id); }
  if (crateStacks.size > crates.length) { const ids = new Set(crates.map((c) => c.id)); for (const id of crateStacks.keys()) if (!ids.has(id)) crateStacks.delete(id); }
  if (raids && !inside?.active) stacks.push(...raids.stacks(t));   // the landing parties' boats, and everyone ashore
  stacks.push(...boarders);                                        // the people in a boarding
  for (const v of views.values()) if (!v.ship.gone && v.sunk < 40) stacks.push(...v.stacks);
  const k = shake > 0 ? shake / 0.16 : 0;
  renderer.render({
    outline: hoverOutline(renderer, t),
    cam, time: t, sun: SUN, wind, stacks, waterDetail, waterRes: window.__waterRes || waterRes, waterField: window.__waterField ?? waterField, landDouble, flats: coveFlats(), coveFields: fieldsList, coveBox: COVE_BOX,
    sight: sightNow(t), mist: window.__mist || 0,   // the haze at the screen's edges: none in clear weather
    fog: fogNow(),
    foam: batches.foam, shadows: batches.shadows, air: batches.air, cable: batches.cable, debris: batches.debris, flotsam: batches.flotsam, spray: batches.spray,
    smoke: batches.smoke, puffs: batches.puffs, veil: ownVeil(renderer),
    under: batches.under, critters,
    shake: { x: Math.round(Math.sin(t * 90) * 1.2 * k), y: Math.round(Math.cos(t * 70) * 1.2 * k) },
  });
}

/**
 * The guns laid on the pointer, drawn as a ghost on a see-through layer over the
 * sea: the curved plane the broadside's balls fly through, from the foremost gun's
 * arc to the aftmost's, fading in towards the fall of shot. White when that side
 * is loaded, tinged red with an enemy ship in its path, grey while it is loading.
 */
const aimLayer = $('aimLayer'), aimCtx = aimLayer.getContext('2d');
const raidLayer = $('raidLayer'), raidCtx = raidLayer.getContext('2d');
let raidDrawn = false;
/** The landing parties ashore, on their own see-through layer over the sea (src/client/raid.js). */
function drawRaids(renderer) {
  const busy = raids && raids.list.size && !inside?.active;
  if (!busy) { if (raidDrawn) { raidCtx.clearRect(0, 0, raidLayer.width, raidLayer.height); raidDrawn = false; } return; }
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const W = Math.round(raidLayer.clientWidth * dpr), H = Math.round(raidLayer.clientHeight * dpr);
  if (raidLayer.width !== W || raidLayer.height !== H) { raidLayer.width = W; raidLayer.height = H; }
  raidCtx.clearRect(0, 0, W, H);
  raidDrawn = true;
  raids.draw(raidCtx, (x, y, z) => renderer.project(cam, x, y, z), renderer.scale);
}
// seen from above a ball rises only a few pixels; the ghost is drawn this much taller so the
// arc reads at a glance (it starts and lands where the balls do)
const ARC_LIFT = 2;
let aimDrawn = false, aimHot = false;   // aimHot: an enemy in the guns' path (handy in the console)
function drawAim(renderer) {
  if (mortaring && !inside?.active && meView && me) { drawMortarAim(renderer); return; }
  const aim = aiming && !inside?.active && meView && currentAim();
  if (!aim) { if (aimDrawn) { aimCtx.clearRect(0, 0, aimLayer.width, aimLayer.height); aimDrawn = false; } return; }
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const W = Math.round(aimLayer.clientWidth * dpr), H = Math.round(aimLayer.clientHeight * dpr);
  if (aimLayer.width !== W || aimLayer.height !== H) { aimLayer.width = W; aimLayer.height = H; }
  const c = aimCtx, k = renderer.scale;                   // art px to the layer's px
  c.clearRect(0, 0, W, H);
  aimDrawn = true;
  if (aim.end) { drawChaseAim(renderer, aim, dpr); return; }
  const ammo = AMMO[wantAmmo], side = aim.side;
  const ready = me.reloadOf(side) <= 0 && me.gunsReady(side) > 0;
  const ox = meView.x - me.x, oy = meView.y - me.y;       // drawn where the ship is drawn
  const at = (x, y, z = 0) => { const [sx, sy] = renderer.project(cam, x + ox, y + oy, z); return [sx * k, sy * k]; };
  const alongs = me.guns;
  const mid = alongs.reduce((m, a) => (Math.abs(a) < Math.abs(m) ? a : m), alongs[0]);
  const foreAt = Math.max(...alongs), aftAt = Math.min(...alongs);
  const fall = (L) => (L.vz + Math.sqrt(L.vz * L.vz + 2 * L.g * L.z)) / L.g;
  // the water the broadside sweeps, from the muzzles out to where the balls come down
  const sweep = [];
  for (const [along, out] of [[foreAt, 0], [foreAt, 1], [aftAt, 1], [aftAt, 0]]) {
    const L = launch(me, side, along, ammo, aim), t = out ? fall(L) : 0;
    sweep.push([L.x + ox + L.vx * t, L.y + oy + L.vy * t]);
  }
  // white; a little red with an enemy in it; grey while that side is loading
  aimHot = enemyIn(sweep);
  const rgb = !ready ? '170, 170, 170' : aimHot ? '255, 140, 125' : '255, 255, 255';

  // the curved plane the broadside's balls sweep through: from the foremost gun's arc to
  // the aftmost's, brightening towards the fall of shot
  const n = 40;
  const arcOf = (along) => {
    const L = launch(me, side, along, ammo, aim), T = fall(L), pts = [];
    for (let i = 0; i <= n; i++) {
      const t = T * i / n;
      pts.push(at(L.x + L.vx * t, L.y + L.vy * t, ARC_LIFT * Math.max(0, L.z + L.vz * t - 0.5 * L.g * t * t)));
    }
    return pts;
  };
  const fore = arcOf(foreAt), aft = arcOf(aftAt), mids = arcOf(mid);
  const [x0, y0] = mids[0], [x1, y1] = mids[n];
  const sheet = c.createLinearGradient(x0, y0, x1, y1);
  sheet.addColorStop(0, `rgba(${rgb}, 0.04)`);
  sheet.addColorStop(0.6, `rgba(${rgb}, 0.16)`);
  sheet.addColorStop(1, `rgba(${rgb}, 0.36)`);
  c.beginPath();
  fore.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
  for (let i = n; i >= 0; i--) c.lineTo(aft[i][0], aft[i][1]);
  c.closePath();
  c.fillStyle = sheet;
  c.fill('nonzero');
  // its edges: faint along the end guns' arcs, bright where it meets the water
  const edge = c.createLinearGradient(x0, y0, x1, y1);
  edge.addColorStop(0, `rgba(${rgb}, 0.1)`);
  edge.addColorStop(1, `rgba(${rgb}, 0.6)`);
  c.lineWidth = 1 * dpr; c.lineJoin = 'round';
  for (const arc of [fore, aft]) {
    c.beginPath();
    arc.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
    c.strokeStyle = edge; c.stroke();
  }
  c.save();
  c.shadowColor = `rgba(${rgb}, 0.8)`; c.shadowBlur = 6 * dpr;
  c.beginPath(); c.moveTo(fore[n][0], fore[n][1]); c.lineTo(aft[n][0], aft[n][1]);
  c.strokeStyle = `rgba(${rgb}, 0.9)`; c.lineWidth = 1.5 * dpr; c.stroke();
  c.restore();
}

/**
 * A chase gun laid on the pointer: the ball's arc from the bow or the stern out to where it comes down, brightening
 * towards its fall, with a mark where it lands. White when loaded, tinged red with an enemy under it, grey while loading.
 */
function drawChaseAim(renderer, aim, dpr) {
  const c = aimCtx, k = renderer.scale, ammo = AMMO[chaseShot()];
  const ox = meView.x - me.x, oy = meView.y - me.y;
  const at = (x, y, z = 0) => { const [sx, sy] = renderer.project(cam, x + ox, y + oy, z); return [sx * k, sy * k]; };
  const L = chaseLaunch(me, aim.end, ammo, aim), T = (L.vz + Math.sqrt(L.vz * L.vz + 2 * L.g * L.z)) / L.g;
  const fx = L.x + L.vx * T, fy = L.y + L.vy * T, nx = -L.dy, ny = L.dx, w = 5;
  // the water it passes over, near its fall, a little either side: is there an enemy in it?
  const mx = L.x + L.vx * T * 0.6, my = L.y + L.vy * T * 0.6;
  aimHot = enemyIn([[mx + nx * w + ox, my + ny * w + oy], [fx + nx * w + ox, fy + ny * w + oy], [fx - nx * w + ox, fy - ny * w + oy], [mx - nx * w + ox, my - ny * w + oy]]);
  const ready = (me.reloadChase || 0) <= 0;
  const rgb = !ready ? '170, 170, 170' : aimHot ? '255, 140, 125' : '255, 255, 255';
  const n = 40, pts = [];
  for (let i = 0; i <= n; i++) { const t = T * i / n; pts.push(at(L.x + L.vx * t, L.y + L.vy * t, ARC_LIFT * Math.max(0, L.z + L.vz * t - 0.5 * L.g * t * t))); }
  const [x0, y0] = pts[0], [x1, y1] = pts[n];
  const line = c.createLinearGradient(x0, y0, x1, y1);
  line.addColorStop(0, `rgba(${rgb}, 0.12)`);
  line.addColorStop(1, `rgba(${rgb}, 0.75)`);
  c.lineWidth = 1.5 * dpr; c.lineJoin = 'round';
  c.beginPath(); pts.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
  c.strokeStyle = line; c.stroke();
  // where it comes down: a short bright bar across its path
  const [ax, ay] = at(fx + nx * w, fy + ny * w), [bx, by] = at(fx - nx * w, fy - ny * w);
  c.save();
  c.shadowColor = `rgba(${rgb}, 0.8)`; c.shadowBlur = 6 * dpr;
  c.beginPath(); c.moveTo(ax, ay); c.lineTo(bx, by);
  c.strokeStyle = `rgba(${rgb}, 0.9)`; c.lineWidth = 1.5 * dpr; c.stroke();
  c.restore();
}

/**
 * The mortar laid on the pointer: the bomb's high arc out to where it will fall, and a ring round that spot as wide
 * as it may fall off it (wider the farther it is laid). White when it is loaded, red with an enemy in the ring.
 */
function drawMortarAim(renderer) {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const W = Math.round(aimLayer.clientWidth * dpr), H = Math.round(aimLayer.clientHeight * dpr);
  if (aimLayer.width !== W || aimLayer.height !== H) { aimLayer.width = W; aimLayer.height = H; }
  const c = aimCtx, k = renderer.scale;
  c.clearRect(0, 0, W, H);
  aimDrawn = true;
  const T = mortarTarget();
  if (!T) return;
  const ox = meView.x - me.x, oy = meView.y - me.y;
  const at = (x, y, z = 0) => { const [sx, sy] = renderer.project(cam, x + ox, y + oy, z); return [sx * k, sy * k]; };
  const L = mortarLaunch(me, T.x, T.y), r = (MORTAR_SCATTER * (me.stats.mortarScatter ?? 1) * T.d + BOMB_SLOP) * (me.performance?.spread || 1) + BOMB_R * 0.5;
  const ring = [];
  for (let i = 0; i < 32; i++) { const a = i / 32 * Math.PI * 2; ring.push([T.x + Math.cos(a) * r + ox, T.y + Math.sin(a) * r + oy]); }
  aimHot = enemyIn(ring);
  const ready = (me.reloadMortar || 0) <= 0;
  const rgb = !ready ? '170, 170, 170' : aimHot ? '255, 140, 125' : '255, 255, 255';
  // the arc, flattened for the eye: seen from above it would rise off the top of the screen
  const n = 40, pts = [];
  for (let i = 0; i <= n; i++) { const t = L.t * i / n; pts.push(at(L.x + L.vx * t, L.y + L.vy * t, 0.35 * Math.max(0, L.z + L.vz * t - 0.5 * L.g * t * t))); }
  c.lineWidth = 1.5 * dpr; c.lineJoin = 'round';
  c.setLineDash([3 * dpr, 4 * dpr]);
  c.beginPath(); pts.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
  c.strokeStyle = `rgba(${rgb}, 0.55)`; c.stroke();
  c.setLineDash([]);
  c.save();
  c.shadowColor = `rgba(${rgb}, 0.8)`; c.shadowBlur = 6 * dpr;
  c.beginPath(); ring.forEach(([x, y], i) => { const [sx, sy] = at(x - ox, y - oy); if (i) c.lineTo(sx, sy); else c.moveTo(sx, sy); });
  c.closePath(); c.strokeStyle = `rgba(${rgb}, 0.9)`; c.stroke();
  const [cx0, cy0] = at(T.x, T.y);
  c.beginPath(); c.moveTo(cx0 - 4 * dpr, cy0); c.lineTo(cx0 + 4 * dpr, cy0); c.moveTo(cx0, cy0 - 4 * dpr); c.lineTo(cx0, cy0 + 4 * dpr); c.stroke();
  c.restore();
}

/** Is a ship we'd fire on (anyone afloat bar our own side) in this patch of water? */
function enemyIn(poly) {
  const inside = (x, y) => {
    let hit = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [xi, yi] = poly[i], [xj, yj] = poly[j];
      if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) hit = !hit;
    }
    return hit;
  };
  for (const [id, v] of views) {
    const o = v.ship;
    if (id === shipId || v.lost || o.gone || o.sinking || o.struck || v.sunk > 5) continue;   // a struck merchantman has given up; one gone into the mist is not there
    // a Crown captain's own navy (unless outlawed), or a pirate's fellow pirates, are friends
    if (friendly(me, o)) continue;
    // anywhere on her hull: points from bow to stern, along her centreline and both sides
    const fx = Math.cos(v.heading), fy = Math.sin(v.heading), beam = o.info.beam;
    for (let al = -0.85; al <= 0.86; al += 0.34) {
      for (const ac of [-beam, 0, beam]) {
        if (inside(v.x + fx * al * o.half - fy * ac, v.y + fy * al * o.half + fx * ac)) return true;
      }
    }
  }
  return false;
}

// ---------------------------------------------------------------------------
// HUD
// ---------------------------------------------------------------------------
/**
 * The log under the compass: every notice kept, newest first, with the time it came, to scroll back through. The calls
 * of a fight (yours ◂, theirs ▸), the voyage's news (◆) and the notices that flash up at the foot of the screen (•).
 * Repeats within a moment and a half are run together (×2). New lines stand out for a few seconds.
 */
const log = [];
const LOG_MAX = 120, LOG_FRESH = 5, LOG_MERGE = 1.6;
const LOG_MARK = { us: '◂', foe: '▸', news: '◆', note: '•' };
const logClock = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit', second: '2-digit' });
function logPush(kind, text, { big = false, n = 0 } = {}) {
  if (!text) return;
  const now = nowS();
  const same = log.find((f) => f.kind === kind && f.key === text && now - f.t < LOG_MERGE);
  if (same) { same.count++; same.n += n; same.t = now; same.at = new Date(); same.big ||= big; logLine(same); return; }
  const f = { kind, key: text, count: 1, n, t: now, at: new Date(), big, el: document.createElement('li') };
  logLine(f);
  // reading further down: keep the lines she is reading where they are
  const list = hud.logList, held = list.scrollTop > 4 ? list.scrollHeight : 0;
  list.querySelector('.empty')?.remove();
  list.prepend(f.el);
  if (held) { list.scrollTop += list.scrollHeight - held; logUnread++; logNewButton(); }
  log.unshift(f);
  while (log.length > LOG_MAX) log.pop().el.remove();
}
function logLine(f) {
  const text = f.key === 'crew down' ? `${f.n} ${f.kind === 'us' ? 'of ours' : 'of theirs'} down` : f.key + (f.count > 1 ? ` ×${f.count}` : '');
  const time = document.createElement('time'), mark = document.createElement('span'), words = document.createElement('span');
  time.dateTime = f.at.toISOString();
  // the time of day, short: without AM or PM, which is in its tooltip with the rest
  time.textContent = logClock.formatToParts(f.at).filter((q) => q.type !== 'dayPeriod').map((q) => q.value).join('').trim();
  time.title = logClock.format(f.at);
  mark.className = 'mark';
  mark.textContent = LOG_MARK[f.kind];
  mark.setAttribute('aria-hidden', 'true');
  words.textContent = text;
  f.el.className = `${f.kind}${f.big ? ' big' : ''} fresh`;
  f.el.title = { us: 'Our side', foe: 'Their side', news: 'News', note: 'Notice' }[f.kind];
  f.el.replaceChildren(time, mark, words);
}
// lines come in while she reads further down: a button to go back up to them
let logUnread = 0;
function logNewButton() {
  const b = $('logNew');
  b.hidden = !logUnread;
  b.textContent = `${logUnread} new ↑`;
}
hud.logList.addEventListener('scroll', () => { if (logUnread && hud.logList.scrollTop <= 4) { logUnread = 0; logNewButton(); } }, { passive: true });
$('logNew').addEventListener('click', () => { hud.logList.scrollTo({ top: 0, behavior: 'smooth' }); logUnread = 0; logNewButton(); });
function feedPush(us, text, big = false, n = 0) { logPush(us ? 'us' : 'foe', text, { big, n }); }
/** Fades the new lines' emphasis, and keeps the log under the compass with room to scroll in down the right. */
let logPlaced = 0;
function drawLog() {
  const now = nowS();
  for (const f of log) { if (now - f.t < LOG_FRESH) continue; if (!f.el.classList.contains('fresh')) break; f.el.classList.remove('fresh'); }
  if (now - logPlaced < 0.25) return;
  logPlaced = now;
  const nav = $('nav').getBoundingClientRect();
  if (!nav.height) return;
  const top = Math.round(nav.bottom + 6), net = hud.net.getBoundingClientRect();
  const floor = net.height && net.top > top ? net.top - 8 : innerHeight - 12;
  const root = document.documentElement.style;
  root.setProperty('--logTop', top + 'px');
  root.setProperty('--logWidth', Math.max(270, Math.round(nav.width)) - 38 + 'px');   // as wide as the compass's panel, and room for pixel text on small screens
  root.setProperty('--logHeight', Math.max(54, Math.min(220, floor - top - 58)) + 'px');
}
/** Folds the log down to its heading, or opens it again; remembered between visits. */
function setLogMin(min) {
  hud.log.classList.toggle('min', min);
  const b = $('logToggle');
  b.setAttribute('aria-expanded', String(!min));
  b.textContent = min ? 'Log ▸ (L)' : 'Log ▾ (L)';
  try { localStorage.setItem('pirate.logMin', min ? '1' : ''); } catch {}
}
{
  const empty = document.createElement('li');
  empty.className = 'empty';
  empty.textContent = 'Nothing yet. What happens at sea is kept here.';
  hud.logList.append(empty);
  try { setLogMin(!!localStorage.getItem('pirate.logMin')); } catch {}
}

/** The voyage's news (◆): in the one place notices show, and kept in the log. */
function newsPush(text) { notice('news', text); }
/**
 * The quick bar sits at the bottom of the screen in the middle, above whatever else is down there where it is (the list of
 * controls when it is open, the touch buttons); the toast and the boarding card sit above it (--quickTop).
 */
function placeQuick() {
  if (!quick) return;
  const purse = $('purse').getBoundingClientRect();
  document.documentElement.style.setProperty('--belowPurse', Math.round(purse.bottom + 6) + 'px');
  const bar = quick.root.getBoundingClientRect(), mid = innerWidth / 2, half = bar.width / 2 + 8;
  let bottom = 12;
  for (const el of [document.getElementById('keys'), ...document.querySelectorAll('#touch .group')]) {
    const r = el?.getBoundingClientRect();
    if (r?.height && r.right > mid - half && r.left < mid + half) bottom = Math.max(bottom, innerHeight - r.top + 6);
  }
  quick.root.style.bottom = bottom + 'px';
  document.documentElement.style.setProperty('--quickTop', Math.round(bottom + bar.height) + 'px');
}

/**
 * The one place notices show: a short stack at the foot of the screen, above the quick bar (and over the ledger while it
 * is open), newest at the bottom. A notice (•) stays a few seconds and the voyage's news (◆) longer; the same one again
 * while it shows is counted on it (×2), not repeated. Every one is also kept in the log, to read back.
 */
const notes = [];
const NOTE_KEEP = { note: 3, news: 7 }, NOTES_MAX = 3;
let notesTimer = 0;
function notice(kind, text) {
  if (!text) return;
  logPush(kind, text);
  const now = nowS(), same = notes.find((n) => n.kind === kind && n.text === text);
  if (same) { same.count++; same.until = now + NOTE_KEEP[kind]; notes.push(notes.splice(notes.indexOf(same), 1)[0]); }
  else { notes.push({ kind, text, count: 1, until: now + NOTE_KEEP[kind] }); while (notes.length > NOTES_MAX) notes.shift(); }
  renderNotes();
}
function renderNotes() {
  const now = nowS();
  for (let i = notes.length - 1; i >= 0; i--) if (notes[i].until <= now) notes.splice(i, 1);
  hud.toast.hidden = !notes.length;
  hud.toast.replaceChildren(...notes.map((n) => {
    const d = document.createElement('div');
    d.className = n.kind;
    d.textContent = (n.kind === 'news' ? '◆ ' : '') + n.text + (n.count > 1 ? ` ×${n.count}` : '');
    return d;
  }));
  clearTimeout(notesTimer);
  if (notes.length) notesTimer = setTimeout(renderNotes, Math.max(50, (Math.min(...notes.map((n) => n.until)) - now) * 1000 + 20));
}
function toast(text) { notice('note', text); }

function showMsg(text) { hud.msg.classList.remove('atSea'); hud.msg.textContent = text; hud.msg.hidden = false; }

/**
 * Their ship is still out on a voyage, held by her crew since the connection dropped (src/sim/host.js): go back
 * aboard her, or give her up (she goes down where she lies, her hold into her wreck) and go on into the cove.
 */
function showAtSea(msg) {
  const el = hud.msg, ship = CLASSES[msg.cls]?.name.toLowerCase() || 'ship', mins = Math.max(1, Math.round(msg.left / 60));
  el.classList.add('atSea');
  el.innerHTML = `<h2>Your ship is still at sea</h2>`
    + `<p>Your ${esc(ship)} is out in ${esc(msg.name)}, with about ${mins} minute${mins === 1 ? '' : 's'} of the voyage left. While you were away her crew kept her where she was and fought back if attacked, but they won't take her out on their own.</p>`
    + `<p>Go back aboard and finish the voyage, or give her up: she sinks where she lies, everything in her hold goes down into her wreck, and you are back at your shipyard with your beginner boat.</p>`
    + `<div class="row"><button data-at-sea="rejoin">Rejoin the voyage</button><button data-at-sea="abandon" class="alt">Abandon her</button></div>`;
  el.hidden = false;
  el.onclick = (e) => {
    const b = e.target.closest('[data-at-sea]');
    if (!b) return;
    if (b.dataset.atSea === 'rejoin') { sailTo(msg.map); return; }
    if (b.dataset.atSea === 'abandon' && !b.dataset.sure) { b.dataset.sure = '1'; b.textContent = 'Give her up for good?'; return; }
    el.onclick = null;
    el.classList.remove('atSea');
    el.textContent = 'She goes down. Making for your shipyard…';
    net.send({ t: 'abandon' });
  };
}

const bar = (el, v) => { el.style.width = Math.round(clamp(v, 0, 100)) + '%'; };
let damageState = '';
/** The ship's condition: a plan of her, each part in plain words, and the one thing most worth knowing. */
let swivelFlash = 0;
/** The swivel lamp: 'out' with no swivel shot aboard, 'fire' just as they fire, 'range' with a foe close enough, else ''. */
function swivelLamp(p) {
  if (!p.stats.swivels) return '';
  if (ammoLeft(profile?.inventory, 'swivel') === 0) return 'out';
  if (performance.now() < swivelFlash) return 'fire';
  for (const [id, v] of views) {
    const o = v.ship;
    if (id === shipId || v.lost || o.gone || o.sinking || o.struck) continue;
    if (friendly(p, o)) continue;
    if (Math.hypot(o.x - p.x, o.y - p.y) < SWIVEL_RANGE * (p.stats.swivelRange ?? 1)) return 'range';
  }
  return '';
}
function drawDamage(t) {
  const p = me;
  if (!p) return;
  // the deck guns: chase guns' reload (and which end is laid, while aiming), the swivels' lamp
  const chaseEnd = aiming ? currentAim()?.end || 0 : 0, lamp = swivelLamp(p), chaseOut = p.stats.chasers && ammoLeft(profile?.inventory, chaseShot()) === 0;
  const mortarOut = p.stats.mortar && ammoLeft(profile?.inventory, 'bomb') === 0;
  const st = [p.hull, p.rigging * 100, p.itemCargoWeight, p.cargo, p.crew, wantAmmo, ...AMMO_ORDER.map((id) => ammoLeft(profile?.inventory, id)), p.anchors.starboard.lost, p.anchors.port.lost,
    p.fire * 100, p.gunsReady(1), p.gunsReady(-1), p.stats.name, p.wounded, p.sinking,
    p.mastNames.map((m) => p.felled[m]).join(), p.gunsUp[1].join() + p.gunsUp[-1].join(), p.reloadPort * 4, p.reloadStbd * 4,
    p.stats.chasers, p.stats.swivels, (p.reloadChase || 0) * 4, chaseEnd, lamp, chaseOut, p.stats.mortar, (p.reloadMortar || 0) * 4, mortarOut]
    .map((v) => (typeof v === 'number' ? Math.round(v) : v)).join(':');
  shipPlan.draw(p, t);            // her plan from above: redrawn when a part is hurt and while it flashes
  if (st === damageState) return;
  damageState = st;
  const r = shipReport(p);
  for (const [k, el] of Object.entries(hud.rows)) {
    const row = r.rows[k];
    if (k === 'fire') el.hidden = p.fire <= 0;
    el.className = 'row ' + row.lvl;
    bar(el.querySelector('.gauge i'), row.v);
    const hurt = el.querySelector('.gauge i.hurt');
    if (hurt) bar(hurt, row.hurt || 0);
    if (el._t !== row.text) { el._t = row.text; el.querySelector('small').textContent = row.text; }
    if (el._n !== row.num) { el._n = row.num; el.querySelector('.num').textContent = row.num; }
  }
  hud.shipState.textContent = r.state;
  hud.shipState.className = 'chip ' + r.stateLvl;
  hud.advice.hidden = !r.advice;
  hud.advice.textContent = r.advice;
  hud.advice.className = r.stateLvl === 'bad' ? '' : 'warn';
  hud.guns.textContent = `Port ${p.gunsReady(1)} · Stbd ${p.gunsReady(-1)}`;
  bar(hud.reloadPort, p.reloadPort > 0 ? 100 * (1 - p.reloadPort / p.reloadTime) : 100);
  bar(hud.reloadStbd, p.reloadStbd > 0 ? 100 * (1 - p.reloadStbd / p.reloadTime) : 100);
  hud.shipName.textContent = p.stats.name;
  // the shot chosen and how much of it is in the hold (the guns are silent with none)
  const fired = p.guns.length;
  const usable = allowedAmmo(p.loadout?.battery);
  for (const b of hud.ammo.children) {
    const id = b.dataset.shot, n = ammoLeft(profile?.inventory, id);
    b.hidden = !usable.includes(id);
    b.className = (id === wantAmmo ? 'loaded ' : '') + (n === 0 ? 'out' : n < fired * 4 ? 'low' : '');
    b.lastChild.textContent = n;
  }
  const deck = p.stats.chasers || p.stats.swivels || p.stats.mortar;
  hud.deck.hidden = hud.deckLabel.hidden = !deck;
  if (deck) {
    hud.dgChase.hidden = !p.stats.chasers; hud.dgSwivel.hidden = !p.stats.swivels;
    hud.dgChase.className = 'dg chase' + (chaseOut ? ' out' : (p.reloadChase || 0) <= 0 ? ' ready' : '');
    hud.dgChase.firstChild.textContent = chaseEnd > 0 ? 'Bow' : chaseEnd < 0 ? 'Stern' : 'Chase';
    hud.dgChase.lastChild.hidden = !chaseOut;
    bar(hud.chaseBar, (p.reloadChase || 0) > 0 ? 100 * (1 - p.reloadChase / (CHASE_RELOAD * (p.stats.chaseReload ?? 1))) : 100);
    hud.dgSwivel.className = 'dg swivel ' + lamp;
    hud.dgMortar.hidden = !p.stats.mortar;
    hud.dgMortar.className = 'dg mortar' + (mortarOut ? ' out' : (p.reloadMortar || 0) <= 0 ? ' ready' : '');
    hud.dgMortar.lastChild.hidden = !mortarOut;
    bar(hud.mortarBar, (p.reloadMortar || 0) > 0 ? 100 * (1 - p.reloadMortar / (MORTAR_RELOAD * (p.stats.mortarReload ?? 1))) : 100);
  }
  hud.anchors.innerHTML = ['port', 'starboard'].map((n) => `<i class="${p.anchors[n].lost ? 'lost' : ''}" title="${n === 'port' ? 'Port' : 'Starboard'} bower${p.anchors[n].lost ? ': shot away' : ''}">${ANCHOR_ICON}</i>`).join('');
}

/** The nearest port that will have her, if any. */
function friendlyPort(x, y) {
  if (!profile) return null;
  let best = null, bd = Infinity;
  for (const q of ports) {
    if (!welcome(portOwner(q.control), profile.faction, profile.outlaw > 0)) continue;
    const d = Math.hypot(q.x - x, q.y - y);
    if (d < bd) { bd = d; best = q; }
  }
  return best;
}


let hudState = '';
// the HUD is drawn on the chart-maker's parchment, and the compass is a pixel-painted ship's compass
document.documentElement.style.setProperty('--parch', `url(${parchmentURL()})`);
// the ship's panel: the gilt round her gauges and her plan, the little pictures by each gauge, and her plan from above
document.documentElement.style.setProperty('--gauge', `url(${gaugeURL()})`);
document.documentElement.style.setProperty('--brass', `url(${brassURL()})`);   // the quick bar's sockets (src/client/quickbar.js)
document.documentElement.style.setProperty('--sheet', `url(${sheetURL()})`);   // the cards under the pointer are loose sheets of parchment (.inventory-pop)
document.documentElement.style.setProperty('--seal', `url(${sealURL()})`);       // the voyage chart's pins (src/client/voyagemap.css)
document.documentElement.style.setProperty('--sealOn', `url(${sealURL(true)})`);
document.documentElement.style.setProperty('--penny', `url(${pennyURL()})`);    // a gold piece beside an amount (.coin)
for (const kind of ['buff', 'nerf', 'off']) document.documentElement.style.setProperty('--ring-' + kind, `url(${ringURL(kind)})`);   // the status icons' rings
for (const kind of ['nerf', 'off']) document.documentElement.style.setProperty('--ring-small-' + kind, `url(${ringURL(kind, RING_SMALL)})`);   // and the quick bar card's cooldown ring
for (const el of document.querySelectorAll('#damage .ico')) el.innerHTML = CONDITION_ICONS[el.dataset.icon] || '';
// a button for each kind of shot, its picture and how much of it is left: pressed, it is loaded (C cycles the compatible kinds)
hud.ammo.innerHTML = AMMO_ORDER.map((id) => `<button type="button" data-shot="${id}" title="${AMMO[id].name} (C changes the shot)">${SHOT_ICONS[id]}<b>0</b></button>`).join('');
for (const b of hud.ammo.querySelectorAll('button')) b.addEventListener('click', () => {
  selectAmmo(b.dataset.shot); damageState = ''; b.blur();
});
const shipPlan = new ShipPlan(hud.shipPlan, [80, 184]);
const compass = new Compass(hud.compass);
const windVane = new WindVane(hud.windVane);
/**
 * The count at a way out, big at the top of the screen while she holds inside the ring: the seconds till she is
 * clear of the chart, and a bar running out; or, in a fight with another captain, that the count waits.
 */
const exitEl = $('exitCount');
let exitKey = '', exitLeft = 0, exitSince = 0;
function drawExitCount() {
  const x = VOYAGE && !inside?.active ? profile?.voyage?.exit : null;
  document.body.classList.toggle('exiting', !!x);
  if (!x) { exitEl.hidden = true; exitKey = ''; return; }
  const now = performance.now();
  if (x.left !== exitLeft) { exitLeft = x.left; exitSince = now; }
  // the server counts in whole seconds: run the bar down smoothly between its words
  const left = Math.max(0, x.left - Math.min(1, (now - exitSince) / 1000));
  const key = [x.name, x.blocked, x.left].join(':');
  if (key !== exitKey) {
    exitKey = key;
    exitEl.classList.toggle('blocked', !!x.blocked);
    exitEl.querySelector('.what').textContent = x.blocked ? `${x.name} · the count waits` : `${x.name} · clear of the chart in`;
    exitEl.querySelector('b').textContent = x.blocked ? 'Under fire: break it off' : `${x.left} s`;
  }
  exitEl.querySelector('.bar i').style.width = `${Math.round(100 * (1 - left / EXIT_TIME))}%`;
  exitEl.hidden = false;
}

/** Keep the next useful action in the folded controls, without revealing unsurveyed cargo. */
function raidHint(p, v) {
  if (p.sinking) return 'Sinking · Return to your shipyard';
  if (p.fire > 0) return 'On fire · Check supplies (I)';
  if (v.exit?.blocked) return 'Break off combat to extract';
  if (v.exit) return 'Stay inside the ring to extract';
  if (v.left < 120) return 'Time is short · Find an exit (M)';
  if (aiming || mortaring) return 'Release to fire · Esc cancels';
  const loot = profile.nearbyLoot || [];
  if (loot.some((q) => q.left != null)) return 'Searching… Stay alongside';
  if (loot.length) {
    if (Math.abs(p.speed) > LOOT_SPEED) return 'Slow down for loot · S or F';
    return loot.some((q) => !q.searched) ? 'Click a crate to search · I for loot' : 'I · Inspect nearby loot';
  }
  if (!ammoLeft(profile.inventory, wantAmmo))
    return allowedAmmo(p.loadout.battery).some((k) => ammoLeft(profile.inventory, k)) ? 'Selected shot empty · C to switch' : 'Out of shot · Find supplies or exit (M)';
  if (p.anchored) return 'F · Weigh anchor to sail';
  return 'Hold Space to aim · Release to fire';
}

/** Markup that is drawn every frame is only set when it has changed. */
function setHTML(el, html) { if (el._html !== html) el.innerHTML = el._html = html; }
let arriving = 1;      // counts the frames drawn with the ship known, till the panels are shown
setTimeout(() => { arriving = 0; document.body.classList.remove('arriving'); }, 8000);      // never left hidden, whatever goes wrong
function drawHud() {
  const p = me;
  const base = VOYAGE ? null : profile?.base, port = p && !VOYAGE ? friendlyPort(p.x, p.y) : null;
  // on a voyage the compass marks the nearest way out instead of home
  const out = VOYAGE && p ? nearestWayOut(p.x, p.y) : null;
  // here: the server is counting her out (she is in a ring, and has stood out from the one she came in by)
  const exit = out ? { dx: out.x - p.x, dy: out.y - p.y, here: !!profile?.voyage?.exit } : null;
  const home = p && base ? { dx: base.x - p.x, dy: base.y - p.y } : null;
  const toPort = p && port ? { dx: port.x - p.x, dy: port.y - p.y } : null;
  compass.draw({ cam, squash: SQUASH, heading: p ? p.heading : -Math.PI / 2, wind: wind.angle, home, port: toPort, exit }, frameDt);
  if (!p) return;
  const v = VOYAGE ? profile?.voyage : null;
  const late = !!v && !v.done && v.left < 120;
  if (v && !v.done && $('keys').classList.contains('min')) {
    const hint = raidHint(p, v);
    if ($('keyHint').textContent !== hint) $('keyHint').textContent = hint;
  }
  const knots = Math.round(p.speed / 5);
  const anchor = p.anchored ? (p.anchorAt && (p.cableOut >= SCOPE - 0.5 || Math.hypot(p.speed, p.slip) < 2) ? 'At anchor' : 'Letting go') : (p.drop > 0 ? 'Weighing anchor' : '');
  const [lon, lat] = freeCam ? toLL(cam.x, cam.y) : toLL(p.x, p.y);   // the free camera's spot, while it's out
  const ll = `${Math.abs(lat).toFixed(1)}°${lat >= 0 ? 'N' : 'S'} ${Math.abs(lon).toFixed(1)}°${lon < 0 ? 'W' : 'E'}`;
  const off = Math.PI - Math.abs(wrap(wind.angle - p.heading));
  const pos = pointOfSail(off, p.stats);
  // the vane beside the compass: white with the wind abeam or behind, going red as she points into it
  const noGo = p.stats.luff[1] + 0.2, foul = anchor ? 0 : windFoul(off, noGo);
  windVane.draw({ cam, squash: SQUASH, wind: wind.angle, foul });
  const hdg = Math.round(bearing(Math.cos(p.heading), Math.sin(p.heading)));
  const from = pointName(bearing(-Math.cos(wind.angle), -Math.sin(wind.angle)));
  // and on a voyage, the time left
  const timeText = !v ? '' : v.done ? 'Over' : clock(v.left);
  const prof = profile ? [profile.name, profile.faction, profile.gold, Math.round(profile.ship.cargo), weight(profile.inventory?.cargo || {}), coinAboard(), profile.ship.holdMax, profile.ship.jettison, profile.outlaw, profile.base?.warehouse, profile.vault, profile.inside].join(':') : '';
  const fight = v && !v.done ? v.engaged || 0 : 0;    // seconds till a fight with another captain is off her
  const state = [wantSail, knots, pos, anchor, ll, freeCam, prof, net?.mode, Math.round(rtt * 100), hdg, from, foul, timeText, late, fight,
    exit && Math.round(Math.hypot(exit.dx, exit.dy) / 50), exit?.here].join(':');
  if (state === hudState) return;
  hudState = state;
  hud.sails.textContent = ['Furled', 'Battle sails', 'Full sail'][wantSail];
  hud.pips.forEach((el, i) => el.classList.toggle('on', i < wantSail));
  hud.speed.textContent = knots + ' kn';
  hud.anchor.innerHTML = anchor ? `${ANCHOR_ICON}${anchor}` : '';
  hud.anchor.className = 'chip ' + (anchor === 'At anchor' ? 'ok' : 'warn');
  hud.latlon.textContent = ll;
  hud.latlon.hidden = !freeCam;   // the free camera's spot on the chart
  const exitText = exit ? ` · way out: ${out.name}, ${exit.here ? 'hold her here' : `${pointName(bearing(exit.dx, exit.dy))} ${miles(Math.hypot(exit.dx, exit.dy))}`}` : '';
  hud.compass.title = `Heading ${pointName(hdg)} ${String(hdg).padStart(3, '0')}° · wind from ${from} · ${anchor || pos}${exitText}`;
  hud.compass.setAttribute('aria-label', hud.compass.title);
  hud.windVane.title = `Wind from ${from} · ${anchor || pos}` + (foul === 1 ? ': the sails shake and she barely moves. Turn off the wind.' : '');
  hud.windVane.setAttribute('aria-label', hud.windVane.title);
  hud.voyTime.hidden = !v;
  hud.voyTime.lastChild.textContent = timeText;
  hud.voyTime.classList.toggle('late', late);
  hud.engaged.hidden = !fight;
  if (fight) hud.engaged.lastChild.textContent = fight + ' s';
  hud.voyTime.title = late ? 'Make for a way out!' : '';
  if (profile) {
    const f = FACTIONS[profile.faction] || FACTIONS.none;
    hud.who.textContent = profile.name;
    hud.who.title = ORIGINS[profile.origin] ? `A captain of ${ORIGINS[profile.origin].home}` : '';
    hud.fac.textContent = badgeText(profile);
    hud.fac.style.background = f.color;
    if (sidesPanel.open) drawSides();
    // the purse is shown at home only: out on a voyage what counts is what is in the hold
    hud.gold.textContent = profile.gold;
    hud.purseGold.hidden = !profile.inside;
    // the cells of her hold in use, and the coin in them (it comes home as gold if she gets out)
    const coin = coinAboard();
    // each figure keeps a set room (as wide as it can get), and at sea the coin is shown from the start, so the bar never changes width under the pointer
    const holdMax = profile.ship.holdMax, cells = `<span class="num" style="min-width:${2 * String(holdMax).length + 1}ch">${Math.round(profile.ship.cargo + weight(profile.inventory?.cargo || {}))}/${holdMax}</span>`;
    setHTML(hud.cargo, cells + (coin || !profile.inside ? ` · <span class="aboard">${coin}</span> gold` : ''));
    hud.cargo.classList.toggle('dumping', !!profile.ship.jettison);   // red and pulsing while cargo goes over the side (J)
    hud.cargo.title = profile.ship.jettison ? 'Dumping cargo over the side: J to stop' : coin ? `${coin} gold in the hold: it goes into your purse if she gets out` : profile.inside ? '' : 'Gold you find at sea is kept in the hold. It goes into your purse if she gets out.';
    setHTML(hud.stores, `<span class="num">${Object.values(profile.inventory?.stash || {}).reduce((a, b) => a + b, 0)}</span> items safe`);
    hud.outlaw.textContent = profile.outlaw ? (profile.outlawVoyage ? 'Outlaw' : `Outlaw ${Math.ceil(profile.outlaw / 60)}m`) : '';
    hud.outlaw.title = profile.outlawVoyage ? 'You attacked the Crown or its trade: the navy and the forts fire on you until this voyage ends' : '';
  }
  hud.net.textContent = net?.mode === 'online' ? `Online · ${Math.round(rtt * 1000)} ms` : 'Offline: sailing alone';
}

/** A pointer on a ring round the ship towards home, while the cove is out of sight. */
function drawHomeMark(renderer) {
  const base = VOYAGE ? null : profile?.base;   // on a voyage the compass marks the way out instead
  ringMark(renderer, hud.homeMark, base, 'Home');
}

/** el on a ring round the ship, pointing at the spot `at` ({ x, y }), named `name`, while that spot is off the screen. */
function ringMark(renderer, el, at, name) {
  const p = me;
  if (!at || !p || inside?.active || freeCam || p.sinking) { el.hidden = true; return; }
  const k = renderer.scale / Math.min(window.devicePixelRatio || 1, 2);
  const W = window.innerWidth, H = window.innerHeight;
  let [x, y] = renderer.project(cam, at.x, at.y, 0);
  x *= k; y *= k;
  const IN = 60;
  if (x > IN && y > IN && x < W - IN && y < H - IN) { el.hidden = true; return; }
  // on a ring round the middle of the screen, where the ship is, clear of the panels at the edges
  const cx = W / 2, cy = H / 2, a = Math.atan2(y - cy, x - cx), R = Math.min(W, H) * 0.36;
  el.hidden = false;
  el.style.transform = `translate(${Math.round(cx + Math.cos(a) * R)}px, ${Math.round(cy + Math.sin(a) * R)}px) translate(-50%, -50%)`;
  el.firstChild.style.transform = `rotate(${Math.round(a * 180 / Math.PI + 90)}deg)`;
  const text = `${name} · ${miles(Math.hypot(at.x - p.x, at.y - p.y))}`;
  if (el._t !== text) { el._t = text; el.lastChild.textContent = text; }
}

/** Names over the ships in sight and the ports nearby, as floating labels. */
const labelPool = [];
const statusTip = new StatusTip(hud.labels);   // the card for the status icon the pointer is on
/** The seconds left on the stores at work on the ships in sight, as last sent ([smoke, grog, tallow, douse, boost] by id), and when. */
let shipFx = new Map(), shipFxAt = 0, meAt = 0;
const FX_FIELDS = ['smokeLeft', 'grogLeft', 'tallowLeft', 'douseLeft', 'boostLeft'];
/** What they will have come down to by now: the timers run on between the server's messages, so the rings drain smoothly. */
function timersNow(t, at) { const gone = nowS() - at, out = {}; for (const [k, v] of Object.entries(t)) out[k] = v > 0 ? Math.max(0, v - gone) : v; return out; }
function drawLabels(renderer) {
  const k = renderer.scale / Math.min(window.devicePixelRatio || 1, 2);
  let n = 0;
  const label = () => {
    let el = labelPool[n];
    if (!el) {
      el = document.createElement('div');
      el.className = 'label';
      el.innerHTML = '<div class="fx"></div><span></span><small></small><div class="bar"><i></i></div>';
      [el.fx, el.name, el.sub, el.bar] = el.children;
      hud.labels.appendChild(el);
      labelPool.push(el);
    }
    n++;
    el.hidden = false;
    el.style.opacity = '';
    el.fx.hidden = true; el.name.hidden = el.sub.hidden = false;
    return el;
  };
  const W = renderer.w, H = renderer.h;
  if (inside?.active) { for (const el of labelPool) el.hidden = true; statusTip.hide(); return; }
  // her own ship: no name over her, only what is in effect on her (src/client/status.js)
  const ownTimers = profile?.ship && timersNow(Object.fromEntries(['smokeLeft', 'grogLeft', 'tallowLeft', 'douseLeft', 'boostLeft'].map((k) => [k, profile.ship[k]])), meAt);
  if (profile?.ship) profile.ship.wanted = !!VOYAGE && profile.sides?.bounty > 0;   // the price on her head (src/sim/sides.js)
  const own = statusesOf(profile?.ship, true, ownTimers);
  if (own.length && meView && !profile.ship.sinking) {
    const lh = meView.ship.info.masthead + 10;
    const [x, y] = renderer.project(cam, meView.x, meView.y, lh);
    const el = label();
    el.classList.remove('port');
    el.name.hidden = el.sub.hidden = el.bar.hidden = true;
    showStatuses(el, own, profile.ship, true);
    el.style.transform = `translate(${Math.round(x * k)}px, ${Math.round(y * k)}px) translate(-50%, -100%)`;
  }
  for (const [id, v] of views) {
    if (id === shipId || v.sunk > 30 || (v.fade ?? 1) < 0.15) continue;
    const s = v.ship;
    const lh = s.info.masthead + 10;
    const [x, y] = renderer.project(cam, v.x, v.y, lh - Math.min(v.sunk, lh));
    if (x < -40 || y < -20 || x > W + 40 || y > H + 60) continue;
    const el = label();
    if ((v.fade ?? 1) < 1) el.style.opacity = v.fade.toFixed(2);   // in and out of the mist with her
    el.classList.remove('port');
    const info = names.get(id);
    const f = FACTIONS[s.faction] || FACTIONS.none;
    const mine = s.prize && profile?.prizes?.find((q) => q.id === id);   // one of our prizes, following us
    const ours = !!mine;
    const risen = profile?.fleetInfo?.risen?.includes(id);              // one of ours, her prisoners risen and running
    const mate = profile?.voyage?.party?.some((q) => q.ship === id);     // a friend of our party (World.allied): no harm between us
    const text = (info?.player ? '⚑ ' : ours ? '⚓ ' : '') + (info?.name || '');
    if (el._t !== text) { el._t = text; el.name.textContent = text; }
    const boardable = !s.sinking && !s.player && !s.prize && s.hull <= boardHull(me);
    const gold = voyage.treasure?.id === id;   // the treasure galleon (src/sim/voyage.js)
    const sub = (gold && s.struck && !s.sinking && !ours ? 'Treasure galleon · ' : '') + (s.sinking ? 'Sinking' : mate ? 'Your party' + (s.fire > 0 ? ' · afire' : '') : ours ? 'Your prize' + (mine.unrest >= UNREST_WARN ? ' · trouble below' : '') : risen ? 'Risen against you' + (boardable ? ' · board her (T)' : '') : s.prize ? 'A prize' : s.struck ? 'Struck her colors' + (boardable ? ' · can be boarded (T)' : '')
      : (gold ? 'Treasure galleon' : s.outlaw ? 'Outlaw' : info?.player && info.title ? sideTitle(s.faction, info.title) : f.short) + (info?.bounty && !s.sinking ? ` · wanted, ${info.bounty} gold` : '') + (s.fire > 0 ? ' · afire' : '') + (boardable ? ' · can be boarded (T)' : ''));
    if (el._s !== sub) { el._s = sub; el.sub.textContent = sub; }
    el.style.color = mate ? PARTY_COLOR : ours ? (mine.unrest >= UNREST_WARN ? '#e0a050' : '#8fd08a') : risen ? '#e06048' : f.color;
    const fxt = shipFx.get(id);
    showStatuses(el, statusesOf(s, false, fxt && timersNow(Object.fromEntries(FX_FIELDS.map((k, i) => [k, fxt[i]])), shipFxAt)), s, false);
    const hurt = s.hull < 99 && !s.sinking;
    el.bar.hidden = !hurt;
    if (hurt) el.bar.firstChild.style.width = Math.round(s.hull) + '%';
    el.style.transform = `translate(${Math.round(x * k)}px, ${Math.round(y * k)}px) translate(-50%, -100%)`;
  }
  for (const p of ports) {
    if (Math.abs(p.x - cam.x) > 1500 || Math.abs(p.y - cam.y) > 1500) continue;
    const [x, y] = renderer.project(cam, p.fort.x, p.fort.y, 20);
    if (x < -60 || y < -20 || x > W + 60 || y > H + 40) continue;
    const el = label();
    el.classList.add('port');
    const owner = portOwner(p.control);
    const text = p.name;
    if (el._t !== text) { el._t = text; el.name.textContent = text; }
    const sub = owner === 'neutral' ? 'Free port' : owner === 'crown' ? 'Held for the Crown' : 'Pirate haven';
    if (el._s !== sub) { el._s = sub; el.sub.textContent = sub; }
    el.style.color = owner === 'crown' ? FACTIONS.crown.color : owner === 'pirate' ? '#f3e9cf' : '#e8b84a';
    el.bar.hidden = true;
    el.style.transform = `translate(${Math.round(x * k)}px, ${Math.round(y * k)}px) translate(-50%, -100%)`;
  }
  for (const q of voyage.sites) {
    if (Math.abs(q.fx - cam.x) > 1500 || Math.abs(q.fy - cam.y) > 1500) continue;
    if (q.kind === 'tribe' && !profile?.voyage?.found?.includes(q.id)) continue;      // not named till she has sighted it
    const [x, y] = renderer.project(cam, q.fx, q.fy, q.kind === 'castle' ? 40 : SITE_KINDS[q.kind]?.settled ? 22 : 30);
    if (x < -60 || y < -20 || x > W + 60 || y > H + 40) continue;
    const el = label();
    el.classList.add('port');
    const title = siteTitle(q);
    if (el._t !== title) { el._t = title; el.name.textContent = title; }
    const sub = siteWords(q);
    if (el._s !== sub) { el._s = sub; el.sub.textContent = sub; }
    el.style.color = SITE_KINDS[q.kind]?.native ? '#d9cf9a' : SITE_KINDS[q.kind]?.settled ? (profile?.voyage?.unwelcome?.includes(q.id) ? '#e0866e' : '#f3e9cf') : q.hp > 0 ? FACTIONS.crown.color : '#e8b84a';
    const walls = q.hpMax > 0 && q.hp > 0 && q.hp < q.hpMax;
    el.bar.hidden = !walls;
    if (walls) el.bar.firstChild.style.width = Math.round(q.hp / q.hpMax * 100) + '%';
    el.style.transform = `translate(${Math.round(x * k)}px, ${Math.round(y * k)}px) translate(-50%, -100%)`;
  }
  for (const e of voyage.edges) {
    if (Math.abs(e.x - cam.x) > 1500 || Math.abs(e.y - cam.y) > 1500) continue;
    const [x, y] = renderer.project(cam, e.x, e.y, 0);
    if (x < -60 || y < -20 || x > W + 60 || y > H + 40) continue;
    const el = label();
    el.classList.add('port');
    if (el._t !== e.name) { el._t = e.name; el.name.textContent = e.name; }
    const soon = closesIn(e);
    const sub = e.closed ? 'Closed: no way out here' : soon !== null ? `Way out · closes in ${clock(soon)}` : 'Way out: hold here 10 s';
    if (el._s !== sub) { el._s = sub; el.sub.textContent = sub; }
    el.style.color = e.closed ? '#e06048' : soon !== null ? '#e8b84a' : '#8fd08a';
    el.bar.hidden = true;
    el.style.transform = `translate(${Math.round(x * k)}px, ${Math.round(y * k)}px) translate(-50%, -100%)`;
  }
  const mine = profile?.base?.id;
  for (const b of bases.values()) {
    if (Math.abs(b.x - cam.x) > 1500 || Math.abs(b.y - cam.y) > 1500) continue;
    const [x, y] = renderer.project(cam, b.x, b.y, 26);
    if (x < -60 || y < -20 || x > W + 60 || y > H + 40) continue;
    const el = label();
    el.classList.add('port');
    const text = b.id === mine ? 'Your shipyard' : `${b.name}’s shipyard`;
    if (el._t !== text) { el._t = text; el.name.textContent = text; }
    const f = FACTIONS[b.faction] || FACTIONS.none;
    const sub = b.id === mine ? 'Home' : f.short;
    if (el._s !== sub) { el._s = sub; el.sub.textContent = sub; }
    el.style.color = b.id === mine ? '#6fd0f0' : f.color;
    el.bar.hidden = true;
    el.style.transform = `translate(${Math.round(x * k)}px, ${Math.round(y * k)}px) translate(-50%, -100%)`;
  }
  for (let i = n; i < labelPool.length; i++) labelPool[i].hidden = true;
  statusTip.update();
}

/**
 * On a voyage, whatever the pointer rests on (a site, a hamlet, a wreck,
 * castaways, a way out) is outlined in gold where it is drawn, and a card
 * says what it is and what can be done there (src/client/poi.js).
 */
const poiCardEl = $('poiCard');
let hoverHtml = '', hovered = null;
/**
 * Any ship in sight is picked out the same way: outlined in gold while the pointer is on her, and clicked, she stays
 * outlined and her card comes up (drawBoard, src/client/shipcard.js) until a left click anywhere else. So does a place
 * (a town, a fort, a derelict, castaways, a way out) clicked: its card stays up, with buttons for what can be done there.
 * pin: { ship: id } or { poi: hit }, or null.
 */
let shipHover = null, pin = null, confirmScuttle = null;
function findHover(renderer) {
  const busy = !mouse || !mouseOnSea || !toWorld || aiming || drag?.moved > 4 || inside?.active || map?.open || inventory?.open || shipyard?.open;
  hovered = null; shipHover = null;
  if (busy) return;
  // the ship under the pointer: of two, the one whose middle it is nearer
  let best = Infinity;
  for (const [id, v] of views) {
    if (id === shipId || v.sunk > 30 || (v.fade ?? 1) < 0.15 || !pointerOnShip(renderer, id)) continue;
    const [x, y] = renderer.project(cam, v.x, v.y, v.ship.half * 0.4), k = renderer.scale / Math.min(window.devicePixelRatio || 1, 2);
    const r = canvas.getBoundingClientRect(), dd = Math.hypot(r.left + x * k - mouse.x, r.top + y * k - mouse.y);
    if (dd < best) { best = dd; shipHover = id; }
  }
  if (shipHover != null) return;
  if (!VOYAGE) return;
  const [wx, wy] = toWorld(mouse.x, mouse.y);
  hovered = pickPoi(wx, wy, { sites: voyage.sites, edges: voyage.edges, hamlets: voyage.hamlets, flotsam, crates });
}
/** What to draw a line round: the ship hovered or picked, and the stacks of what is hovered, or a raft's dots. */
function hoverOutline(renderer, t) {
  const ships = [...new Set([shipHover, pin?.ship])].filter((id) => id != null && views.has(id)).flatMap((id) => views.get(id).stacks);
  const o = poiOutline(renderer, t, hovered), q = pin?.poi && pin.poi !== hovered ? poiOutline(renderer, t, pin.poi) : null;
  const stacks = [...(o?.stacks || []), ...(q?.stacks || []), ...ships];
  if (!stacks.length && !o?.dots && !q?.dots) return null;
  return { stacks, dots: o?.dots || q?.dots };
}
function poiOutline(renderer, t, h = hovered) {
  if (!h) return null;
  if (h.kind === 'site') return { stacks: siteStacks(h.ref) };
  if (h.kind === 'hamlet') return { stacks: h.ref.stacks || [] };
  if (h.kind === 'wreck') return h.ref.stack ? { stacks: [h.ref.stack] } : null;
  if (h.kind === 'crate') {      // its stack, or the same two blocks it is drawn with when there is none (draw())
    const cs = crateStack(h.ref, t);
    if (cs) return { stacks: [cs] };
    const bob = Math.sin(t * 2 + h.ref.id) * 0.4, [x, y] = renderer.project(cam, h.ref.x, h.ref.y, 1 + bob);
    outlineDots.clear();
    outlineDots.add(Math.round(x) + 0.5, Math.round(y) + 0.5, 2.2, 1.8, 1, 1, 1, 1);
    outlineDots.add(Math.round(x) + 0.5, Math.round(y) - 0.5, 1.4, 0.8, 1, 1, 1, 1);
    return { dots: outlineDots };
  }
  if (h.kind === 'castaways') {
    outlineDots.clear();
    flotsam.raft(h.ref, (x, y, z, c, r = 0.48) => { const [sx, sy] = renderer.project(cam, x, y, z); outlineDots.add(sx, sy, r, r, 1, 1, 1, z); }, t);
    return { dots: outlineDots };
  }
  return null;     // a way out is open water: the card is enough
}
/**
 * The search under way, if any: which loot, and how far along (0 to 1). The server's figure comes a few times a second,
 * so it is run on by the clock between them, for a bar that fills smoothly.
 */
const searchClock = { id: null, left: 0, at: 0 };
function searching() {
  const l = profile?.inside ? null : profile?.nearbyLoot?.find((q) => q.left != null);
  if (!l) { searchClock.id = null; return null; }
  const now = Date.now() / 1000;
  if (l.id !== searchClock.id || l.left !== searchClock.left) Object.assign(searchClock, { id: l.id, left: l.left, at: now });
  return { id: l.id, done: Math.max(0, Math.min(1, 1 - (searchClock.left - (now - searchClock.at)) / SEARCH_TIME)) };
}
/**
 * A bar over the floating cargo being searched, filling as the search goes on; while its hover card is up, the card's own
 * bar is the one shown (drawHover runs first).
 */
const searchBarEl = $('searchBar');
function drawSearchBar(renderer) {
  const q = searching(), c = q && !inside?.active && crates.find((k) => k.id === q.id);
  if (!c || (!poiCardEl.hidden && poiCardEl.querySelector('.search-bar'))) { searchBarEl.hidden = true; return; }
  const k = renderer.scale / Math.min(window.devicePixelRatio || 1, 2), [x, y] = renderer.project(cam, c.x, c.y, 1);
  searchBarEl.hidden = false;
  searchBarEl.style.transform = `translate(${Math.round(x * k)}px, ${Math.round(y * k - 14)}px) translate(-50%, -100%)`;
  searchBarEl.firstChild.style.width = (q.done * 100).toFixed(1) + '%';
}
function drawHover(renderer) {
  // what is pinned has its card below already (drawBoard): no second one by the pointer
  const same = pin?.poi && hovered && pin.poi.kind === hovered.kind && pin.poi.ref === hovered.ref;
  const card = hovered && !same && describePoi(hovered, { me, profile, landRange: LAND_RANGE, landSpeed: LAND_SPEED, closesIn });
  if (!card) { poiCardEl.hidden = true; hoverHtml = ''; return; }
  const k = renderer.scale / Math.min(window.devicePixelRatio || 1, 2);
  const [x, y] = renderer.project(cam, hovered.x, hovered.y, hovered.z);
  const rx = hovered.r * k;
  const html = poiCard(card, esc);
  if (html !== hoverHtml) { hoverHtml = html; poiCardEl.innerHTML = html; }
  if (card.progress) { const fill = poiCardEl.querySelector('.search-bar i'), q = searching(); if (fill) fill.style.width = ((q?.done || 0) * 100).toFixed(1) + '%'; }
  poiCardEl.hidden = false;
  const w = poiCardEl.offsetWidth, h = poiCardEl.offsetHeight;
  let cx = x * k + rx + 14, cy = y * k - h / 2;
  if (cx + w > window.innerWidth - 8) cx = x * k - rx - 14 - w;
  cy = clamp(cy, 8, window.innerHeight - h - 8);
  poiCardEl.style.transform = `translate(${Math.round(cx)}px, ${Math.round(cy)}px)`;
}

// ---------------------------------------------------------------------------
// Voyages
// ---------------------------------------------------------------------------
/** The way off the voyage's chart nearest a point, of those still open. */
function nearestWayOut(x, y) {
  let best = null, bd = Infinity;
  for (const e of voyage.edges) { const d = Math.hypot(e.x - x, e.y - y); if (!e.closed && d < bd) { bd = d; best = e; } }
  return best;
}
/** Seconds till a way out closes, once the closing has been given out (src/sim/voyage.js), else null. */
function closesIn(e) {
  const left = profile?.voyage?.left;
  return e.closed || !e.warned || e.shutLeft == null || left == null ? null : Math.max(0, left - e.shutLeft);
}
/** A site's name as a title: a camp's people may be named in plain words ("charcoal burners"). */
const siteTitle = (q) => (q.name ? q.name[0].toUpperCase() + q.name.slice(1) : '');
/** A site's state, in a few words. */
function siteWords(q) {
  if (SITE_KINDS[q.kind]?.native) return `${q.noun || 'Tribe'}${profile?.voyage?.explored?.includes(q.id) ? '' : ' · explore'}`;
  if (q.sacked || (q.loot < 10 && q.people <= 0)) return 'Sacked';
  if (SITE_KINDS[q.kind]?.settled) {
    const kind = q.kind === 'town' ? 'Town' : 'Village';
    if (profile?.voyage?.unwelcome?.includes(q.id)) return `${kind} · hostile`;
    return `${kind} · trade${profile?.voyage?.explored?.includes(q.id) ? '' : ' · explore'}`;
  }
  const kind = q.kind[0].toUpperCase() + q.kind.slice(1);
  return q.hp > 0 ? `${kind} · ${Math.round(q.hp / q.hpMax * 100)}% · ${SITE_KINDS[q.kind].guns} guns` : `${kind} · silenced · ${q.loot} plunder`;
}
/** The panel on a voyage: the site she lies off, the landing party, the way out. */
/**
 * On a voyage there is no panel at the side: what used to be there is on the cards at the bottom (drawBoard). A place
 * clicked (a town, a fort, a derelict, a way out) has its card pinned with what can be done there; and while something is
 * under way (a landing party ashore, a party exploring, the boats at a derelict, the count at a way out) its card comes up
 * by itself when nothing else is pinned. These build the cards' insides.
 */
function drawVoyagePanel() {
  if (!hud.harbour.hidden) hud.harbour.hidden = true;
  harbourState = '';
}
const progress = (left, total) => `<div class="raid"><i style="width:${Math.round(100 * (1 - left / total))}%"></i></div><p>${left} s to go</p>`;
/** A way out: holding her in its ring, or kept from it by a fight. */
function exitSection() {
  const v = profile?.voyage;
  if (v?.exit?.blocked) return `<h2>${esc(v.exit.name)}</h2><p>Under fire: she can't get clear while she is in a fight with another captain. Break it off: ${v.engaged || 0} s with no shot between you, and the count can start.</p>`;
  if (v?.exit) return `<h2>${esc(v.exit.name)}</h2><p>Hold her within the ring and she is clear of the chart, haul and all.</p>`
    + `<div class="raid"><i style="width:${Math.round(100 * (1 - v.exit.left / EXIT_TIME))}%"></i></div><p>${v.exit.left} s to go · ${coinAboard()} gold in the hold</p>`;
  return '';
}
/** A derelict: salvaging her, or what it takes to. */
function wreckSection(wr) {
  const p = me, v = profile?.voyage, task = v?.task;
  let html = `<h2>The ${esc(wr.name)}</h2>`;
  if (task?.kind === 'salvage' && task.id === wr.id) return html + '<p>Your boats are picking her over. Keep her lying here.</p>' + progress(task.left, task.total);
  if (wr.emptied) return html + '<p>A derelict, picked clean. She is going down.</p>';
  if (wr.busy) return html + '<p>A derelict. Another crew is picking her over.</p>';
  const d = p ? Math.hypot(wr.x - p.x, wr.y - p.y) : Infinity, alongside = d < WRECK_REACH, still = p && p.speed <= WRECK_SPEED;
  html += `<p>A derelict, abandoned and riding low${alongside ? '' : `, ${miles(d)} off`}. There may be cargo and gold aboard her still.</p>`;
  return html + btn(!alongside ? 'Bring her alongside to salvage' : !still ? 'Heave to to salvage' : 'Send the boats across · 14 s', { c: 'salvage', id: wr.id }, '', !alongside || !still || !!task || !!v?.landing);
}
/** A town, a village or a fort: trading, hiring, patching, exploring, raiding or storming it, and a party ashore there. */
function siteSection(q) {
  const p = me, v = profile?.voyage, task = v?.task, k = SITE_KINDS[q.kind];
  const d = p ? Math.hypot(q.x - p.x, q.y - p.y) : Infinity, near = d < LAND_RANGE, slow = p && p.speed <= LAND_SPEED;
  const sh = profile?.ship, bag = profile?.inventory?.cargo || {};
  const sacked = q.sacked || (q.loot < 10 && q.people <= 0);
  const settled = !!k.settled, remembers = v?.unwelcome?.includes(q.id), unwelcome = remembers || !!v?.raided, explored = v?.explored?.includes(q.id);
  let html = `<h2>${esc(siteTitle(q))}</h2><small>${esc(q.noun || (q.kind === 'outpost' ? 'Outpost' : q.kind[0].toUpperCase() + q.kind.slice(1)))} · ${near ? 'within hail' : miles(d) + ' off'}</small>`;
  if (v?.landing && v.landing.name === q.name) {
    html += `<p>Your landing party is ashore. Keep her lying here and keep your crew alive.</p>` + progress(v.landing.left, v.landing.total);
    return html + btn('Call the party back (H)', { c: 'land' }, 'alt');
  }
  if (k.native) {
    // a tribe's camp, or the camp of others who live along a coast where no tribes did: only a party sent to explore, and a gamble
    html += `<p>A camp of huts back from the beach. They have nothing to trade and nothing worth a raid. A party sent ashore may be made welcome and come back with gifts, find the camp empty, or be driven off with men lost${v?.raided ? ': word of your raid may have reached them, and makes that likelier' : ''}.</p>`;
    if (task?.kind === 'explore' && task.id === q.id) return html + '<p>Your party is ashore at their camp. Keep her lying here.</p>' + progress(task.left, task.total);
    if (!near || !slow) return html + `<p class="hint">${near ? 'Heave to or anchor' : 'Come within hail and heave to'} to send a party ashore.</p>`;
    return html + btn(explored ? 'Explored: they have seen your people' : `Send a party ashore, unarmed · ${TRIBE.explore} s`, { c: 'explore', site: q.id }, 'alt', explored || !!task || !!v?.landing || sh.crew < 6);
  }
  if (sacked) return html + (settled ? '<p>Burned out: there is nobody left here.</p>' : '<p>Sacked: there is nothing left here.</p>');
  if (settled) {
    const m = MARKETS[q.kind];
    html += `<p>${q.kind === 'town' ? `A market town, with a yard and taverns.${q.people ? ` ${q.people} ${q.people === 1 ? 'man' : 'men'} here would go to sea.` : ''}` : 'A fishing village: it has no men to spare for the sea and no yard, but it trades.'}</p>`;
    if (task?.kind === 'explore' && task.id === q.id) html += '<p>Your party is ashore, looking about. Keep her lying here.</p>' + progress(task.left, task.total);
    else if (task?.kind === 'patch' && task.id === q.id) html += `<p>The yard is at work on her hull (${Math.round(sh.hull)}%), ${m.patch} gold a point as it is done. Keep her lying here; get under way and it stops.</p>` + progress(task.left, task.total);
    else if (q.raider) html += '<p class="hint">A landing party is fighting in its streets.</p>';
    else if (remembers) html += '<p class="hint">They remember your last visit and will not deal with you.</p>';
    else if (unwelcome) html += `<p class="hint">Word of what you did at ${esc(v.raided)} has reached them: nobody on this coast will deal with you.</p>`;
    else if (!near || !slow) html += `<p class="hint">${near ? 'Heave to or anchor' : 'Come within hail and heave to'} to trade${m.hire ? ', hire men, have her patched' : ''} or send a party to look about.</p>`;
    else {
      // the market: what they'll buy from the hold (what they want first), what they sell, hands to hire, the carpenters
      const purse = coinAboard() + (profile.gold || 0), wants = q.wants || [];
      const nameOf = (id) => esc(ITEMS[id].name.toLowerCase());
      html += `<p>${wants.length ? `Short of ${wants.map(nameOf).join(', ')}: they pay well for those.` : 'They will buy what you carry, and sell what they have.'}</p>`;
      // Selling and buying are the same tile, two to a row: the thing's picture and name, what it comes to, how many, and
      // an All at its end where there is more than one. The money tells them apart: what you'd be paid in green (+), what
      // you'd pay in red (−), each by a gold piece. `off` is why it can't be done, shown on the tile when it is grayed.
      const coin = '<i class="coin" aria-hidden="true"></i>';
      const tile = (side, id, price, count, note, cmd, all, off) => {
        const name = esc(ITEMS[id].name), what = off || (side === 'sell' ? `Sell one for ${price} gold` : `Buy one for ${price} gold`);
        const each = side === 'sell' ? `Sell all ${count}` : `Buy all ${count}, or as many as you can pay for`;
        return `<div class="deal ${side}${off ? ' off' : ''}"><button class="main" data-cmd='${JSON.stringify(cmd)}' title="${esc(what)}"${off ? ' disabled' : ''}>`
          + `<img src="assets/inventory/${iconFor(id)}.png" alt="" draggable="false">`
          + `<span class="name">${name}</span><span class="terms">${coin}<b>${side === 'sell' ? '+' : '−'}${price}</b> · ${note}</span></button>`
          + (count > 1 ? `<button class="all" data-cmd='${JSON.stringify(all)}' title="${esc(off || each)}"${off ? ' disabled' : ''}>All ${count}</button>` : '') + '</div>';
      };
      const sells = Object.entries(bag).filter(([id, n]) => n > 0 && salePrice(q, id) > 0)
        .sort(([a], [b]) => (wants.includes(b) - wants.includes(a)) || salePrice(q, b) - salePrice(q, a));
      html += '<div class="market">';
      html += `<h3><span>Sell to them</span><em>${coin}${Math.round(q.loot)} in their strongbox</em></h3>`;
      if (sells.length) {
        html += '<div class="deals">';
        for (const [id, n] of sells) {
          const price = salePrice(q, id);
          html += tile('sell', id, price, n, `${n} aboard${wants.includes(id) ? ' · <i>wanted</i>' : ''}`,
            { c: 'deal', site: q.id, act: 'sell', item: id, n: 1 }, { c: 'deal', site: q.id, act: 'sell', item: id, n }, price > q.loot && `Their strongbox holds only ${Math.round(q.loot)} gold`);
        }
        html += '</div>';
        if (sells.some(([id]) => salePrice(q, id) > q.loot)) html += `<p class="hint">The grayed ones are worth more than their strongbox holds.</p>`;
      } else html += '<p class="hint">Nothing in your hold they want to buy.</p>';
      // what they sell: the same tiles, with how many they have left
      const stock = Object.entries(q.stock || {}).filter(([, n]) => n > 0);
      html += `<h3><span>Buy from them</span><em>you have ${coin}${Math.floor(purse)}</em></h3>`;
      if (stock.length) {
        html += '<div class="deals">';
        for (const [id, n] of stock) {
          const price = buyPrice(q, id);
          html += tile('buy', id, price, n, `${n} left`, { c: 'deal', site: q.id, act: 'buy', item: id, n: 1 }, { c: 'deal', site: q.id, act: 'buy', item: id, n }, purse < price && `You have ${Math.floor(purse)} gold; one costs ${price}`);
        }
        html += '</div>';
        if (stock.some(([id]) => buyPrice(q, id) > purse)) html += `<p class="hint">The grayed ones cost more than you have.</p>`;
        html += '<p class="hint">You pay with the coin in your hold first, then your purse.</p>';
      } else html += '<p class="hint">They have nothing to sell just now.</p>';
      if (m.hire) {
        const room = Math.max(0, Math.floor(sh.crewMax - sh.crew)), can = Math.min(room, q.people, Math.floor(purse / m.hire));
        html += `<div class="row2">${btn(`Hire a man · ${m.hire}`, { c: 'deal', site: q.id, act: 'hire', n: 1 }, '', can < 1)}${can > 1 ? btn(`${Math.min(can, 5)} · ${Math.min(can, 5) * m.hire}`, { c: 'deal', site: q.id, act: 'hire', n: Math.min(can, 5) }, 'alt') : ''}</div>`;
      }
      if (m.patch) {
        // the yard: slow and dear, a point of hull at a time while she lies here
        const pts = Math.max(0, Math.ceil(m.patchTo - sh.hull)), cost = pts * m.patch, secs = Math.ceil(pts * PATCH_SECS);
        html += btn(pts > 0 ? `Have the yard patch her to ${m.patchTo}% · ${secs} s · ${cost}` : sh.hull >= 99 ? 'Her hull is sound' : `Patched as far as the yard can (${m.patchTo}%)`, { c: 'deal', site: q.id, act: 'patch' }, '', pts <= 0 || purse < m.patch || !!task);
      }
      html += '</div>';
      html += btn(explored ? 'Explored: nothing more to see' : `Send a party to look about · ${m.explore} s`, { c: 'explore', site: q.id }, 'alt', explored || !!task || sh.crew < 6);
    }
    if (!task && !q.raider) {
      html += btn(near ? `Raid it · land an armed party · ${k.storm} s` : 'Bring her in closer to raid', { c: 'land' }, 'crown', !near || !slow);
      html += `<p class="hint">About <i class="coin" aria-hidden="true"></i>${Math.round(q.loot)} in its strongbox, but its people fight, and once you raid it no village or town on this coast will deal with you.</p>`;
    }
    return html;
  }
  if (q.hp > 0) {
    html += `<p>${k.guns} guns behind ${q.walls === 'laterite' ? 'red stone' : q.walls} walls, reaching ${miles(k.range)}. Batter them silent from the water, then land a party.</p>`;
    html += `<div class="fill"><i style="width:${Math.round(q.hp / q.hpMax * 100)}%"></i></div>`;
    return html + `<p class="hint">About ${q.loot} in plunder${q.people ? `, and ${q.people} prisoner${q.people === 1 ? '' : 's'} in the cells who would sign on with you` : ''}.</p>`;
  }
  html += `<p>Her guns are silent. The garrison is still in there. About ${q.loot} in plunder${q.people ? `, and ${q.people} ${q.people === 1 ? 'prisoner to free' : 'prisoners to free'}` : ''}.</p>`;
  html += btn(near ? `Land a party · ${k.storm} s` : 'Bring her in closer to land', { c: 'land' }, 'crown', !near || !slow);
  return html + `<p class="hint">${near && !slow ? 'Heave to or anchor first. ' : ''}The fight ashore costs crew; under a fifth of your men left and they are thrown back. Patrols nearby will come for you.</p>`;
}
/** What is under way on a voyage, for its card when nothing is pinned: { html, key } or null. */
function activityCard() {
  const v = profile?.voyage;
  if (!VOYAGE || !v || v.done) return null;
  let html = '';
  if (v.exit) html = exitSection();
  else if (v.landing) { const q = voyage.sites.find((z) => z.name === v.landing.name); if (q) html = siteSection(q); }
  else if (v.task?.kind === 'explore' || v.task?.kind === 'patch') { const q = voyage.sites.find((z) => z.id === v.task.id); if (q) html = siteSection(q); }
  else if (v.task?.kind === 'salvage') { const wr = flotsam.wrecks.get(v.task.id); if (wr) html = wreckSection(wr); }
  return html ? { key: html, html } : null;
}
const btn = (label, cmd, cls = '', disabled = false) => `<button data-cmd='${JSON.stringify(cmd)}' class="${cls}"${disabled ? ' disabled' : ''}>${label}</button>`;

function openInventory(tab, trader) {
  if (!inventory) return;
  inventory.tab = tab; inventory.selected = null;
  if (trader) { inventory.trader = trader; inventory.traderSection = 'stock'; inventory.category = 'All'; inventory.destination = 'stash'; }
  if (!inventory.open) inventory.toggle();
  sound.ui('paper', 0.7);
}

// Selecting a chart pin never deploys a vessel. Keep the choice while the captain visits the loadout.
const voyagePicker = $('voyages');
/**
 * Who else would sail each voyage: alone offline or as a guest; signed in, the sitting the captain would join, shared
 * with other beginners while she sails the beginner boat (server.js poolOf), its numbers asked for as the chart opens.
 */
let seas = null, chartView = null;
function seaFor(m) {
  if (net?.mode === 'offline') return null;
  if (!sessionSecret()) return { shared: false };
  // the server's word, asked again each time the chart opens (a party's pool is the whole party's); till then, a guess
  if (!seas?.shared) return { shared: true, pool: (profile?.fleet?.activeId ?? 'starter') === 'starter' ? 'beginner' : 'open' };
  const got = seas.maps.find((x) => x.id === m.id);
  return { shared: true, pool: seas.pool, party: !!seas.party, captains: got?.captains || 0, room: got?.room, mates: got?.mates || [] };
}
async function askSeas() {
  const secret = sessionSecret();
  seas = null;
  if (net?.mode === 'offline' || !secret) return;
  try {
    const r = await fetch('/voyages', { headers: { authorization: 'Bearer ' + secret }, cache: 'no-store' });
    if (!r.ok) return;
    seas = await r.json();
  } catch { return; }
  if (!voyagePicker.open) return;
  if (selectedMap) { const q = voyagePicker.querySelector('.company'), info = chartDetails(selectedMap); if (q) q.lastElementChild.textContent = info.line; const head = voyagePicker.querySelector('.players'); if (head) head.textContent = info.players; }
  else chartView?.refresh();
}
const chartDetails = m => voyageDetails(m, net?.mode === 'offline' ? Number(params.get('minutes')) : undefined, seaFor(m));
let selectedMap = null, reviewKey = '', reviewShip = null;
const loadoutKey = (p) => JSON.stringify([p.fleet?.activeId, p.ship.loadout, p.inventory.layout, p.ship.crew, Math.ceil(p.ship.hull)]);
function reviewVoyage(m) {
  voyagePicker.classList.remove('chart-open');
  voyagePicker.classList.add('review-open');
  selectedMap = m;
  reviewKey = loadoutKey(profile);
  voyagePicker.innerHTML = departureReview(m, profile, esc, chartDetails(m));
  // her portrait as she will sail (the ledger's, src/client/shipview.js) and the corner of the chart she is bound for
  reviewShip ||= new ShipPortrait();
  voyagePicker.querySelector('[data-stage]').append(reviewShip.el);
  reviewShip.update(profile.ship, {}, { home: false });
  voyagePicker.querySelector('[data-chart]').append(chartVignette(m));
  voyagePicker.scrollTop = 0;
  voyagePicker.querySelector('h2').focus({ preventScroll: true });
}
function chooseMap(previous) {
  selectedMap = null;
  voyagePicker.classList.remove('review-open');
  voyagePicker.classList.add('chart-open');
  voyagePicker.scrollTop = 0;
  chartView = mountVoyageMap(voyagePicker, { maps: MAPS, previous: previous?.id, details: chartDetails });
}
/**
 * The sides at home (src/client/sides.js): the Crown's agent, the Brethren's agent and the notice board, each a
 * panel over the yard. Redrawn only when what it shows changes.
 */
const sidesPanel = document.getElementById('sides');
// the party (src/client/party.js): friends to sail with, from the hideout
const party = partyPanel(document.getElementById('party'), { sound, onLogin: () => { location.href = menuURL(); } });
function openParty() {
  if (VOYAGE || !profile?.inside) return toast('That is done at home.');
  held.clear(); inside?.keys.clear(); sound.ui('page', 0.8);
  party.open();
}
let sidesOpen = null, sidesKey = '', tallyBoard;
function openSides(id) {
  if (VOYAGE || !profile?.inside) return toast('That is done at home.');
  held.clear(); inside?.keys.clear(); sound.ui('page', 0.8);
  sidesOpen = id; sidesKey = '';
  if (id === 'board') { tallyBoard = undefined; net?.send({ t: 'cmd', c: 'tally' }); }
  sidesPanel.hidden = false;
  sidesPanel.style.margin = sidesPanel.style.maxHeight = '';
  if (!sidesPanel.open) sidesPanel.showModal();
  drawSides();
  // it opens in the middle of the screen and then keeps its top there: joining or leaving a side changes the lines
  // at its foot, without moving the lines above them
  const top = Math.round(sidesPanel.getBoundingClientRect().top);
  sidesPanel.style.margin = `${top}px auto auto`;
  sidesPanel.style.maxHeight = `calc(100vh - ${top + 12}px)`;
  sidesPanel.querySelector('h2')?.focus();
}
function closeSides() {
  if (!sidesPanel.open) return;
  sidesPanel.close(); sidesPanel.hidden = true; sidesOpen = null; sound.ui('page', 0.8);
}
function drawSides() {
  if (!sidesOpen || !profile) return;
  const key = JSON.stringify([sidesOpen, profile.sides, profile.gold, profile.inventory?.stash?.letter_marque || 0, tallyBoard]);
  if (key === sidesKey) return;
  sidesKey = key;
  sidesPanel.innerHTML = `<button class="close" data-close aria-label="Close" title="Close (Esc)">×</button>` + sidePanel(sidesOpen, profile, tallyBoard);
  sidesPanel.querySelector('h2')?.setAttribute('tabindex', '-1');
}
sidesPanel.addEventListener('cancel', (e) => { e.preventDefault(); closeSides(); });
sidesPanel.addEventListener('click', (e) => {
  if (e.target.closest('[data-close]')) return closeSides();
  const b = e.target.closest('button[data-side]:enabled');
  if (b && net) { net.send({ t: 'cmd', c: 'side', ...JSON.parse(b.dataset.side) }); sound.ui('click'); }
});
sidesPanel.addEventListener('change', (e) => {
  if (e.target.matches('[data-web]') && net) net.send({ t: 'cmd', c: 'side', do: 'web', hide: !e.target.checked });
});
// her record card, under the badge in the top bar, while the pointer is on it or it has the focus
const sideCard = document.getElementById('sideCard');
function showSideCard(on) {
  if (!on || !profile?.sides) { sideCard.hidden = true; return; }
  sideCard.innerHTML = recordCard(profile);
  const r = hud.fac.getBoundingClientRect();
  sideCard.hidden = false;
  sideCard.style.left = `${Math.round(Math.max(8, Math.min(innerWidth - sideCard.offsetWidth - 8, r.left + r.width / 2 - sideCard.offsetWidth / 2)))}px`;
  sideCard.style.top = `${Math.round(r.bottom + 10)}px`;
}
hud.fac.tabIndex = 0;
hud.fac.setAttribute('role', 'button');
hud.fac.setAttribute('aria-label', 'Your side, standing and notoriety');
hud.fac.addEventListener('pointerenter', () => showSideCard(true));
hud.fac.addEventListener('pointerleave', () => showSideCard(false));
hud.fac.addEventListener('focus', () => showSideCard(true));
hud.fac.addEventListener('blur', () => showSideCard(false));

function toggleVoyages() {
  if (voyagePicker.open) { voyagePicker.close(); voyagePicker.hidden = true; sound.ui('page', 0.8); return; }
  if (VOYAGE || !profile?.inside || profile.ship.sinking) return toast('Choose a voyage at your shipyard.');
  held.clear(); inside?.keys.clear(); sound.ui('page', 0.8);
  voyagePicker.hidden = false;
  voyagePicker.showModal();
  askSeas();
  if (selectedMap) reviewVoyage(selectedMap); else chooseMap();
}
voyagePicker.addEventListener('cancel', (e) => { e.preventDefault(); toggleVoyages(); });
voyagePicker.addEventListener('click', (e) => {
  const b = e.target.closest('button:enabled');
  if (!b) return;
  const d = b.dataset;
  if ('close' in d) return toggleVoyages();
  if ('change' in d) return chooseMap(selectedMap);
  if (d.voyage) return reviewVoyage(MAP_BY_ID[d.voyage]);
  if ('loadout' in d || 'supplies' in d) {
    toggleVoyages();
    if ('supplies' in d) openInventory('merchant', 'inez');
    else { openInventory('stash'); inventory.focusPane('ship'); }
    return;
  }
  if (!selectedMap || !profile.inside || profile.ship.sinking) return;
  if ('pack' in d) {
    const { pack, empty } = manifestFor(profile);
    if (!pack?.fits || !empty) return reviewVoyage(selectedMap);
    b.disabled = true; b.textContent = 'Packing…';
    voyagePicker.querySelector('[data-sail]').disabled = true;
    net?.send({ t: 'cmd', c: 'inventory', action: 'load', item: pack.item, index: pack.index });
  } else if ('sail' in d && e.detail < 2 && !voyagePicker.querySelector('[data-pack]:disabled')) {
    b.disabled = true;
    sailTo(selectedMap.id);
  }
});
/** Leave for a voyage map, or (with no id) home to the cove: the page reloads there, keeping test flags. */
function sailTo(id) {
  sound.ui('bell', 0.8);
  const q = new URLSearchParams(location.search);
  // the ship that sails is the one fitted out at the cove, not one asked for in the address
  for (const k of ['voyage', 'name', 'at', 'region', 'sea', 'home', 'ship']) q.delete(k);
  if (id) q.set('voyage', id); else q.set('home', '');
  // the same captain on the next page, straight in (not the opening chart), under the name they already sail by
  q.set('name', profile?.name || params.get('name') || localStorage.getItem('pirate.name') || 'Captain');
  const s = q.toString();
  location.href = location.pathname + (s ? '?' + s.replace(/=(&|$)/g, '$1') : '');
}
// ---------------------------------------------------------------------------
// The debug panel (B), in a session launched from the menu with &debug
// ---------------------------------------------------------------------------
/** The condition the debug panel's equipment comes in (GRADES), and how it groups what it offers. */
let dbgGrade = 2;
const DEBUG_GROUPS = [['Guns', (it) => it.kind === 'battery'], ['Hull', (it) => it.slot === 'hull'], ['Rigging', (it) => it.slot === 'rig'],
  ['Deck guns', (it) => it.slot === 'guns'], ['Crew', (it) => it.slot === 'crew'], ['Hold', (it) => it.slot === 'hold'], ['Parts', (it) => it.kind === 'part'], ['Supplies', (it) => it.kind === 'consumable'], ['Trade goods', (it) => it.kind === 'loot']];
function toggleDebugPanel() {
  const el = document.getElementById('debugPanel');
  if (!DEBUG) { toast('Debug tools: launch from the menu with the debug panel ticked'); return; }
  if (!el.hidden) { el.hidden = true; sound.ui('page', 0.6); return; }
  if (shipyard?.open) shipyard.close();
  const cur = me?.cls, here = VOYAGE ? VOYAGE.id : 'home', ashore = !!inside?.active;
  const mapName = (id) => (id === 'home' ? 'Your shipyard' : MAP_BY_ID[id].name);
  el.innerHTML = '<h2>Debug: ship, map and equipment</h2>'
    + '<p class="hint">Change ship on the spot: she is swapped in where she lies, sound, with her standard guns. Change map and the page reloads on it in the same ship.</p>'
    + `<h3>Ship · now ${esc(cur ? CLASSES[cur].name : '–')}</h3><div class="row">`
    + Object.keys(CLASSES).map((k) => `<button data-dbg-ship="${k}" class="${k === cur ? 'on' : ''}">${esc(CLASSES[k].name)}${CLASSES[k].npc ? ' (NPC)' : ''}</button>`).join('')
    + `</div><h3>Map · now ${esc(mapName(here))}</h3><div class="row">`
    + MENU_MAPS.map((id) => `<button data-dbg-map="${id}" class="${id === here ? 'on' : ''}">${esc(mapName(id))}</button>`).join('')
    + '</div>' + (ashore ? '' : '<h3>Boarding · a crippled ship alongside, ready to board (T)</h3><div class="row">'
    + [['trader', 'Merchantman'], ['navy', 'Warship'], ['raider', 'Pirate']].map(([r, n]) => `<button data-dbg-board="${r}">${n}</button>`).join('')
    + '</div><h3>Loot · floating cargo just ahead, to sail over</h3><div class="row"><button data-dbg-loot>Floating loot</button><button data-dbg-wreck>Wreck to search</button></div>'
      + '<h3>Weather · fog rolls in for two minutes; again to clear it</h3><div class="row"><button data-dbg-fog>Fog</button></div>')
    + '<h3>Contracts · every one open with the traders done, to claim at home</h3><div class="row"><button data-dbg-contracts>Finish contracts</button></div>'
    + '<h3>Shot · 3 round, 1 chain, 1 grape, 2 swivel, 1 of mortar shells: into the hold at sea, the storehouse at home</h3><div class="row"><button data-dbg-ammo>Default ammo</button>'
    + `</div><h3>Assortment · a random mix of plunder, shot, planks, stores, guns, fittings, parts${ashore ? '' : ' and coin'}, into the ${ashore ? 'storehouse' : 'hold'}</h3><div class="row"><button data-dbg-assort>Assorted items</button>`
    + `</div><h3>Equipment, parts and goods · one at a time, into the ${ashore ? 'storehouse' : 'hold'}</h3><div class="row">`
    + [[1, 'Worn'], [2, 'Sound'], [3, 'Pristine']].map(([g, n]) => `<button data-dbg-grade="${g}" class="${g === dbgGrade ? 'on' : ''}">${n}</button>`).join('')
    + '</div>' + DEBUG_GROUPS.map(([h, test]) => {
      const ids = debugItems().filter((id) => test(ITEMS[id]));
      return ids.length ? `<div class="row dbgItems"><span>${h}</span>` + ids.map((id) => `<button data-dbg-item="${id}">${esc(ITEMS[id].name)}</button>`).join('') + '</div>' : '';
    }).join('')
    + '<div class="foot">' + (VOYAGE ? '<button data-dbg-home>Home to the shipyard</button>' : '') + '<button data-dbg-menu>Main menu</button><button data-dbg-close>Close (B)</button></div>';
  el.hidden = false;
  sound.ui('page', 0.6);
}
document.getElementById('debugPanel').addEventListener('click', (e) => {
  const t = e.target.closest('button');
  if (!t) return;
  const el = document.getElementById('debugPanel');
  if (t.dataset.dbgShip) {
    net?.send({ t: 'cmd', c: 'debugShip', cls: t.dataset.dbgShip });
    sound.ui('hammer', 0.8);
    el.hidden = true;
  } else if (t.dataset.dbgFog !== undefined) {
    net?.send({ t: 'cmd', c: 'debugFog' });
    el.hidden = true;
  } else if (t.dataset.dbgContracts !== undefined) {
    net?.send({ t: 'cmd', c: 'debugContracts' });
    el.hidden = true;
  } else if (t.dataset.dbgLoot !== undefined) {
    net?.send({ t: 'cmd', c: 'debugLoot' });
    el.hidden = true;
  } else if (t.dataset.dbgAssort !== undefined) {
    net?.send({ t: 'cmd', c: 'debugAssortment' });
    sound.ui('hammer', 0.8);
    el.hidden = true;
  } else if (t.dataset.dbgAmmo !== undefined) {
    net?.send({ t: 'cmd', c: 'debugAmmo' });
    sound.ui('hammer', 0.8);
    el.hidden = true;
  } else if (t.dataset.dbgGrade) {
    dbgGrade = Number(t.dataset.dbgGrade);
    for (const b of el.querySelectorAll('[data-dbg-grade]')) b.classList.toggle('on', b === t);
    sound.ui('page', 0.4);
  } else if (t.dataset.dbgItem) {
    // the panel stays open, to hand over several
    net?.send({ t: 'cmd', c: 'debugItem', item: t.dataset.dbgItem, grade: dbgGrade });
    sound.ui('hammer', 0.6);
  } else if (t.dataset.dbgWreck !== undefined) {
    net?.send({ t: 'cmd', c: 'debugWreck' });
    el.hidden = true;
  } else if (t.dataset.dbgBoard) {
    net?.send({ t: 'cmd', c: 'debugBoardable', role: t.dataset.dbgBoard });
    el.hidden = true;
  } else if (t.dataset.dbgMap) {
    sound.ui('bell', 0.8);
    // the same ship, name and test flags on the new map
    location.href = sessionURL({ map: t.dataset.dbgMap, ship: me?.cls || params.get('ship'), name: profile?.name || params.get('name') || localStorage.getItem('pirate.name') || 'Captain',
      debug: true, offline: params.has('offline') });
  } else if ('dbgHome' in t.dataset) { el.hidden = true; actions.goHome(); }
  else if ('dbgMenu' in t.dataset) location.href = menuURL();
  else if ('dbgClose' in t.dataset) { el.hidden = true; sound.ui('page', 0.6); }
});
if (DEBUG) {
  $('debugBox').hidden = false;
  document.getElementById('debugBtn').hidden = false;
  document.getElementById('goHome').hidden = !VOYAGE;     // only on a voyage: at the cove she is home already
  for (const el of document.querySelectorAll('.debugOnly')) el.hidden = false;
}

/** How the voyage ended for us. Sent home by the debug order, she goes straight to the cove. */
let goingHome = -1e9;
function voyageEnd(ev) {
  if (inventory?.open) inventory.toggle();
  if (map?.open) map.toggle();
  if (performance.now() - goingHome < 10000 && ev.result === 'escaped') { sailTo(null); return; }
  const el = document.getElementById('voyageEnd');
  const title = { escaped: 'Clear away!', sunk: 'She went down', lost: 'Too late', abandoned: 'Voyage given up' }[ev.result] || 'The voyage is over';
  const words = {
    escaped: `You got out of ${VOYAGE.name} with <b>${ev.haul.toLocaleString('en')}</b> gold, now in your purse. She takes home what is in her hold.`,
    sunk: 'She went to the bottom with her gear and her hold. A boat waits for you at your shipyard.',
    lost: 'The time ran out with you still on the chart: the ship and her hold are lost. A boat waits for you at your shipyard.',
    abandoned: 'You left the voyage, and the ship and her hold with it. A boat waits for you at your shipyard.',
  }[ev.result] || '';
  const taken = ev.taken?.length ? `<p class="hint">Taken: ${ev.taken.join(', ')}.</p>` : '';
  // prizes brought out: each joined the fleet, or was sold with the fleet full; what would not go in a hold is in the storehouse
  const prize = (q) => `the ${esc(q.name)} (${CLASSES[q.cls]?.name.toLowerCase() || q.cls})`;
  const kept = (ev.prizes || []).filter((q) => q.kept), sold = (ev.prizes || []).filter((q) => !q.kept);
  const stored = (ev.prizes || []).reduce((n, q) => n + (q.stored || 0), 0);
  const prizes = (kept.length ? `<p class="hint">Joined your fleet: ${kept.map(prize).join(', ')}, with what is in ${kept.length === 1 ? 'her hold' : 'their holds'}.</p>` : '')
    + (sold.length ? `<p class="hint">Sold, your fleet being full: ${sold.map(prize).join(', ')}.</p>` : '')
    + (stored ? `<p class="hint">${stored} lot${stored === 1 ? '' : 's'} of their cargo went into your storehouse.</p>` : '');
  // contracts this voyage finished: their reputation waits for her captain at the traders
  const done = ev.contracts?.length ? `<p class="hint">Contracts done: ${ev.contracts.map((c) => `${esc(c.name)} (${esc(c.trader)})`).join(', ')}. Claim them from the traders at home.</p>` : '';
  // what moved her standing, and what word of the voyage did to her notoriety (src/sim/sides.js)
  const nt = ev.notoriety;
  const sides = (ev.sides?.length ? `<p class="hint">Standing: ${ev.sides.slice(0, 6).map(esc).join('; ')}${ev.sides.length > 6 ? `; and ${ev.sides.length - 6} more` : ''}.</p>` : '')
    + (nt?.change ? `<p class="hint">Notoriety ${nt.change > 0 ? '+' : ''}${nt.change} (now ${Math.floor(nt.now)}).${nt.rose ? ` You are ${esc(nt.rose)}: the Crown will send hunters after you.` : ''}</p>` : '');
  el.innerHTML = `<h2>${title}</h2><p>${words}</p>${taken}${prizes}${done}${sides}<p class="hint">${ev.minutes} minutes at sea${ev.sunk ? ` · ${ev.sunk} ship${ev.sunk === 1 ? '' : 's'} sunk` : ''}${ev.boarded ? ` · ${ev.boarded} carried by boarding` : ''}.</p>`
    + '<div class="row"><button data-home class="crown">Home to your shipyard</button></div>';
  el.hidden = false;
  el.oncancel = (e) => e.preventDefault();
  el.showModal();
  el.querySelector('[data-home]').onclick = () => sailTo(null);
  el.querySelector('[data-home]').focus();
  sound.ui(ev.result === 'escaped' ? 'bell' : 'page', 0.9);
}

/**
 * The boarding panel, over the toasts: a crippled ship near enough to board,
 * with the odds as the fight's sums see them; or the fight itself, our men
 * against hers. The rules are in src/sim/boarding.js.
 */
let boardState = '';
function drawBoard() {
  const b = profile?.boarding, t = !b && profile?.target;
  // a ship picked that has gone (out of sight, sunk away) or a place that is no longer there: its card goes
  if (pin?.ship != null && (!views.has(pin.ship) || views.get(pin.ship).sunk > 30 || views.get(pin.ship).lost)) pin = null;
  if (inside?.active || !VOYAGE && pin?.poi) pin = null;
  // without a mouse (a touch screen) the ship that can be boarded has her card up all the time
  const showing = b ? null : pin || (t && !mouse ? { ship: t.id } : null);
  let card = null;
  if (showing?.ship != null) {
    const v = views.get(showing.ship), info = names.get(showing.ship);
    card = v && shipCard({ id: showing.ship, ship: v.ship, name: info?.name, player: info?.player, me, profile, treasure: voyage.treasure?.id, confirm: confirmScuttle, esc });
  } else if (showing?.poi) card = poiPinned(showing.poi);
  // nothing picked: what is under way on a voyage (a party ashore, the boats at a derelict, the count at a way out)
  if (!b && !card) card = activityCard();
  const key = JSON.stringify([b, card?.key]);
  if (key === boardState) return;
  boardState = key;
  const el = hud.board;
  el.hidden = !b && !card;
  el.classList.toggle('card', !b && !!card);
  if (el.hidden) return;
  if (!b) { el.innerHTML = card.html; return; }
  const bar = (cls, f) => `<div class="bar ${cls}"><i style="width:${Math.round(Math.max(0, Math.min(1, f)) * 100)}%"></i></div>`;
  let html;
  if (b) {
    const edge = b.edge > 1.3 ? 'your sounder ship gives your men the edge' : b.edge < 0.77 ? 'her sounder ship favors her crew' : 'the ships are evenly matched';
    html = `<h2>Boarding the ${esc(b.name)}</h2>`
      + `<div class="vs">${bar('ours', b.ours / b.startOurs)}<b>${b.ours} : ${b.theirs}</b>${bar('theirs', b.theirs / b.startTheirs)}</div>`
      + `<p class="hint">Hand to hand on her deck · ${edge}</p><button class="alt" data-board>Cut the lashings (T)</button>`;
  } else {
    const odds = t.odds >= 2 ? 'good odds' : t.odds >= 1.25 ? 'fair odds' : t.odds >= 0.8 ? 'even odds' : 'poor odds';
    html = `<h2>The ${esc(t.name)} can be boarded</h2><p>Your ${t.ours} men against her ${t.theirs}: ${odds}</p>`
      + `<p class="hint">Carry her for about ${t.loot.toLocaleString('en')} in plunder, and her crew may strike and follow you as a prize.</p>`
      + `<button data-board${t.block ? ' disabled' : ''}>${t.block ? esc(t.block) : 'Board her (T)'}</button>`;
  }
  el.innerHTML = html;
}
// a left click anywhere off the sea and off her card puts the card away too
document.addEventListener('pointerdown', (e) => { if (e.button === 0 && e.target !== canvas && !hud.board.contains(e.target)) pin = null; }, true);
/**
 * Whether the mouse is over a ship as drawn: her hull's outline on the water,
 * stretched up the screen to her mastheads.
 */
function pointerOnShip(renderer, id) {
  const v = views.get(id);
  if (!v || !mouse || !mouseOnSea || !renderer) return false;
  const s = v.ship, r = canvas.getBoundingClientRect(), dpr = Math.min(window.devicePixelRatio || 1, 2);
  const mx = (mouse.x - r.left) * dpr / renderer.scale, my = (mouse.y - r.top) * dpr / renderer.scale;
  const fx = Math.cos(s.heading), fy = Math.sin(s.heading), hb = s.info.beam + 3, hl = s.half + 3;
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const [a, c, z] of [[hl, hb, 0], [hl, -hb, 0], [-hl, hb, 0], [-hl, -hb, 0], [0, 0, s.half * 1.1]]) {
    const [x, y] = renderer.project(cam, s.x + fx * a - fy * c, s.y + fy * a + fx * c, z);
    x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
  }
  return mx >= x0 && mx <= x1 && my >= y0 && my <= y1;
}
// The card's buttons change into their opposite where they stand (Board her becomes Cut the lashings, Scuttle her becomes
// Really scuttle her?), so the second click of a double click would undo or confirm what the first began: it is ignored.
let cardClickAt = -1e9;
hud.board.addEventListener('click', (e) => {
  const bt = e.target.closest('button:not(:disabled)');
  if (!bt) return;
  if (performance.now() - cardClickAt < 500) return;
  cardClickAt = performance.now();
  const d = bt.dataset;
  if (d.board !== undefined) actions.board();
  else if (d.close !== undefined) { pin = null; sound.ui('page', 0.5); }
  else if (d.hold !== undefined) { if (!inventory?.open) sound.loot.open(); inventory?.showLoot(Number(d.hold)); }
  else if (d.confirm !== undefined) confirmScuttle = Number(d.confirm);
  else if (d.cmd) { net?.send({ t: 'cmd', ...JSON.parse(d.cmd) }); sound.ui('click'); confirmScuttle = null; }
  boardState = '';
});
/**
 * A place clicked at sea, pinned: a town, village or fort and a derelict have the card with all that can be done there
 * (siteSection, wreckSection); the way out she is leaving by, its count; anything else its hover card (describePoi).
 * Looked up afresh by id each time, as what the server says of them changes.
 */
function poiPinned(hit) {
  const q = hit.ref, v = profile?.voyage;
  let inner = '';
  if (hit.kind === 'site') { const site = voyage.sites.find((z) => z.id === q.id); if (site) inner = siteSection(site); }
  else if (hit.kind === 'wreck') { const wr = flotsam.wrecks.get(q.id); if (wr) inner = wreckSection(wr); }
  else if (hit.kind === 'edge' && v?.exit && v.exit.name === q.name) inner = exitSection();
  if (!inner) {
    const c = describePoi(hit, { me, profile, landRange: LAND_RANGE, landSpeed: LAND_SPEED, closesIn });
    if (!c) return null;
    inner = poiCard(c, esc).replace('<h3>', '<h2>').replace('</h3>', '</h2>');
  }
  const html = `<button class="close" data-close aria-label="Close" title="Close (X or Esc)">×</button>` + inner;
  return { key: html, html };
}

/** The harbour panel: what a captain can do in port. Rebuilt only when something on it changes. */
let harbourState = '';
function drawHarbour() {
  if (VOYAGE) return drawVoyagePanel();
  if (!profile?.atPort && (profile?.atBase || profile?.raid)) return drawBase();
  const pid = profile?.atPort;
  const port = pid && ports.find((p) => p.id === pid);
  const key = port ? [pid, profile.gold, Math.round(profile.ship.cargo), profile.faction, Math.round(port.control), profile.repair].join(':') : '';
  if (key === harbourState) return;
  harbourState = key;
  hud.harbour.hidden = !port;
  if (!port) return;
  const owner = portOwner(port.control);
  const cargo = Math.round(profile.ship.cargo), f = profile.faction;
  const btn = (label, cmd, cls = '', disabled = false) => `<button data-cmd='${JSON.stringify(cmd)}' class="${cls}"${disabled ? ' disabled' : ''}>${label}</button>`;
  const lean = Math.round((port.control + 100) / 2);
  let html = `<h2>${port.name}</h2><p>${owner === 'neutral' ? 'A free port: anyone’s for the taking' : owner === 'crown' ? 'Held for the Crown' : 'A haven of the Brethren'}${port.stronghold ? ' · stronghold' : ''}</p>`;
  html += `<div class="ctl" title="Pirate ← → Crown"><i style="left:calc(${lean}% - 2px)"></i></div>`;
  if (owner === 'neutral') {
    html += btn(`Declare cargo to the Crown · ${Math.round(cargo * 0.85 * (f === 'crown' ? 1.1 : 1))}`, { c: 'sell', to: 'crown' }, 'crown', !cargo);
    html += btn(`Fence it to smugglers · ${Math.round(cargo * (f === 'pirate' ? 1.1 : 1))}`, { c: 'sell', to: 'pirate' }, 'alt', !cargo);
    html += '<p class="hint">Whoever buys your cargo gains sway over this port.</p>';
  } else {
    const rate = (owner === 'crown' ? 0.85 : 1) * (f === owner ? 1.1 : 1);
    html += btn(`${owner === 'crown' ? 'Sell to the Governor' : 'Sell to the fences'} · ${Math.round(cargo * rate)}`, { c: 'sell' }, owner === 'crown' ? 'crown' : 'alt', !cargo);
  }
  html += btn(profile.repair > 0 ? `Refit at the yard · ${profile.repair}` : 'Refit at the yard', { c: 'repair' }, '', profile.repair <= 0 || profile.gold < profile.repair);
  if (owner === 'crown' && f !== 'crown') html += btn('Accept a letter of marque', { c: 'join', faction: 'crown' }, 'crown');
  if (owner === 'pirate' && f !== 'pirate') html += btn('Sign the Articles', { c: 'join', faction: 'pirate' }, 'alt');
  if (f === 'crown' || f === 'pirate') html += btn(f === 'crown' ? 'Pay the garrison · 100' : 'Stand the taverns a round · 100', { c: 'donate' }, '', profile.gold < 100);
  html += '<button data-yard class="alt">Shipyard: class, guns, upgrades (Y)</button>';
  hud.harbour.innerHTML = html;
}
/** The gold in her hold. */
function coinAboard() { return goldIn(profile?.inventory?.layout?.cargo); }
/** The same panel off a cove: your own stores, or someone else's to raid. */
function drawBase() {
  const b = profile.base, other = b?.other, raid = profile.raid;
  const cargo = Math.round(profile.ship.cargo), room = Math.round(profile.ship.holdMax - profile.ship.cargo);
  const key = ['base', profile.atBase, b?.warehouse, profile.vault, cargo, profile.ship.holdMax, other?.stores, other?.cool, raid?.left, Math.round(profile.ship.hull / 10), profile.repairCost, Math.round((profile.ship.sailHealth ?? 1) * 20), profile.faction,
    profile.gold, JSON.stringify(b?.lv), b?.build?.id, b?.build?.left, b?.max, profile.vaultMax,
    profile.inside, inside?.panelKey(), JSON.stringify(b?.layout)].join(':');
  if (key === harbourState) return;
  harbourState = key;
  hud.harbour.hidden = false;
  const btn = (label, cmd, cls = '', disabled = false) => `<button data-cmd='${JSON.stringify(cmd)}' class="${cls}"${disabled ? ' disabled' : ''}>${label}</button>`;
  const bar = (n, max, cls = '') => `<div class="fill ${cls}"><i style="width:${Math.round(100 * n / max)}%"></i></div>`;
  let html;
  if (raid) {
    const target = bases.get(raid.id);
    html = `<h2>Raiding ${target ? target.name + '’s' : 'a'} shipyard</h2><p>Hold her still while the party is ashore. Their battery is firing on you.</p>`;
    html += `<div class="raid"><i style="width:${Math.round(100 * (1 - raid.left / (raid.total || 20)))}%"></i></div><p>${raid.left} s to go</p>`;
  } else if (other) {
    const f = FACTIONS[other.faction] || FACTIONS.none;
    const same = (profile.faction === 'crown' || profile.faction === 'pirate') && other.faction === profile.faction;
    html = `<h2>${other.name}’s shipyard</h2><p>${f.name}. Their warehouse looks ${other.stores}.${other.walls ? ` It stands behind ${other.walls}.` : ''}</p>`;
    if (same) html += '<p class="hint">They sail for your side: you may not raid them.</p>';
    else if (other.cool) html += `<p class="hint">Raided lately; the people are watchful for another ${other.cool} min.</p>`;
    html += btn('Send a raiding party ashore', { c: 'raid' }, 'crown', same || other.cool > 0 || other.stores === 'bare' || room <= 0);
    html += `<p class="hint">Takes ${other.raidTime || 20} seconds lying still under their guns, and carries off a share of the warehouse. The strongroom can’t be touched.${profile.faction === 'crown' && other.faction !== 'pirate' ? ' The Crown will call it piracy.' : ''}</p>`;
  } else if (b && profile.inside) {
    html = inside.panel(profile, btn, bar);
  } else if (b) {
    html = `<h2>Your shipyard</h2><p>${REGIONS.find((r) => r.id === b.region)?.name || ''}</p>`;
    html += `<div class="store"><span>Warehouse</span><span>${b.warehouse} / ${b.max}</span></div>${bar(b.warehouse, b.max)}`;
    html += `<div class="store"><span>Strongroom</span><span>${profile.vault} / ${profile.vaultMax}</span></div>${bar(profile.vault, profile.vaultMax, 'vault')}`;
    html += `<div class="store"><span>In your hold</span><span>${cargo} / ${profile.ship.holdMax}</span></div>`;
    html += '<div class="row">';
    html += btn('Stow cargo', { c: 'stow' }, '', !cargo || b.warehouse >= b.max);
    html += btn('Take aboard', { c: 'load' }, 'alt', !b.warehouse || room <= 0);
    html += btn('Lock away', { c: 'lock' }, '', !b.warehouse || profile.vault >= profile.vaultMax);
    html += btn('Bring up', { c: 'unlock' }, 'alt', !profile.vault || b.warehouse >= b.max);
    html += '</div>';
    html += btn(b.patch < 100 ? `Patch her up (hull to ${b.patch}%)` : 'Make her good on the slipway', { c: 'patch' }, '', b.patch < 100 && profile.ship.hull >= b.patch);
    html += '<button data-yard class="alt">Shipyard: class, guns, upgrades (Y)</button>';
    html += btn('Go ashore (H)', { c: 'enter' }, 'crown');
    html += '<p class="hint">Other captains can raid the warehouse. The strongroom is small but nobody can touch it. Cargo is only worth gold once it is sold in a port.</p>';
    const raids = b.log?.filter((e) => e.by) || [];
    if (raids.length) html += '<p class="hint">' + raids.map((e) => `${e.by} took ${e.amount}, ${ago(e.at)}`).join('<br>') + '</p>';
  } else html = '';
  // drawn again whenever her gold or her side changes: a section opened in the menu stays open, so nothing under it jumps
  const opened = [...hud.harbour.querySelectorAll('details[open] > summary')].map((e) => e.textContent);
  hud.harbour.innerHTML = html;
  for (const e of hud.harbour.querySelectorAll('details > summary')) if (opened.includes(e.textContent)) e.parentElement.open = true;
}
const clock = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

const ago = (at) => { const m = Math.round((Date.now() - at) / 60000); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`; };

/** The shipyard opens in a port that will have her, or at her own cove (the server checks the rest). */
function toggleShipyard() {
  if (shipyard.open) { shipyard.close(); sound.ui('page', 0.8); return; }
  if (!me || !profile) return;
  const home = profile.base && profile.atBase === profile.base.id;
  if (!profile.atPort && !home) { toast('There is a shipyard in any port that will have you, and your own at home'); return; }
  if (me.sinking) { toast('Too late for a refit: she’s going down'); return; }
  held.clear();
  sound.ui('page', 0.8);
  shipyard.show(me.loadout);
}

hud.harbour.addEventListener('click', (e) => {
  if (e.target.closest('button[data-inventory]')) { inventory?.toggle(); return; }
  if (e.target.closest('button[data-yard]')) { toggleShipyard(); return; }
  if (e.target.closest('button[data-voyages]')) { toggleVoyages(); return; }
  if (e.target.closest('button[data-party]')) { openParty(); return; }
  const place = e.target.closest('button[data-place]');
  if (place) { inside?.use(place.dataset.place); return; }
  const b = e.target.closest('button[data-cmd]');
  if (b && net) { net.send({ t: 'cmd', ...JSON.parse(b.dataset.cmd) }); sound.ui('click'); }
});

// ---------------------------------------------------------------------------
// Boot
// ---------------------------------------------------------------------------
function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not load ' + src));
    img.src = src;
  });
}

/** The captain's name, and for a new captain the waters to make a home in. */
/**
 * The opening chart: a new captain marks where they'll make their home; a
 * returning one sees their cove marked. Either way, a name, then to sea.
 */
async function askName() {
  const saved = params.get('name') || localStorage.getItem('pirate.name');
  const fresh = isFreshCaptain();
  let origin = originOf(params.get('origin')) || originOf(localStorage.getItem('pirate.origin'));
  let voice = voiceOf(params.get('voice') || localStorage.getItem('pirate.voice'));
  const anyRegion = () => REGIONS[Math.floor(Math.random() * REGIONS.length)].id;
  if (params.has('name')) {
    const at = params.get('at')?.split(',').map(Number);   // ?at=x,y: a cove near that spot, for testing
    if (origin) sound.audio.setOrigin(origin, voice);
    return { name: saved, origin, voice, region: params.get('region') || anyRegion(), at: at?.length === 2 ? { x: at[0], y: at[1] } : null };
  }
  const opening = window.__op = new Opening(   // window.__op: handy in the console
   document.getElementById('opening'), { chart, ports, cays });
  const info = document.getElementById('pickInfo');
  let live = {}, chosen = null;
  if (!fresh) try {
    const c = JSON.parse(localStorage.getItem('pirate.cove') || 'null');
    // an older save is in world px from when the chart was drawn at half the scale
    if (c) opening.mine = c.lon != null ? (([x, y]) => ({ x, y }))(project(c.lon, c.lat)) : { x: c.x * 2, y: c.y * 2 };
  } catch { /* an old save */ }

  /** What a captain would find at the cove they've marked. */
  const describe = (s) => {
    const r = REGIONS.find((q) => q.id === s.region);
    let port = ports[0], pd = Infinity;
    for (const p of ports) { const d = Math.hypot(p.x - s.x, p.y - s.y); if (d < pd) { pd = d; port = p; } }
    const owner = portOwner(live[port.id] ?? port.control);
    const held = port.stronghold ? `the ${port.stronghold === 'crown' ? 'Crown’s' : 'Brethren’s'} stronghold`
      : owner === 'crown' ? 'held for the Crown' : owner === 'pirate' ? 'held by the Brethren' : 'a free port';
    const near = opening.coves.filter((c) => Math.hypot(c.x - s.x, c.y - s.y) < 3000).length;
    const who = near === 0 ? 'No captains live nearby yet.' : near === 1 ? 'One captain has a shipyard nearby.' : `${near} captains have shipyards nearby.`;
    // a degree of latitude is twenty leagues, and 2000 art px
    return `<h2>${r.name}</h2><div>${r.blurb}</div><div class="dim">${Math.max(1, Math.round(pd / 100))} leagues from ${port.name}, ${held}. ${who}</div>`;
  };
  if (fresh) {
    info.innerHTML = '<span class="dim">Mark the chart where you’ll make your home. You’ll be given the nearest free shipyard.</span>';
    hud.sail.textContent = 'Let the wind decide';
  } else {
    info.innerHTML = `<span class="dim">${opening.mine ? 'Your shipyard is marked on the chart.' : 'Your shipyard awaits.'}</span>`;
    hud.sail.textContent = 'Set sail';
  }
  opening.onPick = (s) => { sound.ui('quill', 0.9); chosen = s; info.innerHTML = describe(s); hud.sail.textContent = 'Set sail'; };
  // a phone: a touch screen too small for the chart and the controls together
  document.getElementById('phoneNote').hidden = !(matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 700);
  hud.name.value = saved || '';
  // where the captain hails from: who they are, before where they live
  const whoEl = document.getElementById('hailer'), openEl = document.getElementById('opening'), hail = document.getElementById('hail');
  const showHail = () => {
    hail.hidden = !origin;
    if (origin) hail.querySelector('span').textContent = `A captain of ${ORIGINS[origin].home}.`;
  };
  const ask = async () => {
    const r = await askOrigin({ el: whoEl, opening: openEl, sound, name: hud.name.value.trim(), origin, voice });
    origin = r.origin; voice = r.voice; sound.audio.setOrigin(origin, voice);
    if (r.name) hud.name.value = r.name;
    showHail();
  };
  document.getElementById('hailChange').onclick = () => ask().then(() => hud.sail.focus());
  showHail();
  await opening.show({ pickable: fresh });
  if (!origin) await ask();
  hud.name.focus();
  if (!params.has('offline')) fetch('opening').then((r) => (r.ok ? r.json() : null)).then((o) => {
    if (!o) return;
    opening.coves = Array.isArray(o.coves) ? o.coves : [];
    live = o.ports || {};
    opening.drawPins();
    if (chosen) info.innerHTML = describe(chosen);
  }).catch(() => {});
  return new Promise((resolve) => {
    const go = () => {
      const name = hud.name.value.trim().slice(0, 20) || 'Captain';
      localStorage.setItem('pirate.name', name);
      sound.ui('bell', 0.8);
      sound.say('vo_setsail', { prio: 3, delay: 0.8, sided: 1 });
      opening.hide();
      resolve({ name, origin, voice, region: chosen?.region || anyRegion(), at: chosen ? { x: Math.round(chosen.x), y: Math.round(chosen.y) } : null });
    };
    hud.sail.addEventListener('click', go);
    hud.name.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
  });
}

/** Tell the soundscape where we are listening from and what our ship is doing. */
function hearFrame(renderer, dt) {
  if (sound.mode !== 'opening') sound.mode = inside?.active ? 'ashore' : 'sea';
  sound.frame({
    dt, cam, width: renderer.w, toScreen: (x, y) => renderer.project(cam, x, y),
    me: me && meView && !inside?.active ? me : null, view: meView, views, profile, chart, ports,
    cays: cays ? cays.near(cam.x, cam.y) : [], raid: profile?.raid ? 1 : raids?.near(cam.x, cam.y) || 0,
    boardings: [...boardFx].map(([id, b]) => { const a = views.get(id), d = views.get(b.at); return a && d && { id, x: (a.x + d.x) / 2, y: (a.y + d.y) / 2 }; }).filter(Boolean),
  });
}

async function boot() {
  if (MENU) {                              // the home menu: launching loads the page again on the chosen session
    hud.msg.hidden = true;
    sound.mode = 'opening';
    document.getElementById('home').hidden = false;
    return showMenu(document.getElementById('menu'), { sound });
  }
  const renderer = new Renderer(canvas);
  toWorld = (clientX, clientY) => {
    const r = canvas.getBoundingClientRect(), dpr = Math.min(window.devicePixelRatio || 1, 2);
    const u = (clientX - r.left) * dpr / renderer.scale - renderer.mid[0], v = ((clientY - r.top) * dpr / renderer.scale - renderer.mid[1]) / SQUASH;
    return [cam.x + u * cam.cos - v * cam.sin, cam.y + u * cam.sin + v * cam.cos];
  };
  const url = (f) => new URL(f, document.baseURI).href;
  tex = {};
  deckMen = theCrowd(renderer);
  const load = async (n) => {
    const m = manifest[n];
    const [img, nrm, tags] = await Promise.all([
      loadImage(url(m.file)), loadImage(url(m.normals)), m.tags ? loadImage(url(m.tags)) : null,
    ]);
    tex[n] = renderer.texture(img, m, nrm, tags);
    if (n.startsWith('cove_') && !m.lazy) images[n] = img;   // for the build bar's pictures
  };
  // the forts and villages of the voyages are only wanted on one
  // a fitting's stack comes the first time our ship shows it (makeView)
  loadTex = load;
  // and of those, only what is built in this map's own stone and its own kind of house
  const styles = VOYAGE && [[...new Set([VOYAGE.walls, ...VOYAGE.sites.map((q) => q.walls).filter(Boolean)])], [VOYAGE.houses]];
  const onVoyage = (m) => VOYAGE && (!m.style || wanted(m.style, ...styles));
  await Promise.all(Object.keys(manifest).filter((n) => !manifest[n].lazy && !manifest[n].fitting && (!manifest[n].voyage || onVoyage(manifest[n]))).map(load));
  showMsg(VOYAGE ? `Charting ${VOYAGE.name}…` : 'Charting the Caribbean…');
  await new Promise((r) => setTimeout(r, 0));
  let coast = polys;
  if (VOYAGE) {
    coast = (await import(`../assets/maps/${VOYAGE.id}.js`)).default;
    chart = new Chart(coast, mapFrame(VOYAGE));
    toLL = chart.frame.unproject;
    const c = CLIMATES[VOYAGE.climate];
    const lay = layout(VOYAGE, chart);
    // the hamlets inland stand in clearings of their own, as the sites do (48 at most in all)
    // ...and so do the spots where a tribe may have its camp, settled or not (the server says which: a glade otherwise)
    const grounds = [...lay.places, ...lay.camps], siteRings = grounds.map((q) => [q.fort.x, q.fort.y, q.radius]);
    voyage.hamlets = placeHamlets(VOYAGE, chart, drawnCoast(chart, siteRings, 1), c.cliffs, grounds, Math.min(22, 48 - siteRings.length));
    // what each site is and which way the sea lies from it, for its yard or its streets (siteGround in src/shaders.js)
    const what = (q) => (q.kind === 'town' ? 3 : q.kind === 'village' ? 2 : 1) + ((q.heading % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI)) / (2 * Math.PI) * 0.999;
    const allRings = [...siteRings, ...voyage.hamlets.map((h) => [h.x, h.y, h.r * 0.8])];
    renderer.setChart(chart.bytes(), chart.w, chart.h, CELL, { terrain: true, clime: [c.moist, c.palms, c.cliffs], sea: c.sea,
      sites: allRings.map((r, i) => [...r, i < grounds.length ? what(grounds[i]) : 0]) });
    const drawnAll = drawnCoast(chart, allRings, renderer.chart.rough);
    siteEnv = { drawn: drawnAll, ground: (x, y) => groundHeight(drawnAll, c.cliffs, x, y) };
    ports = [];
    cays = lay.cays;
    // until the server's word comes, the sites as they stand at the start
    voyage.edges = lay.edges.map((e) => ({ id: e.id, name: e.name, x: e.x, y: e.y, r: EXIT_RADIUS }));
    voyage.sites = lay.places.map((q) => ({ id: q.id, kind: q.kind, name: q.name, x: q.x, y: q.y, fx: q.fort.x, fy: q.fort.y, heading: q.heading,
      walls: q.walls, houses: q.houses, hpMax: q.hpMax, hp: q.hp, loot: Math.round(q.loot), people: q.people, radius: q.radius, seed: q.seed }));
    voyage.byId = new Map(voyage.sites.map((q) => [q.id, q]));
    raids = new Raids({
      chart, audio: sound.audio, homes: (q) => { siteStacks(q); return q.homes; }, ground: siteEnv.ground, crowd: theCrowd(renderer),
      texture: (img, meta, nrm) => renderer.texture(img, meta, nrm), dropTexture: (t) => renderer.dropTexture(t),
      camAngle: () => cam.angle,
      coast: drawnCoast(chart, siteRings, renderer.chart.rough),
    });
  } else {
    chart = new Chart(polys);
    renderer.setChart(chart.bytes(), chart.w, chart.h, CELL, { terrain: true });
    ports = placePorts(chart);
    cays = placeCays(chart, ports);
  }
  predEnv = { wind: windAt(0, {}, windShift), chart, cays };
  map = new MapView(hud.map, { chart, ports, cays, voyage: VOYAGE, sites: voyage.sites, edges: voyage.edges });
  shipyard = new Shipyard(document.getElementById('yard'), {
    guns: (cls) => manifest[CLASSES[cls].art].hull.guns.length,
    apply: (loadout) => { net?.send({ t: 'cmd', c: 'yard', loadout }); sound.ui('hammer', 0.8); },
  });
  inventory = new Inventory((cmd) => net?.send({ t: 'cmd', ...cmd }), (cls) => manifest[CLASSES[cls].art].hull.guns.length);
  inventory.onLaunch = () => toggleVoyages();
  inventory.onSound = (what, id) => sound.loot[what]?.(id);     // 'lift' (an item id) and 'deny': what can't wait for the server's word
  inventory.onTell = (text) => toast(text);                     // what the ledger has to say: at the foot of the screen, over it
  quick = new QuickBar({ use: (item) => net?.send({ t: 'cmd', c: 'inventory', action: 'use', item }), say: toast, sound: (what, id) => sound.loot[what]?.(id),
    pop: (el, x, y, again) => inventory?.hoverItem(el, x, y, again) });
  inventory.onQuick = (i, id) => quick.assign(i, id);           // a consumable dragged from the ledger onto a socket
  placeQuick();
  if (typeof ResizeObserver === 'function') {
    const watch = new ResizeObserver(() => placeQuick());
    for (const el of [quick.root, $('purse'), document.getElementById('keys'), ...document.querySelectorAll('#touch .group')]) if (el) watch.observe(el);
  }
  addEventListener('resize', placeQuick);
  seaCoves = new SeaCoves(chart, tex);
  inside = new Yard({ renderer, canvas, held, tex, makeView: (l) => makeView(l, -1),
    busy: () => !!(inventory?.open || shipyard?.open || map?.open || !document.getElementById('voyages').hidden || sidesPanel.open || party.open),
    actions: {
      trader: (id) => openInventory('merchant', id),
      store: () => { openInventory('stash'); inventory.focusPane('stash'); },
      ship: () => { openInventory('stash'); inventory.focusPane('ship'); },
      voyages: () => toggleVoyages(),
      side: (id) => openSides(id),
    } });
  // until we're aboard, the camera looks over Port Royal, or a voyage's first way in
  const start = VOYAGE ? voyage.edges[0] : ports.find((p) => p.id === 'port-royal');
  cam.x = start.x; cam.y = start.y;
  hud.msg.hidden = true;
  muteButton();

  let last = performance.now(), t = 0, slow = 1 / 60, lastDrop = last, lastMap = 0;
  const frame = (now) => {
    const raw = (now - last) / 1000;
    const dt = Math.min(0.05, raw);
    last = now;
    // if the water is too heavy for this machine, shed wave detail a step at a time
    if (raw < 0.5) {
      slow = slow * 0.97 + raw * 0.03;
      if (slow > 1 / 38 && !window.__lockDetail && now - lastDrop > 2500) {
        // first finer waves, then the land's density, and only then (it blurs the sea) the water's own resolution,
        // a quarter less and then half; the ships and land stay sharp. With the wave field (src/renderer.js) the
        // water is cheap enough at full resolution that most machines never get that far
        if (waterDetail > 8) waterDetail -= 3;
        else if (landDouble) landDouble = false;
        else if (waterRes > 0.75) waterRes = 0.75;
        else if (waterRes > 0.5) waterRes = 0.5;
        lastDrop = now; slow = 1 / 60;
      }
    }
    t += dt;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    // the scale that suits the screen: about 250 art px top to bottom, at one where the ships' half-size
    // pixels land on whole screen pixels, so the view is crisp until you zoom; then the zoom glides
    // towards where the wheel left it
    const fit = canvas.clientHeight * dpr / 250;
    const want = [2, 3, 4, 6, 8, 10, 12].reduce((a, k) => (Math.abs(k - fit) < Math.abs(a - fit) ? k : a));
    const [lo, hi] = zoomRange(want);
    zoomTo = clamp(zoomTo, lo, hi);
    zoom = clamp(zoom + (zoomTo - zoom) * (1 - Math.exp(-dt * 12)), lo, hi);
    if (Math.abs(zoomTo - zoom) < 0.002) zoom = zoomTo;
    renderer.resize(want * 2 ** zoom);
    pixScale = renderer.scale;
    update(dt, t);
    findHover(renderer);
    draw(renderer, t);
    drawRaids(renderer);
    drawAim(renderer);
    drawHud();
    drawExitCount();
    drawDamage(t);
    drawHomeMark(renderer);
    drawLog();
    drawLabels(renderer);
    drawHover(renderer);
    drawSearchBar(renderer);
    drawHarbour();
    drawBoard();
    inside?.ui(profile);
    hearFrame(renderer, dt);
    inventory?.update(profile);
    quick?.update(profile, nowS() - meAt);      // with the seconds since the server last told of her, for the cooldowns
    quick?.root.classList.toggle('over', !!inventory?.open);      // over the ledger while it is open, to drag things onto
    // the panels come into sight once they have been filled in from the server's first word (index.html: body.arriving)
    if (arriving && me && profile && (!VOYAGE || profile.voyage) && ++arriving > 3) { arriving = 0; document.body.classList.remove('arriving'); }
    if (inventory?.open) {
      held.clear(); inside?.keys.clear(); stopAim(false); stopMortar(false);
      const v = profile?.voyage, ship = profile?.ship;
      const strip = v && inventory.parts?.ribbon.querySelector('.ribbon-right');
      if (strip) {
        const danger = [ship.sinking && 'Sinking', ship.fire > 0 && 'On fire',
          !v.engaged && ship.lastHit && serverNow() - ship.lastHit.t < 5 && 'Taking fire',
          v.engaged && 'Engaged · exit blocked ' + v.engaged + ' s',
          v.exit && !v.exit.blocked && 'Extracting in ' + v.exit.left + ' s', ship.jettison && 'Dumping cargo'].filter(Boolean);
        const text = [v.done ? 'Voyage over' : clock(v.left) + ' left · Game live', 'Hull ' + Math.ceil(ship.hull) + '%', ...danger].join(' · ');
        if (strip.textContent !== text) strip.textContent = text;
        strip.classList.add('live');
        strip.classList.toggle('urgent', danger.length > 0 || ship.hull < 25 || v.left < 120);
      }
    }
    if (map.open && now - lastMap > 100) { lastMap = now; map.world.closesIn = closesIn; map.world.party = profile?.voyage?.party || []; map.draw(ports, meView, bases.values(), profile?.base?.id); }
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);

  // a voyage is sailed by the captain the open sea already knows
  const { name, origin, voice, region, at } = VOYAGE ? { name: params.get('name') || localStorage.getItem('pirate.name') || 'Captain', origin: originOf(localStorage.getItem('pirate.origin')), voice: voiceOf(localStorage.getItem('pirate.voice')), region: null, at: null } : await askName();
  sound.mode = 'sea';
  showMsg(VOYAGE ? `Sailing for ${VOYAGE.name}…` : 'Home to your shipyard…');
  net = await connect({
    message: onMessage,
    close: (why) => {
      if (voyagePicker.open) toggleVoyages();
      if (inventory?.dialog?.open) inventory.dialog.close();
      if (inventory?.open) inventory.toggle();
      if (!signedOut) showMsg(why + '. Reload to rejoin.');
    },
  }, chart, VOYAGE && { id: VOYAGE.id, polys: coast });
  net.send({ t: 'hello', ...(net.mode === 'online' && sessionSecret() ? { session: sessionSecret() } : {}), token: localStorage.getItem('pirate.token'), name, origin, voice, region, at });
  window.__game = { fx, sealife, batches, get aimHot() { return aimHot; }, get pin() { return pin; }, set pin(v) { pin = v; }, wind, get raids() { return raids; }, get me() { return me; }, get meView() { return meView; }, get profile() { return profile; }, views, ports, bases, cam, renderer, shipyard, actions, held, net, names, inside, sound, get rtt() { return rtt; }, voyage, flotsam, get fog() { return fogNow(); }, get serverNow() { return serverNow(); }, openSides };   // handy in the console
}

boot().catch((err) => {
  console.error(err);
  showMsg(err.message);
});
