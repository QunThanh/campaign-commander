import { dropOrder, partiesOf, type Turn } from './battle.ts';
import { hostile } from './diplomacy.ts';
import type { Graph } from './graph.ts';
import { enemyAt, heldByFriend } from './march.ts';
import type { World } from './rules.ts';
import { holderOf, menOf, moveCorps, type Corps, type GameState } from './state.ts';

export type BombardProblem = 'badTarget' | 'friendly' | 'needsWar' | 'noSiege' | 'noWall' | 'tooFar';

/** Provinces at most `steps` borders away, whoever holds them. */
function within(graph: Graph, from: number, steps: number): Set<number> {
  const found = new Set([from]);
  let edge = [from];
  for (let step = 0; step < steps; step++) {
    edge = edge.flatMap((province) => graph.neighbours[province] ?? []).filter((province) => !found.has(province));
    for (const province of edge) found.add(province);
  }
  return found;
}

export function bombardProblem(w: World, s: GameState, corps: Corps, to: number): BombardProblem | null {
  if (s.owner[to] === undefined) return 'badTarget';
  if (heldByFriend(s, corps.faction, to)) return 'friendly';
  const holder = holderOf(s, to);
  if (holder === 0 || !hostile(s, corps.faction, holder - 1)) return 'needsWar';
  if (w.rules.combat.workingEngines(w, corps) === 0) return 'noSiege';
  if (!s.wall[to]) return 'noWall';
  return within(w.graph, corps.at, w.bundle.balance.combat.bombardRange).has(to) ? null : 'tooFar';
}

/** Every province the engines of a corps can fire at, the closest first. */
export function bombardTargets(w: World, s: GameState, corps: Corps): number[] {
  if (w.rules.combat.workingEngines(w, corps) === 0) return [];
  return [...within(w.graph, corps.at, w.bundle.balance.combat.bombardRange)].filter((province) => bombardProblem(w, s, corps, province) === null);
}

/** Engines fire at walls from afar. Only the walls suffer. */
export function bombard(t: Turn): void {
  const { w, s, events, shelled } = t;
  const byTarget = new Map<number, Corps[]>();
  for (const corps of s.corps) {
    const { order } = corps;
    if (order?.type !== 'bombard') continue;
    if (bombardProblem(w, s, corps, order.to) === null) {
      byTarget.set(order.to, [...(byTarget.get(order.to) ?? []), corps]);
      continue;
    }
    events.push({ type: 'orderCancelled', corps: corps.id, faction: corps.faction, province: order.to });
    dropOrder(t, corps);
  }
  for (const [province, corps] of [...byTarget].sort(([a], [b]) => a - b)) {
    const before = s.wall[province] ?? 0;
    const wall = Math.max(0, before - w.rules.combat.bombardment(w, s, corps));
    s.wall[province] = wall;
    shelled.add(province);
    events.push({ type: 'bombarded', province, by: corps.some((one) => one.faction === s.player) ? s.player : (corps[0]?.faction ?? 0), factions: partiesOf(corps, holderOf(s, province) - 1), damage: before - wall, wall });
    if (wall === 0) for (const one of corps) dropOrder(t, one);
  }
}

/** The next province on the way to the nearest own land that has no enemy next door, or undefined when there is none. */
function wayToSafety({ w, s }: Turn, { faction, at }: Corps): number | undefined {
  const isOpen = (province: number) => holderOf(s, province) === faction + 1 && !enemyAt(s, faction, province);
  const isSafe = (province: number) => (w.graph.neighbours[province] ?? []).every((next) => {
    const holder = holderOf(s, next);
    return !(holder > 0 && hostile(s, faction, holder - 1)) && !enemyAt(s, faction, next);
  });
  if (isSafe(at)) return undefined;
  // Each province with the first step that leads to it.
  const firstStep = new Map<number, number>((w.graph.neighbours[at] ?? []).filter(isOpen).map((next) => [next, next]));
  for (const [province, step] of firstStep) {
    if (isSafe(province)) return step;
    for (const next of w.graph.neighbours[province] ?? []) if (next !== at && !firstStep.has(next) && isOpen(next)) firstStep.set(next, step);
  }
  return undefined;
}

/** Engines with too few men around them are taken away from the enemy. */
export function retreatEngines(t: Turn): void {
  const { w, s, events, moved } = t;
  for (const corps of [...s.corps]) {
    // One province a turn, and an order to go somewhere comes first.
    if (moved.has(corps.id) || corps.order?.type === 'move') continue;
    if (corps.engines === 0 || menOf(corps) >= w.bundle.balance.combat.minMen) continue;
    const to = wayToSafety(t, corps);
    if (to === undefined) continue;
    const from = corps.at;
    dropOrder(t, corps);
    corps.cameFrom = from;
    moveCorps(s, corps, to);
    events.push({ type: 'retreated', corps: corps.id, faction: corps.faction, from, to });
  }
}
