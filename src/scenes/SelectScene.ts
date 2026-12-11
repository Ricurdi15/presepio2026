import Phaser from 'phaser';
import { CHARACTERS, CONFIG } from '../config';
import type { CharacterDef } from '../config';
import { addBackdrop } from '../backdrop';
import { isUnlocked, loadSelected, runKey, saveSelected } from '../characters';
import { getSession } from '../session';
import { addCredits, makeButton, roundBox, textStyle } from '../ui';
import type { RoundBox } from '../ui';

const CARD_W = 250;
const CARD_H = 300;
const GAP = 34;
const CARD_Y = 330;
const GOLD = 0xffc94a;
const CARD_FILL = 0x10142c;
const CARD_FILL_ON = 0x1a2046;
const CARD_BORDER = 0x2e3350;

interface Card {
  def: CharacterDef;
  unlocked: boolean;
  frame: RoundBox;
  sprite: Phaser.GameObjects.Sprite;
}

// Scelta del personaggio: i tre Re Magi piu' quello segreto (bloccato finche' non raggiungi l'obiettivo).
export class SelectScene extends Phaser.Scene {
  private playerName = 'Player';
  private cards: Card[] = [];
  private index = 0;
  private mode: 'classic' | 'race' = 'classic';   // il gioco scelto: decide cosa parte con START

  constructor() {
    super('Select');
  }

  init(data: { name?: string; mode?: 'classic' | 'race' }): void {
    this.playerName = data.name ?? 'Player';
    this.mode = data.mode ?? 'classic';
  }

  create(): void {
    const W = CONFIG.width;
    addBackdrop(this, false);
    this.add.text(W / 2, 78, 'SCEGLI IL TUO RE', textStyle(54, '#ffffff', { fontStyle: 'bold' })).setOrigin(0.5);

    const n = CHARACTERS.length;
    const x0 = (W - (n * CARD_W + (n - 1) * GAP)) / 2 + CARD_W / 2;
    this.cards = CHARACTERS.map((def, i) => this.makeCard(def, x0 + i * (CARD_W + GAP), i));

    const current = loadSelected();
    this.select(Math.max(0, this.cards.findIndex((c) => c.def.id === current.id)));

    if (this.mode === 'race') {
      // corsa: da soli (solo il tempo in classifica) oppure 1 contro 1 in diretta
      makeButton(this, W / 2 - 170, 592, 320, 76, 'GIOCA DA SOLO', () => this.start());
      makeButton(this, W / 2 + 170, 592, 320, 76, 'SFIDA ONLINE', () => this.start(true));
    } else makeButton(this, W / 2, 592, 300, 76, 'START', () => this.start());
    const back = this.add
      .text(W / 2, 660, 'Indietro', textStyle(22, '#a9b0c9'))
      .setOrigin(0.5)
      .setInteractive({ useHandCursor: true });
    back.on('pointerdown', () => this.scene.start('Mode', { name: this.playerName }));
    addCredits(this);

    const kb = this.input.keyboard;
    kb?.on('keydown-LEFT', () => this.move(-1));
    kb?.on('keydown-RIGHT', () => this.move(1));
    kb?.on('keydown-ENTER', () => this.start());
  }

  private makeCard(def: CharacterDef, x: number, i: number): Card {
    const unlocked = isUnlocked(def);
    const frame = roundBox(this, x, CARD_Y, CARD_W, CARD_H, 14, unlocked);
    frame.paint(CARD_FILL, CARD_BORDER, 2);

    const sprite = this.add.sprite(x, CARD_Y + 52, runKey(def.id)).setOrigin(0.5, 1);
    sprite.setScale(170 / sprite.height);

    if (unlocked) {
      this.add.text(x, CARD_Y + 98, def.name.toUpperCase(), textStyle(32, '#ffffff', { fontStyle: 'bold' })).setOrigin(0.5);
      // un tocco sceglie; un secondo tocco sullo stesso personaggio fa partire
      frame.zone.on('pointerdown', () => (this.index === i ? this.start() : this.select(i)));
    } else {
      sprite.setTint(0x000000).setAlpha(0.7);   // solo la sagoma
      this.add.text(x, CARD_Y - 30, '?', textStyle(96, '#ffffff', { fontStyle: 'bold' })).setOrigin(0.5).setAlpha(0.85);
      this.add.text(x, CARD_Y + 84, '???', textStyle(32, '#ffffff', { fontStyle: 'bold' })).setOrigin(0.5);
      const how = getSession()
        ? `Raggiungi ${CONFIG.targetScore} punti\nper sbloccarlo`
        : `Accedi e raggiungi ${CONFIG.targetScore} punti\nper sbloccarlo`;
      this.add.text(x, CARD_Y + 124, how, textStyle(17, '#ffd98a', { lineSpacing: 2 })).setOrigin(0.5);
    }
    return { def, unlocked, frame, sprite };
  }

  private move(dir: number): void {
    // salta i personaggi bloccati
    let i = this.index;
    for (let k = 0; k < this.cards.length; k++) {
      i = (i + dir + this.cards.length) % this.cards.length;
      if (this.cards[i].unlocked) break;
    }
    this.select(i);
  }

  private select(i: number): void {
    if (!this.cards[i].unlocked) return;
    this.index = i;
    this.cards.forEach((c, k) => {
      const on = k === i;
      c.frame.paint(on ? CARD_FILL_ON : CARD_FILL, on ? GOLD : CARD_BORDER, on ? 4 : 2);
      if (!c.unlocked) return;
      // corre solo il personaggio scelto
      if (on) c.sprite.play(runKey(c.def.id), true);
      else c.sprite.stop().setFrame(0);
    });
  }

  private start(online = false): void {
    const def = this.cards[this.index].def;
    saveSelected(def.id);
    const next = this.mode !== 'race' ? 'Game' : online ? 'Duel' : 'Race';
    this.scene.start(next, { name: this.playerName, character: def.id });
  }
}
