import { friendly, hostile } from './diplomacy.ts';
import { findPath } from './graph.ts';
import type { World } from './rules.ts';
import { corpsAt, holderOf, isSea, menOf, withCorpsIndex, type Corps, type GameState } from './state.ts';

export interface Stop { at: number; turn: number; fight: boolean }
export interface Plan { path: number[]; stops: Stop[]; turns: number }

/** Enemy corps in a province stop everybody who marches in. */
export const enemyAt = (s: GameState, faction: number, province: number): boolean => corpsAt(s, province).some((other) => hostile(s, other.faction, faction));

/** The closest province that fits, on a way through open ones. The place itself does not count. */
export function nearest(w: World, from: number, isOpen: (province: number) => boolean, fits: (province: number) => boolean): number | undefined {
  const seen = new Set([from]);
  for (const at of seen) {
    if (at !== from && fits(at)) return at;
    for (const next of w.graph.neighbours[at] ?? []) if (!seen.has(next) && isOpen(next)) seen.add(next);
  }
  return undefined;
}

/** Land nobody owns can always be attacked, other land only when its holder is an enemy. */
export function attackable(s: GameState, faction: number, province: number): boolean {
  // A zone has no holder either, but there is nothing to take.
  if (isSea(s, province)) return false;
  const holder = holderOf(s, province);
  return holder === 0 || hostile(s, faction, holder - 1);
}

/** Whether a corps has enough men to take a province. Each corps of a joint attack needs them. */
export const canCapture = (w: World, corps: Corps): boolean => menOf(corps) >= w.bundle.balance.combat.captureMen;

export function heldByFriend(s: GameState, faction: number, province: number): boolean {
  const holder = holderOf(s, province);
  return holder > 0 && friendly(s, faction, holder - 1);
}

/** Corps that hold a province together with its holder. With `against` only those who fight any of these countries: a friend that has not been called to the war stands aside. */
export const guardsOf = (s: GameState, province: number, against?: readonly number[]): Corps[] =>
  corpsAt(s, province).filter((corps) => heldByFriend(s, corps.faction, province) && (against?.some((faction) => hostile(s, corps.faction, faction)) ?? true));

export const hasPort = (w: World, s: GameState, province: number): boolean => s.buildings[province]?.includes(w.bundle.balance.buildings.port) ?? false;

export const crossesSea = (s: GameState, path: readonly number[]): boolean => path.some((place) => isSea(s, place));

/** The index on the path where one turn of marching that begins at `from` ends. A step to, from or at sea takes a whole turn. */
export function nextStop(s: GameState, path: readonly number[], from: number, speed: number): number {
  const end = Math.min(path.length - 1, from + speed);
  const isSlow = (step: number) => isSea(s, path[step - 1] ?? 0) || isSea(s, path[step] ?? 0);
  for (let step = from + 1; step <= end; step++) if (isSlow(step)) return Math.max(from + 1, step - 1);
  return end;
}

function turnsAlong(s: GameState, path: readonly number[], speed: number): number {
  let turns = 0;
  for (let at = 0; at < path.length - 1; turns++) at = nextStop(s, path, at, speed);
  return turns;
}

/** Turns of the shortest voyage from land to land: one to embark and one to land. */
const SHORTEST_VOYAGE = 2;

/** Places from where the corps stands to `to`, both included. It goes by sea only when that is faster than by land. */
export function routeOf(w: World, s: GameState, corps: Corps, to: number): number[] | null {
  const { canPass, canStep, stepCost, speed } = w.rules.movement;
  const canLeave = (place: number) => canPass(s, corps.faction, place);
  return withCorpsIndex(s, () => {
    const { neighbours, ways } = w.graph;
    const isByLand = !isSea(s, corps.at) && !isSea(s, to);
    const land = isByLand ? findPath(neighbours, corps.at, to, (a, b) => stepCost(w, s, corps, a, b), canLeave) : null;
    if (ways.length === neighbours.length) return land;
    const pace = speed(w, corps);
    const byLand = land ? turnsAlong(s, land, pace) : Infinity;
    if (byLand <= SHORTEST_VOYAGE) return land;
    // At sea every step takes as long as a whole turn on land.
    const cost = (a: number, b: number) => {
      if (!canStep(w, s, corps.faction, a, b, b === to)) return Infinity;
      return stepCost(w, s, corps, a, b) * (isSea(s, a) || isSea(s, b) ? pace : 1);
    };
    const sea = findPath(ways, corps.at, to, cost, canLeave);
    return sea && turnsAlong(s, sea, pace) < byLand ? sea : land;
  });
}

/** Every place the corps could be sent to. Its own counts only while it stands on foreign land. */
export function reachable(w: World, s: GameState, corps: Corps): number[] {
  const { canPass, canStep } = w.rules.movement;
  const seen = new Set([corps.at]);
  /** Places where the way goes on. */
  const open = new Set([corps.at]);
  for (const at of open) {
    for (const next of w.graph.ways[at] ?? []) {
      if (open.has(next) || !canStep(w, s, corps.faction, at, next, true)) continue;
      seen.add(next);
      if (canPass(s, corps.faction, next) && canStep(w, s, corps.faction, at, next, false)) open.add(next);
    }
  }
  if (isSea(s, corps.at)) seen.delete(corps.at);
  if (heldByFriend(s, corps.faction, corps.at)) seen.delete(corps.at);
  return [...seen].sort((a, b) => a - b);
}

/** Where the corps will be after each turn. The player is shown its own and its allies' plans, so those hold only what the player can know. */
export function planOf(w: World, s: GameState, corps: Corps): Plan | null {
  const { order } = corps;
  if (order?.type !== 'attack' && order?.type !== 'move') return null;
  const path = routeOf(w, s, corps, order.to);
  if (!path) return null;
  const isShown = friendly(s, corps.faction, s.player);
  const knownEnemy = (province: number) => enemyAt(s, corps.faction, province) && (!isShown || w.rules.vision.sees(w, s, s.player, province) !== 'nothing');
  const speed = w.rules.movement.speed(w, corps);
  const end = path.length - 1;
  const stops: Stop[] = [];
  let turn = corps.resting ? 1 : 0;
  if (end === 0) return { path, stops, turns: turn + 1 };
  for (let i = 0; i < end;) {
    turn++;
    let fight = false;
    for (const stop = nextStop(s, path, i, speed); i < stop && !fight;) {
      i++;
      // At its goal a corps only meets others at sea: on land it was sent to fight, or to friends.
      fight = (i < end || isSea(s, path[i] as number)) && knownEnemy(path[i] as number);
    }
    stops.push({ at: path[i] as number, turn, fight });
    if (fight && i < end) turn++;
  }
  return { path, stops, turns: turn };
}

/** What the way by sea costs a corps that stands on land: turns in all, turns at sea, and the wages of those. Null when it stays on land. */
export function voyageOf(w: World, s: GameState, corps: Corps): { turns: number; atSea: number; wages: number } | null {
  const plan = isSea(s, corps.at) ? null : planOf(w, s, corps);
  const zones = plan?.stops.filter(({ at }) => isSea(s, at)) ?? [];
  const [first] = zones;
  if (!plan || !first) return null;
  // Whoever wins a fight on the way rests for a turn.
  const atSea = zones.reduce((sum, { fight, at }) => sum + (fight && at !== plan.path.at(-1) ? 2 : 1), 0);
  return { turns: plan.turns, atSea, wages: atSea * Math.round(w.rules.economy.wage(w, s, { ...corps, at: first.at })) };
}
