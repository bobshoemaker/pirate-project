# Five traders — independent QA plan

December 9, 2026. Status: authorized planning; no accepted trader contract or implemented trader system verified yet. Reviewed current actual item catalog and PC-001 outcomes plus PC-002 fleet r2 proposal. Gameplay implementation remains serial under the content designer. Fleet QA and trader QA will have separate evidence; neither new request implies user acceptance of earlier milestones.

## Required mechanical checks

- Exactly five specialties: ship upgrades, consumables, individual ships, crew, miscellaneous. Stable trader identities and descriptions; actual supported offers only, with one authoritative stock/price/unlock model feeding UI and simulation.
- Each tier boundary: just below/at/above required reputation; locked preview agrees with server rejection. Spoof client tier, reputation, trader, item category, price, quantity and reward fields. Unknown/malformed commands make no asset/progress changes.
- Real catalog mapping: every offered item resolves to implemented ID, stats, footprint and category; crew are supported fittings unless accepted implementation changes that. All offered vessels resolve to fleet acquisition, not old class unlocks. Hidden legacy unrestricted-buy paths must not bypass gates.
- Delivery/task rules: wrong trader, incomplete quantities, wrong location, already-completed transaction and repeated command. Consume exactly authorized safe goods, award exactly specified rep/currency once; failed validation is atomic. Explicitly test whether bought goods are accepted and whether their purchase-to-delivery economics create a loop.
- Reputation/tiers: independent progress per trader; monotonic/threshold behavior per accepted contract; save/reconnect and fresh-world JSON restore; safe progress persists through raid death while deployed possessions are lost. Migration preserves old money, stash, vessels and fittings and initializes progress once.
- Transactions: sufficient/exact/insufficient gold, integer bounds, invalid IDs, category mismatch, full fleet, and failure after validation where injectable. Compare entire relevant snapshots after rejection. Verify displayed buy/sell/reward values match authoritative deductions and grants.
- Arbitrage: enumerate buy/sell prices across all accepting traders, quantity rounding and any tier discounts/rewards. No positive pure buy/resell cycle; no reputation from circular purchases/sales unless explicitly reviewed and economically bounded. Repeated delivery requests must not duplicate rewards. Free beginner battery/ship remains zero-value and cannot fund deliveries/progress through resetting.
- Fleet: five owned vessels plus beginner; cap rejects without payment or reward loss; duplicate-class purchases have unique IDs; failed acquisition does not alter active vessel, reserve cargo/gear or progress. Ship-trader selection cannot bypass hideout-only acquisition/switch rules.
- UI: visible trader-specific rep/progress, next requirements, locked offer previews, usable delivery action, accurate category stock and insufficient-funds/capacity feedback. Observe actual browser behavior separately from simulation checks.

## Economy evidence, not certification

Reconcile accepted thresholds/rewards against actual starting gold, PC-001 source probabilities and per-crate counts, sale values/cells, supply costs, paid-vessel replacement prices, fallback and losses. Compute direct transaction math independently. Mark generated expected values and hypothetical extraction rates as estimates. Live progression pace, dominant gear and route profitability need observed player attempts, not unit-test approval.

## Coordination and stop condition

Wait for accepted proposal and ready notice before adding `tests/qa-traders*.test.js`; do not guess command/schema contracts or edit designer-owned code/tests. Keep fleet implementation/retest serial as directed by designer. Use disposable profiles/data/origin and preserve user sessions. Include known failures, untested areas and 3–5 concrete user checks in the report to both designated designers. Content designer owns the single verified playable handoff and personal-review gate; no indefinite polling or unrequested next batch.
