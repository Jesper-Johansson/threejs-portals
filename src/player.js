import { Vector3, Quaternion, Matrix4 } from 'three';
import { CFG } from './config.js';
import { dominantAxis } from './aabb.js';
import { stepBody, depenetrate, boxBlocked } from './body.js';

const _q = new Quaternion();
const _v = new Vector3();
const _m = new Matrix4();
const P = CFG.player;
const MAX_ELEV = (CFG.look.maxPitchDeg * Math.PI) / 180;

/**
 * First-person player. The canonical position is the *eye*; the collision hull is rebuilt from the eye
 * whenever gravity changes, so a gravity flip pivots the body around your head and the camera never jumps.
 *
 * Orientation is a free camera quaternion plus a smoothed "up" vector. After a gravity change, `upSmooth`
 * rotates toward the new up and the camera is rolled to stay level with it, preserving where you look.
 */
export class Player {
  constructor(world) {
    this.world = world;
    this.center = new Vector3();
    this.half = [P.width / 2, P.height / 2, P.width / 2];
    this.vel = new Vector3();
    this.g = new Vector3(0, -1, 0);
    this.crouched = false;
    this.camQuat = new Quaternion();
    this.upSmooth = new Vector3(0, 1, 0);
    this.eyeLag = 0;          // visual smoothing for crouch transitions
    this.grounded = false;
    this.groundTimer = 0;     // time since last grounded (coyote time)
    this.jumpBuffer = 0;
    this.health = CFG.health.max;
    this.sinceDamage = 99;
    this.dead = false;
    this.id = 'player';
    this.onTeleport = null;   // callback(portal)
    this.landShake = 0;
  }

  get height() {
    return this.crouched ? P.crouchHeight : P.height;
  }

  get up() {
    return _v.copy(this.g).negate();
  }

  // Offset from hull center to eye along up.
  eyeOffset() {
    return this.height / 2 - P.eyeFromTop;
  }

  refPoint(out) {
    return out.copy(this.center).addScaledVector(this.g, -this.eyeOffset());
  }

  eye(out = new Vector3()) {
    return this.refPoint(out);
  }

  // Camera position, including crouch smoothing.
  cameraPosition(out = new Vector3()) {
    this.eye(out);
    return out.addScaledVector(this.upSmooth, this.eyeLag);
  }

  forward(out = new Vector3()) {
    return out.set(0, 0, -1).applyQuaternion(this.camQuat);
  }

  cameraUp(out = new Vector3()) {
    return out.set(0, 1, 0).applyQuaternion(this.camQuat);
  }

  updateHalf() {
    const a = dominantAxis(this.g);
    this.half = [P.width / 2, P.width / 2, P.width / 2];
    this.half[a] = this.height / 2;
  }

  // Place eye at `eye`, set gravity, reset orientation to look along `lookDir`.
  spawn(eye, lookDir, gravity = new Vector3(0, -1, 0)) {
    this.g.copy(gravity);
    this.crouched = false;
    this.updateHalf();
    this.center.copy(eye).addScaledVector(this.g, this.eyeOffset());
    this.vel.set(0, 0, 0);
    this.upSmooth.copy(this.g).negate();
    _m.lookAt(new Vector3(), lookDir, this.upSmooth);
    this.camQuat.setFromRotationMatrix(_m);
    this.health = CFG.health.max;
    this.dead = false;
    this.eyeLag = 0;
  }

  setEye(eye) {
    this.center.copy(eye).addScaledVector(this.g, this.eyeOffset());
  }

  teleport(portal) {
    const eye = this.eye(new Vector3());
    portal.transformPoint(eye, eye);
    portal.transformDirection(this.vel, this.vel);
    portal.transformDirection(this.upSmooth, this.upSmooth);
    this.camQuat.premultiply(portal.toPartnerQuat);
    // The exit portal's facing direction becomes the new "down".
    this.g.copy(portal.partner.normal);
    this.updateHalf();
    this.setEye(eye);
    if (this.onTeleport) this.onTeleport(portal);
  }

  look(dx, dy) {
    const s = CFG.look.sensitivity;
    if (dx) {
      _q.setFromAxisAngle(this.upSmooth, -dx * s);
      this.camQuat.premultiply(_q);
    }
    if (dy) {
      const right = _v.set(1, 0, 0).applyQuaternion(this.camQuat);
      _q.setFromAxisAngle(right, -dy * s);
      this.camQuat.premultiply(_q);
    }
    this.camQuat.normalize();
  }

  // Rotate upSmooth toward the gravity-up, clamp pitch, keep the camera level (roll-free) w.r.t. upSmooth.
  updateOrientation(dt) {
    const target = new Vector3().copy(this.g).negate();
    const U = this.upSmooth;
    const dot = Math.min(1, Math.max(-1, U.dot(target)));
    const angle = Math.acos(dot);
    if (angle > 1e-4) {
      const step = Math.min(angle, dt * (CFG.look.upAlignMin + CFG.look.upAlignRate * angle));
      const axis = new Vector3().crossVectors(U, target);
      if (axis.lengthSq() < 1e-8) {
        // Opposite: roll around the view direction.
        const f = this.forward(new Vector3());
        axis.copy(f).addScaledVector(U, -f.dot(U));
        if (axis.lengthSq() < 1e-8) axis.set(1, 0, 0).applyQuaternion(this.camQuat);
      }
      axis.normalize();
      U.applyAxisAngle(axis, step).normalize();
    }

    // Pitch clamp relative to U.
    const F = this.forward(new Vector3());
    const elev = Math.asin(Math.min(1, Math.max(-1, F.dot(U))));
    if (Math.abs(elev) > MAX_ELEV) {
      const axis = new Vector3().crossVectors(F, U);
      if (axis.lengthSq() < 1e-10) axis.set(1, 0, 0).applyQuaternion(this.camQuat);
      axis.normalize();
      const corr = elev > 0 ? -(elev - MAX_ELEV) : -elev - MAX_ELEV;
      _q.setFromAxisAngle(axis, corr);
      this.camQuat.premultiply(_q);
      F.applyQuaternion(_q);
    }

    // Level the camera: right vector perpendicular to U.
    const right = new Vector3().crossVectors(F, U);
    if (right.lengthSq() > 1e-8) {
      right.normalize();
      const up = new Vector3().crossVectors(right, F).normalize();
      const back = F.clone().negate();
      _m.makeBasis(right, up, back);
      this.camQuat.setFromRotationMatrix(_m);
    }
  }

  // Movement basis on the plane perpendicular to gravity.
  moveBasis() {
    const T = new Vector3().copy(this.g).negate();
    const F = this.forward(new Vector3());
    const Cu = this.cameraUp(new Vector3());
    const fwd = F.clone().addScaledVector(Cu, -F.dot(T));
    fwd.addScaledVector(T, -fwd.dot(T));
    if (fwd.lengthSq() < 1e-6) fwd.copy(Cu).addScaledVector(T, -Cu.dot(T));
    fwd.normalize();
    const right = new Vector3().crossVectors(fwd, T).normalize();
    return { fwd, right, T };
  }

  tryCrouch(want, getOthers) {
    if (want === this.crouched) return;
    const delta = (P.height - P.crouchHeight) / 2;
    const up = new Vector3().copy(this.g).negate();
    if (want) {
      this.crouched = true;
      this.updateHalf();
      if (this.grounded) {
        this.center.addScaledVector(up, -delta); // feet stay planted, head drops
        this.eyeLag += P.height - P.crouchHeight;
      } else {
        this.center.addScaledVector(up, delta); // tuck legs, head stays
      }
      return;
    }
    // Stand up if there's room.
    const tryCenter = (dir) => {
      const c = this.center.clone().addScaledVector(up, dir * delta);
      const half = [P.width / 2, P.width / 2, P.width / 2];
      half[dominantAxis(this.g)] = P.height / 2;
      return boxBlocked(this.world, c, half, getOthers) ? null : c;
    };
    const order = this.grounded ? [1, -1] : [-1, 1];
    for (const dir of order) {
      const c = tryCenter(dir);
      if (c) {
        const eyeBefore = this.eye(new Vector3());
        this.crouched = false;
        this.center.copy(c);
        this.updateHalf();
        const eyeAfter = this.eye(new Vector3());
        this.eyeLag -= eyeAfter.sub(eyeBefore).dot(up);
        return;
      }
    }
  }

  /**
   * input: { moveX, moveY, jumpPressed, crouch }
   * getOthers: () => AABBs of other bodies to collide with
   * Returns { impact, teleported }
   */
  update(dt, input, getOthers) {
    if (this.dead) return { impact: 0 };
    this.updateOrientation(dt);
    this.tryCrouch(!!input.crouch, getOthers);

    const { fwd, right, T } = this.moveBasis();
    const wish = new Vector3()
      .addScaledVector(fwd, input.moveY || 0)
      .addScaledVector(right, input.moveX || 0);
    if (wish.lengthSq() > 1) wish.normalize();

    const vg = this.vel.dot(T);
    const vLat = this.vel.clone().addScaledVector(T, -vg);
    const speed = this.crouched ? P.crouchSpeed : P.walkSpeed;

    if (this.grounded) {
      const target = wish.clone().multiplyScalar(speed);
      const diff = target.sub(vLat);
      const maxStep = P.groundAccel * dt;
      if (diff.length() > maxStep) diff.setLength(maxStep);
      vLat.add(diff);
    } else if (wish.lengthSq() > 0) {
      const dir = wish.clone().normalize();
      const cur = vLat.dot(dir);
      const add = P.airSpeed * wish.length() - cur;
      if (add > 0) vLat.addScaledVector(dir, Math.min(add, P.airAccel * dt));
    }
    let newVg = vg;

    if (input.jumpPressed) this.jumpBuffer = P.jumpBuffer;
    else this.jumpBuffer = Math.max(0, this.jumpBuffer - dt);
    if (this.jumpBuffer > 0 && this.groundTimer < P.coyoteTime && !this.crouched) {
      newVg = P.jumpSpeed;
      this.jumpBuffer = 0;
      this.groundTimer = 1;
      this.grounded = false;
    }

    this.vel.copy(vLat).addScaledVector(T, newVg);
    // Gravity + terminal velocity along gravity.
    this.vel.addScaledVector(this.g, CFG.gravity * dt);
    const along = this.vel.dot(this.g);
    if (along > CFG.terminalVelocity) this.vel.addScaledVector(this.g, CFG.terminalVelocity - along);

    const res = stepBody(this.world, this, dt, getOthers);
    this.grounded = res.grounded;
    this.groundTimer = res.grounded ? 0 : this.groundTimer + dt;

    // Crouch lag decays.
    this.eyeLag *= Math.exp(-14 * dt);
    if (Math.abs(this.eyeLag) < 1e-3) this.eyeLag = 0;
    this.landShake *= Math.exp(-8 * dt);
    if (res.impact > 6) this.landShake = Math.min(0.25, (res.impact - 6) * 0.015);

    this.sinceDamage += dt;
    if (this.sinceDamage > CFG.health.regenDelay) {
      this.health = Math.min(CFG.health.max, this.health + CFG.health.regenRate * dt);
    }
    return res;
  }

  damage(amount) {
    if (this.dead) return;
    this.health -= amount;
    this.sinceDamage = 0;
    if (this.health <= 0) {
      this.health = 0;
      this.dead = true;
    }
  }

  fixStuck(getOthers) {
    depenetrate(this.world, this, getOthers);
  }
}

export function fallDamageFor(impact) {
  const { safeSpeed, lethalSpeed } = CFG.fallDamage;
  if (impact <= safeSpeed) return 0;
  return ((impact - safeSpeed) / (lethalSpeed - safeSpeed)) * CFG.health.max;
}
