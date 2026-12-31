import { mayDemand } from '../core/peace.ts';
import type { World } from '../core/rules.ts';
import type { GameState } from '../core/state.ts';

/** A war of the player with `on`, since that turn. `ours` and `theirs` say how far each side has come, from 0 to 1. */
export interface Front { on: number; since: number; ours: number; theirs: number; canDemand: boolean }

/** The wars of the player, the oldest first. */
export function frontsOf(w: World, s: GameState): Front[] {
  const { player } = s;
  return s.wars.filter(({ sides }) => sides.includes(player)).sort((a, b) => a.since - b.since).map((war) => {
    const on = war.sides[0] === player ? war.sides[1] : war.sides[0];
    const [ours, theirs] = [player, on].map((side) => w.rules.peace.score(w, s, war, side).progress) as [number, number];
    return { on, since: war.since, ours, theirs, canDemand: mayDemand(w, s, war, player) };
  });
}

/** The next one to look at: the first when none is open, null after the last. */
export function nextFront(fronts: readonly Front[], open: number | null): number | null {
  const at = fronts.findIndex(({ on }) => on === open);
  return fronts[at + 1]?.on ?? null;
}
