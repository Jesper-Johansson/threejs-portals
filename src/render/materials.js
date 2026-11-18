import * as THREE from 'three/webgpu';
import {
  attribute, positionWorld, positionLocal, normalLocal, uv, uniform, texture, screenUV, time,
  vec2, vec3, vec4, float, mix, smoothstep, fract, abs, max, min, length, select, floor, hash, clamp,
  sin, atan, dot, oneMinus, mx_noise_float,
} from 'three/tsl';
import { CFG } from '../config.js';

// Distance to the nearest tile seam, in tile units (0 at a seam, 0.5 at tile center).
function seamDistance(coord) {
  const f = fract(coord);
  return min(min(f.x, f.y), min(oneMinus(f.x), oneMinus(f.y)));
}

function tileHash(coord) {
  const id = floor(coord).add(1000.0);
  return hash(id.x.mul(37.0).add(id.y.mul(1931.0)));
}

/** Test-chamber surfaces: white portalable tiles and dark metal panels, chosen by the `surf` attribute. */
export function levelMaterial() {
  const m = new THREE.MeshStandardNodeMaterial();
  const surf = attribute('surf', 'float');
  const p = positionWorld;
  const an = abs(normalLocal);
  const plane = select(an.x.greaterThan(0.5), p.zy, select(an.y.greaterThan(0.5), p.xz, p.xy));

  const wTile = plane.div(1.0);
  const wSeam = smoothstep(0.0, 0.03, seamDistance(wTile));
  const white = vec3(0.78, 0.8, 0.82).add(tileHash(wTile).mul(0.06)).mul(mix(0.45, 1.0, wSeam));

  const dTile = plane.div(2.0);
  const dSeam = smoothstep(0.0, 0.012, seamDistance(dTile));
  const scratches = mx_noise_float(vec3(plane.mul(vec2(3.0, 0.4)), 1.0)).mul(0.015);
  const dark = vec3(0.085, 0.09, 0.1).add(tileHash(dTile).mul(0.03)).add(scratches).mul(mix(0.35, 1.0, dSeam));

  // Pit fade: surfaces get darker the deeper below the floor they are.
  const depthFade = clamp(p.y.negate().div(12.0), 0.0, 1.0).mul(0.85);
  m.colorNode = mix(dark, white, surf).mul(oneMinus(depthFade));
  m.roughnessNode = mix(float(0.42), float(0.8), surf);
  m.metalnessNode = mix(float(0.55), float(0.0), surf);
  return m;
}

export function emissiveMaterial(color = new THREE.Color(1, 0.96, 0.9), strength = 3) {
  const m = new THREE.MeshBasicNodeMaterial();
  m.colorNode = vec3(color.r, color.g, color.b).mul(strength);
  return m;
}

export function gooMaterial() {
  const m = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide });
  const p = positionWorld;
  const n = mx_noise_float(vec3(p.x.mul(0.6), p.z.mul(0.6), time.mul(0.35)));
  const n2 = mx_noise_float(vec3(p.x.mul(2.2).add(time.mul(0.4)), p.z.mul(2.2), time.mul(0.5)));
  const v = n.mul(0.5).add(n2.mul(0.3)).add(0.5);
  m.colorNode = mix(vec3(0.05, 0.25, 0.04), vec3(0.45, 1.4, 0.2), smoothstep(0.35, 0.9, v));
  return m;
}

/** Adds a world-space clip plane to a node material. Fragments with dot(p, n) < w are discarded. */
export function addClipPlane(material) {
  const plane = uniform(new THREE.Vector4(0, 0, 0, -1));
  material.maskNode = dot(positionWorld, plane.xyz).greaterThanEqual(plane.w);
  material.clipPlane = plane;
  return plane;
}

export function cubeMaterial() {
  const m = new THREE.MeshStandardNodeMaterial();
  const c = uv().sub(0.5);
  const edge = max(abs(c.x), abs(c.y));
  const frame = smoothstep(0.36, 0.38, edge);
  const inset = smoothstep(0.30, 0.31, edge).mul(oneMinus(frame));
  const isTop = normalLocal.y.greaterThan(0.5);
  const isBottom = normalLocal.y.lessThan(-0.5);
  const ring = smoothstep(0.035, 0.0, abs(length(c).sub(0.2)));
  const dotC = smoothstep(0.07, 0.05, length(c));
  const stripe = smoothstep(0.03, 0.0, abs(c.y)).mul(smoothstep(0.30, 0.29, abs(c.x)));
  const glowColor = vec3(0.55, 0.95, 1.0);
  const sideGlow = select(isTop, ring.add(dotC), select(isBottom, float(0.0), stripe.mul(0.7)));
  m.colorNode = mix(mix(vec3(0.2, 0.21, 0.23), vec3(0.12, 0.12, 0.13), inset), vec3(0.62, 0.64, 0.66), frame);
  m.emissiveNode = glowColor.mul(sideGlow).mul(2.5);
  m.roughnessNode = mix(float(0.35), float(0.6), frame);
  m.metalnessNode = float(0.6);
  return m;
}

export function avatarMaterial(color = new THREE.Color(0.85, 0.86, 0.9)) {
  const m = new THREE.MeshStandardNodeMaterial();
  m.colorNode = vec3(color.r, color.g, color.b);
  m.roughnessNode = float(0.5);
  m.metalnessNode = float(0.1);
  return m;
}

export const PORTAL_COLORS = [new THREE.Color(0.1, 0.78, 1.0), new THREE.Color(1.0, 0.22, 0.62)];

/**
 * Portal surface. `rtTexture` is the view through the portal, sampled in screen space;
 * when null, an animated "closed" swirl is drawn instead.
 */
export function portalMaterial(color, rtTexture, openUniform) {
  const m = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide });
  const lp = positionLocal.xy;
  const half = vec2(CFG.portal.width / 2, CFG.portal.height / 2);
  const r = float(CFG.portal.cornerRadius);
  const q = abs(lp).sub(half).add(r);
  const d = length(max(q, 0.0)).add(min(max(q.x, q.y), 0.0)).sub(r); // rounded-rect SDF, < 0 inside
  m.maskNode = d.lessThan(0.0);

  const col = vec3(color.r, color.g, color.b);
  const rim = smoothstep(-0.075, -0.015, d);
  const innerGlow = smoothstep(-0.32, 0.0, d);
  const rad = length(lp.div(half));
  const ang = atan(lp.y, lp.x);
  const swirlN = sin(ang.mul(4.0).add(rad.mul(9.0)).sub(time.mul(2.5))).mul(0.5).add(0.5);
  const noise = mx_noise_float(vec3(lp.mul(2.5), time.mul(0.6))).mul(0.5).add(0.5);
  const swirl = col.mul(mix(0.08, 0.9, swirlN.mul(noise))).mul(oneMinus(rad.mul(0.6)));

  let inner = swirl;
  if (rtTexture) {
    const view = texture(rtTexture, screenUV).rgb;
    // Fade in the see-through view as the portal opens.
    inner = mix(swirl, view, openUniform);
  }
  const sparkle = mx_noise_float(vec3(ang.mul(3.0), d.mul(18.0), time.mul(2.0))).mul(0.5).add(0.5);
  const glow = col.mul(innerGlow.mul(0.45).add(rim.mul(sparkle.mul(3.0).add(2.5))));
  m.colorNode = vec4(mix(inner, vec3(0.0), rim.mul(0.6)).add(glow), 1.0);
  return m;
}

export function buttonPadMaterial(pressedUniform) {
  const m = new THREE.MeshStandardNodeMaterial();
  const off = vec3(0.9, 0.15, 0.1), on = vec3(0.2, 1.0, 0.35);
  m.colorNode = mix(off, on, pressedUniform).mul(0.4);
  m.emissiveNode = mix(off, on, pressedUniform).mul(1.4);
  m.roughnessNode = float(0.4);
  return m;
}

export function doorMaterial() {
  const m = new THREE.MeshStandardNodeMaterial();
  const p = positionWorld;
  const stripes = smoothstep(0.45, 0.5, abs(fract(p.x.add(p.y).mul(0.75)).sub(0.5)));
  m.colorNode = mix(vec3(0.12, 0.13, 0.14), vec3(0.75, 0.55, 0.08), stripes.mul(0.85));
  m.roughnessNode = float(0.5);
  m.metalnessNode = float(0.4);
  return m;
}
