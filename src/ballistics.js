// Motor balístico de masa puntual con tabla G7.
// Incluye: arrastre según Mach y densidad del aire, viento 3D, gravedad radial
// (curvatura de la Tierra), Coriolis/Eötvös por latitud y rumbo, deriva
// giroscópica (fórmula de Litz) y estabilidad de Miller.
//
// Ejes del mundo: +x = Este, +y = arriba, -z = Norte. Unidades SI.

export const R_EARTH = 6371000;
export const OMEGA = 7.292115e-5;
export const G0 = 9.80665;
export const GR_TO_KG = 6.479891e-5;
export const MIL = 0.001; // 1 mil = 1 mrad
export const MOA_IN_MIL = 0.290888;

// Tabla G7 estándar (Mach, Cd).
const G7 = [
  [0.0, 0.1198], [0.05, 0.1197], [0.1, 0.1196], [0.15, 0.1194], [0.2, 0.1193],
  [0.25, 0.1194], [0.3, 0.1194], [0.35, 0.1194], [0.4, 0.1193], [0.45, 0.1193],
  [0.5, 0.1194], [0.55, 0.1193], [0.6, 0.1194], [0.65, 0.1197], [0.7, 0.1202],
  [0.725, 0.1207], [0.75, 0.1215], [0.775, 0.1226], [0.8, 0.1242], [0.825, 0.1266],
  [0.85, 0.1306], [0.875, 0.1368], [0.9, 0.1464], [0.925, 0.166], [0.95, 0.2054],
  [0.975, 0.2993], [1.0, 0.3803], [1.025, 0.4015], [1.05, 0.4043], [1.075, 0.4034],
  [1.1, 0.4014], [1.125, 0.3987], [1.15, 0.3955], [1.2, 0.3884], [1.25, 0.381],
  [1.3, 0.3732], [1.35, 0.3657], [1.4, 0.358], [1.5, 0.344], [1.55, 0.3376],
  [1.6, 0.3315], [1.65, 0.326], [1.7, 0.3209], [1.75, 0.316], [1.8, 0.3117],
  [1.85, 0.3078], [1.9, 0.3042], [1.95, 0.301], [2.0, 0.298], [2.05, 0.2951],
  [2.1, 0.2922], [2.15, 0.2892], [2.2, 0.2864], [2.25, 0.2835], [2.3, 0.2807],
  [2.35, 0.2779], [2.4, 0.2752], [2.45, 0.2725], [2.5, 0.2697], [2.55, 0.267],
  [2.6, 0.2643], [2.65, 0.2615], [2.7, 0.2588], [2.75, 0.2561], [2.8, 0.2533],
  [2.85, 0.2506], [2.9, 0.2479], [2.95, 0.2451], [3.0, 0.2424], [3.1, 0.2368],
  [3.2, 0.2313], [3.3, 0.2258], [3.4, 0.2205], [3.5, 0.2154], [3.6, 0.2106],
  [3.7, 0.206], [3.8, 0.2017], [3.9, 0.1975], [4.0, 0.1935], [4.2, 0.1861],
  [4.4, 0.1793], [4.6, 0.173], [4.8, 0.1672], [5.0, 0.1618],
];
const G7M = G7.map((r) => r[0]);
const G7C = G7.map((r) => r[1]);

export function cdG7(m) {
  if (m <= 0) return G7C[0];
  if (m >= 5) return G7C[G7C.length - 1];
  let lo = 0, hi = G7M.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (G7M[mid] > m) hi = mid; else lo = mid;
  }
  const t = (m - G7M[lo]) / (G7M[hi] - G7M[lo]);
  return G7C[lo] + (G7C[hi] - G7C[lo]) * t;
}

// Atmósfera: temperatura (°C), altitud (m), humedad relativa (0..1).
export function atmosphere(tempC, altitude, humidity) {
  const P = 1013.25 * Math.pow(1 - 2.25577e-5 * altitude, 5.25588); // hPa
  const T = tempC + 273.15;
  const es = 6.1078 * Math.pow(10, (7.5 * tempC) / (tempC + 237.3));
  const pv = humidity * es;
  const pd = P - pv;
  const rho = (pd * 100) / (287.058 * T) + (pv * 100) / (461.495 * T);
  const c = 331.3 * Math.sqrt(1 + tempC / 273.15);
  const densityAltitude = 44330.8 * (1 - Math.pow(rho / 1.225, 0.234969));
  return { tempC, altitude, humidity, pressure: P, rho, c, densityAltitude };
}

// Estabilidad giroscópica (Miller) con corrección por velocidad y atmósfera.
export function stabilitySg(bullet, twistIn, mv, atm) {
  const d = bullet.diaIn;
  const l = bullet.lenIn / d;
  const t = twistIn / d;
  let sg = (30 * bullet.grains) / (t * t * d * d * d * l * (1 + l * l));
  sg *= Math.cbrt(mv / 0.3048 / 2800);
  const tF = (atm.tempC * 9) / 5 + 32;
  const pInHg = atm.pressure * 0.02953;
  sg *= ((tF + 460) / 519) * (29.92 / pInHg);
  return sg;
}

// Carga lista para simular, a partir de bala + velocidad + paso de estría.
export function makeLoad(bullet, mv, twistIn, atm, extra = {}) {
  const sg = stabilitySg(bullet, twistIn, mv, atm);
  return {
    bullet,
    mv,
    twistIn,
    sg,
    bcSI: bullet.g7 * 703.0696, // lb/in² -> kg/m²
    massKg: bullet.grains * GR_TO_KG,
    sdCoef: 0.0254 * 1.25 * (sg + 1.2), // deriva giroscópica (m) = sdCoef * t^1.83
    twistDir: 1, // estría derecha: deriva a la derecha
    ...extra,
  };
}

// Entorno de simulación.
//   windFn(x, y, z, t) -> [wx, wy, wz] (o null = sin viento)
//   curveX/curveZ: punto de tangencia (el nido); el centro de la Tierra está en (cx, -R, cz).
export function makeEnv({ atm, latitude = 0, windFn = null, coriolis = true, curvature = true, spin = true, curveX = 0, curveZ = 0, rand = null }) {
  const lat = (latitude * Math.PI) / 180;
  return {
    atm,
    windFn,
    coriolis,
    curvature,
    spin,
    cx: curveX,
    cz: curveZ,
    Oy: OMEGA * Math.sin(lat),
    Oz: -OMEGA * Math.cos(lat),
    rand,
  };
}

// Un proyectil en vuelo. Posición y velocidad en el marco "verdadero"
// (plano tangente en el nido, gravedad hacia el centro de la Tierra).
export class Shot {
  constructor(load, env, pos, dir, speed, t0 = 0) {
    this.load = load;
    this.env = env;
    this.p = [pos[0], pos[1], pos[2]];
    this.prev = [pos[0], pos[1], pos[2]];
    this.v = [dir[0] * speed, dir[1] * speed, dir[2] * speed];
    this.t = 0;
    this.t0 = t0;
    this.sd = 0;
    this.mach = speed / env.atm.c;
    this.transonic = false;
    this.alive = true;
  }

  get speed() {
    return Math.hypot(this.v[0], this.v[1], this.v[2]);
  }

  step(dt) {
    const e = this.env, L = this.load, p = this.p, v = this.v;
    let wx = 0, wy = 0, wz = 0;
    if (e.windFn) {
      const w = e.windFn(p[0], p[1], p[2], this.t0 + this.t);
      wx = w[0]; wy = w[1]; wz = w[2];
    }
    const rx = v[0] - wx, ry = v[1] - wy, rz = v[2] - wz;
    const sp = Math.hypot(rx, ry, rz);
    const mach = sp / e.atm.c;
    this.mach = mach;
    const k = (e.atm.rho * cdG7(mach) * Math.PI) / (8 * L.bcSI);
    let ax = -k * sp * rx, ay = -k * sp * ry, az = -k * sp * rz;

    if (e.curvature) {
      const dx = p[0] - e.cx, dy = p[1] + R_EARTH, dz = p[2] - e.cz;
      const r = Math.sqrt(dx * dx + dy * dy + dz * dz);
      const g = G0 / r;
      ax -= g * dx; ay -= g * dy; az -= g * dz;
    } else {
      ay -= G0;
    }

    if (e.coriolis) {
      // a = -2 Ω × v, con Ω = (0, Oy, Oz)
      ax -= 2 * (e.Oy * v[2] - e.Oz * v[1]);
      ay -= 2 * (e.Oz * v[0]);
      az -= 2 * (-e.Oy * v[0]);
    }

    v[0] += ax * dt; v[1] += ay * dt; v[2] += az * dt;
    this.prev[0] = p[0]; this.prev[1] = p[1]; this.prev[2] = p[2];
    p[0] += v[0] * dt; p[1] += v[1] * dt; p[2] += v[2] * dt;
    this.t += dt;

    if (e.spin) {
      const sd = L.sdCoef * Math.pow(this.t, 1.83);
      const dsd = (sd - this.sd) * L.twistDir;
      this.sd = sd;
      const vh = Math.hypot(v[0], v[2]) || 1;
      p[0] += (-v[2] / vh) * dsd;
      p[2] += (v[0] / vh) * dsd;
    }

    // Al cruzar la barrera del sonido la bala puede desestabilizarse un poco.
    if (!this.transonic && mach < 1.05) {
      this.transonic = true;
      if (e.rand) {
        const kick = (0.00025 / Math.min(1.8, Math.max(1, L.sg))) * 1.5;
        const a1 = (e.rand() - 0.5) * 2 * kick, a2 = (e.rand() - 0.5) * 2 * kick;
        const s = Math.hypot(v[0], v[1], v[2]);
        const vh = Math.hypot(v[0], v[2]) || 1;
        v[0] += (-v[2] / vh) * a1 * s;
        v[2] += (v[0] / vh) * a1 * s;
        v[1] += a2 * s;
      }
    }
  }
}

// ---- Geometría de una línea de mira ----
// Rumbo (azimut, rad, horario desde el Norte) + inclinación (rad) -> base f/r/u.
export function losFrame(azimuth, incline) {
  const ci = Math.cos(incline);
  const f = [Math.sin(azimuth) * ci, Math.sin(incline), -Math.cos(azimuth) * ci];
  const rl = Math.hypot(f[2], f[0]) || 1;
  const r = [-f[2] / rl, 0, f[0] / rl];
  // u = r × f
  const u = [
    r[1] * f[2] - r[2] * f[1],
    r[2] * f[0] - r[0] * f[2],
    r[0] * f[1] - r[1] * f[0],
  ];
  return { f, r, u };
}

// Dirección del cañón: la línea de mira girada por elevación y deriva (rad).
export function boreDir(frame, elev, wind) {
  const { f, r, u } = frame;
  const te = Math.tan(elev), tw = Math.tan(wind);
  const d = [f[0] + u[0] * te + r[0] * tw, f[1] + u[1] * te + r[1] * tw, f[2] + u[2] * te + r[2] * tw];
  const l = Math.hypot(d[0], d[1], d[2]);
  return [d[0] / l, d[1] / l, d[2] / l];
}

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

// Dispara a lo largo de una línea de mira y devuelve el desvío al cruzar el plano a `range`.
// Devuelve { up, right, tof, vel, mach } (m, s, m/s) o null si la bala cae antes.
export function shootAlong(load, env, frame, range, { elev = 0, wind = 0, sightH = 0.045, mv = null, dt = 0.0005, maxT = 8 } = {}) {
  const { u } = frame;
  const origin = [-u[0] * sightH, -u[1] * sightH, -u[2] * sightH];
  const dir = boreDir(frame, elev, wind);
  const s = new Shot(load, env, origin, dir, mv ?? load.mv, 0);
  let prevD = dot(s.p, frame.f);
  while (s.t < maxT) {
    s.step(dt);
    const d = dot(s.p, frame.f);
    if (d >= range) {
      const k = (range - prevD) / (d - prevD);
      const px = s.prev[0] + (s.p[0] - s.prev[0]) * k;
      const py = s.prev[1] + (s.p[1] - s.prev[1]) * k;
      const pz = s.prev[2] + (s.p[2] - s.prev[2]) * k;
      const pt = [px, py, pz];
      return { up: dot(pt, frame.u), right: dot(pt, frame.r), tof: s.t - dt * (1 - k), vel: s.speed, mach: s.mach };
    }
    prevD = d;
    if (s.speed < 80) return null;
  }
  return null;
}

// Ángulo de cero (rad) entre ánima y línea de mira para que impacte en la cruz a `zeroRange`.
export function zeroAngle(load, atm, zeroRange = 100, sightH = 0.045) {
  const env = makeEnv({ atm, coriolis: false, curvature: false, spin: false });
  const frame = losFrame(0, 0);
  const f = (a) => shootAlong(load, env, frame, zeroRange, { elev: a, sightH }).up;
  let a0 = sightH / zeroRange, a1 = a0 + 0.001;
  let f0 = f(a0), f1 = f(a1);
  for (let i = 0; i < 12 && Math.abs(f1) > 1e-6; i++) {
    const a2 = a1 - (f1 * (a1 - a0)) / (f1 - f0);
    a0 = a1; f0 = f1; a1 = a2; f1 = f(a1);
  }
  return a1;
}

// Solución completa para un blanco: cuántos mils subir y corregir.
//   wind: vector [wx, wz] constante (m/s, hacia dónde va el aire)
export function solve(load, atm, { range, azimuth = 0, incline = 0, latitude = 0, wind = [0, 0], zero, sightH = 0.045, coriolis = true, spin = true, curvature = true }) {
  const frame = losFrame(azimuth, incline);
  const z = zero ?? zeroAngle(load, atm, 100, sightH);
  const base = (opts) => shootAlong(load, makeEnv({ atm, latitude, ...opts }), frame, range, { elev: z, sightH });
  const windFn = () => [wind[0], 0, wind[1]];
  const pure = base({ coriolis: false, spin: false, curvature: false });
  const full = base({ coriolis, spin, curvature, windFn });
  if (!pure || !full) return null;
  const withSpin = spin ? base({ coriolis: false, spin: true, curvature: false }) : pure;
  const withCor = coriolis ? base({ coriolis: true, spin: false, curvature: false }) : pure;
  const toMil = (m) => (-Math.atan2(m, range)) / MIL;
  return {
    range,
    elevMil: toMil(full.up),
    windMil: toMil(full.right),
    dropMil: toMil(pure.up),
    spinMil: toMil(withSpin.right - pure.right),
    corHMil: toMil(withCor.right - pure.right),
    corVMil: toMil(withCor.up - pure.up),
    windOnlyMil: toMil(full.right) - toMil(pure.right) - (spin ? toMil(withSpin.right - pure.right) : 0) - (coriolis ? toMil(withCor.right - pure.right) : 0),
    tof: full.tof,
    vel: full.vel,
    mach: full.mach,
    energy: 0.5 * load.massKg * full.vel * full.vel,
  };
}

// Tarjeta de datos (dope): elevación y deriva por 1 m/s de viento cruzado cada `step` metros.
export function dopeCard(load, atm, { maxRange = 2000, step = 100, zero, sightH = 0.045 } = {}) {
  const z = zero ?? zeroAngle(load, atm, 100, sightH);
  const frame = losFrame(0, 0);
  const env0 = makeEnv({ atm, coriolis: false, curvature: false, spin: false });
  const env1 = makeEnv({ atm, coriolis: false, curvature: false, spin: false, windFn: () => [frame.r[0], 0, frame.r[2]] });
  const rows = [];
  for (let d = step; d <= maxRange; d += step) {
    const a = shootAlong(load, env0, frame, d, { elev: z, sightH });
    const b = shootAlong(load, env1, frame, d, { elev: z, sightH });
    if (!a || !b) break;
    rows.push({
      range: d,
      elevMil: (-Math.atan2(a.up, d)) / MIL,
      wind1Mil: (Math.atan2(b.right - a.right, d)) / MIL,
      tof: a.tof,
      vel: a.vel,
      mach: a.mach,
    });
  }
  return rows;
}

// Distancia a la que la bala baja de Mach 1,2 (empieza la zona transónica).
export function supersonicRange(load, atm) {
  const env = makeEnv({ atm, coriolis: false, curvature: false, spin: false });
  const s = new Shot(load, env, [0, 0, 0], [0, 0, -1], load.mv, 0);
  while (s.t < 8) {
    s.step(0.001);
    s.v[1] = 0; // sin caída: solo interesa la distancia recorrida
    s.p[1] = 0;
    if (s.mach < 1.2) return -s.p[2];
  }
  return -s.p[2];
}
