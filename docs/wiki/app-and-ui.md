# Camera, Results & Palettes

## Navigation & Screens

File-based routing lives under [`mobile/src/app/`](../../mobile/src/app) (Expo Router):

- **Intro / Onboarding**: Animated splash experience (`mobile/src/intro/`) and selfie guidance.
- **Camera & Head-Turn Capture**: Real-time frame checks via `react-native-vision-camera` (`mobile/src/live/`) providing temporal smoothing and alignment guidance before capture.
- **Upload & Analyzing**: Photo picker + EXIF checks, Skia decoding, and on-device pipeline orchestration (`mobile/src/photo/`).
- **Results & Saved**: Interactive seasonal chart, dynamic palettes, virtual makeup try-on, and saved readings.

## Palettes, Makeup & Persistence

| Area | Path | What it does |
| :--- | :--- | :--- |
| Dynamic Palettes | [`mobile/src/palette/`](../../mobile/src/palette) | OKLCH gamut-mapped seasonal palettes, apparel recommendations, and opposite/worst colors |
| Makeup Try-On | [`mobile/src/palette/`](../../mobile/src/palette) | Skia canvas overlays for lips, blush, and eyeshadow |
| Saved Readings | [`mobile/src/saved/`](../../mobile/src/saved) | Atomic local JSON persistence, face thumbnails, rename, and delete |

---

[← Analysis Pipeline](./pipeline.md) | [Wiki Home](./README.md) | [Testing & Offline Tooling →](./testing-and-tools.md)
