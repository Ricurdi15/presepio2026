import Phaser from 'phaser';

// Carattere dell'interfaccia (i file del font sono importati in main.ts)
export const UI_FONT = '"Barlow Condensed", "Arial Narrow", Arial, sans-serif';

// Colore dei tasti: il rosso del logo
export const BTN_COLOR = 0xa81c24;
export const BTN_COLOR_HOVER = 0xc8262f;
export const BTN_COLOR_CSS = '#a81c24';

/** Lo stesso carattere, scritto per stare dentro un attributo style="..." dell'HTML. */
export const UI_FONT_CSS = UI_FONT.replace(/"/g, "'");

/** Riga dei crediti in fondo alla schermata. */
export function addCredits(scene: Phaser.Scene): Phaser.GameObjects.Text {
  return scene.add
    .text(
      scene.scale.width / 2,
      scene.scale.height - 10,
      'Sviluppato da Riccardo Tiberia   ·   Disegni di Tiziano Tiberia',
      { fontFamily: UI_FONT, fontSize: '18px', fontStyle: '600', color: '#8f96b3' },
    )
    .setOrigin(0.5, 1);
}

export function textStyle(
  size: number,
  color = '#ffffff',
  extra: Phaser.Types.GameObjects.Text.TextStyle = {},
): Phaser.Types.GameObjects.Text.TextStyle {
  return { fontFamily: UI_FONT, fontSize: `${size}px`, color, align: 'center', ...extra };
}

// 'pointerdown' (e non 'pointerup') per evitare click accidentali
// se il dito era gia' appoggiato quando compare la schermata.
export function makeButton(
  scene: Phaser.Scene,
  x: number,
  y: number,
  w: number,
  h: number,
  label: string,
  onClick: () => void,
): Phaser.GameObjects.Rectangle {
  const bg = scene.add.rectangle(x, y, w, h, BTN_COLOR).setRounded(8).setInteractive({ useHandCursor: true });
  scene.add.text(x, y, label, textStyle(34, '#ffffff', { fontStyle: 'bold' })).setOrigin(0.5);
  bg.on('pointerover', () => bg.setFillStyle(BTN_COLOR_HOVER));
  bg.on('pointerout', () => bg.setFillStyle(BTN_COLOR));
  bg.on('pointerdown', onClick);
  return bg;
}
