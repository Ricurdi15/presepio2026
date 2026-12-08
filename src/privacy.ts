import { UI_FONT_CSS } from './ui';

// Informativa sulla privacy: finestra HTML sopra il gioco (scorre), aperta dal modulo di registrazione.

let isOpen = false;

function html(): string {
  const h = 'margin:16px 0 4px;font-weight:700;font-size:21px;color:#ffc94a;letter-spacing:0.5px;';
  const p = 'margin:0 0 6px;';
  return `
    <p style="${p}">Questa pagina spiega quali dati raccoglie il gioco <b>Presepio 2026</b> e che uso ne viene fatto (art. 13 del Regolamento UE 2016/679, "GDPR").</p>

    <div style="${h}">CHI TRATTA I DATI</div>
    <p style="${p}">Il titolare del trattamento è <b>Riccardo Tiberia</b>, autore del gioco. Per qualsiasi richiesta sui tuoi dati puoi scrivergli a <a href="mailto:tiberia.riccardo@gmail.com" style="color:#ffd54a;font-weight:700;">tiberia.riccardo@gmail.com</a>.</p>

    <div style="${h}">QUALI DATI</div>
    <p style="${p}"><b>Se ti registri:</b> nome utente, indirizzo email, password (conservata solo in forma cifrata, non leggibile da nessuno), il tuo punteggio migliore e l'elenco delle partite giocate con punteggio, durata e data.</p>
    <p style="${p}"><b>Se giochi da ospite:</b> il nome che scrivi (se lo scrivi), punteggio, durata e data delle partite.</p>
    <p style="${p}"><b>Per tutti:</b> a ogni tentativo di accesso o registrazione viene annotato per un'ora l'indirizzo di rete (IP), solo per bloccare i tentativi a raffica; poi viene cancellato da solo.</p>

    <div style="${h}">A COSA SERVONO</div>
    <p style="${p}">A creare il tuo account, farti accedere, salvare i punteggi e mostrare la classifica, e a proteggere il gioco dagli abusi. L'email serve a rendere unico l'account: <b>non viene usata per pubblicità o newsletter e non viene ceduta a nessuno</b>.</p>
    <p style="${p}">Il trattamento si basa sulla tua richiesta di usare il servizio (registrazione e classifica). Registrarsi è facoltativo: puoi giocare da ospite.</p>

    <div style="${h}">COSA VEDONO GLI ALTRI</div>
    <p style="${p}">In classifica sono pubblici solo il <b>nome utente</b> e il <b>punteggio migliore</b>. Email e password non sono mai visibili. Scegli un nome utente che non riveli chi sei, se non vuoi farlo sapere.</p>

    <div style="${h}">DOVE E PER QUANTO</div>
    <p style="${p}">I dati sono conservati presso i fornitori tecnici del gioco: Vercel (sito) e MongoDB Atlas (archivio dei dati), che possono trattarli anche fuori dall'Unione Europea con le garanzie previste dalla legge. Restano conservati finché esiste il tuo account; puoi chiederne la cancellazione in qualsiasi momento.</p>

    <div style="${h}">SUL TUO DISPOSITIVO</div>
    <p style="${p}">Il gioco non usa cookie di profilazione né strumenti pubblicitari. Nel browser vengono salvati solo i dati necessari a funzionare: l'accesso effettuato, il personaggio scelto, la scelta sui suoni e l'aver già letto il regolamento.</p>

    <div style="${h}">I TUOI DIRITTI</div>
    <p style="${p}">Puoi chiedere di sapere quali dati ti riguardano, di correggerli, di cancellarli o di limitarne l'uso, scrivendo al titolare. Se ritieni che i tuoi dati siano trattati in modo scorretto puoi rivolgerti al Garante per la protezione dei dati personali (garanteprivacy.it).</p>`;
}

export function openPrivacy(): void {
  if (isOpen) return;
  isOpen = true;
  const overlay = document.createElement('div');
  overlay.style.cssText =
    'position:fixed;inset:0;z-index:1000;background:rgba(4,6,16,0.9);display:flex;align-items:center;justify-content:center;';
  overlay.innerHTML = `
    <div style="width:min(640px,94vw);max-height:92vh;display:flex;flex-direction:column;background:#10163a;border:1px solid rgba(255,255,255,0.16);border-radius:14px;color:#fff;font-family:${UI_FONT_CSS};-webkit-user-select:none;user-select:none;">
      <div style="display:flex;align-items:center;justify-content:space-between;padding:14px 20px 10px;border-bottom:1px solid rgba(255,255,255,0.12);">
        <div style="font-weight:700;font-size:30px;letter-spacing:0.5px;">INFORMATIVA PRIVACY</div>
        <button data-close aria-label="Chiudi" style="width:40px;height:40px;border:none;border-radius:20px;background:rgba(255,255,255,0.14);color:#fff;font:400 22px Arial,sans-serif;cursor:pointer;">✕</button>
      </div>
      <div style="overflow-y:auto;padding:10px 20px 14px;font-weight:600;font-size:19px;line-height:1.3;color:#dfe4f5;-webkit-overflow-scrolling:touch;touch-action:pan-y;">${html()}</div>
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
