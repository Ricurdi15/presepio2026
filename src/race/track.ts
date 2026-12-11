import { CONFIG } from '../config';
import type { ObstacleDef } from '../config';
import { Level } from '../level';
import type { Surface } from '../level';

// Il percorso della Corsa dei cammelli. E' SEMPRE lo stesso per tutti: viene costruito con numeri "casuali" che
// partono da un seme fisso, quindi a ogni avvio e su ogni dispositivo escono identici.
//
// ATTENZIONE: qualsiasi modifica a questo file (o ai nemici usati qui) cambia il percorso, e i tempi gia' in
// classifica non sarebbero piu' confrontabili. Se lo si cambia, va alzato RACE.track (qui e in server/handlers.js):
// la classifica riparte per il percorso nuovo.

export const RACE = {
  track: 1,                // numero del percorso (vedi sopra)
  seed: 20261368,          // scelto tra tanti per avere un percorso equilibrato (buche, salite e stelle ben distribuite)
  length: 64000,           // px dalla partenza al traguardo
  clearAfterStar: 1050,    // px liberi dopo ogni stella: niente nemici, gradini o buche subito dopo (si arriva lanciati)
  step: 1 / 120,           // la gara e' calcolata sempre a 120 passi al secondo, su qualsiasi schermo

  // --- velocita' (px/s) ---
  cruise: 950,             // a terra il cammello accelera da solo fino a qui
  accel: 420,              // px/s ogni secondo, solo con le zampe a terra (in aria non si accelera)
  drag: 150,               // sopra la velocita' di crociera si rallenta piano, cosi' il turbo dura qualche secondo
  max: 1600,               // tetto assoluto
  min: 450,                // non si scende sotto, neanche dopo un urto
  startSpeed: 450,

  // --- stelle e turbo ---
  starBonus: 40,           // px/s guadagnati toccando una stella
  window: 0.8,             // secondi: la barra si riempie da cosi' prima della stella e si svuota fino a cosi' dopo
  turbo: 430,              // px/s di un turbo perfetto (barra piena); in proporzione se la barra e' meno piena
  goodFill: 0.6,           // da qui in su il turbo e' "buono" e allunga la serie
  streakStep: 0.07,        // ogni turbo buono di fila rende i successivi piu' potenti di cosi' (7%)...
  streakMax: 5,            // ...fino a questo numero di turbo in serie
  startTurbo: 380,         // turbo alla partenza (premuto subito dopo il VIA)
  countdown: 3,            // secondi di conto alla rovescia

  // --- errori ---
  hitSlow: 0.5,            // un nemico: la velocita' viene moltiplicata per questo
  wallSlow: 0.6,           // un gradino preso di petto
  // (una caduta in acqua riporta alla velocita' minima, dopo la buca)
};

export interface TrackObstacle {
  def: ObstacleDef;
  x: number;
  z: number;
}

export interface TrackStar {
  x: number;
  z: number;     // quota della base della stella
  air: boolean;  // sospesa: va presa saltando
}

export interface Track {
  level: Level;
  obstacles: TrackObstacle[];
  stars: TrackStar[];
  length: number;
}

/** Generatore di numeri pseudo-casuali con seme fisso (mulberry32): stessa sequenza ovunque. */
function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

let cached: Track | null = null;

/** Il percorso (costruito una volta sola: e' sempre uguale). */
export function getTrack(): Track {
  if (!cached) cached = buildTrack();
  return cached;
}

export function buildTrack(seed: number = RACE.seed): Track {
  const rnd = seeded(seed);
  const between = (a: number, b: number): number => a + (b - a) * rnd();
  const L = CONFIG.level;
  // solo nemici fermi: quelli che si muovono verso il giocatore renderebbero la gara meno leggibile
  const enemies = CONFIG.obstacles.filter((o) => !o.fly && !o.runner);
  const pick = (): ObstacleDef => enemies[Math.floor(rnd() * enemies.length)];

  const ground: Surface[] = [];
  const platforms: Surface[] = [];
  const obstacles: TrackObstacle[] = [];
  const pits: { x: number; top: number }[] = [];        // centro di ogni buca
  const edges: number[] = [];                           // dove inizia una buca o un gradino in salita (serve un salto)
  const onPlatform: { x: number; z: number }[] = [];    // punti sopra le piattaforme

  // partenza: un lungo tratto piano senza niente
  let x = 1700;
  let top = 0;
  ground.push({ x0: -1200, x1: x, top });

  while (x < RACE.length - 1500) {
    // --- passaggio al tratto successivo: buca, gradino in su, gradino in giu' o niente ---
    const late = x > RACE.length / 2;   // seconda meta': piu' buche e stelle piu' fitte
    const r = rnd();
    if (r < (late ? 0.55 : 0.34)) {
      const w = between(240, 340);
      edges.push(x);
      pits.push({ x: x + w / 2, top });
      x += w;
    } else if (r < (late ? 0.72 : 0.57)) {
      const h = between(45, 90);
      if (top + h <= L.groundMaxTop) {
        top += h;
        edges.push(x);
      } else top = Math.max(L.groundMinTop, top - between(60, 120));
    } else if (r < (late ? 0.84 : 0.72) && top >= 60) {
      top = Math.max(L.groundMinTop, top - between(60, 130));
    }

    // --- tratto piano con nemici e, a volte, una piattaforma sospesa ---
    const len = late ? between(1500, 2500) : between(1800, 3300);   // tratti piu' corti = piu' buche e gradini
    const seg: Surface = { x0: x, x1: Math.min(x + len, RACE.length - 1500), top };
    ground.push(seg);
    const a = seg.x0 + 400;      // niente subito dopo l'inizio del tratto...
    const b = seg.x1 - 450;      // ...ne' a ridosso della fine (lo spazio per la rincorsa)
    let ox = a + between(0, 250);
    let platformHere = rnd() < 0.3 && seg.x1 - seg.x0 > 1900;
    while (ox < b) {
      if (platformHere) {
        // piattaforma sospesa (non fa male, ci si salta sopra): sotto resta libero
        const w = between(190, 280);
        const pTop = top + between(L.platformHeight.min, L.platformHeight.max);
        platforms.push({ x0: ox - w / 2, x1: ox + w / 2, top: pTop });
        onPlatform.push({ x: ox, z: pTop });
        platformHere = false;
      } else if (rnd() < 0.9) {
        obstacles.push({ def: pick(), x: ox, z: top });
      }
      ox += between(820, 1250);
    }
    x = seg.x1;
  }
  // arrivo: piano fino al traguardo e ben oltre (lo spazio per fermarsi)
  ground.push({ x0: x, x1: RACE.length + 4000, top });

  // --- stelle: una ogni 2700-3500 px, appoggiata al punto interessante piu' vicino ---
  const stars: TrackStar[] = [];
  const AIR = L.pickupAirElevation;
  const surfaceAt = (wx: number): Surface | null => ground.find((g) => g.x0 <= wx && g.x1 >= wx) ?? null;
  let sx = 2600;
  let last = -Infinity;
  while (sx < RACE.length - 1200) {
    const near = <T extends { x: number }>(list: T[]): T | null => {
      let best: T | null = null;
      for (const e of list) if (Math.abs(e.x - sx) < 650 && (!best || Math.abs(e.x - sx) < Math.abs(best.x - sx))) best = e;
      return best;
    };
    // nella seconda meta' le stelle sono piu' vicine: a velocita' massima le due finestre del turbo si toccano appena,
    // e la barra passa alla stella dopo appena chiusa quella prima
    const lateStar = sx > RACE.length / 2;
    const minGap = lateStar ? 1900 : RACE.max * RACE.window * 2 + 60;
    // i posti possibili attorno a questo punto, in ordine casuale: si prende il primo che va bene
    const options: TrackStar[] = [];
    const p = near(onPlatform);
    const pit = near(pits);
    const ob = near(obstacles);
    if (p) options.push({ x: p.x, z: p.z, air: false });                               // sopra una piattaforma
    if (pit) options.push({ x: pit.x, z: pit.top + 110, air: true });                  // in mezzo alla buca: si prende saltandola
    if (ob) {
      const clear = ob.def.hitDz + ob.def.hitH;                                        // sopra un nemico: si prende scavalcandolo
      options.push({ x: ob.x, z: ob.z + Math.min(175, Math.max(AIR, clear + 34)), air: true });
    }
    const g = surfaceAt(sx);
    // a terra o sospesa, ma lontana da nemici e bordi
    if (g && sx - g.x0 > 300 && g.x1 - sx > 300 && !obstacles.some((o) => Math.abs(o.x - sx) < 320)) {
      options.push(rnd() < 0.5 ? { x: sx, z: g.top, air: false } : { x: sx, z: g.top + AIR, air: true });
    }
    for (let i = options.length - 1; i > 0; i--) {
      const j = Math.floor(rnd() * (i + 1));
      [options[i], options[j]] = [options[j], options[i]];
    }
    // Subito dopo una stella serve strada libera: niente buche o gradini in salita li' davanti (i nemici in quel
    // tratto vengono tolti piu' sotto). E le finestre del turbo di due stelle non devono sovrapporsi troppo.
    const star = options.find(
      (c) => c.x - last >= minGap && !edges.some((e) => e > c.x + 90 && e < c.x + RACE.clearAfterStar),
    );
    if (star) {
      stars.push(star);
      last = star.x;
      sx = star.x + (lateStar ? between(1950, 2350) : between(2700, 3500));
    } else {
      sx += lateStar ? 150 : 400;
    }
  }

  // via i nemici che starebbero subito dopo una stella
  const free = obstacles.filter((o) => !stars.some((s) => o.x > s.x + 90 && o.x < s.x + RACE.clearAfterStar));
  obstacles.length = 0;
  obstacles.push(...free);

  const level = new Level();
  level.ground = ground;
  level.platforms = platforms;
  return { level, obstacles, stars, length: RACE.length };
}
