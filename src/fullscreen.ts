// Tasto "schermo intero" in basso a destra, sempre visibile in tutte le schermate.
// E' un normale tasto HTML sopra il gioco: va a tutto schermo l'intera pagina, quindi restano visibili
// anche il modulo di accesso, la cartolina ingrandita e la classifica completa.
// Dove il browser non lo permette (Safari su iPhone) il tasto non compare.

type FsDocument = Document & { webkitFullscreenElement?: Element | null; webkitExitFullscreen?: () => void };
type FsElement = HTMLElement & { webkitRequestFullscreen?: () => void };

const ENTER =
  '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>';
const EXIT =
  '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/></svg>';

export function addFullscreenButton(): void {
  const doc = document as FsDocument;
  const root = document.documentElement as FsElement;
  const request = root.requestFullscreen ?? root.webkitRequestFullscreen;
  if (!request) return;

  const isOn = (): boolean => Boolean(doc.fullscreenElement ?? doc.webkitFullscreenElement);

  const btn = document.createElement('button');
  btn.type = 'button';
  btn.tabIndex = -1;   // non deve prendere il fuoco: SPAZIO serve per saltare, non per premere il tasto
  btn.style.cssText =
    'position:fixed;right:max(12px,env(safe-area-inset-right));bottom:max(12px,env(safe-area-inset-bottom));z-index:20;' +
    'width:44px;height:44px;padding:0;border:1px solid rgba(255,255,255,0.35);border-radius:10px;' +
    'background:rgba(20,23,31,0.6);color:#fff;cursor:pointer;display:flex;align-items:center;justify-content:center;' +
    '-webkit-tap-highlight-color:transparent;';

  const refresh = (): void => {
    const on = isOn();
    btn.innerHTML = on ? EXIT : ENTER;
    const label = on ? 'Esci da schermo intero' : 'Schermo intero';
    btn.title = label;
    btn.setAttribute('aria-label', label);
  };

  btn.addEventListener('click', () => {
    btn.blur();
    try {
      if (isOn()) void (doc.exitFullscreen ?? doc.webkitExitFullscreen)?.call(doc);
      else void Promise.resolve(request.call(root)).catch(() => undefined);
    } catch {
      /* il browser ha rifiutato: si resta come prima */
    }
  });
  // il tocco sul tasto non deve arrivare al gioco (farebbe saltare il personaggio)
  for (const ev of ['pointerdown', 'pointerup', 'touchstart', 'touchend', 'mousedown', 'mouseup']) {
    btn.addEventListener(ev, (e) => e.stopPropagation());
  }
  document.addEventListener('fullscreenchange', refresh);
  document.addEventListener('webkitfullscreenchange', refresh);

  refresh();
  document.body.appendChild(btn);
}
