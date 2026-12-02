import { MOA_IN_MIL } from './ballistics.js';

// Dibuja la retícula. ppm = píxeles por mil en pantalla (ya escalado por FFP/SFP).
export function drawReticle(ctx, W, H, ppm, type, { radius, color = '#0b0b0b', lit = false } = {}) {
  const cx = W / 2, cy = H / 2;
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.clip();
  const col = lit ? '#e0402a' : color;
  ctx.strokeStyle = col;
  ctx.fillStyle = col;
  const dpr = Math.max(1, W / 1400);
  const thin = 1.1 * dpr, thick = 4 * dpr;
  const line = (x0, y0, x1, y1, w) => { ctx.lineWidth = w; ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke(); };
  const font = (px) => { ctx.font = `${Math.round(px)}px "IBM Plex Mono", ui-monospace, monospace`; };

  if (type === 'tree' || type === 'mildot') {
    const span = 10; // mil
    const L = span * ppm;
    const gap = 0.12 * ppm;
    // cruz fina
    line(cx - L, cy, cx - gap, cy, thin);
    line(cx + gap, cy, cx + L, cy, thin);
    line(cx, cy - L, cx, cy - gap, thin);
    line(cx, cy + gap, cx, cy + L, thin);
    // postes gruesos
    line(cx - radius, cy, cx - L, cy, thick);
    line(cx + L, cy, cx + radius, cy, thick);
    line(cx, cy + L, cx, cy + radius, thick);
    line(cx, cy - radius, cx, cy - L, thick);
    if (type === 'tree') {
      for (let m = 1; m <= span; m++) {
        const big = m % 2 === 0;
        const h = (big ? 0.35 : 0.22) * ppm;
        line(cx + m * ppm, cy - h, cx + m * ppm, cy + h, thin);
        line(cx - m * ppm, cy - h, cx - m * ppm, cy + h, thin);
        line(cx - h, cy - m * ppm, cx + h, cy - m * ppm, thin);
        line(cx - h, cy + m * ppm, cx + h, cy + m * ppm, thin);
        if (ppm > 14) {
          const s = 0.12 * ppm;
          line(cx + (m - 0.5) * ppm, cy - s, cx + (m - 0.5) * ppm, cy + s, thin * 0.8);
          line(cx - (m - 0.5) * ppm, cy - s, cx - (m - 0.5) * ppm, cy + s, thin * 0.8);
          line(cx - s, cy + (m - 0.5) * ppm, cx + s, cy + (m - 0.5) * ppm, thin * 0.8);
          line(cx - s, cy - (m - 0.5) * ppm, cx + s, cy - (m - 0.5) * ppm, thin * 0.8);
        }
        if (big && ppm > 9) {
          font(Math.min(18 * dpr, ppm * 0.42));
          ctx.textAlign = 'center';
          ctx.textBaseline = 'top';
          ctx.fillText(String(m), cx + m * ppm, cy + h + 2 * dpr);
          ctx.fillText(String(m), cx - m * ppm, cy + h + 2 * dpr);
          ctx.textAlign = 'left';
          ctx.textBaseline = 'middle';
          ctx.fillText(String(m), cx + h + 3 * dpr, cy + m * ppm);
        }
      }
      // árbol de navidad: puntos de viento debajo de la cruz
      const dotR = Math.max(1.2 * dpr, 0.06 * ppm);
      for (let row = 2; row <= span; row++) {
        const n = Math.min(5, Math.floor(row / 2) + 1);
        for (let k = -n; k <= n; k++) {
          if (k === 0) continue;
          ctx.beginPath();
          ctx.arc(cx + k * ppm, cy + row * ppm, dotR, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    } else {
      const dotR = Math.max(1.6 * dpr, 0.1 * ppm);
      for (let m = 1; m <= span; m++) {
        for (const [dx, dy] of [[m, 0], [-m, 0], [0, m], [0, -m]]) {
          ctx.beginPath();
          ctx.arc(cx + dx * ppm, cy + dy * ppm, dotR, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
    ctx.beginPath();
    ctx.arc(cx, cy, Math.max(1 * dpr, 0.035 * ppm), 0, Math.PI * 2);
    ctx.fill();
  } else if (type === 'duplex') {
    // retícula MOA: marcas cada 2 MOA hasta 20, postes gruesos después
    const ppMoa = ppm * MOA_IN_MIL;
    const L = 20 * ppMoa;
    line(cx - L, cy, cx + L, cy, thin);
    line(cx, cy - L, cx, cy + L, thin);
    line(cx - radius, cy, cx - L, cy, thick);
    line(cx + L, cy, cx + radius, cy, thick);
    line(cx, cy + L, cx, cy + radius, thick);
    line(cx, cy - radius, cx, cy - L, thick);
    for (let m = 2; m <= 20; m += 2) {
      const h = (m % 10 === 0 ? 1.4 : 0.8) * ppMoa;
      line(cx + m * ppMoa, cy - h, cx + m * ppMoa, cy + h, thin);
      line(cx - m * ppMoa, cy - h, cx - m * ppMoa, cy + h, thin);
      line(cx - h, cy + m * ppMoa, cx + h, cy + m * ppMoa, thin);
      line(cx - h, cy - m * ppMoa, cx + h, cy - m * ppMoa, thin);
    }
    if (ppMoa > 5) {
      font(Math.min(16 * dpr, ppMoa * 1.4));
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      for (const m of [10, 20]) ctx.fillText(String(m), cx + 1.6 * ppMoa, cy + m * ppMoa);
    }
  }
  ctx.restore();
}

// Retícula simple de los binoculares (escala en mil) con caja del telémetro.
export function drawBinoReticle(ctx, W, H, ppm, { radius, laser = false } = {}) {
  const cx = W / 2, cy = H / 2;
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.clip();
  ctx.strokeStyle = 'rgba(15,15,15,0.85)';
  ctx.lineWidth = 1;
  for (let m = -20; m <= 20; m += 5) {
    if (m === 0) continue;
    const h = m % 10 === 0 ? 8 : 5;
    ctx.beginPath(); ctx.moveTo(cx + m * ppm, cy - h); ctx.lineTo(cx + m * ppm, cy + h); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(cx - h, cy + m * ppm); ctx.lineTo(cx + h, cy + m * ppm); ctx.stroke();
  }
  ctx.beginPath(); ctx.moveTo(cx - 20 * ppm, cy); ctx.lineTo(cx - 1.2 * ppm, cy); ctx.moveTo(cx + 1.2 * ppm, cy); ctx.lineTo(cx + 20 * ppm, cy); ctx.stroke();
  if (laser) {
    ctx.strokeStyle = 'rgba(230,70,40,0.9)';
    ctx.lineWidth = 1.5;
    const s = 0.9 * ppm;
    ctx.strokeRect(cx - s, cy - s, s * 2, s * 2);
  }
  ctx.restore();
}
