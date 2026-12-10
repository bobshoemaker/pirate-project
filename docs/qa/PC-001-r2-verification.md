# PC-001 r2 — Independent QA verification

December 9, 2026. **Result: bounded correctness checks pass; live route balance remains unverified.** This is QA evidence for the systems review, not a replacement for its conformance decision.

Compared accepted scope in `docs/design-reviews/PC-001-r2.md` with current `src/sim/inventory.js` and designer tests. Jewelry prices are 240/80. Merchant thresholds are .20/.35, pirate .50; wreck thresholds .20/.40/.60/.80 give stern/carpenter/hold/jewel/no bonus, retaining fruit and repair first. New source availability uses existing item IDs, footprints, prices and equipment effects. No persistence fix is included in these catalog/table changes.

## Checks run

`node --test tests/content-pc001.test.js tests/qa-pc001.test.js`: **7/7 passed**, no TODOs. Five designer checks were independently rerun and inspected; two additional QA checks cover different boundaries:

- Designer tests verify exact roll boundaries and insertion order; generated mean resale/area 204.55/6.75 merchant, 537/7 pirate, 253/5 wreck; existing stock resale; fitting round trips; partial pickup; carpenter typed station, extraction and loss.
- **Independent fresh-world restoration:** carry two repairs and one boost. Search two actual World crates generated with carpenter rolls. Cargo becomes **8**, then **11** cells; second source retains exactly one carpenter. JSON serialize profile and world, instantiate a **new World**, join saved profile, and confirm identical cargo and remaining carpenter. Repeated search cannot take/duplicate it. Tick once for cove proximity, extract, unload and sell the first carpenter; repeated sale adds no second reward. This avoids relying on leftover crates in the original World map. It is an in-memory JSON restart simulation, not an OS/server crash test.
- **Independent source → fit → loss:** search actual merchant canvas and wreck hold sources, return home, equip directly from cargo. Canvas sets real rig-damage multiplier to **0.7** and reduces computed speed; hold gives **18** sloop cells. Ownership leaves cargo. Sinking returns recovery sloop at **12** cells with no fitted upgrades and unchanged stash. This verifies stats wiring and lifecycle, not measured combat damage or route balance.

Dedicated evidence: `tests/qa-pc001.test.js`. No gameplay, content proposal or other agent-owned tests edited by QA.

## Remaining findings and limits

Baseline **QA-001** (stale second-session takeover) and **QA-002** (recent-hit lock lost on reconnect) remain open, intentionally failing TODO regressions. The content patch does not modify their Host/Ship mechanisms or add a new save boundary; no new amplification was demonstrated in this bounded test. More valuable pirate loot can change the incentive to exploit existing escape behavior, which remains a design risk rather than a measured new defect.

Auto-loot still takes staples first; the tested second carpenter stays behind. Table expectations are generated value, not realized earnings. Five salvage/combat route attempts and fresh-player observations have not been performed. Full-game startup limitations are documented in BASELINE-2026-12-09.md. The inventory screenshot belongs to the baseline fixture and is not proof of a PC-001 live raid.

Final combined suite: **29 tests, 27 passing, 2 known TODO expected failures**, no unmarked failures (see final QA handoff). No claim of crash atomicity or full-game certification.

## Personal-review handoff support

Content designer owns the single consolidated playable milestone handoff after systems verdict. Do not start another batch until the user responds. QA's temporary servers are stopped; **18193/18194 are not playable handoff URLs**. Verify a working build URL separately before presenting it.

Suggested user checks once that build is running:

1. At home, load two repair kits and one boost; drag a larger item between clear cargo rectangles and try an edge placement. Valid moves should preserve ownership; invalid moves should not consume anything.
2. Launch and search wrecks. Compare the space/value of staples versus carpenter, hold, stern, jewelry, or a supply-only result. With a nearly full hold, note what remains behind; random sources may require several searches.
3. Extract and fit a recovered carpenter, canvas, or hold at its matching station. Confirm hold capacity increases by half when fitted and that fittings cannot be changed at sea.
4. Sell extracted emerald/pearl necklaces and check 240/80 gold each. Decide whether their footprint/value tradeoff feels worthwhile.
5. Only in a disposable profile, sink with fitted gear and cargo; confirm stash remains and a recovery sloop can launch without gold. Ask whether recovery feels clear enough to try again.

User feedback sought: loot-space decisions, readability of remaining source loot, and whether another voyage has an appealing next purchase. Known reconnect defects and incomplete live balance observations should accompany the handoff, not be presented as resolved.
