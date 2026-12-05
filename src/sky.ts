import Phaser from 'phaser';
import { CONFIG } from './config';

// Cielo a gradiente che passa da giorno a tramonto a notte, stelle, luce ambiente e stella cometa.
// Tutto dipende da un solo numero: n = 0 (pieno giorno) ... 1 (notte fonda).

interface Key {
  n: number;
  top: number;      // colore in alto
  mid: number;      // colore a meta' cielo
  low: number;      // colore all'orizzonte
  ambient: number;  // tinta del primo piano (personaggio, nemici, doni, terreno): resta chiara anche di notte
  back: number;     // tinta dello sfondo (montagne, colline, acqua): piu' scura, cosi' il primo piano stacca
}

// Tappe della transizione (si interpolano tra loro). Per cambiare l'atmosfera basta toccare questi colori.
const KEYS: Key[] = [
  { n: 0,    top: 0x3f9be0, mid: 0x87ceeb, low: 0xd4eefa, ambient: 0xffffff, back: 0xf2f2f2 },  // giorno
  { n: 0.38, top: 0x4279bd, mid: 0xf0b98a, low: 0xffdca6, ambient: 0xfff0e0, back: 0xe8cdb4 },  // ora dorata
  { n: 0.62, top: 0x2b2f70, mid: 0xc65f78, low: 0xff9c5e, ambient: 0xf2d2c4, back: 0xb88c80 },  // tramonto
  { n: 0.82, top: 0x111743, mid: 0x3b3068, low: 0x8b4c79, ambient: 0xd0cdec, back: 0x6c689a },  // crepuscolo
  { n: 1,    top: 0x060a1c, mid: 0x0e1736, low: 0x1c2a52, ambient: 0xc2c9ea, back: 0x4a5482 },  // notte
];

const TEX = 'sky_gradient';
const TEX_H = 256;
const HORIZON = CONFIG.level.baselineY / CONFIG.height;   // sotto questa frazione c'e' il terreno

function mix(a: number, b: number, t: number): number {
  const r = ((a >> 16) & 255) + (((b >> 16) & 255) - ((a >> 16) & 255)) * t;
  const g = ((a >> 8) & 255) + (((b >> 8) & 255) - ((a >> 8) & 255)) * t;
  const bl = (a & 255) + ((b & 255) - (a & 255)) * t;
  return (Math.round(r) << 16) | (Math.round(g) << 8) | Math.round(bl);
}

const css = (c: number): string => `#${c.toString(16).padStart(6, '0')}`;

export class Sky {
  private scene: Phaser.Scene;
  private tex: Phaser.Textures.CanvasTexture;
  private stars: Phaser.GameObjects.Graphics[] = [];
  private lastN = -1;
  private amb = 0xffffff;
  private ambBack = 0xffffff;

  constructor(scene: Phaser.Scene) {
    this.scene = scene;
    const W = CONFIG.width;
    const H = CONFIG.height;

    // il gradiente e' una piccola texture ridisegnata quando cambia l'ora, stirata su tutto lo schermo
    const existing = scene.textures.exists(TEX) ? scene.textures.get(TEX) : scene.textures.createCanvas(TEX, 4, TEX_H);
    this.tex = existing as Phaser.Textures.CanvasTexture;
    scene.add.image(0, 0, TEX).setOrigin(0).setDisplaySize(W, H).setDepth(-300);

    // stelle: posizioni fisse (sempre le stesse), su due livelli che brillano sfasati
    let seed = 20261225;
    const rnd = (): number => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    for (let layer = 0; layer < 2; layer++) {
      const g = scene.add.graphics().setDepth(-290).setAlpha(0);
      for (let i = 0; i < 55; i++) {
        const x = rnd() * W;
        const y = 8 + rnd() * (CONFIG.level.baselineY - 170);
        const big = rnd() < 0.12;
        g.fillStyle(rnd() < 0.2 ? 0xffe9b8 : 0xffffff, 0.55 + rnd() * 0.45);
        g.fillCircle(x, y, big ? 2.2 : 0.9 + rnd() * 0.7);
      }
      this.stars.push(g);
    }

    this.set(0);
  }

  /** Tinta della luce ambiente attuale (da passare a setTint degli sprite). */
  get ambient(): number {
    return this.amb;
  }

  /** Tinta, piu' scura, per gli elementi di sfondo. */
  get backAmbient(): number {
    return this.ambBack;
  }

  /** Applica la luce ambiente a un colore (per cio' che e' disegnato a mano, come il terreno). */
  shade(color: number): number {
    const a = this.amb;
    const r = (((color >> 16) & 255) * ((a >> 16) & 255)) / 255;
    const g = (((color >> 8) & 255) * ((a >> 8) & 255)) / 255;
    const b = ((color & 255) * (a & 255)) / 255;
    return (Math.round(r) << 16) | (Math.round(g) << 8) | Math.round(b);
  }

  /** Imposta l'ora (n = 0 giorno ... 1 notte). Ritorna true se la luce ambiente e' cambiata. */
  set(n: number): boolean {
    n = Phaser.Math.Clamp(n, 0, 1);
    const changed = Math.abs(n - this.lastN) >= 0.003;
    if (changed) {
      this.lastN = n;
      let i = 0;
      while (i < KEYS.length - 2 && n > KEYS[i + 1].n) i++;
      const a = KEYS[i];
      const b = KEYS[i + 1];
      const t = Phaser.Math.Clamp((n - a.n) / (b.n - a.n), 0, 1);
      this.amb = mix(a.ambient, b.ambient, t);
      this.ambBack = mix(a.back, b.back, t);

      const ctx = this.tex.getContext();
      const grad = ctx.createLinearGradient(0, 0, 0, TEX_H);
      grad.addColorStop(0, css(mix(a.top, b.top, t)));
      grad.addColorStop(HORIZON * 0.62, css(mix(a.mid, b.mid, t)));
      grad.addColorStop(HORIZON, css(mix(a.low, b.low, t)));
      grad.addColorStop(1, css(mix(a.low, b.low, t)));
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 4, TEX_H);
      this.tex.refresh();
    }

    // le stelle compaiono dal tramonto in poi e brillano piano
    const vis = Phaser.Math.Easing.Sine.InOut(Phaser.Math.Clamp((n - 0.58) / 0.36, 0, 1));
    const time = this.scene.time.now / 1000;
    this.stars[0].setAlpha(vis * (0.8 + 0.2 * Math.sin(time * 1.7)));
    this.stars[1].setAlpha(vis * (0.8 + 0.2 * Math.sin(time * 1.1 + 2)));
    return changed;
  }

  /** La stella cometa attraversa il cielo da sinistra a destra, nella direzione di marcia. */
  comet(): void {
    const W = CONFIG.width;
    const ADD = Phaser.BlendModes.ADD;
    // il disegno ha la stella a sinistra e la coda a destra: specchiato, la coda resta dietro
    const img = this.scene.add.image(0, 0, 'comet').setFlipX(true);
    img.setScale(210 / img.width);
    // alone: uno largo e tenue su tutta la cometa, uno piu' intenso sulla stella (che ora e' a destra)
    const halo = this.scene.add.image(10, 0, 'glow').setDisplaySize(420, 190).setBlendMode(ADD).setAlpha(0.55);
    const core = this.scene.add.image(68, -6, 'glow').setDisplaySize(190, 190).setBlendMode(ADD).setAlpha(0.9);
    const comet = this.scene.add.container(-240, 200, [halo, core, img]).setDepth(-250).setAngle(-6);
    const duration = 3400;
    this.scene.tweens.add({ targets: comet, x: W + 260, duration, ease: 'Sine.easeInOut', onComplete: () => comet.destroy() });
    this.scene.tweens.add({ targets: comet, y: 110, duration, ease: 'Sine.easeOut' });
    this.scene.tweens.add({ targets: core, scale: core.scale * 1.25, alpha: 0.65, duration: 260, yoyo: true, repeat: -1 });
  }
}
