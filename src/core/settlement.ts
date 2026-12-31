import { recentlyRefused, warBetween } from './diplomacy.ts';
import { endWar, mayDemand, moveCapital, provincesOf, settle } from './peace.ts';
import { random } from './random.ts';
import { changeOpinion } from './relations.ts';
import type { World } from './rules.ts';
import { changeHands, type GameState, type Terms, type TurnEvent, type War } from './state.ts';
import { hasTicket, spendTicket } from './tickets.ts';

// Peace before a war is won: a white one, after which all land goes back, or one with terms both sides agree on.

export type TermsProblem = 'notAtWar' | 'mayDemand' | 'notTheirs' | 'notOurs' | 'landLeft' | 'badMoney' | 'money' | 'tooSoon' | 'noTicket';

const otherSide = ({ sides: [a, b] }: War, one: number): number => (a === one ? b : a);
/** Whether `holder` occupies land of `owner`. */
const holds = (s: GameState, holder: number, owner: number, province: number): boolean => s.owner[province] === owner + 1 && s.occupier[province] === holder + 1;
/** Provinces of a country that an enemy occupies. */
export const heldFrom = (s: GameState, holder: number, owner: number): number[] => s.owner.flatMap((_, province) => (holds(s, holder, owner, province) ? [province] : []));

// ---------- White peace ----------

/** Who pays for a white peace, and how much: whoever has lost more points of land to the other, as far as its money goes. */
export function compensation(w: World, s: GameState, a: number, b: number): { payer: number | null; money: number } {
  const lost = (owner: number, holder: number) =>
    heldFrom(s, holder, owner).reduce((sum, province) => sum + w.rules.peace.provincePoints(w, s, province, province === s.factions[owner]?.capital), 0);
  const difference = lost(a, b) - lost(b, a);
  if (difference === 0) return { payer: null, money: 0 };
  const payer = difference > 0 ? a : b;
  const owed = Math.round(Math.abs(difference) * w.rules.peace.moneyPerPoint(w));
  return { payer, money: Math.min(owed, Math.floor(Math.max(0, s.factions[payer]?.money ?? 0))) };
}

function pay(s: GameState, from: number, to: number, money: number): void {
  const [payer, taker] = [s.factions[from], s.factions[to]];
  if (!payer || !taker) return;
  payer.money -= money;
  taker.money += money;
}

/** Ends a war without demands: whoever lost more land pays, then everything goes back. */
export function acceptCeasefire(w: World, s: GameState, a: number, b: number): TurnEvent[] {
  const { payer, money } = compensation(w, s, a, b);
  if (payer !== null) pay(s, payer, payer === a ? b : a, money);
  endWar(w, s, a, b);
  settle(w, s);
  return [{ type: 'ceasefire', sides: [a, b], payer, money }];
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
  !recentlyRefused(s, proposer, other) && hasTicket(s, proposer) && !(other === s.player && s.peaceOffers.some(({ from }) => from === proposer));

/** Pays the ticket. The computer answers by chance; the player finds the offer in `peaceOffers`. */
function propose(w: World, s: GameState, proposer: number, other: number, terms: Terms | null, chance: () => number, sign: () => TurnEvent[]): TurnEvent[] {
  spendTicket(s, proposer);
  if (other === s.player) {
    s.peaceOffers.push({ from: proposer, terms });
    return [{ type: 'ceasefireOffered', by: proposer, to: other, refused: false, terms }];
  }
  return random(s) < chance() ? sign() : refuse(w, s, proposer, other, terms);
}

export function proposeCeasefire(w: World, s: GameState, proposer: number, other: number): TurnEvent[] {
  if (!warBetween(s, proposer, other) || !mayPropose(s, proposer, other)) return [];
  return propose(w, s, proposer, other, null, () => w.rules.peace.ceasefireChance(w, s, proposer, other), () => acceptCeasefire(w, s, proposer, other));
}

// ---------- Peace with terms ----------

/** By how many points `by` is ahead in a war; below 0 when the other side is. */
export function leadOf(w: World, s: GameState, war: War, by: number): number {
  const { score } = w.rules.peace;
  return score(w, s, war, by).points - score(w, s, war, otherSide(war, by)).points;
}

/** What terms are worth to `by`, in points. */
export function valueOf(w: World, s: GameState, war: War, by: number, terms: Terms): number {
  const other = otherSide(war, by);
  const price = (provinces: readonly number[], loser: number) => provinces.reduce((sum, province) => sum + w.rules.peace.landPrice(w, war, loser, province), 0);
  return price(terms.take, other) - price(terms.give, by) + terms.money / w.rules.peace.moneyPerPoint(w);
}

/** Why terms cannot be carried out as things stand, or null. Whether they may be offered is another question. */
export function signProblem(s: GameState, by: number, other: number, { take, give, money }: Terms): TermsProblem | null {
  if (!warBetween(s, by, other)) return 'notAtWar';
  const isOnce = (provinces: readonly number[]) => new Set(provinces).size === provinces.length;
  if (!isOnce(take) || !take.every((province) => holds(s, by, other, province))) return 'notTheirs';
  if (!isOnce(give) || !give.every((province) => holds(s, other, by, province))) return 'notOurs';
  const change = take.length - give.length;
  if (provincesOf(s, other).length - change < 1 || provincesOf(s, by).length + change < 1) return 'landLeft';
  if (!Number.isInteger(money)) return 'badMoney';
  const payer = s.factions[money > 0 ? other : by];
  return money !== 0 && Math.abs(money) > Math.max(0, payer?.money ?? 0) ? 'money' : null;
}

/** Why terms cannot be offered, or null. */
export function termsProblem(w: World, s: GameState, by: number, other: number, terms: Terms): TermsProblem | null {
  const war = warBetween(s, by, other);
  if (!war) return 'notAtWar';
  if (mayDemand(w, s, war, by)) return 'mayDemand';
  const problem = signProblem(s, by, other, terms);
  if (problem) return problem;
  if (recentlyRefused(s, by, other)) return 'tooSoon';
  return hasTicket(s, by) ? null : 'noTicket';
}

/** Ends a war on terms. The caller has checked them with signProblem(). */
export function signTerms(w: World, s: GameState, by: number, other: number, { take, give, money }: Terms): TurnEvent[] {
  if (money !== 0) pay(s, money > 0 ? other : by, money > 0 ? by : other, Math.abs(money));
  endWar(w, s, by, other);
  if (take.length + give.length > 0) changeOpinion(w, s, by, other, w.bundle.balance.relations.landTaken);
  const handOver = (province: number, to: number) => {
    changeHands(s, province, { owner: to + 1, occupier: 0 });
    s.repairing[province] = false;
  };
  for (const province of take) handOver(province, by);
  for (const province of give) handOver(province, other);
  moveCapital(w, s, other);
  moveCapital(w, s, by);
  settle(w, s);
  return [{ type: 'settled', by, with: other, take, give, money }];
}

/** Offers terms, or does nothing when that is not possible. */
export function proposeTerms(w: World, s: GameState, by: number, other: number, terms: Terms): TurnEvent[] {
  const war = warBetween(s, by, other);
  if (!war || termsProblem(w, s, by, other, terms) !== null || !mayPropose(s, by, other)) return [];
  const chance = () => w.rules.peace.termsChance(w, s, by, other, valueOf(w, s, war, by, terms), leadOf(w, s, war, by));
  return propose(w, s, by, other, terms, chance, () => signTerms(w, s, by, other, terms));
}
