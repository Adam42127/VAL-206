// ─────────────────────────────────────────────────────────────────────────────
//  hall.js — bâtiment voyageurs : parvis, hall des billets, cage d'escalier
//  à volées alternées, passerelle au-dessus des voies, escalier de descente
//  sur le quai.  Tout est en boîtes (collision AABB) ; les surfaces marchables
//  sont décrites à part (Surfaces de collide.js).
//
//  Repère LOCAL de la station : x le long de la voie, z en travers (+z = côté
//  ville), y = 0 au niveau du rail.  main.js replace le groupe dans le monde.
// ─────────────────────────────────────────────────────────────────────────────
import * as THREE from '../vendor/three.module.js';
import { LINE, VAL206 as V } from './config.js';
import { STATION_X, railYAt } from './track.js';
import { platformEdgeAt } from './stations.js';
import { tiled } from './lib.js';
import {
  concreteTex, platformFloorTex, ceilingTex, brushedSteelTex, stationSignTex,
  facadeTex, posterTex, ledBoardTex,
} from './textures.js';

const CACHE = { mats: null };
export function hallMaterials() {
  if (CACHE.mats) return CACHE.mats;
  const std = (o) => new THREE.MeshStandardMaterial(o);
  CACHE.mats = {
    concrete: std({ map: concreteTex(0x9a9a94), roughness: 0.92 }),
    concreteDark: std({ map: concreteTex(0x6f7170), roughness: 0.95 }),
    floor: std({ map: platformFloorTex('beige'), roughness: 0.40, metalness: 0.05 }),
    wall: std({ map: concreteTex(0xc9c6bd), roughness: 0.88 }),
    ceiling: std({ map: ceilingTex(true), roughness: 0.85 }),
    steel: std({ map: brushedSteelTex(), roughness: 0.38, metalness: 0.55 }),
    glass: std({ color: 0xa9c6d4, roughness: 0.08, metalness: 0.22, transparent: true, opacity: 0.18, side: THREE.DoubleSide }),
    glassDark: std({ color: 0x8fb0c0, roughness: 0.06, metalness: 0.3, transparent: true, opacity: 0.34, side: THREE.DoubleSide }),
    facade: std({ map: facadeTex(3), roughness: 0.85 }),
    yellow: std({ color: 0xd4be46, roughness: 0.6 }),
    white: std({ color: 0xe9e9e4, roughness: 0.7 }),
    lamp: new THREE.MeshBasicMaterial({ color: 0xf4f7ff }),
    tactile: std({ color: 0xd8c46a, roughness: 0.8 }),
  };
  return CACHE.mats;
}

// boîte : rendu + AABB locale (facultatif)
function sol(g, M, boxes, w, h, d, x, y, z, mat) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(Math.max(0.02, w), Math.max(0.02, h), Math.max(0.02, d)), mat || M.concrete);
  m.position.set(x, y, z);
  m.castShadow = true; m.receiveShadow = true;
  g.add(m);
  if (boxes) boxes.push({ min: [x - w / 2, y - h / 2, z - d / 2], max: [x + w / 2, y + h / 2, z + d / 2] });
  return m;
}

// Volée droite. (x,z) = pied de la volée ; elle monte vers sign*axe.
function flight(g, M, boxes, S, { x, z, y0, y1, width, run, axis = 'z', sign = -1, railing = true }) {
  const rise = y1 - y0;
  const n = Math.max(6, Math.round(Math.abs(rise) / 0.17));
  const sr = rise / n, sg = run / n;
  for (let i = 0; i < n; i++) {
    const cy = y0 + (i + 0.5) * sr;
    const cx = axis === 'x' ? x + sign * (i + 0.5) * sg : x;
    const cz = axis === 'z' ? z + sign * (i + 0.5) * sg : z;
    const w = axis === 'x' ? sg + 0.03 : width;
    const d = axis === 'z' ? sg + 0.03 : width;
    sol(g, M, null, w, Math.abs(sr) + 0.04, d, cx, cy, cz, M.concrete);
  }
  const midX = axis === 'x' ? x + sign * run / 2 : x;
  const midZ = axis === 'z' ? z + sign * run / 2 : z;
  if (railing) [-1, 1].forEach(k => {
    const px = axis === 'x' ? midX : x + k * width / 2;
    const pz = axis === 'z' ? midZ : z + k * width / 2;
    const rail = new THREE.Mesh(
      new THREE.BoxGeometry(axis === 'x' ? Math.hypot(run, rise) : 0.05, 0.05, axis === 'z' ? Math.hypot(run, rise) : 0.05), M.steel);
    rail.position.set(px, (y0 + y1) / 2 + 1.00, pz);
    rail.rotation.z = axis === 'x' ? -Math.atan2(rise, run * sign) * sign : 0;
    rail.rotation.x = axis === 'z' ? Math.atan2(rise, run * sign) * sign : 0;
    g.add(rail);
    const posts = Math.max(3, Math.round(run / 1.3));
    for (let i = 0; i <= posts; i++) {
      const t = i / posts;
      const sx = axis === 'x' ? x + sign * run * t : x + k * width / 2;
      const sz = axis === 'z' ? z + sign * run * t : z + k * width / 2;
      const p = new THREE.Mesh(new THREE.BoxGeometry(0.04, 1.0, 0.04), M.steel);
      p.position.set(sx, y0 + rise * t + 0.50, sz);
      g.add(p);
    }
  });
  // surface marchable : plan incliné, ancré sur le coin (x0/z0) — on calcule
  // la hauteur du coin pour que la pente passe exactement par le pied et la tête
  const slope = rise / run;
  let x0, x1, z0, z1, yCorner, gx = 0, gz = 0;
  if (axis === 'x') {
    x0 = Math.min(x, x + sign * run); x1 = Math.max(x, x + sign * run);
    z0 = z - width / 2; z1 = z + width / 2;
    gx = slope * sign;
    yCorner = y0 + (x0 - x) * gx;
  } else {
    z0 = Math.min(z, z + sign * run); z1 = Math.max(z, z + sign * run);
    x0 = x - width / 2; x1 = x + width / 2;
    gz = slope * sign;
    yCorner = y0 + (z0 - z) * gz;
  }
  S.add(x0, x1, z0, z1, yCorner, gx, gz, 'stair');
  return { endX: axis === 'x' ? x + sign * run : x, endZ: axis === 'z' ? z + sign * run : z, endY: y1 };
}

// ─────────────────────────────────────────────────────────────────────────────
export function buildHall(stIdx) {
  const M = hallMaterials();
  const g = new THREE.Group();
  const boxes = [];
  const surfaces = [];
  const S = { add: (x0, x1, z0, z1, y, gx = 0, gz = 0, tag = '') =>
    surfaces.push({ x0: Math.min(x0, x1), x1: Math.max(x0, x1), z0: Math.min(z0, z1), z1: Math.max(z0, z1), y, gx, gz, tag }) };

  const sx = STATION_X[stIdx];
  const yRail = railYAt(sx);
  const yPlat = yRail + V.floorHeight;
  const yGround = -6.6;
  const edge = platformEdgeAt(sx);
  const underground = LINE.stations[stIdx].theme === 'souterrain';
  const st = LINE.stations[stIdx];

  // ─── Hall des billets, au niveau du sol ────────────────────────────────
  const HX0 = 15.4, HX1 = 32.6;
  const HZ0 = 11.8, HZ1 = 27.2;
  const hallX = (HX0 + HX1) / 2, hallW = HX1 - HX0, hallD = HZ1 - HZ0;
  // le terrain ondule de ±1,3 m : le hall est posé sur un soubassement
  // (plancher au-dessus des bosses, aucune herbe ne traverse le dallage)
  const yFloor = yGround + 1.45;              // ≈ -5,15
  const wallH = 12.6;                         // volume haut : la cage est à l'intérieur
  const yRoof = yFloor + wallH;               // ≈ +6,10 (au-dessus de la passerelle)

  sol(g, M, null, hallW + 1.2, 3.2, hallD + 1.2, hallX, yFloor - 1.90, (HZ0 + HZ1) / 2, M.concreteDark);
  const fl = new THREE.Mesh(new THREE.BoxGeometry(hallW - 0.2, 0.06, hallD - 0.2), tiled(M.floor, 9, 7));
  fl.position.set(hallX, yFloor + 0.02, (HZ0 + HZ1) / 2);
  fl.receiveShadow = true;
  g.add(fl);
  S.add(HX0 + 0.1, HX1 - 0.1, HZ0 + 0.1, HZ1 - 0.1, yFloor + 0.05, 0, 0, 'hall');

  // murs latéraux est / ouest
  sol(g, M, boxes, 0.30, wallH, hallD, HX1, yFloor + wallH / 2, (HZ0 + HZ1) / 2, M.wall);
  sol(g, M, boxes, 0.30, wallH, hallD, HX0, yFloor + wallH / 2, (HZ0 + HZ1) / 2, M.wall);
  // pignons (est / ouest) : le hall est traversant dans le sens z
  // façade ville (z = HZ1) : vitrage + porte automatique
  const segW = (hallW - 2.8) / 2;
  [-1, 1].forEach(k => {
    sol(g, M, boxes, segW, wallH, 0.30, hallX + k * (hallW / 2 - segW / 2), yFloor + wallH / 2, HZ1 + 0.15, M.wall);
    const gl = new THREE.Mesh(new THREE.BoxGeometry(segW - 1.4, wallH - 2.8, 0.05), M.glass);
    gl.position.set(hallX + k * (hallW / 2 - segW / 2), yFloor + 1.4 + (wallH - 2.8) / 2, HZ1 + 0.15);
    g.add(gl);
  });
  [-1, 1].forEach(k => {
    const leaf = new THREE.Mesh(new THREE.BoxGeometry(1.25, 2.45, 0.07), M.glassDark);
    leaf.position.set(hallX + k * 0.68, yFloor + 1.23, HZ1 + 0.15);
    g.add(leaf);
    const fr = new THREE.Mesh(new THREE.BoxGeometry(0.12, 2.8, 0.22), M.steel);
    fr.position.set(hallX + k * 1.38, yFloor + 1.40, HZ1 + 0.15);
    g.add(fr);
  });
  sol(g, M, boxes, 3.0, wallH - 2.8, 0.30, hallX, yFloor + 2.8 + (wallH - 2.8) / 2, HZ1 + 0.15, M.wall);
  // façade voie (z = HZ0) : percée de la trémie du grand escalier
  const OP0 = 18.3 - 3.0 / 2 - 0.7, OP1 = 18.3 + 3.0 / 2 + 0.7;   // ouverture
  sol(g, M, boxes, OP0 - HX0, wallH, 0.30, (HX0 + OP0) / 2, yFloor + wallH / 2, HZ0 - 0.15, M.wall);
  sol(g, M, boxes, HX1 - OP1, wallH, 0.30, (OP1 + HX1) / 2, yFloor + wallH / 2, HZ0 - 0.15, M.wall);
  // le mur côté voie est percé jusqu'en haut au droit de l'escalier : la volée
  // sort du hall et rejoint la passerelle (aucun linteau bas)
  const glV = new THREE.Mesh(new THREE.BoxGeometry(6.4, 1.4, 0.05), M.glass);
  glV.position.set(HX1 - 5.2, yFloor + 2.6, HZ0 - 0.15);
  g.add(glV);
  // toiture + lanterneaux
  sol(g, M, null, hallW + 1.6, 0.36, hallD + 1.6, hallX, yRoof + 0.18, (HZ0 + HZ1) / 2, M.concreteDark);
  for (let i = 0; i < 3; i++) {
    const sk = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.10, 5.4), M.glass);
    sk.position.set(HX0 + 3.6 + i * 5.2, yRoof + 0.42, (HZ0 + HZ1) / 2);
    g.add(sk);
  }
  // enseigne de la station
  const signMat = new THREE.MeshStandardMaterial({ map: stationSignTex(st.name, st.subtitle, '1'), roughness: 0.45, metalness: 0.1 });
  const sign = new THREE.Mesh(new THREE.BoxGeometry(6.4, 1.45, 0.16), signMat);
  sign.position.set(hallX, yRoof - 0.85, HZ1 + 0.36);
  g.add(sign);
  // mobilier : valideuses, plan, assises
  for (let i = 0; i < 3; i++) {
    const mx = hallX + 3.4 - i * 1.2;
    sol(g, M, boxes, 0.95, 1.80, 0.66, mx, yFloor + 0.95, HZ1 - 1.6, M.steel);
    const led = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.28, 0.02),
      new THREE.MeshBasicMaterial({ map: ledBoardTex(['BILLET 1 ZONE', '1,80 €']) }));
    led.position.set(mx, yFloor + 1.55, HZ1 - 1.95);
    g.add(led);
  }
  for (let i = 0; i < 3; i++) {
    sol(g, M, boxes, 1.0, 0.12, 0.6, hallX - 5.0 + i * 1.15, yFloor + 0.50, HZ0 + 1.5, M.steel);
  }
  const postMat = new THREE.MeshStandardMaterial({ map: posterTex(3), roughness: 0.55 });
  const aff = new THREE.Mesh(new THREE.BoxGeometry(1.8, 2.6, 0.14), postMat);
  aff.position.set(hallX + 6.2, yFloor + 1.6, HZ0 + 0.55);
  g.add(aff);
  boxes.push({ min: [hallX + 5.3, yFloor, HZ0 + 0.42], max: [hallX + 7.1, yFloor + 2.9, HZ0 + 0.68] });
  // éclairage + plafond
  const plaf = new THREE.Mesh(new THREE.BoxGeometry(hallW - 0.8, 0.03, hallD - 0.8), tiled(M.ceiling, 6, 5));
  plaf.position.set(hallX, wallH - 0.30 + yFloor, (HZ0 + HZ1) / 2);
  g.add(plaf);
  for (let i = 0; i < 4; i++) {
    const lx = HX0 + 2.6 + i * ((hallW - 5.2) / 3);
    const l = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.07, hallD - 3.0), M.lamp);
    l.position.set(lx, yFloor + wallH - 0.12, (HZ0 + HZ1) / 2);
    g.add(l);
  }

  // ─── Parvis ────────────────────────────────────────────────────────────
  const apronD = 10.4, apronZ0 = HZ1 + 0.15;   // au nu de la façade
  sol(g, M, null, 23.0, 3.4, apronD, hallX, yFloor - 1.70, apronZ0 + apronD / 2, M.floor);
  S.add(hallX - 11.5, hallX + 11.5, apronZ0, apronZ0 + apronD, yFloor + 0.03, 0, 0, 'apron');
  // rampe d'accès douce depuis la prairie (1,4 m de dénivelé sur 7 m)
  const rampLen = 7.0;
  const rampGeo = new THREE.Mesh(new THREE.BoxGeometry(6.0, 0.3, rampLen + 1.2), M.concrete);
  rampGeo.position.set(hallX, yFloor - 0.85, apronZ0 + apronD + rampLen / 2);
  rampGeo.rotation.x = Math.atan2(1.45, rampLen);
  g.add(rampGeo);
  S.add(hallX - 3.0, hallX + 3.0, apronZ0 + apronD, apronZ0 + apronD + rampLen, yFloor - 0.02, 0, -1.45 / rampLen, 'ramp');
  const canopy = new THREE.Mesh(new THREE.BoxGeometry(8.6, 0.22, 3.6), M.glassDark);
  canopy.position.set(hallX, yFloor + 3.6, HZ1 + 2.0);
  g.add(canopy);
  [-1, 1].forEach(k => {
    const p = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 3.6, 10), M.steel);
    p.position.set(hallX + k * 3.9, yFloor + 1.80, HZ1 + 3.5);
    g.add(p);
    boxes.push({ min: [hallX + k * 3.9 - 0.14, yFloor, HZ1 + 3.36], max: [hallX + k * 3.9 + 0.14, yFloor + 3.6, HZ1 + 3.64] });
  });
  for (let i = -1; i <= 1; i += 2) {
    const bx = hallX + i * 7.0;
    sol(g, M, boxes, 2.1, 0.10, 0.55, bx, yFloor + 0.50, apronZ0 + 4.2, M.steel);
    [-1, 1].forEach(k => sol(g, M, null, 0.14, 0.50, 0.5, bx + k * 0.9, yFloor + 0.25, apronZ0 + 4.2, M.concreteDark));
    const lp = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 5.0, 8), M.steel);
    lp.position.set(bx + i * 2.0, yFloor + 2.5, apronZ0 + 7.0);
    g.add(lp);
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.16, 0.34), M.lamp);
    head.position.set(bx + i * 2.0, yFloor + 5.04, apronZ0 + 7.0);
    g.add(head);
    boxes.push({ min: [bx + i * 2.0 - 0.15, yFloor, apronZ0 + 6.85], max: [bx + i * 2.0 + 0.15, yFloor + 5.1, apronZ0 + 7.15] });
  }
  // abri vélo + arceaux
  for (let i = 0; i < 4; i++) {
    const bx = HX0 + 2.0 + i * 1.1;
    const arc = new THREE.Mesh(new THREE.TorusGeometry(0.34, 0.035, 6, 12, Math.PI), M.steel);
    arc.position.set(bx, yFloor + 0.02, apronZ0 + 6.4);
    arc.rotation.y = Math.PI / 2;
    g.add(arc);
  }

  // ─── Circulation verticale ─────────────────────────────────────────────
  //  1. grand escalier dans le hall : sol (-5,15) → passerelle (+6,30)
  //  2. passerelle couverte qui franchit la voie la plus proche
  //  3. escalier de descente, à l'extrémité est du quai → quai (+1,02)
  const yBridge = yRail + 6.30;
  const yPlatTop = yPlat + 0.02;
  const sw = 3.0;                                   // largeur du grand escalier
  const cx = HX0 + 2.9;                             // axe (≈ 18,3)
  const zFoot = HZ1 - 1.4;                          // pied, côté entrée
  const riseTot = yBridge - yFloor;
  const runTot = riseTot / 0.75;                    // ≈ 34°
  const zHead = zFoot - runTot;
  flight(g, M, boxes, S, {
    x: cx, z: zFoot, y0: yFloor, y1: yBridge,
    width: sw, run: runTot, axis: 'z', sign: -1, railing: true,
  });
  const cheek = new THREE.Mesh(new THREE.BoxGeometry(sw + 0.5, 0.30, Math.hypot(runTot, riseTot)), M.concreteDark);
  cheek.position.set(cx, (yFloor + yBridge) / 2 - 0.28, (zFoot + zHead) / 2);
  cheek.rotation.x = Math.atan2(riseTot, runTot);
  g.add(cheek);
  // palier haut
  const zLand = zHead - 1.0;
  sol(g, M, null, sw + 0.7, 0.30, 2.6, cx, yBridge - 0.15, zLand + 0.5);
  S.add(cx - sw / 2 - 0.35, cx + sw / 2 + 0.35, zLand - 0.8, zLand + 1.8, yBridge, 0, 0, 'landing');

  // ─── Passerelle : franchit la voie côté ville (z ≈ +3,1) ───────────────
  const brW = 3.4, brX = cx;
  const zB0 = zLand - 0.8, zB1 = 1.2;               // du palier jusqu'au-dessus du quai
  sol(g, M, boxes, brW + 0.6, 0.32, zB0 - zB1, brX, yBridge - 0.16, (zB0 + zB1) / 2, M.concreteDark);
  S.add(brX - brW / 2 - 0.3, brX + brW / 2 + 0.3, zB1, zB0, yBridge, 0, 0, 'bridge');
  [-1, 1].forEach(k => {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.10, zB0 - zB1), M.steel);
    rail.position.set(brX + k * (brW / 2 + 0.3), yBridge + 0.55, (zB0 + zB1) / 2);
    g.add(rail);
    const gl = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.95, zB0 - zB1), M.glass);
    gl.position.set(brX + k * (brW / 2 + 0.3), yBridge + 0.47, (zB0 + zB1) / 2);
    g.add(gl);
  });
  const cov = new THREE.Mesh(new THREE.BoxGeometry(brW + 1.4, 0.16, zB0 - zB1 + 0.5), M.glassDark);
  cov.position.set(brX, yBridge + 2.9, (zB0 + zB1) / 2);
  g.add(cov);
  [-1, 1].forEach(k => {
    [zB0 - 0.2, (zB0 + zB1) / 2, zB1 + 0.3].forEach(pz => {
      const p = new THREE.Mesh(new THREE.BoxGeometry(0.10, 2.9, 0.10), M.steel);
      p.position.set(brX + k * (brW / 2 + 0.3), yBridge + 1.45, pz);
      g.add(p);
    });
  });
  // piliers encadrant la voie
  [5.2, 9.4].forEach(pz => {
    [-1, 1].forEach(k => {
      sol(g, M, boxes, 0.50, yBridge - 0.32, 0.50, brX + k * (brW / 2 - 0.2), (yBridge - 0.32) / 2, pz, M.concreteDark);
    });
  });

  // ─── Escalier de descente : hors emprise de la rame, à l'est du quai ───
  // Il descend en deux volées de +6,30 à +1,02 dans une cage vitrée posée à
  // l'extrémité du quai (x > 14,6), puis on entre sur le quai de plain-pied.
  const dz = 1.3;                                   // axe de la cage (sur le quai)
  const dw = 2.4;
  const yMid = (yBridge + yPlatTop) / 2;
  const runF1 = (yBridge - yMid) / 0.72;
  const xTop = 21.6;
  const xMid = xTop - runF1;
  flight(g, M, boxes, S, { x: xTop, z: dz, y0: yBridge, y1: yMid, width: dw, run: runF1, axis: 'x', sign: -1 });
  sol(g, M, null, 1.7, 0.22, dw + 0.2, xMid - 0.85, yMid - 0.11, dz);
  S.add(xMid - 1.7, xMid, dz - dw / 2, dz + dw / 2, yMid, 0, 0, 'landing');
  const runF2 = (yMid - yPlatTop) / 0.72;
  const xBot = xMid - 1.7 - runF2;
  flight(g, M, boxes, S, { x: xMid - 1.7, z: dz, y0: yMid, y1: yPlatTop, width: dw, run: runF2, axis: 'x', sign: -1 });
  // palier d'arrivée, au niveau du quai
  S.add(xBot - 1.0, xBot + 0.2, dz - dw / 2, dz + dw / 2, yPlatTop, 0, 0, 'landing');
  sol(g, M, null, 1.6, 0.22, dw + 0.2, xBot - 0.6, yPlatTop - 0.11, dz);
  // cage vitrée de la descente
  [-1, 1].forEach(k => {
    const wall = new THREE.Mesh(new THREE.BoxGeometry(xTop - xBot + 1.4, yBridge - yPlat + 1.2, 0.10), M.glass);
    wall.position.set((xTop + xBot) / 2, (yBridge + yPlat) / 2 + 0.4, dz + k * (dw / 2 + 0.3));
    g.add(wall);
  });
  // raccord passerelle → cage de descente
  S.add(xTop - 0.4, brX + brW / 2 + 0.3, dz - dw / 2, zB1 + 0.2, yBridge, 0, 0, 'bridge');
  sol(g, M, null, brX + brW / 2 + 0.3 - xTop + 0.4, 0.30, dw, (xTop + brX + brW / 2) / 2, yBridge - 0.15, dz);

  return {
    group: g,
    obstacles: boxes,
    surfaces,
    entry: { x: hallX, z: apronZ0 + 2.4, y: yFloor + 0.05 },
    hallBox: { x0: HX0, x1: HX1, z0: HZ0, z1: HZ1, y: yFloor },
    platformJoin: { x: xBot, z: dz, y: yPlatTop },
    edge,
  };
}
