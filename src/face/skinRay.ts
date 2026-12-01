// Ray tests against the skin around the eyes (posed: morphs + skinning, world space).
// Only triangles near the given centres are copied, so thousands of rays stay cheap.
import * as THREE from 'three';

export function nearSkinMesh(skin: THREE.Mesh, centers: THREE.Vector3[], near: number): THREE.Mesh {
  skin.updateMatrixWorld(true);
  const geo = skin.geometry;
  const index = geo.index!;
  const rest = geo.attributes.position;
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
  const uv = geo.attributes.uv;
  const tris: number[] = [];
  const uvs: number[] = [];
  for (let t = 0; t < index.count; t += 3) {
    const a = index.getX(t);
    v.fromBufferAttribute(rest, a).applyMatrix4(skin.matrixWorld);
    if (!centers.some((c) => c.distanceTo(v) < near)) continue;
    for (const i of [a, index.getX(t + 1), index.getX(t + 2)]) {
      const p = get(i);
      tris.push(p.x, p.y, p.z);
      if (uv) uvs.push(uv.getX(i), uv.getY(i));
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(tris, 3));
  // UVs ride along so a ray hit can look up the skin texture (hit.uv).
  if (uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
  m.updateMatrixWorld(true);
  return m;
}

export interface VisibleExtent {
  /** Highest / lowest angle about the eye's x axis (radians, + = up) where the eyeball shows. */
  top: number;
  bottom: number;
  /** Largest |x| / eyeball radius among the showing points. */
  lateral: number;
}

/**
 * Where an eyeball shows through the skin, column by column. A column is a slice of the unit
 * eyeball at one eye-local x (+ = character left); within it a direction is given by its angle
 * about the x axis (+ = up), the same angle the eyelid shells rotate by.
 */
export interface EyeOpening {
  /** Column centres (evenly spaced). */
  xs: number[];
  /** Lowest / highest showing angle per column (radians); NaN where the ball does not show. */
  lo: number[];
  hi: number[];
}

const DEG = Math.PI / 180;

/**
 * Measures the opening rather than assuming it: rays from the eyeball centre over the front
 * of the ball, in the eye's own frame. The face mesh is closed over the eye, so the ball shows
 * only where that skin lies inside the ball; no hit = the ray runs into the head (hidden).
 */
export function measureEyeOpening(
  skinNear: THREE.Mesh,
  frame: THREE.Object3D,
  radius: number,
  columnStep = 0.05,
  angleStep = 2,
): EyeOpening {
  frame.updateWorldMatrix(true, false);
  const center = frame.getWorldPosition(new THREE.Vector3());
  const q = frame.getWorldQuaternion(new THREE.Quaternion());
  const r = radius * frame.getWorldScale(new THREE.Vector3()).x;
  const ballSkin = trianglesNear(skinNear, center, r);
  const ray = new THREE.Raycaster();
  const dir = new THREE.Vector3();
  const o: EyeOpening = { xs: [], lo: [], hi: [] };
  const columns = Math.round(2 / columnStep);
  for (let c = 0; c < columns; c++) {
    const x = -1 + (c + 0.5) * columnStep;
    const s = Math.sqrt(1 - x * x);
    let lo = Infinity;
    let hi = -Infinity;
    for (let a = -88; a <= 88; a += angleStep) {
      dir.set(x, s * Math.sin(a * DEG), s * Math.cos(a * DEG)).applyQuaternion(q);
      ray.set(center, dir);
      ray.far = r * 1.01;
      if (!ray.intersectObject(ballSkin, false).length) continue;
      lo = Math.min(lo, a * DEG);
      hi = Math.max(hi, a * DEG);
    }
    o.xs.push(x);
    o.lo.push(Number.isFinite(lo) ? lo : NaN);
    o.hi.push(Number.isFinite(hi) ? hi : NaN);
  }
  ballSkin.geometry.dispose();
  return smoothOpening(o);
}

/**
 * Evens out column-to-column noise (the ray grid is a few degrees coarse) without shrinking
 * the opening: widest range among neighbours, then averaged with them.
 */
function smoothOpening(o: EyeOpening): EyeOpening {
  const n = o.xs.length;
  const shown = (j: number) => j >= 0 && j < n && !Number.isNaN(o.lo[j]);
  const widen = (v: number[], pick: (a: number, b: number) => number) =>
    v.map((x, j) => (shown(j) ? [j - 1, j + 1].filter(shown).reduce((m, k) => pick(m, v[k]), x) : NaN));
  const average = (v: number[]) =>
    v.map((x, j) => {
      if (!shown(j)) return NaN;
      const ks = [j - 1, j, j + 1].filter(shown);
      return ks.reduce((sum, k) => sum + v[k], 0) / ks.length;
    });
  return { xs: o.xs, lo: average(widen(o.lo, Math.min)), hi: average(widen(o.hi, Math.max)) };
}

/** Only the skin triangles that reach into the ball (all a ray within the radius can hit). */
function trianglesNear(mesh: THREE.Mesh, center: THREE.Vector3, r: number): THREE.Mesh {
  const pos = mesh.geometry.attributes.position;
  const tri = new THREE.Triangle();
  const closest = new THREE.Vector3();
  const keep: number[] = [];
  for (let i = 0; i < pos.count; i += 3) {
    tri.a.fromBufferAttribute(pos, i);
    tri.b.fromBufferAttribute(pos, i + 1);
    tri.c.fromBufferAttribute(pos, i + 2);
    if (tri.closestPointToPoint(center, closest).distanceTo(center) > r * 1.02) continue;
    for (const p of [tri.a, tri.b, tri.c]) keep.push(p.x, p.y, p.z);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(keep, 3));
  const m = new THREE.Mesh(g, mesh.material);
  m.updateMatrixWorld(true);
  return m;
}

/** Showing range of the column at x (linear between column centres); null where it does not show. */
export function openingRange(o: EyeOpening, x: number): { lo: number; hi: number } | null {
  const step = o.xs[1] - o.xs[0];
  const f = (x - o.xs[0]) / step;
  const k = Math.floor(f);
  const ok = (j: number) => j >= 0 && j < o.xs.length && !Number.isNaN(o.lo[j]);
  const a = ok(k);
  const b = ok(k + 1);
  if (!a && !b) return null;
  if (!a) return { lo: o.lo[k + 1], hi: o.hi[k + 1] };
  if (!b) return { lo: o.lo[k], hi: o.hi[k] };
  const t = f - k;
  return { lo: o.lo[k] + (o.lo[k + 1] - o.lo[k]) * t, hi: o.hi[k] + (o.hi[k + 1] - o.hi[k]) * t };
}

/** Like openingRange, but past the showing columns it repeats the nearest showing column. */
export function nearestOpeningRange(o: EyeOpening, x: number): { lo: number; hi: number } | null {
  const inside = openingRange(o, x);
  if (inside) return inside;
  let best = -1;
  for (let j = 0; j < o.xs.length; j++) {
    if (Number.isNaN(o.lo[j])) continue;
    if (best < 0 || Math.abs(o.xs[j] - x) < Math.abs(o.xs[best] - x)) best = j;
  }
  return best < 0 ? null : { lo: o.lo[best], hi: o.hi[best] };
}

/** How far the opening reaches toward −x and +x (as positive numbers, 0 = not at all). */
export function openingReach(o: EyeOpening): { neg: number; pos: number } {
  const half = (o.xs[1] - o.xs[0]) / 2;
  let neg = 0;
  let pos = 0;
  o.xs.forEach((x, j) => {
    if (Number.isNaN(o.lo[j])) return;
    if (x < 0) neg = Math.max(neg, -x + half);
    else pos = Math.max(pos, x + half);
  });
  return { neg, pos };
}

export function openingSummary(o: EyeOpening): VisibleExtent | null {
  const lo = o.lo.filter((v) => !Number.isNaN(v));
  if (!lo.length) return null;
  const reach = openingReach(o);
  return {
    top: Math.max(...o.hi.filter((v) => !Number.isNaN(v))),
    bottom: Math.min(...lo),
    lateral: Math.max(reach.neg, reach.pos),
  };
}

/** Opening of a spherical cap of the given half-angle around +z (when nothing was measured). */
export function capOpening(halfAngle: number, columnStep = 0.05): EyeOpening {
  const o: EyeOpening = { xs: [], lo: [], hi: [] };
  const columns = Math.round(2 / columnStep);
  for (let c = 0; c < columns; c++) {
    const x = -1 + (c + 0.5) * columnStep;
    const s = Math.sqrt(1 - x * x);
    // Within the cap: s·cos(angle) ≥ cos(halfAngle).
    const cos = Math.cos(halfAngle) / s;
    const a = cos <= 1 ? Math.acos(cos) : NaN;
    o.xs.push(x);
    o.lo.push(-a);
    o.hi.push(a);
  }
  return o;
}
