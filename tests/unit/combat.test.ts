import { beforeAll, describe, expect, test } from 'vitest';
import { startGame } from '../../src/core/setup.ts';
import type { World } from '../../src/core/rules.ts';
import type { Corps, Difficulty, GameState } from '../../src/core/state.ts';
import { runTurn } from '../../src/core/turn.ts';
import { realWorlds, SU_CHEP } from '../helpers/realWorld.ts';
import { testGame } from '../helpers/world.ts';

describe('strength of the classes, per 1,000 men', () => {
  let w: World;
  let s: GameState;
  beforeAll(async () => {
    w = (await realWorlds())[SU_CHEP]!;
    s = { ...startGame(w, { player: 'dinh-bo-linh', difficulty: 'normal', seed: 3 }), corps: [] };
  });
  const one = (unitClass: string, lag = 0): Corps => ({ id: 1, faction: 0, number: 1, at: 4, cameFrom: null, units: [{ class: unitClass, lag, men: 1000 }], order: null, engaged: false, resting: false, cutOffTurns: 0, wins: 0, engines: 0, full: 0, lost: 0, raised: 0, homes: { 4: 1000 } });

  test.each([['chinh-quy', 1100, 1300], ['quan-dan', 700, 900], ['co-dong', 1250, 800], ['cong-pha', 0, 0]])('%s', (unitClass, attack, defence) => {
    const [from] = w.graph.neighbours[5]!.filter((p) => !s.buildings[p]?.includes('ngua'));
    expect(w.rules.combat.attackPower(w, s, [{ ...one(unitClass), at: from! }], 5)).toBeCloseTo(attack, 6);
    expect(w.rules.combat.fieldPower(w, s, [one(unitClass)])).toBeCloseTo(defence, 6);
  });

  test('older weapons cost 12% per era', () => {
    expect(w.rules.combat.fieldPower(w, s, [one('chinh-quy', 2)])).toBeCloseTo(1300 * 0.76, 6);
  });

  test('walls 25%, moat 12%, watchtower 5%', () => {
    const worth = (...buildings: string[]) => { s.buildings[5] = buildings; s.wall[5] = buildings.includes('tuong') ? 100 : 0; return Number(w.rules.combat.fortification(w, s, 5).toFixed(6)); };
    expect([worth(), worth('tuong'), worth('hao'), worth('thap'), worth('thanh', 'tuong', 'hao', 'thap')]).toEqual([1, 1.25, 1.12, 1.05, 1.42]);
  });
});

describe('difficulty', () => {
  const board = (difficulty: Difficulty) => {
    const game = testGame({ links: 'a-b b-c c-d d-w', factions: { me: 'a', enemy: 'b', ally: 'c', chief: 'd' }, chieftains: ['chief'], wars: ['me-enemy'], alliances: ['me-ally'] });
    game.s.difficulty = difficulty;
    return game;
  };

  test.each([['easy', 0.9], ['normal', 1], ['hard', 1.15], ['extreme', 1.25]] as const)('%s: every country but the player fights at %f', (difficulty, factor) => {
    const { w, s, p, corps } = board(difficulty);
    for (const [name, at] of [['enemy', 'b'], ['ally', 'c'], ['chief', 'd']] as const) {
      // Militia of the province included; the capital has 2,500.
      expect(w.rules.combat.defencePower(w, s, p(at))).toBeCloseTo(2500 * factor, 6);
      expect(w.rules.combat.fieldPower(w, s, [corps(name, at, 1000)])).toBeCloseTo(1100 * factor, 6);
      expect(w.rules.combat.attackPower(w, s, [corps(name, at, 1000)], p('w'))).toBeCloseTo(1000 * factor, 6);
    }
    expect(w.rules.combat.fieldPower(w, s, [corps('me', 'a', 1000)])).toBeCloseTo(1100, 6);
    expect(w.rules.combat.attackPower(w, s, [corps('me', 'a', 1000)], p('b'))).toBeCloseTo(1000, 6);
    expect(w.rules.combat.defencePower(w, s, p('w'))).toBe(600);
  });

  test('in a joint attack everybody fights with its own strength', () => {
    const { w, s, p, corps } = board('extreme');
    expect(w.rules.combat.attackPower(w, s, [corps('me', 'a', 1000), corps('ally', 'a', 1000)], p('b'))).toBeCloseTo(2250, 6);
  });
});

test('a stable helps only the cavalry that sets out from it', () => {
  const { w, s, p, corps } = testGame({ links: 'a-b c-b', factions: { me: 'a c', enemy: 'b' }, buildings: { a: ['stable'] } });
  const attack = (at: string, unitClass: string) => w.rules.combat.attackPower(w, s, [corps('me', at, 1000, { class: unitClass })], p('b'));
  expect([attack('a', 'horse'), attack('c', 'horse'), attack('a', 'foot')].map(Math.round)).toEqual([1485, 1350, 1000]);
});

test('men who are worth nothing in a fight never win, and nothing turns into NaN', () => {
  const { w, s, p, corps } = testGame({ links: 'a-b', factions: { me: 'a', enemy: 'b' }, wars: ['me-enemy'] });
  corps('me', 'a', 1000, { class: 'siege', order: { type: 'attack', to: p('b') } });
  corps('enemy', 'b', 1000, { class: 'siege' });
  const { state, events } = runTurn(w, s);
  expect(events.find((e) => e.type === 'assault')).toMatchObject({ won: false });
  for (const c of state.corps) for (const unit of c.units) expect(Number.isInteger(unit.men)).toBe(true);
});

test('an order to attack lowers the defence, a merge raises it', () => {
  const { w, s, p, corps } = testGame({ links: 'a-b', factions: { me: 'b a', foe: '' } });
  const c = corps('me', 'a', 1000);
  const power = () => Math.round(w.rules.combat.defencePower(w, s, p('a')) - 500);
  expect(power()).toBe(1100);
  c.order = { type: 'attack', to: p('b') };
  expect(power()).toBe(770);
  c.order = { type: 'merge', into: 9 };
  expect(power()).toBe(1375);
});

test('directions count once per province and only from 1,000 men', () => {
  const { w, s, p, corps } = testGame({ links: 'a-t b-t c-t d-t e-t f-t', factions: { me: 'a b c d e f', enemy: 't' }, wars: ['me-enemy'] });
  const order = { type: 'attack', to: p('t') } as const;
  const from = (places: string, men = 1000) => places.split('').map((at) => corps('me', at, men, { order }));
  const bonus = (places: string, men?: number) => w.rules.combat.jointBonus(w, s, from(places, men), p('t'));
  expect(['a', 'ab', 'abc', 'abcd', 'abcde', 'abcdef'].map((places) => bonus(places))).toEqual([0, 0.05, 0.15, 0.25, 0.35, 0.35]);
  expect(bonus('aa')).toBe(0);
  expect(bonus('ab', 999)).toBe(0);
  expect(w.rules.combat.jointBonus(w, s, [], p('t'))).toBe(0);
});

test('a corps that is still on its way counts for the province it will attack from', () => {
  const { w, s, p, corps } = testGame({ links: 'far-a a-t b-t', factions: { me: 'far a b', enemy: 't' }, wars: ['me-enemy'] });
  const order = { type: 'attack', to: p('t') } as const;
  const [far, near, other] = [corps('me', 'far', 2000, { order }), corps('me', 'a', 2000, { order }), corps('me', 'b', 2000, { order })];
  expect(w.rules.combat.jointBonus(w, s, [far, near], p('t'))).toBe(0);
  expect(w.rules.combat.jointBonus(w, s, [far, other], p('t'))).toBe(0.05);
});

test('unowned land is held by its garrison alone', () => {
  const { w, s, p } = testGame({ links: 'a-b', factions: { me: 'a' } });
  const power = () => w.rules.combat.defencePower(w, s, p('b'));
  expect(power()).toBe(600);
  s.garrison[p('b')] = 250;
  expect(power()).toBe(250);
  s.buildings[p('b')] = ['wall', 'moat'];
  s.wall[p('b')] = 100;
  expect(power()).toBeCloseTo(250 * 1.55, 6);
});

test('allies in the province help to hold it, passing enemies do not', () => {
  const { w, s, p, corps } = testGame({ links: 'a-b', factions: { me: 'b a', ally: '', enemy: '' }, alliances: ['me-ally'], wars: ['me-enemy'] });
  corps('ally', 'a', 1000);
  corps('enemy', 'a', 1000);
  expect(w.rules.combat.defencePower(w, s, p('a'))).toBeCloseTo(1600, 6);
});

test('losses depend on how close the fight was', () => {
  const { w } = testGame({ links: 'a', factions: { me: 'a' } });
  const { assaultLosses, clashLosses } = w.rules.combat;
  const kept = (ratio: number, won: boolean) => Object.values(assaultLosses(w, ratio, won)).map((share) => Number(share.toFixed(6)));
  expect([kept(0, true), kept(0.5, true), kept(1, true)]).toEqual([[1, 0.5], [0.825, 0.5], [0.65, 0.5]]);
  expect([kept(1, false), kept(0.5, false), kept(0.05, false)]).toEqual([[0.75, 0.75], [0.5, 0.875], [0.4, 0.9875]]);
  expect(clashLosses(w, 0.5)).toEqual({ winner: 0.85, loser: 0.4 });
});

test('walls lose 6 to 60 points in an assault, less when they fall at once', () => {
  const { w, s, corps } = testGame({ links: 'a', factions: { me: 'a' } });
  const damage = (men: number, won = false) => Number(w.rules.combat.wallDamage(w, s, [corps('me', 'a', men)], won).toFixed(6));
  expect([damage(100), damage(4000), damage(30_000)]).toEqual([6, 14, 60]);
  expect(damage(4000, true)).toBe(8.4);
});

describe('militia', () => {
  /** The strength of a province without any corps. */
  const militia = (buildings: Record<string, string[]>, at: string, occupied = false) => {
    const { w, s, p, f } = testGame({ links: 'seat-land land-camp', factions: { me: 'camp', enemy: 'seat land' }, buildings, wars: ['me-enemy'] });
    if (occupied) s.occupier[p(at)] = f('me') + 1;
    return w.rules.combat.defencePower(w, s, p(at));
  };

  test('a capital has most, with or without a citadel', () => {
    expect([militia({}, 'seat'), militia({ seat: ['city'] }, 'seat')]).toEqual([2500, 2500]);
  });

  test('other provinces have more with a citadel than without', () => {
    expect([militia({ land: ['city'] }, 'land'), militia({ land: ['tower'] }, 'land') / 1.05, militia({}, 'land')]).toEqual([1000, 500, 500]);
  });

  test('an occupier gets what the buildings of the province give', () => {
    expect([militia({ land: ['city'] }, 'land', true), militia({}, 'land', true)]).toEqual([1000, 500]);
  });
});
