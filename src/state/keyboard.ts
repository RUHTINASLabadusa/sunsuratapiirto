import type { Action } from './store';
import { toolForKey } from './tools';

export interface KeyInput {
  key: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
  shiftKey?: boolean;
  altKey?: boolean;
}

/**
 * Muuntaa näppäinpainalluksen sovelluksen toiminnoksi.
 * Palauttaa null, jos näppäimellä ei ole (vielä) toimintoa.
 */
export function actionForKey(e: KeyInput): Action | null {
  const ctrl = e.ctrlKey || e.metaKey;
  if (ctrl && !e.altKey && e.key.toLowerCase() === 'i') return { type: 'openImport' };
  if (ctrl && !e.altKey && e.key.toLowerCase() === 'z') return { type: e.shiftKey ? 'redo' : 'undo' };
  if (ctrl && !e.altKey && e.key.toLowerCase() === 'y') return { type: 'redo' };
  if (ctrl && !e.altKey && e.key.toLowerCase() === 'e') return { type: 'openExport' };
  if (ctrl || e.altKey) return null; // Muut Ctrl- ja Alt-yhdistelmät tulevat myöhemmissä vaiheissa.

  if (e.key === 'Tab') return { type: 'toggleMode' };
  if (e.key === 'Escape') return { type: 'closeOverlays' };
  if (e.key === '?') return { type: 'toggleShortcuts' };
  if (e.key === '0') return { type: 'fit' };
  if (e.key === '+') return { type: 'zoomIn' };
  if (e.key === '-') return { type: 'zoomOut' };

  const k = e.key.toUpperCase();
  if (k === 'Q') return { type: 'rotateBy', degrees: e.shiftKey ? -45 : -5 };
  if (k === 'E') return { type: 'rotateBy', degrees: e.shiftKey ? 45 : 5 };
  if (k === 'N' && e.shiftKey) return { type: 'northUp' };
  if (k === 'A') return { type: 'toggleAnimation' };
  if (k === 'F' && !e.shiftKey) return { type: 'togglePresentation' };

  if (e.shiftKey) return null;
  const hit = toolForKey(e.key);
  if (hit) return { type: 'setTool', tool: hit.tool, mode: hit.mode };
  return null;
}

/** Ei reagoida pikanäppäimiin, kun käyttäjä kirjoittaa kenttään. */
export function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName;
  if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (tag === 'INPUT') {
    const type = (target as HTMLInputElement).type;
    return !['range', 'checkbox', 'radio', 'button'].includes(type);
  }
  return false;
}
