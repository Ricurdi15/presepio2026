import Phaser from 'phaser';
import { CONFIG } from './config';

// Sfondo delle schermate di menu: notte di Natale. Cielo blu profondo che scalda verso l'orizzonte,
// stelle, una stella piu' grande e il profilo delle dune. Disegnato una volta sola su un canvas.

const TEX = 'menu_backdrop';

function paint(ctx: CanvasRenderingContext2D, W: number, H: number, bigStar: boolean): void {
  // cielo
  const sky = ctx.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, '#050817');
  sky.addColorStop(0.45, '#0e1538');
  sky.addColorStop(0.8, '#2a1c46');
  sky.addColorStop(1, '#4a2440');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, W, H);

  // chiarore caldo all'orizzonte
  const glow = ctx.createRadialGradient(W / 2, H * 0.95, 0, W / 2, H * 0.95, W * 0.55);
  glow.addColorStop(0, 'rgba(255,176,96,0.34)');
  glow.addColorStop(0.45, 'rgba(214,92,84,0.14)');
  glow.addColorStop(1, 'rgba(214,92,84,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);

  // stelle: piu' fitte in alto, si diradano verso l'orizzonte
  let seed = 25122026;
  const rnd = (): number => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < 230; i++) {
    const y = Math.pow(rnd(), 1.7) * H * 0.82;
    const a = (0.25 + rnd() * 0.65) * (1 - y / (H * 0.95));
    ctx.fillStyle = rnd() < 0.18 ? `rgba(255,226,170,${a.toFixed(2)})` : `rgba(255,255,255,${a.toFixed(2)})`;
    ctx.beginPath();
    ctx.arc(rnd() * W, y, rnd() < 0.08 ? 1.9 : 0.6 + rnd() * 0.8, 0, Math.PI * 2);
    ctx.fill();
  }

  // la stella: alone morbido e quattro raggi sottili
  if (bigStar) {
  const sx = W * 0.82;
  const sy = H * 0.2;
  const halo = ctx.createRadialGradient(sx, sy, 0, sx, sy, 150);
  halo.addColorStop(0, 'rgba(255,236,190,0.42)');
  halo.addColorStop(0.3, 'rgba(255,214,150,0.12)');
  halo.addColorStop(1, 'rgba(255,214,150,0)');
  ctx.fillStyle = halo;
  ctx.fillRect(sx - 150, sy - 150, 300, 300);
  ctx.fillStyle = '#fff7e2';
  ctx.beginPath();
  const pts: [number, number][] = [[0, -62], [5, -5], [42, 0], [5, 5], [0, 62], [-5, 5], [-42, 0], [-5, -5]];
  pts.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(sx + x, sy + y) : ctx.lineTo(sx + x, sy + y)));
  ctx.closePath();
  ctx.fill();
  }

  // dune in controluce
  const dune = (base: number, amp: number, phase: number, color: string): void => {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(0, H);
    for (let x = 0; x <= W; x += 16) {
      const t = x / W;
      ctx.lineTo(x, base - amp * (Math.sin(t * 5.1 + phase) * 0.6 + Math.sin(t * 2.3 + phase * 1.7) * 0.4));
    }
    ctx.lineTo(W, H);
    ctx.closePath();
    ctx.fill();
  };
  dune(H - 96, 26, 0.6, '#1c1433');
  dune(H - 58, 22, 2.4, '#0f0b22');
}

/**
 * Aggiunge lo sfondo alla scena (dietro a tutto) con qualche stella che brilla.
 * bigStar = false toglie la stella grande, dove finirebbe sotto ai testi.
 */
export function addBackdrop(scene: Phaser.Scene, bigStar = true): void {
  const W = CONFIG.width;
  const H = CONFIG.height;
  const key = bigStar ? TEX : `${TEX}_plain`;
  if (!scene.textures.exists(key)) {
    const tex = scene.textures.createCanvas(key, W, H);
    if (tex) {
      paint(tex.getContext(), W, H, bigStar);
      tex.refresh();
    }
  }
  if (scene.textures.exists(key)) scene.add.image(0, 0, key).setOrigin(0).setDepth(-100);
  else scene.cameras.main.setBackgroundColor('#0e1538');

  // poche stelle vive, lente: danno movimento senza distrarre
  let seed = 7;
  const rnd = (): number => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < 14; i++) {
    const star = scene.add.circle(rnd() * W, rnd() * H * 0.5, 1.6, 0xffffff, 1).setDepth(-99).setAlpha(0.15);
    scene.tweens.add({
      targets: star,
      alpha: 0.95,
      duration: 1400 + rnd() * 1800,
      delay: rnd() * 2500,
      yoyo: true,
      repeat: -1,
      ease: 'Sine.easeInOut',
    });
  }
}
