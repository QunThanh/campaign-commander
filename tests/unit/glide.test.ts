import { expect, test } from 'vitest';
import { KeyGlide } from '../../src/ui/glide.ts';

/** Frames that come when the test says so. */
function setUp() {
  let step: ((now: number) => void) | null = null;
  let now = 0;
  const moves: [number, number][] = [];
  const glide = new KeyGlide((dx, dy) => moves.push([dx, dy]), {
    request: (next) => { step = next; return 1; },
    cancel: () => { step = null; },
  });
  const run = (ms: number, frame = 16) => {
    for (const end = now + ms; now < end;) {
      now += frame;
      const next = step;
      step = null;
      next?.(now);
    }
  };
  return { glide, moves, run, isWaiting: () => step !== null };
}
const sum = (moves: [number, number][], axis: 0 | 1) => moves.reduce((total, move) => total + move[axis], 0);

test('a held arrow moves the window evenly in its direction', () => {
  const { glide, moves, run } = setUp();
  glide.press('ArrowRight');
  run(1000);
  expect(sum(moves, 0)).toBeLessThan(-900);
  expect(sum(moves, 0)).toBeGreaterThan(-1100);
  expect(Math.abs(sum(moves, 1))).toBe(0);
  const steady = moves.slice(20).map(([dx]) => dx);
  for (const [i, dx] of steady.entries()) expect(Math.abs(dx - (steady[i + 1] ?? dx))).toBeLessThan(1);
});

test('up moves the window up, so the land goes down', () => {
  const { glide, moves, run } = setUp();
  glide.press('ArrowUp');
  run(200);
  expect(sum(moves, 1)).toBeGreaterThan(0);
});

test('two arrows go across at the same speed', () => {
  const { glide, moves, run } = setUp();
  glide.press('ArrowRight');
  glide.press('ArrowDown');
  run(1000);
  const [dx, dy] = moves.at(-1)!;
  expect(dx).toBeCloseTo(dy);
  expect(Math.hypot(dx, dy) / (1100 * 0.016)).toBeCloseTo(1, 1);
});

test('opposite arrows hold each other', () => {
  const { glide, moves, run, isWaiting } = setUp();
  glide.press('ArrowLeft');
  glide.press('ArrowRight');
  run(500);
  expect(Math.abs(sum(moves, 0))).toBe(0);
  expect(isWaiting()).toBe(false);
  glide.release('ArrowLeft');
  run(200);
  expect(sum(moves, 0)).toBeLessThan(0);
});

test('it runs out after the key is let go, and then asks for no more frames', () => {
  const { glide, moves, run, isWaiting } = setUp();
  glide.press('ArrowRight');
  run(500);
  const before = moves.length;
  glide.release('ArrowRight');
  run(400);
  expect(moves.length).toBeGreaterThan(before);
  expect(isWaiting()).toBe(false);
});

test('stop ends it at once, even while the key is held', () => {
  const { glide, moves, run, isWaiting } = setUp();
  glide.press('ArrowRight');
  run(200);
  const before = moves.length;
  glide.stop();
  run(200);
  expect(moves.length).toBe(before);
  expect(isWaiting()).toBe(false);
});

test('a window that was asleep does not jump', () => {
  const { glide, moves, run } = setUp();
  glide.press('ArrowRight');
  run(320);
  run(5000, 5000);
  expect(Math.abs(moves.at(-1)![0])).toBeLessThanOrEqual(1100 * 0.05 + 0.001);
});
