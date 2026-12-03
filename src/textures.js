import * as THREE from 'three';
import { U } from './shaders.js';

// Texturas fotográficas (Poly Haven, CC0). Si alguna no carga, el juego sigue con las dibujadas por código.
const BASE = 'assets/tex/';
const SETS = {
  desierto: { ground: 'sand_01', rock: 'rock_face', scale: [3.0, 6.0] },
  selva: { ground: 'forrest_ground_01', rock: 'mossy_rock', scale: [3.4, 4.5] },
  urbano: { ground: 'asphalt_02', rock: 'rough_concrete', scale: [4.0, 3.0] },
};
const cache = {};

function loadImg(name) {
  return new Promise((res, rej) => {
    const im = new Image();
    im.onload = () => res(im);
    im.onerror = () => rej(new Error('no carga ' + name));
    im.src = BASE + name + '.jpg';
  });
}

function setup(t) {
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.NoColorSpace;
  t.anisotropy = 8;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.needsUpdate = true;
  return t;
}

// Divide la foto por su color promedio: queda como "detalle" que multiplica el color del terreno.
async function detail(name, mean = 0.5) {
  const key = name + mean;
  if (cache[key]) return cache[key];
  const im = await loadImg(name);
  const c = document.createElement('canvas');
  c.width = im.width; c.height = im.height;
  const x = c.getContext('2d', { willReadFrequently: true });
  x.drawImage(im, 0, 0);
  const d = x.getImageData(0, 0, c.width, c.height);
  const p = d.data;
  let r = 0, g = 0, b = 0;
  for (let i = 0; i < p.length; i += 16) { r += p[i]; g += p[i + 1]; b += p[i + 2]; }
  const n = p.length / 16;
  // promedio entre "por canal" y "gris": conserva algo del tinte propio de la foto
  const gray = (r + g + b) / (3 * n);
  const mr = (r / n + gray) / 2, mg = (g / n + gray) / 2, mb = (b / n + gray) / 2;
  const k = mean * 255;
  for (let i = 0; i < p.length; i += 4) {
    p[i] = Math.min(255, (p[i] / mr) * k);
    p[i + 1] = Math.min(255, (p[i + 1] / mg) * k);
    p[i + 2] = Math.min(255, (p[i + 2] / mb) * k);
  }
  x.putImageData(d, 0, 0);
  cache[key] = setup(new THREE.CanvasTexture(c));
  return cache[key];
}

async function plain(name) {
  if (cache[name]) return cache[name];
  const t = new THREE.Texture(await loadImg(name));
  cache[name] = setup(t);
  return cache[name];
}

let ticket = 0;
export async function loadBiomeTextures(biomeId, world) {
  const set = SETS[biomeId];
  const my = ++ticket;
  U.uTexOn.value = 0;
  try {
    const [ground, groundN, rock, wall, bark, barkN] = await Promise.all([
      detail(set.ground + '_diff'), plain(set.ground + '_nor'), detail(set.rock + '_diff'),
      detail('concrete_wall_008_diff'), detail('bark_brown_02_diff', 0.78), plain('bark_brown_02_nor'),
    ]);
    if (my !== ticket) return false; // cambió el terreno mientras cargaba
    U.tGround.value = ground;
    U.tGroundN.value = groundN;
    U.tRock.value = rock;
    U.tWall.value = wall;
    U.uTexScale.value.set(set.scale[0], set.scale[1]);
    U.uTexOn.value = 1;
    const trunk = world.mats.trunk;
    bark.repeat.set(2, 4);
    barkN.repeat.set(2, 4);
    trunk.map = bark;
    trunk.normalMap = barkN;
    trunk.normalScale = new THREE.Vector2(1.4, 1.4);
    trunk.needsUpdate = true;
    return true;
  } catch (e) {
    console.warn('Texturas fotográficas no disponibles:', e.message);
    return false;
  }
}
