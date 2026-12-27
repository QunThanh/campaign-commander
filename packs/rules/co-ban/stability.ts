import { boonOf } from '../../../src/core/boons.ts';
import { isBankrupt } from '../../../src/core/economy.ts';
import type { Rules } from '../../../src/core/rules.ts';
import { corpsAt, menOf, type GameState } from '../../../src/core/state.ts';

/** The lord a province has to be content with, or null: chieftains take no taxes, and occupied land waits for the end of the war. */
function lordOf(s: GameState, province: number): number | null {
  const lord = (s.owner[province] ?? 0) - 1;
  return s.factions[lord]?.kind === 'major' && !s.occupier[province] ? lord : null;
}

const stability: Rules['stability'] = {
  change(w, s, province) {
    const lord = lordOf(s, province);
    if (lord === null) return { tax: 0, guard: 0, foreign: 0, assimilation: 0, boon: 0, debt: 0 };
    const { stability: numbers, taxLevels } = w.bundle.balance;
    const men = corpsAt(s, province).reduce((sum, corps) => (corps.faction === lord ? sum + menOf(corps) : sum), 0);
    const share = stability.foreignShare(s, province);
    return {
      tax: taxLevels[s.factions[lord]?.taxLevel ?? 'normal'].stability,
      guard: men >= numbers.guardMen ? numbers.guard : 0,
      foreign: share > 0 ? numbers.foreign * share : 0,
      assimilation: s.assimilation[province] ? numbers.assimilating : 0,
      boon: boonOf(w, s, lord, 'stability'),
      // Only while it gets worse: a country that pays back must be able to find its feet, or a bankruptcy would never end.
      debt: isBankrupt(w, s, lord) && s.factions[lord]?.isSinking ? numbers.bankrupt : 0,
    };
  },

  isRioting: (w, s, province) => lordOf(s, province) !== null && (s.stability[province] ?? 100) <= w.bundle.balance.stability.riotAt,

  foreignShare(s, province) {
    const own = s.factions[(s.owner[province] ?? 0) - 1]?.culture;
    if (own === undefined) return 0;
    return Object.entries(s.cultures[province] ?? {}).reduce((sum, [culture, share]) => (culture === own ? sum : sum + share), 0);
  },

  rebels(w, s, province) {
    const { rebelShare, rebelMin } = w.bundle.balance.stability;
    const people = s.people[province] ?? 0;
    return Math.min(people, Math.max(rebelMin, Math.round(people * rebelShare)));
  },
};
export default stability;
