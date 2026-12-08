import Phaser from 'phaser';
import { CONFIG, VIEW } from './config';
import type { Level, Surface } from './level';

// Disegna il terreno con i pezzi illustrati: striscia di superficie e riempimento che si ripetono,
// fianchi sulle pareti di buche e gradini. Le piattaforme sospese non hanno ancora un disegno loro:
// sono tracciate con gli stessi colori del terreno.
//
// I pezzi sono disegnati al doppio della dimensione di gioco, quindi vanno mostrati a scala 0.5.

const S = 0.5;                 // scala dei pezzi
const TOP_H = 64;              // altezza a schermo della striscia di superficie (128 px nel file)
const FLANK_W = 32;            // larghezza a schermo di un fianco (64 px nel file)
const CAP_H = 64;              // parte alta del fianco (con l'erba): si disegna una volta sola
const BODY_H = 192;            // parte bassa del fianco: si ripete in verticale
const WALL_IN = 7;             // di quanto il contorno del muro rientra rispetto al bordo del fianco
const LINE = 3;                // spessore dei contorni tracciati dal gioco (come quelli del disegno)
const CORNER = 16;             // da qui in poi l'angolo del fianco non ha piu' il suo contorno in cima
const OVERLAP = 2;             // la trama entra di poco sotto il lato pieno del fianco: niente fessure

const GREEN = 0xa9b07e;
const SAND = 0xd3c7a0;
const OUTLINE = 0x5a483b;
const TILE = 512;              // lato delle trame ripetute
const GRASS_MARKS = 48;        // i trattini dell'erba stanno entro questa altezza dal bordo superiore
const TRIM = 2;                // righe scartate in cima alla striscia di superficie (vedi draw)

/** Scorrimento di una trama riportato tra 0 e la sua larghezza (stesso disegno, numeri piccoli). */
const wrap = (v: number): number => ((v % TILE) + TILE) % TILE;

type Shade = (color: number) => number;

export class Terrain {
  private scene: Phaser.Scene;
  private tops: Phaser.GameObjects.TileSprite[] = [];
  private fills: Phaser.GameObjects.TileSprite[] = [];
  private flanks: Phaser.GameObjects.Image[] = [];
  private nTop = 0;
  private nFill = 0;
  private nFlank = 0;
  private g: Phaser.GameObjects.Graphics;

  constructor(scene: Phaser.Scene) {
    this.scene = scene;
    this.g = scene.add.graphics().setDepth(-48);
    // i fianchi hanno due zone: l'angolo con l'erba in cima e il muro sotto
    for (const key of ['ground_left', 'ground_right']) {
      const tex = scene.textures.get(key);
      if (!tex.has('cap')) {
        tex.add('cap', 0, 0, 0, FLANK_W / S, CAP_H / S);
        tex.add('body', 0, 0, CAP_H / S, FLANK_W / S, BODY_H / S);
      }
    }
  }

  /**
   * off: schermo = mondo + off. ambient = tinta della luce; shade = la stessa luce applicata a un colore.
   * calm (0..1): quanto attenuare i dettagli fini di erba e sabbia (serve ad alta velocita': vedi calmTerrain in config).
   */
  draw(level: Level, off: number, ambient: number, shade: Shade, calm = 0): void {
    const C = CONFIG;
    const L = C.level;
    this.nTop = this.nFill = this.nFlank = 0;
    const g = this.g;
    g.clear();

    const ground = level.ground;
    for (const s of ground) {
      const top = L.baselineY - s.top;

      // pareti: il fianco si vede dove il terreno finisce su una buca o su un tratto piu' basso
      const prev = neighbour(ground, s, 'left');
      const next = neighbour(ground, s, 'right');
      const leftTo = prev ? (prev.top < s.top - 0.5 ? L.baselineY - prev.top : null) : VIEW.bottom;
      const rightTo = next ? (next.top < s.top - 0.5 ? L.baselineY - next.top : null) : VIEW.bottom;

      // Il disegno del fianco ha zone trasparenti (bordo frastagliato): dietro non deve esserci la trama
      // di questo tratto, altrimenti il colore riempie la trasparenza. Quindi dove c'e' un fianco la trama
      // parte piu' in dentro; accanto a un vicino piu' alto arriva invece fino al muro del suo fianco.
      const IN = FLANK_W - OVERLAP;
      const inL = leftTo !== null ? IN : prev && prev.top > s.top + 0.5 ? -WALL_IN : 0;
      const inR = rightTo !== null ? IN : next && next.top > s.top + 0.5 ? -WALL_IN : 0;
      const sx0 = Math.max(VIEW.left - FLANK_W, s.x0 + off + inL);
      const sx1 = Math.min(VIEW.right + FLANK_W, s.x1 + off - inR);
      if (leftTo !== null) this.flank('ground_left', s.x0 + off, top, leftTo, ambient);
      if (rightTo !== null) this.flank('ground_right', s.x1 + off - FLANK_W, top, rightTo, ambient);
      // gradino: sotto il fianco (che arriva solo fino al tratto piu' basso) il riempimento prosegue,
      // e una linea scura continua il bordo del muro dentro l'erba del tratto basso
      for (const [to, x] of [[leftTo, s.x0 + off + WALL_IN], [rightTo, s.x1 + off - IN]] as const) {
        if (to === null || to >= VIEW.bottom || x > VIEW.right || x + IN < VIEW.left) continue;
        const f = this.tile(this.fills, this.nFill++, 'ground_fill', -52);
        // parte un po' piu' su, nascosta dietro il fianco: la prima riga di una trama puo' uscire piu' chiara
        const fy = to - 4;
        f.setPosition(x, fy).setSize((IN - WALL_IN) / S, (VIEW.bottom - fy) / S).setTint(ambient);
        f.tilePositionX = wrap((x - off) / S);
        f.tilePositionY = wrap(fy / S);
        // la linea prosegue esattamente sotto il contorno del muro disegnato nel fianco
        const edge = x === s.x0 + off + WALL_IN ? x : x + IN - WALL_IN - LINE;
        g.fillStyle(shade(OUTLINE)).fillRect(edge, to - 1, LINE, TOP_H - 7);
      }
      if (sx1 - sx0 < 1) continue;
      const worldLeft = sx0 - off;   // x del mondo al bordo sinistro visibile: aggancia la trama al terreno

      const t = this.tile(this.tops, this.nTop++, 'ground_top', -51);
      // La striscia parte dalla terza riga del disegno (le prime sono tutte dello stesso verde): cosi' sul bordo
      // superiore non "rientra" l'ultima riga del file, che su alcuni telefoni lo faceva apparire tagliato.
      t.setPosition(sx0, top).setSize((sx1 - sx0) / S, TOP_H / S - TRIM * 2).setTint(ambient);
      t.tilePositionX = wrap(worldLeft / S);
      t.tilePositionY = TRIM;

      // Contorno scuro sul bordo superiore: nel disegno l'erba finisce "tagliata" senza linea, mentre gli angoli
      // dei fianchi ce l'hanno. La linea va da un angolo all'altro (o fino al muro del vicino piu' alto).
      const lx0 = Math.max(VIEW.left - 10, s.x0 + off + (leftTo !== null ? CORNER : prev && prev.top > s.top + 0.5 ? -WALL_IN : 0));
      const lx1 = Math.min(VIEW.right + 10, s.x1 + off - (rightTo !== null ? CORNER : next && next.top > s.top + 0.5 ? -WALL_IN : 0));
      if (lx1 > lx0) g.fillStyle(shade(OUTLINE)).fillRect(lx0, top, lx1 - lx0, LINE);

      // In velocita': una velatura dello stesso colore di fondo copre i trattini dell'erba e le crepe della sabbia
      // (non il contorno in cima ne' il bordo ondulato tra erba e sabbia, che restano netti).
      if (calm > 0.01) {
        g.fillStyle(shade(GREEN), calm).fillRect(sx0, top + LINE, sx1 - sx0, GRASS_MARKS - LINE);
        const sandTop = top + TOP_H - 2;
        if (sandTop < VIEW.bottom) g.fillStyle(shade(SAND), calm).fillRect(sx0, sandTop, sx1 - sx0, VIEW.bottom - sandTop);
      }

      const fillTop = top + TOP_H - 6;   // il riempimento parte un po' sotto la striscia: nessuna fessura
      if (fillTop < VIEW.bottom) {
        const f = this.tile(this.fills, this.nFill++, 'ground_fill', -52);
        f.setPosition(sx0, fillTop).setSize((sx1 - sx0) / S, (VIEW.bottom - fillTop) / S).setTint(ambient);
        f.tilePositionX = wrap(worldLeft / S);
        f.tilePositionY = wrap(fillTop / S);   // agganciata allo schermo in verticale: tratti vicini combaciano
      }
    }

    for (let i = this.nTop; i < this.tops.length; i++) this.tops[i].setVisible(false);
    for (let i = this.nFill; i < this.fills.length; i++) this.fills[i].setVisible(false);
    for (let i = this.nFlank; i < this.flanks.length; i++) this.flanks[i].setVisible(false);

    // piattaforme sospese
    const T = L.platformThickness;
    for (const p of level.platforms) {
      const x = p.x0 + off;
      const w = p.x1 - p.x0;
      if (x + w < VIEW.left - 10 || x > VIEW.right + 10) continue;
      const y = L.baselineY - p.top;
      g.fillStyle(shade(OUTLINE)).fillRoundedRect(x, y, w, T, 7);
      g.fillStyle(shade(SAND)).fillRoundedRect(x + 3, y + 3, w - 6, T - 6, 4);
      g.fillStyle(shade(GREEN)).fillRoundedRect(x + 3, y + 3, w - 6, 9, { tl: 4, tr: 4, bl: 0, br: 0 });
    }
  }

  private tile(pool: Phaser.GameObjects.TileSprite[], i: number, key: string, depth: number): Phaser.GameObjects.TileSprite {
    if (i >= pool.length) pool.push(this.scene.add.tileSprite(0, 0, 8, 8, key).setOrigin(0).setScale(S).setDepth(depth));
    return pool[i].setVisible(true);
  }

  /** Fianco da yTop a yBottom (coordinate schermo): angolo con l'erba in cima, poi il muro ripetuto. */
  private flank(key: string, x: number, yTop: number, yBottom: number, ambient: number): void {
    if (x > VIEW.right || x + FLANK_W < VIEW.left) return;
    const yEnd = Math.min(yBottom, VIEW.bottom);
    let y = yTop;
    let frame = 'cap';
    let pieceH = CAP_H;
    while (y < yEnd - 0.5) {
      // l'angolo con l'erba si disegna sempre intero, anche se il gradino e' piu' basso di lui: tagliarlo a meta'
      // lasciava l'erba mozzata con un riquadro di sabbia sotto
      const h = frame === 'cap' ? pieceH : Math.min(pieceH, yEnd - y);
      if (this.nFlank >= this.flanks.length) {
        this.flanks.push(this.scene.add.image(0, 0, key, frame).setOrigin(0).setScale(S).setDepth(-50));
      }
      const img = this.flanks[this.nFlank++];
      img.setTexture(key, frame).setVisible(true).setPosition(x, y).setTint(ambient);
      // ai bordi esterni del file ci sono pixel quasi trasparenti che di notte si vedono come una riga: si tagliano
      // (anche la prima riga in cima all'angolo: fuori dal contorno ha pixel chiari appena visibili)
      const cy = frame === 'cap' ? 1 : 0;
      if (key === 'ground_left') img.setCrop(3, cy, FLANK_W / S - 3, h / S - cy);
      else img.setCrop(0, cy, FLANK_W / S - 4, h / S - cy);
      y += h;
      frame = 'body';
      pieceH = BODY_H;
    }
  }
}

/** Il tratto di suolo attaccato a `s` da quel lato (null = li' c'e' una buca). */
function neighbour(ground: Surface[], s: Surface, side: 'left' | 'right'): Surface | null {
  for (const o of ground) {
    if (o === s) continue;
    if (side === 'left' ? Math.abs(o.x1 - s.x0) < 1 : Math.abs(o.x0 - s.x1) < 1) return o;
  }
  return null;
}
