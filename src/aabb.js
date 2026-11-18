// Minimal axis-aligned box helpers. Boxes are { min: [x,y,z], max: [x,y,z] }.
import { Vector3 } from 'three';

export const EPS = 1e-6;

export function box(min, max, extra = {}) {
  return {
    min: [Math.min(min[0], max[0]), Math.min(min[1], max[1]), Math.min(min[2], max[2])],
    max: [Math.max(min[0], max[0]), Math.max(min[1], max[1]), Math.max(min[2], max[2])],
    ...extra,
  };
}

export function copyBox(b) {
  return { min: b.min.slice(), max: b.max.slice() };
}

export function overlaps(a, b, eps = EPS) {
  return (
    a.max[0] > b.min[0] + eps && a.min[0] < b.max[0] - eps &&
    a.max[1] > b.min[1] + eps && a.min[1] < b.max[1] - eps &&
    a.max[2] > b.min[2] + eps && a.min[2] < b.max[2] - eps
  );
}

export function containsPoint(b, p, eps = 0) {
  return (
    p.x > b.min[0] + eps && p.x < b.max[0] - eps &&
    p.y > b.min[1] + eps && p.y < b.max[1] - eps &&
    p.z > b.min[2] + eps && p.z < b.max[2] - eps
  );
}

export function expandBox(b, m) {
  return {
    min: [b.min[0] - m, b.min[1] - m, b.min[2] - m],
    max: [b.max[0] + m, b.max[1] + m, b.max[2] + m],
  };
}

export function boxFromCenter(c, half) {
  return {
    min: [c.x - half[0], c.y - half[1], c.z - half[2]],
    max: [c.x + half[0], c.y + half[1], c.z + half[2]],
  };
}

// a \ h  ->  up to 6 boxes covering the part of a outside h.
export function subtractBox(a, h) {
  if (!overlaps(a, h, 0)) return [a];
  const out = [];
  const cur = copyBox(a);
  for (let i = 0; i < 3; i++) {
    if (cur.min[i] < h.min[i]) {
      const p = copyBox(cur);
      p.max[i] = h.min[i];
      out.push(p);
      cur.min[i] = h.min[i];
    }
    if (cur.max[i] > h.max[i]) {
      const p = copyBox(cur);
      p.min[i] = h.max[i];
      out.push(p);
      cur.max[i] = h.max[i];
    }
  }
  return out;
}

// Slab-method ray/box intersection. Returns { t, axis, sign } for the entry face or null.
export function rayBox(o, d, b, tMax) {
  let tmin = -Infinity, tmax = Infinity, axis = -1, sign = 0;
  const oo = [o.x, o.y, o.z], dd = [d.x, d.y, d.z];
  for (let i = 0; i < 3; i++) {
    if (Math.abs(dd[i]) < 1e-12) {
      if (oo[i] <= b.min[i] || oo[i] >= b.max[i]) return null;
      continue;
    }
    let t1 = (b.min[i] - oo[i]) / dd[i];
    let t2 = (b.max[i] - oo[i]) / dd[i];
    let s = -1; // entering through the min face -> normal points -axis
    if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; s = 1; }
    if (t1 > tmin) { tmin = t1; axis = i; sign = s; }
    if (t2 < tmax) tmax = t2;
    if (tmin > tmax) return null;
  }
  if (tmin < 0 || tmin > tMax || axis < 0) return null;
  return { t: tmin, axis, sign };
}

export const AXIS_VECTORS = [
  new Vector3(1, 0, 0), new Vector3(0, 1, 0), new Vector3(0, 0, 1),
];

export const FACE_KEYS = [['nx', 'px'], ['ny', 'py'], ['nz', 'pz']];

export function faceKey(axis, sign) {
  return FACE_KEYS[axis][sign > 0 ? 1 : 0];
}

// Index of the dominant component of a (near) axis-aligned vector.
export function dominantAxis(v) {
  const ax = Math.abs(v.x), ay = Math.abs(v.y), az = Math.abs(v.z);
  if (ax >= ay && ax >= az) return 0;
  if (ay >= az) return 1;
  return 2;
}

// Snap a vector to the closest signed unit axis.
export function snapToAxis(v, out = new Vector3()) {
  const i = dominantAxis(v);
  out.set(0, 0, 0);
  out.setComponent(i, Math.sign(v.getComponent(i)) || 1);
  return out;
}

export function axisName(v) {
  const i = dominantAxis(v);
  return (v.getComponent(i) > 0 ? '+' : '-') + 'XYZ'[i];
}
