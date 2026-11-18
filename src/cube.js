import { Vector3, Quaternion, Matrix4 } from 'three';
import { CFG } from './config.js';
import { stepBody } from './body.js';

const _q = new Quaternion();
const _up = new Vector3();

let nextId = 1;

export class Cube {
  constructor(world, position, gravity = new Vector3(0, -1, 0)) {
    this.world = world;
    this.id = 'cube' + nextId++;
    const h = CFG.cube.size / 2;
    this.half = [h, h, h];
    this.center = position.clone();
    this.spawnPos = position.clone();
    this.vel = new Vector3();
    this.g = gravity.clone();
    this.spawnG = gravity.clone();
    this.quat = new Quaternion(); // visual orientation; top face (+Y) aligns with -g over time
    this.held = false;
    // Maps player-space points into this cube's space while held across a portal.
    this.link = null;
    this.onTeleport = null;
    this.grounded = false;
  }

  refPoint(out) {
    return out.copy(this.center);
  }

  aabb() {
    const h = this.half[0];
    const c = this.center;
    return { min: [c.x - h, c.y - h, c.z - h], max: [c.x + h, c.y + h, c.z + h], cube: this };
  }

  teleport(portal) {
    portal.transformPoint(this.center, this.center);
    portal.transformDirection(this.vel, this.vel);
    this.quat.premultiply(portal.toPartnerQuat);
    this.g.copy(portal.partner.normal);
    if (this.held) {
      const T = portal.toPartner;
      this.link = this.link ? T.clone().multiply(this.link) : T.clone();
    }
    if (this.onTeleport) this.onTeleport(portal);
  }

  respawn() {
    this.center.copy(this.spawnPos);
    this.vel.set(0, 0, 0);
    this.g.copy(this.spawnG);
    this.quat.identity();
    this.held = false;
    this.link = null;
  }

  update(dt, getOthers, holdTarget = null) {
    if (this.held && holdTarget) {
      const target = holdTarget.clone();
      if (this.link) target.applyMatrix4(this.link);
      const delta = target.sub(this.center);
      this.vel.copy(delta).multiplyScalar(16);
      if (this.vel.length() > 16) this.vel.setLength(16);
    } else {
      this.vel.addScaledVector(this.g, CFG.gravity * dt);
      const along = this.vel.dot(this.g);
      if (along > CFG.terminalVelocity) this.vel.addScaledVector(this.g, CFG.terminalVelocity - along);
    }
    const res = stepBody(this.world, this, dt, getOthers);
    this.grounded = res.grounded;
    if (res.grounded && !this.held) {
      // Ground friction on the plane perpendicular to gravity.
      const vg = this.vel.dot(this.g);
      const lat = this.vel.clone().addScaledVector(this.g, -vg);
      lat.multiplyScalar(Math.exp(-9 * dt));
      this.vel.copy(lat).addScaledVector(this.g, vg);
    }

    // Visual: rotate so the cube's top faces away from its gravity.
    const curUp = _up.set(0, 1, 0).applyQuaternion(this.quat);
    const target = this.g.clone().negate();
    const angle = Math.acos(Math.min(1, Math.max(-1, curUp.dot(target))));
    if (angle > 1e-3) {
      const axis = new Vector3().crossVectors(curUp, target);
      if (axis.lengthSq() < 1e-8) axis.set(1, 0, 0).applyQuaternion(this.quat);
      axis.normalize();
      _q.setFromAxisAngle(axis, Math.min(angle, dt * (2 + 8 * angle)));
      this.quat.premultiply(_q).normalize();
    }
    return res;
  }

  // How far the hold target is from the cube (in cube space).
  holdError(holdTarget) {
    const t = holdTarget.clone();
    if (this.link) t.applyMatrix4(this.link);
    return t.distanceTo(this.center);
  }

  // Called when the player (holding this cube) teleports through `portal`.
  playerTeleported(portal) {
    const inv = new Matrix4().copy(portal.toPartner).invert();
    this.link = this.link ? this.link.clone().multiply(inv) : inv;
    if (isIdentity(this.link)) this.link = null;
  }
}

function isIdentity(m) {
  const e = m.elements;
  const id = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  for (let i = 0; i < 16; i++) if (Math.abs(e[i] - id[i]) > 1e-4) return false;
  return true;
}
