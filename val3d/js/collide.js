// ─────────────────────────────────────────────────────────────────────────────
//  collide.js — le terrain « à pied » et les obstacles du monde
//  • la hauteur du sol est analytique : groundAt(x, z) = f(voie, prairie, remblai)
//    → on marche partout sur le terrain, on monte le talus, on passe le tunnel
//  • les obstacles verticaux sont des AABB indexées par un seau de 24 m
//  • tout est mis à jour au chargement (aucune allocation dans la boucle)
// ─────────────────────────────────────────────────────────────────────────────
import * as THREE from '../vendor/three.module.js';

export const GROUND_Y = -6.6;
const APRON = 78;

// hauteur du rail au-dessus du terrain ? (repris de world.js / sectionAt)
export function terrainTop(x) {
  return GROUND_Y;
}

// ─── Surfaces marchables ajoutées (quais, escaliers, passerelles) ─────────
// Chaque surface est un rectangle (x0..x1, z0..z1) dont la hauteur varie
// linéairement : y = y00 + (x-x0)*gx + (z-z0)*gz.
export class Surfaces {
  constructor() { this.list = []; }
  add(x0, x1, z0, z1, y, gx = 0, gz = 0, tag = '') {
    const s = { x0: Math.min(x0, x1), x1: Math.max(x0, x1), z0: Math.min(z0, z1), z1: Math.max(z0, z1), y, gx, gz, tag };
    this.list.push(s);
    return s;
  }
  // hauteur de la surface la plus haute compatible avec la position actuelle
  // (indexation par seau pour ne pas parcourir toutes les surfaces)
  bucket(c) { return this._b || (this._b = new Map()); }
  _key(i, k) { return i * 100003 + k; }
  buildIndex(cell = 12) {
    this.cell = cell;
    const m = new Map();
    for (const s of this.list) {
      const i0 = Math.floor(s.x0 / cell), i1 = Math.floor(s.x1 / cell);
      const k0 = Math.floor(s.z0 / cell), k1 = Math.floor(s.z1 / cell);
      for (let i = i0; i <= i1; i++) for (let k = k0; k <= k1; k++) {
        const key = this._key(i, k);
        let arr = m.get(key);
        if (!arr) { arr = []; m.set(key, arr); }
        arr.push(s);
      }
    }
    this._b = m;
    return m;
  }
  heightAt(x, z, yRef, stepUp) {
    let best = -Infinity;
    const c = this.cell || 12;
    const arr0 = this._b ? this._b.get(this._key(Math.floor(x / c), Math.floor(z / c))) : null;
    const cand = arr0 || this.list;
    for (const s of cand) {
      if (x < s.x0 || x > s.x1 || z < s.z0 || z > s.z1) continue;
      const y = s.y + (x - s.x0) * s.gx + (z - s.z0) * s.gz;
      if (y <= yRef + stepUp + 0.001 && y > best) best = y;
    }
    return best;
  }
}

// ─── Profil du sol ─────────────────────────────────────────────────────────
// Renvoie la hauteur du sol marchable en (x, z).
//   • dans l'emprise de la voie (|z - zc| < 4.6) : plateforme / tablier
//   • talus (4.6 → toe) : pente douce vers la prairie
//   • au-delà : prairie légèrement ondulée
export function makeGroundSampler({ railYAt, railZAt, surfaces = null, groundY = GROUND_Y }) {
  const smooth = (t) => t * t * (3 - 2 * t);
  const terrain = (x, z) => {
    const y = railYAt(x), zc = railZAt(x);
    void groundY;
    const d = Math.abs(z - zc);
    // plateforme de la voie (sous les rails) — non marchable en théorie mais le
    // personnage peut y être projeté : on l'y pose à la bonne hauteur
    const deck = y - 1.45;
    if (d <= 4.6) return Math.max(deck, GROUND_Y - 0.06);
    // talus : de deck (4.6 m) à la prairie
    const hgt = Math.max(0.35, deck - GROUND_Y);
    const toe = 4.6 + Math.max(1.2, hgt * 1.5);
    if (d < toe) {
      const t = smooth((d - 4.6) / (toe - 4.6));
      return deck * (1 - t) + (GROUND_Y - 0.06) * t;
    }
    // prairie : ondulation de terrain identique au maillage de world.js
    const xx = x, zz = z - zc;
    const edge = Math.min(1, Math.max(0, (Math.abs(zz) - 12) / 40));
    const h = 3.2 * Math.sin(xx / 190) * Math.cos(zz / 120) + 1.6 * Math.sin(xx / 61 + 2.1);
    if (d > APRON) return GROUND_Y - 0.05 + h * 0.55 * edge;   // hors couloir
    return GROUND_Y - 0.08;
  };
  return function groundAt(x, z, yRef = 999, stepUp = 0.5) {
    const t = terrain(x, z);
    if (!surfaces) return t;
    const s = surfaces.heightAt(x, z, yRef, stepUp);
    return s > t ? s : t;
  };
}

// ─── Obstacles (AABB) indexés spatialement ────────────────────────────────
export class Obstacles {
  constructor(cell = 24) {
    this.cell = cell;
    this.buckets = new Map();
    this.boxes = [];
  }
  _key(i, k) { return i * 100003 + k; }
  add(minX, minY, minZ, maxX, maxY, maxZ, tag = '') {
    const b = { minX, minY, minZ, maxX, maxY, maxZ, tag };
    this.boxes.push(b);
    const c = this.cell;
    for (let i = Math.floor(minX / c); i <= Math.floor(maxX / c); i++) {
      for (let k = Math.floor(minZ / c); k <= Math.floor(maxZ / c); k++) {
        const key = this._key(i, k);
        let arr = this.buckets.get(key);
        if (!arr) { arr = []; this.buckets.set(key, arr); }
        arr.push(b);
      }
    }
    return b;
  }
  // ajoute une boîte à partir d'un objet three.js (monde)
  addMesh(mesh, tag = '') {
    const box = new THREE.Box3().setFromObject(mesh);
    if (!isFinite(box.min.x) || !isFinite(box.max.x)) return null;
    if (box.max.y - box.min.y < 0.12) return null;         // surfaces au sol
    return this.add(box.min.x, box.min.y, box.min.z, box.max.x, box.max.y, box.max.z, tag);
  }
  near(x, z, out = []) {
    out.length = 0;
    const c = this.cell;
    const i0 = Math.floor((x - 2) / c), i1 = Math.floor((x + 2) / c);
    const k0 = Math.floor((z - 2) / c), k1 = Math.floor((z + 2) / c);
    for (let i = i0; i <= i1; i++) {
      for (let k = k0; k <= k1; k++) {
        const arr = this.buckets.get(this._key(i, k));
        if (!arr) continue;
        for (const b of arr) if (!out.includes(b)) out.push(b);
      }
    }
    return out;
  }
}

// ─── Résolution de collision (cylindre vertical vs AABB) ─────────────────
// Le personnage est un cylindre de rayon R entre footY et footY + height.
// On repousse horizontalement, axe par axe, avec un petit epsilon.
const _near = [];
export function resolveObstacles(obstacles, pos, radius, footY, height) {
  const headY = footY + height;
  obstacles.near(pos.x, pos.z, _near);
  let hit = false;
  for (const b of _near) {
    if (headY < b.minY + 0.02 || footY + 0.30 > b.maxY - 0.02) continue;  // on passe dessus / dessous
    // cercle vs rectangle en plan
    const cx = Math.max(b.minX, Math.min(b.maxX, pos.x));
    const cz = Math.max(b.minZ, Math.min(b.maxZ, pos.z));
    const dx = pos.x - cx, dz = pos.z - cz;
    const d2 = dx * dx + dz * dz;
    if (d2 > radius * radius) continue;
    hit = true;
    if (d2 > 1e-6) {
      const d = Math.sqrt(d2);
      pos.x += (dx / d) * (radius - d);
      pos.z += (dz / d) * (radius - d);
    } else {
      // centre à l'intérieur du rectangle : on sort par le plus petit côté
      const l = pos.x - b.minX, r = b.maxX - pos.x;
      const bk = pos.z - b.minZ, f = b.maxZ - pos.z;
      const m = Math.min(l, r, bk, f);
      if (m === l) pos.x = b.minX - radius;
      else if (m === r) pos.x = b.maxX + radius;
      else if (m === bk) pos.z = b.minZ - radius;
      else pos.z = b.maxZ + radius;
    }
  }
  return hit;
}

// sol praticable : on interdit la voie ferrée en pleine ligne (sécurité), mais
// on autorise la plateforme de la station (le quai est géré par stations.js)
export function isTrack(x, z, railZAt) {
  return Math.abs(z - railZAt(x)) < 1.85;
}
