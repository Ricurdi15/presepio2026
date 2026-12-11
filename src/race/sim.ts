import { CONFIG } from '../config';
import { objectBox, overlapsAny, playerBoxes } from '../hitbox';
import { newPlayer, respawnAfterFall, stepPlayer } from '../physics';
import type { PlayerState } from '../physics';
import { RACE } from './track';
import type { Track } from './track';

// Il motore della Corsa dei cammelli: niente grafica, solo numeri. Avanza sempre a passi uguali (RACE.step),
// quindi la stessa sequenza di tocchi da' lo stesso identico tempo su qualsiasi dispositivo.

export type RaceEvent =
  | { type: 'jump' }
  | { type: 'star'; index: number }
  | { type: 'turbo'; fill: number; power: number; streak: number; start?: boolean }
  | { type: 'miss'; reason: 'early' | 'nostar' | 'lost' }
  | { type: 'hit'; index: number }
  | { type: 'wall' }
  | { type: 'fall' }
  | { type: 'go' }
  | { type: 'finish'; ms: number };

interface StarState {
  taken: boolean;
  passT: number | null;      // istante in cui il giocatore ha superato la stella
  press: number | null;      // quanto era piena la barra quando e' stato premuto il turbo (null = non premuto)
  closed: boolean;           // turbo gia' assegnato o perso: la stella non conta piu' per la barra
}

export class RaceSim {
  readonly track: Track;
  readonly pl: PlayerState = newPlayer();
  /** Secondi di gara: negativo durante il conto alla rovescia, 0 al VIA. */
  t = -RACE.countdown;
  v = 0;
  streak = 0;
  finished = false;
  finishMs = 0;
  /** Cose successe negli ultimi passi: la scena le legge (suoni, scritte) e svuota l'elenco. */
  events: RaceEvent[] = [];

  private stars: StarState[];
  private hitDone: boolean[];
  private jumpQueued = false;
  private jumpHeld = false;
  private startPress: 'none' | 'early' | 'done' = 'none';
  private nextStar = 0;        // la prima stella non ancora chiusa
  private nextObstacle = 0;    // il primo nemico non ancora superato

  constructor(track: Track) {
    this.track = track;
    this.stars = track.stars.map(() => ({ taken: false, passT: null, press: null, closed: false }));
    this.hitDone = track.obstacles.map(() => false);
    this.pl.x = 0;
  }

  // ---------- comandi ----------
  pressJump(): void {
    if (this.t < 0 || this.finished) return;
    this.jumpQueued = true;
    this.jumpHeld = true;
  }

  releaseJump(): void {
    this.jumpHeld = false;
  }

  /**
   * Tasto turbo. `age` = secondi trascorsi tra il tocco vero e lo stato attuale della gara (di solito pochi
   * millesimi): serve a valutare la barra nell'istante esatto del tocco, non in quello del fotogramma.
   */
  pressTurbo(age = 0): void {
    if (this.finished) return;
    const tPress = this.t - age;
    // --- partenza ---
    if (this.startPress === 'none' && tPress < RACE.window) {
      if (tPress < 0) {
        this.startPress = 'early';          // premuto prima del VIA: niente scatto
        this.events.push({ type: 'miss', reason: 'early' });
      } else {
        this.startPress = 'done';
        const fill = 1 - tPress / RACE.window;
        this.v = Math.min(RACE.max, this.v + RACE.startTurbo * fill);
        this.events.push({ type: 'turbo', fill, power: RACE.startTurbo * fill, streak: this.streak, start: true });
      }
      return;
    }
    if (this.t < 0) return;
    // --- stella ---
    const i = this.activeStar(age);
    if (i < 0) {
      this.events.push({ type: 'miss', reason: 'nostar' });
      return;
    }
    const s = this.stars[i];
    if (s.press !== null) return;           // un solo tentativo per stella
    s.press = this.fillOf(i, age);
    if (s.taken) this.grant(i);             // gia' presa: il turbo parte subito; altrimenti quando la si tocca
  }

  // ---------- la barra ----------
  /** Quanto e' piena la barra per la stella i (0..1), `age` secondi fa. */
  private fillOf(i: number, age = 0): number {
    const s = this.stars[i];
    const sx = this.track.stars[i].x;
    const x = this.pl.x - this.v * age;
    let dt: number;
    if (x < sx) dt = (sx - x) / Math.max(this.v, 1);                       // secondi che mancano
    else dt = s.passT !== null ? Math.max(0, this.t - age - s.passT) : (x - sx) / Math.max(this.v, 1);   // secondi passati
    return Math.max(0, 1 - dt / RACE.window);
  }

  /** La stella a cui si riferisce la barra adesso (-1 = nessuna abbastanza vicina). */
  private activeStar(age = 0): number {
    for (let i = this.nextStar; i < this.stars.length; i++) {
      if (this.stars[i].closed) continue;
      return this.fillOf(i, age) > 0 ? i : -1;
    }
    return -1;
  }

  /** Stato della barra per la grafica. */
  bar(): { fill: number; locked: number | null; air: boolean; taken: boolean } | null {
    if (this.t < RACE.window && this.startPress === 'none') {
      // partenza: la barra sale fino al VIA e poi scende
      const fill = this.t < 0 ? Math.max(0, 1 + this.t / RACE.window) : 1 - this.t / RACE.window;
      return { fill, locked: null, air: false, taken: true };
    }
    const i = this.activeStar();
    if (i < 0) return null;
    const s = this.stars[i];
    return { fill: this.fillOf(i), locked: s.press, air: this.track.stars[i].air, taken: s.taken };
  }

  private grant(i: number): void {
    const s = this.stars[i];
    if (s.closed || s.press === null) return;
    s.closed = true;
    const fill = s.press;
    if (fill >= RACE.goodFill) this.streak = Math.min(RACE.streakMax, this.streak + 1);
    else this.streak = 0;
    const power = RACE.turbo * fill * (1 + RACE.streakStep * Math.max(0, this.streak - 1));
    this.v = Math.min(RACE.max, this.v + power);
    this.events.push({ type: 'turbo', fill, power, streak: this.streak });
  }

  // ---------- un passo di gara ----------
  step(): void {
    const dt = RACE.step;
    const wasCountdown = this.t < 0;
    this.t += dt;
    if (this.t < 0) return;
    if (wasCountdown) {
      this.v = Math.max(this.v, RACE.startSpeed);
      this.events.push({ type: 'go' });
    }
    const pl = this.pl;
    const tr = this.track;

    // velocita': a terra si accelera fino alla crociera; sopra la crociera si perde piano la spinta
    if (this.finished) this.v = Math.max(0, this.v - 900 * dt);
    else if (this.v < RACE.cruise) {
      if (pl.grounded) this.v = Math.min(RACE.cruise, this.v + RACE.accel * dt);
    } else this.v = Math.max(RACE.cruise, this.v - RACE.drag * dt);

    const prevX = pl.x;
    const res = stepPlayer(pl, tr.level, this.v, dt, this.jumpQueued, this.jumpHeld);
    this.jumpQueued = false;
    if (res.jumped) this.events.push({ type: 'jump' });
    if (res.wall && !this.finished) {
      this.v = Math.max(RACE.min, this.v * RACE.wallSlow);
      this.streak = 0;
      this.events.push({ type: 'wall' });
    }
    if (res.fell) {
      respawnAfterFall(pl, tr.level);
      this.v = RACE.min;
      this.streak = 0;
      this.events.push({ type: 'fall' });
    }

    const boxes = playerBoxes(pl.x, pl.z);

    // nemici: rallentano
    while (this.nextObstacle < tr.obstacles.length && tr.obstacles[this.nextObstacle].x < pl.x - 200) this.nextObstacle++;
    for (let i = this.nextObstacle; i < tr.obstacles.length; i++) {
      const o = tr.obstacles[i];
      if (o.x > pl.x + 200) break;
      if (this.hitDone[i]) continue;
      const d = o.def;
      if (overlapsAny(boxes, objectBox({ wx: o.x, z: o.z, hitW: d.hitW, hitH: d.hitH, hitDx: d.hitDx, hitDz: d.hitDz }))) {
        this.hitDone[i] = true;
        if (!this.finished) {
          this.v = Math.max(RACE.min, this.v * RACE.hitSlow);
          this.streak = 0;
          this.events.push({ type: 'hit', index: i });
        }
      }
    }

    // stelle: toccarle da' una piccola spinta e "sblocca" il turbo premuto a tempo
    const k = CONFIG.hitbox.pickupScale;
    for (let i = this.nextStar; i < this.stars.length; i++) {
      const st = tr.stars[i];
      if (st.x > pl.x + 200) break;
      const s = this.stars[i];
      if (!s.taken && !this.finished && overlapsAny(boxes, objectBox({ wx: st.x, z: st.z, hitW: 34 * k, hitH: 34 * k }))) {
        s.taken = true;
        this.v = Math.min(RACE.max, this.v + RACE.starBonus);
        this.events.push({ type: 'star', index: i });
        if (s.press !== null) this.grant(i);
      }
      if (s.passT === null && pl.x >= st.x) s.passT = this.t - (pl.x - st.x) / Math.max(this.v, 1);
      // finestra finita: la stella non conta piu'
      if (!s.closed && s.passT !== null && this.t - s.passT > RACE.window) {
        s.closed = true;
        if (s.press !== null && !s.taken) {
          this.streak = 0;
          this.events.push({ type: 'miss', reason: 'lost' });   // turbo premuto ma stella non presa
        }
      }
    }
    while (this.nextStar < this.stars.length && this.stars[this.nextStar].closed) this.nextStar++;

    // traguardo: il tempo e' quello dell'istante esatto in cui lo si attraversa, non del passo
    if (!this.finished && pl.x >= tr.length) {
      this.finished = true;
      const over = (pl.x - tr.length) / Math.max(pl.x - prevX, 1e-6);   // frazione del passo oltre la linea
      this.finishMs = (this.t - over * dt) * 1000;
      this.events.push({ type: 'finish', ms: this.finishMs });
    }
  }

  /** Stella i ancora da prendere? (per la grafica) */
  starTaken(i: number): boolean {
    return this.stars[i].taken;
  }
}

/** Tempo come m:ss.mmm */
export function formatMs(ms: number): string {
  const total = Math.max(0, Math.round(ms));
  const m = Math.floor(total / 60000);
  const s = Math.floor((total % 60000) / 1000);
  const mm = total % 1000;
  return `${m}:${String(s).padStart(2, '0')}.${String(mm).padStart(3, '0')}`;
}
