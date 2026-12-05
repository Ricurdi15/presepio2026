import Phaser from 'phaser';
import { CONFIG } from '../config';
import { ApiError, login, register } from '../api';
import { clearSession, getSession } from '../session';
import { addBackdrop } from '../backdrop';
import { BTN_COLOR_CSS, UI_FONT_CSS as FONT_CSS, addCredits, makeButton, roundBox, textStyle } from '../ui';
import { forgetRulesSeen, openRules, rulesSeen } from '../rules';

const FIELD =
  `width:100%;box-sizing:border-box;font:600 28px ${FONT_CSS};padding:10px 14px;border:none;border-radius:8px;outline:none;text-align:center;background:rgba(255,255,255,0.94);color:#14172a;`;
const BTN =
  `flex:1;font:700 26px ${FONT_CSS};padding:12px;border:none;border-radius:8px;background:${BTN_COLOR_CSS};color:#fff;cursor:pointer;`;

// Schermata iniziale: accesso / registrazione / ospite (o "Ciao, nome" se sei gia' dentro).
export class NameScene extends Phaser.Scene {
  constructor() {
    super('Name');
  }

  create(): void {
    const W = CONFIG.width;
    addBackdrop(this);
    if (this.textures.exists('logo')) {
      const logo = this.add.image(W / 2, 140, 'logo');
      logo.setScale(250 / logo.height);
    } else {
      this.add.text(W / 2, 90, 'PRESEPIO 2026', textStyle(72, '#ffffff', { fontStyle: 'bold' })).setOrigin(0.5);
    }
    addCredits(this);

    const session = getSession();
    if (session) this.showLoggedIn(session.username, session.best);
    else this.showForm();

    // regolamento (comandi, vite, stelle, i tre doni)
    const rules = roundBox(this, W / 2, 640, 230, 44, 22);
    rules.paint(0x1c2140, 0x8a90a8, 2);
    this.add.text(W / 2, 640, 'COME SI GIOCA', textStyle(22, '#ffffff', { fontStyle: 'bold' })).setOrigin(0.5);
    rules.zone.on('pointerover', () => rules.paint(0x2e3560, 0x8a90a8, 2));
    rules.zone.on('pointerout', () => rules.paint(0x1c2140, 0x8a90a8, 2));
    rules.zone.on('pointerup', () => openRules());
  }

  /** Va alla scelta del Re. La prima volta (o dopo una registrazione) prima si apre il regolamento. */
  private play(name: string): void {
    const go = (): void => {
      if (this.sys.isActive()) this.scene.start('Select', { name });
    };
    if (rulesSeen()) go();
    else openRules(go);
  }

  private showLoggedIn(username: string, best: number): void {
    const W = CONFIG.width;
    this.add.text(W / 2, 330, `Ciao, ${username}!`, textStyle(48, '#ffd54a')).setOrigin(0.5);
    if (best > 0) this.add.text(W / 2, 384, `Record personale: ${best}`, textStyle(28, '#c9d0e6')).setOrigin(0.5);
    makeButton(this, W / 2, 470, 300, 84, 'START', () => this.play(username));
    const out = this.add
      .text(W / 2, 554, 'Esci / cambia utente', textStyle(24, '#a9b0c9'))
      .setOrigin(0.5)
      .setInteractive({ useHandCursor: true });
    out.on('pointerdown', () => {
      clearSession();
      this.scene.restart();
    });
  }

  private showForm(): void {
    const W = CONFIG.width;
    const dom = this.add.dom(W / 2, 440).createFromHTML(
      `<div style="width:440px;display:flex;flex-direction:column;gap:12px;">
         <input name="u" type="text" maxlength="16" placeholder="Nome utente" autocomplete="username" style="${FIELD}">
         <input name="p" type="password" maxlength="72" placeholder="Password" autocomplete="current-password" style="${FIELD}">
         <div style="display:flex;gap:12px;">
           <button name="login" style="${BTN}">ACCEDI</button>
           <button name="register" style="${BTN}">REGISTRATI</button>
         </div>
         <button name="guest" style="${BTN}background:rgba(255,255,255,0.13);font-size:22px;font-weight:600;">Gioca come ospite (non va in classifica)</button>
         <div name="msg" style="min-height:26px;color:#ff8a8a;text-align:center;font:600 20px ${FONT_CSS};"></div>
       </div>`,
    );
    // querySelector e non getChildByName: quest'ultimo funziona solo su input/bottoni, non sui div
    const q = <T extends HTMLElement>(n: string): T => (dom.node as HTMLElement).querySelector(`[name="${n}"]`) as T;
    const user = q<HTMLInputElement>('u');
    const pass = q<HTMLInputElement>('p');
    const msg = q<HTMLElement>('msg');
    const bLogin = q<HTMLButtonElement>('login');
    const bReg = q<HTMLButtonElement>('register');
    const bGuest = q<HTMLButtonElement>('guest');
    const setBusy = (b: boolean): void => [bLogin, bReg, bGuest].forEach((x) => (x.disabled = b));

    // dopo accesso/registrazione la schermata si ricarica con "Ciao, nome" e il tasto START (che porta alla scelta del Re)
    const run = async (fn: () => Promise<unknown>): Promise<void> => {
      msg.textContent = '';
      setBusy(true);
      try {
        const s = (await fn()) as { username: string };
        // se il browser non salva la sessione (es. storage bloccato) si parte direttamente, altrimenti si resterebbe sul modulo
        if (getSession()) this.scene.restart();
        else this.play(s.username);
      } catch (e) {
        msg.textContent = e instanceof ApiError ? e.message : 'Errore imprevisto';
        setBusy(false);
      }
    };

    bLogin.addEventListener('click', () => void run(() => login(user.value.trim(), pass.value)));
    bReg.addEventListener('click', () =>
      void run(async () => {
        const s = await register(user.value.trim(), pass.value);
        forgetRulesSeen();   // nuovo giocatore: al primo START si apre il regolamento
        return s;
      }),
    );
    bGuest.addEventListener('click', () => this.play(user.value.trim().slice(0, 16) || 'Ospite'));
    pass.addEventListener('keydown', (e: KeyboardEvent) => {
      if (e.key === 'Enter') bLogin.click();
    });
  }
}
