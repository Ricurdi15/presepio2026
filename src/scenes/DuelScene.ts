import Phaser from 'phaser';
import { CONFIG } from '../config';
import { ApiError } from '../api';
import { addBackdrop } from '../backdrop';
import { Lobby, closeOnline } from '../online';
import type { Duel } from '../online';
import { getSession } from '../session';
import { BTN_COLOR, BTN_COLOR_HOVER, UI_FONT_CSS, addCredits, roundBox, textStyle } from '../ui';

const IDLE_MS = 10 * 60 * 1000;   // dopo dieci minuti fermi in sala si esce da soli (i collegamenti sono contati)
const ROWS = 7;

interface Btn {
  zone: Phaser.GameObjects.Zone;
  label: Phaser.GameObjects.Text;
  show(on: boolean): void;
}

// Sala sfide della Corsa dei cammelli: sfida un amico per nome utente, scegli tra chi e' in sala oppure fatti
// abbinare a caso. La parte di rete e' in src/online.ts; qui c'e' solo la schermata.
export class DuelScene extends Phaser.Scene {
  private playerName = 'Player';
  private character = '';
  private notice = '';
  private lobby: Lobby | null = null;
  private status!: Phaser.GameObjects.Text;
  private cancelBtn!: Btn;
  private searchBtn!: Btn;
  private listTitle!: Phaser.GameObjects.Text;
  private listEmpty!: Phaser.GameObjects.Text;
  private rows: Phaser.GameObjects.GameObject[] = [];
  private popup: Phaser.GameObjects.GameObject[] = [];
  private popupFor = '';
  private field: Phaser.GameObjects.DOMElement | null = null;
  private noticeUntil = 0;
  private lastActive = 0;
  private started = false;

  constructor() {
    super('Duel');
  }

  private demo = '';   // solo in sviluppo: sala finta per controllare la grafica

  init(data: { name?: string; character?: string; notice?: string; demo?: string }): void {
    this.demo = import.meta.env.DEV ? (data.demo ?? '') : '';
    this.playerName = data.name ?? 'Player';
    this.character = data.character ?? '';
    this.notice = data.notice ?? '';
  }

  create(): void {
    const W = CONFIG.width;
    this.rows = [];
    this.popup = [];
    this.popupFor = '';
    this.started = false;
    this.lobby = null;
    this.field = null;
    this.lastActive = performance.now();
    addBackdrop(this, false);
    this.add.text(W / 2, 62, 'SFIDA ONLINE', textStyle(54, '#ffffff', { fontStyle: 'bold' })).setOrigin(0.5);
    this.add.text(W / 2, 108, 'Corsa dei cammelli · 1 contro 1 in diretta', textStyle(24, '#c9d0e6')).setOrigin(0.5);
    const back = this.add
      .text(40, 34, '‹ Indietro', textStyle(28, '#c9d0e6', { fontStyle: 'bold' }))
      .setOrigin(0, 0.5)
      .setInteractive({ useHandCursor: true });
    back.on('pointerdown', () => this.exit('Select', { name: this.playerName, mode: 'race' }));
    addCredits(this);

    this.status = this.add.text(W / 2, 604, '', textStyle(28, '#ffd54a', { fontStyle: 'bold' })).setOrigin(0.5);
    this.cancelBtn = this.button(W / 2, 650, 200, 44, 'ANNULLA', 22, false, () => {
      this.lobby?.cancel();
      this.lobby?.setSearching(false);
    });
    this.cancelBtn.show(false);

    // chiudendo la schermata (qualsiasi sia il motivo) si esce dalla sala
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      void this.lobby?.leave();
      this.lobby = null;
    });

    if (!getSession() && !this.demo) {
      this.status.setText('Per le sfide online serve un account: accedi o registrati dalla schermata iniziale.').setColor('#ff8a8a');
      return;
    }
    this.buildPanels();
    this.status.setText('Collegamento alla sala sfide...');

    const lobby = new Lobby(this.character);
    this.lobby = lobby;
    lobby.onChange = () => this.refresh();
    lobby.onNotice = (t) => {
      this.notice = t;
      this.noticeUntil = performance.now() + 4000;
      this.refresh();
    };
    lobby.onMatch = (duel) => this.startDuel(duel);
    if (this.demo) {
      lobby.players = ['AdrioPresepio', 'Federi', 'KEYSERSOZE', 'Leo', 'the_smilzo'].map((name, i) => ({ name, character: '', searching: i === 3 }));
      if (this.demo === 'invite') lobby.incoming = { from: 'the_smilzo', id: 'demo', character: '' };
      // la schermata si puo' ridisegnare solo quando e' partita: al primo fotogramma
      this.events.once(Phaser.Scenes.Events.UPDATE, () => {
        if (this.demo === 'wait') lobby.challenge('MarioRossi');
        this.refresh();
      });
      return;
    }
    void lobby.join().then(
      () => this.refresh(),
      (e: unknown) => {
        if (this.lobby !== lobby || !this.sys.isActive()) return;
        this.lobby = null;
        this.status.setText(e instanceof ApiError ? e.message : 'Collegamento alle sfide non riuscito: riprova').setColor('#ff8a8a');
      },
    );
    if (this.notice) this.noticeUntil = performance.now() + 5000;
  }

  private button(x: number, y: number, w: number, h: number, text: string, size: number, primary: boolean, onTap: () => void): Btn {
    const box = roundBox(this, x, y, w, h, 8);
    const g = this.children.list[this.children.list.length - 2] as Phaser.GameObjects.Graphics;   // il disegno creato da roundBox
    const idle = (): void => (primary ? box.paint(BTN_COLOR) : box.paint(0x1c2140, 0x8a90a8, 2));
    idle();
    const label = this.add.text(x, y, text, textStyle(size, '#ffffff', { fontStyle: 'bold' })).setOrigin(0.5);
    box.zone.on('pointerover', () => (primary ? box.paint(BTN_COLOR_HOVER) : box.paint(0x2e3560, 0xc9d0e6, 2)));
    box.zone.on('pointerout', idle);
    box.zone.on('pointerdown', () => {
      this.lastActive = performance.now();
      onTap();
    });
    const show = (on: boolean): void => {
      g.setVisible(on);
      label.setVisible(on);
      if (on) box.zone.setInteractive({ useHandCursor: true });
      else box.zone.disableInteractive();
    };
    return { zone: box.zone, label, show };
  }

  private buildPanels(): void {
    const W = CONFIG.width;
    const LX = W / 2 - 330;
    const RX = W / 2 + 330;

    // ----- a sinistra: sfida per nome, oppure avversario a caso -----
    this.add.text(LX, 170, 'SFIDA UN AMICO', textStyle(34, '#ffd54a', { fontStyle: 'bold' })).setOrigin(0.5);
    this.field = this.add.dom(LX, 232).createFromHTML(
      `<input name="who" type="text" maxlength="16" placeholder="Nome utente dell'amico" autocomplete="off" autocapitalize="off"
         style="width:420px;box-sizing:border-box;font:600 28px ${UI_FONT_CSS};padding:9px 12px;border:none;border-radius:8px;outline:none;text-align:center;background:rgba(255,255,255,0.94);color:#14172a;">`,
    );
    const input = (this.field.node as HTMLElement).querySelector('input') as HTMLInputElement;
    const challenge = (): void => {
      const who = input.value.trim();
      if (!who) return;
      input.blur();
      this.lobby?.challenge(who);
    };
    input.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') challenge();
    });
    this.button(LX, 304, 420, 68, 'SFIDA', 34, true, challenge);
    this.add
      .text(LX, 372, 'Il tuo amico deve essere in questa schermata:\ndigli di aprire la Corsa dei cammelli e scegliere SFIDA ONLINE.', textStyle(20, '#a9b0c9', { lineSpacing: 2 }))
      .setOrigin(0.5);
    this.add.text(LX, 436, 'oppure', textStyle(22, '#a9b0c9')).setOrigin(0.5);
    this.searchBtn = this.button(LX, 500, 420, 68, 'CERCA AVVERSARIO', 30, false, () => {
      const l = this.lobby;
      if (l) l.setSearching(!l.searching);
    });
    this.add.text(LX, 552, 'Ti abbina a un giocatore a caso tra quelli che stanno cercando.', textStyle(20, '#a9b0c9')).setOrigin(0.5);

    // ----- a destra: chi e' in sala adesso -----
    this.listTitle = this.add.text(RX, 170, 'IN SALA ADESSO', textStyle(34, '#ffd54a', { fontStyle: 'bold' })).setOrigin(0.5);
    this.listEmpty = this.add
      .text(RX, 320, '', textStyle(24, '#a9b0c9', { lineSpacing: 6 }))
      .setOrigin(0.5);
  }

  /** Ridisegna tutto in base allo stato della sala. */
  private refresh(): void {
    const l = this.lobby;
    if (!l || !this.sys.isActive() || this.started) return;
    const W = CONFIG.width;
    const RX = W / 2 + 330;

    // elenco dei presenti
    for (const o of this.rows) o.destroy();
    this.rows = [];
    this.listTitle.setText(l.players.length ? `IN SALA ADESSO (${l.players.length})` : 'IN SALA ADESSO');
    this.listEmpty.setText(l.players.length ? '' : 'Nessun altro giocatore in sala.\nInvita un amico a entrare,\noppure premi CERCA AVVERSARIO e aspetta.');
    l.players.slice(0, ROWS).forEach((p, i) => {
      const y = 232 + i * 52;
      const box = roundBox(this, RX, y, 520, 46, 8);
      const g = this.children.list[this.children.list.length - 2] as Phaser.GameObjects.Graphics;
      const idle = (): void => box.paint(0x161c44, 0x2e3350, 2);
      idle();
      const name = this.add.text(RX - 240, y, p.name, textStyle(28, '#ffffff', { fontStyle: 'bold' })).setOrigin(0, 0.5);
      const tag = this.add.text(RX + 240, y, p.searching ? 'cerca avversario · SFIDA ›' : 'SFIDA ›', textStyle(22, p.searching ? '#8cff9a' : '#ffd54a', { fontStyle: 'bold' })).setOrigin(1, 0.5);
      box.zone.on('pointerover', () => box.paint(0x232b66, 0xffd54a, 2));
      box.zone.on('pointerout', idle);
      box.zone.on('pointerdown', () => {
        this.lastActive = performance.now();
        l.challenge(p.name);
      });
      this.rows.push(g, box.zone, name, tag);
    });
    if (l.players.length > ROWS) {
      this.rows.push(this.add.text(RX, 232 + ROWS * 52 - 6, `e altri ${l.players.length - ROWS}`, textStyle(20, '#a9b0c9')).setOrigin(0.5));
    }

    // riga di stato
    const out = l.outgoing;
    let text = '';
    let color = '#ffd54a';
    let canCancel = false;
    if (out && !out.auto) {
      text = out.sent ? `Invito inviato a ${out.to}: in attesa della risposta...` : `${out.to} non è in sala: l'invito parte appena entra...`;
      canCancel = true;
    } else if (l.searching) {
      text = 'Ricerca di un avversario in corso...';
      canCancel = true;
    } else if (performance.now() < this.noticeUntil && this.notice) {
      text = this.notice;
      color = '#ff8a8a';
    }
    this.status.setText(text).setColor(color);
    this.cancelBtn.show(canCancel);
    this.searchBtn.label.setText(l.searching ? 'RICERCA IN CORSO...' : 'CERCA AVVERSARIO');

    this.showInvite();
  }

  /** Riquadro "X ti sfida!" con ACCETTA e RIFIUTA. */
  private showInvite(): void {
    const l = this.lobby;
    const inv = l?.incoming ?? null;
    const key = inv ? inv.id : '';
    if (key === this.popupFor) return;
    this.popupFor = key;
    for (const o of this.popup) o.destroy();
    this.popup = [];
    this.field?.setVisible(!inv);   // il campo di testo e' HTML: resterebbe sopra al riquadro
    if (!inv || !l) return;
    const W = CONFIG.width;
    const H = CONFIG.height;
    const start = this.children.list.length;
    const shade = this.add.rectangle(W / 2, H / 2, W, H, 0x05071a, 0.82).setInteractive();
    void shade;
    const box = roundBox(this, W / 2, H / 2, 640, 330, 18, false);
    box.paint(0x161c44, 0xffd54a, 3);
    box.zone.disableInteractive();
    this.add.text(W / 2, H / 2 - 100, inv.from, textStyle(56, '#ffd54a', { fontStyle: 'bold' })).setOrigin(0.5);
    this.add.text(W / 2, H / 2 - 40, 'ti sfida alla Corsa dei cammelli!', textStyle(30, '#ffffff')).setOrigin(0.5);
    this.button(W / 2 - 150, H / 2 + 70, 270, 80, 'ACCETTA', 36, true, () => l.accept());
    this.button(W / 2 + 150, H / 2 + 70, 270, 80, 'RIFIUTA', 30, false, () => l.decline());
    this.popup = this.children.list.slice(start);
    for (const o of this.popup) (o as unknown as Phaser.GameObjects.Components.Depth).setDepth(50);
  }

  private startDuel(duel: Duel): void {
    if (this.started || !this.sys.isActive()) return;
    this.started = true;
    this.lobby = null;   // la sala e' gia' stata lasciata da chi ha combinato la sfida
    this.scene.start('Race', { name: this.playerName, character: this.character, duel, round: 1 });
  }

  /** Esce dalla sala e chiude il collegamento. */
  private exit(scene: string, data: object): void {
    const l = this.lobby;
    this.lobby = null;
    void (l ? l.leave() : Promise.resolve()).finally(() => closeOnline());
    this.scene.start(scene, data);
  }

  update(): void {
    // gli avvisi spariscono da soli
    if (this.notice && this.noticeUntil && performance.now() > this.noticeUntil) {
      this.noticeUntil = 0;
      this.notice = '';
      this.refresh();
    }
    if (this.lobby && performance.now() - this.lastActive > IDLE_MS) {
      this.exit('Select', { name: this.playerName, mode: 'race' });
    }
  }
}
