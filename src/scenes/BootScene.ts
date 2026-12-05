import Phaser from 'phaser';
import { ASSET_FILES, CHARACTERS, CONFIG, KING_SHEET } from '../config';
import { deadKey, getCharacter, loadSelected, runKey } from '../characters';

// Carica tutte le immagini, prepara le animazioni e genera l'ombra del personaggio.
export class BootScene extends Phaser.Scene {
  constructor() {
    super('Boot');
  }

  preload(): void {
    const K = KING_SHEET;
    for (const c of CHARACTERS) {
      this.load.spritesheet(runKey(c.id), c.run, { frameWidth: K.frameWidth, frameHeight: K.frameHeight });
      this.load.image(deadKey(c.id), c.dead);
    }
    for (const p of CONFIG.pickups) this.load.image(p.key, p.path);
    for (const o of CONFIG.obstacles) {
      if (o.sheet) this.load.spritesheet(o.key, o.path, { frameWidth: o.sheet.frameWidth, frameHeight: o.sheet.frameHeight });
      else this.load.image(o.key, o.path);
    }
    for (const [key, path] of Object.entries(ASSET_FILES)) this.load.image(key, path);
  }

  create(): void {
    this.makeAnimations();
    this.makeTextures();

    // i testi di Phaser sono disegnati su canvas: il font deve essere gia' caricato, altrimenti restano in Arial
    const fonts = Promise.all([
      document.fonts.load('600 20px "Barlow Condensed"'),
      document.fonts.load('700 20px "Barlow Condensed"'),
    ]).catch(() => undefined);
    const timeout = new Promise((r) => setTimeout(r, 2000));
    void Promise.race([fonts, timeout]).then(() => {
      // Scorciatoie solo in sviluppo (aggiungi i parametri all'indirizzo):
      //   ?autostart                         salta le schermate iniziali
      //   ?autostart&score=600&t=48          parte con quel punteggio e a quel secondo di gioco
      //   ?autostart&char=kevin              con quel personaggio (anche se bloccato)
      //   ?autostart&peek=1500               inquadra il livello 1500 pixel piu' avanti (per controllare la grafica)
      //   ?autostart&select                  apre la scelta del personaggio
      //   ?autostart&gameover&score=900&user=Mario   apre la schermata finale
      const q = new URLSearchParams(location.search);
      if (!import.meta.env.DEV || !q.has('autostart')) {
        this.scene.start('Name');
        return;
      }
      const character = CHARACTERS.find((c) => c.id === q.get('char'))?.id ?? loadSelected().id;
      const score = Number(q.get('score')) || 0;
      if (q.has('gameover')) {
        this.scene.start('GameOver', {
          name: q.get('user') ?? 'Test', player: q.get('user'), character: getCharacter(character).id,
          score, win: score >= CONFIG.targetScore, report: Promise.resolve(null),
        });
      } else if (q.has('select')) {
        this.scene.start('Select', { name: 'Test' });
      } else {
        this.scene.start('Game', { name: 'Test', character, score, t: Number(q.get('t')) || 0, peek: Number(q.get('peek')) || 0 });
      }
    });
  }

  private makeAnimations(): void {
    const add = (key: string, frames: number, fps: number): void => {
      if (this.anims.exists(key)) return;
      this.anims.create({
        key,
        frames: this.anims.generateFrameNumbers(key, { start: 0, end: frames - 1 }),
        frameRate: fps,
        repeat: -1,
      });
    };
    for (const c of CHARACTERS) add(runKey(c.id), KING_SHEET.frames, KING_SHEET.fps);
    for (const o of CONFIG.obstacles) if (o.sheet) add(o.key, o.sheet.frames, o.sheet.fps);
  }

  private makeTextures(): void {
    const tex = this.textures;
    const g = this.make.graphics({ x: 0, y: 0 }, false);

    if (!tex.exists('shadow')) {
      g.fillStyle(0x000000, 0.35);
      g.fillEllipse(32, 10, 60, 18);
      g.generateTexture('shadow', 64, 20);
      g.clear();
    }
    g.destroy();
  }
}
