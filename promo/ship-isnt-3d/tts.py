"""Narration: script.txt spoken by the ElevenLabs voice given, with word timings (audio/vo.mp3, audio/vo.json).
The API key is supplied by the environment's proxy; set ELEVENLABS_API_KEY to run it elsewhere."""
import base64, json, os, subprocess, sys
voice = sys.argv[1] if len(sys.argv) > 1 else 'dXMWgAcdNr2pIYsy0SDv'
text = open('script.txt').read().strip()
body = {"text": text, "model_id": "eleven_multilingual_v2",
        "voice_settings": {"stability": 0.45, "similarity_boost": 0.8, "style": 0.25, "use_speaker_boost": True, "speed": 1.1}}
r = subprocess.run(['curl', '-s', '-X', 'POST', f'https://api.elevenlabs.io/v1/text-to-speech/{voice}/with-timestamps?output_format=mp3_44100_128',
                    '-H', 'xi-api-key: ' + os.environ.get('ELEVENLABS_API_KEY', 'dummy'), '-H', 'Content-Type: application/json', '--data-binary', '@-'],
                   input=json.dumps(body).encode(), capture_output=True)
d = json.loads(r.stdout)
if 'audio_base64' not in d: sys.exit(json.dumps(d)[:800])
os.makedirs('audio', exist_ok=True)
open('audio/vo.mp3', 'wb').write(base64.b64decode(d['audio_base64']))
al = d['alignment']
words, cur = [], ''
for c, a, b in zip(al['characters'], al['character_start_times_seconds'], al['character_end_times_seconds']):
    if c.isspace():
        if cur: words.append({'w': cur, 's': round(s0, 3), 'e': round(e0, 3)}); cur = ''
    else:
        if not cur: s0 = a
        cur += c; e0 = b
if cur: words.append({'w': cur, 's': round(s0, 3), 'e': round(e0, 3)})
json.dump(words, open('audio/vo.json', 'w'))
print(len(words), 'words, ends', words[-1]['e'])
print(' '.join(f"{w['w']}@{w['s']}" for w in words))
