import { describe, expect, test } from 'vitest';
import { applyCommand, type Command } from '../../src/core/commands.ts';
import { acceptCeasefire, signPeace } from '../../src/core/peace.ts';
import { changeHands, type GameState, type TurnEvent } from '../../src/core/state.ts';
import { runTurn } from '../../src/core/turn.ts';
import { buildableAt, buildEverywhere, buildProblem, cancelWork, construct, lacking, refundOf } from '../../src/core/works.ts';
import { testGame, type Setup, type TestGame } from '../helpers/world.ts';

/** Everything can be built, and there is no luck in battles. */
const site = (setup: Partial<Setup> = {}): TestGame => {
  const game = testGame({ links: 'a-b b-x x-y', factions: { me: 'a b', other: 'x y' }, ...setup });
  game.w.bundle.balance.buildable = Object.keys(game.w.bundle.balance.construction);
  game.w.bundle.balance.combat.luck = 0;
  return game;
};
const played = (game: TestGame, turns: number, from: GameState = game.s): { state: GameState; events: TurnEvent[] } => {
  let state = from;
  const events: TurnEvent[] = [];
  for (let i = 0; i < turns; i++) {
    const turn = runTurn(game.w, state);
    state = turn.state;
    events.push(...turn.events);
  }
  return { state, events };
};
const sent = (game: TestGame, command: Command): GameState => {
  const { state, problem } = applyCommand(game.w, game.s, command);
  expect(problem).toBeNull();
  return state;
};

describe('building takes turns', () => {
  test('a building of 4 turns ordered on turn 10 stands on turn 14', () => {
    const game = site();
    game.s.turn = 10;
    const ordered = sent(game, { type: 'build', province: 0, building: 'city' });
    expect(ordered.works).toEqual([{ building: 'city', left: 4, turns: 4, paid: 2000 }, null, null, null]);
    const early = played(game, 3, ordered);
    expect([early.state.turn, early.state.buildings[0], early.state.works[0]?.left]).toEqual([13, [], 1]);
    const late = played(game, 3, early.state);
    expect(played(game, 1, early.state).state).toMatchObject({ turn: 14, buildings: [['city'], [], [], []], works: [null, null, null, null] });
    expect([...early.events, ...late.events].filter(({ type }) => type === 'built')).toEqual([{ type: 'built', province: 0, building: 'city', by: 0 }]);
  });

  test('a port stands only at the coast', () => {
    const { w, s } = site({ seas: 'bay', seaLinks: 'a-bay x-bay' });
    expect([buildableAt(w, s, 0, 0).includes('port'), buildableAt(w, s, 0, 1).includes('port')]).toEqual([true, false]);
    expect([buildProblem(w, s, 0, 0, 'port'), buildProblem(w, s, 0, 1, 'port')]).toEqual([null, 'notBuildable']);
    expect(lacking(w, s, 0, 'port')).toEqual([0]);
    expect(buildEverywhere(w, s, 0, 'port')).toEqual({ provinces: [0], cost: 1500 });
  });

  test('two provinces build at once, one province does not', () => {
    const { w, s } = site();
    expect([construct(w, s, 0, 0, 'market'), construct(w, s, 0, 1, 'farm'), construct(w, s, 0, 0, 'farm')]).toEqual([null, null, 'busyBuilding']);
    expect(construct(w, s, 1, 2, 'market')).toBeNull();
    expect(s.factions.map(({ money }) => 1_000_000 - money)).toEqual([2000, 1200]);
  });

  test('why something cannot be built, the first reason first', () => {
    const { w, s } = site({ buildings: { a: ['tower'] }, money: { me: 100 } });
    w.bundle.balance.buildable = ['tower', 'wall', 'farm'];
    expect(buildableAt(w, s, 0, 0)).toEqual(['tower', 'wall', 'farm']);
    expect(['tower', 'wall', 'farm', 'city'].map((building) => buildProblem(w, s, 0, 0, building))).toEqual(['alreadyBuilt', 'needsBuilding', 'noMoney', 'notBuildable']);
    expect(buildProblem(w, s, 0, 2, 'farm')).toBe('notYours');
    s.works[0] = { building: 'medic', left: 1, turns: 1, paid: 0 };
    expect(['tower', 'wall', 'farm'].map((building) => buildProblem(w, s, 0, 0, building))).toEqual(['alreadyBuilt', 'busyBuilding', 'busyBuilding']);
  });

  test('a finished wall has all its health', () => {
    const game = site({ buildings: { a: ['city'] } });
    const ordered = sent(game, { type: 'build', province: 0, building: 'wall' });
    expect(ordered.wall[0]).toBe(0);
    expect(played(game, 2, ordered).state.wall[0]).toBe(0);
    const { state } = played(game, 3, ordered);
    expect([state.buildings[0], state.wall[0], state.repairing[0]]).toEqual([['city', 'wall'], 100, false]);
  });

  test('no work is done in a turn the province is attacked', () => {
    const game = site({ wars: ['me-other'] });
    game.corps('me', 'b', 20_000);
    game.corps('other', 'x', 1000, { order: { type: 'attack', to: 1 } });
    construct(game.w, game.s, 0, 1, 'market');
    construct(game.w, game.s, 0, 0, 'market');
    const { state, events } = played(game, 1);
    expect(events.some((event) => event.type === 'assault' && !event.won)).toBe(true);
    expect(state.works.map((work) => work?.left)).toEqual([1, 2, undefined, undefined]);
  });
});

describe('cancelling', () => {
  test('gives back the turns not done', () => {
    const game = site({ money: { me: 2000 } });
    const { w, s } = game;
    construct(w, s, 0, 0, 'city');
    const later = structuredClone(s);
    expect([s.factions[0]?.money, cancelWork(s, 0, 0), s.factions[0]?.money, s.works[0]]).toEqual([0, null, 2000, null]);
    later.works[0]!.left = 3;
    expect(refundOf(later.works[0]!)).toBe(1500);
    expect([cancelWork(later, 0, 0), later.factions[0]?.money]).toEqual([null, 1500]);
    expect(refundOf({ building: 'x', left: 1, turns: 3, paid: 1000 })).toBe(333);
  });

  test('starting again and again gains nothing', () => {
    const { w, s } = site({ money: { me: 5000 } });
    for (let i = 0; i < 5; i++) { construct(w, s, 0, 0, 'city'); cancelWork(s, 0, 0); }
    expect([s.factions[0]?.money, s.buildings[0]]).toEqual([5000, []]);
  });

  test('gives back what was paid, whatever the price is now', () => {
    const { w, s } = site({ money: { me: 2000 } });
    construct(w, s, 0, 0, 'city');
    w.bundle.balance.construction.city!.price = 9000;
    cancelWork(s, 0, 0);
    expect(s.factions[0]?.money).toBe(2000);
  });

  test('only what we are building ourselves', () => {
    const game = site();
    construct(game.w, game.s, 1, 2, 'farm');
    const problem = (province: number) => applyCommand(game.w, game.s, { type: 'cancelBuild', province }).problem;
    expect([problem(0), problem(2), problem(99)]).toEqual(['notBuilding', 'notYours', 'notYours']);
  });
});

describe('building everywhere', () => {
  const crowd = (money: number, more: Partial<Setup> = {}) => site({ links: 'a-b b-c c-x', factions: { me: 'a b c', other: 'x' }, people: { a: 5000, b: 30_000, c: 20_000 }, money: { me: money }, ...more });

  test('starts with most people and stops with the money', () => {
    const game = crowd(2500);
    expect(buildEverywhere(game.w, game.s, 0, 'market')).toEqual({ provinces: [1, 2], cost: 2400 });
    const state = sent(game, { type: 'buildAll', building: 'market' });
    expect(state.works.map((work) => work?.building)).toEqual([undefined, 'market', 'market', undefined]);
    expect(state.factions[0]?.money).toBe(100);
  });

  test('leaves out provinces that have it, are busy, or lack something', () => {
    const game = crowd(1_000_000, { buildings: { a: ['city'], b: ['city', 'wall'] } });
    expect(buildEverywhere(game.w, game.s, 0, 'wall')).toEqual({ provinces: [0], cost: 1000 });
    game.s.works[0] = { building: 'farm', left: 1, turns: 2, paid: 800 };
    expect(buildEverywhere(game.w, game.s, 0, 'wall')).toEqual({ provinces: [], cost: 0 });
  });

  test('the provinces that lack a building, those where it is on its way included', () => {
    const { w, s } = crowd(1_000_000, { buildings: { c: ['market'] } });
    expect(lacking(w, s, 0, 'market')).toEqual([1, 0]);
    construct(w, s, 0, 1, 'market');
    expect(lacking(w, s, 0, 'market')).toEqual([1, 0]);
    expect(lacking(w, s, 0, 'palace')).toEqual([]);
  });

  test('says why when nothing can be built anywhere', () => {
    const problem = (game: TestGame, building: string) => applyCommand(game.w, game.s, { type: 'buildAll', building }).problem;
    expect(problem(crowd(100), 'market')).toBe('noMoney');
    expect(problem(crowd(5000), 'wall')).toBe('notBuildable');
    expect(problem(crowd(5000), 'palace')).toBe('notBuildable');
  });
});

describe('what is being built is lost when somebody else takes the province', () => {
  const work = { building: 'city', left: 2, turns: 4, paid: 2000 };
  /** Plays the same with and without the work: neither leaves more money than the other. */
  const compare = (make: () => { game: TestGame; place: number; run: () => GameState }) => {
    const [plain, busy] = [make(), make()];
    busy.game.s.works[busy.place] = { ...work };
    const [without, after] = [plain.run(), busy.run()];
    expect(after.works).toEqual(after.works.map(() => null));
    expect(after.buildings[busy.place]).not.toContain('city');
    expect(after.factions.map(({ money }) => money)).toEqual(without.factions.map(({ money }) => money));
  };

  const paths: [string, () => { game: TestGame; place: number; run: () => GameState }][] = [
    ['occupied, then liberated', () => {
      const game = site({ wars: ['me-other'] });
      const mine = game.corps('me', 'a', 60_000);
      game.corps('other', 'x', 20_000, { order: { type: 'attack', to: 1 } });
      return { game, place: 1, run: () => {
        const lost = played(game, 1).state;
        expect(lost.occupier[1]).toBe(2);
        lost.corps.find(({ id }) => id === mine.id)!.order = { type: 'attack', to: 1 };
        const back = played(game, 1, lost).state;
        expect(back.occupier[1]).toBe(0);
        return played(game, 3, back).state;
      } };
    }],
    ['occupied, then given back in a ceasefire', () => {
      const game = site({ wars: ['me-other'] });
      game.corps('other', 'x', 20_000, { order: { type: 'attack', to: 1 } });
      return { game, place: 1, run: () => {
        const { state } = played(game, 1);
        expect(state.occupier[1]).toBe(2);
        acceptCeasefire(game.w, state, 0, 1);
        expect([state.occupier[1], state.owner[1]]).toEqual([0, 1]);
        return played(game, 3, state).state;
      } };
    }],
    ['given away in a peace', () => {
      const game = site({ wars: ['me-other'] });
      return { game, place: 1, run: () => {
        signPeace(game.w, game.s, game.s.wars[0]!, 1, { provinces: [1], men: 0, money: 0 });
        expect(game.s.owner[1]).toBe(2);
        return played(game, 3).state;
      } };
    }],
    ['the land of a chieftain whose seat falls', () => {
      const game = site({ links: 'a-seat seat-far', factions: { me: 'a', chief: 'seat far' }, chieftains: ['chief'], wars: ['me-chief'] });
      game.corps('me', 'a', 20_000, { order: { type: 'attack', to: 1 } });
      return { game, place: 2, run: () => {
        const { state } = played(game, 1);
        expect(state.owner).toEqual([1, 1, 1]);
        return played(game, 3, state).state;
      } };
    }],
  ];
  test.each(paths)('%s', (_name, make) => compare(make));

  test('work goes on when the one who holds the land becomes its owner', () => {
    const { s } = site({ wars: ['me-other'] });
    changeHands(s, 1, { occupier: 2 });
    s.works[1] = { building: 'moat', left: 2, turns: 2, paid: 500 };
    changeHands(s, 1, { owner: 2, occupier: 0 });
    expect([s.owner[1], s.occupier[1], s.works[1]?.building]).toEqual([2, 0, 'moat']);
    changeHands(s, 1, { owner: 2 });
    expect(s.works[1]?.building).toBe('moat');
    changeHands(s, 1, { owner: 1 });
    expect(s.works[1]).toBeNull();
  });
});
