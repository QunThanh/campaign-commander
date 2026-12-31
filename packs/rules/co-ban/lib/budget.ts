import { enemiesOf, hostile } from '../../../../src/core/diplomacy.ts';
import { wagesOf } from '../../../../src/core/economy.ts';
import { isHome, largest } from '../../../../src/core/recruit.ts';
import { missingOf, pledged, pledgedBy } from '../../../../src/core/pledges.ts';
import { opinionOf, owedBy } from '../../../../src/core/relations.ts';
import { totalOf, type World } from '../../../../src/core/rules.ts';
import { holderOf, type CorpsKind, type GameState } from '../../../../src/core/state.ts';
import { buildPrice, buildProblem } from '../../../../src/core/works.ts';

// How the computer spends its money. A helper of ai.ts, not a rule file: those lie directly in the folder of the pack.

/** Turns of wages that are never spent on anything else. */
export const RESERVE_TURNS = 2;
/** What one more person is worth when buildings are compared, in money. */
const WORTH_OF_A_PERSON = 0.5;
/** Every so many turns the border comes before what earns money. */
const BORDER_EVERY = 3;

/** Its money without what it still has to pay for countries it is buying. */
const unowed = (s: GameState, faction: number): number => Math.max(0, (s.factions[faction]?.money ?? 0) - owedBy(s, faction));
/** And without what it has promised to build. */
export const spendable = (w: World, s: GameState, faction: number): number => Math.max(0, unowed(s, faction) - pledgedBy(w, s, faction));

/** `money` is what may be spent. */
export interface Purse { income: number; wages: number; money: number }
export interface Plan { province: number; building: string }

/** What every faction earns, owes and has, in one pass over map and corps. */
export function purses(w: World, s: GameState): Purse[] {
  const incomes = w.rules.economy.incomes(w, s).map(totalOf);
  const [wages, promised] = [wagesOf(w, s), pledged(w, s)];
  return s.factions.map((_, i) => ({ income: incomes[i] ?? 0, wages: wages[i] ?? 0, money: Math.max(0, unowed(s, i) - (promised[i] ?? 0)) }));
}

/** What new men would cost every turn. */
export function wageOfNew(w: World, s: GameState, province: number, kind: CorpsKind, men: number): number {
  return w.rules.economy.wage(w, s, { faction: (s.owner[province] ?? 0) - 1, at: province, units: w.rules.recruit.units(w, s, province, kind, men) });
}

/** Men that can be paid for now with two turns of wages left over, and fed later within `share` of the income; no more than `limit`. */
export function affordable(w: World, s: GameState, purse: Purse, province: number, kind: CorpsKind, share: number, limit = Infinity): number {
  const men = largest(Math.min(limit, w.rules.recruit.available(w, s, province)), (count) => {
    const wages = purse.wages + wageOfNew(w, s, province, kind, count);
    return wages <= purse.income * share && w.rules.economy.raiseCost(w, s, province, kind, count) + wages * RESERVE_TURNS <= purse.money;
  });
  return w.rules.recruit.units(w, s, province, kind, men).length > 0 ? men : 0;
}

/** Whether a lord it is at war with has walls. */
export function facesWalls(s: GameState, faction: number): boolean {
  const enemies = enemiesOf(s, faction).filter((enemy) => s.factions[enemy]?.kind === 'major');
  return enemies.length > 0 && s.wall.some((wall, province) => wall > 0 && enemies.includes(holderOf(s, province) - 1));
}

/** The provinces every faction both owns and holds, in one pass over the map. */
export function homesOf(s: GameState): number[][] {
  const homes: number[][] = s.factions.map(() => []);
  s.owner.forEach((owner, province) => {
    if (owner > 0 && isHome(s, owner - 1, province)) homes[owner - 1]?.push(province);
  });
  return homes;
}

/**
 * Everything worth starting now, at most one for each province with nothing to do, best first, all of it paid for.
 * Whoever asks for many factions passes `homes`, so the map is gone through once.
 */
export function buildingPlans(w: World, s: GameState, faction: number, purse: Purse, homes: readonly number[][] = homesOf(s)): Plan[] {
  const { construction, buildings } = w.bundle.balance;
  const plans: Plan[] = [];
  let spare = purse.money - purse.wages * RESERVE_TURNS;
  const has = (province: number, building: string) => s.buildings[province]?.includes(building) ?? false;
  // Where most people live first.
  const home = [...(homes[faction] ?? [])].sort((a, b) => (s.people[b] ?? 0) - (s.people[a] ?? 0) || a - b);
  const idle = new Set(home.filter((province) => !s.works[province]));
  /** Whether it stands somewhere or is on its way. */
  const hasAnywhere = (building: string) => home.some((province) => has(province, building) || s.works[province]?.building === building);
  const prices = Object.fromEntries(Object.keys(construction).map((building) => [building, buildPrice(w, s, faction, building)]));
  const priceOf = (building: string) => prices[building] ?? Infinity;
  /** Whether nothing but money stands in the way. */
  const isPossible = ({ province, building }: Plan) => idle.has(province) && [null, 'noMoney'].includes(buildProblem(w, s, faction, province, building));
  const start = (plan: Plan): boolean => {
    if (priceOf(plan.building) > spare || !isPossible(plan)) return false;
    plans.push(plan);
    idle.delete(plan.province);
    spare -= priceOf(plan.building);
    return true;
  };
  const everywhere = (building: string): Plan[] => home.map((province) => ({ province, building }));

  // Promises come first, and their money is not part of the purse.
  let aside = Math.min(unowed(s, faction), pledgedBy(w, s, faction));
  for (const province of home) {
    const building = missingOf(s, province).find((one) => isPossible({ province, building: one }));
    if (building === undefined || priceOf(building) > aside) continue;
    plans.push({ province, building });
    idle.delete(province);
    aside -= priceOf(building);
  }

  if (!hasAnywhere(buildings.barracks)) everywhere(buildings.barracks).some(start);

  if (facesWalls(s, faction) && !hasAnywhere(buildings.forge)) {
    const forge = everywhere(buildings.forge).find(isPossible);
    // Saves until there is enough for it.
    if (forge && !start(forge)) return plans;
  }

  if (s.turn % BORDER_EVERY === 0) {
    const isFeared = (other: number) => other >= 0 && other !== faction && (hostile(s, faction, other) || opinionOf(w, s, faction, other) < 0);
    const border = home.filter((province) => (w.graph.neighbours[province] ?? []).some((next) => isFeared(holderOf(s, next) - 1)));
    for (const province of border) [buildings.wall, buildings.moat, buildings.tower].some((building) => start({ province, building }));
  }

  const earning = [...idle].flatMap((province) => {
    const { tax } = w.rules.economy.provinceIncome(w, s, province);
    const people = (w.bundle.campaign.population[w.bundle.map.provinces[province]?.id ?? ''] ?? 0) * WORTH_OF_A_PERSON;
    return Object.entries(construction).flatMap(([building, plan]) => {
      const gain = tax * plan.tax + people * plan.growth + plan.money;
      return gain > 0 && !has(province, building) ? [{ province, building, turns: priceOf(building) / gain }] : [];
    });
  });
  earning.sort((a, b) => a.turns - b.turns || a.province - b.province).forEach(({ province, building }) => start({ province, building }));

  const largestCamp = home.find((province) => has(province, buildings.barracks));
  if (largestCamp !== undefined) [buildings.stable, buildings.medic].some((building) => start({ province: largestCamp, building }));
  return plans;
}
