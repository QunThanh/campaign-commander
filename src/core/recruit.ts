import type { World } from './rules.ts';
import { addCorps, holderOf, menOf, newCorps, type Corps, type CorpsKind, type GameState, type Unit } from './state.ts';

/** Why no corps can be raised in a province. */
export type RaiseProblem = 'notYours' | 'besieged' | 'tooFewPeople' | 'tooManyCorps';

/** Whether a faction both owns and holds a province. */
export const isHome = (s: GameState, faction: number, province: number): boolean => s.owner[province] === faction + 1 && holderOf(s, province) === faction + 1;

/** The most corps a country with so many provinces may raise or split. Corps it gets in other ways stay. */
export function corpsLimit(w: World, provinces: number): number {
  const { baseCorps, provincesPerCorps } = w.bundle.balance.raise;
  return baseCorps + Math.floor(provinces / provincesPerCorps);
}

/** How many corps a country may have for the land it owns. */
export const mostCorps = (w: World, s: GameState, faction: number): number => corpsLimit(w, s.owner.filter((owner) => owner === faction + 1).length);

export const hasMaxCorps = (w: World, s: GameState, faction: number): boolean =>
  s.corps.filter((corps) => corps.faction === faction).length >= mostCorps(w, s, faction);

export function raiseProblem(w: World, s: GameState, faction: number, province: number, kind: CorpsKind, men: number): RaiseProblem | null {
  const { isOpen, available, units } = w.rules.recruit;
  if (!isHome(s, faction, province)) return 'notYours';
  if (!isOpen(w, s, province)) return 'besieged';
  const isPossible = Number.isInteger(men) && men >= 1 && men <= available(w, s, province) && units(w, s, province, kind, men).length > 0;
  if (!isPossible) return 'tooFewPeople';
  return hasMaxCorps(w, s, faction) ? 'tooManyCorps' : null;
}

/** Raises a corps of its own when nothing stands in the way. The men leave the people of the province. */
export function raiseCorps(w: World, s: GameState, faction: number, province: number, kind: CorpsKind, men: number): RaiseProblem | null {
  const problem = raiseProblem(w, s, faction, province, kind, men);
  if (problem) return problem;
  const { units, engines } = w.rules.recruit;
  addCorps(s, newCorps(s, faction, province, units(w, s, province, kind, men), engines(w, kind, men)));
  s.people[province] = (s.people[province] ?? 0) - men;
  return null;
}

/** Spreads men over the units by their size; those with the largest part of a man left over get the rest. */
function spread(units: readonly Unit[], men: number): Unit[] {
  const all = menOf({ units: [...units] });
  const shares = units.map((unit, i) => ({ i, whole: Math.floor((men * unit.men) / all), rest: (men * unit.men) % all }));
  const left = men - shares.reduce((sum, { whole }) => sum + whole, 0);
  const lucky = new Set([...shares].sort((a, b) => b.rest - a.rest || a.i - b.i).slice(0, left).map(({ i }) => i));
  return units.map((unit, i) => ({ ...unit, men: unit.men + (shares[i]?.whole ?? 0) + (lucky.has(i) ? 1 : 0) }));
}

/** Men lost in battle come back to the corps at home. `closed` is true for those that had no rest this turn. */
export function recoverCorps(w: World, s: GameState, closed: (corps: Corps) => boolean): void {
  for (const corps of s.corps) {
    if (corps.lost <= 0 || closed(corps)) continue;
    const men = w.rules.recruit.recovery(w, s, corps);
    if (men > 0 && menOf(corps) > 0) corps.units = spread(corps.units, men);
  }
}

/** People grow back towards the number the campaign gives. */
export function regrow(w: World, s: GameState): void {
  const { regrowth } = w.bundle.balance.raise;
  w.bundle.map.provinces.forEach(({ id }, province) => {
    const most = w.bundle.campaign.population[id] ?? 0;
    s.people[province] = Math.min(most, (s.people[province] ?? 0) + Math.round(most * regrowth));
  });
}
