import { otherOf, punishedIn, sideOf } from '../core/diplomacy.ts';
import { goalOf, mayDemand } from '../core/peace.ts';
import type { World } from '../core/rules.ts';
import type { GameState, War } from '../core/state.ts';

/**
 * A war the player fights in, since that turn. `on` is the enemy, `leader` the ally whose war it is, or null when it is that of the player.
 * `ours` and `theirs` say how far each side has come, from 0 to 1, `goals` how far each of them has to come, and `weary` how much of it is due to the length of the war. `punished` is who is punished in it, if anybody.
 */
export interface Front { id: string; on: number; leader: number | null; since: number; ours: number; theirs: number; goals: [number, number]; weary: number; punished: number | null; canDemand: boolean }

/** There is one war at most between two countries, but an enemy may be met in several. */
export const frontId = ({ sides }: War): string => sides.join('-');

/** The own wars of the player and those it helps in, but not those of its vassals. */
export const ownWars = (s: GameState): War[] => s.wars.filter(({ sides, helpers }) => sides.includes(s.player) || helpers.flat().some(({ faction }) => faction === s.player));

/** The wars of the player, the oldest first. */
export function frontsOf(w: World, s: GameState): Front[] {
  const { player } = s;
  return ownWars(s).sort((a, b) => a.since - b.since).map((war) => {
    const side = sideOf(s, war, player) ?? 0;
    const [main, on] = [war.sides[side], war.sides[otherOf(side)]];
    const [ours, theirs] = [main, on].map((one) => w.rules.peace.score(w, s, war, one).progress) as [number, number];
    return { id: frontId(war), on, leader: main === player ? null : main, since: war.since, ours, theirs, goals: [goalOf(w, war, main), goalOf(w, war, on)], weary: w.rules.peace.weariness(w, s, war), punished: punishedIn(war), canDemand: main === player && mayDemand(w, s, war, player) };
  });
}

/** The next one to look at: the first when none is open, null after the last. */
export function nextFront(fronts: readonly Front[], open: string | null): string | null {
  const at = fronts.findIndex(({ id }) => id === open);
  return fronts[at + 1]?.id ?? null;
}
