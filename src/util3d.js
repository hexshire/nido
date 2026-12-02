import { perlin2 } from './noise.js';

// Deforma una geometría con ruido coherente (rocas, matas).
export function jitterGeo(geo, amt, seed) {
  const n = perlin2(seed);
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const k = 1 + amt * n(x * 1.7 + z * 0.9 + 3.1, y * 1.9 - z * 1.3 + 7.7);
    p.setXYZ(i, x * k, y * k, z * k);
  }
  geo.computeVertexNormals();
  return geo;
}
