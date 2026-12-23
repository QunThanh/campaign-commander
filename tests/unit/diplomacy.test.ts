import { expect, test } from 'vitest';
import { alliesOf, friendly, hostile, relationOf, truceBetween, warBetween } from '../../src/core/diplomacy.ts';
import { corpsAt, corpsByProvince, holderOf, menOf, moveCorps, removeCorps, withCorpsIndex } from '../../src/core/state.ts';
import { testGame } from '../helpers/world.ts';

const game = () => testGame({ links: 'a-b b-c c-d d-e', factions: { me: 'a', ally: 'b', enemy: 'c', other: 'd' }, wars: ['me-enemy'], alliances: ['ally-me'] });

test('allies of a country at war share its enemies', () => {
  const { s, f } = game();
  const [me, ally, enemy, other] = ['me', 'ally', 'enemy', 'other'].map(f) as [number, number, number, number];
  expect([hostile(s, me, enemy), hostile(s, enemy, me), hostile(s, ally, enemy), hostile(s, enemy, ally)]).toEqual([true, true, true, true]);
  expect([hostile(s, me, ally), hostile(s, me, other), hostile(s, other, enemy), hostile(s, me, me)]).toEqual([false, false, false, false]);
  expect([friendly(s, me, me), friendly(s, me, ally), friendly(s, ally, me), friendly(s, me, enemy)]).toEqual([true, true, true, false]);
  expect(alliesOf(s, me)).toEqual([ally]);
  expect(warBetween(s, enemy, me)).toBe(s.wars[0]);
});

test('the player sees four kinds of countries', () => {
  const { s, f } = game();
  expect(['me', 'ally', 'enemy', 'other'].map((id) => relationOf(s, f(id)))).toEqual(['self', 'ally', 'enemy', 'other']);
});

test('the enemy of an ally is an enemy', () => {
  const { s, f } = testGame({ links: 'a-b b-c', factions: { me: 'a', ally: 'b', enemy: 'c' }, wars: ['ally-enemy'], alliances: ['ally-me'] });
  expect(relationOf(s, f('enemy'))).toBe('enemy');
});

test('a truce keeps two countries apart even when an ally is still at war', () => {
  const { s, f } = game();
  s.truces.push({ sides: [f('enemy'), f('ally')], until: 5 });
  expect(hostile(s, f('ally'), f('enemy'))).toBe(false);
  expect(truceBetween(s, f('ally'), f('enemy'))).toBe(true);
  s.turn = 5;
  expect(truceBetween(s, f('ally'), f('enemy'))).toBe(false);
  expect(hostile(s, f('ally'), f('enemy'))).toBe(true);
});

test('an ally of both sides is hostile to neither', () => {
  const { s, f } = game();
  s.alliances.push({ sides: [f('ally'), f('enemy')], until: 9 });
  expect(hostile(s, f('ally'), f('enemy'))).toBe(false);
  expect(hostile(s, f('me'), f('enemy'))).toBe(true);
});

test('the holder of a province is its occupier, else its owner', () => {
  const { s, p } = game();
  s.occupier[p('c')] = 1;
  expect(['b', 'c', 'e'].map((id) => holderOf(s, p(id)))).toEqual([2, 1, 0]);
});

test('corps are found by province, with and without the index', () => {
  const { s, p, corps } = game();
  const [one, two] = [corps('me', 'a', 500), corps('me', 'a', 700)];
  expect(menOf(two)).toBe(700);
  expect(corpsByProvince(s).get(p('a'))).toEqual([one, two]);
  const look = () => {
    expect(corpsAt(s, p('a'))).toEqual([one, two]);
    moveCorps(s, one, p('b'));
    expect([corpsAt(s, p('a')), corpsAt(s, p('b')), corpsAt(s, p('c'))]).toEqual([[two], [one], []]);
    removeCorps(s, two);
    expect([corpsAt(s, p('a')), s.corps]).toEqual([[], [one]]);
    moveCorps(s, one, p('a'));
    s.corps.push(two);
  };
  look();
  s.corps.sort((a, b) => a.id - b.id);
  withCorpsIndex(s, look);
  // Outside the block the corps list is the only truth again.
  one.at = p('d');
  expect(corpsAt(s, p('d'))).toEqual([one]);
});
