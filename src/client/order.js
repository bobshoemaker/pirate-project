import { ORDER_LIMIT, offerInfo, purchasePlan, TRADERS } from '../sim/traders.js';
import { ITEMS, holdPlan, iconFor, footprint, turnEntry } from '../sim/inventory.js';
import { CLASSES } from '../ships.js';

export function orderFor(p, trader, item, destination, index, turned = false) {
  const ship = trader === 'elias';
  return { action: ship ? 'ship' : 'buy', trader, item, qty: 1, destination: ship ? 'fleet' : destination,
    index, turned, revision: p.purchaseRevision || 0, balance: p.gold, vessel: p.fleet.activeId };
}

/**
 * Keep a quote separate from the live inventory. Only the submit handler sends it.
 * The summary's rows never come and go as the quantity changes: the note about further lots and the line
 * for what is wrong keep their room when they have nothing to say, so the buttons stay where they were.
 */
export function reviewOrder(ledger, order) {
  if (ledger.dialog?.open) return;
  ledger.hidePop();
  const { trader, item, destination, index, turned } = order;
  const ship = destination === 'fleet', cargo = destination === 'cargo';
  const d = offerInfo(trader, TRADERS[trader].offers.find(o => o.item === item));
  const lot = ITEMS[item], dialog = ledger.dialog = document.createElement('dialog');
  dialog.className = 'purchase';
  dialog.setAttribute('aria-labelledby', 'order-title');
  dialog.innerHTML = `<form>
    <small>Review purchase · ${TRADERS[trader].name}</small>
    <div class="order-item"><img alt="" src="assets/inventory/${ship ? item+'-deck' : iconFor(item)}.png">
    <div><h2 id="order-title">${d.name}</h2>${d.price} gold ${ship?'per ship':lot.count?'per lot of '+lot.count+' '+lot.unit:'each'}
    ${ship?'':' · '+footprint(turnEntry(item,turned)).join(' × ')+' cells'}</div></div>
    ${ship ? '<p class="order-description"></p>' : ledger.card(turnEntry(item,turned), { expanded: true })}
    <label>Quantity${lot?.count?' (lots)':''} <input type="number" min="1" max="${ship?1:ORDER_LIMIT}" step="1" value="1" required ${ship?'readonly':''}></label>
    <div class="order-summary" aria-live="polite"></div>
    <div class="order-actions"><button type="button">Cancel</button><button type="submit" class="primary">Confirm purchase</button></div>
  </form>`;
  if (ship) dialog.querySelector('.order-description').textContent = d.description;
  const qty = dialog.querySelector('input'), summary = dialog.querySelector('.order-summary'), confirm = dialog.querySelector('[type=submit]');
  const refresh = () => {
    const p = ledger.profile, n = order.qty = qty.valueAsNumber, valid = Number.isSafeInteger(n) && n>0 && n<=ORDER_LIMIT;
    const plan = purchasePlan(p,p.ship,order), at = plan.first ?? index;
    const slot = cargo ? holdPlan(p.ship.cls,p.ship.holdMax).ord.get(at) : at;
    const to = ship ? 'Fleet · inactive berth' : cargo ? CLASSES[p.ship.cls].name+' · Cargo' : 'Stash'+(at==null?'':' · Chest '+(1+Math.floor(at/30)));
    const total = n*d.price;
    summary.innerHTML = `<p>Destination <strong>${to}${slot==null?'':' · Slot '+(1+slot)}</strong></p>
      ${ship?'':`<p class="order-note"${n>1?'':' aria-hidden="true"'}>Additional lots go in the next free spaces.</p>`}
      <p>Total <strong>${valid?total+' gold':'—'}</strong></p>
      <p>Remaining balance <strong>${valid&&total<=p.gold?(p.gold-total)+' gold':'—'}</strong></p>
      <p class="short order-status">${plan.error||''}</p>`;
    confirm.disabled = !!plan.error;
    return plan;
  };
  dialog.querySelector('[type=button]').onclick = () => dialog.close();
  dialog.onclose = () => {
    dialog.remove();
    ledger.root.querySelector(`.stock-tile[data-item="${item}"]`)?.focus({preventScroll:true});
  };
  dialog.oninput = refresh;
  dialog.onkeydown = e => {
    if (e.repeat && e.key==='Enter') e.preventDefault();
    e.stopPropagation();
  };
  dialog.onclick = e => e.stopPropagation();
  dialog.querySelector('form').onsubmit = e => {
    e.preventDefault();
    if (!dialog.open || confirm.disabled) return;
    const plan = refresh();
    if (plan.error) return;
    confirm.disabled = true;
    dialog.close();
    if (destination==='stash') ledger.page = Math.floor(plan.first/30);
    ledger.tell('Placing order…');
    // Pin the quoted automatic slot too. A late inventory change must not reroute delivery.
    ledger.command({ ...order, index: plan.first });
  };
  ledger.root.append(dialog);
  refresh();
  dialog.showModal();
  // it opens in the middle of the screen and then keeps its top there: opening the item's notes makes it longer
  // downward, without moving the lines above them
  const top = Math.round(dialog.getBoundingClientRect().top);
  dialog.style.margin = `${top}px auto auto`;
  dialog.style.maxHeight = `calc(100vh - ${top + 12}px)`;
  if (!ship) qty.select();
}
