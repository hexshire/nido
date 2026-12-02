import * as THREE from 'three';
import { BULLETS, PLATFORMS, STOCKS, BIPODS, MUZZLES, SCOPES, RAILS, KILLFLASH, LRFS, CAMOS, byId } from './data.js';
import * as B from './ballistics.js';

// Corrige combinaciones inválidas (munición o cañón que no van con la plataforma).
export function normalizeBuild(build) {
  const b = { ...build };
  const plat = byId(PLATFORMS, b.platform);
  b.platform = plat.id;
  if (!plat.ammo.includes(b.ammo)) b.ammo = plat.ammo[0];
  if (!plat.barrels.includes(b.barrel)) b.barrel = plat.barrels[plat.barrels.length - 1];
  return b;
}

export function rifleStats(buildIn, atm) {
  const build = normalizeBuild(buildIn);
  const plat = byId(PLATFORMS, build.platform);
  const bullet = BULLETS[build.ammo];
  const stock = byId(STOCKS, build.stock);
  const bipod = byId(BIPODS, build.bipod);
  const muzzle = byId(MUZZLES, build.muzzle);
  const scope = byId(SCOPES, build.scope);
  const rail = byId(RAILS, build.rail);
  const kf = byId(KILLFLASH, build.killflash);
  const lrf = byId(LRFS, build.lrf);
  const camo = byId(CAMOS, build.camo);

  const mv = (bullet.mv + (build.barrel - bullet.baseIn) * bullet.mvPerIn) * muzzle.mv;
  const load = B.makeLoad(bullet, mv, plat.twist, atm, { mvSd: bullet.sd });
  const sightH = plat.sightH;
  const zero = B.zeroAngle(load, atm, 100, sightH);
  const zeroMil = zero / B.MIL;

  const supWeight = muzzle.id === 'supresor' ? muzzle.weight * (bullet.diaIn / 0.308) : muzzle.weight;
  const barrelWeight = (build.barrel - 24) * 0.06;
  const weight = plat.weight + stock.weight + bipod.weight + supWeight + scope.weight + kf.weight + barrelWeight;

  // Retroceso libre aproximado: impulso de bala + gases.
  const momentum = 1.75 * load.massKg * mv;
  let recoilJ = (momentum * momentum) / (2 * weight) * muzzle.recoil * (plat.recoilSystem || 1);
  const kickMil = Math.min(12, Math.max(0.6, recoilJ * 0.11));

  const precisionMoa = Math.hypot(plat.moa, bullet.moa) * (build.barrel < 22 ? 1.1 : 1);
  const sigmaMil = (precisionMoa * B.MOA_IN_MIL) / 3;

  const swayMil = 0.2 * stock.sway * bipod.sway * Math.sqrt(7 / weight);

  const railMil = rail.moa * B.MOA_IN_MIL;
  const upMil = scope.travel / 2 - zeroMil + railMil;
  const downMil = scope.travel / 2 + zeroMil - railMil;

  const sup = B.supersonicRange(load, atm);
  const s1000 = B.solve(load, atm, { range: 1000, zero, sightH, coriolis: false, spin: false, curvature: false });
  const w1000 = B.solve(load, atm, { range: 1000, zero, sightH, coriolis: false, spin: false, curvature: false, wind: [1, 0] });
  const energy0 = 0.5 * load.massKg * mv * mv;

  return {
    build, plat, bullet, stock, bipod, muzzle, scope, rail, kf, lrf, camo,
    mv, load, sightH, zero, zeroMil, weight, recoilJ, kickMil, precisionMoa, sigmaMil, swayMil,
    railMil, upMil, downMil, canZero: downMil >= 0.2,
    supersonic: sup,
    drop1000: s1000 ? s1000.elevMil : NaN,
    wind1000: s1000 && w1000 ? Math.abs(w1000.windMil - s1000.windMil) : NaN,
    vel1000: s1000 ? s1000.vel : NaN,
    tof1000: s1000 ? s1000.tof : NaN,
    energy0,
    energy1000: s1000 ? s1000.energy : NaN,
    signature: muzzle.signature,
    dust: muzzle.dust,
    glint: scope.glint * kf.glint,
    boltTime: plat.action === 'semi' ? 0.45 : 1.35,
    mag: plat.mag,
  };
}

// Modelo 3D del rifle armado. Eje del ánima sobre z, boca hacia -z, origen en el ocular.
export function buildRifleModel(st, { simple = false } = {}) {
  const g = new THREE.Group();
  const metal = new THREE.MeshStandardMaterial({ color: 0x2a2c2d, metalness: 0.55, roughness: 0.45 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x18191a, metalness: 0.3, roughness: 0.7 });
  const wrapColor = st.camo.wrap;
  const furniture = new THREE.MeshStandardMaterial({ color: st.stock.id === 'fibra' ? wrapColor : st.stock.color, metalness: 0.15, roughness: 0.85 });
  const wrap = new THREE.MeshStandardMaterial({ color: wrapColor, roughness: 0.95 });

  const box = (w, h, l, mat, x, y, z) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, l), mat);
    m.position.set(x, y, z);
    g.add(m);
    return m;
  };
  const cyl = (r0, r1, l, mat, x, y, z, seg = 16) => {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(r1, r0, l, seg), mat);
    m.rotation.x = Math.PI / 2;
    m.position.set(x, y, z);
    g.add(m);
    return m;
  };

  const sh = st.sightH;
  const bore = st.plat.bore;
  const bl = st.build.barrel * 0.0254;
  const big = st.plat.id === 'm82' || st.plat.id === 'm200';

  // Cajón de mecanismos y cerrojo
  box(0.062, 0.07, 0.26, metal, 0, 0, 0.1);
  if (st.plat.action === 'bolt') {
    cyl(0.009, 0.009, 0.07, metal, 0.045, 0.0, 0.16, 8).rotation.set(0, 0, Math.PI / 2);
    const knob = new THREE.Mesh(new THREE.SphereGeometry(0.014, 10, 8), dark);
    knob.position.set(0.08, -0.01, 0.16);
    g.add(knob);
  }
  // Culata / chasis
  if (st.stock.id === 'chasis') {
    box(0.05, 0.03, 0.34, furniture, 0, -0.035, 0.38);
    box(0.045, 0.13, 0.03, furniture, 0, -0.06, 0.56);
    box(0.05, 0.05, 0.12, furniture, 0, 0.02, 0.44); // carrillera
    box(0.06, 0.04, 0.38, furniture, 0, -0.03, -0.12); // guardamanos
  } else {
    box(0.06, 0.1, 0.36, furniture, 0, -0.045, 0.38);
    box(0.05, 0.14, 0.05, furniture, 0, -0.05, 0.56);
    box(0.066, 0.06, 0.42, furniture, 0, -0.035, -0.12);
  }
  // Empuñadura y cargador
  box(0.035, 0.1, 0.045, dark, 0, -0.09, 0.27).rotation.x = -0.3;
  box(0.05, big ? 0.13 : 0.08, big ? 0.1 : 0.07, dark, 0, -0.08, 0.06);
  // Cañón
  const br = bore * (big ? 1.6 : 1.4);
  cyl(br * 1.25, br, bl, metal, 0, 0, -0.03 - bl / 2, 14);
  const muzzleZ = -0.03 - bl;
  if (st.muzzle.id === 'freno') {
    const brk = cyl(br * 1.7, br * 1.7, big ? 0.13 : 0.08, dark, 0, 0, muzzleZ - 0.04);
    if (big) brk.scale.set(1.6, 1, 1);
  } else if (st.muzzle.id === 'supresor') {
    const sl = big ? 0.3 : 0.2;
    cyl(0.024 * (big ? 1.5 : 1), 0.024 * (big ? 1.5 : 1), sl, wrap, 0, 0, muzzleZ - sl / 2 + 0.03);
  }
  // Bípode
  if (st.bipod.id !== 'mochila' && !simple) {
    const legL = 0.22;
    for (const s of [-1, 1]) {
      const leg = cyl(0.006, 0.006, legL, dark, s * 0.03, -0.11, -0.25, 8);
      leg.rotation.set(Math.PI / 2 + 1.2, 0, s * 0.35);
    }
  }
  // Mira
  const sc = st.scope;
  const tubeL = sc.maxMag >= 25 ? 0.36 : 0.32;
  cyl(0.015, 0.015, tubeL, metal, 0, sh, 0.02 - tubeL / 2 + 0.12);
  cyl(0.028, 0.017, 0.06, metal, 0, sh, 0.14); // ocular
  const objR = sc.obj + 0.006;
  cyl(0.016, objR, 0.06, metal, 0, sh, 0.02 - tubeL + 0.1);
  cyl(objR, objR, 0.05, metal, 0, sh, 0.02 - tubeL + 0.05);
  if (st.kf.id === 'si') cyl(objR + 0.002, objR + 0.002, 0.04, dark, 0, sh, 0.02 - tubeL + 0.005);
  // Torretas
  const tur = cyl(0.016, 0.016, 0.028, dark, 0, sh + 0.026, -0.02);
  tur.rotation.x = 0;
  const tur2 = cyl(0.014, 0.014, 0.024, dark, 0.026, sh, -0.02);
  tur2.rotation.set(0, 0, Math.PI / 2);
  // Anillas
  box(0.04, sh - 0.012, 0.022, dark, 0, sh / 2, 0.02);
  box(0.04, sh - 0.012, 0.022, dark, 0, sh / 2, -0.12);
  // Riel
  box(0.022, 0.008, 0.24, dark, 0, 0.038, -0.04);

  g.traverse((o) => { if (o.isMesh) { o.castShadow = false; o.receiveShadow = false; } });
  return g;
}
