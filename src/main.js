import * as THREE from 'three/webgpu';
import { CFG } from './config.js';
import { buildLevel } from './level.js';
import { Game } from './game.js';
import { axisName } from './aabb.js';
import { Input } from './input.js';
import { Sfx } from './audio.js';
import { GameView } from './render/view.js';
import { PortalRenderer } from './render/portalRenderer.js';
import { PORTAL_COLORS } from './render/materials.js';

const params = new URLSearchParams(location.search);
const $ = (s) => document.querySelector(s);
const statusEl = $('#status');

async function start() {
  if (params.has('depth')) CFG.render.recursion = Math.max(1, Math.min(6, +params.get('depth')));

  const renderer = new THREE.WebGPURenderer({ antialias: true, forceWebGL: params.has('webgl') });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, params.has('dpr') ? +params.get('dpr') : 1.5));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 1.0;
  document.body.prepend(renderer.domElement);
  await renderer.init();
  const backend = renderer.backend.isWebGPUBackend ? 'WebGPU' : 'WebGL2 (fallback)';

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(CFG.render.fov, window.innerWidth / window.innerHeight, CFG.render.near, CFG.render.far);

  const game = new Game(buildLevel());
  const view = new GameView(scene, game);
  const portals = new PortalRenderer(renderer, scene, camera, game.world);
  if (params.has('scale')) portals.scale = Math.max(0.25, Math.min(1, +params.get('scale')));

  // ?offscreen: never present to the canvas (headless testing); frames go to a render target instead.
  let offscreenRT = params.has('offscreen') ? new THREE.RenderTarget(1, 1) : null;
  const resize = () => {
    renderer.setSize(window.innerWidth, window.innerHeight);
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    const size = renderer.getDrawingBufferSize(new THREE.Vector2());
    portals.setSize(size.x, size.y);
    if (offscreenRT) offscreenRT.setSize(size.x, size.y);
  };
  window.addEventListener('resize', resize);
  resize();

  const input = new Input(renderer.domElement);
  const sfx = new Sfx();
  const overlay = $('#overlay');
  let paused = true;
  let freeMouse = false;
  overlay.addEventListener('click', () => {
    sfx.resume();
    input.requestLock();
    // If pointer lock is unavailable (e.g. embedded), play anyway with free mouse look.
    setTimeout(() => { if (!input.locked && !input.everLocked) { freeMouse = true; input.lockFailed = true; setPaused(false); } }, 600);
  });
  input.onLockChange = (locked, failed) => {
    if (locked) { freeMouse = false; setPaused(false); }
    else if (!failed && !freeMouse) setPaused(true);
  };
  window.addEventListener('keydown', (e) => { if (e.code === 'Escape' && freeMouse) setPaused(true); });
  function setPaused(p) {
    paused = p;
    overlay.classList.toggle('hidden', !p);
    $('#cta').textContent = game.time > 0 ? 'Click to resume' : 'Click to play';
  }

  // HUD
  const hud = {
    arcs: [$('#crosshair .arc.l'), $('#crosshair .arc.r')],
    vignette: $('#vignette'), fade: $('#fade'), health: $('#health > div'),
    name: $('#chamber .name'), hint: $('#chamber .hint'), toast: $('#toast'),
    gravity: $('#gravity'), debug: $('#debug'),
  };
  let toastTimer = 0, vignetteTimer = 0, hintTimer = 0;
  const toast = (msg, secs = 1.6) => { hud.toast.textContent = msg; hud.toast.style.opacity = 1; toastTimer = secs; };
  const showChamber = () => {
    const cp = game.currentCheckpoint;
    hud.name.textContent = cp.name;
    hud.hint.textContent = cp.hint;
    hud.hint.style.opacity = 1;
    hintTimer = 14;
  };
  showChamber();

  const handleEvents = () => {
    for (const e of game.events) {
      switch (e.type) {
        case 'portal': sfx.portal(e.index); break;
        case 'portalFail':
          sfx.fail();
          if (e.point) view.spawnImpact(e.point, e.normal, new THREE.Color(0.6, 0.6, 0.6));
          if (e.reason === 'fit') toast('Not enough room for a portal');
          break;
        case 'teleport':
          sfx.teleport();
          if (e.who === 'player') toast(`Gravity ${axisName(game.player.g)}`, 1.2);
          break;
        case 'damage': sfx.damage(); vignetteTimer = 0.5 + e.amount / 60; break;
        case 'land': sfx.land(e.impact); break;
        case 'death': sfx.death(); toast('Splat. Respawning…', 1.5); break;
        case 'respawn': showChamber(); break;
        case 'buttonDown': sfx.button(true); break;
        case 'buttonUp': sfx.button(false); break;
        case 'doorOpen': case 'doorClose': sfx.door(); break;
        case 'checkpoint': showChamber(); break;
        case 'pickup': sfx.pickup(); break;
        case 'drop': sfx.drop(); break;
        case 'win':
          sfx.win();
          hud.name.textContent = 'Test complete';
          hud.hint.textContent = `Time ${game.time.toFixed(1)}s. Press 1 to run it again, or keep messing around.`;
          hud.hint.style.opacity = 1;
          hintTimer = 9999;
          break;
      }
    }
    game.events.length = 0;
  };

  let last = performance.now();
  let fpsAcc = 0, fpsFrames = 0, fps = 0;
  const camPos = new THREE.Vector3();

  function frame() {
    const now = performance.now();
    const rawDt = (now - last) / 1000;
    last = now;
    const dt = Math.min(rawDt, 1 / 30);
    fpsAcc += rawDt; fpsFrames++;
    if (fpsAcc > 0.5) { fps = fpsFrames / fpsAcc; fpsAcc = 0; fpsFrames = 0; }

    const inp = input.consume(dt);
    if (!paused) {
      const pressed = input.lastPressed;
      if (pressed.has('KeyR')) game.respawn();
      if (pressed.has('KeyQ')) { game.clearPortals(); toast('Portals closed', 1); }
      for (let i = 1; i <= 3; i++) if (pressed.has('Digit' + i)) { game.warp(i - 1); game.state = 'play'; }
      game.update(dt, inp);
      handleEvents();
    }

    view.sync(dt);
    portals.update(dt);

    const p = game.player;
    p.cameraPosition(camPos);
    if (p.landShake > 0.001) camPos.addScaledVector(p.upSmooth, -p.landShake * Math.sin(game.time * 40) * 0.5);
    camera.position.copy(camPos);
    camera.quaternion.copy(p.camQuat);
    camera.updateMatrixWorld(true);

    portals.render(offscreenRT);

    // HUD
    hud.arcs[0].classList.toggle('on', !!game.world.portals[0]);
    hud.arcs[1].classList.toggle('on', !!game.world.portals[1]);
    const hp = p.health / CFG.health.max;
    hud.health.style.width = `${hp * 100}%`;
    hud.health.style.background = hp < 0.35 ? '#ff5a5a' : hp < 0.7 ? '#ffc35a' : '#e9eef5';
    vignetteTimer = Math.max(0, vignetteTimer - dt);
    hud.vignette.style.opacity = Math.min(1, vignetteTimer + (1 - hp) * 0.55);
    hud.fade.style.opacity = game.state === 'dead' ? 0.85 : 0;
    toastTimer -= dt;
    if (toastTimer <= 0) hud.toast.style.opacity = 0;
    hintTimer -= dt;
    if (hintTimer <= 0) hud.hint.style.opacity = 0.0;
    hud.gravity.innerHTML = `down <b>${axisName(p.g)}</b>`;
    hud.debug.textContent = `${backend} · ${fps.toFixed(0)} fps · ${portals.stats.renders} passes`;
  }
  renderer.setAnimationLoop(frame);

  // Offscreen capture (works where the canvas can't present, e.g. headless WebGPU). Returns a PNG data URL.
  async function capture() {
    const size = renderer.getDrawingBufferSize(new THREE.Vector2());
    const w = size.x, h = size.y;
    const rt = offscreenRT || new THREE.RenderTarget(w, h);
    portals.render(rt);
    const px = await renderer.readRenderTargetPixelsAsync(rt, 0, 0, w, h);
    if (rt !== offscreenRT) rt.dispose();
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const ctx = c.getContext('2d');
    const img = ctx.createImageData(w, h);
    const toSRGB = (v) => { const x = Math.min(1, v / 255); return 255 * (x <= 0.0031308 ? 12.92 * x : 1.055 * Math.pow(x, 1 / 2.4) - 0.055); };
    const flip = !renderer.backend.isWebGPUBackend;
    for (let y = 0; y < h; y++) {
      const sy = flip ? h - 1 - y : y;
      for (let x = 0; x < w; x++) {
        const i = (sy * w + x) * 4, o = (y * w + x) * 4;
        img.data[o] = toSRGB(px[i]); img.data[o + 1] = toSRGB(px[i + 1]); img.data[o + 2] = toSRGB(px[i + 2]); img.data[o + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    return c.toDataURL('image/png');
  }

  // Hook for automated tests / tinkering from the console.
  window.__gp = { THREE, game, view, portals, renderer, camera, scene, input, setPaused, backend, capture };
  statusEl.textContent = `Renderer: ${backend}`;
  document.documentElement.style.setProperty('--p0', '#' + PORTAL_COLORS[0].getHexString());
  document.documentElement.style.setProperty('--p1', '#' + PORTAL_COLORS[1].getHexString());
}

start().catch((err) => {
  console.error(err);
  statusEl.innerHTML = `<span id="error">Failed to start: ${err.message}</span>`;
});
