// Contatore dei fotogrammi al secondo, per capire come gira il gioco su un dispositivo.
// Compare solo aggiungendo ?fps all'indirizzo (anche nella versione online); altrimenti non fa nulla.
// Mostra: fotogrammi nell'ultimo secondo, il minimo degli ultimi 10 secondi e il fotogramma piu' lento
// dell'ultimo secondo (in millisecondi: a 60 al secondo un fotogramma regolare dura circa 17 ms).

import type Phaser from 'phaser';

/** game e limit servono solo a mostrare, quando c'e' un limite attivo, quanti fotogrammi disegna davvero il gioco. */
export function addFpsMeter(game?: Phaser.Game, limit = 0): void {
  if (!new URLSearchParams(location.search).has('fps')) return;

  const box = document.createElement('div');
  box.style.cssText =
    'position:fixed;left:max(10px,env(safe-area-inset-left));bottom:max(10px,env(safe-area-inset-bottom));z-index:30;' +
    'padding:5px 10px;border-radius:8px;background:rgba(0,0,0,0.72);color:#fff;font:700 15px/1.25 monospace;' +
    'pointer-events:none;white-space:pre;';
  box.textContent = 'FPS ...';
  document.body.appendChild(box);

  let last = performance.now();
  let windowStart = last;
  let frames = 0;
  let worst = 0;                 // fotogramma piu' lento del secondo in corso (ms)
  const history: number[] = [];  // fotogrammi al secondo degli ultimi 10 secondi
  let drawn = 0;                 // fotogrammi disegnati dal gioco nel secondo in corso
  if (limit > 0) game?.events.on('postrender', () => drawn++);

  const tick = (now: number): void => {
    const dt = now - last;
    last = now;
    frames++;
    if (dt > worst) worst = dt;
    if (now - windowStart >= 1000) {
      const fps = Math.round((frames * 1000) / (now - windowStart));
      history.push(fps);
      if (history.length > 10) history.shift();
      const gameFps = Math.round((drawn * 1000) / (now - windowStart));
      box.textContent = `FPS ${fps}   minimo ${Math.min(...history)}\npiu' lento ${Math.round(worst)} ms` + (limit > 0 ? `
gioco ${gameFps} (limite ${limit})` : '');
      drawn = 0;
      box.style.color = fps >= 55 ? '#8cff9a' : fps >= 40 ? '#ffd54a' : '#ff8a8a';
      frames = 0;
      worst = 0;
      windowStart = now;
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}
