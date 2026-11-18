// Keyboard + mouse with pointer lock. Edge-triggered actions are collected until consume().
export class Input {
  constructor(element) {
    this.el = element;
    this.keys = new Set();
    this.dx = 0;
    this.dy = 0;
    this.fire = [false, false];
    this.pressed = new Set();
    this.locked = false;
    this.lockFailed = false;
    this.onLockChange = null;
    // Mouse button -> portal index. Swap these to flip the mapping.
    this.buttonToPortal = { 0: 0, 2: 1 };

    window.addEventListener('keydown', (e) => {
      if (e.code === 'Tab' || e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault();
      if (!e.repeat) this.pressed.add(e.code);
      this.keys.add(e.code);
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());
    element.addEventListener('contextmenu', (e) => e.preventDefault());
    document.addEventListener('contextmenu', (e) => { if (this.locked) e.preventDefault(); });
    element.addEventListener('mousedown', (e) => {
      if (!this.locked && !this.lockFailed) { this.requestLock(); return; }
      const idx = this.buttonToPortal[e.button];
      if (idx !== undefined) this.fire[idx] = true;
      e.preventDefault();
    });
    document.addEventListener('mousemove', (e) => {
      if (!this.locked && !this.lockFailed) return;
      this.dx += e.movementX || 0;
      this.dy += e.movementY || 0;
    });
    this.everLocked = false;
    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === element;
      if (this.locked) this.everLocked = true;
      if (this.onLockChange) this.onLockChange(this.locked);
    });
    document.addEventListener('pointerlockerror', () => this.lockError());
  }

  // Pointer lock unavailable (e.g. sandboxed iframe) -> fall back to free mouse look while hovering.
  // If it worked before, this is just the browser's cooldown after Esc: stay paused, user clicks again.
  lockError() {
    if (this.everLocked) return;
    this.lockFailed = true;
    if (this.onLockChange) this.onLockChange(false, true);
  }

  requestLock() {
    try {
      const r = this.el.requestPointerLock();
      if (r && r.catch) r.catch(() => this.lockError());
    } catch {
      this.lockError();
    }
  }

  down(...codes) {
    return codes.some((c) => this.keys.has(c));
  }

  wasPressed(code) {
    return this.pressed.has(code);
  }

  consume(dt) {
    const k = (c) => (this.keys.has(c) ? 1 : 0);
    // Arrow keys also look around (handy without a mouse).
    const arrowSpeed = 900 * dt;
    this.dx += (k('ArrowRight') - k('ArrowLeft')) * arrowSpeed;
    this.dy += (k('ArrowDown') - k('ArrowUp')) * arrowSpeed;
    const out = {
      lookDX: this.dx,
      lookDY: this.dy,
      moveX: k('KeyD') - k('KeyA'),
      moveY: k('KeyW') - k('KeyS'),
      jumpPressed: this.pressed.has('Space'),
      // No Ctrl: Ctrl+W would close the tab.
      crouch: this.down('ShiftLeft', 'ShiftRight', 'KeyC'),
      fire: this.fire,
      usePressed: this.pressed.has('KeyE'),
    };
    this.dx = 0;
    this.dy = 0;
    this.fire = [false, false];
    this.lastPressed = this.pressed;
    this.pressed = new Set();
    return out;
  }
}
