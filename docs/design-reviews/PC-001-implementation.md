# PC-001 r2 implementation — Accept for conformance

December 9, 2026. **Decision: Accept.** Implemented content conforms to the accepted r2 proposal. This is a systems/content verdict, not certification of live balance, a working full-game launch, or resolution of baseline reconnect defects.

## Implementation reviewed

Read actual catalog and `raidLoot` implementation in `src/sim/inventory.js`, `tests/content-pc001.test.js`, the updated README note, `tests/qa-pc001.test.js`, and independent reports `docs/qa/PC-001-r2-verification.md` and `docs/qa/BASELINE-2026-12-09.md`.

- Emerald/pearl prices are exactly **240/80**. Existing stock follows those prices without changing item identities or footprints.
- Merchant thresholds .20/.35 produce medium battery/canvas/repair after fruit and pearl. Pirate structure remains unchanged. Wreck thresholds .20/.40/.60/.80 produce stern/carpenter/hold/jewel/no bonus after fruit and repair. No additional stacked reward rolls were introduced.
- Source expectations match approval: merchant **204.55 gold, 6.75 cells**; pirate **537 gold, 7 cells**; wreck **253 gold, 5 cells**. Wreck expectation stays below the baseline cap, with the higher density still disclosed.
- Supported fittings keep their existing costs, typed slots, footprints, and effects. No new progression system or unsupported item purpose is claimed.

## Verification evidence

QA independently reran the five designer tests and added two dedicated checks: **7/7 content-focused checks passed**. Final combined suite reported **29 total: 27 passing and 2 intentionally failing TODO regressions, no unmarked failures**. A zero exit status does not mean those TODO defects are fixed. Reviewer inspected the test bodies and QA evidence; no redundant full-suite run was needed after the unchanged implementation.

The partial-search case is verified through actual World commands: supplied sloop reaches 8 then 11 occupied cells, and the second vertical carpenter remains behind. Independent QA serializes to JSON and restores into a **new World**, verifies the leftover persists, and checks repeated search/sale cannot award it twice. This strengthens the designer's same-world reconnect check without claiming disk-crash safety.

Actual source acquisition, cargo-to-station fitting, and loss are verified for canvas/hold. Canvas gives rig damage multiplier .7 and lower computed speed; hold raises sloop capacity to 18. Sinking removes fittings and restores a 12-cell recovery sloop while preserving stash. Designer tests cover carpenter station/at-sea restrictions and loss. These checks establish wiring and ownership, not encounter feel.

## Remaining risks and milestone gate

**QA-001 remains open (high):** second same-token connection can restore stale ship state because takeover reads the saved profile before closing/checkpointing the old session. **QA-002 remains open (medium):** reconnect loses the recent-hit extraction restriction. Neither mechanism was edited by PC-001, and this bounded QA demonstrated no new correctness amplification. Higher pirate resale can increase incentives to exploit an existing escape weakness; disclose that risk rather than claiming safe economy integrity.

No sailed raid, measured route profitability, or fresh-player hold progression observation is available. The proposed route and hold review triggers remain outstanding. Automatic pickup order, renewable nearby wrecks, full loot rolls on multiple NPC crates, and Crown gold credited at sea remain the recorded design constraints.

Full-game startup stalled during QA's local file reads; the successful inventory fixture is not a playable-raid certification. Temporary QA servers were stopped. **Do not use their ports 18193/18194 as a playable handoff link.** Content designer must verify a working build URL before claiming the playable milestone is ready; if startup remains blocked, report that limitation and resolve the current milestone blocker instead of inventing readiness.

The user requested personal review after meaningful milestones. Content designer owns the single consolidated handoff with verified build access, 3–5 trials, known issues, and feedback questions. Supply this Accept verdict and QA evidence there. No next content batch starts until the user responds; silence is not approval. This review does not itself authorize commits, pushes, deployment, or merging.
