/**
 * The shipyard: choose a class, its guns and its upgrades, see what they do to
 * her numbers, and fit her out. It works on a loadout (see ships.js) and hands
 * the new one back through apply(); the game decides what fitting out means.
 */
import { CLASSES, OWNABLE, BATTERY, UPGRADES, SLOTS, SLOT_NAMES, WATERS, computeStats, moveLoadout } from './ships.js';
import { CARGO_PER_HOLD } from './sim/ship.js';

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const pct = (v) => Math.round(v * 100) + '%';
const deg = (r) => Math.round(r * 180 / Math.PI) + '°';

export class Shipyard {
  /** root: the element to draw into; opts.guns(cls) guns a side; opts.apply(loadout). */
  constructor(root, opts) {
    this.root = root;
    this.opts = opts;
    this.open = false;
    this.current = null;      // what she is fitted with now
    this.draft = null;        // what is being chosen
    this.hover = null;        // the part whose description is showing
    root.addEventListener('click', (e) => this.click(e));
    root.addEventListener('pointerover', (e) => {
      const el = e.target.closest('[data-desc]');
      const h = el ? el.dataset.desc : null;
      if (h !== this.hover) { this.hover = h; this.renderDesc(); }
    });
  }

  show(loadout) {
    this.current = loadout;
    this.draft = { cls: loadout.cls, battery: loadout.battery, upgrades: loadout.upgrades.slice() };
    this.hover = null;
    this.open = true;
    this.root.hidden = false;
    this.render();
    this.root.querySelector('[data-act="apply"]')?.focus();
  }

  close() {
    this.open = false;
    this.root.hidden = true;
  }

  stats(l) { return computeStats(l, this.opts.guns(l.cls)); }

  click(e) {
    const el = e.target.closest('[data-act]');
    if (!el || el.disabled) return;
    const { act, id } = el.dataset;
    const d = this.draft;
    if (act === 'cls') this.draft = moveLoadout(d, id);
    else if (act === 'battery') d.battery = id;
    else if (act === 'up') {
      const i = d.upgrades.indexOf(id);
      if (i >= 0) d.upgrades.splice(i, 1);
      else d.upgrades.push(id);
    } else if (act === 'reset') this.draft = { cls: d.cls, battery: CLASSES[d.cls].battery, upgrades: [] };
    else if (act === 'close') { this.close(); return; }
    else if (act === 'apply') {
      if (!this.stats(d).ok) return;
      this.close();
      this.opts.apply({ cls: d.cls, battery: d.battery, upgrades: d.upgrades.slice() });
      return;
    }
    this.render();
  }

  render() {
    const d = this.draft, C = CLASSES[d.cls];
    const st = this.stats(d), was = this.stats(this.current);
    const same = JSON.stringify(d) === JSON.stringify(this.current);
    const loadPct = Math.min(100, st.load * 100);

    // a stat line: the new value, and how it compares with what she has now
    // (the arrow says which way the number moved, the colour whether that is better)
    const row = (label, v, w, fmt, better = 1) => {
      const dir = fmt(v) !== fmt(w) ? (v > w ? 1 : -1) : 0;
      const cls = dir * better > 0 ? 'up' : dir * better < 0 ? 'down' : '';
      return `<span>${label}</span><b class="${cls}">${fmt(v)}${dir ? (dir > 0 ? ' ▲' : ' ▼') : ''}</b>`;
    };
    const classes = OWNABLE.filter(k => k === d.cls).map((k) => {
      const c = CLASSES[k];
      return `<button data-act="cls" data-id="${k}" class="${k === d.cls ? 'on' : ''}" data-desc="cls:${k}">${c.name}</button>`;
    }).join('');
    const guns = Object.entries(BATTERY).map(([k, b]) =>
      `<button data-act="battery" data-id="${k}" class="${k === d.battery ? 'on' : ''}" data-desc="bat:${k}">${b.name}</button>`).join('');
    const slots = SLOTS.map((slot) => {
      const have = st.used[slot] || 0, room = C.slots[slot] || 0;
      const ups = Object.entries(UPGRADES).filter(([, u]) => u.slot === slot).map(([k, u]) => {
        const on = d.upgrades.includes(k);
        const full = !on && have >= room;
        return `<button data-act="up" data-id="${k}" class="up${on ? ' on' : ''}" data-desc="up:${k}" ${full ? 'disabled' : ''}>`
          + `<span>${esc(u.name)}</span><i>${u.weight ? u.weight + 't' : '—'}</i></button>`;
      }).join('');
      return `<div class="slot"><h3>${SLOT_NAMES[slot]} <em class="${have > room ? 'bad' : ''}">${have}/${room}</em></h3>${ups}</div>`;
    }).join('');

    this.root.innerHTML = `
      <div class="yard-head"><h2>Shipyard</h2><button data-act="close" aria-label="Close the shipyard">×</button></div>
      <div class="yard-body">
        <div class="yard-left">
          <h3>Class</h3><div class="pick">${classes}</div>
          <h3>Guns</h3><div class="pick guns">${guns}</div>
          <div class="desc" id="yardDesc"></div>
          <h3>${esc(st.name)} · ${st.guns} guns a side</h3>
          <div class="stats">
            ${row('Hull', st.hullMax, was.hullMax, (v) => v)}
            ${row('Crew', st.crewMax, was.crewMax, (v) => v)}
            ${row('Speed', st.speed, was.speed, pct)}
            ${row('Turning', st.turn, was.turn, pct)}
            ${row('Broadside', st.reload, was.reload, (v) => v.toFixed(1) + 's', -1)}
            ${row('Gun power', st.power, was.power, pct)}
            ${row('Best upwind', st.bestUpwind, was.bestUpwind, deg, -1)}
            ${row('Hold', Math.round(st.hold * CARGO_PER_HOLD), Math.round(was.hold * CARGO_PER_HOLD), (v) => v.toLocaleString())}
            ${row('At risk', st.value, was.value, (v) => v.toLocaleString(), -1)}
          </div>
          <div class="ton"><span>Tonnage ${st.weight.toFixed(1)} / ${st.tonnage}</span>
            <div class="bar"><i style="width:${loadPct}%" class="${st.load > 1.0001 ? 'bad' : ''}"></i></div>
            <small>A laden ship sails and turns slower and sits deeper.</small></div>
          <div class="problems">${st.problems.map((p) => `<div>${esc(p)}</div>`).join('')}</div>
        </div>
        <div class="yard-right">${slots}</div>
      </div>
      <div class="yard-foot">
        <button data-act="reset">Strip upgrades</button>
        <span class="hint">Esc or Y to leave · losing her loses all of it</span>
        <button data-act="apply" class="go" ${st.ok && !same ? '' : 'disabled'}>${same ? 'As fitted' : 'Fit out'}</button>
      </div>`;
    this.renderDesc();
  }

  /** The description of whatever the pointer is over, or of her class. */
  renderDesc() {
    const el = this.root.querySelector('#yardDesc');
    if (!el) return;
    const [kind, id] = (this.hover || 'cls:' + this.draft.cls).split(':');
    let title, text;
    if (kind === 'cls') {
      const c = CLASSES[id];
      title = `${c.name} · ${c.value.toLocaleString('en')} gold`;
      // (the boat every captain begins with comes from nowhere in particular and is at home nowhere)
      text = c.waters?.length ? `${c.blurb} ${c.origin}; sails ${c.waters.map((w) => WATERS[w].replace(/^The /, 'the ').replace(/:.*$/, '')).join(', ')}.` : c.blurb;
    }
    else if (kind === 'bat') {
      const b = BATTERY[id];
      title = `${b.name} · ${b.weight}t a gun`;
      text = b.desc;
    } else {
      const u = UPGRADES[id];
      title = `${u.name} · ${u.weight ? u.weight + 't' : 'no weight'}`;
      text = u.desc;
    }
    el.innerHTML = `<b>${esc(title)}</b> ${esc(text)}`;
  }
}
