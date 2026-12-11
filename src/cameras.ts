import Phaser from 'phaser';
import { CONFIG } from './config';

// Tre telecamere una sopra l'altra: lo sfondo (cielo e colline), il mondo (l'unica che si puo' allontanare) e le
// scritte. Ogni cosa disegnata va a una sola delle tre in base alla sua profondita':
// fino a -200 = sfondo, da 1000 in su = scritte (tranne 2000, i riquadri di prova), tutto il resto = mondo.
export class WorldCameras {
  zoom = 1;
  private scene: Phaser.Scene;
  private world: Phaser.Cameras.Scene2D.Camera;
  private hud: Phaser.Cameras.Scene2D.Camera;

  constructor(scene: Phaser.Scene) {
    const C = CONFIG;
    this.scene = scene;
    this.world = scene.cameras.add(0, 0, C.width, C.height);
    this.world.setOrigin(C.playerX / C.width, C.level.baselineY / C.height);   // punto fermo: i piedi del personaggio
    this.hud = scene.cameras.add(0, 0, C.width, C.height);
  }

  setZoom(z: number): void {
    this.zoom = z;
    this.world.setZoom(z);
  }

  /** Da chiamare a ogni fotogramma (le cose nuove vanno assegnate alla loro telecamera). */
  sort(): void {
    const bg = this.scene.cameras.main.id;
    const world = this.world.id;
    const hud = this.hud.id;
    for (const o of this.scene.children.list) {
      const d = (o as unknown as { depth: number }).depth;
      const mine = d <= -200 ? bg : d >= 1000 && d !== 2000 ? hud : world;
      o.cameraFilter = (bg | world | hud) & ~mine;
    }
  }

  /** Da un punto del mondo (coordinate a telecamera vicina) a dove si vede davvero sullo schermo. */
  screenX(x: number): number {
    return CONFIG.playerX + (x - CONFIG.playerX) * this.zoom;
  }

  screenY(y: number): number {
    return CONFIG.level.baselineY + (y - CONFIG.level.baselineY) * this.zoom;
  }
}
