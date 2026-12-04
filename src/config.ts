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
  /** Natural frequency of the spring (rad/s). Higher = snappier. */
  springOmega: 14,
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
    browOuterUpLeft: {
      strength: 1,
      radius: 1,
      handles: [
        { at: 'browOuter_L', radius: 0.45, shape: [1.2, 0.8, 1], move: [0, 0.13, 0] },
        { at: 'browInner_L', radius: 0.35, move: [0, 0.03, 0] },
      ],
    },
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
    mouthFrown: {
      strength: 1,
      radius: 1,
      handles: [
        { at: 'mouthCorner_L', mirror: true, radius: 0.4, move: [0.01, -0.1, -0.01] },
        { at: 'chin', radius: 0.45, shape: [1.5, 1, 1], move: [0, 0.03, 0.02] },
      ],
    },
    mouthSmile: {
      strength: 1,
      radius: 1,
      handles: [
        { at: 'mouthCorner_L', mirror: true, radius: 0.45, move: [0.05, 0.09, -0.04] },
        { at: 'cheek_L', mirror: true, radius: 0.45, move: [0.01, 0.05, 0.03] },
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
  'eyeWide',
  'eyeSquint',
  'eyeBlink',
  'jawOpen',
  'mouthFrown',
  'mouthSmile',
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

export type SignalName =
  | 'politeness'
  | 'confidence'
  | 'banmal'
  | 'frivolous'
  | 'flattery'
  | 'wrongHonorific'
  | 'apjonbeop';

export interface HeadPose {
  pitch?: number;
  yaw?: number;
  roll?: number;
  forward?: number;
}

/** Repeating head motion added on top of the pose: nod (pitch) or shake (yaw). */
export interface HeadMotion {
  kind: 'nod' | 'shake';
  /** Degrees. */
  amplitude: number;
  /** Cycles per second. */
  frequency: number;
  /** Fade-out rate (1/s) from the moment the motion starts; 0 = steady. */
  decay?: number;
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
  politeness: 2,
  confidence: 1,
  banmal: 0,
  frivolous: 0,
  flattery: 0,
  wrongHonorific: 0,
  apjonbeop: 0,
};

export const SIGNAL_RANGES: Record<SignalName, [number, number]> = {
  politeness: [0, 4],
  confidence: [0, 1],
  banmal: [0, 1],
  frivolous: [0, 1],
  flattery: [0, 1],
  wrongHonorific: [0, 1],
  apjonbeop: [0, 1],
};

const ANGER: Reaction = {
  morphs: { browDown: 0.9, noseSneer: 0.5, mouthFrown: 0.7 },
  head: { pitch: 8 },
  // Head lowered, eyes rolled up at you (치켜뜸).
  gaze: { y: 0.55 },
};

export const SIGNAL_RULES: SignalRule[] = [
  {
    label: '공손함 높음: 흐뭇 (다문 입 미소, 반달눈, 볼 올림, 미간 풀림, 기울임)',
    signal: 'politeness',
    from: 2.5,
    to: 4,
    reaction: {
      morphs: { mouthSmile: 0.7, mouthClose: 1, cheekSquint: 0.6, eyeSmile: 0.45, browRelax: 0.7 },
      head: { roll: 4 },
    },
    // Two slow nods when it comes on, then still.
    sequence: {
      trigger: 0.5,
      release: 0.3,
      phases: [{ duration: 3, motion: { kind: 'nod', amplitude: 4, frequency: 0.67 } }, {}],
    },
  },
  {
    label: '공손함 낮음: 찌푸림, 고개 숙이고 치켜뜸',
    signal: 'politeness',
    from: 1.5,
    to: 0,
    reaction: ANGER,
  },
  {
    label: '반말: 경악 0.4초 → 노기',
    signal: 'banmal',
    from: 0,
    to: 1,
    sequence: {
      trigger: 0.5,
      release: 0.2,
      phases: [
        {
          duration: 0.4,
          morphs: { eyeWide: 1, browInnerUp: 0.8, jawOpen: 0.4 },
          head: { pitch: -8, forward: -0.12 },
        },
        { ...ANGER, morphs: { ...ANGER.morphs, eyeSquint: 0.2 }, head: { pitch: 6 } },
      ],
    },
  },
  {
    label: '경박함: 한쪽 눈썹, 고개 살짝 기울임',
    signal: 'frivolous',
    from: 0,
    to: 1,
    reaction: { morphs: { browOuterUpLeft: 1 }, head: { roll: 6 } },
  },
  {
    label: '아첨: 눈 가늘게, 고개 빼고 곁눈질',
    signal: 'flattery',
    from: 0,
    to: 1,
    reaction: { morphs: { eyeSquint: 0.6 }, head: { forward: -0.15, pitch: -3, yaw: -5 }, gaze: { x: 0.75 } },
  },
  {
    label: '잘못된 높임: 의아한 눈썹, 고개 10° 기울임',
    signal: 'wrongHonorific',
    from: 0,
    to: 1,
    reaction: { morphs: { browInnerUp: 0.5 }, head: { roll: 10 } },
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
        { morphs: { browDown: 0.3, mouthPress: 0.2 } },
      ],
    },
  },
  {
    label: '확신 낮음: 눈 가늘게, 고개 앞으로',
    signal: 'confidence',
    from: 0.5,
    to: 0,
    reaction: { morphs: { eyeSquint: 0.6 }, head: { forward: 0.12, pitch: 2 } },
  },
];

/**
 * Per-channel springs set once by the director. The pleased smile fills in over ≈0.5 s
 * (critically damped settles in ≈4.7/ω); the lip seal is a little quicker so the gap never flashes.
 */
export const CHANNEL_SPRINGS: Record<string, { omega?: number; dampingRatio?: number }> = {
  mouthSmile: { omega: 9.5 },
  cheekSquint: { omega: 9.5 },
  eyeSmile: { omega: 9.5 },
  browRelax: { omega: 9.5 },
  mouthClose: { omega: 12 },
};

/** While the user is typing (before a judgement arrives): eyes drop to the message. */
export const TYPING: Reaction = { gaze: { y: -0.6 } };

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
// The model only judges the sentence; which face to make stays with SIGNAL_RULES above.
// Question ids are the signal names they feed (see src/judge/signals.ts).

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
  /** Ask this long after typing stops (ms). */
  debounceMs: 700,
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
  /** What the model is told about the situation; the typed message goes in `message`. */
  situation:
    '학생이 서당 훈장님께 채팅으로 보내는 메시지입니다. 훈장님은 나이가 아주 많은 어른이고, ' +
    '말하는 학생보다 훨씬 윗사람입니다. 메시지에 나오는 아버지·형·선배 같은 다른 윗사람도 훈장님보다는 아랫사람입니다.',
  questions: {
    politeness: {
      type: 'score',
      instructions: '`message`는 한국어 존댓말 기준으로 훈장님께 얼마나 공손한가요?',
      criteria: [
        '반말·명령조이거나 무례하다 (예: "야", "~해라", "~냐?", 비꼬기)',
        '반말과 존댓말이 섞였거나, 해요체라도 퉁명스럽고 예의가 없다',
        '해요체로 기본 예의는 지키지만 높임 표현이 거의 없는 평범한 말이다',
        '해요체·하십시오체에 "-시-"나 높임 어휘(드리다, 말씀, 여쭙다, 계시다)를 바르게 쓴 공손한 말이다',
        '하십시오체나 정중한 높임을 처음부터 끝까지 지키고 인사·감사·양해 표현까지 갖춘 매우 공손한 말이다',
      ],
    },
    banmal: {
      type: 'noul',
      instructions:
        '`message`의 문장 끝이 반말(해체·해라체: "~해", "~야", "~냐", "~자", "~해라", "~줘")인가요? ' +
        '해요체("~요")나 하십시오체("~니다")로 끝나면 아니오입니다.',
      criteria: { true: '문장 끝이 반말이다', false: '문장 끝이 해요체나 하십시오체다' },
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
        '압존법: 가장 높은 어른(훈장님)께 말할 때는 그보다 낮은 윗사람(아버지, 어머니, 형, 누나, 선배)을 높이지 않는 것이 전통 예법입니다. ' +
        '`message`가 훈장님께 말하면서 그런 윗사람을 "-시-"나 "께서"로 높였나요?',
      criteria: {
        true: '훈장님보다 낮은 윗사람을 "-시-"나 "께서"로 높였다',
        false: '그런 윗사람이 나오지 않거나 높이지 않았다',
      },
    },
    flattery: {
      type: 'noul',
      instructions:
        '`message`가 훈장님을 지나치게 치켜세우는 아첨·아부인가요? 담백한 감사나 인사는 아니오입니다.',
      criteria: { true: '과장된 칭찬으로 비위를 맞춘다', false: '칭찬이 없거나 담백한 감사·인사다' },
    },
    frivolous: {
      type: 'noul',
      instructions:
        '`message`가 어른께 하기에 경박한가요? ("ㅋㅋ", "ㅎㅎ", "킹받네", "개웃겨", "짱", "~용", 이모티콘 같은 장난스러운 인터넷 말투)',
      criteria: { true: '가볍고 장난스러운 말투다', false: '진지하고 차분한 말투다' },
    },
  } satisfies Record<string, JudgeQuestion>,
};
