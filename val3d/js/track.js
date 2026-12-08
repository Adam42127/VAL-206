// ─────────────────────────────────────────────────────────────────────────────
//  track.js — tracé de la ligne, voie VAL (pistes béton, rails de guidage,
//  3e rail latéral), et géométrie de la voie qui suit le profil en long.
// ─────────────────────────────────────────────────────────────────────────────
import * as THREE from '../vendor/three.module.js';
import { VAL206 as V, LINE } from './config.js';
import { canvasTexture, makeCanvas, addNoise, mulberry32, matStd } from './lib.js';
import { concreteTex, runningSurfaceTex, gravelTex, brushedSteelTex } from './textures.js';

// ─── Profil en long & tracé en plan ─────────────────────────────────────────
// gares et altitude du plan de roulement
export const STATION_X = [];         // abscisse du centre de chaque station
export const STATION_ELEV = [0, 0, 7.4, -13.5];

// Construction des abscisses : les interstations sont enchaînées depuis 0
// (+ de la place à gauche pour le tiroir de rebroussement du terminus A)
export const X0 = -260;              // extrémité du tiroir ouest
let acc = 0;
LINE.stations.forEach((st, i) => {
  if (i > 0) acc += LINE.interstation[i - 1];
  STATION_X.push(acc);
});
export const STATION_HALF = LINE.platformLength / 2; // 15 m
export const X_END = STATION_X[STATION_X.length - 1] + 240;

// hauteur du plan de roulement : paliers en station, rampes lissées entre elles
export function railYAt(x) {
  const n = STATION_X.length;
  if (x <= STATION_X[0]) return STATION_ELEV[0] + (x - STATION_X[0]) * 0.0;
  if (x >= STATION_X[n - 1]) return STATION_ELEV[n - 1];
  for (let i = 0; i < n - 1; i++) {
    const a = STATION_X[i], b = STATION_X[i + 1];
    if (x >= a && x <= b) {
      const flatA = a + STATION_HALF + 24;    // fin du palier de sortie
      const flatB = b - STATION_HALF - 24;    // début du palier d'entrée
      const ya = STATION_ELEV[i], yb = STATION_ELEV[i + 1];
      if (x <= flatA) return ya;
      if (x >= flatB) return yb;
      const t = (x - flatA) / (flatB - flatA);
      const s = t * t * (3 - 2 * t);
      // profil en S avec raccordements (déclivité max ~5 %)
      return ya + (yb - ya) * s;
    }
  }
  return STATION_ELEV[n - 1];
}

// tracé en plan : très légères courbes, nulles à l'aplomb des stations
export function railZAt(x) {
  let z = 0;
  // deux courbes douces, chacune annulée près des stations
  z += 26 * Math.sin((x + 40) / 420) * fadeStations(x, 175);
  z += -14 * Math.sin((x - 120) / 260) * fadeStations(x, 150);
  return z;
}
// annule la courbure à proximité immédiate des stations
function fadeStations(x, range) {
  let f = 1;
  for (const sx of STATION_X) {
    const d = Math.abs(x - sx);
    if (d < STATION_HALF + range) {
      const t = Math.min(1, Math.max(0, (d - STATION_HALF) / range));
      f = Math.min(f, t * t * (3 - 2 * t));
    }
  }
  return f;
}

// cap (heading) de la voie en ce point
export function headingAt(x) {
  const dz = (railZAt(x + 0.5) - railZAt(x - 0.5));
  return Math.atan2(dz, 1.0);
}

// ─── Convergence des voies dans les tiroirs de rebroussement ──────────────
// Les deux voies de quai se rejoignent en une voie unique au-delà des terminus.
export function mergeFactorAt(x) {
  // tiroir ouest (derrière la station 0) et tiroir est (derrière la dernière)
  const westEnd = STATION_X[0] - STATION_HALF - 26;
  const eastStart = STATION_X[STATION_X.length - 1] + STATION_HALF + 26;
  let m = 1;
  if (x < westEnd) {
    const t = Math.min(1, (westEnd - x) / 42);
    m = Math.min(m, 1 - (t * t * (3 - 2 * t)));
  }
  if (x > eastStart) {
    const t = Math.min(1, (x - eastStart) / 42);
    m = Math.min(m, 1 - (t * t * (3 - 2 * t)));
  }
  return m;
}
// écartement variable : quais centraux en aérien, quais latéraux en souterrain
export function spacingAt(x) {
  // dans le rayon de la station souterraine (dernière) : quais latéraux
  const last = STATION_X[STATION_X.length - 1];
  const dLast = Math.abs(x - last);
  const wide = Math.max(0, 1 - Math.min(1, dLast / (STATION_HALF + 30)));
  const t = wide * wide * (3 - 2 * wide);
  return LINE.trackSpacing + (LINE.trackSpacingTunnel - LINE.trackSpacing) * t;
}
export function trackOffsetAt(x, side) {
  return side * (spacingAt(x) / 2) * mergeFactorAt(x);
}

// point 3D du centre de voie
export function trackPoint(x, side = 0, dy = 0) {
  const zc = railZAt(x), y = railYAt(x), h = headingAt(x);
  const off = trackOffsetAt(x, Math.sign(side));
  return new THREE.Vector3(x - Math.sin(h) * off, y + dy, zc + Math.cos(h) * off);
}

// ─── Construction d'une bande (ruban) le long du tracé ─────────────────────
// section(x) -> { center:[u,v], width, top, thickness }  (u = écart latéral)
// construit un caisson extrudé le long du tracé
function ribbon(x0, x1, step, sideOffset, profileFn, uvScale = 1) {
  const pos = [], uv = [], idx = [];
  const xs = [];
  for (let x = x0; x < x1; x += step) xs.push(x);
  xs.push(x1);
  const N = xs.length;
  // profil : liste de points [u, v] (u = Z local, v = Y local), contour fermé
  const M = profileFn(xs[0], sideOffset).length;
  for (let i = 0; i < N; i++) {
    const x = xs[i];
    const y = railYAt(x), zc = railZAt(x), h = headingAt(x);
    const prof = profileFn(x, sideOffset);
    const cos = Math.cos(h), sin = Math.sin(h);
    for (let j = 0; j < M; j++) {
      const [u, v] = prof[j];
      // repère local : avance (cos,sin) en XZ ; latéral (-sin, cos)
      pos.push(x - sin * u, y + v, zc + cos * u);
      uv.push(x * uvScale, j / (M - 1));
    }
  }
  for (let i = 0; i < N - 1; i++) {
    for (let j = 0; j < M - 1; j++) {
      const a = i * M + j, b = a + 1, c = (i + 1) * M + j, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// ─── Profil d'un rail de guidage (HEB 140 simplifié) ──────────────────────
function guideRailProfile(uCenter, top, height = 0.14, width = 0.14) {
  const hw = width / 2;
  const b = top - height;
  return [
    [uCenter - hw, b],
    [uCenter - hw, b + 0.02],
    [uCenter - hw * 0.55, b + 0.03],
    [uCenter - hw * 0.55, top - 0.02],
    [uCenter - hw, top],
    [uCenter - hw, top + 0.001],
    [uCenter + hw, top + 0.001],
    [uCenter + hw, top - 0.02],
    [uCenter + hw * 0.55, top - 0.03],
    [uCenter + hw * 0.55, b + 0.02],
    [uCenter + hw, b],
    [uCenter - hw, b],
  ];
}

// ─── Béton de la piste de roulement (2 poutres par voie) ─────────────────
export function buildRunningBeams(x0, x1, side) {
  const geoms = [];
  [-1, 1].forEach(s => {
    const hw = V.beamWidth / 2;
    geoms.push(ribbon(x0, x1, 1.2, 0, (x) => {
      const uC = trackOffsetAt(x, side) + s * V.halfGauge;
      return [
        [uC - hw, -V.beamThickness], [uC + hw, -V.beamThickness],
        [uC + hw, 0], [uC - hw, 0], [uC - hw, -V.beamThickness],
      ];
    }));
  });
  return geoms;
}

// ─── Rails de guidage latéraux + 3e rail ─────────────────────────────────
export function buildGuideRails(x0, x1, side) {
  const geoms = [];
  [-1, 1].forEach(s => {
    geoms.push(ribbon(x0, x1, 1.0, 0, (x) => {
      const uC = trackOffsetAt(x, side) + s * V.guideRailOffset;
      return guideRailProfile(uC, V.guideRailTop, 0.14, 0.14);
    }));
  });
  return geoms;
}

// ─── Voie complète (une direction) ───────────────────────────────────────
export function buildTrack(x0, x1, side, materials) {
  const g = new THREE.Group();

  // dalle / radier
  const slab = ribbon(x0, x1, 1.6, 0, (x) => {
    const off = trackOffsetAt(x, side);
    return [
      [off - 1.75, -0.42], [off + 1.75, -0.42],
      [off + 1.75, -0.10], [off - 1.75, -0.10], [off - 1.75, -0.42],
    ];
  });
  const slabMesh = new THREE.Mesh(slab, materials.slab);
  slabMesh.receiveShadow = true;
  g.add(slabMesh);

  // poutres de roulement
  for (const bg of buildRunningBeams(x0, x1, side)) {
    const m = new THREE.Mesh(bg, materials.running);
    m.receiveShadow = true;
    g.add(m);
  }
  // rails de guidage
  for (const rg of buildGuideRails(x0, x1, side)) {
    const m = new THREE.Mesh(rg, materials.rail);
    m.castShadow = true;
    m.receiveShadow = true;
    g.add(m);
  }
  // 3e rail d'alimentation (à l'extérieur de la voie, sous les frotteurs)
  const third = ribbon(x0, x1, 1.2, 0, (x) => {
    const u3 = trackOffsetAt(x, side) + side * (V.guideRailOffset + 0.30);
    return [
      [u3 - 0.055, 0.20], [u3 + 0.055, 0.20],
      [u3 + 0.055, 0.30], [u3 - 0.055, 0.30], [u3 - 0.055, 0.20],
    ];
  });
  g.add(new THREE.Mesh(third, materials.thirdRail));

  // supports isolants du 3e rail, tous les 3,5 m
  const insGeos = [];
  for (let x = x0; x < x1; x += 3.5) {
    const y = railYAt(x), zc = railZAt(x), h = headingAt(x);
    const u3 = trackOffsetAt(x, side) + side * (V.guideRailOffset + 0.30);
    const box = new THREE.BoxGeometry(0.10, 0.16, 0.12);
    const sin = Math.sin(h), cos = Math.cos(h);
    box.translate(x - sin * u3, y + 0.10, zc + cos * u3);
    insGeos.push(box);
  }
  if (insGeos.length) {
    const merged = mergeSimple(insGeos);
    g.add(new THREE.Mesh(merged, materials.insulator));
  }
  return g;
}

function mergeSimple(geos) {
  const list = geos.map(g => (g.index ? g.toNonIndexed() : g));
  let total = 0;
  for (const g of list) total += g.attributes.position.count;
  const pos = new Float32Array(total * 3), nor = new Float32Array(total * 3), uv = new Float32Array(total * 2);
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

// ─── Matériaux de voie ───────────────────────────────────────────────────
export function trackMaterials() {
  return {
    slab: new THREE.MeshStandardMaterial({ map: concreteTex(0x5a5b57), roughness: 0.92, metalness: 0.02 }),
    running: new THREE.MeshStandardMaterial({ map: runningSurfaceTex(), roughness: 0.86, metalness: 0.04 }),
    rail: new THREE.MeshStandardMaterial({ color: 0x6d6f6c, roughness: 0.42, metalness: 0.72 }),
    thirdRail: new THREE.MeshStandardMaterial({ color: 0x54504a, roughness: 0.5, metalness: 0.7 }),
    insulator: new THREE.MeshStandardMaterial({ color: 0x9a8264, roughness: 0.55, metalness: 0.05 }),
  };
}

// ─── Repère du train le long de la ligne ────────────────────────────────
// La position d'un train est donnée par son abscisse X (m). On renvoie
// la position/rotation du centre de la rame.
export function poseAt(x, dir, out = {}) {
  const y = railYAt(x), z = railZAt(x), h = headingAt(x);
  // dir = +1 : nez vers +X ; dir = -1 : nez vers -X
  out.position = out.position || new THREE.Vector3();
  out.position.set(x, y, z);
  out.rotationY = h + (dir > 0 ? 0 : Math.PI);
  return out;
}

// distance curviligne entre deux abscisses (approximation par pas de 1 m)
const arcTable = [];
export function buildArcTable() {
  arcTable.length = 0;
  let s = 0;
  const step = 1;
  let prev = { y: railYAt(X0), z: railZAt(X0) };
  arcTable.push({ x: X0, s: 0 });
  for (let x = X0 + step; x <= X_END + 40; x += step) {
    const y = railYAt(x), z = railZAt(x);
    s += Math.hypot(step, y - prev.y, z - prev.z);
    arcTable.push({ x, s });
    prev = { y, z };
  }
}
export function arcToX(s) {
  if (!arcTable.length) buildArcTable();
  if (s <= 0) return arcTable[0].x;
  let lo = 0, hi = arcTable.length - 1;
  while (lo < hi - 1) {
    const mid = (lo + hi) >> 1;
    if (arcTable[mid].s < s) lo = mid; else hi = mid;
  }
  const a = arcTable[lo], b = arcTable[hi];
  const t = (s - a.s) / Math.max(1e-6, b.s - a.s);
  return a.x + (b.x - a.x) * t;
}
export function xToArc(x) {
  if (!arcTable.length) buildArcTable();
  const i = Math.max(0, Math.min(arcTable.length - 1, Math.round(x - X0)));
  return arcTable[i].s;
}
