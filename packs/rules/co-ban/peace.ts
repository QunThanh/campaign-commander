import type { Rules, World } from '../../../src/core/rules.ts';
import { otherOf, principalOf, punishedIn, sideOfMain, vassalsOf, warBetween, type Side } from '../../../src/core/diplomacy.ts';
import { hasPrevailed } from '../../../src/core/peace.ts';
import { holderOf, menOf, type GameState, type War } from '../../../src/core/state.ts';

/** Everything a country can throw into a war: the land it holds and its men, in points. */
export const strengthOf = (w: World, s: GameState, faction: number): number => peace.strengths(w, s)[faction] ?? 0;

/** What counts when a ceasefire is considered: who has money can go on fighting. */
function meansOfAll(w: World, s: GameState, factions: readonly number[]): number {
  const strengths = w.rules.peace.strengths(w, s);
  return factions.reduce((sum, faction) => sum + (strengths[faction] ?? 0) + Math.max(0, s.factions[faction]?.money ?? 0) / peace.moneyPerPoint(w), 0);
}

/** The means of a main country against another one. When one of the two is punished everybody on its side counts, vassals too: to be stronger than the leader alone is not enough. */
export function meansAgainst(w: World, s: GameState, faction: number, other: number): number {
  const war = warBetween(s, faction, other);
  if (!war?.isPunitive) return meansOfAll(w, s, [faction]);
  const party = [faction, ...war.helpers[sideOfMain(war, faction)].map((helper) => helper.faction)];
  return meansOfAll(w, s, party.flatMap((one) => [one, ...vassalsOf(s, one)]));
}

/** The side a country fights on, as its main country or as a helper. */
const sideIn = (war: War, country: number): Side => (war.sides[1] === country || war.helpers[1].some(({ faction }) => faction === country) ? 1 : 0);

/** Who is credited with holding a province of `loser`, or -1. */
function takers(s: GameState, loser: number): (province: number) => number {
  const known = new Map<number, number>([[0, -1]]);
  return (province) => {
    const occupier = s.occupier[province] ?? 0;
    const taker = known.get(occupier) ?? principalOf(s, occupier - 1, loser);
    known.set(occupier, taker);
    return taker;
  };
}

const peace: Rules['peace'] = {
  strengths(w, s) {
    const land = s.factions.map(() => 0);
    const men = s.factions.map(() => 0);
    s.owner.forEach((_, province) => {
      const holder = holderOf(s, province) - 1;
      if (holder >= 0) land[holder] = (land[holder] ?? 0) + peace.provincePoints(w, s, province, province === s.factions[holder]?.capital);
    });
    for (const corps of s.corps) men[corps.faction] = (men[corps.faction] ?? 0) + menOf(corps);
    return land.map((points, i) => points + (men[i] ?? 0) / peace.menPerPoint(w));
  },

  provincePoints(w, s, province, isCapital) {
    const { capitalBase, provinceBase, perBuilding, maxBuildings } = w.bundle.balance.peace;
    return (isCapital ? capitalBase : provinceBase) + perBuilding * Math.min(maxBuildings, s.buildings[province]?.length ?? 0);
  },

  weariness(w, s, war) {
    const { wearyAfter, wearyPerTurn } = w.bundle.balance.peace;
    return Math.min(1, Math.max(0, s.turn - war.since - wearyAfter) * wearyPerTurn);
  },

  score(w, s, war, country) {
    const numbers = w.bundle.balance.peace;
    const side = otherOf(sideIn(war, country));
    const loser = war.sides[side];
    const stake = war.stakes[side];
    // The capital of the day the war began: a country that has to move its capital does not lose it twice.
    const { capital } = stake;
    const owned = s.owner.flatMap((owner, province) => (owner === loser + 1 ? [province] : []));
    const party = [war.sides[otherOf(side)], ...war.helpers[otherOf(side)].map(({ faction }) => faction)];
    const takerOf = takers(s, loser);
    const taken = owned.filter((province) => party.includes(takerOf(province)));
    const worth = (province: number) => stake.land[province] ?? 0;
    const holdsCapital = taken.includes(capital);

    const total = stake.landPoints + stake.men / numbers.menPerPoint;
    const land = taken.reduce((sum, province) => (province === capital ? sum : sum + worth(province)), 0);
    const earned = land + Math.min(stake.killed, stake.men) / numbers.menPerPoint;
    const share = holdsCapital ? numbers.capitalProgress : 0;
    const everything = owned.length > 0 && taken.length === owned.length;
    // What is earned beyond 100% buys nothing.
    const points = (holdsCapital ? worth(capital) : 0) + Math.min(earned, total * (1 - share));
    // Time brings the end closer, but it earns nothing.
    const progress = everything ? 1 : Math.min(1, share + (total > 0 ? earned / total : 0) + peace.weariness(w, s, war));
    if (party.length === 1) return { progress, points };

    // Everybody has the part of it that it has done.
    const byHelpers = Object.values(stake.killedBy).reduce((sum, men) => sum + men, 0);
    const killed = country === party[0] ? stake.killed - byHelpers : (stake.killedBy[country] ?? 0);
    const counted = stake.killed > 0 ? (Math.min(stake.killed, stake.men) * killed) / stake.killed : 0;
    const done = taken.reduce((sum, province) => (takerOf(province) === country ? sum + worth(province) : sum), counted / numbers.menPerPoint);
    const all = (holdsCapital ? worth(capital) : 0) + earned;
    return { progress, points: all > 0 ? (points * done) / all : 0 };
  },

  landPrice(w, war, loser, province) {
    const { normalPriceUpTo, provinceBase } = w.bundle.balance.peace;
    const stake = war.stakes[war.sides[0] === loser ? 0 : 1];
    return (stake.land[province] ?? provinceBase) * Math.max(1, Math.sqrt(stake.landPoints / normalPriceUpTo));
  },

  menPerPoint: (w) => w.bundle.balance.peace.menPerPoint,
  moneyPerPoint: (w) => w.bundle.balance.economy.moneyPerPoint,
  vassalPrice: (w, points) => w.bundle.balance.vassals.peaceShare * points,

  ceasefireChance(w, s, proposer, other) {
    const { ceasefireMin, ceasefireMax } = w.bundle.balance.peace;
    const war = warBetween(s, proposer, other);
    if (war && hasPrevailed(w, s, war, proposer)) return 1;
    const [asks, answers] = [meansAgainst(w, s, proposer, other) ** 2, meansAgainst(w, s, other, proposer) ** 2];
    const chance = asks + answers > 0 ? asks / (asks + answers) : 0.5;
    return Math.min(ceasefireMax, Math.max(ceasefireMin, chance));
  },

  termsChance(w, s, by, other, value, lead) {
    const { peace: { ceasefireMin, ceasefireMax, chancePerPoint: usual }, tyranny } = w.bundle.balance;
    const war = warBetween(s, by, other);
    // Whoever is punished can buy its way out.
    const chancePerPoint = war && punishedIn(war) === by ? (tyranny?.chancePerPoint ?? usual) : usual;
    const chance = peace.ceasefireChance(w, s, by, other) - chancePerPoint * (value - lead);
    return Math.min(ceasefireMax, Math.max(ceasefireMin, chance));
  },
};
export default peace;
