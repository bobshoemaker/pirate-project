/** Voyage review uses the same partially spent lots and compatible shot as the guns. */
import { AMMO_SUPPLIES, ITEMS, ammoLeft, canPack, entryId, entryLeft, equipmentIds, weight } from '../sim/inventory.js';
import { allowedAmmo, CLASSES } from '../ships.js';
import { AMMO } from '../damage.js';
import { EXIT_TIME } from '../sim/voyage.js';
import { SIZES, SITE_KINDS } from '../sim/maps.js';

// Compare standing forces and potential loot across the current voyage roster.
// Use the midpoint of each site's budget and a typical unscaled merchant hold
// (180–520 in Voyage.spawnNpc). Random escorts and convoy rewards stay hidden.
const rating = (value, medium, high) => value >= high ? 'High' : value >= medium ? 'Medium' : 'Low';

/**
 * Who else sails a voyage, for the captain choosing it. sea: the sitting they would join, as the server tells it
 * (server.js voyageList: { shared, pool, captains, room }); { shared: false } for a guest, who sails alone; null
 * offline, with no server.
 */
export function company(m, sea) {
  if (!sea?.shared) return { players: 'Solo', line: sea === null ? 'Solo: no other captains on this voyage.'
    : 'Solo, as a guest. Log in to an account (in the menu) to sail with other captains.' };
  const room = sea.room || SIZES[m.size].captains, n = sea.captains || 0;
  const who = sea.pool === 'beginner' ? 'beginners' : 'captains';
  return {
    players: n ? `${n} ${n === 1 ? who.slice(0, -1) : who} out now · up to ${room}` : `Up to ${room} ${who}`,
    line: sea.pool === 'beginner'
      ? 'Shared with other captains in beginner boats. They can attack you and search your wreck, and you theirs.'
      : 'Shared with other captains. They can attack you and search your wreck, and you theirs.',
  };
}

export function voyageDetails(m, minutes, sea = null) {
  const { raiders, patrols, traders } = m.traffic;
  const stores = m.sites.reduce((sum, { kind }) => {
    const [min, max] = SITE_KINDS[kind].loot;
    return sum + (min + max) / 2;
  }, 0);
  return {
    enemies: rating(raiders + patrols, 7, 10),
    loot: rating(stores + traders * 350, 8500, 12000),
    duration: `${minutes || SIZES[m.size].minutes} min`,
    ...company(m, sea),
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

/** Her side on this voyage, in a line: what will fire on her and what lets her be (src/sim/sides.js). */
function sideLine(sd, esc) {
  if (!sd || sd.faction === 'none') return 'Unaligned · every ship is against you';
  const t = sd.title ? ` (${esc(sd.title)})` : '';
  return sd.faction === 'crown' ? `Crown privateer${t} · the navy and forts hold fire unless you attack a merchantman, the navy, a fort or a town`
    : `Brethren${t} · raiders hold fire; the navy and forts fire on sight`;
}

export function departureReview(m, profile, esc, info = voyageDetails(m)) {
  const { ship, fleet, voyages } = profile;
  const { rounds, empty, pack, cargo, gear, cells } = manifestFor(profile);
  const ammo = rounds.map(({ kind, count }) => esc(AMMO[kind].name) + ' × ' + count).join(' · ');
  const goods = [...cargo].map(([id, n]) => esc(ITEMS[id].name) + ' × ' + n).join(', ');
  const remedy = !pack ? '<button data-supplies>Buy ammo from Inez</button>'
    : pack.fits ? `<button data-pack>Pack ${esc(ITEMS[pack.item].name.toLowerCase())} × ${pack.left} from stash</button>`
      : 'Make room in Cargo from your loadout.';
  return `<button data-change>‹ Change map</button><h2 tabindex="-1">${esc(m.name)}</h2>
    <p><span class="players">${esc(info.players)}</span> · ${info.duration} · Enemy presence <strong>${info.enemies}</strong> · Loot value <strong>${info.loot}</strong></p>
    <dl>
      <dt>Ship</dt><dd>${esc(CLASSES[ship.cls].name)}${fleet?.activeId ? ' · ' + esc(fleet.activeId) : ''} · Hull ${Math.ceil(ship.hull)}% · Crew ${ship.crew}/${ship.crewMax}</dd>
      <dt>Usable shot</dt><dd>${ammo}</dd>
      <dt>Cargo at risk</dt><dd>${cells}/${ship.holdMax} cells · ${goods || 'Empty'}</dd>
      <dt>Fitted gear</dt><dd>${gear.map((id) => esc(ITEMS[id].name)).join(', ')}</dd>
      <dt>Side</dt><dd>${sideLine(profile.sides, esc)}</dd>
    </dl>
    ${profile.sides?.hunters ? `<div class="warning">${esc(profile.sides.tier)}: the Crown will send ${profile.sides.hunters === 1 ? 'a warship' : `a squadron of ${profile.sides.hunters}`} after you a few minutes in${profile.sides.bounty ? `, and ${profile.sides.bounty} gold is on your head for any captain who sinks you` : ''}.</div>` : ''}
    ${empty ? `<div class="warning">No compatible shot aboard. Your broadside cannot fire. ${remedy}</div>` : ''}
    <p><strong>Extract</strong> · Find an open exit on the chart (M) and stay inside its ring for ${EXIT_TIME} seconds.</p>
    <p class="company">${esc(info.line)}</p>
    <p class="risk">Sink or run out of time and you lose this ship, its gear and cargo. Your stash and other ships stay safe.</p>
    ${voyages?.made ? `<details><summary>Voyage record</summary>${voyages.escaped} escapes in ${voyages.made} voyages · Best haul ${voyages.best.toLocaleString('en')} gold</details>` : ''}
    <footer><button data-loadout>Back to loadout</button><button data-sail>Set Sail${empty ? ' without ammo' : ''}</button></footer>`;
}
