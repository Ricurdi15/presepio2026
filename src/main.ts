import '@fontsource/barlow-condensed/latin-600.css';
import '@fontsource/barlow-condensed/latin-700.css';
import Phaser from 'phaser';
import { CONFIG } from './config';
import { BootScene } from './scenes/BootScene';
import { NameScene } from './scenes/NameScene';
import { SelectScene } from './scenes/SelectScene';
import { GameScene } from './scenes/GameScene';
import { GameOverScene } from './scenes/GameOverScene';
import { addFullscreenButton } from './fullscreen';
import { initSound } from './sound';
import { addFpsMeter } from './fpsMeter';

new Phaser.Game({
  type: Phaser.AUTO,
  parent: 'game',
  width: CONFIG.width,
  height: CONFIG.height,
  backgroundColor: '#87CEEB',
  scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH },
  dom: { createContainer: true },   // serve per l'input HTML del nome
  input: { activePointers: 3 },     // multi-touch (swipe + salto insieme)
  scene: [BootScene, NameScene, SelectScene, GameScene, GameOverScene],
});

addFullscreenButton();
initSound();
addFpsMeter();
