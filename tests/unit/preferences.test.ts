import { expect, test } from 'vitest';
import { DEFAULT_PREFERENCES, parsePreferences } from '../../src/ui/preferences.ts';

test.each([null, '', 'x', '[]', '5', 'null', '{"speed":9,"hasSound":"no","skipped":5,"scroll":"x"}'])('%s gives the defaults', (text) => {
  expect(parsePreferences(text)).toEqual(DEFAULT_PREFERENCES);
});

test('by default there is sound, everything stops the time, and days go by slowly', () => {
  expect(DEFAULT_PREFERENCES).toEqual({ hasSound: true, speed: 1, skipped: [], scroll: 'auto' });
});

test('what is right is kept beside what is wrong', () => {
  expect(parsePreferences('{"speed":4,"hasSound":0,"skipped":["riot","offer","nothing",7,"riot"]}')).toEqual({ speed: 4, hasSound: true, skipped: ['riot'], scroll: 'auto' });
});

test('what was written is read again', () => {
  const chosen = { hasSound: false, speed: 5, skipped: ['lost', 'truce'], scroll: 'mouse' };
  expect(parsePreferences(JSON.stringify(chosen))).toEqual(chosen);
});
