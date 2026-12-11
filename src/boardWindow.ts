import { getSession } from './session';
import { UI_FONT_CSS } from './ui';

export interface BoardRow {
  name: string;
  value: string;   // gia' pronto da mostrare (punti o tempo)
}

let closeCurrent: (() => void) | null = null;

/** true se la finestra della classifica completa e' aperta (i tasti sotto non devono rispondere). */
export const boardWindowOpen = (): boolean => closeCurrent !== null;

/** Chiude la finestra, se e' aperta (da chiamare quando si lascia la schermata). */
export function closeBoardWindow(): void {
  closeCurrent?.();
}

/**
 * Finestra a tutto schermo con una classifica completa che scorre. `load` scarica le righe; la riga del giocatore
 * che ha fatto l'accesso e' evidenziata in giallo.
 */
export function openBoardWindow(title: string, load: () => Promise<BoardRow[]>, emptyText: string): void {
  if (closeCurrent) return;
  const me = getSession()?.username.toLowerCase() ?? null;
  const overlay = document.createElement('div');
  overlay.style.cssText =
    'position:fixed;inset:0;z-index:1000;background:rgba(4,6,16,0.9);display:flex;align-items:center;justify-content:center;';
  overlay.innerHTML =
    `<div style="width:min(560px,92vw);max-height:88vh;display:flex;flex-direction:column;background:#10163a;border:1px solid rgba(255,255,255,0.16);border-radius:14px;color:#fff;font-family:${UI_FONT_CSS};">
       <div style="display:flex;align-items:center;justify-content:space-between;padding:16px 20px 12px;border-bottom:1px solid rgba(255,255,255,0.12);">
         <div data-title style="font-weight:700;font-size:30px;letter-spacing:0.5px;"></div>
         <button data-close aria-label="Chiudi" style="width:40px;height:40px;border:none;border-radius:20px;background:rgba(255,255,255,0.14);color:#fff;font:400 22px Arial,sans-serif;cursor:pointer;">✕</button>
       </div>
       <div data-list style="overflow-y:auto;padding:8px 20px 16px;font-weight:600;font-size:24px;-webkit-overflow-scrolling:touch;"></div>
     </div>`;
  (overlay.querySelector('[data-title]') as HTMLElement).textContent = title;
  const list = overlay.querySelector('[data-list]') as HTMLElement;

  const onKey = (e: KeyboardEvent): void => {
    if (e.key === 'Escape') close();
  };
  let open = true;
  const close = (): void => {
    open = false;
    overlay.remove();
    window.removeEventListener('keydown', onKey);
    closeCurrent = null;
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
  closeCurrent = close;

  const message = (text: string): void => {
    list.innerHTML = '';
    const d = document.createElement('div');
    d.style.cssText = 'padding:24px 0;text-align:center;color:#9aa5c4;';
    d.textContent = text;
    list.appendChild(d);
  };
  message('Caricamento...');
  load().then(
    (rows) => {
      if (!open) return;
      if (rows.length === 0) return message(emptyText);
      list.innerHTML = '';
      rows.forEach((r, i) => {
        const mine = me !== null && r.name.toLowerCase() === me;
        const row = document.createElement('div');
        row.style.cssText =
          `display:flex;gap:12px;padding:7px 0;border-bottom:1px solid rgba(255,255,255,0.07);color:${mine ? '#ffd54a' : '#fff'};`;
        // textContent e non HTML: i nomi li scelgono gli utenti
        const cell = (text: string, css: string): void => {
          const s = document.createElement('span');
          s.style.cssText = css;
          s.textContent = text;
          row.appendChild(s);
        };
        cell(`${i + 1}.`, `width:44px;color:${mine ? '#ffd54a' : '#9aa5c4'};`);
        cell(r.name, 'flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;');
        cell(r.value, 'font-variant-numeric:tabular-nums;');
        list.appendChild(row);
        if (mine) requestAnimationFrame(() => row.scrollIntoView({ block: 'center' }));
      });
    },
    () => {
      if (open) message('Classifica non disponibile');
    },
  );
}
