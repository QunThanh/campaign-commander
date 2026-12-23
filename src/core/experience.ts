import type { Balance, Rank } from './packs/types.ts';
import type { Corps } from './state.ts';

/** How many ranks a corps has reached; 0 for one that has none yet. */
export const rankOf = ({ ranks }: Balance, corps: Corps): number => ranks.filter(({ wins }) => corps.wins >= wins).length;

export const nextRank = (balance: Balance, corps: Corps): Rank | null => balance.ranks[rankOf(balance, corps)] ?? null;

/** What experience multiplies attack and defence by. */
export const experienceOf = (balance: Balance, corps: Corps): number => 1 + (balance.ranks[rankOf(balance, corps) - 1]?.bonus ?? 0);

export function creditWin(corps: readonly Corps[]): void {
  for (const one of corps) one.wins++;
}
