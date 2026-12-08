import Phaser from 'phaser';
import { CAMERA_ZOOM, CONFIG, KING_SHEET, SNAP_PIXELS, VIEW } from '../config';
import { deadKey, getCharacter, loadSelected, runKey } from '../characters';
import { DebugGizmos } from '../debug';
import { objectBox, overlapsAny, playerBoxes } from '../hitbox';
import type { WorldObj } from '../hitbox';
import { reportGame } from '../api';
import { sfx } from '../sound';
import { getSession } from '../session';
import { Level, paceAtTime } from '../level';
import type { Pace, Spawn } from '../level';
import { newPlayer, respawnAfterFall, stepPlayer } from '../physics';
import type { PlayerState, StepResult } from '../physics';
import { Hud } from '../hud';
import { Sky } from '../sky';
import { Terrain } from '../terrain';
import { Water } from '../water';
import { Scenery } from '../scenery';

type GameState = 'playing' | 'dying' | 'over';
type PlayerFrame = { key: string; frame?: number };
type Keys =Record<'space', Phaser.Input.Keyboard.Key>;

export class GameScene extends Phaser.Scene {
  private playerName = 'Player';
  private character = 'melchiorre';
  private glowT = 0;
  private gifts: boolean[] = [];     // quali dei tre doni sono gia' stati raccolti
  private giftNext = 0;              // da quale dono ripartire per scegliere il prossimo da far comparire
  private giftShown: boolean[] = []; // quali doni sono gia' comparsi (ognuno compare una volta sola)
  private boost = 0;                 // secondi che restano al premio dei tre doni (velocita' + invulnerabilita')
  private aura!: Phaser.GameObjects.Image;
  private streakG!: Phaser.GameObjects.Graphics;
  private streaks: { x: number; y: number; len: number; life: number }[] = [];
  private streakAcc = 0;
  private peek = 0;
  private devGifts = 0;   // solo sviluppo: parte con tanti doni gia' raccolti   // solo sviluppo: sposta l'inquadratura in avanti di tanti pixel

  private state: GameState = 'playing';
  private score = 0;
  private startScore = 0;
  private startTime = 0;
  private sky!: Sky;
  private cometDone = false;
  private lives = 0;
  private speed = 0;
  private elapsed = 0;          // secondi di gioco effettivo (guida la difficolta')
  private invul = 0;
  private animT = 0;
  private pl: PlayerState = newPlayer();   // x = posizione nel mondo, z = quota dei piedi
  private level = new Level();
  private objects: WorldObj[] = [];

  private runFrames: PlayerFrame[] = [];
  private jumpFrame = 0;
  private curKey = '';
  private player!: Phaser.GameObjects.Image;
  private shadow!: Phaser.GameObjects.Image;
  private scenery!: Scenery;
  private terrain!: Terrain;
  private water!: Water;
  private hud!: Hud;
  // Tre telecamere, una sopra l'altra: lo sfondo (cielo e colline), il mondo (l'unica che si allontana in velocita')
  // e le scritte. Ogni cosa disegnata va a una sola delle tre, in base alla sua profondita' (vedi sortCameras).
  private worldCam!: Phaser.Cameras.Scene2D.Camera;
  private hudCam!: Phaser.Cameras.Scene2D.Camera;
  private zoom = 1;
  private gizmos!: DebugGizmos;

  private keys!: Keys;
  private jumpPressed = false;
  private jumpPointers = new Set<number>();

  constructor() {
    super('Game');
  }

  init(data: { name?: string; character?: string; score?: number; t?: number; peek?: number; gifts?: number }): void {
    this.playerName = data.name ?? 'Player';
    // in sviluppo si puo' forzare qualunque personaggio; altrimenti vale solo se e' sbloccato
    this.character = import.meta.env.DEV && data.character ? data.character : getCharacter(data.character ?? loadSelected().id).id;
    this.startScore = import.meta.env.DEV ? (data.score ?? 0) : 0;   // solo per le prove in sviluppo
    this.startTime = import.meta.env.DEV ? (data.t ?? 0) : 0;
    this.peek = import.meta.env.DEV ? (data.peek ?? 0) : 0;
    this.devGifts = import.meta.env.DEV ? (data.gifts ?? 0) : 0;
  }

  create(): void {
    const C = CONFIG;
    this.sky = new Sky(this);
    this.cometDone = false;

    // ---------- sfondo ----------
    this.scenery = new Scenery(this);
    this.water = new Water(this);
    this.terrain = new Terrain(this);

    // ---------- stato ----------
    this.state = 'playing';
    this.score = 0;
    this.lives = C.maxLives;
    this.elapsed = this.startTime;
    this.speed = paceAtTime(this.elapsed).speed;
    this.invul = 0;
    this.animT = 0;
    // (in sviluppo si puo' partire con alcuni doni gia' presi: l'ultimo viene "raccolto" piu' sotto, a HUD pronto)
    this.gifts = CONFIG.gifts.map((_, i) => i < this.devGifts - 1);
    this.giftNext = Phaser.Math.Between(0, CONFIG.gifts.length - 1);   // l'ordine dei doni cambia a ogni partita
    this.giftShown = CONFIG.gifts.map((_, i) => i < this.devGifts);
    this.boost = 0;
    this.streaks = [];
    this.streakAcc = 0;
    this.objects = [];
    this.pl = newPlayer();
    this.level = new Level();
    this.level.reset(0);
    this.ensureLevel();

    // ---------- player ----------
    this.runFrames = [];
    for (let i = 0; i < KING_SHEET.frames; i++) this.runFrames.push({ key: runKey(this.character), frame: i });
    this.jumpFrame = Math.min(KING_SHEET.jumpFrame, this.runFrames.length - 1);
    this.shadow = this.add.image(C.playerX, C.level.baselineY, 'shadow').setDepth(19);
    // effetti del premio dei tre doni: scie dietro al personaggio e alone luminoso
    this.streakG = this.add.graphics().setDepth(17);
    this.aura = this.add.image(0, 0, 'glow').setDepth(18).setBlendMode(Phaser.BlendModes.ADD).setDisplaySize(280, 280).setVisible(false);
    this.player = this.add.image(C.playerX, C.level.baselineY, this.runFrames[0].key, this.runFrames[0].frame).setOrigin(0.5, 1).setDepth(20);
    this.curKey = '';
    this.setPlayerTexture(this.runFrames[0]);

    // ---------- HUD: vite a sinistra, punteggio a destra ----------
    this.hud = new Hud(this);
    const C0 = CONFIG;
    this.worldCam = this.cameras.add(0, 0, C0.width, C0.height);
    this.worldCam.setOrigin(C0.playerX / C0.width, C0.level.baselineY / C0.height);   // punto fermo: i piedi del personaggio
    this.hudCam = this.cameras.add(0, 0, C0.width, C0.height);
    this.zoom = this.zoomTarget();   // (se si parte gia' veloci, in prova, la telecamera e' subito al suo posto)
    this.worldCam.setZoom(this.zoom);
    this.sortCameras();
    if (this.startScore > 0) {
      this.score = this.startScore;
      this.hud.setScore(this.score, false);
      this.checkTarget();
    }
    for (let i = 0; i < Math.min(this.devGifts, this.gifts.length); i++) {
      if (this.gifts[i]) this.hud.setGift(i);
      else this.collectGift(i, C.width / 2, 330);
    }
    this.sky.set(this.nightAmount());
    this.applyAmbient();

    this.gizmos = new DebugGizmos(this);

    // ---------- input: SPAZIO su PC, tocco su telefono (tieni premuto = salto piu' alto) ----------
    this.keys = this.input.keyboard!.addKeys({ space: 'SPACE' }) as Keys;
    this.jumpPressed = false;
    this.jumpPointers.clear();
    this.input.on('pointerdown', (p: Phaser.Input.Pointer) => {
      this.jumpPointers.add(p.id);
      this.jumpPressed = true;
    });
    const release = (p: Phaser.Input.Pointer): void => {
      this.jumpPointers.delete(p.id);
    };
    this.input.on('pointerup', release);
    this.input.on('pointerupoutside', release);

    // se la finestra perde il fuoco il rilascio del dito/tasto puo' non arrivare: azzera lo stato del salto
    const onBlur = (): void => {
      this.jumpPointers.clear();
      this.jumpPressed = false;
    };
    this.game.events.on(Phaser.Core.Events.BLUR, onBlur);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.game.events.off(Phaser.Core.Events.BLUR, onBlur);
      // SPAZIO resta "catturato" a livello globale: va liberato, altrimenti non si puo' piu' scrivere
      // uno spazio nei campi della schermata iniziale
      this.input.keyboard?.removeCapture('SPACE');
    });
  }

  /** 0 = giorno, 1 = notte: segue la progressione della partita. */
  private nightAmount(): number {
    const N = CONFIG.night;
    const d = this.elapsed / CONFIG.difficulty.rampSeconds;
    return Phaser.Math.Clamp((d - N.startAt) / (N.fullAt - N.startAt), 0, 1);
  }

  /** Scurisce sprite e sfondo secondo la luce del momento (il terreno lo fa da se' a ogni disegno). */
  private applyAmbient(): void {
    const a = this.sky.ambient;
    this.scenery.setTint(this.sky.backAmbient);
    this.player.setTint(a);
    for (const o of this.objects) o.s.setTint(a);
  }

  /** Raggiunto l'obiettivo passa la stella cometa (una volta sola per partita). */
  private checkTarget(): void {
    if (this.cometDone || this.score < CONFIG.targetScore) return;
    this.cometDone = true;
    this.sky.comet();
  }

  private setPlayerTexture(f: PlayerFrame): void {
    const id = `${f.key}#${f.frame ?? ''}`;
    if (this.curKey === id) return;
    this.curKey = id;
    this.player.setTexture(f.key, f.frame);
    // altezza fissa, larghezza secondo le proporzioni del frame
    const h = CONFIG.playerSize;
    this.player.setDisplaySize((h * this.player.frame.realWidth) / this.player.frame.realHeight, h);
  }

  // ---------- livello e oggetti ----------
  /** Stima difficolta' e velocita' di quando il player arrivera' a wx. */
  private paceAt = (wx: number): Pace => {
    const ahead = Math.max(0, wx - this.pl.x);
    return paceAtTime(this.elapsed + ahead / Math.max(this.speed, 1));
  };

  private ensureLevel(ahead: number = CONFIG.level.aheadPx): void {
    const spawns = this.level.generateUntil(this.pl.x + ahead, this.paceAt);
    for (const sp of spawns) this.addObject(sp);
  }

  private addObject(sp: Spawn): void {
    const amb = this.sky.ambient;
    if (sp.kind === 'obstacle' && sp.obstacle) {
      const t = sp.obstacle;
      // i nemici animati partono da un frame a caso, cosi' due vicini non si muovono all'unisono
      const s = t.sheet
        ? this.add.sprite(0, 0, t.key).play({ key: t.key, startFrame: Phaser.Math.Between(0, t.sheet.frames - 1) })
        : this.add.image(0, 0, t.key);
      s.setOrigin(0.5, 1).setDisplaySize(t.width, t.height).setDepth(10).setTint(amb);
      const fly = t.fly
        ? { speed: t.fly.speed, baseZ: sp.z + t.fly.z, amp: t.fly.bobAmp, period: t.fly.bobPeriod, phase: Math.random() * Math.PI * 2, t: 0 }
        : undefined;
      this.objects.push({
        s, kind: 'obstacle', air: false, wx: sp.wx, z: fly ? fly.baseZ : sp.z,
        hitW: t.hitW, hitH: t.hitH, hitDx: t.hitDx, hitDz: t.hitDz, points: 0, done: false, fly,
      });
    } else if (sp.kind === 'pickup' && sp.pickup) {
      // di norma una stella; nei punti "speciali" uno dei tre doni che ancora mancano
      const gift = sp.special ? this.pickMissingGift(this.paceAt(sp.wx)) : -1;
      const t = gift >= 0 ? CONFIG.gifts[gift] : sp.pickup;
      const k = CONFIG.hitbox.pickupScale;
      const s = this.add.image(0, 0, t.key).setOrigin(0.5, 1).setDisplaySize(t.width, t.height).setDepth(12).setTint(amb);
      // alone luminoso (non segue la luce del giorno, quindi di notte brilla): grande sui doni, piccolo sulle stelle
      const glowSize = Math.max(t.width, t.height) * (gift >= 0 ? 2.8 : 1.9);
      const glow = this.add.image(0, 0, 'glow').setDisplaySize(glowSize, glowSize).setDepth(11).setBlendMode(Phaser.BlendModes.ADD);
      this.objects.push({
        s, glow, kind: 'pickup', air: sp.air ?? false, wx: sp.wx, z: sp.z, hitW: t.width * k, hitH: t.height * k,
        points: gift >= 0 ? 0 : sp.pickup.points, done: false, gift: gift >= 0 ? gift : undefined,
      });
    }
  }

  /**
   * Il dono da far comparire in un punto del livello, oppure -1 (li' resta una stella). p = difficolta' e tempo
   * di quando il player ci arrivera'. Ogni dono ha la sua soglia di progressione (l'ultimo solo a partita molto
   * avanzata) e compare una volta sola: mancato quello, non torna piu'.
   */
  private pickMissingGift(p: Pace): number {
    const n = this.gifts.length;
    const shown = this.giftShown.filter(Boolean).length;
    if (shown >= n || p.d < CONFIG.gift.appearAt[shown]) return -1;
    for (let k = 0; k < n; k++) {
      const i = (this.giftNext + k) % n;
      if (!this.giftShown[i]) {
        this.giftShown[i] = true;
        this.giftNext = i + 1;
        return i;
      }
    }
    return -1;
  }

  /** Un dono e' uscito di scena senza essere raccolto: la sua casella resta spenta per tutta la partita. */
  private giftGone(o: WorldObj): void {
    if (o.gift !== undefined && !this.gifts[o.gift]) this.hud.setGiftMissed(o.gift);
  }

  /** Raccolto uno dei tre doni: si accende la sua casella; con il terzo scatta il premio. */
  private collectGift(i: number, x: number, y: number): void {
    if (this.gifts[i]) return;
    this.gifts[i] = true;
    this.hud.setGift(i);
    this.hud.announce(x, y, CONFIG.gifts[i].name);
    sfx.gift();
    if (!this.gifts.every(Boolean)) return;
    sfx.allGifts();

    const G = CONFIG.gift;
    this.score += G.bonusPoints;
    this.hud.setScore(this.score);
    this.checkTarget();
    this.boost = G.boostSeconds;
    this.hud.announce(CONFIG.width / 2, 250, `TRE DONI!  +${G.bonusPoints}`, 66, 1900);
  }

  /** Moltiplicatore della velocita' durante il premio: sale e scende in modo morbido ai due estremi. */
  private boostFactor(): number {
    if (this.boost <= 0) return 1;
    const G = CONFIG.gift;
    const ramp = Math.min(1, this.boost / 0.8, (G.boostSeconds - this.boost) / 0.4);
    return 1 + (G.boostSpeed - 1) * Math.max(0, ramp);
  }

  private clearObjects(fromX: number, toX: number): void {
    this.objects = this.objects.filter((o) => {
      if (o.wx >= fromX && o.wx <= toX) {
        this.giftGone(o);
        o.s.destroy();
        o.glow?.destroy();
        return false;
      }
      return true;
    });
  }

  // ---------- eventi di gioco ----------
  private hurt(): void {
    if (this.invul > 0 || this.boost > 0) return;
    this.loseLife();
  }

  private loseLife(): void {
    this.lives--;
    this.invul = CONFIG.invulnerableTime;
    this.hud.setLives(this.lives);
    if (this.lives <= 0) this.die();
  }

  private die(): void {
    this.state = 'dying';
    this.player.setVisible(true);
    // disegno di sconfitta del personaggio: stessa scala della corsa, zampe a terra (un po' sopra il bordo del file)
    this.setPlayerTexture({ key: deadKey(this.character) });
    this.player.setOrigin(0.5, 0.965);
    this.time.delayedCall(1200, () => this.finish());
  }

  private finish(): void {
    this.state = 'over';
    const win = this.score >= CONFIG.targetScore;
    // registra SEMPRE la partita sul server (anche da ospite); se sei loggato aggiorna il record.
    // Non si aspetta la risposta: la schermata finale compare subito e mostra l'esito quando arriva.
    const report = reportGame({
      score: this.score,
      durationSec: this.elapsed,
      reachedTarget: win,
      name: this.playerName,
    }).catch((e: unknown) => {
      console.error(e);
      return null;
    });
    // player = nome da mettere sulla cartolina: solo chi ha un account, gli ospiti restano anonimi
    const player = getSession()?.username ?? null;
    this.scene.start('GameOver', { name: this.playerName, player, character: this.character, gifts: [...this.gifts], score: this.score, win, report });
  }

  private handlePhysics(res: StepResult): void {
    // parete urtata (gradino troppo alto o salto troppo corto): il player e' gia' stato riportato sopra il blocco
    // stesso discorso per il bordo di una piattaforma sospesa preso di fianco
    if (res.wall || (res.platformHit && CONFIG.platformSideHurts)) this.hurt();
    if (this.state !== 'playing') return;

    // caduto in una buca: riparte dal primo suolo dopo la buca
    if (res.fell) {
      this.ensureLevel(4000);   // distanza davanti al player, non una x assoluta
      const r = respawnAfterFall(this.pl, this.level);
      if (r) this.clearObjects(r.from - 250, r.to + 250);
      else {
        this.pl.z = 0;
        this.pl.grounded = true;
      }
      this.hurt();
    }
  }

  private stepObjects(dt: number): void {
    const C = CONFIG;
    const pBoxes = playerBoxes(this.pl.x, this.pl.z);
    // bordo destro di cio' che si vede adesso (piu' lontano quando la telecamera e' arretrata)
    const screenRight = this.pl.x + (C.width - C.playerX) / this.zoom;
    for (let i = this.objects.length - 1; i >= 0; i--) {
      const o = this.objects[i];
      // nemici volanti: da quando entrano nello schermo vengono incontro al player ondeggiando
      if (o.fly && o.wx < screenRight + 60) {
        const f = o.fly;
        f.t += dt;
        o.wx -= f.speed * dt;
        o.z = f.baseZ + f.amp * Math.sin((f.t / f.period) * Math.PI * 2 + f.phase);
      }
      if (!o.done && overlapsAny(pBoxes, objectBox(o))) {
        if (o.kind === 'pickup') {
          if (o.gift !== undefined) {
            this.collectGift(o.gift, this.screenX(o.s.x), this.screenY(o.s.y - o.s.displayHeight));
          } else {
            this.score += o.points;
            this.hud.setScore(this.score);
            this.checkTarget();
            this.hud.popup(this.screenX(o.s.x), this.screenY(o.s.y - o.s.displayHeight), o.points);
          }
          o.s.destroy();
          o.glow?.destroy();
          this.objects.splice(i, 1);
          continue;
        }
        if (this.invul <= 0 && this.boost <= 0) {
          o.done = true;
          this.loseLife();
          if (this.state !== 'playing') return;
        }
      }
      if (o.wx - this.pl.x + C.playerX < VIEW.left - 150) {
        this.giftGone(o);
        o.s.destroy();
        o.glow?.destroy();
        this.objects.splice(i, 1);
      }
    }
  }

  /** Quanto deve essere lontana la telecamera alla velocita' attuale (1 = vicina, CAMERA_ZOOM.min = al massimo). */
  private zoomTarget(): number {
    const Z = CAMERA_ZOOM;
    return Phaser.Math.Linear(1, Z.min, Phaser.Math.Clamp((this.speed - Z.from) / (Z.full - Z.from), 0, 1));
  }

  /** Da un punto del mondo (coordinate a telecamera vicina) a dove si vede davvero sullo schermo. */
  private screenX(x: number): number {
    return CONFIG.playerX + (x - CONFIG.playerX) * this.zoom;
  }

  private screenY(y: number): number {
    return CONFIG.level.baselineY + (y - CONFIG.level.baselineY) * this.zoom;
  }

  /**
   * Assegna ogni cosa disegnata a una sola telecamera, in base alla profondita': sfondo (cielo e colline, fino a
   * -200), scritte (da 1000 in su), mondo (tutto il resto, compresi i riquadri di prova a 2000).
   */
  private sortCameras(): void {
    const bg = this.cameras.main.id;
    const world = this.worldCam.id;
    const hud = this.hudCam.id;
    for (const o of this.children.list) {
      const d = (o as unknown as { depth: number }).depth;
      const mine = d <= -200 ? bg : d >= 1000 && d !== 2000 ? hud : world;
      o.cameraFilter = (bg | world | hud) & ~mine;
    }
  }

  /** Premio dei tre doni: alone attorno al personaggio e scie orizzontali che gli scorrono dietro. */
  private renderBoost(dt: number): void {
    const g = this.streakG;
    g.clear();
    const on = this.boost > 0 && this.state === 'playing';
    const px = this.player.x;
    const py = this.player.y;
    this.aura.setVisible(on);
    if (on) {
      const fade = Math.min(1, this.boost / 0.8);
      this.aura.setPosition(px, py - 56).setAlpha(fade * (0.75 + 0.2 * Math.sin(this.glowT * 9)));
      // nuove scie: partono dietro al personaggio, ad altezze a caso tra le zampe e la testa
      this.streakAcc += dt * 46;
      while (this.streakAcc >= 1) {
        this.streakAcc -= 1;
        this.streaks.push({ x: px - 10 - Math.random() * 40, y: py - 6 - Math.random() * 104, len: 40 + Math.random() * 70, life: 1 });
      }
    }
    for (let i = this.streaks.length - 1; i >= 0; i--) {
      const s = this.streaks[i];
      s.life -= dt / 0.34;
      s.x -= 1100 * dt;
      if (s.life <= 0) {
        this.streaks.splice(i, 1);
        continue;
      }
      g.fillStyle(0xfff2c2, 0.75 * s.life).fillRect(s.x - s.len, s.y, s.len, 3);
    }
  }

  // ---------- loop ----------
  update(_time: number, delta: number): void {
    const dt = Math.min(delta / 1000, 0.05);

    // in verticale (telefono) il gioco va in pausa: l'overlay HTML chiede di ruotare
    if (window.innerHeight > window.innerWidth) return;
    if (this.state === 'over') return;

    if (this.state === 'playing') {
      const pressed = Phaser.Input.Keyboard.JustDown(this.keys.space) || this.jumpPressed;
      const held = this.keys.space.isDown || this.jumpPointers.size > 0;

      // progressione: velocita' e difficolta' salgono col tempo fino al massimo
      this.elapsed += dt;
      if (this.boost > 0) {
        this.boost -= dt;
        if (this.boost <= 0) {
          // finito il premio: ancora un attimo di invulnerabilita' (il personaggio lampeggia) per riprendere il ritmo
          this.boost = 0;
          this.invul = CONFIG.invulnerableTime;
        }
        this.hud.setBonus(this.boost / CONFIG.gift.boostSeconds);
      }
      this.speed = paceAtTime(this.elapsed).speed * this.boostFactor();

      const step = stepPlayer(this.pl, this.level, this.speed, dt, pressed, held);
      if (step.jumped) sfx.jump();
      this.handlePhysics(step);
      if (this.state === 'playing') this.stepObjects(dt);
      if (this.state === 'playing') {
        this.ensureLevel();
        this.level.prune(this.pl.x - CONFIG.playerX - 300);
      }
    }
    this.jumpPressed = false;

    this.render(dt);
  }

  // ---------- grafica ----------
  private render(dt: number): void {
    const C = CONFIG;
    const L = C.level;
    // telecamera: si allontana piano man mano che la velocita' sale
    this.zoom += (this.zoomTarget() - this.zoom) * Math.min(1, dt * 3);
    this.worldCam.setZoom(this.zoom);
    this.sortCameras();

    const rawOff = C.playerX - this.pl.x - this.peek;
    const off = SNAP_PIXELS ? Math.round(rawOff) : rawOff;   // schermo = mondo + off

    if (this.sky.set(this.nightAmount())) this.applyAmbient();

    this.scenery.update(this.pl.x + this.peek);
    this.water.update(dt, this.pl.x + this.peek, this.sky.backAmbient);
    const K = CONFIG.calmTerrain;
    const calm = K.max * Phaser.Math.Clamp((this.speed - K.from) / (K.full - K.from), 0, 1);
    this.terrain.draw(this.level, off, this.sky.ambient, (c) => this.sky.shade(c), calm);

    this.glowT += dt;
    for (const o of this.objects) {
      o.s.setPosition(o.wx + off, L.baselineY - o.z);
      // l'alone resta centrato sul dono e pulsa piano (ogni dono con un ritmo un po' sfasato)
      const pulse = Math.sin(this.glowT * 4 + o.wx * 0.01);
      o.glow?.setPosition(o.s.x, o.s.y - o.s.displayHeight / 2).setAlpha(o.gift !== undefined ? 0.7 + 0.25 * pulse : 0.3 + 0.1 * pulse);
    }

    this.player.setPosition(C.playerX - this.peek, L.baselineY - this.pl.z);
    this.renderBoost(dt);

    // ombra sulla superficie sotto i piedi
    const fw = L.feetHalfWidth;
    const under = this.level.supportTop(this.pl.x - fw, this.pl.x + fw, this.pl.z, 0.5);
    if (under === null) {
      this.shadow.setVisible(false);
    } else {
      const k = 1 / (1 + (this.pl.z - under) / 200);
      this.shadow.setVisible(true).setPosition(C.playerX, L.baselineY - under + 2).setDisplaySize(C.shadowWidth * k, 22 * k);
    }

    if (this.state !== 'dying') {
      if (!this.pl.grounded) {
        this.setPlayerTexture(this.runFrames[this.jumpFrame]);
      } else {
        this.animT += dt * C.runAnimFps * (this.speed / C.difficulty.startSpeed);
        this.setPlayerTexture(this.runFrames[Math.floor(this.animT) % this.runFrames.length]);
      }
      this.invul -= dt;
      this.player.setVisible(this.invul <= 0 || Math.floor(this.invul * 12) % 2 === 0);
    }

    this.gizmos.update({
      distance: this.pl.x,
      z: this.pl.z,
      player: this.player,
      objects: this.objects,
      level: this.level,
      stats:
        `t=${this.elapsed.toFixed(0)}s  vel=${this.speed.toFixed(0)}px/s  ` +
        `diff=${(paceAtTime(this.elapsed).d * 100).toFixed(0)}%  oggetti=${this.objects.length}`,
    });
  }
}
