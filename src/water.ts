import Phaser from 'phaser';
import { CONFIG, SNAP_PIXELS, VIEW } from './config';

// Acqua in fondo alle buche. E' una fascia larga quanto lo schermo, disegnata DIETRO il terreno:
// si vede solo dove il terreno manca. Due strati della stessa trama a onde scorrono a velocita'
// diverse e ondeggiano su e giu', cosi' la superficie sembra muoversi.

const TEX = 'water_waves';
const TW = 512;                // trama ripetibile in orizzontale
const TH = 256;
const CREST = 16;              // quota media della cresta dentro la trama
const SURFACE = 52;            // di quanto la superficie sta sotto il livello base del terreno

function makeTexture(scene: Phaser.Scene): void {
  if (scene.textures.exists(TEX)) return;
  const tex = scene.textures.createCanvas(TEX, TW, TH);
  if (!tex) return;
  const ctx = tex.getContext();
  // tutte le onde hanno periodi che dividono la larghezza: la trama si ripete senza stacchi
  const crest = (x: number): number =>
    CREST + 6 * Math.sin((x / TW) * Math.PI * 2 * 4) + 3 * Math.sin((x / TW) * Math.PI * 2 * 7 + 1.3);

  // corpo dell'acqua: verde-azzurro in superficie, blu profondo sotto (ben diverso dal cielo)
  const g = ctx.createLinearGradient(0, 0, 0, TH);
  g.addColorStop(0, '#3fb3c2');
  g.addColorStop(0.28, '#1f86a8');
  g.addColorStop(1, '#0f4b78');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(0, TH);
  for (let x = 0; x <= TW; x += 4) ctx.lineTo(x, crest(x));
  ctx.lineTo(TW, TH);
  ctx.closePath();
  ctx.fill();

  // schiuma chiara lungo la cresta
  ctx.strokeStyle = 'rgba(255,255,255,0.85)';
  ctx.lineWidth = 3;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  for (let x = 0; x <= TW; x += 4) ctx.lineTo(x, crest(x) + 1.5);
  ctx.stroke();

  // riflessi: trattini ondulati piu' chiari, sempre piu' radi e tenui scendendo
  let seed = 20261208;
  const rnd = (): number => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  ctx.lineCap = 'round';
  for (let i = 0; i < 26; i++) {
    const depth = rnd();
    const y = CREST + 16 + depth * 150;
    const len = 26 + rnd() * 44;
    const x0 = rnd() * TW;
    ctx.strokeStyle = `rgba(214,246,250,${(0.5 - depth * 0.36).toFixed(2)})`;
    ctx.lineWidth = 2 + (1 - depth) * 1.5;
    // disegnato due volte (anche spostato di una trama) per i trattini a cavallo del bordo
    for (const dx of [0, -TW]) {
      ctx.beginPath();
      for (let k = 0; k <= len; k += 3) ctx.lineTo(x0 + dx + k, y + 2.2 * Math.sin((k / len) * Math.PI * 2));
      ctx.stroke();
    }
  }
  // le ultime righe restano vuote (e non vengono mostrate): altrimenti, ripetendosi in verticale,
  // il fondo della trama "sbava" come una riga sottile sopra la cresta
  ctx.clearRect(0, TH - 4, TW, 4);
  tex.refresh();
}

export class Water {
  private back: Phaser.GameObjects.TileSprite;
  private front: Phaser.GameObjects.TileSprite;
  private t = 0;
  private baseY: number;

  constructor(scene: Phaser.Scene) {
    makeTexture(scene);
    const X = Math.floor(VIEW.left);            // copre tutta la zona visibile con la telecamera lontana
    const W = Math.ceil(VIEW.right) - X;
    this.baseY = CONFIG.level.baselineY + SURFACE - CREST;
    // dietro al terreno (che sta a -52..-48) e davanti a cielo e colline
    this.back = scene.add.tileSprite(X, this.baseY, W, TH - 8, TEX).setOrigin(0).setDepth(-61);
    this.front = scene.add.tileSprite(X, this.baseY + 12, W, TH - 8, TEX).setOrigin(0).setDepth(-60).setAlpha(0.6);
  }

  /** worldX = posizione del giocatore nel mondo: l'acqua resta "attaccata" al terreno mentre si corre. */
  update(dt: number, worldX: number, ambient: number): void {
    this.t += dt;
    const t = this.t;
    // riportato dentro la larghezza della trama: numeri piccoli, niente sgranature sui telefoni
    const wrap = (v: number): number => ((v % TW) + TW) % TW;
    const snap = (v: number): number => (SNAP_PIXELS ? Math.round(v) : v);
    this.back.tilePositionX = snap(wrap(worldX - t * 26));
    this.front.tilePositionX = snap(wrap(worldX + 190 + t * 44));
    this.back.y = this.baseY + 3 * Math.sin(t * 1.7);
    this.front.y = this.baseY + 12 + 4 * Math.sin(t * 1.3 + 1.6);
    this.back.setTint(ambient);
    this.front.setTint(ambient);
  }
}
