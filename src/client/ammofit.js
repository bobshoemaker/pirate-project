import { allowedAmmo, baseOf, BATTERY, CLASSES, UPGRADES } from '../ships.js';
import { AMMO_SUPPLIES, entryId } from '../sim/inventory.js';

const roles = {
  round: 'Hull damage', chain: 'Sail damage', grape: 'Crew damage',
  swivel: 'Close-range crew damage', bomb: 'Long-range blast damage',
};

/** Show all compatible weapon families, marking only usable matches on the active ship. */
export function ammoFit(itemId, loadout) {
  const id = entryId(itemId);
  const kind = Object.keys(AMMO_SUPPLIES).find(k => AMMO_SUPPLIES[k].includes(id));
  if (!kind) return null;

  const hull = CLASSES[loadout?.cls];
  const has = key => !!(hull?.traits?.[key] || loadout?.upgrades?.some(up => UPGRADES[up]?.mods[key]));
  const dedicated = { swivel: 'swivels', bomb: 'mortar' }[kind];
  if (dedicated) return { role: roles[kind], weapons: [{ name: UPGRADES[dedicated].name, equipped: has(dedicated) }] };

  // Only base batteries are enumerable. Grades and parts keep the same ammunition.
  const battery = loadout?.battery ?? hull?.battery;
  const weapons = Object.keys(BATTERY).filter(key => allowedAmmo(key).includes(kind))
    .map(key => ({ name: BATTERY[key].name, equipped: key === baseOf(battery) }));

  // Chase guns share the broadside's selected shot, never an independent ammo selector.
  const compatible = !!battery && allowedAmmo(battery).includes(kind);
  weapons.push({
    name: UPGRADES.chasers.name,
    equipped: has('chasers') && compatible,
    note: compatible ? 'Uses broadside ammo' : 'Needs a compatible broadside',
  });
  return { role: roles[kind], weapons };
}
