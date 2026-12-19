<div align="center">

<img src="resources/assets/icon.png" width="120" height="120" alt="Mitterflow logo" />

# Mitterflow

### Hold a key, speak, release. Your words appear where you were typing.

Private voice dictation for macOS. Speech recognition runs **on your Mac** with [whisper.cpp](https://github.com/ggml-org/whisper.cpp), so your voice never leaves your computer. No account, no subscription, no telemetry.

[![CI](https://github.com/Rishil2017/mitterflow/actions/workflows/ci.yml/badge.svg)](https://github.com/Rishil2017/mitterflow/actions/workflows/ci.yml)
![macOS](https://img.shields.io/badge/macOS-13%2B%20Apple%20Silicon-111?logo=apple&logoColor=white)
![Electron](https://img.shields.io/badge/Electron-44-47848f?logo=electron&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178c6?logo=typescript&logoColor=white)
![whisper.cpp](https://img.shields.io/badge/ASR-whisper.cpp-f97316)
![Tests](https://img.shields.io/badge/tests-89%20passing-22c55e)
![License: MIT](https://img.shields.io/badge/License-MIT-22c55e)
[![Buy Me a Coffee](https://img.shields.io/badge/Buy%20me%20a%20coffee-support-ffdd00?logo=buymeacoffee&logoColor=black)](https://buymeacoffee.com/rishil)

<img src="docs/hero.png" alt="Mitterflow home screen with the recording overlay" width="100%" />

</div>

---

## ✨ Why Mitterflow?

Typing is slow. Most dictation tools fix that by sending your voice, and often your screen, to someone else's server. Mitterflow does the whole job on your own machine.

| | Benefit |
|---|---|
| 🔒 **Private by design** | Audio goes from the mic to a local whisper.cpp process over `127.0.0.1`. Nothing is uploaded unless you choose a cloud provider with your own key. |
| ✈️ **Works offline** | Turn off Wi-Fi and keep dictating. |
| ⚡ **Fast** | About 1–2 seconds from releasing the key to text on screen on Apple Silicon (measured). |
| 🌏 **Strong on Indian languages** | Built-in support for specialist models: Hindi 3.7%, Telugu 5.9%, Kannada 4.7% character error rate on real speech. |
| 🎯 **Never types in the wrong place** | It checks that the same app and text field are still focused, refuses password fields, and restores your clipboard afterwards. |
| 🆓 **Free and open source** | MIT licensed. No account, no analytics, no crash reporting, no update pings. |

---

## 🎬 How it works

```
 Hold Right Option ──► mic opens ──► 16 kHz audio ──► whisper.cpp (local) ──► cleanup ──► verified paste
        │                                                    │                    │              │
   release to stop                                   language-aware      punctuation,     same app & field?
                                                     model selection     dictionary,       not a password?
                                                                         snippets          clipboard restored
```

If the text can't be inserted safely, Mitterflow **does not type anywhere else**. It shows the transcript with a Copy button, keeps it on the Home page and in the menu bar, and you can paste it later with <kbd>⌃</kbd><kbd>⌥</kbd><kbd>V</kbd>.

---

## 📸 Tour

<table>
<tr>
<td width="50%"><b>Home</b><br/>Shortcuts, engine status and your last transcript with per-stage timings.<br/><br/><img src="docs/screenshots/home.png" alt="Home screen, dark mode" /></td>
<td width="50%"><b>Light mode</b><br/>Follows your macOS appearance automatically.<br/><br/><img src="docs/screenshots/home-light.png" alt="Home screen, light mode" /></td>
</tr>
<tr>
<td width="50%"><b>History</b><br/>Search, copy, retry or export past dictations. Auto-deletes after 30 days (configurable).<br/><br/><img src="docs/screenshots/history.png" alt="History page" /></td>
<td width="50%"><b>Dictionary</b><br/>Teach it names, jargon and preferred spellings. Terms also guide the recognizer.<br/><br/><img src="docs/screenshots/dictionary.png" alt="Dictionary page" /></td>
</tr>
<tr>
<td width="50%"><b>Snippets</b><br/>Say "my email signature" and get the full text.<br/><br/><img src="docs/screenshots/snippets.png" alt="Snippets page" /></td>
<td width="50%"><b>Settings</b><br/>Shortcuts, microphone, models, output style, privacy and permissions.<br/><br/><img src="docs/screenshots/settings.png" alt="Settings page" /></td>
</tr>
</table>

<p align="center">
<img src="docs/screenshots/overlay-recording.png" alt="Recording overlay with a live level meter" width="420" /><br/>
<sub>A small, non-focusing overlay shows a live mic meter while you talk.</sub>
</p>

---

## 🧩 Features

**Dictation**
- Hold-to-talk (default <kbd>Right Option</kbd>) or toggle (<kbd>⌃</kbd><kbd>⌥</kbd><kbd>Space</kbd>), <kbd>Esc</kbd> to cancel
- Paste the last transcript anywhere with <kbd>⌃</kbd><kbd>⌥</kbd><kbd>V</kbd>
- "Try it here" test mode inside the app
- Lives in the menu bar; optional launch at login

**Recognition**
- whisper.cpp with Metal acceleration; models downloaded in-app with SHA-256 verification and resumable downloads
- All 100 Whisper languages selectable, plus auto-detect
- Specialist models for Hindi, Gujarati, Tamil, Telugu and Kannada (picked automatically per language)
- Mixed Hindi-English (Hinglish) with a Roman-script option
- Optional cloud recognition with **your own** API key (OpenAI-compatible), always clearly labeled

**Output**
- Raw or Clean mode: punctuation, capitalization, filler removal and simple self-corrections ("scratch that")
- Personal dictionary and trigger-phrase snippets
- Optional language-model cleanup with a local Ollama model or your own provider

**Safety and privacy**
- Verified insertion: same app and focused field, password fields refused, clipboard restored
- Listen-only key monitor that only reports your shortcut, never other keystrokes
- API keys stored with the macOS Keychain, never in config files
- No telemetry, no account, no screen reading

---

## 📊 Accuracy

Measured on the [FLEURS](https://huggingface.co/datasets/google/fleurs) test set (real read speech), language set explicitly, character error rate (lower is better):

| Language | Default Whisper model | Mitterflow setup | Model |
|---|---|---|---|
| English | 2.8% | **2.7%** | large-v3-turbo |
| Hindi | 9.9% | **3.7%** | IIT Madras Hindi specialist |
| Kannada | 37% | **4.7%** | IIT Madras Kannada specialist |
| Telugu | 98% | **5.9%** | IIT Madras Telugu specialist |
| Urdu | 8.8% | 8.8% | large-v3-turbo |
| Tamil | 25% | **18%** | IIT Madras Tamil specialist |
| Gujarati | 69% | **18.6%** | IIT Madras Gujarati specialist |

Full method, latency numbers and limitations: [docs/TEST_REPORT.md](docs/TEST_REPORT.md).

---

## 🚀 Run it on your Mac

### Requirements

- macOS 13 or newer on Apple Silicon
- About 1 GB of free disk space (app + recommended model)

### Step by step

1. **Install Apple's command line tools** (for the Swift helper and C++ build):
   ```bash
   xcode-select --install
   ```

2. **Install Node.js 22.** The easiest way is [nvm](https://github.com/nvm-sh/nvm):
   ```bash
   curl -o- https://raw.githubusercontent.com/nvm-sh/nvm/v0.40.1/install.sh | bash
   nvm install 22
   ```

3. **Install CMake** (only needed to build whisper.cpp). Either `brew install cmake`, or without Homebrew:
   ```bash
   python3 -m venv .tools/venv && .tools/venv/bin/pip install cmake ninja
   ```

4. **Download and build Mitterflow:**
   ```bash
   git clone https://github.com/Rishil2017/mitterflow.git
   cd mitterflow
   nvm use
   npm ci
   npm run build:helper     # native macOS helper
   npm run build:whisper    # whisper.cpp speech engine
   npm run dev              # start the app
   ```

5. **Follow the setup screen.** It walks you through:
   - **Permissions:** Microphone, Accessibility (to paste and detect password fields) and Input Monitoring (for hold-to-talk). After turning one on in System Settings you may need to reopen the app.
   - **Microphone test** with a live level meter.
   - **Speech model:** download *Whisper large-v3-turbo* (574 MB) or pick your own `ggml-*.bin` file.

6. **Dictate.** Click into any text field (Notes, a browser, VS Code), hold <kbd>Right Option</kbd>, speak, release.

### Build a standalone app

```bash
npm run dist:mac
```

This creates `Mitterflow.app` plus a DMG and ZIP in `release/`. The build is ad-hoc signed and not notarized, so the first time you open it use **right-click → Open**.

### Optional: Indian-language specialist models

These models are converted from the IIT Madras SPRING Lab fine-tuned Whisper models (Apache-2.0):

```bash
bash scripts/convert-indic-model.sh hindi      # or gujarati, tamil, telugu, kannada
```

Needs Python 3, Git and about 8 GB of free disk space. Mitterflow uses the specialist automatically when you pick that language.

---

## ⌨️ Default shortcuts

| Shortcut | Action |
|---|---|
| Hold <kbd>Right Option</kbd> | Talk while held, release to insert |
| <kbd>⌃</kbd><kbd>⌥</kbd><kbd>Space</kbd> | Start / stop (toggle) |
| <kbd>Esc</kbd> | Cancel the current dictation |
| <kbd>⌃</kbd><kbd>⌥</kbd><kbd>V</kbd> | Paste the last transcript |

All shortcuts can be changed in Settings.

---

## 🔒 Privacy

- **Local mode (default):** audio stays in memory and goes only to the local whisper.cpp process. No temporary audio files.
- **Cloud mode (opt-in):** only the audio, language and your dictionary terms go to the provider you configure.
- **History** is stored in a local SQLite file (not encrypted) and can be turned off, limited or deleted at any time.
- **Logs** contain events and errors only, never transcripts, clipboard contents or keystrokes.

Details: [docs/PRIVACY.md](docs/PRIVACY.md).

---

## 🛠️ Troubleshooting

| Problem | Fix |
|---|---|
| "Hold-to-talk needs Input Monitoring" | System Settings → Privacy & Security → Input Monitoring → enable Mitterflow, then reopen the app |
| "Needs Accessibility permission to paste" | System Settings → Privacy & Security → Accessibility → enable Mitterflow |
| Permission is on but the app says it isn't | The entry belongs to an older build. Remove Mitterflow with "−" in System Settings and add it again, or run `tccutil reset Accessibility app.mitterflow.desktop` |
| "Speech model not ready" | Settings → Speech model → Download (resumes partial downloads), or "Use a model file…" |
| Model fails to load | Settings → Speech model → Verify; delete and download again if the checksum fails |
| fn key opens the emoji picker | System Settings → Keyboard → "Press 🌐 key to" → Do Nothing, or choose another hold key |
| Reset everything | Quit Mitterflow and delete `~/Library/Application Support/Mitterflow` |

---

## 🧱 Tech stack

| Area | Tools |
|---|---|
| App | Electron 44, TypeScript (strict), React 19, Vite |
| Speech | whisper.cpp v1.9.5 sidecar (Metal), OpenAI Whisper and IIT Madras model weights |
| Native | Swift helper: listen-only `CGEventTap`, Accessibility focus checks, verified ⌘V paste |
| Storage | `node:sqlite`, macOS Keychain for API keys |
| Validation | Zod on every IPC call |
| Tests | Vitest (89 unit tests), ASR evaluation harness |

```
src/
  main/        Electron main process: session state machine, ASR providers, text pipeline, storage, models
  preload/     Minimal, validated bridges for each window
  renderer/    React UI (main window), recording overlay, hidden audio capture window
  shared/      Types, settings schema, IPC contracts
native/macos/  Swift helper (hotkey, focus, paste)
scripts/       Build helpers, whisper.cpp build, model conversion, evaluation
tests/         Unit tests and evaluation fixtures
docs/          Architecture, privacy, test report, limitations
```

| Command | What it does |
|---|---|
| `npm run dev` | Build and start the app |
| `npm test` | Run the unit tests |
| `npm run typecheck` | Type-check everything |
| `npm run eval:asr` | Measure accuracy and latency on downloaded fixtures |
| `npm run dist:mac` | Package the macOS app |

More: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) · [docs/KNOWN_LIMITATIONS.md](docs/KNOWN_LIMITATIONS.md)

---

## 🗺️ Roadmap

- [ ] Windows support (keyboard hook, UI Automation focus checks, verified paste)
- [ ] Signed and notarized macOS release
- [ ] Auto-update
- [ ] Better Bengali, Punjabi and Malayalam
- [ ] Keep unfamiliar proper names in Gujarati

Ideas and bug reports are welcome in [Issues](https://github.com/Rishil2017/mitterflow/issues).

---

## 🤝 Contributing

1. Fork the repo and create a branch: `git checkout -b feature/my-idea`
2. Run `npm run typecheck` and `npm test`
3. Open a pull request with a short description

---

## ☕ Support

Mitterflow is free, open source and has no ads, account or tracking. If it saves you some typing, you can support its development:

<a href="https://buymeacoffee.com/rishil"><img src="https://img.shields.io/badge/Buy%20me%20a%20coffee-%E2%98%95-ffdd00?style=for-the-badge&logo=buymeacoffee&logoColor=black" alt="Buy Me a Coffee" /></a>

Starring the repo and sharing it with a friend helps too.

---

## 🙏 Acknowledgements

- [whisper.cpp](https://github.com/ggml-org/whisper.cpp) by Georgi Gerganov and contributors
- [OpenAI Whisper](https://github.com/openai/whisper) model weights
- [IIT Madras SPRING Lab](https://huggingface.co/vasista22) fine-tuned Indian-language Whisper models
- [FLEURS](https://huggingface.co/datasets/google/fleurs) speech dataset (CC-BY-4.0) for evaluation

## 📄 License

[MIT](./LICENSE). Third-party components and their licenses are listed in [THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md).

---

<div align="center">

**If Mitterflow saves you some typing, please give it a ⭐. It helps others find it.**

</div>
