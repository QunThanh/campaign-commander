import { beforeEach, describe, expect, test } from 'vitest';
import { hostile, lordOf, principalOf, recordKilled, truceBetween, warBetween } from '../../src/core/diplomacy.ts';
import { connectedOf, declareWar, demandProblem, eliminate, priceOf, settle, signPeace } from '../../src/core/peace.ts';
import { proposeCeasefire } from '../../src/core/settlement.ts';
import { breakAlliance, opinionOf } from '../../src/core/relations.ts';
import { swear } from '../../src/core/vassals.ts';
import { menOf, type War, type Demand } from '../../src/core/state.ts';
import { runTurn } from '../../src/core/turn.ts';
import { testGame, type Setup, type TestGame } from '../helpers/world.ts';

/** The country of the example in HUONG_DI.md: a capital with 4 buildings, nine provinces with 3, 41,000 men. */
const LAND = ['cap', 'p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7', 'p8', 'p9'];
const THREE = ['farm', 'moat', 'stable'];
function example(): TestGame & { war: War; take: (...ids: string[]) => void; score: () => { progress: number; points: number } } {
  const game = testGame({
    links: LAND.map((id) => `home-${id}`).join(' '), factions: { me: 'home', enemy: LAND.join(' ') },
    buildings: { ...Object.fromEntries(LAND.map((id) => [id, THREE])), cap: [...THREE, 'medic'] },
  });
  const { w, s, p, corps } = game;
  corps('me', 'home', 30_000);
  corps('enemy', 'cap', 21_000);
  corps('enemy', 'p1', 20_000);
  declareWar(w, s, 0, 1);
  const war = s.wars[0]!;
  return {
    ...game, war,
    take: (...ids) => { for (const id of ids) s.occupier[p(id)] = 1; },
    score: () => { const { progress, points } = w.rules.peace.score(w, s, war, 0); return { progress: Number(progress.toFixed(6)), points: Number(points.toFixed(6)) }; },
  };
}

describe('the example of HUONG_DI.md', () => {
  test('progress and points step by step', () => {
    const { war, take, score } = example();
    expect([war.stakes[1].landPoints, war.stakes[1].men]).toEqual([59, 41_000]);
    expect(score()).toEqual({ progress: 0, points: 0 });
    take('p1', 'p2');
    expect(score()).toEqual({ progress: 0.1, points: 10 });
    take('cap');
    expect(score()).toEqual({ progress: 0.6, points: 24 });
    take('p3', 'p4', 'p5', 'p6');
    expect(score()).toEqual({ progress: 0.8, points: 44 });
    war.stakes[1].killed = 5000;
    expect(score()).toEqual({ progress: 0.85, points: 49 });
  });

  test('49 points buy the capital and six provinces, not seven', () => {
    const { w, s, p, war, take } = example();
    take('cap', 'p1', 'p2', 'p3', 'p4', 'p5', 'p6');
    war.stakes[1].killed = 5000;
    const demand = (count: number): Demand => ({ provinces: LAND.slice(0, count + 1).map(p), men: 0, money: 0 });
    expect(priceOf(w, s, war, 0, demand(6))).toBeCloseTo(44 * Math.sqrt(59 / 50), 9);
    expect(demandProblem(w, s, war, 0, demand(6))).toBeNull();
    expect(demandProblem(w, s, war, 0, demand(7))).toBe('points');
  });

  test('past 100% nothing more is earned', () => {
    const { war, take, score } = example();
    take('cap', 'p1', 'p2', 'p3', 'p4', 'p5', 'p6');
    war.stakes[1].killed = 20_000;
    expect(score()).toEqual({ progress: 1, points: 64 });
    war.stakes[1].killed = 41_000;
    take('p7', 'p8', 'p9');
    expect(score()).toEqual({ progress: 1, points: 64 });
  });

  test('men killed count up to what the country had when the war began', () => {
    const { war, score } = example();
    war.stakes[1].killed = 90_000;
    expect(score()).toEqual({ progress: 0.41, points: 41 });
  });

  test('building and recruiting later do not move the goal', () => {
    const { s, p, corps, take, score } = example();
    take('p1', 'p2');
    corps('enemy', 'p5', 50_000);
    s.buildings[p('p1')] = [...THREE, 'tower'];
    expect(score()).toEqual({ progress: 0.1, points: 10 });
  });

  test('land that is taken back no longer counts, and both sides have their own score', () => {
    const { w, s, p, f, war, take, score } = example();
    take('p1', 'p2');
    s.occupier[p('p1')] = 0;
    expect(score()).toEqual({ progress: 0.05, points: 5 });
    s.occupier[p('home')] = f('enemy') + 1;
    expect(w.rules.peace.score(w, s, war, f('enemy'))).toEqual({ progress: 1, points: 10 });
    expect(score()).toEqual({ progress: 0.05, points: 5 });
  });
});

test('holding everything is 100%, whatever the army', () => {
  const { w, s, p, corps } = testGame({ links: 'a-b', factions: { me: 'a', enemy: 'b' } });
  corps('enemy', 'b', 60_000);
  declareWar(w, s, 0, 1);
  s.occupier[p('b')] = 1;
  expect(w.rules.peace.score(w, s, s.wars[0]!, 0)).toEqual({ progress: 1, points: 10 });
});

describe('declaring war', () => {
  test('is impossible on an ally, during a truce, twice, or on a dead country', () => {
    const { w, s } = testGame({ links: 'a-b b-c c-d', factions: { me: 'a', ally: 'b', calm: 'c', dead: 'd' }, alliances: ['me-ally'] });
    declareWar(w, s, 0, 1);
    expect([s.alliances.length, s.wars.length]).toEqual([1, 0]);
    s.alliances = [];
    declareWar(w, s, 0, 1);
    declareWar(w, s, 1, 0);
    expect(s.wars.length).toBe(1);
    s.truces.push({ sides: [0, 2], until: 5 });
    s.factions[3]!.alive = false;
    declareWar(w, s, 0, 2);
    declareWar(w, s, 0, 3);
    declareWar(w, s, 0, 0);
    expect(s.wars.length).toBe(1);
    s.turn = 5;
    declareWar(w, s, 0, 2);
    expect(s.wars.length).toBe(2);
  });

  test('ending an alliance hands back land held only because of it', () => {
    const { w, s, p } = testGame({ links: 'a-b b-c', factions: { me: 'a', ally: 'b', enemy: 'c' }, alliances: ['me-ally'], wars: ['me-enemy'] });
    s.occupier[p('b')] = 3;
    s.alliances = [];
    settle(w, s);
    expect(s.occupier[p('b')]).toBe(0);
  });
});

describe('demands', () => {
  const game = () => {
    const made = testGame({ links: 'home-a a-b b-c c-d x-y', factions: { me: 'home', enemy: 'c a b d y', other: 'x' } });
    made.corps('enemy', 'd', 4000);
    declareWar(made.w, made.s, 0, 1);
    return made;
  };

  test('each reason to refuse', () => {
    const { w, s, p, corps } = game();
    const war = s.wars[0]!;
    const problem = (provinces: string[], men = 0, money = 0) => demandProblem(w, s, war, 0, { provinces: provinces.map(p), men, money });
    expect(problem(['a'])).toBe('progress');
    for (const id of ['a', 'b', 'c', 'd']) s.occupier[p(id)] = 1;
    war.stakes[1].killed = 4000;
    expect(problem(['a'])).toBeNull();
    expect(problem(['b'])).toBe('notAdjacent');
    // A province next to another demanded one is fine, in any order.
    expect(problem(['b', 'a'])).toBeNull();
    expect(problem(['y'])).toBe('notAdjacent');
    expect([problem(['x']), problem(['home']), problem(['a', 'a'])]).toEqual(['notTheirs', 'notTheirs', 'notTheirs']);
    expect([problem([], 5000), problem([], -1), problem([], 0.5), problem([], 100), problem([], 1000)]).toEqual(['men', 'men', 'men', 'men', null]);
    s.factions[1]!.money = 900;
    expect([901, -1, 0.5, NaN].map((money) => problem([], 0, money))).toEqual(['money', 'badMoney', 'badMoney', 'badMoney']);
    expect([1, 900].map((money) => problem([], 0, money))).toEqual([null, null]);
    // Nobody can take money from a country in debt, but it can make peace.
    s.factions[1]!.money = -500;
    expect([0, 1].map((money) => problem([], 0, money))).toEqual([null, 'money']);
    s.factions[1]!.money = 1_000_000;
    expect(problem([], 0, 1_000_000)).toBe('points');
    corps('enemy', 'd', 40_000);
    expect(problem(['a'], 40_000)).toBe('points');
    s.occupier[p('b')] = 3;
    expect(problem(['a', 'b'])).toBe('notTheirs');
  });
});

test('300 money cost one point, on top of land and men', () => {
  const { w, s, p, corps } = testGame({ links: 'home-a a-b', factions: { me: 'home', enemy: 'a b' } });
  corps('enemy', 'b', 4000);
  declareWar(w, s, 0, 1);
  const price = (provinces: number[], men: number, money: number) => priceOf(w, s, s.wars[0]!, 0, { provinces, men, money });
  expect(price([], 0, 600)).toBe(2);
  expect(price([p('a')], 1000, 150)).toBe(price([p('a')], 0, 0) + 1.5);
});

describe('signing peace', () => {
  let game: TestGame;
  beforeEach(() => {
    game = testGame({
      links: 'home-a a-b b-cap cap-c ally-a third-b third-far', factions: { me: 'home', enemy: 'cap a b c', ally: 'ally', third: 'third far' },
      buildings: { c: ['farm'] }, alliances: ['me-ally'],
    });
    declareWar(game.w, game.s, 0, 1);
    for (const id of ['a', 'b', 'cap']) game.s.occupier[game.p(id)] = 1;
  });
  const sign = (provinces: string[], men = 0, money = 0) => signPeace(game.w, game.s, game.s.wars[0]!, 0, { provinces: provinces.map(game.p), men, money });

  test('demanded land changes owner, the rest goes back, and a truce begins', () => {
    const { w, s, p } = game;
    const events = sign(['a']);
    expect(['a', 'b', 'cap', 'c'].map((id) => [s.owner[p(id)], s.occupier[p(id)]])).toEqual([[1, 0], [2, 0], [2, 0], [2, 0]]);
    expect(s.wars).toEqual([]);
    expect(events).toEqual([{ type: 'peace', winner: 0, loser: 1, provinces: [p('a')], men: 0, money: 0 }]);
    declareWar(w, s, 1, 0);
    expect([s.wars, truceBetween(s, 0, 1)]).toEqual([[], true]);
    s.turn += 10;
    declareWar(w, s, 1, 0);
    expect(s.wars).toHaveLength(1);
  });

  test('corps of both sides and of allies left on foreign land go to their nearest province', () => {
    const { p, corps } = game;
    const [mine, friend, enemy, safe] = [corps('me', 'cap', 1000), corps('ally', 'b', 1000), corps('enemy', 'a', 1000), corps('enemy', 'c', 1000)];
    mine.order = { type: 'attack', to: p('c') };
    mine.engaged = true;
    sign(['a']);
    expect([mine.at, friend.at, enemy.at, safe.at].map((at) => game.w.bundle.map.provinces[at]?.id)).toEqual(['a', 'ally', 'b', 'c']);
    expect(mine).toMatchObject({ order: null, engaged: false });
  });

  test('corps of a third country on land that changed hands go home too, and stay in the game', () => {
    const { w, s, p, corps } = game;
    declareWar(w, s, 3, 1);
    const guest = corps('third', 'b', 1000);
    const fighting = corps('third', 'cap', 1000);
    sign(['a', 'b']);
    // b now belongs to somebody the third country has no quarrel with; the capital is still enemy land.
    expect([guest.at, fighting.at]).toEqual([p('third'), p('cap')]);
    expect(s.corps).toContain(guest);
  });

  test('a third country without a province of its own to return to stays where it is and can leave later', () => {
    const { w, s, p, corps } = game;
    declareWar(w, s, 3, 1);
    s.occupier[p('third')] = 2;
    s.occupier[p('far')] = 2;
    const guest = corps('third', 'b', 1000);
    sign(['a', 'b']);
    expect(s.corps).toContain(guest);
    guest.order = { type: 'attack', to: p('third') };
    expect(runTurn(w, s).events.some((e) => e.type === 'assault' && e.province === p('third'))).toBe(true);
  });

  test('men that were demanded form a corps of the winner', () => {
    const { p, corps } = game;
    const [one, two] = [corps('enemy', 'c', 3000), corps('enemy', 'c', 1001, { class: 'horse' })];
    game.s.wars[0]!.stakes[1].killed = 0;
    const events = sign([], 2000);
    const taken = game.s.corps.find((c) => c.faction === 0)!;
    expect([menOf(taken), taken.at, taken.number]).toEqual([2000, p('home'), 1]);
    expect(menOf(one) + menOf(two)).toBe(2001);
    expect(taken.units.map((u) => u.class).sort()).toEqual(['foot', 'horse']);
    expect(events[0]).toMatchObject({ men: 2000 });
  });

  test('money that was demanded changes hands, even from a country that loses all its land', () => {
    const { s } = game;
    Object.assign(s.factions[0]!, { money: 100 });
    Object.assign(s.factions[1]!, { money: 700 });
    const events = sign(['a', 'b', 'cap', 'c'], 0, 600);
    expect(s.factions.slice(0, 2).map(({ money, alive }) => [money, alive])).toEqual([[700, true], [100, false]]);
    expect(events[0]).toMatchObject({ type: 'peace', money: 600 });
  });

  test('a lost capital moves to the province with most points', () => {
    const { s, p, f } = game;
    sign(['a', 'b', 'cap']);
    expect(s.factions[f('enemy')]).toMatchObject({ alive: true, capital: p('c') });
  });

  test('a country without land is gone with everything it was part of', () => {
    const { w, s, p, f, corps } = game;
    declareWar(w, s, 3, 1);
    corps('enemy', 'c', 1000);
    s.occupier[p('far')] = 2;
    s.truces.push({ sides: [2, 1], until: 9 });
    s.refusals.push({ sides: [1, 0], until: 9 });
    s.peaceOffers = [{ from: 1, terms: null }];
    s.allianceAsked[1] = 1;
    s.occupier[p('c')] = 1;
    const events = sign(['a', 'b', 'cap', 'c']);
    expect(s.factions[f('enemy')]?.alive).toBe(false);
    expect([s.wars, s.truces, s.refusals, s.peaceOffers, s.allianceAsked]).toEqual([[], [], [], [], {}]);
    expect(s.corps.filter((c) => c.faction === 1)).toEqual([]);
    expect(s.occupier).toEqual(s.occupier.map(() => 0));
    expect(events.map((e) => e.type)).toEqual(['peace', 'eliminated']);
  });
});

test('a player that lost its capital plays on from another province, and has lost only without any land', () => {
  const { w, s, p } = testGame({ links: 'a-b b-c c-d', factions: { me: 'a b c', foe: 'd' } });
  s.owner[p('a')] = 2;
  s.owner[p('b')] = 2;
  const after = runTurn(w, s).state;
  expect([after.outcome, after.factions[0]!.alive]).toEqual([null, true]);
  after.owner[p('c')] = 2;
  expect(runTurn(w, after).state.outcome).toBe('lost');
});

test('eliminate removes alliances', () => {
  const { w, s } = testGame({ links: 'a-b', factions: { me: 'a', ally: 'b' }, alliances: ['me-ally'] });
  eliminate(w, s, 1);
  expect([s.alliances, s.factions[1]?.alive]).toEqual([[], false]);
});

describe('ceasefires', () => {
  /** Two countries with 10 points of land each and no money. */
  const game = (mine: number, theirs: number) => {
    const made = testGame({ links: 'a-b', factions: { me: 'a', enemy: 'b' }, money: { me: 0, enemy: 0 } });
    made.corps('me', 'a', mine * 1000);
    made.corps('enemy', 'b', theirs * 1000);
    declareWar(made.w, made.s, 0, 1);
    return made;
  };

  test.each([[5, 5, 0.5], [10, 0, 0.8], [0, 10, 0.2], [190, 0, 0.95], [0, 190, 0.05]])('strength %i against %i', (mine, theirs, chance) => {
    const { w, s } = game(mine, theirs);
    expect(w.rules.peace.ceasefireChance(w, s, 0, 1)).toBeCloseTo(chance, 9);
  });

  test('money counts as strength, 300 like a thousand men', () => {
    const { w, s } = game(5, 5);
    s.factions[0]!.money = 1500;
    // 10 for land, 5 for men, 5 for money.
    expect(w.rules.peace.ceasefireChance(w, s, 0, 1)).toBeCloseTo(20 ** 2 / (20 ** 2 + 15 ** 2), 9);
    expect(w.rules.peace.ceasefireChance(w, s, 1, 0)).toBeCloseTo(15 ** 2 / (20 ** 2 + 15 ** 2), 9);
  });

  test('accepted: all land goes back and a truce begins; refused: ask again after 3 turns', () => {
    const outcomes = new Set<string>();
    for (let seed = 0; seed < 20; seed++) {
      const { w, s, p } = game(5, 5);
      s.random = seed;
      s.occupier[p('b')] = 1;
      const events = proposeCeasefire(w, s, 0, 1);
      outcomes.add(events[0]!.type);
      if (events[0]?.type === 'ceasefire') {
        expect([s.wars, s.occupier[p('b')], truceBetween(s, 0, 1)]).toEqual([[], 0, true]);
        continue;
      }
      expect(events).toEqual([{ type: 'ceasefireOffered', by: 0, to: 1, refused: true, terms: null }]);
      expect(warBetween(s, 0, 1)).toBeDefined();
      const dice = s.random;
      expect(proposeCeasefire(w, s, 0, 1)).toEqual([]);
      s.turn += 2;
      expect(proposeCeasefire(w, s, 0, 1)).toEqual([]);
      expect(s.random).toBe(dice);
      s.turn += 1;
      expect(proposeCeasefire(w, s, 0, 1)).toHaveLength(1);
    }
    expect([...outcomes].sort()).toEqual(['ceasefire', 'ceasefireOffered']);
  });

  test('the player is asked instead of a roll of the dice, and silence counts as a no', () => {
    const { w, s } = game(5, 5);
    const dice = s.random;
    expect(proposeCeasefire(w, s, 1, 0)).toEqual([{ type: 'ceasefireOffered', by: 1, to: 0, refused: false, terms: null }]);
    expect(proposeCeasefire(w, s, 1, 0)).toEqual([]);
    expect([s.peaceOffers, s.random]).toEqual([[{ from: 1, terms: null }], dice]);
    const { state } = runTurn(w, s);
    expect(state.peaceOffers).toEqual([]);
    expect(proposeCeasefire(w, state, 1, 0)).toEqual([]);
  });

  test('nothing happens between countries that are not at war', () => {
    const { w, s } = testGame({ links: 'a-b', factions: { me: 'a', other: 'b' } });
    expect(proposeCeasefire(w, s, 0, 1)).toEqual([]);
  });
});

test('two wars at once: land another enemy holds is neither demanded nor returned', () => {
  const { w, s, p } = testGame({ links: 'a-x b-x a-y', factions: { me: 'a', rival: 'b', enemy: 'x y' } });
  declareWar(w, s, 0, 2);
  declareWar(w, s, 1, 2);
  s.occupier[p('x')] = 2;
  s.occupier[p('y')] = 1;
  signPeace(w, s, warBetween(s, 0, 2)!, 0, { provinces: [p('y')], men: 0, money: 0 });
  expect([s.owner[p('x')], s.occupier[p('x')], s.owner[p('y')]]).toEqual([3, 2, 1]);
  expect(w.rules.peace.score(w, s, warBetween(s, 1, 2)!, 1)).toMatchObject({ progress: 1 });
});

test('corps left without men by a demand are gone at once, and it is said', () => {
  const { w, s, p, f, corps } = testGame({ links: 'a-b b-c', factions: { me: 'a', enemy: 'b c' } });
  const [big, small] = [corps('enemy', 'b', 5000), corps('enemy', 'c', 3000)];
  declareWar(w, s, 0, 1);
  for (const id of ['b', 'c']) s.occupier[p(id)] = f('me') + 1;
  const all = structuredClone(s);
  const events = signPeace(w, s, s.wars[0]!, 0, { provinces: [], men: 7440, money: 0 });
  expect(s.corps.filter((c) => c.faction === 1).map((c) => [c.id, menOf(c)])).toEqual([[big.id, 350], [small.id, 210]]);
  expect(events.filter((e) => e.type === 'destroyed')).toEqual([]);
  const last = signPeace(w, all, all.wars[0]!, 0, { provinces: [], men: 8000, money: 0 });
  expect(all.corps.every((c) => c.units.length > 0)).toBe(true);
  expect(last.filter((e) => e.type === 'destroyed')).toEqual([big, small].map(({ id }, i) => ({ type: 'destroyed', corps: id, faction: 1, province: p(i === 0 ? 'b' : 'c') })));
});

test('a war keeps the capital it began with; a new capital does not give another enemy half of the progress', () => {
  const { w, s, p, f } = testGame({ links: 'b-cap cap-x x-y c-x', factions: { me: 'cap x y', b: 'b', c: 'c' }, buildings: { x: ['farm', 'moat'] } });
  declareWar(w, s, f('b'), 0);
  declareWar(w, s, f('c'), 0);
  s.occupier[p('cap')] = f('b') + 1;
  s.occupier[p('x')] = f('c') + 1;
  const warWithC = s.wars[1]!;
  const before = w.rules.peace.score(w, s, warWithC, f('c'));
  signPeace(w, s, s.wars[0]!, f('b'), { provinces: [p('cap')], men: 0, money: 0 });
  expect(w.rules.peace.score(w, s, warWithC, f('c'))).toEqual(before);
  // y is worth less than x, but nobody holds it.
  expect(s.factions[0]?.capital).toBe(p('y'));
});

describe('peace over the sea', () => {
  const overseas = (more: Partial<Setup> = {}) => {
    const game = testGame({ links: 'home-inland beach-hill island', factions: { me: 'home inland', enemy: 'beach hill island' }, wars: ['me-enemy'], seas: 'bay', seaLinks: 'home-bay bay-beach bay-island', ...more });
    return game;
  };

  test('a coast we occupy can be demanded without touching our land, and so can what lies behind it', () => {
    const { w, s, p } = overseas();
    const reach = (...ids: string[]) => connectedOf(w, s, 0, ids.map(p)).map((province) => w.bundle.map.provinces[province]?.id);
    expect(reach('beach', 'hill', 'island')).toEqual([]);
    s.occupier[p('beach')] = 1;
    expect(reach('beach', 'hill', 'island')).toEqual(['beach', 'hill']);
    expect(reach('hill')).toEqual([]);
    s.occupier[p('hill')] = 1;
    expect(reach('hill')).toEqual([]);
  });

  test('on a map without a sea nothing has changed', () => {
    const { w, s, p } = overseas({ seas: '', seaLinks: '' });
    s.occupier[p('beach')] = 1;
    expect(connectedOf(w, s, 0, [p('beach')])).toEqual([]);
  });

  test('a corps on an island goes home over the sea when the war ends', () => {
    const game = overseas();
    const { w, s, p } = game;
    s.occupier[p('island')] = 1;
    const mine = game.corps('me', 'island', 1000);
    const afloat = game.corps('me', 'bay', 1000);
    s.wars = [];
    settle(w, s);
    expect([mine.at, s.occupier[p('island')]]).toEqual([p('home'), 0]);
    // The sea is open to everybody.
    expect(afloat.at).toBe(p('bay'));
  });

  describe('a corps at sea', () => {
    /** Our land is inland; the coast belongs to `coast`, or to nobody. */
    const adrift = (coast: 'me' | 'other' | 'friend' | null, more: Partial<Setup> = {}) => {
      const game = testGame({
        links: 'inland-coast far', factions: { me: coast === 'me' ? 'inland coast' : 'inland', other: coast === 'other' ? 'coast far' : 'far', friend: coast === 'friend' ? 'coast' : '' },
        seas: 'bay gulf', seaLinks: 'gulf-bay bay-coast', alliances: ['me-friend'], ...more,
      });
      const corps = game.corps('me', 'gulf', 3000, { order: { type: 'defend' } });
      settle(game.w, game.s);
      return game.w.bundle.map.provinces[corps.at]?.id ?? 'at sea';
    };

    test('is taken home when no coast is left where it could go ashore', () => {
      expect(adrift('other')).toBe('inland');
    });

    test('stays while there is a coast of its side, one to conquer or one without a lord', () => {
      expect([adrift('me'), adrift('friend'), adrift('other', { wars: ['me-other'] }), adrift(null)]).toEqual(['at sea', 'at sea', 'at sea', 'at sea']);
    });
  });

  test('a corps that can walk home does not take a ship', () => {
    const game = testGame({ links: 'cap far-m m-foreign', factions: { me: 'far cap', enemy: 'foreign', other: 'm' }, seas: 'bay', seaLinks: 'foreign-bay bay-cap' });
    const corps = game.corps('me', 'foreign', 1000);
    settle(game.w, game.s);
    expect(corps.at).toBe(game.p('far'));
  });
});

describe('making a beaten country a vassal', () => {
  /** 49 points, as in the example. */
  const beaten = () => {
    const game = example();
    game.take('cap', 'p1', 'p2', 'p3', 'p4', 'p5', 'p6');
    game.war.stakes[1].killed = 5000;
    const demand = (...ids: string[]): Demand => ({ provinces: ids.map(game.p), men: 0, money: 0, vassal: true });
    return { ...game, demand, problem: (...ids: string[]) => demandProblem(game.w, game.s, game.war, 0, demand(...ids)) };
  };

  test('it costs half of the points, the other half still buys land', () => {
    const { w, s, war, demand, problem } = beaten();
    expect(priceOf(w, s, war, 0, demand())).toBeCloseTo(24.5, 9);
    expect([problem(), problem('cap', 'p1'), problem('cap', 'p1', 'p2')]).toEqual([null, null, 'points']);
  });

  test('only a weaker country, never all of its land, and no chieftain', () => {
    const strong = beaten();
    strong.corps('enemy', 'p9', 40_000);
    expect(strong.problem()).toBe('notWeaker');
    expect(beaten().problem(...LAND)).toBe('landLeft');
    const small = beaten();
    small.s.factions[1]!.kind = 'chieftain';
    expect(small.problem()).toBe('badTarget');
    const early = beaten();
    early.s.occupier.fill(0);
    expect(early.problem()).toBe('progress');
  });

  test('it signs and obeys', () => {
    const { w, s, p, war, demand } = beaten();
    const events = signPeace(w, s, war, 0, demand('cap'));
    expect(events.map(({ type }) => type)).toEqual(['peace', 'sworn']);
    expect(events[0]).toMatchObject({ winner: 0, loser: 1, provinces: [p('cap')], vassal: true });
    expect([lordOf(s, 1), opinionOf(w, s, 0, 1), s.wars, s.truces]).toEqual([0, 10, [], []]);
    expect(['cap', 'p1', 'p9'].map((id) => [s.owner[p(id)], s.occupier[p(id)]])).toEqual([[1, 0], [2, 0], [2, 0]]);
  });

  test('the vassal of another country changes its lord, and wars it still has become mine', () => {
    const game = testGame({ links: 'home-a a-b b-x x-y y-z', factions: { me: 'home', enemy: 'a b', x: 'x', y: 'y', z: 'z' }, vassals: ['x-enemy'], wars: ['y-enemy'] });
    const { w, s, p } = game;
    game.corps('me', 'home', 5000);
    declareWar(w, s, 0, 1);
    s.occupier[p('a')] = 1;
    s.occupier[p('b')] = 1;
    const war = warBetween(s, 0, 1)!;
    expect(demandProblem(w, s, war, 0, { provinces: [], men: 0, money: 0, vassal: true })).toBeNull();
    signPeace(w, s, war, 0, { provinces: [], men: 0, money: 0, vassal: true });
    expect([lordOf(s, 1), hostile(s, 0, 2), hostile(s, 0, 3), hostile(s, 2, 3)]).toEqual([0, false, true, false]);
  });
});

describe('points of each country on one side', () => {
  const [ME, ENEMY, PAL, PAGE] = [0, 1, 2, 3];
  /** The example of HUONG_DI.md with a helper of `me`, which has a vassal. */
  const both = () => {
    const game = testGame({
      links: [...LAND.map((id) => `home-${id}`), 'home-friend', 'friend-page'].join(' '), factions: { me: 'home', enemy: LAND.join(' '), pal: 'friend', page: 'page' },
      buildings: { ...Object.fromEntries(LAND.map((id) => [id, THREE])), cap: [...THREE, 'medic'] }, alliances: ['me-pal'], vassals: ['pal-page'],
    });
    const { w, s, p, corps } = game;
    corps('enemy', 'cap', 21_000);
    corps('enemy', 'p1', 20_000);
    declareWar(w, s, ME, ENEMY);
    const war = s.wars[0]!;
    war.helpers[0].push({ faction: PAL, men: 5000, lost: 0, against: 0 });
    const take = (by: number, ...ids: string[]) => { for (const id of ids) s.occupier[p(id)] = by + 1; };
    const score = (country: number) => { const { progress, points } = w.rules.peace.score(w, s, war, country); return { progress: Number(progress.toFixed(6)), points: Number(points.toFixed(6)) }; };
    return { ...game, war, take, score };
  };

  test('both together reach 80%, each with its own points', () => {
    const { take, score } = both();
    take(ME, 'cap', 'p1', 'p2');
    take(PAL, 'p3', 'p4', 'p5', 'p6');
    expect([score(ME), score(PAL)]).toEqual([{ progress: 0.8, points: 24 }, { progress: 0.8, points: 20 }]);
  });

  test('men count for whoever killed them', () => {
    const { war, score } = both();
    Object.assign(war.stakes[1], { killed: 5000, killedBy: { [PAL]: 2000 } });
    expect([score(ME), score(PAL)]).toEqual([{ progress: 0.05, points: 3 }, { progress: 0.05, points: 2 }]);
  });

  test('more than everything is shared by what each has done', () => {
    const { war, take, score } = both();
    take(ME, 'cap', 'p1', 'p2', 'p3');
    take(PAL, 'p4', 'p5', 'p6');
    Object.assign(war.stakes[1], { killed: 41_000, killedBy: { [PAL]: 20_500 } });
    const [mine, theirs] = [score(ME), score(PAL)];
    expect([mine.progress, mine.points + theirs.points]).toEqual([1, expect.closeTo(64, 5)]);
    expect(mine.points / theirs.points).toBeCloseTo((29 + 20.5) / (15 + 20.5), 5);
  });

  test('what a vassal takes counts for its lord, and land of a third country for nobody', () => {
    const { s, take, score } = both();
    take(PAGE, 'p1');
    expect([score(ME).points, score(PAL).points, principalOf(s, PAGE, ENEMY), principalOf(s, PAL, ENEMY)]).toEqual([0, 5, PAL, PAL]);
    s.wars[0]!.helpers[0] = [];
    expect([score(ME)]).toEqual([{ progress: 0, points: 0 }]);
  });

  test('a helper that leaves takes its points with it, one that joins the group of the other leaves them there', () => {
    const killed = (change: (game: ReturnType<typeof both>) => void) => {
      const game = both();
      Object.assign(game.war.stakes[1], { killed: 5000, killedBy: { [PAL]: 2000 } });
      change(game);
      return [game.war.stakes[1].killed, game.war.stakes[1].killedBy];
    };
    expect(killed(({ w, s }) => { breakAlliance(w, s, ME, PAL); })).toEqual([3000, {}]);
    expect(killed(({ w, s }) => { swear(w, s, ME, PAL, false); })).toEqual([5000, {}]);
  });

  test('the losses of a helper and the men it killed are written down', () => {
    const { s, war } = both();
    recordKilled(s, ENEMY, PAGE, 300);
    recordKilled(s, ENEMY, ME, 500);
    recordKilled(s, PAL, ENEMY, 700);
    recordKilled(s, ME, ENEMY, 900);
    expect([war.stakes[1].killed, war.stakes[1].killedBy, war.helpers[0][0]!.lost, war.stakes[0].killed]).toEqual([800, { [PAL]: 300 }, 700, 900]);
  });
});
