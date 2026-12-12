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
T = dict(its=cue("we're making"), pictures=cue('stacked like'), p1=cue("you can't really"), f1=cue('but if you rotate'), restack=cue('and stack them'),
         p2=cue('the problem is'), f2=cue('so every slice'), tells=cue('that tells'), p3=cue('but the sails'), f3=cue("so we've got"),
         p4=cue("and she'd just"), f4=cue('if the sea'), shadow=cue('her shadow'), foam=cue('a bit of foam'), zero=cue('not one'),
         fleet=cue('there are twelve'), fight=cue('sail out'), pay=cue('a hundred and sixteen', 1))
S = '../../assets/sfx/'
# (file, at, volume)
fx = [('paper_0', T['its'] - 0.1, 0.5), ('creak_1', T['its'], 0.35), ('page_0', T['pictures'] - 0.15, 0.4), ('loot_wood_0', T['p1'] - 0.5, 0.45),
      ('slap_0', T['p1'] + 0.05, 0.3), ('hammer_0', T['f1'] + 0.3, 0.3), ('click_0', T['p2'], 0.4), ('bell_0', T['tells'], 0.14),
      ('click_0', T['p3'], 0.4), ('sails_set_0', T['f3'], 0.4), ('click_0', T['p4'], 0.4), ('splash_1', T['foam'] - 0.1, 0.3),
      ('paper_0', T['pay'], 0.5), ('crates_0', T['zero'] - 0.05, 0.4)]
for name, key in (('merge_coins_0', 'p2'), ('merge_coins_0', 'p3'), ('merge_coins_0', 'p4'), ('merge_coins_0', 'pay')):
    fx.append((name, T[key] - 0.7, 0.28))
n = 11; flip0 = T['fleet'] + 0.05; step = (T['fight'] - 0.05 - flip0) / n
fx += [('click_1', flip0 + k * step, 0.22) for k in range(n)]
# the fights: a gun for each broadside the capture logged, counted from the clip's start
for key, start in (('a', 0.0), ('b', T['fight'] - 0.05)):
    c = clips.get(key) or {}
    for i, f in enumerate(c.get('fires', [])):
        fx.append((f'cannon_near_{i % 4}', start + f / 30, 0.34 if key == 'b' else 0.2))      # under the voice: the hook's words come first
    for i, f in enumerate(c.get('hits', [])):
        fx.append((f'hit_hull_{i % 4}', start + f / 30, 0.3 if key == 'b' else 0.18))
    for i, f in enumerate(c.get('far', [])):
        fx.append((f'cannon_far_{i % 4}', start + f / 30, 0.3))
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
