import * as THREE from 'three/webgpu';
import { uniform } from 'three/tsl';
import { CFG } from '../config.js';
import { portalMaterial, PORTAL_COLORS } from './materials.js';

const _plane = new THREE.Vector4();
const _q = new THREE.Vector4();
const _n = new THREE.Vector3();
const _p = new THREE.Vector3();
const _m = new THREE.Matrix4();
const _frustum = new THREE.Frustum();

/**
 * Replace the near plane of `camera`'s projection with an arbitrary world-space plane
 * (Lengyel's oblique near-plane clipping), handling both WebGPU [0,1] and WebGL [-1,1] depth.
 */
export function setObliqueNearPlane(camera, normal, point, coordinateSystem) {
  // Plane in view space, normal pointing toward what should stay visible.
  _n.copy(normal).transformDirection(camera.matrixWorldInverse);
  _p.copy(point).applyMatrix4(camera.matrixWorldInverse);
  _plane.set(_n.x, _n.y, _n.z, -_n.dot(_p));
  if (_plane.w > -1e-4) return false; // camera on the wrong side / too close: keep the normal near plane

  const P = camera.projectionMatrix;
  const e = P.elements;
  _m.copy(P).invert();
  // Far corner of the frustum opposite the clip plane, in view space.
  _q.set(Math.sign(_plane.x), Math.sign(_plane.y), 1, 1).applyMatrix4(_m);
  const isWebGPU = coordinateSystem === THREE.WebGPUCoordinateSystem;
  const scale = (isWebGPU ? 1 : 2) / _plane.dot(_q);
  _plane.multiplyScalar(scale);
  e[2] = _plane.x;
  e[6] = _plane.y;
  e[10] = isWebGPU ? _plane.z : _plane.z + 1;
  e[14] = _plane.w;
  camera.projectionMatrixInverse.copy(P).invert();
  return true;
}

/**
 * Renders the view through each portal into render targets, recursively (portal-in-portal),
 * deepest level first, then the portal surfaces sample those textures in screen space.
 */
export class PortalRenderer {
  constructor(renderer, scene, mainCamera, world) {
    this.renderer = renderer;
    this.scene = scene;
    this.mainCamera = mainCamera;
    this.world = world;
    this.depth = CFG.render.recursion;
    this.scale = 1;
    this.stats = { renders: 0 };

    const geo = new THREE.BoxGeometry(CFG.portal.width, CFG.portal.height, 0.36);
    geo.translate(0, 0, 0.004 - 0.18); // front face just off the wall; volume extends behind it
    this.portals = [0, 1].map((i) => {
      const open = uniform(0);
      const rts = [];
      const cams = [];
      const mats = [];
      for (let k = 0; k <= this.depth; k++) {
        if (k === 0) { rts.push(null); cams.push(null); mats.push(null); continue; }
        const rt = new THREE.RenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: true });
        rt.texture.name = `portal${i}-L${k}`;
        rts.push(rt);
        const cam = new THREE.PerspectiveCamera();
        cam.layers.enableAll();
        cam.matrixAutoUpdate = true;
        cams.push(cam);
        mats.push(portalMaterial(PORTAL_COLORS[i], rt.texture, open));
      }
      const closedMat = portalMaterial(PORTAL_COLORS[i], null, open);
      const mesh = new THREE.Mesh(geo, closedMat);
      mesh.visible = false;
      mesh.renderOrder = 1;
      mesh.frustumCulled = false;
      scene.add(mesh);
      return { mesh, rts, cams, mats, closedMat, open, openAnim: 0, current: null };
    });
  }

  setSize(width, height) {
    const w = Math.max(1, Math.floor(width * this.scale));
    const h = Math.max(1, Math.floor(height * this.scale));
    for (const p of this.portals) for (const rt of p.rts) if (rt) rt.setSize(w, h);
  }

  // Sync meshes with game portals.
  update(dt) {
    for (let i = 0; i < 2; i++) {
      const gp = this.world.portals[i];
      const vp = this.portals[i];
      if (!gp) { vp.mesh.visible = false; vp.current = null; continue; }
      if (vp.current !== gp) {
        vp.current = gp;
        vp.openAnim = 0;
        vp.mesh.position.copy(gp.center);
        vp.mesh.quaternion.copy(gp.quaternion);
      }
      vp.mesh.visible = true;
      vp.openAnim = Math.min(1, vp.openAnim + dt / 0.22);
      const s = 1 - Math.pow(1 - vp.openAnim, 3);
      vp.mesh.scale.set(Math.max(0.01, s), Math.max(0.01, s), 1);
      vp.open.value = this.world.linked ? Math.min(1, vp.openAnim * 1.5) : 0;
      vp.mesh.updateMatrixWorld(true);
    }
  }

  isVisibleFrom(camera, portal) {
    _p.subVectors(camera.position, portal.center);
    if (_p.dot(portal.normal) <= 0) return false;
    _m.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    _frustum.setFromProjectionMatrix(_m, this.renderer.coordinateSystem);
    const b = portal.rectBox;
    return _frustum.intersectsBox(new THREE.Box3(new THREE.Vector3(...b.min), new THREE.Vector3(...b.max)));
  }

  render(target = null) {
    const { renderer, scene, mainCamera, world } = this;
    this.stats.renders = 0;
    if (!world.linked) {
      for (const vp of this.portals) vp.mesh.material = vp.closedMat;
    } else {
      for (let i = 0; i < 2; i++) this.renderChain(i);
    }
    renderer.setRenderTarget(target);
    renderer.render(scene, mainCamera);
    this.stats.renders++;
  }

  renderChain(i) {
    const { renderer, scene, mainCamera, world } = this;
    const entry = world.portals[i];
    const exit = world.portals[1 - i];
    const vp = this.portals[i];
    const vx = this.portals[1 - i];
    const L = this.depth;

    // Build the camera chain: cam[k] = T^k * main, clipped at the exit portal plane.
    let prev = mainCamera;
    let levels = 0;
    const clipPoint = exit.center.clone().addScaledVector(exit.normal, 0.01);
    for (let k = 1; k <= L; k++) {
      if (!this.isVisibleFrom(prev, entry)) break;
      const cam = vp.cams[k];
      cam.fov = mainCamera.fov;
      cam.aspect = mainCamera.aspect;
      cam.near = mainCamera.near;
      cam.far = 1000;
      cam.coordinateSystem = renderer.coordinateSystem;
      cam.updateProjectionMatrix();
      _m.multiplyMatrices(entry.toPartner, prev.matrixWorld);
      _m.decompose(cam.position, cam.quaternion, cam.scale);
      cam.updateMatrixWorld(true);
      setObliqueNearPlane(cam, exit.normal, clipPoint, renderer.coordinateSystem);
      levels = k;
      prev = cam;
    }
    if (levels === 0) { vp.mesh.material = vp.mats[1]; return; }

    const exitVisible = vx.mesh.visible;
    vx.mesh.visible = false; // the exit portal sits on the near plane of every view through `entry`
    for (let k = levels; k >= 1; k--) {
      vp.mesh.material = k === L ? vp.closedMat : vp.mats[k + 1];
      renderer.setRenderTarget(vp.rts[k]);
      renderer.render(scene, vp.cams[k]);
      this.stats.renders++;
    }
    vx.mesh.visible = exitVisible;
    vp.mesh.material = vp.mats[1];
  }
}
