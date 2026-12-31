import { describe, expect, test } from 'vitest';
import { allied, alliesOf, countriesAtWar, drawnIn, foesGained, friendly, friendsOf, groupsAtWar, headOf, hostile, lordOf, principalOf, relationOf, truceBetween, vassalsOf, warBetween, warsBehind } from '../../src/core/diplomacy.ts';
import { random, randomIndex } from '../../src/core/random.ts';
import { runTurn } from '../../src/core/turn.ts';
import { isJustWar } from '../../src/core/relations.ts';
import { canDeclareWar, declareWar } from '../../src/core/peace.ts';
import { corpsAt, corpsByProvince, holderOf, menOf, moveCorps, removeCorps, withCorpsIndex } from '../../src/core/state.ts';
import type { GameState } from '../../src/core/state.ts';
import { testGame, type Setup } from '../helpers/world.ts';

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
  s.alliances.push({ sides: [f('ally'), f('enemy')], until: 9, since: 1 });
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

describe('a lord and its vassals', () => {
  /** L has two vassals and the ally A, which has a vassal W of its own; X and Y stand apart, Y being the vassal of X. */
  const realm = (more: Partial<Setup> = {}) => testGame({
    links: 'l-v v-u u-a a-w w-x x-y y-z', factions: { L: 'l', V: 'v', U: 'u', A: 'a', W: 'w', X: 'x', Y: 'y', Z: 'z' },
    vassals: ['L-V', 'L-U', 'A-W', 'X-Y'], alliances: ['L-A'], ...more,
  });
  const [L, V, U, A, W, X, Y, Z] = [0, 1, 2, 3, 4, 5, 6, 7];

  test('who obeys whom', () => {
    const { s } = realm();
    expect([lordOf(s, V), lordOf(s, L), headOf(s, V), headOf(s, L)]).toEqual([L, null, L, L]);
    expect([vassalsOf(s, L), vassalsOf(s, V), friendsOf(s, L), friendsOf(s, W), friendsOf(s, Z)]).toEqual([[V, U], [], [V, U, A, W], [L, V, U, A], []]);
  });

  test('vassals of one lord, and the ally of that lord, are friends without being allies', () => {
    const { s } = realm();
    expect([friendly(s, V, U), friendly(s, L, V), friendly(s, V, A), friendly(s, V, W), friendly(s, V, X)]).toEqual([true, true, true, true, false]);
    expect([allied(s, L, V), allied(s, V, A), alliesOf(s, L)]).toEqual([false, false, [A]]);
    expect([V, A, W, X].map((other) => relationOf(s, other))).toEqual(['ally', 'ally', 'ally', 'other']);
  });

  test.each([
    ['a war of the lord', 'L-X'], ['a war against a vassal', 'X-V'], ['a war of a vassal against another vassal', 'V-Y'], ['a war of an ally', 'A-X'], ['a war of the vassal of an ally', 'Y-W'],
  ])('%s is a war for all of them', (_, war) => {
    const { s } = realm({ wars: [war] });
    for (const one of [L, V, U, ...(war === 'A-X' || war === 'Y-W' ? [A, W] : [])]) for (const other of [X, Y]) {
      expect([one, other, hostile(s, one, other), hostile(s, other, one)]).toEqual([one, other, true, true]);
    }
    expect([hostile(s, L, V), hostile(s, V, U), hostile(s, L, A), hostile(s, X, Y), hostile(s, V, Z), hostile(s, X, Z)]).toEqual([false, false, false, false, false, false]);
    expect(groupsAtWar(s, L, X) || groupsAtWar(s, A, X)).toBe(true);
    expect(groupsAtWar(s, L, Z)).toBe(false);
  });

  test('a truce with the lord covers its vassals, but not a war of their own', () => {
    const { s } = realm({ wars: ['A-X', 'V-X'] });
    s.truces.push({ sides: [L, X], until: 9 });
    expect([hostile(s, L, X), hostile(s, U, X), hostile(s, U, Y), truceBetween(s, U, Y)]).toEqual([false, false, false, true]);
    expect([hostile(s, V, X), hostile(s, A, X)]).toEqual([true, true]);
  });

  test('nobody declares war inside a group, on the vassal of an ally, or on one whose lord has a truce', () => {
    const { s } = realm();
    expect([[L, V], [V, U], [L, W], [U, A], [L, X], [L, Y]].map(([a, b]) => canDeclareWar(s, a!, b!))).toEqual([false, false, false, false, true, true]);
    s.truces.push({ sides: [L, X], until: 9 });
    expect([canDeclareWar(s, L, Y), canDeclareWar(s, L, Z)]).toEqual([false, true]);
  });

  test('land goes to whoever of the group is at war', () => {
    const { s } = realm({ wars: ['L-X', 'U-Y'] });
    expect([principalOf(s, V, X), principalOf(s, U, X), principalOf(s, A, X), principalOf(s, W, X), principalOf(s, L, Y), principalOf(s, U, Y)]).toEqual([L, L, L, L, U, U]);
    expect(principalOf(s, X, V)).toBe(X);
  });

  test('a new war draws in the lord, its vassals and its allies with theirs', () => {
    const { s } = realm();
    expect(drawnIn(s, X, V)).toEqual([L, U, A, W]);
    expect(drawnIn(s, Z, X)).toEqual([Y]);
    expect(drawnIn(s, X, Z)).toEqual([]);
    expect(s.wars).toEqual([]);
  });
});

test('without vassals nothing has changed', () => {
  const war = (s: GameState, a: number, b: number) => a !== b && s.wars.some(({ sides }) => sides.includes(a) && sides.includes(b));
  const pact = (s: GameState, a: number, b: number) => s.alliances.some(({ sides }) => sides.includes(a) && sides.includes(b));
  const truce = (s: GameState, a: number, b: number) => s.truces.some(({ sides, until }) => until > s.turn && sides.includes(a) && sides.includes(b));
  // The rules as they were before there were vassals.
  const old = {
    friendly: (s: GameState, a: number, b: number) => a === b || pact(s, a, b),
    hostile: (s: GameState, a: number, b: number) => a !== b && (war(s, a, b)
      || (!pact(s, a, b) && !truce(s, a, b) && (alliesOf(s, a).some((ally) => war(s, ally, b)) || alliesOf(s, b).some((ally) => war(s, ally, a))))),
    principal: (s: GameState, a: number, b: number) => (war(s, a, b) ? a : alliesOf(s, a).find((ally) => war(s, ally, b)) ?? a),
    mayDeclare: (s: GameState, a: number, b: number) => a !== b && !war(s, a, b) && !pact(s, a, b) && !truce(s, a, b),
  };
  const dice = { random: 11 } as GameState;
  let fights = 0;
  for (let round = 0; round < 200; round++) {
    const { s } = testGame({ links: 'a-b b-c c-d d-e e-f', factions: { a: 'a', b: 'b', c: 'c', d: 'd', e: 'e', f: 'f' } });
    for (let a = 0; a < 6; a++) for (let b = a + 1; b < 6; b++) {
      const sides: [number, number] = random(dice) < 0.5 ? [a, b] : [b, a];
      const kind = randomIndex(dice, 6);
      if (kind === 0) s.wars.push({ sides, since: 1, stakes: [] as never });
      if (kind === 1) s.alliances.splice(randomIndex(dice, s.alliances.length + 1), 0, { sides, until: 9, since: 0 });
      if (kind === 2) s.truces.push({ sides, until: 9 });
    }
    for (let a = 0; a < 6; a++) for (let b = 0; b < 6; b++) {
      expect([a, b, friendly(s, a, b), hostile(s, a, b), principalOf(s, a, b), canDeclareWar(s, a, b)]).toEqual([a, b, old.friendly(s, a, b), old.hostile(s, a, b), old.principal(s, a, b), old.mayDeclare(s, a, b)]);
      fights += Number(hostile(s, a, b));
    }
  }
  expect(fights).toBeGreaterThan(500);
});

test('whom a lord has to fight once a country obeys it', () => {
  const setup = { links: 'a-b b-c c-d d-e', factions: { me: 'a', beaten: 'b', foe: 'c', friend: 'd', far: 'e' }, wars: ['me-beaten', 'beaten-foe', 'beaten-friend', 'far-foe'], alliances: ['me-friend'] };
  const { s } = testGame(setup);
  expect(foesGained(s, 0, 1)).toEqual([2]);
  const already = testGame({ ...setup, wars: [...setup.wars, 'me-foe'] }).s;
  expect(foesGained(already, 0, 1)).toEqual([]);
});

describe('enemies through the wars of others', () => {
  const [ME, X, V, Y, F, Z] = [0, 1, 2, 3, 4, 5];
  const board = () => testGame({
    links: 'a-b b-c c-d d-e e-f', factions: { me: 'a', x: 'b', v: 'c', y: 'd', f: 'e', z: 'f' }, vassals: ['x-v'], alliances: ['x-y', 'me-f'], wars: ['me-x', 'f-z'],
  });

  test('whose wars make two countries enemies', () => {
    const { s } = board();
    const behind = (other: number) => warsBehind(s, ME, other).map(({ ours, theirs }) => [ours, theirs]);
    expect([behind(X), behind(V), behind(Y), behind(Z), behind(F)]).toEqual([[[ME, X]], [[ME, X]], [[ME, X]], [[F, Z]], []]);
    s.truces = [{ sides: [ME, V], until: 9 }];
    expect(behind(V)).toEqual([]);
  });

  test('war on somebody who fights for an enemy of mine has a reason, one for an ally alone has none', () => {
    const { w, s } = board();
    expect([V, Y, Z].map((other) => isJustWar(w, s, ME, other))).toEqual([true, true, false]);
    const [event] = declareWar(w, s, ME, V);
    expect(event).toMatchObject({ type: 'warDeclared', on: V, just: true });
  });

  test('a truce hides enemies only for a time', () => {
    const { s } = testGame({ links: 'a-b b-c', factions: { me: 'a', beaten: 'b', foe: 'c' }, wars: ['me-beaten', 'beaten-foe'] });
    s.truces = [{ sides: [0, 2], until: 9 }];
    expect(foesGained(s, 0, 1)).toEqual([2]);
  });

  test('the player hears of everybody who turns against it because of others', () => {
    const { w, s } = testGame({ links: 'a-b b-c c-d', factions: { me: 'a', x: 'b', y: 'c', z: 'd' }, wars: ['me-x'], alliances: ['x-z'] });
    // The computer allies in its part of the turn.
    const rules = { ...w.rules, ai: { ...w.rules.ai, diplomacy: (_: unknown, state: typeof s) => { state.alliances.push({ sides: [1, 2], until: 90, since: 0 }); return []; } } };
    const told = runTurn({ ...w, rules }, s).events.filter(({ type }) => type === 'becameEnemy');
    expect(told).toEqual([{ type: 'becameEnemy', faction: 2, ours: 0, theirs: 1 }]);
    const truce = { ...s, truces: [{ sides: [0, 3] as [number, number], until: 2 }] };
    expect(runTurn(w, truce).events).toContainEqual({ type: 'becameEnemy', faction: 3, ours: 0, theirs: 1 });
    expect(runTurn(w, s).events.filter(({ type }) => type === 'becameEnemy')).toEqual([]);
  });
});

test('the countries at war are those that have somebody to fight', () => {
  const ids = [...'abcdefgh'];
  const { s } = testGame({ links: ids.slice(1).map((id) => `a-${id}`).join(' '), factions: Object.fromEntries(ids.map((id) => [id, id])) });
  // A small generator, so that the same boards come every time.
  let seed = 7;
  const pick = (count: number): number => { seed = (seed * 48_271) % 2_147_483_647; return seed % count; };
  const pairs = (count: number): [number, number][] => Array.from({ length: count }, (): [number, number] => [pick(8), pick(8)]).filter(([a, b]) => a !== b);
  const stake = { land: {}, capital: 0, landPoints: 0, men: 0, killed: 0 };
  const sizes = new Set<number>();
  for (let board = 0; board < 300; board++) {
    s.factions.forEach((faction) => { faction.lord = null; });
    // The last two may obey one of the first three, who have no lord.
    for (const vassal of [6, 7]) if (pick(2) === 0) s.factions[vassal]!.lord = pick(3);
    s.alliances = pairs(pick(4)).filter((sides) => sides.every((one) => s.factions[one]?.lord === null)).map((sides) => ({ sides, until: 99, since: 0 }));
    // Truces are made between countries that obey nobody.
    s.truces = pairs(pick(3)).filter((sides) => sides.every((one) => s.factions[one]?.lord === null)).map((sides) => ({ sides, until: 99 }));
    // Nobody is at war with a friend, or while there is a truce.
    s.wars = pairs(pick(3)).filter(([a, b]) => !friendly(s, a, b) && !truceBetween(s, a, b)).map((sides) => ({ sides, since: 1, stakes: [stake, stake] }));
    const fighting = s.factions.flatMap((_, i) => (s.factions.some((_other, other) => hostile(s, i, other)) ? [i] : []));
    expect([...countriesAtWar(s)]).toEqual(fighting);
    sizes.add(fighting.length);
  }
  expect(sizes.size).toBeGreaterThan(4);
});
