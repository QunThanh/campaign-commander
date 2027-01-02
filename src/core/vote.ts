import { isWaiting } from './annex.ts';
import { eliminate, moveCapital, provincesOf, settle } from './peace.ts';
import { drawWishes, pledgeTerms } from './pledges.ts';
import type { World } from './rules.ts';
import { changeHands, handOver, type Ballot, type GameState, type OpenProvince, type TurnEvent } from './state.ts';

// Provinces that have been paid for decide themselves whom they belong to.

/**
 * Gives provinces of a country to another one, which they have chosen. With the last of them come its corps, and the country is gone:
 * its treasury as well. The caller puts the board in order.
 */
export function joinProvinces(w: World, s: GameState, by: number, of: number, provinces: readonly number[]): TurnEvent[] {
  if (provinces.length === 0) return [];
  if (provincesOf(s, of).every((province) => provinces.includes(province))) {
    const { provinces: joined, men } = handOver(s, of, by, 'joined');
    return [{ type: 'annexed', by, of, provinces: joined, men }, ...eliminate(w, s, of)];
  }
  for (const province of provinces) changeHands(s, province, { owner: by + 1, how: 'joined', ...(s.occupier[province] === by + 1 ? { occupier: 0 } : {}) });
  moveCapital(w, s, of);
  return [];
}

/** Lets all provinces vote whose last payment is made. A war of their country puts it off. The caller puts the board in order. */
export function holdVotes(w: World, s: GameState): TurnEvent[] {
  return s.annexations.filter((one) => one.left <= 0 && !isWaiting(s, one)).flatMap((one): TurnEvent[] => {
    const { by, of } = one;
    // Nobody loses this purchase, so it is not told as lost.
    s.annexations = s.annexations.filter((other) => other !== one);
    const asked = Object.keys(one.prices).map(Number).filter((province) => s.owner[province] === of + 1);
    if (asked.length === 0) return [{ type: 'annexStopped', by, of, why: 'lost' }];
    // All of them at once, before the first one joins.
    const votes = asked.map((province) => ({ province, percent: w.rules.relations.support(w, s, by, of, province).percent }));
    const isFor = ({ percent }: { percent: number }) => percent > w.bundle.balance.vote.passAt;
    const [yes, no] = [votes.filter(isFor), votes.filter((vote) => !isFor(vote))];
    const [joined, against] = [yes, no].map((side) => side.map(({ province }) => province)) as [number[], number[]];
    const open = no.map(({ province, percent }) => ({ province, percent, price: one.prices[province] ?? 0, wishes: drawWishes(w, s, province) }));
    const events = joinProvinces(w, s, by, of, joined);
    if (open.length > 0) s.ballots.push({ by, of, bought: 0, open });
    return [{ type: 'voted', by, of, joined, against, percents: yes.map(({ percent }) => percent) }, ...events];
  });
}

// ---------- Those who said no ----------

export type VoteProblem = 'noBallot' | 'tooAgainst' | 'noMoney' | 'nothingToBuild';

/** The open vote of a province on joining a country. */
export function ballotOf(s: GameState, by: number, province: number): { ballot: Ballot; vote: OpenProvince } | null {
  for (const ballot of s.ballots) {
    const vote = ballot.open.find((one) => one.province === province);
    if (ballot.by === by && vote && s.owner[province] === ballot.of + 1) return { ballot, vote };
  }
  return null;
}

/** How many percent are missing in a province, and what they cost now. Everything bought in the same vote before makes it dearer. */
export function persuadeOffer(w: World, s: GameState, ballot: Ballot, province: number): { points: number; cost: number } {
  const vote = ballot.open.find((one) => one.province === province);
  if (!vote) return { points: 0, cost: 0 };
  const points = w.bundle.balance.vote.passAt + 1 - vote.percent;
  return { points, cost: w.rules.relations.persuadePrice(w, vote.price, ballot.bought, points) };
}

export function persuadeProblem(w: World, s: GameState, by: number, province: number): VoteProblem | null {
  const found = ballotOf(s, by, province);
  if (!found) return 'noBallot';
  const { points, cost } = persuadeOffer(w, s, found.ballot, province);
  if (points > w.bundle.balance.vote.maxAdded) return 'tooAgainst';
  return (s.factions[by]?.money ?? 0) < cost ? 'noMoney' : null;
}

export function pledgeProblem(_w: World, s: GameState, by: number, province: number): VoteProblem | null {
  const found = ballotOf(s, by, province);
  if (!found) return 'noBallot';
  return found.vote.wishes.length === 0 ? 'nothingToBuild' : null;
}

/** A province that has been won over leaves the vote and joins at once. */
function winOver(w: World, s: GameState, ballot: Ballot, province: number, how: 'paid' | 'pledged'): TurnEvent[] {
  const { by, of } = ballot;
  ballot.open = ballot.open.filter((one) => one.province !== province);
  if (ballot.open.length === 0) s.ballots = s.ballots.filter((one) => one !== ballot);
  const events = joinProvinces(w, s, by, of, [province]);
  settle(w, s);
  return [{ type: 'persuaded', by, of, province, how }, ...events];
}

/** Pays for what a province lacks to join. The money goes to its country; chieftains have no treasury. */
export function persuade(w: World, s: GameState, by: number, province: number): TurnEvent[] | VoteProblem {
  const [problem, found, buyer] = [persuadeProblem(w, s, by, province), ballotOf(s, by, province), s.factions[by]];
  if (problem || !found || !buyer) return problem ?? 'noBallot';
  const { ballot } = found;
  const { points, cost } = persuadeOffer(w, s, ballot, province);
  const seller = s.factions[ballot.of];
  buyer.money -= cost;
  if (seller?.kind === 'major') seller.money += cost;
  ballot.bought += points;
  return winOver(w, s, ballot, province, 'paid');
}

/** Promises a province the buildings it wants. What they cost is paid when they are built. */
export function pledge(w: World, s: GameState, by: number, province: number): TurnEvent[] | VoteProblem {
  const [problem, found] = [pledgeProblem(w, s, by, province), ballotOf(s, by, province)];
  if (problem || !found) return problem ?? 'noBallot';
  const { ballot, vote: { wishes } } = found;
  const { turns } = pledgeTerms(w, s, by, wishes);
  const events = winOver(w, s, ballot, province, 'pledged');
  // Only now: whatever was promised before ended with the old owner.
  s.pledges[province] = { wishes: [...wishes], left: turns };
  return events;
}
