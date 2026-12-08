import Phaser from 'phaser';
import { CONFIG, SNAP_PIXELS } from './config';

// Paesaggio di sfondo, in tre strati che scorrono a velocita' diverse (piu' lontano = piu' lento):
// montagne alte che compaiono ogni tanto, colline medie, colline basse vicine.
// Ogni strato e' pieno fino al bordo inferiore dello schermo, cosi' dietro l'acqua delle buche
// non si vede mai il profilo "tagliato".

const TW = 2048;               // larghezza delle trame (si ripetono senza stacchi)
const TH = 512;
const BASE = 372;              // riga della trama che corrisponde al livello base del terreno

interface LayerDef {
  key: string;
  color: string;
  parallax: number;
  depth: number;
  /** Altezza del profilo sopra il livello base; u va da 0 a 2*PI lungo la trama (solo onde con periodi interi). */
  height: (u: number) => number;
}

/** Cresta appuntita (0..1) che si ripete k volte lungo la trama. */
const ridge = (u: number, k: number, phase: number): number => 1 - Math.abs(Math.sin((u * k) / 2 + phase));
const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

const LAYERS: LayerDef[] = [
  {
    // montagne lontane: due gruppi per trama, in mezzo solo un profilo basso
    key: 'scenery_far', color: '#a9bbc6', parallax: 0.08, depth: -230,
    height: (u) => {
      const group = smooth(0.15, 0.75, 0.5 + 0.5 * Math.sin(u * 2 + 0.6));
      return 42 + 18 * Math.sin(u * 3 + 1) + group * (150 * ridge(u, 6, 0.4) + 70 * ridge(u, 13, 1.1));
    },
  },
  {
    key: 'scenery_mid', color: '#b5c2a4', parallax: 0.18, depth: -215,
    height: (u) => Math.max(30, 85 + 40 * Math.sin(u * 4 + 0.5) + 25 * Math.sin(u * 9 + 2) + 12 * Math.sin(u * 17)),
  },
  {
    key: 'scenery_near', color: '#a7ac96', parallax: 0.3, depth: -200,
    height: (u) => Math.max(12, 38 + 22 * Math.sin(u * 6 + 1.2) + 14 * Math.sin(u * 13 + 0.3) + 6 * Math.sin(u * 29)),
  },
];

function makeTexture(scene: Phaser.Scene, def: LayerDef): void {
  if (scene.textures.exists(def.key)) return;
  const tex = scene.textures.createCanvas(def.key, TW, TH);
  if (!tex) return;
  const ctx = tex.getContext();
  ctx.fillStyle = def.color;
  ctx.beginPath();
  ctx.moveTo(0, TH - 4);
  for (let x = 0; x <= TW; x += 4) ctx.lineTo(x, BASE - def.height((x / TW) * Math.PI * 2));
  ctx.lineTo(TW, TH - 4);
  ctx.closePath();
  ctx.fill();   // le ultime righe restano vuote: ripetendosi in verticale non sbavano sopra le cime
  tex.refresh();
}

export class Scenery {
  private layers: { sprite: Phaser.GameObjects.TileSprite; parallax: number }[] = [];

  constructor(scene: Phaser.Scene) {
    const y = CONFIG.level.baselineY - BASE;
    for (const def of LAYERS) {
      makeTexture(scene, def);
      const sprite = scene.add.tileSprite(0, y, CONFIG.width, TH - 8, def.key).setOrigin(0).setDepth(def.depth);
      this.layers.push({ sprite, parallax: def.parallax });
    }
  }

  update(worldX: number): void {
    for (const l of this.layers) {
      const x = (worldX * l.parallax) % TW;
      l.sprite.tilePositionX = SNAP_PIXELS ? Math.round(x) : x;
    }
  }

  setTint(color: number): void {
    for (const l of this.layers) l.sprite.setTint(color);
  }
}
