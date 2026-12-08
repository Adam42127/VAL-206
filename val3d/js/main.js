// ─────────────────────────────────────────────────────────────────────────────
//  main.js — rendu 3D, caméras, interface, boucle de jeu
//  Métro automatique VAL 206 — ligne 1 (secteur Villeneuve-d'Ascq)
// ─────────────────────────────────────────────────────────────────────────────
import * as THREE from '../vendor/three.module.js';
import { VAL206 as V, LINE, GFX } from './config.js';
import { STATION_X, STATION_HALF, X0, X_END, railYAt, railZAt, headingAt, buildArcTable, trackOffsetAt } from './track.js';
import { buildTrain, spinWheels, setDoors, mergeStatic } from './train.js';
import { buildStation, PSD } from './stations.js';
import { buildWorld, buildLighting, sectionAt } from './world.js';
import { buildTrack, trackMaterials } from './track.js';
import { Line } from './sim.js';
import { Player, AVATAR } from './player.js';

// ─── DOM ────────────────────────────────────────────────────────────────────
const $ = id => document.getElementById(id);
const el = {
  canvas: $('scene'), loader: $('loader'), loaderBar: $('loaderBar'), loaderTxt: $('loaderTxt'),
  hud: $('hud'), clock: $('clock'), fleet: $('fleetList'), banner: $('banner'),
  trainName: $('trainName'), nextStation: $('nextStation'), speed: $('speedVal'),
  speedGauge: $('speedGauge'), state: $('stateVal'), doors: $('doorVal'),
  meta: $('metaVal'), camLabels: document.querySelectorAll('[data-cam]'),
  focusSel: $('focusSelect'), log: $('logList'), toasts: $('toasts'),
  prompt: $('prompt'), ride: $('rideInfo'), crosshair: $('crosshair'),
  you: $('you'), youName: $('youName'), youNext: $('youNext'),
};

// ─── Rendu ─────────────────────────────────────────────────────────────────
const renderer = new THREE.WebGLRenderer({ canvas: el.canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.outputColorSpace = THREE.SRGBColorSpace;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(52, 1, 0.08, 900);

// ─── État global ───────────────────────────────────────────────────────────
const state = {
  timeScale: 1,
  paused: false,
  camMode: 'person',           // person | person3 | chase | cab | side | platform | aerial | free
  keys: {},                    // touches maintenues
  flashlight: false,
  pointerLock: false,
  lookSmooth: new THREE.Vector2(0, 0),
  focus: 0,                    // index de la rame suivie
  freeYaw: -0.6, freePitch: 0.28, freeDist: 26, freeTarget: new THREE.Vector3(),
  sunFollow: true,
  hudTick: 0, fps: 0, frames: 0, fpsTime: 0,
  mouseDown: false, lastX: 0, lastY: 0,
  simTime: 0,
};

const line = new Line();
const rams = [];               // { train, group }
let player = null;
let worldMats = null;
let lights = null;
let stationsMeshes = [];
let dust = null;

// ─── Son (fichiers du dépôt d'origine) ────────────────────────────────────
class Sound {
  constructor() {
    this.enabled = false;
    this.ctx = null;
    this.buffers = {};
    this.files = {
      departH: '../src/sound/Hacheur-depart.mp3',
      arriveeH: '../src/sound/Hacheur-arrivee.mp3',
      doorOpen: '../src/sound/ouv_prt.mp3',
      doorClose: '../src/sound/fer_prt.mp3',
      buzzer: '../src/sound/buzzer.mp3',
      fan: '../src/sound/ventilo.mp3',
      brake: '../src/sound/Desserrage-frein.mp3',
      roll: '../src/sound/50.mp3',
    };
    this.gainMaster = null;
  }
  async init() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;                       // navigateur sans Web Audio
      this.ctx = new AC();
      this.gainMaster = this.ctx.createGain();
      this.gainMaster.gain.value = 0.55;
      this.gainMaster.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') await this.ctx.resume();
    this.enabled = true;                     // le son arrive dès le 1er fichier décodé
    if (this.loading) return;
    this.loading = true;
    await Promise.all(Object.entries(this.files).map(async ([k, url]) => {
      if (this.buffers[k]) return;
      try {
        const r = await fetch(url);
        if (!r.ok) throw new Error(r.status);
        const ab = await r.arrayBuffer();
        this.buffers[k] = await this.ctx.decodeAudioData(ab);
      } catch (e) { /* fichier absent : on ignore */ }
    }));
    this.loading = false;
  }
  // bruit blanc court, réutilisé pour les pas et les frottements
  noise() {
    if (this.noiseBuf || !this.ctx) return this.noiseBuf;
    const n = Math.floor(this.ctx.sampleRate * 0.3);
    const b = this.ctx.createBuffer(1, n, this.ctx.sampleRate);
    const d = b.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n);
    this.noiseBuf = b;
    return b;
  }

  // pas : bruit filtré + enveloppe courte (semelle sur le carrelage)
  footstep(vol = 0.5, pitch = 1) {
    if (!this.enabled || !this.ctx) return;
    const buf = this.noise();
    if (!buf) return;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = pitch;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1050 * pitch;
    bp.Q.value = 0.9;
    const g = this.ctx.createGain();
    const t = this.ctx.currentTime;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.09 * vol, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.11);
    src.connect(bp).connect(g).connect(this.gainMaster);
    src.start(t);
    src.stop(t + 0.14);
  }

  // note de fermeture des portes (1500 Hz, deux impulsions), comme sur le réseau
  doorChime(vol = 0.5) {
    if (!this.enabled || !this.ctx) return;
    const t0 = this.ctx.currentTime;
    [0, 0.19].forEach((off, i) => {
      const o = this.ctx.createOscillator();
      o.type = 'sine';
      o.frequency.value = 1500;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.0001, t0 + off);
      g.gain.linearRampToValueAtTime(0.075 * vol, t0 + off + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + off + 0.13);
      o.connect(g).connect(this.gainMaster);
      o.start(t0 + off);
      o.stop(t0 + off + 0.15);
      void i;
    });
  }

  play(name, { loop = false, gain = 1, rate = 1 } = {}) {
    if (!this.enabled || !this.ctx || !this.buffers[name]) return null;
    const src = this.ctx.createBufferSource();
    src.buffer = this.buffers[name];
    src.loop = loop;
    src.playbackRate.value = rate;
    const g = this.ctx.createGain();
    g.gain.value = gain;
    src.connect(g).connect(this.gainMaster);
    src.start();
    return { src, g };
  }
  stop(handle) { if (handle) { try { handle.src.stop(); } catch (e) { } } }
}
const sound = new Sound();

// ─── Chargement / construction ────────────────────────────────────────────
function progress(p, txt) {
  if (el.loaderBar) el.loaderBar.style.width = (p * 100).toFixed(1) + '%';
  if (el.loaderTxt) el.loaderTxt.textContent = txt;
}

async function boot() {
  progress(0.05, 'Lecture du tracé de la ligne 1…');
  buildArcTable();
  await frame();

  progress(0.15, 'Construction de la voie (pistes béton, rails de guidage)…');
  await frame();
  lights = buildLighting(scene);

  progress(0.3, 'Construction du monde (tunnel, viaduc, stations)…');
  await frame();
  const w = buildWorld(scene);
  worldMats = w.mats;

  progress(0.42, 'Pose de la voie (pistes béton, rails de guidage, 3e rail)…');
  await frame();
  const tMats = trackMaterials();
  const CHUNK = 140;
  const trackGroup = new THREE.Group();
  for (let x0 = X0; x0 < X_END; x0 += CHUNK) {
    const x1 = Math.min(X_END, x0 + CHUNK);
    for (const side of [-1, 1]) {
      const g = buildTrack(x0, x1, side, tMats);
      mergeStatic(g);
      g.frustumCulled = true;
      trackGroup.add(g);
    }
  }
  scene.add(trackGroup);
  scene.traverse(o => { if (o.isPoints) dust = o; });

  progress(0.5, 'Construction des stations et des portes palières…');
  await frame();
  LINE.stations.forEach((st, i) => {
    const g = buildStation(st, i);
    scene.add(g);
    stationsMeshes.push(g);
  });

  // La géométrie statique est figée : on compile les programmes WebGL et on
  // envoie les buffers au GPU pendant l'écran de chargement (évite les à-coups).
  renderer.compile(scene, camera);

  // le voyageur incarné
  player = new Player({
    scene, line, rams,
    stations: line.stations,
    stationGroups: stationsMeshes,
  });
  player.spawn(0);

  progress(0.65, 'Assemblage des rames VAL 206…');
  await frame();
  line.spawnFleet();
  for (const t of line.trains) {
    const no = String(71 + t.id);
    const group = buildTrain({ fleetNo: no, number: t.id + 1 });
    scene.add(group);
    rams.push({ train: t, group, sound: { roll: null, lastV: 0, prevState: t.state, prevDoor: t.doorCommand } });
  }

  progress(0.85, 'Mise en place de l’exploitation…');
  await frame();
  // la voie : deux directions
  await frame();

  progress(0.95, 'Préchauffage du rendu…');
  await frame();
  syncScene(0);
  renderer.compile(scene, camera);
  warmup();

  progress(1, 'Prêt.');
  window.__val3dBoot = true;
  setTimeout(() => {
    el.loader.classList.add('hidden');
  }, 260);
  setupUI();
  resize();
  resizeDynamic();
  animate(performance.now());
}

const frame = () => new Promise(r => requestAnimationFrame(() => r()));

// ─── Caméra ────────────────────────────────────────────────────────────────
const LOCK_MODES_UI = ['person', 'person3'];
const tmpV = new THREE.Vector3();
const camTarget = new THREE.Vector3();
const eyeTmp = new THREE.Vector3();

// ─── Caméra à la première personne (le voyageur) ─────────────────────────
function updatePersonCamera(dt) {
  if (!player) return;
  // position adoucie (les micro-secousses du pas)
  const bob = player.speed > 0.2
    ? Math.sin(player.walkPhase * 2) * 0.017 * Math.min(1, player.speed / AVATAR.walk)
    : 0;
  const sway = player.speed > 0.2
    ? Math.cos(player.walkPhase) * 0.010 * Math.min(1, player.speed / AVATAR.walk)
    : 0;
  eyeTmp.copy(player.eyePosition());
  eyeTmp.y += bob;
  camera.position.lerp(eyeTmp, Math.min(1, dt * 22));
  const right = new THREE.Vector3(Math.cos(player.yaw), 0, -Math.sin(player.yaw));
  camera.position.addScaledVector(right, sway);
  const dir = player.lookDirection();
  camTarget.copy(camera.position).addScaledVector(dir, 12);
  // orientation exacte (pas de lissage : le regard doit être immédiat)
  camera.lookAt(camTarget);
  // champ de vision : léger élargissement en course
  const targetFov = 68 + (player.speed > AVATAR.walk + 0.2 ? 6 : 0);
  camera.fov += (targetFov - camera.fov) * Math.min(1, dt * 4);
  camera.updateProjectionMatrix();
}

// ─── Caméra épaule (troisième personne rapprochée) ───────────────────────
function updateShoulderCamera(dt) {
  if (!player) return;
  const dist = 3.4, height = 1.35;
  const dir = player.lookDirection();
  const back = new THREE.Vector3(-dir.x, 0, -dir.z).normalize();
  eyeTmp.copy(player.pos);
  eyeTmp.y += height + 0.55;
  eyeTmp.addScaledVector(back, dist);
  eyeTmp.y = Math.max(eyeTmp.y, player.pos.y + 0.35);
  camera.position.lerp(eyeTmp, Math.min(1, dt * 6));
  camTarget.copy(player.pos);
  camTarget.y += height;
  camera.lookAt(camTarget);
  camera.fov += (62 - camera.fov) * Math.min(1, dt * 4);
  camera.updateProjectionMatrix();
  player.group.visible = true;
}

function updateCamera(dt) {
  if (state.camMode === 'person' || state.camMode === 'person3') {
    if (state.camMode === 'person') { player.group.visible = false; updatePersonCamera(dt); }
    else updateShoulderCamera(dt);
    return;
  }
  if (player) player.group.visible = true;
  const r = rams[state.focus] || rams[0];
  if (!r) return;
  const t = r.train;
  const g = r.group;
  const camX = g.position.x, camY = g.position.y, camZ = g.position.z;
  const heading = g.rotation.y;
  const sgn = t.dir > 0 ? 1 : -1;                            // sens de circulation
  const fx = Math.cos(heading) * sgn, fz = Math.sin(heading) * sgn;   // avant
  const rx = -Math.sin(heading) * sgn, rz = Math.cos(heading) * sgn;  // droite
  const k = t.state === 'DWELL' || t.state === 'SHUNT' ? 2.2 : 3.6;
  const lookAhead = t.state === 'DWELL' ? 2 : 8;

  if (state.camMode === 'chase') {
    const back = 33, up = 7.4, side = 2.2;
    camera.position.lerp(tmpV.set(
      camX - fx * back + rx * side, camY + up, camZ - fz * back + rz * side
    ), Math.min(1, dt * k));
    camTarget.lerp(tmpV.set(camX + fx * lookAhead, camY + 2.5, camZ + fz * lookAhead), Math.min(1, dt * k * 1.4));
    camera.lookAt(camTarget);
  } else if (state.camMode === 'cab') {
    const noseOff = V.trainLength / 2 - 1.2;
    camera.position.lerp(tmpV.set(
      camX + fx * noseOff, camY + 2.30, camZ + fz * noseOff
    ), Math.min(1, dt * 9));
    camTarget.lerp(tmpV.set(
      camX + fx * (noseOff + 70), camY + 2.05, camZ + fz * (noseOff + 70)
    ), Math.min(1, dt * 9));
    camera.lookAt(camTarget);
  } else if (state.camMode === 'side') {
    camera.position.lerp(tmpV.set(
      camX - fx * 3 + rx * 15, camY + 3.4, camZ - fz * 3 + rz * 15
    ), Math.min(1, dt * 2.6));
    camTarget.lerp(tmpV.set(camX, camY + 1.9, camZ), Math.min(1, dt * 3));
    camera.lookAt(camTarget);
  } else if (state.camMode === 'platform') {
    // caméra fixe sur le quai de la station la plus proche
    let best = null, bd = 1e9;
    for (const st of line.stations) {
      const d = Math.abs(st.x - t.x);
      if (d < bd) { bd = d; best = st; }
    }
    const sy = railYAt(best.x), sz = railZAt(best.x), hh = headingAt(best.x);
    camera.position.lerp(tmpV.set(
      best.x - Math.cos(hh) * 11 - Math.sin(hh) * 3.2,
      sy + 2.35,
      sz - Math.sin(hh) * 11 + Math.cos(hh) * 3.2
    ), Math.min(1, dt * 2));
    camTarget.lerp(tmpV.set(t.x, sy + 1.7, sz), Math.min(1, dt * 4));
    camera.lookAt(camTarget);
  } else if (state.camMode === 'aerial') {
    const back = 68, up = 46;
    camera.position.lerp(tmpV.set(camX - fx * back, camY + up, camZ - fz * back), Math.min(1, dt * 1.6));
    camTarget.lerp(tmpV.set(camX + fx * 26, camY, camZ + fz * 26), Math.min(1, dt * 2));
    camera.lookAt(camTarget);
  } else {
    const d = state.freeDist, cy = Math.cos(state.freeYaw), sy2 = Math.sin(state.freeYaw);
    camera.position.lerp(tmpV.set(
      camX + cy * d * Math.cos(state.freePitch),
      camY + 2 + d * Math.sin(state.freePitch),
      camZ + sy2 * d * Math.cos(state.freePitch)
    ), Math.min(1, dt * 6));
    camTarget.lerp(tmpV.set(camX, camY + 1.6, camZ), Math.min(1, dt * 6));
    camera.lookAt(camTarget);
  }
}

// ─── Application de la simulation aux objets 3D ───────────────────────────
const lastX = [];
function syncScene(dt) {
  for (let i = 0; i < rams.length; i++) {
    const { train: t, group } = rams[i];
    const y = railYAt(t.x), z = railZAt(t.x) + trackOffsetAt(t.x, t.dir > 0 ? 1 : -1);
    const h = headingAt(t.x);
    group.position.set(t.x, y, z);
    // rame symétrique : deux nez identiques, on ne fait pas pivoter la caisse
    // au rebroussement (comme un vrai VAL 206)
    group.rotation.y = h;
    // roues
    const dx = t.v * dt;
    spinWheels(group, dx);
    // portes
    setDoors(group, t.doorCommand ? 1 : 0);
    // son de roulement + annonces (départ, portes, frein)
    syncRollSound(rams[i], dt);
    syncEventSounds(rams[i], i);
  }
  // portes palières
  stationsMeshes.forEach((st, i) => {
    const u = st.userData.psdUniforms;
    if (u) u.uOpen.value = line.psd[i].open;
  });
  // poussière soulevée : dérive lente et fonction de la vitesse des rames les plus proches
  if (dust) {
    const pos = dust.geometry.attributes.position;
    const seed = dust.geometry.attributes.seed;
    const t = performance.now() / 1000;
    let nearV = 0, nearX = 0;
    for (const r of rams) if (Math.abs(r.train.v) > nearV) { nearV = Math.abs(r.train.v); nearX = r.train.x; }
    for (let i = 0; i < pos.count; i++) {
      const sN = seed.getX(i);
      let x = pos.getX(i) + (0.35 + sN * 0.5) * dt * (1 + nearV * 0.12);
      if (x > X_END) x = X0;
      pos.setX(i, x);
      pos.setY(i, 0.2 + ((t * (0.25 + sN * 0.5) + sN * 9) % 3.2));
      pos.setZ(i, Math.sin(t * 0.5 + sN * 12) * 2.6 + railZAt(x) * 0.0);
    }
    pos.needsUpdate = true;
    dust.material.opacity = 0.05 + Math.min(0.16, nearV / 90);
    dust.visible = sectionAt(nearX) !== 'tunnel';
  }
  // soleil qui suit la rame suivie (ombres locales)
  if (lights && rams[state.focus]) {
    const t = rams[state.focus].train;
    lights.sun.position.set(t.x - 90, railYAt(t.x) + 130, railZAt(t.x) + 70);
    lights.sun.target.position.set(t.x, railYAt(t.x), railZAt(t.x));
    lights.sun.target.updateMatrixWorld();
  }
}

// ─── Bandeau d'annonce (arrivée en station / rebroussement) ───────────────
let bannerTimer = 0, bannerKey = '';
function announce(title, sub, ms = 3800) {
  if (!el.banner) return;
  if (bannerKey === title + sub) return;
  bannerKey = title + sub;
  el.banner.innerHTML = `<b>${title}</b><span>${sub}</span>`;
  el.banner.classList.add('show');
  bannerTimer = ms / 1000;
}
function tickBanner(dt) {
  if (!el.banner) return;
  if (bannerTimer > 0) {
    bannerTimer -= dt;
    if (bannerTimer <= 0) { el.banner.classList.remove('show'); bannerKey = ''; }
  }
}

// ─── Sons d'exploitation (départ, portes, desserrage de frein) ────────────
function syncEventSounds(r, i) {
  const t = r.train, e = r.sound;
  if (!sound.enabled) { e.prevState = t.state; e.prevDoor = t.doorCommand; return; }
  const near = rams[state.focus] === r;
  const vol = near ? 1 : 0.28;              // les autres rames sont plus lointaines
  // portes : ouverture / fermeture
  if (t.doorCommand !== e.prevDoor) {
    if (t.doorCommand) sound.play('doorOpen', { gain: 0.85 * vol });
    else sound.play('doorClose', { gain: 0.8 * vol });
  }
  // départ : desserrage de frein + note de départ (Hacheur)
  if (e.prevState === 'DWELL' && t.state === 'RUNNING') {
    sound.play('brake', { gain: 0.55 * vol });
    setTimeout(() => sound.play('departH', { gain: 0.7 * vol }), 420);
  }
  // arrivée : hacheur d'arrivée + frein
  if (e.prevState === 'RUNNING' && t.state === 'DWELL') {
    sound.play('arriveeH', { gain: 0.55 * vol });
  }
  // carillon ~2 s avant la fermeture des portes
  if (t.state === 'DWELL' && t.timer > 0 && t.timer < 3.2 && !e.chimed) {
    e.chimed = true;
    const near = rams[state.focus] === r || (player && player.mode === 'train' && player.trainIdx === i);
    sound.doorChime(near ? 1 : 0.25);
  }
  if (t.state !== 'DWELL') e.chimed = false;
  // rebroussement
  if (e.prevState !== 'SHUNT' && t.state === 'SHUNT') {
    sound.play('buzzer', { gain: 0.7 * vol });
  }
  e.prevState = t.state;
  e.prevDoor = t.doorCommand;
}

// ─── Pas du voyageur ─────────────────────────────────────────────────────
let lastStepPhase = 0;
function syncFootsteps() {
  if (!player || !sound.enabled) return;
  const phase = player.walkPhase;
  const idx = Math.floor(phase / Math.PI);
  if (idx !== lastStepPhase) {
    lastStepPhase = idx;
    if (player.speed > 0.35) {
      const run = player.speed > AVATAR.walk + 0.3;
      sound.footstep(run ? 0.9 : 0.6, run ? 1.12 : 0.94);
    }
  }
}

// ─── Son de roulement ────────────────────────────────────────────────────
function syncRollSound(r, dt) {
  const t = r.train;
  const v = Math.abs(t.v);
  const gain = Math.min(0.5, v / 40);
  if (!r.sound.roll && v > 1.5) {
    r.sound.roll = sound.play('roll', { loop: true, gain: 0.0 });
  }
  if (r.sound.roll) {
    r.sound.roll.g.gain.value = gain;
    r.sound.roll.src.playbackRate.value = 0.7 + v / 26;
    if (v < 0.4) { sound.stop(r.sound.roll); r.sound.roll = null; }
  }
}

// ─── Boucle ───────────────────────────────────────────────────────────────
let tPrev = 0;
function animate(now) {
  requestAnimationFrame(animate);
  const dtReal = Math.min(0.05, (now - tPrev) / 1000 || 0.016);
  tPrev = now;
  const dt = state.paused ? 0 : dtReal * state.timeScale;
  if (dt > 0) {
    // sous-pas pour la stabilité
    const steps = Math.min(4, Math.ceil(dt / 0.02));
    for (let i = 0; i < steps; i++) line.step(dt / steps);
  }
  syncScene(dt);
  if (player) {
    const input = {
      forward: !!(state.keys['KeyW'] || state.keys['ArrowUp'] || state.keys['KeyZ']),
      back: !!(state.keys['KeyS'] || state.keys['ArrowDown']),
      left: !!(state.keys['KeyA'] || state.keys['ArrowLeft'] || state.keys['KeyQ']),
      right: !!(state.keys['KeyD'] || state.keys['ArrowRight']),
      run: !!(state.keys['ShiftLeft'] || state.keys['ShiftRight']),
    };
    if (state.camMode === 'person' || state.camMode === 'person3') player.update(dtReal, input);
    else player.update(0, input);
    if (player.mode === 'train' && player.trainIdx >= 0) state.focus = player.trainIdx;
    syncFootsteps();
  }
  updateCamera(dtReal);
  updateHUD(dtReal);
  adaptResolution(dtReal);
  renderer.render(scene, camera);

  // FPS
  state.frames++;
  state.fpsTime += dtReal;
  if (state.fpsTime > 0.5) {
    state.fps = Math.round(state.frames / state.fpsTime);
    state.frames = 0; state.fpsTime = 0;
  }
}

function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  el.canvas.style.width = w + 'px';
  el.canvas.style.height = h + 'px';
}

// ─── Résolution adaptative : on garde 55-60 fps sur les machines modestes ───
const RES = { scale: 1, min: 0.62, max: 1, timer: 0, samples: 0, acc: 0 };
function resizeDynamic() {
  const w = Math.max(320, Math.round(window.innerWidth * RES.scale));
  const h = Math.max(240, Math.round(window.innerHeight * RES.scale));
  renderer.setSize(w, h, false);
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
}
function adaptResolution(dt) {
  RES.timer += dt;
  if (RES.timer < 1.2) return;
  RES.timer = 0;
  if (state.paused) return;
  const fps = state.fps;
  let next = RES.scale;
  if (fps < 42 && RES.scale > RES.min) next = Math.max(RES.min, RES.scale - 0.12);
  else if (fps > 57 && RES.scale < RES.max) next = Math.min(RES.max, RES.scale + 0.06);
  if (Math.abs(next - RES.scale) > 0.01) { RES.scale = next; resizeDynamic(); }
}
window.addEventListener('resize', () => { resize(); resizeDynamic(); });

// ─── Préchauffage : rendu de quelques images hors écran (compilation shaders) ─
function warmup() {
  const t = rams[0] ? rams[0].train : null;
  const px = camera.position.x, py = camera.position.y, pz = camera.position.z;
  const tgt = camTarget.clone();
  for (let i = 0; i < 4; i++) {
    if (t) {
      camera.position.set(t.x - 30, railYAt(t.x) + 8, railZAt(t.x) + 18);
      camera.lookAt(new THREE.Vector3(t.x, railYAt(t.x) + 2, railZAt(t.x)));
    }
    camera.updateMatrixWorld(true);
    renderer.render(scene, camera);
  }
  camera.position.set(px, py, pz);
  camera.lookAt(tgt);
  camera.updateMatrixWorld(true);
}

// ─── UI ───────────────────────────────────────────────────────────────────
function fmtTime(sec) {
  const s = Math.floor(sec % 86400);
  const hh = String(Math.floor(s / 3600)).padStart(2, '0');
  const mm = String(Math.floor((s % 3600) / 60)).padStart(2, '0');
  const ss = String(s % 60).padStart(2, '0');
  return `${hh}:${mm}:${ss}`;
}

function setupUI() {
  // sélecteur de rame
  line.trains.forEach((t, i) => {
    const b = document.createElement('button');
    b.className = 'fleet-btn';
    b.dataset.i = i;
    b.innerHTML = `<span class="dot"></span><b>${t.name}</b><i>VAL 206</i>`;
    b.onclick = () => { state.focus = i; refreshFleetSel(); };
    el.fleet.appendChild(b);
  });
  refreshFleetSel();

  document.querySelectorAll('[data-cam]').forEach(b => {
    b.onclick = () => {
      state.camMode = b.dataset.cam;
      markCam(state.camMode);
      if (LOCK_MODES_UI.includes(state.camMode)) el.canvas.focus();
    };
  });
  markCam(state.camMode);

  $('btnPause').onclick = () => {
    state.paused = !state.paused;
    $('btnPause').textContent = state.paused ? '▶' : '❚❚';
  };
  $('btnSound').onclick = async () => {
    if (!sound.enabled) {
      await sound.init();
      $('btnSound').classList.add('on');
      $('btnSound').textContent = '♪';
    } else {
      sound.enabled = false;
      if (sound.gainMaster) sound.gainMaster.gain.value = 0;
      $('btnSound').classList.remove('on');
      $('btnSound').textContent = '♪̸';
      rams.forEach(r => { if (r.sound.roll) { sound.stop(r.sound.roll); r.sound.roll = null; } });
      return;
    }
    if (sound.gainMaster) sound.gainMaster.gain.value = 0.55;
  };
  $('speedUp').onclick = () => { state.timeScale = Math.min(8, state.timeScale * 2); $('timeScale').textContent = '×' + state.timeScale; };
  $('speedDown').onclick = () => { state.timeScale = Math.max(0.25, state.timeScale / 2); $('timeScale').textContent = '×' + state.timeScale; };
  $('btnHud').onclick = () => el.hud.classList.toggle('mini');
  $('btnFree').onclick = () => { state.camMode = 'free'; markCam('free'); };

  // ─── Souris : capture du pointeur pour regarder autour de soi ───────────
  const LOCK_MODES = LOCK_MODES_UI;
  el.canvas.addEventListener('click', () => {
    if (LOCK_MODES.includes(state.camMode) && document.body.requestPointerLock) {
      document.body.requestPointerLock();
    }
  });
  document.addEventListener('pointerlockchange', () => {
    state.pointerLock = document.pointerLockElement === document.body;
    if (el.crosshair) el.crosshair.classList.toggle('hide', state.pointerLock || !LOCK_MODES.includes(state.camMode));
  });
  el.canvas.addEventListener('pointerdown', e => {
    state.mouseDown = true; state.lastX = e.clientX; state.lastY = e.clientY;
  });
  el.canvas.addEventListener('pointermove', e => {
    const dx = e.movementX ?? 0, dy = e.movementY ?? 0;
    if (LOCK_MODES.includes(state.camMode) && player) {
      if (!state.pointerLock && !state.mouseDown) return;
      const sens = 0.0022;
      player.yaw -= dx * sens;
      player.pitch = Math.max(-1.15, Math.min(1.15, player.pitch - dy * sens));
      return;
    }
    if (!state.mouseDown) return;
    if (state.camMode === 'free') {
      state.freeYaw += dx * 0.006;
      state.freePitch = Math.max(-0.15, Math.min(1.35, state.freePitch + dy * 0.004));
    }
  });
  window.addEventListener('pointerup', () => state.mouseDown = false);

  // clavier : touches maintenues (déplacement du voyageur)
  window.addEventListener('keydown', e => { state.keys[e.code] = true; });
  window.addEventListener('keyup', e => { state.keys[e.code] = false; });
  window.addEventListener('blur', () => { state.keys = {}; });

  // montée / descente
  window.addEventListener('keydown', async e => {
    if (e.code !== 'KeyE' || !player) return;
    if (player.mode === 'platform') {
      if (player.board()) {
        state.camMode = 'person';
        markCam('person');
        flashRide();
        state.focus = player.trainIdx;
        refreshFleetSel();
      }
    } else if (player.canAlight()) {
      player.alight();
      state.camMode = 'person';
      markCam('person');
    }
  });
  // caméra : F = basculer première / troisième personne
  window.addEventListener('keydown', e => {
    if (e.code === 'KeyF') {
      state.camMode = state.camMode === 'person3' ? 'person' : 'person3';
      markCam(state.camMode);
    }
    if (e.code === 'KeyL') { state.flashlight = !state.flashlight; if (lights && lights.playerLamp) lights.playerLamp.visible = state.flashlight; }
  });
  el.canvas.addEventListener('wheel', e => {
    if (state.camMode !== 'free') return;
    state.freeDist = Math.max(8, Math.min(120, state.freeDist + Math.sign(e.deltaY) * 4));
    e.preventDefault();
  }, { passive: false });

  // clavier
  window.addEventListener('keydown', e => {
    if (e.key >= '1' && e.key <= '5') {
      const i = +e.key - 1;
      if (i < rams.length) { state.focus = i; refreshFleetSel(); }
    }
    if (e.key === 'c') { state.camMode = 'chase'; }
    if (e.key === 'g') { state.camMode = 'person'; }
    if (e.key === 'v') { state.camMode = 'cab'; }
    if (e.key === 'b') { state.camMode = 'side'; }
    if (e.key === 'p') { state.camMode = 'platform'; }
    if (e.key === 'a') { state.camMode = 'aerial'; }
    if (e.key === ' ') { state.paused = !state.paused; e.preventDefault(); }
    markCam(state.camMode);
  });
}

function markCam(mode) {
  el.camLabels.forEach(x => x.classList.toggle('on', x.dataset.cam === mode));
  if (el.crosshair) el.crosshair.classList.toggle('hide', mode !== 'person' || state.pointerLock);
}

function flashRide() {
  if (!el.toasts) return;
  const d = document.createElement('div');
  d.className = 'toast';
  d.textContent = 'Vous êtes monté à bord';
  el.toasts.appendChild(d);
  setTimeout(() => d.classList.add('out'), 2200);
  setTimeout(() => d.remove(), 2800);
}

function refreshFleetSel() {
  el.fleet.querySelectorAll('.fleet-btn').forEach(b => {
    b.classList.toggle('sel', +b.dataset.i === state.focus);
  });
}

const stateLabel = {
  RUNNING: 'En ligne', BRAKING: 'Freinage', DWELL: 'À quai',
  SHUNT: 'Rebroussement', REVERSE: 'Manœuvre', IDLE: 'À l’arrêt',
};

function updateHUD(dt) {
  tickBanner(dt);
  state.hudTick += dt;
  if (state.hudTick < 0.1) return;
  state.hudTick = 0;
  const r = rams[state.focus];
  if (!r) return;
  const t = r.train;
  el.clock.textContent = fmtTime(line.time);
  // panneau « voyageur »
  if (el.you) {
    if (player && player.mode === 'train') {
      el.youName.textContent = 'À bord';
      el.youNext.textContent = t.state === 'DWELL'
        ? `Station ${line.stations[player.stIdx] ? line.stations[player.stIdx].name : ''}`
        : (t.nextStation && t.nextStation.name ? `Prochaine : ${t.nextStation.name}` : 'En ligne');
    } else if (player) {
      const st = line.stations[player.stIdx];
      el.youName.textContent = 'Sur le quai';
      el.youNext.textContent = st ? st.name : '—';
    }
  }
  el.trainName.textContent = t.name;
  el.nextStation.textContent = t.nextStation ? (t.nextStation.name || 'Terminus') : '—';
  const kmh = Math.abs(t.v) * 3.6;
  el.speed.textContent = kmh.toFixed(0);
  if (el.speedGauge) el.speedGauge.style.strokeDashoffset = String(1 - Math.min(1, kmh / 80));
  el.state.textContent = stateLabel[t.state] || t.state;
  // annonce de la station desservie
  if (t.state === 'DWELL' && t.nextStation && t.nextStation.name) {
    announce(t.nextStation.name, `${t.name} · ${t.doorCommand ? 'portes ouvertes' : 'échange voyageurs'}`);
  } else if (t.state === 'SHUNT') {
    announce('Rebroussement', `${t.name} · terminus ${t.dir > 0 ? 'Hôtel de Ville' : '4 Cantons'}`);
  }
  // contexte du voyageur
  if (el.prompt) {
    el.prompt.textContent = player ? player.prompt : '';
    el.prompt.classList.toggle('show', !!(player && player.prompt));
  }
  if (el.ride) {
    const inTrain = player && player.mode === 'train';
    el.ride.style.display = inTrain ? 'flex' : 'none';
    if (inTrain) {
      const st = line.stations[player.stIdx];
      el.ride.querySelector('b').textContent = t.name;
      el.ride.querySelector('span').textContent = t.state === 'DWELL'
        ? `à quai · ${st ? st.name : '—'}`
        : (t.nextStation && t.nextStation.name ? `vers ${t.nextStation.name}` : 'en ligne');
    }
  }
  el.doors.textContent = t.doorCommand ? 'Ouvertes' : 'Fermées';
  el.doors.className = t.doorCommand ? 'val open' : 'val';
  const sec = sectionAt(t.x);
  el.meta.textContent = `${sectionAt(t.x) === 'tunnel' ? 'Tunnel' : sectionAt(t.x) === 'viaduc' ? 'Viaduc' : 'Surface'} · ${Math.round(t.x)} m`;
  // flotte
  line.trains.forEach((tt, i) => {
    const b = el.fleet.children[i];
    if (!b) return;
    const k = Math.abs(tt.v) * 3.6;
    b.querySelector('i').textContent = `${k.toFixed(0)} km/h · ${stateLabel[tt.state] || tt.state}`;
    b.classList.toggle('dwel', tt.state === 'DWELL');
    b.classList.toggle('rev', tt.state === 'SHUNT');
  });
  if (el.log) {
    el.log.innerHTML = t.log.slice(0, 4).map(l => `<li>${l.msg}</li>`).join('');
  }
}

// ─── Exposition pour le débogage / les captures automatiques ──────────────
window.__val3d = { THREE, scene, camera, renderer, line, rams, state, stationsMeshes, lights,
  get player() { return player; },
  setCamera(mode, focus) { if (focus != null) state.focus = focus; state.camMode = mode; } };

// ─── Démarrage ────────────────────────────────────────────────────────────
boot().catch(err => {
  console.error(err);
  if (el.loaderTxt) {
    el.loaderTxt.textContent = 'Erreur : ' + err.message +
      ' — si votre navigateur ne prend pas en charge WebGL 2, essayez Chrome, Edge ou Firefox récent.';
  }
});
