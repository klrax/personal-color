# Testing, Calibration & Offline Tooling

<details>
<summary>Relevant source files</summary>

The following files were used as context for generating this wiki page:

- [mobile/tools/golden/goldenModels.test.ts](../../mobile/tools/golden/goldenModels.test.ts)
- [mobile/tools/golden/goldenPort.test.ts](../../mobile/tools/golden/goldenPort.test.ts)
- [mobile/tools/golden/modelComparison.ts](../../mobile/tools/golden/modelComparison.ts)
- [mobile/tools/live/agree.sh](../../mobile/tools/live/agree.sh)
- [mobile/tools/models/cachedModel.ts](../../mobile/tools/models/cachedModel.ts)
- [mobile/tools/models/fill.sh](../../mobile/tools/models/fill.sh)
- [mobile/tools/models/run_models.py](../../mobile/tools/models/run_models.py)
- [mobile/tools/stability/mac/stability.sh](../../mobile/tools/stability/mac/stability.sh)
- [mobile/tools/stability/perturbations.test.ts](../../mobile/tools/stability/perturbations.test.ts)
- [mobile/tools/stability/perturbations.ts](../../mobile/tools/stability/perturbations.ts)
- [mobile/tools/stability/prototypeAnswers.json](../../mobile/tools/stability/prototypeAnswers.json)

</details>



The testing, calibration, and offline tooling infrastructure ensures the correctness, stability, and regression-free evolution of the on-device computer vision and seasonal color analysis pipeline. Because the application executes complex mathematical transforms, geometric landmark extraction, and TFLite neural network inferences on mobile devices, a robust suite of unit tests, native module mocks, batch offline verification tools, and perturbation harnesses is maintained in `mobile/tools/` and `mobile/__tests__/`.

For a detailed breakdown of test frameworks and configuration, see [Unit, Functional & Mock Testing](./5.1-unit-functional-and-mock-testing.md). For offline batch CLI harnesses, golden datasets, and stability reporting, see [Golden Datasets, Model Calibration & Stability Tools](./5.2-golden-datasets-model-calibration-and-stability-tools.md).

---

## 5.1. Unit, Functional & Mock Testing

Automated testing across the React Native and Expo monorepo relies on Jest and `jest-expo` to validate pipeline mathematics, React components, and navigation routes without requiring a physical device or a live GPU backend. Because components such as `react-native-vision-camera` and `fast-tflite` depend on native bindings, custom environment stubs and native mocks are established under `mobile/__mocks__/` to intercept calls during test execution. Screen and route integration tests under `mobile/__tests__/` verify user flows, state handoffs, and error states across the application lifecycle.

For complete details on test harness setup, native module mocking strategies, and functional test suites, refer to [Unit, Functional & Mock Testing](./5.1-unit-functional-and-mock-testing.md).

Sources:
- `mobile/tools/golden/goldenPort.test.ts:32-47` []()

---

## 5.2. Golden Datasets, Model Calibration & Stability Tools

Offline verification and model calibration tools housed in `mobile/tools/` bridge the gap between Python-based tensor inference environments and the TypeScript client runtime. These harnesses execute batch inference across golden image datasets (`golden/`), measure parity against reference implementations (`goldenPort.test.ts`, `modelComparison.ts`), refit population constants (`refit/`), verify live-camera frame agreement (`live/`), and evaluate resilience against lighting and geometric perturbations (`stability/`).

```mermaid
graph TD
    A["JestTestRunner"] -->|Calls| B["cachedModel.ts"]
    B -->|Miss| C["MissingModelOutputs"]
    C -->|Saves Tensor| D["ModelCacheIn"]
    D -->|Processed By| E["run_models.py"]
    E -->|Python TensorFlow| F["TensorflowInterpreter"]
    F -->|Writes Output| G["ModelCacheOut"]
    G -->|Reads Output| B
    B -->|Returns Buffer| A

    Sources: mobile/tools/models/cachedModel.ts:1-50, mobile/tools/models/run_models.py:1-55
```

### Model Caching and Python Bridge
To run resource-intensive TFLite models (`face_detector.tflite` and `face_landmarks_detector.tflite`) inside Jest test passes on desktop environments, the tooling implements a file-system backed model cache (`cachedModel.ts`) linked to a Python execution bridge (`run_models.py`). When Jest executes pipeline tests, input tensors are hashed via SHA-256 ([`mobile/tools/models/cachedModel.ts:33-41`](../../mobile/tools/models/cachedModel.ts#L33-L41)). If cached outputs are absent, a `MissingModelOutputs` exception is thrown, saving the raw float32 tensor to disk ([`mobile/tools/models/cachedModel.ts:14-18`](../../mobile/tools/models/cachedModel.ts#L14-L18), [`mobile/tools/models/cachedModel.ts:37-41`](../../mobile/tools/models/cachedModel.ts#L37-L41)). The offline helper script `run_models.py` invokes TensorFlow 2.x interpreters to execute these pending binary tensors and populate the output cache ([`mobile/tools/models/run_models.py:25-51`](../../mobile/tools/models/run_models.py#L25-L51)).

Sources:
- `mobile/tools/models/cachedModel.ts:1-50` []()
- `mobile/tools/models/run_models.py:1-55` []()
- `mobile/tools/models/fill.sh:1-19` []()

### Perturbation Stability Benchmarks
The stability verification suite (`stability/`) subjects reference face crops to simulated environmental variations—such as mild/strong warm/cool color temperature shifts, exposure adjustments (`±0.5 EV`), Gaussian smoothing, downscaling, JPEG compression, and edge cropping—to measure classification robustness ([`mobile/tools/stability/perturbations.ts:9-26`](../../mobile/tools/stability/perturbations.ts#L9-L26), [`mobile/tools/stability/perturbations.ts:159-170`](../../mobile/tools/stability/perturbations.ts#L159-L170)). Pure pixel manipulation functions execute deterministically in unit tests without rendering overhead ([`mobile/tools/stability/perturbations.test.ts:39-65`](../../mobile/tools/stability/perturbations.test.ts#L39-L65)).

```mermaid
graph TD
    A["RawPixels"] -->|scaleLinear| B["WhiteBalanceGains"]
    A -->|boxBlur| C["SmoothSkinPass"]
    A -->|downscale| D["HalfResScale"]
    A -->|cropMargins| E["CropFraction"]
    B --> F["PerturbedImageResult"]
    C --> F
    D --> F
    E --> F

    Sources: mobile/tools/stability/perturbations.ts:46-154
```

For detailed guides on running population refitting scripts, validating live camera agreement, and analyzing perturbation reports, see [Golden Datasets, Model Calibration & Stability Tools](./5.2-golden-datasets-model-calibration-and-stability-tools.md).

Sources:
- `mobile/tools/stability/perturbations.ts:1-187` []()
- `mobile/tools/stability/perturbations.test.ts:1-173` []()
- `mobile/tools/stability/mac/stability.sh:1-33` []()
- `mobile/tools/golden/goldenModels.test.ts:1-49` []()

---

[← 4.4 Saved Readings & Thumbnails](./4.4-saved-readings-and-thumbnails.md) | [Wiki Home](./README.md) | [5.1 Unit, Functional & Mock Testing →](./5.1-unit-functional-and-mock-testing.md)
