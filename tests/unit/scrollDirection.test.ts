import { expect, test } from 'vitest';
import { isNatural } from '../../electron/scrollDirection.ts';

test.each([['0', false], ['1', true], ['', true]])('a Mac that says "%s" scrolls naturally: %s', (setting, expected) => {
  expect(isNatural(setting)).toBe(expected);
});
