import { BTN_COLOR_CSS, UI_FONT_CSS } from './ui';
import { RACE } from './race/track';

// Regolamento della Corsa dei cammelli: finestra HTML sopra il gioco, come quella del Classic.
// Si apre dal tasto "COME SI GIOCA" nella scelta del gioco e, la prima volta che si sceglie la corsa, da sola.

const SEEN_KEY = 'presepio_race_rules_seen_v1';
let isOpen = false;

export function raceRulesSeen(): boolean {
  try {
    return localStorage.getItem(SEEN_KEY) === '1';
  } catch {
    return true;   // senza memoria del browser non si puo' ricordare: meglio non riproporlo ogni volta
  }
}

const star = `<svg width="26" height="26" viewBox="-32 -32 64 64" style="vertical-align:-6px"><path d="M0,-26 L7.3,-10.1 24.7,-8 11.9,3.9 15.3,21 0,12.5 -15.3,21 -11.9,3.9 -24.7,-8 -7.3,-10.1 Z" fill="#fff45c" stroke="#f39800" stroke-width="7" stroke-linejoin="round" paint-order="stroke"/></svg>`;

function html(): string {
  const h = 'margin:20px 0 6px;font-weight:700;font-size:23px;color:#ffc94a;letter-spacing:0.5px;';
  const p = 'margin:0 0 6px;';
  const key = 'display:inline-block;padding:0 8px;border:1px solid rgba(255,255,255,0.5);border-radius:6px;font-weight:700;';
  const w = String(RACE.window).replace('.', ',');
  // la barra del turbo, disegnata: vuota, poi piena al passaggio sulla stella, poi di nuovo vuota
  const bar = (fill: number, color: string, label: string): string =>
    `<div style="flex:1;text-align:center;">
       <div style="height:16px;border-radius:4px;background:#2e3560;overflow:hidden;"><div style="width:${fill}%;height:100%;background:${color};"></div></div>
       <div style="font-size:16px;margin-top:4px;color:#c9d0e6;">${label}</div>
     </div>`;
  return `
    <div style="${h}margin-top:4px;">OBIETTIVO</div>
    <p style="${p}">Una gara contro il tempo su un percorso <b>uguale per tutti</b>, dalla partenza al traguardo. Vince il <b>tempo più basso</b>: conta ogni millesimo.</p>

    <div style="${h}">COMANDI</div>
    <p style="${p}"><b>Telefono:</b> tocca la metà <b>destra</b> dello schermo per <b>saltare</b> (tieni premuto per saltare più in alto), la metà <b>sinistra</b> per il <b>turbo</b>.</p>
    <p style="${p}"><b>PC:</b> <span style="${key}">barra spaziatrice</span> per saltare, <span style="${key}">freccia su</span> o <span style="${key}">CTRL</span> per il turbo.</p>

    <div style="${h}">LE STELLE E IL TURBO</div>
    <p style="${p}">${star} Quando ti avvicini a una stella la <b>barra del turbo</b> in basso si riempie; è <b>piena</b> nell'istante in cui la raggiungi, poi si svuota.</p>
    <div style="display:flex;gap:10px;margin:10px 0;">
      ${bar(35, '#ffa13a', 'in arrivo')}${bar(100, '#8cff9a', 'sulla stella')}${bar(35, '#ffa13a', 'appena passata')}
    </div>
    <p style="${p}">Premi il <b>turbo</b> quando la barra è più piena possibile: <b>più è piena, più forte è la spinta</b>. Hai <b>un solo tentativo</b> per stella, da circa ${w} secondi prima a ${w} secondi dopo.</p>
    <p style="${p}">Attenzione: il turbo parte <b>solo se la stella la prendi davvero</b>. Quelle in aria vanno prese saltando; se premi il turbo ma la manchi, niente spinta.</p>
    <p style="${p}">Ogni stella toccata dà comunque un piccolo scatto.</p>

    <div style="${h}">LA PARTENZA</div>
    <p style="${p}">Premi il turbo <b>subito dopo il VIA</b> per partire con uno scatto: più sei a tempo, più è forte. Alla partenza la barra del turbo <b>non si vede</b>: conta solo il tuo tempismo sul VIA. Se lo premi <b>prima</b> del VIA è partenza falsa e lo scatto lo perdi.</p>

    <div style="${h}">LA SERIE</div>
    <p style="${p}">Più turbo riusciti di fila (barra oltre il ${Math.round(RACE.goodFill * 100)}%) rendono i successivi <b>più potenti</b>, fino a ${RACE.streakMax}. Un turbo debole, una stella mancata o un urto azzerano la serie.</p>

    <div style="${h}">OSTACOLI</div>
    <p style="${p}">Qui non ci sono vite: nemici, gradini e buche <b>ti rallentano</b> e ti fanno perdere tempo. Le piattaforme sospese non fanno male.</p>
    <p style="${p}">Il cammello accelera <b>solo con le zampe a terra</b>: in aria non guadagni velocità, quindi salta solo quando serve e non più alto del necessario.</p>

    <div style="${h}">CLASSIFICA</div>
    <p style="${p}">In classifica entra il tuo <b>tempo migliore</b>, e solo se hai un account. Da ospite puoi correre, ma il tempo non viene classificato.</p>

    <div style="${h}">SFIDA ONLINE</div>
    <p style="${p}">Dopo aver scelto il Re puoi premere <b>SFIDA ONLINE</b>: sfidi un amico scrivendo il suo nome utente (deve essere anche lui nella sala sfide), ne scegli uno tra i presenti oppure ti fai abbinare a caso. Serve un account.</p>
    <p style="${p}">Si parte insieme e vedi l'avversario in pista, in trasparenza: non ci si può toccare, <b>vince il tempo più basso</b>. Il gioco tiene il conto delle sfide vinte tra voi due, e il tuo tempo vale anche per la classifica.</p>`;
}

/** Apre il regolamento della corsa. onClose viene chiamata quando l'utente lo chiude. */
export function openRaceRules(onClose?: () => void): void {
  if (isOpen) return;
  isOpen = true;
  try {
    localStorage.setItem(SEEN_KEY, '1');
  } catch {
    /* ignora */
  }

  const overlay = document.createElement('div');
  overlay.style.cssText =
    'position:fixed;inset:0;z-index:1000;background:rgba(4,6,16,0.9);display:flex;align-items:center;justify-content:center;';
  overlay.innerHTML = `
    <div style="width:min(640px,94vw);max-height:92vh;display:flex;flex-direction:column;background:#10163a;border:1px solid rgba(255,255,255,0.16);border-radius:14px;color:#fff;font-family:${UI_FONT_CSS};-webkit-user-select:none;user-select:none;">
      <div style="display:flex;align-items:center;justify-content:space-between;padding:14px 20px 10px;border-bottom:1px solid rgba(255,255,255,0.12);">
        <div style="font-weight:700;font-size:30px;letter-spacing:0.5px;">CORSA DEI CAMMELLI</div>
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
