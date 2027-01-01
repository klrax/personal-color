# Camera & Live Capture

<details>
<summary>Relevant source files</summary>

The following files were used as context for generating this wiki page:

- [mobile/__mocks__/react-native-fast-tflite.ts](../../mobile/__mocks__/react-native-fast-tflite.ts)
- [mobile/__mocks__/react-native-vision-camera.ts](../../mobile/__mocks__/react-native-vision-camera.ts)
- [mobile/__tests__/camera.test.tsx](../../mobile/__tests__/camera.test.tsx)
- [mobile/src/app/camera.tsx](../../mobile/src/app/camera.tsx)
- [mobile/src/live/__tests__/liveChecks.test.ts](../../mobile/src/live/__tests__/liveChecks.test.ts)
- [mobile/src/live/__tests__/liveChecks.unit.test.ts](../../mobile/src/live/__tests__/liveChecks.unit.test.ts)
- [mobile/src/live/liveChecks.ts](../../mobile/src/live/liveChecks.ts)
- [mobile/src/photo/__tests__/currentPhoto.test.ts](../../mobile/src/photo/__tests__/currentPhoto.test.ts)
- [mobile/src/photo/__tests__/loadPhoto.unit.test.ts](../../mobile/src/photo/__tests__/loadPhoto.unit.test.ts)
- [mobile/src/photo/__tests__/takePhoto.test.ts](../../mobile/src/photo/__tests__/takePhoto.test.ts)
- [mobile/src/photo/currentPhoto.ts](../../mobile/src/photo/currentPhoto.ts)
- [mobile/src/photo/loadPhoto.ts](../../mobile/src/photo/loadPhoto.ts)
- [mobile/src/photo/takePhoto.ts](../../mobile/src/photo/takePhoto.ts)
- [mobile/src/pipeline/__tests__/photoFlags.warmLight.unit.test.ts](../../mobile/src/pipeline/__tests__/photoFlags.warmLight.unit.test.ts)
- [mobile/src/pipeline/decode.ts](../../mobile/src/pipeline/decode.ts)
- [mobile/src/results/__tests__/HeadTurn.functional.test.tsx](../../mobile/src/results/__tests__/HeadTurn.functional.test.tsx)
- [mobile/src/results/__tests__/WarmLight.functional.test.tsx](../../mobile/src/results/__tests__/WarmLight.functional.test.tsx)

</details>



This page provides an overview of the real-time camera capture workflow, live frame validation, and photo ingestion pipeline in the personal color application. The system handles both interactive live camera acquisition—including automated portrait and sequential head-turn captures—and static photo ingestion via gallery selection or file decoding.

For deep technical implementation details, refer to the child pages:
- [Camera Screen & Head-Turn Capture](./2.1-camera-screen-and-head-turn-capture.md)
- [Live Frame Checks & Guidance](./2.2-live-frame-checks-and-guidance.md)
- [Photo Loading, Upload & On-Device Orchestration](./2.3-photo-loading-upload-and-on-device-orchestration.md)

---

## High-Level Architecture & Ingestion Flow

The camera and capture subsystem bridges raw device sensor inputs with on-device computer vision tasks. Frames are processed via worklets for real-time validation before capturing high-resolution photos into memory.

```mermaid
graph TD
  subgraph "Capture Sources"
    A["CameraSensor" --- "mobile/src/app/camera.tsx"]
    B["GalleryPicker" --- "mobile/src/photo/loadPhoto.ts"]
  end

  subgraph "Live Validation"
    C["LiveChecks" --- "mobile/src/live/liveChecks.ts"]
    D["LiveGuidance" --- "mobile/src/live/liveGuidance.ts"]
  end

  subgraph "Ingestion & State"
    E["LoadCapturedPhoto" --- "mobile/src/photo/takePhoto.ts"]
    F["CurrentPhotoStore" --- "mobile/src/photo/currentPhoto.ts"]
  end

  A -->|Frames| C
  C --> D
  D -->|"Aligned / Trigger"| E
  B -->|"URI / EXIF"| E
  E -->|"SkImage"| F
  
  classDef default fill:#f9f9f9,stroke:#333,stroke-width:1px;
```
*Diagram 1: Natural Language Space to Code Entity Space mapping for live capture and photo ingestion.*

Sources: `mobile/src/app/camera.tsx:1-141`, `mobile/src/photo/loadPhoto.ts:1-42`, `mobile/src/photo/takePhoto.ts:1-19`, `mobile/src/photo/currentPhoto.ts:1-27`, `mobile/src/live/liveChecks.ts:1-126`

---

## 2.1 Camera Screen & Head-Turn Capture

The primary capture interface is managed by `CameraScreen` (`mobile/src/app/camera.tsx`) [`mobile/src/app/camera.tsx:1-64`](../../mobile/src/app/camera.tsx#L1-L64), which integrates `react-native-vision-camera` [`mobile/src/app/camera.tsx:5-5`](../../mobile/src/app/camera.tsx#L5-L5) with Shopify Skia canvas drawing. Beyond capturing a single front-facing portrait (`frontCapture`), the screen implements the **D10 workflow**: automated, sequential left and right head-turn captures without requiring user navigation away from the camera view. 

Skia image handles (`SkImage`) are managed explicitly throughout the lifecycle, ensuring previous textures are disposed of properly to avoid native memory leaks when retrying or resetting captures [`mobile/src/photo/currentPhoto.ts:14-17`](../../mobile/src/photo/currentPhoto.ts#L14-L17).

For detailed architecture, state machines for multi-shot captures, and Skia memory management, see [Camera Screen & Head-Turn Capture](./2.1-camera-screen-and-head-turn-capture.md).

Sources: `mobile/src/app/camera.tsx:1-141`, `mobile/src/photo/currentPhoto.ts:1-27`, `mobile/src/results/__tests__/HeadTurn.functional.test.tsx:1-20`

---

## 2.2 Live Frame Checks & Guidance

During live capture, individual video frames are sampled via worklets (`useLiveFrames`) and evaluated against quality metrics in `liveMeasurements()` and `liveCheck()` (`mobile/src/live/liveChecks.ts`) [`mobile/src/live/liveChecks.ts:64-125`](../../mobile/src/live/liveChecks.ts#L64-L125). These checks assess face presence, occlusion, pose angles, framing share, and eye openness (`measureOpenness`, `measureSclera`) [`mobile/src/live/liveChecks.ts:73-76`](../../mobile/src/live/liveChecks.ts#L73-L76).

The pipeline also computes unshaded eye white metrics (`B25`) and warm-light detection (`B26`) (`mobile/src/pipeline/photoFlags.ts`), feeding real-time string messages (`turnMessages`, `liveGuidance`) to prompt the user to hold still, face forward, or adjust lighting.

For per-frame worklet execution details, quality check algorithms, and warm-light flags, see [Live Frame Checks & Guidance](./2.2-live-frame-checks-and-guidance.md).

Sources: `mobile/src/live/liveChecks.ts:1-126`, `mobile/src/app/camera.tsx:1-42`, `mobile/src/pipeline/__tests__/photoFlags.warmLight.unit.test.ts:1-10`

---

## 2.3 Photo Loading, Upload & On-Device Orchestration

When a photo is captured via the camera (`loadCapturedPhoto`) or chosen from the media library (`pickPhoto`, `loadPhoto`), it goes through normalization and decoding (`mobile/src/photo/loadPhoto.ts`) [`mobile/src/photo/loadPhoto.ts:25-41`](../../mobile/src/photo/loadPhoto.ts#L25-L41). HEIC images are converted to compatible JPEG representations with EXIF metadata extraction for focal length (`exifFocal35`) and device maker checks (`exifNamesCamera`) [`mobile/src/photo/loadPhoto.ts:12-23`](../../mobile/src/photo/loadPhoto.ts#L12-L23).

Decoded images are wrapped into `CurrentPhoto` instances (`mobile/src/photo/currentPhoto.ts`) [`mobile/src/photo/currentPhoto.ts:10-17`](../../mobile/src/photo/currentPhoto.ts#L10-L17), holding state in memory before passing control to the analysis pipeline (`analyzeOnPhone`) or storing pending reading states.

```mermaid
graph TD
  subgraph "Code Entity Space: Ingestion & State"
    G["pickPhoto()" --- "mobile/src/photo/loadPhoto.ts"]
    H["loadCapturedPhoto()" --- "mobile/src/photo/takePhoto.ts"]
    I["decodePhoto()" --- "mobile/src/pipeline/decode.ts"]
    J["setCurrentPhoto()" --- "mobile/src/photo/currentPhoto.ts"]
  end

  G -->|"URI & EXIF"| I
  H -->|"File Path"| I
  I -->|"SkImage & Format"| J
  J -->|"Memory Handoff"| K["analyzeOnPhone()" --- "mobile/src/photo/analyzeOnPhone.ts"]

  classDef default fill:#f9f9f9,stroke:#333,stroke-width:1px;
```
*Diagram 2: Photo Loading, Decoding, and State Handoff pipeline.*

For complete photo ingestion flows, EXIF handling, error rejection strings, and on-device TFLite orchestration, see [Photo Loading, Upload & On-Device Orchestration](./2.3-photo-loading-upload-and-on-device-orchestration.md).

Sources: `mobile/src/photo/loadPhoto.ts:1-42`, `mobile/src/photo/takePhoto.ts:1-19`, `mobile/src/photo/currentPhoto.ts:1-27`, `mobile/src/results/__tests__/HeadTurn.functional.test.tsx:1-20`

---

[← 1.2 Navigation, Screens & Intro Experience](./1.2-navigation-screens-and-intro-experience.md) | [Wiki Home](./README.md) | [2.1 Camera Screen & Head-Turn Capture →](./2.1-camera-screen-and-head-turn-capture.md)
