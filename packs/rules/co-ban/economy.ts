import { boonOf, cutOf } from '../../../src/core/boons.ts';
import { countriesAtWar, hostile } from '../../../src/core/diplomacy.ts';
import { heldByFriend } from '../../../src/core/march.ts';
import { friendlyPairs } from '../../../src/core/relations.ts';
import { totalOf, type Income, type Rules, type World } from '../../../src/core/rules.ts';
import { corpsAt, holderOf, isSea, type GameState } from '../../../src/core/state.ts';

/** Keeps inexact sums from costing one more coin. */
const ALMOST = 1e-6;
const NOTHING: Readonly<Income> = { tax: 0, buildings: 0, ports: 0, trade: 0, tribute: 0 };

/** What the buildings of a province add up to. */
const sumOf = (w: World, s: GameState, province: number, field: 'tax' | 'growth' | 'money'): number =>
  (s.buildings[province] ?? []).reduce((sum, id) => sum + (w.bundle.balance.construction[id]?.[field] ?? 0), 0);

const isChieftain = (s: GameState, faction: number): boolean => s.factions[faction]?.kind === 'chieftain';

const hasCamp = (w: World, s: GameState, province: number): boolean => s.buildings[province]?.includes(w.bundle.balance.buildings.barracks) ?? false;

/** Whether an enemy of whoever owns the province keeps its ships in port. */
const isBlockaded = (w: World, s: GameState, province: number): boolean => {
  const owner = (s.owner[province] ?? 0) - 1;
  return (w.graph.coasts[province] ?? []).some((zone) => corpsAt(s, zone).some((corps) => hostile(s, corps.faction, owner)));
};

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
      const { tax, buildings, ports } = economy.provinceIncome(w, s, province);
      income.tax += tax;
      income.buildings += buildings;
      income.ports += ports;
    });
    const partners = tradingPartners(w, s);
    const earned = incomes.map((income, faction) => ({ ...income, trade: (income.tax + income.buildings + income.ports) * Math.min(tradeMax, tradePerFriend * (partners[faction] ?? 0)) }));
    s.factions.forEach(({ lord }, vassal) => {
      const [taker, payer] = [lord === null ? undefined : earned[lord], earned[vassal]];
      if (!taker || !payer) return;
      // Whole money, so that one gets exactly what the other gives. A vassal has no vassals, so its own tribute is still 0 here.
      const paid = Math.round(totalOf(payer) * w.bundle.balance.vassals.tribute);
      payer.tribute -= paid;
      taker.tribute += paid;
    });
    return earned;
  },

  provinceIncome(w, s, province) {
    if (w.rules.stability.isRioting(w, s, province)) return { tax: 0, buildings: 0, ports: 0 };
    const { economy: { taxPerThousand }, taxLevels } = w.bundle.balance;
    const owner = (s.owner[province] ?? 0) - 1;
    const level = s.factions[owner]?.taxLevel ?? 'normal';
    const tax = ((s.people[province] ?? 0) * taxPerThousand * taxLevels[level].rate * (1 + boonOf(w, s, owner, 'tax'))) / 1000;
    const money = sumOf(w, s, province, 'money');
    return { tax, buildings: tax * sumOf(w, s, province, 'tax'), ports: money > 0 && !isBlockaded(w, s, province) ? money : 0 };
  },

  wage(w, s, corps) {
    if (isChieftain(s, corps.faction)) return 0;
    const { wages, campWage, seaWage } = w.bundle.balance.economy;
    const full = corps.units.reduce((sum, unit) => sum + (unit.men * (wages[unit.class] ?? 0)) / 1000, 0) * cutOf(w, s, corps.faction, 'wage');
    if (isSea(s, corps.at)) return full * seaWage;
    return full * (hasCamp(w, s, corps.at) && heldByFriend(s, corps.faction, corps.at) ? campWage : 1);
  },

  raiseCost(w, s, province, kind, men) {
    const { prices, enginePrice, campPrice } = w.bundle.balance.economy;
    const { units, engines } = w.rules.recruit;
    const forMen = units(w, s, province, kind, men).reduce((sum, unit) => sum + (unit.men * (prices[unit.class] ?? 0)) / 1000, 0);
    const price = (forMen + engines(w, kind, men) * enginePrice) * (hasCamp(w, s, province) ? campPrice : 1) * cutOf(w, s, (s.owner[province] ?? 0) - 1, 'raise');
    return Math.max(0, Math.ceil(price - ALMOST));
  },

  growth(w, s, province) {
    const { campaign, map, balance } = w.bundle;
    const land = map.provinces[province];
    const first = campaign.population[land?.id ?? ''] ?? 0;
    return Math.round(first * (balance.economy.growth[land?.terrain ?? 'plain'] + sumOf(w, s, province, 'growth')) * (1 + boonOf(w, s, (s.owner[province] ?? 0) - 1, 'growth')) + ALMOST);
  },

  desertion: (w) => w.bundle.balance.economy.desertion,

  safeMoney(w, s) {
    const { provincePoints, moneyPerPoint } = w.rules.peace;
    const points = s.factions.map(() => 0);
    // Land that is occupied for the time of a war still belongs to its owner.
    s.owner.forEach((owner, province) => {
      if (owner > 0) points[owner - 1] = (points[owner - 1] ?? 0) + provincePoints(w, s, province, province === s.factions[owner - 1]?.capital);
    });
    const isAtWar = countriesAtWar(s);
    return points.map((sum, i) => sum * moneyPerPoint(w) * (isAtWar.has(i) ? w.bundle.balance.economy.inflationAtWar : 1));
  },

  inflation: (w, money, safe) => Math.max(0, Math.round((money - safe) * w.bundle.balance.economy.inflationRate)),

  assimilationCost: (w, s, province) => ((s.people[province] ?? 0) * w.rules.stability.foreignShare(s, province) * w.bundle.balance.assimilation.costPerThousand) / 1000,
};
export default economy;
