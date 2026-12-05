import { CHARACTERS, CONFIG } from './config';
import type { CharacterDef } from './config';
import { getSession } from './session';

// Personaggi giocabili: nomi delle texture, sblocco del personaggio segreto, ultima scelta fatta.

const KEY = 'presepio_character_v1';

export const runKey = (id: string): string => `king_${id}_run`;
export const deadKey = (id: string): string => `king_${id}_dead`;

/**
 * I personaggi normali sono sempre disponibili. Quello segreto si sblocca quando il record personale
 * (salvato sul server, quindi serve un account) ha raggiunto almeno una volta il punteggio obiettivo.
 */
export function isUnlocked(c: CharacterDef): boolean {
  if (!c.secret) return true;
  const s = getSession();
  return s !== null && s.best >= CONFIG.targetScore;
}

/** Il personaggio con quell'id, se esiste ed e' sbloccato; altrimenti il primo. */
export function getCharacter(id?: string | null): CharacterDef {
  const c = CHARACTERS.find((x) => x.id === id);
  return c && isUnlocked(c) ? c : CHARACTERS[0];
}

/** L'ultimo personaggio scelto su questo dispositivo. */
export function loadSelected(): CharacterDef {
  let id: string | null = null;
  try {
    id = localStorage.getItem(KEY);
  } catch {
    /* storage non disponibile */
  }
  return getCharacter(id);
}

export function saveSelected(id: string): void {
  try {
    localStorage.setItem(KEY, id);
  } catch {
    /* ignora */
  }
}
