import { describe, expect, test } from 'vitest';
import { applyCommand } from '../../src/core/commands.ts';
import { signPeace } from '../../src/core/peace.ts';
import { booksOf } from '../../src/core/economy.ts';
import { afterReinforce, mostToJoin, payable, raiseCorps, reinforce, reinforceProblem, roomIn } from '../../src/core/recruit.ts';
import { homecoming, menOf, type Corps, type CorpsKind, type GameState } from '../../src/core/state.ts';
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

  test('is counted from the most people there have ever been', () => {
    const game = country({ people: { a: 30_000 }, buildings: { a: ['farm', 'city'] } });
    Object.assign(game.s, { people: [40_000, 0, 0, 0, 0], peak: [40_000, 0, 0, 0, 0] });
    expect(available(game, 'a')).toBe(20_000);
    game.s = raise(game, 'a', 20_000).state;
    expect(available(game, 'a')).toBe(0);
    expect(available(game, 'a', turns(game, 1))).toBe(375);
  });

  test('is the same in many small steps as in a large one', () => {
    const game = country();
    game.w.bundle.balance.raise.baseCorps = 100;
    Object.assign(game.s, { people: [40_000, 0, 0, 0, 0], peak: [40_000, 0, 0, 0, 0] });
    expect(raise(game, 'a', 20_000).problem).toBeNull();
    for (let i = 0; i < 20; i++) {
      const { state, problem } = raise(game, 'a', 1000);
      expect(problem).toBeNull();
      game.s = state;
    }
    expect(raise(game, 'a', 1000).problem).toBe('tooFewPeople');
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
    expect(state.corps[1]).toMatchObject({ faction: 0, number: 2, at: 0, homes: { 0: 3500 }, units: [{ class: 'foot', lag: 0, men: 3500 }], full: 3500, raised: 3500, lost: 0, engines: 0 });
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

  /** b has a stable, c a forge. */
  const workshops = () => country({ buildings: { a: ['barracks'], b: ['barracks', 'stable'], c: ['forge'] } });

  test('cavalry: 60% riders; siege: infantry with an engine for every 500 men', () => {
    const units = (id: string, men: number, kind: CorpsKind) => raise(workshops(), id, men, kind).state.corps[0]?.units.map((unit) => [unit.class, unit.men]);
    expect(units('b', 1000, 'cavalry')).toEqual([['foot', 400], ['horse', 600]]);
    expect(units('b', 1, 'cavalry')).toEqual([['horse', 1]]);
    expect(units('c', 1500, 'siege')).toEqual([['levy', 1500]]);
    expect([500, 999, 2000].map((men) => raise(workshops(), 'c', men, 'siege').state.corps[0]?.engines)).toEqual([1, 1, 4]);
  });

  test('cavalry needs a stable and engines a forge in the province itself, infantry nothing', () => {
    const problems = (kind: CorpsKind) => ['a', 'b', 'c'].map((id) => raise(workshops(), id, 500, kind).problem);
    expect(problems('cavalry')).toEqual(['needsBuilding', null, 'needsBuilding']);
    expect(problems('siege')).toEqual(['needsBuilding', 'needsBuilding', null]);
    expect(problems('infantry')).toEqual([null, null, null]);
  });

  test('is paid for at once', () => {
    const game = (money: number) => country({ buildings: {}, money: { me: money } });
    expect(raise(game(149), 'a', 1000).problem).toBe('noMoney');
    const { state, problem } = raise(game(150), 'a', 1000);
    expect([problem, state.factions[0]?.money]).toEqual([null, 0]);
  });

  test('costs chieftains nothing', () => {
    const { w, s } = testGame({ links: 'a-b', factions: { me: 'a', chief: 'b' }, chieftains: ['chief'] });
    expect(raiseCorps(w, s, 1, 1, 'infantry', 3000)).toBeNull();
    expect([payable(w, s, 1, 'infantry'), s.factions[1]?.money]).toEqual([2000, 0]);
  });

  test('as many as can be paid for always works, and one more never does', () => {
    const most = (money: number, id = 'b', kind: CorpsKind = 'infantry') => {
      const game = country({ buildings: { b: ['stable'], c: ['forge'] }, people: { a: 30_000, b: 10_000, c: 10_000 }, money: { me: money } });
      const men = payable(game.w, game.s, game.p(id), kind);
      if (men > 0) expect(raise(game, id, men, kind).problem).toBeNull();
      expect(raise(game, id, men + 1, kind).problem).not.toBeNull();
      return men;
    };
    expect([300, 10_000, 0].map((money) => most(money))).toEqual([2000, 5000, 0]);
    expect(most(240, 'b', 'cavalry')).toBe(1000);
    // 390 for 1,000 men and two engines; less than one engine with its crew is nothing.
    expect([390, 100].map((money) => most(money, 'c', 'siege'))).toEqual([1000, 0]);
    for (const money of [1, 7, 333, 1234]) for (const kind of ['cavalry', 'infantry'] as const) most(money, 'b', kind);
  });

  test('is refused with a reason', () => {
    const game = country();
    const before = structuredClone(game.s);
    for (const men of [0, -5, 1.5, Number.NaN, 15_001]) expect(raise(game, 'a', men).problem).toBe('tooFewPeople');
    game.s.buildings[0]?.push('forge');
    before.buildings[0]?.push('forge');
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

  test('nor where an enemy has begun to land', () => {
    const attacked = testGame({ links: 'a-c x', factions: { me: 'a c', enemy: 'x' }, wars: ['me-enemy'], seas: 'bay', seaLinks: 'c-bay bay-x' });
    attacked.corps('enemy', 'bay', 1000, { order: { type: 'attack', to: attacked.p('c') }, engaged: true });
    expect([raise(attacked, 'a', 500).problem, raise(attacked, 'c', 500).problem]).toEqual([null, 'besieged']);
  });

  test('lords of the computer raise corps too, but not without end; chieftains only when they have none', () => {
    const game = testGame({
      links: 'a-b b-c c-d d-e e-f', factions: { me: 'a', lord: 'b c', chief: 'd e' }, chieftains: ['chief'], buildings: { d: ['barracks'], b: ['barracks'] }, thinking: true,
      people: { b: 30_000, c: 20_000, d: 30_000, e: 20_000 },
    });
    // Wages of nearly nothing: only the number of corps is a limit.
    game.w.bundle.balance.economy.wages = { foot: 0.001, levy: 0.001, horse: 0.001, siege: 0 };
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

  test('lords of the computer keep three corps and one more for every three provinces, as large as people and money allow', () => {
    const corpsOf = (land: string, wage = 0.001) => {
      const game = testGame({ links: 'me-b b-c c-d d-e e-f f-g', factions: { me: 'me', lord: land }, people: { b: 60_000, c: 60_000, d: 60_000, e: 60_000, f: 60_000, g: 60_000 }, thinking: true });
      // Wages of nearly nothing: only the people and the number of corps are a limit.
      game.w.bundle.balance.economy.wages = { ...game.w.bundle.balance.economy.wages, levy: wage };
      return turns(game, 1).corps.map(menOf);
    };
    expect(corpsOf('b c')).toHaveLength(2);
    expect(corpsOf('b c d')).toHaveLength(3);
    expect(corpsOf('b c d e f g')).toHaveLength(5);
    expect(Math.max(...corpsOf('b c'))).toBe(30_000);
    // 1,200 income, 40% of it for wages of 25 for a thousand men.
    expect(corpsOf('b c', 25)).toEqual([19_200]);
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
    // The wounded cost no people: they grow as if there were no corps.
    const { corps: _corps, ...rest } = game.s;
    expect(turns(game, 5).people).toEqual(turns({ ...game, s: { ...rest, corps: [] } }, 5).people);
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
    signPeace(game.w, game.s, game.s.wars[0]!, 0, { provinces: [], men: 1000, money: 0 });
    expect(game.s.corps.map((one) => [one.faction, menOf(one), one.full, one.lost])).toEqual([[1, 3000, 4000, 1000], [0, 1000, 1000, 0]]);
    // They still come from where they were called up.
    expect(Object.fromEntries(homecoming(game.s.corps[1]!))).toEqual({ 1: 1000 });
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

describe('filling up a corps', () => {
  /** 5,000 were raised, 3,000 are left. */
  const thinned: Partial<Corps> = { full: 5000, raised: 5000, lost: 2000 };
  const join = (game: TestGame, corps: Corps, men: number, kind: 'infantry' | 'cavalry' = 'infantry') => applyCommand(game.w, game.s, { type: 'reinforce', corps: corps.id, kind, men });

  test('brings it back to the men it was raised with, for the price of a new corps', () => {
    const game = country({ money: { me: 1000 } });
    const mine = game.corps('me', 'a', 3000, thinned);
    expect(join(game, mine, 2001).problem).toBe('fullCorps');
    const { state, problem } = join(game, mine, 2000);
    expect([problem, state.people[0], state.factions[0]?.money]).toEqual([null, 28_000, 1000 - game.w.rules.economy.raiseCost(game.w, game.s, 0, 'infantry', 2000)]);
    expect(state.corps).toMatchObject([{ units: [{ class: 'foot', men: 5000 }], full: 5000, raised: 5000, lost: 0 }]);
    expect(applyCommand(game.w, state, { type: 'reinforce', corps: mine.id, kind: 'infantry', men: 1 }).problem).toBe('fullCorps');
  });

  test('works with as many corps as the land allows', () => {
    const game = country();
    const mine = game.corps('me', 'a', 3000, thinned);
    for (let i = 0; i < 5; i++) game.corps('me', 'b', 100);
    expect([raise(game, 'a', 100).problem, join(game, mine, 100).problem]).toEqual(['tooManyCorps', null]);
  });

  test('is refused with a reason', () => {
    const game = testGame({
      links: 'a-b b-ally b-x x-y', factions: { me: 'a b', enemy: 'x y', ally: 'ally' }, wars: ['me-enemy'], alliances: ['me-ally'], people: { a: 10, b: 10_000 }, money: { me: 1000 },
    });
    const at = (id: string, more: Partial<Corps> = {}) => game.corps('me', id, 3000, { ...thinned, ...more });
    game.s.occupier[game.p('x')] = 1;
    expect([join(game, at('ally'), 100).problem, join(game, at('x'), 100).problem]).toEqual(['notYours', 'notYours']);
    expect(join(game, at('b'), 100, 'cavalry').problem).toBe('needsBuilding');
    expect([6, 0, -1, 1.5, Number.NaN].map((men) => join(game, at('a'), men).problem)).toEqual(Array(5).fill('tooFewPeople'));
    const fighting = at('b', { engaged: true, order: { type: 'attack', to: game.p('x') } });
    expect([join(game, fighting, 100).problem, reinforceProblem(game.w, game.s, fighting, 'infantry', 100)]).toEqual(['engaged', 'engaged']);
    game.s.factions[0]!.money = 1;
    expect(join(game, at('b'), 100).problem).toBe('noMoney');
    const theirs = game.corps('enemy', 'y', 100, thinned);
    expect(join(game, theirs, 100).problem).toBe('noCorps');
    game.corps('enemy', 'x', 1000, { order: { type: 'attack', to: game.p('b') }, engaged: true });
    expect(join(game, at('b'), 1).problem).toBe('besieged');
  });

  test('new men have won nothing, come from here, and take the place of the wounded', () => {
    const game = country({ buildings: { a: ['barracks', 'stable'] } });
    const mine = game.corps('me', 'a', 3000, { ...thinned, lost: 1500, wins: 10, homes: { 1: 9000 } });
    expect(reinforce(game.w, game.s, mine, 'infantry', 1000)).toBeNull();
    expect(mine).toMatchObject({ wins: 7.5, homes: { 0: 1000, 1: 3000 }, lost: 500, full: 5000 });
    const starved = game.corps('me', 'a', 3000, { full: 3000, raised: 5000 });
    expect(reinforce(game.w, game.s, starved, 'cavalry', 1000)).toBeNull();
    expect(starved).toMatchObject({ units: [{ class: 'foot', men: 3400 }, { class: 'horse', men: 600 }], full: 4000, raised: 5000, lost: 0 });
  });

  test('the most that can join, and what holds back more', () => {
    const most = (more: Partial<Setup>, id = 'a', kind: 'infantry' | 'cavalry' = 'infantry') => {
      const game = country({ buildings: { a: ['stable'] }, ...more });
      const mine = game.corps('me', id, 3000, thinned);
      const { men, limit } = mostToJoin(game.w, game.s, mine, kind);
      if (men > 0) expect(join(game, mine, men, kind).problem).toBeNull();
      expect(join(game, mine, men + 1, kind).problem).not.toBeNull();
      return [men, limit];
    };
    expect(most({})).toEqual([2000, 'room']);
    expect(most({ people: { a: 2000 } })).toEqual([1000, 'people']);
    expect(most({ money: { me: 150 } })).toEqual([1000, 'money']);
    expect(most({ money: { me: 0 } })).toEqual([0, 'money']);
    expect(most({ money: { me: 100 } }, 'a', 'cavalry')[1]).toBe('money');
  });

  test('looking ahead tells the corps and the books, and changes nothing', () => {
    const game = country({ money: { me: 1000 } });
    const mine = game.corps('me', 'a', 3000, { ...thinned, wins: 10 });
    const before = structuredClone(game.s);
    const after = afterReinforce(game.w, game.s, mine, 'infantry', 1000)!;
    expect(game.s).toEqual(before);
    const { state } = join(game, mine, 1000);
    expect(after).toEqual({ corps: state.corps[0], books: booksOf(game.w, state, 0) });
    expect(afterReinforce(game.w, game.s, mine, 'infantry', 2001)).toBeNull();
  });

  test('chieftains fill up their corps for nothing', () => {
    const game = testGame({ links: 'a-b', factions: { me: 'a', chief: 'b' }, chieftains: ['chief'] });
    const theirs = game.corps('chief', 'b', 3000, thinned);
    expect([mostToJoin(game.w, game.s, theirs, 'infantry'), reinforce(game.w, game.s, theirs, 'infantry', 2000), game.s.factions[1]?.money]).toEqual([{ men: 2000, limit: 'room' }, null, 0]);
  });

  test('splitting, filling up, merging and recovering never give more men than were raised', () => {
    for (const [men, raised] of [[3000, 5000], [2999, 5001]] as const) {
      const game = country();
      const mine = game.corps('me', 'a', men, { full: raised, raised, lost: raised - men });
      const command = (one: Parameters<typeof applyCommand>[2]) => {
        const { state, problem } = applyCommand(game.w, game.s, one);
        expect(problem).toBeNull();
        game.s = state;
      };
      const all = () => game.s.corps.reduce((sum, corps) => sum + menOf(corps), 0);
      const allRaised = () => game.s.corps.reduce((sum, corps) => sum + corps.raised, 0);
      for (let round = 0; round < 3; round++) {
        command({ type: 'split', corps: mine.id });
        expect(allRaised()).toBe(raised);
        expect(game.s.corps.map((corps) => corps.raised)).toEqual([Math.ceil(raised / 2), Math.floor(raised / 2)]);
        for (const corps of game.s.corps) if (roomIn(corps) > 0) command({ type: 'reinforce', corps: corps.id, kind: 'infantry', men: roomIn(corps) });
        expect(all()).toBe(raised);
        command({ type: 'order', corps: game.s.corps[1]!.id, order: { type: 'merge', into: mine.id } });
        for (let turn = 0; turn < 5; turn++) {
          game.s = turns(game, 1);
          expect(all()).toBeLessThanOrEqual(raised);
        }
        expect(game.s.corps).toMatchObject([{ raised }]);
        const [only] = game.s.corps;
        // Another battle, with wounded who would come back.
        Object.assign(only!, { units: [{ class: 'foot', lag: 0, men: 2500 }], lost: raised - 2500 });
      }
    }
  });

  test('men of a beaten chieftain bring the size of their corps with them, and starving leaves it alone', () => {
    const game = testGame({ links: 'a-seat', factions: { me: 'a', chief: 'seat' }, chieftains: ['chief'], wars: ['me-chief'] });
    game.w.bundle.balance.combat.luck = 0;
    const mine = game.corps('me', 'a', 20_000, { order: { type: 'attack', to: 1 } });
    game.corps('chief', 'seat', 300, { full: 700, raised: 700 });
    const [after] = turns(game, 1).corps;
    expect([after?.id, after?.raised]).toEqual([mine.id, 20_700]);

    const cut = testGame({ links: 'a-x x-c c-y', factions: { me: 'a c', enemy: 'x y' }, wars: ['me-enemy'] });
    cut.corps('me', 'c', 1000);
    expect(turns(cut, 1).corps[0]).toMatchObject({ full: 960, raised: 1000 });
  });
});

test('nobody appears from nowhere: men in corps and people at home add up', () => {
  const game = country();
  const total = (s: GameState) => s.corps.reduce((sum, corps) => sum + menOf(corps), 0) + s.people.reduce((sum, people) => sum + people, 0);
  const { state } = raise(game, 'a', 1000);
  expect(total(state)).toBe(total(game.s));
  const grown = state.people.reduce((sum, _, province) => sum + game.w.rules.economy.growth(game.w, state, province), 0);
  expect(grown).toBeGreaterThan(0);
  expect(total(runTurn(game.w, state).state) - total(state)).toBe(grown);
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
