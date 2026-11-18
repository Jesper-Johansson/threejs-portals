import * as THREE from 'three/webgpu';
import { containsPoint } from '../aabb.js';

// Face definitions: axis, sign, and the two in-plane axes (ordered so the quad winds outward).
const FACES = [
  { key: 'px', axis: 0, sign: 1, u: 2, v: 1, flip: true },
  { key: 'nx', axis: 0, sign: -1, u: 2, v: 1, flip: false },
  { key: 'py', axis: 1, sign: 1, u: 0, v: 2, flip: true },
  { key: 'ny', axis: 1, sign: -1, u: 0, v: 2, flip: false },
  { key: 'pz', axis: 2, sign: 1, u: 0, v: 1, flip: false },
  { key: 'nz', axis: 2, sign: -1, u: 0, v: 1, flip: true },
];

/** Merge all level boxes into one geometry, skipping faces fully buried inside neighbouring boxes. */
export function buildLevelGeometry(boxes) {
  const pos = [], nor = [], surf = [], idx = [];
  const probe = new THREE.Vector3();

  const buried = (b, f) => {
    // Sample a few points just outside the face; if all are inside other boxes, the face is hidden.
    const c = f.sign > 0 ? b.max[f.axis] + 0.01 : b.min[f.axis] - 0.01;
    const us = [b.min[f.u] + 0.01, (b.min[f.u] + b.max[f.u]) / 2, b.max[f.u] - 0.01];
    const vs = [b.min[f.v] + 0.01, (b.min[f.v] + b.max[f.v]) / 2, b.max[f.v] - 0.01];
    for (const u of us) for (const v of vs) {
      probe.setComponent(f.axis, c);
      probe.setComponent(f.u, u);
      probe.setComponent(f.v, v);
      if (!boxes.some((o) => o !== b && containsPoint(o, probe))) return false;
    }
    return true;
  };

  for (const b of boxes) {
    for (const f of FACES) {
      if (buried(b, f)) continue;
      const mat = (b.faces && b.faces[f.key]) || b.mat || 'dark';
      const c = f.sign > 0 ? b.max[f.axis] : b.min[f.axis];
      const base = pos.length / 3;
      const corners = [
        [b.min[f.u], b.min[f.v]], [b.max[f.u], b.min[f.v]],
        [b.max[f.u], b.max[f.v]], [b.min[f.u], b.max[f.v]],
      ];
      for (const [u, v] of corners) {
        const p = [0, 0, 0];
        p[f.axis] = c; p[f.u] = u; p[f.v] = v;
        pos.push(...p);
        const n = [0, 0, 0];
        n[f.axis] = f.sign;
        nor.push(...n);
        surf.push(mat === 'white' ? 1 : 0);
      }
      if (f.flip) idx.push(base, base + 2, base + 1, base, base + 3, base + 2);
      else idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('surf', new THREE.Float32BufferAttribute(surf, 1));
  g.setIndex(idx);
  g.computeBoundingSphere();
  g.computeBoundingBox();
  return g;
}

export function boxGeometryFromAABB(b) {
  const sx = b.max[0] - b.min[0], sy = b.max[1] - b.min[1], sz = b.max[2] - b.min[2];
  const g = new THREE.BoxGeometry(sx, sy, sz);
  g.translate((b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, (b.min[2] + b.max[2]) / 2);
  return g;
}
