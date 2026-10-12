# Mitterflow architecture

Mitterflow is an Electron + TypeScript + React desktop app with a small native Swift helper (macOS) and a
whisper.cpp sidecar for local speech recognition. This is our implementation choice; it is not a claim about how
Wispr Flow is built (see `REFERENCE_ANALYSIS.md` for what was observed there).

## Processes

```
┌──────────────────────────── Mitterflow.app (Electron main, Node 24) ────────────────────────────┐
│  DictationController ─ SessionMachine (idle→recording→transcribing→formatting→inserting→idle)    │
│        │            │                 │                     │                                     │
│  CaptureController  AsrProvider       Text pipeline         NativeBridge ── MacHelperBridge       │
│        │            ├ WhisperServer   (cleanup, dictionary,      │          (JSON lines, stdio)    │
│        │            └ CloudAsr (BYOK)  snippets, LLM guard)      │                                 │
│  Store (node:sqlite) · CredentialStore (safeStorage/Keychain) · ModelManager · Tray · IPC         │
└───────┼──────────────────────┼──────────────────────────────────────┼──────────────────────────────┘
        │ IPC (PCM chunks)     │ HTTP 127.0.0.1:<random>              │ stdin/stdout
┌───────┴────────┐   ┌─────────┴──────────┐                 ┌─────────┴───────────────────────────┐
│ capture window │   │ whisper-server     │                 │ mitterflow-helper (Swift)            │
│ hidden, sandbox│   │ whisper.cpp v1.9.5 │                 │ listen-only CGEventTap (shortcut only)│
│ getUserMedia + │   │ Metal, model warm  │                 │ AX focus/secure-field checks          │
│ AudioWorklet   │   └────────────────────┘                 │ NSPasteboard lazy provider + ⌘V       │
└────────────────┘                                          └──────────────────────────────────────┘
   overlay window (non-focusable panel, showInactive)   ·   main window (React UI, sandboxed)
```

| Module | Path | Responsibility |
|---|---|---|
| Desktop/tray/overlay | `src/main/windows.ts`, `src/main/tray.ts`, `src/renderer/overlay` | `app://mitterflow` protocol, window security, non-activating overlay, menu-bar menu |
| Shortcuts & permissions | `src/main/index.ts` (`applyShortcuts`), `native/macos/MitterflowHelper` | Toggle/paste-last via Electron `globalShortcut`; hold-to-talk via the helper's listen-only event tap; Escape registered only during a session |
| Audio capture & VAD | `src/renderer/capture`, `src/renderer/public/pcm-worklet.js`, `src/main/audio/*` | 16 kHz mono Int16 PCM, real RMS level, device fallback/disconnect, silence/too-short rejection |
| Speech recognition | `src/main/asr/whisperServer.ts`, `src/main/asr/cloudProvider.ts` | Local whisper.cpp sidecar lifecycle; optional OpenAI-compatible cloud adapter |
| Cleanup | `src/main/text/cleanup.ts`, `pipeline.ts`, `llmCleanup.ts` | Deterministic offline cleanup; optional LLM rewrite with output guard |
| Insertion | `src/main/platform/*`, helper `insert` command | Target captured at start, re-verified before paste, clipboard snapshot/restore |
| Persistence | `src/main/store/db.ts`, `credentials.ts`, `models/modelManager.ts` | History/dictionary/snippets/settings, encrypted API keys, model downloads |
| IPC contract | `src/shared/ipc.ts`, `src/preload/*` | One validated invoke channel; zod schema per method; sender-origin checks |

## Dictation data flow

1. **Start** (hold key down / toggle / UI): `SessionMachine.start(id)`; the helper captures the *target*
   (frontmost pid, bundle id, focused `AXUIElement`, role/subrole → secure?) and returns a token. The capture window
   opens the microphone; the overlay shows elapsed time and a level meter driven by real RMS values. Escape is
   registered globally for the session's lifetime. The local model is warmed if needed.
2. **Stop** (key up / toggle / max duration / device lost): capture flushes the worklet and releases the device;
   main concatenates PCM. Recordings shorter than `minDurationMs` or whose loudest 100 ms window is below
   `silenceThresholdDb` are rejected without calling the recognizer.
3. **Transcribing**: WAV bytes go to the provider with language (`auto|en|hi|gu`), a vocabulary/script hint built
   from the dictionary, and an `AbortSignal`. whisper.cpp non-speech tags (`[BLANK_AUDIO]` …) are stripped.
4. **Formatting** (skipped in Raw mode): offline cleanup → dictionary spellings → snippets; or LLM rewrite (if
   enabled) whose output must pass `validateRewrite` (numbers, negations, length, not an answer), else offline
   cleanup is used and the fallback is recorded.
5. **Inserting**: password/secure targets are refused; terminal targets have newlines flattened; trailing newlines
   are always removed. The helper re-verifies that the same app and the same focused element (`CFEqual`) still have
   focus, snapshots every clipboard item/type, writes the text as a **lazy** pasteboard item (plus
   `org.nspasteboard.ConcealedType/TransientType/AutoGeneratedType`), posts ⌘V with explicit flags, and waits for the
   target app to request the data. Only a data request counts as success. The previous clipboard is restored only
   if the pasteboard `changeCount` is still ours (user changes are never overwritten).
6. **Done**: result saved to history (if enabled) with per-stage timings; on any non-insertion the transcript stays
   available (overlay Copy button, Home page, tray "Copy last transcript", paste-last shortcut).

Every `await` in the controller is followed by `machine.isCurrent(sessionId, phase)`. A cancelled, failed or
superseded session can therefore never reach insertion, and `inserted` can be accepted only once per session.

## Security model (Electron)

- `contextIsolation: true`, `sandbox: true`, `nodeIntegration: false` for every window; preloads expose only
  narrow functions (no Node, no shell).
- Pages load from a privileged `app://mitterflow` scheme with per-page CSPs (`default-src 'none'`, `connect-src 'none'`).
- Main accepts invokes only from the main window's frame on `app://mitterflow/main/`, validates each payload with zod,
  and drops unknown settings keys. Navigation and `window.open` are blocked.
- Media permission is granted only to the capture page and only for audio.
- No arbitrary command execution bridge exists. External URLs opened: System Settings privacy panes only.

## Client vs server unknowns (reference app)

The reference app sends audio + rich context to hosted services; its models, prompts and server behavior are
unknown from the client package. Mitterflow therefore does not attempt to replicate server behavior: recognition is
whisper.cpp (open weights), cleanup is our own deterministic rules (optionally an LLM the user configures). No
reference endpoints, keys or assets are used.

## Platform adapters

`NativeBridge` (`src/main/platform/nativeBridge.ts`) isolates OS-specific work. macOS uses `MacHelperBridge`.
Windows currently uses `UnsupportedBridge`: toggle shortcut, capture, local recognition and copy-to-clipboard work;
hold-to-talk and verified insertion are **not implemented** for Windows. A Windows helper would use a low-level
keyboard hook (`WH_KEYBOARD_LL`) filtered to the shortcut, UI Automation for focus/secure-field checks, `SendInput`
for Ctrl+V, and must not elevate (UIPI prevents a medium-integrity process from pasting into elevated windows; such
targets should fall back to copy).
