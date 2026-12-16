import { useEffect, useRef } from 'react';
import type { EditorController } from '../../core/store/editorStore';
import { onboardingStore, openProductGuide, useOnboardingState } from '../../core/store/onboardingStore';

const idleDelay = 120_000;

// The editor is keyed by map ID. Respect dismissal for the rest of this visit.
export function useIdleGuide(editor: EditorController, revision: number, blocked: boolean) {
  const { activeTrackId } = useOnboardingState();
  const shown = useRef(false);
  useEffect(() => {
    if (activeTrackId && onboardingStore.state.activeTrackId) shown.current = true;
    if (blocked || shown.current) return;

    let timer: number | undefined;
    function restart() {
      window.clearTimeout(timer);
      if (document.hidden) return;
      timer = window.setTimeout(() => {
        if (document.hidden || onboardingStore.state.activeTrackId) return;
        if (document.querySelector('[role="dialog"][aria-modal="true"]')) {
          restart();
          return;
        }
        openProductGuide(editor.store.state.doc);
      }, idleDelay);
    }
    restart();
    document.addEventListener('visibilitychange', restart);
    // Inline edits may not update the document revision until Enter.
    document.addEventListener('input', restart, true);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', restart);
      document.removeEventListener('input', restart, true);
    };
  }, [editor, revision, blocked, activeTrackId]);
}
