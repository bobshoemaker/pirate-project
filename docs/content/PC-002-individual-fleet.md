# PC-002 — Individual fleet and recovery boat

Revision 2 · December 9, 2026 · READY FOR PERSONAL REVIEW; implemented, QA verified, systems accepted.

User-authorized milestone: five individually owned ships, hideout switching, separate persistent loadouts, deployed ship loss, always-available weak beginner boat. PC-001 remains included in checkout; this request does not constitute personal approval of its uncompleted playable handoff.

## Rules and acquisition

* Five owned vessels maximum, with stable per-profile monotonic IDs (`v1`, `v2`, …). Duplicate classes allowed. Collection is profile fleet data, never item stash/cargo.
* One permanent recovery berth (`starter`) outside the five owned slots. New captains start here with the current one-time starter stash and 200 gold. The recovery boat uses sloop art, explicitly labeled “Beginner boat”; no claim of bespoke art.
* Beginner class: hull 30 versus sloop45, crew12 versus20, base speed .9 versus1, turn1.5, inertia .45, reload2.4; cargo8 versus12, tonnage6 versus10; light battery; one each hull/rig/guns/crew/hold station. Existing sloop gun hardpoints and sailing rig are reused. This is weaker in survival/cargo/load budget but fully controllable. Extra hold gives12 cells. Initial two repairs and boost leave5 cells for salvage. No extra supplies are granted on death.
* Owned classes remain sloop1,500 / brig3,500 / frigate8,000 gold. Existing hideout Fleet tab gets separate “Buy another” controls; each purchase creates a new full-condition vessel with class-standard battery already fitted and empty cargo, with no duplicate battery granted to stash. Purchase does not switch active vessel. No capture/boarding system or item-token ship rewards.
* At five owned vessels, acquisition is rejected before charging gold or allocating an ID. Failed affordability likewise makes no changes. Ship selling, scrapping, and trading are deferred; the UI explains full capacity. User may deliberately risk a ship to clear a berth, but this is not presented as the intended collection loop.
* Recovery hull cannot be sold, bought, accumulated, or converted into an owned hull. Its default light battery stays zero buy/sell value. Purchased/found fittings and any replacement battery are ordinary owned gear and remain at risk aboard it. No free nonzero-resale fitting is granted on recovery.

## Ownership, switching, and condition

Each vessel retains its own cargo, rectangular layout, fitted battery/upgrades, and full supported ship condition. Only the active vessel goes to sea. Reserve vessels and safe stash never enter raid loss resolution.

Switch is hideout-only and uses vessel ID, not class. Save outgoing live state before activation. Incoming loadout/cargo/layout/condition are restored; switching does not refit, heal, transfer gear to stash, or transfer cargo. Existing home repair actions may repair the active vessel normally; inactive vessels do not passively improve. Position and movement are reset to the hideout berth for a switch, not restored to stale sea coordinates. Cooldowns stay with the vessel; speed boosts are cleared at home under existing rules. Class-changing yard requests are rejected; the yard only modifies the active vessel's equipment. The current inventory/equipment screen always edits the active boat and displays its identity. Fleet cards show name/ID, class, cargo usage, hull condition, fitted equipment and a “Select & fit” action.

Existing refitting currently constructs a fresh Ship after a wear gate and can erase minor condition. This milestone must preserve condition through equipment changes too: copy supported condition into the new same-class hull, preserving normalized hull/system damage, crew loss, leaks, fire, ammo and cooldowns; preserve the absolute number of surviving crew and clamp downward only to the new crew maximum. Never refill crew when quarters are re-equipped. Preserve water, reload/reloadChase, ammo, wounded crew, spare-spar resources and recent-hit timing as well as damage/cooldowns. A remove/re-equip cycle cannot heal or replenish resources. Retain existing refit gates. Do not invent full healing on switch or equipment exchange.

## Proposed schema and compatibility

`profile.fleet = {version:1, nextId, activeId, owned:[{id,cls,loadout,cargo,layout,condition}], starter:{id:'starter',cls:'starter',loadout,cargo,layout,condition}}`.

The active record is authoritative at save boundaries. Existing `profile.loadout`, `inventory.cargo`, and `inventory.layout.cargo` remain compatibility views of the active vessel for current simulation/UI paths; centralized fleet snapshot/activate helpers reconcile them, not independent inventories that can be transferred twice. A checkpoint captures live ship state and updates the active record before persistence. Raid state records deployed vessel ID alongside existing ship/crates/time. The old `inventory.ships` class array ceases to authorize ownership; all acquisition and selection checks use fleet records. Wire data carries safe fleet summaries plus current active inventory. No reserve simulation actors are spawned.

Stable IDs survive JSON round trips and same-class purchases; IDs are never reused after loss. Migration is gated once by fleet.version, not repeated each join. All mutations validate before committing currency/assets; rejected switching/equip/purchase leaves snapshots intact.

## Legacy save migration without cloning gear

* Existing valid inventory/profile: create one owned vessel for the active class, attaching the existing active loadout, cargo/layout and raid or docked condition exactly once. Preserve active raid and associate it with this ID. Existing stash is unchanged.
* For every other distinct valid class in old inventory.ships, create one reserve hull with empty cargo, no upgrades and a free light battery. Rationale: old saves tracked unlocked hull classes, not per-hull gear; all non-active equipment was already in stash. Do not grant another standard medium battery or clone the active upgrades. Explain this in migration documentation/UI notice: “Your previous ships are now separate vessels; reserve hulls use light guns. Stored equipment is unchanged.”
* Legacy supported classes max three, so migration fits within five slots. An active class absent from the old array still gets its vessel; do not discard it. Do not deduplicate valid new-schema duplicate-class vessels on later loads.
* New profiles get only the beginner berth, not a free owned sloop. Existing profiles keep their sloop as an owned vessel even if originally granted free. Recovery starter is new and empty, so migration cannot double active gear. Existing version2/3 inventory overflow migration remains possession-preserving and must reconcile with the fleet record after packing.

## Loss and repeat safety

On sinking, record the deployed ID and immediately mark/remove that exact owned vessel (or reset the starter record to empty default state). Clear deployed cargo and fittings, preserving reserve fleet/stash. During the existing seven-second sinking animation, hold a loss-resolution marker so checkpoints/reconnect cannot snapshot the destroyed loadout back into a surviving record. Resume pending loss safely; repeated callbacks resolve once. The marker is `{vesselId, wasStarter, elapsed}` and remains authoritative until recovery completes; activeId may refer to the destroyed owned ID during this interval, and all inventory/fleet commands remain blocked. If an owned vessel sank, after the delay activate the existing parked starter record unchanged, including its cargo/layout, fittings, damage and cooldowns. Reset only position/movement for home placement; this never heals the starter. If the starter itself sank, its record resets once to empty default loadout/full base condition and is activated after the delay. Initialization creates the empty starter only once, and neither switching nor another vessel’s death grants a replacement starter. Do not auto-deploy a reserve vessel. Fallback recovery restores its full base condition only after actual sinking, not by switching away/back. Lost upgraded starter gear is not returned.

QA-001 stale takeover and QA-002 missing recent-hit serialization are already known persistence defects. Since this milestone adds per-vessel state at these boundaries, propose fixing both narrowly: load profile after closing/checkpointing previous same-token session, and serialize/restore lastHit with restored world time. QA owns conversion of its TODO regression tests after validation; implementation owns host/ship code. No broader persistence rewrite.

## Implementation ownership and validation

Implementation owns src/sim/fleet.js (new), inventory/world/host/ship wiring, ships catalog, client fleet interface, README and tests/fleet.test.js. QA owns docs/qa/ and tests/qa-*.test.js; reviewer owns docs/design-reviews/. No overlapping edits, commits, pushes, or deployment.

Test five-cap and currency rollback; two same-class IDs; preserved cargo layouts, condition and distinct fittings through repeated switches and JSON restart; no sea switch/acquisition; class-change yard bypass; exact one deployed loss and reserve/stash conservation; pending-sinking reconnect and repeated callbacks, including a damaged/equipped/cargo-loaded parked starter whose possessions and condition survive owned-ship death exactly once; starter loss repeated without grants; paid beginner fittings lost; active legacy migration and reserves without duplicated gear, idempotence, legacy overflow; actual equipment effects; takeover and recent-hit regression. Exercise UI capacity/active/per-ship summaries and acquisition/select buttons. Run focused and full suites; independent QA and final systems conformance required.

Playtest handoff includes PC-001 plus PC-002, verified full playable URL (not an inventory fixture), 3–5 trials, known issues and feedback on beginner weakness/capacity. Local startup previously stalled on file reads: resolving/verifying startup is still a current handoff blocker, not proof of gameplay failure. No next milestone without the user's personal feedback.

## Revision history

* r1: Revise, docs/design-reviews/PC-002-r1.md.
* r2: Corrected owned-loss recovery to preserve parked starter; specified typed pending-loss marker and crew/resource conservation during refit. Verified assets/manifest.js reports 3 sloop guns per side; light battery load is 3 × 1.2 = 3.6 of 6 tonnage, leaving 2.4 for fittings. Default beginner loadout fits.

## Implementation evidence (in progress)

Accepted r2 decision: docs/design-reviews/PC-002-r2.md. Implemented src/sim/fleet.js, world/inventory ownership routing, starter class, per-vessel Fleet interface and active identity, same-class yard guard, condition-preserving refits, Host takeover checkpoint ordering, and recent-hit serialization. Explicit resumed-raid inside=false makes the lifecycle flag consistent. The profile fleet saves its simulation clock so docked recent-hit timestamps remain meaningful across process restart.

Designer focused fleet suite: 6/6 pass. Existing inventory/content:20/20 pass before the explicit inside flag correction; rerun in progress. Initial combined run:35 total,33 pass and2 QA TODOs; QA-001 assertion passes, QA-002 had a false-versus-undefined state assertion while correctly preventing extraction, addressed by explicit false. QA owns verifying both and removing TODOs. Independent fleet checks requested. A migration comparison was adjusted to distinguish ephemeral simulation actor ID from the stable vessel ID; possessions and stable vessel IDs remain unchanged across restart.

The earlier full-game loading stall eventually cleared and reached the online hideout. Dedicated review server is being restarted on8080 to verify the fleet build; do not certify playability from the earlier PC-001 session. No trader code has been added. PC-003 remains scoping only until the fleet milestone is personally reviewed.

## Accepted r3 service addendum — implemented

Acceptance: docs/design-reviews/PC-002-r3-service.md.

Independent QA-003 confirms new spare-spars fitting otherwise retains zero usable spares. Add an explicit **Recrew & provision · 35 gold** action in the active vessel pane, home-only, when crew is below crewMax or fitted jury capacity exceeds available spares. Flat35 equals a repair kit; insufficient funds or no missing resources reject without charge. Fill crew to its equipment-derived maximum, clear wounded count (those survivors are included in full crew, not additional future recruits), and set spares to fitted stats.jury. This does not heal hull/rig/guns/pumps/rudder, remove leaks/water/fire, change ammo/reload/cooldowns, or reset recent-hit protection. Restrict to own safe hideout, non-sinking and no pending loss. It creates no item, sellable charge, or fleet hull. Fit/switch/reconnect never performs this action automatically. Display current crew/max and usable spare count, and state newly fitted extra quarters/spare spars may need provisioning.

Existing damage-gated home Patch/refit behavior already replenishes crew/spares; leave that explicit existing route unchanged and disclose it. The new action is an optional predictable healthy-vessel route, not a claim all replenishment costs35. This is a bounded usability fix, not a new supply economy. Existing spar charges remain vessel resources while parked; without the fitting, jury recovery must remain gated by fitted stats.jury, so removing the fitting cannot leave an active effect. Re-equipping retains any unconsumed charge but does not create one. Provisioning never exceeds fitted capacity.

Tests: first fit plus service gives functional crew/spare capacity, no-op/poor/sea/pending-loss rejection preserves gold/resources; remove/re-equip, switch and reconnect do not refill consumed spare or missing crew; service changes only promised resources and charges once (a repeated request with no missing resources is a no-op); spare cannot produce a sellable item; unfitted spars cannot repair a mast. Update relevant catalog descriptions to mention explicit home provisioning.

### r3 implementation verification

Eight designer fleet/service tests pass, including actual repaired jury mast after provisioning, failed unfitted recovery, no resource restoration by cycles/switch/reconnect, parked vessel isolation, and payment/no-op/sea/poor/pending-loss checks. Ship save state now also retains mast hit points and jury/wound/remount progress; old saves restore optional fields only when present. The explicit service price is shared by UI and simulation. New catalog descriptions explain provisioning.

Combined full suite after r3: **43/43 pass, zero TODOs**, including six independent fleet tests and former QA-001/002 as ordinary assertions. Independent service-specific retest and final design conformance remain pending. Full-game verification is being repeated against the restarted current code, not a stale build. No trader implementation is included.

### Independent final QA

Report: docs/qa/PC-002-verification.md. Combined45/45 pass, no failures/skips/TODOs. Independent fleet/service8/8, including actual jury recovery across fresh-world restart and exact service field isolation. QA-001/002/003 resolved by tested behavior. Browser fixture checks capacity/select/provisioning; full-game verification and final systems verdict are separate remaining handoff gates.

Final systems acceptance: docs/design-reviews/PC-002-implementation.md. Independent45/45 final suite and resolved QA-001/002/003 are accepted evidence. Remaining gate: verify full playable access, then personal user review; no trader code before that gate.

Playable smoke verification completed at http://127.0.0.1:8082/?name=FleetReview: online fresh beginner8-cell hideout, Fleet0/5 capacity and offers, launch into raid and extract back home. Screenshot and consolidated handoff: docs/content/PC-002-personal-review.md. Slow source-file reads are avoided by a temporary local in-memory static proxy, not a gameplay change. Paused for personal feedback before PC-003 implementation.
