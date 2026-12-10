# Inventory sprites

Created for this project with image generation and Daniel White’s [sprite-stacking skill](https://github.com/danielwh2/sprite-stacking/blob/main/skills/sprite-stacking/SKILL.md).

`source/items.png` is the original four-view asset sheet. `source/*-views.png` contains native-proportion orthographic inputs. `*-slices.png` stores horizontal, ground-first RGBA layers; dimensions are in `manifest.json`. `*-check.png` shows the rendered angle sweep and readability check. The inventory loads baked `*.png` icons and `*-deck.png` backgrounds, so it introduces no additional runtime canvas or rendering pipeline.

Rebuild with `python3 tools/build_inventory_assets.py` (Pillow and NumPy). The vendored slicer is MIT licensed; its attribution is in `tools/sprite-stacking/LICENSE`. Thin jewelry and hull panels use projected edge profiles derived from their top silhouette to preserve holes and panel area. Crew icons use a near-front baked view to keep faces legible. Decks are baked from the existing game ship atlases with masts cropped above deck level.
