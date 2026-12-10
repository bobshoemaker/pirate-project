# Gameplay QA plan

Owner: Gameplay QA chat. Scope: `docs/qa/` and dedicated `tests/qa-*.test.js`. Do not modify gameplay, item catalogs, pricing, art, or the designers' documents. Preserve existing working-tree edits. No commits, pushes, merges, or deployment.

## Bounded workflow

1. Record working-tree state, read current README introduction, GAME_PLAN, applicable instructions and current proposal/review. Current user scope overrides CLAUDE.md's older merge rule.
2. Run existing checks before adding tests. Use fresh in-memory profiles, temporary server DATA_DIR, and a distinct browser origin; never use the user's 8091 session/save.
3. Exercise gear → launch → loot → extract → sell plus failure/recovery. Check rectangular packing, rejected edge/overlap/swap operations, equipment ownership/capacity, consumables, trader arithmetic, migration, normal reconnect, session takeover, and resolution retries.
4. Use real browser pointer/keyboard actions for interface evidence. Label fixtures explicitly. Simulation, isolated UI, full-game play, and crash/disk tests are different evidence levels.
5. Report stable QA IDs, severity, steps, expected/actual, affected files, evidence, and limits. Known broken expected-behavior tests use explicit TODO markers; passing exit status does not mean they are fixed.
6. Send implementation defects to content designer and balance/decision findings to systems designer; send report to both. Test accepted implementations independently, without replacing systems conformance review. Stop after handoff or bounded retest.

## Coverage and release confidence

High priority: conservation of ownership; safe stash on loss; no free gold loop; last live state on reconnect; extraction restrictions survive saves. Medium priority: footprints, capacity shrink, category rejection, usable zero-money recovery, honest feedback. Later live observations: five salvage and five combat attempts, five fresh starts, duration, supplies, cells/value in/out, losses, loot blocked by insertion order, next purchase. Do not infer those observations from generated loot values.

Outstanding baseline follow-up: real online restart/crash windows, multiple-tab WebSocket takeover, full-game drag/sailing/combat/extraction, mobile/touch, accessibility, every equipment effect in combat, and full route timing/balance. See BASELINE-2026-12-09.md for what was actually tested.
