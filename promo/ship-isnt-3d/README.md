# "This ship isn't 3D": a short for social media

A 50-second vertical video (1080 by 1920, 30 frames a second) about how the game draws its ships: the frigate is 116
flat slices in a stack. It opens on a real fight from the game, shows four problems and their fixes one after
another, and closes on another fight and a whale breaching beside her. The only words on the screen are the
narration's own, as captions: there are no cards naming each problem.

Nothing in it is drawn for the film. The ship is the game's own model, drawn by the game's own shaders; the fights
and the sea life are the game itself, played by a script.

## The pieces

- `script.txt` and `perform.txt`: the narration. `tts.py` has ElevenLabs speak it and saves `audio/vo.mp3` with a timing for every word
  (`audio/vo.json`). Every cue in the picture and the sound is looked up from those words, so a new recording re-times
  the whole film. The script is written the way it would be said to a friend: long joined-up sentences, no slogans
  and no exclamation marks. What is sent to the voice is `perform.txt`: the same words, written
  for the ear. Capitals lean on a word, an ellipsis or a dash asks for a pause, and a direction in square brackets
  ("[quicker, offhand]", "[slows down]"), which is not spoken, sets the pace or the tone of what follows. Together
  they make the pace change from phrase to phrase instead of running at one speed. The take is the `eleven_v3` model at its loosest setting (`STABILITY`, 0 unless set), where the voice's pitch
  moves most; there is no style push, because a voice that is urged on sounds like a machine selling something. It is sped up only slightly afterward (`TEMPO`,
  1.05 unless set). The take as it came is kept as `audio/raw.mp3` and `audio/raw.json`; `RAW=1 python3 tts.py`
  redoes the tempo and timings from those without recording again.
- `src/client/shipsea.js`: the ship, shared with the home page. It is the inventory portrait's renderer (`src/client/shipstack.js`) with controls a film
  needs: pull the stack apart, lay it flat, build it a slice at a time, and switch each step of the drawing off (light,
  wind, shadow, foam) on either side of a wipe. The water, cloth and fitting shaders are imported from the game.
- `film.html` and `film.js`: the timeline. `window.seek(t)` draws the frame at `t` seconds: the ship, the captions
  and the clips of the game.
- `battle.cjs`: plays the real game for the camera. It replaces the page's clock, so the game only moves when the
  script steps it, 1/30 s at a time, and takes a picture after each step. That is how a machine without a graphics card
  gets smooth footage. An autopilot steers the frigate to bring her broadside onto the nearest enemy and fires.
  `battle/clips.json` says which frames became the two clips and when the guns fire in them.
- `sealife.cjs`: the game's sea life for the camera, recorded the same way. The frigate sails under full sail and
  the animals are brought on beside her with the game's own console hook (`__game.sealife.spawn`): dolphins that keep
  pace with her, then a humpback that breaches, then flying fish. `clock.cjs` is the stepped clock both scripts use.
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
node capture.cjs 3
```

```bash
python3 mix.py
```

`battle.cjs` writes its frames to `battle/a_0250.png` onward, with a log of broadsides and hits in `battle/a.json`;
`sealife.cjs` writes `battle/s_0000.png` onward. The clips the film uses are runs of those frames copied to
`battle/a_000.png`, `b_000.png` (the fights), `c_000.png` (the dolphins) and `d_000.png` (the whale) onward.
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
- The narration is a synthetic voice made from the owner's own. The sound effects are the game's.
