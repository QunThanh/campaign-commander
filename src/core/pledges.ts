import type { Turn } from './battle.ts';
import { withNeeds } from './packs/types.ts';
import { randomIndex, shuffled } from './random.ts';
import type { World } from './rules.ts';
import { canSecede, mayLeave } from './stability.ts';
import type { GameState } from './state.ts';
import { buildPrice, canStand } from './works.ts';

// Buildings that were promised to the people of a province, who joined for them.

/** What the people of a province want for joining: a few buildings they do not have, each after what it needs. Nothing when everything stands. */
export function drawWishes(w: World, s: GameState, province: number): string[] {
  const { balance } = w.bundle;
  const present = s.buildings[province] ?? [];
  const isPossible = (building: string) => balance.buildable.includes(building) && canStand(w, province, building);
  const most = 1 + randomIndex(s, balance.vote.maxWishes);
  return shuffled(s, balance.buildable).reduce<string[]>((wishes, building) => {
    const missing = withNeeds(balance, building).filter((one) => !present.includes(one) && !wishes.includes(one));
    return missing.every(isPossible) && wishes.length + missing.length <= most ? [...wishes, ...missing] : wishes;
  }, []);
}

/** How long a country would have for all of it, and what it would pay. */
export function pledgeTerms(w: World, s: GameState, by: number, wishes: readonly string[]): { turns: number; cost: number } {
  const { construction, vote } = w.bundle.balance;
  return {
    turns: vote.spareTurns + wishes.reduce((sum, building) => sum + (construction[building]?.turns ?? 0), 0),
    cost: wishes.reduce((sum, building) => sum + buildPrice(w, s, by, building), 0),
  };
}

/** What is still to be built of a promise. */
export const missingOf = (s: GameState, province: number): string[] => (s.pledges[province]?.wishes ?? []).filter((building) => !s.buildings[province]?.includes(building));

/** What a country still has to pay for the buildings it has promised: those that neither stand nor are on their way. */
export const pledgedBy = (w: World, s: GameState, faction: number): number => pledged(w, s)[faction] ?? 0;

/** The same for every country, in one pass over the map. */
export function pledged(w: World, s: GameState): number[] {
  const sums = s.factions.map(() => 0);
  s.pledges.forEach((pledge, province) => {
    const by = (s.owner[province] ?? 0) - 1;
    if (!pledge || by < 0) return;
    const open = missingOf(s, province).filter((building) => s.works[province]?.building !== building);
    sums[by] = open.reduce((sum, building) => sum + buildPrice(w, s, by, building), sums[by] ?? 0);
  });
  return sums;
}

/** One more turn for every promise, except where somebody else holds the province. Returns the provinces that want to break away because theirs was broken. */
export function advancePledges({ w, s, events }: Turn): number[] {
  return s.pledges.flatMap((pledge, province) => {
    if (!pledge || s.occupier[province]) return [];
    if (missingOf(s, province).length === 0) {
      s.pledges[province] = null;
      events.push({ type: 'pledgeKept', province });
      return [];
    }
    pledge.left--;
    if (pledge.left === w.bundle.balance.vote.warnTurns) events.push({ type: 'pledgeDue', province, left: pledge.left });
    if (pledge.left > 0) return [];
    s.pledges[province] = null;
    events.push({ type: 'pledgeBroken', province, by: (s.owner[province] ?? 0) - 1 });
    if (mayLeave(w, s, province)) return [province];
    if (!w.rules.stability.isRioting(w, s, province)) events.push({ type: 'riot', province });
    if (canSecede(s, province)) return [province];
    s.stability[province] = 0;
    return [];
  });
}
