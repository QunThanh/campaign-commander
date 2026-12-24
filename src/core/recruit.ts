import { booksOf, type Books } from './economy.ts';
import type { World } from './rules.ts';
import { addCorps, addUnit, holderOf, joinedHomes, menOf, newCorps, type Corps, type CorpsKind, type GameState, type Unit } from './state.ts';

/** Why no corps can be raised in a province. */
export type RaiseProblem = 'notYours' | 'besieged' | 'rioting' | 'tooFewPeople' | 'tooManyCorps' | 'needsBuilding' | 'noMoney';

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

/** Why a country cannot call up this kind of soldier in a province at all. */
function placeProblem(w: World, s: GameState, faction: number, province: number, kind: CorpsKind): RaiseProblem | null {
  const { isOpen, needs } = w.rules.recruit;
  if (!isHome(s, faction, province)) return 'notYours';
  if (!isOpen(w, s, province)) return 'besieged';
  if (w.rules.stability.isRioting(w, s, province)) return 'rioting';
  const building = needs(w, kind);
  return building !== null && !s.buildings[province]?.includes(building) ? 'needsBuilding' : null;
}

function peopleProblem(w: World, s: GameState, province: number, kind: CorpsKind, men: number): RaiseProblem | null {
  const { available, units } = w.rules.recruit;
  const isPossible = Number.isInteger(men) && men >= 1 && men <= available(w, s, province) && units(w, s, province, kind, men).length > 0;
  return isPossible ? null : 'tooFewPeople';
}

function moneyProblem(w: World, s: GameState, faction: number, province: number, kind: CorpsKind, men: number): RaiseProblem | null {
  if (paysNothing(s, faction)) return null;
  return w.rules.economy.raiseCost(w, s, province, kind, men) > (s.factions[faction]?.money ?? 0) ? 'noMoney' : null;
}

export function raiseProblem(w: World, s: GameState, faction: number, province: number, kind: CorpsKind, men: number): RaiseProblem | null {
  const problem = placeProblem(w, s, faction, province, kind) ?? peopleProblem(w, s, province, kind, men);
  if (problem) return problem;
  return hasMaxCorps(w, s, faction) ? 'tooManyCorps' : moneyProblem(w, s, faction, province, kind, men);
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
  // More men never cost less.
  const men = largest(w.rules.recruit.available(w, s, province), (count) => moneyProblem(w, s, owner, province, kind, count) === null);
  return w.rules.recruit.units(w, s, province, kind, men).length > 0 ? men : 0;
}

/** The men leave the people of a province and are paid for at once. */
function callUp(w: World, s: GameState, faction: number, province: number, kind: CorpsKind, men: number): void {
  const country = s.factions[faction];
  if (country && !paysNothing(s, faction)) country.money -= w.rules.economy.raiseCost(w, s, province, kind, men);
  s.people[province] = (s.people[province] ?? 0) - men;
}

/** Raises a corps of its own when nothing stands in the way. */
export function raiseCorps(w: World, s: GameState, faction: number, province: number, kind: CorpsKind, men: number): RaiseProblem | null {
  const problem = raiseProblem(w, s, faction, province, kind, men);
  if (problem) return problem;
  const { units, engines } = w.rules.recruit;
  addCorps(s, newCorps(s, faction, province, units(w, s, province, kind, men), engines(w, kind, men)));
  callUp(w, s, faction, province, kind, men);
  return null;
}

/** Engines are not added this way. */
export type ReinforceKind = Exclude<CorpsKind, 'siege'>;
export type ReinforceProblem = RaiseProblem | 'fullCorps' | 'engaged';

/** How many men a corps lacks of those it was raised with. */
export const roomIn = (corps: Corps): number => Math.max(0, corps.raised - menOf(corps));

/** Why a corps cannot take in men of the province it stands in, or null. */
export function reinforceProblem(w: World, s: GameState, corps: Corps, kind: ReinforceKind, men: number): ReinforceProblem | null {
  if (corps.engaged) return 'engaged';
  const problem = placeProblem(w, s, corps.faction, corps.at, kind);
  if (problem) return problem;
  if (men > roomIn(corps)) return 'fullCorps';
  return peopleProblem(w, s, corps.at, kind, men) ?? moneyProblem(w, s, corps.faction, corps.at, kind, men);
}

/** Fills up a corps with men who have not won anything yet. They take the place of the wounded who would have come back. */
export function reinforce(w: World, s: GameState, corps: Corps, kind: ReinforceKind, men: number): ReinforceProblem | null {
  const problem = reinforceProblem(w, s, corps, kind, men);
  if (problem) return problem;
  const units = w.rules.recruit.units(w, s, corps.at, kind, men);
  // Counted before the men are in one corps.
  corps.homes = joinedHomes(corps, { units, homes: { [corps.at]: men } });
  for (const unit of units) addUnit(corps, unit, 0);
  Object.assign(corps, { lost: Math.max(0, corps.lost - men), full: Math.max(corps.full, menOf(corps)) });
  callUp(w, s, corps.faction, corps.at, kind, men);
  return null;
}

/** Most men that can join a corps where it stands, and what holds back more. Whether it may take in any there is up to reinforceProblem(). */
export function mostToJoin(w: World, s: GameState, corps: Corps, kind: ReinforceKind): { men: number; limit: 'room' | 'people' | 'money' } {
  const [room, people] = [roomIn(corps), w.rules.recruit.available(w, s, corps.at)];
  const wanted = Math.min(room, people);
  // More men never cost less.
  const men = largest(wanted, (count) => moneyProblem(w, s, corps.faction, corps.at, kind, count) === null);
  if (men < wanted) return { men, limit: 'money' };
  return { men, limit: room <= people ? 'room' : 'people' };
}

/** The corps and the books of its country after it has taken in men, or null when it cannot. The state is left alone. */
export function afterReinforce(w: World, s: GameState, corps: Corps, kind: ReinforceKind, men: number): { corps: Corps; books: Books } | null {
  const filled = structuredClone(corps);
  const after = { ...s, people: [...s.people], corps: s.corps.map((one) => (one === corps ? filled : one)), factions: s.factions.map((one) => ({ ...one })) };
  return reinforce(w, after, filled, kind, men) === null ? { corps: filled, books: booksOf(w, after, corps.faction) } : null;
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
