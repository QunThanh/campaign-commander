import { booksOf, type Books } from './economy.ts';
import type { World } from './rules.ts';
import { addCorps, holderOf, menOf, newCorps, type Corps, type CorpsKind, type GameState, type Unit } from './state.ts';

/** Why no corps can be raised in a province. */
export type RaiseProblem = 'notYours' | 'besieged' | 'tooFewPeople' | 'tooManyCorps' | 'needsBuilding' | 'noMoney';

/** Whether a faction both owns and holds a province. */
export const isHome = (s: GameState, faction: number, province: number): boolean => s.owner[province] === faction + 1 && holderOf(s, province) === faction + 1;

/** The most corps a country with so many provinces may raise or split. Corps it gets in other ways stay. */
export function corpsLimit(w: World, provinces: number): number {
  const { baseCorps, provincesPerCorps } = w.bundle.balance.raise;
  return baseCorps + Math.floor(provinces / provincesPerCorps);
}

/** How many corps a country may have for the land it owns. */
export const mostCorps = (w: World, s: GameState, faction: number): number => corpsLimit(w, s.owner.reduce((count, owner) => (owner === faction + 1 ? count + 1 : count), 0));

export const hasMaxCorps = (w: World, s: GameState, faction: number): boolean =>
  s.corps.filter((corps) => corps.faction === faction).length >= mostCorps(w, s, faction);

/** Chieftains live off their land: they neither have money nor need it. */
const paysNothing = (s: GameState, faction: number): boolean => s.factions[faction]?.kind === 'chieftain';

export function raiseProblem(w: World, s: GameState, faction: number, province: number, kind: CorpsKind, men: number): RaiseProblem | null {
  const { isOpen, available, units, needs } = w.rules.recruit;
  if (!isHome(s, faction, province)) return 'notYours';
  if (!isOpen(w, s, province)) return 'besieged';
  const building = needs(w, kind);
  if (building !== null && !s.buildings[province]?.includes(building)) return 'needsBuilding';
  const isPossible = Number.isInteger(men) && men >= 1 && men <= available(w, s, province) && units(w, s, province, kind, men).length > 0;
  if (!isPossible) return 'tooFewPeople';
  if (hasMaxCorps(w, s, faction)) return 'tooManyCorps';
  if (paysNothing(s, faction)) return null;
  return w.rules.economy.raiseCost(w, s, province, kind, men) > (s.factions[faction]?.money ?? 0) ? 'noMoney' : null;
}

/** The largest whole number from 1 to `limit` that fits, or 0. Whatever is larger than one that does not fit must not fit either. */
export function largest(limit: number, fits: (count: number) => boolean): number {
  let [most, tooMany] = [0, limit + 1];
  while (tooMany - most > 1) {
    const count = Math.floor((most + tooMany) / 2);
    const isFitting = fits(count);
    if (isFitting) most = count;
    if (!isFitting) tooMany = count;
  }
  return most;
}

/** Most men the owner can pay for here, never more than can be called up; 0 when that is too few for this kind. */
export function payable(w: World, s: GameState, province: number, kind: CorpsKind): number {
  const owner = (s.owner[province] ?? 0) - 1;
  const money = paysNothing(s, owner) ? Infinity : (s.factions[owner]?.money ?? 0);
  // More men never cost less.
  const men = largest(w.rules.recruit.available(w, s, province), (count) => w.rules.economy.raiseCost(w, s, province, kind, count) <= money);
  return w.rules.recruit.units(w, s, province, kind, men).length > 0 ? men : 0;
}

/** Raises a corps of its own when nothing stands in the way. The men leave the people of the province and are paid for at once. */
export function raiseCorps(w: World, s: GameState, faction: number, province: number, kind: CorpsKind, men: number): RaiseProblem | null {
  const problem = raiseProblem(w, s, faction, province, kind, men);
  if (problem) return problem;
  const { units, engines } = w.rules.recruit;
  const country = s.factions[faction];
  if (country && !paysNothing(s, faction)) country.money -= w.rules.economy.raiseCost(w, s, province, kind, men);
  addCorps(s, newCorps(s, faction, province, units(w, s, province, kind, men), engines(w, kind, men)));
  s.people[province] = (s.people[province] ?? 0) - men;
  return null;
}

/** What the owner's books would look like after raising a corps, or null when it cannot be raised. The state is left alone. */
export function booksAfterRaise(w: World, s: GameState, province: number, kind: CorpsKind, men: number): Books | null {
  const faction = (s.owner[province] ?? 0) - 1;
  const after = { ...s, people: [...s.people], corps: [...s.corps], factions: s.factions.map((one) => ({ ...one })) };
  return raiseCorps(w, after, faction, province, kind, men) === null ? booksOf(w, after, faction) : null;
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
