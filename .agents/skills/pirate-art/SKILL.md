---
name: pirate-art
description: Build and verify pirate-project voxel ships, sails, sea and island shaders, salvage, equipment and inventory art. Use for visual changes to these assets.
---

# Pirate art

Start at the repository root. Read [Art style](../../../docs/ART_STYLE.md) and inspect the closest live asset.
The checked-in Python generators and WebGL renderer are the source of truth. No personal skill installation,
private folder or previous chat is required.

## Pick a reference

Start with the [integrated gameplay captures](../../../docs/qa/sea-fidelity/README.md)
for the current frigate, floating loot, island and shipyard with the HUD visible.

Open the example closest to the requested work. The right **Study** panels and **Proposed** rows are design
references. The **Current** panels record the earlier look. Use source palettes for exact colors. The screenshots
illustrate silhouettes and contrast, and the staged scenes omit the live HUD and chart terrain.

- [Brig at gameplay scale](references/brig.jpg) shows the wake, salvage contrast and shore transition.
- [Frigate close up](references/frigate.jpg) shows the sail edges, rigging, timber and rail highlights.
- [Sloop in a reef channel](references/sloop.jpg) shows how a smaller hull reads beside islands.
- [Loot and 48 px cells](references/comparison.png) and [salvage from four angles](references/salvage.png)
  show how a large gem, separated pearls, fruit above a crate rim or a bright lid can identify an object at a glance.

## Build only the affected family

From the root, use Python 3 with NumPy and Pillow. One way to isolate the tools in a POSIX shell is

```sh
python3 -m venv "$(pwd)/../pirate-art-venv"
. ../pirate-art-venv/bin/activate
python -m pip install numpy Pillow
```

Choose the relevant command below. Run generators sequentially because they update shared manifests.
For a change to a shared ship helper, include every affected class in the comma-separated list.
Use the keys in `CLASSES` in `tools/build_assets.py`. Regenerate the matching outputs whenever you change a model.

```sh
# Three classic hulls
python tools/build_assets.py --ships brig,frigate,sloop
# For shared hull or sail changes, use this complete list instead
python tools/build_assets.py --ships frigate,brig,sloop,trader,schooner,fluyt,galleon,xebec,dhow,junk,piragua,brigantine
python tools/build_assets.py --scenery
python tools/build_assets.py --flotsam
python tools/build_assets.py --poi
```

For sea or live coastline shading, follow the [gameplay rendering map](../../../docs/ART_STYLE.md#gameplay-rendering-map).
Shader-only changes require a browser reload. A scenery bake alone cannot change chart-generated beaches.
For a supply, substitute the registered ID for `fruit` in both passes. See the
[inventory recipes](../../../assets/inventory/README.md) for equipment.

```sh
python tools/build_supplies.py --only fruit
python tools/build_supplies.py --icons --only fruit
```

## Check the result

Use the commands that match the changed assets. The world check expands each named hull to its rigs and fittings.
It checks atlas sizes and visible content, including declared tag maps. The inventory checks also inspect both
icon orientations and their declared bounds. Inspect the diff for missing or unrelated files.

```sh
python .agents/skills/pirate-art/scripts/check.py world brig frigate sloop
python .agents/skills/pirate-art/scripts/check.py world island_a island_b island_c rocks_0 rocks_1 rocks_2 flotsam_crate
python .agents/skills/pirate-art/scripts/check.py supplies fruit rum jewels pearls
python .agents/skills/pirate-art/scripts/check.py equipment upgrade_stern
git status --short
node --test tests/fitlook.test.js tests/equipment-art.test.js
```

Use Node 18+ and install dependencies with `npm ci` in a fresh checkout. Run `npm test` for integration.
For a disposable browser session, choose an unused port and start the server in a separate terminal.

```sh
DATA_DIR="$(mktemp -d)" PORT=8126 npm start
```

Open `http://127.0.0.1:8126/?name=ArtReview` with the chosen port. Check the relevant views below.

- **Ships** — Open Inventory (I), drag the portrait through a full turn and compare plain and fitted gear.
  Start a voyage (V). Check the bow, stern, broadside and diagonal under way. Set and furl sails (W/S).
  Check the flag, crew, shadow, rig pivots and fittings while turning. Look for clipping and disappearing pixels.
- **Sea and land** — At default zoom and farther out, cross open water and sail past a coast. Look for seams,
  distracting glints and false obstacles. Verify shore contrast, smoke, the aiming reticle and floating cargo.
  Check the browser console for WebGL errors. Compare frame times in matched scenes before making performance claims.
- **Loot** — Compare neighbors in the ledger at normal size. Rotate the item, check stack counts and verify the
  in-world object against deep and shallow water where applicable.

Show matching before and after views, give the exact commands and identify untested conditions.
Keep changes to collision, item stats, prices and loot rules separate unless requested.
