import { friendly, helpedBy, isPair, warBetween, type Side } from './diplomacy.ts';
import { canGiveUp, connectedOf, type DemandProblem } from './peace.ts';
import type { World } from './rules.ts';
import type { Demand, GameState, Share, War } from './state.ts';

// What the helpers of a winner get. Everybody pays with the points it has earned itself.

const SIDES = [0, 1] as const;
/** Rounding errors in prices must not cost anybody a province. */
const TOLERANCE = 1e-9;

/** The points a country has earned in a war, as a main country or as a helper. */
export const pointsOf = (w: World, s: GameState, war: War, faction: number): number => w.rules.peace.score(w, s, war, faction).points;

/** The side a country helps, or null when it is a main country or has no part in the war. */
const helpedSide = (s: GameState, war: War, faction: number): Side | null => SIDES.find((side) => helpedBy(s, war, side).includes(faction)) ?? null;

/** What `loser` has to give to the other side of a war: all it owns, but not what a third country holds. */
export function isTheirs(s: GameState, war: War, loser: number, province: number): boolean {
  const side: Side = war.sides[0] === loser ? 1 : 0;
  const holder = (s.occupier[province] ?? 0) - 1;
  return s.owner[province] === loser + 1 && (holder < 0 || holder === war.sides[side] || helpedBy(s, war, side).includes(holder));
}

export function sharePrice(w: World, s: GameState, war: War, { faction, provinces, money, men = 0 }: Share): number {
  const loser = war.sides[helpedSide(s, war, faction) === 1 ? 0 : 1];
  return provinces.reduce((sum, province) => sum + w.rules.peace.landPrice(w, war, loser, province), 0) + money / w.rules.peace.moneyPerPoint(w) + men / w.rules.peace.menPerPoint(w);
}

/** Why a helper cannot get its share, or null. `taken`: provinces others get, `moneyLeft`: what they leave of the money of the loser. */
export function shareProblem(w: World, s: GameState, war: War, share: Share, taken: ReadonlySet<number>, moneyLeft: number): DemandProblem | null {
  const { faction, provinces, money } = share;
  const side = helpedSide(s, war, faction);
  if (side === null) return 'badTarget';
  const loser = war.sides[side === 0 ? 1 : 0];
  if (new Set(provinces).size !== provinces.length || !provinces.every((province) => !taken.has(province) && isTheirs(s, war, loser, province))) return 'notTheirs';
  if (connectedOf(w, s, faction, provinces).length !== provinces.length) return 'notAdjacent';
  if (!Number.isInteger(money) || money < 0) return 'badMoney';
  if (money > moneyLeft) return 'money';
  return sharePrice(w, s, war, share) > pointsOf(w, s, war, faction) + TOLERANCE ? 'points' : null;
}

/** All shares one after the other: nobody gets what the winner or somebody before it has. */
export function sharesProblem(w: World, s: GameState, war: War, winner: number, demand: Pick<Demand, 'provinces' | 'money' | 'men'>, shares: readonly Share[]): DemandProblem | null {
  const side: Side = war.sides[0] === winner ? 0 : 1;
  const taken = new Set(demand.provinces);
  const loser = war.sides[side === 0 ? 1 : 0];
  const served = new Set<number>();
  let gone = demand.men;
  let left = Math.max(0, s.factions[loser]?.money ?? 0) - demand.money;
  for (const share of shares) {
    if (served.has(share.faction) || helpedSide(s, war, share.faction) !== side) return 'badTarget';
    const problem = shareProblem(w, s, war, share, taken, left);
    if (problem) return problem;
    const { men = 0 } = share;
    if (men !== 0 && (share.faction !== s.player || !canGiveUp(w, s, loser, men, gone))) return 'men';
    gone += men;
    served.add(share.faction);
    for (const province of share.provinces) taken.add(province);
    left -= share.money;
  }
  return null;
}

/** Who has peace with whom once a war is over: everybody on one side with everybody on the other, but not friends and not those with a war of their own. */
export function trucesAfter(s: GameState, war: War): [number, number][] {
  const party = (side: Side) => [war.sides[side], ...helpedBy(s, war, side)];
  return party(0).flatMap((a) => party(1).flatMap((b): [number, number][] => {
    const isMain = isPair(war.sides, a, b);
    return isMain || (!warBetween(s, a, b) && !friendly(s, a, b)) ? [[a, b]] : [];
  }));
}
