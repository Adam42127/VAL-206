// ─────────────────────────────────────────────────────────────────────────────
//  textures.js — génération procédurale des textures (canvas 2D)
//  Aucune dépendance externe : tout est dessiné au chargement.
// ─────────────────────────────────────────────────────────────────────────────
import * as THREE from '../vendor/three.module.js';
import { VAL206, LINE } from './config.js';
import { makeCanvas, canvasTexture, addNoise, mulberry32 } from './lib.js';

const cache = new Map();
function memo(key, fn) {
  if (!cache.has(key)) cache.set(key, fn());
  return cache.get(key);
}

// ─── Peinture de caisse (blanc cassé, très légèrement grainé) ─────────────────
export function paintTex(hex, size = 128, noise = 5, seed = 7) {
  return memo(`paint-${hex}-${size}-${noise}`, () => {
    const c = makeCanvas(size, size);
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#' + hex.toString(16).padStart(6, '0');
    ctx.fillRect(0, 0, size, size);
    addNoise(ctx, size, size, noise, seed);
    return canvasTexture(c, { repeat: [1, 1] });
  });
}

// ─── Inox brossé (portes, habillages intérieurs) ─────────────────────────────
export function brushedSteelTex(size = 256) {
  return memo('brushed', () => {
    const c = makeCanvas(size, size);
    const ctx = c.getContext('2d');
    const g = ctx.createLinearGradient(0, 0, 0, size);
    g.addColorStop(0, '#b9bdbd'); g.addColorStop(0.5, '#a4a8a8'); g.addColorStop(1, '#b2b6b6');
    ctx.fillStyle = g; ctx.fillRect(0, 0, size, size);
    const rand = mulberry32(11);
    for (let i = 0; i < 2200; i++) {
      const y = rand() * size;
      ctx.strokeStyle = `rgba(255,255,255,${rand() * 0.06})`;
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(size, y); ctx.stroke();
      ctx.strokeStyle = `rgba(0,0,0,${rand() * 0.05})`;
      ctx.beginPath(); ctx.moveTo(0, y + 0.6); ctx.lineTo(size, y + 0.6); ctx.stroke();
    }
    return canvasTexture(c, { repeat: [2, 2] });
  });
}

// ─── Sol intérieur du VAL 206 : lino gris moucheté, brillant d'usage ─────────
export function trainFloorTex() {
  return memo('trainfloor', () => {
    const S = 512;
    const c = makeCanvas(S, S);
    const ctx = c.getContext('2d');
    // lino gris-bleu du VAL 206, semis de granulats fins
    ctx.fillStyle = '#6d737a'; ctx.fillRect(0, 0, S, S);
    const rand = mulberry32(3);
    for (let i = 0; i < 14000; i++) {
      const x = rand() * S, y = rand() * S, r = rand() * 1.3 + 0.2;
      const v = 88 + rand() * 62;
      ctx.fillStyle = `rgba(${v},${v + 3},${v + 6},${0.35 + rand() * 0.4})`;
      ctx.beginPath(); ctx.arc(x, y, r, 0, 6.283); ctx.fill();
    }
    // lés du lino (joints longitudinaux)
    ctx.strokeStyle = 'rgba(32,36,40,0.45)'; ctx.lineWidth = 2;
    for (let i = 0; i <= 2; i++) { ctx.beginPath(); ctx.moveTo(i * S / 2, 0); ctx.lineTo(i * S / 2, S); ctx.stroke(); }
    // bande podotactile continue au centre de la coursive
    ctx.fillStyle = 'rgba(150,158,164,0.35)';
    ctx.fillRect(S * 0.44, 0, S * 0.12, S);
    // taches d'usure
    for (let i = 0; i < 20; i++) {
      const x = rand() * S, y = rand() * S, r = 20 + rand() * 70;
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, 'rgba(255,255,255,0.05)'); g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r, 0, 6.283); ctx.fill();
    }
    return canvasTexture(c, { repeat: [1, 1] });
  });
}

// ─── Tissu des banquettes (bleu-vert VAL 206) ────────────────────────────────
export function seatFabricTex(color = 0x6f9a9b) {
  return memo(`seat-${color}`, () => {
    const S = 256;
    const c = makeCanvas(S, S);
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#' + color.toString(16).padStart(6, '0');
    ctx.fillRect(0, 0, S, S);
    const rand = mulberry32(21);
    // weave
    for (let y = 0; y < S; y += 3) {
      for (let x = 0; x < S; x += 3) {
        const v = (Math.random() - 0.5) * 22;
        ctx.fillStyle = `rgba(${v > 0 ? 255 : 0},${v > 0 ? 255 : 0},${v > 0 ? 255 : 0},${Math.abs(v) / 260})`;
        ctx.fillRect(x, y, 2, 2);
      }
    }
    // petites mouchetures du tissu
    for (let i = 0; i < 1200; i++) {
      ctx.fillStyle = `rgba(240,245,240,${0.05 + rand() * 0.08})`;
      ctx.fillRect(rand() * S, rand() * S, 1.5, 1.5);
    }
    return canvasTexture(c, { repeat: [3, 3] });
  });
}

// ─── Béton de tunnel / viaduc ───────────────────────────────────────────────
export function concreteTex(tone = 0x6b6b68, size = 512, streaks = true) {
  return memo(`concrete-${tone}-${streaks}`, () => {
    const S = size;
    const c = makeCanvas(S, S);
    const ctx = c.getContext('2d');
    const base = new THREE.Color(tone);
    ctx.fillStyle = `rgb(${base.r * 255 | 0},${base.g * 255 | 0},${base.b * 255 | 0})`;
    ctx.fillRect(0, 0, S, S);
    const rand = mulberry32(9);
    for (let i = 0; i < 2600; i++) {
      const a = rand() * 0.09;
      ctx.fillStyle = rand() > 0.5 ? `rgba(255,255,255,${a})` : `rgba(0,0,0,${a})`;
      const x = rand() * S, y = rand() * S, w = 2 + rand() * 22, h = 1 + rand() * 3;
      ctx.fillRect(x, y, w, h);
    }
    // reprises de coffrage
    ctx.strokeStyle = 'rgba(0,0,0,0.16)'; ctx.lineWidth = 2;
    for (let i = 1; i < 4; i++) {
      ctx.beginPath(); ctx.moveTo(i * S / 4, 0); ctx.lineTo(i * S / 4, S); ctx.stroke();
    }
    ctx.beginPath(); ctx.moveTo(0, S / 2); ctx.lineTo(S, S / 2); ctx.stroke();
    // traces de ruissellement (suie)
    if (streaks) {
      for (let i = 0; i < 60; i++) {
        const x = rand() * S;
        const g = ctx.createLinearGradient(x, 0, x, S);
        g.addColorStop(0, 'rgba(0,0,0,0.16)'); g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = g;
        ctx.fillRect(x, 0, 2 + rand() * 9, S * (0.3 + rand() * 0.7));
      }
    }
    addNoise(ctx, S, S, 10, 5);
    return canvasTexture(c, { repeat: [1, 1] });
  });
}

// ─── Piste de roulement béton (surface de roulement des pneus) ───────────────
export function runningSurfaceTex() {
  return memo('runsurf', () => {
    const S = 256;
    const c = makeCanvas(S, S);
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#8e908c'; ctx.fillRect(0, 0, S, S);
    const rand = mulberry32(33);
    for (let i = 0; i < 4000; i++) {
      const v = 120 + rand() * 90;
      ctx.fillStyle = `rgba(${v},${v},${v - 4},${0.05 + rand() * 0.22})`;
      ctx.fillRect(rand() * S, rand() * S, 1 + rand() * 3, 1 + rand() * 3);
    }
    // traces de pneus
    for (let i = 0; i < 2; i++) {
      const g = ctx.createLinearGradient(0, 0, S, 0);
      g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(0.3 + i * 0.28, 'rgba(30,30,30,0.25)');
      g.addColorStop(0.7 - i * 0.28, 'rgba(30,30,30,0.25)'); g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g; ctx.fillRect(0, 40 + i * 30, S, 26);
    }
    addNoise(ctx, S, S, 8, 55);
    return canvasTexture(c, { repeat: [1, 1] });
  });
}

// ─── Quai : carrelage beige/gris + bande d'éveil + bordure ───────────────────
export function platformFloorTex(variant = 'beige') {
  return memo(`platform-${variant}`, () => {
    const S = 512;
    const c = makeCanvas(S, S);
    const ctx = c.getContext('2d');
    const pal = variant === 'beige'
      ? ['#cdbfa8', '#c7b9a1', '#d3c6b0', '#c3b49c']
      : variant === 'grey' ? ['#9d9e9a', '#97989a', '#a6a7a3', '#929390']
      : ['#b6b0a6', '#ada79d', '#b9b2a4', '#a8a29a'];
    const n = 4, t = S / n;
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      ctx.fillStyle = pal[(i * 3 + j) % pal.length];
      ctx.fillRect(i * t, j * t, t, t);
      // veinage discret
      ctx.fillStyle = 'rgba(255,255,255,0.05)';
      ctx.fillRect(i * t + 2, j * t + 2, t - 4, 2);
    }
    ctx.strokeStyle = 'rgba(70,72,74,0.45)'; ctx.lineWidth = 2;
    for (let i = 0; i <= n; i++) {
      ctx.beginPath(); ctx.moveTo(i * t, 0); ctx.lineTo(i * t, S); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, i * t); ctx.lineTo(S, i * t); ctx.stroke();
    }
    addNoise(ctx, S, S, 7, 88);
    return canvasTexture(c, { repeat: [1, 1] });
  });
}

// ─── Bande d'éveil podotactile (bord de quai) ────────────────────────────────
export function tactileTex() {
  return memo('tactile', () => {
    const S = 128;
    const c = makeCanvas(S, S);
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#b9b3a3'; ctx.fillRect(0, 0, S, S);
    for (let y = 8; y < S; y += 16) for (let x = 8; x < S; x += 16) {
      const g = ctx.createRadialGradient(x - 2, y - 2, 1, x, y, 6);
      g.addColorStop(0, '#e6e2d6'); g.addColorStop(1, '#a7a191');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, 5, 0, 6.283); ctx.fill();
    }
    return canvasTexture(c, { repeat: [1, 1] });
  });
}

// ─── Mosaïque des stations aériennes (Triolo : orange / blanc) ───────────────
export function mosaicTex(style = 'orange') {
  return memo(`mosaic-${style}`, () => {
    const S = 512;
    const c = makeCanvas(S, S);
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#d9d5cc'; ctx.fillRect(0, 0, S, S);
    const rand = mulberry32(17);
    const cols = style === 'orange' ? ['#c05a1c', '#b4531a', '#e8a13a', '#e9e6dc', '#efece3']
      : style === 'yellow' ? ['#d8b43a', '#cfae35', '#f0ead8', '#f5f1e6']
      : style === 'green' ? ['#4f7a52', '#456e49', '#cfe0c8', '#e7efe2']
      : style === 'white' ? ['#e9e7e0', '#dedcd4', '#f4f2ec'] : ['#8b8f92', '#82868a', '#9aa0a2'];
    const t = 32;
    for (let i = 0; i < S / t; i++) for (let j = 0; j < S / t; j++) {
      // bandes verticales de couleur, comme à Triolo
      const band = (style === 'orange' || style === 'green')
        ? ((i % 7 === 2 || i % 7 === 3) ? 1 : (rand() > 0.72 ? 0 : 3))
        : (rand() > 0.5 ? 0 : 1);
      ctx.fillStyle = cols[Math.min(cols.length - 1, band)];
      ctx.fillRect(i * t + 1, j * t + 1, t - 2, t - 2);
    }
    addNoise(ctx, S, S, 6, 99);
    return canvasTexture(c, { repeat: [1, 1] });
  });
}

// ─── Panneau mural « métro » (carrelage métro blanc, joints verticaux) ───────
export function stationWallTex(style = 'white') {
  return memo(`wall-${style}`, () => {
    const S = 512;
    const c = makeCanvas(S, S);
    const ctx = c.getContext('2d');
    if (style === 'white') {
      ctx.fillStyle = '#e6e5e0'; ctx.fillRect(0, 0, S, S);
      // grands panneaux métalliques verticaux
      for (let i = 0; i < 4; i++) {
        const g = ctx.createLinearGradient(i * S / 4, 0, (i + 1) * S / 4, 0);
        g.addColorStop(0, 'rgba(255,255,255,0.35)'); g.addColorStop(0.5, 'rgba(240,240,238,0.1)');
        g.addColorStop(1, 'rgba(150,152,150,0.25)');
        ctx.fillStyle = g; ctx.fillRect(i * S / 4, 0, S / 4, S);
        ctx.fillStyle = 'rgba(90,92,92,0.35)'; ctx.fillRect(i * S / 4, 0, 2, S);
      }
      ctx.fillStyle = 'rgba(90,92,92,0.25)'; ctx.fillRect(0, S * 0.55, S, 2);
    } else if (style === 'green') {
      ctx.fillStyle = '#cfd7cd'; ctx.fillRect(0, 0, S, S);
      for (let i = 0; i < 8; i++) {
        ctx.fillStyle = i % 2 ? 'rgba(255,255,255,0.25)' : 'rgba(0,0,0,0.04)';
        ctx.fillRect(i * S / 8, 0, S / 8, S);
      }
    } else {
      ctx.fillStyle = '#6f7477'; ctx.fillRect(0, 0, S, S);
      for (let i = 0; i < 6; i++) {
        ctx.fillStyle = 'rgba(255,255,255,0.05)';
        ctx.fillRect(i * S / 6, 0, S / 12, S);
      }
    }
    addNoise(ctx, S, S, 5, 123);
    return canvasTexture(c, { repeat: [1, 1] });
  });
}

// ─── Plafond de tunnel / station (tôle perforée) ─────────────────────────────
export function ceilingTex(dark = true) {
  return memo(`ceiling-${dark}`, () => {
    const S = 256;
    const c = makeCanvas(S, S);
    const ctx = c.getContext('2d');
    ctx.fillStyle = dark ? '#4a4c4d' : '#c9cbca'; ctx.fillRect(0, 0, S, S);
    for (let y = 6; y < S; y += 12) for (let x = 6; x < S; x += 12) {
      ctx.fillStyle = dark ? 'rgba(0,0,0,0.35)' : 'rgba(90,92,92,0.25)';
      ctx.beginPath(); ctx.arc(x, y, 2, 0, 6.283); ctx.fill();
    }
    ctx.strokeStyle = dark ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.12)';
    ctx.lineWidth = 2;
    for (let i = 0; i <= 2; i++) {
      ctx.beginPath(); ctx.moveTo(i * S / 2, 0); ctx.lineTo(i * S / 2, S); ctx.stroke();
    }
    return canvasTexture(c, { repeat: [1, 1] });
  });
}

// ─── Ballast / gravier pour les sections extérieures ────────────────────────
export function gravelTex() {
  return memo('gravel', () => {
    const S = 256;
    const c = makeCanvas(S, S);
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#6b6a63'; ctx.fillRect(0, 0, S, S);
    const rand = mulberry32(77);
    for (let i = 0; i < 5000; i++) {
      const v = 70 + rand() * 90;
      ctx.fillStyle = `rgb(${v},${v - 2},${v - 8})`;
      ctx.beginPath(); ctx.ellipse(rand() * S, rand() * S, 1 + rand() * 2.6, 1 + rand() * 2, rand() * 3, 0, 6.283); ctx.fill();
    }
    return canvasTexture(c, { repeat: [4, 4] });
  });
}

// ─── Feuillage / herbe pour les abords ─────────────────────────────────────
export function grassTex() {
  return memo('grass', () => {
    const S = 256;
    const c = makeCanvas(S, S);
    const ctx = c.getContext('2d');
    // pré : dégradé + touffes variées + zones plus sèches
    const g0 = ctx.createLinearGradient(0, 0, S, S);
    g0.addColorStop(0, '#5d7a44'); g0.addColorStop(0.5, '#4f6d3c'); g0.addColorStop(1, '#57743f');
    ctx.fillStyle = g0; ctx.fillRect(0, 0, S, S);
    const rand = mulberry32(41);
    // plaques d'herbe plus claire / plus sombre
    for (let i = 0; i < 26; i++) {
      const x = rand() * S, y = rand() * S, r = 18 + rand() * 46;
      ctx.fillStyle = rand() > 0.5 ? 'rgba(120,140,88,0.18)' : 'rgba(60,84,46,0.22)';
      ctx.beginPath(); ctx.ellipse(x, y, r, r * (0.5 + rand() * 0.6), rand() * 3.14, 0, 6.283); ctx.fill();
    }
    // brins
    for (let i = 0; i < 9000; i++) {
      const v = rand();
      const g = 96 + v * 74, r = 62 + v * 58, b = 44 + v * 40;
      ctx.strokeStyle = `rgba(${r},${g},${b},0.55)`;
      const x = rand() * S, y = rand() * S;
      ctx.lineWidth = 0.8 + rand() * 0.7;
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + (rand() - 0.5) * 3.4, y - 2 - rand() * 4.5); ctx.stroke();
    }
    // petites fleurs / pissenlits disséminés
    for (let i = 0; i < 90; i++) {
      ctx.fillStyle = rand() > 0.5 ? 'rgba(226,214,120,0.5)' : 'rgba(232,238,224,0.35)';
      ctx.beginPath(); ctx.arc(rand() * S, rand() * S, 0.9 + rand() * 0.9, 0, 6.283); ctx.fill();
    }
    return canvasTexture(c, { repeat: [6, 6] });
  });
}

// ─── Façade de bâtiment (bandeaux vitrés, style ZAC / campus) ──────────────
export function facadeTex(tone = 0) {
  return memo(`facade-${tone}`, () => {
    const W = 512, H = 512;
    const c = makeCanvas(W, H);
    const ctx = c.getContext('2d');
    const base = ['#c9c4b8', '#b8b6ae', '#a9aeb2', '#cfc8bb'][tone % 4];
    ctx.fillStyle = base; ctx.fillRect(0, 0, W, H);
    const rand = mulberry32(91 + tone);
    for (let fy = 0; fy < 16; fy++) {
      const y = fy * 32;
      // bandeau vitré
      ctx.fillStyle = 'rgba(58,74,84,0.55)';
      ctx.fillRect(0, y + 6, W, 19);
      for (let fx = 0; fx < 16; fx++) {
        const v = rand();
        ctx.fillStyle = v > 0.82 ? 'rgba(214,222,226,0.42)'
          : v > 0.55 ? 'rgba(96,116,126,0.5)' : 'rgba(58,72,82,0.55)';
        ctx.fillRect(fx * 32 + 2, y + 7, 28, 17);
      }
      ctx.fillStyle = 'rgba(255,255,255,0.16)';
      ctx.fillRect(0, y + 25, W, 2);
      // séparations verticales des travées
      ctx.fillStyle = 'rgba(120,120,116,0.18)';
      for (let fx = 0; fx < 16; fx++) ctx.fillRect(fx * 32, y + 5, 1.4, 21);
    }
    addNoise(ctx, W, H, 5, 46);
    return canvasTexture(c, { repeat: [1, 1] });
  });
}

// ─── Panneau de quai : nom de station (style Transpole/Ilévia) ──────────────
export function stationSignTex(name, subtitle, lineNum = '1') {
  return memo(`sign-${name}-${subtitle}`, () => {
    const W = 1024, H = 256;
    const c = makeCanvas(W, H);
    const ctx = c.getContext('2d');
    // fond brun/noir du panneau
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#3a3330'); g.addColorStop(0.5, '#2c2624'); g.addColorStop(1, '#221d1b');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = 'rgba(220,215,205,0.55)'; ctx.lineWidth = 6;
    ctx.strokeRect(8, 8, W - 16, H - 16);
    // pastille de ligne
    ctx.fillStyle = '#f0c419';
    ctx.fillRect(30, 34, 74, 74);
    ctx.fillStyle = '#1d1a18';
    ctx.font = 'bold 56px Helvetica, Arial, sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(lineNum, 67, 73);
    // nom
    ctx.fillStyle = '#f4f1ea';
    ctx.textAlign = 'left';
    ctx.font = 'bold 84px Helvetica, Arial, sans-serif';
    let s = 84;
    while (ctx.measureText(name).width > W - 160 && s > 30) { s -= 2; ctx.font = `bold ${s}px Helvetica, Arial, sans-serif`; }
    ctx.fillText(name, 130, 92);
    if (subtitle) {
      ctx.fillStyle = '#cfc9bf';
      ctx.font = '38px Helvetica, Arial, sans-serif';
      ctx.fillText(subtitle, 132, 172);
    }
    ctx.fillStyle = '#f0c419';
    ctx.fillRect(130, 138, 84, 5);
    return canvasTexture(c, { anisotropy: 8 });
  });
}

// ─── Afficheur « prochain passage » (LED) ──────────────────────────────────
export function ledBoardTex(lines = ['PROCHAIN PASSAGE', '1 mn 30']) {
  const W = 512, H = 256;
  const c = makeCanvas(W, H);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#07090b'; ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = '#1b1f22'; ctx.lineWidth = 8; ctx.strokeRect(4, 4, W - 8, H - 8);
  ctx.fillStyle = '#f0c419';
  ctx.fillRect(24, 22, 32, 32);
  ctx.fillStyle = '#07090b';
  ctx.font = 'bold 24px Helvetica, Arial'; ctx.textAlign = 'center';
  ctx.fillText('1', 40, 47);
  ctx.textAlign = 'left';
  ctx.fillStyle = '#ffd94a';
  ctx.font = 'bold 34px "Courier New", monospace';
  ctx.fillText(lines[0], 70, 52);
  ctx.fillStyle = '#eaeaea';
  ctx.font = 'bold 64px "Courier New", monospace';
  ctx.fillText(lines[1] || '', 40, 140);
  ctx.fillStyle = '#8d9499';
  ctx.font = '22px "Courier New", monospace';
  ctx.fillText(lines[2] || 'Villeneuve d’Ascq Hôtel de Ville', 40, 196);
  return canvasTexture(c);
}

// ─── Bandeau large (8:1) : messages de la ligne de contrôle ───────────────
export function bannerTex(title, sub = '', color = '#ffd94a') {
  const W = 1024, H = 128;
  const c = makeCanvas(W, H);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#0a0c0e'; ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = '#20252a'; ctx.lineWidth = 6; ctx.strokeRect(3, 3, W - 6, H - 6);
  // pastille de ligne
  ctx.fillStyle = '#f0c419'; ctx.fillRect(22, 40, 48, 48);
  ctx.fillStyle = '#0a0c0e'; ctx.font = 'bold 34px Helvetica, Arial'; ctx.textAlign = 'center';
  ctx.fillText('1', 46, 76);
  ctx.textAlign = 'left';
  ctx.fillStyle = color;
  ctx.font = 'bold 44px Helvetica, Arial';
  ctx.fillText(title, 88, 66);
  if (sub) {
    ctx.fillStyle = '#9aa2a8';
    ctx.font = '24px Helvetica, Arial';
    ctx.fillText(sub, 88, 102);
  }
  return canvasTexture(c);
}

// ─── Plan de ligne (schéma) ────────────────────────────────────────────────
export function lineMapTex() {
  return memo('linemap', () => {
    const W = 1024, H = 512;
    const c = makeCanvas(W, H);
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#f4f2ec'; ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = '#2a2a2a'; ctx.lineWidth = 10;
    ctx.strokeRect(5, 5, W - 10, H - 10);
    // la ligne 1 : trait horizontal jaune
    ctx.strokeStyle = '#f0c419'; ctx.lineWidth = 14;
    ctx.beginPath(); ctx.moveTo(90, 290); ctx.lineTo(W - 90, 290); ctx.stroke();
    const names = ['4 Cantons', 'Cité Scientifique', 'Triolo', 'Hôtel de Ville', 'CHU'];
    names.forEach((n, i) => {
      const x = 90 + i * (W - 180) / (names.length - 1);
      ctx.beginPath(); ctx.arc(x, 290, 16, 0, 6.283);
      ctx.fillStyle = '#fff'; ctx.fill(); ctx.strokeStyle = '#2a2a2a'; ctx.lineWidth = 6; ctx.stroke();
      ctx.save(); ctx.translate(x, 290); ctx.rotate(-Math.PI / 4);
      ctx.fillStyle = '#2a2a2a'; ctx.font = 'bold 26px Helvetica, Arial'; ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
      ctx.fillText(n, -22, 0); ctx.restore();
    });
    ctx.fillStyle = '#2a2a2a'; ctx.font = 'bold 38px Helvetica, Arial'; ctx.textAlign = 'left';
    ctx.fillText('Ligne 1', 60, 70);
    ctx.fillStyle = '#666'; ctx.font = '24px Helvetica, Arial';
    ctx.fillText('métro automatique VAL 206', 60, 110);
    return canvasTexture(c);
  });
}

// ─── Affiche publicitaire / info (panneaux de quai) ─────────────────────────
export function posterTex(seed = 1) {
  return memo(`poster-${seed}`, () => {
    const W = 512, H = 768;
    const c = makeCanvas(W, H);
    const ctx = c.getContext('2d');
    const palettes = [
      ['#1d3a5f', '#2f6f9e', '#f2c14e'],
      ['#7a1f2b', '#c0392b', '#f5e6c8'],
      ['#14452f', '#2e8b57', '#e9f0d8'],
      ['#3b2d4a', '#6b4f8a', '#f0e6d2'],
    ];
    const p = palettes[seed % palettes.length];
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, p[0]); g.addColorStop(1, p[1]);
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    // formes graphiques
    const rand = mulberry32(seed * 31 + 5);
    for (let i = 0; i < 7; i++) {
      ctx.fillStyle = p[2]; ctx.globalAlpha = 0.12 + rand() * 0.2;
      ctx.beginPath(); ctx.arc(rand() * W, rand() * H * 0.8, 40 + rand() * 160, 0, 6.283); ctx.fill();
    }
    ctx.globalAlpha = 1;
    ctx.fillStyle = p[2];
    ctx.font = 'bold 54px Helvetica, Arial'; ctx.textAlign = 'left';
    ctx.fillText(seed % 2 ? 'MÉTRO' : 'LILLE', 40, 600);
    ctx.font = 'bold 34px Helvetica, Arial';
    ctx.fillText(seed % 2 ? 'toutes les 66 s' : 'métropole', 42, 650);
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.font = '22px Helvetica, Arial';
    ctx.fillText('Ilévia — réseau métro', 42, 712);
    // vitre
    ctx.fillStyle = 'rgba(255,255,255,0.10)';
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(W * 0.55, 0); ctx.lineTo(W * 0.3, H); ctx.lineTo(0, H); ctx.fill();
    return canvasTexture(c);
  });
}

// ─── Vitre de porte palière : verre + encadrement + logo ───────────────────
export function psdPanelTex() {
  return memo('psdpanel', () => {
    const W = 256, H = 512;
    const c = makeCanvas(W, H);
    const ctx = c.getContext('2d');
    ctx.clearRect(0, 0, W, H);
    // cadre inox
    ctx.fillStyle = '#c8cdcd'; ctx.fillRect(0, 0, W, H);
    const g = ctx.createLinearGradient(0, 0, W, 0);
    g.addColorStop(0, '#b0b6b6'); g.addColorStop(0.35, '#e2e6e6'); g.addColorStop(1, '#a8aeae');
    ctx.fillStyle = g; ctx.fillRect(6, 6, W - 12, H - 12);
    // vitre
    ctx.fillStyle = 'rgba(190,215,220,0.55)';
    ctx.fillRect(26, 26, W - 52, H - 66);
    ctx.strokeStyle = 'rgba(90,100,105,0.7)'; ctx.lineWidth = 3; ctx.strokeRect(26, 26, W - 52, H - 66);
    // traverse médiane
    ctx.fillStyle = '#9aa1a1'; ctx.fillRect(20, H * 0.52, W - 40, 14);
    // reflet
    ctx.save(); ctx.globalAlpha = 0.18; ctx.fillStyle = '#fff';
    ctx.beginPath(); ctx.moveTo(30, H); ctx.lineTo(W * 0.55, 20); ctx.lineTo(W * 0.75, 20); ctx.lineTo(W * 0.3, H); ctx.fill();
    ctx.restore();
    return canvasTexture(c);
  });
}

// ─── Signalisation lumineuse (feu, indicateur de départ) ───────────────────
export function signalFaceTex() {
  return memo('signal', () => {
    const S = 256;
    const c = makeCanvas(S, S);
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#15181a'; ctx.fillRect(0, 0, S, S);
    ctx.strokeStyle = '#2a2f32'; ctx.lineWidth = 8; ctx.strokeRect(4, 4, S - 8, S - 8);
    return canvasTexture(c);
  });
}

// ─── Logo Transpole (repris du sprite 2D) ─────────────────────────────────
export function transpoleLogoTex() {
  return memo('transpole', () => {
    const W = 512, H = 192;
    const c = makeCanvas(W, H);
    const ctx = c.getContext('2d');
    ctx.clearRect(0, 0, W, H);
    // vague tricolore
    const cols = ['#37a64a', '#efc21c', '#d93b2b', '#efc21c', '#37a64a'];
    cols.forEach((col, i) => {
      ctx.strokeStyle = col; ctx.lineWidth = 9; ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(150 + i * 12, 44 + i * 3);
      ctx.bezierCurveTo(230 + i * 10, 8 + i * 4, 320 + i * 8, 62 - i * 3, 470 - i * 10, 30 + i * 4);
      ctx.stroke();
    });
    ctx.fillStyle = '#2f6b3a';
    ctx.font = 'italic bold 62px Georgia, "Times New Roman", serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('Transpole', W / 2, 120);
    return canvasTexture(c);
  });
}

// ─── Nappe de ciel (equirect) pour l'éclairage global ─────────────────────
export function skyEquirect() {
  return memo('sky', () => {
    const W = 1024, H = 512;
    const c = makeCanvas(W, H);
    const ctx = c.getContext('2d');
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0.00, '#5d86b4');
    g.addColorStop(0.32, '#9dbcd8');
    g.addColorStop(0.47, '#cfd9e0');
    g.addColorStop(0.52, '#8d8f8a');
    g.addColorStop(1.00, '#4a4c48');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    // nuages doux
    const rand = mulberry32(6);
    for (let i = 0; i < 60; i++) {
      const x = rand() * W, y = rand() * H * 0.42;
      const r = 30 + rand() * 130;
      const cg = ctx.createRadialGradient(x, y, 0, x, y, r);
      cg.addColorStop(0, `rgba(255,255,255,${0.05 + rand() * 0.12})`);
      cg.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = cg; ctx.beginPath(); ctx.arc(x, y, r, 0, 6.283); ctx.fill();
    }
    // soleil diffus (léger halo)
    const sx = W * 0.7, sy = H * 0.2, sr = 90;
    const sg = ctx.createRadialGradient(sx, sy, 0, sx, sy, sr * 2.6);
    sg.addColorStop(0, 'rgba(255,248,225,0.85)'); sg.addColorStop(0.25, 'rgba(255,244,210,0.30)');
    sg.addColorStop(1, 'rgba(255,244,210,0)');
    ctx.fillStyle = sg; ctx.beginPath(); ctx.arc(sx, sy, sr * 2.6, 0, 6.283); ctx.fill();
    const t = canvasTexture(c, { srgb: true });
    t.mapping = THREE.EquirectangularReflectionMapping;
    return t;
  });
}

// ─── Bitmap « led » pour les phares ────────────────────────────────────────
export function glowTex() {
  return memo('glow', () => {
    const S = 128;
    const c = makeCanvas(S, S);
    const ctx = c.getContext('2d');
    const g = ctx.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.25, 'rgba(255,250,230,0.7)');
    g.addColorStop(1, 'rgba(255,240,200,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, S, S);
    return canvasTexture(c, { srgb: true });
  });
}

// ─── Sol extérieur (asphalte / dalles) ────────────────────────────────────
export function groundTex() {
  return memo('ground', () => {
    const S = 512;
    const c = makeCanvas(S, S);
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#83857f'; ctx.fillRect(0, 0, S, S);
    const rand = mulberry32(63);
    for (let i = 0; i < 9000; i++) {
      const v = 100 + rand() * 80;
      ctx.fillStyle = `rgba(${v},${v},${v - 4},${0.05 + rand() * 0.3})`;
      ctx.fillRect(rand() * S, rand() * S, 1 + rand() * 4, 1 + rand() * 4);
    }
    return canvasTexture(c, { repeat: [40, 40] });
  });
}

export function disposeTexCache() {
  for (const t of cache.values()) if (t && t.dispose) t.dispose();
  cache.clear();
}

// ─── Panneau vitré de verrière avec montants (décor) ─────────────────────
export function vitragePanneauTex() {
  return memo('vitrage', () => {
    const W = 256, H = 256;
    const c = makeCanvas(W, H);
    const ctx = c.getContext('2d');
    ctx.fillStyle = 'rgba(200,225,235,0.35)'; ctx.fillRect(0, 0, W, H);
    const g = ctx.createLinearGradient(0, 0, W, H);
    g.addColorStop(0, 'rgba(255,255,255,0.25)'); g.addColorStop(0.6, 'rgba(255,255,255,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = 'rgba(70,80,84,0.8)'; ctx.lineWidth = 8;
    ctx.strokeRect(4, 4, W - 8, H - 8);
    return canvasTexture(c);
  });
}

// ─── Frise de quai (nom de station en grandes lettres, style Ilévia) ────────
export function fasciaTex(name, lineNum = '1') {
  return memo('fascia-' + name, () => {
    const W = 2048, H = 256;
    const c = makeCanvas(W, H);
    const ctx = c.getContext('2d');
    // fond mosaïque clair
    ctx.fillStyle = '#e8e6df'; ctx.fillRect(0, 0, W, H);
    for (let y = 0; y < H; y += 16) for (let x = 0; x < W; x += 16) {
      ctx.fillStyle = ((x / 16 + y / 16) % 2) ? 'rgba(255,255,255,0.5)' : 'rgba(210,206,196,0.5)';
      ctx.fillRect(x + 1, y + 1, 14, 14);
    }
    // bandeau sombre + nom
    for (const cx of [W * 0.25, W * 0.75]) {
      ctx.fillStyle = '#2c2724';
      ctx.fillRect(cx - 330, 52, 660, 130);
      ctx.fillStyle = '#f0c419';
      ctx.fillRect(cx - 330, 52, 78, 130);
      ctx.fillStyle = '#2c2724';
      ctx.fillRect(cx - 330 + 26, 78, 26, 78);
      ctx.fillStyle = '#f0c419';
      ctx.font = 'bold 62px Helvetica, Arial, sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(lineNum, cx - 291, 120);
      ctx.fillStyle = '#f6f3ec';
      ctx.font = 'bold 66px Helvetica, Arial, sans-serif';
      ctx.textAlign = 'left';
      let sz = 66;
      while (ctx.measureText(name).width > 520 && sz > 26) {
        sz -= 2; ctx.font = `bold ${sz}px Helvetica, Arial, sans-serif`;
      }
      ctx.fillText(name, cx - 225, 118);
    }
    // liseré haut/bas
    ctx.fillStyle = '#b9b4a8';
    ctx.fillRect(0, 0, W, 6); ctx.fillRect(0, H - 6, W, 6);
    addNoise(ctx, W, H, 4, 44);
    return canvasTexture(c, { anisotropy: 8 });
  });
}
