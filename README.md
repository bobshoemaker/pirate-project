# Pirate Project

## Inventory and private raids (current implementation)

Captains now start in their hideout with a weak beginner boat (8 cargo cells), starter supplies, and two equipment items. The Fleet tab holds up to five individually owned ships, including multiple ships of the same class, plus the beginner berth outside the cap. Buy a ship, then use **Select & fit** at home to prepare it. Each vessel keeps its own cargo, fitting loadout, grid positions, and damage while parked. Only the deployed vessel is lost on sinking; reserve vessels and stash remain safe. Losing an owned ship returns you to your existing parked beginner boat unchanged. Losing the beginner itself resets it with free light guns but no replacement cargo or fittings. Ships cannot yet be sold or scrapped. Legacy active ships retain possessions; other previously unlocked hulls become separate light-gun reserve ships without duplicating stored gear. Press **I** or click **Inventory** at any time. At home, buy supplies, move items between the safe stash and cargo, fit owned equipment, and buy/select larger ships. Items occupy rectangular footprints: supplies/pearls 1×1, fruit/fittings 2×1, crew 1×2, and large cannons/valuable jewelry 2×2. Sloops have 12 cargo slots and 5 upgrade stations, brigs 24/7, and frigates 36/9, plus a main cannon battery each. Hold upgrades add 50% cargo slots. Equipment tonnage and category restrictions still apply. Drag owned fittings from the stash or cargo onto matching stations over the boat, or click an item and then a destination. Drag items between cargo/stash cells to move or swap them; positions persist. Click an item to use, transfer, or sell it. The Merchant and Fleet tabs handle purchases.

There is no free roaming on the Caribbean any more: your cove is home, and you only put to sea on a voyage. At the cove, **Choose a voyage** (the cove panel or the inventory's footer, or **V** or **H**) opens the voyage picker; pick a map and the active ship sails there with what is fitted and stowed in her hold. Slow near floating ship cargo or wrecks and use **Search nearby** in Inventory. Get out by a way off the map's edge before time runs out and you come home to the cove with her hold (the plunder in it as gold); sink, run out of time or leave and she is lost with everything aboard, and your beginner boat waits at the cove. Store and sell extracted plunder at home. Stash transfers and refitting are unavailable at sea. In the simulation this is the World's `freeRoam` option, off in the game; the tests switch it on to try ships at sea on the Caribbean. A captain saved at sea on the old open Caribbean comes home to the cove with her cargo.

Hull repair kits restore 30% hull and halve leaks, with a 15-second cooldown. Sail stimulants grant 25% speed for 20 seconds and cannot stack. Repair kits and speed boosts occupy one cell; larger loot and equipment span multiple cells. Crew specialists currently use the existing ship-stat upgrade system. Sinking loses the deployed ship, equipment, and cargo; the always-available beginner boat allows another attempt. At home, **Recrew & provision · 35 gold** fills missing crew and fitted spare spars without repairing damage. New quarters and spars may need this service; fitting, switching and reconnecting never replenish them. Existing damage-gated home patching can still replenish resources for free. Basic light batteries have no resale value. Existing loadouts are migrated without charging for their fitted equipment.

Profile saves retain stash, cargo, owned ship classes, equipment, active ship condition, and remaining searchable loot. Server inventory commands are written immediately; ordinary simulation progress is checkpointed every 30 seconds (15 seconds offline). Reconnecting resumes the player ship and loot, but currently rebuilds the AI population rather than restoring every ongoing AI fight. On-foot exploration remains future work. Stash capacity is currently unlimited, displayed in pages of 30 individual boxes; legacy cove storage/defences do not govern the item stash.

Old weight-based and single-cell saves migrate once: cargo exceeding the new slot capacity moves safely into the stash. Inventory art is generated and carved using [sprite-stacking](https://github.com/danielwh2/sprite-stacking); see `assets/inventory/README.md` for rebuilding.

Merchant cargo can contain heavy canvas; wrecks can contain a carpenter’s crew or extra hold, alongside existing rewards. Emerald necklaces sell for 240 gold and pearls for 80. Wreck bonus outcomes are equally likely: reinforced stern, carpenter, extra hold, emerald necklace, or no bonus beyond fruit and a repair kit. Search automatically takes items in table order while they fit; uncollected items remain at the source. These provisional content values follow `docs/content/PC-001-salvage-options.md`; live route balance remains unverified.

Run `npm test` for inventory, equipment, consumable, extraction, loss, and reconnect checks. The older shared-world design notes below describe the original engine foundation; the rules above supersede its free shipyard, shared multiplayer, and cargo-banking behavior.


A browser prototype for a shared-world pirate extraction game set in the Caribbean. Every captain sails the same sea: the real coastlines from Florida to Trinidad, nineteen ports as they stood around 1715, and the merchantmen, navy patrols and pirates that sail between them. Every captain has a cove of their own, near other captains. Take plunder at sea, get it home before someone sinks you, and choose who you serve: the Crown or the Brethren of the Coast. Who holds each port changes as players act.

Everything that stands up out of the water (ships, cays, rocks) is drawn with **sprite stacking**: each object is a strip of flat top-down slices that the game rotates, squashes and lifts one pixel at a time, so it reads as 3D from any angle without drawing any angles by hand. The method and slice-strip format follow [danielwh2/sprite-stacking](https://github.com/danielwh2/sprite-stacking). The land of the big islands and the mainland is not stacked. It is sculpted in the shader as a height map, in the same palette as the cays.

## Where it's going: a raid-and-extract game

The direction has changed. The shared open sea below is the prototype the game grew out of. The game it is becoming is an extraction shooter in the style of *Escape from Tarkov*, at sea. These are working notes, not settled design.

**The loop.** Fit out at your hideout, pick a ship from your fleet, and sail into a raid: one of a set of separate maps, each a session shared with a handful of other players and NPCs. Find loot, fight for it, and get out through an extraction point before time runs out. What you bring out is yours. Sink or fail to extract and you lose the ship and everything aboard her. Between raids, sell, refit and build up the hideout.

**Maps.** Each map is its own bounded stretch of water and coast with its own layout, loot spots, NPCs and extraction points (some always open, some conditional or one-off). The first six are in: see [Voyages](#voyages) below. They are reached from your cove with V, and the haul comes home as gold.

**Ships and the fleet.** A ship as built is plain timber and canvas; paint, gilding, flags and sail emblems are cosmetics to earn or buy. Ship design stays central: distinct classes with different roles, and a wide choice of guns and upgrades that trade against each other (tonnage, speed, handling, firepower, hold). A player owns a fleet, not just one ship, and picks which to risk in each raid. A good ship is worth protecting, so the gear you take in is a real decision.

**Capturing ships.** Board a beaten enemy and you may take her as a prize (this is in: see [Boarding and prizes](#boarding-and-prizes)). A prize is sailed by an NPC crew and follows you. Extract with her and she joins your fleet (for now she is sold for prize money). Lose her on the way out and she's gone. That makes boarding a risk-and-reward choice in itself: a prize is valuable, but it is slower to bring home and another thing to defend.

**Inventory and hideout.** Gear, cargo and loot as items in a stash and in each ship's hold, and the hideout as the base between raids (stores, workshops, the shipyard, the fleet at anchor). Being worked on by a separate developer.

**What carries over from the prototype.** Sailing, wind, the anchor turn, gunnery, the damage model, the ship classes, guns and upgrades, the shipyard screen, the renderer and art pipeline, the NPC sailing AI, and the cove interior as a starting point for the hideout. Floating plunder from sunk ships and the "only yours once it's home" rule already work like a small extraction loop.

**Raiding villages.** Raid maps will have villages along their coasts to raid for loot: a ship comes in, anchors off the village and sends a party ashore, with the risk of being caught at anchor. So anchoring stays in (drop and weigh with F), alongside the anchor turn as a combat manoeuvre.

**What changes.** One big shared Caribbean gives way to separate raid maps and a menu or hideout between them. Ports, factions, port control and coves on a shared map may go, or come back in a different form. Gold, prices and losses need to bite: today ships are free and a lost ship is replaced for nothing.

**Open questions.**
- How long a raid lasts, how many players each map holds, and whether you can go in solo or as a crew.
- Whether a fleet can go into a raid together, or one ship per player per raid with prizes as the only extra ships.
- What loot is (cargo, guns, upgrades, crew, charts, keys to locked spots) and how it is valued.
- Whether a lost ship's gear can be insured or recovered, as in Tarkov.

## Run it

With the server (everyone who opens the page shares one world):

```bash
npm install
npm start
```

Then visit `http://localhost:8080`. Set `PORT` to change the port. Captains' profiles, their coves and the ports' allegiances are saved in `server/data/` every half minute and when the server stops.

Without a server, serve the folder as plain files (or open it on GitHub Pages) and the browser runs the world itself, with the same code, and you sail alone:

```bash
python3 -m http.server 8000
```

**The home menu.** Opening the bare address shows the menu: a name, and **Home to your cove**. Two ticks: **Debug** (on by default) and **Sail alone** (offline, in this browser). With Debug ticked the menu also lists the voyage maps to go straight to, skipping the cove, and a ship to be swapped into on arrival; each map card lists its size, climate, length and the local shipping its waters bring, and the ship card shows the class's numbers. The choices are remembered for next time. Launching loads the page again with the session in the address (`?home&name=Anne&debug`, or `?voyage=strait&ship=xebec&name=Anne&debug`), so a session can be bookmarked or shared; the old `?sea=caribbean` means home too. A new captain first marks where their cove is on the opening chart. Going out on a voyage and coming home again reload the page the same way, under the captain's own name.

**The debug panel** (B, or the green button under the ship panel), in a session launched with it ticked (`&debug` in the address):
- **Ship:** swap into any class on the spot, the trader included, where she lies, sound, with her standard guns. A playable class is saved as her loadout. The server refuses this when it runs with `NO_DEBUG=1`, as it does spawning enemies.
- **Boarding:** a crippled merchantman, warship or pirate (35% hull, 60% crew) put right alongside you, matching your speed, ready to board with T.
- **Map:** reload on any voyage map, or home at your cove, in the same ship, name and flags. Leaving a voyage this way gives it up.
- **Main menu:** back to the home menu.

`?offline` forces this mode even when a server is there, and `?lag=150` adds 150 ms each way, to see how the game feels on a slow connection. `?name=Anne` skips the menu and the opening chart, and `?region=jamaica` picks a new captain's home waters (`bahamas`, `cuba`, `hispaniola`, `jamaica`, `antilles`, `main` or `honduras`). With `?name=`, `&at=27131,11573` asks for the cove nearest that spot on the chart instead (handy for seeing a particular cove from the inside).

## Controls

| Input | Action |
| --- | --- |
| A / D or ← / → | Steer |
| W / S or ↑ / ↓ | Raise or lower the sails (furled, battle sails, full sail). The crew trims them to the wind for you |
| Q / E, or drag | Swing the camera around the ship |
| Space | Hold to lay the guns on the mouse pointer: the broadside on the side the pointer is off is trained on it (as far as the guns will reach, and a little fore or aft), and a ghostly curved plane shows the path the broadside's balls will fly through: white when that side is loaded, tinged red when an enemy ship is in its path (anyone afloat bar your own side and merchantmen that have struck), grey while it is still loading. Let go to fire it, Esc to stand down. Each broadside loads on its own, so you can fire one side and then the other. Without a mouse (and the touch button) it fires both sides square out |
| F | Drop or weigh the anchor |
| R (hold A or D) | Anchor turn: pivot hard round an anchor, which is then cut away |
| C, or 1 / 2 / 3 | Round shot, chain shot or grapeshot |
| M | The chart (Esc closes it too): the same old chart the game opens on, with a flag over each port in the colours of whoever holds it now (red for the Crown, black for the Brethren, ochre for a free port), the captains' coves, your own cove ringed, and your ship as a red pointer in a blinking ring |
| N | Sound on or off (also the button under the ship panel). `?mute` starts with it off |
| X | Fire the bow and stern chase guns, if fitted |
| J | Dump cargo over the side to run faster; J again to stop and keep the rest |
| T | Board a crippled ship alongside (see [Boarding and prizes](#boarding-and-prizes)); T again cuts the lashings and calls the boarders back |
| Y | Shipyard: change class, guns and upgrades (in a port that will have you, or at your cove) |
| H | At your cove: choose a voyage, as V does. On a voyage: put a landing party ashore at the fort, town or village you lie off (H again calls it back) |
| V | Voyages: pick a far sea to sail out to, from your cove |
| Mouse wheel | Zoom, smoothly: the view glides in or out about a fifth per notch, a trackpad zooms as finely as your fingers move, and a pinch works too. It starts at a crisp scale that suits your screen and goes from 2 to 12 screen pixels per art pixel (further out with the free camera) |
| / | Fold the list of controls (bottom left) down to its heading, or open it again. Clicking the heading does the same; the choice is remembered |
| B | Debug: change ship or map (in a session launched from the menu with the debug panel ticked) |
| K | Debug: spawn an enemy ship nearby, already coming for you (also the red button under the ship panel, top left). A pirate captain gets a navy frigate, anyone else a pirate brig, schooner or brigantine; at most six at a time. `NO_DEBUG=1 npm start` turns it off on a server |
| (button) | Debug: wind astern (the red button under the ship panel). The wind comes round to blow the way your ship is heading, for everyone on that sea, and goes on veering and backing a little from there as usual. Refused under `NO_DEBUG=1` |
| G | Debug: free camera (also the blue button under the ship panel, top left). The camera leaves the ship so you can look over the land and sea: WASD, the arrow keys or a drag pan it (hold Shift for faster), Q / E turn it, and the wheel zooms out further than usual. The ship sails on as you left her, and the panel gives the camera's latitude and longitude. G, Esc or the button again goes back to the ship |

On a touch screen the same actions are on-screen buttons.

**The HUD** is drawn on the same parchment as the opening chart, in its inks, two screen pixels to the art pixel. Each panel is framed in a slim gilt moulding (a rounded torus, a twisted cable and a fillet, with a carved rosette on a block at each corner), and the big sheets, the inventory and the chart on M, hang in a grand gilt frame like a painting's: a torus, a frieze with a running scroll and leaves, a row of beads, and a carved shell with acanthus scrolls over each corner and the middle of each side. The gilt is carved as a height field and then lit from the top left, as everything else is (`src/client/gilt.js`).

**The inventory** (I, or the button on the purse along the top) is the quartermaster's ledger in that gilt frame. The vessel's page reads left to right. On the left is her **portrait**: her real model, the slices the game stacks at sea, at twice their grain (see the fine models below), lit as the stack shader lights them and lying on the game's own water, with its swell, ripples and glitter, her shadow on it and foam along her waterline, calm in harbour and running past her at sea. Her company stands on her decks: the captain aft and her hands along her, each a carved figure with a face, fingers and buttons (see the ship's company below). Drag the portrait to turn her right round; the light stays where it is. In the middle are her **equipment slots** in a column, a row to each part of her that takes fittings: cannons, hull, rigging, guns, crew and hold, each with its sockets and what is in them. Point at a row of slots and the portrait goes in on that part of her, her sails coming in out of the way; move onto the portrait and it stays there, to be turned about; move anywhere else and it draws back to the whole of her. On the right is **the hold**, a grid of the ledger's own boxes four across, always there, so cargo is arranged without leaving the page; it lies next to the slots, so a fitting has only a short way to go between the two. Drag items to move them, and turn one a quarter round with R or a right-click (while dragging, R turns what you hold); the cells it would take are marked green if it fits and red if not. The portrait does not go into the hold: the grid is the hold, and pointing at the hold's row of slots lights the grid up instead. At home the storehouse is to the right of all that, boxes ruled in ink: drag a fitting from it onto a socket, or click it and then the socket, and what it replaces goes back; drag cargo across to the hold. The traders' portraits hang in gilt frames of their own. At sea there is no storehouse: the vessel's page keeps its shape and her notes (crew, spares, fittings, performance) stand where the storehouse was. Searching nearby wrecks and giving orders to prizes used to be on that side; both are out of the ledger for now (the rules are still in the sim, and `src/client/prizes.js` still draws the prizes' section). (`src/client/inventory.js` is the ledger; `src/client/shipstack.js` is a small WebGL renderer for the model and the water; `src/client/shipview.js` is the portrait's camera; the rules for turning items are in `src/sim/inventory.js`).

- **The compass** (top right) is a ship's compass painted pixel by pixel: a mahogany ring, a brass bezel with a cable moulding and rivets, and a parchment card with an inked rose under glass. The card turns with the camera, so its north points the way north lies on the screen, and it swings and settles when the camera turns. The red pointer on the bezel is her heading; the dotted blue line is the wind, arrowhead downwind. The little house on the ring is home and the anchor is the nearest port that will have you. On a voyage they give way to the nearest way out: a green arrowhead on the ring with a dotted green bearing across the card, and a green ring round the card while she is holding inside one and being counted out. There are no words on it; the red point of the rose is north. Hovering it gives her heading in degrees, and on a voyage which way out it points to and how far. The distance home is on the arrow at the screen's edge while home is out of sight. Beside it, the wind vane: a gust of wind and a bold arrow the way the wind blows on the screen, coloured by how foul it is for her heading: white with the wind abeam or behind her, going redder as she comes up towards it, full red when she is head to wind (sails shaking, barely moving). Hovering it gives where the wind blows from and her point of sail. Under it, on a voyage, the time left counting down, red and blinking in the last two minutes. The free camera's latitude and longitude show there too while it is out.
- **The way home.** While your cove is out of sight, a red arrow on a ring round your ship points to it, with the distance.
- **The ship's panel** (top left) has a shipwright's plan of her, bow up. The hull is washed green, ochre or red by its strength, water rises in the hold, the masts are coloured by their canvas (a red cross for one gone over the side), and the pumps, the rudder and every gun are shown, a gun in red when it is off its carriage. Beside it each part has a bar and says in words what it is doing to her: the sails give her speed, the water says whether the pumps are keeping up or how long before she sinks, the rudder how well she turns, the pumps how fast they bail, the fire whether it is spreading or being put out, the crew whether she is short-handed. A line at the bottom says the one thing most worth knowing, such as "Taking water faster than the pumps clear it", and the chip by her name sums her up: seaworthy, damaged, on fire or sinking.

## The Caribbean

The map is the Caribbean from 90°W to 59°W and 8°N to 28°N, drawn from Natural Earth's coastlines (`npm run chart` rebuilds `assets/chart.js`) at 4,000 art px to a degree of latitude (`SCALE` in `src/sim/chart.js`), so a frigate is a speck beside Cuba. At full sail it takes about 40 minutes to cross from Belize to Barbados, and 7 or 8 to run from Port Royal to Tortuga. Around 2,400 cays and rocks lie off the coasts, the same for everyone. The trade wind blows from the east-north-east and wanders slowly round.

**The land.** The big islands and the mainland are drawn in the same style as the ships and cays, at the ships' double density, and inked round their coasts like the cays. Their coasts come from the chart. Inland, everything is generated from noise, so it is the same for every captain and costs nothing to send.

- **Coasts** run from wide white beaches to sheer cliffs and back, gradually. Where a stretch of coast is only a little cliffy, the land behind the beach rises as dunes and low earth banks. Where it is cliffier, the banks steepen into bluffs and then walls, and the beach narrows to a strip of shingle with fallen rock at the foot.
- **Cliff faces** are lit by which way they face. They show strata, ledges, cracks, a sunlit brow and a wet foot. They are grey rock in some places and warm limestone in others, with creepers and moss hanging from green tops. Earth banks turn to rock where they stand tall.
- **Hills and mountains** rise inland, with outcrops in scree, high grass and bare peaks.
- **Rivers** wind down to the sea in valleys of their own, with mud banks along them. They are drawn by the water shader, calm, with ripples, reflections and the banks' shadows. At the mouth they take on the sea's colour, swell and surf.
- **Country:** wet country grows dark jungle, broadleaf trees and bushes; dry country is open scrub with bare patches; in between are meadows with flowers. Each shades into the next.
- **Palms** lean out over the beaches, and boulders lie on the sand and the hillsides. Trees, cliffs and hills cast shadows away from the sun.
- **Coves:** each captain's cove is drawn as a sketch of its inside, let into the real shore: a lagoon shaped like its bay, the arms of land either side of its mouth, its sea stacks as rocks offshore, and its buildings round the lagoon. The ground is cleared and levelled only under and just around the buildings, fading out into the country about, so the woods, palms and hills run right up to them. Near a cove the coast isn't roughened and has no cliffs or rivers.

The land is only worked out around the camera. The terrain shader (`TERRAIN_FS`) paints a terrain map around it, two texels per art pixel. Each texel holds the ground height in half pixels, the top and bottom of any canopy above it, the material (sand, grass, scrub, earth, rock, river, mud, flowers…) and the kind of canopy (tree, bush, palm, trunk, boulder). The map is double-buffered and repainted a few rows a frame as the ship sails, so painting never stalls a frame. The land shader then marches each land pixel down through the heights, half a pixel at a time like the ships' slices, to find the first thing it hits. It shades that thing's top or side and traces towards the sun for shadows. It works at twice the art resolution, and since the land doesn't change from frame to frame, what it draws is kept in a ring: a texture counted from a point fixed in the world, wrapping round, so as the camera moves only the strip coming into view is worked out (`Renderer._landRing`); turning the camera, or a cove changing, starts it afresh. The water isn't worked out under anything that covers it. Its broad, smooth parts are worked out first into a small **wave field**, one texel per art pixel (`WATER_FIELD_FS`, `Renderer._waveField`): the swell's slope and height, how far its crests stand up towards the camera, how lively the sea is there, the seabed and the clouds' shadows. The water then shades every screen pixel from that, blended between texels, and spends its own time only on what is finer: the wind ripples (whose slope is worked out with them, not by sampling them three times), the sun's glitter, the reflections, and foam and caustics only where there can be any. At a typical scale of four screen pixels to the art pixel this costs about what the old half-resolution water did, at full sharpness. A machine that can't draw into float textures shades all of it per pixel instead (`WATER_FS`). If the frame rate still suffers, the waves shed detail first, then the land drops to one texel per art pixel, and only then is the water alone shaded at three quarters, then half, of the canvas's resolution and blended up under the ships and land, which stay sharp (`COMPOSITE_FS`). It does the same if a 4096-texel map can't reach far enough past the screen.

**Ports.** Each port leans one way or the other, from all pirate to all Crown. Past a point it changes hands, and its fort opens fire on the other side's ships that come within range. Port Royal (the Crown) and Tortuga (the Brethren) are strongholds that never fall. The rest start out:

- **The Crown:** Port Royal, Havana, San Juan, Cartagena, Bridgetown, Santo Domingo, Portobelo
- **The Brethren:** Tortuga, Nassau, Roatán, Île-à-Vache, Belize
- **Free ports:** Willemstad, St. Thomas, Saint-Pierre, Santiago de Cuba, Riohacha, Port of Spain, St. John's

Slow to a stop within a few hundred yards of a port that will have you and the harbour panel opens.

**Plunder and extraction.** A ship that goes down leaves her cargo floating on the water. Sail over it to haul it aboard, up to what your hold takes. It is only yours once it is sold in port: if you are sunk on the way, your hold floats free for whoever comes by. Your gold is safe once banked.

**Choosing a side.** You start unaligned. In a Crown port you can accept a **letter of marque**; in a pirate haven you can **sign the Articles**. Every choice you make in port moves that port:

- **Selling cargo.** A port held by a side deals only through it. At a free port you decide: declare the cargo to the Crown's customs (85% of its value) or fence it to the smugglers (all of it). Either way the buyer gains sway over the port. Your own side pays 10% more.
- **Spending gold.** Pay the garrison, or stand the taverns a round, for 100 gold: a direct push for your side.
- **Sinking ships.** Sinking an enemy near a port pushes it your way. The Crown pays a bounty on pirates.
- **Piracy.** A Crown captain who fires on merchantmen or on the Crown's own ships is declared an outlaw for five minutes. Crown forts and the navy treat outlaws as pirates.

Switching sides costs your standing with the side you left. NPC fights don't move the ports: only captains do.

**The opening chart.** The game opens on an old chart of the West Indies, painted in the game's own pixels: parchment, hand-coloured coasts, rhumb lines, compass roses, a cartouche and a sea serpent. The coasts are the game's own, inked with a wobble, so they're roughly right rather than exact. First, though, comes **Who are you, captain?** over the darkened chart: a name, and where you hail from (see below). Then a new captain marks the chart where they want to live. The mark snaps to the nearest free cove, and the card says which waters those are, how far it is to the nearest port and who holds it, and how many captains live nearby. Other captains' coves show as dots. "Let the wind decide" leaves the choice to the server. A returning captain sees their own cove marked instead. On a phone the card says the game is best played in a desktop browser, though the touch buttons work. The chart is drawn in `src/client/opening.js`.

**Where you hail from.** Six origins, each a card with its flag, home port and a line about it: the Royal Navy (Portsmouth), the London docks (Wapping), the West Country (Bideford), the colonies (Boston), Spain (Cádiz) and France (Saint-Malo). Choosing one plays that captain giving an order, so you choose by ear, and from then on your captain gives every order in that voice: a crisp naval officer, a Cockney, a broad Devon roar, a colonial American, or English with a Spanish or French accent (with the odd "¡Fuego!" or "En avant!"). Above the cards, **Your captain is: A man / A woman** picks whose voice it is; every origin has a woman captain too. It is not a side: a Spaniard can take the Crown's letter of marque or sign the Articles like anyone else. The origin is saved with the captain's profile, so it follows you to another browser. A returning captain goes straight to the chart, where the card says where they hail from with a Change link. A captain who has never chosen is asked once. The origins are in `src/sim/origins.js` and the screen in `src/client/hail.js`; `?origin=french&voice=f` picks one when testing with `?name=`. The chart on M in the game is the same one, with what is happening now marked over it.

**Your cove.** The server gives a new captain the free berth nearest their mark. Each cove is a berth on the shore, and belongs to one of seven regions: the Bahamas, Cuba, Hispaniola, Jamaica, the Lesser Antilles, the Spanish Main or the Bay of Honduras. There are some 1,250 sites along the coasts, each with up to three berths, for about 3,700 in all. They are kept clear of ports and cays and of the edge of the world, and berths whose yard would stand on dry land are handed out first. With no mark (or with `?region=`), the server picks a free berth in the region about 1,200 art px from the nearest captain who has played in the last week, so neighbours are close enough to meet but not on top of each other. In an empty region it picks the berth nearest its middle. A cove whose captain hasn't come back in two weeks is given up for someone else (the strongroom stays with the captain).

You put to sea from your cove, and a fresh ship waits there when you are sunk. Lie still off it and the cove panel opens:

- **The warehouse** holds 3,000 of cargo to begin with. Stow your hold there, or take it back aboard to sell in port. It can be raided.
- **The strongroom** holds only 400 to begin with, but it belongs to you, not the cove: nobody can touch it, and you keep it (and how far you built it) if the cove is given up.
- **Patch her up.** Your own carpenters make her whole aloft and patch the hull up to 70%, for nothing. A better careenage mends her further.

**Going ashore.** Lie still off your own cove and press H (or "Go ashore and build" in the cove panel). You take her in through the rocks to a hidden anchorage. What it looks like depends on where your cove is on the chart: a cove on a small cay is a whole little island round its lagoon, and one on the coast of a big island is a stretch of shoreline running off the edges, rising inland in terraces. Each is a bit different, with its own bay, hills, sea stacks and rope bridges, a stream and falls where the ground is high enough, and the same bright grass, grey rock, sand, round trees and palms as the islands at sea. While you are ashore your ship is off the open sea, so nobody can find or attack her. You can't go in with an enemy within about 450 px, in a fight (hit in the last 30 seconds), on fire or raiding. Ashore there is no helm: WASD, the arrow keys or a drag pan the camera, Q / E or a drag with the right (or middle) button swing it round freely as at sea, the wheel zooms. Click a building to pick it out. The panel on the right has the stores and the shipyard, and H, V or "Choose a voyage" opens the voyage picker: the only way out to sea now (the open Caribbean is closed; see [Voyages](#voyages)). Every captain starts ashore here.

**The build bar.** Ashore, the works are in a bar along the bottom of the screen, in tabs: Stores (warehouse, strongroom), Defences (battery, palisade) and Shipwright (careenage); 1, 2 and 3 switch between them. Each building has a card with its picture at its next level, its present level, and what the next costs in gold and time; a green dot marks one that already stands. Hover over a card for what the building does, what it does now and after the next level, and why it can't be started if it can't. The bar also shows the job in hand and its clock. Click a card for a building that isn't built yet to place it. Click one that stands (or click it on the ground) to pick it out: a card at the top left gives its level and effects, the upgrade button, and "Move or turn it".

Buildings stand wherever they fit, facing any way. Placing puts the building on the pointer with an outline, gold where it fits and red where it doesn't. A click sets it down. To turn it, press where it should stand and drag the way it should face, then let go (hold Shift to snap to 15°); or use R and T, which turn it one way and the other: tap for 15°, hold to turn smoothly. Esc puts it back. A building that stands can be picked up: pick it out, then drag it on the ground to somewhere else and let go (if it doesn't fit there it goes back), or hold R or T to turn it where it stands. A building needs its ground on one terrace, or on two side by side (the ground under it is cut down or built up to the level of most of it), a cell back from the water (two on the beach), off the stream and the bridge ends, not too near the edge of the view, and not on another building. It can go in the woods: the trees under it, and any whose crowns would reach over it, are felled when it goes up. Every cove has a clear yard above the bay with room for all the works. Your ship lies in the bay drawn at half her size at sea, to match the hills and buildings, and every bay has a way out to the open sea wide enough for her. A careenage needs a beach behind it and its seaward end in the water. The server checks every placement. Seen from the sea, each building stands round the cove's lagoon on the same side of the bay as you put it inside, so other captains can tell your cove from the water. Moving is free; a building can't be moved while work is in hand on it. The walls stand inside the cove as a gatehouse.

**Building up your cove.** "Works at your cove" in the cove panel (or the panel ashore) lists the works. Each building has levels that cost gold and take time. Your people do one job at a time and carry on while you are at sea or logged off, and you are told when it is done. Everyone can see what you have built, because each building is drawn at its level, and scaffolding goes up where work is in hand.

| Building | Starts as | Level 1 | Level 2 |
| --- | --- | --- | --- |
| Warehouse | Timber shed: holds 3,000 | Warehouse: 6,000 (600, 3 min) | Warehouses and crane: 10,000 (1,800, 8 min) |
| Strongroom | Stone strongroom: 400 safe | Vaulted strongroom: 1,000 (800, 4 min) | Treasure tower: 2,000 (2,500, 10 min) |
| Battery | One gun: 2 shot every 4 s at a raider | Two guns: 2 shot every 2.5 s (700, 4 min) | Four guns: 4 shot every 2.5 s (2,000, 10 min) |
| Palisade | None: a raid takes 20 s and carries off 40% | Stockade: 30 s, 30% (500, 3 min) | Stone wall and gate: 45 s, 20% (1,500, 8 min) |
| Careenage | Beach: patches her hull to 70% | Careening beach: 85% (600, 3 min) | Slipway: as good as new (1,800, 8 min) |

Building everything costs about 12,800, some 25 good prizes. The numbers live in `src/sim/bases.js`. `BUILD_SCALE=0.05 npm start`, or `?buildscale=0.05` offline, makes every job twenty times quicker, for testing.

**Raiding.** Lie still off someone else's cove and you can send a raiding party ashore. The panel shows how well stocked their warehouse looks and what walls it has. The party needs 20 seconds (longer behind a palisade) with you lying still within a couple of hundred yards, while the cove's battery fires on you. Sail off or sink and they come back empty-handed. If they make it, you carry off 40% of the warehouse (less behind a palisade), up to what your hold takes. A raided cove is left alone for half an hour. The owner is told while it happens if they are on, and when they next come aboard if not. Crown captains don't raid the Crown and pirates don't raid the Brethren. A Crown captain who raids anyone but a pirate is declared an outlaw.

**The NPCs.** Ninety merchantmen ply the trade routes between the ports that will trade with them, carrying cargo (see [Trade routes](#trade-routes)). Twenty-six navy frigates patrol the waters round the Crown's ports and hunt pirates. Thirty-six pirate brigs, schooners and brigantines cruise between ports, lying in wait on the lanes and preying on the trade. They sail by the same rules as you: they tack to get upwind, keep off the rocks, and bring their broadsides to bear. A merchantman runs if attacked and fires back, but she is easy prey; anyone fired on remembers who did it. Sunk or arrived, they are replaced.

**Beaten NPCs give up.** A pirate or a warship brought below about a third of her hull has had enough. A pirate beaten by a captain strikes her colours and can be plundered like a merchantman; a warship, or a pirate that has struck once already, breaks off and runs, and keeps out of trouble for half a minute or so before she hunts again. An escort that breaks off leaves her charge. They also don't gang up: a patrol or a pirate leaves a ship that another of her kind is already fighting, unless that ship fires on her too.

**Taking a merchantman.** Merchantmen sail shorthanded and deep, at 85% of the speed of the same class in a captain's hands, so even a war canoe can run one down. Her crew is paid to carry cargo, not to die for it. A ball that splashes within about 60 px of her counts as a shot across her bows, so even a miss tells her she is under attack. Once she is hit hard (hull under 85%, a fifth of her crew down, or her rigging badly cut up), or the ship that fired on her closes to within about 130 px, or hangs within gunshot (170 px) for about eight seconds, she **strikes her colours**: she hauls down her pennant, furls her sails and lies still with her guns silent, and her label reads "Struck her colours". Come alongside (within about 60 px, at no more than a slow drift) and your people swarm aboard and carry her cargo across, about 70 gold's worth a second, until she is empty or your hold is full. Pirate NPCs plunder struck merchantmen the same way. Stripped, or left alone for a minute and a half, she makes sail again; one that has struck once runs for it next time rather than strike again. You can still sink her instead, but her cargo then floats as crates, and part of it is lost.

## Voyages

Your cove on the Caribbean is home; a **voyage** is the only way to sea. It is a raid on another sea: you sail out in the ship you fitted at the cove, plunder what you can, and get out before time runs out. If you sink, stay too long or leave, the ship and her haul are lost. If you get out, the plunder goes straight into your purse and you come home to the cove. Press V (or H) at your cove, or use **Choose a voyage** in the cove panel or the inventory, to pick one; when it is over, **Home to your cove** takes you back. Each map is a real stretch of coast somewhere else in the world, drawn from the same Natural Earth coastlines at its own scale. Each has its own climate: drier, cliffier country and bluer water in the Mediterranean, no palms and grey water in the north, a greenish estuary at the Pearl River. Each also has its own stone for its forts and its own style of house.

| Size | Minutes | Captains | Maps |
| --- | --- | --- | --- |
| Small | 15 | up to 4 | The Strait of Gibraltar; The Sound (Kronborg and Helsingborg) |
| Medium | 25 | up to 6 | The Mouth of the Pearl River (Macao and the Bocca Tigris); Île Sainte-Marie (Madagascar's pirate coast) |
| Large | 35 | up to 8 | The Cyclades; The Strait of Malacca |

- **What is there.** Each map has its real forts and towns on the real shore:
  - **castles** have 8 guns and are worth the most;
  - **forts** have 4 guns;
  - **outposts** have 2 guns;
  - **towns** and **villages** have no guns, and will deal with you in peace (see below). There are three to five villages on each map, and one or two market towns.

  Inland, the country is dotted with farmsteads, hamlets and the ruins of old watchtowers. They are only scenery, out of reach from the sea: a seeded scatter (`placeHamlets` in `src/client/poi.js`), the same for everyone on the same map. Each stands on the ground as the land shader raises it (`groundHeight` in `src/client/coast.js` works out the same heights), in a clearing of its own, with no wood or river through it.

  Merchantmen run the map's trade routes between the ways in and out (and in to a harbour or two), some of them under escort. Patrols beat round the forts, and raiders hunt the trade, and you.
- **Local shipping.** Each map draws its ships from the classes that belong in its waters (`waters` in `src/sim/maps.js`, `classesIn` in `src/ships.js`):
  - carriers trade: traders, fluyts, galleons, junks and dhows. A galleon carries twice a trader's cargo and a fluyt 1.6 times.
  - the handy and fast raid: sloops, schooners, xebecs, brigantines, brigs, dhows and junks.
  - the big and well-gunned patrol and escort: frigates, galleons, brigs, xebecs and junks.

  So xebecs sail the Strait and the Cyclades, junks and galleons the Pearl River, and dhows and junks Madagascar and Malacca.
- **Towns and villages, in peace.** Lie within hail of one, hove to or at anchor, and its panel offers:
  - **Trade:** sell what is in your hold (a village pays 45% of an item's worth, a town 60%; they won't buy guns or treasure), hire its men (22 gold a man in a village, 16 in a town), and have the carpenters patch her hull 10% at a time (a village up to 70%, a town's yard up to 90%).
  - **Explore:** send a party of six to look about, once per place: 20 s at a village, 28 s at a town, and she must lie there meanwhile. The party comes back with something: goods from the market, news of a wreck (marked on your chart), young men who want to see the world, a night ashore that puts your wounded back on their feet, or gold for news of the shipping. Everyone in sight sees the boats go in and the party walk among the houses, the people going about their business.
  - **Raid:** H as before. Once you have raided a place, it will never deal with you again, and one that has been carried is a burnt-out ruin. The rules are in `src/sim/settlements.js`.
- **Wrecks and castaways.** Two to four derelicts (by the size of the map) lie about each map when it starts, and more turn up every two or three minutes, clear of the lanes: hulls riding low and down by the head, their masts shot away, wreckage drifting round them. Bring her alongside, heave to, and send the boats across (14 s) for the cargo and coin still aboard; a picked-clean wreck goes down. Castaways drift with the wind on rafts of planks, survivors of a wreck, and of about half the ships that sink. Sail right up to them slowly and they come aboard and sign on, as far as she has berths. Left too long, they are lost. The rules are in `src/sim/salvage.js`.
- **Hover to see what is there.** On a voyage, rest the pointer on any point of interest (a fort, a town or village, a hamlet inland, a wreck, castaways, a way out) and it is outlined in a thin line of soft gold, just where it is drawn, with a card saying what it is, how far off it is, and what can be done there.
- **Forts.** A fort fires on any captain within its reach. Batter it from the water: shot that lands on the shore in front of its walls counts too. Once it is silenced, land a party.
- **Landing.** Lie within a few hundred yards of the site, hove to or at anchor, with at least 30% of your crew, and press H (or the panel's Raid or Land button). The storm takes 22 to 50 seconds by the size of the place, and the fighting ashore costs crew. Drift off, or fall below a fifth of your crew, and the party is thrown back. When it succeeds you carry off the plunder, up to what your hold takes. A village's men sign on with you, and a fort's freed prisoners join your crew. A landing raises the alarm, and the nearest patrol that isn't already fighting comes for you, one at a time.
- **The fight ashore** is shown to everyone in sight: two voxel rowboats pull in from her side, four men at the oars of each, to a beach in view (one facing the camera, so its cliffs don't hide it), the party jumps out with a battle cry and goes at the villagers (or what's left of the garrison) with cutlasses and muskets, the village's women and children run inland, smoke goes up from the houses, and a man falls for every hand the fighting costs you. The defenders go down in step with the storm, the last as the place is carried; then the party carries the plunder back to the boats (or runs for them if it's thrown back) and rows home alongside, the chests stowed aft. Musket shots, cutlass clashes, the battle cry, the boats and the villagers' alarm are all placed where they happen, over the raid's own din. `src/client/raid.js` stages it; the server only says who is ashore, when they fall and how it ends.
- **Getting out.** The green rings at the edge of the chart are the ways out. You come in on one, so they only open once you have stood out from it. Then hold her inside any ring for 10 seconds and she is clear away. The green arrowhead and bearing on the compass point to the nearest one (no arrow on the sea itself), a green ring round the card shows she is being counted out, and the time left counts down beside the compass.
- **Other captains** sail the same sitting: the server starts one per map and fills it until it is full or 40% of its time has gone. They come in by the way in furthest from anyone already there. A sunk captain's haul floats as crates for whoever gets to it first.
- **Your record** (voyages made, escapes, plunder, best haul) is kept with your captain and shown in the picker.

`?voyage=<map id>` goes straight to a map, and `&offline` sails it alone in the browser. `&minutes=3` shortens a voyage offline, for testing. The maps live in `src/sim/maps.js`: frame, ways in and out, sites with their longitude and latitude, trade routes and traffic. `npm run chart` rebuilds their coastlines into `assets/maps/` along with the Caribbean, and `node tools/build_chart.mjs strait` rebuilds just one.

## Sound

Every sound in the game is generated with ElevenLabs, not synthesised: effects and ambiences with its sound-effects model, the fanfares with its music model, and the crew's voices with its speech model. That comes to about 70 kinds of sound in some 200 takes, and 14 looping ambiences. Nothing plays until the first click or key press (the browser's rule), and N mutes it all.

- **Guns.** A broadside goes off as a ripple of separate guns down the side. A gun close by cracks and booms and you hear the carriage run back. One far off rolls in muffled. Forts have their own heavier, echoing boom. Swivels and muskets crackle, and an enemy ball that passes close whistles overhead.
- **Hits.** Oak splintering for the hull, canvas tearing and ropes parting for the rig, a thud and spray of sand for the shore, a deep splash for a miss. A mast cracks and comes down into the sea, a magazine blows up, and a ship going down groans and gurgles as she fills. The crew cheers when you sink someone.
- **Your ship.** Canvas lets fall and fills with a thump as you make sail, and is hauled up as you shorten it. The anchor splashes and its cable runs out; the capstan clanks as you weigh. An anchor turn ends with an axe through the cable. The yards creak round as she tacks. She grinds when she runs along a shore, and when she runs into another ship oak crunches (deeper the harder the blow) and her timbers groan, or grind while the hulls scrape along each other. Fire catches with a whoosh, and the chain pumps clank while there is water in the hold.
- **Boarding.** Grapnels thud into her rail, the hulls grind together, the planks crash down and the boarders roar across. Then the melee: cutlasses clashing, pistols and muskets fired point blank, men crying out and falling on the planks, loudest near the fight. Carry her, and the crew shouts that she's ours, gives three huzzahs, the bell rings and strings, horns and drums play a short baroque flourish. Be thrown back, and they scramble home cutting the lines, to a sombre drum.
- **The crew's voices.** Three original voices made with ElevenLabs' Voice Design: a deep, gravelly captain, a booming bosun and a raspy young hand, all with a light British accent. They speak up now and then, never two at once and never the same line too often. The captain orders sail made and taken in, the anchor let go, the guns fired, "Ready about!", "Boarders away!" and "Abandon ship!". The bosun drives them at the capstan and pumps, warns of rocks and calls "Port ahoy!". The crewman reports hits, fire and a falling mast, and gloats when an enemy goes down or plunder comes aboard. You only hear them near your ship. Your captain speaks in the voice of where you hail from: each of the six origins has its own Voice Design voices, a man's and a woman's, each with its own recording of every captain line (22 lines each), and the game downloads only yours. Once you take a side, your captain speaks for it too: a Crown captain makes sail "in the King's name!" and boards "for the Crown!", a pirate runs up "the black flag" and gives "No quarter!", mixed in with the usual orders (always for the first order of a voyage, about half the time when boarding, now and then when firing). Signing the Articles or taking a letter of marque gets a line of its own, and so does being named an outlaw. Each captain hails the crew their own way in these: "gentlemen", "me lads", "me hearties", "boys", "muchachos", "mes amis".
- **The sea around you**, all looping and mixed by what is happening: the open ocean, wind in the rigging (louder with more sail set), water rushing along the hull with her speed, timbers creaking with the roll, sails shaking when she is head to wind, water lapping when she lies still, surf as you near a coast or a cay, a busy harbour near a port, the crackle of anyone burning nearby. Gulls call near land, waves slap the side and the timbers groan now and then.
- **Elsewhere.** A captain's cabin creaks under the opening chart, and a quill marks your choice. Ashore at your cove there is jungle, surf and lapping water, mallets when you set down a building and saws when you start a job. Oars take you in and out, and a bell rings when work is finished or raiders come. A raid in progress sounds faintly. Coins clink when gold comes in, the chart rustles, the shipyard's ledger turns its pages.

Each sound placed in the world is panned by where it is on the screen, grows quieter and loses its high end with distance (as sound over water does), and arrives a little after the flash. Each play picks a take at random and nudges its pitch, so a broadside never repeats one sample. The ambiences crossfade into themselves, so they never click at the loop.

`tools/build_sfx.py` holds every sound as a written prompt with a length and a number of takes. It generates them, trims the silence before each one-shot so it plays on cue, brings them all to one loudness and writes `assets/sfx/` and its manifest:

```bash
ELEVENLABS_API_KEY=... python3 tools/build_sfx.py                              # make whatever is missing
ELEVENLABS_API_KEY=... python3 tools/build_sfx.py --only cannon_near --force   # new takes of one sound
python3 tools/build_sfx.py --process                                           # re-process the raw takes, no API calls
```

Voice lines are listed in the same file with `say(name, who, *lines)`, each line a take, with eleven_v3's delivery tags such as `[shouting]`. The three voices' ids are at the top (`VOICES`), with the descriptions they were designed from.

It needs ffmpeg. The raw takes are kept in `tools/.sfx-raw/`, outside git. How loud each sound plays, how far it carries and what triggers it are in `src/client/soundscape.js`.

## Multiplayer

One server runs one world for everyone, at 30 steps a second, and decides everything that happens: where every ship is, every hit roll, every port's allegiance. The browsers only send their captain's orders.

- **Only what you can see.** Each browser gets a snapshot of the ships and floating cargo within about 1,300 art px, 15 times a second. Snapshots are binary, about 50 bytes a ship, so a captain costs around 15 kB/s. Shots, hits and splashes are sent as events to those near enough to see them, and the browser plays them out, cannonballs included.
- **Your own ship answers at once.** The browser sails your ship ahead of the server with the same code (prediction), and corrects itself quietly when the server's word arrives (reconciliation). Under 500 ms of round trip the corrections stay a few pixels.
- **Everyone else is drawn smoothly**, 150 ms in the past, between two snapshots already received (interpolation).
- **The world is cheap to run.** About 150 ships take some 0.6 ms a step on one core, so one server process has room for many hundreds of ships. A crowd in one place is the limit, not the size of the sea; see the plan below.

A player is identified by a random token kept in the browser's local storage. There are no passwords yet.

## Wind

The wind blows from one quarter and wanders slowly round it over a few minutes. The dotted blue line on the compass shows which way it is blowing and the wind vane's arrow beside it goes from white to red the harder you point into it. How fast you go depends on that: best on a reach, a little slower running dead downwind, and slowest heading into the wind. Within about 45 degrees of it the sails shake and flap and you make only about a third of your speed, but you always keep moving, so you can still get home upwind. Faster, though, is to tack: sail a zig-zag about 50 degrees off the wind (the HUD shows a star on that point of sail). That makes about 28% more progress towards the wind than pointing straight at it, enough to beat it even after the time lost turning. The yards swing round to catch the wind, each mast at its own pace, and swing over to the other side when you tack. The spanker's boom lies out to leeward and swings across when the wind gets behind you (a gybe). The pennant on the mainmast streams downwind.

## Anchor

Press F (or the anchor button on a touch screen) to let go the anchor. It drops from its cathead into the water and the ship carries on with the way she has, running the cable out against the brake and the anchor biting, until she stops or all 14 px of it is out. Then the cable fetches up: it pulls on the bow like a stiff, damped spring, so the ship is snubbed to a stop and swung round by the bow, and surges and swings a little before settling. Only her own way runs the cable out, not the wind, so a ship that has lost her way stays where she is; the wind on her bare masts eases her back only slowly against the drag of the cable on the bottom, and weathervanes her until she lies head to wind. A ship let go from a standstill moves a few pixels; from full sail she runs about her own length before she is brought up. The cable is drawn live from the cathead to wherever the anchor lies: it hangs slack below the bow, or runs out straight towards the anchor when it takes the strain. Press F again to weigh: the capstan heaves the cable in, drawing the ship up to the anchor until it breaks out and is catted back up.


**Anchor turn.** Under way, hold A or D and press R. The anchor on that side is let go on a short cable, bites at once and holds the bow, and the ship's way swings her stern round it: about 170 degrees from full speed, about 120 from half. Then the cable is cut and the anchor is left on the bottom. It is the fastest way to bring your broadside round on a ship chasing you, but it costs most of your speed and an anchor, and a ship carries only two.

## Ships and upgrades

Press Y in a port that will have you, or at your own cove, to open the shipyard (the port and cove panels have a button for it too). Pick a class, its guns and its upgrades, and see what they do to her numbers before you fit out. The world doesn't stop while it is open. The yard won't refit a ship that is damaged (have her repaired or patched first), on fire, sinking or in a fight, or one with more cargo aboard than the new hold takes. Your loadout is saved with your captain on the server, and every new captain starts in a standard frigate.

| Class | Hull | Crew | Guns a side | Tonnage | Upgrade slots (hull, rig, guns, crew, hold) | Price (at risk, standard guns) | Best for |
| --- | --- | --- | --- | --- | --- | --- | --- |
| War canoe | 35 | 26 | 1 light | 6 | 0, 1, 1, 2, 0 | 600 (700) | Boarder: boards any ship at any hull, her men fight 30% harder; paddles keep her at half speed whatever the wind, even dead into it; turns on the spot; muskets and swivels built in; a few good hits sink her |
| Sloop | 45 | 20 | 3 light | 10 | 1, 1, 1, 1, 1 | 1,500 (1,800) | Scouting and running: fore-and-aft rigged, so she points about 45° off the wind (square-riggers manage 55°), and turns half again as fast as a frigate |
| Schooner | 55 | 28 | 4 light | 13 | 1, 2, 1, 1, 1 | 2,500 (2,900) | Raiding: the fastest ship on a reach and to windward (fore-and-aft rigged, 10% faster than the rest), turns well, two rig slots; a light hull |
| Xebec | 55 | 55 | 5 light | 15 | 1, 1, 2, 2, 1 | 3,200 (3,700) | Corsair work: three lateen sails, sweeps that keep her moving at a third of her speed in any wind, a big crew and swivels built in; a thin hull |
| Dhow | 60 | 26 | 2 light | 12 | 1, 1, 1, 1, 2 | 2,400 (2,600) | Trading under sail: two lateen sails that point well, a good hold (1,080), light handling; barely armed |
| Brigantine | 60 | 32 | 4 light | 15 | 1, 2, 1, 1, 1 | 2,800 (3,200) | Privateering: square sails on the fore, a fore-and-aft main, so she works to windward better than a square-rigger and runs better than a sloop |
| Brig | 70 | 35 | 4 medium | 18 | 2, 1, 1, 2, 1 | 3,500 (4,300) | The all-rounder |
| Fluyt | 85 | 30 | 3 light | 20 | 2, 1, 1, 1, 3 | 4,500 (4,800) | Hauling: 1,920 of hold, more than twice a frigate's, and three hold slots; slow (82%) and clumsy, few guns, a small crew |
| Junk | 90 | 45 | 4 medium | 20 | 2, 1, 1, 2, 2 | 5,500 (6,300) | Holding on: bulkheads built in (holes let in 40% less water) and battened sails that take 25% less from shot; points like a fore-and-aft rig; a big hold (1,200); slowish (90%) |
| Frigate | 100 | 60 | 5 medium | 26 | 2, 2, 2, 2, 1 | 8,000 (9,000) | Hunting: the most guns and the crew to work them, but costly to lose |
| Galleon | 150 | 90 | 6 heavy, on two decks | 36 | 3, 1, 2, 2, 2 | 14,000 (16,100) | Slugging: the stoutest hull and heaviest broadside afloat and a big hold (1,680), but the slowest (74%) and clumsiest ship there is, and a fortune to lose |

The price is what the hull and rig cost; guns and upgrades are priced on top, and the total is what she puts at risk. The shipyard shows each class's price, where she comes from and the waters she sails. Refitting is still free: charging for ships waits for the fleet and hideout work, which will decide what a player owns.

The merchantman is a twelfth class, the trader, for NPCs only: a deep hold, thin planking (hull 55) and a small crew (20), slow, with three light guns a side. The navy sails frigates with gunlocks; the pirates sail brigs with medium guns, or schooners or brigantines with light ones, all with swivel guns.

**Built-in traits.** Some classes come with things other ships fit as upgrades, without using a slot: the war canoe's muskets (as marines), swivels and boarding (`boarder`: she boards at any hull and her men fight 30% harder), the xebec's swivels, the junk's bulkheads and tougher sails. The war canoe and the xebec have oars (`oars` in `src/ships.js`): the share of her speed she makes whatever the wind, so she can go straight into it.

**Waters.** Ships come from different seas and different peoples, so each class lists the waters she belongs in (`WATERS` and `classesIn(water)` in `src/ships.js`), for raid maps to fill themselves with ships that fit:

| Waters | Classes |
| --- | --- |
| Caribbean and the Spanish Main | war canoe, sloop, schooner, brigantine, brig, fluyt, frigate, galleon |
| Atlantic coasts | sloop, schooner, brigantine, brig, fluyt, frigate, galleon |
| Mediterranean and the Barbary Coast | xebec, brigantine, brig, frigate |
| Indian Ocean (Red Sea, Arabia, India, Madagascar) | dhow, fluyt, junk, frigate |
| South China Sea and the Indies | fluyt, junk, galleon |

The trader sails all of them. Any class can still be fitted out anywhere in the shared world as it is today.

**Telling them apart.** A ship as built is bare timber: tarred below, a black wale, oiled upperworks, a scrubbed deck, plain canvas, and a red pennant at the masthead to show the wind. Her class shows in her outline, her rig and what she is built of, so you can tell what is coming from her shape alone:

| Class | Outline | Timber |
| --- | --- | --- |
| War canoe | Tiny, an open dugout full of paddlers, one small spritsail | A bare log, a matting sail |
| Sloop | Short, one mast, a big fore-and-aft mainsail and a square topsail | Pale cedar upperworks |
| Schooner | Long, low and narrow, two masts raked aft with big fore-and-aft sails, a small square fore topsail, a long bowsprit | Pitch-dark from rail to waterline |
| Xebec | Long and narrow, overhanging at both ends with a beak, three lateen sails (the foremast raked forward), a row of oars | Pale Mediterranean pine |
| Dhow | A long raked stem, a high square stern, two lateen sails on masts raked forward, no bowsprit | Teak over a limed white bottom |
| Brigantine | Two masts: square sails with a topgallant on the fore, a big fore-and-aft mainsail | Mid oak |
| Brig | Two masts, all square sails, a spanker, a boat on deck | Dark oak |
| Fluyt | Short and broad, sides leaning in to a narrow deck, a tall rounded stern, square sails on two masts and a lateen mizzen, decks stacked with cargo | Light oak |
| Junk | A flat transom bow with an eye on each side, a high stern and great rudder, three unstayed masts with ribbed lugsails | Dark camphor, tanned red-brown sails |
| Frigate | Three masts with topgallants, a gun deck of lidded ports below, a boat on deck | Oak |
| Galleon | The biggest: towering castles fore and aft, a beak, two tiers of lidded ports, a lateen mizzen | Old dark oak |

Every hull has a sheer (the rail sweeps up to the bow and the stern), a rounded transom that rakes aft over the rudder, an arched taffrail, planking that follows the sheer and has weathered plank by plank, weed along the waterline, a deck worn pale down the middle, and ratlines and backstays on the stayed masts.

**Cosmetics.** Decoration is not part of a ship as built; it is to be earned or bought. The builder can dress any hull in a paint job (`PAINT_JOBS` in `tools/build_assets.py`: the frigate's red and gold, the brig's black and ochre, the fluyt's green upperworks and so on), gilding on her carving, an ensign at the gaff and an emblem on the mainsail (`dress` in `build_ship`). None of that is in the game yet: it needs a way to own cosmetics and to draw a dressed ship. The merchantman alone still wears her company's livery (blue hull, striped sails, a yellow ensign), which is how you know a trader.

**Guns.** Every class can carry any battery; the guns are what weigh most.

| Battery | Weight a gun | Punch | Reload | Notes |
| --- | --- | --- | --- | --- |
| Light | 1.2 | 70% | 80% | Quick and light, little use against a stout hull |
| Medium | 2 | 100% | 100% | The standard |
| Heavy | 3 | 135% | 125% | Smash hulls and masts, slow and heavy |
| Carronades | 1.4 | 160% | 100% | Terrible up close, lose their punch fast with range |
| Long guns | 2.6 | 90% | 110% | Keep their punch at range, tighter spread |

**Upgrades** fill slots and most weigh something:

- Hull: doubled oak planking (+30% hull, more glancing hits, heavy), copper sheathing (6% faster), a reinforced stern (halves the extra harm of raking), watertight bulkheads (40% less water in), chain pumps (60% faster, hard to smash), a lined magazine (fewer fires, slower to spread).
- Rigging: heavy canvas (sails take 30% less), studding sails (12% faster off the wind, slower to set), spare spars (rig a jury mast at sea once the wreck of a fallen one is cut away), chain slings (yards rarely shot away, masts stand a quarter more), tight rigging (points 5° higher).
- Guns: chase guns (X fires a long gun ahead and one astern), swivel guns (fire on their own into an enemy's crew within about 60 px), gunlocks (15% faster, tighter broadsides).
- Crew: extra quarters (+25% crew), a master gunner (reload 18% faster), a carpenter's crew (repairs faster and further: rudder to 85%, pumps to 90%), a sailmaker (patches canvas to 70% at sea), a surgeon (two in five casualties are only wounded and come back to duty), marines (musket fire into an enemy's crew within about 75 px), a bosun (sails and capstan a third faster).
- Hold: an extra hold (half as much cargo again) and a strongbox (when she sinks, a fifth of her cargo is saved and turns up in your cove's warehouse).

A hold unit is 24 gold's worth of cargo: a war canoe carries 96, a sloop 240, a xebec 288, a schooner 336, a brigantine 432, a brig 600, a frigate 720, a dhow 1,080, a junk 1,200, a galleon 1,680, a fluyt 1,920.

**Cargo weighs her down.** A full hold makes her 15% slower and slower to gather way; half full, half that. To get away from a fight, press J (or Dump on a touch screen): her people heave the cargo over the stern, a full hold in about 8 seconds, and the hold figure on the HUD flashes red while they do. Press J again to stop and keep what is left. What goes over floats astern as crates. You can't haul your own back aboard for 45 seconds, but anyone chasing you can stop to scoop them up, so a trail of cargo can buy you time as well as speed.

**Tonnage.** Guns and upgrades together must fit her tonnage, and the more of it is used the slower she sails and turns and the deeper she sits. A frigate with heavy guns and a full set of upgrades is about 5% slower than a bare one.

**Losing her.** A ship that sinks is lost with everything fitted to her; the "at risk" figure is what she is worth. For now the yard fits out another the same at your cove, and the shipyard charges nothing. Ships aren't priced in gold yet.

A loadout is just `{ cls, battery, upgrades }` (see `src/ships.js`), so it is easy to save or send over the network; `computeStats()` turns it into the numbers the game uses.

## Damage

Every hit is rolled, not fixed. What a ball does depends on four things: the kind of shot, how far it has flown, where on the ship it lands, and which way it was going. The odds live in `src/damage.js`; `node tools/odds.mjs` rolls 20,000 hits of each kind and prints the averages.

**Where it lands.**

- **Waterline:** opens a leak.
- **Side:** splinters cut down the gun crews, and the ball may knock a gun off its carriage.
- **Bulwark:** more splinters. Grape coming over the top scythes the deck.
- **Quarter:** can damage the rudder.
- **Bow:** can carry away an anchor.
- **Midships, low:** can smash the pumps.
- **Rig:** shreds canvas and sometimes shoots away a yard. Close to the mast itself, it strikes the mast.

**Going through or glancing off.** A ball has the most punch up close and about half at long range. A square hit on the side usually goes through; an oblique one may glance off for a third of the damage and nothing else.

**Raking.** A ball that comes in through the stern runs the length of her gun deck. That is about three times the casualties of a broadside hit, with a good chance of wrecking the rudder. Get across an enemy's stern and the fight is half won. The bow is stouter, but raking through it is still bloody.

What one hit does on average at 40 px (at 110 px everything is about a third less):

| | Round shot | Chain shot | Grapeshot (per ball, four a gun) |
| --- | --- | --- | --- |
| Goes through the side | 95% | 35% | 10% |
| Hull | 1.9 | 0.3 | under 0.1 |
| Leak at the waterline | 0.16 water/s | 0.01 | none |
| Crew, broadside on | 1.0 | 0.5 | 0.6 |
| Crew, raked from astern | 2.9 | 0.9 | 0.7 |
| Gun dismounted (side hit) | 20% | 2% | none |
| Rudder (raked from astern) | 59% | 10% | 1% |
| Pumps (waterline midships) | 10% | 2% | none |
| Fire | 2% | 0.3% | 0.1% |
| Through the rig: canvas | 5 | 13 | 1 |
| Yard shot away | 5% | 13% | none |

**What damage does.**

- **Hull and water.** Leaks fill the hold. The pumps keep up with small leaks and the carpenter slowly plugs holes, both faster with more crew. Water makes her sluggish and sit lower. A shattered hull (below a quarter) lets the sea in everywhere. When the hold is full she sinks.
- **Rigging.** Each mast's canvas is shot through on its own, and her speed falls with the canvas she has left (the main counts most).
- **Masts.** Every hit in a mast's rigging weakens it, much more once the canvas is in rags. A mast that is shot through goes over the side, taking its yards, sails and anyone aloft with it. The wreck drags alongside, slowing her and pulling her round, until the crew cuts it free. The jibs come down with the foremast, the spanker with the mizzen.
- **Rudder.** She answers the helm slowly, down to a third of her normal turn.
- **Pumps.** The hold clears more slowly.
- **Guns.** A dismounted gun doesn't fire. The gunner gets one back on its carriage every 18 seconds or so.
- **Fire.** Hands busy fighting it don't work the ship. A full crew puts out a small fire in about 15 seconds. A big fire, or one in a ship that has lost most of her people, keeps growing. If it reaches the magazine she blows up.
- **Crew.** Fewer hands means slower everything: reloads, sails, pumps, repairs, firefighting and the capstan.

**Repairs at sea.** The carpenter can fish the rudder up to 60% and patch the pumps up to 70% (further with a carpenter's crew). Masts, hull and canvas wait for port, unless she carries spare spars or a sailmaker.

Fights between ships of a size last a minute or two. Hull damage and leaking are scaled down from the shot table (`HULL_HARM` and `LEAK_HARM` in `src/damage.js`), so there is time to manoeuvre, cripple her rig with chain or break off and run, rather than the first holes flooding her in half a minute.

Hull is shown as a share of her strength, so the same ball takes a bigger share of a sloop's hull than a frigate's, and floods her hold faster. Grape and splinters kill fewer of a small or thinned-out crew, because there are fewer people on deck to hit.

The hit feed (top right) shows what your shots did in brown ink and what the enemy's did to you in red.

**Ramming.** Ships can't pass through each other: each hull is solid, and two that meet are pushed apart, the lighter one further. How hard the blow is depends on how fast they close and how heavy each ship is (her class, a full hold, water in her): a nudge under 7 px/s (about a knot and a half) does nothing, half speed knocks a little planking loose, and full sail stoves in her side. The harm grows faster than the speed, so speed counts most. A heavy ship shoves a light one aside and takes little herself, and a small ship takes a bigger share of her hull from the same blow. The bow is built to take it and comes off best (about half the harm); the stern is weakest and the rudder may be sprung. A hard blow also holes her and knocks men down. Both ships lose way, slew sideways and are swung round about where they were struck, and their hulls grind along each other until they part. Running into a ship on purpose is an attack, just like firing on her: she fights back, and a Crown captain who rams a merchantman is an outlaw. NPCs look out for each other's hulls and steer clear, and when two of them bump by accident it does only light harm. On the screen planks, broken timbers and splinters burst from the blow and splash down round both ships, and jets of white water and spray are thrown up out of the gap. Both ships heel and pitch away from it, and the screen shakes if it is yours. The sound is a crunch of oak, deeper for a heavy blow, with the timbers groaning after. All of it is in `src/sim/collide.js`.

**Forts** fire round shot, two balls every few seconds, at enemy ships within range. The gunners lead a moving ship by eye and often misjudge it, each salvo falls short or over by up to a tenth of the range, and the balls scatter, so a ship under way at long range is missed far more often than one lying close in. Their guns are heavier than a ship's, though, and the balls that do strike hit almost twice as hard. Lying still and broadside on, a frigate silences a fort in under a minute and comes away with most of her hull, and a castle in about a minute and a half with a third of it.

## Trade routes

Every map has its named trade routes, and the chart (M) marks them: a dotted line along each, with its name out at sea beside it.
- **The Caribbean** has eight: the Treasure Road (Portobelo and Cartagena to Havana through the Yucatán Channel), the Jamaica Road, the Windward Passage, the Island Chain down the Lesser Antilles, the Mona Passage, the Curaçao Trade, the Spanish Main and the Leeward Run. They are in `TRADE_ROUTES` in `src/sim/places.js`.
- **Each voyage map** has two to four, in its `lanes` in `src/sim/maps.js`: through the strait or the sound, and in to a harbour or a castle.

Each route runs through the places it serves, and round the land between them by the NPCs' sea routes. It is then eased into curves: long legs bow gently out to one side and the corners are rounded off, wherever that keeps clear of the land.

Merchantmen sail them both ways, but only roughly, the way real shipping keeps to a lane. Each keeps her own distance off the line on her starboard side, a few hundred px (less on the small voyage maps), so the ships going each way pass on either side of it. Her distance off swings slowly in and out as she goes. In the Caribbean a merchantman only takes a route whose two ends will trade with her: if the Brethren take a port, the routes that end there go quiet until it changes hands. Driven off her route by a fight, a merchantman makes her way back to it rather than straight for port. The pirates cruise the routes, lying in wait, and so can you.

## Boarding and prizes

Shoot an NPC ship down to **40% hull or less** and she can be boarded. Her label says "can be boarded (T)", and once she is near, a panel over the toasts gives your men against hers, the odds and the plunder she carries. Run alongside her, near and slow enough (within about 6 knots of her speed), and press **T**.

**The war canoe is a boarder.** She needn't shoot anyone down first: she can board any ship at any hull, if she gets alongside. Her men fight 30% harder than other boarders, and her built-in swivels and muskets sweep the deck as they go over. Coming in bow-on, small and quick, she is hard to hit. With a full crew she takes merchantmen every time, a pirate sloop nearly every time, a schooner four times in five, a brigantine about half the time and a brig rarely. A navy frigate throws her back every time unless the frigate is badly hurt. If she is thrown back she is lying alongside with half her crew gone and a hull that a few hits will sink.

She is brought to and loses her way over a couple of seconds, and your ship sails in alongside her. She sheers in towards her, running up fast from astern (or backing her sails if she has shot ahead), until she is level and a few yards off. Then the grapnels go over and haul the two hulls together, a few yards of water still between them. She lies alongside the way she came up: on the same heading, or bow to stern if she was heading the other way when the boarding began. Then two gangplanks run out from your rail onto hers, and your boarders, in red, file across them while her people, in blue, crowd her rail to meet them, with musket smoke across the rails. The crews fight it out on her deck in rounds of a second, and the panel shows both crews falling. However soon it is decided, the struggle on deck runs at least three rounds before it is called, so you see it. Each round, each side cuts down men in proportion to its fighting strength:
- **Men.** How many are left of each crew, after the broadsides.
- **What kind of men.** Merchant seamen fight at 0.6, a navy's crews at 1.1, pirates at 1.25, a captain's own men at 1. Marines add 35% and swivels 15%, and both sweep the deck with an opening volley as the boarders go over. A boarder (the war canoe) multiplies all that by 1.3.
- **The ships.** The sounder hull gives a big advantage, up to three to one: the battered ship's people are fighting on a wreck.

While the two ships lie lashed together neither works her great guns, swivels or muskets on the other: the crews are at grips, and the round above is all the fighting between them. Any other ship nearby can still fire on either.

Her people break once half of them are down, or sooner if they are plainly beaten. The boarders give up a little sooner, being on a strange deck. A fight lasts a few seconds, at most twelve rounds. T again cuts the lashings and calls the boarders back.

**Carried.** Everything in her hold is yours, and her stores and fittings besides (12% of what she is worth new), far more than the cargo that floats free when she is sunk. What your hold won't take stays in hers if she is taken, or floats alongside.
- **She strikes.** Her crew may surrender, the more likely the worse they were beaten, and merchantmen sooner than warships. She is taken as a **prize**: a quarter of her crew sail her under your prize master, her hull patched to swim at no more than 30%, and she follows you, keeping up whatever your speed. She keeps her own loose station, a ship's length or two astern and off to one side of your wake, wandering slowly nearer and further; a second prize keeps station further back. Near the land she closes in on your wake. She handles like a ship, not a marker on a string: her station moves smoothly, she gathers and loses way gradually, turns only as fast as her way lets her (never on the spot), and slows or bears away for a hull across her bows. When you fight (an enemy hunting you or a prize, one you have hit, one that hit you or a prize in the last 20 seconds, or the ship you are boarding), your prizes don't follow you into it: they stand off 260–340 px from you on the side away from the enemy, spread apart, and lie to there. Eight seconds after the last enemy goes they fall in astern again. She fights weakly: her guns fire at a third of their weight, and only at whoever is fighting you or her. Lose your ship and your prizes are scuttled.
- **Fought to the last.** Otherwise her crew fight to the last man, and the hulk is fired and left to sink.

**Struck first.** A merchantman or a pirate that has already struck her colours (see "Taking a merchantman" under [The Caribbean](#the-caribbean)) can be plundered from alongside without a fight, but only boarding takes her ship as well. Shoot her below 40% and board her: her people are much readier to surrender (30% likelier) and follow you as a prize. While a boarding is under way, nothing is carried across from her hold until the fight is decided.

**Thrown back.** The boarders lose men and the lashings are cut. Try again with more men or once you have shot her down further.

**Prisoners, and risings.** When she strikes, her surviving crew go below as prisoners, and two of your own men cross to guard them (fewer if you can't spare them). Each prisoner adds 12 gold of ransom to her worth. While you fight, her people grow restless. How fast depends on three things: how many of them (prisoners, plus her own hands working her at half weight) there are to each guard, how far she lies from you (from 150 px out, at their boldest by 600), and how badly the fight is going for you (your hull and your crew). Nothing stirs in the first 5 seconds of a fight, and it settles again afterwards. Half way there, the prize crew sends word: "Trouble below decks on the …", in the feed and over her name. If it goes on, the prisoners rise. They overpower the guard (those men are lost), take back her flag and run for it. At most one prize rises in a fight. She is still crippled, so you can run her down and board her again to retake her (her stores aren't plundered twice). If she gets 900 px clear of you, she has got clean away. Close in, quick fights that you are winning almost never see a rising. A long, losing fight with a well-filled prize far off usually does.

**Managing prizes.** (This section is out of the inventory for now, so no orders can be given from the client; the rules below still stand in the sim.) At sea, the inventory had a section for your prizes: each one's picture, drawn from her own slice stack, her hull, what she's worth and carries, who is aboard and a meter for how restless they are below. From there you can give orders:
- **Send 2 men** across to guard her, or **call 2 back**. Both need her within hail (250 px), and you always keep 4 men yourself.
- **Shift her cargo** into your own hold, as far as it goes. This needs her within hail, and not in a fight.
- **Set her prisoners adrift** in her boats. You lose their ransom, but there are fewer to rise.
- **Scuttle her.** This takes a second click to confirm. Her guard comes back to you if she's within hail.

**Bringing them home.** On a voyage, the prizes within reach of you when you get out go with you and are sold, with what they carry, for 20% of what each is worth new. In the open world they are condemned and sold when you sell your cargo in port. Only captains board, and only NPC ships can be boarded. The rules are in `src/sim/boarding.js`.

## How it is put together

- `index.html`: the page and the HUD.
- `src/sim/`: the simulation, shared by the server and the browser. No DOM in here.
  - `ship.js`: how a ship sails, anchors, burns, mends and runs aground; the ship classes; the wind.
  - `world.js`: the whole world: ships, cannonballs, forts, floating cargo, players' coves and raids, players' orders and port business, and the events players need to hear about.
  - `ai.js`: the NPC captains: tacking, steering clear of land and of each other, following routes, fighting and running.
  - `boarding.js`: boarding a crippled ship (the fight between the crews and its outcome), prizes following their captain, their prisoners rising, and the captain's orders for them.
  - `collide.js`: ships running into each other: solid hulls, the blow (by closing speed and weight), its harm, and the `ram` and `scrape` events.
  - `nav.js`: sea routes between any two points, by A* over a grid of open water, pulled tight.
  - `lanes.js`: the trade routes: laid out on the chart and eased into curves, each merchantman's own way along one, and finding her way back to it after a fight.
  - `chart.js`: the map's projection and the coastline's signed distance field.
  - `places.js`: the ports, their anchorages and forts, the cays, the regions and the cove sites.
  - `bases.js`: what can be built at a cove (levels, costs, times and effects).
  - `hideout.js`: the inside of a cove, made from the chart around it (`coveFor`): the terraces as a grid of levels, the bay, the stream and bridges, each building's footprint, and where a building may stand (`cove.canPlace`). Also the cove's mark at sea (`markOf`): the lagoon, the arms, the sea stacks and where each building stands round the lagoon, which the battery fires from. The server and the browser make the same cove from the same rounded inputs.
  - `maps.js`: the voyage maps: sizes, climates, the kinds of site (guns, plunder, how long a storm takes) and each map's frame, ways in and out, sites, trade routes and traffic.
  - `voyage.js`: a voyage, a World on one of those maps: where its sites and ways out stand on the real shore (`layout`, the same in the browser), the forts' guns, landings, parties sent to explore and boats sent to a wreck, the clock, getting out, and banking the haul.
  - `settlements.js`: dealing in peace at a voyage's towns and villages: their markets, hiring, the carpenters, and what an exploring party finds.
  - `salvage.js`: a voyage's wrecks and castaways: where they turn up, salvaging, picking up survivors, and news of a wreck.
  - `factions.js`: the sides, who fires on whom, and who holds a port. The `garrison` side is a voyage's forts and patrols.
  - `host.js`: runs a World for connected players: fixed-rate steps, input queues, what each player can see.
  - `protocol.js`: the messages, and the binary snapshot format.
- `src/damage.js`: the hit model, which rolls what each shot does where it lands.
- `src/ships.js`: ship classes, gun batteries and upgrades, and `computeStats()`, which turns a loadout into the numbers the game uses.
- `src/shipyard.js`: the shipyard screen.
- `src/main.js`: the browser side: input, prediction and interpolation, events, HUD, harbour panel, labels.
- `src/client/`: `net.js` (the WebSocket, or the offline world), `view.js` (how a ship looks: heel, sails, yards, wake, cable), `fx.js` (foam, smoke, spray, cannonballs, and the wreckage: planks, timbers, spars and splinters as tumbling 3D boxes), `raid.js` (a landing party ashore: the boats, the fight, the musket fire), `rowboat.js` (builds the landing boats' voxel stacks: hull, rowers in their own colours, oars through their stroke, the plunder), `coast.js` (the coast as the land shader draws it, for finding a beach, and how high it raises the ground), `poi.js` (a voyage's hamlets inland, its wrecks and castaways as they look, and what the pointer is on and its card; the renderer draws the gold outline round it), `map.js` (the chart on M: the opening chart, painted by the same code, with live marks drawn over it), `hud.js` (the ship's condition in words, bearings and distances), `hudart.js` (the HUD's pictures: the parchment, the compass, the wind vane and the ship's plan), `gilt.js` (the gilt frames: the grand one painted to a sheet's size, the slim nine-slice every panel wears, the parchment tile and a brass socket), `inventory.js`, `shipview.js`, `shipstack.js`, `prizes.js` and `traders.js` (the inventory ledger, her equipment slots, her portrait drawn from her fine model on water with her company on deck, and the hold's grid, the prizes in company with their orders, and the hideout's traders), `pix.js` (the hand-painted pixel style the opening chart and the HUD share), `hideout.js` (sculpts the inside of a cove as voxels, cuts it into tiles and makes its coast chart), `inside.js` (ashore: the camera, picking the ground, the placing outline, the build bar and the panel), `coves.js` (the coves seen from the sea: each one's mark as the land shader's coast and the buildings' stacks), `coveworker.js` (works those out in a Web Worker), `audio.js` (the sound engine: takes, panning, distance, looping ambiences) and `soundscape.js` (which sound goes with what, and how loud each ambience is).
- `src/renderer.js`: the WebGL2 renderer. Water in the air is drawn by its own shader (`SprayBatch`, `SPRAY_FS`) in half-art-pixel cells: drops are lit beads trailing a streak along their flight, the streak thinned by an ordered dither, and white water and mist are solid shaded puffs that shrink away, as the smoke does. A splash is a column of white water that leaps and collapses, a crown of drops round its foot, and foam where it comes down. Wreckage is drawn as real boxes (`BoxBatch`, `BOX_FS`): the shader casts the camera's ray through each half-art-pixel cell into the box, so a tumbling plank stays crisp pixel art and is lit in the same steps as the ships. Pieces in the air are drawn over the ships; pieces afloat are drawn under them. It paints the terrain map, draws the water masks into a small art-pixel buffer, draws the land and the sprite stacks at the canvas's full resolution (each on its own art-pixel grid), then shades the ocean under them per screen pixel.
- `src/shaders.js`: the sprite-stack shader, the terrain painter (`TERRAIN_FS`: heights, beaches, cliffs, rivers, biomes, trees), the land shader that raymarches it, and the ocean shader. The water is not sprite based: it is a wave height field shaded per screen pixel at full resolution (reflection, sun glitter, foam, see-through shallows), with the sprite stacks composited on top.
- `server/server.js`: the Node server: static files, WebSockets at `/ws`, saving. `/healthz` reports players and ships; `/regions` lists the regions and how many captains live in each; `/opening` gives the opening chart the captains' coves (positions and sides, no names) and who holds each port. `/ws?voyage=<map id>` joins that map's open sitting, or starts one; `/voyages` lists the maps and how many captains are out on each.
- `assets/`: slice strips, a matching normal strip for each (used for lighting), `manifest.js`, `chart.js` (the coastlines), `maps/` (each voyage map's coastlines), and `sfx/` (the sounds and their manifest).
- `tools/build_assets.py`: sculpts the ships, islands, rocks and every cove building at every level as voxels and writes the strips, with a finer, solid copy of each building for inside a cove and a finer copy of each ship for the inventory (`assets/hd/`). Each ship class is a spec (size, decks, gun ports, masts, sails) fed to one builder. `tools/build_crew.mjs`: carves the captain and hands who stand on a ship's decks in the inventory (`assets/hd/crew*.png`). `tools/build_chart.mjs`: builds the chart from Natural Earth. `tools/build_sfx.py`: generates the sounds.

## What's next for the shared world

This list predates the move to separate raid maps (above); some of it won't apply any more.


- **Crowds.** One process holds the whole Caribbean. If it ever fills, split the sea into regions run by separate processes with hand-over at the borders, and slow the clock locally in a huge battle rather than drop it.
- **Logging out at sea.** Today a ship vanishes when her captain disconnects; she should stay at sea, defenceless, for a while first.
- **Accounts.** Tokens in local storage are fine for a prototype; a launch needs real sign-in.
- **A database** in place of the JSON files.
- **Art for the Caribbean's ports and forts** (the voyages have theirs), and flags that show a ship's side.
- **Voyage loot into the hideout.** A voyage's haul is banked as gold in `Voyage.finish` (`src/sim/voyage.js`). That is the place to hand out items for an inventory instead.
- **Coves that grow further**: guard boats, a lookout that warns of ships nearby, a tavern that finds crew, buildings that need cargo as well as gold, upkeep, and NPC raiders who come for poorly defended coves. Raiders could also burn buildings down a level. Inside, more buildings to fill the terraces, paths between them, and a raid you could watch from ashore would make each cove more its owner's own.
- **Cove sites are numbered** in the order they are found along the chart, so a rebuilt chart renumbers them. Saved coves keep their longitude and latitude, and on loading each goes back to the free berth nearest where it stood (a save from before that is placed from `src/sim/legacy-coves.js`, the berths as they were when the world was drawn at half the scale).
- **Ships that cost gold**: today the shipyard is free and a lost ship is replaced for nothing. Pricing ships (and what losing one costs) would make the extraction loop bite.
- **Contracts in port**: escort a convoy, hunt a named pirate, carry dispatches, with rewards in gold and standing.

## Rebuilding or adding art

```bash
python3 tools/build_assets.py --preview
```

This rewrites `assets/` and saves an eight-angle check sheet to `check.png`. It needs Pillow and NumPy.

**The fine models.** The inventory shows a ship far bigger than the sea ever does, so each class also has a model at twice the grain, in `assets/hd/` (`fine` in `tools/build_assets.py`; `python3 tools/build_assets.py --fine brig,sloop` rebuilds only those). It is the same ship voxel for voxel, not a second sculpt: every voxel becomes eight, the edges and corners of anything thick are taken off and the insides of steps filled, which rounds her guns, masts and rails and smooths the stairs of her curves, and her timber is drawn in at that grain. Her side gets a seam under every strake, butts as lines and trenails at the frames; her deck gets a line of pitch between planks and nails at their ends; the bulwarks get stanchions, the masts hoops, the sails their cloths, and everything a little light on what stands proud and shadow in the creases. `build_ship` notes which voxels of the hull are side, deck, bulwark and cap rail so the right grain goes on each; cloth keeps its shape exactly, so sails set and furl as at sea. The slices are packed close in their strips (each slice's box only), and `assets/hd/<class>.js` says where each one is. These are not in `assets/manifest.js` and the game never loads them: the inventory imports a class's module the first time her ledger is opened, and falls back to the game's own model if it is missing.

**The ship's company.** At sea a sailor is a few voxels. In the portrait each is a carved figure: the "lifelike" captain of the character studies, cut from voxels half its unit and built close to a real person's proportions, with eyes, brows, fingers, coat buttons, a cockade on the tricorne. `tools/build_crew.mjs` carves them (`node tools/build_crew.mjs`, after the fine models are built; `--preview sheet.png` writes a sheet of them turned four ways). The first sailor in a class's spec is her captain, in the coat of the spec's colour (red, blue or white: the three captains of the study), at the wheel where she has one; the rest are hands, the same body in slops: shirt sleeves rolled, canvas trousers to the calf, bare feet, a kerchief or a tarred round hat in the spec's colours, standing, hands on hips, at ease or, in a top, shading the eyes. `build_assets.py` leaves the game's sailors out of the fine hull and writes where each stood, the way it faces and which figure it is as `hull.crew` in `assets/hd/<class>.js` (one who stood inside a mast steps out to port of it). The figures are packed in `assets/hd/crew0.png` to `crew3.png` at full grain, a half, a quarter and an eighth, with `crew.js` to say where each slice is; the portrait draws whichever grain comes nearest a voxel to the pixel, each figure turned the way it faces and lit by the same light as the ship. Pointing at the crew's row of slots brings the camera in on the captain.

There are twelve ship classes, each a spec in `tools/build_assets.py` built by the same code. A spec gives the hull's lines (`shape`: how full the stern, how fine or bluff the bow, `bow_min` for a flat transom bow, how far the sides tumble home), its decks, masts (`rake` leans them aft, or forward if negative, one for all or one per mast), sails, guns (`port_rows` for more than one tier of lidded ports) and deck clutter. Optional parts: `beak`, `oars`, `oculus` (an eye painted on the bow), `sprit=0` for no bowsprit, `head=False` for no figurehead, `wheel=None` for a tiller, `tops=False` and `shrouds=False` for pole masts. `TIMBER` gives each class what she is built of (sails included); `PAINT_JOBS` and `dress` are the cosmetics a hull can wear over that. Hull lines also take `sheer` (how far the rail sweeps up aft and forward), `round` and `counter` (the transom's rounded corners and its rake), `taffrail` (its arch) and `boat` (a ship's boat on skids over the hatch). A fore-and-aft sail can be a gaff sail, a lateen (`lateen=True`: a long slanting yard and no boom) or a battened lugsail (`battens`: a batten every so many voxels), and `group` says whether it sets with battle sail (A) or full sail (B). Masts are named fore, main and mizzen, so a class has at most three. Each ship is a hull plus its rigs: the yards and square sails of each mast, each fore-and-aft sail (spanker, mainsail, foresail, lateen; the last one in the spec carries the ensign) and the pennant. Each rig is its own small stack, cropped around its mast, so the game can turn it about the mast to trim it to the wind. A depth buffer lets the rigs pass in front of and behind the masts and each other correctly. In the manifest a rig has `parent` (its hull), `along` (how far forward of the hull's centre its mast stands, in art pixels), `zBase` (the slice it starts at), `kind`, `mast` (which mast carries it), `drive` (its share of her speed), `delay` and `braceRate` (when it starts setting sail and how fast its yards swing), and the slices of its sails, which the shader uses to send ripples through the cloth. A fore-and-aft sail also has `gaff` (its boom, throat and peak slices and how far aft its gaff and boom reach) and `group`: it is built flat, and the shader bellies it out to leeward and twists its head off, on whichever side the wind fills it. A hull has `hull`: its length, beam, rail heights along it, gun ports and masthead height, which the game uses for hits, guns, wake and collisions.

Every sail is built both set and furled. A third image (`*_t.png`) tags the sail voxels: which group they belong to (topsails and jibs for battle sail, courses and spanker for full sail) and how far down the sail each one is. The game reveals or hides them over about two seconds, staggered so each mast, and each sail on a mast, starts at a different moment. Sails drop from their yards and furl back up rather than switching instantly, and the ship's speed follows how much canvas is set.

The ships are built at double density: two voxels per art pixel in every direction, so they show twice the detail at the same size on screen. Islands and rocks stay at one voxel per art pixel. `res` in the manifest says which.

Slices are stored as an atlas: slices left to right, ground slice first, wrapping onto new rows after `cols` slices so that no texture is wider than 4096 px. Each slice has its nose pointing down, as in the sprite-stacking tool's strips. A strip carved by that tool (exported with `--normals`) can be used as it is: put both PNGs in `assets/` and add an entry to `assets/manifest.js` with the slice width, height and count, `cols` equal to the count, and `res: 1`.

At sea a cove is a sketch of its inside on the real shore (`markOf` in `src/sim/hideout.js`, in the cove's own frame: `x` along the shore, `y` out to sea from its shore point, inside the box `MARK`). The lagoon is the bay's ellipse at `MARK.a` world px to a cell of the inside, with the bay's arms either side of its mouth and a way out to sea; the sea stacks lie where they do from the bay inside (closer in), drawn with the `rocks_*` art and its surf; on a cay with little land round the bay, a horseshoe of ground is grown round the lagoon. Each building (`cove_<building>_<level>`, the walls `cove_gate_<level>`, `cove_scaffold` while work is in hand) stands round the lagoon in the direction it stands from the bay inside, on dry ground and clear of the others, or on a pad of ground made for it if there is none. The browser works this out in a Web Worker (`src/client/coveworker.js`, as it needs the cove's ground from `coveFor`) and hands the land shaders, for up to eight coves near the camera, the cove's frame (`scene.flats`) and a field over its box (`scene.coveFields`, two bytes a px): the coast with the lagoon let in, which the shaders blend into the chart's across the rim of the box, and how cleared the ground is round the buildings, which levels it and keeps trees off it. The land added to the chart's has short shallows, so they fade out well inside the box. The old yard and jetty art (`cove_ground`, `cove_jetty`) is no longer drawn; `YARD_CORNERS` in `src/sim/bases.js` still decides which berths have dry land behind them, and `plotAt` is only the battery's fallback.

Inside a cove the ground is laid out by `coveFor` in `src/sim/hideout.js`: it samples the Caribbean's distance field around the cove (in the cove's own frame, out to sea at the bottom) at the first scale that gives enough land, then cuts a bay round the anchorage, raises terraces with distance from the water, flattens a yard above the bay, and adds sea stacks, bridges and a stream, all from a seed made from the cove's id, so everyone sees the same cove. The browser sculpts it as voxels the first time a captain goes ashore (`src/client/hideout.js`), in the style of the islands at sea (`build_island` in `tools/build_assets.py`): slopes that step down a voxel at a time, grass that lightens with height, grey rock on steep faces, sand on the beaches, round trees and palms, and soft normals from the voxels around each one. Its tiles are drawn with `ao: -1`, which turns off the darkening at the foot of a stack. Where the land goes on past the grid (a cove on a big island), the cove's own chart carries on with it (`cove.landAt` samples the Caribbean off the grid) and is drawn with the detailed land, so the jungle runs on beyond the cove; the terraces come down to low ground at those edges to meet it, and to a beach where the chart has sea. If the bay has no way out to the open sea through water at least 7 cells wide, a winding channel is cut from it seaward until it meets open water (and checked again after the terrain is tidied); a sea stack that would close the way is left out. Her ship is drawn there at half size (a stack's `size` scales its footprint and slice height together). A cove where the bay is ringed by high ground gets a slip cut at its head, and the slipway's spot (`cove.slip`) is kept clear when other buildings are laid out, so every cove has room for every work. It is cut into 32 px square tile stacks so empty sea costs nothing. Such big stacks can't be sorted whole, so ashore the stack shader writes depth from where each voxel's foot is on the screen as well as its height (`trueDepth`). Each tile takes one voxel of its neighbours' ground all round, so the tiles overlap and no seam opens between them as the camera turns, which it does freely, as at sea. The cove's coast is its own small chart, swapped in for the Caribbean's (`renderer.makeChart`, with an origin, less roughening and the detailed terrain). Buildings are drawn with fine art made for inside a cove (`cove_hd_*`, four voxels to an art pixel, as fine as her ship drawn at half size there), loaded the first time a captain goes ashore. `tools/build_assets.py` makes it from the art used at sea: it fills in everything walled in and roofed over, so the ground never shows through a gap, makes it four times finer, rounds off the edges and gives each material its grain (boards, coursed stone, rows of roof tiles). They stand on their terrace; the walls use `cove_gate_<level>`. Each building's footprint (`FOOT` in `src/sim/hideout.js`) is the same at every level. Where it may stand is `cove.ground` (any land off the stream, bridges and stacks, clear of the water); `cove.flat` is the clear ground the trees keep off. When the layout changes the terrain is sculpted again with the trees under each building felled (drawn from the same random numbers, so every other tree stays where it was) and its ground made a flat pad at the level it stands at (`cove.standLevel`: the level of most of its cells), which the slopes round it run down from or up to; only the tiles whose voxels changed are uploaded again. A building's place in the layout is `{ x, y, a }`: its centre in cells, to the half cell, and which way it faces in whole degrees. It covers every cell whose centre falls inside its turned footprint (`cellsOf`, `covers`), and a careenage's seaward cells are the four rows at its facing end. Layouts saved in the old form (top-left cell and quarter turns, `{ x, y, r }`) are read as the same place (`normPos`). The build bar's pictures are the building's slices stacked onto a canvas once.

### Hideout traders

Open Inventory → Traders at home. Each of the five merchants has a portrait and separate Buy, Sell, and Deliveries menus:

- Mara Vane sells batteries and ship fittings.
- Inez Salcedo sells repair kits, sail stimulants, and the tier-III reinforced repair kit (55% hull; shared 15-second cooldown).
- Elias Rook sells individual sloops, brigs, and frigates. New purchases appear in Fleet without switching the active vessel.
- Nessa Bell sells crew roles and accommodations. New quarters may need recrewing.
- Old Tom sells utility fittings and buys recovered valuables, with 10%/20% better loot prices at tiers II/III.

Each trader has independent permanent reputation and two one-time deliveries: 100 reputation unlocks tier II; 300 unlocks tier III. Deliveries consume the listed goods from the stash and award no gold. Their current sale value is shown before delivery. Buying and selling do not award reputation. Existing equipment remains usable even when its purchase tier is locked. Unload cargo to trade; the shop is unavailable during raids. Fleet management still caps owned vessels at five with a separate beginner berth; selling or scrapping ships is not yet supported.
