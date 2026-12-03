import * as THREE from 'three';

// Modelo 3D del rifle armado, pieza por pieza. Medidas en metros, tomadas de rifles reales.
// Eje del ánima sobre z (y = 0), boca hacia -z. El frente del cajón de mecanismos está en z = -0.03.

const lerp = (a, b, t) => a + (b - a) * t;
const Y_AXIS = new THREE.Vector3(0, 1, 0);

// ---------------------------------------------------------------- texturas
const texCache = new Map();
function canvasTex(key, size, draw, { repeat = 1, color = false } = {}) {
  if (texCache.has(key)) return texCache.get(key);
  const c = document.createElement('canvas');
  c.width = size[0]; c.height = size[1];
  draw(c.getContext('2d'), size[0], size[1]);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat, repeat);
  t.anisotropy = 8;
  if (color) t.colorSpace = THREE.SRGBColorSpace;
  texCache.set(key, t);
  return t;
}
function rnd(seed) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}
const hex = (n) => '#' + n.toString(16).padStart(6, '0');

// Grano fino (relieve) para metal pavonado y pintura.
const grainTex = () => canvasTex('grain', [256, 256], (x, W, H) => {
  const r = rnd(7), img = x.createImageData(W, H);
  for (let i = 0; i < W * H; i++) {
    const v = 128 + (r() - 0.5) * 70;
    img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = v; img.data[i * 4 + 3] = 255;
  }
  x.putImageData(img, 0, 0);
}, { repeat: 40 });

// Desgaste: manchas y rayas que cambian cuánto brilla el metal.
const wearTex = () => canvasTex('wear', [512, 512], (x, W, H) => {
  const r = rnd(21);
  x.fillStyle = '#d9d9d9'; x.fillRect(0, 0, W, H);
  for (let i = 0; i < 90; i++) {
    const cx = r() * W, cy = r() * H, rad = 20 + r() * 90;
    const g = x.createRadialGradient(cx, cy, 0, cx, cy, rad);
    const v = r() < 0.5 ? 150 : 255;
    g.addColorStop(0, `rgba(${v},${v},${v},${0.25 + r() * 0.3})`); g.addColorStop(1, `rgba(${v},${v},${v},0)`);
    x.fillStyle = g; x.fillRect(cx - rad, cy - rad, rad * 2, rad * 2);
  }
  x.lineCap = 'round';
  for (let i = 0; i < 160; i++) {
    x.strokeStyle = `rgba(110,110,110,${0.15 + r() * 0.35})`;
    x.lineWidth = 0.5 + r() * 1.2;
    const sx = r() * W, sy = r() * H, a = (r() - 0.5) * 0.6, l = 10 + r() * 70;
    x.beginPath(); x.moveTo(sx, sy); x.lineTo(sx + Math.cos(a) * l, sy + Math.sin(a) * l); x.stroke();
  }
}, { repeat: 3 });

// Punteado del polímero (empuñaduras).
const stippleTex = () => canvasTex('stipple', [128, 128], (x, W, H) => {
  const r = rnd(3);
  x.fillStyle = '#707070'; x.fillRect(0, 0, W, H);
  for (let i = 0; i < 2600; i++) {
    const v = 60 + r() * 160;
    x.fillStyle = `rgb(${v},${v},${v})`;
    x.beginPath(); x.arc(r() * W, r() * H, 0.7 + r() * 1.1, 0, 6.283); x.fill();
  }
}, { repeat: 70 });

// Tela (funda del supresor, bolsa trasera).
const clothTex = () => canvasTex('cloth', [128, 128], (x, W, H) => {
  const r = rnd(11);
  x.fillStyle = '#808080'; x.fillRect(0, 0, W, H);
  for (let i = 0; i < W; i += 2) {
    const v = 90 + r() * 80;
    x.fillStyle = `rgb(${v},${v},${v})`; x.fillRect(i, 0, 1, H);
  }
  for (let j = 0; j < H; j += 2) {
    const v = 80 + r() * 90;
    x.fillStyle = `rgba(${v},${v},${v},0.55)`; x.fillRect(0, j, W, 1);
  }
}, { repeat: 45 });

// Fibra de carbono: sarga 2×2.
const weaveTex = () => canvasTex('weave', [64, 64], (x, W) => {
  const n = 8, c = W / n;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const over = ((i + j) % 4) < 2;
    const g = x.createLinearGradient(i * c, j * c, over ? (i + 1) * c : i * c, over ? j * c : (j + 1) * c);
    g.addColorStop(0, over ? '#17181a' : '#0c0d0e'); g.addColorStop(0.5, over ? '#2c2e31' : '#18191b'); g.addColorStop(1, over ? '#17181a' : '#0c0d0e');
    x.fillStyle = g; x.fillRect(i * c, j * c, c, c);
  }
}, { repeat: 46, color: true });

// Pintura de camuflaje sobre la culata de fibra (manchas con los colores del camuflaje elegido).
const camoTex = (colors) => canvasTex('camo' + colors.join('-'), [512, 512], (x, W, H) => {
  const r = rnd(colors[0] ^ 0x5bd1);
  x.fillStyle = hex(colors[0]); x.fillRect(0, 0, W, H);
  for (let k = 0; k < 150; k++) {
    x.fillStyle = hex(colors[1 + (k % (colors.length - 1))]);
    const cx = r() * W, cy = r() * H;
    const n = 28, base = 9 + r() * 22, ph = r() * 6.283, ph2 = r() * 6.283, sq = 0.45 + r() * 0.55, rot = r() * 3.14;
    for (const [ox, oy] of [[0, 0], [W, 0], [-W, 0], [0, H], [0, -H]]) {
      x.beginPath();
      for (let i = 0; i <= n; i++) {
        const a = (i / n) * 6.283, rad = base * (0.72 + 0.3 * Math.sin(a * 3 + ph) + 0.18 * Math.sin(a * 5 + ph2));
        const lx = Math.cos(a) * rad, ly = Math.sin(a) * rad * sq;
        const px = cx + ox + lx * Math.cos(rot) - ly * Math.sin(rot), py = cy + oy + lx * Math.sin(rot) + ly * Math.cos(rot);
        if (i === 0) x.moveTo(px, py); else x.lineTo(px, py);
      }
      x.fill();
    }
  }
  // salpicado y desgaste de la pintura
  for (let i = 0; i < 5000; i++) {
    x.fillStyle = `rgba(${r() < 0.5 ? '0,0,0' : '255,255,255'},${0.03 + r() * 0.06})`;
    x.fillRect(r() * W, r() * H, 1 + r() * 2, 1 + r() * 2);
  }
}, { repeat: 2.6, color: true });

// Grabado de una torreta: rayas y números blancos.
const turretTex = (ticks) => canvasTex('turret' + ticks, [1024, 64], (x, W, H) => {
  x.fillStyle = '#0c0c0d'; x.fillRect(0, 0, W, H);
  x.fillStyle = '#e9e6dc';
  x.font = '700 26px "IBM Plex Mono", monospace';
  x.textAlign = 'center';
  for (let i = 0; i < ticks; i++) {
    const px = (i / ticks) * W, big = i % 5 === 0;
    x.fillRect(px - (big ? 1.5 : 1), H - (big ? 26 : 14), big ? 3 : 2, big ? 26 : 14);
    if (i % 10 === 0) x.fillText(String(i / 10), px, 30);
  }
}, { color: true });

// Marca grabada (calibre) en el cajón de mecanismos.
const markTex = (text) => canvasTex('mark' + text, [512, 64], (x, W, H) => {
  x.clearRect(0, 0, W, H);
  x.fillStyle = 'rgba(214,212,204,0.9)';
  x.font = '600 34px "IBM Plex Mono", monospace';
  x.textAlign = 'center'; x.textBaseline = 'middle';
  x.fillText(`CAL ${text.toUpperCase()}  ·  NIDO`, W / 2, H / 2 + 2);
}, { color: true });

// Panal del killflash.
const honeyTex = () => canvasTex('honey', [256, 256], (x, W, H) => {
  x.clearRect(0, 0, W, H);
  x.fillStyle = '#060606'; x.fillRect(0, 0, W, H);
  x.globalCompositeOperation = 'destination-out';
  const s = 13, hh = s * Math.sqrt(3);
  for (let j = -1; j < H / hh + 1; j++) for (let i = -1; i < W / (s * 1.5) + 1; i++) {
    const cx = i * s * 1.5, cy = j * hh + (i % 2 ? hh / 2 : 0);
    x.beginPath();
    for (let k = 0; k < 6; k++) { const a = (k / 6) * 6.283; x.lineTo(cx + Math.cos(a) * (s - 2.2), cy + Math.sin(a) * (s - 2.2)); }
    x.fill();
  }
}, { color: true });

// ---------------------------------------------------------------- geometría
// Sólido de revolución sobre el eje z. pts = [z, r] yendo de atrás (+z) hacia adelante (-z).
// Cada tramo del perfil tiene su propia normal: los cantos quedan vivos, como una pieza torneada.
function lathe(pts, seg = 36) {
  const pos = [], nor = [], uv = [], idx = [];
  const flip = pts[0][0] < pts[pts.length - 1][0] ? -1 : 1;
  let acc = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const [z0, r0] = pts[i], [z1, r1] = pts[i + 1];
    const dz = z1 - z0, dr = r1 - r0, len = Math.hypot(dz, dr);
    if (len < 1e-7) continue;
    const nz = (dr / len) * flip, nr = (-dz / len) * flip;
    const base = pos.length / 3;
    for (let k = 0; k < 2; k++) {
      const z = k ? z1 : z0, r = Math.max(0, k ? r1 : r0), v = (acc + (k ? len : 0)) * 22;
      for (let j = 0; j <= seg; j++) {
        const a = (j / seg) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
        pos.push(r * c, r * s, z);
        nor.push(nr * c, nr * s, nz);
        uv.push((j / seg) * 2, v);
      }
    }
    for (let j = 0; j < seg; j++) {
      const a = base + j, b = base + j + 1, c = base + seg + 1 + j, d = c + 1;
      if (flip > 0) idx.push(a, c, b, b, c, d); else idx.push(a, b, c, b, d, c);
    }
    acc += len;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

// Cañón: recámara recta, cónico hasta la boca y, si lleva, estrías de alivio (flutes).
function barrelGeo(z0, z1, rs, rm, flutes) {
  const L = z0 - z1, nz = 56, nt = flutes ? 96 : 40;
  const shank = Math.min(0.07, L * 0.2);
  const pos = [], uv = [], idx = [];
  for (let i = 0; i <= nz; i++) {
    const d = (i / nz) * L;
    const t = Math.max(0, (d - shank) / (L - shank));
    const r = lerp(rs, rm, Math.pow(t, 0.8));
    let depth = 0;
    if (flutes) {
      const f0 = shank + 0.05, f1 = L - 0.075;
      if (d > f0 && d < f1) depth = 0.0024 * Math.min(1, (d - f0) / 0.03, (f1 - d) / 0.03);
    }
    for (let j = 0; j <= nt; j++) {
      const a = (j / nt) * Math.PI * 2;
      const cut = depth ? depth * Math.pow(Math.max(0, Math.cos(a * flutes)), 0.6) : 0;
      pos.push((r - cut) * Math.cos(a), (r - cut) * Math.sin(a), z0 - d);
      uv.push((j / nt) * 2, d * 22);
    }
  }
  for (let i = 0; i < nz; i++) for (let j = 0; j < nt; j++) {
    const a = i * (nt + 1) + j, b = a + 1, c = a + nt + 1, d = c + 1;
    idx.push(a, c, b, b, c, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// Normales suaves en lo curvo y cantos vivos donde el ángulo es grande.
function crease(g, deg = 36) {
  if (g.index) g = g.toNonIndexed();
  const p = g.attributes.position, n = p.count, cosA = Math.cos((deg * Math.PI) / 180);
  const fn = new Float32Array(n), map = new Map();
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), e1 = new THREE.Vector3(), e2 = new THREE.Vector3();
  for (let f = 0; f < n; f += 3) {
    a.fromBufferAttribute(p, f); b.fromBufferAttribute(p, f + 1); c.fromBufferAttribute(p, f + 2);
    e1.subVectors(b, a); e2.subVectors(c, a); e1.cross(e2); // sin normalizar: pesa por área
    fn[f] = e1.x; fn[f + 1] = e1.y; fn[f + 2] = e1.z;
    for (let k = 0; k < 3; k++) {
      const key = `${Math.round(p.getX(f + k) * 2e4)},${Math.round(p.getY(f + k) * 2e4)},${Math.round(p.getZ(f + k) * 2e4)}`;
      let l = map.get(key);
      if (!l) map.set(key, (l = []));
      l.push(f);
    }
  }
  const out = new Float32Array(n * 3);
  for (let f = 0; f < n; f += 3) {
    const lx = Math.hypot(fn[f], fn[f + 1], fn[f + 2]) || 1;
    for (let k = 0; k < 3; k++) {
      const key = `${Math.round(p.getX(f + k) * 2e4)},${Math.round(p.getY(f + k) * 2e4)},${Math.round(p.getZ(f + k) * 2e4)}`;
      let x = 0, y = 0, z = 0;
      for (const o of map.get(key)) {
        const lo = Math.hypot(fn[o], fn[o + 1], fn[o + 2]) || 1;
        if ((fn[f] * fn[o] + fn[f + 1] * fn[o + 1] + fn[f + 2] * fn[o + 2]) / (lx * lo) >= cosA) { x += fn[o]; y += fn[o + 1]; z += fn[o + 2]; }
      }
      const l = Math.hypot(x, y, z) || 1;
      out[(f + k) * 3] = x / l; out[(f + k) * 3 + 1] = y / l; out[(f + k) * 3 + 2] = z / l;
    }
  }
  g.setAttribute('normal', new THREE.BufferAttribute(out, 3));
  return g;
}

// Polígono con esquinas redondeadas. pts = [a, b, radio?]
function poly(pts, R = 0.006, Ctor = THREE.Shape) {
  const s = new Ctor(), n = pts.length;
  for (let i = 0; i < n; i++) {
    const p = pts[i], a = pts[(i - 1 + n) % n], b = pts[(i + 1) % n];
    const r = p[2] ?? R;
    const la = Math.hypot(a[0] - p[0], a[1] - p[1]), lb = Math.hypot(b[0] - p[0], b[1] - p[1]);
    const ra = Math.min(r, la * 0.45), rb = Math.min(r, lb * 0.45);
    const p1 = [p[0] + ((a[0] - p[0]) / la) * ra, p[1] + ((a[1] - p[1]) / la) * ra];
    const p2 = [p[0] + ((b[0] - p[0]) / lb) * rb, p[1] + ((b[1] - p[1]) / lb) * rb];
    if (i === 0) s.moveTo(p1[0], p1[1]); else s.lineTo(p1[0], p1[1]);
    if (r > 0) s.quadraticCurveTo(p[0], p[1], p2[0], p2[1]);
  }
  s.closePath();
  return s;
}
const rect = (a0, b0, a1, b1, r = 0.003, Ctor = THREE.Shape) => poly([[a0, b0], [a1, b0], [a1, b1], [a0, b1]], r, Ctor);
const hole = (a0, b0, a1, b1, r = 0.003) => rect(a0, b0, a1, b1, r, THREE.Path);

function extrude(shape, width, bevel, curve = 10) {
  const depth = Math.max(1e-4, width - 2 * bevel);
  const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: bevel > 0.004 ? 4 : 2, curveSegments: curve, steps: 1 });
  g.translate(0, 0, -depth / 2);
  return g;
}
// Perfil lateral (z, y) con espesor en x.
function sideExtrude(shape, width, bevel = 0.003, curve = 10) {
  const g = extrude(shape, width, bevel, curve);
  g.rotateY(-Math.PI / 2);
  return crease(g);
}
// Caja de cantos redondeados, centrada.
function rbox(w, h, l, r = 0.003, bevel = 0.0015) {
  return crease(extrude(rect(-w / 2, -h / 2, w / 2, h / 2, r), l, bevel, 6));
}
// Cilindro moleteado sobre el eje y (perillas, anillos de la mira).
function knurl(r, h, n = 28, depth = 0.05) {
  let g = new THREE.CylinderGeometry(r, r, h, n * 2, 1);
  const p = g.attributes.position, ring = n * 2 + 1;
  for (let i = 0; i < ring * 2; i++) {
    if ((i % ring) % 2 === 1) { p.setX(i, p.getX(i) * (1 - depth)); p.setZ(i, p.getZ(i) * (1 - depth)); }
  }
  g = g.toNonIndexed();
  g.computeVertexNormals();
  return g;
}

// ---------------------------------------------------------------- materiales
function materials(st) {
  const grain = grainTex(), wear = wearTex();
  const std = (o) => new THREE.MeshStandardMaterial({ envMapIntensity: 0.75, ...o });
  const camoColors = st.camo.colors;
  const M = {
    // acero pavonado: cañón, cajón, riel
    steel: std({ color: 0x33363a, metalness: 0.85, roughness: 0.5, envMapIntensity: 1, roughnessMap: wear, bumpMap: grain, bumpScale: 0.35 }),
    // acero pulido del cerrojo
    bright: std({ color: 0x8f9296, metalness: 1, roughness: 0.3, roughnessMap: wear, envMapIntensity: 1 }),
    // aluminio anodizado mate: mira, anillas, bípode
    alu: std({ color: 0x232527, metalness: 0.7, roughness: 0.55, envMapIntensity: 1, roughnessMap: wear, bumpMap: grain, bumpScale: 0.2 }),
    polymer: std({ color: 0x1b1c1d, metalness: 0, roughness: 0.78, bumpMap: stippleTex(), bumpScale: 0.6 }),
    rubber: std({ color: 0x121212, metalness: 0, roughness: 0.96, bumpMap: grain, bumpScale: 0.5 }),
    cloth: std({ color: st.camo.wrap, metalness: 0, roughness: 1, bumpMap: clothTex(), bumpScale: 1.2 }),
    hole: new THREE.MeshBasicMaterial({ color: 0x020202 }),
    lensEye: new THREE.MeshPhysicalMaterial({ color: 0x2a1740, metalness: 1, roughness: 0.05, envMapIntensity: 1.6 }),
    lensObj: new THREE.MeshPhysicalMaterial({ color: 0x1c3a30, metalness: 1, roughness: 0.05, envMapIntensity: 1.6 }),
  };
  if (st.stock.id === 'fibra') {
    M.stock = std({ color: 0xd8d8d8, map: camoTex(camoColors), metalness: 0, roughness: 0.85, bumpMap: grain, bumpScale: 0.8, envMapIntensity: 0.5 });
  } else if (st.stock.id === 'carbono') {
    M.stock = new THREE.MeshPhysicalMaterial({ color: 0xffffff, map: weaveTex(), metalness: 0.2, roughness: 0.5, clearcoat: 0.7, clearcoatRoughness: 0.22, envMapIntensity: 0.8 });
  } else {
    // chasis de aluminio con cerakote del color del camuflaje, apagado
    const c = new THREE.Color(st.camo.wrap).lerp(new THREE.Color(st.stock.color), 0.55);
    M.stock = std({ color: c, metalness: 0.55, roughness: 0.62, roughnessMap: wear, bumpMap: grain, bumpScale: 0.3 });
  }
  return M;
}

// ---------------------------------------------------------------- armado
export function buildRifleModel(st) {
  const g = new THREE.Group();
  const M = materials(st);
  const add = (geo, mat, x = 0, y = 0, z = 0, parent = g) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    parent.add(m);
    return m;
  };
  // varilla entre dos puntos
  const rod = (a, b, r, mat, seg = 12, parent = g) => {
    const va = new THREE.Vector3(...a), vb = new THREE.Vector3(...b);
    const d = vb.clone().sub(va), len = d.length();
    const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, seg), mat);
    m.position.copy(va).addScaledVector(d, 0.5);
    m.quaternion.setFromUnitVectors(Y_AXIS, d.normalize());
    parent.add(m);
    return m;
  };
  const side = (pts, width, mat, { bevel = 0.003, r = 0.006, holes = [], x = 0 } = {}) => {
    const s = poly(pts, r);
    for (const h of holes) s.holes.push(h);
    return add(sideExtrude(s, width, bevel), mat, x, 0, 0);
  };

  const plat = st.plat, id = plat.id;
  const semi = id === 'm82';
  const k = { m24: 1, prs65: 1, m2010: 1.02, awm: 1.1, m200: 1.28, m82: 1.3 }[id]; // escala del mecanismo
  const recR = 0.0172 * k;
  const bl = st.build.barrel * 0.0254;
  const muzzleZ = -0.03 - bl;
  const boreR = plat.bore * 0.42;
  const rm = plat.bore * 1.05 + 0.0025; // radio en la boca (cañón pesado)
  const rs = Math.max(recR * 0.9, rm + 0.0015);
  const flutes = id === 'm24' ? 0 : 6;
  const stock = st.stock.id;
  let railTop, railZ0, railZ1, forendTipZ, forendBottom, buttZ = 0.535;

  if (!semi) {
    // ---------- cañón
    add(barrelGeo(-0.03, muzzleZ, rs, rm, flutes), M.steel);
    add(lathe([[-0.024, recR + 0.0016], [-0.031, recR + 0.0016]]), M.steel); // tetón de retroceso

    // ---------- cajón de mecanismos (abierto en la ventana de expulsión)
    const shell = new THREE.MeshStandardMaterial().copy(M.steel);
    shell.side = THREE.DoubleSide;
    const tube = (z0, z1, t0 = 0, tl = Math.PI * 2) => {
      const geo = new THREE.CylinderGeometry(recR, recR, z1 - z0, 40, 1, true, t0, tl);
      geo.rotateX(Math.PI / 2);
      return add(geo, shell, 0, 0, (z0 + z1) / 2);
    };
    tube(-0.03, 0.05);
    tube(0.05, 0.13, Math.PI / 2 + 1.0, Math.PI * 2 - 1.55); // ventana a la derecha y arriba
    tube(0.13, 0.19);
    add(lathe([[0.19, recR * 0.55], [0.19, recR]]), M.steel);
    for (const z of [0.05, 0.13]) add(new THREE.RingGeometry(recR * 0.56, recR, 40), shell, 0, 0, z);
    // cerrojo: cuerpo pulido que se ve por la ventana, con sus estrías
    add(barrelGeo(0.19, -0.02, recR * 0.54, recR * 0.54, 0), M.bright);
    // cola del cerrojo
    add(lathe([[0.19, recR * 0.8], [0.196, recR * 0.84], [0.214, recR * 0.8], [0.228, recR * 0.6], [0.234, recR * 0.34], [0.234, 0]]), M.steel);
    // manija
    const hz = 0.176;
    rod([recR * 0.5, 0.002, hz], [recR + 0.012, -0.006, hz + 0.004], 0.0052, M.steel);
    rod([recR + 0.012, -0.006, hz + 0.004], [recR + 0.036, -0.03, hz + 0.014], 0.0046, M.steel);
    const kn = add(knurl(0.0092, 0.03, 16, 0.07), M.steel, recR + 0.043, -0.037, hz + 0.017);
    kn.quaternion.setFromUnitVectors(Y_AXIS, new THREE.Vector3(0.024, -0.024, 0.01).normalize());
    add(new THREE.SphereGeometry(0.0092, 14, 10), M.steel, recR + 0.053, -0.047, hz + 0.021);
    {
      const mk = new THREE.MeshStandardMaterial({ map: markTex(plat.cal), transparent: true, alphaTest: 0.35, metalness: 0.2, roughness: 0.6 });
      const pl = add(new THREE.PlaneGeometry(0.052, 0.0065), mk, -(recR + 0.0002), 0.0035, 0.02);
      pl.rotation.y = -Math.PI / 2;
    }
    // seguro y retén del cerrojo
    add(rbox(0.004, 0.012, 0.016, 0.0015, 0.001), M.steel, recR * 0.86, recR * 0.55, 0.2);
    add(rbox(0.004, 0.008, 0.018, 0.0015, 0.001), M.steel, -recR * 0.97, 0.002, 0.165);

    railTop = recR + 0.0072;
    railZ0 = -0.036; railZ1 = 0.192;

    // ---------- culata
    if (stock === 'chasis') {
      forendTipZ = -0.40; forendBottom = -0.046;
      const slots = [];
      for (let i = 0; i < 7; i++) slots.push(hole(-0.385 + i * 0.047, -0.031, -0.353 + i * 0.047, -0.023, 0.0035));
      side([[-0.40, -0.008, 0.004], [-0.03, -0.008, 0], [-0.03, -0.044, 0], [-0.39, -0.044, 0.008], [-0.40, -0.036, 0.004]], 0.05, M.stock, { bevel: 0.006, holes: slots });
      for (const [z, y, w] of [[-0.048, -0.017, 0.05], [-0.048, -0.037, 0.05], [-0.014, -0.03, 0.048], [0.186, -0.03, 0.048], [0.1, -0.02, 0.048], [0.25, -0.04, 0.03], [0.5, -0.004, 0.03], [0.5, -0.1, 0.03]]) {
        const b = add(new THREE.CylinderGeometry(0.0034, 0.0034, w + 0.0016, 6), M.steel, 0, y, z);
        b.rotation.z = Math.PI / 2;
      }
      // riel ARCA debajo del guardamanos
      add(rbox(0.038, 0.006, 0.3, 0.0015, 0.0012), M.alu, 0, -0.047, -0.24);
      // cuerpo central con brocal del cargador
      side([[-0.03, -0.008, 0], [0.205, -0.008, 0.003], [0.205, -0.056, 0.004], [0.125, -0.058, 0.002], [0.12, -0.068, 0.003], [0.03, -0.068, 0.003], [0.022, -0.05, 0.004], [-0.03, -0.046, 0]], 0.048, M.stock, { bevel: 0.004 });
      // empuñadura de polímero
      side([[0.198, -0.052, 0.003], [0.232, -0.052, 0.006], [0.27, -0.148, 0.008], [0.233, -0.158, 0.008], [0.214, -0.112, 0.01], [0.2, -0.082, 0.006]], 0.03, M.polymer, { bevel: 0.009 });
      // bisagra y culata esqueleto
      add(rbox(0.036, 0.05, 0.03, 0.004, 0.002), M.alu, 0, -0.03, 0.218);
      rod([0, 0.002, 0.218], [0, -0.062, 0.218], 0.0055, M.steel, 12);
      side([[0.232, -0.006, 0.004], [0.262, -0.006, 0.008], [0.276, -0.022, 0.008], [0.49, -0.022, 0.002], [0.49, 0.014, 0.004], [0.512, 0.014, 0.004], [0.512, -0.126, 0.006], [0.425, -0.126, 0.01], [0.31, -0.062, 0.012], [0.232, -0.062, 0.004]], 0.03, M.stock, {
        bevel: 0.004,
        holes: [poly([[0.318, -0.036], [0.484, -0.036], [0.484, -0.11], [0.436, -0.11]], 0.008, THREE.Path)],
      });
      // carrillera regulable sobre dos columnas, con sus ruedas
      add(sideExtrude(poly([[0.3, 0.004], [0.455, 0.004], [0.462, 0.016], [0.45, 0.028], [0.31, 0.028], [0.296, 0.016]], 0.007), 0.044, 0.009), M.polymer);
      for (const z of [0.335, 0.42]) {
        rod([0, -0.03, z], [0, 0.006, z], 0.0045, M.bright, 10);
        const w = add(knurl(0.009, 0.006, 14, 0.08), M.alu, 0.017, -0.012, z);
        w.rotation.z = Math.PI / 2;
      }
      // cantonera de goma regulable
      rod([0, -0.06, 0.508], [0, -0.06, 0.524], 0.006, M.steel, 10);
      side([[0.52, 0.02], [0.542, 0.016], [0.544, -0.124], [0.52, -0.128]], 0.036, M.rubber, { bevel: 0.007, r: 0.006 });
      buttZ = 0.544;
    } else if (stock === 'carbono') {
      forendTipZ = -0.34; forendBottom = -0.04;
      side([[-0.34, -0.011, 0.006], [0.218, -0.011, 0.006], [0.245, -0.016, 0.02], [0.3, 0.004, 0.03], [0.335, 0.027, 0.02], [0.5, 0.031, 0.012], [0.522, 0.016, 0.008],
        [0.522, -0.112, 0.008], [0.49, -0.117, 0.02], [0.36, -0.12, 0.04], [0.3, -0.142, 0.012], [0.25, -0.142, 0.012], [0.208, -0.07, 0.02], [0.19, -0.05, 0.012], [-0.02, -0.05, 0.02], [-0.34, -0.039, 0.01]],
      0.044, M.stock, { bevel: 0.011, holes: [poly([[0.258, -0.036], [0.3, -0.026], [0.336, -0.05], [0.318, -0.088], [0.28, -0.098], [0.262, -0.066]], 0.012, THREE.Path)] });
      side([[0.522, 0.018], [0.54, 0.014], [0.541, -0.11], [0.522, -0.114]], 0.04, M.rubber, { bevel: 0.008, r: 0.006 });
      buttZ = 0.541;
    } else {
      forendTipZ = -0.36; forendBottom = -0.047;
      // guardamanos y zona del mecanismo (más ancho)
      side([[-0.36, -0.011, 0.008], [0.2, -0.011, 0], [0.2, -0.058, 0], [-0.02, -0.058, 0.02], [-0.07, -0.052, 0.03], [-0.36, -0.045, 0.012]], 0.056, M.stock, { bevel: 0.012 });
      // garganta, empuñadura y culata con gancho (más angosta)
      side([[0.17, -0.011, 0], [0.216, -0.011, 0.006], [0.24, -0.017, 0.016], [0.288, -0.013, 0.014], [0.308, 0.023, 0.014], [0.5, 0.023, 0.012], [0.522, 0.012, 0.008],
        [0.524, -0.12, 0.008], [0.5, -0.124, 0.012], [0.432, -0.106, 0.022], [0.398, -0.073, 0.02], [0.33, -0.071, 0.02], [0.288, -0.086, 0.012], [0.277, -0.138, 0.012], [0.236, -0.14, 0.012], [0.206, -0.076, 0.016], [0.17, -0.058, 0]],
      0.048, M.stock, { bevel: 0.012 });
      side([[0.524, 0.014], [0.543, 0.01], [0.545, -0.118], [0.524, -0.122]], 0.044, M.rubber, { bevel: 0.008, r: 0.006 });
      buttZ = 0.545;
      // pernos de la correa
      for (const z of [-0.3, 0.47]) rod([0, z < 0 ? -0.046 : -0.115, z], [0, z < 0 ? -0.056 : -0.126, z], 0.003, M.steel, 8);
    }

    // ---------- guardamonte, cola del disparador y cargador
    const gy = stock === 'chasis' ? -0.056 : stock === 'carbono' ? -0.049 : -0.057;
    side([[0.118, gy + 0.004, 0.002], [0.208, gy + 0.004, 0.002], [0.208, gy - 0.036, 0.012], [0.118, gy - 0.036, 0.012]], 0.017, M.steel, { bevel: 0.002, holes: [poly([[0.124, gy - 0.001], [0.202, gy - 0.001], [0.202, gy - 0.031], [0.124, gy - 0.031]], 0.009, THREE.Path)] });
    side([[0.158, gy + 0.002, 0.001], [0.167, gy + 0.002, 0.001], [0.171, gy - 0.012, 0.004], [0.166, gy - 0.026, 0.002], [0.161, gy - 0.026, 0.002], [0.164, gy - 0.012, 0.004]], 0.0075, M.steel, { bevel: 0.0015 });
    if (id === 'm24') {
      add(rbox(0.022, 0.005, 0.105, 0.002, 0.0012), M.steel, 0, gy + 0.001, 0.06); // tapa del depósito
    } else {
      const mh = (plat.mag >= 10 ? 0.092 : 0.058) * (k > 1.2 ? 1.2 : 1), mw = 0.026 * k, ml = 0.078 * k;
      const m0 = 0.112 - ml;
      side([[m0 + 0.004, gy + 0.012, 0.002], [0.114, gy + 0.012, 0.002], [0.108, gy - mh, 0.004], [m0 - 0.002, gy - mh, 0.004]], mw, M.steel, { bevel: 0.0025 });
      side([[m0 - 0.004, gy - mh + 0.002, 0.002], [0.11, gy - mh + 0.002, 0.002], [0.109, gy - mh - 0.008, 0.004], [m0 - 0.005, gy - mh - 0.008, 0.004]], mw + 0.004, M.polymer, { bevel: 0.002 });
      add(rbox(0.008, 0.016, 0.005, 0.0015, 0.001), M.steel, 0, gy - 0.014, 0.117); // retén del cargador
    }
  } else {
    // ---------- antimaterial semiautomático: caja de chapa estampada, cañón que retrocede
    const top = 0.026, bot = -0.04;
    forendTipZ = -0.33; forendBottom = bot;
    const vents = [];
    for (let i = 0; i < 6; i++) vents.push(hole(-0.31 + i * 0.043, -0.012, -0.283 + i * 0.043, 0.004, 0.006));
    side([[-0.33, top, 0.006], [0.4, top, 0.006], [0.4, bot, 0.006], [-0.33, bot, 0.006]], 0.058, M.steel, { bevel: 0.006, holes: vents });
    // nervaduras de la chapa
    for (const y of [0.014, -0.028]) for (const s of [-1, 1]) add(rbox(0.003, 0.006, 0.36, 0.001, 0.001), M.steel, s * 0.0292, y, 0.2);
    // ventana de expulsión y manija de carga
    add(rbox(0.002, 0.03, 0.12, 0.004, 0.0006), M.hole, 0.0288, -0.004, 0.09);
    rod([0.028, 0.004, 0.02], [0.056, 0.004, 0.02], 0.006, M.steel);
    add(knurl(0.008, 0.02, 14, 0.07), M.steel, 0.066, 0.004, 0.02).rotation.z = Math.PI / 2;
    // cañón con estrías
    add(barrelGeo(-0.02, muzzleZ, 0.021, rm + 0.003, 8), M.steel);
    add(lathe([[-0.325, 0.024], [-0.345, 0.024], [-0.345, 0.0205]]), M.steel);
    // caja inferior, empuñadura, guardamonte
    side([[0.0, bot + 0.004, 0], [0.37, bot + 0.004, 0], [0.37, -0.066, 0.006], [0.26, -0.07, 0.004], [0.0, -0.07, 0.006]], 0.046, M.steel, { bevel: 0.004 });
    side([[0.262, -0.066, 0.003], [0.298, -0.066, 0.006], [0.33, -0.16, 0.008], [0.292, -0.168, 0.008], [0.275, -0.12, 0.01], [0.262, -0.09, 0.006]], 0.032, M.polymer, { bevel: 0.009 });
    side([[0.176, -0.066, 0.002], [0.268, -0.066, 0.002], [0.268, -0.104, 0.012], [0.176, -0.104, 0.012]], 0.017, M.steel, { bevel: 0.002, holes: [poly([[0.182, -0.071], [0.262, -0.071], [0.262, -0.099], [0.182, -0.099]], 0.009, THREE.Path)] });
    side([[0.222, -0.068, 0.001], [0.231, -0.068, 0.001], [0.235, -0.08, 0.004], [0.23, -0.094, 0.002], [0.225, -0.094, 0.002], [0.228, -0.08, 0.004]], 0.0075, M.steel, { bevel: 0.0015 });
    // cargador de diez tiros
    side([[0.03, -0.062, 0.002], [0.168, -0.062, 0.002], [0.16, -0.19, 0.006], [0.02, -0.19, 0.006]], 0.04, M.steel, { bevel: 0.003 });
    for (const y of [-0.1, -0.13, -0.16]) for (const s of [-1, 1]) add(rbox(0.002, 0.004, 0.11, 0.001, 0.0008), M.steel, s * 0.0205, y, 0.094);
    // cantonera, carrillera y empuñadura trasera
    side([[0.4, top - 0.002], [0.428, top - 0.006], [0.43, -0.07], [0.4, -0.074]], 0.05, M.rubber, { bevel: 0.008, r: 0.006 });
    side([[0.345, -0.066, 0.004], [0.385, -0.066, 0.004], [0.38, -0.115, 0.01], [0.352, -0.115, 0.01]], 0.03, M.polymer, { bevel: 0.008 });
    buttZ = 0.43;
    railTop = top + 0.0072;
    railZ0 = -0.3; railZ1 = 0.38;
  }

  // ---------- riel Picatinny (perfil almenado)
  {
    const s = new THREE.Shape(), pitch = 0.01, y0 = railTop - 0.0072, y1 = railTop - 0.003;
    s.moveTo(railZ0, y0);
    const n = Math.floor((railZ1 - railZ0) / pitch);
    for (let i = 0; i < n; i++) {
      const z = railZ0 + i * pitch;
      s.lineTo(z, railTop); s.lineTo(z + 0.0048, railTop); s.lineTo(z + 0.0048, y1); s.lineTo(z + pitch, y1);
    }
    s.lineTo(railZ0 + n * pitch, y0);
    s.closePath();
    add(sideExtrude(s, 0.0212, 0.0012, 2), M.steel);
  }

  // ---------- mira telescópica
  {
    const sc = st.scope;
    const objR = sc.obj + 0.0035;
    const L = sc.obj >= 0.028 ? 0.4 : sc.obj >= 0.025 ? 0.375 : 0.35;
    const E = 0.268, zf = E - L;
    // la mira sube lo justo para que la campana no toque el cañón (o el riel, en el semiautomático)
    const under = semi ? railTop : lerp(rs, rm, 0.25);
    const y = Math.max(st.sightH, objR + under + 0.0015);
    const sg = new THREE.Group();
    sg.position.y = y;
    g.add(sg);
    const tr = 0.017; // tubo de 34 mm
    const bellS = L > 0.36 ? 0.072 : 0.055, bellT = 0.045;
    const body = lathe([
      [E - 0.004, 0.0195], [E - 0.004, 0.0222], [E - 0.016, 0.0222], [E - 0.016, 0.0214], [E - 0.058, 0.0214], [E - 0.066, 0.0204],
      [E - 0.09, 0.0204], [E - 0.094, 0.019], [E - 0.106, tr],
      [zf + bellS + bellT, tr], [zf + bellS, objR], [zf + 0.005, objR], [zf + 0.005, objR + 0.0012], [zf, objR + 0.0012], [zf, objR - 0.0022], [zf + 0.012, objR - 0.0022],
    ], 44);
    add(body, M.alu, 0, 0, 0, sg);
    // ocular de goma, anillo de aumentos moleteado con su palanca
    add(lathe([[E, 0.0196], [E, 0.0232], [E - 0.004, 0.0236], [E - 0.014, 0.0232], [E - 0.014, 0.0222]], 40), M.rubber, 0, 0, 0, sg);
    const magRing = add(knurl(0.0214, 0.02, 30, 0.035), M.alu, 0, 0, E - 0.078, sg);
    magRing.rotation.x = Math.PI / 2;
    add(rbox(0.006, 0.012, 0.008, 0.002, 0.001), M.alu, -0.012, 0.022, E - 0.078, sg).rotation.z = 0.5;
    // lentes con tratamiento
    add(new THREE.CircleGeometry(0.0196, 36), M.lensEye, 0, 0, E - 0.005, sg);
    const obj = add(new THREE.CircleGeometry(objR - 0.0022, 40), M.lensObj, 0, 0, zf + 0.011, sg);
    obj.rotation.y = Math.PI;
    if (st.kf.id === 'si') {
      add(lathe([[zf + 0.004, objR + 0.0012], [zf + 0.004, objR + 0.003], [zf - 0.026, objR + 0.003], [zf - 0.026, objR + 0.0005], [zf - 0.022, objR + 0.0005]], 44), M.alu, 0, 0, 0, sg);
      const hm = new THREE.MeshBasicMaterial({ map: honeyTex(), transparent: true, alphaTest: 0.5, side: THREE.DoubleSide });
      add(new THREE.CircleGeometry(objR + 0.0006, 40), hm, 0, 0, zf - 0.02, sg);
    }
    // cuerpo de las torretas
    const zs = 0.078;
    add(rbox(0.04, 0.04, 0.044, 0.01, 0.003), M.alu, 0, 0, zs, sg);
    const turret = (r, h, ticks, parent) => {
      const t = new THREE.Group();
      const marks = new THREE.MeshStandardMaterial({ map: turretTex(ticks), metalness: 0.4, roughness: 0.55, envMapIntensity: 0.6 });
      add(new THREE.CylinderGeometry(r * 0.94, r * 0.94, 0.005, 36), M.alu, 0, 0.0025, 0, t);
      add(new THREE.CylinderGeometry(r, r, h * 0.36, 48), [marks, M.alu, M.alu], 0, 0.005 + h * 0.18, 0, t);
      add(knurl(r * 1.05, h * 0.56, 26, 0.05), M.alu, 0, 0.005 + h * 0.36 + h * 0.28, 0, t);
      add(new THREE.CylinderGeometry(r * 0.9, r * 1.0, 0.0025, 36), M.alu, 0, 0.005 + h * 0.92 + 0.0012, 0, t);
      add(new THREE.CylinderGeometry(0.004, 0.004, 0.0012, 12), M.steel, 0, 0.005 + h * 0.92 + 0.003, 0, t);
      parent.add(t);
      return t;
    };
    turret(0.0178, 0.024, 100, sg).position.set(0, 0.02, zs); // elevación
    const tw = turret(0.0165, 0.02, 60, sg); // deriva, a la derecha
    tw.position.set(0.02, 0, zs); tw.rotation.z = -Math.PI / 2;
    const tp = turret(0.0185, 0.017, 40, sg); // paralaje, a la izquierda
    tp.position.set(-0.02, 0, zs); tp.rotation.z = Math.PI / 2;
    add(knurl(0.0115, 0.009, 16, 0.06), M.alu, -0.047, 0, zs, sg).rotation.z = Math.PI / 2; // iluminación

    // anillas: banda, base que muerde el riel, tuerca y tornillos
    const ringZ = semi ? [0.15, 0.008] : [0.146, 0.006];
    for (const z of ringZ) {
      add(lathe([[z + 0.0095, tr + 0.0002], [z + 0.0095, tr + 0.005], [z - 0.0095, tr + 0.005], [z - 0.0095, tr + 0.0002]], 36), M.alu, 0, y);
      const h = y - tr - (railTop - 0.006);
      add(rbox(0.027, Math.max(0.006, h), 0.019, 0.003, 0.0015), M.alu, 0, railTop - 0.006 + Math.max(0.006, h) / 2, z);
      add(rbox(0.056, 0.007, 0.019, 0.002, 0.0012), M.alu, 0, y, z);
      for (const s of [-1, 1]) for (const dz of [-0.005, 0.005]) add(new THREE.CylinderGeometry(0.0021, 0.0021, 0.0085, 8), M.steel, s * 0.0235, y, z + dz);
      const nut = add(new THREE.CylinderGeometry(0.0062, 0.0062, 0.007, 6), M.steel, -0.0165, railTop - 0.003, z);
      nut.rotation.z = Math.PI / 2;
    }
  }

  // ---------- boca
  {
    const big = k > 1.2;
    if (st.muzzle.id === 'freno') {
      const Lb = big ? 0.115 : 0.062, W = (big ? 0.062 : 0.036), H = rm * 2 + 0.008, t = 0.0045;
      const z0 = muzzleZ + 0.012;
      add(lathe([[z0 + 0.012, rm + 0.0005], [z0 + 0.012, rm + 0.004], [z0 - 0.006, rm + 0.004]], 24), M.steel);
      for (const s of [-1, 1]) add(rbox(big ? 0.03 : 0.022, t, Lb, 0.002, 0.0012), M.steel, 0, s * (H / 2 - t / 2), z0 - Lb / 2);
      const n = big ? 2 : 3;
      for (let i = 0; i <= n; i++) {
        const z = z0 - 0.006 - (i / n) * (Lb - 0.012);
        if (big && i > 0) {
          for (const s of [-1, 1]) {
            const w = add(rbox(W / 2, H, t, 0.002, 0.0012), M.steel, s * (W / 4 - 0.002), 0, z + 0.008);
            w.rotation.y = s * 0.5;
          }
        } else add(rbox(i === 0 ? W * 0.7 : W, H, t, 0.002, 0.0012), M.steel, 0, 0, z);
      }
      add(new THREE.CircleGeometry(boreR * 1.2, 16), M.hole, 0, 0, z0 - Lb - 0.0003).rotation.y = Math.PI;
    } else if (st.muzzle.id === 'supresor') {
      const sr = big ? 0.031 : 0.0235, sl = big ? 0.3 : 0.21;
      const z0 = muzzleZ + 0.035, z1 = z0 - sl;
      // tapas de metal y cuerpo forrado en tela, con dos correas
      add(lathe([[z0 + 0.012, rm + 0.001], [z0 + 0.012, sr * 0.72], [z0, sr * 0.78], [z0 - 0.004, sr - 0.001], [z0 - 0.012, sr - 0.001]], 36), M.steel);
      add(lathe([[z0 - 0.012, sr + 0.0016], [z1 + 0.012, sr + 0.0016]], 36), M.cloth);
      for (const f of [0.22, 0.78]) add(lathe([[lerp(z0, z1, f) + 0.006, sr + 0.0026], [lerp(z0, z1, f) - 0.006, sr + 0.0026]], 36), M.polymer);
      add(lathe([[z1 + 0.012, sr - 0.001], [z1 + 0.003, sr - 0.001], [z1, sr - 0.004], [z1, boreR * 1.5], [z1 + 0.02, boreR * 1.5]], 36), M.steel);
      add(new THREE.CircleGeometry(boreR * 1.5, 16), M.hole, 0, 0, z1 + 0.018).rotation.y = Math.PI;
    } else {
      // boca desnuda: protector de rosca moleteado y corona
      const pr = add(knurl(rm + 0.0014, 0.014, 22, 0.04), M.steel, 0, 0, muzzleZ + 0.008);
      pr.rotation.x = Math.PI / 2;
      add(lathe([[muzzleZ + 0.001, rm + 0.0014], [muzzleZ, rm], [muzzleZ, boreR], [muzzleZ + 0.02, boreR]], 24), M.steel);
      add(new THREE.CircleGeometry(boreR, 16), M.hole, 0, 0, muzzleZ + 0.018).rotation.y = Math.PI;
    }
  }

  // ---------- bípode
  if (st.bipod.id !== 'mochila') {
    const bz = forendTipZ + 0.05, by = forendBottom - 0.004;
    const pivot = st.bipod.id === 'pivote';
    add(rbox(0.04, pivot ? 0.02 : 0.014, 0.045, 0.004, 0.002), M.alu, 0, by - (pivot ? 0.008 : 0.005), bz);
    if (pivot) {
      rod([0.02, by - 0.01, bz], [0.05, by - 0.022, bz + 0.012], 0.003, M.steel, 8);
      add(new THREE.SphereGeometry(0.006, 10, 8), M.polymer, 0.05, by - 0.022, bz + 0.012);
    }
    const top = by - (pivot ? 0.018 : 0.012);
    for (const s of [-1, 1]) {
      const a = [s * 0.02, top, bz], b = [s * 0.098, top - 0.215, bz - 0.03];
      const mid = a.map((v, i) => lerp(v, b[i], 0.58));
      rod(a, mid, 0.0078, M.alu, 14);
      rod(mid, b, 0.0058, M.steel, 12);
      rod(mid.map((v, i) => lerp(a[i], v, 0.92)), mid, 0.0092, M.alu, 14);
      rod(b.map((v, i) => lerp(mid[i], v, 0.9)), b.map((v, i) => lerp(mid[i], v, 1.06)), 0.0095, M.rubber, 14);
      // resorte
      rod([s * 0.03, top - 0.004, bz + 0.008], [s * 0.066, top - 0.11, bz - 0.006], 0.0022, M.steel, 6);
    }
    rod([-0.022, top, bz], [0.022, top, bz], 0.005, M.steel, 10);
    if (pivot) {
      // bolsa trasera de apoyo
      add(rbox(0.085, 0.06, 0.11, 0.022, 0.012), M.cloth, 0, -0.158, buttZ - 0.09);
    }
  }

  g.traverse((o) => { if (o.isMesh) { o.castShadow = false; o.receiveShadow = false; } });
  return g;
}

// Luz de estudio para ver el rifle en la armería: sin esto el metal se ve negro.
export function studioEnvironment(renderer) {
  const pm = new THREE.PMREMGenerator(renderer);
  const s = new THREE.Scene();
  const geo = new THREE.SphereGeometry(10, 32, 16);
  const col = [], p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const t = p.getY(i) / 10;
    const v = t > 0 ? lerp(0.32, 1.25, Math.pow(t, 0.7)) : lerp(0.32, 0.06, Math.pow(-t, 0.5));
    col.push(v, v * 0.98, v * 0.95);
  }
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  s.add(new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })));
  const panel = (w, h, x, y, z, v) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(v, v, v * 0.96), side: THREE.DoubleSide }));
    m.position.set(x, y, z);
    m.lookAt(0, 0, 0);
    s.add(m);
  };
  panel(6, 3, 3, 6, 4, 9);
  panel(8, 1.2, -6, 2, -3, 5);
  panel(3, 6, -5, 3, 6, 2.5);
  const tex = pm.fromScene(s, 0.02).texture;
  pm.dispose();
  return tex;
}
