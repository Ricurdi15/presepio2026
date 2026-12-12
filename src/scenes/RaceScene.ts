import Phaser from 'phaser';
import { CHARACTERS, CONFIG, KING_SHEET, RACE_ZOOM, SNAP_PIXELS } from '../config';
import { getCharacter, loadSelected, runKey } from '../characters';
import { WorldCameras } from '../cameras';
import { reportRace } from '../api';
import { getSession } from '../session';
import { Level } from '../level';
import { Scenery } from '../scenery';
import { Sky } from '../sky';
import { sfx } from '../sound';
import { Terrain } from '../terrain';
import { Water } from '../water';
import { textStyle } from '../ui';
import { RACE, getTrack } from '../race/track';
import type { Track } from '../race/track';
import { RaceSim, formatMs } from '../race/sim';
import { fakeDuel, serverNow } from '../online';
import type { Duel, FakeDuel } from '../online';

// Corsa dei cammelli: stessa grafica del Classic, ma si corre contro il tempo su un percorso fisso.
// La gara vera e' calcolata in src/race/sim.ts; qui ci sono solo disegno, comandi e scritte.

const HUD = 1000;          // profondita' delle scritte (vedi cameras.ts)
const BAR_W = 560;
const BAR_H = 30;
const HINT = 'Premi TURBO appena parte il VIA!\nPoi: TURBO quando la barra è piena, mentre prendi la stella';
const POS_EVERY = 0.16;    // sfida: ogni quanti secondi si manda la propria posizione all'avversario (6 volte al secondo)
const WAIT_MAX = 25000;    // sfida: quanto si aspetta l'avversario prima di rinunciare (ms)

interface Thing {
  s: Phaser.GameObjects.Image | Phaser.GameObjects.Sprite;
  glow?: Phaser.GameObjects.Image;
  x: number;
  z: number;
}

export class RaceScene extends Phaser.Scene {
  private playerName = 'Player';
  private character = '';
  private track!: Track;
  private sim!: RaceSim;
  private cams!: WorldCameras;
  private sky!: Sky;
  private scenery!: Scenery;
  private water!: Water;
  private terrain!: Terrain;
  private view = new Level();                  // il pezzo di percorso attorno al giocatore (solo per disegnarlo)
  private obstacles: Thing[] = [];
  private stars: Thing[] = [];
  private player!: Phaser.GameObjects.Image;
  private shadow!: Phaser.GameObjects.Image;
  private lineG!: Phaser.GameObjects.Graphics;  // partenza e traguardo
  private hudG!: Phaser.GameObjects.Graphics;   // barra del turbo, avanzamento, tasti
  private timerText!: Phaser.GameObjects.Text;
  private barText!: Phaser.GameObjects.Text;
  private streakText!: Phaser.GameObjects.Text;
  private bigText!: Phaser.GameObjects.Text;
  private hintText!: Phaser.GameObjects.Text;
  private acc = 0;            // tempo reale non ancora trasformato in passi di gara (secondi)
  private lastNow = 0;
  private animT = 0;
  private glowT = 0;
  private blink = 0;          // lampeggio dopo un urto
  private turboFlash = 0;     // bagliore del tasto turbo
  private jumpFlash = 0;
  private jumpPointers = new Set<number>();
  private lastCount = 99;     // ultimo numero mostrato dal conto alla rovescia
  private leaving = false;
  private curFrame = -1;
  // ----- sfida in diretta (null = gara da soli) -----
  private duel: Duel | null = null;
  private round = 1;
  private waiting = false;    // in attesa che l'avversario sia pronto: la gara non e' ancora partita
  private waitSince = 0;
  private posAcc = 0;
  private ghost: Phaser.GameObjects.Image | null = null;     // l'avversario in pista
  private ghostTag: Phaser.GameObjects.Text | null = null;
  private oppText: Phaser.GameObjects.Text | null = null;
  private gx = 0;
  private gz = 0;
  private ghostSeen = false;
  private ghostFrame = -1;

  constructor() {
    super('Race');
  }

  private devSkip = 0;        // solo in sviluppo: secondi di gara da far passare subito (per controllare la grafica)

  private devGhost: FakeDuel | null = null;   // solo in sviluppo: avversario finto

  init(data: { name?: string; character?: string; skip?: number; duel?: Duel; round?: number; ghost?: boolean }): void {
    this.devSkip = import.meta.env.DEV ? (data.skip ?? 0) : 0;
    this.devGhost = import.meta.env.DEV && data.ghost ? fakeDuel(CHARACTERS[1].id) : null;
    this.duel = data.duel ?? this.devGhost;
    this.round = data.round ?? 1;
    this.playerName = data.name ?? 'Player';
    this.character = getCharacter(data.character ?? loadSelected().id).id;
  }

  create(): void {
    const C = CONFIG;
    const L = C.level;
    this.track = getTrack();
    this.sim = new RaceSim(this.track);
    this.acc = 0;
    this.lastNow = performance.now();
    this.animT = 0;
    this.blink = 0;
    this.lastCount = 99;
    this.leaving = false;
    this.curFrame = -1;
    this.jumpPointers.clear();
    this.waiting = this.duel !== null;
    this.waitSince = performance.now();
    this.posAcc = 0;
    this.ghost = null;
    this.ghostTag = null;
    this.oppText = null;
    this.ghostSeen = false;
    this.ghostFrame = -1;

    // ---------- mondo ----------
    this.sky = new Sky(this);
    this.scenery = new Scenery(this);
    this.water = new Water(this);
    this.terrain = new Terrain(this);
    this.view = new Level();
    this.lineG = this.add.graphics().setDepth(5);

    this.obstacles = this.track.obstacles.map((o) => {
      const d = o.def;
      const s = d.sheet
        ? this.add.sprite(0, 0, d.key).play({ key: d.key, startFrame: Math.floor(o.x) % d.sheet.frames })
        : this.add.image(0, 0, d.key);
      s.setOrigin(0.5, 1).setDisplaySize(d.width, d.height).setDepth(10).setVisible(false);
      return { s, x: o.x, z: o.z };
    });
    this.stars = this.track.stars.map((st) => {
      const glow = this.add.image(0, 0, 'glow').setDisplaySize(120, 120).setDepth(11).setBlendMode(Phaser.BlendModes.ADD).setVisible(false);
      const s = this.add.image(0, 0, 'star_2').setOrigin(0.5, 1).setDisplaySize(40, 40).setDepth(12).setVisible(false);
      return { s, glow, x: st.x, z: st.z };
    });

    this.shadow = this.add.image(C.playerX, L.baselineY, 'shadow').setDepth(19);
    this.player = this.add.image(C.playerX, L.baselineY, runKey(this.character), 0).setOrigin(0.5, 1).setDepth(20);
    this.setFrame(0);
    if (this.duel) {
      // l'avversario: si vede in trasparenza, non ci si puo' toccare
      const oppChar = CHARACTERS.find((c) => c.id === this.duel?.opponent.character)?.id ?? CHARACTERS[0].id;
      this.ghost = this.add.image(0, 0, runKey(oppChar), 0).setOrigin(0.5, 1).setDepth(18).setAlpha(0.6).setVisible(false);
    }

    // ---------- scritte ----------
    this.hudG = this.add.graphics().setDepth(HUD);
    this.timerText = this.add.text(C.width / 2, 44, '0:00.000', textStyle(56, '#ffffff', { fontStyle: 'bold' })).setOrigin(0.5).setDepth(HUD + 1);
    this.timerText.setStroke('#10163a', 8);
    this.streakText = this.add.text(C.width - 30, 40, '', textStyle(30, '#ffd54a', { fontStyle: 'bold' })).setOrigin(1, 0.5).setDepth(HUD + 1);
    this.streakText.setStroke('#10163a', 6);
    this.barText = this.add.text(C.width / 2, C.height - 112, '', textStyle(24, '#ffffff', { fontStyle: 'bold' })).setOrigin(0.5).setDepth(HUD + 1);
    this.barText.setStroke('#10163a', 6);
    this.bigText = this.add.text(C.width / 2, 250, '', textStyle(120, '#ffd54a', { fontStyle: 'bold' })).setOrigin(0.5).setDepth(HUD + 2);
    this.bigText.setStroke('#10163a', 12);
    this.hintText = this.add
      .text(C.width / 2, 380, HINT, textStyle(28, '#ffffff', { fontStyle: 'bold', align: 'center' }))
      .setOrigin(0.5)
      .setDepth(HUD + 2);
    this.hintText.setStroke('#10163a', 6);
    this.add.text(150, C.height - 150, 'TURBO', textStyle(30, '#ffffff', { fontStyle: 'bold' })).setOrigin(0.5).setDepth(HUD + 1);
    this.add.text(C.width - 150, C.height - 190, 'SALTA', textStyle(30, '#ffffff', { fontStyle: 'bold' })).setOrigin(0.5).setDepth(HUD + 1);

    if (this.duel) {
      const opp = this.duel.opponent.name;
      this.ghostTag = this.add.text(0, 0, opp, textStyle(22, '#bfe4ff', { fontStyle: 'bold' })).setOrigin(0.5, 1).setDepth(HUD + 1).setVisible(false);
      this.ghostTag.setStroke('#10163a', 5);
      this.oppText = this.add.text(C.width / 2, 116, '', textStyle(24, '#bfe4ff', { fontStyle: 'bold' })).setOrigin(0.5).setDepth(HUD + 1);
      this.oppText.setStroke('#10163a', 6);
      this.hintText.setText(`In attesa di ${opp}...`);
      this.duel.beginRound(this.round, RACE.countdown);
    }

    this.cams = new WorldCameras(this);
    this.cams.setZoom(RACE_ZOOM.near);
    this.cams.sort();
    if (this.devSkip > 0) {
      for (let i = 0; i < (RACE.countdown + this.devSkip) / RACE.step; i++) this.sim.step();
      this.sim.events.length = 0;
      this.hintText.setVisible(false);
      this.lastCount = 0;
      if (this.devGhost) this.devGhost.oppPos = { t: this.sim.t, x: this.sim.pl.x + 420, z: this.sim.pl.z, v: this.sim.v, air: false };
    }
    this.sky.set(0);
    this.applyAmbient();

    // ---------- comandi: meta' sinistra dello schermo = turbo, meta' destra = salto ----------
    // Solo da soli: tasto per ricominciare subito la gara (in alto a sinistra, lontano dai pollici). Su PC: tasto R.
    let restartZone: Phaser.GameObjects.Zone | null = null;
    if (!this.duel) {
      const restart = (): void => {
        if (this.leaving) return;
        this.leaving = true;
        this.scene.restart({ name: this.playerName, character: this.character });
      };
      const bw = 190;
      const bh = 50;
      const bx = 24 + bw / 2;
      const by = 22 + bh / 2;
      const bg = this.add.graphics().setDepth(HUD);
      const paint = (hover: boolean): void => {
        bg.clear();
        bg.fillStyle(0x8a90a8, 0.9).fillRoundedRect(bx - bw / 2, by - bh / 2, bw, bh, 8);
        bg.fillStyle(hover ? 0x2e3560 : 0x1c2140, 0.92).fillRoundedRect(bx - bw / 2 + 2, by - bh / 2 + 2, bw - 4, bh - 4, 6);
      };
      paint(false);
      this.add.text(bx, by, '↻  RICOMINCIA', textStyle(24, '#ffffff', { fontStyle: 'bold' })).setOrigin(0.5).setDepth(HUD + 1);
      restartZone = this.add.zone(bx, by, bw, bh).setDepth(HUD + 2).setInteractive({ useHandCursor: true });
      restartZone.on('pointerover', () => paint(true));
      restartZone.on('pointerout', () => paint(false));
      restartZone.on('pointerdown', restart);
      this.input.keyboard?.on('keydown-R', restart);
    }
    this.input.on('pointerdown', (p: Phaser.Input.Pointer, over: Phaser.GameObjects.GameObject[]) => {
      if (restartZone && over.includes(restartZone)) return;   // il tocco sul tasto non e' un turbo
      if (p.x < C.width / 2) this.turbo(p.event?.timeStamp);
      else {
        this.jumpPointers.add(p.id);
        this.jumpFlash = 1;
        this.sim.pressJump();
      }
    });
    const up = (p: Phaser.Input.Pointer): void => {
      if (this.jumpPointers.delete(p.id) && this.jumpPointers.size === 0) this.sim.releaseJump();
    };
    this.input.on('pointerup', up);
    this.input.on('pointerupoutside', up);
    const kb = this.input.keyboard;
    if (kb) {
      const jumpDown = (e: KeyboardEvent): void => {
        if (e.repeat) return;
        this.jumpFlash = 1;
        this.sim.pressJump();
      };
      const turboDown = (e: KeyboardEvent): void => {
        if (!e.repeat) this.turbo(e.timeStamp);
      };
      // PC: barra spaziatrice = salto; freccia su oppure CTRL = turbo
      kb.on('keydown-SPACE', jumpDown);
      kb.on('keyup-SPACE', () => this.sim.releaseJump());
      kb.on('keydown-UP', turboDown);
      kb.on('keydown-CTRL', turboDown);
    }
    this.game.events.on(Phaser.Core.Events.BLUR, this.onBlur, this);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => this.game.events.off(Phaser.Core.Events.BLUR, this.onBlur, this));

    this.render(0);
  }

  private onBlur(): void {
    this.jumpPointers.clear();
    this.sim.releaseJump();
  }

  /** Tasto turbo: la barra viene letta nell'istante esatto del tocco (stamp = quando e' avvenuto, in ms). */
  private turbo(stamp?: number): void {
    this.turboFlash = 1;
    // la gara e' ferma all'ultimo passo calcolato: quanto prima (o dopo) di quel momento e' arrivato il tocco
    const simNow = this.lastNow - this.acc * 1000;
    const age = stamp && stamp > 0 ? Phaser.Math.Clamp((simNow - stamp) / 1000, -0.05, 0.05) : 0;
    this.sim.pressTurbo(age);
  }

  update(_time: number, delta: number): void {
    // in verticale (telefono) il gioco va in pausa: l'overlay HTML chiede di ruotare
    if (window.innerHeight > window.innerWidth) {
      this.lastNow = performance.now();
      return;
    }
    const dt = Math.min(delta / 1000, 0.1);
    this.lastNow = performance.now();
    if (this.waiting && this.duel) {
      // sfida: si parte tutti e due alla stessa ora (quella del server), con il conto alla rovescia
      const d = this.duel;
      const late = d.goAt === null ? -1 : (serverNow() - (d.goAt - RACE.countdown * 1000)) / 1000;
      if (late >= 0) {
        this.waiting = false;
        this.acc = Math.min(late, RACE.countdown + 10);
        this.hintText.setText(HINT);
      } else if (d.goAt === null && (d.oppGone || performance.now() - this.waitSince > WAIT_MAX)) {
        this.giveUp(`${d.opponent.name} non è arrivato alla partenza`);
        return;
      }
      this.render(dt);
      if (this.waiting) return;
    }
    this.acc += dt;
    while (this.acc >= RACE.step) {
      this.sim.step();
      this.acc -= RACE.step;
    }
    this.handleEvents();
    // solo in sviluppo: l'avversario finto resta poco piu' avanti
    if (this.devGhost) this.devGhost.oppPos = { t: this.sim.t, x: this.sim.pl.x + 420, z: this.sim.pl.z, v: this.sim.v, air: !this.sim.pl.grounded };
    if (this.duel && this.sim.t >= 0 && !this.sim.finished) {
      this.posAcc += dt;
      if (this.posAcc >= POS_EVERY) {
        this.posAcc = 0;
        const pl = this.sim.pl;
        this.duel.sendPos({ t: this.sim.t, x: pl.x, z: pl.z, v: this.sim.v, air: !pl.grounded });
      }
    }
    this.render(dt);
  }

  /** Sfida saltata prima della partenza: si torna alla sala sfide. */
  private giveUp(notice: string): void {
    if (this.leaving) return;
    this.leaving = true;
    this.duel?.leave();
    this.scene.start('Duel', { name: this.playerName, character: this.character, notice });
  }

  // ---------- cosa e' successo in gara ----------
  private handleEvents(): void {
    const sim = this.sim;
    for (const e of sim.events) {
      switch (e.type) {
        case 'jump':
          sfx.jump();
          break;
        case 'go':
          this.hintText.setVisible(false);
          this.say('VIA!', '#8cff9a', 700);
          sfx.beep(true);
          break;
        case 'star':
          sfx.star();
          this.stars[e.index].s.setVisible(false);
          this.stars[e.index].glow?.setVisible(false);
          break;
        case 'turbo': {
          sfx.turbo(e.fill);
          const label = e.start ? 'SCATTO!' : e.fill >= 0.9 ? 'PERFETTO!' : e.fill >= RACE.goodFill ? 'BUONO' : 'DEBOLE';
          const color = e.fill >= 0.9 ? '#8cff9a' : e.fill >= RACE.goodFill ? '#ffd54a' : '#ffb14a';
          this.say(`${label}  ${Math.round(e.fill * 100)}%`, color, 900, 76);
          break;
        }
        case 'miss':
          if (e.reason === 'early') this.say('PARTENZA FALSA', '#ff8a8a', 900, 70);
          else if (e.reason === 'lost') this.say('STELLA MANCATA', '#ff8a8a', 800, 64);
          break;
        case 'hit':
        case 'wall':
          sfx.bump();
          this.blink = 0.6;
          break;
        case 'fall':
          sfx.bump();
          this.blink = 0.9;
          this.say('SPLASH!', '#7fd0ff', 700, 70);
          break;
        case 'finish':
          this.finish(e.ms);
          break;
      }
    }
    sim.events.length = 0;

    // conto alla rovescia
    if (sim.t < 0) {
      const n = Math.ceil(-sim.t);
      if (n !== this.lastCount) {
        this.lastCount = n;
        this.say(String(n), '#ffffff', 900);
        sfx.beep();
      }
    }
  }

  /** Scritta grande al centro, che sparisce da sola. */
  private say(text: string, color: string, ms: number, size = 120): void {
    this.tweens.killTweensOf(this.bigText);
    this.bigText.setText(text).setColor(color).setFontSize(size).setAlpha(1).setScale(1.25);
    this.tweens.add({ targets: this.bigText, scale: 1, duration: 160, ease: 'Back.easeOut' });
    this.tweens.add({ targets: this.bigText, alpha: 0, delay: ms * 0.6, duration: ms * 0.4 });
  }

  private finish(ms: number): void {
    if (this.leaving) return;
    this.leaving = true;
    sfx.allGifts();
    this.say('ARRIVO!', '#ffd54a', 1500);
    // il tempo viene registrato subito (anche da ospite); la schermata finale mostra l'esito quando arriva
    const report = reportRace({ ms, track: RACE.track, name: this.playerName }).catch(() => null);
    const player = getSession()?.username ?? null;
    this.duel?.sendFinish(ms);
    this.time.delayedCall(1500, () => {
      this.scene.start('RaceOver', { name: this.playerName, player, character: this.character, ms, report, duel: this.duel ?? undefined });
    });
  }

  // ---------- grafica ----------
  private setFrame(i: number): void {
    if (this.curFrame === i) return;
    this.curFrame = i;
    this.player.setFrame(i);
    const h = CONFIG.playerSize;
    this.player.setDisplaySize((h * this.player.frame.realWidth) / this.player.frame.realHeight, h);
  }

  private applyAmbient(): void {
    const amb = this.sky.ambient;
    this.player.setTint(amb);
    this.shadow.setTint(amb);
    for (const o of this.obstacles) o.s.setTint(amb);
    for (const o of this.stars) o.s.setTint(amb);
  }

  private render(dt: number): void {
    const C = CONFIG;
    const L = C.level;
    const sim = this.sim;
    const pl = sim.pl;

    // posizione "tra un passo e l'altro": cosi' lo scorrimento resta fluido a qualsiasi frequenza dello schermo
    const lead = sim.t >= 0 ? this.acc : 0;
    const px = pl.x + sim.v * lead;
    const pz = pl.grounded ? pl.z : Math.max(pl.z + pl.vz * lead, -400);

    // telecamera: gia' un po' lontana alla partenza, si allontana ancora man mano che si va forte
    const zTarget = Phaser.Math.Linear(RACE_ZOOM.near, RACE_ZOOM.far, Phaser.Math.Clamp((sim.v - RACE.min) / (RACE.max - RACE.min), 0, 1));
    this.cams.setZoom(this.cams.zoom + (zTarget - this.cams.zoom) * Math.min(1, dt * 3));
    this.cams.sort();

    const rawOff = C.playerX - px;
    const off = SNAP_PIXELS ? Math.round(rawOff) : rawOff;   // schermo = mondo + off

    // si parte di giorno e si arriva di notte
    if (this.sky.set(Phaser.Math.Clamp(px / (this.track.length * 0.92), 0, 1))) this.applyAmbient();
    this.scenery.update(px);
    this.water.update(dt, px, this.sky.backAmbient);

    // si disegna solo il pezzo di percorso vicino al giocatore
    const lv = this.track.level;
    this.view.ground = lv.ground.filter((g) => g.x1 > px - 1600 && g.x0 < px + 3200);
    this.view.platforms = lv.platforms.filter((g) => g.x1 > px - 1600 && g.x0 < px + 3200);
    this.terrain.draw(this.view, off, this.sky.ambient, (c) => this.sky.shade(c), 0);

    this.glowT += dt;
    const near = (x: number): boolean => x > px - 1000 && x < px + 2600;
    for (const o of this.obstacles) {
      const on = near(o.x);
      o.s.setVisible(on);
      if (on) o.s.setPosition(o.x + off, L.baselineY - o.z);
    }
    this.stars.forEach((o, i) => {
      const on = near(o.x) && !sim.starTaken(i);
      o.s.setVisible(on);
      o.glow?.setVisible(on);
      if (!on) return;
      o.s.setPosition(o.x + off, L.baselineY - o.z);
      o.glow?.setPosition(o.s.x, o.s.y - 20).setAlpha(0.55 + 0.25 * Math.sin(this.glowT * 5 + o.x * 0.01));
    });

    // partenza e traguardo
    const g = this.lineG;
    g.clear();
    this.drawGate(g, off, 300, 0, false);
    this.drawGate(g, this.track.length + off, 300, lv.supportTop(this.track.length - 5, this.track.length + 5, 9999, 0.5) ?? 0, true);

    // personaggio e ombra
    this.player.setPosition(C.playerX, L.baselineY - pz);
    const fw = L.feetHalfWidth;
    const under = lv.supportTop(px - fw, px + fw, pz, 0.5);
    if (under === null) this.shadow.setVisible(false);
    else {
      const k = 1 / (1 + (pz - under) / 200);
      this.shadow.setVisible(true).setPosition(C.playerX, L.baselineY - under + 2).setDisplaySize(C.shadowWidth * k, 22 * k);
    }
    if (!pl.grounded) this.setFrame(Math.min(KING_SHEET.jumpFrame, KING_SHEET.frames - 1));
    else if (sim.v > 5) {
      this.animT += dt * C.runAnimFps * (sim.v / C.difficulty.startSpeed);
      this.setFrame(Math.floor(this.animT) % KING_SHEET.frames);
    }
    this.blink = Math.max(0, this.blink - dt);
    this.player.setVisible(this.blink <= 0 || Math.floor(this.blink * 14) % 2 === 0);
    this.renderGhost(dt, px, off);

    this.renderHud(dt, px);
  }

  /**
   * L'avversario in pista. La sua posizione arriva qualche volta al secondo: tra un messaggio e l'altro lo si fa
   * avanzare alla sua velocita', e lo si mostra dov'era allo stesso istante di gara in cui sono io.
   */
  private renderGhost(dt: number, px: number, off: number): void {
    const d = this.duel;
    const ghost = this.ghost;
    const tag = this.ghostTag;
    if (!d || !ghost || !tag) return;
    const p = d.oppPos;
    if (!p) {
      ghost.setVisible(false);
      tag.setVisible(false);
      return;
    }
    const C = CONFIG;
    const sim = this.sim;
    const myT = sim.t + (sim.t >= 0 ? this.acc : 0);
    const arrived = d.oppFinishMs !== null && myT * 1000 >= d.oppFinishMs;
    const target = arrived
      ? this.track.length + 160
      : Math.min(p.x + p.v * Phaser.Math.Clamp(myT - p.t, -0.25, 0.5), this.track.length + 160);
    if (!this.ghostSeen || Math.abs(target - this.gx) > 700) {
      this.gx = target;
      this.gz = p.z;
      this.ghostSeen = true;
    } else {
      if (!arrived) this.gx += p.v * dt;
      this.gx += (target - this.gx) * Math.min(1, dt * 6);
      this.gz += (p.z - this.gz) * Math.min(1, dt * 14);
    }
    const on = this.gx > px - 1000 && this.gx < px + 2600;
    ghost.setVisible(on);
    if (on) {
      const f = p.air && !arrived ? Math.min(KING_SHEET.jumpFrame, KING_SHEET.frames - 1) : Math.floor(this.animT) % KING_SHEET.frames;
      if (f !== this.ghostFrame) {
        this.ghostFrame = f;
        ghost.setFrame(f);
        ghost.setDisplaySize((C.playerSize * ghost.frame.realWidth) / ghost.frame.realHeight, C.playerSize);
      }
      ghost.setPosition(this.gx + off, C.level.baselineY - this.gz).setTint(this.sky.ambient);
    }
    // il nome sopra la testa, sempre della stessa dimensione
    const sx = this.cams.screenX(this.gx + off);
    const sy = this.cams.screenY(C.level.baselineY - this.gz - C.playerSize) - 6;
    tag.setVisible(on && sx > 60 && sx < C.width - 60 && sy > 130);
    if (tag.visible) tag.setPosition(sx, sy);
  }

  /** Arco di partenza/traguardo: due pali e uno striscione a scacchi. x = posizione sullo schermo della linea. */
  private drawGate(g: Phaser.GameObjects.Graphics, x: number, height: number, top: number, finish: boolean): void {
    if (x < -600 || x > CONFIG.width + 900) return;
    const base = CONFIG.level.baselineY - top;
    const shade = (c: number): number => this.sky.shade(c);
    g.fillStyle(shade(0x5a483b)).fillRect(x - 6, base - height, 12, height);
    const n = 8;
    const size = 22;
    for (let r = 0; r < 2; r++) {
      for (let c = 0; c < n; c++) {
        const dark = (r + c) % 2 === 0;
        g.fillStyle(shade(finish ? (dark ? 0x14172a : 0xffffff) : dark ? 0xa81c24 : 0xffffff));
        g.fillRect(x + 6 + c * size, base - height + r * size, size, size);
      }
    }
    g.fillStyle(shade(0xffffff), 0.55).fillRect(x - 3, base - 4, 6, 4);
  }

  /** Sfida: tacca dell'avversario sulla barra del percorso e distacco in metri. */
  private renderDuelHud(g: Phaser.GameObjects.Graphics, px: number, p0: number, pw: number): void {
    const d = this.duel;
    if (!d || !this.oppText) return;
    const name = d.opponent.name;
    let text = '';
    let color = '#bfe4ff';
    if (this.waiting) text = '';
    else if (d.oppPos && this.ghostSeen) {
      g.fillStyle(0x10163a).fillRect(p0 + pw * Phaser.Math.Clamp(this.gx / this.track.length, 0, 1) - 4, 78, 8, 22);
      g.fillStyle(0x7fd0ff).fillRect(p0 + pw * Phaser.Math.Clamp(this.gx / this.track.length, 0, 1) - 2, 80, 4, 18);
      const gap = Math.round((px - this.gx) / 100);    // 100 pixel = "un metro"
      if (d.oppFinishMs !== null && this.gx >= this.track.length) {
        text = `${name} è arrivato: ${formatMs(d.oppFinishMs)}`;
        color = '#ff8a8a';
      } else if (gap > 0) {
        text = `Sei davanti a ${name} di ${gap} m`;
        color = '#8cff9a';
      } else if (gap < 0) {
        text = `${name} è davanti di ${-gap} m`;
        color = '#ffb14a';
      } else text = `Testa a testa con ${name}`;
    }
    if (d.oppGone && d.oppFinishMs === null && !this.waiting) {
      text = `${name} si è ritirato`;
      color = '#ffd54a';
    }
    this.oppText.setText(text).setColor(color);
  }

  private renderHud(dt: number, px: number): void {
    const C = CONFIG;
    const sim = this.sim;
    const g = this.hudG;
    g.clear();

    this.timerText.setText(formatMs(sim.finished ? sim.finishMs : Math.max(0, sim.t) * 1000));
    this.streakText.setText(sim.streak >= 2 ? `SERIE ×${sim.streak}` : '');

    // avanzamento lungo il percorso
    const pw = 420;
    const p0 = C.width / 2 - pw / 2;
    const prog = Phaser.Math.Clamp(px / this.track.length, 0, 1);
    g.fillStyle(0x10163a, 0.75).fillRect(p0 - 3, 82, pw + 6, 14);
    g.fillStyle(0x8a90a8).fillRect(p0, 85, pw, 8);
    g.fillStyle(0xffd54a).fillRect(p0, 85, pw * prog, 8);
    this.renderDuelHud(g, px, p0, pw);

    // barra del turbo
    const bx = C.width / 2 - BAR_W / 2;
    const by = C.height - 84;
    // alla partenza la barra non si vede: lo scatto va preso "a orecchio" sul VIA, senza riferimenti
    const atStart = sim.t < RACE.window;
    const bar = atStart ? null : sim.bar();
    if (!atStart) this.drawBarFrame(g, bx, by);
    let label = atStart && sim.t < 0 && !this.waiting ? 'ASPETTA IL VIA...' : '';
    if (bar) {
      const f = Phaser.Math.Clamp(bar.fill, 0, 1);
      const col = f >= 0.9 ? 0x8cff9a : f >= RACE.goodFill ? 0xffd54a : 0xffa13a;
      g.fillStyle(col).fillRect(bx, by, BAR_W * f, BAR_H);
      if (bar.locked !== null) {
        // turbo gia' premuto: resta il segno di dove e' stato preso
        g.fillStyle(0xffffff).fillRect(bx + BAR_W * bar.locked - 3, by - 6, 6, BAR_H + 12);
        label = bar.taken ? '' : 'TURBO PRONTO: PRENDI LA STELLA!';
      } else label = bar.air ? 'STELLA IN ARIA: SALTA E TURBO' : 'STELLA A TERRA: TURBO';
    }
    this.barText.setText(label);
    this.drawButtons(g, dt);
  }

  private drawBarFrame(g: Phaser.GameObjects.Graphics, bx: number, by: number): void {
    g.fillStyle(0x10163a, 0.85).fillRect(bx - 5, by - 5, BAR_W + 10, BAR_H + 10);
    g.fillStyle(0x2e3560).fillRect(bx, by, BAR_W, BAR_H);
    // la zona "buona" (da goodFill in su) e' segnata sul fondo
    g.fillStyle(0x4a5390).fillRect(bx + BAR_W * RACE.goodFill, by, BAR_W * (1 - RACE.goodFill), BAR_H);
  }

  private drawButtons(g: Phaser.GameObjects.Graphics, dt: number): void {
    const C = CONFIG;
    // i due tasti (solo un aiuto visivo: vale tutta la meta' dello schermo)
    this.turboFlash = Math.max(0, this.turboFlash - dt * 4);
    this.jumpFlash = Math.max(0, this.jumpFlash - dt * 4);
    g.fillStyle(0xa81c24, 0.55 + 0.4 * this.turboFlash).fillCircle(150, C.height - 150, 82);
    g.fillStyle(0x1c2140, 0.55 + 0.4 * this.jumpFlash).fillCircle(C.width - 150, C.height - 190, 82);
  }
}
