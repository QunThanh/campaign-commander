import { expect, test } from 'vitest';
import { random } from '../../src/core/random.ts';

test('the same seed gives the same sequence, and only the state changes', () => {
  const draw = (seed: number) => { const s = { random: seed }; return Array.from({ length: 20 }, () => random(s)); };
  expect(draw(42)).toEqual(draw(42));
  expect(draw(42)).not.toEqual(draw(43));
  const s = { random: 42 };
  const first = random(s);
  const copy = { ...s };
  expect(random(s)).toBe(random(copy));
  expect(first).not.toBe(random(s));
});

test('numbers are spread evenly over [0, 1)', () => {
  const s = { random: 1 };
  const numbers = Array.from({ length: 10_000 }, () => random(s));
  expect(numbers.every((n) => n >= 0 && n < 1)).toBe(true);
  expect(Math.abs(numbers.reduce((sum, n) => sum + n, 0) / numbers.length - 0.5)).toBeLessThan(0.02);
  expect(Number.isSafeInteger(s.random)).toBe(true);
});
