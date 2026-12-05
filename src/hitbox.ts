import type Phaser from 'phaser';
import { CONFIG } from './config';

// Il mondo e' 2D laterale: ogni cosa ha un rettangolo in x (orizzontale) e z (altezza dalla linea base).
// Collisione = rettangoli sovrapposti. Questo file e' l'UNICA fonte di verita':
// la usano sia il gioco sia i gizmo.

export interface Box {
  x0: number;
  x1: number;
  z0: number;   // parte bassa
  z1: number;   // parte alta
}

/** Dati di hitbox di un oggetto del mondo (senza grafica, cosi' si puo' testare senza Phaser). */
export interface HitData {
  wx: number;      // x del centro nel mondo
  z: number;       // z della base della hitbox
  hitW: number;
  hitH: number;
  hitDx?: number;  // spostamento orizzontale della hitbox rispetto a wx
  hitDz?: number;  // sollevamento della hitbox rispetto a z
}

/** Movimento di un nemico volante. */
export interface FlyState {
  speed: number;   // px/s verso il player
  baseZ: number;   // quota attorno a cui ondeggia
  amp: number;
  period: number;
  phase: number;
  t: number;
}

export interface WorldObj extends HitData {
  s: Phaser.GameObjects.Image | Phaser.GameObjects.Sprite;
  glow?: Phaser.GameObjects.Image;   // alone luminoso dietro a stelle e doni
  gift?: number;                     // se e' uno dei tre doni: la sua posizione in CONFIG.gifts
  kind: 'pickup' | 'obstacle';
  air: boolean;    // solo per i gizmo (doni sospesi)
  fly?: FlyState;
  points: number;
  done: boolean;
}

/** Hitbox del player (cammello + cavaliere): wx = posizione x nel mondo, feet = z dei piedi. */
export function playerBoxes(wx: number, feet: number): Box[] {
  return CONFIG.hitbox.player.map((b) => ({ x0: wx + b.x0, x1: wx + b.x1, z0: feet + b.z0, z1: feet + b.z1 }));
}

export function overlapsAny(boxes: Box[], b: Box): boolean {
  return boxes.some((a) => overlaps(a, b));
}

export function objectBox(o: HitData): Box {
  const cx = o.wx + (o.hitDx ?? 0);
  const z0 = o.z + (o.hitDz ?? 0);
  return { x0: cx - o.hitW / 2, x1: cx + o.hitW / 2, z0, z1: z0 + o.hitH };
}

export function overlaps(a: Box, b: Box): boolean {
  return a.x0 < b.x1 && a.x1 > b.x0 && a.z0 < b.z1 && a.z1 > b.z0;
}
