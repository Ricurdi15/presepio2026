import { UI_FONT_CSS } from './ui';

// "Seguici su Instagram": finestra HTML sopra il gioco con i due profili (si aprono in una nuova scheda).

export const INSTAGRAM_TAG = 'ric_tib';   // profilo da taggare quando si condivide la cartolina
const PROFILES = [
  { who: 'Riccardo Tiberia', role: 'Sviluppo', user: 'ric_tib' },
  { who: 'Tiziano Tiberia', role: 'Disegni', user: 'tizianotiberia' },
];

const ICON =
  '<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.300" cy="6.700" r="0.6" fill="currentColor"/></svg>';

let isOpen = false;

export function openInstagram(): void {
  if (isOpen) return;
  isOpen = true;
  const links = PROFILES.map(
    (p) =>
      `<a href="https://www.instagram.com/${p.user}/" target="_blank" rel="noopener noreferrer" style="display:flex;align-items:center;gap:14px;padding:14px 18px;border-radius:12px;text-decoration:none;color:#fff;background:linear-gradient(90deg,#b5179e,#e1306c 55%,#f77737);">
         ${ICON}
         <span style="flex:1;text-align:left;line-height:1.1;">
           <span style="display:block;font-weight:700;font-size:26px;">@${p.user}</span>
           <span style="display:block;font-weight:600;font-size:18px;opacity:0.9;">${p.who} · ${p.role}</span>
         </span>
         <span style="font-weight:700;font-size:22px;">SEGUI</span>
       </a>`,
  ).join('');

  const overlay = document.createElement('div');
  overlay.style.cssText =
    'position:fixed;inset:0;z-index:1000;background:rgba(4,6,16,0.9);display:flex;align-items:center;justify-content:center;';
  overlay.innerHTML = `
    <div style="width:min(520px,94vw);max-height:92vh;overflow-y:auto;background:#10163a;border:1px solid rgba(255,255,255,0.16);border-radius:14px;color:#fff;font-family:${UI_FONT_CSS};-webkit-user-select:none;user-select:none;">
      <div style="display:flex;align-items:center;justify-content:space-between;padding:14px 20px 10px;border-bottom:1px solid rgba(255,255,255,0.12);">
        <div style="font-weight:700;font-size:30px;letter-spacing:0.5px;">SEGUICI SU INSTAGRAM</div>
        <button data-close aria-label="Chiudi" style="width:40px;height:40px;border:none;border-radius:20px;background:rgba(255,255,255,0.14);color:#fff;font:400 22px Arial,sans-serif;cursor:pointer;">✕</button>
      </div>
      <div style="display:flex;flex-direction:column;gap:12px;padding:16px 20px 8px;">${links}</div>
      <div style="padding:6px 20px 16px;text-align:center;font-weight:600;font-size:19px;line-height:1.25;color:#dfe4f5;">
        Hai vinto la cartolina? Condividila e tagga <b style="color:#ffd54a;">@${INSTAGRAM_TAG}</b>!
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
