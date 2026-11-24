#!/bin/sh
# Live vs photo agreement (E3): runs tools/live, and between passes runs the model inputs the live
# frames still need (run_models.py), until a pass needs none. Each pass rewrites the report
# (<GOLDEN_DIR>/reports/live-1). GOLDEN_DIR and TFLITE_PYTHON override the default folders.
set -e
cache="${GOLDEN_DIR:-$HOME/Documents/golden-photos}/model-cache"
python="${TFLITE_PYTHON:-$HOME/.venvs/pc-tflite/bin/python}"
for pass in 1 2 3 4 5 6; do
  npx jest -c jest.tools.config.js tools/live
  if [ -z "$(ls -A "$cache/in" 2>/dev/null)" ]; then
    echo "Agreement report complete after $pass pass(es)."
    exit 0
  fi
  "$python" -I tools/models/run_models.py "$cache"
done
echo "Model inputs still pending after 6 passes, in $cache/in" >&2
exit 1
