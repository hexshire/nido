// Sonido sintetizado con Web Audio (sin archivos).
import { Music } from './music.js';

export class Sound {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.noise = null;
    this.windGain = null;
    this.muted = false;
    this.volume = 1;
    this.tune = new Music(this);
  }

  // Música de la presentación: suena solo si want es true y ya hubo un clic (el navegador lo exige).
  music(want) {
    if (!this.ctx) return;
    if (want && !this.tune.on) this.tune.start();
    else if (!want && this.tune.on) this.tune.stop();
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
    this.master.gain.value = this.muted ? 0 : 0.8 * this.volume;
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
  // Es un golpe grave y corto: sin el chasquido agudo de ruido blanco, que cansa el oído.
  shot(sound = 1, big = 1) {
    const sup = sound < 0.5;
    const lvl = sup ? 0.28 : 0.6 * Math.min(1.2, sound);
    this._tone({ freq: (sup ? 150 : 115) / big, freqEnd: 42, dur: sup ? 0.12 : 0.24, gain: lvl * 0.9, type: 'sine' });
    this._burst({ dur: sup ? 0.18 : 0.5, gain: lvl * (sup ? 0.5 : 0.9) * big, type: 'lowpass', freq: sup ? 700 : 1500, freqEnd: 160, attack: 0.003, decay: sup ? 0.15 : 0.42 });
    this._burst({ dur: 0.05, gain: lvl * (sup ? 0.25 : 0.4), type: 'bandpass', freq: sup ? 1400 : 1100, q: 0.8, attack: 0.001, decay: 0.035 });
    if (!sup) this._burst({ when: 0.06, dur: 1.1, gain: 0.12 * big, type: 'lowpass', freq: 320, freqEnd: 90, attack: 0.06, decay: 0.95 });
  }

  // Estampido lejano (llega a la velocidad del sonido).
  thump(when, dist, suppressed = false) {
    const k = Math.min(1, 900 / Math.max(200, dist));
    this._burst({ when, dur: 1.2, gain: (suppressed ? 0.1 : 0.5) * k, type: 'lowpass', freq: suppressed ? 500 : 320, freqEnd: 70, attack: 0.01, decay: 1.0 });
  }

  // Chasquido supersónico de una bala que pasa cerca: seco, pero sin pitido.
  crack(when, intensity = 1) {
    this._burst({ when, dur: 0.05, gain: 0.7 * intensity, type: 'bandpass', freq: 1900, q: 0.9, attack: 0.0008, decay: 0.03 });
    this._tone({ when, freq: 1500, freqEnd: 600, dur: 0.035, gain: 0.07 * intensity, type: 'triangle' });
  }

  impact(when, kind = 'ground', near = 1) {
    if (kind === 'metal') this._tone({ when, freq: 1500 + Math.random() * 400, freqEnd: 1100, dur: 0.22, gain: 0.14 * near, type: 'triangle' });
    else if (kind === 'rock' || kind === 'concrete') {
      this._tone({ when, freq: 1600, freqEnd: 600, dur: 0.07, gain: 0.07 * near, type: 'triangle' });
      this._burst({ when, dur: 0.15, gain: 0.4 * near, type: 'bandpass', freq: 1200, attack: 0.001, decay: 0.12 });
    } else if (kind === 'water') this._burst({ when, dur: 0.4, gain: 0.4 * near, type: 'bandpass', freq: 900, freqEnd: 300, attack: 0.005, decay: 0.35 });
    else if (kind === 'hit') this._burst({ when, dur: 0.12, gain: 0.4 * near, type: 'lowpass', freq: 600, attack: 0.001, decay: 0.1 });
    else this._burst({ when, dur: 0.25, gain: 0.5 * near, type: 'lowpass', freq: 700, freqEnd: 200, attack: 0.002, decay: 0.2 });
  }

  // Golpecito mecánico (ruido filtrado, no un pitido).
  _clack(when, freq, gain = 0.2) {
    this._burst({ when, dur: 0.04, gain, type: 'bandpass', freq, q: 2.2, attack: 0.001, decay: 0.03 });
  }
  click() { this._clack(0, 2400, 0.12); }
  dry() { this._clack(0, 900, 0.3); }
  bolt(semi = false) {
    if (semi) { this._clack(0.05, 1000, 0.22); return; }
    this._clack(0.14, 1300, 0.22); // levantar la manija
    this._clack(0.36, 800, 0.26); // atrás
    this._clack(0.6, 1000, 0.26); // adelante
    this._clack(0.72, 1500, 0.18); // bajar la manija
  }
  // Radio: clic del dial y apertura suave del silenciador de ruido.
  radioTick() { this._clack(0, 1700, 0.05); }
  radioOpen() { this._tone({ freq: 620, freqEnd: 760, dur: 0.07, gain: 0.04, type: 'sine' }); }
  beep() { this._tone({ freq: 1300, dur: 0.06, gain: 0.05, type: 'sine' }); }

  setWind(speed) {
    if (!this.ctx || !this.windGain) return;
    const t = this.ctx.currentTime;
    this.windGain.gain.setTargetAtTime(this.muted ? 0 : Math.min(0.22, speed * 0.025), t, 0.5);
    this.windFilter.frequency.setTargetAtTime(250 + speed * 50, t, 0.5);
  }

  toggleMute() {
    this.muted = !this.muted;
    this._apply();
    return this.muted;
  }

  setVolume(v) {
    this.volume = Math.max(0, Math.min(1, v));
    this._apply();
  }

  _apply() {
    if (this.master) this.master.gain.setTargetAtTime(this.muted ? 0 : 0.8 * this.volume, this.ctx.currentTime, 0.03);
  }
}
