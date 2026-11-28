import Phaser from 'phaser';
import { ASSET_FILES, CONFIG, PLAYER_SHEET } from '../config';
import { DebugGizmos } from '../debug';
import { objectBox, overlapsAny, playerBoxes } from '../hitbox';
import type { WorldObj } from '../hitbox';
import { reportGame } from '../api';
import { Level, paceAtTime } from '../level';
import type { Pace, Spawn } from '../level';
import { newPlayer, respawnAfterFall, stepPlayer } from '../physics';
import type { PlayerState, StepResult } from '../physics';
import { Hud } from '../hud';
import { Sky } from '../sky';

type GameState = 'playing' | 'dying' | 'over';
type PlayerFrame = { key: string; frame?: number };
type Keys =Record<'space', Phaser.Input.Keyboard.Key>;

export class GameScene extends Phaser.Scene {
  private playerName = 'Player';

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
  private hasSheet = false;
  private curKey = '';
  private player!: Phaser.GameObjects.Image;
  private shadow!: Phaser.GameObjects.Image;
  private hills!: Phaser.GameObjects.TileSprite;
  private terrainG!: Phaser.GameObjects.Graphics;
  private hud!: Hud;
  private gizmos!: DebugGizmos;

  private keys!: Keys;
  private jumpPressed = false;
  private jumpPointers = new Set<number>();

  constructor() {
    super('Game');
  }

  init(data: { name?: string; score?: number; t?: number }): void {
    this.playerName = data.name ?? 'Player';
    this.startScore = import.meta.env.DEV ? (data.score ?? 0) : 0;   // solo per le prove in sviluppo
    this.startTime = import.meta.env.DEV ? (data.t ?? 0) : 0;
  }

  create(): void {
    const C = CONFIG;
    this.sky = new Sky(this);
    this.cometDone = false;

    // ---------- sfondo ----------
    this.hills = this.add.tileSprite(C.width / 2, C.level.baselineY - 100, C.width, 200, 'hills').setDepth(-200);
    this.terrainG = this.add.graphics().setDepth(-50);

    // ---------- stato ----------
    this.state = 'playing';
    this.score = 0;
    this.lives = C.maxLives;
    this.elapsed = this.startTime;
    this.speed = paceAtTime(this.elapsed).speed;
    this.invul = 0;
    this.animT = 0;
    this.objects = [];
    this.pl = newPlayer();
    this.level = new Level();
    this.level.reset(0);
    this.ensureLevel();

    // ---------- player ----------
    // spritesheet se c'e', altrimenti i frame singoli player_run_N (veri o placeholder)
    this.runFrames = [];
    this.hasSheet = this.textures.exists(PLAYER_SHEET.key);
    if (this.hasSheet) {
      for (let i = 0; i < PLAYER_SHEET.frames; i++) this.runFrames.push({ key: PLAYER_SHEET.key, frame: i });
      this.jumpFrame = Math.min(PLAYER_SHEET.jumpFrame, this.runFrames.length - 1);
    } else {
      for (let i = 0; this.textures.exists(`player_run_${i}`); i++) this.runFrames.push({ key: `player_run_${i}` });
      this.jumpFrame = Math.min(1, this.runFrames.length - 1);
    }
    this.shadow = this.add.image(C.playerX, C.level.baselineY, 'shadow').setDepth(19);
    this.player = this.add.image(C.playerX, C.level.baselineY, this.runFrames[0].key, this.runFrames[0].frame).setOrigin(0.5, 1).setDepth(20);
    this.curKey = '';
    this.setPlayerTexture(this.runFrames[0]);

    // ---------- HUD: vite a sinistra, punteggio a destra ----------
    this.hud = new Hud(this);
    if (this.startScore > 0) {
      this.score = this.startScore;
      this.hud.setScore(this.score, false);
      this.checkTarget();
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

  /** Scurisce sprite e sfondo secondo la luce del momento (il terreno lo fa da se' in drawTerrain). */
  private applyAmbient(): void {
    const a = this.sky.ambient;
    this.hills.setTint(a);
    if (this.state !== 'dying') this.player.setTint(a);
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
    if (sp.kind === 'obstacle' && sp.obstacle) {
      const t = sp.obstacle;
      const k = CONFIG.hitbox.obstacleScale;
      const s = this.add.image(0, 0, t.key).setOrigin(0.5, 1).setDisplaySize(t.width, t.height).setDepth(10).setTint(this.sky.ambient);
      this.objects.push({ s, kind: 'obstacle', air: false, wx: sp.wx, z: sp.z, hitW: t.width * k, hitH: t.height * k, points: 0, done: false });
    } else if (sp.kind === 'pickup' && sp.pickup) {
      const t = sp.pickup;
      const k = CONFIG.hitbox.pickupScale;
      const s = this.add.image(0, 0, t.key).setOrigin(0.5, 1).setDisplaySize(t.width, t.height).setDepth(12).setTint(this.sky.ambient);
      this.objects.push({ s, kind: 'pickup', air: t.elevation > 0, wx: sp.wx, z: sp.z, hitW: t.width * k, hitH: t.height * k, points: t.points, done: false });
    }
  }

  private clearObjects(fromX: number, toX: number): void {
    this.objects = this.objects.filter((o) => {
      if (o.wx >= fromX && o.wx <= toX) {
        o.s.destroy();
        return false;
      }
      return true;
    });
  }

  // ---------- eventi di gioco ----------
  private hurt(): void {
    if (this.invul > 0) return;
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
    // con lo spritesheet non c'e' (ancora) un frame di morte: resta l'ultimo frame, ingrigito
    if (this.hasSheet && !ASSET_FILES['player_dead']) this.player.setTint(this.sky.shade(0x777777));
    else this.setPlayerTexture({ key: 'player_dead' });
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
    this.scene.start('GameOver', { name: this.playerName, score: this.score, win, report });
  }

  private handlePhysics(res: StepResult): void {
    // parete urtata (gradino troppo alto o salto troppo corto): il player e' gia' stato riportato sopra il blocco
    // stesso discorso per il bordo di una piattaforma sospesa preso di fianco
    if (res.wall || res.platformHit) this.hurt();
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

  private stepObjects(): void {
    const C = CONFIG;
    const pBoxes = playerBoxes(this.pl.x, this.pl.z);
    for (let i = this.objects.length - 1; i >= 0; i--) {
      const o = this.objects[i];
      if (!o.done && overlapsAny(pBoxes, objectBox(o))) {
        if (o.kind === 'pickup') {
          this.score += o.points;
          this.hud.setScore(this.score);
          this.checkTarget();
          this.hud.popup(o.s.x, o.s.y - o.s.displayHeight, o.points);
          o.s.destroy();
          this.objects.splice(i, 1);
          continue;
        }
        if (this.invul <= 0) {
          o.done = true;
          this.loseLife();
          if (this.state !== 'playing') return;
        }
      }
      if (o.wx - this.pl.x + C.playerX < -150) {
        o.s.destroy();
        this.objects.splice(i, 1);
      }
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
      this.speed = paceAtTime(this.elapsed).speed;

      this.handlePhysics(stepPlayer(this.pl, this.level, this.speed, dt, pressed, held));
      if (this.state === 'playing') this.stepObjects();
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
    const off = C.playerX - this.pl.x;   // schermo = mondo + off

    if (this.sky.set(this.nightAmount())) this.applyAmbient();

    this.hills.tilePositionX = this.pl.x * 0.25;
    this.drawTerrain(off);

    for (const o of this.objects) o.s.setPosition(o.wx + off, L.baselineY - o.z);

    this.player.setPosition(C.playerX, L.baselineY - this.pl.z);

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

  /** Disegna terreno e piattaforme (placeholder a rettangoli, con una texture a quadretti che scorre). */
  private drawTerrain(off: number): void {
    const C = CONFIG;
    const L = C.level;
    const g = this.terrainG;
    const sh = (c: number): number => this.sky.shade(c);   // colori scuriti dalla luce del momento
    g.clear();

    for (const s of this.level.ground) {
      const sx0 = Math.max(-10, s.x0 + off);
      const sx1 = Math.min(C.width + 10, s.x1 + off);
      if (sx1 <= sx0) continue;
      const top = L.baselineY - s.top;

      g.fillStyle(sh(0x7a5230));
      g.fillRect(sx0, top, sx1 - sx0, C.height - top);

      // quadretti scuri agganciati al mondo: danno l'idea della velocita'
      g.fillStyle(sh(0x6b4527));
      for (let wx = Math.floor((sx0 - off) / 80) * 80; wx < sx1 - off; wx += 80) {
        for (let row = 0; top + 40 + row * 44 < C.height; row++) {
          const h = (Math.floor(wx / 80) * 7 + row * 13) % 3;
          const x = wx + off + 12;
          if (h === 0 && x >= sx0 && x + 22 <= sx1) g.fillRect(x, top + 40 + row * 44, 22, 12);
        }
      }

      g.fillStyle(sh(0x4caf50));
      g.fillRect(sx0, top, sx1 - sx0, 14);
      g.fillStyle(sh(0x388e3c));
      g.fillRect(sx0, top + 14, sx1 - sx0, 4);
    }

    for (const p of this.level.platforms) {
      const sx0 = p.x0 + off;
      const sx1 = p.x1 + off;
      if (sx1 < -10 || sx0 > C.width + 10) continue;
      const top = L.baselineY - p.top;
      g.fillStyle(sh(0xa9743f));
      g.fillRect(sx0, top, sx1 - sx0, L.platformThickness);
      g.fillStyle(sh(0xc99560));
      g.fillRect(sx0, top, sx1 - sx0, 5);
      g.fillStyle(sh(0x7d532b));
      g.fillRect(sx0, top + L.platformThickness - 4, sx1 - sx0, 4);
    }
  }
}
