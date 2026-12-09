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
| W / S or ↑ / ↓ | Raise or lower the sails (furled, battle sails, full sail) |
| Q / E, or drag | Swing the camera around the ship |
| Space | Fire both broadsides |
| Mouse wheel | Zoom |
| V | Switch between the 3D water and the pixel-art water |

On a touch screen the same actions are on-screen buttons.

## How it is put together

- `index.html`: the page and the small HUD.
- `src/main.js`: ship handling, wake, cannons, world layout, input.
- `src/renderer.js`: the WebGL2 renderer. It draws into a small art-pixel buffer in three passes (water masks, sprite stacks, ocean and composite) and scales that up with nearest filtering.
- `src/shaders.js`: the sprite-stack shader and the two ocean shaders. The 3D water is not sprite based: it is a wave height field shaded per screen pixel at full resolution (reflection, sun glitter, foam, see-through shallows), with the sprite stacks composited on top.
- `assets/`: slice strips, a matching normal strip for each (used for lighting), and `manifest.js`.
- `tools/build_assets.py`: sculpts the ship, islands and rocks as voxels and writes the strips.

## Rebuilding or adding art

```bash
python3 tools/build_assets.py --preview
```

This rewrites `assets/` and saves an eight-angle check sheet to `check.png`. It needs Pillow and NumPy.

Strips are laid out the way the sprite-stacking tool writes them: slices left to right, ground slice first, nose pointing down. To use a strip carved by that tool from a 4-view sheet, export it with `--normals`, put both PNGs in `assets/`, and add an entry to `assets/manifest.js` with the slice width, height and count.
