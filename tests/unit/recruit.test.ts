import { describe, expect, test } from 'vitest';
import { applyCommand } from '../../src/core/commands.ts';
import { startGame } from '../../src/core/setup.ts';
import { menOf, type GameState } from '../../src/core/state.ts';
import { runTurn } from '../../src/core/turn.ts';
import { realWorlds, SU_CHEP } from '../helpers/realWorld.ts';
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

describe('what a province can give', () => {
  test('1% of its people each turn up to 10%, twice as much with barracks', () => {
    const game = country();
    expect(turns(game, 1).recruits).toEqual([600, 400, 50, 100, 100]);
    expect(turns(game, 9).recruits.slice(0, 3)).toEqual([5400, 3600, 450]);
    expect(turns(game, 30).recruits.slice(0, 3)).toEqual([6000, 4000, 500]);
    expect(turns(game, 30).people).toEqual(game.s.people);
  });

  test('the shipped capitals with barracks give 600, the lowlands 200, the mountains 50', async () => {
    const w = (await realWorlds())[SU_CHEP]!;
    const s = startGame(w, { player: 'dinh-bo-linh', difficulty: 'normal', seed: 1 });
    const at = (id: string) => w.bundle.map.provinces.findIndex((province) => province.id === id);
    s.owner = s.owner.map(() => 1);
    s.buildings[at('co-loa')] = [];
    s.buildings[at('quan-son')] = [];
    expect(['hoa-lu', 'co-loa', 'quan-son'].map((id) => w.rules.recruit.perTurn(w, s, at(id)))).toEqual([600, 200, 50]);
    expect(s.recruits.every((men) => men === 0)).toBe(true);
  });

  test('land without an owner or under an occupier gives nobody', () => {
    const game = testGame({ links: 'a-b b-c', factions: { me: 'a b', enemy: '' } });
    game.s.recruits = [500, 500, 500];
    game.s.occupier[game.p('b')] = 2;
    expect(turns(game, 1).recruits).toEqual([600, 0, 0]);
  });

  test('people grow back by 0.5% of the first number and never beyond it', () => {
    const game = country();
    game.s.people = [29_900, 0, 4990, 10_000, 10_000];
    const s = turns(game, 1);
    expect(s.people).toEqual([30_000, 100, 5000, 10_000, 10_000]);
    expect(turns(game, 400).people).toEqual([30_000, 20_000, 5000, 10_000, 10_000]);
  });
});

describe('corps at home', () => {
  test('take infantry from the province: trained with barracks, levies without', () => {
    const game = country();
    const [a, c] = [game.corps('me', 'a', 1000), game.corps('me', 'c', 1000)];
    const { state } = runTurn(game.w, game.s);
    const unitsOf = (id: number) => state.corps.find((one) => one.id === id)?.units;
    expect(unitsOf(a.id)).toEqual([{ class: 'foot', lag: 0, men: 1600 }]);
    expect(unitsOf(c.id)).toEqual([{ class: 'foot', lag: 0, men: 1000 }, { class: 'levy', lag: 0, men: 50 }]);
    expect(state.recruits.slice(0, 3)).toEqual([0, 400, 0]);
    // 600 left, 150 came back.
    expect(state.people.slice(0, 3)).toEqual([29_550, 20_000, 4975]);
  });

  test('share what there is; one that is full leaves its part to the others', () => {
    const game = country();
    const [small, nearlyFull, other] = [game.corps('me', 'a', 1000), game.corps('me', 'a', 8900), game.corps('me', 'a', 2000)];
    const { state } = runTurn(game.w, game.s);
    const men = [small, nearlyFull, other].map(({ id }) => menOf(state.corps.find((one) => one.id === id)!));
    expect(men).toEqual([1250, 9000, 2250]);
    expect(state.recruits[0]).toBe(0);
  });

  test('stay as fast as they were', () => {
    const game = country();
    const horse = game.corps('me', 'a', 1000, { class: 'horse' });
    game.s.recruits[0] = 6000;
    const { state } = runTurn(game.w, game.s);
    const grown = state.corps.find((one) => one.id === horse.id)!;
    expect(menOf(grown)).toBe(1999);
    expect(game.w.rules.movement.speed(game.w, grown)).toBe(2);
  });

  test('the computer follows the same rules at every difficulty', () => {
    for (const difficulty of ['easy', 'extreme'] as const) {
      const game = country();
      game.s.difficulty = difficulty;
      const theirs = game.corps('enemy', 'x', 1000);
      expect(menOf(runTurn(game.w, game.s).state.corps.find((one) => one.id === theirs.id)!)).toBe(1100);
    }
  });
});

describe('raising a corps', () => {
  const raise = (game: TestGame, id: string, kind: 'infantry' | 'cavalry' | 'siege' = 'infantry') =>
    applyCommand(game.w, game.s, { type: 'raise', province: game.p(id), kind });
  const stocked = (men: number) => { const game = country(); game.s.recruits = game.s.recruits.map(() => men); return game; };

  test('takes everybody who can be recruited, up to 3,000, and they leave the population', () => {
    const game = stocked(3500);
    const { state, problem } = raise(game, 'a');
    expect(problem).toBeNull();
    expect(state.corps).toEqual([expect.objectContaining({ faction: 0, number: 1, at: 0, units: [{ class: 'foot', lag: 0, men: 3000 }] })]);
    expect([state.recruits[0], state.people[0]]).toEqual([500, 27_000]);
    expect(raise(stocked(450), 'c').state.corps[0]?.units).toEqual([{ class: 'levy', lag: 0, men: 450 }]);
  });

  test('cavalry: 20%, or 60% with a stable; siege: 800 of them and the rest infantry', () => {
    const units = (game: TestGame, id: string, kind: 'cavalry' | 'siege') => raise(game, id, kind).state.corps[0]?.units.map((unit) => [unit.class, unit.men]);
    expect(units(stocked(1000), 'a', 'cavalry')).toEqual([['foot', 800], ['horse', 200]]);
    expect(units(stocked(1000), 'b', 'cavalry')).toEqual([['foot', 400], ['horse', 600]]);
    expect(units(stocked(1500), 'a', 'siege')).toEqual([['foot', 700], ['siege', 800]]);
    expect(units(stocked(1000), 'c', 'siege')).toEqual([['levy', 200], ['siege', 800]]);
  });

  test('is refused with a reason', () => {
    const short = stocked(299);
    const before = structuredClone(short.s);
    expect(raise(short, 'a').problem).toBe('tooFewPeople');
    expect(short.w.rules.recruit.isOpen(short.w, short.s, 0)).toBe(true);
    expect(short.s).toEqual(before);
    expect(raise(stocked(999), 'a', 'siege').problem).toBe('tooFewPeople');
    expect(raise(stocked(500), 'x').problem).toBe('notYours');
    expect(applyCommand(country().w, country().s, { type: 'raise', province: -1, kind: 'infantry' }).problem).toBe('notYours');
    const held = stocked(500);
    held.corps('me', 'a', 1000);
    expect(raise(held, 'a').problem).toBe('notEmpty');
    const full = stocked(500);
    for (let i = 0; i < 3; i++) full.corps('me', 'a', 1000);
    expect(raise(full, 'b').problem).toBe('tooManyCorps');
    const occupied = stocked(500);
    occupied.s.occupier[0] = 2;
    expect(raise(occupied, 'a').problem).toBe('notYours');
  });

  test('is not possible where the province is cut off, surrounded or under attack', () => {
    const cut = testGame({ links: 'a-x x-c', factions: { me: 'a c', enemy: 'x' }, wars: ['me-enemy'] });
    cut.s.recruits = [500, 500, 500];
    expect([raise(cut, 'a').problem, raise(cut, 'c').problem]).toEqual([null, 'strained']);
    const attacked = testGame({ links: 'a-c c-x', factions: { me: 'a c', enemy: 'x' }, wars: ['me-enemy'] });
    attacked.s.recruits = [500, 500, 500];
    attacked.corps('enemy', 'x', 1000, { order: { type: 'attack', to: attacked.p('c') }, engaged: true });
    expect([raise(attacked, 'a').problem, raise(attacked, 'c').problem]).toEqual([null, 'strained']);
  });

  test('lords of the computer raise corps too, chieftains only when they have none', () => {
    const game = testGame({
      links: 'a-b b-c c-d d-e e-f', factions: { me: 'a', lord: 'b c', chief: 'd e' }, chieftains: ['chief'], buildings: { d: ['barracks'], b: ['barracks'] }, thinking: true,
      people: { b: 30_000, c: 20_000, d: 30_000, e: 20_000 },
    });
    game.corps('lord', 'b', 1000);
    game.corps('chief', 'd', 1000);
    const count = (s: GameState, id: string) => s.corps.filter((one) => one.faction === game.f(id)).length;
    const later = turns(game, 15);
    expect(count(later, 'lord')).toBeGreaterThan(1);
    expect(count(later, 'chief')).toBe(1);
    expect(count(later, 'me')).toBe(0);
    game.s.corps = game.s.corps.filter((one) => one.faction !== game.f('chief'));
    expect(count(turns(game, 15), 'chief')).toBe(1);
  });
});

test('nobody appears from nowhere: men in corps and people at home add up', () => {
  const game = country();
  game.corps('me', 'a', 1000);
  game.corps('me', 'c', 700);
  const total = (s: GameState) => s.corps.reduce((sum, corps) => sum + menOf(corps), 0) + s.people.reduce((sum, people) => sum + people, 0);
  // Taken this turn: 600 and 50. Grown back: 150 and 25.
  expect(total(runTurn(game.w, game.s).state) - total(game.s)).toBe(175);
});

test('a province without people gives nobody and nothing turns negative', () => {
  const game = country({ people: { a: 0, b: 1, c: 3 } });
  game.corps('me', 'a', 1000);
  const s = turns(game, 50);
  for (const men of [...s.people, ...s.recruits]) expect(Number.isInteger(men) && men >= 0).toBe(true);
  expect(menOf(s.corps[0]!)).toBe(1000);
});
