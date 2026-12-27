import { boonOf } from '../../../src/core/boons.ts';
import { friendly } from '../../../src/core/diplomacy.ts';
import { experienceOf } from '../../../src/core/experience.ts';
import { routeOf } from '../../../src/core/march.ts';
import type { Rules, World } from '../../../src/core/rules.ts';
import { corpsAt, holderOf, menOf, type Corps, type GameState, type Unit } from '../../../src/core/state.ts';

// Shares of men, all from the mockup's resolve() and clash().
const WINNER_LOSES = 0.35;
const BEATEN_DEFENDER_KEEPS = 0.5;
const REPULSED_LOSES = 0.25;
const REPULSED_LOSES_MAX = 0.6;
const HOLDER_LOSES = 0.25;
const HOLDER_LOSES_MAX = 0.4;
const CLASH_WINNER_LOSES = 0.3;
const CLASH_LOSER_KEEPS = 0.4;
/** Walls that fall in one assault take less damage than walls that are battered turn after turn. */
const WALL_DAMAGE_WHEN_WON = 0.6;

/** Men of a unit, counted lower for every era it is behind. */
const strength = (w: World, unit: Unit): number => unit.men * (1 - w.bundle.balance.combat.eraLagPenalty * unit.lag);

/** The difficulty makes every country of the computer stronger or weaker, allies too. The player's numbers never change. */
const level = (w: World, s: GameState, faction: number): number => (faction === s.player ? 1 : w.bundle.balance.difficulty[s.difficulty].power);

/** The province or sea zone a corps attacks from: its own when next to the target, else the last one on its way. */
function lastStop(w: World, s: GameState, corps: Corps, province: number): number {
  if (corps.at === province || w.graph.ways[corps.at]?.includes(province)) return corps.at;
  return routeOf(w, s, corps, province)?.at(-2) ?? corps.at;
}

function corpsAttack(w: World, s: GameState, corps: Corps, province: number): number {
  const { attack, cavalryClass, buildings, combat: numbers } = w.bundle.balance;
  const cavalry = (s.buildings[corps.at]?.includes(buildings.stable) ? 1 + numbers.stableBonus : 1) * (1 + boonOf(w, s, corps.faction, 'cavalry'));
  const factor = (unit: Unit) => (attack[unit.class] ?? 1) * (unit.class === cavalryClass ? cavalry : 1);
  return corps.units.reduce((sum, unit) => sum + strength(w, unit) * factor(unit), 0) * level(w, s, corps.faction) * experienceOf(w.bundle.balance, corps) * (1 + boonOf(w, s, corps.faction, 'attack'));
}

function corpsDefence(w: World, s: GameState, corps: Corps): number {
  const { defence, combat: numbers } = w.bundle.balance;
  const stances = { defend: numbers.defendStance, merge: numbers.defendStance, attack: numbers.attackStance, move: 1, bombard: 1 };
  const power = corps.units.reduce((sum, unit) => sum + strength(w, unit) * (defence[unit.class] ?? 1), 0);
  return power * (corps.order ? stances[corps.order.type] : 1) * level(w, s, corps.faction) * experienceOf(w.bundle.balance, corps) * (1 + boonOf(w, s, corps.faction, 'defence'));
}

/** Men who hold a province besides the corps when none is missing. */
function militia(w: World, s: GameState, province: number): number {
  const holder = holderOf(s, province);
  if (holder === 0) return s.garrison[province] ?? 0;
  const { buildings, combat: numbers } = w.bundle.balance;
  const ofLand = s.buildings[province]?.includes(buildings.citadel) ? numbers.militia : numbers.openMilitia;
  return (s.factions[holder - 1]?.capital === province ? numbers.capitalMilitia : ofLand) * level(w, s, holder - 1);
}

const combat: Rules['combat'] = {
  attackPower: (w, s, attackers, province) =>
    attackers.reduce((sum, corps) => sum + corpsAttack(w, s, corps, province), 0) * (1 + combat.jointBonus(w, s, attackers, province)),

  defencePower(w, s, province) {
    const holder = holderOf(s, province);
    const guards = holder > 0 ? corpsAt(s, province).filter((corps) => friendly(s, corps.faction, holder - 1)) : [];
    return (militia(w, s, province) * (1 - (s.militiaLost[province] ?? 0)) + combat.fieldPower(w, s, guards)) * combat.fortification(w, s, province);
  },

  militia,

  fieldPower: (w, s, corps) => corps.reduce((sum, one) => sum + corpsDefence(w, s, one), 0),

  workingEngines: (w, corps) => Math.min(corps.engines, Math.floor(menOf(corps) / w.bundle.balance.combat.menPerEngine)),

  fortification(w, s, province) {
    const { buildings, combat: numbers } = w.bundle.balance;
    const has = (building: string) => s.buildings[province]?.includes(building) ?? false;
    return 1 + (numbers.wallBonus * (s.wall[province] ?? 0)) / 100 + (has(buildings.moat) ? numbers.moatBonus : 0) + (has(buildings.tower) ? numbers.towerBonus : 0);
  },

  jointBonus(w, s, attackers, province) {
    const { jointAttackBonus, combat: numbers } = w.bundle.balance;
    const counted = attackers.filter((corps) => menOf(corps) >= numbers.jointMinMen);
    const directions = new Set(counted.map((corps) => lastStop(w, s, corps, province))).size;
    const skill = directions > 1 && counted.some(({ faction }) => faction === s.player) ? boonOf(w, s, s.player, 'joint') : 0;
    return (jointAttackBonus[Math.min(directions, jointAttackBonus.length - 1)] ?? 0) + skill;
  },

  wallDamage(w, s, attackers, won) {
    const { combat: numbers } = w.bundle.balance;
    const damage = attackers.reduce((sum, { units, faction }) => sum + units.reduce((men, unit) => men + strength(w, unit) * numbers.wallDamagePerMan, 0) * (1 + boonOf(w, s, faction, 'siege')), 0);
    return Math.max(numbers.wallDamageMin, Math.min(numbers.wallDamageMax, damage)) * (won ? WALL_DAMAGE_WHEN_WON : 1);
  },

  bombardment(w, s, corps) {
    const { bombardDamage, bombardMax } = w.bundle.balance.combat;
    return Math.min(bombardMax, corps.reduce((sum, one) => sum + combat.workingEngines(w, one) * (1 + boonOf(w, s, one.faction, 'siege')), 0) * bombardDamage);
  },

  shelling(w, damage) {
    const { shellMen, shellMilitia } = w.bundle.balance.combat;
    return { men: Math.min(1, damage * shellMen), militia: Math.min(1, damage * shellMilitia) };
  },

  assaultLosses(_w, ratio, won) {
    if (won) return { attackers: 1 - WINNER_LOSES * ratio, defenders: BEATEN_DEFENDER_KEEPS };
    return {
      attackers: 1 - Math.min(REPULSED_LOSES_MAX, REPULSED_LOSES / Math.max(0.1, ratio)),
      defenders: 1 - Math.min(HOLDER_LOSES_MAX, HOLDER_LOSES * ratio),
    };
  },

  clashLosses: (_w, ratio) => ({ winner: 1 - CLASH_WINNER_LOSES * ratio, loser: CLASH_LOSER_KEEPS }),

  // The closer the fight, the more the men learn from it.
  winWorth: (w, ratio) => 1 + w.bundle.balance.combat.closeWinBonus * ratio,
};
export default combat;
