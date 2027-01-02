import { expect, test } from 'vitest';
import { declareWar, mayDemand } from '../../src/core/peace.ts';
import { frontsOf, nextFront, type Front } from '../../src/ui/fronts.ts';
import { testGame } from '../helpers/world.ts';

const [ME, FOE, THIRD, ALLY, VASSAL, FAR] = [0, 1, 2, 3, 4, 5];
const board = () => {
  const { w, s, p } = testGame({
    links: 'home-a a-b b-c c-d d-e e-f', factions: { me: 'home', foe: 'a b', third: 'c', ally: 'd', vassal: 'e', far: 'f' }, alliances: ['me-ally'], vassals: ['me-vassal'],
  });
  declareWar(w, s, FOE, ME);
  declareWar(w, s, ME, THIRD);
  declareWar(w, s, ALLY, FAR);
  declareWar(w, s, VASSAL, FAR);
  return { w, s, p };
};

test('only the own wars, the oldest first', () => {
  const { w, s } = board();
  s.wars[0]!.since = 8;
  s.wars[1]!.since = 3;
  expect(s.wars).toHaveLength(4);
  expect(frontsOf(w, s).map(({ on, since }) => [on, since])).toEqual([[THIRD, 3], [FOE, 8]]);
  s.wars = s.wars.slice(2);
  expect(frontsOf(w, s)).toEqual([]);
});

test('what each side has reached, whoever began', () => {
  const { w, s, p } = board();
  s.occupier[p('a')] = ME + 1;
  const [foe, third] = frontsOf(w, s);
  const war = s.wars[0]!;
  expect(war.sides).toEqual([FOE, ME]);
  expect(foe).toEqual({ id: '1-0', on: FOE, leader: null, since: 1, ours: w.rules.peace.score(w, s, war, ME).progress, theirs: w.rules.peace.score(w, s, war, FOE).progress, goals: [0.8, 0.8], weary: 0, punished: null, canDemand: false });
  expect(foe!.ours).toBeGreaterThan(foe!.theirs);
  expect(third).toMatchObject({ on: THIRD, ours: 0, theirs: 0 });
});

test('demands can be made as soon as the rules say so', () => {
  const { w, s, p } = board();
  for (const id of ['a', 'b']) s.occupier[p(id)] = ME + 1;
  expect(mayDemand(w, s, s.wars[0]!, ME)).toBe(true);
  expect(frontsOf(w, s).map(({ canDemand }) => canDemand)).toEqual([true, false]);
});

test('a long war shows what its length has added, and a punishment what each side needs', () => {
  const { w, s } = board();
  Object.assign(w.bundle.balance.peace, { wearyAfter: 10, wearyPerTurn: 0.03 });
  w.bundle.balance.tyranny = testGame({ links: 'me', factions: { me: 'me' }, tyrants: true }).w.bundle.balance.tyranny;
  s.wars[0]!.isPunitive = true;
  s.turn = 15;
  expect(frontsOf(w, s)[0]).toMatchObject({ on: FOE, goals: [0.8, 0.5], weary: expect.closeTo(0.12), punished: ME });
});

test('one war after the other, and then none', () => {
  const fronts = ['0-4', '2-0', '0-7'].map((id): Front => ({ id, on: 1, leader: null, since: 1, ours: 0, theirs: 0, goals: [0.8, 0.8], weary: 0, punished: null, canDemand: false }));
  expect([null, '0-4', '2-0', '0-7'].map((open) => nextFront(fronts, open))).toEqual(['0-4', '2-0', '0-7', null]);
  // The one that was open is over.
  expect(nextFront(fronts, '0-9')).toBe('0-4');
  expect([nextFront([], null), nextFront([], '0-4')]).toEqual([null, null]);
});

test('the war of an ally is listed once the player helps in it, and only that ally can make demands', () => {
  const { w, s, p } = board();
  // What I take counts for my vassal while that has a war of its own there.
  s.wars = s.wars.filter(({ sides }) => sides[0] !== VASSAL);
  const war = s.wars.find(({ sides }) => sides[0] === ALLY)!;
  war.helpers[0].push({ faction: ME, men: 0, lost: 0, against: 0 });
  s.occupier[p('f')] = ME + 1;
  const helped = frontsOf(w, s).find(({ leader }) => leader !== null);
  expect(helped).toEqual({ id: `${ALLY}-${FAR}`, on: FAR, leader: ALLY, since: war.since, ours: 1, theirs: 0, goals: [0.8, 0.8], weary: 0, punished: null, canDemand: false });
  expect(frontsOf(w, s)).toHaveLength(3);
  // On the side of whoever was attacked it is the same.
  war.helpers = [[], [{ faction: ME, men: 0, lost: 0, against: 0 }]];
  expect(frontsOf(w, s).find(({ leader }) => leader !== null)).toMatchObject({ on: ALLY, leader: FAR });
});
