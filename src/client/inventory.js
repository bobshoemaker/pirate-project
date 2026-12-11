import { AMMO, HULL_HARM } from '../damage.js';
import { performance } from '../sim/performance.js';
import { traderMenu } from './traders.js';
import { ownerOf, TRADERS } from '../sim/traders.js';
import { ITEMS, occupiedSlots, iconFor, footprint, columns, cellsFor, holdPlan, pack, LOOT_SPEED, SEARCH_TIME, entryId, isTurned, turnEntry, fits, useBlocked, CONSUMABLES } from '../sim/inventory.js';
import { ShipView } from './shipview.js';
import { servicePrice } from '../sim/fleet.js';
import { CLASSES, allowedAmmo, PLAYABLE, SLOTS, SLOT_NAMES, computeStats, defaultLoadout } from '../ships.js';
import { frameElement, giltURL, paperURL, brassURL } from './gilt.js';
const esc = (v) => String(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const PAGE = 30;
// The parts of her that take fittings, in the order of their rows in the ledger.
const FITTED = ['battery', ...SLOTS];
const image = (id) => `<img src="assets/inventory/${iconFor(entryId(id))}.png" alt="" draggable="false">`;
const button = (text, action, more = '', disabled = false) => `<button data-action="${action}" ${more} ${disabled ? 'disabled' : ''}>${text}</button>`;

let art = null;
/** The painted pieces the ledger is made of, as CSS variables on its root: made once, on first use. */
function paintArt(el) {
  art ??= { parch: giltURL(), paper: paperURL(0.45), brass: brassURL() };
  for (const [k, v] of Object.entries(art)) el.style.setProperty('--inv-' + k, `url(${v})`);
}


// little pixel-art pictures for her condition card (10 by 10, one letter a pixel, '.' clear), drawn as runs of rects
const PIXEL_INK = { k: '#2a1a0c', w: '#8a5228', l: '#c4874a', s: '#f4ead0', S: '#cbb98c', r: '#a6301e', f: '#e3a877' };
function pixelIcon(rows) {
  let rects = '';
  rows.forEach((row, y) => { for (let x = 0; x < row.length;) {
    const c = row[x]; let n = 1; while (row[x + n] === c) n++;
    if (PIXEL_INK[c]) rects += `<rect x="${x}" y="${y}" width="${n}" height="1" fill="${PIXEL_INK[c]}"/>`;
    x += n;
  } });
  return `<svg viewBox="0 0 ${rows[0].length} ${rows.length}" shape-rendering="crispEdges" aria-hidden="true">${rects}</svg>`;
}
const CONDITION_ICONS = {
  hull: pixelIcon([   // her hull side on: planking, a gunwale and a raised stern
    '..........',
    '.......kkk',
    '.......klk',
    'k......kwk',
    'kkkkkkkkwk',
    'klllllllwk',
    'kwwwwwwwwk',
    '.klllllllk',
    '..kwwwwwk.',
    '...kkkkk..',
  ]),
  sails: pixelIcon([  // a square sail bellied out on its yards, a pennant at the masthead
    '....kr....',
    '....krr...',
    'kwwwwwwwwk',
    '.ksssssSk.',
    '.ksssssSk.',
    '.ksssssSk.',
    '..ksssSk..',
    'kwwwwwwwwk',
    '....kw....',
    '....kw....',
  ]),
  crew: pixelIcon([   // a hand in a red bandana and a striped shirt, one eye under a patch
    '...kkkk...',
    '..krrrrk..',
    '.krrrrrrkr',
    '.kffffffk.',
    '.kfkffkkk.',
    '.kffffffk.',
    '..kffffk..',
    '.kkkffkkk.',
    '.ksrsrsrk.',
    '.ksrsrsrk.',
  ]),
  weight: pixelIcon([ // a cargo crate, cross-braced
    '..........',
    'kkkkkkkkkk',
    'kllllllllk',
    'kwlwwwwlwk',
    'kwwlwwlwwk',
    'kwwwllwwwk',
    'kwwlwwlwwk',
    'kwlwwwwlwk',
    'kllllllllk',
    'kkkkkkkkkk',
  ]),
};

export class Inventory {
  constructor(send, guns) {
    this.send = send; this.guns = guns; this.open = false; this.key = '';
    this.selected = null; this.dragSource = null; this.tab = 'stash'; this.page = 0; this.notice = '';
    this.root = document.createElement('section'); this.root.id = 'inventory'; this.root.hidden = true;
    this.root.setAttribute('aria-label', 'Ship inventory'); this.root.setAttribute('role', 'dialog');
    // the ledger is laid on parchment in a gilt frame: the frame is a canvas of its own, the pages are redrawn inside it
    this.content = document.createElement('div'); this.content.className = 'inventory-pages';
    this.root.append(this.content);
    // the ship's portrait: one stage kept for good, so its camera can glide between its views
    this.vessel = new ShipView();
    document.body.append(this.root);
    paintArt(this.root);
    this.button = document.createElement('button'); this.button.id = 'inventory-toggle'; this.button.textContent = 'Inventory · I';
    paintArt(this.button);
    // it sits on the purse along the top, beside the gold and the hold it opens; on its own if there's no purse
    (document.getElementById('purse') || document.body).append(this.button); this.button.onclick = () => this.toggle();
    this.root.addEventListener('click', (e) => {
      if (this.suppressClick) { this.suppressClick = false; return; }
      this.click(e);
    });
    // The portrait looks at whatever part of her the pointer is over in the ledger: a row of equipment slots.
    // Over the portrait itself it stays where it is, so the part can be turned about; anywhere else it draws back.
    const look = (e) => {
      if (this.dragSource || this.pointerItem) return;
      const el = e.target.closest?.('[data-part], .vessel-stage');
      if (!el?.classList.contains('vessel-stage')) this.lookAt(el?.dataset.part || null);
      else clearTimeout(this.looking);
    };
    this.root.addEventListener('pointerover', look);
    this.root.addEventListener('focusin', look);
    this.root.addEventListener('pointerleave', () => this.lookAt(null));
    // Pointer dragging works for both mouse and touch, without browser-native drag quirks.
    this.root.addEventListener('pointerdown', (e) => {
      const el = e.target.closest('[data-item][data-source]');
      if (e.button !== 0 || !el || !this.allowedSource(el.dataset)) return;
      this.pointerItem = { source: this.source(el.dataset), x: e.clientX, y: e.clientY, id: e.pointerId };
      this.dragTurned = this.pointerItem.source.turned;
      this.suppressClick = false;
    });
    this.root.addEventListener('pointermove', (e) => {
      const p = this.pointerItem; if (!p || p.id !== e.pointerId) return;
      if (!this.dragSource && Math.hypot(e.clientX - p.x, e.clientY - p.y) < 6) return;
      if (!this.dragSource) {
        this.root.setPointerCapture(e.pointerId);
        this.dragSource = p.source; this.selected = p.source;
        if (this.parts) this.parts.inspector.hidden = true;      // the card would lie over the places to drop on
        this.root.classList.add('dragging');
        for (const target of this.root.querySelectorAll('[data-target]')) target.classList.toggle('compatible', this.accepts(p.source, target.dataset));
        this.ghost = document.createElement('div'); this.ghost.className = 'inventory-drag-ghost';
        this.ghost.innerHTML = image(p.source.item); document.body.append(this.ghost);
        this.sizeGhost();
      }
      this.ghost.style.left = e.clientX + 'px'; this.ghost.style.top = e.clientY + 'px';
      this.lastPointer = [e.clientX, e.clientY]; this.previewDrop();
    });
    const finishPointer = (e) => {
      if (!this.pointerItem || this.pointerItem.id !== e.pointerId) return;
      if (this.dragSource) {
        const target = this.targetAt(e.clientX, e.clientY);
        if (e.type === 'pointerup' && target) this.drop(this.dragSource, target.dataset);
        this.suppressClick = true;      // the click that ends a drag is not a click; a drag that ends in none must not eat the next
        setTimeout(() => { this.suppressClick = false; }, 0);
      }
      if (this.root.hasPointerCapture(e.pointerId)) this.root.releasePointerCapture(e.pointerId); this.pointerItem = null; this.endDrag();
    };
    this.root.addEventListener('pointerup', finishPointer);
    this.root.addEventListener('pointercancel', finishPointer);
    this.root.addEventListener('dragstart', (e) => {
      if (this.pointerItem) { e.preventDefault(); return; }
      const el = e.target.closest('[data-item][data-source]');
      if (!el || !this.allowedSource(el.dataset)) { e.preventDefault(); return; }
      this.dragSource = this.source(el.dataset); this.selected = this.dragSource;
      if (this.parts) this.parts.inspector.hidden = true;
      e.dataTransfer.setData('text/plain', this.dragSource.item); e.dataTransfer.effectAllowed = 'move';
      this.root.classList.add('dragging');
      for (const target of this.root.querySelectorAll('[data-target]')) target.classList.toggle('compatible', this.accepts(this.dragSource, target.dataset));
    });
    this.root.addEventListener('dragover', (e) => {
      const el = e.target.closest('[data-target]');
      if (el && this.dragSource && this.accepts(this.dragSource, el.dataset)) { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; }
    });
    this.root.addEventListener('drop', (e) => {
      e.preventDefault(); const el = e.target.closest('[data-target]');
      if (el && this.dragSource) this.drop(this.dragSource, el.dataset);
      this.endDrag();
    });
    this.root.addEventListener('dragend', () => this.endDrag());
    // a right-click turns an item a quarter round where it lies; so does R, on what's picked up or held
    this.root.addEventListener('contextmenu', (e) => {
      const el = e.target.closest('[data-item][data-source]');
      if (!el || !['cargo', 'stash'].includes(el.dataset.source)) return;
      e.preventDefault();
      if (this.allowedSource(el.dataset)) this.command({ action: 'rotate', bag: el.dataset.source, index: Number(el.dataset.index) });
    });
    // the item's card stays by its item when the page moves under it
    window.addEventListener('resize', () => this.open && this.placeCard());
    this.root.addEventListener('scroll', () => this.placeCard(), true);
    document.addEventListener('keydown', (e) => {
      if (!this.open || e.code !== 'KeyR' || e.repeat || e.ctrlKey || e.metaKey || e.altKey || e.target.closest?.('input, textarea')) return;
      e.preventDefault();
      if (this.dragSource) { this.dragTurned = !this.dragTurned; this.sizeGhost(); this.previewDrop(); }
      else if (this.selected && ['cargo', 'stash'].includes(this.selected.source) && this.allowedSource(this.selected)) this.command({ action: 'rotate', bag: this.selected.source, index: this.selected.index });
    });
  }
  /** The entry the dragged item would land as: turned or not, as R last left it. */
  dragEntry() { return turnEntry(this.dragSource.item, this.dragTurned); }
  sizeGhost() {
    if (!this.ghost || !this.dragSource) return;
    const [w, h] = footprint(this.dragEntry());
    this.ghost.style.width = 64 * w + 'px'; this.ghost.style.height = 64 * h + 'px';
  }
  /** Turn the portrait to a part of her (the slot kinds), or back to the whole of her: after a moment, so that a pointer passing over does not send it off. */
  lookAt(part) {
    clearTimeout(this.looking);
    this.looking = setTimeout(() => this.vessel.setView(part || 'ship'), part ? 90 : 260);
  }
  /** Mark where a dragged item would land in the hold's grid: `entry` at cell `index`, green if it fits. Null clears it. */
  mark(entry, index, ok) {
    const grid = this.root.querySelector('.hold-pane .item-grid');
    grid?.querySelector('.drop-ghost')?.remove();
    if (entry == null || !grid) return;
    const cols = holdPlan(this.profile.ship.cls, this.profile.ship.holdMax).cols, [w, h] = footprint(entry), c = index % cols, r = Math.floor(index / cols);
    grid.insertAdjacentHTML('beforeend', `<i class="drop-ghost ${ok ? 'fits' : 'blocked'}" style="grid-column:${c + 1} / span ${Math.min(w, cols - c)};grid-row:${r + 1} / span ${h}"></i>`);
  }
  /** What a dragged item would be dropped on at a point: a cell or a socket. On the rule between two cells of a grid it is the nearest of them. */
  targetAt(x, y) {
    const under = document.elementFromPoint(x, y), hit = under?.closest('[data-target]');
    if (hit || !under?.classList.contains('item-grid')) return hit && this.root.contains(hit) ? hit : null;
    let best = null, near = 12;
    for (const cell of under.querySelectorAll(':scope > [data-target]')) {
      const r = cell.getBoundingClientRect(), d = Math.hypot(Math.max(r.left - x, 0, x - r.right), Math.max(r.top - y, 0, y - r.bottom));
      if (d < near) { near = d; best = cell; }
    }
    return best;
  }
  /** While dragging: the portrait follows the pointer as it would a bare one, and over the hold the cells the item would take are marked. */
  previewDrop() {
    const src = this.dragSource, at = this.lastPointer;
    const under = src && at && document.elementFromPoint(at[0], at[1]);
    if (!under?.closest('.vessel-stage')) this.lookAt(under?.closest('[data-part]')?.dataset.part || null);
    const cell = under && this.targetAt(at[0], at[1])?.closest('.hold-pane [data-target="cargo"]');
    if (!cell || !this.accepts(src, cell.dataset)) return this.mark(null);
    const p = this.profile, layout = [...(p.inventory.layout?.cargo || [])], index = Number(cell.dataset.index), entry = this.dragEntry();
    if (src.source === 'cargo') layout[src.index] = null;
    else if (src.source !== 'loot' && layout[index]) layout[index] = null;   // a swap: what's there goes back where this came from (loot is never swapped)
    this.mark(entry, index, fits(layout, entry, index, 'cargo', p.ship.holdMax - (src.source === 'loot' ? p.ship.cargo : 0), p.ship));
  }
  endDrag() {
    this.ghost?.remove(); this.ghost = null; this.lastPointer = null;
    this.mark(null);
    this.dragSource = null; this.root.classList.remove('dragging');
    for (const el of this.root.querySelectorAll('.compatible')) el.classList.remove('compatible');
    this.key = '';
  }
  source(d) { return { item: d.item, source: d.source, index: Number(d.index), turned: d.turned === '1' }; }
  allowedSource(d) { return !!ITEMS[d.item] && (this.profile?.inside || d.source === 'cargo' || d.source === 'loot'); }
  /** The loot shown in the pane at sea, if she has searched it: what is in it can be carried to the hold, and from it. */
  openLoot() { const c = this.profile?.nearbyLoot?.find((q) => q.id === this.crate); return c?.searched ? c : null; }
  accepts(source, target) {
    const home = this.profile?.inside, def = ITEMS[source.item];
    if (!def) return false;
    // loot adrift: into the hold from it, and out of the hold into it, at sea and only once it is searched
    if (source.source === 'loot') return !home && target.target === 'cargo' && !!this.openLoot();
    if (target.target === 'loot') return !home && source.source === 'cargo' && !!this.openLoot();
    if (target.target === 'equipment') return home && source.source !== 'equipped' && target.slot === (def.kind === 'battery' ? 'battery' : def.slot);
    if (target.target === 'cargo' || target.target === 'stash') {
      if (!home && (source.source !== 'cargo' || target.target !== 'cargo')) return false;
      return source.source !== 'equipped' || (def.kind === 'equipment' && !target.item);
    }
    return false;
  }
  drop(source, target) {
    if (!this.accepts(source, target)) { this.notice = 'That item does not fit here.'; this.key = ''; return; }
    if (source.source === 'loot') {
      const turned = this.dragSource === source ? this.dragTurned : source.turned;
      this.command({ action: 'take', crate: this.crate, item: source.item, to: Number(target.index), turned: !!turned });
    } else if (target.target === 'loot') {
      this.command({ action: 'leave', crate: this.crate, from: source.index });
    } else if (target.target === 'equipment') {
      this.command({ action: 'equip', item: source.item, source: source.source, slot: target.slot, index: Number(target.index) });
    } else if (source.source === 'equipped') {
      this.command({ action: 'unequip', item: source.item, destination: target.target, to: Number(target.index) });
    } else {
      const turned = this.dragSource === source ? this.dragTurned : source.turned;
      this.command({ action: 'move', source: source.source, destination: target.target, from: source.index, to: Number(target.index), turned: !!turned });
    }
    this.selected = null; this.notice = ''; this.key = '';
  }
  command(cmd) { this.send({ c: 'inventory', ...cmd }); }
  click(e) {
    const sheet = this.root.querySelector('.equipment-performance[open]');
    if (sheet && !sheet.contains(e.target)) sheet.open = false;
    const el = e.target.closest('button'); if (!el || el.disabled) return;
    const d = el.dataset;
    if (d.action) {
      if (d.action === 'close') return this.toggle();
      if (d.action === 'tab') { this.tab = d.tab; this.selected = null; }
      else if (d.action === 'trader') { this.tab='merchant'; this.trader=d.trader; this.traderSection='stock'; this.selected=null; }
      else if (d.action === 'traderSection') this.traderSection=d.section;
      else if (d.action === 'deliver') this.command({action:'deliver',trader:d.trader,contract:d.contract});
      else if (d.action === 'tradeSell') this.command({action:'sell',trader:d.trader,item:d.item,qty:Number(d.qty||1)});
      else if (d.action === 'visitSeller') {this.tab='merchant';this.trader=ownerOf(this.selected.item);this.traderSection='sell';this.selected=null;}
      else if (d.action === 'page') this.page = Math.max(0, this.page + Number(d.step));
      else if (d.action === 'launch') { this.toggle(); this.onLaunch?.(); }     // the voyage picker (main.js)
      else if (d.action === 'search') this.send({ c: 'search', id: Number(d.id) });
      else if (d.action === 'crate') { this.crate = Number(d.crate); this.selected = null; }
      else if (d.action === 'clear') this.selected = null;
      else if (d.action === 'prize') { this.send({ c: 'prize', id: Number(d.id), act: d.act }); this.confirmPrize = null; }    // an order for a prize (src/client/prizes.js)
      else if (d.action === 'confirm') this.confirmPrize = Number(d.id);
      else if (d.action === 'service') this.command({action:'service'});
      else if (d.action === 'selectShip') { this.command({action:'selectShip',item:d.item}); this.selected=null; }
      else if (d.action === 'ship' || d.action === 'buy') this.command({ action: d.action, item: d.item, trader:d.trader });
      else if (this.selected) {
        const s = this.selected;
        if (d.action === 'unequip') this.command({ action: 'unequip', item: s.item, destination: 'stash' });
        else if (d.action === 'transfer') this.command({ action: s.source === 'cargo' ? 'unload' : 'load', item: s.item });
        else this.command({ action: d.action, item: s.item });
        this.selected = null;
      }
      this.key = ''; this.update(this.profile); return;
    }
    if (this.selected && d.target && this.accepts(this.selected, d)) {
      if (this.selected.source !== d.source || this.selected.index !== Number(d.index)) { this.drop(this.selected, d); return; }
    }
    const again = this.selected && d.item === this.selected.item && d.source === this.selected.source && (d.source === 'equipped' || Number(d.index) === this.selected.index);
    this.selected = d.item && !again ? this.source(d) : null; this.notice = ''; this.key = ''; this.update(this.profile);
  }
  toggle() {
    this.open = !this.open; this.root.hidden = !this.open; this.key = ''; this.selected = null;
    if (this.open && !this.frame) this.frame = frameElement(this.root);
    if (this.open) { this.update(this.profile); this.root.querySelector('button')?.focus(); } else this.button.focus();
  }
  cell(entry, source, index, extra = '', no = index + 1) {
    const id = entryId(entry), selected = this.selected?.source === source && this.selected.index === index;
    const name = id ? ITEMS[id].name : 'Empty slot', size = id ? footprint(entry) : null;
    const canDrag = id && this.allowedSource({ item: id, source });
    return `<button class="item-cell ${id ? 'filled ' + ITEMS[id].kind : 'empty'} ${selected ? 'selected' : ''}" data-target="${source}" data-source="${source}" data-index="${index}" ${id ? `data-item="${id}" data-turned="${isTurned(entry) ? 1 : 0}"` : ''} draggable="${!!canDrag}" aria-label="${esc(name)} · ${source} slot ${no}" title="${esc(name)}${id ? ' · ' + size.join(' × ') + ' slots' : ''}" ${extra}>${id ? image(id) + `<b class="item-size">${size.join('×')}</b><span>${esc(name)}</span>` : `<i>${String(no).padStart(2,'0')}</i>`}</button>`;
  }
  grid(bag, slots, start = 0, count = slots.length) {
    // a hold is drawn to its ship's own plan: only the cells that are hers, each on a board of her planking, numbered in her order
    const ship = this.profile.ship, plan = bag === 'cargo' ? holdPlan(ship.cls, ship.holdMax) : null, cols = plan ? plan.cols : columns(bag);
    const position = (index,w=1,h=1) => `style="grid-column:${index%cols+1} / span ${w};grid-row:${Math.floor(index/cols)+1} / span ${h}"`;
    const occupied = new Set(slots.flatMap((id,i)=>id ? cellsFor(id,i,bag,Infinity,plan || Infinity) || [] : []));
    const open = plan ? plan.open : Array.from({length:count},(_,i)=>start+i);
    const boards = plan ? ['edge', 'plank'].map((k) => plan.open.map((c) => `<i class="hold-board ${k}" ${position(c)}></i>`).join('')).join('') : '';
    const empty = boards + open.map((c,n)=>occupied.has(c) ? '' : this.cell(null,bag,c,position(c-start),plan ? n+1 : c+1)).join('');
    const items = slots.slice(start,start+count).map((id,i)=> {
      if (!id) return '';
      const [w,h] = footprint(id);
      return this.cell(id,bag,start+i,position(i,w,h));
    }).join('');
    return `<div class="item-grid" aria-label="${bag} slots">${empty}${items}</div>`;
  }
  /**
   * Her equipment slots, one row to a part of her (the cannons, then FITTED), each with its sockets and, in a line under them, what is in them.
   * A row carries data-part: the portrait goes in on that part while the pointer is over it (see the constructor).
   * The hold's row is the exception: there is nothing of it to see on deck, so the hold's grid lights up instead (inventory.css).
   */
  slots(s, home) {
    return FITTED.map((kind) => {
      const n = kind === 'battery' ? 1 : CLASSES[s.cls].slots[kind] || 0;
      if (!n) return '';
      const fitted = kind === 'battery' ? ['battery_' + s.loadout.battery] : s.loadout.upgrades.filter((id) => ITEMS['upgrade_' + id].slot === kind).map((id) => 'upgrade_' + id);
      const label = kind === 'battery' ? 'Cannons' : SLOT_NAMES[kind];
      const sockets = Array.from({ length: n }, (_, i) => {
        const id = fitted[i];
        return `<button class="fitting ${id ? 'filled' : ''}" data-target="equipment" data-slot="${kind}" data-index="${i}" data-source="equipped" ${id ? `data-item="${id}"` : ''} draggable="${!!(id && home && kind !== 'battery')}" aria-label="${label} slot ${i + 1}${id ? ': ' + esc(ITEMS[id].name) : ': empty'}" title="${id ? esc(ITEMS[id].name) : 'Drop ' + label.toLowerCase() + ' equipment here'}">${id ? image(id) : '<span>+</span>'}</button>`;
      }).join('');
      // however many sockets a part has they go in the one row: four to a line, smaller ones five, and so on down
      const names = fitted.map((id) => ITEMS[id].name).join(', ');
      return `<div class="slot-row ${n > 4 ? 'many' : ''}" data-part="${kind}"><small>${label} <em>${fitted.length} / ${n}</em></small><div class="slot-sockets">${sockets}</div><p class="slot-names ${names ? '' : 'empty'}" title="${esc(names)}">${esc(names) || 'Nothing fitted'}</p></div>`;
    }).join('');
  }
  details(p) {
    const s = this.selected, d = s && ITEMS[s.item];
    if (!d) return '';
    const home = p.inside, sale = d.kind === 'loot' ? d.price : Math.floor(d.price / 2);
    return `<div class="item-inspector">${image(s.item)}<div><small>${d.kind.toUpperCase()} · ${footprint(s.item).join(" × ")} SLOTS</small><strong>${esc(d.name)}</strong><p>${esc(d.description)}</p><div class="inspector-actions">${s.source === 'loot' ? '<span class="pane-hint">Drag it into a clear space in your hold.</span>' : s.source === 'equipped' ? button('Unequip', 'unequip', '', !home || d.kind === 'battery') : `${button(s.source === 'cargo' ? 'Store' : 'Load aboard', 'transfer', '', !home)}${d.kind === 'consumable' && s.source === 'cargo' ? button('Use', 'use', `title="${esc(useBlocked(s.item, p.ship, home) || 'Use it now')}"`, !!useBlocked(s.item, p.ship, home)) : ''}${s.source === 'stash' ? button('Visit ' + TRADERS[ownerOf(s.item)]?.name + ' to sell', 'visitSeller', '', !home) : ''}`}</div></div>${button('×', 'clear', 'class="card-close" aria-label="Close this card"')}</div>`;
  }
  /**
   * At sea: the loot adrift within reach (the server's nearbyLoot, nearest first). One is shown at a time, chosen by its
   * tab. Unsearched, it has a button to search it, and a bar while that goes on; searched, what is in it lies in a box,
   * to be dragged into the hold, and what is in the hold can be dragged back into it.
   */
  lootPane(p) {
    const list = p.nearbyLoot || [], s = p.ship;
    if (!list.some((q) => q.id === this.crate)) this.crate = list[0]?.id ?? null;
    const c = list.find((q) => q.id === this.crate), what = c && esc(c.source.toLowerCase());
    const head = `<div class="pane-title"><div><small>II · ADRIFT NEARBY</small><h3>Loot</h3></div><span>${list.length ? list.length + ' WITHIN REACH' : 'NONE IN REACH'}</span></div>`;
    if (!c) return head + `<div class="loot-note"><p>Nothing adrift within reach.</p><p class="pane-hint">A ship you sink leaves what she carried floating where she went down. Sail up to it, heave to, and search it here; then drag what you want into your hold.</p></div>`;
    const tabs = list.length > 1 ? `<nav class="inventory-tabs loot-tabs">${list.map((q) => button(esc(q.source) + (q.searched ? ' ✓' : ''), 'crate', `data-crate="${q.id}" class="${q.id === c.id ? 'active' : ''}"`)).join('')}</nav>` : '';
    if (c.searched) {
      const layout = pack(c.items, 'loot') || [];
      return head + tabs + `<p class="loot-lead">The ${what}’s cargo</p><div class="loot-box" data-target="loot">${this.grid('loot', layout, 0, Math.max(10, Math.ceil(layout.length / 5) * 5))}</div>`
        + '<p class="pane-hint">Drag what you want into a clear space in your hold; R turns it as you carry it. Drag something from the hold back into the box to leave it and make room.</p>';
    }
    if (c.left != null) {
      const done = Math.max(0, Math.min(1, 1 - c.left / SEARCH_TIME));
      return head + tabs + `<div class="loot-note"><p>Searching the ${what}…</p><div class="search-track"><i style="--from:${(done * 100).toFixed(1)}%;animation-duration:${c.left}s"></i></div><p class="pane-hint">Stay hove to beside it, or the search is given up.</p></div>`;
    }
    const slow = Math.abs(s.speed || 0) <= LOOT_SPEED;
    return head + tabs + `<div class="loot-note"><p>The ${what}’s cargo, floating where she went down.</p>${button(slow ? 'Search it' : 'Heave to, to search it', 'search', `data-id="${c.id}"`, !slow)}<p class="pane-hint">A search takes ${SEARCH_TIME} seconds, hove to beside it. Then what is in it can be dragged into your hold.</p></div>`;
  }
  performance(s) {
    const st = computeStats(s.loadout, this.guns(s.cls));
    const stock = computeStats(defaultLoadout(s.cls), this.guns(s.cls));
    const pct = n => Math.round(n * 100) + '%';
    const health = (s.rigHp || []).length ? s.rigHp.reduce((a,b)=>a+b,0)/s.rigHp.length/100 : 1;
    const perf = performance(s.sailHealth ?? health, s.crew/s.crewMax, ((s.itemCargoWeight || 0)+(s.cargo || 0))/st.cargoWeightMax);
    const ammo = AMMO[s.ammo] || AMMO.round;
    return `<details class="equipment-performance"><summary>Detailed ship stats</summary><div class="performance-sheet"><h4>Detailed ship stats</h4>
      <p>${ammo.name} · Base hull damage per projectile ${(ammo.hull*HULL_HARM*st.power).toFixed(2)} · Armor penetration ${Math.round(ammo.pen*100)} points</p>
      <p>Usable ammo: ${allowedAmmo(s.loadout.battery).map(id=>AMMO[id].name).join(' · ')}. Chase guns use round or chain shot.</p>
      <p>Damage shown before distance, impact angle and target armor.</p>
      <p>Hull strength ${st.hullMax} · Hull damage reduction ${pct(1-st.armor)} (before ammo penetration)</p>
      <p>Speed ${pct(st.speed/stock.speed)} · Turn rate ${pct(st.turn/stock.turn)} · Acceleration ${pct(st.acceleration/stock.acceleration)} · Sail handling ${pct(st.handling/st.sailTime)}</p>
      <p>Broadside reload ${st.reload.toFixed(2)}s · Shot power ${pct(st.power)} · Reach ${pct(st.range)} · Scatter ${pct(st.spread)}</p>
      <p>Current efficiency: speed ${pct(perf.speed)} · turning ${pct(perf.turn)} · acceleration ${pct(perf.acceleration)} · reload ${pct(perf.reload)} (${(st.reload/perf.reload).toFixed(2)}s) · current scatter ${pct(st.spread*perf.spread)}</p>
      <p>Broken sails cost 50% speed and turning; depleted crew costs another 25%. Crew alone slows reload and widens scatter by up to 50%.</p>
      <p>Ammo: round shot penetrates 10 armor points; chain 2; grape 0. Chain targets sails, grape targets crew.</p>
      <p>Fitted weight ${st.weight.toFixed(1)} / ${st.tonnage} tons · The guns and fittings she carries. The more of her tonnage is used, the slower she sails (up to 8%) and turns (up to 11%); she cannot be fitted past it.</p>
      <p>Cargo weight ${Math.round((s.itemCargoWeight || 0)+(s.cargo || 0))} / ${st.cargoWeightMax} · Full hold weight costs at most 15% speed. Damage and cargo combined cannot reduce speed below 25%.</p>
      <p>Speed and turn compare with your ship’s standard fit. Gun percentages compare with medium guns. Lower scatter is better. Equipment reload and handling assume a healthy full crew; cargo, wind and damage affect performance at sea.</p></div></details>`;
  }
  fleetCards(p) {
    const f=p.fleet;
    if (!f) return '<p>Loading fleet…</p>';
    return `<p>${f.count} / ${f.capacity} owned vessels · Beginner berth is separate.</p><p>Cargo, fittings and damage stay with each vessel. Only the deployed vessel is lost.</p>${f.migrationNotice ? `<p>${esc(f.migrationNotice)}</p>` : ''}${f.vessels.map(v=>`<div class="fleet-card"><img src="assets/inventory/${["sloop","brig","frigate"].includes(CLASSES[v.cls].art) ? CLASSES[v.cls].art : "sloop"}-deck.png" alt=""><div><h4>${esc(CLASSES[v.cls].name)} · ${esc(v.id)} ${f.activeId===v.id?'— Active':''}</h4><p>Hull ${Math.round(v.hull)}% · Cargo ${occupiedSlots(v.cargo)} / ${v.capacity}<br>${['battery_'+v.loadout.battery,...v.loadout.upgrades.map(id=>'upgrade_'+id)].map(id=>esc(ITEMS[id].name)).join(', ')}</p>${button(f.activeId===v.id?'Active loadout shown':'Select & fit','selectShip',`data-item="${esc(v.id)}"`,!p.inside || f.activeId===v.id)}</div></div>`).join('')}<h4>Acquire another vessel</h4>${button('Visit Elias Rook · Fleet broker','trader','data-trader="elias"',!p.inside)}`;
  }
  update(p) {
    this.profile = p; if (!p?.inventory || !this.open || this.dragSource || this.pointerItem) return;
    const { inventory: inv, ship: s } = p, home = p.inside;
    if (this.selected && this.selected.source !== 'equipped' && entryId(inv.layout?.[this.selected.source]?.[this.selected.index]) !== this.selected.item) this.selected = null;
    const key = JSON.stringify([inv, p.fleet, p.traders, this.trader, this.traderSection, home, p.gold, s.ammo, s.sailHealth, s.rigHp, s.itemCargoWeight, s.cargo, s.crew, s.crewMax, s.spares, s.loadout, Math.ceil(s.hull), Math.ceil(s.boostLeft), Math.ceil(s.repairCooldown), Object.keys(CONSUMABLES).map((id) => useBlocked(id, s, home)), p.atBase, this.tab, this.page, this.selected, this.notice, home ? null : [this.crate, Math.abs(s.speed || 0) <= LOOT_SPEED, (p.nearbyLoot || []).map((c) => [c.id, c.source, c.searched, c.items, c.left != null])]]);
    if (key === this.key) return; this.key = key;
    const focus = document.activeElement?.closest('#inventory button')?.getAttribute('aria-label');
    const st = computeStats(s.loadout, this.guns(s.cls)), cargo = inv.layout?.cargo || [], stash = inv.layout?.stash || [];
    const pages = Math.max(1, Math.ceil((stash.length + 1) / PAGE)); this.page = Math.min(this.page, pages - 1);
    const used = occupiedSlots(inv.cargo);
    this.root.classList.toggle('trading',home && this.tab==='merchant');
    // The page is laid out once; its parts are refilled, and the ship's stage is never rebuilt, so its camera keeps moving.
    // Across the vessel's pane: her portrait, her equipment slots in a column, and the hold's grid. The slots lie
    // next to the hold so that a fitting has only a short way to be dragged between them.
    if (!this.parts) {
      this.content.innerHTML = `<header></header><div class="inventory-ribbon"></div><div class="inventory-body"><div class="loadout-layout"><section class="vessel-pane"><div class="pane-title"></div><div class="vessel-row"><i class="stage-slot"></i><div class="slot-list"></div><div class="hold-pane"></div></div><div class="vessel-info"></div></section><section class="storage-pane"></section></div></div><footer></footer><div class="item-card" hidden></div>`;
      const q = (sel) => this.content.querySelector(sel);
      this.parts = { header: q('header'), ribbon: q('.inventory-ribbon'), layout: q('.loadout-layout'), title: q('.vessel-pane > .pane-title'), slots: q('.slot-list'), hold: q('.hold-pane'), info: q('.vessel-info'), storage: q('.storage-pane'), inspector: q('.item-card'), footer: q('footer') };
      q('.stage-slot').replaceWith(this.vessel.el);
    }
    if (this.home !== home) { this.vessel.setView('ship'); this.content.querySelector('.inventory-body').scrollTop = 0; }
    this.home = home;
    const P = this.parts;
    P.header.innerHTML = `<div><small>THE QUARTERMASTER’S LEDGER</small><h2>${home ? 'Ready the ship' : 'Make room for fortune'}</h2></div><div class="header-tools"><span class="gold-count"><i class="coin"></i>${p.gold.toLocaleString()} <small>PIECES OF EIGHT</small></span>${button('×', 'close', 'aria-label="Close inventory"')}</div>`;
    P.ribbon.innerHTML = `<span class="status-dot ${home ? 'safe' : 'risk'}"></span>${home ? 'HIDEOUT · SAFE WATERS' : 'ON A VOYAGE · CARGO AT RISK'}<span class="ribbon-right">${home ? 'Fit at home. Fortune at sea.' : 'The voyage goes on while inventory is open.'}</span>`;
    P.title.innerHTML = `<div><small>I · YOUR VESSEL · ${home ? 'FITTINGS AND HOLD' : 'THE HOLD AT SEA'}</small><h3>${esc(CLASSES[s.cls].name)}${p.fleet?.activeId ? ' · ' + esc(p.fleet.activeId) : ''}</h3></div><span>${Math.ceil(s.hull)}% HULL · ${used} <em>/ ${s.holdMax} CELLS</em></span>`;
    const labels = { ship: 'Your ship' };
    for (const kind of FITTED) if (kind === 'battery' || CLASSES[s.cls].slots[kind]) labels[kind] = kind === 'battery' ? 'Cannons' : SLOT_NAMES[kind];
    this.vessel.update(s, labels, { home });
    P.layout.classList.toggle('at-sea', !home);
    P.slots.innerHTML = `<h4>Equipment</h4>${this.slots(s, home)}`;
    // the hold's grid is never scrolled: its cells are sized so that all of them fit the pane (inventory.css), from how many across and down she has
    const plan = holdPlan(s.cls, s.holdMax);
    P.hold.style.setProperty('--cols', plan.cols); P.hold.style.setProperty('--rows', plan.rows);
    P.hold.classList.toggle('dense', plan.cols > 5);
    P.hold.innerHTML = `<h4>The hold <em>${used} / ${s.holdMax}</em></h4><div class="hold-scroll">${this.grid('cargo', cargo, 0, s.holdMax)}</div><p class="pane-hint">Drag to stow. R or a right-click turns an item.</p>`;
    let condition = this.vessel.el.querySelector('.vessel-condition');
    if (!condition) { condition = document.createElement('div'); condition.className = 'vessel-condition'; this.vessel.el.append(condition); }
    const sailHealth = s.sailHealth ?? ((s.rigHp || []).length ? s.rigHp.reduce((a,b)=>a+b,0)/s.rigHp.length/100 : 1);
    // her condition, and how laden she is: the weight of what is in her hold against what she can carry (a full hold costs her some speed)
    const worn = (h) => h <= 0.25 ? 'critical' : h <= 0.5 ? 'worn' : '';
    const load = Math.round((s.itemCargoWeight || 0) + (s.cargo || 0)), laden = load / st.cargoWeightMax;
    condition.innerHTML = `<div class="condition-badges">${[
      ['hull','Hull',`${Math.ceil(st.hullMax*Math.max(0,s.hull)/100)} / ${st.hullMax}`,s.hull/100,worn(s.hull/100)],
      ['sails','Sails',`${Math.round(sailHealth*100)}%`,sailHealth,worn(sailHealth)],
      ['crew','Crew',`${Math.floor(s.crew)} / ${s.crewMax}`,s.crew/s.crewMax,worn(s.crew/s.crewMax)],
      ['weight','Weight',`${load} / ${st.cargoWeightMax}`,laden,laden >= 1 ? 'critical' : laden > 0.75 ? 'worn' : '']
    ].map(([id,label,value,fill,cls])=>`<div class="condition-badge ${cls}" aria-label="${label}: ${value}">${CONDITION_ICONS[id]}<span><small>${label}</small><strong>${value}</strong></span><i style="--health:${Math.max(0,Math.min(1,fill))*100}%"></i></div>`).join('')}</div>`;
    // her notes are one line under the row, so the page is one screen (her hull, sails and crew are on her portrait): the figures on the left; on the right her detailed stats
    // (a sheet that opens over the page) and, at home, the yard's service
    const sheet = P.info.querySelector('details')?.open;
    P.info.innerHTML = `<p class="vessel-facts">${s.boostLeft > 0 ? `<span class="buff">Speed boost · ${Math.ceil(s.boostLeft)}s</span>` : ''}${s.repairCooldown > 0 ? `<span class="buff">Repair cooldown · ${Math.ceil(s.repairCooldown)}s</span>` : ''}</p><div class="vessel-acts">${this.performance(s)}${home ? button('Recrew & provision · '+servicePrice(s,st)+' gold','service','',p.gold<servicePrice(s,st) || (s.crew>=s.crewMax && (s.spares || 0)>=st.jury)) : ''}</div>`;
    if (sheet) P.info.querySelector('details').open = true;
    // At sea the right of the page is the loot adrift within reach, to search and take from (ordering prizes, src/client/prizes.js, is out of the ledger).
    P.storage.innerHTML = !home ? this.lootPane(p) : `<div class="pane-title"><div><small>II · ${home ? 'LEFT SAFE AT HOME' : 'NEARBY FINDS'}</small><h3>${home ? 'The storehouse' : 'Search & salvage'}</h3></div><span>${home ? Object.values(inv.stash).reduce((a,b)=>a+b,0) + ' ITEMS' : 'LOOT'}</span></div>${home ? `<nav class="inventory-tabs">${button('Stash', 'tab', 'data-tab="stash" class="' + (this.tab === 'stash' ? 'active' : '') + '"')}${button('Traders', 'tab', 'data-tab="merchant" class="' + (this.tab === 'merchant' ? 'active' : '') + '"')}${button('Fleet', 'tab', 'data-tab="fleet" class="' + (this.tab === 'fleet' ? 'active' : '') + '"')}</nav>${this.tab === 'stash' ? this.grid('stash', stash, this.page * PAGE, PAGE) + `<div class="page-controls">${button('&lt;', 'page', 'data-step="-1" aria-label="Previous stash page"', this.page === 0)}<span>Chest ${this.page + 1} of ${pages}</span>${button('&gt;', 'page', 'data-step="1" aria-label="Next stash page"', this.page >= pages - 1)}</div>` : this.tab === 'merchant' ? traderMenu(p,this.trader,this.traderSection) : `<div class="fleet-list">${this.fleetCards(p)}</div>`}` : ''}`;
    P.inspector.innerHTML = home && this.tab === 'merchant' ? '' : this.details(p);
    P.footer.innerHTML = `<span class="${this.notice ? 'notice' : ''}">${this.notice ? esc(this.notice) : home ? 'Only fitted equipment and cargo leave with you.' : 'Get out by a way off the chart to bring these items home.'}</span>${home ? button('Choose a voyage', 'launch', 'class="primary"') : ''}`;
    if (focus) [...this.root.querySelectorAll('button[aria-label]')].find((b) => b.getAttribute('aria-label') === focus)?.focus({preventScroll:true});
    if (this.selected) for (const el of this.root.querySelectorAll('[data-target]')) el.classList.toggle('compatible', this.accepts(this.selected, el.dataset));
    this.placeCard();
  }
  /** The chosen item's card is a note pinned by it: under it where there is room, else over it, else beside it, and always on the page. */
  placeCard() {
    const card = this.parts?.inspector, s = this.selected; if (!card) return;
    const at = s && card.innerHTML && this.root.querySelector(s.source === 'equipped' ? `.fitting[data-item="${s.item}"]` : `.item-cell[data-source="${s.source}"][data-index="${s.index}"]`);
    card.hidden = !at; if (!at) return;
    const page = this.content.getBoundingClientRect(), a = at.getBoundingClientRect(), w = card.offsetWidth, h = card.offsetHeight, gap = 8;
    const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
    let x = a.left + a.width / 2 - w / 2, y = a.bottom + gap;
    if (y + h > page.bottom) y = a.top - gap - h;
    if (y < page.top) { y = a.top; x = a.right + gap + w <= page.right ? a.right + gap : a.left - gap - w; }
    card.style.left = Math.round(clamp(x, page.left, page.right - w) - page.left) + 'px';
    card.style.top = Math.round(clamp(y, page.top, page.bottom - h) - page.top) + 'px';
  }
}
