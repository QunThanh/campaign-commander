import { helpedBy, isPair, otherOf, recentlyRefused, sideOfMain, vassalsOf, warBetween, type Side } from './diplomacy.ts';
import { demandProblem, signPeace, stakeOf } from './peace.ts';
import { random } from './random.ts';
import type { World } from './rules.ts';
import { acceptCeasefire, compensation, partyOf, putForward, receiverOf, refuseCeasefire, signProblem, signTerms } from './settlement.ts';
import { pointsOf } from './spoils.ts';
import type { GameState, Helper, Parley, Terms, TurnEvent, War } from './state.ts';
import { hasTicket } from './tickets.ts';

// A peace before the war is won needs the consent of everybody who fights on the same side. Without helpers nobody is asked.

/** A country that has a vote. */
export interface Seat {
  faction: number;
  /** All of them add up to 1. */
  weight: number;
  /** How likely it is to be for peace, or null for the main country, which always is. */
  chance: number | null;
  /** How many times in a row it has been against it. */
  against: number;
}

/** Weights are fractions: exactly half must not pass because of the way they are rounded. */
const TOLERANCE = 1e-9;
const seatOf = (war: War, faction: number): Helper | undefined => war.helpers.flat().find((helper) => helper.faction === faction);

/** Whether a side may vote now. Without helpers it never has to wait. */
export function mayVote(s: GameState, war: War, by: number): boolean {
  const side = sideOfMain(war, by);
  return war.helpers[side].length === 0 || s.turn >= (war.quiet[side] ?? 0);
}

/** By strength, vassals included, but nobody has more than `mostWeight`: what is above that goes to the others. */
function weightsOf(w: World, s: GameState, factions: readonly number[]): number[] {
  const { mostWeight } = w.bundle.balance.council;
  const all = w.rules.peace.strengths(w, s);
  const strengths = factions.map((faction) => [faction, ...vassalsOf(s, faction)].reduce((sum, one) => sum + (all[one] ?? 0), 0));
  const total = strengths.reduce((sum, one) => sum + one, 0);
  const shares = strengths.map((one) => (total > 0 ? one / total : 1 / factions.length));
  const heaviest = shares.findIndex((share) => share > mostWeight);
  if (heaviest < 0 || factions.length < 2) return shares;
  const others = 1 - (shares[heaviest] ?? 0);
  return shares.map((share, i) => {
    if (i === heaviest) return mostWeight;
    return (1 - mostWeight) * (others > 0 ? share / others : 1 / (factions.length - 1));
  });
}

/** What a helper gets out of a peace, in points; without `terms` it is a white one. */
function gainOf(w: World, s: GameState, war: War, by: number, helper: number, terms: Terms | null): number {
  const other = war.sides[otherOf(sideOfMain(war, by))];
  const paid = (terms ? terms.helped : compensation(w, s, by, other).shares)?.find(({ faction }) => faction === helper)?.money ?? 0;
  const land = (terms?.take ?? []).filter((province) => receiverOf(s, province) === helper).reduce((sum, province) => sum + w.rules.peace.landPrice(w, war, other, province), 0);
  return land + paid / w.rules.peace.moneyPerPoint(w);
}

const chanceOf = (w: World, s: GameState, war: War, by: number, helper: number, terms: Terms | null): number =>
  w.rules.relations.peaceVote(w, s, war, helper, gainOf(w, s, war, by, helper, terms), pointsOf(w, s, war, helper)).chance;

/** Everybody on the side of `by`, with what their votes weigh and how likely they are to agree to `terms`, as seen by `by`. */
export function seatsOf(w: World, s: GameState, war: War, by: number, terms: Terms | null): Seat[] {
  const party = partyOf(s, war, by);
  const weights = weightsOf(w, s, party);
  return party.map((faction, i) => ({ faction, weight: weights[i] ?? 0, chance: faction === by ? null : chanceOf(w, s, war, by, faction, terms), against: seatOf(war, faction)?.against ?? 0 }));
}

/** Who will go on alone once peace is signed: whoever has been against it too often in a row. */
export const leavingOf = (w: World, war: War): number[] => war.helpers.flat().filter(({ against }) => against >= w.bundle.balance.council.splitAfter).map(({ faction }) => faction);

/** Asks all helpers of `by`. `playerSays` is the vote of the player, when it is one of them; saying nothing is a yes. */
export function holdCouncil(w: World, s: GameState, war: War, by: number, terms: Terms | null, playerSays = true): { passed: boolean; leaving: number[]; events: TurnEvent[] } {
  const side = sideOfMain(war, by);
  const helpers = war.helpers[side];
  if (helpers.length === 0) return { passed: true, leaving: [], events: [] };
  const { passAbove, retry } = w.bundle.balance.council;
  const isFor = helpers.map(({ faction }) => (faction === s.player ? playerSays : random(s) < chanceOf(w, s, war, by, faction, terms)));
  helpers.forEach((helper, i) => { helper.against = isFor[i] ? 0 : helper.against + 1; });
  const [agreed, against] = [true, false].map((says) => helpers.filter((_, i) => isFor[i] === says).map(({ faction }) => faction)) as [number[], number[]];
  const all = leavingOf(w, war);
  const leaving = against.filter((faction) => all.includes(faction));
  const voters = [by, ...helpedBy(s, war, side).filter((faction) => !leaving.includes(faction))];
  const weights = weightsOf(w, s, voters);
  const yes = voters.reduce((sum, faction, i) => (against.includes(faction) ? sum : sum + (weights[i] ?? 0)), 0);
  const passed = voters.length === 1 || yes > passAbove + TOLERANCE;
  if (!passed) war.quiet[side] = s.turn + retry;
  return { passed, leaving, events: [{ type: 'council', by, on: war.sides[otherOf(side)], for: [by, ...agreed], against, passed }] };
}

/** A helper goes on by itself: a war of its own, with the men it has killed so far and the land it holds. */
export function splitOff(w: World, s: GameState, war: War, faction: number): TurnEvent[] {
  const side: Side = helpedBy(s, war, 1).includes(faction) ? 1 : 0;
  if (!helpedBy(s, war, side).includes(faction)) return [];
  const [from, on] = [war.sides[side], war.sides[otherOf(side)]];
  const theirs = war.stakes[otherOf(side)];
  const killed = theirs.killedBy[faction] ?? 0;
  war.helpers[side] = war.helpers[side].filter((helper) => helper.faction !== faction);
  theirs.killed -= killed;
  delete theirs.killedBy[faction];
  const [own, enemy] = [stakeOf(w, s, faction), { ...structuredClone(theirs), killed, killedBy: {} }];
  s.wars.push({ sides: side === 0 ? [faction, on] : [on, faction], since: war.since, stakes: side === 0 ? [own, enemy] : [enemy, own], helpers: [[], []], quiet: [0, 0], ...(war.isPunitive ? { isPunitive: true } : {}) });
  return [{ type: 'splitOff', faction, from, on }];
}

/** The same for everybody on both sides who will not make peace. Call it right before the war ends. */
export const splitLeavers = (w: World, s: GameState, war: War): TurnEvent[] => leavingOf(w, war).flatMap((faction) => splitOff(w, s, war, faction));

// ---------- When the player is one of the helpers ----------

/** Whether a main country of the computer has to hear the player before it makes peace. */
export const needsPlayer = (s: GameState, war: War, by: number): boolean => by !== s.player && helpedBy(s, war, sideOfMain(war, by)).includes(s.player);

export const hasParley = (s: GameState, a: number, b: number): boolean => s.parleys.some(({ by, on }) => isPair([a, b], by, on));
/** Lets the player decide within this turn. There is one parley for a war at a time. */
export function openParley(s: GameState, parley: Parley): void {
  if (!hasParley(s, parley.by, parley.on)) s.parleys.push(parley);
}

/** Whether both are still at war, the player still helps, and the enemy can still be asked where it has to be. */
export function isOpen(s: GameState, { by, on, kind, isAnswer }: Parley): boolean {
  const war = warBetween(s, by, on);
  if (!war || !needsPlayer(s, war, by)) return false;
  return kind === 'demand' || isAnswer || (hasTicket(s, by) && !recentlyRefused(s, by, on));
}

/** Carries out what a country the player helps had in mind. `accept` is the vote of the player; a demand does not ask for it. */
export function concludeParley(w: World, s: GameState, parley: Parley, accept: boolean): TurnEvent[] {
  const { by, on, kind, terms, demand, isAnswer } = parley;
  s.parleys = s.parleys.filter((one) => one.by !== by || one.on !== on);
  const war = warBetween(s, by, on);
  if (!war || !isOpen(s, parley)) return [];
  if (kind === 'demand') {
    // Things may have changed since it was worked out.
    const wish = demand && demandProblem(w, s, war, by, demand) === null ? demand : w.rules.ai.claims(w, s, war, by);
    return demandProblem(w, s, war, by, wish) === null ? signPeace(w, s, war, by, wish) : [];
  }
  if (!isAnswer) return putForward(w, s, by, on, terms, accept);
  const isPossible = mayVote(s, war, by) && !(terms && signProblem(w, s, by, on, terms));
  const { passed, events } = isPossible ? holdCouncil(w, s, war, by, terms, accept) : { passed: false, events: [] };
  if (!passed) return [...events, ...refuseCeasefire(w, s, on, by)];
  return [...events, ...(terms ? signTerms(w, s, by, on, terms) : acceptCeasefire(w, s, on, by))];
}
