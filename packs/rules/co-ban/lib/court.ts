import { annexOffer, annexProblem, hasAgreed, startAnnexation } from '../../../../src/core/annex.ts';
import { alliesOf, enemiesOf, friendsOf, groupsAtWar, hostile, recentlyRefused } from '../../../../src/core/diplomacy.ts';
import { wagesOf } from '../../../../src/core/economy.ts';
import { provincesOf } from '../../../../src/core/peace.ts';
import { pledgeTerms } from '../../../../src/core/pledges.ts';
import { random } from '../../../../src/core/random.ts';
import { borderingFactions, isHated, offerPact, opinionOf, pactProblem, pairOf } from '../../../../src/core/relations.ts';
import { endingWith, offerRenewal, renew, renewProblem } from '../../../../src/core/renewal.ts';
import type { World } from '../../../../src/core/rules.ts';
import type { Ballot, GameState, OpenProvince, PactKind, TurnEvent } from '../../../../src/core/state.ts';
import { askVassal, isWeaker, vassalProblem } from '../../../../src/core/vassals.ts';
import { buildPrice, canStand } from '../../../../src/core/works.ts';
import { persuade, persuadeOffer, persuadeProblem, pledge, pledgeProblem } from '../../../../src/core/vote.ts';
import { purses, RESERVE_TURNS, spendable, type Purse } from './budget.ts';

// How the computer wins other countries over. A helper of ai.ts, not a rule file: those lie directly in the folder of the pack.

/** Chance that a lord asks a friend for an alliance, or a weaker ally to become its vassal, on a given turn. */
export const ALLY_CHANCE = 0.04;
export const VASSAL_CHANCE = 0.1;

/** Whether a lord is the computer's and obeys nobody: vassals leave all this to their lord. */
export const isFreeLord = (s: GameState, faction: number): boolean => {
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

/** Goes on with alliances, and with a peace it needs. The player is asked a turn ahead, so that there is time to answer. */
export function renewPacts(w: World, s: GameState): TurnEvent[] {
  const { strengths } = numbersOf(w, s);
  const isWorth = (lord: number, { kind, with: other }: { kind: PactKind; with: number }) =>
    kind === 'alliance' || (!isHated(w, s, lord, other) && (strengths()[other] ?? 0) > (strengths()[lord] ?? 0));
  const ask = (lord: number, inTurns: number, isMeant: (other: number) => boolean) => endingWith(s, lord, inTurns)
    .filter((one) => isMeant(one.with) && renewProblem(w, s, lord, one.with, inTurns) === null && isWorth(lord, one) && random(s) < w.bundle.balance.relations.renewAsk);
  return s.factions.flatMap((_, lord): TurnEvent[] => {
    if (!isFreeLord(s, lord)) return [];
    for (const { kind } of ask(lord, 2, (other) => other === s.player)) offerRenewal(s, lord, kind);
    // Looked at again before each one: a ticket may be gone.
    return ask(lord, 1, (other) => other !== s.player).flatMap(({ with: other }) => (renewProblem(w, s, lord, other) === null ? renew(w, s, lord, other) : []));
  });
}

function seekAllies(w: World, s: GameState, lord: number, close: readonly number[]): TurnEvent[] {
  return close.flatMap((other): TurnEvent[] => {
    if (!isFreeLord(s, other) || pactProblem(w, s, lord, other) !== null || recentlyRefused(s, lord, other)) return [];
    // Looking through everybody's friends is slow, so only for the few that would ask.
    if (random(s) >= ALLY_CHANCE || wouldDivide(s, lord, other)) return [];
    if (!offerPact(w, s, lord, other)) {
      s.refusals.push({ sides: [lord, other], until: s.turn + w.bundle.balance.relations.allianceRetry });
      return [];
    }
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

/** Whether some province of a country would vote for joining a lord as things stand. */
const hasFriends = (w: World, s: GameState, by: number, of: number): boolean =>
  provincesOf(s, of).some((province) => w.rules.relations.support(w, s, by, of, province).percent > w.bundle.balance.vote.passAt);

/** Whether paying for a vote can lead to anything: a province that says yes, or one that a promise or more money would win over. `left` is what remains after the purchase. */
export function canWin(w: World, s: GameState, by: number, of: number, left: number): boolean {
  if (hasFriends(w, s, by, of)) return true;
  const { balance } = w.bundle;
  const { prices } = annexOffer(w, s, by, of, provincesOf(s, of));
  return provincesOf(s, of).some((province) => {
    const points = balance.vote.passAt + 1 - w.rules.relations.support(w, s, by, of, province).percent;
    if (points <= balance.vote.maxAdded && w.rules.relations.persuadePrice(w, prices[province] ?? 0, 0, points) <= left) return true;
    return balance.buildable.some((building) => !s.buildings[province]?.includes(building) && canStand(w, province, building) && buildPrice(w, s, by, building) <= left);
  });
}

/** Buys the cheapest country it can pay for to the end, one at a time and only at peace. */
function buy(w: World, s: GameState, lord: number, close: readonly number[], numbers: Numbers): TurnEvent[] {
  if (enemiesOf(s, lord).length > 0 || s.annexations.some(({ by }) => by === lord)) return [];
  // Most are too poor for most: that is seen without going through the map.
  const canPay = (other: number) => hasAgreed(s, lord, other) || spendable(w, s, lord) >= w.bundle.balance.vassals.annexPerPoint * (numbers.strengths()[other] ?? 0);
  const isForSale = (other: number) => s.factions[other]?.lord === lord || s.factions[other]?.kind === 'chieftain';
  const offers = close.filter((other) => isForSale(other) && canPay(other) && annexProblem(w, s, lord, other) === null).map((of) => ({ of, total: annexOffer(w, s, lord, of, provincesOf(s, of)).total }));
  if (offers.length === 0) return [];
  const purse = numbers.purses()[lord];
  if (!purse) return [];
  // Wages come first, so what the income leaves of them open for all those turns has to be there as well.
  const open = Math.max(0, purse.wages - purse.income) * w.bundle.balance.vassals.annexTurns;
  const leftAfter = (total: number) => purse.money - total - open - purse.wages * RESERVE_TURNS;
  const [best] = offers.sort((a, b) => a.total - b.total || a.of - b.of).filter(({ of, total }) => leftAfter(total) >= 0 && canWin(w, s, lord, of, leftAfter(total)));
  if (!best) return [];
  const events = startAnnexation(w, s, lord, best.of, provincesOf(s, best.of));
  return typeof events === 'string' ? [] : events;
}

/** Provinces that are still against it, those that cost least first. */
export function openVotes(w: World, s: GameState, ballot: Ballot): OpenProvince[] {
  const priceOf = ({ province }: OpenProvince) => persuadeOffer(w, s, ballot, province).cost;
  return [...ballot.open].sort((a, b) => priceOf(a) - priceOf(b) || a.province - b.province);
}

/** What a country can afford to do about a province that is against it, beside its reserve: a promise first, since buildings stay. */
export function answerTo(w: World, s: GameState, ballot: Ballot, { province, wishes }: OpenProvince, wages: number): 'pledge' | 'persuade' | null {
  const { by } = ballot;
  const spare = spendable(w, s, by) - wages * RESERVE_TURNS;
  if (pledgeProblem(w, s, by, province) === null && pledgeTerms(w, s, by, wishes).cost <= spare) return 'pledge';
  return persuadeProblem(w, s, by, province) === null && persuadeOffer(w, s, ballot, province).cost <= spare ? 'persuade' : null;
}

/** Wins over what it can of the provinces that said no, the cheapest first: with a promise when all of it can be paid, since buildings are of use later, else with money. */
export function answerVotes(w: World, s: GameState): TurnEvent[] {
  const ballots = s.ballots.filter(({ by }) => by !== s.player);
  if (ballots.length === 0) return [];
  const wages = wagesOf(w, s);
  return ballots.flatMap((ballot) => openVotes(w, s, ballot).flatMap((vote): TurnEvent[] => {
    const answer = answerTo(w, s, ballot, vote, wages[ballot.by] ?? 0);
    if (!answer) return [];
    const events = answer === 'pledge' ? pledge(w, s, ballot.by, vote.province) : persuade(w, s, ballot.by, vote.province);
    return typeof events === 'string' ? [] : events;
  }));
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

/** Countries a lord would like to win over and that are not friendly enough yet, or whose provinces would all vote against it: its vassals, and weaker chieftains next door. */
export function courted(w: World, s: GameState, lord: number, neighbours: readonly number[] = borderingFactions(w, s, lord)): number[] {
  const isWanted = (other: number): boolean => {
    const country = s.factions[other];
    if (!country?.alive || s.annexations.some(({ of }) => of === other)) return false;
    const isNear = () => country.kind === 'chieftain' && neighbours.includes(other) && enemiesOf(s, other).length === 0 && isWeaker(w, s, other, lord);
    if (country.lord !== lord && !isNear()) return false;
    return opinionOf(w, s, lord, other) < w.bundle.balance.vassals.annexAt || !hasFriends(w, s, lord, other);
  };
  return s.factions.flatMap((_, other) => (isWanted(other) ? [other] : []));
}
