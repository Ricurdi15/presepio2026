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
): Phaser.GameObjects.Zone {
  const box = roundBox(scene, x, y, w, h, 8);
  box.paint(BTN_COLOR);
  scene.add.text(x, y, label, textStyle(34, '#ffffff', { fontStyle: 'bold' })).setOrigin(0.5);
  box.zone.on('pointerover', () => box.paint(BTN_COLOR_HOVER));
  box.zone.on('pointerout', () => box.paint(BTN_COLOR));
  box.zone.on('pointerdown', onClick);
  return box.zone;
}

/** Tasto secondario (scuro con il bordo chiaro): grande abbastanza da premerlo bene con il dito. */
export function makeGhostButton(
  scene: Phaser.Scene,
  x: number,
  y: number,
  w: number,
  h: number,
  label: string,
  onClick: () => void,
  size = 22,
): Phaser.GameObjects.Zone {
  const box = roundBox(scene, x, y, w, h, 8);
  const idle = (): void => box.paint(0x1c2140, 0x8a90a8, 2);
  idle();
  scene.add.text(x, y, label, textStyle(size, '#ffffff', { fontStyle: 'bold' })).setOrigin(0.5);
  box.zone.on('pointerover', () => box.paint(0x2e3560, 0xc9d0e6, 2));
  box.zone.on('pointerout', idle);
  box.zone.on('pointerdown', onClick);
  return box.zone;
}

export interface RoundBox {
  zone: Phaser.GameObjects.Zone;   // area che riceve tocchi e clic
  /** Ridisegna il riquadro: colore di fondo e, se serve, bordo (colore e spessore). */
  paint(fill: number, border?: number, borderWidth?: number): void;
}

/**
 * Riquadro con gli angoli arrotondati, centrato in (x, y). E' disegnato solo con riempimenti pieni (il bordo e'
 * un riquadro piu' grande sotto a quello di fondo): i contorni tracciati e i rettangoli arrotondati di Phaser
 * su alcuni telefoni vengono disegnati male (compaiono dei "raggi").
 */
export function roundBox(scene: Phaser.Scene, x: number, y: number, w: number, h: number, radius: number, hand = true): RoundBox {
  const g = scene.add.graphics();
  const zone = scene.add.zone(x, y, w, h).setInteractive({ useHandCursor: hand });
  const paint = (fill: number, border?: number, bw = 2): void => {
    g.clear();
    const x0 = x - w / 2;
    const y0 = y - h / 2;
    if (border === undefined) {
      g.fillStyle(fill).fillRoundedRect(x0, y0, w, h, radius);
    } else {
      g.fillStyle(border).fillRoundedRect(x0, y0, w, h, radius);
      g.fillStyle(fill).fillRoundedRect(x0 + bw, y0 + bw, w - bw * 2, h - bw * 2, Math.max(1, radius - bw));
    }
  };
  return { zone, paint };
}
