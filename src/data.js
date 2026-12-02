// Datos del juego: balas reales, plataformas, piezas, camuflajes y terrenos.
// Los coeficientes balísticos (G7) y velocidades son valores publicados aproximados.

export const BULLETS = {
  '308_175': { cal: '.308 Win', name: '175 gr SMK', grains: 175, diaIn: 0.308, lenIn: 1.24, g7: 0.243, mv: 792, baseIn: 24, mvPerIn: 7.0, sd: 4, moa: 0.25 },
  '308_178': { cal: '.308 Win', name: '178 gr ELD-M', grains: 178, diaIn: 0.308, lenIn: 1.35, g7: 0.278, mv: 780, baseIn: 24, mvPerIn: 7.0, sd: 3.5, moa: 0.25 },
  '65_140': { cal: '6.5 Creedmoor', name: '140 gr ELD-M', grains: 140, diaIn: 0.264, lenIn: 1.4, g7: 0.326, mv: 826, baseIn: 26, mvPerIn: 6.5, sd: 3, moa: 0.2 },
  '65_147': { cal: '6.5 Creedmoor', name: '147 gr ELD-M', grains: 147, diaIn: 0.264, lenIn: 1.47, g7: 0.351, mv: 810, baseIn: 26, mvPerIn: 6.5, sd: 3, moa: 0.2 },
  '300_215': { cal: '.300 Win Mag', name: '215 gr Hybrid', grains: 215, diaIn: 0.308, lenIn: 1.5, g7: 0.354, mv: 870, baseIn: 26, mvPerIn: 8.5, sd: 4, moa: 0.25 },
  '300_230': { cal: '.300 Win Mag', name: '230 gr Hybrid', grains: 230, diaIn: 0.308, lenIn: 1.6, g7: 0.368, mv: 850, baseIn: 26, mvPerIn: 8.5, sd: 4, moa: 0.25 },
  '338_250': { cal: '.338 Lapua Mag', name: '250 gr Scenar', grains: 250, diaIn: 0.338, lenIn: 1.55, g7: 0.322, mv: 905, baseIn: 27, mvPerIn: 9, sd: 4, moa: 0.25 },
  '338_300': { cal: '.338 Lapua Mag', name: '300 gr Scenar', grains: 300, diaIn: 0.338, lenIn: 1.75, g7: 0.381, mv: 825, baseIn: 27, mvPerIn: 9, sd: 4, moa: 0.25 },
  '375_350': { cal: '.375 CheyTac', name: '350 gr sólida de cobre', grains: 350, diaIn: 0.375, lenIn: 2.0, g7: 0.43, mv: 930, baseIn: 29, mvPerIn: 10, sd: 4, moa: 0.3 },
  '50_750': { cal: '.50 BMG', name: '750 gr A-Max', grains: 750, diaIn: 0.51, lenIn: 2.5, g7: 0.52, mv: 860, baseIn: 29, mvPerIn: 8, sd: 6, moa: 0.5 },
  '50_647': { cal: '.50 BMG', name: '647 gr M33 (munición común)', grains: 647, diaIn: 0.51, lenIn: 2.31, g7: 0.33, mv: 887, baseIn: 29, mvPerIn: 8, sd: 9, moa: 1.5 },
};

export const PLATFORMS = [
  { id: 'm24', name: 'Cerrojo táctico', ref: 'tipo M24', cal: '.308 Win', ammo: ['308_175', '308_178'], barrels: [20, 24, 26], twist: 11.25, weight: 5.4, action: 'bolt', mag: 5, moa: 0.6, sightH: 0.045, bore: 0.0105 },
  { id: 'prs65', name: 'Chasis de precisión', ref: 'tipo PRS', cal: '6.5 Creedmoor', ammo: ['65_140', '65_147'], barrels: [22, 24, 26], twist: 8, weight: 5.9, action: 'bolt', mag: 10, moa: 0.45, sightH: 0.05, bore: 0.01 },
  { id: 'm2010', name: 'Cerrojo magnum', ref: 'tipo M2010', cal: '.300 Win Mag', ammo: ['300_215', '300_230'], barrels: [24, 26], twist: 10, weight: 6.6, action: 'bolt', mag: 5, moa: 0.55, sightH: 0.05, bore: 0.0115 },
  { id: 'awm', name: 'Largo alcance', ref: 'tipo AWM', cal: '.338 Lapua Mag', ammo: ['338_250', '338_300'], barrels: [24, 27], twist: 10, weight: 6.9, action: 'bolt', mag: 5, moa: 0.5, sightH: 0.055, bore: 0.0125 },
  { id: 'm200', name: 'Ultra largo alcance', ref: 'tipo M200', cal: '.375 CheyTac', ammo: ['375_350'], barrels: [29], twist: 10, weight: 12.3, action: 'bolt', mag: 7, moa: 0.5, sightH: 0.06, bore: 0.014 },
  { id: 'm82', name: 'Antimaterial semiautomático', ref: 'tipo M82', cal: '.50 BMG', ammo: ['50_750', '50_647'], barrels: [29], twist: 15, weight: 13.5, action: 'semi', mag: 10, moa: 1.4, sightH: 0.065, bore: 0.018, recoilSystem: 0.55 },
];

export const STOCKS = [
  { id: 'fibra', name: 'Culata fija de fibra', weight: 0, sway: 1.0, color: 0x3b3a33 },
  { id: 'chasis', name: 'Chasis de aluminio ajustable', weight: 0.7, sway: 0.82, color: 0x2c2e2b },
  { id: 'carbono', name: 'Culata de carbono liviana', weight: -0.6, sway: 1.15, color: 0x1f2021 },
];

export const BIPODS = [
  { id: 'mochila', name: 'Sin bípode (apoyo en la mochila)', weight: 0, sway: 1.4 },
  { id: 'bipode', name: 'Bípode de patas regulables', weight: 0.45, sway: 1.0 },
  { id: 'pivote', name: 'Bípode con pivote + bolsa trasera', weight: 0.75, sway: 0.72 },
];

export const MUZZLES = [
  { id: 'nada', name: 'Boca desnuda', weight: 0, recoil: 1, signature: 1, dust: 1, mv: 1, sound: 1 },
  { id: 'freno', name: 'Freno de boca', weight: 0.3, recoil: 0.55, signature: 1.25, dust: 2.1, mv: 1, sound: 1.3 },
  { id: 'supresor', name: 'Supresor', weight: 0.65, recoil: 0.78, signature: 0.32, dust: 0.45, mv: 1.008, sound: 0.3 },
];

// travel: recorrido total de la torreta de elevación (mil). click: un clic en su unidad.
export const SCOPES = [
  { id: 's416', name: '4-16×44 FFP · MIL', minMag: 4, maxMag: 16, ffp: true, unit: 'mil', click: 0.1, travel: 26, weight: 0.75, glint: 0.8, reticle: 'mildot', fovK: 22, obj: 0.022 },
  { id: 's525', name: '5-25×56 FFP · MIL', minMag: 5, maxMag: 25, ffp: true, unit: 'mil', click: 0.1, travel: 30, weight: 1.0, glint: 1.0, reticle: 'tree', fovK: 21, obj: 0.028 },
  { id: 's735', name: '7-35×56 FFP · MIL', minMag: 7, maxMag: 35, ffp: true, unit: 'mil', click: 0.1, travel: 28, weight: 1.25, glint: 1.15, reticle: 'tree', fovK: 20, obj: 0.028 },
  { id: 's315', name: '3-15×50 SFP · MOA', minMag: 3, maxMag: 15, ffp: false, unit: 'moa', click: 0.25, travel: 17.5, weight: 0.65, glint: 1.0, reticle: 'duplex', fovK: 22, obj: 0.025 },
];

export const RAILS = [
  { id: '0', name: 'Riel de 0 MOA', moa: 0 },
  { id: '20', name: 'Riel de 20 MOA', moa: 20 },
  { id: '40', name: 'Riel de 40 MOA', moa: 40 },
];

export const KILLFLASH = [
  { id: 'no', name: 'Sin killflash', glint: 1, dim: 1, weight: 0 },
  { id: 'si', name: 'Killflash (panal anti-reflejo)', glint: 0.12, dim: 0.9, weight: 0.05 },
];

export const LRFS = [
  { id: 'no', name: 'Sin telémetro (medís con la retícula)', max: 0 },
  { id: 'b1500', name: 'Binocular telémetro 1.500 m', max: 1500 },
  { id: 't2500', name: 'Telémetro 2.500 m', max: 2500 },
  { id: 't4000', name: 'Telémetro 4.000 m con brújula', max: 4000 },
];

// match: multiplicador de visibilidad según terreno (1 = se funde).
export const CAMOS = [
  { id: 'arido', name: 'Ghillie árido', colors: [0xb59a6c, 0x8c7450, 0xcab68a, 0x6f5d40], wrap: 0xa38b62, match: { desierto: 1.0, selva: 1.75, urbano: 1.3 } },
  { id: 'selva', name: 'Ghillie selva', colors: [0x3f5326, 0x55692e, 0x2c3a1c, 0x6b6a3a], wrap: 0x4a5a2c, match: { desierto: 1.8, selva: 1.0, urbano: 1.5 } },
  { id: 'urbano', name: 'Ghillie urbano (grises)', colors: [0x6d6c68, 0x4e4e4b, 0x8a8984, 0x5c574e], wrap: 0x5c5b57, match: { desierto: 1.45, selva: 1.6, urbano: 1.0 } },
  { id: 'multicam', name: 'Uniforme multicam (sin ghillie)', colors: [0x8b7d5c, 0x5f6040, 0xa49473, 0x4b4434], wrap: 0x7d7255, match: { desierto: 1.35, selva: 1.35, urbano: 1.4 } },
];

export const BIOMES = {
  desierto: {
    id: 'desierto',
    name: 'Desierto',
    blurb: 'Dunas y mesetas de roca. Calor fuerte: mucho espejismo y viento.',
    latitude: 31.6,
    tempC: 38,
    altitude: 900,
    humidity: 0.12,
    wind: 5.0,
    gust: 0.32,
    mirage: 1.0,
    z0: 0.01,
    fog: 0xe3cfab,
    fogDensity: 0.00017,
    skyTop: 0x4f86c4,
    skyHorizon: 0xead8b6,
    dust: 0xc9a979,
  },
  selva: {
    id: 'selva',
    name: 'Selva',
    blurb: 'Lomas cubiertas de árboles y un río en el medio. Aire húmedo y pesado.',
    latitude: -3.1,
    tempC: 31,
    altitude: 120,
    humidity: 0.9,
    wind: 2.2,
    gust: 0.4,
    mirage: 0.35,
    z0: 0.4,
    fog: 0xb9c7b8,
    fogDensity: 0.00034,
    skyTop: 0x5b88b8,
    skyHorizon: 0xcfd9cf,
    dust: 0x6f6a4d,
  },
  urbano: {
    id: 'urbano',
    name: 'Ciudad en ruinas',
    blurb: 'Azoteas, calles vacías y escombros. Viento que se encajona entre edificios.',
    latitude: -34.6,
    tempC: 17,
    altitude: 25,
    humidity: 0.65,
    wind: 4.0,
    gust: 0.45,
    mirage: 0.5,
    z0: 0.3,
    fog: 0xb6b9bd,
    fogDensity: 0.00026,
    skyTop: 0x6a8db5,
    skyHorizon: 0xd2d5d8,
    dust: 0x9a968c,
  },
};

export const TIMES = {
  manana: { id: 'manana', name: 'Mañana', note: 'Sol bajo a tu espalda: los reflejos enemigos te llegan a vos.', elev: 13, behind: true, tint: 0xffd9a8 },
  mediodia: { id: 'mediodia', name: 'Mediodía', note: 'Sol alto: casi no hay reflejos, pero hay más espejismo.', elev: 64, behind: null, tint: 0xfff6ea },
  tarde: { id: 'tarde', name: 'Tarde', note: 'Sol bajo de frente: tu mira puede brillar para ellos.', elev: 13, behind: false, tint: 0xffc48a },
};

export const DIFFICULTIES = {
  asistida: { id: 'asistida', name: 'Asistida', note: 'Calculadora balística completa, aviso de dirección del disparo y enemigos más lentos.', detect: 0.7, aimErr: 2.0, aimDecay: 0.7, bearingErr: 6, firstDelay: [5, 7], interval: [7, 9] },
  realista: { id: 'realista', name: 'Realista', note: 'Solo tarjeta de datos: el viento lejano, el giro y Coriolis los calculás vos.', detect: 1.0, aimErr: 1.4, aimDecay: 0.58, bearingErr: 18, firstDelay: [3, 5], interval: [5.5, 7.5] },
};

export const DEFAULT_BUILD = {
  platform: 'awm',
  barrel: 27,
  ammo: '338_300',
  stock: 'chasis',
  bipod: 'pivote',
  muzzle: 'supresor',
  scope: 's525',
  rail: '20',
  killflash: 'si',
  lrf: 't2500',
  camo: 'arido',
};

export const byId = (list, id) => list.find((x) => x.id === id) || list[0];
