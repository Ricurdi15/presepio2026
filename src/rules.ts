import { CONFIG, assetUrl } from './config';
import { BTN_COLOR_CSS, UI_FONT_CSS } from './ui';

// Regolamento: una finestra HTML sopra il gioco (scorre, quindi si legge bene anche sul telefono).
// Si apre dal tasto "COME SI GIOCA" e, la prima volta che si preme START su un dispositivo
// (o subito dopo una registrazione), da sola.

const SEEN_KEY = 'presepio_rules_seen_v1';
let isOpen = false;

export function rulesSeen(): boolean {
  try {
    return localStorage.getItem(SEEN_KEY) === '1';
  } catch {
    return true;   // senza memoria del browser non si puo' ricordare: meglio non riproporlo a ogni partita
  }
}

/** Dopo una registrazione: il regolamento va mostrato di nuovo al prossimo START. */
export function forgetRulesSeen(): void {
  try {
    localStorage.removeItem(SEEN_KEY);
  } catch {
    /* ignora */
  }
}

function markSeen(): void {
  try {
    localStorage.setItem(SEEN_KEY, '1');
  } catch {
    /* ignora */
  }
}

const star = (fill: string, line: string): string =>
  `<svg width="26" height="26" viewBox="-32 -32 64 64" style="vertical-align:-6px"><path d="M0,-26 L7.3,-10.1 24.7,-8 11.9,3.9 15.3,21 0,12.5 -15.3,21 -11.9,3.9 -24.7,-8 -7.3,-10.1 Z" fill="${fill}" stroke="${line}" stroke-width="7" stroke-linejoin="round" paint-order="stroke"/></svg>`;

function html(): string {
  const G = CONFIG.gift;
  const h = 'margin:20px 0 6px;font-weight:700;font-size:23px;color:#ffc94a;letter-spacing:0.5px;';
  const p = 'margin:0 0 6px;';
  const gifts = CONFIG.gifts
    .map(
      (g) =>
        `<div style="flex:1;text-align:center;background:rgba(255,255,255,0.06);border-radius:10px;padding:10px 4px;">
           <img src="${assetUrl(g.path)}" alt="" style="height:44px;max-width:70px;object-fit:contain;"><div style="font-weight:700;font-size:17px;margin-top:4px;">${g.name}</div>
         </div>`,
    )
    .join('');
  const [s1, s2, s3] = CONFIG.pickups;
  return `
    <div style="${h}margin-top:4px;">OBIETTIVO</div>
    <p style="${p}">Accompagna il tuo Re Magio fino al presepe. Raccogli più punti che puoi: con <b>${CONFIG.targetScore} punti</b> passa la stella cometa e, a fine partita, ricevi la cartolina del presepe da salvare e condividere.</p>

    <div style="${h}">COMANDI</div>
    <p style="${p}"><b>Telefono:</b> tocca lo schermo per saltare. <b>PC:</b> barra spaziatrice.<br>Tieni premuto per saltare più in alto.</p>

    <div style="${h}">VITE</div>
    <p style="${p}">Hai <b>${CONFIG.maxLives} vite</b>. Ne perdi una se tocchi un nemico, se cadi in acqua o se sbatti contro un gradino. Le piattaforme sospese non fanno male: ci puoi saltare sopra o passarci attraverso. Il gioco diventa via via più veloce e scende la notte.</p>

    <div style="${h}">STELLE</div>
    <p style="${p}">${star('#eef3ff', '#8c9ec4')} ${s1.points} punti &nbsp;&nbsp; ${star('#fff45c', '#f39800')} ${s2.points} punti &nbsp;&nbsp; ${star('#ffbe4d', '#de4f27')} ${s3.points} punti</p>

    <div style="${h}">I TRE DONI</div>
    <div style="display:flex;gap:10px;margin:8px 0 10px;">${gifts}</div>
    <p style="${p}">Oro, incenso e mirra compaiono <b>uno alla volta</b>, sempre più avanti nella partita: l'ultimo arriva solo quando il gioco è già molto difficile. Ogni dono raccolto accende una casella in alto. Attenzione: ogni dono compare <b>una volta sola</b>, se lo manchi è perso per quella partita.</p>
    <p style="${p}">Quando li hai <b>tutti e tre</b>: <b>+${G.bonusPoints} punti</b> e per <b>${G.boostSeconds} secondi</b> corri più veloce e sei <b>invincibile</b>.</p>

    <div style="${h}">CLASSIFICA E RE SEGRETO</div>
    <p style="${p}">Entra in classifica solo chi ha un account. Chi raggiunge l'obiettivo con il proprio account sblocca un <b>quarto Re segreto</b>.</p>`;
}

/** Apre il regolamento. onClose viene chiamata quando l'utente lo chiude. */
export function openRules(onClose?: () => void): void {
  if (isOpen) return;
  isOpen = true;
  markSeen();

  const overlay = document.createElement('div');
  overlay.style.cssText =
    'position:fixed;inset:0;z-index:1000;background:rgba(4,6,16,0.9);display:flex;align-items:center;justify-content:center;';
  overlay.innerHTML = `
    <div style="width:min(640px,94vw);max-height:92vh;display:flex;flex-direction:column;background:#10163a;border:1px solid rgba(255,255,255,0.16);border-radius:14px;color:#fff;font-family:${UI_FONT_CSS};-webkit-user-select:none;user-select:none;">
      <div style="display:flex;align-items:center;justify-content:space-between;padding:14px 20px 10px;border-bottom:1px solid rgba(255,255,255,0.12);">
        <div style="font-weight:700;font-size:30px;letter-spacing:0.5px;">COME SI GIOCA</div>
        <button data-close aria-label="Chiudi" style="width:40px;height:40px;border:none;border-radius:20px;background:rgba(255,255,255,0.14);color:#fff;font:400 22px Arial,sans-serif;cursor:pointer;">✕</button>
      </div>
      <div data-rules-body style="overflow-y:auto;padding:10px 20px 6px;font-weight:600;font-size:20px;line-height:1.3;color:#dfe4f5;-webkit-overflow-scrolling:touch;touch-action:pan-y;">${html()}</div>
      <div style="padding:10px 20px 14px;border-top:1px solid rgba(255,255,255,0.12);text-align:center;">
        <button data-close style="font:700 24px ${UI_FONT_CSS};padding:10px 44px;border:none;border-radius:8px;background:${BTN_COLOR_CSS};color:#fff;cursor:pointer;">HO CAPITO</button>
      </div>
    </div>`;

  const onKey = (e: KeyboardEvent): void => {
    if (e.key === 'Escape') close();
  };
  const close = (): void => {
    if (!isOpen) return;
    isOpen = false;
    overlay.remove();
    window.removeEventListener('keydown', onKey);
    onClose?.();
  };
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
}
