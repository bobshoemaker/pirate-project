# PC-003 r2 implementation — Accept for conformance

December 9, 2026. **Decision: Accept.** The five-trader implementation conforms to accepted PC-003 r2. This verdict covers implemented rules and bounded verification; natural-play progression pacing and large-kit combat balance remain unverified.

## Reviewed implementation

Inspected `src/sim/traders.js`, inventory dispatch/consumable changes, world initialization and client state, `src/client/traders.js`, inventory menu wiring, designer trader tests, and the independent report `docs/qa/PC-003-verification.md`.

- Exactly five specialties have distinct portrait menus and real catalog offers: Mara shipwright, Inez quartermaster, Elias fleet broker, Nessa recruiter, and Tom utility outfitter/fence. Tom's utility stock is uniquely assigned, not duplicated under Mara. Strongbox remains purchase-disabled but has a defined legacy buyback owner.
- Shared catalog, tier derivation and price functions drive UI and simulation. Trader/category/tier checks route existing buy/sell/ship messages through validation; missing/wrong trader and client-spoofed prices or reputation do not bypass it. Broker retains the five-owned-vessel cap, separate beginner and no automatic selection.
- Ten sequential contracts consume stash goods once, grant no money and produce independent0/100/300 reputation milestones. Progress derives from valid completed-ID prefixes. Unknown/out-of-order/completed/insufficient requests reject before mutation, including after saved-profile restoration. Cargo alone is not a valid delivery source.
- Tom's tier premiums affect only loot. Bought utility stock and other equipment retain half-price buyback. Contract opportunity-cost displays use current Tom prices, including708 for his second contract at tierII.
- Reinforced kit is95 purchase/47 resale, one cell,55 hull healing capped100, half leaks, and the same15-second cooldown as ordinary repair. Explicit dispatch prevents treating it as a speed boost. Existing owned locked gear remains usable through trader migration.

## Independent evidence

Final combined suite: **60/60 passing, no failures, skips or TODOs**, including eight independent trader checks. QA covers all accepted offers at every tier, all ten contracts with exact consumption and replay after fresh-World JSON restoration, Host command persistence to a clone-backed store, completion normalization, grandfathered equipment, maximum-tier buyback arithmetic, cap/funds/state rollback, stash-only delivery, reputation retained through repeated beginner deaths, and both repair cooldown orders. Prior fleet and baseline regressions remain passing.

The disposable browser fixture uses actual World and Inventory/trader code. QA verified all five portraits loaded, separate menus/back navigation, purchases at every trader, first delivery for all five and second delivery for Inez, independent directory reputation, reinforced kit purchase/sale, current contract values, and a new broker vessel without changing the active beginner. Seeded gold totals reconcile:20,000−35−95+47−400−500−600−1,500 =16,917.

Fixture screenshots prove those interface actions, not natural loot collection or a complete sailed raid. Clone-backed saves and JSON restoration are not OS/disk-crash certification. The stopped QA fixture server is not a playable handoff URL.

## Economy disposition and handoff

The catalog uses existing equipment effects, pricing and fleet/loss semantics; the sole new consumable has a supported effect and explicit tradeoff. Once-only delivery sinks total4,204 baseline sale gold and148 footprint cells. That is a theoretical carrying requirement, not measured raid count. Pearl dependence, repeated near-home salvage, multiple full NPC crate rolls, and Tom's lasting sale premiums remain progression risks to assess in play.

Large kits purchase cargo efficiency and faster emergency healing at a higher gold cost per point. Their55-point burst may alter survival materially; no live combat comparison is available. Basic repair and beginner recovery remain available without reputation. Existing35 provisioning and free damage-gated Patch remain part of the economy, so do not claim every return requires a paid replenishment sink.

No new systems blocker was demonstrated in this bounded review. The content designer owns the single personal-review handoff after verifying the current full playable build and fresh/migrated smoke paths. Include five traders/menus/portraits, delivery unlocks, broker integration, large-kit tradeoff, and unmeasured pacing. Pause for the user's feedback before another content batch; do not infer approval from silence. No commit, push, deployment, or merge is authorized here.
