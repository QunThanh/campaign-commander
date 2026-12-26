import { boonOf } from '../../../src/core/boons.ts';
import { hostile } from '../../../src/core/diplomacy.ts';
import type { Rules, World } from '../../../src/core/rules.ts';
import { corpsAt, holderOf, menOf, type GameState, type Unit } from '../../../src/core/state.ts';

/** Keeps inexact sums of shares from costing a man. */
const ALMOST = 1e-6;

const has = (w: World, s: GameState, province: number, role: 'barracks' | 'medic'): boolean => s.buildings[province]?.includes(w.bundle.balance.buildings[role]) ?? false;

const isBesieged = (w: World, s: GameState, province: number): boolean => {
  const holder = holderOf(s, province) - 1;
  // Whoever is landing fights from the sea.
  return [province, ...(w.graph.ways[province] ?? [])].some((place) =>
    corpsAt(s, place).some((other) => other.engaged && other.order?.type === 'attack' && other.order.to === province && hostile(s, other.faction, holder)));
};

/** Whether whoever holds the province also owns it. */
const isHome = (s: GameState, province: number): boolean => holderOf(s, province) > 0 && s.owner[province] === holderOf(s, province);

/** The share of the people who answer the call: all of the owner's culture, fewer of the others. */
function willing(w: World, s: GameState, province: number): number {
  const { foreignShare } = w.bundle.balance.raise;
  const shares = Object.entries(s.cultures[province] ?? {});
  if (shares.length === 0) return 1;
  const own = s.factions[(s.owner[province] ?? 0) - 1]?.culture;
  return shares.reduce((sum, [culture, share]) => sum + share * (culture === own ? 1 : foreignShare), 0);
}

const recruit: Rules['recruit'] = {
  available(w, s, province) {
    const people = s.people[province] ?? 0;
    const peak = Math.max(people, s.peak[province] ?? 0);
    const quota = Math.floor(peak * w.bundle.balance.raise.share * willing(w, s, province) + ALMOST);
    // Those who are missing have been called up already, so many small calls give no more than a large one.
    return Math.max(0, Math.min(people, quota - (peak - people)));
  },
  infantry: (w, s, province) => (has(w, s, province, 'barracks') ? w.bundle.balance.regularClass : w.bundle.balance.levyClass),
  needs(w, kind) {
    const { stable, forge } = w.bundle.balance.buildings;
    return { infantry: null, cavalry: stable, siege: forge }[kind];
  },
  isOpen: (w, s, province) => isHome(s, province) && !isBesieged(w, s, province),

  units(w, s, province, kind, men) {
    const { raise, combat, cavalryClass } = w.bundle.balance;
    if (men < (kind === 'siege' ? combat.menPerEngine : 1)) return [];
    const riders = kind === 'cavalry' ? Math.max(1, Math.round(men * raise.cavalryShare)) : 0;
    const units: Unit[] = [
      { class: recruit.infantry(w, s, province), lag: 0, men: men - riders },
      { class: cavalryClass, lag: 0, men: riders },
    ];
    return units.filter((unit) => unit.men > 0);
  },
  engines: (w, kind, men) => (kind === 'siege' ? Math.floor(men / w.bundle.balance.combat.menPerEngine) : 0),

  recoversTo: (w, corps) => Math.floor(corps.full * w.bundle.balance.recovery.limit + ALMOST),
  recovery(w, s, corps) {
    const room = recruit.recoversTo(w, corps) - menOf(corps);
    if (corps.lost <= 0 || room <= 0 || corps.engaged) return 0;
    if (holderOf(s, corps.at) !== corps.faction + 1 || !recruit.isOpen(w, s, corps.at) || w.rules.supply.strain(w, s, corps) !== null) return 0;
    const { perTurn, medicPerTurn } = w.bundle.balance.recovery;
    return Math.min(room, Math.max(1, Math.round(corps.lost * (has(w, s, corps.at, 'medic') ? medicPerTurn : perTurn) * (1 + boonOf(w, s, corps.faction, 'recovery')))));
  },
};
export default recruit;
