// ─────────────────────────────────────────────────────────────────────────────
//  config.js — Données techniques réelles & configuration de la ligne
//  VAL 206 — Matra Transport / CIMT (1983) — Métro de Lille
//  Sources : fiche technique VAL 206 (RAIL21), Wikipédia (VAL 206, Ligne 1 Lille),
//  documentation Matra (guideway, bogies mono-essieu, portes 1,30 m).
// ─────────────────────────────────────────────────────────────────────────────

// ─── Matériel roulant : VAL 206 ──────────────────────────────────────────────
export const VAL206 = {
  emergency: 2.6,          // décélération de sécurité (m/s²)
  // Dimensions hors-tout de la rame (2 motrices accouplées)
  trainLength:      25.84,   // m, hors-tout rame
  trainWidth:        2.06,   // m — d'où le nom « 206 »
  trainHeight:       3.25,   // m au-dessus du rail
  carLength:        12.695,  // m, longueur d'une motrice (hors attelage)
  carGap:            0.45,   // m, espace entre les deux caisses
  bodyLength:       12.40,   // m, longueur de caisse utile
  halfBody:          6.20,   // m
  halfWidth:         1.03,   // m

  // Plancher / quais
  floorHeight:       0.95,   // m au-dessus du rail (= hauteur de quai)
  bodyBottom:        0.72,   // m, bas de caisse
  skirtBottom:       0.45,   // m, bas de jupe
  roofFlatTop:       3.25,   // m
  roofShoulder:      2.90,   // m, naissance du galbe de toit
  interiorWidth:     1.96,   // m
  interiorHeight:    2.045,  // m
  ceilingHeight:     2.98,   // m (2,03 m au-dessus du plancher)

  // Portes voyageurs : 3 par caisse et par face (12 au total sur la rame)
  doorWidth:         1.30,   // m
  doorHeight:        1.90,   // m
  doorCenters:      [-3.80, 0, 3.80], // m depuis le centre de la caisse
  doorsPerSidePerCar: 3,
  doorsTotal:        12,

  // Fenêtres (grandes baies du VAL 206)
  windowSill:        1.72,   // m
  windowTop:         2.74,   // m
  sideWindowWidth:   1.50,   // m entre portes
  endWindowWidth:    1.30,   // m aux extrémités de caisse
  frontWindowWidth:  1.05,   // m, baie avant côté salle

  // Bogies : 4 mono-essieux par rame (2 par caisse)
  bogieCenters:      10.00,  // m, entraxe des bogies d'une caisse
  halfBogieBase:      5.00,  // m
  tyreDiameter:      0.472,  // m (pneu gonflé à 11,5 bar)
  wheelRadius:       0.236,
  tyreWidth:         0.22,
  guideWheelRadius:  0.16,
  trackGauge:        1.81,   // m, entraxe des pistes de roulement
  halfGauge:         0.905,

  // Voie : béton + rails de guidage latéraux
  beamWidth:         0.27,   // m
  beamThickness:     0.14,   // m
  beamLength:        5.20,   // m
  guideRailHeight:   0.14,   // HEB 140
  guideRailTop:      0.20,   // m au-dessus de la piste de roulement
  guideRailOffset:   1.115,  // m depuis l'axe de la voie
  trackCant:         0.0,

  // Performances (fiche technique)
  maxSpeed:          80,     // km/h
  cruiseSpeed:       70,     // km/h en service commercial
  accel:             1.3,    // m/s²
  decel:             1.3,    // m/s²
  emergDecel:        1.5,    // m/s²
  jerk:              0.55,   // m/s³ (confort ATO)
  power:             480,    // kW (4 × 120 kW)
  massEmpty:         30500,  // kg
  capacity:          208,    // voyageurs en charge exceptionnelle
  seats:             40,
  voltage:           750,    // V DC (frotteur sur rail latéral)

  // Livrée Transpole / Ilévia (relevée sur le sprite 2D TRAIN.png)
  colors: {
    body:      0xd3d5d1, // blanc cassé de caisse
    bodyDark:  0xc2c4c0,
    green:     0x184720, // vert bouteille
    red:       0xbe3533, // rouge signal
    yellow:    0xd4be46, // jaune signal
    skirt:     0x464949, // gris jupe
    underframe:0x333535,
    roof:      0xc9cbc7,
    roofDark:  0x9fa19d,
    bogie:     0x3a3c3c,
    wheel:     0x2b2c2c,
    tyre:      0x1e1f20,
    glass:     0x1a2530,
    glassTint: 0x2b3a45,
    frame:     0x1b1c1d,
    stainSteel:0x9fa3a3,
    doorSteel: 0x8d9192,
    interiorWall: 0xdedbd2,
    ceiling:   0xf0efe9,
    floor:     0x7f8489,
    seatTeal:  0x6f9a9b, // banquettes bleu-vert du VAL 206
    seatTeal2: 0x5d8788,
    pole:      0xb9bdbd,
    handle:    0x2571a8,
    redLed:    0xc8322c,
  },
};

// ─── Signalisation / exploitation ────────────────────────────────────────────
export const LINE = {
  name: 'Ligne 1',
  from: '4 Cantons – Stade Pierre-Mauroy',
  to:   'Villeneuve-d’Ascq Hôtel de Ville',
  // Stations (dans l'ordre réel de la ligne 1 entre les deux terminus)
  stations: [
    { id: '4c',    key: '4c',    name: '4 Cantons',           subtitle: 'Stade Pierre-Mauroy',  theme: 'verriere',  elev: 0,    platformLen: 30.0 },
    { id: 'ctsci', key: 'ctsci', name: 'Cité Scientifique',   subtitle: 'Professeur Gabillard',  theme: 'verriere',  elev: 0,    platformLen: 30.0 },
    { id: 'triolo',key: 'triolo',name: 'Triolo',              subtitle: 'Villeneuve-d’Ascq',     theme: 'mosaique',  elev: 2.4,  platformLen: 30.0 },
    { id: 'hdv',   key: 'hoteldeville', name: 'Villeneuve-d’Ascq', subtitle: 'Hôtel de Ville', theme: 'souterrain', elev: -14.0, platformLen: 30.0 },
  ],
  // Distances commerciales entre stations (m) — ordre de grandeur réel (~720 m)
  interstation: [880, 780, 860],
  // Longueur du tiroir de rebroussement (arrière-gare) derrière chaque terminus
  tailLength: 190,
  throatLength: 44,          // m, zone d'aiguillage entre quais et tiroir
  platformLength: 30.0,      // m (26 m de rame + marge)
  trackSpacing: 6.20,        // m entre axes des deux voies (quai central de 2,45 m)
  trackSpacingTunnel: 8.20,  // m dans les stations souterraines (quais latéraux)
  // Vitesse d'exploitation
  cruise: 17.5,              // m/s  (63 km/h ~ service VAL)
  dwell: 22,
  reverseTime: 26,           // s, rebroussement au terminus
  doorOpenTime: 2.2,         // s
  doorCloseTime: 2.6,        // s
  fleet: 5,
  startHour: 5 * 3600 + 32 * 60,
};

// ─── Réglages de rendu / caméra ──────────────────────────────────────────────
export const GFX = {
  tunnelWidth: 7.6,
  tunnelHeight: 5.0,
  tunnelLightSpacing: 9,
  viaductHeight: 8.0,
  shadowMapSize: 2048,
};

export const toRad = d => d * Math.PI / 180;
export const kmh = ms => ms * 3.6;
export const ms = kh => kh / 3.6;
