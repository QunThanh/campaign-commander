import { allied, fightTogether, friendly, groupsAtWar, lordOf, renewalRefused } from './diplomacy.ts';
import { random } from './random.ts';
import { changeOpinion, opinionOf, pairKey } from './relations.ts';
import type { World } from './rules.ts';
import type { GameState, Pact, PactKind, TurnEvent } from './state.ts';
import { hasTicket, spendTicket } from './tickets.ts';

// Alliances and peace that are about to end can go on for as long again.

export type { PactKind } from './state.ts';
export type RenewProblem = 'badTarget' | 'notEnding' | 'isVassal' | 'tooCold' | 'tooSoon' | 'noTicket';

const otherOf = ({ sides: [a, b] }: Pact, one: number): number => (a === one ? b : a);
const isBetween = ({ sides }: Pact, a: number, b: number): boolean => pairKey(...sides) === pairKey(a, b);
/** The truce that lasts longest, when a country has several with the same one. */
const lastTruce = (s: GameState, a: number, b: number): Pact | undefined =>
  s.truces.filter((pact) => isBetween(pact, a, b)).reduce<Pact | undefined>((last, pact) => (last && last.until >= pact.until ? last : pact), undefined);

/** What ends for a country in that many turns, and with whom. In the last turn it is still in force. */
export function endingWith(s: GameState, faction: number, inTurns = 1): { kind: PactKind; with: number }[] {
  const isOver = ({ sides, until }: Pact) => until === s.turn + inTurns && sides.includes(faction);
  // Nobody has to be asked while they fight together.
  const alliances = s.alliances.filter((pact) => isOver(pact) && !fightTogether(s, ...pact.sides)).map((pact) => ({ kind: 'alliance' as const, with: otherOf(pact, faction) }));
  const others = [...new Set(s.truces.filter(isOver).map((pact) => otherOf(pact, faction)))]
    // Friends need no peace, and a war has ended it already.
    .filter((other) => lastTruce(s, faction, other)?.until === s.turn + inTurns && !friendly(s, faction, other) && !groupsAtWar(s, faction, other));
  return [...alliances, ...others.map((other) => ({ kind: 'truce' as const, with: other }))];
}

/** Whether a country of the computer has asked the player to go on with what ends now. */
export const hasOffered = (s: GameState, by: number, kind: PactKind): boolean => s.renewals.some((one) => one.by === by && one.kind === kind);

/** Why a country cannot ask another one to go on with what ends in that many turns, or null. */
export function renewProblem(w: World, s: GameState, by: number, other: number, inTurns = 1): RenewProblem | null {
  if (by === other || !s.factions[other]?.alive) return 'badTarget';
  const kind = endingWith(s, by, inTurns).find((one) => one.with === other)?.kind;
  if (!kind) return 'notEnding';
  if (lordOf(s, other) !== null) return 'isVassal';
  // They have asked themselves, so nothing else counts.
  if (by === s.player && hasOffered(s, other, kind)) return null;
  if (kind === 'alliance' && opinionOf(w, s, by, other) < w.bundle.balance.relations.ally) return 'tooCold';
  if (renewalRefused(s, by, other)) return 'tooSoon';
  return hasTicket(s, by) ? null : 'noTicket';
}

function goOn(w: World, s: GameState, a: number, b: number, kind: PactKind): void {
  const { relations, peace } = w.bundle.balance;
  if (kind === 'truce') {
    const pact = lastTruce(s, a, b);
    if (pact) pact.until += peace.truceTurns;
    return;
  }
  for (const pact of s.alliances) if (isBetween(pact, a, b)) pact.until += relations.allianceTurns;
  // It has been kept to its end.
  changeOpinion(w, s, a, b, relations.allianceKept);
}

/** Asks to go on with what ends after this turn; the other side answers by chance, unless it has asked itself. The caller has checked renewProblem(). */
export function renew(w: World, s: GameState, by: number, other: number): TurnEvent[] {
  const kind: PactKind = allied(s, by, other) ? 'alliance' : 'truce';
  if (by === s.player && hasOffered(s, other, kind)) {
    s.renewals = s.renewals.filter((one) => one.by !== other);
    goOn(w, s, by, other, kind);
    return [{ type: 'renewed', by: other, with: by, kind, accepted: true }];
  }
  spendTicket(s, by);
  const accepted = random(s) < w.rules.relations.renewChance(w, s, by, other, kind);
  if (accepted) goOn(w, s, by, other, kind);
  if (!accepted) {
    s.refusals.push({ sides: [by, other], until: s.turn + w.bundle.balance.relations.allianceRetry, isRenewal: true });
    // A new alliance is the same question.
    if (by === s.player && kind === 'alliance') s.allianceAsked[other] = s.turn;
  }
  return [{ type: 'renewed', by, with: other, kind, accepted }];
}

/** A country of the computer lets the player know a turn ahead that it would go on. */
export function offerRenewal(s: GameState, by: number, kind: PactKind): void {
  spendTicket(s, by);
  s.renewals.push({ by, kind });
}
