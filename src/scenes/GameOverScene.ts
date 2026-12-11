import Phaser from 'phaser';
import { CONFIG } from '../config';
import type { GameReport } from '../api';
import { addBackdrop } from '../backdrop';
import { leaderboard } from '../leaderboard';
import { getSession } from '../session';
import { BTN_COLOR_CSS, UI_FONT_CSS, addCredits, makeButton, makeGhostButton, textStyle } from '../ui';
import { CARD_H, CARD_W, buildShareCard, canvasToBlob, downloadBlob, shareableFile } from '../shareCard';
import { INSTAGRAM_TAG } from '../social';

const CARD_TEX = 'share_card';
const CARD_BTN = `font:700 22px ${UI_FONT_CSS};padding:11px 0;width:170px;border:none;border-radius:8px;background:${BTN_COLOR_CSS};color:#fff;cursor:pointer;`;

interface GameOverData {
  name: string;
  player: string | null;   // nome sulla cartolina (null = ospite)
  character?: string;      // personaggio usato: "Riprova" riparte con lo stesso
  gifts?: boolean[];       // doni raccolti nella partita: compaiono sulla cartolina
  score: number;
  win: boolean;
  report: Promise<GameReport | null>;   // la partita viene salvata mentre la schermata e' gia' visibile
}

export class GameOverScene extends Phaser.Scene {
  private res: GameOverData = { name: 'Player', player: null, score: 0, win: false, report: Promise.resolve(null) };
  private runId = 0;   // scarta le risposte del server arrivate dopo che la schermata e' stata chiusa o riaperta
  private closeViewer: (() => void) | null = null;

  constructor() {
    super('GameOver');
  }

  init(data: GameOverData): void {
    this.res = data;
  }

  create(): void {
    const { name, score, win, character } = this.res;
    const run = ++this.runId;
    const alive = (): boolean => run === this.runId && this.sys.isActive();
    addBackdrop(this, false);   // senza la stella grande: finirebbe sotto la classifica
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => this.closeViewer?.());

    // Con l'obiettivo raggiunto la cartolina occupa tutta la colonna sinistra e il resto va a destra;
    // altrimenti a sinistra ci sono l'esito e i tasti, a destra la classifica.
    const RX = CONFIG.width / 2 + 260;            // centro della colonna destra
    const LX = CONFIG.width / 2 - 320;            // centro della colonna sinistra
    const top = win ? 196 : 60;                   // y del titolo "CLASSIFICA"
    const rowH = win ? 33 : 40;
    const rowSize = win ? 25 : 28;

    let scoreY: number;
    let noteY: number;
    let infoX: number;
    if (win) {
      this.add.text(RX, 52, 'OBIETTIVO RAGGIUNTO!', textStyle(44, '#ffd54a', { fontStyle: 'bold' })).setOrigin(0.5);
      infoX = RX;
      scoreY = 102;
      noteY = 138;
      void this.showCard(alive);
    } else {
      this.add.text(LX, 205, 'HAI PERSO', textStyle(76, '#ff6b6b', { fontStyle: 'bold' })).setOrigin(0.5);
      infoX = LX;
      scoreY = 285;
      noteY = 333;
    }
    this.add
      .text(infoX, scoreY, `Punteggio: ${score}  (obiettivo: ${CONFIG.targetScore})`, textStyle(win ? 26 : 30))
      .setOrigin(0.5);

    // esito del salvataggio (arriva dopo: intanto la schermata e' gia' visibile)
    const noteText = this.add
      .text(infoX, noteY, 'Salvataggio del punteggio...', textStyle(win ? 21 : 24, '#9aa5c4', { wordWrap: { width: 540 } }))
      .setOrigin(0.5);
    const showNote = (report: GameReport | null): void => {
      let note = '';
      let noteColor = '#9aa5c4';
      if (!report) {
        note = 'Server non raggiungibile: punteggio non salvato.';
        noteColor = '#ff8a8a';
      } else if (report.expired) {
        note = 'Sessione scaduta: torna alla schermata iniziale e accedi di nuovo.';
        noteColor = '#ff8a8a';
      } else if (report.guest) {
        note = 'Sei ospite: accedi per entrare in classifica.';
      } else if (report.isRecord) {
        note = 'Nuovo record personale!';
        noteColor = '#ffd54a';
      } else {
        note = `Record personale: ${report.best}`;
      }
      noteText.setText(note).setColor(noteColor);
    };

    // ----- classifica -----
    this.add.text(RX - 220, top, 'CLASSIFICA', textStyle(win ? 34 : 44, '#ffffff', { fontStyle: 'bold' })).setOrigin(0, 0.5);
    // tasto per aprire la classifica completa
    makeGhostButton(this, RX + 220 - 90, top, 180, 44, 'VEDI TUTTA', () => this.openBoard());
    const loading = this.add.text(RX, top + 140, 'Caricamento...', textStyle(24, '#9aa5c4')).setOrigin(0.5);

    // la classifica si carica dopo il salvataggio, cosi' contiene gia' l'eventuale nuovo record
    const showBoard = async (report: GameReport | null): Promise<void> => {
      const isGuest = !report || report.guest;
      try {
        const rows = await leaderboard.getTop(10);
        if (!alive()) return;
        loading.destroy();
        if (rows.length === 0) {
          this.add.text(RX, top + 140, 'Ancora nessun punteggio', textStyle(24, '#9aa5c4')).setOrigin(0.5);
        }
        rows.forEach((r, i) => {
          const mine = !isGuest && r.name.toLowerCase() === name.toLowerCase();   // evidenzia la tua riga
          const color = mine ? '#ffd54a' : '#ffffff';
          const y = top + (win ? 34 : 62) + i * rowH;
          this.add.text(RX - 220, y, `${i + 1}.  ${r.name}`, textStyle(rowSize, color, { align: 'left' }));
          this.add.text(RX + 220, y, String(r.score), textStyle(rowSize, color)).setOrigin(1, 0);
        });
      } catch {
        if (alive()) loading.setText('Classifica non disponibile');
      }
    };
    void this.res.report.then((report) => {
      if (!alive()) return;
      showNote(report);
      void showBoard(report);
    });

    // ----- riprova / cambia personaggio / menu -----
    // Tre tasti veri, larghi: RIPROVA sopra, gli altri due affiancati sotto. Per mezzo secondo non rispondono:
    // chi stava ancora toccando lo schermo per saltare non deve far sparire la schermata per sbaglio.
    const openedAt = performance.now();
    const ready = (): boolean => !this.closeViewer && performance.now() - openedAt > 500;
    const retry = (): void => {
      if (ready()) this.scene.start('Game', { name, character });
    };
    const BX = win ? RX : LX;          // centro del gruppo di tasti
    const BY = win ? 600 : 455;        // y di RIPROVA
    const BW = win ? 480 : 520;
    const bigH = win ? 56 : 76;
    const smallH = win ? 50 : 62;
    const smallY = BY + bigH / 2 + 10 + smallH / 2;
    const halfW = (BW - 12) / 2;
    makeButton(this, BX, BY, BW, bigH, 'RIPROVA', retry);
    makeGhostButton(this, BX - BW / 2 + halfW / 2, smallY, halfW, smallH, 'CAMBIA PERSONAGGIO', () => {
      if (ready()) this.scene.start('Select', { name });
    }, win ? 22 : 24);
    makeGhostButton(this, BX + BW / 2 - halfW / 2, smallY, halfW, smallH, 'CAMBIA GIOCO', () => {
      if (ready()) this.scene.start('Mode', { name });
    }, win ? 22 : 24);
    this.input.keyboard?.on('keydown-ENTER', retry);
    addCredits(this);
  }

  /** Cartolina premio: anteprima grande (si apre a tutto schermo toccandola) + tasti per salvarla o condividerla. */
  private async showCard(alive: () => boolean): Promise<void> {
    const { score, player, gifts } = this.res;
    const canvas = await buildShareCard({ score, player, gifts });
    const blob = await canvasToBlob(canvas);
    if (!alive()) return;

    if (this.textures.exists(CARD_TEX)) this.textures.remove(CARD_TEX);
    this.textures.addCanvas(CARD_TEX, canvas);
    const H = 560;
    const W = (H * CARD_W) / CARD_H;
    const CX = CONFIG.width / 2 - 320;
    const CY = 296;
    // bordo chiaro sottile: stacca la cartolina dallo sfondo scuro
    this.add.rectangle(CX, CY, W + 6, H + 6, 0xffffff, 0.16);
    const card = this.add.image(CX, CY, CARD_TEX).setDisplaySize(W, H).setInteractive({ useHandCursor: true });
    this.add
      .text(CX, CY + H / 2 + 97, `Condividila su Instagram e tagga @${INSTAGRAM_TAG}!`, textStyle(21, '#ffd54a', { fontStyle: 'bold' }))
      .setOrigin(0.5);
    if (!blob) return;
    card.on('pointerup', () => this.openViewer(blob));

    // Tasti HTML veri (non disegnati da Phaser): il menu "condividi" del telefono si apre solo
    // se la richiesta parte direttamente dal tocco dell'utente.
    const filename = `presepio2026-${score}.png`;
    const file = shareableFile(blob, filename);
    const dom = this.add.dom(CX, CY + H / 2 + 50).createFromHTML(
      `<div style="display:flex;gap:14px;justify-content:center;">
         <button name="save" style="${CARD_BTN}">SALVA</button>
         ${file ? `<button name="share" style="${CARD_BTN}">CONDIVIDI</button>` : ''}
       </div>`,
    );
    const node = dom.node as HTMLElement;
    node.querySelector('[name="save"]')?.addEventListener('click', () => downloadBlob(blob, filename));
    node.querySelector('[name="share"]')?.addEventListener('click', () => {
      if (!file) return;
      const who = player ? `${player} ha fatto` : 'Ho fatto';
      navigator
        .share({ files: [file], title: 'Presepio 2026', text: `${who} ${score} punti a Presepio 2026! @${INSTAGRAM_TAG}` })
        .catch(() => undefined);   // l'utente ha chiuso il menu: niente da fare
    });
  }

  /** Classifica completa in una finestra sopra il gioco, con l'elenco che scorre. */
  private openBoard(): void {
    if (this.closeViewer) return;
    const me = getSession()?.username.toLowerCase() ?? null;
    const overlay = document.createElement('div');
    overlay.style.cssText =
      'position:fixed;inset:0;z-index:1000;background:rgba(4,6,16,0.9);display:flex;align-items:center;justify-content:center;';
    overlay.innerHTML =
      `<div data-panel style="width:min(560px,92vw);max-height:88vh;display:flex;flex-direction:column;background:#10163a;border:1px solid rgba(255,255,255,0.16);border-radius:14px;color:#fff;font-family:${UI_FONT_CSS};">
         <div style="display:flex;align-items:center;justify-content:space-between;padding:16px 20px 12px;border-bottom:1px solid rgba(255,255,255,0.12);">
           <div style="font-weight:700;font-size:30px;letter-spacing:0.5px;">CLASSIFICA COMPLETA</div>
           <button data-close aria-label="Chiudi" style="width:40px;height:40px;border:none;border-radius:20px;background:rgba(255,255,255,0.14);color:#fff;font:400 22px Arial,sans-serif;cursor:pointer;">✕</button>
         </div>
         <div data-list style="overflow-y:auto;padding:8px 20px 16px;font-weight:600;font-size:24px;-webkit-overflow-scrolling:touch;">
           <div style="padding:24px 0;text-align:center;color:#9aa5c4;">Caricamento...</div>
         </div>
       </div>`;
    const list = overlay.querySelector('[data-list]') as HTMLElement;

    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') close();
    };
    let open = true;
    const close = (): void => {
      open = false;
      overlay.remove();
      window.removeEventListener('keydown', onKey);
      this.closeViewer = null;
    };
    // un tocco fuori dal riquadro (o sulla X) chiude
    overlay.addEventListener('click', (e) => {
      const t = e.target as HTMLElement;
      if (t === overlay || t.closest('[data-close]')) close();
    });
    // tocchi e rotella non devono arrivare al gioco sottostante
    for (const ev of ['pointerdown', 'pointerup', 'touchstart', 'touchend', 'touchmove', 'mousedown', 'mouseup', 'wheel']) {
      overlay.addEventListener(ev, (e) => e.stopPropagation());
    }
    window.addEventListener('keydown', onKey);
    document.body.appendChild(overlay);
    this.closeViewer = close;

    const message = (text: string): void => {
      list.innerHTML = '';
      const d = document.createElement('div');
      d.style.cssText = 'padding:24px 0;text-align:center;color:#9aa5c4;';
      d.textContent = text;
      list.appendChild(d);
    };
    leaderboard.getAll().then(
      (rows) => {
        if (!open) return;
        if (rows.length === 0) return message('Ancora nessun punteggio');
        list.innerHTML = '';
        rows.forEach((r, i) => {
          const mine = me !== null && r.name.toLowerCase() === me;
          const row = document.createElement('div');
          row.style.cssText =
            `display:flex;gap:12px;padding:7px 0;border-bottom:1px solid rgba(255,255,255,0.07);color:${mine ? '#ffd54a' : '#fff'};`;
          // textContent e non HTML: i nomi li scelgono gli utenti
          const pos = document.createElement('span');
          pos.style.cssText = 'width:44px;color:' + (mine ? '#ffd54a' : '#9aa5c4') + ';';
          pos.textContent = `${i + 1}.`;
          const name = document.createElement('span');
          name.style.cssText = 'flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;';
          name.textContent = r.name;
          const pts = document.createElement('span');
          pts.textContent = String(r.score);
          row.append(pos, name, pts);
          list.appendChild(row);
        });
      },
      () => {
        if (open) message('Classifica non disponibile');
      },
    );
  }

  /**
   * Cartolina a tutto schermo. E' un elemento HTML sopra il gioco (non un disegno di Phaser), cosi' si vede
   * alla risoluzione piena e sul telefono si puo' anche salvare tenendo premuto sull'immagine.
   */
  private openViewer(blob: Blob): void {
    if (this.closeViewer) return;
    const url = URL.createObjectURL(blob);
    const overlay = document.createElement('div');
    overlay.style.cssText =
      'position:fixed;inset:0;z-index:1000;background:rgba(4,6,16,0.92);display:flex;align-items:center;justify-content:center;cursor:zoom-out;';
    overlay.innerHTML =
      `<img src="${url}" alt="Cartolina Presepio 2026" style="max-width:94vw;max-height:94vh;object-fit:contain;box-shadow:0 12px 60px rgba(0,0,0,0.6);-webkit-user-select:auto;user-select:auto;">` +
      `<button aria-label="Chiudi" style="position:fixed;top:14px;right:16px;width:46px;height:46px;border:none;border-radius:23px;background:rgba(255,255,255,0.14);color:#fff;font:400 26px Arial,sans-serif;cursor:pointer;">✕</button>`;

    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') close();
    };
    const close = (): void => {
      overlay.remove();
      URL.revokeObjectURL(url);
      window.removeEventListener('keydown', onKey);
      this.closeViewer = null;
    };
    // un tocco fuori dall'immagine (o sulla X) chiude; sull'immagine no, cosi' si puo' tenere premuto per salvarla
    overlay.addEventListener('click', (e) => {
      if (!(e.target instanceof HTMLImageElement)) close();
    });
    // i tocchi sulla finestra non devono arrivare al gioco sottostante
    for (const ev of ['pointerdown', 'pointerup', 'touchstart', 'touchend', 'mousedown', 'mouseup']) {
      overlay.addEventListener(ev, (e) => e.stopPropagation());
    }
    window.addEventListener('keydown', onKey);
    document.body.appendChild(overlay);
    this.closeViewer = close;
  }
}
