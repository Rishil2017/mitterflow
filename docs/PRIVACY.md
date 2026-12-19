# Privacy

Mitterflow is a personal, local-first app. It has **no account, no telemetry, no analytics, no crash reporting
and no update checks**.

## Audio

- The microphone is opened only between the start and end of a dictation (or a 3-second microphone test you start)
  and is released on stop, cancel, error, sleep/lock and quit.
- **Local mode (default):** audio is held in memory, encoded to WAV and sent over a loopback HTTP connection
  (`127.0.0.1`, random port) to the bundled whisper.cpp process. It never leaves the computer.
- **No temporary audio files** are written during normal dictation.
- **Keep audio** is off by default. If you turn it on, each history entry's WAV is saved to
  `~/Library/Application Support/Mitterflow/audio/` (mode 600) so you can retry recognition later. Turning it off,
  deleting an entry, deleting all history, or retention expiry deletes those files; orphaned files are removed.
- **Cloud mode** (only when you select it and save your own key): each recording is uploaded as WAV, together with
  the model name, language choice and your dictionary terms (as a recognition hint), to the provider URL shown in
  Settings. That provider's terms, retention and billing apply. Nothing else (no screen content, no app names, no
  text from other apps) is sent.

## Text

- **History** (on by default, 30-day retention, configurable or off) is stored in
  `~/Library/Application Support/Mitterflow/mitterflow.sqlite`: raw and final text, time, provider/model,
  language, target app name, outcome and per-stage latency. **This file is plain SQLite and is not encrypted**;
  anyone with access to your user account can read it. You can delete single entries, delete all, or export.
- **Advanced cleanup with a language model** is off by default. With Ollama the transcript stays on this computer;
  with OpenAI/Groq/custom URL the transcript text is uploaded to that provider.
- Logs (`~/Library/Application Support/Mitterflow/logs/mitterflow.log`) record events and errors only — never
  transcripts, clipboard contents, typed keys or API keys.

## Keyboard and screen

- Hold-to-talk uses a macOS *listen-only* event tap inside the helper process. It compares key events against your
  configured shortcut in memory and reports only "shortcut down/up/used as part of a key combination". Other
  keystrokes are not recorded, stored or sent anywhere.
- Accessibility access is used to read the focused element's role (to detect password fields and verify focus) and
  to post ⌘V. Mitterflow does not read text from other apps.
- No screen recording or OCR.

## Clipboard

When pasting, Mitterflow snapshots the current clipboard, places the transcript on it (marked as transient/concealed
so clipboard managers skip it), and restores your previous clipboard afterwards — unless something else changed the
clipboard in the meantime, in which case it is left alone.

## Credentials

API keys are encrypted with Electron `safeStorage`, whose key is held in the macOS Keychain, and saved as
ciphertext in `credentials.json` (mode 600). Keys are never shown back, logged, exported or sent to the UI.

## Network summary

| When | Destination | Data |
|---|---|---|
| Downloading a model (you click Download) | huggingface.co (pinned revision) | HTTP request for the model file |
| Cloud recognition selected | provider you configure | WAV audio, model, language, dictionary hint, your key |
| LLM cleanup with a cloud provider | provider you configure | transcript text, your key |
| Otherwise | nothing | — |

After a model is installed, local dictation works with networking disabled.
