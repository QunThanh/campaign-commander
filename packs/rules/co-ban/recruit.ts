import { hostile } from '../../../src/core/diplomacy.ts';
import type { Rules, World } from '../../../src/core/rules.ts';
import { corpsAt, holderOf, type Corps, type GameState, type Unit } from '../../../src/core/state.ts';

const NOBODY: Corps = { id: 0, faction: 0, number: 0, at: 0, cameFrom: null, units: [], order: null, engaged: false, resting: false, cutOffTurns: 0, wins: 0 };

const has = (w: World, s: GameState, province: number, role: 'barracks' | 'stable'): boolean => s.buildings[province]?.includes(w.bundle.balance.buildings[role]) ?? false;

/** A share of the people, larger with barracks. */
const shareOf = (w: World, s: GameState, province: number, share: number): number =>
  Math.round((s.people[province] ?? 0) * share * (has(w, s, province, 'barracks') ? w.bundle.balance.raise.barracksFactor : 1));

const isBesieged = (w: World, s: GameState, province: number): boolean => {
  const holder = holderOf(s, province) - 1;
  return [province, ...(w.graph.neighbours[province] ?? [])].some((place) =>
    corpsAt(s, place).some((other) => other.engaged && other.order?.type === 'attack' && other.order.to === province && hostile(s, other.faction, holder)));
};

const recruit: Rules['recruit'] = {
  perTurn: (w, s, province) => shareOf(w, s, province, w.bundle.balance.raise.perTurn),
  limit: (w, s, province) => shareOf(w, s, province, w.bundle.balance.raise.limit),
  infantry: (w, s, province) => (has(w, s, province, 'barracks') ? w.bundle.balance.regularClass : w.bundle.balance.levyClass),

  isOpen(w, s, province) {
    const holder = holderOf(s, province);
    if (holder === 0 || s.owner[province] !== holder || isBesieged(w, s, province)) return false;
    // Men can only join where a corps would not go hungry.
    return w.rules.supply.strain(w, s, { ...NOBODY, faction: holder - 1, at: province }) === null;
  },

  units(w, s, province, kind) {
    const { raise, combat, cavalryClass, siegeClass } = w.bundle.balance;
    const men = Math.min(raise.maxMen, s.recruits[province] ?? 0);
    if (men < (kind === 'siege' ? raise.siegeFrom : combat.minMen)) return [];
    const special = { infantry: 0, cavalry: Math.round(men * (has(w, s, province, 'stable') ? raise.stableShare : raise.cavalryShare)), siege: Math.min(men, raise.siegeMen) }[kind];
    const units: Unit[] = [
      { class: recruit.infantry(w, s, province), lag: 0, men: men - special },
      { class: kind === 'siege' ? siegeClass : cavalryClass, lag: 0, men: special },
    ];
    return units.filter((unit) => unit.men > 0);
  },
};
export default recruit;
