# Test fixtures

Audio fixtures are downloaded or generated locally and are **not committed** (`tests/fixtures/audio/` is gitignored).

```bash
python3 -I scripts/fetch-eval-fixtures.py   # 20 FLEURS clips each for hi/gu/en + 10 macOS TTS clips
npm run eval:asr                             # runs the local whisper.cpp pipeline and writes tests/results/
```

- **FLEURS** (Google, CC-BY-4.0): real read speech with reference transcripts, test split, dataset revision 70bb2e84.
- **TTS**: synthetic speech from macOS voices (Samantha, Aman, Rishi, Lekha). Synthetic audio is cleaner than real
  microphone speech; results on it are labelled separately and are not evidence of real-world accuracy.
- No Gujarati TTS voice is installed on this Mac and no licensed Hinglish speech corpus was used; mixed
  Hindi-English results come from the Lekha (hi_IN) voice and need human review with real recordings.
