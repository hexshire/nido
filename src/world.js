import * as THREE from 'three';
import { perlin2, fbm, ridged, rng, clamp, smooth, lerp, gauss } from './noise.js';
import { patchMaterial } from './shaders.js';
import { R_EARTH } from './ballistics.js';

export const MAP = 2400;
export const HALF = MAP / 2;
export const N = 400;
export const CELL = MAP / N; // 6 m
const W1 = N + 1;
const GS = 20; // celda de la grilla de colisiones
const GN = MAP / GS;

const BLOCK = 92;
const STREET = 16;

// ---------- geometrías ----------
function jitter(geo, amt, seed) {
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

function mergeGeos(list) {
  const geos = list.map((g) => (g.index ? g.toNonIndexed() : g));
  let n = 0;
  for (const g of geos) n += g.attributes.position.count;
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3);
  let o = 0;
  for (const g of geos) {
    pos.set(g.attributes.position.array, o * 3);
    nor.set(g.attributes.normal.array, o * 3);
    o += g.attributes.position.count;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  return out;
}

// ---------- vegetación y rocas "de verdad" ----------
const _v = {
  len: (a) => Math.hypot(a[0], a[1], a[2]),
  norm: (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; },
  cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
};

// Arma una geometría con posición, uv y normal, duplicando cada triángulo al revés
// (misma normal): se ve de los dos lados con la misma luz.
function cardGeo(pos, uv, nor) {
  const P = pos.slice(), T = uv.slice(), Nn = nor.slice();
  for (let i = 0; i < pos.length / 9; i++) {
    for (const k of [0, 2, 1]) {
      P.push(pos[i * 9 + k * 3], pos[i * 9 + k * 3 + 1], pos[i * 9 + k * 3 + 2]);
      T.push(uv[i * 6 + k * 2], uv[i * 6 + k * 2 + 1]);
      Nn.push(nor[i * 9 + k * 3], nor[i * 9 + k * 3 + 1], nor[i * 9 + k * 3 + 2]);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(T, 2));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(Nn, 3));
  return g;
}

function pushQuad(out, c0, c1, c2, c3, nFn) {
  const corners = [c0, c1, c2, c3], uvs = [[0, 0], [1, 0], [1, 1], [0, 1]];
  for (const k of [0, 1, 2, 0, 2, 3]) {
    out.pos.push(...corners[k]);
    out.uv.push(...uvs[k]);
    out.nor.push(..._v.norm(nFn(corners[k])));
  }
}

// Copa o mata: carteles con hojas repartidos en una esfera, con normales hacia afuera
// (así la luz la modela como un volumen y no como planos sueltos).
function cardCluster(n, seed, { spread = 0.62, size = 0.62, up = 0.35 } = {}) {
  const r = rng(seed);
  const out = { pos: [], uv: [], nor: [] };
  for (let i = 0; i < n; i++) {
    let c;
    do { c = [r() * 2 - 1, r() * 2 - 1, r() * 2 - 1]; } while (_v.len(c) > 1 || _v.len(c) < 0.05);
    const cl = _v.len(c), k = (spread * Math.pow(cl, 0.4)) / cl;
    c = [c[0] * k, c[1] * k, c[2] * k];
    const o = _v.norm(c);
    const m = _v.norm([r() * 2 - 1 + o[0] * 0.9, r() * 2 - 1 + o[1] * 0.9, r() * 2 - 1 + o[2] * 0.9]);
    let ax = _v.cross(m, [0, 1, 0]);
    if (_v.len(ax) < 0.1) ax = [1, 0, 0];
    ax = _v.norm(ax);
    const ay = _v.cross(ax, m);
    const a = r() * 6.28, ca = Math.cos(a), sa = Math.sin(a);
    const s = size * (0.75 + r() * 0.5);
    const U = [(ax[0] * ca + ay[0] * sa) * s, (ax[1] * ca + ay[1] * sa) * s, (ax[2] * ca + ay[2] * sa) * s];
    const V = [(-ax[0] * sa + ay[0] * ca) * s, (-ax[1] * sa + ay[1] * ca) * s, (-ax[2] * sa + ay[2] * ca) * s];
    const at = (su, sv) => [c[0] + U[0] * su + V[0] * sv, c[1] + U[1] * su + V[1] * sv, c[2] + U[2] * su + V[2] * sv];
    pushQuad(out, at(-1, -1), at(1, -1), at(1, 1), at(-1, 1), (q) => [q[0], q[1] + up, q[2]]);
  }
  return cardGeo(out.pos, out.uv, out.nor);
}

// Mata de pasto: tres carteles cruzados con briznas.
function grassCards() {
  const out = { pos: [], uv: [], nor: [] };
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI + 0.3, ca = Math.cos(a) * 0.55, sa = Math.sin(a) * 0.55;
    const lean = 0.12;
    pushQuad(out, [-ca, 0, -sa], [ca, 0, sa], [ca + sa * lean, 1, sa - ca * lean], [-ca + sa * lean, 1, -sa - ca * lean], () => [0, 1, 0]);
  }
  return cardGeo(out.pos, out.uv, out.nor);
}

// Penacho de palmera: siete hojas arqueadas con su textura.
function frondCards() {
  const out = { pos: [], uv: [], nor: [] };
  const k = 8, w = 0.34;
  const seg = [[0, 0.02], [0.4, 0.2], [0.75, 0.08], [1.05, -0.32]];
  for (let i = 0; i < k; i++) {
    const a = (i / k) * Math.PI * 2 + (i % 2) * 0.2;
    const ca = Math.cos(a), sa = Math.sin(a);
    const drop = (i % 3) * 0.08;
    for (let j = 0; j < 3; j++) {
      const [r0, y0] = seg[j], [r1, y1] = seg[j + 1];
      const L = (rr, yy) => [ca * rr - sa * w, yy - drop * rr, sa * rr + ca * w];
      const R = (rr, yy) => [ca * rr + sa * w, yy - drop * rr, sa * rr - ca * w];
      const corners = [L(r0, y0), R(r0, y0), R(r1, y1), L(r1, y1)];
      const uvs = [[0, j / 3], [1, j / 3], [1, (j + 1) / 3], [0, (j + 1) / 3]];
      for (const q of [0, 1, 2, 0, 2, 3]) {
        out.pos.push(...corners[q]);
        out.uv.push(...uvs[q]);
        out.nor.push(..._v.norm([ca * 0.35, 1, sa * 0.35]));
      }
    }
  }
  return cardGeo(out.pos, out.uv, out.nor);
}

// Roca lisa: esfera subdividida, deformada con tres escalas de ruido.
function rockGeo(detail, seed) {
  const g = new THREE.IcosahedronGeometry(1, detail);
  const n = perlin2(seed), p = g.attributes.position, nor = g.attributes.normal;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const k = 1 + 0.34 * n(x * 1.3 + z * 0.7 + 3.1, y * 1.5 - z * 1.1 + 7.7) + 0.13 * n(x * 3.7 + y * 2.1, z * 3.3 - y * 1.9 + 2.0) + 0.05 * n(x * 9.1 + 1.0, y * 8.7 + z * 7.3);
    p.setXYZ(i, x * k, y * k * 0.86, z * k);
    const l = Math.hypot(x, y * 1.2, z);
    nor.setXYZ(i, x / l, (y * 1.2) / l, z / l);
  }
  return g;
}

// Texturas de hojas dibujadas en un lienzo. Se guardan como datos crudos para que el
// color no se pierda donde es transparente (si no, quedan bordes negros a lo lejos).
const _leafCache = {};
function leafTexture(kind) {
  if (_leafCache[kind]) return _leafCache[kind];
  const S = 256;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const x = c.getContext('2d');
  const r = rng({ broad: 5, fine: 6, bush: 7, grass: 8, frond: 9 }[kind]);
  const tone = (v) => `rgb(${Math.round(v * 0.9)},${Math.round(v)},${Math.round(v * 0.78)})`;
  if (kind === 'grass') {
    for (let i = 0; i < 46; i++) {
      const bx = S * (0.18 + r() * 0.64), h = S * (0.45 + r() * 0.53), bend = (r() - 0.5) * S * 0.5;
      const w = 3 + r() * 5;
      x.fillStyle = tone(150 + r() * 105);
      x.beginPath();
      x.moveTo(bx - w, S);
      x.quadraticCurveTo(bx + bend * 0.3, S - h * 0.6, bx + bend, S - h);
      x.quadraticCurveTo(bx + bend * 0.35 + w, S - h * 0.55, bx + w, S);
      x.fill();
    }
  } else if (kind === 'frond') {
    x.strokeStyle = tone(170);
    x.lineWidth = 6;
    x.beginPath(); x.moveTo(S / 2, S); x.lineTo(S / 2, 4); x.stroke();
    for (let i = 0; i < 44; i++) {
      const t = i / 43, y = S - t * (S - 8);
      const wv = S * 0.47 * Math.pow(Math.sin(Math.PI * Math.min(1, t * 0.93 + 0.07)), 0.55);
      x.lineWidth = 4.2 - t * 1.6;
      x.strokeStyle = tone(165 + r() * 90);
      for (const sgn of [-1, 1]) {
        x.beginPath();
        x.moveTo(S / 2, y);
        x.quadraticCurveTo(S / 2 + sgn * wv * 0.6, y - 4, S / 2 + sgn * wv * (0.85 + r() * 0.15), y + 10 + r() * 8);
        x.stroke();
      }
    }
  } else {
    const leafL = kind === 'broad' ? 15 : kind === 'bush' ? 10 : 5.5;
    const count = kind === 'broad' ? 330 : kind === 'bush' ? 420 : 900;
    // ramitas
    x.strokeStyle = 'rgb(120,100,78)';
    for (let i = 0; i < (kind === 'fine' ? 26 : 14); i++) {
      const a = r() * 6.28, l = S * (0.2 + r() * 0.26);
      x.lineWidth = 1 + r() * 1.6;
      x.beginPath(); x.moveTo(S / 2, S / 2);
      x.quadraticCurveTo(S / 2 + Math.cos(a + 0.4) * l * 0.5, S / 2 + Math.sin(a + 0.4) * l * 0.5, S / 2 + Math.cos(a) * l, S / 2 + Math.sin(a) * l);
      x.stroke();
    }
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 0; i < count / 2; i++) {
        const a = r() * 6.28, d = S * 0.46 * Math.pow(r(), 0.62);
        const px = S / 2 + Math.cos(a) * d, py = S / 2 + Math.sin(a) * d;
        const v = pass === 0 ? 140 + r() * 55 : 195 + r() * 60;
        x.fillStyle = tone(v);
        x.save();
        x.translate(px, py);
        x.rotate(r() * 6.28);
        x.beginPath();
        x.ellipse(0, 0, leafL * (0.8 + r() * 0.5), leafL * (0.36 + r() * 0.2), 0, 0, 6.283);
        x.fill();
        if (kind === 'broad') { x.strokeStyle = tone(Math.min(255, v + 35)); x.lineWidth = 0.8; x.beginPath(); x.moveTo(-leafL, 0); x.lineTo(leafL, 0); x.stroke(); }
        x.restore();
      }
    }
  }
  const img = x.getImageData(0, 0, S, S).data;
  const data = new Uint8Array(S * S * 4);
  for (let j = 0; j < S; j++) {
    for (let i = 0; i < S; i++) {
      const src = ((S - 1 - j) * S + i) * 4, dst = (j * S + i) * 4;
      const a = img[src + 3];
      if (a < 10) { data[dst] = 150; data[dst + 1] = 168; data[dst + 2] = 128; data[dst + 3] = 0; }
      else { data[dst] = img[src]; data[dst + 1] = img[src + 1]; data[dst + 2] = img[src + 2]; data[dst + 3] = a; }
    }
  }
  const t = new THREE.DataTexture(data, S, S, THREE.RGBAFormat);
  t.colorSpace = THREE.SRGBColorSpace;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.anisotropy = 4;
  t.needsUpdate = true;
  _leafCache[kind] = t;
  return t;
}

function detailTexture() {
  const s = 256;
  const c = document.createElement('canvas');
  c.width = c.height = s;
  const x = c.getContext('2d');
  const img = x.createImageData(s, s);
  const n = perlin2(77);
  for (let j = 0; j < s; j++) {
    for (let i = 0; i < s; i++) {
      const u = i / s, v = j / s;
      // ruido periódico: sumar 4 copias desplazadas para que repita sin costura
      let val = 0;
      for (const [ox, oy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
        const wx = ox ? 1 - u : u, wy = oy ? 1 - v : v;
        val += n((u - ox) * 24 + 5, (v - oy) * 24 + 9) * wx * wy;
      }
      const grain = (Math.sin(i * 12.9898 + j * 78.233) * 43758.5453) % 1;
      const g = 0.86 + val * 0.18 + Math.abs(grain) * 0.08;
      const b = Math.max(0, Math.min(255, g * 255));
      const k = (j * s + i) * 4;
      img.data[k] = img.data[k + 1] = img.data[k + 2] = b;
      img.data[k + 3] = 255;
    }
  }
  x.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

function windowTexture() {
  const s = 512, cell = s / 4;
  const c = document.createElement('canvas');
  c.width = c.height = s;
  const x = c.getContext('2d');
  x.fillStyle = '#b9b5ac';
  x.fillRect(0, 0, s, s);
  const r = rng(91);
  for (let i = 0; i < 4000; i++) {
    x.fillStyle = `rgba(${r() < 0.5 ? '60,58,52' : '255,250,240'},${0.04 + r() * 0.06})`;
    x.fillRect(r() * s, r() * s, 2 + r() * 6, 2 + r() * 6);
  }
  for (let j = 0; j < 4; j++) {
    for (let i = 0; i < 4; i++) {
      const x0 = i * cell, y0 = j * cell;
      const kind = r();
      x.fillStyle = '#8c8880';
      x.fillRect(x0 + cell * 0.18, y0 + cell * 0.14, cell * 0.64, cell * 0.06); // dintel
      let fill = '#20272c';
      if (kind < 0.2) fill = '#0b0c0d';
      else if (kind < 0.32) fill = '#5a4a38';
      else if (kind < 0.45) fill = '#3b4a52';
      x.fillStyle = fill;
      x.fillRect(x0 + cell * 0.22, y0 + cell * 0.2, cell * 0.56, cell * 0.58);
      if (kind >= 0.32) {
        x.fillStyle = 'rgba(200,210,215,0.12)';
        x.fillRect(x0 + cell * 0.24, y0 + cell * 0.22, cell * 0.2, cell * 0.54);
        x.fillStyle = '#6f6b64';
        x.fillRect(x0 + cell * 0.49, y0 + cell * 0.2, cell * 0.02, cell * 0.58);
      }
      x.fillStyle = '#a19c92';
      x.fillRect(x0 + cell * 0.16, y0 + cell * 0.78, cell * 0.68, cell * 0.05); // alféizar
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

const col3 = new THREE.Color();
function mixHex(a, b, t) {
  const ca = new THREE.Color(a), cb = new THREE.Color(b);
  return ca.lerp(cb, clamp(t, 0, 1));
}

// ---------- colisiones ----------
function segSphere(a, b, c, r) {
  const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
  const fx = a[0] - c[0], fy = a[1] - c[1], fz = a[2] - c[2];
  const A = dx * dx + dy * dy + dz * dz;
  const Bq = 2 * (fx * dx + fy * dy + fz * dz);
  const C = fx * fx + fy * fy + fz * fz - r * r;
  const disc = Bq * Bq - 4 * A * C;
  if (disc < 0) return null;
  const sq = Math.sqrt(disc);
  const t0 = (-Bq - sq) / (2 * A), t1 = (-Bq + sq) / (2 * A);
  if (t1 < 0 || t0 > 1) return null;
  return [Math.max(0, t0), Math.min(1, t1)];
}

function segCyl(a, b, cx, cz, r, y0, y1) {
  const dx = b[0] - a[0], dz = b[2] - a[2];
  const fx = a[0] - cx, fz = a[2] - cz;
  const A = dx * dx + dz * dz;
  let t0 = 0, t1 = 1;
  if (A < 1e-9) {
    if (fx * fx + fz * fz > r * r) return null;
  } else {
    const Bq = 2 * (fx * dx + fz * dz);
    const C = fx * fx + fz * fz - r * r;
    const disc = Bq * Bq - 4 * A * C;
    if (disc < 0) return null;
    const sq = Math.sqrt(disc);
    t0 = Math.max(0, (-Bq - sq) / (2 * A));
    t1 = Math.min(1, (-Bq + sq) / (2 * A));
    if (t0 > t1) return null;
  }
  const dy = b[1] - a[1];
  if (Math.abs(dy) < 1e-9) {
    if (a[1] < y0 || a[1] > y1) return null;
  } else {
    let s0 = (y0 - a[1]) / dy, s1 = (y1 - a[1]) / dy;
    if (s0 > s1) { const t = s0; s0 = s1; s1 = t; }
    t0 = Math.max(t0, s0);
    t1 = Math.min(t1, s1);
    if (t0 > t1) return null;
  }
  return [t0, t1];
}

function segBox(a, b, bx) {
  let t0 = 0, t1 = 1;
  const mins = [bx.x0, bx.y0, bx.z0], maxs = [bx.x1, bx.y1, bx.z1];
  for (let k = 0; k < 3; k++) {
    const d = b[k] - a[k];
    if (Math.abs(d) < 1e-9) {
      if (a[k] < mins[k] || a[k] > maxs[k]) return null;
    } else {
      let s0 = (mins[k] - a[k]) / d, s1 = (maxs[k] - a[k]) / d;
      if (s0 > s1) { const t = s0; s0 = s1; s1 = t; }
      t0 = Math.max(t0, s0);
      t1 = Math.min(t1, s1);
      if (t0 > t1) return null;
    }
  }
  return [t0, t1];
}

export function segCollider(col, a, b) {
  if (col.kind === 'sphere') return segSphere(a, b, [col.x, col.y, col.z], col.r);
  if (col.kind === 'cyl') return segCyl(a, b, col.x, col.z, col.r, col.y0, col.y1);
  return segBox(a, b, col);
}

// ---------- mundo ----------
export class World {
  constructor(biome, seed) {
    this.biome = biome;
    this.seed = seed;
    this.r = rng(seed * 7 + 3);
    this.H = new Float32Array(W1 * W1);
    this.grid = new Array(GN * GN);
    for (let i = 0; i < this.grid.length; i++) this.grid[i] = [];
    this.colliders = [];
    this.buildings = [];
    this.waterLevel = -1e9;
    this.cx = 0;
    this.cz = 0;
    this.invTwoR = 0;
    this.group = new THREE.Group();
    this.meshes = {};
    this.flags = [];
    // Una sola área de juego: los nidos (el tuyo y los enemigos) pueden caer en cualquier parte.
    this.area = { x0: -1030, x1: 1030, z0: -1030, z1: 1030 };
    this.mapDots = [];
    this._stamp = 1;
    this._casters = new Set();
    this._build();
  }

  setCurve(x, z, on = true) {
    this.cx = x;
    this.cz = z;
    this.invTwoR = on ? 1 / (2 * R_EARTH) : 0;
  }
  curveDrop(x, z) {
    const dx = x - this.cx, dz = z - this.cz;
    return (dx * dx + dz * dz) * this.invTwoR;
  }
  toSurfY(x, y, z) { return y + this.curveDrop(x, z); }
  toTrueY(x, y, z) { return y - this.curveDrop(x, z); }

  terrainH(x, z) {
    const fx = (x + HALF) / CELL, fz = (z + HALF) / CELL;
    let ix = Math.floor(fx), iz = Math.floor(fz);
    if (ix < 0) ix = 0; else if (ix > N - 1) ix = N - 1;
    if (iz < 0) iz = 0; else if (iz > N - 1) iz = N - 1;
    let u = fx - ix, v = fz - iz;
    u = u < 0 ? 0 : u > 1 ? 1 : u;
    v = v < 0 ? 0 : v > 1 ? 1 : v;
    const H = this.H;
    const a = H[iz * W1 + ix], d = H[iz * W1 + ix + 1], b = H[(iz + 1) * W1 + ix], c = H[(iz + 1) * W1 + ix + 1];
    if (u + v <= 1) return a + (d - a) * u + (b - a) * v;
    return c + (b - c) * (1 - u) + (d - c) * (1 - v);
  }

  slope(x, z) {
    const gx = (this.terrainH(x + 2, z) - this.terrainH(x - 2, z)) / 4;
    const gz = (this.terrainH(x, z + 2) - this.terrainH(x, z - 2)) / 4;
    return Math.hypot(gx, gz);
  }

  // Altura donde uno puede acostarse: terreno o azotea.
  groundH(x, z) {
    let h = this.terrainH(x, z);
    const cell = this._cell(x, z);
    if (cell) {
      for (const c of cell) {
        if (c.building && x >= c.x0 && x <= c.x1 && z >= c.z0 && z <= c.z1) h = Math.max(h, c.y1);
      }
    }
    return h;
  }
  roofAt(x, z) {
    const cell = this._cell(x, z);
    if (!cell) return null;
    for (const c of cell) if (c.building && x >= c.x0 && x <= c.x1 && z >= c.z0 && z <= c.z1) return c;
    return null;
  }

  _cell(x, z) {
    const gx = Math.floor((x + HALF) / GS), gz = Math.floor((z + HALF) / GS);
    if (gx < 0 || gz < 0 || gx >= GN || gz >= GN) return null;
    return this.grid[gz * GN + gx];
  }

  _addCol(c) {
    let x0, x1, z0, z1;
    if (c.kind === 'box') { x0 = c.x0; x1 = c.x1; z0 = c.z0; z1 = c.z1; }
    else { x0 = c.x - c.r; x1 = c.x + c.r; z0 = c.z - c.r; z1 = c.z + c.r; }
    const gx0 = Math.max(0, Math.floor((x0 + HALF) / GS)), gx1 = Math.min(GN - 1, Math.floor((x1 + HALF) / GS));
    const gz0 = Math.max(0, Math.floor((z0 + HALF) / GS)), gz1 = Math.min(GN - 1, Math.floor((z1 + HALF) / GS));
    for (let gz = gz0; gz <= gz1; gz++) for (let gx = gx0; gx <= gx1; gx++) this.grid[gz * GN + gx].push(c);
    c.stamp = 0;
    this.colliders.push(c);
    return c;
  }

  // ---------- construcción ----------
  _build() {
    const id = this.biome.id;
    if (id === 'desierto') this._setupDesert();
    else if (id === 'selva') this._setupJungle();
    else this._setupUrban();

    for (let iz = 0; iz < W1; iz++) {
      for (let ix = 0; ix < W1; ix++) {
        const x = ix * CELL - HALF, z = iz * CELL - HALF;
        let h = this.hf(x, z);
        const e = smooth(HALF, HALF - 200, Math.max(Math.abs(x), Math.abs(z)));
        h = lerp(this.edgeBase, h, e);
        this.H[iz * W1 + ix] = h;
      }
    }
    this.mats = this._materials();
    this._terrainMesh();
    this._farMesh();
    if (id === 'desierto') this._scatterDesert();
    else if (id === 'selva') this._scatterJungle();
    else this._scatterUrban();
    // Altura que tapa la vista: terreno o techo de edificio (para el mapa de vista rápida).
    this.occH = this.H.slice();
    for (const b of this.buildings) {
      const ix0 = Math.ceil((b.x0 + HALF) / CELL), ix1 = Math.floor((b.x1 + HALF) / CELL);
      const iz0 = Math.ceil((b.z0 + HALF) / CELL), iz1 = Math.floor((b.z1 + HALF) / CELL);
      for (let iz = iz0; iz <= iz1; iz++) for (let ix = ix0; ix <= ix1; ix++) {
        const k = iz * W1 + ix;
        if (k >= 0 && k < this.occH.length) this.occH[k] = Math.max(this.occH[k], b.y1);
      }
    }
    if (this.waterLevel > -1e8) this._water();
    this._flags();
  }

  _materials() {
    const lam = (opts, sway = 0, kind = 'solid') => patchMaterial(new THREE.MeshLambertMaterial(opts), { sway, kind });
    // hojas: textura con transparencia; con antialiasing los bordes salen suaves
    const leaf = (tex, sway, kind) => lam({ map: leafTexture(tex), alphaTest: 0.36, alphaToCoverage: true }, sway, kind);
    return {
      rock: lam({}, 0, 'rock'),
      shrub: leaf('bush', 2.6, 'shrub'),
      canopy: leaf(this.biome.id === 'desierto' ? 'fine' : 'broad', 2.2, 'canopy'),
      trunk: lam({}, 0, 'trunk'),
      frond: leaf('frond', 3, 'canopy'),
      grass: leaf('grass', 2.2, 'grass'),
      wall: lam({ flatShading: true }),
      car: lam({ flatShading: true }),
      flag: lam({ side: THREE.DoubleSide }),
      pole: lam({}),
    };
  }

  // -- desierto --
  _setupDesert() {
    const s = this.seed;
    const n1 = perlin2(s + 1), n2 = perlin2(s + 2), n3 = perlin2(s + 3), n4 = perlin2(s + 4);
    const dirA = this.r() * Math.PI;
    const ca = Math.cos(dirA), sa = Math.sin(dirA);
    this.edgeBase = 44;
    this.mesaFn = (x, z) => smooth(0.17, 0.25, fbm(n4, x / 520, z / 520, 4));
    this.duneFn = (x, z) => smooth(-0.25, 0.35, fbm(n3, x / 800, z / 800, 2));
    // Las dos zonas quedan más altas que el medio (como dos bordes de una cuenca) y con menos dunas:
    // así un tirador acostado ve el otro lado desde buena parte de su zona.
    this.hf = (x, z) => {
      const az = Math.abs(z);
      const base = 30 * fbm(n1, x / 1000, z / 1000, 4);
      const u = (x * ca + z * sa) / 150 + 0.9 * fbm(n2, x / 420, z / 420, 3);
      const zoneK = smooth(220, 560, az);
      const dune = Math.pow(1 - Math.abs(Math.sin(u * Math.PI)), 1.6) * 11 * this.duneFn(x, z) * (1 - 0.65 * zoneK);
      const mesa = this.mesaFn(x, z) * (1 - 0.6 * smooth(500, 250, az));
      const mesaH = 30 + 8 * fbm(n2, x / 200, z / 200, 2);
      const rise = 42 * smooth(120, 640, az);
      return base + dune * (1 - mesa) + mesa * mesaH + rise + 2.5 * fbm(n1, x / 50, z / 50, 3);
    };
    this.grassDensity = (x, z) => 0.15 + 0.2 * smooth(-0.2, 0.4, n3(x / 260, z / 260));
    this.palette = {
      ground: (x, z, h, sl, nv) => {
        const c = mixHex(0xd9bb8c, 0xc59d6c, 0.5 + nv * 0.8);
        if (this.duneFn(x, z) > 0.5) c.lerp(new THREE.Color(0xe4c99b), 0.35);
        const m = this.mesaFn(x, z);
        if (m > 0.3) c.lerp(new THREE.Color(0xb28a5f), m * 0.8);
        if (sl > 0.45) c.lerp(new THREE.Color(0x96714f), smooth(0.45, 0.9, sl));
        return c;
      },
      far: 0xcfae80,
      rock: [0xa07c5a, 0x8b6a4c, 0xb48f68, 0x7f6248],
      shrub: [0x7d7a45, 0x6c6a3c, 0x8e8752, 0x5e5d36],
      grass: [0xbca56c, 0xa38e5a, 0xc8b47c],
    };
  }

  _scatterDesert() {
    const r = this.r, rocks = [], shrubs = [], trunks = [], canopies = [], walls = [];
    const pal = this.palette;
    const pick = (a) => a[Math.floor(r() * a.length)];
    const addRock = (x, z, s) => {
      if (Math.abs(x) > HALF - 30 || Math.abs(z) > HALF - 30) return;
      const h = this.terrainH(x, z);
      const sy = s * (0.6 + r() * 0.4);
      const it = { x, y: h - sy * 0.25, z, sx: s * (0.8 + r() * 0.5), sy, sz: s * (0.8 + r() * 0.5), ry: r() * 6.28, rx: (r() - 0.5) * 0.4, color: pick(pal.rock), shade: 0.85 + r() * 0.3 };
      it.col = this._addCol({ kind: 'sphere', x, y: h + sy * 0.3, z, r: Math.max(it.sx, it.sz) * 0.8, solid: true, mat: 'rock', low: s < 1.2 });
      rocks.push(it);
    };
    for (let c = 0; c < 150; c++) {
      const cx = (r() * 2 - 1) * (HALF - 60), cz = (r() * 2 - 1) * (HALF - 60);
      const k = 4 + Math.floor(r() * 12);
      for (let i = 0; i < k; i++) addRock(cx + gauss(r) * 9, cz + gauss(r) * 9, 0.4 + Math.pow(r(), 2) * 3.2);
    }
    for (let i = 0; i < 4000; i++) {
      const x = (r() * 2 - 1) * (HALF - 40), z = (r() * 2 - 1) * (HALF - 40);
      const sl = this.slope(x, z);
      if (sl > 0.4 && r() < 0.7) addRock(x, z, 0.5 + r() * 2.2);
    }
    for (let i = 0; i < 130; i++) addRock((r() * 2 - 1) * (HALF - 60), (r() * 2 - 1) * (HALF - 60), 2.5 + r() * 3);

    const nS = perlin2(this.seed + 9);
    for (let i = 0; i < 9000 && shrubs.length < 3600; i++) {
      const x = (r() * 2 - 1) * (HALF - 30), z = (r() * 2 - 1) * (HALF - 30);
      const d = smooth(-0.25, 0.3, fbm(nS, x / 300, z / 300, 3));
      if (r() > d * 0.9 + 0.05 || this.slope(x, z) > 0.5) continue;
      const s = 0.35 + Math.pow(r(), 1.5) * 0.9;
      const h = this.terrainH(x, z);
      const it = { x, y: h + s * 0.25, z, sx: s * (1 + r() * 0.4), sy: s * 0.7, sz: s * (1 + r() * 0.4), ry: r() * 6.28, color: pick(pal.shrub), shade: 0.85 + r() * 0.3 };
      it.col = this._addCol({ kind: 'sphere', x, y: h + s * 0.35, z, r: s * 1.1, solid: false, op: 0.55, mat: 'leaf', low: true });
      shrubs.push(it);
    }
    for (let i = 0; i < 110; i++) {
      const x = (r() * 2 - 1) * (HALF - 60), z = (r() * 2 - 1) * (HALF - 60);
      if (this.slope(x, z) > 0.3) continue;
      const h = this.terrainH(x, z), th = 3 + r() * 2.5, tr = 0.18 + r() * 0.12;
      const t = { x, y: h - 0.2, z, sx: tr, sy: th, sz: tr, ry: r() * 6, rz: (r() - 0.5) * 0.25, color: 0x5d4a35 };
      t.col = this._addCol({ kind: 'cyl', x, z, r: tr, y0: h - 0.5, y1: h + th, solid: true, mat: 'wood' });
      trunks.push(t);
      const cr = 3 + r() * 2.5;
      const c = { x, y: h + th + 0.3, z, sx: cr, sy: cr * 0.28, sz: cr * (0.8 + r() * 0.3), ry: r() * 6, color: pick([0x6f7a3c, 0x7f8644, 0x5f6c34]), shade: 0.9 + r() * 0.2 };
      c.col = this._addCol({ kind: 'sphere', x, y: h + th + 0.3, z, r: cr * 0.8, solid: false, op: 0.35, mat: 'leaf' });
      canopies.push(c);
    }
    // Ruinas de adobe
    for (let i = 0; i < 26; i++) {
      const x = (r() * 2 - 1) * (HALF - 120), z = (r() * 2 - 1) * (HALF - 120);
      if (this.slope(x, z) > 0.12) continue;
      this._ruin(x, z, walls, 0xb08a62);
    }
    this._inst('rock', rockGeo(2, 11), this.mats.rock, rocks, true);
    this._inst('shrub', cardCluster(7, 12, { size: 0.7 }), this.mats.shrub, shrubs, true);
    this._inst('trunk', new THREE.CylinderGeometry(0.6, 1, 1, 9).translate(0, 0.5, 0), this.mats.trunk, trunks, true);
    this._inst('canopy', cardCluster(18, 13, { size: 0.6, spread: 0.7 }), this.mats.canopy, canopies, true);
    this._inst('wall', new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), this.mats.wall, walls, true);
  }

  _ruin(x, z, walls, color) {
    const r = this.r;
    const w = 5 + r() * 4, d = 5 + r() * 4, rot = r() < 0.5 ? 0 : Math.PI / 2;
    const h0 = this.terrainH(x, z) - 0.3;
    const sides = [
      [0, -d / 2, w, 0.4], [0, d / 2, w, 0.4], [-w / 2, 0, 0.4, d], [w / 2, 0, 0.4, d],
    ];
    for (let k = 0; k < 4; k++) {
      if (r() < 0.22) continue; // pared caída
      let [ox, oz, sx, sz] = sides[k];
      if (rot) { [ox, oz] = [oz, ox]; [sx, sz] = [sz, sx]; }
      const ht = r() < 0.4 ? 0.8 + r() * 1.2 : 2.2 + r() * 0.8;
      const it = { x: x + ox, y: h0, z: z + oz, sx, sy: ht + 0.3, sz, ry: 0, color, shade: 0.85 + r() * 0.25 };
      it.col = this._addCol({ kind: 'box', x0: it.x - sx / 2, x1: it.x + sx / 2, y0: h0, y1: h0 + ht + 0.3, z0: it.z - sz / 2, z1: it.z + sz / 2, solid: true, mat: 'concrete', low: ht < 1.5 });
      walls.push(it);
    }
    this.mapDots.push({ t: 'ruin', x, z, w: rot ? d : w, d: rot ? w : d });
  }

  // -- selva --
  _setupJungle() {
    const s = this.seed;
    const n1 = perlin2(s + 1), n2 = perlin2(s + 2), n3 = perlin2(s + 3), nF = perlin2(s + 5);
    this.edgeBase = 35;
    this.riverZ = (x) => 70 * Math.sin(x / 430 + 1.3) + 60 * fbm(n3, x / 900, 0.37, 3);
    const raw = (x, z) => {
      const hills = 70 * fbm(n1, x / 1100, z / 1100, 5) + 22 * fbm(n2, x / 300, z / 300, 4);
      const dv = (z - this.riverZ(x)) / 260;
      const valley = Math.exp(-dv * dv);
      const rise = 32 * smooth(150, 700, Math.abs(z));
      return hills * (1 - 0.6 * valley) - 55 * valley + rise + 25;
    };
    let sum = 0, cnt = 0;
    for (let x = -HALF; x <= HALF; x += 30) { sum += raw(x, this.riverZ(x)); cnt++; }
    this.waterLevel = sum / cnt - 1;
    const bed = this.waterLevel - 3;
    this.hf = (x, z) => {
      const h = raw(x, z);
      const dz = Math.abs(z - this.riverZ(x));
      const k = smooth(55, 14, dz);
      return Math.min(h, lerp(h, bed, k)) * 1 + (dz < 14 ? 0 : 0);
    };
    this.forest = (x, z) => {
      const dz = Math.abs(z - this.riverZ(x));
      const band = smooth(22, 80, dz);
      return smooth(-0.12, 0.25, fbm(nF, x / 480, z / 480, 3)) * band;
    };
    this.grassDensity = (x, z) => 0.55 + 0.35 * (1 - this.forest(x, z));
    this.palette = {
      ground: (x, z, h, sl, nv) => {
        const f = this.forest(x, z);
        const c = mixHex(0x45532b, 0x56672f, 0.5 + nv);
        c.lerp(new THREE.Color(0x6b7c3d), (1 - f) * 0.5);
        const dz = Math.abs(z - this.riverZ(x));
        if (dz < 60) c.lerp(new THREE.Color(0x6a5a3e), smooth(60, 18, dz) * 0.85);
        if (sl > 0.5) c.lerp(new THREE.Color(0x5b5a3c), smooth(0.5, 1, sl) * 0.6);
        return c;
      },
      far: 0x40592b,
      rock: [0x6b6a5e, 0x5a5a50, 0x7a7564, 0x4f5048],
      shrub: [0x2e4a1c, 0x3a5a22, 0x2a3f18, 0x48682a, 0x355225],
      canopy: [0x3d5f27, 0x4a702c, 0x5a8233, 0x37552a, 0x66913a, 0x507832],
      grass: [0x5c7d2f, 0x4b6b27, 0x6f8f3a],
    };
  }

  _scatterJungle() {
    const r = this.r, pal = this.palette, pick = (a) => a[Math.floor(r() * a.length)];
    const trunks = [], canopies = [], shrubs = [], rocks = [], palmTrunks = [], fronds = [];
    const inWater = (x, z) => this.terrainH(x, z) < this.waterLevel + 0.4;
    for (let i = 0; i < 17000 && trunks.length < 5200; i++) {
      const x = (r() * 2 - 1) * (HALF - 20), z = (r() * 2 - 1) * (HALF - 20);
      if (r() > this.forest(x, z) * 0.8 || inWater(x, z)) continue;
      const h = this.terrainH(x, z);
      const th = 9 + r() * 12, tr = 0.22 + r() * 0.35;
      const t = { x, y: h - 0.3, z, sx: tr, sy: th, sz: tr, ry: r() * 6, rz: (r() - 0.5) * 0.08, color: pick([0x5a4b3a, 0x4d4033, 0x6a5a45]) };
      t.col = this._addCol({ kind: 'cyl', x, z, r: tr, y0: h - 0.5, y1: h + th, solid: true, mat: 'wood' });
      trunks.push(t);
      const cr = 3.5 + r() * 3;
      // una copa en racimo por árbol (la malla ya trae varios bultos)
      const c = { x, y: h + th, z, sx: cr, sy: cr * (0.72 + r() * 0.22), sz: cr, ry: r() * 6, color: pick(pal.canopy), shade: 0.85 + r() * 0.3 };
      c.col = this._addCol({ kind: 'sphere', x, y: h + th, z, r: cr * 1.05, solid: false, op: 0.5, mat: 'leaf' });
      canopies.push(c);
    }
    for (let i = 0; i < 5000 && palmTrunks.length < 1300; i++) {
      const x = (r() * 2 - 1) * (HALF - 20), z = (r() * 2 - 1) * (HALF - 20);
      const dz = Math.abs(z - this.riverZ(x));
      const want = dz > 18 && dz < 110 ? 0.6 : 0.12 * (1 - this.forest(x, z));
      if (r() > want || inWater(x, z)) continue;
      const h = this.terrainH(x, z), th = 6 + r() * 7;
      const lean = (r() - 0.5) * 0.3;
      const t = { x, y: h - 0.2, z, sx: 0.2, sy: th, sz: 0.2, ry: r() * 6, rz: lean, color: 0x6e6050 };
      t.col = this._addCol({ kind: 'cyl', x, z, r: 0.22, y0: h - 0.5, y1: h + th, solid: true, mat: 'wood' });
      palmTrunks.push(t);
      const tx = x - Math.sin(lean) * th * Math.cos(t.ry), tz = z + Math.sin(lean) * th * Math.sin(t.ry);
      const fr = 3 + r() * 1.5;
      const f = { x: tx, y: h + th * Math.cos(lean), z: tz, sx: fr, sy: fr, sz: fr, ry: r() * 6, color: pick([0x4f7a2a, 0x5c8a30, 0x456d25]), shade: 0.9 + r() * 0.2 };
      f.col = this._addCol({ kind: 'sphere', x: tx, y: f.y - 0.5, z: tz, r: fr * 0.7, solid: false, op: 0.3, mat: 'leaf' });
      fronds.push(f);
    }
    for (let i = 0; i < 24000 && shrubs.length < 8000; i++) {
      const x = (r() * 2 - 1) * (HALF - 20), z = (r() * 2 - 1) * (HALF - 20);
      if (inWater(x, z)) continue;
      const f = this.forest(x, z);
      if (r() > 0.22 + f * 0.55) continue;
      const s = 0.6 + Math.pow(r(), 1.4) * 1.3;
      const h = this.terrainH(x, z);
      const it = { x, y: h + s * 0.2, z, sx: s * (1 + r() * 0.5), sy: s * 0.85, sz: s * (1 + r() * 0.5), ry: r() * 6.28, color: pick(pal.shrub), shade: 0.8 + r() * 0.35 };
      it.col = this._addCol({ kind: 'sphere', x, y: h + s * 0.4, z, r: s * 1.15, solid: false, op: 0.6, mat: 'leaf', low: true });
      shrubs.push(it);
    }
    for (let i = 0; i < 700; i++) {
      const x = (r() * 2 - 1) * (HALF - 30);
      const near = r() < 0.6;
      const z = near ? this.riverZ(x) + gauss(r) * 50 : (r() * 2 - 1) * (HALF - 30);
      const s = 0.5 + Math.pow(r(), 2) * 2.5;
      const h = this.terrainH(x, z);
      const it = { x, y: h - s * 0.3, z, sx: s * (0.9 + r() * 0.5), sy: s * 0.7, sz: s * (0.9 + r() * 0.5), ry: r() * 6, color: pick(pal.rock), shade: 0.85 + r() * 0.3 };
      it.col = this._addCol({ kind: 'sphere', x, y: h + s * 0.2, z, r: s * 0.85, solid: true, mat: 'rock', low: s < 1.2 });
      rocks.push(it);
    }
    this._inst('trunk', new THREE.CylinderGeometry(0.7, 1, 1, 9).translate(0, 0.5, 0), this.mats.trunk, trunks.concat(palmTrunks), true);
    this._inst('canopy', cardCluster(18, 13, { size: 0.64 }), this.mats.canopy, canopies, true);
    this._inst('frond', frondCards(), this.mats.frond, fronds, true);
    this._inst('shrub', cardCluster(7, 12, { size: 0.7 }), this.mats.shrub, shrubs, true);
    this._inst('rock', rockGeo(2, 11), this.mats.rock, rocks, true);
  }

  // -- ciudad --
  _setupUrban() {
    const s = this.seed;
    const n1 = perlin2(s + 1), n2 = perlin2(s + 2);
    this.edgeBase = 0;
    this.hf = (x, z) => 4 * fbm(n1, x / 900, z / 900, 3) + 1.2 * fbm(n2, x / 200, z / 200, 2);
    this.isStreet = (x, z) => {
      const lx = (((x + HALF) % BLOCK) + BLOCK) % BLOCK, lz = (((z + HALF) % BLOCK) + BLOCK) % BLOCK;
      return lx < STREET / 2 || lx > BLOCK - STREET / 2 || lz < STREET / 2 || lz > BLOCK - STREET / 2;
    };
    this.isSidewalk = (x, z) => {
      const lx = (((x + HALF) % BLOCK) + BLOCK) % BLOCK, lz = (((z + HALF) % BLOCK) + BLOCK) % BLOCK;
      const m = STREET / 2;
      return (lx < m + 3 || lx > BLOCK - m - 3 || lz < m + 3 || lz > BLOCK - m - 3) && !this.isStreet(x, z);
    };
    this.parkFn = (x, z) => Math.abs(x + 30) < 200 && Math.abs(z - 10) < 150;
    this.grassDensity = (x, z) => (this.parkFn(x, z) ? 0.6 : 0.12);
    this.palette = {
      ground: (x, z, h, sl, nv) => {
        if (this.parkFn(x, z) && !this.isStreet(x, z)) return mixHex(0x55703a, 0x627c42, 0.5 + nv);
        if (this.isStreet(x, z)) return mixHex(0x3a3b3d, 0x45464a, 0.5 + nv);
        if (this.isSidewalk(x, z)) return mixHex(0x8a8983, 0x7c7b75, 0.5 + nv);
        return mixHex(0x6c6455, 0x7a7262, 0.5 + nv);
      },
      far: 0x8b8d90,
      rock: [0x8a8680, 0x6f6b66, 0x9b958c, 0x7d6f60, 0x5f5c58],
      shrub: [0x4f6430, 0x5b6e36, 0x445527],
      canopy: [0x4a6a2c, 0x56763a, 0x3f5c26],
      grass: [0x6f7c45, 0x7e8350, 0x66733e],
    };
  }

  _scatterUrban() {
    const r = this.r, pal = this.palette, pick = (a) => a[Math.floor(r() * a.length)];
    const rubble = [], cars = [], tanks = [], acs = [], trunks = [], canopies = [], shrubs = [];
    const bGeo = { pos: [], nor: [], uv: [], col: [] };
    const tint = new THREE.Color();
    const roofUV = [0.012, 0.012];
    const quad = (p0, p1, p2, p3, n, uv0, uv1, uv2, uv3, c) => {
      for (const [p, uv] of [[p0, uv0], [p1, uv1], [p2, uv2], [p0, uv0], [p2, uv2], [p3, uv3]]) {
        bGeo.pos.push(p[0], p[1], p[2]);
        bGeo.nor.push(n[0], n[1], n[2]);
        bGeo.uv.push(uv[0], uv[1]);
        bGeo.col.push(c.r, c.g, c.b);
      }
    };
    const boxFaces = (x0, x1, y0, y1, z0, z1, c, windows) => {
      const U = (d) => d / 14.4, V = (h) => h / 12.8;
      const ru = windows ? null : roofUV;
      const w = (a, b) => (ru ? ru : [U(a), V(b)]);
      // +z (sur)
      quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1], w(0, 0), w(x1 - x0, 0), w(x1 - x0, y1 - y0), w(0, y1 - y0), c);
      // -z (norte)
      quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [0, 0, -1], w(0, 0), w(x1 - x0, 0), w(x1 - x0, y1 - y0), w(0, y1 - y0), c);
      // +x
      quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [1, 0, 0], w(0, 0), w(z1 - z0, 0), w(z1 - z0, y1 - y0), w(0, y1 - y0), c);
      // -x
      quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [-1, 0, 0], w(0, 0), w(z1 - z0, 0), w(z1 - z0, y1 - y0), w(0, y1 - y0), c);
      // techo
      quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], [0, 1, 0], roofUV, roofUV, roofUV, roofUV, c);
    };
    const addRubble = (x, z, s, c) => {
      const h = this.terrainH(x, z);
      const it = { x, y: h - s * 0.2, z, sx: s * (0.8 + r() * 0.6), sy: s * (0.4 + r() * 0.4), sz: s * (0.8 + r() * 0.6), ry: r() * 6, rx: (r() - 0.5) * 0.5, color: c ?? pick(pal.rock), shade: 0.8 + r() * 0.35 };
      it.col = this._addCol({ kind: 'sphere', x, y: h + it.sy * 0.3, z, r: Math.max(it.sx, it.sz) * 0.75, solid: true, mat: 'concrete', low: s < 1.3 });
      rubble.push(it);
    };

    for (let bx = -HALF; bx < HALF; bx += BLOCK) {
      for (let bz = -HALF; bz < HALF; bz += BLOCK) {
        const lx0 = bx + STREET / 2 + 3, lx1 = bx + BLOCK - STREET / 2 - 3;
        const lz0 = bz + STREET / 2 + 3, lz1 = bz + BLOCK - STREET / 2 - 3;
        const cxm = (lx0 + lx1) / 2, czm = (lz0 + lz1) / 2;
        if (Math.abs(cxm) > HALF - 60 || Math.abs(czm) > HALF - 60) continue;
        if (this.parkFn(cxm, czm)) {
          for (let i = 0; i < 26; i++) this._tree(lx0 + r() * (lx1 - lx0), lz0 + r() * (lz1 - lz0), trunks, canopies, pal.canopy, 5 + r() * 5);
          for (let i = 0; i < 40; i++) {
            const x = lx0 + r() * (lx1 - lx0), z = lz0 + r() * (lz1 - lz0);
            const s = 0.5 + r() * 0.9, h = this.terrainH(x, z);
            const it = { x, y: h + s * 0.2, z, sx: s * 1.2, sy: s * 0.8, sz: s * 1.2, ry: r() * 6, color: pick(pal.shrub), shade: 0.85 + r() * 0.3 };
            it.col = this._addCol({ kind: 'sphere', x, y: h + s * 0.4, z, r: s * 1.1, solid: false, op: 0.55, mat: 'leaf', low: true });
            shrubs.push(it);
          }
          continue;
        }
        const mid = Math.abs(czm) < 260;
        if (r() < (mid ? 0.3 : 0.07)) {
          // baldío con escombros
          const k = 10 + Math.floor(r() * 18);
          for (let i = 0; i < k; i++) addRubble(cxm + gauss(r) * 14, czm + gauss(r) * 14, 0.5 + Math.pow(r(), 2) * 2.5);
          for (let i = 0; i < 8; i++) {
            const x = lx0 + r() * (lx1 - lx0), z = lz0 + r() * (lz1 - lz0);
            const s = 0.4 + r() * 0.7, h = this.terrainH(x, z);
            const it = { x, y: h + s * 0.2, z, sx: s * 1.2, sy: s * 0.7, sz: s * 1.2, ry: r() * 6, color: pick(pal.shrub), shade: 0.85 + r() * 0.3 };
            it.col = this._addCol({ kind: 'sphere', x, y: h + s * 0.35, z, r: s * 1.1, solid: false, op: 0.5, mat: 'leaf', low: true });
            shrubs.push(it);
          }
          continue;
        }
        // subdividir la manzana
        const lots = [];
        const split = r();
        const gap = 2;
        if (split < 0.3) lots.push([lx0, lx1, lz0, lz1]);
        else if (split < 0.55) { const m = lerp(lx0, lx1, 0.35 + r() * 0.3); lots.push([lx0, m - gap, lz0, lz1], [m + gap, lx1, lz0, lz1]); }
        else if (split < 0.8) { const m = lerp(lz0, lz1, 0.35 + r() * 0.3); lots.push([lx0, lx1, lz0, m - gap], [lx0, lx1, m + gap, lz1]); }
        else {
          const mx = lerp(lx0, lx1, 0.4 + r() * 0.2), mz = lerp(lz0, lz1, 0.4 + r() * 0.2);
          lots.push([lx0, mx - gap, lz0, mz - gap], [mx + gap, lx1, lz0, mz - gap], [lx0, mx - gap, mz + gap, lz1], [mx + gap, lx1, mz + gap, lz1]);
        }
        for (const [x0, x1, z0, z1] of lots) {
          if (x1 - x0 < 8 || z1 - z0 < 8) continue;
          const ruined = mid && r() < 0.35;
          let ht = mid ? 5 + r() * 10 : 13 + Math.pow(r(), 1.4) * 32;
          if (ruined) ht *= 0.6;
          ht = Math.round(ht / 3.2) * 3.2 + 0.6;
          const hs = [this.terrainH(x0, z0), this.terrainH(x1, z0), this.terrainH(x0, z1), this.terrainH(x1, z1)];
          const base = Math.min(...hs) - 0.6;
          const top = Math.max(...hs) + ht;
          tint.setHex(pick([0xffffff, 0xf2ece2, 0xe6e8ea, 0xefe4d6, 0xd9d6d0, 0xf6efe6])).multiplyScalar(0.85 + r() * 0.2);
          boxFaces(x0, x1, base, top, z0, z1, tint, true);
          const bcol = this._addCol({ kind: 'box', x0, x1, y0: base, y1: top, z0, z1, solid: true, mat: 'concrete', building: true });
          this.buildings.push(bcol);
          // pretil de la azotea
          const ph = 0.24, pt = 0.25;
          const pc = tint.clone().multiplyScalar(0.92);
          const parapets = [[x0, x1, z0, z0 + pt], [x0, x1, z1 - pt, z1], [x0, x0 + pt, z0, z1], [x1 - pt, x1, z0, z1]];
          for (const [a0, a1, c0, c1] of parapets) {
            boxFaces(a0, a1, top, top + ph, c0, c1, pc, false);
            this._addCol({ kind: 'box', x0: a0, x1: a1, y0: top, y1: top + ph, z0: c0, z1: c1, solid: true, mat: 'concrete', low: true });
          }
          // tanques y equipos
          if (r() < 0.35) {
            const tx = lerp(x0 + 3, x1 - 3, r()), tz = lerp(z0 + 3, z1 - 3, r());
            const tr = 1 + r() * 0.5, th = 1.8 + r() * 0.8;
            const it = { x: tx, y: top + 0.6, z: tz, sx: tr, sy: th, sz: tr, ry: 0, color: pick([0x6c7276, 0x4f5a5f, 0x8a8a86]) };
            it.col = this._addCol({ kind: 'cyl', x: tx, z: tz, r: tr, y0: top, y1: top + 0.6 + th, solid: true, mat: 'metal' });
            tanks.push(it);
          }
          const nac = r() < 0.6 ? 1 + Math.floor(r() * 3) : 0;
          for (let i = 0; i < nac; i++) {
            const ax = lerp(x0 + 2, x1 - 2, r()), az = lerp(z0 + 2, z1 - 2, r());
            const sx = 1 + r() * 1.2, sz = 0.8 + r() * 0.8, sy = 0.7 + r() * 0.5;
            const it = { x: ax, y: top, z: az, sx, sy, sz, ry: 0, color: pick([0x9a9a94, 0x7f817f, 0xb0aea6]) };
            it.col = this._addCol({ kind: 'box', x0: ax - sx / 2, x1: ax + sx / 2, y0: top, y1: top + sy, z0: az - sz / 2, z1: az + sz / 2, solid: true, mat: 'metal', low: true });
            acs.push(it);
          }
          if (ruined) {
            const k = 6 + Math.floor(r() * 10);
            for (let i = 0; i < k; i++) {
              const side = r() < 0.5;
              const x = side ? (r() < 0.5 ? x0 - 2 - r() * 4 : x1 + 2 + r() * 4) : lerp(x0, x1, r());
              const z = side ? lerp(z0, z1, r()) : (r() < 0.5 ? z0 - 2 - r() * 4 : z1 + 2 + r() * 4);
              addRubble(x, z, 0.6 + r() * 1.8);
            }
          }
        }
        // árboles de vereda
        if (r() < 0.25) {
          for (let i = 0; i < 4; i++) this._tree(bx + STREET / 2 + 1.5, bz + 10 + i * 20, trunks, canopies, pal.canopy, 4 + r() * 3);
        }
      }
    }
    // autos abandonados sobre las calles
    for (let i = 0; i < 160; i++) {
      const alongX = r() < 0.5;
      const k = Math.floor(r() * (MAP / BLOCK));
      const line = -HALF + k * BLOCK + (r() < 0.5 ? 3.5 : -3.5);
      const t = (r() * 2 - 1) * (HALF - 80);
      const x = alongX ? t : line, z = alongX ? line : t;
      if (Math.abs(x) > HALF - 60 || Math.abs(z) > HALF - 60) continue;
      const h = this.terrainH(x, z);
      const ry = (alongX ? Math.PI / 2 : 0) + (r() - 0.5) * 0.5;
      const it = { x, y: h, z, sx: 1, sy: 1, sz: 1, ry, color: pick([0x3a3a3c, 0x4a3f36, 0x2f3a44, 0x5a4636, 0x6c6c68]), shade: 0.8 + r() * 0.3 };
      const ax = Math.sin(ry) * 1.25, az = Math.cos(ry) * 1.25;
      this._addCol({ kind: 'sphere', x: x + ax, y: h + 0.75, z: z + az, r: 0.95, solid: true, mat: 'metal', low: true });
      this._addCol({ kind: 'sphere', x: x - ax, y: h + 0.75, z: z - az, r: 0.95, solid: true, mat: 'metal', low: true });
      cars.push(it);
    }
    // escombros sueltos
    for (let i = 0; i < 500; i++) addRubble((r() * 2 - 1) * (HALF - 40), (r() * 2 - 1) * (HALF - 40), 0.3 + r() * 0.9);

    // geometría de edificios
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(bGeo.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(bGeo.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(bGeo.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(bGeo.col, 3));
    const bm = patchMaterial(new THREE.MeshLambertMaterial({ map: windowTexture(), vertexColors: true }), { kind: 'building' });
    const bmesh = new THREE.Mesh(g, bm);
    bmesh.castShadow = true;
    bmesh.receiveShadow = true;
    this.group.add(bmesh);
    this.meshes.buildings = bmesh;

    const carGeo = mergeGeos([
      new THREE.BoxGeometry(1.8, 0.75, 4.3).translate(0, 0.55, 0),
      new THREE.BoxGeometry(1.6, 0.6, 2.2).translate(0, 1.2, -0.2),
    ]);
    this._inst('rubble', rockGeo(1, 21), this.mats.rock, rubble, true);
    this._inst('car', carGeo, this.mats.car, cars, true);
    this._inst('tank', new THREE.CylinderGeometry(1, 1, 1, 12).translate(0, 0.5, 0), this.mats.car, tanks, true);
    this._inst('ac', new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), this.mats.car, acs, true);
    this._inst('trunk', new THREE.CylinderGeometry(0.6, 1, 1, 9).translate(0, 0.5, 0), this.mats.trunk, trunks, true);
    this._inst('canopy', cardCluster(18, 13, { size: 0.64 }), this.mats.canopy, canopies, true);
    this._inst('shrub', cardCluster(7, 12, { size: 0.7 }), this.mats.shrub, shrubs, true);
  }

  _tree(x, z, trunks, canopies, colors, th) {
    const r = this.r;
    if (Math.abs(x) > HALF - 30 || Math.abs(z) > HALF - 30) return;
    const h = this.terrainH(x, z), tr = 0.15 + r() * 0.15;
    const t = { x, y: h - 0.2, z, sx: tr, sy: th, sz: tr, ry: r() * 6, color: 0x5a4a3a };
    t.col = this._addCol({ kind: 'cyl', x, z, r: tr, y0: h - 0.3, y1: h + th, solid: true, mat: 'wood' });
    trunks.push(t);
    const cr = 2 + r() * 2;
    const c = { x, y: h + th, z, sx: cr, sy: cr * 0.85, sz: cr, ry: r() * 6, color: colors[Math.floor(r() * colors.length)], shade: 0.85 + r() * 0.3 };
    c.col = this._addCol({ kind: 'sphere', x, y: h + th, z, r: cr * 0.85, solid: false, op: 0.4, mat: 'leaf' });
    canopies.push(c);
  }

  _inst(name, geo, mat, list, shadow) {
    if (!list.length) return null;
    const m = new THREE.InstancedMesh(geo, mat, list.length);
    const dummy = new THREE.Object3D();
    const c = new THREE.Color();
    list.forEach((it, i) => {
      dummy.position.set(it.x, it.y, it.z);
      dummy.rotation.set(it.rx || 0, it.ry || 0, it.rz || 0);
      dummy.scale.set(it.sx, it.sy, it.sz);
      dummy.updateMatrix();
      m.setMatrixAt(i, dummy.matrix);
      c.setHex(it.color);
      if (it.shade) c.multiplyScalar(it.shade);
      m.setColorAt(i, c);
      if (it.col) { it.col.mesh = m; it.col.idx = i; }
    });
    m.instanceMatrix.needsUpdate = true;
    // Las sombras las proyectan copias invisibles de lo que está cerca del nido (ver nearShadows).
    m.castShadow = false;
    if (shadow) this._casters.add(m);
    m.receiveShadow = true;
    m.computeBoundingSphere();
    this.group.add(m);
    if (this.meshes[name]) {
      // varios grupos con el mismo nombre: guardar como lista
      this.meshes[name + '_' + Object.keys(this.meshes).length] = m;
    } else this.meshes[name] = m;
    return m;
  }

  _terrainMesh() {
    const pos = new Float32Array(W1 * W1 * 3), col = new Float32Array(W1 * W1 * 3), uv = new Float32Array(W1 * W1 * 2);
    for (let iz = 0; iz < W1; iz++) {
      for (let ix = 0; ix < W1; ix++) {
        const i = iz * W1 + ix;
        const x = ix * CELL - HALF, z = iz * CELL - HALF;
        pos[i * 3] = x; pos[i * 3 + 1] = this.H[i]; pos[i * 3 + 2] = z;
        uv[i * 2] = x / 5; uv[i * 2 + 1] = z / 5;
      }
    }
    const idx = new Uint32Array(N * N * 6);
    let k = 0;
    for (let iz = 0; iz < N; iz++) {
      for (let ix = 0; ix < N; ix++) {
        const a = iz * W1 + ix, b = (iz + 1) * W1 + ix, c = (iz + 1) * W1 + ix + 1, d = iz * W1 + ix + 1;
        idx[k++] = a; idx[k++] = b; idx[k++] = d;
        idx[k++] = b; idx[k++] = c; idx[k++] = d;
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    g.computeVertexNormals();
    const nor = g.attributes.normal;
    const nv = perlin2(this.seed + 31);
    for (let iz = 0; iz < W1; iz++) {
      for (let ix = 0; ix < W1; ix++) {
        const i = iz * W1 + ix;
        const x = ix * CELL - HALF, z = iz * CELL - HALF;
        const sl = Math.sqrt(Math.max(0, 1 - nor.getY(i) * nor.getY(i))) / Math.max(0.2, nor.getY(i));
        const c = this.palette.ground(x, z, this.H[i], sl, fbm(nv, x / 90, z / 90, 3) * 0.5);
        col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
      }
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const mat = patchMaterial(new THREE.MeshLambertMaterial({ vertexColors: true, map: detailTexture() }), { kind: 'terrain' });
    const m = new THREE.Mesh(g, mat);
    m.receiveShadow = true;
    this.group.add(m);
    this.meshes.terrain = m;
  }

  _farMesh() {
    const E = 8400, S = 200, n = (2 * E) / S, w = n + 1;
    const pos = new Float32Array(w * w * 3), col = new Float32Array(w * w * 3);
    const nf = perlin2(this.seed + 41);
    const base = new THREE.Color(this.palette.far);
    for (let j = 0; j < w; j++) {
      for (let i = 0; i < w; i++) {
        const x = -E + i * S, z = -E + j * S;
        const m = Math.max(Math.abs(x), Math.abs(z));
        let y;
        if (m < HALF - 1) y = -600;
        else {
          const amp = this.biome.id === 'urbano' ? 40 : this.biome.id === 'selva' ? 160 : 120;
          y = this.edgeBase + smooth(HALF, HALF + 2200, m) * amp * (0.45 + 0.55 * fbm(nf, x / 2600, z / 2600, 4));
        }
        const k = (j * w + i) * 3;
        pos[k] = x; pos[k + 1] = y; pos[k + 2] = z;
        const sh = 0.85 + 0.2 * fbm(nf, x / 700, z / 700, 2);
        col[k] = base.r * sh; col[k + 1] = base.g * sh; col[k + 2] = base.b * sh;
      }
    }
    const idx = [];
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const a = j * w + i, b = (j + 1) * w + i, c = (j + 1) * w + i + 1, d = j * w + i + 1;
      idx.push(a, b, d, b, c, d);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, patchMaterial(new THREE.MeshLambertMaterial({ vertexColors: true })));
    this.group.add(m);
    this.meshes.far = m;
    if (this.biome.id === 'urbano') {
      // perfil de ciudad a lo lejos
      const sky = [];
      const r = rng(this.seed + 5);
      for (let i = 0; i < 260; i++) {
        const a = r() * Math.PI * 2, d = HALF + 300 + r() * 2500;
        const x = Math.cos(a) * d, z = Math.sin(a) * d;
        if (Math.max(Math.abs(x), Math.abs(z)) < HALF + 150) continue;
        const ht = 10 + Math.pow(r(), 1.5) * 60;
        sky.push({ x, y: -1, z, sx: 20 + r() * 30, sy: ht, sz: 20 + r() * 30, ry: r() * 3, color: 0x8e9296, shade: 0.8 + r() * 0.25 });
      }
      this._inst('skyline', new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), this.mats.wall, sky, false);
    }
  }

  _water() {
    const g = new THREE.PlaneGeometry(MAP, MAP, 80, 80).rotateX(-Math.PI / 2);
    const m = new THREE.Mesh(g, patchMaterial(new THREE.MeshLambertMaterial({ color: 0x2f4a40, transparent: true, opacity: 0.86 }), { kind: 'water' }));
    m.position.y = this.waterLevel;
    this.group.add(m);
    this.meshes.water = m;
  }

  _flags() {
    const r = this.r;
    const poleGeo = new THREE.CylinderGeometry(0.03, 0.04, 4, 6).translate(0, 2, 0);
    const clothGeo = new THREE.PlaneGeometry(1.4, 0.45, 6, 1).translate(0.7, 0, 0);
    for (let i = 0; i < 14; i++) {
      let x, z;
      for (let tries = 0; tries < 30; tries++) {
        x = (r() * 2 - 1) * 850;
        z = -760 + (i / 13) * 1520 + (r() - 0.5) * 90;
        if (this.terrainH(x, z) > this.waterLevel + 0.5 && this.slope(x, z) < 0.4) break;
      }
      const h = this.groundH(x, z);
      const grp = new THREE.Group();
      grp.position.set(x, h, z);
      const pole = new THREE.Mesh(poleGeo, this.mats.pole);
      pole.material = this.mats.pole;
      const cloth = new THREE.Mesh(clothGeo.clone(), patchMaterial(new THREE.MeshLambertMaterial({ color: i % 2 ? 0xd2552b : 0xe0b23a, side: THREE.DoubleSide })));
      cloth.position.y = 3.75;
      grp.add(pole, cloth);
      this.group.add(grp);
      this.flags.push({ grp, cloth, x, z, phase: r() * 10, base: clothGeo.attributes.position.array.slice() });
      this.mapDots.push({ t: 'flag', x, z });
    }
  }

  updateFlags(wind, t) {
    for (const f of this.flags) {
      const [wx, wz] = wind.at(f.x, f.z, t, 4);
      const sp = Math.hypot(wx, wz);
      const az = Math.atan2(wx, -wz); // hacia dónde va
      f.grp.rotation.y = Math.PI / 2 - az;
      const droop = (1 - Math.min(1, sp / 8)) * 1.25;
      f.cloth.rotation.z = -droop;
      const p = f.cloth.geometry.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const bx = f.base[i * 3];
        const amp = 0.06 + sp * 0.012;
        p.setZ(i, Math.sin(bx * 5 - t * (4 + sp * 1.4) + f.phase) * amp * bx);
      }
      p.needsUpdate = true;
    }
  }

  // Pasto cerca de un punto (para nidos). Devuelve las matas creadas.
  addGrass(spots) {
    const r = rng(this.seed + 77);
    const list = [];
    const pal = this.palette.grass;
    for (const s of spots) {
      for (let i = 0; i < s.count; i++) {
        const a = r() * Math.PI * 2, d = Math.sqrt(r()) * s.radius;
        const x = s.x + Math.cos(a) * d, z = s.z + Math.sin(a) * d;
        let low = false;
        const short = s.shortR != null && d < s.shortR; // pasto corto: no tapa a alguien acostado
        if (s.lane != null && d < s.laneLen) {
          let rel = Math.atan2(x - s.x, -(z - s.z)) - s.lane;
          rel = Math.atan2(Math.sin(rel), Math.cos(rel));
          if (Math.abs(rel) < (s.laneHalf ?? 0.42) && d > 0.6) {
            if (s.laneHalf == null) continue;
            low = true; // en el pasillo de tiro queda pasto aplastado, que no tapa
          }
        }
        if (d < (s.clear ?? 0.7)) continue;
        if (this.terrainH(x, z) < this.waterLevel + 0.2) continue;
        if (this.roofAt(x, z) || this.isStreet?.(x, z)) continue; // en azoteas y calles no crece pasto
        if (r() > this.grassDensity(x, z) + (s.boost ?? 0)) continue;
        const h = this.groundH(x, z);
        const sc = low ? 0.05 + r() * 0.06 : short ? 0.09 + r() * 0.15 : 0.35 + r() * 0.45;
        const wd = low ? 0.3 : short ? 0.3 + r() * 0.2 : sc;
        list.push({ x, y: h - 0.03, z, sx: wd * (0.8 + r() * 0.5), sy: sc, sz: wd * (0.8 + r() * 0.5), ry: r() * 6, color: pal[Math.floor(r() * pal.length)], shade: 0.8 + r() * 0.35 });
      }
    }
    // piedritas sueltas alrededor del nido: dan escala al primer plano
    const base = this.meshes.rock || this.meshes.rubble;
    if (base && spots.length) {
      const s0 = spots[0], peb = [], rp = this.palette.rock;
      for (let i = 0; i < 420; i++) {
        const a = r() * Math.PI * 2, d = 0.5 + Math.pow(r(), 0.7) * 16;
        const x = s0.x + Math.cos(a) * d, z = s0.z + Math.sin(a) * d;
        if (this.roofAt(x, z) && r() < 0.6) continue;
        const sc = 0.02 + Math.pow(r(), 2.5) * 0.1;
        peb.push({ x, y: this.groundH(x, z) + sc * 0.2, z, sx: sc * (0.8 + r() * 0.7), sy: sc * (0.5 + r() * 0.4), sz: sc * (0.8 + r() * 0.7), ry: r() * 6, rx: r() - 0.5, color: rp[Math.floor(r() * rp.length)], shade: 0.75 + r() * 0.4 });
      }
      if (this.meshes.pebble) { this.group.remove(this.meshes.pebble); this.meshes.pebble.dispose(); delete this.meshes.pebble; }
      this._inst('pebble', base.geometry, this.mats.rock, peb, false);
    }
    if (this.meshes.grass) { this.group.remove(this.meshes.grass); this.meshes.grass.dispose(); delete this.meshes.grass; }
    const m = this._inst('grass', grassCards(), this.mats.grass, list, false);
    if (m) this.meshes.grass = m;
    return list;
  }

  occAt(x, z) {
    const fx = clamp((x + HALF) / CELL, 0, N - 1e-6), fz = clamp((z + HALF) / CELL, 0, N - 1e-6);
    const ix = Math.floor(fx), iz = Math.floor(fz), u = fx - ix, v = fz - iz;
    const O = this.occH;
    const a = O[iz * W1 + ix], b = O[iz * W1 + ix + 1], c = O[(iz + 1) * W1 + ix], d = O[(iz + 1) * W1 + ix + 1];
    return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
  }

  // Vista rápida (solo terreno y edificios, sin curvatura ni vegetación).
  fastLos(a, b, step = 8) {
    const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
    const L = Math.hypot(dx, dz);
    const n = Math.max(2, Math.ceil(L / step));
    for (let i = 1; i < n; i++) {
      const t = i / n;
      if (a[1] + dy * t < this.occAt(a[0] + dx * t, a[2] + dz * t) + 0.05) return false;
    }
    return true;
  }

  // En una azotea el tirador se acuesta contra un pretil: el más cercano, o el que mira hacia "toward".
  snapNest(x, z, toward = null) {
    const b = this.roofAt(x, z);
    if (!b) return { x, z, snapped: false };
    const cx = (b.x0 + b.x1) / 2, cz = (b.z0 + b.z1) / 2;
    const m = 0.75, e = 1.2;
    if (!toward) {
      const near = [
        { d: z - b.z0, x: clamp(x, b.x0 + e, b.x1 - e), z: b.z0 + m },
        { d: b.z1 - z, x: clamp(x, b.x0 + e, b.x1 - e), z: b.z1 - m },
        { d: b.x1 - x, x: b.x1 - m, z: clamp(z, b.z0 + e, b.z1 - e) },
        { d: x - b.x0, x: b.x0 + m, z: clamp(z, b.z0 + e, b.z1 - e) },
      ].sort((p, q) => p.d - q.d)[0];
      return { x: near.x, z: near.z, snapped: true };
    }
    const dl = Math.hypot(toward[0] - cx, toward[1] - cz) || 1;
    const d = [(toward[0] - cx) / dl, (toward[1] - cz) / dl];
    const edges = [
      { n: [0, -1], x: clamp(x, b.x0 + e, b.x1 - e), z: b.z0 + m },
      { n: [0, 1], x: clamp(x, b.x0 + e, b.x1 - e), z: b.z1 - m },
      { n: [1, 0], x: b.x1 - m, z: clamp(z, b.z0 + e, b.z1 - e) },
      { n: [-1, 0], x: b.x0 + m, z: clamp(z, b.z0 + e, b.z1 - e) },
    ];
    edges.sort((p, q) => q.n[0] * d[0] + q.n[1] * d[1] - (p.n[0] * d[0] + p.n[1] * d[1]));
    return { x: edges[0].x, z: edges[0].z, snapped: true };
  }

  // Puntos alrededor de (x, z), entre rMin y rMax, donde podría haber un tirador
  // (en la ciudad, al borde de las azoteas altas que miran hacia acá).
  viewTargetsAround(x, z, rMin, rMax, rings = 4, spokes = 16) {
    const A = this.area, out = [];
    if (this.buildings.length) {
      const tall = this.buildings.filter((b) => {
        if (b.y1 - b.y0 <= 9) return false;
        const d = Math.hypot((b.x0 + b.x1) / 2 - x, (b.z0 + b.z1) / 2 - z);
        return d >= rMin && d <= rMax;
      });
      const want = rings * spokes;
      const stepN = Math.max(1, tall.length / want);
      for (let f = 0; f < tall.length && out.length < want; f += stepN) {
        const b = tall[Math.floor(f)];
        const sn = this.snapNest((b.x0 + b.x1) / 2, (b.z0 + b.z1) / 2, [x, z]);
        out.push([sn.x, this.groundH(sn.x, sn.z) + 0.45, sn.z]);
      }
      return out;
    }
    for (let j = 0; j < rings; j++) {
      const rad = rings > 1 ? lerp(rMin, rMax, j / (rings - 1)) : (rMin + rMax) / 2;
      for (let i = 0; i < spokes; i++) {
        const a = ((i + (j % 2) * 0.5) / spokes) * Math.PI * 2;
        const px = x + Math.sin(a) * rad, pz = z - Math.cos(a) * rad;
        if (px < A.x0 || px > A.x1 || pz < A.z0 || pz > A.z1) continue;
        if (this.terrainH(px, pz) < this.waterLevel + 0.4) continue;
        out.push([px, this.groundH(px, pz) + 0.45, pz]);
      }
    }
    return out;
  }

  // Alrededor del nido el tirador deja todo bajo: matas podadas y piedras chicas, para ver hacia los 360°.
  // Lo podado sigue contando (menos) como cobertura.
  trimAround(x, z, rad = 20, maxTop = 0.2) {
    const hide = new THREE.Matrix4().makeScale(0, 0, 0);
    const m4 = new THREE.Matrix4(), p = new THREE.Vector3(), q = new THREE.Quaternion(), sc = new THREE.Vector3();
    const touched = new Set(), seen = new Set();
    const n = Math.ceil(rad / GS);
    for (let gz = -n; gz <= n; gz++) for (let gx = -n; gx <= n; gx++) {
      const cell = this._cell(x + gx * GS, z + gz * GS);
      if (!cell) continue;
      for (const c of cell) {
        if (seen.has(c)) continue;
        seen.add(c);
        if (c.dead || c.building || c.kind !== 'sphere' || !c.low || c.mat === 'metal') continue;
        const d = Math.hypot(c.x - x, c.z - z);
        if (d < 1.3 + c.r) {
          c.dead = true;
          if (c.mesh) { c.mesh.setMatrixAt(c.idx, hide); touched.add(c.mesh); }
          continue;
        }
        if (d > rad) continue;
        const g = this.groundH(c.x, c.z);
        const top = c.y + c.r - g;
        if (top <= maxTop) continue;
        const f = maxTop / top, wide = Math.max(f, c.solid ? 0.45 : 0.6);
        c.trim = { y: c.y, r: c.r };
        c.y = g + (c.y - g) * f;
        c.r *= f;
        if (c.mesh) {
          c.mesh.getMatrixAt(c.idx, m4);
          m4.decompose(p, q, sc);
          p.y = g + (p.y - g) * f;
          sc.set(sc.x * wide, sc.y * f, sc.z * wide);
          m4.compose(p, q, sc);
          c.mesh.setMatrixAt(c.idx, m4);
          touched.add(c.mesh);
        }
      }
    }
    for (const m of touched) m.instanceMatrix.needsUpdate = true;
  }

  // Copias invisibles de lo cercano que solo dibujan en el mapa de sombras.
  nearShadows(x, z, r = 80) {
    if (this.shadowGroup) {
      this.group.remove(this.shadowGroup);
      this.shadowGroup.children.forEach((c) => c.dispose());
    }
    const grp = new THREE.Group();
    const ghost = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });
    const m4 = new THREE.Matrix4(), p = new THREE.Vector3(), s = new THREE.Vector3(), q = new THREE.Quaternion();
    for (const mesh of this._casters) {
      const idx = [];
      for (let i = 0; i < mesh.count; i++) {
        mesh.getMatrixAt(i, m4);
        m4.decompose(p, q, s);
        if (s.x === 0 || Math.hypot(p.x - x, p.z - z) > r + s.x) continue;
        idx.push(i);
      }
      if (!idx.length) continue;
      const src = mesh.material;
      const gm = src.alphaTest > 0 ? new THREE.MeshBasicMaterial({ map: src.map, alphaTest: src.alphaTest, colorWrite: false, depthWrite: false }) : ghost;
      const near = new THREE.InstancedMesh(mesh.geometry, gm, idx.length);
      idx.forEach((i, k) => { mesh.getMatrixAt(i, m4); near.setMatrixAt(k, m4); });
      near.instanceMatrix.needsUpdate = true;
      near.castShadow = true;
      near.computeBoundingSphere();
      grp.add(near);
    }
    this.group.add(grp);
    this.shadowGroup = grp;
  }

  // Despeja un "pasillo de tiro" frente al nido (lo que haría el tirador).
  clearLane(x, z, yaw, len = 9, half = 0.8) {
    const hide = new THREE.Matrix4().makeScale(0, 0, 0);
    const touched = new Set();
    for (let gz = -1; gz <= 1; gz++) for (let gx = -1; gx <= 1; gx++) {
      const cell = this._cell(x + gx * GS, z + gz * GS);
      if (!cell) continue;
      for (const c of cell) {
        if (c.dead || c.building || c.kind === 'box' || !c.low) continue;
        const dx = c.x - x, dz = c.z - z;
        const d = Math.hypot(dx, dz);
        let rel = Math.atan2(dx, -dz) - yaw;
        rel = Math.atan2(Math.sin(rel), Math.cos(rel));
        const inLane = d < len && Math.abs(rel) < half + c.r / Math.max(1, d);
        if (d < 1.3 + c.r || inLane) {
          c.dead = true;
          if (c.mesh) { c.mesh.setMatrixAt(c.idx, hide); touched.add(c.mesh); }
        }
      }
    }
    for (const m of touched) m.instanceMatrix.needsUpdate = true;
  }

  // Cuánta cobertura (0..1) hay alrededor de un punto.
  coverAt(x, z, rad = 4.5) {
    let s = 0;
    const seen = new Set();
    for (let gz = -1; gz <= 1; gz++) for (let gx = -1; gx <= 1; gx++) {
      const cell = this._cell(x + gx * GS, z + gz * GS);
      if (!cell) continue;
      for (const c of cell) {
        if (c.dead || seen.has(c) || c.kind === 'box' && !c.low) continue;
        seen.add(c);
        const cx = c.kind === 'box' ? (c.x0 + c.x1) / 2 : c.x, cz = c.kind === 'box' ? (c.z0 + c.z1) / 2 : c.z;
        const d = Math.hypot(cx - x, cz - z);
        if (d > rad + 1.5) continue;
        const groundY = this.groundH(x, z);
        const o = c.trim || c; // lo podado cuenta con su tamaño original, pero menos
        const top = c.kind === 'sphere' ? o.y + o.r : c.y1;
        const bottom = c.kind === 'sphere' ? o.y - o.r : c.y0;
        if (bottom > groundY + 2.5 || top < groundY + 0.15) continue; // copas altas no tapan a alguien acostado
        const w = (c.solid ? 0.55 : c.op ?? 0.4) * (1 - Math.min(1, Math.max(0, d - 0.5) / rad)) * (c.trim ? 0.6 : 1);
        s += w;
      }
    }
    s += this.grassDensity(x, z) * 0.6;
    return clamp(s / 1.8, 0, 1);
  }

  // Celdas recorridas por un segmento (coordenadas de superficie).
  _gather(ax, az, bx, bz, out) {
    const L = Math.hypot(bx - ax, bz - az);
    const n = Math.max(1, Math.ceil(L / 7));
    const stamp = ++this._stamp;
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const cell = this._cell(ax + (bx - ax) * t, az + (bz - az) * t);
      if (!cell) continue;
      for (const c of cell) {
        if (c.stamp === stamp || c.dead) continue;
        c.stamp = stamp;
        out.push(c);
      }
    }
    return out;
  }

  // Impacto de una bala entre a y b (marco verdadero). Null si nada.
  hitSegment(a, b) {
    if (Math.abs(b[0]) > HALF - 2 || Math.abs(b[2]) > HALF - 2 || b[1] < -800) return { t: 1, out: true, p: b.slice(), mat: 'out' };
    const A = [a[0], this.toSurfY(a[0], a[1], a[2]), a[2]];
    const Bs = [b[0], this.toSurfY(b[0], b[1], b[2]), b[2]];
    let best = null;
    const hb = this.terrainH(Bs[0], Bs[2]);
    if (Bs[1] < hb) {
      let lo = 0, hi = 1;
      for (let i = 0; i < 10; i++) {
        const m = (lo + hi) / 2;
        const x = A[0] + (Bs[0] - A[0]) * m, y = A[1] + (Bs[1] - A[1]) * m, z = A[2] + (Bs[2] - A[2]) * m;
        if (y < this.terrainH(x, z)) hi = m; else lo = m;
      }
      best = { t: hi, mat: 'ground' };
    }
    if (this.waterLevel > -1e8 && Bs[1] < this.waterLevel && A[1] >= this.waterLevel) {
      const t = (A[1] - this.waterLevel) / (A[1] - Bs[1]);
      if (this.terrainH(A[0] + (Bs[0] - A[0]) * t, A[2] + (Bs[2] - A[2]) * t) < this.waterLevel && (!best || t < best.t)) best = { t, mat: 'water' };
    }
    const cells = [];
    const ca = this._cell(A[0], A[2]), cb = this._cell(Bs[0], Bs[2]);
    if (ca) cells.push(ca);
    if (cb && cb !== ca) cells.push(cb);
    for (const cell of cells) {
      for (const c of cell) {
        if (c.dead || !c.solid) continue;
        const hit = segCollider(c, A, Bs);
        if (hit && (!best || hit[0] < best.t)) best = { t: hit[0], mat: c.mat, col: c };
      }
    }
    if (best) best.p = [a[0] + (b[0] - a[0]) * best.t, a[1] + (b[1] - a[1]) * best.t, a[2] + (b[2] - a[2]) * best.t];
    return best;
  }

  // Visibilidad entre dos puntos (marco verdadero): 0 = tapado, 1 = limpio.
  los(a, b, { step = 4, veg = true, ignoreNear = null } = {}) {
    const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
    const L = Math.hypot(dx, dy, dz);
    const n = Math.max(2, Math.ceil(L / step));
    for (let i = 1; i < n; i++) {
      const t = i / n;
      const x = a[0] + dx * t, y = a[1] + dy * t, z = a[2] + dz * t;
      if (this.toSurfY(x, y, z) < this.terrainH(x, z) + 0.02) return 0;
    }
    const A = [a[0], this.toSurfY(a[0], a[1], a[2]), a[2]];
    const Bs = [b[0], this.toSurfY(b[0], b[1], b[2]), b[2]];
    const list = this._gather(A[0], A[2], Bs[0], Bs[2], []);
    let T = 1;
    for (const c of list) {
      // lo bajo que está pegado al nido se despeja al instalarse
      if (ignoreNear && c.low && c.kind !== 'box' && Math.hypot(c.x - ignoreNear[0], c.z - ignoreNear[1]) < 20) continue;
      const hit = segCollider(c, A, Bs);
      if (!hit) continue;
      if (c.solid) {
        // no cuenta lo que está pegado a los extremos (el propio pretil o piedra donde se apoya)
        const mid = (hit[0] + hit[1]) / 2;
        if ((mid * L < 0.9 || (1 - mid) * L < 0.9) && c.low) continue;
        return 0;
      }
      if (!veg) continue;
      const chord = (hit[1] - hit[0]) * L;
      T *= 1 - (c.op ?? 0.4) * Math.min(1, chord / (2 * c.r));
      if (T < 0.03) return 0;
    }
    return T;
  }

  // Rayo (telémetro). Devuelve { dist, p, mat } o null.
  raycast(o, d, maxD, { veg = true, solidOnly = false } = {}) {
    let tHit = Infinity;
    let prev = 0;
    for (let t = 1; t <= maxD; t += t < 300 ? 1 : 2) {
      const x = o[0] + d[0] * t, y = o[1] + d[1] * t, z = o[2] + d[2] * t;
      if (Math.abs(x) > HALF || Math.abs(z) > HALF) break;
      if (this.toSurfY(x, y, z) < this.terrainH(x, z)) {
        let lo = prev, hi = t;
        for (let i = 0; i < 10; i++) {
          const m = (lo + hi) / 2;
          const xm = o[0] + d[0] * m, ym = o[1] + d[1] * m, zm = o[2] + d[2] * m;
          if (this.toSurfY(xm, ym, zm) < this.terrainH(xm, zm)) hi = m; else lo = m;
        }
        tHit = hi;
        break;
      }
      prev = t;
    }
    let best = tHit < Infinity ? { dist: tHit, mat: 'ground' } : null;
    const end = Math.min(tHit, maxD);
    const b = [o[0] + d[0] * end, o[1] + d[1] * end, o[2] + d[2] * end];
    const A = [o[0], this.toSurfY(o[0], o[1], o[2]), o[2]];
    const Bs = [b[0], this.toSurfY(b[0], b[1], b[2]), b[2]];
    const list = this._gather(A[0], A[2], Bs[0], Bs[2], []);
    for (const c of list) {
      if (solidOnly && !c.solid) continue;
      if (!veg && !c.solid) continue;
      const hit = segCollider(c, A, Bs);
      if (!hit) continue;
      const dist = hit[0] * end;
      if (dist < 0.8) continue;
      if (!best || dist < best.dist) best = { dist, mat: c.mat };
    }
    if (best) best.p = [o[0] + d[0] * best.dist, o[1] + d[1] * best.dist, o[2] + d[2] * best.dist];
    return best;
  }
}
