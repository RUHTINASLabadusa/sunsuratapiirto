import { useEffect } from 'react';
import type { Action, AppState } from '../state/store';

/** Lyhyt ilmoitus ruudun alareunassa (tallennettu, avattu, virhe). */
export function Notice({ state, dispatch }: { state: AppState; dispatch: (a: Action) => void }) {
  const n = state.notice;
  useEffect(() => {
    if (!n) return;
    const t = window.setTimeout(() => dispatch({ type: 'clearNotice', id: n.id }), n.error ? 6000 : 2500);
    return () => window.clearTimeout(t);
  }, [n, dispatch]);
  if (!n) return null;
  return (
    <div className={`notice ${n.error ? 'is-error' : ''}`} role="status" data-testid="notice">
      {n.text}
    </div>
  );
}
