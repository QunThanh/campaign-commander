import { describe, expect, test } from 'vitest';
import { applyCommand, buildableAt, buildProblem, construct, type Command } from '../../src/core/commands.ts';
import { declareWar } from '../../src/core/peace.ts';
import { homecoming, menOf } from '../../src/core/state.ts';
import { runTurn } from '../../src/core/turn.ts';
import { testGame, type TestGame } from '../helpers/world.ts';

const problemOf = ({ w, s }: TestGame, command: Command) => {
  const before = structuredClone(s);
  const { state, events, problem } = applyCommand(w, s, command);
  expect(s).toEqual(before);
  if (problem !== null) expect([state, events]).toEqual([before, []]);
  return problem;
};
const done = ({ w, s }: TestGame, command: Command) => {
  const before = structuredClone(s);
  const result = applyCommand(w, s, command);
  expect(result.problem).toBeNull();
  expect(s).toEqual(before);
  return result;
};

const board = () => testGame({
  links: 'home-second home-enemy home-lord home-wild lord-sea home-friend', factions: { me: 'home second', enemy: 'enemy', lord: 'lord sea', ally: 'friend' },
  wars: ['me-enemy'], alliances: ['me-ally'],
});

describe('orders', () => {
  test('attack enemies and unowned land; others need a war first', () => {
    const game = board();
    const { p, corps } = game;
    const { id } = corps('me', 'home', 1000);
    const order = (type: 'attack' | 'move', to: string) => problemOf(game, { type: 'order', corps: id, order: { type, to: p(to) } });
    expect([order('attack', 'enemy'), order('attack', 'wild'), order('attack', 'lord'), order('attack', 'friend'), order('attack', 'second')]).toEqual([null, null, 'needsWar', 'friendly', 'friendly']);
    expect([order('move', 'second'), order('move', 'friend'), order('move', 'enemy'), order('move', 'home')]).toEqual([null, null, 'notFriendly', 'badTarget']);
    expect(problemOf(game, { type: 'order', corps: id, order: { type: 'attack', to: 99 } })).toBe('badTarget');
    expect(problemOf(game, { type: 'order', corps: id, order: { type: 'move', to: 0.5 } })).toBe('badTarget');
  });

  test('a target without a way to it is refused', () => {
    const game = testGame({ links: 'home-lord lord-far x', factions: { me: 'home x', lord: 'lord', enemy: 'far' }, wars: ['me-enemy'] });
    const { id } = game.corps('me', 'home', 1000);
    expect(problemOf(game, { type: 'order', corps: id, order: { type: 'attack', to: game.p('far') } })).toBe('noRoute');
    expect(problemOf(game, { type: 'order', corps: id, order: { type: 'move', to: game.p('x') } })).toBe('noRoute');
  });

  test('corps in a siege, of others, or unknown take no orders', () => {
    const game = board();
    const { p, corps } = game;
    const busy = corps('me', 'home', 1000, { engaged: true, order: { type: 'attack', to: p('enemy') } });
    const theirs = corps('enemy', 'enemy', 1000);
    const orders: ((id: number) => Command)[] = [(id) => ({ type: 'order', corps: id, order: { type: 'defend' } }), (id) => ({ type: 'clearOrder', corps: id }), (id) => ({ type: 'split', corps: id })];
    for (const make of orders) expect([problemOf(game, make(busy.id)), problemOf(game, make(theirs.id)), problemOf(game, make(77))]).toEqual(['engaged', 'noCorps', 'noCorps']);
  });

  test('merging needs a partner in the same province, which then defends', () => {
    const game = board();
    const { corps } = game;
    const [one, two, away] = [corps('me', 'home', 1000), corps('me', 'home', 1000), corps('me', 'second', 1000)];
    const merge = (from: number, into: number): Command => ({ type: 'order', corps: from, order: { type: 'merge', into } });
    expect([problemOf(game, merge(one.id, away.id)), problemOf(game, merge(one.id, one.id)), problemOf(game, merge(one.id, 77))]).toEqual(['badTarget', 'badTarget', 'badTarget']);
    game.s = done(game, merge(one.id, two.id)).state;
    expect(game.s.corps.map((c) => c.order)).toEqual([{ type: 'merge', into: two.id }, { type: 'defend' }, null]);
    expect(problemOf(game, merge(two.id, one.id))).toBe('badTarget');
    // Sending the partner away calls the merge off.
    game.s = done(game, { type: 'order', corps: two.id, order: { type: 'move', to: game.p('second') } }).state;
    expect(game.s.corps[0]?.order).toBeNull();
    game.s = done(game, { type: 'clearOrder', corps: two.id }).state;
    expect(game.s.corps[1]?.order).toBeNull();
  });
});

describe('corps', () => {
  test('splitting halves every unit and loses nobody', () => {
    const game = board();
    const c = game.corps('me', 'home', 0, { units: [{ class: 'foot', lag: 0, men: 801 }, { class: 'horse', lag: 1, men: 400 }], cutOffTurns: 2, resting: true, order: { type: 'defend' } });
    const { state } = done(game, { type: 'split', corps: c.id });
    const [old, half] = state.corps;
    expect([menOf(old!), menOf(half!)]).toEqual([601, 600]);
    expect(half).toMatchObject({ faction: 0, number: 2, at: c.at, order: null, resting: true, cutOffTurns: 2 });
    expect(old?.order).toBeNull();
    expect(half!.units.map((u) => [u.class, u.lag])).toEqual([['foot', 0], ['horse', 1]]);
  });

  test('the halves of a split corps are equal however it is mixed', () => {
    const game = board();
    const c = game.corps('me', 'home', 0, { units: [{ class: 'foot', lag: 0, men: 301 }, { class: 'horse', lag: 0, men: 299 }] });
    expect(done(game, { type: 'split', corps: c.id }).state.corps.map(menOf)).toEqual([300, 300]);
  });
});

describe('diplomacy', () => {
  test('declaring war', () => {
    const game = board();
    const { f, s } = game;
    expect(problemOf(game, { type: 'declareWar', on: f('ally') })).toBe('alreadyAllied');
    const { state, events } = done(game, { type: 'declareWar', on: f('lord') });
    expect([state.wars.length, state.alliances.length]).toEqual([2, 1]);
    expect(events).toEqual([{ type: 'warDeclared', by: 0, on: f('lord'), just: false }]);
    s.truces.push({ sides: [f('lord'), 0], until: 9 });
    expect([f('enemy'), f('lord'), 0, 42].map((on) => problemOf(game, { type: 'declareWar', on }))).toEqual(['atWar', 'truce', 'badTarget', 'badTarget']);
  });

  test('two allies at most; an alliance can be ended', () => {
    const game = testGame({ links: 'me-a a-b b-c', factions: { me: 'me', a: 'a', b: 'b', c: 'c' }, alliances: ['me-a', 'b-me'] });
    expect([1, 3].map((to) => problemOf(game, { type: 'offerAlliance', to }))).toEqual(['alreadyAllied', 'maxAllies']);
    expect(done(game, { type: 'endAlliance', with: 2 }).state.alliances.map(({ sides }) => sides)).toEqual([[0, 1]]);
    expect(problemOf(game, { type: 'endAlliance', with: 3 })).toBe('notAllied');
  });

  test('ceasefires: asking, and answering an offer', () => {
    const game = board();
    const { f, s } = game;
    expect(problemOf(game, { type: 'proposeCeasefire', to: f('lord') })).toBe('notAtWar');
    expect(problemOf(game, { type: 'answerCeasefire', from: f('enemy'), accept: true })).toBe('noOffer');
    expect(done(game, { type: 'proposeCeasefire', to: f('enemy') }).events).toHaveLength(1);
    s.refusals.push({ sides: [0, f('enemy')], until: 3 });
    expect(problemOf(game, { type: 'proposeCeasefire', to: f('enemy') })).toBe('tooSoon');
    s.ceasefireOffers = [f('enemy')];
    expect(done(game, { type: 'answerCeasefire', from: f('enemy'), accept: true }).state).toMatchObject({ wars: [], ceasefireOffers: [] });
    expect(done(game, { type: 'answerCeasefire', from: f('enemy'), accept: false }).state).toMatchObject({ wars: [{}], ceasefireOffers: [] });
  });

  test('demanding peace uses the rules of peace and can win the game', () => {
    const game = testGame({ links: 'a-b', factions: { me: 'a', enemy: 'b' } });
    const { w, s, p, f } = game;
    const demand: Command = { type: 'demandPeace', from: f('enemy'), demand: { provinces: [p('b')], men: 0, money: 0 } };
    expect(problemOf(game, demand)).toBe('notAtWar');
    declareWar(w, s, 0, 1);
    expect(problemOf(game, demand)).toBe('progress');
    s.occupier[p('b')] = 1;
    const { state, events } = done(game, demand);
    expect(events.map((e) => e.type)).toEqual(['peace', 'eliminated', 'gameOver']);
    expect([state.outcome, state.owner]).toEqual(['won', [1, 1]]);
    game.s = state;
    expect(problemOf(game, demand)).toBe('gameOver');
  });
});

describe('building', () => {
  test('one tower a turn, on own land, only what may be built', () => {
    const game = board();
    const { p } = game;
    const build = (id: string, building = 'tower'): Command => ({ type: 'build', province: p(id), building });
    expect([problemOf(game, build('enemy')), problemOf(game, build('home', 'wall'))]).toEqual(['notYours', 'notBuildable']);
    game.s = done(game, build('home')).state;
    expect(game.s.buildings[p('home')]).toEqual(['tower']);
    expect(problemOf(game, build('second'))).toBe('oncePerTurn');
    game.s.turn++;
    expect(problemOf(game, build('home'))).toBe('alreadyBuilt');
    expect(problemOf(game, build('second'))).toBeNull();
  });

  test('occupied land takes its own list of buildings, and its walls can be repaired', () => {
    const game = testGame({ links: 'home-taken taken-lost taken-bare', factions: { me: 'home lost', enemy: 'taken bare' }, buildings: { taken: ['wall'] }, wars: ['me-enemy'] });
    const { p, f, s, w } = game;
    s.occupier[p('taken')] = f('me') + 1;
    s.occupier[p('lost')] = f('enemy') + 1;
    w.bundle.balance.buildable = ['tower', 'moat', 'barracks'];
    w.bundle.balance.buildableOccupied = ['tower', 'moat'];
    const build = (id: string, building: string): Command => ({ type: 'build', province: p(id), building });
    expect(['home', 'taken', 'lost', 'bare'].map((id) => buildableAt(w, s, 0, p(id)))).toEqual([['tower', 'moat', 'barracks'], ['tower', 'moat'], [], []]);
    expect(problemOf(game, build('taken', 'barracks'))).toBe('notBuildable');
    expect([problemOf(game, build('lost', 'moat')), problemOf(game, build('bare', 'moat'))]).toEqual(['notYours', 'notYours']);
    const built = done(game, build('taken', 'moat')).state;
    expect(built.buildings[p('taken')]).toEqual(['wall', 'moat']);
    expect(problemOf({ ...game, s: built }, build('home', 'moat'))).toBe('oncePerTurn');

    const toggle = (id: string): Command => ({ type: 'toggleRepair', province: p(id) });
    s.wall[p('taken')] = 40;
    game.s = done(game, toggle('taken')).state;
    expect(runTurn(w, game.s).state.wall[p('taken')]).toBe(65);
    expect([problemOf(game, toggle('lost')), problemOf(game, toggle('bare'))]).toEqual(['notYours', 'notYours']);
  });

  /** Everything can be built; the country has as much money as given. */
  const site = (money: number) => {
    const game = testGame({ links: 'a-b b-x x-y', factions: { me: 'a b', other: 'x y' }, buildings: { a: ['city'] }, money: { me: money, other: money }, wars: ['me-other'] });
    game.w.bundle.balance.buildable = Object.keys(game.w.bundle.balance.construction);
    return game;
  };

  test('a building costs money, and some need another one first', () => {
    const build = (game: TestGame, id: string, building: string): Command => ({ type: 'build', province: game.p(id), building });
    const poor = site(999);
    expect([problemOf(poor, build(poor, 'b', 'wall')), problemOf(poor, build(poor, 'a', 'wall'))]).toEqual(['needsBuilding', 'noMoney']);
    const game = site(1000);
    const { state } = done(game, build(game, 'a', 'wall'));
    expect([state.factions[0]?.money, state.factions[1]?.money, state.wall[0], state.buildings[0]]).toEqual([0, 1000, 25, ['city', 'wall']]);
  });

  test('occupied land costs the full price', () => {
    const game = site(1000);
    game.s.occupier[game.p('x')] = 1;
    expect(done(game, { type: 'build', province: game.p('x'), building: 'tower' }).state.factions[0]?.money).toBe(700);
  });

  test('every country builds one thing a turn', () => {
    const { w, s, p } = site(5000);
    expect(construct(w, s, 1, p('x'), 'market')).toBeNull();
    expect(construct(w, s, 0, p('a'), 'market')).toBeNull();
    expect([buildProblem(w, s, 0, p('b'), 'market'), buildProblem(w, s, 1, p('y'), 'market')]).toEqual(['oncePerTurn', 'oncePerTurn']);
    expect(s.factions.map(({ money }) => money)).toEqual([3800, 3800]);
    s.turn++;
    expect(buildProblem(w, s, 0, p('b'), 'market')).toBeNull();
    expect(buildProblem(w, s, 0, p('y'), 'market')).toBe('notYours');
  });

  test('repairing a damaged wall can be switched on and off', () => {
    const game = testGame({ links: 'a-b b-c', factions: { me: 'a b', other: 'c' }, buildings: { a: ['wall'], c: ['wall'] } });
    const { p, s } = game;
    const toggle = (id: string): Command => ({ type: 'toggleRepair', province: p(id) });
    expect([problemOf(game, toggle('a')), problemOf(game, toggle('b')), problemOf(game, toggle('c'))]).toEqual(['notDamaged', 'notDamaged', 'notYours']);
    s.wall[p('a')] = 40;
    game.s = done(game, toggle('a')).state;
    expect(game.s.repairing[p('a')]).toBe(true);
    expect(done(game, toggle('a')).state.repairing[p('a')]).toBe(false);
  });
});

test('a corps can be split down to single men, as long as the country can have another corps', () => {
  const game = testGame({ links: 'a-b', factions: { me: 'a', other: 'b' } });
  const mine = game.corps('me', 'a', 2);
  const split = () => applyCommand(game.w, game.s, { type: 'split', corps: mine.id });
  game.s = split().state;
  expect(game.s.corps.map((one) => one.units)).toEqual([[{ class: 'foot', lag: 0, men: 1 }], [{ class: 'foot', lag: 0, men: 1 }]]);
  expect(split()).toEqual({ state: game.s, events: [], problem: 'tooFew' });
  const full = testGame({ links: 'a-b', factions: { me: 'a', other: 'b' } });
  for (let i = 0; i < 3; i++) full.corps('me', 'a', 1000);
  expect(applyCommand(full.w, full.s, { type: 'split', corps: 1 })).toEqual({ state: full.s, events: [], problem: 'tooManyCorps' });
});

describe('disbanding', () => {
  test('men go back to where they were called up', () => {
    const game = testGame({ links: 'a-b b-c', factions: { me: 'a b c' } });
    const corps = game.corps('me', 'c', 3000, { full: 6000, lost: 3000, homes: { 0: 4000, 1: 2000 } });
    const { state, problem } = applyCommand(game.w, game.s, { type: 'disband', corps: corps.id });
    expect([problem, state.corps, state.people]).toEqual([null, [], [12_000, 11_000, 10_000]]);
    expect(state.peak).toEqual([12_000, 11_000, 10_000]);
  });

  test('whole men only, the first province first when the parts are equal', () => {
    const { corps } = testGame({ links: 'a-b b-c', factions: { me: 'a b c' } });
    const home = (men: number, homes: Record<number, number>) => [...homecoming(corps('me', 'a', men, { homes }))];
    expect(home(100, { 0: 5, 1: 5, 2: 5 })).toEqual([[0, 34], [1, 33], [2, 33]]);
    expect(home(1, { 1: 1, 2: 3 })).toEqual([[2, 1]]);
    expect(home(7, { 2: 0.3 })).toEqual([[2, 7]]);
  });

  test('works anywhere, whoever holds their home now, but not in a fight', () => {
    const game = board();
    const { p, corps } = game;
    game.s.occupier[p('second')] = 2;
    const abroad = corps('me', 'enemy', 500, { homes: { [p('lord')]: 500 } });
    const occupied = corps('me', 'second', 500, { homes: { [p('enemy')]: 500 } });
    const fighting = corps('me', 'home', 500, { order: { type: 'attack', to: p('enemy') }, engaged: true });
    const foreign = corps('enemy', 'enemy', 500);
    expect(done(game, { type: 'disband', corps: abroad.id }).state.people[p('lord')]).toBe(10_500);
    expect(done(game, { type: 'disband', corps: occupied.id }).state.people[p('enemy')]).toBe(10_500);
    expect([fighting, foreign].map(({ id }) => problemOf(game, { type: 'disband', corps: id }))).toEqual(['engaged', 'noCorps']);
  });

  test('lets go of the corps that were about to join it', () => {
    const game = board();
    const target = game.corps('me', 'home', 500);
    const waiting = game.corps('me', 'home', 500, { order: { type: 'merge', into: target.id } });
    const { state } = done(game, { type: 'disband', corps: target.id });
    expect(state.corps).toMatchObject([{ id: waiting.id, order: null }]);
  });
});

describe('where men come from', () => {
  const homesOf = (game: TestGame) => game.s.corps.map((one) => Object.fromEntries(homecoming(one)));

  test('a new corps comes from its province, and both halves of a split one from the same', () => {
    const game = testGame({ links: 'a-b b-c', factions: { me: 'a b', other: 'c' } });
    game.s = done(game, { type: 'raise', province: 1, kind: 'infantry', men: 1001 }).state;
    expect(homesOf(game)).toEqual([{ 1: 1001 }]);
    game.s.corps[0]!.homes = { 0: 1, 1: 3 };
    game.s = done(game, { type: 'split', corps: game.s.corps[0]!.id }).state;
    expect(homesOf(game)).toEqual([{ 0: 125, 1: 376 }, { 0: 125, 1: 375 }]);
  });

  test('a merged corps comes from both places, by the men each has now', () => {
    const game = testGame({ links: 'a-b b-c', factions: { me: 'a b', other: 'c' } });
    const target = game.corps('me', 'a', 3000, { full: 9000, lost: 6000, homes: { 1: 9000 } });
    game.corps('me', 'a', 1000, { homes: { 0: 1000 }, order: { type: 'merge', into: target.id } });
    game.s = runTurn(game.w, game.s).state;
    expect(homesOf(game)).toEqual([{ 0: 1000, 1: 3000 }]);
  });

  test('men who change sides keep their home', () => {
    const game = testGame({ links: 'a-b b-c', factions: { me: 'a', chief: 'b c' }, chieftains: ['chief'], wars: ['me-chief'] });
    game.w.bundle.balance.combat.luck = 0;
    game.corps('me', 'a', 9000, { order: { type: 'attack', to: game.p('b') } });
    game.corps('chief', 'c', 200);
    game.corps('chief', 'c', 2000);
    game.s = runTurn(game.w, game.s).state;
    // The few joined the corps that attacked, the many stayed together.
    expect(homesOf(game)[0]).toMatchObject({ [game.p('c')]: 200 });
    expect(game.s.corps[1]).toMatchObject({ faction: 0, homes: { [game.p('c')]: 2000 } });
  });
});
