# Reference analysis — Wispr Flow 1.5.619 (macOS arm64)

Scope: a legitimately installed copy at `/Applications/Wispr Flow.app` (identity and hashes in `ENVIRONMENT.md`).
The installation was not modified. All reading was done on a copy in `research/` (gitignored). No proprietary code,
assets, credentials or endpoints were copied into Mitterflow.

## Method and evidence types

| Code | Evidence type | What it can prove |
|---|---|---|
| **REA** | `rea-agents@6.4.0 analyze-javascript-application` on the copied `app.asar` (evidence ID `ev_0b44b1b4…c9c5`, summary in `research/evidence-summary/`) | Static inventory: modules, renderers, preload/contextBridge, IPC literals, workers, storage, native addons, source-map references |
| **JS** | Reading the minified webpack bundles extracted from the same copy (`research/extracted/.webpack/...`, byte offsets cited) | Code that exists in the client. **Not** proof that it executes or which server-side model answers. |
| **BIN** | `plutil`, `codesign`, `nm -u`, `strings` on the Swift helper | Imported OS APIs and embedded log strings — proves capability references, not control flow |
| **DB** | `sqlite3 -readonly ... immutable=1` schema-only reads of the user's own `flow.sqlite` (no rows read) | Local storage shape |
| **DOC** | Public docs at wisprflow.ai / docs.wisprflow.ai | Vendor claims, not verified behavior |

**Not performed:** runtime experiments with the reference app (typing tests, network capture). Running it would send
test audio to the vendor's servers under the user's account; static evidence already answered the architecture
questions. These rows are marked "runtime: not observed".

### REA coverage and limits (from the Evidence record)

- 38 relevant files, 24 JavaScript files parsed, 780 modules, 2 942 findings, 0 parse failures.
- 7 renderer HTML entry points (`hub`, `status`, `overlay`, `scratchpad`, `contextMenu`, `meeting_recorder`, `calendar_reminder`).
- contextBridge keys: `zubridge`, `electron`, `__SENTRY_IPC__`, `__zubridge_subscriptionValidator` (members dynamic/unresolved).
- 161 IPC operations, 10 literal channels (Zubridge state sync), 70 dynamic channel operations — **unresolved by design**.
- 21 `sourceMappingURL` references; **no source maps shipped** (`available: false`).
- **Partial semantic coverage:** the analyzer worker exhausted its heap on `main/index.js` (7.5 MB), `903.js`,
  `extensionBootstrap.js`, `opusEncoder.worker.js`, `renderer/vendor`; other renderers exceeded the result budget.
  Static/module facts were retained; semantic relations for those files are unknown. This is why the deeper answers
  below come from targeted reading of the bundle (JS) rather than REA graph traces.
- ASAR integrity metadata contradicts the bytes of 3 unpacked native files (`better_sqlite3.node`, `node_sqlite3.node`,
  `jabra-device-connector`) — expected after code signing; REA retained them as `observed-untrusted`.

## Architecture in one paragraph

Electron main process (`.webpack/main/index.js`) plus several React renderers. A separate **native Swift helper app**
(`com.electron.wispr-flow.accessibility-mac-app`, LSUIElement) is spawned by main with an extra pipe on fd 3 carrying
JSON messages (`HelperAPIRequest` / `HelperAPIResponse`). The helper owns the global key tap, accessibility queries,
paste and clipboard handling. The renderer captures the microphone with an AudioWorklet at 16 kHz mono; audio is sent
(WAV or Opus, optionally MessagePack-encoded) to **remote services** together with application context; ASR and
LLM formatting run server-side. History, dictionary, notes etc. are stored in a local **plain SQLite** database.

## Evidence table

| Feature | Observed behavior | Evidence location or experiment | Confidence | Unknowns | Our implementation approach |
|---|---|---|---|---|---|
| Framework / packaging | Electron app with webpack bundles, Squirrel.Mac updater, separate notarized Swift helper `.app`; Windows path `Release\Wispr Flow Helper.exe` | BIN (`Frameworks/`, Info.plist); JS main@3661165 (helper path per platform) | High | Windows helper internals | Electron + TS + React; our own Swift helper executable (`native/macos`), Windows adapter stub |
| Global hotkey / hold-to-talk | Dictation keys are **not** Electron `globalShortcut`; the helper sends `KeypressEvent {eventType, index, inputType, key}` to main. `globalShortcut` is only used for `Escape` on a drag overlay and an optional `Alt+K` feature | JS main@3574290, @4787359 (globalShortcut uses); quicktype map `KeypressEventPayload`; BIN imports `CGEventTapCreate`, `CGEventTapEnable`, `CGEventGetFlags` | High | Exact default key and timing constants (minified) | Swift helper with listen-only `CGEventTap`, filtering inside the helper so only shortcut transitions leave it |
| Hold vs toggle ("hands-free") | Indicator states `ACTIVE_PTT` and `ACTIVE_POPO` (push-on/push-off) exist; `popo-lock.wav` sound; extension keybinds accept `holdThresholdMs` / `doubleTapWindowMs`; deep links `start/stop_hands_free` | JS main@ indicator enum (`RESTING`, `ACTIVE_PTT`, `ACTIVE_POPO`, `PROCESSING`…); assets/sounds | High (states) / Medium (gesture rules) | Exact gesture for locking (double-tap vs combo) not resolved | Separate configurable push-to-talk (native) and toggle (accelerator) shortcuts |
| Stuck keys / repeat | Helper request `CheckStaleKeys {keycodes}` → `StaleKeysResponse {staleKeys}`; BIN imports `CGEventSourceKeyState` | quicktype map; BIN `nm -u` | Medium | Polling cadence | Helper polls `CGEventSource.keyState/flagsState` while a hold is active; autorepeat ignored |
| Cancellation | Helper message `CancelPaste` aborts delayed clipboard rendering; Escape usage outside the drag overlay not resolved statically | JS main (CancelPaste); quicktype map | Medium | Whether Escape cancels recording (runtime: not observed) | Escape registered only while a session is active; session IDs make late results inert |
| Audio capture | `getUserMedia` mono, `echoCancellation/noiseSuppression/autoGainControl: false`, `sampleRate: 16000`; AudioWorklet `recorder-processor` emits 640-sample (40 ms) chunks; optional Opus encoding in a worker (`opusscript` WASM); device selection by `deviceId: {exact}` | JS renderer/hub@413229, @1619223; `renderer/dist/recorderWorklet.js`; REA worker `opusEncoder.worker.js` | High | Server-side resampling/VAD | Hidden capture window: getUserMedia + AudioWorklet → 16 kHz Int16 PCM → main |
| Silence / VAD | `numVoicedFramesCurrentlyProcessing`, `silence` / `vad` identifiers in main (10 / 7 hits) | JS main | Low | Algorithm and thresholds | RMS-based empty/silent rejection + whisper `no_speech_prob` check |
| Local vs server | **Transcription and formatting are server-side.** `transcribeChunk` POSTs to a hosted inference endpoint (Baseten "chain" URL) with a 10 s timeout, then a fallback service (`fallbackLevel` 2) and an error after "both services failed". Requires an access token (`NoAccessToken` error). No local ASR model or runtime in the bundle ("whisper" hits are a quiet-voice *Whisper mode* and Signal's bundle ID) | JS main@3076389 (`BASE10_*_ENDPOINT`, `TRANSCRIPTION_TIMEOUT=1e4`), `serializeFlowRequest`, `sendFlowRequest`, `transcribeChunk` | High (client sends to server) | **Which ASR/LLM models run server-side, prompts, retention on the server — unknown** | whisper.cpp locally by default; optional BYO-key cloud ASR, explicitly selected |
| Context sent to server | Request includes: audio or audio packets, app name/bundle ID/URL/type, accessibility words, OCR words, dictionary terms (starred first), **user first/last name**, **textbox contents (≤500 chars)**, nearby text, personalization style, selected languages, previous ASR/LLM text | JS main `serializeFlowRequest`; proto `flow_api.v1.{Context,Textbox,DynamicVocabulary,StyleConfig,…}` | High | Server use of that context | Mitterflow sends nothing by default; cloud ASR receives only audio + language + user dictionary prompt; no screen/textbox context |
| Transcription finalization / formatting | Server returns ASR text and formatted ("LLM") text; history stores `asrText`, `formattedText`, `editedText`, fallback variants, `detectedLanguage`, `averageLogProb`; "Polish" rewrite uses a separate API | DB schema `History`; JS main (`prevAsrText`, `prevLlmText`, `polishText`) | High (shape) | Formatting rules/prompt (server-side) | Raw vs Clean modes; deterministic offline cleanup; optional labeled LLM rewrite |
| Self-corrections | No client-side rule found; presumed server LLM | JS (absence within searched scope only) | Low | Server behavior | Conservative explicit rules ("scratch that", "no wait" for numbers) |
| Foreground app / destination | Helper pushes `AppInfoUpdate {appName, bundleId, url, windowTitle, codingCliAgent}`, `TextBoxInfo {isEditable, contents, beforeText, afterText, selectedText, focusedElementHash, accessibilityIsFunctioning}`; `AXObserver` for `AXFocusedUIElementChanged` | quicktype maps; BIN imports `AXObserverCreate`, strings `AXFocusedUIElementChanged` | High | How hash is compared before paste | Capture pid + AX focused element at start; compare with `CFEqual` before inserting |
| Text insertion | Main sends `PasteText {text, htmlText, transcriptEntityUUID}`; helper replies `PasteOutcome {success, timeElapsedMs}` or `PasteBlocked {reason}`; `PasteAnalytics` records focus change, modifier keys down, privilege issues, clipboard owner | quicktype maps; BIN `CGEventPost`, `CGEventCreateKeyboardEvent` | High | Exact key sequence | Helper posts Cmd+V via `CGEventPost`; AX `kAXSelectedText` insertion for verifiable native fields |
| Clipboard handling | **Delayed clipboard rendering** (`DelayedClipboardProvider`, `pasteboard:item:provideDataForType:`), `org.nspasteboard.ConcealedType`, restore handled asynchronously; "Delayed clipboard timeout -- failed paste likely - no app requested data"; feature flag `disable-clipboard-restore`; `ClipboardChanged` events | BIN strings; JS feature-flag map | High | Restore timing | Same public NSPasteboard technique implemented independently: lazy data provider confirms the target read the clipboard; restore only if `changeCount` unchanged |
| Secure fields | Helper references `AXSecureTextField`; `PasteBlocked {reason}` exists | BIN strings; quicktype | Medium | Exact blocking rules | Refuse insertion into `AXSecureTextField` / secure subrole; offer copy |
| Permissions | Info.plist: microphone; helper plist: Apple Events, Bluetooth; `AXIsProcessTrustedWithOptions`; `systemPreferences.askForMediaAccess`; onboarding permissions list ACCESSIBILITY, MICROPHONE, SCREEN_CAPTURE | BIN plist/imports; JS main | High | — | Onboarding checks Microphone, Accessibility, Input Monitoring; no screen capture |
| History | `History` table with `asrText`, `formattedText`, `audio BLOB`, `screenshot BLOB`, `textboxContents`, `axText`, `app`, `url`, `e2eLatency`, `language`, `micDevice`, … (60+ columns); retention options `store_normally`, `delete_after_24h`, `never_store`; daily backup copies of the DB | DB schema; JS main (retention enum, backup cron) | High | — | SQLite history with raw/final text, provider, language, per-stage latency; audio **off** by default; retention days; history can be disabled |
| Storage encryption | `flow.sqlite` begins with `SQLite format 3\0` → plaintext file, although `better-sqlite3-multiple-ciphers` is bundled | DB header bytes | High | Encrypted fields elsewhere | Plain SQLite, documented honestly as not encrypted |
| Dictionary / snippets | `Dictionary` table; dictionary terms sent as context; `Replacements` proto; snippet add/edit/delete/bulk-import analytics events | DB; JS main; proto names | Medium | Matching rules (server vs client) | Local dictionary (preferred spellings, word-boundary matching) + snippets with explicit trigger phrases |
| Startup / tray | `new Tray` with template image; `setLoginItemSettings({openAtLogin})` | JS main | High | — | Tray menu with status, start/stop, open window; optional open at login |
| Recording overlay | Status/overlay windows: `focusable:false`, `type:"panel"` (mac), `alwaysOnTop`, `transparent`, `frame:false`, `skipTaskbar`, shown with `showInactive` | JS main@4762755, @4767335 | High | — | Non-activating panel overlay shown with `showInactive()`, `focusable:false` |
| Error states | Persistent notification after helper relaunch limit (`HelperPersistentFailure`), helper restarts with backoff, `HelperLoadingError` | JS main@3661165 | High | — | Helper supervisor with backoff; UI shows helper status |
| Telemetry | Sentry, PostHog, Segment keys passed to the helper's environment | JS main helper spawn env | High | — | **None.** Mitterflow has no telemetry |
| Account / billing | Supabase auth, access token required for transcription | JS; `NoAccessToken` error | High | — | No account; local use only |

## Client vs server — what is known

- **Verified (client):** audio capture parameters, the helper protocol, what context the client puts into requests,
  timeouts and fallback order, local storage shape, clipboard technique.
- **Inference:** that a hosted pipeline performs ASR followed by LLM formatting (request has `pipeline` steps,
  `prev_asr_text`/`prev_llm_text`, history stores ASR vs formatted text).
- **Unknown:** server models, prompts, formatting rules, accuracy, server-side retention, how context is used.
  Mitterflow does not claim parity with any of these.

An embedded service credential string exists in the client bundle; it was not recorded, used or reproduced.
