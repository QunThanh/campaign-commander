import type { Rules, World } from '../../../src/core/rules.ts';
import { holderOf, menOf, type GameState } from '../../../src/core/state.ts';

/** Everything a country can throw into a war: the land it holds and its men, in points. */
export const strengthOf = (w: World, s: GameState, faction: number): number => peace.strengths(w, s)[faction] ?? 0;

/** What counts when a ceasefire is considered: who has money can go on fighting. */
export const meansOf = (w: World, s: GameState, faction: number): number => strengthOf(w, s, faction) + Math.max(0, s.factions[faction]?.money ?? 0) / peace.moneyPerPoint(w);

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

  score(w, s, war, attacker) {
    const numbers = w.bundle.balance.peace;
    const side = war.sides[0] === attacker ? 1 : 0;
    const loser = war.sides[side];
    const stake = war.stakes[side];
    // The capital of the day the war began: a country that has to move its capital does not lose it twice.
    const { capital } = stake;
    const owned = s.owner.flatMap((owner, province) => (owner === loser + 1 ? [province] : []));
    const taken = owned.filter((province) => s.occupier[province] === attacker + 1);
    const worth = (province: number) => stake.land[province] ?? 0;
    const holdsCapital = taken.includes(capital);

    const total = stake.landPoints + stake.men / numbers.menPerPoint;
    const land = taken.reduce((sum, province) => (province === capital ? sum : sum + worth(province)), 0);
    const earned = land + Math.min(stake.killed, stake.men) / numbers.menPerPoint;
    const share = holdsCapital ? numbers.capitalProgress : 0;
    const everything = owned.length > 0 && taken.length === owned.length;
    return {
      progress: everything ? 1 : Math.min(1, share + (total > 0 ? earned / total : 0)),
      // What is earned beyond 100% buys nothing.
      points: (holdsCapital ? worth(capital) : 0) + Math.min(earned, total * (1 - share)),
    };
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
    const [asks, answers] = [meansOf(w, s, proposer) ** 2, meansOf(w, s, other) ** 2];
    const chance = asks + answers > 0 ? asks / (asks + answers) : 0.5;
    return Math.min(ceasefireMax, Math.max(ceasefireMin, chance));
  },

  termsChance(w, s, by, other, value, lead) {
    const { ceasefireMin, ceasefireMax, chancePerPoint } = w.bundle.balance.peace;
    const chance = peace.ceasefireChance(w, s, by, other) - chancePerPoint * (value - lead);
    return Math.min(ceasefireMax, Math.max(ceasefireMin, chance));
  },
};
export default peace;
