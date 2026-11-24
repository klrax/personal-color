// FaceMesh contours as index lists into the 478 landmarks, exactly as the prototype used them
// (tfjs face-landmarks-detection, from MediaPipe's face_mesh_connections: each connection's start
// point, then the last connection's end point). Order and duplicates matter: mouth openness (3.6)
// slices `lips` by position, and an iris "center" (3.3) is the mean of its 5 entries, first point
// counted twice. "left" / "right" are the subject's (left = image right on a selfie).
export const CONTOURS = {
  // Outer lower [0, 10), outer upper [11, 20), inner lower [20, 30), inner upper [31, 41).
  lips: [
    61, 146, 91, 181, 84, 17, 314, 405, 321, 375, 61, 185, 40, 39, 37, 0, 267, 269, 270, 409, 78, 95, 88, 178, 87, 14,
    317, 402, 318, 324, 78, 191, 80, 81, 82, 13, 312, 311, 310, 415, 308,
  ],
  leftEye: [263, 249, 390, 373, 374, 380, 381, 382, 263, 466, 388, 387, 386, 385, 384, 398, 362],
  rightEye: [33, 7, 163, 144, 145, 153, 154, 155, 33, 246, 161, 160, 159, 158, 157, 173, 133],
  leftEyebrow: [276, 283, 282, 295, 300, 293, 334, 296, 336],
  rightEyebrow: [46, 53, 52, 65, 70, 63, 105, 66, 107],
  leftIris: [474, 475, 476, 477, 474],
  rightIris: [469, 470, 471, 472, 469],
  faceOval: [
    10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150,
    136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109, 10,
  ],
} as const;

export type ContourName = keyof typeof CONTOURS;

// The contour's landmarks, in list order.
export const pick = <P>(landmarks: readonly P[], contour: ContourName): P[] =>
  CONTOURS[contour].map((index) => landmarks[index]);
