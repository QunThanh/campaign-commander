import { useEffect } from 'react';

const fieldOf = ({ target }: KeyboardEvent): string | null => (target instanceof HTMLInputElement ? target.type : null);
const hasModifier = ({ metaKey, ctrlKey, altKey }: KeyboardEvent): boolean => metaKey || ctrlKey || altKey;

/** Whether a key belongs to a field that is typed in while it has the focus, or to a shortcut of the system. */
export const isTaken = (event: KeyboardEvent): boolean => hasModifier(event) || ![null, 'checkbox'].includes(fieldOf(event));

/** Space ends the turn, unless a field that has the focus needs it. */
export const isFreeSpace = (event: KeyboardEvent): boolean => event.key === ' ' && !hasModifier(event) && [null, 'range'].includes(fieldOf(event));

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
