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
  facadeTex, posterTex, ledBoardTex, bannerTex,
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
    // sous-face : légèrement auto-éclairée, sinon les dessous de dalle
    // (plafond du hall, couverture de la passerelle) tombent au noir
    soffit: std({ color: 0xdedfda, roughness: 0.9, emissive: 0x6a6a64, emissiveIntensity: 1 }),
    // marches : pierre claire, grain fin (une texture répétée par marche
    // donnait un damier sale et meublait l'escalier de taches sombres)
    step: std({ color: 0xc3c1ba, roughness: 0.72, metalness: 0.03, emissive: 0x24231f, emissiveIntensity: 1 }),
    nosing: std({ color: 0x54565a, roughness: 0.6, metalness: 0.15 }),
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
    sol(g, M, null, w, Math.abs(sr) + 0.04, d, cx, cy, cz, M.step);
    // nez de marche antidérapant
    const nz = axis === 'x'
      ? new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.014, width - 0.04), M.nosing)
      : new THREE.Mesh(new THREE.BoxGeometry(width - 0.04, 0.014, 0.09), M.nosing);
    nz.position.set(axis === 'x' ? cx - sign * (sg / 2 - 0.05) : cx,
      cy + Math.abs(sr) / 2 + 0.006,
      axis === 'z' ? cz - sign * (sg / 2 - 0.05) : cz);
    nz.receiveShadow = true;
    g.add(nz);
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
  // façade ville (z = HZ1) : murs pleins, baies vitrées et porte centrale
  // (chaque baie est un trou dans la maçonnerie : allège en bas + linteau en
  //  haut, tous deux pleins → aucune ouverture par laquelle passer)
  const doorW = 2.7, doorH = 2.5;
  const bayW = (hallW - doorW - 0.9 * 2) / 2;
  const zF = HZ1 + 0.15;
  // piliers d'about + allège basse + linteau sur toute la façade
  sol(g, M, boxes, 0.9, wallH, 0.30, HX0 + 0.45, yFloor + wallH / 2, zF, M.wall);
  sol(g, M, boxes, 0.9, wallH, 0.30, HX1 - 0.45, yFloor + wallH / 2, zF, M.wall);
  [-1, 1].forEach(k => {
    const bx = hallX + k * (doorW / 2 + 0.45 + bayW / 2);
    const sillH = 1.05, headY = 3.35;
    // allège
    sol(g, M, boxes, bayW, sillH, 0.30, bx, yFloor + sillH / 2, zF, M.wall);
    // linteau
    sol(g, M, boxes, bayW, wallH - headY, 0.30, bx, yFloor + headY + (wallH - headY) / 2, zF, M.wall);
    // vitrage de la baie
    const gl = new THREE.Mesh(new THREE.BoxGeometry(bayW - 0.16, headY - sillH - 0.10, 0.05), M.glass);
    gl.position.set(bx, yFloor + (sillH + headY) / 2, zF);
    g.add(gl);
    // meneaux
    for (let i = -1; i <= 1; i++) {
      const mu = new THREE.Mesh(new THREE.BoxGeometry(0.09, headY - sillH, 0.14), M.steel);
      mu.position.set(bx + i * bayW / 3, yFloor + (sillH + headY) / 2, zF);
      g.add(mu);
    }
  });
  // trumeaux entre les baies et la porte
  [-1, 1].forEach(k => {
    sol(g, M, boxes, 0.9, wallH, 0.30, hallX + k * (doorW / 2 + 0.45), yFloor + wallH / 2, zF, M.wall);
  });
  // linteau au-dessus de la porte
  sol(g, M, boxes, doorW, wallH - doorH, 0.30, hallX, yFloor + doorH + (wallH - doorH) / 2, zF, M.wall);
  // vantaux vitrés de la porte (traversables : simple décor)
  [-1, 1].forEach(k => {
    const leaf = new THREE.Mesh(new THREE.BoxGeometry(doorW / 2 - 0.06, doorH - 0.10, 0.06), M.glassDark);
    leaf.position.set(hallX + k * doorW / 4, yFloor + (doorH - 0.10) / 2, zF);
    g.add(leaf);
  });
  // rail de seuil
  const sill = new THREE.Mesh(new THREE.BoxGeometry(doorW, 0.04, 0.30), M.steel);
  sill.position.set(hallX, yFloor + 0.03, zF);
  g.add(sill);

  // ─── Baies latérales : on perce le mur en trois segments ──────────────
  [-1, 1].forEach(k => {
    const xw = k > 0 ? HX1 : HX0;
    // le mur latéral a été posé plein : on ajoute les baies côté extérieur
    for (let i = 0; i < 2; i++) {
      const cz = HZ0 + 4.6 + i * 5.4;
      const gl = new THREE.Mesh(new THREE.BoxGeometry(0.05, 2.0, 3.2), M.glass);
      gl.position.set(xw + k * 0.02, yFloor + 2.4, cz);
      g.add(gl);
      const top = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.12, 3.4), M.steel);
      top.position.set(xw + k * 0.05, yFloor + 3.46, cz);
      g.add(top);
      const bot = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.12, 3.4), M.concreteDark);
      bot.position.set(xw + k * 0.05, yFloor + 1.34, cz);
      g.add(bot);
      [-1, 1].forEach(j => {
        const mu = new THREE.Mesh(new THREE.BoxGeometry(0.09, 2.1, 0.10), M.steel);
        mu.position.set(xw + k * 0.05, yFloor + 2.4, cz + j * 1.65);
        g.add(mu);
      });
    }
  });

  // ─── Façade côté voies (z = HZ0) : le grand escalier la traverse ────────
  // Deux murs pleins de part et d'autre de la trémie, un linteau au-dessus :
  // le hall est clos, mais la volée sort à l'air libre vers la passerelle.
  const OX0 = 16.3, OX1 = 20.3;
  sol(g, M, boxes, OX0 - HX0, wallH, 0.34, (HX0 + OX0) / 2, yFloor + wallH / 2, HZ0, M.wall);
  sol(g, M, boxes, HX1 - OX1, wallH, 0.34, (OX1 + HX1) / 2, yFloor + wallH / 2, HZ0, M.wall);
  // linteau : il laisse passer la tête de volée mais ferme le volume
  sol(g, M, null, OX1 - OX0, 0.5, 0.34, (OX0 + OX1) / 2, yFloor + wallH - 0.25, HZ0, M.wall);
  // joues vitrées de la trémie (de part et d'autre de la volée)
  [OX0 + 0.06, OX1 - 0.06].forEach((px, i) => {
    const gl = new THREE.Mesh(new THREE.BoxGeometry(0.04, wallH - 0.6, 0.9), M.glass);
    gl.position.set(px, yFloor + (wallH - 0.6) / 2, HZ0 - 0.5);
    g.add(gl);
  });

  // ─── Toiture : percée d'une verrière au droit de la cage d'escalier ────
  const skyX0 = 16.1, skyX1 = 20.5, skyZ0 = HZ0 - 0.8, skyZ1 = HZ0 + 5.4;
  const roofAt = (x0, x1, z0, z1) => {
    if (x1 - x0 < 0.05 || z1 - z0 < 0.05) return;
    sol(g, M, null, x1 - x0, 0.36, z1 - z0, (x0 + x1) / 2, yRoof + 0.18, (z0 + z1) / 2, M.concrete);
    // acrotère
    const ac = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0, 0.55, 0.22), M.concrete);
    ac.position.set((x0 + x1) / 2, yRoof + 0.60, z1 - 0.11);
    g.add(ac);
  };
  roofAt(HX0 - 0.8, skyX0, HZ0 - 0.8, HZ1 + 0.8);
  roofAt(skyX1, HX1 + 0.8, HZ0 - 0.8, HZ1 + 0.8);
  roofAt(skyX0, skyX1, skyZ0, HZ0 - 0.8 + 0.02);
  roofAt(skyX0, skyX1, skyZ1, HZ1 + 0.8);
  // verrière : vitrage + châssis
  const skyl = new THREE.Mesh(new THREE.BoxGeometry(skyX1 - skyX0, 0.06, skyZ1 - skyZ0), M.glass);
  skyl.position.set((skyX0 + skyX1) / 2, yRoof + 0.30, (skyZ0 + skyZ1) / 2);
  g.add(skyl);
  for (let i = 0; i < 5; i++) {
    const mu = new THREE.Mesh(new THREE.BoxGeometry(skyX1 - skyX0 + 0.2, 0.09, 0.09), M.steel);
    mu.position.set((skyX0 + skyX1) / 2, yRoof + 0.36, skyZ0 + i * (skyZ1 - skyZ0) / 4);
    g.add(mu);
  }
  // lanterneaux du plafond bas (côté salle des billets)
  for (let i = 0; i < 3; i++) {
    const sk = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.10, 4.6), M.lamp);
    sk.position.set(HX0 + 4.2 + i * 4.6, yFloor + 4.78, (HZ0 + HZ1) / 2);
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
  // ─── Ligne de contrôle : paroi vitrée percée de 5 portiques ─────────────
  // Elle sépare la salle des billets (côté ville) du déambulatoire qui mène
  // à l'escalier. Les portiques sont traversables ; les jouées sont pleines.
  const gz0 = 21.4;                                  // ligne de portiques
  const nPor = 5, porW = 0.72, porH = 2.05, gapW = 0.62;
  const totW = nPor * porW + (nPor - 1) * gapW;
  const por0 = hallX - totW / 2;
  for (let i = 0; i < nPor; i++) {
    const px = por0 + i * (porW + gapW) + porW / 2;
    [-1, 1].forEach(k => {
      const jamb = new THREE.Mesh(new THREE.BoxGeometry(0.10, porH, 0.16), M.steel);
      jamb.position.set(px + k * (porW / 2 + 0.05), yFloor + porH / 2, gz0);
      g.add(jamb);
    });
    const lint = new THREE.Mesh(new THREE.BoxGeometry(porW + 0.22, 0.14, 0.18), M.steel);
    lint.position.set(px, yFloor + porH + 0.07, gz0);
    g.add(lint);
    // feu de validation
    const led = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, 0.02),
      i % 2 ? new THREE.MeshBasicMaterial({ color: 0x76ff9a }) : new THREE.MeshBasicMaterial({ color: 0xffc24a }));
    led.position.set(px, yFloor + porH - 0.06, gz0 - 0.10);
    g.add(led);
    // borne de vente
    sol(g, M, boxes, 0.34, 1.15, 0.30, px + (i % 2 ? 0.55 : -0.55), yFloor + 0.57, gz0 + 0.85, M.steel);
  }
  // jouées pleines entre la paroi et les murs latéraux
  [[HX0 + 0.15, por0 - 0.1], [por0 + totW + 0.1, HX1 - 0.15]].forEach(([a, b]) => {
    sol(g, M, boxes, b - a, 2.55, 0.14, (a + b) / 2, yFloor + 1.28, gz0, M.glassDark);
    sol(g, M, null, b - a, 0.55, 0.16, (a + b) / 2, yFloor + 2.80, gz0, M.steel);
  });
  // bandeau lumineux au-dessus de la ligne de contrôle (message d'accueil)
  const ctrlBoard = new THREE.Mesh(new THREE.BoxGeometry(5.2, 0.65, 0.06),
    new THREE.MeshBasicMaterial({ map: bannerTex('VALIDEZ VOTRE TITRE', 'LIGNE 1 · ' + st.name.toUpperCase()) }));
  ctrlBoard.position.set(hallX, yFloor + 3.15, gz0);
  g.add(ctrlBoard);

  // ─── Information voyageurs : bandeau + plan de ligne ────────────────────
  const infoMat = new THREE.MeshBasicMaterial({ map: ledBoardTex([
    'DIRECTION 4 CANTONS', 'prochain départ  0:45', 'votre rame arrive',
  ]) });
  const info = new THREE.Mesh(new THREE.BoxGeometry(3.6, 1.10, 0.08), infoMat);
  info.position.set(hallX + 3.9, yFloor + 2.9, HZ1 - 0.55);
  g.add(info);
  const info2 = new THREE.Mesh(new THREE.BoxGeometry(3.6, 1.10, 0.08), infoMat);
  info2.position.set(hallX - 3.9, yFloor + 2.9, HZ0 + 0.55);
  g.add(info2);

  // ─── Plafond suspendu : 4,7 m au-dessus du dallage ─────────────────────
  // Un hall de 12,6 m de haut paraissait vide et son plafond sortait du
  // champ. On pose un plafond bas (caissons clairs) sur tout le hall, percé
  // d'une trémie au droit de la volée qui monte vers la passerelle.
  const yCeil = yFloor + 4.70;
  const holeZ1 = 19.6;                       // la volée crève le plafond ici
  const ceil = (x0, x1, z0, z1) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0, 0.12, z1 - z0), M.soffit);
    m.position.set((x0 + x1) / 2, yCeil, (z0 + z1) / 2);
    m.receiveShadow = true;
    g.add(m);
  };
  ceil(HX0, OX0, HZ0, HZ1);                  // ouest de la trémie
  ceil(OX1, HX1, HZ0, HZ1);                  // est de la trémie
  // rien au-dessus de la volée : elle monte à ciel ouvert dans le volume
  // haut du hall, sous la verrière zénithale
  // joues de la trémie : jusqu'au plafond bas (la verrière est au-dessus)
  [[OX0, OX0 + 0.14], [OX1 - 0.14, OX1]].forEach(([a, b]) => {
    const w = new THREE.Mesh(new THREE.BoxGeometry(b - a, yRoof - yCeil, HZ1 - HZ0), M.soffit);
    w.position.set((a + b) / 2, (yCeil + yRoof) / 2, (HZ0 + HZ1) / 2);
    g.add(w);
  });
  // caissons : nervures transversales sous le plafond
  for (let i = 0; i < 9; i++) {
    const nz = HZ0 + 1.1 + i * ((hallD - 2.2) / 8);
    [[HX0 + 0.2, OX0 - 0.1], [OX1 + 0.1, HX1 - 0.2]].forEach(([a, b]) => {
      const rib = new THREE.Mesh(new THREE.BoxGeometry(b - a, 0.20, 0.16), M.soffit);
      rib.position.set((a + b) / 2, yCeil - 0.15, nz);
      g.add(rib);
    });
  }
  // luminaires linéaires encastrés
  [[18.2, 23.4], [24.0, 32.4]].forEach(([a, b]) => {
    for (let i = 0; i < 2; i++) {
      const lz = HZ0 + 3.6 + i * 8.2;
      const l = new THREE.Mesh(new THREE.BoxGeometry(b - a, 0.04, 0.28), M.lamp);
      l.position.set((a + b) / 2, yCeil - 0.09, lz);
      g.add(l);
    }
  });
  // poteaux : trame structurelle, hors des cheminements (entrée, escalier)
  [[HX0 + 2.6, HZ0 + 3.0], [HX1 - 2.6, HZ0 + 3.0],
   [HX0 + 2.6, HZ1 - 3.2], [HX1 - 2.6, HZ1 - 3.2]].forEach(([px, pz]) => {
    sol(g, M, boxes, 0.44, yCeil - yFloor, 0.44, px, (yCeil + yFloor) / 2, pz, M.concrete);
  });
  // appliques murales + éclairage indirect (halos clairs sur les murs)
  for (let i = 0; i < 4; i++) {
    const gz = HZ0 + 3.2 + i * 3.6;
    [-1, 1].forEach(k => {
      const ap = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.30, 0.9), M.lamp);
      ap.position.set(hallX + k * (hallW / 2 - 0.20), yCeil - 1.55, gz);
      g.add(ap);
      const halo = new THREE.Mesh(new THREE.PlaneGeometry(0.02, 3.0),
        new THREE.MeshBasicMaterial({ color: 0xfff6e0, transparent: true, opacity: 0.16 }));
      halo.position.set(hallX + k * (hallW / 2 - 0.22), yCeil - 2.4, gz);
      halo.rotation.y = k > 0 ? -Math.PI / 2 : Math.PI / 2;
      g.add(halo);
    });
  }

  // ─── Parvis ────────────────────────────────────────────────────────────
  const apronD = 10.6, apronZ0 = HZ1 - 0.36;   // recouvre le seuil : aucun joint
  sol(g, M, null, 23.0, 3.4, apronD, hallX, yFloor - 1.70, apronZ0 + apronD / 2, M.floor);
  S.add(hallX - 11.5, hallX + 11.5, apronZ0, apronZ0 + apronD, yFloor + 0.03, 0, 0, 'apron');
  // rampe d'accès douce depuis la prairie (1,4 m de dénivelé sur 7 m)
  const rampLen = 7.0;
  const rampGeo = new THREE.Mesh(new THREE.BoxGeometry(6.0, 0.3, rampLen + 1.2), M.concrete);
  rampGeo.position.set(hallX, yFloor - 0.85, apronZ0 + apronD + rampLen / 2);
  rampGeo.rotation.x = Math.atan2(1.45, rampLen);
  g.add(rampGeo);
  S.add(hallX - 3.0, hallX + 3.0, apronZ0 + apronD, apronZ0 + apronD + rampLen, yFloor - 0.02, 0, -1.45 / rampLen, 'ramp');
  const canopy = new THREE.Mesh(new THREE.BoxGeometry(8.6, 0.10, 3.6), M.glass);
  canopy.position.set(hallX, yFloor + 3.68, HZ1 + 2.0);
  g.add(canopy);
  const canopySoffit = new THREE.Mesh(new THREE.BoxGeometry(8.3, 0.06, 3.4), M.soffit);
  canopySoffit.position.set(hallX, yFloor + 3.60, HZ1 + 2.0);
  g.add(canopySoffit);
  const canopyLight = new THREE.Mesh(new THREE.BoxGeometry(7.6, 0.03, 0.16), M.lamp);
  canopyLight.position.set(hallX, yFloor + 3.56, HZ1 + 2.0);
  g.add(canopyLight);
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
  const cheek = new THREE.Mesh(new THREE.BoxGeometry(sw + 0.5, 0.30, Math.hypot(runTot, riseTot)), M.step);
  cheek.position.set(cx, (yFloor + yBridge) / 2 - 0.28, (zFoot + zHead) / 2);
  cheek.rotation.x = Math.atan2(riseTot, runTot);
  g.add(cheek);
  // palier haut
  // palier haut : il fait toute la largeur du débouché de l'escalier et
  // chevauche la tête de volée (aucun joint entre les deux surfaces)
  const zLand = zHead - 1.6;
  sol(g, M, null, sw + 0.7, 0.30, 3.4, cx, yBridge - 0.15, zLand - 0.2);
  S.add(cx - sw / 2 - 0.35, cx + sw / 2 + 0.35, zLand - 1.9, zHead + 0.6, yBridge, 0, 0, 'landing');

  // ─── Passerelle : franchit la voie côté ville (z ≈ +3,1) ───────────────
  const brW = 3.4, brX = cx;
  const zB0 = zLand - 1.6, zB1 = 1.2;               // du palier jusqu'au-dessus du quai
  S.add(brX - brW / 2 - 0.3, brX + brW / 2 + 0.3, zB1, zB0 + 0.9, yBridge, 0, 0, 'bridge-link');
  sol(g, M, null, brW + 0.6, 0.32, zB0 - zB1, brX, yBridge - 0.16, (zB0 + zB1) / 2, M.concrete);
  // revêtement de marche clair sur le tablier (béton ciré, comme le hall)
  const deck = new THREE.Mesh(new THREE.BoxGeometry(brW + 0.1, 0.05, zB0 - zB1 - 0.2), M.floor);
  deck.position.set(brX, yBridge + 0.01, (zB0 + zB1) / 2);
  g.add(deck);
  // deux bandes d'éveil de vigilance le long des vitrages
  [-1, 1].forEach(k => {
    const band = new THREE.Mesh(new THREE.BoxGeometry(0.30, 0.012, zB0 - zB1 - 0.3), M.tactile);
    band.position.set(brX + k * (brW / 2 - 0.35), yBridge + 0.045, (zB0 + zB1) / 2);
    g.add(band);
  });
  S.add(brX - brW / 2 - 0.3, brX + brW / 2 + 0.3, zB1, zB0, yBridge, 0, 0, 'bridge');
  [-1, 1].forEach(k => {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.10, zB0 - zB1), M.steel);
    rail.position.set(brX + k * (brW / 2 + 0.3), yBridge + 0.55, (zB0 + zB1) / 2);
    g.add(rail);
    const gl = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.95, zB0 - zB1), M.glass);
    gl.position.set(brX + k * (brW / 2 + 0.3), yBridge + 0.47, (zB0 + zB1) / 2);
    g.add(gl);
  });
  // couverture : vitrage + sous-face claire (la sous-face sombre donnait
  // l'impression d'une dalle noire au-dessus de la tête)
  const cov = new THREE.Mesh(new THREE.BoxGeometry(brW + 1.4, 0.12, zB0 - zB1 + 0.5), M.glass);
  cov.position.set(brX, yBridge + 3.04, (zB0 + zB1) / 2);
  g.add(cov);
  const covSoffit = new THREE.Mesh(new THREE.BoxGeometry(brW + 1.0, 0.05, zB0 - zB1 + 0.2), M.soffit);
  covSoffit.position.set(brX, yBridge + 2.96, (zB0 + zB1) / 2);
  g.add(covSoffit);
  // éclairage linéaire sous la couverture
  const covLight = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.03, zB0 - zB1 - 0.6), M.lamp);
  covLight.position.set(brX, yBridge + 2.93, (zB0 + zB1) / 2);
  g.add(covLight);
  // joues latérales : vitrage clair + allège basse
  [-1, 1].forEach(k => {
    const sp = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.55, zB0 - zB1), M.wall);
    sp.position.set(brX + k * (brW / 2 + 0.3), yBridge + 0.28, (zB0 + zB1) / 2);
    g.add(sp);
  });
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

  // ─── Rampe d'accès au quai : une volée unique, dans l'emprise du quai ───
  // La cage tombe sur l'extrémité est du quai : elle est donc entièrement
  // au-dessus du quai (aucune volée dans le vide au-dessus de la voie).
  const dz = 0.75;                                  // axe de la cage
  const dw = 2.2;
  const xTop = cx + brW / 2 + 0.2;                  // ≈ 20,3 (bout de la passerelle)
  const slope = 0.72;
  const runD = (yBridge - yPlatTop) / slope;
  const xBot = xTop - runD;                         // ≈ 13,0
  flight(g, M, boxes, S, { x: xTop, z: dz, y0: yBridge, y1: yPlatTop, width: dw, run: runD, axis: 'x', sign: -1, railing: true });
  // palier d'arrivée (posé sur le quai)
  const landX = xBot - 1.3;
  S.add(landX, xBot + 0.35, dz - dw / 2 - 0.1, dz + dw / 2 + 0.1, yPlatTop, 0, 0, 'landing');
  sol(g, M, null, 2.4, 0.20, dw + 0.5, landX + 0.6, yPlatTop - 0.10, dz, M.floorMosaic);
  // cage vitrée latérale (au-dessus du quai)
  [-1, 1].forEach(k => {
    const wall = new THREE.Mesh(new THREE.BoxGeometry(runD + 1.4, yBridge - yPlat + 1.1, 0.07), M.glass);
    wall.position.set((xTop + xBot) / 2, (yBridge + yPlat) / 2 + 0.55, dz + k * (dw / 2 + 0.18));
    g.add(wall);
    [-1, 1].forEach(j => {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.09, yBridge - yPlat + 1.1, 0.09), M.steel);
      post.position.set((xTop + xBot) / 2 + j * (runD / 2 + 0.4), (yBridge + yPlat) / 2 + 0.55, dz + k * (dw / 2 + 0.18));
      g.add(post);
    });
  });
  // raccord passerelle → cage (au-dessus du quai)
  sol(g, M, null, xTop - brX + brW / 2 + 0.3, 0.30, dw + 0.4, (xTop + brX + brW / 2) / 2, yBridge - 0.15, dz);
  S.add(xTop - 0.7, brX + brW / 2 + 0.35, dz - dw / 2 - 0.2, zB1 + 0.2, yBridge, 0, 0, 'bridge');
  S.add(xTop - 0.55, xTop + 0.35, dz - dw / 2, dz + dw / 2, yBridge, 0, 0, 'landing');

  return {
    group: g,
    obstacles: boxes,
    surfaces,
    entry: { x: hallX, z: apronZ0 + 2.4, y: yFloor + 0.05 },
    hallBox: { x0: HX0, x1: HX1, z0: HZ0, z1: HZ1, y: yFloor },
    platformJoin: { x: landX + 0.4, z: dz, y: yPlatTop },
    edge,
  };
}
