// ─────────────────────────────────────────────────────────────────────────────
//  train.js — modèle 3D du VAL 206 (2 motrices), fidèle aux cotes réelles
//  • caisse utile 12,40 m — 2,06 m de large — 3,25 m de haut — plancher 0,95 m
//  • 3 portes par caisse et par face → 12 portes sur la rame, 6 par face
//  • 4 bogies mono-essieux, pneus Ø 472 mm, galets de guidage horizontaux
//  • galbe de toit et nez obtenus par lissage (loft) de sections transversales
//  Repère local : X = sens de la marche (nez à +X), Y = haut, Z = gauche
// ─────────────────────────────────────────────────────────────────────────────
import * as THREE from '../vendor/three.module.js';
import { VAL206 as V } from './config.js';
import { makeCanvas, canvasTexture, addNoise, mulberry32 } from './lib.js';
import { paintTex, brushedSteelTex, trainFloorTex, seatFabricTex } from './textures.js';

const C = V.colors;
const hex = n => '#' + n.toString(16).padStart(6, '0');

// ─── Constantes de forme ────────────────────────────────────────────────────
const HALF = V.bodyLength / 2;            // 6.20 m
const NOSE_START = HALF - 1.55;           // début du galbe avant
const WS = 2.86;                          // haut de vitre / bas du bandeau supérieur
export const WALL_TOP = 2.86;
export const BODY_BOTTOM = 0.80;
// Baies : l'allège est à 0,77 m au-dessus du plancher (le haut de vitre
// passe au-dessus de l'œil d'un adulte debout, comme dans la rame réelle)
export const GLASS_Y0 = 1.72;
export const GLASS_Y1 = 2.74;
const ROOF_R = [0.62, 0.40];              // demi-axes du galbe de toit (z, y)

// Demi-largeur de caisse à l'abscisse x (rétrécissement du nez)
export function halfWidthAt(x) {
  const a = Math.abs(x);
  if (a <= NOSE_START) return V.halfWidth;
  const t = Math.min(1, (a - NOSE_START) / (HALF - NOSE_START));
  const s = t * t * (3 - 2 * t);
  return V.halfWidth - 0.15 * s;
}
// Hauteur du plat de toit
export function topAt(x) {
  const a = Math.abs(x);
  if (a <= NOSE_START) return V.roofFlatTop;
  const t = Math.min(1, (a - NOSE_START) / (HALF - NOSE_START));
  const s = t * t * (3 - 2 * t);
  return V.roofFlatTop - 0.36 * s;
}
// Hauteur d'épaulement (naissance du galbe)
export function shoulderAt(x) {
  const a = Math.abs(x);
  if (a <= NOSE_START) return WS + 0.02;
  const t = Math.min(1, (a - NOSE_START) / (HALF - NOSE_START));
  const s = t * t * (3 - 2 * t);
  return WS + 0.02 - 0.10 * s;
}

// ─── Cache géométries / matériaux ──────────────────────────────────────────
const TEXCACHE = new Map();
const GEOCACHE = new Map();
const MATCACHE = new Map();
const tex = (k, fn) => { if (!TEXCACHE.has(k)) TEXCACHE.set(k, fn()); return TEXCACHE.get(k); };
const geo = (k, fn) => { if (!GEOCACHE.has(k)) GEOCACHE.set(k, fn()); return GEOCACHE.get(k); };
const mat = (k, fn) => { if (!MATCACHE.has(k)) MATCACHE.set(k, fn()); return MATCACHE.get(k); };

// ─── Fusion de géométries ───────────────────────────────────────────────────
export function mergeGeos(geos) {
  const list = geos.map(g => (g.index ? g.toNonIndexed() : g));
  let total = 0;
  for (const g of list) total += g.attributes.position.count;
  const pos = new Float32Array(total * 3);
  const nor = new Float32Array(total * 3);
  const uv = new Float32Array(total * 2);
  let o = 0;
  for (const g of list) {
    const p = g.attributes.position, n = g.attributes.normal, u = g.attributes.uv;
    pos.set(p.array, o * 3);
    if (n) nor.set(n.array, o * 3);
    if (u) uv.set(u.array, o * 2);
    o += p.count;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  out.computeBoundingSphere();
  return out;
}

// Fusionne les enfants statiques d'un groupe, par matériau (draw calls réduits)
export function mergeStatic(group) {
  const dynamics = new Set();
  group.traverse(o => { if (o.userData && o.userData.dynamic) dynamics.add(o); });
  const hasDynamicAncestor = (o) => {
    let p = o.parent;
    while (p && p !== group) { if (dynamics.has(p)) return true; p = p.parent; }
    return false;
  };
  group.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(group.matrixWorld).invert();
  const collected = [];
  group.traverse(o => {
    if (!o.isMesh) return;
    // les InstancedMesh portent leurs instances dans un attribut : on ne peut
    // pas les fusionner sans perdre les matrices d'instance
    if (o.isInstancedMesh) return;
    if (o.userData && o.userData.keep) return;
    if (hasDynamicAncestor(o) || dynamics.has(o)) return;
    if (o.material && o.material.transparent && o.material.userData && o.material.userData.noMerge) return;
    collected.push(o);
  });
  const byMat = new Map();
  for (const m of collected) {
    const g = m.geometry.clone();
    const mtx = new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld);
    g.applyMatrix4(mtx);
    if (!byMat.has(m.material)) byMat.set(m.material, []);
    byMat.get(m.material).push(g);
    m.parent && m.parent.remove(m);
  }
  for (const [material, geos] of byMat) {
    const merged = new THREE.Mesh(mergeGeos(geos), material);
    merged.castShadow = !(material.transparent || material.isMeshPhysicalMaterial);
    merged.receiveShadow = true;
    merged.frustumCulled = false;
    group.add(merged);
  }
  return group;
}

// ─── Loft ──────────────────────────────────────────────────────────────────
function loft(xs, profileFn, uvFn) {
  const profiles = xs.map(profileFn);
  const M = profiles[0].length, N = profiles.length;
  const pos = [], uv = [], idx = [];
  const cum = [0];
  for (let j = 1; j < M; j++) {
    const a = profiles[0][j - 1], b = profiles[0][j];
    cum.push(cum[j - 1] + Math.hypot(b[0] - a[0], b[1] - a[1]));
  }
  const tot = cum[M - 1] || 1;
  for (let i = 0; i < N; i++) {
    for (let j = 0; j < M; j++) {
      const [z, y] = profiles[i][j];
      pos.push(xs[i], y, z);
      if (uvFn) uv.push(...uvFn(xs[i], cum[j] / tot));
      else uv.push(i / (N - 1), cum[j] / tot);
    }
  }
  for (let i = 0; i < N - 1; i++) {
    for (let j = 0; j < M - 1; j++) {
      const a = i * M + j, b = a + 1, c = (i + 1) * M + j, d = c + 1;
      idx.push(a, b, c, b, d, c);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// ─── TEXTURES ──────────────────────────────────────────────────────────────

// Panneau bas de caisse (0,72 → 1,70 m) : vert + liseré rouge/jaune + décalcos
function lowerPanelTexture(carNumber) {
  return tex('lower' + carNumber, () => {
    const W = 1024, H = 256;                  // 12,40 m × 0,82 m
    const yTop = 1.72, yBot = 0.80;
    const c = makeCanvas(W, H);
    const ctx = c.getContext('2d');
    const mToPx = W / V.bodyLength;
    const yToPx = y => H * (1 - (y - yBot) / (yTop - yBot));
    const band = (y0, y1, col) => {
      ctx.fillStyle = col;
      ctx.fillRect(0, yToPx(y1), W, Math.max(1, yToPx(y0) - yToPx(y1)));
    };
    // blanc cassé
    ctx.fillStyle = hex(C.body); ctx.fillRect(0, 0, W, H);
    // vert bouteille
    band(0.80, 1.10, '#17401e');
    band(1.10, 1.28, '#1a4923');
    // liseré du bas de caisse : larges plages rouges aux deux extrémités
    // (comme sur le sprite d'origine), pas de jaune au milieu des caisses
    const xRed = 3.05;
    for (let x = 0; x < W; x += 1) {
      const xm = Math.abs((x / W - 0.5) * V.bodyLength);
      if (xm > xRed) { ctx.fillStyle = hex(C.red); ctx.fillRect(x, yToPx(1.44), 1, yToPx(1.28) - yToPx(1.44)); }
    }
    // léger reflet
    const sheen = ctx.createLinearGradient(0, 0, 0, yToPx(1.44));
    sheen.addColorStop(0, 'rgba(255,255,255,0.12)');
    sheen.addColorStop(0.8, 'rgba(255,255,255,0)');
    sheen.addColorStop(1, 'rgba(0,0,0,0.12)');
    ctx.fillStyle = sheen; ctx.fillRect(0, 0, W, yToPx(1.44));
    // ombre portée dans les embrasures de portes
    doorCenters.forEach(dc => {
      const x0 = W / 2 + (dc - V.doorWidth / 2) * mToPx;
      const x1 = W / 2 + (dc + V.doorWidth / 2) * mToPx;
      ctx.fillStyle = 'rgba(0,0,0,0.42)';
      ctx.fillRect(x0, 0, x1 - x0, H);
    });
    // joints de panneaux
    ctx.strokeStyle = 'rgba(60,64,62,0.28)'; ctx.lineWidth = 1.5;
    for (let x = 0; x < W; x += 1.55 * mToPx) {
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke();
    }
    // points de levage (triangles jaunes sur la jupe)
    [-5.3, -2.65, 0, 2.65, 5.3].forEach(j => {
      const x = W / 2 + j * mToPx, y = yToPx(0.90);
      ctx.fillStyle = '#e2c22f';
      ctx.beginPath(); ctx.moveTo(x, y - 7); ctx.lineTo(x + 7, y + 4); ctx.lineTo(x - 7, y + 4);
      ctx.closePath(); ctx.fill();
    });
    // numéro de caisse près du nez
    ctx.save();
    ctx.translate(W * 0.905, yToPx(1.52));
    ctx.fillStyle = 'rgba(28,34,30,0.9)';
    ctx.font = `bold ${Math.round(H * 0.19)}px Helvetica, Arial, sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillText(carNumber, 0, 0);
    ctx.restore();
    addNoise(ctx, W, H, 4, 3);
    return canvasTexture(c, { anisotropy: 8 });
  });
}

// Logo Transpole + vague tricolore (flanc de caisse)
function sideDecalTexture() {
  return tex('decal', () => {
    const W = 512, H = 128;
    const c = makeCanvas(W, H);
    const ctx = c.getContext('2d');
    ctx.clearRect(0, 0, W, H);
    const cols = ['#3aa64b', '#efc21c', '#d93b2b', '#efc21c', '#3aa64b'];
    cols.forEach((col, i) => {
      ctx.strokeStyle = col; ctx.lineWidth = 5; ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(70 + i * 8, 26 + i * 2);
      ctx.bezierCurveTo(150 + i * 7, 4 + i * 3, 330 + i * 6, 56 - i * 2, 452 - i * 7, 18 + i * 2);
      ctx.stroke();
    });
    ctx.fillStyle = '#2f6b3a';
    ctx.font = 'italic bold 46px Georgia, "Times New Roman", serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('Transpole', W / 2, 84);
    return canvasTexture(c, { anisotropy: 8 });
  });
}

// Face avant (nez) — pare-brise réel percé dans le panneau
function frontFaceTexture(fleetNo) {
  return tex('front' + fleetNo, () => {
    const W = 512, H = 512;
    const c = makeCanvas(W, H);
    const ctx = c.getContext('2d');
    const faceW = 1.76, y0 = 0.72, y1 = 2.88;
    const px = z => W * (0.5 + z / faceW);
    const py = y => H * (1 - (y - y0) / (y1 - y0));
    ctx.fillStyle = hex(C.body); ctx.fillRect(0, 0, W, H);
    // galbe (ombrage des bords)
    const eg = ctx.createLinearGradient(0, 0, W, 0);
    eg.addColorStop(0, 'rgba(80,86,86,0.55)');
    eg.addColorStop(0.14, 'rgba(255,255,255,0.12)');
    eg.addColorStop(0.5, 'rgba(255,255,255,0.20)');
    eg.addColorStop(0.86, 'rgba(255,255,255,0.12)');
    eg.addColorStop(1, 'rgba(80,86,86,0.55)');
    ctx.fillStyle = eg; ctx.fillRect(0, 0, W, H);
    // bandes basses
    ctx.fillStyle = hex(C.red);
    ctx.fillRect(0, py(1.44), W, py(1.28) - py(1.44));
    ctx.fillStyle = '#1a4923';
    ctx.fillRect(0, py(1.28), W, py(0.72) - py(1.28));
    // ombre sous le toit
    const tg = ctx.createLinearGradient(0, 0, 0, py(2.72));
    tg.addColorStop(0, 'rgba(96,100,98,0.34)'); tg.addColorStop(1, 'rgba(96,100,98,0)');
    ctx.fillStyle = tg; ctx.fillRect(0, 0, W, py(2.72));
    // numéro de rame, en vert (comme les « H70 / P23 » réels)
    ctx.fillStyle = '#1f6b34';
    ctx.font = 'bold 62px Helvetica, Arial, sans-serif';
    ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
    ctx.fillText(fleetNo, px(-0.80), py(2.62));
    // grille de ventilation sous pare-brise
    ctx.fillStyle = 'rgba(38,42,42,0.5)';
    ctx.fillRect(px(-0.14), py(1.80), px(0.14) - px(-0.14), Math.max(2, py(1.74) - py(1.80)));
    // phares et feux rouges
    const lamp = (z, y, r, col, glow) => {
      const g = ctx.createRadialGradient(px(z), py(y), 0, px(z), py(y), r * 2.4);
      g.addColorStop(0, glow); g.addColorStop(0.5, col); g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(px(z), py(y), r * 2.4, 0, 6.283); ctx.fill();
      ctx.fillStyle = col;
      ctx.beginPath(); ctx.arc(px(z), py(y), r, 0, 6.283); ctx.fill();
    };
    lamp(-0.60, 1.18, 13, '#f7f4e6', 'rgba(255,250,230,0.7)');
    lamp(0.60, 1.18, 13, '#f7f4e6', 'rgba(255,250,230,0.7)');
    lamp(-0.60, 0.96, 7, '#d64b3c', 'rgba(220,70,55,0.5)');
    lamp(0.60, 0.96, 7, '#d64b3c', 'rgba(220,70,55,0.5)');
    // joint du pare-brise
    const wsl = px(-0.86), wsr = px(0.86), wst = py(2.66), wsb = py(1.84);
    ctx.strokeStyle = 'rgba(22,25,27,0.95)'; ctx.lineWidth = 4;
    ctx.strokeRect(wsl, wst, wsr - wsl, wsb - wst);
    addNoise(ctx, W, H, 3, 12);
    return canvasTexture(c, { anisotropy: 8 });
  });
}

// Pavillon (toit) vu de dessus
function roofTexture() {
  return tex('roof', () => {
    const W = 512, H = 256;
    const c = makeCanvas(W, H);
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#c4c6c2'; ctx.fillRect(0, 0, W, H);
    const g = ctx.createLinearGradient(0, 0, W, 0);
    g.addColorStop(0, 'rgba(120,124,122,0.4)');
    g.addColorStop(0.5, 'rgba(255,255,255,0.28)');
    g.addColorStop(1, 'rgba(120,124,122,0.4)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = 'rgba(92,96,94,0.42)'; ctx.lineWidth = 2;
    for (let i = 1; i < 6; i++) { ctx.beginPath(); ctx.moveTo(i * W / 6, 0); ctx.lineTo(i * W / 6, H); ctx.stroke(); }
    // grilles de ventilation / coffres
    ctx.fillStyle = 'rgba(64,68,66,0.5)';
    for (let k = 0; k < 3; k++) {
      const cx = W * (0.22 + k * 0.28);
      for (let i = 0; i < 6; i++) ctx.fillRect(cx - 18, H * 0.44 + i * 5, 36, 2.5);
    }
    addNoise(ctx, W, H, 6, 21);
    return canvasTexture(c, { anisotropy: 8 });
  });
}

// ─── MATÉRIAUX ─────────────────────────────────────────────────────────────
function materialsFor(carNumber, fleetNo) {
  const m = {};
  m.body = mat('body', () => new THREE.MeshStandardMaterial({
    color: C.body, roughness: 0.40, metalness: 0.18, map: paintTex(C.body, 128, 4),
    side: THREE.DoubleSide,
  }));
  m.lower = new THREE.MeshStandardMaterial({
    map: lowerPanelTexture(carNumber), roughness: 0.38, metalness: 0.20,
    color: 0xffffff, side: THREE.DoubleSide,
  });
  m.header = mat('header', () => new THREE.MeshStandardMaterial({
    color: 0xd2d4d0, roughness: 0.44, metalness: 0.16,
    map: paintTex(0xd2d4d0, 128, 4), side: THREE.DoubleSide,
  }));
  m.roof = mat('roof', () => new THREE.MeshStandardMaterial({
    map: roofTexture(), color: 0xffffff, roughness: 0.52, metalness: 0.22, side: THREE.DoubleSide,
  }));
  m.glass = mat('glass', () => new THREE.MeshPhysicalMaterial({
    color: 0x1d2a31, metalness: 0.0, roughness: 0.04,
    transparent: true, opacity: 0.44, side: THREE.DoubleSide,
    envMapIntensity: 1.6, clearcoat: 1.0, clearcoatRoughness: 0.02,
    depthWrite: false,
  }));
  m.glassDark = mat('glassdark', () => new THREE.MeshPhysicalMaterial({
    color: 0x24333a, metalness: 0.15, roughness: 0.08,
    transparent: true, opacity: 0.72, side: THREE.DoubleSide, depthWrite: false,
  }));
  // vitrage de face avant : teinte sombre, légèrement réfléchissant (le pare-brise
  // du VAL 206 est très incliné et paraît presque noir au soleil)
  m.windshield = mat('windshield', () => new THREE.MeshPhysicalMaterial({
    color: 0x1a262c, metalness: 0.25, roughness: 0.05,
    transparent: true, opacity: 0.62, side: THREE.DoubleSide, depthWrite: false,
    clearcoat: 1.0, clearcoatRoughness: 0.03,
  }));
  m.frame = mat('frame', () => new THREE.MeshStandardMaterial({ color: 0x24272b, roughness: 0.42, metalness: 0.45 }));
  m.seal = mat('seal', () => new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: 0.88 }));
  m.steel = mat('steel', () => new THREE.MeshStandardMaterial({
    map: brushedSteelTex(), color: 0xd2d7d7, roughness: 0.30, metalness: 0.85,
  }));
  m.skirt = mat('skirt', () => new THREE.MeshStandardMaterial({ color: C.skirt, roughness: 0.72, metalness: 0.2 }));
  m.under = mat('under', () => new THREE.MeshStandardMaterial({ color: 0x2b2d2d, roughness: 0.86, metalness: 0.12 }));
  m.bogie = mat('bogie', () => new THREE.MeshStandardMaterial({ color: 0x38393a, roughness: 0.66, metalness: 0.5 }));
  m.rubber = mat('rubber', () => new THREE.MeshStandardMaterial({ color: 0x1b1c1d, roughness: 0.96, metalness: 0.02 }));
  m.hub = mat('hub', () => new THREE.MeshStandardMaterial({ color: 0x707477, roughness: 0.38, metalness: 0.78 }));
  m.brake = mat('brake', () => new THREE.MeshStandardMaterial({ color: 0x5d5b56, roughness: 0.58, metalness: 0.7 }));
  m.interiorWall = mat('iwall', () => new THREE.MeshStandardMaterial({
    color: C.interiorWall, roughness: 0.6, metalness: 0.05, side: THREE.DoubleSide,
  }));
  m.ceiling = mat('ceil', () => new THREE.MeshStandardMaterial({ color: C.ceiling, roughness: 0.7 }));
  m.floor = mat('floor', () => new THREE.MeshStandardMaterial({ map: trainFloorTex(), roughness: 0.52, metalness: 0.04 }));
  m.seat = mat('seat', () => new THREE.MeshStandardMaterial({ map: seatFabricTex(C.seatTeal), roughness: 0.8 }));
  m.seatShell = mat('seatshell', () => new THREE.MeshStandardMaterial({ color: 0x5a6a6c, roughness: 0.5, metalness: 0.3 }));
  m.pole = mat('pole', () => new THREE.MeshStandardMaterial({ color: 0xb8bcbc, roughness: 0.26, metalness: 0.92 }));
  m.handle = mat('handle', () => new THREE.MeshStandardMaterial({ color: C.handle, roughness: 0.5, metalness: 0.12 }));
  m.lamp = mat('lamp', () => new THREE.MeshStandardMaterial({
    color: 0xfff6e6, emissive: 0xfff4dc, emissiveIntensity: 1.35, roughness: 0.4,
  }));
  m.redLamp = mat('redlamp', () => new THREE.MeshStandardMaterial({
    color: 0x6a1a16, emissive: 0xd8322a, emissiveIntensity: 1.2, roughness: 0.4,
  }));
  m.led = tex('ledMat', () => {
    const c2 = makeCanvas(256, 64);
    const x = c2.getContext('2d');
    x.fillStyle = '#08090a'; x.fillRect(0, 0, 256, 64);
    x.fillStyle = '#ffb020'; x.font = 'bold 28px "Courier New", monospace';
    x.textAlign = 'center'; x.textBaseline = 'middle';
    x.fillText('4 CANTONS', 128, 34);
    return new THREE.MeshStandardMaterial({
      map: canvasTexture(c2), emissive: 0xffae1f, emissiveIntensity: 0.5,
      emissiveMap: canvasTexture(c2), roughness: 0.5,
    });
  });
  m.decal = mat('decal', () => new THREE.MeshStandardMaterial({
    map: sideDecalTexture(), transparent: true, roughness: 0.5, metalness: 0.1,
    depthWrite: false, side: THREE.DoubleSide,
  }));
  m.front = new THREE.MeshStandardMaterial({
    map: frontFaceTexture(fleetNo), roughness: 0.40, metalness: 0.18, side: THREE.DoubleSide,
  });
  return m;
}

// ─── LAYOUT DES OUVERTURES (relevé sur le sprite 2D, échelle 82,4 px/m) ────
// portes : centre à 0 et ±3,55 m — fenêtres entre les portes, + baie de nez
export const doorCenters = [-3.55, 0, 3.55];
export const sideOpenings = () => ([
  { type: 'door', x0: -3.55 - 0.65, x1: -3.55 + 0.65, center: -3.55 },
  { type: 'window', x0: -1.86 - 0.69, x1: -1.86 + 0.69, center: -1.86, big: true },
  { type: 'door', x0: -0.65, x1: 0.65, center: 0 },
  { type: 'window', x0: 1.86 - 0.69, x1: 1.86 + 0.69, center: 1.86, big: true },
  { type: 'door', x0: 3.55 - 0.65, x1: 3.55 + 0.65, center: 3.55 },
  { type: 'window', x0: -5.62, x1: -4.28, center: -4.95, big: true },
  { type: 'window', x0: 4.44, x1: 5.06, center: 4.75, nose: true },
]);

// ─── Stations de lissage (denses vers le nez) ──────────────────────────────
function stationsX() {
  const out = [];
  for (let x = -HALF; x < NOSE_START; x += 0.62) out.push(x);
  out.push(NOSE_START);
  for (let i = 1; i <= 10; i++) {
    out.push(NOSE_START + (HALF - NOSE_START) * Math.pow(i / 10, 0.8));
  }
  return out;
}

// ─── Coque basse (0,72 → 1,68) : deux parois ──────────────────────────────
function buildLowerShell(m) {
  const xs = stationsX();
  const uvf = (x, v) => [0.5 + x / V.bodyLength, v];
  const left = loft(xs, (x) => {
    const w = halfWidthAt(x);
    return [[-w, GLASS_Y0], [-w, BODY_BOTTOM]];
  }, uvf);
  const right = loft(xs, (x) => {
    const w = halfWidthAt(x);
    return [[w, BODY_BOTTOM], [w, GLASS_Y0]];
  }, uvf);
  const g = mergeGeos([left, right]);
  const mesh = new THREE.Mesh(g, m.lower);
  mesh.castShadow = true;
  return mesh;
}

// ─── Coque haute : bandeau + galbe de toit ────────────────────────────────
function buildCanopy(m) {
  const xs = stationsX();
  const g = loft(xs, (x) => {
    const w = halfWidthAt(x);
    const top = topAt(x), sh = shoulderAt(x);
    const rz = Math.min(ROOF_R[0], (w * 0.72));
    const pts = [];
    pts.push([-w, WS]);
    pts.push([-w, sh]);
    const N = 7;
    for (let i = 1; i <= N; i++) {
      const t = (i / N) * Math.PI / 2;
      pts.push([-w + rz * (1 - Math.cos(t)), sh + (top - sh) * Math.sin(t)]);
    }
    for (let i = N; i >= 1; i--) {
      const t = (i / N) * Math.PI / 2;
      pts.push([w - rz * (1 - Math.cos(t)), sh + (top - sh) * Math.sin(t)]);
    }
    pts.push([w, sh]);
    pts.push([w, WS]);
    return pts;
  }, (x, v) => [0.5 + x / V.bodyLength, v]);
  const mesh = new THREE.Mesh(g, m.roof);
  mesh.castShadow = true;
  return mesh;
}

// ─── Bandeau supérieur de caisse (2,72 → 2,85) au-dessus des baies ────────
function buildFascia(m) {
  const xs = stationsX();
  const uvf = (x) => [0.5 + x / V.bodyLength, 0.5];
  const a = loft(xs, (x) => {
    const w = halfWidthAt(x);
    return [[-w, GLASS_Y1], [-w, WS]];
  }, uvf);
  const b = loft(xs, (x) => {
    const w = halfWidthAt(x);
    return [[w, WS], [w, GLASS_Y1]];
  }, uvf);
  const mesh = new THREE.Mesh(mergeGeos([a, b]), m.header);
  mesh.castShadow = true;
  return mesh;
}

// ─── Montants pleins entre les ouvertures ─────────────────────────────────
function buildPillars(m, openings) {
  const group = new THREE.Group();
  [-1, 1].forEach(side => {
    let cursor = -HALF;
    const segs = [];
    for (const op of openings) {
      if (op.x0 > cursor + 1e-3) segs.push([cursor, op.x0]);
      cursor = Math.max(cursor, op.x1);
    }
    if (cursor < HALF - 1e-3) segs.push([cursor, HALF]);
    for (const [x0, x1] of segs) {
      const w = x1 - x0;
      if (w < 0.02) continue;
      const cx = (x0 + x1) / 2;
      const z = side * (halfWidthAt(cx) - 0.022);
      const body = new THREE.Mesh(
        new THREE.BoxGeometry(w, GLASS_Y1 - GLASS_Y0, 0.05), m.header);
      body.position.set(cx, (GLASS_Y0 + GLASS_Y1) / 2, z);
      body.castShadow = true;
      group.add(body);
    }
    // linteaux au-dessus des portes
    for (const op of openings) {
      if (op.type !== 'door') continue;
      const z2 = side * (halfWidthAt(op.center) - 0.02);
      const lint = new THREE.Mesh(new THREE.BoxGeometry(op.x1 - op.x0 + 0.10, WS - 2.74 + 0.02, 0.06), m.header);
      lint.position.set(op.center, (WS + 2.74) / 2, z2);
      group.add(lint);
    }
    // allèges sous les fenêtres
    for (const op of openings) {
      if (op.type !== 'window') continue;
      const z2 = side * (halfWidthAt(op.center) - 0.02);
      const sill = new THREE.Mesh(new THREE.BoxGeometry(op.x1 - op.x0 + 0.12, 0.10, 0.07), m.header);
      sill.position.set(op.center, GLASS_Y0 - 0.04, z2);
      group.add(sill);
    }
    // montants obliques du nez (raidisseurs)
    if (true) {
      for (const sgn of [-1, 1]) {
        for (let i = 0; i < 2; i++) {
          const x = sgn * (HALF - 0.55 - i * 0.5);
          const rib = new THREE.Mesh(new THREE.BoxGeometry(0.10, 1.06, 0.03), m.header);
          rib.position.set(x, 2.22, side * (halfWidthAt(x) - 0.045));
          rib.rotation.x = side * 0.06;
          group.add(rib);
        }
      }
    }
  });
  return group;
}

// ─── Baies vitrées ────────────────────────────────────────────────────────
function buildWindows(m, openings) {
  const group = new THREE.Group();
  const y0 = GLASS_Y0, y1 = GLASS_Y1;
  for (const op of openings) {
    if (op.type !== 'window') continue;
    const w = op.x1 - op.x0;
    const cx = (op.center);
    const hw = halfWidthAt(Math.abs(cx) + w / 2);
    // Le nez se resserre : la vitre suit légèrement la courbure
    const tilt = (halfWidthAt(Math.abs(cx) - w / 2) - halfWidthAt(Math.abs(cx) + w / 2)) / w;
    [-1, 1].forEach(side => {
      const z = side * (hw - 0.012);
      const local = new THREE.Group();
      local.position.set(cx, (y0 + y1) / 2, z);
      local.rotation.y = side * Math.atan(tilt) * Math.sign(cx || 1) * (side < 0 ? 1 : -1);
      // cadre
      const fr = 0.042;
      const bars = [
        [w + fr * 2, fr, 0, (y1 - y0) / 2 + fr / 2],
        [w + fr * 2, fr, 0, -(y1 - y0) / 2 - fr / 2],
        [fr, y1 - y0 + fr * 2, -w / 2 - fr / 2, 0],
        [fr, y1 - y0 + fr * 2, w / 2 + fr / 2, 0],
      ];
      const frameGeos = bars.map(([bw, bh, bx, by]) => {
        const g = new THREE.BoxGeometry(bw, bh, 0.05);
        g.translate(bx, by, 0);
        return g;
      });
      const frame = new THREE.Mesh(mergeGeos(frameGeos), m.frame);
      local.add(frame);
      // vitre teintée (double vitrage)
      const glass = new THREE.Mesh(new THREE.BoxGeometry(w, y1 - y0, 0.014), m.glass);
      glass.position.z = -side * 0.014;
      glass.castShadow = false;
      local.add(glass);
      // bandeau teinté en haut de vitre
      const tint = new THREE.Mesh(new THREE.BoxGeometry(w - 0.02, 0.075, 0.006), m.glassDark);
      tint.position.set(0, (y1 - y0) / 2 - 0.06, -side * 0.024);
      tint.castShadow = false;
      local.add(tint);
      // petit déflecteur d'aération (comme sur les VAL 206)
      if (op.big) {
        const vent = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.055, 0.02), m.frame);
        vent.position.set(-w / 2 + 0.16, -(y1 - y0) / 2 + 0.10, -side * 0.03);
        local.add(vent);
      }
      group.add(local);
    });
  }
  return group;
}

// ─── Portes palières de la rame : 2 vantaux coulissants extérieurs ────────
// Portes : géométries fusionnées, déplacement des vantaux par shader
// (attribut aDoor = déplacement à ouverture complète, en mètres)
function doorUniforms() {
  return { uOpen: { value: 0 } };
}

function doorMaterial(baseMat, uniforms) {
  const m2 = baseMat.clone();
  m2.userData.doorUniforms = uniforms;
  m2.onBeforeCompile = (sh) => {
    sh.uniforms.uOpen = uniforms.uOpen;
    sh.vertexShader = 'attribute vec2 aDoor;\nuniform float uOpen;\n' + sh.vertexShader
      .replace('#include <begin_vertex>',
        '#include <begin_vertex>\n  transformed.x += aDoor.x * uOpen;\n  transformed.z += aDoor.y * uOpen;');
  };
  m2.customProgramCacheKey = () => 'val-door';
  return m2;
}

// construit toutes les portes d'une caisse (2 faces × 3 embrasures)
function buildDoors(m, openings, uniforms) {
  const frameGeos = [], glassGeos = [], steelGeos = [];
  const leafW = V.doorWidth / 2 - 0.008;
  const y0 = 0.905, y1 = 2.74, cy = (y0 + y1) / 2;
  const push = (arr, g, dx, dz) => {
    const pos = g.attributes.position;
    const n = pos.count;
    const attr = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) { attr[i * 2] = dx; attr[i * 2 + 1] = dz; }
    g.setAttribute('aDoor', new THREE.BufferAttribute(attr, 2));
    arr.push(g);
  };
  for (const side of [-1, 1]) {
    for (const op of openings) {
      if (op.type !== 'door') continue;
      const z = side * (halfWidthAt(op.center) + 0.030);
      for (let k = 0; k < 2; k++) {
        const cx = op.x0 + leafW / 2 + k * leafW;
        const dx = (k === 0 ? -1 : 1) * (leafW + 0.02);
        const dz = side * 0.045;
        // cadre (inox)
        const f = 0.075, h = y1 - y0;
        const add = (w, hh, d, ox, oy, oz, mat) => {
          const g = new THREE.BoxGeometry(w, hh, d);
          g.translate(cx + ox, cy + oy, z + oz);
          push(mat === 'steel' ? steelGeos : frameGeos, g, dx, dz);
        };
        add(leafW, f, 0.048, 0, h / 2 - f / 2, 0, 'steel');
        add(leafW, f, 0.048, 0, -h / 2 + f / 2, 0, 'steel');
        add(f, h, 0.048, -leafW / 2 + f / 2, 0, 0, 'steel');
        add(f, h, 0.048, leafW / 2 - f / 2, 0, 0, 'steel');
        add(leafW, 0.095, 0.046, 0, -0.06, 0, 'steel');
        // vitrages
        const g1 = new THREE.BoxGeometry(leafW - 0.19, 0.62, 0.012);
        g1.translate(cx, cy + 0.38, z - 0.026);
        push(glassGeos, g1, dx, dz);
        const g2 = new THREE.BoxGeometry(leafW - 0.19, 0.56, 0.012);
        g2.translate(cx, cy - 0.42, z - 0.026);
        push(glassGeos, g2, dx, dz);
        // poignée
        const hd = new THREE.BoxGeometry(0.026, 0.20, 0.026);
        hd.translate(cx + (k === 0 ? leafW / 2 - 0.12 : -leafW / 2 + 0.12), cy + 0.04, z - 0.05);
        push(steelGeos, hd, dx, dz);
      }
      // rail + caisson (fixes)
      const rail = new THREE.BoxGeometry(V.doorWidth + 0.22, 0.05, 0.07);
      rail.translate(op.center, y1 + 0.055, z + side * 0.005);
      frameGeos.push(rail);
      const housing = new THREE.BoxGeometry(V.doorWidth + 0.20, 0.07, 0.10);
      housing.translate(op.center, y1 + 0.115, side * (halfWidthAt(op.center) + 0.035));
      frameGeos.push(housing);
    }
  }
  const group = new THREE.Group();
  // fusion des géométries avec attribut aDoor
  const mergeAttr = (list) => {
    let total = 0;
    for (const g of list) total += g.attributes.position.count;
    const pos = new Float32Array(total * 3), nor = new Float32Array(total * 3);
    const uv = new Float32Array(total * 2), ad = new Float32Array(total * 2);
    let o = 0;
    for (const g of list) {
      const nIdx = g.attributes.position.count;
      pos.set(g.attributes.position.array, o * 3);
      nor.set(g.attributes.normal.array, o * 3);
      if (g.attributes.uv) uv.set(g.attributes.uv.array, o * 2);
      if (g.attributes.aDoor) ad.set(g.attributes.aDoor.array, o * 2);
      o += nIdx;
    }
    const out = new THREE.BufferGeometry();
    out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    out.setAttribute('aDoor', new THREE.BufferAttribute(ad, 2));
    out.computeBoundingSphere();
    return out;
  };
  const frameMesh = new THREE.Mesh(mergeAttr([...steelGeos, ...frameGeos]), doorMaterial(m.steel, uniforms));
  frameMesh.castShadow = true;
  frameMesh.frustumCulled = false;
  group.add(frameMesh);
  const glassMesh = new THREE.Mesh(mergeAttr(glassGeos), doorMaterial(m.glass, uniforms));
  glassMesh.castShadow = false;
  glassMesh.frustumCulled = false;
  group.add(glassMesh);
  return group;
}

// ─── Nez / face avant ─────────────────────────────────────────────────────
function buildFront(m, fleetNo) {
  const group = new THREE.Group();
  const x = HALF - 0.005;
  const w = halfWidthAt(HALF) - 0.012;
  const yb = 0.735, yt = topAt(HALF) - 0.03;
  const r = 0.10;
  const outer = new THREE.Shape();
  outer.moveTo(-w + r, yb);
  outer.lineTo(w - r, yb);
  outer.quadraticCurveTo(w, yb, w, yb + r);
  outer.lineTo(w, yt - r);
  outer.quadraticCurveTo(w, yt, w - r, yt);
  outer.lineTo(-w + r, yt);
  outer.quadraticCurveTo(-w, yt, -w, yt - r);
  outer.lineTo(-w, yb + r);
  outer.quadraticCurveTo(-w, yb, -w + r, yb);

  // pare-brise découpé (permet de voir la salle voyageurs)
  const hz = 0.855, hy0 = 1.865, hy1 = 2.645, hr = 0.055;
  const hole = new THREE.Path();
  hole.moveTo(-hz + hr, hy0);
  hole.lineTo(hz - hr, hy0);
  hole.quadraticCurveTo(hz, hy0, hz, hy0 + hr);
  hole.lineTo(hz, hy1 - hr);
  hole.quadraticCurveTo(hz, hy1, hz - hr, hy1);
  hole.lineTo(-hz + hr, hy1);
  hole.quadraticCurveTo(-hz, hy1, -hz, hy1 - hr);
  hole.lineTo(-hz, hy0 + hr);
  hole.quadraticCurveTo(-hz, hy0, -hz + hr, hy0);
  outer.holes.push(hole);

  const faceGeo = new THREE.ShapeGeometry(outer, 8);
  const p = faceGeo.attributes.position;
  const uvA = [];
  for (let i = 0; i < p.count; i++) {
    const zz = -p.getX(i), yy = p.getY(i);
    uvA.push(0.5 + zz / 1.76, (yy - 0.72) / (2.88 - 0.72));
  }
  faceGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uvA, 2));
  const face = new THREE.Mesh(faceGeo, m.front);
  face.rotation.y = Math.PI / 2;
  face.position.set(x, 0, 0);
  face.castShadow = true;
  group.add(face);

  // vitre du pare-brise (légèrement en avant du plan de face, teinte sombre)
  const ws = new THREE.Mesh(new THREE.PlaneGeometry(hz * 2 - 0.02, hy1 - hy0 - 0.02), m.windshield);
  ws.rotation.y = Math.PI / 2;
  ws.position.set(x + 0.018, (hy0 + hy1) / 2, 0);
  ws.castShadow = false;
  group.add(ws);

  // joint périphérique du pare-brise (profil noir)
  const sealGeo = [];
  const sT = 0.045;
  const addSeal = (w2, h2, x2, y2) => {
    const g2 = new THREE.BoxGeometry(0.03, h2, w2);
    g2.translate(x + 0.016, y2, x2);
    sealGeo.push(g2);
  };
  addSeal(hz * 2 + 0.09, sT, 0, hy1 + 0.03);
  addSeal(hz * 2 + 0.09, sT, 0, hy0 - 0.03);
  addSeal(sT, hy1 - hy0 + 0.06, -hz - 0.03, (hy0 + hy1) / 2);
  addSeal(sT, hy1 - hy0 + 0.06, hz + 0.03, (hy0 + hy1) / 2);
  const sealMesh = new THREE.Mesh(mergeGeos(sealGeo), m.seal);
  group.add(sealMesh);

  // essuie-glace
  const pivot = new THREE.Group();
  pivot.position.set(x + 0.035, hy0 + 0.03, -0.44);
  pivot.rotation.z = 0.62;
  const blade = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.74, 0.018), m.frame);
  blade.position.set(0, 0.37, 0);
  pivot.add(blade);
  group.add(pivot);
  const pivot2 = pivot.clone();
  pivot2.position.z = 0.10;
  pivot2.rotation.z = 0.52;
  group.add(pivot2);

  // phares (yeux) + feux rouges
  [[-0.60, 1.18], [0.60, 1.18]].forEach(([zz, yy]) => {
    const lens = new THREE.Mesh(new THREE.CircleGeometry(0.072, 16), m.lamp);
    lens.rotation.y = Math.PI / 2;
    lens.position.set(x + 0.055, yy, zz);
    group.add(lens);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.080, 0.011, 6, 16), m.frame);
    ring.rotation.y = Math.PI / 2;
    ring.position.set(x + 0.050, yy, zz);
    group.add(ring);
  });
  [[-0.60, 0.96], [0.60, 0.96]].forEach(([zz, yy]) => {
    const lens = new THREE.Mesh(new THREE.CircleGeometry(0.040, 12), m.redLamp);
    lens.rotation.y = Math.PI / 2;
    lens.position.set(x + 0.055, yy, zz);
    group.add(lens);
  });
  // numéro de rame en relief léger
  // attelage / barre de remorquage
  const coupler = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.11, 0.18), m.under);
  coupler.position.set(x + 0.10, 0.60, 0);
  group.add(coupler);
  const head = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.038, 0.20, 10), m.bogie);
  head.rotation.z = Math.PI / 2;
  head.position.set(x + 0.24, 0.60, 0);
  group.add(head);
  // marchepied / bavette anti-encastrement
  const apron = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.16, 1.3), m.under);
  apron.position.set(x + 0.01, 0.72, 0);
  group.add(apron);
  return group;
}

// ─── Voyageurs à bord : silhouettes assises/debout (instanciées) ──────────
function buildPassengers(g, m, halfInt, zones) {
  const bodyMat = new THREE.MeshStandardMaterial({ roughness: 0.85, metalness: 0.02 });
  // couleur par instance
  const bodyGeo = new THREE.CapsuleGeometry(0.155, 0.30, 4, 10);
  const headGeo = new THREE.SphereGeometry(0.098, 12, 10);
  const COATS = [0x2f3a46, 0x4a3b33, 0x24343a, 0x55595e, 0x6c4a3c, 0x3c3f52, 0x2d4038, 0x585048];
  const SKIN = [0xc79a78, 0xa9754f, 0xe0b491, 0x8c5f3f, 0xd6a684];

  const seats = [];
  [-1, 1].forEach(s => {
    for (const [x0, x1] of zones) {
      const n = Math.max(1, Math.floor((x1 - x0) / 0.62));
      for (let k = 0; k < n; k++) {
        const x = x0 + (k + 0.5) * (x1 - x0) / n;
        // une place sur deux environ est occupée
        if (Math.random() > 0.55) seats.push({ x, z: s * (halfInt - 0.30), side: s, sitting: true });
      }
    }
  });
  // quelques voyageurs debout près des portes
  [-3.55, 0, 3.55].forEach(dx => {
    [-1, 1].forEach(s => {
      if (Math.random() > 0.45) seats.push({ x: dx + (Math.random() - 0.5) * 0.8, z: s * (halfInt - 0.62), side: s, sitting: false });
    });
  });
  const sitting = seats.filter(p => p.sitting).length;
  const bodies = new THREE.InstancedMesh(bodyGeo, bodyMat, seats.length);
  const heads = new THREE.InstancedMesh(headGeo, new THREE.MeshStandardMaterial({ roughness: 0.8 }), seats.length);
  const mat4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const pos = new THREE.Vector3();
  const sc = new THREE.Vector3();
  const col = new THREE.Color();
  seats.forEach((p, i) => {
    const sway = (Math.random() - 0.5) * 0.12;
    if (p.sitting) {
      // buste assis, légèrement incliné vers l'arrière
      pos.set(p.x, 1.665, p.z);
      q.setFromAxisAngle(new THREE.Vector3(1, 0, 0), -p.side * 0.14);
      sc.set(1.0, 0.92, 1.0);
    } else {
      // debout, main sur la barre : buste droit + jambes
      pos.set(p.x, 1.46 + sway * 0.1, p.z);
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), sway);
      sc.set(1.0, 1.18, 1.0);
    }
    mat4.compose(pos, q, sc);
    bodies.setMatrixAt(i, mat4);
    col.setHex(COATS[Math.floor(Math.random() * COATS.length)]);
    bodies.setColorAt(i, col);
    // tête
    const hy = p.sitting ? 2.015 : 1.90;
    pos.set(p.x, hy, p.z);
    q.identity();
    sc.set(1, 1.06, 0.94);
    mat4.compose(pos, q, sc);
    heads.setMatrixAt(i, mat4);
    col.setHex(SKIN[Math.floor(Math.random() * SKIN.length)]);
    heads.setColorAt(i, col);
  });
  bodies.castShadow = false;
  bodies.frustumCulled = false;
  heads.frustumCulled = false;
  bodies.userData.keepAlways = true;
  heads.userData.keepAlways = true;
  g.add(bodies, heads);
  // jambes assises (petite boîte) pour éviter l'effet « bustes flottants »
  const legGeo = new THREE.BoxGeometry(0.30, 0.42, 0.16);
  const nStanding = seats.length - sitting;
  const legs = new THREE.InstancedMesh(legGeo, new THREE.MeshStandardMaterial({ color: 0x2a2d33, roughness: 0.9 }), sitting + nStanding);
  let li = 0;
  seats.forEach(p => {
    if (!p.sitting) return;
    pos.set(p.x, 1.21, p.z);
    q.identity();
    sc.set(1, 1, 1);
    mat4.compose(pos, q, sc);
    legs.setMatrixAt(li++, mat4);
  });
  // jambes des voyageurs debout
  const legGeo2 = new THREE.BoxGeometry(0.34, 0.92, 0.26);
  const legs2 = new THREE.InstancedMesh(legGeo2, legs.material, nStanding);
  let l2 = 0;
  seats.forEach(p => {
    if (p.sitting) return;
    pos.set(p.x, 1.00, p.z);
    q.identity(); sc.set(1, 1, 1);
    mat4.compose(pos, q, sc);
    legs2.setMatrixAt(l2++, mat4);
  });
  legs.frustumCulled = false; legs2.frustumCulled = false;
  legs.userData.keepAlways = true; legs2.userData.keepAlways = true;
  g.add(legs, legs2);
}

// ─── Bogie mono-essieu ────────────────────────────────────────────────────
function buildBogie(m) {
  const g = new THREE.Group();
  const cross = new THREE.Mesh(new THREE.BoxGeometry(0.30, 0.26, 1.62), m.bogie);
  cross.position.set(0, 0.44, 0);
  cross.castShadow = true;
  g.add(cross);
  [-0.86, 0.86].forEach(z => {
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.17, 0.17), m.bogie);
    arm.position.set(0, 0.38, z);
    arm.castShadow = true;
    g.add(arm);
    // palier de guidage
    const fork = new THREE.Mesh(new THREE.BoxGeometry(0.20, 0.20, 0.14), m.bogie);
    fork.position.set(0.42, 0.30, z);
    g.add(fork);
  });
  [-0.58, 0.58].forEach(z => {
    const bag = new THREE.Mesh(new THREE.CylinderGeometry(0.115, 0.135, 0.18, 12), m.rubber);
    bag.position.set(0, 0.64, z);
    g.add(bag);
  });
  const motor = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.46, 14), m.bogie);
  motor.rotation.x = Math.PI / 2;
  motor.position.set(0.02, 0.34, 0);
  g.add(motor);
  const gear = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.19, 0.14, 12), m.hub);
  gear.rotation.x = Math.PI / 2;
  gear.position.set(0.0, 0.30, -0.36);
  g.add(gear);
  [-0.34, 0.34].forEach(z => {
    const d = new THREE.Mesh(new THREE.CylinderGeometry(0.155, 0.155, 0.03, 14), m.brake);
    d.rotation.x = Math.PI / 2;
    d.position.set(0.0, V.wheelRadius, z);
    g.add(d);
  });
  // frotteurs du 3e rail (rail latéral)
  [-1.02, 1.02].forEach(z => {
    const shoe = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.09, 0.06), m.hub);
    shoe.position.set(0.10, 0.36, z);
    g.add(shoe);
  });
  return g;
}

function makeTyre(m) {
  const wheel = new THREE.Group();
  const tyre = new THREE.Mesh(geo('tyreGeo', () => new THREE.CylinderGeometry(V.wheelRadius, V.wheelRadius, V.tyreWidth, 20, 1)), m.rubber);
  tyre.rotation.x = Math.PI / 2;
  tyre.castShadow = true;
  wheel.add(tyre);
  // jante + boulonnerie fusionnées
  const rimGeo = geo('rimGeo', () => {
    const parts = [];
    const add = (g, x, y, z) => { g.translate(x, y, z); parts.push(g); };
    add(new THREE.CylinderGeometry(0.145, 0.145, V.tyreWidth + 0.008, 18), 0, 0, 0);
    add(new THREE.CylinderGeometry(0.070, 0.070, V.tyreWidth + 0.03, 12), 0, 0, 0);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      add(new THREE.CylinderGeometry(0.014, 0.014, V.tyreWidth + 0.02, 5),
        Math.cos(a) * 0.108, Math.sin(a) * 0.108, 0);
    }
    // on oriente la jante comme le pneu (axe Z)
    const merged = mergeGeos(parts);
    merged.rotateX(Math.PI / 2);
    return merged;
  });
  const rim = new THREE.Mesh(rimGeo, m.hub);
  wheel.add(rim);
  return wheel;
}

function makeGuideWheel(m) {
  const w = new THREE.Group();
  const g = new THREE.Mesh(new THREE.CylinderGeometry(V.guideWheelRadius, V.guideWheelRadius, 0.09, 14), m.rubber);
  g.castShadow = true;
  w.add(g);
  const h = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.11, 8), m.hub);
  w.add(h);
  return w;
}

// ─── Intérieur ────────────────────────────────────────────────────────────
function buildInterior(m) {
  const g = new THREE.Group();
  const yi = V.floorHeight;
  const halfInt = V.interiorWidth / 2;
  const L = V.bodyLength;

  const floor = new THREE.Mesh(new THREE.BoxGeometry(L - 0.12, 0.05, V.interiorWidth - 0.02), m.floor);
  floor.position.set(0, yi - 0.025, 0);
  floor.receiveShadow = true;
  g.add(floor);

  const ceil = new THREE.Mesh(new THREE.BoxGeometry(L - 0.12, 0.04, V.interiorWidth - 0.34), m.ceiling);
  ceil.position.set(0, V.ceilingHeight, 0);
  g.add(ceil);
  [-1, 1].forEach(s => {
    const pan = new THREE.Mesh(new THREE.BoxGeometry(L - 0.12, 0.025, 0.48), m.ceiling);
    pan.position.set(0, V.ceilingHeight - 0.13, s * (halfInt - 0.16));
    pan.rotation.x = s * 0.40;
    g.add(pan);
  });
  // réglettes d'éclairage
  [-1, 1].forEach(s => {
    const strip = new THREE.Mesh(new THREE.BoxGeometry(L - 0.9, 0.04, 0.11), m.lamp);
    strip.position.set(0, V.ceilingHeight - 0.045, s * 0.40);
    g.add(strip);
  });
  // habillage des parois
  [-1, 1].forEach(s => {
    const low = new THREE.Mesh(new THREE.BoxGeometry(L - 0.12, 0.90, 0.025), m.interiorWall);
    low.position.set(0, 1.30, s * (halfInt - 0.012));
    g.add(low);
    const up = new THREE.Mesh(new THREE.BoxGeometry(L - 0.12, 0.12, 0.025), m.interiorWall);
    up.position.set(0, V.ceilingHeight - 0.14, s * (halfInt - 0.012));
    g.add(up);
    // joue de pavillon cintrée (raccord paroi / plafond, comme sur les VAL)
    const cheek = new THREE.Mesh(new THREE.BoxGeometry(L - 0.12, 0.34, 0.03), m.interiorWall);
    cheek.position.set(0, 2.66, s * (halfInt - 0.055));
    cheek.rotation.x = s * 0.62;
    g.add(cheek);
  });

  // banquettes longitudinales, interrompues aux portes
  const zones = [[-5.95, -4.35], [-2.75, -0.80], [0.80, 2.75], [4.35, 5.95]];
  [-1, 1].forEach(s => {
    for (const [x0, x1] of zones) {
      const len = x1 - x0, cx = (x0 + x1) / 2;
      const base = new THREE.Mesh(new THREE.BoxGeometry(len, 0.09, 0.44), m.seat);
      base.position.set(cx, 1.40, s * (halfInt - 0.29));
      base.castShadow = true;
      g.add(base);
      const back = new THREE.Mesh(new THREE.BoxGeometry(len, 0.46, 0.08), m.seat);
      back.position.set(cx, 1.66, s * (halfInt - 0.09));
      back.rotation.x = s * 0.13;
      g.add(back);
      const ped = new THREE.Mesh(new THREE.BoxGeometry(len - 0.14, 0.40, 0.28), m.seatShell);
      ped.position.set(cx, 1.15, s * (halfInt - 0.31));
      g.add(ped);
    }
  });

  // poteaux + poignées
  [-5.1, -3.55, -1.86, 0, 1.86, 3.55, 5.1].forEach(px => {
    [-1, 1].forEach(s => {
      const p = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, V.ceilingHeight - yi - 0.05, 8), m.pole);
      p.position.set(px, yi + (V.ceilingHeight - yi) / 2, s * (halfInt - 0.52));
      g.add(p);
      for (const hy of [1.66, 1.88]) {
        const h = new THREE.Mesh(new THREE.TorusGeometry(0.072, 0.010, 4, 10, Math.PI), m.handle);
        h.position.set(px, hy, s * (halfInt - 0.52));
        h.rotation.set(Math.PI / 2, 0, 0);
        g.add(h);
      }
    });
  });
  // barres longitudinales
  [-1, 1].forEach(s => {
    const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, L - 1.4, 8), m.pole);
    bar.rotation.z = Math.PI / 2;
    bar.position.set(0, 2.50, s * (halfInt - 0.46));
    g.add(bar);
  });
  // ─── Voyageurs (silhouettes crédibles, animées par le shader de porte) ──
  buildPassengers(g, m, halfInt, zones);

  // afficheur de destination intérieur
  const led = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.14, 0.02), m.led);
  led.position.set(0, 2.80, 0.001);
  led.rotation.y = Math.PI / 2;
  g.add(led);
  return g;
}

// ─────────────────────────────────────────────────────────────────────────────
//  UNE MOTRICE
// ─────────────────────────────────────────────────────────────────────────────
export function buildCar({ carNumber = 'M1', fleetNo = 'H71' } = {}) {
  const m = materialsFor(carNumber, fleetNo);
  const car = new THREE.Group();
  car.updateMatrixWorld(true);
  const openings = sideOpenings();

  car.add(buildLowerShell(m));
  car.add(buildCanopy(m));
  car.add(buildFascia(m));
  car.add(buildPillars(m, openings));
  car.add(buildWindows(m, openings));



  // gouttière / liseré métallique au raccord toit-caisse
  {
    const xs = stationsX();
    const capA = loft(xs, (x) => {
      const w = halfWidthAt(x), sh = shoulderAt(x);
      return [[-w - 0.012, sh + 0.012], [-w + 0.05, sh + 0.012]];
    }, (x) => [0.5 + x / V.bodyLength, 0]);
    const capB = loft(xs, (x) => {
      const w = halfWidthAt(x), sh = shoulderAt(x);
      return [[w - 0.05, sh + 0.012], [w + 0.012, sh + 0.012]];
    }, (x) => [0.5 + x / V.bodyLength, 0]);
    const cap = new THREE.Mesh(mergeGeos([capA, capB]), m.steel);
    car.add(cap);
  }

  // jupe + châssis
  const skirt = new THREE.Mesh(new THREE.BoxGeometry(V.bodyLength - 1.5, 0.22, V.trainWidth - 0.10), m.skirt);
  skirt.position.set(-0.35, 0.69, 0);
  skirt.castShadow = true;
  car.add(skirt);
  [-1, 1].forEach(s => {
    const beam = new THREE.Mesh(new THREE.BoxGeometry(V.bodyLength - 0.35, 0.10, 0.10), m.under);
    beam.position.set(0, 0.60, s * 0.76);
    car.add(beam);
  });
  [[-4.6, 0.61, 0.30, 0.6], [-1.9, 0.60, 0.36, 1.1], [1.9, 0.61, 0.30, 0.9]].forEach(([x, y, h, len]) => {
    const b = new THREE.Mesh(new THREE.BoxGeometry(len, h, 1.10), m.under);
    b.position.set(x, y, 0);
    b.castShadow = true;
    car.add(b);
  });

  // nez
  car.add(buildFront(m, fleetNo));

  // face arrière (extrémité accouplée) + soufflet
  const backPanel = new THREE.Mesh(new THREE.BoxGeometry(0.05, 2.12, 1.78), m.header);
  backPanel.position.set(-HALF + 0.03, 1.86, 0);
  car.add(backPanel);
  // intercirculation : passage libre entre les deux motrices (coursive
  // intérieure praticable par le voyageur)
  const frameT = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.14, 1.34), m.steel);
  frameT.position.set(-HALF + 0.02, 1.82 + 0.96, 0);
  car.add(frameT);
  [-1, 1].forEach(sg => {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.05, 1.86, 0.10), m.steel);
    post.position.set(-HALF + 0.02, 1.82, sg * 0.62);
    car.add(post);
  });
  // paroi intérieure du fond de caisse percée (côté coursive)
  [-1, 1].forEach(sg => {
    const w = new THREE.Mesh(new THREE.BoxGeometry(0.03, 1.9, (1.80 - 1.24) / 2), m.interiorWall);
    w.position.set(-HALF + 0.06, 1.85, sg * (0.62 + (1.80 - 1.24) / 4));
    car.add(w);
  });
  const ribGeos = [];
  for (let i = 0; i < 3; i++) {
    const g2 = new THREE.BoxGeometry(0.05, 2.14, 1.80);
    g2.translate(-HALF + 0.01 - i * 0.055, 1.86, 0);
    ribGeos.push(g2);
  }
  const bellows = new THREE.Mesh(mergeGeos(ribGeos), m.seal);
  bellows.castShadow = true;
  car.add(bellows);

  car.add(buildInterior(m));

  // bogies + roues
  const wheels = [];
  [-1, 1].forEach(sgn => {
    const bx = sgn * V.halfBogieBase;
    const bogie = buildBogie(m);
    bogie.position.set(bx, 0, 0);
    car.add(bogie);
    [-1, 1].forEach(sz => {
      const w = makeTyre(m);
      w.position.set(bx, V.wheelRadius, sz * V.halfGauge);
      w.userData.dynamic = true;
      car.add(w);
      wheels.push(w);
    });
    [-1, 1].forEach(sz => {
      const gw = makeGuideWheel(m);
      gw.position.set(bx + 0.42, 0.265, sz * (V.guideRailOffset - 0.05));
      gw.userData.dynamic = true;
      car.add(gw);
    });
  });

  mergeStatic(car);

  // portes (dynamiques, déplacées par shader) ajoutées après la fusion
  const doorUni = doorUniforms();
  car.add(buildDoors(m, openings, doorUni));
  car.userData.doorUniforms = doorUni;

  car.userData.wheels = wheels;
  car.userData.materials = m;
  return car;
}

// ─────────────────────────────────────────────────────────────────────────────
//  UNE RAME (2 motrices accouplées par leurs extrémités plates)
// ─────────────────────────────────────────────────────────────────────────────
export function buildTrain({ fleetNo = 'H71', number = 1 } = {}) {
  const rame = new THREE.Group();
  const offset = 6.42; // centre de chaque motrice
  // motrice avant (nez à +X)
  const carA = buildCar({ carNumber: 'M' + (number * 2 - 1), fleetNo });
  carA.position.x = offset;
  rame.add(carA);
  // motrice arrière (nez à -X) : rotation de 180°
  const carB = buildCar({ carNumber: 'M' + (number * 2), fleetNo });
  carB.rotation.y = Math.PI;
  carB.position.x = -offset;
  rame.add(carB);

  // soufflet d'intercirculation entre les deux motrices (visible depuis le quai)
  const m = carA.userData.materials;
  const bellowsRibs = [];
  for (let i = 0; i < 6; i++) {
    const g2 = new THREE.BoxGeometry(0.06, 2.05, 2.26);
    g2.translate(-0.16 + i * 0.065, 1.86, 0);
    bellowsRibs.push(g2);
  }
  const bellows = new THREE.Mesh(mergeGeos(bellowsRibs), m.seal);
  bellows.position.x = 0;
  rame.add(bellows);

  rame.userData.cars = [carA, carB];
  rame.userData.wheels = [...carA.userData.wheels, ...carB.userData.wheels];

  rame.userData.length = V.trainLength;
  return rame;
}

// ─── Rotation des roues ───────────────────────────────────────────────────
export function spinWheels(rame, distanceDelta) {
  const a = distanceDelta / V.wheelRadius;
  for (const w of rame.userData.wheels) w.rotation.z -= a;
}

// ─── Portes : t ∈ [0,1] (0 fermé, 1 ouvert) ───────────────────────────────
export function setDoors(rame, t) {
  const e = t * t * (3 - 2 * t);
  for (const c of rame.userData.cars) {
    if (c.userData.doorUniforms) c.userData.doorUniforms.uOpen.value = e;
  }
}

export function disposeTrainCaches() {
  for (const t of TEXCACHE.values()) if (t && t.dispose) t.dispose();
  for (const g of GEOCACHE.values()) if (g && g.dispose) g.dispose();
  TEXCACHE.clear(); GEOCACHE.clear(); MATCACHE.clear();
}
