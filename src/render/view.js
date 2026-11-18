import * as THREE from 'three/webgpu';
import { uniform } from 'three/tsl';
import { CFG } from '../config.js';
import { overlaps, boxFromCenter } from '../aabb.js';
import { buildLevelGeometry, boxGeometryFromAABB } from './levelMesh.js';
import {
  levelMaterial, emissiveMaterial, gooMaterial, addClipPlane, cubeMaterial, avatarMaterial,
  buttonPadMaterial, doorMaterial,
} from './materials.js';

const AVATAR_LAYER = 1;
const _m = new THREE.Matrix4();
const _m2 = new THREE.Matrix4();
const _v = new THREE.Vector3();

/** Builds and syncs every visible object except the portals themselves. */
export class GameView {
  constructor(scene, game) {
    this.scene = scene;
    this.game = game;
    const level = game.level;

    scene.background = new THREE.Color(0x05070a);

    const levelMesh = new THREE.Mesh(buildLevelGeometry(level.boxes), levelMaterial());
    scene.add(levelMesh);

    const stripMat = emissiveMaterial(new THREE.Color(1, 0.97, 0.92), 4);
    for (const l of level.lights) scene.add(new THREE.Mesh(boxGeometryFromAABB(l), stripMat));

    for (const g of level.goo) {
      const w = g.max[0] - g.min[0], d = g.max[2] - g.min[2];
      const plane = new THREE.Mesh(new THREE.PlaneGeometry(w, d), gooMaterial());
      plane.rotation.x = -Math.PI / 2;
      plane.position.set((g.min[0] + g.max[0]) / 2, g.min[1], (g.min[2] + g.max[2]) / 2);
      scene.add(plane);
    }

    scene.add(new THREE.HemisphereLight(0xdde6ff, 0x30302a, 0.9));
    const sun = new THREE.DirectionalLight(0xffffff, 0.9);
    sun.position.set(0.4, 1, 0.25);
    scene.add(sun);
    for (const pl of level.pointLights) {
      const light = new THREE.PointLight(pl.color, pl.intensity, pl.distance, 1.4);
      light.position.set(...pl.pos);
      scene.add(light);
    }

    // Exit beacon
    const beacon = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.06, 2.6), emissiveMaterial(new THREE.Color(1, 0.8, 0.35), 3));
    beacon.position.set(0, 13.47, 43.5);
    scene.add(beacon);

    // Cubes (+ ghosts for when they straddle a portal)
    const cubeGeo = new THREE.BoxGeometry(CFG.cube.size, CFG.cube.size, CFG.cube.size);
    this.cubes = game.cubes.map((cube) => {
      const mat = cubeMaterial();
      const plane = addClipPlane(mat);
      const mesh = new THREE.Mesh(cubeGeo, mat);
      const gmat = cubeMaterial();
      const gplane = addClipPlane(gmat);
      const ghost = new THREE.Mesh(cubeGeo, gmat);
      ghost.visible = false;
      scene.add(mesh, ghost);
      return { cube, mesh, ghost, plane, gplane };
    });

    // Player avatar: only visible to portal cameras (layer 1), so you can see yourself through portals.
    this.avatar = this.makeAvatar(AVATAR_LAYER);
    this.avatarGhost = this.makeAvatar(0);
    this.avatarGhost.group.visible = false;
    scene.add(this.avatar.group, this.avatarGhost.group);

    // Buttons
    this.buttons = game.buttons.map((b) => {
      const pressed = uniform(0);
      const group = new THREE.Group();
      const base = new THREE.Mesh(new THREE.CylinderGeometry(b.size * 0.62, b.size * 0.66, 0.08, 40), doorMaterial());
      const pad = new THREE.Mesh(new THREE.CylinderGeometry(b.size * 0.45, b.size * 0.48, 0.12, 40), buttonPadMaterial(pressed));
      base.position.y = 0.04;
      pad.position.y = 0.1;
      group.add(base, pad);
      // Cylinder axis (+Y) -> button normal
      group.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.n);
      const surface = b.c.clone().addScaledVector(b.n, -0.06);
      group.position.copy(surface);
      scene.add(group);
      return { b, pad, pressed, anim: 0 };
    });

    // Doors
    this.doors = game.doors.map((d) => {
      const mesh = new THREE.Mesh(boxGeometryFromAABB(d), doorMaterial());
      scene.add(mesh);
      return { d, mesh };
    });

    // Crosshair-target highlight for portal shot impacts
    this.impacts = [];
    this.impactGeo = new THREE.RingGeometry(0.05, 0.12, 24);
  }

  makeAvatar(layer) {
    const mat = avatarMaterial();
    const plane = addClipPlane(mat);
    const visorMat = avatarMaterial(new THREE.Color(0.1, 0.12, 0.16));
    const vplane = addClipPlane(visorMat);
    const group = new THREE.Group();
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.27, 1.2, 6, 16), mat);
    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.14, 0.12), visorMat);
    const pack = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.5, 0.18), visorMat);
    visor.position.set(0, 0.55, -0.22);
    pack.position.set(0, 0.1, 0.27);
    const parts = [body, visor, pack];
    for (const m of parts) { m.layers.set(layer); group.add(m); }
    return { group, planes: [plane, vplane], parts, crouchScale: 1 };
  }

  spawnImpact(point, normal, color) {
    const mat = emissiveMaterial(color, 4);
    mat.transparent = true;
    const mesh = new THREE.Mesh(this.impactGeo, mat);
    mesh.position.copy(point).addScaledVector(normal, 0.02);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), normal);
    this.scene.add(mesh);
    this.impacts.push({ mesh, t: 0 });
  }

  // Which open portal's hole does this AABB poke into?
  portalFor(aabb) {
    for (const p of this.game.world.linkedPortals()) if (overlaps(aabb, p.hole, 1e-4)) return p;
    return null;
  }

  static setPlane(plane, portal) {
    if (!portal) { plane.value.set(0, 0, 0, -1); return; }
    plane.value.set(portal.normal.x, portal.normal.y, portal.normal.z, portal.normal.dot(portal.center));
  }

  // Place a ghost copy of `src` (an Object3D) on the other side of `portal`.
  static placeGhost(ghost, src, portal) {
    src.updateMatrixWorld(true);
    _m.multiplyMatrices(portal.toPartner, src.matrixWorld);
    _m.decompose(ghost.position, ghost.quaternion, ghost.scale);
  }

  sync(dt) {
    const game = this.game;

    for (const c of this.cubes) {
      c.mesh.position.copy(c.cube.center);
      c.mesh.quaternion.copy(c.cube.quat);
      const portal = this.portalFor(c.cube.aabb());
      GameView.setPlane(c.plane, portal);
      c.ghost.visible = !!portal;
      if (portal) {
        GameView.placeGhost(c.ghost, c.mesh, portal);
        GameView.setPlane(c.gplane, portal.partner);
      }
    }

    // Avatar orientation: up = smoothed view up, facing = horizontal look direction.
    const p = game.player;
    const up = p.upSmooth.clone();
    const fwd = p.forward(new THREE.Vector3());
    fwd.addScaledVector(up, -fwd.dot(up));
    if (fwd.lengthSq() < 1e-6) fwd.copy(p.cameraUp(new THREE.Vector3())).addScaledVector(up, -p.cameraUp(_v).dot(up));
    fwd.normalize();
    const right = new THREE.Vector3().crossVectors(fwd, up).normalize();
    _m2.makeBasis(right, up, fwd.clone().negate());
    const g = this.avatar.group;
    g.quaternion.setFromRotationMatrix(_m2);
    const h = p.height;
    // Capsule is 1.74 tall; squash when crouched and keep the head near the eye.
    g.scale.set(1, h / 1.8, 1);
    g.position.copy(p.eye(new THREE.Vector3())).addScaledVector(up, P_EYE_TO_CENTER(h));
    g.visible = !p.dead;
    const pb = boxFromCenter(p.center, p.half);
    const portal = this.portalFor(pb);
    for (const pl of this.avatar.planes) GameView.setPlane(pl, portal);
    this.avatarGhost.group.visible = !!portal && !p.dead;
    if (portal) {
      GameView.placeGhost(this.avatarGhost.group, g, portal);
      for (const pl of this.avatarGhost.planes) GameView.setPlane(pl, portal.partner);
    }

    for (const vb of this.buttons) {
      vb.anim += ((vb.b.pressed ? 1 : 0) - vb.anim) * Math.min(1, dt * 12);
      vb.pressed.value = vb.anim;
      vb.pad.position.y = 0.1 - 0.07 * vb.anim;
    }
    for (const vd of this.doors) {
      vd.mesh.position.y = vd.d.open * 3.05;
    }

    for (let i = this.impacts.length - 1; i >= 0; i--) {
      const im = this.impacts[i];
      im.t += dt;
      const s = 1 + im.t * 6;
      im.mesh.scale.set(s, s, s);
      im.mesh.material.opacity = Math.max(0, 1 - im.t * 2.5);
      if (im.t > 0.4) {
        this.scene.remove(im.mesh);
        im.mesh.material.dispose();
        this.impacts.splice(i, 1);
      }
    }
  }
}

// Avatar group origin is the capsule center; place it relative to the eye.
function P_EYE_TO_CENTER(h) {
  return -(h / 2 - CFG.player.eyeFromTop);
}
