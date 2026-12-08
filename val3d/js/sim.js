// ─────────────────────────────────────────────────────────────────────────────
//  sim.js — exploitation automatique (ATO) de la ligne
//  • 5 rames VAL 206 en service commercial
//  • profils de marche à jerk limité (1,3 m/s², 0,55 m/s³)
//  • arrêt précis au repère d'arrêt (tolérance ± 20 cm)
//  • ouverture des portes palières synchronisée avec la rame
//  • rebroussement aux terminus : la rame continue sur le tiroir, s'y arrête,
//    change de sens et repart en sens inverse (comme sur le VAL de Lille)
// ─────────────────────────────────────────────────────────────────────────────
import { VAL206 as V, LINE } from './config.js';
import {
  STATION_X, STATION_HALF, X0, X_END, mergeFactorAt, railYAt, railZAt, headingAt,
  trackOffsetAt,
} from './track.js';

export const DOOR_HALF_WINDOW = 1.6;     // fenêtre de tolérance d'arrêt (m)

export class Train {
  constructor(id, name) {
    this.id = id;
    this.name = name;
    this.x = 0;                 // abscisse du centre de la rame (m)
    this.v = 0;                 // vitesse (m/s)
    this.a = 0;                 // accélération courante (m/s²)
    this.dir = 1;               // +1 = vers l'est (hdv), -1 = vers l'ouest
    this.state = 'RUNNING';     // RUNNING | BRAKING | DWELL | REVERSE | SHUNT | IDLE
    this.doorT = 0;             // 0 fermé → 1 ouvert
    this.doorCommand = 0;
    this.nextStation = null;
    this.timer = 0;
    this.dwellTime = LINE.dwell;
    this.distanceRun = Math.random() * 400;
    this.energy = 0;
    this.odo = 0;
    this.headwayPenalty = 0;
    this.stopTarget = null;
    this.arrivalSpeed = 0;
    this.lastDoorSide = 0;
    this.psdOpen = 0;
    this.reverseStep = 0;
    this.log = [];
  }
  pushLog(msg) {
    this.log.unshift({ t: performance.now(), msg });
    if (this.log.length > 6) this.log.pop();
  }
}

// ─── Profil d'arrêt : vitesse max atteignable en un point ───────────────────
// distance d'arrêt pour une décélération de service + jerk
function brakingDistance(v, decel = V.decel, jerk = V.jerk) {
  // approximation à jerk limité : d ≈ v²/(2a) + v*jerk/(2a²)... on majore
  const tJerk = decel / jerk;
  const vJerk = 0.5 * decel * tJerk;
  if (v <= vJerk) return v * v / (2 * decel) * 0.5 + 0.1;
  const dJerk = (vJerk * vJerk) / (2 * decel) - (v * v - vJerk * vJerk) / (2 * decel) * 0;
  const dfull = (v * v) / (2 * decel);
  return dfull + 0.35; // marge de confort
}

export class Line {
  constructor() {
    this.trains = [];
    this.time = LINE.startHour;
    this.stations = STATION_X.map((x, i) => ({ index: i, x, ...LINE.stations[i] }));
    this.stats = { trains: LINE.fleet, departures: 0, arrivals: 0, reversals: 0, reversed: 0, passengers: 0, incidents: 0 };
    this.occupiedPlatform = new Map();
    this.psd = [];    // état des portes palières par station
    this.stations.forEach((s, i) => this.psd.push({ open: 0, target: 0, timer: 0 }));
  }

  // ─── Création / positionnement initial du parc ──────────────────────────
  spawnFleet() {
    const n = LINE.fleet;
    for (let i = 0; i < n; i++) {
      const t = new Train(i, 'R' + String(i + 1).padStart(2, '0'));
      // répartition des rames le long de la ligne, alternance de sens
      const f = (i + 0.5) / n;
      const span = STATION_X[STATION_X.length - 1] - STATION_X[0];
      const x = STATION_X[0] + f * span + (i % 2 ? 60 : -60);
      t.x = x;
      t.dir = i % 2 === 0 ? 1 : -1;
      t.nextStation = this.pickNext(t);
      t.state = 'RUNNING';
      this.trains.push(t);
    }
  }

  pickNext(t) {
    // station suivante dans le sens de circulation
    if (t.dir > 0) {
      for (const s of this.stations) if (s.x > t.x + 5) return s;
      return { endOfLine: 'E', x: STATION_X[STATION_X.length - 1] + LINE.tailLength - 26, index: this.stations.length };
    } else {
      for (let i = this.stations.length - 1; i >= 0; i--) {
        const s = this.stations[i];
        if (s.x < t.x - 5) return s;
      }
      return { endOfLine: 'W', x: STATION_X[0] - LINE.tailLength + 26, index: -1 };
    }
  }

  // ─── Abscisse d'arrêt à la cible ────────────────────────────────────────
  targetStopX(t) {
    const n = t.nextStation;
    if (!n) return 0;
    if (n.index >= 0 && n.index < this.stations.length) {
      // arrêt à l'aplomb du quai : le centre de la rame est légèrement
      // décalé entre les deux voies (décalage latéral compensé en rendu)
      return n.x;
    }
    return n.x;   // tiroir de rebroussement
  }
  // ─── Décalage latéral de la rame à l'arrêt (deux voies à quai) ─────────
  lateralAt(t) {
    const n = t.nextStation;
    if (!n || n.index < 0 || n.index >= this.stations.length) return [0, 0];
    const side = t.dir > 0 ? 1 : -1;
    const z = trackOffsetAt(n.x, side);
    return [z, 0];
  }

  // ─── Commande de vitesse (ATO) ──────────────────────────────────────────
  stepTrain(t, dt) {
    const vmaxLine = t.state === 'REVERSE' ? 8 : 19.5;      // m/s
    const stopX = this.targetStopX(t);
    const dist = Math.abs(stopX - t.x);
    const dirToTarget = Math.sign(stopX - t.x) || t.dir;
    // la direction de marche peut être inversée en mode rebroussement
    const runDir = (t.state === 'REVERSE' && t.reverseStep >= 2) ? -t.dir : t.dir;

    if (t.state === 'DWELL') {
      t.v = 0; t.a = 0;
      t.timer -= dt;
      // commande des portes : ouverture puis fermeture
      const half = t.dwellTime / 2;
      const elapsed = t.dwellTime - t.timer;
      if (elapsed < LINE.doorOpenTime) t.doorCommand = 1;
      else if (elapsed < half) t.doorCommand = 1;
      else t.doorCommand = 0;
      if (t.timer <= 0) {
        t.doorCommand = 0;
        t.state = 'RUNNING';
        t.nextStation = this.pickNext(t);
        this.stats.departures++;
      }
      return;
    }

    if (t.state === 'SHUNT') {
      // attente dans le tiroir, changement de sens
      t.v = 0;
      t.timer -= dt;
      if (t.timer <= 0) {
        t.dir = -t.dir;
        t.nextStation = this.pickNext(t);
        t.state = 'RUNNING';
        t.pushLog('Rebroussement effectué → sens ' + (t.dir > 0 ? 'Hôtel de Ville' : '4 Cantons'));
        this.stats.reversed++;
      }
      return;
    }

    // ─── garde-fou : repère d'arrêt dépassé (freinage insuffisant) ─────────
    if (dist > 0.4 && Math.sign(stopX - t.x) === -runDir) {
      // la rame s'immobilise et se recale sur le repère : aucun dépassement
      // ne peut dégénérer en dérive hors de la ligne
      t.v = Math.max(0, t.v - V.emergency * dt);
      t.a = -V.emergency;
      t.x += runDir * t.v * dt;
      t.x = Math.max(X0 - 4, Math.min(X_END + 4, t.x));
      if (t.v <= 0.05) {
        t.v = 0; t.a = 0; t.x = stopX;
        this.arrive(t);
      }
      return;
    }
    // ─── marche normale ───
    // vitesse cible : limitation + approche du point d'arrêt
    let vAllow = vmaxLine;
    if (t.state === 'REVERSE') vAllow = 9;      // marche à vue dans l'arrière-gare
    // ralentissement à l'approche d'une station occupée
    const occupied = this.platformOccupant(t);
    // profil d'arrêt
    const dBrake = Math.max(0.01, dist - 0.05);
    const vBrake = Math.sqrt(Math.max(0, 2 * V.decel * dBrake));
    vAllow = Math.min(vAllow, vBrake);
    if (occupied) vAllow = Math.min(vAllow, Math.max(0, Math.sqrt(Math.max(0, 2 * V.decel * (Math.abs(occupied - t.x) - 26)))));
    // limitation à 40 km/h dans les courbes
    const curv = Math.abs(headingAt(t.x + 5) - headingAt(t.x - 5)) / 10;
    if (curv > 0.004) vAllow = Math.min(vAllow, 11);
    // limitation sur les aiguilles
    if (mergeFactorAt(t.x) < 0.999) vAllow = Math.min(vAllow, 9);

    // asservissement vitesse
    let aCmd;
    const dv = vAllow - t.v;
    if (t.v < 0.02 && vAllow > 0.2) {
      aCmd = V.accel;                       // démarrage
    } else if (dv > 0.6) {
      aCmd = V.accel * Math.min(1, dv / 3);
    } else if (dv < -0.05) {
      aCmd = -V.decel * Math.min(1, (-dv) / 1.2 + 0.25);
    } else {
      aCmd = 0;
    }
    // jerk limité (confort)
    const jerk = V.jerk * 1.4;
    aCmd = Math.max(t.a - jerk * dt, Math.min(t.a + jerk * dt, aCmd));
    t.a = aCmd;
    t.v = Math.max(0, t.v + t.a * dt);
    if (t.v > vAllow) t.v = Math.max(0, t.v - V.decel * dt * 1.2);
    t.distanceRun += t.v * dt;
    t.x += runDir * t.v * dt;
    t.odo += t.v * dt;

    // bornes de sécurité (ne doit jamais être atteint)
    t.x = Math.max(X0 - 8, Math.min(X_END + 8, t.x));

    // arrivée (précision d'arrêt du VAL : ±0,30 m)
    if (dist < 0.30 && t.v < 0.35) {
      t.v = 0; t.a = 0; t.x = stopX;
      this.arrive(t);
    }
  }

  // ─── Traitement de l'arrivée au repère (quai ou tiroir) ────────────────
  arrive(t) {
    const n = t.nextStation;
    if (n && n.index >= 0 && n.index < this.stations.length) {
      if (t.state === 'DWELL' || t.state === 'SHUNT') return;
      t.state = 'DWELL';
      t.timer = t.dwellTime;
      t.doorCommand = 1;
      t.lastDoorSide = t.dir > 0 ? 1 : -1;
      this.stats.arrivals++;
      t.pushLog(`Arrêt ${n.name} — ${t.dwellTime.toFixed(0)} s d'échange`);
      this.psd[n.index].target = 1;
      this.psd[n.index].timer = t.dwellTime;
      this.occupiedPlatform.set(n.index, t.id);
    } else {
      if (t.state === 'SHUNT') return;
      // terminus : arrêt dans le tiroir, puis rebroussement
      t.state = 'SHUNT';
      t.timer = LINE.reverseTime;
      t.doorCommand = 0;
      this.stats.reversals++;
      t.pushLog('Arrivée sur le tiroir — rebroussement');
    }
  }

  // ─── Occupant d'une station (protection) ────────────────────────────────
  platformOccupant(t) {
    const n = t.nextStation;
    if (!n || n.index < 0 || n.index >= this.stations.length) return null;
    for (const o of this.trains) {
      if (o === t) continue;
      if (o.state === 'DWELL' && o.nextStation && o.nextStation.index === n.index) {
        return o.x;
      }
    }
    return null;
  }

  step(dt) {
    this.time += dt;
    for (const t of this.trains) this.stepTrain(t, dt);
    // portes palières : état lissé
    for (let i = 0; i < this.psd.length; i++) {
      const p = this.psd[i];
      const target = this.trains.some(t => t.nextStation && t.nextStation.index === i && t.state === 'DWELL') ? 1 : 0;
      p.open += (target - p.open) * Math.min(1, dt * 1.5);
      if (target === 0 && p.open < 0.01) p.open = 0;
      if (target === 1 && p.open > 0.99) p.open = 1;
    }
  }

  // ─── Informations pour l'affichage ──────────────────────────────────────
  trainInfo(t) {
    const n = t.nextStation;
    return {
      name: t.name,
      state: t.state,
      speedKmh: t.v * 3.6,
      next: n ? (n.name || (n.endOfLine === 'E' ? 'Terminus Est' : 'Terminus Ouest')) : '—',
      distance: n ? Math.abs(n.x - t.x) : 0,
      doors: t.doorCommand,
      dir: t.dir,
      x: t.x,
    };
  }
}
