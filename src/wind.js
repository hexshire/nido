import { U } from './shaders.js';

// Campo de viento: varía en el espacio (zonas) y en el tiempo (ráfagas).
// Es el mismo que usa el shader de la vegetación, así lo que se mueve en
// pantalla es lo que de verdad empuja a la bala.
export function makeWind(biome, rand) {
  const base = biome.wind * (0.7 + 0.6 * rand());
  const fromDeg = rand() * 360;
  const toRad = ((fromDeg + 180) * Math.PI) / 180;
  const p = [rand() * 6.28, rand() * 6.28, rand() * 6.28, rand() * 6.28];
  const gust = biome.gust;
  const z0 = biome.z0;
  const refLog = Math.log(3 / z0);

  const w = {
    base,
    fromDeg,
    toRad,
    p,
    gust,
    // Viento horizontal en (x, z) a `h` metros sobre el suelo. Devuelve [wx, wz].
    at(x, z, t, h = 3) {
      const s = 1 + 0.28 * Math.sin(x * 0.0021 + t * 0.11 + p[0]) * Math.cos(z * 0.0017 - t * 0.07 + p[1])
        + gust * Math.sin(t * 0.83 + x * 0.004 + p[2]) * Math.sin(t * 0.31 - z * 0.003 + p[3]);
      const a = toRad + 0.32 * Math.sin(z * 0.0013 + t * 0.05 + p[1]) + 0.18 * Math.sin(x * 0.0024 - t * 0.08 + p[3]);
      let prof = Math.log(Math.max(h, z0 * 1.5) / z0) / refLog;
      prof = prof < 0.15 ? 0.15 : prof > 2 ? 2 : prof;
      const sp = base * Math.max(0.05, s) * prof;
      return [Math.sin(a) * sp, -Math.cos(a) * sp];
    },
    applyUniforms() {
      U.uWindBase.value = base;
      U.uWindTo.value = toRad;
      U.uWindP.value.set(p[0], p[1], p[2], p[3]);
      U.uGust.value = gust;
    },
  };
  return w;
}

// Notación de reloj: de dónde viene el viento respecto de hacia dónde mirás.
export function windClock(wx, wz, viewYaw) {
  // dirección DESDE donde sopla
  const from = Math.atan2(-wx, wz); // azimut (horario desde el Norte) del origen
  let rel = from - viewYaw;
  rel = ((rel % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
  let h = Math.round((rel / (Math.PI * 2)) * 12);
  if (h === 0) h = 12;
  return h;
}

export function azimuthOf(wx, wz) {
  let a = Math.atan2(wx, -wz);
  if (a < 0) a += Math.PI * 2;
  return a;
}
