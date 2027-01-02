# personal-color — Documentation

Privacy-first iOS and Android app (**Expo React Native**, **TypeScript**, **TensorFlow Lite**, **React Native Skia**) that reads a user's personal color season (12 sub-seasons) from a selfie entirely on-device, paired with a minimal **FastAPI** backend workspace.

## Architecture

```mermaid
graph LR
    Capture["Camera / Upload<br/>Vision Camera + Live Checks"] --> Pipeline["On-Device Pipeline<br/>MediaPipe TFLite + Color Science"]
    Pipeline --> Assess["Quality & Stability<br/>Confidence + Flags"]
    Assess --> Results["Results & Chart<br/>Dynamic Palettes + Skia Try-On"]
    Results --> Saved["Local Persistence<br/>Saved Readings & Thumbnails"]
```

## Quick Start

```bash
# Mobile app
cd mobile && npm install
npm run lint && npm run typecheck && npm test

# Backend (Python 3.12 + uv)
cd backend && uv run pytest && uv run ruff check . && uv run ruff format --check .
```

## Pages

- [Analysis Pipeline](./pipeline.md) — MediaPipe TFLite face detection/landmarks, white balance, lighting correction, scoring, and 3D depth (D10)
- [Camera, Results & Palettes](./app-and-ui.md) — Live guidance, head-turn capture, season chart, dynamic palettes, virtual makeup, and local storage
- [Testing & Offline Tooling](./testing-and-tools.md) — Unit/mock tests, golden datasets, calibration, and stability runners
