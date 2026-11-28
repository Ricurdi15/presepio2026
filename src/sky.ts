import Phaser from 'phaser';
import { CONFIG } from './config';

// Cielo a gradiente che passa da giorno a tramonto a notte, stelle, luce ambiente e stella cometa.
// Tutto dipende da un solo numero: n = 0 (pieno giorno) ... 1 (notte fonda).

interface Key {
  n: number;
  top: number;      // colore in alto
  mid: number;      // colore a meta' cielo
  low: number;      // colore all'orizzonte
  ambient: number;  // tinta che moltiplica sprite e terreno
}

// Tappe della transizione (si interpolano tra loro). Per cambiare l'atmosfera basta toccare questi colori.
const KEYS: Key[] = [
  { n: 0,    top: 0x3f9be0, mid: 0x87ceeb, low: 0xd4eefa, ambient: 0xffffff },  // giorno
  { n: 0.38, top: 0x4279bd, mid: 0xf0b98a, low: 0xffdca6, ambient: 0xffe6cc },  // ora dorata
  { n: 0.62, top: 0x2b2f70, mid: 0xc65f78, low: 0xff9c5e, ambient: 0xdcae9e },  // tramonto
  { n: 0.82, top: 0x111743, mid: 0x3b3068, low: 0x8b4c79, ambient: 0x9692c4 },  // crepuscolo
  { n: 1,    top: 0x060a1c, mid: 0x0e1736, low: 0x1c2a52, ambient: 0x6e7ab0 },  // notte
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
    const g = this.scene.add.graphics().setDepth(-250);

    // coda: strisce sempre piu' sottili e trasparenti verso sinistra
    const LEN = 300;
    const STEPS = 14;
    for (let i = 0; i < STEPS; i++) {
      const t0 = i / STEPS;
      const t1 = (i + 1) / STEPS;
      const h0 = 15 * (1 - t0);
      const h1 = 15 * (1 - t1);
      g.fillStyle(mix(0xfff6d6, 0xffc46b, t0), 0.75 * (1 - t0) * (1 - t0));
      g.fillTriangle(-LEN * t0, -h0, -LEN * t0, h0, -LEN * t1, h1);
      g.fillTriangle(-LEN * t0, -h0, -LEN * t1, -h1, -LEN * t1, h1);
    }
    // alone e stella a quattro punte
    g.fillStyle(0xfff1c2, 0.16).fillCircle(0, 0, 34);
    g.fillStyle(0xfff1c2, 0.28).fillCircle(0, 0, 21);
    g.fillStyle(0xfffbea, 1);
    g.fillTriangle(-34, 0, 34, 0, 0, 7).fillTriangle(-34, 0, 34, 0, 0, -7);
    g.fillTriangle(0, -34, 0, 34, 7, 0).fillTriangle(0, -34, 0, 34, -7, 0);
    g.fillCircle(0, 0, 11);

    g.setPosition(-80, 190).setAngle(-7);
    this.scene.tweens.add({ targets: g, x: W + LEN + 80, duration: 6500, ease: 'Sine.easeInOut', onComplete: () => g.destroy() });
    this.scene.tweens.add({ targets: g, y: 105, duration: 6500, ease: 'Sine.easeOut' });
  }
}
