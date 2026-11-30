// Debug check: how many eyelid-shell vertices stick out of the skin.
//
// For every shell vertex a ray is cast from its eyeball centre through the vertex. If the skin
// (in its current pose: morphs + head skinning) is hit before the vertex, the vertex is
// outside the skin. Outside vertices inside the visible eye opening are expected (that is
// the lid covering the eyeball); those outside it count as protruding.
import * as THREE from 'three';
import type { Eyelids } from './eyelids';

export interface ShellCheckResult {
  total: number;
  outside: number;
  /** Outside the skin AND outside the visible eye opening = what looks wrong. */
  protruding: number;
  perLid: { name: string; outside: number; protruding: number }[];
}

export function shellSkinCheck(lids: Eyelids, skin: THREE.Mesh, eyeDist: number): ShellCheckResult {
  skin.updateMatrixWorld(true);
  const info = lids.debugLids();
  const centers = info.map((l) => l.pivot.getWorldPosition(new THREE.Vector3()));

  // Skin triangles near the eyes, posed (morphs + skinning), in world space.
  const geo = skin.geometry;
  const index = geo.index!;
  const rest = geo.attributes.position;
  const near = 1.3 * eyeDist;
  const v = new THREE.Vector3();
  const posed = new Map<number, THREE.Vector3>();
  const get = (i: number) => {
    let p = posed.get(i);
    if (!p) {
      p = skin.getVertexPosition(i, new THREE.Vector3()).applyMatrix4(skin.matrixWorld);
      posed.set(i, p);
    }
    return p;
  };
  const tris: number[] = [];
  for (let t = 0; t < index.count; t += 3) {
    const a = index.getX(t);
    v.fromBufferAttribute(rest, a).applyMatrix4(skin.matrixWorld);
    if (!centers.some((c) => c.distanceTo(v) < near)) continue;
    for (const i of [a, index.getX(t + 1), index.getX(t + 2)]) {
      const p = get(i);
      tris.push(p.x, p.y, p.z);
    }
  }
  const nearGeo = new THREE.BufferGeometry();
  nearGeo.setAttribute('position', new THREE.Float32BufferAttribute(tris, 3));
  const nearMesh = new THREE.Mesh(nearGeo, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
  nearMesh.updateMatrixWorld(true);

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
        const local = l.pivot.worldToLocal(w.clone());
        const r = local.length();
        const elev = Math.atan2(local.y, local.z);
        const inEye =
          local.z > 0 && Math.abs(elev) <= l.halfAngle + 0.05 && Math.abs(local.x / r) <= Math.sin(l.halfAngle) * l.width * 1.05;
        if (!inEye) protruding++;
      }
      result.outside += outside;
      result.protruding += protruding;
      result.perLid.push({ name: `${l.pivot.name}/${mesh.name}`, outside, protruding });
    }
  });
  nearGeo.dispose();
  return result;
}
