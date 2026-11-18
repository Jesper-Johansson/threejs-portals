import { Vector3 } from 'three';
import { CFG } from './config.js';
import { overlaps, subtractBox, rayBox, AXIS_VECTORS, faceKey, snapToAxis, containsPoint } from './aabb.js';
import { Portal } from './portal.js';

const _o = new Vector3();
const _d = new Vector3();
const _p = new Vector3();

/**
 * Static + dynamic solids, the two portals, and spatial queries that respect portal holes.
 * Solids: { min, max, mat, faces, enabled, kind }
 */
export class World {
  constructor(level) {
    this.level = level;
    this.solids = level.boxes.map((b) => ({ ...b, enabled: true, kind: b.kind || 'static' }));
    this.portals = [null, null];
  }

  addSolid(s) {
    const solid = { enabled: true, kind: 'dynamic', mat: 'dark', faces: {}, ...s };
    this.solids.push(solid);
    return solid;
  }

  get linked() {
    return !!(this.portals[0] && this.portals[1]);
  }

  linkedPortals() {
    return this.linked ? this.portals : [];
  }

  faceMaterial(solid, key) {
    return (solid.faces && solid.faces[key]) || solid.mat || 'dark';
  }

  /**
   * Collect collision boxes overlapping `region` for a body whose AABB is `bodyBox`.
   * If the body is touching/inside an open portal's hole, solids are cut by the hole volume.
   */
  gatherColliders(region, bodyBox, out = []) {
    const holes = [];
    for (const p of this.linkedPortals()) {
      if (overlaps(bodyBox, p.holeQuery, 0) || overlaps(region, p.holeQuery, 0)) holes.push(p.hole);
    }
    for (const s of this.solids) {
      if (!s.enabled || !overlaps(s, region, 0)) continue;
      if (holes.length === 0) { out.push(s); continue; }
      let pieces = [s];
      for (const h of holes) {
        if (!overlaps(s, h, 1e-4)) continue;
        const next = [];
        for (const piece of pieces) next.push(...subtractBox(piece, h));
        pieces = next;
      }
      for (const piece of pieces) if (overlaps(piece, region, 0)) out.push(piece);
    }
    return out;
  }

  // Closest solid hit along a ray (no portal handling).
  raycastSolids(origin, dir, maxDist, filter = null) {
    let best = null;
    for (const s of this.solids) {
      if (!s.enabled) continue;
      if (filter && !filter(s)) continue;
      const h = rayBox(origin, dir, s, maxDist);
      if (h && (!best || h.t < best.t)) best = { ...h, solid: s };
    }
    if (best) {
      best.point = origin.clone().addScaledVector(dir, best.t);
      best.normal = AXIS_VECTORS[best.axis].clone().multiplyScalar(best.sign);
      best.face = faceKey(best.axis, best.sign);
    }
    return best;
  }

  // Ray against open portal surfaces. Returns { t, portal } for the nearest front-facing hit.
  raycastPortals(origin, dir, maxDist, skip = null) {
    let best = null;
    for (const p of this.linkedPortals()) {
      if (p === skip) continue;
      const dn = dir.dot(p.normal);
      if (dn >= -1e-6) continue;
      const t = -p.signedDistance(origin) / dn;
      if (t < 0 || t > maxDist) continue;
      _p.copy(origin).addScaledVector(dir, t);
      if (!p.containsPlanePoint(_p, -0.05)) continue;
      if (!best || t < best.t) best = { t, portal: p };
    }
    return best;
  }

  /**
   * Ray that travels through open portals (up to `maxHops`).
   * Returns the final solid hit plus the chain of portals passed through.
   */
  raycastThroughPortals(origin, dir, maxDist = 300, maxHops = 3, skipPortal = null) {
    _o.copy(origin);
    _d.copy(dir).normalize();
    let remaining = maxDist;
    const passed = [];
    for (let hop = 0; hop <= maxHops; hop++) {
      const solidHit = this.raycastSolids(_o, _d, remaining);
      const portalHit = hop < maxHops ? this.raycastPortals(_o, _d, remaining, skipPortal) : null;
      if (portalHit && (!solidHit || portalHit.t <= solidHit.t + 0.02)) {
        const p = portalHit.portal;
        const hitPoint = _o.clone().addScaledVector(_d, portalHit.t);
        p.transformPoint(hitPoint, _o);
        p.transformDirection(_d, _d);
        _o.addScaledVector(_d, 0.002);
        remaining -= portalHit.t;
        passed.push(p);
        continue;
      }
      if (solidHit) solidHit.passed = passed;
      return solidHit;
    }
    return null;
  }

  // --- Portal placement -------------------------------------------------------------------

  // Is this point on a portalable surface with outward normal n at plane coordinate `plane`?
  surfacePointValid(p, n, axis, plane) {
    _p.copy(p).addScaledVector(n, -0.02);
    let backed = false;
    for (const s of this.solids) {
      if (!s.enabled || s.kind !== 'static') continue;
      if (!containsPoint(s, _p)) continue;
      const faceCoord = n.getComponent(axis) > 0 ? s.max[axis] : s.min[axis];
      if (Math.abs(faceCoord - plane) > 1e-3) return false; // inside something that isn't this surface
      const key = faceKey(axis, n.getComponent(axis));
      if (this.faceMaterial(s, key) !== 'white') return false;
      backed = true;
    }
    if (!backed) return false;
    _p.copy(p).addScaledVector(n, 0.02);
    for (const s of this.solids) {
      if (!s.enabled) continue;
      if (containsPoint(s, _p)) return false;
    }
    return true;
  }

  rectValid(center, n, up, right, axis, plane, hw, hh) {
    const q = new Vector3();
    const nx = 6, ny = 8;
    for (let i = 0; i <= nx; i++) {
      for (let j = 0; j <= ny; j++) {
        const x = (-1 + (2 * i) / nx) * (hw - 0.01);
        const y = (-1 + (2 * j) / ny) * (hh - 0.01);
        q.copy(center).addScaledVector(right, x).addScaledVector(up, y);
        if (!this.surfacePointValid(q, n, axis, plane)) return false;
      }
    }
    return true;
  }

  // How far the valid surface extends from `center` along `dir` (exact to ~1mm, sampled on parallel lines).
  extent(center, dir, side, sideHalf, n, axis, plane, limit, multi) {
    const q = new Vector3();
    const valid = (d, s) => {
      q.copy(center).addScaledVector(dir, d).addScaledVector(side, s);
      return this.surfacePointValid(q, n, axis, plane);
    };
    let minExt = limit;
    for (const s of multi ? [-sideHalf + 0.02, 0, sideHalf - 0.02] : [0]) {
      let ext = 0;
      let blockedAt = -1;
      for (let i = 1; i * 0.05 <= limit + 1e-9; i++) {
        const d = Math.min(i * 0.05, limit);
        if (!valid(d, s)) { blockedAt = d; break; }
        ext = d;
      }
      if (blockedAt < 0) ext = limit;
      else {
        const d = blockedAt;
        // Bisect the boundary between ext (valid) and d (invalid).
        let lo = ext, hi = d;
        for (let i = 0; i < 12; i++) {
          const mid = (lo + hi) / 2;
          if (valid(mid, s)) lo = mid; else hi = mid;
        }
        ext = lo;
      }
      minExt = Math.min(minExt, ext);
    }
    return minExt;
  }

  // Shift a valid portal rect so edges within `snap` of a surface boundary sit flush against it.
  snapToEdges(center, n, u, right, axis, plane, hw, hh, snap = 0.3) {
    const tryShift = (dir, half, side, sideHalf) => {
      const e = this.extent(center, dir, side, sideHalf, n, axis, plane, half + snap, true);
      if (e < half + snap - 1e-3 && e > half + 1e-4) {
        const shifted = center.clone().addScaledVector(dir, e - half);
        if (this.rectValid(shifted, n, u, right, axis, plane, hw, hh)) center.copy(shifted);
      }
    };
    const negU = u.clone().negate(), negR = right.clone().negate();
    tryShift(negU, hh, right, hw); // bottom edge first (walk-in portals on walls)
    tryShift(u, hh, right, hw);
    tryShift(negR, hw, u, hh);
    tryShift(right, hw, u, hh);
  }

  /**
   * Try to place portal `index` where the ray hits.
   * `viewUp` / `viewForward` are the shooter's gravity-up and look direction, used for orientation.
   */
  tryPlacePortal(index, origin, dir, viewUp, viewForward) {
    const hit = this.raycastThroughPortals(origin, dir, 300, 3, this.portals[index]);
    if (!hit) return { ok: false, reason: 'nothing hit' };
    // Orientation vectors follow the shot through any portals it passed.
    const up = viewUp.clone();
    const fwd = viewForward.clone();
    for (const p of hit.passed) { p.transformDirection(up, up); p.transformDirection(fwd, fwd); }

    if (hit.solid.kind !== 'static' || this.faceMaterial(hit.solid, hit.face) !== 'white') {
      return { ok: false, reason: 'surface', point: hit.point, normal: hit.normal };
    }
    const n = hit.normal;
    const axis = hit.axis;
    const plane = hit.point.getComponent(axis);

    // Portal "up": the shooter's up projected onto the surface; on floors/ceilings use look direction.
    // Floors and ceilings both point "up" along the look direction, so a floor + ceiling pair shot while
    // facing the same way keeps your horizontal heading when you fall through.
    let u = up.clone().addScaledVector(n, -up.dot(n));
    if (u.lengthSq() < 0.25) {
      u = fwd.clone().addScaledVector(n, -fwd.dot(n));
      if (u.lengthSq() < 1e-8) u = AXIS_VECTORS[(axis + 1) % 3].clone();
    }
    snapToAxis(u, u);
    const right = new Vector3().crossVectors(u, n);
    const hw = CFG.portal.width / 2, hh = CFG.portal.height / 2;

    const center = hit.point.clone();
    center.setComponent(axis, plane);
    let ok = false;
    for (let iter = 0; iter < 4; iter++) {
      if (this.rectValid(center, n, u, right, axis, plane, hw, hh) && !this.overlapsOther(index, center, n, u, right)) {
        ok = true;
        break;
      }
      // Nudge to fit: measure free surface in each direction from the center.
      const multi = iter > 0;
      const L = this.extent(center, right.clone().negate(), u, hh, n, axis, plane, hw + 0.1, multi);
      const R = this.extent(center, right, u, hh, n, axis, plane, hw + 0.1, multi);
      const D = this.extent(center, u.clone().negate(), right, hw, n, axis, plane, hh + 0.1, multi);
      const U = this.extent(center, u, right, hw, n, axis, plane, hh + 0.1, multi);
      if (L + R < 2 * hw - 0.02 && D + U < 2 * hh - 0.02 && iter > 1) break;
      if (L < hw) center.addScaledVector(right, hw - L);
      else if (R < hw) center.addScaledVector(right, -(hw - R));
      if (D < hh) center.addScaledVector(u, hh - D);
      else if (U < hh) center.addScaledVector(u, -(hh - U));
      // Push away from the other portal if overlapping on the same plane.
      this.pushFromOther(index, center, n, u, right);
    }
    if (!ok) return { ok: false, reason: 'fit', point: hit.point, normal: n };
    const before = center.clone();
    this.snapToEdges(center, n, u, right, axis, plane, hw, hh);
    if (this.overlapsOther(index, center, n, u, right)) center.copy(before);

    const portal = new Portal(index, center, n, u);
    this.portals[index] = portal;
    this.relink();
    return { ok: true, portal };
  }

  overlapsOther(index, center, n, u, right) {
    const other = this.portals[1 - index];
    if (!other) return false;
    if (other.normal.dot(n) < 0.99) return false;
    if (Math.abs(other.signedDistance(center)) > 0.01) return false;
    const r = this.rectExtentOverlap(other, center, u, right);
    return r !== null;
  }

  // Returns overlap info between the other portal rect and a candidate rect, or null.
  rectExtentOverlap(other, center, u, right) {
    const hw = CFG.portal.width / 2, hh = CFG.portal.height / 2;
    const ra = this.rectAABB(center, u, right, hw, hh);
    const rb = other.rectBox;
    const ov = [0, 1, 2].map((i) => Math.min(ra.max[i], rb.max[i]) - Math.max(ra.min[i], rb.min[i]));
    const axisN = Math.abs(other.normal.x) > 0.5 ? 0 : Math.abs(other.normal.y) > 0.5 ? 1 : 2;
    for (let i = 0; i < 3; i++) if (i !== axisN && ov[i] <= 0.02) return null;
    return { ra, rb, ov, axisN };
  }

  rectAABB(center, u, right, hw, hh) {
    const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    const q = new Vector3();
    for (const x of [-hw, hw]) for (const y of [-hh, hh]) {
      q.copy(center).addScaledVector(right, x).addScaledVector(u, y);
      for (let i = 0; i < 3; i++) {
        min[i] = Math.min(min[i], q.getComponent(i));
        max[i] = Math.max(max[i], q.getComponent(i));
      }
    }
    return { min, max };
  }

  pushFromOther(index, center, n, u, right) {
    const other = this.portals[1 - index];
    if (!other || other.normal.dot(n) < 0.99 || Math.abs(other.signedDistance(center)) > 0.01) return;
    const info = this.rectExtentOverlap(other, center, u, right);
    if (!info) return;
    // Move along the in-plane axis with the smallest overlap.
    let best = -1;
    for (let i = 0; i < 3; i++) if (i !== info.axisN && (best < 0 || info.ov[i] < info.ov[best])) best = i;
    const dirSign = center.getComponent(best) >= other.center.getComponent(best) ? 1 : -1;
    center.setComponent(best, center.getComponent(best) + dirSign * (info.ov[best] + 0.02));
  }

  relink() {
    const [a, b] = this.portals;
    if (a) a.link(b);
    if (b) b.link(a);
  }

  clearPortals() {
    this.portals = [null, null];
  }

  // Which open portal does segment p0->p1 pass through (front to back)?
  findCrossing(p0, p1) {
    for (const p of this.linkedPortals()) if (p.crossedBy(p0, p1)) return p;
    return null;
  }
}
