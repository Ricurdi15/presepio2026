import Phaser from 'phaser';
import { CONFIG } from '../config';
import { addBackdrop } from '../backdrop';
import { addCredits, roundBox, textStyle } from '../ui';
import { openRules } from '../rules';
import { openRaceRules, raceRulesSeen } from '../raceRules';
import { fetchLeaderboard, fetchMyBests, fetchRaceBoard } from '../api';
import { formatMs } from '../race/sim';
import { getSession } from '../session';

export type GameMode = 'classic' | 'race';

// Scelta del gioco, dopo l'accesso: il Classic (punti e doni) oppure la Corsa dei cammelli (gara a tempo).
export class ModeScene extends Phaser.Scene {
  private playerName = 'Player';

  constructor() {
    super('Mode');
  }

  init(data: { name?: string }): void {
    this.playerName = data.name ?? 'Player';
  }

  /** Riempie le righe dei record nei due riquadri: "Record: ... (di chi)" e, con un account, "Il tuo: ...". */
  private showBests(classic: Phaser.GameObjects.Text, race: Phaser.GameObjects.Text): void {
    const alive = (): boolean => this.sys.isActive() && classic.active;
    const top: { classic: string; race: string } = { classic: '', race: '' };
    const mine: { classic: string; race: string } = { classic: '', race: '' };
    const draw = (): void => {
      if (!alive()) return;
      classic.setText([top.classic, mine.classic].filter(Boolean).join('   ·   '));
      race.setText([top.race, mine.race].filter(Boolean).join('   ·   '));
    };
    const session = getSession();
    if (session && session.best > 0) mine.classic = `Il tuo: ${session.best}`;
    draw();
    void fetchLeaderboard().then((rows) => {
      if (rows[0]) top.classic = `Record: ${rows[0].score} (${rows[0].name})`;
      draw();
    }, () => undefined);
    void fetchRaceBoard().then((rows) => {
      if (rows[0]) top.race = `Record: ${formatMs(rows[0].ms)} (${rows[0].name})`;
      draw();
    }, () => undefined);
    if (session) {
      void fetchMyBests().then((b) => {
        if (b.best > 0) mine.classic = `Il tuo: ${b.best}`;
        if (b.raceBestMs) mine.race = `Il tuo: ${formatMs(b.raceBestMs)}`;
        draw();
      }, () => undefined);
    }
  }

  create(): void {
    const W = CONFIG.width;
    addBackdrop(this);
    if (this.textures.exists('logo')) {
      const logo = this.add.image(W / 2, 120, 'logo');
      logo.setScale(210 / logo.height);
    }
    this.add.text(W / 2, 262, 'SCEGLI IL GIOCO', textStyle(40, '#ffffff', { fontStyle: 'bold' })).setOrigin(0.5);

    // Un riquadro risponde solo a un tocco INIZIATO su di lui in questa schermata. Senza questo controllo, il dito
    // che ha appena premuto START nella schermata prima, sollevandosi, "premeva" anche il riquadro che gli compare sotto.
    const tap = (zone: Phaser.GameObjects.Zone, action: () => void): void => {
      let armed = false;
      zone.on('pointerdown', () => (armed = true));
      zone.on('pointerout', () => (armed = false));
      zone.on('pointerup', () => {
        if (!armed) return;
        armed = false;
        action();
      });
    };

    const card = (x: number, title: string, lines: string, mode: GameMode, badge?: string): Phaser.GameObjects.Text => {
      const w = 500;
      const h = 270;
      const y = 430;
      const box = roundBox(this, x, y, w, h, 18);
      const idle = (): void => box.paint(0x161c44, 0x8a90a8, 3);
      idle();
      this.add.text(x, y - 92, title, textStyle(46, '#ffd54a', { fontStyle: 'bold' })).setOrigin(0.5);
      this.add.text(x, y - 12, lines, textStyle(25, '#dfe4f5', { align: 'center', lineSpacing: 6, wordWrap: { width: w - 60 } })).setOrigin(0.5);
      // i record di questo gioco: quello assoluto e il proprio (arrivano dal server un attimo dopo)
      const bests = this.add.text(x, y + 60, '', textStyle(22, '#ffd54a', { fontStyle: 'bold' })).setOrigin(0.5);
      this.add.text(x, y + 104, 'GIOCA', textStyle(30, '#ffffff', { fontStyle: 'bold' })).setOrigin(0.5);
      if (badge) {
        const b = roundBox(this, x + w / 2 - 78, y - h / 2 + 4, 132, 40, 20, false);
        b.paint(0x1f9d55, 0xffffff, 2);
        b.zone.disableInteractive();
        this.add.text(x + w / 2 - 78, y - h / 2 + 4, badge, textStyle(22, '#ffffff', { fontStyle: 'bold' })).setOrigin(0.5);
      }
      box.zone.on('pointerover', () => box.paint(0x232b66, 0xffd54a, 3));
      box.zone.on('pointerout', idle);
      const go = (): void => {
        if (this.sys.isActive()) this.scene.start('Select', { name: this.playerName, mode });
      };
      // la prima volta che si sceglie la corsa si apre il suo regolamento
      tap(box.zone, () => (mode === 'race' && !raceRulesSeen() ? openRaceRules(go) : go()));

      // regolamento del gioco, sotto il riquadro
      const pill = roundBox(this, x, y + h / 2 + 38, 230, 44, 22);
      const pillIdle = (): void => pill.paint(0x1c2140, 0x8a90a8, 2);
      pillIdle();
      this.add.text(x, y + h / 2 + 38, 'COME SI GIOCA', textStyle(22, '#ffffff', { fontStyle: 'bold' })).setOrigin(0.5);
      pill.zone.on('pointerover', () => pill.paint(0x2e3560, 0x8a90a8, 2));
      pill.zone.on('pointerout', pillIdle);
      tap(pill.zone, () => (mode === 'race' ? openRaceRules() : openRules()));
      return bests;
    };
    const classicBests = card(W / 2 - 270, 'CLASSIC', 'Corri verso il presepe, raccogli stelle\ne i tre doni dei Magi.\nPiù punti fai, più sali in classifica.', 'classic');
    const raceBests = card(W / 2 + 270, 'CORSA DEI CAMMELLI', 'Gara a tempo su un percorso uguale per tutti.\nUsa il turbo al momento giusto:\nvince il tempo più basso.', 'race', 'ONLINE');

    this.showBests(classicBests, raceBests);

    const back = this.add
      .text(40, 34, '‹ Indietro', textStyle(28, '#c9d0e6', { fontStyle: 'bold' }))
      .setOrigin(0, 0.5)
      .setInteractive({ useHandCursor: true });
    back.on('pointerdown', () => this.scene.start('Name'));
    addCredits(this);
  }
}
