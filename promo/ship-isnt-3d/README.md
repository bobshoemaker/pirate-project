# "This ship isn't 3D": a short for social media

A 52-second vertical video (1080 by 1920, 30 frames a second) about how the game draws its ships: the frigate is 116
flat slices in a stack. It is framed as the first of a series ("Day one of building the pirate game I've always
wanted", closing on "Follow along for day two"). It opens on a real fight from the game and dolphins beside her,
shows four problems and their fixes one after another, then a shelf of the game's other stacks (houses, the pieces
of a fort, cargo adrift) coming down a slice at a time and the same stacks where the game has them (a town and a
castle she sails past), and closes on another fight and a whale breaching beside her. The only words on the screen are "Day 1" over the opening and the narration's own, as captions: there are no
cards naming each problem.

Nothing in it is drawn for the film. The ship and the buildings are the game's own models, drawn by the game's own
shaders; the fights, the sea life, the town and the castle are the game itself, played by a script.

## The pieces

- `script.txt` and `perform.txt`: the narration. `tts.py` has ElevenLabs speak it and saves `audio/vo.mp3` with a timing for every word
  (`audio/vo.json`). Every cue in the picture and the sound is looked up from those words, so a new recording re-times
  the whole film. The script is written the way it would be said to a friend: long joined-up sentences, no slogans
  and no exclamation marks. What is sent to the voice is `perform.txt`: the same words, written
  for the ear. Capitals lean on a word, an ellipsis or a dash asks for a pause, and a direction in square brackets
  ("[quicker, offhand]", "[slows down]"), which is not spoken, sets the pace or the tone of what follows. Together
  they make the pace change from phrase to phrase instead of running at one speed. The take is the `eleven_v3` model at its loosest setting (`STABILITY`, 0 unless set), where the voice's pitch
  moves most; there is no style push, because a voice that is urged on sounds like a machine selling something. It is sped up only slightly afterward (`TEMPO`,
  1.08 unless set). The take as it came is kept as `audio/raw.mp3` and `audio/raw.json`; `RAW=1 python3 tts.py`
  redoes the tempo and timings from those without recording again.
- `src/client/shipsea.js`: the ship, shared with the home page. It is the inventory portrait's renderer (`src/client/shipstack.js`) with controls a film
  needs: pull the stack apart, lay it flat, build it a slice at a time, and switch each step of the drawing off (light,
  wind, shadow, foam) on either side of a wipe. `drawAll` draws several models in one picture, which is how the shelf
  of buildings is made: any slice strip in `assets/manifest.js` loads the way a hull does. The water, cloth and fitting
  shaders are imported from the game.
- `film.html` and `film.js`: the timeline. `window.seek(t)` draws the frame at `t` seconds: the ship, the captions
  and the clips of the game.
- `battle.cjs`: plays the real game for the camera. It replaces the page's clock, so the game only moves when the
  script steps it, 1/30 s at a time, and takes a picture after each step. That is how a machine without a graphics card
  gets smooth footage. An autopilot steers the frigate to bring her broadside onto the nearest enemy and fires.
  `battle/clips.json` says which frames became the two clips and when the guns fire in them.
- `sealife.cjs`: the game's sea life for the camera, recorded the same way. The frigate sails under full sail and
  the animals are brought on beside her with the game's own console hook (`__game.sealife.spawn`): dolphins that keep
  pace with her, then a humpback that breaches, then flying fish. `clock.cjs` is the stepped clock both scripts use.
- `ashore.cjs`: the game's towns and forts for the camera, recorded the same way. It puts the frigate under sail close
  off one of the voyage map's places and has the camera look part of the way from her to it.
- `capture.cjs`: steps through `film.html` and saves every frame to `out/frames/`.
- `mix.py`: the sound (the narration, the game's ocean and the game's own effects from `assets/sfx/`) and the final
  `out/ship-isnt-3d.mp4`.

## Making it again

```bash
python3 -m http.server 8091          # from the repository's root, for the film page
```

```bash
PORT=8090 npm start                  # from the repository's root, for the battle capture
```

Then, from this folder:

```bash
python3 tts.py                       # only to re-record the narration
```

```bash
SEED=1 ZOOM=-170 PRE=250 FRAMES=640 EVERY=1 TAG=a node battle.cjs run    # only to re-record the fight
```

```bash
EVENTS="0:dolphins,140:breach:0.45:0.66,215:fish:0.3:0.75" ZOOM=-300 FRAMES=340 PRE=240 TAG=s node sealife.cjs    # only to re-record the sea life
```

```bash
SITE=5 DIST=150 SIDE=100 LOOK=0.6 ZOOM=-60 FRAMES=64 TAG=e node ashore.cjs    # only to re-record the town (Algeciras)
```

```bash
SITE=0 DIST=150 SIDE=75 LOOK=0.6 ZOOM=-60 FRAMES=72 TAG=f node ashore.cjs     # only to re-record the castle (Gibraltar)
```

```bash
node capture.cjs 3
```

```bash
python3 mix.py
```

`battle.cjs` writes its frames to `battle/a_0250.png` onward, with a log of broadsides and hits in `battle/a.json`;
`sealife.cjs` writes `battle/s_0000.png` onward. The clips the film uses are runs of those frames copied to
`battle/a_000.png`, `b_000.png` (the fights), `c_000.png` (the dolphins) and `d_000.png` (the whale) onward;
`ashore.cjs` writes the town's and the castle's straight to `battle/e_000.png` and `battle/f_000.png` onward (the
film's town starts 22 frames in, once her sails are set).
`battle/clips.json` says how many frames each has, which frame of its take it starts from, and when the guns fire
and the animals break the water in it, which is where the sound goes. The frames and `out/` are not kept in the
repository.

It needs Node with Playwright and Chromium, Python 3, and ffmpeg.

## What is and is not the game

- The four "before" pictures are the real renderer with one step switched off, to show what that step does. They are
  not how the game looked at some earlier date.
- The sun going round the ship in the second fix is the film's: in the game the light stays where it is.
- The dolphins and the whale are the game's own animals, but they were sent for: in play they turn up by chance, and
  a whale that close to a ship is rare.
- The buildings and cargo on the shelf are the game's models (`assets/poi_*.png`, `assets/flotsam_*.png`), but the
  game never lines them up like that: in play they stand in towns and forts ashore, or drift where a ship went down.
- The town and the castle are on the game's Strait of Gibraltar map as shown, but she was put off them by the script,
  and in play the camera stays over the ship instead of looking in toward the shore.
- "Day one" counts the films, not the work: the game was well along when this was made.
- The narration is a synthetic voice made from the owner's own. The sound effects are the game's.
