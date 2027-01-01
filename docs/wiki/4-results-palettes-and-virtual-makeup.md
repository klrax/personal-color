# Results, Palettes & Virtual Makeup

<details>
<summary>Relevant source files</summary>

The following files were used as context for generating this wiki page:

- [mobile/__tests__/results.test.tsx](../../mobile/__tests__/results.test.tsx)
- [mobile/src/app/(results)/results.tsx](mobile/src/app/(results)/results.tsx)
- [mobile/src/palette/MakeupPreview.tsx](../../mobile/src/palette/MakeupPreview.tsx)
- [mobile/src/palette/MakeupShades.tsx](../../mobile/src/palette/MakeupShades.tsx)
- [mobile/src/palette/YourColors.tsx](../../mobile/src/palette/YourColors.tsx)
- [mobile/src/palette/__tests__/YourColors.functional.test.tsx](../../mobile/src/palette/__tests__/YourColors.functional.test.tsx)
- [mobile/src/palette/__tests__/YourColors.test.tsx](../../mobile/src/palette/__tests__/YourColors.test.tsx)
- [mobile/src/pipeline/__tests__/season.regions.unit.test.ts](../../mobile/src/pipeline/__tests__/season.regions.unit.test.ts)
- [mobile/src/pipeline/__tests__/season.test.ts](../../mobile/src/pipeline/__tests__/season.test.ts)
- [mobile/src/pipeline/season.ts](../../mobile/src/pipeline/season.ts)
- [mobile/src/results/__tests__/Results.functional.test.tsx](../../mobile/src/results/__tests__/Results.functional.test.tsx)
- [mobile/src/results/chartLayout.ts](../../mobile/src/results/chartLayout.ts)

</details>



Purpose and Scope: This page outlines the presentation and post-analysis engine of the Personal Color application, bridging photometric color coordinates (`ChartPoint`) to seasonal categorizations, adaptive color palettes, virtual makeup simulation via Skia, and persistent saved results storage.

## Section Structure & High-Level Architecture

The results and presentation subsystem takes raw feature metrics from the computer vision pipeline and translates them into actionable fashion, makeup, and lifestyle advice. 

```mermaid
graph TD
  A["ChartPoint (warmCool, lightDeep)"] --> B["classifySeason (season.ts)"]
  B --> C["SeasonVariant & SecondaryVariant"]
  C --> D["Results Screen (results.tsx)"]
  C --> E["YourColors & shiftPalette (YourColors.tsx, dynamicPalette.ts)"]
  E --> F["MakeupPreview & Skia Canvas (MakeupPreview.tsx)"]
  D --> G["SavedResults & Schema Storage (savedResults.ts)"]

  classDef default fill:#fff,stroke:#000,stroke-width:1px;
```
Sources: `mobile/src/pipeline/season.ts:71-78`, `mobile/src/palette/YourColors.tsx:34-36`, `mobile/src/app/(results)/results.tsx:21-73`, `mobile/src/palette/MakeupPreview.tsx:61-140`

---

## 4.1 Seasonal Classification & Interactive Chart

The pipeline maps the 2D chart coordinates (`ChartPoint`) into one of four primary seasons (Spring, Summer, Autumn, Winter) and twelve sub-season variants (`SeasonVariant`). The quadrant determines the base season, while the distance from the core boundary governs chroma versus undertone/depth weighting [mobile/src/pipeline/season.ts:1-78]. Secondary influence rings measure adjacent sub-season overlap to establish a secondary classification [mobile/src/pipeline/season.ts:88-121].

The interactive results screen (`Results`) presents this classification alongside a rendered coordinate chart (`SeasonChart`), confidence indicators (`ReadingConfidence`), and narrative explanations [mobile/src/app/(results)/results.tsx:21-94]. Chart layout mathematics compute polygon boundaries, region labels, and collision avoidance for the user's position indicator [mobile/src/results/chartLayout.ts:1-127].

For details, see [Seasonal Classification & Interactive Chart](./4.1-seasonal-classification-and-interactive-chart.md).

Sources: `mobile/src/pipeline/season.ts:1-121`, `mobile/src/results/chartLayout.ts:1-127`, `mobile/src/app/(results)/results.tsx:21-94`

---

## 4.2 Dynamic Palettes & Worst Colors

Sub-season palettes contain structured sets of colors for apparel, makeup, and jewelry [mobile/src/palette/YourColors.tsx:21-26]. Rather than relying on static arrays, palettes dynamically shift based on the exact photometric offset of the user's `ChartPoint` relative to the sub-season centroid, utilizing OKLab color space transformations to preserve perceptual uniformity [mobile/src/palette/YourColors.tsx:34-36]. 

Additionally, the interface provides a "Worst Colors" inversion toggle powered by `worstPalette`, which contrasts the user's optimal spectrum with conflicting sub-season hues to highlight undesirable wardrobe choices [mobile/src/palette/YourColors.tsx:32-52]. Users navigate these categories via swiping or tabs (`SwipePager`, `Tabs`) [mobile/src/palette/YourColors.tsx:53-68].

For details, see [Dynamic Palettes & Worst Colors](./4.2-dynamic-palettes-and-worst-colors.md).

Sources: `mobile/src/palette/YourColors.tsx:8-68`, `mobile/src/palette/__tests__/YourColors.test.tsx:18-56`

---

## 4.3 Virtual Makeup Try-On

The virtual makeup try-on subsystem integrates directly into the `Results` screen via `MakeupPreview`, rendering a mirrored user portrait onto a high-performance Skia canvas (`Canvas`, `Picture`) [mobile/src/palette/MakeupPreview.tsx:1-96]. Facial feature anchors and leader-line layouts compute coordinate alignments for lips, blush, and eyeshadow regions [mobile/src/palette/MakeupPreview.tsx:40-56].

Users can interactively test different palette shades (`MakeupShades`), which dynamically update the procedural overlay geometry drawn by `drawMakeup` [mobile/src/palette/MakeupPreview.tsx:98-141].

For details, see [Virtual Makeup Try-On](./4.3-virtual-makeup-try-on.md).

Sources: `mobile/src/palette/MakeupPreview.tsx:1-141`, `mobile/src/palette/MakeupShades.tsx:26-55`

---

## 4.4 Saved Readings & Thumbnails

Saved readings ensure user analyses persist across sessions via local document storage (`savedResults.ts`, `useSavedResults.ts`). The storage layer incorporates schema versioning, validation, and face thumbnail cropping/encoding (`thumbnail.ts`) to maintain lightweight summaries [mobile/src/results/__tests__/Results.functional.test.tsx:21-91]. Users can rename readings using `NameResult` and switch between recent history and active results [mobile/src/app/(results)/results.tsx:74-84].

For details, see [Saved Readings & Thumbnails](./4.4-saved-readings-and-thumbnails.md).

Sources: `mobile/src/results/__tests__/Results.functional.test.tsx:21-91`, `mobile/src/app/(results)/results.tsx:74-84`

---

[← 3.4 3D Face Depth Reconstruction (D10)](./3.4-3d-face-depth-reconstruction-d10.md) | [Wiki Home](./README.md) | [4.1 Seasonal Classification & Interactive Chart →](./4.1-seasonal-classification-and-interactive-chart.md)
