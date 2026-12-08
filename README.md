# Gravity Portals (prototype)

A first-person portal puzzle prototype in three.js (WebGPU renderer, TSL materials).

**The twist:** when you (or a cube) come out of a portal, the direction that portal faces becomes your new *down*.
The direction you went in doesn't matter, only the exit:

| Exit portal is on… | It faces… | Your new down |
| --- | --- | --- |
| the ceiling | down | down (no change) |
| a wall | sideways, away from the wall | sideways: you fall away from that wall toward the opposite one |
| the floor | up | up: the ceiling becomes your floor |

Falls hurt. Fall damage depends on how fast you hit a surface along your current gravity, so a long sideways
"fall" across a room hurts just as much as a fall from a height.

## Run it

```bash
npm install
npm run dev
```

Then open the printed URL in a browser with WebGPU (recent Chrome/Edge, or Safari/Firefox with WebGPU on).
Without WebGPU, three.js falls back to WebGL2 automatically. The bottom-right corner shows which backend is running.

## Controls

| Input | Action |
| --- | --- |
| WASD | Move |
| Mouse (or arrow keys) | Look |
| Left click | Shoot portal 1 (cyan) |
| Right click | Shoot portal 2 (pink) |
| Space | Jump |
| Shift / C (hold) | Crouch |
| E | Pick up / drop cube |
| Q | Close both portals |
| R | Respawn at last checkpoint |
| 1 / 2 / 3 | Jump to chamber 1 / 2 / 3 |

The mouse-button mapping lives in `src/input.js` (`buttonToPortal`).

## The test chambers

1. **Sideways**: a button on the *wall* holds the door open. Get the cube to fall onto it.
2. **The Gap**: a pit too wide to jump. Walk on something else.
3. **Upfall**: the exit is in the ceiling.

## URL options

- `?depth=N`: portal recursion depth (default 3; 1 = no portal-in-portal)
- `?scale=0.5`: render portal views at reduced resolution
- `?dpr=1`: cap the pixel ratio (default cap 1.5)
- `?webgl`: force the WebGL2 backend
- `?offscreen&manual`: headless testing. Frames go to a render target instead of the canvas, and nothing advances
  until you call `__gp.step(n)`; `__gp.capture()` returns a PNG of the current view.

## How it works

- **Physics** (`src/body.js`, `src/world.js`): everything is axis-aligned boxes. Bodies sweep one axis at a time,
  substepped by distance. Portals are axis-aligned rectangles, so every gravity direction is one of ±X/±Y/±Z.
  A body touching an open portal collides against the level *minus* the portal's "hole" (the rectangle extruded
  2.6 m into the wall), which gives exact door-frame collisions around the portal.
- **Teleporting**: the player teleports when the *eye* crosses the portal plane, and cubes when their center does.
  Position, velocity and orientation go through the portal transform `T = M_exit · RotY(180°) · M_entry⁻¹`, then gravity
  is set to the exit portal's normal. The player's collision hull is rebuilt around the eye for the new gravity,
  so a gravity flip pivots your body around your head and the camera never jumps.
- **Re-orienting** (`src/player.js`): the camera is a free quaternion plus a smoothed "up" vector. After a gravity
  change the up vector rotates toward the new up, and the camera is rolled to stay level with it, which keeps you
  looking in the same direction (a 180° flip becomes a roll, not a backflip).
- **Portal rendering** (`src/render/portalRenderer.js`): for each portal, render the scene from a virtual camera
  `T · camera` into a render target, deepest recursion level first, and draw the portal surface by sampling that
  texture at screen-space UVs. The virtual camera uses an **oblique near plane** (Lengyel's method) set to the exit
  portal's plane, so nothing behind the exit portal gets into the view. three.js has no built-in for this.
  `setObliqueNearPlane()` handles both WebGPU's [0,1] and WebGL's [-1,1] clip-space depth.
- The portal mesh is a shallow box extruded into the wall, so the near plane never cuts a hole in it when your
  face is right against a portal.
- Objects straddling a portal are drawn twice, at both ends, each clipped to the front of its own portal.
  You only see your own body (a simple capsule) through portals.

## Tests

```bash
npm test
```

Headless simulations of the gameplay rules (no rendering): wall exits, the wall button with a cube, falling up,
walking through floor-level wall portals, carrying a cube through a portal, the 180° roll after a ceiling portal,
death and respawn, and full runs through chambers 2 and 3.

`scripts/smoke-test.cjs` is a browser smoke test (needs Playwright): it runs the real game loop, clicks the start
screen, holds W, and fails if you die, don't move, or the page throws.

`npm run build:page` packages the game as a single HTML file (three.js from jsDelivr) in `dist/gravity-portals.html`.
