import { allied, alliesOf, friendly, lordOf, recentlyRefused, vassalsOf } from './diplomacy.ts';
import { endWar, settle } from './peace.ts';
import { random } from './random.ts';
import { blame, opinionOf, pairKey, stopAnnexations } from './relations.ts';
import type { World } from './rules.ts';
import type { GameState, TurnEvent } from './state.ts';

export type VassalProblem = 'badTarget' | 'ownVassal' | 'isVassal' | 'notAllied' | 'notWeaker' | 'tooSoon';

export function isWeaker(w: World, s: GameState, faction: number, than: number): boolean {
  const strengths = w.rules.peace.strengths(w, s);
  return (strengths[faction] ?? 0) < (strengths[than] ?? 0);
}

/** Why a country cannot ask another one to become its vassal, or null. Chieftains are annexed without it, and nobody asks the player. */
export function vassalProblem(w: World, s: GameState, lord: number, to: number): VassalProblem | null {
  const country = s.factions[to];
  if (!country?.alive || country.kind !== 'major' || to === lord || to === s.player) return 'badTarget';
  if (country.lord === lord) return 'ownVassal';
  if (country.lord !== null) return 'isVassal';
  if (!allied(s, lord, to)) return 'notAllied';
  if (!isWeaker(w, s, to, lord)) return 'notWeaker';
  return recentlyRefused(s, lord, to) ? 'tooSoon' : null;
}

/** Asks an ally, which answers by chance. The caller has checked vassalProblem(). */
export function askVassal(w: World, s: GameState, lord: number, to: number): TurnEvent[] {
  if (random(s) < w.rules.relations.vassalChance(w, s, lord, to)) return swear(w, s, lord, to, false);
  s.refusals.push({ sides: [lord, to], until: s.turn + w.bundle.balance.vassals.retry });
  return [{ type: 'vassalRefused', lord, by: to }];
}

/** Makes a country the vassal of another, whatever led to it, and puts the board in order. */
export function swear(w: World, s: GameState, lord: number, vassal: number, isForced: boolean): TurnEvent[] {
  const country = s.factions[vassal];
  if (!country) return [];
  const isPair = ({ sides }: { sides: [number, number] }) => pairKey(...sides) === pairKey(lord, vassal);
  const left = alliesOf(s, vassal).filter((other) => other !== lord);
  const freed = vassalsOf(s, vassal).flatMap((other): TurnEvent[] => [...setFree(s, other), { type: 'vassalLeft', lord: vassal, vassal: other, why: 'lordGone' }]);
  Object.assign(country, { lord, restless: 0 });
  s.alliances = s.alliances.filter(({ sides }) => !sides.includes(vassal));
  s.truces = s.truces.filter((pact) => !isPair(pact));
  s.refusals = s.refusals.filter((pact) => !isPair(pact));
  s.efforts = s.efforts.filter(({ from, to, kind }) => from !== vassal && !(from === lord && to === vassal && kind === 'provoke'));
  s.annexations = s.annexations.filter(({ by }) => by !== vassal);
  const lost = stopAnnexations(s, vassal, 'lost');
  // Friends of the lord are friends now; whoever else fights the vassal fights the lord as well.
  const ended = s.wars.filter(({ sides: [a, b] }) => (a === vassal || b === vassal) && friendly(s, a, b));
  for (const { sides } of ended) endWar(w, s, ...sides);
  settle(w, s);
  return [{ type: 'sworn', lord, vassal, isForced, left }, ...freed, ...lost, ...ended.map(({ sides }): TurnEvent => ({ type: 'ceasefire', sides }))];
}

/** A country obeys nobody any more. Whoever was its lord loses what it has paid for it. */
function setFree(s: GameState, vassal: number): TurnEvent[] {
  const country = s.factions[vassal];
  if (!country) return [];
  Object.assign(country, { lord: null, restless: 0 });
  return stopAnnexations(s, vassal, 'left');
}

/** Ends the bond between two countries, who cannot fight at once. */
function part(w: World, s: GameState, lord: number, vassal: number, why: 'released' | 'strong' | 'cold'): TurnEvent[] {
  const stopped = setFree(s, vassal);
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

/** Vassals that have long been stronger than their lord, or dislike it, leave. Runs once a turn. */
export function advanceVassals(w: World, s: GameState): TurnEvent[] {
  if (s.factions.every(({ lord }) => lord === null)) return [];
  const strengths = w.rules.peace.strengths(w, s);
  return s.factions.flatMap((country, vassal): TurnEvent[] => {
    const { lord } = country;
    if (lord === null) return [];
    const isStrong = (strengths[vassal] ?? 0) > (strengths[lord] ?? 0);
    if (!isStrong && opinionOf(w, s, lord, vassal) >= 0) {
      country.restless = 0;
      return [];
    }
    const why = isStrong ? 'strong' : 'cold';
    country.restless++;
    const left = w.bundle.balance.vassals.restlessTurns - country.restless;
    return left <= 0 ? part(w, s, lord, vassal, why) : [{ type: 'vassalRestless', lord, vassal, why, left }];
  });
}
