import { AMMO, HULL_HARM } from '../damage.js';
import { performance, conditionCurve } from '../sim/performance.js';
import { traderMenu, slotPips, sellOffered } from './traders.js';
import { partsFor, fitWhy, workOfPart, partId } from '../sim/parts.js';
import { orderFor, reviewOrder } from './order.js';
import { purchasePlan, ownerOf, TRADERS } from '../sim/traders.js';
import { itemCard } from './itemcard.js';
import { RARES } from '../sim/rares.js';
import { ITEMS, plainItem, occupiedSlots, iconFor, footprint, columns, cellsFor, holdPlan, pack, LOOT_SPEED, SEARCH_TIME, entryId, entryLeft, isTurned, turnEntry, withLeft, fits, useBlocked, CONSUMABLES, canMerge, isGold, coinArt } from '../sim/inventory.js';
import { ShipView } from './shipview.js';
import { shipCarousel, carouselPick } from './carousel.js';
import { servicePrice, resaleValue } from '../sim/fleet.js';
import { CLASSES, BATTERY, UPGRADES, WORK, allowedAmmo, PLAYABLE, SLOTS, SLOT_NAMES, computeStats, defaultLoadout, partStats } from '../ships.js';
const BATTERY_NAME = (id) => BATTERY[id]?.name || 'Guns';
import { frameElement, giltURL, paperURL, brassURL, coinURL, slotURL, plaqueURL, boardsURL, CRATE_WOOD } from './gilt.js';
import VIEWS from '../../assets/inventory/views.js';
import { fitChange, fitTarget, keyChanges } from './fitchange.js';
import { canQuick } from './quickbar.js';
import { CONDITION_ICONS, SHOT_ICONS } from './pixicons.js';
const esc = (v) => String(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const PAGE = 30;
/**
 * Changes to her numbers as the stats sheet's gauges, on a mod's card and a gun's or fitting's: the tick is where she
 * stands without it, the bar how good it leaves that number (a scale from 70% to 130%, so that small changes still
 * show), green for a gain and red for a cost. A change that isn't a ratio (better: null) is a line of words.
 */
function statRows(rows) {
  return rows.map((r) => r.better === null || r.better === undefined
    ? `<div class="st-row note ${r.good ? 'up' : 'down'}"><span>${esc(r.label)}</span><em>${esc(r.change)}</em></div>`
    : `<div class="st-row ${r.good ? 'up' : 'down'}"><span>${esc(r.label)}</span><b><i style="width:${Math.max(0.02, Math.min(1, (r.better - 0.7) / 0.6)) * 100}%"></i><u style="left:50%"></u></b><em>${esc(r.change.replace(/ → /g, '→'))}</em></div>`).join('');
}
// The parts of her that take fittings, in the order of their rows in the ledger.
const FITTED = ['battery', ...SLOTS];
const fittingName = (kind) => kind === 'battery' ? 'Cannons' : SLOT_NAMES[kind];
/** A grid's cells as laid out: column and row pitch (a cell and the gap after it), the gap, and its columns. */
function gridPitch(grid) {
  const cs = getComputedStyle(grid), gap = parseFloat(cs.columnGap) || 0;
  const cols = cs.gridTemplateColumns.split(' ').filter((v) => v.endsWith('px')), rows = cs.gridTemplateRows.split(' ').filter((v) => v.endsWith('px'));
  const cw = parseFloat(cols[0]) || 46, rh = parseFloat(rows[0]) || parseFloat(cs.gridAutoRows) || cw;
  return { col: cw + gap, row: rh + (parseFloat(cs.rowGap) || 0), gap, cols: cols.length || 1 };
}
/**
 * An item's picture. A thing with a model of its own (VIEWS: tools/build_supplies.py --icons) is drawn square on, its
 * top and its front face to you, as stowed or turned a quarter, and stood in its cells by standItems(); anything else is
 * its icon, fitted to the cell.
 */
const image = (entry) => {
  // coin looks a handful, a heap or a mound by how much is in the pile
  const id = isGold(entry) ? coinArt(entryLeft(entry)) : plainItem(entryId(entry)), v = VIEWS[id];
  // the parts in a gun or a fitting show on it (tools/build_equipment.py --icons): what each changes is a picture the
  // size of the piece's own, laid over it in the order the views list them
  const work = isGold(entry) ? [] : ITEMS[entryId(entry)]?.work || [];
  if (!v) {
    // a square thing with no model of its own turned: its picture a quarter round, so the turn shows
    const [w, h] = footprint(id), quarter = isTurned(entry) && w === h ? ' class="quarter"' : '';
    // a piece drawn flat (a crew or hold fitting) wears its parts as little pictures pinned in its lower corner
    const pins = work.length ? `<span class="part-pins">${work.map((p) => `<img src="assets/inventory/part_${p}.png" alt="">`).join('')}</span>` : '';
    return `<img src="assets/inventory/${iconFor(id)}.png"${quarter} alt="" draggable="false">${pins}`;
  }
  const [w, h, foot, ox, oy, ow, oh] = isTurned(entry) ? v.turned : v.flat, end = isTurned(entry) ? '-turned' : '';
  const pic = (file) => `<img class="stood" src="assets/inventory/${file}${end}.png" data-w="${w}" data-h="${h}" data-foot="${foot}" data-own="${ox} ${oy} ${ow} ${oh}" alt="" draggable="false">`;
  return pic(id) + (v.parts || []).filter((p) => work.includes(p)).map((p) => pic(`${id}+${p}`)).join('');
};
/**
 * Stand each modeled thing in its cells, every one at the same size of voxel (VOX_PER_CELL to a cell's width), so a
 * small thing looks as finely made as a big one beside it, and centered in its cells by the thing itself (its shadow,
 * falling down and to the right, is left to fall where it does). Something taller than its cells stands on their
 * bottom edge and rises up to a third of a cell above them, as a crate stood on the boards would from where you look.
 * Only something too big for its cells at that size is drawn smaller: in the stash's top row, which has the tabs above
 * it, nothing rises. A later row comes later in the grid, so what stands in front is drawn over what it hides.
 */
const VOX_PER_CELL = 36;          // the models are drawn at two voxels to a unit (tools/build_supplies.py RES), 18 units to a cell
function standItems(root) {
  for (const img of root.querySelectorAll('img.stood')) {
    const box = img.parentElement, BW = box.clientWidth, BH = box.clientHeight;
    if (BW <= 0 || BH <= 0) continue;
    const w = +img.dataset.w, h = +img.dataset.h, foot = +img.dataset.foot;
    const [ox, oy, ow, oh] = (img.dataset.own || `0 0 ${w} ${h}`).split(' ').map(Number);
    // in an equipment socket, or the picture on an item's card, the thing fills its box, as big as it will go, whatever cells it takes in a grid
    if (box.classList.contains('fitting') || box.classList.contains('inspector-pic')) {
      const k = Math.min((BW - 2) / ow, (BH - 2) / oh);
      Object.assign(img.style, { width: w * k + 'px', height: h * k + 'px', left: BW / 2 - (ox + ow / 2) * k + 'px', top: BH / 2 - (oy + oh / 2) * k + 'px', bottom: 'auto' });
      continue;
    }
    const item = box.dataset.item, [cols, rows] = item ? footprint(box.dataset.turned === '1' ? item + '~' : item) : [1, 1];
    const cell = Math.min(BW / cols, BH / rows), edge = 2;
    const behind = !box.parentElement || box.getBoundingClientRect().top - box.parentElement.getBoundingClientRect().top > cell / 2;
    const rise = behind || box.closest('.hold-pane, .loot-box') ? 0.35 * cell : 0;
    const k = Math.min(cell / VOX_PER_CELL, (BW - edge) / ow, (BH - edge) / foot, (BH - edge + rise) / oh);
    // the thing's middle on the cells' middle; if it is too tall for that, its foot on their bottom edge
    const left = BW / 2 - (ox + ow / 2) * k;
    const top = Math.max(-rise, Math.min(BH / 2 - (oy + oh / 2) * k, BH - edge - (oy + oh) * k));
    Object.assign(img.style, { width: w * k + 'px', height: h * k + 'px', left: left + 'px', top: top + 'px', bottom: 'auto' });
  }
}
const button = (text, action, more = '', disabled = false) => `<button data-action="${action}" ${more} ${disabled ? 'disabled' : ''}>${text}</button>`;

let art = null;
/** The painted pieces the ledger is made of, as CSS variables on its root: made once, on first use. */
function paintArt(el) {
  art ??= { parch: giltURL(), paper: paperURL(0.45), brass: brassURL(), plaque: plaqueURL(),
    ...Object.fromEntries(['gem', 'minus', 'plus', 'close'].map((m) => ['coin-' + m, coinURL(m)])), 'slot-on': slotURL(true), 'slot-off': slotURL(false),
    // four sets of boards for each, laid under the cells in no order, so the planking does not repeat cell by cell
    ...Object.fromEntries([0, 1, 2, 3].flatMap((n) => [['boards' + n, boardsURL({ seed: 11 + n * 7 })], ['crate' + n, boardsURL({ ramp: CRATE_WOOD, across: true, seed: 5 + n * 13 })]])) };
  for (const [k, v] of Object.entries(art)) el.style.setProperty('--inv-' + k, `url(${v})`);
}



/**
 * A cooldown on a card, as a status icon's ring (src/client/status.js) a fifth smaller, in the gauges' red: it drains
 * clockwise from the top as the seconds run out, by itself (a CSS animation from what is left to nothing, over the
 * seconds left), so the card need only be drawn again as each whole second goes by. `cool`: "left/total" in seconds;
 * `why`: what it waits on, said beside it.
 */
function coolRing(cool, why) {
  const [left, total] = String(cool || '').split('/').map(Number);
  if (!(left > 0 && total > 0)) return '';
  const p = Math.min(1, left / total).toFixed(3);
  return `<div class="pop-cool"><b class="cool-ring" style="--from: ${p}; animation-duration: ${left.toFixed(2)}s"><i>${Math.ceil(left)}</i></b><span>${esc(why || 'Cooling down')}<em>Ready in ${Math.ceil(left)} s</em></span></div>`;
}

export class Inventory {
  constructor(send, guns) {
    this.send = send; this.guns = guns; this.open = false; this.key = '';
    this.selected = null; this.dragSource = null; this.tab = 'stash'; this.page = 0;
    this.root = document.createElement('section'); this.root.id = 'inventory'; this.root.hidden = true;
    this.root.setAttribute('aria-label', 'Ship inventory'); this.root.setAttribute('role', 'dialog');
    // the ledger is laid on parchment in a gilt frame: the frame is a canvas of its own, the pages are redrawn inside it
    this.content = document.createElement('div'); this.content.className = 'inventory-pages';
    this.root.append(this.content);
    this.root.addEventListener('toggle', (e) => {
      if (e.target.closest('.item-card')) this.placeCard();
    }, true);
    // the ship's portrait: one stage kept for good, so its camera can glide between its views
    this.vessel = new ShipView();
    document.body.append(this.root);
    paintArt(this.root);
    this.button = document.createElement('button'); this.button.id = 'inventory-toggle'; this.button.textContent = 'Inventory · I';
    paintArt(this.button);
    // it sits on the purse along the top, beside the gold and the hold it opens; on its own if there's no purse
    (document.getElementById('purse') || document.body).append(this.button); this.button.onclick = () => this.toggle();
    // the split slider says on its button how many it would split off, and is kept as it was set while the card is up
    this.root.addEventListener('input', (e) => { if (e.target.classList?.contains('split-range')) this.setSplit(e.target); });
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
    this.root.addEventListener('focusin', e => {
      if (e.target.matches(':is(.stock-tile,.item-cell[data-item],.fitting[data-item]):focus-visible') && !this.selected) this.stockTip(e.target);
    });
    this.root.addEventListener('keydown', e => {
      if (e.repeat && e.key==='Enter' && e.target.closest('.stock-tile')) e.preventDefault();
    });
    this.root.addEventListener('focusout', e => { if (e.target===this.popFor) this.hidePop(); });
    this.root.addEventListener('pointerleave', () => { this.lookAt(null); this.droppedAt = null; });
    // Over a thing, a card tells you about it (popItem), its top left corner at the pointer and following it; it goes
    // when the pointer leaves, presses or starts to drag.
    // (Not where something was just dropped, though: the pointer rests on what it dropped on, and a card there would
    // cover what the drop says. It comes once the pointer moves on.)
    const hover = (e) => {
      const el = e.target.closest?.('.item-cell[data-item], .fitting[data-item], .stock-tile, [data-tip]');
      if (el === this.popFor) return;
      this.hidePop();
      if (!el || this.dragSource || this.droppedAt || e.pointerType === 'touch' || el.matches('.selected') || this.dialog?.open) return;
      this.popFor = el; this.popAt = [e.clientX, e.clientY]; this.popAbove = false;
      this.popTimer = setTimeout(() => this.showTip(el), 120);
    };
    this.root.addEventListener('pointerover', hover);
    this.root.addEventListener('pointermove', (e) => {
      if (this.droppedAt && Math.hypot(e.clientX - this.droppedAt[0], e.clientY - this.droppedAt[1]) > 10) { this.droppedAt = null; hover(e); }
      if (this.popFor && !this.dragSource) { this.popAt = [e.clientX, e.clientY]; this.placePop(); }
    });
    this.root.addEventListener('pointerout', (e) => { if (this.popFor && !this.popFor.contains(e.relatedTarget)) this.hidePop(); });
    this.root.addEventListener('pointerdown', () => this.hidePop());
    this.root.addEventListener('wheel', () => this.hidePop(), { passive: true });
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
        this.dragSource = p.source; this.selected = p.source.source==='stock' ? null : p.source; this.hidePop();
        this.onSound?.('lift', p.source.item);
        if (this.parts) this.parts.inspector.hidden = true;      // the card would lie over the places to drop on
        this.root.classList.add('dragging');
        this.markTargets(p.source);
        this.ghost = document.createElement('div'); this.ghost.className = 'inventory-drag-ghost';
        document.body.append(this.ghost);
        this.sizeGhost();
      }
      this.ghost.style.left = e.clientX + 'px'; this.ghost.style.top = e.clientY + 'px';
      this.lastPointer = [e.clientX, e.clientY]; this.previewDrop();
    });
    const finishPointer = (e) => {
      if (!this.pointerItem || this.pointerItem.id !== e.pointerId) return;
      if (this.dragSource) {
        const target = this.dropAt(e.clientX, e.clientY);
        // marked red where it would go: it won't, and the knock says so now rather than when the server refuses
        if (e.type === 'pointerup' && target && this.root.querySelector('.drop-ghost.blocked')) this.onSound?.('deny');
        if (e.type === 'pointerup' && target) { this.drop(this.dragSource, target); this.droppedAt = [e.clientX, e.clientY]; }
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
      this.onSound?.('lift', this.dragSource.item);
      if (this.parts) this.parts.inspector.hidden = true;
      e.dataTransfer.setData('text/plain', this.dragSource.item); e.dataTransfer.effectAllowed = 'move';
      this.root.classList.add('dragging');
      this.markTargets(this.dragSource);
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
    window.addEventListener('resize', () => { if (this.open) { this.placeCard(); this.matchLootCells(); standItems(this.root); this.fitSlots(); } });
    this.root.addEventListener('scroll', () => this.placeCard(), true);
    document.addEventListener('keydown', (e) => {
      if (!this.open || this.dialog?.open || e.code !== 'KeyR' || e.repeat || e.ctrlKey || e.metaKey || e.altKey || e.target.closest?.('input, textarea')) return;
      e.preventDefault();
      if (this.dragSource) { this.dragTurned = !this.dragTurned; this.sizeGhost(); this.previewDrop(); }
      else if (this.selected && ['cargo', 'stash'].includes(this.selected.source) && this.allowedSource(this.selected)) this.command({ action: 'rotate', bag: this.selected.source, index: this.selected.index });
    });
  }
  /**
   * Her slots fitted to the row as it is: drawn as they are, then a step smaller (.tight) and smaller again (.tighter)
   * for as long as they would scroll. The container queries in inventory.css take the same steps by the row's height;
   * this catches what they miss, a ship with many sockets or a browser whose letters stand taller.
   */
  fitSlots() {
    const list = this.root.querySelector('.slot-list');
    if (!list) return;
    list.classList.remove('tight', 'tighter');
    for (const step of ['tight', 'tighter']) if (list.scrollHeight > list.clientHeight + 1) list.classList.add(step);
  }
  /** The entry the dragged item would land as: turned or not, as R last left it. */
  dragEntry() { return turnEntry(this.dragSource.item, this.dragTurned); }
  /** The carried thing is drawn as big as it would be in the grid it is over (or the hold's), centered on the pointer. */
  sizeGhost(grid = this.ghostGrid) {
    if (!this.ghost || !this.dragSource) return;
    grid ||= [...this.root.querySelectorAll('.hold-pane .item-grid, .loot-box .item-grid, .storage-pane .item-grid, .item-grid')].find((g) => g.getClientRects().length);
    this.ghostGrid = grid;
    const entry = this.dragEntry(), [w, h] = footprint(entry), g = grid && gridPitch(grid), cw = g ? g.col : 64, ch = g ? g.row : 64;
    this.ghost.style.width = (cw * w - (g ? g.gap : 0)) + 'px'; this.ghost.style.height = (ch * h - (g ? g.gap : 0)) + 'px';
    this.ghost.innerHTML = image(entry);           // a modeled thing shows its turned side as R turns it
    standItems(this.ghost);
  }
  /** Turn the portrait to a part of her (the slot kinds), or back to the whole of her: after a moment, so that a pointer passing over does not send it off. */
  lookAt(part) {
    clearTimeout(this.looking);
    this.looking = setTimeout(() => this.vessel.setView(part || 'ship'), part ? 90 : 260);
  }
  /**
   * The loot box's and the storehouse's cells are the hold's size, so a thing is as big in one as in the other: the hold's
   * cell is worked out from the room round it (inventory.css), so it is measured here and handed on, after every redraw and resize.
   */
  matchLootCells() {
    const hold = this.root.querySelector('.hold-pane'), grid = hold?.querySelector('.item-grid');
    if (!grid) return;
    const cell = grid.getClientRects().length ? parseFloat(getComputedStyle(grid).gridAutoRows) : 0, dense = hold.classList.contains('dense');
    if (cell > 0) this.root.style.setProperty('--loot-cell', cell + 'px');     // only while the hold is shown: on the other pages the size it last had stays
    this.root.querySelector('.loot-box')?.classList.toggle('dense', dense);
    for (const g of this.root.querySelectorAll('.storage-pane > .item-grid, .storage-pane > .store-hold')) g.classList.toggle('dense', dense);
  }
  /** Mark where a dragged item would land in the hold's grid (or the loot box's, with loot set): `entry` at cell `index`, green if it fits. Null clears it. */
  mark(entry, index, ok, loot = false) {
    for (const g of this.root.querySelectorAll('.drop-ghost')) g.remove();
    const grid = [...this.root.querySelectorAll(loot ? '.loot-box .item-grid' : '.hold-pane .item-grid, .store-hold .item-grid')].find((g) => g.getClientRects().length);
    if (entry == null || !grid) return;
    const cols = loot ? columns('loot') : holdPlan(this.profile.ship.cls, this.profile.ship.holdMax).cols, [w, h] = footprint(entry), c = index % cols, r = Math.floor(index / cols);
    grid.insertAdjacentHTML('beforeend', `<i class="drop-ghost ${ok ? 'fits' : 'blocked'}" style="grid-column:${c + 1} / span ${Math.min(w, cols - c)};grid-row:${r + 1} / span ${h}"></i>`);
  }
  /** What a dragged item would be dropped on at a point: a cell or a socket. On the rule between two cells of a grid it is the nearest of them. */
  targetAt(x, y) {
    const under = document.elementFromPoint(x, y), hit = under?.closest('[data-target]');
    if (hit?.dataset.target === 'quick') return hit;      // a socket of the quick bar, along the bottom of the screen (quickbar.js)
    // anywhere in a row of equipment slots, off its sockets: the socket it would go in (rowSocket)
    const row = !hit?.classList.contains('fitting') && under?.closest('.slot-row[data-part]');
    if (row) return this.rowSocket(row, x, y);
    // on the rule between cells the point is on the grid, or on the box round it (itself a place to drop on): the nearest cell
    const grid = under?.classList.contains('item-grid') ? under : hit && hit.dataset.index === undefined ? hit.querySelector('.item-grid') : null;
    if (!grid) return hit && this.root.contains(hit) ? hit : null;
    let best = null, near = 12;
    for (const cell of grid.querySelectorAll(':scope > [data-target]')) {
      const r = cell.getBoundingClientRect(), d = Math.hypot(Math.max(r.left - x, 0, x - r.right), Math.max(r.top - y, 0, y - r.bottom));
      if (d < near) { near = d; best = cell; }
    }
    return best || (hit && this.root.contains(hit) ? hit : null);
  }
  /**
   * The socket a fitting dropped (or a picked one clicked) anywhere in a row of equipment slots goes in: a free one if
   * the row has one, else the one nearest the pointer, whose fitting it replaces.
   */
  rowSocket(row, x, y) {
    const sockets = [...row.querySelectorAll('.fitting[data-target="equipment"]')];
    const free = sockets.find((el) => !el.dataset.item);
    if (free) return free;
    const far = (el) => { const r = el.getBoundingClientRect(); return Math.hypot(x - (r.left + r.right) / 2, y - (r.top + r.bottom) / 2); };
    return sockets.sort((a, b) => far(a) - far(b))[0] || null;
  }
  /**
   * Where a dragged thing would be put down at a point: what targetAt finds there, but over a grid the cell under the
   * top left corner of the thing as it is drawn, centered on the pointer (kept within the grid's columns), so it lands
   * where it is seen. A cell covered by something else gives that cell's index and no item of its own: it would not fit.
   * Returns the target's data (target, index, item...) or null.
   */
  dropAt(x, y) {
    const hit = this.targetAt(x, y), grid = hit?.parentElement;
    if (!hit || !this.dragSource || hit.dataset.index === undefined || !grid?.classList.contains('item-grid')) return hit ? { ...hit.dataset } : null;
    if (this.mergeTarget(this.dragSource, hit.dataset)) return { ...hit.dataset };      // over a lot it can be put into
    if (grid !== this.ghostGrid) this.sizeGhost(grid);
    // the grid's first cell, found from the one under the pointer
    const [w, h] = footprint(this.dragEntry()), g = gridPitch(grid), r = hit.getBoundingClientRect(), at = Number(hit.dataset.index);
    const left = r.left - (at % g.cols) * g.col, top = r.top - Math.floor(at / g.cols) * g.row;
    const col = Math.max(0, Math.min(g.cols - w, Math.floor((x - (w * g.col - g.gap) / 2 + (g.col - g.gap) / 2 - left) / g.col + 0.5 * g.gap / g.col)));
    const row = Math.max(0, Math.floor((y - (h * g.row - g.gap) / 2 + (g.row - g.gap) / 2 - top) / g.row + 0.5 * g.gap / g.row));
    const place = (c, r) => {
      const index = r * g.cols + c, el = grid.querySelector(`:scope > [data-index="${index}"]`);
      if (el) return { ...el.dataset };
      const { item, turned, ...rest } = hit.dataset;
      return { ...rest, index: String(index) };
    };
    // where it is seen it does not go in (a cell over the edge or off her plan, or taken): the nearest place that it
    // does, moved no more than its own width and height, so that it still lies under where it is seen
    const seen = place(col, row);
    if (this.dragSource.source==='stock' || this.fitsDrop(seen) !== false) return seen;
    const tries = [];
    for (let dy = 1 - h; dy < h; dy++) for (let dx = 1 - w; dx < w; dx++) {
      if ((dx || dy) && col + dx >= 0 && col + dx <= g.cols - w && row + dy >= 0) tries.push([Math.abs(dx) + Math.abs(dy), dx, dy]);
    }
    tries.sort((a, b) => a[0] - b[0]);
    for (const [, dx, dy] of tries) { const t = place(col + dx, row + dy); if (this.fitsDrop(t)) return t; }
    return seen;
  }
  /** Whether the dragged thing would go in at a drop target in the hold or the loot box; null where that isn't worked out here. */
  fitsDrop(t) {
    const src = this.dragSource;
    if (!src || t?.index === undefined || !['loot', 'cargo'].includes(t.target)) return null;
    if (!this.accepts(src, t)) return false;
    const index = Number(t.index), entry = this.dragEntry();
    if (t.target === 'loot') {
      const box = this.openLoot()?.box, slots = [...(box?.layout || [])];
      if (!box) return false;
      if (src.source !== 'loot') return fits(slots, entry, index, 'loot', box.size);
      const there = slots[index];
      slots[src.index] = null; slots[index] = null;
      let ok = fits(slots, entry, index, 'loot', box.size);
      if (ok && there && index !== src.index) { slots[index] = entry; ok = fits(slots, there, src.index, 'loot', box.size); }
      return ok;
    }
    const p = this.profile, layout = [...(p.inventory.layout?.cargo || [])];
    if (src.source === 'cargo') layout[src.index] = null;
    else if (src.source !== 'loot' && layout[index]) layout[index] = null;   // a swap: what's there goes back where this came from (loot is never swapped)
    return fits(layout, entry, index, 'cargo', p.ship.holdMax - (src.source === 'loot' ? p.ship.cargo : 0), p.ship);
  }
  /** While dragging: the portrait follows the pointer as it would a bare one, and over the hold or the loot box the cells the item would take are marked. */
  previewDrop() {
    const src = this.dragSource, at = this.lastPointer;
    const under = src && at && document.elementFromPoint(at[0], at[1]);
    if (!under?.closest('.vessel-stage')) this.lookAt(under?.closest('[data-part]')?.dataset.part || null);
    const t = under && this.dropAt(at[0], at[1]);
    if (src?.source==='stock') {
      this.mark(null);
      this.ghost.classList.remove('too-heavy');
      if (!t || !this.accepts(src,t)) return;
      const grid=this.root.querySelector('.storage-pane .item-grid'), index=Number(t.index);
      const local=t.target==='stash'?index-this.page*PAGE:index;
      const cols=gridPitch(grid).cols, col=local%cols, row=Math.floor(local/cols);
      const [w,h]=footprint(this.dragEntry());
      const plan=purchasePlan(this.profile,this.profile.ship,orderFor(this.profile,this.trader,src.item,t.target,index,this.dragTurned));
      this.ghost.classList.toggle('too-heavy',!!plan.error);
      grid.insertAdjacentHTML('beforeend', `<i class="drop-ghost ${plan.error?'blocked':'fits'}" style="grid-column:${col+1}/span ${Math.min(w,cols-col)};grid-row:${row+1}/span ${Math.min(h,Number(grid.dataset.rows)-row)}">${plan.error?'×':'✓'}</i>`);
      return;
    }
    // over a row of equipment slots it can go in: the socket it would take is marked
    for (const el of this.root.querySelectorAll('.drop-socket')) el.classList.remove('drop-socket');
    const heavy = t?.target === 'equipment' && this.accepts(src, t) && this.fitProblem(src, t);
    this.ghost?.classList.toggle('too-heavy', !!heavy);      // the thing carried lies over the socket: it goes red too
    if (t?.target === 'equipment' && this.accepts(src, t)) this.root.querySelector(`.fitting[data-slot="${t.slot}"][data-index="${t.index}"]`)?.classList.add(heavy ? 'too-heavy' : 'drop-socket');
    // a part over a gun or fitting: the piece is marked, green if the part would go into it
    const piece = t && this.pieceUnder(src, t);
    if (piece && this.partDrop(src, piece)) {
      const entry = this.profile.inventory.layout[piece.target][Number(piece.index)];
      const ok = !fitWhy(piece.item, src.item) && (this.profile.inside || (src.source === 'cargo' && piece.target === 'cargo'));
      return this.mark(piece.target === 'cargo' ? entry : null, Number(piece.index), ok, false);      // only the hold is drawn on
    }
    // over a lot of its line with room for more: that lot is marked, as what it would go into
    if (this.mergeTarget(src, t)) return this.mark(t.target === 'stash' ? null : t.turned === '1' ? t.item + '~' : t.item, Number(t.index), true, t.target === 'loot');
    // over the hold or the loot box: where it would go among the rest, green if it fits
    const ok = t && (t.target === 'loot' || t.target === 'cargo') && t.index !== undefined && this.accepts(src, t) ? this.fitsDrop(t) : null;
    this.mark(ok === null ? null : this.dragEntry(), Number(t?.index), ok, t?.target === 'loot');
  }
  card(entry, { expanded = false, stock = false, fitted = false, showBlock = true } = {}) {
    const id = entryId(entry), d = ITEMS[id];
    return itemCard(entry, this.profile, {
      expanded, stock, showBlock,
      fit: this.fitCard(id, fitted, expanded),
      grade: d.grade ? slotPips(id, 'work-slots') : '',
      part: d.kind === 'part' ? this.partFits(d, expanded) : '',
    });
  }
  showTip(el) {
    if (ITEMS[el.dataset.item]) this.popItem(el);
    else this.popTip(el);
    if (this.pop?.isConnected) {
      this.pop.id = 'ledger-description';
      el.setAttribute('aria-describedby', this.pop.id);
    }
  }
  /** Who wants a trade good, as far as the captain knows: a rare find's buyer only once found out (src/sim/rares.js). */
  buyerOf(id) {
    return RARES[id] ? this.profile?.rares?.known?.[id] || null : ownerOf(id);
  }
  /**
   * The card about the thing under the pointer: what it is, how many, its room and weight, what it would sell for. On a
   * quick bar socket waiting out a cooldown (data-pop-cool, "left/total" in seconds), a ring with the seconds in it too.
   */
  popItem(el) {
    const id = el.dataset.item, d = ITEMS[id]; if (!d || !el.isConnected) return;
    const entry = withLeft(turnEntry(id, el.dataset.turned === '1'), Number(el.dataset.left ?? d.count ?? 1));
    // the card lies outside the ledger, so it is given the ledger's painted pieces too (the mod slots' sockets)
    const pop = this.pop ||= (() => { const el = Object.assign(document.createElement('div'), { className: 'inventory-pop' }); paintArt(el); return el; })();
    pop.setAttribute('role', 'tooltip');
    const data = el.dataset;
    pop.innerHTML = `<strong>${esc(d.name)}</strong>` +
      this.card(entry, { stock: el.matches('.stock-tile'), fitted: data.source === 'equipped', showBlock: !data.popWhy }) +
      (data.popNote ? `<p class="pop-note">${esc(data.popNote)}</p>` : '') +
      (data.popCool ? coolRing(data.popCool, data.popWhy) : data.popWhy ? `<p class="pop-note why">${esc(data.popWhy)}</p>` : '');
    document.body.append(pop);
    this.placePop();
  }
  /**
   * A mod's card: what it does, then a ruby socket (the filled one, as a mod looks fitted) over the guns and fittings it
   * can be used with, each with its picture.
   */
  partFits(d, expanded) {
    if (!expanded) return `<p>${esc(d.what)}</p><small>Fits ${d.fitsInto.length} equipment types · Select for full list</small>`;
    const pieces = d.fitsInto.map((id) => `<li><img src="assets/inventory/${iconFor(id)}.png" alt="">${esc(ITEMS[id].name)}</li>`).join('');
    // its changes as the stats sheet's gauges: the tick is the piece without it, the bar how good it leaves that number
    // (a scale from 70% to 130%, so that small changes still show), green for a gain and red for a cost
    const rows = statRows(partStats(d.part));
    return `<p>${esc(d.what)}</p><div class="pop-stats"><small>Tick = without this mod</small>${rows}</div><div class="pop-fits"><span class="pop-grade"><span class="work-slots"><i class="on"></i></span><span>Mod · can be used with</span></span><ul>${pieces}</ul></div>`;
  }
  /**
   * The same card for a thing shown outside the ledger (a socket of the quick bar), at the pointer: shown after the same
   * moment's wait, following the pointer, and drawn again when `again` (what it says has changed). Null puts it away.
   */
  hoverItem(el, x, y, again = false) {
    if (el && el === this.popFor) {
      this.popAt = [x, y];
      if (again && this.pop?.isConnected) this.popItem(el); else this.placePop();
      return;
    }
    this.hidePop();
    if (!el?.dataset.item || this.dragSource) return;
    this.popFor = el; this.popAt = [x, y]; this.popAbove = true;      // y is the top of what it is about: the card sits above it
    this.popTimer = setTimeout(() => this.popItem(el), 120);
  }
  /** The card for a line of the ship's stats: what it means, in plain words (data-tip, data-tip-title). */
  stockTip(el) {
    this.hidePop();
    const r=el.getBoundingClientRect();
    this.popFor=el; this.popAt=[r.right,r.top]; this.popAbove=false;
    this.showTip(el);
  }
  popTip(el) {
    if (!el.isConnected) return;
    const pop = this.pop ||= (() => { const el = Object.assign(document.createElement('div'), { className: 'inventory-pop' }); paintArt(el); return el; })();
    pop.setAttribute('role', 'tooltip');
    pop.innerHTML = `<strong>${esc(el.dataset.tipTitle || '')}</strong><p>${esc(el.dataset.tip)}</p>`;
    document.body.append(pop);
    this.placePop();
  }
  /** On a battery's or fitting's card: what fitting it would change on her as she is (fitChange), better in green, worse in red. */
  fitCard(id, fitted, expandable = false) {
    const s = this.profile?.ship, d = ITEMS[id];
    if (!s?.loadout || !d || (d.kind !== 'battery' && d.kind !== 'equipment')) return '';
    const f = fitChange(s.loadout, this.guns(s.loadout.cls), id, fitted);
    if (!f) return '';
    const summary = keyChanges(f.rows).map((r) =>
      `<div class="${r.good ? 'better' : 'worse'}"><span>${r.good ? '✓' : '−'} ${esc(r.label === 'Raking harm' ? 'Extra stern damage' : r.label)}</span> <b>${esc(r.change)}</b></div>`).join('');
    const features = (xs, sign, cls) => xs.map((x) => `<div class="${cls}">${sign} ${esc(x)}</div>`).join('');
    const tick = !fitted ? 'current equipment' : d.kind === 'battery' ? 'medium guns' : 'without this fitting';
    const more = expandable && f.rows.length ? `<details><summary>Detailed stats</summary>Tick = ${esc(tick)}${statRows(f.rows)}</details>` : '';
    return `<div class="fit-brief"><span>${esc(f.title)}</span>${f.note ? `<p>${esc(f.note)}</p>` : ''}${features(f.adds, '+', 'better')}${features(f.loses, '−', 'worse')}${summary}${more}</div>`;
  }
  /**
   * The card's top left corner below and right of the pointer, clear of the cutlass (32 px from its point down and to
   * the right, src/client/saber.js); turned back from the window's right or bottom edge, where it can sit closer, the
   * blade not reaching up or left of its point.
   */
  placePop() {
    const pop = this.pop; if (!pop?.isConnected || !this.popAt) return;
    const [px, py] = this.popAt, pw = pop.offsetWidth, ph = pop.offsetHeight, clear = 34, near = 8;
    const x = px + clear + pw > innerWidth - 4 ? Math.max(4, px - near - pw) : px + clear;
    const y = this.popAbove || py + clear + ph > innerHeight - 4 ? Math.max(4, py - near - ph) : py + clear;
    pop.style.left = x + 'px'; pop.style.top = Math.max(4, Math.min(y, innerHeight - ph - 4)) + 'px';
  }
  hidePop() {
    if (this.popFor?.getAttribute('aria-describedby') === 'ledger-description') this.popFor.removeAttribute('aria-describedby');
    clearTimeout(this.popTimer); this.popFor = null; this.pop?.remove();
  }
  endDrag() {
    this.ghost?.remove(); this.ghost = null; this.ghostGrid = null; this.lastPointer = null;
    this.mark(null);
    this.dragSource = null; this.root.classList.remove('dragging');
    for (const el of [...this.root.querySelectorAll('.compatible, .drop-socket, .too-heavy'), ...document.querySelectorAll('.quick-slot.compatible')]) { el.classList.remove('compatible', 'drop-socket', 'too-heavy'); if (el.dataset.title !== undefined) el.title = el.dataset.title; }
    this.key = '';
  }
  source(d) { return { item: d.item, source: d.source, index: Number(d.index), turned: d.turned === '1' }; }
  allowedSource(d) { return !!ITEMS[d.item] && (this.profile?.inside || ['cargo', 'loot', 'equipped'].includes(d.source)); }
  /** The loot shown in the pane at sea, if she has searched it: what is in it can be carried to the hold, and from it. */
  openLoot() { const c = this.profile?.nearbyLoot?.find((q) => q.id === this.crate); return c?.searched ? c : null; }
  accepts(source, target) {
    const home = this.profile?.inside, def = ITEMS[source.item];
    if (!def) return false;
    if (source.source==='stock') return home && target.target===this.tradeBag() && target.index!==undefined;
    if (target.target === 'quick') return canQuick(source.item);     // the quick bar takes a consumable's kind; the thing stays put
    // loot adrift: into the hold from it, and out of the hold into it, at sea and only once it is searched
    if (source.source === 'loot') return !home && (target.target === 'cargo' || (target.target === 'loot' && target.index !== undefined)
      || (target.target === 'equipment' && target.slot === (def.kind === 'battery' ? 'battery' : def.slot))) && !!this.openLoot();
    if (target.target === 'loot') return !home && source.source === 'cargo' && !!this.openLoot();
    if (target.target === 'overboard') return !home && source.source === 'cargo';      // over the side, into a crate of her jetsam
    // fitted at home from the storehouse or the hold, at sea from the hold or the loot (what comes off goes where it
    // came from at home, into the hold at sea)
    if (target.target === 'equipment') return (home ? source.source !== 'equipped' : source.source === 'cargo') && target.slot === (def.kind === 'battery' ? 'battery' : def.slot);
    if (target.target === 'cargo' || target.target === 'stash') {
      if (!home && (!['cargo', 'equipped'].includes(source.source) || target.target !== 'cargo')) return false;
      return source.source !== 'equipped' || (def.kind === 'equipment' && !target.item);
    }
    return false;
  }
  /**
   * Where a thing picked up could go: green where it fits; a socket of its kind it would take her over her tonnage (or
   * is otherwise against the shipyard's rules) red, with the reason on its tip.
   */
  markTargets(src) {
    for (const el of this.targets()) {
      const ok = this.accepts(src, el.dataset), why = ok && this.fitProblem(src, el.dataset);
      el.classList.toggle('compatible', ok && !why); el.classList.toggle('too-heavy', !!why);
      if (el.dataset.title !== undefined) el.title = why || el.dataset.title;
    }
  }
  /**
   * Why fitting this into that socket would be refused, as the shipyard says it (Over her tonnage...), or null: her
   * loadout with it in, in place of what is there, through the same sums as the server's (computeStats).
   */
  fitProblem(source, target) {
    const def = ITEMS[source?.item], lo = this.profile?.ship?.loadout;
    if (target?.target !== 'equipment' || !def || !lo || !['battery', 'equipment'].includes(def.kind)) return null;
    const next = { ...lo, upgrades: [...(lo.upgrades || [])] }, kind = def.kind === 'battery' ? 'battery' : def.slot;
    if (kind === 'battery') next.battery = source.item.slice(8);
    else {
      const old = next.upgrades.filter((id) => UPGRADES[id]?.slot === kind)[Number(target.index)];
      if (old) next.upgrades.splice(next.upgrades.indexOf(old), 1, source.item.slice(8)); else next.upgrades.push(source.item.slice(8));
    }
    return computeStats(next, this.guns(next.cls)).problems?.[0] || null;
  }
  /** Something to tell the captain about what she just did in the ledger: in the toast at the foot of the screen, over the ledger. */
  tell(text) { if (text) this.onTell?.(text); }
  /**
   * A lot dropped on another of its line that has room for more: as much as fits goes into it, the rest stays where it
   * was. Within the hold, the stash or the loot box, or between the hold and the stash (at home) or the box.
   */
  mergeTarget(source, t) {
    const from = source?.source, into = t?.target, bags = ['cargo', 'stash', 'loot'];
    if (!bags.includes(from) || !bags.includes(into) || !t.item || (from === into && Number(t.index) === source.index)) return false;
    if ((from === 'stash' || into === 'stash') && (from === 'loot' || into === 'loot')) return false;
    const cells = (n) => n === 'loot' ? this.openLoot()?.box?.layout : this.profile?.inventory?.layout?.[n];
    return canMerge(cells(from)?.[source.index], cells(into)?.[Number(t.index)]);
  }
  /** Whether a drop (or a click) is a part onto a gun or a fitting in the stash or the hold: the part is fitted into it. */
  partDrop(source, target) {
    target = this.pieceUnder(source, target);
    return !!workOfPart(source?.item) && ['cargo', 'stash'].includes(source.source) && ['cargo', 'stash'].includes(target?.target) && !!target.item && ['battery', 'equipment'].includes(ITEMS[target.item]?.kind);
  }
  /** A part let go over any cell a gun or fitting covers goes to that piece, not only over its first cell. */
  pieceUnder(source, target) {
    if (!workOfPart(source?.item) || !['cargo', 'stash'].includes(target?.target) || target.index === undefined || target.index === '') return target;
    const bag = target.target, at = Number(target.index), slots = this.profile?.inventory?.layout?.[bag] || [];
    const ship = this.profile?.ship, plan = bag === 'cargo' && ship ? holdPlan(ship.cls, ship.holdMax) : null;
    const i = slots.findIndex((e, n) => e && (cellsFor(e, n, bag, Infinity, plan || Infinity) || []).includes(at));
    if (i < 0 || !['battery', 'equipment'].includes(ITEMS[entryId(slots[i])]?.kind)) return target;
    return { ...target, item: entryId(slots[i]), index: String(i) };
  }
  /** Every place in the ledger a thing could be dropped, and the quick bar's sockets outside it. */
  targets() { return [...this.root.querySelectorAll('[data-target]'), ...document.querySelectorAll('.quick-slot[data-target="quick"]')]; }
  drop(source, target) {
    if (source.source==='stock') {
      this.selected=null;
      if (!this.accepts(source,target)) return;
      const order=orderFor(this.profile,this.trader,source.item,target.target,Number(target.index),this.dragTurned);
      const plan=purchasePlan(this.profile,this.profile.ship,order);
      if (plan.error) return this.tell(plan.error);
      return reviewOrder(this,order);
    }
    if (target?.target === 'quick') {     // onto the quick bar: its key uses one of these; nothing moves
      if (!this.onQuick?.(Number(target.index), source.item)) { this.onSound?.('deny'); this.tell('Only things to use go on the quick bar.'); }
      this.selected = null;     // (picked up to drag, not chosen: its card is not wanted after)
      return;
    }
    target = this.pieceUnder(source, target);
    if (this.partDrop(source, target)) {
      const why = !this.profile?.inside && (source.source !== 'cargo' || target.target !== 'cargo') ? 'At sea, parts are fitted in the hold' : fitWhy(target.item, source.item);
      if (why) { this.onSound?.('deny'); this.tell(why); this.update(this.profile); return; }
      this.command({ action: 'fitPart', bag: target.target, index: Number(target.index), part: source.item, partBag: source.source, partIndex: source.index });
      this.selected = { item: target.item, source: target.target, index: Number(target.index), keep: true }; this.key = '';
      return;
    }
    if (this.mergeTarget(source, target)) {
      const loot = source.source === 'loot' || target.target === 'loot';
      this.command({ action: 'merge', bag: source.source, into: target.target, from: source.index, to: Number(target.index), ...(loot ? { crate: this.crate } : {}) });
      this.selected = null; this.key = '';
      return;
    }
    if (!this.accepts(source, target)) { this.onSound?.('deny'); this.tell('That item does not fit here.'); return; }
    const why = this.fitProblem(source, target);
    if (why) { this.onSound?.('deny'); this.tell(why); this.update(this.profile); return; }
    if (source.source === 'loot' && target.target === 'loot') {
      const turned = this.dragSource === source ? this.dragTurned : source.turned;
      this.command({ action: 'arrange', crate: this.crate, from: source.index, to: Number(target.index), turned: !!turned });
    } else if (source.source === 'loot' && target.target !== 'equipment') {
      const turned = this.dragSource === source ? this.dragTurned : source.turned;
      this.command({ action: 'take', crate: this.crate, item: source.item, from: source.index, to: Number(target.index), turned: !!turned });
    } else if (target.target === 'overboard') {
      const turned = this.dragSource === source ? this.dragTurned : source.turned;
      this.command({ action: 'overboard', from: source.index, turned: !!turned });
    } else if (target.target === 'loot') {
      const turned = this.dragSource === source ? this.dragTurned : source.turned;
      this.command({ action: 'leave', crate: this.crate, from: source.index, turned: !!turned, ...(target.index !== undefined && target.index !== '' ? { to: Number(target.index) } : {}) });
    } else if (target.target === 'equipment') {
      this.command({ action: 'equip', item: source.item, source: source.source, slot: target.slot, index: Number(target.index), ...(source.source === 'loot' ? { crate: this.crate, from: source.index } : {}) });
    } else if (source.source === 'equipped') {
      this.command({ action: 'unequip', item: source.item, destination: target.target, to: Number(target.index) });
    } else {
      const turned = this.dragSource === source ? this.dragTurned : source.turned;
      this.command({ action: 'move', source: source.source, destination: target.target, from: source.index, to: Number(target.index), turned: !!turned });
    }
    this.selected = null; this.key = '';
  }
  command(cmd) { this.send({ c: 'inventory', ...cmd }); }
  click(e) {
    if (this.statsOpen && !e.target.closest('.vessel-stats')) { this.statsOpen = false; this.key = ''; this.update(this.profile); }
    let el = e.target.closest('button');
    // a picked fitting, and a click anywhere in a row of slots: the socket it would go in there
    const row = !el && this.selected && e.target.closest('.slot-row[data-part]');
    if (row) el = this.rowSocket(row, e.clientX, e.clientY);
    if (!el || el.disabled) return;
    const d = el.dataset;
    if (d.action) {
      if (d.action==='reviewOrder') {
        if (el.getAttribute('aria-disabled')==='true') return this.stockTip(el);
        this.selected=null;
        this.parts.inspector.hidden=true;
        return reviewOrder(this,orderFor(this.profile,this.trader,d.item,this.tradeBag()));
      }
      if (d.action === 'close') return this.toggle();
      if (d.action === 'tab') { if (d.tab === 'merchant' && this.tab === 'merchant') this.trader = ''; this.tab = d.tab; this.selected = null; }
      else if (d.action === 'brokerPick') this.brokerPick = carouselPick(d, this.brokerPick, TRADERS.elias.offers.length);
      else if (d.action === 'fleetPick') { this.fleetPick = carouselPick(d, this.fleetIndex(this.profile), this.profile?.fleet?.vessels.length || 0); this.confirmSale = null; }
      else if (d.action === 'trader') { this.tab='merchant'; this.trader=d.trader; this.category='All'; this.destination='stash'; this.traderSection='stock'; this.selected=null; }
      else if (d.action==='category') this.category=d.category;
      else if (d.action==='destination') { this.destination=d.bag; this.selected=null; }
      else if (d.action === 'traderSection') { this.traderSection=d.section; this.selected=null; }
      else if (d.action === 'claim') this.command({action:'claim',trader:d.trader,contract:d.contract});
      else if (d.action === 'tradeSell') this.command({action:'sell',trader:d.trader,item:d.item,qty:Number(d.qty||1)});
      else if (d.action === 'visitSeller') {this.tab='merchant';this.trader=this.buyerOf(this.selected.item);this.traderSection='sell';this.selected=null;}
      else if (d.action === 'showRare') this.command({action:'show',trader:d.trader,item:d.item});
      else if (d.action === 'page') { this.page = Math.max(0, this.page + Number(d.step)); this.selected=null; }
      else if (d.action === 'launch') { this.toggle(); this.onLaunch?.(); }     // the voyage picker (main.js)
      else if (d.action === 'splitStep') {      // − and + on the split bar: one at a time
        const r = el.closest('.split-control')?.querySelector('.split-range');
        if (r) { r.value = Math.max(+r.min, Math.min(+r.max, +r.value + Number(d.step))); this.setSplit(r); }
        return;
      }
      else if (d.action === 'search') this.send({ c: 'search', id: Number(d.id) });
      else if (d.action === 'crate') { this.crate = Number(d.crate); this.selected = null; }
      else if (d.action === 'clear') this.selected = null;
      else if (d.action === 'prize') { this.send({ c: 'prize', id: Number(d.id), act: d.act }); this.confirmPrize = null; }    // an order for a prize (src/client/prizes.js)
      else if (d.action === 'confirm') this.confirmPrize = Number(d.id);
      else if (d.action === 'service') this.command({action:'service'});
      else if (d.action === 'repair') this.command({action:'repair'});
      else if (d.action === 'stats') this.statsOpen = !this.statsOpen;
      else if (d.action === 'selectShip') { this.command({action:'selectShip',item:d.item}); this.selected=null; }
      else if (d.action === 'sellShip') { this.command({action:'sellShip',item:d.item}); this.confirmSale=null; }   // the second click
      else if (d.action === 'confirmSale') this.confirmSale = d.item;
      else if (this.selected && ['removePart', 'fitPart', 'fitInto'].includes(d.action)) {
        // the piece stays picked, with its parts as they now are, to go on working on it
        const s = this.selected;
        if (d.action === 'removePart') this.command({ action: 'removePart', bag: s.source, index: s.index, work: d.work });
        else if (d.action === 'fitPart') this.command({ action: 'fitPart', bag: s.source, index: s.index, part: d.part, partBag: d.bag, partIndex: Number(d.index) });
        else {
          this.command({ action: 'fitPart', bag: d.bag, index: Number(d.index), part: s.item, partBag: s.source, partIndex: s.index });
          this.selected = { item: d.item, source: d.bag, index: Number(d.index) };
        }
        this.selected.keep = true;
      }
      else if (this.selected) {
        const s = this.selected;
        if (d.action === 'unequip') this.command({ action: 'unequip', item: s.item, destination: this.profile?.inside ? 'stash' : 'cargo' });
        else if (d.action === 'take') this.command({ action: 'take', crate: this.crate, item: s.item, from: s.index, turned: !!s.turned });     // into the first clear space
        else if (d.action === 'leave') this.command({ action: 'leave', crate: this.crate, from: s.index });
        else if (d.action === 'overboard') this.command({ action: 'overboard', from: s.index, turned: !!s.turned });
        else if (d.action === 'split') this.command({ action: 'split', bag: s.source, index: s.index, n: Number(d.n), ...(s.source === 'loot' ? { crate: this.crate } : {}) });
        else if (d.action === 'transfer') this.command({ action: s.source === 'cargo' ? 'unload' : 'load', item: s.item, index: s.index });     // that lot, with what is left in it
        else this.command({ action: d.action, item: s.item });
        this.selected = null;
      }
      this.key = ''; this.update(this.profile); return;
    }
    if (this.selected && d.target && this.partDrop(this.selected, d) && !fitWhy(this.pieceUnder(this.selected, d).item, this.selected.item)) { this.drop(this.selected, d); return; }
    if (this.selected && d.target && this.accepts(this.selected, d)) {
      if (this.selected.source !== d.source || this.selected.index !== Number(d.index)) { this.drop(this.selected, d); return; }
    }
    const again = this.selected && d.item === this.selected.item && d.source === this.selected.source && (d.source === 'equipped' || Number(d.index) === this.selected.index);
    // Every item can be inspected, even when no action is currently possible.
    this.selected = d.item && !again ? this.source(d) : null;
    this.key = ''; this.update(this.profile);
  }
  /** Open the ledger on a crate's box: a search just done, or a searched crate clicked on the water. */
  showLoot(id, p = this.profile) {
    if (this.dragSource || this.pointerItem) return;        // not out from under something being carried
    this.crate = id; this.selected = null; this.hidePop();
    if (!this.open) this.toggle();
    this.key = ''; this.update(p);
    this.parts?.storage.scrollIntoView({block:'start'});
  }
  toggle() {
    this.open = !this.open; this.root.hidden = !this.open; this.key = ''; this.selected = null; this.hidePop();
    if (this.open && !this.frame) this.frame = frameElement(this.root);
    if (this.open) {
      this.hadLoot=false;
      this.update(this.profile);
      this.root.querySelector('button')?.focus({preventScroll:true});
    } else this.button.focus();
  }
  cell(entry, source, index, extra = '', no = index + 1) {
    const id = entryId(entry), selected = this.selected?.source === source && this.selected.index === index;
    const name = id ? ITEMS[id].name : 'Empty slot', size = id ? footprint(entry) : null;
    const canDrag = id && this.allowedSource({ item: id, source });
    return `<button class="item-cell ${id ? 'filled ' + ITEMS[id].kind + (VIEWS[plainItem(id)] || isGold(id) ? ' stood' : '') + (ITEMS[id].work?.length ? ' modded' : '') + (ITEMS[id].rarity ? ' rarity-' + ITEMS[id].rarity : '') : 'empty'} ${selected ? 'selected' : ''}" data-target="${source}" data-source="${source}" data-index="${index}" ${id ? `data-item="${id}" data-turned="${isTurned(entry) ? 1 : 0}" data-left="${entryLeft(entry)}"` : ''} draggable="${!!canDrag}" aria-label="${esc(name)}${id && ITEMS[id].count ? ', ' + entryLeft(entry) + ' ' + ITEMS[id].unit : ''} · ${source} slot ${no}" ${extra}>${id ? image(entry) + `<b class="item-name">${esc(name)}</b>${ITEMS[id].count ? `<b class="item-count${entryLeft(entry) < ITEMS[id].count ? ' part' : ''}">×${entryLeft(entry)}</b>` : ''}${slotPips(id)}` : `<i>${String(no).padStart(2,'0')}</i>`}</button>`;
  }
  grid(bag, slots, start = 0, count = slots.length) {
    // a hold is drawn to its ship's own plan: only the cells that are hers, each on a board of her planking, numbered in her order
    const ship = this.profile.ship, plan = bag === 'cargo' ? holdPlan(ship.cls, ship.holdMax) : null, cols = plan ? plan.cols : columns(bag);
    const position = (index,w=1,h=1) => `style="grid-column:${index%cols+1} / span ${w};grid-row:${Math.floor(index/cols)+1} / span ${h}"`;
    const occupied = new Set(slots.flatMap((id,i)=>id ? cellsFor(id,i,bag,Infinity,plan || Infinity) || [] : []));
    const open = plan ? plan.open : Array.from({length:count},(_,i)=>start+i);
    // the loot box: a board of the crate's under each of its cells
    const set = (c) => ` b${(c * 7 + (c >> 2) * 3) % 4}`;
    const boards = plan ? ['edge', 'plank'].map((k) => plan.open.map((c) => `<i class="hold-board ${k}${k === 'plank' ? set(c) : ''}" ${position(c)}></i>`).join('')).join('')
      : bag === 'loot' ? open.map((c) => `<i class="crate-board${set(c)}" ${position(c - start)}></i>`).join('') : '';
    const empty = boards + open.map((c,n)=>occupied.has(c) ? '' : this.cell(null,bag,c,position(c-start),plan ? n+1 : c+1)).join('');
    // a hold's items lie anywhere in its plan's whole grid, which runs past its count of cells where the plan is not square
    const items = slots.slice(start,start+(plan ? Math.max(count, plan.end) : count)).map((id,i)=> {
      if (!id) return '';
      const [w,h] = footprint(id);
      return this.cell(id,bag,start+i,position(i,w,h));
    }).join('');
    return `<div class="item-grid" data-rows="${plan?.rows || Math.ceil(count/cols)}" aria-label="${bag} slots">${empty}${items}</div>`;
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
      const label = fittingName(kind);
      const sockets = Array.from({ length: n }, (_, i) => {
        const id = fitted[i];
        return `<button class="fitting ${id ? 'filled' : ''}" data-target="equipment" data-slot="${kind}" data-index="${i}" data-source="equipped" ${id ? `data-item="${id}"` : ''} draggable="${!!(id && kind !== 'battery')}" aria-label="${label} slot ${i + 1}${id ? ': ' + esc(ITEMS[id].name) : ': empty'}" title="${id ? esc(ITEMS[id].name) : 'Drop ' + label.toLowerCase() + ' equipment here'}" data-title="${id ? esc(ITEMS[id].name) : 'Drop ' + label.toLowerCase() + ' equipment here'}">${id ? image(id) : '<span>+</span>'}</button>`;
      }).join('');
      // however many sockets a part has they go in the one row: four to a line, smaller ones five, and so on down
      const names = fitted.map((id) => ITEMS[id].name).join(', ');
      return `<div class="slot-row" data-part="${kind}"><small>${label} <em>${fitted.length} / ${n}</em></small><div class="slot-sockets">${sockets}</div><p class="slot-names ${names ? '' : 'empty'}" title="${esc(names)}">${esc(names) || 'Nothing fitted'}</p></div>`;
    }).join('');
  }
  /**
   * What can be done with a thing where it lies, as buttons: taken aboard from loot, left in the loot from the hold,
   * used, stored or loaded, unequipped, sold. Only what can be done here and now is offered (Use shows greyed, with
   * its reason, when it can't be used yet), so a thing with none has no card: hovering it tells what it is.
   */
  actions(s, p = this.profile) {
    const d = s && ITEMS[s.item], home = p?.inside, out = [];
    if (!d) return out;
    if (s.source === 'loot') { if (!home && this.openLoot()) out.push(button('Take aboard', 'take'), ...this.splitControl(s, d)); return out; }
    if (s.source === 'equipped') { if (d.kind !== 'battery') out.push(button(home ? 'Unequip' : 'Unequip into the hold', 'unequip')); return out; }
    if (home) out.push(button(s.source === 'cargo' ? 'Store' : 'Load aboard', 'transfer'));
    if (d.kind === 'consumable' && s.source === 'cargo') { const why = useBlocked(s.item, p.ship, home); out.push(button('Use', 'use', `title="${esc(why || 'Use it now')}"`, !!why)); }
    if (!home && s.source === 'cargo' && this.openLoot()) out.push(button('Leave in the box', 'leave'));
    if (!home && s.source === 'cargo') out.push(button('Throw overboard', 'overboard'));
    if (s.source === 'cargo' || home) out.push(...this.splitControl(s, d));
    if (home && s.source === 'stash' && TRADERS[this.buyerOf(s.item)]) out.push(button(d.kind === 'loot' ? 'Review sale' : 'Sell to ' + TRADERS[this.buyerOf(s.item)].name, 'visitSeller'));
    else if (home && s.source === 'stash' && RARES[s.item]) out.push(button('Show it to the traders', 'visitSeller'));
    return out;
  }
  /** The entry (with what is left in it) of a thing picked where it lies. */
  entryOf(s) {
    const inv = this.profile?.inventory, cells = s?.source === 'loot' ? this.openLoot()?.box?.layout : inv?.layout?.[s?.source];
    return cells?.[s.index] ?? s?.item;
  }
  /**
   * A lot of more than one can have some split off into a lot of its own: how many, on a bar like the game's others,
   * with − and + to set it one at a time. It starts at half, and keeps what it was set to while the card is up.
   */
  splitControl(s, d) {
    const left = entryLeft(this.entryOf(s));
    if (!d.count || left < 2) return [];
    const key = `${s.source}:${s.index}:${left}`, n = this.split?.key === key ? this.split.n : Math.floor(left / 2);
    const fill = left > 2 ? ((n - 1) / (left - 2)) * 100 : 50;
    return [`<span class="split-control">${button('−', 'splitStep', 'data-step="-1" class="split-step gilt-coin minus" aria-label="One fewer"')}<input type="range" class="split-range" min="1" max="${left - 1}" value="${n}" data-key="${key}" style="--fill:${fill.toFixed(1)}%" aria-label="How many to split off">${button('+', 'splitStep', 'data-step="1" class="split-step gilt-coin plus" aria-label="One more"')}${button(`Split off ${n}`, 'split', `data-n="${n}" class="split-go gilt-plaque"`)}</span>`];
  }
  setSplit(r) {
    const n = +r.value, min = +r.min, max = +r.max, b = r.parentElement.querySelector('[data-action="split"]');
    r.style.setProperty('--fill', (max > min ? ((n - min) / (max - min)) * 100 : 50).toFixed(1) + '%');
    this.split = { key: r.dataset.key, n };
    if (b) { b.dataset.n = n; b.textContent = `Split off ${n}`; }
  }
  /**
   * The parts side of a card. A gun or fitting: its sockets (a part in each that holds one, with Take out) and the parts
   * within reach that would go in a free one. A part: the guns or fittings within reach it would go into. Within reach is
   * the stash and the hold at home, the hold at sea (src/sim/parts.js).
   */
  partsCard(s, p = this.profile) {
    const d = s && ITEMS[s.item], inv = p?.inventory, home = p?.inside;
    if (!d || !inv) return '';
    const bags = home ? ['stash', 'cargo'] : ['cargo'], here = bags.includes(s.source), where = home ? 'in the stash or the hold' : 'in the hold';
    const lots = (want) => bags.flatMap((b) => (inv.layout?.[b] || []).map((e, i) => [b, i, entryId(e)]).filter(([, , id]) => id && want(id)));
    const pic = (id) => `<img src="assets/inventory/${iconFor(id)}.png" alt="">`;
    if (d.kind === 'part') {
      if (!here) return '';
      const into = lots((id) => ['battery', 'equipment'].includes(ITEMS[id]?.kind) && !fitWhy(id, s.item));
      return `<div class="part-card"><small>Needs ${esc(d.fits)}</small>${into.length
        ? `<div class="part-list">${into.map(([b, i, id]) => button(`${pic(id)}<span>Into the ${esc(ITEMS[id].name.toLowerCase())}</span>${slotPips(id, 'work-slots')}`, 'fitInto', `data-bag="${b}" data-index="${i}" data-item="${id}"`)).join('')}</div>`
        : `<p>Nothing ${where} has a free socket it suits.</p>`}</div>`;
    }
    if (!['battery', 'equipment'].includes(d.kind) || !partsFor(s.item).length) return '';
    const sockets = Array.from({ length: d.grade }, (_, i) => {
      const w = d.work[i];
      return w ? button(`${pic(partId(w))}<span>${esc(WORK[w].name)}</span>${here ? '<b>Take out</b>' : ''}`, 'removePart', `data-work="${w}" class="part-socket filled" title="${esc(WORK[w].desc)}"`, !here)
        : '<span class="part-socket empty">Empty socket</span>';
    }).join('');
    let below = '';
    if (s.source === 'equipped') below = '<p>Take it off the ship to change its parts.</p>';
    else if (here && d.work.length < d.grade) {
      const seen = new Set(), have = lots((id) => !!workOfPart(id) && !fitWhy(s.item, id)).filter(([, , id]) => !seen.has(id) && seen.add(id));
      below = have.length ? `<div class="part-list">${have.map(([b, i, id]) => button(`${pic(id)}<span>Fit ${esc(ITEMS[id].name.toLowerCase())}</span>`, 'fitPart', `data-part="${id}" data-bag="${b}" data-index="${i}" title="${esc(ITEMS[id].description)}"`)).join('')}</div>`
        : `<p>No parts for it ${where}. It takes ${partsFor(s.item).map((w) => WORK[w].name.toLowerCase()).join(', ')}: the traders sell most, and they turn up at sea.</p>`;
    }
    return `<details class="part-card"><summary>Mods · ${d.work.length} / ${d.grade}</summary><div class="part-sockets">${sockets}</div>${below}</details>`;
  }
  /** The yard and the Storehouse share this ledger. Start at the section the captain chose. */
  focusPane(which) {
    this.statsOpen = false;
    this.key = '';
    this.update(this.profile);
    const pane = which === 'ship' ? this.parts?.slots : this.parts?.storage;
    if (!pane || !this.open) return;
    pane.tabIndex = -1;
    pane.setAttribute('role', 'region');
    pane.setAttribute('aria-label', which === 'ship' ? 'Ship equipment' : 'Storehouse');
    pane.focus({ preventScroll: true });
    pane.scrollIntoView({ block: 'start' });
  }
  /**
   * The ship in a carousel (src/client/carousel.js: the fleet broker's stock, the Fleet tab), in 3D on the page without
   * the sea: one stage kept for the ledger's life and put into the page's place for it each time the page is drawn.
   */
  mountShowcase() {
    const stage = this.parts?.page?.querySelector('[data-ship-stage]');
    if (!stage) return;
    if (!this.showcase) this.showcase = new ShipView({ bare: true });
    if (this.showcase.el.parentNode !== stage) stage.append(this.showcase.el);
    let loadout; try { loadout = JSON.parse(stage.dataset.loadout); } catch { loadout = null; }
    const cls = stage.dataset.shipStage;
    // as she is fitted, sails set on a fresh breeze
    this.showcase.update({ cls, loadout: loadout?.cls === cls ? loadout : defaultLoadout(cls) }, {}, { home: false });
    this.showcase.run();
  }
  /** The fleet ship the Fleet tab's carousel shows: the one picked, or the active one. */
  fleetIndex(p) {
    const vs = p?.fleet?.vessels || [];
    if (!vs.length) return 0;
    if (this.fleetPick == null) return Math.max(0, vs.findIndex((v) => v.id === p.fleet.activeId));
    return Math.min(this.fleetPick, vs.length - 1);
  }
  /** At home, the yard's two jobs, each priced: repairs (hull, sails, guns) and the service (crew, spares). */
  servicePreview(p, st) { return this.repairJob(p, st) + this.serviceJob(p, st); }
  repairJob(p, st) {
    const s = p.ship, cost = p.repairCost || 0;
    if (!cost) return '';
    const sails = s.sailHealth ?? 1, changes = [];
    if (s.hull < 100) changes.push(`Hull ${Math.ceil(st.hullMax * Math.max(0, s.hull) / 100)} → ${st.hullMax}`);
    if (sails < 1) changes.push(`Sails ${Math.round(sails * 100)}% → 100%`);
    if (!changes.length) changes.push('Guns and gear made good');
    const short = cost > p.gold ? `<br><b>Need ${cost - p.gold} more gold</b>` : '';
    return `<div class="yard-job">${button(`Repair · ${cost} gold`, 'repair', `title="${esc(changes.join(' · '))}"`, cost > p.gold)}<small>${changes.join(' · ')}${short}</small></div>`;
  }
  serviceJob(p, st) {
    const s = p.ship, cost = p.serviceCost ?? servicePrice(s, st);
    if (!cost) return '';
    const changes = [];
    if (s.crew < s.crewMax) changes.push(`Crew ${Math.floor(s.crew)} → ${s.crewMax}`);
    if (s.wounded) changes.push(`Wounded ${s.wounded} → 0`);
    if ((s.spares || 0) < st.jury) changes.push(`Spare spars ${s.spares || 0} → ${st.jury}`);
    const short = cost > p.gold ? `<br><b>Need ${cost - p.gold} more gold</b>` : '';
    return `<div class="yard-job">${button(`Recrew · ${cost} gold`, 'service', `title="${esc(changes.join(' · '))}"`, cost > p.gold)}<small>${changes.join(' · ')}${short}</small></div>`;
  }
  details(p) {
    const s = this.selected, d = s && ITEMS[s.item], acts = this.actions(s, p);
    if (!d) return '';
    if ((['stash', 'cargo'].includes(s.source) || (s.source === 'loot' && !p.inside)) && ['battery', 'equipment'].includes(d.kind)) {
      const t = fitTarget(p.ship.loadout, s.item);
      if (t && s.item.slice(8) !== t.old) {
        const why = this.fitProblem(s, { target: 'equipment', ...t });
        acts.unshift(`<button data-target="equipment" data-slot="${t.slot}" data-index="${t.index}" ${why ? `disabled title="${esc(why)}"` : ''}>Equip</button>${why ? `<span class="short">${esc(why)}</span>` : ''}`);
      }
    }
    // its picture as it lies (a pile of gold as full as it is), in a frame of its own: not stood in cells (standItems)
    return `<div class="item-inspector"><span class="inspector-pic">${image(this.entryOf(s))}</span><div><strong>${esc(d.name)}</strong>${this.card(this.entryOf(s), { expanded: true, fitted: s.source === 'equipped' })}<div class="inspector-actions">${acts.join('')}</div>${this.partsCard(s, p)}</div>${button('×', 'clear', 'class="card-close gilt-coin close" aria-label="Close this card"')}</div>`;
  }
  /**
   * At sea: the loot within reach (the server's nearbyLoot): the hold of a ship alongside that struck or is her prize,
   * open at once, then the crates adrift, nearest first. One is shown at a time, chosen by its tab. A crate unsearched
   * has a button to search it, and a bar while that goes on; searched, what is in it lies in a box, to be dragged into
   * the hold, and what is in the hold can be dragged back into it.
   */
  lootPane(p) {
    // at its foot, whatever is above: a place to drag something from the hold to throw it over the side
    return `<div class="loot-body">${this.lootBody(p)}</div><div class="overboard" data-target="overboard"><b>Throw overboard</b><small>Drop cargo here. Anyone can search the crate.</small></div>`;
  }
  lootBody(p) {
    const list = p.nearbyLoot || [], s = p.ship;
    if (!list.some((q) => q.id === this.crate)) this.crate = list[0]?.id ?? null;
    const c = list.find((q) => q.id === this.crate), what = c && esc(c.source.toLowerCase());
    const head = `<div class="pane-title"><div><small>II · Salvage</small><h3>Loot</h3></div><span>${list.length ? list.length + ' nearby' : ''}</span></div>`;
    if (!c) return head + `<div class="loot-note"><p>Nothing within reach.</p><p class="pane-hint">Stop beside a crate to search it, or alongside a surrendered ship to open its hold.</p></div>`;
    // a tab to each: a ship's hold by her name, crates by what they came from, numbered where several came from the same
    const label = (q) => {
      if (q.ship) return `The ${esc(q.source)}`;
      const same = list.filter((o) => !o.ship && o.source === q.source);
      return esc(q.source) + (same.length > 1 ? ` ${same.indexOf(q) + 1}` : '') + (q.searched ? ' ✓' : '');
    };
    const tabs = list.length > 1 ? `<nav class="inventory-tabs loot-tabs">${list.map((q) => button(label(q), 'crate', `data-crate="${q.id}" class="${q.id === c.id ? 'active' : ''}"`)).join('')}</nav>` : '';
    if (c.searched) {
      // the box is the size it was when first searched: taking things out leaves gaps, and nothing else moves
      const box = c.box || { layout: pack(c.items, 'loot') || [], size: 10 }, size = Math.max(box.size, Math.ceil(box.layout.length / 5) * 5);
      // picked clean, by her or by another before her: the box is empty, and says so
      const clean = !Object.values(c.items || {}).some((n) => n > 0) ? `<p class="pane-hint">${c.ship ? 'Her hold is empty.' : 'Empty. Try another crate.'}</p>` : '';
      const lead = c.ship ? `The ${esc(c.source)}’s hold${c.prize ? ', your prize' : ''}` : `The ${what}’s cargo`;
      return head + tabs + `<p class="loot-lead">${lead}</p>${clean}<div class="loot-box" data-target="loot">${this.grid('loot', box.layout, 0, size)}</div>`
        + '<p class="pane-hint">Drag to Cargo or choose Take aboard. No room? Rotate with R or leave cargo here.</p>';
    }
    if (c.left != null) {
      const done = Math.max(0, Math.min(1, 1 - c.left / SEARCH_TIME));
      return head + tabs + `<div class="loot-note"><p>Searching the ${what}…</p><div class="search-track"><i style="--from:${(done * 100).toFixed(1)}%;animation-duration:${c.left}s"></i></div><p class="pane-hint">Stay close and stopped to finish.</p></div>`;
    }
    const slow = Math.abs(s.speed || 0) <= LOOT_SPEED;
    return head + tabs + `<div class="loot-note"><p>${esc(c.source)} · Unsearched</p>${button(slow ? 'Search' : 'Slow down to search', 'search', `data-id="${c.id}"`, !slow)}<p class="pane-hint">${slow ? 'Stay alongside for '+SEARCH_TIME+' seconds.' : 'Lower sails and stop beside the crate.'}</p></div>`;
  }
  /**
   * Her stats as a sheet of gauges over her portrait: each bar fills further the better she is, with a tick where a standard ship
   * (or medium guns) would come to. Sailing and guns are what her fittings make of her; "now" is what damage, crew and cargo leave of that.
   */
  statsSheet(s) {
    const st = computeStats(s.loadout, this.guns(s.cls));
    const stock = computeStats(defaultLoadout(s.cls), this.guns(s.cls));
    const medium = computeStats({ ...s.loadout, battery: 'medium' }, this.guns(s.cls));
    const sail = s.sailHealth ?? ((s.rigHp || []).length ? s.rigHp.reduce((a,b)=>a+b,0)/s.rigHp.length/100 : 1);
    const crew = s.crew / s.crewMax, laden = ((s.itemCargoWeight || 0) + (s.cargo || 0)) / st.cargoWeightMax;
    const perf = performance(sail, crew, laden);
    const pct = (n) => Math.round(n * 100) + '%';
    // a bar on a scale up to 150%, the tick at 100%; or, with tick false, a plain share of a whole
    const gauge = (label, value, v, tip, { tick = true, max = 1.5, warn } = {}) => {
      const cls = warn ?? (tick ? (v > 1.03 ? 'up' : v < 0.97 ? 'down' : '') : '');
      return `<div class="st-row ${cls}" data-tip-title="${esc(label)}" data-tip="${esc(tip)}"><span>${label}</span><b><i style="width:${Math.max(0, Math.min(1, v / (tick ? max : 1))) * 100}%"></i>${tick ? `<u style="left:${100 / max}%"></u>` : ''}</b><em>${value}</em></div>`;
    };
    const head = (icon, title, note = '', tip = '') => `<h5${tip ? ` data-tip-title="${esc(title)}" data-tip="${esc(tip)}"` : ''}>${CONDITION_ICONS[icon]}<span>${title}</span>${note ? `<small>${note}</small>` : ''}</h5>`;
    const rel = (v) => (v >= 0.995 && v <= 1.005 ? '' : v > 1 ? '+' : '−') + (Math.abs(Math.round((v - 1) * 100)) || 'standard') + (Math.abs(Math.round((v - 1) * 100)) ? '%' : '');
    const usable = allowedAmmo(s.loadout.battery), loaded = AMMO[s.ammo] ? s.ammo : 'round';
    const aims = { round: 'hull', chain: 'sails', grape: 'crew' };
    const armor = 1 - st.armor;
    const fitLoad = st.weight / st.tonnage;
    // what is costing her, now
    const cs = conditionCurve(sail), cc = conditionCurve(crew);
    const causes = [
      cs < 0.995 && `Torn sails · −${Math.round(50 * (1 - cs))}% speed and turning`,
      cc < 0.995 && `Short-handed · −${Math.round(25 * (1 - cc))}% speed, −${Math.round(75 * (1 - cc))}% reload`,
      laden > 0.005 && `Laden hold · −${Math.max(1, Math.round(15 * Math.min(1, laden)))}% speed`,
    ].filter(Boolean);
    return `<div class="stats-sheet" role="dialog" aria-label="Ship stats">
      <header><h4>${esc(CLASSES[s.cls].name)}</h4>${button('×', 'stats', 'aria-label="Close ship stats"')}</header>
      <section>${head('sails', 'Sailing', 'tick = her standard fit', 'How she handles under sail. Each bar compares her as fitted now with the same ship as she comes from the shipyard: the tick marks that standard fit, and a longer bar is better.')}
        ${gauge('Speed', rel(st.speed / stock.speed), st.speed / stock.speed, 'Her top speed with the sails set. Torn sails, a short crew and a full hold slow her further (see Right now, below).')}
        ${gauge('Turning', rel(st.turn / stock.turn), st.turn / stock.turn, 'How fast she turns when you steer (A / D).')}
        ${gauge('Acceleration', rel(st.acceleration / stock.acceleration), st.acceleration / stock.acceleration, 'How quickly she picks up speed: after you set more sail (W), out of a sharp turn, or from a standstill. Heavy fittings and a full hold make her slower to get going.')}
        ${gauge('Sail handling', rel(st.handling / st.sailTime), st.handling / st.sailTime, 'How quickly the crew raises or lowers the sails when you change sail (W / S), and heaves up the anchor. A short crew is slower at it.')}
      </section>
      <section>${head('guns', esc(BATTERY_NAME(s.loadout.battery)), 'tick = medium guns', 'Her broadside guns. Each bar compares them with medium guns: the tick marks medium guns, and a longer bar is better.')}
        ${gauge('Fires every', st.reload.toFixed(1) + 's', medium.reload / st.reload, 'Seconds to reload a broadside. The bar is fuller the faster she fires.')}
        ${gauge('Power', rel(st.power), st.power, 'How much hull damage each round shot does.')}
        ${gauge('Reach', rel(st.range), st.range, 'How far her shot carries.')}
        ${gauge('Accuracy', rel(1 / st.spread), 1 / st.spread, 'How tightly a broadside lands. Shot scatters more the farther it flies.')}
        <div class="st-shot">${['round','chain','grape'].map((id) => `<span class="${id === loaded ? 'loaded' : ''} ${usable.includes(id) ? '' : 'barred'}" title="${esc(AMMO[id].name)}: ${usable.includes(id) ? 'aims at her ' + aims[id] : 'these guns cannot fire it'}">${SHOT_ICONS[id]}<small>${AMMO[id].name.split(' ')[0]}</small><em>${aims[id]}</em></span>`).join('')}</div>
      </section>
      <section>${head('hull', 'Protection', '', 'How much punishment her hull can take before she sinks.')}
        ${gauge('Hull', String(st.hullMax), st.hullMax / stock.hullMax, 'Hull points: she sinks when they run out. The bar compares them with her standard fit.', { tick: true })}
        ${gauge('Armor', armor > 0.005 ? "−" + pct(armor) + ' dmg' : 'none', armor / 0.6, 'Hull damage she shrugs off (at most 60%). Round shot pierces 10 points of it, chain 2, grape none', { tick: false })}
      </section>
      <section>${head('weight', 'Load', 'heavier is slower', 'The weight she carries. The heavier she is, the slower she sails and turns.')}
        ${gauge('Fittings', `${st.weight.toFixed(1)} / ${st.tonnage}t`, fitLoad, `Guns and fittings against her tonnage. A full load costs her about 12% speed and 15% turning; she cannot be fitted past it`, { tick: false, warn: fitLoad > 1 ? 'down' : '' })}
        ${gauge('Cargo', `${Math.round(laden * st.cargoWeightMax)} / ${st.cargoWeightMax}`, laden, 'What is in her hold. A full hold costs up to 15% speed and makes her slower to answer', { tick: false, warn: laden >= 1 ? 'down' : '' })}
      </section>
      <section>${head('trim', 'Right now', causes.length ? 'of her best' : '<b class="ok">in full trim</b>', 'How she is doing at this moment, as a share of her best. Torn sails, a short crew and a full hold all cost her.')}
        ${gauge('Speed', pct(perf.speed), perf.speed, 'Her speed now, from sails, crew and cargo', { tick: false, warn: perf.speed < 0.95 ? 'down' : '' })}
        ${gauge('Turning', pct(perf.turn), perf.turn, 'Her turning now', { tick: false, warn: perf.turn < 0.95 ? 'down' : '' })}
        ${gauge('Reload', pct(perf.reload), perf.reload, 'How fast the guns are served now: a short crew is slower', { tick: false, warn: perf.reload < 0.95 ? 'down' : '' })}
        ${gauge('Aim', pct(1 / perf.spread), 1 / perf.spread, 'A short crew lays the guns less truly', { tick: false, warn: perf.spread > 1.05 ? 'down' : '' })}
        ${causes.length ? `<p class="st-causes">${causes.map((c) => `<span>${c}</span>`).join('')}</p>` : ''}
      </section>
    </div>`;
  }
  tradeBag() { return this.traderSection==='sell' ? 'stash' : this.destination || 'stash'; }
  stashGrid(stash,pages) {
    return this.grid('stash',stash,this.page*PAGE,PAGE)+`<div class="page-controls">
      ${button('&lt;', 'page', 'data-step="-1" aria-label="Previous stash page"', this.page===0)}
      <span>Chest ${this.page+1} of ${pages}</span>
      ${button('&gt;', 'page', 'data-step="1" aria-label="Next stash page"', this.page>=pages-1)}</div>`;
  }
  /** The Fleet tab: her ships one at a time in 3D (src/client/carousel.js), each with what can be done with her. */
  fleetCards(p) {
    const f=p.fleet;
    if (!f) return '<p>Loading fleet…</p>';
    const vs=f.vessels, i=this.fleetIndex(p), v=vs[i], c=CLASSES[v.cls], active=f.activeId===v.id;
    const name=(q)=>CLASSES[q.cls].name+(vs.filter((o)=>o.cls===q.cls).length>1?' '+q.id:'');
    const fitted=['battery_'+v.loadout.battery,...v.loadout.upgrades.map(id=>'upgrade_'+id)].filter((id)=>ITEMS[id]).map(id=>esc(ITEMS[id].name)).join(', ');
    const sell=v.id==='starter'?'':this.confirmSale===v.id?button(`Really sell her for ${resaleValue(v.cls).toLocaleString('en')}?`,'sellShip',`data-item="${esc(v.id)}"`,!p.inside||active):button(`Sell to Elias · ${resaleValue(v.cls).toLocaleString('en')}`,'confirmSale',`data-item="${esc(v.id)}"`,!p.inside||active);
    const card=`<div class="sc-head"><div><small>${v.id==='starter'?'Beginner berth · not counted':'Owned vessel · '+esc(v.id)}</small><h4>${esc(c.name)}</h4></div>${active?'<span class="sc-badge">Active</span>':''}</div>
      <p class="sc-facts"><span>Hull <b>${Math.round(v.hull)}%</b></span><span>Cargo <b>${occupiedSlots(v.cargo)} / ${v.capacity}</b></span></p>
      <p>${fitted||'Nothing fitted'}</p>
      <div class="sc-acts">${button(active?'Active: fit her on Ship':'Select & fit','selectShip',`data-item="${esc(v.id)}"`,!p.inside||active)}${sell}</div>
      ${active&&v.id!=='starter'?'<small class="sc-note">Select another ship to sell this one.</small>':''}`;
    return shipCarousel({label:'Your ships',action:'fleetPick',index:i,tabs:vs.map(name),ship:{cls:v.cls,loadout:v.loadout},card})
      + `<div class="fleet-foot">${button('Buy another ship from Elias','trader','data-trader="elias"',!p.inside)}</div>`
      + `<details class="fleet-help"><summary>How the fleet works</summary><p>${f.count} / ${f.capacity} owned vessels · the beginner berth is separate. Cargo, fittings and damage stay with each vessel; only the one you sail is at risk. A prize you bring out joins the fleet. Elias pays half a ship's price new; her fittings and hold go to the storehouse.</p>${f.migrationNotice ? `<p>${esc(f.migrationNotice)}</p>` : ''}</details>`;
  }
  update(p) {
    this.profile = p; if (!p?.inventory || !this.open || this.dragSource || this.pointerItem) return;
    const { inventory: inv, ship: s } = p, home = p.inside;
    // what was picked is let go once it is no longer where it was picked from (the loot's box, or the hold or stash)
    const picked = this.selected, from = picked?.source === 'loot' ? this.openLoot()?.box?.layout : inv.layout?.[picked?.source];
    if (picked && picked.source !== 'equipped' && entryId(from?.[picked.index]) !== picked.item) {
      // a gun or fitting given a part or stripped of one is the same piece, with another id: it stays picked
      const now = entryId(from?.[picked.index]);
      if (picked.keep && now && plainItem(now) === plainItem(picked.item)) picked.item = now; else this.selected = null;
    }
    const key = JSON.stringify([inv, p.fleet, this.confirmSale, p.traders, p.rares, this.category, this.destination, this.trader, this.traderSection, home, p.gold, s.ammo, s.sailHealth, s.rigHp, s.itemCargoWeight, s.cargo, s.crew, s.crewMax, s.spares, s.loadout, Math.ceil(s.hull), Math.ceil(s.boostLeft), Math.ceil(s.repairCooldown), ...['grogLeft', 'smokeLeft', 'douseLeft', 'mendCooldown', 'tallowLeft', 'kegCooldown'].map((k) => Math.ceil(s[k] || 0)), s.wounded, Object.keys(CONSUMABLES).map((id) => useBlocked(id, s, home)), p.atBase, this.tab, this.page, this.selected, home ? null : [this.crate, Math.abs(s.speed || 0) <= LOOT_SPEED, (p.nearbyLoot || []).map((c) => [c.id, c.source, c.searched, c.items, c.box, c.left != null])]]);
    if (key === this.key) return; this.key = key;
    this.hidePop();         // what it was about may be redrawn or gone
    const active = document.activeElement?.closest('#inventory button');
    const focus = active?.getAttribute('aria-label');
    const nav = active?.matches('[data-action="category"],[data-action="destination"],[data-action="traderSection"],[data-action="tab"]')
      ? JSON.stringify(active.dataset) : null;
    const st = computeStats(s.loadout, this.guns(s.cls)), cargo = inv.layout?.cargo || [], stash = inv.layout?.stash || [];
    const pages = Math.floor(stash.length / PAGE) + 1; this.page = Math.min(this.page, pages - 1);
    const used = occupiedSlots(inv.cargo);
    // One frame for every page of the ledger: the tabs stay where they are, the storehouse stays on the right, and only
    // the left column turns, between the ship (her fittings and hold), the traders and the fleet.
    const page = home ? this.tab : 'stash';
    // The page is laid out once; its parts are refilled, and the ship's stage is never rebuilt, so its camera keeps moving.
    // Across the vessel's pane: her portrait, her equipment slots in a column, and the hold's grid. The slots lie
    // next to the hold so that a fitting has only a short way to be dragged between them.
    if (!this.parts) {
      this.content.innerHTML = `<header></header><div class="inventory-ribbon"></div><nav class="inventory-tabs" aria-label="Ledger pages"></nav><div class="inventory-body"><div class="loadout-layout"><section class="vessel-pane"><div class="pane-title"></div><div class="vessel-row"><i class="stage-slot"></i><div class="slot-list"></div><div class="hold-pane"></div></div><div class="vessel-info"></div></section><section class="page-pane"></section><section class="storage-pane"></section></div></div><footer></footer><div class="item-card" hidden></div>`;
      const q = (sel) => this.content.querySelector(sel);
      this.parts = { header: q('header'), ribbon: q('.inventory-ribbon'), tabs: q('.inventory-tabs'), page: q('.page-pane'), layout: q('.loadout-layout'), title: q('.vessel-pane > .pane-title'), slots: q('.slot-list'), hold: q('.hold-pane'), info: q('.vessel-info'), storage: q('.storage-pane'), inspector: q('.item-card'), footer: q('footer') };
      q('.stage-slot').replaceWith(this.vessel.el);
    }
    if (this.home !== home) { this.vessel.setView('ship'); this.content.querySelector('.inventory-body').scrollTop = 0; }
    this.home = home;
    const P = this.parts;
    P.header.innerHTML = `<div><small>THE QUARTERMASTER’S LEDGER</small><h2>${home ? 'Ready the ship' : 'Make room for fortune'}</h2></div><div class="header-tools">${home ? `<span class="gold-count"><i class="coin"></i>${p.gold.toLocaleString()} <small>GOLD</small></span>` : ''}${button('×', 'close', 'aria-label="Close inventory"')}</div>`;
    P.ribbon.innerHTML = `<span class="status-dot ${home ? 'safe' : 'risk'}"></span>${home ? 'HIDEOUT · SAFE WATERS' : 'ON A VOYAGE · CARGO AT RISK'}<span class="ribbon-right">${home ? 'Fit at home. Fortune at sea.' : 'The voyage goes on while inventory is open.'}</span>`;
    P.title.innerHTML = `<div><small>I · YOUR VESSEL · ${home ? 'FITTINGS AND HOLD' : 'THE HOLD AT SEA'}</small><h3>${esc(CLASSES[s.cls].name)}${p.fleet?.activeId ? ' · ' + esc(p.fleet.activeId) : ''}</h3></div><span>${Math.ceil(s.hull)}% HULL · ${used} <em>/ ${s.holdMax} CELLS</em></span>`;
    const labels = { ship: 'Your ship' };
    for (const kind of FITTED) if (kind === 'battery' || CLASSES[s.cls].slots[kind]) labels[kind] = fittingName(kind);
    this.vessel.update(s, labels, { home });
    P.layout.classList.toggle('at-sea', !home);
    P.slots.innerHTML = `<h4>Equipment</h4>${this.slots(s, home)}`;
    // the hold's grid is never scrolled: its cells are sized so that all of them fit the pane (inventory.css), from how many across and down she has
    const plan = holdPlan(s.cls, s.holdMax);
    P.hold.style.setProperty('--cols', plan.cols); P.hold.style.setProperty('--rows', plan.rows);
    P.hold.classList.toggle('dense', plan.cols > 5);
    P.hold.innerHTML = `<h4>Cargo <em>${used} / ${s.holdMax}</em></h4><div class="hold-scroll">${this.grid('cargo', cargo, 0, s.holdMax)}</div><p class="pane-hint">Drag to stow · R or right-click to rotate.</p>`;
    let condition = this.vessel.el.querySelector('.vessel-condition');
    if (!condition) { condition = document.createElement('div'); condition.className = 'vessel-condition'; this.vessel.el.append(condition); }
    const sailHealth = s.sailHealth ?? ((s.rigHp || []).length ? s.rigHp.reduce((a,b)=>a+b,0)/s.rigHp.length/100 : 1);
    // her condition, and how laden she is: the weight of what is in her hold against what she can carry (a full hold costs her some speed)
    const worn = (h) => h <= 0.25 ? 'critical' : h <= 0.5 ? 'worn' : '';
    const load = Math.round((s.itemCargoWeight || 0) + (s.cargo || 0)), laden = load / st.cargoWeightMax;
    // at home, the yard's jobs (repairs, recrewing) on top of the card, over the gauges they would fill
    const jobs = home ? this.servicePreview(p, st) : '';
    condition.innerHTML = `${jobs ? `<div class="yard-jobs">${jobs}</div>` : ''}<div class="condition-badges">${[
      ['hull','Hull',`${Math.ceil(st.hullMax*Math.max(0,s.hull)/100)} / ${st.hullMax}`,s.hull/100,worn(s.hull/100)],
      ['sails','Sails',`${Math.round(sailHealth*100)}%`,sailHealth,worn(sailHealth)],
      ['crew','Crew',`${Math.floor(s.crew)} / ${s.crewMax}`,s.crew/s.crewMax,worn(s.crew/s.crewMax)],
      ['weight','Weight',`${load} / ${st.cargoWeightMax}`,laden,laden >= 1 ? 'critical' : laden > 0.75 ? 'worn' : '']
    ].map(([id,label,value,fill,cls])=>`<div class="condition-badge ${cls}" aria-label="${label}: ${value}">${CONDITION_ICONS[id]}<span><small>${label}</small><strong>${value}</strong></span><i style="--health:${Math.max(0,Math.min(1,fill))*100}%"></i></div>`).join('')}</div>`;
    // her stats: a button in the portrait's lower right corner, and the sheet it opens over the portrait
    let stats = this.vessel.el.querySelector('.vessel-stats');
    if (!stats) { stats = document.createElement('div'); stats.className = 'vessel-stats'; this.vessel.el.append(stats); }
    this.vessel.el.classList.toggle('stats-open', !!this.statsOpen);
    stats.innerHTML = `${this.statsOpen ? this.statsSheet(s) : ''}${button(this.statsOpen ? 'Close stats' : 'Ship stats', 'stats', `class="stats-toggle${this.statsOpen ? ' active' : ''}" aria-expanded="${!!this.statsOpen}"`)}`;
    // under the row: what is running out (a boost, the repair cooldown) and, at home, the yard's service
    P.info.innerHTML = `<p class="vessel-facts">${s.boostLeft > 0 ? `<span class="buff">Speed boost · ${Math.ceil(s.boostLeft)}s</span>` : ''}${s.repairCooldown > 0 ? `<span class="buff">Repair cooldown · ${Math.ceil(s.repairCooldown)}s</span>` : ''}${[
      ['grogLeft', 'Grog · guns load faster'], ['smokeLeft', 'In smoke'], ['tallowLeft', 'Bottom greased'], ['douseLeft', 'Deck awash'], ['mendCooldown', 'Hands busy'],
    ].map(([k, say]) => s[k] > 0 ? `<span class="buff">${say} · ${Math.ceil(s[k])}s</span>` : '').join('')}${s.wounded > 0 ? `<span class="buff">${s.wounded} wounded below</span>` : ''}</p>`;
    P.layout.dataset.page = page;
    P.tabs.hidden = !home;
    if (home) P.tabs.innerHTML = [['stash','Ship'],['merchant','Traders'],['fleet','Fleet']].map(([key,label])=>
      button(label,'tab',`data-tab="${key}" class="${this.tab===key?'active':''}" aria-pressed="${this.tab===key}"`)).join('');
    // the left column, when it is not the ship: a trader's counter, or the fleet
    // inside a trader's room, Back (top left, where a way out is looked for) returns to the list of traders
    const room = !!TRADERS[this.trader];
    // what the Sell page has offered since it was opened: a good sold out keeps its place there till the page is left
    const selling = page === 'merchant' && room && this.traderSection === 'sell' ? this.trader : '';
    if (this.sellAt !== selling) { this.sellAt = selling; this.sellHeld = []; }
    if (selling) for (const item of sellOffered(p, selling)) if (!this.sellHeld.includes(item)) this.sellHeld.push(item);
    const left = page === 'merchant' ? `<div class="pane-title${room ? ' in-room' : ''}">${room ? button('‹ Back', 'trader', 'data-trader="" class="trader-back" aria-label="Back to all traders" title="Back to all traders"') : ''}<div><small>${room ? 'I · Traders' : 'I · The hideout exchange'}</small><h3>${room ? esc(TRADERS[this.trader].role) : 'Choose a trader'}</h3></div></div>${traderMenu(p,this.trader,this.traderSection,this.category,'',this.brokerPick||0,this.sellHeld)}`
      : page === 'fleet' ? `<div class="pane-title"><div><small>I · Your ships</small><h3>The fleet</h3></div>${p.fleet ? `<span>${p.fleet.count} / ${p.fleet.capacity} <em>VESSELS</em></span>` : ''}</div><div class="fleet-list">${this.fleetCards(p)}</div>` : '';
    if (left !== this.pageHtml) {
      const counter=P.page.querySelector('.counter-scroll');
      const top=counter?.scrollTop;
      const keep=counter && this.lastCounter===this.trader+this.traderSection+this.category;
      const expanded=keep ? [...counter.querySelectorAll('details[open]')].map(el=>el.dataset.tier) : [];
      this.lastCounter=this.trader+this.traderSection+this.category;
      this.pageHtml=left; P.page.innerHTML=left;
      const next=P.page.querySelector('.counter-scroll');
      if (keep && next) {
        for(const el of next.querySelectorAll('details')) el.open=expanded.includes(el.dataset.tier);
        next.scrollTop=top;
      }
    }
    this.mountShowcase();
    // turning to another page: only the left column fades in, so the eye has something that stays put
    if (home && this.shownPage && this.shownPage !== page) {
      const turned = page === 'stash' ? this.parts.layout.querySelector('.vessel-pane') : P.page;
      turned.classList.remove('turning'); void turned.offsetWidth; turned.classList.add('turning');
    }
    this.shownPage = home ? page : null;
    // At sea the right of the page is the loot adrift within reach, to search and take from (ordering prizes, src/client/prizes.js, is out of the ledger).
    // At home it is the storehouse on every page; at a trader's counter, buying, it can be turned to her hold instead, to buy straight into it.
    // rebuilt only when it changes, so a click on it is not lost to a redraw between press and release
    const buying = page === 'merchant' && TRADERS[this.trader] && this.traderSection !== 'sell' && this.trader !== 'elias';
    const intoHold = buying && this.tradeBag() === 'cargo';
    const deliver = buying ? `<span class="deliver" role="group" aria-label="Deliver purchases to">${[['stash','Storehouse'],['cargo','Hold']].map(([k,label])=>button(label,'destination',`data-bag="${k}" aria-pressed="${this.tradeBag()===k}"`)).join('')}</span>` : '';
    const storage = !home ? this.lootPane(p) : intoHold ? `
      <div class="pane-title"><div><small>II · Goes to sea with her</small><h3>Her hold</h3></div>${deliver}</div>
      <div class="store-hold" style="--cols:${plan.cols};--rows:${plan.rows}">${this.grid('cargo', cargo, 0, s.holdMax)}</div>
      <p class="pane-hint">${used} / ${s.holdMax} cells · at risk at sea</p>` : `
      <div class="pane-title"><div><small>II · Left safe at home</small><h3>The storehouse</h3></div>
        ${deliver || `<span>${Object.values(inv.stash).reduce((a,b)=>a+b,0)} items</span>`}</div>
      ${this.stashGrid(stash,pages)}`;
    if (storage !== this.storageHtml) { this.storageHtml=storage; P.storage.innerHTML=storage; }
    // The first nearby crate can arrive one snapshot after opening the ledger.
    const nearby = !home && !!p.nearbyLoot?.length;
    if (nearby && !this.hadLoot && !this.selected && matchMedia('(max-width: 1100px)').matches)
      P.storage.scrollIntoView({block:'start'});
    this.hadLoot = nearby;
    // Keep expanded comparisons and mod sockets open across live condition updates.
    const inspector = this.details(p);
    if (this.inspected !== this.selected || this.inspectorHtml !== inspector) {
      const same = this.inspected === this.selected;
      const open = same ? [...P.inspector.querySelectorAll('details')].map(d => d.open) : [];
      const scroll = same ? P.inspector.firstElementChild?.scrollTop : 0;
      const summaries = el => [...el.querySelectorAll('summary')];
      const focusIndex = same ? summaries(P.inspector).indexOf(document.activeElement) : -1;
      this.inspected = this.selected;
      this.inspectorHtml = inspector;
      P.inspector.innerHTML = inspector;
      P.inspector.querySelectorAll('details').forEach((d, i) => { if (open[i]) d.open = true; });
      if (focusIndex >= 0) summaries(P.inspector)[focusIndex]?.focus({preventScroll:true});
      if (scroll) P.inspector.firstElementChild.scrollTop = scroll;
    }
    P.footer.innerHTML = `<span>${home ? 'Only fitted equipment and cargo leave with you.' : 'Reach an open exit to bring your cargo home.'}</span>${home ? button('Choose a voyage', 'launch', 'class="primary"') : ''}`;
    this.matchLootCells();
    standItems(this.root);
    this.fitSlots();
    if (active && !active.isConnected && !this.dialog?.open) {
      const buttons = [...this.root.querySelectorAll('button')].filter(b => b.getClientRects().length);
      const match = buttons.find(b => focus ? b.getAttribute('aria-label')===focus : nav && JSON.stringify(b.dataset)===nav);
      match?.focus({preventScroll:true});
    }
    if (this.selected) this.markTargets(this.selected);
    this.placeCard();
  }
  /** The chosen item's card is a note pinned by it: under it where there is room, else over it, else beside it, and always on the page. */
  placeCard() {
    const card = this.parts?.inspector, s = this.selected; if (!card) return;
    const at = s && card.innerHTML && [...this.root.querySelectorAll(s.source === 'equipped' ? `.fitting[data-item="${s.item}"]` : `.item-cell[data-source="${s.source}"][data-index="${s.index}"]`)].find((el) => el.getClientRects().length);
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
