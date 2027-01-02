# Analysis Pipeline

All image analysis runs on-device in [`mobile/src/pipeline/`](../../mobile/src/pipeline) using bundled MediaPipe `.tflite` models (`mobile/assets/models/`) executed via `react-native-fast-tflite` and decoded with `@shopify/react-native-skia`.

## Processing Stages

```mermaid
graph TD
    Img["Decoded Selfie (SkImage)"] --> Detect["BlazeFace Detection & FaceMesh-V2<br/>478 3D Landmarks"]
    Detect --> Regions["Region Extraction<br/>Skin Grid, Sclera, Lip Core"]
    Regions --> Color["White Balance & Lambertian<br/>Lighting Correction"]
    Color --> Score["Axis Scoring & 12-Season<br/>Classification"]
    Score --> Quality["Stability Perturbations,<br/>Confidence & Photo Flags"]
```

## Key Responsibilities

- **Face Detection & Geometry**: Letterboxes the input image, runs BlazeFace + FaceMesh-V2, crops the face, and checks frame visibility and front-facing pose.
- **White Balance & Lighting Correction**: Estimates illuminant from eye whites and skin highlights, then normalizes uneven shading across a cellular skin grid.
- **Scoring & Classification**: Maps color readings onto warm/cool and light/deep axes (`ChartPoint`) and classifies into one of 12 seasonal variants.
- **3D Face Depth Reconstruction (D10)**: Uses multi-angle head-turn captures to estimate facial depth geometry.
- **Quality & Stability**: Evaluates landmark perturbation variance, photo flags (lighting/color cast/makeup), and overall 0–100 confidence score.

---

[Wiki Home](./README.md) | [Camera, Results & Palettes →](./app-and-ui.md)
