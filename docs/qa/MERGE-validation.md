# Extraction milestone integration

Integrated `631a47c` with default branch `52f1769`, retaining the newer maps,
regional ship classes, boarding, individual broadside reloads, audio, and cove rendering.

The fleet, item grid, consumables, and five traders now share the same profile
across the private Caribbean and private map voyages. A successful map extraction
preserves the deployed vessel's cargo and condition. Sinking, abandonment, and an
interrupted map voyage lose the deployed vessel; parked vessels remain safe.
Captured prize ships have a separate response field from the owned hideout fleet.
Legacy reload saves migrate to both cannon banks, while newer independent timers
remain independent. Previously saved regional ships remain owned after migration.

Validation:
- 67 automated checks passed, including the existing 60 milestone checks.
- Added integration coverage for all class capacities, legacy saves, voyage
  supplies/extraction/loss, and real WebSocket isolation/takeover/return-home flows.
- All source and server JavaScript passed syntax checks; no conflict markers remain.
- Browser smoke: online hideout, item grid, five-trader directory, and fleet panel.

This verifies integration and regression behavior, not long-term economy pacing.
The broker's reviewed catalog remains sloop, brig, and frigate. Additional regional
classes remain available through existing debug and migration paths; their inventory
uses a generic deck illustration where dedicated artwork does not yet exist.
