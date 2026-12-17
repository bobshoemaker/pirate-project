/** Voyage review uses the same partially spent lots and compatible shot as the guns. */
import { AMMO_SUPPLIES, ITEMS, ammoLeft, canPack, entryId, entryLeft, equipmentIds, weight } from '../sim/inventory.js';
import { allowedAmmo, CLASSES } from '../ships.js';
import { AMMO } from '../damage.js';
import { EXIT_TIME } from '../sim/voyage.js';
import { SIZES, SITE_KINDS } from '../sim/maps.js';

// Private voyages start fresh. Counts describe the map's standing forces,
// before random escorts, reinforcements or the treasure convoy arrive.
export function voyageDetails(m, minutes) {
  const { raiders, patrols, traders } = m.traffic;
  const sites = m.sites.filter(({ kind }) => SITE_KINDS[kind].loot[1] > 0);
  const bounds = [0, 1].map(i => sites.reduce((sum, { kind }) => sum + SITE_KINDS[kind].loot[i], 0));
  return {
    enemies: `${raiders} pirates · ${patrols} patrols`,
    enemiesHint: 'Extra escorts may appear',
    duration: `${minutes || SIZES[m.size].minutes} min`,
    loot: `${sites.length} sites · ${traders} traders`,
    shore: bounds.map(n => n.toLocaleString('en-US')).join('–') + ' gold ashore',
    players: '1 · Solo',
  };
}

export function manifestFor({ ship, inventory: inv }) {
  const types = allowedAmmo(ship.loadout.battery);
  const rounds = types.map((kind) => ({ kind, count: ammoLeft(inv, kind) }));
  const empty = rounds.every((r) => !r.count);
  const compatible = types.flatMap((kind) => AMMO_SUPPLIES[kind]);
  const stash = inv.layout.stash;
  const index = stash.findIndex((lot) => compatible.includes(entryId(lot)) && entryLeft(lot) > 0);
  const item = entryId(stash[index]);
  const pack = index < 0 ? null : {
    item, index, left: entryLeft(stash[index]),
    fits: canPack({ ...inv.cargo, [item]: (inv.cargo[item] || 0) + 1 }, ship.holdMax - ship.cargo, ship),
  };
  const cargo = new Map();
  for (const lot of inv.layout.cargo) {
    if (!lot) continue;
    const id = entryId(lot);
    cargo.set(id, (cargo.get(id) || 0) + entryLeft(lot));
  }
  return { rounds, empty, pack, cargo, gear: equipmentIds(ship.loadout), cells: weight(inv.cargo) + ship.cargo };
}

export function departureReview(m, profile, esc, info = voyageDetails(m)) {
  const { ship, fleet, voyages } = profile;
  const { rounds, empty, pack, cargo, gear, cells } = manifestFor(profile);
  const ammo = rounds.map(({ kind, count }) => esc(AMMO[kind].name) + ' × ' + count).join(' · ');
  const forts = m.sites.filter((q) => !SITE_KINDS[q.kind].native && !SITE_KINDS[q.kind].settled).length;
  const settlements = m.sites.filter((q) => SITE_KINDS[q.kind].settled).length;
  const goods = [...cargo].map(([id, n]) => esc(ITEMS[id].name) + ' × ' + n).join(', ');
  const remedy = !pack ? '<button data-supplies>Buy ammo from Inez</button>'
    : pack.fits ? `<button data-pack>Pack ${esc(ITEMS[pack.item].name.toLowerCase())} × ${pack.left} from stash</button>`
      : 'Make room in Cargo from your loadout.';
  return `<button data-change>‹ Change map</button><h2 tabindex="-1">${esc(m.name)}</h2>
    <p>Solo · ${info.duration} · ${forts} strongholds · ${settlements} settlements${m.tribes?.settled ? ' · ' + m.tribes.settled + ' ' + (m.tribes.noun || 'Tribe').toLowerCase() + 's' : ''}</p>
    <p>${info.enemies} · ${info.shore}</p>
    <dl>
      <dt>Ship</dt><dd>${esc(CLASSES[ship.cls].name)}${fleet?.activeId ? ' · ' + esc(fleet.activeId) : ''} · Hull ${Math.ceil(ship.hull)}% · Crew ${ship.crew}/${ship.crewMax}</dd>
      <dt>Usable shot</dt><dd>${ammo}</dd>
      <dt>Cargo at risk</dt><dd>${cells}/${ship.holdMax} cells · ${goods || 'Empty'}</dd>
      <dt>Fitted gear</dt><dd>${gear.map((id) => esc(ITEMS[id].name)).join(', ')}</dd>
    </dl>
    ${empty ? `<div class="warning">No compatible shot aboard. Your broadside cannot fire. ${remedy}</div>` : ''}
    <p><strong>Extract</strong> · Find an open exit on the chart (M) and stay inside its ring for ${EXIT_TIME} seconds.</p>
    <p class="risk">Sink or run out of time and you lose this ship, its gear and cargo. Your stash and other ships stay safe.</p>
    ${voyages?.made ? `<details><summary>Voyage record</summary>${voyages.escaped} escapes in ${voyages.made} voyages · Best haul ${voyages.best.toLocaleString('en')} gold</details>` : ''}
    <footer><button data-loadout>Back to loadout</button><button data-sail>Set Sail${empty ? ' without ammo' : ''}</button></footer>`;
}
