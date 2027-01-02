import { allied, alliesOf, dropHelpers, friendly, headOf, lordOf, recentlyRefused, vassalsOf } from './diplomacy.ts';
import { endWar, settle } from './peace.ts';
import { succeed } from './punish.ts';
import { random } from './random.ts';
import { blame, opinionOf, pairKey, stopAnnexations } from './relations.ts';
import type { World } from './rules.ts';
import { hasTicket, spendTicket } from './tickets.ts';
import type { GameState, TurnEvent } from './state.ts';

/** Rounding errors must not decide who is weaker. */
const TOLERANCE = 1e-9;

export type VassalProblem = 'badTarget' | 'ownVassal' | 'isVassal' | 'notAllied' | 'newAlly' | 'notWeaker' | 'tooSoon' | 'noTicket';

/** Strength of every country together with its vassals. A vassal has that of its lord's group. */
export function groupStrengths(w: World, s: GameState): number[] {
  const sums = s.factions.map(() => 0);
  w.rules.peace.strengths(w, s).forEach((strength, faction) => {
    const head = headOf(s, faction);
    sums[head] = (sums[head] ?? 0) + strength;
  });
  return s.factions.map((_, faction) => sums[headOf(s, faction)] ?? 0);
}

export function isWeaker(w: World, s: GameState, faction: number, than: number): boolean {
  const strengths = w.rules.peace.strengths(w, s);
  return (strengths[faction] ?? 0) < (strengths[than] ?? 0);
}

/** Whether a country is weak enough to be asked to obey another. A beaten one only has to be weaker. */
function isWeakEnough(w: World, s: GameState, faction: number, lord: number): boolean {
  const strengths = w.rules.peace.strengths(w, s);
  return (strengths[faction] ?? 0) <= w.bundle.balance.vassals.strengthAt * (strengths[lord] ?? 0) + TOLERANCE;
}

/** Turns until an ally has been one for long enough to be asked. */
export function turnsToAsk(w: World, s: GameState, lord: number, to: number): number {
  const alliance = s.alliances.find(({ sides }) => pairKey(...sides) === pairKey(lord, to));
  return alliance ? Math.max(0, alliance.since + w.bundle.balance.vassals.allyTurns - s.turn) : 0;
}

/** Why a country cannot ask another one to become its vassal, or null. Chieftains are annexed without it, and nobody asks the player. */
export function vassalProblem(w: World, s: GameState, lord: number, to: number): VassalProblem | null {
  const country = s.factions[to];
  if (!country?.alive || country.kind !== 'major' || to === lord || to === s.player) return 'badTarget';
  if (country.lord === lord) return 'ownVassal';
  if (country.lord !== null) return 'isVassal';
  if (!allied(s, lord, to)) return 'notAllied';
  if (turnsToAsk(w, s, lord, to) > 0) return 'newAlly';
  if (!isWeakEnough(w, s, to, lord)) return 'notWeaker';
  if (recentlyRefused(s, lord, to)) return 'tooSoon';
  return hasTicket(s, lord) ? null : 'noTicket';
}

/** Asks an ally, which answers by chance. The caller has checked vassalProblem(). */
export function askVassal(w: World, s: GameState, lord: number, to: number): TurnEvent[] {
  spendTicket(s, lord);
  if (random(s) < w.rules.relations.vassalChance(w, s, lord, to)) return swear(w, s, lord, to, false);
  s.refusals.push({ sides: [lord, to], until: s.turn + w.bundle.balance.vassals.retry });
  return [{ type: 'vassalRefused', lord, by: to }];
}

/** Makes a country the vassal of another, whatever led to it, and puts the board in order. */
export function swear(w: World, s: GameState, lord: number, vassal: number, isForced: boolean): TurnEvent[] {
  const country = s.factions[vassal];
  if (!country) return [];
  // Whoever obeys leads nobody.
  const led = succeed(w, s, vassal);
  const isPair = ({ sides }: { sides: [number, number] }) => pairKey(...sides) === pairKey(lord, vassal);
  const left = alliesOf(s, vassal).filter((other) => other !== lord);
  const freed = vassalsOf(s, vassal).flatMap((other): TurnEvent[] => [...setFree(s, other), { type: 'vassalLeft', lord: vassal, vassal: other, why: 'lordGone' }]);
  Object.assign(country, { lord, sworn: s.turn, restless: 0 });
  s.alliances = s.alliances.filter(({ sides }) => !sides.includes(vassal));
  s.truces = s.truces.filter((pact) => !isPair(pact));
  s.refusals = s.refusals.filter((pact) => !isPair(pact));
  s.efforts = s.efforts.filter(({ from, to, kind }) => from !== vassal && !(from === lord && to === vassal && kind === 'provoke'));
  s.annexations = s.annexations.filter(({ by }) => by !== vassal);
  const isOther = ({ by, of }: { by: number; of: number }) => by !== vassal && of !== vassal;
  [s.consents, s.ballots] = [s.consents.filter(isOther), s.ballots.filter(isOther)];
  s.renewals = s.renewals.filter(({ by }) => by !== vassal);
  const lost = stopAnnexations(s, vassal, 'lost');
  // Friends of the lord are friends now; whoever else fights the vassal fights the lord as well.
  const ended = s.wars.filter(({ sides: [a, b] }) => (a === vassal || b === vassal) && friendly(s, a, b));
  const news = ended.flatMap(({ sides }): TurnEvent[] => [{ type: 'ceasefire', sides, payer: null, money: 0 }, ...endWar(w, s, ...sides)]);
  dropHelpers(s);
  settle(w, s);
  return [{ type: 'sworn', lord, vassal, isForced, left }, ...led, ...freed, ...lost, ...news];
}

/** A country obeys nobody any more. Whoever was its lord loses what it has paid for it. */
function setFree(s: GameState, vassal: number): TurnEvent[] {
  const country = s.factions[vassal];
  if (!country) return [];
  Object.assign(country, { lord: null, sworn: 0, restless: 0 });
  s.consents = s.consents.filter(({ of }) => of !== vassal);
  s.ballots = s.ballots.filter(({ of }) => of !== vassal);
  return stopAnnexations(s, vassal, 'left');
}

/** Ends the bond between two countries, who cannot fight at once. */
function part(w: World, s: GameState, lord: number, vassal: number, why: 'released' | 'strong' | 'cold'): TurnEvent[] {
  const stopped = setFree(s, vassal);
  // Those who helped the vassal did so for its lord.
  dropHelpers(s);
  s.truces.push({ sides: [lord, vassal], until: s.turn + w.bundle.balance.relations.breakTruce });
  settle(w, s);
  return [...stopped, { type: 'vassalLeft', lord, vassal, why }];
}

/** A lord lets its vassal go. Everybody thinks of it as of a broken alliance. */
export function release(w: World, s: GameState, lord: number, vassal: number): TurnEvent[] {
  if (lordOf(s, vassal) !== lord) return [];
  blame(w, s, lord, vassal);
  return part(w, s, lord, vassal, 'released');
}

/** Why a vassal would like to leave its lord, or null. `strengths`: those of everybody, when they are known already. */
export function leavingReason(w: World, s: GameState, vassal: number, strengths: readonly number[] = w.rules.peace.strengths(w, s)): 'strong' | 'cold' | null {
  const lord = lordOf(s, vassal);
  if (lord === null) return null;
  if ((strengths[vassal] ?? 0) > (strengths[lord] ?? 0)) return 'strong';
  return opinionOf(w, s, lord, vassal) < 0 ? 'cold' : null;
}

/** Vassals that have long been stronger than their lord, or dislike it, leave. Runs once a turn. */
export function advanceVassals(w: World, s: GameState): TurnEvent[] {
  if (s.factions.every(({ lord }) => lord === null)) return [];
  const strengths = w.rules.peace.strengths(w, s);
  return s.factions.flatMap((country, vassal): TurnEvent[] => {
    const { lord } = country;
    if (lord === null) return [];
    const why = leavingReason(w, s, vassal, strengths);
    if (why === null) {
      country.restless = 0;
      return [];
    }
    country.restless++;
    const { restlessTurns, warnAgain } = w.bundle.balance.vassals;
    const left = restlessTurns - country.restless;
    if (left <= 0) return part(w, s, lord, vassal, why);
    return [{ type: 'vassalRestless', lord, vassal, why, left, isWarning: country.restless === 1 || left === warnAgain }];
  });
}
