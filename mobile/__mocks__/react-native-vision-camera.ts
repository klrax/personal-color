// VisionCamera needs its native Nitro module, which Jest doesn't have. Every test that loads the route
// tree loads the camera screen, so this stand-in is used everywhere: no permission yet, no preview.
// __tests__/camera.test.tsx replaces it with a controllable one.
export const useCameraPermission = () => ({ hasPermission: false, canRequestPermission: true, requestPermission: async () => false });
export const useCameraDevice = () => undefined;
export const usePhotoOutput = () => ({ capturePhotoToFile: async () => ({ filePath: '' }) });
// Live frames (E1): an output that never sends a frame.
export const useFrameOutput = () => ({});
export const Camera = () => null;
