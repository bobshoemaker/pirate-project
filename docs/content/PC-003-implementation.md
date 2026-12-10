# PC-003 r2 implementation record

Approved design: `PC-003-proposal.md`, verdict `../design-reviews/PC-003-r2.md`. User personally approved the preceding fleet milestone and requested continuation with separate menus and portraits.

`src/sim/traders.js` is the shared authoritative catalog. Five trader IDs own unique stock, category buyback and two sequential one-time deliveries. Saved completion IDs determine reputation and tier; arbitrary saved rep/tier cannot unlock stock. Inventory buy/sell/ship/deliver routes require trader and enforce current home, ownership, quantity, tier and resources before mutation. Hull purchases delegate to existing fleet capacity/identity transaction. World join migrates existing profiles without touching equipment or money, and transmits trader state with player view.

All menus are implemented in `src/client/traders.js`, wired through the actual inventory component. Directory opens five separate portrait-led rooms with Buy/Sell/Deliveries navigation, visible locked stock, exact requirements, current Tom-tier opportunity costs and completed deliveries. Stash sell actions route to the correct specialist. Fleet acquisitions route to Elias. Portraits and final generation prompts are in `assets/traders/`.

Reinforced repair kit95 (resale47) restores55 normalized hull, halves leaks, shares15s cooldown with ordinary repair, and consumes no kit on cooldown/no-op rejection. It offers both per-activation burst and cargo efficiency, not system/crew repair. All PC001 loot tables stay unchanged. Tom's premium applies only loot, not fitting resale; purchasable goods never satisfy delivery requirements.

Designer verification:35/35 checks passed (existing content/inventory/fleet plus7 trader tests). These cover catalog completeness/unique ownership, bypass attempts, malformed quantities, home/raid/sinking checks, atomic sequential delivery/replay/reconnect, all tier offers, fleet capacity, premium and opportunity-cost rendering, kit burst/shared cooldown in both orders/no-op, and migration/equipping locked legacy goods. Independent QA and browser evidence recorded separately before final handoff.

## Completed verification and handoff

Final combined suite:60/60 pass, no skips/TODO/failures. Independent QA: `../qa/PC-003-verification.md`. Systems conformance Accept: `../design-reviews/PC-003-implementation.md`.

Full online playable review at http://127.0.0.1:8082/?name=FleetReview verified, distinct from seeded QA fixture. Existing FleetReview retained200 gold/9stash items and gained five fresh tierI entries. Actual Inez purchase35 produced165 gold/10items, survived browser reload/rejoin. Insufficient-goods deliveries correctly disabled. Departed into private raid, verified merchant controls unavailable, extracted safely, inventory and funds intact. Separate fresh origin http://localhost:8082/?name=TraderFresh verified fresh200gold, beginner8cells,9stash items, all five portraits/menus tierI0 reputation; temporary fresh browser tab closed. Review tab remains open at Inez.

Playable screenshots: `PC-003-trader-directory.png`, `PC-003-playable-menu.png`. QA screenshots are explicitly seeded fixture evidence. Five portrait PNGs and exact generation prompt set saved under `assets/traders/README.md`; built-in imagegen used. Temporary review proxy caches179 assets and proxies backend8080; normal game source is unchanged by that hosting workaround. Review profile data is isolated in /tmp/pirate-pc001-review-data; original user servers untouched. Local preview services remain running for review.

No natural-play unlock timing, long-run loot inflation, large-kit combat survival balance or OS-crash atomicity claim. No vessel sale/scrap yet. No commit/push/merge/deployment. Pause for personal feedback before another milestone.
