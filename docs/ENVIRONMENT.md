# Environment

Recorded 2026-10-12 at the start of the Mitterflow project. All values were read from the host, not assumed.

## Host

| Item | Value | How verified |
|---|---|---|
| OS | macOS 26.6.2 (build 25G83) | `sw_vers` |
| Architecture | arm64 (Apple M4, 10 cores, 16 GB RAM) | `uname -m`, `sysctl` |
| Session type | Native local desktop session (Claude Code desktop app, Code tab). Not WSL/SSH/container. | Platform `darwin`, GUI apps reachable |
| Primary target | **macOS arm64**. Windows is the secondary, untested target (packaging config + adapter stubs only). | — |

## Toolchain

| Tool | Version | Notes |
|---|---|---|
| Node (default, nvm) | 20.20.2 | Left untouched as the user's default. |
| Node (project) | 22.23.3 | Installed side-by-side with `nvm install 22`; pinned in `.nvmrc`. Required by REA 6.4.0 (`^22.19 \|\| ^24.11 \|\| >=26`) and by Vitest. |
| npm | 10.9.9 (with Node 22) | |
| Electron | 44.7.0 (embeds Node 24.21.0, Chromium 152) | `node:sqlite` verified working inside Electron 44. |
| Xcode | Command Line Tools only (`/Library/Developer/CommandLineTools`) | No full Xcode. Swift 6.3.3 `swiftc` available. |
| clang | Apple clang (CLT) | |
| CMake | 3.31.6 in project-local venv `.tools/venv` (pip) | Homebrew is not installed; nothing was installed system-wide. |
| Python | 3.13.5 | |
| git | /usr/bin/git | |

## Desktop test access

- Built-in browser pane and the user's GUI session are available.
- **No synthetic input permission is assumed.** Posting keyboard events or reading other apps' UI requires
  macOS Accessibility / Input Monitoring grants that only the user can approve in System Settings.
  Tests that need a human pressing a physical key, speaking into the microphone or granting a TCC permission
  are marked BLOCKED (needs user) in `docs/TEST_REPORT.md` until the user performs them.
- TCC note: processes launched from Claude Code inherit Claude.app as their "responsible process", so
  permissions for the *development* run would be attributed to Claude.app. Real permission tests are done
  on the packaged `Mitterflow.app` launched through LaunchServices (`open`).

## REA (reverse-engineering framework)

| Item | Value |
|---|---|
| Package | `rea-agents` |
| Resolved / pinned version | **6.4.0** (npm `latest` on 2026-10-12) — all commands use `npx -y rea-agents@6.4.0` |
| Runtime | Node 22.23.3 (explicit PATH prefix; default Node 20 is rejected by REA's engine range) |
| MCP registration for Claude Code | **Not applied.** `rea setup --client claude_code --dry-run --json` planned two local changes (add MCP entry to `~/.claude.json` with backup `~/.claude.json.rea.backup`; install skill to `~/.claude/skills/reverse-engineer-anything`). Not applied because (a) the running session cannot reconnect without a restart and (b) the registered command `npx -y rea-agents@6.4.0 mcp` would be launched with the default Node 20 and fail REA's engine check. The CLI covers the static Electron analysis this project needs. |
| Workflow skill | Read from the package (`skills/reverse-engineer-anything/SKILL.md`, skill version 37, `references/javascript-applications.md`). Not installed. |
| Native providers | Ghidra: not configured. IDA: not configured. Hopper: not installed. Not needed — the questions were answered from the JavaScript bundle plus symbol/strings inspection of the Swift helper (see REFERENCE_ANALYSIS.md). |

To apply REA's MCP setup later (optional):

```bash
PATH="$HOME/.nvm/versions/node/v22.23.3/bin:$PATH" npx -y rea-agents@6.4.0 setup --client claude_code
```

Then make sure Claude Code starts with Node ≥22.19 on PATH and restart it; a passing config check is not proof the
running session has reconnected.

## Reference application identity

| Field | Value |
|---|---|
| Path | `/Applications/Wispr Flow.app` |
| Bundle ID | `com.electron.wispr-flow` |
| Name / version | Wispr Flow 1.5.619 (`base10CommitHash` b4e7c41e…) |
| Publisher | Developer ID Application: **Wispr AI INC (C9VQZ78H85)**, notarized (`spctl`: accepted, Notarized Developer ID) |
| Product URL | package.json author URL `https://wisprflow.ai`, support@wisprflow.ai — matches the provisional reference |
| Architecture | arm64 main executable; universal (x86_64+arm64) Swift helper |
| Framework | Electron (Electron Framework.framework, `app.asar`, webpack bundles) — verified from bundle contents |
| Entry point | `package.json` `main: .webpack/main` → `.webpack/main/index.js` |
| SHA-256 `app.asar` | `92296dc71d7ebf330d0c672e6c40fd7dabc12dc87b4711df7d346dabc56b6a8a` |
| SHA-256 main executable | `c7d849e21fe8635bf3a15c8be13619c056d482e64b2d77e726a4682b7e2d6881` |
| Swift helper | `Contents/Resources/swift-helper-app-dist/Wispr Flow.app`, bundle ID `com.electron.wispr-flow.accessibility-mac-app`, v1.5.598, SHA-256 `498665f3e8544c1d5c96ce5456216cb383e9885c1c8ba9a5bffc34457dd435ba` |

The name "Whisper Flow" was resolved to this app: the installed artifact's publisher, URL and identifiers all agree with wisprflow.ai, so no clarification was needed.
The installation was not modified; analysis used a copy under `research/reference-copy/` (gitignored).
