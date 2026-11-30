// Eyelid shells: an upper and a lower partial sphere per eye, slightly larger than the
// eyeball, rotated about the eye's horizontal (x) axis to cover it.
//
// The shell is a wedge of a sphere whose poles sit on the x axis (the eye corners), so
// rotating it about x moves its edge up and down like a real lid. Edge positions are given
// as fractions of the visible eyeball's half-angle (see FacePartsParams['eyelids']).
//
// Only the part of a lid that actually covers the visible eyeball stays at full radius. The
// rest (far from the edge, or past the eye's width toward the corners) is shrunk inside the
// eyeball radius every time the lid moves, so it stays under the skin instead of showing as a
// smooth band over the lid crease.
import * as THREE from 'three';
import type { FacePartsParams } from '../config';

const SPAN = 160 * (Math.PI / 180); // angular size of each shell (covers the eye in every pose)
const DEG = Math.PI / 180;

export interface LidInputs {
  blink: number;
  squint: number;
  wide: number;
  /** Smiling eyes: lower lid up a lot, upper lid down a little (half-moon eyes). */
  smile?: number;
}

interface Lid {
  mesh: THREE.Mesh;
  /** Coverage (radians) the current shape was built for; NaN = rebuild. */
  shapedFor: number;
}

interface EyeLids {
  pivot: THREE.Object3D; // at the eyeball centre (head-local)
  upper: Lid;
  lower: Lid;
  skin: { upper: THREE.Color; lower: THREE.Color };
}

/** Unit wedge data shared by all lids: direction, distance from the edge, |x|. */
interface WedgeBase {
  geo: THREE.BufferGeometry;
  dir: Float32Array;
  edgeDist: Float32Array;
  absX: Float32Array;
}

function wedge(upper: boolean): WedgeBase {
  // SphereGeometry wedge around Y, then turned so its pole axis is X.
  // After rotateZ(−90°) a vertex's elevation (angle from +Z toward +Y) = 90° − phi.
  const phiStart = upper ? Math.PI / 2 - SPAN : Math.PI / 2;
  const geo = new THREE.SphereGeometry(1, 48, 32, phiStart, SPAN, 0, Math.PI);
  geo.rotateZ(-Math.PI / 2);
  const pos = geo.attributes.position;
  const dir = new Float32Array(pos.array as Float32Array);
  const edgeDist = new Float32Array(pos.count);
  const absX = new Float32Array(pos.count);
  for (let i = 0; i < pos.count; i++) {
    edgeDist[i] = Math.abs(Math.atan2(pos.getY(i), pos.getZ(i)));
    absX[i] = Math.abs(pos.getX(i));
  }
  return { geo, dir, edgeDist, absX };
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

  /** For debug checks: per eye its pivot, both lid meshes, visible half-angle and stretch. */
  debugLids(): { pivot: THREE.Object3D; meshes: THREE.Mesh[]; halfAngle: number; width: number }[] {
    return this.eyes.map((e) => ({
      pivot: e.pivot,
      meshes: [e.upper.mesh, e.lower.mesh],
      halfAngle: this.halfAngle,
      width: this.width,
    }));
  }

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
        return { mesh: m, shapedFor: NaN };
      };
      const upper = make(this.upperBase, 'upperLid');
      const lower = make(this.lowerBase, 'lowerLid');
      head.add(pivot);
      this.eyes.push({ pivot, upper, lower, skin: skins[k] });
    });
  }

  /** Rebuilds sizes, colours and positions. centers are head-local eyeball centres. */
  apply(p: FacePartsParams['eyelids'], eyes: FacePartsParams['eyes'], eyeDist: number, centers: THREE.Vector3[]): void {
    this.params = p;
    this.eyeRadius = eyes.radius * eyeDist;
    this.shellRadius = this.eyeRadius * (1 + p.gap);
    this.width = p.width;
    this.halfAngle = Math.acos(THREE.MathUtils.clamp(eyes.depth / (eyes.radius * (1 + p.gap)), -1, 1));
    const lash = new THREE.Color(p.lashColor);
    const lashW = p.lashWidth * DEG;
    // Lash colour only across the eye's width, fading out before the corners.
    const lashLimit = Math.sin(this.halfAngle) * p.lashFit;
    this.eyes.forEach((e, k) => {
      e.pivot.position.copy(centers[k]);
      e.pivot.visible = p.visible;
      for (const [lid, skin, base] of [
        [e.upper, e.skin.upper, this.upperBase],
        [e.lower, e.skin.lower, this.lowerBase],
      ] as const) {
        lid.mesh.scale.setScalar(1);
        const n = base.edgeDist.length;
        const colors = new Float32Array(n * 3);
        const skinColor = skin.clone().multiplyScalar(p.brightness);
        const c = new THREE.Color();
        for (let i = 0; i < n; i++) {
          const lashAmount =
            (1 - smoothstep(0, lashW, base.edgeDist[i])) * (1 - smoothstep(lashLimit * 0.8, lashLimit, base.absX[i]));
          c.copy(skinColor).lerp(lash, lashAmount);
          colors[i * 3] = c.r;
          colors[i * 3 + 1] = c.g;
          colors[i * 3 + 2] = c.b;
        }
        lid.mesh.geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
        (lid.mesh.material as THREE.MeshStandardMaterial).roughness = p.roughness;
        lid.shapedFor = NaN;
      }
    });
  }

  /** Full radius over the covered band, tucked under the skin elsewhere. */
  private shape(lid: Lid, base: WedgeBase, coverage: number): void {
    const p = this.params!;
    if (Math.abs(coverage - lid.shapedFor) < 0.3 * DEG) return;
    lid.shapedFor = coverage;
    const pos = lid.mesh.geometry.attributes.position as THREE.BufferAttribute;
    const arr = pos.array as Float32Array;
    const start = coverage + p.tuckMargin * DEG;
    const end = start + p.tuckRamp * DEG;
    const latLimit = Math.sin(this.halfAngle) * p.lateralFit;
    const tucked = this.eyeRadius * p.tuck;
    for (let i = 0; i < base.edgeDist.length; i++) {
      const t = Math.max(
        smoothstep(start, end, base.edgeDist[i]),
        smoothstep(latLimit, latLimit + p.lateralRamp, base.absX[i]),
      );
      const r = this.shellRadius + (tucked - this.shellRadius) * t;
      arr[i * 3] = base.dir[i * 3] * r * this.width;
      arr[i * 3 + 1] = base.dir[i * 3 + 1] * r;
      arr[i * 3 + 2] = base.dir[i * 3 + 2] * r;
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
    // Never let the lower lid pass the upper one (squint + smile together).
    lower = Math.min(lower, upper - p.overlap);
    upper = upper + (lower + p.overlap - upper) * Math.min(blink, 1);
    upper = Math.max(upper, lower + p.overlap * Math.min(blink, 1));
    // Lids follow vertical gaze a little (pitch + = looking down = edges move down).
    const follow = -gazePitch * p.followGaze;
    const lowerA = lower * this.halfAngle + follow;
    const upperA = upper * this.halfAngle + follow;
    // How much of the visible eyeball each lid has to cover beyond its edge.
    const upperCover = Math.max(0, this.halfAngle - upperA);
    const lowerCover = Math.max(0, lowerA + this.halfAngle);
    for (const e of this.eyes) {
      // Rotating about x by β lowers every elevation by β, so β = −edge puts the edge there.
      e.upper.mesh.rotation.x = -upperA;
      e.lower.mesh.rotation.x = -lowerA;
      this.shape(e.upper, this.upperBase, upperCover);
      this.shape(e.lower, this.lowerBase, lowerCover);
    }
  }
}
