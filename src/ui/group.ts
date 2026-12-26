import type { Command, Problem } from '../core/commands.ts';
import type { World } from '../core/rules.ts';
import { menOf, type Corps, type GameState, type Order } from '../core/state.ts';
import { targetsOf, type SendAction } from '../core/targets.ts';

/** Why a command to the game was turned down. */
export type Refusal = Problem | 'busy';

/** Provinces at least one corps of the group can be sent to. */
export function groupTargets(w: World, s: GameState, corps: readonly Corps[], action: SendAction): Set<number> {
  return new Set(corps.flatMap((one) => targetsOf(w, s, one, action)));
}

/** The same order for everybody, except those who already stand where the group is to move. */
export function groupOrder(corps: readonly Corps[], order: Order): Command[] {
  const takers = corps.filter((one) => order.type !== 'move' || one.at !== order.to);
  return takers.map(({ id }) => ({ type: 'order', corps: id, order: { ...order } }));
}

/** Whether all corps stand in the same province. */
export const isTogether = (corps: readonly Corps[]): boolean => corps.every(({ at }) => at === corps[0]?.at);

/** Orders that make one corps of the group, or null when that is not possible. */
export function mergeCommands(corps: readonly Corps[]): Command[] | null {
  if (corps.length < 2 || !isTogether(corps) || corps.some(({ engaged }) => engaged)) return null;
  const [largest, ...others] = [...corps].sort((a, b) => menOf(b) - menOf(a) || a.id - b.id);
  if (!largest) return null;
  // The largest gives up its own plans first: nobody can join a corps that is about to join another.
  return [
    { type: 'order', corps: largest.id, order: { type: 'defend' } },
    ...others.map(({ id }): Command => ({ type: 'order', corps: id, order: { type: 'merge', into: largest.id } })),
  ];
}

/** Carries out commands one after the other. One that is refused does not stop the rest. */
export function sendAll(dispatch: (command: Command) => Refusal | null, commands: readonly Command[]): { done: number; refused: Refusal[] } {
  const refused = commands.flatMap((command) => dispatch(command) ?? []);
  return { done: commands.length - refused.length, refused };
}

/** The own corps without an order that comes after the selected one, by number and round again, or null when all have one. */
export function nextIdle(s: GameState, selected: readonly number[]): number | null {
  const idle = s.corps.filter(({ faction, order, engaged }) => faction === s.player && !order && !engaged).sort((a, b) => a.number - b.number);
  const from = s.corps.find(({ id }) => id === selected[0])?.number ?? 0;
  return (idle.find(({ number }) => number > from) ?? idle[0])?.id ?? null;
}
