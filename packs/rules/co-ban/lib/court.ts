import { annexOffer, annexProblem, startAnnexation } from '../../../../src/core/annex.ts';
import { alliesOf, enemiesOf, friendsOf, groupsAtWar, hostile } from '../../../../src/core/diplomacy.ts';
import { random } from '../../../../src/core/random.ts';
import { ally, borderingFactions, opinionOf, pactProblem, pairOf } from '../../../../src/core/relations.ts';
import type { World } from '../../../../src/core/rules.ts';
import type { GameState, TurnEvent } from '../../../../src/core/state.ts';
import { askVassal, isWeaker, vassalProblem } from '../../../../src/core/vassals.ts';
import { purses, RESERVE_TURNS, spendable, type Purse } from './budget.ts';

// How the computer wins other countries over. A helper of ai.ts, not a rule file: those lie directly in the folder of the pack.

/** Chance that a lord asks a friend for an alliance, or a weaker ally to become its vassal, on a given turn. */
export const ALLY_CHANCE = 0.04;
export const VASSAL_CHANCE = 0.1;

/** Whether a lord is the computer's and obeys nobody: vassals leave all this to their lord. */
const isFreeLord = (s: GameState, faction: number): boolean => {
  const country = s.factions[faction];
  return country !== undefined && country.alive && country.kind === 'major' && country.lord === null && faction !== s.player;
};

/** Countries that like each other enough for an alliance or to be bought, by country. Few do, so nothing else is looked at for the others. */
function closeOnes(w: World, s: GameState): Map<number, number[]> {
  const { relations, vassals } = w.bundle.balance;
  const least = Math.min(relations.ally, vassals.annexAt);
  const close = new Map<number, number[]>();
  const add = (a: number, b: number) => close.set(a, [...(close.get(a) ?? []), b]);
  for (const [key, value] of Object.entries(s.opinions)) {
    if (value < least) continue;
    const [a, b] = pairOf(key);
    add(a, b);
    add(b, a);
  }
  for (const list of close.values()) list.sort((a, b) => a - b);
  return close;
}

/** Numbers that take a pass over the whole map, worked out at most once: nothing the lords do here changes land, men or money. */
interface Numbers { strengths: () => readonly number[]; purses: () => readonly Purse[] }
function numbersOf(w: World, s: GameState): Numbers {
  const once = <T>(work: () => T): (() => T) => {
    let known: { value: T } | null = null;
    return () => (known ??= { value: work() }).value;
  };
  return { strengths: once(() => w.rules.peace.strengths(w, s)), purses: once(() => purses(w, s)) };
}

/** Whether an alliance would set friends of one side against the other side. */
const wouldDivide = (s: GameState, a: number, b: number): boolean => {
  const isAgainst = (friend: number, other: number) => groupsAtWar(s, friend, other) || hostile(s, friend, other);
  return hostile(s, a, b) || friendsOf(s, a).some((friend) => isAgainst(friend, b)) || friendsOf(s, b).some((friend) => isAgainst(friend, a));
};

function seekAllies(w: World, s: GameState, lord: number, close: readonly number[]): TurnEvent[] {
  return close.flatMap((other): TurnEvent[] => {
    if (!isFreeLord(s, other) || pactProblem(w, s, lord, other) !== null) return [];
    // Looking through everybody's friends is slow, so only for the few that would ask.
    if (random(s) >= ALLY_CHANCE || wouldDivide(s, lord, other) || random(s) >= w.rules.relations.allianceChance(w, s, lord, other).chance) return [];
    ally(w, s, lord, other);
    return [{ type: 'allied', by: lord, with: other, accepted: true }];
  });
}

function seekVassals(w: World, s: GameState, lord: number): TurnEvent[] {
  return alliesOf(s, lord).flatMap((other) => {
    // Its wars would become those of its lord.
    if (enemiesOf(s, other).length > 0 || random(s) >= VASSAL_CHANCE || vassalProblem(w, s, lord, other) !== null) return [];
    return askVassal(w, s, lord, other);
  });
}

/** Buys the cheapest country it can pay for to the end, one at a time and only at peace. */
function buy(w: World, s: GameState, lord: number, close: readonly number[], numbers: Numbers): TurnEvent[] {
  if (enemiesOf(s, lord).length > 0 || s.annexations.some(({ by }) => by === lord)) return [];
  // Most are too poor for most: that is seen without going through the map.
  const canPay = (other: number) => spendable(s, lord) >= w.bundle.balance.vassals.annexPerPoint * (numbers.strengths()[other] ?? 0);
  const isForSale = (other: number) => s.factions[other]?.lord === lord || s.factions[other]?.kind === 'chieftain';
  const offers = close.filter((other) => isForSale(other) && canPay(other) && annexProblem(w, s, lord, other) === null).map((of) => ({ of, total: annexOffer(w, s, lord, of).total }));
  const [best] = offers.sort((a, b) => a.total - b.total || a.of - b.of);
  if (!best) return [];
  const purse = numbers.purses()[lord];
  if (!purse) return [];
  // Wages come first, so what the income leaves of them open for all those turns has to be there as well.
  const open = Math.max(0, purse.wages - purse.income) * w.bundle.balance.vassals.annexTurns;
  if (purse.money < best.total + open + purse.wages * RESERVE_TURNS || startAnnexation(w, s, lord, best.of) !== null) return [];
  return [{ type: 'annexStarted', by: lord, of: best.of }];
}

/** Lords of the computer look for allies, make weaker ones their vassals and buy those they can pay for. */
export function court(w: World, s: GameState): TurnEvent[] {
  const close = closeOnes(w, s);
  const numbers = numbersOf(w, s);
  return s.factions.flatMap((_, lord): TurnEvent[] => {
    if (!isFreeLord(s, lord)) return [];
    const friends = close.get(lord) ?? [];
    const bought = friends.length > 0 ? buy(w, s, lord, friends, numbers) : [];
    const sworn = seekVassals(w, s, lord);
    return [...bought, ...sworn, ...seekAllies(w, s, lord, friends)];
  });
}

/** Countries a lord would like to win over and that are not friendly enough yet: its vassals, and weaker chieftains next door. */
export function courted(w: World, s: GameState, lord: number, neighbours: readonly number[] = borderingFactions(w, s, lord)): number[] {
  const isWanted = (other: number): boolean => {
    const country = s.factions[other];
    if (!country?.alive || opinionOf(w, s, lord, other) >= w.bundle.balance.vassals.annexAt || s.annexations.some(({ of }) => of === other)) return false;
    if (country.lord === lord) return true;
    return country.kind === 'chieftain' && neighbours.includes(other) && enemiesOf(s, other).length === 0 && isWeaker(w, s, other, lord);
  };
  return s.factions.flatMap((_, other) => (isWanted(other) ? [other] : []));
}
