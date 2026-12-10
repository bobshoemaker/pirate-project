# PC-002 fleet — independent QA

December 9, 2026. **Final bounded QA result: fleet and service checks pass; QA-001, QA-002 and QA-003 are resolved in the tested behavior.** This is correctness evidence, not full-game or balance certification. Systems review owns conformance; implementation designer owns the single personal-review handoff.

## Verified core behavior

`tests/qa-fleet.test.js`: eight independent tests pass with no TODOs (six core fleet checks plus two service checks). Existing designer `tests/fleet.test.js` also passed in the combined initial run. Fresh profiles use the 8-cell beginner; PC-001 packing examples explicitly retain a legacy owned 12-cell sloop. Migration fixtures delete fleet data to exercise old-save conversion.

- Five same-class owned ships have distinct stable IDs, separate from beginner. Sixth/invalid purchases leave the profile unchanged. Repeated switching preserves total item counts across stash, cargo and all fitted gear; distinct fittings stay with their ships. Acquisition and switching reject at sea.
- A frigate with cargo anchored at cell 36 retains that layout while a smaller sloop is selected. Hull, crew, rig damage, leaks, water, rudder/pump condition and cooldown survive serialization into a fresh World and selection back.
- Loss of one of two same-class sloops removes only its ID. Two consecutive fresh-world reconnections during pending loss preserve the damaged, fitted, cargo-loaded beginner and reserve vessel. Recovery restores the parked beginner's condition/possessions; subsequent purchase never reuses the lost ID.
- Legacy active raid with a medium-battery carpenter brig, cargo, stash and other class entitlements migrates once. Repeat fresh-world restoration preserves ownership totals and damage, without cloning active medium battery or carpenter.
- New-world recent-hit test restores simulation time 100 and a hit at95: extraction stays blocked, then succeeds at126. This checks remaining lock duration, not just field presence.
- Extra-quarters remove/re-equip cycles are asserted to actually execute (not merely fail a wear gate). Survivors clamp down to20 then remain20 at max25; wounded, hull, reload and spare state are preserved. Designer's more heavily damaged case alone could reject refitting and would not establish this property.

## Prior regressions

**QA-001 fixed in tested Host behavior:** second-session takeover resumes hull31 rather than stale100. **QA-002 fixed in tested save/join behavior:** recent-hit extraction remains blocked. Both original assertions now pass as ordinary tests in `tests/qa-baseline.test.js`; TODO markers were removed only after successful independent runs. Actual online multi-window/disk crash validation remains separate.

## QA-003 — Medium, resolved by verified explicit provisioning

Affected original fleet implementation: `src/sim/world.js` shipyard condition preservation and `src/sim/ship.js` jury-resource use.

Reproduction: legacy sloop with1000 gold, buy `upgrade_spars`, equip rig slot0. Result: gold300, loadout includes spars, stats.jury1, but spares0. Jury repair requires positive spares, so first fit cannot provide the advertised effect. Preserve-resource refitting overwrote constructor grant with old zero. Repeated-refit free replenishment is not an acceptable fix.

Systems accepted r3 service addendum at `docs/design-reviews/PC-002-r3-service.md`: explicit home Recrew & provision35, no automatic resource refill, and fitted-upgrade gating on actual jury effect. Independent retest passed: new fitting begins unprovisioned, explicit service charges35 and adds one usable charge, mast repair progresses10 seconds, survives fresh-world JSON restart with mast damage/progress intact, then finishes after16 more repair steps and spends its charge. Refit/switch/restart retains zero spent charge. Removing the upgrade disables the actual effect even with a retained charge. No-op, insufficient gold, wrong home, raid and pending-loss requests preserve state. Service preserves every tested serialized state field except intended crew/wounded/spares changes and leaves reserves unchanged. Crew becomes full and wounded is cleared, preventing double replenishment.

## Browser evidence and limits

Disposable static origin18195, `docs/qa/fleet-fixture.html`, no save persistence, seeded five purchased sloops. Real Inventory UI displays5/5 and separate beginner, unique v1–v5 cards, disabled acquisition with full-fleet explanation. Actual “Select & fit” on v1 updates active vessel and cargo capacity8→12 while gold remains12500. This is a real UI fixture, not a full-game sailed raid. Screenshot: `fleet-fixture-verified.png`.

Full-game playable URL verification remains implementation designer's handoff responsibility. QA did not touch user8091 servers. No live collection pacing, combat difficulty, full UI raid journey, server-process crash windows or all historical malformed saves certified.

## Suggested personal-review checks

1. In Fleet, compare the separate beginner berth with owned capacity; buy/select a vessel and confirm acquisition does not silently switch boats.
2. Prepare two vessels differently; switch back and confirm each retains its own cargo, fittings and damage. Check duplicate-class IDs are readable.
3. In a disposable profile, sink one deployed vessel and confirm reserves/stash survive and the parked beginner returns with its own possessions.
4. Try buying at five owned ships: no gold should leave; full-fleet explanation should be clear. There is no sell/scrap action in this milestone.
5. Fit quarters/spars and explicitly provision; check the distinction between crew/spare replenishment and hull repair.

Feedback: beginner weakness and eight-cell preparation pressure, identity/loadout clarity, and collection usefulness. No new batch should start before the personal-review gate is satisfied unless the user explicitly authorizes otherwise.

## Final verification and cleanup

Final combined `npm test`: **45/45 passed, zero failures, skips or TODOs**. QA added `tests/qa-fleet.test.js`, adapted legacy-capacity fixtures, and converted QA-001/002 to normal assertions. No gameplay or designer-owned tests changed by QA. Historical baseline reports retain their dated results; this report supersedes their open status for QA-001/002.

Browser retest used the actual merchant, fitting and service controls in the labeled disposable fixture: select owned sloop v1; buy spars12500→11800 gold; fit into rigging (usable spares0/1 and service enabled); provision11800→11765, usable spares1/1, service disabled. Screenshot: `provisioning-fixture-verified.png`. Actual mast recovery is simulation evidence, not browser combat evidence. The fixture has no persisted saves. Temporary18195 server stopped; it is not a playable handoff URL.

The existing free damage-gated home Patch route can also replenish resources; 35-gold provision is not a universal attrition sink. Startup/full-game verification remains with the implementation designer; QA's fixture does not satisfy that gate. No trader code or next content batch was tested or started.
