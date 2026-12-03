import { HALF, MAP, N, CELL } from './world.js';
import { clamp, lerp } from './noise.js';

const S = 800; // píxeles del mapa base

export class NestMap {
  constructor(canvas, g) {
    this.cv = canvas;
    this.g = g;
    this.w = g.world;
    this.sel = null;
    this.base = this._renderBase();
  }

  toPx(x, z) { return [((x + HALF) / MAP) * S, ((z + HALF) / MAP) * S]; }
  toWorld(px, py) { return [(px / S) * MAP - HALF, (py / S) * MAP - HALF]; }

  _renderBase() {
    const w = this.w;
    const c = document.createElement('canvas');
    c.width = c.height = S;
    const x = c.getContext('2d');
    const img = x.createImageData(S, S);
    const hs = new Float32Array(S * S);
    const col = w.meshes.terrain.geometry.attributes.color.array;
    const W1 = N + 1;
    const lx = -0.6, ly = 0.65, lz = -0.45;
    const step = MAP / S;
    for (let j = 0; j < S; j++) {
      for (let i = 0; i < S; i++) {
        const wx = (i + 0.5) * step - HALF, wz = (j + 0.5) * step - HALF;
        const h = w.terrainH(wx, wz);
        hs[j * S + i] = h;
        const gx = (w.terrainH(wx + step, wz) - w.terrainH(wx - step, wz)) / (2 * step);
        const gz = (w.terrainH(wx, wz + step) - w.terrainH(wx, wz - step)) / (2 * step);
        const nl = Math.hypot(gx, 1, gz);
        const shade = clamp((-gx * lx + ly - gz * lz) / nl, 0, 1);
        const ix = clamp(Math.round((wx + HALF) / CELL), 0, N), iz = clamp(Math.round((wz + HALF) / CELL), 0, N);
        const k = (iz * W1 + ix) * 3;
        let r = Math.pow(col[k], 1 / 2.2), gg = Math.pow(col[k + 1], 1 / 2.2), b = Math.pow(col[k + 2], 1 / 2.2);
        if (h < w.waterLevel) { r = 0.27; gg = 0.4; b = 0.42; }
        const f = 0.55 + shade * 0.65;
        const p = (j * S + i) * 4;
        img.data[p] = clamp(r * f * 255, 0, 255);
        img.data[p + 1] = clamp(gg * f * 255, 0, 255);
        img.data[p + 2] = clamp(b * f * 255, 0, 255);
        img.data[p + 3] = 255;
      }
    }
    // curvas de nivel
    const stepH = this.g.biome.id === 'urbano' ? 2 : 5;
    for (let j = 0; j < S - 1; j++) {
      for (let i = 0; i < S - 1; i++) {
        const a = Math.floor(hs[j * S + i] / stepH);
        const b = Math.floor(hs[j * S + i + 1] / stepH), c2 = Math.floor(hs[(j + 1) * S + i] / stepH);
        if (a !== b || a !== c2) {
          const idx = Math.max(a, b, c2);
          const major = idx % 5 === 0;
          const p = (j * S + i) * 4;
          const k = major ? 0.55 : 0.78;
          img.data[p] *= k; img.data[p + 1] *= k * 0.97; img.data[p + 2] *= k * 0.9;
        }
      }
    }
    x.putImageData(img, 0, 0);
    // objetos
    const sc = S / MAP;
    for (const o of w.colliders) {
      if (o.dead) continue;
      if (o.building) {
        const ht = o.y1 - o.y0;
        const v = Math.round(lerp(150, 215, clamp(ht / 45, 0, 1)));
        x.fillStyle = `rgb(${v},${v - 3},${v - 8})`;
        x.fillRect((o.x0 + HALF) * sc, (o.z0 + HALF) * sc, (o.x1 - o.x0) * sc, (o.z1 - o.z0) * sc);
        x.strokeStyle = 'rgba(40,38,34,0.85)';
        x.lineWidth = 1;
        x.strokeRect((o.x0 + HALF) * sc, (o.z0 + HALF) * sc, (o.x1 - o.x0) * sc, (o.z1 - o.z0) * sc);
        // sombra hacia el sudeste para leer la altura
        x.fillStyle = 'rgba(0,0,0,0.18)';
        const sh = Math.min(10, ht * 0.12);
        x.fillRect((o.x1 + HALF) * sc, (o.z0 + HALF) * sc + sh, sh, (o.z1 - o.z0) * sc);
        continue;
      }
      if (o.kind === 'box' && !o.low && o.y1 - o.y0 < 4) {
        x.fillStyle = 'rgba(120,92,62,0.9)';
        x.fillRect((o.x0 + HALF) * sc, (o.z0 + HALF) * sc, Math.max(1, (o.x1 - o.x0) * sc), Math.max(1, (o.z1 - o.z0) * sc));
        continue;
      }
      if (o.kind !== 'sphere') continue;
      const [px, py] = [(o.x + HALF) * sc, (o.z + HALF) * sc];
      if (!o.solid && !o.low) {
        x.fillStyle = 'rgba(28,48,20,0.42)';
        x.beginPath(); x.arc(px, py, Math.max(1.2, o.r * sc), 0, 6.283); x.fill();
      } else if (!o.solid && o.r > 0.7) {
        x.fillStyle = 'rgba(40,58,26,0.35)';
        x.fillRect(px - 0.6, py - 0.6, 1.3, 1.3);
      } else if (o.solid && o.r > 0.5) {
        x.fillStyle = 'rgba(62,56,50,0.75)';
        x.beginPath(); x.arc(px, py, Math.max(1.3, o.r * sc), 0, 6.283); x.fill();
      }
    }
    for (const d of w.mapDots) {
      if (d.t !== 'flag') continue;
      const [px, py] = [(d.x + HALF) * sc, (d.z + HALF) * sc];
      x.fillStyle = '#e0752e';
      x.beginPath(); x.moveTo(px, py - 6); x.lineTo(px + 6, py - 4); x.lineTo(px, py - 2); x.fill();
      x.fillStyle = '#2a2622';
      x.fillRect(px - 0.5, py - 6, 1, 7);
    }
    return c;
  }

  inZone(x, z) {
    const zn = this.w.area;
    return x >= zn.x0 && x <= zn.x1 && z >= zn.z0 && z <= zn.z1;
  }

  // Franja de distancias donde puede haber tiradores (depende de tu rifle).
  band() { return this.g.rangeBand(); }

  // Sortea un nido: prueba puntos al azar del mapa y se queda con uno de los que tienen mejor vista.
  // Nadie elige: así, cuando haya varios jugadores, no pueden ponerse pegados.
  pickRandom(rand = Math.random) {
    const w = this.w, A = w.area, m = 120, cands = [];
    const roofs = w.buildings.filter((b) => {
      const cx = (b.x0 + b.x1) / 2, cz = (b.z0 + b.z1) / 2;
      return b.y1 - b.y0 > 9 && cx > A.x0 + m && cx < A.x1 - m && cz > A.z0 + m && cz < A.z1 - m;
    });
    for (let i = 0; i < 90 && cands.length < 24; i++) {
      let x, z;
      if (roofs.length) {
        const b = roofs[Math.floor(rand() * roofs.length)];
        x = lerp(b.x0, b.x1, rand()); z = lerp(b.z0, b.z1, rand());
      } else {
        x = lerp(A.x0 + m, A.x1 - m, rand()); z = lerp(A.z0 + m, A.z1 - m, rand());
      }
      const s = this.evaluate(x, z);
      if (s.ok && s.viewPct > 0) cands.push(s);
    }
    if (!cands.length) return null;
    cands.sort((a, b) => b.viewPct - a.viewPct);
    const top = cands.slice(0, Math.max(1, Math.ceil(cands.length / 3)));
    return top[Math.floor(rand() * top.length)];
  }

  evaluate(x0, z0) {
    const w = this.w;
    if (!this.inZone(x0, z0)) return { ok: false, x: x0, z: z0, reason: 'Ese punto queda fuera del área de juego.' };
    const sn = w.snapNest(x0, z0); // en una azotea: el pretil más cercano
    const x = sn.x, z = sn.z;
    const roof = w.roofAt(x, z);
    const gnd = w.groundH(x, z);
    if (!roof && w.terrainH(x, z) < w.waterLevel + 0.4) return { ok: false, x, z, reason: 'Ahí hay agua.' };
    if (!roof && w.slope(x, z) > 0.7) return { ok: false, x, z, reason: 'Demasiado empinado para acostarse.' };
    if (this._solidAt(x, gnd + 0.25, z)) return { ok: false, x, z, reason: 'Ahí hay una roca, un tronco o una pared.' };
    const eye = [x, gnd + 0.32, z];
    const [rMin, rMax] = this.band();
    const targets = w.viewTargetsAround(x, z, rMin, rMax, 4, 16);
    const pts = [];
    let vis = 0;
    for (const p of targets) {
      const T = w.los(eye, p, { step: 5, ignoreNear: [x, z] });
      const ok = T > 0.25;
      if (ok) vis++;
      pts.push([p[0], p[2], ok]);
    }
    const cover = w.coverAt(x, z);
    // silueta: en cuántas direcciones hay terreno (o algo) más alto detrás tuyo
    let backed = 0;
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      let higher = false;
      for (let d = 30; d <= 330 && !higher; d += 60) higher = w.groundH(x + Math.sin(a) * d, z - Math.cos(a) * d) > gnd + 1;
      if (higher) backed++;
    }
    const skyline = backed < 6;
    let around = 0;
    for (const p of pts) around += w.groundH(p[0], p[1]);
    around = pts.length ? around / pts.length : gnd;
    return { ok: true, x, z, gnd, roof: !!roof, snapped: sn.snapped, cover, viewPct: pts.length ? vis / Math.max(pts.length, 38) : 0, pts, skyline, elevAdv: gnd - around, rMin, rMax };
  }

  _solidAt(x, y, z) {
    const cell = this.w._cell(x, z);
    if (!cell) return false;
    for (const c of cell) {
      if (!c.solid || c.dead || c.building) continue;
      if (c.kind === 'sphere' && Math.hypot(x - c.x, y - c.y, z - c.z) < c.r + 0.3) return true;
      if (c.kind === 'cyl' && Math.hypot(x - c.x, z - c.z) < c.r + 0.4 && y > c.y0 && y < c.y1) return true;
      if (c.kind === 'box' && x > c.x0 - 0.3 && x < c.x1 + 0.3 && z > c.z0 - 0.3 && z < c.z1 + 0.3 && y > c.y0 && y < c.y1) return true;
    }
    return false;
  }

  draw() {
    const cv = this.cv;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const size = Math.round(cv.clientWidth * dpr);
    if (cv.width !== size) { cv.width = size; cv.height = size; }
    const x = cv.getContext('2d');
    const k = size / S;
    x.setTransform(k, 0, 0, k, 0, 0);
    x.drawImage(this.base, 0, 0);
    const w = this.w;
    // área de juego
    const [p0x, p0y] = this.toPx(w.area.x0, w.area.z0), [p1x, p1y] = this.toPx(w.area.x1, w.area.z1);
    x.strokeStyle = 'rgba(232,170,72,0.9)';
    x.setLineDash([8, 6]);
    x.lineWidth = 1.5;
    x.strokeRect(p0x, p0y, p1x - p0x, p1y - p0y);
    x.setLineDash([]);
    x.font = '600 13px "Barlow Condensed", "Arial Narrow", sans-serif';
    const msg = 'TU NIDO SALE POR SORTEO · LOS TIRADORES ESTÁN EN LA FRANJA ROJA';
    x.fillStyle = 'rgba(25,22,18,0.75)';
    x.fillRect(p0x + 6, p0y + 6, x.measureText(msg).width + 12, 20);
    x.fillStyle = '#f3cf8e';
    x.fillText(msg, p0x + 12, p0y + 21);

    // norte, escala, sol y viento
    x.fillStyle = 'rgba(25,22,18,0.78)';
    x.fillRect(S - 132, 10, 122, 112);
    x.fillStyle = '#efe6d2';
    x.font = '600 12px "Barlow Condensed", sans-serif';
    x.fillText('N', S - 116, 30);
    x.beginPath(); x.moveTo(S - 112, 36); x.lineTo(S - 107, 50); x.lineTo(S - 117, 50); x.fill();
    const g = this.g;
    const sunAz = Math.atan2(g.sunDir.x, -g.sunDir.z);
    this._arrow(x, S - 62, 46, sunAz, '#f2c65b', 'SOL');
    const wAz = g.wind.toRad;
    this._arrow(x, S - 62, 92, wAz, '#9cc4dd', `VIENTO ~${g.wind.base.toFixed(0)} m/s`);
    // escala 500 m
    const px500 = (500 / MAP) * S;
    x.fillStyle = 'rgba(25,22,18,0.78)';
    x.fillRect(10, S - 34, px500 + 20, 24);
    x.fillStyle = '#efe6d2';
    x.fillRect(20, S - 18, px500, 3);
    x.fillText('500 m', 22 + px500 / 2 - 14, S - 21);

    const s = this.sel;
    if (s) {
      const [sx, sy] = this.toPx(s.x, s.z);
      if (s.ok) {
        for (const [px, pz, ok] of s.pts) {
          const [qx, qy] = this.toPx(px, pz);
          x.fillStyle = ok ? 'rgba(150,215,110,0.95)' : 'rgba(40,30,28,0.55)';
          x.beginPath(); x.arc(qx, qy, ok ? 3.2 : 2.2, 0, 6.283); x.fill();
        }
        // franja donde pueden estar los tiradores: alrededor tuyo, a distancia de tiro
        const k0 = (s.rMin / MAP) * S, k1 = (s.rMax / MAP) * S;
        x.save();
        x.beginPath(); x.rect(...this.toPx(w.area.x0, w.area.z0), ((w.area.x1 - w.area.x0) / MAP) * S, ((w.area.z1 - w.area.z0) / MAP) * S); x.clip();
        x.fillStyle = 'rgba(200,70,45,0.10)';
        x.beginPath(); x.arc(sx, sy, k1, 0, 6.283); x.arc(sx, sy, k0, 0, 6.283, true); x.fill();
        x.strokeStyle = 'rgba(220,90,60,0.8)';
        x.setLineDash([6, 5]);
        x.lineWidth = 1.2;
        x.beginPath(); x.arc(sx, sy, k1, 0, 6.283); x.stroke();
        x.beginPath(); x.arc(sx, sy, k0, 0, 6.283); x.stroke();
        x.setLineDash([]);
        x.restore();
      }
      x.strokeStyle = s.ok ? '#f3cf8e' : '#e86a50';
      x.lineWidth = 2;
      x.beginPath(); x.arc(sx, sy, 9, 0, 6.283); x.stroke();
      x.beginPath(); x.moveTo(sx - 15, sy); x.lineTo(sx - 5, sy); x.moveTo(sx + 5, sy); x.lineTo(sx + 15, sy);
      x.moveTo(sx, sy - 15); x.lineTo(sx, sy - 5); x.moveTo(sx, sy + 5); x.lineTo(sx, sy + 15); x.stroke();
    }
  }

  _arrow(x, cx, cy, az, color, label) {
    x.save();
    x.translate(cx, cy);
    x.rotate(az);
    x.strokeStyle = color;
    x.fillStyle = color;
    x.lineWidth = 2;
    x.beginPath(); x.moveTo(0, 12); x.lineTo(0, -10); x.stroke();
    x.beginPath(); x.moveTo(0, -14); x.lineTo(5, -6); x.lineTo(-5, -6); x.fill();
    x.restore();
    x.fillStyle = color;
    x.font = '600 11px "Barlow Condensed", sans-serif';
    x.textAlign = 'center';
    x.fillText(label, cx, cy + 24);
    x.textAlign = 'left';
  }
}
