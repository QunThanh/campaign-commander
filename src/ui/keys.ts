import { createContext, useContext, useEffect, useState } from 'react';
import { DEFAULT_KEYS, type ShortcutId, type Shortcuts } from './shortcuts.ts';
import { keyWords } from './words.ts';

const fieldOf = ({ target }: KeyboardEvent): string | null => (target instanceof HTMLInputElement ? target.type : null);
export const hasModifier = ({ metaKey, ctrlKey, altKey }: KeyboardEvent): boolean => metaKey || ctrlKey || altKey;

/** Whether a key belongs to a field that is typed in while it has the focus, or to a shortcut of the system. */
export const isTaken = (event: KeyboardEvent): boolean => hasModifier(event) || ![null, 'checkbox'].includes(fieldOf(event));

/** Whether Space is free for a shortcut, or needed by a field that has the focus. */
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

/** The keys the player has chosen. */
export const ShortcutContext = createContext<Shortcuts>(DEFAULT_KEYS);
/** False while the player is asked something: no shortcut may act behind the question. */
export const ShortcutGate = createContext(true);

const SPACE = 'Space';
/** Keys that do the same as another. */
const TWINS: Record<string, string> = { NumpadAdd: 'Equal', NumpadSubtract: 'Minus' };
export const codeOf = ({ code }: KeyboardEvent): string => TWINS[code] ?? code;
/** Shortcuts that go on while their key is held. */
const REPEATING: ReadonlySet<ShortcutId> = new Set(['zoomIn', 'zoomOut']);

const spaceTaps = new Set<() => void>();
/** Space was let go without moving the map with it. Whoever has it as a shortcut acts now and not when it goes down. */
export function tapSpace(): void {
  for (const listener of [...spaceTaps]) listener();
}

/** Runs an action when its key is pressed. Null while it cannot be used. */
export function useShortcut(id: ShortcutId | undefined, action: (() => void) | null): void {
  const shortcuts = useContext(ShortcutContext);
  const isOpen = useContext(ShortcutGate);
  const code = id && shortcuts[id];
  useEffect(() => {
    if (!id || !action || !isOpen) return;
    if (code === SPACE) {
      spaceTaps.add(action);
      return () => void spaceTaps.delete(action);
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (codeOf(event) !== code || isTaken(event) || (event.repeat && !REPEATING.has(id))) return;
      event.preventDefault();
      action();
    };
    addEventListener('keydown', onKeyDown);
    return () => removeEventListener('keydown', onKeyDown);
  });
}

/** What is printed on the key of an action. */
export function useKeyLabel(): (id: ShortcutId) => string {
  const shortcuts = useContext(ShortcutContext);
  return (id) => keyWords(shortcuts[id]);
}

/** The key of a button: it does what a click does, and nothing while the button is off. The result belongs on the button. */
export function useButtonKey(id: ShortcutId | undefined, isOff: boolean, onClick: () => void): { 'data-key'?: string } {
  const label = useKeyLabel();
  useShortcut(id, isOff ? null : onClick);
  return id ? { 'data-key': label(id) } : {};
}

const HINT_KEY = /Mac/.test(navigator.userAgent) ? 'Meta' : 'Control';
/** ms. A click or a shortcut of the system with the same key is quicker than that. */
const HINT_DELAY = 350;

/** True while Cmd (Ctrl elsewhere than on a Mac) is held alone: then every button shows its key. */
export function useHintKey(): boolean {
  const [isHeld, setIsHeld] = useState(false);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const hide = () => {
      clearTimeout(timer);
      setIsHeld(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.repeat && event.key === HINT_KEY) return;
      hide();
      if (event.key === HINT_KEY) timer = setTimeout(() => setIsHeld(true), HINT_DELAY);
    };
    // Before whatever covers the game keeps the keys for itself.
    addEventListener('keydown', onKeyDown, { capture: true });
    addEventListener('keyup', hide, { capture: true });
    addEventListener('blur', hide);
    return () => {
      hide();
      removeEventListener('keydown', onKeyDown, { capture: true });
      removeEventListener('keyup', hide, { capture: true });
      removeEventListener('blur', hide);
    };
  }, []);
  return isHeld;
}
