import { alliesOf, allied, enemiesOf, friendly, hostile, warBetween } from '../../../src/core/diplomacy.ts';
import { bombardTargets } from '../../../src/core/bombard.ts';
import { attackable, enemyAt, heldByFriend, nearest, planOf, routeOf } from '../../../src/core/march.ts';
import { canDeclareWar, declareWar, demandProblem, proposeCeasefire, signPeace, type Demand } from '../../../src/core/peace.ts';
import { random, randomIndex } from '../../../src/core/random.ts';
import { corpsLimit, isHome, raiseCorps } from '../../../src/core/recruit.ts';
import { borderingFactions, isFriend, isHated, startEffort } from '../../../src/core/relations.ts';
import type { Rules, World } from '../../../src/core/rules.ts';
import { corpsAt, holderOf, menOf, withCorpsIndex, type Corps, type CorpsKind, type Effort, type GameState, type Order, type TurnEvent, type War } from '../../../src/core/state.ts';
import { strengthOf } from './peace.ts';

// How much stronger than the defence an attacker wants to be.
const AGAINST_ENEMY = 1.1;
const AGAINST_UNOWNED = 1.3;
const ALLY_ALONE = 1.25;
const ALLY_WITH_PLAYER = 0.9;
/** Chance that a lord uses an opening on a given turn. */
const ATTACK_CHANCE = 0.4;

const FIRST_WAR_AFTER = 4;
const MAX_WARS_OF_PLAYER = 2;
const WAR_CHANCE = 0.18;
/** A country this many times weaker than the player thinks about giving up. */
const HOPELESS = 2;
const CEASEFIRE_CHANCE = 0.25;

/** People a province must have to call up before the computer makes a corps of them. It takes them all. */
const WORTH_A_CORPS = 1000;
/** Corps with fewer men join others of their kind. */
const TOO_WEAK = 1000;
/** A corps with a smaller part of its full strength goes home to recover. */
const WORN_OUT = 0.5;

/** Chance that a lord starts to provoke, or to court, a neighbour on a given turn. */
const PROVOKE_CHANCE = 0.12;
const IMPROVE_CHANCE = 0.04;

const DEFEND: Order = { type: 'defend' };

/** How many times stronger the attackers are than what holds the province. */
const odds = (w: World, s: GameState, attackers: Corps[], province: number): number =>
  w.rules.combat.attackPower(w, s, attackers, province) / Math.max(1, w.rules.combat.defencePower(w, s, province));

/** The neighbour that is easiest to take among those that fit. */
function easiest(w: World, s: GameState, corps: Corps, fits: (province: number) => boolean): { province: number; odds: number } | null {
  const targets = (w.graph.neighbours[corps.at] ?? []).filter((next) => fits(next) && attackable(s, corps.faction, next));
  const rated = targets.map((province) => ({ province, odds: odds(w, s, [corps], province) }));
  return rated.sort((a, b) => b.odds - a.odds || a.province - b.province)[0] ?? null;
}

/** The corps with the lowest number stays in the capital, or goes back to it. */
function guardCapital(w: World, s: GameState, corps: Corps): Order {
  const capital = s.factions[corps.faction]?.capital ?? corps.at;
  if (corps.at === capital) return { ...DEFEND };
  const isOurs = heldByFriend(s, corps.faction, capital);
  if (isOurs) return routeOf(w, s, corps, capital) ? { type: 'move', to: capital } : { ...DEFEND };
  const retake = easiest(w, s, corps, (province) => province === capital);
  return retake && retake.odds > AGAINST_ENEMY ? { type: 'attack', to: capital } : { ...DEFEND };
}

/** A weaker enemy corps passing through the country, here or next door. */
function intruder(w: World, s: GameState, corps: Corps): Corps | undefined {
  const places = [corps.at, ...(w.graph.neighbours[corps.at] ?? [])].filter((place) => holderOf(s, place) === corps.faction + 1);
  return places.flatMap((place) => [...corpsAt(s, place)]).find((other) => hostile(s, other.faction, corps.faction) && w.rules.combat.fieldPower(w, s, [other]) < menOf(corps));
}

/** A country needs engines when an enemy has walls and it has none yet. */
function needsSiege(w: World, s: GameState, faction: number): boolean {
  if (s.corps.some((corps) => corps.faction === faction && corps.engines > 0)) return false;
  const enemies = enemiesOf(s, faction).filter((enemy) => s.factions[enemy]?.kind === 'major');
  return s.wall.some((wall, province) => wall > 0 && enemies.includes(holderOf(s, province) - 1));
}

function kindFor(w: World, s: GameState, faction: number, province: number): CorpsKind {
  const { buildings } = w.bundle.balance;
  if (needsSiege(w, s, faction)) return 'siege';
  return s.buildings[province]?.includes(buildings.stable) ? 'cavalry' : 'infantry';
}

function takeUnowned(w: World, s: GameState, corps: Corps): Order | null {
  const target = easiest(w, s, corps, (province) => holderOf(s, province) === 0);
  return target && target.odds > AGAINST_UNOWNED ? { type: 'attack', to: target.province } : null;
}

/** Walls the engines can reach: the capital of an enemy first, then the closest. */
function batter(w: World, s: GameState, corps: Corps): Order | null {
  const targets = bombardTargets(w, s, corps);
  const to = targets.find((province) => s.factions[holderOf(s, province) - 1]?.capital === province) ?? targets[0];
  return to === undefined ? null : { type: 'bombard', to };
}

/** Engines fire at what they can reach, or go where they can reach something. */
function siegeOrder(w: World, s: GameState, corps: Corps): Order {
  const shot = batter(w, s, corps);
  if (shot) return shot;
  const isOpen = (province: number) => heldByFriend(s, corps.faction, province) && !enemyAt(s, corps.faction, province);
  const to = nearest(w, corps.at, isOpen, (at) => bombardTargets(w, s, { ...corps, at }).length > 0);
  return to === undefined ? { ...DEFEND } : { type: 'move', to };
}

/** What a corps does whatever the others plan: engines go to the walls, the weak join each other, the worn out rest at home. */
function ownNeeds(w: World, s: GameState, corps: Corps): Order | null {
  if (corps.engines > 0) return siegeOrder(w, s, corps);
  if (menOf(corps) < TOO_WEAK) {
    const mate = corpsAt(s, corps.at).find((other) =>
      other.id < corps.id && other.faction === corps.faction && other.engines === 0 && !other.engaged && other.order?.type !== 'merge' && menOf(other) < TOO_WEAK);
    if (mate) mate.order = { ...DEFEND };
    if (mate) return { type: 'merge', into: mate.id };
  }
  if (menOf(corps) >= corps.full * WORN_OUT) return null;
  if (isHome(s, corps.faction, corps.at)) return { ...DEFEND };
  const home = nearest(w, corps.at, (province) => heldByFriend(s, corps.faction, province) && !enemyAt(s, corps.faction, province), (province) => isHome(s, corps.faction, province));
  return home === undefined ? null : { type: 'move', to: home };
}

const isThreatened = (w: World, s: GameState, corps: Corps): boolean =>
  (w.graph.neighbours[corps.at] ?? []).some((next) => corpsAt(s, next).some((other) => hostile(s, other.faction, corps.faction)));

/** The guard of a capital fires as well while no enemy is near. */
function guardOrder(w: World, s: GameState, corps: Corps): Order {
  const order = guardCapital(w, s, corps);
  return (order.type === 'defend' && !isThreatened(w, s, corps) ? batter(w, s, corps) : null) ?? order;
}

function lordOrder(w: World, s: GameState, corps: Corps, isGuard: boolean): Order {
  if (s.factions[corps.faction]?.kind === 'chieftain') return { ...DEFEND };
  const needs = ownNeeds(w, s, corps);
  if (needs) return needs;
  if (isGuard) return guardOrder(w, s, corps);
  const prey = intruder(w, s, corps);
  if (prey) return prey.at === corps.at ? { ...DEFEND } : { type: 'move', to: prey.at };
  const target = easiest(w, s, corps, (province) => holderOf(s, province) !== 0);
  if (target && target.odds > AGAINST_ENEMY && random(s) < ATTACK_CHANCE) return { type: 'attack', to: target.province };
  return batter(w, s, corps) ?? (target ? null : takeUnowned(w, s, corps)) ?? { ...DEFEND };
}

/** Player corps and others of its side that reach a province this turn to attack it. */
const attackersOf = (w: World, s: GameState, province: number): Corps[] =>
  s.corps.filter((corps) => corps.order?.type === 'attack' && corps.order.to === province && friendly(s, corps.faction, s.player) && planOf(w, s, corps)?.turns === 1);

function allyOrder(w: World, s: GameState, corps: Corps, isGuard: boolean): Order {
  if (s.factions[corps.faction]?.kind === 'chieftain') return { ...DEFEND };
  const needs = ownNeeds(w, s, corps);
  if (needs) return needs;
  const fronts = (w.graph.neighbours[corps.at] ?? []).filter((next) => holderOf(s, next) !== 0 && attackable(s, corps.faction, next));
  const shared = fronts.find((province) => {
    const others = attackersOf(w, s, province);
    return others.some((other) => other.faction === s.player) && odds(w, s, [...others, corps], province) > ALLY_WITH_PLAYER;
  });
  if (shared !== undefined) return { type: 'attack', to: shared };
  if (isGuard) return guardOrder(w, s, corps);
  const alone = fronts.find((province) => odds(w, s, [corps], province) > ALLY_ALONE);
  if (alone !== undefined) return { type: 'attack', to: alone };
  return batter(w, s, corps) ?? (fronts.length === 0 ? takeUnowned(w, s, corps) : null) ?? { ...DEFEND };
}

/** Ids of the corps with the lowest number of every faction, without those that have engines. */
function guards(s: GameState): Set<number> {
  const lowest = new Map<number, Corps>();
  for (const corps of s.corps) if (corps.engines === 0 && corps.number < (lowest.get(corps.faction)?.number ?? Infinity)) lowest.set(corps.faction, corps);
  return new Set([...lowest.values()].map((corps) => corps.id));
}

// ---------- Peace and war ----------

/** As much land as the points buy: the capital first, then the provinces with most points. */
export function bestDemand(w: World, s: GameState, war: War, winner: number): Demand {
  const loser = war.sides[0] === winner ? war.sides[1] : war.sides[0];
  const capital = s.factions[loser]?.capital;
  const price = (province: number) => w.rules.peace.landPrice(w, war, loser, province);
  const ranked = s.owner.flatMap((owner, province) => (owner === loser + 1 ? [province] : []))
    .sort((a, b) => Number(b === capital) - Number(a === capital) || price(b) - price(a) || a - b);
  let demand: Demand = { provinces: [], men: 0 };
  for (;;) {
    const next = ranked.map((province) => ({ provinces: [...demand.provinces, province], men: 0 }))
      .find((more) => !demand.provinces.includes(more.provinces.at(-1) as number) && demandProblem(w, s, war, winner, more) === null);
    if (!next) return demand;
    demand = next;
  }
}

function demandLand(w: World, s: GameState): TurnEvent[] {
  const events: TurnEvent[] = [];
  for (const war of [...s.wars]) for (const winner of war.sides) {
    if (winner === s.player || !s.wars.includes(war)) continue;
    const { progress } = w.rules.peace.score(w, s, war, winner);
    if (progress < w.bundle.balance.peace.demandAt) continue;
    const demand = bestDemand(w, s, war, winner);
    // Without anything to gain it fights on until there is nothing left to win either.
    if (demand.provinces.length > 0 || progress >= 1) events.push(...signPeace(w, s, war, winner, demand));
  }
  return events;
}

function giveUp(w: World, s: GameState): TurnEvent[] {
  const strength = strengthOf(w, s, s.player);
  return enemiesOf(s, s.player).flatMap((enemy) => {
    if (strength < HOPELESS * strengthOf(w, s, enemy) || random(s) >= CEASEFIRE_CHANCE) return [];
    return proposeCeasefire(w, s, enemy, s.player);
  });
}

function pickWar(w: World, s: GameState): TurnEvent[] {
  // Chieftains never attack, so a war with them is no burden.
  const fronts = enemiesOf(s, s.player).filter((enemy) => s.factions[enemy]?.kind === 'major').length;
  if (s.turn <= FIRST_WAR_AFTER || fronts >= MAX_WARS_OF_PLAYER || random(s) >= WAR_CHANCE) return [];
  const neighbours = new Set(s.owner.flatMap((_, province) =>
    (holderOf(s, province) === s.player + 1 ? (w.graph.neighbours[province] ?? []).map((next) => holderOf(s, next) - 1) : [])));
  const willing = [...neighbours].sort((a, b) => a - b).filter((faction) =>
    s.factions[faction]?.kind === 'major' && canDeclareWar(s, faction, s.player) && isHated(w, s, faction, s.player));
  const by = willing[randomIndex(s, willing.length)];
  if (by === undefined) return [];
  return declareWar(w, s, by, s.player);
}

/** Lords make friends of those who can help or harm them, and enemies of those whose land they want. */
function relate(w: World, s: GameState): void {
  s.factions.forEach((faction, i) => {
    if (faction.kind !== 'major' || !faction.alive || i === s.player) return;
    const running = s.efforts.filter(({ from }) => from === i);
    const wants = (kind: Effort['kind'], chance: number) => !running.some((effort) => effort.kind === kind) && random(s) < chance;
    const [provokes, improves] = [wants('provoke', PROVOKE_CHANCE), wants('improve', IMPROVE_CHANCE)];
    if (!provokes && !improves) return;
    const neighbours = borderingFactions(w, s, i).filter((other) => s.factions[other]?.kind === 'major' && !warBetween(s, i, other));
    if (provokes) {
      const prey = neighbours.filter((other) => !allied(s, i, other) && !isHated(w, s, i, other) && !isFriend(w, s, i, other));
      const target = prey[randomIndex(s, prey.length)];
      if (target !== undefined) startEffort(w, s, i, target, 'provoke');
    }
    if (improves) {
      const useful = neighbours.filter((other) => !isHated(w, s, i, other) && (strengthOf(w, s, other) > strengthOf(w, s, i) || enemiesOf(s, other).some((enemy) => isHated(w, s, i, enemy))));
      const target = useful[randomIndex(s, useful.length)];
      if (target !== undefined) startEffort(w, s, i, target, 'improve');
    }
  });
}

const ai: Rules['ai'] = {
  orders(w, s) {
    withCorpsIndex(s, () => {
      const guarding = guards(s);
      for (const corps of s.corps) {
        if (corps.engaged || friendly(s, corps.faction, s.player)) continue;
        corps.order = lordOrder(w, s, corps, guarding.has(corps.id));
      }
      ai.joinPlayer(w, s);
    });
  },

  joinPlayer(w, s) {
    const allies = alliesOf(s, s.player);
    if (allies.length === 0) return;
    withCorpsIndex(s, () => {
      const guarding = guards(s);
      const free = s.corps.filter((corps) => allies.includes(corps.faction) && !corps.engaged);
      // Earlier choices are dropped first, so the result does not depend on how often this runs.
      for (const corps of free) corps.order = null;
      for (const corps of free) corps.order = allyOrder(w, s, corps, guarding.has(corps.id));
    });
  },

  recruit(w, s) {
    const places = s.owner.flatMap((owner, province) => {
      if (owner === 0 || owner === s.player + 1) return [];
      const men = w.rules.recruit.available(w, s, province);
      return men >= WORTH_A_CORPS ? [{ province, faction: owner - 1, men }] : [];
    });
    // Where the most people are left first.
    places.sort((a, b) => b.men - a.men || a.province - b.province);
    const count = (list: readonly number[]) => list.reduce((counted, one) => counted.set(one, (counted.get(one) ?? 0) + 1), new Map<number, number>());
    const land = count(s.owner);
    withCorpsIndex(s, () => {
      const corps = count(s.corps.map((one) => one.faction));
      for (const { province, faction, men } of places) {
        const has = corps.get(faction) ?? 0;
        // Chieftains only hold their seat.
        const most = s.factions[faction]?.kind === 'chieftain' ? 1 : corpsLimit(w, land.get(faction + 1) ?? 0);
        if (has < most && raiseCorps(w, s, faction, province, kindFor(w, s, faction, province), men) === null) corps.set(faction, has + 1);
      }
    });
  },

  diplomacy(w, s) {
    const events = [...demandLand(w, s), ...giveUp(w, s), ...pickWar(w, s)];
    relate(w, s);
    return events;
  },
};
export default ai;
