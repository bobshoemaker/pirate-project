# PC-005 — First item batch

Nine new items: five supplies, each with one clear job, and four valuables.
Icons borrow the placeholder art (`iconFor` / the `icon` field) until each item gets its own.

## Supplies (consumables, Inez Salcedo · Quartermaster)

| ID | Name | Cells | Buy | Tier | Effect |
| --- | --- | --- | --- | --- | --- |
| `oakum` | Tar & oakum | 1×1 | 30 | I | All leaks stop. No hull, no cooldown. Needs a leak. |
| `sailcloth` | Sailcloth bundle | 2×1 | 50 | I | Every standing sail to at least 60% hp. Fallen masts untouched. |
| `buckets` | Sand & fire buckets | 1×1 | 40 | II | Fire out at once; fires start ×0.25 as often for 30 s (`dousedLeft`). Not at home, no stacking. |
| `medicine` | Surgeon’s chest | 1×1 | 70 | II | Crew + ceil(15% of complement), capped at the complement. Only at sea (recrew at home costs 35). |
| `powder` | Fine corned powder | 1×1 | 60 | III | Shot power ×1.2 for 45 s, broadside and chasers (`powderLeft`). Not at home, no stacking. |

Rules live in `CONSUMABLES` in `src/sim/inventory.js`: `blocked(ship, home)` gives the refusal
(the server says it, the inventory greys out **Use** and shows it as a tooltip), and `apply(ship)`
does the work. Timers are on the ship, saved through `state()`, and cleared at the hideout.

## Valuables (loot, sold to Old Tom)

| ID | Name | Cells | Sells | Gold/cell |
| --- | --- | --- | --- | --- |
| `doubloons` | Pouch of doubloons | 1×1 | 110 | 110 |
| `silver` | Silver ingots | 2×1 | 190 | 95 |
| `rum` | Cask of rum | 2×2 | 90 | 22 (bulky: a greed check) |
| `idol` | Golden idol | 1×2 | 450 | 225 (rare jackpot) |

## Where they come from

`bonusLoot(source, roll)` makes one extra roll for each crate, on top of the unchanged `raidLoot`:

- **Merchant ship:** rum 18%, silver 12%, doubloons 8%, oakum 14%, sailcloth 10%.
- **Pirate ship:** doubloons 22%, powder 12%, buckets 10%, medicine 8%, idol 4%, rum 8%.
- **Wreck:** doubloons 10%, oakum 12%, sailcloth 8%. That adds about 11 gold of loot a crate, so near-home wrecks stay modest.

The expected extra sale value is under 70 gold a crate for ships and under 20 for wrecks (tested).
`crateLoot` puts a dense valuable (80 gold or more a cell) ahead of the base loot, so an automatic
search takes it before the fruit. Rum goes last.

Item sizes are now data: an item's `size: [w, h]` overrides the footprint rules by kind.

## Not done yet

- Their own icons. Several items share a placeholder icon, so the name is on the tooltip and in the inspector.
- No hotkeys for using supplies: they are used from the inventory, as the repair kit is.
- Live balance has not been tested in play.

Tests: `tests/items-pc005.test.js`.
