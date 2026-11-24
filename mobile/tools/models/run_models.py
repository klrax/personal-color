"""Fill the Mac model cache (B9): run each pending input tensor through the app's TFLite models.

The golden test and the refit run the app's TypeScript pipeline in Jest, with a Model that looks
every input tensor up in a cache (tools/models/cachedModel.ts). Inputs it hasn't seen are saved to
<cache>/in/<model>-<sha256>.bin; this script runs them and writes the outputs, concatenated in the
model's output order, to <cache>/out/<same name>.bin. models.json gives each model's output names
and lengths. Tensors are raw float32, as fast-tflite passes them.

Setup (once, outside the repo): python3 -m venv ~/.venvs/pc-tflite
  ~/.venvs/pc-tflite/bin/pip install tensorflow==2.16.2
Usage: ~/.venvs/pc-tflite/bin/python tools/models/run_models.py <cache dir>
"""

import json
import sys
from pathlib import Path

import numpy as np
import tensorflow as tf

MODELS = {"detector": "face_detector.tflite", "landmarker": "face_landmarks_detector.tflite"}
ASSETS = Path(__file__).resolve().parents[2] / "assets" / "models"


def main(cache: Path) -> None:
    pending = cache / "in"
    done = cache / "out"
    done.mkdir(parents=True, exist_ok=True)
    interpreters = {}
    meta = {}
    for name, file in MODELS.items():
        interpreter = tf.lite.Interpreter(model_path=str(ASSETS / file))
        interpreter.allocate_tensors()
        interpreters[name] = interpreter
        outputs = interpreter.get_output_details()
        meta[name] = {"outputs": [{"name": o["name"], "length": int(np.prod(o["shape"]))} for o in outputs]}
    (cache / "models.json").write_text(json.dumps(meta, indent=2))

    count = 0
    for path in sorted(pending.glob("*.bin")) if pending.exists() else []:
        interpreter = interpreters[path.stem.split("-", 1)[0]]
        detail = interpreter.get_input_details()[0]
        interpreter.set_tensor(detail["index"], np.fromfile(path, dtype=np.float32).reshape(detail["shape"]))
        interpreter.invoke()
        outputs = [interpreter.get_tensor(o["index"]).astype(np.float32).ravel() for o in interpreter.get_output_details()]
        partial = done / (path.name + ".partial")  # renamed when complete, so a crash leaves no half file
        np.concatenate(outputs).tofile(partial)
        partial.replace(done / path.name)
        path.unlink()
        count += 1
    print(f"{count} pending inputs run")


if __name__ == "__main__":
    main(Path(sys.argv[1]).expanduser())
