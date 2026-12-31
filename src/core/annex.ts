import { enemiesOf, friendsOf, recentlyRefused } from './diplomacy.ts';
import { booksOf } from './economy.ts';
import { provincesOf } from './peace.ts';
import { random } from './random.ts';
import { opinionOf, stopAnnexations } from './relations.ts';
import type { World } from './rules.ts';
import { hasTicket, spendTicket } from './tickets.ts';
import type { Annexation, GameState, TurnEvent } from './state.ts';
import { isWeaker } from './vassals.ts';

export type AnnexProblem = 'badTarget' | 'notVassal' | 'newVassal' | 'alreadyAnnexing' | 'notWeaker' | 'tooCold' | 'theyAreAtWar' | 'tooDistant' | 'tooSoon' | 'noTicket';

/** Whether two countries meet on land or at the same sea zone; land of the friends of the first one counts as well. */
function isWithinReach(w: World, s: GameState, by: number, of: number): boolean {
  const ours = new Set([by, ...friendsOf(s, by)].filter((one) => one !== of).map((one) => one + 1));
  const zones = new Set(s.owner.flatMap((owner, province) => (ours.has(owner) ? (w.graph.coasts[province] ?? []) : [])));
  return s.owner.some((owner, province) => owner === of + 1
    && ((w.graph.neighbours[province] ?? []).some((next) => ours.has(s.owner[next] ?? 0)) || (w.graph.coasts[province] ?? []).some((zone) => zones.has(zone))));
}

/** Turns until a vassal has obeyed for long enough to be bought. Chieftains obey nobody. */
export function turnsToServe(w: World, s: GameState, vassal: number): number {
  const { kind, sworn = 0 } = s.factions[vassal] ?? {};
  if (kind !== 'major' || sworn === 0) return 0;
  return Math.max(0, sworn + w.bundle.balance.vassals.serveTurns - s.turn);
}

/** Why a country cannot begin to buy another one, or null. Lords have to be vassals first, chieftains only weaker. */
export function annexProblem(w: World, s: GameState, by: number, of: number): AnnexProblem | null {
  const country = s.factions[of];
  if (!country?.alive || of === by || of === s.player) return 'badTarget';
  if (country.kind === 'major' && country.lord !== by) return 'notVassal';
  if (s.annexations.some((one) => one.of === of)) return 'alreadyAnnexing';
  if (turnsToServe(w, s, of) > 0) return 'newVassal';
  if (opinionOf(w, s, by, of) < w.bundle.balance.vassals.annexAt) return 'tooCold';
  if (country.kind === 'chieftain' && !isWeaker(w, s, of, by)) return 'notWeaker';
  if (enemiesOf(s, of).length > 0) return 'theyAreAtWar';
  if (!isWithinReach(w, s, by, of)) return 'tooDistant';
  if (recentlyRefused(s, by, of)) return 'tooSoon';
  return hasTicket(s, by) ? null : 'noTicket';
}

export interface AnnexOffer { total: number; perTurn: number; turns: number; /** What each province costs, all together the total but for rounding. */ prices: Record<number, number>; /** What the treasury and the books of today would leave open. */ missing: number }
/** What every province of a country costs: what was agreed on, or else its part of the price of the whole country today, by its points. */
function pricesOf(w: World, s: GameState, by: number, of: number): Record<number, number> {
  const turns = w.bundle.balance.vassals.annexTurns;
  const land = provincesOf(s, of).map((province) => ({ province, points: w.rules.peace.provincePoints(w, s, province, province === s.factions[of]?.capital) }));
  const all = land.reduce((sum, { points }) => sum + points, 0);
  const total = Math.ceil(w.rules.relations.annexPrice(w, s, by, of) / turns) * turns;
  const agreed = s.consents.find((one) => one.by === by && one.of === of)?.prices ?? {};
  return Object.fromEntries(land.map(({ province, points }) => [province, agreed[province] ?? (all > 0 ? (total * points) / all : 0)]));
}

/** What it would cost to buy some provinces of a country from today on. */
export function annexOffer(w: World, s: GameState, by: number, of: number, provinces: readonly number[]): AnnexOffer {
  const turns = w.bundle.balance.vassals.annexTurns;
  const whole = pricesOf(w, s, by, of);
  const prices = Object.fromEntries(provinces.map((province) => [province, whole[province] ?? 0]));
  // Parts that add up to a whole number must not cost one more because of the way they are stored.
  const perTurn = Math.ceil(provinces.reduce((sum, province) => sum + (prices[province] ?? 0), 0) / turns - 1e-6);
  const total = perTurn * turns;
  const { money, change, inflation, repairs } = booksOf(w, s, by);
  // Nothing melts away of what is owed for a purchase, and walls are whole again one day.
  return { total, perTurn, turns, prices, missing: Math.max(0, total - money - turns * (change + inflation + repairs)) };
}

export const hasAgreed = (s: GameState, by: number, of: number): boolean => s.consents.some((one) => one.by === by && one.of === of);

/** Asks a country for some of its provinces when nothing stands in the way, and begins to pay when it agrees. The price is fixed now. */
export function startAnnexation(w: World, s: GameState, by: number, of: number, provinces: readonly number[]): TurnEvent[] | AnnexProblem {
  const problem = annexProblem(w, s, by, of);
  if (problem) return problem;
  const isTheirs = provinces.every((province) => s.owner[province] === of + 1) && new Set(provinces).size === provinces.length;
  if (provinces.length === 0 || !isTheirs) return 'badTarget';
  spendTicket(s, by);
  if (!hasAgreed(s, by, of)) {
    if (random(s) >= w.rules.relations.agreeChance(w, s, by, of)) {
      s.refusals.push({ sides: [by, of], until: s.turn + w.bundle.balance.vassals.retry });
      return [{ type: 'annexRefused', by, of }];
    }
    // Also for those not asked now: what is left later does not get dearer.
    s.consents.push({ by, of, prices: pricesOf(w, s, by, of) });
  }
  // Whoever asks them again leaves it at that for now.
  for (const ballot of s.ballots) if (ballot.by === by) ballot.open = ballot.open.filter(({ province }) => !provinces.includes(province));
  s.ballots = s.ballots.filter(({ open }) => open.length > 0);
  const { perTurn, turns, prices } = annexOffer(w, s, by, of, provinces);
  s.annexations.push({ by, of, left: turns, perTurn, prices });
  return [{ type: 'annexStarted', by, of }];
}

/** A war of the country that is bought makes everything wait: neither money nor turns count. */
export const isWaiting = (s: GameState, { of }: Annexation): boolean => enemiesOf(s, of).length > 0;

/** Takes one payment for each purchase, the oldest first, and gives it to the vassal; chieftains have no treasury. Runs after the wages; what cannot be paid ends. */
export function payAnnexations(w: World, s: GameState): TurnEvent[] {
  return [...s.annexations].flatMap((one): TurnEvent[] => {
    if (opinionOf(w, s, one.by, one.of) < w.bundle.balance.vassals.annexAt) return stopAnnexations(s, one.of, 'cold');
    // Everything is paid when a war has put off the vote.
    if (isWaiting(s, one) || one.left <= 0) return [];
    const buyer = s.factions[one.by];
    if (!buyer || buyer.money < one.perTurn) return stopAnnexations(s, one.of, 'money');
    buyer.money -= one.perTurn;
    const seller = s.factions[one.of];
    if (seller?.kind === 'major') seller.money += one.perTurn;
    one.left--;
    return [];
  });
}
