// fast-tflite needs its native Nitro module, which Jest doesn't have. Route tests load the camera
// screen, which imports the model loader for live frames (E1) but never runs a model in tests; tests
// that do (analyzeOnPhone.test.ts) mock this module themselves.
export const loadTensorflowModel = jest.fn(async () => {
  throw new Error('No TFLite models in Jest');
});
