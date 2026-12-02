import * as THREE from 'three';

// Uniformes compartidos por todos los materiales del mundo.
export const U = {
  uCurveCenter: { value: new THREE.Vector2(0, 0) },
  uInvTwoR: { value: 0 }, // 1/(2R); 0 = sin curvatura (mapa táctico)
  uTime: { value: 0 },
  uWindBase: { value: 3 },
  uWindTo: { value: 0 },
  uWindP: { value: new THREE.Vector4() },
  uGust: { value: 0.3 },
};

// Mismo campo de viento que wind.js (sin el perfil de altura).
export const WIND_GLSL = /* glsl */ `
vec2 windAt(vec2 p, float t) {
  float s = 1.0 + 0.28 * sin(p.x * 0.0021 + t * 0.11 + uWindP.x) * cos(p.y * 0.0017 - t * 0.07 + uWindP.y)
          + uGust * sin(t * 0.83 + p.x * 0.004 + uWindP.z) * sin(t * 0.31 - p.y * 0.003 + uWindP.w);
  float a = uWindTo + 0.32 * sin(p.y * 0.0013 + t * 0.05 + uWindP.y) + 0.18 * sin(p.x * 0.0024 - t * 0.08 + uWindP.w);
  float sp = uWindBase * max(0.05, s);
  return vec2(sin(a), -cos(a)) * sp;
}
`;

// Curva el mundo (la Tierra cae d²/2R desde el nido) y, si se pide, mece la vegetación con el viento.
export function patchMaterial(mat, { sway = 0 } = {}) {
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, U, { uSwayK: { value: sway } });
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
uniform vec2 uCurveCenter; uniform float uInvTwoR; uniform float uTime;
uniform float uWindBase; uniform float uWindTo; uniform vec4 uWindP; uniform float uGust; uniform float uSwayK;
${WIND_GLSL}`
      )
      .replace(
        '#include <project_vertex>',
        `vec4 mvPosition = vec4( transformed, 1.0 );
#ifdef USE_INSTANCING
  mvPosition = instanceMatrix * mvPosition;
#endif
vec4 wPos = modelMatrix * mvPosition;
if (uSwayK > 0.0) {
  float hgt = max(position.y, 0.0) * uSwayK;
  vec2 w = windAt(wPos.xz, uTime);
  float ph = dot(wPos.xz, vec2(0.13, 0.17));
  float s = 0.55 + 0.45 * sin(uTime * (1.3 + length(w) * 0.25) + ph);
  wPos.xz += w * hgt * s * 0.022;
}
vec2 dxz = wPos.xz - uCurveCenter;
wPos.y -= dot(dxz, dxz) * uInvTwoR;
mvPosition = viewMatrix * wPos;
gl_Position = projectionMatrix * mvPosition;`
      );
  };
  mat.customProgramCacheKey = () => 'nido-curve-' + (sway > 0 ? 's' + sway : '0');
  return mat;
}

export function skyMaterial(top, horizon, ground) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTop: { value: new THREE.Color(top) },
      uHorizon: { value: new THREE.Color(horizon) },
      uGround: { value: new THREE.Color(ground) },
      uSunDir: { value: new THREE.Vector3(0, 1, 0) },
      uSunColor: { value: new THREE.Color(0xffffff) },
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        gl_Position = p.xyww;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uTop; uniform vec3 uHorizon; uniform vec3 uGround; uniform vec3 uSunDir; uniform vec3 uSunColor;
      varying vec3 vDir;
      void main() {
        vec3 d = normalize(vDir);
        float h = d.y;
        vec3 col = mix(uHorizon, uTop, pow(clamp(h, 0.0, 1.0), 0.55));
        col = mix(col, uGround, smoothstep(0.0, -0.08, h));
        float sd = max(dot(d, normalize(uSunDir)), 0.0);
        col += uSunColor * (pow(sd, 900.0) * 18.0 + pow(sd, 18.0) * 0.35 + pow(sd, 4.0) * 0.08);
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    side: THREE.BackSide,
    depthWrite: false,
    depthTest: false,
    fog: false,
  });
}

// Post-proceso de la óptica: espejismo, foco (profundidad de campo por píxel),
// máscara circular del tubo y viñeteo.
export function opticMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: {
      tColor: { value: null },
      tDepth: { value: null },
      uLogFar: { value: 1 },
      uRes: { value: new THREE.Vector2(1, 1) },
      uTime: { value: 0 },
      uFocusInv: { value: 0 },
      uBlurScale: { value: 0 },
      uMirage: { value: 0 },
      uMirageDrift: { value: 0 },
      uScope: { value: 0 },
      uMaskR: { value: 0.46 },
      uDim: { value: 1 },
      uFlash: { value: 0 },
      uShake: { value: new THREE.Vector2() },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D tColor; uniform sampler2D tDepth;
      uniform float uLogFar; uniform vec2 uRes; uniform float uTime;
      uniform float uFocusInv; uniform float uBlurScale; uniform float uMirage; uniform float uMirageDrift;
      uniform float uScope; uniform float uMaskR; uniform float uDim; uniform float uFlash; uniform vec2 uShake;
      varying vec2 vUv;
      float linDepth(vec2 uv) {
        float d = texture2D(tDepth, uv).x;
        if (d >= 0.99999) return 1e6;
        return exp2(d * uLogFar) - 1.0;
      }
      void main() {
        vec2 uv = vUv + uShake;
        float dist = linDepth(uv);
        // Espejismo: ondas que corren con el viento cruzado (o hierven hacia arriba si no hay viento)
        if (uMirage > 0.0) {
          float m = uMirage * smoothstep(60.0, 500.0, dist);
          vec2 q = vec2(uv.x * uRes.x / uRes.y, uv.y);
          float t = uTime;
          float w1 = sin(q.y * 260.0 + t * 2.3 + sin(q.x * 40.0 - t * uMirageDrift * 3.0) * 2.2);
          float w2 = sin(q.y * 410.0 - t * 3.1 + q.x * 90.0 - t * uMirageDrift * 5.0);
          float boil = sin(q.x * 300.0 + t * 1.7) * sin(q.y * 180.0 - t * 4.0);
          uv += vec2(w1 * 0.7 + w2 * 0.3, boil * 0.5 + w1 * 0.25) * m / uRes;
        }
        // Foco: círculo de confusión según la distancia de cada píxel
        float coc = abs(uFocusInv - 1.0 / max(dist, 1.0)) * uBlurScale;
        coc = min(coc, 16.0);
        vec3 col = texture2D(tColor, uv).rgb;
        if (coc > 0.4) {
          vec3 acc = col; float wsum = 1.0;
          for (int i = 0; i < 16; i++) {
            float a = float(i) * 2.39996;
            float r = sqrt((float(i) + 0.5) / 16.0) * coc;
            vec2 o = vec2(cos(a), sin(a)) * r / uRes;
            acc += texture2D(tColor, uv + o).rgb; wsum += 1.0;
          }
          col = acc / wsum;
        }
        col *= uDim;
        col += vec3(uFlash);
        if (uScope > 0.5) {
          vec2 c = (vUv - 0.5) * vec2(uRes.x / uRes.y, 1.0);
          float r = length(c);
          float edge = smoothstep(uMaskR, uMaskR - 0.012, r);
          float vig = 1.0 - smoothstep(uMaskR * 0.55, uMaskR, r) * 0.55;
          // Leve aberración cromática en el borde del campo
          col *= vig;
          col = mix(vec3(0.0), col, edge);
        }
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    depthTest: false,
    depthWrite: false,
  });
}

// Textura suave redonda para polvo, humo y destellos.
export function softTexture(size = 64, hard = 0.0) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const x = c.getContext('2d');
  const g = x.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(Math.max(0.05, hard), 'rgba(255,255,255,0.85)');
  g.addColorStop(0.6, 'rgba(255,255,255,0.25)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g;
  x.fillRect(0, 0, size, size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function glintTexture(size = 128) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const x = c.getContext('2d');
  const h = size / 2;
  const g = x.createRadialGradient(h, h, 0, h, h, h);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.08, 'rgba(255,250,235,0.9)');
  g.addColorStop(0.3, 'rgba(255,240,210,0.18)');
  g.addColorStop(1, 'rgba(255,240,210,0)');
  x.fillStyle = g;
  x.fillRect(0, 0, size, size);
  x.globalCompositeOperation = 'lighter';
  x.fillStyle = 'rgba(255,250,240,0.55)';
  x.fillRect(0, h - 1, size, 2);
  x.fillRect(h - 1, 0, 2, size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
