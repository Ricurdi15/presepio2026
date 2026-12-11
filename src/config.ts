// Tutte le regole e i parametri del gioco in un unico posto.
// Unita': pixel su un canvas logico 1520x720 (scalato automaticamente).
// Coordinate del mondo: x = orizzontale (cresce verso destra), z = altezza sopra la linea base (cresce verso l'alto).

/** Foglio di animazione: frame tutti uguali, in fila. */
export interface SheetDef {
  frameWidth: number;
  frameHeight: number;
  frames: number;
  fps: number;
}

export interface PickupDef {
  key: string;          // nome texture
  path?: string;        // file in /public (assente = texture disegnata dal gioco, come le stelle)
  points: number;
  weight: number;       // piu' alto = piu' frequente
  width: number;        // dimensione a schermo
  height: number;
}

export interface ObstacleDef {
  key: string;
  path: string;
  sheet?: SheetDef;      // se manca e' un'immagine ferma
  width: number;         // dimensione dello sprite a schermo
  height: number;
  // hitbox in px a schermo: larga hitW, alta hitH, spostata di hitDx rispetto al centro dello sprite
  // e sollevata di hitDz rispetto alla sua base. Con `npm run dev` la vedi in rosso.
  hitW: number;
  hitH: number;
  hitDx: number;
  hitDz: number;
  minDifficulty: number; // 0..1: da quando (nella progressione) puo' comparire
  weight: number;        // frequenza relativa
  // nemico volante: quota di volo sopra il suolo, velocita' verso il player (px/s), ondeggiamento su e giu'
  fly?: { z: number; speed: number; bobAmp: number; bobPeriod: number };
  // nemico che carica: corre a terra verso il player (usa fly con quota 0). Compare solo nei tratti piani
  // lunghi e lontano dagli altri nemici (vedi decorate in level.ts)
  runner?: boolean;
}

/** Personaggio giocabile. Le texture si chiamano king_<id>_run e king_<id>_dead. */
export interface CharacterDef {
  id: string;
  name: string;
  run: string;           // spritesheet di corsa (vedi KING_SHEET)
  dead: string;          // immagine di sconfitta
  secret: boolean;       // true = si sblocca raggiungendo l'obiettivo almeno una volta (serve un account)
}

// Tipi di "pezzi di livello" che il generatore sceglie a caso. Aggiungerne uno = scrivere una voce qui
// + un case in Level.addChunk (level.ts).
export type HazardId = 'obstacles' | 'platforms' | 'pit' | 'stepUp' | 'stepDown' | 'islandPit' | 'stairsUp';

export interface HazardCfg {
  weight: number;         // frequenza relativa
  minDifficulty: number;  // 0..1: da quando puo' comparire
}

// Le stelle: gli oggetti normali che danno punti, in tre colori dal meno al piu' prezioso.
// Compaiono a caso sia a terra sia in aria. Sono disegnate dal gioco (vedi BootScene), nello stile della cometa.
const pickups: PickupDef[] = [
  { key: 'star_1', points: 10, weight: 1,    width: 34, height: 34 },   // argento
  { key: 'star_2', points: 25, weight: 0.55, width: 34, height: 34 },   // gialla
  { key: 'star_3', points: 50, weight: 0.24, width: 34, height: 34 },   // arancio
];

export interface GiftDef {
  key: string;
  path: string;
  name: string;         // scritta che compare quando lo raccogli
  width: number;        // dimensione a schermo
  height: number;
}

// I tre doni dei Magi: oggetti speciali, ognuno si raccoglie una volta sola per partita (vedi CONFIG.gift).
const gifts: GiftDef[] = [
  { key: 'gift_oro',     path: '/assets/gift_oro.png',     name: 'ORO',     width: 62, height: 35 },
  { key: 'gift_incenso', path: '/assets/gift_incenso.png', name: 'INCENSO', width: 44, height: 52 },
  { key: 'gift_mirra',   path: '/assets/gift_mirra.png',   name: 'MIRRA',   width: 50, height: 46 },
];

// I nemici. Quelli alti e la gallina arrivano piu' avanti nella partita.
const obstacles: ObstacleDef[] = [
  { key: 'enemy_sheep', path: '/assets/enemy_sheep.png', sheet: { frameWidth: 94, frameHeight: 74, frames: 9, fps: 8 },
    width: 64, height: 50, hitW: 50, hitH: 40, hitDx: 0, hitDz: 0, minDifficulty: 0, weight: 1 },
  { key: 'enemy_shepherd', path: '/assets/enemy_shepherd.png', sheet: { frameWidth: 134, frameHeight: 80, frames: 4, fps: 3 },
    width: 97, height: 58, hitW: 78, hitH: 42, hitDx: 0, hitDz: 0, minDifficulty: 0, weight: 0.8 },
  { key: 'enemy_cactus', path: '/assets/enemy_cactus.png',
    width: 81, height: 100, hitW: 46, hitH: 88, hitDx: -2, hitDz: 0, minDifficulty: 0.06, weight: 1 },
  { key: 'enemy_roman', path: '/assets/enemy_roman.png', sheet: { frameWidth: 116, frameHeight: 150, frames: 8, fps: 8 },
    width: 84, height: 108, hitW: 40, hitH: 98, hitDx: 12, hitDz: 0, minDifficulty: 0.15, weight: 0.8 },
  // la gallina vola piano verso il player ondeggiando: va saltata come gli altri, ma il tempismo cambia
  { key: 'enemy_chicken', path: '/assets/enemy_chicken.png', sheet: { frameWidth: 79, frameHeight: 66, frames: 4, fps: 10 },
    width: 62, height: 52, hitW: 44, hitH: 32, hitDx: 0, hitDz: 9, minDifficulty: 0.2, weight: 0.6,
    fly: { z: 46, speed: 90, bobAmp: 9, bobPeriod: 1.3 } },
  // l'ariete carica: corre incontro al player, quindi arriva prima di quanto sembri
  { key: 'enemy_ram', path: '/assets/enemy_ram.png', sheet: { frameWidth: 118, frameHeight: 97, frames: 4, fps: 12 },
    width: 94, height: 77, hitW: 66, hitH: 50, hitDx: -2, hitDz: 0, minDifficulty: 0.3, weight: 0.5,
    fly: { z: 0, speed: 420, bobAmp: 0, bobPeriod: 1 }, runner: true },
];

// I Re Magi. L'ultimo e' segreto.
export const CHARACTERS: CharacterDef[] = [
  { id: 'melchiorre',  name: 'Melchiorre',  run: '/assets/king_red_run.png',   dead: '/assets/king_red_dead.png',   secret: false },
  { id: 'baldassarre', name: 'Baldassarre', run: '/assets/king_green_run.png', dead: '/assets/king_green_dead.png', secret: false },
  { id: 'gaspare',     name: 'Gaspare',     run: '/assets/king_blue_run.png',  dead: '/assets/king_blue_dead.png',  secret: false },
  { id: 'kevin',       name: 'Kevin',       run: '/assets/king_kevin_run.png', dead: '/assets/king_kevin_dead.png', secret: true },
];

// Spritesheet di corsa dei Re: uguale per tutti (frame in fila, piedi sul bordo basso della cella).
export const KING_SHEET = {
  frameWidth: 208,
  frameHeight: 200,
  frames: 6,          // ciclo di galoppo
  jumpFrame: 3,       // frame mostrato in aria (zampe distese)
  fps: 10,
};

const hazards: Record<HazardId, HazardCfg> = {
  obstacles: { weight: 3,   minDifficulty: 0 },     // tratto piano con ostacoli e oggetti
  platforms: { weight: 2,   minDifficulty: 0 },     // piattaforme singole sospese (con oggetti)
  pit:       { weight: 2.2, minDifficulty: 0.03 },  // buca
  stepUp:    { weight: 1.2, minDifficulty: 0.06 },   // gradino in salita
  stepDown:  { weight: 1,   minDifficulty: 0.06 },   // gradino in discesa
  stairsUp:  { weight: 0.8, minDifficulty: 0.1 },  // 2-3 gradini consecutivi
  islandPit: { weight: 1.2, minDifficulty: 0.15 },   // buca larga con una piattaforma "isola" in mezzo
};

/** Numero letto dall'indirizzo della pagina (es. ?zoom=0.72), solo se sta tra min e max; altrimenti niente. */
function urlNumber(name: string, min: number, max: number): number | null {
  if (typeof location === 'undefined') return null;
  const raw = new URLSearchParams(location.search).get(name);
  const v = raw === null || raw === '' ? NaN : Number(raw);
  return Number.isFinite(v) && v >= min && v <= max ? v : null;
}

export const CONFIG = {
  width: 1520,              // piu' largo del 16:9: riempie meglio lo schermo dei telefoni in orizzontale
  height: 720,

  // --- regole ---
  maxLives: 3,
  // punteggio obiettivo: quando lo raggiungi passa la stella cometa. Con le sole stelle un giocatore medio
  // fa ~600 punti a 48 s e ~770 a 60 s; i tre doni ne aggiungono 400 in un colpo
  targetScore: 1000,

  // --- i tre doni (oro, incenso, mirra) ---
  gift: {
    // Da quale punto della progressione (0..1, lo stesso numero "diff" che si vede in sviluppo) puo' comparire
    // il primo, il secondo e il terzo dono: l'ultimo solo quando il gioco e' ormai al massimo.
    // Ogni dono compare UNA volta sola: se lo manchi e' perso per quella partita.
    appearAt: [0.35, 0.62, 0.8],
    candidateSeconds: 3,     // ogni quanto il livello propone un punto adatto a ospitare un dono
    bonusPoints: 400,        // premio quando li hai tutti e tre
    boostSeconds: 10,        // durata di velocita' extra + invulnerabilita'
    boostSpeed: 1.25,        // moltiplicatore della velocita' durante il premio
  },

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
    maxSpeed: 1900,          // px/s a fine rampa, prima dello scatto finale
    // Scatto finale: negli ultimi secondi della rampa (da `from` al 100%) la velocita' sale di altri `extra` px/s,
    // molto piu' in fretta di prima. Al 100% si corre quindi a maxSpeed + extra (un ostacolo si vede ~0.55 s prima).
    finalSprint: { from: 0.94, extra: 230 },
    // Oltre il 100% la difficolta' continua a salire, senza fine: la velocita' cresce di speedPerSecond px/s ogni
    // secondo (senza tetto), e lo spazio tra i nemici si stringe in slotSeconds secondi fino a slotFloor
    // (sotto ~0.36 s i nemici non si saltano piu' uno per uno, quindi li' si ferma).
    overtime: { speedPerSecond: 8, slotFloor: 0.36, slotSeconds: 60 },
    graceSeconds: 2,         // all'inizio solo tratti sicuri, niente pericoli
    // secondi di terreno piano tra un pezzo di livello e il successivo
    // Curva: coppie [progressione, secondi]. Dal secondo dono (62%) in poi le distanze restano piu' larghe
    // e tornano strettissime solo alla fine, quando la velocita' e' al massimo.
    restSeconds: [[0, 0.9], [0.55, 0.46], [0.9, 0.4], [1, 0.27]] as [number, number][],
    // secondi tra uno "slot" di oggetti/ostacoli e il successivo nei tratti piani
    // (un salto corto dura ~0.4-0.5 s: a 0.42 gli ostacoli non si saltano piu' sempre uno per uno,
    //  a volte serve un salto lungo che ne scavalca due)
    slotSeconds: [[0, 0.95], [0.55, 0.56], [0.9, 0.5], [1, 0.4]] as [number, number][],
    // nella fase delle serie da tre nemici, dopo un nemico il successivo arriva un po' piu' lontano;
    // al 100% questo aiuto sparisce (curva: coppie [progressione, moltiplicatore])
    runSpacing: [[0, 1.12], [0.94, 1.12], [1, 1]] as [number, number][],
    // dopo questo numero di ostacoli di fila c'e' sempre una pausa (uno spazio vuoto lungo breatherSeconds):
    // un errore di tempismo non deve trascinarsi su tutta la serie
    // (2 di fila fino a `from` della progressione, poi 3)
    maxObstacleRun: { early: 2, late: 3, from: 0.75 },
    breatherSeconds: 0.55,
    // Serie di tre nemici: al posto del secondo c'e' una piattaforma sospesa corta, senza nemico sotto
    // (o piattaforma o nemico: a quelle velocita' tutti e due insieme non si schivano). Il bordo fa male come sempre.
    runPlatform: { width: 300, height: 150 },
    edgeMarginSeconds: 0.3,  // niente ostacoli a meno di cosi' dall'inizio/fine di un tratto piano
    obstacleChance: { start: 0.6, end: 0.92 },   // probabilita' di ostacolo per slot
    pickupChance: { start: 0.5, end: 0.35 },      // probabilita' di oggetti per slot
    // Altre stelle, che non dipendono dagli spazi liberi (a velocita' alta quasi ogni spazio ha un nemico, e senza
    // queste le stelle sarebbero pochissime). Ogni coppia start/end vale all'inizio e a difficolta' piena.
    stars: {
      overEnemy: { start: 0.4, end: 0.7 },     // probabilita' di una stella sospesa sopra un nemico (premia il salto)
      between: { start: 0.25, end: 0.65 },     // probabilita' di due stelle a terra a meta' strada verso lo spazio dopo
      row: { start: 3, end: 5 },               // quante stelle in una fila
      breather: 3,                             // stelle nella pausa dopo una serie di nemici (0 = nessuna)
    },
    // ostacoli doppi (due attaccati, da superare con un solo salto): compaiono da `from` in poi
    // e la probabilita' sale fino a `chance` al 100% di difficolta'
    // (solo nemici bassi: hitbox non piu' alta di maxClear; spacing = px di aria tra i due sprite)
    doubleObstacle: { from: 0.3, chance: 0.6, maxClear: 60, spacing: 8 },
    // probabilita' di un ostacolo a terra sotto una piattaforma sospesa
    underPlatformChance: { start: 0.5, end: 0.9 },
    // ...ma solo fino a questo punto della progressione (circa il terzo dono): oltre, a velocita' alta,
    // sotto le piattaforme non c'e' piu' nessun nemico
    underPlatformUntil: 0.8,
    // larghezza delle buche espressa come "secondi di volo" necessari per scavalcarle: [min, max]
    // (il salto massimo dura ~0.73 s, quindi 0.55 e' gia' molto impegnativo)
    pitSeconds: { start: [0.25, 0.35] as [number, number], end: [0.34, 0.46] as [number, number] },
    pitMaxPx: 620,           // le buche non si allargano oltre, anche quando la velocita' sale
    islandPx: [170, 300] as [number, number],   // larghezza min/max della piattaforma "isola" tra due buche
    islandPitScale: 0.85,    // le due buche ai lati dell'isola sono un po' piu' strette delle altre (1 = uguali)
  },

  // --- leggibilita' in velocita' (prova: di norma spenta) ---
  // Quando si corre forte, i trattini dell'erba e le crepe della sabbia passano decine di pixel a fotogramma e
  // diventano uno sfarfallio che stanca gli occhi. Tra `from` e `full` px/s vengono attenuati fino a `max`
  // (0 = restano come sono, 1 = spariscono del tutto). Nemici, stelle e contorni del terreno restano nitidi.
  // Si prova aggiungendo ?calm=0.85 all'indirizzo (anche online); per averla sempre, metti il numero qui in `max`.
  calmTerrain: { from: 1000, full: 1700, max: urlNumber('calm', 0, 1) ?? 0 },

  // --- livello ---
  level: {
    baselineY: 580,          // y dello schermo che corrisponde a z = 0
    groundMinTop: 0,         // quota minima/massima del terreno
    groundMaxTop: 200,
    platformThickness: 22,
    pickupAirElevation: 140, // quota dei doni "in aria" sopra la superficie: si prendono solo saltando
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

  // Urtare di fianco il bordo di una piattaforma sospesa toglie una vita? (false = la si attraversa e basta)
  platformSideHurts: false,

  // --- player ---
  playerX: 330,              // posizione fissa sullo schermo (scorre il mondo)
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
    pickupScale: 1.25,         // hitbox raccoglibili = 125% dello sprite (le stelle sono piccole: un po' di tolleranza)
  },

  // --- salto stile Mario ---
  jumpVelocity: 1040,        // altezza max = v^2 / (2*g) = ~190 px, durata max = 2*v/g = ~0.73 s
  gravity: 2850,
  releaseGravityMultiplier: 3, // rilasci in salita -> salto piu' corto
  jumpBuffer: 0.1,

  pickups,
  gifts,
  obstacles,
};

// Telecamera che si allontana in velocita'. Tra `from` e `full` px/s il mondo (terreno,
// acqua, nemici, personaggio) si rimpicciolisce fino a `min` (1 = nessun effetto). Tutto si sposta di meno pixel
// a fotogramma, quindi a 60 Hz la scia e' piu' corta, e si vede piu' lontano. Cielo, colline e scritte non cambiano.
// Il punto fermo e' ai piedi del personaggio (playerX, baselineY).
// Per provare un altro valore: ?zoom=0.7 nell'indirizzo (anche online); ?zoom=1 la tiene ferma.
export const CAMERA_ZOOM = { from: 900, full: 2130, min: urlNumber('zoom', 0.3, 1) ?? 0.8 };

// Telecamera della Corsa dei cammelli: parte gia' un po' lontana (near, da fermi) e si allontana fino a far
// alla velocita' massima della gara: si vede piu' strada davanti.
export const RACE_ZOOM = { near: 0.86, far: 0.66 };

/** Zona di mondo (in coordinate dello schermo non rimpicciolito) che puo' diventare visibile con la telecamera al massimo. */
const farthest = Math.min(CAMERA_ZOOM.min, RACE_ZOOM.far);
export const VIEW = {
  left: CONFIG.playerX - CONFIG.playerX / farthest,
  right: CONFIG.playerX + (CONFIG.width - CONFIG.playerX) / farthest,
  bottom: CONFIG.level.baselineY + (CONFIG.height - CONFIG.level.baselineY) / farthest,
};

// Scorrimento a pixel interi (prova: di norma spento): il mondo si sposta sempre di un numero intero di pixel, cosi'
// le immagini non vengono ricampionate "a meta' pixel" in modo diverso a ogni fotogramma.
// Si prova aggiungendo ?snap all'indirizzo (anche online).
export const SNAP_PIXELS = typeof location !== 'undefined' && new URLSearchParams(location.search).has('snap');

// Gizmo di sviluppo. 'enabled' e' true solo con `npm run dev` e si spegne da solo nella build.
// Metti enabled: false per disattivarli del tutto, oppure spegni le singole voci.
export const DEBUG = {
  // attivo solo in sviluppo; aggiungi &nodebug all'indirizzo per nasconderlo
  enabled: Boolean(import.meta.env?.DEV) && !(typeof location !== 'undefined' && location.search.includes('nodebug')),
  hitboxes: true,       // rettangoli (verde player, rosso ostacoli, giallo/azzurro oggetti, bianco = collisione)
  terrain: true,        // linee del terreno (giallo = suolo solido, azzurro = piattaforme) e appoggio dei piedi (viola)
  spriteBounds: false,  // contorno blu degli sprite (per confrontarli con le hitbox)
  stats: true,          // testo con tempo, velocita', difficolta'
};

// Altre immagini caricate all'avvio. Chiave (nome texture) -> percorso (i file stanno in /public).
export const ASSET_FILES: Record<string, string> = {
  logo: '/assets/logo.png',              // titolo nella schermata iniziale (e sulla cartolina da condividere)
  comet: '/assets/comet.png',            // stella cometa (disegnata verso sinistra: nel gioco viene specchiata)
  ground_top: '/assets/ground_top.png',      // terreno: striscia su cui si corre (si ripete in orizzontale)
  ground_fill: '/assets/ground_fill.png',    // terreno: riempimento (si ripete in tutte le direzioni)
  ground_left: '/assets/ground_left.png',    // terreno: fianco sinistro (pareti di buche e gradini)
  ground_right: '/assets/ground_right.png',  // terreno: fianco destro
};

// Immagine premio che finisce nella cartolina quando si raggiunge l'obiettivo (qualunque proporzione).
export const PRIZE_IMAGE = '/assets/presepe.png';

/**
 * Indirizzo di un'immagine con in coda la versione della pubblicazione (?v=...). A ogni nuova pubblicazione
 * la versione cambia, quindi il browser riscarica le immagini invece di usare quelle vecchie che ha in memoria.
 * In sviluppo cambia a ogni ricaricamento della pagina.
 */
export const assetUrl = (path: string): string =>
  `${path}?v=${import.meta.env.DEV ? Date.now().toString(36) : __ASSET_VERSION__}`;
