// Head motion for a bust whose head, neck and robe are one mesh.
//
// The mesh is turned into a SkinnedMesh with two bones: the body (root) and the head, pivoting
// at the jaw-pivot midpoint (the same point the FaceParts head group uses). Skin weights:
//   1 on the face side of the jaw–neck plane, fading to 0 over HEAD_RIG.neckBlend below it,
//   1 on the beard (it hangs from the chin), 0 on the fixed robe/shoulders.
// Morph targets keep working (three applies morphs before skinning).
// The pose (pitch/yaw/roll/forward) follows its goal with a damped spring; motions such as a
// nod or a shake are added on top without smoothing.
import * as THREE from 'three';
import { HEAD_RIG, type HeadPose } from '../config';
import { stepSpring } from '../ExpressionEngine';

const DEG = Math.PI / 180;
const KEYS = ['pitch', 'yaw', 'roll', 'forward'] as const;
type Key = (typeof KEYS)[number];
type FullPose = Record<Key, number>;

function smoothstep(e0: number, e1: number, x: number): number {
  const t = Math.min(Math.max((x - e0) / (e1 - e0), 0), 1);
  return t * t * (3 - 2 * t);
}

export interface HeadRigInput {
  mesh: THREE.Mesh;
  /** Model-root positions of the mesh's vertices and the morph builder's masks. */
  rootPositions: Float32Array;
  beard: Uint8Array;
  fixed: Float32Array;
  /** Jaw–neck plane (root space): a point on it and the normal toward the face. */
  planePoint: THREE.Vector3;
  planeNormal: THREE.Vector3;
}

export class HeadRig {
  readonly mesh: THREE.SkinnedMesh;
  readonly bone: THREE.Bone;
  /** Objects that copy the head bone's transform (the FaceParts head group). */
  readonly followers: THREE.Object3D[] = [];
  private goal: FullPose = { pitch: 0, yaw: 0, roll: 0, forward: 0 };
  private offset: FullPose = { pitch: 0, yaw: 0, roll: 0, forward: 0 };
  private value: FullPose = { pitch: 0, yaw: 0, roll: 0, forward: 0 };
  private velocity: FullPose = { pitch: 0, yaw: 0, roll: 0, forward: 0 };

  constructor(
    root: THREE.Object3D,
    readonly pivot: THREE.Vector3,
    private eyeDist: number,
    input: HeadRigInput,
  ) {
    const src = input.mesh;
    const geo = src.geometry;
    const n = geo.attributes.position.count;
    const neck = HEAD_RIG.neckBlend * eyeDist;
    const index = new Uint16Array(n * 4);
    const weight = new Float32Array(n * 4);
    const p = new THREE.Vector3();
    for (let i = 0; i < n; i++) {
      p.set(input.rootPositions[i * 3], input.rootPositions[i * 3 + 1], input.rootPositions[i * 3 + 2]);
      const side = input.planeNormal.dot(p.sub(input.planePoint));
      let w = input.beard[i] ? 1 : smoothstep(-neck, 0, side);
      w *= 1 - input.fixed[i];
      index[i * 4] = 0;
      index[i * 4 + 1] = 1;
      weight[i * 4] = 1 - w;
      weight[i * 4 + 1] = w;
    }
    geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(index, 4));
    geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(weight, 4));

    const mesh = new THREE.SkinnedMesh(geo, src.material);
    mesh.name = src.name;
    mesh.position.copy(src.position);
    mesh.quaternion.copy(src.quaternion);
    mesh.scale.copy(src.scale);
    mesh.frustumCulled = false;
    const parent = src.parent!;
    parent.add(mesh);
    parent.remove(src);

    const body = new THREE.Bone();
    body.name = 'bodyBone';
    this.bone = new THREE.Bone();
    this.bone.name = 'headBone';
    this.bone.position.copy(pivot);
    body.add(this.bone);
    root.add(body);
    root.updateMatrixWorld(true);
    mesh.bind(new THREE.Skeleton([body, this.bone]));
    this.mesh = mesh;
  }

  /** Target pose (smoothed). Missing fields mean 0. */
  setGoal(pose: HeadPose): void {
    for (const k of KEYS) this.goal[k] = pose[k] ?? 0;
  }

  /** Added on top of the smoothed pose this frame (nods, shakes, breathing). */
  setOffset(pose: HeadPose): void {
    for (const k of KEYS) this.offset[k] = pose[k] ?? 0;
  }

  /** Current pose including offsets (degrees / eyeDist). */
  get pose(): FullPose {
    const out = { ...this.value };
    for (const k of KEYS) out[k] += this.offset[k];
    return out;
  }

  update(dt: number): void {
    const t = Math.min(Math.max(dt, 0), 0.1);
    for (const k of KEYS) {
      [this.value[k], this.velocity[k]] = stepSpring(
        this.value[k],
        this.velocity[k],
        this.goal[k],
        HEAD_RIG.springOmega,
        HEAD_RIG.dampingRatio,
        t,
      );
    }
    const pose = this.pose;
    // Euler 'YXZ': turn (yaw), then nod (pitch), then tilt (roll). Roll + = top of the head
    // toward the character's left (+X), which is a negative rotation about Z.
    this.bone.rotation.set(pose.pitch * DEG, pose.yaw * DEG, -pose.roll * DEG, 'YXZ');
    this.bone.position.set(this.pivot.x, this.pivot.y, this.pivot.z + pose.forward * this.eyeDist);
    for (const f of this.followers) {
      f.position.copy(this.bone.position);
      f.quaternion.copy(this.bone.quaternion);
    }
  }
}
