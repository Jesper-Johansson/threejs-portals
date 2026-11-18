import { Vector3 } from 'three';
import { overlaps, boxFromCenter, dominantAxis } from './aabb.js';

const SKIN = 1e-4;
const _r0 = new Vector3();
const _r1 = new Vector3();

/**
 * Move an axis-aligned body through the world with per-axis sweep resolution,
 * substepping by distance and teleporting when its reference point crosses an open portal.
 *
 * body: { center, half[3], vel, g, refPoint(out), teleport(portal), id }
 * getOthers(): extra AABBs (other bodies) to collide against.
 */
export function stepBody(world, body, dt, getOthers = null) {
  const result = { grounded: false, impact: 0, teleported: null, blocked: [false, false, false] };
  const speed = body.vel.length();
  const steps = Math.min(40, Math.max(1, Math.ceil((speed * dt) / 0.12)));
  const h = dt / steps;
  const colliders = [];

  for (let s = 0; s < steps; s++) {
    const bodyBox = boxFromCenter(body.center, body.half);
    const reach = body.vel.length() * h + 0.05;
    const region = {
      min: [bodyBox.min[0] - reach, bodyBox.min[1] - reach, bodyBox.min[2] - reach],
      max: [bodyBox.max[0] + reach, bodyBox.max[1] + reach, bodyBox.max[2] + reach],
    };
    colliders.length = 0;
    world.gatherColliders(region, bodyBox, colliders);
    if (getOthers) for (const o of getOthers()) if (overlaps(o, region, 0)) colliders.push(o);

    body.refPoint(_r0);
    const gAxis = dominantAxis(body.g);
    const gSign = Math.sign(body.g.getComponent(gAxis));

    for (let axis = 0; axis < 3; axis++) {
      const v = body.vel.getComponent(axis);
      const d = v * h;
      if (d === 0) continue;
      const prevMin = body.center.getComponent(axis) - body.half[axis];
      const prevMax = body.center.getComponent(axis) + body.half[axis];
      body.center.setComponent(axis, body.center.getComponent(axis) + d);
      let hit = false;
      const moved = boxFromCenter(body.center, body.half);
      for (const c of colliders) {
        if (!overlaps(moved, c)) continue;
        if (d > 0 && prevMax <= c.min[axis] + 1e-3) {
          body.center.setComponent(axis, c.min[axis] - body.half[axis] - SKIN);
          moved.min[axis] = c.min[axis] - 2 * body.half[axis] - SKIN;
          moved.max[axis] = c.min[axis] - SKIN;
          hit = true;
        } else if (d < 0 && prevMin >= c.max[axis] - 1e-3) {
          body.center.setComponent(axis, c.max[axis] + body.half[axis] + SKIN);
          moved.min[axis] = c.max[axis] + SKIN;
          moved.max[axis] = c.max[axis] + 2 * body.half[axis] + SKIN;
          hit = true;
        }
      }
      if (hit) {
        result.blocked[axis] = true;
        if (axis === gAxis && Math.sign(d) === gSign) {
          result.grounded = true;
          result.impact = Math.max(result.impact, Math.abs(v));
        }
        body.vel.setComponent(axis, 0);
      }
    }

    body.refPoint(_r1);
    const portal = world.findCrossing(_r0, _r1);
    if (portal) {
      body.teleport(portal);
      result.teleported = portal;
      depenetrate(world, body, getOthers);
    }
  }
  return result;
}

// Push a body out of anything it overlaps, along the axis of least penetration.
export function depenetrate(world, body, getOthers = null, iterations = 4) {
  for (let it = 0; it < iterations; it++) {
    const bodyBox = boxFromCenter(body.center, body.half);
    const cols = world.gatherColliders(bodyBox, bodyBox, []);
    if (getOthers) for (const o of getOthers()) cols.push(o);
    let moved = false;
    for (const c of cols) {
      const b = boxFromCenter(body.center, body.half);
      if (!overlaps(b, c, 1e-5)) continue;
      let bestAxis = -1, bestPush = Infinity;
      for (let i = 0; i < 3; i++) {
        const pushPos = c.max[i] - b.min[i]; // move +i
        const pushNeg = b.max[i] - c.min[i]; // move -i
        if (pushPos < Math.abs(bestPush)) { bestPush = pushPos; bestAxis = i; }
        if (pushNeg < Math.abs(bestPush)) { bestPush = -pushNeg; bestAxis = i; }
      }
      if (bestAxis >= 0 && Math.abs(bestPush) < 1.0) {
        const push = bestPush + Math.sign(bestPush) * SKIN;
        body.center.setComponent(bestAxis, body.center.getComponent(bestAxis) + push);
        moved = true;
      }
    }
    if (!moved) return;
  }
}

// Does a body-sized box at `center` with `half` overlap anything?
export function boxBlocked(world, center, half, getOthers = null) {
  const b = boxFromCenter(center, half);
  const cols = world.gatherColliders(b, b, []);
  if (getOthers) for (const o of getOthers()) cols.push(o);
  for (const c of cols) if (overlaps(b, c, 1e-4)) return true;
  return false;
}
