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
Run `node tools/build_voyage_chart.mjs` when the map bounds or resolution change.
The generated spans in `assets/voyage-chart.js` are drawn with the game's chart palette.
Keep the CSS aspect ratio in sync with the generated width and row count.

For a new voyage, define its bounds, traffic, sites and size in `src/sim/maps.js`.
Check the short label in `src/client/voyagemap.js` and pin clearance at both widths.
The briefing in `src/client/departure.js` counts standing pirates and patrols, lane traders
and plunderable sites. It excludes random escorts, treasure convoys and undiscovered camps.
The gold range sums the site budgets across the map. It describes available loot before
trading or raiding, with no prediction of what a ship will extract. Update the solo label
if the server starts placing multiple players in one voyage.

Run `node --test tests/voyage-chart.test.js tests/departure.test.js` for focused coverage.
