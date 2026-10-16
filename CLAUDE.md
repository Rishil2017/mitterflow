# Mitterflow — notes for Claude Code

Mitterflow is a local-first voice dictation desktop app (Electron + TypeScript + React + Vite, whisper.cpp sidecar,
Swift helper on macOS). Product name is exactly **Mitterflow**; package slug `mitterflow`.

## Working with the owner

- Reply in short, simple Hinglish (Roman script). One instruction or one question per message; no long lists.
- The owner tests by hand; explain what to click/say, then wait for the result.

## Where things stand (2026-10-17)

- macOS (Apple Silicon) build works end to end and was live-tested by the owner: hold Right Option to dictate,
  verified paste, Esc cancel, password-field refusal, clipboard restore, ⌃⌥V paste-last, offline use.
- Languages: all 100 Whisper languages selectable. Measured CER (FLEURS): en 2.7%, hi 3.7%, kn 4.7%, te 5.9%,
  ur 8.8%, ta 18%, gu 18.6%, mr 31%; bn/pa/ml poor. Hindi/Gujarati/Tamil/Telugu/Kannada use IIT Madras
  specialist models (Apache-2.0) converted with `scripts/convert-indic-model.sh` (not downloadable; must be built).
- Full history: `docs/PROGRESS.md`, results: `docs/TEST_REPORT.md`, limits: `docs/KNOWN_LIMITATIONS.md`,
  design: `docs/ARCHITECTURE.md`, reference investigation: `docs/REFERENCE_ANALYSIS.md`.

## Next work (owner moved to a Windows laptop)

1. **Windows support** — currently `UnsupportedBridge` (`src/main/platform/nativeBridge.ts`): no hold-to-talk,
   no verified insertion. Needed: a Windows helper (low-level keyboard hook filtered to the shortcut, UI Automation
   focus/secure-field checks, `SendInput` Ctrl+V with clipboard snapshot/restore, no elevation), plus building
   `whisper-server.exe` (CMake/MSVC) into `resources/bin-win/`. Then `npm run dist:win`.
2. Scripts assume macOS (`stat -f`, `~/Library/Application Support`, `swiftc`); port `build-whisper.sh` and
   `convert-indic-model.sh` for Windows (app data dir is `%APPDATA%\Mitterflow`).
3. Before public release: Apple Developer ID + notarization, Windows code signing, auto-update, better
   Bengali/Punjabi/Malayalam, Gujarati proper-name drops.

## Commands

```bash
npm ci
npm run typecheck
npm test            # 89 unit tests
npm run build       # main/preload (esbuild) + renderer (vite)
npm run dist:mac    # macOS only
```

Node 22.12+ (`.nvmrc`). Never commit `research/` contents, model files, API keys, or Wispr Flow material.
