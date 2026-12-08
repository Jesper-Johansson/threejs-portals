import { Vector3 } from 'three';
import { CFG } from './config.js';
import { World } from './world.js';
import { Player, fallDamageFor } from './player.js';
import { Cube } from './cube.js';
import { overlaps, boxFromCenter, rayBox } from './aabb.js';

const v3 = (a) => new Vector3(a[0], a[1], a[2]);

/**
 * Render-independent game state + rules. main.js feeds it input and reads it for rendering.
 */
export class Game {
  constructor(level) {
    this.level = level;
    this.world = new World(level);
    this.player = new Player(this.world);
    this.cubes = level.cubes.map((c) => new Cube(this.world, v3(c.pos)));
    this.events = [];
    this.time = 0;
    this.state = 'play';
    this.deadTimer = 0;
    this.checkpoint = 0;
    this.held = null;
    this.lastImpact = 0;

    this.buttons = level.buttons.map((b) => {
      const n = v3(b.normal), c = v3(b.center);
      const axis = Math.abs(n.x) > 0.5 ? 0 : Math.abs(n.y) > 0.5 ? 1 : 2;
      const half = [b.size / 2, b.size / 2, b.size / 2];
      half[axis] = 0.06;
      const pad = boxFromCenter(c, half);
      const act = boxFromCenter(c.clone().addScaledVector(n, 0.3), half.map((h, i) => (i === axis ? 0.25 : h - 0.05)));
      const solid = this.world.addSolid({ ...pad, kind: 'button' });
      return { ...b, n, c, pad, act, solid, pressed: false, axis };
    });
    this.doors = level.doors.map((d) => {
      const solid = this.world.addSolid({ min: d.min.slice(), max: d.max.slice(), kind: 'door' });
      return { ...d, solid, open: 0 };
    });

    // World bounds for out-of-bounds safety.
    const bmin = [Infinity, Infinity, Infinity], bmax = [-Infinity, -Infinity, -Infinity];
    for (const b of level.boxes) for (let i = 0; i < 3; i++) {
      bmin[i] = Math.min(bmin[i], b.min[i]);
      bmax[i] = Math.max(bmax[i], b.max[i]);
    }
    this.bounds = { min: bmin.map((x) => x - 3), max: bmax.map((x) => x + 3) };

    this.player.onTeleport = (portal) => {
      this.emit('teleport', { who: 'player', portal });
      if (this.held) this.held.playerTeleported(portal);
    };
    for (const c of this.cubes) c.onTeleport = (portal) => this.emit('teleport', { who: 'cube', portal });

    this.respawn();
  }

  emit(type, data = {}) {
    this.events.push({ type, ...data });
  }

  get currentCheckpoint() {
    return this.level.checkpoints[this.checkpoint];
  }

  respawn() {
    const cp = this.currentCheckpoint;
    this.dropHeld();
    this.player.spawn(v3(cp.eye), v3(cp.look));
    this.state = 'play';
    this.emit('respawn');
  }

  warp(index) {
    if (index < 0 || index >= this.level.checkpoints.length) return;
    this.checkpoint = index;
    this.respawn();
  }

  dropHeld() {
    if (!this.held) return;
    this.held.held = false;
    this.held.link = null;
    if (this.held.vel.length() > 6) this.held.vel.setLength(6);
    this.held = null;
    this.emit('drop');
  }

  cubeBoxes(exclude = null) {
    return this.cubes.filter((c) => c !== exclude).map((c) => c.aabb());
  }

  playerBox() {
    return boxFromCenter(this.player.center, this.player.half);
  }

  shootPortal(index) {
    const p = this.player;
    const eye = p.eye(new Vector3());
    const fwd = p.forward(new Vector3());
    const up = new Vector3().copy(p.g).negate();
    const before = this.world.linkedPortals().slice();
    const res = this.world.tryPlacePortal(index, eye, fwd, up, fwd);
    if (res.ok) this.evictFromClosedHoles(before);
    this.emit(res.ok ? 'portal' : 'portalFail', { index, ...res });
    return res;
  }

  clearPortals() {
    const before = this.world.linkedPortals().slice();
    this.world.clearPortals();
    this.evictFromClosedHoles(before);
  }

  // If a portal hole closes while something is inside it, push that thing back out in front of the surface.
  evictFromClosedHoles(before) {
    const open = this.world.linkedPortals();
    for (const portal of before) {
      if (open.includes(portal)) continue;
      const bodies = [this.player, ...this.cubes];
      for (const b of bodies) {
        const box = boxFromCenter(b.center, b.half);
        if (!overlaps(box, portal.hole, 1e-4)) continue;
        const n = portal.normal;
        const axis = Math.abs(n.x) > 0.5 ? 0 : Math.abs(n.y) > 0.5 ? 1 : 2;
        const sign = Math.sign(n.getComponent(axis));
        const plane = portal.center.getComponent(axis);
        const behind = sign > 0 ? plane - box.min[axis] : box.max[axis] - plane;
        if (behind > 0) b.center.setComponent(axis, b.center.getComponent(axis) + sign * (behind + 0.01));
        if (b.vel.dot(n) < 0) b.vel.addScaledVector(n, -b.vel.dot(n));
        if (b === this.player) this.player.fixStuck(() => this.cubeBoxes(this.held));
      }
    }
  }

  tryPickup() {
    const p = this.player;
    const eye = p.eye(new Vector3());
    const fwd = p.forward(new Vector3());
    let best = null;
    for (const c of this.cubes) {
      const h = rayBox(eye, fwd, c.aabb(), CFG.cube.pickDistance);
      if (h && (!best || h.t < best.t)) best = { t: h.t, cube: c };
    }
    if (!best) return false;
    const wall = this.world.raycastSolids(eye, fwd, best.t);
    if (wall && wall.t < best.t - 0.01) return false;
    this.held = best.cube;
    this.held.held = true;
    this.held.link = null;
    this.emit('pickup');
    return true;
  }

  holdTarget() {
    const p = this.player;
    return p.eye(new Vector3()).addScaledVector(p.forward(new Vector3()), CFG.cube.holdDistance);
  }

  /**
   * input: { lookDX, lookDY, moveX, moveY, jumpPressed, crouch, fire: [bool,bool], usePressed }
   */
  update(dt, input) {
    // Physics is tuned for small steps; never let a hitch (or a bad caller) simulate a huge jump.
    dt = Math.min(Math.max(dt || 0, 0), 1 / 20);
    this.time += dt;
    const p = this.player;

    if (this.state === 'dead') {
      this.deadTimer -= dt;
      if (this.deadTimer <= 0) this.respawn();
      return;
    }

    p.look(input.lookDX || 0, input.lookDY || 0);
    if (input.fire) {
      if (input.fire[0]) this.shootPortal(0);
      if (input.fire[1]) this.shootPortal(1);
    }
    if (input.usePressed) {
      if (this.held) this.dropHeld();
      else if (!this.tryPickup()) this.emit('useFail');
    }

    // Player
    const res = p.update(dt, input, () => this.cubeBoxes(this.held));
    if (res.impact > 0) {
      const dmg = fallDamageFor(res.impact);
      this.lastImpact = res.impact;
      if (dmg > 0) {
        p.damage(dmg);
        this.emit('damage', { amount: dmg, impact: res.impact });
      } else if (res.impact > 7) {
        this.emit('land', { impact: res.impact });
      }
    }

    // Cubes
    const holdTarget = this.held ? this.holdTarget() : null;
    for (const c of this.cubes) {
      const others = () => {
        const list = this.cubeBoxes(c);
        if (!c.held) list.push(this.playerBox());
        return list;
      };
      c.update(dt, others, c.held ? holdTarget : null);
      if (c.held && c.holdError(holdTarget) > CFG.cube.maxHoldDistance) this.dropHeld();
    }

    // Buttons & doors
    for (const b of this.buttons) {
      let pressed = overlaps(this.playerBox(), b.act, 0);
      for (const c of this.cubes) if (overlaps(c.aabb(), b.act, 0)) pressed = true;
      if (pressed !== b.pressed) this.emit(pressed ? 'buttonDown' : 'buttonUp', { id: b.id });
      b.pressed = pressed;
    }
    for (const d of this.doors) {
      const want = d.buttons.every((id) => this.buttons.find((b) => b.id === id).pressed);
      const prev = d.open;
      let target = want ? 1 : 0;
      // Don't close on something.
      if (!want && d.open > 0) {
        const doorBox = { min: d.min, max: d.max };
        if (overlaps(this.playerBox(), doorBox) || this.cubes.some((c) => overlaps(c.aabb(), doorBox))) target = d.open;
      }
      d.open += Math.sign(target - d.open) * Math.min(Math.abs(target - d.open), dt * 2.2);
      d.solid.enabled = d.open < 0.6;
      if (prev < 0.6 && d.open >= 0.6) this.emit('doorOpen', { id: d.id });
      if (prev >= 0.6 && d.open < 0.6) this.emit('doorClose', { id: d.id });
    }

    // Triggers
    const pb = this.playerBox();
    const cps = this.level.checkpoints;
    for (let i = cps.length - 1; i > this.checkpoint; i--) {
      if (overlaps(pb, cps[i].trigger, 0)) {
        this.checkpoint = i;
        this.emit('checkpoint', { index: i });
        break;
      }
    }
    for (const k of this.level.killVolumes) {
      if (overlaps(pb, k, 0)) p.damage(1000);
      for (const c of this.cubes) if (overlaps(c.aabb(), k, 0)) { if (c.held) this.dropHeld(); c.respawn(); this.emit('cubeLost'); }
    }
    const inBounds = (pos) => [0, 1, 2].every((i) => pos.getComponent(i) > this.bounds.min[i] && pos.getComponent(i) < this.bounds.max[i]);
    if (!inBounds(p.center)) p.damage(1000);
    for (const c of this.cubes) if (!inBounds(c.center)) { if (c.held) this.dropHeld(); c.respawn(); }

    if (this.state === 'play' && overlaps(pb, this.level.exit, 0)) {
      this.state = 'won';
      this.emit('win');
    }

    if (p.dead) {
      this.dropHeld();
      this.state = 'dead';
      this.deadTimer = 1.6;
      this.emit('death');
    }
  }
}
