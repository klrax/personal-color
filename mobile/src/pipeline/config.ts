// All pipeline tunables in one place (pipeline spec, section 2), shared by the photo pipeline and
// live guidance. Each value notes its spec section and source; B9 refits the population ones.
// Stored with every saved reading (D8). Bump it whenever a change moves readings (lines, refits,
// scoring), so saved readings from before can be told apart. 2026-11-01: B22's light reference +
// warm/cool line 0.0356. 2026-11-01.2: B19's pigment table (chart distances; no season changes).
// 2026-11-02: B14's face-share line for camera photos. 2026-11-03: its bad end 0.04 → 0.03 (E2).
// 2026-11-04: B13's face-covered check (detector score).
// 2026-11-10: B26's warm-light note; B12's lip-darkness makeup line (confidence of flagged photos).
export const PIPELINE_VERSION = '2026-11-10';

export const pipelineConfig = {
  landmarks: {
    // 3.2: detector scores above this count as faces (MediaPipe's default; review 2026-10-13).
    faceScoreThreshold: 0.5,
    // 3.2: drop a box overlapping a kept one by more than this IoU (plain non-maximum suppression).
    overlapThreshold: 0.3,
    // 3.2: enough to know "more than one person"; landmarks only for the main face.
    maxFaces: 2,
    // 3.2: landmark crop side = this × the detector box's longer side (MediaPipe's value).
    cropScale: 1.5,
    // 3.2: below this the landmark model's presence score counts as no face (review 2026-10-13).
    facePresenceThreshold: 0.9,
    // 3.2 step 7b: run the landmark model again on the crop its own landmarks give (MediaPipe's
    // tracking crop); the detector's eye key points can leave a tilted face ~19° off (B9).
    secondPass: true,
  },
  faceCrop: {
    // 3.4: face-oval box expanded by this share of its width/height on each side.
    boundingBoxMarginRatio: 0.15,
    // 3.4: the crop is scaled so the face (landmarks 234 → 454) is this wide; never enlarged.
    faceWidthPx: 600,
  },
  pose: {
    // 3.5: raw pitch of a straight-on face (forehead 10 sits further back than chin 152): the
    // median over the prototype's accepted batch, refit on the on-device landmarks with the second
    // pass (B9, 2026-10-29, 274 photos; one pass 13.36°; prototype 12.7° on tfjs FaceMesh).
    pitchBaselineDegrees: 13.16,
  },
  visibility: {
    // 3.5: reject `face-hidden` below this share of the face visible (user's rule).
    rejectBelow: 0.7,
    // 3.5 skin grid (prototype QUALITY_CONFIG.occlusion), on the 600 px face crop. sampleStepPx is a
    // pixel constant; B9 converts it (spec 3.4).
    skinGrid: {
      centralFaceScale: 0.8, // face-oval hull shrunk around its centroid
      gridSize: 10, // 10 × 10 cells over that hull's box
      sampleStepPx: 2,
      minCellCoverage: 0.4, // share of a cell's samples that must be skin area to count it
      excludedRegionScale: { eye: 1.6, brow: 1.4, lips: 1.2 },
      // Reference skin = densest cluster: cells within maxChromaDistance in a*b* and
      // clusterMaxLDistance in L*; cells above the nose tip weigh upperFaceWeight.
      maxChromaDistance: 18,
      clusterMaxLDistance: 20,
      upperFaceWeight: 1.5,
      // A cell is skin within maxChromaDistance of the reference and L* in [ref − 35, ref + 30].
      maxDarkerL: 35,
      maxLighterL: 30,
    },
  },
  openness: {
    // 3.6: eyes count as open at this contour height / width (leveled landmarks); gates 3.7, 3.8.
    minEyeOpennessRatio: 0.24,
    // 3.6: mouth counts as open above this inner-lip gap / mouth width (info only).
    maxMouthOpennessRatio: 0.22,
  },
  // Region masks on the face crop (prototype FACE_REGION_CONFIG). Brightness = (max + min) / 2,
  // saturation = max − min, channels 0–1 (spec 2).
  regions: {
    sclera: {
      // 3.7: inside the eye hull shrunk to 0.8, outside the iris circle grown to 1.1, both eyes
      // (B9: 1.2 left only the corners of narrow eyes).
      eyeScale: 0.8,
      irisScale: 1.1,
      // Tear duct, lashes and lids are more colorful than eye whites: saturation above this is
      // dropped, measured after dividing out the light's color (B9: an absolute limit dropped eye
      // whites under warm light and kept the bluest pixels, reading the light too cool).
      maxSaturation: 0.15,
      saturationRelativeToLight: true,
      // `scleraUsable` from this visible share of the crop (B9, user: 2e-5 → 5e-5; 2e-5 let 16 px of
      // iris rim through on IMG_7896).
      minVisibleShare: 0.00005,
      // B25: what counts as unshaded eye white (unshadedEyeWhite): at least 70% as bright as the
      // eye whites' 95th percentile.
      unshaded: { fraction: 0.7, percentile: 0.95 },
      // Eye whites darker than this × the skin (linear luminance) are in shadow and lit by the skin's
      // bounce light: not used for white balance (B9, user; 6 of 281 photos, incl. IMG_8119, IMG_6285).
      minEyeWhiteToSkin: 0.3,
    },
    iris: {
      // 3.10: the ring between iris circle 0.4 (pupil) and 0.9 (iris edge).
      innerScale: 0.4,
      outerScale: 0.9,
      maxBrightness: 0.8, // catchlight glint
    },
    lips: {
      // 3.9: the crease and corner shadows are dark AND gray; a deep lip keeps some color.
      shadowMaxBrightness: 0.25,
      shadowMaxSaturation: 0.15,
      coreTopFraction: 0.2, // share kept, by L* rank + C* rank
      // 3.5: lips blocked below this redness (lip R − G minus face R − G).
      blockedBelowRedness: 0.02,
    },
  },
  // 3.15 region crop confidence (prototype QUALITY_CONFIG.regions). The pixel minimums are the
  // prototype's full-resolution counts: they only bite on small faces, which the crop doesn't scale
  // (faces under faceWidthPx), so the counts there equal the prototype's.
  regionConfidence: {
    visibleBelow: 0.9, // mouth or an eye less visible than this: ×0.8
    lips: { paleBelowRedness: 0.06, minKeptRatio: 0.5, minPixels: 400 },
    sclera: { minPixels: 60 },
    iris: { minPixels: 60 },
  },
  // 3.15 reading stability: spread per axis ÷ the population's std of that raw score. B19 refit on 274
  // batch photos (prototype 0.027428); light/deep is a z-score, its std 1.000 on the batch.
  stability: {
    populationStd: { warmCool: 0.027667, lightDeep: 1 },
  },
  // 3.12 raw scores. Lip L* population mean / std for light/deep: the prototype's (240 accepted
  // photos, tint-only white balance, calibration outliers left out); refit on the app's pipeline in B19.
  scores: {
    // Light/deep relative to the white-balance light (user, 2026-10-29): lip L* alone followed exposure
    // (r 0.62) and skin lightness (0.67) on the batch; against the light 0.10 / 0.04.
    lightDeepRelativeToLight: true,
    // B22 (2026-10-31): the reference on one scale for both lights (see lightReference); refit batch,
    // 274 photos (was 87.015 / 14.35 with the eye-white mean and the raw skin highlight).
    lipLightnessToLight: { mean: 79.425, std: 12.07 },
    skinHighlightToEyeWhite: 0.596, // median eye-white / skin-highlight brightness, batch photos with both
    // B25 (user, Nov 9: behind a switch until the fairness review): where light/deep's brightness
    // reference comes from. 'eye-whites': today's (lightReference). 'skin': the skin highlight's mean
    // linear channel (skinReference), the eye whites still set the white balance. On the user's
    // back-to-back iPhone selfies the eye whites' brightness followed eye openness (light/deep SD
    // 0.495; skin 0.228); strong warm light flipped 9 of 28 seasons (skin 0). But light/deep then
    // follows skin lightness more: light-side share by skin-lightness third 42 / 53 / 57% (today
    // 49 / 44 / 53%).
    lightReferenceSource: 'eye-whites' as 'eye-whites' | 'skin',
    // Lip L* against the skin reference: scratch refit on 259 accepted batch photos with a skin
    // highlight (B25), to redo in tools/refit if the switch goes on.
    lipLightnessToSkin: { mean: 69.99, std: 8.79 },
    lipLightness: { mean: 57.0288, std: 8.093 }, // the prototype's absolute lip L*, with the switch off
  },
  // 3.13 chart lines, in raw units: the prototype's, set by hand on its threshold picker (2026-10-05).
  // Percentile matching on the app's batch gives about the same lines (B19, 2026-11-01). Warm/cool
  // center moved by the user on the picker (reports/thresholds-1, 2026-11-01): 0.0292 → 0.0356,
  // batch warm share 47% → 55%, 47 of 274 batch photos change sub-season.
  chart: {
    warmCool: { center: 0.0356, spread: 0.0274281 },
    lightDeep: { center: -0.0244039, spread: 1 },
    pigmentInner: 26.1557, // lip C*: edge of the Bright / Soft core
  },
  // F8 (user 2026-10-31; on with D10, 2026-11-07): facial depth from a head-turn sequence (F7) pulls
  // light/deep: more depth → deeper, less → lighter. `enabled` false skips the head-turn step. Depth =
  // nasal protrusion (subnasale → nose tip ÷ outer-canthal width), scored against FaceBase 3D Facial
  // Norms (European-ancestry women 18–40, n ≈ 1200: 20.17 ± 1.97 mm ÷ 85.52 ± 3.88 mm). Our fit reads
  // it low: three European reference faces averaged 0.18, hence the ×1.31 correction (≈ ±10%). The
  // weight is a placeholder until F6's labeled set.
  depthFactor: {
    enabled: true,
    weight: 0.5, // light/deep z per unit of depth score
    // Per measure (÷ outer-canthal width): score = (measure × correction − center) / spread.
    // Nasal protrusion: FaceBase's European-ancestry women 18–40 (20.17 ± 1.97 mm ÷ 85.52 mm), × 1.31
    // from three European reference faces. The other three: those faces' mean; spread 10.6% of the
    // centre (nasal protrusion's relative SD), a placeholder.
    measures: {
      nasalProtrusion: { correction: 1.31, center: 0.236, spread: 0.025 },
      noseVsCheeks: { correction: 1, center: 0.459, spread: 0.049 },
      noseVsFaceEdge: { correction: 1, center: 1.156, spread: 0.123 },
      browVsEyeCorners: { correction: 1, center: 0.222, spread: 0.024 },
    },
  },
  // D10: the head-turn step. Angles from the backlog; the hold, light and misfit lines are first
  // guesses until they've been measured on real sequences.
  headTurn: {
    frontMaxDegrees: 8,
    turnMinDegrees: 18,
    turnMaxDegrees: 35,
    // Auto-capture aims inside the accepted range, so the shot still passes if the head drifts a little.
    captureMinDegrees: 20,
    captureMaxDegrees: 32,
    holdSamples: 3, // live checks in a row (5/s)
    holdSpreadDegrees: 4, // how far the angle may wander during them
    pitchMaxDegrees: 20,
    lightRatioMax: 1.35, // skin brightness vs the front photo, either way
    misfitMax: 0.06, // RMS reprojection error ÷ eye distance: above it the expression or face changed
    fallbackFocal35: 28, // a phone's front camera, when the camera doesn't report its focal length
  },
  // 3.15 photo flags (B11, 2026-10-29): medians / MADs over 274 batch photos, tint-only white balance.
  photoFlags: {
    lipChroma: { median: 28.9119, mad: 4.2848 }, // prototype 23.6031 / 3.5876 (legacy white balance)
    cast: { median: 0.11816, mad: 0.042243 }, // prototype 0.12089 / 0.0322
    // User (B11): strict. Lip chroma doesn't tell tint from bare by eye (50 marked: AUC 0.54); above
    // 3.0 it caught 2 tinted, 0 bare. Fires mostly on lighter skin in this batch (spec 3.15).
    lipMakeupMinZ: 3,
    colorCastMinZ: 3, // still IMG_7875 and IMG_7896, as in the prototype
    // B12 (user, Nov 10): lips darker than the skin for that skin's lightness (lipDarknessZ). Fit on
    // 274 batch photos; on the user's B11 marks (13 tinted, 30 bare) AUC 0.85, against 0.54 for lip
    // C*. Line 1.75 (with the chroma line): 4 tinted, 0 bare, ~2% of the batch, no golden photo.
    lipDarkness: { skinMean: 67.5019, gapMean: 12.9822, slope: 0.30676, median: 0.6829, sigma: 5.8798 },
    lipDarknessMinZ: 1.75,
    // B26 (user, Nov 10): warm indoor light, a note only. Light warmth = ln(linear red ÷ blue) of the
    // white-balance light, after the phone's own white balance: golden daylight −0.39…0.36, lamps
    // 0.21…1.40, the user's Nov 9 lamp selfies 0.58–0.81, batch median 0.30. At 0.5: 9 of 11 lamp
    // photos, no daylight one, ~20% of the batch. Lamps read ~0.7–0.8 deeper (B26 log).
    warmLightMin: 0.5,
  },
  // 3.8 white balance, tint-only in linear light (prototype ANALYSIS_CONFIG.illuminantEstimation).
  whiteBalance: {
    maxGain: 3, // per channel, in encoded terms; the linear-light cap is maxGain^2.2
    // Skin-highlight light (no usable eye whites): the least colorful brightestPixelFraction of the
    // crop, chosen among its brightest brightestPixelFraction × brightPoolMultiplier.
    brightestPixelFraction: 0.05,
    brightPoolMultiplier: 4,
    minHighlightContrast: 5, // highlight max channel − median max channel (0–255) below this: no correction
  },
  // 3.11 lighting correction on the raw crop (prototype LIGHTING_CORRECTION_CONFIG and
  // estimate-face-shading.ts). Cell validity (skin share, samples, valid cells, clipping) is the
  // quality grid's (quality.shadingGrid).
  lightingCorrection: {
    grid: { cols: 16, rows: 20, samplesPerEyeDistance: 60 }, // the size the population table was fit at
    // Direct (iris) scale: the correction map read at each iris center, Gaussian-weighted over cells
    // within cutoffSigmas × sigmaCells that are skin in the population and valid in this photo.
    sigmaCells: 1,
    cutoffSigmas: 2.5,
    // Light direction: each landmark's surface normal from itself and its nearest neighbours; a cell
    // joins the fit with at least minLandmarksPerCell landmarks, and the fit needs minFitCells cells.
    normalNeighbours: 11,
    minLandmarksPerCell: 2,
    minFitCells: 12,
    minShading: 0.2, // lip or eye shading below this: the one-light fit is unreliable, skip that part
    scaleRange: { min: 0.5, max: 2 }, // safety bounds on lipScale and irisScale; hitting one sets `clamped`
  },
  // 3.15 raw-photo measurements on the raw crop (prototype assess-lighting-conditions.ts,
  // estimate-face-shading.ts, measure-photo-detail.ts; QUALITY_CONFIG.landmarkStability).
  quality: {
    // Shading grid: the face oval's box, in a frame turned to the eye line, split into cells; each
    // cell = mean linear luminance of its skin samples (eyes, brows, lips cut out as in the skin
    // grid), as log(cell / median cell).
    shadingGrid: {
      cols: 8,
      rows: 10,
      samplesPerEyeDistance: 30, // one sample every eye distance / 30 px
      minCellSkinShare: 0.3, // a cell counts when this share of its samples is skin
      minCellSamples: 4, // and it has at least this many (prototype: more than 3)
      minValidCellShare: 0.4, // no grid (no side light / contrast) when fewer cells count
      clippedAt: 250, // samples with a channel ≥ this are skipped
    },
    sideLightColumns: 2, // columns each side of the center compared for side light
    contrastQuantiles: { low: 0.1, high: 0.9 },
    backlight: {
      faceScale: 0.7, // face highlights: inside the oval shrunk to 0.7
      backgroundScale: 1.15, // background: outside the oval grown to 1.15 ...
      backgroundTopShare: 0.6, // ... in the top 60% of the crop
      targetSamples: 15000, // sampling step chosen for about this many samples per crop
      minBackgroundSamples: 50, // fewer: no backlight reading (the face fills the crop)
      backgroundQuantile: 0.75,
      faceQuantile: 0.95,
    },
    detail: {
      clippedAt: 250, // max channel ≥ this: blown out (or glasses glare)
      crushedAt: 8, // max channel ≤ this: lost in shadow
      sharpnessWidthPx: 64, // region resampled to this width before the Laplacian
      minSharpnessCells: 10,
      minSharpnessContrast: 1, // luma std below this: sharpness 0 (flat region)
      // Cheek patches beside the nostrils (subject's right 205, left 425), radius = this × face-oval
      // width. B9 (user): mid-cheek 50 / 280 caught glasses frames and hair (IMG_8196, IMG_8202).
      // Measured on the scaled crop; anchors kept (batch p99 0.0195).
      noiseCheeks: [205, 425],
      noiseRadiusFaceShare: 0.04,
    },
    // Detect again on a copy shifted by this share of the face width (min 1 px). Switch off if it
    // is too slow on a phone.
    landmarkShift: { enabled: true, shiftFaceWidthFraction: 0.03 },
  },
  // Section 4: each sub-metric ramps from 1 at `good` to 0 at `bad`; a stage is the product of its
  // sub-metrics; confidence = 100 × the weighted mean of the stages (prototype QUALITY_CONFIG.stages).
  // Values marked B9 are refit for the on-device pipeline.
  confidence: {
    stageWeights: { rawPhoto: 0.35, regionDetection: 0.15, whiteBalance: 0.15, lightingAdjustment: 0.15, readingStability: 0.2 },
    // The prototype's anchors; those it set on its batch percentiles (contrast, face share and width,
    // sharpness, eye-white disagreement, directional share, correction size, stability spread) were
    // re-checked on the app's batch in B19 (274 photos, 2026-11-01): within a few % of the prototype's
    // percentiles, except stability spread (p50 0.23, p90 0.65, p99 1.34 vs 0.31 / 0.58 / 0.91: B20
    // rebuilt that measure); kept, a by-eye recheck is open.
    anchors: {
      highlightLightness: { good: 47, bad: 35 },
      noise: { good: 0.032, bad: 0.06 },
      colorCastZ: { good: 2.6, bad: 5.3 },
      framing: { good: 0.95, bad: 0.7 },
      eyeRegion: { good: 0.95, bad: 0.7 },
      mouthRegion: { good: 0.95, bad: 0.7 },
      poseDegrees: { good: 22, bad: 42 },
      sideLight: { good: 0.3, bad: 0.63 },
      backlight: { good: 1.35, bad: 2.35 },
      contrast: { good: 1.5, bad: 3.0 },
      // Set on screenshots (264 of 274 batch photos are 1179 × 2556, median share 0.129): a photo of
      // a screen shows the face small.
      faceShare: { good: 0.05, bad: 0.015 },
      // B14: camera photos (in-app camera, or a library photo whose EXIF names a camera). Golden
      // selfies p10 0.129, median 0.217; small-face.HEIC 0.104 and two-people.HEIC 0.048 now get
      // "move closer"; no accepted camera photo changes (reports/facesize-1, line A).
      // E2 (user, after trying the live hint, Nov 3): bad end 0.04 → 0.03, so the score falls more
      // gently; the hint still starts below ~0.107 (small-face.HEIC just gets it).
      faceShareCamera: { good: 0.12, bad: 0.03 },
      // Camera faces are ≥ 764 px across, far above `good`: kept for both kinds (B14).
      faceWidthPx: { good: 300, bad: 120 },
      // B13: the face detector's score drops when something covers the face (the landmarks don't:
      // they draw a normal mouth under a hand). iPhone frames: uncovered 0.97, hand or forearm over
      // the lower face 0.60–0.84, hand over one eye 0.81. Golden: lowest 0.837, 2nd percentile 0.863.
      // The hint starts below ~0.83; photos at 0.85 or above are unchanged.
      detectorScore: { good: 0.85, bad: 0.7 },
      eyesClipped: { good: 0.025, bad: 0.08 },
      lipsClipped: { good: 0.03, bad: 0.15 },
      lipsCrushed: { good: 0.03, bad: 0.15 },
      sharpness: { good: 0.35, bad: 0.12 },
      landmarkShift: { good: 0.015, bad: 0.05 },
      // B9: prototype 300 / 40 × 0.626 (app / prototype count, paired median over 271 photos).
      scleraPixels: { good: 188, bad: 25 },
      // B9: eye-white / skin brightness; median 0.74; golden photos ≤ 0.51 read the light too warm.
      eyeWhiteToSkin: { good: 0.55, bad: 0.3 },
      eyeWhiteBalanceDisagreement: { good: 0.09, bad: 0.25 },
      directionalShare: { good: 0.62, bad: 1.0 },
      correctionSize: { good: 0.6, bad: 1.5 },
      stabilitySpread: { good: 0.55, bad: 1.2 },
    },
    // Fixed sub-metric scores for yes/no conditions.
    fixedScores: {
      eyesClosedOrUnusable: 0.3,
      lipsBlocked: 0.1,
      lipMakeup: 0.5,
      skinHighlightFallback: 0.4,
      correctionClamped: 0.5,
    },
    regionWeights: { lips: 0.5, sclera: 0.25, iris: 0.25 },
    hintBelow: 0.85, // a sub-metric below this becomes a hint
    maxHints: 3,
    genericHintBelow: 75, // no specific hint and confidence below this → `generic`
    rejectBelow: 55, // `low-confidence`
  },
  live: {
    // E1: live guidance looks at one camera frame this often (5/s; the prototype used 700 ms).
    // Lowered here if the phones can't keep up (measured on iPhone + Redmi 9T). A frame that
    // arrives while the previous one is still being checked is skipped.
    intervalMs: 200,
    // E1: frames are this wide (height by the camera's aspect): enough for the landmark model to
    // place the eyes and iris (the prototype's sample-video-frame.ts), far below a photo's size.
    frameWidth: 480,
    // B25 (user, Nov 9): the front photo is taken by itself once there's this much unshaded eye white
    // (per eye distance² × 10⁴) with no other hint, for this many checks in a row. 85% of 275 accepted
    // photos reach 16 (median 32). After `fallbackMs` without it, a hint and the shutter show.
    frontCapture: { minUnshadedEyeWhite: 16, holdChecks: 2, fallbackMs: 4000 },
  },
} as const;
