// ─────────────────────────────────────────────────────────────────────────────
//  lib.js — utilitaires géométrie / matériaux / textures canvas
// ─────────────────────────────────────────────────────────────────────────────
import * as THREE from '../vendor/three.module.js';

// RNG déterministe (le rendu doit être identique d'une session à l'autre)
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ─── Canvas helpers ──────────────────────────────────────────────────────────
export function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
}

export function canvasTexture(canvas, { repeat = null, srgb = true, aniso = 8, filter = THREE.LinearFilter } = {}) {
  const t = new THREE.CanvasTexture(canvas);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = Math.min(aniso, 8);
  t.minFilter = filter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  if (repeat) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(repeat[0], repeat[1]);
  }
  t.needsUpdate = true;
  return t;
}

// Bruit fin, pour casser la platitude des surfaces peintes
export function addNoise(ctx, w, h, amount = 8, seed = 1) {
  const rand = mulberry32(seed);
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] === 0) continue;
    const n = (rand() - 0.5) * amount;
    d[i] = Math.max(0, Math.min(255, d[i] + n));
    d[i + 1] = Math.max(0, Math.min(255, d[i + 1] + n));
    d[i + 2] = Math.max(0, Math.min(255, d[i + 2] + n));
  }
  ctx.putImageData(img, 0, 0);
}

// ─── Formes extrudées ────────────────────────────────────────────────────────
// Profil 2D (x = Y vertical, y = Z horizontal) extrudé sur -X pour un montant,
//  ou sur +Y pour le galbe du toit.
export function extrudeShape(points, depth, { bevelThickness = 0.01, bevelSize = 0.01, bevelSegments = 2, curveSegments = 8 } = {}) {
  const shape = new THREE.Shape();
  points.forEach(([x, y], i) => (i === 0 ? shape.moveTo(x, y) : shape.lineTo(x, y)));
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth, bevelEnabled: bevelThickness > 0, bevelThickness, bevelSize,
    bevelSegments, curveSegments, steps: 1,
  });
  geo.computeVertexNormals();
  return geo;
}

// Profil arrondi d'un rectangle (montant de caisse / panneau)
export function roundedRectShape(w, h, r) {
  const s = new THREE.Shape();
  const x = -w / 2, y = -h / 2;
  s.moveTo(x + r, y);
  s.lineTo(x + w - r, y);
  s.quadraticCurveTo(x + w, y, x + w, y + r);
  s.lineTo(x + w, y + h - r);
  s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  s.lineTo(x + r, y + h);
  s.quadraticCurveTo(x, y + h, x, y + h - r);
  s.lineTo(x, y + r);
  s.quadraticCurveTo(x, y, x + r, y);
  return s;
}

// Panneau plat positionné par son centre, plan XY, face +Z
export function planeFromShape(shape, mat, { position = [0, 0, 0], rotation = [0, 0, 0] } = {}) {
  const geo = new THREE.ShapeGeometry(shape, 12);
  const m = new THREE.Mesh(geo, mat);
  m.position.set(...position);
  m.rotation.set(...rotation);
  return m;
}

export function box(w, h, d, mat, pos = [0, 0, 0]) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(...pos);
  return m;
}

export function cyl(rTop, rBot, h, seg, mat, pos = [0, 0, 0], rot = [0, 0, 0]) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(rTop, rBot, h, seg), mat);
  m.position.set(...pos);
  m.rotation.set(...rot);
  return m;
}

// ─── Matériaux ───────────────────────────────────────────────────────────────
export function matStd(color, opt = {}) {
  return new THREE.MeshStandardMaterial({
    color, roughness: 0.55, metalness: 0.05, ...opt,
  });
}

export function matPaint(color, opt = {}) {
  return new THREE.MeshStandardMaterial({
    color, roughness: 0.38, metalness: 0.12, ...opt,
  });
}

export function matSteel(opt = {}) {
  return new THREE.MeshStandardMaterial({
    color: 0xa8acad, roughness: 0.34, metalness: 0.88, ...opt,
  });
}

export function matPlastic(color, opt = {}) {
  return new THREE.MeshStandardMaterial({
    color, roughness: 0.62, metalness: 0.0, ...opt,
  });
}

// ─── Courbes de voie ────────────────────────────────────────────────────────
export function smoothstep(a, b, x) {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}
export const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
export const lerp = (a, b, t) => a + (b - a) * t;

// Interpolation douce d'une valeur avec un profil en S
export function sCurve(t) { return t * t * (3 - 2 * t); }

// ─── Texte canvas ────────────────────────────────────────────────────────────
export function fitText(ctx, text, maxWidth, startSize, font = 'bold', family = 'Helvetica, Arial, sans-serif') {
  let size = startSize;
  do {
    ctx.font = `${font} ${size}px ${family}`;
    if (ctx.measureText(text).width <= maxWidth) break;
    size -= 1;
  } while (size > 6);
  return size;
}

// Fusion simple de géométries non indexées (positions / normales / uv)
export function mergeSimple(geos) {
  const list = geos.map(g => (g.index ? g.toNonIndexed() : g));
  let total = 0;
  for (const g of list) total += g.attributes.position.count;
  const pos = new Float32Array(total * 3);
  const nor = new Float32Array(total * 3);
  const uv = new Float32Array(total * 2);
  let o = 0;
  for (const g of list) {
    pos.set(g.attributes.position.array, o * 3);
    if (g.attributes.normal) nor.set(g.attributes.normal.array, o * 3);
    if (g.attributes.uv) uv.set(g.attributes.uv.array, o * 2);
    o += g.attributes.position.count;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  out.computeBoundingSphere();
  return out;
}

// Rendu d'un canvas en data URL (debug / captures)
export function canvasToDataURL(c) { return c.toDataURL('image/png'); }

// Clone un matériau en répétant sa texture (pour les grandes surfaces)
const _matClones = new Map();
export function tiled(mat, rx, ry) {
  const key = mat.uuid + '|' + rx + '|' + ry;
  if (_matClones.has(key)) return _matClones.get(key);
  const m = mat.clone();
  if (mat.map) {
    m.map = mat.map.clone();
    m.map.needsUpdate = true;
    m.map.wrapS = m.map.wrapT = THREE.RepeatWrapping;
    m.map.repeat.set(rx, ry);
  }
  _matClones.set(key, m);
  return m;
}
