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

// El modelo 3D vive en riflemodel.js.
export { buildRifleModel } from './riflemodel.js';
