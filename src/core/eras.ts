import type { Bundle } from './packs/types.ts';

/** The era some steps behind the campaign's, or the oldest one there is. */
export function eraBehind({ units: { eras }, campaign }: Bundle, lag: number): string | undefined {
  return eras[Math.max(0, eras.findIndex(({ id }) => id === campaign.era) - lag)]?.id;
}
