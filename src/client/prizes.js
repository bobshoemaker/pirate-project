/*
 * The inventory's prizes in company, at sea: each prize as a card, with her
 * picture stacked from her own slices, what she's worth, who is aboard her, how
 * restless her prisoners are, and the captain's orders for her. The orders go to
 * the sim as { c: 'prize', id, act } (src/sim/boarding.js: prizeOrder), which
 * also has the rules for prisoners rising.
 */
import manifest from '../../assets/manifest.js';
import { CLASSES } from '../ships.js';
import { miles } from './hud.js';
import { RANSOM, UNREST_WARN } from '../sim/boarding.js';

const esc = (v) => String(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ---- her picture -------------------------------------------------------------------------
const pictures = new Map();   // art name -> data URL, or null while it loads
let onPicture = null;

/**
 * Her hull seen from abeam and above, as the game draws her: her slices laid one
 * on another, bow to the right, the lower ones in shadow. Made once a class, when
 * her sheet has loaded; until then null, and onPicture is called when it's ready.
 */
function picture(art) {
  if (pictures.has(art)) return pictures.get(art);
  pictures.set(art, null);
  const m = manifest[art];
  if (!m) return null;
  const img = new Image();
  img.onload = () => {
    const rise = 0.5, lift = Math.ceil(m.count * rise);
    const cv = document.createElement('canvas');
    cv.width = m.h; cv.height = m.w + lift;
    const g = cv.getContext('2d');
    g.imageSmoothingEnabled = false;
    for (let i = 0; i < m.count; i++) {
      const sx = (i % m.cols) * m.w, sy = Math.floor(i / m.cols) * m.h;
      g.save();
      g.filter = `brightness(${(0.5 + 0.5 * i / (m.count - 1)).toFixed(3)})`;
      // the slice runs bow up the sheet: turned a quarter, she lies bow to the right
      g.translate(m.h / 2, lift + m.w / 2 - Math.round(i * rise));
      g.rotate(Math.PI / 2);
      g.drawImage(img, sx, sy, m.w, m.h, -m.w / 2, -m.h / 2, m.w, m.h);
      g.restore();
    }
    pictures.set(art, cv.toDataURL());
    onPicture?.();
  };
  img.src = m.file;
  return null;
}

// ---- the cards ---------------------------------------------------------------------------
const btn = (text, act, id, disabled, title, extra = '') =>
  `<button data-action="prize" data-act="${act}" data-id="${id}" ${disabled ? 'disabled' : ''} title="${esc(title)}" ${extra}>${text}</button>`;

/** How her prisoners are, in a word and a colour. */
function mood(u) {
  if (u >= UNREST_WARN) return ['Restless', 'bad'];
  if (u >= 0.25) return ['Muttering', 'warn'];
  return ['Quiet', 'ok'];
}

function card(q, p, info, confirm) {
  const cls = CLASSES[q.cls], src = picture(cls?.art);
  const near = q.dist <= info.alongside;
  const where = near ? 'Within hail' : `${miles(q.dist)} off`;
  const [word, tone] = mood(q.unrest);
  const far = near ? '' : `Bring her within hail first`;
  const crew = p.ship?.crew ?? 0;
  const scuttling = confirm === q.id;
  return `<article class="prize-card ${tone}">
    <div class="prize-picture">${src ? `<img src="${src}" alt="The ${esc(q.name)}">` : '<i></i>'}</div>
    <div class="prize-body">
      <h4>${esc(q.name)} <small>${esc(cls?.name || q.cls)}</small></h4>
      <div class="prize-hull" title="Hull ${q.hull}%"><i style="width:${q.hull}%"></i></div>
      <p>Hull ${q.hull}% · ${where} · worth <b>${q.value.toLocaleString('en')}</b>${q.cargo ? ` · ${q.cargo.toLocaleString('en')} in her hold` : ''}</p>
      <p>Aboard: <b>${q.guard}</b> of your men guarding · ${q.crew} of her hands working her · <b>${q.prisoners}</b> prisoner${q.prisoners === 1 ? '' : 's'} below${q.prisoners ? ` (ransom ${(q.prisoners * RANSOM).toLocaleString('en')})` : ''}</p>
      <div class="prize-mood"><span>Below decks</span><div class="mood-track ${tone}"><i style="width:${Math.min(100, Math.round(q.unrest * 10) * 10)}%"></i></div><b class="${tone}">${word}</b></div>
      <div class="prize-orders">
        ${btn('Send 2 men', 'guard', q.id, !near || crew <= 4, far || 'More guards: the prisoners are slower to rise')}
        ${btn('Call 2 back', 'recall', q.id, !near || !q.guard, far || 'Bring guards back to your own crew')}
        ${btn('Shift cargo aboard', 'cargo', q.id, !near || !q.cargo || info.fighting, info.fighting ? 'Not in the middle of a fight' : far || 'Move what she carries into your own hold, as far as it will go')}
        ${btn('Set prisoners adrift', 'release', q.id, !q.prisoners, 'Put them over the side in her boats: no ransom, but fewer to rise')}
        ${scuttling ? btn('Really scuttle her?', 'scuttle', q.id, false, 'She goes down with all she carries', 'class="danger"') : btn('Scuttle', 'confirm', q.id, false, 'Fire her and let her go down')}
      </div>
    </div>
  </article>`;
}

/** What the section shows, to tell when it needs redrawing: only what changes its words, not every px she moves. */
export function prizeKey(p) {
  const info = p.fleetInfo || {};
  return JSON.stringify([info.fighting, info.risen, (p.prizes || []).map((q) => [q.id, q.hull, q.value, q.crew, q.prisoners, q.guard,
    Math.round(q.unrest * 10), q.dist <= info.alongside ? 'near' : miles(q.dist)]), p.ship?.crew <= 4]);
}

/** The section for the storage pane at sea; onReady redraws once her picture has loaded. */
export function prizeSection(p, confirm, onReady) {
  onPicture = onReady;
  const list = p.prizes || [], info = p.fleetInfo || { alongside: 250, fighting: false, risen: [] };
  const risen = info.risen?.length || 0;
  const cards = list.map((q) => card(q, p, info, confirm)).join('');
  const empty = !list.length && !risen;
  return `<div class="prize-list">
    <div class="pane-title"><div><small>III · IN COMPANY</small><h3>Your prizes</h3></div><span>${list.length} ${list.length === 1 ? 'SHIP' : 'SHIPS'}</span></div>
    ${risen ? `<p class="prize-risen">${risen === 1 ? 'A prize has' : risen + ' prizes have'} risen against you and ${risen === 1 ? 'is' : 'are'} running for it. Board ${risen === 1 ? 'her' : 'them'} again before ${risen === 1 ? 'she gets' : 'they get'} away.</p>` : ''}
    ${cards}
    <p class="pane-hint">${empty ? 'Board a beaten ship and she may strike: she follows you as a prize, and joins your fleet with what is in her hold when you get out with her (with your fleet full, she is sold).' : 'While you fight, prisoners grow bolder: the more of them to each guard, the further off she lies and the worse the fight goes for you. Keep her close, send men across, or set them adrift.'}</p>
  </div>`;
}
