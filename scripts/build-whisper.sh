#!/usr/bin/env bash
# Fetches whisper.cpp at a pinned tag, builds whisper-server (static, Metal embedded on macOS)
# and copies it to resources/bin/. Requires cmake (a project-local copy is used if present).
set -euo pipefail
cd "$(dirname "$0")/.."
TAG="v1.9.5"
COMMIT_EXPECTED="${WHISPER_COMMIT:-}"
if [[ -x .tools/venv/bin/cmake ]]; then export PATH="$PWD/.tools/venv/bin:$PATH"; fi
command -v cmake >/dev/null || { echo "cmake not found. Install it (e.g. python3 -m venv .tools/venv && .tools/venv/bin/pip install cmake ninja)" >&2; exit 1; }
if [[ ! -d vendor/whisper.cpp ]]; then
  git clone --depth 1 --branch "$TAG" https://github.com/ggml-org/whisper.cpp vendor/whisper.cpp
fi
cd vendor/whisper.cpp
echo "whisper.cpp $(git describe --tags --always) ($(git rev-parse HEAD))"
GEN=(); command -v ninja >/dev/null && GEN=(-G Ninja)
EXTRA=()
if [[ "$(uname)" == "Darwin" ]]; then EXTRA=(-DGGML_METAL=ON -DGGML_METAL_EMBED_LIBRARY=ON -DCMAKE_OSX_DEPLOYMENT_TARGET=13.0); fi
cmake -B build "${GEN[@]}" -DCMAKE_BUILD_TYPE=Release -DBUILD_SHARED_LIBS=OFF -DWHISPER_BUILD_TESTS=OFF -DWHISPER_BUILD_SERVER=ON -DWHISPER_BUILD_EXAMPLES=ON "${EXTRA[@]}" >/dev/null
cmake --build build -j --target whisper-server whisper-cli whisper-quantize >/dev/null
cd ../..
mkdir -p resources/bin resources/licenses
cp vendor/whisper.cpp/build/bin/whisper-server resources/bin/whisper-server
cp vendor/whisper.cpp/LICENSE resources/licenses/whisper.cpp-LICENSE.txt
echo "copied whisper-server to resources/bin/"
