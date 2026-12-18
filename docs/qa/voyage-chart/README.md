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

The chart carries no pictures: the owner found both drawn sprites and engravings taken from period charts
sat apart from the map. What ties land and sea together is the grid (meridians and parallels every fifteen
degrees, the Line and the tropics) and the rose's rhumbs, ruled across both in `paintChart`, fainter
ashore and broken only by the inked coast.

For a new voyage, define its bounds, traffic, sites and size in `src/sim/maps.js`.
Check the short label in `src/client/voyagemap.js` and pin clearance at both widths.
The briefing in `src/client/departure.js` rates enemy presence by standing pirates and patrols.
Loot value uses the midpoint of site budgets plus typical merchant cargo. These ratings are
relative to the current roster. Revisit their thresholds when tuning traffic or adding maps.
Keep exact spawn counts and reward estimates out of both the chart and the review.

Run `node --test tests/voyage-chart.test.js tests/departure.test.js` for focused coverage.
