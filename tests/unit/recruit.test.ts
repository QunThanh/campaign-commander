import { describe, expect, test } from 'vitest';
import { applyCommand } from '../../src/core/commands.ts';
import { signPeace } from '../../src/core/peace.ts';
import { menOf, type Corps, type CorpsKind, type GameState } from '../../src/core/state.ts';
import { runTurn } from '../../src/core/turn.ts';
import { testGame, type Setup, type TestGame } from '../helpers/world.ts';

/** a is the capital; it and b have barracks, c has none. */
const country = (more: Partial<Setup> = {}) => testGame({
  links: 'a-b b-c c-x x-y', factions: { me: 'a b c', enemy: 'x y' }, buildings: { a: ['barracks'], b: ['barracks', 'stable'] }, people: { a: 30_000, b: 20_000, c: 5000 }, ...more,
});
const turns = (game: TestGame, count: number): GameState => {
  let { s } = game;
  for (let i = 0; i < count; i++) s = runTurn(game.w, s).state;
  return s;
};
const available = (game: TestGame, id: string, s = game.s) => game.w.rules.recruit.available(game.w, s, game.p(id));
const raise = (game: TestGame, id: string, men: number, kind: CorpsKind = 'infantry') =>
  applyCommand(game.w, game.s, { type: 'raise', province: game.p(id), kind, men });

describe('what a province can give', () => {
  test('half of its people of the same culture and a quarter of the others', () => {
    // 400 of our own and 100 others: 200 + 25.
    const game = testGame({ links: 'a-b', factions: { me: 'a', other: 'b' }, people: { a: 500, b: 500 }, cultures: { a: { one: 0.8, other: 0.2 }, b: { other: 1 } } });
    expect([available(game, 'a'), available(game, 'b')]).toEqual([225, 125]);
    game.s.cultures = [{}, {}];
    expect(available(game, 'a')).toBe(250);
  });

  test('is a fixed number, whatever stands there, less those who have already gone', () => {
    const game = country();
    expect(['a', 'b', 'c'].map((id) => available(game, id))).toEqual([15_000, 10_000, 2500]);
    game.s = raise(game, 'a', 10_000).state;
    expect([available(game, 'a'), game.s.people[0]]).toEqual([5000, 20_000]);
    game.s = raise(game, 'a', 5000).state;
    expect(raise(game, 'a', 1).problem).toBe('tooFewPeople');
    // Only the people who grow back can be called up again.
    expect(available(game, 'a', turns(game, 1))).toBe(150);
  });

  test('people grow back by 0.5% of the first number and never beyond it', () => {
    const game = country();
    game.s.people = [29_900, 0, 4990, 10_000, 10_000];
    const s = turns(game, 1);
    expect(s.people).toEqual([30_000, 100, 5000, 10_000, 10_000]);
    expect(turns(game, 400).people).toEqual([30_000, 20_000, 5000, 10_000, 10_000]);
  });

  test('nobody joins a corps by himself', () => {
    const game = country();
    game.corps('me', 'a', 1000);
    game.corps('enemy', 'x', 1000);
    expect(turns(game, 10).corps.map(menOf)).toEqual([1000, 1000]);
  });
});

describe('raising a corps', () => {
  test('makes a new one of as many men as asked for, and they leave the population', () => {
    const game = country();
    game.corps('me', 'a', 1000);
    const { state, problem } = raise(game, 'a', 3500);
    expect(problem).toBeNull();
    expect(state.corps.map(menOf)).toEqual([1000, 3500]);
    expect(state.corps[1]).toMatchObject({ faction: 0, number: 2, at: 0, units: [{ class: 'foot', lag: 0, men: 3500 }], full: 3500, lost: 0, engines: 0 });
    expect(state.people[0]).toBe(26_500);
    expect(raise(game, 'c', 1).state.corps[1]?.units).toEqual([{ class: 'levy', lag: 0, men: 1 }]);
  });

  test('stops at three corps and one more for every three provinces', () => {
    const most = (land: string) => {
      const game = testGame({ links: 'a-b b-c c-d d-e e-f f-x', factions: { me: land, other: 'x' }, people: { a: 1000 } });
      for (let i = 0; i < 20; i++) game.s = raise(game, 'a', 1).state;
      return [game.s.corps.length, raise(game, 'a', 1).problem];
    };
    expect(['a b', 'a b c', 'a b c d e f'].map(most)).toEqual([[3, 'tooManyCorps'], [4, 'tooManyCorps'], [5, 'tooManyCorps']]);
  });

  test('cavalry: 20%, or 60% with a stable; siege: infantry with an engine for every 500 men', () => {
    const units = (id: string, men: number, kind: CorpsKind) => raise(country(), id, men, kind).state.corps[0]?.units.map((unit) => [unit.class, unit.men]);
    expect(units('a', 1000, 'cavalry')).toEqual([['foot', 800], ['horse', 200]]);
    expect(units('b', 1000, 'cavalry')).toEqual([['foot', 400], ['horse', 600]]);
    expect(units('c', 1, 'cavalry')).toEqual([['horse', 1]]);
    expect(units('a', 1500, 'siege')).toEqual([['foot', 1500]]);
    expect([500, 999, 2000].map((men) => raise(country(), 'c', men, 'siege').state.corps[0]?.engines)).toEqual([1, 1, 4]);
  });

  test('is refused with a reason', () => {
    const game = country();
    const before = structuredClone(game.s);
    for (const men of [0, -5, 1.5, Number.NaN, 15_001]) expect(raise(game, 'a', men).problem).toBe('tooFewPeople');
    expect(raise(game, 'a', 499, 'siege').problem).toBe('tooFewPeople');
    expect(raise(game, 'x', 500).problem).toBe('notYours');
    expect(applyCommand(game.w, game.s, { type: 'raise', province: -1, kind: 'infantry', men: 1 }).problem).toBe('notYours');
    expect(game.s).toEqual(before);
    // Neither in what an enemy has taken nor in what was taken from it.
    game.s.occupier = [2, 0, 0, 1, 0];
    expect([raise(game, 'a', 500).problem, raise(game, 'x', 500).problem]).toEqual(['notYours', 'notYours']);
  });

  test('works where the province is cut off, but not while it is attacked', () => {
    const cut = testGame({ links: 'a-x x-c', factions: { me: 'a c', enemy: 'x' }, wars: ['me-enemy'] });
    expect([raise(cut, 'a', 500).problem, raise(cut, 'c', 500).problem]).toEqual([null, null]);
    const attacked = testGame({ links: 'a-c c-x', factions: { me: 'a c', enemy: 'x' }, wars: ['me-enemy'] });
    attacked.corps('enemy', 'x', 1000, { order: { type: 'attack', to: attacked.p('c') }, engaged: true });
    expect([raise(attacked, 'a', 500).problem, raise(attacked, 'c', 500).problem]).toEqual([null, 'besieged']);
  });

  test('lords of the computer raise corps too, but not without end; chieftains only when they have none', () => {
    const game = testGame({
      links: 'a-b b-c c-d d-e e-f', factions: { me: 'a', lord: 'b c', chief: 'd e' }, chieftains: ['chief'], buildings: { d: ['barracks'], b: ['barracks'] }, thinking: true,
      people: { b: 30_000, c: 20_000, d: 30_000, e: 20_000 },
    });
    game.corps('lord', 'b', 1000);
    game.corps('chief', 'd', 1000);
    const count = (s: GameState, id: string) => s.corps.filter((one) => one.faction === game.f(id)).length;
    const later = turns(game, 15);
    expect(count(later, 'lord')).toBe(3);
    expect(count(later, 'chief')).toBe(1);
    expect(count(later, 'me')).toBe(0);
    game.s.corps = game.s.corps.filter((one) => one.faction !== game.f('chief'));
    expect(count(turns(game, 15), 'chief')).toBe(1);
  });

  test('lords of the computer keep three corps and one more for every three provinces, as large as the people allow', () => {
    const corpsOf = (land: string) => {
      const game = testGame({ links: 'me-b b-c c-d d-e e-f f-g', factions: { me: 'me', lord: land }, people: { b: 60_000, c: 60_000, d: 60_000, e: 60_000, f: 60_000, g: 60_000 }, thinking: true });
      return turns(game, 1).corps.map(menOf);
    };
    expect(corpsOf('b c')).toHaveLength(2);
    expect(corpsOf('b c d')).toHaveLength(3);
    expect(corpsOf('b c d e f g')).toHaveLength(5);
    expect(Math.max(...corpsOf('b c'))).toBe(30_000);
  });
});

describe('recovery', () => {
  /** A corps of 5,000 that has lost 3,000 of them in battle. */
  const beaten: Partial<Corps> = { full: 5000, lost: 3000 };
  const recovery = (game: TestGame, corps: Corps) => game.w.rules.recruit.recovery(game.w, game.s, corps);

  test('brings back 20% of the losses each turn, up to 80% of the corps', () => {
    const game = country();
    game.corps('me', 'a', 2000, beaten);
    expect([1, 2, 3, 4, 5].map((count) => menOf(turns(game, count).corps[0]!))).toEqual([2600, 3200, 3800, 4000, 4000]);
    expect(turns(game, 5).people).toEqual(game.s.people);
  });

  test('is twice as fast where the wounded are cared for', () => {
    const game = country({ buildings: { a: ['medic'] } });
    game.corps('me', 'a', 2000, beaten);
    expect([1, 2, 3].map((count) => menOf(turns(game, count).corps[0]!))).toEqual([3200, 4000, 4000]);
  });

  test('gives every kind of soldier its share, in whole men', () => {
    const game = country();
    game.corps('me', 'a', 0, { ...beaten, units: [{ class: 'foot', lag: 0, men: 1333 }, { class: 'horse', lag: 1, men: 667 }], wins: 4 });
    expect(turns(game, 1).corps[0]).toMatchObject({ units: [{ class: 'foot', men: 1733 }, { class: 'horse', lag: 1, men: 867 }], wins: 4 });
    game.s.corps = [];
    const last = game.corps('me', 'a', 1, { full: 10, lost: 9 });
    expect(turns(game, 1).corps.map(menOf)).toEqual([3]);
    Object.assign(last, { full: 1, lost: 0 });
    expect(turns(game, 5).corps.map(menOf)).toEqual([1]);
  });

  test('happens only on own land, away from the fighting', () => {
    const game = testGame({ links: 'a-b b-x x-y c-ally', factions: { me: 'a b c', enemy: 'x y', ally: 'ally' }, alliances: ['me-ally'], wars: ['me-enemy'] });
    game.s.occupier[game.p('x')] = 1;
    const at = (id: string, more: Partial<Corps> = {}) => recovery(game, game.corps('me', id, 2000, { ...beaten, ...more }));
    expect([at('a'), at('x'), at('ally'), at('a', { engaged: true })]).toEqual([600, 0, 0, 0]);
    // c has no way to the capital.
    expect(at('c')).toBe(0);
    game.corps('enemy', 'x', 9000, { order: { type: 'attack', to: game.p('b') }, engaged: true });
    expect(at('b')).toBe(0);
  });

  test('counts what was lost in battle from the full strength', () => {
    const game = testGame({ links: 'a-b b-c', factions: { me: 'a', enemy: 'c b' }, wars: ['me-enemy'] });
    const mine = game.corps('me', 'a', 4000, { full: 5000, lost: 3000, order: { type: 'attack', to: game.p('b') } });
    game.corps('enemy', 'b', 2000);
    const after = turns(game, 1).corps.find((one) => one.id === mine.id)!;
    expect(menOf(after)).toBeLessThan(4000);
    expect([after.full, after.lost]).toEqual([5000, 5000 - menOf(after)]);
  });

  test('does not bring back those who starved', () => {
    const game = testGame({ links: 'a-x x-c c-y', factions: { me: 'a c', enemy: 'x y' }, wars: ['me-enemy'] });
    game.corps('me', 'c', 1000);
    expect(turns(game, 1).corps[0]).toMatchObject({ units: [{ men: 960 }], full: 960, lost: 0 });
  });

  test('does not bring back those who were handed over in a peace', () => {
    const game = testGame({ links: 'a-b', factions: { me: 'a', enemy: 'b' }, wars: ['me-enemy'] });
    game.corps('enemy', 'b', 4000, { full: 5000, lost: 1000 });
    signPeace(game.w, game.s, game.s.wars[0]!, 0, { provinces: [], men: 1000 });
    expect(game.s.corps.map((one) => [one.faction, menOf(one), one.full, one.lost])).toEqual([[1, 3000, 4000, 1000], [0, 1000, 1000, 0]]);
  });

  test('starts anew after a merge, and is shared by the halves of a split corps', () => {
    const game = country();
    const mine = game.corps('me', 'c', 2001, { full: 5001, lost: 3000 });
    const { state } = applyCommand(game.w, game.s, { type: 'split', corps: mine.id });
    expect(state.corps.map((one) => [menOf(one), one.full, one.lost])).toEqual([[1001, 2501, 1500], [1000, 2500, 1500]]);
    game.corps('me', 'c', 500, { order: { type: 'merge', into: mine.id } });
    expect(turns(game, 1).corps).toMatchObject([{ units: [{ men: 2501 }], full: 2501, lost: 0 }]);
  });
});

test('nobody appears from nowhere: men in corps and people at home add up', () => {
  const game = country();
  const total = (s: GameState) => s.corps.reduce((sum, corps) => sum + menOf(corps), 0) + s.people.reduce((sum, people) => sum + people, 0);
  const { state } = raise(game, 'a', 1000);
  expect(total(state)).toBe(total(game.s));
  // Grown back: 150.
  expect(total(runTurn(game.w, state).state) - total(state)).toBe(150);
});

test('a province without people gives nobody and nothing turns negative', () => {
  const game = country({ people: { a: 0, b: 1, c: 3 } });
  game.corps('me', 'a', 1000);
  expect(['a', 'b', 'c'].map((id) => available(game, id))).toEqual([0, 0, 1]);
  game.s.people = [0, 0, 0, 0, 0];
  expect(available(game, 'c')).toBe(0);
  const s = turns(game, 50);
  for (const men of s.people) expect(Number.isInteger(men) && men >= 0).toBe(true);
  expect(menOf(s.corps[0]!)).toBe(1000);
});
