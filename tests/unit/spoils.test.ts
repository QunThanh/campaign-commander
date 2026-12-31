import { beforeEach, describe, expect, test } from 'vitest';
import { truceBetween } from '../../src/core/diplomacy.ts';
import { declareWar, demandProblem, signPeace } from '../../src/core/peace.ts';
import { opinionOf } from '../../src/core/relations.ts';
import { pointsOf, sharePrice, trucesAfter } from '../../src/core/spoils.ts';
import type { Share, War, Demand } from '../../src/core/state.ts';
import { shippedRules, testGame, type TestGame } from '../helpers/world.ts';

const [ME, FOE, PAL, THEIR, OTHER] = [0, 1, 2, 3, 4];
type Board = TestGame & { war: War; demand: (provinces: string, more?: Partial<Demand>) => Demand; share: (provinces: string, money?: number) => Share };
let game: Board;

/** Both sides have a helper. `me` touches x and y, `pal` touches y and z; the seat lies behind them all. */
beforeEach(() => {
  const made = testGame({
    links: 'home-x home-y pal-y pal-z x-y y-z x-seat y-seat z-seat seat-their their-other', money: { foe: 1000, me: 0, pal: 0 },
    factions: { me: 'home', foe: 'seat x y z', pal: 'pal', their: 'their', other: 'other' }, alliances: ['me-pal', 'foe-their'],
  });
  const { w, s, p, corps } = made;
  w.bundle.balance.peace.demandAt = 0;
  corps('foe', 'seat', 40_000);
  declareWar(w, s, ME, FOE);
  const war = s.wars[0]!;
  war.helpers = [[{ faction: PAL, men: 0, lost: 0, against: 0 }], [{ faction: THEIR, men: 0, lost: 0, against: 0 }]];
  const ids = (text: string) => text.split(' ').filter(Boolean).map(p);
  game = {
    ...made, war,
    demand: (provinces, more = {}) => ({ provinces: ids(provinces), men: 0, money: 0, ...more }),
    share: (provinces, money = 0) => ({ faction: PAL, provinces: ids(provinces), money }),
  };
});
/** Points for both, from men killed. */
const earn = (mine: number, pals: number) => Object.assign(game.war.stakes[1], { killed: (mine + pals) * 1000, killedBy: { [PAL]: pals * 1000 } });
const problem = (demand: Demand, ...shares: Share[]) => demandProblem(game.w, game.s, game.war, ME, { ...demand, shares });
const priceOfZ = () => sharePrice(game.w, game.s, game.war, game.share('z'));

describe('sharing what was won', () => {
  test('each pays with its own points', () => {
    earn(20, priceOfZ() - 0.5);
    expect(pointsOf(game.w, game.s, game.war, ME)).toBeCloseTo(20);
    expect(problem(game.demand(''), game.share('z'))).toBe('points');
    earn(0, priceOfZ() + 0.1);
    expect([problem(game.demand(''), game.share('z')), problem(game.demand('x'))]).toEqual([null, 'points']);
    // 300 money for a point.
    earn(0, 1);
    expect([problem(game.demand(''), game.share('', 300)), problem(game.demand(''), game.share('', 301))]).toEqual([null, 'points']);
  });

  test('the main country may take what a helper occupies, and the other way round', () => {
    earn(12, 12);
    game.s.occupier[game.p('x')] = PAL + 1;
    game.s.occupier[game.p('z')] = ME + 1;
    expect(problem(game.demand('x'), game.share('z'))).toBeNull();
    game.s.occupier[game.p('z')] = OTHER + 1;
    expect(problem(game.demand('x'), game.share('z'))).toBe('notTheirs');
  });

  test('nobody gets the same province twice', () => {
    earn(12, 12);
    expect([problem(game.demand('y'), game.share('y')), problem(game.demand(''), game.share('y y')), problem(game.demand(''), game.share('home'))]).toEqual(['notTheirs', 'notTheirs', 'notTheirs']);
  });

  test('the land of a share has to touch the land of its country', () => {
    earn(12, 12);
    expect([problem(game.demand('y'), game.share('x')), problem(game.demand(''), game.share('x')), problem(game.demand(''), game.share('x y'))]).toEqual(['notAdjacent', 'notAdjacent', null]);
  });

  test('the money of the loser is only there once', () => {
    earn(12, 12);
    expect([problem(game.demand('', { money: 800 }), game.share('', 300)), problem(game.demand('', { money: 800 }), game.share('', 200)), problem(game.demand(''), game.share('', -1))]).toEqual(['money', null, 'badMoney']);
  });

  test('only helpers get a share, each one', () => {
    earn(12, 12);
    expect([problem(game.demand(''), { ...game.share(''), faction: OTHER }), problem(game.demand(''), game.share(''), game.share('')), problem(game.demand(''), { ...game.share(''), faction: THEIR })]).toEqual(['badTarget', 'badTarget', 'badTarget']);
  });

  test('a loser that has to obey keeps a province, whoever takes the others', () => {
    earn(39, 0);
    game.corps('me', 'home', 200_000);
    Object.assign(game.war.stakes[1], { men: 400_000, killed: 300_000, killedBy: { [PAL]: 150_000 } });
    const [vassal, all] = [game.demand('x seat', { vassal: true }), game.share('y z')];
    expect([problem(vassal, game.share('y')), problem(vassal, all)]).toEqual([null, 'landLeft']);
  });

  test('signing gives everybody its part and peace between all', () => {
    earn(12, 12);
    const { w, s, p, war } = game;
    s.occupier[p('x')] = PAL + 1;
    s.occupier[p('seat')] = PAL + 1;
    const before = opinionOf(w, s, PAL, FOE);
    expect(trucesAfter(s, war)).toEqual([[ME, FOE], [ME, THEIR], [PAL, FOE], [PAL, THEIR]]);
    const resting = war.helpers.flat().map(({ faction }) => faction);
    expect(resting).toEqual([PAL, THEIR]);
    const events = signPeace(w, s, war, ME, { ...game.demand('x', { money: 600 }), shares: [game.share('z', 300)] });
    expect(events).toEqual([{ type: 'peace', winner: ME, loser: FOE, provinces: [p('x')], men: 0, money: 600, shares: [{ faction: PAL, provinces: [p('z')], money: 300 }], resting }]);
    expect(['x', 'y', 'z', 'seat'].map((id) => [s.owner[p(id)], s.occupier[p(id)]])).toEqual([[ME + 1, 0], [FOE + 1, 0], [PAL + 1, 0], [FOE + 1, 0]]);
    expect([ME, PAL, FOE].map((one) => s.factions[one]!.money)).toEqual([600, 300, 100]);
    expect([[ME, FOE], [ME, THEIR], [PAL, FOE], [PAL, THEIR], [ME, OTHER]].map(([a, b]) => truceBetween(s, a!, b!))).toEqual([true, true, true, true, false]);
    expect(opinionOf(w, s, PAL, FOE)).toBeLessThan(before);
  });

  test('a war of their own goes on, and friends need no peace', () => {
    const { w, s, war } = game;
    s.wars.push({ ...structuredClone(war), sides: [PAL, THEIR], helpers: [[], []] });
    expect(trucesAfter(s, war)).toEqual([[ME, FOE], [ME, THEIR], [PAL, FOE]]);
    s.wars.pop();
    s.alliances.push({ sides: [PAL, THEIR], since: 1, until: 99 });
    expect(trucesAfter(s, war)).toEqual([[ME, FOE], [ME, THEIR], [PAL, FOE]]);
    signPeace(w, s, war, ME, game.demand(''));
    expect(s.wars).toEqual([]);
  });

  test('whoever has made peace no longer helps another country against the same enemy', () => {
    const { w, s, war } = game;
    s.alliances.push({ sides: [PAL, OTHER], since: 1, until: 99 });
    s.wars.push({ ...structuredClone(war), sides: [OTHER, FOE], helpers: [[{ faction: PAL, men: 0, lost: 0, against: 0 }], []] });
    signPeace(w, s, war, ME, game.demand(''));
    expect(s.wars.map(({ sides, helpers }) => [sides, helpers])).toEqual([[[OTHER, FOE], [[], []]]]);
  });
});

describe('what the computer chooses for itself', () => {
  test('never what is gone already, and always something possible', () => {
    const { ai } = shippedRules();
    for (const [mine, pals] of [[0, 0], [7, 3], [3, 8], [12, 20], [0, 39]] as const) for (const taken of ['', 'y', 'x y', 'z'] as const) {
      earn(mine, pals);
      const demand = game.demand(taken, { money: 400 });
      const shares = ai.shares(game.w, game.s, game.war, ME, demand);
      expect(shares.map(({ faction }) => faction)).toEqual([PAL]);
      expect(shares[0]!.provinces.filter((province) => demand.provinces.includes(province))).toEqual([]);
      // The part of the main country itself may cost more than it has here.
      expect(problem(game.demand('', { money: 400 }), ...shares)).toSatisfy((found) => found === null || (mine < 2 && found === 'points'));
    }
    earn(0, 39);
    expect(ai.shares(game.w, game.s, game.war, ME, game.demand('y'))[0]!.provinces.length).toBeGreaterThan(0);
  });

  test('the winner of a war of the computer shares with its helpers', () => {
    const { w, s, war, p } = game;
    w.rules = shippedRules();
    s.player = OTHER;
    earn(12, 12);
    w.bundle.balance.peace.demandAt = 0.05;
    const events = w.rules.ai.diplomacy(w, s);
    const [peace] = events.filter((event) => event.type === 'peace');
    expect(peace?.shares?.[0]?.faction).toBe(PAL);
    expect(peace!.shares![0]!.provinces.map((province) => s.owner[province])).toEqual(peace!.shares![0]!.provinces.map(() => PAL + 1));
    expect(s.wars).not.toContain(war);
    expect(peace!.provinces).toContain(p('seat'));
  });
});
