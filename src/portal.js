import { Vector3, Matrix4, Quaternion } from 'three';
import { CFG } from './config.js';

const _v = new Vector3();
const _flip = new Matrix4().makeRotationY(Math.PI);

/**
 * A portal is an axis-aligned rectangle on a surface.
 * Local frame: x = right, y = up, z = normal (pointing out of the surface).
 */
export class Portal {
  constructor(index, center, normal, up) {
    this.index = index;
    this.center = center.clone();
    this.normal = normal.clone();
    this.up = up.clone();
    this.right = new Vector3().crossVectors(this.up, this.normal);
    this.halfW = CFG.portal.width / 2;
    this.halfH = CFG.portal.height / 2;
    this.partner = null;
    this.openTime = 0; // for the opening animation

    this.matrix = new Matrix4().makeBasis(this.right, this.up, this.normal).setPosition(this.center);
    this.matrixInverse = this.matrix.clone().invert();
    this.quaternion = new Quaternion().setFromRotationMatrix(this.matrix);

    // Transform taking world space in front of this portal to world space in front of the partner.
    this.toPartner = new Matrix4();
    this.toPartnerQuat = new Quaternion();

    // Collision "hole": the rectangle extruded behind the surface.
    const D = CFG.portal.depth;
    this.hole = this.localBox(-this.halfW, this.halfW, -this.halfH, this.halfH, -D, 0);
    // Query region: hole plus a margin in front, used to decide if a body is "using" the portal.
    this.holeQuery = this.localBox(-this.halfW, this.halfW, -this.halfH, this.halfH, -D, 0.35);
    // Flat bounds of the rectangle (slightly thick), for visibility tests.
    this.rectBox = this.localBox(-this.halfW, this.halfW, -this.halfH, this.halfH, -0.05, 0.05);
  }

  localBox(x0, x1, y0, y1, z0, z1) {
    const min = [Infinity, Infinity, Infinity];
    const max = [-Infinity, -Infinity, -Infinity];
    for (const x of [x0, x1]) for (const y of [y0, y1]) for (const z of [z0, z1]) {
      _v.set(x, y, z).applyMatrix4(this.matrix);
      for (let i = 0; i < 3; i++) {
        const c = _v.getComponent(i);
        if (c < min[i]) min[i] = c;
        if (c > max[i]) max[i] = c;
      }
    }
    return { min, max };
  }

  link(partner) {
    this.partner = partner;
    if (!partner) return;
    // T = M_partner * RotY(180) * M_this^-1
    this.toPartner.copy(partner.matrix).multiply(_flip).multiply(this.matrixInverse);
    this.toPartnerQuat.setFromRotationMatrix(this.toPartner);
  }

  signedDistance(p) {
    return _v.subVectors(p, this.center).dot(this.normal);
  }

  // Local in-plane coordinates of a world point.
  planeCoords(p) {
    _v.subVectors(p, this.center);
    return { x: _v.dot(this.right), y: _v.dot(this.up) };
  }

  containsPlanePoint(p, margin = 0) {
    const c = this.planeCoords(p);
    return Math.abs(c.x) <= this.halfW + margin && Math.abs(c.y) <= this.halfH + margin;
  }

  // Does segment p0->p1 pass through this portal front-to-back?
  crossedBy(p0, p1) {
    const s0 = this.signedDistance(p0);
    const s1 = this.signedDistance(p1);
    if (!(s0 >= 0 && s1 < 0)) return false;
    const t = s0 / (s0 - s1);
    const hit = new Vector3().lerpVectors(p0, p1, t);
    return this.containsPlanePoint(hit, 0.02);
  }

  transformPoint(p, out = new Vector3()) {
    return out.copy(p).applyMatrix4(this.toPartner);
  }

  transformDirection(d, out = new Vector3()) {
    return out.copy(d).applyQuaternion(this.toPartnerQuat);
  }
}
