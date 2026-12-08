// ─────────────────────────────────────────────────────────────────────────────
//  world.js — environnement de la ligne : tunnel, viaducs, sections à l'air
//  libre, éclairage, ciel, végétation, caténaires de signalisation.
// ─────────────────────────────────────────────────────────────────────────────
import * as THREE from '../vendor/three.module.js';
import { VAL206 as V, LINE, GFX } from './config.js';
import { makeCanvas, canvasTexture, addNoise, mulberry32, matStd, tiled } from './lib.js';
import {
  concreteTex, ceilingTex, gravelTex, grassTex, groundTex, skyEquirect, brushedSteelTex,
  facadeTex,
} from './textures.js';
import { STATION_X, STATION_HALF, X0, X_END, railYAt, railZAt, headingAt, mergeFactorAt, trackOffsetAt } from './track.js';
import { mergeStatic } from './train.js';

// Tronçons : renvoie 'tunnel' | 'viaduc' | 'surface' selon l'abscisse
export const VIADUCT_BASE = -6.2;
export const GROUND_Y = -6.6;

export function sectionAt(x) {
  // la section est déduite de la géométrie réelle de la voie : c'est elle qui
  // décide de l'ouvrage (remblai, viaduc, tranchée, tunnel)
  const rel = railYAt(x) - GROUND_Y;
  if (rel < -1.2) return 'tunnel';        // sous le terrain naturel
  if (rel < 3.2) return 'surface';        // plateforme / tranchée à ciel ouvert
  return 'viaduc';                        // ouvrage en remblai surélevé
}

// ─── Tunnel ────────────────────────────────────────────────────────────────
function tunnelProfile(H, W) {
  // voûte en plein cintre sur piédroits
  const pts = [];
  const wallH = 2.4;
  pts.push([-W / 2, 0]);
  pts.push([-W / 2, wallH]);
  const N = 14;
  for (let i = 1; i <= N; i++) {
    const t = i / N;
    const a = Math.PI - t * Math.PI;
    pts.push([Math.cos(a) * W / 2, wallH + Math.sin(a) * (H - wallH)]);
  }
  pts.push([W / 2, wallH]);
  pts.push([W / 2, 0]);
  return pts;
}

function buildTunnelSection(x0, x1, mats) {
  const g = new THREE.Group();
  const W = GFX.tunnelWidth + 2.6;
  const H = GFX.tunnelHeight + 1.4;
  const step = 2.4;
  const prof = tunnelProfile(H, W);
  const N = Math.ceil((x1 - x0) / step);
  const pos = [], uv = [], idx = [];
  for (let i = 0; i <= N; i++) {
    const x = x0 + (x1 - x0) * (i / N);
    const y = railYAt(x), zc = railZAt(x), h = headingAt(x);
    const cos = Math.cos(h), sin = Math.sin(h);
    for (let j = 0; j < prof.length; j++) {
      const [u, v] = prof[j];
      pos.push(x - sin * u, y + v - 0.55, zc + cos * u);
      uv.push(x / 5.2, j / (prof.length - 1) * 2);
    }
  }
  const M = prof.length;
  for (let i = 0; i < N; i++) {
    for (let j = 0; j < M - 1; j++) {
      const a = i * M + j, b = a + 1, c = (i + 1) * M + j, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, tiled(mats.tunnelWall, 1, 1));
  mesh.receiveShadow = true;
  mesh.material.side = THREE.BackSide;
  g.add(mesh);

  // radier + caniveau latéral
  const floorGeo = new THREE.BoxGeometry(1, 1, 1);   // non utilisé : voir ci-dessous
  {
    const fp = [], fu = [], fi = [];
    const M2 = 6;
    const halfW = W / 2;
    const profile = [
      [-halfW, -0.56], [-halfW + 0.9, -0.56], [-halfW + 0.9, -0.36],
      [halfW - 0.9, -0.36], [halfW - 0.9, -0.56], [halfW, -0.56],
    ];
    for (let i = 0; i <= N; i++) {
      const x = x0 + (x1 - x0) * (i / N);
      const y = railYAt(x), zc = railZAt(x), h = headingAt(x);
      const cos = Math.cos(h), sin = Math.sin(h);
      for (const [u, v] of profile) {
        fp.push(x - sin * u, y + v, zc + cos * u);
        fu.push(x / 4, (u + halfW) / (2 * halfW));
      }
    }
    for (let i = 0; i < N; i++) for (let j = 0; j < profile.length - 1; j++) {
      const a = i * profile.length + j, b = a + 1, c = (i + 1) * profile.length + j, d = c + 1;
      fi.push(a, c, b, b, c, d);
    }
    const fg = new THREE.BufferGeometry();
    fg.setAttribute('position', new THREE.Float32BufferAttribute(fp, 3));
    fg.setAttribute('uv', new THREE.Float32BufferAttribute(fu, 2));
    fg.setIndex(fi);
    fg.computeVertexNormals();
    const floorMesh = new THREE.Mesh(fg, tiled(mats.concreteDark, 1, 1));
    floorMesh.receiveShadow = true;
    g.add(floorMesh);
  }
  // banquettes de câbles le long des piédroits
  {
    const cp = [], cu = [], ci = [];
    const halfW = W / 2;
    const prof = [[-halfW + 0.02, -0.34], [-halfW + 0.42, -0.34], [-halfW + 0.42, -0.18], [-halfW + 0.02, -0.18]];
    for (let i = 0; i <= N; i++) {
      const x = x0 + (x1 - x0) * (i / N);
      const y = railYAt(x), zc = railZAt(x), h = headingAt(x);
      const cos = Math.cos(h), sin = Math.sin(h);
      for (const [u, v] of prof) { cp.push(x - sin * u, y + v, zc + cos * u); cu.push(x / 3, v); }
    }
    for (let i = 0; i < N; i++) for (let j = 0; j < 3; j++) {
      const a = i * 4 + j, b = a + 1, c = (i + 1) * 4 + j, d = c + 1;
      ci.push(a, c, b, b, c, d);
    }
    const cg = new THREE.BufferGeometry();
    cg.setAttribute('position', new THREE.Float32BufferAttribute(cp, 3));
    cg.setAttribute('uv', new THREE.Float32BufferAttribute(cu, 2));
    cg.setIndex(ci);
    cg.computeVertexNormals();
    g.add(new THREE.Mesh(cg, mats.darkSteel));
  }

  // luminaires suspendus tous les 9 m
  const lampGeos = [], housingGeos = [];
  for (let x = x0 + 2; x < x1; x += GFX.tunnelLightSpacing) {
    const y = railYAt(x), zc = railZAt(x), h = headingAt(x);
    const cos = Math.cos(h), sin = Math.sin(h);
    const lg = new THREE.BoxGeometry(1.5, 0.09, 0.30);
    lg.translate(0, 0, 0);
    const mtx = new THREE.Matrix4().makeRotationY(h);
    mtx.setPosition(x, y + H - 0.72, zc);
    lg.applyMatrix4(mtx);
    lampGeos.push(lg);
    const hg = new THREE.BoxGeometry(1.62, 0.16, 0.42);
    hg.applyMatrix4(mtx.clone());
    hg.translate(0, 0.10, 0);
    housingGeos.push(hg);
    // tiges de fixation
    for (const k of [-1, 1]) {
      const rod = new THREE.BoxGeometry(0.03, 0.5, 0.03);
      rod.translate(k * 0.6, 0.3, 0);
      const m2 = new THREE.Matrix4().makeRotationY(h);
      m2.setPosition(x, y + H - 0.72, zc);
      rod.applyMatrix4(m2);
      housingGeos.push(rod);
    }
  }
  if (lampGeos.length) {
    const merged = mergeSimpleLocal(lampGeos);
    const lamps = new THREE.Mesh(merged, mats.tunnelLamp);
    g.add(lamps);
    const housings = new THREE.Mesh(mergeSimpleLocal(housingGeos), mats.darkSteel);
    g.add(housings);
  }
  // câbles le long de la voûte
  return g;
}

function mergeSimpleLocal(geos) {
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

// ─── Viaduc : tablier + piles ─────────────────────────────────────────────
function buildViaduct(x0, x1, mats) {
  const g = new THREE.Group();
  const step = 2.0;
  const W = 7.4;
  // tablier (caisson)
  const pos = [], uv = [], idx = [];
  const prof = [
    [-W / 2, -0.10], [-W / 2, -0.55], [-W / 2 + 0.6, -1.05],
    [W / 2 - 0.6, -1.05], [W / 2, -0.55], [W / 2, -0.10], [W / 2, -0.10],
  ];
  const N = Math.ceil((x1 - x0) / step);
  for (let i = 0; i <= N; i++) {
    const x = x0 + (x1 - x0) * (i / N);
    const y = railYAt(x), zc = railZAt(x), h = headingAt(x);
    const cos = Math.cos(h), sin = Math.sin(h);
    for (const [u, v] of prof) {
      pos.push(x - sin * u, y + v, zc + cos * u);
      uv.push(x / 8, (v + 1.1) / 1.1);
    }
  }
  const M = prof.length;
  for (let i = 0; i < N; i++) {
    for (let j = 0; j < M - 1; j++) {
      const a = i * M + j, b = a + 1, c = (i + 1) * M + j, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const deck = new THREE.Mesh(geo, tiled(mats.concrete, 2.4, 1));
  deck.castShadow = true;
  deck.receiveShadow = true;
  g.add(deck);

  // garde-corps métalliques
  const railGeos = [];
  for (let x = x0; x < x1; x += 2.4) {
    const y = railYAt(x), zc = railZAt(x), h = headingAt(x);
    const cos = Math.cos(h), sin = Math.sin(h);
    for (const s of [-1, 1]) {
      const u = s * (W / 2 - 0.15);
      const post = new THREE.BoxGeometry(0.08, 1.05, 0.08);
      post.translate(x - sin * u, y + 0.5, zc + cos * u);
      railGeos.push(post);
    }
  }
  const railMat = mats.steel;
  if (railGeos.length) g.add(new THREE.Mesh(mergeSimpleLocal(railGeos), railMat));
  // lisses horizontales
  const lisseGeos = [];
  [0.55, 1.0].forEach(hh => {
    const pts = [];
    for (let x = x0; x <= x1; x += 2.4) {
      const y = railYAt(x), zc = railZAt(x), h = headingAt(x);
      const cos = Math.cos(h), sin = Math.sin(h);
      for (const s of [-1, 1]) {
        const u = s * (W / 2 - 0.15);
        const b = new THREE.BoxGeometry(2.42, 0.05, 0.05);
        b.translate(x - sin * u, y + hh, zc + cos * u);
        lisseGeos.push(b);
      }
    }
  });
  if (lisseGeos.length) g.add(new THREE.Mesh(mergeSimpleLocal(lisseGeos), railMat));

  // piles tous les 28 m
  for (let x = x0 + 12; x < x1; x += 28) {
    const y = railYAt(x), zc = railZAt(x), h = headingAt(x);
    const groundY = VIADUCT_BASE;
    const height = y - 1.05 - groundY;
    if (height < 2.5) continue;
    const pier = new THREE.Mesh(new THREE.BoxGeometry(2.2, height, 1.7), tiled(mats.concrete, 1, Math.max(1, height / 3)));
    pier.position.set(x, groundY + height / 2, zc);
    pier.rotation.y = h;
    pier.castShadow = true;
    pier.receiveShadow = true;
    g.add(pier);
    const cap = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.5, 2.2), mats.concrete);
    cap.position.set(x, y - 1.3, zc);
    cap.rotation.y = h;
    g.add(cap);
  }
  return g;
}

// ─── Tête de tunnel (portail) ─────────────────────────────────────────────
function buildPortal(x, dir, mats) {
  const g = new THREE.Group();
  const y = railYAt(x), zc = railZAt(x), h = headingAt(x);
  const W = GFX.tunnelWidth + 3.4, H = GFX.tunnelHeight + 2.2;
  const openW = GFX.tunnelWidth + 2.2, openH = GFX.tunnelHeight + 1.2;
  // mur de tête en U (deux piédroits + linteau)
  const mkBox = (w, hh, d, px, py, pz, mat) => {
    const b = new THREE.Mesh(new THREE.BoxGeometry(w, hh, d), mat);
    b.position.set(px, py, pz);
    b.rotation.y = h;
    b.castShadow = true; b.receiveShadow = true;
    g.add(b);
    return b;
  };
  const thick = 2.2;
  [-1, 1].forEach(s => {
    const px = x + Math.cos(h) * dir * thick / 2;
    const pz = zc + Math.sin(h) * dir * thick / 2;
    // piédroit
    const off = (openW / 2 + 1.1) * s;
    mkBox(thick, H, 2.2, px - Math.sin(h) * off, y + H / 2 - 1.2, pz + Math.cos(h) * off, tiled(mats.concrete, 1, 2));
    // mur en aile incliné
    const wing = mkBox(6, H * 0.85, 0.5, px - Math.sin(h) * (off + 3.6) - Math.cos(h) * dir * 2.0,
      y + H * 0.42 - 1.2, pz + Math.cos(h) * (off + 3.6) - Math.sin(h) * dir * 2.0, tiled(mats.concrete, 2, 1.6));
    wing.rotation.y = h + s * 0.42;
  });
  // linteau
  mkBox(thick, 1.6, openW + 4, x + Math.cos(h) * dir * thick / 2, y + openH + 0.8, zc + Math.sin(h) * dir * thick / 2, tiled(mats.concrete, 1, 1));
  // remblai au-dessus (masse de terrain)
  const emb = new THREE.Mesh(new THREE.BoxGeometry(14, H + 6, 30), tiled(mats.mound, 3, 4));
  emb.position.set(x + Math.cos(h) * dir * 9, y + (H + 6) / 2 - 1.6, zc + Math.sin(h) * dir * 9);
  emb.rotation.y = h;
  emb.receiveShadow = true;
  g.add(emb);
  return g;
}

// ─── Sol / remblai ────────────────────────────────────────────────────────
function buildGround(mats) {
  const g = new THREE.Group();
  // ─── terrain extérieur (deux bandes, de part et d'autre du couloir) ───
  const outerW = 640;
  [-1, 1].forEach(s => {
    // maillage subdivisé : nécessaire pour l'éclairage/le brouillard et pour
    // éviter les très grands triangles (précision de rendu)
    const geo = new THREE.PlaneGeometry(X_END - X0 + 700, outerW, 96, 32);
    const pos = geo.attributes.position;
    const nx = new THREE.Vector3();
    for (let i = 0; i < pos.count; i++) {
      // ondulation douce du terrain, plate à proximité de la voie
      const px = pos.getX(i), pz = pos.getY(i);      // plan local (avant rotation)
      const edge = Math.min(1, Math.max(0, (Math.abs(pz) - 12) / 40));
      const h = 3.2 * Math.sin(px / 190) * Math.cos(pz / 120) + 1.6 * Math.sin(px / 61 + 2.1);
      pos.setZ(i, h * 0.55 * edge);
      void nx;
    }
    geo.computeVertexNormals();
    // maille fine pour un rendu de prairie crédible (pas de grandes facettes)
    const m = new THREE.Mesh(geo, tiled(mats.field, 260, 120));
    m.rotation.x = -Math.PI / 2;
    m.position.set((X0 + X_END) / 2, GROUND_Y - 0.05, s * (14 + outerW / 2));
    m.receiveShadow = true;
    g.add(m);
  });
  // ─── couloir : remblai continu (surface engazonnée lissée) ───
  g.add(buildEmbankment(mats));
  return g;
}

// ─── Remblai continu du couloir (viaduc + plein air + tranchée + couverture) ─
// Surface lissée échantillonnée tous les 4 m : plateforme engazonnée, talus,
// bandes de prairie latérales et couverture du tunnel.
function buildEmbankment(mats) {
  const g = new THREE.Group();
  const step = 4;
  const XMIN = X0 - 40, XMAX = X_END + 40;
  const APRON = 78;                       // demi-largeur de la prairie latérale
  // ruban vertical continu sous la voie : referme le volume du remblai
  // (sans lui, on voit le ciel sous le tablier et des triangles inversés)
  const buildWall = (xs, mat, tu, yTop, yBot) => {
    const pos = [], uv = [], idx = [];
    xs.forEach((x, i) => {
      const zc0 = railZAt(x);
      const yt = typeof yTop === 'function' ? yTop(x) : yTop;
      pos.push(x, yt, zc0, x, yBot, zc0);
      uv.push(x / 6 * tu, 0, x / 6 * tu, 1);
      if (i > 0) {
        const a = (i - 1) * 2, b = a + 1, c = i * 2, d = c + 1;
        idx.push(a, b, c, b, d, c);
      }
    });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, mat);
    mesh.receiveShadow = true;
    return mesh;
  };

  // tronçons homogènes (tunnel / plein air)
  const segs = [];
  let cur = null;
  for (let x = XMIN; x <= XMAX; x += step) {
    const sec = sectionAt(x);
    if (!cur || cur.sec !== sec) { cur = { sec, x0: x, x1: x }; segs.push(cur); }
    else cur.x1 = x;
  }

  // ruban entre deux lignes de points ; le carrelage de la texture est cuit
  // dans les UV (évite tout problème de clone de matériau)
  const buildBand = (xs, zA, yA, zB, yB, mat, tu = 1, tv = 1, uScale = 8) => {
    const pos = [], uv = [], idx = [];
    const Y = (y, i) => (typeof y === 'function' ? y(i) : y);
    xs.forEach((x, i) => {
      const za = zA(i), zb = zB(i);
      pos.push(x, Y(yA, i), za, x, Y(yB, i), zb);
      uv.push((x / uScale) * tu, 0, (x / uScale) * tu, tv);
      if (i > 0) {
        const a = (i - 1) * 2, b = a + 1, c = i * 2, d = c + 1;
        idx.push(a, b, c, b, d, c);
      }
    });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    // normales des triangles dégénérés (points alignés) : on force +Y
    const nrm = geo.attributes.normal;
    for (let i = 0; i < nrm.count; i++) {
      const nx = nrm.getX(i), ny = nrm.getY(i), nz = nrm.getZ(i);
      if (!isFinite(nx) || !isFinite(ny) || !isFinite(nz)) nrm.setXYZ(i, 0, 1, 0);
    }
    nrm.needsUpdate = true;
    const mesh = new THREE.Mesh(geo, mat);
    mesh.receiveShadow = true;
    return mesh;
  };

  for (const seg of segs) {
    const xs = [];
    for (let x = seg.x0 - step * 2; x <= seg.x1 + step * 2; x += step) {
      xs.push(Math.max(XMIN, Math.min(XMAX, x)));
    }
    if (seg.sec === 'tunnel') {
      // couverture : prairie continue au-dessus du tunnel
      g.add(buildBand(xs,
        (i) => railZAt(xs[i]) - APRON, GROUND_Y - 0.08,
        (i) => railZAt(xs[i]) + APRON, GROUND_Y - 0.08, mats.field, 22, 22, 1));
      continue;
    }
    // profil : top = sous la voie, talus jusqu'au terrain naturel
    const top = [], toe = [], zc = [], trench = [];
    for (const x of xs) {
      const y = railYAt(x), z0 = railZAt(x);
      const t = y - 1.55;
      const tr = t < GROUND_Y - 0.8;
      const hgt = Math.max(0.35, t - GROUND_Y);
      top.push(t); zc.push(z0); trench.push(tr);
      toe.push(tr ? 4.85 : 4.6 + Math.max(1.2, hgt * 1.5));
    }
    const isTrench = trench.filter(Boolean).length > trench.length / 2;
    // tablier de viaduc : dalle + poutres sous la voie (au-dessus des piles)
    if (!isTrench) {
      // dessous de dalle (à top + 0.22)
      g.add(buildBand(xs,
        (i) => zc[i] - 3.5, (i) => top[i] + 0.22,
        (i) => zc[i] + 3.5, (i) => top[i] + 0.22, mats.concrete, 8, 3, 8));
      // rives de dalle
      [-1, 1].forEach(sgn => {
        g.add(buildBand(xs,
          (i) => zc[i] + sgn * 3.5, (i) => top[i] + 0.22,
          (i) => zc[i] + sgn * 3.5, (i) => top[i] - 0.55, mats.concreteDark, 8, 1, 8));
        // prairie sous l'ouvrage (évite de voir le ciel sous le tablier)
      g.add(buildBand(xs,
        (i) => zc[i] - 4.6, GROUND_Y - 0.06,
        (i) => zc[i] + 4.6, GROUND_Y - 0.06, mats.field, 6, 6, 2));
      // nervures sous la dalle
        g.add(buildBand(xs,
          (i) => zc[i] + sgn * 1.9, (i) => top[i] + 0.22,
          (i) => zc[i] + sgn * 1.9, (i) => top[i] - 0.75, mats.concrete, 8, 1, 8));
      });
    }
    // plateforme (couronnement)
    g.add(buildBand(xs,
      (i) => zc[i] - 4.6, (i) => top[i],
      (i) => zc[i] + 4.6, (i) => top[i],
      isTrench ? mats.field : mats.mound, 6, 2, 8));
    // talus / parois de tranchée
    const wallMat = (isTrench ? tiled(mats.concrete, 10, 2) : tiled(mats.mound, 12, 4));
    wallMat.side = THREE.DoubleSide;
    [-1, 1].forEach(sgn => {
      g.add(buildBand(xs,
        (i) => zc[i] + sgn * 4.6, (i) => top[i],
        (i) => zc[i] + sgn * toe[i], GROUND_Y, wallMat, 12));
      // bandes de prairie jusqu'au terrain extérieur (deux largeurs, pour
      // éviter les triangles kilométriques)
      g.add(buildBand(xs,
        (i) => zc[i] + sgn * toe[i], GROUND_Y - 0.08,
        (i) => zc[i] + sgn * (toe[i] + 18), GROUND_Y - 0.08, mats.field, 4, 6, 4));
      g.add(buildBand(xs,
        (i) => zc[i] + sgn * (toe[i] + 18), GROUND_Y - 0.08,
        (i) => zc[i] + sgn * (toe[i] + 52), GROUND_Y - 0.08, mats.field, 12, 12, 2));
    });
  }
  return g;
}

// ─── Végétation (instanciée) ──────────────────────────────────────────────
function buildVegetation(mats) {
  const g = new THREE.Group();
  const rand = mulberry32(2024);
  const trunkGeo = new THREE.CylinderGeometry(0.16, 0.24, 3.2, 6);
  const leafGeo = new THREE.SphereGeometry(1.5, 7, 5);
  const trunkMat = mats.bark;
  const leafMat = mats.leaves;
  const count = 260;
  const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, count);
  const leaves = new THREE.InstancedMesh(leafGeo, leafMat, count);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const s = new THREE.Vector3();
  const p = new THREE.Vector3();
  let n = 0;
  for (let i = 0; i < count * 3 && n < count; i++) {
    const x = X0 + rand() * (X_END - X0);
    const sec = sectionAt(x);
    if (sec === 'tunnel') continue;
    // pas de végétation dans l'emprise des stations
    let nearStation = false;
    for (const sx of STATION_X) if (Math.abs(x - sx) < STATION_HALF + 22) nearStation = true;
    if (nearStation) continue;
    const z = (rand() > 0.5 ? 1 : -1) * (14 + rand() * 55);
    const y = GROUND_Y;
    const sc = 0.7 + rand() * 1.1;
    p.set(x, y + 1.6 * sc, railZAt(x) + z);
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rand() * 6.28);
    s.set(sc, sc * (0.9 + rand() * 0.4), sc);
    m.compose(p, q, s);
    trunks.setMatrixAt(n, m);
    p.set(x, y + (3.2 + 1.1) * sc, railZAt(x) + z);
    s.set(sc * (1 + rand() * 0.3), sc * (1 + rand() * 0.4), sc * (1 + rand() * 0.3));
    m.compose(p, q, s);
    leaves.setMatrixAt(n, m);
    n++;
  }
  trunks.count = n; leaves.count = n;
  trunks.castShadow = true; leaves.castShadow = true;
  g.add(trunks, leaves);
  return g;
}

// ─── Bâtiments lointains (silhouettes) ────────────────────────────────────
function buildSkyline(mats) {
  const g = new THREE.Group();
  const rand = mulberry32(7);
  for (let i = 0; i < 64; i++) {
    const x = X0 - 200 + rand() * (X_END - X0 + 400);
    const z = (rand() > 0.5 ? 1 : -1) * (86 + rand() * 210);
    const w = 14 + rand() * 30, d = 14 + rand() * 26, h = 9 + rand() * 30;
    const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), rand() > 0.55 ? mats.building : mats.building2);
    b.position.set(x, GROUND_Y + h / 2, z);
    // la façade est texturée : on ajuste la répétition à la taille du bâtiment
    const uv = b.geometry.attributes.uv;
    for (let k = 0; k < uv.count; k++) {
      uv.setXY(k, uv.getX(k) * Math.max(1, Math.round(w / 16)), uv.getY(k) * Math.max(1, Math.round(h / 16)));
    }
    g.add(b);
    const r = new THREE.Mesh(new THREE.BoxGeometry(w + 0.5, 0.7, d + 0.5), mats.roof);
    r.position.set(x, GROUND_Y + h + 0.3, z);
    g.add(r);
  }
  return g;
}

// ─── Particules de poussière soulevée par le passage des rames ────────────
function buildDust() {
  const N = 220;
  const geo = new THREE.BufferGeometry();
  const pos = new Float32Array(N * 3);
  const seed = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    pos[i * 3] = X0 + Math.random() * (X_END - X0);
    pos[i * 3 + 1] = Math.random() * 3.2 + 0.2;
    pos[i * 3 + 2] = (Math.random() - 0.5) * 6;
    seed[i] = Math.random();
  }
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('seed', new THREE.BufferAttribute(seed, 1));
  const mat = new THREE.PointsMaterial({
    color: 0xdcd6c4, size: 0.5, sizeAttenuation: true,
    transparent: true, opacity: 0.22, depthWrite: false,
  });
  const pts = new THREE.Points(geo, mat);
  pts.frustumCulled = false;
  pts.userData.dust = { t: 0 };
  return pts;
}

// ─── Matériaux du monde ───────────────────────────────────────────────────
export function worldMaterials() {
  const M = {
    tunnelWall: new THREE.MeshStandardMaterial({ map: concreteTex(0x6d6d67, 512, true), roughness: 0.92, metalness: 0.03, side: THREE.DoubleSide }),
    tunnelLamp: new THREE.MeshStandardMaterial({ color: 0xfff6e2, emissive: 0xfff0cf, emissiveIntensity: 2.2, roughness: 0.4 }),
    concrete: new THREE.MeshStandardMaterial({ map: concreteTex(0x8a8a84, 512, false), roughness: 0.88, metalness: 0.03 }),
    concreteDark: new THREE.MeshStandardMaterial({ map: concreteTex(0x565652, 512, false), roughness: 0.9, metalness: 0.03 }),
    darkSteel: new THREE.MeshStandardMaterial({ color: 0x30343a, roughness: 0.5, metalness: 0.6 }),
    steel: new THREE.MeshStandardMaterial({ map: brushedSteelTex(), color: 0xa8acac, roughness: 0.35, metalness: 0.85 }),
    ground: new THREE.MeshStandardMaterial({ map: groundTex(), roughness: 0.95, metalness: 0.0 }),
    field: new THREE.MeshStandardMaterial({ map: grassTex(), roughness: 0.95, metalness: 0.0, color: 0xcfd4c4 }),
    gravel: new THREE.MeshStandardMaterial({ map: gravelTex(), roughness: 0.95 }),
    bark: new THREE.MeshStandardMaterial({ color: 0x4a3d2f, roughness: 0.95 }),
    leaves: new THREE.MeshStandardMaterial({ color: 0x36582e, roughness: 0.92 }),
    mound: new THREE.MeshStandardMaterial({ map: grassTex(), roughness: 0.95 }),
    road: new THREE.MeshStandardMaterial({ map: groundTex(), roughness: 0.92 }),
    building: new THREE.MeshStandardMaterial({ map: facadeTex(0), roughness: 0.86, metalness: 0.04 }),
    building2: new THREE.MeshStandardMaterial({ map: facadeTex(2), roughness: 0.86, metalness: 0.04 }),
    roof: new THREE.MeshStandardMaterial({ color: 0x6f7378, roughness: 0.9 }),
  };
  // les surfaces du couloir sont visibles des deux côtés
  ['field', 'mound', 'concrete', 'concreteDark', 'gravel'].forEach(k => { if (M[k]) M[k].side = THREE.DoubleSide; });
  return M;
}

// ─── Lumières ─────────────────────────────────────────────────────────────
export function buildLighting(scene) {
  const hemi = new THREE.HemisphereLight(0xcfe2f2, 0x3c3a35, 0.55);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xfff2dc, 2.0);
  sun.position.set(-120, 160, 90);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  const d = 90;
  sun.shadow.camera.left = -d; sun.shadow.camera.right = d;
  sun.shadow.camera.top = d; sun.shadow.camera.bottom = -d;
  sun.shadow.camera.near = 1; sun.shadow.camera.far = 500;
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.025;
  scene.add(sun);
  const fill = new THREE.DirectionalLight(0xbfd4e6, 0.5);
  fill.position.set(80, 60, -70);
  scene.add(fill);
  return { hemi, sun, fill };
}

// ─── Construction complète du monde ───────────────────────────────────────
export function buildWorld(scene) {
  const mats = worldMaterials();
  const world = new THREE.Group();
  scene.add(world);

  scene.background = skyEquirect();
  scene.environment = skyEquirect();
  scene.fog = new THREE.Fog(0xb4c4d2, 120, 700);

  // découpage en tronçons homogènes
  let x = X0;
  const step = 6;
  let cur = sectionAt(X0 + 1);
  let start = X0;
  const sections = [];
  for (let xx = X0; xx <= X_END; xx += step) {
    const s = sectionAt(xx);
    if (s !== cur) {
      sections.push({ type: cur, x0: start, x1: xx });
      cur = s; start = xx;
    }
  }
  sections.push({ type: cur, x0: start, x1: X_END });

  for (const s of sections) {
    if (s.x1 - s.x0 < 4) continue;
    if (s.type === 'tunnel') {
      world.add(buildTunnelSection(s.x0, s.x1, mats));
      // tête de tunnel aux extrémités (portail béton + remblai)
      if (s.x0 > X0 + 1) world.add(buildPortal(s.x0, -1, mats));
      if (s.x1 < X_END - 1) world.add(buildPortal(s.x1, 1, mats));
    } else if (s.type === 'viaduc') world.add(buildViaduct(s.x0, s.x1, mats));
  }
  world.add(buildGround(mats));
  world.add(buildVegetation(mats));
  world.add(buildSkyline(mats));
  world.add(buildDust());
  // lignes aériennes / candélabres sur les sections de surface
  // fusion des géométries statiques par matériau (gain considérable de draw calls)
  world.updateMatrixWorld(true);
  mergeStatic(world);
  world.userData.materials = mats;
  world.userData.sections = sections;
  return { world, mats, sections };
}

export { mergeSimpleLocal };
