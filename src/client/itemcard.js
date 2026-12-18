import { AMMO } from '../damage.js';
import { GRADES, SLOT_NAMES, WORK, allowedAmmo } from '../ships.js';
import { ITEMS, AMMO_SUPPLIES, cargoWeight, entryId, entryLeft, footprint, isGold } from '../sim/inventory.js';
import { RARES, RARE_FENCE, RARE_PLACES, RARITIES, rareRep } from '../sim/rares.js';
import { contractById, REP_GOLD, sellPrice } from '../sim/traders.js';
import { ammoFit } from './ammofit.js';
import { usePreview } from './usepreview.js';

const esc = value => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
const gold = n => n.toLocaleString('en', {maximumFractionDigits: 1}) + ' gold';
const rows = pairs => pairs.length ? '<dl class="item-facts">' + pairs.map(([label, value]) =>
  '<dt>' + esc(label) + '</dt><dd>' + esc(value) + '</dd>').join('') + '</dl>' : '';
const note = text => text ? '<p class="item-note">' + esc(text) + '</p>' : '';
const names = { supply: 'Supply', equipment: 'Equipment', battery: 'Broadside', part: 'Mod', consumable: 'Consumable', loot: 'Trade goods' };

function contractHint(profile, id) {
  const deed = isGold(id) ? 'escape_rich' : ITEMS[id].kind === 'part' ? 'mod' : null;
  if (!deed) return '';
  const matches = Object.values(profile.traders || {}).flatMap(t => t.active || []).some(a => {
    const c = contractById(a.id);
    return c?.deed === deed && a.have < c.n;
  });
  return matches ? note(deed === 'mod' ? 'Contract · Fit new kinds of work to equipment' : 'Contract · Escape with at least 400 gold aboard') : '';
}

function compatible({ role, weapons }) {
  const active = weapons.some(w => w.equipped);
  const list = weapons.map(w => '<li' + (w.equipped ? ' class="matched"' : '') + '>' +
    (w.equipped ? '<span aria-hidden="true">✓ </span>' : '') + esc(w.name) +
    (w.equipped ? '<span class="item-sr"> equipped</span>' : '') + '</li>').join('');
  return '<div class="item-role">' + esc(role) + '</div><div class="ammo-title">Compatible weapons</div>' +
    '<ul class="ammo-matches">' + list + '</ul>' +
    weapons.filter(w => w.note).map(w => '<small>' + esc(w.name + ' · ' + w.note) + '</small>').join('') +
    (active ? '' : note('No compatible weapon equipped'));
}

/** The same lot, fit and value in the shop, at sea and in storage. */
export function itemCard(entry, profile, { expanded = false, stock = false, fit = '', part = '', grade = '', showBlock = true } = {}) {
  const id = entryId(entry), d = ITEMS[id];
  if (!d) return '';
  const [w,h] = footprint(entry), n = entryLeft(entry);
  const rare = RARES[id], unknown = rare && !profile.rares?.known?.[id];
  const coins = isGold(id), loot = d.kind === 'loot', loadout = profile.ship?.loadout;
  const ammo = ammoFit(id, loadout);
  const use = d.kind === 'consumable' ? usePreview(id, profile.ship, profile.inside) : null;
  const kind = coins ? 'Coins' : rare ? RARITIES[d.rarity].name + ' find' : ammo ? 'Ammunition' : SLOT_NAMES[d.slot] || names[d.kind] || d.kind;
  const quantity = d.count ? ' · ' + n + (n < d.count && !coins ? '/' + d.count : '') + ' ' + d.unit : '';
  let body = '<small class="item-meta">' + esc(kind + ' · ' + w + ' × ' + h + quantity) + '</small>';
  if (d.grade) body += '<span class="pop-grade">' + grade + esc(GRADES[d.grade].name + ' · ' +
    (d.work.length ? d.work.map(key => WORK[key].name).join(', ') : 'No mods')) + '</span>';
  if (ammo) body += compatible(ammo);
  if (use) body += '<div class="item-role">' + esc(use.effect) + '</div>' + rows(use.rows) + (showBlock ? note(use.blocked) : '');
  if (d.kind === 'battery') body += '<div class="item-role">' + esc(allowedAmmo(id.slice(8)).map(k => AMMO[k].name).join(' · ')) + '</div>';
  if (d.kind === 'supply' && !ammo) body += '<p>' + esc(d.description) + '</p>';
  body += fit + part;
  const facts = [];
  if (stock) facts.push([d.count ? 'Buy full lot' : 'Buy', gold(d.price)]);
  if (coins) facts.push(['On extraction', gold(n)]);
  else if (loot) {
    const value = unknown ? Math.floor(d.price * RARE_FENCE) : sellPrice(id, profile.traders, undefined, profile.faction);
    facts.push([unknown ? 'Minimum value' : 'Trade value', gold(value)], ['Per cell', gold(value / (w*h))]);
    if (unknown) body += note('Unappraised · Show at the hideout');
    if (expanded && !unknown) {
      const rep = rare ? rareRep(id) : Math.floor(d.price / REP_GOLD);
      if (rep) facts.push(['Reputation at full sale', '+' + rep]);
      if (value > d.price) facts.push(['Tier bonus included', '+' + gold(value - d.price)]);
    }
    if (rare && expanded) facts.push(['Found in', RARE_PLACES[rare.from].name]);
  } else facts.push(['Resale', gold(Math.floor(sellPrice(id, profile.traders, undefined, profile.faction) * n / (d.count || 1)))]);
  facts.push(['Cargo weight', cargoWeight({[id]:1})]);
  body += rows(facts) + contractHint(profile, id);
  if (expanded && (ammo || use || fit || loot)) {
    const shot = AMMO[Object.keys(AMMO_SUPPLIES).find(k => AMMO_SUPPLIES[k].includes(id))];
    const stats = shot ? rows([
      ['Projectiles', shot.n], ['Base hull hit', shot.hull], ['Base sail hit', shot.rig],
      ['Armor ignored', Math.round(shot.pen * 100) + ' pts'],
    ]) : '';
    body += '<details class="item-lore"><summary>' + (shot ? 'Base stats & notes' : fit ? 'Base item notes' : 'Item notes') + '</summary>' + stats +
      '<p>' + esc(d.description) + '</p></details>';
  }
  return '<div class="item-readout">' + body + '</div>';
}
