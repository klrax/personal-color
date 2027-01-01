# Glossary

<details>
<summary>Relevant source files</summary>

The following files were used as context for generating this wiki page:

- [mobile/src/live/turnMessages.ts](../../mobile/src/live/turnMessages.ts)
- [mobile/src/palette/__tests__/dynamicPalette.test.ts](../../mobile/src/palette/__tests__/dynamicPalette.test.ts)
- [mobile/src/palette/__tests__/dynamicPalette.unit.test.ts](../../mobile/src/palette/__tests__/dynamicPalette.unit.test.ts)
- [mobile/src/palette/dynamicPalette.ts](../../mobile/src/palette/dynamicPalette.ts)
- [mobile/src/palette/shiftCalibration.ts](../../mobile/src/palette/shiftCalibration.ts)
- [mobile/src/pipeline/__tests__/analyze.unit.test.ts](../../mobile/src/pipeline/__tests__/analyze.unit.test.ts)
- [mobile/src/pipeline/__tests__/assess.test.ts](../../mobile/src/pipeline/__tests__/assess.test.ts)
- [mobile/src/pipeline/__tests__/confidence.test.ts](../../mobile/src/pipeline/__tests__/confidence.test.ts)
- [mobile/src/pipeline/__tests__/faceDepth.test.ts](../../mobile/src/pipeline/__tests__/faceDepth.test.ts)
- [mobile/src/pipeline/__tests__/headTurn.unit.test.ts](../../mobile/src/pipeline/__tests__/headTurn.unit.test.ts)
- [mobile/src/pipeline/__tests__/palettes.test.ts](../../mobile/src/pipeline/__tests__/palettes.test.ts)
- [mobile/src/pipeline/__tests__/scores.test.ts](../../mobile/src/pipeline/__tests__/scores.test.ts)
- [mobile/src/pipeline/__tests__/scores.unit.test.ts](../../mobile/src/pipeline/__tests__/scores.unit.test.ts)
- [mobile/src/pipeline/__tests__/season.regions.unit.test.ts](../../mobile/src/pipeline/__tests__/season.regions.unit.test.ts)
- [mobile/src/pipeline/__tests__/season.test.ts](../../mobile/src/pipeline/__tests__/season.test.ts)
- [mobile/src/pipeline/__tests__/stability.test.ts](../../mobile/src/pipeline/__tests__/stability.test.ts)
- [mobile/src/pipeline/__tests__/stability.unit.test.ts](../../mobile/src/pipeline/__tests__/stability.unit.test.ts)
- [mobile/src/pipeline/assess.ts](../../mobile/src/pipeline/assess.ts)
- [mobile/src/pipeline/confidence.ts](../../mobile/src/pipeline/confidence.ts)
- [mobile/src/pipeline/config.ts](../../mobile/src/pipeline/config.ts)
- [mobile/src/pipeline/faceDepth.ts](../../mobile/src/pipeline/faceDepth.ts)
- [mobile/src/pipeline/headTurn.ts](../../mobile/src/pipeline/headTurn.ts)
- [mobile/src/pipeline/scores.ts](../../mobile/src/pipeline/scores.ts)
- [mobile/src/pipeline/season.ts](../../mobile/src/pipeline/season.ts)
- [mobile/src/pipeline/stability.ts](../../mobile/src/pipeline/stability.ts)
- [mobile/src/results/chartLayout.ts](../../mobile/src/results/chartLayout.ts)
- [mobile/src/spike/DepthSpike.tsx](../../mobile/src/spike/DepthSpike.tsx)
- [mobile/src/spike/faceDepth.ts](../../mobile/src/spike/faceDepth.ts)
- [mobile/tools/live/lipMakeup.functional.test.ts](../../mobile/tools/live/lipMakeup.functional.test.ts)

</details>



### Purpose and Scope
This page defines codebase-specific terms, seasonal color analysis concepts, pipeline metrics, and architectural abbreviations used throughout the `personal-color` repository. It bridges natural language descriptions with exact code entities, classes, and configuration flags implemented across the mobile application and computer vision pipeline.

---

## Seasonal Color Analysis Concepts & Types

This section details the geometric and chromatic concepts that govern seasonal color classification on the 2D color plane.

*   **`ChartPoint`**: A 2D coordinate representing a person's facial chromatic properties, consisting of `warmCool` ($x$-axis) and `lightDeep` ($y$-axis) values normalized within $[-1, 1]$. Defined in [`mobile/src/pipeline/season.ts:6-6`](../../mobile/src/pipeline/season.ts#L6-L6).
*   **`Season`**: One of the four primary color seasons (`'Spring'`, `'Summer'`, `'Autumn'`, `'Winter'`) determined by the quadrant of the `ChartPoint`. Implemented in [`mobile/src/pipeline/season.ts:8-8`](../../mobile/src/pipeline/season.ts#L8-L8).
*   **`SeasonVariant`**: One of 12 detailed sub-season variants (e.g., `'Warm Spring'`, `'Soft Summer'`, `'Deep Autumn'`, `'Bright Winter'`) combining undertone, depth, and chroma characteristics. Defined in [`mobile/src/pipeline/season.ts:9-21`](../../mobile/src/pipeline/season.ts#L9-L21).
*   **`Core Radius`**: The central circular region of the color chart (`coreRadius()`) where chroma type (Bright vs. Soft) overrides the primary undertone or depth axis during classification. Implemented in [`mobile/src/pipeline/season.ts:71-78`](../../mobile/src/pipeline/season.ts#L71-L78).
*   **`Suitable Ring`**: A sampling annulus of radius `SUITABLE_RING_RADIUS = 0.4` surrounding a `ChartPoint` used to compute secondary sub-season overlap and dynamic palette blending weights. Implemented in [`mobile/src/pipeline/season.ts:80-121`](../../mobile/src/pipeline/season.ts#L80-L121).
*   **`Warm/Cool`**: The horizontal axis ($x$-coordinate) of the `ChartPoint`, measuring undertone dominance where negative values lean warm (Spring/Autumn) and positive values lean cool (Summer/Winter). Defined in [`mobile/src/pipeline/season.ts:72-73`](../../mobile/src/pipeline/season.ts#L72-L73).
*   **`Light/Deep`**: The vertical axis ($y$-coordinate) of the `ChartPoint`, measuring value/lightness where positive values lean light (Spring/Summer) and negative values lean deep (Autumn/Winter). Defined in [`mobile/src/pipeline/season.ts:72-73`](../../mobile/src/pipeline/season.ts#L72-L73).

```mermaid
graph TD
    sub:NL["Natural Language Space"]
    sub:CE["Code Entity Space"]

    sub:NL -- "Primary Quadrant Check" --> sub:CE
    sub:NL -- "Chroma vs Undertone/Depth" --> sub:CE
    sub:NL -- "Annular Neighborhood" --> sub:CE

    sub:NL["Warm/Cool & Light/Deep Axes"] --> A["ChartPoint (warmCool, lightDeep)"]
    sub:NL["Core Chroma Region"] --> B["coreRadius() / classifySeason()"]
    sub:NL["Secondary Sub-season Overlap"] --> C["suitableRing / secondaryVariant()"]

    style A fill:none,stroke:#000,stroke-width:2px
    style B fill:none,stroke:#000,stroke-width:2px
    style C fill:none,stroke:#000,stroke-width:2px
```
*Figure 1: Natural Language to Code Entity mapping for seasonal chart classification.*

Sources: [`mobile/src/pipeline/season.ts:1-121`](../../mobile/src/pipeline/season.ts#L1-L121)

---

## Pipeline Metrics & Geometry

This section covers photometric metrics, face geometry regions, and lighting correction factors.

*   **Shading Grid (`skinGrid`)**: A $10 \times 10$ sampling grid mapped over the shrunken central face-oval hull to evaluate skin consistency, chroma distance, and exclude eye/brow/lip regions. Configured in [`mobile/src/pipeline/config.ts:44-58`](../../mobile/src/pipeline/config.ts#L44-L58).
*   **Nasal Protrusion (`nasalProtrusion`)**: The ratio of the nose tip's depth coordinate to the outer inter-eye distance, used to compute structural face depth scores. Implemented in [`mobile/src/pipeline/faceDepth.ts:11-11`](../../mobile/src/pipeline/faceDepth.ts#L11-L11) and [`mobile/src/spike/DepthSpike.tsx:19-32`](../../mobile/src/spike/DepthSpike.tsx#L19-L32).
*   **Lip Scale & Iris Scale**: Multiplicative correction factors (`lipScale`, `irisScale`) derived from 3D surface-normal lighting correction to adjust regional sample brightness under uneven illumination. Defined in [`mobile/src/pipeline/assess.ts:40-40`](../../mobile/src/pipeline/assess.ts#L40-L40) and [`mobile/src/pipeline/config.ts:1-8`](../../mobile/src/pipeline/config.ts#L1-L8).

```mermaid
graph TD
    sub:NL["Natural Language Space"]
    sub:CE["Code Entity Space"]

    sub:NL["Skin Grid & Shading Analysis"] --> A["pipelineConfig.visibility.skinGrid"]
    sub:NL["Facial Depth & Nasal Protrusion"] --> B["nasalProtrusion() / depthScore()"]
    sub:NL["Lighting Correction Factors"] --> C["lightingCorrection.lipScale"]

    style A fill:none,stroke:#000,stroke-width:2px
    style B fill:none,stroke:#000,stroke-width:2px
    style C fill:none,stroke:#000,stroke-width:2px
```
*Figure 2: Natural Language to Code Entity mapping for geometry and lighting metrics.*

Sources: `[`mobile/src/pipeline/config.ts:44-58`](../../mobile/src/pipeline/config.ts#L44-L58), [`mobile/src/pipeline/faceDepth.ts:11-11`](../../mobile/src/pipeline/faceDepth.ts#L11-L11), [`mobile/src/pipeline/assess.ts:37-41`](../../mobile/src/pipeline/assess.ts#L37-L41)`

---

## Engineering Abbreviations & Build Flags

This section defines architectural terms, versioning controls, and specific feature flags (B-series tasks).

*   **`CNG`**: Expo Config Native Generator, used to manage native project directories (`ios/` and `android/`) dynamically from plugin configurations.
*   **`D10`**: The multi-view head-turn capture and perspective bundle-adjustment workflow used to reconstruct 3D facial depth and adjust depth scoring. Implemented in [`mobile/src/pipeline/headTurn.ts:1-122`](../../mobile/src/pipeline/headTurn.ts#L1-L122) and [`mobile/src/spike/DepthSpike.tsx:1-168`](../../mobile/src/spike/DepthSpike.tsx#L1-L168).
*   **`B25`**: A pipeline iteration flag controlling unshaded eye-white extraction criteria (`unshadedEyeWhite`) and brightness integration thresholds. Referenced in `[`mobile/src/pipeline/config.ts:8-8`](../../mobile/src/pipeline/config.ts#L8-L8), [`mobile/src/pipeline/config.ts:82-87`](../../mobile/src/pipeline/config.ts#L82-L87)`.
*   **`B26`**: A pipeline flag and warning code (`'warm-light'`) detecting warm indoor lamp illumination that biases readings deeper than natural daylight. Defined in [`mobile/src/pipeline/confidence.ts:57-120`](../../mobile/src/pipeline/confidence.ts#L57-L120) and `mobile/src/pipeline/__tests__/lipMakeup.functional.test.ts:1-8`.
*   **`PIPELINE_VERSION`**: A strict date-based version string (e.g., `'2026-11-10'`) stored with every saved reading to differentiate outputs across scoring refits and algorithmic updates. Defined in [`mobile/src/pipeline/config.ts:9-9`](../../mobile/src/pipeline/config.ts#L9-L9).

Sources: `[`mobile/src/pipeline/config.ts:1-10`](../../mobile/src/pipeline/config.ts#L1-L10), [`mobile/src/pipeline/headTurn.ts:1-4`](../../mobile/src/pipeline/headTurn.ts#L1-L4), [`mobile/src/pipeline/confidence.ts:57-120`](../../mobile/src/pipeline/confidence.ts#L57-L120)`

---

[← 5.2 Golden Datasets, Model Calibration & Stability Tools](./5.2-golden-datasets-model-calibration-and-stability-tools.md) | [Wiki Home](./README.md)
