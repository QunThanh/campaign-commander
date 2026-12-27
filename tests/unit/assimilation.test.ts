import { describe, expect, test } from 'vitest';
import { assimilate, assimilateEverywhere, assimilationProblem, stopAssimilation } from '../../src/core/assimilation.ts';
import { applyCommand } from '../../src/core/commands.ts';
import { booksOf } from '../../src/core/economy.ts';
import { changeHands, menOf, type GameState, type TurnEvent } from '../../src/core/state.ts';
import { runTurn } from '../../src/core/turn.ts';
import { testGame, type Setup, type TestGame } from '../helpers/world.ts';

const B = 1;
/** No children are born, so that costs can be worked out by hand. "b" is 60% foreign unless told otherwise. */
const board = (setup: Partial<Setup> = {}): TestGame => {
  const game = testGame({ links: 'a-b b-c c-x', factions: { me: 'a b c', other: 'x' }, cultures: { b: { one: 0.4, other: 0.6 } }, ...setup });
  game.w.bundle.campaign.population = {};
  return game;
};
const played = ({ w }: TestGame, from: GameState, turns: number): { state: GameState; events: TurnEvent[] } => {
  let state = from;
  const events: TurnEvent[] = [];
  for (let i = 0; i < turns; i++) {
    const turn = runTurn(w, state);
    state = turn.state;
    events.push(...turn.events);
    for (const shares of state.cultures) expect(Object.values(shares).reduce((sum, share) => sum + share, 0)).toBeCloseTo(1, 3);
  }
  return { state, events };
};

describe('30 turns of it', () => {
  test('take foreign people away evenly, until there are none', () => {
    const game = board();
    expect(assimilate(game.w, game.s, 0, B)).toBeNull();
    const half = played(game, game.s, 15);
    expect(half.state.cultures[B]?.other).toBeCloseTo(0.3);
    const end = played(game, half.state, 15);
    expect([end.state.cultures[B], end.state.assimilation[B]]).toEqual([{ one: 1 }, null]);
    expect([...half.events, ...end.events].filter(({ type }) => type === 'assimilated')).toEqual([{ type: 'assimilated', province: B }]);
  });

  test('can be stopped; what is done stays, and starting again takes 30 more from there', () => {
    const game = board();
    assimilate(game.w, game.s, 0, B);
    const { state } = played(game, game.s, 10);
    expect(stopAssimilation(state, 0, B)).toBeNull();
    expect(played(game, state, 3).state.cultures[B]?.other).toBeCloseTo(0.4);
    assimilate(game.w, state, 0, B);
    expect(state.assimilation[B]?.left).toBe(30);
    expect(played(game, state, 15).state.cultures[B]?.other).toBeCloseTo(0.2);
  });

  test('several foreign cultures go together', () => {
    const game = board({ cultures: { b: { one: 0.1, other: 0.6, third: 0.3 } } });
    assimilate(game.w, game.s, 0, B);
    const { state } = played(game, game.s, 10);
    expect(state.cultures[B]?.other).toBeCloseTo(0.4);
    expect(state.cultures[B]?.third).toBeCloseTo(0.2);
  });

  test('then all of the people can be called up', () => {
    const game = board({ cultures: { b: { other: 1 } } });
    const available = (s: GameState) => game.w.rules.recruit.available(game.w, s, B);
    expect(available(game.s)).toBe(2500);
    assimilate(game.w, game.s, 0, B);
    expect(available(played(game, game.s, 30).state)).toBe(5000);
  });

  test('cost the people 1 point of stability a turn', () => {
    const game = board();
    game.s.stability[B] = 60;
    const change = () => game.w.rules.stability.change(game.w, game.s, B).assimilation;
    expect(change()).toBe(0);
    assimilate(game.w, game.s, 0, B);
    expect(change()).toBe(-1);
    // 2 for the taxes, 1 for this, and 3 for all who are still foreign: 58%.
    expect(played(game, game.s, 1).state.stability[B]).toBeCloseTo(60 + 2 - 1 - 3 * 0.58);
  });
});

describe('the money', () => {
  const foreign = (money: number, setup: Partial<Setup> = {}) => {
    const game = board({ people: { b: 5000 }, cultures: { b: { other: 1 } }, money: { me: money }, ...setup });
    assimilate(game.w, game.s, 0, B);
    return game;
  };
  /** 10,000 + 5,000 + 10,000 people at 10 for 1,000. */
  const TAXES = 250;

  test('5 a turn for 1,000 foreign people, less as they become fewer', () => {
    const game = foreign(1000);
    expect(booksOf(game.w, game.s, 0)).toMatchObject({ assimilation: 25, change: TAXES - 25, isPaused: false });
    const { state } = played(game, game.s, 1);
    expect(state.factions[0]!.money).toBe(1000 + TAXES - 25);
    expect(booksOf(game.w, played(game, game.s, 15).state, 0).assimilation).toBe(13);
  });

  test('wages come first: without enough for both everything waits for a turn', () => {
    const game = foreign(0);
    // 7,000 foot at 35 for 1,000 leave 5.
    const corps = game.corps('me', 'a', 7000);
    expect(booksOf(game.w, game.s, 0)).toMatchObject({ assimilation: 0, change: 5, isPaused: true, isShort: false });
    const { state, events } = played(game, game.s, 1);
    expect([state.factions[0]!.money, state.cultures[B], state.assimilation[B]?.left]).toEqual([5, { other: 1 }, 30]);
    expect(state.stability[B]).toBe(99);
    expect([menOf(state.corps.find(({ id }) => id === corps.id)!), events.some(({ type }) => type === 'deserted')]).toEqual([7000, false]);
  });

  test('nobody owes more because of it', () => {
    const left = (isAt: boolean) => {
      const game = foreign(0);
      if (!isAt) stopAssimilation(game.s, 0, B);
      game.corps('me', 'a', 20_000);
      const { state } = played(game, game.s, 1);
      return [state.factions[0]!.money, state.cultures[B]];
    };
    expect(left(true)).toEqual(left(false));
    expect(left(true)[0]).toBe(TAXES - 700);
  });
});

describe('where', () => {
  test('everywhere with more than 20% of foreign people', () => {
    const game = board({ cultures: { a: { one: 0.8, other: 0.2 }, b: { one: 0.79, other: 0.21 }, c: { other: 1 } } });
    expect(assimilateEverywhere(game.w, game.s, 0)).toEqual({ provinces: [1, 2], cost: 61 });
    const { state, problem } = applyCommand(game.w, game.s, { type: 'assimilateAll' });
    expect([problem, state.assimilation.map(Boolean)]).toEqual([null, [false, true, true, false]]);
    expect(assimilateEverywhere(game.w, state, 0)).toEqual({ provinces: [], cost: 0 });
    expect(applyCommand(game.w, state, { type: 'assimilateAll' }).problem).toBe('sameCulture');
  });

  test('only at home, once, and where there is somebody to assimilate', () => {
    const { w, s } = board();
    const problems = () => [0, 1, 3].map((province) => assimilationProblem(w, s, 0, province));
    expect(problems()).toEqual(['sameCulture', null, 'notYours']);
    expect(stopAssimilation(s, 0, B)).toBe('notAssimilating');
    assimilate(w, s, 0, B);
    expect([assimilate(w, s, 0, B), stopAssimilation(s, 1, B)]).toEqual(['alreadyAssimilating', 'notYours']);
    s.occupier[B] = 2;
    expect([assimilationProblem(w, s, 0, B), stopAssimilation(s, 0, B), assimilateEverywhere(w, s, 0).provinces]).toEqual(['notYours', 'notYours', []]);
  });

  test('a new owner or an occupier puts an end to it', () => {
    for (const to of [{ owner: 2 }, { occupier: 2 }]) {
      const { w, s } = board();
      assimilate(w, s, 0, B);
      changeHands(s, B, to);
      expect(s.assimilation[B]).toBeNull();
    }
  });

  test('the player does it with commands', () => {
    const { w, s } = board();
    const begun = applyCommand(w, s, { type: 'assimilate', province: B });
    expect([begun.problem, begun.state.assimilation[B]]).toEqual([null, { left: 30, from: { other: 0.6 } }]);
    const ended = applyCommand(w, begun.state, { type: 'stopAssimilation', province: B });
    expect([ended.problem, ended.state.assimilation[B]]).toEqual([null, null]);
  });

  test('not in a campaign without cultures', () => {
    const { w, s } = board();
    s.cultures = s.cultures.map(() => ({}));
    expect([assimilationProblem(w, s, 0, B), assimilateEverywhere(w, s, 0)]).toEqual(['sameCulture', { provinces: [], cost: 0 }]);
  });
});
