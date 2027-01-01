# Color Analysis Pipeline

<details>
<summary>Relevant source files</summary>

The following files were used as context for generating this wiki page:

- [mobile/src/pipeline/__tests__/analyze.test.ts](../../mobile/src/pipeline/__tests__/analyze.test.ts)
- [mobile/src/pipeline/__tests__/assess.test.ts](../../mobile/src/pipeline/__tests__/assess.test.ts)
- [mobile/src/pipeline/__tests__/confidence.test.ts](../../mobile/src/pipeline/__tests__/confidence.test.ts)
- [mobile/src/pipeline/__tests__/landmarks.test.ts](../../mobile/src/pipeline/__tests__/landmarks.test.ts)
- [mobile/src/pipeline/analyze.ts](../../mobile/src/pipeline/analyze.ts)
- [mobile/src/pipeline/assess.ts](../../mobile/src/pipeline/assess.ts)
- [mobile/src/pipeline/confidence.ts](../../mobile/src/pipeline/confidence.ts)
- [mobile/src/pipeline/config.ts](../../mobile/src/pipeline/config.ts)
- [mobile/src/pipeline/landmarks.ts](../../mobile/src/pipeline/landmarks.ts)
- [mobile/src/spike/faceLandmarks.ts](../../mobile/src/spike/faceLandmarks.ts)
- [mobile/tools/live/lipMakeup.functional.test.ts](../../mobile/tools/live/lipMakeup.functional.test.ts)

</details>



The color analysis pipeline (`mobile/src/pipeline/`) provides an end-to-end on-device computer vision and photometric seasonal color analysis engine. It takes an input image (`SkImage`), runs BlazeFace and FaceMesh-V2 models via `react-native-fast-tflite`, performs geometric and lighting corrections, evaluates colorimetric metrics on facial regions (lips, eyes, sclera), computes raw seasonal scores, and yields a confidence-scored seasonal classification.

For details, see the child pages:
- [Face Detection, Landmarks & Geometry](./3.1-face-detection-landmarks-and-geometry.md)
- [Region Extraction, White Balance & Lighting Correction](./3.2-region-extraction-white-balance-and-lighting-correction.md)
- [Scoring, Stability & Confidence Assessment](./3.3-scoring-stability-and-confidence-assessment.md)
- [3D Face Depth Reconstruction (D10)](./3.4-3d-face-depth-reconstruction-d10.md)

---

## Pipeline Orchestration & Execution Flow

The central orchestrator for the pipeline is `analyzePhoto`, defined in [`mobile/src/pipeline/analyze.ts:72-134`](../../mobile/src/pipeline/analyze.ts#L72-L134). It coordinates model invocations and sequential stage evaluations controlled by central tunables in [`mobile/src/pipeline/config.ts:1-128`](../../mobile/src/pipeline/config.ts#L1-L128). 

```mermaid
graph TD
    sub0["Image Input"] --> sub1["Find Face & Landmarks"]
    sub1 --> sub2["Face Visibility & Openness"]
    sub2 --> sub3["Sclera & White Balance"]
    sub3 --> sub4["Lip & Iris Measurements"]
    sub4 --> sub5["Lighting Correction & Scores"]
    sub5 --> sub6["Season Classification & Stability"]

    style sub0 fill:none
    style sub1 fill:none
    style sub2 fill:none
    style sub3 fill:none
    style sub4 fill:none
    style sub5 fill:none
    style sub6 fill:none
```

### Natural Language Space to Code Entity Space

| Natural Language Concept | Code Entity / Function | File Reference |
|--------------------------|------------------------|----------------|
| Face Detection & Mesh    | `findFace`, `detectFaces` | [`mobile/src/pipeline/landmarks.ts:56-74`](../../mobile/src/pipeline/landmarks.ts#L56-L74) |
| Face Cropping            | `cropFace`             | [`mobile/src/pipeline/analyze.ts:75-75`](../../mobile/src/pipeline/analyze.ts#L75-L75) |
| Visibility & Occlusion   | `estimateVisibility`   | [`mobile/src/pipeline/analyze.ts:85-85`](../../mobile/src/pipeline/analyze.ts#L85-L85) |
| White Balance            | `whiteBalance`         | [`mobile/src/pipeline/analyze.ts:95-95`](../../mobile/src/pipeline/analyze.ts#L95-L95) |
| Lip Measurement          | `measureLips`          | [`mobile/src/pipeline/analyze.ts:96-96`](../../mobile/src/pipeline/analyze.ts#L96-L96) |
| Lighting Correction      | `lightingCorrection`   | [`mobile/src/pipeline/analyze.ts:97-97`](../../mobile/src/pipeline/analyze.ts#L97-L97) |
| Raw Scoring              | `rawScores`            | [`mobile/src/pipeline/analyze.ts:105-105`](../../mobile/src/pipeline/analyze.ts#L105-L105) |
| Season Classification    | `classifySeason`       | [`mobile/src/pipeline/analyze.ts:118-118`](../../mobile/src/pipeline/analyze.ts#L118-L118) |
| Outcome Assessment       | `assessPhoto`          | [`mobile/src/pipeline/assess.ts:94-107`](../../mobile/src/pipeline/assess.ts#L94-L107) |

Sources: [`mobile/src/pipeline/analyze.ts:72-134`](../../mobile/src/pipeline/analyze.ts#L72-L134), [`mobile/src/pipeline/assess.ts:37-107`](../../mobile/src/pipeline/assess.ts#L37-L107), [`mobile/src/pipeline/landmarks.ts:56-134`](../../mobile/src/pipeline/landmarks.ts#L56-L134)

---

## Stage 1: Face Detection, Landmarks & Geometry

The pipeline begins by locating faces using BlazeFace bounding box detection and extracting a 478-point 3D facial mesh via FaceMesh-V2 ([`mobile/src/pipeline/landmarks.ts:1-74`](../../mobile/src/pipeline/landmarks.ts#L1-L74)). Bounding boxes undergo non-maximum suppression ([`mobile/src/pipeline/landmarks.ts:86-94`](../../mobile/src/pipeline/landmarks.ts#L86-L94)) before secondary landmark refinement.

Head roll, pitch, yaw, and openness metrics (such as eye and mouth aspect ratios) gate subsequent analysis stages ([`mobile/src/pipeline/config.ts:60-65`](../../mobile/src/pipeline/config.ts#L60-L65)). Cropping utilities ([`mobile/src/pipeline/faceCrop.ts`](../../mobile/src/pipeline/faceCrop.ts), [`mobile/src/pipeline/regionCrops.ts`](../../mobile/src/pipeline/regionCrops.ts)) isolate canonical facial regions normalized to a standard pixel width ([`mobile/src/pipeline/config.ts:27-32`](../../mobile/src/pipeline/config.ts#L27-L32)).

For details, see [Face Detection, Landmarks & Geometry](./3.1-face-detection-landmarks-and-geometry.md).

Sources: [`mobile/src/pipeline/landmarks.ts:1-154`](../../mobile/src/pipeline/landmarks.ts#L1-L154), [`mobile/src/pipeline/config.ts:11-65`](../../mobile/src/pipeline/config.ts#L11-L65), [`mobile/src/pipeline/analyze.ts:73-86`](../../mobile/src/pipeline/analyze.ts#L73-L86)

---

## Stage 2: Region Extraction, White Balance & Lighting Correction

Once the face crop is established, specific anatomical regions are masked and sampled:
- **Lips (`lips.ts`)**: Excludes crease and corner shadows based on brightness and saturation thresholds ([`mobile/src/pipeline/config.ts:95-102`](../../mobile/src/pipeline/config.ts#L95-L102)).
- **Eyes and Sclera (`eyes.ts`)**: Evaluates sclera visibility and unshaded eye-white regions ([`mobile/src/pipeline/config.ts:69-88`](../../mobile/src/pipeline/config.ts#L69-L88)) to determine illuminant color temperature.
- **White Balance (`whiteBalance.ts`)**: Corrects color casts using eye whites or falls back to skin highlight references ([`mobile/src/pipeline/analyze.ts:95-95`](../../mobile/src/pipeline/analyze.ts#L95-L95)).
- **Lighting Correction (`lightingCorrection.ts`)**: Adjusts for ambient lighting gradients, shading grids (`shading.ts`, `lighting.ts`), and 3D surface-normal variations.

For details, see [Region Extraction, White Balance & Lighting Correction](./3.2-region-extraction-white-balance-and-lighting-correction.md).

Sources: [`mobile/src/pipeline/config.ts:68-103`](../../mobile/src/pipeline/config.ts#L68-L103), [`mobile/src/pipeline/analyze.ts:89-97`](../../mobile/src/pipeline/analyze.ts#L89-L97), [`mobile/src/pipeline/__tests__/analyze.test.ts:105-131`](../../mobile/src/pipeline/__tests__/analyze.test.ts#L105-L131)

---

## Stage 3: Scoring, Stability & Confidence Assessment

Raw scores are computed from corrected lip colorimetry, pigment percentiles, and light references ([`mobile/src/pipeline/analyze.ts:105-107`](../../mobile/src/pipeline/analyze.ts#L105-L107)). Perturbation stability (`stability.ts`) tests measurement resilience against minor landmark shifts and crop variations ([`mobile/src/pipeline/analyze.ts:119-127`](../../mobile/src/pipeline/analyze.ts#L119-L127)).

Quality metrics, photo flags (`photoFlags.ts`), and detail analysis (`detail.ts`) feed into confidence scoring (`confidence.ts`, `assess.ts`) to calculate an aggregate 0–100 confidence value and generate actionable user hints ([`mobile/src/pipeline/confidence.ts:1-142`](../../mobile/src/pipeline/confidence.ts#L1-L142)).

For details, see [Scoring, Stability & Confidence Assessment](./3.3-scoring-stability-and-confidence-assessment.md).

Sources: [`mobile/src/pipeline/analyze.ts:98-133`](../../mobile/src/pipeline/analyze.ts#L98-L133), [`mobile/src/pipeline/assess.ts:37-107`](../../mobile/src/pipeline/assess.ts#L37-L107), [`mobile/src/pipeline/confidence.ts:1-142`](../../mobile/src/pipeline/confidence.ts#L1-L142), [`mobile/src/pipeline/config.ts:104-128`](../../mobile/src/pipeline/config.ts#L104-L128)

---

## Stage 4: 3D Face Depth Reconstruction (D10)

Advanced structural analysis uses multi-view Levenberg-Marquardt perspective bundle adjustment (`faceDepth.ts`) alongside sequential head-turn captures. Pose validation, depth scoring (`headTurn.ts`), and nasal protrusion factors (`depthFactor.ts`) provide robust 3D facial geometry assessment accessible via experimental spike screens (`F7 DepthSpike`).

For details, see [3D Face Depth Reconstruction (D10)](./3.4-3d-face-depth-reconstruction-d10.md).

Sources: [`mobile/src/pipeline/config.ts:27-38`](../../mobile/src/pipeline/config.ts#L27-L38), [`mobile/src/pipeline/analyze.ts:72-134`](../../mobile/src/pipeline/analyze.ts#L72-L134)

---

[← 2.3 Photo Loading, Upload & On-Device Orchestration](./2.3-photo-loading-upload-and-on-device-orchestration.md) | [Wiki Home](./README.md) | [3.1 Face Detection, Landmarks & Geometry →](./3.1-face-detection-landmarks-and-geometry.md)
