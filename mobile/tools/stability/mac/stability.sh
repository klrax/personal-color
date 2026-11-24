#!/bin/sh
# Stability test (B10): `npm run stability [-- --limit N | --all]`, default 30 photos. Runs the Jest
# pass in this folder and, between passes, the model inputs the perturbed photos still need
# (run_models.py), until a pass writes the report (<GOLDEN_DIR>/reports). Report only: it fails only
# if the run itself breaks. GOLDEN_DIR and TFLITE_PYTHON override the default folders.
set -e
sample=30
while [ $# -gt 0 ]; do
  case "$1" in
    --all) sample=all ;;
    --limit) sample="$2"; shift ;;
    *) echo "Usage: npm run stability [-- --limit N | --all]" >&2; exit 2 ;;
  esac
  shift
done
cache="${GOLDEN_DIR:-$HOME/Documents/golden-photos}/model-cache"
python="${TFLITE_PYTHON:-$HOME/.venvs/pc-tflite/bin/python}"
done_file="$(mktemp)"
scan_file="$(mktemp)"
trap 'rm -f "$done_file" "$scan_file"' EXIT
export STABILITY_SAMPLE="$sample" STABILITY_DONE_FILE="$done_file" STABILITY_SCAN_FILE="$scan_file"
start=$(date +%s)
for pass in 1 2 3 4 5 6 7 8 9 10 11 12; do
  npx jest -c jest.tools.config.js tools/stability/mac
  if [ -s "$done_file" ]; then
    echo "Stability report complete after $pass pass(es), $(($(date +%s) - start)) s: $(cat "$done_file")"
    exit 0
  fi
  "$python" -I tools/models/run_models.py "$cache"
done
echo "Model outputs still missing after 12 passes, see $cache/in" >&2
exit 1
