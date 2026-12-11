import Phaser from 'phaser';
import { ASSET_FILES, CHARACTERS, CONFIG, KING_SHEET, assetUrl } from '../config';
import { deadKey, getCharacter, loadSelected, runKey } from '../characters';
import { openRules } from '../rules';
import { openInstagram } from '../social';
import { openPrivacy } from '../privacy';
import { openRaceRules } from '../raceRules';
import { fakeDuel } from '../online';

// Carica tutte le immagini, prepara le animazioni e genera l'ombra del personaggio.
export class BootScene extends Phaser.Scene {
  constructor() {
    super('Boot');
  }

  preload(): void {
    this.showLoading();
    const K = KING_SHEET;
    for (const c of CHARACTERS) {
      this.load.spritesheet(runKey(c.id), assetUrl(c.run), { frameWidth: K.frameWidth, frameHeight: K.frameHeight });
      this.load.image(deadKey(c.id), assetUrl(c.dead));
    }
    for (const p of CONFIG.pickups) if (p.path) this.load.image(p.key, assetUrl(p.path));
    for (const g of CONFIG.gifts) this.load.image(g.key, assetUrl(g.path));
    for (const o of CONFIG.obstacles) {
      if (o.sheet) this.load.spritesheet(o.key, assetUrl(o.path), { frameWidth: o.sheet.frameWidth, frameHeight: o.sheet.frameHeight });
      else this.load.image(o.key, assetUrl(o.path));
    }
    for (const [key, path] of Object.entries(ASSET_FILES)) this.load.image(key, assetUrl(path));
  }

  create(): void {
    this.makeAnimations();
    this.makeTextures();

    // i testi di Phaser sono disegnati su canvas: il font deve essere gia' caricato, altrimenti restano in Arial
    const fonts = Promise.all([
      document.fonts.load('600 20px "Barlow Condensed"'),
      document.fonts.load('700 20px "Barlow Condensed"'),
    ]).catch(() => undefined);
    const timeout = new Promise((r) => setTimeout(r, 2000));
    void Promise.race([fonts, timeout]).then(() => {
      // Scorciatoie solo in sviluppo (aggiungi i parametri all'indirizzo):
      //   ?autostart                         salta le schermate iniziali
      //   ?autostart&score=600&t=48          parte con quel punteggio e a quel secondo di gioco
      //   ?autostart&char=kevin              con quel personaggio (anche se bloccato)
      //   ?autostart&peek=1500               inquadra il livello 1500 pixel piu' avanti (per controllare la grafica)
      //   ?autostart&gifts=2                 parte con 2 dei tre doni gia' raccolti (con 3 scatta subito il premio)
      //   ?autostart&rules                   apre la schermata iniziale con il regolamento aperto
      //   ?autostart&insta                   apre la schermata iniziale con la finestra di Instagram
      //   ?autostart&select                  apre la scelta del personaggio
      //   ?autostart&mode                    apre la scelta del gioco
      //   ?autostart&race                    parte subito la Corsa dei cammelli
      //   ?autostart&raceover&ms=65432       apre la schermata finale della corsa con quel tempo
      //   ?autostart&race&ghost&t=20         corsa con un avversario finto (grafica delle sfide, senza rete)
      //   ?autostart&raceover&ghost          schermata finale di una sfida vinta (=wait: avversario ancora in gara, =lost, =gone)
      //   ?autostart&duel                    apre la sala sfide (serve aver fatto l'accesso; =demo o =invite: sala finta, senza rete)
      //   ?autostart&gameover&score=900&user=Mario   apre la schermata finale
      const q = new URLSearchParams(location.search);
      if (!import.meta.env.DEV || !q.has('autostart')) {
        this.scene.start('Name');
        return;
      }
      const character = CHARACTERS.find((c) => c.id === q.get('char'))?.id ?? loadSelected().id;
      const score = Number(q.get('score')) || 0;
      if (q.has('gameover')) {
        this.scene.start('GameOver', {
          name: q.get('user') ?? 'Test', player: q.get('user'), character: getCharacter(character).id,
          gifts: CONFIG.gifts.map((_, i) => i < (Number(q.get('gifts')) || 0)),
          score, win: score >= CONFIG.targetScore, report: Promise.resolve(null),
        });
      } else if (q.has('rules')) {
        this.scene.start('Name');
        openRules();
        // ?rules=2 lo apre gia' scorso fino in fondo (per fare gli screenshot della seconda parte)
        if (q.get('rules') === '2') document.querySelector('[data-rules-body]')?.scrollTo(0, 99999);
      } else if (q.has('raceover')) {
        const ms = Number(q.get('ms')) || 67131.42;
        let duel: ReturnType<typeof fakeDuel> | undefined;
        if (q.has('ghost')) {
          duel = fakeDuel(CHARACTERS[1].id);
          const how = q.get('ghost');
          if (how === 'wait') duel.oppPos = { t: 60, x: 52000, z: 0, v: 1000, air: false };
          else if (how === 'gone') duel.oppGone = true;
          else duel.oppFinishMs = how === 'lost' ? ms - 1204.5 : ms + 812.25;
          if (how === 'lost') duel.oppRematch = true;
        }
        this.scene.start('RaceOver', { name: q.get('user') ?? 'Test', player: q.get('user'), character, ms, report: Promise.resolve(null), duel });
      } else if (q.has('duel')) {
        this.scene.start('Duel', { name: 'Test', character, demo: q.get('duel') ?? '' });   // =demo: sala finta con giocatori, =invite: con un invito
      } else if (q.has('race')) {
        this.scene.start('Race', { name: 'Test', character, skip: Number(q.get('t')) || 0, ghost: q.has('ghost') });   // &t=20: gia' a 20 secondi di gara
      } else if (q.has('mode')) {
        this.scene.start('Mode', { name: 'Test' });
        // ?mode=rules apre anche il regolamento della corsa (=rules2: gia' scorso in fondo)
        if ((q.get('mode') ?? '').startsWith('rules')) {
          openRaceRules();
          if (q.get('mode') === 'rules2') document.querySelector('[data-rules-body]')?.scrollTo(0, 99999);
        }
      } else if (q.has('privacy')) {
        this.scene.start('Name');
        openPrivacy();
      } else if (q.has('insta')) {
        this.scene.start('Name');
        openInstagram();
      } else if (q.has('select')) {
        this.scene.start('Select', { name: 'Test', mode: q.get('select') === 'race' ? 'race' : 'classic' });   // ?select=race: con i tasti della corsa
      } else {
        this.scene.start('Game', { name: 'Test', character, score, t: Number(q.get('t')) || 0, peek: Number(q.get('peek')) || 0, gifts: Number(q.get('gifts')) || 0 });
      }
    });
  }

  /** Barra di caricamento: su una rete lenta si vede subito che il gioco sta arrivando. */
  private showLoading(): void {
    document.getElementById('loading')?.remove();   // la scritta provvisoria della pagina
    const W = CONFIG.width;
    const H = CONFIG.height;
    this.cameras.main.setBackgroundColor('#080c20');
    const label = this.add
      .text(W / 2, H / 2 - 44, 'Caricamento...', { fontFamily: 'Arial, sans-serif', fontSize: '30px', fontStyle: 'bold', color: '#c9d0e6' })
      .setOrigin(0.5);
    const BW = 460;
    const BH = 18;
    const bar = this.add.graphics();
    const draw = (v: number): void => {
      bar.clear();
      bar.fillStyle(0x1c2140).fillRect(W / 2 - BW / 2, H / 2, BW, BH);
      bar.fillStyle(0xffc94a).fillRect(W / 2 - BW / 2, H / 2, BW * Phaser.Math.Clamp(v, 0, 1), BH);
    };
    draw(0);
    this.load.on('progress', draw);
    this.load.once('complete', () => {
      draw(1);
      label.setText('Ci siamo quasi...');
    });
  }

  private makeAnimations(): void {
    const add = (key: string, frames: number, fps: number): void => {
      if (this.anims.exists(key)) return;
      this.anims.create({
        key,
        frames: this.anims.generateFrameNumbers(key, { start: 0, end: frames - 1 }),
        frameRate: fps,
        repeat: -1,
      });
    };
    for (const c of CHARACTERS) add(runKey(c.id), KING_SHEET.frames, KING_SHEET.fps);
    for (const o of CONFIG.obstacles) if (o.sheet) add(o.key, o.sheet.frames, o.sheet.fps);
  }

  private makeTextures(): void {
    const tex = this.textures;
    const g = this.make.graphics({ x: 0, y: 0 }, false);

    if (!tex.exists('shadow')) {
      g.fillStyle(0x000000, 0.35);
      g.fillEllipse(32, 10, 60, 18);
      g.generateTexture('shadow', 64, 20);
      g.clear();
    }
    g.destroy();

    // stelle raccoglibili: stessa forma e stesso tratto della stella cometa, in tre colori
    const star = (key: string, fill: string, line: string): void => {
      if (tex.exists(key)) return;
      const c = tex.createCanvas(key, 72, 72);
      if (!c) return;
      const ctx = c.getContext();
      ctx.translate(36, 38);
      ctx.beginPath();
      for (let i = 0; i < 10; i++) {
        const r = i % 2 === 0 ? 26 : 12.5;
        const a = -Math.PI / 2 + (i * Math.PI) / 5;
        ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      }
      ctx.closePath();
      ctx.lineJoin = 'round';
      ctx.lineWidth = 9;
      ctx.strokeStyle = line;
      ctx.stroke();
      ctx.fillStyle = fill;
      ctx.fill();
      // piccolo riflesso chiaro in alto a sinistra
      ctx.fillStyle = 'rgba(255,255,255,0.6)';
      ctx.beginPath();
      ctx.ellipse(-6, -7, 5, 2.6, -0.6, 0, Math.PI * 2);
      ctx.fill();
      c.refresh();
    };
    star('star_1', '#eef3ff', '#8c9ec4');
    star('star_2', '#fff45c', '#f39800');
    star('star_3', '#ffbe4d', '#de4f27');

    if (!tex.exists('glow')) {
      // alone luminoso morbido (doni e stella cometa): disco chiaro che sfuma nel nulla
      const c = tex.createCanvas('glow', 128, 128);
      if (c) {
        const ctx = c.getContext();
        const grad = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
        grad.addColorStop(0, 'rgba(255,244,200,0.95)');
        grad.addColorStop(0.35, 'rgba(255,225,140,0.45)');
        grad.addColorStop(1, 'rgba(255,210,110,0)');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, 128, 128);
        c.refresh();
      }
    }
  }
}
