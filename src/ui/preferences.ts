import { createContext } from 'react';
import { SPEEDS, type Speed } from './clock.ts';
import { OPTIONAL_SCENES, type OptionalScene } from './stops.ts';
import { SCROLL_DEVICES, type ScrollDevice } from './wheel.ts';

// What the player has chosen for all campaigns, besides the keys (shortcuts.ts).

export interface Preferences {
  hasSound: boolean;
  /** The one that was used last. */
  speed: Speed;
  /** What does not stop the time and has no pop-up. */
  skipped: readonly OptionalScene[];
  /** What the map takes a scroll for. */
  scroll: ScrollDevice;
}

export const DEFAULT_PREFERENCES: Preferences = { hasSound: true, speed: 1, skipped: [], scroll: 'auto' };

function parsed(text: string | null): Partial<Record<keyof Preferences, unknown>> {
  try {
    const json: unknown = JSON.parse(text ?? '');
    return typeof json === 'object' && json !== null ? json : {};
  } catch {
    return {};
  }
}

/** Reads what was saved. Whatever cannot be used goes back to its default. */
export function parsePreferences(text: string | null): Preferences {
  const { hasSound, speed, skipped, scroll } = parsed(text);
  return {
    hasSound: typeof hasSound === 'boolean' ? hasSound : DEFAULT_PREFERENCES.hasSound,
    speed: SPEEDS.find((one) => one === speed) ?? DEFAULT_PREFERENCES.speed,
    skipped: Array.isArray(skipped) ? OPTIONAL_SCENES.filter((scene) => skipped.includes(scene)) : DEFAULT_PREFERENCES.skipped,
    scroll: SCROLL_DEVICES.find((one) => one === scroll) ?? DEFAULT_PREFERENCES.scroll,
  };
}

const STORED = 'preferences';

export function readPreferences(): Preferences {
  try {
    return parsePreferences(localStorage.getItem(STORED));
  } catch {
    return DEFAULT_PREFERENCES;
  }
}

export function writePreferences(all: Preferences): void {
  try {
    localStorage.setItem(STORED, JSON.stringify(all));
  } catch {
    // They hold until the app is closed.
  }
}

interface Choice { preferences: Preferences; onPreferences: (change: Partial<Preferences>) => void }
export const PreferencesContext = createContext<Choice>({ preferences: DEFAULT_PREFERENCES, onPreferences: () => {} });
