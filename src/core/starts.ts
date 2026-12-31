import type { Starts } from './packs/types.ts';

/** How good the chances are at the beginning of a game, from the share of games that were won. */
export const START_LEVELS = ['good', 'fair', 'hard', 'dire'] as const;
export type StartLevel = (typeof START_LEVELS)[number];
/** The least percentage of games won for each level but the last. */
const FROM: [StartLevel, number][] = [['good', 80], ['fair', 55], ['hard', 25]];

export const startLevel = (wins: number): StartLevel => FROM.find(([, from]) => wins >= from)?.[0] ?? 'dire';

/** Percent of games won from this beginning, or null when it was not measured. Two provinces count as the mean of one and three. */
export function winsOf(starts: Starts | null, { replaces, land }: { replaces: string | null; land: readonly string[] }): number | null {
  if (replaces !== null) return starts?.lords[replaces] ?? null;
  const [one, three = one] = starts?.empty[land[0] ?? ''] ?? [];
  if (one === undefined || three === undefined) return null;
  if (land.length === 1) return one;
  return land.length === 2 ? (one + three) / 2 : three;
}
