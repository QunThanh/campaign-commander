import { hasParley, holdCouncil, leavingOf, mayVote, needsPlayer, openParley, splitLeavers } from './council.ts';
import { helpedBy, punishedIn, recentlyRefused, sideOfMain, warBetween } from './diplomacy.ts';
import { endWar, hasPrevailed, mayDemand, moveCapital, provincesOf, restingIn, settle } from './peace.ts';
import { random } from './random.ts';
import { changeOpinion, pairKey, pairOf } from './relations.ts';
import type { World } from './rules.ts';
import { pointsOf } from './spoils.ts';
import { stabilityWhenTaken } from './stability.ts';
import { addTyranny, gainOfLand } from './tyranny.ts';
import { changeHands, type GameState, type Payment, type Terms, type TurnEvent, type War } from './state.ts';
import { hasTicket, spendTicket } from './tickets.ts';

// Peace before a war is won: a white one, after which all land goes back, or one with terms both sides agree on.

export type TermsProblem = 'punished' | 'notAtWar' | 'mayDemand' | 'notTheirs' | 'notOurs' | 'landLeft' | 'badMoney' | 'money' | 'points' | 'tooSoon' | 'councilWait' | 'noTicket';

/** Rounding errors in prices must not cost anybody a province. */
const TOLERANCE = 1e-6;
const otherSide = ({ sides: [a, b] }: War, one: number): number => (a === one ? b : a);
/** A main country and those who help it. */
export const partyOf = (s: GameState, war: War, main: number): number[] => [main, ...helpedBy(s, war, sideOfMain(war, main))];
/** Who of a side gets a province by a peace with terms, or by payment for it: whoever occupies it. */
export const receiverOf = (s: GameState, province: number): number => (s.occupier[province] ?? 0) - 1;
/** Provinces of the main country `owner` that the other side of a war occupies. */
export function heldFrom(s: GameState, war: War, owner: number): number[] {
  const party = new Set(partyOf(s, war, otherSide(war, owner)));
  return s.owner.flatMap((one, province) => (one === owner + 1 && party.has(receiverOf(s, province)) ? [province] : []));
}

// ---------- White peace ----------

/**
 * Who pays for a white peace, and how much: the main country of the side that has lost more points of land, as far as its money goes.
 * `shares` is the part of the money that goes to helpers of the other side, by the land each of them holds; it is left out when there are none.
 */
export function compensation(w: World, s: GameState, a: number, b: number): { payer: number | null; money: number; shares?: Payment[] } {
  const war = warBetween(s, a, b);
  if (!war) return { payer: null, money: 0 };
  const worth = (owner: number, province: number) => w.rules.peace.provincePoints(w, s, province, province === s.factions[owner]?.capital);
  const lost = (owner: number, taker?: number) =>
    heldFrom(s, war, owner).reduce((sum, province) => (taker === undefined || receiverOf(s, province) === taker ? sum + worth(owner, province) : sum), 0);
  const difference = lost(a) - lost(b);
  if (difference === 0) return { payer: null, money: 0 };
  const payer = difference > 0 ? a : b;
  // Whoever is punished gets nothing, and has paid enough when it has beaten the others.
  const punished = punishedIn(war);
  if (punished !== null && (payer !== punished || hasPrevailed(w, s, war, punished))) return { payer: null, money: 0 };
  const owed = Math.round(Math.abs(difference) * w.rules.peace.moneyPerPoint(w));
  const money = Math.min(owed, Math.floor(Math.max(0, s.factions[payer]?.money ?? 0)));
  const [all, helpers] = [lost(payer), partyOf(s, war, otherSide(war, payer)).slice(1)];
  const shares = helpers.map((faction) => ({ faction, money: Math.floor((money * lost(payer, faction)) / all) })).filter((share) => share.money > 0);
  return shares.length > 0 ? { payer, money, shares } : { payer, money };
}

const sumOf = (payments: readonly Payment[] = []): number => payments.reduce((sum, { money }) => sum + money, 0);

function pay(s: GameState, from: number, to: number, money: number): void {
  const [payer, taker] = [s.factions[from], s.factions[to]];
  if (!payer || !taker) return;
  payer.money -= money;
  taker.money += money;
}

/** Ends a war without demands: whoever lost more land pays, then everything goes back. Whoever would not have it goes on alone, if it `mayLeave`. */
export function acceptCeasefire(w: World, s: GameState, a: number, b: number, mayLeave = true): TurnEvent[] {
  const war = warBetween(s, a, b);
  const split = war && mayLeave ? splitLeavers(w, s, war) : [];
  const { payer, money, shares } = compensation(w, s, a, b);
  const rest = war ? restingIn(war) : {};
  if (payer !== null) pay(s, payer, payer === a ? b : a, money - sumOf(shares));
  if (payer !== null) for (const share of shares ?? []) pay(s, payer, share.faction, share.money);
  const left = endWar(w, s, a, b);
  settle(w, s);
  return [...split, { type: 'ceasefire', sides: [a, b], payer, money, ...(shares ? { shares } : {}), ...rest }, ...left];
}

/** Turns down any offer of peace, white or with terms. */
export function refuseCeasefire(w: World, s: GameState, proposer: number, other: number): TurnEvent[] {
  const terms = s.peaceOffers.find(({ from }) => other === s.player && from === proposer)?.terms ?? null;
  if (other === s.player) s.peaceOffers = s.peaceOffers.filter(({ from }) => from !== proposer);
  return refuse(w, s, proposer, other, terms);
}

function refuse(w: World, s: GameState, proposer: number, other: number, terms: Terms | null): TurnEvent[] {
  s.refusals.push({ sides: [proposer, other], until: s.turn + w.bundle.balance.peace.ceasefireRetry });
  return [{ type: 'ceasefireOffered', by: proposer, to: other, refused: true, terms }];
}

const mayPropose = (s: GameState, proposer: number, other: number): boolean =>
  !recentlyRefused(s, proposer, other) && hasTicket(s, proposer) && !hasParley(s, proposer, other) && !(other === s.player && s.peaceOffers.some(({ from }) => from === proposer));

/** The same terms as seen by the other side. What the helpers of the proposer get is money lost like all other. */
export const mirrored = ({ take, give, money, helped }: Terms): Terms => ({ take: give, give: take, money: -money - sumOf(helped) });

/** The main country of a side has agreed: with the consent of its helpers the peace is signed, else it is refused. `terms` as seen by the proposer. */
export function agree(w: World, s: GameState, proposer: number, other: number, terms: Terms | null): TurnEvent[] {
  const war = warBetween(s, proposer, other);
  if (!war) return [];
  if (needsPlayer(s, war, other) && mayVote(s, war, other)) {
    openParley(s, { by: other, on: proposer, kind: terms ? 'terms' : 'white', terms: terms && mirrored(terms), demand: null, isAnswer: true });
    return [{ type: 'ceasefireOffered', by: proposer, to: other, refused: false, terms }];
  }
  const { passed, events } = mayVote(s, war, other) ? holdCouncil(w, s, war, other, terms && mirrored(terms)) : { passed: false, events: [] };
  if (!passed) return [...events, ...refuseCeasefire(w, s, proposer, other)];
  return [...events, ...(terms ? signTerms(w, s, proposer, other, terms) : acceptCeasefire(w, s, proposer, other))];
}

/** Pays the ticket once the side of the proposer has agreed. The computer answers by chance; the player finds the offer in `peaceOffers`. */
function propose(w: World, s: GameState, proposer: number, other: number, wish: Terms | null, playerSays: boolean, chance: (terms: Terms | null) => number): TurnEvent[] {
  const war = warBetween(s, proposer, other);
  if (!war || !mayVote(s, war, proposer)) return [];
  const { passed, events } = holdCouncil(w, s, war, proposer, wish, playerSays);
  if (!passed) return events;
  // Nobody is offered peace for those who go on fighting.
  const terms = wish && withoutLeavers(w, s, war, wish);
  spendTicket(s, proposer);
  if (other === s.player) {
    s.peaceOffers.push({ from: proposer, terms });
    return [...events, { type: 'ceasefireOffered', by: proposer, to: other, refused: false, terms }];
  }
  return [...events, ...(random(s) < chance(terms) ? agree(w, s, proposer, other, terms) : refuse(w, s, proposer, other, terms))];
}

/** A country that the player helps asks it first. Returns whether it does. */
function asksPlayer(s: GameState, proposer: number, other: number, terms: Terms | null): boolean {
  const war = warBetween(s, proposer, other);
  if (!war || !needsPlayer(s, war, proposer)) return false;
  if (mayVote(s, war, proposer)) openParley(s, { by: proposer, on: other, kind: terms ? 'terms' : 'white', terms, demand: null, isAnswer: false });
  return true;
}

export function proposeCeasefire(w: World, s: GameState, proposer: number, other: number, playerSays?: boolean): TurnEvent[] {
  const war = warBetween(s, proposer, other);
  if (!war || !mayPropose(s, proposer, other)) return [];
  if (hasPrevailed(w, s, war, proposer)) {
    // Nobody is asked: they have lost.
    spendTicket(s, proposer);
    return acceptCeasefire(w, s, proposer, other, false);
  }
  if (playerSays === undefined && asksPlayer(s, proposer, other, null)) return [];
  return propose(w, s, proposer, other, null, playerSays ?? true, () => w.rules.peace.ceasefireChance(w, s, proposer, other));
}

// ---------- Peace with terms ----------

/** By how many points the side of `by` is ahead in a war; below 0 when the other side is. */
export function leadOf(w: World, s: GameState, war: War, by: number): number {
  const earned = (main: number) => partyOf(s, war, main).reduce((sum, faction) => sum + pointsOf(w, s, war, faction), 0);
  return earned(by) - earned(otherSide(war, by));
}

/** What terms are worth to `by` and its helpers, in points. */
export function valueOf(w: World, s: GameState, war: War, by: number, terms: Terms): number {
  const other = otherSide(war, by);
  const price = (provinces: readonly number[], loser: number) => provinces.reduce((sum, province) => sum + w.rules.peace.landPrice(w, war, loser, province), 0);
  return price(terms.take, other) - price(terms.give, by) + (terms.money + sumOf(terms.helped)) / w.rules.peace.moneyPerPoint(w);
}

/** Whether a country that is punished would get anything by terms, as seen by `by`. */
function rewardsPunished(war: War, by: number, { take, give, money, helped = [] }: Terms): boolean {
  const punished = punishedIn(war);
  if (punished === null) return false;
  return punished === by ? take.length > 0 || money > 0 || helped.length > 0 : give.length > 0 || money < 0;
}

/** Why terms cannot be carried out as things stand, or null. Whether they may be offered is another question. */
export function signProblem(w: World, s: GameState, by: number, other: number, terms: Terms): TermsProblem | null {
  const { take, give, money, helped = [] } = terms;
  const war = warBetween(s, by, other);
  if (!war) return 'notAtWar';
  if (rewardsPunished(war, by, terms)) return 'punished';
  const isPossible = (provinces: readonly number[], loser: number) => {
    const held = new Set(heldFrom(s, war, loser));
    return new Set(provinces).size === provinces.length && provinces.every((province) => held.has(province));
  };
  if (!isPossible(take, other)) return 'notTheirs';
  if (!isPossible(give, by)) return 'notOurs';
  // What a helper gets is no land of the main country.
  const isEmptied = (country: number, lost: readonly number[], won: readonly number[]) => provincesOf(s, country).length - lost.length + won.filter((province) => receiverOf(s, province) === country).length < 1;
  if (isEmptied(other, take, give) || isEmptied(by, give, take)) return 'landLeft';
  const helpers = partyOf(s, war, by).slice(1);
  const areFine = helped.every((one, i) => Number.isInteger(one.money) && one.money >= 0 && helpers.includes(one.faction) && helped.findIndex(({ faction }) => faction === one.faction) === i);
  const forHelpers = sumOf(helped);
  // Whoever pays for peace has nothing to share.
  if (!Number.isInteger(money) || !areFine || (money < 0 && forHelpers > 0)) return 'badMoney';
  const [payer, sum] = [s.factions[money < 0 ? by : other], Math.abs(money) + forHelpers];
  if (sum > 0 && sum > Math.max(0, payer?.money ?? 0)) return 'money';
  // Only the main countries may get more than they have earned.
  const isTooMuch = (faction: number, loser: number, provinces: readonly number[], paid: number) => {
    const land = provinces.reduce((all, province) => (receiverOf(s, province) === faction ? all + w.rules.peace.landPrice(w, war, loser, province) : all), 0);
    const value = land + paid / w.rules.peace.moneyPerPoint(w);
    return value > 0 && value > pointsOf(w, s, war, faction) + TOLERANCE;
  };
  if (helpers.some((faction) => isTooMuch(faction, other, take, helped.find((one) => one.faction === faction)?.money ?? 0))) return 'points';
  return partyOf(s, war, other).slice(1).some((faction) => isTooMuch(faction, by, give, 0)) ? 'points' : null;
}

/** Why terms cannot be offered, or null. */
export function termsProblem(w: World, s: GameState, by: number, other: number, terms: Terms): TermsProblem | null {
  const war = warBetween(s, by, other);
  if (!war) return 'notAtWar';
  if (mayDemand(w, s, war, by)) return 'mayDemand';
  const problem = signProblem(w, s, by, other, terms);
  if (problem) return problem;
  if (recentlyRefused(s, by, other)) return 'tooSoon';
  if (!mayVote(s, war, by)) return 'councilWait';
  return hasTicket(s, by) ? null : 'noTicket';
}

/** Terms without the land and the money of those who will go on alone. */
function withoutLeavers(w: World, s: GameState, war: War, terms: Terms): Terms {
  const leaving = leavingOf(w, war);
  if (leaving.length === 0) return terms;
  const stays = (province: number) => !leaving.includes(receiverOf(s, province));
  const helped = terms.helped?.filter(({ faction }) => !leaving.includes(faction)) ?? [];
  return { take: terms.take.filter(stays), give: terms.give.filter(stays), money: terms.money, ...(helped.length > 0 ? { helped } : {}) };
}

/** Ends a war on terms. The caller has checked them with signProblem(). */
export function signTerms(w: World, s: GameState, by: number, other: number, terms: Terms): TurnEvent[] {
  const war = warBetween(s, by, other);
  if (!war) return [];
  const { take, give, money, helped = [] } = withoutLeavers(w, s, war, terms);
  const split = splitLeavers(w, s, war);
  if (money !== 0) pay(s, money > 0 ? other : by, money > 0 ? by : other, Math.abs(money));
  for (const share of helped) pay(s, other, share.faction, share.money);
  const rest = restingIn(war);
  // Who holds what is forgotten with the war.
  const land = [...take.map((province) => ({ province, to: receiverOf(s, province), from: other })), ...give.map((province) => ({ province, to: receiverOf(s, province), from: by }))];
  const gains = war.isPunitive ? [] : [...new Set(land.map(({ to }) => to))].map((to) => ({ to, by: gainOfLand(w, s, land.filter((one) => one.to === to).map(({ province }) => province)) }));
  const left = endWar(w, s, by, other);
  const lands = [...new Set(land.map(({ to }) => to))].filter((to) => to !== by && to !== other).map((to) => ({ faction: to, provinces: land.flatMap((one) => (one.to === to ? [one.province] : [])) }));
  if (!war.isPunitive) for (const key of new Set(land.map(({ to, from }) => pairKey(to, from)))) changeOpinion(w, s, ...pairOf(key), w.bundle.balance.relations.landTaken);
  const handOver = (province: number, to: number) => {
    changeHands(s, province, { owner: to + 1, occupier: 0, stability: stabilityWhenTaken(w, s, province) });
    s.repairing[province] = false;
  };
  for (const { province, to } of land) handOver(province, to);
  moveCapital(w, s, other);
  moveCapital(w, s, by);
  settle(w, s);
  const resented = gains.flatMap((gain) => addTyranny(w, s, gain.to, gain.by, 'land'));
  return [...split, { type: 'settled', by, with: other, take, give, money, ...(sumOf(helped) > 0 ? { helped } : {}), ...(lands.length > 0 ? { lands } : {}), ...rest }, ...left, ...resented];
}

/** Offers terms, or does nothing when that is not possible. `playerSays` as in putForward(). */
export function proposeTerms(w: World, s: GameState, by: number, other: number, terms: Terms, playerSays?: boolean): TurnEvent[] {
  const war = warBetween(s, by, other);
  if (!war || termsProblem(w, s, by, other, terms) !== null || !mayPropose(s, by, other)) return [];
  if (playerSays === undefined && asksPlayer(s, by, other, terms)) return [];
  return propose(w, s, by, other, terms, playerSays ?? true, (final) => {
    const [value, lost] = [valueOf(w, s, war, by, final ?? terms), leavingOf(w, war).reduce((sum, faction) => sum + (helpedBy(s, war, sideOfMain(war, by)).includes(faction) ? pointsOf(w, s, war, faction) : 0), 0)];
    return w.rules.peace.termsChance(w, s, by, other, value, leadOf(w, s, war, by) - lost);
  });
}

/** Offers peace once the player, who helps `by`, has said what it thinks of it. */
export const putForward = (w: World, s: GameState, by: number, other: number, terms: Terms | null, playerSays: boolean): TurnEvent[] =>
  (terms ? proposeTerms(w, s, by, other, terms, playerSays) : proposeCeasefire(w, s, by, other, playerSays));
