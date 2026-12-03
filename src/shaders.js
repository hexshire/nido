import * as THREE from 'three';

// Uniformes compartidos por todos los materiales del mundo y por el cielo.
export const U = {
  uCurveCenter: { value: new THREE.Vector2(0, 0) },
  uInvTwoR: { value: 0 }, // 1/(2R); 0 = sin curvatura (mapa táctico)
  uTime: { value: 0 },
  uWindBase: { value: 3 },
  uWindTo: { value: 0 },
  uWindP: { value: new THREE.Vector4() },
  uGust: { value: 0.3 },
  // atmósfera
  uSunDir: { value: new THREE.Vector3(0, 1, 0) },
  uSunCol: { value: new THREE.Color(0xffffff) },
  uFogCol: { value: new THREE.Color(0xcccccc) },
  uSunFog: { value: new THREE.Color(0xffe0b0) }, // color de la bruma mirando hacia el sol
  uFogDensity: { value: 0.0002 },
  uFogBase: { value: 0 },
  uFogHeightK: { value: 0.003 },
  uCloudCover: { value: 0.3 },
  uCloudOff: { value: new THREE.Vector2() },
  uBump: { value: 0.35 },
  uStrata: { value: 1 },
  uSkyTop: { value: new THREE.Color(0x4f86c4) },
  // sombra del sol horneada una vez para todo el mapa
  tSunDepth: { value: null },
  uSunMat: { value: new THREE.Matrix4() },
  uSunBias: { value: new THREE.Vector3(0.001, 1 / 4096, 0) }, // sesgo, tamaño de texel, activa
  // texturas fotográficas (se cargan aparte; uTexOn = 0 mientras no estén)
  tGround: { value: null },
  tGroundN: { value: null },
  tRock: { value: null },
  tWall: { value: null },
  uTexOn: { value: 0 },
  uTexScale: { value: new THREE.Vector2(3, 5) }, // metros por repetición: suelo, roca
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

// Ruido y nubes: lo comparten el cielo (para dibujarlas) y el suelo (para sus sombras).
const NOISE_GLSL = /* glsl */ `
float hash21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash21(i), b = hash21(i + vec2(1.0, 0.0)), c = hash21(i + vec2(0.0, 1.0)), d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
float fbm4(vec2 p) {
  float s = 0.0, a = 0.5;
  for (int i = 0; i < 4; i++) { s += a * vnoise(p); p = p * 2.03 + 17.1; a *= 0.5; }
  return s;
}
float cloudD(vec2 xz) {
  vec2 q = xz * 0.00035 + uCloudOff;
  float n = fbm4(q) + 0.3 * vnoise(q * 4.3 + 3.7);
  float th = mix(0.86, 0.5, uCloudCover);
  return smoothstep(th, th + 0.2, n);
}
`;

const ATMOS_UNIFORMS = /* glsl */ `
uniform vec3 uSunDir; uniform vec3 uSunCol; uniform vec3 uFogCol; uniform vec3 uSunFog;
uniform float uFogDensity; uniform float uFogBase; uniform float uFogHeightK;
uniform float uCloudCover; uniform vec2 uCloudOff; uniform float uBump; uniform float uTime;
uniform float uStrata; uniform vec3 uSkyTop;
`;

const FRAG_PARS = /* glsl */ `
${ATMOS_UNIFORMS}
varying vec3 vWPos; varying float vShade;
${NOISE_GLSL}
float bumpH(vec2 p) { return vnoise(p * 1.3) * 0.5 + vnoise(p * 4.1) * 0.25 + vnoise(p * 13.0) * 0.1; }
uniform sampler2D tGround; uniform sampler2D tGroundN; uniform sampler2D tRock; uniform sampler2D tWall;
uniform float uTexOn; uniform vec2 uTexScale;
uniform sampler2D tSunDepth; uniform mat4 uSunMat; uniform vec3 uSunBias; uniform vec2 uCurveCenter;
// Sombra del sol: mapa de profundidad visto desde el sol, con 5 muestras para suavizar el borde.
float sunShadow(vec3 wp) {
  if (uSunBias.z < 0.5) return 1.0;
  vec4 sc = uSunMat * vec4(wp, 1.0);
  vec3 sp = sc.xyz * 0.5 + 0.5;
  if (sp.x < 0.002 || sp.x > 0.998 || sp.y < 0.002 || sp.y > 0.998 || sp.z > 1.0) return 1.0;
  float z = sp.z - uSunBias.x;
  float t = uSunBias.y;
  float sh = step(z, texture2D(tSunDepth, sp.xy).r);
  sh += step(z, texture2D(tSunDepth, sp.xy + vec2(t, t * 0.6)).r);
  sh += step(z, texture2D(tSunDepth, sp.xy + vec2(-t, -t * 0.6)).r);
  sh += step(z, texture2D(tSunDepth, sp.xy + vec2(-t * 0.6, t)).r);
  sh += step(z, texture2D(tSunDepth, sp.xy + vec2(t * 0.6, -t)).r);
  return sh * 0.2;
}
`;

const FRAG_COLOR = /* glsl */ `
{
  diffuseColor.rgb *= vShade;
  float dCam = length(vWPos - cameraPosition);
  #ifdef KIND_TERRAIN
    // manchas grandes, granos medianos y arena fina que solo se ve de cerca
    float n1 = fbm4(vWPos.xz * 0.045);
    diffuseColor.rgb *= 0.84 + 0.34 * n1;
    if (uTexOn > 0.5) {
      // foto del suelo a dos escalas (de cerca y de lejos, para que no se note la repetición)
      // y foto de roca en las pendientes
      vec3 gN = normalize((vec4(normalize(vNormal), 0.0) * viewMatrix).xyz);
      float farMix = smoothstep(35.0, 380.0, dCam);
      vec2 uvA = vWPos.xz / uTexScale.x;
      vec3 tF = mix(texture2D(tGround, uvA).rgb, texture2D(tGround, uvA / 9.3 + 0.37).rgb, farMix);
      vec2 uvR = vec2(vWPos.x + vWPos.z, vWPos.y * 1.6 + (vWPos.x - vWPos.z) * 0.35) / uTexScale.y;
      vec3 tR = mix(texture2D(tRock, uvR).rgb, texture2D(tRock, uvR / 7.7 + 0.21).rgb, farMix);
      float rockK = smoothstep(0.2, 0.45, 1.0 - gN.y) * step(0.01, uStrata);
      diffuseColor.rgb *= mix(tF, tR, rockK) * 2.0;
    } else {
      float n2 = vnoise(vWPos.xz * 1.7);
      float n3 = vnoise(vWPos.xz * 9.0);
      float midK = 1.0 - smoothstep(150.0, 800.0, dCam);
      float nearK = 1.0 - smoothstep(15.0, 80.0, dCam);
      diffuseColor.rgb *= 1.0 + (n2 - 0.5) * 0.24 * midK + (n3 - 0.5) * 0.2 * nearK;
    }
  #endif
  #if defined(KIND_TRUNK) && !defined(USE_MAP)
    float bk = vnoise(vec2((vWPos.x + vWPos.z) * 11.0, vWPos.y * 1.4)) * 0.7 + vnoise(vec2((vWPos.x - vWPos.z) * 5.0, vWPos.y * 6.0)) * 0.3;
    diffuseColor.rgb *= 0.6 + 0.66 * bk;
  #endif
  #ifdef KIND_ROCK
    vec2 rk = vWPos.xz * 2.3 + vWPos.y * vec2(1.7, 1.1);
    if (uTexOn > 0.5) {
      // foto de roca proyectada por los tres ejes, mezclada según hacia dónde mira la cara
      vec3 rN = abs(normalize((vec4(normalize(vNormal), 0.0) * viewMatrix).xyz));
      rN /= (rN.x + rN.y + rN.z);
      float sR = uTexScale.y * 0.45;
      vec3 tr = texture2D(tRock, vWPos.zy / sR).rgb * rN.x + texture2D(tRock, vWPos.xz / sR).rgb * rN.y + texture2D(tRock, vWPos.xy / sR).rgb * rN.z;
      diffuseColor.rgb *= tr * 2.0 * (0.85 + 0.3 * fbm4(rk * 0.3));
    } else {
      diffuseColor.rgb *= 0.68 + 0.6 * fbm4(rk * 0.6);
    }
    diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.78, 0.84, 0.7), smoothstep(0.55, 0.8, vnoise(rk * 0.21)) * 0.5);
  #endif
  #ifdef KIND_WATER
    vec3 vdW = normalize(vWPos - cameraPosition);
    vec2 rp = vWPos.xz * 0.3 + uTime * vec2(0.07, 0.045);
    float r1 = vnoise(rp), r2 = vnoise(rp * 2.7 - uTime * 0.12);
    vec3 wn = normalize(vec3((r1 - 0.5) * 0.22 + (r2 - 0.5) * 0.1, 1.0, (r2 - 0.5) * 0.22 + (r1 - 0.5) * 0.1));
    vec3 rd = reflect(vdW, wn);
    float fres = pow(1.0 - max(dot(wn, -vdW), 0.0), 4.0);
    float sdW = max(dot(rd, uSunDir), 0.0);
    vec3 skyc = mix(uFogCol, uSunFog, pow(sdW, 6.0) * 0.65);
    float refl = clamp(0.06 + fres * 0.92, 0.0, 1.0);
    diffuseColor.rgb *= 1.0 - refl;
    totalEmissiveRadiance += skyc * vec3(0.72, 0.84, 0.9) * refl * 0.46 + uSunCol * pow(sdW, 260.0) * 3.0;
    diffuseColor.a = mix(0.8, 0.98, fres);
  #endif
  // sombra de las nubes: se proyecta siguiendo la dirección del sol
  float cs = cloudD(vWPos.xz + uSunDir.xz / max(uSunDir.y, 0.12) * (1500.0 - vWPos.y));
  diffuseColor.rgb *= mix(1.0, 0.66, cs);
  // sombras largas de árboles, edificios y lomas; cerca del nido las hace el mapa de sombras fino
  float farK = smoothstep(48.0, 78.0, distance(vWPos.xz, uCurveCenter));
  float ss = mix(1.0, sunShadow(vWPos), farK);
  #if defined(KIND_CANOPY) || defined(KIND_SHRUB) || defined(KIND_GRASS)
    diffuseColor.rgb *= mix(0.74, 1.0, ss) * 1.25; // el follaje se sombrea a sí mismo: sombra más suave
  #else
    diffuseColor.rgb *= mix(0.5, 1.0, ss);
  #endif
  #if defined(KIND_CANOPY) || defined(KIND_SHRUB) || defined(KIND_GRASS)
    // las hojas dejan pasar la luz cuando el sol está detrás
    float back = pow(max(dot(normalize(vWPos - cameraPosition), uSunDir), 0.0), 3.0);
    totalEmissiveRadiance += diffuseColor.rgb * uSunCol * back * 0.4 * ss * (1.0 - cs * 0.7);
  #endif
}
`;

const FRAG_BUMP = /* glsl */ `
#ifdef KIND_TERRAIN
{
  float dB = length(vWPos - cameraPosition);
  float kB = (1.0 - smoothstep(30.0, 240.0, dB)) * uBump;
  // vetas de roca en las pendientes (la normal todavía es la del terreno, sin el relieve fino)
  vec3 wN0 = normalize((vec4(normal, 0.0) * viewMatrix).xyz);
  float steep = smoothstep(0.16, 0.42, 1.0 - wN0.y) * uStrata;
  if (steep > 0.01) {
    float band = vnoise(vec2(vWPos.y * 1.3, 7.3)) * 0.6 + vnoise(vec2(vWPos.y * 4.7 + vnoise(vWPos.xz * 0.2) * 2.0, 1.7)) * 0.4;
    diffuseColor.rgb *= mix(1.0, 0.62 + 0.62 * band, steep);
  }
  if (kB > 0.005) {
    vec3 off;
    if (uTexOn > 0.5) {
      vec3 nt = texture2D(tGroundN, vWPos.xz / uTexScale.x).xyz * 2.0 - 1.0;
      off = vec3(nt.x, 0.0, -nt.y) * kB * 2.2;
    } else {
      vec2 pB = vWPos.xz; float eB = 0.1;
      float h0 = bumpH(pB), hx = bumpH(pB + vec2(eB, 0.0)), hz = bumpH(pB + vec2(0.0, eB));
      off = vec3(-(hx - h0) / eB, 0.0, -(hz - h0) / eB) * kB;
    }
    normal = normalize(normal + (viewMatrix * vec4(off, 0.0)).xyz);
  }
}
#endif
#ifdef KIND_ROCK
{
  float kR = 1.0 - smoothstep(60.0, 420.0, length(vWPos - cameraPosition));
  if (kR > 0.01) {
    vec2 pR = vWPos.xz * 2.3 + vWPos.y * vec2(1.7, 1.1); float eR = 0.08;
    float h0 = bumpH(pR), hx = bumpH(pR + vec2(eR, 0.0)), hz = bumpH(pR + vec2(0.0, eR));
    vec3 off = vec3(-(hx - h0) / eR, 0.0, -(hz - h0) / eR) * 0.6 * kR;
    normal = normalize(normal + (viewMatrix * vec4(off, 0.0)).xyz);
  }
}
#endif
#ifdef KIND_BUILDING
{
  vec3 wN = normalize((vec4(normal, 0.0) * viewMatrix).xyz);
  float wall = step(abs(wN.y), 0.5);
  float along = dot(vWPos.xz, vec2(wN.z, -wN.x));
  // vidrios: los píxeles oscuros de las ventanas reflejan el cielo y destellan con el sol
  float lum = dot(diffuseColor.rgb, vec3(0.3333));
  float glass = (1.0 - smoothstep(0.012, 0.05, lum)) * wall;
  if (glass > 0.01) {
    vec3 vdB = normalize(vWPos - cameraPosition);
    vec3 rdB = reflect(vdB, wN);
    float fr = 0.22 + 0.78 * pow(1.0 - max(dot(-vdB, wN), 0.0), 3.0);
    float sdB = max(dot(rdB, uSunDir), 0.0);
    vec3 skyc = mix(mix(uFogCol, uSunFog, pow(sdB, 6.0) * 0.65), uSkyTop, clamp(rdB.y * 1.6, 0.0, 1.0));
    float whole = smoothstep(0.3, 0.5, vnoise(vec2(along * 0.25, vWPos.y * 0.3) + 11.0)); // tramos con vidrios rotos
    totalEmissiveRadiance += (skyc * fr * 0.6 + uSunCol * pow(sdB, 90.0) * 4.0) * glass * whole;
  }
  if (uTexOn > 0.5) {
    // foto de hormigón: en paredes sigue el muro, en techos el piso
    vec3 tw = mix(texture2D(tWall, vWPos.xz / 3.4).rgb, texture2D(tWall, vec2(along, vWPos.y) / 3.4).rgb, wall);
    diffuseColor.rgb *= mix(tw * 2.0, vec3(1.0), glass);
  }
  // mugre: chorreado en las paredes y manchas en los techos
  float streak = vnoise(vec2(along * 0.9, vWPos.y * 0.11)) * 0.65 + vnoise(vec2(along * 0.15, vWPos.y * 0.6)) * 0.35;
  diffuseColor.rgb *= mix(1.0, 0.74 + 0.4 * streak, wall);
  diffuseColor.rgb *= mix(1.0, 0.78 + 0.34 * vnoise(vWPos.xz * 0.33), step(0.5, wN.y));
}
#endif
`;

// Bruma: más densa abajo y teñida por el sol cuando mirás hacia él.
const FRAG_FOG = /* glsl */ `
{
  vec3 toP = vWPos - cameraPosition;
  float dF = length(toP);
  float hk = exp(-max(vWPos.y - uFogBase, 0.0) * uFogHeightK);
  float fd = dF * uFogDensity * mix(0.55, 1.0, hk);
  float fogF = 1.0 - exp(-fd * fd);
  float sunAmt = pow(max(dot(toP / max(dF, 0.001), uSunDir), 0.0), 6.0);
  gl_FragColor.rgb = mix(gl_FragColor.rgb, mix(uFogCol, uSunFog, sunAmt * 0.65), fogF);
}
`;

// Curva el mundo (la Tierra cae d²/2R desde el nido), mece la vegetación y agrega
// sombreado según el tipo: 'solid', 'terrain', 'canopy', 'shrub', 'grass' o 'water'.
export function patchMaterial(mat, { sway = 0, kind = 'solid' } = {}) {
  mat.fog = false; // la bruma la hace este parche
  mat.defines = { ...(mat.defines || {}), ['KIND_' + kind.toUpperCase()]: '' };
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, U, { uSwayK: { value: sway } });
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
uniform vec2 uCurveCenter; uniform float uInvTwoR; uniform float uTime;
uniform float uWindBase; uniform float uWindTo; uniform vec4 uWindP; uniform float uGust; uniform float uSwayK;
varying vec3 vWPos; varying float vShade;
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
vWPos = wPos.xyz;
vShade = 1.0;
#ifdef KIND_CANOPY
  vShade = mix(0.5, 1.16, smoothstep(-0.9, 0.9, position.y));
#endif
#ifdef KIND_SHRUB
  vShade = mix(0.55, 1.14, smoothstep(-0.6, 0.8, position.y));
#endif
#ifdef KIND_GRASS
  vShade = mix(0.42, 1.2, clamp(position.y, 0.0, 1.0));
#endif
#ifdef KIND_ROCK
  vShade = mix(0.6, 1.08, smoothstep(-0.8, 0.5, position.y));
#endif
vec2 dxz = wPos.xz - uCurveCenter;
wPos.y -= dot(dxz, dxz) * uInvTwoR;
mvPosition = viewMatrix * wPos;
gl_Position = projectionMatrix * mvPosition;`
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${FRAG_PARS}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${FRAG_COLOR}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${FRAG_BUMP}`)
      .replace('#include <fog_fragment>', FRAG_FOG);
  };
  mat.customProgramCacheKey = () => `nido2-${kind}-${sway}`;
  return mat;
}

// Cielo: degradé con bruma hacia el horizonte, disco y halo del sol, y nubes que se mueven con el viento.
export function skyMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTop: { value: new THREE.Color(0x4f86c4) },
      uSunDir: U.uSunDir, uSunCol: U.uSunCol, uFogCol: U.uFogCol, uSunFog: U.uSunFog,
      uFogDensity: U.uFogDensity, uFogBase: U.uFogBase, uFogHeightK: U.uFogHeightK,
      uCloudCover: U.uCloudCover, uCloudOff: U.uCloudOff, uBump: U.uBump, uTime: U.uTime,
      uStrata: U.uStrata, uSkyTop: U.uSkyTop,
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        gl_Position = p.xyww;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uTop;
      ${ATMOS_UNIFORMS}
      varying vec3 vDir;
      ${NOISE_GLSL}
      void main() {
        vec3 d = normalize(vDir);
        float sd = max(dot(d, uSunDir), 0.0);
        vec3 hor = mix(uFogCol, uSunFog, pow(sd, 6.0) * 0.65);
        float h = max(d.y, 0.0);
        vec3 col = mix(hor, uTop, pow(h, 0.48));
        col = mix(col, uTop * 0.7, smoothstep(0.3, 1.0, h) * 0.55);
        col += uSunCol * (pow(sd, 1500.0) * 40.0 + pow(sd, 80.0) * 0.5 + pow(sd, 9.0) * 0.14);
        if (d.y > 0.012) {
          float t = 1500.0 / d.y;
          vec2 xz = cameraPosition.xz + d.xz * t;
          float dens = cloudD(xz);
          if (dens > 0.001) {
            float toSun = cloudD(xz + uSunDir.xz * 320.0);
            float lit = 1.0 - toSun * 0.6;
            vec3 litC = mix(vec3(1.0), uSunCol, 0.55) * 1.12;
            vec3 shadeC = mix(uFogCol, uTop, 0.4) * 0.66;
            vec3 cl = mix(shadeC, litC, lit) + uSunCol * pow(sd, 12.0) * 0.45 * (1.0 - dens);
            float fade = exp(-t * 0.00007);
            col = mix(col, mix(hor, cl, fade), dens * 0.94);
          }
        }
        if (d.y > 0.03) {
          // cirros: capa alta, fina y estirada
          float t2 = 7000.0 / d.y;
          vec2 q2 = (cameraPosition.xz + d.xz * t2) * vec2(0.00006, 0.00019) + uCloudOff * 0.35 + 40.0;
          float ci = fbm4(q2) * 0.75 + vnoise(q2 * 5.0) * 0.25;
          float cirr = smoothstep(0.5, 0.78, ci) * exp(-t2 * 0.000025) * 0.42;
          col = mix(col, mix(vec3(1.0), uSunCol, 0.6) * 1.05, cirr);
        }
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

// Post-proceso: espejismo y foco de la óptica, máscara del tubo con aberración cromática,
// resplandor del sol, corrección de color, viñeteo y grano.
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
      uSunUv: { value: new THREE.Vector3(0.5, 0.5, 0) },
      uSunCol: U.uSunCol,
      uFx: { value: 1 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D tColor; uniform sampler2D tDepth;
      uniform float uLogFar; uniform vec2 uRes; uniform float uTime;
      uniform float uFocusInv; uniform float uBlurScale; uniform float uMirage; uniform float uMirageDrift;
      uniform float uScope; uniform float uMaskR; uniform float uDim; uniform float uFlash; uniform vec2 uShake;
      uniform vec3 uSunUv; uniform vec3 uSunCol; uniform float uFx;
      varying vec2 vUv;
      float linDepth(vec2 uv) {
        float d = texture2D(tDepth, uv).x;
        if (d >= 0.99999) return 1e6;
        return exp2(d * uLogFar) - 1.0;
      }
      float hash(vec2 p) { p = fract(p * vec2(443.897, 441.423)); p += dot(p, p + 19.19); return fract(p.x * p.y); }
      void main() {
        vec2 uv = vUv + uShake;
        float aspect = uRes.x / uRes.y;
        float dist = linDepth(uv);
        // Espejismo: ondas que corren con el viento cruzado (o hierven hacia arriba si no hay viento)
        if (uMirage > 0.0) {
          float m = uMirage * smoothstep(60.0, 500.0, dist);
          vec2 q = vec2(uv.x * aspect, uv.y);
          float t = uTime;
          float w1 = sin(q.y * 260.0 + t * 2.3 + sin(q.x * 40.0 - t * uMirageDrift * 3.0) * 2.2);
          float w2 = sin(q.y * 410.0 - t * 3.1 + q.x * 90.0 - t * uMirageDrift * 5.0);
          float boil = sin(q.x * 300.0 + t * 1.7) * sin(q.y * 180.0 - t * 4.0);
          uv += vec2(w1 * 0.7 + w2 * 0.3, boil * 0.5 + w1 * 0.25) * m / uRes;
        }
        vec2 cc = vUv - 0.5;
        float rr = length(cc * vec2(aspect, 1.0));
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
        } else if (uScope > 0.5) {
          // aberración cromática del vidrio, crece hacia el borde del campo
          float ca = rr * rr * 0.012;
          col.r = texture2D(tColor, uv + cc * ca).r;
          col.b = texture2D(tColor, uv - cc * ca).b;
        }
        // Resplandor del sol en el lente
        if (uSunUv.z > 0.001 && uFx > 0.5) {
          float open = step(0.99999, texture2D(tDepth, clamp(uSunUv.xy, 0.002, 0.998)).x);
          vec2 dv = (vUv - uSunUv.xy) * vec2(aspect, 1.0);
          float dd = length(dv);
          float halo = exp(-dd * 6.0) * 0.5 + exp(-dd * 28.0) * 0.8 + exp(-abs(dv.y) * 110.0) * exp(-abs(dv.x) * 3.2) * 0.3;
          col += uSunCol * halo * uSunUv.z * mix(0.25, 1.0, open);
        }
        col *= uDim;
        col += vec3(uFlash);
        // Color: algo más de contraste y saturación, sombras apenas frías
        if (uFx > 0.5) {
          float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
          col = mix(vec3(l), col, 1.07);
          col = pow(max(col, 0.0) / 0.18, vec3(1.07)) * 0.18;
          col += (1.0 - smoothstep(0.0, 0.25, l)) * vec3(-0.003, 0.0, 0.006);
        }
        if (uScope > 0.5) {
          float edge = smoothstep(uMaskR, uMaskR - 0.012, rr);
          float vig = 1.0 - smoothstep(uMaskR * 0.5, uMaskR, rr) * 0.6;
          col *= vig;
          col = mix(vec3(0.0), col, edge);
        } else {
          col *= 1.0 - 0.3 * pow(rr / 0.95, 2.4);
        }
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        if (uFx > 0.5) gl_FragColor.rgb += (hash(vUv * uRes + fract(uTime) * 91.7) - 0.5) * 0.022;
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
