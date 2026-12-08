// ─────────────────────────────────────────────────────────────────────────────
//  player.js — le voyageur incarné (avatar 3D, marche sur quai, montée en rame)
//  • déplacement à pied réaliste sur les quais (collisions, coursive, bordures)
//  • montée / descente uniquement portes ouvertes (portes palières ouvertes)
//  • voyage assis/debout dans la salle voyageurs de la rame
// ─────────────────────────────────────────────────────────────────────────────
import * as THREE from '../vendor/three.module.js';
import { VAL206 as V, LINE } from './config.js';
import { STATION_X, railYAt, railZAt, headingAt, trackOffsetAt, spacingAt } from './track.js';
import { PSD, platformEdgeAt } from './stations.js';

export const AVATAR = {
  eye: 1.635,          // hauteur des yeux (m)
  radius: 0.28,        // rayon d'encombrement
  walk: 1.45,          // m/s — marche
  run: 3.6,            // m/s — course
  stepUp: 0.20,        // marche franchissable
  boardReach: 2.10,    // distance de montée possible (m)
  floorY: 0.905,       // plancher de la rame au-dessus du rail
};

// ─── Avatar : corps simple mais crédible (veste sombre, jean, sac) ─────────
export function buildAvatar() {
  const g = new THREE.Group();
  const skin = new THREE.MeshStandardMaterial({ color: 0xc79a78, roughness: 0.72 });
  const hair = new THREE.MeshStandardMaterial({ color: 0x2b2018, roughness: 0.85 });
  const coat = new THREE.MeshStandardMaterial({ color: 0x2d3a4a, roughness: 0.78 });
  const jean = new THREE.MeshStandardMaterial({ color: 0x33383f, roughness: 0.85 });
  const shoe = new THREE.MeshStandardMaterial({ color: 0x1a1a1c, roughness: 0.7 });
  const bag = new THREE.MeshStandardMaterial({ color: 0x54382a, roughness: 0.75 });

  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.175, 0.36, 6, 14), coat);
  torso.position.y = 1.18;
  torso.castShadow = true;
  g.add(torso);

  // bassin
  const hips = new THREE.Mesh(new THREE.CapsuleGeometry(0.155, 0.12, 5, 12), jean);
  hips.position.y = 0.92;
  g.add(hips);

  const head = new THREE.Mesh(new THREE.SphereGeometry(0.108, 18, 14), skin);
  head.position.y = 1.62;
  head.scale.set(1, 1.12, 0.95);
  head.castShadow = true;
  g.add(head);
  // cheveux / calotte
  const cap = new THREE.Mesh(new THREE.SphereGeometry(0.112, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.58), hair);
  cap.position.set(0, 1.627, -0.004);
  cap.scale.set(1, 1.05, 1.0);
  g.add(cap);
  // nez (repère d'orientation, très discret)
  const nose = new THREE.Mesh(new THREE.SphereGeometry(0.022, 8, 6), skin);
  nose.position.set(0, 1.605, 0.104);
  g.add(nose);
  // cou
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.058, 0.09, 10), skin);
  neck.position.y = 1.505;
  g.add(neck);

  // épaules + bras (pivot à l'épaule)
  const arms = [];
  [-1, 1].forEach(s => {
    const pivot = new THREE.Group();
    pivot.position.set(s * 0.205, 1.37, 0);
    const upper = new THREE.Mesh(new THREE.CapsuleGeometry(0.052, 0.20, 4, 10), coat);
    upper.position.y = -0.13;
    pivot.add(upper);
    const fore = new THREE.Mesh(new THREE.CapsuleGeometry(0.045, 0.20, 4, 10), coat);
    fore.position.y = -0.38;
    pivot.add(fore);
    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.048, 10, 8), skin);
    hand.position.y = -0.52;
    pivot.add(hand);
    g.add(pivot);
    arms.push(pivot);
  });

  // jambes (pivot à la hanche)
  const legs = [];
  [-1, 1].forEach(s => {
    const pivot = new THREE.Group();
    pivot.position.set(s * 0.095, 0.93, 0);
    const thigh = new THREE.Mesh(new THREE.CapsuleGeometry(0.074, 0.28, 4, 10), jean);
    thigh.position.y = -0.19;
    pivot.add(thigh);
    const shin = new THREE.Mesh(new THREE.CapsuleGeometry(0.058, 0.42, 4, 10), jean);
    shin.position.y = -0.575;
    pivot.add(shin);
    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.105, 0.075, 0.26), shoe);
    foot.position.set(0, -0.855, 0.055);
    pivot.add(foot);
    g.add(pivot);
    legs.push(pivot);
  });

  // petit sac en bandoulière
  const strap = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.5, 0.02), bag);
  strap.position.set(0.09, 1.24, 0.16);
  strap.rotation.z = 0.24;
  g.add(strap);
  const sack = new THREE.Mesh(new THREE.BoxGeometry(0.20, 0.26, 0.10), bag);
  sack.position.set(-0.15, 1.00, -0.12);
  sack.rotation.y = 0.25;
  sack.castShadow = true;
  g.add(sack);

  g.userData.limbs = { arms, legs, head, torso };
  g.userData.phase = 0;
  g.userData.walking = 0;
  return g;
}

// ─── État du voyageur ──────────────────────────────────────────────────────
export class Player {
  constructor({ scene, line, rams, stations, stationGroups }) {
    this.line = line;
    this.rams = rams;
    this.stations = stations;                 // [{x, name, theme, ...}]
    this.stationGroups = stationGroups;       // groupes three.js
    this.group = buildAvatar();
    scene.add(this.group);

    this.mode = 'platform';                   // 'platform' | 'train'
    this.stIdx = 0;                           // station courante
    this.u = 0;                               // abscisse le long du quai (relatif au centre station)
    this.v = 0.85;                            // écart latéral sur le quai (m)
    this.side = 1;                            // côté du quai (quais latéraux)
    this.yaw = Math.PI * 0.5;                 // orientation du regard
    this.pitch = -0.05;
    this.walkPhase = 0;
    this.speed = 0;
    this.trainIdx = -1;
    this.carIdx = 0;
    this.lx = 0;                              // position dans la rame (longitudinale)
    this.lz = 0;                              // position dans la rame (transversale)
    this.riding = false;
    this.prompt = '';
    this.blocked = false;
    this.vel = new THREE.Vector3();
    this.pos = new THREE.Vector3();
    this.spawn(0);
  }

  // ─── Limites du quai ─────────────────────────────────────────────────────
  platformBounds() {
    const st = this.stations[this.stIdx];
    const underground = st.theme === 'souterrain';
    const edge = platformEdgeAt(st.x);
    const along = LINE.platformLength / 2 - 1.2;
    if (underground) {
      // quai latéral : de la porte palière jusqu'au mur
      const inner = edge + AVATAR.radius + 0.15;
      const outer = edge + 3.1 - AVATAR.radius - 0.35;
      return {
        uMin: -along, uMax: along,
        vMin: this.side > 0 ? inner : -outer,
        vMax: this.side > 0 ? outer : -inner,
      };
    }
    const half = edge - AVATAR.radius - 0.10;   // quai central
    return { uMin: -along, uMax: along, vMin: -half, vMax: half };
  }

  // ─── Placement initial ───────────────────────────────────────────────────
  spawn(stIdx = 0) {
    this.mode = 'platform';
    this.riding = false;
    this.stIdx = Math.max(0, Math.min(this.stations.length - 1, stIdx));
    const st = this.stations[this.stIdx];
    this.side = st.theme === 'souterrain' ? -1 : 1;
    this.u = -8;
    this.v = st.theme === 'souterrain' ? -(platformEdgeAt(st.x) + 1.5) : 0.8;
    this.yaw = Math.PI * 0.5;
    this.pitch = -0.04;
    this.placeOnPlatform();
  }

  // ─── Coordonnées quai (u, v) → monde ─────────────────────────────────────
  stationWorld(u, v, stIdx = this.stIdx) {
    const st = this.stations[stIdx];
    const h = headingAt(st.x);
    const c = Math.cos(h), s = Math.sin(h);
    return new THREE.Vector3(
      st.x + u * c + v * s,
      railYAt(st.x) + 0.95,
      railZAt(st.x) - u * s + v * c,
    );
  }

  placeOnPlatform() {
    const b = this.platformBounds();
    this.u = Math.max(b.uMin, Math.min(b.uMax, this.u));
    this.v = Math.max(b.vMin, Math.min(b.vMax, this.v));
    this.pos.copy(this.stationWorld(this.u, this.v));
    this.group.position.copy(this.pos);
    this.group.rotation.y = this.yaw;
  }

  // ─── Train à quai (pour la montée) ───────────────────────────────────────
  trainAtPlatform() {
    const st = this.stations[this.stIdx];
    let best = -1, bd = 1e9;
    for (let i = 0; i < this.rams.length; i++) {
      const r = this.rams[i];
      if (!r || !r.train) continue;
      const t = r.train;
      const d = Math.abs(t.x - st.x);
      if (t.doorCommand && d < 14 && d < bd) { bd = d; best = i; }
    }
    return best;
  }

  canBoard() {
    if (this.mode !== 'platform') return false;
    const i = this.trainAtPlatform();
    if (i < 0) return false;
    // les portes palières doivent être ouvertes (elles suivent la rame)
    const psdOpen = this.line.psd[this.stIdx] ? this.line.psd[this.stIdx].open : 0;
    if (psdOpen < 0.5) return false;
    const door = this.nearestDoor(i);
    return !!door && door.dist < this.boardReach;
  }

  // Porte la plus proche de la rame — repère calculé depuis la géométrie de la
  // voie (indépendant de l'ordre de mise à jour des matrices three.js)
  // portée de montée : sur un quai central on traverse la largeur du quai
  get boardReach() {
    const st = this.stations[this.stIdx];
    return st.theme === 'souterrain' ? AVATAR.boardReach : 3.4;
  }

  nearestDoor(ramIdx) {
    const ram = this.rams[ramIdx];
    if (!ram) return null;
    const t = ram.train;
    const refX = t.x;
    const y = railYAt(refX);
    const zc = railZAt(refX) + trackOffsetAt(refX, t.dir > 0 ? 1 : -1);
    const h = headingAt(refX) + (t.dir > 0 ? 0 : Math.PI);
    const c = Math.cos(h), s = Math.sin(h);
    let best = null;
    for (const off of PSD.offsets()) {
      for (const side of [-1, 1]) {
        // repère rame : x le long, z en travers (comme le groupe 3D)
        const wx = refX + off * c - side * (V.halfWidth + 0.06) * s;
        const wz = zc - off * s - side * (V.halfWidth + 0.06) * c;
        const wy = y + AVATAR.floorY;
        const d = Math.hypot(wx - this.pos.x, wy - this.pos.y, wz - this.pos.z);
        if (!best || d < best.dist) {
          best = { off, side, dist: d, world: new THREE.Vector3(wx, wy, wz), carIdx: off < 0 ? 0 : 1 };
        }
      }
    }
    return best;
  }

  // ─── Montée en rame ──────────────────────────────────────────────────────
  board() {
    const i = this.trainAtPlatform();
    if (i < 0) return false;
    const door = this.nearestDoor(i);
    if (!door) return false;
    this.mode = 'train';
    this.riding = true;
    this.trainIdx = i;
    this.carIdx = door.carIdx;
    const cc = PSD.carCentres[door.carIdx];
    // on se place dans la caisse, à hauteur de la porte médiane de cette caisse
    this.lx = cc;
    this.lz = 0.34 * door.side;
    this.prompt = '';
    this.placeInTrain();
    this.faceForwardInside();
    return true;
  }

  placeInTrain() {
    const g = this.rams[this.trainIdx].group;
    g.updateMatrixWorld(true);
    const lp = new THREE.Vector3(this.lx, AVATAR.floorY, this.lz).applyMatrix4(g.matrixWorld);
    this.pos.copy(lp);
    this.group.position.copy(lp);
    this.faceInsideTrain();
  }

  // orientation du voyageur : il regarde vers l'avant dans le sens de la marche
  faceInsideTrain() {
    const r = this.rams[this.trainIdx];
    if (!r) return;
    const sgn = r.train.dir > 0 ? 1 : -1;
    this.group.rotation.y = r.group.rotation.y + (sgn > 0 ? -Math.PI / 2 : Math.PI / 2);
  }

  // yaw de la caméra aligné sur le sens de marche à l'intérieur de la rame
  faceForwardInside() {
    const r = this.rams[this.trainIdx];
    if (!r) return;
    const sgn = r.train.dir > 0 ? 1 : -1;
    this.yaw = r.group.rotation.y + (sgn > 0 ? -Math.PI / 2 : Math.PI / 2);
    this.pitch = -0.06;
  }

  // ─── Descente ────────────────────────────────────────────────────────────
  canAlight() {
    if (this.mode !== 'train') return false;
    const t = this.rams[this.trainIdx].train;
    if (!t.doorCommand || t.state !== 'DWELL') return false;
    const idx = this.stations.findIndex(s => Math.abs(s.x - t.x) < 10);
    if (idx < 0) return false;
    return this.line.psd[idx].open > 0.55;
  }

  alight() {
    const t = this.rams[this.trainIdx].train;
    const idx = this.stations.findIndex(s => Math.abs(s.x - t.x) < 10);
    if (idx < 0) return false;
    const st = this.stations[idx];
    this.mode = 'platform';
    this.riding = false;
    this.stIdx = idx;
    const underground = st.theme === 'souterrain';
    const side = this.lz >= 0 ? 1 : -1;
    this.side = underground ? side : 1;
    this.u = Math.max(-12, Math.min(12, this.lx));
    const edge = platformEdgeAt(st.x);
    // on ressort à 1,1 m des portes palières (comme un vrai voyageur)
    this.v = underground ? side * (edge + 1.15) : (side > 0 ? 1.05 : -1.05);
    this.placeOnPlatform();
    this.trainIdx = -1;
    return true;
  }

  // ─── Mise à jour ─────────────────────────────────────────────────────────
  update(dt, input) {
    const fwd = (input.forward ? 1 : 0) - (input.back ? 1 : 0);
    const strafe = (input.right ? 1 : 0) - (input.left ? 1 : 0);
    const moving = fwd !== 0 || strafe !== 0;
    const targetSpeed = moving ? (input.run ? AVATAR.run : AVATAR.walk) : 0;

    if (this.mode === 'train') {
      this.updateInTrain(dt, input, fwd, strafe, targetSpeed, moving);
    } else {
      this.updateOnPlatform(dt, input, fwd, strafe, targetSpeed, moving);
    }

    // animation des membres
    const ud = this.group.userData;
    const want = Math.min(1, this.speed / AVATAR.walk);
    ud.walking += (want - ud.walking) * Math.min(1, dt * 8);
    this.walkPhase += this.speed * dt * 2.6;
    const amp = 0.55 * ud.walking;
    ud.limbs.legs[0].rotation.x = Math.sin(this.walkPhase) * amp;
    ud.limbs.legs[1].rotation.x = -Math.sin(this.walkPhase) * amp;
    ud.limbs.arms[0].rotation.x = -Math.sin(this.walkPhase) * amp * 0.8;
    ud.limbs.arms[1].rotation.x = Math.sin(this.walkPhase) * amp * 0.8;
    ud.limbs.torso.position.y = 1.18 + Math.sin(this.walkPhase * 2) * 0.012 * ud.walking;
    ud.limbs.head.rotation.x = 0; // (le regard est géré par la caméra)
  }

  updateOnPlatform(dt, input, fwd, strafe, targetSpeed, moving) {
    // direction de déplacement dans le repère du quai
    let du = 0, dv = 0;
    if (moving) {
      const yaw = this.yaw;
      // avant de la caméra (projection horizontale)
      const fx = Math.sin(yaw), fz = Math.cos(yaw);
      const h = headingAt(this.stations[this.stIdx].x);
      const c = Math.cos(h), s = Math.sin(h);
      // passage monde → repère quai (u le long de la voie, v en travers)
      const su = fx * c - fz * s;
      const sv = fx * s + fz * c;
      du = su * fwd - sv * strafe;
      dv = sv * fwd + su * strafe;
      const len = Math.hypot(du, dv) || 1;
      du /= len; dv /= len;
    }
    const step = targetSpeed * dt;
    const b = this.platformBounds();
    const nu = Math.max(b.uMin, Math.min(b.uMax, this.u + du * step));
    const nv = Math.max(b.vMin, Math.min(b.vMax, this.v + dv * step));
    this.speed = Math.hypot(nu - this.u, nv - this.v) / Math.max(1e-4, dt);
    this.blocked = (Math.abs(nu - this.u) < 1e-4 && Math.abs(nv - this.v) < 1e-4 && moving);
    this.u = nu; this.v = nv;
    this.placeOnPlatform();
    this.group.rotation.y = this.yaw;
    this.prompt = this.canBoard() ? 'Appuyez sur E pour monter' : '';
  }

  updateInTrain(dt, input, fwd, strafe, targetSpeed, moving) {
    const g = this.rams[this.trainIdx].group;
    const cc = PSD.carCentres[this.carIdx];
    let du = 0, dv = 0;
    if (moving) {
      // la caméra regarde dans le sens de la marche : on convertit en repère rame
      const yawRel = this.yaw - (g.rotation.y + Math.PI / 2);
      const c = Math.cos(yawRel), s = Math.sin(yawRel);
      du = c * fwd - s * strafe;
      dv = s * fwd + c * strafe;
      const len = Math.hypot(du, dv) || 1;
      du /= len; dv /= len;
    }
    const step = targetSpeed * dt;
    let nlx = this.lx + du * step;
    let nlz = this.lz + dv * step;
    // cloisons : on reste dans la caisse, sauf passage par la coursive centrale
    const otherCc = PSD.carCentres[1 - this.carIdx];
    if (Math.abs(nlx - cc) > 5.45) {
      // passage par la coursive centrale (intercirculation)
      if (Math.abs(nlx) < 1.05) this.carIdx = nlx < 0 ? 0 : 1;
      else nlx = cc + Math.sign(nlx - cc) * 5.45;
    }
    nlx = Math.max(-12.0, Math.min(12.0, nlx));
    void otherCc;
    nlz = Math.max(-0.72, Math.min(0.72, nlz));
    const prev = new THREE.Vector3(this.lx, 0, this.lz);
    this.speed = Math.hypot(nlx - this.lx, nlz - this.lz) / Math.max(1e-4, dt);
    this.lx = nlx; this.lz = nlz;
    void prev;
    g.updateMatrixWorld(true);
    const lp = new THREE.Vector3(this.lx, AVATAR.floorY, this.lz).applyMatrix4(g.matrixWorld);
    this.pos.copy(lp);
    this.group.position.copy(lp);
    // le voyageur est solidaire de la caisse
    this.group.rotation.y = g.rotation.y - Math.PI / 2;
    this.prompt = this.canAlight() ? 'Appuyez sur E pour descendre' : '';
  }

  // ─── Position / orientation de la caméra ────────────────────────────────
  eyePosition() {
    return new THREE.Vector3(this.pos.x, this.pos.y + AVATAR.eye, this.pos.z);
  }
  lookDirection() {
    return new THREE.Vector3(
      Math.sin(this.yaw) * Math.cos(this.pitch),
      Math.sin(this.pitch),
      Math.cos(this.yaw) * Math.cos(this.pitch),
    );
  }
}
