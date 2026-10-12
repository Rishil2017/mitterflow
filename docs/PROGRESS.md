# Progress

_Last updated: 2026-10-12_

## Done

1. Environment inspected (macOS 26.6.2, Apple M4, native session); Node 22.23.3 installed side-by-side for REA/tests.
2. Reference identity verified: Wispr Flow 1.5.619, Wispr AI INC (C9VQZ78H85), notarized, Electron.
3. REA 6.4.0 static analysis of the copied `app.asar` (partial semantic coverage, recorded) plus targeted bundle
   reading and helper symbol inspection → `docs/REFERENCE_ANALYSIS.md`.
4. whisper.cpp v1.9.5 built (Metal, static) as `whisper-server` sidecar; multilingual models pinned with SHA-256.
5. Mitterflow app: session state machine, controller, capture window, overlay, tray, Swift helper (hold-to-talk tap,
   focus/secure checks, confirmed paste with clipboard restore), offline cleanup, dictionary, snippets, history,
   settings, onboarding, model manager, BYOK cloud ASR, optional LLM cleanup with output guard.
6. Unit tests (Vitest, 79): state machine, controller (cancel/no double insertion/failures/recovery), text pipeline,
   storage/migrations, providers (mocked HTTP), downloads (checksum/resume).
7. Verified on the real Mac: dev and packaged app start; model warm-up; live microphone → whisper → transcript
   (speaker-to-mic test). Packaged ad-hoc `/Applications/Mitterflow.app` (built to `release/mac-arm64/` by `npm run dist:mac`).
8. Accuracy/latency evaluation with FLEURS (real speech) and TTS fixtures → `tests/results/`, `docs/TEST_REPORT.md`.

9. Fixed after real use: premature hold-to-talk release (stale-key check), Keychain prompt blocking the UI,
   self-target detection, orphaned whisper-server after a crash, mic-permission timeout, late mic stream after
   cancel, whisper non-speech hallucinations, Devanagari mark/danda normalization.

## Blocked / needs the user

- Granting Microphone, Accessibility and Input Monitoring to `Mitterflow.app` (macOS permission prompts).
- Physical tests: holding the shortcut, typing into TextEdit/browser/VS Code, focus switching, unplugging a mic,
  real Hindi/Gujarati/mixed speech recordings.
- Developer ID signing + notarization (needs the user's Apple Developer credentials).
- Windows build verification (needs a Windows machine).

## Next action

Run the manual checklist in `docs/TEST_REPORT.md` → "Manual desktop checklist" and record results.
