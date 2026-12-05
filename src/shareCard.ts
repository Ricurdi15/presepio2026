import { CONFIG, PRIZE_IMAGE, assetUrl } from './config';
import { UI_FONT } from './ui';

// Cartolina da salvare/condividere quando si raggiunge l'obiettivo: l'immagine premio dentro una cornice
// con il punteggio e (solo per chi ha un account) il nome del giocatore.
// E' un normale canvas 2D, indipendente da Phaser: 1080x1080 (quadrata, adatta ai social), con l'immagine
// premio che occupa quasi tutta la larghezza; in basso nome, punteggio e i tre doni raccolti.

export const CARD_W = 1080;
export const CARD_H = 1080;

const GOLD = '#e3bb5e';
const LOGO_PATH = '/assets/logo.png';

export interface CardInfo {
  score: number;
  player: string | null;   // null = ospite: il nome non compare
  gifts?: boolean[];       // quali dei tre doni (nell'ordine di CONFIG.gifts) sono stati raccolti
}

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

/** Immagine provvisoria finche' non c'e' quella vera (PRIZE_IMAGE in config.ts). */
function drawPlaceholder(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number): void {
  const g = ctx.createLinearGradient(0, y, 0, y + h);
  g.addColorStop(0, '#111743');
  g.addColorStop(0.6, '#3b3068');
  g.addColorStop(1, '#c2647a');
  ctx.fillStyle = g;
  ctx.fillRect(x, y, w, h);

  // stella cometa
  const cx = x + w * 0.66;
  const cy = y + h * 0.34;
  const tail = ctx.createLinearGradient(cx - w * 0.5, cy + h * 0.12, cx, cy);
  tail.addColorStop(0, 'rgba(255,196,107,0)');
  tail.addColorStop(1, 'rgba(255,246,214,0.85)');
  ctx.fillStyle = tail;
  ctx.beginPath();
  ctx.moveTo(cx - w * 0.5, cy + h * 0.12);
  ctx.lineTo(cx, cy - 16);
  ctx.lineTo(cx, cy + 16);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#fffbea';
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const r = i % 2 === 0 ? 46 : 11;
    const a = (i * Math.PI) / 4;
    ctx.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
  }
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = 'rgba(255,255,255,0.75)';
  ctx.font = `600 34px ${UI_FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.fillText('IMMAGINE PREMIO (PROVVISORIA)', x + w / 2, y + h - 36);
}

function fitText(ctx: CanvasRenderingContext2D, text: string, maxW: number): string {
  if (ctx.measureText(text).width <= maxW) return text;
  let t = text;
  while (t.length > 1 && ctx.measureText(`${t}…`).width > maxW) t = t.slice(0, -1);
  return `${t}…`;
}

export async function buildShareCard(info: CardInfo): Promise<HTMLCanvasElement> {
  const giftImgs = await Promise.all(CONFIG.gifts.map((g) => loadImage(assetUrl(g.path))));
  const [logo, prize] = await Promise.all([
    loadImage(assetUrl(LOGO_PATH)),
    PRIZE_IMAGE ? loadImage(assetUrl(PRIZE_IMAGE)) : Promise.resolve(null),
  ]);

  const canvas = document.createElement('canvas');
  canvas.width = CARD_W;
  canvas.height = CARD_H;
  const ctx = canvas.getContext('2d')!;

  // ----- fondo notturno -----
  const bg = ctx.createLinearGradient(0, 0, 0, CARD_H);
  bg.addColorStop(0, '#060a1c');
  bg.addColorStop(1, '#16224a');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, CARD_W, CARD_H);
  let seed = 8122026;
  const rnd = (): number => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < 90; i++) {
    ctx.fillStyle = `rgba(255,255,255,${(0.25 + rnd() * 0.55).toFixed(2)})`;
    ctx.beginPath();
    ctx.arc(rnd() * CARD_W, rnd() * CARD_H, 1 + rnd() * 1.8, 0, Math.PI * 2);
    ctx.fill();
  }

  // ----- cornice -----
  ctx.strokeStyle = GOLD;
  ctx.lineWidth = 6;
  ctx.strokeRect(40, 40, CARD_W - 80, CARD_H - 80);
  ctx.lineWidth = 2;
  ctx.strokeRect(56, 56, CARD_W - 112, CARD_H - 112);

  // ----- logo -----
  if (logo) {
    const w = 380;
    const h = (w * logo.height) / logo.width;
    ctx.drawImage(logo, (CARD_W - w) / 2, 76, w, h);
  } else {
    ctx.fillStyle = '#ffffff';
    ctx.font = `700 96px ${UI_FONT}`;
    ctx.textAlign = 'center';
    ctx.fillText('PRESEPIO 2026', CARD_W / 2, 190);
  }

  // ----- immagine premio: adattata al riquadro senza deformarla, qualunque forma abbia -----
  const box = { x: 84, y: 244, w: 912, h: 608 };
  const iw = prize ? prize.width : 4;
  const ih = prize ? prize.height : 3;
  const k = Math.min(box.w / iw, box.h / ih);
  const w = iw * k;
  const h = ih * k;
  const x = box.x + (box.w - w) / 2;
  const y = box.y + (box.h - h) / 2;
  if (prize) ctx.drawImage(prize, x, y, w, h);
  else drawPlaceholder(ctx, x, y, w, h);
  ctx.strokeStyle = GOLD;
  ctx.lineWidth = 8;
  ctx.strokeRect(x, y, w, h);

  // ----- nome (solo se registrato) e punteggio -----
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  // In basso: a sinistra nome e punteggio, a destra i tre doni (accesi quelli portati al presepe).
  const LEFT = 96;
  const RIGHT = CARD_W - 96;
  const BOX = 92;
  const GAP = 14;
  const giftsW = BOX * 3 + GAP * 2;

  const scoreRow = (baseline: number, size: number): void => {
    const score = String(info.score);
    ctx.textAlign = 'left';
    ctx.fillStyle = GOLD;
    ctx.font = `700 ${size}px ${UI_FONT}`;
    ctx.fillText(score, LEFT, baseline);
    const sw = ctx.measureText(score).width;
    ctx.fillStyle = '#aab2c5';
    ctx.font = `600 34px ${UI_FONT}`;
    ctx.fillText('PUNTI', LEFT + sw + 18, baseline);
  };
  if (info.player) {
    ctx.textAlign = 'left';
    ctx.fillStyle = '#ffffff';
    ctx.font = `700 56px ${UI_FONT}`;
    ctx.fillText(fitText(ctx, info.player, RIGHT - giftsW - 40 - LEFT), LEFT, 922);
    scoreRow(1004, 84);
  } else {
    scoreRow(982, 116);
  }

  const cy = 940;
  giftImgs.forEach((img, k) => {
    const x = RIGHT - giftsW + k * (BOX + GAP);
    const got = info.gifts?.[k] === true;
    ctx.fillStyle = got ? 'rgba(227,187,94,0.16)' : 'rgba(255,255,255,0.05)';
    ctx.strokeStyle = got ? GOLD : 'rgba(255,255,255,0.18)';
    ctx.lineWidth = got ? 3 : 2;
    ctx.beginPath();
    ctx.roundRect(x, cy - BOX / 2, BOX, BOX, 14);
    ctx.fill();
    ctx.stroke();
    if (!img) return;
    const s = Math.min(68 / img.width, 68 / img.height);
    ctx.globalAlpha = got ? 1 : 0.16;   // i doni non raccolti restano appena accennati
    ctx.drawImage(img, x + (BOX - img.width * s) / 2, cy - (img.height * s) / 2, img.width * s, img.height * s);
    ctx.globalAlpha = 1;
  });

  return canvas;
}

export function canvasToBlob(canvas: HTMLCanvasElement): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

/** File da passare al menu "condividi" del sistema, oppure null se il browser non lo supporta. */
export function shareableFile(blob: Blob, filename: string): File | null {
  try {
    const file = new File([blob], filename, { type: 'image/png' });
    return typeof navigator.share === 'function' && navigator.canShare?.({ files: [file] }) ? file : null;
  } catch {
    return null;
  }
}
