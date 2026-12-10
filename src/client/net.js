/**
 * The connection to the world.
 *
 * Online, the game talks to the server over a WebSocket at /ws on the page's
 * own host. If there is no server (the page is served as plain files, as on
 * GitHub Pages) or `?offline` is in the address, the browser runs the world
 * itself, with the very same code the server runs, and plays it alone.
 * `?lag=150` adds that many milliseconds each way, to try prediction offline.
 *
 * On a voyage (src/sim/voyage.js) it joins that map's sitting on the server
 * (/ws?voyage=<id>), or offline runs one of its own.
 */
import { Host } from '../sim/host.js';

const params = new URLSearchParams(location.search);

/**
 * handlers: { message(data), close(reason) }; voyage: { id, polys } to sail out
 * on one. Resolves to { send(obj), mode }.
 */
export async function connect(handlers, chart, voyage = null) {
  if (!params.has('offline')) {
    try {
      const ws = await openSocket(voyage ? `?voyage=${encodeURIComponent(voyage.id)}` : '');
      ws.binaryType = 'arraybuffer';
      ws.onmessage = (e) => handlers.message(e.data);
      ws.onclose = () => handlers.close('The connection to the server was lost');
      return { mode: 'online', send: (obj) => { if (ws.readyState === 1) ws.send(JSON.stringify(obj)); } };
    } catch { /* no server here: sail alone */ }
  }
  return offline(handlers, chart, voyage);
}

function openSocket(query = '') {
  return new Promise((resolve, reject) => {
    const url = (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws' + query;
    let ws;
    try { ws = new WebSocket(url); } catch (e) { reject(e); return; }
    const timer = setTimeout(() => { ws.close(); reject(new Error('timeout')); }, 2500);
    ws.onopen = () => { clearTimeout(timer); resolve(ws); };
    ws.onerror = () => { clearTimeout(timer); reject(new Error('no server')); };
  });
}

async function offline(handlers, chart, voyage) {
  let world;
  if (voyage) {
    const { Voyage } = await import('../sim/voyage.js');
    world = new Voyage(voyage.id, voyage.polys, { chart, minutes: Number(params.get('minutes')) || undefined });
  } else {
    const { World } = await import('../sim/world.js');
    world = new World({ chart, saved: load('pirate.world'), buildScale: Number(params.get('buildscale')) || 1 });
  }
  const store = {
    load: (token) => load('pirate.profile.' + token),
    save: (token, profile) => localStorage.setItem('pirate.profile.' + token, JSON.stringify(profile)),
    token: () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join(''),
  };
  const host = new Host(world, store);
  window.__world = world;                 // handy in the console (offline only)
  const lag = Number(params.get('lag')) || 0;
  const later = (fn) => (lag ? setTimeout(fn, lag) : queueMicrotask(fn));
  const session = host.open((data) => later(() => handlers.message(data)));
  let last = performance.now();
  setInterval(() => {
    const now = performance.now();
    host.advance((now - last) / 1000);
    last = now;
  }, 1000 / 60);
  setInterval(() => { host.saveAll(); if (!voyage) localStorage.setItem('pirate.world', JSON.stringify(world.save())); }, 15000);
  // leaving the page (for a voyage, or home from one) saves the captain first, for the next page to pick up
  addEventListener('pagehide', () => host.saveAll());
  window.__world = world;   // handy in the console
  return { mode: 'offline', send: (obj) => { const s = JSON.stringify(obj); later(() => session.receive(s)); } };
}

function load(key) {
  try { return JSON.parse(localStorage.getItem(key)); } catch { return null; }
}
