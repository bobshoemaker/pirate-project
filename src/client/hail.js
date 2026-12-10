/**
 * "Who are you, captain?": a new captain's name and where they hail from,
 * shown over the opening chart before they choose their cove (and again
 * whenever they press Change). Choosing an origin plays that captain saying a
 * line, so the choice is made by ear. See src/sim/origins.js for what an
 * origin means in the game.
 */
import { ORIGINS, VOICE } from '../sim/origins.js';
import { captainKey } from './audio.js';

// the flags flown in 1715, drawn small (30 x 20)
const UNION = '<rect width="15" height="10" fill="#2b4a7a"/><path d="M0 0L15 10M15 0L0 10" stroke="#f3e9cf" stroke-width="2.4"/><path d="M0 0L15 10M15 0L0 10" stroke="#a6301e" stroke-width="0.9"/><path d="M7.5 0V10M0 5H15" stroke="#f3e9cf" stroke-width="3.4"/><path d="M7.5 0V10M0 5H15" stroke="#a6301e" stroke-width="2"/>';
const FLAGS = {
  red: `<rect width="30" height="20" fill="#a6301e"/>${UNION}`,    // the Red Ensign
  colonial: '<rect width="30" height="20" fill="#a6301e"/><rect width="15" height="10" fill="#f3e9cf"/><path d="M7.5 0V10M0 5H15" stroke="#a6301e" stroke-width="2"/><path d="M3.5 0.8L5.6 4.2H1.4z" fill="#3f6a26"/><rect x="3" y="4" width="1" height="1" fill="#7a3c14"/>',   // New England's ensign, the pine in its canton
  spain: '<rect width="30" height="20" fill="#f3e9cf"/><path d="M5 2L25 18M25 2L5 18" stroke="#a6301e" stroke-width="2.6" stroke-dasharray="4 1.2"/>',   // the ragged Cross of Burgundy
  france: '<rect width="30" height="20" fill="#f3e9cf"/><path d="M15 4c-1.6 2-1.6 4 0 6 1.6-2 1.6-4 0-6zM15 10c-2-2.6-5-1.6-4 .6.6-1.2 2.2-1.2 4-.6zM15 10c2-2.6 5-1.6 4 .6-.6-1.2-2.2-1.2-4-.6zM12.4 11h5.2v1.2h-5.2zM14.3 12h1.4l.8 3h-3z" fill="#c9a032"/>',   // the white ensign, a fleur-de-lis
};
export const flag = (id) => `<svg viewBox="0 0 30 20" aria-hidden="true">${FLAGS[ORIGINS[id]?.flag] || FLAGS.red}</svg>`;

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/**
 * Ask. el: the #hailer panel; opening: the #opening element (dimmed meanwhile);
 * sound: the Soundscape; name, origin, voice ('m' or 'f'): what we have
 * already. Resolves to { name, origin, voice }.
 */
export function askOrigin({ el, opening, sound, name = '', origin = null, voice = 'm' }) {
  const list = el.querySelector('#origins'), input = el.querySelector('#hailName'), go = el.querySelector('#hailGo');
  let chosen = ORIGINS[origin] ? origin : null;
  const voices = el.querySelector('#voices');
  voices.innerHTML = Object.entries(VOICE).map(([v, label]) => `<button type="button" class="voice" role="radio" data-v="${v}">${label}</button>`).join('');
  const markVoice = () => {
    for (const b of voices.children) { const on = b.dataset.v === voice; b.setAttribute('aria-checked', on ? 'true' : 'false'); b.tabIndex = on ? 0 : -1; }
    // an origin with no woman's voice yet says so, and plays the man's
    for (const b of list.querySelectorAll('.origin')) b.querySelector('.say').textContent = voice === 'f' && captainKey(b.dataset.o, 'f') === b.dataset.o ? 'Hear the captain (a man for now)' : 'Hear the captain';
  };
  const setVoice = (v) => {
    voice = v; sound.ui('click', 0.7); markVoice();
    const b = list.querySelector(`[data-o="${chosen}"]`);
    if (b) hear(b);
  };
  voices.onclick = (e) => { const b = e.target.closest('.voice'); if (b) setVoice(b.dataset.v); };
  voices.onkeydown = (e) => {
    if (!['ArrowRight', 'ArrowLeft', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
    e.preventDefault();
    const next = [...voices.children].find((b) => b.dataset.v !== voice);
    next.focus(); setVoice(next.dataset.v);
  };
  list.innerHTML = Object.entries(ORIGINS).map(([id, o]) => `
    <button type="button" class="origin" role="radio" aria-checked="false" data-o="${id}">
      ${flag(id)}<span><b>${esc(o.name)}</b><small>of ${esc(o.home)}</small></span>
      <p>${esc(o.blurb)}</p><span class="say">Hear the captain</span>
    </button>`).join('');
  const buttons = [...list.querySelectorAll('.origin')];
  const mark = () => {
    for (const b of buttons) {
      const on = b.dataset.o === chosen;
      b.setAttribute('aria-checked', on ? 'true' : 'false');
      b.tabIndex = on || (!chosen && b === buttons[0]) ? 0 : -1;    // one tab stop; arrows move within
    }
    go.disabled = !chosen;
    go.textContent = chosen ? `Sail as a captain of ${ORIGINS[chosen].home}` : 'Choose where you hail from';
  };
  const hear = async (b) => {
    buttons.forEach((x) => x.classList.remove('speaking'));
    b.classList.add('speaking');
    const src = await sound.preview(captainKey(b.dataset.o, voice));
    if (src) src.addEventListener('ended', () => b.classList.remove('speaking'), { once: true });
    else b.classList.remove('speaking');
  };
  const pick = (b) => { chosen = b.dataset.o; sound.ui('quill', 0.7); mark(); hear(b); };
  list.onclick = (e) => { const b = e.target.closest('.origin'); if (b) pick(b); };
  list.onkeydown = (e) => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    if (!step) return;
    e.preventDefault();
    const i = buttons.indexOf(document.activeElement), b = buttons[(i + step + buttons.length) % buttons.length];
    b.focus(); pick(b);
  };
  input.value = name;
  mark(); markVoice();
  el.hidden = false; opening.classList.add('choosing');
  (name ? buttons.find((b) => b.tabIndex === 0) : input).focus();
  return new Promise((resolve) => {
    const done = () => {
      if (!chosen) return;
      el.hidden = true; opening.classList.remove('choosing');
      sound.ui('page', 0.8);
      resolve({ name: input.value.trim().slice(0, 20), origin: chosen, voice });
    };
    go.onclick = done;
    input.onkeydown = (e) => { if (e.key === 'Enter') { if (chosen) done(); else buttons[0].focus(); } };
  });
}
