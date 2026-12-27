import { enemiesOf, friendsOf } from './diplomacy.ts';
import { booksOf } from './economy.ts';
import { eliminate } from './peace.ts';
import { opinionOf, stopAnnexations } from './relations.ts';
import type { World } from './rules.ts';
import { handOver, type Annexation, type GameState, type TurnEvent } from './state.ts';
import { isWeaker } from './vassals.ts';

export type AnnexProblem = 'badTarget' | 'notVassal' | 'alreadyAnnexing' | 'notWeaker' | 'tooCold' | 'theyAreAtWar' | 'tooDistant';

/** Whether two countries meet on land or at the same sea zone; land of the friends of the first one counts as well. */
function isWithinReach(w: World, s: GameState, by: number, of: number): boolean {
  const ours = new Set([by, ...friendsOf(s, by)].filter((one) => one !== of).map((one) => one + 1));
  const zones = new Set(s.owner.flatMap((owner, province) => (ours.has(owner) ? (w.graph.coasts[province] ?? []) : [])));
  return s.owner.some((owner, province) => owner === of + 1
    && ((w.graph.neighbours[province] ?? []).some((next) => ours.has(s.owner[next] ?? 0)) || (w.graph.coasts[province] ?? []).some((zone) => zones.has(zone))));
}

/** Why a country cannot begin to buy another one, or null. Lords have to be vassals first, chieftains only weaker. */
export function annexProblem(w: World, s: GameState, by: number, of: number): AnnexProblem | null {
  const country = s.factions[of];
  if (!country?.alive || of === by || of === s.player) return 'badTarget';
  if (country.kind === 'major' && country.lord !== by) return 'notVassal';
  if (s.annexations.some((one) => one.of === of)) return 'alreadyAnnexing';
  if (opinionOf(w, s, by, of) < w.bundle.balance.vassals.annexAt) return 'tooCold';
  if (country.kind === 'chieftain' && !isWeaker(w, s, of, by)) return 'notWeaker';
  if (enemiesOf(s, of).length > 0) return 'theyAreAtWar';
  return isWithinReach(w, s, by, of) ? null : 'tooDistant';
}

export interface AnnexOffer { total: number; perTurn: number; turns: number; /** What the treasury and the books of today would leave open. */ missing: number }
/** What it would cost to buy a country from today on. */
export function annexOffer(w: World, s: GameState, by: number, of: number): AnnexOffer {
  const turns = w.bundle.balance.vassals.annexTurns;
  const perTurn = Math.ceil(w.rules.relations.annexPrice(w, s, by, of) / turns);
  const total = perTurn * turns;
  const { money, change, inflation, repairs } = booksOf(w, s, by);
  // Nothing melts away of what is owed for a purchase, and walls are whole again one day.
  return { total, perTurn, turns, missing: Math.max(0, total - money - turns * (change + inflation + repairs)) };
}

/** Begins to buy a country when nothing stands in the way. The price is fixed now. */
export function startAnnexation(w: World, s: GameState, by: number, of: number): AnnexProblem | null {
  const problem = annexProblem(w, s, by, of);
  if (problem) return problem;
  const { perTurn, turns } = annexOffer(w, s, by, of);
  s.annexations.push({ by, of, left: turns, perTurn });
  return null;
}

/** A war of the country that is bought makes everything wait: neither money nor turns count. */
export const isWaiting = (s: GameState, { of }: Annexation): boolean => enemiesOf(s, of).length > 0;

/** Takes one payment for each purchase, the oldest first. Runs after the wages; what cannot be paid ends. */
export function payAnnexations(w: World, s: GameState): TurnEvent[] {
  return [...s.annexations].flatMap((one): TurnEvent[] => {
    if (opinionOf(w, s, one.by, one.of) < w.bundle.balance.vassals.annexAt) return stopAnnexations(s, one.of, 'cold');
    if (isWaiting(s, one)) return [];
    const buyer = s.factions[one.by];
    if (!buyer || buyer.money < one.perTurn) return stopAnnexations(s, one.of, 'money');
    buyer.money -= one.perTurn;
    one.left--;
    return [];
  });
}

/** Countries that are paid for become part of their buyer. Their treasury is gone. The caller puts the board in order. */
export function finishAnnexations(s: GameState): TurnEvent[] {
  return s.annexations.filter(({ left }) => left <= 0).flatMap((one): TurnEvent[] => {
    const { by, of } = one;
    // Nobody loses this purchase, so it is not told as lost.
    s.annexations = s.annexations.filter((other) => other !== one);
    const { provinces, men } = handOver(s, of, by, 'joined');
    return [{ type: 'annexed', by, of, provinces, men }, ...eliminate(s, of)];
  });
}
