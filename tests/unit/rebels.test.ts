import { describe, expect, test } from 'vitest';
import { opinionOf } from '../../src/core/relations.ts';
import { MAX_FACTIONS, menOf, type GameState, type TurnEvent } from '../../src/core/state.ts';
import { forecast } from '../../src/core/stability.ts';
import { runTurn } from '../../src/core/turn.ts';
import { testGame, warBetween, type Setup, type TestGame } from '../helpers/world.ts';

/** Very high taxes everywhere, and no children are born: a province with less than 5 left breaks away on the next turn. */
const board = (setup: Partial<Setup> & Pick<Setup, 'links' | 'factions'>, ...angry: string[]): TestGame => {
  const game = testGame(setup);
  for (const faction of game.s.factions) faction.taxLevel = 'extreme';
  game.w.bundle.campaign.population = {};
  for (const id of angry) game.s.stability[game.p(id)] = 1;
  return game;
};
const next = ({ w, s }: Pick<TestGame, 'w' | 's'>) => runTurn(w, s);
const secessions = (events: TurnEvent[]) => events.filter((event) => event.type === 'seceded');
const later = ({ w }: TestGame, s: GameState, turns: number): GameState => {
  let state = s;
  for (let i = 0; i < turns; i++) state = runTurn(w, state).state;
  return state;
};

const LAND = { links: 'cap-b b-c cap-d cap-x x-y', factions: { me: 'cap b c d', other: 'x y' } };

describe('provinces without any stability', () => {
  test('neighbours found a country together, others one of their own', () => {
    const game = board({ ...LAND, people: { b: 10_000, c: 20_000, d: 2000 }, cultures: { b: { one: 1 }, c: { other: 1 }, d: { one: 1 } } }, 'b', 'c', 'd');
    const { state, events } = next(game);
    const [cap, b, c, d] = ['cap', 'b', 'c', 'd'].map(game.p) as [number, number, number, number];
    expect(secessions(events)).toEqual([
      { type: 'seceded', province: c, faction: 2, from: [0], provinces: [b, c] }, { type: 'seceded', province: d, faction: 3, from: [0], provinces: [d] },
    ]);
    expect([cap, b, c, d].map((province) => state.owner[province])).toEqual([1, 3, 3, 4]);
    expect(state.factions.slice(2)).toMatchObject([
      { id: 'rebels-1', name: 'Rebels C', kind: 'major', capital: c, alive: true, culture: 'other', money: 500, taxLevel: 'normal', taxed: { level: 'normal', turns: 5 }, isRebel: true },
      { id: 'rebels-2', name: 'Rebels D', culture: 'one', isRebel: true },
    ]);
    expect(state.factions[2]!.color).not.toBe(state.factions[3]!.color);
    const men = (province: number) => state.corps.filter(({ at }) => at === province).map((corps) => ({ faction: corps.faction, men: menOf(corps), class: corps.units[0]?.class }));
    expect([b, c, d].map(men)).toEqual([[{ faction: 2, men: 1500, class: 'levy' }], [{ faction: 2, men: 3000, class: 'levy' }], [{ faction: 3, men: 500, class: 'levy' }]]);
    // Those who took up arms are no longer at home.
    expect([b, c, d].map((province) => state.people[province])).toEqual([8500, 17_000, 1500]);
    expect([b, c, d].map((province) => state.stability[province])).toEqual([100, 100, 100]);
  });

  test('are at war with their old lord at once; nobody else takes sides', () => {
    const { w, s, p } = board(LAND, 'c');
    const { state } = next({ w, s });
    const war = warBetween(state, 0, 2);
    expect(war?.stakes[war.sides.indexOf(2)]).toMatchObject({ capital: p('c'), men: 1500 });
    expect(Object.keys(war!.stakes[war!.sides.indexOf(0)]!.land)).toHaveLength(3);
    expect([[0, 2], [0, 1], [1, 2]].map(([a, b]) => opinionOf(w, state, a!, b!))).toEqual([-100, 10, 10]);
    expect(state.wars).toHaveLength(1);
    expect(state.outcome).toBeNull();
  });

  test('of two lords found one country, at war with both', () => {
    const game = board({ links: 'cap-b b-x x-y', factions: { me: 'cap b', other: 'y x' } }, 'b', 'x');
    const { state, events } = next(game);
    expect(secessions(events)).toMatchObject([{ faction: 2, from: [0, 1], provinces: [1, 2] }]);
    expect([warBetween(state, 0, 2), warBetween(state, 1, 2), warBetween(state, 0, 1)].map(Boolean)).toEqual([true, true, false]);
  });

  test('keep their buildings but not what is being built', () => {
    const game = board({ ...LAND, buildings: { c: ['city', 'wall'] } }, 'c');
    const c = game.p('c');
    game.s.works[c] = { building: 'market', left: 2, turns: 2, paid: 1200 };
    const { state } = next(game);
    expect([state.buildings[c], state.wall[c], state.works[c]]).toEqual([['city', 'wall'], 100, null]);
  });

  test('do not belong to the lord any more when the game is to be won', () => {
    const game = board({ links: 'cap-b', factions: { me: 'cap b', other: '' } }, 'b');
    game.s.factions[1]!.alive = false;
    const { state } = next(game);
    expect(state.outcome).toBeNull();
  });
});

describe('soldiers in a province that breaks away', () => {
  test('of the old lord and its allies go home, without orders', () => {
    const game = board({ ...LAND, alliances: ['me-other'] }, 'c');
    const { p, corps } = game;
    const mine = corps('me', 'c', 500, { order: { type: 'move', to: p('cap') }, resting: true });
    const friend = corps('other', 'c', 3000);
    const { state } = next(game);
    const found = [mine, friend].map(({ id }) => state.corps.find((one) => one.id === id)!);
    expect(found.map(({ at, order, engaged }) => [at, order, engaged])).toEqual([[p('b'), null, false], [p('x'), null, false]]);
    expect(() => later(game, state, 5)).not.toThrow();
  });

  test('with no way home stay and fight', () => {
    const game = board({ links: 'cap-x b-c', factions: { me: 'cap b c', other: 'x' } }, 'b', 'c');
    const mine = game.corps('me', 'c', 900);
    const { state } = next(game);
    expect(state.corps.find(({ id }) => id === mine.id)?.at).toBe(game.p('c'));
    expect(runTurn(game.w, state).events).toContainEqual(expect.objectContaining({ type: 'clash', province: game.p('c') }));
  });

  test('do not stop a war that goes on elsewhere', () => {
    const game = board({ ...LAND, wars: ['me-other'], thinking: true }, 'c');
    game.corps('me', 'c', 3000);
    game.corps('me', 'cap', 5000, { order: { type: 'attack', to: game.p('x') } });
    game.corps('other', 'x', 4000);
    const { state } = next(game);
    expect(secessions(next(game).events)).toHaveLength(1);
    expect(() => later(game, state, 5)).not.toThrow();
  });
});

describe('room on the map', () => {
  const crowded = (last: Partial<GameState['factions'][number]>) => {
    const game = board(LAND, 'c');
    const gone = game.s.factions[1]!;
    while (game.s.factions.length < MAX_FACTIONS) game.s.factions.push({ ...gone, id: `gone-${game.s.factions.length}`, alive: false });
    Object.assign(game.s.factions.at(-1)!, last);
    return game;
  };

  test('without a free place the province stays, as angry as can be', () => {
    const game = crowded({});
    const { state, events } = next(game);
    expect([secessions(events), state.stability[game.p('c')], state.owner[game.p('c')], state.factions.length]).toEqual([[], 1, 1, MAX_FACTIONS]);
  });

  test('nobody is said to break away where there is no place for another country', () => {
    const [full, free] = [crowded({}), crowded({ isRebel: true })];
    const warned = (game: TestGame) => next(game).events.filter((event) => event.type === 'unrest' && event.to === 'secession');
    for (const game of [full, free]) game.s.stability[game.p('c')] = 9;
    expect(forecast(full.w, full.s, full.p('c'))).toEqual({ riot: null, secession: null });
    expect(forecast(free.w, free.s, free.p('c')).secession).toBeGreaterThan(0);
    expect(warned(full)).toEqual([]);
    expect(warned(free)).toHaveLength(1);
  });

  test('a country of rebels that is gone makes room for the next one', () => {
    const game = crowded({ id: 'rebels-1', name: 'Rebels old', isRebel: true });
    const { state, events } = next(game);
    expect(secessions(events)).toMatchObject([{ faction: MAX_FACTIONS - 1 }]);
    expect(state.factions).toHaveLength(MAX_FACTIONS);
    expect(state.factions.at(-1)).toMatchObject({ id: 'rebels-1', name: 'Rebels C', alive: true });
  });

  test('but not one that is still spoken of this turn', () => {
    const game = board(LAND, 'c');
    game.s.factions.push({ ...game.s.factions[1]!, id: 'rebels-1', isRebel: true, alive: true, capital: game.p('y') });
    // It lost its last province: it leaves the game in this turn.
    const { state, events } = next(game);
    expect(events).toContainEqual({ type: 'eliminated', faction: 2 });
    expect(secessions(events)).toMatchObject([{ faction: 3 }]);
    expect(state.factions.map(({ id }) => id)).toEqual(['me', 'other', 'rebels-1', 'rebels-2']);
  });
});

test('in a campaign without rebels nobody breaks away or is said to', () => {
  const game = board(LAND, 'c');
  game.w.bundle.campaign.rebels = null;
  const c = game.p('c');
  expect(forecast(game.w, game.s, c).secession).toBeNull();
  const { state, events } = next(game);
  expect([secessions(events), state.stability[c], state.owner[c]]).toEqual([[], 1, 1]);
});

test('a campaign without cultures has rebels without one', () => {
  const game = board(LAND, 'c');
  game.s.cultures = game.s.cultures.map(() => ({}));
  for (const faction of game.s.factions) faction.culture = '';
  expect(next(game).state.factions[2]).toMatchObject({ culture: '' });
});
