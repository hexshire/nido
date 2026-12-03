import * as THREE from 'three';
import * as B from './ballistics.js';
import { patchMaterial } from './shaders.js';
import { $, fmt, fmtInt, log } from './ui.js';
import { lerp, clamp } from './noise.js';

const MIL = 0.001;
const DISTS = [300, 600, 900];
const SIZES = [1.0, 1.3, 1.6];
const OFFS = [
  [-0.12, -0.08, -0.16, -0.04, -0.2, -0.24],
  [0.07, 0.03, 0.11, 0.15, -0.01, 0.19],
  [-0.03, 0.01, -0.07, 0.05, -0.11, 0.09],
];

// Busca un nido con vista limpia a tres placas de acero (300, 600 y 900 m).
export function findTutorialLayout(world) {
  const zn = world.playerZone;
  for (let tries = 0; tries < 500; tries++) {
    const x = lerp(-420, 420, Math.random()), z = lerp(zn.z0 + 120, zn.z0 + 440, Math.random());
    if (world.roofAt(x, z) || world.terrainH(x, z) < world.waterLevel + 0.5 || world.slope(x, z) > 0.35) continue;
    const gnd = world.groundH(x, z);
    const yaw = Math.atan2(0 - x, -(-680 - z));
    const eye = [x, gnd + 0.32, z];
    const plates = [];
    for (let k = 0; k < 3; k++) {
      let found = null;
      for (const o of OFFS[k]) {
        const a = yaw + o;
        const px = x + Math.sin(a) * DISTS[k], pz = z - Math.cos(a) * DISTS[k];
        if (Math.abs(px) > 1080 || Math.abs(pz) > 1080) continue;
        if (world.terrainH(px, pz) < world.waterLevel + 0.5 || world.slope(px, pz) > 0.4) continue;
        const g = world.groundH(px, pz);
        for (const h of [1.1, 1.7, 2.5]) {
          const s = SIZES[k];
          const ok = [[0, 0], [-0.35, -0.35], [0.35, -0.35]].every(([dx, dy]) =>
            world.los(eye, [px + Math.cos(a) * dx * s, g + h + dy * s, pz + Math.sin(a) * dx * s], { step: 3, ignoreNear: [x, z] }) > 0.95);
          if (ok) { found = { x: px, z: pz, g, h, size: s }; break; }
        }
        if (found) break;
      }
      if (!found) break;
      plates.push(found);
    }
    if (plates.length === 3) return { nest: { ok: true, x, z, gnd, viewPct: 1, cover: world.coverAt(x, z), pts: [] }, yaw, plates };
  }
  return null;
}

// Placa de acero colgada de un pórtico. Suena y se hamaca cuando le pegás.
class Plate {
  constructor(G, spec, i, nest) {
    this.G = G;
    this.i = i;
    Object.assign(this, spec);
    this.isPlate = true;
    this.hits = 0;
    const steel = patchMaterial(new THREE.MeshLambertMaterial({ color: 0xe8622c, emissive: 0x220a00 }));
    const white = patchMaterial(new THREE.MeshLambertMaterial({ color: 0xf2efe6 }));
    const wood = patchMaterial(new THREE.MeshLambertMaterial({ color: 0xcfc6b2 }));
    this.steel = steel;
    const grp = new THREE.Group();
    const s = spec.size;
    const top = spec.h + s / 2 + 0.08;
    for (const side of [-1, 1]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, top + 0.6, 6), wood);
      post.position.set(side * (s / 2 + 0.25), (top + 0.6) / 2 - 0.5, 0);
      grp.add(post);
    }
    const bar = new THREE.Mesh(new THREE.BoxGeometry(s + 0.7, 0.07, 0.07), wood);
    bar.position.y = top + 0.04;
    grp.add(bar);
    this.pivot = new THREE.Group();
    this.pivot.position.y = top;
    const plate = new THREE.Mesh(new THREE.BoxGeometry(s, s, 0.05), steel);
    plate.position.y = -s / 2 - 0.08;
    const dot = new THREE.Mesh(new THREE.BoxGeometry(s * 0.22, s * 0.22, 0.056), white);
    dot.position.y = -s / 2 - 0.08;
    this.pivot.add(plate, dot);
    grp.add(this.pivot);
    this.theta = Math.atan2(nest.x - spec.x, nest.z - spec.z);
    grp.position.set(spec.x, spec.g, spec.z);
    grp.rotation.y = this.theta;
    G.scene.add(grp);
    this.grp = grp;
    this.center = [spec.x, spec.g + spec.h, spec.z];
    this.n = [Math.sin(this.theta), 0, Math.cos(this.theta)];
    this.r = [Math.cos(this.theta), 0, -Math.sin(this.theta)];
    this.swing = 0;
    this.swingV = 0;
    this.flash = 0;
  }

  centerTrue() {
    const w = this.G.world;
    return [this.center[0], w.toTrueY(this.center[0], this.center[1], this.center[2]), this.center[2]];
  }

  // Cruza el plano de la placa? Guarda por dónde pasó (para decirte cuánto corregir).
  hitTest(a, b, shotRec) {
    const w = this.G.world, c = this.center, n = this.n;
    const A = [a[0], w.toSurfY(a[0], a[1], a[2]), a[2]];
    const Bs = [b[0], w.toSurfY(b[0], b[1], b[2]), b[2]];
    const da = (A[0] - c[0]) * n[0] + (A[2] - c[2]) * n[2];
    const db = (Bs[0] - c[0]) * n[0] + (Bs[2] - c[2]) * n[2];
    if (da < 0 || db > 0) return null;
    const t = da / (da - db);
    const P = [A[0] + (Bs[0] - A[0]) * t, A[1] + (Bs[1] - A[1]) * t, A[2] + (Bs[2] - A[2]) * t];
    const lx = (P[0] - c[0]) * this.r[0] + (P[2] - c[2]) * this.r[2];
    const ly = P[1] - c[1];
    if (Math.abs(lx) > 40 || Math.abs(ly) > 40) return null;
    if (shotRec) { shotRec.cross ??= {}; shotRec.cross[this.i] ??= { lx, ly }; }
    return Math.abs(lx) < this.size / 2 && Math.abs(ly) < this.size / 2 ? t : null;
  }

  onHit() {
    this.hits++;
    this.swingV += 3;
    this.flash = 1;
  }

  update(dt) {
    this.swingV += (-this.swing * 28 - this.swingV * 1.2) * dt;
    this.swing += this.swingV * dt;
    this.pivot.rotation.x = -this.swing * 0.35;
    if (this.flash > 0) {
      this.flash = Math.max(0, this.flash - dt * 1.5);
      this.steel.emissive.setRGB(0.13 + this.flash * 0.8, 0.04 + this.flash * 0.7, this.flash * 0.5);
    }
  }

  dispose() { this.G.scene.remove(this.grp); }
}

export class Tutorial {
  constructor(G, layout, hooks) {
    this.G = G;
    this.layout = layout;
    this.hooks = hooks;
    this.plates = layout.plates.map((p, i) => new Plate(G, p, i, layout.nest));
    G.extraTargets = this.plates;
    this.panel = $('#tut');
    this.panel.hidden = false;
    this.steps = this._steps();
    this.i = -1;
    this.go(0);
  }

  get step() { return this.steps[this.i]; }

  dist(k) {
    const P = this.G.player.eyeTrue(), c = this.plates[k].centerTrue();
    return Math.hypot(c[0] - P[0], c[1] - P[1], c[2] - P[2]);
  }

  // Cuántos mil hay entre el centro de la cruz y un punto.
  aimOff(p) {
    const cam = this.G.camera;
    const f = new THREE.Vector3(0, 0, -1).applyQuaternion(cam.quaternion);
    const P = this.G.player.eyeTrue();
    const d = new THREE.Vector3(p[0] - P[0], p[1] - P[1], p[2] - P[2]).normalize();
    return f.angleTo(d) / MIL;
  }

  solution(k) {
    const G = this.G, st = G.stats, P = G.player.eyeTrue(), c = this.plates[k].centerTrue();
    const dx = c[0] - P[0], dy = c[1] - P[1], dz = c[2] - P[2];
    return B.solve(st.load, G.atm, {
      range: Math.hypot(dx, dy, dz), azimuth: Math.atan2(dx, -dz), incline: Math.atan2(dy, Math.hypot(dx, dz)),
      latitude: G.biome.latitude, wind: [G.kestrel.wx, G.kestrel.wz], zero: st.zero, sightH: st.sightH,
    });
  }

  markPlate(k) {
    const c = this.plates[k].centerTrue();
    const s = this.plates[k].size;
    this.G.marks = [{ p: [c[0], c[1] + s / 2 + 1.2 * (1 + k * 0.6), c[2]], label: `${DISTS[k]} m` }];
  }

  go(i) {
    this.i = i;
    this.t = 0;
    this.doneT = -1;
    this.ready = false;
    this.hold = 0;
    this.missMsg = '';
    this.step.enter?.();
    this.render();
  }

  next() {
    const s = this.step;
    if (!s.space || this.t < (s.minT ?? 0.6)) return;
    if (s.check && !this.ready) return;
    this.advance();
  }

  advance() {
    this.G.sound.beep();
    if (this.i + 1 < this.steps.length) this.go(this.i + 1);
    else this.hooks.finish();
  }

  update(dt) {
    this.t += dt;
    for (const p of this.plates) p.update(dt);
    const s = this.step;
    if (s.space) {
      if (s.check && !this.ready && s.check(dt)) { this.ready = true; this.render(); }
      return;
    }
    if (this.doneT < 0 && s.check && s.check(dt)) {
      this.doneT = this.t;
      this.render();
    }
    if (this.doneT >= 0 && this.t - this.doneT > (s.after ?? 1.2)) this.advance();
  }

  render() {
    const s = this.step;
    let foot = '';
    if (this.doneT >= 0) foot = '<div class="tut-ok">Bien hecho</div>';
    else if (s.space) foot = s.check && !this.ready ? `<div class="tut-hint">${s.waitText || 'Hacelo y después apretá Espacio'}</div>` : '<div class="tut-go"><kbd>Espacio</kbd> para seguir</div>';
    this.panel.innerHTML = `<div class="t">Escuela de tiro · paso ${this.i + 1} de ${this.steps.length}</div>
      <h3>${s.title}</h3><p>${s.text()}</p>${this.missMsg ? `<p class="tut-miss">${this.missMsg}</p>` : ''}${foot}`;
  }

  // Al terminar el vuelo de una bala propia: si no pegó, decir cuánto corregir.
  onShotEnd(rec) {
    const k = this.step.target;
    if (k == null || rec.hitPlate === k) return;
    const st = this.G.stats;
    const clickMil = st.scope.unit === 'mil' ? st.scope.click : st.scope.click * B.MOA_IN_MIL;
    const d = this.dist(k);
    let dx, dy;
    if (!(rec.cross && rec.cross[k]) && rec.shot) {
      // pegó en el suelo antes: seguir la trayectoria (sin chocar) hasta la placa para saber por dónde habría pasado
      const sh = rec.shot;
      for (let i = 0; i < 6000 && !(rec.cross && rec.cross[k]) && sh.t < 9; i++) {
        sh.step(0.001);
        this.plates[k].hitTest(sh.prev, sh.p, rec);
      }
    }
    const cr = rec.cross && rec.cross[k];
    if (cr) { dx = (cr.lx / d) / MIL; dy = (cr.ly / d) / MIL; }
    else if (rec.impact) {
      // cayó antes de llegar: medir el polvo en la retícula
      const P = this.G.player.eyeTrue(), c = this.plates[k].centerTrue(), p = rec.impact;
      const az = (v) => Math.atan2(v[0] - P[0], -(v[2] - P[2]));
      const el = (v) => Math.atan2(v[1] - P[1], Math.hypot(v[0] - P[0], v[2] - P[2]));
      let a = az(p) - az(c);
      a = Math.atan2(Math.sin(a), Math.cos(a));
      dx = a / MIL;
      dy = (el(p) - el(c)) / MIL;
    } else return;
    if (Math.abs(dx) > 12 || Math.abs(dy) > 12) {
      this.missMsg = `Ese tiro no fue a la placa de ${DISTS[k]} m: apuntá a la que marca el rombo.`;
      this.render();
      return;
    }
    const parts = [];
    const fix = [];
    if (Math.abs(dy) >= 0.05) {
      parts.push(`${fmt(Math.abs(dy), 1)} mil ${dy < 0 ? 'abajo' : 'arriba'}`);
      fix.push(`${dy < 0 ? '↑' : '↓'} ${Math.max(1, Math.round(Math.abs(dy) / clickMil))} clics`);
    }
    if (Math.abs(dx) >= 0.05) {
      parts.push(`${fmt(Math.abs(dx), 1)} mil a la ${dx < 0 ? 'izquierda' : 'derecha'}`);
      fix.push(`${dx < 0 ? '→' : '←'} ${Math.max(1, Math.round(Math.abs(dx) / clickMil))} clics`);
    }
    if (!parts.length) return;
    this.missMsg = `La bala pasó ${parts.join(' y ')} de la placa. Corregí la torreta: ${fix.join(', ')}.`;
    this.render();
  }

  onPlateHit(plate) {
    const G = this.G;
    plate.onHit();
    const d = this.dist(plate.i);
    G.sound.impact(d / G.atm.c, 'metal', 0.9);
    log(`¡Pegaste en la placa de ${DISTS[plate.i]} m!`, 'ok');
    this.missMsg = '';
  }

  dispose() {
    for (const p of this.plates) p.dispose();
    this.G.extraTargets = [];
    this.G.marks = [];
    this.panel.hidden = true;
  }

  _steps() {
    const G = this.G, T = this;
    const P = () => G.player;
    const kbd = (k) => `<kbd>${k}</kbd>`;
    let yawStart = null, moved = 0;
    const aimHold = (k, tol, dt) => {
      const c = T.plates[k].centerTrue();
      if (P().view !== 'scope' || T.aimOff(c) > tol) { T.hold = 0; return false; }
      T.hold += dt;
      return T.hold > 0.5;
    };
    const hitSince = (k) => { const h0 = T.plates[k].hits; return () => T.plates[k].hits > h0; };
    let hit;
    return [
      {
        title: 'Bienvenido a la escuela de tiro', space: true,
        text: () => `Vas a aprender a pegarle a placas de acero a 300, 600 y 900 metros, paso a paso. Acá nadie te dispara. Primero hacé clic en la pantalla para tomar el rifle.`,
      },
      {
        title: 'Mirá alrededor',
        enter: () => { yawStart = P().yaw; moved = 0; },
        check: () => { moved = Math.max(moved, Math.abs(P().yaw - yawStart) + Math.abs(P().pitch)); return moved > 0.08; },
        text: () => `Mové el mouse para apuntar. Estás acostado en tu nido: solo podés girar hacia adelante, un poco a cada lado.`,
      },
      {
        title: 'La mira telescópica',
        check: () => P().view === 'scope' && P().mag >= 14.9,
        text: () => `${kbd('Clic derecho')} (o ${kbd('Z')}) abre la mira. Con la ${kbd('rueda')} del mouse subí el aumento hasta <b>15×</b> o más. Lo ves abajo a la izquierda, en Óptica.`,
      },
      {
        title: 'Encontrá la placa de 300 m',
        enter: () => T.markPlate(0),
        check: (dt) => aimHold(0, 2.5, dt),
        text: () => `Hay tres placas naranjas con un cuadrado blanco en el medio. El rombo marca la de <b>300 m</b>. Poné el centro de la cruz sobre la placa.`,
      },
      {
        title: 'Medí la distancia',
        check: () => { const lr = P().lastRange; return lr && Math.abs(lr.dist - T.dist(0)) < 25; },
        text: () => `Con la cruz sobre la placa apretá ${kbd('L')}: el telémetro láser mide los metros. Aparece abajo a la izquierda, en <b>Telémetro</b>. Si te da otra distancia, le pegaste al piso o a una mata: apuntá bien a la placa.`,
      },
      {
        title: 'Hacé foco',
        check: () => Math.abs(P().focus - T.dist(0)) < 70,
        text: () => `Si el foco no coincide con la distancia, la imagen se ve borrosa (y en la vida real la cruz "se mueve" sobre el blanco). Con ${kbd('Q')} acercás el foco y con ${kbd('E')} lo alejás. Llevá el <b>Foco</b> a unos ${fmtInt(T.dist(0))} m.`,
      },
      {
        title: 'Cuánto cae la bala',
        check: () => { const s = T.solution(0); return s && Math.abs(P().elev - s.elevMil) < 0.25; },
        text: () => `La bala cae por la gravedad, así que hay que apuntar más arriba. Apretá ${kbd('Tab')}: la calculadora dice cuántos <b>mil</b> subir (1 mil = 1 metro a 1.000 m). Apretá ${kbd('Enter')} para cargarlo en la torreta de elevación.`,
      },
      {
        title: 'Respirá y disparale', target: 0,
        enter: () => { hit = hitSince(0); },
        check: () => hit(),
        text: () => `Cerrá la calculadora con ${kbd('Tab')}. Mantené ${kbd('Shift')} para contener la respiración: la cruz se queda quieta unos segundos. Con la cruz en el centro de la placa, ${kbd('clic izquierdo')}. Fijate si suena el "clang".`,
      },
      {
        title: 'La torreta a mano', target: 1,
        enter: () => { T.markPlate(1); hit = hitSince(1); },
        check: () => hit(),
        text: () => `Ahora la de <b>600 m</b>. Apuntala, medila con ${kbd('L')} y mirá en la calculadora (${kbd('Tab')}) el número de Elevación. Esta vez cargalo vos: ${kbd('↑')} sube y ${kbd('↓')} baja, cada clic es 0,1 mil. Después respirá y disparale.`,
      },
      {
        title: 'Se levantó viento', space: true, minT: 2.5,
        enter: () => this.hooks.windOn(),
        text: () => `Mirá el <b>Kestrel</b>, arriba a la izquierda: dice cuánto sopla (m/s) y de qué hora viene, como un reloj. Las 12 es adelante, las 3 a tu derecha y las 9 a tu izquierda. Un viento de las 9 empuja la bala hacia la derecha.`,
      },
      {
        title: 'Los banderines',
        enter: () => { T.flags = this.hooks.markFlags(); },
        check: (dt) => {
          if (P().view !== 'scope' || !T.flags.length) { T.hold = 0; return !T.flags.length; }
          if (Math.min(...T.flags.map((f) => T.aimOff(f))) > 6) { T.hold = 0; return false; }
          T.hold += dt;
          return T.hold > 1.2;
        },
        text: () => `El Kestrel mide el viento solo donde estás vos: lejos puede ser otro. Mirá con la mira un <b>banderín</b> (los marcamos con rombos). Flamea hacia donde va el aire, y cuanto más estirado, más fuerte sopla.`,
      },
      {
        title: 'El espejismo', space: true,
        waitText: 'Subí a 20× y hacé foco a 600 m',
        enter: () => T.markPlate(1),
        check: () => P().view === 'scope' && P().mag >= 19.9 && Math.abs(P().focus - T.dist(1)) < 160,
        text: () => `Con mucho aumento se ve el aire caliente que ondula sobre el suelo. Subí a <b>20×</b> y hacé foco a unos <b>600 m</b> (${kbd('Q')} / ${kbd('E')}). Si las ondas corren de costado, hay viento cruzado; si suben derecho, está calmo. Cuando lo veas, ${kbd('Espacio')}.`,
      },
      {
        title: 'Corregí el viento', target: 1,
        enter: () => { T.markPlate(1); hit = hitSince(1); },
        check: () => hit(),
        text: () => `Volvé a la de <b>600 m</b>. Medila con ${kbd('L')} y abrí la calculadora (${kbd('Tab')}): ahora también da la <b>Deriva</b>, que ya suma el giro de la bala y la rotación de la Tierra. Cargá todo con ${kbd('Enter')}, o la deriva a mano con ${kbd('←')} ${kbd('→')}, y disparale.`,
      },
      {
        title: 'Examen: 900 m', target: 2,
        enter: () => { T.markPlate(2); hit = hitSince(2); },
        check: () => hit(),
        text: () => `Ahora la de <b>900 m</b>, vos solo: apuntá, medí (${kbd('L')}), hacé foco (${kbd('Q')} / ${kbd('E')}), cargá elevación y deriva (${kbd('Tab')} y ${kbd('Enter')}), respirá (${kbd('Shift')}) y disparale. Si errás, te digo por dónde pasó la bala.`,
      },
      {
        title: 'En una misión de verdad', space: true,
        enter: () => { G.marks = []; },
        text: () => `Los blancos se esconden y te devuelven el fuego. Si escuchás un <b>chasquido</b> y después un <b>estampido</b>, te están tirando: la franja roja de la brújula marca de dónde vino. Quedate quieto y buscalos con los binoculares (${kbd('B')}). Marcá cada uno con ${kbd('T')} antes de tirar: después volvés a cualquiera con las teclas ${kbd('1')} a ${kbd('9')}, sin tener que buscarlo de nuevo.`,
      },
    ];
  }
}
