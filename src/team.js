import { Enemy } from './enemies.js';
import { clamp, lerp, gauss } from './noise.js';

// Equipos y radio.
// - Tus compañeros son tiradores con IA en sus propios nidos. Buscan enemigos y te cantan por radio
//   dónde están; también disparan, y pueden caer.
// - Cada equipo habla en su frecuencia. La tuya la conocés. La enemiga hay que encontrarla
//   barriendo el dial: mientras escuchás al enemigo, no escuchás a tu equipo.

export const STEP = 0.025; // MHz por clic del dial
export const F_MIN = 40, F_MAX = 60;
const TAU = Math.PI * 2;
const WINDS = ['norte', 'noreste', 'este', 'sureste', 'sur', 'suroeste', 'oeste', 'noroeste'];
const wind8 = (az) => WINDS[Math.round((((az % TAU) + TAU) % TAU) / (Math.PI / 4)) % 8];
const deg3 = (az) => String(Math.round((((az * 180) / Math.PI) % 360 + 360) % 360) % 360).padStart(3, '0');
const roundTo = (v, n) => Math.round(v / n) * n;
export const fmtFreq = (f) => f.toFixed(3).replace('.', ',');

// ---------------------------------------------------------------- compañero
export class Ally extends Enemy {
  constructor(g, spot, i) {
    super(g, spot, i);
    this.ally = true;
    this.name = `Zorro ${i + 2}`; // vos sos Zorro 1
    this.glint.visible = false;
    this.know = []; // cuánto tiene ubicado a cada enemigo (0..1)
    this.called = [];
    this.fireAt = Infinity;
    this.lastShotT = -99;
    this.heardAt = -99;
    this.underFireAt = -99;
    this.saidShot = false;
  }
  think() {}
  onPlayerShot() {}
  onNearMiss() {}
  onPlayerMoved() {}
  updateVisual(dt) {
    if (this.dead) return;
    if (this.rifleKick > 0) {
      this.rifleKick = Math.max(0, this.rifleKick - dt);
      this.grp.rotation.x = (this.grp.userData.baseX ??= this.grp.rotation.x) - this.rifleKick * 0.15;
      this.grp.updateMatrixWorld(true);
      this._updateBoxes();
    }
  }
}

// Nidos de los compañeros: al azar, a unos cientos de metros de vos, lejos de los enemigos
// y, si se puede, con vista a alguno.
export function pickAllySpots(g, count, enemySpots) {
  if (count <= 0) return [];
  const w = g.world, r = g.rand, A = w.area;
  const P = g.player.eyeTrue();
  const urban = g.biome.id === 'urbano';
  const [, rMax] = g.rangeBand();
  const dMax = clamp(rMax * 0.7, 450, 800);
  const eyes = enemySpots.map((s) => [s.x, w.toTrueY(s.x, s.g + 0.3, s.z), s.z]);
  const cx = enemySpots.reduce((a, s) => a + s.x, 0) / enemySpots.length, cz = enemySpots.reduce((a, s) => a + s.z, 0) / enemySpots.length;
  const cands = [];
  for (let i = 0; i < 500 && cands.length < 60; i++) {
    const a = r() * TAU, d = lerp(250, dMax, r());
    let x = P[0] + Math.sin(a) * d, z = P[2] - Math.cos(a) * d;
    if (urban) {
      const b = w.roofAt(x, z);
      if (!b || b.y1 - b.y0 < 9) { if (r() < 0.8) continue; } else ({ x, z } = w.snapNest(x, z, [cx, cz]));
    }
    if (x < A.x0 || x > A.x1 || z < A.z0 || z > A.z1) continue;
    if (w.terrainH(x, z) < w.waterLevel + 0.5) continue;
    if (!w.roofAt(x, z) && w.slope(x, z) > 0.5) continue;
    if (enemySpots.some((s) => Math.hypot(s.x - x, s.z - z) < 300)) continue;
    const gnd = w.groundH(x, z);
    const eye = [x, w.toTrueY(x, gnd + 0.3, z), z];
    let sees = 0, best = null, bd = Infinity;
    enemySpots.forEach((s, k) => {
      const de = Math.hypot(s.x - x, s.z - z);
      if (de > 1250) return;
      if (w.los(eye, eyes[k]) > 0.2) { sees++; if (de < bd) { bd = de; best = s; } }
    });
    const tgt = best || { x: cx, z: cz };
    cands.push({ x, z, g: gnd, dist: Math.hypot(P[0] - x, P[2] - z), yaw: Math.atan2(tgt.x - x, -(tgt.z - z)), T: 1, score: sees * 1.2 + w.coverAt(x, z) * 0.5 + r() * 0.6 });
  }
  cands.sort((a, b) => b.score - a.score);
  const out = [];
  for (const c of cands) {
    if (out.length >= count) break;
    if (out.some((o) => Math.hypot(o.x - c.x, o.z - c.z) < 150)) continue;
    out.push(c);
  }
  return out;
}

// ---------------------------------------------------------------- radio
export class Radio {
  constructor(g) {
    this.g = g;
    const r = g.rand;
    const ch = () => Math.round((F_MIN + 1 + r() * (F_MAX - F_MIN - 2)) / STEP) * STEP;
    this.team = ch();
    do this.enemy = ch(); while (Math.abs(this.enemy - this.team) < 2.5);
    // otras emisoras que también mueven la aguja
    this.decoys = [];
    for (const text of ['♪ … música lejana … ♪', '· — · · — · (baliza)']) {
      let f;
      do f = ch(); while ([this.team, this.enemy, ...this.decoys.map((d) => d.f)].some((o) => Math.abs(o - f) < 1.5));
      this.decoys.push({ f, text, said: -99 });
    }
    this.freq = this.team;
    this.enemyKnown = null;
    this.log = [];
    this.queue = { team: [], enemy: [] };
    this.tx = { team: null, enemy: null };
    this.rx = null; // transmisión que se está recibiendo
    this.signal = 0;
    this.heard = { team: 0, enemy: 0 };
  }

  get onTeam() { return Math.abs(this.freq - this.team) < 1e-6; }
  get onEnemy() { return Math.abs(this.freq - this.enemy) < 1e-6; }

  say(side, who, text, { delay = 0, onHeard = null } = {}) {
    const q = this.queue[side];
    q.push({ at: this.g.time + delay, who, text, onHeard });
    q.sort((m, n) => m.at - n.at); // un mensaje demorado no frena a los que salen ya
  }
  note(text) { this._push('sys', text, 1); }

  tune(n) {
    this.freq = clamp(Math.round((this.freq + n * STEP) / STEP) * STEP, F_MIN, F_MAX);
    this.g.sound.radioTick();
  }
  // vuelve a la frecuencia del equipo; si ya estás ahí y encontraste la enemiga, salta a esa
  toggle() {
    if (!this.onTeam) this.freq = this.team;
    else if (this.enemyKnown != null) this.freq = this.enemyKnown;
    this.g.sound.radioTick();
  }

  // 1 = se entiende todo; a un clic de distancia ya se pierde casi la mitad
  clarity(side) {
    const f = side === 'team' ? this.team : this.enemy;
    return clamp(1 - Math.abs(this.freq - f) / 0.06, 0, 1);
  }

  update(dt) {
    const g = this.g, t = g.time;
    const near = (f, wdt = 0.6) => clamp(1 - Math.abs(this.freq - f) / wdt, 0, 1);
    let sig = 0;
    for (const side of ['team', 'enemy']) {
      const q = this.queue[side];
      let tx = this.tx[side];
      if (!tx && q.length && q[0].at <= t) {
        const m = q.shift();
        const full = `${m.who}: ${m.text}`;
        tx = this.tx[side] = { ...m, side, full, t0: t, dur: 0.9 + full.length * 0.045, got: '', n: 0, clear: 0, any: false };
      }
      const f = side === 'team' ? this.team : this.enemy;
      sig = Math.max(sig, near(f) ** 2 * (tx ? 1 : 0.22)); // portadora débil aunque nadie hable
      if (!tx) continue;
      const c = this.clarity(side);
      const want = Math.min(tx.full.length, Math.floor(((t - tx.t0) / tx.dur) * tx.full.length));
      while (tx.n < want) {
        const chr = tx.full[tx.n++];
        if (chr === ' ') tx.got += ' ';
        else if (c > 0 && g.rand() < c) { tx.got += chr; tx.clear++; } else tx.got += c > 0 ? '·' : ' ';
      }
      if (c > 0) {
        if (!tx.any) { tx.any = true; g.sound.radioOpen(); }
        this.rx = tx;
      }
      if (t - tx.t0 >= tx.dur) {
        this.tx[side] = null;
        if (this.rx === tx) this.rx = null;
        const frac = tx.clear / tx.full.replace(/ /g, '').length;
        if (tx.any && frac > 0.12) {
          this._push(side, tx.got.replace(/\s+/g, ' ').trim(), frac);
          this.heard[side]++;
          if (frac >= 0.6 && tx.onHeard) tx.onHeard();
          if (side === 'enemy' && frac >= 0.7 && this.enemyKnown == null) {
            this.enemyKnown = this.enemy;
            this.note(`Frecuencia enemiga encontrada: ${fmtFreq(this.enemy)} MHz. Con V saltás entre esa y la de tu equipo.`);
          }
        }
      }
    }
    for (const d of this.decoys) {
      sig = Math.max(sig, near(d.f) ** 2 * 0.55);
      if (Math.abs(this.freq - d.f) < 1e-6 && t - d.said > 25) { d.said = t; this._push('otro', d.text, 1); }
    }
    this.signal += (sig - this.signal) * Math.min(1, dt * 8);
  }

  _push(side, text, frac) {
    this.log.push({ t: this.g.time, side, text, frac });
    if (this.log.length > 40) this.log.shift();
  }
}

// ---------------------------------------------------------------- lógica de equipo
export class Team {
  constructor(g, allies) {
    this.g = g;
    this.allies = allies;
    this.radio = new Radio(g);
    this.acc = 0;
    this.kills = { player: 0, allies: 0 };
    const w = g.world, r = g.rand, R = this.radio;
    // vista entre cada compañero y cada enemigo (nadie se mueve: se calcula una vez)
    this.los = allies.map((a) => g.enemies.map((e) => (Math.hypot(a.x - e.x, a.z - e.z) < 1300 ? w.los(a.eyeTrue(), e.eyeTrue()) : 0)));
    for (const a of allies) { a.know = g.enemies.map(() => 0); a.called = g.enemies.map(() => 0); }
    g.enemies.forEach((e, i) => {
      e.cs = `Lince ${i + 1}`;
      e.knowAlly = allies.map(() => 0);
      e.saidAlly = allies.map(() => false);
      e.lastShotT = -99;
      e.shotsAlly = 0;
      e.nextCheck = 40 + r() * 35 + i * 9;
      R.say('enemy', e.cs, `en posición. Cubro hacia el ${wind8(e.bearingTo(g.player.eyeTrue()))}.`, { delay: 9 + i * 7 + r() * 6 });
    });
    R.note(`Radio en ${fmtFreq(R.team)} MHz, la frecuencia de tu equipo.`);
    allies.forEach((a, k) => {
      const { az, dist } = this.rel([a.x, 0, a.z]);
      R.say('team', a.name, `en posición. Estoy a ${roundTo(dist, 10)} m de vos, rumbo ${deg3(az)}.`, { delay: 3 + k * 5 });
    });
    if (!allies.length) R.note('Estás solo: no hay compañeros en esta frecuencia. Probá buscar la del enemigo con F y G.');
  }

  // rumbo y distancia de un punto vistos desde tu nido
  rel(p) {
    const pe = this.g.player.eyeTrue();
    return { az: Math.atan2(p[0] - pe[0], -(p[2] - pe[2])), dist: Math.hypot(p[0] - pe[0], p[2] - pe[2]) };
  }

  update(dt) {
    this.radio.update(dt);
    this.acc += dt;
    while (this.acc >= 0.5) { this.acc -= 0.5; this.step(0.5); }
  }

  step(dt) {
    const g = this.g, t = g.time, r = g.rand, R = this.radio;
    const pe = g.player.eyeTrue();
    const liveE = g.enemies.filter((e) => !e.dead);

    // --- lo que dice el enemigo sobre vos (lo podés interceptar)
    for (const e of g.enemies) {
      if (e.dead) {
        if (!e.saidDead) {
          e.saidDead = true;
          const o = liveE[0];
          if (o) R.say('enemy', o.cs, `${e.cs} no contesta. Atentos.`, { delay: 5 + r() * 4 });
          const a = this.allies.find((x) => !x.dead);
          if (a && e.killedBy === 'player' && r() < 0.7) R.say('team', a.name, 'buen tiro. Uno menos.', { delay: 2 + r() * 2 });
        }
        continue;
      }
      const d = Math.hypot(pe[0] - e.x, pe[2] - e.z), brg = e.bearingTo(pe);
      if (e.shots + e.shotsAlly > (e.seenShots || 0)) { // disparó (a vos o a un compañero)
        const atPlayer = e.shots > (e.seenShotsP || 0);
        e.seenShots = e.shots + e.shotsAlly; e.seenShotsP = e.shots;
        e.lastShotT = t;
        if (atPlayer && r() < 0.6) R.say('enemy', e.cs, r() < 0.5 ? 'disparo hecho. Corrijo.' : 'disparo hecho. Sigo sobre él.', { delay: 1.5 });
        this.heardShot(e);
      }
      if (!e.saidMove && e.detect >= 0.45) {
        e.saidMove = true;
        R.say('enemy', e.cs, `movimiento, rumbo ${deg3(brg)}, unos ${roundTo(d, 50)} m. Lo estoy mirando.`);
      } else if (e.saidMove && e.detect < 0.15) e.saidMove = false;
      if (e.state === 'engage' && !e.saidEng) {
        e.saidEng = true;
        R.say('enemy', e.cs, `lo tengo, rumbo ${deg3(brg)}. Tiro en cuanto pueda.`);
      } else if (e.state !== 'engage') e.saidEng = false;
      if (t > e.nextCheck) {
        e.nextCheck = t + 40 + r() * 35;
        R.say('enemy', e.cs, e.alert > 0.3 ? `sigo buscando hacia el ${wind8(e.suspectYaw)}.` : 'sin novedad.');
      }
    }

    // --- compañeros contra enemigos
    this.allies.forEach((a, k) => {
      if (a.dead) return;
      let target = null, td = Infinity;
      g.enemies.forEach((e, i) => {
        if (e.dead) return;
        const T = this.los[k][i];
        if (T <= 0.05) return;
        const d = Math.hypot(a.x - e.x, a.z - e.z), k13 = Math.pow(700 / d, 1.3);
        a.know[i] = Math.min(1.2, a.know[i] + dt * 0.012 * k13 * T * (t - e.lastShotT < 12 ? 5 : 1));
        e.knowAlly[k] = Math.min(1.2, e.knowAlly[k] + dt * 0.004 * k13 * T * g.diff.detect * (t - a.lastShotT < 12 ? 6 : 1));
        if (a.know[i] >= 1) {
          if (!a.called[i]) {
            a.called[i] = t;
            this.callout(a, e, false);
            a.fireAt = Math.min(a.fireAt, t + 8 + r() * 5);
          } else if (t - a.called[i] > 55) { a.called[i] = t; this.callout(a, e, true); }
          if (d < td) { td = d; target = e; }
        }
        // el enemigo ubicó a tu compañero
        if (e.knowAlly[k] >= 1 && e.state !== 'engage') {
          if (!e.saidAlly[k]) {
            e.saidAlly[k] = true;
            R.say('enemy', e.cs, `otro tirador, rumbo ${deg3(e.bearingTo([a.x, 0, a.z]))}, unos ${roundTo(d, 50)} m.`);
            e.allyFireAt = t + 6 + r() * 4;
          }
          if (t >= e.allyFireAt) this.enemyFires(e, a, k, d);
        }
      });
      if (target && t >= a.fireAt) this.allyFires(a, k, target, td);
    });
  }

  // El compañero te canta dónde está el enemigo, visto desde TU nido. Si lo escuchás, queda marcado.
  callout(a, e, repeat) {
    const g = this.g, r = g.rand, w = g.world;
    const c = e.centerSurf();
    const d0 = this.rel(c).dist;
    const p = [c[0] + gauss(r) * d0 * 0.012, 0, c[2] + gauss(r) * d0 * 0.012];
    p[1] = w.toTrueY(p[0], w.groundH(p[0], p[2]) + 0.25, p[2]);
    const { az, dist } = this.rel(p);
    this.radio.say('team', a.name, `${repeat ? 'repito: ' : ''}tirador enemigo a la vista. Desde tu posición: rumbo ${deg3(az)}, ${roundTo(dist, 10)} m.`, {
      onHeard: () => { if (!e.dead) g.addRadioPin(p, e, a.name); },
    });
  }

  // Un compañero que no ve al tirador igual escucha el disparo y te pasa un rumbo aproximado.
  heardShot(e) {
    const g = this.g, t = g.time, r = g.rand;
    this.allies.forEach((a, k) => {
      if (a.dead || t - a.heardAt < 25) return;
      const i = g.enemies.indexOf(e);
      if (this.los[k][i] > 0.05) { a.know[i] = Math.min(1.2, a.know[i] + 0.3); return; }
      a.heardAt = t;
      const { az, dist } = this.rel([e.x, 0, e.z]);
      this.radio.say('team', a.name, `disparo enemigo. No lo veo. Desde vos: rumbo ${deg3(az + gauss(r) * 0.14)} más o menos, entre ${roundTo(dist * 0.75, 50)} y ${roundTo(dist * 1.25, 50)} m.`, { delay: 2 + r() * 2 });
    });
  }

  allyFires(a, k, e, d) {
    const g = this.g, t = g.time, r = g.rand, R = this.radio;
    a.fireAt = t + 9 + r() * 5;
    a.lastShotT = t;
    if (!a.saidShot) { a.saidShot = true; R.say('team', a.name, 'tengo tiro. Disparo.'); }
    const mz = a.muzzleTrue();
    g.fx.flash(mz, 0.5);
    const f = [Math.sin(a.yaw), 0, -Math.cos(a.yaw)];
    g.fx.puff([mz[0] + f[0] * 0.8, mz[1] - 0.2, mz[2] + f[2] * 0.8], { color: g.biome.dust, size: g.biome.id === 'desierto' ? 2.6 : 1.5, life: 2.2, rise: 0.4, opacity: 0.45, grow: 2.4 });
    a.rifleKick = 0.25;
    g.onAllyShot(a);
    // cada disparo lo delata ante quien lo pueda ver
    g.enemies.forEach((o, i) => {
      if (o.dead || this.los[k][i] <= 0.05) return;
      o.knowAlly[k] = Math.min(1.2, o.knowAlly[k] + 0.35 * Math.pow(800 / Math.hypot(a.x - o.x, a.z - o.z), 0.8));
    });
    const hit = r() < clamp(0.38 * (600 / d), 0.08, 0.42);
    g.events.push({
      at: t + d / 700,
      fn: () => {
        if (e.dead || a.dead) return;
        if (hit) {
          this.kills.allies++;
          g.onEnemyDown(e, a);
          R.say('team', a.name, 'blanco abatido.', { delay: 1 });
        } else if (r() < 0.5) R.say('team', a.name, 'erré. Corrijo.', { delay: 1 });
      },
    });
  }

  enemyFires(e, a, k, d) {
    const g = this.g, t = g.time, r = g.rand, R = this.radio;
    e.allyFireAt = t + lerp(g.diff.interval[0], g.diff.interval[1], r()) + 2;
    e.shotsAlly++;
    const mz = e.muzzleTrue();
    g.fx.flash(mz, 0.5);
    if (!e.suppressed) g.fx.puff([mz[0], mz[1] - 0.2, mz[2]], { color: g.biome.dust, size: g.biome.id === 'desierto' ? 3.2 : 1.8, life: 2.6, rise: 0.4, opacity: 0.55, grow: 2.5 });
    e.rifleKick = 0.25;
    const pe = g.player.eyeTrue();
    g.onEnemyShot(e, Math.hypot(pe[0] - e.x, pe[2] - e.z));
    const hit = r() < clamp(0.4 * (500 / d), 0.06, 0.4) * (g.diff.id === 'asistida' ? 0.75 : 1);
    g.events.push({
      at: t + d / 700,
      fn: () => {
        if (a.dead) return;
        if (hit) {
          a.die();
          R.note(`${a.name} no responde.`);
          g.onAllyDown(a, e);
          const o = g.enemies.find((x) => !x.dead);
          if (o) R.say('enemy', e.dead ? o.cs : e.cs, 'tirador abatido. Queda otro.', { delay: 2 });
        } else {
          a.know[g.enemies.indexOf(e)] = Math.min(1.2, a.know[g.enemies.indexOf(e)] + 0.4);
          if (t - a.underFireAt > 20) { a.underFireAt = t; R.say('team', a.name, 'me están tirando. Sigo en posición.', { delay: 0.5 }); }
        }
      },
    });
  }
}
