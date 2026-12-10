# PC-003 — Five traders, integrated economy

December 9, 2026 · Scoping record, NOT an accepted implementation proposal.

User requested five trader specialties and persistent reputation tiers, with higher-tier real catalog equipment and concrete playable reputation routes. Implementation follows coherent PC-002 fleet work; no parallel gameplay edits or separate example shop. PC-001 accepted item prices/drop tables remain baseline. New requests authorize their stated work, not implicit personal approval of prior milestones.

## Proposed identities and exact category ownership for review

| Trader | Specialty | Existing catalog owner |
| --- | --- | --- |
| Mara Vane, shipwright | Ship upgrades | Battery items and equipment in hull/rig/guns/hold slots, excluding disabled strongbox |
| Inez Salcedo, quartermaster | Consumables | repair, boost; only two implemented consumables exist, so three meaningful stocked tiers require separately reviewed additions rather than relabeling the same effect |
| Elias Rook, fleet broker | Ships | Individual sloop/brig/frigate purchases through PC-002 capacity/ID transaction; never recovery starter |
| Nessa Bell, recruiter | Crew | Equipment with crew slot, including quarters (describe as accommodation, not a person) |
| Old Tom, fence | Miscellaneous goods | Actual loot valuables and trade goods; buying recovered goods currently prohibited, so meaningful higher-tier sales stock needs reviewed usable additions or a revised specialty interpretation |

## Required concrete proposal evidence before implementation

One authoritative trader/offer catalog must generate UI and server validation. Define each stock item's tier, buy price, accepted resale value and seller category; no independent UI prices. Keep PC-001 emerald240/pearl80 resale and existing equipment half-price resale unless a specifically approved change supersedes it. Hull purchases must call the fleet acquisition transaction rather than grant class unlocks or ship items.

Reputation must be trader-specific and permanent. Prefer one-time, explicitly consumed stash deliveries with persisted completion IDs and fixed rewards; no buy/sell volume reputation. Existing loot-only goods can fund deliveries without purchased-item reputation loops, but cumulative costs must be evaluated against fresh starts and short renewable wreck routes. Exact task quantities, thresholds and unlock ordering remain to be proposed and reviewed, not assumed balanced. Delivery validation must check complete quantities and home state before mutation and award once across retry/save/reconnect. Do not require an unimplemented quest engine.

Starting stock must leave an always-available recovery path: beginner boat outside fleet cap, repair access and plausible early fitting. Three tiers are a candidate, not justification to create unsupported effects. Current consumable and miscellaneous categories are too small for three real power tiers without new content. Systems reviewer should recommend a bounded integrated design (including a small supported item extension if necessary), not fake locked versions of identical items.

Estimate pacing from current200 starter gold, one-time starter gear, PC-001 crate EV merchant204.55/pirate537/wreck253, 1–6 crates per NPC sinking, up to3 refreshed wrecks, cargo/rectangle constraints, and fleet prices1500/3500/8000. These are generated expectations; actual survival, minutes and realized earnings remain unmeasured. Record intended first unlock and late unlock effort, consumed delivery sale opportunity cost, reputation/reward totals and loss replacement sinks. Test inter-trader arbitrage and repeat starter reset separately.

## Sequence and personal-review gate

1. Complete reviewed PC-002 fleet implementation and independent QA, resolving playable startup before a combined PC-001/PC-002 personal-review handoff.
2. Develop concrete PC-003 catalog/task/tier proposal with systems economy review while fleet work is active; no trader code until accepted and preceding milestone gate is handled.
3. Implement accepted trader milestone only within user-authorized scope and respect personal-review feedback before further expansion. If user explicitly wants combined delivery, make the expanded scope clear rather than silently bundling it.

QA owns independent category/tier/transaction/delivery/retry/save tests; designer owns gameplay and content docs. This scoping record makes no implementation or balance claim.
