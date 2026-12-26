import { describe, expect, test } from 'vitest';
import { booksAt, booksOf, gainOf, taxWait } from '../../src/core/economy.ts';
import { booksAfterRaise } from '../../src/core/recruit.ts';
import { TAX_LEVELS, type TaxLevel } from '../../src/core/packs/types.ts';
import { totalOf } from '../../src/core/rules.ts';
import { applyCommand } from '../../src/core/commands.ts';
import { menOf, type GameState, type TurnEvent } from '../../src/core/state.ts';
import { runTurn } from '../../src/core/turn.ts';
import { testGame, type Setup, type TestGame } from '../helpers/world.ts';

const incomes = (game: TestGame, closed?: ReadonlySet<number>) => game.w.rules.economy.incomes(game.w, game.s, closed);
const wageOf = (game: TestGame, faction: string, at: string, unitClass = 'foot') => game.w.rules.economy.wage(game.w, game.s, game.corps(faction, at, 1000, { class: unitClass }));

describe('income', () => {
  test('taxes, buildings and friends', () => {
    const game = testGame({ links: 'a-b b-x', factions: { me: 'a b', x: 'x' }, buildings: { a: ['city', 'market'] } });
    expect(incomes(game)[0]).toEqual({ tax: 200, buildings: 50, ports: 0, trade: 0, tribute: 0 });
    game.s.opinions = { '0-1': 30 };
    expect(incomes(game)[0]!.trade).toBeCloseTo(12.5);
    expect(totalOf(incomes(game)[0]!)).toBe(263);
    game.s.occupier[game.p('b')] = 2;
    // x earns from its own land only.
    expect(incomes(game).map(({ tax }) => tax)).toEqual([100, 100]);
  });

  test('the level of the taxes of a country counts for its buildings and trade too, and for nobody else', () => {
    const game = testGame({ links: 'a-x', factions: { me: 'a', x: 'x' }, people: { a: 20_000, x: 20_000 }, buildings: { a: ['market'], x: ['market'] } });
    const at = (level: TaxLevel) => {
      game.s.factions[0]!.taxLevel = level;
      const { tax, buildings } = game.w.rules.economy.provinceIncome(game.w, game.s, 0);
      return [tax, buildings].map((n) => Math.round(n * 1000) / 1000);
    };
    expect(TAX_LEVELS.map(at)).toEqual([[140, 42], [200, 60], [260, 78], [320, 96]]);
    expect(game.w.rules.economy.provinceIncome(game.w, game.s, 1)).toEqual({ tax: 200, buildings: 60, ports: 0 });
    game.s.opinions = { '0-1': 30 };
    game.s.factions[0]!.taxLevel = 'high';
    expect(incomes(game).map(({ trade }) => Math.round(trade * 1000) / 1000)).toEqual([16.9, 13]);
  });

  test('only lords who are alive and at peace with us trade, up to 20%', () => {
    const friends = ['f1', 'f2', 'f3', 'f4', 'f5'];
    const game = testGame({
      links: `a-b ${friends.map((id) => `a-${id}`).join(' ')}`, factions: { me: 'a b', ...Object.fromEntries(friends.map((id) => [id, id])) }, chieftains: ['f5'],
    });
    const trade = () => incomes(game)[0]!.trade;
    const befriend = (count: number) => { game.s.opinions = Object.fromEntries(friends.slice(0, count).map((_, i) => [`0-${i + 1}`, 30])); };
    befriend(3);
    expect(trade()).toBeCloseTo(30);
    game.s.factions[1]!.alive = false;
    expect(trade()).toBeCloseTo(20);
    game.s.wars = [{ ...testGame({ links: 'q', factions: { q: 'q', r: '' }, wars: ['q-r'] }).s.wars[0]!, sides: [0, 2] }];
    expect(trade()).toBeCloseTo(10);
    game.s.opinions = { '0-5': 90 };
    expect(trade()).toBe(0);
    game.s.factions[5]!.kind = 'major';
    game.s.factions[1]!.alive = true;
    game.s.wars = [];
    befriend(5);
    expect(trade()).toBeCloseTo(40);
  });

  test('where every pair starts as friends, all of them trade', () => {
    const game = testGame({ links: 'a-b b-c', factions: { me: 'a', x: 'b', y: 'c' } });
    game.w.bundle.balance.relations.start = 40;
    expect(incomes(game).map(({ trade }) => trade)).toEqual([10, 10, 10]);
    game.s.opinions = { '0-2': 5 };
    expect(incomes(game).map(({ trade }) => trade)).toEqual([5, 10, 5]);
  });

  test('nothing comes from provinces that were attacked, nor to chieftains', () => {
    const game = testGame({ links: 'a-b b-c', factions: { me: 'a b', chief: 'c' }, chieftains: ['chief'] });
    expect(incomes(game, new Set([game.p('a')]))).toEqual([{ tax: 100, buildings: 0, ports: 0, trade: 0, tribute: 0 }, { tax: 0, buildings: 0, ports: 0, trade: 0, tribute: 0 }]);
  });
});

describe('tribute', () => {
  const realm = (more: Partial<Setup> = {}) => testGame({ links: 'a-b b-c c-d d-e', factions: { me: 'a b', vassal: 'c d', other: 'e' }, vassals: ['me-vassal'], money: { me: 0, vassal: 0 }, ...more });
  const tributes = (game: TestGame, closed?: ReadonlySet<number>) => incomes(game, closed).map(({ tribute }) => tribute);

  test('a vassal gives a fifth of what it earns to its lord', () => {
    const game = realm();
    expect(tributes(game)).toEqual([40, -40, 0]);
    expect(incomes(game).map(totalOf)).toEqual([240, 160, 100]);
    const { state } = runTurn(game.w, game.s);
    expect(state.factions.slice(0, 2).map(({ money }) => money)).toEqual([240, 160]);
    expect(booksOf(game.w, game.s, 0)).toMatchObject({ tribute: 40, change: 240 });
  });

  test('trade counts, provinces that were attacked do not', () => {
    const game = realm();
    expect(tributes(game, new Set([game.p('c')]))).toEqual([20, -20, 0]);
    expect(tributes(game, new Set([game.p('c'), game.p('d')]))).toEqual([0, 0, 0]);
    game.s.opinions = { '1-2': 30 };
    expect(tributes(game)).toEqual([42, -42, 0]);
  });

  test('two vassals pay one lord, and nobody pays without one', () => {
    const game = realm({ vassals: ['me-vassal', 'me-other'] });
    expect(tributes(game)).toEqual([60, -40, -20]);
    expect(tributes(realm({ vassals: [] }))).toEqual([0, 0, 0]);
  });
});

describe('ports', () => {
  const harbour = (more: Partial<Setup> = {}) => testGame({
    links: 'a-b b-x x-y', factions: { me: 'a b', foe: 'x', other: 'y' }, wars: ['me-foe'], seas: 'bay gulf', seaLinks: 'a-bay a-gulf bay-gulf', buildings: { a: ['port'] }, ...more,
  });
  const portsOf = (game: TestGame) => game.w.rules.economy.provinceIncome(game.w, game.s, game.p('a')).ports;

  test('a port earns the same at every level of the taxes', () => {
    const game = harbour();
    const at = (level: TaxLevel) => {
      game.s.factions[0]!.taxLevel = level;
      return portsOf(game);
    };
    expect(TAX_LEVELS.map(at)).toEqual([100, 100, 100, 100]);
    expect(incomes(game)[0]).toEqual({ tax: 320, buildings: 0, ports: 100, trade: 0, tribute: 0 });
    expect(totalOf(incomes(game)[0]!)).toBe(420);
  });

  test('nothing while the people riot or the province is attacked', () => {
    const game = harbour();
    expect(incomes(game, new Set([game.p('a')]))[0]!.ports).toBe(0);
    game.s.stability[game.p('a')] = 50;
    expect(portsOf(game)).toBe(0);
  });

  test('an enemy corps in any zone next to it closes it, a stranger does not', () => {
    const game = harbour();
    game.corps('other', 'gulf', 1000);
    expect(portsOf(game)).toBe(100);
    game.corps('foe', 'gulf', 1000);
    expect(portsOf(game)).toBe(0);
  });

  test('friends trade with ports too, and a new one brings its money', () => {
    const game = harbour({ people: { a: 0, b: 0 } });
    game.s.opinions = { '0-2': 30 };
    expect(incomes(game)[0]!.trade).toBeCloseTo(5);
    game.s.buildings[game.p('a')] = [];
    expect(gainOf(game.w, game.s, game.p('a'), 'port')).toEqual({ money: 100, people: 0 });
  });
});

describe('wages', () => {
  test('depend on the soldiers, and are lower at a camp', () => {
    const game = testGame({ links: 'a-b', factions: { me: 'a b' }, buildings: { b: ['barracks'] } });
    const wage = (at: string, unitClass: string) => wageOf(game, 'me', at, unitClass);
    expect([wage('a', 'levy'), wage('a', 'foot'), wage('a', 'horse'), wage('b', 'foot')]).toEqual([25, 35, 60, 26.25]);
  });

  test('a camp helps when we or an ally hold it, not when an enemy does', () => {
    const game = testGame({ links: 'a-b b-c', factions: { me: 'a', enemy: 'b', ally: 'c' }, buildings: { a: ['barracks'], b: ['barracks'], c: ['barracks'] }, wars: ['me-enemy'], alliances: ['me-ally'] });
    expect([wageOf(game, 'me', 'b'), wageOf(game, 'me', 'c')]).toEqual([35, 26.25]);
    game.s.occupier[game.p('a')] = game.f('enemy') + 1;
    expect(wageOf(game, 'me', 'a')).toBe(35);
  });

  test('chieftains pay none', () => {
    const game = testGame({ links: 'a-b', factions: { me: 'a', chief: 'b' }, chieftains: ['chief'] });
    expect(wageOf(game, 'chief', 'b')).toBe(0);
  });

  test('a share of the men leaves with the share of the wages that is missing', () => {
    const { w } = testGame({ links: 'a', factions: { me: 'a' } });
    expect([0, 0.5, 1].map((missing) => w.rules.economy.desertion(w, missing))).toEqual([0, 0.05, 0.1]);
  });
});

test('the price of a corps: its men, its engines, less at a camp, rounded up', () => {
  const game = testGame({ links: 'a-b b-c', factions: { me: 'a b c' }, buildings: { b: ['barracks'], c: ['stable', 'forge'] } });
  const { raiseCost } = game.w.rules.economy;
  expect(raiseCost(game.w, game.s, game.p('a'), 'infantry', 1000)).toBe(150);
  expect(raiseCost(game.w, game.s, game.p('b'), 'infantry', 1000)).toBe(113);
  expect(raiseCost(game.w, game.s, game.p('c'), 'cavalry', 1000)).toBe(240);
  expect(raiseCost(game.w, game.s, game.p('c'), 'siege', 1000)).toBe(390);
  expect(raiseCost(game.w, game.s, game.p('b'), 'siege', 1000)).toBe(293);
  expect(raiseCost(game.w, game.s, game.p('a'), 'infantry', 1)).toBe(1);
  expect(raiseCost(game.w, game.s, game.p('a'), 'infantry', 0)).toBe(0);
});

test('new people come from the number of the first day, not from how many there are', () => {
  const game = testGame({ links: 'a-b b-c', factions: { me: 'a b c' }, buildings: { b: ['farm'], c: ['farm', 'city'] } });
  const growth = () => ['a', 'b', 'c'].map((id) => game.w.rules.economy.growth(game.w, game.s, game.p(id)));
  expect(growth()).toEqual([50, 100, 125]);
  game.s.people = [100, 90_000, 0];
  expect(growth()).toEqual([50, 100, 125]);
});

test('fewer people are born in the hills, and fewest in the mountains', () => {
  const game = testGame({ links: 'a-b b-c c-d', factions: { me: 'a b c d' }, terrain: { b: 'hills', c: 'mountain', d: 'mountain' }, buildings: { d: ['market', 'medic'] } });
  const { market, medic } = game.w.bundle.balance.construction;
  Object.assign(market!, { growth: 0.0015 });
  Object.assign(medic!, { growth: 0.001 });
  const growth = () => ['a', 'b', 'c', 'd'].map((id) => game.w.rules.economy.growth(game.w, game.s, game.p(id)));
  expect(growth()).toEqual([50, 40, 25, 50]);
  game.s.people = [100, 90_000, 0, 7];
  expect(growth()).toEqual([50, 40, 25, 50]);
});

describe('changing the taxes', () => {
  const country = () => {
    const game = testGame({ links: 'a-x', factions: { me: 'a', x: 'x' }, people: { a: 30_000 }, money: { me: 1500 } });
    game.corps('me', 'a', 2000);
    return game;
  };
  const setTax = (game: TestGame, level: TaxLevel) => {
    const { state, problem } = applyCommand(game.w, game.s, { type: 'setTax', level });
    expect(problem).toBeNull();
    return { ...game, s: state };
  };

  test('back and forth within a turn changes nothing', () => {
    const game = country();
    const there = setTax(game, 'extreme');
    expect(there.s.factions.map(({ taxLevel }) => taxLevel)).toEqual(['extreme', 'normal']);
    expect(runTurn(game.w, setTax(there, 'normal').s)).toEqual(runTurn(game.w, game.s));
  });

  test('a level is kept for five turns before the next one, but a change of the same turn can be taken back', () => {
    const game = country();
    const wait = (s: GameState, level: TaxLevel) => taxWait(game.w, s, 0, level);
    expect(TAX_LEVELS.map((level) => wait(game.s, level))).toEqual([0, 0, 0, 0]);
    let { s } = setTax(setTax(game, 'extreme'), 'high');
    expect(TAX_LEVELS.map((level) => wait(s, level))).toEqual([0, 0, 0, 0]);
    const waits: number[] = [];
    for (let turn = 0; turn < 5; turn++) {
      s = runTurn(game.w, s).state;
      waits.push(wait(s, 'normal'));
      const { problem, state } = applyCommand(game.w, s, { type: 'setTax', level: 'normal' });
      expect([problem, state.factions[0]!.taxLevel]).toEqual(turn < 4 ? ['taxKept', 'high'] : [null, 'normal']);
      expect(applyCommand(game.w, s, { type: 'setTax', level: 'high' }).problem).toBeNull();
    }
    expect(waits).toEqual([4, 3, 2, 1, 0]);
  });

  test('the books at another level are those the change brings, and looking changes nothing', () => {
    const game = country();
    const unchanged = structuredClone(game.s);
    for (const level of TAX_LEVELS) {
      const books = booksAt(game.w, game.s, 0, level);
      expect(game.s).toEqual(unchanged);
      const changed = setTax(game, level);
      expect(books).toEqual(booksOf(game.w, changed.s, 0));
      expect(runTurn(game.w, changed.s).state.factions[0]?.money).toBe(books.money + books.change);
    }
    expect(TAX_LEVELS.map((level) => booksAt(game.w, game.s, 0, level).change)).toEqual([140, 230, 320, 410]);
  });
});

describe('looking ahead before raising a corps', () => {
  const country = () => testGame({ links: 'a-x', factions: { me: 'a', x: 'x' }, people: { a: 30_000 }, money: { me: 1500 } });

  test('tells the wages and the money that would be left, exactly as the next turn brings them', () => {
    for (const men of [1000, 5000, 10_000]) {
      const game = country();
      const unchanged = structuredClone(game.s);
      const after = booksAfterRaise(game.w, game.s, game.p('a'), 'infantry', men)!;
      expect(game.s).toEqual(unchanged);
      const { state } = applyCommand(game.w, game.s, { type: 'raise', province: game.p('a'), kind: 'infantry', men });
      expect(after).toEqual(booksOf(game.w, state, 0));
      const next = runTurn(game.w, state);
      expect(next.events.some(({ type }) => type === 'deserted')).toBe(after.isShort);
      expect(next.state.factions[0]!.money).toBe(Math.max(0, after.money + after.change));
    }
  });

  test('says nothing about a corps that cannot be raised', () => {
    const game = country();
    expect(booksAfterRaise(game.w, game.s, game.p('a'), 'infantry', 1_000_000)).toBeNull();
    game.s.occupier[game.p('a')] = 2;
    expect(booksAfterRaise(game.w, game.s, game.p('a'), 'infantry', 1000)).toBeNull();
  });
});

describe('a turn', () => {
  const turn = (game: TestGame) => runTurn(game.w, game.s);
  const deserted = (events: TurnEvent[]) => events.filter((event) => event.type === 'deserted');
  /** One province that earns 100, and as much money as given. */
  const small = (money: number, more: Partial<Setup> = {}) => testGame({ links: 'a-b', factions: { me: 'a', x: 'b' }, money: { me: money, x: 0 }, ...more });

  test('brings income and pays the wages', () => {
    const game = small(0);
    game.corps('me', 'a', 1000);
    const { state, events } = turn(game);
    // The other country has no army: its money only grows.
    expect(state.factions.map(({ money }) => money)).toEqual([65, 100]);
    expect(deserted(events)).toEqual([]);
  });

  test('men who are not paid leave for good', () => {
    const game = small(0);
    game.corps('me', 'a', 10_000, { full: 12_000, lost: 2000 });
    const { state, events } = turn(game);
    // 250 of 350 is missing: 10,000 x 10% x 250/350.
    expect(state.corps[0]).toMatchObject({ units: [{ men: 9286 }], full: 11_286, lost: 2000 });
    expect(deserted(events)).toEqual([{ type: 'deserted', faction: 0, men: 714 }]);
    expect(state.factions[0]?.money).toBe(0);
  });

  test('money in the treasury pays what the income does not', () => {
    const game = small(250);
    game.corps('me', 'a', 10_000);
    const { state, events } = turn(game);
    expect([state.factions[0]?.money, menOf(state.corps[0]!), deserted(events)]).toEqual([0, 10_000, []]);

    const homeless = small(1000, { wars: ['me-x'] });
    homeless.corps('me', 'a', 1000);
    homeless.s.occupier[0] = 2;
    homeless.w.rules = { ...homeless.w.rules, supply: { strain: () => null } };
    expect(turn(homeless).state.factions[0]?.money).toBe(965);
  });

  test('every unpaid corps loses at least one man, and the last one takes the corps with him', () => {
    const game = small(0);
    game.s.occupier[0] = 2;
    game.s.wars = testGame({ links: 'a-b', factions: { me: 'a', x: 'b' }, wars: ['me-x'] }).s.wars;
    game.corps('me', 'a', 1);
    game.corps('me', 'a', 1000);
    game.w.rules = { ...game.w.rules, supply: { strain: () => null } };
    const { state, events } = turn(game);
    expect(state.corps.map(menOf)).toEqual([900]);
    expect(deserted(events)).toEqual([{ type: 'deserted', faction: 0, men: 101 }]);
    expect(events.filter((event) => event.type === 'destroyed')).toHaveLength(1);
  });

  test('chieftains keep no money and lose nobody', () => {
    const game = testGame({ links: 'a-b', factions: { me: 'a', chief: 'b' }, chieftains: ['chief'] });
    game.corps('chief', 'b', 20_000);
    const { state, events } = turn(game);
    expect([state.factions[1]?.money, menOf(state.corps[0]!), deserted(events)]).toEqual([0, 20_000, []]);
  });

  test('people grow without end, and the most there have ever been is remembered', () => {
    let { w, s } = testGame({ links: 'a-b', factions: { me: 'a', x: 'b' } });
    for (let i = 0; i < 100; i++) s = runTurn(w, s).state;
    expect([s.people, s.peak]).toEqual([[15_000, 15_000], [15_000, 15_000]]);
    s.people[0] = 1000;
    s = runTurn(w, s).state;
    expect([s.people[0], s.peak[0]]).toEqual([1050, 15_000]);
  });

  test('neither people nor taxes come from land that is occupied or was attacked', () => {
    const game = testGame({ links: 'a-b b-c c-x', factions: { me: 'a b c', x: 'x' }, wars: ['me-x'], money: { me: 0, x: 0 } });
    game.s.occupier[game.p('b')] = 2;
    game.corps('x', 'x', 1000, { order: { type: 'attack', to: game.p('c') } });
    game.corps('me', 'c', 5000);
    const { state, events } = turn(game);
    expect(events.some((event) => event.type === 'assault' && !event.won)).toBe(true);
    expect(state.people).toEqual([10_050, 10_000, 10_000, 10_050]);
    // Only a pays taxes: 100, less the wages of 5,000 men.
    expect(state.factions[0]?.money).toBe(0);
    expect(deserted(events)).toHaveLength(1);
  });

  test('the computer does not hoard: what it may save is a limit for new money, not for what it has', () => {
    const game = small(800);
    game.s.factions[1]!.money = 800;
    game.w.rules = { ...game.w.rules, ai: { ...game.w.rules.ai, savings: () => 500 } };
    expect(turn(game).state.factions.map(({ money }) => money)).toEqual([900, 800]);
    game.s.factions[1]!.money = 450;
    expect(turn(game).state.factions[1]?.money).toBe(500);
    game.corps('x', 'b', 10_000);
    game.s.factions[1]!.money = 800;
    expect(turn(game).state.factions[1]?.money).toBe(550);
  });

  test('the shipped computer saves ten turns of income', () => {
    const { w, s } = small(0, { thinking: true });
    expect(w.rules.ai.savings(w, s, 1, 150)).toBe(1500);
  });
});
