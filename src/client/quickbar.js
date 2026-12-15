/**
 * The quick bar: six sockets along the bottom of the screen, one for each of the keys 1 to 6. Drag a consumable from the
 * ledger (the hold, the storehouse or a loot box) onto a socket and that key uses one of them, as the ledger's Use button
 * does; clicking the socket does the same. The bar holds the kind of thing, not the thing itself: what is in the hold
 * stays where it is, and the socket shows how many of them are aboard, grayed while there are none or while it can't be
 * used (a boost already running, nothing to mend), with the reason on its tip. While one waits out its cooldown (the
 * repair kit's, the hands' at their last job, the last powder keg's) the socket counts the seconds down, and its card
 * has a ring that drains as they run out, like the status icons' over the ship (src/client/status.js).
 *
 * Dragging a socket onto another swaps them; dragging it off the bar, or a right-click, empties it. The bar is kept in
 * the browser (localStorage) between visits. Until it has been set up, it fills itself with the consumables in the hold
 * as soon as there are any.
 *
 * The helpers at the top work on a plain list of six ids (or null) and are what the tests check; the class draws it.
 */
import { ITEMS, iconFor, plainItem, useBlocked, cooldownOf, COOLDOWNS, CONSUMABLES } from '../sim/inventory.js';

export const QUICK_SLOTS = 6;
export const QUICK_SAVE = 'pirate.quickbar';

/** Whether a thing can go on the bar: a consumable, used from the hold. */
export const canQuick = (id) => typeof id === 'string' && ITEMS[plainItem(id)]?.kind === 'consumable' && Object.hasOwn(CONSUMABLES, plainItem(id));

/** An empty bar. */
export const emptyQuick = () => Array(QUICK_SLOTS).fill(null);

/**
 * The bar with a consumable put in a socket. Something already there makes way: if the same kind is in another socket it
 * moves here and what was here goes there; otherwise what was here is simply replaced. Anything else changes nothing.
 */
export function assignQuick(slots, index, id) {
  if (!Number.isInteger(index) || index < 0 || index >= QUICK_SLOTS || !canQuick(id)) return slots;
  id = plainItem(id);
  const next = [...slots], was = next.indexOf(id);
  if (was === index) return slots;
  if (was >= 0) next[was] = next[index];
  next[index] = id;
  return next;
}

/** The bar with two sockets swapped. */
export function swapQuick(slots, a, b) {
  const ok = (i) => Number.isInteger(i) && i >= 0 && i < QUICK_SLOTS;
  if (!ok(a) || !ok(b) || a === b) return slots;
  const next = [...slots];
  [next[a], next[b]] = [next[b], next[a]];
  return next;
}

/** The bar with a socket emptied. */
export function clearQuick(slots, i) {
  if (!slots[i]) return slots;
  const next = [...slots];
  next[i] = null;
  return next;
}

/** A saved bar read back: six sockets, each a consumable or empty, the same kind never twice. Null if there was none. */
export function loadQuick(raw) {
  let list;
  try { list = JSON.parse(raw); } catch { return null; }
  if (!Array.isArray(list)) return null;
  const out = emptyQuick();
  for (let i = 0; i < QUICK_SLOTS; i++) if (canQuick(list[i]) && !out.includes(plainItem(list[i]))) out[i] = plainItem(list[i]);
  return out;
}

/** A first bar: the consumables in the hold, in the order the game lists them, as many as fit. */
export function seedQuick(cargo) {
  const out = emptyQuick();
  let i = 0;
  for (const id of Object.keys(CONSUMABLES)) if (i < QUICK_SLOTS && canQuick(id) && (cargo?.[id] || 0) > 0) out[i++] = id;
  return out;
}

/**
 * What a socket shows: how many of its kind are aboard, why it can't be used now (null when it can), and the cooldown it
 * is waiting out ({ left, total } in seconds, or null; cooldownOf). Read from the server's word on the captain
 * (`profile`): her hold, her ship, and whether she is home at the cove; `gone` is how long ago that was, in seconds.
 */
export function quickState(id, profile, gone = 0) {
  if (!id) return { count: 0, why: null, cool: null };
  const count = profile?.inventory?.cargo?.[id] || 0;
  if (!count) return { count, why: `No ${ITEMS[id]?.name || id} aboard`, cool: null };
  const ship = profile?.ship;
  if (!ship) return { count, why: null, cool: null };
  const cool = cooldownOf(id, ship, gone), field = COOLDOWNS[id]?.left;
  // a cooldown the server last saw running may have run out since: then what else holds it up, if anything
  const why = cool ? cooldownWhy(id) : useBlocked(id, field ? { ...ship, [field]: 0 } : ship, !!profile.inside);
  return { count, why, cool };
}
/** What a socket's card says while its kind waits out a cooldown. */
function cooldownWhy(id) {
  if (id === 'repair' || id === 'repair_large') return 'The carpenter is still at the last patch';
  if (id === 'powder_keg') return 'The last keg is still going over';
  return 'The hands are still at the last job';
}
/** Seconds left as a socket shows them: whole seconds, rounded up, so it reads 1 until it is ready. */
export const coolSeconds = (cool) => (cool ? Math.ceil(cool.left) : 0);

export class QuickBar {
  /**
   * `use(id)` sends the order to use one; `say(text)` tells the player something (the toast); `sound(what, id)` plays
   * the ledger's sounds ('put' when a socket is filled, 'deny' when a key finds none aboard); `pop(el, x, y, again)`
   * shows the ledger's card for the thing in a socket under the pointer (Inventory.hoverItem), or puts it away (null).
   */
  constructor({ use, say = () => {}, sound = () => {}, pop = () => {}, store = globalThis.localStorage } = {}) {
    this.useItem = use; this.say = say; this.sound = sound; this.pop = pop; this.store = store;
    let saved = null;
    try { saved = loadQuick(store?.getItem(QUICK_SAVE)); } catch {}
    this.slots = saved || emptyQuick(); this.seeded = !!saved;
    this.profile = null; this.key = '';
    this.root = document.createElement('div'); this.root.id = 'quickbar';
    this.root.setAttribute('aria-label', 'Quick bar: keys 1 to 6');
    this.root.innerHTML = Array.from({ length: QUICK_SLOTS }, (_, i) =>
      `<button type="button" class="quick-slot" data-target="quick" data-index="${i}"><b class="quick-key">${i + 1}</b><span class="quick-pic"></span><span class="quick-cool"></span><span class="quick-count"></span></button>`).join('');
    this.cells = [...this.root.querySelectorAll('.quick-slot')];
    document.body.append(this.root);
    this.root.addEventListener('click', (e) => {
      if (this.dragged) { this.dragged = false; return; }
      const el = e.target.closest('.quick-slot');
      if (el) this.use(Number(el.dataset.index));
    });
    this.root.addEventListener('contextmenu', (e) => {
      const el = e.target.closest('.quick-slot');
      if (!el) return;
      e.preventDefault();
      this.set(clearQuick(this.slots, Number(el.dataset.index)));
    });
    // over a filled socket, the ledger's card for what is in it, as over the thing itself in the hold
    const hover = (e) => {
      if (e.pointerType === 'touch' || this.press) return;
      const el = e.target.closest?.('.quick-slot.filled');
      // the card's corner at the pointer across, and at the bar's top edge, so it sits above the bar, not over the sockets
      this.hovered = el || null; this.hoverAt = [e.clientX, el ? el.getBoundingClientRect().top : e.clientY];
      this.pop(this.hovered, ...this.hoverAt);
    };
    this.root.addEventListener('pointerover', hover);
    this.root.addEventListener('pointermove', hover);
    this.root.addEventListener('pointerleave', () => { this.hovered = null; this.pop(null); });
    // a socket dragged onto another swaps them; let go off the bar, it is emptied
    this.root.addEventListener('pointerdown', (e) => {
      const el = e.target.closest('.quick-slot');
      this.hovered = null; this.pop(null);
      if (e.button !== 0 || !el || !this.slots[Number(el.dataset.index)]) return;
      this.press = { from: Number(el.dataset.index), x: e.clientX, y: e.clientY, id: e.pointerId };
    });
    // followed over the whole window: a quick drag is off the bar before it hears of the move
    addEventListener('pointermove', (e) => {
      const p = this.press;
      if (!p || p.id !== e.pointerId) return;
      if (!this.ghost && Math.hypot(e.clientX - p.x, e.clientY - p.y) < 6) return;
      if (!this.ghost) {
        this.ghost = document.createElement('div'); this.ghost.className = 'quick-ghost';
        this.ghost.innerHTML = `<img src="assets/inventory/${iconFor(this.slots[p.from])}.png" alt="">`;
        document.body.append(this.ghost);
        this.root.classList.add('dragging');
      }
      this.ghost.style.left = e.clientX + 'px'; this.ghost.style.top = e.clientY + 'px';
    });
    const finish = (e) => {
      const p = this.press;
      if (!p || p.id !== e.pointerId) return;
      this.press = null;
      if (!this.ghost) return;
      this.ghost.remove(); this.ghost = null; this.root.classList.remove('dragging');
      this.dragged = true;
      setTimeout(() => { this.dragged = false; }, 0);
      if (e.type !== 'pointerup') return;
      const under = document.elementFromPoint(e.clientX, e.clientY), to = under?.closest('.quick-slot');
      if (to && this.root.contains(to)) this.set(swapQuick(this.slots, p.from, Number(to.dataset.index)));
      else if (!under?.closest('#quickbar')) this.set(clearQuick(this.slots, p.from));
    };
    addEventListener('pointerup', finish);
    addEventListener('pointercancel', finish);
  }
  /** The bar changed: kept, and drawn again. */
  set(slots) {
    if (slots === this.slots) return;
    this.slots = slots; this.seeded = true; this.key = '';
    try { this.store?.setItem(QUICK_SAVE, JSON.stringify(slots)); } catch {}
    this.update(this.profile);
  }
  /** A consumable dropped on a socket from the ledger. */
  assign(index, id) {
    const next = assignQuick(this.slots, index, id);
    if (next === this.slots && this.slots[index] !== plainItem(id)) return false;
    this.sound('put', plainItem(id));
    this.set(next);
    return true;
  }
  /** Key i + 1 or a click: one of that kind used, if there is one aboard (the server says if it can't be used now). */
  use(i) {
    const id = this.slots[i];
    if (!id) return;
    const { count } = quickState(id, this.profile);
    if (!count) { this.sound('deny'); this.say(`No ${ITEMS[id]?.name || id} aboard`); return; }
    this.useItem(id);
  }
  /**
   * Each frame the HUD is drawn: the sockets redrawn when what they show has changed. `gone`: seconds since the server
   * last told of her, for the cooldowns to count down between its word.
   */
  update(profile, gone = 0) {
    this.profile = profile;
    if (!profile) return;
    // never set up in this browser: the consumables in the hold, as soon as there are any
    if (!this.seeded && profile.inventory) { const first = seedQuick(profile.inventory.cargo); if (first.some(Boolean)) this.set(first); }
    const states = this.slots.map((id) => quickState(id, profile, gone));
    // a cooldown counts in whole seconds: the socket is drawn again as each goes by, not every frame
    const key = JSON.stringify([this.slots, states.map(({ count, why, cool }) => [count, why, coolSeconds(cool)])]);
    if (key === this.key) return;
    this.key = key;
    this.slots.forEach((id, i) => {
      const el = this.cells[i], { count, why, cool } = states[i], name = id ? ITEMS[id]?.name || id : '';
      el.classList.toggle('filled', !!id);
      el.classList.toggle('blocked', !!id && !!why);
      el.classList.toggle('cooling', !!cool);
      // the seconds of its cooldown, over its grayed picture; its card has them in a ring (Inventory.popItem)
      el.querySelector('.quick-cool').textContent = cool ? String(coolSeconds(cool)) : '';
      el.dataset.popCool = cool ? `${cool.left.toFixed(2)}/${cool.total}` : '';
      el.dataset.item = id || '';
      el.querySelector('.quick-pic').innerHTML = id ? `<img src="assets/inventory/${iconFor(id)}.png" alt="" draggable="false">` : '';
      el.querySelector('.quick-count').textContent = id ? String(count) : '';
      // a filled socket's card is the ledger's (Inventory.popItem), with these two lines added; an empty one has a plain tip
      el.dataset.popNote = id ? `Key ${i + 1} · ${count} aboard. Drag to move it, right-click to take it off the bar.` : '';
      el.dataset.popWhy = id && why ? why : '';
      if (id) el.removeAttribute('title'); else el.title = `Key ${i + 1}: drag a consumable here from the ledger (I)`;
      if (el === this.hovered && !id) { this.hovered = null; this.pop(null); }
      el.setAttribute('aria-label', id ? `${i + 1}: ${name}, ${count} aboard${cool ? `, ready in ${coolSeconds(cool)} s` : ''}` : `${i + 1}: empty`);
    });
    if (this.hovered) this.pop(this.hovered, ...this.hoverAt, true);      // its card says the new count, or the new reason
  }
  /** Where the bar's top is, for what sits above it (the toast, the boarding card). */
  top() { const r = this.root.getBoundingClientRect(); return r.height ? innerHeight - r.top : 0; }
}
