// ─────────────────────────────────────────────────────────────────────────────
//  player.js — le voyageur incarné, vue subjective (POV)
//  • déplacement libre en 3D sur tout le terrain (prairie, talus, quais,
//    parvis, salle des billets, tunnel) — la hauteur du sol est analytique
//  • collisions : obstacles AABB (bâtiments, murs, mobilier), rames, clôtures
//  • montée / descente : uniquement portes ouvertes, au niveau d'une porte
//  • à bord : on marche debout dans la salle voyageurs, on passe la coursive,
//    on prend un siège, on regarde le décor défiler par les baies
// ─────────────────────────────────────────────────────────────────────────────
import * as THREE from '../vendor/three.module.js';
import { VAL206 as V, LINE } from './config.js';
import { STATION_X, STATION_HALF, railYAt, railZAt, headingAt, trackOffsetAt, X0, X_END } from './track.js';
import { PSD, platformEdgeAt } from './stations.js';
import { makeGroundSampler, resolveObstacles, Obstacles } from './collide.js';

export const AVATAR = {
  eye: 1.635,          // hauteur des yeux (m)
  height: 1.78,        // taille totale
  radius: 0.30,        // rayon d'encombrement
  walk: 1.55,          // m/s — marche
  run: 4.1,            // m/s — course
  stepUp: 0.45,        // hauteur franchie d'un pas (talus, marches)
  boardReach: 2.30,    // distance de montée possible (m)
  floorY: V.floorHeight,   // plancher de la rame au-dessus du rail
};

// ─── Avatar : corps crédible (veste, jean, sac) ───────────────────────────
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
  const hips = new THREE.Mesh(new THREE.CapsuleGeometry(0.155, 0.12, 5, 12), jean);
  hips.position.y = 0.92;
  g.add(hips);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.108, 18, 14), skin);
  head.position.y = 1.62;
  head.scale.set(1, 1.12, 0.95);
  head.castShadow = true;
  g.add(head);
  const cap = new THREE.Mesh(new THREE.SphereGeometry(0.112, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.58), hair);
  cap.position.set(0, 1.627, -0.004);
  cap.scale.set(1, 1.05, 1.0);
  g.add(cap);
  const nose = new THREE.Mesh(new THREE.SphereGeometry(0.022, 8, 6), skin);
  nose.position.set(0, 1.605, 0.104);
  g.add(nose);
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.058, 0.09, 10), skin);
  neck.position.y = 1.505;
  g.add(neck);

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
  constructor({ scene, line, rams, stations, stationGroups, obstacles, surfaces, halls }) {
    this.line = line;
    this.rams = rams;
    this.stations = stations;
    this.stationGroups = stationGroups;
    this.group = buildAvatar();
    scene.add(this.group);

    this.groundAt = makeGroundSampler({ railYAt, railZAt, surfaces });
    this.obstacles = obstacles || new Obstacles();
    this.halls = halls || [];

    this.mode = 'world';                      // 'world' | 'train'
    this.pos = new THREE.Vector3();           // pieds
    this.vel = new THREE.Vector3();
    this.yaw = Math.PI * 0.5;
    this.pitch = -0.03;
    this.walkPhase = 0;
    this.speed = 0;
    this.trainIdx = -1;
    this.carIdx = 0;
    this.lx = 0; this.lz = 0;                 // position dans la rame
    this.riding = false;
    this.prompt = '';
    this.blocked = false;
    this.seated = false;
    this.grounded = true;
    this.stIdx = 0;                           // station la plus proche (HUD)
    this.eyeOffset = AVATAR.eye;
    this.spawn(0);
  }

  // ─── Apparition : sur le parvis de la station de départ ────────────────
  spawn(stIdx = 0) {
    this.mode = 'world';
    this.riding = false;
    this.trainIdx = -1;
    this.stIdx = Math.max(0, Math.min(this.stations.length - 1, stIdx));
    const st = this.stations[this.stIdx];
    const H = this.halls[this.stIdx];
    if (!H) { this.pos.set(st.x, railYAt(st.x) + 0.95, railZAt(st.x) + 1.4); this.place(); return; }
    // provisoire : coordonnées locales de la station (replacées juste après)
    const e = H.entry;
    const hd = headingAt(st.x);
    const c = Math.cos(hd), s = Math.sin(hd);
    this.pos.copy(this.localToWorld(e.x, e.z, e.y, st.x, railYAt(st.x), railZAt(st.x), hd));
    this.pos.y = Math.max(this.pos.y, this.groundAt(this.pos.x, this.pos.z, this.pos.y + 4, 6.0));
    // regard vers la porte d'entrée (vers -z local)
    this.yaw = Math.atan2(-s, -c);
    this.pitch = -0.02;
    this.place();
  }

  // repère station → monde
  localToWorld(x, z, y, ox, oy, oz, h) {
    const c = Math.cos(h), s = Math.sin(h);
    return new THREE.Vector3(ox + x * c + z * s, oy + y, oz - x * s + z * c);
  }

  // ─── Positionnement / rendu de l'avatar ─────────────────────────────────
  place() {
    this.group.position.copy(this.pos);
    this.group.rotation.y = this.yaw;
    this.group.visible = true;
  }

  eyePosition() {
    return new THREE.Vector3(this.pos.x, this.pos.y + this.eyeOffset, this.pos.z);
  }
  lookDirection() {
    return new THREE.Vector3(
      Math.sin(this.yaw) * Math.cos(this.pitch),
      Math.sin(this.pitch),
      Math.cos(this.yaw) * Math.cos(this.pitch),
    );
  }

  // ─── Station la plus proche (HUD) ───────────────────────────────────────
  updateNearestStation() {
    let best = this.stIdx, bd = 1e9;
    this.stations.forEach((st, i) => {
      const d = Math.abs(st.x - this.pos.x);
      if (d < bd) { bd = d; best = i; }
    });
    this.stIdx = best;
    return bd;
  }

  // ─── Rame à quai / à portée ──────────────────────────────────────────────
  trainsetOf(trainIdx) {
    const r = this.rams[trainIdx];
    return r ? r.train : null;
  }

  // rame la plus proche dont une porte est ouverte et accessible
  boardableRame() {
    let best = null;
    for (let i = 0; i < this.rams.length; i++) {
      const t = this.rams[i].train;
      if (!t || !t.doorCommand) continue;
      const door = this.nearestDoorOf(i);
      if (!door) continue;
      if (door.dist > AVATAR.boardReach) continue;
      if (!best || door.dist < best.door.dist) best = { i, door, t };
    }
    return best;
  }

  // distance à la porte la plus proche d'une rame donnée (repère analytique)
  nearestDoorOf(ramIdx) {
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
        const wx = refX + off * c - side * (V.halfWidth + 0.07) * s;
        const wz = zc - off * s - side * (V.halfWidth + 0.07) * c;
        const wy = y + AVATAR.floorY;
        const d = Math.hypot(wx - this.pos.x, wy - (this.pos.y + 0.9), wz - this.pos.z);
        if (!best || d < best.dist) {
          best = { off, side, dist: d, world: new THREE.Vector3(wx, wy, wz), carIdx: off < 0 ? 0 : 1 };
        }
      }
    }
    return best;
  }

  canBoard() {
    if (this.mode !== 'world') return false;
    return !!this.boardableRame();
  }

  // ─── Montée en rame ──────────────────────────────────────────────────────
  board() {
    const b = this.boardableRame();
    if (!b) return false;
    const door = b.door;
    this.mode = 'train';
    this.riding = true;
    this.trainIdx = b.i;
    this.carIdx = door.carIdx;
    const cc = PSD.carCentres[door.carIdx];
    this.lx = cc;
    this.lz = 0.30 * door.side;
    this.seated = false;
    this.putInTrain();
    this.faceForwardInside();
    return true;
  }

  // rame : repère caisse → monde
  rameMatrix() {
    const g = this.rams[this.trainIdx].group;
    g.updateMatrixWorld(true);
    return g.matrixWorld;
  }

  putInTrain() {
    const m = this.rameMatrix();
    const lp = new THREE.Vector3(this.lx, AVATAR.floorY, this.lz).applyMatrix4(m);
    this.pos.copy(lp);
    this.group.position.copy(lp);
    this.group.rotation.y = this.rams[this.trainIdx].group.rotation.y - Math.PI / 2;
  }

  faceForwardInside() {
    const r = this.rams[this.trainIdx];
    if (!r) return;
    const sgn = r.train.dir > 0 ? 1 : -1;
    this.yaw = r.group.rotation.y + (sgn > 0 ? -Math.PI / 2 : Math.PI / 2);
    this.pitch = -0.05;
  }

  // ─── Descente ────────────────────────────────────────────────────────────
  canAlight() {
    if (this.mode !== 'train') return false;
    const t = this.rams[this.trainIdx].train;
    if (!t.doorCommand) return false;
    // on ne descend que là où il y a un quai praticable
    const idx = this.stations.findIndex(s => Math.abs(s.x - t.x) < STATION_HALF + 6);
    return idx >= 0;
  }

  alight() {
    const t = this.rams[this.trainIdx].train;
    const idx = this.stations.findIndex(s => Math.abs(s.x - t.x) < STATION_HALF + 6);
    if (idx < 0) return false;
    const st = this.stations[idx];
    const underground = st.theme === 'souterrain';
    const side = this.lz >= 0 ? 1 : -1;
    const edge = platformEdgeAt(st.x);
    const cc = PSD.carCentres[this.carIdx];
    // on sort par la porte la plus proche, perpendiculairement à la caisse
    const off = Math.max(-5.9, Math.min(5.9, this.lx - cc));
    const h = headingAt(st.x);
    const c = Math.cos(h), s = Math.sin(h);
    const lateral = underground ? side * (edge + 1.20) : (side > 0 ? 1.05 : -1.05);
    const tx = st.x + (cc + off) * c + lateral * s;
    const tz = railZAt(st.x) - (cc + off) * s + lateral * c;
    this.mode = 'world';
    this.riding = false;
    this.seated = false;
    this.pos.set(tx, this.groundAt(tx, tz), tz);
    // on se retourne vers la rame pour la voir partir
    this.yaw = Math.atan2(tx - st.x, tz - railZAt(st.x)) + Math.PI;
    this.trainIdx = -1;
    this.stIdx = idx;
    this.place();
    return true;
  }

  // ─── Sièges (banquettes) : on s'assoit, on reste assis pendant le trajet ─
  canSit() {
    if (this.mode !== 'train' || this.seated) return false;
    const zones = [[-5.95, -4.35], [-2.75, -0.80], [0.80, 2.75], [4.35, 5.95]];
    const zSeat = V.interiorWidth / 2 - 0.30;
    if (Math.abs(Math.abs(this.lz) - zSeat) > 0.55) return false;
    return zones.some(([a, b]) => this.lx > a - 0.3 && this.lx < b + 0.3);
  }
  sit() {
    if (!this.canSit()) return false;
    this.lz = Math.sign(this.lz || 1) * (V.interiorWidth / 2 - 0.32);
    this.seated = true;
    this.putInTrain();
    return true;
  }
  trySit() {
    if (this.mode !== 'train') return false;
    const zones = [[-5.95, -4.35], [-2.75, -0.80], [0.80, 2.75], [4.35, 5.95]];
    const halfInt = V.interiorWidth / 2;
    const zSeat = halfInt - 0.30;
    if (Math.abs(Math.abs(this.lz) - zSeat) > 0.45) return false;
    const inZone = zones.some(([a, b]) => this.lx > a - 0.2 && this.lx < b + 0.2);
    if (!inZone) return false;
    this.lz = Math.sign(this.lz) * (zSeat - 0.02);
    this.seated = true;
    this.eyeOffset = AVATAR.eye - 0.28;
    return true;
  }
  standUp() {
    if (!this.seated) return;
    this.seated = false;
    this.eyeOffset = AVATAR.eye;
    this.lz = Math.sign(this.lz || 1) * 0.30;
  }

  // ─── Mise à jour ─────────────────────────────────────────────────────────
  update(dt, input) {
    const fwd = (input.forward ? 1 : 0) - (input.back ? 1 : 0);
    const strafe = (input.right ? 1 : 0) - (input.left ? 1 : 0);
    const moving = fwd !== 0 || strafe !== 0;
    const targetSpeed = moving ? (input.run ? AVATAR.run : AVATAR.walk) : 0;
    if (this.mode === 'train') this.updateInTrain(dt, fwd, strafe, targetSpeed, moving);
    else this.updateInWorld(dt, fwd, strafe, targetSpeed, moving, input);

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
    // assis : jambes pliées
    if (this.seated) {
      ud.limbs.legs[0].rotation.x = -1.35;
      ud.limbs.legs[1].rotation.x = -1.35;
      ud.limbs.arms[0].rotation.x = -0.35;
      ud.limbs.arms[1].rotation.x = -0.35;
    }
    this.updateNearestStation();
    this.prompt = this.mode === 'train'
      ? (this.canAlight() ? 'E : descendre' : '')
      : (this.canBoard() ? 'E : monter dans la rame' : '');
  }

  // ─── Déplacement libre sur le terrain ────────────────────────────────────
  updateInWorld(dt, fwd, strafe, targetSpeed, moving) {
    const yaw = this.yaw;
    const fx = Math.sin(yaw), fz = Math.cos(yaw);
    const rx = Math.cos(yaw), rz = -Math.sin(yaw);
    let dx = fx * fwd + rx * strafe;
    let dz = fz * fwd + rz * strafe;
    const len = Math.hypot(dx, dz);
    if (len > 1e-4) { dx /= len; dz /= len; }
    const step = targetSpeed * dt;
    let nx = this.pos.x + dx * step;
    let nz = this.pos.z + dz * step;

    // franchissement : pente douce, on peut monter un talus / des marches
    // (la hauteur de référence est celle des pieds : on n'est pas aimanté aux
    //  passerelles situées au-dessus de nos têtes)
    const gy = this.groundAt(nx, nz, this.pos.y + 0.05, AVATAR.stepUp);
    const climb = gy - this.pos.y;
    const okClimb = climb <= AVATAR.stepUp + 0.05 || gy - this.pos.y <= AVATAR.stepUp;
    // falaise : on ne descend pas de plus de 1,2 m d'un pas (bord de quai,
    // trémie) — on contourne l'obstacle plutôt que de s'arrêter net
    const cliff = this.pos.y - gy > 1.2;
    if (cliff) {
      // on essaie les deux directions perpendiculaires avant de renoncer
      let slid = false;
      for (const sgn of [1, -1]) {
        const sx = this.pos.x - dz * step * sgn;
        const sz = this.pos.z + dx * step * sgn;
        const sy = this.groundAt(sx, sz, this.pos.y + 0.05, AVATAR.stepUp);
        if (this.pos.y - sy <= 1.2) { nx = sx; nz = sz; slid = true; break; }
      }
      if (!slid) { nx = this.pos.x; nz = this.pos.z; }
    }
    const target = new THREE.Vector3(nx, okClimb ? gy : this.pos.y, nz);
    resolveObstacles(this.obstacles, target, AVATAR.radius, (okClimb ? gy : this.pos.y), AVATAR.height);
    // on reste dans les limites du monde
    target.x = Math.max(X0 - 60, Math.min(X_END + 60, target.x));
    target.z = Math.max(-240, Math.min(240, target.z));

    // garde-fou : pas dans l'emprise de la voie hors station (au sol seulement ;
    // une passerelle au-dessus des voies reste praticable)
    const onTrack = Math.abs(target.z - railZAt(target.x)) < 1.9;
    const nearStation = Math.abs(target.x - this.stations[this.stIdx].x) < STATION_HALF + 2;
    const aboveTrack = target.y > railYAt(target.x) + 2.0;
    if (onTrack && !nearStation && !aboveTrack) {
      // on est repoussé par la voie (sécurité)
      const sgn = Math.sign(target.z - railZAt(target.x)) || 1;
      target.z = railZAt(target.x) + sgn * 1.9;
    }

    const prev = this.pos.clone();
    this.pos.copy(target);
    // on se cale sur la surface marchable sous les pieds (quai, passerelle,
    // escalier) dès qu'elle est atteignable d'un pas
    const g2 = this.groundAt(this.pos.x, this.pos.z, this.pos.y + 0.05, AVATAR.stepUp);
    if (g2 > this.pos.y - 0.55) this.pos.y = g2;
    else this.pos.y = Math.max(g2, this.pos.y - 12 * dt);   // chute douce
    this.speed = Math.hypot(this.pos.x - prev.x, this.pos.z - prev.z) / Math.max(1e-4, dt);
    this.blocked = this.speed < 0.05 && moving;
    this.group.position.copy(this.pos);
    this.group.rotation.y = this.yaw;
  }

  // ─── Déplacement à l'intérieur de la rame ────────────────────────────────
  updateInTrain(dt, fwd, strafe, targetSpeed, moving) {
    if (moving && this.seated) this.standUp();
    const g = this.rams[this.trainIdx].group;
    const cc = PSD.carCentres[this.carIdx];
    let du = 0, dv = 0;
    if (moving) {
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
    if (Math.abs(nlx - cc) > 5.45) {
      if (Math.abs(nlx) < 1.05) this.carIdx = nlx < 0 ? 0 : 1;
      else nlx = cc + Math.sign(nlx - cc) * 5.45;
    }
    nlx = Math.max(-12.0, Math.min(12.0, nlx));
    nlz = Math.max(-0.74, Math.min(0.74, nlz));
    this.speed = Math.hypot(nlx - this.lx, nlz - this.lz) / Math.max(1e-4, dt);
    this.lx = nlx; this.lz = nlz;
    this.putInTrain();
    // le voyageur est solidaire de la caisse
    this.group.rotation.y = g.rotation.y - Math.PI / 2;
  }
}
