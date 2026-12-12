// Samples the skin colour around an eye from the head texture (for the eyelid shells).
import * as THREE from 'three';
import type { LandmarkFile } from '../landmarks';
import type { EyeOpening } from './skinRay';

const FALLBACK = '#e8a882';

let cache: { image: unknown; data: ImageData } | null = null;

function pixels(image: CanvasImageSource & { width: number; height: number }): ImageData | null {
  if (cache?.image === image) return cache.data;
  try {
    const canvas = document.createElement('canvas');
    canvas.width = image.width;
    canvas.height = image.height;
    const g = canvas.getContext('2d', { willReadFrequently: true })!;
    g.drawImage(image, 0, 0);
    const data = g.getImageData(0, 0, canvas.width, canvas.height);
    cache = { image, data };
    return data;
  } catch {
    return null;
  }
}

/** Skin-like texture pixel (not a lash, painted eye white or grey brow): [r, g, b] 0..255.
 *  Stricter on paleness than sampleEyeSkin: painted eye white shades into skin at its rim. */
function skinPixel(data: ImageData, u: number, v: number): [number, number, number] | null {
  // glTF UVs have their origin at the top-left of the image (no flip).
  const px = Math.min(data.width - 1, Math.max(0, Math.floor(u * data.width)));
  const py = Math.min(data.height - 1, Math.max(0, Math.floor(v * data.height)));
  const o = (py * data.width + px) * 4;
  const r = data.data[o], g = data.data[o + 1], b = data.data[o + 2];
  const lum = (r + g + b) / 3;
  if (lum < 60 || lum > 235 || Math.max(r, g, b) - Math.min(r, g, b) < 35) return null;
  return [r, g, b];
}

/** Skin colour per column of an eye opening (aligned with opening.xs; null = none found). */
export interface OpeningSkin {
  /** Just below the opening (what the lower lid runs into) and just above it (upper lid). */
  below: (THREE.Color | null)[];
  above: (THREE.Color | null)[];
}

/**
 * Samples the skin texture where each lid meets the skin, column by column: rays from the
 * eyeball centre at angles `start`..`start + depth` (radians) past the opening's bottom / top.
 * The median of the skin-like hits, evened out with the neighbouring columns. The lids blend
 * into exactly these colours away from their edge, so they continue the skin around them.
 */
export function sampleOpeningSkin(
  skinNear: THREE.Mesh,
  frame: THREE.Object3D,
  radius: number,
  o: EyeOpening,
  map: THREE.Texture | null | undefined,
  start: number,
  depth: number,
): OpeningSkin {
  const none = { below: o.xs.map(() => null), above: o.xs.map(() => null) };
  const image = map?.image as (CanvasImageSource & { width: number; height: number }) | undefined;
  const data = image ? pixels(image) : null;
  if (!data || !skinNear.geometry.attributes.uv) return none;
  frame.updateWorldMatrix(true, false);
  const center = frame.getWorldPosition(new THREE.Vector3());
  const q = frame.getWorldQuaternion(new THREE.Quaternion());
  const r = radius * frame.getWorldScale(new THREE.Vector3()).x;
  const ray = new THREE.Raycaster();
  const dir = new THREE.Vector3();
  const STEPS = 4;
  const column = (x: number, from: number, sign: number): number[] | null => {
    const s = Math.sqrt(1 - x * x);
    const rgb: number[][] = [];
    for (let k = 1; k <= STEPS; k++) {
      const a = from + sign * (start + (depth * k) / STEPS);
      dir.set(x, s * Math.sin(a), s * Math.cos(a)).applyQuaternion(q);
      ray.set(center, dir);
      ray.far = r * 4;
      const hit = ray.intersectObject(skinNear, false)[0];
      const p = hit?.uv && skinPixel(data, hit.uv.x, hit.uv.y);
      if (p) rgb.push(p);
    }
    if (!rgb.length) return null;
    const med = (c: number) => rgb.map((p) => p[c]).sort((p, q) => p - q)[rgb.length >> 1];
    return [med(0), med(1), med(2)];
  };
  const raw = {
    below: o.xs.map((x, j) => (Number.isNaN(o.lo[j]) ? null : column(x, o.lo[j], -1))),
    above: o.xs.map((x, j) => (Number.isNaN(o.hi[j]) ? null : column(x, o.hi[j], 1))),
  };
  const smooth = (list: (number[] | null)[]) =>
    list.map((c, j) => {
      if (!c) return null;
      const ks = [j - 1, j, j + 1].filter((k) => list[k]);
      const avg = (ch: number) => ks.reduce((sum, k) => sum + list[k]![ch], 0) / ks.length / 255;
      return new THREE.Color().setRGB(avg(0), avg(1), avg(2), THREE.SRGBColorSpace);
    });
  return { below: smooth(raw.below), above: smooth(raw.above) };
}

/**
 * Median skin colour of the head texture over the vertices just above or below an eye.
 * Very dark / very bright / grey pixels (lashes, painted eye, white brows) are skipped.
 */
export function sampleEyeSkin(
  mesh: THREE.Mesh,
  rootPositions: Float32Array,
  landmarks: LandmarkFile,
  side: 'L' | 'R',
  region: 'ring' | 'below',
): THREE.Color {
  const color = new THREE.Color(FALLBACK);
  const map = (mesh.material as THREE.MeshStandardMaterial).map;
  const uv = mesh.geometry.attributes.uv;
  const image = map?.image as (CanvasImageSource & { width: number; height: number }) | undefined;
  if (!image || !uv) return color;
  const data = pixels(image);
  if (!data) return color;

  const ed = landmarks.eyeDist;
  const e = landmarks.points[side === 'L' ? 'eye_L' : 'eye_R'];
  const rs: number[] = [], gs: number[] = [], bs: number[] = [];
  for (let i = 0; i < uv.count; i++) {
    const x = rootPositions[i * 3], y = rootPositions[i * 3 + 1], z = rootPositions[i * 3 + 2];
    if (z < e[2] - 0.3 * ed) continue;
    const dxy = Math.hypot(x - e[0], y - e[1]);
    // 'ring': around the eye but under the brow (the eye-socket crease above is darker).
    const inside =
      region === 'ring'
        ? dxy > 0.35 * ed && dxy < 0.6 * ed && y < e[1] + 0.15 * ed
        : dxy < 0.5 * ed && y < e[1] - 0.2 * ed;
    if (!inside) continue;
    // glTF UVs have their origin at the top-left of the image (no flip).
    const px = Math.min(data.width - 1, Math.max(0, Math.floor(uv.getX(i) * data.width)));
    const py = Math.min(data.height - 1, Math.max(0, Math.floor(uv.getY(i) * data.height)));
    const o = (py * data.width + px) * 4;
    const r = data.data[o], g = data.data[o + 1], b = data.data[o + 2];
    const lum = (r + g + b) / 3;
    if (lum < 60 || lum > 235 || Math.max(r, g, b) - Math.min(r, g, b) < 20) continue;
    rs.push(r);
    gs.push(g);
    bs.push(b);
  }
  if (!rs.length) return color;
  const med = (a: number[]) => a.sort((p, q) => p - q)[a.length >> 1];
  return color.setRGB(med(rs) / 255, med(gs) / 255, med(bs) / 255, THREE.SRGBColorSpace);
}
