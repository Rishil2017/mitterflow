# Known limitations

## Release status

| Category | Status |
|---|---|
| Reference investigation | Static investigation complete for the core questions (REA + targeted bundle/helper reading). Runtime experiments with the reference app were **not performed**. REA semantic coverage of the largest bundles is partial (heap/result limits, recorded in the evidence summary). |
| Core application working (macOS) | Yes for capture → local recognition → cleanup → result, verified on this Mac. Cross-app insertion and hold-to-talk depend on the manual checklist in `TEST_REPORT.md`. |
| Packaged | Yes: ad-hoc signed `Mitterflow.app`, DMG and ZIP for macOS arm64. |
| Distribution ready | **No.** Needs Developer ID signing, hardened runtime and notarization with the owner's Apple credentials; Windows is untested. |

## Build artifacts

| Artifact | Path | Notes |
|---|---|---|
| macOS app (arm64) | `/Applications/Mitterflow.app` (built to `release/mac-arm64/` by `npm run dist:mac`) | Ad-hoc signed, not notarized |
| macOS DMG | `release/Mitterflow-0.1.0-arm64.dmg` | Same app; Gatekeeper will warn on other Macs. SHA-256 `52bb38e0cbc1bfe21c963681d92cbad45f191ba5185474f6cb8814812c73002e` |
| macOS ZIP | `release/Mitterflow-0.1.0-arm64-mac.zip` | Same app. SHA-256 `0accd91cba4cf77de15b305681492bf356cef390459c9e4ca4a78786813d9d30` |
| Windows installer | not produced | Packaging config exists (`build.win`, NSIS); no Windows binaries or Windows test machine |

## Platform

- **Windows:** no native helper → no hold-to-talk and no verified insertion; `whisper-server.exe` not built.
  The toggle shortcut, capture, cloud recognition and copy-to-clipboard paths are platform-neutral but **untested**
  on Windows. Do not treat the Windows configuration as verified.
- **Intel Macs:** not built (the helper and whisper.cpp scripts support `MITTERFLOW_ARCHS="arm64 x86_64"` and
  CMake flags, but no universal build was produced or tested).
- **Ad-hoc signing:** macOS ties Accessibility/Input Monitoring grants to the exact build. Every rebuild requires
  removing and re-granting Mitterflow in System Settings. A Developer ID-signed build would keep grants across updates.

## Recognition and languages

- Accuracy is uneven across languages; see `TEST_REPORT.md` for measured CER/WER. Gujarati quality with the
  recommended turbo model is poor; see the report for the larger-model comparison.
- Automatic language detection is slower (an extra detection pass) and less reliable than choosing the language;
  Hindi speech was sometimes detected as Urdu (Arabic-script output) and Gujarati as Hindi.
- Mixed Hindi-English: output script depends on the recognizer hint. Results come from synthetic TTS only; real
  code-mixed speech has not been measured.
- Whisper may produce text for noise or music; Mitterflow rejects silent/very short recordings and strips
  non-speech tags, but hallucinations on non-speech audio are still possible.
- No streaming/partial results: text appears after you stop speaking.
- The microphone opens when you press the shortcut (~125–160 ms measured); words spoken before that are not captured.

## Cleanup

- Offline cleanup is deliberately conservative (fillers, stutters, explicit "scratch that", numeric "no wait",
  ordinal lists, capitalization, Hindi danda). It does not fix grammar or rephrase.
- Spoken punctuation and contractions handling are English-only.
- The optional LLM rewrite depends on the model you configure; its guard rejects changed numbers/negations but
  cannot prove meaning is preserved.

## Insertion

- Paste is confirmed only when the target app requests the clipboard data. Some apps read the clipboard lazily or
  not at all for ⌘V; those report "not accepted" and keep the text for manual paste.
- Secure Keyboard Entry (e.g. Terminal's setting) or an active password field blocks the event tap and insertion.
- Apps running with higher privileges or in sandboxes that ignore synthetic ⌘V cannot receive text.
- The listen-only event tap cannot suppress the shortcut key, so a hold key that types something on its own would
  still reach the app; modifier-only hold keys (default Right Option) avoid this.

## Storage

- History is plain SQLite and **not encrypted**.
- Retry requires saved audio, which is off by default.

## Release steps not done (need the owner's credentials)

1. Developer ID Application certificate in the login keychain; set `build.mac.identity` to it.
2. `build.mac.hardenedRuntime: true` (entitlements in `build/entitlements/mac.plist` already list audio input and JIT).
3. Notarize (`notarize` options or `xcrun notarytool submit … --wait`) and staple.
4. Sign the Windows installer with a code-signing certificate after building and testing on Windows.

Do not disable Gatekeeper to run the local build; open it once with right-click → Open if macOS blocks it.

## Dependencies

- `npm audit` reports 8 moderate advisories in electron-builder's build-time dependency chain (not shipped in the app).
