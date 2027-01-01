import { describe, expect, test } from 'vitest';
import { affordable, buildingPlans, purses, RESERVE_TURNS } from '../../packs/rules/co-ban/lib/budget.ts';
import { wagesOf } from '../../src/core/economy.ts';
import { totalOf } from '../../src/core/rules.ts';
import { menOf, type GameState } from '../../src/core/state.ts';
import { runTurn } from '../../src/core/turn.ts';
import { buildProblem } from '../../src/core/works.ts';
import { testGame, type Setup, type TestGame } from '../helpers/world.ts';

/** The computer plays and everything can be built. */
const play = (setup: Setup): TestGame => {
  const game = testGame({ ...setup, thinking: true });
  game.w.bundle.balance.buildable = Object.keys(game.w.bundle.balance.construction);
  return game;
};
const purseOf = ({ w, s, f }: TestGame, faction = 'lord') => purses(w, s)[f(faction)]!;
const incomeOf = ({ w, f }: TestGame, s: GameState) => totalOf(w.rules.economy.incomes(w, s)[f('lord')]!);

describe('what a lord can pay for', () => {
  // b gives 1,000 a turn. Its levies cost 150 for a thousand, and 25 a turn.
  const lord = (money: number, more: Partial<Setup> = {}) => play({ links: 'me-b b-c', factions: { me: 'me c', lord: 'b' }, people: { b: 100_000 }, money: { lord: money }, ...more });
  const most = (game: TestGame, share = 0.5) => affordable(game.w, game.s, purseOf(game), game.p('b'), 'infantry', share);

  test('income, wages and money of every country', () => {
    const game = lord(700);
    game.corps('lord', 'b', 10_000);
    expect(purseOf(game)).toEqual({ income: 1000, wages: 350, money: 700 });
    expect(purses(game.w, game.s)).toHaveLength(2);
  });

  test('wages take no more than the given share of the income', () => {
    expect(most(lord(1_000_000))).toBe(20_000);
    expect(most(lord(1_000_000), 0.9)).toBe(36_000);
    const game = lord(1_000_000);
    game.corps('lord', 'b', 10_000);
    expect(most(game)).toBe(6000);
    game.corps('lord', 'b', 10_000);
    expect(most(game)).toBe(0);
  });

  test('no more than there is room for', () => {
    const game = lord(1_000_000);
    expect(affordable(game.w, game.s, purseOf(game), game.p('b'), 'infantry', 0.5, 700)).toBe(700);
  });

  test('two turns of wages are left over, those of the new men included', () => {
    // 1,000 men: 150 now and 50 for two turns.
    expect(most(lord(200))).toBe(1000);
    const game = lord(900);
    game.corps('lord', 'b', 10_000);
    expect(most(game)).toBe(1000);
  });
});

describe('what a lord builds', () => {
  const board = (more: Partial<Setup> = {}) => play({ links: 'me-far far-b b-c c-d', factions: { me: 'me far', lord: 'b c d' }, people: { b: 10_000, c: 30_000, d: 20_000 }, ...more });
  /** Everything it would start now, all of it possible and paid for, in provinces that have nothing else to do. */
  const plansOf = (game: TestGame) => {
    const [lord, purse] = [game.f('lord'), purseOf(game)];
    const plans = buildingPlans(game.w, game.s, lord, purse);
    for (const { province, building } of plans) expect(buildProblem(game.w, game.s, lord, province, building)).toBeNull();
    const cost = plans.reduce((sum, { building }) => sum + (game.w.bundle.balance.construction[building]?.price ?? Infinity), 0);
    if (plans.length > 0) expect(cost).toBeLessThanOrEqual(purse.money - purse.wages * RESERVE_TURNS);
    expect(new Set(plans.map(({ province }) => province)).size).toBe(plans.length);
    return plans.map(({ province, building }) => [game.w.bundle.map.provinces[province]?.id, building]);
  };
  const best = (game: TestGame) => plansOf(game)[0] ?? null;
  const walled = { wars: ['me-lord'], buildings: { me: ['wall'], b: ['barracks'] } };

  test('a camp first, where most people live, and only one', () => {
    expect(best(board())).toEqual(['c', 'barracks']);
    expect(plansOf(board()).filter(([, building]) => building === 'barracks')).toHaveLength(1);
    const game = board();
    game.s.works[game.p('b')] = { building: 'barracks', left: 1, turns: 2, paid: 800 };
    expect(plansOf(game).some(([, building]) => building === 'barracks')).toBe(false);
  });

  test('something in every province that has nothing to do, as far as the money goes', () => {
    const game = board({ buildings: { b: ['barracks'] } });
    expect(plansOf(game)).toEqual([['c', 'farm'], ['d', 'farm'], ['b', 'farm']]);
    game.s.factions[1]!.money = 1700;
    expect(plansOf(game)).toEqual([['c', 'farm'], ['d', 'farm']]);
    game.corps('lord', 'c', 2000);
    // 140 of 1,700 are kept for wages: what is left pays for no second farm, but for something cheaper.
    expect(plansOf(game)).toEqual([['c', 'farm'], ['b', 'medic']]);
    game.s.works[game.p('c')] = { building: 'moat', left: 1, turns: 2, paid: 500 };
    expect(plansOf(game)).toEqual([['d', 'farm'], ['b', 'medic']]);
  });

  test('what it has promised first, from the money put aside for it', () => {
    const game = board({ buildings: { b: ['barracks'] }, money: { lord: 2000 } });
    const [b, d] = [game.p('b'), game.p('d')];
    game.s.pledges[d] = { wishes: ['city', 'wall'], left: 9 };
    expect(purseOf(game).money).toBe(0);
    expect(buildingPlans(game.w, game.s, game.f('lord'), purseOf(game))).toEqual([{ province: d, building: 'city' }]);
    game.s.buildings[d] = ['city'];
    // 1,000 for the wall, and as much for something else.
    expect(buildingPlans(game.w, game.s, game.f('lord'), purseOf(game)).slice(0, 2)).toEqual([{ province: d, building: 'wall' }, { province: game.p('c'), building: 'farm' }]);
    game.s.pledges[d] = null;
    game.s.pledges[b] = { wishes: ['city'], left: 9 };
    game.s.factions[1]!.money = 1999;
    expect(buildingPlans(game.w, game.s, game.f('lord'), purseOf(game))).toEqual([]);
  });

  test('a port where it pays back soonest, and none without a coast', () => {
    // Its money comes back after 15 turns; a market brings 60 a turn for 1,200 where 20,000 people live.
    const sea = { seas: 'bay', seaLinks: 'd-bay', people: { b: 10_000, c: 10_000, d: 20_000 }, buildings: { b: ['barracks'], c: ['farm'], d: ['farm'] } };
    expect(best(board(sea))).toEqual(['d', 'port']);
    expect(plansOf(board({ ...sea, seas: '', seaLinks: '' })).some(([, building]) => building === 'port')).toBe(false);
  });

  test('a forge when an enemy has walls, and it saves for it', () => {
    expect(best(board(walled))).toEqual(['c', 'forge']);
    expect(best(board({ ...walled, money: { lord: 1199 } }))).toBeNull();
    expect(best(board({ ...walled, buildings: { me: ['wall'], b: ['barracks', 'forge'] }, money: { lord: 1199 } }))).not.toBeNull();
    // Nothing that comes after the forge is started while it saves, though the camp before it is.
    expect(plansOf(board({ ...walled, buildings: { me: ['wall'] }, money: { lord: 1900 } }))).toEqual([['c', 'barracks']]);
    const building = board({ ...walled, money: { lord: 1199 } });
    building.s.works[building.p('d')] = { building: 'forge', left: 1, turns: 2, paid: 1200 };
    expect(plansOf(building)).not.toEqual([]);
    expect(plansOf(building).some(([, id]) => id === 'forge')).toBe(false);
  });

  test('does not save for a forge nobody lets it build', () => {
    const game = board(walled);
    game.w.bundle.balance.buildable = ['farm'];
    expect(best(game)).toEqual(['c', 'farm']);
  });

  test('every third turn something to defend the border with', () => {
    const game = board({ wars: ['me-lord'], buildings: { b: ['barracks'] } });
    game.s.turn = 3;
    expect(best(game)).toEqual(['b', 'moat']);
    game.s.buildings[game.p('b')] = ['barracks', 'city', 'moat'];
    expect(best(game)).toEqual(['b', 'wall']);
    game.s.buildings[game.p('b')] = ['barracks', 'city', 'wall', 'moat', 'tower'];
    expect(best(game)?.[0]).not.toBe('b');
  });

  test('the border with a country it dislikes counts as well, but not one with a friend', () => {
    const game = board({ buildings: { b: ['barracks'] } });
    game.s.turn = 3;
    expect(best(game)?.[1]).not.toBe('moat');
    game.s.opinions['0-1'] = -1;
    expect(best(game)).toEqual(['b', 'moat']);
  });

  test('otherwise what pays for itself soonest', () => {
    const game = board({ buildings: { b: ['barracks'] } });
    // c gives 300 tax. Farm: 800 / (150 x 0.5), market: 1200 / 90, city: 2000 / (60 + 75 x 0.5).
    expect(best(game)).toEqual(['c', 'farm']);
    game.s.buildings[game.p('c')] = ['farm'];
    expect(best(game)).toEqual(['c', 'market']);
  });

  test('a stable and then medics once nothing is left to earn with', () => {
    const rich = ['city', 'market', 'farm', 'school'];
    const game = board({ buildings: { b: [...rich, 'barracks'], c: rich, d: [...rich, 'barracks'] } });
    expect(best(game)).toEqual(['d', 'stable']);
    game.s.buildings[game.p('d')]?.push('stable');
    expect(best(game)).toEqual(['d', 'medic']);
    game.s.buildings[game.p('d')]?.push('medic');
    expect(best(game)).toBeNull();
  });

  test('takes what it can pay for with two turns of wages left over', () => {
    const game = board({ buildings: { b: ['barracks'] }, money: { lord: 1000 } });
    expect(best(game)).toEqual(['c', 'farm']);
    game.corps('lord', 'c', 3000);
    expect([purseOf(game).wages, best(game)]).toEqual([105, ['b', 'medic']]);
    game.corps('lord', 'c', 3000);
    expect(best(game)).toBeNull();
  });

  test('never what needs another building first', () => {
    const game = board({ wars: ['me-lord'], buildings: { b: ['barracks', 'moat', 'tower'] } });
    game.s.turn = 3;
    expect(best(game)?.[1]).not.toBe('wall');
  });
});

describe('a turn of the computer', () => {
  test('at peace it builds first and only raises corps in odd turns', () => {
    const game = play({ links: 'me-b b-c', factions: { me: 'me', lord: 'b c' }, people: { b: 100_000 }, money: { lord: 1000 } });
    const odd = runTurn(game.w, game.s).state;
    expect(odd.works[game.p('b')]?.building).toBe('barracks');
    const even = { ...structuredClone(game.s), turn: 2 };
    even.factions[1]!.money = 1_000_000;
    expect(runTurn(game.w, even).state.corps).toEqual([]);
    expect(runTurn(game.w, { ...even, turn: 3 }).state.corps).toHaveLength(1);
  });

  test('at war it raises corps first, in every turn', () => {
    const game = play({ links: 'me-b b-c', factions: { me: 'me', lord: 'b c' }, people: { b: 100_000 }, money: { lord: 1000 }, wars: ['me-lord'] });
    for (const turn of [1, 2]) {
      const { state } = runTurn(game.w, { ...structuredClone(game.s), turn });
      expect(state.corps).toHaveLength(1);
      expect(state.works.filter(Boolean)).toEqual([]);
    }
  });

  test('never pays more than 55% of its income in wages for new corps, nor raises small ones', () => {
    for (const money of [150, 500, 3000, 1_000_000]) {
      const game = play({ links: 'me-b b-c c-d', factions: { me: 'me', lord: 'b c d' }, people: { b: 40_000, c: 30_000, d: 20_000 }, money: { lord: money }, wars: ['me-lord'] });
      const { state } = runTurn(game.w, game.s);
      expect(wagesOf(game.w, state)[1]).toBeLessThanOrEqual(incomeOf(game, game.s) * 0.55);
      for (const corps of state.corps) expect(menOf(corps)).toBeGreaterThanOrEqual(1000);
    }
  });

  test('raises cavalry anywhere when the rules ask for no building', () => {
    const game = play({ links: 'me-b b-c', factions: { me: 'me', lord: 'b c' }, people: { b: 100_000 }, money: { lord: 1_000_000 }, wars: ['me-lord'] });
    const kinds = () => runTurn(game.w, game.s).state.corps.map(({ units }) => units.some((unit) => unit.class === 'horse'));
    expect(kinds()).toEqual([false]);
    game.w.rules = { ...game.w.rules, recruit: { ...game.w.rules.recruit, needs: () => null } };
    expect(kinds()).toEqual([true]);
  });

  test('chieftains build nothing', () => {
    const game = play({ links: 'me-b', factions: { me: 'me', chief: 'b' }, chieftains: ['chief'] });
    game.s.factions[1]!.money = 1_000_000;
    game.w.rules.ai.build(game.w, game.s, [0, 1]);
    expect(game.s.works.filter(Boolean)).toEqual([]);
  });

  test('a country that has lost everything it earns with only pays its wages', () => {
    const game = play({ links: 'me-cap cap-far', factions: { me: 'me', lord: 'cap' }, money: { lord: 4000 }, wars: ['me-lord'] });
    game.s.occupier[game.p('cap')] = 1;
    game.corps('me', 'cap', 1000);
    game.corps('lord', 'far', 4000);
    // Nobody signs a peace and nobody starves.
    game.w.rules = { ...game.w.rules, ai: { ...game.w.rules.ai, diplomacy: () => [] }, supply: { strain: () => null } };
    const wages = wagesOf(game.w, game.s)[1]!;
    expect(wages).toBeGreaterThan(0);
    expect(runTurn(game.w, game.s).state.factions[1]?.money).toBe(4000 - wages);
  });
});

describe('the price of thinking', () => {
  /** Counts how often a list of the game is read while `run` works. */
  const reads = (game: TestGame, field: 'corps' | 'owner', run: () => void): number => {
    const list = game.s[field];
    let count = 0;
    Object.defineProperty(game.s, field, { configurable: true, enumerable: true, get: () => { count++; return list; } });
    run();
    Object.defineProperty(game.s, field, { configurable: true, enumerable: true, writable: true, value: list });
    return count;
  };

  test('planning buildings goes through the map no more often for a large country', () => {
    const counts = [3, 30].map((size) => {
      const land = Array.from({ length: size }, (_, i) => `p${i}`);
      const game = play({ links: `me-p0 ${land.slice(1).map((id, i) => `p${i}-${id}`).join(' ')}`, factions: { me: 'me', lord: land.join(' ') } });
      const purse = purses(game.w, game.s)[1]!;
      let found = 0;
      const count = reads(game, 'corps', () => { found = buildingPlans(game.w, game.s, 1, purse).length; });
      expect(found).toBe(size);
      return count;
    });
    expect(counts[1]).toBe(counts[0]);
  });

  test('looking for the most men there is money for does not go through all corps', () => {
    const game = play({ links: 'me-b', factions: { me: 'me', lord: 'b' }, people: { b: 40_000 }, money: { lord: 3000 } });
    const purse = purses(game.w, game.s)[1]!;
    expect(reads(game, 'corps', () => expect(affordable(game.w, game.s, purse, game.p('b'), 'infantry', 0.5)).toBeGreaterThan(0))).toBe(0);
  });
});

describe('making room for a new corps', () => {
  /** A lord with as many corps as it may have, and money and people for another one. */
  const full = (more: Partial<Setup> = {}) => {
    const game = play({ links: 'me-x x-cap cap-b b-c', factions: { me: 'me', other: 'x', lord: 'cap b c' }, people: { cap: 100_000, b: 100_000, c: 100_000 }, ...more });
    const guard = game.corps('lord', 'cap', 1500);
    const others = [game.corps('lord', 'b', 3000), game.corps('lord', 'c', 2000), game.corps('lord', 'b', 9000)] as const;
    return { ...game, guard, others };
  };
  const ordersOf = (game: TestGame) => { game.w.rules.ai.orders(game.w, game.s); return game.s.corps.map(({ order }) => order); };

  test('the two smallest come together and merge, and a new one is raised', () => {
    const game = full();
    const [one, two] = game.others;
    const orders = ordersOf(game);
    expect([orders[1], orders[2]]).toEqual([{ type: 'defend' }, { type: 'move', to: game.p('b') }]);
    two.at = one.at;
    expect(ordersOf(game)[2]).toEqual({ type: 'merge', into: one.id });
    const { state } = runTurn(game.w, game.s);
    expect(state.corps.find(({ id }) => id === one.id)?.units[0]?.men).toBe(5000);
    const mine = state.corps.filter(({ faction }) => faction === game.f('lord')).map(({ id }) => id);
    expect(mine).toHaveLength(4);
    expect(mine.at(-1)).toBeGreaterThan(game.others[2].id);
  });

  test('not without money, not with an enemy next door, and not with engines or in a fight', () => {
    const calm = (game: TestGame) => ordersOf(game).every((order) => order?.type !== 'merge' && order?.type !== 'move');
    const poor = full({ money: { lord: 300 } });
    expect(calm(poor)).toBe(true);
    const few = full({ people: { cap: 100_000, b: 100_000, c: 100_000 } });
    few.s.people = few.s.people.map((people) => people / 2);
    expect(calm(few)).toBe(true);
    const threatened = full({ wars: ['other-lord'] });
    threatened.others[1].at = threatened.others[0].at = threatened.p('cap');
    threatened.s.corps.push({ ...threatened.guard, id: 99, faction: threatened.f('other'), at: threatened.p('x') });
    expect(ordersOf(threatened).slice(0, 4).some((order) => order?.type === 'merge')).toBe(false);
    const busy = full();
    busy.others[1].engines = 1;
    // The next smallest take part instead.
    expect(ordersOf(busy)[1]).toEqual({ type: 'merge', into: busy.others[2].id });
  });
});
