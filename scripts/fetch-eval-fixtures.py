"""Fetch a small evaluation set (not committed):
- Google FLEURS test split (CC-BY-4.0, real read speech): first N clips for hi_in, gu_in, en_us.
- Synthetic TTS clips from macOS voices for names/numbers/negation and mixed Hindi-English.
Run with: python3 -I scripts/fetch-eval-fixtures.py
"""
import csv, io, json, os, subprocess, sys, tarfile

def fetch(url):
    """Stream a URL through curl (uses the system trust store)."""
    return subprocess.Popen(['curl', '-sSLf', url], stdout=subprocess.PIPE)

ROOT = os.path.join(os.getcwd(), 'tests', 'fixtures', 'audio')
REV = '70bb2e84b976b7e960aa89f1c648e09c59f894dd'
N = int(os.environ.get('FLEURS_N', '20'))
manifest = []

def fleurs(lang, code):
    out = os.path.join(ROOT, 'fleurs', lang)
    os.makedirs(out, exist_ok=True)
    base = f'https://huggingface.co/datasets/google/fleurs/resolve/{REV}/data/{code}'
    tsv = subprocess.run(['curl', '-sSLf', f'{base}/test.tsv'], capture_output=True, check=True).stdout.decode('utf-8')
    rows = {}
    for r in csv.reader(io.StringIO(tsv), delimiter='\t', quoting=csv.QUOTE_NONE):
        # columns: id, file name, raw transcription, normalized transcription, ...
        if len(r) >= 4: rows[r[1]] = {'raw': r[2], 'norm': r[3]}
    got = 0
    proc = fetch(f'{base}/audio/test.tar.gz')
    try:
        with tarfile.open(fileobj=proc.stdout, mode='r|gz') as tar:
            for m in tar:
                if not m.isfile() or not m.name.endswith('.wav'): continue
                name = os.path.basename(m.name)
                if name not in rows: continue
                data = tar.extractfile(m).read()
                path = os.path.join(out, name)
                with open(path, 'wb') as f: f.write(data)
                manifest.append({'set': f'fleurs-{lang}', 'kind': 'real speech (FLEURS, CC-BY-4.0)', 'lang': lang, 'path': os.path.relpath(path, ROOT), 'expected': rows[name]['raw']})
                got += 1
                if got >= N: break
    finally:
        proc.kill()  # stop the download once enough clips were read
    print(f'{lang}: {got} FLEURS clips')

TTS = [
    ('en', 'Samantha', 'tts-en', 'Hi Priya, the invoice total is four hundred and twenty dollars, not five hundred.', 'Hi Priya, the invoice total is $420, not $500.'),
    ('en', 'Samantha', 'tts-en', 'Please do not send the report to Rajesh until Monday the fourteenth.', 'Please do not send the report to Rajesh until Monday the 14th.'),
    ('en', 'Aman', 'tts-en-in', 'My flight to Ahmedabad leaves at seven thirty in the morning, gate twelve.', 'My flight to Ahmedabad leaves at 7:30 in the morning, gate 12.'),
    ('en', 'Rishi', 'tts-en-in', "I can't attend the meeting on Thursday, but Neha will join instead.", "I can't attend the meeting on Thursday, but Neha will join instead."),
    ('hi', 'Lekha', 'tts-hi', 'नमस्ते, कल सुबह दस बजे मीटिंग है, कृपया रिपोर्ट तैयार रखिए।', 'नमस्ते, कल सुबह 10 बजे मीटिंग है, कृपया रिपोर्ट तैयार रखिए।'),
    ('hi', 'Lekha', 'tts-hi', 'मैं आज दफ्तर नहीं आऊंगा, मेरी तबीयत ठीक नहीं है।', 'मैं आज दफ्तर नहीं आऊंगा, मेरी तबीयत ठीक नहीं है।'),
    ('hi', 'Lekha', 'tts-hi', 'राहुल को पांच सौ रुपये भेज दो, हज़ार नहीं।', 'राहुल को 500 रुपये भेज दो, हज़ार नहीं।'),
    ('mixed', 'Lekha', 'tts-hinglish', 'कल की meeting cancel हो गई है, please सबको email कर दो।', 'कल की meeting cancel हो गई है, please सबको email कर दो।'),
    ('mixed', 'Lekha', 'tts-hinglish', 'मेरा laptop charge नहीं हो रहा, IT team को ticket raise करो।', 'मेरा laptop charge नहीं हो रहा, IT team को ticket raise करो।'),
    ('mixed', 'Lekha', 'tts-hinglish', 'Project deadline Friday है, लेकिन design अभी pending है।', 'Project deadline Friday है, लेकिन design अभी pending है।'),
]

def tts():
    out = os.path.join(ROOT, 'tts')
    os.makedirs(out, exist_ok=True)
    for i, (lang, voice, s, text, expected) in enumerate(TTS):
        path = os.path.join(out, f'{s}-{i:02d}.wav')
        subprocess.run(['say', '-v', voice, '-o', path, '--data-format=LEI16@16000', text], check=True)
        manifest.append({'set': s, 'kind': f'synthetic TTS (macOS voice {voice})', 'lang': lang, 'path': os.path.relpath(path, ROOT), 'expected': expected})
    print(f'tts: {len(TTS)} clips')

os.makedirs(ROOT, exist_ok=True)
extra = os.environ.get('FLEURS_LANGS')  # e.g. "mr:mr_in,ta:ta_in" → writes manifest-extra.json
if extra:
    for pair in extra.split(','):
        lang, code = pair.split(':')
        fleurs(lang, code)
    json.dump(manifest, open(os.path.join(ROOT, 'manifest-extra.json'), 'w'), ensure_ascii=False, indent=1)
    sys.exit(0)
tts()
for lang, code in (('hi', 'hi_in'), ('gu', 'gu_in'), ('en', 'en_us')):
    fleurs(lang, code)
json.dump(manifest, open(os.path.join(ROOT, 'manifest.json'), 'w'), ensure_ascii=False, indent=1)
print('manifest entries:', len(manifest))
