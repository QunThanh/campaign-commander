import { describe, expect, test } from 'vitest';
import { opinionOf, pairKey } from '../../src/core/relations.ts';
import { legendOf, MAP_MODES, tintsOf, TINTS } from '../../src/render/tints.ts';
import { testGame } from '../helpers/world.ts';

/** The player has a and b; x, y and z belong to three others, "free" to nobody. */
const game = () => testGame({ links: 'a-b b-x x-y y-z z-free', factions: { me: 'a b', x: 'x', y: 'y', z: 'z' } });

test('the map of countries has no colours of its own', () => {
  const { w, s } = game();
  expect([tintsOf(w, s, 'countries', 0), legendOf('countries', true)]).toEqual([null, []]);
  expect(MAP_MODES).toEqual(['countries', 'relations', 'recruits', 'stability']);
});

describe('relations', () => {
  const colorWith = (viewed: string, other: string, points: number) => {
    const { w, s, p, f } = game();
    s.opinions[pairKey(f(viewed), f(other))] = points;
    return tintsOf(w, s, 'relations', f(viewed))?.[p(other)];
  };

  test('those of the player go evenly from hatred to friendship', () => {
    expect([-100, 0, 100].map((points) => colorWith('me', 'x', points))).toEqual([TINTS.hatred, TINTS.middle, TINTS.friendship]);
    expect(colorWith('me', 'x', 40)).not.toBe(colorWith('me', 'x', 41));
  });

  test('those of another country have five steps only, which tell no number', () => {
    const at = (points: number) => colorWith('x', 'y', points);
    expect([at(31), at(-100), at(-59), at(-14), at(60)]).toEqual([at(59), at(-60), at(-15), at(29), at(100)]);
    expect(at(59)).not.toBe(at(60));
    const all = new Set(Array.from({ length: 201 }, (_, i) => at(i - 100)));
    expect([...all]).toEqual(legendOf('relations', false));
    expect(all.size).toBe(5);
  });

  test('what it thinks of the player has no more steps than what it thinks of others', () => {
    const { w, s, p, f } = game();
    s.opinions[pairKey(f('x'), f('me'))] = 44;
    expect(legendOf('relations', false)).toContain(tintsOf(w, s, 'relations', f('x'))?.[p('a')]);
  });

  test('the country that is looked at keeps its colour, land without a lord has none', () => {
    const { w, s, p, f } = game();
    expect(opinionOf(w, s, f('x'), f('y'))).toBe(10);
    const tints = tintsOf(w, s, 'relations', f('x'));
    expect([tints?.[p('x')], tints?.[p('free')]]).toEqual([s.factions[f('x')]?.color, TINTS.neutral]);
  });
});

describe('what the player knows of its own land only', () => {
  test('recruits: the darkest is where most men can be called up, and where nobody can it is the lightest', () => {
    const { w, s, p } = testGame({ links: 'a-b b-c c-d d-e e-x', factions: { me: 'a b c d e', x: 'x' }, people: { a: 20_000, b: 10_000, c: 20_000, d: 20_000, e: 20_000 }, wars: ['me-x'] });
    s.stability[p('c')] = 50;
    s.occupier[p('d')] = 2;
    const tints = tintsOf(w, s, 'recruits', 0) ?? [];
    expect([tints[p('a')], tints[p('c')], tints[p('d')]]).toEqual([TINTS.many, TINTS.few, TINTS.few]);
    expect([TINTS.many, TINTS.few]).not.toContain(tints[p('b')]);
  });

  test('stability: red from a riot down, green when all are content', () => {
    const { w, s, p } = game();
    const at = (stability: number) => {
      s.stability[p('b')] = stability;
      return tintsOf(w, s, 'stability', 0)?.[p('b')];
    };
    expect([0, 50, 75, 100].map(at)).toEqual([TINTS.hatred, TINTS.hatred, TINTS.middle, TINTS.friendship]);
  });

  test.each(['recruits', 'stability'] as const)('%s of others change nothing, whoever is looked at', (mode) => {
    const { w, s, p, f, corps } = game();
    const before = tintsOf(w, s, mode, f('x'));
    expect([before?.[p('x')], before?.[p('free')]]).toEqual([TINTS.neutral, TINTS.neutral]);
    for (const province of [p('x'), p('y'), p('free')]) [s.people[province], s.stability[province], s.peak[province]] = [99_000, 12, 99_000];
    corps('x', 'x', 5000);
    expect(tintsOf(w, s, mode, f('x'))).toEqual(before);
    expect(tintsOf(w, s, mode, f('me'))).toEqual(before);
  });

  test('land of others that the player only occupies tells nothing either', () => {
    const { w, s, p } = testGame({ links: 'a-x', factions: { me: 'a', x: 'x' }, wars: ['me-x'] });
    s.occupier[p('x')] = 1;
    expect([tintsOf(w, s, 'recruits', 0)?.[p('x')], tintsOf(w, s, 'stability', 0)?.[p('x')]]).toEqual([TINTS.neutral, TINTS.neutral]);
  });
});
