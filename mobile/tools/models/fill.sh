#!/bin/sh
# Fill the Mac model cache (B9): each Jest pass runs every local photo and saves the model inputs that
# aren't cached yet; run_models.py runs them. Repeats until a pass saves none. An empty cache takes 4
# passes (detector, landmarks, then both again on the shifted copy for landmark shift) plus 1 to
# confirm. GOLDEN_DIR and TFLITE_PYTHON override the default folders.
set -e
cache="${GOLDEN_DIR:-$HOME/Documents/golden-photos}/model-cache"
python="${TFLITE_PYTHON:-$HOME/.venvs/pc-tflite/bin/python}"
for pass in 1 2 3 4 5 6; do
  npx jest -c jest.tools.config.js tools/models
  if [ -z "$(ls -A "$cache/in" 2>/dev/null)" ]; then
    echo "Model cache complete after $pass pass(es)."
    exit 0
  fi
  "$python" tools/models/run_models.py "$cache"
done
echo "Model inputs still pending after 6 passes, in $cache/in" >&2
exit 1
