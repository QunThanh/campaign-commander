import { beforeAll, describe, expect, test } from 'vitest';
import { applyBoons, boonOf, cutOf } from '../../src/core/boons.ts';
import { opinionOf } from '../../src/core/relations.ts';
import type { World } from '../../src/core/rules.ts';
import { startGame } from '../../src/core/setup.ts';
import { menOf } from '../../src/core/state.ts';
import { runTurn } from '../../src/core/turn.ts';
import { buildEverywhere, buildPrice, cancelWork, construct } from '../../src/core/works.ts';
import { realWorlds, SU_CHEP } from '../helpers/realWorld.ts';
import { testGame, type Setup, type TestGame } from '../helpers/world.ts';

/** Two equal lords; whatever is measured for the player is measured for the other one as well. */
const twins = (boons: string[], more: Partial<Setup> = {}): TestGame => {
  const game = testGame({ links: 'a-b b-c c-d', factions: { me: 'a b', other: 'd c' }, wars: ['me-other'], ...more });
  game.s.boons = boons;
  return game;
};

const near = (value: number) => Number(value.toFixed(6));

/** What a number becomes with a boon, as a factor of what it was: [the player's, the computer's]. */
function change(boon: string, measure: (game: TestGame, side: 'me' | 'other') => number, setup: Partial<Setup> = {}): [number, number] {
  const ratio = (side: 'me' | 'other') => near(measure(twins([boon], setup), side) / measure(twins([], setup), side));
  return [ratio('me'), ratio('other')];
}

const HOME = { me: 'a', other: 'd' } as const;

describe('what one boon changes, for the player and never for the computer', () => {
  test('taxes', () => {
    expect(change('taxes', ({ w, s, p }, side) => w.rules.economy.provinceIncome(w, s, p(HOME[side])).tax)).toEqual([1.04, 1]);
  });

  test('wages', () => {
    expect(change('wages', ({ w, s, corps }, side) => w.rules.economy.wage(w, s, corps(side, HOME[side], 1000)))).toEqual([0.96, 1]);
  });

  test('the price of men', () => {
    expect(change('recruits', ({ w, s, p }, side) => w.rules.economy.raiseCost(w, s, p(HOME[side]), 'infantry', 4000))).toEqual([0.9, 1]);
  });

  test('buildings, but only those it names', () => {
    expect(change('market', ({ w, s, f }, side) => buildPrice(w, s, f(side), 'market'))).toEqual([0.75, 1]);
    expect(change('market', ({ w, s, f }, side) => buildPrice(w, s, f(side), 'farm'))).toEqual([1, 1]);
    expect(change('citadel', ({ w, s, f }, side) => buildPrice(w, s, f(side), 'wall'))).toEqual([0.85, 1]);
  });

  test('attack and defence of corps', () => {
    const attack = ({ w, s, p, corps }: TestGame, side: 'me' | 'other') => w.rules.combat.attackPower(w, s, [corps(side, side === 'me' ? 'b' : 'c', 2000)], p(side === 'me' ? 'c' : 'b'));
    expect(change('attack', attack)).toEqual([1.03, 1]);
    expect(change('defence', ({ w, s, corps }, side) => w.rules.combat.fieldPower(w, s, [corps(side, HOME[side], 2000)]))).toEqual([1.04, 1]);
  });

  test('the defence of people who are no soldiers stays', () => {
    expect(change('defence', ({ w, s, p }, side) => w.rules.combat.defencePower(w, s, p(HOME[side])))).toEqual([1, 1]);
  });

  test('riders, but not the infantry', () => {
    const attack = (kind: string) => ({ w, s, p, corps }: TestGame, side: 'me' | 'other') => w.rules.combat.attackPower(w, s, [corps(side, side === 'me' ? 'b' : 'c', 2000, { class: kind })], p(side === 'me' ? 'c' : 'b'));
    expect(change('riders', attack('horse'))).toEqual([1.1, 1]);
    expect(change('riders', attack('foot'))).toEqual([1, 1]);
  });

  test('damage to walls, by hand and from afar', () => {
    expect(change('siege', ({ w, s, corps }, side) => w.rules.combat.wallDamage(w, s, [corps(side, HOME[side], 6000)], false))).toEqual([1.25, 1]);
    expect(change('siege', ({ w, s, corps }, side) => w.rules.combat.bombardment(w, s, [corps(side, HOME[side], 2000, { engines: 4 })]))).toEqual([1.25, 1]);
    // Never more than the most there is.
    const { w, s, corps } = twins(['siege']);
    expect(w.rules.combat.bombardment(w, s, [corps('me', 'a', 20_000, { engines: 40 })])).toBe(w.bundle.balance.combat.bombardMax);
    expect(w.rules.combat.wallDamage(w, s, [corps('me', 'a', 90_000)], false)).toBe(w.bundle.balance.combat.wallDamageMax);
  });

  test('recovery', () => {
    const measure = ({ w, s, corps }: TestGame, side: 'me' | 'other') => w.rules.recruit.recovery(w, s, corps(side, HOME[side], 1000, { full: 4000, lost: 2000 }));
    expect(change('healing', measure, { wars: [] })).toEqual([1.25, 1]);
  });

  test('hunger', () => {
    const measure = ({ w, s, corps }: TestGame, side: 'me' | 'other') => w.rules.supply.strain(w, s, corps(side, side === 'me' ? 'd' : 'a', 1000, { cutOffTurns: 1 }))?.loss ?? 0;
    expect(change('stores', measure)).toEqual([0.7, 1]);
  });

  test('new people', () => {
    expect(change('births', ({ w, s, p }, side) => w.rules.economy.growth(w, s, p(HOME[side])), { people: { a: 40_000, d: 40_000 } })).toEqual([1.15, 1]);
  });

  test('the price of a country', () => {
    const measure = ({ w, s, f }: TestGame, side: 'me' | 'other') => w.rules.relations.annexPrice(w, s, f(side), f(side === 'me' ? 'other' : 'me'));
    expect(change('buying', measure, { wars: [] })).toEqual([0.9, 1]);
  });

  test('stability, as an item of its own', () => {
    const { w, s, p } = twins(['calm', 'calm']);
    expect([w.rules.stability.change(w, s, p('b')).boon, w.rules.stability.change(w, s, p('c')).boon]).toEqual([2, 0]);
  });
});

test('several directions help more, but one direction gains nothing', () => {
  const bonus = (from: string[], boons: string[]) => {
    const { w, s, p, corps } = testGame({ links: 'a-t b-t', factions: { me: 'a b', other: 't' }, wars: ['me-other'] });
    s.boons = boons;
    return near(w.rules.combat.jointBonus(w, s, from.map((at) => corps('me', at, 2000)), p('t')));
  };
  expect([bonus(['a', 'b'], []), bonus(['a', 'b'], ['joint'])]).toEqual([0.05, 0.1]);
  expect(bonus(['a', 'a'], ['joint'])).toBe(0);
  const { w, s, p, corps } = testGame({ links: 'a-t b-t', factions: { me: 't', other: 'a b' }, wars: ['me-other'] });
  s.boons = ['joint'];
  expect(near(w.rules.combat.jointBonus(w, s, [corps('other', 'a', 2000), corps('other', 'b', 2000)], p('t')))).toBe(0.05);
});

test('others agree more often, and are told why', () => {
  const chance = (boons: string[], asker: 'me' | 'other') => {
    const { w, s, f } = twins(boons, { wars: [] });
    return w.rules.relations.allianceChance(w, s, f(asker), f(asker === 'me' ? 'other' : 'me'));
  };
  expect(near(chance(['pacts'], 'me').chance - chance([], 'me').chance)).toBe(0.1);
  expect(chance(['pacts'], 'me').reasons).toContainEqual({ reason: 'boon', value: 0.1 });
  expect(chance(['pacts'], 'other')).toEqual(chance([], 'other'));
  const vassal = (boons: string[]) => {
    const { w, s, f } = testGame({ links: 'a-b b-c c-d', factions: { me: 'a b c', other: 'd' } });
    s.boons = boons;
    s.corps = [];
    return [w.rules.relations.vassalChance(w, s, f('me'), f('other')), w.rules.relations.vassalChance(w, s, f('other'), f('me'))];
  };
  const [before, after] = [vassal([]), vassal(['pacts'])];
  expect(near(after[0]! - Math.min(before[0]!, 0.85))).toBe(0.1);
  expect(after[1]).toBe(before[1]);
});

describe('prices', () => {
  test('two cuts multiply', () => {
    const { w, s, f } = twins(['port', 'port']);
    expect(buildPrice(w, s, f('me'), 'port')).toBe(540);
    expect(near(cutOf(w, s, f('me'), 'build', 'port'))).toBe(0.36);
    expect(boonOf(w, s, f('other'), 'build')).toBe(0);
  });

  test('what is asked is what is paid, and cancelling at once gives it back', () => {
    const { w, s, p, f } = twins(['citadel'], { money: { me: 1700 } });
    w.bundle.balance.buildable = ['city'];
    // 2,000 without the boon would be too much.
    expect(construct(w, s, f('me'), p('a'), 'city')).toBeNull();
    expect([s.factions[f('me')]?.money, s.works[p('a')]?.paid]).toEqual([0, buildPrice(w, s, f('me'), 'city')]);
    cancelWork(s, f('me'), p('a'));
    expect(s.factions[f('me')]?.money).toBe(1700);
  });

  test('building everywhere counts with the same price', () => {
    const { w, s, f } = twins(['market'], { money: { me: 1800 } });
    w.bundle.balance.buildable = ['market'];
    expect(buildEverywhere(w, s, f('me'), 'market')).toMatchObject({ provinces: [0, 1], cost: 1800 });
  });
});

describe('the first day', () => {
  test('money, men, experience and friends', () => {
    const { w, s, f, corps } = testGame({ links: 'a-b b-c c-d', factions: { me: 'a b', other: 'c', chief: 'd' }, chieftains: ['chief'], money: { me: 1500, other: 1500 } });
    const [first, second] = [corps('me', 'a', 5000), corps('me', 'b', 3000)];
    s.boons = ['treasury', 'guard', 'guard', 'veterans', 'friends'];
    applyBoons(w, s);
    expect(s.factions.map(({ money }) => money)).toEqual([2300, 1500, 0]);
    expect([menOf(first), first.full, first.raised, first.homes[0], first.wins]).toEqual([6000, 6000, 6000, 6000, 2]);
    expect([menOf(second), second.wins]).toEqual([3000, 0]);
    expect([opinionOf(w, s, f('me'), f('other')), opinionOf(w, s, f('me'), f('chief')), opinionOf(w, s, f('other'), f('chief'))]).toEqual([20, 10, 10]);
  });
});

describe('a real campaign', () => {
  let w: World;
  beforeAll(async () => { w = (await realWorlds())[SU_CHEP]!; });
  const options = { player: 'tran-lam', difficulty: 'normal', seed: 5 } as const;

  test('an empty list of boons is the same as none', () => {
    let [plain, none] = [startGame(w, options), startGame(w, { ...options, boons: [] })];
    expect(none).toEqual(plain);
    expect(plain.boons).toEqual([]);
    for (let i = 0; i < 20; i++) [plain, none] = [runTurn(w, plain).state, runTurn(w, none).state];
    expect(none).toEqual(plain);
  });

  test('a new game begins with them, and a boon nobody knows is left out', () => {
    const plain = startGame(w, options);
    const rich = startGame(w, { ...options, boons: ['treasury', 'nothing', 'treasury'] });
    expect(rich.boons).toEqual(['treasury', 'treasury']);
    expect((rich.factions[rich.player]?.money ?? 0) - (plain.factions[plain.player]?.money ?? 0)).toBe(2 * w.bundle.balance.boons.treasury!.value);
    expect(rich.random).toBe(plain.random);
  });
});
