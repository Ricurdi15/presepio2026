import Phaser from 'phaser';
import { CONFIG } from '../config';
import { fetchRaceBoard, reportDuel } from '../api';
import type { RaceReport } from '../api';
import { addBackdrop } from '../backdrop';
import { boardWindowOpen, closeBoardWindow, openBoardWindow } from '../boardWindow';
import { closeOnline } from '../online';
import type { Duel } from '../online';
import { formatMs } from '../race/sim';
import { RACE } from '../race/track';
import { sfx } from '../sound';
import { BTN_COLOR, BTN_COLOR_HOVER, addCredits, makeButton, makeGhostButton, roundBox, textStyle } from '../ui';

interface RaceOverData {
  name: string;
  player: string | null;   // nome dell'account (null = ospite)
  character?: string;
  ms: number;
  report: Promise<RaceReport | null>;   // il tempo viene salvato mentre la schermata e' gia' visibile
  duel?: Duel;                          // sfida in diretta: si aspetta l'avversario e si mostra chi ha vinto
}

const OPP_TIMEOUT = 90000;   // sfida: dopo quanto, senza l'arrivo dell'avversario, la vittoria e' a tavolino (ms)

// Fine della Corsa dei cammelli: il tempo fatto, il record personale e la classifica dei tempi.
// In una sfida: chi ha vinto, i due tempi, il punteggio tra i due e la rivincita.
export class RaceOverScene extends Phaser.Scene {
  private res: RaceOverData = { name: 'Player', player: null, ms: 0, report: Promise.resolve(null) };
  private runId = 0;   // scarta le risposte del server arrivate dopo che la schermata e' stata chiusa o riaperta
  private tick: (() => void) | null = null;

  constructor() {
    super('RaceOver');
  }

  init(data: RaceOverData): void {
    this.res = data;
  }

  create(): void {
    const { name, ms, character, duel } = this.res;
    const run = ++this.runId;
    const alive = (): boolean => run === this.runId && this.sys.isActive();
    this.tick = null;
    addBackdrop(this, false);

    const RX = CONFIG.width / 2 + 260;   // centro della colonna destra (classifica)
    const LX = CONFIG.width / 2 - 320;   // centro della colonna sinistra (risultato e tasti)

    let note: Phaser.GameObjects.Text;
    if (duel) {
      note = this.add.text(LX, 392, '', textStyle(22, '#9aa5c4', { wordWrap: { width: 560 } })).setOrigin(0.5);
    } else {
      this.add.text(LX, 130, 'CORSA DEI CAMMELLI', textStyle(34, '#c9d0e6', { fontStyle: 'bold' })).setOrigin(0.5);
      this.add.text(LX, 215, formatMs(ms), textStyle(104, '#ffd54a', { fontStyle: 'bold' })).setOrigin(0.5);
      note = this.add.text(LX, 305, 'Salvataggio del tempo...', textStyle(26, '#9aa5c4', { wordWrap: { width: 560 } })).setOrigin(0.5);
    }

    // ----- classifica dei tempi -----
    this.add.text(RX - 220, 60, 'CLASSIFICA TEMPI', textStyle(36, '#ffffff', { fontStyle: 'bold' })).setOrigin(0, 0.5);
    // classifica completa (i primi 100), in una finestra che scorre
    makeGhostButton(this, RX + 220 - 80, 60, 160, 44, 'VEDI TUTTA', () =>
      openBoardWindow('CLASSIFICA TEMPI', async () => (await fetchRaceBoard(true)).map((r) => ({ name: r.name, value: formatMs(r.ms) })), 'Ancora nessun tempo'),
    );
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, closeBoardWindow);
    const loading = this.add.text(RX, 200, 'Caricamento...', textStyle(24, '#9aa5c4')).setOrigin(0.5);
    const showBoard = async (isGuest: boolean): Promise<void> => {
      try {
        const rows = await fetchRaceBoard();
        if (!alive()) return;
        loading.destroy();
        if (rows.length === 0) this.add.text(RX, 200, 'Ancora nessun tempo', textStyle(24, '#9aa5c4')).setOrigin(0.5);
        rows.forEach((r, i) => {
          const mine = !isGuest && r.name.toLowerCase() === name.toLowerCase();
          const color = mine ? '#ffd54a' : '#ffffff';
          const y = 122 + i * 42;
          this.add.text(RX - 220, y, `${i + 1}.  ${r.name}`, textStyle(28, color, { align: 'left' }));
          this.add.text(RX + 220, y, formatMs(r.ms), textStyle(28, color)).setOrigin(1, 0);
        });
      } catch {
        if (alive()) loading.setText('Classifica non disponibile');
      }
    };
    void this.res.report.then((rep) => {
      if (!alive()) return;
      let text: string;
      let color = '#9aa5c4';
      if (!rep) {
        text = 'Server non raggiungibile: tempo non salvato.';
        color = '#ff8a8a';
      } else if (rep.expired) {
        text = 'Sessione scaduta: torna alla schermata iniziale e accedi di nuovo.';
        color = '#ff8a8a';
      } else if (rep.guest) {
        text = 'Sei ospite: accedi per entrare in classifica.';
      } else if (rep.isRecord) {
        text = 'Nuovo record personale!';
        color = '#ffd54a';
      } else {
        text = rep.bestMs ? `Record personale: ${formatMs(rep.bestMs)}` : '';
      }
      note.setText(text).setColor(color);
      void showBoard(!rep || rep.guest);
    });

    // Per mezzo secondo i tasti non rispondono: chi stava ancora toccando lo schermo non li preme per sbaglio.
    const openedAt = performance.now();
    const ready = (): boolean => !boardWindowOpen() && performance.now() - openedAt > 500;
    const BW = 520;
    const half = (BW - 12) / 2;
    addCredits(this);

    if (duel) {
      this.duelResult(duel, LX, BW, half, ready, alive);
      return;
    }

    // ----- riprova / cambia personaggio / menu -----
    const retry = (): void => {
      if (ready()) this.scene.start('Race', { name, character });
    };
    makeButton(this, LX, 430, BW, 76, 'RIPROVA', retry);
    makeGhostButton(this, LX - BW / 2 + half / 2, 509, half, 62, 'CAMBIA PERSONAGGIO', () => {
      if (ready()) this.scene.start('Select', { name, mode: 'race' });
    }, 24);
    makeGhostButton(this, LX + BW / 2 - half / 2, 509, half, 62, 'CAMBIA GIOCO', () => {
      if (ready()) this.scene.start('Mode', { name });
    }, 24);
    this.input.keyboard?.on('keydown-ENTER', retry);
  }

  /** Esito della sfida: si aspetta l'arrivo (o il ritiro) dell'avversario, poi vincitore, punteggio e rivincita. */
  private duelResult(duel: Duel, LX: number, BW: number, half: number, ready: () => boolean, alive: () => boolean): void {
    const { name, ms, character } = this.res;
    const opp = duel.opponent.name;
    const openedAt = performance.now();
    this.add.text(LX, 78, `SFIDA CONTRO ${opp.toUpperCase()}`, textStyle(30, '#c9d0e6', { fontStyle: 'bold' })).setOrigin(0.5);
    const verdict = this.add.text(LX, 150, '', textStyle(72, '#ffd54a', { fontStyle: 'bold' })).setOrigin(0.5);
    this.add.text(LX - 250, 232, 'Tu', textStyle(40, '#ffffff', { fontStyle: 'bold' })).setOrigin(0, 0.5);
    this.add.text(LX + 250, 232, formatMs(ms), textStyle(44, '#ffffff', { fontStyle: 'bold' })).setOrigin(1, 0.5);
    this.add.text(LX - 250, 286, opp, textStyle(40, '#bfe4ff', { fontStyle: 'bold' })).setOrigin(0, 0.5);
    const oppTime = this.add.text(LX + 250, 286, '...', textStyle(44, '#bfe4ff', { fontStyle: 'bold' })).setOrigin(1, 0.5);
    const score = this.add.text(LX, 346, '', textStyle(32, '#ffd54a', { fontStyle: 'bold' })).setOrigin(0.5);

    // rivincita: parte quando la chiedono tutti e due
    const box = roundBox(this, LX, 462, BW, 76, 8);
    const label = this.add.text(LX, 462, 'RIVINCITA', textStyle(34, '#ffffff', { fontStyle: 'bold' })).setOrigin(0.5);
    let canRematch = false;
    const paint = (hover = false): void => box.paint(canRematch ? (hover ? BTN_COLOR_HOVER : BTN_COLOR) : 0x3a3f5c);
    paint();
    box.zone.on('pointerover', () => paint(true));
    box.zone.on('pointerout', () => paint());
    const rematch = (): void => {
      if (ready() && canRematch && !duel.myRematch) duel.sendRematch();
    };
    box.zone.on('pointerdown', rematch);
    this.input.keyboard?.on('keydown-ENTER', rematch);
    const leave = (scene: string, data: object, close: boolean): void => {
      if (!ready()) return;
      duel.leave();
      if (close) closeOnline();
      this.scene.start(scene, data);
    };
    makeGhostButton(this, LX - BW / 2 + half / 2, 541, half, 62, 'ALTRO AVVERSARIO', () => leave('Duel', { name, character }, false), 24);
    makeGhostButton(this, LX + BW / 2 - half / 2, 541, half, 62, 'ESCI', () => leave('Mode', { name }, true), 24);

    let decided = false;
    let started = false;
    const decide = (oppMs: number | null, text: string): void => {
      decided = true;
      const won = oppMs === null || ms < oppMs;
      const tie = oppMs !== null && ms === oppMs;
      verdict.setText(tie ? 'PARI!' : won ? 'HAI VINTO!' : 'HAI PERSO').setColor(tie ? '#ffffff' : won ? '#8cff9a' : '#ff8a8a');
      oppTime.setText(oppMs === null ? text : formatMs(oppMs));
      if (oppMs !== null) score.setText(`Distacco: ${(Math.abs(ms - oppMs) / 1000).toFixed(3)} secondi`);
      if (won && !tie) sfx.allGifts();
      // il risultato va al server, che risponde con il punteggio delle sfide tra i due
      void reportDuel({ id: duel.id, round: duel.round, track: RACE.track, opponent: opp, ms, oppMs, oppLeft: oppMs === null }).then(
        (s) => {
          if (alive()) score.setText(`Sfide vinte:  Tu ${s.me}  –  ${s.them} ${opp}`);
        },
        () => {
          if (alive() && !score.text) score.setText('Risultato non salvato (server non raggiungibile)').setColor('#ff8a8a').setFontSize(24);
        },
      );
    };

    this.tick = () => {
      if (started) return;
      if (!decided) {
        if (duel.oppFinishMs !== null) decide(duel.oppFinishMs, '');
        else if (duel.oppGone) decide(null, 'ritirato');
        else if (performance.now() - openedAt > OPP_TIMEOUT) decide(null, 'non arrivato');
        else {
          const p = duel.oppPos;
          const pct = p ? Math.min(99, Math.floor((p.x / RACE.length) * 100)) : 0;
          verdict.setText('ARRIVATO!').setColor('#ffd54a');
          oppTime.setText(`in gara: ${pct}%`);
        }
      }
      // tasto della rivincita
      const was = canRematch;
      canRematch = decided && !duel.oppGone;
      if (duel.myRematch && duel.oppRematch && !duel.oppGone) {
        started = true;
        this.scene.start('Race', { name, character, duel, round: duel.round + 1 });
        return;
      }
      const text = !decided
        ? `IN ATTESA DI ${opp.toUpperCase()}...`
        : duel.oppGone
          ? `${opp.toUpperCase()} HA LASCIATO LA SFIDA`
          : duel.myRematch
            ? `IN ATTESA DI ${opp.toUpperCase()}...`
            : duel.oppRematch
              ? `${opp.toUpperCase()} VUOLE LA RIVINCITA: ACCETTA`
              : 'RIVINCITA';
      if (label.text !== text) label.setText(text).setFontSize(text.length > 22 ? 26 : 34);
      if (was !== canRematch) paint();
    };
    this.tick();
  }

  update(): void {
    this.tick?.();
  }
}
