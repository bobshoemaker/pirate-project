# Inventory pictures

Supplies and equipment are voxel models, built in code in the same timber and iron palette as the ships, and baked into
the pictures the inventory shows:

- `tools/build_supplies.py` models the supplies (round shot, chain shot, grapeshot and planks, in three sizes each) into
  `assets/supplies/`.
- `tools/build_equipment.py` models the equipment (the seven gun batteries and the hull, rigging and gun fittings) into
  `assets/equipment/`. Each model is the size of its footprint in the hold, 18 units (36 voxels) to a cell, lying as it
  is stowed.

`--icons` on either bakes each model twice here, as stowed (`<item>.png`) and turned a quarter (`<item>-turned.png`), and
records both views' sizes in `views.js`, which the inventory uses to stand the picture in its cells. Both tools add to
`views.js` and keep what is already in it. Rebuild with (Pillow and NumPy):

```bash
python3 tools/build_equipment.py && python3 tools/build_equipment.py --icons
```

`tools/build_supplies.py` models the trade goods too (iron, mahogany, pine tar, fruit, sugar, spices, silk, indigo, cacao,
rum, tobacco, emeralds, pearls, silver). `--only name,name` builds or bakes just those, keeping the rest as they are:

```bash
python3 tools/build_supplies.py --only rum,silver && python3 tools/build_supplies.py --icons --only rum,silver
```

The other pictures here (`repair.png`, the shared `cannon.png`, `hull.png` and `crew.png` icons
for equipment that has no model yet, and the ships' `*-deck.png`) are kept as they are; the pipeline that made them has
been removed, and they are to be replaced by models in turn.
