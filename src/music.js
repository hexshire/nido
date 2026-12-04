// Tema de la presentación: tecno oscuro a 126 pulsos, todo sintetizado con Web Audio (sin archivos).
// Se programa de a un compás por adelantado, así no se corta aunque la pestaña pierda foco.

const BPM = 126;
const STEP = 60 / BPM / 4; // semicorchea
const BAR = STEP * 16;
const LEVEL = 0.85; // volumen general del tema
const hz = (midi) => 440 * Math.pow(2, (midi - 69) / 12);

// La menor: Am · Am · F · G. Notas en MIDI.
const CHORDS = [
  { root: 45, arp: [57, 60, 64, 69, 72, 76] },
  { root: 45, arp: [57, 60, 64, 69, 72, 76] },
  { root: 41, arp: [53, 57, 60, 65, 69, 72] },
  { root: 43, arp: [55, 59, 62, 67, 71, 74] },
];
const ARP = [0, 2, 3, 1, 2, 3, 4, 2, 0, 2, 3, 1, 5, 4, 3, 2];
const ARP_B = [0, 3, 2, 4, 1, 3, 5, 3, 0, 3, 2, 4, 5, 3, 4, 1];
// motivo de "datos": pitidos cortos y agudos, muy bajos de volumen
const BLIPS = [1, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0, 1, 1, 0, 1, 0];

export class Music {
  constructor(sound) {
    this.s = sound;
    this.on = false;
    this.timer = 0;
    this.bar = 0;
    this.next = 0;
    this.nodes = null;
  }

  _build() {
    const ctx = this.s.ctx;
    const bus = ctx.createGain();
    bus.gain.value = 0;
    bus.connect(this.s.master);
    // todo lo que no es bombo pasa por "duck": se agacha con cada golpe (el bombeo del tecno)
    const duck = ctx.createGain();
    duck.connect(bus);
    const arpF = ctx.createBiquadFilter();
    arpF.type = 'lowpass'; arpF.frequency.value = 700; arpF.Q.value = 7;
    const delay = ctx.createDelay(1);
    delay.delayTime.value = STEP * 3;
    const fb = ctx.createGain();
    fb.gain.value = 0.38;
    const wet = ctx.createGain();
    wet.gain.value = 0.45;
    arpF.connect(duck);
    arpF.connect(delay); delay.connect(fb); fb.connect(delay); delay.connect(wet); wet.connect(duck);
    const bassF = ctx.createBiquadFilter();
    bassF.type = 'lowpass'; bassF.frequency.value = 420; bassF.Q.value = 5;
    bassF.connect(duck);
    const padF = ctx.createBiquadFilter();
    padF.type = 'lowpass'; padF.frequency.value = 900; padF.Q.value = 0.7;
    padF.connect(duck);
    this.nodes = { bus, duck, arpF, bassF, padF };
  }

  start() {
    const ctx = this.s.ctx;
    if (!ctx || this.on) return;
    if (!this.nodes) this._build();
    this.on = true;
    const now = ctx.currentTime;
    if (this.next < now + 0.05) { this.next = now + 0.12; this.bar = 0; }
    this.nodes.bus.gain.cancelScheduledValues(now);
    this.nodes.bus.gain.setTargetAtTime(LEVEL, now, 0.25);
    const tick = () => { while (this.on && this.next < ctx.currentTime + 1.4) { this._bar(this.bar++, this.next); this.next += BAR; } };
    tick();
    this.timer = setInterval(tick, 200);
  }

  stop() {
    if (!this.on) return;
    this.on = false;
    clearInterval(this.timer);
    const now = this.s.ctx.currentTime;
    this.nodes.bus.gain.cancelScheduledValues(now);
    this.nodes.bus.gain.setTargetAtTime(0, now, 0.18);
  }

  // --- instrumentos
  _osc(type, freq, t, dur, gain, dest, { attack = 0.004, detune = 0, slideTo = null } = {}) {
    const ctx = this.s.ctx;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    o.detune.value = detune;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(dest);
    o.start(t);
    o.stop(t + dur + 0.03);
  }
  _noise(t, dur, gain, type, freq, q, dest) {
    const ctx = this.s.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.s.noise;
    const f = ctx.createBiquadFilter();
    f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(dest);
    src.start(t, Math.random() * 1.5);
    src.stop(t + dur + 0.03);
  }

  // Un compás. La forma: 4 de entrada (arpegio solo), 4 sumando bajo y platillos,
  // 16 completos, 4 de pausa sin bombo y 4 completos; después vuelve al compás 8.
  _bar(n, t0) {
    const N = this.nodes;
    const pos = n < 32 ? n : 8 + ((n - 8) % 24);
    const full = (pos >= 8 && pos < 24) || pos >= 28;
    const brk = pos >= 24 && pos < 28;
    const bass = pos >= 4 && !brk;
    const hats = pos >= 4;
    const ch = CHORDS[n % 4];
    const arp = Math.floor(pos / 4) % 2 ? ARP_B : ARP;

    // el filtro del arpegio se abre y se cierra despacio
    const open = brk ? 3400 : 950 + 2000 * (0.5 - 0.5 * Math.cos((pos / 8) * Math.PI));
    N.arpF.frequency.setTargetAtTime(open, t0, 0.6);

    // colchón
    for (const [i, m] of [ch.arp[0], ch.arp[1], ch.arp[2]].entries()) {
      this._osc('sawtooth', hz(m), t0, BAR * 1.02, 0.06, N.padF, { attack: 0.35, detune: i % 2 ? 7 : -7 });
    }

    for (let s = 0; s < 16; s++) {
      const t = t0 + s * STEP;
      const beat = s % 4 === 0;
      if (full && beat) {
        // bombo: senoidal que cae de tono
        this._osc('sine', 150, t, 0.26, 0.85, N.bus, { attack: 0.002, slideTo: 44 });
        N.duck.gain.setValueAtTime(0.4, t);
        N.duck.gain.linearRampToValueAtTime(1, t + STEP * 2.2);
      }
      if (full && (s === 4 || s === 12)) this._noise(t, 0.13, 0.3, 'bandpass', 1500, 0.9, N.bus); // palmas
      if (hats) {
        if (s % 4 === 2) this._noise(t, 0.07, 0.07, 'highpass', 6500, 0.7, N.bus); // platillo abierto, a contratiempo
        else if (s % 2 === 1 && full) this._noise(t, 0.025, 0.035, 'highpass', 8000, 0.7, N.bus);
      }
      if (bass && !beat) {
        // bajo rodante en las semicorcheas que deja libres el bombo
        const up = (s === 7 || s === 15) ? 12 : 0;
        this._osc('sawtooth', hz(ch.root - 12 + up), t, STEP * 0.92, 0.42, N.bassF, { attack: 0.003 });
      }
      // arpegio
      this._osc('square', hz(ch.arp[arp[s]]), t, STEP * 0.85, 0.12, N.arpF, { attack: 0.003 });
      // pitidos de datos en la pausa y cada cuatro compases
      if ((brk || pos % 4 === 3) && BLIPS[s]) this._osc('sine', hz(ch.arp[5] + 12), t, 0.045, 0.02, N.duck, { attack: 0.002 });
    }
  }
}
