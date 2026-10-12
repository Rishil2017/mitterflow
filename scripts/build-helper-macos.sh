#!/usr/bin/env bash
# Builds the Mitterflow native helper (macOS) into resources/bin/mitterflow-helper.
set -euo pipefail
cd "$(dirname "$0")/.."
if [[ "$(uname)" != "Darwin" ]]; then echo "macOS helper can only be built on macOS" >&2; exit 1; fi
mkdir -p resources/bin build/helper
ARCHS="${MITTERFLOW_ARCHS:-arm64}"
OUTS=()
for arch in $ARCHS; do
  swiftc -O -target "${arch}-apple-macos13.0" -framework AppKit -framework ApplicationServices -framework Carbon \
    native/macos/MitterflowHelper/main.swift -o "build/helper/mitterflow-helper-${arch}"
  OUTS+=("build/helper/mitterflow-helper-${arch}")
done
lipo -create "${OUTS[@]}" -output resources/bin/mitterflow-helper
chmod +x resources/bin/mitterflow-helper
echo "built resources/bin/mitterflow-helper ($(lipo -archs resources/bin/mitterflow-helper))"
