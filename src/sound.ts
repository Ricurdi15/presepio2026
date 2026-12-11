// Suoni del gioco: semplicissimi, generati al momento dal browser (nessun file da scaricare).
// Un tasto in basso a destra, accanto a quello dello schermo intero, li spegne e li riaccende.

const MUTE_KEY = 'presepio_mute_v1';
type AudioWindow = Window & { webkitAudioContext?: typeof AudioContext };

let ctx: AudioContext | null = null;
let muted = false;
try {
  muted = localStorage.getItem(MUTE_KEY) === '1';
} catch {
  /* senza memoria del browser: suoni accesi */
}

/** I browser fanno partire l'audio solo dopo un tocco o un tasto dell'utente: lo si prepara al primo. */
function unlock(): void {
  try {
    if (!ctx) {
      const AC = window.AudioContext ?? (window as AudioWindow).webkitAudioContext;
      if (!AC) return;
      ctx = new AC();
    }
    if (ctx.state === 'suspended') void ctx.resume().catch(() => undefined);
  } catch {
    ctx = null;
  }
}

/** Una nota: parte da una frequenza, scivola (se serve) verso un'altra e si spegne da sola. */
function tone(from: number, to: number, dur: number, vol: number, type: OscillatorType, delay = 0): void {
  if (muted || !ctx || ctx.state !== 'running') return;
  try {
    const t = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(from, t);
    if (to !== from) osc.frequency.exponentialRampToValueAtTime(to, t + dur);
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(vol, t + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(gain).connect(ctx.destination);
    osc.start(t);
    osc.stop(t + dur + 0.03);
  } catch {
    /* l'audio non e' essenziale */
  }
}

export const sfx = {
  /** Salto: un "bip" breve che sale. */
  jump(): void {
    tone(300, 560, 0.13, 0.07, 'sine');
  },
  /** Dono raccolto: due note chiare. */
  gift(): void {
    tone(880, 880, 0.16, 0.11, 'triangle');
    tone(1320, 1320, 0.3, 0.11, 'triangle', 0.1);
  },
  /** Stella presa (Corsa dei cammelli): un "tic" acuto e corto. */
  star(): void {
    tone(1500, 1900, 0.07, 0.06, 'sine');
  },
  /** Turbo: sale tanto piu' in alto quanto e' riuscito bene (power 0..1). */
  turbo(power: number): void {
    const top = 500 + 900 * Math.max(0, Math.min(1, power));
    tone(260, top, 0.22, 0.1, 'sawtooth');
  },
  /** Urto contro un nemico o un gradino: un colpo basso. */
  bump(): void {
    tone(180, 70, 0.18, 0.12, 'square');
  },
  /** Conto alla rovescia (go = l'ultimo, piu' acuto). */
  beep(go = false): void {
    tone(go ? 1040 : 520, go ? 1040 : 520, go ? 0.4 : 0.12, 0.1, 'triangle');
  },
  /** Tutti e tre i doni: piccola fanfara che sale. */
  allGifts(): void {
    [523, 659, 784, 1047].forEach((f, i) => tone(f, f, i === 3 ? 0.5 : 0.16, 0.12, 'triangle', 0.3 + i * 0.11));
  },
};

const ON =
  '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9.5v5h3.5L12 18.500v-13L7.500 9.500z" fill="currentColor"/><path d="M15.500 9a4.200 4.200 0 0 1 0 6M18 6.500a7.800 7.800 0 0 1 0 11"/></svg>';
const OFF =
  '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9.5v5h3.5L12 18.500v-13L7.500 9.500z" fill="currentColor"/><path d="M16 9.500l5 5M21 9.500l-5 5"/></svg>';

/** Prepara l'audio e aggiunge il tasto per spegnere/riaccendere i suoni. */
export function initSound(): void {
  for (const ev of ['pointerdown', 'touchend', 'keydown']) window.addEventListener(ev, unlock, { capture: true, passive: true });

  const btn = document.createElement('button');
  btn.type = 'button';
  btn.tabIndex = -1;   // non deve prendere il fuoco: SPAZIO serve per saltare
  btn.style.cssText =
    'position:fixed;right:calc(max(12px,env(safe-area-inset-right)) + 52px);bottom:max(12px,env(safe-area-inset-bottom));z-index:20;' +
    'width:44px;height:44px;padding:0;border:1px solid rgba(255,255,255,0.35);border-radius:10px;' +
    'background:rgba(20,23,31,0.6);color:#fff;cursor:pointer;display:flex;align-items:center;justify-content:center;' +
    '-webkit-tap-highlight-color:transparent;';
  const refresh = (): void => {
    btn.innerHTML = muted ? OFF : ON;
    const label = muted ? 'Accendi i suoni' : 'Spegni i suoni';
    btn.title = label;
    btn.setAttribute('aria-label', label);
  };
  btn.addEventListener('click', () => {
    btn.blur();
    muted = !muted;
    try {
      localStorage.setItem(MUTE_KEY, muted ? '1' : '0');
    } catch {
      /* ignora */
    }
    refresh();
    unlock();
    if (!muted) setTimeout(() => sfx.jump(), 60);   // fa sentire subito che sono accesi
  });
  // il tocco sul tasto non deve arrivare al gioco (farebbe saltare il personaggio)
  for (const ev of ['pointerdown', 'pointerup', 'touchstart', 'touchend', 'mousedown', 'mouseup']) {
    btn.addEventListener(ev, (e) => e.stopPropagation());
  }
  refresh();
  document.body.appendChild(btn);
}
