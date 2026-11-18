// Test chamber layout. Everything is axis-aligned boxes.
// mat: 'dark' (not portalable) or 'white' (portalable). `faces` overrides per face: px nx py ny pz nz.

function B(x0, y0, z0, x1, y1, z1, mat = 'dark', faces = {}) {
  return {
    min: [Math.min(x0, x1), Math.min(y0, y1), Math.min(z0, z1)],
    max: [Math.max(x0, x1), Math.max(y0, y1), Math.max(z0, z1)],
    mat,
    faces,
  };
}

function V(min, max) {
  return { min, max };
}

export function buildLevel() {
  const boxes = [];
  const add = (...b) => boxes.push(...b);

  // ── Chamber 1: "Sideways" ─────────────────────────────────────────────
  // Interior x[-6,6] y[0,7] z[0,12]
  add(
    B(-6, -1, 0, 6, 0, 12, 'dark', { py: 'white' }),          // floor
    B(-7, 7, -1, 7, 8, 13, 'dark', { ny: 'white' }),          // ceiling
    B(-7, -1, -1, -6, 2, 13),                                  // west wall, lower band
    B(-7, 2, -1, -6, 7, 13, 'dark', { px: 'white' }),         // west wall, upper
    B(6, -1, -1, 7, 2, 13),                                    // east wall, lower band
    B(6, 2, -1, 7, 7, 13, 'dark', { nx: 'white' }),           // east wall, upper
    B(-6, -1, -1, 6, 2, 0),                                    // south wall, lower
    B(-6, 2, -1, 6, 7, 0, 'dark', { pz: 'white' }),           // south wall, upper
    B(-6, -1, 12, -1.5, 7, 13),                                // north wall with doorway
    B(1.5, -1, 12, 6, 7, 13),
    B(-1.5, 3, 12, 1.5, 7, 13),
    B(-1.5, -1, 12, 1.5, 0, 13),
    // A low platform to stand on and look around from
    B(-6, 0, 0, -3.5, 1.0, 3.0),
  );

  // ── Chamber 2: "The Gap" ──────────────────────────────────────────────
  // Corridor x[-3.5,3.5] y[0,6] z[13,35]; bottomless pit z[17,29]
  add(
    B(-3.5, -1, 13, 3.5, 0, 17, 'dark', { py: 'white' }),     // entrance floor
    B(-3.5, -14, 13, 3.5, -1, 17),                            // pit south face
    B(-3.5, -15, 17, 3.5, -14, 29),                           // pit bottom
    B(-3.5, -14, 29, 3.5, 0, 35),                             // far landing
    B(-4.5, 6, 13, 4.5, 7, 29),                               // ceiling over pit
    B(-4.5, 6, 29, 4.5, 7, 35, 'dark', { ny: 'white' }),      // ceiling over far landing
    B(-4.5, -1, 13, -3.5, 6, 17, 'dark', { px: 'white' }),    // west wall at entrance
    B(-4.5, -15, 13, -3.5, -1, 17),
    B(-4.5, -15, 17, -3.5, 6, 35),                            // west wall along pit + far side
    B(3.5, -15, 13, 4.5, 6, 29),                              // east wall along entrance + pit
    B(3.5, -1, 29, 4.5, 6, 35, 'dark', { nx: 'white' }),      // east wall at far landing
    B(3.5, -15, 29, 4.5, -1, 35),
  );

  // Wall between chamber 2 and 3, doorway x[-1.5,1.5] y[0,3]
  add(
    B(-6, -1, 35, -1.5, 11, 36),
    B(1.5, -1, 35, 6, 11, 36),
    B(-1.5, 3, 35, 1.5, 11, 36),
    B(-1.5, -1, 35, 1.5, 0, 36),
  );

  // ── Chamber 3: "Upfall" ───────────────────────────────────────────────
  // Interior x[-5,5] y[0,10] z[36,46]; exit shaft in the ceiling at x[-1.5,1.5] z[42,45]
  add(
    B(-5, -1, 36, 5, 0, 41, 'dark', { py: 'white' }),         // floor, portalable half
    B(-5, -1, 41, 5, 0, 46),                                  // floor, dark half
    B(-6, 10, 36, 6, 11, 42),                                 // ceiling around the hole
    B(-6, 10, 45, 6, 11, 47),
    B(-6, 10, 42, -1.5, 11, 45),
    B(1.5, 10, 42, 6, 11, 45),
    B(-2.5, 11, 41, 2.5, 13.5, 42),                           // exit shaft
    B(-2.5, 11, 45, 2.5, 13.5, 46),
    B(-2.5, 11, 42, -1.5, 13.5, 45),
    B(1.5, 11, 42, 2.5, 13.5, 45),
    B(-2.5, 13.5, 41, 2.5, 14.5, 46),
    B(-6, -1, 36, -5, 10, 46),                                // west wall
    B(5, -1, 36, 6, 10, 46),                                  // east wall
    B(-6, -1, 46, 6, 10, 47),                                 // north wall
  );

  // Emissive strips (visual only).
  const lights = [
    V([-6, 1.86, 0.2], [-5.97, 1.96, 11.8]),
    V([5.97, 1.86, 0.2], [6, 1.96, 11.8]),
    V([-5.8, 1.86, -0.0], [5.8, 1.96, 0.03]),
    V([-0.25, 5.97, 14], [0.25, 6, 28.5]),
    V([-3.5, 5.97, 13.2], [-3.2, 6, 28.5]),
    V([3.2, 5.97, 13.2], [3.5, 6, 28.5]),
    V([-4.0, 9.97, 37], [-3.4, 10, 45]),
    V([3.4, 9.97, 37], [4.0, 10, 45]),
    V([-1.5, 13.47, 42.2], [1.5, 13.5, 44.8]),
  ];

  const pointLights = [
    { pos: [0, 5.5, 6], color: 0xfff4e8, intensity: 40, distance: 22 },
    { pos: [0, 5, 15.5], color: 0xe8f0ff, intensity: 25, distance: 16 },
    { pos: [0, 4, 23], color: 0xbfffd8, intensity: 14, distance: 18 },
    { pos: [0, 5, 32], color: 0xe8f0ff, intensity: 25, distance: 16 },
    { pos: [0, 8, 41], color: 0xfff4e8, intensity: 40, distance: 20 },
    { pos: [0, 12.5, 43.5], color: 0xffe2a8, intensity: 12, distance: 8 },
  ];

  return {
    boxes,
    lights,
    pointLights,
    buttons: [
      // Wall button on chamber 1's east wall. Pad faces -X.
      { id: 'b1', center: [5.94, 3.6, 8], normal: [-1, 0, 0], size: 1.6 },
    ],
    doors: [
      { id: 'd1', min: [-1.5, 0, 12.3], max: [1.5, 3, 12.7], buttons: ['b1'] },
    ],
    cubes: [{ pos: [-3, 0.41, 7] }],
    killVolumes: [V([-3.5, -15, 17], [3.5, -12.6, 29])],
    goo: [{ min: [-3.5, -12.8, 17], max: [3.5, -12.8, 29] }],
    checkpoints: [
      {
        name: 'Chamber 1 — Sideways',
        trigger: V([-6, 0, 0], [6, 7, 3]),
        eye: [0, 1.5, 3.5], look: [0, 0, 1],
        hint: 'That wall button holds the door open. Exiting a portal makes its facing direction your new "down" — for cubes too.',
      },
      {
        name: 'Chamber 2 — The Gap',
        trigger: V([-3.5, 0, 13], [3.5, 6, 15]),
        eye: [0, 1.5, 14.2], look: [0, 0, 1],
        hint: 'Too far to jump. Walls are just floors you haven\'t fallen onto yet.',
      },
      {
        name: 'Chamber 3 — Upfall',
        trigger: V([-5, 0, 36], [5, 10, 38]),
        eye: [0, 1.5, 37.2], look: [0, 0, 1],
        hint: 'The way out is up. Way up. Mind the landing.',
      },
    ],
    exit: V([-1.5, 11.2, 42], [1.5, 13.5, 45]),
  };
}
