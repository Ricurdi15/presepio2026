import Phaser from 'phaser';
import { CONFIG } from './config';
import { UI_FONT } from './ui';

// HUD di gioco: vite a sinistra, punteggio e avanzamento verso l'obiettivo a destra.
// Tinte piatte, nessun effetto: deve leggersi al volo mentre si corre.

const PLATE = 0x14171f;
const PLATE_ALPHA = 0.74;
const HEART_ON = 0xff5a5f;
const GOLD = 0xffc94a;
const GOLD_CSS = '#ffc94a';
const DIM_CSS = '#aab2c5';
const DEPTH = 1000;

const M = 24;                 // margine dal bordo dello schermo
const HEART = 26;             // larghezza di un cuore
const HEART_GAP = 12;
const SCORE_W = 272;
const SCORE_H = 92;
const PAD = 16;
const SLOT = 44;              // casella di un dono
const SLOT_GAP = 10;
const SLOT_PAD = 10;
const GIFTS_W = SLOT_PAD * 2 + SLOT * 3 + SLOT_GAP * 2;

export class Hud {
  private scene: Phaser.Scene;
  private hearts: Phaser.GameObjects.Graphics;
  private scoreText: Phaser.GameObjects.Text;
  private label: Phaser.GameObjects.Text;
  private goalText: Phaser.GameObjects.Text;
  private bar: Phaser.GameObjects.Graphics;
  private popTween: Phaser.Tweens.Tween | null = null;
  private giftIcons: Phaser.GameObjects.Image[] = [];
  private bonusBar: Phaser.GameObjects.Graphics;
  private lives = -1;
  private reached = false;

  constructor(scene: Phaser.Scene) {
    this.scene = scene;
    const W = CONFIG.width;
    const n = CONFIG.maxLives;

    // ----- vite -----
    const livesW = PAD * 2 + n * HEART + (n - 1) * HEART_GAP;
    scene.add.graphics().setDepth(DEPTH).fillStyle(PLATE, PLATE_ALPHA).fillRoundedRect(M, M, livesW, 52, 14);
    this.hearts = scene.add.graphics().setDepth(DEPTH + 1);

    // ----- punteggio -----
    const x0 = W - M - SCORE_W;
    scene.add.graphics().setDepth(DEPTH).fillStyle(PLATE, PLATE_ALPHA).fillRoundedRect(x0, M, SCORE_W, SCORE_H, 14);
    const small = { fontFamily: UI_FONT, fontSize: '17px', fontStyle: '600', color: DIM_CSS, letterSpacing: 1.5 };
    this.label = scene.add.text(x0 + PAD, M + 11, 'PUNTI', small).setDepth(DEPTH + 1);
    this.goalText = scene.add
      .text(W - M - PAD, M + 11, `OBIETTIVO ${CONFIG.targetScore}`, small)
      .setOrigin(1, 0)
      .setDepth(DEPTH + 1);
    this.scoreText = scene.add
      .text(W - M - PAD, M + 54, '0', { fontFamily: UI_FONT, fontSize: '46px', fontStyle: '700', color: '#ffffff' })
      .setOrigin(1, 0.5)
      .setDepth(DEPTH + 1);
    this.bar = scene.add.graphics().setDepth(DEPTH + 1);

    // ----- i tre doni: caselle al centro, vuote (sagoma scura) finche' non li raccogli -----
    const gx = (W - GIFTS_W) / 2;
    const plate = scene.add.graphics().setDepth(DEPTH);
    plate.fillStyle(PLATE, PLATE_ALPHA).fillRoundedRect(gx, M, GIFTS_W, 52, 14);
    CONFIG.gifts.forEach((gd, i) => {
      const cx = gx + SLOT_PAD + SLOT / 2 + i * (SLOT + SLOT_GAP);
      plate.fillStyle(0xffffff, 0.08).fillRoundedRect(cx - SLOT / 2, M + 4, SLOT, SLOT, 9);
      const icon = scene.add.image(cx, M + 26, gd.key).setDepth(DEPTH + 1);
      icon.setScale(Math.min(34 / icon.width, 34 / icon.height));
      icon.setTint(0x000000).setAlpha(0.4);
      this.giftIcons.push(icon);
    });
    this.bonusBar = scene.add.graphics().setDepth(DEPTH + 1);

    this.setLives(n);
    this.setScore(0, false);
  }

  setLives(lives: number): void {
    if (lives === this.lives) return;
    const lost = this.lives >= 0 && lives < this.lives;
    this.lives = lives;

    const g = this.hearts;
    g.clear();
    for (let i = 0; i < CONFIG.maxLives; i++) {
      const cx = M + PAD + HEART / 2 + i * (HEART + HEART_GAP);
      if (i < lives) g.fillStyle(HEART_ON, 1);
      else g.fillStyle(0xffffff, 0.2);
      drawHeart(g, cx, M + 26, HEART);
    }
    // un colpo si deve notare anche senza guardare l'HUD: lampeggio dei cuori
    if (lost) {
      this.scene.tweens.killTweensOf(g);
      g.setAlpha(1);
      this.scene.tweens.add({ targets: g, alpha: 0.25, duration: 90, yoyo: true, repeat: 2 });
    }
  }

  setScore(score: number, animate = true): void {
    this.scoreText.setText(String(score));

    const target = CONFIG.targetScore;
    const k = Phaser.Math.Clamp(score / target, 0, 1);
    const x = CONFIG.width - M - SCORE_W + PAD;
    const y = M + SCORE_H - 13;
    const w = SCORE_W - PAD * 2;
    this.bar.clear();
    this.bar.fillStyle(0xffffff, 0.18).fillRoundedRect(x, y, w, 5, 2.5);
    if (k > 0) this.bar.fillStyle(GOLD, 1).fillRoundedRect(x, y, Math.max(5, w * k), 5, 2.5);

    if (score >= target && !this.reached) {
      this.reached = true;
      this.goalText.setText('OBIETTIVO RAGGIUNTO').setColor(GOLD_CSS);
      // le due scritte stanno sulla stessa riga: se non c'e' spazio si usa la forma corta
      if (this.label.width + this.goalText.width + 14 > SCORE_W - PAD * 2) this.goalText.setText('RAGGIUNTO');
      this.scoreText.setColor(GOLD_CSS);
    }

    if (animate) {
      this.popTween?.stop();
      this.scoreText.setScale(1.16);
      this.popTween = this.scene.tweens.add({ targets: this.scoreText, scale: 1, duration: 160, ease: 'Quad.easeOut' });
    }
  }

  /** Accende la casella del dono raccolto. */
  setGift(i: number): void {
    const icon = this.giftIcons[i];
    if (!icon) return;
    icon.clearTint().setAlpha(1);
    const s = icon.scale;
    icon.setScale(s * 1.7);
    this.scene.tweens.add({ targets: icon, scale: s, duration: 320, ease: 'Back.easeOut' });
  }

  /** Dono mancato: la casella resta spenta, con una croce. */
  setGiftMissed(i: number): void {
    const icon = this.giftIcons[i];
    if (!icon) return;
    icon.setAlpha(0.18);
    this.scene.add
      .text(icon.x, icon.y, '✕', { fontFamily: 'Arial, sans-serif', fontSize: '26px', color: '#ff6b6b' })
      .setOrigin(0.5)
      .setDepth(DEPTH + 2);
  }

  /** Barra sotto le caselle con il tempo che resta al premio (frazione 0..1; 0 = nascosta). */
  setBonus(frac: number): void {
    const g = this.bonusBar;
    g.clear();
    if (frac <= 0) return;
    const x = (CONFIG.width - GIFTS_W) / 2;
    const y = M + 52 + 6;
    g.fillStyle(PLATE, PLATE_ALPHA).fillRoundedRect(x, y, GIFTS_W, 7, 3.5);
    g.fillStyle(GOLD, 1).fillRoundedRect(x, y, Math.max(7, GIFTS_W * frac), 7, 3.5);
  }

  /** Scritta dorata che sale e svanisce (nome del dono raccolto, premio dei tre doni). */
  announce(x: number, y: number, text: string, size = 40, duration = 950): void {
    const t = this.scene.add
      .text(x, y, text, {
        fontFamily: UI_FONT, fontSize: `${size}px`, fontStyle: '700', color: GOLD_CSS, stroke: '#14171f', strokeThickness: Math.round(size / 6),
      })
      .setOrigin(0.5, 1)
      .setDepth(DEPTH - 1)
      .setScale(0.6);
    this.scene.tweens.add({ targets: t, scale: 1, duration: 180, ease: 'Back.easeOut' });
    this.scene.tweens.add({
      targets: t,
      y: y - 60,
      alpha: 0,
      delay: duration * 0.45,
      duration: duration * 0.55,
      ease: 'Quad.easeIn',
      onComplete: () => t.destroy(),
    });
  }

  /** "+N" che sale e svanisce nel punto in cui hai raccolto l'oggetto. */
  popup(x: number, y: number, points: number): void {
    const t = this.scene.add
      .text(x, y, `+${points}`, {
        fontFamily: UI_FONT, fontSize: '30px', fontStyle: '700', color: '#ffffff', stroke: '#14171f', strokeThickness: 5,
      })
      .setOrigin(0.5, 1)
      .setDepth(DEPTH - 1);
    this.scene.tweens.add({
      targets: t,
      y: y - 46,
      alpha: 0,
      duration: 520,
      ease: 'Quad.easeOut',
      onComplete: () => t.destroy(),
    });
  }
}

/** Cuore pieno centrato in (cx, cy), largo w: due cerchi e un triangolo. */
function drawHeart(g: Phaser.GameObjects.Graphics, cx: number, cy: number, w: number): void {
  const r = w * 0.27;
  const top = cy - w * 0.16;
  g.fillCircle(cx - r * 0.92, top, r);
  g.fillCircle(cx + r * 0.92, top, r);
  g.fillTriangle(cx - r * 1.86, top + r * 0.38, cx + r * 1.86, top + r * 0.38, cx, cy + w * 0.46);
}
