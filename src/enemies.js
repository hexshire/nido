import * as THREE from 'three';
import * as B from './ballistics.js';
import { patchMaterial } from './shaders.js';
import { gauss, clamp, lerp, smooth } from './noise.js';
import { BULLETS, CAMOS } from './data.js';
import { jitterGeo } from './util3d.js';

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

// Puntos más cercanos entre dos segmentos (Ericson). Devuelve s (en p1-q1) y distancia².
export function closestSegSeg(p1, q1, p2, q2) {
  const d1 = sub(q1, p1), d2 = sub(q2, p2), r = sub(p1, p2);
  const a = dot(d1, d1), e = dot(d2, d2), f = dot(d2, r);
  let s, t;
  if (a <= 1e-12 && e <= 1e-12) { s = 0; t = 0; }
  else if (a <= 1e-12) { s = 0; t = clamp(f / e, 0, 1); }
  else {
    const c = dot(d1, r);
    if (e <= 1e-12) { t = 0; s = clamp(-c / a, 0, 1); }
    else {
      const b = dot(d1, d2);
      const den = a * e - b * b;
      s = den !== 0 ? clamp((b * f - c * e) / den, 0, 1) : 0;
      t = (b * s + f) / e;
      if (t < 0) { t = 0; s = clamp(-c / a, 0, 1); }
      else if (t > 1) { t = 1; s = clamp((b - c) / a, 0, 1); }
    }
  }
  const c1 = [p1[0] + d1[0] * s, p1[1] + d1[1] * s, p1[2] + d1[2] * s];
  const c2 = [p2[0] + d2[0] * t, p2[1] + d2[1] * t, p2[2] + d2[2] * t];
  const dd = sub(c1, c2);
  return { s, d2: dot(dd, dd) };
}

// Prueba un segmento contra cápsulas [{a, b, r}] y devuelve el menor s o null.
export function hitCapsules(caps, a, b) {
  let best = null;
  for (const c of caps) {
    const res = closestSegSeg(a, b, c.a, c.b);
    if (res.d2 < c.r * c.r && (best === null || res.s < best)) best = res.s;
  }
  return best;
}

const ENEMY_LOADS = [
  { bullet: '308_175', mv: 790, twist: 11.25, suppressed: false },
  { bullet: '338_300', mv: 825, twist: 10, suppressed: false },
  { bullet: '338_300', mv: 832, twist: 10, suppressed: true },
];

const BIOME_CAMO = { desierto: 'arido', selva: 'selva', urbano: 'urbano' };

// Nidos enemigos: al azar alrededor del jugador, en cualquier dirección, siempre a distancia de tiro.
export function pickEnemySpots(g, count) {
  const w = g.world, r = g.rand, A = w.area;
  const P = g.player.eyeTrue();
  const [rMin, rMax] = g.rangeBand();
  const cands = [];
  const urban = g.biome.id === 'urbano';
  const tall = urban ? w.buildings.filter((b) => {
    if (b.y1 - b.y0 <= 9) return false;
    const d = Math.hypot((b.x0 + b.x1) / 2 - P[0], (b.z0 + b.z1) / 2 - P[2]);
    return d > rMin && d < rMax;
  }) : [];
  for (let i = 0; i < 1500; i++) {
    let x, z;
    if (urban && tall.length && r() < 0.75) {
      const b = tall[Math.floor(r() * tall.length)];
      const cx = (b.x0 + b.x1) / 2, cz = (b.z0 + b.z1) / 2;
      const to = norm([P[0] - cx, 0, P[2] - cz]);
      const edges = [
        { n: [0, 0, 1], x: () => lerp(b.x0 + 1.5, b.x1 - 1.5, r()), z: () => b.z1 - 0.8 },
        { n: [0, 0, -1], x: () => lerp(b.x0 + 1.5, b.x1 - 1.5, r()), z: () => b.z0 + 0.8 },
        { n: [1, 0, 0], x: () => b.x1 - 0.8, z: () => lerp(b.z0 + 1.5, b.z1 - 1.5, r()) },
        { n: [-1, 0, 0], x: () => b.x0 + 0.8, z: () => lerp(b.z0 + 1.5, b.z1 - 1.5, r()) },
      ];
      edges.sort((e1, e2) => dot(e2.n, to) - dot(e1.n, to));
      x = edges[0].x(); z = edges[0].z();
    } else {
      const a = r() * Math.PI * 2, d = lerp(rMin, rMax, r());
      x = P[0] + Math.sin(a) * d; z = P[2] - Math.cos(a) * d;
    }
    if (x < A.x0 || x > A.x1 || z < A.z0 || z > A.z1) continue;
    const gnd = w.groundH(x, z);
    if (w.terrainH(x, z) < w.waterLevel + 0.5) continue;
    if (!w.roofAt(x, z) && w.slope(x, z) > 0.55) continue;
    if (insideSolid(w, x, gnd + 0.25, z)) continue;
    const eye = [x, w.toTrueY(x, gnd + 0.3, z), z];
    const dist = Math.hypot(P[0] - x, P[2] - z);
    if (dist < rMin || dist > rMax) continue;
    const T = w.los(eye, P);
    if (T < 0.12) continue;
    const cover = w.coverAt(x, z);
    const elev = clamp((gnd - g.player.ground) / 150, -0.2, 0.35);
    const score = T * 0.4 + cover * 0.8 + elev + r() * 0.9;
    const yaw = Math.atan2(P[0] - x, -(P[2] - z)) + gauss(r) * 0.1;
    cands.push({ x, z, g: gnd, score, dist, yaw, T, az: Math.atan2(x - P[0], -(z - P[2])) });
  }
  // se reparten: cada uno nuevo prefiere un rumbo distinto al de los ya elegidos
  const out = [];
  while (out.length < count) {
    let best = null, bs = -Infinity;
    for (const c of cands) {
      if (out.some((o) => Math.hypot(o.x - c.x, o.z - c.z) < 170)) continue;
      let sep = Math.PI;
      for (const o of out) {
        const d = Math.abs(Math.atan2(Math.sin(c.az - o.az), Math.cos(c.az - o.az)));
        sep = Math.min(sep, d);
      }
      const sc = c.score + (out.length ? Math.min(sep, 1.6) * 0.6 : 0);
      if (sc > bs) { bs = sc; best = c; }
    }
    if (!best) break;
    out.push(best);
  }
  return out;
}

function insideSolid(w, x, y, z) {
  const cell = w._cell(x, z);
  if (!cell) return false;
  for (const c of cell) {
    if (!c.solid || c.dead) continue;
    if (c.kind === 'sphere' && Math.hypot(x - c.x, y - c.y, z - c.z) < c.r + 0.4) return true;
    if (c.kind === 'cyl' && Math.hypot(x - c.x, z - c.z) < c.r + 0.5 && y > c.y0 && y < c.y1) return true;
    if (c.kind === 'box' && !c.building && x > c.x0 - 0.4 && x < c.x1 + 0.4 && z > c.z0 - 0.4 && z < c.z1 + 0.4 && y > c.y0 && y < c.y1) return true;
  }
  return false;
}

export class Enemy {
  constructor(g, spot, i) {
    this.g = g;
    this.i = i;
    this.x = spot.x;
    this.z = spot.z;
    this.ground = spot.g;
    this.yaw = spot.yaw;
    this.dist0 = spot.dist;
    const r = g.rand;
    this.scanYaw = spot.yaw;
    this.phase = r() * 10;
    this.scanT = r() * 100;
    this.detect = 0;
    this.state = 'hidden';
    this.alert = 0;
    this.suspectYaw = spot.yaw;
    this.alertSpread = 0.3;
    this.aimErr = g.diff.aimErr * (0.85 + r() * 0.3);
    this.fireAt = 0;
    this.shots = 0;
    this.dead = false;
    this.losT = spot.T;
    this.losAt = -10;
    this.skyline = false;
    this.wiggleAt = 25 + r() * 30;
    this.wiggleT = -1;
    // a más de ~950 m un .308 llega subsónico: los que tiran lejos usan .338 Lapua
    const L = ENEMY_LOADS[spot.dist > 950 ? 1 : 0];
    this.suppressed = i === 2 || (g.diff.id === 'realista' && i === 1);
    this.load = B.makeLoad(BULLETS[L.bullet], L.mv, L.twist, g.atm);
    this.caliber = BULLETS[L.bullet].cal;
    this._build();
    this.glint = g.fx.makeGlint();
  }

  _build() {
    const g = this.g;
    const camo = CAMOS.find((c) => c.id === BIOME_CAMO[g.biome.id]);
    const mats = camo.colors.map((c) => patchMaterial(new THREE.MeshLambertMaterial({ color: c, flatShading: true })));
    const grp = new THREE.Group();
    const add = (geo, mat, x, y, z, ry = 0, rx = 0) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      m.rotation.set(rx, ry, 0);
      m.castShadow = true;
      grp.add(m);
      return m;
    };
    add(new THREE.BoxGeometry(0.46, 0.22, 0.8), mats[0], 0, 0.13, 0.48);
    add(new THREE.BoxGeometry(0.16, 0.13, 0.82), mats[1], 0.12, 0.07, 1.28, 0.12);
    add(new THREE.BoxGeometry(0.16, 0.13, 0.82), mats[1], -0.12, 0.07, 1.28, -0.12);
    add(new THREE.SphereGeometry(0.13, 10, 8), mats[2], 0, 0.21, 0.02);
    add(new THREE.BoxGeometry(0.1, 0.1, 0.45), mats[0], 0.17, 0.12, -0.08, -0.25);
    add(new THREE.BoxGeometry(0.1, 0.1, 0.45), mats[0], -0.17, 0.12, -0.08, 0.25);
    const rifleMat = patchMaterial(new THREE.MeshLambertMaterial({ color: camo.wrap }));
    const barrel = add(new THREE.CylinderGeometry(0.012, 0.014, 0.95, 6), rifleMat, 0, 0.22, -0.6);
    barrel.rotation.x = Math.PI / 2;
    const scope = add(new THREE.CylinderGeometry(0.022, 0.026, 0.34, 8), rifleMat, 0, 0.29, -0.28);
    scope.rotation.x = Math.PI / 2;
    this.rifle = barrel;
    // ghillie: matas sueltas encima
    const tuftGeo = jitterGeo(new THREE.IcosahedronGeometry(1, 0), 0.4, 5);
    const r = g.rand;
    for (let k = 0; k < 34; k++) {
      const z = -0.1 + r() * 1.7, x = (r() - 0.5) * (z > 0.9 ? 0.4 : 0.55);
      const s = 0.07 + r() * 0.1;
      const m = add(tuftGeo, mats[Math.floor(r() * mats.length)], x, 0.18 + r() * 0.1 - (z > 0.9 ? 0.06 : 0), z, r() * 6);
      m.scale.set(s * 1.3, s * (0.7 + r() * 0.8), s * 1.3);
    }
    // apoyar sobre el terreno
    const w = g.world;
    const fx = Math.sin(this.yaw), fz = -Math.cos(this.yaw);
    const hHead = w.groundH(this.x, this.z);
    const hFeet = w.groundH(this.x - fx * 1.6, this.z - fz * 1.6);
    grp.position.set(this.x, hHead - 0.02, this.z);
    grp.rotation.order = 'YXZ';
    grp.rotation.y = -this.yaw;
    grp.rotation.x = Math.atan2(hHead - hFeet, 1.6) * 0.9;
    g.scene.add(grp);
    grp.updateMatrixWorld(true);
    this.grp = grp;
    this.mats = mats;
    this._local = {
      head: new THREE.Vector3(0, 0.21, 0.02),
      eye: new THREE.Vector3(0, 0.3, -0.05),
      obj: new THREE.Vector3(0, 0.29, -0.46),
      muzzle: new THREE.Vector3(0, 0.22, -1.08),
      t0: new THREE.Vector3(0, 0.14, 0.12),
      t1: new THREE.Vector3(0, 0.12, 0.88),
      l0: new THREE.Vector3(0, 0.08, 0.9),
      l1: new THREE.Vector3(0, 0.06, 1.68),
    };
    this._updateBoxes();
  }

  _w(v) {
    const p = v.clone().applyMatrix4(this.grp.matrixWorld);
    return [p.x, p.y, p.z];
  }
  _true(v) {
    const p = this._w(v);
    p[1] = this.g.world.toTrueY(p[0], p[1], p[2]);
    return p;
  }

  _updateBoxes() {
    const L = this._local;
    this.caps = [
      { a: this._w(L.head), b: this._w(L.head), r: 0.14 },
      { a: this._w(L.t0), b: this._w(L.t1), r: 0.21 },
      { a: this._w(L.l0), b: this._w(L.l1), r: 0.14 },
    ];
  }

  eyeTrue() { return this._true(this._local.eye); }
  objTrue() { return this._true(this._local.obj); }
  muzzleTrue() { return this._true(this._local.muzzle); }
  centerSurf() { return this._w(this._local.t0); }

  // Segmento en marco verdadero contra el cuerpo (en superficie).
  hitTest(a, b) {
    if (this.dead) return null;
    const w = this.g.world;
    const A = [a[0], w.toSurfY(a[0], a[1], a[2]), a[2]];
    const Bs = [b[0], w.toSurfY(b[0], b[1], b[2]), b[2]];
    const c = this.caps[1].a;
    if (c[0] < Math.min(A[0], Bs[0]) - 3 || c[0] > Math.max(A[0], Bs[0]) + 3) return null;
    if (c[2] < Math.min(A[2], Bs[2]) - 3 || c[2] > Math.max(A[2], Bs[2]) + 3) return null;
    return hitCapsules(this.caps, A, Bs);
  }

  bearingTo(p) { return Math.atan2(p[0] - this.x, -(p[2] - this.z)); }

  think(dt) {
    if (this.dead) return;
    const g = this.g, P = g.player;
    const pe = P.eyeTrue();
    const dist = Math.hypot(pe[0] - this.x, pe[2] - this.z);
    const brg = this.bearingTo(pe);
    this.scanT += dt;
    // a dónde mira
    let target;
    if (this.alert > 0) target = this.suspectYaw + Math.sin(this.scanT * 0.8 + this.phase) * this.alertSpread;
    else target = this.yaw + Math.sin(this.scanT * 0.15 + this.phase) * 0.55 + Math.sin(this.scanT * 0.061 + 2) * 0.22;
    if (this.state === 'engage') target = brg;
    let d = target - this.scanYaw;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    this.scanYaw += d * Math.min(1, dt * 0.9);

    if (g.time - this.losAt > 0.6 || P.movedSince(this.losAt)) {
      this.losT = g.world.los(this.eyeTrue(), pe);
      this.losAt = g.time;
    }
    const T = this.losT;
    let off = brg - this.scanYaw;
    off = Math.abs(Math.atan2(Math.sin(off), Math.cos(off)));
    this.lookingAtPlayer = off;
    if (T > 0.03) {
      const focus = off < 0.08 ? 1 : off < 0.35 ? 0.3 : 0.06;
      const vis = P.visibility(this);
      const rate = 0.02 * vis * Math.pow(800 / dist, 1.5) * focus * T * g.diff.detect;
      this.detect += rate * dt;
      const gl = P.glintToward(this);
      if (gl > 0) this.detect += gl * 0.09 * dt * (off < 0.35 ? 1 : 0.3) * g.diff.detect;
    } else {
      this.detect = Math.max(0, this.detect - 0.015 * dt);
    }
    this.alert = Math.max(0, this.alert - dt / 60);

    if (this.state === 'hidden' && this.detect >= 1) {
      this.state = 'engage';
      this.fireAt = g.time + lerp(g.diff.firstDelay[0], g.diff.firstDelay[1], g.rand());
    }
    if (this.state === 'engage') {
      if (T <= 0.03) {
        this.detect -= 0.06 * dt;
        if (this.detect < 0.7) this.state = 'hidden';
      } else if (g.time >= this.fireAt) {
        this.fire();
      }
    }
  }

  onPlayerShot(sig) {
    if (this.dead) return;
    const g = this.g, pe = g.player.eyeTrue();
    const dist = Math.hypot(pe[0] - this.x, pe[2] - this.z);
    const heard = this.losT > 0.03 ? 1 : 0.45;
    this.detect += sig * 0.6 * Math.pow(800 / dist, 0.8) * g.diff.detect * heard;
    this.alert = 1;
    const spread = clamp(0.06 / sig, 0.05, 0.4);
    this.suspectYaw = this.bearingTo(pe) + gauss(g.rand) * spread;
    this.alertSpread = spread;
  }

  onNearMiss(d) {
    if (this.dead) return;
    const g = this.g;
    this.detect += 0.3 * Math.min(1, 4 / (d + 1));
    this.alert = 1;
    this.suspectYaw = this.bearingTo(g.player.eyeTrue()) + gauss(g.rand) * 0.06;
    this.alertSpread = 0.06;
    this.wiggleT = 0;
  }

  onPlayerMoved(d) {
    if (this.dead) return;
    this.aimErr = Math.max(this.aimErr, 0.55 + d * 0.25);
    this.detect *= 0.85;
  }

  fire() {
    const g = this.g;
    const muzzle = this.muzzleTrue();
    const tgt = g.player.centerTrue();
    const f = norm(sub(tgt, muzzle));
    const rl = Math.hypot(f[0], f[2]) || 1;
    const rr = [-f[2] / rl, 0, f[0] / rl];
    const u = [rr[1] * f[2] - rr[2] * f[1], rr[2] * f[0] - rr[0] * f[2], rr[0] * f[1] - rr[1] * f[0]];
    const ex = gauss(g.rand) * this.aimErr, ey = gauss(g.rand) * this.aimErr * 1.25;
    const aim = [tgt[0] + rr[0] * ex + u[0] * ey, tgt[1] + rr[1] * ex + u[1] * ey, tgt[2] + rr[2] * ex + u[2] * ey];
    // el viento que "leen": el real en su posición más un error que corrigen viendo dónde pega cada tiro
    const [wx, wz] = g.wind.at(this.x, this.z, g.time, 2);
    if (!this.windErr) {
      const werr = g.diff.id === 'asistida' ? 1.0 : 0.7;
      this.windErr = [gauss(g.rand) * werr, gauss(g.rand) * werr];
    }
    const bw = [wx + this.windErr[0], wz + this.windErr[1]];
    this.windErr = [this.windErr[0] * 0.45 + gauss(g.rand) * 0.05, this.windErr[1] * 0.45 + gauss(g.rand) * 0.05];
    const envB = B.makeEnv({ atm: g.atm, latitude: g.biome.latitude, windFn: () => [bw[0], 0, bw[1]], curveX: g.world.cx, curveZ: g.world.cz });
    const axis = norm(sub(aim, muzzle));
    const D = Math.hypot(aim[0] - muzzle[0], aim[1] - muzzle[1], aim[2] - muzzle[2]);
    let dir = axis.slice();
    for (let it = 0; it < 12; it++) {
      const s = new B.Shot(this.load, envB, muzzle, dir, this.load.mv, 0);
      let prevD = 0, pt = null;
      while (s.t < 6) {
        s.step(0.001);
        const dd = dot(sub(s.p, muzzle), axis);
        if (dd >= D) {
          const k = (D - prevD) / (dd - prevD);
          pt = [s.prev[0] + (s.p[0] - s.prev[0]) * k, s.prev[1] + (s.p[1] - s.prev[1]) * k, s.prev[2] + (s.p[2] - s.prev[2]) * k];
          break;
        }
        prevD = dd;
      }
      if (!pt) break;
      const miss = sub(pt, aim);
      if (Math.hypot(miss[0], miss[1], miss[2]) < 0.01) break;
      dir = norm([dir[0] - miss[0] / D, dir[1] - miss[1] / D, dir[2] - miss[2] / D]);
    }
    const shot = new B.Shot(this.load, g.env, muzzle, dir, this.load.mv + gauss(g.rand) * 2, g.time);
    g.addShot(shot, 'enemy', this);
    this.shots++;
    this.aimErr = Math.max(0.1, this.aimErr * g.diff.aimDecay);
    this.fireAt = g.time + lerp(g.diff.interval[0], g.diff.interval[1], g.rand());
    // firma visible y sonora
    g.fx.flash(muzzle, 0.5);
    if (!this.suppressed) {
      const front = [muzzle[0] + f[0] * 0.8, muzzle[1] - 0.2, muzzle[2] + f[2] * 0.8];
      const [dwx, dwz] = g.wind.at(this.x, this.z, g.time, 1);
      g.fx.puff(front, { color: g.biome.dust, size: g.biome.id === 'desierto' ? 3.2 : 1.8, life: 2.6, rise: 0.4, opacity: 0.55, grow: 2.5, drift: [dwx * 0.6, dwz * 0.6] });
    }
    g.onEnemyShot(this, Math.hypot(tgt[0] - muzzle[0], tgt[2] - muzzle[2]));
    this.rifleKick = 0.25;
  }

  die() {
    this.dead = true;
    this.state = 'dead';
    this.grp.rotation.z = 0.35;
    this.grp.position.y -= 0.05;
    this.rifle.rotation.z = 0.5;
    this.glint.material.opacity = 0;
    for (const m of this.mats) m.color.multiplyScalar(0.8);
  }

  // Animación y reflejo de la mira.
  updateVisual(dt, cam) {
    const g = this.g;
    if (this.dead) { this.glint.visible = false; return; }
    // reacomodo ocasional: el movimiento llama la atención
    this.wiggleAt -= dt;
    if (this.wiggleAt < 0 && this.wiggleT < 0) { this.wiggleT = 0; this.wiggleAt = 25 + g.rand() * 35; }
    let off = 0;
    if (this.wiggleT >= 0) {
      this.wiggleT += dt;
      off = Math.sin(Math.min(1, this.wiggleT / 1.4) * Math.PI) * 0.18;
      if (this.wiggleT > 1.4) this.wiggleT = -1;
    }
    const fx = Math.cos(this.yaw), fz = Math.sin(this.yaw);
    this.grp.position.x = this.x + fx * off;
    this.grp.position.z = this.z + fz * off;
    if (this.rifleKick > 0) this.rifleKick = Math.max(0, this.rifleKick - dt);
    this.grp.rotation.x = (this.grp.userData.baseX ??= this.grp.rotation.x) - (this.rifleKick || 0) * 0.15;
    this.grp.updateMatrixWorld(true);
    if (off !== 0 || this.rifleKick > 0) this._updateBoxes();

    // reflejo: el sol tiene que estar a espaldas del jugador y la mira apuntándole
    const P = g.player.eyeTrue();
    const o = this.objTrue();
    const dEP = norm(sub(P, o));
    const S = g.sunDir;
    const sunTerm = smooth(0.8, 0.985, S.x * dEP[0] + S.y * dEP[1] + S.z * dEP[2]);
    const aimDir = [Math.sin(this.scanYaw), 0, -Math.cos(this.scanYaw)];
    const aimTerm = smooth(Math.cos(0.28), Math.cos(0.03), aimDir[0] * dEP[0] + aimDir[2] * dEP[2]);
    let gl = sunTerm * aimTerm * (this.losT > 0.03 ? 1 : 0) * 1.1;
    gl *= 0.55 + 0.45 * Math.sin(g.time * 7 + this.phase) * Math.sin(g.time * 2.3);
    this.glintLevel = gl;
    this.glint.visible = gl > 0.02;
    if (this.glint.visible) {
      this.glint.position.set(o[0], o[1], o[2]);
      this.glint.material.opacity = Math.min(1, gl * 1.4);
      const tanHalf = Math.tan(THREE.MathUtils.degToRad(cam.fov) / 2);
      this.glint.scale.setScalar(0.06 * tanHalf * (0.5 + gl));
    }
  }

  dispose() {
    this.g.scene.remove(this.grp);
    this.g.scene.remove(this.glint);
  }
}
