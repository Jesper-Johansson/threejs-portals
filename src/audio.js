// Tiny synthesized sound effects (no assets).
export class Sfx {
  constructor() {
    this.ctx = null;
    this.master = null;
  }

  ensure() {
    if (this.ctx) return true;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.master.gain.value = 0.35;
    this.master.connect(this.ctx.destination);
    return true;
  }

  resume() {
    if (this.ensure() && this.ctx.state === 'suspended') this.ctx.resume();
  }

  tone({ type = 'sine', f0 = 440, f1 = f0, dur = 0.15, gain = 0.5, delay = 0 }) {
    if (!this.ensure()) return;
    const t = this.ctx.currentTime + delay;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.master);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  noise({ dur = 0.2, gain = 0.4, freq = 1200, q = 1, f1 = freq, delay = 0 }) {
    if (!this.ensure()) return;
    const t = this.ctx.currentTime + delay;
    const len = Math.ceil(this.ctx.sampleRate * dur);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const filt = this.ctx.createBiquadFilter();
    filt.type = 'bandpass';
    filt.Q.value = q;
    filt.frequency.setValueAtTime(freq, t);
    filt.frequency.exponentialRampToValueAtTime(Math.max(40, f1), t + dur);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(filt).connect(g).connect(this.master);
    src.start(t);
  }

  portal(i) {
    const base = i === 0 ? 520 : 390;
    this.tone({ type: 'triangle', f0: base * 2, f1: base, dur: 0.18, gain: 0.25 });
    this.noise({ dur: 0.25, gain: 0.25, freq: 3000, f1: 600, q: 2 });
  }
  fail() { this.tone({ type: 'square', f0: 160, f1: 110, dur: 0.12, gain: 0.12 }); }
  teleport() {
    this.noise({ dur: 0.35, gain: 0.35, freq: 300, f1: 2400, q: 3 });
    this.tone({ type: 'sine', f0: 200, f1: 700, dur: 0.3, gain: 0.15 });
  }
  land(impact) { this.noise({ dur: 0.12, gain: Math.min(0.6, impact / 25), freq: 180, f1: 80, q: 1 }); }
  damage() {
    this.noise({ dur: 0.25, gain: 0.7, freq: 120, f1: 60, q: 0.8 });
    this.tone({ type: 'sawtooth', f0: 140, f1: 60, dur: 0.3, gain: 0.2 });
  }
  death() { this.tone({ type: 'sawtooth', f0: 220, f1: 40, dur: 1.0, gain: 0.25 }); }
  button(down) { this.tone({ type: 'square', f0: down ? 660 : 330, f1: down ? 880 : 220, dur: 0.1, gain: 0.12 }); }
  door() { this.noise({ dur: 0.6, gain: 0.25, freq: 400, f1: 150, q: 2 }); }
  pickup() { this.tone({ type: 'sine', f0: 300, f1: 600, dur: 0.1, gain: 0.15 }); }
  drop() { this.tone({ type: 'sine', f0: 500, f1: 250, dur: 0.1, gain: 0.12 }); }
  win() {
    [523, 659, 784, 1046].forEach((f, i) => this.tone({ type: 'triangle', f0: f, f1: f, dur: 0.35, gain: 0.2, delay: i * 0.12 }));
  }
}
