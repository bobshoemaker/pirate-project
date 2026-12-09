/**
 * The connection to the world.
 *
 * Online, the game talks to the server over a WebSocket at /ws on the page's
 * own host. If there is no server (the page is served as plain files, as on
 * GitHub Pages) or `?offline` is in the address, the browser runs the world
 * itself, with the very same code the server runs, and plays it alone.
 * `?lag=150` adds that many milliseconds each way, to try prediction offline.
 */
import { Host } from '../sim/host.js';

const params = new URLSearchParams(location.search);

/** handlers: { message(data), close(reason) }. Resolves to { send(obj), mode }. */
export async function connect(handlers, chart) {
  if (!params.has('offline')) {
    try {
      const ws = await openSocket();
      ws.binaryType = 'arraybuffer';
      ws.onmessage = (e) => handlers.message(e.data);
      ws.onclose = () => handlers.close('The connection to the server was lost');
      return { mode: 'online', send: (obj) => { if (ws.readyState === 1) ws.send(JSON.stringify(obj)); } };
    } catch { /* no server here: sail alone */ }
  }
  return offline(handlers, chart);
}

function openSocket() {
  return new Promise((resolve, reject) => {
    const url = (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws';
    let ws;
    try { ws = new WebSocket(url); } catch (e) { reject(e); return; }
    const timer = setTimeout(() => { ws.close(); reject(new Error('timeout')); }, 2500);
    ws.onopen = () => { clearTimeout(timer); resolve(ws); };
    ws.onerror = () => { clearTimeout(timer); reject(new Error('no server')); };
  });
}

async function offline(handlers, chart) {
  const { World } = await import('../sim/world.js');
  const world = new World({ chart, saved: load('pirate.world'), buildScale: Number(params.get('buildscale')) || 1 });
  const store = {
    load: (token) => load('pirate.profile.' + token),
    save: (token, profile) => localStorage.setItem('pirate.profile.' + token, JSON.stringify(profile)),
    token: () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join(''),
  };
  const host = new Host(world, store);
  const lag = Number(params.get('lag')) || 0;
  const later = (fn) => (lag ? setTimeout(fn, lag) : queueMicrotask(fn));
  const session = host.open((data) => later(() => handlers.message(data)));
  let last = performance.now();
  setInterval(() => {
    const now = performance.now();
    host.advance((now - last) / 1000);
    last = now;
  }, 1000 / 60);
  setInterval(() => { host.saveAll(); localStorage.setItem('pirate.world', JSON.stringify(world.save())); }, 15000);
  window.__world = world;   // handy in the console
  return { mode: 'offline', send: (obj) => { const s = JSON.stringify(obj); later(() => session.receive(s)); } };
}

function load(key) {
  try { return JSON.parse(localStorage.getItem(key)); } catch { return null; }
}
