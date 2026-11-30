// Eyelid shells: an upper and a lower partial sphere per eye, slightly larger than the
// eyeball, rotated about the eye's horizontal (x) axis to cover it.
//
// The shell is a wedge of a sphere whose poles sit on the x axis (the eye corners), so
// rotating it about x moves its edge up and down like a real lid. Edge positions are given
// as fractions of the visible eyeball's half-angle (see FacePartsParams['eyelids']).
//
// Where the eyeball shows through the skin is measured per column of the ball (see
// skinRay.measureEyeOpening). Rotating about x keeps every point in its column, so each lid
// vertex keeps the full radius exactly while it lies over the showing part of its column,
// wherever the lid has moved. Everywhere else (past that range by tuckMargin, and past the
// eye's corners) it is shrunk inside the eyeball, so it stays under the skin instead of
// showing as a smooth band over the lid crease or poking through it.
import * as THREE from 'three';
import type { FacePartsParams } from '../config';
import {
  capOpening,
  nearestOpeningRange,
  openingReach,
  openingSummary,
  type EyeOpening,
  type VisibleExtent,
} from './skinRay';

const SPAN = 160 * (Math.PI / 180); // angular size of each shell (covers the eye in every pose)
const DEG = Math.PI / 180;
/** The upper lid sits this much (× eyeball radius) outside the lower one, so a shut eye's
 *  overlapping lids don't z-fight. */
const UPPER_LIFT = 0.012;

export interface LidInputs {
  blink: number;
  squint: number;
  wide: number;
  /** Smiling eyes: lower lid up a lot, upper lid down a little (half-moon eyes). */
  smile?: number;
}

interface Lid {
  mesh: THREE.Mesh;
  base: WedgeBase;
  /** Lid angle (radians) the current shape was built for; NaN = rebuild. */
  shapedFor: number;
  /** Per vertex: showing range (about x) of the eyeball column it covers. */
  lo: Float32Array;
  hi: Float32Array;
  /** Per vertex: sideways tuck (0..1) past the eye's corners. */
  side: Float32Array;
}

interface EyeLids {
  pivot: THREE.Object3D; // at the eyeball centre (head-local); never rotates
  upper: Lid;
  lower: Lid;
  skin: { upper: THREE.Color; lower: THREE.Color };
  /** Measured opening (null = a cap of the visible half-angle). */
  opening: EyeOpening | null;
}

/** Unit wedge data shared by all lids: direction and angle about x from the edge. */
interface WedgeBase {
  geo: THREE.BufferGeometry;
  dir: Float32Array;
  /** Angle about x relative to the edge: + above it (upper lid), − below it (lower lid). */
  phi: Float32Array;
}

function wedge(upper: boolean): WedgeBase {
  // SphereGeometry wedge around Y, then turned so its pole axis is X.
  // After rotateZ(−90°) a vertex's angle about x (from +Z toward +Y) = 90° − phi.
  const phiStart = upper ? Math.PI / 2 - SPAN : Math.PI / 2;
  const geo = new THREE.SphereGeometry(1, 48, 32, phiStart, SPAN, 0, Math.PI);
  geo.rotateZ(-Math.PI / 2);
  const pos = geo.attributes.position;
  const dir = new Float32Array(pos.array as Float32Array);
  const phi = new Float32Array(pos.count);
  for (let i = 0; i < pos.count; i++) phi[i] = Math.atan2(pos.getY(i), pos.getZ(i));
  return { geo, dir, phi };
}

function smoothstep(e0: number, e1: number, x: number): number {
  const t = Math.min(Math.max((x - e0) / (e1 - e0), 0), 1);
  return t * t * (3 - 2 * t);
}

export class Eyelids {
  private eyes: EyeLids[] = [];
  private upperBase = wedge(true);
  private lowerBase = wedge(false);
  /** Visible half-angle of the shell (radians), from eyeball depth and radius. */
  private halfAngle = 1;
  private width = 1;
  private shellRadius = 1;
  private eyeRadius = 1;
  private params: FacePartsParams['eyelids'] | null = null;

  constructor(
    head: THREE.Object3D,
    centers: THREE.Vector3[],
    skins: { upper: THREE.Color; lower: THREE.Color }[],
  ) {
    centers.forEach((c, k) => {
      const pivot = new THREE.Object3D();
      pivot.name = k === 0 ? 'eyelids_L' : 'eyelids_R';
      pivot.position.copy(c);
      const make = (base: WedgeBase, name: string): Lid => {
        const m = new THREE.Mesh(
          base.geo.clone(),
          new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, metalness: 0 }),
        );
        m.name = name;
        pivot.add(m);
        const n = base.phi.length;
        return {
          mesh: m,
          base,
          shapedFor: NaN,
          lo: new Float32Array(n),
          hi: new Float32Array(n),
          side: new Float32Array(n),
        };
      };
      const upper = make(this.upperBase, 'upperLid');
      const lower = make(this.lowerBase, 'lowerLid');
      head.add(pivot);
      this.eyes.push({ pivot, upper, lower, skin: skins[k], opening: null });
    });
  }

  /** The lids' frames (eyeball centres, eye axes), [L, R]: where to measure the openings. */
  get pivots(): THREE.Object3D[] {
    return this.eyes.map((e) => e.pivot);
  }

  /** For debug checks: per eye its pivot, both lid meshes, visible half-angle, stretch, opening. */
  debugLids(): {
    pivot: THREE.Object3D;
    meshes: THREE.Mesh[];
    halfAngle: number;
    width: number;
    opening: EyeOpening;
    visible: VisibleExtent | null;
  }[] {
    return this.eyes.map((e) => ({
      pivot: e.pivot,
      meshes: [e.upper.mesh, e.lower.mesh],
      halfAngle: this.halfAngle,
      width: this.width,
      opening: this.opening(e),
      visible: openingSummary(this.opening(e)),
    }));
  }

  /** Stores the measured opening of each eye ([L, R]); the lids then cover exactly that. */
  setOpenings(openings: (EyeOpening | null)[]): void {
    this.eyes.forEach((e, k) => (e.opening = openings[k] ?? null));
    if (this.params) this.eyes.forEach((e) => this.prepare(e));
  }

  private opening(e: EyeLids): EyeOpening {
    return e.opening ?? capOpening(this.halfAngle);
  }

  /** Rebuilds sizes, colours and positions. centers are head-local eyeball centres. */
  apply(p: FacePartsParams['eyelids'], eyes: FacePartsParams['eyes'], eyeDist: number, centers: THREE.Vector3[]): void {
    this.params = p;
    this.eyeRadius = eyes.radius * eyeDist;
    this.shellRadius = this.eyeRadius * (1 + p.gap);
    this.width = p.width;
    this.halfAngle = Math.acos(THREE.MathUtils.clamp(eyes.depth / (eyes.radius * (1 + p.gap)), -1, 1));
    this.eyes.forEach((e, k) => {
      e.pivot.position.copy(centers[k]);
      e.pivot.visible = p.visible;
      this.prepare(e);
    });
  }

  /** Per-vertex coverage data and colours of one eye's lids, from its opening. */
  private prepare(e: EyeLids): void {
    const p = this.params!;
    const opening = this.opening(e);
    const reach = openingReach(opening);
    const lash = new THREE.Color(p.lashColor);
    const lashW = p.lashWidth * DEG;
    for (const [lid, skin] of [
      [e.upper, e.skin.upper],
      [e.lower, e.skin.lower],
    ] as const) {
      const { dir, phi } = lid.base;
      const n = phi.length;
      const colors = new Float32Array(n * 3);
      const skinColor = skin.clone().multiplyScalar(p.brightness);
      const c = new THREE.Color();
      for (let i = 0; i < n; i++) {
        // The column of the eyeball this vertex lies over (the lid is stretched by `width` in x).
        const dx = dir[i * 3] * this.width;
        const x = dx / Math.hypot(dx, dir[i * 3 + 1], dir[i * 3 + 2]);
        const range = nearestOpeningRange(opening, x);
        lid.lo[i] = range ? range.lo : 0;
        lid.hi[i] = range ? range.hi : 0;
        const corner = (x < 0 ? reach.neg : reach.pos) || Math.sin(this.halfAngle);
        lid.side[i] = range ? smoothstep(corner * p.lateralFit, corner * p.lateralFit + p.lateralRamp, Math.abs(x)) : 1;
        // Lash colour only across the eye's width, fading out before the corners.
        const lashLimit = corner * p.lashFit;
        const lashAmount =
          (1 - smoothstep(0, lashW, Math.abs(phi[i]))) * (1 - smoothstep(lashLimit * 0.8, lashLimit, Math.abs(x)));
        c.copy(skinColor).lerp(lash, lashAmount);
        colors[i * 3] = c.r;
        colors[i * 3 + 1] = c.g;
        colors[i * 3 + 2] = c.b;
      }
      lid.mesh.geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      (lid.mesh.material as THREE.MeshStandardMaterial).roughness = p.roughness;
      lid.mesh.scale.setScalar(1);
      lid.shapedFor = NaN;
    }
  }

  /**
   * Full radius where the vertex lies over the showing part of its eyeball column (+ margin),
   * tucked under the skin elsewhere. angle = the lid edge's angle about x.
   */
  private shape(lid: Lid, angle: number): void {
    const p = this.params!;
    if (Math.abs(angle - lid.shapedFor) < 0.3 * DEG) return;
    lid.shapedFor = angle;
    const pos = lid.mesh.geometry.attributes.position as THREE.BufferAttribute;
    const arr = pos.array as Float32Array;
    const { dir, phi } = lid.base;
    const margin = p.tuckMargin * DEG;
    const ramp = p.tuckRamp * DEG;
    const tucked = this.eyeRadius * p.tuck;
    const full = this.shellRadius + (lid.base === this.upperBase ? this.eyeRadius * UPPER_LIFT : 0);
    for (let i = 0; i < phi.length; i++) {
      const a = phi[i] + angle;
      const outside = Math.max(lid.lo[i] - a, a - lid.hi[i]);
      const t = Math.max(smoothstep(margin, margin + ramp, outside), lid.side[i]);
      const r = full + (tucked - full) * t;
      arr[i * 3] = dir[i * 3] * r * this.width;
      arr[i * 3 + 1] = dir[i * 3 + 1] * r;
      arr[i * 3 + 2] = dir[i * 3 + 2] * r;
    }
    pos.needsUpdate = true;
    lid.mesh.geometry.computeVertexNormals();
    lid.mesh.geometry.computeBoundingSphere();
  }

  /** Sets lid edges from expression values (0..1) and the eyeballs' pitch (radians, + = down). */
  update(p: FacePartsParams['eyelids'], v: LidInputs, gazePitch: number): void {
    const blink = THREE.MathUtils.clamp(v.blink, 0, 1.1);
    const squint = THREE.MathUtils.clamp(v.squint, 0, 1.1);
    const wide = THREE.MathUtils.clamp(v.wide, 0, 1.1);
    const smile = THREE.MathUtils.clamp(v.smile ?? 0, 0, 1.1);
    let lower =
      p.lowerRest +
      (p.lowerSquint - p.lowerRest) * squint +
      (p.lowerSmile - p.lowerRest) * smile +
      p.blinkLowerRise * blink;
    let upper = p.upperRest + (p.upperWide - p.upperRest) * wide - p.squintUpperDrop * squint - p.smileUpperDrop * smile;
    // Squint + smile alone never close the eye: the lower lid stops `overlap` short of the upper.
    lower = Math.min(lower, upper - p.overlap);
    // A blink brings the upper lid down past the lower lid's edge by `overlap` (the upper lid
    // covers ≥ its edge, the lower lid ≤ its edge, so the eye is shut once upper ≤ lower).
    const shut = lower - p.overlap;
    upper = Math.max(upper + (shut - upper) * Math.min(blink, 1), shut);
    // Lids follow vertical gaze a little (pitch + = looking down = edges move down).
    const follow = -gazePitch * p.followGaze;
    const lowerA = lower * this.halfAngle + follow;
    const upperA = upper * this.halfAngle + follow;
    for (const e of this.eyes) {
      // Rotating about x by β raises every angle by −β, so β = −edge puts the edge there.
      e.upper.mesh.rotation.x = -upperA;
      e.lower.mesh.rotation.x = -lowerA;
      this.shape(e.upper, upperA);
      this.shape(e.lower, lowerA);
    }
  }
}
