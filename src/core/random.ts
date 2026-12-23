/** A number in [0, 1) from the generator kept in the state (mulberry32), so a saved game continues the same way. */
export function random(s: { random: number }): number {
  s.random = (s.random + 0x6d2b79f5) >>> 0;
  let t = s.random;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
}

/** An integer from 0 to count - 1. */
export const randomIndex = (s: { random: number }, count: number): number => Math.floor(random(s) * count);

export function shuffled<T>(s: { random: number }, items: readonly T[]): T[] {
  const list = [...items];
  for (let i = list.length - 1; i > 0; i--) {
    const j = randomIndex(s, i + 1);
    [list[i], list[j]] = [list[j] as T, list[i] as T];
  }
  return list;
}
