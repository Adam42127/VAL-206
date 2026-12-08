// ─────────────────────────────────────────────────────────────────────────────
//  stations.js — stations du VAL : quais, portes palières, revêtements
//  • stations aériennes / de surface : quai CENTRAL encadré par les deux voies
//    (comme à 4 Cantons, Cité Scientifique, Triolo)
//  • station souterraine : deux quais LATÉRAUX (comme à Hôtel de Ville)
//  • 6 portes palières par bord de quai (= 6 portes par face de rame)
// ─────────────────────────────────────────────────────────────────────────────
import * as THREE from '../vendor/three.module.js';
import { VAL206 as V, LINE } from './config.js';
import { makeCanvas, canvasTexture, addNoise, mulberry32, mergeSimple, tiled } from './lib.js';
import {
  platformFloorTex, tactileTex, mosaicTex, stationWallTex, ceilingTex,
  stationSignTex, ledBoardTex, lineMapTex, posterTex, concreteTex, brushedSteelTex,
  fasciaTex,
} from './textures.js';
import { STATION_X, railYAt, railZAt, headingAt, spacingAt } from './track.js';
import { mergeStatic } from './train.js';

// ─── Géométrie des portes palières ─────────────────────────────────────────
export const PSD = {
  width: 1.40,
  height: 1.94,
  // centres des caisses dans la rame (cf. train.js : ±6,42 m)
  carCentres: [-(V.bodyLength / 2 + 0.22), (V.bodyLength / 2 + 0.22)],
  doorCentres: [-3.55, 0, 3.55],
  offsets: () => {
    const out = [];
    for (const cc of PSD.carCentres) for (const d of PSD.doorCentres) out.push(cc + d);
    return out.sort((a, b) => a - b);
  },
};
// écart entre l'axe de la voie et la face du quai / le plan des portes palières
export function platformEdgeAt(x) {
  const trackZ = spacingAt(x) / 2;
  return trackZ - V.halfWidth - 0.13;       // face du quai (12 cm sous la caisse)
}

// ─── Matériaux ─────────────────────────────────────────────────────────────
export function stationMaterials() {
  if (stationMaterials._cache) return stationMaterials._cache;
  const m = {
    floorAir: new THREE.MeshStandardMaterial({ map: platformFloorTex('grey'), roughness: 0.5, metalness: 0.05 }),
    floorMosaic: new THREE.MeshStandardMaterial({ map: platformFloorTex('mixed'), roughness: 0.52, metalness: 0.04 }),
    floorTunnel: new THREE.MeshStandardMaterial({ map: platformFloorTex('beige'), roughness: 0.45, metalness: 0.06 }),
    tactile: new THREE.MeshStandardMaterial({ map: tactileTex(), roughness: 0.72, metalness: 0.02 }),
    mosaicOrange: new THREE.MeshStandardMaterial({ map: mosaicTex('orange'), roughness: 0.40, metalness: 0.06 }),
    mosaicYellow: new THREE.MeshStandardMaterial({ map: mosaicTex('yellow'), roughness: 0.40, metalness: 0.06 }),
    mosaicGreen: new THREE.MeshStandardMaterial({ map: mosaicTex('green'), roughness: 0.40, metalness: 0.06 }),
    mosaicWhite: new THREE.MeshStandardMaterial({ map: mosaicTex('white'), roughness: 0.36, metalness: 0.12 }),
    wallWhite: new THREE.MeshStandardMaterial({ map: stationWallTex('white'), roughness: 0.32, metalness: 0.34, side: THREE.DoubleSide }),
    wallGreen: new THREE.MeshStandardMaterial({ map: stationWallTex('green'), roughness: 0.5, metalness: 0.1, side: THREE.DoubleSide }),
    wallGrey: new THREE.MeshStandardMaterial({ map: stationWallTex('grey'), roughness: 0.6, metalness: 0.1, side: THREE.DoubleSide }),
    ceilingDark: new THREE.MeshStandardMaterial({ map: ceilingTex(true), roughness: 0.8, metalness: 0.12, side: THREE.DoubleSide }),
    ceilingLight: new THREE.MeshStandardMaterial({ map: ceilingTex(false), roughness: 0.7, metalness: 0.18, side: THREE.DoubleSide }),
    concrete: new THREE.MeshStandardMaterial({ map: concreteTex(0x8c8c86), roughness: 0.9, metalness: 0.02 }),
    concreteDark: new THREE.MeshStandardMaterial({ map: concreteTex(0x4f4f4b), roughness: 0.93, metalness: 0.02 }),
    psdFrame: new THREE.MeshStandardMaterial({ map: brushedSteelTex(), color: 0xd8dddd, roughness: 0.26, metalness: 0.92 }),
    psdHeader: new THREE.MeshStandardMaterial({ color: 0xc2c7c7, roughness: 0.38, metalness: 0.72 }),
    psdGlass: new THREE.MeshPhysicalMaterial({
      color: 0xcfe4e9, roughness: 0.04, metalness: 0.0, transparent: true,
      opacity: 0.20, side: THREE.DoubleSide, depthWrite: false, clearcoat: 1,
    }),
    steel: new THREE.MeshStandardMaterial({ color: 0xb6baba, roughness: 0.28, metalness: 0.9 }),
    darkSteel: new THREE.MeshStandardMaterial({ color: 0x2e3238, roughness: 0.48, metalness: 0.62 }),
    lamp: new THREE.MeshStandardMaterial({ color: 0xf7fbff, emissive: 0xdfefff, emissiveIntensity: 1.8, roughness: 0.4 }),
    lampWarm: new THREE.MeshStandardMaterial({ color: 0xfff3d8, emissive: 0xffe6b4, emissiveIntensity: 1.6, roughness: 0.4 }),
    glassWall: new THREE.MeshPhysicalMaterial({
      color: 0xb4d2da, roughness: 0.04, metalness: 0.0, transparent: true,
      opacity: 0.13, side: THREE.DoubleSide, depthWrite: false,
    }),
    metalRail: new THREE.MeshStandardMaterial({ color: 0xa2a8a8, roughness: 0.30, metalness: 0.92 }),
    yellow: new THREE.MeshStandardMaterial({ color: 0xe6c22c, roughness: 0.55, metalness: 0.15 }),
    red: new THREE.MeshStandardMaterial({ color: 0xac2020, roughness: 0.45, metalness: 0.2 }),
    signBack: new THREE.MeshStandardMaterial({ color: 0x2b2523, roughness: 0.5, metalness: 0.25 }),
    wood: new THREE.MeshStandardMaterial({ color: 0x9a6b3f, roughness: 0.6, metalness: 0.05 }),
  };
  stationMaterials._cache = m;
  return m;
}

// ─── Portes palières : géométrie fusionnée, vantaux déplacés par shader ───
function psdMaterial(baseMat, uniforms) {
  const m2 = baseMat.clone();
  m2.onBeforeCompile = (sh) => {
    sh.uniforms.uOpen = uniforms.uOpen;
    sh.vertexShader = 'attribute vec2 aDoor;\nuniform float uOpen;\n' + sh.vertexShader
      .replace('#include <begin_vertex>',
        '#include <begin_vertex>\n  transformed.x += aDoor.x * uOpen;');
  };
  m2.customProgramCacheKey = () => 'val-psd';
  m2.side = THREE.DoubleSide;
  return m2;
}

function mergeWithDoorAttr(list) {
  let total = 0;
  for (const g of list) total += g.attributes.position.count;
  const pos = new Float32Array(total * 3), nor = new Float32Array(total * 3);
  const uv = new Float32Array(total * 2), ad = new Float32Array(total * 2);
  let o = 0;
  for (const g of list) {
    const c = g.attributes.position.count;
    pos.set(g.attributes.position.array, o * 3);
    nor.set(g.attributes.normal.array, o * 3);
    if (g.attributes.uv) uv.set(g.attributes.uv.array, o * 2);
    if (g.attributes.aDoor) ad.set(g.attributes.aDoor.array, o * 2);
    o += c;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  out.setAttribute('aDoor', new THREE.BufferAttribute(ad, 2));
  out.computeBoundingSphere();
  return out;
}

function psdFascia(mats, len, zWall, st) {
  const g = new THREE.Group();
  // frise : nom de station répété tous les ~7,5 m, hauteur 0,86 m (comme les
  // frises de quai du réseau)
  const bandH = 0.86;
  const mat = new THREE.MeshStandardMaterial({
    map: fasciaTex(st.name), roughness: 0.42, metalness: 0.08, side: THREE.DoubleSide,
  });
  mat.map = mat.map.clone();
  mat.map.wrapS = mat.map.wrapT = THREE.RepeatWrapping;
  mat.map.repeat.set(Math.max(2, Math.round(len / 7.5)), 1);
  mat.map.needsUpdate = true;
  const band = new THREE.Mesh(new THREE.BoxGeometry(len - 0.4, bandH, 0.055), mat);
  band.position.set(0, 2.78, zWall);
  g.add(band);
  // corniche supérieure + nez lumineux
  const cor = new THREE.Mesh(new THREE.BoxGeometry(len - 0.3, 0.09, 0.15), mats.psdHeader);
  cor.position.set(0, 3.24, zWall + (zWall > 0 ? -0.035 : 0.035));
  g.add(cor);
  const lip = new THREE.Mesh(new THREE.BoxGeometry(len - 0.4, 0.05, 0.10), mats.steel);
  lip.position.set(0, 2.33, zWall + (zWall > 0 ? -0.02 : 0.02));
  g.add(lip);
  return g;
}

function buildPSDLine(mats, len, zWall, facing, uniforms) {
  const g = new THREE.Group();
  const w = PSD.width, h = PSD.height;
  const leafW = w / 2 - 0.008;
  const offs = PSD.offsets();
  const steelGeos = [], glassGeos = [], staticGeos = [];

  // vantaux (animés) + rail fixe
  for (const o of offs) {
    for (let k = 0; k < 2; k++) {
      const cx = o - w / 2 + leafW / 2 + k * leafW;
      const dx = (k === 0 ? -1 : 1) * (leafW + 0.02);
      const pushD = (arr, geo2) => {
        const n = geo2.attributes.position.count;
        const a = new Float32Array(n * 2);
        for (let i = 0; i < n; i++) a[i * 2] = dx;
        geo2.setAttribute('aDoor', new THREE.BufferAttribute(a, 2));
        arr.push(geo2);
      };
      const box = (bw, bh, bd, ox, oy, oz) => {
        const geo2 = new THREE.BoxGeometry(bw, bh, bd);
        geo2.translate(cx + ox, h / 2 + oy, zWall + oz);
        return geo2;
      };
      pushD(steelGeos, box(leafW, 0.065, 0.045, 0, h / 2 - 0.033, 0));
      pushD(steelGeos, box(leafW, 0.075, 0.045, 0, -h / 2 + 0.038, 0));
      pushD(steelGeos, box(0.065, h, 0.045, -leafW / 2 + 0.033, 0, 0));
      pushD(steelGeos, box(0.065, h, 0.045, leafW / 2 - 0.033, 0, 0));
      pushD(steelGeos, box(leafW, 0.07, 0.043, 0, -0.03, 0));
      pushD(steelGeos, box(0.018, 0.92, 0.018, k === 0 ? leafW / 2 - 0.085 : -leafW / 2 + 0.085, 0.10, -0.030));
      pushD(glassGeos, box(leafW - 0.16, 0.90, 0.010, 0, 0.51, -0.018));
      pushD(glassGeos, box(leafW - 0.16, 0.82, 0.010, 0, -0.55, -0.018));
    }
    const rail = new THREE.BoxGeometry(w + 0.44, 0.08, 0.12);
    rail.translate(o, h + 0.05, zWall);
    staticGeos.push(rail);
  }

  // cloisons fixes vitrées entre les embrasures
  const segs = [];
  let cursor = -len / 2 + 0.3;
  for (const o of offs) {
    const x0 = o - w / 2, x1 = o + w / 2;
    if (x0 > cursor) segs.push([cursor, x0]);
    cursor = Math.max(cursor, x1);
  }
  if (cursor < len / 2 - 0.3) segs.push([cursor, len / 2 - 0.3]);
  for (const [x0, x1] of segs) {
    const ww = x1 - x0;
    if (ww < 0.04) continue;
    const cx = (x0 + x1) / 2;
    const top = new THREE.BoxGeometry(ww, 0.065, 0.08); top.translate(cx, h - 0.033, zWall); staticGeos.push(top);
    const base = new THREE.BoxGeometry(ww, 0.14, 0.09); base.translate(cx, 0.07, zWall); staticGeos.push(base);
    [-1, 1].forEach(k => {
      const post = new THREE.BoxGeometry(0.05, h + 0.12, 0.10);
      post.translate(cx + k * ww / 2, h / 2 + 0.06, zWall); staticGeos.push(post);
    });
    const glass = new THREE.BoxGeometry(ww - 0.03, h - 0.22, 0.016);
    glass.translate(cx, h / 2 + 0.01, zWall);
    const n = glass.attributes.position.count;
    glass.setAttribute('aDoor', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
    glassGeos.push(glass);
  }
  // caisson continu + voyants
  const header = new THREE.BoxGeometry(len - 0.6, 0.36, 0.24);
  header.translate(0, h + 0.38, zWall); staticGeos.push(header);

  const steelMesh = new THREE.Mesh(mergeWithDoorAttr(steelGeos), psdMaterial(mats.psdFrame, uniforms));
  steelMesh.castShadow = true;
  steelMesh.frustumCulled = false;
  g.add(steelMesh);
  const glassMesh = new THREE.Mesh(mergeWithDoorAttr(glassGeos), psdMaterial(mats.psdGlass, uniforms));
  glassMesh.castShadow = false;
  glassMesh.frustumCulled = false;
  g.add(glassMesh);
  const staticMesh = new THREE.Mesh(mergeSimple(staticGeos), mats.psdHeader);
  staticMesh.castShadow = true;
  staticMesh.frustumCulled = false;
  g.add(staticMesh);
  return g;
}

// ─── Signalétique de quai ─────────────────────────────────────────────────
function makeSignMat(st) {
  return new THREE.MeshStandardMaterial({
    map: stationSignTex(st.name, st.subtitle, '1'), roughness: 0.42, metalness: 0.14,
    side: THREE.DoubleSide,
  });
}

// ─── Quai central (stations aériennes) ───────────────────────────────────
function centralPlatform(mats, cfg, halfWidth, len) {
  const g = new THREE.Group();
  const slab = new THREE.Mesh(new THREE.BoxGeometry(len, 1.02, halfWidth * 2), tiled(cfg.floorMat, 13, 1.8));
  slab.position.set(0, 0.51, 0);
  slab.receiveShadow = true;
  g.add(slab);
  // chanfreins de nez de quai
  [-1, 1].forEach(s => {
    const nose = new THREE.Mesh(new THREE.BoxGeometry(0.30, 1.02, halfWidth * 2), mats.concrete);
    nose.position.set(s * (len / 2 - 0.15), 0.51, 0);
    g.add(nose);
  });
  // bandes podotactiles + liseré jaune le long des deux faces
  [-1, 1].forEach(s => {
    const t = new THREE.Mesh(new THREE.BoxGeometry(len - 0.6, 0.02, 0.40), tiled(mats.tactile, 34, 1));
    t.position.set(0, 1.03, s * (halfWidth - 0.26));
    g.add(t);
    const edge = new THREE.Mesh(new THREE.BoxGeometry(len - 0.6, 0.018, 0.075), mats.yellow);
    edge.position.set(0, 1.035, s * (halfWidth - 0.05));
    g.add(edge);
  });
  return g;
}

// ─── Quais latéraux (station souterraine) ─────────────────────────────────
function sidePlatforms(mats, cfg, halfWidth, len, zEdge) {
  const g = new THREE.Group();
  [-1, 1].forEach(s => {
    const slab = new THREE.Mesh(new THREE.BoxGeometry(len, 1.02, halfWidth), tiled(cfg.floorMat, 9, 1.0));
    slab.position.set(0, 0.51, s * (zEdge + halfWidth / 2));
    slab.receiveShadow = true;
    g.add(slab);
    const t = new THREE.Mesh(new THREE.BoxGeometry(len - 0.6, 0.02, 0.40), tiled(mats.tactile, 34, 1));
    t.position.set(0, 1.03, s * (zEdge + 0.28));
    g.add(t);
    const edge = new THREE.Mesh(new THREE.BoxGeometry(len - 0.6, 0.018, 0.075), mats.yellow);
    edge.position.set(0, 1.035, s * (zEdge + 0.07));
    g.add(edge);
  });
  return g;
}

// ─── Ligne de portes palières ─────────────────────────────────────────────
function psdLine(mats, len, zWall, facing) {
  const g = new THREE.Group();
  const doors = [];
  const offs = PSD.offsets();
  // cloisons fixes vitrées entre les embrasures
  const segs = [];
  let cursor = -len / 2 + 0.3;
  for (const o of offs) {
    const x0 = o - PSD.width / 2, x1 = o + PSD.width / 2;
    if (x0 > cursor) segs.push([cursor, x0]);
    cursor = Math.max(cursor, x1);
  }
  const end = len / 2 - 0.3;
  if (cursor < end) segs.push([cursor, end]);
  for (const [x0, x1] of segs) {
    const w = x1 - x0;
    if (w < 0.04) continue;
    const cx = (x0 + x1) / 2;
    const top = new THREE.Mesh(new THREE.BoxGeometry(w, 0.065, 0.08), mats.psdFrame);
    top.position.set(cx, PSD.height - 0.033, zWall);
    g.add(top);
    const base = new THREE.Mesh(new THREE.BoxGeometry(w, 0.14, 0.09), mats.psdFrame);
    base.position.set(cx, 0.07, zWall);
    g.add(base);
    const glass = new THREE.Mesh(new THREE.BoxGeometry(w - 0.03, PSD.height - 0.22, 0.016), mats.psdGlass);
    glass.position.set(cx, PSD.height / 2 + 0.01, zWall);
    glass.castShadow = false;
    g.add(glass);
    [-1, 1].forEach(k => {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.05, PSD.height + 0.12, 0.10), mats.psdFrame);
      post.position.set(cx + k * w / 2, PSD.height / 2 + 0.06, zWall);
      g.add(post);
    });
  }
  // portes
  for (const o of offs) {
    const dw = buildPSD(mats);
    dw.position.set(o, 0.14, zWall);
    if (facing < 0) dw.rotation.y = Math.PI;
    g.add(dw);
    doors.push(dw);
  }
  // caisson continu au-dessus des portes
  const header = new THREE.Mesh(new THREE.BoxGeometry(len - 0.6, 0.36, 0.24), mats.psdHeader);
  header.position.set(0, PSD.height + 0.38, zWall);
  g.add(header);
  // voyants de porte
  for (const o of offs) {
    [-1, 1].forEach(k => {
      const l = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, 0.03), k < 0 ? mats.lamp : mats.red);
      l.position.set(o + k * 0.78, PSD.height + 0.22, zWall - facing * 0.13);
      g.add(l);
    });
  }
  g.userData.doors = doors;
  return g;
}

// ─── Mobilier ────────────────────────────────────────────────────────────
function furniture(mats, cfg, zRange) {
  const g = new THREE.Group();
  const len = LINE.platformLength;
  for (let i = 0; i < 5; i++) {
    const x = -9 + i * 4.5;
    [-1, 1].forEach(s => {
      const z = s * zRange;
      const seat = new THREE.Mesh(new THREE.BoxGeometry(1.65, 0.05, 0.36), mats.steel);
      seat.position.set(x, 1.42, z);
      g.add(seat);
      const back = new THREE.Mesh(new THREE.BoxGeometry(1.65, 0.30, 0.04), mats.steel);
      back.position.set(x, 1.60, z + s * 0.16);
      back.rotation.x = -s * 0.20;
      g.add(back);
      // assise + dossier teintés (bois clair, comme sur le réseau)
      const pad = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.03, 0.34), mats.wood);
      pad.position.set(x, 1.45, z);
      g.add(pad);
      [-1, 1].forEach(k => {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.40, 0.30), mats.darkSteel);
        leg.position.set(x + k * 0.66, 1.21, z);
        g.add(leg);
      });
      // accoudoirs
      [-1, 1].forEach(k => {
        const arm = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.06, 0.36), mats.darkSteel);
        arm.position.set(x + k * 0.82, 1.52, z);
        g.add(arm);
      });
    });
  }
  // poubelles jaunes
  [-1, 1].forEach(s => {
    const bin = new THREE.Mesh(new THREE.CylinderGeometry(0.21, 0.19, 0.70, 12), mats.yellow);
    bin.position.set(s * (len / 2 - 2.4), 1.37, s * (zRange - 0.1));
    g.add(bin);
    const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.225, 0.225, 0.045, 12), mats.darkSteel);
    ring.position.set(s * (len / 2 - 2.4), 1.70, s * (zRange - 0.1));
    g.add(ring);
  });
  return g;
}

// ─── Signalétique suspendue + afficheur ──────────────────────────────────
function signage(mats, st, len, zs) {
  const g = new THREE.Group();
  const signMat = makeSignMat(st);
  for (const s of [-1, 1]) {
    const grp = new THREE.Group();
    grp.position.set(s * len * 0.28, 4.35, 0);
    const back = new THREE.Mesh(new THREE.BoxGeometry(2.55, 0.70, 0.06), mats.signBack);
    back.position.set(0, -0.35, 0);
    grp.add(back);
    const plate = new THREE.Mesh(new THREE.PlaneGeometry(2.50, 0.64), signMat);
    plate.position.set(0, -0.35, 0.04);
    grp.add(plate);
    [-1, 1].forEach(k => {
      const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.013, 0.013, 0.9, 6), mats.steel);
      rod.position.set(k * 1.05, 0.15, 0);
      grp.add(rod);
    });
    g.add(grp);
  }
  // afficheur « prochain passage » sur pied
  const ledMat = new THREE.MeshStandardMaterial({
    map: ledBoardTex(['PROCHAIN PASSAGE', '1 mn 22', st.name]),
    roughness: 0.34, metalness: 0.2, emissive: 0xffffff, emissiveIntensity: 0.18,
  });
  const kiosk = new THREE.Group();
  kiosk.position.set(-len * 0.42, 0, zs);
  const post = new THREE.Mesh(new THREE.BoxGeometry(0.16, 1.2, 0.16), mats.darkSteel);
  post.position.y = 1.6;
  kiosk.add(post);
  const box = new THREE.Mesh(new THREE.BoxGeometry(0.66, 1.5, 0.16), mats.darkSteel);
  box.position.y = 2.55;
  kiosk.add(box);
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.58, 1.30), ledMat);
  screen.position.set(0, 2.55, 0.085);
  kiosk.add(screen);
  const screen2 = screen.clone();
  screen2.position.z = -0.085; screen2.rotation.y = Math.PI;
  kiosk.add(screen2);
  g.add(kiosk);
  return g;
}

// ─── Plans / affiches murales ────────────────────────────────────────────
function wallDeco(mats, zPlan) {
  const g = new THREE.Group();
  const mapMat = new THREE.MeshStandardMaterial({ map: lineMapTex(), roughness: 0.38, metalness: 0.1 });
  [-1, 1].forEach(s => {
    const frame = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.86, 0.06), mats.steel);
    frame.position.set(s * 6.2, 2.05, zPlan);
    g.add(frame);
    const map = new THREE.Mesh(new THREE.PlaneGeometry(1.46, 0.72), mapMat);
    map.position.set(s * 6.2, 2.05, zPlan - Math.sign(zPlan) * 0.035);
    map.rotation.y = zPlan > 0 ? Math.PI : 0;
    g.add(map);
  });
  for (let i = 0; i < 4; i++) {
    const pm = new THREE.MeshStandardMaterial({ map: posterTex(i + 1), roughness: 0.44, metalness: 0.05 });
    const fr = new THREE.Mesh(new THREE.BoxGeometry(0.92, 1.34, 0.05), mats.darkSteel);
    fr.position.set(-11 + i * 7.3, 1.95, zPlan);
    g.add(fr);
    const pl = new THREE.Mesh(new THREE.PlaneGeometry(0.84, 1.26), pm);
    pl.position.set(-11 + i * 7.3, 1.95, zPlan - Math.sign(zPlan) * 0.032);
    pl.rotation.y = zPlan > 0 ? Math.PI : 0;
    g.add(pl);
  }
  return g;
}

// ─── Plafonniers ─────────────────────────────────────────────────────────
function lightRow(mats, y, len, zSpan) {
  const g = new THREE.Group();
  const n = 9;
  for (let i = 0; i < n; i++) {
    const x = -len / 2 + 2 + i * (len - 4) / (n - 1);
    [-1, 1].forEach(s => {
      const panel = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.10, 0.42), mats.lamp);
      panel.position.set(x, y, s * zSpan);
      g.add(panel);
      const frame = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.16, 0.52), mats.darkSteel);
      frame.position.set(x, y + 0.10, s * zSpan);
      g.add(frame);
    });
  }
  return g;
}

// ─── Verrière (stations aériennes) ───────────────────────────────────────
function verriere(g, mats, halfWidth, len) {
  const H = 5.4, span = halfWidth * 2 + 3.2;
  [-1, 1].forEach(s => {
    const slope = 0.22;
    const panLen = span / 2 / Math.cos(slope);
    const pan = new THREE.Mesh(new THREE.BoxGeometry(len, 0.05, panLen), mats.glassWall);
    pan.position.set(0, H - 0.35, s * span / 4);
    pan.rotation.x = s * slope;
    g.add(pan);
    for (let i = 0; i <= 8; i++) {
      const beam = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.14, panLen), mats.metalRail);
      beam.position.set(-len / 2 + i * len / 8, H - 0.25, s * span / 4);
      beam.rotation.x = s * slope;
      g.add(beam);
    }
  });
  const ridge = new THREE.Mesh(new THREE.BoxGeometry(len, 0.18, 0.26), mats.metalRail);
  ridge.position.set(0, H + 0.48, 0);
  g.add(ridge);
  // poteaux + vitrages latéraux
  for (let i = 0; i <= 7; i++) {
    const x = -len / 2 + i * len / 7;
    [-1, 1].forEach(s => {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.15, H + 0.9, 0.15), mats.metalRail);
      post.position.set(x, (H + 0.9) / 2 + 0.5, s * (span / 2 - 0.12));
      g.add(post);
      if (i < 7) {
        const pane = new THREE.Mesh(new THREE.BoxGeometry(len / 7 - 0.15, H - 0.6, 0.03), mats.glassWall);
        pane.position.set(x + len / 14, (H - 0.6) / 2 + 0.5 + 0.55, s * (span / 2 - 0.12));
        g.add(pane);
      }
    });
  }
  // garde-corps bas le long des trémies
  [-1, 1].forEach(s => {
    const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, len - 0.4, 8), mats.metalRail);
    rail.rotation.z = Math.PI / 2;
    rail.position.set(0, 2.15, s * (halfWidth - 0.12));
    g.add(rail);
    for (let i = 0; i < 11; i++) {
      const x = -len / 2 + 0.5 + i * (len - 1) / 10;
      const p = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 1.1, 6), mats.metalRail);
      p.position.set(x, 1.58, s * (halfWidth - 0.12));
      g.add(p);
    }
  });
}

// ─── Station souterraine : piédroits carrelés + plafond ──────────────────
function souterrain(g, mats, cfg, len) {
  const H = 5.2, W = 10.2;
  // raccords : le tunnel se prolonge au-delà de la station

  [-1, 1].forEach(s => {
    // soubassement en pierre appareillée sur 1,9 m puis enduit clair :
    // c'est le traitement classique des stations souterraines du réseau
    const base = new THREE.Mesh(new THREE.BoxGeometry(len + 24, 1.9, 0.34), tiled(mats.concrete, 40, 1.4));
    base.position.set(0, 1.02 + 0.95, s * (W / 2 - 0.01));
    base.receiveShadow = true;
    g.add(base);
    const wall = new THREE.Mesh(new THREE.BoxGeometry(len + 24, H - 1.9, 0.30), tiled(cfg.wallMat, 14, 1.4));
    wall.position.set(0, 1.02 + 1.9 + (H - 1.9) / 2, s * (W / 2));
    wall.receiveShadow = true;
    g.add(wall);
    // motif de céramique vertical qui rythme le mur (une trame tous les 4 m)
    for (let i = -6; i <= 6; i++) {
      const x = i * 4.0;
      if (Math.abs(x) > len / 2 + 10) continue;
      const motif = new THREE.Mesh(new THREE.BoxGeometry(0.55, H - 2.2, 0.03), tiled(cfg.mosaicMat, 0.6, 3.2));
      motif.position.set(x, 1.02 + 1.9 + (H - 1.9) / 2, s * (W / 2 - 0.17));
      g.add(motif);
    }
    const band = new THREE.Mesh(new THREE.BoxGeometry(len + 24, 0.62, 0.32), tiled(cfg.mosaicMat, 20, 0.5));
    band.position.set(0, H - 0.30 + 1.02, s * (W / 2 - 0.005));
    g.add(band);
    const lisse = new THREE.Mesh(new THREE.BoxGeometry(len + 24, 0.05, 0.34), mats.metalRail);
    lisse.position.set(0, H - 0.62 + 1.02, s * (W / 2 - 0.01));
    g.add(lisse);
  });
  const ceil = new THREE.Mesh(new THREE.BoxGeometry(len + 24, 0.28, W), tiled(mats.ceilingDark, 9, 3));
  ceil.position.set(0, H + 1.02 + 0.14, 0);
  g.add(ceil);
  for (let i = 0; i < 13; i++) {
    const x = -len / 2 - 11 + i * (len + 22) / 12;
    const b = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.34, W), mats.concreteDark);
    b.position.set(x, H + 1.02 - 0.08, 0);
    g.add(b);
  }
  // ─── raccords : prolongement du tunnel de part et d'autre de la station ───
  const prof2 = [];
  {
    const wallH = 2.6, w2 = W / 2;
    prof2.push([-w2, 0], [-w2, wallH]);
    const N = 10;
    for (let i = 1; i <= N; i++) {
      const a = Math.PI - (i / N) * Math.PI;
      prof2.push([Math.cos(a) * w2, wallH + Math.sin(a) * (H - wallH)]);
    }
    prof2.push([w2, wallH], [w2, 0]);
  }
  const TL = 40;
  [-1, 1].forEach(sideSign => {
    const x0 = sideSign * (len / 2 + 12), x1 = sideSign * (len / 2 + 12 + TL);
    const pos = [], uv = [], idx = [];
    const M = prof2.length, N = 10;
    for (let i = 0; i <= N; i++) {
      const x = x0 + (x1 - x0) * (i / N);
      for (let j = 0; j < M; j++) {
        pos.push(x, prof2[j][1] + 1.02, prof2[j][0] + 0);
        uv.push(x / 5, j / (M - 1) * 2);
      }
    }
    for (let i = 0; i < N; i++) for (let j = 0; j < M - 1; j++) {
      const a = i * M + j, b = a + 1, c = (i + 1) * M + j, d = c + 1;
      if (sideSign > 0) idx.push(a, c, b, b, c, d); else idx.push(a, b, c, b, d, c);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, tiled(mats.concreteDark, 1, 1));
    mesh.material.side = THREE.DoubleSide;
    g.add(mesh);
    // dalle de sol du raccord
    const floor = new THREE.Mesh(new THREE.BoxGeometry(TL, 0.2, W), mats.concreteDark);
    floor.position.set(x0 + sideSign * TL / 2, 0.95, 0);
    g.add(floor);
    // luminaires
    for (let i = 1; i < 6; i++) {
      const x = x0 + sideSign * TL * i / 6;
      const lamp = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.08, 0.28), mats.lamp);
      lamp.position.set(x, H + 0.6, 0);
      g.add(lamp);
    }
  });
}

// ─── Sélection des palettes par station ──────────────────────────────────
function paletteFor(mats, idx) {
  const palettes = [
    { floorMat: mats.floorAir, wallMat: mats.concrete, mosaicMat: mats.mosaicWhite },
    { floorMat: mats.floorMosaic, wallMat: mats.concrete, mosaicMat: mats.mosaicYellow },
    { floorMat: mats.floorMosaic, wallMat: mats.wallWhite, mosaicMat: mats.mosaicOrange },
    { floorMat: mats.floorTunnel, wallMat: mats.wallWhite, mosaicMat: mats.mosaicGreen },
  ];
  const p = palettes[idx % 4];
  return { ...p, edgeMat: mats.yellow };
}

// ─────────────────────────────────────────────────────────────────────────────
//  STATION
// ─────────────────────────────────────────────────────────────────────────────
export function buildStation(st, idx) {
  const mats = stationMaterials();
  const g = new THREE.Group();
  const cfg = paletteFor(mats, idx);
  const len = LINE.platformLength;
  const underground = st.theme === 'souterrain';
  const PSD_WALL = platformEdgeAt(STATION_X[idx]);

  if (!underground) {
    const halfW = PSD_WALL;
    g.add(centralPlatform(mats, cfg, halfW, len));
    // deux files de portes palières, de part et d'autre du quai
    const uni = { uOpen: { value: 0 } };
    g.add(buildPSDLine(mats, len, -PSD_WALL, 1, uni));
    g.add(buildPSDLine(mats, len, PSD_WALL, -1, uni));
    g.add(psdFascia(mats, len, -PSD_WALL, st));
    g.add(psdFascia(mats, len, PSD_WALL, st));
    g.userData.psdUniforms = uni;
    g.add(furniture(mats, cfg, halfW - 0.75));
    g.add(signage(mats, st, len, halfW - 0.9));
    verriere(g, mats, halfW, len);
    g.add(lightRow(mats, 4.55, len, halfW * 0.5));
    // colonnes (Triolo)
    if (st.theme === 'mosaique') {
      for (let i = 0; i < 4; i++) {
        const x = -10.5 + i * 7;
        const col = new THREE.Mesh(new THREE.CylinderGeometry(0.30, 0.30, 3.5, 16), tiled(cfg.mosaicMat, 1, 1));
        col.position.set(x, 1.02 + 1.75, 0);
        g.add(col);
        const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, 0.09, 16), mats.steel);
        cap.position.set(x, 1.02 + 0.045, 0);
        g.add(cap);
      }
    }
  } else {
    const halfW = 3.1;
    const zEdge = PSD_WALL;
    g.add(sidePlatforms(mats, cfg, halfW, len, zEdge));
    const uni = { uOpen: { value: 0 } };
    g.add(buildPSDLine(mats, len, -PSD_WALL, 1, uni));
    g.add(buildPSDLine(mats, len, PSD_WALL, -1, uni));
    g.add(psdFascia(mats, len, -PSD_WALL, st));
    g.add(psdFascia(mats, len, PSD_WALL, st));
    g.userData.psdUniforms = uni;
    g.add(furniture(mats, cfg, zEdge + halfW - 0.9));
    g.add(signage(mats, st, len, 0));
    souterrain(g, mats, cfg, len);
    g.add(lightRow(mats, 5.75, len, (zEdge + halfW) * 0.55));
    g.add(wallDeco(mats, -5.0));
  }

  g.updateMatrixWorld(true);
  // on ne fusionne pas les portes (shader dédié)
  for (const child of g.children) if (child.userData.keepAlways) child.userData.dynamic = true;
  mergeStatic(g);

  g.position.x = STATION_X[idx];
  g.position.y = railYAt(STATION_X[idx]);
  g.position.z = railZAt(STATION_X[idx]);
  g.rotation.y = headingAt(STATION_X[idx]);
  g.userData.theme = st.theme;
  return g;
}

export function disposeStationMats() { stationMaterials._cache = null; }
