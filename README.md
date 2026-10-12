# Mitterflow

Local-first voice dictation for macOS. Hold a key, speak, release — the text is pasted into the app you were typing
in. Speech recognition runs on your Mac with [whisper.cpp](https://github.com/ggml-org/whisper.cpp); an optional
bring-your-own-key cloud recognizer is available and always labelled. No account, no telemetry.

Supported languages: English, Hindi, Gujarati and mixed Hindi-English, with **measured, uneven accuracy** — see
[docs/TEST_REPORT.md](docs/TEST_REPORT.md) before relying on Gujarati.

> Status: a working local development build for macOS on Apple Silicon. It is ad-hoc signed and **not notarized**,
> so it is not ready for public distribution. Windows packaging is configured but untested.
> See [docs/KNOWN_LIMITATIONS.md](docs/KNOWN_LIMITATIONS.md).

## Requirements

- macOS 13+ on Apple Silicon (tested on macOS 26.6.2, M4)
- Node.js 22.12+ (`.nvmrc` pins 22.23.3), npm
- Xcode Command Line Tools (`xcode-select --install`) for `swiftc` and `clang`
- CMake (only to build whisper.cpp). Without Homebrew you can use a project-local copy:
  `python3 -m venv .tools/venv && .tools/venv/bin/pip install cmake ninja`
- ~600 MB disk for the recommended speech model

## Build and run

```bash
nvm use                      # Node 22.23.3
npm ci                       # exact dependency versions from package-lock.json
npm run build:helper         # Swift helper → resources/bin/mitterflow-helper
npm run build:whisper        # whisper.cpp v1.9.5 → resources/bin/whisper-server
npm run dev                  # build main/preload/renderer and start Electron
```

Package the macOS app (ad-hoc signed, unsigned DMG/ZIP):

```bash
npm run dist:mac             # → /Applications/Mitterflow.app, release/Mitterflow-0.1.0-arm64.dmg, .zip
```

Tests and evaluation:

```bash
npm run typecheck
npm test                                    # 79 unit tests (Vitest)
python3 -I scripts/fetch-eval-fixtures.py   # FLEURS (CC-BY-4.0) + TTS clips → tests/fixtures/audio (not committed)
npm run eval:asr                            # accuracy/latency → tests/results/
```

## First dictation

1. Open `/Applications/Mitterflow.app` (built to `release/mac-arm64/` by `npm run dist:mac`) (or run `npm run dev`). Mitterflow lives in the menu bar (five bars).
2. Setup walks you through:
   - **Permissions:** Microphone, Accessibility (to paste and detect password fields) and Input Monitoring (for
     hold-to-talk). After switching one on in System Settings you may need to quit and reopen Mitterflow.
   - **Microphone test** with a live level meter.
   - **Shortcuts:** hold **Right Option ⌥** to talk (default); toggle **⌃⌥Space**; **Esc** cancels;
     **⌃⌥V** pastes the last transcript.
   - **Speech model:** download *Whisper large-v3-turbo (q5_0)* (574 MB, SHA-256 verified) or pick your own
     `ggml-*.bin` file.
   - **Test dictation** inside the window.
3. Click into any text field (TextEdit, a browser, VS Code), hold Right Option, speak, release.

If the text cannot be inserted safely (you switched apps, the field changed, it's a password field, or the paste was
not accepted), Mitterflow does **not** type anywhere else. It shows the text with a **Copy** button, keeps it on the
Home page and in the tray menu, and you can paste it with ⌃⌥V.

## Recovery

| Problem | Fix |
|---|---|
| "Hold-to-talk needs Input Monitoring" | System Settings → Privacy & Security → Input Monitoring → enable Mitterflow, then reopen the app |
| "needs Accessibility permission to paste" | System Settings → Privacy & Security → Accessibility → enable Mitterflow |
| Permission switch ON but app says "not granted", or permissions stopped after an update | The entry belongs to an older build. In System Settings remove Mitterflow with "−" and re-add it, or run `tccutil reset Accessibility app.mitterflow.desktop` (and `ListenEvent`, `Microphone`) yourself, then grant again. Use only `/Applications/Mitterflow.app`. |
| Window seems to vanish when reopening | Fixed in this build: the window now comes to the front and Mitterflow shows a Dock icon while its window is open |
| "Speech model not ready" | Settings → Speech model → Download (resumes partial downloads), or "Use a model file…" |
| Model fails to load | Settings → Speech model → Verify; delete and re-download if the checksum fails |
| fn key opens emoji picker | System Settings → Keyboard → "Press 🌐 key to" → Do Nothing, or choose another hold key |
| Reset everything | Quit Mitterflow and delete `~/Library/Application Support/Mitterflow` (history, settings, models, keys) |

## Documentation

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — modules, data flow, security model
- [docs/PRIVACY.md](docs/PRIVACY.md) — audio, history, credentials, network
- [docs/TEST_REPORT.md](docs/TEST_REPORT.md) — automated and manual results, accuracy, latency
- [docs/KNOWN_LIMITATIONS.md](docs/KNOWN_LIMITATIONS.md) — what is missing, artifact paths
- [docs/REFERENCE_ANALYSIS.md](docs/REFERENCE_ANALYSIS.md) — evidence-backed investigation of the reference app
- [docs/ENVIRONMENT.md](docs/ENVIRONMENT.md) — host, toolchain, REA setup
- [docs/PROGRESS.md](docs/PROGRESS.md)

Default settings (no secrets) are documented in [config.example.json](config.example.json); settings are edited in the app and stored in the local database. API keys are entered in the app and
stored encrypted via the macOS Keychain; they never live in config files.

Mitterflow is an independent project and is not affiliated with Wispr AI Inc. or Wispr Flow.
