# PC-008: Sides, standing and notoriety

**Status:** built, December 18, 2026, on `claude/sides-notoriety` (rules in `src/sim/sides.js`, the Tally in
`server/tally.js`). The owner answered every open question (see "Decisions" at the end). Where the build differs
from the plan below, the section says so under **As built**.
Nothing here is built yet. All numbers are starting guesses for playtesting.

## Why

The captain's name in the top bar has an alignment badge next to it ("Unaligned"). Nothing in the game today changes
it, and nothing reads it:

- **You can't choose a side.** You join the Crown or the Brethren at a port (`src/sim/world.js:820`), but voyages
  have no ports, and the home sea is closed (`world.js:1245`, `freeRoam`).
- **Sinking ships earns no standing.** Standing and bounties go only to Crown or pirate captains (`world.js:1806`),
  and every captain is Unaligned. A check that sank all 25 NPC ships on a Strait voyage left the captain
  Unaligned, with 0 standing on both sides.
- **Standing (`profile.standing`) is saved but never shown or used.**
- **There's a hidden truce.** A save that still says "pirate" from the old open Caribbean is never fired on by raider
  NPCs on a voyage (`src/sim/factions.js:38`). That's a real advantage nobody can see.

The badge looks as if it matters, so players will assume they're being tracked. This plan makes it mean something,
in a way that fits the extraction loop: prepare at home, take a risk at sea, keep what you bring back.

## Goals

1. Picking a side is a real loadout-like choice, with a clear benefit and a clear cost on every voyage.
2. What you do at sea moves your standing, and you can see why.
3. Notoriety is a risk you choose: crimes make your next voyages more dangerous and put a price on your head that
   other captains can claim.
4. It works for one captain now and for shared voyages later, without punishing innocent captains for someone
   else's crimes.
5. It keeps the rule from `docs/EXTRACTION_SYSTEMS.md`: gold you earn at sea is at risk until you get home.
6. Standing is something to be proud of: a public Tally of each side's top captains, and titles to earn.

## Step 0: Clean up (small, do first)

- When loading a save, reset `profile.faction` to `none` and `profile.standing` to zero (the game is in beta, so
  dropping old saved standing is fine). This removes the hidden truce.
- Until step 1 is in, hide the badge, or keep it and give it a tooltip saying sides come later. Hiding it is better.
- Tests: an old save with `faction: 'pirate'` loads as `none`. A raider NPC is hostile to every captain.

## Step 1: Choose a side in the cove

Two new people in the walkable cove, next to the traders:

- **The Crown's agent** offers a letter of marque. The letter of marque you can find aboard warships
  (`letter_marque`, `src/sim/rares.js:65`) could be turned in here instead of paying.
- **The Brethren's quartermaster** has you sign the Articles.

Choosing a side costs 300 gold, or the letter (decided; the amount can be tuned in playtests). Changing sides later costs the fee again and resets
your standing with the side you leave. You can also go back to Unaligned for free.

What each side means on a voyage. The voyage garrison, its navy, escorts and forts stand for the Crown (decided).

| | Crown privateer | Brethren | Unaligned (as today) |
|---|---|---|---|
| Navy, escorts, forts | Hold fire | Fire on sight | Fire on sight |
| Raider NPCs | Fire on sight | Hold fire; sometimes join your fight against the navy | Fire on sight |
| Merchants | Attacking one makes you an **outlaw** for the rest of the voyage: you're treated as a pirate and gain notoriety | Fair game | Fair game |
| Forts and towns | Attacking one makes you an outlaw | Fair game | Fair game |
| Paid for | A warrant item for each raider sunk (see step 3) | The fences in the cove pay more for plunder (guess: +10%) | Nothing extra |

Neither side should beat the others outright. The Crown is safer, but cuts you off from merchants, forts and towns,
which hold the richest loot. The Brethren are free to hunt, but the navy is always after them. Unaligned has every
target and no friends.

How the player sees it:
- The departure screen says in one line what your side means on this voyage ("The navy and forts won't fire on
  you. Attacking merchants makes you an outlaw").
- The first time you become an outlaw, a notice says so and why.

Code: the rules go in `src/sim/factions.js` and `src/sim/voyage.js`. Voyages already give NPCs `trade`, `garrison`
and `pirate` (`voyage.js:372`). `hostile()` and the fort rules need a Crown captain to count as a friend of
`garrison` unless they're an outlaw. The old outlaw rules (`world.js:1155`, `:1668`) move over, with "for the rest of
the voyage" replacing the 5-minute timer.

## Step 2: Earn standing at sea

Every voyage moves your standing with both sides. Guesses:

| Deed | Crown | Brethren |
|---|---:|---:|
| Sink or take a raider | +4 | −2 |
| Sink or take a merchant | −3 | +3 |
| Sink a navy ship or an escort | −5 | +4 |
| Take a fort, or raid a town | −6 | +5 |
| Sink a wanted captain (step 3) | +6 | 0 |

- **Standing counts right away (decided).** It changes the moment of the deed and stays even if you're sunk
  afterward. Standing isn't gold: what it unlocks still has to be bought with gold you've brought home, so the
  safe-or-exposed line still holds. Watch in playtests whether a captain can trade a sinking for standing on
  purpose (do a deed, then lose a cheap boat); if so, add a small standing loss on sinking.
- **Standing unlocks things with your side's person in the cove,** the way trader reputation does
  (`src/sim/traders.js`): tiers of stock (side-only equipment or mods), a better fence rate, a cheaper pardon.
  Don't add an unlock without something real to buy.
- **How it's shown:**
  - Hovering the badge shows your side and two thin gauges, Crown and Brethren (the usual gold-rim gauge with the
    red fill, per CLAUDE.md).
  - The after-voyage summary lists each change ("+3 Brethren: took the *Mary Rose*").
  - The notice log gets a line for each.

## Step 3: Notoriety

Notoriety (0–100) is how much the Crown wants you dead. It's separate from Brethren standing: you can be well liked
by the pirates and not yet hunted.

**As built: one point a voyage** (owner, December 18: "notoriety should be very hard to gain and should be
accumulated over many games", and then that the first build's ways of losing it were too complicated and its fastest
Most Wanted, 25 voyages, too quick). The rules below this box were the first plan; these replace them.

- **+1** for each voyage she gets home from with a crime on it: a merchantman, a navy ship or the treasure ship sunk
  or carried, a town or a fort raided. One crime or ten, it is one point.
- **−3** when another captain sinks her and claims her bounty. Nothing else takes it away: sunk by anyone else, that
  voyage's crimes are simply never reported, and a quiet voyage changes nothing.
- A pardon from the Crown's agent buys it down: 25 gold a point, up to half off with Crown standing.
- Noticed at 10, Wanted at 40, Most Wanted at 100, which is also the most there is.

How long it takes, simulated (about 30 minutes a voyage with time at home; escaping 75%, 65%, 55% and 45% of
voyages at each level):

| Play | Noticed (10) | Wanted (40) | Most Wanted (100) |
|---|---|---|---|
| A crime every voyage, never sunk (the floor) | 10 voyages, ≈5 h | 40, ≈20 h | 100, ≈50 h |
| A crime every voyage, sunk as above | ≈13, ≈6 h | ≈59, ≈30 h | ≈200, ≈100 h |
| The same, often sunk by other captains (claims) | ≈13 | ≈59 | ≈260 to 420 |
| A crime on 60% of voyages | ≈22 | ≈99 | ≈280 |

A claim must stay small: at −10 a wanted captain who is often sunk by other captains never reaches Most Wanted.

**The first plan.** It went up at once, when the crime was witnessed: attacking merchants, the navy, forts or towns,
or Crown captains. A Crown privateer only gains it as an outlaw.

**How it falls.**
- **Being sunk:** your notoriety halves.
- **Being sunk by a captain:** they claim your bounty, and your notoriety drops to a quarter.
- **A quiet voyage:** −10 for each voyage you get home from without a crime.
- **A pardon:** the Crown's agent sells one (guess: 10 gold per point, cheaper with Crown standing).

| Notoriety | Name | What the Crown does |
|---|---|---|
| 0–24 | (none) | Nothing |
| 25–49 | Noticed | One hunter (a brig) |
| 50–74 | Wanted | A hunter squadron (a frigate and a brig); a bounty on you |
| 75–100 | Most wanted | A heavy squadron (a galleon or frigate and two escorts); a large bounty |

### Hunters, not more patrols

The response follows the wanted captain. Other captains' voyages aren't changed.

- **A new AI role, `hunter`,** is a navy ship with a quarry: one captain's id. It spawns from the chart edge
  nearest the quarry, a few minutes into the voyage (guess: 3 minutes), or soon after the quarry crosses a
  threshold mid-voyage.
- **A warning first.** Before it arrives, the quarry gets a notice: "A Crown squadron has been sent after you, from
  the west."
- **Hunters work from reports, not from seeing you.** They sail to where the quarry was last reported, updated
  about once a minute. A quarry who changes course, hides in the mist or uses smoke can slip away.
- **They chase their quarry first.** They still fire on anyone who fires on them, like any navy ship
  (`src/sim/ai.js` aggro), and they fire on Brethren captains as they come across them.
- **When their quarry is gone,** because they got out or were sunk, the hunters become ordinary patrols and leave
  the map.
- **The heavier hunters carry better loot** (navy crates, a chance of the letter of marque), so a strong captain can
  take one down for its loot.

### The bounty: a warrant you must bring home

**As built:** the bounty is paid as **coin in the hold** of the captain who sank her (`payBounty` in
`src/sim/voyage.js`; what does not fit floats in a crate beside her), not as a warrant item. It is just as much at
risk until she gets home, and needs no new item art. The bounty is fixed by tier: 300 gold for Wanted, 600 for Most
Wanted, none for Noticed. Crown privateers get it all, Unaligned captains half, Brethren nothing (they still knock
3 off her notoriety). A Crown privateer who sinks a raider gets 40 gold the same way.

- **A wanted captain carries a bounty** that grows with their notoriety (guess: 4 × notoriety gold, so 200–400 for
  Wanted).
- **Whoever sinks them gets a Crown warrant** in their hold: a 1×1 item worth the bounty, paid out by the Crown's
  agent at home. It's an item, not gold, so it's lost if you're sunk on the way home. It then floats in the crates
  for someone else to bring in. The current at-sea gold bounty (`world.js:1809`, flagged in
  `docs/EXTRACTION_SYSTEMS.md`) is replaced by warrants too, including the small ones for raiders.
- **Who can cash it.** Crown privateers get the full bounty, Unaligned captains get half, and Brethren captains
  can't cash one at all.
- **Stopping bounty farming.** Sinking a captain clears most of their notoriety, so the bounty can only be claimed
  once. It only rebuilds through new crimes, which cost the wanted captain real risk. Also, one hunter can claim the
  same wanted captain at most once per real-time day. Once shared voyages exist, also: no warrant between captains
  who queued together (see step 4 for why this one exception is suggested).

### Who can see it

- **At sea:** a wanted captain's ship gets a round red status icon (`src/client/status.js`) with a sober picture:
  a sealed warrant. Their ship card says "Wanted · 300 bounty".
- **The top bar:** hovering the badge shows a notoriety gauge under the standing gauges.
- **Before leaving** (`src/client/departure.js`): your notoriety and the hunters it will bring, shown next to the
  voyage's danger. Once voyages are shared, also any wanted captains already in the open sitting, with their
  bounties.
- **The notice log:** hunters sent, a bounty set, a bounty claimed.

## Step 4: Shared voyages

Voyage maps take 4 to 8 captains (`src/sim/maps.js:41`), and `Voyage.joinable()` is there, but the server gives
every departure its own fresh sitting (`server/server.js:134`). So voyages are effectively one captain each today.
When sittings are shared again (reuse an open, joinable sitting in `voyageFor`):

- **Hunters still follow one quarry each.** Each sitting has a cap (guess: at most 3 squadrons, 6 ships); the most
  notorious captains get theirs first.
- **No matchmaking by notoriety.** Wanted captains should meet ordinary ones; the departure screen shows who's in
  the sitting, so players can choose to avoid them or go hunting.
- **Captains in the same fight:** the bounty goes to whoever dealt the sinking blow (`lastHit`), as with NPCs now.
- **A captain who disconnects** (their ship is held by its crew, `src/sim/host.js`) still counts as the quarry.
- **Captains who queue together are treated separately (decided).** Queuing together is new: today there is no way
  to set out with a friend. Once there is, nothing is shared or pooled:
  - Each captain's standing and notoriety change only for their own deeds.
  - Hunters are sent after each wanted captain separately. A friend sailing alongside is not their quarry, but
    like anyone else they're fired on if they fire on the hunters.
  - Protection follows each captain's own side. A Crown privateer and a Brethren captain can sail together: the
    navy holds fire on the first and fires on the second. If the privateer fires on the navy to help, the
    privateer becomes an outlaw.
  - Shots between them do harm as usual.
- **The one suggested exception is the warrant.** Without it, two friends could launder gold: one runs up a bounty
  in a free beginner boat, the other sinks them, cashes the warrant and picks up their plunder. The suggestion is
  that a captain who queued with a wanted captain gets no warrant for sinking them. Targeting and protection stay
  independent. This needs the owner's yes; see the open questions.

## Step 5: The Tally and titles

A public record of the captains of each side, and titles to earn with standing.

### The Tally

Three lists, each showing the top 20 and, below them, your own place if you're further down:

- **The Crown's roll:** captains sworn to the Crown, ranked by Crown standing.
- **The Brethren's roll:** captains who signed the Articles, ranked by Brethren standing.
- **The Crown's wanted list:** the most notorious captains right now, with their bounties. This one changes from
  hour to hour, and Unaligned captains can be on it.

Each line shows the captain's name, chosen title, rank and standing. Nothing else about the captain is shown.

Who appears:
- **Only captains sworn to a side are on its roll.** Unaligned captains earn standing but aren't ranked. Changing
  sides takes you off the old roll, since your standing with that side resets (decision 4).
- **Only captains with an account** (`server/accounts.js`), and only for play on the server. Guests have
  throwaway names, and offline play isn't checked by the server.
- **No captain who has used a debug order** (spawning ships and the like) is ranked. Mark the profile the first time
  one is used. Debug orders are on by default on the server (`server/server.js:111`, `NO_DEBUG`), so the public
  server should also run with `NO_DEBUG=1` before the Tally opens.

Where to see it:
- **In the cove:** a notice board between the Crown's agent and the Brethren's quartermaster shows both rolls and
  the wanted posters. It's one click away, not on the main screen.
- **On the web:** a public `/tally` page beside the home page (`home/`). The server works the lists out from the
  saved profiles once a minute and serves them as JSON for the page.

Seasons: if the rolls rank all-time standing, the first captains to play stay at the top forever. Suggestion:
**rank standing earned this season** (guess: four weeks), while titles go by lifetime standing. At each season's
end, the top captain of each roll gets that season's crowning title to keep. This is an open question below.

### Titles

Titles come from standing with the side you're sworn to. Each new one gets a notice. You choose which of yours to
show; it appears after your name in the top bar, on your ship card at sea and on the Tally.

| Standing | Crown | Brethren |
|---:|---|---|
| On joining | Privateer | Sea Rover |
| 50 | Commissioned Captain | Buccaneer |
| 150 | Commodore | Sea Wolf |
| 300 | Scourge of the Brethren | Terror of the Main |
| Top of a season's roll | Admiral of the Privateers | Captain of the Coast |

- **Pace (a guess to check):** a voyage of steady fighting earns 15–30 standing, so Buccaneer takes 2–3 voyages,
  Sea Wolf about 7 and Terror of the Main about 15.
- **Most Wanted** is shown automatically next to the chosen title while notoriety is 100, and can't be
  hidden.
- **Changing sides:** the old side's titles can no longer be shown, though season titles are kept. The new side's
  titles start again from Privateer or Sea Rover.
- **Ledger:** progress to the next title is a thin gauge in the ledger, like the others: "38 more Crown standing to
  Commodore".

### Things to settle before it's public

- **Names:** captains name themselves, and the Tally puts those names on a public web page. It needs a simple word
  filter for names, and a way for the owner to hide a captain from the Tally.
- **Farming:** standing counts right away (decision 3), so a captain could earn it and then lose a cheap boat on
  purpose to keep it. On a public ranking that matters more. If playtests show it, add a small standing loss on
  being sunk.
- **Alt accounts:** one person with two accounts could feed one from the other, through warrants or by sinking.
  The warrant rules above limit this. Watch the top of each roll after launch.

## Tests (sim, `tests/`)

- Old saves load Unaligned; raiders are hostile to every captain.
- Each side's hostility table, on a voyage, both ways (NPC to captain, fort to captain).
- A Crown privateer who fires on a merchant becomes an outlaw until the voyage ends, and the navy and forts then
  fire on them.
- Standing changes at the moment of the deed and stays if the captain is sunk afterward.
- Notoriety rises with each crime, falls by half on sinking, to a quarter when claimed, and by 10 per quiet voyage.
- The right number of hunters for each notoriety level spawn at the right time, chase their quarry, and stand down
  when it's gone.
- A warrant goes into the hold of the captain who sank a wanted one, is paid only at home, is lost and floats up
  if they're sunk, and can't be claimed twice in a day.
- The hunter cap holds with several wanted captains in one sitting.
- Two captains who queued together: each one's standing, notoriety, hunters and protection follow only their own
  side and deeds.
- The Tally ranks only sworn captains with accounts, leaves out anyone who used a debug order, and takes a captain
  off a roll when they change sides. Its JSON holds names, titles, ranks and standing only.
- Titles unlock at their standing, can't be shown after leaving that side, and Most Wanted shows at 100 notoriety.

## Playtest: what to watch

- **Does each side get picked?** Over 10 captains, none should be picked by almost everyone. Crown, Brethren and
  Unaligned should each win on at least one map.
- **Is notoriety a choice?** Captains should get to Wanted and then decide whether to pay a pardon or ride it out.
  It shouldn't feel unavoidable.
- **Can hunters be beaten?** Run 5 Wanted voyages: about half should end in escape, and slipping away should be a
  real option.
- **Is the bounty worth it?** Compare bounty gold per minute with ordinary plunder. It should be good but not better
  than the plunder.

## Decisions (owner, December 17, 2026)

1. **The voyage navy, escorts and forts stand for the Crown.** Crown privateers are safe from them unless they
   turn outlaw.
2. **Only the Crown keeps a wanted list for now.** A Brethren list for notorious privateers can come later.
3. **Standing counts right away,** not on getting home.
4. **Joining a side costs 300 gold or a letter of marque.** Changing sides costs it again and resets standing with
   the side you leave; going back to Unaligned is free.

5. **Captains who queue together are treated separately (December 18):** standing applies to each of them
   alone, and targeting and protection are independent.
6. **There will be a public Tally** of the top captains of each side, and titles unlocked by side and standing
   (December 18). See step 5.

7. **Notoriety is the work of many voyages (December 18):** one point for each voyage home with a crime, three off
   when a bounty is claimed, Most Wanted at 100. See step 3, **As built**.
8. **The open questions, accepted as suggested (December 18):** no bounty for sinking a captain one queued with
   (checked on `voyage.party`, which nothing sets yet, since queuing together isn't built); the rolls rank this
   season's standing, seasons of four weeks; and a captain can keep their name off the public web page and still
   appear on the board in the cove.

## Not in this plan

- Port control and the closed Caribbean's port-ownership rules (`portOwner`, `shiftPort`): they stay unused.
- Building the way to queue together with friends; this plan only says how its captains are treated. Guilds.
- New maps or new NPC ship types beyond the hunter role.
