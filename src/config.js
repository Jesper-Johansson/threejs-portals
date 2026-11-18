// All tunables in one place. Units: meters, seconds.
export const CFG = {
  gravity: 15,
  terminalVelocity: 38,

  player: {
    width: 0.6,
    height: 1.8,
    crouchHeight: 1.0,
    eyeFromTop: 0.3,       // eye sits this far below the top of the hull
    walkSpeed: 5.2,
    crouchSpeed: 2.4,
    groundAccel: 55,
    airAccel: 14,
    airSpeed: 4.0,         // max speed you can add with air control
    jumpSpeed: 5.8,
    coyoteTime: 0.1,
    jumpBuffer: 0.15,
  },

  // Fall damage is based on impact speed along your *current* gravity.
  // For reference with g=15: 6m fall ~ 13.4 m/s, 10m ~ 17.3 m/s, 16m ~ 21.9 m/s
  fallDamage: {
    safeSpeed: 14.0,
    lethalSpeed: 24.0,
  },

  health: { max: 100, regenDelay: 2.5, regenRate: 22 },

  portal: {
    width: 1.4,
    height: 2.4,
    depth: 2.6,            // how deep the "hole" behind a portal goes for collision purposes
    cornerRadius: 0.45,
  },

  cube: { size: 0.8, holdDistance: 1.7, maxHoldDistance: 3.0, pickDistance: 2.6 },

  look: {
    sensitivity: 0.0022,
    maxPitchDeg: 88.5,
    // Re-orientation speed after a gravity change: rad/s = min + rate * remainingAngle
    upAlignMin: 2.2,
    upAlignRate: 7.0,
  },

  render: {
    recursion: 3,          // portal-in-portal depth
    fov: 80,
    near: 0.03,
    far: 400,
  },
};
