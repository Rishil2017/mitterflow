# Test report

Host: MacBook with **Apple M4 (10 cores), 16 GB RAM, macOS 26.6.2**, Electron 44.7.0, whisper.cpp v1.9.5 (Metal).
Date: 2026-10-12. Status legend: **PASS**, **FAIL**, **BLOCKED** (needs something unavailable to the agent),
**NOT TESTED**. A mocked unit test or a browser preview is never counted as desktop verification.

## 1. Automated tests

`npm test` — **89 passed / 0 failed** (Vitest 5, Node 22.23.3). Mocks/fakes exist only in `tests/`.

| Area | What is covered | File |
|---|---|---|
| Session state machine | full path, formatting skipped, cancel from every active state, stale/obsolete events rejected, closed ids cannot restart, rapid repeated starts, `inserted` accepted once | `tests/unit/sessionMachine.test.ts` |
| Controller (fakes for capture/ASR/helper) | exactly-once insertion; cancel during transcription never inserts even when the result arrives later; a new session is unaffected by an old late result; rapid starts; silent and too-short audio rejected before ASR; recognizer failure → idle with message; focus-changed insertion keeps transcript + Copy, no automatic retry; password field never typed into; copy when no target; terminal newline flattening; raw mode; LLM failure → offline fallback; chord discards hold; test dictation never inserts; script hint/language passed | `tests/unit/controller.test.ts` |
| Text pipeline | fillers, stutters, Hindi reduplication kept, scratch-that, numeric self-correction, lists, capitalization, no punctuation added to Indic, no answering of dictated questions, technical mode, spoken punctuation opt-in, formal/casual, non-speech tags, Devanagari mark repair + danda | `tests/unit/text.test.ts` |
| Dictionary / snippets | whole-word Unicode matching (Latin, Devanagari, Gujarati), case-sensitive, no chained replacement, longest match, regex-safe, bounded prompt; exact expansion, word boundaries, trigger validation/conflicts | `tests/unit/text.test.ts` |
| Storage | migrations idempotent, persistence across reopen, search with escaped wildcards, delete one/all, retention pruning, dictionary import/export and invalid-file rejection, settings validation/repair, privacy defaults | `tests/unit/store.test.ts` |
| Providers (mocked HTTP) | cloud request shape, 401/429/5xx/timeout/cancel mapping, key redaction, LLM guard; model download progress, SHA-256 mismatch deletion, HTTP Range resume | `tests/unit/providers.test.ts` |

## 2. Recognition accuracy (real whisper.cpp runs on this Mac)

Command: `npm run eval:asr` (raw JSON per clip in `tests/results/`, gitignored). Fixtures: 20 real read-speech clips
per language from **Google FLEURS test split (CC-BY-4.0)** and 10 **synthetic macOS TTS** clips. Metrics after
lower-casing and removing punctuation; digits vs. spelled-out numbers are **not** normalized, which inflates WER for
Hindi/Gujarati. Model loaded once (warm). Human review is still needed for mixed-language/script cases.

### Default model: large-v3-turbo q5_0

| Set | Language setting | n | WER | CER | Median recognition time | Audio (mean) | Detected / output script |
|---|---|---|---|---|---|---|---|
| FLEURS English (real) | en | 20 | **0.052** | 0.028 | 1.13 s | 18.9 s | en ×20 / Latin |
| FLEURS English (real) | auto | 20 | 0.052 | 0.028 | 2.22 s | 18.9 s | en ×20 |
| FLEURS Hindi (real) | hi | 20 | 0.384 | **0.096** | 1.33 s | 23.5 s | hi ×20 / Devanagari |
| FLEURS Hindi (real) | auto | 20 | 0.454 | 0.188 | 2.32 s | 23.5 s | hi ×18, **ur ×2 (Urdu script)** |
| FLEURS Gujarati (real) | gu | 20 | 1.001 | **0.688** | 5.04 s | 22.8 s | gu ×20 / Gujarati, heavy garbage |
| FLEURS Gujarati (real) | auto | 20 | 1.129 | 0.931 | 2.31 s | 22.8 s | **hi ×15**, mr ×1, gu ×4 |
| TTS English (US) | en | 2 | 0.084 | 0.000 | 1.44 s | 4.3 s | en |
| TTS English (Indian voices) | en | 2 | 0.038 | 0.032 | 1.00 s | 4.1 s | en |
| TTS Hindi | hi | 3 | 0.238 | 0.094 | 1.11 s | 3.8 s | Devanagari |
| TTS Hindi | hi + Roman hint | 3 | 0.468 | 0.423 | 1.04 s | 3.8 s | 1 of 3 romanized |
| TTS Hindi | hi + mixed hint | 3 | 0.298 | 0.196 | 1.04 s | 3.8 s | Devanagari (English loanwords in Latin) |
| TTS Hinglish (mixed) | hi | 3 | 0.491 | 0.650 | 1.19 s | 3.8 s | English words written in Devanagari |
| TTS Hinglish (mixed) | hi + Roman hint | 3 | 0.259 | **0.165** | 0.99 s | 3.8 s | Latin |
| TTS Hinglish (mixed) | hi + mixed hint | 3 | 0.342 | 0.409 | 1.07 s | 3.8 s | mixed |

### Gujarati model comparison (FLEURS, language = gu)

| Model | CER | WER | Median time / clip | Note |
|---|---|---|---|---|
| large-v3-turbo q5_0 (574 MB, default) | 0.688 | 1.001 | 5.0 s | outputs mixed scripts/garbage on many clips |
| large-v3-turbo q8_0 (874 MB) | 0.586 | 0.965 | 5.2 s | |
| large-v3 q5_0 (1.08 GB) | **0.497** | 0.844 | 22.1 s (slower than real time) | best local option, still poor |

### Findings

- **English: usable** (5 % WER on real read speech).
- **Hindi: usable with the language set to Hindi** (~10 % CER on real speech). Auto-detect is slower (+~1 s) and
  occasionally outputs Urdu script, so choosing Hindi explicitly is recommended.
- **Gujarati: not usable with local Whisper models measured here** (CER ≥ 0.5 on real speech; auto-detect mostly
  labels it Hindi). Mitterflow does not claim Gujarati support beyond "experimental". A cloud recognizer may do
  better but was not measured (no key available).
- **Mixed Hindi-English:** without a hint, English words are transliterated into Devanagari. The Roman-script hint
  keeps English words in Latin and gave the best match on 3 synthetic clips, but it romanizes pure Hindi too.
  Measured on TTS only — **real code-mixed speech NOT TESTED**.
- Names, numbers, negation (TTS): "$420, not $500", "Rajesh", "Ahmedabad", "can't … Neha", "नहीं" (×2) and
  "500 रुपए … हजार नहीं" were preserved. Errors: "gate twelve" → "day 12"; "the fourteenth" → "14 th" (Clean mode
  now rejoins it to "14th"); Hindi spelling errors ("क्रिपिया", "तयार").

## 3. Latency (measured)

| Measurement | Value | Conditions |
|---|---|---|
| Model cold load (first launch, includes Metal shader compile) | 9.4 s (CLI), 6.8 s (server) | large-v3-turbo q5_0 |
| Model load, subsequent launches | 0.5–5.5 s | macOS file cache warm/cold |
| Shortcut → microphone open | 125–158 ms (n=4) | warm AudioContext, built-in mic |
| Live dictation, 21.8 s of speech, stop → result | **2.01 s** (capture finalize 3 ms, recognition 2.007 s, cleanup 1.5 ms) | speaker→built-in-mic acoustic test, warm model, test mode (no insertion) |
| Recognition, ~4 s clip | ~1.0–1.4 s | whisper processes a fixed 30 s window, so short clips cost nearly as much as long ones |
| Recognition, ~19–24 s clip | 1.1–1.3 s (en/hi) | |
| Auto language detection overhead | +~1.0 s | |
| Insertion (stop→inserted in another app) | **NOT TESTED** | needs unlocked screen + permissions (see §5) |

## 4. macOS desktop verification

| Check | Result | Evidence |
|---|---|---|
| Dev app launches, all windows load from `app://` | PASS | CDP target list; log |
| Packaged ad-hoc app launches via LaunchServices | PASS | `open /Applications/Mitterflow.app`; helper + whisper-server running |
| `codesign --verify --deep --strict` on packaged app | PASS | ad-hoc signature |
| Model warm-up at launch, readiness shown | PASS | status `ready` |
| Real microphone capture → whisper → transcript | PASS | acoustic test (speaker→mic) and a person speaking in the room were transcribed |
| Mic permission not granted → clear message (was: 8 s timeout) | FAIL → fixed | pre-check added; re-test pending on the new build |
| Microphone released after stop/cancel | PASS (indirect) | capture page stops tracks; next session opens fresh; macOS indicator not visually checked |
| Hold-to-talk (Right Option) on first packaged build | **FAIL → fixed** | 5 user presses produced 0–168 ms recordings: the stale-key check used `keyState` for modifiers and fired after 250 ms. Fixed to use the session flag state with 2-reading confirmation; **re-test BLOCKED** (needs the user) |
| Escape cancels an active session | PASS | user-pressed Escape cancelled two sessions (`Cancelled with Escape` in log) |
| Cancel via UI during recording | PASS | 3× start/cancel |
| Insertion refused without Accessibility; transcript kept | PASS | log `insert … not completed: accessibility_denied`; entry in History with reason |
| Dictating into Mitterflow's own window treated as external | FAIL → fixed | `isSelf` compared against the helper pid; now compares the main process pid |
| Settings page froze the app (Keychain prompt on status check) | FAIL → fixed | status no longer decrypts; verified Settings opens without Keychain access |
| Orphaned whisper-server after a crash | FAIL → fixed | pid file + reap on next launch; verified with `kill -9` and relaunch |
| Silent/near-silent input → hallucinated "*Painless Music*" | FAIL → fixed | annotation filter widened; unit-tested; live re-test pending |
| Model download in app (real network), progress, SHA-256, verify | PASS | base-q5_1: 29 progress events, `verifying`, `done`, verify = true |
| Model load failure (corrupt ggml file) → error state, recovery | PASS | readiness `error` with loader message; switching back restored `ready` |
| Only loopback network use during local dictation | PASS | `lsof -i`: Electron ↔ whisper-server on 127.0.0.1 only |
| Offline dictation with networking disabled | NOT TESTED | would require changing system network settings; loopback-only evidence above |
| Restart persistence (history/settings) | PASS | history entry from the first packaged build visible after relaunch of a new build |
| IPC validation (unknown method, bad payload, duplicates) | PASS | live CDP calls rejected with errors |
| Insertion into TextEdit / browser text area / VS Code | **BLOCKED** | screen locked while the agent was running; permissions reset by the rebuild |
| Focus change during transcription, clipboard changed during paste, clipboard restore | **BLOCKED** | same |
| Microphone unplug during recording | **BLOCKED** | needs a removable microphone |
| Sleep/wake, lock during recording | NOT TESTED live (handlers implemented; lock-screen cancel observed indirectly) | |
| Overlay does not take focus; Copy button clickable | NOT TESTED visually | screenshots of the screen are not permitted for the agent |
| Tray menu | NOT TESTED visually | created without errors |
| Cloud recognition (OpenAI/Groq) live | BLOCKED | no API key provided; mocked tests only |
| LLM cleanup live (Ollama/cloud) | NOT TESTED | Ollama not installed; mocked tests only |

## 5. Manual desktop checklist (for the user)

Run on the latest `/Applications/Mitterflow.app` (built to `release/mac-arm64/` by `npm run dist:mac`) after granting Microphone, Accessibility and Input Monitoring.

1. TextEdit: hold Right Option, say "Hi Priya, the total is four hundred twenty dollars, not five hundred", release → text appears once.
2. Chrome/Safari text area, then VS Code editor: same.
3. Hold, start speaking, switch to another app before releasing → text is **not** typed; overlay offers Copy.
4. Copy something, dictate, check the clipboard afterwards → your copied item is back.
5. During "Transcribing…", press Esc → nothing is inserted.
6. Tap Right Option quickly several times → no errors, nothing inserted.
7. ⌃⌥Space start/stop; ⌃⌥V pastes the last transcript.
8. Click into a password field and dictate → refused.
9. Unplug a USB/Bluetooth mic mid-recording → audio so far is transcribed, notice shown.
10. Hindi and Gujarati sentences with Language set explicitly; Hinglish with "Roman" script.
11. Turn Wi-Fi off and dictate → still works.

## 6. Windows

| Check | Result |
|---|---|
| Build | NOT TESTED (no Windows machine; no `whisper-server.exe`) |
| Any runtime behavior | NOT TESTED — not certified |

## 7. Update 2026-10-13 … 10-17: specialist models and more languages

All numbers: FLEURS test split (real speech), explicit language, warm model, CER (lower is better).

| Language | Default model (large-v3-turbo q5_0) | With Mitterflow's setup | What changed |
|---|---|---|---|
| English | 2.8% | 2.7% | no-timestamp decoding + pause chunking |
| Hindi | 9.9% | **3.7%** | IIT Madras Hindi specialist (Devanagari script only) |
| Gujarati | 69% | **18.6%** | IIT Madras Gujarati specialist + phrase segmentation + no temperature fallback (5× faster) |
| Telugu | 98% | **5.9%** | IIT Madras Telugu specialist |
| Kannada | 37% | **4.7%** | IIT Madras Kannada specialist + phrase segmentation |
| Tamil | 25% | **18%** | IIT Madras Tamil specialist |
| Urdu | 8.8% | 8.8% | default model |
| Marathi | 31% | 31% | default model (no specialist) |
| Bengali | 62% | 62% | default model — poor |
| Punjabi | 93% | 93% | default model — not usable |
| Malayalam | 103% | 103% | default model — not usable |

Hindi/Gujarati/Telugu/Kannada/Tamil: 20 clips (hi, gu) or 10 clips (others). Other ~90 Whisper languages are
selectable but **not measured**.

Live tests with the user (2026-10-13/14, signed `/Applications/Mitterflow.app`): Gujarati specialist
"હું અમદાવાદમાં રહું છું અને આજે ઓફિસ જઈશ." exact in 1.65 s; Hindi "मैं आज दफ़्तर नहीं आऊंगा, मेरी तबीयत ठीक नहीं है।" exact in 1.4 s;
⌃⌥V paste-last PASS (after fixing modifier interference); offline with Wi-Fi off PASS; permissions survive rebuilds
(stable local signing identity) PASS. Known gap: the Gujarati specialist drops unfamiliar proper names (e.g. "રિશિલ").
VS Code and mic-unplug: NOT TESTED.
