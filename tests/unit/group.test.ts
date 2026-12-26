import { expect, test } from 'vitest';
import { applyCommand, type Command } from '../../src/core/commands.ts';
import { menOf } from '../../src/core/state.ts';
import { runTurn } from '../../src/core/turn.ts';
import { groupOrder, groupTargets, mergeCommands, nextIdle, sendAll } from '../../src/ui/group.ts';
import { testGame, type TestGame } from '../helpers/world.ts';

const board = () => testGame({ links: 'a-b b-x x-y c-z', factions: { me: 'a b c', enemy: 'x y z' }, people: { a: 0 }, wars: ['me-enemy'] });
const player = (game: TestGame) => (command: Command) => {
  const { state, problem } = applyCommand(game.w, game.s, command);
  game.s = state;
  return problem;
};

test('a group can be sent wherever one of its corps can go', () => {
  const { w, s, p, corps } = board();
  const [one, far] = [corps('me', 'a', 1000), corps('me', 'c', 1000)];
  expect(groupTargets(w, s, [one, far], 'attack')).toEqual(new Set([p('x'), p('y'), p('z')]));
  expect(groupTargets(w, s, [], 'attack').size).toBe(0);
});

test('those who can go do, the others are reported', () => {
  const game = board();
  const [one, two, far, busy] = [game.corps('me', 'a', 1000), game.corps('me', 'b', 1000), game.corps('me', 'c', 1000), game.corps('me', 'b', 1000, { order: { type: 'attack', to: 2 }, engaged: true })];
  const attack = { type: 'attack', to: game.p('x') } as const;
  expect(sendAll(player(game), groupOrder([one, two, far, busy], attack))).toEqual({ done: 2, refused: ['noRoute', 'engaged'] });
  expect(game.s.corps.map(({ order }) => order)).toEqual([attack, attack, null, attack]);
});

test('a corps that already stands where the group moves to is left alone', () => {
  const { p, corps } = board();
  const [one, two] = [corps('me', 'a', 1000), corps('me', 'b', 1000)];
  expect(groupOrder([one, two], { type: 'move', to: p('b') })).toEqual([{ type: 'order', corps: one.id, order: { type: 'move', to: p('b') } }]);
  expect(groupOrder([one, two], { type: 'defend' })).toHaveLength(2);
});

test('all merge into the largest, even when they had other plans', () => {
  const game = board();
  const [small, large, other] = [game.corps('me', 'a', 1000), game.corps('me', 'a', 3000), game.corps('me', 'a', 3000)];
  const send = player(game);
  send({ type: 'order', corps: large.id, order: { type: 'merge', into: small.id } });
  expect(sendAll(send, mergeCommands([small, large, other]) ?? [])).toEqual({ done: 3, refused: [] });
  const after = runTurn(game.w, game.s).state.corps;
  expect(after.map((corps) => [corps.id, menOf(corps)])).toEqual([[large.id, 7000]]);
});

test('corps apart, alone or in a fight cannot merge', () => {
  const { corps } = board();
  const [one, two, away] = [corps('me', 'a', 1000), corps('me', 'a', 1000), corps('me', 'b', 1000)];
  expect([mergeCommands([one]), mergeCommands([one, away]), mergeCommands([one, { ...two, engaged: true }])]).toEqual([null, null, null]);
});

test('corps without an order are gone through by their number, round and round', () => {
  const { s, corps } = board();
  const [one, two, three] = [corps('me', 'a', 1000, { number: 3 }), corps('me', 'b', 1000, { number: 1 }), corps('me', 'c', 1000, { number: 2, order: { type: 'defend' } })];
  corps('enemy', 'x', 1000);
  corps('me', 'b', 1000, { number: 4, order: { type: 'attack', to: 2 }, engaged: true });
  expect(nextIdle(s, [])).toBe(two.id);
  expect(nextIdle(s, [two.id])).toBe(one.id);
  expect(nextIdle(s, [one.id])).toBe(two.id);
  // From one that is busy it goes on to the next idle one.
  expect(nextIdle(s, [three.id])).toBe(one.id);
  for (const own of [one, two]) own.order = { type: 'defend' };
  expect(nextIdle(s, [one.id])).toBeNull();
});
