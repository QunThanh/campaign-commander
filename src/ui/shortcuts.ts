// Which key does what. Keys go by their place on the keyboard (KeyboardEvent.code), so Caps Lock and Vietnamese typing do not matter.

export const DEFAULT_KEYS = {
  pause: 'Space', faster: 'Equal', slower: 'Minus', endTurn: 'KeyN',
  attack: 'KeyA', move: 'KeyD', defend: 'KeyS', bombard: 'KeyF', merge: 'KeyG', split: 'KeyT', clear: 'KeyX',
  men: 'KeyE', build: 'KeyB', nextIdle: 'KeyV',
  mapCountries: 'Digit1', mapRelations: 'Digit2', mapRecruits: 'Digit3', mapStability: 'Digit4',
  country: 'Digit5', army: 'Digit6', wars: 'Digit7', log: 'Digit8',
  zoomIn: 'BracketRight', zoomOut: 'BracketLeft', home: 'KeyC',
} as const;
export type ShortcutId = keyof typeof DEFAULT_KEYS;
export type Shortcuts = Record<ShortcutId, string>;

const IDS = Object.keys(DEFAULT_KEYS) as ShortcutId[];

export const GROUPS: readonly { id: 'time' | 'orders' | 'raise' | 'lists' | 'map'; shortcuts: readonly ShortcutId[] }[] = [
  { id: 'time', shortcuts: ['pause', 'faster', 'slower', 'endTurn'] },
  { id: 'orders', shortcuts: ['attack', 'move', 'defend', 'bombard', 'merge', 'split', 'clear'] },
  { id: 'raise', shortcuts: ['men', 'build', 'nextIdle'] },
  { id: 'lists', shortcuts: ['country', 'army', 'wars', 'log'] },
  { id: 'map', shortcuts: ['mapCountries', 'mapRelations', 'mapRecruits', 'mapStability', 'zoomIn', 'zoomOut', 'home'] },
];

/** What is printed on keys that are neither letters nor digits. */
export const KEY_SIGNS: Readonly<Record<string, string>> = {
  Equal: '+', Minus: '-', BracketLeft: '[', BracketRight: ']', Semicolon: ';', Quote: "'", Comma: ',', Period: '.', Slash: '/', Backslash: '\\', Backquote: '`',
};
const FIXED = /^(Escape|Enter|Tab|Arrow\w+|(Meta|Control|Shift|Alt)(Left|Right))$/;
/** Whoever holds Cmd to see the keys must not quit the game or hide its window by pressing one. */
const SYSTEM = new Set(['KeyQ', 'KeyW', 'KeyH', 'KeyM']);

/** Why a key cannot be given to anything, or null. */
export function keyProblem(code: string): 'fixed' | 'system' | 'unknown' | null {
  if (FIXED.test(code)) return 'fixed';
  if (SYSTEM.has(code)) return 'system';
  return code === 'Space' || /^(Key[A-Z]|Digit\d)$/.test(code) || Object.hasOwn(KEY_SIGNS, code) ? null : 'unknown';
}

/** Gives a key to an action. Whoever had it gets the old key of that action, so nothing is left without one. */
export function assign(all: Shortcuts, id: ShortcutId, code: string): { all: Shortcuts; swapped: ShortcutId | null } {
  const swapped = IDS.find((other) => other !== id && all[other] === code) ?? null;
  return { all: { ...all, ...(swapped ? { [swapped]: all[id] } : {}), [id]: code }, swapped };
}

function parsed(text: string | null): Record<string, unknown> {
  try {
    const json: unknown = JSON.parse(text ?? '');
    return typeof json === 'object' && json !== null ? (json as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/** Reads what was saved. Whatever cannot be used goes back to its default key. */
export function parseShortcuts(text: string | null): Shortcuts {
  const saved = parsed(text);
  let all = Object.fromEntries(IDS.map((id) => {
    const code = saved[id];
    return [id, typeof code === 'string' && keyProblem(code) === null ? code : DEFAULT_KEYS[id]];
  })) as Shortcuts;
  // Going back to a default may take a key somebody else was given, who then goes back as well.
  for (;;) {
    const twice = IDS.filter((id) => IDS.some((other) => other !== id && all[other] === all[id]));
    if (twice.length === 0) return all;
    all = { ...all, ...Object.fromEntries(twice.map((id) => [id, DEFAULT_KEYS[id]])) };
  }
}

const STORED = 'shortcuts';

export function readShortcuts(): Shortcuts {
  try {
    return parseShortcuts(localStorage.getItem(STORED));
  } catch {
    return { ...DEFAULT_KEYS };
  }
}

/** Writes only what differs, so that new default keys reach whoever never changed them. */
export function writeShortcuts(all: Shortcuts): void {
  const changed = Object.fromEntries(IDS.filter((id) => all[id] !== DEFAULT_KEYS[id]).map((id) => [id, all[id]]));
  try {
    localStorage.setItem(STORED, JSON.stringify(changed));
  } catch {
    // They hold until the app is closed.
  }
}
