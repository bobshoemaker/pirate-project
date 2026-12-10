import { traderMenu } from './traders.js';
import { ownerOf, TRADERS } from '../sim/traders.js';
import { ITEMS, occupiedSlots, iconFor, footprint, columns, cellsFor } from '../sim/inventory.js';
import { SERVICE_PRICE } from '../sim/fleet.js';
import { CLASSES, PLAYABLE, SLOTS, SLOT_NAMES, computeStats, defaultLoadout } from '../ships.js';
import { C, Pix } from './pix.js';
import { frameElement, giltURL, paperURL, brassURL, paperAt } from './gilt.js';
const esc = (v) => String(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const PAGE = 30;
const image = (id) => `<img src="assets/inventory/${iconFor(id)}.png" alt="" draggable="false">`;
const button = (text, action, more = '', disabled = false) => `<button data-action="${action}" ${more} ${disabled ? 'disabled' : ''}>${text}</button>`;

/**
 * The sea the ship is laid out on, drawn as a piece of the chart: soft parchment,
 * a faded compass rose with its rhumb lines running out, and the chart's little
 * waves. 200 art px square, shown at two screen pixels each under the deck plan.
 */
function chartSeaURL() {
  const N = 200, pix = new Pix(N, N), c = N / 2;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) pix.plot(x, y, paperAt(x, y, 0.45));
  // rhumb lines: sixteen, dotted, from the rose out past the edge
  for (let k = 0; k < 16; k++) {
    const t = k * Math.PI / 8, x1 = c + Math.cos(t) * N, y1 = c + Math.sin(t) * N;
    let n = 0;
    pix.line(c, c, x1, y1, k % 4 ? C.paperLo : C.edge, 1, () => n++ % 3 === 0);
  }
  // the rose: long points to the quarters, short ones between, in faded ink
  for (const [n, len, off] of [[8, 36, Math.PI / 8], [4, 58, 0]]) {
    for (let j = 0; j < n; j++) {
      const t = j / n * Math.PI * 2 - Math.PI / 2 + off, w = len * 0.2;
      const tx = c + Math.cos(t) * len, ty = c + Math.sin(t) * len;
      const lx = c + Math.cos(t - Math.PI / 2) * w, ly = c + Math.sin(t - Math.PI / 2) * w;
      const rx = c + Math.cos(t + Math.PI / 2) * w, ry = c + Math.sin(t + Math.PI / 2) * w;
      pix.tri(c, c, tx, ty, lx, ly, n === 4 && j === 0 ? [214, 150, 120] : C.paperLo);
      pix.tri(c, c, tx, ty, rx, ry, C.paperHi);
      pix.line(tx, ty, lx, ly, C.edge); pix.line(tx, ty, rx, ry, C.edge);
    }
  }
  pix.ring(c, c, 64, C.edge); pix.ring(c, c, 67, C.edge);
  // the chart's waves: little arcs, scattered
  for (let i = 0; i < 26; i++) {
    const x = 8 + Math.floor(((i * 73) % 97) / 97 * (N - 16)), y = 8 + Math.floor(((i * 151) % 89) / 89 * (N - 16));
    if (Math.hypot(x - c, y - c) < 72) continue;
    pix.plot(x, y + 1, C.faded); pix.plot(x + 1, y, C.faded); pix.plot(x + 2, y, C.faded); pix.plot(x + 3, y + 1, C.faded);
    pix.plot(x + 4, y + 1, C.faded); pix.plot(x + 5, y, C.faded); pix.plot(x + 6, y, C.faded); pix.plot(x + 7, y + 1, C.faded);
  }
  const cv = document.createElement('canvas');
  cv.width = cv.height = N;
  cv.getContext('2d').putImageData(pix.img, 0, 0);
  return cv.toDataURL();
}
let art = null;
/** The painted pieces the ledger is made of, as CSS variables on its root: made once, on first use. */
function paintArt(el) {
  art ??= { parch: giltURL(), paper: paperURL(0.45), brass: brassURL(), sea: chartSeaURL() };
  for (const [k, v] of Object.entries(art)) el.style.setProperty('--inv-' + k, `url(${v})`);
}

export class Inventory {
  constructor(send, guns) {
    this.send = send; this.guns = guns; this.open = false; this.key = '';
    this.selected = null; this.dragSource = null; this.tab = 'stash'; this.page = 0; this.notice = '';
    this.root = document.createElement('section'); this.root.id = 'inventory'; this.root.hidden = true;
    this.root.setAttribute('aria-label', 'Ship inventory'); this.root.setAttribute('role', 'dialog');
    // the ledger is laid on parchment in a gilt frame: the frame is a canvas of its own, the pages are redrawn inside it
    this.content = document.createElement('div'); this.content.className = 'inventory-pages';
    this.root.append(this.content);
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
    // Pointer dragging works for both mouse and touch, without browser-native drag quirks.
    this.root.addEventListener('pointerdown', (e) => {
      const el = e.target.closest('[data-item][data-source]');
      if (e.button !== 0 || !el || !this.allowedSource(el.dataset)) return;
      this.pointerItem = { source: this.source(el.dataset), x: e.clientX, y: e.clientY, id: e.pointerId };
      this.suppressClick = false;
    });
    this.root.addEventListener('pointermove', (e) => {
      const p = this.pointerItem; if (!p || p.id !== e.pointerId) return;
      if (!this.dragSource && Math.hypot(e.clientX - p.x, e.clientY - p.y) < 6) return;
      if (!this.dragSource) {
        this.root.setPointerCapture(e.pointerId);
        this.dragSource = p.source; this.selected = p.source;
        this.root.classList.add('dragging');
        for (const target of this.root.querySelectorAll('[data-target]')) target.classList.toggle('compatible', this.accepts(p.source, target.dataset));
        this.ghost = document.createElement('div'); this.ghost.className = 'inventory-drag-ghost';
        const [w,h] = footprint(p.source.item); this.ghost.style.width = 64*w+'px'; this.ghost.style.height = 64*h+'px';
        this.ghost.innerHTML = image(p.source.item); document.body.append(this.ghost);
      }
      this.ghost.style.left = e.clientX + 'px'; this.ghost.style.top = e.clientY + 'px';
    });
    const finishPointer = (e) => {
      if (!this.pointerItem || this.pointerItem.id !== e.pointerId) return;
      if (this.dragSource) {
        const target = document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-target]');
        if (e.type === 'pointerup' && target && this.root.contains(target)) this.drop(this.dragSource, target.dataset);
        this.suppressClick = true;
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
  }
  endDrag() {
    this.ghost?.remove(); this.ghost = null;
    this.dragSource = null; this.root.classList.remove('dragging');
    for (const el of this.root.querySelectorAll('.compatible')) el.classList.remove('compatible');
    this.key = '';
  }
  source(d) { return { item: d.item, source: d.source, index: Number(d.index) }; }
  allowedSource(d) { return !!ITEMS[d.item] && (this.profile?.inside || d.source === 'cargo'); }
  accepts(source, target) {
    const home = this.profile?.inside, def = ITEMS[source.item];
    if (!def) return false;
    if (target.target === 'equipment') return home && source.source !== 'equipped' && target.slot === (def.kind === 'battery' ? 'battery' : def.slot);
    if (target.target === 'cargo' || target.target === 'stash') {
      if (!home && (source.source !== 'cargo' || target.target !== 'cargo')) return false;
      return source.source !== 'equipped' || (def.kind === 'equipment' && !target.item);
    }
    return false;
  }
  drop(source, target) {
    if (!this.accepts(source, target)) { this.notice = 'That item does not fit here.'; this.key = ''; return; }
    if (target.target === 'equipment') {
      this.command({ action: 'equip', item: source.item, source: source.source, slot: target.slot, index: Number(target.index) });
    } else if (source.source === 'equipped') {
      this.command({ action: 'unequip', item: source.item, destination: target.target, to: Number(target.index) });
    } else {
      this.command({ action: 'move', source: source.source, destination: target.target, from: source.index, to: Number(target.index) });
    }
    this.selected = null; this.notice = ''; this.key = '';
  }
  command(cmd) { this.send({ c: 'inventory', ...cmd }); }
  click(e) {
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
      else if (d.action === 'launch' || d.action === 'extract') this.send({ c: d.action === 'launch' ? 'exit' : 'enter' });
      else if (d.action === 'search') this.send({ c: 'search', id: Number(d.id) });
      else if (d.action === 'clear') this.selected = null;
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
    this.selected = d.item ? this.source(d) : null; this.notice = ''; this.key = ''; this.update(this.profile);
  }
  toggle() {
    this.open = !this.open; this.root.hidden = !this.open; this.key = ''; this.selected = null;
    if (this.open && !this.frame) this.frame = frameElement(this.root);
    if (this.open) { this.update(this.profile); this.root.querySelector('button')?.focus(); } else this.button.focus();
  }
  cell(id, source, index, extra = '') {
    const selected = this.selected?.source === source && this.selected.index === index;
    const name = id ? ITEMS[id].name : 'Empty slot';
    const canDrag = id && this.allowedSource({ item: id, source });
    return `<button class="item-cell ${id ? 'filled ' + ITEMS[id].kind : 'empty'} ${selected ? 'selected' : ''}" data-target="${source}" data-source="${source}" data-index="${index}" ${id ? `data-item="${id}"` : ''} draggable="${!!canDrag}" aria-label="${esc(name)} · ${source} slot ${index + 1}" title="${esc(name)}${id ? ' · ' + footprint(id).join(' × ') + ' slots' : ''}" ${extra}>${id ? image(id) + `<b class="item-size">${footprint(id).join('×')}</b><span>${esc(name)}</span>` : `<i>${String(index + 1).padStart(2,'0')}</i>`}</button>`;
  }
  grid(bag, slots, start = 0, count = slots.length) {
    const cols = columns(bag);
    const position = (index,w=1,h=1) => `style="grid-column:${index%cols+1} / span ${w};grid-row:${Math.floor(index/cols)+1} / span ${h}"`;
    const occupied = new Set(slots.flatMap((id,i)=>id ? cellsFor(id,i,bag) || [] : []));
    const empty = Array.from({length:count},(_,i)=>occupied.has(start+i) ? '' : this.cell(null,bag,start+i,position(i))).join('');
    const items = slots.slice(start,start+count).map((id,i)=> {
      if (!id) return '';
      const [w,h] = footprint(id);
      return this.cell(id,bag,start+i,position(i,w,h));
    }).join('');
    return `<div class="item-grid" aria-label="${bag} slots">${empty}${items}</div>`;
  }
  fittings(s, home) {
    const groups = ['battery', ...SLOTS];
    return `<div class="boat-stage"><span class="bow-label">BOW</span><img class="boat-deck" src="assets/inventory/${["sloop","brig","frigate"].includes(CLASSES[s.cls].art) ? CLASSES[s.cls].art : "sloop"}-deck.png" alt="${esc(CLASSES[s.cls].name)} deck with equipment slots" draggable="false">${groups.map((kind) => {
      const fitted = kind === 'battery' ? ['battery_' + s.loadout.battery] : s.loadout.upgrades.filter((id) => ITEMS['upgrade_' + id].slot === kind).map((id) => 'upgrade_' + id);
      const n = kind === 'battery' ? 1 : CLASSES[s.cls].slots[kind];
      return `<div class="fitting-group fitting-${kind}"><span class="fitting-label">${kind === 'battery' ? 'CANNONS' : SLOT_NAMES[kind].toUpperCase()}</span><div>${Array.from({ length: n }, (_, i) => {
        const id = fitted[i];
        return `<button class="fitting ${id ? 'filled' : ''}" data-target="equipment" data-slot="${kind}" data-index="${i}" data-source="equipped" ${id ? `data-item="${id}"` : ''} draggable="${!!(id && home && kind !== 'battery')}" aria-label="${kind} equipment slot ${i + 1}${id ? ': ' + esc(ITEMS[id].name) : ': empty'}" title="${id ? esc(ITEMS[id].name) : 'Drop ' + kind + ' equipment here'}">${id ? image(id) : '<span>+</span>'}</button>`;
      }).join('')}</div></div>`;
    }).join('')}<span class="stern-label">STERN</span></div>`;
  }
  details(p) {
    const s = this.selected, d = s && ITEMS[s.item];
    if (!d) return `<div class="item-inspector"><strong>${this.notice || 'Choose your next move'}</strong><p>Drag items between boxes, or select an item and click a destination. Matching equipment slots light up when dragging.</p></div>`;
    const home = p.inside, sale = d.kind === 'loot' ? d.price : Math.floor(d.price / 2);
    return `<div class="item-inspector">${image(s.item)}<div><small>${d.kind.toUpperCase()} · ${footprint(s.item).join(" × ")} SLOTS</small><strong>${esc(d.name)}</strong><p>${esc(d.description)}</p><div class="inspector-actions">${s.source === 'equipped' ? button('Unequip', 'unequip', '', !home || d.kind === 'battery') : `${button(s.source === 'cargo' ? 'Store' : 'Load aboard', 'transfer', '', !home)}${d.kind === 'consumable' && s.source === 'cargo' ? button('Use', 'use', '', s.item === 'boost' ? home || p.ship.boostLeft > 0 : p.ship.repairCooldown > 0 || p.ship.hull >= 100 && p.ship.leak <= 0) : ''}${s.source === 'stash' ? button('Visit ' + TRADERS[ownerOf(s.item)]?.name + ' to sell', 'visitSeller', '', !home) : ''}`}${button('Cancel selection', 'clear')}</div></div></div>`;
  }
  performance(s) {
    const st = computeStats(s.loadout, this.guns(s.cls));
    const stock = computeStats(defaultLoadout(s.cls), this.guns(s.cls));
    const pct = n => Math.round(n * 100) + '%';
    return `<details class="equipment-performance"><summary>Ship performance · equipment effects</summary>
      <p>Hull strength ${st.hullMax} · Direct armor ${pct(1-st.armor)} · Penetration resistance ${pct(1-st.pen)}</p>
      <p>Speed ${pct(st.speed/stock.speed)} · Turn rate ${pct(st.turn/stock.turn)} · Helm response ${pct(st.helmResponse)} · Sail handling ${pct(st.handling/st.sailTime)}</p>
      <p>Broadside reload ${st.reload.toFixed(2)}s · Shot power ${pct(st.power)} · Reach ${pct(st.range)} · Scatter ${pct(st.spread)}</p>
      <p>Speed and turn compare with your ship’s standard fit. Gun percentages compare with medium guns. Lower scatter is better. Reload and handling assume a healthy full crew; cargo, wind and damage affect performance at sea.</p></details>`;
  }
  fleetCards(p) {
    const f=p.fleet;
    if (!f) return '<p>Loading fleet…</p>';
    return `<p>${f.count} / ${f.capacity} owned vessels · Beginner berth is separate.</p><p>Cargo, fittings and damage stay with each vessel. Only the deployed vessel is lost.</p>${f.migrationNotice ? `<p>${esc(f.migrationNotice)}</p>` : ''}${f.vessels.map(v=>`<div class="fleet-card"><img src="assets/inventory/${["sloop","brig","frigate"].includes(CLASSES[v.cls].art) ? CLASSES[v.cls].art : "sloop"}-deck.png" alt=""><div><h4>${esc(CLASSES[v.cls].name)} · ${esc(v.id)} ${f.activeId===v.id?'— Active':''}</h4><p>Hull ${Math.round(v.hull)}% · Cargo ${occupiedSlots(v.cargo)} / ${v.capacity}<br>${['battery_'+v.loadout.battery,...v.loadout.upgrades.map(id=>'upgrade_'+id)].map(id=>esc(ITEMS[id].name)).join(', ')}</p>${button(f.activeId===v.id?'Active loadout shown':'Select & fit','selectShip',`data-item="${esc(v.id)}"`,!p.inside || f.activeId===v.id)}</div></div>`).join('')}<h4>Acquire another vessel</h4>${button('Visit Elias Rook · Fleet broker','trader','data-trader="elias"',!p.inside)}`;
  }
  update(p) {
    this.profile = p; if (!p?.inventory || !this.open || this.dragSource || this.pointerItem) return;
    const { inventory: inv, ship: s } = p, home = p.inside;
    if (this.selected && this.selected.source !== 'equipped' && inv.layout?.[this.selected.source]?.[this.selected.index] !== this.selected.item) this.selected = null;
    const key = JSON.stringify([inv, p.fleet, p.traders, this.trader, this.traderSection, home, p.gold, s.crew, s.crewMax, s.spares, s.loadout, Math.ceil(s.hull), Math.ceil(s.boostLeft), Math.ceil(s.repairCooldown), p.atBase, p.nearbyLoot, this.tab, this.page, this.selected, this.notice]);
    if (key === this.key) return; this.key = key;
    const scroll = this.home === home ? this.root.querySelector('.inventory-body')?.scrollTop || 0 : 0; this.home = home;
    const focus = document.activeElement?.closest('#inventory button')?.getAttribute('aria-label');
    const st = computeStats(s.loadout, this.guns(s.cls)), cargo = inv.layout?.cargo || [], stash = inv.layout?.stash || [];
    const pages = Math.max(1, Math.ceil((stash.length + 1) / PAGE)); this.page = Math.min(this.page, pages - 1);
    this.root.classList.toggle('trading',home && this.tab==='merchant');
    this.content.innerHTML = `<header><div><small>THE QUARTERMASTER’S LEDGER</small><h2>${home ? 'Ready the ship' : 'Make room for fortune'}</h2></div><div class="header-tools"><span class="gold-count"><i class="coin"></i>${p.gold.toLocaleString()} <small>PIECES OF EIGHT</small></span>${button('×', 'close', 'aria-label="Close inventory"')}</div></header>
      <div class="inventory-ribbon"><span class="status-dot ${home ? 'safe' : 'risk'}"></span>${home ? 'HIDEOUT · SAFE WATERS' : 'PRIVATE RAID · CARGO AT RISK'}<span class="ribbon-right">${home ? 'Fit at home. Fortune at sea.' : 'The raid continues while inventory is open.'}</span></div>
      <div class="inventory-body"><div class="loadout-layout"><section class="ship-pane"><div class="pane-title"><div><small>I · YOUR VESSEL</small><h3>${esc(CLASSES[s.cls].name)} · ${esc(p.fleet?.activeId || "")}</h3></div><span>${Math.ceil(s.hull)}% HULL</span></div>${this.fittings(s, home)}${this.performance(s)}<p>Crew ${Math.floor(s.crew)} / ${s.crewMax} · Usable spares ${Math.min(s.spares || 0,st.jury)} / ${st.jury}</p>${home ? button('Recrew & provision · '+SERVICE_PRICE+' gold','service','',p.gold<SERVICE_PRICE || (s.crew>=s.crewMax && (s.spares || 0)>=st.jury)) : ''}<p class="pane-hint">New quarters and spare spars may need provisioning. Service fills crew and fitted spares; it does not repair damage.</p><div class="ship-stats"><span>${st.used.hull || 0}/${CLASSES[s.cls].slots.hull} hull fittings</span><span>${st.weight.toFixed(1)}/${st.tonnage}t fitted</span></div><p class="pane-hint">${home ? 'Drag fittings onto their matching stations. Replacing a fitting returns the old one to storage.' : 'Equipment locked until you return home.'}</p></section>
      <section class="cargo-pane"><div class="pane-title"><div><small>II · TAKEN INTO THE RAID</small><h3>Cargo hold</h3></div><span>${occupiedSlots(inv.cargo)} <em>/ ${s.holdMax}</em></span></div><div class="capacity-track"><i style="width:${Math.min(100,occupiedSlots(inv.cargo)/s.holdMax*100)}%"></i></div>${this.grid('cargo', cargo, 0, s.holdMax)}<p class="pane-hint">Items need a clear rectangle of slots. Leave room for loot.</p>${s.boostLeft > 0 ? `<p class="buff">Speed boost · ${Math.ceil(s.boostLeft)}s</p>` : ''}${s.repairCooldown > 0 ? `<p class="buff">Repair cooldown · ${Math.ceil(s.repairCooldown)}s</p>` : ''}</section>
      <section class="storage-pane"><div class="pane-title"><div><small>III · ${home ? 'LEFT SAFE AT HOME' : 'NEARBY FINDS'}</small><h3>${home ? 'The storehouse' : 'Search & salvage'}</h3></div><span>${home ? Object.values(inv.stash).reduce((a,b)=>a+b,0) + ' ITEMS' : 'LOOT'}</span></div>${home ? `<nav class="inventory-tabs">${button('Stash', 'tab', 'data-tab="stash" class="' + (this.tab === 'stash' ? 'active' : '') + '"')}${button('Traders', 'tab', 'data-tab="merchant" class="' + (this.tab === 'merchant' ? 'active' : '') + '"')}${button('Fleet', 'tab', 'data-tab="fleet" class="' + (this.tab === 'fleet' ? 'active' : '') + '"')}</nav>${this.tab === 'stash' ? this.grid('stash', stash, this.page * PAGE, PAGE) + `<div class="page-controls">${button('&lt;', 'page', 'data-step="-1" aria-label="Previous stash page"', this.page === 0)}<span>Chest ${this.page + 1} of ${pages}</span>${button('&gt;', 'page', 'data-step="1" aria-label="Next stash page"', this.page >= pages - 1)}</div>` : this.tab === 'merchant' ? traderMenu(p,this.trader,this.traderSection) : `<div class="fleet-list">${this.fleetCards(p)}</div>`}` : `<div class="nearby-loot">${(p.nearbyLoot || []).map((c) => `<article><h4>${esc(c.source)}</h4><div class="loot-preview">${Object.entries(c.items).map(([id,n]) => `<span title="${esc(ITEMS[id].name)}">${image(id)}<b>×${n}</b></span>`).join('')}</div>${button('Search cargo', 'search', `data-id="${c.id}"`)}</article>`).join('') || '<p class="pane-hint">Slow down near wrecks or defeated ships, then search their cargo here.</p>'}</div><div class="locked-stash">Hideout stash is safe<br><small>Return to unload and refit.</small></div>`}</section></div>${home && this.tab==='merchant'?'':this.details(p)}</div>
      <footer><span>${home ? 'Only fitted equipment and cargo leave with you.' : 'Extract at your cove to secure these items.'}</span>${home ? button('Launch raid', 'launch', 'class="primary"') : button('Extract at hideout', 'extract', 'class="primary"', p.atBase !== p.base?.id)}</footer>`;
    this.root.querySelector('.inventory-body').scrollTop = scroll;
    if (focus) [...this.root.querySelectorAll('button[aria-label]')].find((b) => b.getAttribute('aria-label') === focus)?.focus({preventScroll:true});
    if (this.selected) for (const el of this.root.querySelectorAll('[data-target]')) el.classList.toggle('compatible', this.accepts(this.selected, el.dataset));
  }
}
