import * as THREE from 'three';
import { BIOMES, TIMES, DIFFICULTIES, PLATFORMS, BULLETS, STOCKS, BIPODS, MUZZLES, SCOPES, RAILS, KILLFLASH, LRFS, CAMOS, byId } from './data.js';
import { rifleStats, buildRifleModel, normalizeBuild } from './rifle.js';
import { studioEnvironment } from './riflemodel.js';
import { fmtFreq } from './team.js';
import * as B from './ballistics.js';
import { perlin2, fbm } from './noise.js';

export const $ = (s) => document.querySelector(s);
export const fmt = (n, d = 1) => (Number.isFinite(n) ? n.toFixed(d).replace('.', ',') : '—');
export const fmtInt = (n) => (Number.isFinite(n) ? Math.round(n).toLocaleString('es-AR') : '—');
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

const SCREENS = ['menu', 'armory', 'nest', 'loading', 'pause', 'results'];
export function show(id) {
  for (const s of SCREENS) $('#' + s).hidden = s !== id;
}

// Fondo del menú: curvas de nivel de un terreno inventado.
export function topoBackground() {
  const cv = $('#topo');
  const w = Math.max(200, Math.round(innerWidth / 2)), h = Math.max(200, Math.round(innerHeight / 2));
  cv.width = w; cv.height = h;
  const x = cv.getContext('2d');
  const img = x.createImageData(w, h);
  const n = perlin2(4242);
  const f = new Float32Array(w * h);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) f[j * w + i] = fbm(n, i / 260, j / 260, 4) * 30;
  for (let j = 0; j < h - 1; j++) {
    for (let i = 0; i < w - 1; i++) {
      const a = Math.floor(f[j * w + i]), b = Math.floor(f[j * w + i + 1]), c = Math.floor(f[(j + 1) * w + i]);
      if (a !== b || a !== c) {
        const major = Math.max(a, b, c) % 5 === 0;
        const p = (j * w + i) * 4;
        img.data[p] = 227; img.data[p + 1] = 166; img.data[p + 2] = 73;
        img.data[p + 3] = major ? 70 : 26;
      }
    }
  }
  x.putImageData(img, 0, 0);
}

function optButton(html, pressed, onClick, cls = 'opt') {
  const b = document.createElement('button');
  b.className = cls;
  b.type = 'button';
  b.innerHTML = html;
  b.setAttribute('aria-pressed', pressed ? 'true' : 'false');
  b.addEventListener('click', onClick);
  return b;
}

export function initMenu(G, onNext) {
  const render = () => {
    const s = G.settings;
    const fill = (id, items) => {
      const fs = $(id);
      fs.querySelectorAll('button').forEach((b) => b.remove());
      for (const it of items) fs.appendChild(it);
    };
    fill('#opt-biome', Object.values(BIOMES).map((b) => optButton(
      `<b>${esc(b.name)}</b><small>${esc(b.blurb)}</small><span class="meta">${b.tempC} °C · ${fmtInt(b.altitude)} m · lat ${fmt(Math.abs(b.latitude), 1)}° ${b.latitude >= 0 ? 'N' : 'S'} · viento ~${b.wind} m/s</span>`,
      s.biome === b.id, () => { s.biome = b.id; G.saveSettings(); render(); })));
    fill('#opt-time', Object.values(TIMES).map((t) => optButton(`<b>${esc(t.name)}</b><small>${esc(t.note)}</small>`, s.time === t.id, () => { s.time = t.id; G.saveSettings(); render(); })));
    fill('#opt-diff', Object.values(DIFFICULTIES).map((d) => optButton(`<b>${esc(d.name)}</b><small>${esc(d.note)}</small>`, s.diff === d.id, () => { s.diff = d.id; G.saveSettings(); render(); })));
    fill('#opt-enemies', [1, 2, 3].map((n) => optButton(`<b>${n} contra ${n}</b><small>${n === 1 ? 'Duelo: vos solo contra un tirador.' : n === 2 ? 'Vos y un compañero por radio contra dos.' : 'Vos y dos compañeros por radio contra tres.'}</small>`, s.enemies === n, () => { s.enemies = n; G.saveSettings(); render(); })));
  };
  render();
  $('#go-armory').onclick = onNext;
}

// ---------- armería ----------
const CATS = [
  { key: 'platform', label: 'Plataforma', opts: () => PLATFORMS.map((p) => ({ id: p.id, name: p.name, sub: `${p.cal} · ${p.ref}` })) },
  { key: 'barrel', label: 'Largo de cañón', opts: (b) => byId(PLATFORMS, b.platform).barrels.map((n) => ({ id: n, name: `${n}″`, sub: `${Math.round(n * 25.4)} mm` })) },
  { key: 'ammo', label: 'Munición', opts: (b) => byId(PLATFORMS, b.platform).ammo.map((id) => ({ id, name: BULLETS[id].name, sub: `G7 ${BULLETS[id].g7.toFixed(3)}` })) },
  { key: 'stock', label: 'Culata', opts: () => STOCKS.map((s) => ({ id: s.id, name: s.name })) },
  { key: 'bipod', label: 'Apoyo', opts: () => BIPODS.map((s) => ({ id: s.id, name: s.name })) },
  { key: 'muzzle', label: 'Boca del cañón', opts: () => MUZZLES.map((s) => ({ id: s.id, name: s.name })) },
  { key: 'scope', label: 'Mira', opts: () => SCOPES.map((s) => ({ id: s.id, name: s.name, sub: `torreta ${s.unit === 'mil' ? fmt(s.travel, 0) + ' mil' : fmt(s.travel / B.MOA_IN_MIL, 0) + ' MOA'}` })) },
  { key: 'rail', label: 'Riel', opts: () => RAILS.map((s) => ({ id: s.id, name: s.name })) },
  { key: 'killflash', label: 'Anti-reflejo', opts: () => KILLFLASH.map((s) => ({ id: s.id, name: s.name })) },
  { key: 'lrf', label: 'Telémetro', opts: () => LRFS.map((s) => ({ id: s.id, name: s.name })) },
  { key: 'camo', label: 'Camuflaje', opts: () => CAMOS.map((s) => ({ id: s.id, name: s.name })) },
];

export class Armory {
  constructor(G, { onBack, onNext }) {
    this.G = G;
    $('#arm-back').onclick = onBack;
    $('#go-nest').onclick = () => { if (this.st && this.st.canZero) onNext(); };
    this.renderer = null;
    this.raf = 0;
  }

  open() {
    const G = this.G;
    G.build = normalizeBuild(G.build);
    const biome = BIOMES[G.settings.biome];
    $('#arm-cond').textContent = `${biome.name} · ${fmt(G.atm.tempC, 0)} °C · ${fmtInt(G.atm.pressure)} hPa · altitud densidad ${fmtInt(G.atm.densityAltitude)} m`;
    this._initPreview();
    this.render();
    const loop = () => {
      this.raf = requestAnimationFrame(loop);
      if (this.model) this.model.rotation.y += 0.004;
      this.renderer.render(this.scene, this.cam);
    };
    cancelAnimationFrame(this.raf);
    loop();
  }

  close() { cancelAnimationFrame(this.raf); }

  _initPreview() {
    if (this.renderer) return;
    const cv = $('#arm-preview');
    this.renderer = new THREE.WebGLRenderer({ canvas: cv, antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(2, devicePixelRatio));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.scene = new THREE.Scene();
    this.scene.environment = studioEnvironment(this.renderer);
    this.scene.add(new THREE.HemisphereLight(0xfff2dd, 0x2a2a28, 0.35));
    const d = new THREE.DirectionalLight(0xffffff, 1.5);
    d.position.set(1.5, 2, 1.2);
    this.scene.add(d);
    const d2 = new THREE.DirectionalLight(0xe3a649, 0.8);
    d2.position.set(-2, 0.5, -1);
    this.scene.add(d2);
    this.cam = new THREE.PerspectiveCamera(24, 16 / 9, 0.05, 20);
    const ro = new ResizeObserver(() => {
      const w = cv.clientWidth, h = cv.clientHeight;
      if (!w || !h) return;
      this.renderer.setSize(w, h, false);
      this.cam.aspect = w / h;
      this.cam.updateProjectionMatrix();
    });
    ro.observe(cv);
  }

  render() {
    const G = this.G;
    const b = G.build;
    const st = rifleStats(b, G.atm);
    this.st = st;
    G.stats = st;
    // piezas
    const parts = $('#arm-parts');
    parts.innerHTML = '';
    for (const cat of CATS) {
      const wrap = document.createElement('div');
      wrap.className = 'part';
      wrap.innerHTML = `<span class="label">${cat.label}</span>`;
      const chips = document.createElement('div');
      chips.className = 'chips';
      for (const o of cat.opts(b)) {
        const extra = cat.key === 'camo' ? ` · ${matchWord(byId(CAMOS, o.id).match[G.settings.biome])}` : '';
        chips.appendChild(optButton(`${esc(o.name)}${o.sub || extra ? `<small>${esc((o.sub || '') + (extra ? (o.sub ? ' ' : '') + extra.slice(3) : ''))}</small>` : ''}`, String(b[cat.key]) === String(o.id), () => {
          b[cat.key] = o.id;
          G.build = normalizeBuild(b);
          G.saveBuild();
          this.render();
        }, 'chip'));
      }
      wrap.appendChild(chips);
      parts.appendChild(wrap);
    }
    // nombre
    $('#arm-name').innerHTML = `${esc(st.plat.name)} <span style="color:var(--brass)">${esc(st.bullet.cal)}</span><small>${esc(st.plat.ref)} · ${st.build.barrel}″ · ${esc(st.bullet.name)} · ${esc(st.scope.name)}</small>`;
    const warn = $('#arm-warn');
    warn.hidden = st.canZero;
    warn.textContent = st.canZero ? '' : `Con el ${st.rail.name.toLowerCase()} esta mira no tiene recorrido para bajar y ponerse en cero a 100 m. Probá un riel menos inclinado o una mira con más torreta.`;
    $('#go-nest').disabled = !st.canZero;

    // alcance de la torreta
    const card = B.dopeCard(st.load, G.atm, { maxRange: 2600, step: 25, zero: st.zero, sightH: st.sightH });
    const hold = st.scope.reticle === 'duplex' ? 20 * B.MOA_IN_MIL : 10;
    let reachDial = 0, reachHold = 0;
    for (const r of card) {
      if (r.elevMil <= st.upMil) reachDial = r.range;
      if (r.elevMil <= st.upMil + hold) reachHold = r.range;
    }
    this.reach = { dial: reachDial, hold: reachHold };

    const kick = st.kickMil;
    const groups = [
      ['Bala', [
        ['V0 (velocidad en boca)', `${fmtInt(st.mv)} m/s`],
        ['Coeficiente balístico', `G7 ${st.bullet.g7.toFixed(3)}`],
        ['Estabilidad giroscópica', `<span class="${st.load.sg < 1.3 ? 'bad' : st.load.sg < 1.5 ? 'mid' : 'good'}">Sg ${fmt(st.load.sg, 2)}</span>`],
        ['Energía en boca', `${fmtInt(st.energy0)} J`],
      ]],
      ['A 1.000 m, con este aire', [
        ['Caída a compensar', `${fmt(st.drop1000, 1)} mil`],
        ['Deriva por 1 m/s de viento', `${fmt(st.wind1000, 2)} mil`],
        ['Velocidad', `${fmtInt(st.vel1000)} m/s · Mach ${fmt(st.vel1000 / G.atm.c, 2)}`],
        ['Tiempo de vuelo', `${fmt(st.tof1000, 2)} s`],
        ['Energía', `${fmtInt(st.energy1000)} J`],
        ['Supersónica hasta', `${fmtInt(st.supersonic)} m`],
      ]],
      ['Rifle', [
        ['Peso total', `${fmt(st.weight, 1)} kg`],
        ['Precisión', `${fmt(st.precisionMoa, 2)} MOA`],
        ['Retroceso', `${fmtInt(st.recoilJ)} J`],
        ['¿Ves tu propio impacto?', kick < 2.6 ? '<span class="good">Sí</span>' : kick < 4.5 ? '<span class="mid">A veces</span>' : '<span class="bad">No</span>'],
        ['Balanceo en el apoyo', `${fmt(st.swayMil, 2)} mil`],
      ]],
      ['Mira', [
        ['Aumentos', `${st.scope.minMag}–${st.scope.maxMag}× · ${st.scope.ffp ? 'primer plano focal' : 'segundo plano focal'}`],
        ['Torreta para subir', `${fmt(st.upMil, 1)} mil`],
        ['Llegás con la torreta', `${fmtInt(reachDial)} m`],
        ['Con la retícula además', `${fmtInt(reachHold)} m`],
      ]],
      ['Ocultamiento', [
        ['Firma del disparo', word(st.signature, [0.5, 1.1], ['Baja', 'Media', 'Alta'])],
        ['Polvo que levanta', word(st.dust, [0.8, 1.5], ['Poco', 'Normal', 'Mucho'])],
        ['Reflejo de la mira', word(st.glint, [0.3, 0.9], ['Casi nulo', 'Moderado', 'Alto'])],
        ['Camuflaje en este terreno', matchWord(st.camo.match[G.settings.biome])],
      ]],
    ];
    $('#arm-stats').innerHTML = groups.map(([t, rows]) => `<div class="stat-group"><span class="label">${t}</span>${rows.map(([k, v]) => `<div class="stat"><span>${k}</span><span class="v">${v}</span></div>`).join('')}</div>`).join('');

    const notes = [];
    if (!st.scope.ffp) notes.push('Mira de segundo plano focal: la retícula mide bien solo al máximo aumento (15×).');
    if (st.supersonic < 1000) notes.push(`La bala baja de Mach 1,2 a los ${fmtInt(st.supersonic)} m. Más lejos se vuelve menos predecible.`);
    if (st.rail.moa === 0 && reachDial < 1100) notes.push('Un riel de 20 MOA te da más recorrido de torreta para tiros largos.');
    if (st.muzzle.id === 'freno') notes.push('El freno baja el retroceso pero levanta polvo y suena más: te delata.');
    if (st.muzzle.id === 'supresor') notes.push('Con supresor la bala igual hace su chasquido supersónico, pero cuesta más saber de dónde salió.');
    if (st.kf.id === 'no') notes.push('Sin killflash, con el sol de frente tu mira puede brillar para el enemigo.');
    if (st.lrf.max === 0) notes.push('Sin telémetro vas a medir con la retícula: distancia (m) = tamaño (m) × 1.000 ÷ mils.');
    $('#arm-note').innerHTML = notes.slice(0, 3).map(esc).join('<br>');

    // modelo
    if (this.model) this.scene.remove(this.model);
    const m = buildRifleModel(st);
    const box = new THREE.Box3().setFromObject(m);
    const c = box.getCenter(new THREE.Vector3());
    m.position.sub(c);
    const holder = new THREE.Group();
    holder.add(m);
    holder.rotation.y = this.model ? this.model.rotation.y : 1.2;
    this.scene.add(holder);
    this.model = holder;
    const len = box.getSize(new THREE.Vector3()).length();
    this.cam.position.set(0, len * 0.28, len * 1.55);
    this.cam.lookAt(0, 0, 0);
  }
}

function word(v, [a, b], [w0, w1, w2]) {
  return v < a ? `<span class="good">${w0}</span>` : v < b ? `<span class="mid">${w1}</span>` : `<span class="bad">${w2}</span>`;
}
function matchWord(m) {
  return m <= 1.05 ? 'se funde' : m <= 1.4 ? 'regular' : 'se nota';
}

// ---------- info del nido ----------
export function nestInfo(G, sel, onConfirm) {
  const box = $('#nest-info');
  const intro = `<div class="stat-group"><span class="label">Tu nido</span>
    <div class="note">El nido no se elige: te toca uno por sorteo, igual que a los demás. Los tiradores enemigos quedan repartidos al azar en cualquier dirección, siempre a distancia de tiro (la franja roja). Una vez instalado girás los 360°, pero te podés reacomodar solo unos metros.</div></div>`;
  if (!sel) { box.innerHTML = intro; return; }
  if (!sel.ok) { box.innerHTML = intro + `<div class="warn">${esc(sel.reason)}</div>`; return; }
  const pct = Math.round(sel.viewPct * 100);
  const coverW = sel.cover > 0.55 ? ['Buena', 'good'] : sel.cover > 0.3 ? ['Regular', 'mid'] : ['Poca', 'bad'];
  const canGo = sel.viewPct > 0;
  box.innerHTML = intro + `<div class="stat-group"><span class="label">Lo que te tocó</span>
    <div class="stat"><span>Altura</span><span class="v">${fmtInt(sel.gnd)} m${sel.roof ? ' · azotea' : ''}</span></div>
    <div class="stat"><span>Respecto del terreno alrededor</span><span class="v">${sel.elevAdv >= 0 ? '+' : ''}${fmtInt(sel.elevAdv)} m</span></div>
    <div class="stat"><span>Vista alrededor, a distancia de tiro</span><span class="v">${pct} %</span><div class="meter"><i style="width:${pct}%"></i></div></div>
    <div class="stat"><span>Cobertura alrededor</span><span class="v ${coverW[1]}">${coverW[0]}</span><div class="meter"><i style="width:${Math.round(sel.cover * 100)}%"></i></div></div>
    <div class="stat"><span>Silueta contra el cielo</span><span class="v ${sel.skyline ? 'bad' : 'good'}">${sel.skyline ? 'Riesgo alto' : 'Riesgo bajo'}</span></div>
    <div class="stat"><span>Tiradores entre</span><span class="v">${fmtInt(sel.rMin)} y ${fmtInt(sel.rMax)} m</span></div>
  </div>
  ${sel.snapped ? '<div class="note">Te tocó una azotea: te acostás contra el pretil. Es bajo, así que ves por encima hacia todos lados.</div>' : ''}
  ${sel.viewPct < 0.1 ? '<div class="note">Ves poco alrededor: puede que algún tirador no tenga cómo verte, y vos tampoco a él.</div>' : ''}
  <button class="btn primary" id="nest-go" ${canGo ? '' : 'disabled'}>Ir al nido</button>`;
  const go = $('#nest-go');
  if (go) go.onclick = () => onConfirm(sel);
}

// ---------- HUD ----------
const logEl = () => $('#log');
export function log(msg, kind = '') {
  const el = document.createElement('div');
  el.textContent = msg;
  if (kind) el.className = kind;
  const box = logEl();
  box.appendChild(el);
  while (box.children.length > 5) box.firstChild.remove();
  setTimeout(() => { el.style.opacity = '0'; }, kind === 'warn' ? 7000 : 5200);
  setTimeout(() => el.remove(), kind === 'warn' ? 7700 : 5900);
}

const clamp01 = (v) => Math.max(0, Math.min(1, v));
const CLOCK = ['', 'de la 1', 'de las 2', 'de las 3', 'de las 4', 'de las 5', 'de las 6', 'de las 7', 'de las 8', 'de las 9', 'de las 10', 'de las 11', 'de las 12'];
export function updateHud(G) {
  const P = G.player, st = G.stats;
  const k = G.kestrel;
  const wsp = Math.hypot(k.wx, k.wz);
  const deg = (r) => ((r * 180) / Math.PI + 360) % 360;
  const fromAz = Math.atan2(-k.wx, k.wz);
  const lat = G.biome.latitude;
  $('#kestrel').innerHTML = `<div class="t">Kestrel · en tu nido</div>
    <div><span class="k">Viento</span> ${fmt(wsp, 1)} m/s ${CLOCK[k.clock] || ''}</div>
    <div><span class="k">Desde</span> ${fmtInt(deg(fromAz))}° · <span class="k">ráfaga</span> ${fmt(k.gust, 1)}</div>
    <div><span class="k">Temp</span> ${fmt(G.atm.tempC, 0)} °C · <span class="k">HR</span> ${Math.round(G.atm.humidity * 100)} %</div>
    <div><span class="k">Presión</span> ${fmtInt(G.atm.pressure)} hPa</div>
    <div><span class="k">Alt. densidad</span> ${fmtInt(G.atm.densityAltitude)} m</div>
    <div><span class="k">Latitud</span> ${fmt(Math.abs(lat), 1)}° ${lat >= 0 ? 'N' : 'S'}</div>
    <div><span class="k">Rumbo</span> ${fmtInt(deg(P.yaw))}° · <span class="k">incl</span> ${fmt((P.pitch * 180) / Math.PI, 1)}°</div>`;
  const alive = G.enemies.filter((e) => !e.dead).length;
  const t = Math.floor(G.time);
  const plates = G.extraTargets.filter((p) => p.hits > 0).length;
  $('#mission').innerHTML = `<div class="t">${G.tutorial ? 'Escuela de tiro' : 'Misión'}</div>
    <div>${G.tutorial ? `<span class="k">Placas</span> ${plates} de 3 con impacto` : `<span class="k">Enemigos</span> ${alive} de ${G.enemies.length} activos${G.allies.length ? `</div><div><span class="k">Tu equipo</span> ${1 + G.allies.filter((a) => !a.dead).length} de ${1 + G.allies.length}` : ''}`}</div>
    <div><span class="k">Tiempo</span> ${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}</div>
    <div><span class="k">Disparos</span> ${G.score.shots} · <span class="k">impactos</span> ${G.score.hits}</div>
    ${G.pins.length ? `<div class="k" style="margin-top:5px">Blancos marcados</div>${G.pins.map((m) => `<div class="${m.n === G.pinSel ? 'pin-sel' : ''}${m.radio ? ' pin-radio' : ''}"><b>${m.n}</b> · ${m.dist ? fmtInt(m.dist) + ' m' : 'sin medir'} · ${fmtInt(deg(m.az))}°${m.radio ? ' · radio' : ''}</div>`).join('')}` : G.tutorial ? '' : '<div class="k" style="margin-top:5px">T: marcar un blanco</div>'}`;
  const radioEl = $('#radio');
  const R = G.team && G.team.radio;
  radioEl.hidden = !R;
  if (R) {
    const pe = P.eyeTrue();
    const seg = Math.round(clamp01(R.signal) * 12);
    const where = R.onTeam ? '<span class="r-team">tu equipo</span>' : R.enemyKnown != null && R.onEnemy ? '<span class="r-enemy">enemigo</span>' : '<span class="k">buscando</span>';
    const mates = G.allies.map((a) => `<div><span class="r-team">${esc(a.name)}</span> ${a.dead ? '<span class="bad">no responde</span>' : `${fmtInt(Math.hypot(a.x - pe[0], a.z - pe[2]))} m · rumbo ${fmtInt(deg(Math.atan2(a.x - pe[0], -(a.z - pe[2]))))}°`}</div>`).join('');
    const cls = { team: 'r-team', enemy: 'r-enemy', sys: 'k', otro: 'k' };
    const lines = R.log.slice(-3).map((m) => `<div class="r-msg ${cls[m.side]}">${m.side === 'enemy' ? '▸ ' : ''}${esc(m.text)}</div>`).join('');
    const live = R.rx ? `<div class="r-msg ${cls[R.rx.side]}">${R.rx.side === 'enemy' ? '▸ ' : ''}${esc(R.rx.got.trim())}▌</div>` : '';
    radioEl.innerHTML = `<div class="t">Radio</div>
      <div><span class="r-freq">${fmtFreq(R.freq)}</span> MHz · ${where}</div>
      <div><span class="k">Señal</span> <span class="r-sig">${'▮'.repeat(seg)}<i>${'▮'.repeat(12 - seg)}</i></span></div>
      ${mates}
      <div class="r-log">${lines}${live}</div>
      <div class="k r-keys">F / G: sintonizar · V: ${R.onTeam ? (R.enemyKnown != null ? 'ir a la enemiga' : 'frecuencia del equipo') : 'volver al equipo'}</div>`;
  }
  const unit = st.scope.unit;
  const show = (mil) => unit === 'mil' ? `${fmt(Math.abs(mil), 1)} MIL` : `${fmt(Math.abs(mil) / B.MOA_IN_MIL, 2)} MOA`;
  const clicks = (mil) => Math.round(Math.abs(mil) / (unit === 'mil' ? st.scope.click : st.scope.click * B.MOA_IN_MIL));
  const mag = P.view === 'bino' ? '8× binoculares' : `${fmt(P.mag, 1)}×`;
  const lr = P.lastRange;
  $('#optic').innerHTML = `<div class="t">Óptica · ${esc(st.scope.name)}</div>
    <div><span class="k">Aumento</span> ${mag}</div>
    <div><span class="k">Elevación</span> ${P.elev >= 0 ? '▲' : '▼'} ${show(P.elev)} <span class="k">(${clicks(P.elev)} clics)</span></div>
    <div><span class="k">Deriva</span> ${P.windDial > 0.0001 ? 'der ▶' : P.windDial < -0.0001 ? '◀ izq' : '·'} ${show(P.windDial)}</div>
    <div><span class="k">Foco</span> ${P.focus >= 4900 ? '∞' : fmtInt(P.focus) + ' m'}</div>
    <div><span class="k">Telémetro</span> ${lr ? fmtInt(lr.dist) + ' m' + (st.lrf.max >= 4000 ? ` · ${fmtInt(deg(lr.az))}°` : '') + ` · ${fmt(lr.incl, 1)}°` : st.lrf.max ? '— (L)' : 'no tenés'}</div>`;
  const breath = P.hold ? Math.max(0, 1 - P.holdT / 7) : P.gasp > 0 ? 0.15 : 1;
  const ammo = P.reloading > 0 ? 'recargando…' : `${P.rounds} / ${st.mag} · ${P.reserve} de reserva`;
  const expo = [];
  if (P.moving) expo.push('<span class="bad">moviéndote</span>');
  else if (G.time - P.movedAt < 2) expo.push('<span class="mid">te moviste</span>');
  if (P.sunInFront && P.view !== 'eye') expo.push(st.glint > 0.3 ? '<span class="bad">sol de frente: tu mira brilla</span>' : '<span class="mid">sol de frente (killflash)</span>');
  if (P.skylineRisk) expo.push('<span class="mid">silueta</span>');
  if (!expo.length) expo.push('<span class="good">quieto</span>');
  $('#state').innerHTML = `<div class="t">Tirador</div>
    <div><span class="k">Postura</span> ${P.stance === 'prone' ? 'cuerpo a tierra' : 'sentado'}</div>
    <div><span class="k">Aire</span> <span class="bar-mini"><i style="width:${Math.round(breath * 100)}%;background:${breath < 0.3 ? 'var(--signal)' : 'var(--olive)'}"></i></span></div>
    <div><span class="k">Pulso</span> ${Math.round(P.pulse)} lpm</div>
    <div><span class="k">Munición</span> ${ammo}</div>
    <div><span class="k">Exposición</span> ${expo.join(' · ')}</div>`;
}

// Brújula con marcas de sonido, puntos marcados y el sol.
export function drawCompass(G) {
  const cv = $('#compass');
  const dpr = Math.min(2, devicePixelRatio || 1);
  const W = Math.round(cv.clientWidth * dpr), H = Math.round(cv.clientHeight * dpr);
  if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
  const x = cv.getContext('2d');
  x.clearRect(0, 0, W, H);
  x.fillStyle = 'rgba(18,20,20,0.7)';
  x.fillRect(0, 0, W, H);
  const P = G.player;
  const span = (110 * Math.PI) / 180;
  const toX = (az) => {
    let d = az - P.yaw;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    return W / 2 + (d / span) * W;
  };
  x.strokeStyle = 'rgba(236,229,214,0.55)';
  x.fillStyle = 'rgba(236,229,214,0.9)';
  x.textAlign = 'center';
  x.font = `${11 * dpr}px "IBM Plex Mono", monospace`;
  const names = { 0: 'N', 45: 'NE', 90: 'E', 135: 'SE', 180: 'S', 225: 'SO', 270: 'O', 315: 'NO' };
  for (let deg = 0; deg < 360; deg += 5) {
    const px = toX((deg * Math.PI) / 180);
    if (px < -10 || px > W + 10) continue;
    const big = deg % 15 === 0;
    x.lineWidth = dpr;
    x.beginPath(); x.moveTo(px, H - 2); x.lineTo(px, H - (big ? 12 : 6) * dpr); x.stroke();
    if (big) x.fillText(names[deg] || String(deg), px, H - 15 * dpr);
  }
  // sol
  const sx = toX(Math.atan2(G.sunDir.x, -G.sunDir.z));
  if (sx > 0 && sx < W) { x.fillStyle = '#f2c65b'; x.beginPath(); x.arc(sx, 7 * dpr, 4 * dpr, 0, 6.283); x.fill(); }
  // sonidos
  for (const s of G.soundMarks) {
    const age = G.time - s.t;
    if (age > 10) continue;
    const a = 1 - age / 10;
    const x0 = toX(s.az - s.err), x1 = toX(s.az + s.err);
    x.fillStyle = `rgba(224,97,74,${0.55 * a})`;
    if (x1 > x0) x.fillRect(x0, 2, x1 - x0, H * 0.35);
    else { x.fillRect(x0, 2, W - x0, H * 0.35); x.fillRect(0, 2, x1, H * 0.35); }
  }
  // marcas propias
  for (const m of G.marks) {
    const px = toX(m.az);
    if (px < 0 || px > W) continue;
    x.fillStyle = '#e3a649';
    x.beginPath(); x.moveTo(px, 3 * dpr); x.lineTo(px + 4 * dpr, 9 * dpr); x.lineTo(px, 15 * dpr); x.lineTo(px - 4 * dpr, 9 * dpr); x.fill();
  }
  // compañeros (cuadrado azul)
  if (G.player) {
    const pe = G.player.eyeTrue();
    for (const a of G.allies) {
      if (a.dead) continue;
      const px = toX(Math.atan2(a.x - pe[0], -(a.z - pe[2])));
      if (px < 0 || px > W) continue;
      x.fillStyle = '#6fb6ff';
      x.fillRect(px - 5 * dpr, 3 * dpr, 10 * dpr, 10 * dpr);
    }
  }
  // blancos marcados (con su número)
  x.font = `700 ${10 * dpr}px "IBM Plex Mono", monospace`;
  for (const m of G.pins) {
    const px = toX(m.az);
    if (px < 0 || px > W) continue;
    const sel = m.n === G.pinSel;
    x.fillStyle = m.radio ? (sel ? '#c9ecff' : '#7cc7ee') : sel ? '#ffd98a' : '#e3a649';
    x.beginPath(); x.arc(px, 8 * dpr, 7 * dpr, 0, 6.283); x.fill();
    x.fillStyle = '#14160f';
    x.fillText(String(m.n), px, 11.5 * dpr);
  }
  x.fillStyle = '#e3a649';
  x.beginPath(); x.moveTo(W / 2, H); x.lineTo(W / 2 - 5 * dpr, H - 7 * dpr); x.lineTo(W / 2 + 5 * dpr, H - 7 * dpr); x.fill();
}

// ---------- calculadora / tarjeta de datos ----------
export function renderCalc(G) {
  const el = $('#calc');
  const st = G.stats, P = G.player;
  const unit = st.scope.unit;
  const u = (mil) => (unit === 'mil' ? `${fmt(mil, 1)}` : `${fmt(mil / B.MOA_IN_MIL, 2)}`);
  const uName = unit === 'mil' ? 'mil' : 'MOA';
  if (G.diff.id === 'asistida') {
    const range = P.lastRange ? P.lastRange.dist : null;
    if (!range) {
      el.innerHTML = `<div class="t">Calculadora balística</div><div>Medí la distancia con el telémetro (<b>L</b>) apuntando al blanco y volvé a abrir con <b>Tab</b>.</div>${st.lrf.max === 0 ? '<div class="k">No tenés telémetro: la calculadora usa 800 m hasta que midas.</div>' : ''}`;
      if (st.lrf.max > 0) return null;
    }
    const R = range || 800;
    const sol = B.solve(st.load, G.atm, {
      range: R, azimuth: P.lastRange ? P.lastRange.az : P.yaw, incline: P.lastRange ? (P.lastRange.incl * Math.PI) / 180 : P.pitch,
      latitude: G.biome.latitude, wind: [G.kestrel.wx, G.kestrel.wz], zero: st.zero, sightH: st.sightH,
    });
    if (!sol) { el.innerHTML = '<div class="t">Calculadora balística</div><div>La bala no llega a esa distancia.</div>'; return null; }
    const side = (m) => (m > 0.005 ? 'der' : m < -0.005 ? 'izq' : '');
    const clicksE = Math.round(sol.elevMil / (unit === 'mil' ? st.scope.click : st.scope.click * B.MOA_IN_MIL));
    el.innerHTML = `<div class="t">Calculadora balística · ${fmtInt(R)} m</div>
      <div class="row" style="gap:22px"><div><span class="k">Elevación</span><div class="big">${u(sol.elevMil)} ${uName}</div><span class="k">${clicksE} clics</span></div>
      <div><span class="k">Deriva</span><div class="big">${u(Math.abs(sol.windMil))} ${side(sol.windMil)}</div><span class="k">con el viento del Kestrel</span></div></div>
      <table><tr><th>Componente</th><th>${uName}</th></tr>
      <tr><td>Caída</td><td>${u(sol.dropMil)}</td></tr>
      <tr><td>Viento en tu nido (${fmt(Math.hypot(G.kestrel.wx, G.kestrel.wz), 1)} m/s)</td><td>${u(sol.windOnlyMil)}</td></tr>
      <tr><td>Deriva giroscópica (Sg ${fmt(st.load.sg, 2)})</td><td>${u(sol.spinMil)}</td></tr>
      <tr><td>Coriolis horizontal</td><td>${u(sol.corHMil)}</td></tr>
      <tr><td>Eötvös (vertical)</td><td>${u(sol.corVMil)}</td></tr>
      <tr><td>Tiempo de vuelo</td><td>${fmt(sol.tof, 2)} s</td></tr>
      <tr><td>Velocidad al llegar</td><td>${fmtInt(sol.vel)} m/s · Mach ${fmt(sol.mach, 2)}</td></tr>
      <tr><td>Energía al llegar</td><td>${fmtInt(sol.energy)} J</td></tr></table>
      <div class="k" style="margin-top:6px">El viento lejos de tu nido puede ser otro: mirá los banderines y el espejismo. <b>Enter</b> carga la elevación y la deriva en las torretas.</div>`;
    return sol;
  }
  if (!G.dope) G.dope = B.dopeCard(st.load, G.atm, { maxRange: 2000, step: 100, zero: st.zero, sightH: st.sightH });
  el.innerHTML = `<div class="t">Tarjeta de datos · ${esc(st.bullet.cal)} ${esc(st.bullet.name)} · ${fmtInt(st.mv)} m/s</div>
    <table><tr><th>Distancia</th><th>Elev ${uName}</th><th>1 m/s ${uName}</th><th>Vuelo</th><th>Vel</th></tr>
    ${G.dope.map((r) => `<tr><td>${fmtInt(r.range)} m</td><td>${u(r.elevMil)}</td><td>${u(r.wind1Mil)}</td><td>${fmt(r.tof, 2)} s</td><td>${fmtInt(r.vel)}${r.mach < 1.2 ? ' <span class="mid">t</span>' : ''}</td></tr>`).join('')}</table>
    <div class="k" style="margin-top:6px">Con el aire de hoy y viento cruzado a 90°. No incluye deriva giroscópica (va a la derecha) ni Coriolis: eso lo sumás vos. <span class="mid">t</span> = transónica.</div>`;
  return null;
}

export function helpHTML() {
  return `<div class="t">Controles</div><div class="keys">
    <kbd>Mouse</kbd><span>Apuntar · <b>clic izquierdo</b> dispara</span>
    <kbd>Clic derecho / Z</kbd><span>Mira telescópica</span>
    <kbd>Rueda</kbd><span>Aumento de la mira</span>
    <kbd>Shift</kbd><span>Contener la respiración (hasta ~6 s)</span>
    <kbd>↑ ↓</kbd><span>Torreta de elevación, un clic (Re Pág / Av Pág: diez)</span>
    <kbd>← →</kbd><span>Torreta de deriva</span>
    <kbd>X</kbd><span>Torretas a cero</span>
    <kbd>Q / E</kbd><span>Foco (paralaje) más cerca / más lejos</span>
    <kbd>L</kbd><span>Telémetro láser al centro de la vista</span>
    <kbd>B</kbd><span>Binoculares</span>
    <kbd>T</kbd><span>Marcar un blanco (otra vez sobre la marca: la borra)</span>
    <kbd>1 … 9</kbd><span>Ir a un blanco marcado: flecha hacia él y su distancia en la calculadora</span>
    <kbd>F / G</kbd><span>Radio: bajar o subir la frecuencia (mantené apretado para barrer)</span>
    <kbd>V</kbd><span>Radio: volver a tu equipo, o saltar a la frecuencia enemiga si ya la encontraste</span>
    <kbd>Tab</kbd><span>Calculadora (asistida) o tarjeta de datos (realista)</span>
    <kbd>W A S D</kbd><span>Reacomodarte dentro del nido (pocos metros)</span>
    <kbd>C</kbd><span>Acostado o sentado</span>
    <kbd>R</kbd><span>Recargar</span>
    <kbd>M</kbd><span>Sonido</span>
    <kbd>Esc</kbd><span>Pausa</span>
  </div>
  <div class="note" style="margin-top:8px">La radio escucha una sola frecuencia a la vez. En la de tu equipo, tu compañero te canta rumbo y distancia de lo que ve, y eso queda marcado en celeste. Si barrés el dial, la barra de señal sube cerca de una emisora: la del enemigo te deja oír cuándo te vieron y desde qué rumbo, pero mientras tanto no escuchás a los tuyos.</div>
  <div class="note" style="margin-top:8px">Un estampido que llega después del chasquido te dice la distancia: cuanto más tiempo entre los dos, más lejos está el tirador. La franja roja en la brújula marca de dónde vino.</div>`;
}

export function results(G, out, h) {
  const card = $('#results-card');
  const acc = G.score.shots ? Math.round((G.score.hits / G.score.shots) * 100) : 0;
  const t = Math.floor(G.time);
  card.innerHTML = `<span class="label">${out.win ? 'Misión cumplida' : 'Misión fallida'}</span>
    <h2>${out.win ? 'Zona despejada' : esc(out.title || 'Te alcanzaron')}</h2>
    <p class="fine">${esc(out.text || '')}</p>
    <div class="res-grid">
      <div><span class="label">Tiempo</span><b>${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}</b></div>
      <div><span class="label">Disparos</span><b>${G.score.shots}</b></div>
      <div><span class="label">Impactos</span><b>${G.score.hits} · ${acc} %</b></div>
      <div><span class="label">Tiro más largo</span><b>${G.score.longest ? fmtInt(G.score.longest) + ' m' : '—'}</b></div>
      <div><span class="label">Al primer disparo</span><b>${G.score.firstRound}</b></div>
    </div>
    <div class="stat-group"><span class="label">Tiradores enemigos</span>
      ${G.enemies.map((e, i) => `<div class="stat"><span>#${i + 1} · ${esc(e.caliber)}${e.suppressed ? ' con supresor' : ''} · te disparó ${e.shots} ${e.shots === 1 ? 'vez' : 'veces'}${e.killedBy === 'ally' ? ' · lo abatió tu equipo' : ''}</span><span class="v ${e.dead ? 'good' : 'bad'}">${fmtInt(e.dist0)} m · ${e.dead ? 'neutralizado' : 'sigue ahí'}</span></div>`).join('')}
    </div>
    ${G.allies.length ? `<div class="stat-group"><span class="label">Tu equipo</span>
      ${G.allies.map((a) => `<div class="stat"><span>${esc(a.name)}</span><span class="v ${a.dead ? 'bad' : 'good'}">${a.dead ? 'cayó' : 'sigue en pie'}</span></div>`).join('')}
      ${G.team ? `<div class="stat"><span>Bajas hechas por tus compañeros</span><span class="v">${G.team.kills.allies}</span></div>
      <div class="stat"><span>Mensajes enemigos interceptados</span><span class="v">${G.team.radio.heard.enemy}${G.team.radio.enemyKnown != null ? ` · ${fmtFreq(G.team.radio.enemy)} MHz` : ' · no encontraste la frecuencia'}</span></div>` : ''}
    </div>` : G.team ? `<div class="stat-group"><span class="label">Radio</span><div class="stat"><span>Mensajes enemigos interceptados</span><span class="v">${G.team.radio.heard.enemy}${G.team.radio.enemyKnown != null ? ` · ${fmtFreq(G.team.radio.enemy)} MHz` : ' · no encontraste la frecuencia'}</span></div></div>` : ''}
    <div class="row">
      <button class="btn primary" id="r-again">Otra vez, mismo nido</button>
      <button class="btn" id="r-nest">Sortear otro nido</button>
      <button class="btn" id="r-armory">Armería</button>
      <button class="btn" id="r-menu">Menú</button>
    </div>`;
  $('#r-again').onclick = h.again;
  $('#r-nest').onclick = h.nest;
  $('#r-armory').onclick = h.armory;
  $('#r-menu').onclick = h.menu;
}
