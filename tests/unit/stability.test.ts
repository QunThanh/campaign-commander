import { describe, expect, test } from 'vitest';
import { forecast, losingStability } from '../../src/core/stability.ts';
import type { TaxLevel } from '../../src/core/packs/types.ts';
import { raiseProblem, reinforceProblem } from '../../src/core/recruit.ts';
import { changeHands, type GameState, type TurnEvent } from '../../src/core/state.ts';
import { runTurn } from '../../src/core/turn.ts';
import { testGame, type Setup, type TestGame } from '../helpers/world.ts';

const FOREIGN = { other: 1 };
/** The player owns its capital "a" and "b"; "x" and "y" belong to a neighbour who is left in peace. */
const land = (setup: Partial<Setup> = {}): TestGame => testGame({ links: 'a-b b-x x-y', factions: { me: 'a b', other: 'x y' }, ...setup });
const B = 1;

/** Plays until `stop` says so, and returns how many turns that took. */
function turnsUntil({ w, s }: TestGame, stop: (state: GameState, events: TurnEvent[]) => boolean): number {
  let state = s;
  for (let turns = 1; turns <= 150; turns++) {
    const next = runTurn(w, state);
    state = next.state;
    if (stop(state, next.events)) return turns;
  }
  return Infinity;
}
const after = ({ w, s }: TestGame, turns = 1): { state: GameState; events: TurnEvent[] } => {
  let result = { state: s, events: [] as TurnEvent[] };
  for (let i = 0; i < turns; i++) result = runTurn(w, result.state);
  return result;
};

describe('how long a province stays quiet', () => {
  test.each<[string, TaxLevel, Record<string, number>, number, number]>([
    ['own culture, high taxes', 'high', { one: 1 }, 25, 50],
    ['own culture, very high taxes', 'extreme', { one: 1 }, 10, 20],
    ['foreign, medium taxes', 'normal', FOREIGN, 50, 100],
  ])('%s', (_name, level, culture, riot, end) => {
    const make = () => {
      const game = land({ cultures: { b: culture } });
      game.s.factions[0]!.taxLevel = level;
      return game;
    };
    expect(forecast(make().w, make().s, B)).toEqual({ riot, secession: end });
    expect(turnsUntil(make(), (_, events) => events.some((event) => event.type === 'riot' && event.province === B))).toBe(riot);
    expect(turnsUntil(make(), (_, events) => events.some((event) => event.type === 'seceded' && event.province === B))).toBe(end);
  });

  test('medium taxes on the own people never end badly, and nothing goes above 100 or below 0', () => {
    const game = land();
    expect(forecast(game.w, game.s, B)).toEqual({ riot: null, secession: null });
    expect(after(game).state.stability).toEqual([100, 100, 100, 100]);
    game.s.factions[0]!.taxLevel = 'extreme';
    game.s.stability[0] = 3;
    game.w.bundle.campaign.rebels = null;
    expect(after(game).state.stability[0]).toBe(0);
  });

  test('a rioting province is only told how long it has until it breaks away; a capital never does', () => {
    const game = land();
    game.s.factions[0]!.taxLevel = 'high';
    game.s.stability = [40, 40, 100, 100];
    expect([0, 1].map((province) => forecast(game.w, game.s, province))).toEqual([{ riot: null, secession: null }, { riot: null, secession: 20 }]);
  });
});

describe('what changes it', () => {
  const change = ({ w, s }: TestGame, province = B) => w.rules.stability.change(w, s, province);

  test('taxes and foreign people, by their share', () => {
    const game = land({ cultures: { b: { one: 0.4, other: 0.6 } } });
    expect(change(game).tax).toBe(2);
    expect(change(game).foreign).toBeCloseTo(-1.8);
    expect(game.w.rules.stability.foreignShare(game.s, B)).toBeCloseTo(0.6);
    expect(after(game).state.stability[B]).toBe(100);
    game.s.factions[0]!.taxLevel = 'high';
    expect(after(game).state.stability[B]).toBe(96.2);
  });

  test('1,000 men of the owner keep order, 999 do not, and more do no more', () => {
    const guard = (setUp: (game: TestGame) => void, setup: Partial<Setup> = {}) => {
      const game = land(setup);
      setUp(game);
      return change(game).guard;
    };
    expect(guard(({ corps }) => { corps('me', 'b', 999); })).toBe(0);
    expect(guard(({ corps }) => { corps('me', 'b', 1000); })).toBe(4);
    expect(guard(({ corps }) => { corps('me', 'b', 2000); corps('me', 'b', 2000); })).toBe(4);
    expect(guard(({ corps }) => { corps('me', 'b', 500); corps('me', 'b', 500); })).toBe(4);
    expect(guard(({ corps }) => { corps('other', 'b', 5000); }, { alliances: ['me-other'] })).toBe(0);
  });

  test('nothing on occupied land, on that of chieftains and on land nobody owns', () => {
    const game = land({ links: 'a-b b-x x-y y-z', factions: { me: 'a b', other: 'x', chief: 'y' }, chieftains: ['chief'], cultures: { b: FOREIGN, y: FOREIGN, z: FOREIGN }, wars: ['me-other'] });
    game.s.factions[0]!.taxLevel = 'extreme';
    game.s.occupier[B] = 2;
    game.s.stability[B] = 60;
    const none = { tax: 0, guard: 0, foreign: 0, assimilation: 0, boon: 0, debt: 0 };
    expect([1, 3, 4].map((province) => change(game, province))).toEqual([none, none, none]);
    expect(after(game).state.stability).toEqual([95, 60, 100, 100, 100]);
  });

  test('a bankrupt country loses 15 points everywhere but on land it does not hold', () => {
    const game = land({ links: 'a-b b-c b-x x-y', factions: { me: 'a b c', other: 'x y' }, wars: ['me-other'], money: { me: -1_000_000 } });
    game.s.occupier[2] = 2;
    Object.assign(game.s.factions[0]!, { debt: 4, isSinking: true });
    expect(change(game).debt).toBe(0);
    game.s.factions[0]!.debt = 6;
    expect([change(game).debt, change(game, 2).debt, change(game, 3).debt]).toEqual([-15, 0, 0]);
    // Once it owes less than before, its people wait and see.
    game.s.factions[0]!.isSinking = false;
    expect(change(game).debt).toBe(0);
    game.s.factions[0]!.isSinking = true;
    // An army it cannot pay, away from the land that is looked at.
    game.corps('me', 'c', 100_000);
    // Medium taxes give 2 of them back.
    expect(after(game).state.stability).toEqual([87, 87, 100, 100, 100]);
    expect(forecast(game.w, game.s, B)).toEqual({ riot: 4, secession: 8 });
    expect(turnsUntil(game, (_, events) => events.some((event) => event.type === 'riot' && event.province === B))).toBe(4);
  });

  test('a new owner starts at 100; land that was only occupied keeps what it had', () => {
    const { s } = land();
    s.stability[B] = 30;
    changeHands(s, B, { occupier: 2 });
    changeHands(s, B, { occupier: 0 });
    expect(s.stability[B]).toBe(30);
    changeHands(s, B, { owner: 2 });
    expect(s.stability[B]).toBe(100);
  });

  test('a campaign without cultures has no foreigners and no numbers that are none', () => {
    const game = land();
    game.s.cultures = game.s.cultures.map(() => ({}));
    for (const faction of game.s.factions) faction.culture = '';
    expect(game.w.rules.stability.foreignShare(game.s, B)).toBe(0);
    expect(change(game)).toEqual({ tax: 2, guard: 0, foreign: 0, assimilation: 0, boon: 0, debt: 0 });
  });
});

describe('a riot', () => {
  const rioting = (stability: number) => {
    const game = land();
    game.s.stability[B] = stability;
    const corps = game.corps('me', 'b', 500, { full: 1000, lost: 500 });
    return { ...game, one: corps };
  };

  test('stops taxes and recruiting at 50, not above', () => {
    const asked = (stability: number) => {
      const { w, s, one } = rioting(stability);
      const { tax, buildings } = w.rules.economy.provinceIncome(w, s, B);
      return [w.rules.stability.isRioting(w, s, B), tax + buildings, raiseProblem(w, s, 0, B, 'infantry', 100), reinforceProblem(w, s, one, 'infantry', 100)];
    };
    expect(asked(50)).toEqual([true, 0, 'rioting', 'rioting']);
    expect(asked(50.01)).toEqual([false, 100, null, null]);
  });

  test('does not keep the wounded from coming back', () => {
    const { w, s, one } = rioting(20);
    expect(w.rules.recruit.recovery(w, s, one)).toBeGreaterThan(0);
  });

  test('is told when it begins and when it is over', () => {
    const game = rioting(51);
    game.s.factions[0]!.taxLevel = 'high';
    expect(after(game).events).toContainEqual({ type: 'riot', province: B });
    game.s.factions[0]!.taxLevel = 'low';
    game.s.stability[B] = 48;
    expect(after(game).events).toContainEqual({ type: 'calmed', province: B });
  });
});

describe('the warning', () => {
  test('names all provinces of the player at once, every turn from 5 turns before', () => {
    const game = testGame({ links: 'a-b b-c c-d d-x', factions: { me: 'a b c d', other: 'x' } });
    game.s.factions[0]!.taxLevel = 'high';
    game.s.factions[1]!.taxLevel = 'high';
    // After this turn b and c have 5 turns left, d has 6, and x is not ours. The capital "a" riots like others.
    game.s.stability = [100, 62, 61, 64, 55];
    const warnings = (state: GameState) => runTurn(game.w, state).events.filter(({ type }) => type === 'unrest');
    expect(warnings(game.s)).toEqual([{ type: 'unrest', provinces: [1, 2], to: 'riot' }]);
    expect(warnings(after(game).state)).toEqual([{ type: 'unrest', provinces: [1, 2, 3], to: 'riot' }]);
    game.s.stability = [10, 12, 100, 100, 100];
    expect(warnings(game.s)).toEqual([{ type: 'unrest', provinces: [1], to: 'secession' }]);
  });
});

test('how many provinces a level of taxes would make restless', () => {
  const game = testGame({ links: 'a-b b-c c-x', factions: { me: 'a b c', other: 'x' } });
  game.corps('me', 'b', 1000);
  const losing = () => (['normal', 'high', 'extreme'] as const).map((level) => losingStability(game.w, game.s, 0, level));
  expect(losing()).toEqual([0, 2, 3]);
  expect(game.s.factions[0]!.taxLevel).toBe('normal');
  game.s.occupier[2] = 2;
  expect(losing()).toEqual([0, 1, 2]);
});

test('men who take up arms: 15% of the people, 500 at least, never more than live there', () => {
  const { w, s } = land({ people: { a: 10_000, b: 2_000, x: 300 } });
  expect([0, 1, 2].map((province) => w.rules.stability.rebels(w, s, province))).toEqual([1500, 500, 300]);
});
