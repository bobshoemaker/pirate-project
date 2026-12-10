/**
 * The sound engine: Web Audio, no DOM beyond that. Knows nothing about the
 * game; src/client/soundscape.js decides what plays when.
 *
 * - Sounds are listed in assets/sfx/manifest.js (written by tools/build_sfx.py),
 *   each with several takes. Every play picks a take (never the same one twice
 *   running) and nudges its pitch, so nothing sounds canned.
 * - A sound placed in the world is panned by where it is on the screen, falls
 *   off with distance, loses its top end the further off it is (as sound over
 *   water does) and arrives a little after the flash.
 * - Beds are the looping ambiences. Each is played as overlapping passes that
 *   crossfade into one another, so a loop never clicks at its seam (an mp3
 *   has a little padding at each end), and its level follows whatever the
 *   caller last asked for.
 * - The captain speaks in the voice of where the player hails from: those
 *   sets (marked `origin` in the manifest) are loaded only for that origin,
 *   and voiced() picks the line from the set when it has it, and now and
 *   then (or always, for a line only a side has) the line of the side they
 *   have taken: vo_fire.spanish.crown.
 * - Nothing can play until the page has had a click or a key press (the
 *   browser's rule): unlock() is called on the first one.
 */
import SFX from '../../assets/sfx/manifest.js';

const BASE = new URL('../../assets/sfx/', import.meta.url);
const XF = 1.5;                               // seconds a bed's passes overlap
const CURVE_IN = new Float32Array(33).map((_, i) => Math.sin(i / 32 * Math.PI / 2));
const CURVE_OUT = CURVE_IN.slice().reverse();
const MAX_VOICES = 48;
/** The set of captain lines for an origin and a voice ('m' or 'f'): 'spanish-f', or the man's where there's no woman's yet. */
export const captainKey = (origin, voice) => (!origin ? null : voice === 'f' && SFX[`vo_setsail.${origin}-f`] ? `${origin}-f` : origin);
export const ONE_SHOTS = Object.keys(SFX).filter((n) => !SFX[n].loop).length;

export class Audio {
  constructor() {
    this.ctx = null;
    this.buffers = new Map();                 // name -> [AudioBuffer]
    this.last = new Map();                    // name -> index of the take played last
    this.voices = new Map();                  // name -> how many are sounding
    this.total = 0;
    this.beds = new Map();
    this.origin = captainKey(localStorage.getItem('pirate.origin'), localStorage.getItem('pirate.voice'));   // the captain's set: 'spanish' or 'spanish-f'
    this.loading = new Map();                 // name -> promise of its takes
    this.muted = localStorage.getItem('pirate.mute') === '1' || new URLSearchParams(location.search).has('mute');
    this.volume = 0.8;
    // the listener: where the camera is, and how to find a point on the screen
    this.lx = 0; this.ly = 0; this.toScreen = null; this.width = 1;
  }

  get ready() { return !!this.ctx; }

  /** On the first gesture: make the context and start loading. Safe to call again. */
  unlock() {
    if (this.ctx) { if (this.ctx.state === 'suspended' && !document.hidden) this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = this.ctx = new AC({ latencyHint: 'interactive' });
    // a gentle compressor on everything, so a big fight doesn't clip
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14; comp.knee.value = 10; comp.ratio.value = 4; comp.attack.value = 0.004; comp.release.value = 0.25;
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : this.volume;
    this.master.connect(comp).connect(ctx.destination);
    this.sfxBus = ctx.createGain(); this.sfxBus.connect(this.master);
    this.bedBus = ctx.createGain(); this.bedBus.connect(this.master);
    this.uiBus = ctx.createGain(); this.uiBus.gain.value = 0.6; this.uiBus.connect(this.master);
    document.addEventListener('visibilitychange', () => this.hide(document.hidden));
    this.load();
  }

  /** Decode every take of the one-shots but other origins' captains (the beds are streamed: see update()). */
  async load() {
    const names = Object.keys(SFX).filter((n) => !SFX[n].loop && (!SFX[n].origin || SFX[n].origin === this.origin));
    const queue = names.filter((n) => !this.loading.has(n));
    const worker = async () => { while (queue.length) await this.fetch(queue.shift()); };
    await Promise.all(Array.from({ length: 6 }, worker));
  }

  /** Decode every take of one sound, once. Resolves when they're in (or failed). */
  fetch(name) {
    if (!this.ctx || !SFX[name]) return Promise.resolve();
    if (!this.loading.has(name)) this.loading.set(name, Promise.all(SFX[name].files.map(async (file, i) => {
      try {
        const data = await (await fetch(new URL(file, BASE))).arrayBuffer();
        const buf = await new Promise((ok, no) => this.ctx.decodeAudioData(data, ok, no));
        if (!this.buffers.has(name)) this.buffers.set(name, []);
        this.buffers.get(name)[i] = buf;
      } catch (e) { console.warn('sound', file, e); }
    })));
    return this.loading.get(name);
  }

  /** The player hails from here now, with this voice ('m' or 'f'): load that captain's lines. */
  setOrigin(origin, voice = 'm') {
    const key = this.origin = captainKey(origin, voice);
    if (origin) { localStorage.setItem('pirate.origin', origin); localStorage.setItem('pirate.voice', voice); }
    if (this.ctx) for (const n of Object.keys(SFX)) if (SFX[n].origin === key) this.fetch(n);
  }

  /**
   * The line to play: our captain's (once it has loaded) or else the plain one,
   * and, if they have taken a side ('crown' or 'pirate'), that side's own line
   * `share` of the time, or whenever it is the only one there is.
   */
  voiced(name, side = null, share = 0.5) {
    const has = (n) => !!this.buffers.get(n)?.length;
    const own = this.origin && `${name}.${this.origin}`, plain = own && has(own) ? own : name;
    const sided = own && side && `${own}.${side}`;
    return sided && has(sided) && (Math.random() < share || !has(plain)) ? sided : plain;
  }

  setMuted(m) {
    this.muted = m;
    localStorage.setItem('pirate.mute', m ? '1' : '0');
    if (this.master) this.master.gain.setTargetAtTime(m ? 0 : this.volume, this.ctx.currentTime, 0.05);
  }

  /** Where the listener is (the camera), and how to put a world point on the screen: (x, y) -> [sx, sy]. */
  listen(x, y, toScreen, width) { this.lx = x; this.ly = y; this.toScreen = toScreen; this.width = width; }

  /** How far a point is from the listener, in art px. */
  dist(x, y) { return Math.hypot(x - this.lx, y - this.ly); }

  take(name) {
    const list = this.buffers.get(name)?.filter(Boolean);
    if (!list?.length) return null;
    let i = Math.floor(Math.random() * list.length);
    if (list.length > 1 && i === this.last.get(name)) i = (i + 1) % list.length;
    this.last.set(name, i);
    return list[i];
  }

  /**
   * Play a one-shot. o: { x, y } to place it in the world (else it is right
   * here, as for our own ship or the HUD), vol, range (art px at which it is
   * half as loud), rate, spread (random pitch), delay (s), voices (most at once),
   * ui (on the quieter interface bus). Returns the source node (to stop it early), or false if it didn't play.
   */
  play(name, o = {}) {
    if (!this.ctx || this.ctx.state !== 'running') return false;
    const max = o.voices ?? 6;
    if ((this.voices.get(name) || 0) >= max || this.total >= MAX_VOICES) return false;
    const buf = this.take(name);
    if (!buf) return false;
    const ctx = this.ctx;
    let gain = o.vol ?? 1, pan = o.pan ?? 0, cutoff = 0, delay = o.delay ?? 0;
    if (o.x !== undefined) {
      const range = o.range ?? 260, d = this.dist(o.x, o.y);
      gain *= 1 / (1 + (d / range) ** 2);
      if (gain < 0.004) return false;
      if (this.toScreen) {
        const [sx] = this.toScreen(o.x, o.y);
        pan = Math.max(-1, Math.min(1, (sx - this.width / 2) / (this.width * 0.55))) * 0.85;
      }
      cutoff = Math.max(700, 20000 * Math.exp(-d / (range * 1.6)));
      delay += d * 0.00028;                   // the flash first, then the sound
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = (o.rate ?? 1) * (1 + ((Math.random() * 2 - 1) * (o.spread ?? 0.05)));
    let node = src;
    if (cutoff && cutoff < 18000) {
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass'; f.frequency.value = cutoff; f.Q.value = 0.5;
      node.connect(f); node = f;
    }
    const g = ctx.createGain();
    g.gain.value = gain;
    node.connect(g); node = g;
    if (pan && ctx.createStereoPanner) {
      const p = ctx.createStereoPanner();
      p.pan.value = pan;
      node.connect(p); node = p;
    }
    node.connect(o.ui ? this.uiBus : this.sfxBus);
    this.voices.set(name, (this.voices.get(name) || 0) + 1); this.total++;
    src.onended = () => { this.voices.set(name, this.voices.get(name) - 1); this.total--; };
    src.start(ctx.currentTime + delay);
    return src;
  }

  /** Ask for a bed at a level (0 silences it); it eases there over `ease` seconds. */
  bed(name, level, ease = 0.6) {
    let b = this.beds.get(name);
    if (!b) {
      if (level <= 0.001 || !SFX[name]) return;
      b = { want: 0, sent: 0, gain: null, decks: null, cur: -1, idle: 0 };
      this.beds.set(name, b);
    }
    b.want = level; b.ease = ease;
  }

  /**
   * Once a frame: keep the beds' levels moving and their passes going. A bed is
   * streamed, not decoded whole (half a minute of stereo is a lot of memory),
   * through two <audio> decks that take turns: as one nears its end the other
   * starts from the top and they crossfade.
   */
  update(dt) {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const ctx = this.ctx, now = ctx.currentTime;
    for (const [name, b] of this.beds) {
      b.idle = b.want <= 0.001 ? b.idle + dt : 0;
      if (!b.gain) {
        if (b.want <= 0.001) continue;
        b.gain = ctx.createGain(); b.gain.gain.value = 0; b.gain.connect(this.bedBus);
        const url = new URL(SFX[name].files[0], BASE).href;
        b.decks = [0, 1].map(() => {
          const el = new window.Audio(url);
          el.preload = 'auto';
          const g = ctx.createGain();
          g.gain.value = 0;
          ctx.createMediaElementSource(el).connect(g).connect(b.gain);
          return { el, g };
        });
      }
      if (Math.abs(b.want - b.sent) > 0.004) { b.gain.gain.setTargetAtTime(b.want, now, b.ease / 3); b.sent = b.want; }
      if (b.idle > 4) {                       // quiet a while: stop, and start afresh when wanted
        if (b.cur >= 0) { for (const d of b.decks) d.el.pause(); b.cur = -1; }
        continue;
      }
      if (b.cur < 0) {
        // the first pass starts somewhere in the middle, so every bed doesn't begin at its top
        const d = b.decks[0];
        if (d.el.readyState < 1) continue;    // not even its length known yet
        this.deck(d, Math.random() * Math.max(0, d.el.duration - XF * 3), now);
        b.cur = 0;
      } else {
        const d = b.decks[b.cur];
        if (d.el.duration - d.el.currentTime < XF + 0.05 || d.el.ended) {
          this.fadeOut(d, now);
          b.cur = 1 - b.cur;
          this.deck(b.decks[b.cur], 0, now);
        }
      }
    }
  }

  deck(d, at, now) {
    clearTimeout(d.stop);
    d.el.currentTime = at;
    d.el.play().catch(() => {});
    d.g.gain.cancelScheduledValues(now);
    d.g.gain.setValueAtTime(0, now);
    d.g.gain.setValueCurveAtTime(CURVE_IN, now + 0.02, XF);
  }

  fadeOut(d, now) {
    d.g.gain.cancelScheduledValues(now);
    d.g.gain.setValueAtTime(1, now);
    d.g.gain.setValueCurveAtTime(CURVE_OUT, now + 0.02, XF);
    d.stop = setTimeout(() => d.el.pause(), (XF + 0.3) * 1000);
  }

  /** The tab is hidden: everything stops; it starts again where it was when the tab comes back. */
  hide(hidden) {
    if (!this.ctx) return;
    if (hidden) { this.ctx.suspend(); for (const b of this.beds.values()) if (b.cur >= 0) b.decks[b.cur].el.pause(); }
    else { this.ctx.resume(); for (const b of this.beds.values()) if (b.cur >= 0) b.decks[b.cur].el.play().catch(() => {}); }
  }
}
