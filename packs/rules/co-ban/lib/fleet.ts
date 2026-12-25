import { friendly } from '../../../../src/core/diplomacy.ts';
import { attackable, canCapture, crossesSea, enemyAt, hasPort, heldByFriend, routeOf } from '../../../../src/core/march.ts';
import { isHome } from '../../../../src/core/recruit.ts';
import type { World } from '../../../../src/core/rules.ts';
import { holderOf, isSea, menOf, type Corps, type GameState, type Order } from '../../../../src/core/state.ts';

// How the computer uses the sea. A helper of ai.ts, not a rule file: those lie directly in the folder of the pack.

/** How much stronger than the defence a corps has to be to set out for a coast. */
export const LANDING_ODDS = 1.3;
/** Under way it goes on while it is this much stronger. */
const STILL_WORTH_IT = 1.1;
/** Zones it crosses at most. */
export const LANDING_REACH = 3;
/** Provinces it marches at most to a port. */
const PORT_REACH = 3;
/** The part of its corps a country may have at sea. */
export const FLEET_SHARE = 1 / 3;
/** A corps with a smaller part of its full strength goes home to recover. */
const WORN_OUT = 0.5;

export interface Landing { province: number; odds: number }
/** With the turns until the corps stands at the coast. */
interface Coast extends Landing { turns: number }

const hasSea = ({ graph }: World): boolean => graph.ways.length > graph.neighbours.length;

/** Corps every country may still send to sea: a third of its corps, rounded down, less those that are there. */
export function fleetRoom(w: World, s: GameState): number[] {
  const [all, atSea] = [s.factions.map(() => 0), s.factions.map(() => 0)];
  if (!hasSea(w)) return all;
  for (const { faction, at } of s.corps) {
    all[faction] = (all[faction] ?? 0) + 1;
    if (isSea(s, at)) atSea[faction] = (atSea[faction] ?? 0) + 1;
  }
  return all.map((count, faction) => Math.max(0, Math.floor(count * FLEET_SHARE) - (atSea[faction] ?? 0)));
}

/** Whether each country has a port to embark at, its own or that of an ally. */
export function portsOf(w: World, s: GameState): boolean[] {
  if (!hasSea(w)) return s.factions.map(() => false);
  const holders = new Set(s.owner.flatMap((_, province) => (holderOf(s, province) > 0 && hasPort(w, s, province) ? [holderOf(s, province) - 1] : [])));
  return s.factions.map((_, faction) => [...holders].some((holder) => friendly(s, faction, holder)));
}

/** Whether an order leads a corps on land over the sea. */
export function embarks(w: World, s: GameState, corps: Corps, order: Order): boolean {
  if (isSea(s, corps.at) || (order.type !== 'move' && order.type !== 'attack')) return false;
  // Next door it always walks.
  if (order.to === corps.at || w.graph.neighbours[corps.at]?.includes(order.to)) return false;
  return crossesSea(s, routeOf(w, s, corps, order.to) ?? []);
}

/** Zones a corps can get to by crossing no more than `reach` of them, with the turns that takes. */
function zonesInReach(w: World, s: GameState, corps: Corps, reach = LANDING_REACH): Map<number, number> {
  const { faction, at } = corps;
  const zones = new Map<number, number>();
  if (isSea(s, at)) zones.set(at, 0);
  if (!isSea(s, at)) {
    // A short march over the land of its side comes first.
    const land = new Map([[at, 0]]);
    const pace = w.rules.movement.speed(w, corps);
    for (const [place, steps] of land) {
      if (hasPort(w, s, place) && heldByFriend(s, faction, place)) for (const zone of w.graph.coasts[place] ?? []) if (!zones.has(zone)) zones.set(zone, Math.ceil(steps / pace) + 1);
      if (steps === PORT_REACH) continue;
      for (const next of w.graph.neighbours[place] ?? []) if (!land.has(next) && heldByFriend(s, faction, next) && !enemyAt(s, faction, next)) land.set(next, steps + 1);
    }
  }
  let edge = [...zones.keys()];
  for (let crossed = 1; crossed < reach && edge.length > 0; crossed++) {
    const further: number[] = [];
    for (const zone of edge) for (const next of w.graph.ways[zone] ?? []) {
      if (!isSea(s, next)) continue;
      const turns = (zones.get(zone) ?? 0) + 1;
      if (turns >= (zones.get(next) ?? Infinity)) continue;
      zones.set(next, turns);
      further.push(next);
    }
    edge = further;
  }
  return zones;
}

/** Turns on foot to every province a corps can walk to in less than `limit` turns. */
function walks(w: World, s: GameState, corps: Corps, limit: number): Map<number, number> {
  const pace = w.rules.movement.speed(w, corps);
  const steps = new Map([[corps.at, 0]]);
  for (const [place, step] of steps) {
    if (step >= limit * pace || (place !== corps.at && !w.rules.movement.canPass(s, corps.faction, place))) continue;
    for (const next of w.graph.neighbours[place] ?? []) if (!steps.has(next)) steps.set(next, step + 1);
  }
  return new Map([...steps].map(([place, step]) => [place, Math.ceil(step / pace)]));
}

/** How many times stronger the corps is than what holds the province when it comes from the zone. */
const oddsFrom = (w: World, s: GameState, corps: Corps, zone: number, province: number): number =>
  w.rules.combat.attackPower(w, s, [{ ...corps, at: zone }], province) / Math.max(1, w.rules.combat.defencePower(w, s, province));

/** Coasts at these zones that belong to an enemy, or to nobody if that will do; the easiest first. */
function coastsAt(w: World, s: GameState, corps: Corps, zones: ReadonlyMap<number, number>, isAnyLand = false): Coast[] {
  const from = new Map<number, number>();
  // The zone that is reached first.
  for (const [zone] of [...zones].sort(([, a], [, b]) => a - b)) for (const next of w.graph.ways[zone] ?? []) {
    if (!isSea(s, next) && !from.has(next) && (isAnyLand || holderOf(s, next) > 0) && attackable(s, corps.faction, next)) from.set(next, zone);
  }
  const found = [...from].map(([province, zone]) => ({ province, odds: oddsFrom(w, s, corps, zone, province), turns: (zones.get(zone) ?? 0) + 1 }));
  return found.sort((a, b) => b.odds - a.odds || a.province - b.province);
}

const canLand = (w: World, corps: Corps): boolean => corps.engines === 0 && canCapture(w, corps);

/** The enemy coast that is easiest to take over the sea, or null. */
export function landingFor(w: World, s: GameState, corps: Corps): Landing | null {
  if (!hasSea(w) || !canLand(w, corps) || !s.wars.some(({ sides }) => sides.includes(corps.faction))) return null;
  const worth = coastsAt(w, s, corps, zonesInReach(w, s, corps)).filter(({ odds }) => odds > LANDING_ODDS);
  // Land that is as close on foot is no landing. Only the way that far is looked at: a search over the whole map would be too slow.
  const onFoot = isSea(s, corps.at) || worth.length === 0 ? null : walks(w, s, corps, Math.max(...worth.map(({ turns }) => turns)));
  const best = worth.find(({ province, turns }) => turns < (onFoot?.get(province) ?? Infinity));
  return best ? { province: best.province, odds: best.odds } : null;
}

/** The closest coast where a corps can go ashore, on its own land if there is one. Round enemies if that is possible. */
function ashore(w: World, s: GameState, corps: Corps): number | undefined {
  const { faction, at } = corps;
  const search = (isOpen: (zone: number) => boolean, fits: (province: number) => boolean): number | undefined => {
    const seen = new Set([at]);
    for (const zone of seen) for (const next of w.graph.ways[zone] ?? []) {
      if (!isSea(s, next) && fits(next)) return next;
      if (isSea(s, next) && isOpen(next)) seen.add(next);
    }
    return undefined;
  };
  const isFree = (zone: number) => !enemyAt(s, faction, zone);
  const isOwn = (province: number) => isHome(s, faction, province) && isFree(province);
  const isFriendly = (province: number) => heldByFriend(s, faction, province);
  return search(isFree, isOwn) ?? search(isFree, isFriendly) ?? search(() => true, isFriendly);
}

/** What a corps at sea does next: on to its target while that is worth it, to a better one, or home. */
export function seaOrder(w: World, s: GameState, corps: Corps): Order {
  const { order } = corps;
  // Whoever is on the way to a coast of its side stays on it, or it would turn back at every zone.
  if (order?.type === 'move' && heldByFriend(s, corps.faction, order.to) && routeOf(w, s, corps, order.to)) return { type: 'move', to: order.to };
  if (canLand(w, corps) && menOf(corps) >= corps.full * WORN_OUT) {
    if (order?.type === 'attack' && attackable(s, corps.faction, order.to)) {
      const zone = routeOf(w, s, corps, order.to)?.at(-2);
      if (zone !== undefined && oddsFrom(w, s, corps, zone, order.to) >= STILL_WORTH_IT) return { type: 'attack', to: order.to };
    }
    const landing = landingFor(w, s, corps);
    if (landing) return { type: 'attack', to: landing.province };
  }
  const home = ashore(w, s, corps);
  if (home !== undefined) return { type: 'move', to: home };
  // Nowhere to go: rather any coast than wages for nothing.
  const [last] = canLand(w, corps) ? coastsAt(w, s, corps, zonesInReach(w, s, corps, Infinity), true) : [];
  return last ? { type: 'attack', to: last.province } : { type: 'defend' };
}
