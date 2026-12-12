// All tunable numbers live here so they can be adjusted without touching logic.

export interface ModelEntry {
  url: string;
  label: string;
  /** Vertical position of the camera target, as a fraction of model height from the bottom. */
  frameHeight: number;
  /** Camera distance from the target, as a multiple of model height. */
  frameDistance: number;
  /** Default morph weights that are always added on top of targets (ARKit names). */
  baseWeights: Record<string, number>;
  /** Per-model overrides of FACE_PARTS (src/data/faceParts.<model>.json wins over these). */
  faceParts?: DeepPartial<FacePartsParams>;
  /** Stage E: how strongly signal reactions show on this face (see EXPRESSION_DEFAULTS). */
  expression?: Partial<ModelExpression>;
}

export interface ModelExpression {
  /** Multiplies every mapped morph weight (after summing and clamping to 0..1). */
  intensity: number;
  /** Multiplies head rotation/translation from signals (not idle breathing). */
  headIntensity: number;
  /** Upper limit per morph after the multiplier, e.g. { jawOpen: 0.3 }. */
  caps: Record<string, number>;
  /** Morphs the intensity multiplier leaves alone (a blink must still close the eyes). */
  exempt: string[];
}

export type DeepPartial<T> = { [K in keyof T]?: T[K] extends object ? DeepPartial<T[K]> : T[K] };

export const MODELS: Record<string, ModelEntry> = {
  hunjang: {
    url: '/models/hunjang.glb',
    label: '귀여운 훈장님',
    frameHeight: 0.62,
    frameDistance: 2.2,
    baseWeights: {},
    // Big painted cartoon eyes (half-width ≈ 0.26 eyeDist): a 0.22 ball can't cover them,
    // so use a larger ball that shows a ≈0.25 disc and bulges ≈0.13 out of the face.
    // The painted eye white reaches further sideways than the eyeball, so widen the lids. The
    // widened lids must keep covering it at the corners, so no sideways tuck (lateralFit 9);
    // the lash colour still stops at the painted eye's width.
    faceParts: { eyes: { radius: 0.3, depth: 0.17, irisAngle: 30, pupilAngle: 14 }, eyelids: { width: 1.2, lateralFit: 9, lashFit: 0.85, tuckMargin: 30 } },
    // Cartoon face: full-strength reactions, only the jaw kept from opening all the way.
    expression: { intensity: 1, headIntensity: 1, caps: { jawOpen: 0.6 } },
  },
  'hunjang-real': {
    url: '/models/hunjang-real.glb',
    label: '실사 훈장님',
    frameHeight: 0.62,
    frameDistance: 2.2,
    baseWeights: {},
    // Small eye openings: sit the eyeballs deeper so only a ≈0.14 disc shows and they
    // protrude ≈0.05 (otherwise they look like ping-pong balls from the side).
    // Lips are sculpted slightly apart (0.12 eyeDist), so cut a slightly thicker band.
    faceParts: { eyes: { depth: 0.17, irisAngle: 24, pupilAngle: 10 }, lipGap: { thickness: 0.08 }, eyelids: { brightness: 1.08 } },
    // A realistic face turns uncanny when pushed: tone everything down and cap the big movers.
    expression: {
      intensity: 0.75,
      headIntensity: 0.8,
      caps: { jawOpen: 0.3, eyeWide: 0.6, browDown: 0.75, noseSneer: 0.55, mouthFrown: 0.7 },
    },
  },
  // Development face from the three.js examples (ARKit blendshapes, _L/_R suffixes).
  facecap: {
    url: '/models/facecap.glb',
    label: '개발용 얼굴',
    frameHeight: 0.5,
    frameDistance: 1.6,
    baseWeights: {},
  },
};

export const DEFAULT_MODEL = 'hunjang-real';

export const DECODERS = {
  /** Basis Universal transcoder (KTX2 textures). Files are served from public/. */
  basisTranscoderPath: '/libs/basis/',
};

export const ENGINE = {
  /**
   * Natural frequency of the spring (rad/s). Higher = snappier. Fast since stage F: the
   * emotion timing is done on the emotion weights (EMOTION_BLEND), the channels just follow.
   */
  springOmega: 30,
  /**
   * Damping ratio ζ. 1 = critically damped (no overshoot). Below 1 the weight passes the
   * goal slightly and swings back (0.5 ≈ 16% overshoot). Above 1 approaches more slowly.
   * Individual channels can override it via setTarget(name, value, { dampingRatio }).
   */
  dampingRatio: 1,
  /**
   * Range written to morphTargetInfluences. Max slightly above 1 so overshoot toward a full
   * expression stays visible; min 0 so a spring swinging past neutral never inverts a morph.
   */
  outputMin: 0,
  outputMax: 1.1,
  /** Largest frame time fed to the spring, in seconds (avoids jumps after tab switches). */
  maxDt: 0.1,
  /**
   * Explicit name overrides, checked before the automatic left/right resolution.
   * Key: requested ARKit name. Value: one or more morph names in the model.
   */
  aliases: {} as Record<string, string[]>,
};

export const LIGHTS = {
  environmentIntensity: 0.6,
  key: { color: 0xfff4e6, intensity: 1.6, position: [-1, 1.5, 2] as const },
  rim: { color: 0xdde8ff, intensity: 1.2, position: [1.5, 1, -2] as const },
};

export const VIEW = {
  background: 0xe9e4da,
  fov: 30,
  maxPixelRatio: 2,
};

export const LANDMARKS_VIEW = {
  /** Camera framing in ?landmarks mode (fractions of model height), so face + collar fit. */
  frameHeight: 0.45,
  frameDistance: 2.2,
  /** Marker sphere radius as a fraction of model height. */
  markerRadius: 0.006,
  colors: { left: 0x2f80ed, right: 0xeb5757, center: 0x27ae60, active: 0xffc107, ghost: 0xffffff },
  /** A pointer press that moves less than this (px) counts as a click, not an orbit drag. */
  clickTolerancePx: 5,
  /** Camera azimuth for the side-view buttons, in degrees (0 = front). */
  sideViewAngle: 80,
  /** Labels of markers hidden behind the model fade to this opacity. */
  hiddenLabelOpacity: 0.15,
  /** Wait this long after the camera stops before re-checking which markers are hidden. */
  occlusionDelayMs: 120,
  /** localStorage key prefix for unfinished picking sessions (per model). */
  draftKey: 'hunjang.landmarks.draft.',
};

/**
 * Code-built face parts (stage C). Lengths are in eyeDist units (distance between eye_L and
 * eye_R); angles in degrees. Override per model in MODELS[key].faceParts or, after tuning in
 * ?debug, in src/data/faceParts.<model>.json.
 */
export interface FacePartsParams {
  eyes: {
    visible: boolean;
    /** Eyeball radius. */
    radius: number;
    /** Eyeball centre sits this far behind the eye landmark (along -Z). Smaller = bulgier. */
    depth: number;
    /** Nudges from the landmark: outward from the face centre (mirrored L/R), and up. */
    offsetX: number;
    offsetY: number;
    /** Largest gaze rotation from straight ahead. */
    maxAngle: number;
    /** Gaze spring ω (rad/s); critically damped. */
    gazeOmega: number;
    /** Angular radius of iris / pupil measured from the front of the eyeball. */
    irisAngle: number;
    pupilAngle: number;
    scleraColor: string;
    irisColor: string;
    irisEdgeColor: string;
    pupilColor: string;
    roughness: number;
    clearcoat: number;
    clearcoatRoughness: number;
  };
  mouth: {
    visible: boolean;
    /** Front of the interior relative to the lip line (+ = forward). Slightly negative = just behind. */
    ahead: number;
    /** How far toward the corners it reaches (1 = to the corners). Keep ≥ lipGap.width. */
    width: number;
    /** Half-height and depth of the cross-section. */
    height: number;
    depth: number;
    /** Vertical nudge from the lip midpoint. */
    offsetY: number;
    color: string;
  };
  lipGap: {
    enabled: boolean;
    /** Band thickness around the lip mid-line (full thickness, at the centre). */
    thickness: number;
    /** How far toward the corners the gap reaches (1 = all the way to the corners). */
    width: number;
    /** 0 = same thickness everywhere, 1 = band thins to nothing at the gap ends. */
    taper: number;
    /** Depth window around the lip line: small in front (keeps the moustache), larger behind. */
    depthFront: number;
    depthBack: number;
    /**
     * Also cut triangles that straddle the lip line inside the gap, so the upper and lower lip
     * are fully separated there and jawOpen can move the lower lip without stretching skin.
     */
    cutStraddling: boolean;
    /**
     * Only triangles whose normal z is above this are removed. Slightly negative so the lip
     * crease faces that curl into the mouth (facing a bit down/back) go too; the depth window
     * already keeps the back of the head out.
     */
    minFacing: number;
  };
  /**
   * Eyelid shells (stage D): an upper and a lower partial sphere shell per eye, slightly larger
   * than the eyeball, rotated about the eye's horizontal axis to cover it. Edge positions are
   * fractions of the visible eyeball's half-angle (0 = centre of the eye, 1 = top/bottom of the
   * visible disc, negative = below centre), so the same numbers fit both models.
   */
  eyelids: {
    visible: boolean;
    /** Shell radius = eyeball radius × (1 + gap). */
    gap: number;
    /** Horizontal stretch of the shells, to also cover painted eye white beside the eyeball. */
    width: number;
    /** Upper lid edge at rest (a little below the top = stern look), at eyeWide, at full squint. */
    upperRest: number;
    upperWide: number;
    squintUpperDrop: number;
    /** Lower lid edge at rest (hidden under the skin) and at full eyeSquint. */
    lowerRest: number;
    lowerSquint: number;
    /** Smiling eyes (eyeSmile): the corners of the lower lid edge rise to here, the upper lid drops by this much. */
    lowerSmile: number;
    smileUpperDrop: number;
    /** Smiling eyes: the middle of the lower lid edge bends up above its corners by this much
     *  (× eyeSmile, same units as the edge positions), so the eye reads as a half-moon. A
     *  straight-ahead lid edge below the eye's centre already sags (∪) seen from the front, so
     *  it takes a fair bend to read as an arch. Capped at smileCurveMax (beyond it a full smile
     *  turns into a sharp tent). */
    smileCurve: number;
    smileCurveMax: number;
    /** On eyeBlink the upper lid comes down to the lower lid; the lower lid also rises this much. */
    blinkLowerRise: number;
    /** On a blink the upper lid comes down past the lower lid's edge by this much; squint and
     *  smile alone stop this much short of closing. */
    overlap: number;
    /** The upper lid sits this much (× eyeball radius) outside the lower one, so the overlap of a
     *  shut eye doesn't z-fight. */
    upperLift: number;
    /** Lids follow vertical gaze by this fraction of the eyeball's pitch. */
    followGaze: number;
    /** Dark lash line along each edge (angular width in degrees). */
    lashColor: string;
    lashWidth: number;
    /** Shadow toward the edge: colour × edgeShade at the edge, back to the skin colour over
     *  shadeWidth degrees. */
    edgeShade: number;
    shadeWidth: number;
    /** Away from the edge each lid takes the skin colour where it meets the skin, sampled per
     *  column of the eye over this many degrees past that line (past tuckMargin). */
    skinSampleDepth: number;
    /** …but each column stays within ± this fraction of the eye's overall skin colour. */
    skinSampleRange: number;
    /** Multiplier on the lid skin colour. */
    brightness: number;
    /** Lid normals bent this far (0..1) toward straight ahead, so the lids are lit like the
     *  face around them instead of like the underside of a ball. */
    normalFlatten: number;
    roughness: number;
    /**
     * Tuck-in: where the eyeball shows through the skin is measured at load, per vertical
     * column of the ball. A lid vertex keeps the full shell radius only while it lies over the
     * showing part of its column. Past that (by tuckMargin, over tuckRamp degrees) and past the
     * eye's corners (lateralFit × measured reach, over lateralRamp) the radius shrinks to
     * tuck × eyeball radius, so the rest of the shell sinks under the skin.
     */
    tuck: number;
    tuckMargin: number;
    tuckRamp: number;
    lateralFit: number;
    lateralRamp: number;
    /** Lash colour only within this × the measured reach toward each corner (fades out before it). */
    lashFit: number;
  };
}

export const FACE_PARTS: FacePartsParams = {
  eyes: {
    visible: true,
    radius: 0.22,
    depth: 0.1,
    offsetX: 0,
    offsetY: 0,
    maxAngle: 20,
    gazeOmega: 18,
    irisAngle: 36,
    pupilAngle: 16,
    scleraColor: '#f4f1ea',
    irisColor: '#4a2a17',
    irisEdgeColor: '#1e1009',
    pupilColor: '#050505',
    roughness: 0.3,
    clearcoat: 1,
    clearcoatRoughness: 0.04,
  },
  mouth: {
    visible: true,
    ahead: -0.03,
    width: 0.95,
    height: 0.3,
    depth: 0.6,
    offsetY: 0,
    color: '#3a0d0d',
  },
  lipGap: {
    enabled: true,
    thickness: 0.06,
    width: 0.9,
    taper: 0.5,
    depthFront: 0.06,
    depthBack: 0.2,
    cutStraddling: true,
    minFacing: -0.5,
  },
  eyelids: {
    visible: true,
    gap: 0.05,
    width: 1,
    upperRest: 0.5,
    upperWide: 1.15,
    squintUpperDrop: 0.15,
    lowerRest: -1.15,
    lowerSquint: -0.35,
    lowerSmile: -0.6,
    smileUpperDrop: 0.15,
    smileCurve: 1.75,
    smileCurveMax: 0.8,
    blinkLowerRise: 0.7,
    overlap: 0.12,
    upperLift: 0.012,
    followGaze: 0.35,
    lashColor: '#3a2418',
    lashWidth: 6,
    edgeShade: 0.8,
    shadeWidth: 16,
    skinSampleDepth: 10,
    skinSampleRange: 0.1,
    brightness: 1,
    normalFlatten: 0.8,
    roughness: 0.6,
    tuck: 0.8,
    tuckMargin: 3,
    tuckRamp: 15,
    lateralFit: 1,
    lateralRamp: 0.12,
    lashFit: 1,
  },
};

export const GAZE = {
  /** Follow the pointer with the eyes (outside ?debug this is always on). */
  followPointer: true,
  /** Pointer distance from the eyes, in normalized screen units (-1..1), that maps to maxAngle. */
  pointerRange: 0.6,
};

/** Head group pivot = midpoint of jawPivot_L/R plus this offset (eyeDist units). */
export const HEAD = {
  pivotOffset: [0, 0, 0] as [number, number, number],
};

// ---------------------------------------------------------------------------------------------
// Stage D: generated morph targets.
// Every length is in eyeDist units; vectors use model-root axes (+x = character's left, +y up,
// +z toward the viewer). Per-target `strength`/`radius` are the knobs exposed in ?debug and
// saved to src/data/morphConfig.<model>.json; the handle lists stay here.
// ---------------------------------------------------------------------------------------------

export type V3 = [number, number, number];

export interface MorphHandle {
  /** Landmark the handle is centred on, or several (their average). */
  at: string | string[];
  offset?: V3;
  /** Falloff radius: weight = 1 − smoothstep(distance / radius). */
  radius: number;
  /** Per-axis stretch of the falloff, e.g. [1.4, 0.8, 1] = wider than tall. */
  shape?: V3;
  /** Displacement at full weight. */
  move: V3;
  /** Also add the mirror image (landmark _L↔_R, x of offset and move negated). */
  mirror?: boolean;
  /** Only act on the upper or lower lip side of the lip line (see MORPHS.lipBand). */
  lip?: 'upper' | 'lower';
}

export interface MorphTargetDef {
  strength: number;
  radius: number;
  handles: MorphHandle[];
}

export interface JawDef {
  /** Multiplies the angle. */
  strength: number;
  /** Multiplies the soft bands (outside the lip gap, neck falloff). */
  radius: number;
  /** Jaw rotation at jawOpen = 1, degrees, about the jawPivot_R→jawPivot_L axis. */
  angle: number;
  pivotOffset: V3;
  /**
   * The neck starts below a plane through the pivot axis and a point this far below the chin;
   * under it the weight fades over neckFalloff. The margin keeps the underside of the chin
   * (where the beard is rooted) moving fully, so the beard does not tear away from it.
   */
  chinMargin: number;
  neckFalloff: number;
  /** Behind the pivot (ears, back of the head), weight fades over this. */
  backFalloff: number;
  /** Beard: below the chin it blends from rotating to following the chin's movement. */
  beardFollow: number;
  beardBlend: number;
}

export interface MorphDefs {
  targets: Record<string, MorphTargetDef>;
  jaw: JawDef;
  /**
   * Upper/lower lip split used by jawOpen and lip-gated handles. Inside the lip gap the split is
   * sharp (the lips are cut apart there); outside the mouth corners it blends over outerUp/Down.
   */
  lipBand: { gapUp: number; gapDown: number; outerUp: number; outerDown: number };
  /** Robe/shoulders: below collarFront (fading in over `collarMargin` above it) and not beard. */
  fixed: { collarMargin: number };
  /** Beard detection: a vertex below the chin is beard if another front-facing surface lies
   *  behind it within `layerDepth`, and it connects to the chin through such vertices. */
  beard: { layerDepth: number; seedRadius: number };
}

/** The same handles on the character's right side (landmark _L↔_R, x of offset and move negated). */
function rightSide(handles: MorphHandle[]): MorphHandle[] {
  const flip = (n: string) => (n.endsWith('_L') ? `${n.slice(0, -2)}_R` : n);
  return handles.map((h) => ({
    ...h,
    at: Array.isArray(h.at) ? h.at.map(flip) : flip(h.at),
    offset: h.offset && [-h.offset[0], h.offset[1], h.offset[2]],
    move: [-h.move[0], h.move[1], h.move[2]],
  }));
}

// One-sided targets are written for the character's left; the right is the mirror image.
// Handles on the centre line (chin) carry half the movement on each side, so both sides at
// full weight equal the old symmetric target.
const BROW_OUTER_UP_L: MorphHandle[] = [
  { at: 'browOuter_L', radius: 0.45, shape: [1.2, 0.8, 1], move: [0, 0.13, 0] },
  { at: 'browInner_L', radius: 0.35, move: [0, 0.03, 0] },
];
const MOUTH_SMILE_L: MorphHandle[] = [
  { at: 'mouthCorner_L', radius: 0.45, move: [0.05, 0.09, -0.04] },
  { at: 'cheek_L', radius: 0.45, move: [0.01, 0.05, 0.03] },
];
const MOUTH_FROWN_L: MorphHandle[] = [
  { at: 'mouthCorner_L', radius: 0.4, move: [0.01, -0.1, -0.01] },
  { at: 'chin', radius: 0.45, shape: [1.5, 1, 1], move: [0, 0.015, 0.01] },
];

export const MORPHS: MorphDefs = {
  targets: {
    browDown: {
      strength: 1,
      radius: 1,
      handles: [
        { at: 'browInner_L', mirror: true, radius: 0.4, shape: [1.3, 0.8, 1], move: [-0.05, -0.1, 0.02] },
        { at: 'browOuter_L', mirror: true, radius: 0.4, shape: [1.3, 0.8, 1], move: [0, -0.06, 0] },
        { at: ['browInner_L', 'browInner_R'], offset: [0, 0.06, 0], radius: 0.3, move: [0, -0.04, 0.03] },
      ],
    },
    browInnerUp: {
      strength: 1,
      radius: 1,
      handles: [
        { at: 'browInner_L', mirror: true, radius: 0.4, shape: [1.3, 0.8, 1], move: [0, 0.12, 0] },
        { at: ['browInner_L', 'browInner_R'], offset: [0, 0.25, 0], radius: 0.5, move: [0, 0.04, 0] },
      ],
    },
    browOuterUpLeft: { strength: 1, radius: 1, handles: BROW_OUTER_UP_L },
    browOuterUpRight: { strength: 1, radius: 1, handles: rightSide(BROW_OUTER_UP_L) },
    // Eye targets: the eyelid shells do the main work; these are the skin helpers around them.
    eyeWide: {
      strength: 1,
      radius: 1,
      handles: [
        { at: 'browInner_L', mirror: true, radius: 0.4, shape: [1.3, 0.8, 1], move: [0, 0.05, 0] },
        { at: 'browOuter_L', mirror: true, radius: 0.4, shape: [1.3, 0.8, 1], move: [0, 0.05, 0] },
      ],
    },
    eyeSquint: {
      strength: 1,
      radius: 1,
      handles: [
        { at: 'eye_L', mirror: true, offset: [0, -0.35, 0], radius: 0.35, shape: [1.4, 0.8, 1], move: [0, 0.06, 0.02] },
        { at: 'browOuter_L', mirror: true, radius: 0.35, move: [0, -0.03, 0] },
      ],
    },
    eyeBlink: {
      strength: 1,
      radius: 1,
      handles: [
        { at: 'eye_L', mirror: true, offset: [0, -0.35, 0], radius: 0.3, shape: [1.4, 0.8, 1], move: [0, 0.025, 0] },
        { at: 'browInner_L', mirror: true, radius: 0.35, move: [0, -0.02, 0] },
      ],
    },
    // Split left/right so contempt can lift one corner; "mouthSmile" / "mouthFrown" still
    // drive both sides (engine alias).
    mouthFrownLeft: { strength: 1, radius: 1, handles: MOUTH_FROWN_L },
    mouthFrownRight: { strength: 1, radius: 1, handles: rightSide(MOUTH_FROWN_L) },
    mouthSmileLeft: { strength: 1, radius: 1, handles: MOUTH_SMILE_L },
    mouthSmileRight: { strength: 1, radius: 1, handles: rightSide(MOUTH_SMILE_L) },
    mouthStretch: {
      // Grimace (bewildered / disgusted): corners pulled out, back and a little down,
      // lower lip drawn down.
      strength: 1,
      radius: 1,
      handles: [
        { at: 'mouthCorner_L', mirror: true, radius: 0.4, move: [0.045, -0.03, -0.03] },
        { at: 'lowerLip', lip: 'lower', radius: 0.35, shape: [2.2, 0.8, 1], move: [0, -0.015, 0] },
      ],
    },
    // Stage E "pleased" helpers.
    cheekSquint: {
      // Cheeks pushed up and forward by a real smile.
      strength: 1,
      radius: 1,
      handles: [{ at: 'cheek_L', mirror: true, radius: 0.5, shape: [1.2, 1, 1], move: [0, 0.07, 0.04] }],
    },
    mouthClose: {
      // Seals the lip gap: upper lip down, lower lip up (enough to close it even at 0.75).
      strength: 1,
      radius: 1,
      handles: [
        { at: 'upperLip', lip: 'upper', radius: 0.4, shape: [2.6, 0.8, 1], move: [0, -0.06, 0.005] },
        { at: 'lowerLip', lip: 'lower', radius: 0.4, shape: [2.6, 0.8, 1], move: [0, 0.065, 0.005] },
      ],
    },
    browRelax: {
      // Eases the frown between the brows: inner brows a little apart and up (not worried).
      strength: 1,
      radius: 1,
      handles: [
        { at: 'browInner_L', mirror: true, radius: 0.3, shape: [1.2, 0.8, 1], move: [0.035, 0.02, 0] },
        { at: ['browInner_L', 'browInner_R'], offset: [0, 0.03, 0], radius: 0.25, move: [0, 0.01, 0.008] },
      ],
    },
    mouthPress: {
      strength: 1,
      radius: 1,
      handles: [
        { at: 'upperLip', lip: 'upper', radius: 0.35, shape: [2.2, 0.8, 1], move: [0, -0.035, -0.01] },
        { at: 'lowerLip', lip: 'lower', radius: 0.35, shape: [2.2, 0.8, 1], move: [0, 0.04, -0.01] },
        { at: 'mouthCorner_L', mirror: true, radius: 0.25, move: [-0.02, 0, 0] },
      ],
    },
    noseSneer: {
      strength: 1,
      radius: 1,
      handles: [
        { at: 'noseTip', mirror: true, offset: [0.2, -0.05, -0.15], radius: 0.25, move: [0, 0.06, 0] },
        { at: 'upperLip', lip: 'upper', radius: 0.3, shape: [1.6, 1, 1], move: [0, 0.03, 0] },
        { at: 'browInner_L', mirror: true, radius: 0.3, move: [0.02, -0.03, 0] },
      ],
    },
  },
  jaw: {
    strength: 1,
    radius: 1,
    angle: 18,
    pivotOffset: [0, 0, 0],
    chinMargin: 0.5,
    neckFalloff: 0.3,
    backFalloff: 0.4,
    beardFollow: 0.85,
    beardBlend: 0.6,
  },
  lipBand: { gapUp: 0.005, gapDown: 0.005, outerUp: 0.1, outerDown: 0.35 },
  fixed: { collarMargin: 0.15 },
  beard: { layerDepth: 2.5, seedRadius: 0.8 },
};

/** The core expression list (debug sliders, stage E mapping). jawOpen is built by rotation. */
export const CORE_EXPRESSIONS = [
  'browDown',
  'browInnerUp',
  'browOuterUpLeft',
  'browOuterUpRight',
  'eyeWide',
  'eyeSquint',
  'eyeBlink',
  'jawOpen',
  'mouthFrownLeft',
  'mouthFrownRight',
  'mouthSmileLeft',
  'mouthSmileRight',
  'mouthStretch',
  'mouthPress',
  'noseSneer',
  'cheekSquint',
  'mouthClose',
  'browRelax',
  'eyeSmile',
];

// ---------------------------------------------------------------------------------------------
// Stage E: judgement signals → expression, head pose and gaze.
// Head pose units: pitch/yaw/roll in degrees (pitch + = nod down, yaw + = turn toward the
// character's left / viewer's right, roll + = tilt toward the character's left shoulder),
// forward in eyeDist (+ = lean toward the viewer, − = pull back).
// Gaze: x/y in −1..1 (x + = viewer's right, y + = up), same as FaceParts.lookAt.
// ---------------------------------------------------------------------------------------------

export const EXPRESSION_DEFAULTS: ModelExpression = { intensity: 1, headIntensity: 1, caps: {}, exempt: ['eyeBlink'] };

/** The decision model's emotion choice: what a strict old 훈장님 would feel reading the message. */
export const EMOTIONS = ['neutral', 'happy', 'sad', 'angry', 'surprised'] as const;
export type Emotion = (typeof EMOTIONS)[number];

/**
 * Director inputs. Emotions are the choice probabilities (0..1), intensity the 0..4 score;
 * politeness (0..4) and the three honorific checks (0..1) come from the other questions.
 */
export type SignalName = Emotion | 'intensity' | 'politeness' | 'banmal' | 'apjonbeop' | 'wrongHonorific' | 'spelling';

export interface HeadPose {
  pitch?: number;
  yaw?: number;
  roll?: number;
  forward?: number;
}

/**
 * Head motion added on top of the pose:
 *   nod (pitch) / shake (yaw): repeating sine, `amplitude` degrees at `frequency` Hz;
 *   tremble: fast small shake on yaw and roll together (부들부들);
 *   snap: a jolt to `amplitude` degrees of pitch (− = head thrown back) that overshoots a little
 *         and settles, like an underdamped spring (`frequency` = its oscillation, `damping` = ζ).
 */
export interface HeadMotion {
  kind: 'nod' | 'shake' | 'tremble' | 'snap';
  /** Degrees. */
  amplitude: number;
  /** Cycles per second. */
  frequency: number;
  /** Fade-out rate (1/s) from the moment the motion starts; 0 = steady. */
  decay?: number;
  /** snap only: damping ratio (below 1 = overshoot). */
  damping?: number;
}

export interface Reaction {
  morphs?: Record<string, number>;
  head?: HeadPose;
  gaze?: { x?: number; y?: number };
  motion?: HeadMotion;
}

export interface ReactionPhase extends Reaction {
  /** Seconds; the last phase may omit it and then holds while the signal stays on. */
  duration?: number;
  /** While this phase runs, these morph caps are raised to at least these values. */
  caps?: Record<string, number>;
}

export interface SignalRule {
  label: string;
  signal: SignalName;
  /** Activation = (value − from) / (to − from), clamped to 0..1 (from > to reads it reversed). */
  from: number;
  to: number;
  /** Steady reaction, scaled by activation. */
  reaction?: Reaction;
  /** Timed reaction: starts when activation rises past `trigger`, resets below `release`. */
  sequence?: { trigger: number; release: number; phases: ReactionPhase[] };
}

/** Neutral values (what the signal panel resets to). */
export const SIGNAL_DEFAULTS: Record<SignalName, number> = {
  neutral: 1,
  happy: 0,
  sad: 0,
  angry: 0,
  surprised: 0,
  intensity: 0,
  politeness: 2,
  banmal: 0,
  apjonbeop: 0,
  wrongHonorific: 0,
  spelling: 0,
};

export const SIGNAL_RANGES: Record<SignalName, [number, number]> = {
  neutral: [0, 1],
  happy: [0, 1],
  sad: [0, 1],
  angry: [0, 1],
  surprised: [0, 1],
  intensity: [0, 4],
  politeness: [0, 4],
  banmal: [0, 1],
  apjonbeop: [0, 1],
  wrongHonorific: [0, 1],
  spelling: [0, 1],
};

// ── Emotion layer: the base face ─────────────────────────────────────────────────────────
// face = Σ_e w_e × EMOTION_POSES[e] × f(intensity), with w_e = p_e^γ / Σ p^γ (smoothed per
// emotion). The poses are absolute values tuned on the realistic face: the model's
// expression.intensity / headIntensity do NOT apply here (caps still do, against the uncanny).
// Funny and big on purpose (short-form video), but kept inside the caps.

/** 훈장님's face for each emotion at full intensity. neutral = the stern rest face. */
export const EMOTION_POSES: Record<Emotion, Reaction> = {
  neutral: {},
  // 흐뭇: half-moon eyes, cheeks up, closed-mouth smile, frown eased, head tilted (the slow nod
  // is an event, below).
  happy: {
    morphs: { mouthSmile: 0.65, mouthClose: 1, cheekSquint: 0.6, eyeSmile: 0.5, browRelax: 0.7 },
    head: { roll: 5, pitch: 1 },
  },
  // 서운: inner brows up, corners down, lids heavy, head bowed, eyes down.
  sad: {
    morphs: { browInnerUp: 0.95, mouthFrown: 0.7, mouthPress: 0.3, eyeBlink: 0.3, browRelax: 0.35 },
    head: { pitch: 10, roll: -5 },
    gaze: { y: -0.6 },
  },
  // 노여움: brows hard down, sneer, frown, lips pressed, head pushed forward and lowered,
  // eyes rolled up (치켜뜸); the 부들부들 tremble is an event, below.
  angry: {
    morphs: { browDown: 1, noseSneer: 0.6, mouthFrown: 0.7, mouthPress: 0.6, mouthClose: 0.8, eyeSquint: 0.35 },
    head: { pitch: 6, forward: 0.18 },
    gaze: { y: 0.45 },
  },
  // 놀람: eyes wide, brows up, jaw dropped, head back.
  surprised: {
    morphs: { eyeWide: 0.8, browInnerUp: 0.7, browOuterUpLeft: 0.7, browOuterUpRight: 0.7, jawOpen: 0.4 },
    head: { pitch: -7, forward: -0.12 },
  },
};

export const EMOTION_BLEND = {
  /** Sharpening of the probability distribution (p^γ, renormalised) so a flat one doesn't mush. */
  gamma: 1.5,
  /** Pose scale f(intensity): fMin at intensity 0, fMax at 4 (linear). */
  fMin: 0.25,
  fMax: 1,
  /** Seconds for an emotion's weight to settle (critically damped, ≈ 4.7/ω). */
  settle: 0.4,
  /** …per-emotion exceptions (surprise is quick). */
  settleFor: { surprised: 0.15 } as Partial<Record<Emotion, number>>,
  /** Seconds for the intensity to settle. */
  intensitySettle: 0.4,
};

/**
 * Mid-typing fragments often look rude or misspelt before they are finished ("실장님, 걱정해" →
 * "걱정해 주신", "장인어" → "장인어른"), so these signals may only rise on a judgement of a
 * finished sentence: text ending in one of `ends`, or the final judgement after typing stopped.
 * They may fall at any time. When an emotion is held down, its freed probability goes to the
 * other emotions in proportion.
 */
export const SENTENCE_GATE = { ends: '.!?…~\n', signals: ['banmal', 'angry', 'spelling'] as SignalName[] };

/**
 * A typo the judge is sure about makes 훈장님 dumbfounded, never angry: once `spelling` passes
 * `from`, the emotion probabilities are pulled toward surprised by m = weight·(spelling − from)/(1 − from)
 * (p' = (1 − m)·p + m·[surprised]). The model alone often still answers "happy" for a polite
 * message with a funny typo, which would put a smile under the dumbfounded event pose.
 */
export const SPELLING_SURPRISE = { from: 0.5, weight: 1 };

/** The instant the top emotion changes: a 0.15 s pop (brows flick up, eyes widen). */
export const EMOTION_POP = {
  duration: 0.15,
  /** Only when the new top emotion has at least this probability. */
  minProbability: 0.3,
  morphs: { browInnerUp: 0.25, browOuterUpLeft: 0.2, browOuterUpRight: 0.2, eyeWide: 0.35 },
};

/** Always-on tiny movement so the face never freezes (smooth noise, amplitude per channel). */
export const IDLE_NOISE = {
  /** Morph weight amplitude (added on top, 0..amplitude). */
  morphs: { browInnerUp: 0.03, browDown: 0.025, mouthSmileLeft: 0.02, mouthSmileRight: 0.02, mouthPress: 0.02 },
  /** Degrees. */
  head: { pitch: 0.8, yaw: 1.2, roll: 0.7 },
  /** Base speed (Hz); each channel mixes three slower/faster sines around it. */
  speed: 0.3,
};

// ── Lecture layer: events on top of the emotion face ─────────────────────────────────────
// Sequences triggered when a value crosses `trigger` (re-armed below `release`); they add to
// the emotion face, scaled by the model's expression.intensity / headIntensity.

/** 경악: head thrown back, eyes and brows to the max, jaw dropped; springs overshoot a little. */
const SHOCK: ReactionPhase = {
  duration: 0.6,
  morphs: { eyeWide: 1, browInnerUp: 1, browOuterUpLeft: 1, browOuterUpRight: 1, jawOpen: 0.8, browDown: 0 },
  head: { forward: -0.2 },
  motion: { kind: 'snap', amplitude: -16, frequency: 2.4, damping: 0.35 },
  // Only for this moment: the realistic face may open further than its usual caps.
  caps: { jawOpen: 0.6, eyeWide: 1 },
};

export const SIGNAL_RULES: SignalRule[] = [
  {
    label: '반말: 경악 → 노기 (부들부들)',
    signal: 'banmal',
    from: 0,
    to: 1,
    sequence: {
      trigger: 0.5,
      release: 0.2,
      phases: [
        SHOCK,
        {
          duration: 2.2,
          morphs: { browDown: 0.9, noseSneer: 0.5, mouthFrown: 0.7, mouthPress: 0.5, mouthClose: 0.8, eyeSquint: 0.25 },
          head: { pitch: 6, forward: 0.12 },
          gaze: { y: 0.5 },
          motion: { kind: 'tremble', amplitude: 1.6, frequency: 11, decay: 1.5 },
        },
      ],
    },
  },
  {
    label: '맞춤법: 경악 → 어이없는 놀람',
    signal: 'spelling',
    from: 0,
    to: 1,
    sequence: {
      trigger: 0.5,
      release: 0.2,
      phases: [
        SHOCK,
        {
          // Holds while the typo is still there: one brow cocked higher, eyes still big, mouth
          // a little open, head back and tilted.
          morphs: {
            eyeWide: 0.6,
            browInnerUp: 0.6,
            browOuterUpLeft: 0.85,
            browOuterUpRight: 0.4,
            jawOpen: 0.25,
            browDown: 0,
          },
          head: { pitch: -6, roll: 7, forward: -0.08 },
        },
      ],
    },
  },
  {
    label: '노여움: 0.5를 넘는 순간 부들부들',
    signal: 'angry',
    from: 0,
    to: 1,
    sequence: {
      trigger: 0.5,
      release: 0.3,
      phases: [{ duration: 0.8, motion: { kind: 'tremble', amplitude: 1.4, frequency: 11, decay: 2 } }],
    },
  },
  {
    label: '흐뭇: happy가 처음 0.5를 넘을 때 천천히 두 번 끄덕',
    signal: 'happy',
    from: 0,
    to: 1,
    sequence: {
      trigger: 0.5,
      release: 0.3,
      phases: [{ duration: 4, motion: { kind: 'nod', amplitude: 5, frequency: 0.5 } }],
    },
  },
  {
    label: '압존법: 헛기침(눈 감기) → 고개 가로젓기',
    signal: 'apjonbeop',
    from: 0,
    to: 1,
    sequence: {
      trigger: 0.5,
      release: 0.2,
      phases: [
        { duration: 0.35, morphs: { eyeBlink: 1, mouthPress: 0.6, browDown: 0.2 }, head: { pitch: 6 } },
        {
          duration: 1.4,
          morphs: { browDown: 0.3, mouthPress: 0.3 },
          motion: { kind: 'shake', amplitude: 10, frequency: 2.2, decay: 1.2 },
        },
        { duration: 1.2, morphs: { browDown: 0.3, mouthPress: 0.2 } },
      ],
    },
  },
  {
    label: '사물 존대: 갸웃 (의아한 눈썹, 고개 10°)',
    signal: 'wrongHonorific',
    from: 0,
    to: 1,
    sequence: {
      trigger: 0.5,
      release: 0.2,
      phases: [{ duration: 1.8, morphs: { browInnerUp: 0.5 }, head: { roll: 10 } }],
    },
  },
];

/**
 * Per-channel engine springs set once by the director. The emotion timing lives in the
 * director (EMOTION_BLEND.settle*), so the morph channels themselves follow quickly
 * (ENGINE.springOmega). The 경악 channels overshoot a little and swing back.
 */
export const CHANNEL_SPRINGS: Record<string, { omega?: number; dampingRatio?: number }> = {
  eyeWide: { dampingRatio: 0.45 },
  browInnerUp: { dampingRatio: 0.45 },
  browOuterUpLeft: { dampingRatio: 0.45 },
  browOuterUpRight: { dampingRatio: 0.45 },
  jawOpen: { dampingRatio: 0.45, omega: 24 },
};

/** While the user is typing: eyes drift down to the message, only partly so the face still reads. */
export const TYPING: Reaction & { weight: number } = { gaze: { y: -0.6 }, weight: 0.3 };

export const IDLE = {
  breathing: { period: 4.2, pitch: 0.6, forward: 0.008 },
  blink: {
    minInterval: 2.5,
    maxInterval: 6,
    /** Seconds the lids stay shut. */
    closed: 0.08,
    /** Chance that a blink is followed by a second one. */
    doubleChance: 0.15,
    /** Spring ω for eyeBlink so a blink is quick (the default ω would make it sleepy). */
    omega: 45,
  },
};

export const HEAD_RIG = {
  /** Head weight fades to 0 over this distance (eyeDist) below the jaw–neck plane. */
  neckBlend: 1.2,
  springOmega: 9,
  dampingRatio: 0.8,
  limits: { pitch: 15, yaw: 15, roll: 12, forward: 0.25 },
};

// ── Stage F: sentence judgement (decision model on Cloudflare Workers AI) ──────────────────
// The model only judges the sentence: an emotion distribution + intensity for the base face
// (EMOTION_POSES), politeness, and three honorific checks for the lecture events (SIGNAL_RULES).
// See src/judge/signals.ts for how answers become signals.

export type JudgeQuestion =
  | { type: 'noul'; instructions: string; criteria?: { true: string; false: string } }
  | { type: 'choice'; instructions: string; criteria: Record<string, string> }
  | { type: 'score'; instructions: string; criteria: string[] };

export const JUDGE = {
  /**
   * Decision model, called only from api/judge.ts (adapter: api/_lib/decisionModel.ts).
   * '@cf/cloudflare/clef-flash' is hosted by Workers AI and billed in neurons, so it fits the
   * free 10,000 neurons/day. 'typesafe/jev' is a third-party model that Cloudflare bills only
   * through prepaid AI Gateway credits (Unified Billing), i.e. not free.
   */
  model: '@cf/cloudflare/clef-flash',
  /** Neurons per million input tokens of that model (output is free), for the eval read-out. */
  neuronsPerMInputTokens: 3455,
  /** While typing: at most one judgement per this many ms (throttle). */
  throttleMs: 350,
  /** Typing a space or one of these judges at once (still one request in flight at a time). */
  immediateAfter: ' .,!?~…\n',
  /** After typing stops: the final judgement this long after the last keystroke (ms). */
  finalDelayMs: 250,
  /** Shorter messages are not sent. */
  minChars: 2,
  /** The input box takes at most this many characters (the server enforces it too). */
  maxChars: 300,
  /** Server-side waits before retrying a 429 (rate limit, not the daily allowance). */
  retryDelaysMs: [500, 1000],
  /** Client gives up on a request after this long (ms). */
  timeoutMs: 12000,
  /** Results remembered per exact sentence (client side). */
  cacheSize: 200,
  /** Pause between evaluation-set requests (ms), to stay clear of rate limits. */
  evalPauseMs: 300,
  /**
   * Fixed sentences for GET /api/judge?probe=<key> (preview deployments only): one real call
   * each, to read the input-token count per call without the page. Not used by the app.
   */
  probes: {
    short: '훈장님, 안녕하세요.',
    ban: '나 사실 너에게 할말이 있어. 넌 참 좋은 친구가 별로 없지? 그렇다면 내가 너의 친구가 되진 않을거야. 바붕~',
    jon:
      '훈장님, 사실 드릴 말씀이 있습니다. 훈장님께서는 좋은 벗이 별로 없으시지요? ' +
      '그렇다면 제가 훈장님의 벗이 되지는 않겠습니다. 송구합니다.',
    max: '가'.repeat(300),
  } as Record<string, string>,
  /** What the model is told about the situation; the typed message goes in `message`. */
  situation:
    '학생이나 직장인이 카카오톡으로 윗사람(교수님, 직장 상사, 장인어른, 할머니 등)에게 보내려는 메시지를 쓰고 있고, ' +
    '예절에 아주 엄한 서당 훈장님이 옆에서 그 메시지를 지켜보고 있습니다. 메시지는 아직 쓰는 중일 수 있습니다.',
  questions: {
    politeness: {
      type: 'score',
      instructions: '`message`는 한국어 존댓말 기준으로 받는 윗사람에게 얼마나 공손한가요?',
      criteria: [
        '반말·명령조이거나 무례하다 (예: "야", "~해", "~냐?", 비꼬기)',
        '반말과 존댓말이 섞였거나, 해요체라도 퉁명스럽고 예의가 없다',
        '해요체로 기본 예의는 지키지만 높임 표현이 거의 없는 평범한 말이다',
        '해요체·하십시오체에 "-시-"나 높임 어휘(드리다, 말씀, 여쭙다, 계시다)를 바르게 쓴 공손한 말이다',
        '하십시오체나 정중한 높임을 처음부터 끝까지 지키고 인사·감사·양해 표현까지 갖춘 매우 공손한 말이다',
      ],
    },
    banmal: {
      type: 'noul',
      // Tested against the scripts and the eval set (api/judge.ts ?probe=eval): an ending followed
      // by … still counts ("싫어…"), an unfinished clause does not ("…걱정해 주신 덕분에").
      instructions:
        '지금까지 쓴 `message`의 마지막 문장 끝이 반말(해체·해라체: "~해", "~야", "~냐", "~자", "~해라", "~줘")인가요? ' +
        '반말 어미 뒤에 말줄임표가 붙어도("싫어…", "피곤해…") 반말입니다. ' +
        '해요체("~요")나 하십시오체("~니다")로 끝나면 아니오입니다. ' +
        '조사나 연결 어미(예: "덕분에", "~해서", "~는데", "~하고")로 끝나 문장이 아직 이어지는 중이면 아니오입니다.',
      criteria: { true: '마지막 문장 끝이 반말이다', false: '마지막 문장 끝이 존댓말이거나 문장이 아직 안 끝났다' },
    },
    wrongHonorific: {
      type: 'noul',
      instructions:
        '`message`가 사람이 아닌 사물·음식·금액·상품·시간을 주어로 "-시-"를 붙여 높였나요? ' +
        '(예: "커피 나오셨습니다", "품절이세요", "만 원이십니다", "책이 도착하실 거예요")',
      criteria: { true: '사물·금액 같은 것을 높였다', false: '높임을 사람에게만 썼거나 높임이 없다' },
    },
    apjonbeop: {
      type: 'noul',
      instructions:
        '압존법: 가장 높은 어른(메시지를 받는 분)께 말할 때는 그보다 낮은 윗사람(아버지, 어머니, 형, 누나, 선배)을 높이지 않는 것이 전통 예법입니다. ' +
        '`message`가 그런 윗사람을 "-시-"나 "께서"로 높였나요?',
      criteria: {
        true: '받는 분보다 낮은 윗사람을 "-시-"나 "께서"로 높였다',
        false: '그런 윗사람이 나오지 않거나 높이지 않았다',
      },
    },
    spelling: {
      type: 'noul',
      instructions:
        '`message`에 맞춤법이 틀렸거나 엉뚱한 단어로 잘못 쓴 낱말이 있나요? ' +
        '예: "병이 다 낳았습니다"(→ 나았습니다), "낚시는 무뇌한이라서"(→ 문외한), "곱셈추위"(→ 꽃샘추위), "어의없다"(→ 어이없다). ' +
        '띄어쓰기, 문장부호, 말줄임표, 아직 쓰는 중인 마지막 글자는 보지 마세요.',
      criteria: { true: '철자가 틀리거나 다른 낱말로 잘못 쓴 단어가 있다', false: '낱말의 철자가 모두 맞다' },
    },
    emotion: {
      type: 'choice',
      // Judged on the last sentence: a reversal ("…할 틈이 없었습니다. 감사합니다!") reads as happy;
      // this small model does not get the joke from the reversal alone.
      instructions:
        '윗사람(교수님·실장님·장인어른·할머니 등)에게 보낼 이 메시지를 옆에서 본 엄한 서당 훈장님의 감정은 무엇인가요? ' +
        '판단은 메시지의 마지막 문장을 기준으로 하세요. 마지막 문장이 존댓말로 끝나고 윗사람을 칭찬하거나 고마워하면, ' +
        '앞에서 반말처럼 보였던 말이 있어도(말줄임표 뒤에서 뜻이 뒤집히는 농담) happy입니다. ' +
        '마지막 문장이 반말이거나 무례하면 angry, 맞춤법이 틀려 뜻이 엉뚱하게 바뀌었으면 surprised입니다.',
      criteria: {
        neutral: '담담함: 특별한 감정이 들지 않는 평범한 내용',
        happy: '흐뭇함: 윗사람에게 공손하고 예의 바르거나 따뜻하고 기특한 말',
        sad: '서운함: 윗사람에게 정 없이 굴거나 섭섭하게 하는 말',
        angry: '노여움: 윗사람에게 반말·무례·불평을 하는 버릇없는 말',
        surprised: '놀람: 뜻밖의 말, 맞춤법이 틀려 엉뚱한 뜻이 된 말',
      },
    },
    intensity: {
      type: 'score',
      instructions: '훈장님이 느끼는 그 감정은 얼마나 강한가요?',
      criteria: ['거의 없음', '약함', '분명함', '강함', '압도적'],
    },
  } satisfies Record<string, JudgeQuestion>,
};

// ── Recording scripts (?script=<id>) ────────────────────────────────────────────────────────
// Typed into the message box one syllable at a time after a tap, judged by the real model
// (add &mock for the fixed keyframe answers in src/judge/demo.ts). "|" = pause there (not typed).

export const SCRIPT = {
  /** Typing speed (syllables / characters per second). */
  charsPerSecond: 6,
  /** Pause at each "|" (ms). */
  pauseMs: 900,
  /** Hold after the last character (ms). */
  holdMs: 2000,
  /** From the tap to the first character (ms). */
  startDelayMs: 500,
  /**
   * With &mock: the fake answer arrives this long after the pause's last character (ms), every
   * take (&lat=<ms> overrides). At a pause the judgement goes out at once as a final one.
   */
  mockLatencyMs: 150,
  /**
   * Camera for the Reels frame (SCRIPT.reel): the face is `width` eyeDist across the frame's
   * width (4.8: 25 % smaller than the earlier full-width 3.6), with the eyes at `eyesAt` of the
   * frame's height from its top and `eyesX` of its width from the left (a little right of centre,
   * so the gauge on the left covers less beard). At this size the hat reaches ~317 px (real) /
   * ~281 px (cute) above the eyes on a 402 px wide frame, so its crown stays in the top band;
   * putting all of it below `reel.top` would need a face about half this size.
   */
  frame: { width: 4.8, eyesAt: 0.327, eyesX: 0.52 },
  /**
   * Layout for Reels: the iPhone screen recording is cut to `aspect` (w/h) starting `topPx` below
   * the top of the screen (the status bar is cut off; 402×874 → y 59–774). Reels then fills the
   * phone's height with it, so the sides get cropped and its UI covers the edges. Safe area, as
   * fractions of that frame: `side` on the left and right (cropped), `top` (title text), `bottom`
   * (caption and account name, kept empty). From the top: face → gauge (left, `gaugeGapPx` above
   * the bubble) → bubble, whose bottom sits at `bubbleBottom` and whose right edge is at
   * `bubbleRight`; the badges wrap to stay left of `badgeRight` (the like button column). The bubble
   * always holds `font.lines` lines: if the whole script needs more at `font.maxPx`, its text is
   * set smaller for the take, down to `font.minPx`.
   */
  reel: {
    aspect: 9 / 16,
    topPx: 59,
    side: 0.1,
    top: 0.18,
    bottom: 0.2,
    bubbleBottom: 0.76,
    bubbleRight: 0.85,
    badgeRight: 0.745,
    gaugeGapPx: 8,
    font: { maxPx: 17, minPx: 13, lines: 2 },
  },
};

export const SCRIPTS: Record<string, string> = {
  '1A': '교수님 수업 진짜 지루해…| 할 틈이 없었습니다.| 감사합니다!|',
  '1B': '교수님, 솔직히 저 이 수업 싫어…| 하는 사람을 이해 못 하겠습니다|',
  '2A': '실장님, 걱정해 주신 덕분에| 병이 다 낳았습니다.|',
  '2B': '장인어른, 열심히 배우겠습니다.| 제가 낚시는 완전 무뇌한이라서요!|',
  '2C': '할머니, 감기 조심하세요!| 요즘 곱셈추위가 심하대요|',
  // Proposed rewordings (checked with ?probe=points:<id>): the small judge model does not get
  // the reversal by itself, so the reversal ends on thanks/respect it can read.
  '1Ab': '교수님 수업 진짜 지루해…| 할 틈이 없었습니다. 감사합니다!|',
  '1Bb': '교수님, 솔직히 저 이 수업 싫어…| 하는 사람을 이해 못 하겠습니다.| 존경합니다, 교수님!|',
};

/**
 * Live analysis gauge shown in ?script mode (&gauge=0 hides it): on the left between the face and
 * the message box (SCRIPT.reel), clear of the right edge (Reels buttons), the top (title text) and
 * the bottom 20 % of the 9:16 crop (captions). It shows the judged values after the SENTENCE_GATE (with &mock: the keyframe
 * values), smoothed as fast as the face (EMOTION_BLEND); the badges pop in at the event rule's
 * trigger and out below its release (SIGNAL_RULES banmal / spelling).
 */
export const GAUGE = {
  title: '실시간 분석',
  bars: [
    { emotion: 'happy', label: '흐뭇', color: '#e09a2f' },
    { emotion: 'sad', label: '서운', color: '#4f86d1' },
    { emotion: 'angry', label: '노여움', color: '#d84545' },
    { emotion: 'surprised', label: '놀람', color: '#8f5fd0' },
  ] as { emotion: Emotion; label: string; color: string }[],
  politeness: { label: '공손함', color: '#3a9e63' },
  /** Badge labels; the badge adds the signal's probability ("반말 감지 93%", "맞춤법 오류: 낳았습니다 93%"). */
  badges: { banmal: '반말 감지', spelling: '맞춤법 오류' },
  /** Footer: response time of the last judgement ("응답 214ms"). */
  responseLabel: '응답',
  /**
   * Judgement ticks (src/script/gaugeTick.ts): every judge answer (about every JUDGE.throttleMs
   * while typing, at once at a space, punctuation or pause) is a tick; the numbers change only
   * then, counting up / down to the new value in `animateS` (the bars move alike). With &mock each
   * tick wobbles the keyframe values by up to `jitterPp.unsure` %p for an unsure value (p → 0) and
   * `jitterPp.sure` for a sure one (p → 1), politeness by up to `jitterPolite`, and shows a
   * response time drawn from `fakeMs`. Without &mock: the real values and the real round trip.
   * Changed numbers jump a little: they pop and overshoot their new value before settling.
   */
  tick: {
    animateS: 0.25,
    jitterPp: { sure: 1, unsure: 3 },
    jitterPolite: 0.08,
    fakeMs: [150, 450] as [number, number],
    /** The count overshoots a little and settles (easeOutBack strength; 0 = none). */
    overshoot: 0.8,
    /** A number that changes at a tick pops (gauge-pop-num); a change of `bigPp` %p or more (politeness: bigPp / 25) pops harder. */
    bigPp: 10,
  },
  /**
   * Misspellings the spelling badge can name ("맞춤법 오류: 낳았습니다"): the first one found in
   * the message is shown; an unlisted typo shows the badge without a word.
   */
  typoWords: ['낳았습니다', '낳았어요', '낳았다', '무뇌한', '곱셈추위', '금새', '몇일', '오랫만', '설겆이', '역활'],
};

/** What is on screen at the n-th pause of a script (n = 1…), without the "|" marks. */
export function scriptPrefix(script: string, n: number): string {
  return script.split('|').slice(0, n).join('');
}

/** Number of pauses in a script. */
export function scriptPauses(script: string): number {
  return script.split('|').length - 1;
}
