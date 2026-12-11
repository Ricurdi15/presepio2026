import Phaser from 'phaser';
import { CONFIG } from '../config';
import { ApiError, checkSession, login, register } from '../api';
import { clearSession, getSession } from '../session';
import { addBackdrop } from '../backdrop';
import { BTN_COLOR_CSS, UI_FONT_CSS as FONT_CSS, addCredits, makeButton, makeGhostButton, roundBox, textStyle } from '../ui';
import { forgetRulesSeen, openRules, rulesSeen } from '../rules';
import { openInstagram } from '../social';
import { openPrivacy } from '../privacy';

const FIELD =
  `width:100%;box-sizing:border-box;font:600 26px ${FONT_CSS};padding:8px 12px;border:none;border-radius:8px;outline:none;text-align:center;background:rgba(255,255,255,0.94);color:#14172a;`;
const BTN =
  `width:100%;box-sizing:border-box;font:700 25px ${FONT_CSS};padding:9px 8px;border:none;border-radius:8px;background:${BTN_COLOR_CSS};color:#fff;cursor:pointer;`;
// tasto secondario: scuro con il bordo chiaro
const ALT =
  `flex:1;min-width:0;box-sizing:border-box;font:700 21px ${FONT_CSS};padding:9px 6px;border:2px solid #8a90a8;border-radius:8px;background:#1c2140;color:#fff;cursor:pointer;`;
const TITLE = `text-align:center;color:#ffd54a;font:700 26px ${FONT_CSS};letter-spacing:1px;line-height:30px;`;
const NOTE = `text-align:center;color:#a9b0c9;font:600 17px ${FONT_CSS};line-height:18px;`;
const BOX = 'flex-direction:column;gap:8px;';

// Schermata iniziale: accesso / registrazione / ospite (o "Ciao, nome" se sei gia' dentro).
export class NameScene extends Phaser.Scene {
  constructor() {
    super('Name');
  }

  private notice = '';   // avviso da mostrare sopra il modulo (es. accesso non piu' valido)

  init(data?: { notice?: string }): void {
    this.notice = data?.notice ?? '';
  }

  create(): void {
    const W = CONFIG.width;
    addBackdrop(this);
    const session = getSession();
    if (this.textures.exists('logo')) {
      const logo = this.add.image(W / 2, 140, 'logo');
      logo.setScale(250 / logo.height);
    } else {
      this.add.text(W / 2, 90, 'PRESEPIO 2026', textStyle(72, '#ffffff', { fontStyle: 'bold' })).setOrigin(0.5);
    }
    addCredits(this);

    if (session) this.showLoggedIn(session.username);
    else this.showForm();
    this.modesNote();

    // regolamento (comandi, vite, stelle, i tre doni)
    // e, accanto, i profili Instagram di chi ha fatto il gioco
    const pill = (x: number, label: string, onTap: () => void): void => {
      const box = roundBox(this, x, 644, 256, 46, 23);
      box.paint(0x1c2140, 0x8a90a8, 2);
      this.add.text(x, 644, label, textStyle(22, '#ffffff', { fontStyle: 'bold' })).setOrigin(0.5);
      box.zone.on('pointerover', () => box.paint(0x2e3560, 0x8a90a8, 2));
      box.zone.on('pointerout', () => box.paint(0x1c2140, 0x8a90a8, 2));
      box.zone.on('pointerup', onTap);
    };
    pill(W / 2 - 136, 'COME SI GIOCA', () => openRules());
    pill(W / 2 + 136, 'SEGUICI SU INSTAGRAM', () => openInstagram());
  }

  /** Va alla scelta del gioco. La prima volta (o dopo una registrazione) prima si apre il regolamento. */
  private play(name: string): void {
    const go = (): void => {
      if (this.sys.isActive()) this.scene.start('Mode', { name });
    };
    if (rulesSeen()) go();
    else openRules(go);
  }

  /** I due giochi disponibili, scritti semplicemente sul lato sinistro (non sono tasti). */
  private modesNote(): void {
    const x = 96;
    const line = (y: number, text: string, size: number, color: string, bold = true): void => {
      this.add.text(x, y, text, textStyle(size, color, { fontStyle: bold ? 'bold' : '600', align: 'left' })).setOrigin(0, 0.5);
    };
    line(392, 'Classic', 32, '#ffffff');
    line(422, 'punti, stelle e i tre doni', 20, '#c9d0e6', false);
    line(468, 'Corsa dei cammelli', 32, '#ffffff');
    line(498, 'gara a tempo, con sfide online 1 contro 1', 20, '#8cff9a', false);
  }

  private showLoggedIn(username: string): void {
    const W = CONFIG.width;
    this.add.text(W / 2, 330, `Ciao, ${username}!`, textStyle(48, '#ffd54a')).setOrigin(0.5);
    makeButton(this, W / 2, 470, 300, 84, 'START', () => this.play(username));
    // L'accesso salvato potrebbe non valere piu' (account cancellato o accesso scaduto): in quel caso le partite
    // verrebbero salvate come ospite, fuori classifica. Si controlla subito e, se serve, si torna al modulo.
    void checkSession().then((state) => {
      if (state === 'gone' && this.sys.isActive() && this.scene.isActive()) {
        this.scene.restart({ notice: `L'account "${username}" non è più valido: accedi o registrati di nuovo` });
      }
    });
    makeGhostButton(this, W / 2, 562, 300, 50, 'ESCI / CAMBIA UTENTE', () => {
      clearSession();
      this.scene.restart();
    });
  }

  /** Modulo di accesso; "REGISTRATI" lo scambia con il modulo di registrazione (nome, password, conferma). */
  private showForm(): void {
    const W = CONFIG.width;
    const dom = this.add.dom(W / 2, 440).createFromHTML(
      `<div style="width:480px;height:340px;display:flex;flex-direction:column;justify-content:center;gap:6px;">
         <div name="loginBox" style="display:flex;${BOX}">
           <div style="${TITLE}">ACCEDI</div>
           <input name="u" type="text" maxlength="16" placeholder="Nome utente" autocomplete="username" style="${FIELD}">
           <input name="p" type="password" maxlength="72" placeholder="Password" autocomplete="current-password" style="${FIELD}">
           <button name="login" style="${BTN}">ACCEDI</button>
           <div style="${NOTE}">oppure</div>
           <div style="display:flex;gap:8px;">
             <button name="toReg" style="${ALT}">REGISTRATI</button>
             <button name="guest" style="${ALT}">GIOCA DA OSPITE</button>
           </div>
           <div style="${NOTE}">Da ospite non entri in classifica</div>
         </div>
         <div name="regBox" style="display:none;${BOX}">
           <div style="${TITLE}">CREA IL TUO ACCOUNT</div>
           <input name="ru" type="text" maxlength="16" placeholder="Nome utente (va in classifica)" autocomplete="username" style="${FIELD}">
           <input name="re" type="email" maxlength="254" placeholder="Email" autocomplete="email" inputmode="email" autocapitalize="off" style="${FIELD}">
           <div style="display:flex;gap:8px;">
             <input name="rp" type="password" maxlength="72" placeholder="Password" autocomplete="new-password" style="${FIELD}flex:1;min-width:0;width:0;">
             <input name="rc" type="password" maxlength="72" placeholder="Conferma password" autocomplete="new-password" style="${FIELD}flex:1;min-width:0;width:0;">
           </div>
           <div style="${NOTE}">Registrandoti accetti l'<a name="privacy" href="#" style="color:#ffd54a;text-decoration:underline;">informativa sulla privacy</a></div>
           <button name="register" style="${BTN}">REGISTRATI</button>
           <div style="display:flex;"><button name="toLogin" style="${ALT}padding:5px 6px;font-size:19px;">HO GIÀ UN ACCOUNT: ACCEDI</button></div>
         </div>
         <div name="msg" style="min-height:22px;color:#ff8a8a;text-align:center;font:600 19px ${FONT_CSS};line-height:22px;"></div>
       </div>`,
    );
    // querySelector e non getChildByName: quest'ultimo funziona solo su input/bottoni, non sui div
    const root = dom.node as HTMLElement;
    const q = <T extends HTMLElement>(n: string): T => root.querySelector(`[name="${n}"]`) as T;
    const loginBox = q<HTMLElement>('loginBox');
    const regBox = q<HTMLElement>('regBox');
    const user = q<HTMLInputElement>('u');
    const pass = q<HTMLInputElement>('p');
    const regUser = q<HTMLInputElement>('ru');
    const regMail = q<HTMLInputElement>('re');
    const regPass = q<HTMLInputElement>('rp');
    const regConf = q<HTMLInputElement>('rc');
    const msg = q<HTMLElement>('msg');
    const bLogin = q<HTMLButtonElement>('login');
    const bReg = q<HTMLButtonElement>('register');
    const setBusy = (b: boolean): void => root.querySelectorAll('button').forEach((x) => (x.disabled = b));

    // passa da un modulo all'altro, portandosi dietro il nome gia' scritto
    const showMode = (reg: boolean): void => {
      msg.textContent = '';
      if (reg) regUser.value = user.value;
      else user.value = regUser.value;
      loginBox.style.display = reg ? 'none' : 'flex';
      regBox.style.display = reg ? 'flex' : 'none';
    };
    q<HTMLButtonElement>('toReg').addEventListener('click', () => showMode(true));
    q<HTMLButtonElement>('toLogin').addEventListener('click', () => showMode(false));
    q<HTMLAnchorElement>('privacy').addEventListener('click', (e) => {
      e.preventDefault();
      openPrivacy();
    });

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

    const doLogin = (): void => {
      if (!user.value.trim() || !pass.value) {
        msg.textContent = 'Scrivi nome utente e password';
        return;
      }
      void run(() => login(user.value.trim(), pass.value));
    };
    const doRegister = (): void => {
      if (!regUser.value.trim() || !regMail.value.trim() || !regPass.value) {
        msg.textContent = 'Compila nome utente, email e password';
        return;
      }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(regMail.value.trim())) {
        msg.textContent = 'Indirizzo email non valido';
        return;
      }
      if (regPass.value !== regConf.value) {
        msg.textContent = 'Le due password non coincidono';
        return;
      }
      void run(async () => {
        const s = await register(regUser.value.trim(), regMail.value.trim(), regPass.value);
        forgetRulesSeen();   // nuovo giocatore: al primo START si apre il regolamento
        return s;
      });
    };
    bLogin.addEventListener('click', doLogin);
    bReg.addEventListener('click', doRegister);
    q<HTMLButtonElement>('guest').addEventListener('click', () => this.play(user.value.trim().slice(0, 16) || 'Ospite'));
    const onEnter = (el: HTMLInputElement, fn: () => void): void =>
      el.addEventListener('keydown', (e: KeyboardEvent) => {
        if (e.key === 'Enter') fn();
      });
    onEnter(pass, doLogin);
    onEnter(regConf, doRegister);
    if (new URLSearchParams(location.search).get('form') === 'reg' && import.meta.env.DEV) showMode(true);
    if (this.notice) msg.textContent = this.notice;
  }
}
