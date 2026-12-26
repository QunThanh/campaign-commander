import { expect, test } from 'vitest';
import { dateOf } from '../../src/core/calendar.ts';

const c = { year: 966, month: 1, day: 1, daysPerTurn: 10 };

test('three turns are a month and thirty-six a year', () => {
  expect(dateOf(c, 1)).toEqual({ year: 966, month: 1, day: 1 });
  expect(dateOf(c, 3, 9)).toEqual({ year: 966, month: 1, day: 30 });
  expect(dateOf(c, 4)).toEqual({ year: 966, month: 2, day: 1 });
  expect(dateOf(c, 37)).toEqual({ year: 967, month: 1, day: 1 });
  expect(dateOf(c, 40)).toEqual({ year: 967, month: 2, day: 1 });
});

test('a campaign may begin on any day', () => {
  expect(dateOf({ ...c, month: 12, day: 25 }, 1)).toEqual({ year: 966, month: 12, day: 25 });
  expect(dateOf({ ...c, month: 12, day: 25 }, 2)).toEqual({ year: 967, month: 1, day: 5 });
});
