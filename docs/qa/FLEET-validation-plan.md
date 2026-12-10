# Fleet milestone — independent QA plan

December 9, 2026. Status: awaiting accepted design and implementation; **no fleet behavior verified yet**. This request authorizes a new fleet feature; it does not imply personal acceptance of PC-001. Implementation designer owns the single consolidated playable handoff.

## Contract to verify

Five individually owned vessels, with stable distinct IDs and duplicate classes allowed; beginner fallback outside these slots. Only the active vessel deploys. Switching is hideout-only. Per-vessel fittings, cargo/layout and condition stay with the vessel. Exact deployed vessel is lost on sinking, including its gear and cargo; reserve vessels and stash survive. Fallback remains usable without generating saleable assets. Acquisition at capacity rejects atomically. Legacy migration conserves actual possessions without cloning fittings/batteries.

## Test matrix

| Case | Setup/action | Required observable result |
| --- | --- | --- |
| Capacity | Acquire vessels through supported route until five; attempt sixth with sufficient funds | Five unique owned IDs; fallback excluded; sixth leaves money, stash, cargo, fleet and active selection unchanged |
| Same class | Own two vessels of identical class, with distinct loadouts | Independent stable IDs; selecting by ID restores correct vessel |
| Gear conservation | Fit unique paid items to two ships; repeatedly switch and unequip one | Total stash + all cargo + all fitted counts unchanged; no automatic stripping or cloned batteries |
| Cargo/layout | Park larger ship with distant cargo anchors, select smaller ship, switch back | Parked cargo and layout retained; smaller ship uses its own capacity only |
| Condition | Park ship with hull/rig/crew damage, leaks and other persistent systems | Switching and reconnect do not heal or reset state; chosen cooldown policy matches design |
| Raid locks | While deployed, request switch and acquire another vessel | No vessel replacement or hidden safe transfer; rejection preserves assets/currency |
| Exact loss | Deploy one of two same-class ships with distinctive cargo/gear, then sink | Only deployed ID removed; reserves including their contents/condition and stash identical |
| Loss retries | Repeat sinking/resolution/checkpoint around removal | No second reserve removed; no duplicate fallback or refunds |
| Fallback | Repeatedly select/leave/reselect beginner; fit paid item, deploy and lose it | Availability survives; deployed gear/cargo lost; switching cannot repair/reset/mint supplies or resaleable batteries |
| Persistence | JSON serialize/reconstruct new World and Host for docked/active states | IDs, active choice, all vessel state and remaining loot restored; no duplicated deployed copy |
| Takeover | Second same-token connection while active ship has unsaved progress | Check against baseline QA-001; report explicitly if still stale, do not silently mark fixed |
| Extraction | Surviving deployed ship returns once with cargo; retry command | Cargo belongs to same vessel ID once; reserve fleet unchanged; QA-002 disposition explicit |
| Legacy migration | Save with current ship/equipment/cargo plus multiple class unlocks; migration twice | Active possessions exactly once; documented reserve policy; no free reserve batteries or loss of value |
| Migration variants | Minimal old profile, active raid, docked damage, scalar/oversized cargo, duplicate class names | Accepted policy applied with conservation; no silent overflow loss; flag unsupported historical shapes |
| UI | Capacity count, active name/ID distinction, duplicate-class selection, acquisition at cap, per-ship loadout access | Actual browser evidence; clear safe/reserve/deployed distinction and rejection feedback |

## Method and handoff

Use fresh in-memory profiles and disposable DATA_DIR/origin only. Preserve user servers/saves and all existing shared edits. Add dedicated `tests/qa-fleet*.test.js` once the accepted schema and commands exist; do not guess implementation APIs or alter gameplay. Test bounds and invariant failures, plus browser interaction with a verified build when feasible. Keep simulation, fixture, full-game, and crash/disk evidence separate.

Record stable QA issue IDs (continuing after QA-002), severity, exact repro, expected/actual behavior and affected files. Existing TODO failures remain open unless fixes are independently verified. Send report and 3–5 user test steps to both designers. Designer verifies the playable URL and presents one personal-review handoff; stop until user feedback or a bounded fix/retest request. Do not poll indefinitely or begin another content batch.

## PC-002 r1 review additions

Systems review returned Revise at `docs/design-reviews/PC-002-r1.md`; implementation is not ready for QA. Add these explicit acceptance cases for the eventual accepted revision:

- **Parked beginner survives owned-vessel loss:** damage the beginner ship and give it identifiable paid equipment/cargo, park it, deploy an owned vessel and sink. Save/reconnect during pending loss and after resolution. The original beginner's equipment, cargo/layout and condition must return unchanged except documented berth movement. Only losing the beginner itself permits its reset.
- **Crew/resource conservation during refit:** remove/re-equip extra quarters repeatedly with casualties and other depleted resources. No free crew healing/replenishment or resource reset; compare against the accepted condition conversion policy.
- **Starter actually fits:** calculate default beginner loadout using its actual manifest gun count and proposed tonnage 6. Verify the resulting loadout is legal, can launch, and is weaker according to accepted stats; do not assume battery tonnage from a different hull.
- **Persistence fixes are narrow milestone scope if accepted:** independently rerun QA-001 and QA-002 after implementation. QA owns removing TODO markers only when expected assertions pass; a green process exit with TODO failures is insufficient. Implementation designer owns `tests/fleet.test.js` and must not edit dedicated QA tests.
