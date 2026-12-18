# Choosing a voyage

Compare the [1280 × 720 chart](chart.jpg), [900 × 620 chart](compact.jpg) and
[departure into The Sound](deployed.jpg). These are browser captures from isolated profiles.

## What to check

1. At the shipyard, press V. Preview another destination with the pointer or arrow keys.
   The red check and the destination on **Review loadout** stay on the selected voyage.
2. Click the destination or press Enter. Confirm its name and numbers, then review the loadout.
   **Change map** returns to the selected pin. Escape closes the picker.
3. On an empty starter ship, check the ammunition warning. Pack 24 rounds, then choose **Set Sail**.
   Check the map, clock and ammunition after deployment.

The browser pass covered all six pins, keyboard preview and selection, changing maps, closing
the dialog, packing ammunition and launching The Sound. Its clock started at 15 minutes and
the ship had 24 rounds. No touch device was used.

## Maintaining the chart

The overview uses Natural Earth coastlines from the installed world-atlas package.
Run `node tools/build_voyage_chart.mjs` when the map bounds or resolution change. The tool
generalizes the coast to a 1715 chart-maker's strokes: tune `COARSE`, `KEEP`, `NARROW` and
`STRAITS` there, not the modern data.
The generated spans in `assets/voyage-chart.js` are drawn with the game's chart palette.
Keep the CSS aspect ratio in sync with the generated width and row count.

The chart's pictures (ships, sea monsters, beasts, a dragon, hills) are real engravings of the age, from Blaeu's
wall maps of Africa and Asia (Visscher, 1657; Library of Congress, public domain). Each crop is in
`tools/chart-engravings/`; `python3 tools/build_chart_engravings.py --preview out.png` cuts it out by the
outline or seed points in `PICTURES`, sets its width in screen pixels and writes `assets/chart-engravings.js`.
`paintChart` doubles the chart and lays them over it at one screen pixel to the pixel: those at sea by screen
pixel (`AT_SEA`), those ashore by longitude and latitude (`ASHORE`). Keep them clear of the pins, their
captions and the names, and quieter than the seals. Take a new picture from a period chart, not a new drawing.

For a new voyage, define its bounds, traffic, sites and size in `src/sim/maps.js`.
Check the short label in `src/client/voyagemap.js` and pin clearance at both widths.
The briefing in `src/client/departure.js` rates enemy presence by standing pirates and patrols.
Loot value uses the midpoint of site budgets plus typical merchant cargo. These ratings are
relative to the current roster. Revisit their thresholds when tuning traffic or adding maps.
Keep exact spawn counts and reward estimates out of both the chart and the review.

Run `node --test tests/voyage-chart.test.js tests/departure.test.js` for focused coverage.
