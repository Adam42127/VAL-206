// ─────────────────────────────────────────────────────────────────────────────
//  trainsound.js — sonorisation du VAL 206, calquée sur le jeu de référence
//  (jeu/metro-sound-manager.js) mais spatialisée : chaque rame a son propre
//  groupe de gain, atténué par la distance, et un filtre passe-bas quand la
//  source est derrière une paroi (dans la rame, en tunnel).
//
//  Chaîne sonore du vrai VAL 206 :
//    • hacheur de départ (Hacheur-depart) : traction, volume ∝ niveau d'accel
//    • hacheur d'arrivée (Hacheur-arrivee) : freinage électrique
//    • 30 / 50 / 70 : bruit des moteurs, bouclés et transposés selon la vitesse
//    • ventilo : ventilation, uniquement à l'arrêt exact
//    • fin_hach, pshit, FU, ArretFU, Desserrage-frein : ponctuels
//    • bip 1500 Hz : 0–2 km/h, à la traction
//    • ouv_prt / fer_prt / buzzer : portes et rebroussement
// ─────────────────────────────────────────────────────────────────────────────

const FILES = [
  'Hacheur-depart', 'Hacheur-arrivee', 'ventilo', '30', '50', '70',
  'fin_hach', 'pshit', 'FU', 'ArretFU', 'Desserrage-frein',
  'ouv_prt', 'fer_prt', 'buzzer', 'immobilisation',
];
const LOOPED = new Set(['Hacheur-depart', 'Hacheur-arrivee', 'ventilo', '30', '50', '70']);
const BASE = '../src/sound/';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const map = (v, a, b, c, d) => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return c + (d - c) * t;
};

export class TrainSound {
  constructor() {
    this.ready = false;
    this.ctx = null;
    this.buffers = {};
    this.loading = null;
  }

  async init() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.85;
      this.compressor = this.ctx.createDynamicsCompressor();
      this.compressor.threshold.value = -18;
      this.compressor.ratio.value = 3.0;
      this.master.connect(this.compressor).connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') await this.ctx.resume();
    if (!this.loading) {
      this.loading = Promise.all(FILES.map(async (name) => {
        try {
          const res = await fetch(BASE + encodeURIComponent(name) + '.mp3');
          if (!res.ok) throw new Error(res.status);
          const ab = await res.arrayBuffer();
          this.buffers[name] = await this.ctx.decodeAudioData(ab);
        } catch (err) { /* fichier absent : on continue sans lui */ }
      })).then(() => { this.ready = true; });
    }
    await this.loading;
    return this.ready;
  }

  setMuted(m) {
    if (this.master) this.master.gain.value = m ? 0 : 0.85;
  }

  // ─── Bruit filtré (pas, frottements) ───────────────────────────────────
  noise(dur = 0.3) {
    if (!this.ctx) return null;
    const n = Math.floor(this.ctx.sampleRate * dur);
    const b = this.ctx.createBuffer(1, n, this.ctx.sampleRate);
    const d = b.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n);
    return b;
  }

  // ─── Une rame : groupe de sources ──────────────────────────────────────
  attach(train, opts = {}) {
    if (!this.ready) return null;
    const ctx = this.ctx;
    const out = ctx.createGain();
    out.gain.value = 0;
    // filtre de distance / cloisonnement
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 18000;
    out.connect(lp).connect(this.master);
    const nodes = { out, lp, loops: {}, src: {} };
    for (const name of LOOPED) {
      const buf = this.buffers[name];
      if (!buf) continue;
      const g = ctx.createGain();
      g.gain.value = 0;
      const s = ctx.createBufferSource();
      s.buffer = buf;
      s.loop = true;
      s.playbackRate.value = 1;
      s.connect(g).connect(out);
      s.start(0);
      nodes.loops[name] = { src: s, gain: g, vol: 0, pitch: 1 };
    }
    nodes.train = train;
    nodes.uuid = opts.uuid || String(train.id);
    // état interne (repris du gestionnaire de référence)
    nodes.prevSpeed = 0;
    nodes.hacheur = null;      // 'depart' | 'arrivee'
    nodes.finHach = false;
    nodes.pshitDone = false;
    nodes.ventilo = false;
    nodes.fu = false;
    nodes.bipActive = false;
    nodes.lastDoor = train.doorCommand;
    nodes.lastState = train.state;
    return nodes;
  }

  // source ponctuelle sur le bus de la rame
  once(node, name, vol = 0.6) {
    const buf = this.buffers[name];
    if (!buf || !node) return null;
    const s = this.ctx.createBufferSource();
    s.buffer = buf;
    const g = this.ctx.createGain();
    g.gain.value = vol;
    s.connect(g).connect(node.out);
    s.start(0);
    return s;
  }

  // ─── Bip 1500 Hz (Web Audio, comme dans le jeu de référence) ───────────
  _bip(node) {
    if (!node.bip) {
      const ctx = this.ctx;
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = 'sine';
      o.frequency.value = 1500;
      g.gain.value = 0;
      o.connect(g).connect(node.out);
      o.start(0);
      node.bip = { osc: o, gain: g };
    }
    node.bip.gain.gain.value = node.bipActive ? 0.010 : 0;
  }

  _startLoop(node, name, targetVol, ms = 300) {
    const l = node.loops[name];
    if (!l) return;
    l.vol = targetVol;
    const t = this.ctx.currentTime;
    l.gain.gain.cancelScheduledValues(t);
    l.gain.gain.setTargetAtTime(targetVol, t, Math.max(0.02, ms / 3000));
  }
  _stopLoop(node, name) {
    const l = node.loops[name];
    if (!l) return;
    l.vol = 0;
    const t = this.ctx.currentTime;
    l.gain.gain.cancelScheduledValues(t);
    l.gain.gain.setTargetAtTime(0, t, 0.06);
  }
  _pitch(node, name, semis) {
    const l = node.loops[name];
    if (l) l.src.playbackRate.value = Math.pow(2, semis / 12);
  }

  // ─── Mise à jour d'une rame (reprend la logique du jeu de référence) ────
  update(node, { camDist = 0, inside = false, tunnel = false } = {}) {
    if (!node) return;
    const t = node.train;
    const speed = Math.abs(t.v) * 3.6;              // km/h
    const accel = t.a;                              // m/s² (>0 = traction)
    const braking = t.state === 'BRAKING' || (accel < -0.05 && speed > 0.5);
    const doors = !!t.doorCommand;

    // ─── atténuation : distance + cloisonnement ───
    const near = inside ? 1 : clamp(1 - camDist / 130, 0.02, 1);
    const outsideGain = inside ? 0.85 : 0.35 + 0.65 * near;
    node.out.gain.value = outsideGain;
    node.lp.frequency.value = inside
      ? (tunnel ? 2600 : 5200)
      : (tunnel ? 1400 : 9000);

    // ─── portes ───
    if (t.doorCommand !== node.lastDoor) {
      this.once(node, t.doorCommand ? 'ouv_prt' : 'fer_prt', 0.75);
    }
    node.lastDoor = t.doorCommand;

    // ─── rebroussement ───
    if (node.lastState !== 'SHUNT' && t.state === 'SHUNT') this.once(node, 'buzzer', 0.5);
    node.lastState = t.state;

    // ─── à l'arrêt : ventilation ───
    if (speed < 0.15) {
      if (!node.ventilo) {
        node.ventilo = true;
        this._startLoop(node, 'ventilo', 0.10, 400);
      }
    } else if (node.ventilo) {
      node.ventilo = false;
      this._stopLoop(node, 'ventilo');
    }

    // ─── hacheur ───
    const hacheurType = (speed < 1.5 || doors || t.state === 'DWELL' || t.state === 'SHUNT')
      ? null : (braking ? 'arrivee' : (accel > 0.15 ? 'depart' : null));
    if (hacheurType !== node.hacheur) {
      if (node.hacheur === 'depart') this._stopLoop(node, 'Hacheur-depart');
      if (node.hacheur === 'arrivee') this._stopLoop(node, 'Hacheur-arrivee');
      node.hacheur = hacheurType;
      if (hacheurType === 'depart') this._startLoop(node, 'Hacheur-depart', 0, 500);
      if (hacheurType === 'arrivee') this._startLoop(node, 'Hacheur-arrivee', 0, 500);
    }
    if (node.hacheur === 'depart') {
      // volume ∝ accélération, s'éteint au-delà de 50 km/h
      const lvl = clamp(accel / 1.3, 0.15, 1.0);
      let vol = 0.55 * lvl;
      if (speed > 50) vol *= Math.max(0, 1 - (speed - 50) / 30);
      this._startLoop(node, 'Hacheur-depart', vol, 120);
      this._pitch(node, 'Hacheur-depart', clamp(map(speed, 0, 60, -3, 3), -4, 4));
    }
    if (node.hacheur === 'arrivee') {
      const lvl = clamp(Math.abs(accel) / 1.2, 0.15, 1.0);
      let vol = 0.55 * lvl;
      if (speed > 50) vol *= Math.max(0, 1 - (speed - 50) / 30);
      this._startLoop(node, 'Hacheur-arrivee', vol, 120);
      this._pitch(node, 'Hacheur-arrivee', clamp(map(speed, 0, 70, -4, 4), -4, 4));
    }

    // ─── moteurs (30 / 50 / 70), comme la référence ───
    if (speed >= 13) {
      let v;
      if (speed < 20) v = map(speed, 13, 20, 0.05, 1.0);
      else if (speed <= 40) v = 1.0;
      else if (speed <= 45) v = map(speed, 40, 45, 1.0, 0.0);
      else v = 0;
      if (v > 0.01) {
        this._startLoop(node, '30', 0.30 * v, 80);
        this._pitch(node, '30', speed < 20 ? map(speed, 13, 20, -2.5, -2) : map(speed, 20, 40, -2, 2));
      } else this._stopLoop(node, '30');
    } else this._stopLoop(node, '30');

    if (speed >= 40) {
      let v;
      if (speed < 45) v = map(speed, 40, 45, 0.02, 0.5);
      else if (speed < 60) v = 0.5;
      else if (speed <= 65) v = 0.5 * (1 - (speed - 60) / 5);
      else v = 0;
      if (v > 0.01) {
        this._startLoop(node, '50', 0.24 * v, 80);
        this._pitch(node, '50', map(speed, 40, 65, -5, 5));
      } else this._stopLoop(node, '50');
    } else this._stopLoop(node, '50');

    if (speed >= 60) {
      const v = speed < 65 ? (speed - 60) / 5 : 1.0;
      this._startLoop(node, '70', 0.16 * v, 80);
      this._pitch(node, '70', map(speed, 60, 80, -5, 5));
    } else this._stopLoop(node, '70');

    // ─── ponctuels de fin de freinage / d'arrêt ───
    const prev = node.prevSpeed;
    if (prev >= 2 && speed < 2 && !node.finHach) {
      node.finHach = true;
      this.once(node, 'fin_hach', 0.45);
    }
    if (prev > 0.6 && speed < 0.15 && !node.pshitDone) {
      node.pshitDone = true;
      this.once(node, 'pshit', 0.30);
    }
    if (speed > 3) { node.finHach = false; node.pshitDone = false; }

    // ─── desserrage de frein au départ ───
    if (node.lastState === 'DWELL' && t.state === 'RUNNING') this.once(node, 'Desserrage-frein', 0.5);

    // ─── bip 1500 Hz : 0–2 km/h en traction ───
    node.bipActive = speed > 0.05 && speed < 2 && accel > 0.05 && !doors;
    this._bip(node);
    node.prevSpeed = speed;
  }

  detach(node) {
    if (!node) return;
    for (const k in node.loops) {
      try { node.loops[k].src.stop(); } catch (e) { }
    }
    try { if (node.bip) node.bip.osc.stop(); } catch (e) { }
    try { node.out.disconnect(); } catch (e) { }
  }
}
