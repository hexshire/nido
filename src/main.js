import * as THREE from 'three';
import { BIOMES, TIMES, DIFFICULTIES, DEFAULT_BUILD } from './data.js';
import * as B from './ballistics.js';
import { rifleStats, buildRifleModel, normalizeBuild } from './rifle.js';
import { World } from './world.js';
import { makeWind, windClock } from './wind.js';
import { U, skyMaterial, opticMaterial } from './shaders.js';
import { FX, Motes } from './fx.js';
import { Sound } from './audio.js';
import { Enemy, pickEnemySpots, hitCapsules } from './enemies.js';
import { drawReticle, drawBinoReticle } from './reticle.js';
import { NestMap } from './nestmap.js';
import * as UI from './ui.js';
import { rng, gauss, clamp, smooth, lerp } from './noise.js';
import { Tutorial, findTutorialLayout } from './tutorial.js';
import { loadBiomeTextures } from './textures.js';
import { Team, Ally, pickAllySpots } from './team.js';

// El tutorial usa siempre las mismas condiciones y el rifle de fábrica.
const TUT = { biome: 'desierto', time: 'manana', diff: 'asistida', enemies: 0 };

const $ = UI.$;
const MIL = 0.001;
const MASK_R = 0.46;
const BINO_FOV = 6.5;

const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* sin almacenamiento */ } },
};

const G = {
  settings: Object.assign({ biome: 'desierto', time: 'manana', diff: 'asistida', enemies: 2 }, store.get('nido-settings', {})),
  build: normalizeBuild(Object.assign({}, DEFAULT_BUILD, store.get('nido-build', {}))),
  phase: 'menu',
  time: 0,
  paused: false,
  enemies: [],
  allies: [],
  team: null,
  shots: [],
  marks: [],
  pins: [],
  pinSel: 0,
  soundMarks: [],
  events: [],
  score: { shots: 0, hits: 0, kills: 0, longest: 0, firstRound: 0 },
  kestrel: { wx: 0, wz: 0, clock: 12, gust: 0 },
  sunDir: new THREE.Vector3(0, 1, 0),
  sens: 1,
  rand: Math.random,
  tutorialMode: false,
  extraTargets: [],
  // Distancias a las que puede haber tiradores: siempre al alcance de tu rifle (bala todavía supersónica).
  rangeBand() {
    const key = JSON.stringify(this.build) + this.atm.tempC + this.biome.id;
    if (this._band?.key !== key) {
      const st = rifleStats(this.build, this.atm);
      this._band = { key, v: [350, clamp(Math.floor((st.supersonic * 0.95) / 50) * 50, 600, 1300)] };
    }
    return this._band.v;
  },
  saveSettings() { store.set('nido-settings', this.settings); },
  saveBuild() { store.set('nido-build', this.build); },
};
window.__nido = G;
G.sound = new Sound();

// ---------- render ----------
const canvas = $('#view');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, logarithmicDepthBuffer: true, powerPreference: 'high-performance' });
// Calidad gráfica: 'alta' usa antialiasing 4x y más resolución; 'media' es para máquinas lentas.
let quality = store.get('nido-quality', 'alta');
let PR = 1;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(55, 1, 0.03, 30000);
camera.rotation.order = 'YXZ';
scene.add(camera);
G.scene = scene;
G.camera = camera;
G.renderer = renderer;

const hemi = new THREE.HemisphereLight(0xdfe8ff, 0x6b5a44, 1.1);
const sun = new THREE.DirectionalLight(0xffffff, 2.6);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -60, right: 60, top: 60, bottom: -60, near: 1, far: 1200 });
sun.shadow.bias = -0.0005;
sun.shadow.normalBias = 0.05;
scene.add(hemi, sun, sun.target);
const skyMat = skyMaterial();
const sky = new THREE.Mesh(new THREE.SphereGeometry(20000, 32, 16), skyMat);
sky.frustumCulled = false;
sky.renderOrder = -1000;
scene.add(sky);

const post = opticMaterial();
let rt = null;
// El rifle en primera persona se dibuja siempre por delante del mundo: su profundidad se comprime
// hasta quedar más cerca que el plano cercano, así no se mete dentro de paredes, pretiles ni rocas.
function drawInFront(group) {
  const seen = new Set();
  group.traverse((o) => {
    for (const m of Array.isArray(o.material) ? o.material : o.material ? [o.material] : []) {
    if (seen.has(m)) continue;
    seen.add(m);
    m.onBeforeCompile = (sh) => {
      sh.fragmentShader = sh.fragmentShader.replace('#include <logdepthbuf_fragment>', `#include <logdepthbuf_fragment>
        #if defined( USE_LOGDEPTHBUF ) && defined( USE_LOGDEPTHBUF_EXT )
          gl_FragDepthEXT = log2( vFragDepth ) * logDepthBufFC * 0.5 * 0.02;
        #endif`);
    };
    m.customProgramCacheKey = () => 'fp-front';
    m.needsUpdate = true;
    }
  });
}
function makeRT() {
  if (rt) { rt.depthTexture.dispose(); rt.dispose(); }
  const high = quality === 'alta';
  PR = high ? Math.min(window.devicePixelRatio || 1, 1.5) : 1;
  renderer.setPixelRatio(PR);
  rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: high ? 4 : 0 });
  rt.depthTexture = new THREE.DepthTexture(4, 4);
  rt.depthTexture.type = THREE.FloatType;
  post.uniforms.tColor.value = rt.texture;
  post.uniforms.tDepth.value = rt.depthTexture;
  post.uniforms.uFx.value = high ? 1 : 0;
  renderer.shadowMap.enabled = true;
}
makeRT();
post.uniforms.uLogFar.value = Math.log2(camera.far + 1);
post.uniforms.uMaskR.value = MASK_R;
const postScene = new THREE.Scene();
const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), post);
quad.frustumCulled = false;
postScene.add(quad);
const postCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

const overlay = $('#overlay');
const octx = overlay.getContext('2d');

function resize() {
  const w = innerWidth, h = innerHeight;
  renderer.setSize(w, h, false);
  rt.setSize(Math.round(w * PR), Math.round(h * PR));
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  post.uniforms.uRes.value.set(w * PR, h * PR);
  const d = Math.min(2, window.devicePixelRatio || 1);
  overlay.width = Math.round(w * d);
  overlay.height = Math.round(h * d);
}
addEventListener('resize', resize);
resize();

const fovFor = (trueDeg) => {
  const t = Math.tan(((trueDeg * Math.PI) / 180) / 2) / (2 * MASK_R);
  return (2 * Math.atan(t) * 180) / Math.PI;
};

// ---------- jugador ----------
class Player {
  constructor(x, z, ground, yaw) {
    this.nx = x; this.nz = z; this.nGround = ground; this.nestYaw = yaw; this.homeYaw = yaw; this.turnAccum = 0;
    this.ox = 0; this.oz = 0;
    this.yaw = yaw; this.pitch = -0.005;
    this.stance = 'prone';
    this.stanceT = 0;
    this.view = 'eye';
    const sc = G.stats.scope;
    this.mag = clamp(12, sc.minMag, sc.maxMag);
    this.focus = 600;
    this.elev = 0;
    this.windDial = 0;
    this.hold = false; this.holdT = 0; this.gasp = 0;
    this.pulse = 70;
    this.moving = false; this.movedAt = -99; this.moveAccum = 0;
    this.bolt = 0; this.rounds = G.stats.mag; this.reserve = G.stats.mag * 3; this.reloading = 0;
    this.alive = true;
    this.sway = [0, 0]; this.recoil = [0, 0]; this.shake = 0;
    this.lastRange = null;
    this.cover = 0.5; this.skylineRisk = false; this.sunInFront = false;
  }
  get x() { return this.nx + this.ox; }
  get z() { return this.nz + this.oz; }
  get ground() { return G.world.groundH(this.x, this.z); }
  get eyeH() {
    const a = this.stance === 'prone' ? 0.32 : 0.95, b = this.stance === 'prone' ? 0.95 : 0.32;
    return this.stanceT > 0 ? lerp(a, b, this.stanceT / 1.2) : a;
  }
  eyeTrue() {
    const x = this.x, z = this.z;
    return [x, G.world.toTrueY(x, this.ground + this.eyeH, z), z];
  }
  bodyFwd() { return [Math.sin(this.nestYaw), 0, -Math.cos(this.nestYaw)]; }
  centerTrue() {
    const e = this.eyeTrue(), f = this.bodyFwd();
    // el enemigo apunta a lo que ve: la cabeza y los hombros asomando
    return this.stance === 'prone' ? [e[0] - f[0] * 0.08, e[1] - 0.06, e[2] - f[2] * 0.08] : [e[0], e[1] - 0.2, e[2]];
  }
  capsules() {
    const e = this.eyeTrue(), f = this.bodyFwd();
    const at = (b, dy) => [e[0] - f[0] * b, e[1] + dy, e[2] - f[2] * b];
    if (this.stance === 'prone') {
      return [
        { a: at(0.06, -0.04), b: at(0.06, -0.04), r: 0.14 },
        { a: at(0.3, -0.14), b: at(0.95, -0.17), r: 0.21 },
        { a: at(1.0, -0.21), b: at(1.75, -0.24), r: 0.13 },
      ];
    }
    return [
      { a: at(0, 0), b: at(0, 0), r: 0.14 },
      { a: at(0.05, -0.25), b: at(0.05, -0.62), r: 0.22 },
    ];
  }
  movedSince(t) { return this.movedAt > t; }
  visibility(e) {
    const camo = G.stats.camo.match[G.biome.id];
    const cover = 1.25 - 0.85 * this.cover;
    const stance = this.stance === 'prone' ? 1 : 1.8;
    const since = G.time - this.movedAt;
    const move = this.moving || this.stanceT > 0 ? 3 : since < 2 ? 1.6 : 1;
    const sky = e.skyline ? 2.2 : 1;
    return camo * cover * stance * move * sky;
  }
  glintToward(e) {
    if (this.view === 'eye') return 0;
    const P = this.eyeTrue(), E = e.eyeTrue();
    const d = [E[0] - P[0], E[1] - P[1], E[2] - P[2]];
    const l = Math.hypot(d[0], d[1], d[2]);
    d[0] /= l; d[1] /= l; d[2] /= l;
    const S = G.sunDir;
    const sunTerm = smooth(0.8, 0.985, S.x * d[0] + S.y * d[1] + S.z * d[2]);
    const f = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
    const aim = smooth(Math.cos(0.25), Math.cos(0.03), f.x * d[0] + f.y * d[1] + f.z * d[2]);
    return sunTerm * aim * G.stats.glint;
  }
  recomputeExposure() {
    this.cover = G.world.coverAt(this.x, this.z);
    for (const e of G.enemies) e.skyline = this._skyline(e);
    this.skylineRisk = G.enemies.some((e) => e.skyline);
  }
  _skyline(e) {
    const P = this.eyeTrue(), E = e.eyeTrue();
    const d = [P[0] - E[0], P[1] - E[1], P[2] - E[2]];
    const l = Math.hypot(d[0], d[1], d[2]);
    d[0] /= l; d[1] /= l; d[2] /= l;
    const start = [P[0] + d[0] * 1.5, P[1] + d[1] * 1.5, P[2] + d[2] * 1.5];
    return !G.world.raycast(start, d, 600);
  }
  setView(v) {
    if (v !== 'eye' && (this.moving || this.stanceT > 0)) return;
    this.view = v;
    if (G.fpRifle) G.fpRifle.visible = v === 'eye';
  }

  update(dt) {
    const st = G.stats;
    if (this.reloading > 0) {
      this.reloading -= dt;
      if (this.reloading <= 0) {
        const n = Math.min(st.mag - this.rounds, this.reserve);
        this.rounds += n; this.reserve -= n;
        UI.log('Cargador listo.');
      }
    }
    if (this.bolt > 0) this.bolt -= dt;

    // reacomodarse dentro del nido
    let mx = 0, mz = 0;
    if (keys.has('KeyW')) mz += 1;
    if (keys.has('KeyS')) mz -= 1;
    if (keys.has('KeyA')) mx -= 1;
    if (keys.has('KeyD')) mx += 1;
    const wasMoving = this.moving;
    this.moving = false;
    if ((mx || mz) && this.stanceT <= 0) {
      const sp = this.stance === 'prone' ? 0.45 : 0.8;
      const fx = Math.sin(this.yaw), fz = -Math.cos(this.yaw);
      const rx = Math.cos(this.yaw), rz = Math.sin(this.yaw);
      const l = Math.hypot(mx, mz);
      const dx = ((fx * mz + rx * mx) / l) * sp * dt, dz = ((fz * mz + rz * mx) / l) * sp * dt;
      const nox = this.ox + dx, noz = this.oz + dz;
      if (Math.hypot(nox, noz) <= 3.2) {
        const gnew = G.world.groundH(this.nx + nox, this.nz + noz);
        if (Math.abs(gnew - this.nGround) < 1.0) {
          this.ox = nox; this.oz = noz;
          this.moving = true;
          this.moveAccum += Math.hypot(dx, dz);
          this.movedAt = G.time;
        }
      } else if (!this._edgeWarned) {
        this._edgeWarned = true;
        UI.log('Ese es el borde de tu nido: más lejos te descubren.');
      }
      if (this.view !== 'eye') this.setView('eye');
    }
    if (wasMoving && !this.moving && this.moveAccum > 0.5) {
      for (const e of G.enemies) e.onPlayerMoved(this.moveAccum);
      this.moveAccum = 0;
      this.recomputeExposure();
    }
    if (this.stanceT > 0) {
      this.stanceT -= dt;
      this.movedAt = G.time;
      if (this.stanceT <= 0) {
        this.stanceT = 0;
        for (const e of G.enemies) e.onPlayerMoved(0.6);
        this.recomputeExposure();
      }
    }

    // respiración
    const shift = keys.has('ShiftLeft') || keys.has('ShiftRight');
    if (shift && this.gasp <= 0) {
      this.hold = true;
      this.holdT += dt;
      if (this.holdT > 7) { this.hold = false; this.gasp = 3.5; this.holdT = 0; UI.log('Te quedaste sin aire.'); }
    } else {
      this.hold = false;
      this.holdT = Math.max(0, this.holdT - dt * 1.4);
    }
    if (this.gasp > 0) this.gasp -= dt;

    // pulso
    const base = this.stance === 'prone' ? 64 : 72;
    if (this.moving) this.pulse = Math.min(110, this.pulse + dt * 6);
    this.pulse += (base - this.pulse) * (1 - Math.exp(-dt / 18));

    // balanceo (mil)
    const t = G.time;
    const breathF = this.hold ? (this.holdT < 5 ? 0.18 : lerp(0.18, 1.7, (this.holdT - 5) / 2)) : this.gasp > 0 ? 2.3 : 1;
    const pulseF = 0.65 + this.pulse / 200;
    const amp = st.swayMil * (this.stance === 'prone' ? 1 : 2.6) * pulseF * breathF * (this.moving ? 4 : 1) * (this.view === 'bino' ? 2.2 : 1);
    const beat = (t * this.pulse) / 60;
    const bump = Math.exp(-(beat % 1) * 10) * 0.35;
    this.sway[0] = amp * (0.65 * Math.sin(t * 0.71 + 1.3) + 0.35 * Math.sin(t * 1.93));
    this.sway[1] = amp * (0.6 * Math.sin(t * 0.89) + 0.4 * Math.sin(t * 2.41 + 0.5) + bump) + (this.hold ? 0 : amp * 1.3 * Math.sin(t * Math.PI * 2 * 0.23));
    const k = Math.exp(-dt * 13); // la mira vuelve a su lugar en unas 4 décimas
    this.recoil[0] *= k;
    this.recoil[1] *= k;
    if (this.shake > 0) this.shake = Math.max(0, this.shake - dt);

    const f = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
    this.sunInFront = f.x * G.sunDir.x + f.y * G.sunDir.y + f.z * G.sunDir.z > 0.82;
  }
}

// ---------- flujo de pantallas ----------
const cfg = () => (G.tutorialMode ? TUT : G.settings);

function computeAtm() {
  const s = cfg();
  G.biome = BIOMES[s.biome];
  G.tod = TIMES[s.time];
  G.diff = DIFFICULTIES[s.diff];
  const dT = { manana: -6, mediodia: 2, tarde: 0 }[s.time];
  G.atm = B.atmosphere(G.biome.tempC + dT, G.biome.altitude, G.biome.humidity);
  G.mirageK = { manana: 0.6, mediodia: 1.3, tarde: 1.0 }[s.time];
}

const armory = new UI.Armory(G, {
  onBack: () => { armory.close(); UI.show('menu'); },
  onNext: () => { armory.close(); openNest(); },
});

function goArmory() {
  G.tutorialMode = false;
  G.sound.start();
  computeAtm();
  UI.show('armory');
  armory.open();
}

function disposeGroup(g) {
  g.traverse((o) => {
    if (o.geometry) o.geometry.dispose();
    if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => { if (m.map) m.map.dispose(); m.dispose(); });
  });
}

async function prepareWorld(seed = null) {
  computeAtm();
  const key = `${cfg().biome}|${cfg().time}|${seed ?? 'azar'}`;
  if (G.world && G.worldKey === key) return;
  UI.show('loading');
  $('#load-text').textContent = `Generando ${G.biome.name.toLowerCase()}…`;
  await new Promise((r) => setTimeout(r, 40));
  cleanupMission();
  if (G.world) { scene.remove(G.world.group); disposeGroup(G.world.group); }
  G.seed = seed ?? Math.floor(Math.random() * 1e6);
  G.rand = rng(G.seed + 11);
  G.world = new World(G.biome, G.seed);
  scene.add(G.world.group);
  G.worldKey = key;
  G.wind = makeWind(G.biome, G.rand);
  G.wind.applyUniforms();
  setupSky();
  loadBiomeTextures(G.biome.id, G.world);
  G.nestMap = null;
}

function setupSky() {
  const tod = G.tod, r = G.rand;
  let az;
  if (tod.behind === true) az = Math.PI + (r() - 0.5) * 0.8;
  else if (tod.behind === false) az = (r() - 0.5) * 0.8;
  else az = r() * Math.PI * 2;
  const el = (tod.elev * Math.PI) / 180;
  G.sunDir.set(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el));
  sun.color.setHex(tod.tint);
  // con el sol bajo el suelo recibe poca luz directa: sube la luz del cielo para que no quede negro
  sun.intensity = tod.elev < 20 ? 2.7 : 2.9;
  hemi.intensity = tod.elev < 20 ? 1.75 : 1.3;
  hemi.groundColor.setHex(G.biome.id === 'selva' ? 0x3d4a2a : G.biome.id === 'urbano' ? 0x5e5c58 : 0x8a7354);
  const low = tod.elev < 20;
  const id = G.biome.id;
  const fog = new THREE.Color(G.biome.fog);
  if (low) fog.lerp(new THREE.Color(tod.tint), 0.2);
  const dens = G.biome.fogDensity * (low ? 1.15 : 1);
  scene.fog = new THREE.FogExp2(fog, dens); // para el humo y el polvo; el mundo usa su propia bruma
  hemi.color.setHex(G.biome.skyTop).lerp(new THREE.Color(0xffffff), 0.55);
  U.uSunDir.value.copy(G.sunDir);
  U.uSunCol.value.setHex(tod.tint);
  U.uFogCol.value.copy(fog);
  U.uSunFog.value.copy(fog).lerp(new THREE.Color(low ? 0xffb066 : 0xfff3dc), low ? 0.7 : 0.35).multiplyScalar(low ? 1.25 : 1.1);
  U.uFogDensity.value = dens;
  let minH = Infinity;
  for (let i = 0; i < G.world.H.length; i += 7) if (G.world.H[i] < minH) minH = G.world.H[i];
  U.uFogBase.value = minH;
  U.uFogHeightK.value = { desierto: 0.004, selva: 0.012, urbano: 0.006 }[id];
  U.uCloudCover.value = { desierto: 0.3, selva: 0.62, urbano: 0.52 }[id] + (tod.id === 'mediodia' ? 0.05 : 0);
  U.uCloudOff.value.set(r() * 20, r() * 20);
  U.uBump.value = { desierto: 0.3, selva: 0.34, urbano: 0.16 }[id];
  skyMat.uniforms.uTop.value.setHex(G.biome.skyTop).multiplyScalar(low ? 0.88 : 1);
  U.uSkyTop.value.copy(skyMat.uniforms.uTop.value);
  U.uStrata.value = { desierto: 1, selva: 0.55, urbano: 0 }[id];
  bakeSunShadow();
  bakeEnvironment();
}

// Sombra del sol para todo el mapa: se dibuja una sola vez la profundidad vista desde el sol.
const SUN_RES = 4096;
let sunRT = null;
function bakeSunShadow() {
  const w = G.world;
  if (!sunRT) {
    sunRT = new THREE.WebGLRenderTarget(SUN_RES, SUN_RES);
    sunRT.depthTexture = new THREE.DepthTexture(SUN_RES, SUN_RES);
    sunRT.depthTexture.type = THREE.UnsignedIntType;
  }
  const el = Math.asin(G.sunDir.y);
  const R = 1760; // media diagonal del mapa
  const halfH = R * Math.sin(el) + 230; // visto desde el sol, el mapa queda aplastado
  const cam = new THREE.OrthographicCamera(-R, R, halfH, -halfH, 50, 7000);
  const c = new THREE.Vector3(0, 40, 0);
  cam.position.copy(c).addScaledVector(G.sunDir, 3500);
  cam.up.set(0, 1, 0);
  cam.lookAt(c);
  cam.updateMatrixWorld(true);
  cam.updateProjectionMatrix();
  const tmp = new THREE.Scene();
  tmp.overrideMaterial = new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide });
  const hidden = [w.meshes.water, w.meshes.far, w.meshes.grass, w.meshes.pebble, w.shadowGroup].filter(Boolean);
  const was = hidden.map((m) => m.visible);
  hidden.forEach((m) => { m.visible = false; });
  const parent = w.group.parent;
  tmp.add(w.group);
  const prevShadow = renderer.shadowMap.enabled;
  renderer.shadowMap.enabled = false;
  renderer.setRenderTarget(sunRT);
  renderer.clear();
  renderer.render(tmp, cam);
  renderer.setRenderTarget(null);
  renderer.shadowMap.enabled = prevShadow;
  if (parent) parent.add(w.group);
  hidden.forEach((m, i) => { m.visible = was[i]; });
  tmp.overrideMaterial.dispose();
  // sesgo: en suelo plano, un texel hacia el sol equivale a esta diferencia de profundidad
  const dv = (2 * halfH) / SUN_RES;
  const biasM = Math.max(0.9, (3.2 * dv) / Math.tan(el));
  U.tSunDepth.value = sunRT.depthTexture;
  U.uSunMat.value.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
  U.uSunBias.value.set(biasM / (cam.far - cam.near), 1 / SUN_RES, 1);
}

// Reflejos del cielo para el metal del rifle.
let envTex = null;
function bakeEnvironment() {
  const pm = new THREE.PMREMGenerator(renderer);
  const tmp = new THREE.Scene();
  const dome = new THREE.Mesh(sky.geometry, skyMat);
  dome.frustumCulled = false;
  tmp.add(dome);
  const rtEnv = pm.fromScene(tmp, 0, 1, 40000);
  if (envTex) envTex.dispose();
  envTex = rtEnv.texture;
  scene.environment = envTex;
  pm.dispose();
}

async function openNest() {
  G.tutorialMode = false;
  await prepareWorld();
  cleanupMission();
  G.world.setCurve(0, 0, false);
  U.uInvTwoR.value = 0;
  UI.show('nest');
  const s = G.settings;
  $('#nest-cond').textContent = `${G.biome.name} · ${G.tod.name} · ${G.diff.name} · ${s.enemies} contra ${s.enemies} · mapa de 2,4 km`;
  if (!G.nestMap) {
    const old = $('#nest-canvas');
    const cv = old.cloneNode();
    old.replaceWith(cv);
    G.nestMap = new NestMap(cv, G);
  }
  // el nido no se elige: se sortea cada vez
  G.nestMap.sel = G.nestMap.pickRandom();
  UI.nestInfo(G, G.nestMap.sel || { ok: false, reason: 'No encontré un nido con vista en este mapa. Probá con otro terreno.' }, placeNest);
  requestAnimationFrame(() => G.nestMap.draw());
}

function cleanupMission() {
  if (G.tutorial) { G.tutorial.dispose(); G.tutorial = null; }
  G.extraTargets = [];
  for (const e of G.enemies) e.dispose();
  G.enemies = [];
  for (const a of G.allies) a.dispose();
  G.allies = [];
  G.team = null;
  if (G.fx) G.fx.dispose();
  G.fx = null;
  if (G.motes) G.motes.dispose();
  G.motes = null;
  G.shots = [];
  G.marks = [];
  G.pins = [];
  G.pinSel = 0;
  G.soundMarks = [];
  G.events = [];
  G.ending = null;
  G.calcOpen = false;
  $('#calc').hidden = true;
  $('#help').hidden = true;
  $('#hud').hidden = true;
  if (G.phase === 'play' || G.phase === 'end') G.phase = 'idle';
  if (document.pointerLockElement) document.exitPointerLock();
}

function placeNest(sel, layout = null, tries = 0) {
  cleanupMission();
  G.nestSel = sel;
  const w = G.world;
  const x = sel.x, z = sel.z;
  // arrancás mirando hacia el centro del mapa (en el tutorial, hacia las placas); después girás libre los 360°
  const yaw = layout ? layout.yaw : Math.hypot(x, z) > 60 ? Math.atan2(-x, z) : 0;
  w.setCurve(x, z, true);
  U.uCurveCenter.value.set(x, z);
  U.uInvTwoR.value = 1 / (2 * B.R_EARTH);
  G.rand = rng(Math.floor(Math.random() * 1e9));
  G.env = B.makeEnv({
    atm: G.atm,
    latitude: G.biome.latitude,
    curveX: x,
    curveZ: z,
    rand: G.rand,
    windFn: (px, py, pz, t) => {
      const agl = w.toSurfY(px, py, pz) - w.terrainH(px, pz);
      const v = G.wind.at(px, pz, t, agl);
      return [v[0], 0, v[1]];
    },
  });
  G.stats = rifleStats(layout ? normalizeBuild({ ...DEFAULT_BUILD }) : G.build, G.atm);
  G.time = 0;
  G.score = { shots: 0, hits: 0, kills: 0, longest: 0, firstRound: 0 };
  G.shotsSinceKill = 0;
  G.dope = null;
  G.fx = new FX(scene);
  G.motes = new Motes(scene, G.biome);
  G.player = new Player(x, z, sel.gnd, yaw);
  w.trimAround(x, z, 20);
  const spots = layout ? [] : pickEnemySpots(G, cfg().enemies);
  if (!spots.length && !layout) {
    // desde este nido nadie te ve a distancia de tiro: se sortea otro
    const other = tries < 8 ? G.nestMap?.pickRandom() : null;
    if (other) return placeNest(other, null, tries + 1);
    w.setCurve(0, 0, false);
    U.uInvTwoR.value = 0;
    UI.show('nest');
    UI.nestInfo(G, { ok: false, reason: 'No encontré posiciones enemigas con vista a tu nido. Volvé a intentar.' }, placeNest);
    return;
  }
  // tu equipo: tantos compañeros como para igualar al enemigo
  const mates = layout ? [] : pickAllySpots(G, cfg().enemies - 1, spots);
  for (const s of [...spots, ...mates]) w.clearLane(s.x, s.z, s.yaw, 6);
  w.addGrass([
    { x, z, radius: 34, count: 3400, shortR: 60, clear: 0.9, boost: 0.25 },
    ...[...spots, ...mates].map((s) => ({ x: s.x, z: s.z, radius: 9, count: 420, lane: s.yaw, laneLen: 5, clear: 0.6, boost: 0.5 })),
  ]);
  G.enemies = spots.map((s, i) => new Enemy(G, s, i));
  G.allies = mates.map((s, i) => new Ally(G, s, i));
  G.team = layout ? null : new Team(G, G.allies);
  G.player.recomputeExposure();
  w.nearShadows(x, z);

  const gnd = sel.gnd;
  sun.position.set(x + G.sunDir.x * 500, gnd + G.sunDir.y * 500, z + G.sunDir.z * 500);
  sun.target.position.set(x, gnd, z);
  sun.target.updateMatrixWorld();

  if (G.fpRifle) { camera.remove(G.fpRifle); disposeGroup(G.fpRifle); }
  G.fpRifle = buildRifleModel(G.stats);
  drawInFront(G.fpRifle);
  // encuadre de primera persona: la mira y el cajón abajo a la derecha, el cañón apuntando al centro
  G.fpRifle.position.set(0.12, -0.105 - G.stats.sightH, -0.56);
  G.fpRifle.rotation.set(0.03, 0.16, -0.06);
  camera.add(G.fpRifle);
  G.kestrel = { wx: 0, wz: 0, clock: 12, gust: 0, init: false };

  G.phase = 'play';
  G.paused = false;
  UI.show(null);
  $('#hud').hidden = false;
  $('#clickto').hidden = G.noLock;
  G.sound.start();
  $('#p-nest').hidden = !!layout;
  if (layout) {
    G.tutorial = new Tutorial(G, layout, { finish: finishTutorial, windOn: tutorialWind, markFlags: tutorialFlags });
    return;
  }
  const band = G.rangeBand();
  UI.log(`Nido instalado. ${spots.length} ${spots.length === 1 ? 'tirador enemigo' : 'tiradores enemigos'} alrededor tuyo, entre ${UI.fmtInt(band[0])} y ${UI.fmtInt(band[1])} m. Pueden estar en cualquier dirección. H: controles.`);
  if (G.allies.length) UI.log(`Tenés ${G.allies.length === 1 ? 'un compañero' : `${G.allies.length} compañeros`} en la radio: te van a cantar lo que vean. Con F y G buscás la frecuencia enemiga.`);
  UI.log('Buscá primero y marcá cada blanco con T. Después pasás de uno a otro con las teclas 1 a 9, sin volver a buscar.');
  if (spots.length < G.settings.enemies) UI.log('Hay menos tiradores de los pedidos: no todos encontraron vista a tu nido.');
  if (G.player.skylineRisk) UI.log('Ojo: desde algún punto enemigo quedás recortado contra el cielo.', 'warn');
}

function finish(out) {
  G.phase = 'end';
  if (document.pointerLockElement) document.exitPointerLock();
  $('#hud').hidden = true;
  UI.show('results');
  UI.results(G, out, {
    again: () => placeNest(G.nestSel),
    nest: () => openNest(),
    armory: () => { cleanupMission(); goArmory(); },
    menu: () => { cleanupMission(); UI.show('menu'); },
  });
}

// ---------- tutorial ----------
async function startTutorial() {
  G.sound.start();
  G.tutorialMode = true;
  await prepareWorld(4127);
  G.world.setCurve(0, 0, false);
  U.uInvTwoR.value = 0;
  let layout = findTutorialLayout(G.world);
  for (let s = 4128; !layout && s < 4140; s++) {
    await prepareWorld(s);
    G.world.setCurve(0, 0, false);
    layout = findTutorialLayout(G.world);
  }
  if (!layout) { UI.show('menu'); G.tutorialMode = false; return; }
  // sin viento al principio: se levanta a mitad del tutorial
  G.wind.base = 0;
  G.wind.gust = 0;
  G.wind.applyUniforms();
  G.tutLayout = layout;
  placeNest(layout.nest, layout);
}

function tutorialWind() {
  const w = G.wind;
  w.base = 4.5;
  w.toRad = G.player.homeYaw + Math.PI / 2; // viene de las 9: empuja la bala a la derecha
  w.gust = 0.08;
  w.varK = 0.35;
  w.applyUniforms();
  UI.log('Se levantó viento de la izquierda.', 'warn');
}

function tutorialFlags() {
  const P = G.player, pe = P.eyeTrue();
  const list = [];
  for (const f of G.world.flags) {
    let rel = Math.atan2(f.x - pe[0], -(f.z - pe[2])) - P.homeYaw;
    rel = Math.atan2(Math.sin(rel), Math.cos(rel));
    const d = Math.hypot(f.x - pe[0], f.z - pe[2]);
    if (Math.abs(rel) > 0.7 || d > 1300) continue;
    const top = [f.x, G.world.toTrueY(f.x, f.grp.position.y + 3.6, f.z), f.z];
    if (G.world.los(pe, top, { ignoreNear: [P.x, P.z] }) < 0.3) continue;
    list.push({ p: top, d });
  }
  list.sort((a, b) => a.d - b.d);
  const pick = list.slice(0, 3);
  G.marks = pick.map((f) => ({ p: [f.p[0], f.p[1] + 1.2, f.p[2]], label: `banderín · ${UI.fmtInt(f.d)} m` }));
  return pick.map((f) => f.p);
}

function finishTutorial() {
  G.phase = 'end';
  if (document.pointerLockElement) document.exitPointerLock();
  $('#hud').hidden = true;
  UI.show('results');
  const acc = G.score.shots ? Math.round((G.score.hits / G.score.shots) * 100) : 0;
  $('#results-card').innerHTML = `<span class="label">Escuela de tiro</span>
    <h2>Aprobaste</h2>
    <p class="fine">Le pegaste a 300, 600 y 900 metros. En una misión de verdad el proceso es el mismo: medir, hacer foco, cargar la torreta, leer el viento, respirar y disparar. La diferencia es que el blanco se esconde y te devuelve el fuego.</p>
    <div class="res-grid"><div><span class="label">Disparos</span><b>${G.score.shots}</b></div><div><span class="label">Impactos</span><b>${G.extraTargets.reduce((n, p) => n + p.hits, 0)}</b></div><div><span class="label">Tiempo</span><b>${String(Math.floor(G.time / 60)).padStart(2, '0')}:${String(Math.floor(G.time) % 60).padStart(2, '0')}</b></div></div>
    <div class="row"><button class="btn primary" id="t-play">Ir a una misión</button><button class="btn" id="t-again">Repetir el tutorial</button></div>`;
  $('#t-play').onclick = () => { cleanupMission(); G.tutorialMode = false; UI.show('menu'); };
  $('#t-again').onclick = () => startTutorial();
}

function pause(on) {
  if (G.phase !== 'play' || G.ending) return;
  G.paused = on;
  UI.show(on ? 'pause' : null);
  if (on && document.pointerLockElement) document.exitPointerLock();
  if (!on && !G.noLock) requestLock();
}
$('#p-resume').onclick = () => pause(false);
$('#p-help').onclick = () => { pause(false); toggleHelp(true); };
const gfxLabel = () => { $('#p-gfx').textContent = `Gráficos: ${quality === 'alta' ? 'altos' : 'medios'}`; };
gfxLabel();
$('#p-gfx').onclick = () => {
  quality = quality === 'alta' ? 'media' : 'alta';
  store.set('nido-quality', quality);
  makeRT();
  resize();
  gfxLabel();
};
const VOLS = [1, 0.7, 0.4, 0.2];
let volume = store.get('nido-volume', 1);
const volLabel = () => { $('#p-vol').textContent = `Volumen: ${Math.round(volume * 100)} %`; };
G.sound.setVolume(volume);
volLabel();
$('#p-vol').onclick = () => {
  volume = VOLS[(VOLS.indexOf(volume) + 1) % VOLS.length] ?? 1;
  store.set('nido-volume', volume);
  G.sound.setVolume(volume);
  volLabel();
  G.sound.click();
};
$('#p-mute').onclick = () => { const m = G.sound.toggleMute(); $('#p-mute').textContent = `Sonido: ${m ? 'no' : 'sí'}`; };
$('#p-nest').onclick = () => { G.paused = false; openNest(); };
$('#p-menu').onclick = () => { G.paused = false; cleanupMission(); G.tutorialMode = false; UI.show('menu'); };
$('#nest-back').onclick = () => goArmory();

// ---------- disparos ----------
G.addShot = (shot, owner, enemy) => {
  const tr = G.fx.trace(shot, 0xf4f1e8, owner === 'player' ? 0.4 : 0.3);
  G.shots.push({ shot, owner, enemy, tr, cracked: false, minE: owner === 'player' ? G.enemies.map(() => Infinity) : null });
};

// Un compañero disparó: se escucha su estampido, sin marca roja (es de los tuyos).
G.onAllyShot = (a) => {
  const pe = G.player.eyeTrue();
  const dist = Math.hypot(a.x - pe[0], a.z - pe[2]);
  G.sound.thump(dist / G.atm.c, dist, false);
  G.events.push({ at: G.time + dist / G.atm.c, fn: () => UI.log(`Disparo de ${a.name}.`) });
};
// Cae un tirador enemigo (por vos o por un compañero).
G.onEnemyDown = (e, by) => {
  e.killedBy = by === 'player' ? 'player' : 'ally';
  e.die();
  dropPinsAt(e.x, e.z, e);
  for (const o of G.enemies) if (!o.dead) { o.alert = 1; o.detect += 0.15; }
  if (by !== 'player') UI.log(`${by.name} abatió a un tirador enemigo.`, 'ok');
  if (G.enemies.every((o) => o.dead) && !G.ending) {
    const mine = G.enemies.filter((o) => o.killedBy === 'player').length, n = G.enemies.length;
    const who = mine === n ? `Neutralizaste ${n === 1 ? 'al tirador' : `a los ${n} tiradores`}.` : mine === 0 ? `Tu equipo neutralizó ${n === 1 ? 'al tirador' : `a los ${n} tiradores`}; vos no llegaste a abatir a ninguno.` : `Entre vos y tu equipo neutralizaron a los ${n} tiradores: ${mine} ${mine === 1 ? 'fue tuyo' : 'fueron tuyos'}.`;
    G.ending = { at: G.time + 2.5, out: { win: true, text: `${who} El más lejano estaba a ${UI.fmtInt(Math.max(...G.enemies.map((o) => o.dist0)))} m.` } };
  }
};
G.onAllyDown = (a) => { UI.log(`Perdiste a ${a.name}.`, 'warn'); };
// Lo que te canta un compañero queda marcado como blanco (celeste), con su número.
G.addRadioPin = (p, enemy, who) => {
  const pe = G.player.eyeTrue();
  const fields = { p, dist: Math.hypot(p[0] - pe[0], p[2] - pe[2]), az: Math.atan2(p[0] - pe[0], -(p[2] - pe[2])), incl: (Math.atan2(p[1] - pe[1], Math.hypot(p[0] - pe[0], p[2] - pe[2])) * 180) / Math.PI };
  const old = G.pins.find((m) => m.radio && m.enemy === enemy);
  if (old) { Object.assign(old, fields); return; }
  if (G.pins.length >= 9) return;
  let n = 1;
  while (G.pins.some((m) => m.n === n)) n++;
  G.pins.push({ n, radio: true, enemy, ...fields });
  G.pins.sort((a, b) => a.n - b.n);
  UI.log(`Blanco ${n} marcado por radio (${who}). Tecla ${n} para ir a él.`, 'ok');
};

G.onEnemyShot = (e, dist) => {
  const travel = dist / G.atm.c;
  G.sound.thump(travel, dist, e.suppressed);
  G.events.push({
    at: G.time + travel,
    fn: () => {
      const pe = G.player.eyeTrue();
      const errDeg = G.diff.bearingErr * (e.suppressed ? 1.8 : 1);
      const err = (errDeg * Math.PI) / 180;
      const az = Math.atan2(e.x - pe[0], -(e.z - pe[2])) + gauss(G.rand) * err * 0.5;
      G.soundMarks.push({ t: G.time, az, err });
      const c = G.lastCrack && G.lastCrack.enemy === e && G.time - G.lastCrack.t < 8 ? G.lastCrack.t : null;
      if (c != null) {
        const dtc = G.time - c;
        const hint = G.diff.id === 'asistida' ? ` · ≈ ${UI.fmtInt(Math.round((dist * (0.93 + G.rand() * 0.14)) / 50) * 50)} m` : '';
        UI.log(`Chasquido → estampido: ${UI.fmt(dtc, 2)} s${hint}`, 'warn');
      } else UI.log(e.suppressed ? 'Un estampido apagado, a lo lejos.' : 'Estampido a lo lejos.', 'warn');
    },
  });
};

function fire() {
  const P = G.player, st = G.stats;
  if (!P.alive || P.reloading > 0 || P.bolt > 0 || P.stanceT > 0) return;
  if (P.rounds <= 0) { G.sound.dry(); UI.log('Cargador vacío: R para recargar.'); return; }
  P.rounds--;
  camera.updateMatrixWorld();
  const q = camera.quaternion;
  const f = new THREE.Vector3(0, 0, -1).applyQuaternion(q);
  const u = new THREE.Vector3(0, 1, 0).applyQuaternion(q);
  const r = new THREE.Vector3(1, 0, 0).applyQuaternion(q);
  const disp = st.sigmaMil;
  const elev = st.zero + (P.elev + gauss(G.rand) * disp) * MIL;
  const wnd = (P.windDial + gauss(G.rand) * disp) * MIL;
  const dir = f.clone().addScaledVector(u, Math.tan(elev)).addScaledVector(r, Math.tan(wnd)).normalize();
  const eye = P.eyeTrue();
  const muzzle = [eye[0] - u.x * st.sightH, eye[1] - u.y * st.sightH, eye[2] - u.z * st.sightH];
  const mv = st.mv + gauss(G.rand) * st.bullet.sd;
  const shot = new B.Shot(st.load, G.env, muzzle, [dir.x, dir.y, dir.z], mv, G.time);
  G.addShot(shot, 'player', null);
  G.score.shots++;
  G.shotsSinceKill = (G.shotsSinceKill || 0) + 1;
  P.recoil[1] += st.kickMil * (0.9 + 0.2 * G.rand());
  P.recoil[0] += gauss(G.rand) * st.kickMil * 0.25;
  P.shake = Math.min(0.16, 0.05 + st.kickMil * 0.012);
  P.bolt = st.boltTime;
  G.sound.shot(st.muzzle.sound, st.bullet.grains > 400 ? 1.4 : 1);
  G.sound.bolt(st.plat.action === 'semi');
  G.flashT = st.muzzle.id === 'supresor' ? 0.03 : 0.09;
  const dustAmt = st.dust * (G.biome.id === 'desierto' ? 1.6 : G.biome.id === 'urbano' ? 0.9 : 0.5) * (P.stance === 'prone' ? 1 : 0.4);
  if (dustAmt > 0.6) {
    const fx2 = Math.sin(P.yaw), fz2 = -Math.cos(P.yaw);
    G.fx.puff([eye[0] + fx2 * 1.3, eye[1] - 0.22, eye[2] + fz2 * 1.3], {
      color: G.biome.dust, size: 0.8 * dustAmt, life: 1.2 + dustAmt * 0.6, rise: 0.25,
      opacity: Math.min(0.85, 0.32 * dustAmt), grow: 2.6, drift: [G.kestrel.wx * 0.6, G.kestrel.wz * 0.6],
    });
  }
  const sig = st.signature * (1 + Math.max(0, dustAmt - 1) * 0.25);
  for (const e of G.enemies) e.onPlayerShot(sig);
}

function segPointDist(a, b, p) {
  const ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const ap = [p[0] - a[0], p[1] - a[1], p[2] - a[2]];
  const L = ab[0] * ab[0] + ab[1] * ab[1] + ab[2] * ab[2] || 1;
  const t = clamp((ap[0] * ab[0] + ap[1] * ab[1] + ap[2] * ab[2]) / L, 0, 1);
  return Math.hypot(a[0] + ab[0] * t - p[0], a[1] + ab[1] * t - p[1], a[2] + ab[2] * t - p[2]);
}

const IMPACT_COLORS = { water: 0xe8eef0, rock: 0xa09a90, concrete: 0xbab6ae, metal: 0xfff0c0, wood: 0x7a6248, leaf: 0x5a6a3a };

function updateShots(dt) {
  const P = G.player;
  const head = P.eyeTrue();
  const caps = P.capsules();
  for (let i = G.shots.length - 1; i >= 0; i--) {
    const s = G.shots[i];
    const n = Math.min(90, Math.ceil(dt / 0.001));
    const h = dt / n;
    for (let k = 0; k < n && s.shot.alive; k++) {
      s.shot.step(h);
      const a = s.shot.prev, b = s.shot.p;
      const hit = G.world.hitSegment(a, b);
      let tHit = hit ? hit.t : Infinity;
      let target = null;
      if (s.owner === 'player') {
        G.enemies.forEach((e, idx) => {
          if (e.dead) return;
          const t = e.hitTest(a, b);
          if (t != null && t < tHit) { tHit = t; target = e; }
          const c = e.centerSurf();
          const d = Math.hypot(b[0] - c[0], G.world.toSurfY(b[0], b[1], b[2]) - c[1], b[2] - c[2]);
          if (d < s.minE[idx]) s.minE[idx] = d;
        });
        for (const tg of [...G.extraTargets, ...G.allies]) {
          const t = tg.hitTest(a, b, s);
          if (t != null && t < tHit) { tHit = t; target = tg; }
        }
      } else if (P.alive) {
        const t = hitCapsules(caps, a, b);
        if (t != null && t < tHit) { tHit = t; target = 'player'; }
        if (!s.cracked && s.shot.mach > 1) {
          const d = segPointDist(a, b, head);
          if (d < 25) {
            s.cracked = true;
            G.lastCrack = { t: G.time, enemy: s.enemy };
            G.sound.crack(0, clamp(1.6 - d / 20, 0.3, 1.4));
            P.pulse = Math.min(140, P.pulse + (d < 4 ? 22 : 10));
            if (d < 3) P.shake = Math.max(P.shake, 0.25);
          }
        }
      }
      if (tHit !== Infinity) {
        const p = [a[0] + (b[0] - a[0]) * tHit, a[1] + (b[1] - a[1]) * tHit, a[2] + (b[2] - a[2]) * tHit];
        impact(s, p, hit, target);
        break;
      }
      if (s.shot.t > 9 || s.shot.speed < 60) { s.shot.alive = false; break; }
    }
    if (!s.shot.alive) {
      if (s.owner === 'player' && G.tutorial) G.tutorial.onShotEnd(s);
      if (s.owner === 'player' && s.minE) {
        s.minE.forEach((d, idx) => { const e = G.enemies[idx]; if (e && !e.dead && d < 4) e.onNearMiss(d); });
      }
      G.shots.splice(i, 1);
    }
  }
}

function impact(s, p, hit, target) {
  s.shot.alive = false;
  s.impact = p;
  if (target && target.isPlate) {
    s.hitPlate = target.i;
    G.score.hits++;
    G.fx.puff(p, { color: 0xfff2d0, size: 0.5, life: 0.7, opacity: 0.9, grow: 1.6, rise: 0.1 });
    if (G.tutorial) G.tutorial.onPlateHit(target);
    return;
  }
  const P = G.player;
  const pe = P.eyeTrue();
  const dPlayer = Math.hypot(p[0] - pe[0], p[1] - pe[1], p[2] - pe[2]);
  if (target === 'player') {
    P.alive = false;
    const e = s.enemy;
    G.sound.impact(0, 'hit', 1);
    G.flashT = 0.6;
    const d = e ? Math.hypot(e.x - pe[0], e.z - pe[2]) : 0;
    G.ending = {
      at: G.time + 1.6,
      out: { win: false, title: 'Te alcanzaron', text: `Un tirador con ${e ? e.caliber : 'un rifle'} a ${UI.fmtInt(d)} m te encontró. ${e && e.shots === 1 ? 'Al primer disparo: tu posición ya estaba marcada.' : 'Tuviste tiempo de moverte o de responder.'}` },
    };
    return;
  }
  if (target && target.ally) {
    target.die();
    G.score.friendly = (G.score.friendly || 0) + 1;
    G.fx.puff(p, { color: G.biome.dust, size: 0.9, life: 1.3, opacity: 0.6 });
    UI.log(`Le pegaste a ${target.name}, tu compañero.`, 'warn');
    if (G.team) G.team.radio.note(`${target.name} no responde.`);
    return;
  }
  if (target) {
    const e = target;
    G.score.hits++;
    G.score.kills++;
    const dist = Math.hypot(e.x - pe[0], e.z - pe[2]);
    G.score.longest = Math.max(G.score.longest, dist);
    if (G.shotsSinceKill === 1) G.score.firstRound++;
    G.shotsSinceKill = 0;
    G.sound.impact(dist / G.atm.c, 'hit', clamp(300 / dist, 0.15, 0.6));
    G.fx.puff(p, { color: G.biome.dust, size: 0.9, life: 1.3, opacity: 0.6 });
    UI.log(`Blanco neutralizado a ${UI.fmtInt(dist)} m.`, 'ok');
    G.onEnemyDown(e, 'player');
    return;
  }
  const mat = hit ? hit.mat : 'ground';
  if (mat === 'out') return;
  const color = IMPACT_COLORS[mat] ?? G.biome.dust;
  const big = mat === 'ground' ? (G.biome.id === 'desierto' ? 2.2 : 1.4) : mat === 'water' ? 1.5 : 1.0;
  const [wx, wz] = G.wind.at(p[0], p[2], G.time, 1);
  G.fx.puff(p, { color, size: big, life: mat === 'water' ? 1.1 : 2.0, rise: mat === 'water' ? 1.4 : 0.3, opacity: 0.8, grow: 2.2, drift: [wx * 0.5, wz * 0.5] });
  if (dPlayer < 70) {
    const kind = mat === 'metal' ? 'metal' : mat === 'water' ? 'water' : mat === 'rock' || mat === 'concrete' ? 'rock' : 'ground';
    G.sound.impact(dPlayer / G.atm.c, kind, clamp(1 - dPlayer / 70, 0.15, 1));
  }
  if (s.owner === 'player') {
    for (const e of G.enemies) {
      if (e.dead) continue;
      const c = e.centerSurf();
      const d = Math.hypot(p[0] - c[0], p[2] - c[2]);
      if (d < 12) e.onNearMiss(d);
    }
  } else if (dPlayer < 6) {
    P.pulse = Math.min(140, P.pulse + 15);
  }
}

// ---------- telémetro y marcas ----------
function viewRay() {
  camera.updateMatrixWorld();
  const f = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
  return { o: G.player.eyeTrue(), d: [f.x, f.y, f.z] };
}
function rangeAlong(maxD) {
  const { o, d } = viewRay();
  let best = G.world.raycast(o, d, maxD);
  const far = [o[0] + d[0] * maxD, o[1] + d[1] * maxD, o[2] + d[2] * maxD];
  for (const e of [...G.enemies, ...G.extraTargets, ...G.allies]) {
    const s = e.hitTest(o, far);
    if (s != null) {
      const dist = s * maxD;
      if (!best || dist < best.dist) best = { dist, mat: 'body', p: [o[0] + d[0] * dist, o[1] + d[1] * dist, o[2] + d[2] * dist] };
    }
  }
  return best;
}
function laser() {
  const st = G.stats, P = G.player;
  if (!st.lrf.max) { UI.log('No llevás telémetro: distancia (m) = tamaño (m) × 1.000 ÷ mils en la retícula.'); return; }
  const res = rangeAlong(st.lrf.max);
  G.sound.beep();
  if (!res) { UI.log('Telémetro: sin retorno.'); return; }
  const dist = Math.max(1, res.dist + gauss(G.rand) * 0.6);
  P.lastRange = { dist, az: P.yaw, incl: (P.pitch * 180) / Math.PI, p: res.p };
  UI.log(`Telémetro: ${UI.fmtInt(dist)} m${res.mat === 'leaf' ? ' (rebotó en vegetación)' : ''}`);
  if (G.calcOpen) G.calcSol = UI.renderCalc(G);
}
// Blancos marcados por el jugador: numerados del 1 al 9, quedan hasta que los borrás o cae el tirador.
const pinV = new THREE.Vector3();
function pinUnderCross() {
  const W = overlay.width, H = overlay.height, k = W / innerWidth;
  let best = null, bd = (G.player.view === 'eye' ? 14 : 22) * k;
  for (const m of G.pins) {
    pinV.set(m.p[0], m.p[1], m.p[2]).project(camera);
    if (pinV.z > 1 || pinV.z < -1) continue;
    const d = Math.hypot(pinV.x * 0.5 * W, pinV.y * 0.5 * H);
    if (d < bd) { bd = d; best = m; }
  }
  return best;
}
function mark() {
  const P = G.player, st = G.stats;
  updateCamera();
  const old = pinUnderCross();
  if (old) {
    G.pins = G.pins.filter((m) => m !== old);
    if (G.pinSel === old.n) G.pinSel = 0;
    G.sound.click();
    UI.log(`Marca ${old.n} borrada.`);
    return;
  }
  if (G.pins.length >= 9) { UI.log('Ya tenés 9 marcas: apuntá a una y apretá T para borrarla.'); return; }
  let n = 1;
  while (G.pins.some((m) => m.n === n)) n++;
  // Si el rayo no toca nada (un blanco recortado contra el cielo), queda marcada la dirección, sin distancia.
  const res = rangeAlong(4000);
  const { o, d } = viewRay();
  const p = res ? res.p : [o[0] + d[0] * 1500, o[1] + d[1] * 1500, o[2] + d[2] * 1500];
  const dist = res && st.lrf.max && res.dist <= st.lrf.max ? res.dist : null;
  G.pins.push({ n, p, dist, az: P.yaw, incl: (P.pitch * 180) / Math.PI });
  G.pins.sort((a, b) => a.n - b.n);
  G.sound.click();
  UI.log(`Blanco ${n} marcado${dist ? ` a ${UI.fmtInt(dist)} m` : ''}. Tecla ${n} para volver a él.`);
}
function selectPin(n) {
  const m = G.pins.find((q) => q.n === n);
  if (!m) return;
  G.pinSel = n;
  G.sound.click();
  if (!m.dist) { UI.log(`Blanco ${n}: seguí la flecha. No tiene distancia medida.`); return; }
  G.player.lastRange = { dist: m.dist, az: m.az, incl: m.incl, p: m.p };
  UI.log(G.diff.id === 'asistida' ? `Blanco ${n}: ${UI.fmtInt(m.dist)} m cargados en la calculadora (Tab). Seguí la flecha.` : `Blanco ${n}: ${UI.fmtInt(m.dist)} m. Seguí la flecha.`);
  if (G.calcOpen) G.calcSol = UI.renderCalc(G);
}
function dropPinsAt(x, z, enemy = null) {
  const o = G.player.eyeTrue();
  const gone = G.pins.filter((m) => {
    if (m.radio) return m.enemy === enemy;
    if (m.dist) return Math.hypot(m.p[0] - x, m.p[2] - z) < 5;
    // marca sin distancia: cuenta si su dirección pasa a menos de 4 m del tirador
    const dx = m.p[0] - o[0], dz = m.p[2] - o[2], L = Math.hypot(dx, dz) || 1;
    const ex = x - o[0], ez = z - o[2];
    return (ex * dx + ez * dz) / L > 0 && Math.abs(ex * dz - ez * dx) / L < 4;
  });
  if (!gone.length) return;
  G.pins = G.pins.filter((m) => !gone.includes(m));
  if (gone.some((m) => m.n === G.pinSel)) G.pinSel = 0;
}

function clickMil() {
  const sc = G.stats.scope;
  return sc.unit === 'mil' ? sc.click : sc.click * B.MOA_IN_MIL;
}
function dialElev(n) {
  const P = G.player, st = G.stats, c = clickMil();
  const v = clamp(Math.round((P.elev + n * c) / c) * c, -st.downMil, st.upMil);
  if (Math.abs(v - P.elev) < 1e-9) { if (n > 0) UI.log('La torreta llegó al tope: usá la retícula para lo que falte.'); return; }
  P.elev = v;
  G.sound.click();
}
function dialWind(n) {
  const P = G.player, st = G.stats, c = clickMil();
  P.windDial = clamp(Math.round((P.windDial + n * c) / c) * c, -st.scope.travel / 2, st.scope.travel / 2);
  G.sound.click();
}
function toggleCalc() {
  G.calcOpen = !G.calcOpen;
  $('#calc').hidden = !G.calcOpen;
  if (G.calcOpen) G.calcSol = UI.renderCalc(G);
}
function toggleHelp(force) {
  const el = $('#help');
  if (!el.innerHTML) el.innerHTML = UI.helpHTML();
  el.hidden = force === undefined ? !el.hidden : !force;
}
function applyCalc() {
  if (!G.calcOpen || G.diff.id !== 'asistida' || !G.calcSol) return;
  const P = G.player, st = G.stats, c = clickMil();
  P.elev = clamp(Math.round(G.calcSol.elevMil / c) * c, -st.downMil, st.upMil);
  P.windDial = clamp(Math.round(G.calcSol.windMil / c) * c, -st.scope.travel / 2, st.scope.travel / 2);
  G.sound.click();
  UI.log(G.calcSol.elevMil > st.upMil ? 'Torretas cargadas, pero la elevación no alcanza: compensá con la retícula.' : 'Torretas cargadas con la solución.');
}

// ---------- entrada ----------
const keys = new Set();
G.keys = keys;
const REPEATABLE = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'KeyQ', 'KeyE', 'PageUp', 'PageDown', 'KeyF', 'KeyG']);
addEventListener('keydown', (e) => {
  if (G.phase !== 'play' || G.ending) return;
  if (e.code === 'Tab') { e.preventDefault(); if (!G.paused) toggleCalc(); return; }
  if (e.code === 'Escape') { pause(!G.paused); return; }
  if (G.paused) return;
  if (e.code.startsWith('Arrow') || e.code === 'Space' || e.code.startsWith('Page')) e.preventDefault();
  if (e.repeat && !REPEATABLE.has(e.code)) return;
  keys.add(e.code);
  const P = G.player;
  switch (e.code) {
    case 'KeyZ': P.setView(P.view === 'scope' ? 'eye' : 'scope'); break;
    case 'KeyB': P.setView(P.view === 'bino' ? 'eye' : 'bino'); break;
    case 'ArrowUp': dialElev(1); break;
    case 'ArrowDown': dialElev(-1); break;
    case 'PageUp': dialElev(10); break;
    case 'PageDown': dialElev(-10); break;
    case 'ArrowRight': dialWind(1); break;
    case 'ArrowLeft': dialWind(-1); break;
    case 'KeyX': P.elev = 0; P.windDial = 0; G.sound.click(); UI.log('Torretas en cero (100 m).'); break;
    case 'KeyQ': P.focus = clamp(P.focus / 1.1, 50, 5000); break;
    case 'KeyE': P.focus = clamp(P.focus * 1.1, 50, 5000); break;
    case 'KeyL': laser(); break;
    case 'KeyT': mark(); break;
    case 'KeyF': if (G.team) G.team.radio.tune(-1); break;
    case 'KeyG': if (G.team) G.team.radio.tune(1); break;
    case 'KeyV': if (G.team) G.team.radio.toggle(); break;
    case 'Digit1': case 'Digit2': case 'Digit3': case 'Digit4': case 'Digit5': case 'Digit6': case 'Digit7': case 'Digit8': case 'Digit9':
    case 'Numpad1': case 'Numpad2': case 'Numpad3': case 'Numpad4': case 'Numpad5': case 'Numpad6': case 'Numpad7': case 'Numpad8': case 'Numpad9':
      selectPin(+e.code.slice(-1)); break;
    case 'KeyC':
      if (P.stanceT <= 0) {
        P.stance = P.stance === 'prone' ? 'sit' : 'prone';
        P.stanceT = 1.2;
        P.setView('eye');
      }
      break;
    case 'KeyR':
      if (P.reloading <= 0 && P.rounds < G.stats.mag && P.reserve > 0) { P.reloading = 3.2; G.sound.bolt(false); UI.log('Recargando…'); }
      break;
    case 'KeyH': toggleHelp(); break;
    case 'KeyM': G.sound.toggleMute(); break;
    case 'Enter': applyCalc(); break;
    case 'Space': if (G.tutorial) G.tutorial.next(); break;
    default: break;
  }
});
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('blur', () => keys.clear());

function requestLock() {
  try {
    const p = canvas.requestPointerLock();
    if (p && p.catch) p.catch(() => { G.noLock = true; $('#clickto').hidden = true; });
  } catch (e) {
    G.noLock = true;
    $('#clickto').hidden = true;
  }
}
document.addEventListener('pointerlockerror', () => { G.noLock = true; $('#clickto').hidden = true; });
document.addEventListener('pointerlockchange', () => {
  G.locked = document.pointerLockElement === canvas;
  $('#clickto').hidden = G.locked || G.noLock || G.phase !== 'play';
  if (!G.locked && G.wasLocked && G.phase === 'play' && !G.ending && !G.paused) pause(true);
  G.wasLocked = G.locked;
});
canvas.addEventListener('mousedown', (e) => {
  if (G.phase !== 'play' || G.ending || G.paused) return;
  G.sound.start();
  if (!G.locked && !G.noLock) { requestLock(); return; }
  if (e.button === 0) fire();
  else if (e.button === 2) G.player.setView(G.player.view === 'scope' ? 'eye' : 'scope');
});
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
addEventListener('mousemove', (e) => {
  if (G.phase !== 'play' || G.paused || G.ending) return;
  if (!G.locked && !G.noLock) return;
  const P = G.player;
  if (!P.alive) return;
  const k = 0.0021 * (camera.fov / 55) * G.sens;
  P.yaw += e.movementX * k;
  P.pitch -= e.movementY * k;
  // Girás libre los 360°. Pasados unos 43° el cuerpo acompaña el giro, y eso cuenta como moverse un poco.
  let rel = P.yaw - P.nestYaw;
  rel = Math.atan2(Math.sin(rel), Math.cos(rel));
  if (Math.abs(rel) > 0.75) {
    const turn = rel - Math.sign(rel) * 0.75;
    P.nestYaw += turn;
    P.turnAccum += Math.abs(turn);
    if (P.turnAccum > 0.35) {
      P.turnAccum = 0;
      P.movedAt = G.time;
    }
  }
  P.pitch = clamp(P.pitch, -0.38, 0.3);
});
canvas.addEventListener('wheel', (e) => {
  if (G.phase !== 'play') return;
  e.preventDefault();
  const P = G.player, sc = G.stats.scope;
  if (P.view === 'scope') P.mag = clamp(P.mag * (e.deltaY < 0 ? 1.08 : 1 / 1.08), sc.minMag, sc.maxMag);
}, { passive: false });

// ---------- cuadro ----------
let last = performance.now();
let hudT = 0, thinkT = 0, windT = 0, calcT = 0;

function update(dt) {
  G.time += dt;
  U.uTime.value = G.time;
  const P = G.player;
  if (P.alive) P.update(dt);

  // Kestrel: viento en tu posición, promediado
  const [wx, wz] = G.wind.at(P.x, P.z, G.time, 1.5);
  const k = G.kestrel;
  if (!k.init) { k.wx = wx; k.wz = wz; k.init = true; }
  const a = Math.min(1, dt / 1.8);
  k.wx += (wx - k.wx) * a;
  k.wz += (wz - k.wz) * a;
  k.gust = Math.max(k.gust * Math.exp(-dt / 4), Math.hypot(wx, wz));
  k.clock = windClock(k.wx, k.wz, P.yaw);

  const cs = 0.0035 + G.wind.base * 0.0006;
  U.uCloudOff.value.x -= Math.sin(G.wind.toRad) * cs * dt;
  U.uCloudOff.value.y += Math.cos(G.wind.toRad) * cs * dt;
  if (G.motes) G.motes.update(dt, camera, G.wind, G.time, P.view === 'eye');

  thinkT += dt;
  while (thinkT >= 0.1) {
    thinkT -= 0.1;
    for (const e of G.enemies) e.think(0.1);
  }
  if (G.team) G.team.update(dt);
  updateShots(dt);
  if (G.tutorial) G.tutorial.update(dt);
  for (const e of G.enemies) e.updateVisual(dt, camera);
  for (const a of G.allies) a.updateVisual(dt);
  G.fx.update(dt);
  G.world.updateFlags(G.wind, G.time);
  for (let i = G.events.length - 1; i >= 0; i--) {
    if (G.events[i].at <= G.time) { const ev = G.events[i]; G.events.splice(i, 1); ev.fn(); }
  }
  if (G.flashT > 0) G.flashT -= dt;
  windT += dt;
  if (windT > 0.5) { windT = 0; G.sound.setWind(Math.hypot(k.wx, k.wz)); }
  hudT += dt;
  if (hudT > 0.12) { hudT = 0; UI.updateHud(G); }
  if (G.calcOpen && G.diff.id === 'asistida') {
    calcT += dt;
    if (calcT > 1) { calcT = 0; G.calcSol = UI.renderCalc(G); }
  }
  UI.drawCompass(G);
  if (G.ending && G.time >= G.ending.at) finish(G.ending.out);
}

function updateCamera() {
  const P = G.player;
  const e = P.eyeTrue();
  camera.position.set(e[0], e[1], e[2]);
  let fov = 55;
  if (P.view === 'scope') fov = fovFor(G.stats.scope.fovK / P.mag);
  else if (P.view === 'bino') fov = fovFor(BINO_FOV);
  if (Math.abs(camera.fov - fov) > 1e-6) { camera.fov = fov; camera.updateProjectionMatrix(); }
  let jx = 0, jy = 0;
  if (P.bolt > 0 && G.stats.plat.action === 'bolt' && P.bolt < G.stats.boltTime - 0.2) {
    // accionar el cerrojo mueve apenas la mira, en un vaivén suave (sin temblor)
    const ph = 1 - P.bolt / (G.stats.boltTime - 0.2), env = Math.sin(ph * Math.PI);
    jx = Math.sin(ph * Math.PI * 2) * 0.2 * env; jy = -0.28 * env;
  }
  camera.rotation.y = -(P.yaw + (P.sway[0] + P.recoil[0] + jx) * MIL);
  camera.rotation.x = P.pitch + (P.sway[1] + P.recoil[1] + jy) * MIL;
  camera.updateMatrixWorld();
  sky.position.copy(camera.position);
  if (G.fpRifle) G.fpRifle.visible = P.view === 'eye';
}

function updatePost() {
  const P = G.player, st = G.stats, u = post.uniforms;
  const optic = P.view !== 'eye';
  u.uScope.value = optic ? 1 : 0;
  u.uTime.value = G.time;
  if (P.view === 'scope') {
    u.uFocusInv.value = P.focus >= 4900 ? 0 : 1 / P.focus;
    u.uBlurScale.value = Math.pow(P.mag, 1.5) * 60 * PR;
    u.uDim.value = st.kf.dim * (st.scope.maxMag >= 35 && P.mag > 28 ? 0.9 : 1);
  } else {
    u.uBlurScale.value = 0;
    u.uDim.value = 1;
  }
  const mag = P.view === 'scope' ? P.mag : P.view === 'bino' ? 8 : 1;
  const amp = G.biome.mirage * G.mirageK * smooth(3, 25, mag) * 2.6 * PR * clamp((G.atm.tempC - 5) / 25, 0.2, 1.4);
  u.uMirage.value = optic ? amp : 0;
  if (optic) {
    const e = P.eyeTrue();
    const fx = Math.sin(P.yaw), fz = -Math.cos(P.yaw);
    const fd = Math.min(P.focus >= 4900 ? 1500 : P.focus, 2000);
    const [wx, wz] = G.wind.at(e[0] + fx * fd, e[2] + fz * fd, G.time, 1.5);
    u.uMirageDrift.value = wx * Math.cos(P.yaw) + wz * Math.sin(P.yaw);
  }
  const fw = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
  const facing = fw.dot(G.sunDir);
  u.uSunUv.value.z = 0;
  if (facing > 0.15) {
    const sv = new THREE.Vector3().copy(camera.position).addScaledVector(G.sunDir, 1e5).project(camera);
    const m = Math.max(Math.abs(sv.x), Math.abs(sv.y));
    if (m < 1.7) u.uSunUv.value.set(sv.x * 0.5 + 0.5, sv.y * 0.5 + 0.5, (1 - smooth(1.0, 1.7, m)) * (optic ? 1.5 : 0.5) * (G.sunDir.y < 0.4 ? 1 : 0.6));
  }
  u.uFlash.value = G.flashT > 0 ? (P.alive ? G.flashT * 1.5 : 0.6) : 0;
  if (P.shake > 0) u.uShake.value.set((Math.random() - 0.5) * P.shake * 0.02, (Math.random() - 0.5) * P.shake * 0.02);
  else u.uShake.value.set(0, 0);
}

function drawOverlay() {
  const W = overlay.width, H = overlay.height;
  octx.clearRect(0, 0, W, H);
  if (G.phase !== 'play' && G.phase !== 'end') return;
  const P = G.player, st = G.stats;
  const radius = MASK_R * H;
  if (P.view === 'scope') {
    let fovV = (camera.fov * Math.PI) / 180;
    if (!st.scope.ffp) fovV = (fovFor(st.scope.fovK / st.scope.maxMag) * Math.PI) / 180;
    const ppm = (H / 2 / Math.tan(fovV / 2)) * MIL;
    drawReticle(octx, W, H, ppm, st.scope.reticle, { radius });
  } else if (P.view === 'bino') {
    const ppm = (H / 2 / Math.tan((camera.fov * Math.PI) / 360)) * MIL;
    drawBinoReticle(octx, W, H, ppm, { radius, laser: st.lrf.max > 0 });
  }
  // marcas
  const v = new THREE.Vector3();
  octx.font = `${Math.round(11 * (W / innerWidth))}px "IBM Plex Mono", monospace`;
  for (const m of G.marks) {
    v.set(m.p[0], m.p[1], m.p[2]).project(camera);
    if (v.z > 1 || v.z < -1) continue;
    const x = (v.x * 0.5 + 0.5) * W, y = (-v.y * 0.5 + 0.5) * H;
    if (P.view !== 'eye' && Math.hypot(x - W / 2, y - H / 2) > radius) continue;
    const s = 6 * (W / innerWidth);
    octx.strokeStyle = '#e3a649';
    octx.lineWidth = 1.5;
    octx.beginPath(); octx.moveTo(x, y - s); octx.lineTo(x + s, y); octx.lineTo(x, y + s); octx.lineTo(x - s, y); octx.closePath(); octx.stroke();
    const lab = m.label ?? (m.dist ? `${UI.fmtInt(m.dist)} m` : null);
    if (lab) { octx.fillStyle = '#e3a649'; octx.fillText(lab, x + s + 3, y + 4); }
  }
  // compañeros: sabés dónde están por radio
  for (const a of G.allies) {
    if (a.dead) continue;
    const e = a.eyeTrue();
    v.set(e[0], e[1] + 0.5, e[2]).project(camera);
    if (v.z > 1 || v.z < -1) continue;
    const x = (v.x * 0.5 + 0.5) * W, y = (-v.y * 0.5 + 0.5) * H, k = W / innerWidth;
    if (P.view !== 'eye' && Math.hypot(x - W / 2, y - H / 2) > radius - 12 * k) continue;
    const pe = P.eyeTrue(), s = 4.5 * k;
    const lab = `${a.name} · ${UI.fmtInt(Math.hypot(a.x - pe[0], a.z - pe[2]))} m`;
    octx.lineWidth = 3.5 * k; octx.strokeStyle = 'rgba(10,12,10,0.8)';
    octx.strokeRect(x - s, y - s, 2 * s, 2 * s);
    octx.strokeText(lab, x + s + 4 * k, y + 4 * k);
    octx.strokeStyle = '#8cc4ff'; octx.fillStyle = '#8cc4ff'; octx.lineWidth = 1.8 * k;
    octx.strokeRect(x - s, y - s, 2 * s, 2 * s);
    octx.fillText(lab, x + s + 4 * k, y + 4 * k);
  }
  // blancos marcados: una punta arriba del punto (no lo tapa) o una flecha en el borde si quedó fuera de la vista
  if (!G.pins.length) return;
  const k = W / innerWidth;
  octx.save();
  octx.textAlign = 'center';
  octx.textBaseline = 'middle';
  octx.lineJoin = 'round';
  octx.font = `700 ${Math.round(12 * k)}px "IBM Plex Mono", monospace`;
  const text = (s, x, y, col) => {
    octx.lineWidth = 3.5 * k; octx.strokeStyle = 'rgba(10,12,10,0.85)'; octx.strokeText(s, x, y);
    octx.fillStyle = col; octx.fillText(s, x, y);
  };
  const col = (m) => (m.radio ? (m.n === G.pinSel ? '#c9ecff' : '#7cc7ee') : m.n === G.pinSel ? '#ffd98a' : '#e3a649');
  const label = (m) => (m.dist ? `${m.n} · ${UI.fmtInt(m.dist)} m` : String(m.n));
  const paint = (m, fill) => {
    const lw = (fill ? 2.4 : 1.8) * k;
    octx.lineWidth = lw + 2.5 * k; octx.strokeStyle = 'rgba(10,12,10,0.8)'; octx.stroke();
    octx.lineWidth = lw; octx.strokeStyle = octx.fillStyle = col(m);
    if (fill) octx.fill();
    octx.stroke();
  };
  const inside = [], outside = [];
  for (const m of G.pins) {
    v.set(m.p[0], m.p[1], m.p[2]).applyMatrix4(camera.matrixWorldInverse);
    const front = v.z < 0, ang = Math.atan2(-v.y, v.x);
    v.set(m.p[0], m.p[1], m.p[2]).project(camera);
    const x = (v.x * 0.5 + 0.5) * W, y = (-v.y * 0.5 + 0.5) * H;
    const inView = front && (P.view === 'eye'
      ? Math.abs(x - W / 2) < W / 2 - 30 * k && Math.abs(y - H / 2) < H / 2 - 64 * k
      : Math.hypot(x - W / 2, y - H / 2) < radius - 20 * k);
    if (inView) inside.push({ m, x, y }); else outside.push({ m, ang });
  }
  // a la vista: punta arriba del punto; las etiquetas se apilan si se pisan
  const boxes = [];
  for (const { m, x, y } of inside) {
    const sel = m.n === G.pinSel, s = 6 * k, gap = 10 * k, lab = label(m);
    octx.beginPath(); octx.moveTo(x - s, y - gap - s); octx.lineTo(x, y - gap); octx.lineTo(x + s, y - gap - s);
    if (sel) octx.closePath();
    paint(m, sel);
    const hw = octx.measureText(lab).width / 2 + 3 * k, hh = 7 * k;
    let ty = y - gap - s - 9 * k;
    while (boxes.some((q) => Math.abs(q.x - x) < q.hw + hw && Math.abs(q.y - ty) < 2 * hh)) ty -= 2 * hh;
    boxes.push({ x, y: ty, hw });
    text(lab, x, ty, col(m));
  }
  // fuera de la vista: flecha en el borde (o en el borde del lente), separadas entre sí
  outside.sort((p, q) => p.ang - q.ang);
  const reach = (ang) => {
    if (P.view !== 'eye') return radius - 16 * k;
    return Math.min((W / 2 - 26 * k) / Math.max(1e-6, Math.abs(Math.cos(ang))), (H / 2 - 64 * k) / Math.max(1e-6, Math.abs(Math.sin(ang))));
  };
  let prev = -Infinity;
  for (const o of outside) {
    const sep = (24 * k) / reach(o.ang);
    if (o.ang - prev < sep) o.ang = prev + sep;
    prev = o.ang;
    const m = o.m, sel = m.n === G.pinSel, lab = label(m);
    const dx = Math.cos(o.ang), dy = Math.sin(o.ang), r = reach(o.ang);
    const ex = W / 2 + dx * r, ey = H / 2 + dy * r, s = 10 * k;
    octx.beginPath();
    octx.moveTo(ex, ey);
    octx.lineTo(ex - dx * s * 1.5 - dy * s * 0.8, ey - dy * s * 1.5 + dx * s * 0.8);
    octx.lineTo(ex - dx * s * 1.5 + dy * s * 0.8, ey - dy * s * 1.5 - dx * s * 0.8);
    octx.closePath();
    paint(m, sel);
    const tw = octx.measureText(lab).width / 2 + 6 * k;
    const back = s * 1.5 + 8 * k + Math.abs(dx) * tw;
    text(lab, ex - dx * back, ey - dy * back, col(m));
  }
  octx.restore();
}

function render() {
  updateCamera();
  updatePost();
  renderer.setRenderTarget(rt);
  renderer.render(scene, camera);
  renderer.setRenderTarget(null);
  renderer.render(postScene, postCam);
  drawOverlay();
}

// Música de la presentación: en el menú, la armería y el informe del nido. Se apaga al entrar a la misión.
let musicOn = store.get('nido-music', true);
const musicLabel = () => { $('#m-music').textContent = `Música: ${musicOn ? 'sí' : 'no'}`; };
musicLabel();
$('#m-music').onclick = () => { musicOn = !musicOn; store.set('nido-music', musicOn); musicLabel(); };
// el navegador solo deja sonar después del primer clic o tecla
for (const ev of ['pointerdown', 'keydown']) addEventListener(ev, () => { if (G.phase !== 'play') G.sound.start(); }, { capture: true });

function frame(now) {
  requestAnimationFrame(frame);
  G.sound.music(musicOn && G.phase !== 'play' && G.phase !== 'end');
  const dt = Math.min(G.dtMax || 0.05, (now - last) / 1000);
  last = now;
  if (G.phase === 'play' && !G.paused) update(dt);
  if ((G.phase === 'play' || G.phase === 'end') && G.player) render();
}

// ---------- inicio ----------
UI.topoBackground();
UI.initMenu(G, goArmory);
$('#go-tutorial').onclick = () => startTutorial();
UI.show('menu');
requestAnimationFrame(frame);

// Ayudas para probar desde la consola.
G.debug = {
  placeAt: (x, z) => placeNest(G.nestMap.evaluate(x, z)),
  reveal: () => G.enemies.map((e) => ({ x: Math.round(e.x), z: Math.round(e.z), dist: Math.round(e.dist0), state: e.state, detect: +e.detect.toFixed(2) })),
  lookAt: (i = 0) => {
    const e = G.enemies[i], P = G.player, pe = P.eyeTrue();
    const c = e.centerSurf();
    P.yaw = Math.atan2(c[0] - pe[0], -(c[2] - pe[2]));
    P.pitch = Math.atan2(G.world.toTrueY(c[0], c[1], c[2]) - pe[1], Math.hypot(c[0] - pe[0], c[2] - pe[2]));
  },
  goArmory, openNest, startTutorial, dropPinsAt, armory,
  team: () => G.team,
};
