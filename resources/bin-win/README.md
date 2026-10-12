Windows binaries are not built yet. To enable local recognition on Windows, build whisper.cpp's
`whisper-server.exe` (CMake, MSVC) and place it here before `npm run dist:win`. A Windows native helper
(`mitterflow-helper.exe`) for hold-to-talk and verified insertion is not implemented (see docs/KNOWN_LIMITATIONS.md).
