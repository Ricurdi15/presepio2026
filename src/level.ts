// Generatore del livello (terreno + piattaforme + oggetti). Nessuna dipendenza da Phaser:
// si puo' testare da solo. Tutto in coordinate del mondo (x = px, z = altezza dalla linea base).
import { CAMERA_ZOOM, CONFIG } from './config';
import type { HazardId, ObstacleDef, PickupDef } from './config';

const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

/** Valore di una curva fatta di coppie [progressione, valore], con passaggi graduali tra una coppia e l'altra. */
function curve(points: [number, number][], d: number): number {
  if (d <= points[0][0]) return points[0][1];
  for (let i = 1; i < points.length; i++) {
    const [d1, v1] = points[i];
    if (d <= d1) {
      const [d0, v0] = points[i - 1];
      return lerp(v0, v1, (d - d0) / (d1 - d0));
    }
  }
  return points[points.length - 1][1];
}
const rand = (a: number, b: number): number => a + Math.random() * (b - a);
const randInt = (a: number, b: number): number => Math.floor(rand(a, b + 1));

/** Superficie orizzontale: da x0 a x1 alla quota `top`. */
export interface Surface {
  x0: number;
  x1: number;
  top: number;
  help?: boolean;   // piattaforma di aiuto sopra una serie di tre nemici
}

export interface Spawn {
  kind: 'obstacle' | 'pickup';
  wx: number;
  z: number;               // z della base dell'oggetto
  air?: boolean;           // dono sospeso in aria (serve solo ai gizmo)
  obstacle?: ObstacleDef;
  pickup?: PickupDef;
  special?: boolean;       // qui va uno dei tre doni (se ne mancano ancora), non una stella
}

/** Stima di difficolta' e velocita' al momento (t, in secondi di gioco) in cui il player arrivera' in un punto. */
export interface Pace {
  t: number;
  d: number;       // progressione 0..1 (guida la velocita' e sblocca i tipi di pericolo)
  over: number;    // secondi giocati oltre il 100% della progressione (0 prima)
  k: number;       // intensita' 0..1 (guida la densita' di ostacoli): arriva a 1 prima di d
  speed: number;
}
export type PaceFn = (wx: number) => Pace;

export function paceAtTime(t: number): Pace {
  const D = CONFIG.difficulty;
  const d = Math.min(1, Math.max(0, t / D.rampSeconds));
  const k = Math.min(1, d / D.intensityFullAt);
  const F = D.finalSprint;
  const sprint = Math.min(1, Math.max(0, (d - F.from) / (1 - F.from)));
  const over = Math.max(0, t - D.rampSeconds);
  const speed = lerp(D.startSpeed, D.maxSpeed, Math.pow(d, D.speedCurve)) + F.extra * sprint + D.overtime.speedPerSecond * over;
  return { t, d, k, over, speed: speed * SPEED_SCALE };
}

export class Level {
  /** Terreno solido (dal bordo alto fino in fondo allo schermo): ha anche pareti laterali. */
  ground: Surface[] = [];
  /** Piattaforme sospese "a senso unico": ci atterri da sopra, ci passi attraverso da sotto. */
  platforms: Surface[] = [];

  private genX = 0;
  private genTop = 0;
  private last: HazardId | null = null;
  private nextGiftT = 0;   // secondo di gioco del prossimo punto adatto a un dono

  reset(startX: number): void {
    this.nextGiftT = CONFIG.gift.appearAt[0] * CONFIG.difficulty.rampSeconds;
    this.ground = [];
    this.platforms = [];
    this.last = null;
    this.genTop = 0;
    this.ground.push({ x0: startX - 800, x1: startX + 900, top: 0 });
    this.genX = startX + 900;
  }

  get generatedUntil(): number {
    return this.genX;
  }

  generateUntil(limit: number, pace: PaceFn): Spawn[] {
    const out: Spawn[] = [];
    while (this.genX < limit) this.addChunk(pace, out);
    // a intervalli regolari uno degli oggetti raccoglibili viene segnato come possibile "dono"
    // (se poi lo diventa davvero lo decide la partita: dipende da quanti ne hai gia' raccolti)
    for (const sp of out) {
      if (sp.kind !== 'pickup') continue;
      const t = pace(sp.wx).t;
      if (t >= this.nextGiftT) {
        sp.special = true;
        this.nextGiftT = t + CONFIG.gift.candidateSeconds;
      }
    }
    return out;
  }

  prune(minX: number): void {
    this.ground = this.ground.filter((g) => g.x1 > minX);
    this.platforms = this.platforms.filter((p) => p.x1 > minX);
  }

  // ======================= query per la fisica =======================

  /** Quota della superficie su cui poggiano i piedi (null = vuoto). Il suolo si "sale" da solo fino a stepTol. */
  supportTop(x0: number, x1: number, z: number, stepTol: number): number | null {
    let best: number | null = null;
    for (const g of this.ground) {
      if (g.x1 > x0 && g.x0 < x1 && g.top <= z + stepTol && (best === null || g.top > best)) best = g.top;
    }
    for (const p of this.platforms) {
      if (p.x1 > x0 && p.x0 < x1 && p.top <= z + 0.5 && (best === null || p.top > best)) best = p.top;
    }
    return best;
  }

  /** Parete: il suolo piu' alto che tocca [x0,x1] e supera i piedi di piu' della tolleranza. */
  wallTop(x0: number, x1: number, z: number, stepTol: number): number | null {
    let best: number | null = null;
    for (const g of this.ground) {
      if (g.x1 > x0 && g.x0 < x1 && g.top > z + stepTol && (best === null || g.top > best)) best = g.top;
    }
    return best;
  }

  /**
   * Urto di fianco contro una piattaforma sospesa: una delle hitbox del player (boxes, relative ai piedi)
   * ha superato in questo passo il bordo sinistro della piattaforma mentre era all'altezza del suo spessore.
   * Da sotto si continua a passare: conta solo l'ingresso dal bordo.
   */
  platformSideHit(
    prevX: number,
    x: number,
    z: number,
    boxes: readonly { x1: number; z0: number; z1: number }[],
  ): boolean {
    const thick = CONFIG.level.platformThickness;
    const tol = CONFIG.level.platformEdgeTolerance;
    for (const p of this.platforms) {
      for (const b of boxes) {
        const crossed = prevX + b.x1 <= p.x0 && x + b.x1 > p.x0;
        if (crossed && z + b.z0 < p.top - tol && z + b.z1 > p.top - thick) return true;
      }
    }
    return false;
  }

  /** Atterraggio: superficie piu' alta attraversata dai piedi scendendo da prevZ a newZ. */
  landingTop(x0: number, x1: number, prevZ: number, newZ: number, stepTol: number): number | null {
    let best: number | null = null;
    for (const g of this.ground) {
      if (g.x1 > x0 && g.x0 < x1 && g.top <= prevZ + stepTol && g.top >= newZ && (best === null || g.top > best)) best = g.top;
    }
    for (const p of this.platforms) {
      if (p.x1 > x0 && p.x0 < x1 && p.top <= prevZ + 0.5 && p.top >= newZ && (best === null || p.top > best)) best = p.top;
    }
    return best;
  }

  /** Primo tratto di suolo che inizia dopo x (serve per il respawn dopo una caduta). */
  firstGroundAfter(x: number): Surface | null {
    let best: Surface | null = null;
    for (const g of this.ground) {
      if (g.x0 > x && (best === null || g.x0 < best.x0)) best = g;
    }
    return best;
  }

  // ======================= generazione =======================

  private addChunk(pace: PaceFn, out: Spawn[]): void {
    const D = CONFIG.difficulty;
    const L = CONFIG.level;
    const p = pace(this.genX);
    const grace = p.t < D.graceSeconds;
    const id = this.pickHazard(p, grace);
    this.last = id;

    // terreno piano prima di ogni pezzo: lo spazio per prendere la rincorsa
    const rest = curve(D.restSeconds, p.d) * p.speed * rand(0.85, 1.25);

    switch (id) {
      case 'obstacles': {
        this.emitFlat(rest + p.speed * rand(2.0, 3.4), p, !grace, out);
        break;
      }
      case 'platforms': {
        const seg = this.pushFlat(rest + p.speed * rand(1.4, 2.2) + 300);
        this.addPlatforms(seg, p, !grace, out);
        break;
      }
      case 'pit': {
        this.emitFlat(rest, p, false, out);
        const w = this.pitWidth(p);
        this.birdsOverGap(this.genX, w, this.genTop, out);
        this.genX += w;
        break;
      }
      case 'stepUp': {
        this.emitFlat(rest, p, false, out);
        const h = rand(40, 95);
        if (this.genTop + h <= L.groundMaxTop) this.genTop += h;
        else this.genTop = Math.max(L.groundMinTop, this.genTop - h);
        break;
      }
      case 'stepDown': {
        this.emitFlat(rest, p, false, out);
        this.genTop = Math.max(L.groundMinTop, this.genTop - rand(50, 140));
        break;
      }
      case 'stairsUp': {
        this.emitFlat(rest, p, false, out);
        const n = randInt(2, 3);
        for (let i = 0; i < n; i++) {
          const h = rand(45, 65);
          if (this.genTop + h > L.groundMaxTop) break;
          this.genTop += h;
          if (i < n - 1) this.emitFlat(Math.max(170, p.speed * 0.5), p, false, out);
        }
        break;
      }
      case 'islandPit': {
        this.emitFlat(rest, p, false, out);
        this.genX += this.pitWidth(p) * D.islandPitScale;
        const w = Math.min(D.islandPx[1], Math.max(D.islandPx[0], p.speed * 0.2));
        this.platforms.push({ x0: this.genX, x1: this.genX + w, top: this.genTop });
        const def = this.pickPickup();
        if (def) out.push({ kind: 'pickup', wx: this.genX + w / 2, z: this.genTop, pickup: def });
        this.genX += w;
        this.genX += this.pitWidth(p) * D.islandPitScale;
        break;
      }
    }
  }

  // (ONLY_STEPS: vedi in fondo al file)
  private pickHazard(p: Pace, grace: boolean): HazardId {
    const hz = CONFIG.level.hazards;
    const cand: { id: HazardId; weight: number }[] = [];
    for (const id of Object.keys(hz) as HazardId[]) {
      const cfg = hz[id];
      if (ONLY_STEPS) {
        if (!/^(step|stairs)/.test(id)) continue;
      } else {
        if (p.d < cfg.minDifficulty) continue;
        if (grace && id !== 'obstacles' && id !== 'platforms') continue;
      }
      let w = cfg.weight;
      if (id === this.last) w *= 0.4;                                   // meno ripetizioni
      if (id === 'stepUp' && this.genTop > 120) w *= 0.2;               // se sei gia' in alto, meno salite
      if (id === 'stairsUp' && this.genTop > 100) w = 0;
      if (id === 'stepDown') w = this.genTop < 50 ? 0 : w * (1 + this.genTop / 80);  // se sei in alto, scendi
      if (w > 0) cand.push({ id, weight: w });
    }
    return this.weighted(cand)?.id ?? 'obstacles';
  }

  private pitWidth(p: Pace): number {
    const a = CONFIG.difficulty.pitSeconds;
    const sec = rand(lerp(a.start[0], a.end[0], p.k), lerp(a.start[1], a.end[1], p.k));
    return Math.min(CONFIG.difficulty.pitMaxPx, Math.max(110, p.speed * sec));
  }

  private pushFlat(len: number): Surface {
    const seg: Surface = { x0: this.genX, x1: this.genX + len, top: this.genTop };
    this.ground.push(seg);
    this.genX += len;
    return seg;
  }

  private emitFlat(len: number, p: Pace, withObstacles: boolean, out: Spawn[]): void {
    this.decorate(this.pushFlat(len), p, withObstacles, out);
  }

  /** Riempie un tratto piano con ostacoli e oggetti, a distanza di sicurezza dai bordi. */
  private decorate(seg: Surface, p: Pace, withObstacles: boolean, out: Spawn[]): void {
    const D = CONFIG.difficulty;
    const margin = p.speed * D.edgeMarginSeconds;
    const a = seg.x0 + margin;
    const b = seg.x1 - margin;
    if (b - a < 80) return;

    // oltre il 100% lo spazio tra i nemici continua a stringersi piano, fino al minimo ancora giocabile
    const O = D.overtime;
    const slot = curve(D.slotSeconds, p.d);
    const spacing = p.speed * (p.over > 0 ? lerp(slot, Math.min(slot, O.slotFloor), Math.min(1, p.over / O.slotSeconds)) : slot);
    const pObs = !withObstacles ? 0 : ONLY_RUNS ? 1 : lerp(D.obstacleChance.start, D.obstacleChance.end, p.k);
    const pPick = lerp(D.pickupChance.start, D.pickupChance.end, p.k);
    const ST = D.stars;
    const pOver = lerp(ST.overEnemy.start, ST.overEnemy.end, p.k);
    const pBetween = lerp(ST.between.start, ST.between.end, p.k);
    const rowCount = Math.round(lerp(ST.row.start, ST.row.end, p.k));
    const GAP = 58;   // distanza tra due stelle vicine
    const avail = CONFIG.obstacles.filter((o) => o.minDifficulty <= p.d);
    const AIR = CONFIG.level.pickupAirElevation;

    let x = a + rand(0, spacing * 0.4);
    let run = 0;   // ostacoli di fila
    let runXs: number[] = [];   // dove sono gli ostacoli della serie in corso
    let lastObs = -Infinity;    // ultimo ostacolo messo in questo tratto
    let slotFrom = 0;           // dove iniziano, in `out`, le cose messe nello spazio precedente (nemico, doppio, stella)
    const still = avail.filter((o) => !o.runner);
    const maxRun = p.d >= D.maxObstacleRun.from ? D.maxObstacleRun.late : D.maxObstacleRun.early;
    while (x < b) {
      if (run >= maxRun) {
        run = 0;
        runXs = [];
        // la pausa dopo una serie: qualche stella a terra, al centro dello spazio vuoto
        const pause = p.speed * D.breatherSeconds;
        const def = ST.breather > 0 && x + pause * 0.5 < b ? this.pickPickup() : null;
        if (def) {
          const x0 = x - spacing * 0.5 + pause * 0.5 - ((ST.breather - 1) * GAP) / 2;
          for (let k = 0; k < ST.breather; k++) out.push({ kind: 'pickup', wx: x0 + k * GAP, z: seg.top, pickup: def });
        }
        x += pause;
        continue;
      }
      let afterEnemy = false;   // in questo spazio c'e' un nemico fermo
      const r = Math.random();
      if (r < pObs && avail.length > 0) {
        let ob = ONLY_RAM ? (avail.find((o) => o.runner) ?? this.weighted(avail)!) : this.weighted(avail)!;
        if (ob.runner && ob.fly) {
          // Il nemico che carica parte quando entra nello schermo e corre incontro al player: lo incontra
          // prima del punto in cui e' stato messo (di `travel` px). Attorno a quel punto serve terreno piano e
          // libero: se serve lo si sposta piu' avanti, lasciando vuoto lo spazio prima; se il tratto non basta, niente.
          // distanza a cui entra in vista con la telecamera del Classic al massimo
          const seen = (CONFIG.width - CONFIG.playerX) / CAMERA_ZOOM.min + 60;
          const travel = (ob.fly.speed * seen) / (p.speed + ob.fly.speed);
          const at = Math.max(x, lastObs + spacing * 1.4 + travel, seg.x0 + margin + 200 + travel);
          if (at < b) {
            out.push({ kind: 'obstacle', wx: at, z: seg.top, obstacle: ob });
            lastObs = at;
            run = 0;
            runXs = [];
            x = at + spacing * rand(0.85, 1.15);
            continue;
          }
          if (still.length === 0) {
            x += spacing * rand(0.85, 1.15);
            continue;
          }
          ob = this.weighted(still)!;
        }
        run++;
        runXs.push(x);
        if (run === 3) {
          // terzo di fila: il secondo lascia il posto a una piattaforma (o piattaforma o nemico, non tutti e due)
          out.length = slotFrom;
          this.addRunPlatform(runXs[1], seg.top, out);
        }
        slotFrom = out.length;
        lastObs = x;
        out.push({ kind: 'obstacle', wx: x, z: seg.top, obstacle: ob });
        // a difficolta' alta, a volte un secondo ostacolo subito dietro: si superano con un solo salto lungo
        const dbl = D.doubleObstacle;
        if (p.k > dbl.from && Math.random() < dbl.chance * ((p.k - dbl.from) / (1 - dbl.from))) {
          const low = avail.filter((o) => !o.fly && o.hitH <= dbl.maxClear);
          const second = ob.fly ? null : this.weighted(low);
          if (second) {
            const gap = (ob.width + second.width) / 2 + dbl.spacing;   // i due sprite non si sovrappongono
            if (x + gap < b) {
              out.push({ kind: 'obstacle', wx: x + gap, z: seg.top, obstacle: second });
              lastObs = x + gap;
            }
          }
        }
        // a volte un dono sospeso sopra il nemico: premia il salto
        afterEnemy = true;
        if (Math.random() < pOver) {
          const gift = this.pickPickup();
          const clear = (ob.fly?.z ?? 0) + ob.hitDz + ob.hitH;   // altezza da superare
          if (gift) out.push({ kind: 'pickup', air: true, wx: x, z: seg.top + Math.min(175, Math.max(AIR, clear + 34)), pickup: gift });
        }
      } else if (r < pObs + pPick) {
        run = 0;
        runXs = [];
        // fila di tre doni uguali: a terra oppure in aria (da prendere con un salto)
        const def = this.pickPickup();
        const air = Math.random() < 0.3;
        if (def) for (let k = 0; k < rowCount; k++) out.push({ kind: 'pickup', air, wx: x + k * GAP, z: seg.top + (air ? AIR : 0), pickup: def });
      }
      else {
        run = 0;
        runXs = [];
      }
      const step = spacing * rand(0.85, 1.15) * (run > 0 && maxRun >= 3 ? curve(D.runSpacing, p.d) : 1);
      // dopo un nemico, a volte due stelle a terra a meta' strada: si prendono atterrando dal salto
      if (afterEnemy && x + step * 0.5 < b && Math.random() < pBetween) {
        const def = this.pickPickup();
        if (def) for (const dx of [-GAP / 2, GAP / 2]) out.push({ kind: 'pickup', wx: x + step * 0.5 + dx, z: seg.top, pickup: def });
      }
      x += step;
    }
  }

  /** Tre nemici di fila: al posto del secondo, una piattaforma sospesa corta con una stella sopra (vedi runPlatform in config). */
  private addRunPlatform(second: number, ground: number, out: Spawn[]): void {
    const R = CONFIG.difficulty.runPlatform;
    const top = ground + R.height;
    this.platforms.push({ x0: second - R.width / 2, x1: second + R.width / 2, top, help: true });
    const def = this.pickPickup();
    if (def) out.push({ kind: 'pickup', wx: second, z: top, pickup: def });
  }

  /** Piattaforme singole sospese sopra un tratto piano; a volte con un ostacolo sotto. */
  private addPlatforms(seg: Surface, p: Pace, withObstacles: boolean, out: Spawn[]): void {
    const thickness = CONFIG.level.platformThickness;
    const H = CONFIG.level.platformHeight;
    const n = p.d >= 0.4 && seg.x1 - seg.x0 > 900 ? 2 : 1;
    let x = seg.x0 + Math.max(220, p.speed * 0.7);
    let h = rand(H.min, (H.min + H.max) / 2);

    for (let i = 0; i < n; i++) {
      const w = rand(170, 300);
      if (x + w > seg.x1 - Math.max(150, p.speed * 0.4)) break;
      const top = seg.top + h;
      this.platforms.push({ x0: x, x1: x + w, top });

      // oggetti appoggiati sulla piattaforma
      const def = this.pickPickup();
      if (def) {
        const cnt = Math.max(2, Math.floor(w / 66));
        for (let k = 0; k < cnt; k++) out.push({ kind: 'pickup', wx: x + (w * (k + 0.5)) / cnt, z: top, pickup: def });
      }

      // ostacolo basso sotto la piattaforma (passi sopra o ci salti sopra)
      const U = CONFIG.difficulty.underPlatformChance;
      if (withObstacles && p.d > 0.1 && p.d < CONFIG.difficulty.underPlatformUntil && Math.random() < lerp(U.start, U.end, p.k)) {
        const low = CONFIG.obstacles.filter((o) => o.minDifficulty <= p.d && !o.fly && o.height <= h - thickness - 5);
        const ob = this.weighted(low);
        if (ob) out.push({ kind: 'obstacle', wx: x + w / 2, z: seg.top, obstacle: ob });
      }

      x += w + p.speed * rand(0.28, 0.4);   // spazio tra due piattaforme (e tra i nemici che hanno sotto)
      h = Math.min(H.max, Math.max(H.min, h + rand(-20, 25)));
    }
  }

  private birdsOverGap(x: number, w: number, top: number, out: Spawn[]): void {
    if (Math.random() > 0.7) return;
    const def = this.pickPickup();
    if (!def) return;
    const n = w > 300 ? 3 : 2;
    for (let i = 0; i < n; i++) {
      const z = top + CONFIG.level.pickupAirElevation + (i === 1 ? 20 : 0);
      out.push({ kind: 'pickup', air: true, wx: x + (w * (i + 1)) / (n + 1), z, pickup: def });
    }
  }

  /** Sceglie uno dei doni (i piu' preziosi escono piu' di rado). */
  private pickPickup(): PickupDef | null {
    return this.weighted(CONFIG.pickups);
  }

  private weighted<T extends { weight: number }>(list: T[]): T | null {
    if (list.length === 0) return null;
    let roll = Math.random() * list.reduce((s, e) => s + e.weight, 0);
    for (const e of list) {
      roll -= e.weight;
      if (roll <= 0) return e;
    }
    return list[0];
  }
}

// Solo in sviluppo: con ?steps nell'indirizzo il livello e' fatto di soli gradini (per controllarne il disegno).
// Con ?runs ogni spazio dei tratti piani ha un nemico (per controllare le serie di tre e la loro piattaforma).
const ONLY_RUNS = import.meta.env.DEV && new URLSearchParams(location.search).has('runs');
// Con ?ram il nemico che carica viene scelto ogni volta che c'e' lo spazio per metterlo.
const ONLY_RAM = import.meta.env.DEV && new URLSearchParams(location.search).has('ram');
const ONLY_STEPS = import.meta.env.DEV && new URLSearchParams(location.search).has('steps');

// Con ?speed=0.75 tutte le velocita' sono moltiplicate per quel numero (i tempi tra gli ostacoli restano uguali):
// serve a provare quanto si vede nitido il gioco a velocita' piu' basse.
const SPEED_SCALE = (import.meta.env.DEV && Number(new URLSearchParams(location.search).get('speed'))) || 1;
