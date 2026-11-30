// Debug check: how many eyelid-shell vertices stick out of the skin.
//
// For every shell vertex a ray is cast from its eyeball centre through the vertex. If the skin
// (in its current pose: morphs + head skinning) is hit before the vertex, the vertex is
// outside the skin. Outside vertices inside the visible eye opening are expected (that is
// the lid covering the eyeball); those outside it count as protruding.
import * as THREE from 'three';
import type { Eyelids } from './eyelids';
import { nearSkinMesh, openingRange } from './skinRay';

export interface ShellCheckResult {
  total: number;
  outside: number;
  /** Outside the skin AND outside the visible eye opening = what looks wrong. */
  protruding: number;
  perLid: { name: string; outside: number; protruding: number }[];
}

export function shellSkinCheck(lids: Eyelids, skin: THREE.Mesh, eyeDist: number): ShellCheckResult {
  const info = lids.debugLids();
  const centers = info.map((l) => l.pivot.getWorldPosition(new THREE.Vector3()));

  const nearMesh = nearSkinMesh(skin, centers, 1.3 * eyeDist);
  const v = new THREE.Vector3();

  const ray = new THREE.Raycaster();
  const result: ShellCheckResult = { total: 0, outside: 0, protruding: 0, perLid: [] };
  info.forEach((l, k) => {
    for (const mesh of l.meshes) {
      mesh.updateMatrixWorld(true);
      const pos = mesh.geometry.attributes.position;
      let outside = 0;
      let protruding = 0;
      for (let i = 0; i < pos.count; i++) {
        const w = v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld).clone();
        const dir = w.clone().sub(centers[k]);
        const dist = dir.length();
        ray.set(centers[k], dir.normalize());
        ray.far = dist * 4;
        const hit = ray.intersectObject(nearMesh, false)[0];
        result.total++;
        // No skin hit at all = the ray runs into the head before meeting skin: the vertex is inside.
        const isOutside = !!hit && hit.distance < dist - eyeDist * 1e-3;
        if (!isOutside) continue;
        outside++;
        // Inside the measured opening (its column's showing range, ± ~3°) is the lid doing its job.
        const local = l.pivot.worldToLocal(w.clone());
        const range = openingRange(l.opening, local.x / local.length());
        const angle = Math.atan2(local.y, local.z);
        const inEye = local.z > 0 && !!range && angle >= range.lo - 0.05 && angle <= range.hi + 0.05;
        if (!inEye) protruding++;
      }
      result.outside += outside;
      result.protruding += protruding;
      result.perLid.push({ name: `${l.pivot.name}/${mesh.name}`, outside, protruding });
    }
  });
  nearMesh.geometry.dispose();
  return result;
}
