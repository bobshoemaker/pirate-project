# PC-003 r2 — Independent trader QA

December 9, 2026. **Bounded correctness verification passed; no new defect reproduced.** Systems reviewer owns final conformance. Content designer owns the single verified full-playable personal-review handoff. Seeded UI and simulation checks do not establish live economy pacing.

## Test evidence

Eight independent tests in `tests/qa-traders.test.js`; prior QA shop helpers now explicitly identify purchase/buyback owner and unlock valid purchase tiers only when testing unrelated fleet behavior. PC-001 sale checks retain tier-I Tom pricing. Those17 pre-trader QA checks pass without relaxing ownership/capacity assertions. No gameplay or designer-owned tests edited by QA.

- Exact accepted mapping verified for all five traders and all three tiers; each enabled non-loot item has one purchase owner; strongbox remains buyback-only; no delivery input can be purchased. Each offer is tested at tiersI,II,III, with spoofed price/rep/tier fields ignored. Missing trader, wrong category, unknown trader, legacy generic purchase, broker buy/ship mismatch, invalid quantities, starter acquisition and strongbox purchase reject.
- Every one of ten sequential contracts tested for out-of-order/insufficient rejection, exact full consumption,100/300 milestone rep, no money reward, unaffected other traders, and replay after JSON restoration into a **new World**. Cargo alone cannot satisfy a delivery; unloading enables the same valid delivery. Host command path immediately saves completion and consumption together to its clone-backed store; reopen/replay does not reward again. This is not an OS/disk crash test.
- Completion-derived progress normalizes duplicate IDs, out-of-order second completion, unrelated IDs and inconsistent cached rep. Existing long-battery/marines frigate remains owned/equipped at new trader defaults; migration does not strip locked gear.
- All purchasable items tested at max trader tiers for exact two-unit purchase/resale math, no net profit, no reputation gain and unchanged item totals. TomIII loot prices33/96/288/1 for fruit/pearls/emerald/plunder; equipment retains normal half-price (hold200), reinforced kit47. Strongbox legacy resale450 through Mara works. Free light-gun cycles and repeated beginner recovery do not mint gold or reputation; earned rep survives loss and fresh-world restoration.
- Broker purchases create five distinct same-class IDs without selecting them. Sixth purchase rejects unchanged; insufficient funds, sea and pending-loss trades/deliveries also preserve state. Beginner remains separate.
- Reinforced kit1×1,55 healing capped100, leak halving and shared15-second cooldown verified **ordinary→large and large→ordinary**. Cooldown, healthy/no-leak and sinking rejection do not consume kits. Existing unrelated fleet/persistence regression assertions still pass.

## Actual browser evidence

Used own disposable static origin `127.0.0.1:18197`, fixture `docs/qa/traders-fixture.html`. It uses actual World and Inventory/trader UI, seeded20000 gold plus contract goods, clearly labeled **not full-game play**, with no saved profile. User8091 and designer FleetReview tabs were untouched.

- All five distinct painted portraits visibly rendered; read-only DOM image checks confirmed each loaded at native width1254. Opened all five separate menus via portrait cards and back navigation. Mara/Nessa tier locks and crew provisioning text; Elias0/5 plus tier-locked brig/frigate; Tom utility stock and bonus text; Inez kit tiers were visible.
- Executed purchases at **all five** traders: Inez repair35 and large kit95, Tom hold400, Mara canvas500, Nessa carpenter600, Elias sloop1500. Large kit sold back for47. Final gold16917 matches20000−35−95+47−400−500−600−1500.
- Completed first delivery for all five through UI; completed second Inez delivery too. Directory then showed Mara/Elias/Nessa/Tom tierII100 and Inez tierIII300 independently. Completed buttons disabled; next contract becomes available. Bought large kit after unlock and saw47-gold buyback; no reputation from sale.
- Tom tierII second contract displayed **708 gold** current opportunity cost (6×30+2×264), rather than648 baseline. Mara/Nessa displayed current Tom-tier costs too.
- Broker purchase produced Sloop v1 and1/5 owned in Fleet; beginner remained active. Fleet acquisition links to broker rather than old generic purchase buttons.

Evidence images: `traders-directory-verified.png`, `traders-delivery-verified.png`, `traders-progress-verified.png`. All are fixture evidence. The fixture's seeded goods do not show acquisition difficulty, fairness, or achievable unlock time. Temporary18197 server was stopped after checks; it is not a review build URL.

## Economy and remaining limits

Accepted finite contract requirements and price arithmetic mechanically agree with implementation. No purchase input can directly satisfy contracts, and premium applies only to recovered goods. These constraints do not prove absence of long-run loot inflation, dominant purchases, or excessive pearl gating. No natural-play route attempts, time-to-tier measurements, combat balance of55-point burst healing, mobile/touch review, or disk crash atomicity tested. Systems review's generated crate values and carrying lower bounds remain estimates rather than measured player outcomes.

Known earlier QA-001/002/003 remain covered by ordinary passing regressions. No new verified issue ID assigned this pass. Final full-game server/link/fresh-and-migrated smoke verification remains designer-owned; do not substitute these fixture screenshots for it.

## Personal-review checks for consolidated handoff

1. Open Traders and visit all five portraits; check specialties and locked preview descriptions make the next upgrade understandable.
2. Bring three fruit home, unload to stash and deliver to Inez. Confirm the goods disappear once, rep becomes100, and stimulant purchase unlocks while the large kit stays locked.
3. Compare selling to Tom with donating goods. After his first delivery, inspect updated contract opportunity costs and improved loot buyback; fittings should still sell at half-price.
4. Buy a sloop from Elias and find its unique card in Fleet without automatic selection. Check broker tiers and five-ship cap explain blocked purchases.
5. After unlocking the reinforced kit, compare its55-point burst and one-cell size with the ordinary kit's cost; both should share the same repair cooldown.

Seek feedback on menu readability, pearl-dependent unlock effort and preparation choices. Pause at the user's personal-review gate after the single consolidated handoff; no further batch initiated by QA.

## Final run

Combined `npm test`: **60/60 passed, zero failures, skips or TODOs**. Eight independent trader tests and all existing baseline/fleet/content/designer checks included. Run completed after UI verification and the added stash-only/loss/progress test. No commit, push, merge or deployment performed.
