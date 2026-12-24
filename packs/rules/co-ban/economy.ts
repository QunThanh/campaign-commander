import { heldByFriend } from '../../../src/core/march.ts';
import { friendlyPairs } from '../../../src/core/relations.ts';
import type { Income, Rules, World } from '../../../src/core/rules.ts';
import { holderOf, type GameState } from '../../../src/core/state.ts';

/** Keeps inexact sums from costing one more coin. */
const ALMOST = 1e-6;
const NOTHING: Readonly<Income> = { tax: 0, buildings: 0, trade: 0 };

/** What the buildings of a province add up to. */
const sumOf = (w: World, s: GameState, province: number, field: 'tax' | 'growth'): number =>
  (s.buildings[province] ?? []).reduce((sum, id) => sum + (w.bundle.balance.construction[id]?.[field] ?? 0), 0);

const isChieftain = (s: GameState, faction: number): boolean => s.factions[faction]?.kind === 'chieftain';

const hasCamp = (w: World, s: GameState, province: number): boolean => s.buildings[province]?.includes(w.bundle.balance.buildings.barracks) ?? false;

/** How many lords every lord trades with. */
function tradingPartners(w: World, s: GameState): number[] {
  const partners = s.factions.map(() => 0);
  const trades = (faction: number) => s.factions[faction]?.alive === true && !isChieftain(s, faction);
  for (const [a, b] of friendlyPairs(w, s)) {
    if (!trades(a) || !trades(b)) continue;
    partners[a] = (partners[a] ?? 0) + 1;
    partners[b] = (partners[b] ?? 0) + 1;
  }
  return partners;
}

const economy: Rules['economy'] = {
  incomes(w, s, closed) {
    const { tradePerFriend, tradeMax } = w.bundle.balance.economy;
    const incomes = s.factions.map(() => ({ ...NOTHING }));
    s.owner.forEach((owner, province) => {
      // Land that is occupied pays nobody.
      if (owner === 0 || holderOf(s, province) !== owner || closed?.has(province) || isChieftain(s, owner - 1)) return;
      const income = incomes[owner - 1];
      if (!income) return;
      const { tax, buildings } = economy.provinceIncome(w, s, province);
      income.tax += tax;
      income.buildings += buildings;
    });
    const partners = tradingPartners(w, s);
    return incomes.map((income, faction) => ({ ...income, trade: (income.tax + income.buildings) * Math.min(tradeMax, tradePerFriend * (partners[faction] ?? 0)) }));
  },

  provinceIncome(w, s, province) {
    const tax = ((s.people[province] ?? 0) * w.bundle.balance.economy.taxPerThousand) / 1000;
    return { tax, buildings: tax * sumOf(w, s, province, 'tax') };
  },

  wage(w, s, corps) {
    if (isChieftain(s, corps.faction)) return 0;
    const { wages, campWage } = w.bundle.balance.economy;
    const full = corps.units.reduce((sum, unit) => sum + (unit.men * (wages[unit.class] ?? 0)) / 1000, 0);
    return full * (hasCamp(w, s, corps.at) && heldByFriend(s, corps.faction, corps.at) ? campWage : 1);
  },

  raiseCost(w, s, province, kind, men) {
    const { prices, enginePrice, campPrice } = w.bundle.balance.economy;
    const { units, engines } = w.rules.recruit;
    const forMen = units(w, s, province, kind, men).reduce((sum, unit) => sum + (unit.men * (prices[unit.class] ?? 0)) / 1000, 0);
    const price = (forMen + engines(w, kind, men) * enginePrice) * (hasCamp(w, s, province) ? campPrice : 1);
    return Math.max(0, Math.ceil(price - ALMOST));
  },

  growth(w, s, province) {
    const first = w.bundle.campaign.population[w.bundle.map.provinces[province]?.id ?? ''] ?? 0;
    return Math.round(first * (w.bundle.balance.economy.growth + sumOf(w, s, province, 'growth')) + ALMOST);
  },

  desertion: (w, missing) => w.bundle.balance.economy.desertion * missing,
};
export default economy;
