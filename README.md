# Pirate Project

A browser prototype for a pirate ship extraction game. Right now it is one thing: a ship you can sail around a good-looking ocean, to check the art direction before any game systems are built.

Everything that stands up out of the water (ships, islands, rocks) is drawn with **sprite stacking**: each object is a strip of flat top-down slices that the game rotates, squashes and lifts one pixel at a time, so it reads as 3D from any angle without drawing any angles by hand. The method and slice-strip format follow [danielwh2/sprite-stacking](https://github.com/danielwh2/sprite-stacking).

## Run it

There is no build step. Serve the folder and open it:

```bash
python3 -m http.server 8000
```

Then visit `http://localhost:8000`.

## Controls

| Input | Action |
| --- | --- |
| A / D or ← / → | Steer |
| W / S or ↑ / ↓ | Raise or lower the sails (furled, battle sails, full sail). The crew trims them to the wind for you |
| Q / E, or drag | Swing the camera around the ship |
| Space | Fire both broadsides |
| F | Drop or weigh the anchor |
| R (hold A or D) | Anchor turn: pivot hard round an anchor, which is then cut away |
| C, or 1 / 2 / 3 | Round shot, chain shot or grapeshot |
| Mouse wheel | Zoom |
| V | Switch between the 3D water and the pixel-art water |

On a touch screen the same actions are on-screen buttons.

## Wind

The wind blows from one quarter and wanders slowly round it over a few minutes. The arrow at the top right shows which way it is blowing, with your point of sail beside it. How fast you go depends on that: best on a reach, a little slower running dead downwind, and slowest heading into the wind. Within about 45 degrees of it the sails shake and flap and you make only a quarter of your speed, but you always keep moving, so you can still get home upwind. Faster, though, is to tack: sail a zig-zag about 55 degrees off the wind (the HUD shows a star on that point of sail). That makes about 27% more progress towards the wind than pointing straight at it, enough to beat it even after the time lost turning. The yards swing round to catch the wind, each mast at its own pace, and swing over to the other side when you tack. The spanker's boom lies out to leeward and swings across when the wind gets behind you (a gybe). The pennant on the mainmast streams downwind.

## Anchor

Press F (or the anchor button on a touch screen) to let go the anchor. It drops from its cathead into the water and the ship carries on with the way she has, running the cable out against a brake, until all 34 px of it is out. Then the cable fetches up: it pulls on the bow like a stiff, damped spring, so the ship is snubbed to a stop and swung round by the bow, and surges and swings a little before settling. The wind on her after rig weathervanes her until she lies head to wind, downwind of the anchor. The cable is drawn live from the cathead to wherever the anchor lies: it hangs slack below the bow, or runs out straight towards the anchor when it takes the strain. Press F again to weigh: the capstan heaves the cable in, drawing the ship up to the anchor until it breaks out and is catted back up.


**Anchor turn.** Under way, hold A or D and press R. The anchor on that side is let go on a short cable, bites at once and holds the bow, and the ship's way swings her stern round it: about 170 degrees from full speed, about 120 from half. Then the cable is cut and the anchor is left on the bottom. It is the fastest way to bring your broadside round on a ship chasing you, but it costs most of your speed and an anchor, and a ship carries only two.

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
| Hull | 4.8 | 0.7 | 0.1 |
| Leak at the waterline | 0.5 water/s | 0.03 | none |
| Crew, broadside on | 1.0 | 0.5 | 0.6 |
| Crew, raked from astern | 2.9 | 0.9 | 0.7 |
| Gun dismounted (side hit) | 20% | 2% | none |
| Rudder (raked from astern) | 59% | 10% | 1% |
| Pumps (waterline midships) | 28% | 2% | none |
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

**Repairs at sea.** The carpenter can fish the rudder up to 60% and patch the pumps up to 70%. Masts, hull and canvas wait for port.

The hit feed (top right) shows what your shots did in gold and what the enemy's did to you in red.

**The merchantman** sails in circles until you fire on her. Then she runs off downwind and fires back with her three guns a side whenever you are on her beam: grape up close, otherwise round shot, or chain now and then to slow you down. Sink her and another comes over the horizon; get sunk and you are given a fresh ship.

## How it is put together

- `index.html`: the page and the small HUD.
- `src/main.js`: ship handling, wake, cannons, world layout, input.
- `src/damage.js`: the hit model, which rolls what each shot does where it lands.
- `src/renderer.js`: the WebGL2 renderer. It draws into a small art-pixel buffer in three passes (water masks, sprite stacks, ocean and composite) and scales that up with nearest filtering.
- `src/shaders.js`: the sprite-stack shader and the two ocean shaders. The 3D water is not sprite based: it is a wave height field shaded per screen pixel at full resolution (reflection, sun glitter, foam, see-through shallows), with the sprite stacks composited on top.
- `assets/`: slice strips, a matching normal strip for each (used for lighting), and `manifest.js`.
- `tools/build_assets.py`: sculpts the ship, islands and rocks as voxels and writes the strips.

## Rebuilding or adding art

```bash
python3 tools/build_assets.py --preview
```

This rewrites `assets/` and saves an eight-angle check sheet to `check.png`. It needs Pillow and NumPy.

Each ship is a hull plus five rigs: the yards and square sails of each mast, the spanker (with the ensign) and the pennant. Each rig is its own small stack, cropped around its mast, so the game can turn it about the mast to trim it to the wind. A depth buffer lets the rigs pass in front of and behind the masts and each other correctly. In the manifest a rig has `parent` (its hull), `along` (how far forward of the hull's centre its mast stands, in art pixels), `zBase` (the slice it starts at), `kind`, and the slices of its sails, which the shader uses to send ripples through the cloth.

Every sail is built both set and furled. A third image (`*_t.png`) tags the sail voxels: which group they belong to (topsails and jibs for battle sail, courses and spanker for full sail) and how far down the sail each one is. The game reveals or hides them over about two seconds, staggered so each mast, and each sail on a mast, starts at a different moment. Sails drop from their yards and furl back up rather than switching instantly, and the ship's speed follows how much canvas is set.

The ships are built at double density: two voxels per art pixel in every direction, so they show twice the detail at the same size on screen. Islands and rocks stay at one voxel per art pixel. `res` in the manifest says which.

Slices are stored as an atlas: slices left to right, ground slice first, wrapping onto new rows after `cols` slices so that no texture is wider than 4096 px. Each slice has its nose pointing down, as in the sprite-stacking tool's strips. A strip carved by that tool (exported with `--normals`) can be used as it is: put both PNGs in `assets/` and add an entry to `assets/manifest.js` with the slice width, height and count, `cols` equal to the count, and `res: 1`.
