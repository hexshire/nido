// Sonido sintetizado con Web Audio (sin archivos).
export class Sound {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.noise = null;
    this.windGain = null;
    this.muted = false;
  }

  start() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    try {
      const C = window.AudioContext || window.webkitAudioContext;
      this.ctx = new C();
    } catch (e) {
      this.ctx = null;
      return;
    }
    const ctx = this.ctx;
    this.master = ctx.createGain();
    this.master.gain.value = 0.8;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.ratio.value = 6;
    this.master.connect(comp).connect(ctx.destination);
    const len = ctx.sampleRate * 2;
    this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    // viento de fondo
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 380;
    bp.Q.value = 0.6;
    this.windGain = ctx.createGain();
    this.windGain.gain.value = 0;
    src.connect(bp).connect(this.windGain).connect(this.master);
    src.start();
    this.windFilter = bp;
  }

  get ok() { return !!this.ctx && !this.muted; }

  _burst({ when = 0, dur = 0.3, gain = 1, type = 'lowpass', freq = 1200, q = 0.7, attack = 0.002, decay = 0.25, freqEnd = null }) {
    if (!this.ok) return;
    const ctx = this.ctx, t = ctx.currentTime + Math.max(0, when);
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(freq, t);
    if (freqEnd) f.frequency.exponentialRampToValueAtTime(freqEnd, t + dur);
    f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
    src.connect(f).connect(g).connect(this.master);
    src.start(t, Math.random() * 1.5);
    src.stop(t + dur + 0.1);
  }

  _tone({ when = 0, freq = 1000, dur = 0.05, gain = 0.2, type = 'sine', freqEnd = null }) {
    if (!this.ok) return;
    const ctx = this.ctx, t = ctx.currentTime + Math.max(0, when);
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (freqEnd) o.frequency.exponentialRampToValueAtTime(freqEnd, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.master);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  // Disparo propio. sound: 1 normal, 0.3 con supresor, 1.3 con freno.
  shot(sound = 1, big = 1) {
    const sup = sound < 0.5;
    this._burst({ dur: 0.08, gain: sup ? 0.5 : 1.6 * sound, type: 'highpass', freq: sup ? 1800 : 900, attack: 0.001, decay: sup ? 0.05 : 0.07 });
    this._burst({ dur: sup ? 0.25 : 0.9, gain: (sup ? 0.35 : 1.4) * sound * big, type: 'lowpass', freq: sup ? 900 : 2200, freqEnd: 140, attack: 0.002, decay: sup ? 0.22 : 0.8 });
    if (!sup) this._burst({ when: 0.05, dur: 1.6, gain: 0.25 * big, type: 'lowpass', freq: 400, freqEnd: 80, attack: 0.05, decay: 1.4 });
  }

  // Estampido lejano (llega a la velocidad del sonido).
  thump(when, dist, suppressed = false) {
    const k = Math.min(1, 900 / Math.max(200, dist));
    this._burst({ when, dur: 1.2, gain: (suppressed ? 0.12 : 0.7) * k, type: 'lowpass', freq: suppressed ? 500 : 320, freqEnd: 70, attack: 0.01, decay: 1.0 });
  }

  // Chasquido supersónico de una bala que pasa cerca.
  crack(when, intensity = 1) {
    this._burst({ when, dur: 0.05, gain: 1.4 * intensity, type: 'highpass', freq: 2500, attack: 0.0005, decay: 0.03 });
    this._tone({ when, freq: 2600, freqEnd: 900, dur: 0.04, gain: 0.25 * intensity, type: 'square' });
  }

  impact(when, kind = 'ground', near = 1) {
    if (kind === 'metal') this._tone({ when, freq: 1700 + Math.random() * 600, freqEnd: 1200, dur: 0.25, gain: 0.25 * near, type: 'triangle' });
    else if (kind === 'rock' || kind === 'concrete') {
      this._tone({ when, freq: 2200, freqEnd: 700, dur: 0.08, gain: 0.12 * near, type: 'triangle' });
      this._burst({ when, dur: 0.15, gain: 0.5 * near, type: 'bandpass', freq: 1400, attack: 0.001, decay: 0.12 });
    } else if (kind === 'water') this._burst({ when, dur: 0.4, gain: 0.5 * near, type: 'bandpass', freq: 900, freqEnd: 300, attack: 0.005, decay: 0.35 });
    else if (kind === 'hit') this._burst({ when, dur: 0.12, gain: 0.5 * near, type: 'lowpass', freq: 600, attack: 0.001, decay: 0.1 });
    else this._burst({ when, dur: 0.25, gain: 0.6 * near, type: 'lowpass', freq: 700, freqEnd: 200, attack: 0.002, decay: 0.2 });
  }

  click() { this._tone({ freq: 3200, dur: 0.012, gain: 0.08, type: 'square' }); }
  dry() { this._tone({ freq: 900, dur: 0.03, gain: 0.15, type: 'square' }); }
  bolt(semi = false) {
    if (semi) { this._tone({ when: 0.05, freq: 600, dur: 0.04, gain: 0.12, type: 'square' }); return; }
    this._tone({ when: 0.15, freq: 500, dur: 0.05, gain: 0.18, type: 'square' });
    this._tone({ when: 0.45, freq: 380, dur: 0.06, gain: 0.18, type: 'square' });
    this._tone({ when: 0.75, freq: 700, dur: 0.04, gain: 0.15, type: 'square' });
  }
  beep() { this._tone({ freq: 1800, dur: 0.06, gain: 0.08, type: 'sine' }); }

  setWind(speed) {
    if (!this.ctx || !this.windGain) return;
    const t = this.ctx.currentTime;
    this.windGain.gain.setTargetAtTime(this.muted ? 0 : Math.min(0.22, speed * 0.025), t, 0.5);
    this.windFilter.frequency.setTargetAtTime(250 + speed * 50, t, 0.5);
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.master) this.master.gain.value = this.muted ? 0 : 0.8;
    return this.muted;
  }
}
