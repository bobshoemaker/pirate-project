/**
 * The ledger's ship carousel: one ship at a time, in 3D on the page (no sea: ShipView's bare mode), with arrows either
 * side and a tab for each ship under her, and a card beside her with what she is and what can be done with her. Used by
 * the fleet broker's stock (src/client/traders.js) and the Fleet tab (src/client/inventory.js). The stage is only a
 * place for the ship: the ledger keeps one ShipView for its life and puts it into whichever stage is on the page.
 */
const esc = (v) => String(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/**
 * label: what the carousel shows, for screen readers. action: the ledger's action for its arrows and tabs (each sends
 * data-step or data-index). index: the ship shown. tabs: a label for each ship. ship: { cls, loadout } of the one shown.
 * card: the HTML beside her.
 */
export function shipCarousel({ label, action, index, tabs, ship, card }) {
  const n = tabs.length;
  const arrow = (step, what, glyph) => `<button class="sc-arrow ${step < 0 ? 'prev' : 'next'}" data-action="${action}" data-step="${step}" aria-label="${what}" title="${what}" ${n < 2 ? 'disabled' : ''}>${glyph}</button>`;
  return `<div class="ship-carousel" aria-roledescription="carousel" aria-label="${esc(label)}">
    <div class="sc-left"><div class="sc-view"><div class="sc-stage" data-ship-stage="${esc(ship.cls)}" data-loadout="${esc(JSON.stringify(ship.loadout))}"></div>
      ${arrow(-1, 'Previous ship', '‹')}${arrow(1, 'Next ship', '›')}<span class="sc-count" aria-live="polite">${esc(tabs[index])}, ${index + 1} of ${n}</span></div>
    <div class="sc-tabs">${tabs.map((t, k) => `<button data-action="${action}" data-index="${k}" class="${k === index ? 'active' : ''}" aria-pressed="${k === index}" title="${esc(t)}"><span>${esc(t)}</span></button>`).join('')}</div></div>
    <div class="sc-card">${card}</div>
  </div>`;
}

/** The step or tab a click asked for, as an index into n ships, from the one shown. */
export function carouselPick(data, at, n) {
  if (!n) return 0;
  return data.index !== undefined ? Math.max(0, Math.min(n - 1, Number(data.index))) : (((at || 0) + Number(data.step)) % n + n) % n;
}
