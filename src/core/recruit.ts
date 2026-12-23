import type { World } from './rules.ts';
import { addCorps, corpsAt, corpsByProvince, addUnit, holderOf, menOf, newCorps, type Corps, type CorpsKind, type GameState } from './state.ts';

/** Why no corps can be raised in a province. */
export type RaiseProblem = 'notYours' | 'strained' | 'notEmpty' | 'tooManyCorps' | 'tooFewPeople';

/** Whether a faction both owns and holds a province. */
export const isHome = (s: GameState, faction: number, province: number): boolean => s.owner[province] === faction + 1 && holderOf(s, province) === faction + 1;

/** Whether a country already has as many corps as its land allows. */
export function hasMaxCorps(w: World, s: GameState, faction: number): boolean {
  const { baseCorps, provincesPerCorps } = w.bundle.balance.raise;
  const land = s.owner.filter((owner) => owner === faction + 1).length;
  return s.corps.filter((corps) => corps.faction === faction).length >= baseCorps + Math.floor(land / provincesPerCorps);
}

/** Recruits leave the people of their province. */
function enlist(s: GameState, province: number, men: number): void {
  s.recruits[province] = (s.recruits[province] ?? 0) - men;
  s.people[province] = (s.people[province] ?? 0) - men;
}

export function raiseProblem(w: World, s: GameState, faction: number, province: number, kind: CorpsKind): RaiseProblem | null {
  if (!isHome(s, faction, province)) return 'notYours';
  if (corpsAt(s, province).length > 0) return 'notEmpty';
  if (hasMaxCorps(w, s, faction)) return 'tooManyCorps';
  if (!w.rules.recruit.isOpen(w, s, province)) return 'strained';
  return w.rules.recruit.units(w, s, province, kind).length > 0 ? null : 'tooFewPeople';
}

/** Raises a corps when nothing stands in the way. */
export function raiseCorps(w: World, s: GameState, faction: number, province: number, kind: CorpsKind): RaiseProblem | null {
  const problem = raiseProblem(w, s, faction, province, kind);
  if (problem) return problem;
  const corps = newCorps(s, faction, province, w.rules.recruit.units(w, s, province, kind));
  enlist(s, province, menOf(corps));
  addCorps(s, corps);
  return null;
}

/** Another turn of men who can be called up. Land without an owner, or under an occupier, gives nobody. */
export function gatherRecruits(w: World, s: GameState): void {
  const { limit, perTurn } = w.rules.recruit;
  s.recruits = s.recruits.map((men, province) =>
    (s.owner[province] === 0 || s.occupier[province] ? 0 : Math.min(limit(w, s, province), men + perTurn(w, s, province))));
}

/** Corps at home share the recruits of their province. `closed` is true where nobody can join this turn. */
export function reinforceCorps(w: World, s: GameState, closed: (corps: Corps) => boolean): void {
  for (const [province, corps] of corpsByProvince(s)) {
    if (!s.recruits[province]) continue;
    const waiting = corps.filter((one) => !closed(one)).map((one) => ({ corps: one, room: w.rules.supply.reinforcement(w, s, one) })).filter(({ room }) => room > 0);
    // Those with little room first: what they leave goes to the others.
    waiting.sort((a, b) => a.room - b.room || a.corps.id - b.corps.id);
    const unitClass = w.rules.recruit.infantry(w, s, province);
    waiting.forEach(({ corps: one, room }, i) => {
      const men = Math.min(room, Math.floor((s.recruits[province] ?? 0) / (waiting.length - i)));
      if (men <= 0) return;
      addUnit(one, { class: unitClass, lag: 0, men }, 0);
      enlist(s, province, men);
    });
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
