import { expect, test } from 'vitest';
import { startLevel, winsOf } from '../../src/core/starts.ts';

test('four levels of a beginning, by the games that were won', () => {
  expect([100, 80, 79.9, 55, 54, 25, 24, 0].map(startLevel)).toEqual(['good', 'good', 'fair', 'fair', 'hard', 'hard', 'dire', 'dire']);
});

test('what was measured for a lord, or for a place and its size', () => {
  const starts = { lords: { do: 90 }, empty: { a: [50, 80], b: [10] } };
  const winsAt = (land: string[]) => winsOf(starts, { replaces: null, land });
  expect([winsAt(['a']), winsAt(['a', 'x']), winsAt(['a', 'x', 'y'])]).toEqual([50, 65, 80]);
  expect([winsAt(['b']), winsAt(['b', 'x']), winsAt(['b', 'x', 'y'])]).toEqual([10, 10, 10]);
  expect([winsAt(['c']), winsAt([]), winsOf(null, { replaces: null, land: ['a'] })]).toEqual([null, null, null]);
  expect([winsOf(starts, { replaces: 'do', land: [] }), winsOf(starts, { replaces: 'xanh', land: [] })]).toEqual([90, null]);
});
