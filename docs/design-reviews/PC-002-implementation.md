# PC-002 r2 + r3 implementation — Accept for conformance

December 9, 2026. **Decision: Accept.** Individual-fleet implementation and explicit home service conform to accepted PC-002 r2 plus the r3 service addendum. This verdict does not claim measured collection pacing or full-game playability; the designer must verify the playable build for the user's consolidated handoff.

## Reviewed behavior

Inspected `src/sim/fleet.js`, relevant world/inventory/Host/Ship wiring, fleet UI, designer tests, and independent evidence in `docs/qa/PC-002-verification.md`. The accepted design remains recorded in `PC-002-r2.md` and `PC-002-r3-service.md` in this directory.

- Fleet ownership uses stable monotonic vessel IDs, permits duplicate classes, caps owned vessels at five, and maintains a separate beginner berth. Purchases validate capacity/funds before mutation and do not automatically change the selected vessel.
- Home-only switching snapshots the outgoing vessel and restores the selected vessel's cargo, layout, fittings, and condition. Smaller active cargo capacity does not repack or erase a larger parked vessel's layout. The class-changing yard shortcut is rejected.
- Sinking removes only the deployed owned ID. Pending-loss state prevents checkpoints from restoring its possessions; the already parked beginner survives owned-ship loss unchanged. Only the beginner's own sinking resets that berth. Reserve fleet and stash remain safe.
- Legacy active ship/gear/raid state migrates once. Other class entitlements become reserve hulls with free light guns, without cloning active valuable equipment. New captains receive the beginner rather than a free owned sloop.
- Equipment exchange preserves survivors and resources instead of refilling them. Explicit home service costs 35 gold, fills crew/clears wounded and provisions fitted spare capacity, and does not repair other damage or reset combat timers. Spare recovery also requires the fitting. Mast damage and repair progress now serialize alongside the resource count.

## Evidence and resolved defects

Independent QA reports **45/45 combined tests passing, with zero failures, skips, or TODOs**; eight independent fleet/service checks pass. These include successful executed quarters cycles, not only rejected refits; ownership conservation and exact cap rollback; two restarts during pending loss; distant reserve cargo layouts; active legacy-raid migration; and restored recent-hit timing.

QA-001 stale same-token takeover and QA-002 lost recent-hit lock now pass as ordinary assertions. QA-003 inert newly fitted spare spars is resolved through the approved explicit service. Actual jury repair progresses for 10 seconds, survives a fresh-World JSON restart, then completes after another 16 seconds, restoring mast to 35 and spending the charge. Refitting, switching, and restarting do not replenish it. Wrong-home/sea/poor/no-op/pending-loss service attempts preserve state, and parked resources remain untouched.

The browser fixture verifies real fleet/select/service controls, five-slot presentation, and service price/count changes. It is not a sailed-raid or full-game startup test. In-memory JSON restart tests do not certify operating-system crash atomicity or every malformed historical save.

## Economy and usability limits for personal review

The beginner's eight cells, weaker hull/crew, and tighter tonnage are provisional. First owned-ship prices remain 1,500/3,500/8,000, without observed time-to-purchase data. Extra hold still lacks strong competing hold fittings. At five owned ships, no sell/scrap feature currently exists; make this limitation clear rather than suggesting deliberate sinking as ordinary fleet management.

Existing damage-gated free home Patch can replenish resources. Therefore 35-gold provision is an explicit healthy-vessel convenience, not a universal attrition charge. Future trader economics must include that free route, starter grants, current PC-001 source values, and actual fleet replacement costs.

Keep per-vessel cargo/condition rules and migration notice in the handoff. The designer owns the single combined **PC-001 + PC-002** personal-review handoff with verified playable access, 3–5 trials, and known limits. Do not use the stopped QA fixture server as that link. Trader work remains proposal/scoping only; no trader implementation is accepted by this verdict. Pause at the agreed personal-review gate before the next implementation batch. No commit, push, deployment, or merge is authorized here.
