# Pirate Extraction Sandbox — Initial Game Plan

**Status:** Initial design proposal, updated December 9, 2026.

**Confirmed follow-up:** raids are separate instances. Exploration initially means searching loot sources such as merchant ships, pirate ships, and wrecks; on-foot island exploration is deferred. Ships have class-specific equipment slots and cargo capacity. Inventory is accessible both at home and during raids; fitting and stash transfers happen at home. Hull repair and speed-boost consumables are part of the initial system.

 This document establishes the intended direction; it does not describe features as already implemented unless explicitly stated. Numbers are starting hypotheses for playtesting.

## 1. Vision

A 2D pirate extraction sandbox where the player prepares a ship and crew at a persistent hideout, ventures into dangerous waters, explores islands and wrecks, defeats AI ships, and escapes with treasure, supplies, equipment, and recruits. Every expedition asks: **how much more can I take before I should head home?**

The hideout is the player's long-term home. Money, stored inventory, reserve crew, and upgrades survive between raids. What the player takes to sea is at risk. Successful extraction turns temporary plunder into lasting progress and opens new ways to prepare for the next voyage.

The initial release focuses on solo play against AI. Multiplayer is a possible later extension, not a requirement for proving the game loop.

## 2. Design pillars

- **Preparation matters.** Ship equipment, supplies, cargo space, and crew assignments create meaningful tradeoffs before departure.
- **Greed creates tension.** A damaged ship with valuable cargo must choose between another opportunity and a safe return.
- **A pirate sandbox, not a fixed mission corridor.** Players choose routes, targets, fights, and when to leave.
- **A home worth returning to.** Each voyage can improve the hideout, fleet, stockpile, or crew roster.
- **Readable, tactical action.** Sailing, positioning, weapon timing, and damage control determine combat outcomes. Better equipment expands options without removing danger.
- **Failure creates another story.** Losses matter, but a player can always launch a modest recovery voyage.

## 3. Working scope and assumptions

Confirmed direction: 2D sandbox, persistent hideout/money/inventory, chosen raid loadouts, AI opponents first, island and wreck exploration, ship plunder, and recruitable crew.

Recommended defaults to validate:

| Topic | Initial proposal | Reason |
| --- | --- | --- |
| Perspective | Top-down 2D gameplay using the existing sprite-stacked presentation | Builds on the current engine and art |
| Combat | Direct control of the ship; crew act through assignments and commands | Existing sailing and naval combat provide a strong starting point |
| Raid structure | Bounded expeditions in a local sea region | Makes pacing, extraction, and loss rules easier to learn and test |
| Session length | Roughly 15–25 minutes, with early extraction allowed | Supports meaningful preparation without excessive travel |
| Hideout safety | Stored possessions and unassigned crew are safe | Makes extraction an unambiguous progression milestone |
| Island exploration | Initially dock-and-search interactions with choices and hazards | Delivers exploration before committing to a second movement/combat system |
| Multiplayer | Deferred; preserve useful shared simulation architecture | Avoids making networking the critical path |

“Extraction shooter” defines the preparation, combat, loot, and survival loop here. Whether the captain also walks ashore and fights with firearms remains a major design decision. The proposed first playable is ship-focused; controllable on-foot exploration would require a separate milestone.

## 4. Core player loop

1. **Recover at the hideout.** Review the last raid, unload cargo, sell valuables, repair, and manage recruits.
2. **Prepare.** Select a ship, fit weapons and equipment, assign crew, and load ammunition and repair supplies. See the value at risk and remaining cargo capacity.
3. **Choose an expedition.** Select a region with a readable danger level and possible rewards. Optional contracts suggest goals without restricting exploration.
4. **Explore and fight.** Navigate between islands, wrecks, merchant routes, and pirate activity. Choose encounters and manage damage, ammunition, and capacity.
5. **Decide when to leave.** Compare current loot and ship condition with nearby opportunities and the route to extraction.
6. **Extract or lose the expedition.** Successful extraction returns surviving equipment, crew, and cargo. Sinking or abandoning the raid loses committed assets under the rules below.
7. **Progress.** Spend money and materials on the hideout, equipment, and crew, then choose a new loadout.

Example: take a lightly equipped sloop to salvage a wreck for timber, rescue a navigator, and spot a merchant carrying valuable cargo. Pursuing it may attract a patrol. Extracting now secures a hideout upgrade and a new crew member; fighting risks both.

## 5. Raid design

### Region and encounters

Start with one compact, authored region using seeded variations for loot and AI placement. Include a sheltered arrival area, an island search site, a wreck, a merchant route, a hostile patrol area, and two extraction approaches. Reuse Caribbean terrain where practical, but avoid requiring long open-water crossings between meaningful decisions.

The region should support several viable routes. Safer perimeter opportunities offer modest supplies; contested locations offer better equipment, treasure, or recruits. Players can leave with a small success without clearing the map.

| Encounter | Player decision | Possible reward |
| --- | --- | --- |
| Wreck | Spend time salvaging while exposed, or move on | Materials, ammunition, valuables |
| Island landing | Choose a search location and commit time or supplies | Supplies, caches, rescued crew |
| Merchant ship | Pursue, disable, or sink; weigh patrol risk | Trade goods and equipment |
| Pirate patrol | Fight, evade, or lure away from a site | Weapons, cargo, access to safer looting |
| Survivor event | Use scarce roster/cargo-related capacity and protection | A recruit available after extraction |

For the first playable, defeated ships drop accessible cargo. Boarding, capturing intact ships, diving, and interior exploration are later additions.

### Extraction

- Extraction points are visible on the chart from the start. Departure is a deliberate interaction, not ordinary cargo pickup or sale.
- Enter a marked zone, slow or anchor, and complete a clearly displayed countdown. Taking damage interrupts extraction; leaving the zone cancels it.
- On completion, resolve the raid once, persist its outcome, and return the player to the hideout with a results screen.
- A proposed 25-minute raid limit provides a clear end condition. Warn well before expiry; remaining at sea when it expires counts as a failed raid. Validate whether this pressure is more enjoyable than an untimed expedition before expanding content.
- No banking loot or selling it into permanent money midway through a raid in the first playable.

### Loss and recovery

| Asset | Successful extraction | Sinking / confirmed abandonment / timeout |
| --- | --- | --- |
| Hideout money and stash | Unchanged except for explicitly deposited proceeds | Safe |
| Deployed ship and fitted equipment | Return with persistent damage | Lost |
| Supplies and raid cargo | Remaining amounts return | Lost |
| Assigned crew | Survivors return; casualties remain lost | Lost |
| Recruits found during the raid | Join the reserve roster | Lost before recruitment is secured |
| Hideout upgrades and unlocks | Retained | Retained |

Provide a basic recovery boat, minimum crew, and limited supplies when the player cannot afford a viable departure. Recovery assets have no resale or salvage value and cannot be accumulated to generate money. They should enable modest progress while leaving purchased loadouts desirable.

For solo play, closing the game should suspend a saved active raid, not extract the player or delete the ship. Resume that raid on return. An explicit “abandon expedition” action explains the losses before committing. Multiplayer disconnect behavior needs a separate design later.

## 6. Persistent systems

### Inventory and economy

Use a shared item catalog with stable identifiers, categories, grid dimensions, buy/sell values, and any equipment or upgrade effects. Use rectangular inventory footprints: small items occupy 1×1, while larger goods and equipment use 2×1, 1×2, or 2×2 cells. Items cannot overlap or cross grid edges. Cargo slot counts vary by ship; equipment is fitted through typed drop targets over a boat image. Stash and cargo positions persist.

Initial categories: valuables to sell, materials for hideout improvements, ammunition and repair supplies, and ship equipment. Crew live in a separate roster. Preserve the difference between money safely stored at home and valuables still carried in a raid.

Loadout transfers must remove items from the stash when committed and return only surviving items on extraction. Give the player clear equip, unload, buy, sell, and repair actions. No free ship switching or unrestricted shipyard upgrades in the progression mode.

Money enters through extracted valuables and later contract rewards. It leaves through repairs, consumables, replacement ships, equipment, recruitment, and hideout improvements. Materials create reasons to visit particular locations rather than selling every item. Balance ordinary successful raids to cover operating costs plus visible progress; tune actual prices after observing play.

### Crew

Start with named recruits and three roles: gunner, carpenter, and navigator. Give each a simple proficiency value and one readable benefit, such as reload assistance, repair efficiency, or improved handling. Avoid a large trait system initially.

Assign crew before departure; reserve crew remain safe. Display staffing requirements and consequences of casualties. Rescued recruits occupy a limited passenger slot until extraction, then join the roster if space is available. Resolve roster overflow at the hideout without silently discarding recruits.

Existing ship crew counts are a foundation, not yet proof of a persistent individual roster. Define how named specialists relate to ordinary sailors before implementing casualty rules.

### Hideout and progression

| Facility | Initial purpose | Progression reward |
| --- | --- | --- |
| Warehouse | Store items between expeditions | More storage |
| Dock / careenage | Fit and repair the ship | Better repair capability and ship access |
| Crew quarters | Hold reserve crew | More roster capacity |
| Workshop | Unlock or improve equipment access | More loadout choices |

Begin with the warehouse and dock; add crew quarters with recruitment. Workshop crafting can follow later. Use extracted materials plus money for upgrades. Prefer short, immediate upgrades in early testing so real-time construction timers do not obscure whether progression is satisfying.

Favor new tactical options over escalating damage bonuses. A larger hold, lighter ship, specialist crew, or alternative ammunition should change decisions. Higher-tier regions can demand better preparation without making early waters irrelevant.

## 7. Existing foundation and required changes

Repository review identifies a browser JavaScript prototype with a shared simulation and Node/WebSocket host. The README describes a persistent shared Caribbean with factions and port control, a broader direction than this AI-first extraction plan. This plan is the proposed product direction; the README remains the reference for current behavior until implementation catches up.

| Area | Existing foundation | Work needed for this plan |
| --- | --- | --- |
| Sailing and combat | `src/sim/ship.js`, `src/ships.js`, `src/damage.js` | Tune for short raids and progression-backed equipment |
| AI and world | `src/sim/ai.js`, `src/sim/world.js`, navigation and chart modules | Local raid population, encounter rules, and lifecycle |
| Loot and economy | Existing cargo drops, gold, port interactions | Item inventory, loadout ownership, and extraction-only persistence |
| Hideout | `src/sim/bases.js`, `src/sim/hideout.js`, client hideout views | Safe stash, roster, preparation flow, and revised upgrade effects |
| Persistence | `src/sim/host.js`, `server/server.js` profile/world saving | Versioned saves, active raid recovery, durable outcome commits |
| Presentation | Renderer, sprite stacks, chart, HUD, shipyard | Stash/loadout screens, extraction indicators, raid results |

Current cove definitions include raidable warehouse storage and defensive buildings; this conflicts with the proposed safe hideout. Disable that exposure in the initial mode. Current documentation also describes free ship replacement and free shipyard selection, which must be replaced with ownership and recovery rules.

Keep game rules in `src/sim/`, shared by browser and server. Extend the existing architecture incrementally rather than rewriting the renderer or simulation. Retain shared-world and faction code where convenient, but keep those systems out of the first playable's required progression.

### State and save integrity

Separate persistent profile state (money, stash, owned ships, reserve crew, upgrades) from active raid state (deployed assets, damage, loot, location, seed, elapsed time, outcome).

Use an explicit lifecycle: **hideout → preparing → active raid → resolving → hideout**. Assign each raid a unique ID. Deployment and resolution must be durable, repeat-safe operations: retrying extraction must never award loot twice, and a crash must never leave the same item both in the stash and at sea. Save schema versions and migration defaults are required for existing profiles. Define how legacy gold, cargo, ships, and cove upgrades map into the new model before enabling it on existing saves.

Prototype JSON persistence can remain initially, but periodic saves alone are insufficient at departure and extraction. Test interruption around both boundaries and during raid recovery. Preserve old saves during migration testing.

## 8. First playable and milestones

The first playable is complete when a player can prepare, launch, find loot, fight or evade an AI ship, extract or fail, and use the persistent outcome to prepare again.

| Milestone | Deliverable | Exit criteria |
| --- | --- | --- |
| 1. Raid lifecycle | One local raid region, launch, extraction, failure, results | Complete success and failure paths; reload resumes an active raid |
| 2. Inventory and stakes | Stash, item catalog, committed loadout, supplies, ship loss, recovery kit | No duplication across transfers; a failed raid can always be followed by another |
| 3. Exploration and AI | Island site, wreck, merchant, hostile patrol, varied loot | Several useful routes; player can choose to avoid combat and still progress |
| 4. Crew and hideout | Three crew roles, rescue event, roster, warehouse/dock upgrades | Extract a recruit and materials, then use both on a later voyage |
| 5. Balance and usability | Onboarding, readable feedback, economy tuning, save hardening | A new player understands what is safe, what is at risk, and how to extract |

Build milestones in dependency order; do not add more regions before the complete loop works. Initial content budget: one region, one starter ship, one purchasable ship alternative, two enemy behaviors, four loot categories, three crew roles, and two upgradeable facilities. Reuse existing assets wherever possible.

Deferred: PvP/co-op, shared-world territory control, hideout raids, full on-foot combat, ship interiors, captured playable ships, procedural world generation, complex crafting, player trading, insurance, and live-service seasons.

## 9. Validation and major risks

Test the game through complete expeditions, not just isolated combat encounters. Record raid duration, extraction rate, value brought in/out, supplies consumed, crew losses, time to first upgrade, and recovery after failure. Early targets are hypotheses: a meaningful decision within two minutes, an achievable first upgrade within two or three successful raids, and no lengthy grind to recover from one loss.

- **Too much sailing:** shorten encounter spacing and extraction routes before adding travel systems.
- **Loss feels arbitrary:** make threats, damage, capacity, and extraction interruptions clear; show the exact stakes before departure.
- **Progression trivializes combat:** prioritize equipment tradeoffs and keep repairs and supply use relevant.
- **Crew loss discourages deployment:** test inexpensive recruits and clear survival feedback before adding deeper attachment systems.
- **Sandbox scope overwhelms development:** prove ship combat and interaction-based exploration before committing to on-foot gameplay.
- **Persistence undermines trust:** verify restart, repeated commands, full stash, sinking during extraction, and interrupted save scenarios before expanding rewards.

The most important qualitative test: after returning home, does the player already have a reason to prepare for another raid?

## 10. Decisions to revisit before implementation

1. Resolved: exploration is loot searching initially; no on-foot exploration is required.
2. Resolved: raids are separate private instances; the current prototype reuses the Caribbean map within each instance.
3. Is permanent loss of ships and assigned crew the right baseline, or should some assets return damaged or injured?
4. Does a fixed raid timer improve tension, or should supplies and danger provide the pressure?
5. Is the long-term goal solo PvE, cooperative PvE, or PvPvE? This affects future authority and disconnect rules, but need not block the solo prototype.

Until these are revisited, use the defaults in this document. **Recommended first implementation task:** a narrow end-to-end raid flow using the existing ship and AI, with one loot pickup, one extraction zone, and verified persistent success/failure outcomes.
