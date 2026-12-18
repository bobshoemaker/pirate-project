/** Voyage review uses the same partially spent lots and compatible shot as the guns. */
import { AMMO_SUPPLIES, ITEMS, ammoLeft, canPack, entryId, entryLeft, equipmentIds, iconFor, weight } from '../sim/inventory.js';
import { allowedAmmo, CLASSES } from '../ships.js';
import { AMMO } from '../damage.js';
import { EXIT_TIME } from '../sim/voyage.js';
import { SIZES, SITE_KINDS } from '../sim/maps.js';
import { CONDITION_ICONS, REVIEW_ICONS } from './pixicons.js';

// Compare standing forces and potential loot across the current voyage roster.
// Use the midpoint of each site's budget and a typical unscaled merchant hold
// (180–520 in Voyage.spawnNpc). Random escorts and convoy rewards stay hidden.
const rating = (value, medium, high) => value >= high ? 'High' : value >= medium ? 'Medium' : 'Low';

/**
 * Who else sails a voyage, for the captain choosing it. sea: the sitting they would join, as the server tells it
 * (server.js voyageList: { shared, pool, party, captains, room, mates }); { shared: false } for a guest, who sails
 * alone; null offline, with no server. mates: the names of the captain's party out on this sea, whom they would join.
 */
export function company(m, sea) {
  if (!sea?.shared) return { players: 'Solo', line: sea === null ? 'Solo: no other captains on this voyage.'
    : 'Solo, as a guest. Log in to an account (in the menu) to sail with other captains.' };
  const mates = sea.mates || [];
  if (mates.length) {
    const names = mates.length === 1 ? mates[0] : mates.length === 2 ? `${mates[0]} and ${mates[1]}` : `${mates[0]} and ${mates.length - 1} more`;
    return {
      players: `With ${names}`,
      line: `${names} from your party ${mates.length === 1 ? 'is' : 'are'} out here: you join that voyage. Other captains there can attack you; your party can't.`,
    };
  }
  const room = sea.room || SIZES[m.size].captains, n = sea.captains || 0;
  const who = sea.pool === 'beginner' ? 'beginners' : 'captains';
  return {
    players: n ? `${n} of ${room} ${who}` : `Up to ${room} ${who}`,      // out now, of the most it holds
    line: (sea.pool === 'beginner'
      ? 'Shared with other captains in beginner boats. They can attack you and search your wreck, and you theirs.'
      : 'Shared with other captains. They can attack you and search your wreck, and you theirs.')
      + (sea.party ? ' Your party joins you if they set sail for this sea soon after.' : ''),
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

// The review is laid out so that nothing in it moves when the loadout changes under it (shot packed from the
// stash, a fitting swapped): every section is always there, and a line with nothing to say keeps its room.
const SHARE = { Low: 34, Medium: 67, High: 100 };
const gauge = (share, label) => `<span class="bar thin" role="img" aria-label="${label}"><i style="width:${Math.max(0, Math.min(100, share))}%"></i></span>`;
const picture = (id) => `<img src="assets/inventory/${iconFor(id)}.png" alt="">`;

export function departureReview(m, profile, esc, info = voyageDetails(m)) {
  const { ship, fleet, voyages, sides } = profile;
  const { rounds, empty, pack, cargo, gear, cells } = manifestFor(profile);
  const fact = (icon, label, value, share) => `<div><dt>${CONDITION_ICONS[icon]}${label}</dt><dd><strong>${value}</strong>${share ? gauge(share, `${label}: ${value}`) : ''}</dd></div>`;
  const shot = rounds.map(({ kind, count }) => `<li class="dep-item${count ? '' : ' none'}">${picture(AMMO_SUPPLIES[kind][0])}<span>${esc(AMMO[kind].name)}</span><b>× ${count}</b></li>`).join('');
  const goods = [...cargo].map(([id, n]) => `<li class="dep-item">${picture(id)}<span>${esc(ITEMS[id].name)}</span><b>× ${n}</b></li>`).join('');
  const fitted = gear.map((id) => `<li class="dep-item">${picture(id)}<span>${esc(ITEMS[id].name)}</span></li>`).join('');
  const remedy = !pack ? '<button data-supplies>Buy ammo from Inez</button>'
    : pack.fits ? `<button data-pack>Pack ${esc(ITEMS[pack.item].name.toLowerCase())} × ${pack.left} from stash</button>`
      : '<span>Make room in Cargo from your loadout.</span>';
  const faction = sides?.faction === 'crown' ? 'crown' : sides?.faction === 'pirate' ? 'pirate' : 'none';
  const row = (icon, label, share, value) => `<div class="dep-gauge">${CONDITION_ICONS[icon]}<span>${label}</span>${gauge(share, `${label} ${value}`)}<b>${value}</b></div>`;
  return `<header class="dep-head">
      <div class="dep-chart" data-chart aria-hidden="true"></div>
      <div class="dep-title">
        <small>Voyage to</small>
        <h2 tabindex="-1">${esc(m.name)}</h2>
        <dl class="dep-facts">
          ${fact('guns', 'Enemy presence', info.enemies, SHARE[info.enemies])}
          ${fact('weight', 'Loot value', info.loot, SHARE[info.loot])}
          ${fact('trim', 'Time limit', info.duration)}
          ${fact('crew', 'Players', `<span class="players">${esc(info.players)}</span>`)}
        </dl>
      </div>
      <button data-change>‹ Change map</button>
    </header>
    <div class="dep-body">
      <section class="dep-ship" aria-label="Ship">
        <div class="dep-stage" data-stage></div>
        <h3>${esc(CLASSES[ship.cls].name)}${fleet?.activeId ? ` <small>${esc(fleet.activeId)}</small>` : ''}</h3>
        ${row('hull', 'Hull', ship.hull, Math.ceil(ship.hull) + '%')}
        ${row('crew', 'Crew', ship.crew / ship.crewMax * 100, ship.crew + '/' + ship.crewMax)}
        ${row('weight', 'Hold', cells / ship.holdMax * 100, cells + '/' + ship.holdMax + ' cells')}
      </section>
      <div class="dep-lists">
        <section>
          <h3>Usable shot</h3>
          <ul>${shot}</ul>
          <p class="dep-status${empty ? ' warning' : ''}">${empty ? `<span>No compatible shot aboard. Your broadside cannot fire.</span> ${remedy}` : `${REVIEW_ICONS.ready}<span>Shot aboard for your guns.</span>`}</p>
        </section>
        <section>
          <h3>Cargo at risk</h3>
          <ul class="dep-cargo">${goods || '<li class="dep-empty">Empty</li>'}</ul>
        </section>
        <section>
          <h3>Fitted gear</h3>
          <ul>${fitted}</ul>
        </section>
        <section>
          <h3>Side</h3>
          <p class="dep-side">${REVIEW_ICONS[faction]}<span>${sideLine(sides, esc)}</span></p>
        </section>
      </div>
    </div>
    ${sides?.hunters ? `<div class="warning">${esc(sides.tier)}: the Crown will send ${sides.hunters === 1 ? 'a warship' : `a squadron of ${sides.hunters}`} after you a few minutes in${sides.bounty ? `, and ${sides.bounty} gold is on your head for any captain who sinks you` : ''}.</div>` : ''}
    ${voyages?.made ? `<details><summary>Voyage record</summary>${voyages.escaped} escapes in ${voyages.made} voyages · Best haul ${voyages.best.toLocaleString('en')} gold</details>` : ''}
    <div class="dep-foot">
      <div class="dep-rules">
        <p>${REVIEW_ICONS.exit}<span><strong>Extract</strong> · Find an open exit on the chart (M) and stay inside its ring for ${EXIT_TIME} seconds.</span></p>
        <p class="company">${CONDITION_ICONS.crew}<span>${esc(info.line)}</span></p>
        <p class="risk">${REVIEW_ICONS.wreck}<span>Sink or run out of time and you lose this ship, its gear and cargo. Your stash and other ships stay safe.</span></p>
      </div>
      <footer><button data-loadout>Back to loadout</button><button data-sail>Set Sail${empty ? ' without ammo' : ''}</button></footer>
    </div>`;
}
