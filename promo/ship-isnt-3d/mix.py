"""The film's sound: the narration, the game's own ocean under it, and the game's own effects on the cues
(assets/sfx/), then the frames and the sound into out/ship-isnt-3d.mp4. Cues come from audio/vo.json, as the picture's do."""
import json, subprocess, sys, os
words = json.load(open('audio/vo.json'))
norm = lambda s: ''.join(c for c in s.lower() if c.isalnum() or c == "'")
def cue(phrase, nth=0):
    want = [norm(w) for w in phrase.split()]
    seen = 0
    for i in range(len(words) - len(want) + 1):
        if all(norm(words[i + k]['w']) == w for k, w in enumerate(want)):
            if seen == nth: return words[i]['s']
            seen += 1
    raise SystemExit('No cue: ' + phrase)
clips = json.load(open('battle/clips.json')) if os.path.exists('battle/clips.json') else {}
last = words[-1]['e']; DUR = last + 1.3
T = dict(always=cue("i've always"), this=cue('and this ship'), isnt=cue("isn't actually"), follow=cue('follow along'), pictures=cue('stacked like'), p1=cue("you can't really"), f1=cue('but if you rotate'), restack=cue('and stack them'),
         p2=cue('the problem is'), f2=cue('so every slice'), tells=cue('that tells'), p3=cue('but the sails'), f3=cue("so i've got"),
         p4=cue("and she'd just"), f4=cue('if the sea'), shadow=cue('her shadow'), foam=cue('a bit of foam'), zero=cue('not one'),
         shelf=cue("and it's not"), house=cue('every house'), fort=cue('every fort'), barrels=cue('even the barrels'), same=cue('are stacked'),
         whole=cue('the whole point'), grab=cue('grab what'), pay=cue('a hundred and sixteen', 1))
S = '../../assets/sfx/'
# (file, at, volume)
fx = [('paper_0', T['isnt'] - 0.1, 0.5), ('creak_1', T['isnt'], 0.35), ('page_0', T['pictures'] - 0.15, 0.4), ('loot_wood_0', T['p1'] - 0.5, 0.45),
      ('slap_0', T['p1'] + 0.05, 0.3), ('hammer_0', T['f1'] + 0.3, 0.3), ('click_0', T['p2'], 0.4), ('bell_0', T['tells'], 0.14),
      ('click_0', T['p3'], 0.4), ('sails_set_0', T['f3'], 0.4), ('click_0', T['p4'], 0.4), ('splash_1', T['foam'] - 0.1, 0.3),
      ('paper_0', T['pay'], 0.5), ('crates_0', T['zero'] - 0.05, 0.4)]
for name, key in (('merge_coins_0', 'p2'), ('merge_coins_0', 'p3'), ('merge_coins_0', 'p4'), ('merge_coins_0', 'pay')):
    fx.append((name, T[key] - 0.7, 0.28))
# the shelf: each row of stacks comes down on its word, and a little give runs along them at the end
fx += [('page_0', T['shelf'], 0.35), ('hammer_0', T['house'] - 0.05, 0.3), ('loot_wood_0', T['fort'] - 0.05, 0.4), ('crates_0', T['barrels'] - 0.05, 0.4)]
# the game itself. The fights: a gun for each broadside the capture logged, counted from the clip's start, as long as
# the clip is on the screen. The sea life: water for each animal that breaks the surface.
sea = bool(clips.get('c')) and bool(clips.get('d'))
real = bool(clips.get('e')) or bool(clips.get('f'))      # the town and the castle: a bell over the town, her timbers as she passes the castle
if clips.get('e'): fx.append(('bell_0', T['same'] + 0.05, 0.2))
if clips.get('f'): fx.append(('creak_1', T['whole'], 0.3))
spans = {'a': (0.0, T['always'] - 0.05), 'c': (T['always'] - 0.05, T['this'] - 0.12), 'b': ((T['grab'] if real else T['whole']) - 0.06, T['follow'] - 0.1 if sea else DUR), 'd': (T['follow'] - 0.1, DUR)}
def events(key, field, name, vol):
    start, end = spans[key]
    for i, f in enumerate((clips.get(key) or {}).get(field, [])):
        if start + f / 30 < end - 0.15: fx.append((name.format(i % 4), start + f / 30, vol))
events('a', 'fires', 'cannon_near_{}', 0.2); events('a', 'hits', 'hit_hull_{}', 0.18)      # under the voice: the hook's words come first
events('b', 'fires', 'cannon_near_{}', 0.34); events('b', 'hits', 'hit_hull_{}', 0.3); events('b', 'far', 'cannon_far_{}', 0.3)
events('c', 'splashes', 'splash_{}', 0.16)
events('d', 'splashes', 'splash_{}', 0.3); events('d', 'lands', 'splash_3', 0.6); events('d', 'lands', 'splash_1', 0.45)
fx = [(f, max(0, t), v) for f, t, v in fx if t < DUR]
cmd = ['ffmpeg', '-y', '-loglevel', 'error', '-i', 'audio/vo.mp3', '-stream_loop', '-1', '-i', S + 'amb_ocean_0.mp3']
for f, _, _ in fx: cmd += ['-i', S + f + '.mp3']
parts = [f'[0:a]volume=1.0,apad[vo]', f'[1:a]volume=0.10,atrim=0:{DUR:.3f}[bed]']
for i, (f, t, v) in enumerate(fx):
    parts.append(f'[{i + 2}:a]volume={v},adelay={int(t * 1000)}:all=1[s{i}]')
mixin = '[vo][bed]' + ''.join(f'[s{i}]' for i in range(len(fx)))
parts.append(f'{mixin}amix=inputs={len(fx) + 2}:normalize=0:duration=longest,atrim=0:{DUR:.3f},loudnorm=I=-14:TP=-1.5:LRA=11[out]')
os.makedirs('out', exist_ok=True)
subprocess.run(cmd + ['-filter_complex', ';'.join(parts), '-map', '[out]', '-ar', '48000', 'out/mix.wav'], check=True)
# the effects alone, to measure against the voice
parts2 = parts[1:-1] + ['[bed]' + ''.join(f'[s{i}]' for i in range(len(fx))) + f'amix=inputs={len(fx) + 1}:normalize=0:duration=longest,atrim=0:{DUR:.3f}[out]']
subprocess.run(cmd + ['-filter_complex', ';'.join(parts2), '-map', '[out]', 'out/fx_only.wav'], check=True)
if '--audio' not in sys.argv:
    subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-framerate', '30', '-i', 'out/frames/%05d.png', '-i', 'out/mix.wav',
                    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '23', '-preset', 'medium', '-c:a', 'aac', '-b:a', '192k', '-shortest', '-movflags', '+faststart',
                    'out/ship-isnt-3d.mp4'], check=True)
print('mixed', len(fx), 'effects,', round(DUR, 2), 's')
