import { friendly, hostile } from './diplomacy.ts';
import { findPath } from './graph.ts';
import type { World } from './rules.ts';
import { corpsAt, holderOf, menOf, withCorpsIndex, type Corps, type GameState } from './state.ts';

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
  const holder = holderOf(s, province);
  return holder === 0 || hostile(s, faction, holder - 1);
}

/** Whether a corps has enough men to take a province. Each corps of a joint attack needs them. */
export const canCapture = (w: World, corps: Corps): boolean => menOf(corps) >= w.bundle.balance.combat.captureMen;

export function heldByFriend(s: GameState, faction: number, province: number): boolean {
  const holder = holderOf(s, province);
  return holder > 0 && friendly(s, faction, holder - 1);
}

/** Provinces from where the corps stands to `to`, both included. */
export function routeOf(w: World, s: GameState, corps: Corps, to: number): number[] | null {
  const { canPass, stepCost } = w.rules.movement;
  return withCorpsIndex(s, () => findPath(w.graph, corps.at, to, (a, b) => stepCost(w, s, corps, a, b), (province) => canPass(s, corps.faction, province)));
}

/** Every province the corps could be sent to. Its own place counts only while it stands on foreign land. */
export function reachable(w: World, s: GameState, corps: Corps): number[] {
  const seen = new Set([corps.at]);
  for (const at of seen) {
    if (at !== corps.at && !w.rules.movement.canPass(s, corps.faction, at)) continue;
    for (const next of w.graph.neighbours[at] ?? []) seen.add(next);
  }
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
    for (let step = 0; step < speed && i < end && !fight; step++) {
      i++;
      fight = i < end && knownEnemy(path[i] as number);
    }
    stops.push({ at: path[i] as number, turn, fight });
    if (fight) turn++;
  }
  return { path, stops, turns: turn };
}
