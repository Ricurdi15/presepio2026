// Tutte le regole e i parametri del gioco in un unico posto.
// Unita': pixel su un canvas logico 1280x720 (scalato automaticamente).
// Coordinate del mondo: x = orizzontale (cresce verso destra), z = altezza sopra la linea base (cresce verso l'alto).

export type PickupShape = 'circle' | 'bird';

export interface PickupDef {
  key: string;          // nome texture (e nome file se aggiungi lo sprite vero)
  color: number;        // colore del placeholder
  points: number;
  elevation: number;    // altezza sopra la superficie: 0 = appoggiato (a terra / su piattaforma), >0 = in aria
  weight: number;       // piu' alto = piu' frequente
  shape: PickupShape;   // forma del placeholder: 'circle' (a terra) o 'bird' (in aria)
  width: number;        // dimensione a schermo
  height: number;
}

export interface ObstacleDef {
  key: string;
  color: number;
  width: number;        // dimensione a schermo
  height: number;       // il player deve saltare piu' in alto di questo valore
  minDifficulty: number; // 0..1: da quando (nella progressione) puo' comparire
}

// Tipi di "pezzi di livello" che il generatore sceglie a caso. Aggiungerne uno = scrivere una voce qui
// + un case in Level.addChunk (level.ts).
export type HazardId = 'obstacles' | 'platforms' | 'pit' | 'stepUp' | 'stepDown' | 'islandPit' | 'stairsUp';

export interface HazardCfg {
  weight: number;         // frequenza relativa
  minDifficulty: number;  // 0..1: da quando puo' comparire
}

// N tipi di oggetti da raccogliere (aggiungine quanti vuoi)
const pickups: PickupDef[] = [
  { key: 'pickup_0', color: 0xffd400, points: 10, elevation: 0,   weight: 1,    shape: 'circle', width: 44, height: 44 },
  { key: 'pickup_1', color: 0x4dc3ff, points: 25, elevation: 140, weight: 0.4,  shape: 'bird',   width: 54, height: 36 }, // in aria
  { key: 'pickup_2', color: 0xff4de6, points: 50, elevation: 0,   weight: 0.15, shape: 'circle', width: 44, height: 44 },
];

// N tipi di ostacoli (aggiungine quanti vuoi). Quelli alti arrivano piu' avanti nella partita.
const obstacles: ObstacleDef[] = [
  { key: 'obstacle_0', color: 0xd93333, width: 65, height: 58,  minDifficulty: 0 },
  { key: 'obstacle_1', color: 0xe68c1a, width: 72, height: 86,  minDifficulty: 0.06 },
  { key: 'obstacle_2', color: 0x8c33b3, width: 50, height: 108, minDifficulty: 0.15 },
];

const hazards: Record<HazardId, HazardCfg> = {
  obstacles: { weight: 3,   minDifficulty: 0 },     // tratto piano con ostacoli e oggetti
  platforms: { weight: 2,   minDifficulty: 0 },     // piattaforme singole sospese (con oggetti)
  pit:       { weight: 2.2, minDifficulty: 0.03 },  // buca
  stepUp:    { weight: 1.2, minDifficulty: 0.06 },   // gradino in salita
  stepDown:  { weight: 1,   minDifficulty: 0.06 },   // gradino in discesa
  stairsUp:  { weight: 0.8, minDifficulty: 0.1 },  // 2-3 gradini consecutivi
  islandPit: { weight: 1.2, minDifficulty: 0.15 },   // buca larga con una piattaforma "isola" in mezzo
};

export const CONFIG = {
  width: 1280,
  height: 720,

  // --- regole ---
  maxLives: 3,
  // punteggio obiettivo: quando lo raggiungi passa la stella cometa. A 850 un giocatore medio ci arriva
  // dopo ~65 s (stima: ~600 punti a 48 s, ~770 a 60 s), quindi a notte gia' fatta
  targetScore: 850,

  // --- giorno -> notte, in frazioni della progressione (0..1) ---
  night: {
    startAt: 0.06,           // fino a qui e' pieno giorno
    fullAt: 0.6,             // da qui in poi e' notte fonda (coincide circa con l'obiettivo e la cometa)
  },

  // --- progressione: la difficolta' d va da 0 a 1 in rampSeconds secondi di gioco ---
  difficulty: {
    rampSeconds: 80,         // dopo 80 secondi la velocita' e' al massimo
    // Densita' di ostacoli e pericoli: arriva al massimo (i valori "end" qui sotto) gia' a questa frazione
    // della progressione. Da li' al 100% cresce solo la velocita', a parita' di ostacoli.
    intensityFullAt: 0.75,
    speedCurve: 1,           // 1 = lineare, >1 = parte piu' piano e accelera dopo
    startSpeed: 560,         // px/s all'inizio
    maxSpeed: 1900,          // px/s al massimo: a questa velocita' vedi un ostacolo ~0.55 s prima di raggiungerlo
    graceSeconds: 2,         // all'inizio solo tratti sicuri, niente pericoli
    // secondi di terreno piano tra un pezzo di livello e il successivo
    restSeconds: { start: 0.9, end: 0.3 },
    // secondi tra uno "slot" di oggetti/ostacoli e il successivo nei tratti piani
    // (un salto corto dura ~0.4-0.5 s: a 0.42 gli ostacoli non si saltano piu' sempre uno per uno,
    //  a volte serve un salto lungo che ne scavalca due)
    slotSeconds: { start: 0.95, end: 0.42 },
    // dopo questo numero di ostacoli di fila c'e' sempre una pausa (uno spazio vuoto lungo breatherSeconds):
    // un errore di tempismo non deve trascinarsi su tutta la serie
    // (2 di fila fino a `from` della progressione, poi 3)
    maxObstacleRun: { early: 2, late: 3, from: 0.75 },
    breatherSeconds: 0.55,
    edgeMarginSeconds: 0.3,  // niente ostacoli a meno di cosi' dall'inizio/fine di un tratto piano
    obstacleChance: { start: 0.6, end: 0.92 },   // probabilita' di ostacolo per slot
    pickupChance: { start: 0.5, end: 0.35 },      // probabilita' di oggetti per slot
    // ostacoli doppi (due attaccati, da superare con un solo salto): compaiono da `from` in poi
    // e la probabilita' sale fino a `chance` al 100% di difficolta'
    doubleObstacle: { from: 0.3, chance: 0.6, gap: 95, maxHeight: 86 },
    // probabilita' di un ostacolo a terra sotto una piattaforma sospesa
    underPlatformChance: { start: 0.5, end: 0.9 },
    // larghezza delle buche espressa come "secondi di volo" necessari per scavalcarle: [min, max]
    // (il salto massimo dura ~0.73 s, quindi 0.55 e' gia' molto impegnativo)
    pitSeconds: { start: [0.25, 0.35] as [number, number], end: [0.34, 0.46] as [number, number] },
    pitMaxPx: 620,           // le buche non si allargano oltre, anche quando la velocita' sale
    islandPx: [170, 300] as [number, number],   // larghezza min/max della piattaforma "isola" tra due buche
  },

  // --- livello ---
  level: {
    baselineY: 580,          // y dello schermo che corrisponde a z = 0
    groundMinTop: 0,         // quota minima/massima del terreno
    groundMaxTop: 200,
    platformThickness: 22,
    // quota delle piattaforme sospese sopra il suolo: il lato inferiore (quota - spessore) deve restare
    // sopra la testa del personaggio (playerSize), il lato superiore sotto l'altezza massima del salto
    platformHeight: { min: 145, max: 175 },
    // urto di fianco contro una piattaforma sospesa: se ai piedi mancano meno di questi px per arrivare
    // al piano della piattaforma non conta come urto (ci si atterra lo stesso)
    platformEdgeTolerance: 10,
    wallHalfWidth: 28,       // mezza larghezza del corpo usata per urtare le pareti dei gradini
    aheadPx: 2200,           // quanto livello genera in anticipo
    stepTolerance: 30,       // gradini piu' bassi di cosi' si salgono da soli; piu' alti = muro
    feetHalfWidth: 34,       // mezza larghezza dell'appoggio dei piedi (le zampe del cammello, ~68 px in tutto)
    deathZ: -200,            // sotto questa quota si e' caduti in una buca
    coyoteTime: 0.08,        // si puo' ancora saltare per un attimo dopo aver lasciato un bordo
    hazards,
  },

  // --- player ---
  playerX: 250,              // posizione fissa sullo schermo (scorre il mondo)
  playerSize: 116,           // altezza dello sprite a schermo (la larghezza segue le proporzioni del frame)
  shadowWidth: 104,          // larghezza dell'ombra sotto il player
  runAnimFps: 10,
  invulnerableTime: 1.5,     // secondi di invulnerabilita' dopo un colpo

  // --- hitbox (rettangoli in x/altezza, ancorati ai piedi) ---
  hitbox: {
    // Due rettangoli, in px a schermo rispetto ai piedi (x = 0 al centro dello sprite, z = 0 a terra):
    // uno per il cammello e uno per il cavaliere. Misurati sullo sprite a playerSize = 116;
    // se cambi playerSize vanno scalati in proporzione. Con `npm run dev` li vedi in verde.
    player: [
      { x0: -40, x1: 44, z0: 0,  z1: 72 },    // cammello (corpo, zampe, testa)
      { x0: -25, x1: 6,  z0: 72, z1: 110 },   // cavaliere
    ],
    obstacleScale: 0.85,       // hitbox ostacoli = 85% dello sprite
    pickupScale: 1,            // hitbox raccoglibili = 100% dello sprite
  },

  // --- salto stile Mario ---
  jumpVelocity: 1040,        // altezza max = v^2 / (2*g) = ~190 px, durata max = 2*v/g = ~0.73 s
  gravity: 2850,
  releaseGravityMultiplier: 3, // rilasci in salita -> salto piu' corto
  jumpBuffer: 0.1,

  pickups,
  obstacles,
};

// Gizmo di sviluppo. 'enabled' e' true solo con `npm run dev` e si spegne da solo nella build.
// Metti enabled: false per disattivarli del tutto, oppure spegni le singole voci.
export const DEBUG = {
  enabled: Boolean(import.meta.env?.DEV),
  hitboxes: true,       // rettangoli (verde player, rosso ostacoli, giallo/azzurro oggetti, bianco = collisione)
  terrain: true,        // linee del terreno (giallo = suolo solido, azzurro = piattaforme) e appoggio dei piedi (viola)
  spriteBounds: false,  // contorno blu degli sprite (per confrontarli con le hitbox)
  stats: true,          // testo con tempo, velocita', difficolta'
};

// Spritesheet di corsa del player: frame tutti uguali, in fila, piedi sul bordo basso della cella.
// Se il file manca si torna da soli al placeholder (o ai frame singoli player_run_N qui sotto).
export const PLAYER_SHEET = {
  key: 'player_run',
  path: '/assets/player_run.png',
  frameWidth: 208,
  frameHeight: 200,
  frames: 6,          // ciclo di galoppo
  jumpFrame: 3,       // frame mostrato in aria (zampe distese)
};

// Sprite veri (opzionali). Chiave -> percorso (i file stanno in /public).
// Cio' che lasci fuori usa il placeholder.
// Esempio: 'player_run_0': '/assets/player_run_0.png'
// I frame di corsa si chiamano player_run_0, player_run_1, ... (ne carica quanti ne trova).
export const ASSET_FILES: Record<string, string> = {
  // 'player_run_0': '/assets/player_run_0.png',
  // 'player_dead':  '/assets/player_dead.png',
  // 'pickup_0':     '/assets/coin.png',
  // 'obstacle_0':   '/assets/rock.png',
  // 'win':          '/assets/win.png',
};
