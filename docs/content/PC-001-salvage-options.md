# PC-001 — Salvage preparation options

Revision 2 · 2026-12-09 · Status: IMPLEMENTED AND REVIEWED; playable handoff blocked by local startup reads.

Owner: content designer. Reviewer: chat `01a25df2-1648-7d00-8575-df412d3a77f2`.
Implementation authorized by docs/design-reviews/PC-001-r2.md.

## Purpose and observed implementation

Five targeted improvements to existing items, with no new identifiers or art. Give salvagers a route to defensive rigging, damage-control crew, and cargo capacity; narrow the unusually large value-density gap between existing necklaces. These are balancing hypotheses, not measured raid earnings.

Read: README current-implementation section, docs/GAME_PLAN.md, src/ships.js, src/sim/inventory.js, world.js searchLoot/drop generation, client inventory display, and inventory tests. Actual rules take precedence over older shared-world README prose. No applicable AGENTS.md was found in the ancestor directories or docs tree.

Inventory uses prices from ITEMS; loot sells at full price, equipment/consumables at floor(price/2). All equipment is already merchant-buyable except strongboxes. No trader level or quest unlock currently exists. Crew are fittings, not individual persistent people. Equipped items use typed stations instead of cargo cells and are lost on sinking. No new ammunition economy or unsupported attributes are proposed.

## Five item changes

Gold values; footprint applies while stored/carried, not fitted. Sell/cell assumes successful extraction and sale, excluding survival probability.

| Existing ID / name | Proposed change | Buy / sell | Footprint | Sell/cell | Effects and cost of choosing it | Acquisition after change |
| --- | --- | ---: | --- | ---: | --- | --- |
| jewels / Emerald necklace | Sale 180 → 240 | unavailable / 240 | 2×2 | 60 | Pure sale loot; large rectangle competes with supplies and fittings | Pirate: guaranteed 1; wreck: 20% instead of 50% |
| pearls / Pearl necklace | Sale 120 → 80 | unavailable / 80 | 1×1 | 80 | Still the denser necklace; less total cash per item | Merchant: guaranteed 1 |
| upgrade_carpenter / Carpenter’s crew | Add to wreck pool | 600 / 300 | 1×2 | 150 | Existing repair ×1.7, plug ×1.6, rudder repair cap +25 points, pump cap +20 points; zero tonnage. Occupies crew station, competing with gunner and sailmaker. Does not improve repair consumable healing | Merchant purchase; wreck: 20% |
| upgrade_canvas / Heavy canvas | Add to merchant loot pool | 500 / 250 | 2×1 | 125 | Existing rig damage ×0.7, speed ×0.97; 1 tonnage also contributes to load penalty. Occupies rig station | Merchant purchase; defeated merchant: 15% |
| upgrade_hold / Extra hold | Add to wreck pool | 400 / 200 | 2×1 | 100 | Existing capacity ×1.5: 18/36/54 cells on sloop/brig/frigate; zero tonnage. Costs gold or forgone resale and is lost with ship. Currently no useful competing hold fitting, so this is an early progression reward, not a claimed lateral choice | Merchant purchase; wreck: 20% |

All fitting stats, prices, footprints, and station restrictions remain unchanged. Jewelry price changes affect already-owned stock; no forced conversion or removal. Existing icons (jewels/crew/hull) are retained as current shared category art, not new bespoke finished assets.

## Exact source tables

Use the existing single uniform roll, 0 ≤ r < 1; at most one bonus result per source, no independent stacked rolls. Preserve the listed insertion order because current search takes items in object order.

* Merchant: fruit ×2, pearls ×1, then medium battery if r < .20, heavy canvas if .20 ≤ r < .35, otherwise repair ×1.
* Pirate: jewels ×1, boost ×1, then swivel guns if r < .50, otherwise master gunner. Probabilities unchanged.
* Wreck (existing default branch): fruit ×1, repair ×1, then reinforced stern if r < .20, carpenter if .20 ≤ r < .40, extra hold if .40 ≤ r < .60, jewels if .60 ≤ r < .80, otherwise no bonus (fruit and repair only).

Unchanged reference items: fruit sells 28, 2×1; repair buys 35/sells 17, 1×1, restores 30 hull percentage points and halves leaks, 15s cooldown; boost buys 45/sells 22, 1×1, speed +25% for 20s, no stacking. Medium battery buys 200/sells 100, 2×2. Reinforced stern buys 600/sells 300, 2×1. Swivels buy 400/sell 200, 2×1. Master gunner buys 700/sells 350, 1×2.

## Expected extracted sale value

Assumes taking every generated item, then extracting and selling everything. Ratio is expected value divided by expected occupied cells, not the average of branch ratios. Real value is lower with losses and partial collection. Equipment replacement value can exceed resale value when fitted.

| Source | Current EV gold | Proposed EV gold | Current expected cells | Proposed expected cells | Proposed EV/cell |
| --- | ---: | ---: | ---: | ---: | ---: |
| Merchant | 222.05 | 204.55 | 7.05 | 6.75 | 30.30 |
| Pirate | 477 | 537 | 7 | 7 | 76.71 |
| Wreck | 285 | 253 | 6 | 5 | 50.60 |

Merchant calculation: 56+80+.20×100+.15×250+.65×17 = 204.55. Wreck: 28+17+.20×(300+300+200+240) = 253. Pirate: 240+22+.5×200+.5×350 = 537. In isolation pirates gain 12.6%, wrecks lose 11.2%, merchants lose 7.9%; this intentionally differentiates rewards but requires reviewer judgment on encounter risk. Navy currently falls into the pirate drop classification; this batch does not claim separate navy balancing.

## Encounter totals and repeatability

Each sinking NPC generates 1–6 crates, each rolling the complete table. For N crates, merchant expected generated resale is 204.55×N (204.55–1,227.30); pirate/navy is 537×N (537–3,222). These are generated expectations, not guaranteed rewards or banked income. Expected occupied cells are 6.75×N and 7×N respectively; even two average crates exceed an empty 12-cell sloop. A captain may leave valuable crates behind. Navy inherits the pirate table, including its +60 guaranteed jewel value per crate.

Departure attempts up to three nearby wrecks, refreshed each departure, subject to water clearance. Three wrecks now generate an expected 759 gold / 15 cells, versus baseline 855 / 18. Proposed wreck density is still 50.6 versus baseline 47.5 (+6.5%); reduced total income is containment, not proof against safe farming. No crate-count or spawn changes are included.

## Verified base-sloop packing example

Depart with two repairs and one boost: 3 cells, 115 gold purchase replacement value. Search a carpenter wreck (roll .30). Auto-search takes fruit, repair, then carpenter; cargo becomes repair ×3, boost ×1, fruit ×1, carpenter ×1 (8 cells). Search a second carpenter wreck without consuming anything: fruit and repair are collected first; cargo becomes repair ×4, boost ×1, fruit ×2, carpenter ×1 (11 cells). The second 1×2 carpenter remains in the second wreck: only one cell is free. The player cannot discard fruit or choose the bonus first.

Verified with actual `pack`/`canPack` on the baseline: first compact cargo anchors are carpenter at 0 (covers 0,4), fruit at 1 (1,2), repairs at 3,5,6, boost at 7. Second compact packing anchors are carpenter 0 (0,4), fruit 1 (1,2) and 5 (5,6), repairs 3,7,8,9, boost 10; cell 11 is free. `canPack` returns false for a second carpenter. Existing layout preservation may produce a different valid arrangement; implementation tests must run actual World searches, verify the vertical occupied cells, and preserve the leftover through checkpoint/reconnect.

## Bounded playtest and review triggers

After code conformance, request five salvage-focused and five combat-focused attempts, including failures, on the same base-sloop preparation (2 repairs + 1 boost) without fitted hold for initial comparison. Record loadout and carried-in value/cells, departure-to-return/death minutes, generated/searched/collected crate counts, generated/collected/extracted loot resale, consumed supplies at buy price, lost paid assets at replacement cost, survival, and first hold purchase/recovery/equip timing in attempts and elapsed minutes. Count only newly obtained loot in proceeds, not returned starting supplies. Keep persistent bounties separate. Net per attempt subtracts used supplies and actual replacement spending from realized proceeds; report both net gold per total minute and survival fraction by route.

Reopen balance review if salvage net gold/minute exceeds combat by at least 20% across the five-attempt totals while salvage survival is no worse. Also reopen if all five salvage attempts beat the combat median net gold/minute. These are investigation triggers, not statistical proof. If fewer than five attempts per route are available, mark route balance unverified.

For hold progression, observe five fresh-profile starts through three completed attempts each (or abandonment), recording first discretionary purchase, hold drops, equipment retained/sold, and purchase reason. Reopen review if at least four of five buy hold as their first discretionary purchase, or fit a recovered hold before their second departure and retain it on every subsequent eligible departure; inspect whether another preparation option was meaningfully considered. Report free starter-item liquidation separately. Do not force players to skip hold to improve the metric. Live balance remains explicitly unverified until these observations exist; independent simulation QA can establish correctness only.

## Decisions, limitations, and acceptance questions

* At home: sell a recovered specialist for 300 or risk it to improve damage control; fit canvas and sacrifice speed; keep or sell a hold fitting versus saving for a ship.
* At sea: leave preparation space for another source versus return with useful fittings. Current search auto-collects fitting items after staples; there is no selective pickup or cargo discard command. Therefore this batch does not promise manual value-per-cell optimization. Source previews and available space still inform whether to search; residual items remain in the source.
* A 12-cell sloop can hold every individual source bundle from empty, but supplies or earlier loot can exclude a bonus. Preserve packing and remainder behavior; fixing selective pickup is a separate proposal.
* There is no survival/travel evidence establishing that wrecks deserve better EV than merchants. Existing wreck EV is already higher. Please accept these provisional rewards, require narrower tuning, or reject the jewelry changes if risk differentiation is not established.
* No purchased item sells for more than purchase price. Free light battery remains zero resale. Drop diversification shifts existing rewards rather than adding extra rolls. Recovery duplication and broader economy defects remain outside this content batch.

## Implementation and validation after acceptance

Change only catalog jewelry prices and raidLoot branches in src/sim/inventory.js, plus directly relevant tests and current README notes if needed. No gameplay stat changes, new art, schema migration, extra crew systems, ship prices, or new quest/trader mechanics.

Tests: exact branch boundaries (.20/.35/.40/.50/.60/.80), retained guaranteed contents, valid catalog IDs and expected total values/footprints, buy/sell loss, jewelry sales, cargo capacity with source remainder on partial collection, recovered fitting ownership/equip restrictions, and survival/extraction versus sinking persistence using existing World fixtures. Run the full npm test suite once after targeted checks pass. Report pre-existing failures separately; do not overwrite concurrent work to fix unrelated issues.

Reviewer decision should cite PC-001 revision and list required revisions. After acceptance, append implementation evidence here and request a written post-implementation decision under docs/design-reviews/. Stop after that review.

## Revision history

* r1: Revise, see docs/design-reviews/PC-001-r1.md.
* r2: Reduced wreck bonus rates to four 20% outcomes plus 20% staples-only; EV 253 ≤ 285 baseline. Added full encounter multiplication, verified packing example, measurable route/hold triggers. Accepted for implementation in docs/design-reviews/PC-001-r2.md; implementation evidence follows.

## Implementation evidence — r2

Implemented the exact accepted catalog prices and source branches in src/sim/inventory.js. Existing item IDs, fitting stats, packing, crate generation, and save architecture are unchanged. Updated the existing jewelry sale assertion in tests/inventory.test.js, added tests/content-pc001.test.js, and described current loot behavior in README.md. No commits, pushes, merges, or deployments.

Focused tests: 5/5 passed. Includes table boundaries/order, arithmetic/area, existing-stock sales and fitting buy/sell losses, real World partial search with vertical carpenter and leftovers preserved on reconnect, extraction, correct-station/home ownership restrictions, and deployed fitting loss with safe stash. The first test run exposed a fixture prerequisite: proximity must be recomputed with a world tick after reconnect before extraction. Corrected the test setup; no gameplay change was needed.

Full npm test at this stage: 27 tests, 25 passed, 0 ordinary failures, 2 known-defect TODOs, exit 0. The TODO assertions fail as intended for QA-001 (second connection restores stale live damage) and QA-002 (recent-hit extraction lock lost on reconnect). These independently reported baseline defects remain unresolved and outside the accepted content scope. This is not an all-green claim. Independent PC-001 QA has been requested; final systems conformance review follows its report. Human route/hold balance observations remain unavailable.

## Final conformance and personal-review gate

Systems verdict: Accept for r2 implementation conformance, docs/design-reviews/PC-001-implementation.md. Independent evidence: docs/qa/PC-001-r2-verification.md. Focused content checks 7/7; combined suite 29 tests, 27 pass, two unresolved baseline TODO expected failures. No human route-balance evidence.

Personal-review handoff is not yet certified playable. A dedicated review server was started on localhost:8080 with separate temporary data at /tmp/pirate-pc001-review-data. It reaches listening and returns HTTP 200, but the full browser remains at “Rigging the ship…” while local source file reads stall. HTTP status alone is not a successful playable check. Existing user servers on 8091 were not changed. Do not begin another content milestone until a full playable handoff is verified and the user provides feedback.
