import { expect, test } from 'vitest';
import { Game } from '../../src/core/game.ts';
import type { TurnEvent } from '../../src/core/state.ts';
import { TurnLog } from '../../src/ui/turnLog.ts';
import { testGame } from '../helpers/world.ts';

const built = (province: number): TurnEvent => ({ type: 'built', province, building: 'tower', by: 0 });

/** A game whose turns bring the given events, one list after the other. */
const start = (turns: TurnEvent[][] = []) => {
  const { w, s, p, f } = testGame({ links: 'home-near near-far far-isle', factions: { me: 'home', foe: 'near', third: 'far', fourth: 'isle' }, buildings: { home: ['wall'] } });
  s.wall[p('home')] = 40;
  const left = [...turns];
  const game = new Game(w, s, async (state) => ({ state: { ...state, turn: state.turn + 1 }, events: left.shift() ?? [] }));
  return { game, log: new TurnLog(game), p, f };
};

test('five turns are kept, the newest first, and an empty one takes a place', async () => {
  const { game, log, p } = start([[built(p0)], [built(p0)], [], [built(p0)], [built(p0)], [built(p0)]]);
  for (let i = 0; i < 6; i++) await game.endTurn();
  expect(p('home')).toBe(p0);
  expect(log.groups.map(({ turn }) => turn)).toEqual([7, 6, 5, 4, 3]);
  expect(log.groups.map(({ lines }) => lines.length)).toEqual([1, 1, 1, 0, 1]);
});
const p0 = 0;

test('old words stay when the country they name is gone or has another name', async () => {
  const { game, log } = start([[{ type: 'warDeclared', by: 1, on: 0, just: false }], []]);
  await game.endTurn();
  const words = log.groups[0]!.lines[0]!.words;
  expect(words).toContain('foe');
  game.replace({ ...game.state, factions: game.state.factions.map((one) => ({ ...one, name: 'new' })) });
  await game.endTurn();
  expect(log.groups[1]!.lines.map((line) => line.words)).toEqual([words]);
});

test('what commands cause joins the newest group, once', async () => {
  const { game, log, p, f } = start([[built(p0)]]);
  await game.endTurn();
  expect(game.dispatch({ type: 'declareWar', on: f('foe') })).toBeNull();
  expect(game.dispatch({ type: 'toggleRepair', province: p('home') })).toBeNull();
  expect(log.groups[0]!.turn).toBe(2);
  expect(log.groups[0]!.lines.map(({ icon }) => icon)).toEqual(['hammer', 'sword-clash']);
});

test('what the player may not hear of leaves no line, the rest leads to its province', async () => {
  const { game, log } = start([[{ type: 'clash', province: 2, winner: 1, loser: 2, factions: [1, 2], winnerLost: 5, loserLost: 9 }, built(p0)]]);
  await game.endTurn();
  expect(log.groups[0]!.lines.map(({ place }) => place)).toEqual([p0]);
});

test('after it is disposed of nothing is written any more', async () => {
  const { game, log } = start([[built(p0)]]);
  log.dispose();
  await game.endTurn();
  expect(log.groups.map(({ turn, lines }) => [turn, lines.length])).toEqual([[1, 0]]);
});
