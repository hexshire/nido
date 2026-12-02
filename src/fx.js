import * as THREE from 'three';
import { softTexture, glintTexture } from './shaders.js';

// Efectos en el marco "verdadero" (no se curvan: ya están donde se ven).
export class FX {
  constructor(scene) {
    this.scene = scene;
    this.tex = softTexture(64, 0.15);
    this.glTex = glintTexture();
    this.puffs = [];
    this.traces = [];
    this.flashes = [];
  }

  puff(p, { color = 0xc9a979, size = 1.6, life = 1.8, rise = 0.35, opacity = 0.8, grow = 2.2, drift = [0, 0] } = {}) {
    const m = new THREE.SpriteMaterial({ map: this.tex, color, transparent: true, opacity, depthWrite: false, fog: true });
    const s = new THREE.Sprite(m);
    s.position.set(p[0], p[1], p[2]);
    s.scale.setScalar(size * 0.35);
    this.scene.add(s);
    this.puffs.push({ s, t: 0, life, size, rise, opacity, grow, drift });
  }

  flash(p, size = 0.6) {
    const m = new THREE.SpriteMaterial({ map: this.tex, color: 0xffd9a0, transparent: true, opacity: 1, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
    const s = new THREE.Sprite(m);
    s.position.set(p[0], p[1], p[2]);
    s.scale.setScalar(size);
    this.scene.add(s);
    this.flashes.push({ s, t: 0, life: 0.07 });
  }

  // Estela de la bala (el "trace" que se ve por la mira con aire húmedo).
  trace(shot, color = 0xf4f1e8, opacity = 0.35) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3));
    const m = new THREE.LineBasicMaterial({ color, transparent: true, opacity, depthWrite: false, fog: true });
    const l = new THREE.Line(g, m);
    l.frustumCulled = false;
    this.scene.add(l);
    const tr = { l, shot, opacity, dead: false };
    this.traces.push(tr);
    return tr;
  }

  update(dt) {
    for (let i = this.puffs.length - 1; i >= 0; i--) {
      const f = this.puffs[i];
      f.t += dt;
      const k = f.t / f.life;
      if (k >= 1) {
        this.scene.remove(f.s);
        f.s.material.dispose();
        this.puffs.splice(i, 1);
        continue;
      }
      f.s.scale.setScalar(f.size * (0.35 + f.grow * Math.sqrt(k)));
      f.s.position.y += f.rise * dt;
      f.s.position.x += f.drift[0] * dt;
      f.s.position.z += f.drift[1] * dt;
      f.s.material.opacity = f.opacity * (1 - k) * (1 - k);
    }
    for (let i = this.flashes.length - 1; i >= 0; i--) {
      const f = this.flashes[i];
      f.t += dt;
      if (f.t > f.life) {
        this.scene.remove(f.s);
        f.s.material.dispose();
        this.flashes.splice(i, 1);
      } else f.s.material.opacity = 1 - f.t / f.life;
    }
    for (let i = this.traces.length - 1; i >= 0; i--) {
      const tr = this.traces[i];
      const s = tr.shot;
      if (!s.alive || tr.dead) {
        this.scene.remove(tr.l);
        tr.l.geometry.dispose();
        tr.l.material.dispose();
        this.traces.splice(i, 1);
        continue;
      }
      const v = s.v, sp = Math.hypot(v[0], v[1], v[2]) || 1;
      const len = Math.min(40, sp * 0.03);
      const a = tr.l.geometry.attributes.position.array;
      a[0] = s.p[0]; a[1] = s.p[1]; a[2] = s.p[2];
      a[3] = s.p[0] - (v[0] / sp) * len; a[4] = s.p[1] - (v[1] / sp) * len; a[5] = s.p[2] - (v[2] / sp) * len;
      tr.l.geometry.attributes.position.needsUpdate = true;
      // la estela se ve mejor mientras la bala va rápida y el aire tiene humedad
      tr.l.material.opacity = tr.opacity * Math.min(1, s.t * 6) * (s.mach > 1 ? 1 : 0.5);
    }
  }

  dispose() {
    for (const f of this.puffs.concat(this.flashes)) { this.scene.remove(f.s); f.s.material.dispose(); }
    for (const t of this.traces) { this.scene.remove(t.l); t.l.geometry.dispose(); t.l.material.dispose(); }
    this.puffs = [];
    this.flashes = [];
    this.traces = [];
  }

  makeGlint() {
    const m = new THREE.SpriteMaterial({ map: this.glTex, color: 0xffffff, transparent: true, opacity: 0, depthWrite: false, depthTest: true, blending: THREE.AdditiveBlending, sizeAttenuation: false, fog: false });
    const s = new THREE.Sprite(m);
    s.renderOrder = 10;
    this.scene.add(s);
    return s;
  }
}
