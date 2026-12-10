# PC-003 r2 — Five hideout traders

User approved preceding fleet milestone and authorized implementation December 9, 2026. Systems review required before gameplay edits.

## PC003-A: identity and authoritative ownership
Five independent menus, portraits, greeting, stock, buyback, contracts, current reputation and locked tier requirements. Shared catalog drives server/UI; purchase/sale requires correct trader ID; old generic buy/sell/ship messages cannot bypass gates. Fleet tab retains owned boat selection only, links to broker to acquire. Stash sale links to appropriate trader rather than silently selling. Existing equipment remains usable regardless of new purchase locks. New and migrated profiles start each trader at rep0, completed[]. Existing ownership/gold preserved. Home-only trade/delivery; no sinking or pending-loss mutation.

Mara Vane shipwright: all batteries and non-crew fittings except Tom’s utility stock, except strongbox unavailable. Inez Salcedo quartermaster: consumables. Elias Rook broker: individual hulls, never starter. Nessa Bell recruiter: crew fittings (quarters explicitly accommodations). Old Tom chandler & fence: utility fittings and recovered valuables. Distinct painted nautical bust portraits, separate detail views, accessible names and back navigation.

## PC003-B: stock tiers and prices
All traders tiers I/II/III at rep0/100/300. Existing prices and half-price equipment resale unchanged. Correct-category buyback accepts all owned items irrespective of purchase tier. Strongbox remains unavailable for purchase; any legacy strongbox can be sold by Mara.

Mara I: light/medium batteries, stern, canvas, swivels. II: heavy/carronade batteries, oak, bulkheads, pumps, magazine, slings, locks. III: long battery, copper, chasers. These are higher-specialization options rather than universal stat dominance.
Inez I: repair35. II: boost45. III: new reinforced repair kit (`repair_large`)95, resale47, same1x1 footprint, restores55 normalized hull and halves leaks, shares15s cooldown with ordinary kit. Costs more per hull point; saves cargo cells. No effects on mast/crew. Existing raid loot unchanged.
Elias I: sloop1500. II: brig3500. III: frigate8000. Uses exact existing fleet capacity/ID/acquisition transaction; no buyback/scrap.
Nessa I: quarters400, carpenter600. II: gunners700, sailmaker600, surgeon700, bosun500. III: marines800. Existing service35 remains separate vessel action.
Tom sells utility stock: tierI upgrade_hold400; tierII upgrade_spars700 and upgrade_studding600; tierIII upgrade_tight800. Unique ownership transfers these four fittings from Mara to Tom, including buyback at normal half-price independent of tier. No purchasable loot (prevents purchased delivery loops). Three buyback tiers improve recovered-goods prices: I baseline, II +10%, III +20%, rounded down per unit. Applies only jewels240, pearls80, fruit28, treasure1. Utility stock provides meaningful higher-tier fitting options alongside better recovered-goods terms. PC001 baseline remains tierI. Max resale: jewels288, pearls96, fruit33, treasure1. No other trader buys these goods; deliveries grant no money. Show prices visibly. All shop offers bought into stash, except broker creates vessel without selecting it.

## PC003-C: one-time delivery progression
Each trader has exactly2 sequential delivery contracts, first grants100rep (tierII), second200rep (tierIII). Unique persisted completion IDs per trader. No reputation from buying/selling. Deliveries consume full requirements only from stash after home/state/quantity/prerequisite/completion validation. Retry and reload cannot award twice. No automatic cash rewards. Preview quantities and sale opportunity cost; no found-in-raid provenance assumed.

| Trader | Contract1 (+100) | Contract2 (+200) | Baseline total sale opportunity cost |
|---|---|---|---|
| Mara | 4 fruit,1 pearl | 6 fruit,2 jewels | 840 |
| Inez | 3 fruit | 6 fruit,2 pearls | 412 |
| Elias | 6 fruit,2 pearls | 8 fruit,3 jewels | 1272 |
| Nessa | 4 fruit,1 pearl | 6 fruit,2 pearls,1 jewel | 760 |
| Tom | 4 fruit,2 pearls | 6 fruit,2 jewels | 920 |

Contract quantities use item IDs fruit/pearls/jewels, never purchased stock. First contract available immediately; second after first. UI shows completed contracts and next requirements. Tom contract2 opportunity cost at tierII is 6*30+2*264=708 (baseline648); player explicitly chooses progression over sale. Completed IDs are authority; rep stored and clamped to milestones derived from completed IDs on load, not trusted from client.

## PC003-D: pacing, recovery, risks
Fresh200gold and starter stash unchanged; free beginner always available. Repair35 and early useful fittings available tierI. Repair is the only priced tier-I consumable; fresh200 can also afford medium guns200. Existing starter stash liquidates634 once; loss does not replenish stash. First Inez unlock needs3fruit (three wreck base rolls; can take multiple8-cell runs). Mara/Nessa need a merchant pearl; broker/Tom need2. At most3 refreshed wrecks per departure, fruit guaranteed, emerald20% per wreck. Pirate guarantees emerald but combat dangerous. TierIII broker consumes14fruit2pearls3emerald total before paying8000 for hull. Contracts cost412–1272 baseline gold each (all five4204), in addition to equipment and hull expenditures. Per-crate generated EV merchant204.55, pirate537, wreck253; actual extracted income much lower with8-cell constraints/loss, and1–6 crate sinks create high variance. No minute-based pacing claim. Tom20% bonus bounded to recovered loot, not consumables/fittings; no purchase-to-sell arbitrage. Large kit95 costs more than two ordinary kits70 for less total repair; cargo efficiency and per-activation burst advantages (55 vs30 healing, +83.3% per15s cooldown), provisionally priced with live combat balance unmeasured.

## PC003-E: verification
Designer tests: category/tier ownership complete, prices, wrong/missing trader bypass, home/sinking gating, insufficient quantities no partial mutation, one-time/prerequisite/reload delivery, no purchased delivery goods, all tiers, ordinary/large shared cooldown, fleet cap/ID invariant, migrated inventory retained, buy/sell no rep and no arbitrage. Independent QA owns additional tests/report. Browser verify all5 portraits/menu routing, visible locks/contracts/buybacks, trader purchases and successful delivery with test profile, fresh playable build. Final review and personal handoff before further milestone.

## r2 clarification
Stable contract IDs are `<trader>_1` and `<trader>_2` for mara/inez/elias/nessa/tom. Request carries action:deliver,trader,contract. Completion ID is checked before any debit; unknown, completed, out-of-order or missing full quantities reject without mutation. Replaying the same message after save/rejoin remains rejected. Rep is derived0/100/300 from the longest valid completed prefix. UI foregone-sale cost uses current Tom buyback tier for all contracts. Explicit consumable dispatch recognizes repair, repair_large, boost only; unknown effects reject without consuming. Tests cover55 healing cap, leak halving, shared cooldown in both use orders, no-op kit conservation, and large-kit burst. Catalog coverage must assign every enabled purchasable item exactly once, ship classes exactly once, contract goods to no purchasable offers, with disabled strongbox documented separately.
