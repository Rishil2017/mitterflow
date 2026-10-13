#!/usr/bin/env bash
# Converts an IIT Madras SPRING Lab fine-tuned Whisper model (Apache-2.0, Hugging Face format)
# to a quantized whisper.cpp (ggml) model that Mitterflow can load.
#
#   bash scripts/convert-indic-model.sh gujarati|hindi|tamil|telugu|kannada   # vasista22/whisper-<lang>-medium
#
# Needs: python3, git, ~8 GB free disk, whisper.cpp built (npm run build:whisper builds whisper-quantize too).
# Output: ~/Library/Application Support/Mitterflow/models/ggml-<lang>-medium-iitm-q5_0.bin
set -euo pipefail
cd "$(dirname "$0")/.."
LANG_NAME="${1:?usage: convert-indic-model.sh gujarati|hindi|tamil|telugu|kannada}"
case "$LANG_NAME" in
  gujarati) REPO=vasista22/whisper-gujarati-medium; REV=0d0a25c8834c78f1a0bf3d94f2cda46dce603eeb ;;
  hindi) REPO=vasista22/whisper-hindi-medium; REV=d53532a4dc1d0d89e484ed8f7acfb2228a7d3785 ;;
  tamil) REPO=vasista22/whisper-tamil-medium; REV=f50aae83b70d1262635aabb869cb0a9ac0a3b8dd ;;
  telugu) REPO=vasista22/whisper-telugu-medium; REV=bc8626d162a43fd3c9febcc34c27e5780815014e ;;
  kannada) REPO=vasista22/whisper-kannada-medium; REV=e0a37d3127f1f3d66280b3013ee04f84d5901ec4 ;;
  *) echo "unknown language $LANG_NAME" >&2; exit 1 ;;
esac
WORK=.tools/hf/$(basename "$REPO"); OUT=.tools/hf/out-$LANG_NAME
MODELS="$HOME/Library/Application Support/Mitterflow/models"
mkdir -p "$WORK" "$OUT" "$MODELS"
for f in config.json added_tokens.json generation_config.json merges.txt normalizer.json preprocessor_config.json special_tokens_map.json tokenizer_config.json vocab.json pytorch_model.bin; do
  url="https://huggingface.co/$REPO/resolve/$REV/$f"
  expected=$(curl -sSLI "$url" | awk 'tolower($1)=="content-length:"{v=$2} END{gsub("\r","",v); print v}')
  have=$( [[ -f "$WORK/$f" ]] && stat -f%z "$WORK/$f" || echo 0 )
  if [[ "$have" != "$expected" ]]; then
    # -C - resumes a partial download; retries cover dropped connections.
    curl -sSLf --retry 5 --retry-delay 5 -C - -o "$WORK/$f" "$url"
  fi
  have=$(stat -f%z "$WORK/$f")
  [[ "$have" == "$expected" ]] || { echo "download incomplete: $f ($have of $expected bytes)" >&2; exit 1; }
done
[[ -d .tools/openai-whisper ]] || git clone --depth 1 https://github.com/openai/whisper .tools/openai-whisper
if [[ ! -x .tools/convert-venv/bin/python ]]; then
  python3 -m venv .tools/convert-venv
  .tools/convert-venv/bin/pip install -q "torch==2.8.0" "transformers==4.56.2" "numpy<2.4" safetensors
fi
# transformers loads the .bin weights with torch's weights-only loader (no code execution).
.tools/convert-venv/bin/python -I vendor/whisper.cpp/models/convert-h5-to-ggml.py "$WORK" .tools/openai-whisper "$OUT"
[[ -x vendor/whisper.cpp/build/bin/whisper-quantize ]] || (cd vendor/whisper.cpp && cmake --build build -j --target whisper-quantize)
vendor/whisper.cpp/build/bin/whisper-quantize "$OUT/ggml-model.bin" "$MODELS/ggml-$LANG_NAME-medium-iitm-q5_0.bin" q5_0
rm -f "$OUT/ggml-model.bin" "$WORK/pytorch_model.bin"
shasum -a 256 "$MODELS/ggml-$LANG_NAME-medium-iitm-q5_0.bin"
