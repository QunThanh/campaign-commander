import { afterEach, describe, expect, test, vi } from 'vitest';
import { assign, DEFAULT_KEYS, GROUPS, keyProblem, parseShortcuts, readShortcuts, writeShortcuts, type ShortcutId } from '../../src/ui/shortcuts.ts';
import { keyWords, SHORTCUT_WORDS } from '../../src/ui/words.ts';

const ids = Object.keys(DEFAULT_KEYS) as ShortcutId[];

describe('shortcuts', () => {
  test('every action has its own key, and none of them is refused', () => {
    expect(new Set(Object.values(DEFAULT_KEYS)).size).toBe(ids.length);
    expect(ids.map((id) => keyProblem(DEFAULT_KEYS[id]))).toEqual(ids.map(() => null));
  });
  test('the digits: four maps, then the own country and the lists', () => {
    const { mapCountries, mapRelations, mapRecruits, mapStability, country, army, wars, log } = DEFAULT_KEYS;
    expect([mapCountries, mapRelations, mapRecruits, mapStability, country, army, wars, log]).toEqual([1, 2, 3, 4, 5, 6, 7, 8].map((digit) => `Digit${digit}`));
  });
  test('a key the player gave to something else before the digits moved is not there twice', () => {
    for (const saved of ['{"attack":"Digit6"}', '{"attack":"Digit7","move":"Digit8"}', '{"army":"Digit2","countries":"Digit1"}']) {
      const all = parseShortcuts(saved);
      expect([saved, new Set(Object.values(all)).size]).toEqual([saved, ids.length]);
    }
  });
  test('every action stands in one group and has words', () => {
    expect(GROUPS.flatMap(({ shortcuts }) => shortcuts).sort()).toEqual([...ids].sort());
    expect(ids.filter((id) => !SHORTCUT_WORDS[id])).toEqual([]);
  });

  test('a key that is taken changes places', () => {
    const { all, swapped } = assign({ ...DEFAULT_KEYS }, 'move', 'KeyA');
    expect([all.move, all.attack, swapped]).toEqual(['KeyA', 'KeyD', 'attack']);
  });
  test('a free key is simply given, and an action may keep its own', () => {
    expect(assign({ ...DEFAULT_KEYS }, 'attack', 'KeyK')).toEqual({ all: { ...DEFAULT_KEYS, attack: 'KeyK' }, swapped: null });
    expect(assign({ ...DEFAULT_KEYS }, 'attack', 'KeyA')).toEqual({ all: DEFAULT_KEYS, swapped: null });
  });

  test.each(['Escape', 'ArrowUp', 'Enter', 'Tab', 'MetaLeft', 'ControlLeft', 'ShiftLeft', 'AltRight'])('%s is fixed', (code) => expect(keyProblem(code)).toBe('fixed'));
  test.each(['KeyQ', 'KeyW', 'KeyH', 'KeyM'])('%s belongs to the system', (code) => expect(keyProblem(code)).toBe('system'));
  test.each(['', 'F5', 'MediaPlayPause'])('%s is not known', (code) => expect(keyProblem(code)).toBe('unknown'));

  test.each([['Space', 'Phím cách'], ['Equal', '+'], ['Minus', '-'], ['KeyA', 'A'], ['Digit1', '1'], ['BracketLeft', '[']])('%s is called %s', (code, words) => expect(keyWords(code)).toBe(words));
});

describe('saved shortcuts', () => {
  afterEach(() => vi.unstubAllGlobals());
  const store = () => {
    const items = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (key: string) => items.get(key) ?? null, setItem: (key: string, text: string) => void items.set(key, text) });
    return items;
  };

  test('what was saved comes back, only what differs is written', () => {
    const items = store();
    const changed = { ...DEFAULT_KEYS, attack: 'KeyK' };
    writeShortcuts(changed);
    expect(JSON.parse(items.get('shortcuts') ?? '')).toEqual({ attack: 'KeyK' });
    expect(readShortcuts()).toEqual(changed);
  });
  test('without a place to save there are the default keys, and nothing breaks', () => {
    vi.stubGlobal('localStorage', { getItem: () => { throw new Error('no'); }, setItem: () => { throw new Error('no'); } });
    expect(() => writeShortcuts({ ...DEFAULT_KEYS })).not.toThrow();
    expect(readShortcuts()).toEqual(DEFAULT_KEYS);
  });
  test.each([null, '', '{', '[]', 'null', '{"attack":5}', '{"gone":"KeyA"}', '{"attack":"KeyQ"}'])('%s gives the default keys', (text) => expect(parseShortcuts(text)).toEqual(DEFAULT_KEYS));
  test('two actions saved with one key both go back to their default', () => {
    expect(parseShortcuts('{"attack":"KeyK","move":"KeyK","split":"KeyJ"}')).toEqual({ ...DEFAULT_KEYS, split: 'KeyJ' });
    // Going back must not take the key of somebody else.
    expect(parseShortcuts('{"attack":"KeyK","move":"KeyK","split":"KeyA"}')).toEqual(DEFAULT_KEYS);
  });
});
