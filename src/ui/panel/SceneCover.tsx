import { useContext, useEffect } from 'react';
import { hasModifier, isFreeSpace, ShortcutContext } from '../keys.ts';
import { useSettled } from '../settled.ts';

/** ms in which a scene is not skipped: the second click of a double click was meant for the button that ended the turn. */
const SKIP_GRACE = 300;

/** Lies over everything while a battle is watched before its news. Nothing gets through; Space, Escape, the key of the time and a click skip the battle. */
export function SceneCover({ onSkip }: { onSkip: () => void }) {
  const isReady = useSettled(null, SKIP_GRACE);
  const pauseKey = useContext(ShortcutContext).pause;
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      // Cmd or Ctrl belongs to the system.
      if (hasModifier(event) || event.key === 'Meta' || event.key === 'Control') return;
      event.stopImmediatePropagation();
      event.preventDefault();
      if (!isReady || event.repeat) return;
      if (isFreeSpace(event) || event.key === 'Escape' || event.code === pauseKey) onSkip();
    };
    addEventListener('keydown', onKeyDown, { capture: true });
    return () => removeEventListener('keydown', onKeyDown, { capture: true });
  }, [isReady, onSkip, pauseKey]);
  return <div className="watching" onClick={() => isReady && onSkip()} />;
}
