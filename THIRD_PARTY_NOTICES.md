# Third-party notices

Mitterflow is original code. It bundles or downloads the following third-party components.

| Component | Use | License | Source |
|---|---|---|---|
| whisper.cpp v1.9.5 (`whisper-server` binary, includes ggml) | Local speech recognition sidecar | MIT — see `licenses/whisper.cpp-LICENSE.txt` | https://github.com/ggml-org/whisper.cpp |
| OpenAI Whisper model weights (ggml conversions, **downloaded at runtime**, not bundled) | Speech recognition model | MIT (OpenAI Whisper) | https://github.com/openai/whisper · https://huggingface.co/ggerganov/whisper.cpp (revision 5359861c739e955e79d9a303bcbc70fb988958b1) |
| Electron 44 (includes Chromium and Node.js) | Desktop runtime | MIT; Chromium/Node notices in `LICENSES.chromium.html` inside the app bundle | https://www.electronjs.org |
| React 19, React DOM 19 | User interface | MIT | https://react.dev |
| Zod 4 | Input validation | MIT | https://zod.dev |

Build-time only (not shipped): Vite, esbuild, TypeScript, Vitest, electron-builder, Pillow (icon generation), CMake.

Mitterflow is not affiliated with Wispr AI Inc. or Wispr Flow. No code, assets or service endpoints from Wispr Flow are included.
