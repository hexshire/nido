import { HALF, MAP, N, CELL } from './world.js';
import { clamp, lerp } from './noise.js';

const S = 800; // píxeles del mapa base

export class NestMap {
  constructor(canvas, g) {
    this.cv = canvas;
    this.g = g;
    this.w = g.world;
    this.sel = null;
    this.hover = null;
    this.base = this._renderBase();
    this._bind();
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

  _bind() {
    const cv = this.cv;
    const pos = (e) => {
      const r = cv.getBoundingClientRect();
      return [((e.clientX - r.left) / r.width) * S, ((e.clientY - r.top) / r.height) * S];
    };
    cv.addEventListener('mousemove', (e) => {
      const [px, py] = pos(e);
      this.hover = this.toWorld(px, py);
      this.draw();
    });
    cv.addEventListener('mouseleave', () => { this.hover = null; this.draw(); });
    cv.addEventListener('click', (e) => {
      const [px, py] = pos(e);
      const [x, z] = this.toWorld(px, py);
      this.sel = this.evaluate(x, z);
      this.draw();
      this.onSelect?.(this.sel);
    });
  }

  inZone(x, z) {
    const zn = this.w.playerZone;
    return x >= zn.x0 && x <= zn.x1 && z >= zn.z0 && z <= zn.z1;
  }

  evaluate(x, z) {
    const w = this.w;
    if (!this.inZone(x, z)) return { ok: false, x, z, reason: 'Elegí un punto dentro de tu zona (el recuadro de abajo).' };
    const roof = w.roofAt(x, z);
    const gnd = w.groundH(x, z);
    if (!roof && w.terrainH(x, z) < w.waterLevel + 0.4) return { ok: false, x, z, reason: 'Ahí hay agua.' };
    if (!roof && w.slope(x, z) > 0.7) return { ok: false, x, z, reason: 'Demasiado empinado para acostarse.' };
    if (this._solidAt(x, gnd + 0.25, z)) return { ok: false, x, z, reason: 'Ahí hay una roca, un tronco o una pared.' };
    const eye = [x, gnd + 0.32, z];
    const zn = w.enemyZone;
    const pts = [];
    let vis = 0;
    for (let j = 0; j < 6; j++) {
      for (let i = 0; i < 13; i++) {
        const px = lerp(zn.x0 + 40, zn.x1 - 40, i / 12), pz = lerp(zn.z0 + 40, zn.z1 - 40, j / 5);
        const p = [px, w.groundH(px, pz) + 0.5, pz];
        const T = w.los(eye, p, { step: 5 });
        const ok = T > 0.25;
        if (ok) vis++;
        pts.push([px, pz, ok]);
      }
    }
    const cover = w.coverAt(x, z);
    let behindHigher = 0;
    for (let d = 30; d <= 330; d += 60) {
      for (const dx of [-25, 0, 25]) if (w.groundH(x + dx, z + d) > gnd + 1) behindHigher++;
    }
    const skyline = behindHigher < 3;
    let enemyMean = 0, n = 0;
    for (const p of pts) { enemyMean += w.groundH(p[0], p[1]); n++; }
    enemyMean /= n;
    return { ok: true, x, z, gnd, roof: !!roof, cover, viewPct: vis / pts.length, pts, skyline, elevAdv: gnd - enemyMean, nearest: Math.abs(z - zn.z1) };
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
    // zona enemiga
    const [e0x, e0y] = this.toPx(w.enemyZone.x0, w.enemyZone.z0), [e1x, e1y] = this.toPx(w.enemyZone.x1, w.enemyZone.z1);
    x.save();
    x.beginPath(); x.rect(e0x, e0y, e1x - e0x, e1y - e0y); x.clip();
    x.strokeStyle = 'rgba(190,60,40,0.22)';
    x.lineWidth = 1.2;
    for (let t = -S; t < S * 2; t += 14) { x.beginPath(); x.moveTo(t, e0y); x.lineTo(t + (e1y - e0y), e1y); x.stroke(); }
    x.restore();
    x.strokeStyle = 'rgba(200,70,45,0.9)';
    x.setLineDash([8, 6]);
    x.lineWidth = 1.5;
    x.strokeRect(e0x, e0y, e1x - e0x, e1y - e0y);
    const [p0x, p0y] = this.toPx(w.playerZone.x0, w.playerZone.z0), [p1x, p1y] = this.toPx(w.playerZone.x1, w.playerZone.z1);
    x.strokeStyle = 'rgba(232,170,72,0.95)';
    x.strokeRect(p0x, p0y, p1x - p0x, p1y - p0y);
    x.setLineDash([]);
    x.font = '600 13px "Barlow Condensed", "Arial Narrow", sans-serif';
    x.fillStyle = 'rgba(25,22,18,0.75)';
    x.fillRect(e0x + 6, e0y + 6, 238, 20);
    x.fillRect(p0x + 6, p1y - 26, 186, 20);
    x.fillStyle = '#f0b4a4';
    x.fillText('ZONA ENEMIGA · POSICIONES DESCONOCIDAS', e0x + 12, e0y + 21);
    x.fillStyle = '#f3cf8e';
    x.fillText('TU ZONA · ELEGÍ EL NIDO ACÁ', p0x + 12, p1y - 11);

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

    if (this.hover && this.inZone(this.hover[0], this.hover[1])) {
      const [hx, hy] = this.toPx(this.hover[0], this.hover[1]);
      x.strokeStyle = 'rgba(255,240,210,0.6)';
      x.lineWidth = 1;
      x.beginPath(); x.arc(hx, hy, 6, 0, 6.283); x.stroke();
    }
    const s = this.sel;
    if (s) {
      const [sx, sy] = this.toPx(s.x, s.z);
      if (s.ok) {
        for (const [px, pz, ok] of s.pts) {
          const [qx, qy] = this.toPx(px, pz);
          x.fillStyle = ok ? 'rgba(150,215,110,0.95)' : 'rgba(40,30,28,0.55)';
          x.beginPath(); x.arc(qx, qy, ok ? 3.2 : 2.2, 0, 6.283); x.fill();
        }
        // cono de tiro
        const yaw = Math.atan2(0 - s.x, -(-680 - s.z));
        x.fillStyle = 'rgba(232,170,72,0.12)';
        x.beginPath();
        x.moveTo(sx, sy);
        for (const a of [yaw - 0.65, yaw + 0.65]) x.lineTo(sx + Math.sin(a) * 260, sy - Math.cos(a) * 260);
        x.fill();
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
