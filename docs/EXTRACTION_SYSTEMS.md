# Extraction systems: principles and review contract

Baseline inspected December 9, 2026. Owner: extraction-systems reviewer. This document describes observed implementation separately from design recommendations. It is not approval of every existing mechanic, nor an instruction to rebalance code.

## Scope and evidence

The game is a 2D pirate PvE extraction sandbox with private raids, safe home storage, ship loadouts, rectangular cargo, and loss of deployed possessions. Exploration means searching ships and wrecks; abstract island loot can follow. Do not require multiplayer, walking ashore, insurance, player markets, crafting trees, or individual crew progression to make the first content batch useful.

Read the current extraction introduction in `README.md` before its historical shared-world sections. `docs/GAME_PLAN.md` is direction, not an implementation inventory. Primary implementation references are `src/sim/inventory.js` (catalog, footprints, transactions, loot), `src/ships.js` (classes, slots, computed stats), `src/sim/world.js` (search, extraction, loss, rewards), `src/sim/host.js` (command saves), and `tests/inventory.test.js` (existing checks). No AGENTS.md was found in the repository or checked ancestor directories. CLAUDE.md contains an older merge instruction; the current assignment explicitly prohibits committing, pushing, merging, or deploying and takes precedence.

Extraction-game principles are inspiration. No specific Tarkov or ARC Raiders behavior is asserted here. Any future comparison naming their current prices, mechanics, or progression requires a dated primary source; it does not automatically justify adding that feature here.

## Core principles

1. **Keep a visible boundary between safe wealth and exposed loot.** Cargo must be extracted before it funds lasting progress. Describe exceptional rewards explicitly and examine their effect on deliberate-loss strategies.
2. **Make capacity a decision.** Count rectangular packing as well as cell area. Supplies consume space that could carry treasure; fitted equipment competes for typed stations and tonnage, not cargo cells while fitted.
3. **Give equipment a use case and a cost.** Price, loss exposure, tonnage, station competition, range, handling, and consumption are legitimate costs. Compare final computed stats, not just a modifier in a description.
4. **Reward chosen danger, not only repetition.** Compare nearby salvage with combat per minute and per cell, including travel, repairs, survival probability, and all crates from an encounter.
5. **Support recovery without free wealth loops.** A broke player must be able to depart. Recovery items must not mint gold through sale, refitting, salvage, or repeated loss.
6. **Make progress noticeable without removing tactical risk.** Early purchases should change a decision. A larger ship must retain a meaningful loss cost and handling/combat identity. More catalog entries alone are not progression.
7. **Do not sell promises.** A material without a consumer is a trade good. A crew fitting is not a named recruit. An item whose effect is absent or hidden is not ready.
8. **Preserve ownership and save trust.** Invalid actions cannot consume assets; retries, refits, sinking, extraction, and reconnects cannot duplicate or silently delete them.

## Implemented baseline and economy findings

### Inventory and preparation

- Cargo is four columns wide: sloop 12 cells, brig 24, frigate 36. Extra hold costs 400 gold and adds 50%, giving 18/36/54 cells; partial final rows require actual packing checks. Stash is unlimited, presented in 30-cell pages of five columns, with no cross-page items.
- Normal supplies and pearls occupy 1×1; fruit and non-crew fittings 2×1; crew fittings 1×2; light battery 2×1; other batteries and emerald jewelry 2×2. Units occupy separate footprints; quantity is not free stacking. Rotation is not implemented.
- Equipment ownership is exchanged at home. Typed categories are battery, hull, rig (`Rigging` in UI), guns, crew, and hold. Ship tonnage and duplicate restrictions apply. Crew are stat fittings, not a recruit roster.
- New profiles receive 200 gold, a sloop, four repair kits, three boosts, reinforced stern, and swivel guns in storage. Selling these starter supplies/fittings yields 634 gold once (68 + 66 + 300 + 200), in addition to starting cash. Do not confuse this one-time grant with sustainable raid income.
- Class purchase prices are 1,500 / 3,500 / 8,000 gold. Ownership is a set of classes, not multiple individually stored ships. A purchased hull includes its standard battery.

### Values and supply pressure

| Item | Cells | Buy gold | Sell gold | Sell gold/cell |
| --- | ---: | ---: | ---: | ---: |
| Hull repair kit | 1 | 35 | 17 | 17 |
| Sail stimulant | 1 | 45 | 22 | 22 |
| Fruit | 2 | Unavailable | 28 | 14 |
| Emerald necklace | 4 | Unavailable | 180 | 45 |
| Pearl necklace | 1 | Unavailable | 120 | 120 |
| Medium battery | 4 | 200 | 100 | 25 |
| Reinforced stern | 2 | 600 | 300 | 150 |
| Swivel guns | 2 | 400 | 200 | 100 |
| Master gunner | 2 | 700 | 350 | 175 |

Non-loot sales use floor(price/2); loot sells at its catalog price. The free light battery sells for zero. These are merchant values, not replacement cost or combat utility. Pearls dominate fruit and jewelry in sale density; useful equipment can be even denser. Low-density goods can serve early recovery, but absent another use they are inferior choices when capacity binds. This is a finding, not a demand to equalize every item.

Repair restores 30 normalized hull points (up to 100), halves leaks, and has a 15-second cooldown. It does not restore all ship systems. Boost gives 25% speed for 20 seconds with no concurrent stacking. Two repairs plus one boost occupy 3/12 sloop cells and cost 115 gold to replace. Consuming them frees cells, so cargo pressure changes during a voyage.

Extra hold adds six sloop cells at 400 gold, zero upgrade tonnage, and currently little live hold-slot competition (strongbox purchase is disabled). This is a likely default purchase, to validate in playtests rather than assume balanced. At 45 sale gold per additional cell, two fully utilized successful voyages gross 540 gold; this ignores losses, consumables, encounter availability, and packing.

### Acquisition and progression

Current loot is generated **per crate**, not per defeated ship. Assuming uniform random rolls and selling everything:

| Source | Contents and branch | Cells per crate | Expected sale gold/crate |
| --- | --- | ---: | ---: |
| Merchant ship | 2 fruit, pearl, 35% medium battery / 65% repair | 9 / 6 | 222.05 |
| Pirate ship | jewel, boost, 50% swivels / 50% gunner | 7 | 477 |
| Wreck | fruit, repair, 50% stern / 50% jewel | 5 / 7 | 285 |

These are gross table expectations, not observed earnings. Merchant calculation: 56 + 120 + .35×100 + .65×17. Pirate: 180 + 22 + .5×200 + .5×350. Wreck: 28 + 17 + .5×300 + .5×180. Owned upgrades retained for use save replacement spending but are not sale income.

Important constraints and risks:

- Departure attempts to place three nearby wrecks at distances 220, 380, and 540 world units, subject to water clearance. Each departure refreshes them. Three spawned wrecks average 855 gross gold and 18 cells; a base sloop cannot carry all their contents. Assess short salvage loops before increasing these rewards.
- A sinking NPC can generate 1–6 crates from legacy salvage quantity, each rolling the full source table. Navy ships also receive the `Pirate ship` label/table. A proposal must calculate per-encounter totals and inspect actual crate count; one-roll assumptions are invalid.
- Search is immediate within 140 units at absolute speed ≤14, automatically iterating item insertion order and taking what packs. There is no selective take/discard action in the inspected inventory command implementation. Fruit placed first can block higher-value rewards. Do not claim the player can freely optimize loot selection until supported.
- Strongbox protection is inactive and purchase disabled. Existing legacy inventory must remain readable; new content cannot depend on protected raid loot.
- Current Crown kill bounties credit persistent gold at sea (80 for an eligible NPC kill), an exception to extraction-only wealth. Flag new rewards that amplify this; do not silently assume all earnings are at risk.
- Repair spending is not a universal fixed tax: port refit charges rounded wear×400, while home patching has facility-dependent limits and no direct gold charge. Model actual reachable actions before assigning routine operating cost.
- New quests, item-consuming upgrades, crafting, trader reputation tiers, and named recruit progression are not established by the inspected item implementation. Do not invent demand for new materials.

For a proposed loop, report `expected net per attempt = P(extract) × extracted sale value − expected consumed supply cost − P(loss) × replacement cost of genuinely lost paid assets`, adding any other explicit fees or surviving rewards. Avoid double counting goods carried in and returned. Compare gold/minute as well as gold/cell. Recovery sloop replacement has zero actual charge despite its catalog hull price. Targets of a first useful upgrade after 2–3 successful raids are playtest hypotheses from GAME_PLAN, not measured outcomes.

### Resolution and persistence

Home entry requires no fire, no hit in the last 30 seconds, and no qualifying nearby enemy within 450 units, plus base-access conditions. It currently resolves immediately rather than using the proposed countdown. Sinking clears cargo; after the respawn delay the deployed class is removed and a basic sloop made available. Fitted gear is lost; stash and other owned classes remain. Recovery does not replenish the starter stash.

Host commands checkpoint and save after execution. Active ship state and remaining crates are saved, but AI fights are rebuilt on reconnect per README. Existing tests cover transfers, equipment, consumables, extraction, loss, reconnect, and packing. Those checks are useful foundations, not proof of crash atomicity at every boundary. Do not describe raid timers, perfect simulation resume, or durable idempotent outcome commits as finished without dedicated evidence.

## Review rubric

Each proposal receives **Accept**, **Revise**, or **Reject**. Accept permits implementation of that revision only; it does not certify play balance. Revise lists concrete blockers. Reject explains the conflict and any smaller suitable alternative. Scores cannot override an ownership, unsupported-effect, or exploit blocker.

| Review question | Required evidence |
| --- | --- |
| Fit and player decision | One sentence stating when a captain chooses this over an existing option; current mechanic that consumes/applies it |
| Cargo pressure | Dimensions, quantity rules, base-sloop example with supplies, actual rectangle fit, behavior when full |
| Combat/loadout tradeoff | Typed slot, tonnage, computed effect, compatible classes, displaced alternative, effect on damaged ships |
| Economy | Buy/sell values, replacement cost, value/cell, no profitable buy/sell or recovery loop |
| Acquisition and risk | Source, probability, count, all crates per encounter, proximity to home, finite/repeatable rules |
| Progression and recovery | Purchase timing assumptions, usefulness after loss, zero-money departure, absence of mandatory grind |
| Quest/trader purpose | If relevant, actual consumer and reward trigger; no speculative demand or unsupported unlocks |
| Dominant strategy | Compare at least one existing alternative and the safest repeatable source; evaluate stacking and combinations |
| Integrity and readability | Stable IDs, migration behavior, authoritative validation, honest UI text, save/reconnect and loss behavior |
| Validation | Focused tests for changed behavior plus small human playtest with measurable acceptance/rollback criteria |

## Lightweight proposal and review workflow

1. Content designer owns `docs/content/` and implementation changes. Reviewer owns this file and `docs/design-reviews/`; reviewer never edits gameplay code. Preserve unrelated work. Do not commit, push, merge, or deploy.
2. Use stable IDs such as `CONTENT-001`, with revisions `r1`, `r2`. Store proposals at `docs/content/CONTENT-001.md`. A batch should usually contain 4–6 related additions/improvements at most, and may be smaller. Give every new item a stable catalog ID.
3. Proposal includes problem, exact catalog/effect/source changes, before/after values, current implementation hooks, tradeoffs, expected route economics, migration needs, tests, playtest criteria, and explicit exclusions. Mark uncertain estimates.
4. Designer sends reviewer the proposal path and revision. Reviewer writes `docs/design-reviews/CONTENT-001-r1.md`, with decision, reasons, arithmetic, blockers, and playtest criteria, then sends that path and a concise result back. Neither chat polls indefinitely; end the turn while waiting.
5. Only an accepted revision advances to code. Material deviations require a revised proposal. Each review must distinguish existing risks from new blockers and avoid turning a small batch into an architecture rewrite.
6. Designer reports changed files, implemented revision, actual test results, and known limitations. Reviewer rereads actual changed behavior and writes `docs/design-reviews/CONTENT-001-implementation.md`, recording **Accept**, **Revise**, or **Reject** for conformance separately from unverified live balance.
7. For a minimal playtest, record 5 salvage-focused and 5 combat-focused attempts, including failures: ship/loadout, carried-in value and cells, duration, crates generated/searched, extracted sale value, consumed supply cost, deaths, and next purchase. This is directional evidence, not a statistically established balance result. Investigate a new option selected on every suitable run, an item consistently blocked by auto-loot order, or safer routes consistently outperforming intended risky progression.

## First-batch guidance

Favor small supported catalog/source improvements over new progression infrastructure. Address automatic pickup order and per-encounter reward multiplication in the proposal, even if the accepted scope only documents or bounds them. Do not increase near-home wreck rewards without a recovery-versus-farming argument. Avoid adding another universally better zero-weight hold upgrade, unlimited protection, or unimplemented materials. Review existing inequalities as context; rebalance only the accepted bounded changes.
