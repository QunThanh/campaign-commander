import { useEffect } from 'react';

const fieldOf = ({ target }: KeyboardEvent): string | null => (target instanceof HTMLInputElement ? target.type : null);
const hasModifier = ({ metaKey, ctrlKey, altKey }: KeyboardEvent): boolean => metaKey || ctrlKey || altKey;

/** Whether a key belongs to a field that is typed in while it has the focus, or to a shortcut of the system. */
export const isTaken = (event: KeyboardEvent): boolean => hasModifier(event) || ![null, 'checkbox'].includes(fieldOf(event));

/** Space ends the turn, unless a field that has the focus needs it. */
export const isFreeSpace = (event: KeyboardEvent): boolean => event.key === ' ' && !hasModifier(event) && [null, 'range'].includes(fieldOf(event));

interface OwnKeys {
  /** Until then every key is swallowed. */
  isReady: boolean;
  /** Null leaves Space to the button that has the focus. */
  onSpace: (() => void) | null;
  onEscape: () => void;
}

/** While something covers the game, no key reaches what lies behind it. */
export function useOwnKeys({ isReady, onSpace, onEscape }: OwnKeys): void {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      event.stopImmediatePropagation();
      if (!isReady && !hasModifier(event)) return event.preventDefault();
      const action = isFreeSpace(event) ? onSpace : event.key === 'Escape' ? onEscape : null;
      if (!action) return;
      event.preventDefault();
      if (!event.repeat) action();
    };
    addEventListener('keydown', onKeyDown, { capture: true });
    return () => removeEventListener('keydown', onKeyDown, { capture: true });
  }, [isReady, onEscape, onSpace]);
}

/** Runs an action when a key is pressed, found by its place on the keyboard so that Caps Lock and Vietnamese typing do not matter. */
export function useKey(code: string, action: (() => void) | null): void {
  useEffect(() => {
    if (!action) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.code !== code || event.repeat || isTaken(event)) return;
      event.preventDefault();
      action();
    };
    addEventListener('keydown', onKeyDown);
    return () => removeEventListener('keydown', onKeyDown);
  });
}
