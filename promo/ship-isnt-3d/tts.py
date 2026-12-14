"""Narration: script.txt spoken by the ElevenLabs voice given. Writes the take as it came (audio/raw.mp3, raw.json)
and the one the film uses, slightly quicker, with a timing for every word (audio/vo.mp3, audio/vo.json).
What is sent is perform.txt: the same words, written for the ear. Capitals lean on a word, an ellipsis or a dash asks
for a pause, and a direction in square brackets (not spoken) sets the pace or the tone of what follows. The take is
refused if its words are not the script's.
The API key is supplied by the environment's proxy; set ELEVENLABS_API_KEY to run it elsewhere."""
import base64, json, os, re, subprocess, sys
voice = sys.argv[1] if len(sys.argv) > 1 else 'dXMWgAcdNr2pIYsy0SDv'
model = os.environ.get('MODEL', 'eleven_v3')            # the one whose intonation sounds least read out
tempo = float(os.environ.get('TEMPO', '1.08'))          # a touch quicker afterward; more than about 1.1 starts to sound processed
seed = int(os.environ.get('SEED', '101'))
stability = float(os.environ.get('STABILITY', '0'))     # 0, 0.5 or 1: at 0 the voice moves most, and follows the directions
plain = open('script.txt').read().split()
text = open('perform.txt').read().strip()
norm = lambda w: re.sub(r"[^a-z0-9']", '', w.lower())
if [norm(w) for w in re.sub(r'\[[^\]]*\]', ' ', text).split()] != [norm(w) for w in plain]: sys.exit('perform.txt and script.txt differ in their words')
# No style push. The pauses and the leaning on words are written into perform.txt, which is what lets the pace change
# from phrase to phrase; the speed setting only keeps the whole from dragging.
body = {"text": text, "model_id": model, "seed": seed,
        "voice_settings": {"stability": stability, "similarity_boost": 0.8, "speed": float(os.environ.get('SPEED', '1.2'))}}
os.makedirs('audio', exist_ok=True)
if os.environ.get('RAW'):                               # RAW=1: keep the take in audio/raw.mp3 and raw.json, only redo the tempo
    al = None
else:
    r = subprocess.run(['curl', '-s', '-X', 'POST', f'https://api.elevenlabs.io/v1/text-to-speech/{voice}/with-timestamps?output_format=mp3_44100_128',
                        '-H', 'xi-api-key: ' + os.environ.get('ELEVENLABS_API_KEY', 'dummy'), '-H', 'Content-Type: application/json', '--data-binary', '@-'],
                       input=json.dumps(body).encode(), capture_output=True)
    d = json.loads(r.stdout)
    if 'audio_base64' not in d: sys.exit(json.dumps(d)[:800])
    open('audio/raw.mp3', 'wb').write(base64.b64decode(d['audio_base64']))
    al = d['alignment']
    raw, cur, tag = [], '', False
    for c, a, b in zip(al['characters'], al['character_start_times_seconds'], al['character_end_times_seconds']):
        if c == '[': tag = True
        if tag or c.isspace():                          # a direction has no sound of its own
            if cur: raw.append({'w': cur, 's': round(s0, 3), 'e': round(e0, 3)}); cur = ''
            if c == ']': tag = False
            continue
        if not cur: s0 = a
        cur += c; e0 = b
    if cur: raw.append({'w': cur, 's': round(s0, 3), 'e': round(e0, 3)})
    if len(raw) != len(plain): sys.exit(f'{len(raw)} timed words for the {len(plain)} in the script')
    for w, p in zip(raw, plain): w['w'] = p
    json.dump(raw, open('audio/raw.json', 'w'))
subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-i', 'audio/raw.mp3', '-af', f'atempo={tempo}', '-b:a', '160k', 'audio/vo.mp3'], check=True)
# The service starts a sentence's first word at the pause before it. Move such a start to where the pause ends,
# so that pictures and sounds cued on a word land on the word.
log = subprocess.run(['ffmpeg', '-hide_banner', '-nostats', '-i', 'audio/raw.mp3', '-af', 'silencedetect=noise=-38dB:d=0.12', '-f', 'null', '-'],
                     capture_output=True, text=True).stderr
quiet = list(zip(map(float, re.findall(r'silence_start: ([0-9.]+)', log)), map(float, re.findall(r'silence_end: ([0-9.]+)', log))))
words = []
for w in json.load(open('audio/raw.json')):
    s = next((b for a, b in quiet if a - 0.03 <= w['s'] < b and b < w['e']), w['s'])
    words.append({'w': w['w'], 's': round(s / tempo, 3), 'e': round(w['e'] / tempo, 3)})
json.dump(words, open('audio/vo.json', 'w'))
print(len(words), 'words, ends', words[-1]['e'])
