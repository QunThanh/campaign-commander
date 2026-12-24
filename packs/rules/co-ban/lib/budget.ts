import { buildProblem } from '../../../../src/core/commands.ts';
import { enemiesOf, hostile } from '../../../../src/core/diplomacy.ts';
import { wagesOf } from '../../../../src/core/economy.ts';
import { isHome, largest } from '../../../../src/core/recruit.ts';
import { opinionOf } from '../../../../src/core/relations.ts';
import { totalOf, type World } from '../../../../src/core/rules.ts';
import { holderOf, type CorpsKind, type GameState } from '../../../../src/core/state.ts';

// How the computer spends its money. A helper of ai.ts, not a rule file: those lie directly in the folder of the pack.

/** Turns of wages that are never spent on anything else. */
export const RESERVE_TURNS = 2;
/** What one more person is worth when buildings are compared, in money. */
const WORTH_OF_A_PERSON = 0.5;
/** Every so many turns the border comes before what earns money. */
const BORDER_EVERY = 3;

export interface Purse { income: number; wages: number; money: number }
export interface Plan { province: number; building: string }

/** What every faction earns, owes and has, in one pass over map and corps. */
export function purses(w: World, s: GameState): Purse[] {
  const incomes = w.rules.economy.incomes(w, s).map(totalOf);
  const wages = wagesOf(w, s);
  return s.factions.map(({ money }, i) => ({ income: incomes[i] ?? 0, wages: wages[i] ?? 0, money }));
}

/** What new men would cost every turn. */
export function wageOfNew(w: World, s: GameState, province: number, kind: CorpsKind, men: number): number {
  return w.rules.economy.wage(w, s, { faction: (s.owner[province] ?? 0) - 1, at: province, units: w.rules.recruit.units(w, s, province, kind, men) });
}

/** Men that can be paid for now with two turns of wages left over, and fed later within `share` of the income. */
export function affordable(w: World, s: GameState, purse: Purse, province: number, kind: CorpsKind, share: number): number {
  const men = largest(w.rules.recruit.available(w, s, province), (count) => {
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

/** The best thing to build now, or null. Whoever asks for many factions passes `homes`, so the map is gone through once. */
export function bestBuilding(w: World, s: GameState, faction: number, purse: Purse, homes: readonly number[][] = homesOf(s)): Plan | null {
  const { construction, buildings } = w.bundle.balance;
  const spare = purse.money - purse.wages * RESERVE_TURNS;
  const has = (province: number, building: string) => s.buildings[province]?.includes(building) ?? false;
  // Where most people live first.
  const home = [...(homes[faction] ?? [])].sort((a, b) => (s.people[b] ?? 0) - (s.people[a] ?? 0) || a - b);
  /** Whether nothing but money stands in the way. */
  const isPossible = ({ province, building }: Plan) => [null, 'noMoney'].includes(buildProblem(w, s, faction, province, building));
  const isPaid = ({ building }: Plan) => (construction[building]?.price ?? Infinity) <= spare;
  const first = (plans: Plan[]) => plans.find((plan) => isPaid(plan) && isPossible(plan));
  const everywhere = (building: string): Plan[] => home.map((province) => ({ province, building }));

  const camp = home.some((province) => has(province, buildings.barracks)) ? undefined : first(everywhere(buildings.barracks));
  if (camp) return camp;

  if (facesWalls(s, faction) && !home.some((province) => has(province, buildings.forge))) {
    const forge = everywhere(buildings.forge).find(isPossible);
    // Saves until there is enough for it.
    if (forge) return isPaid(forge) ? forge : null;
  }

  if (s.turn % BORDER_EVERY === 0) {
    const isFeared = (other: number) => other >= 0 && other !== faction && (hostile(s, faction, other) || opinionOf(w, s, faction, other) < 0);
    const border = home.filter((province) => (w.graph.neighbours[province] ?? []).some((next) => isFeared(holderOf(s, next) - 1)));
    const defence = first(border.flatMap((province) => [buildings.wall, buildings.moat, buildings.tower].map((building) => ({ province, building }))));
    if (defence) return defence;
  }

  const turnsToPay = ({ province, building }: Plan) => {
    const plan = construction[building];
    const people = w.bundle.campaign.population[w.bundle.map.provinces[province]?.id ?? ''] ?? 0;
    const gain = w.rules.economy.provinceIncome(w, s, province).tax * (plan?.tax ?? 0) + people * (plan?.growth ?? 0) * WORTH_OF_A_PERSON;
    return gain > 0 ? (plan?.price ?? 0) / gain : Infinity;
  };
  const earning = Object.keys(construction).flatMap(everywhere).map((plan) => ({ plan, turns: turnsToPay(plan) })).filter(({ turns }) => turns < Infinity);
  const useful = first(earning.sort((a, b) => a.turns - b.turns || a.plan.province - b.plan.province).map(({ plan }) => plan));
  if (useful) return useful;

  const largestCamp = home.find((province) => has(province, buildings.barracks));
  if (largestCamp === undefined) return null;
  return first([buildings.stable, buildings.medic].map((building) => ({ province: largestCamp, building }))) ?? null;
}
