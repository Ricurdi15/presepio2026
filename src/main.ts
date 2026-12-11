import '@fontsource/barlow-condensed/latin-600.css';
import '@fontsource/barlow-condensed/latin-700.css';
import Phaser from 'phaser';
import { CONFIG, SNAP_PIXELS } from './config';
import { BootScene } from './scenes/BootScene';
import { NameScene } from './scenes/NameScene';
import { SelectScene } from './scenes/SelectScene';
import { GameScene } from './scenes/GameScene';
import { GameOverScene } from './scenes/GameOverScene';
import { ModeScene } from './scenes/ModeScene';
import { RaceScene } from './scenes/RaceScene';
import { RaceOverScene } from './scenes/RaceOverScene';
import { DuelScene } from './scenes/DuelScene';
import { addFullscreenButton } from './fullscreen';
import { initSound } from './sound';
import { addFpsMeter } from './fpsMeter';

// Solo in sviluppo: con ?maxfps=60 nell'indirizzo il gioco non supera quel numero di fotogrammi al secondo
// (per provare come si vede su uno schermo piu' lento del proprio). Si puo' unire a ?fps per vedere il contatore.
const maxFps = import.meta.env.DEV ? Math.max(0, Number(new URLSearchParams(location.search).get('maxfps')) || 0) : 0;

const game = new Phaser.Game({
  type: Phaser.AUTO,
  parent: 'game',
  width: CONFIG.width,
  height: CONFIG.height,
  backgroundColor: '#87CEEB',
  scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH },
  fps: maxFps > 0 ? { limit: maxFps } : undefined,
  roundPixels: SNAP_PIXELS,         // le immagini si disegnano a pixel interi (vedi SNAP_PIXELS in config)
  dom: { createContainer: true },   // serve per l'input HTML del nome
  input: { activePointers: 3 },     // multi-touch (swipe + salto insieme)
  scene: [BootScene, NameScene, ModeScene, SelectScene, GameScene, GameOverScene, RaceScene, RaceOverScene, DuelScene],
});

addFullscreenButton();
initSound();
addFpsMeter(game, maxFps);
